"""medio_pago_doc.py (2026-12-04): el medio de pago se puede cambiar al corregir un documento.

Pedido del instructor: al editar un recibo, egreso, venta, compra o consignación solo se cambiaba el asiento; el
medio de pago (efectivo / banco) y la cuenta bancaria del documento quedaban como estaban y no cuadraban con el
asiento (p. ej. el asiento decía 110505 Caja pero el movimiento seguía en el banco y en la conciliación).

Envuelve PUT /api/documentos/<id> (api_editar_doc, ya envuelta por correccion y edicion_aprendiz):
  1) ANTES: si el cuerpo trae «pago» = [{lado: debito|credito, medio, banco_id}], las líneas de caja/bancos de ese
     lado pasan a la cuenta del medio escogido (110505, 110510 o la cuenta PUC del banco) con su banco.
     En TODAS las líneas, el banco queda solo si la cuenta de la línea es la de ese banco (antes una línea cambiada
     a 110505 seguía marcada con el banco y salía en el libro del banco y en la conciliación).
  2) DESPUÉS (si se guardó): el documento toma el medio, la cuenta bancaria y la forma (contado / crédito) que dice
     su asiento; en el POS también el detalle de pagos y efectivo, y si el turno ya estaba cerrado se recalcula.

Todo dentro de instalar(): Activos I y II comparten proceso y caché de módulos.
"""
import json
import re
from functools import wraps


def instalar(ns):
    from flask import jsonify, request

    app, db = ns["app"], ns["db"]
    orig = app.view_functions.get("api_editar_doc")
    if not orig:
        return

    PAGO = ("1105", "1110", "1120")          # caja, bancos, cuentas de ahorro
    BANCARIOS = ("banco", "transferencia", "tarjeta", "tarjeta_debito", "tarjeta_credito", "cheque")
    LADO = {"RC": "debito", "FV": "debito", "POS": "debito", "CE": "credito", "FC": "credito"}
    POR_COBRAR = {"FV": "1305", "POS": "1305", "FC": "2205"}

    def dig(x):
        return re.sub(r"\D", "", str(x or ""))

    def num(x):
        try:
            return float(str(x).replace(",", ".")) if x not in (None, "") else 0.0
        except (TypeError, ValueError):
            return 0.0

    def es_pago(cta):
        return dig(cta).startswith(PAGO)

    def lado_de(l):
        return "debito" if num(l.get("debito")) else ("credito" if num(l.get("credito")) else None)

    def err(msg):
        return jsonify({"error": msg}), 400

    def medio_de_cuenta(cta, previo, tipo, pedido=None):
        """Nombre del medio para una cuenta de pago."""
        cta = dig(cta)
        if cta.startswith("110510"):
            return "caja_menor"
        if cta.startswith("1105"):
            return "efectivo"
        if pedido in BANCARIOS:
            return pedido
        if previo in BANCARIOS:
            return previo
        return "transferencia" if tipo in ("FV", "POS") else "banco"

    def detalle_pos(con, doc, nuevo):
        """Detalle de una venta POS (pagos, efectivo, billetes) de acuerdo con el medio nuevo."""
        try:
            det = json.loads(doc["detalle"] or "{}")
        except Exception:
            det = {}
        if not isinstance(det, dict):
            return None
        total = float(doc["total"] or 0)
        tot_n = con.execute("SELECT total FROM documentos WHERE id=?", (doc["id"],)).fetchone()
        total = float(tot_n[0] or 0) if tot_n else total
        if nuevo.get("forma") == "credito":
            for x in ("pagos", "efectivo", "billetes", "cambio_billetes", "redondeo"):
                det.pop(x, None)
            det.update(recibido=0, cambio=0)
            det.setdefault("plazo", 30)
        else:
            if nuevo.get("pagos"):
                det["pagos"] = nuevo["pagos"]
                cash = sum(p["valor"] for p in nuevo["pagos"] if p["medio"] == "efectivo")
            else:
                det.pop("pagos", None)
                cash = total if nuevo["medio"] == "efectivo" else 0
            CASH = ("efectivo", "recibido", "cambio", "billetes", "cambio_billetes", "redondeo")
            if det.get("efectivo") and not det.get("efectivo_antes"):
                det["efectivo_antes"] = {x: det.get(x) for x in CASH if x in det}   # para devolverlo si vuelve a efectivo
            antes = det.get("efectivo_antes") or {}
            if cash:
                if abs(float(det.get("efectivo") or 0) - cash) <= 0.5 and (det.get("recibido") or 0) + 0.5 >= cash:
                    pass   # el efectivo no cambió: quedan los billetes con que pagó
                elif abs(float(antes.get("efectivo") or 0) - cash) <= 0.5:
                    det.update(antes)   # vuelve al efectivo que tenía: se recuperan sus billetes
                else:
                    # el efectivo cambió: ya no se sabe con qué billetes pagó
                    for x in ("billetes", "cambio_billetes", "redondeo"):
                        det.pop(x, None)
                    det.update(efectivo=cash, recibido=cash, cambio=0)
            else:
                for x in ("efectivo", "billetes", "cambio_billetes", "redondeo"):
                    det.pop(x, None)
                det.update(recibido=total, cambio=0)
        return det

    def derivar(con, doc, L, slots):
        """Qué dicen las líneas del asiento sobre el pago: (nuevo, None) o (None, mensaje de error)."""
        tipo, did = doc["tipo"], doc["id"]
        nuevo = None   # dict(medio, banco_id, forma, pagos)
        if tipo == "CONS":
            ent = [(dig(l.get("cuenta")), l.get("banco_id") or None) for l in L if isinstance(l, dict) and lado_de(l) == "debito" and es_pago(l.get("cuenta"))]
            sal = [(dig(l.get("cuenta")), l.get("banco_id") or None) for l in L if isinstance(l, dict) and lado_de(l) == "credito" and es_pago(l.get("cuenta"))]
            if len(set(ent)) == 1 and len(set(sal)) == 1:
                (dc, db_), (oc, ob) = ent[0], sal[0]
                if (dc, db_) == (oc, ob):
                    return None, ("En la consignación el dinero sale y entra a la misma cuenta. Cambie el origen o el destino.")
                om = "caja_menor" if oc.startswith("110510") else "efectivo" if oc.startswith("1105") else "banco"
                nuevo = {"medio": om, "banco_id": db_ or ob}
        elif tipo in LADO:
            lado = LADO[tipo]
            pl = [l for l in L if isinstance(l, dict) and lado_de(l) == lado and es_pago(l.get("cuenta"))]
            cuentas = {(dig(l["cuenta"]), l.get("banco_id") or None) for l in pl}
            pedido = slots.get(lado, (None,))[0]
            if len(cuentas) == 1:
                c, b = next(iter(cuentas))
                nuevo = {"medio": medio_de_cuenta(c, doc["medio"], tipo, pedido), "banco_id": b if not c.startswith("1105") else None, "forma": "contado"}
            elif len(cuentas) > 1 and tipo == "POS":
                pagos = []
                try:
                    viejos = (json.loads(doc["detalle"] or "{}") or {}).get("pagos") or []
                except Exception:
                    viejos = []
                for l in pl:
                    c, b = dig(l["cuenta"]), l.get("banco_id") or None
                    m = "efectivo" if c.startswith("1105") else next((p.get("medio") for p in viejos if p.get("banco_id") == b and p.get("medio") != "efectivo"), "transferencia")
                    pagos.append({"medio": m, "valor": num(l.get("debito")), "banco_id": None if m == "efectivo" else b})
                nuevo = {"medio": "combinado", "banco_id": None, "forma": "contado", "pagos": pagos}
            elif not cuentas and tipo in POR_COBRAR and any(dig(l.get("cuenta")).startswith(POR_COBRAR[tipo]) and lado_de(l) == lado for l in L if isinstance(l, dict)):
                nuevo = {"medio": None, "banco_id": None, "forma": "credito"}
            if nuevo and tipo in POR_COBRAR and doc["forma"] == "credito" and nuevo.get("forma") == "contado":
                hijos = [r["numero"] for r in con.execute("SELECT numero FROM documentos WHERE aplica_a=? AND estado='activo'", (did,))]
                if hijos:
                    return None, (f"{doc['numero']} es a crédito y ya tiene abonos ({', '.join(hijos)}). Para pasarla a contado, primero anule o elimine esos abonos.")
        return nuevo, None


    def actualizar_doc(con, doc, nuevo):
        """El documento toma el medio, el banco y la forma que dice su asiento."""
        tipo, did = doc["tipo"], doc["id"]
        sets, vals = ["medio=?", "banco_id=?"], [nuevo["medio"], nuevo["banco_id"]]
        if "forma" in nuevo and tipo in POR_COBRAR:
            sets.append("forma=?")
            vals.append(nuevo["forma"])
        if tipo == "POS":
            det = detalle_pos(con, doc, nuevo)
            if det is not None:
                sets.append("detalle=?")
                vals.append(json.dumps(det, ensure_ascii=False))
        con.execute(f"UPDATE documentos SET {', '.join(sets)} WHERE id=?", (*vals, did))

    @wraps(orig)
    def w(did, *a, **k):
        try:
            body = request.get_json(force=True)
        except Exception:
            body = None
        if not isinstance(body, dict) or not isinstance(body.get("lineas"), list):
            return orig(did, *a, **k)
        con = db()
        doc = con.execute("SELECT * FROM documentos WHERE id=?", (did,)).fetchone()
        if not doc:
            return orig(did, *a, **k)
        doc = dict(doc)
        tipo, eid = doc["tipo"], doc["empresa_id"]
        bancos = {r["id"]: r["cuenta"] for r in con.execute("SELECT id, cuenta FROM bancos WHERE empresa_id=? ORDER BY id", (eid,))}

        # ---- 1) medio escogido por lado
        slots = {}
        for p in body.get("pago") or []:
            if not isinstance(p, dict) or p.get("lado") not in ("debito", "credito"):
                continue
            m = p.get("medio") or "efectivo"
            if m == "efectivo":
                slots[p["lado"]] = (m, "110505", None)
            elif m == "caja_menor":
                slots[p["lado"]] = (m, "110510", None)
            else:
                try:
                    bid = int(p.get("banco_id") or 0)
                except (TypeError, ValueError):
                    bid = 0
                if bid not in bancos:
                    return err("Escoja la cuenta bancaria del medio de pago")
                slots[p["lado"]] = (m, bancos[bid], bid)

        L = body["lineas"]
        for l in L:
            if not isinstance(l, dict):
                continue
            lado = lado_de(l)
            if lado in slots and es_pago(l.get("cuenta")):
                _, c, b = slots[lado]
                l["cuenta"], l["banco_id"] = c, (b or "")
            cta = dig(l.get("cuenta"))
            try:
                bid = int(l.get("banco_id") or 0)
            except (TypeError, ValueError):
                bid = 0
            if bid and bancos.get(bid) == cta:
                continue
            # el banco de la línea no corresponde a su cuenta: el del medio escogido o el primero con esa cuenta
            cand = [s[2] for s in slots.values() if s[2] and bancos.get(s[2]) == cta] + [i for i, c in bancos.items() if c == cta]
            l["banco_id"] = cand[0] if cand else ""

        # ---- 2) qué dice el asiento nuevo sobre el pago
        nuevo, msg = derivar(con, doc, L, slots)
        if msg:
            return err(msg)

        resp = orig(did, *a, **k)
        code = resp[1] if isinstance(resp, tuple) and len(resp) > 1 else getattr(resp, "status_code", 200)
        if code >= 400 or not nuevo:
            return resp

        # ---- 3) el documento queda diciendo lo mismo que su asiento
        try:
            actualizar_doc(con, doc, nuevo)
            con.commit()
            # venta de un turno ya cerrado: el cierre se recalcula con el medio nuevo
            tid = doc.get("turno_id")
            rec = ns.get("corr_recalcular_cierre")
            if tipo == "POS" and tid and rec:
                t = con.execute("SELECT estado FROM pos_turnos WHERE id=?", (tid,)).fetchone()
                if t and t["estado"] == "cerrado":
                    rec(eid, tid)
                    con.commit()
        except Exception:
            app.logger.exception("medio_pago_doc")
        return resp

    app.view_functions["api_editar_doc"] = w

    # ---- arreglo de una sola vez (con el sí del instructor): documentos guardados antes con el medio distinto al asiento.
    # Se activa subiendo arreglar_medios.json a la carpeta del taller; queda arreglar_medios.json.aplicado(.txt) con el informe.
    import os
    import sqlite3
    aqui = ns.get("AQUI") or os.path.dirname(os.path.abspath(ns.get("__file__") or "."))
    marca = os.path.join(aqui, "arreglar_medios.json")
    if os.path.exists(marca):
        informe = []
        try:
            con = sqlite3.connect(ns["DB"], timeout=30)
            con.row_factory = sqlite3.Row
            bc = {r["id"]: r["cuenta"] for r in con.execute("SELECT id, cuenta FROM bancos")}
            # a) líneas marcadas con un banco que no es el de su cuenta (salían en el libro del banco y en la conciliación)
            for r in con.execute("SELECT a.id, a.cuenta, a.banco_id, a.empresa_id, d.numero FROM asientos a JOIN documentos d ON d.id=a.documento_id WHERE a.banco_id IS NOT NULL").fetchall():
                if bc.get(r["banco_id"]) == r["cuenta"]:
                    continue
                otro = con.execute("SELECT id FROM bancos WHERE empresa_id=? AND cuenta=? ORDER BY id", (r["empresa_id"], r["cuenta"])).fetchone()
                con.execute("UPDATE asientos SET banco_id=? WHERE id=?", (otro["id"] if otro else None, r["id"]))
                informe.append(f"línea {r['numero']} (libro {r['empresa_id']}) cuenta {r['cuenta']}: banco {r['banco_id']} -> {otro['id'] if otro else 'ninguno'}")
            # b) documentos cuyo medio / cuenta bancaria no dicen lo mismo que el asiento
            for d in con.execute("SELECT * FROM documentos WHERE estado='activo' AND tipo IN ('RC','CE','FV','POS','FC','CONS')").fetchall():
                d = dict(d)
                L = [dict(x) for x in con.execute("SELECT cuenta, banco_id, debito, credito FROM asientos WHERE documento_id=?", (d["id"],))]
                if not L:
                    continue
                nuevo, msg = derivar(con, d, L, {})
                if not nuevo or msg:
                    continue
                if nuevo.get("medio") == "combinado" and d["medio"] == "combinado":
                    continue
                igual = (nuevo["medio"] or None) == (d["medio"] or None) or (d["medio"] in BANCARIOS and nuevo["medio"] in BANCARIOS)
                if igual and (nuevo["banco_id"] or None) == (d["banco_id"] or None) and (d["tipo"] not in POR_COBRAR or nuevo.get("forma", d["forma"]) == d["forma"]):
                    continue
                if d["tipo"] == "CONS" and (nuevo["banco_id"] or None) == (d["banco_id"] or None) and igual:
                    continue
                actualizar_doc(con, d, nuevo)
                informe.append(f"{d['numero']} (libro {d['empresa_id']}): medio {d['medio']} / banco {d['banco_id']} -> {nuevo['medio']} / banco {nuevo['banco_id']}")
            con.commit()
            con.close()
            os.replace(marca, marca + ".aplicado")
            with open(marca + ".aplicado.txt", "w", encoding="utf-8") as f:
                f.write("\n".join(informe) or "nada que arreglar")
        except Exception:
            app.logger.exception("arreglar_medios")


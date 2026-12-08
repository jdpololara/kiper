"""Comparación PASO A PASO contra la clave (compartido por Activos I y Activos II). Solo lectura.

La revisión normal compara los SALDOS finales de las cuentas. Aquí se compara cada DOCUMENTO de la clave
(saldo inicial, compras, ventas POS, facturas, recibos, egresos, consignaciones, ajustes de arqueo...) con el
documento que el aprendiz registró para ese mismo paso, y se dice exactamente qué campo cambia:
tercero, forma y medio de pago, productos (cantidad, precio, IVA), totales, asiento (cuenta por cuenta) y fecha.
También muestra el saldo de caja y bancos después de cada paso (clave contra aprendiz), dónde empieza la
diferencia y por qué la caja del aprendiz queda en negativo.

Se instala al final de cada app con:  import paso_a_paso; paso_a_paso.instalar(globals())
No cambia la base de datos.
"""
import io
import json
import re
import unicodedata
from difflib import SequenceMatcher

from flask import Response, abort, jsonify, request

CAJA = "1105"
BANCO = ("1110", "1120")


def _norm(s):
    s = unicodedata.normalize("NFKD", str(s or "")).encode("ascii", "ignore").decode().lower()
    s = re.sub(r"[^a-z0-9 ]+", " ", s)
    s = re.sub(r"\b(s ?a ?s|sas|s ?a|ltda|e ?u|y cia)\b", " ", s)
    return re.sub(r"\s+", " ", s).strip()


def _parecido(a, b):
    a, b = _norm(a), _norm(b)
    if not a and not b:
        return 1.0
    if not a or not b:
        return 0.0
    if a == b or (len(a) > 3 and a in b) or (len(b) > 3 and b in a):
        return 1.0
    return SequenceMatcher(None, a, b).ratio()


def _p(v):
    return ("$ " + f"{abs(v or 0):,.0f}".replace(",", ".")) if v is not None else "—"


def _sp(v):
    """Valor con signo para efectos en caja: +35.700 / −142.800."""
    v = v or 0
    return ("+" if v > 0 else "−" if v < 0 else "") + f"{abs(v):,.0f}".replace(",", ".")


def _c(v):
    v = float(v or 0)
    return f"{v:g}".replace(".", ",")


MEDIOS = {"efectivo": "efectivo", "banco": "banco", "transferencia": "transferencia", "tarjeta": "tarjeta", "tarjeta_debito": "tarjeta débito",
          "tarjeta_credito": "tarjeta crédito", "credito": "a crédito", "cheque": "cheque", "nequi": "Nequi", "daviplata": "Daviplata"}


def instalar(ns):
    app, db, rows = ns["app"], ns["db"], ns["rows"]
    instructor_requerido = ns["instructor_requerido"]
    libro_de = ns["libro_de"]
    NOMBRE_DOC = ns.get("NOMBRE_DOC", {})
    A1 = "ficha_actual" in ns

    def _cols(t):
        return {r[1] for r in db().execute(f'PRAGMA table_info("{t}")')}

    # ------------------------------------------------------------ leer un libro
    def familia(d):
        t = d["tipo"]
        ref = (d.get("referencia") or "").upper()
        if t in ("FV", "POS"):
            return "venta"
        if t in ("FC", "DS"):
            return "compra"
        if t == "CC" and ref == "SALDO INICIAL":
            return "saldo_inicial"
        if t == "CC" and ref == "INV. INICIAL":
            return "inv_inicial"
        return t

    NOM_FAM = {"venta": "Venta", "compra": "Compra", "saldo_inicial": "Saldos iniciales", "inv_inicial": "Inventario inicial"}

    def leer(lid, hasta):
        con = db()
        cuentas = {r["codigo"]: r["nombre"] for r in con.execute("SELECT codigo, nombre FROM cuentas WHERE empresa_id=?", (lid,))}
        tnom = {r["id"]: r["nombre"] for r in con.execute("SELECT id, nombre FROM terceros WHERE empresa_id=?", (lid,))}
        bnom = {r["id"]: r["nombre"] for r in con.execute("SELECT id, nombre FROM bancos WHERE empresa_id=?", (lid,))}
        prods = {r["id"]: dict(r) for r in con.execute("SELECT * FROM productos WHERE empresa_id=?", (lid,))}
        dcols = _cols("documentos")
        asis = {}
        for a in rows(con.execute("SELECT * FROM asientos WHERE empresa_id=? ORDER BY id", (lid,))):
            asis.setdefault(a["documento_id"], []).append(a)
        docs, anulados = [], []
        for d in rows(con.execute("SELECT * FROM documentos WHERE empresa_id=? AND fecha<=? ORDER BY fecha, id", (lid, hasta))):
            try:
                det = json.loads(d.get("detalle") or "[]")
            except ValueError:
                det = []
            items_raw = det.get("items", []) if isinstance(det, dict) else (det if isinstance(det, list) else [])
            items = []
            for it in items_raw:
                if not isinstance(it, dict):
                    continue
                p = prods.get(it.get("producto_id")) if it.get("producto_id") else None
                items.append({"nombre": (p or {}).get("nombre") or it.get("nombre") or it.get("descripcion") or it.get("concepto") or "",
                              "codigo": (p or {}).get("codigo") or it.get("codigo") or "",
                              "cantidad": float(it.get("cantidad") or 0), "precio": float(it.get("precio", it.get("costo", it.get("valor", 0))) or 0),
                              "iva_pct": it.get("iva_pct") if it.get("iva_pct") is not None else None,
                              "cuenta": it.get("cuenta") or ""})
            pagos = det.get("pagos") if isinstance(det, dict) else None
            lin = asis.get(d["id"], [])
            neto = {}
            for l in lin:
                neto[l["cuenta"]] = neto.get(l["cuenta"], 0) + (l["debito"] or 0) - (l["credito"] or 0)
            caja = sum(v for k, v in neto.items() if k.startswith(CAJA))
            banco = sum(v for k, v in neto.items() if k.startswith(BANCO))
            pend = ("asiento_estado" in dcols) and d.get("asiento_estado") == "pendiente"
            x = {"id": d["id"], "tipo": d["tipo"], "fam": familia(d), "nombre_tipo": NOMBRE_DOC.get(d["tipo"], d["tipo"]), "numero": d["numero"],
                 "fecha": d["fecha"], "tercero": tnom.get(d.get("tercero_id")) or "", "forma": d.get("forma") or "", "medio": d.get("medio") or "",
                 "banco": bnom.get(d.get("banco_id")) or "", "referencia": d.get("referencia") or "", "observaciones": d.get("observaciones") or "",
                 "subtotal": d.get("subtotal") or 0, "iva": d.get("iva") or 0, "total": d.get("total") or 0, "items": items,
                 "pagos": [{"medio": p.get("medio"), "valor": p.get("valor") or 0} for p in (pagos or []) if isinstance(p, dict)],
                 "asiento": [{"cuenta": l["cuenta"], "nombre": cuentas.get(l["cuenta"], ""), "debito": l["debito"] or 0, "credito": l["credito"] or 0} for l in lin],
                 "neto": neto, "caja": caja, "banco_ef": banco, "pendiente": bool(pend), "estado": d["estado"],
                 "turno_id": d.get("turno_id") if "turno_id" in dcols else None, "creado": d.get("creado") or ""}
            if d["estado"] == "activo":
                docs.append(x)
            else:
                anulados.append(x)
        return {"docs": docs, "anulados": anulados, "cuentas": cuentas}

    # ------------------------------------------------------------ emparejar documentos de la clave con los del aprendiz
    def medios_de(d):
        if d["pagos"]:
            return sorted({p["medio"] for p in d["pagos"] if p.get("medio")})
        if d["forma"] == "credito":
            return ["credito"]
        return [d["medio"]] if d["medio"] else []

    def puntaje(k, m, rk, rm, n):
        if k["fam"] != m["fam"]:
            return -1
        s = 1.0
        if abs((k["total"] or 0) - (m["total"] or 0)) <= 1:
            s += 4
        elif k["total"] and abs((k["total"] or 0) - (m["total"] or 0)) / k["total"] < 0.2:
            s += 1
        pt = _parecido(k["tercero"], m["tercero"]) if (k["tercero"] or m["tercero"]) else 0.6
        if generico(k["tercero"]) and generico(m["tercero"]):
            pt = 1
        s += (1 if generico(k["tercero"]) else 3) * pt if pt >= 0.6 else 0
        hit_r = None
        if con_productos(k, m):
            nk = {_norm(i["nombre"]) for i in k["items"] if es_producto(i, k)}
            nm = {_norm(i["nombre"]) for i in m["items"] if es_producto(i, m)}
            hit = sum(1 for a in nk if any(_parecido(a, b) >= 0.7 for b in nm))
            hit_r = hit / max(len(nk), len(nm), 1)
            s += 2.5 * hit_r
        # 2026-12-04: si el valor es muy distinto y los productos tampoco coinciden, NO es el mismo documento
        # (antes se emparejaba igual y salían 8-10 «errores» falsos en cadena: productos, subtotal, total, asiento…)
        tk, tm = abs(k["total"] or 0), abs(m["total"] or 0)
        if tk > 1 and tm > 1 and abs(tk - tm) / max(tk, tm) > 0.25 and (hit_r is None or hit_r < 0.5):
            return -1
        if medios_de(k) == medios_de(m):
            s += 1
        if k["forma"] == m["forma"]:
            s += 0.5
        if k["referencia"] and _norm(k["referencia"]) == _norm(m["referencia"]):
            s += 1
        if abs((k["caja"] or 0) - (m["caja"] or 0)) <= 1 and abs((k["banco_ef"] or 0) - (m["banco_ef"] or 0)) <= 1 and not m["pendiente"]:
            s += 0.5
        s += 0.6 * (1 - abs(rk - rm) / max(n, 1))
        return s

    def con_productos(k, m):
        """Solo ventas y compras de mercancía se comparan producto por producto. Los recibos, egresos, comprobantes y
        notas no tienen «productos» (lo que trae la clave ahí es la descripción): se comparan por valor y asiento."""
        return k["fam"] in ("venta", "compra") and any(es_producto(i, k) for i in k["items"]) or \
            m["fam"] in ("venta", "compra") and any(es_producto(i, m) for i in m["items"])

    def es_producto(i, d):
        """Una línea de mercancía (no un gasto o servicio que se lleva directo a una cuenta 5xxx o 6xxx)."""
        cta = str(i.get("cuenta") or "")
        if i.get("codigo") or cta.startswith("14"):
            return True
        if cta:
            return False
        neto = d.get("neto") or {}
        return not neto or any(str(c).startswith("14") for c in neto)  # sin cuenta: es mercancía si el documento mueve inventario (o no se sabe)

    def generico(t):
        """Cliente de mostrador: «Consumidor final», «Clientes varios (ventas de contado)»… son el mismo para la revisión."""
        n = _norm(t)
        return n in ("", "consumidor final", "cliente general", "cliente mostrador") or n.startswith("clientes varios") or n.startswith("cliente varios")

    def emparejar(K, M):
        n = max(len(K), len(M), 1)
        pares = []
        for i, k in enumerate(K):
            for j, m in enumerate(M):
                p = puntaje(k, m, i, j, n)
                if p >= 4.5:
                    pares.append((p, i, j))
        pares.sort(reverse=True)
        uk, um, par = set(), set(), {}
        for p, i, j in pares:
            if i in uk or j in um:
                continue
            uk.add(i)
            um.add(j)
            par[i] = j
        return par

    # ------------------------------------------------------------ comparar un par de documentos campo por campo
    def comparar_docs(k, m, si_fecha):
        dif = []

        def add(campo, cl, mi, txt, nivel="mal"):
            dif.append({"campo": campo, "clave": cl, "mio": mi, "txt": txt, "nivel": nivel})

        if (k["tercero"] or m["tercero"]) and _parecido(k["tercero"], m["tercero"]) < 0.75 and not (generico(k["tercero"]) and generico(m["tercero"])):
            quien = "Proveedor" if k["fam"] == "compra" else "Cliente" if k["fam"] == "venta" else "Tercero"
            add("tercero", k["tercero"], m["tercero"], f"{quien}: en la clave es «{k['tercero'] or 'sin tercero'}» y registró «{m['tercero'] or 'sin tercero'}».")
        if k["forma"] and m["forma"] and k["forma"] != m["forma"]:
            add("forma", k["forma"], m["forma"], f"Forma de pago: en la clave es {'a crédito' if k['forma'] == 'credito' else 'de contado'} y la registró {'a crédito' if m['forma'] == 'credito' else 'de contado'}.")
        mk, mm = medios_de(k), medios_de(m)
        if k["forma"] == m["forma"] and mk != mm and (mk or mm):
            add("medio", ", ".join(MEDIOS.get(x, x) for x in mk), ", ".join(MEDIOS.get(x, x) for x in mm),
                f"Medio de pago: en la clave es {' + '.join(MEDIOS.get(x, x) for x in mk) or '—'} y registró {' + '.join(MEDIOS.get(x, x) for x in mm) or '—'}.")
        elif k["pagos"] and m["pagos"] and len(k["pagos"]) > 1:
            vk = {p["medio"]: p["valor"] for p in k["pagos"]}
            vm = {p["medio"]: p["valor"] for p in m["pagos"]}
            for me in sorted(set(vk) | set(vm)):
                if abs((vk.get(me) or 0) - (vm.get(me) or 0)) > 1:
                    add("pago", _p(vk.get(me)), _p(vm.get(me)), f"Pago en {MEDIOS.get(me, me)}: en la clave {_p(vk.get(me))} y registró {_p(vm.get(me))}.")
        # productos
        usados = set()
        prod = con_productos(k, m)
        k_items = [i for i in k["items"] if es_producto(i, k)] if prod else []
        m_items = [i for i in m["items"] if es_producto(i, m)] if prod else []
        seguro = lambda i: bool(i["codigo"]) or str(i.get("cuenta") or "").startswith("14")
        if k_items and not m_items:  # el aprendiz lo llevó como gasto: lo que la clave no dice qué es, no se cuenta como producto
            k_items = [i for i in k_items if seguro(i)]
        if m_items and not k_items:
            m_items = [i for i in m_items if seguro(i)]
        k = dict(k, items=k_items)
        m = dict(m, items=m_items)
        for ik in k["items"]:
            mejor, pm = None, 0
            for j, im in enumerate(m["items"]):
                if j in usados:
                    continue
                if ik["codigo"] and ik["codigo"] == im["codigo"]:
                    p = 1.0
                elif not ik["codigo"] and not im["codigo"] and ik["cuenta"] and ik["cuenta"] == im["cuenta"]:
                    p = 0.95  # gasto o servicio sin producto: se reconoce por la cuenta
                else:
                    p = _parecido(ik["nombre"], im["nombre"])
                    if p < 0.6 and not ik["codigo"] and abs(ik["cantidad"] - im["cantidad"]) < 0.0001 and abs(ik["precio"] - im["precio"]) <= 1:
                        p = 0.6  # la clave lo llama distinto, pero es la misma línea (misma cantidad y precio)
                if p > pm:
                    mejor, pm = j, p
            if mejor is None or pm < 0.6:
                add("producto", ik["nombre"], "", f"Producto: le falta «{ik['nombre']}» ({_c(ik['cantidad'])} u a {_p(ik['precio'])}).")
                continue
            usados.add(mejor)
            im = m["items"][mejor]
            if abs(ik["cantidad"] - im["cantidad"]) > 0.0001:
                add("cantidad", _c(ik["cantidad"]), _c(im["cantidad"]), f"Cantidad de «{ik['nombre']}»: en la clave {_c(ik['cantidad'])} y registró {_c(im['cantidad'])}.")
            if abs(ik["precio"] - im["precio"]) > 1:
                add("precio", _p(ik["precio"]), _p(im["precio"]), f"Precio de «{ik['nombre']}»: en la clave {_p(ik['precio'])} y registró {_p(im['precio'])}.")
            if ik["iva_pct"] is not None and im["iva_pct"] is not None and abs(float(ik["iva_pct"]) - float(im["iva_pct"])) > 0.01:
                add("iva_pct", f"{float(ik['iva_pct']):g} %", f"{float(im['iva_pct']):g} %", f"IVA de «{ik['nombre']}»: en la clave {float(ik['iva_pct']):g} % y registró {float(im['iva_pct']):g} %.")
        for j, im in enumerate(m["items"]):
            if j not in usados:
                add("producto", "", im["nombre"], f"Producto: le sobra «{im['nombre']}» ({_c(im['cantidad'])} u a {_p(im['precio'])}), no va en este documento.")
        # totales
        for campo, nom in (("subtotal", "Subtotal"), ("iva", "IVA"), ("total", "Total")):
            if abs((k[campo] or 0) - (m[campo] or 0)) > 1 and (campo == "total" or (k["fam"] in ("venta", "compra") and (k["items"] or m["items"]))):
                add(campo, _p(k[campo]), _p(m[campo]), f"{nom}: en la clave {_p(k[campo])} y registró {_p(m[campo])}.")
        # asiento
        if m["pendiente"] and not k["pendiente"]:
            add("asiento", "", "pendiente", "No ha elaborado el asiento: este documento todavía no cuenta en los libros (no mueve caja, bancos ni ninguna cuenta).")
        elif not k.get("sin_asiento") and (k["neto"] or m["neto"]):
            nk, nm = dict(k["neto"]), dict(m["neto"])
            for c in list(nk):
                if c in nm and abs(nk[c] - nm[c]) <= 1:
                    nk.pop(c)
                    nm.pop(c)
            # misma plata en otra cuenta
            for c in list(nk):
                for c2 in list(nm):
                    if c2 not in nk and abs(nk[c] - nm[c2]) <= 1:
                        add("cuenta", c, c2, f"Asiento: usó la cuenta {c2} {m.get('_cn', {}).get(c2, '')} en vez de la {c} {k.get('_cn', {}).get(c, '')} ({_p(nk[c])} {'débito' if nk[c] > 0 else 'crédito'}).".replace("  ", " "))
                        nk.pop(c)
                        nm.pop(c2)
                        break
            for c in sorted(set(nk) | set(nm)):
                vk, vm = nk.get(c, 0), nm.get(c, 0)
                if abs(vk - vm) <= 1:
                    continue
                nomc = k.get("_cn", {}).get(c) or m.get("_cn", {}).get(c, "")
                lado = lambda v: f"{_p(v)} {'débito' if v > 0 else 'crédito'}" if abs(v) > 0.5 else "nada"
                if c not in nm or abs(vm) <= 0.5:
                    t = f"Asiento: le falta la cuenta {c} {nomc} por {lado(vk)}."
                elif c not in nk or abs(vk) <= 0.5:
                    t = f"Asiento: le sobra la cuenta {c} {nomc} por {lado(vm)}."
                elif vk * vm < 0:
                    t = f"Asiento: la cuenta {c} {nomc} está al revés: en la clave {lado(vk)} y registró {lado(vm)}."
                else:
                    t = f"Asiento: la cuenta {c} {nomc} en la clave es {lado(vk)} y registró {lado(vm)}."
                add("asiento", lado(vk), lado(vm), t.replace("  ", " "))
        # fecha
        if si_fecha and m["fam"] != "saldo_inicial" and m["fecha"] < si_fecha and k["fecha"] != m["fecha"]:
            add("fecha", k["fecha"], m["fecha"], f"Fecha: lo registró el {m['fecha']}, ANTES de sus saldos iniciales (del {si_fecha}); en ese momento su caja y su banco todavía no tienen dinero.")
        elif si_fecha and m["fam"] != "saldo_inicial" and m["fecha"] < si_fecha:
            pass  # la fecha del documento está bien: lo que está mal es la fecha de los saldos iniciales (un solo error, ver «si_tarde»)
        elif k["fecha"] != m["fecha"]:
            add("fecha", k["fecha"], m["fecha"], f"Fecha: en la clave {k['fecha']} y registró {m['fecha']}.", "info")
        return dif

    def resumen_doc(d):
        if not d:
            return None
        return {k: d[k] for k in ("id", "tipo", "nombre_tipo", "numero", "fecha", "tercero", "forma", "medio", "banco", "referencia", "total", "subtotal",
                                  "iva", "items", "pagos", "asiento", "pendiente", "caja", "banco_ef", "turno_id", "observaciones")}

    def turnos_de(lid):
        try:
            out = []
            for t in rows(db().execute("SELECT * FROM pos_turnos WHERE empresa_id=? ORDER BY id", (lid,))):
                n = db().execute("SELECT COUNT(*) FROM documentos WHERE turno_id=? AND estado='activo'", (t["id"],)).fetchone()[0]
                tv = db().execute("SELECT COALESCE(SUM(total),0) FROM documentos WHERE turno_id=? AND estado='activo'", (t["id"],)).fetchone()[0]
                esperado = t["esperado"]
                if t["estado"] == "abierto" and "resumen_turno" in ns:
                    try:
                        esperado = ns["resumen_turno"](t)["esperado"]
                    except Exception:
                        pass
                out.append({"id": t["id"], "fecha": t["fecha"], "estado": t["estado"], "base": t["base"] or 0, "esperado": esperado, "real": t["real"],
                            "diferencia": t["diferencia"], "ventas": n, "total_ventas": tv})
            return out
        except Exception:
            return []

    def comparar_turnos(tk, tm):
        tk = [t for t in tk if t["ventas"]] or tk[:1]
        out = []
        for t in tk:
            cand = sorted(tm, key=lambda x: (-(x["ventas"] or 0), x["id"]))
            m = cand[0] if cand else None
            dif = []
            if not m:
                dif.append("No ha abierto ningún turno de caja en el POS.")
            else:
                if m["estado"] != "cerrado":
                    dif.append("El turno sigue abierto: falta cerrarlo con el conteo del dinero.")
                if abs((t["base"] or 0) - (m["base"] or 0)) > 1:
                    dif.append(f"Base de apertura: en la clave {_p(t['base'])} y en su turno abrió con {_p(m['base'])}.")
                if t["ventas"] != m["ventas"]:
                    dif.append(f"Ventas dentro del turno: en la clave {t['ventas']} y en su turno {m['ventas']} (alguna venta quedó por fuera del turno, repetida o le falta).")
                if abs((t["total_ventas"] or 0) - (m["total_ventas"] or 0)) > 1:
                    dif.append(f"Total vendido en el turno: en la clave {_p(t['total_ventas'])} y en su turno {_p(m['total_ventas'])}.")
                if m["estado"] == "cerrado" and t["esperado"] is not None and abs((t["esperado"] or 0) - (m["esperado"] or 0)) > 1:
                    dif.append(f"Efectivo esperado al cerrar: en la clave {_p(t['esperado'])} y en su cierre {_p(m['esperado'])}.")
                if m["estado"] == "cerrado" and abs((t["diferencia"] or 0) - (m["diferencia"] or 0)) > 1:
                    d = m["diferencia"] or 0
                    dif.append(f"Diferencia del arqueo: en la clave {_p(t['diferencia'])} y cerró con {'sobrante' if d > 0 else 'faltante'} de {_p(d)} "
                               f"(contó {_p(m['real'])} y el sistema esperaba {_p(m['esperado'])}). Ese {'sobrante' if d > 0 else 'faltante'} se registró solo como ajuste AC y cambia la caja.")
            for x in tm:
                if x is m:
                    continue
                d = x["diferencia"] or 0
                if x["estado"] == "cerrado" and abs(d) >= 1:
                    dif.append(f"Además tiene el turno {x['id']} cerrado con {'sobrante' if d > 0 else 'faltante'} de {_p(d)} (abrió con base {_p(x['base'])}, "
                               f"el sistema esperaba {_p(x['esperado'])} y contó {_p(x['real'])}). Ese turno generó un ajuste AC que la clave no tiene.")
                elif x["estado"] == "abierto":
                    dif.append(f"Además tiene el turno {x['id']} abierto ({x['ventas']} venta(s)).")
            out.append({"clave": t, "mio": m, "otros": [x for x in tm if x is not m], "dif": dif, "ok": bool(m) and not dif})
        return out

    # ------------------------------------------------------------ la comparación completa
    def paso_a_paso(clave_id, libro_id, hasta):
        if isinstance(clave_id, dict):  # clave cargada desde Excel (no es un libro)
            K = {"docs": [dict(d) for d in clave_id["docs"] if (d.get("fecha") or "") <= hasta], "anulados": [], "cuentas": {}}
        else:
            K = leer(clave_id, hasta)
        M = leer(libro_id, hasta)
        for d in K["docs"]:
            d["_cn"] = K["cuentas"]
        for d in M["docs"]:
            d["_cn"] = M["cuentas"]
        kd, md = K["docs"], M["docs"]
        par = emparejar(kd, md)
        inv = {j: i for i, j in par.items()}
        si_fecha = min((d["fecha"] for d in md if d["fam"] == "saldo_inicial"), default=None)
        # saldo de caja y bancos del aprendiz en el orden de SU libro (por fecha), como lo ve «Errores»
        s_c = s_b = 0
        libro_caja, primero_neg = {}, None
        for d in md:
            s_c += d["caja"]
            s_b += d["banco_ef"]
            libro_caja[d["id"]] = (s_c, s_b)
            if s_c < -0.5 and primero_neg is None:
                primero_neg = d
        # orden para mostrar: el de la clave; lo que sobra va después del documento suyo anterior
        filas = []
        sobra_desp = {}
        ultimo = -1
        for j, m in enumerate(md):
            if j in inv:
                ultimo = inv[j]
            else:
                sobra_desp.setdefault(ultimo, []).append(j)
        firmas = {}
        for j, m in enumerate(md):
            firmas.setdefault((m["fam"], round(m["total"] or 0), _norm(m["tercero"])), []).append(j)

        def fila_sobra(j):
            m = md[j]
            rep = [md[x]["numero"] for x in firmas[(m["fam"], round(m["total"] or 0), _norm(m["tercero"]))] if x != j]
            if m["tipo"] == "AC":
                nota = "Es el ajuste automático del arqueo: su turno cerró con diferencia (sobrante o faltante) y la clave no tiene. Revise el conteo del cierre."
            elif rep:
                nota = f"Parece repetido: tiene otro igual ({', '.join(rep)}). Si es el mismo movimiento, debe anular uno."
            else:
                nota = "Este documento no está en la clave: registró algo que no iba (o con datos tan distintos que no se pudo reconocer)."
            return {"estado": "sobra", "k": None, "m": m, "dif": [], "nota": nota}

        for j in sobra_desp.get(-1, []):
            filas.append(fila_sobra(j))
        for i, k in enumerate(kd):
            if i in par:
                m = md[par[i]]
                dif = comparar_docs(k, m, si_fecha)
                estado = "dif" if any(x["nivel"] != "info" for x in dif) else "ok"
                filas.append({"estado": estado, "k": k, "m": m, "dif": dif, "nota": ""})
            else:
                filas.append({"estado": "falta", "k": k, "m": None, "dif": [],
                              "nota": "No registró este documento" + ((f": por eso desde aquí su caja tiene {_p(k['caja'])} de más." if k["caja"] < 0 else f": por eso desde aquí a su caja le faltan {_p(k['caja'])}.") if abs(k["caja"]) > 0.5 else ".")})
            for j in sobra_desp.get(i, []):
                filas.append(fila_sobra(j))
        # saldos corridos en ese orden y dónde empieza la diferencia
        ck = cm = bk = bm = 0
        pdc = pdb = None
        for n, f in enumerate(filas):
            k, m = f["k"], f["m"]
            ek = k["caja"] if k else 0
            em = m["caja"] if m else 0
            ebk = k["banco_ef"] if k else 0
            ebm = m["banco_ef"] if m else 0
            ck += ek
            cm += em
            bk += ebk
            bm += ebm
            f["caja"] = {"ek": ek, "em": em, "k": ck, "m": cm, "ok": abs(ck - cm) <= 1, "mueve": abs(ek) > 0.5 or abs(em) > 0.5}
            f["bancos"] = {"ek": ebk, "em": ebm, "k": bk, "m": bm, "ok": abs(bk - bm) <= 1, "mueve": abs(ebk) > 0.5 or abs(ebm) > 0.5}
            if pdc is None and abs(ck - cm) > 1:
                pdc = n
                f["inicio_dif_caja"] = True
            if pdb is None and abs(bk - bm) > 1:
                pdb = n
                f["inicio_dif_banco"] = True
            if m:
                sc, sb = libro_caja.get(m["id"], (None, None))
                f["libro_caja"] = sc
                f["libro_banco"] = sb
                if primero_neg and m["id"] == primero_neg["id"]:
                    f["queda_negativo"] = True
        # ¿por qué la caja queda en negativo?
        negativo = None
        if primero_neg:
            razones = []
            if si_fecha and primero_neg["fecha"] < si_fecha:
                razones.append(f"Sus saldos iniciales tienen fecha {si_fecha}, pero {primero_neg['numero']} tiene fecha {primero_neg['fecha']} (anterior). "
                               f"En el libro, ordenado por fecha, ese pago sale de una caja que todavía no tiene dinero. Corrija la fecha del saldo inicial o la de los documentos.")
            antes = [f for f in filas if f["caja"]["mueve"] and abs(f["caja"]["ek"] - f["caja"]["em"]) > 1
                     and ((f["m"] and f["m"]["fecha"] <= primero_neg["fecha"]) or (not f["m"] and f["k"] and f["k"]["fecha"] <= primero_neg["fecha"]))]
            for f in antes:
                d = f["m"] or f["k"]
                if f["estado"] == "falta":
                    razones.append(f"Le falta {f['k']['numero']} ({NOM_FAM.get(f['k']['fam'], f['k']['nombre_tipo'])} del {f['k']['fecha']}), que en la clave mueve la caja {_sp(f['caja']['ek'])}.")
                elif f["estado"] == "sobra":
                    razones.append(f"{d['numero']} no está en la clave y saca de caja {_sp(f['caja']['em'])}. {f['nota']}")
                else:
                    det = " ".join(x["txt"] for x in f["dif"] if x["campo"] in ("medio", "forma", "asiento", "cuenta", "total", "pago")) or "revise el documento"
                    razones.append(f"{f['m']['numero']}: en la clave mueve la caja {_sp(f['caja']['ek'])} y en su libro {_sp(f['caja']['em'])}. {det}")
            if not razones:
                razones.append("Revise la fecha de los documentos: en la clave el dinero entra antes de salir.")
            negativo = {"numero": primero_neg["numero"], "fecha": primero_neg["fecha"], "saldo": libro_caja[primero_neg["id"]][0], "razones": razones}
        tk = (clave_id.get("turnos") or []) if isinstance(clave_id, dict) else turnos_de(clave_id)
        tm = turnos_de(libro_id)
        turnos = comparar_turnos(tk, tm) if tk else []
        cuenta = {e: sum(1 for f in filas if f["estado"] == e) for e in ("ok", "dif", "falta", "sobra")}
        for f in filas:
            f["k"] = resumen_doc(f["k"])
            f["m"] = resumen_doc(f["m"])
        return {"filas": filas, "resumen": dict(cuenta, pasos=len(kd), primera_dif_caja=pdc, primera_dif_banco=pdb,
                                                caja_final={"k": ck, "m": cm}, bancos_final={"k": bk, "m": bm}),
                "negativo": negativo, "turnos": turnos, "anulados": [resumen_doc(d) for d in M["anulados"]], "si_fecha": si_fecha,
                "si_tarde": ({"fecha": si_fecha, "doc": next((d for d in md if d["fam"] == "saldo_inicial"), {}).get("id"),
                              "numero": next((d for d in md if d["fam"] == "saldo_inicial"), {}).get("numero"),
                              "antes": [d["numero"] + " (" + d["fecha"] + ")" for d in md if d["fam"] != "saldo_inicial" and d["fecha"] < si_fecha]}
                             if si_fecha and any(d["fam"] != "saldo_inicial" and d["fecha"] < si_fecha for d in md) else None)}

    # ------------------------------------------------------------ ajustes guardados (tabla settings)
    def _get(k, defecto=None):
        try:
            r = db().execute("SELECT v FROM settings WHERE k=?", (k,)).fetchone()
            return json.loads(r[0]) if r and r[0] else defecto
        except Exception:
            return defecto

    def _set(k, v):
        con = db()
        con.execute("CREATE TABLE IF NOT EXISTS settings (k TEXT PRIMARY KEY, v TEXT)")
        con.execute("INSERT INTO settings(k, v) VALUES(?, ?) ON CONFLICT(k) DO UPDATE SET v=excluded.v", (k, json.dumps(v, ensure_ascii=False)))
        con.commit()

    def _ficha(grupo=None):
        if not A1:
            return 0
        try:
            return ns["ficha_de_empresa"](grupo) if grupo else ns["ficha_actual"]()
        except Exception:
            return 1

    # ------------------------------------------------------------ clave paso a paso en Excel
    COLS = ["Paso", "Documento", "Fecha", "Tercero", "Forma de pago", "Medio de pago", "Producto o concepto", "Cantidad", "Precio unitario",
            "IVA %", "Total del documento", "Caja (+ entra / - sale)", "Bancos (+ entra / - sale)"]
    DOCS_XL = {"saldo inicial": ("CC", "SALDO INICIAL"), "saldos iniciales": ("CC", "SALDO INICIAL"), "inventario inicial": ("CC", "INV. INICIAL"),
               "compra": ("FC", ""), "factura de compra": ("FC", ""), "venta pos": ("POS", ""), "pos": ("POS", ""), "venta": ("POS", ""),
               "factura de venta": ("FV", ""), "recibo de caja": ("RC", ""), "recibo": ("RC", ""), "egreso": ("CE", ""), "comprobante de egreso": ("CE", ""),
               "consignacion": ("CONS", ""), "consignacion / traslado": ("CONS", ""), "traslado": ("CONS", ""), "ajuste de arqueo": ("AC", ""),
               "nota bancaria": ("NB", ""), "comprobante contable": ("CC", ""), "comprobante": ("CC", "")}
    NOM_XL = {"FC": "Compra", "POS": "Venta POS", "FV": "Factura de venta", "RC": "Recibo de caja", "CE": "Egreso", "CONS": "Consignación",
              "AC": "Ajuste de arqueo", "NB": "Nota bancaria", "CC": "Comprobante contable"}
    MEDIO_XL = {"efectivo": "efectivo", "banco": "banco", "transferencia": "transferencia", "tarjeta": "tarjeta", "tarjeta debito": "tarjeta_debito",
                "debito": "tarjeta_debito", "tarjeta credito": "tarjeta_credito", "cheque": "cheque", "credito": "credito", "a credito": "credito"}

    def _num(v):
        if v is None or v == "":
            return None
        if isinstance(v, (int, float)):
            return float(v)
        t = str(v).replace("$", "").replace(" ", "").strip()
        neg = t.startswith("-") or t.startswith("−")
        t = t.lstrip("-−+")
        if "," in t and "." in t:
            t = t.replace(".", "").replace(",", ".")
        elif re.search(r",\d{1,2}$", t):
            t = t.replace(",", ".")
        else:
            t = re.sub(r"[.,](?=\d{3}(\D|$))", "", t)
        try:
            return -float(t) if neg else float(t)
        except ValueError:
            return None

    def _fecha(v):
        if isinstance(v, (int, float)) and v > 20000:  # número de serie de Excel
            from datetime import date, timedelta
            return (date(1899, 12, 30) + timedelta(days=int(v))).isoformat()
        t = str(v or "").strip()[:10]
        m = re.match(r"^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$", t)
        if m:
            return f"{m.group(3)}-{int(m.group(2)):02d}-{int(m.group(1)):02d}"
        return t

    def leer_excel_pasos(stream):
        hojas = __import__("excel_simple").leer(stream)
        for _, filas in hojas:
            cab, idx = None, {}
            pasos, orden = {}, []
            ultimo = None
            for fila in filas:
                celdas = [("" if c is None else c) for c in fila]
                if cab is None:
                    txt = [_norm(str(c).lstrip("#")) for c in celdas]
                    if "paso" in txt and "documento" in txt:
                        cab = txt
                        for j, t in enumerate(txt):
                            for nom, clave in (("paso", "paso"), ("documento", "doc"), ("fecha", "fecha"), ("tercero", "tercero"), ("forma", "forma"),
                                               ("medio", "medio"), ("producto", "producto"), ("cantidad", "cant"), ("precio", "precio"), ("iva", "iva"),
                                               ("total", "total"), ("caja", "caja"), ("banco", "bancos")):
                                if t.startswith(nom) and clave not in idx:
                                    idx[clave] = j
                    continue
                val = lambda k: celdas[idx[k]] if k in idx and idx[k] < len(celdas) else ""
                if not any(str(c).strip() for c in celdas):
                    continue
                paso = str(val("paso")).strip()
                if paso.endswith(".0"):
                    paso = paso[:-2]
                docn = _norm(val("doc"))
                if not paso and not docn and ultimo:
                    paso = ultimo
                if not paso:
                    continue
                if paso not in pasos:
                    tipo, ref = DOCS_XL.get(docn, (None, None))
                    if not tipo:
                        raise ValueError(f"Paso {paso}: no reconozco el documento «{val('doc')}». Use: Saldo inicial, Compra, Venta POS, Factura de venta, Recibo de caja, Egreso, Consignación, Ajuste de arqueo, Nota bancaria o Comprobante contable.")
                    forma = "credito" if "credito" in _norm(val("forma")) else "contado"
                    medio = MEDIO_XL.get(_norm(val("medio")), _norm(val("medio")))
                    if forma == "credito":
                        medio = ""
                    pasos[paso] = {"tipo": tipo, "referencia": ref, "fecha": _fecha(val("fecha")), "tercero": str(val("tercero")).strip(), "forma": forma,
                                   "medio": medio, "items": [], "total": _num(val("total")), "caja": _num(val("caja")), "banco_ef": _num(val("bancos"))}
                    orden.append(paso)
                d = pasos[paso]
                for k, v in (("total", _num(val("total"))), ("caja", _num(val("caja"))), ("banco_ef", _num(val("bancos")))):
                    if d[k] is None and v is not None:
                        d[k] = v
                prod = str(val("producto")).strip()
                if prod:
                    iva = _num(val("iva"))
                    if iva is not None and 0 < iva <= 1:
                        iva *= 100
                    d["items"].append({"nombre": prod, "codigo": "", "cantidad": _num(val("cant")) or 1, "precio": _num(val("precio")) or 0, "iva_pct": iva, "cuenta": ""})
                ultimo = paso
            if not orden:
                continue
            docs = []
            for n, paso in enumerate(orden):
                d = pasos[paso]
                sub = sum(i["cantidad"] * i["precio"] for i in d["items"])
                iva = sum(i["cantidad"] * i["precio"] * (i["iva_pct"] or 0) / 100 for i in d["items"])
                total = d["total"] if d["total"] is not None else round(sub + iva)
                caja, banco = d["caja"], d["banco_ef"]
                if caja is None and banco is None:  # deducir de la forma y el medio de pago
                    caja = banco = 0
                    signo = {"POS": 1, "FV": 1, "RC": 1, "FC": -1, "CE": -1}.get(d["tipo"], 0)
                    if d["tipo"] == "CONS":
                        caja, banco = (-total, total) if d["medio"] in ("efectivo", "") else (total, -total)
                    elif d["forma"] == "contado" and signo:
                        if d["medio"] in ("efectivo", ""):
                            caja = signo * total
                        else:
                            banco = signo * total
                d.update(id=-(n + 1), fam=familia({"tipo": d["tipo"], "referencia": d["referencia"]}), nombre_tipo=NOMBRE_DOC.get(d["tipo"], d["tipo"]),
                         numero=f"Paso {paso}", banco="", observaciones="", subtotal=round(sub), iva=round(iva), total=total, pagos=[], asiento=[], neto={},
                         caja=caja or 0, banco_ef=banco or 0, pendiente=False, estado="activo", turno_id=None, creado="", sin_asiento=True)
                docs.append(d)
            docs.sort(key=lambda x: x["fecha"] or "")
            return docs
        return []

    def filas_excel(docs):
        filas = [["#" + COLS[0]] + COLS[1:]]
        for n, d in enumerate(docs, 1):
            nom = "Saldo inicial" if d["fam"] == "saldo_inicial" else "Inventario inicial" if d["fam"] == "inv_inicial" else NOM_XL.get(d["tipo"], d["tipo"])
            medio = "+".join(p["medio"] for p in d.get("pagos") or [] if p.get("medio")) or d.get("medio") or ""
            base = [n, nom, d["fecha"], d.get("tercero") or "", "crédito" if d.get("forma") == "credito" else ("contado" if d.get("forma") else ""),
                    medio.replace("_", " ")]
            its = d.get("items") or []
            caja, banco = round(d.get("caja") or 0), round(d.get("banco_ef") or 0)
            if not its:
                filas.append(base + ["", None, None, None, d.get("total") or 0, caja, banco])
            for j, i in enumerate(its):
                filas.append(base + [i["nombre"], i["cantidad"], i["precio"], i["iva_pct"], d.get("total") if j == 0 else None,
                                     caja if j == 0 else None, banco if j == 0 else None])
        return filas

    def xlsx(filas, nombre):
        datos = __import__("excel_simple").escribir([("Clave paso a paso", filas, [6, 18, 12, 30, 12, 14, 30, 9, 14, 7, 16, 16, 16]),
                                                     ("Cómo llenarla", [["#Cómo llenar la clave paso a paso"]] + [[t] for t in AYUDA_XL], [120])])
        return Response(datos, mimetype="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                        headers={"Content-Disposition": f'attachment; filename="{nombre}"'})

    AYUDA_XL = [
        "Cada fila es un producto de un documento. Si un documento tiene varios productos, repita el mismo número de Paso en varias filas.",
        "Documento: Saldo inicial, Compra, Venta POS, Factura de venta, Recibo de caja, Egreso, Consignación, Ajuste de arqueo, Nota bancaria o Comprobante contable.",
        "Fecha: 2026-11-25 o 25/11/2026. Forma de pago: contado o crédito. Medio de pago: efectivo, banco, transferencia, tarjeta débito, tarjeta crédito o cheque.",
        "IVA %: 19, 5 o 0. Total del documento: si lo deja vacío se calcula con cantidad x precio + IVA.",
        "Caja y Bancos: cuánto entra (+) o sale (-) de la caja y de los bancos con ese documento. Si los deja vacíos se calculan solos con la forma y el medio de pago.",
        "En el Saldo inicial escriba en Caja y en Bancos el saldo con que arranca la empresa.",
        "El asiento contable no se compara con esta clave (solo documentos, productos, valores, medios de pago y el movimiento de caja y bancos).",
    ]

    def claves_excel(ficha=None):
        lst = _get("claves_paso", []) or []
        return [c for c in lst if ficha is None or not A1 or c.get("ficha", 1) == ficha]

    def clave_excel(cid):
        return next((c for c in claves_excel() if c["id"] == cid), None)

    # ------------------------------------------------------------ opciones de clave para un libro
    def nombre_libro(lid):
        r = db().execute("SELECT e.nombre, e.dueno_id, u.nombre un, u.username, u.role FROM empresas e LEFT JOIN users u ON u.id=e.dueno_id WHERE e.id=?", (lid,)).fetchone()
        if not r:
            return ""
        quien = r["un"] or r["username"] or ""
        return f"{r['nombre']} · {'su libro (instructor)' if r['role'] == 'instructor' else quien}".strip(" ·")

    # ------------------------------------------------------------ libros de la misma práctica que cuadran con la clave de saldos
    def cuadre_libros(xid, ficha):
        """{libro: {"cuadra", "malas", "docs"}} de los libros de la práctica xid (misma ficha), frente a la clave de SALDOS del ejercicio.
        Sirve para comparar documento por documento cuando el ejercicio solo tiene saldos (Excel) y no un libro clave."""
        if not (A1 and xid) or "comparar" not in ns:
            return {}
        r = db().execute("SELECT * FROM ejercicios WHERE id=?", (xid,)).fetchone()
        if not r or not (r["clave_json"] or r["clave_id"]):
            return {}
        ej = dict(r)
        out = {}
        for e in db().execute("SELECT e.id, (SELECT COUNT(*) FROM documentos d WHERE d.empresa_id=e.id AND d.estado='activo') n FROM empresas e "
                              "WHERE e.ejercicio_id=? AND e.dueno_id IS NOT NULL AND COALESCE((SELECT ficha_id FROM empresas p WHERE p.id=e.grupo_id),1)=?",
                              (xid, ficha)):
            if not e["n"] or e["id"] == ej.get("clave_id"):
                continue
            try:
                c = ns["comparar"](ej, e["id"])
            except Exception:
                continue
            out[e["id"]] = {"cuadra": bool(c.get("cuadro")), "malas": (c.get("total") or 0) - (c.get("correctas") or 0), "docs": e["n"]}
        return out

    def mejor_ref(cu, excluir):
        """El libro que cuadra con la clave y tiene el número de documentos más común (así no le sobran pasos a los demás)."""
        ok = [(k, v) for k, v in cu.items() if v["cuadra"] and k != excluir]
        if not ok:
            return None
        cuantos = {}
        for _, v in ok:
            cuantos[v["docs"]] = cuantos.get(v["docs"], 0) + 1
        return sorted(ok, key=lambda kv: (-cuantos[kv[1]["docs"]], kv[0]))[0][0]

    def elegir(e, grupo, libro, ejs, pedido, guardada, propia):
        """Qué clave usar para este libro → (valor, aviso). Si la clave guardada es un libro que NO cuadra con la clave de saldos
        (o es el mismo libro que se revisa) se usa otro libro de la misma práctica que sí cuadra, y se avisa."""
        valor = pedido or guardada or (str(propia["clave_id"]) if propia else "none")
        xid = e.get("ejercicio_id") if A1 else None
        cu = cuadre_libros(xid, _ficha(grupo)) if xid else {}
        if not cu:
            return valor, None, cu
        try:
            v = int(valor)
        except (TypeError, ValueError):
            v = None
        alt = mejor_ref(cu, libro)
        nom = lambda lid: nombre_libro(lid).split(" · ")[-1]
        if valor == "none" and not pedido and guardada is None and alt:
            return str(alt), f"El ejercicio solo tiene clave de saldos. Para ver documento por documento se compara con el libro de {nom(alt)}, que cuadra con esa clave.", cu
        if v is not None and v in cu or v == libro:
            if v == libro or not cu.get(v, {}).get("cuadra"):
                motivo = "es el mismo libro que está revisando" if v == libro else f"no cuadra con la clave de saldos del ejercicio ({cu[v]['malas']} cuenta(s) distintas)"
                if pedido and v != libro:
                    return valor, f"Ojo: el libro escogido {motivo}; lo que salga como diferencia puede ser error de ese libro y no de este.", cu
                if alt:
                    return str(alt), f"La referencia guardada (libro de {nom(v)}) {motivo}. Se compara con el libro de {nom(alt)}, que sí cuadra con la clave.", cu
        return valor, None, cu

    def opciones(grupo, libro, ejs, cu=None, solo_propias=False):
        con = db()
        out = []
        vistos = set()
        cu = cu or {}
        # claves de ejercicios: la de este libro; en el taller general de Activos II también las demás
        todos = list(ejs)
        if not solo_propias:
            try:
                for x in ns["ejercicios_de"](None if not A1 else grupo, False):
                    if x["id"] not in [y["id"] for y in todos]:
                        todos.append(x)
            except Exception:
                pass
        for ej in todos:
            if ej.get("clave_id") and ej["clave_id"] != libro and ej["clave_id"] not in vistos:
                vistos.add(ej["clave_id"])
                out.append({"id": str(ej["clave_id"]), "nombre": f"Clave del ejercicio «{ej['titulo']}»", "hasta": ej["hasta"], "tipo": "ejercicio", "ej": ej["id"]})
        for c in claves_excel(_ficha(grupo)):
            out.append({"id": c["id"], "nombre": f"Excel: {c['nombre']} ({len(c['docs'])} pasos)", "tipo": "excel"})
        xid = None
        if A1 and "ejercicio_id" in _cols("empresas"):
            r = con.execute("SELECT ejercicio_id FROM empresas WHERE id=?", (libro,)).fetchone()
            xid = r[0] if r else None
        cond, args = "e.dueno_id IS NOT NULL AND e.id<>?", [libro]
        if A1:
            cond += " AND " + ("e.ejercicio_id=?" if xid else "e.ejercicio_id IS NULL")
            if xid:
                args.append(xid)
            cond += " AND COALESCE((SELECT ficha_id FROM empresas p WHERE p.id=e.grupo_id),1)=?"
            args.append(_ficha(grupo))
        q = (f"SELECT e.id, e.grupo_id, (SELECT COUNT(*) FROM documentos d WHERE d.empresa_id=e.id AND d.estado='activo') n FROM empresas e "
             f"WHERE {cond} ORDER BY (e.grupo_id=?) DESC, e.grupo_id, e.id")
        libs = []
        for r in con.execute(q, args + [grupo]):
            if r["n"] and r["id"] not in vistos:
                c = cu.get(r["id"])
                marca = ("✔ cuadra con la clave · " if c["cuadra"] else f"✘ no cuadra ({c['malas']}) · ") if c else ""
                libs.append({"id": str(r["id"]), "nombre": f"{marca}Libro de {nombre_libro(r['id'])} ({r['n']} doc.)", "tipo": "libro",
                             "mismo_grupo": r["grupo_id"] == grupo, "cuadra": c["cuadra"] if c else None})
        libs.sort(key=lambda x: 0 if x["cuadra"] else 1 if x["cuadra"] is None else 2)
        return (out + libs)[:150]

    def contexto(e, grupo, ej_id):
        if A1:
            return f"ej{e['ejercicio_id']}" if e.get("ejercicio_id") else f"gen{_ficha(grupo)}"
        return f"ej{ej_id}" if ej_id else "a2"

    def resolver_clave(valor):
        """'none' | 'x…' (Excel) | id de libro → (objeto para comparar, nombre) o (None, None)."""
        if not valor or valor == "none":
            return None, None
        if str(valor).startswith("x"):
            c = clave_excel(str(valor))
            return (c, f"Excel: {c['nombre']}") if c else (None, None)
        try:
            lid = int(valor)
        except ValueError:
            return None, None
        if not db().execute("SELECT 1 FROM empresas WHERE id=?", (lid,)).fetchone():
            return None, None
        return lid, f"Libro de {nombre_libro(lid)}"

    @app.get("/api/instructor/paso_a_paso", endpoint="paso_a_paso")
    @instructor_requerido
    def api_paso():
        con = db()
        uid = request.args.get("uid", type=int)
        ej_id = request.args.get("ej", type=int)
        libro = request.args.get("libro", type=int)
        pedido = (request.args.get("clave") or "").strip()
        grupo = None
        if uid:
            u = con.execute("SELECT empresa_id FROM users WHERE id=?", (uid,)).fetchone()
            grupo = u["empresa_id"] if u else None
        if not libro and uid and grupo:
            libro = libro_de(grupo, uid, crear=False, xid=ej_id) if (A1 and ej_id) else libro_de(grupo, uid, crear=False)
        if not libro:
            return jsonify({"sin_libro": True})
        e = con.execute("SELECT * FROM empresas WHERE id=?", (libro,)).fetchone()
        if not e:
            abort(404, "Libro no encontrado")
        e = dict(e)
        grupo = grupo or e.get("grupo_id") or e["id"]
        ejs = ns["ejercicios_de"](grupo, False)
        if A1:
            xid = e.get("ejercicio_id")
            ejs = [x for x in ejs if x["id"] == xid] if xid else []
        elif ej_id:
            ejs = [x for x in ejs if x["id"] == ej_id]
        ctx = contexto(e, grupo, ej_id)
        guardada = (_get("paso_ref", {}) or {}).get(ctx)
        propia = next((x for x in ejs if x.get("clave_id")), None)  # la clave que trae el ejercicio
        valor, aviso_ref, cu = elegir(e, grupo, libro, ejs, pedido, guardada, propia)
        ops = opciones(grupo, libro, ejs, cu, solo_propias=bool(A1 or ej_id))
        base = {"libro": libro, "libro_nombre": nombre_libro(libro), "opciones": ops, "ctx": ctx, "valor": valor, "aviso": aviso_ref,
                "propia": str(propia["clave_id"]) if propia else None, "hasta": None,
                "solo_excel": [x["titulo"] for x in ejs if x.get("clave_json") and not x.get("clave_id")]}
        clave, nombre = resolver_clave(valor)
        if clave is None:
            return jsonify(dict(base, sin_clave=True, valor="none" if valor != "none" and (pedido or guardada) else valor,
                                aviso="La clave escogida ya no existe." if valor != "none" else aviso_ref))
        if clave == libro:
            return jsonify(dict(base, sin_clave=True, error="Escoja un libro distinto al que está revisando."))
        ej = next((x for x in ns["ejercicios_de"](grupo if A1 else None, False) if x.get("clave_id") == clave), None) if not isinstance(clave, dict) else None
        hasta = (ej or {}).get("hasta") or ((ejs[0].get("hasta") if ejs and (A1 or ej_id) else None)) or request.args.get("hasta") or "9999-12-31"
        out = paso_a_paso(clave, libro, hasta)
        out.update(base)
        out["hasta"] = hasta if hasta != "9999-12-31" else None
        out["ejercicio"] = {"id": ej["id"], "titulo": ej["titulo"]} if ej else None
        out["clave"] = valor
        out["clave_nombre"] = f"Clave del ejercicio «{ej['titulo']}»" if ej else nombre
        out["es_excel"] = isinstance(clave, dict)
        if ej and "extras_caja" in ns:
            try:
                out["tareas"] = ns["extras_caja"](ej, clave, libro)
            except Exception:
                out["tareas"] = []
        return jsonify(out)

    @app.post("/api/instructor/paso_a_paso/ref", endpoint="paso_a_paso_ref")
    @instructor_requerido
    def api_paso_ref():
        d = request.get_json(force=True) or {}
        ctx, valor = str(d.get("ctx") or ""), str(d.get("valor") or "")
        if not re.match(r"^(ej\d+|gen\d+|a2)$", ctx):
            return jsonify({"error": "Contexto no válido"}), 400
        refs = _get("paso_ref", {}) or {}
        if valor in ("", "auto"):
            refs.pop(ctx, None)
        else:
            refs[ctx] = valor
        _set("paso_ref", refs)
        return jsonify({"ok": True})

    @app.get("/api/instructor/paso_a_paso/plantilla", endpoint="paso_a_paso_plantilla")
    @instructor_requerido
    def api_paso_plantilla():
        ej = [
            [1, "Saldo inicial", "2026-11-25", "", "", "", "", None, None, None, 3500000, 500000, 3000000],
            [2, "Compra", "2026-11-26", "Importadora Digital SAS", "crédito", "", "Audífonos de cable", 10, 12000, 19, None, None, None],
            [3, "Compra", "2026-11-26", "Distribuidora Móvil Colombia SAS", "contado", "banco", "Cargador USB-C", 10, 15000, 19, None, None, None],
            [4, "Venta POS", "2026-11-26", "Consumidor final", "contado", "efectivo", "Audífonos de cable", 1, 20000, 19, None, None, None],
            [4, "", "", "", "", "", "Funda para celular", 1, 10000, 19, None, None, None],
        ]
        return xlsx([["#" + COLS[0]] + COLS[1:]] + ej, "Plantilla_clave_paso_a_paso.xlsx")

    @app.get("/api/instructor/paso_a_paso/descargar", endpoint="paso_a_paso_descargar")
    @instructor_requerido
    def api_paso_descargar():
        valor = request.args.get("clave") or ""
        clave, nombre = resolver_clave(valor)
        if clave is None:
            abort(404, "Escoja primero una clave o un libro")
        docs = clave["docs"] if isinstance(clave, dict) else leer(clave, request.args.get("hasta") or "9999-12-31")["docs"]
        nom = re.sub(r"[^A-Za-z0-9_-]+", "_", unicodedata.normalize("NFKD", nombre or "clave").encode("ascii", "ignore").decode())[:50]
        return xlsx(filas_excel(docs), f"Clave_paso_a_paso_{nom}.xlsx")

    @app.post("/api/instructor/paso_a_paso/excel", endpoint="paso_a_paso_subir")
    @instructor_requerido
    def api_paso_subir():
        f = request.files.get("archivo")
        if not f or not (f.filename or "").lower().endswith((".xlsx", ".xlsm")):
            return jsonify({"error": "Suba un archivo de Excel (.xlsx)"}), 400
        try:
            docs = leer_excel_pasos(io.BytesIO(f.read()))
        except ValueError as ex:
            return jsonify({"error": str(ex)}), 400
        except Exception:
            return jsonify({"error": "No se pudo leer ese Excel. Descargue la plantilla, llénela y guárdela como .xlsx."}), 400
        if not docs:
            return jsonify({"error": "No encontré pasos. La primera fila debe tener los títulos (Paso, Documento, Fecha…) como en la plantilla."}), 400
        nombre = (request.form.get("nombre") or "").strip() or re.sub(r"\.xls[xm]$", "", f.filename, flags=re.I)
        lst = _get("claves_paso", []) or []
        nid = "x" + str(max([int(c["id"][1:]) for c in lst] + [0]) + 1)
        lst.append({"id": nid, "nombre": nombre[:80], "docs": docs, "fuente": f.filename, "ficha": _ficha(), "fecha": ns["ahora"]() if "ahora" in ns else ""})
        _set("claves_paso", lst)
        ctx = request.form.get("ctx") or ""
        if re.match(r"^(ej\d+|gen\d+|a2)$", ctx):
            refs = _get("paso_ref", {}) or {}
            refs[ctx] = nid
            _set("paso_ref", refs)
        return jsonify({"ok": True, "id": nid, "pasos": len(docs)})

    @app.delete("/api/instructor/paso_a_paso/excel/<cid>", endpoint="paso_a_paso_borrar")
    @instructor_requerido
    def api_paso_borrar(cid):
        lst = [c for c in (_get("claves_paso", []) or []) if c["id"] != cid]
        _set("claves_paso", lst)
        refs = {k: v for k, v in (_get("paso_ref", {}) or {}).items() if v != cid}
        _set("paso_ref", refs)
        return jsonify({"ok": True})

    ns["paso_a_paso_comparar"] = paso_a_paso
    ns["paso_elegir"] = elegir
    ns["paso_nombre_libro"] = nombre_libro

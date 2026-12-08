"""Cartera de clientes (Activos I y II): deterioro por edades, castigo, anticipos de clientes y descuento por pronto pago.

Se instala al final de cada app con:  import cartera; cartera.instalar(globals())
No toca lo que ya existe: usa crear_documento y los reportes de cartera por edades / estado de cuenta que ya trae el taller.

- Política de deterioro por empresa (porcentaje por tramo de mora). La mora se cuenta desde el VENCIMIENTO (fecha + plazo).
- Registrar deterioro: comprobante CC  D 519910 Gasto deterioro de deudores / C 139905 Deterioro acumulado de clientes
  por la diferencia entre lo necesario y lo ya registrado (si sobra, se reversa contra 425050).
- Castigo de una factura: CC con aplica_a = factura (la deja en saldo cero): D 139905 (lo ya provisionado de esa factura)
  + D 519910 (el resto) / C 130505.
- Anticipo de cliente: recibo de caja contra 280505. Aplicarlo: CC con aplica_a = factura: D 280505 / C 130505.
- Descuento por pronto pago: CC con aplica_a = factura: D 530535 / C 130505.
"""
import json
from datetime import date, timedelta

from flask import abort, g, jsonify, request

TRAMOS = ["Sin vencer", "1 a 30 días", "31 a 60 días", "61 a 90 días", "Más de 90 días"]
PCT0 = [1, 3, 10, 25, 50]
TIPOS_CARTERA = ("FV", "POS", "NDV", "VA")


def _fecha(s):
    try:
        y, m, d = str(s)[:10].split("-")
        return date(int(y), int(m), int(d))
    except Exception:
        return None


def _tramo(dias):
    return 0 if dias <= 0 else 1 if dias <= 30 else 2 if dias <= 60 else 3 if dias <= 90 else 4


def instalar(ns):
    app, db, rows = ns["app"], ns["db"], ns["rows"]
    login_requerido, empresa_actual, exige = ns["login_requerido"], ns["empresa_actual"], ns["exige"]
    pesos, fecha_ok, hoy = ns["pesos"], ns["fecha_ok"], ns["hoy"]
    crear_documento, saldo_pendiente = ns["crear_documento"], ns["saldo_pendiente"]
    registrar_cobro_pago, asegurar_cuenta = ns["registrar_cobro_pago"], ns["asegurar_cuenta"]
    sqlite3 = ns["sqlite3"]

    con = sqlite3.connect(ns["DB"], timeout=30)
    con.execute("CREATE TABLE IF NOT EXISTS cartera_politica (empresa_id INTEGER PRIMARY KEY, pct TEXT)")
    con.commit()
    con.close()

    def politica(eid):
        r = db().execute("SELECT pct FROM cartera_politica WHERE empresa_id=?", (eid,)).fetchone()
        try:
            p = json.loads(r["pct"]) if r else None
            if p and len(p) == 5:
                return [float(x) for x in p]
        except Exception:
            pass
        return list(PCT0)

    def pendientes(eid, corte):
        out = []
        q = ("SELECT d.*, t.nombre tercero, t.doc nit FROM documentos d LEFT JOIN terceros t ON t.id=d.tercero_id "
             "WHERE d.empresa_id=? AND d.estado='activo' AND d.forma='credito' AND d.tipo IN (%s) AND d.fecha<=? ORDER BY d.fecha, d.id"
             % ",".join("?" * len(TIPOS_CARTERA)))
        for d in db().execute(q, [eid, *TIPOS_CARTERA, corte]):
            neto = float(d["total"] or 0) - float(d["retencion"] or 0)
            abon = db().execute("SELECT COALESCE(SUM(total),0) FROM documentos WHERE aplica_a=? AND estado='activo' AND fecha<=?", (d["id"], corte)).fetchone()[0]
            saldo = round(neto - float(abon))
            if saldo <= 0:
                continue
            try:
                det = json.loads(d["detalle"]) if d["detalle"] else {}
                plazo = int(det.get("plazo") or 30) if isinstance(det, dict) else 30
            except Exception:
                plazo = 30
            vence = _fecha(d["fecha"]) + timedelta(days=plazo)
            dias = (_fecha(corte) - vence).days
            out.append(dict(id=d["id"], numero=d["numero"], tipo=d["tipo"], fecha=d["fecha"], tercero_id=d["tercero_id"], cliente=d["tercero"] or "Sin tercero",
                            plazo=plazo, vence=vence.isoformat(), dias=dias, saldo=saldo, tramo=_tramo(dias)))
        return out

    def saldo_cuenta(eid, cta, corte, tercero=None):
        q = ("SELECT COALESCE(SUM(a.debito-a.credito),0) FROM asientos a JOIN documentos d ON d.id=a.documento_id "
             "WHERE a.empresa_id=? AND a.cuenta=? AND d.estado='activo' AND a.fecha<=?")
        args = [eid, cta, corte]
        if tercero:
            q += " AND a.tercero_id=?"
            args.append(tercero)
        return round(db().execute(q, args).fetchone()[0])

    def calculo(eid, corte):
        pct = politica(eid)
        P = pendientes(eid, corte)
        tr = [dict(tramo=TRAMOS[i], pct=pct[i], saldo=0, deterioro=0) for i in range(5)]
        for p in P:
            p["pct"] = pct[p["tramo"]]
            p["deterioro"] = round(p["saldo"] * p["pct"] / 100)
            tr[p["tramo"]]["saldo"] += p["saldo"]
        for t in tr:
            t["deterioro"] = round(t["saldo"] * t["pct"] / 100)
            t["saldo"] = round(t["saldo"])
        necesario = sum(t["deterioro"] for t in tr)
        previo = -saldo_cuenta(eid, "139905", corte)
        return dict(corte=corte, politica=pct, tramos=tr, total_cartera=sum(t["saldo"] for t in tr), necesario=necesario,
                    previo=previo, ajuste=necesario - previo, facturas=P)

    def corte_de(d):
        c = (d or {}).get("corte") or request.args.get("corte") or hoy()
        return fecha_ok(c)

    @app.get("/api/cartera/deterioro")
    @login_requerido
    def api_cartera_det():
        return jsonify(calculo(empresa_actual()["id"], corte_de({})))

    @app.put("/api/cartera/politica")
    @login_requerido
    def api_cartera_pol():
        e = empresa_actual()
        exige("contab")
        pct = (request.get_json(force=True) or {}).get("pct") or []
        try:
            pct = [float(x) for x in pct]
        except Exception:
            abort(400, "Escriba un porcentaje en cada tramo")
        if len(pct) != 5 or any(x < 0 or x > 100 for x in pct):
            abort(400, "Los porcentajes van de 0 a 100, uno por tramo")
        db().execute("INSERT INTO cartera_politica(empresa_id,pct) VALUES(?,?) ON CONFLICT(empresa_id) DO UPDATE SET pct=excluded.pct", (e["id"], json.dumps(pct)))
        return jsonify({"ok": True})

    # ---------------------------------------------------------------- operaciones (las usan las pantallas y las prácticas con clave)
    def op_deterioro(eid, uid, d):
        corte = fecha_ok((d or {}).get("corte") or hoy())
        fecha = fecha_ok((d or {}).get("fecha") or corte)
        c = calculo(eid, corte)
        aj = c["ajuste"]
        if aj == 0:
            abort(400, f"No hay ajuste: el deterioro necesario ({ns['cop'](c['necesario'])}) ya está registrado")
        con = db()
        for cta in ("519910", "139905", "425050"):
            asegurar_cuenta(con, eid, cta)
        if aj > 0:
            lin = [dict(cuenta="519910", concepto="Gasto por deterioro de cartera al " + corte, debito=aj),
                   dict(cuenta="139905", concepto="Deterioro acumulado de clientes", credito=aj)]
        else:
            lin = [dict(cuenta="139905", concepto="Reversión del deterioro de cartera", debito=-aj),
                   dict(cuenta="425050", concepto="Recuperación del deterioro de cartera", credito=-aj)]
        did, numero = crear_documento(eid, "CC", fecha, lin, uid, dict(total=abs(aj)),
                                      f"Deterioro de cartera al {corte}: necesario {ns['cop'](c['necesario'])}, ya registrado {ns['cop'](c['previo'])}", "DETERIORO")
        return dict(ok=True, id=did, numero=numero, ajuste=aj)

    def op_castigo(eid, uid, d):
        fecha = fecha_ok(d.get("fecha") or hoy())
        f = db().execute("SELECT * FROM documentos WHERE id=? AND empresa_id=?", (d.get("factura_id"), eid)).fetchone()
        if not f or f["tipo"] not in TIPOS_CARTERA:
            abort(400, "Escoja una factura de venta a crédito")
        P = [p for p in pendientes(eid, fecha) if p["id"] == f["id"]]
        if not P:
            abort(400, "Esa factura no tiene saldo pendiente")
        p = P[0]
        pct = politica(eid)[p["tramo"]]
        prov = round(p["saldo"] * pct / 100)
        disponible = max(0, -saldo_cuenta(eid, "139905", fecha))
        usa = min(prov, disponible, p["saldo"])
        con = db()
        for cta in ("519910", "139905"):
            asegurar_cuenta(con, eid, cta)
        tid = f["tercero_id"]
        lin = []
        if usa:
            lin.append(dict(cuenta="139905", concepto=f"Se usa el deterioro de {f['numero']}", debito=usa, tercero_id=tid))
        if p["saldo"] - usa:
            lin.append(dict(cuenta="519910", concepto=f"Castigo de {f['numero']}: lo no provisionado", debito=p["saldo"] - usa, tercero_id=tid))
        lin.append(dict(cuenta="130505", concepto=f"Castigo de cartera {f['numero']}", credito=p["saldo"], tercero_id=tid))
        did, numero = crear_documento(eid, "CC", fecha, lin, uid, dict(total=p["saldo"], aplica_a=f["id"], tercero_id=tid),
                                      (d.get("observaciones") or "Cartera incobrable") + f" · mora {p['dias']} días", "CASTIGO")
        return dict(ok=True, id=did, numero=numero, saldo=p["saldo"], usa_deterioro=usa)

    def op_anticipo(eid, uid, d):
        d = dict(d)
        d["cuenta"] = "280505"
        d["concepto"] = "Anticipo de cliente"
        d.pop("aplica_a", None)
        did, numero = registrar_cobro_pago(eid, "RC", d, uid)
        return dict(ok=True, id=did, numero=numero)

    def op_aplicar(eid, uid, d):
        tipo = d.get("tipo")
        if tipo not in ("anticipo", "descuento"):
            abort(400, "Escoja si aplica un anticipo o un descuento")
        fecha = fecha_ok(d.get("fecha") or hoy())
        valor = pesos(d.get("valor"))
        if valor <= 0:
            abort(400, "Escriba el valor")
        f = db().execute("SELECT * FROM documentos WHERE id=? AND empresa_id=?", (d.get("factura_id"), eid)).fetchone()
        if not f or f["tipo"] not in TIPOS_CARTERA:
            abort(400, "Escoja una factura de venta a crédito")
        pend = saldo_pendiente(f["id"])
        if valor > pend + 0.5:
            abort(400, f"El valor supera el saldo pendiente de {f['numero']} ({ns['cop'](pend)})")
        tid = f["tercero_id"]
        con = db()
        if tipo == "anticipo":
            disp = -saldo_cuenta(eid, "280505", fecha, tid)
            if valor > disp + 0.5:
                abort(400, f"Ese cliente solo tiene {ns['cop'](max(disp, 0))} de anticipo disponible")
            lin = [dict(cuenta="280505", concepto=f"Se aplica el anticipo a {f['numero']}", debito=valor, tercero_id=tid),
                   dict(cuenta="130505", concepto=f"Anticipo aplicado a {f['numero']}", credito=valor, tercero_id=tid)]
            ref, obs = "ANTICIPO", "Aplicación de anticipo de cliente"
        else:
            asegurar_cuenta(con, eid, "530535")
            lin = [dict(cuenta="530535", concepto=f"Descuento por pronto pago {f['numero']}", debito=valor, tercero_id=tid),
                   dict(cuenta="130505", concepto=f"Descuento por pronto pago {f['numero']}", credito=valor, tercero_id=tid)]
            ref, obs = "DESCUENTO", "Descuento por pronto pago"
        did, numero = crear_documento(eid, "CC", fecha, lin, uid, dict(total=valor, aplica_a=f["id"], tercero_id=tid), d.get("observaciones") or obs, ref)
        return dict(ok=True, id=did, numero=numero)

    ns["cartera_core"] = dict(deterioro=op_deterioro, castigo=op_castigo, anticipo=op_anticipo, aplicar=op_aplicar, calculo=calculo)

    @app.post("/api/cartera/deterioro")
    @login_requerido
    def api_cartera_reg_det():
        e = empresa_actual()
        exige("contab")
        return jsonify(op_deterioro(e["id"], g.u["id"], request.get_json(force=True) or {}))

    @app.post("/api/cartera/castigo")
    @login_requerido
    def api_cartera_castigo():
        e = empresa_actual()
        exige("contab")
        return jsonify(op_castigo(e["id"], g.u["id"], request.get_json(force=True) or {}))

    @app.get("/api/cartera/anticipos")
    @login_requerido
    def api_cartera_anticipos():
        e = empresa_actual()
        corte = corte_de({})
        ant = []
        q = ("SELECT a.tercero_id, t.nombre, COALESCE(SUM(a.credito-a.debito),0) saldo FROM asientos a JOIN documentos d ON d.id=a.documento_id "
             "LEFT JOIN terceros t ON t.id=a.tercero_id WHERE a.empresa_id=? AND a.cuenta='280505' AND d.estado='activo' AND a.fecha<=? GROUP BY a.tercero_id")
        for r in db().execute(q, (e["id"], corte)):
            if round(r["saldo"]) > 0:
                ant.append(dict(tercero_id=r["tercero_id"], cliente=r["nombre"] or "Sin tercero", disponible=round(r["saldo"])))
        return jsonify(dict(anticipos=ant, facturas=pendientes(e["id"], corte)))

    @app.post("/api/cartera/anticipo")
    @login_requerido
    def api_cartera_anticipo():
        e = empresa_actual()
        exige("cobros")
        return jsonify(op_anticipo(e["id"], g.u["id"], request.get_json(force=True) or {}))

    @app.post("/api/cartera/aplicar")
    @login_requerido
    def api_cartera_aplicar():
        e = empresa_actual()
        exige("contab")
        return jsonify(op_aplicar(e["id"], g.u["id"], request.get_json(force=True) or {}))

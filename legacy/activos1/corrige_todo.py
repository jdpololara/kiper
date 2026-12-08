"""Sin borradores y corrección total del instructor (compartido por Activos I y Activos II, 2026-12-04).

Pedido del instructor (2026-12-04):
1. NO MÁS BORRADORES: todo lo que registra el aprendiz se guarda de una vez, sin «Enviar», sin sello BORRADOR y sin
   «Mis borradores». Lo que estaba en borrador queda como enviado (no se pierde ni cambia nada del documento).
2. El instructor corrige TODO lo que exista, sin anular ni eliminar: además de editar el asiento (cuentas, valores,
   fecha, tercero) y los productos, puede CAMBIAR EL TIPO del documento (p. ej. una venta registrada como compra):
   - entre Factura de venta, Venta POS y Factura de compra: se devuelve lo que movió (inventario / kárdex y asiento) y
     se vuelve a registrar como el tipo correcto, con la misma fecha, el mismo tercero y los mismos productos y valores
     (que el instructor puede ajustar en la misma ventana). Una sola transacción: si algo falla no cambia nada.
   - entre Recibo de caja, Comprobante de egreso, Consignación, Comprobante contable y Nota bancaria: se cambia el tipo
     y se conserva el asiento (con la opción de voltear débitos y créditos, p. ej. un recibo que en realidad era un pago).
   El documento conserva su id (los enlaces siguen sirviendo), quién lo hizo y cuándo; toma el número que le sigue en
   el tipo nuevo y en las observaciones queda «antes era FC-0003».
3. Claves de saldos con los signos al revés (p. ej. «Conciliación bancaria»: Capital 4.800.000 en vez de −4.800.000):
   el sistema guarda los saldos como débito − crédito; si la clave trae el Capital en positivo, se entiende que trae las
   cuentas de naturaleza crédito en positivo y se voltean al comparar. Antes eso daba 3 «errores» falsos a cada aprendiz.

Se instala al final de cada app, DESPUÉS de borrador:  import corrige_todo; corrige_todo.instalar(globals())
No cambia tablas. Una sola vez marca como enviados los borradores que había (settings k='sin_borradores').
"""
import json
import re

from flask import abort, g, jsonify, request
from werkzeug.exceptions import HTTPException

COMERCIALES = ("FV", "POS", "FC")
SIMPLES = ("RC", "CE", "CONS", "CC", "NB")
MEDIOS_POS = ("efectivo", "tarjeta_debito", "tarjeta_credito", "transferencia")
NATURALEZA_CREDITO = ("2", "3", "4", "1592", "1399", "1698", "1597", "1299", "1499")


def instalar(ns):
    app, db, rows = ns["app"], ns["db"], ns["rows"]
    login_requerido, ahora = ns["login_requerido"], ns["ahora"]
    NOMBRE_DOC = ns.get("NOMBRE_DOC", {})

    # ------------------------------------------------------------ 1) sin borradores
    con = ns["sqlite3"].connect(ns["DB"], timeout=30)
    try:
        con.execute("INSERT INTO settings(k, v) VALUES('borrador_aprendiz', '0') ON CONFLICT(k) DO UPDATE SET v='0'")
        if not con.execute("SELECT 1 FROM settings WHERE k='sin_borradores'").fetchone():
            n = 0
            if con.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='borradores'").fetchone():
                n = con.execute("UPDATE borradores SET estado='enviado', enviado=COALESCE(enviado, ?) WHERE estado='borrador'", (ahora(),)).rowcount
            con.execute("INSERT INTO settings(k, v) VALUES('sin_borradores', ?)", (f"{ahora()} · {n} borradores quedaron enviados",))
        con.commit()
    finally:
        con.close()

    def err(msg, code=400):
        return jsonify({"error": msg}), code

    # el ajuste ya no se puede volver a encender (la casilla desaparece; si alguien llama la ruta, queda apagado)
    for ep in ("borr_modo",):
        if ep in app.view_functions:
            app.view_functions[ep] = lambda: jsonify({"activo": False, "aviso": "Los borradores se quitaron: todo se guarda directo."})
    for ep in ("borr_enviar", "borr_usar_codigo"):
        if ep in app.view_functions:
            app.view_functions[ep] = lambda: err("Ya no hay borradores: todo lo que registra queda guardado de una vez.")

    # ------------------------------------------------------------ 3) claves de saldos con los signos al revés
    cp0 = ns.get("_clave_puntos")
    if cp0:
        def _clave_puntos(ej):
            pts = cp0(ej)
            if not pts or not ej.get("clave_json"):
                return pts
            capital = [p.get("valor") or 0 for k, p in pts.items() if k.startswith("c31") and isinstance(p, dict)]
            if not capital or not all(v > 0 for v in capital):
                return pts
            out = {}
            for k, p in pts.items():
                if k.startswith("c") and isinstance(p, dict) and k[1:].startswith(NATURALEZA_CREDITO):
                    p = dict(p, valor=-(p.get("valor") or 0))
                    if p.get("otros"):
                        p["otros"] = [-(float(o) or 0) for o in p["otros"]]
                out[k] = p
            return out

        ns["_clave_puntos"] = _clave_puntos

    # ------------------------------------------------------------ 2a) documentos de antes del kárdex (Activos I, antes del 29-nov)
    # Al unir Activos I y II (v3.0) el kárdex de Activos I empezó con un renglón «Saldo al empezar el kárdex» que YA incluye
    # las ventas y compras anteriores, pero esos documentos no tienen renglones propios de kárdex. Al anularlos, eliminarlos,
    # rehacerlos o cambiarles el tipo, su inventario no se devolvía (y al registrarlos otra vez se contaba dos veces).
    # Ahora se devuelve con un renglón de corrección (sin documento, para que no se borre) antes de seguir.
    ae0 = ns["_anular_efectos"]

    def _anular_efectos(eid, did, d):
        d = dict(d)
        try:
            if d["tipo"] in COMERCIALES and d.get("estado", "activo") == "activo" and _hay("kardex") and \
                    not db().execute("SELECT 1 FROM kardex WHERE documento_id=? LIMIT 1", (did,)).fetchone():
                det = json.loads(d.get("detalle") or "[]")
                its = det.get("items", []) if isinstance(det, dict) else (det if isinstance(det, list) else [])
                motivo = f"Corrección de {d['numero']} (registrado antes del kárdex)"
                for it in its:
                    if not isinstance(it, dict) or not it.get("producto_id"):
                        continue
                    p = db().execute("SELECT * FROM productos WHERE id=? AND empresa_id=?", (it["producto_id"], eid)).fetchone()
                    cant = float(it.get("cantidad") or 0)
                    if not p or cant <= 0:
                        continue
                    if d["tipo"] in ("FV", "POS"):
                        costo = it.get("costo")
                        if costo in (None, ""):
                            costo = cant * float(p["costo"] or 0)
                        ns["kx_entrada"](eid, p["id"], None, ns["hoy"](), "ANUL", motivo, cant, float(costo))
                    elif (it.get("clase") or "mercancia") == "mercancia":
                        base = float(it.get("base") or cant * float(it.get("precio") or 0))
                        ns["kx_salida"](eid, p["id"], None, ns["hoy"](), "ANUL", motivo, cant, cu_fijo=base / cant)
        except HTTPException:
            raise
        except Exception:
            app.logger.exception("devolver inventario de documento sin kárdex")
        return ae0(eid, did, d)

    ns["_anular_efectos"] = _anular_efectos

    # ------------------------------------------------------------ 2) cambiar el tipo de un documento
    def _cols(t):
        return {r[1] for r in db().execute(f'PRAGMA table_info("{t}")')}

    def _hay(t):
        return bool(db().execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?", (t,)).fetchone())

    def _doc(did):
        e = ns["empresa_actual"]()
        u = getattr(g, "u", None)
        if not u or not (u["role"] == "instructor" or ns["corrigiendo"]()):
            abort(403, "Solo el instructor puede cambiar el tipo de un documento")
        d = db().execute("SELECT * FROM documentos WHERE id=? AND empresa_id=?", (did, e["id"])).fetchone()
        if not d:
            abort(404, "Documento no encontrado")
        return e, dict(d)

    def familia(t):
        return "venta" if t in ("FV", "POS") else "compra" if t == "FC" else t

    def _tiene_productos(did):
        return _hay("kardex") and bool(db().execute("SELECT 1 FROM kardex WHERE documento_id=? LIMIT 1", (did,)).fetchone())

    def posibles(d):
        t = d["tipo"]
        if d["estado"] != "activo":
            return [], "El documento está anulado."
        if t in COMERCIALES:
            out = [x for x in COMERCIALES if x != t]
            if not _tiene_productos(d["id"]):
                out += list(SIMPLES)
            return out, None
        if t in SIMPLES:
            return [x for x in SIMPLES if x != t] + list(COMERCIALES), None
        return [], f"Un documento de tipo «{NOMBRE_DOC.get(t, t)}» no se cambia de tipo: corríjalo con «✏️ Asiento»" + (" o «🏗 Editar todo el activo»." if t in ("AF", "DEP") else ".")

    @app.get("/api/documentos/<int:did>/tipos", endpoint="ct_tipos")
    @login_requerido
    def ct_tipos(did):
        e, d = _doc(did)
        lst, motivo = posibles(d)
        hijos = [r["numero"] for r in db().execute("SELECT numero FROM documentos WHERE aplica_a=? AND estado='activo'", (did,))]
        aviso = None
        if d.get("turno_id") and _hay("pos_turnos"):
            t = db().execute("SELECT estado FROM pos_turnos WHERE id=?", (d["turno_id"],)).fetchone()
            if t and t["estado"] == "cerrado":
                aviso = (f"{d['numero']} es una venta del turno de caja {d['turno_id']}, que ya está cerrado. Si la pasa a otro tipo sale del turno y "
                         "el cierre se vuelve a calcular (puede quedar un sobrante o faltante distinto).")
        return jsonify({"aviso": aviso, "tipo": d["tipo"], "numero": d["numero"], "nombre": NOMBRE_DOC.get(d["tipo"], d["tipo"]), "motivo": motivo, "hijos": hijos,
                        "tipos": [{"tipo": x, "nombre": NOMBRE_DOC.get(x, x), "modo": "productos" if x in COMERCIALES else "asiento"} for x in lst]})

    def _marca(antes, tipo_antes):
        try:
            return ns["_marca_correccion"](f"Tipo cambiado (antes era {antes}, {NOMBRE_DOC.get(tipo_antes, tipo_antes)})")
        except Exception:
            return f" [Tipo cambiado por el instructor el {ahora()} (antes era {antes})]"

    @app.post("/api/documentos/<int:did>/cambiar_tipo", endpoint="ct_cambiar")
    @login_requerido
    def ct_cambiar(did):
        e, doc = _doc(did)
        d = dict(request.get_json(force=True) or {})
        nuevo_t = (d.get("tipo") or "").upper()
        lst, motivo = posibles(doc)
        if motivo:
            return err(motivo)
        if nuevo_t not in lst:
            return err(f"{doc['numero']} no se puede pasar a «{NOMBRE_DOC.get(nuevo_t, nuevo_t)}».")
        con = db()
        hijos = rows(con.execute("SELECT * FROM documentos WHERE aplica_a=? AND estado='activo' ORDER BY fecha, id", (did,)))
        cambia_hijos = False
        if hijos:
            raros = [h["numero"] for h in hijos if h["tipo"] not in ("RC", "CE")]
            if nuevo_t not in COMERCIALES or raros:
                return err(f"{doc['numero']} tiene documentos que se le aplican ({', '.join(raros or [h['numero'] for h in hijos])}). Corrija o anule primero esos y luego este.")
            # una venta registrada como compra con su «pago» (CE): el pago pasa a ser el cobro (RC) de la venta, y al revés
            cambia_hijos = familia(doc["tipo"]) != familia(nuevo_t)
        eid = e["id"]
        dcols = _cols("documentos")
        turno_viejo = doc.get("turno_id") if "turno_id" in dcols else None
        antes = doc["numero"]
        cambiados = []
        try:
            if nuevo_t in COMERCIALES:
                # 1) devolver lo que movió el documento viejo (inventario / kárdex, activos) y quitarlo
                try:
                    ns["_revertir_inventario"](con, doc)
                except HTTPException as ex:
                    con.rollback()
                    return err(f"No se puede quitar {antes} como está: {getattr(ex, 'description', ex)}. "
                               "Lo que esa compra metió al inventario ya se vendió después; corrija primero esas ventas (o cambie aquí las cantidades).")
                if _hay("kardex"):
                    for pid, primero in con.execute("SELECT producto_id, MIN(id) FROM kardex WHERE documento_id=? GROUP BY producto_id", (did,)).fetchall():
                        if not con.execute("SELECT 1 FROM kardex WHERE producto_id=? AND id>? AND COALESCE(documento_id,0)!=?", (pid, primero, did)).fetchone():
                            con.execute("DELETE FROM kardex WHERE producto_id=? AND documento_id=?", (pid, did))
                con.execute("DELETE FROM asientos WHERE documento_id=?", (did,))
                con.execute("DELETE FROM documentos WHERE id=?", (did,))
                # 2) registrarlo como el tipo correcto
                d.setdefault("fecha", doc["fecha"])
                d.setdefault("tercero_id", doc["tercero_id"])
                uid = doc["usuario_id"] or g.u["id"]
                if nuevo_t in ("FV", "POS"):
                    if nuevo_t == "POS" and d.get("forma") != "credito":
                        medio = d.get("medio") if d.get("medio") in MEDIOS_POS else "efectivo"
                        res = ns["_items_venta"](eid, d.get("items"))
                        sub, iva = res[1], res[2]
                        ret = ns["pesos"](sub * float(d.get("retencion_pct") or 0) / 100) if d.get("retencion_pct") else 0
                        d["pagos"] = [{"medio": medio, "valor": sub + iva - ret, "banco_id": d.get("banco_id")}]
                    try:
                        nuevo, numero = ns["registrar_venta"](eid, nuevo_t, d, uid)
                    except HTTPException as ex:
                        con.rollback()
                        return err(f"No se pudo registrar como {NOMBRE_DOC.get(nuevo_t, nuevo_t)}: {getattr(ex, 'description', ex)}. No se cambió nada.")
                else:
                    nuevo, numero = ns["registrar_compra"](eid, d, uid)
                # 3) el documento nuevo toma el lugar del viejo (mismo id, quién y cuándo)
                obs = re.sub(r"\s*\[(Corregido|Anulado|Tipo cambiado|Productos corregidos)[^\]]*\]", "", (d.get("observaciones") or "").strip()) + _marca(antes, doc["tipo"])
                sets = ["id=?", "usuario_id=?", "creado=?", "aplica_a=NULL", "observaciones=?"]
                vals = [did, doc["usuario_id"], doc["creado"], obs]
                if "turno_id" in dcols:
                    sets.append("turno_id=?")
                    vals.append(turno_viejo if (nuevo_t == "POS" and doc["tipo"] == "POS") else None)
                con.execute(f"UPDATE documentos SET {', '.join(sets)} WHERE id=?", vals + [nuevo])
                con.execute("UPDATE asientos SET documento_id=? WHERE documento_id=?", (did, nuevo))
                if _hay("kardex"):
                    con.execute("UPDATE kardex SET documento_id=? WHERE documento_id=?", (did, nuevo))
                if cambia_hijos:
                    for h in hijos:
                        ht = "RC" if h["tipo"] == "CE" else "CE"
                        hn = ns["siguiente_numero"](eid, ht)
                        con.execute("UPDATE documentos SET tipo=?, numero=?, observaciones=? WHERE id=?",
                                    (ht, hn, (h.get("observaciones") or "").strip() + _marca(h["numero"], h["tipo"]), h["id"]))
                        con.execute("UPDATE asientos SET debito=credito, credito=debito WHERE documento_id=?", (h["id"],))
                        con.execute("UPDATE asientos SET cuenta=CASE cuenta WHEN '220505' THEN '130505' WHEN '130505' THEN '220505' ELSE cuenta END WHERE documento_id=?", (h["id"],))
                        cambiados.append(f"{h['numero']} → {hn}")
                if hijos:
                    pagado = con.execute("SELECT COALESCE(SUM(total),0) FROM documentos WHERE aplica_a=? AND estado='activo'", (did,)).fetchone()[0]
                    nd = con.execute("SELECT total, forma FROM documentos WHERE id=?", (did,)).fetchone()
                    if pagado - nd["total"] > 1 or nd["forma"] != "credito":
                        con.rollback()
                        return err(f"{doc['numero']} tiene abonos por {pagado:,.0f}: debe quedar a crédito y valer al menos eso.".replace(",", "."))
                lst_n = getattr(g, "docs_nuevos", None)
                if lst_n and nuevo in lst_n:
                    lst_n.remove(nuevo)
            else:
                # documentos sin productos: se cambia el tipo y se conserva el asiento (o se voltea)
                if doc["tipo"] in COMERCIALES:
                    r = ns["_anular_efectos"](eid, did, doc)
                    if r is not None:
                        con.rollback()
                        return r
                numero = ns["siguiente_numero"](eid, nuevo_t)
                obs = (doc.get("observaciones") or "").strip()
                if d.get("observaciones") is not None:
                    obs = re.sub(r"\s*\[(Corregido|Anulado|Tipo cambiado|Productos corregidos)[^\]]*\]", "", str(d.get("observaciones")).strip())
                sets = ["tipo=?", "numero=?", "observaciones=?"]
                vals = [nuevo_t, numero, obs + _marca(antes, doc["tipo"])]
                ap = con.execute("SELECT tipo FROM documentos WHERE id=?", (doc["aplica_a"],)).fetchone() if doc.get("aplica_a") else None
                if not ap or not ((nuevo_t == "RC" and ap["tipo"] in ("FV", "POS", "NDV", "VA")) or (nuevo_t == "CE" and ap["tipo"] in ("FC", "DS", "NDC", "AF"))):
                    sets.append("aplica_a=NULL")  # un recibo sigue aplicado a su factura de venta; un egreso, a su compra
                if "turno_id" in dcols:
                    sets.append("turno_id=NULL")
                if nuevo_t in ("CC", "NB", "CONS"):
                    sets.append("forma=NULL")
                con.execute(f"UPDATE documentos SET {', '.join(sets)} WHERE id=?", vals + [did])
                if d.get("voltear"):
                    con.execute("UPDATE asientos SET debito=credito, credito=debito WHERE documento_id=?", (did,))
                    if "asiento_clave" in dcols and doc.get("asiento_clave"):
                        try:
                            cl = json.loads(doc["asiento_clave"] or "[]")
                            for l in cl:
                                l["debito"], l["credito"] = l.get("credito") or 0, l.get("debito") or 0
                            con.execute("UPDATE documentos SET asiento_clave=? WHERE id=?", (json.dumps(cl, ensure_ascii=False), did))
                        except Exception:
                            pass
            # el cierre del turno de caja donde estaba la venta POS se vuelve a calcular
            if turno_viejo and _hay("pos_turnos") and "corr_recalcular_cierre" in ns:
                t = con.execute("SELECT estado FROM pos_turnos WHERE id=?", (turno_viejo,)).fetchone()
                if t and t["estado"] == "cerrado":
                    ns["corr_recalcular_cierre"](eid, turno_viejo)
            con.commit()
        except HTTPException:
            con.rollback()
            raise
        except Exception:
            con.rollback()
            raise
        return jsonify({"ok": True, "id": did, "numero": numero, "antes": antes, "tipo": nuevo_t, "nombre": NOMBRE_DOC.get(nuevo_t, nuevo_t), "aplicados": cambiados})

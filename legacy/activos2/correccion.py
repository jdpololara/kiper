"""Corrección total del instructor (compartido por Activos I y Activos II).

- El instructor puede trabajar sobre el libro de cualquier aprendiz sin «entrar» a él: las rutas que usan
  empresa_actual() aceptan ?libro=<id> cuando quien llama es el instructor.
- Turnos de caja (POS): corregir el cierre (dinero real, conteo, base, fecha, observaciones), reabrir, recalcular
  y eliminar; editar o borrar ingresos/retiros de efectivo de cualquier turno. Al cambiar algo de un turno cerrado
  se vuelve a calcular el cierre y su ajuste AC (sobrante/faltante).
- Al anular, editar o eliminar una venta de un turno cerrado, el cierre se recalcula solo.
- Pantalla de errores por aprendiz: todos sus documentos con su detalle y asiento, el movimiento de la caja con
  saldo corrido (dónde queda en negativo), bancos, inventario negativo, turnos y una lista de problemas.

Se instala al final de cada app con:  import correccion; correccion.instalar(globals())
No cambia la base de datos.
"""
import json
import re
from functools import wraps

from flask import abort, g, jsonify, request, session


def instalar(ns):
    app, db, rows = ns["app"], ns["db"], ns["rows"]
    login_requerido, instructor_requerido = ns["login_requerido"], ns["instructor_requerido"]
    pesos, fecha_ok, ahora, hoy = ns["pesos"], ns["fecha_ok"], ns["ahora"], ns["hoy"]
    corrigiendo, libro_de = ns["corrigiendo"], ns["libro_de"]
    NOMBRE_DOC = ns.get("NOMBRE_DOC", {})
    A1 = "ficha_actual" in ns

    def err(msg, code=400):
        return jsonify({"error": msg}), code

    def puede_corregir():
        return ns["puede_corregir"]()

    def _cols(t):
        return {r[1] for r in db().execute(f'PRAGMA table_info("{t}")')}

    def _hay(t):
        return bool(db().execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?", (t,)).fetchone())

    # ------------------------------------------------------------ el instructor trabaja sobre un libro sin entrar a él
    emp_orig = ns["empresa_actual"]

    def empresa_actual():
        lid = request.args.get("libro", type=int) if request else None
        if lid and getattr(g, "u", None) and g.u["role"] == "instructor" and not corrigiendo():
            e = db().execute("SELECT * FROM empresas WHERE id=?", (lid,)).fetchone()
            if not e:
                abort(404, "Libro no encontrado")
            e = dict(e)
            g.emp = e
            return e
        return emp_orig()

    ns["empresa_actual"] = empresa_actual

    # ------------------------------------------------------------ turnos de caja
    def _turno(tid):
        e = empresa_actual()
        if not puede_corregir():
            abort(403, "Solo el instructor puede corregir turnos de caja")
        t = db().execute("SELECT * FROM pos_turnos WHERE id=? AND empresa_id=?", (tid, e["id"])).fetchone()
        if not t:
            abort(404, "Turno no encontrado")
        return e, dict(t)

    def _ajuste_previo(t):
        try:
            return ((json.loads(t.get("resumen") or "{}") or {}).get("ajuste") or {}).get("id")
        except Exception:
            return None

    def _borrar_doc_simple(con, eid, did):
        if did and con.execute("SELECT 1 FROM documentos WHERE id=? AND empresa_id=?", (did, eid)).fetchone():
            con.execute("DELETE FROM asientos WHERE documento_id=?", (did,))
            con.execute("DELETE FROM documentos WHERE id=?", (did,))

    def _responde_de(t):
        aj = None
        try:
            aj = (json.loads(t.get("resumen") or "{}") or {}).get("ajuste") or {}
        except Exception:
            pass
        return "empresa" if aj and aj.get("cuenta") == "519595" else "cajero"

    def recalcular_cierre(eid, tid, real=None, conteo=None, obs=None, responde=None):
        """Vuelve a calcular el cierre de un turno cerrado (con lo que hoy tiene) y rehace su ajuste AC."""
        con = db()
        t = dict(con.execute("SELECT * FROM pos_turnos WHERE id=?", (tid,)).fetchone())
        if t["estado"] != "cerrado":
            return None
        if real is None:
            real = t["real"] or 0
        if conteo is None:
            conteo = json.loads(t.get("conteo") or "{}") or {}
        responde = responde or _responde_de(t)
        _borrar_doc_simple(con, eid, _ajuste_previo(t))
        res = ns["resumen_turno"](t)
        dif = real - res["esperado"]
        if abs(dif) >= 1:
            res["ajuste"] = ns["ajuste_arqueo"](eid, t, dif, responde)
            con.execute("UPDATE documentos SET usuario_id=? WHERE id=?", (t["usuario_id"], res["ajuste"]["id"]))
        con.execute("UPDATE pos_turnos SET esperado=?, real=?, diferencia=?, conteo=?, obs_cierre=?, resumen=? WHERE id=?",
                    (res["esperado"], real, dif, json.dumps(conteo), t["obs_cierre"] if obs is None else obs,
                     json.dumps(res, ensure_ascii=False), tid))
        return {"esperado": res["esperado"], "real": real, "diferencia": dif, "ajuste": res.get("ajuste")}

    @app.post("/api/pos/turnos/<int:tid>/corregir", endpoint="corr_turno_corregir")
    @login_requerido
    def corr_turno_corregir(tid):
        e, t = _turno(tid)
        d = request.get_json(force=True) or {}
        con = db()
        base, fecha = t["base"], t["fecha"]
        if "base" in d and str(d.get("base")).strip() != "":
            base = pesos(d.get("base"))
            if base < 0:
                return err("La base no puede ser negativa")
        if d.get("fecha"):
            fecha = fecha_ok(d.get("fecha"))
        obs_ap = (d.get("obs_apertura") if "obs_apertura" in d else t["obs_apertura"]) or ""
        bb = t["base_billetes"]
        if base != t["base"]:
            bb = json.dumps({})  # la base cambió a mano: ya no corresponde al detalle de billetes
        con.execute("UPDATE pos_turnos SET base=?, fecha=?, obs_apertura=?, base_billetes=? WHERE id=?", (base, fecha, obs_ap.strip()[:500], bb, tid))
        if fecha != t["fecha"] and d.get("mover_ventas", True):
            ids = [r["id"] for r in con.execute("SELECT id FROM documentos WHERE turno_id=? AND empresa_id=?", (tid, e["id"]))]
            aj = _ajuste_previo(t)
            if aj:
                ids.append(aj)
            for did in ids:
                con.execute("UPDATE documentos SET fecha=? WHERE id=?", (fecha, did))
                con.execute("UPDATE asientos SET fecha=? WHERE documento_id=?", (fecha, did))
        out = {"ok": True}
        if t["estado"] == "cerrado":
            conteo = ns["limpia_den"](d.get("conteo")) if d.get("conteo") else None
            if conteo:
                real = ns["suma_den"](conteo)
            elif str(d.get("real", "")).strip() != "":
                real = pesos(d.get("real"))
                conteo = {} if pesos(d.get("real")) != (t["real"] or 0) else None
            else:
                real = None
            obs = (d.get("obs_cierre") if "obs_cierre" in d else None)
            if obs is not None:
                obs = obs.strip()[:800]
            out.update(recalcular_cierre(e["id"], tid, real, conteo, obs, d.get("responde")) or {})
        con.commit()
        return jsonify(out)

    @app.post("/api/pos/turnos/<int:tid>/recalcular", endpoint="corr_turno_recalcular")
    @login_requerido
    def corr_turno_recalcular(tid):
        e, t = _turno(tid)
        if t["estado"] != "cerrado":
            return err("El turno está abierto: no hay cierre que recalcular")
        r = recalcular_cierre(e["id"], tid)
        db().commit()
        return jsonify(dict(r, ok=True))

    @app.post("/api/pos/turnos/<int:tid>/reabrir", endpoint="corr_turno_reabrir")
    @login_requerido
    def corr_turno_reabrir(tid):
        e, t = _turno(tid)
        if t["estado"] != "cerrado":
            return err("Este turno ya está abierto")
        con = db()
        otro = con.execute("SELECT id FROM pos_turnos WHERE empresa_id=? AND usuario_id=? AND estado='abierto' AND id<>?",
                           (e["id"], t["usuario_id"], tid)).fetchone()
        if otro:
            return err(f"Ese cajero ya tiene abierto el turno {otro['id']}. Ciérrelo o elimínelo antes de reabrir este.")
        _borrar_doc_simple(con, e["id"], _ajuste_previo(t))
        con.execute("UPDATE pos_turnos SET estado='abierto', cerrado=NULL, esperado=NULL, real=NULL, diferencia=NULL, conteo=NULL, "
                    "obs_cierre=NULL, resumen=NULL, cerrado_por=NULL WHERE id=?", (tid,))
        con.commit()
        return jsonify({"ok": True})

    @app.delete("/api/pos/turnos/<int:tid>", endpoint="corr_turno_borrar")
    @login_requerido
    def corr_turno_borrar(tid):
        e, t = _turno(tid)
        con = db()
        ventas = [r["id"] for r in con.execute("SELECT id FROM documentos WHERE turno_id=? AND empresa_id=?", (tid, e["id"]))]
        borradas = 0
        if request.args.get("ventas") == "1":
            elim = app.view_functions["api_eliminar_doc"]
            for did in reversed(ventas):
                r = elim(did)
                resp = r[0] if isinstance(r, tuple) else r
                code = r[1] if isinstance(r, tuple) and len(r) > 1 else getattr(resp, "status_code", 200)
                if code >= 400:
                    con.commit()
                    msg = (resp.get_json(silent=True) or {}).get("error") if hasattr(resp, "get_json") else ""
                    return err(f"No se pudo eliminar una venta del turno: {msg}")
                borradas += 1
        t = dict(con.execute("SELECT * FROM pos_turnos WHERE id=?", (tid,)).fetchone())  # el cierre pudo recalcularse al borrar ventas
        _borrar_doc_simple(con, e["id"], _ajuste_previo(t))
        con.execute("UPDATE documentos SET turno_id=NULL WHERE turno_id=? AND empresa_id=?", (tid, e["id"]))
        for tb in ("pos_movimientos", "pos_arqueos_instr", "pos_cajon_ajustes", "pos_trampas"):
            if _hay(tb):
                con.execute(f"DELETE FROM {tb} WHERE turno_id=?", (tid,))
        con.execute("DELETE FROM pos_turnos WHERE id=?", (tid,))
        con.commit()
        return jsonify({"ok": True, "ventas_borradas": borradas, "ventas_sueltas": 0 if borradas else len(ventas)})

    def _mov(mid):
        e = empresa_actual()
        if not puede_corregir():
            abort(403, "Solo el instructor puede corregir movimientos de caja")
        m = db().execute("SELECT m.*, t.estado FROM pos_movimientos m JOIN pos_turnos t ON t.id=m.turno_id WHERE m.id=? AND t.empresa_id=?",
                         (mid, e["id"])).fetchone()
        if not m:
            abort(404, "Movimiento no encontrado")
        return e, dict(m)

    @app.put("/api/pos/movimientos/<int:mid>", endpoint="corr_mov_editar")
    @login_requerido
    def corr_mov_editar(mid):
        e, m = _mov(mid)
        d = request.get_json(force=True) or {}
        tipo = "retiro" if d.get("tipo", m["tipo"]) == "retiro" else "ingreso"
        valor = pesos(d.get("valor", m["valor"]))
        concepto = (d.get("concepto", m["concepto"]) or "").strip()[:200]
        if valor <= 0:
            return err("Escriba el valor")
        db().execute("UPDATE pos_movimientos SET tipo=?, valor=?, concepto=? WHERE id=?", (tipo, valor, concepto, mid))
        r = recalcular_cierre(e["id"], m["turno_id"]) if m["estado"] == "cerrado" else None
        db().commit()
        return jsonify({"ok": True, "cierre": r})

    @app.delete("/api/pos/movimientos/<int:mid>", endpoint="corr_mov_borrar")
    @login_requerido
    def corr_mov_borrar(mid):
        e, m = _mov(mid)
        db().execute("DELETE FROM pos_movimientos WHERE id=?", (mid,))
        r = recalcular_cierre(e["id"], m["turno_id"]) if m["estado"] == "cerrado" else None
        db().commit()
        return jsonify({"ok": True, "cierre": r})

    @app.post("/api/pos/turnos/<int:tid>/movimiento", endpoint="corr_mov_nuevo")
    @login_requerido
    def corr_mov_nuevo(tid):
        e, t = _turno(tid)
        d = request.get_json(force=True) or {}
        tipo = "retiro" if d.get("tipo") == "retiro" else "ingreso"
        valor = pesos(d.get("valor"))
        concepto = (d.get("concepto") or "").strip()[:200]
        if valor <= 0:
            return err("Escriba el valor")
        if not concepto:
            return err("Escriba el motivo")
        db().execute("INSERT INTO pos_movimientos(turno_id,empresa_id,usuario_id,tipo,valor,concepto,creado) VALUES(?,?,?,?,?,?,?)",
                     (tid, e["id"], t["usuario_id"], tipo, valor, concepto, ahora()))
        r = recalcular_cierre(e["id"], tid) if t["estado"] == "cerrado" else None
        db().commit()
        return jsonify({"ok": True, "cierre": r})

    # ------------------------------------------------------------ al tocar una venta de un turno cerrado, su cierre se recalcula
    # Se envuelve la vista ya decorada: antes de llamarla se averigua si el documento es de un turno.
    def _envolver(endpoint):
        orig = app.view_functions.get(endpoint)
        if not orig:
            return

        @wraps(orig)
        def w(did, *a, **k):
            info = None
            try:
                u = ns["usuario"]()
                if u and (u["role"] == "instructor" or corrigiendo()):
                    g.u = u
                    e = empresa_actual()
                    r = db().execute("SELECT turno_id FROM documentos WHERE id=? AND empresa_id=?", (did, e["id"])).fetchone()
                    if r and r["turno_id"]:
                        info = (e["id"], r["turno_id"])
            except Exception:
                info = None
            resp = orig(did, *a, **k)
            code = resp[1] if isinstance(resp, tuple) and len(resp) > 1 else getattr(resp, "status_code", 200)
            if info and code < 400:
                try:
                    t = db().execute("SELECT estado FROM pos_turnos WHERE id=?", (info[1],)).fetchone()
                    if t and t["estado"] == "cerrado":
                        recalcular_cierre(info[0], info[1])
                        db().commit()
                except Exception:
                    app.logger.exception("recalcular cierre")
            return resp
        app.view_functions[endpoint] = w

    for ep in ("api_anular", "api_editar_doc", "api_eliminar_doc"):
        _envolver(ep)

    # ------------------------------------------------------------ rehacer una venta o compra con otras líneas (productos, cantidades, precios)
    # Se reversa todo lo que movió el documento (inventario / kárdex, asiento) y se vuelve a registrar con los datos nuevos,
    # conservando su id, número, quién lo hizo, su turno y los abonos que tenga. Todo en una sola transacción.
    from werkzeug.exceptions import HTTPException

    MEDIOS_POS = ("efectivo", "tarjeta_debito", "tarjeta_credito", "transferencia")

    @app.post("/api/documentos/<int:did>/rehacer", endpoint="corr_rehacer")
    @login_requerido
    def corr_rehacer(did):
        e = empresa_actual()
        if not puede_corregir():
            abort(403, "Solo el instructor puede editar los productos de un documento")
        con = db()
        doc = con.execute("SELECT * FROM documentos WHERE id=? AND empresa_id=?", (did, e["id"])).fetchone()
        if not doc:
            abort(404, "Documento no encontrado")
        doc = dict(doc)
        if doc["tipo"] not in ("FV", "POS", "FC"):
            return err("Solo se pueden rehacer facturas de venta, ventas POS y facturas de compra")
        if doc["estado"] != "activo":
            return err("El documento está anulado")
        d = dict(request.get_json(force=True) or {})
        eid = e["id"]
        dcols = _cols("documentos")
        try:
            # 1) reversar el documento viejo
            if A1:
                ns["_revertir_inventario"](con, doc)
            else:
                r = ns["_anular_efectos"](eid, did, doc)
                if r is not None:
                    con.rollback()
                    return r
                if _hay("kardex"):
                    for pid, primero in con.execute("SELECT producto_id, MIN(id) FROM kardex WHERE documento_id=? GROUP BY producto_id", (did,)).fetchall():
                        if not con.execute("SELECT 1 FROM kardex WHERE producto_id=? AND id>? AND COALESCE(documento_id,0)!=?", (pid, primero, did)).fetchone():
                            con.execute("DELETE FROM kardex WHERE producto_id=? AND documento_id=?", (pid, did))
            con.execute("DELETE FROM asientos WHERE documento_id=?", (did,))
            con.execute("DELETE FROM documentos WHERE id=?", (did,))
            # 2) registrarlo de nuevo con los datos corregidos
            uid = doc["usuario_id"] or g.u["id"]
            if doc["tipo"] in ("FV", "POS"):
                if doc["tipo"] == "POS" and d.get("forma") != "credito":
                    medio = d.get("medio") if d.get("medio") in MEDIOS_POS else "efectivo"
                    res = ns["_items_venta"](eid, d.get("items"))
                    sub, iva = res[1], res[2]
                    ret = pesos(sub * float(d.get("retencion_pct") or 0) / 100) if d.get("retencion_pct") else 0
                    d["pagos"] = [{"medio": medio, "valor": sub + iva - ret, "banco_id": d.get("banco_id")}]
                nuevo, _ = ns["registrar_venta"](eid, doc["tipo"], d, uid)
            else:
                nuevo, _ = ns["registrar_compra"](eid, d, uid)
            # 3) el documento nuevo toma el lugar del viejo
            obs = (d.get("observaciones") or "").strip()
            obs = re.sub(r"\s*\[(Corregido|Anulado) por [^\]]*\]", "", obs) + ns["_marca_correccion"]("Productos corregidos")
            sets, vals = ["id=?", "numero=?", "usuario_id=?", "creado=?", "aplica_a=?", "observaciones=?"], [did, doc["numero"], doc["usuario_id"], doc["creado"], doc["aplica_a"], obs]
            if "turno_id" in dcols:
                sets.append("turno_id=?")
                vals.append(doc.get("turno_id"))
            con.execute(f"UPDATE documentos SET {', '.join(sets)} WHERE id=?", vals + [nuevo])
            con.execute("UPDATE asientos SET documento_id=? WHERE documento_id=?", (did, nuevo))
            if _hay("kardex"):
                con.execute("UPDATE kardex SET documento_id=? WHERE documento_id=?", (did, nuevo))
            lst = getattr(g, "docs_nuevos", None)
            if lst and nuevo in lst:
                lst[lst.index(nuevo)] = did
            pagado = con.execute("SELECT COALESCE(SUM(total),0) FROM documentos WHERE aplica_a=? AND estado='activo'", (did,)).fetchone()[0]
            nd = con.execute("SELECT total, forma FROM documentos WHERE id=?", (did,)).fetchone()
            if pagado and (nd["forma"] != "credito" or pagado - nd["total"] > 1):
                con.rollback()
                return err(f"Esta factura ya tiene abonos por {pagado:,.0f}: debe seguir a crédito y valer al menos eso. Corrija o elimine primero los abonos.".replace(",", "."))
            if doc.get("turno_id") and "turno_id" in dcols:
                t = con.execute("SELECT estado FROM pos_turnos WHERE id=?", (doc["turno_id"],)).fetchone()
                if t and t["estado"] == "cerrado":
                    recalcular_cierre(eid, doc["turno_id"])
            con.commit()
        except HTTPException:
            con.rollback()
            raise
        except Exception:
            con.rollback()
            raise
        return jsonify({"ok": True, "id": did, "numero": doc["numero"]})

    # ------------------------------------------------------------ lista liviana de empresas y aprendices (selector de arriba)
    def _plantillas():
        q = "SELECT id, nombre FROM empresas WHERE grupo_id IS NULL"
        args = []
        if A1:
            q += " AND ficha_id=?"
            args.append(ns["ficha_actual"]())
        return rows(db().execute(q + " ORDER BY nombre", args))

    @app.get("/api/instructor/empresas_lista", endpoint="corr_empresas_lista")
    @instructor_requerido
    def corr_empresas_lista():
        out = []
        for e in _plantillas():
            e["aprendices"] = [{"id": u["id"], "nombre": u["nombre"] or u["username"]} for u in db().execute(
                "SELECT id, nombre, username FROM users WHERE empresa_id=? AND role='aprendiz' AND activo=1 ORDER BY nombre", (e["id"],))]
            out.append(e)
        return jsonify(out)

    # ------------------------------------------------------------ pantalla de errores de un aprendiz
    CAJA = ("1105",)
    BANCO = ("1110", "1120")

    def _libros_de(uid, grupo):
        con = db()
        out = []
        lid = libro_de(grupo, uid, crear=False)
        if lid:
            out.append({"id": lid, "nombre": "Taller general"})
        if "ejercicio_id" in _cols("empresas"):
            for r in con.execute("SELECT e.id, x.titulo FROM empresas e JOIN ejercicios x ON x.id=e.ejercicio_id WHERE e.grupo_id=? AND e.dueno_id=? "
                                 "AND e.ejercicio_id IS NOT NULL ORDER BY x.id", (grupo, uid)):
                out.append({"id": r["id"], "nombre": f"Práctica «{r['titulo']}»"})
        return out

    @app.get("/api/instructor/errores/<int:uid>", endpoint="corr_errores")
    @instructor_requerido
    def corr_errores(uid):
        con = db()
        u = con.execute("SELECT id, nombre, username, empresa_id FROM users WHERE id=? AND role='aprendiz'", (uid,)).fetchone()
        if not u or not u["empresa_id"]:
            abort(404, "Aprendiz no encontrado o sin empresa")
        grupo = u["empresa_id"]
        emp = con.execute("SELECT nombre FROM empresas WHERE id=?", (grupo,)).fetchone()
        libros = _libros_de(uid, grupo)
        base = {"aprendiz": {"id": uid, "nombre": u["nombre"] or u["username"]}, "empresa": {"id": grupo, "nombre": emp["nombre"] if emp else ""},
                "libros": libros}
        if not libros:
            return jsonify(dict(base, libro=None))
        cerr = ns.get("libro_cerrado") or (lambda _l: False)
        for x in libros:
            r = con.execute("SELECT COUNT(*) n, MAX(creado) ult FROM documentos WHERE empresa_id=? AND usuario_id=?", (x["id"], uid)).fetchone()
            x["docs"], x["ultimo"] = r["n"], r["ult"] or ""
            x["cerrada"] = cerr(x["id"])
            if x["cerrada"]:
                x["nombre"] += " 🔒 cerrada"
        pedido = request.args.get("ver", type=int)
        # sin pedir uno: el libro donde el aprendiz trabajó por última vez (sin contar las prácticas cerradas)
        abiertos = [x for x in libros if not x["cerrada"]] or libros
        lid = pedido if pedido in [x["id"] for x in libros] else max(abiertos, key=lambda x: (x["ultimo"], -x["id"]))["id"]
        out = dict(base, libro=lid, **analizar(lid))
        out["clave"] = contra_clave(grupo, lid)  # v-pendientes: qué le falta frente a la clave de los ejercicios
        if cerr(lid):  # práctica cerrada: se ven sus documentos (para corregir si quiere), pero ya no sus errores
            out["problemas"], out["clave"], out["practica_cerrada"] = [], [], True
        return jsonify(out)

    def contra_clave(grupo, lid):
        """Ejercicios que se revisan con ESE libro: en Activos I la práctica (empresas.ejercicio_id); en Activos II el libro del aprendiz."""
        try:
            con = db()
            try:
                xid = con.execute("SELECT ejercicio_id FROM empresas WHERE id=?", (lid,)).fetchone()[0]
                practicas = True
            except Exception:
                xid, practicas = None, False
            out = []
            for ej in ns["ejercicios_de"](grupo, False):
                if practicas and ej["id"] != xid:
                    continue
                if "ej_cerrado" in ns and ns["ej_cerrado"](ej):  # práctica cerrada: sus errores no salen
                    continue
                r = ns["comparar"](ej, lid, con_clave=True)
                if r.get("sin_clave"):
                    continue
                extras = ns["extras_caja"](ej, ej.get("clave_id"), lid) if "extras_caja" in ns else []
                mal = [i for i in r["items"] if not i["ok"]]
                if "explicar_punto" in ns:
                    for i in mal:
                        try:
                            i.update(ns["explicar_punto"](ej, i, lid))
                        except Exception:
                            pass
                out.append({"id": ej["id"], "titulo": ej["titulo"], "correctas": r["correctas"], "total": r["total"], "cuadro": r.get("cuadro", False),
                            "mal": mal, "extras": extras, "publicado": bool(ej.get("publicado", 1))})
            return out
        except Exception:
            app.logger.exception("contra_clave")
            return []

    def analizar(lid):  # también lo usa borrador.py (revisión antes de enviar)
        con = db()
        cuentas = {r["codigo"]: {"nombre": r["nombre"], "naturaleza": r["naturaleza"]} for r in con.execute("SELECT codigo, nombre, naturaleza FROM cuentas WHERE empresa_id=?", (lid,))}
        terceros = rows(con.execute("SELECT id, nombre, doc, tipo FROM terceros WHERE empresa_id=? ORDER BY nombre", (lid,)))
        tnom = {t["id"]: t["nombre"] for t in terceros}
        bancos = rows(con.execute("SELECT id, nombre, numero, cuenta FROM bancos WHERE empresa_id=? ORDER BY id", (lid,)))
        bnom = {b["id"]: f"{b['nombre']} {b['numero'] or ''}".strip() for b in bancos}
        prods = {r["id"]: r for r in rows(con.execute("SELECT * FROM productos WHERE empresa_id=?", (lid,)))}
        usuarios = {r["id"]: (r["nombre"] or r["username"]) for r in con.execute("SELECT id, nombre, username FROM users")}
        dcols = _cols("documentos")
        docs = rows(con.execute("SELECT * FROM documentos WHERE empresa_id=? ORDER BY fecha, id", (lid,)))
        asis = {}
        for a in rows(con.execute("SELECT * FROM asientos WHERE empresa_id=? ORDER BY id", (lid,))):
            asis.setdefault(a["documento_id"], []).append(a)
        problemas = []
        dprob = {}

        def marca(did, nivel, texto):
            dprob.setdefault(did, []).append({"nivel": nivel, "texto": texto})

        out_docs = []
        firmas = {}
        hoy_ = hoy()
        tope_ = hoy_  # «fecha futura» = después de la fecha de trabajo que fija el instructor (o del corte del ejercicio), no de hoy
        if "fecha_limite" in ns:
            try:
                tope_ = max(hoy_, ns["fecha_limite"](lid) or hoy_)
            except Exception:
                tope_ = hoy_
        for d in docs:
            det = {}
            try:
                det = json.loads(d.get("detalle") or "[]")
            except Exception:
                det = []
            items = det.get("items", []) if isinstance(det, dict) else (det if isinstance(det, list) else [])
            its = []
            for it in items:
                if not isinstance(it, dict):
                    continue
                p = prods.get(it.get("producto_id")) if it.get("producto_id") else None
                cant = it.get("cantidad") or 0
                precio = it.get("precio", it.get("costo", it.get("valor", 0))) or 0
                its.append({"producto": (p["nombre"] if p else it.get("nombre") or it.get("descripcion") or it.get("concepto") or ""),
                            "cantidad": cant, "precio": precio, "descuento": it.get("descuento") or it.get("desc") or 0,
                            "iva": it.get("iva"), "subtotal": it.get("subtotal", it.get("total", (cant or 0) * (precio or 0)))})
            lin = asis.get(d["id"], [])
            for l in lin:
                l["cuenta_nombre"] = (cuentas.get(l["cuenta"]) or {}).get("nombre", "")
                l["banco"] = bnom.get(l["banco_id"])
                l["tercero"] = tnom.get(l["tercero_id"])
            pend = d.get("asiento_estado") == "pendiente" if "asiento_estado" in dcols else False
            clave = []
            if pend:
                try:
                    clave = json.loads(d.get("asiento_clave") or "[]")
                except Exception:
                    clave = []
                for l in clave:
                    l["cuenta_nombre"] = (cuentas.get(l.get("cuenta")) or {}).get("nombre", "")
                    l["banco"] = bnom.get(l.get("banco_id"))
            activo = d["estado"] == "activo"
            td, tc = sum(l["debito"] or 0 for l in lin), sum(l["credito"] or 0 for l in lin)
            if activo:
                if lin and round(td) != round(tc):
                    marca(d["id"], "mal", f"El asiento no cuadra: débitos {td:,.0f} y créditos {tc:,.0f}".replace(",", "."))
                if not lin and not pend and (d["total"] or 0) > 0:
                    marca(d["id"], "mal", "No tiene asiento contable: no aparece en los libros")
                if pend:
                    marca(d["id"], "aviso", "El aprendiz no ha elaborado el asiento: este documento todavía no cuenta en los libros")
                for l in lin:
                    if l["cuenta"] not in cuentas:
                        marca(d["id"], "aviso", f"Usa la cuenta {l['cuenta']}, que no está en el plan de cuentas del libro")
                    if l["cuenta"].startswith(BANCO) and not l["banco_id"] and bancos:
                        marca(d["id"], "aviso", f"La línea de la cuenta {l['cuenta']} no dice de qué banco es (no sale en la conciliación)")
                if d["fecha"] > tope_:
                    marca(d["id"], "aviso", f"Tiene fecha futura ({d['fecha']})" + (f": es posterior a la fecha de trabajo ({tope_})" if tope_ != hoy_ else ""))
                if d.get("forma") == "credito" and not d.get("tercero_id"):
                    marca(d["id"], "mal", "Es a crédito y no tiene cliente o proveedor")
                if d.get("forma") == "credito":
                    pagado = con.execute("SELECT COALESCE(SUM(total),0) FROM documentos WHERE aplica_a=? AND estado='activo'", (d["id"],)).fetchone()[0]
                    if pagado - (d["total"] or 0) > 1:
                        marca(d["id"], "mal", f"Le abonaron más de lo que vale: abonos {pagado:,.0f} y la factura es de {d['total']:,.0f}".replace(",", "."))
                f = (d["tipo"], d.get("tercero_id"), round(d["total"] or 0), d["fecha"])
                if (d["referencia"] or "") not in ("SALDO INICIAL", "INV. INICIAL") and (d["total"] or 0) > 0:
                    firmas.setdefault(f, []).append(d["id"])
            out_docs.append({"id": d["id"], "tipo": d["tipo"], "nombre_tipo": NOMBRE_DOC.get(d["tipo"], d["tipo"]), "numero": d["numero"],
                             "fecha": d["fecha"], "tercero": tnom.get(d.get("tercero_id")), "tercero_id": d.get("tercero_id"),
                             "forma": d.get("forma"), "medio": d.get("medio"), "banco": bnom.get(d.get("banco_id")),
                             "referencia": d.get("referencia"), "observaciones": d.get("observaciones"), "total": d["total"],
                             "subtotal": d.get("subtotal"), "iva": d.get("iva"), "estado": d["estado"], "creado": d.get("creado"),
                             "usuario": usuarios.get(d.get("usuario_id")), "turno_id": d.get("turno_id") if "turno_id" in dcols else None,
                             "aplica_a": d.get("aplica_a"), "items": its, "asiento": lin, "pendiente": pend, "asiento_clave": clave,
                             "pagos": det.get("pagos") if isinstance(det, dict) else None})
        for f, ids in firmas.items():
            if len(ids) > 1:
                nums = [x["numero"] for x in out_docs if x["id"] in ids]
                for did in ids:
                    marca(did, "aviso", "Posible documento repetido: " + ", ".join(nums) + " tienen el mismo tipo, tercero, valor y fecha")

        # ---- movimiento de caja y bancos con saldo corrido
        def corrido(filtro_sql, args, etiqueta):
            lineas = rows(con.execute(
                "SELECT a.*, d.numero, d.tipo, d.tercero_id, d.estado FROM asientos a JOIN documentos d ON d.id=a.documento_id "
                "WHERE a.empresa_id=? AND d.estado='activo' AND " + filtro_sql + " ORDER BY a.fecha, d.id, a.id", [lid] + args))
            s, primero, minimo, dias = 0, None, 0, {}
            for l in lineas:
                s += (l["debito"] or 0) - (l["credito"] or 0)
                l["saldo"] = s
                l["tercero"] = tnom.get(l["tercero_id"])
                l["cuenta_nombre"] = (cuentas.get(l["cuenta"]) or {}).get("nombre", "")
                dias[l["fecha"]] = s
                if s < -0.5 and primero is None:
                    primero = l["id"]
                minimo = min(minimo, s)
            neg_dias = [f for f, v in sorted(dias.items()) if v < -0.5]
            return {"nombre": etiqueta, "lineas": lineas, "saldo": s, "primero_negativo": primero, "minimo": minimo, "dias_negativos": neg_dias}

        cajas = []
        for cta in sorted({c for c in cuentas if c.startswith(CAJA)} | {r[0] for r in con.execute(
                "SELECT DISTINCT a.cuenta FROM asientos a WHERE a.empresa_id=? AND a.cuenta LIKE '1105%'", (lid,))}):
            c = corrido("a.cuenta=?", [cta], f"{cta} {(cuentas.get(cta) or {}).get('nombre', 'Caja')}")
            if c["lineas"]:
                c["cuenta"] = cta
                cajas.append(c)
        bancos_out = []
        for b in bancos:
            c = corrido("a.banco_id=?", [b["id"]], f"{b['nombre']} {b['numero'] or ''}".strip())
            c["cuenta"] = b["cuenta"]
            bancos_out.append(c)
        sin_banco = corrido("(a.cuenta LIKE '1110%' OR a.cuenta LIKE '1120%') AND a.banco_id IS NULL", [], "Bancos sin cuenta bancaria escogida")
        if sin_banco["lineas"]:
            bancos_out.append(sin_banco)
        # 2026-12-04: si el saldo inicial tiene fecha posterior, ESE es el error (uno solo), no cada documento
        si_doc = db().execute("SELECT id, numero, fecha FROM documentos WHERE empresa_id=? AND estado='activo' AND tipo='CC' AND UPPER(COALESCE(referencia,''))='SALDO INICIAL' "
                              "ORDER BY fecha LIMIT 1", (lid,)).fetchone()
        for c in cajas + bancos_out:
            if c["primero_negativo"]:
                l = next(x for x in c["lineas"] if x["id"] == c["primero_negativo"])
                if si_doc and l["fecha"] < si_doc["fecha"]:
                    if any(p.get("si_tarde") for p in problemas):
                        continue
                    problemas.append({"si_tarde": True, **{"nivel": "mal", "doc": si_doc["id"], "seccion": "dinero",
                                      "texto": f"La caja o el banco queda en negativo desde {l['numero']} del {l['fecha']} porque los saldos iniciales ({si_doc['numero']}) "
                                               f"tienen fecha {si_doc['fecha']}, posterior. Corrija la fecha de {si_doc['numero']} (un solo cambio) y se arregla."}})
                    continue
                problemas.append({"nivel": "mal", "doc": l["documento_id"], "seccion": "dinero",
                                  "texto": f"{c['nombre']}: el saldo queda en negativo con {l['numero']} del {l['fecha']} ({l['saldo']:,.0f}).".replace(",", ".")
                                  + (f" Días que terminan en negativo: {', '.join(c['dias_negativos'][:6])}{'…' if len(c['dias_negativos']) > 6 else ''}." if c["dias_negativos"] else " Al final del día se recupera (revise el orden o las fechas).")})
                marca(l["documento_id"], "mal", f"Con este documento {c['nombre']} queda en negativo ({l['saldo']:,.0f})".replace(",", "."))

        # ---- inventario negativo
        inv = []
        for p in prods.values():
            if (p.get("stock") or 0) < -0.0001:
                inv.append({"id": p["id"], "nombre": p["nombre"], "stock": p["stock"]})
                problemas.append({"nivel": "mal", "seccion": "inventario", "texto": f"El producto «{p['nombre']}» tiene existencias negativas ({p['stock']:g}): vendió más de lo que compró o le falta una compra."})

        # ---- saldos con naturaleza contraria
        contrarios = []
        for r in con.execute("SELECT a.cuenta, SUM(a.debito) d, SUM(a.credito) c FROM asientos a JOIN documentos x ON x.id=a.documento_id "
                             "WHERE a.empresa_id=? AND x.estado='activo' GROUP BY a.cuenta", (lid,)):
            info = cuentas.get(r["cuenta"]) or {}
            nat = info.get("naturaleza") or ("D" if r["cuenta"][:1] in "1567" else "C")
            s = (r["d"] or 0) - (r["c"] or 0)
            if r["cuenta"].startswith(CAJA) or r["cuenta"].startswith(BANCO):
                continue  # ya están arriba
            if (nat == "D" and s < -1) or (nat == "C" and s > 1):
                contrarios.append({"cuenta": r["cuenta"], "nombre": info.get("nombre", ""), "saldo": s, "naturaleza": nat})
        for c in contrarios:
            problemas.append({"nivel": "aviso", "seccion": "contrarios", "cuenta": c["cuenta"],
                              "texto": f"La cuenta {c['cuenta']} {c['nombre']} quedó con saldo {'crédito' if c['saldo'] < 0 else 'débito'} de {abs(c['saldo']):,.0f}, contrario a su naturaleza.".replace(",", ".")})

        # ---- turnos de caja
        turnos = []
        if _hay("pos_turnos"):
            for t in rows(con.execute("SELECT * FROM pos_turnos WHERE empresa_id=? ORDER BY id", (lid,))):
                movs = rows(con.execute("SELECT * FROM pos_movimientos WHERE turno_id=? ORDER BY id", (t["id"],)))
                res = None
                if t["estado"] == "abierto":
                    try:
                        res = ns["resumen_turno"](t)
                    except Exception:
                        res = None
                else:
                    try:
                        res = json.loads(t["resumen"] or "{}")
                    except Exception:
                        res = {}
                    # ¿el cierre guardado ya no coincide con lo que hoy tiene el turno?
                    try:
                        hoy_res = ns["resumen_turno"](t)
                        if abs((hoy_res["esperado"] or 0) - (t["esperado"] or 0)) >= 1:
                            t["desactualizado"] = hoy_res["esperado"]
                    except Exception:
                        pass
                n_ventas = con.execute("SELECT COUNT(*) FROM documentos WHERE turno_id=? AND estado='activo'", (t["id"],)).fetchone()[0]
                turnos.append({"id": t["id"], "cajero": usuarios.get(t["usuario_id"]), "fecha": t["fecha"], "abierto": t["abierto"], "cerrado": t["cerrado"],
                               "estado": t["estado"], "base": t["base"], "esperado": t["esperado"] if t["estado"] == "cerrado" else (res or {}).get("esperado"),
                               "real": t["real"], "diferencia": t["diferencia"], "obs_apertura": t["obs_apertura"], "obs_cierre": t["obs_cierre"],
                               "movimientos": movs, "n_ventas": n_ventas, "ajuste": (res or {}).get("ajuste"), "desactualizado": t.get("desactualizado"),
                               "total_ventas": (res or {}).get("total_ventas", 0)})
                if t["estado"] == "cerrado" and abs(t["diferencia"] or 0) >= 1:
                    problemas.append({"nivel": "aviso", "seccion": "turnos", "turno": t["id"],
                                      "texto": f"Turno {t['id']} ({t['fecha']}): {'sobrante' if t['diferencia'] > 0 else 'faltante'} de {abs(t['diferencia']):,.0f} al cerrar.".replace(",", ".")})
                if t.get("desactualizado") is not None:
                    problemas.append({"nivel": "aviso", "seccion": "turnos", "turno": t["id"],
                                      "texto": f"Turno {t['id']}: después de cerrarlo cambiaron sus ventas o movimientos; el cierre dice esperado {t['esperado']:,.0f} y hoy daría {t['desactualizado']:,.0f}. Use «Recalcular».".replace(",", ".")})
                if t["estado"] == "abierto" and t["fecha"] < hoy_:
                    problemas.append({"nivel": "aviso", "seccion": "turnos", "turno": t["id"], "texto": f"Turno {t['id']} del {t['fecha']} sigue abierto."})

        # ---- problemas de documentos al final de la lista general
        for d in out_docs:
            d["problemas"] = dprob.get(d["id"], [])
            for p in d["problemas"]:
                if p["nivel"] == "mal" and "queda en negativo" in p["texto"]:
                    continue  # ya está en la lista de dinero
                problemas.append({"nivel": p["nivel"], "doc": d["id"], "seccion": "docs", "texto": f"{d['numero']}: {p['texto']}"})
        orden = {"mal": 0, "aviso": 1}
        problemas.sort(key=lambda p: orden.get(p["nivel"], 2))
        tot_d = sum(l["debito"] or 0 for d in out_docs if d["estado"] == "activo" for l in d["asiento"])
        tot_c = sum(l["credito"] or 0 for d in out_docs if d["estado"] == "activo" for l in d["asiento"])
        return {"problemas": problemas, "documentos": out_docs, "cajas": cajas, "bancos": bancos_out, "inventario": inv,
                "contrarios": contrarios, "turnos": turnos, "sumas": {"debitos": tot_d, "creditos": tot_c},
                "cuentas": [{"codigo": k, "nombre": v["nombre"]} for k, v in sorted(cuentas.items())],
                "terceros": [{"id": t["id"], "nombre": t["nombre"], "doc": t["doc"]} for t in terceros],
                "lista_bancos": [{"id": b["id"], "nombre": bnom[b["id"]], "cuenta": b["cuenta"]} for b in bancos],
                "productos": [{"id": p["id"], "nombre": p["nombre"], "codigo": p.get("codigo"), "precio": p.get("precio"), "iva": p.get("iva"), "stock": p.get("stock")} for p in sorted(prods.values(), key=lambda x: x["nombre"] or "")]}

    ns["corr_analizar"] = analizar
    ns["corr_recalcular_cierre"] = recalcular_cierre

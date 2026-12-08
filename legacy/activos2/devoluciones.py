"""Devolver al aprendiz para que él mismo corrija (compartido por Activos I y Activos II).

El instructor, desde la vista de un documento, desde «Errores y documentos por aprendiz» o desde «Revisión de aprendices»,
devuelve al aprendiz un documento concreto o todo un libro (taller general o una práctica) con una observación.
- El aprendiz lo ve en «Por corregir» (Aula Contable), con aviso en el inicio y en el documento.
- Mientras esté «por corregir», el aprendiz puede editar, rehacer (productos y valores) o eliminar ESE documento
  (o los documentos de ESE libro, si se devolvió el libro entero), aunque normalmente solo el instructor puede.
  Si era una práctica cerrada, puede entrar a ella para corregir.
- Cuando termina oprime «Ya lo corregí» (con un comentario opcional). El instructor lo revisa y lo da por bueno
  o lo devuelve otra vez con una observación nueva. Todo queda en el historial.

Se instala al final de cada app con:  import devoluciones; devoluciones.instalar(globals())
Tabla nueva: devoluciones (no toca las demás).
"""
import json
import re

from flask import abort, g, jsonify, request, session

ESQUEMA = """
CREATE TABLE IF NOT EXISTS devoluciones (
  id INTEGER PRIMARY KEY, usuario_id INTEGER NOT NULL, libro_id INTEGER NOT NULL, documento_id INTEGER,
  titulo TEXT, observacion TEXT, estado TEXT DEFAULT 'por_corregir', respuesta TEXT, historial TEXT,
  instructor_id INTEGER, creada TEXT, actualizada TEXT);
CREATE INDEX IF NOT EXISTS ix_dev_usuario ON devoluciones(usuario_id, estado);
CREATE INDEX IF NOT EXISTS ix_dev_libro ON devoluciones(libro_id, estado);
"""

RUTAS_DOC = re.compile(r"^/api/documentos/(\d+)(/rehacer)?/?$")


def instalar(ns):
    app, db, rows = ns["app"], ns["db"], ns["rows"]
    login_requerido, instructor_requerido = ns["login_requerido"], ns["instructor_requerido"]
    corrigiendo, ahora = ns["corrigiendo"], ns["ahora"]
    NOMBRE_DOC = ns.get("NOMBRE_DOC", {})
    A1 = "ficha_actual" in ns

    con = ns["sqlite3"].connect(ns["DB"], timeout=30)
    con.executescript(ESQUEMA)
    con.commit()
    con.close()

    def err(msg, code=400):
        return jsonify({"error": msg}), code

    def _usuario():
        uid = session.get("uid")
        if not uid:
            return None
        r = db().execute("SELECT * FROM users WHERE id=?", (uid,)).fetchone()
        return dict(r) if r else None

    def _es_instructor(u):
        return bool(u) and (u["role"] == "instructor" or corrigiendo())

    def _instructor_id(u):
        return session.get("corrige_uid") or u["id"]

    def _nombre_doc(tipo):
        try:
            return NOMBRE_DOC.get(tipo) or tipo
        except Exception:
            return tipo

    def _nombre_libro(lid):
        e = db().execute("SELECT * FROM empresas WHERE id=?", (lid,)).fetchone()
        if not e:
            return "Libro"
        e = dict(e)
        if e.get("ejercicio_id"):
            x = db().execute("SELECT titulo FROM ejercicios WHERE id=?", (e["ejercicio_id"],)).fetchone()
            return f"Práctica «{x['titulo'] if x else 'Práctica'}»"
        return "Taller general"

    def _hist(d, quien, accion, texto):
        h = []
        try:
            h = json.loads(d.get("historial") or "[]") or []
        except Exception:
            pass
        h.append({"fecha": ahora(), "quien": quien, "accion": accion, "texto": (texto or "")[:2000]})
        return json.dumps(h, ensure_ascii=False)

    def _abierta_doc(uid, did, lid, estados=("por_corregir",)):
        q = ",".join("?" * len(estados))
        return db().execute(f"SELECT * FROM devoluciones WHERE usuario_id=? AND estado IN ({q}) AND libro_id=? "
                            f"AND (documento_id=? OR documento_id IS NULL) ORDER BY documento_id IS NULL, id DESC LIMIT 1",
                            (uid, *estados, lid, did)).fetchone()

    def _fila(d):
        d = dict(d)
        try:
            d["historial"] = json.loads(d.get("historial") or "[]")
        except Exception:
            d["historial"] = []
        return d

    # ------------------------------------------------------------ permiso del aprendiz sobre lo que le devolvieron
    pc0 = ns["puede_corregir"]

    def puede_corregir():
        return pc0() or bool(g.get("dev_permiso"))

    ns["puede_corregir"] = puede_corregir

    mc0 = ns.get("_marca_correccion")
    if mc0:
        def _marca_correccion(accion):
            if g.get("dev_permiso"):
                quien = g.u["nombre"] or g.u["username"]
                return f" [{accion} por el aprendiz {quien} el {ahora()} (devuelto por el instructor)]"
            return mc0(accion)
        ns["_marca_correccion"] = _marca_correccion

    @app.before_request
    def _dev_permiso():
        if request.method not in ("PUT", "DELETE", "POST"):
            return
        m = RUTAS_DOC.match(request.path)
        if not m or (request.method == "POST" and not m.group(2)) or (request.method != "POST" and m.group(2)):
            return
        u = _usuario()
        if not u or _es_instructor(u):
            return
        did = int(m.group(1))
        d = db().execute("SELECT empresa_id FROM documentos WHERE id=?", (did,)).fetchone()
        if d and _abierta_doc(u["id"], did, d["empresa_id"]):
            g.dev_permiso = did

    @app.after_request
    def _dev_registro(resp):
        """Lo que el aprendiz cambia en un documento devuelto queda anotado en el historial de la devolución."""
        did = g.get("dev_permiso")
        if not did or resp.status_code >= 400:
            return resp
        try:
            u = g.u
            con = db()
            accion = {"PUT": "editó el asiento de", "DELETE": "eliminó"}.get(request.method, "rehízo productos y valores de")
            num = g.get("dev_num")
            r = con.execute("SELECT numero FROM documentos WHERE id=?", (did,)).fetchone()
            num = r["numero"] if r else (num or f"documento {did}")
            dv = con.execute("SELECT * FROM devoluciones WHERE usuario_id=? AND estado='por_corregir' AND (documento_id=? OR documento_id IS NULL) "
                             "ORDER BY documento_id IS NULL, id DESC LIMIT 1", (u["id"], did)).fetchone()
            if dv:
                con.execute("UPDATE devoluciones SET historial=?, actualizada=? WHERE id=?",
                            (_hist(dict(dv), u["nombre"] or u["username"], "cambio", f"El aprendiz {accion} {num}"), ahora(), dv["id"]))
                con.commit()
        except Exception:
            app.logger.exception("devoluciones registro")
        return resp

    @app.before_request
    def _dev_num():
        # número del documento antes de eliminarlo (para el historial)
        if request.method == "DELETE" and g.get("dev_permiso"):
            r = db().execute("SELECT numero FROM documentos WHERE id=?", (g.dev_permiso,)).fetchone()
            g.dev_num = r["numero"] if r else None

    # ------------------------------------------------------------ práctica cerrada: el aprendiz entra si tiene algo por corregir en ella
    if A1 and "eid_sesion" in ns:
        es0 = ns["eid_sesion"]

        def eid_sesion(u):
            xp = session.get("practica")
            if xp and u["role"] != "instructor" and not corrigiendo():
                r = db().execute("SELECT d.libro_id FROM devoluciones d JOIN empresas e ON e.id=d.libro_id "
                                 "JOIN ejercicios x ON x.id=e.ejercicio_id AND x.publicado=1 AND COALESCE(x.practica_activa,0)=1 "
                                 "WHERE d.usuario_id=? AND e.ejercicio_id=? AND e.dueno_id=? AND d.estado='por_corregir' LIMIT 1",
                                 (u["id"], xp, u["id"])).fetchone()
                if r:
                    return r["libro_id"]
            return es0(u)

        ns["eid_sesion"] = eid_sesion

    # v1.57: lo devuelto en una práctica CERRADA no le aparece al aprendiz hasta que el instructor la vuelva a abrir
    NO_CERRADA = (" AND NOT EXISTS (SELECT 1 FROM empresas pe JOIN ejercicios px ON px.id=pe.ejercicio_id WHERE pe.id=d.libro_id "
                  "AND NOT (px.publicado=1 AND COALESCE(px.practica_activa,0)=1))") if A1 else ""

    # ------------------------------------------------------------ estado: contador para el menú
    def _envolver(nombre, fn):
        v0 = app.view_functions.get(nombre)
        if not v0:
            return
        app.view_functions[nombre] = fn(v0)

    def _con_estado(v0):
        def v(*a, **k):
            resp = v0(*a, **k)
            try:
                if getattr(resp, "status_code", 200) != 200 or not resp.is_json:
                    return resp
                out = resp.get_json()
                u = _usuario()
                if u and isinstance(out, dict) and out.get("usuario"):
                    if u["role"] == "instructor":
                        out["dev_revisar"] = db().execute("SELECT COUNT(*) FROM devoluciones WHERE estado='corregido'").fetchone()[0]
                    else:
                        out["por_corregir"] = db().execute("SELECT COUNT(*) FROM devoluciones d WHERE d.usuario_id=? AND d.estado='por_corregir'" + ("" if corrigiendo() else NO_CERRADA), (u["id"],)).fetchone()[0]
                    return jsonify(out)
            except Exception:
                app.logger.exception("devoluciones estado")
            return resp
        return v

    _envolver("api_estado", _con_estado)

    # el documento dice si está devuelto, y al instructor de quién es el libro
    def _con_doc(v0):
        def v(did, *a, **k):
            resp = v0(did, *a, **k)
            try:
                if getattr(resp, "status_code", 200) != 200 or not resp.is_json:
                    return resp
                d = resp.get_json()
                u = _usuario()
                lid = (d.get("empresa") or {}).get("id") or d.get("empresa_id")
                e = db().execute("SELECT e.dueno_id, us.nombre, us.username, us.role FROM empresas e LEFT JOIN users us ON us.id=e.dueno_id WHERE e.id=?", (lid,)).fetchone()
                dueno = e["dueno_id"] if e and e["role"] == "aprendiz" else None
                if dueno:
                    if _es_instructor(u):
                        d["dev_dueno"] = {"id": dueno, "nombre": e["nombre"] or e["username"]}
                        dv = _abierta_doc(dueno, did, lid, ("por_corregir", "corregido"))
                    else:
                        dv = _abierta_doc(u["id"], did, lid, ("por_corregir", "corregido")) if u["id"] == dueno else None
                    if dv:
                        d["devolucion"] = _fila(dv)
                        d["dev_puede"] = dv["estado"] == "por_corregir" and not _es_instructor(u)
                return jsonify(d)
            except Exception:
                app.logger.exception("devoluciones doc")
            return resp
        return v

    _envolver("api_documento", _con_doc)

    # ------------------------------------------------------------ instructor: devolver
    def _exige_instructor():
        u = _usuario()
        if not _es_instructor(u):
            abort(403, "Solo el instructor")
        g.u = u
        return u

    @app.post("/api/devoluciones", endpoint="dev_crear")
    @login_requerido
    def dev_crear():
        u = _exige_instructor()
        b = request.get_json(force=True) or {}
        obs = (b.get("observacion") or "").strip()
        if len(obs) < 3:
            return err("Escriba qué debe corregir el aprendiz")
        con = db()
        did = int(b.get("documento_id") or 0) or None
        if did:
            doc = con.execute("SELECT * FROM documentos WHERE id=?", (did,)).fetchone()
            if not doc:
                return err("Documento no encontrado", 404)
            lid = doc["empresa_id"]
            titulo = f"{doc['numero']} · {_nombre_doc(doc['tipo'])}"
        else:
            lid = int(b.get("libro_id") or 0) or None
            if not lid and b.get("usuario_id"):
                ap = con.execute("SELECT * FROM users WHERE id=?", (int(b["usuario_id"]),)).fetchone()
                if ap and ap["empresa_id"]:
                    r = con.execute("SELECT id FROM empresas WHERE grupo_id=? AND dueno_id=? AND COALESCE(ejercicio_id,0)=0" if A1 else
                                    "SELECT id FROM empresas WHERE grupo_id=? AND dueno_id=? ORDER BY id LIMIT 1", (ap["empresa_id"], ap["id"])).fetchone()
                    lid = r["id"] if r else None
            if not lid:
                return err("Ese aprendiz todavía no tiene libro")
            titulo = "Todo el libro: " + _nombre_libro(lid)
        e = con.execute("SELECT e.dueno_id, us.role FROM empresas e LEFT JOIN users us ON us.id=e.dueno_id WHERE e.id=?", (lid,)).fetchone()
        if not e or e["role"] != "aprendiz":
            return err("Ese documento no está en el libro de un aprendiz (es de la plantilla o del instructor)")
        uid = e["dueno_id"]
        quien = "Instructor"
        r = con.execute("SELECT nombre, username FROM users WHERE id=?", (_instructor_id(u),)).fetchone()
        if r:
            quien = r["nombre"] or r["username"]
        previa = con.execute("SELECT * FROM devoluciones WHERE usuario_id=? AND libro_id=? AND COALESCE(documento_id,0)=? AND estado IN ('por_corregir','corregido')",
                             (uid, lid, did or 0)).fetchone()
        if previa:
            con.execute("UPDATE devoluciones SET observacion=?, estado='por_corregir', historial=?, actualizada=?, instructor_id=? WHERE id=?",
                        (obs, _hist(dict(previa), quien, "devuelto", obs), ahora(), _instructor_id(u), previa["id"]))
            nid = previa["id"]
        else:
            nid = con.execute("INSERT INTO devoluciones(usuario_id, libro_id, documento_id, titulo, observacion, estado, historial, instructor_id, creada, actualizada) "
                              "VALUES(?,?,?,?,?,'por_corregir',?,?,?,?)",
                              (uid, lid, did, titulo, obs, _hist({}, quien, "devuelto", obs), _instructor_id(u), ahora(), ahora())).lastrowid
        con.commit()
        ap = con.execute("SELECT nombre, username FROM users WHERE id=?", (uid,)).fetchone()
        return jsonify({"ok": True, "id": nid, "aprendiz": ap["nombre"] or ap["username"]})

    def _lista(where, args):
        L = rows(db().execute(
            "SELECT d.*, us.nombre aprendiz, us.username, e.nombre empresa, e.grupo_id, doc.numero doc_numero, doc.tipo doc_tipo, doc.estado doc_estado, "
            "doc.total doc_total, doc.fecha doc_fecha FROM devoluciones d JOIN users us ON us.id=d.usuario_id JOIN empresas e ON e.id=d.libro_id "
            "LEFT JOIN documentos doc ON doc.id=d.documento_id WHERE " + where +
            " ORDER BY CASE d.estado WHEN 'corregido' THEN 0 WHEN 'por_corregir' THEN 1 ELSE 2 END, d.actualizada DESC", args))
        nombres = {}
        for d in L:
            try:
                d["historial"] = json.loads(d.get("historial") or "[]")
            except Exception:
                d["historial"] = []
            if d["libro_id"] not in nombres:
                nombres[d["libro_id"]] = _nombre_libro(d["libro_id"])
            d["libro"] = nombres[d["libro_id"]]
            d["aprendiz"] = d["aprendiz"] or d["username"]
            d["doc_borrado"] = bool(d["documento_id"]) and not d["doc_numero"]
        if A1 and L:
            fichas = {r["id"]: r["nombre"] for r in db().execute("SELECT id, nombre FROM fichas")}
            if len(fichas) > 1:
                pf = {r["id"]: r["ficha_id"] for r in db().execute("SELECT id, ficha_id FROM empresas WHERE grupo_id IS NULL")}
                for d in L:
                    d["ficha"] = fichas.get(pf.get(d["grupo_id"]))
        return L

    @app.get("/api/instructor/devoluciones", endpoint="dev_lista_instr")
    @login_requerido
    def dev_lista_instr():
        _exige_instructor()
        where, args = "1=1", []
        if request.args.get("usuario_id"):
            where += " AND d.usuario_id=?"
            args.append(int(request.args["usuario_id"]))
        if request.args.get("documento_id"):
            where += " AND d.documento_id=?"
            args.append(int(request.args["documento_id"]))
        return jsonify(_lista(where, args))

    @app.get("/api/instructor/devoluciones/libros/<int:uid>", endpoint="dev_libros")
    @login_requerido
    def dev_libros(uid):
        _exige_instructor()
        orden = "COALESCE(e.ejercicio_id,0), e.id" if A1 else "e.id"
        L = rows(db().execute("SELECT e.id, (SELECT COUNT(*) FROM documentos x WHERE x.empresa_id=e.id) docs FROM empresas e "
                              "JOIN users us ON us.id=e.dueno_id WHERE e.dueno_id=? AND e.grupo_id=us.empresa_id ORDER BY " + orden, (uid,)))
        for x in L:
            x["nombre"] = _nombre_libro(x["id"])
        return jsonify(L)

    @app.post("/api/instructor/devoluciones/<int:vid>", endpoint="dev_accion_instr")
    @login_requerido
    def dev_accion_instr(vid):
        u = _exige_instructor()
        b = request.get_json(force=True) or {}
        con = db()
        d = con.execute("SELECT * FROM devoluciones WHERE id=?", (vid,)).fetchone()
        if not d:
            return err("No encontrada", 404)
        d = dict(d)
        r = con.execute("SELECT nombre, username FROM users WHERE id=?", (_instructor_id(u),)).fetchone()
        quien = (r["nombre"] or r["username"]) if r else "Instructor"
        acc = b.get("accion")
        if acc == "aceptar":
            con.execute("UPDATE devoluciones SET estado='aceptada', historial=?, actualizada=? WHERE id=?",
                        (_hist(d, quien, "aceptado", b.get("observacion") or "Quedó bien"), ahora(), vid))
        elif acc == "devolver":
            obs = (b.get("observacion") or "").strip()
            if len(obs) < 3:
                return err("Escriba qué le falta corregir")
            con.execute("UPDATE devoluciones SET estado='por_corregir', observacion=?, historial=?, actualizada=? WHERE id=?",
                        (obs, _hist(d, quien, "devuelto", obs), ahora(), vid))
        elif acc == "borrar":
            con.execute("DELETE FROM devoluciones WHERE id=?", (vid,))
        else:
            return err("Acción no válida")
        con.commit()
        return jsonify({"ok": True})

    # ------------------------------------------------------------ aprendiz
    def _mia(vid):
        u = g.u
        d = db().execute("SELECT * FROM devoluciones WHERE id=? AND usuario_id=?", (vid, u["id"])).fetchone()
        if not d:
            abort(404, "No encontrada")
        return dict(d)

    @app.get("/api/devoluciones", endpoint="dev_mias")
    @login_requerido
    def dev_mias():
        return jsonify(_lista("d.usuario_id=?" + ("" if corrigiendo() else NO_CERRADA), [g.u["id"]]))

    @app.post("/api/devoluciones/<int:vid>/listo", endpoint="dev_listo")
    @login_requerido
    def dev_listo(vid):
        d = _mia(vid)
        if d["estado"] != "por_corregir":
            return err("Esto ya no está por corregir")
        txt = ((request.get_json(force=True) or {}).get("respuesta") or "").strip()
        db().execute("UPDATE devoluciones SET estado='corregido', respuesta=?, historial=?, actualizada=? WHERE id=?",
                     (txt[:2000], _hist(d, g.u["nombre"] or g.u["username"], "corregido", txt or "Ya lo corregí"), ahora(), vid))
        db().commit()
        return jsonify({"ok": True})

    @app.post("/api/devoluciones/<int:vid>/seguir", endpoint="dev_seguir")
    @login_requerido
    def dev_seguir(vid):
        d = _mia(vid)
        if d["estado"] != "corregido":
            return err("Esto no está esperando revisión")
        db().execute("UPDATE devoluciones SET estado='por_corregir', historial=?, actualizada=? WHERE id=?",
                     (_hist(d, g.u["nombre"] or g.u["username"], "sigue", "Siguió corrigiendo"), ahora(), vid))
        db().commit()
        return jsonify({"ok": True})

    @app.post("/api/devoluciones/<int:vid>/abrir", endpoint="dev_abrir")
    @login_requerido
    def dev_abrir(vid):
        """Deja al aprendiz en el libro de lo devuelto (taller general o la práctica) y dice a dónde ir."""
        d = _mia(vid)
        if A1 and not corrigiendo() and ns["practica_oculta"](d["libro_id"]):
            abort(404, "No encontrada")
        e = db().execute("SELECT * FROM empresas WHERE id=?", (d["libro_id"],)).fetchone()
        if not e or e["dueno_id"] != g.u["id"]:
            return err("Ese libro ya no está disponible")
        e = dict(e)
        if e.get("grupo_id") != g.u.get("empresa_id"):
            return err("Eso quedó en otra empresa: pídale al instructor que lo revise")
        if A1:
            if e.get("ejercicio_id"):
                session["practica"] = e["ejercicio_id"]
            else:
                session.pop("practica", None)
        ir = "#/"
        if d["documento_id"] and db().execute("SELECT 1 FROM documentos WHERE id=? AND empresa_id=?", (d["documento_id"], e["id"])).fetchone():
            ir = f"#/doc/{d['documento_id']}"
        return jsonify({"ok": True, "ir": ir})

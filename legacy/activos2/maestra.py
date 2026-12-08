"""Empresa maestra del instructor (2026-12-07). Activos I y II.

Por cada empresa de taller el instructor tiene UNA empresa maestra aislada (su propio libro de esa práctica):
- puede entrar siempre, aunque ningún aprendiz haya empezado, y desde cualquier Grupo Colaborativo;
- lo que deja ahí de terceros, bancos, productos e inventario inicial es con lo que empiezan TODOS los aprendices
  (como siempre: base_practica);
- los movimientos que registra ahí son la solución: si la empresa de taller no tiene otra clave, su maestra queda como clave.
No toca los libros de los aprendices.
"""
import json
import os

from flask import g, jsonify, session

AQUI_M = os.path.dirname(os.path.abspath(__file__))


def instalar(ns):
    app, db = ns["app"], ns["db"]
    instructor_requerido, err = ns["instructor_requerido"], ns["err"]

    def libro_maestro(xid, uid):
        return db().execute(
            """SELECT e.id, e.grupo_id, (SELECT COUNT(*) FROM documentos d WHERE d.empresa_id=e.id) n
               FROM empresas e WHERE e.ejercicio_id=? AND e.dueno_id=? ORDER BY n DESC, e.id LIMIT 1""", (xid, uid)).fetchone()

    def grupo_para(x):
        gs = []
        try:
            gs = [int(v) for v in json.loads(x["grupos"] or "[]")]
        except Exception:  # noqa: BLE001
            gs = []
        for gid in gs:
            if db().execute("SELECT 1 FROM empresas WHERE id=? AND grupo_id IS NULL", (gid,)).fetchone():
                return gid
        eid = session.get("empresa_id")
        if eid:
            r = db().execute("SELECT COALESCE(grupo_id, id) g FROM empresas WHERE id=?", (eid,)).fetchone()
            if r:
                return r["g"]
        r = db().execute("SELECT id FROM empresas WHERE grupo_id IS NULL AND (ficha_id=? OR ? IS NULL) ORDER BY id LIMIT 1",
                         (x["ficha_id"], x["ficha_id"])).fetchone() or \
            db().execute("SELECT id FROM empresas WHERE grupo_id IS NULL ORDER BY id LIMIT 1").fetchone()
        return r["id"] if r else None

    @app.get("/api/maestras")
    @instructor_requerido
    def maestras():
        fichas = {r["id"]: r["nombre"] for r in db().execute("SELECT id, nombre FROM fichas")}
        xs = db().execute("SELECT * FROM ejercicios ORDER BY COALESCE(ficha_id,0), COALESCE(orden,0), id").fetchall()
        out = []
        for x in xs:
            lb = libro_maestro(x["id"], g.u["id"])
            prods = db().execute("SELECT COUNT(*) FROM productos WHERE empresa_id=?", (lb["id"],)).fetchone()[0] if lb else 0
            ter = db().execute("SELECT COUNT(*) FROM terceros WHERE empresa_id=? AND COALESCE(doc,'')!='222222222222'", (lb["id"],)).fetchone()[0] if lb else 0
            out.append(dict(id=x["id"], titulo=x["titulo"], ficha=fichas.get(x["ficha_id"], ""), activa=bool(x["publicado"]), hasta=x["hasta"], abierta=bool(x["practica_activa"]),
                            tiene=bool(lb), documentos=lb["n"] if lb else 0, productos=prods, terceros=ter,
                            es_clave=bool(lb) and x["clave_id"] == lb["id"],
                            otra_clave=bool(x["clave_json"]) or bool(x["clave_id"] and (not lb or x["clave_id"] != lb["id"]))))
        return jsonify({"maestras": out})

    @app.post("/api/maestras/<int:xid>/entrar")
    @instructor_requerido
    def maestra_entrar(xid):
        x = db().execute("SELECT * FROM ejercicios WHERE id=?", (xid,)).fetchone()
        if not x:
            return err("Esa empresa de taller no existe", 404)
        lb = libro_maestro(xid, g.u["id"])
        if lb:
            grupo, lid = lb["grupo_id"], lb["id"]
        else:
            grupo = grupo_para(x)
            if not grupo:
                return err("Primero cree un Grupo Colaborativo (empresa principal).")
            lid = ns["libro_de"](grupo, g.u["id"], xid=xid)
            db().execute("UPDATE empresas SET nombre=? WHERE id=?", (x["titulo"], lid))
        session.pop("practica_ver", None)
        session.pop("corrige_uid", None)
        session["empresa_id"] = grupo
        session["practica"] = xid
        # si la empresa de taller no tiene otra clave, la maestra es la solución
        if not x["clave_id"] and not x["clave_json"]:
            db().execute("UPDATE ejercicios SET clave_id=? WHERE id=?", (lid, xid))
        db().commit()
        return jsonify({"ok": True, "libro": lid})

    @app.post("/api/maestras/<int:xid>/clave")
    @instructor_requerido
    def maestra_clave(xid):
        lb = libro_maestro(xid, g.u["id"])
        if not lb:
            return err("Primero entre a la empresa maestra y registre la solución.")
        db().execute("UPDATE ejercicios SET clave_id=?, clave_json=NULL WHERE id=?", (lb["id"], xid))
        db().commit()
        return jsonify({"ok": True})

    # copias de una sola vez: lo que el instructor cargó en el libro de un aprendiz pasa a SU espacio (sin borrarlo de allá)
    try:
        ruta = os.path.join(AQUI_M, "maestra_copias.json")
        if os.path.exists(ruta):
            with app.app_context():
                hechas = []
                for c in json.load(open(ruta, encoding="utf-8")):
                    marca = f"maestra_copia_{c['xid']}_{c['desde']}"
                    if db().execute("SELECT 1 FROM settings WHERE k=?", (marca,)).fetchone():
                        continue
                    src = db().execute("SELECT * FROM empresas WHERE id=? AND ejercicio_id=?", (c["desde"], c["xid"])).fetchone()
                    ins = db().execute("SELECT id FROM users WHERE role='instructor' ORDER BY id LIMIT 1").fetchone()
                    if not src or not ins:
                        continue
                    lb = libro_maestro(c["xid"], ins["id"])
                    if lb and lb["n"]:
                        continue  # su espacio ya tiene documentos: no se toca
                    lid = lb["id"] if lb else ns["libro_de"](src["grupo_id"], ins["id"], xid=c["xid"])
                    ns["vaciar_libro"](lid)
                    ns["clonar_libro"](src["id"], lid, solo_inicio=True)
                    db().execute("INSERT OR REPLACE INTO settings(k, v) VALUES(?, ?)", (marca, "1"))
                    db().commit()
                    hechas.append(lid)
                if hechas:
                    app.logger.warning("maestra: copias hechas %s", hechas)
    except Exception:  # noqa: BLE001
        app.logger.exception("maestra: copias")

    from flask import send_file

    @app.get("/maestra/maestra.js")
    def maestra_js():
        return send_file(os.path.join(AQUI_M, "maestra.js"), mimetype="text/javascript", max_age=0)

    vista_ix = app.view_functions.get("index")
    if vista_ix:
        def index_maestra(*a, **k):
            r = vista_ix(*a, **k)
            try:
                html, st, h = r
                v = str(int(os.path.getmtime(os.path.join(AQUI_M, "maestra.js"))))
                html = html.replace("</body>", f'<script src="maestra/maestra.js?v={v}"></script>\n</body>', 1)
                return html, st, h
            except Exception:  # noqa: BLE001
                return r
        app.view_functions["index"] = index_maestra

"""v12.11 · «Mis errores»: cada aprendiz ve sus errores, una pista y corrige ahí mismo (se guarda al momento).
El instructor ve lo mismo por aprendiz y decide cuántas correcciones tiene cada uno (por grupo o por aprendiz).

Se engancha al final de app.py:  import mis_errores; mis_errores.instalar(globals())
Tablas nuevas (no toca las que ya existen):
  correccion_config(company_id, user_id, limite, ver_correcto)   company_id=0,user_id=0 → todos los grupos;
                                                                  user_id=0 → todo el grupo; NULL = hereda.
  correccion_uso(exercise_id, user_id, usadas, extra)             correcciones gastadas y extra que dio el instructor.
  resp_primera(exercise_id, user_id, k, t)                        cuándo escribió por primera vez cada cálculo.
Regla del límite: lo que el aprendiz escribe por primera vez no gasta. Cambiar un valor que ya había escrito
(pasados GRACIA_MIN minutos) solo se puede desde «Mis errores», y cada «Guardar corrección» gasta una.
"""
import json
import sqlite3
from datetime import datetime, timedelta, timezone

GRACIA_MIN = 15
LIMITE_DEFECTO = None  # v12.16 (2026-12-04): sin límite salvo que el instructor lo fije; antes 3 (pedido 2026-11-28)

ESQUEMA = """
CREATE TABLE IF NOT EXISTS correccion_config (
  company_id INTEGER NOT NULL, user_id INTEGER NOT NULL, limite INTEGER, ver_correcto INTEGER,
  actualizado TEXT, PRIMARY KEY (company_id, user_id));
CREATE TABLE IF NOT EXISTS correccion_uso (
  exercise_id INTEGER NOT NULL, user_id INTEGER NOT NULL, usadas INTEGER NOT NULL DEFAULT 0, extra INTEGER NOT NULL DEFAULT 0,
  actualizado TEXT, PRIMARY KEY (exercise_id, user_id));
CREATE TABLE IF NOT EXISTS resp_primera (
  exercise_id INTEGER NOT NULL, user_id INTEGER NOT NULL, k TEXT NOT NULL, t TEXT NOT NULL,
  PRIMARY KEY (exercise_id, user_id, k));
"""


def instalar(ns):
    app, db, jsonify, request = ns["app"], ns["db"], ns["jsonify"], ns["request"]
    login_required, instructor_required = ns["login_required"], ns["instructor_required"]
    current_user, get_exercise, log, now = ns["current_user"], ns["get_exercise"], ns["log"], ns["now"]
    can_edit, avance_ejercicio, aprendices = ns["can_edit"], ns["avance_ejercicio"], ns["aprendices"]
    corrigiendo = ns.get("corrigiendo", lambda: False)

    c = sqlite3.connect(ns["DB_PATH"])
    c.executescript(ESQUEMA)
    c.commit()
    c.close()

    # ------------------------------------------------------------ prácticas cerradas (por nombre del ejercicio, en todos los grupos)
    def cerradas(conn=None):
        conn = conn or db()
        r = conn.execute("SELECT valor FROM settings WHERE clave='practicas_cerradas'").fetchone()
        try:
            return set(json.loads(r["valor"]) if r and r["valor"] else [])
        except ValueError:
            return set()

    @app.get("/api/instructor/practicas_cerradas")
    @instructor_required
    def practicas_lista():
        conn = db()
        c = cerradas(conn)
        out = [{"titulo": r["titulo"], "grupos": r["n"], "cerrada": r["titulo"] in c}
               for r in conn.execute("SELECT titulo, COUNT(DISTINCT company_id) n FROM exercises GROUP BY titulo ORDER BY MIN(id)")]
        return jsonify(practicas=out)

    @app.put("/api/instructor/practicas_cerradas")
    @instructor_required
    def practicas_poner():
        d = request.get_json(force=True) or {}
        t = (d.get("titulo") or "").strip()
        if not t:
            return jsonify(error="Falta el nombre del ejercicio."), 400
        conn = db()
        c = cerradas(conn)
        (c.add if d.get("cerrada") else c.discard)(t)
        conn.execute("INSERT OR REPLACE INTO settings(clave, valor) VALUES('practicas_cerradas', ?)", (json.dumps(sorted(c), ensure_ascii=False),))
        conn.commit()
        return jsonify(ok=True, cerradas=sorted(c))

    _rev = app.view_functions.get("revision")
    if _rev:
        def revision_sin_cerradas(*a, **k):
            resp = _rev(*a, **k)
            try:
                c = cerradas()
                if not c:
                    return resp
                D = resp.get_json()
                for emp in D.get("empresas", []):
                    fuera = {e["id"] for e in emp.get("ejercicios", []) if e.get("titulo") in c}
                    emp["ejercicios"] = [e for e in emp.get("ejercicios", []) if e["id"] not in fuera]
                    emp["respuestas"] = [r for r in emp.get("respuestas", []) if r.get("exercise_id") not in fuera]
                D["cerradas"] = sorted(c)
                return jsonify(D)
            except Exception:
                return resp
        app.view_functions["revision"] = revision_sin_cerradas

    # ------------------------------------------------------------ configuración efectiva
    def filas_config(conn):
        return {(r["company_id"], r["user_id"]): dict(r) for r in conn.execute("SELECT * FROM correccion_config")}

    def config(conn, cid, uid, todas=None):
        todas = todas if todas is not None else filas_config(conn)
        lim, ver, origen = LIMITE_DEFECTO, 0, ("el sistema (sin límite)" if LIMITE_DEFECTO is None else f"el sistema ({LIMITE_DEFECTO} por ejercicio)")
        for clave, nom in (((0, 0), "todos los grupos"), ((cid, 0), "el grupo"), ((cid, uid), "este aprendiz")):
            f = todas.get(clave)
            if not f:
                continue
            if f["limite"] is not None:
                lim, origen = (None if f["limite"] < 0 else f["limite"]), nom
            if f["ver_correcto"] is not None:
                ver = f["ver_correcto"]
        lim, origen = None, "sin límite (2026-12-06: el aprendiz corrige las veces que necesite)"
        return {"limite": lim, "ver_correcto": bool(ver), "origen": origen,
                "propio": todas.get((cid, uid)) or {}, "grupo": todas.get((cid, 0)) or {}, "global": todas.get((0, 0)) or {}}

    def uso(conn, eid, uid):
        r = conn.execute("SELECT usadas, extra FROM correccion_uso WHERE exercise_id=? AND user_id=?", (eid, uid)).fetchone()
        return {"usadas": r["usadas"], "extra": r["extra"]} if r else {"usadas": 0, "extra": 0}

    def quedan(cfg, us):
        if cfg["limite"] is None:
            return None
        return max(0, cfg["limite"] + us["extra"] - us["usadas"])

    def primera(conn, eid, uid):
        return {r["k"]: r["t"] for r in conn.execute("SELECT k, t FROM resp_primera WHERE exercise_id=? AND user_id=?", (eid, uid))}

    def leer_resp(conn, eid, uid):
        f = conn.execute("SELECT data FROM respuestas WHERE exercise_id=? AND user_id=?", (eid, uid)).fetchone()
        try:
            return json.loads(f["data"] or "{}") if f else {}
        except ValueError:
            return {}

    def marcar_primeras(conn, eid, uid, data, antes):
        t = now()
        for k, v in data.items():
            if v not in (None, "") and antes.get(k) in (None, ""):
                conn.execute("INSERT OR IGNORE INTO resp_primera(exercise_id, user_id, k, t) VALUES(?,?,?,?)", (eid, uid, k, t))

    # ------------------------------------------------------------ datos para la página
    @app.get("/api/miserrores")
    @login_required
    def mis_errores_datos():
        u = current_user()
        conn = db()
        if u["role"] == "instructor":
            uid = int(request.args.get("uid") or 0)
            a = conn.execute("SELECT id, nombre, role, company_id FROM users WHERE id=?", (uid,)).fetchone()
            if not a or a["role"] != "aprendiz":
                return jsonify(error="Aprendiz no encontrado."), 404
            a = dict(a)
        else:
            a = {"id": u["id"], "nombre": u["nombre"], "company_id": u["company_id"]}
        cid = a["company_id"]
        if not cid:
            return jsonify(error="Todavía no perteneces a un Grupo Colaborativo."), 400
        emp = conn.execute("SELECT id, nombre, grupo FROM companies WHERE id=?", (cid,)).fetchone()
        exs = []
        cerr = cerradas(conn)
        for e in conn.execute("SELECT id, tipo, titulo, data, updated_at FROM exercises WHERE company_id=? ORDER BY id", (cid,)):
            if e["titulo"] in cerr:  # práctica cerrada: sus errores ya no salen
                continue
            try:
                data = json.loads(e["data"] or "{}")
            except ValueError:
                data = {}
            exs.append({"id": e["id"], "tipo": e["tipo"], "titulo": e["titulo"], "data": data, "curso_ref": data.get("curso_ref")})
        resp = {}
        for r in conn.execute("SELECT exercise_id, data, updated_at FROM respuestas WHERE user_id=?", (a["id"],)):
            try:
                resp[r["exercise_id"]] = {"data": json.loads(r["data"] or "{}"), "updated_at": r["updated_at"]}
            except ValueError:
                pass
        cl = {r["ref"]: {"data": json.loads(r["data"] or "{}")}
              for r in conn.execute("SELECT ref, data FROM claves WHERE company_id=?", (cid,))}
        cfg = config(conn, cid, a["id"])
        usos = {e["id"]: uso(conn, e["id"], a["id"]) for e in exs}
        out = {"empresa": dict(emp), "aprendiz": {"id": a["id"], "nombre": a["nombre"]}, "ejercicios": exs, "respuestas": resp,
               "claves": cl, "config": cfg, "uso": usos, "gracia_min": GRACIA_MIN}
        if u["role"] == "instructor":
            out["compas"] = aprendices(cid)
        return jsonify(out)

    # ------------------------------------------------------------ guardar una corrección
    @app.put("/api/miserrores/<int:eid>")
    @login_required
    def mis_errores_guardar(eid):
        u = current_user()
        e = get_exercise(eid)
        conn = db()
        d = request.get_json(force=True) or {}
        instr = u["role"] == "instructor"
        if instr:
            uid = int(d.get("uid") or 0)
            a = conn.execute("SELECT id, nombre, role, company_id FROM users WHERE id=?", (uid,)).fetchone()
            if not a or a["role"] != "aprendiz" or a["company_id"] != e["company_id"]:
                return jsonify(error="Ese aprendiz no es de este grupo."), 400
            nombre = a["nombre"]
        else:
            if not can_edit(e["company_id"]):
                return jsonify(error="No puedes trabajar en este ejercicio."), 403
            uid, nombre = u["id"], u["nombre"]
        cambios = d.get("cambios") if isinstance(d.get("cambios"), dict) else {}
        data = leer_resp(conn, eid, uid)
        antes = dict(data)
        detalle, reescritos = [], 0
        etqs = d.get("etiquetas") or {}
        for k, v in cambios.items():
            k = str(k)[:80]
            nuevo = "" if v is None else str(v).strip()[:60]
            viejo = str(data.get(k, "") or "")
            if nuevo == viejo:
                continue
            if viejo:
                reescritos += 1
            if nuevo:
                data[k] = nuevo
            else:
                data.pop(k, None)
            detalle.append(f"{str(etqs.get(k) or k)[:80]}: {viejo or '(vacío)'} → {nuevo or '(vacío)'}")
        if not detalle:
            return jsonify(ok=True, cambios=0, uso=uso(conn, eid, uid))
        cfg = config(conn, e["company_id"], uid)
        us = uso(conn, eid, uid)
        cuenta = not instr and not corrigiendo() and reescritos > 0 and cfg["limite"] is not None
        if cuenta and cfg["limite"] is not None and quedan(cfg, us) <= 0:
            tot_c = cfg['limite'] + us['extra']
            return jsonify(error=f"Ya usó {'su corrección' if tot_c == 1 else 'sus ' + str(tot_c) + ' correcciones'} de este ejercicio. "
                                 "Pídale al instructor que le dé otra oportunidad.", sin_correcciones=True, uso=us), 403
        ok, tot = int(d.get("correctas") or 0), int(d.get("total") or 0)
        conn.execute("INSERT OR REPLACE INTO respuestas(exercise_id, user_id, data, correctas, total, updated_at) VALUES(?,?,?,?,?,?)",
                     (eid, uid, json.dumps(data, ensure_ascii=False), ok, tot, now()))
        marcar_primeras(conn, eid, uid, data, antes)
        if cuenta:
            conn.execute("INSERT INTO correccion_uso(exercise_id, user_id, usadas, extra, actualizado) VALUES(?,?,1,0,?) "
                         "ON CONFLICT(exercise_id, user_id) DO UPDATE SET usadas=usadas+1, actualizado=excluded.actualizado", (eid, uid, now()))
        quien = "corrigió en «Mis errores» de " + nombre if instr else "corrigió en «Mis errores»"
        log(e["company_id"], quien, " · ".join(detalle)[:1500], eid)
        conn.commit()
        return jsonify(ok=True, cambios=len(detalle), uso=uso(conn, eid, uid), quedan=quedan(cfg, uso(conn, eid, uid)))

    # ------------------------------------------------------------ configuración del instructor
    def num_o_none(v):
        if v is None or v == "" or v == "heredar":
            return None
        if v == "sin":
            return -1  # sin límite explícito (no hereda)
        return max(0, int(v))

    @app.get("/api/instructor/correcciones")
    @instructor_required
    def correcciones_resumen():
        conn = db()
        todas = filas_config(conn)
        usos = {}
        for r in conn.execute("SELECT exercise_id, user_id, usadas, extra FROM correccion_uso"):
            x = usos.setdefault(r["user_id"], {"usadas": 0, "extra": 0})
            x["usadas"] += r["usadas"]
            x["extra"] += r["extra"]
        grupos = []
        for emp in conn.execute("SELECT id, nombre, grupo FROM companies ORDER BY nombre"):
            aps = []
            for a in aprendices(emp["id"]):
                cfg = config(conn, emp["id"], a["id"], todas)
                aps.append({"id": a["id"], "nombre": a["nombre"], "limite": cfg["limite"], "origen": cfg["origen"],
                            "ver_correcto": cfg["ver_correcto"], "propio": cfg["propio"], "uso": usos.get(a["id"], {"usadas": 0, "extra": 0})})
            g = todas.get((emp["id"], 0)) or {}
            grupos.append({"id": emp["id"], "nombre": emp["nombre"], "grupo": emp["grupo"], "config": g, "aprendices": aps})
        return jsonify(grupos=grupos, global_=todas.get((0, 0)) or {}, gracia_min=GRACIA_MIN)

    @app.put("/api/instructor/correcciones/config")
    @instructor_required
    def correcciones_config():
        d = request.get_json(force=True) or {}
        cid, uid = int(d.get("company_id") or 0), int(d.get("user_id") or 0)
        conn = db()
        f = conn.execute("SELECT limite, ver_correcto FROM correccion_config WHERE company_id=? AND user_id=?", (cid, uid)).fetchone()
        lim = f["limite"] if f else None
        ver = f["ver_correcto"] if f else None
        try:
            if "limite" in d:
                lim = num_o_none(d.get("limite"))
        except (TypeError, ValueError):
            return jsonify(error="Escriba un número entero de correcciones (0, 1, 2…), o déjelo vacío."), 400
        if "ver_correcto" in d:
            v = d.get("ver_correcto")
            ver = None if v in (None, "", "heredar") else (1 if v in (1, True, "1", "si") else 0)
        conn.execute("INSERT OR REPLACE INTO correccion_config(company_id, user_id, limite, ver_correcto, actualizado) VALUES(?,?,?,?,?)",
                     (cid, uid, lim, ver, now()))
        quien = "todos los grupos" if not cid else ("el grupo" if not uid else "un aprendiz")
        txt = "sin límite" if lim in (None, -1) else f"{lim} por ejercicio"
        log(cid or None, "cambió el límite de correcciones", f"{quien}: {txt}; ver valor correcto: {'hereda' if ver is None else ('sí' if ver else 'no')}")
        conn.commit()
        return jsonify(ok=True)

    @app.post("/api/instructor/correcciones/extra")
    @instructor_required
    def correcciones_extra():
        """Dar más oportunidades (n>0) o reiniciar (reiniciar=true) las correcciones de un aprendiz en un ejercicio (o en todos)."""
        d = request.get_json(force=True) or {}
        uid = int(d.get("user_id") or 0)
        conn = db()
        a = conn.execute("SELECT id, nombre, company_id FROM users WHERE id=? AND role='aprendiz'", (uid,)).fetchone()
        if not a:
            return jsonify(error="Aprendiz no encontrado."), 404
        eids = [int(d["exercise_id"])] if d.get("exercise_id") else \
            [r["id"] for r in conn.execute("SELECT id FROM exercises WHERE company_id=?", (a["company_id"],))]
        n = int(d.get("n") or 0)
        for eid in eids:
            if d.get("reiniciar"):
                conn.execute("INSERT OR REPLACE INTO correccion_uso(exercise_id, user_id, usadas, extra, actualizado) VALUES(?,?,0,0,?)", (eid, uid, now()))
            else:
                conn.execute("INSERT INTO correccion_uso(exercise_id, user_id, usadas, extra, actualizado) VALUES(?,?,0,?,?) "
                             "ON CONFLICT(exercise_id, user_id) DO UPDATE SET extra=extra+excluded.extra, actualizado=excluded.actualizado",
                             (eid, uid, n, now()))
        log(a["company_id"], "dio más correcciones a " + a["nombre"] if not d.get("reiniciar") else "reinició las correcciones de " + a["nombre"],
            f"+{n}" if n else "")
        conn.commit()
        return jsonify(ok=True)

    # ------------------------------------------------------------ el paso normal respeta el límite
    vista0 = app.view_functions.get("guardar_respuestas")

    def guardar_respuestas_con_limite(eid):
        u = current_user()
        if not u or u["role"] != "aprendiz" or corrigiendo():
            return vista0(eid)
        e = get_exercise(eid)
        if not can_edit(e["company_id"]):
            return jsonify(error="No puedes trabajar en este ejercicio."), 403
        conn = db()
        d = request.get_json(force=True) or {}
        data = d.get("data") if isinstance(d.get("data"), dict) else {}
        data = {str(k)[:80]: str(v)[:60] for k, v in data.items() if v not in (None, "")}
        antes = leer_resp(conn, eid, u["id"])
        cfg = config(conn, e["company_id"], u["id"])
        bloqueadas = {}
        if cfg["limite"] is not None:
            prim = primera(conn, eid, u["id"])
            corte = (datetime.now(timezone.utc) - timedelta(minutes=GRACIA_MIN)).isoformat(timespec="seconds")
            for k, viejo in antes.items():
                if viejo in (None, "") or data.get(k) == viejo:
                    continue
                t = prim.get(k)
                if t is None or t < corte:  # lo escribió hace rato: se cambia desde «Mis errores»
                    bloqueadas[k] = viejo
                    data[k] = viejo
        ok, tot = int(d.get("correctas") or 0), int(d.get("total") or 0)
        ant = conn.execute("SELECT correctas, total FROM respuestas WHERE exercise_id=? AND user_id=?", (eid, u["id"])).fetchone()
        conn.execute("INSERT OR REPLACE INTO respuestas(exercise_id, user_id, data, correctas, total, updated_at) VALUES(?,?,?,?,?,?)",
                     (eid, u["id"], json.dumps(data, ensure_ascii=False), ok, tot, now()))
        marcar_primeras(conn, eid, u["id"], data, antes)
        if tot and ok >= tot and not bloqueadas and not (ant and ant["total"] and ant["correctas"] >= ant["total"]):
            log(e["company_id"], "cuadró todos sus cálculos", e["titulo"], eid)
        conn.commit()
        out = {"ok": True, "avance": avance_ejercicio(eid, e["company_id"])}
        if bloqueadas:
            out["bloqueadas"] = bloqueadas
            out["quedan"] = quedan(cfg, uso(conn, eid, u["id"]))
        return jsonify(out)

    if vista0:
        app.view_functions["guardar_respuestas"] = guardar_respuestas_con_limite

    # v12.16: el paso dice ANTES de escribir qué casillas están con candado (solo si hay límite), para no
    # dejar escribir un valor y luego devolverlo al anterior.
    @app.get("/api/ejercicios/<int:eid>/candados")
    @login_required
    def candados_paso(eid):
        u = current_user()
        e = get_exercise(eid)
        if not u or u["role"] != "aprendiz" or corrigiendo():
            return jsonify(limite=None, keys=[])
        conn = db()
        cfg = config(conn, e["company_id"], u["id"])
        if cfg["limite"] is None:
            return jsonify(limite=None, keys=[])
        prim = primera(conn, eid, u["id"])
        corte = (datetime.now(timezone.utc) - timedelta(minutes=GRACIA_MIN)).isoformat(timespec="seconds")
        antes = leer_resp(conn, eid, u["id"])
        keys = [k for k, v in antes.items() if v not in (None, "") and (prim.get(k) is None or prim[k] < corte)]
        return jsonify(limite=cfg["limite"], quedan=quedan(cfg, uso(conn, eid, u["id"])), keys=keys, gracia_min=GRACIA_MIN)

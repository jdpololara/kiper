"""Arqueo de caja con supervisor y repositorio de actas (Activos I, v1.52; v1.61 corrección del acta y visto bueno del instructor).

Como no hay billetes ni monedas físicos, el turno POS de cada cajero tiene una «caja virtual» (cajon_turno).
- El cajero ve su caja como un cajón con los billetes y monedas sueltos (sin cantidades: tiene que contarlos) y debajo
  llena la «planilla de conteo» (cantidad por denominación). Esa planilla pasa al cierre del turno.
- El instructor designa un SUPERVISOR para arquear la caja de un cajero: un aprendiz de otra empresa, de la misma
  ficha o de otra, o un usuario nuevo creado en ese momento. Puede ser «arqueo sorpresa» (el turno sigue) o
  «arqueo de cierre» (al firmar el acta el turno queda cerrado y se hace el ajuste AC si hay diferencia).
- Durante el arqueo la caja queda suspendida (no se vende, no hay ingresos/retiros, el cajero no cierra solo).
  Cajero y supervisor cuentan en paralelo, cada uno en su planilla, a ciegas; dejan anotaciones con hora.
  Cuando los dos entregan, se comparan los conteos (el supervisor puede pedir reconteo). Luego el supervisor confronta
  su conteo con el saldo del sistema, escribe hallazgos y recomendaciones y firma. El cajero escribe sus descargos y
  firma (conforme o con salvedad). Con las dos firmas se numera el ACTA DE ARQUEO y queda en el repositorio de actas.
- Cuando el cajero cierra su turno por su cuenta (sin supervisor), también queda un acta «Cierre de turno».

Se instala al final de activos_app.py con:  import arqueos; arqueos.instalar(globals())
Tablas nuevas: pos_arqueos y pos_conteos (no cambia las demás).
"""
import hashlib
import json
import re

from flask import abort, g, jsonify, request, session

ESQUEMA = """
CREATE TABLE IF NOT EXISTS pos_arqueos (
  id INTEGER PRIMARY KEY, turno_id INTEGER NOT NULL, libro_id INTEGER NOT NULL, grupo_id INTEGER, ficha_id INTEGER,
  cajero_id INTEGER NOT NULL, supervisor_id INTEGER, asignado_por INTEGER,
  tipo TEXT DEFAULT 'sorpresa', estado TEXT DEFAULT 'asignado',
  creado TEXT, iniciado TEXT, confrontado TEXT, cerrado TEXT,
  conteo_cajero TEXT, cajero_entrego TEXT, conteo_sup TEXT, sup_entrego TEXT, rondas INTEGER DEFAULT 1,
  notas TEXT, esperado REAL, contado REAL, diferencia REAL, resumen TEXT, cajon TEXT,
  hallazgos TEXT, recomendaciones TEXT, responde TEXT, descargos TEXT, conforme INTEGER, salvedad TEXT,
  firma_sup TEXT, firma_cajero TEXT, acta_numero TEXT, acta TEXT, ajuste TEXT, instrucciones TEXT, motivo_anula TEXT);
CREATE INDEX IF NOT EXISTS ix_arq_turno ON pos_arqueos(turno_id, estado);
CREATE INDEX IF NOT EXISTS ix_arq_sup ON pos_arqueos(supervisor_id, estado);
CREATE INDEX IF NOT EXISTS ix_arq_caj ON pos_arqueos(cajero_id, estado);
CREATE TABLE IF NOT EXISTS pos_conteos (
  turno_id INTEGER NOT NULL, usuario_id INTEGER NOT NULL, conteo TEXT, actualizado TEXT, PRIMARY KEY(turno_id, usuario_id));
"""

ACTIVOS = ("en_curso", "conciliacion", "por_firmar")   # la caja está suspendida
ABIERTOS = ("asignado",) + ACTIVOS
TIPOS = {"sorpresa": "Arqueo sorpresa", "cierre": "Arqueo de cierre de turno", "autocierre": "Cierre de turno (sin supervisor)"}
ESTADOS = {"asignado": "Designado, sin empezar", "en_curso": "Conteo en curso", "conciliacion": "Confrontación con el sistema",
           "por_firmar": "Esperando la firma del cajero", "cerrado": "Acta firmada", "anulado": "Anulado"}


def instalar(ns):
    app, db, rows = ns["app"], ns["db"], ns["rows"]
    login_requerido, instructor_requerido, ahora = ns["login_requerido"], ns["instructor_requerido"], ns["ahora"]
    resumen_turno, cajon_turno, limpia_den, suma_den = ns["resumen_turno"], ns["cajon_turno"], ns["limpia_den"], ns["suma_den"]
    DEN = ns["DENOMINACIONES"]
    ajuste_arqueo, ficha_actual, eid_sesion, turno_abierto = ns["ajuste_arqueo"], ns["ficha_actual"], ns["eid_sesion"], ns["turno_abierto"]
    ficha_de_empresa, generate_password_hash, usuario = ns["ficha_de_empresa"], ns["generate_password_hash"], ns["usuario"]

    con = ns["sqlite3"].connect(ns["DB"], timeout=30)
    con.executescript(ESQUEMA)
    _cols = {r[1] for r in con.execute("PRAGMA table_info(pos_arqueos)")}
    for _c, _t in (("vobo", "TEXT"), ("vobo_por", "INTEGER"), ("vobo_obs", "TEXT"), ("ediciones", "TEXT")):
        if _c not in _cols:   # v1.61: visto bueno del instructor e historial de correcciones del acta
            con.execute(f"ALTER TABLE pos_arqueos ADD COLUMN {_c} {_t}")
    con.commit()
    con.close()

    def J(x, d=None):
        try:
            v = json.loads(x) if x else None
        except Exception:
            v = None
        return d if v is None else v

    def es_instr():
        return g.u["role"] == "instructor"

    def oculto(a):
        """v1.57: el arqueo de una práctica cerrada no le aparece al aprendiz (vuelve a aparecer cuando el instructor la abre)."""
        if es_instr() or ns["corrigiendo"]():
            return False
        return ns["practica_oculta"](a["libro_id"])

    def nombre_u(uid):
        if not uid:
            return ""
        u = db().execute("SELECT nombre, username FROM users WHERE id=?", (uid,)).fetchone()
        return (u["nombre"] or u["username"]) if u else "?"

    def info_usuario(uid):
        """Nombre, usuario, empresa y ficha de una persona (para el acta)."""
        u = db().execute("SELECT u.id, u.nombre, u.username, u.role, u.cargo, e.nombre empresa, f.nombre ficha FROM users u "
                         "LEFT JOIN empresas e ON e.id=u.empresa_id LEFT JOIN fichas f ON f.id=e.ficha_id WHERE u.id=?", (uid,)).fetchone()
        if not u:
            return {"id": uid, "nombre": "?"}
        u = dict(u)
        u["nombre"] = u["nombre"] or u["username"]
        if u["role"] == "instructor":
            u["rol"] = "Instructor"
        elif not u["empresa"]:
            u["rol"] = "Supervisor invitado" if u.get("cargo") == "supervisor" else "Sin empresa"
        else:
            u["rol"] = "Aprendiz"
        return u

    def libro_info(lid):
        e = db().execute("SELECT * FROM empresas WHERE id=?", (lid,)).fetchone()
        if not e:
            return {"empresa": "?", "nit": "", "practica": None, "grupo_id": None}
        e = dict(e)
        gp = db().execute("SELECT * FROM empresas WHERE id=?", (e.get("grupo_id") or e["id"],)).fetchone()
        gp = dict(gp) if gp else e
        prac = None
        if e.get("ejercicio_id"):
            x = db().execute("SELECT titulo FROM ejercicios WHERE id=?", (e["ejercicio_id"],)).fetchone()
            prac = x["titulo"] if x else "Práctica"
        f = db().execute("SELECT nombre FROM fichas WHERE id=?", (gp.get("ficha_id"),)).fetchone()
        return {"empresa": gp["nombre"], "nit": gp.get("nit") or "", "ciudad": gp.get("ciudad") or "", "direccion": gp.get("direccion") or "",
                "practica": prac, "grupo_id": gp["id"], "ficha": f["nombre"] if f else "", "ficha_id": gp.get("ficha_id")}

    def arqueo(aid):
        a = db().execute("SELECT * FROM pos_arqueos WHERE id=?", (aid,)).fetchone()
        if not a:
            abort(404, "Arqueo no encontrado")
        return dict(a)

    def rol_en(a):
        if g.u["id"] == a["supervisor_id"]:
            return "supervisor"
        if g.u["id"] == a["cajero_id"]:
            return "cajero"
        if es_instr():
            return "instructor"
        abort(403, "Este arqueo no es suyo")

    def turno(tid):
        t = db().execute("SELECT * FROM pos_turnos WHERE id=?", (tid,)).fetchone()
        if not t:
            abort(404, "Turno no encontrado")
        return dict(t)

    def nota(a, quien_id, rol, texto, auto=False):
        n = J(a.get("notas"), [])
        n.append({"hora": ahora(), "quien": nombre_u(quien_id), "rol": rol, "texto": texto[:600], "auto": auto})
        a["notas"] = json.dumps(n, ensure_ascii=False)
        db().execute("UPDATE pos_arqueos SET notas=? WHERE id=?", (a["notas"], a["id"]))

    def arqueo_activo_turno(tid):
        r = db().execute(f"SELECT * FROM pos_arqueos WHERE turno_id=? AND estado IN ({','.join('?' * len(ACTIVOS))}) ORDER BY id DESC LIMIT 1",
                         (tid, *ACTIVOS)).fetchone()
        return dict(r) if r else None

    def numero_acta():
        n = max([int(m.group(1)) for (x,) in db().execute("SELECT acta_numero FROM pos_arqueos WHERE acta_numero IS NOT NULL")
                 for m in [re.search(r"(\d+)$", x or "")] if m] or [0]) + 1
        return f"ARQ-{n:04d}"

    def comparar(c1, c2):
        return {k: (c1.get(k, 0), c2.get(k, 0)) for k in DEN if c1.get(k, 0) or c2.get(k, 0)}

    # ------------------------------------------------------------ la caja queda suspendida durante un arqueo
    @app.before_request
    def _caja_suspendida():
        p = request.path
        if request.method not in ("POST", "PUT", "DELETE"):
            return None
        if not (p in ("/api/documentos/POS", "/api/documentos/pos", "/api/documentos/NCV", "/api/documentos/ncv", "/api/pos/turno/cerrar")
                or p.startswith("/api/pos/turno/movimiento")):
            return None
        u = usuario()
        if not u:
            return None
        try:
            eid = eid_sesion(u)
        except Exception:
            return None
        t = turno_abierto(eid, u["id"]) if eid else None
        a = arqueo_activo_turno(t["id"]) if t else None
        if a:
            return jsonify({"error": f"Su caja está en arqueo con {nombre_u(a['supervisor_id'])}. Mientras dura el arqueo no se puede vender, "
                                     "registrar ingresos o retiros ni cerrar el turno. Termine el arqueo (Aula Contable › Arqueos de caja)."}), 400
        return None

    # ------------------------------------------------------------ acta automática cuando el cajero cierra solo su turno
    @app.after_request
    def _acta_autocierre(resp):
        try:
            if request.path == "/api/pos/turno/cerrar" and request.method == "POST" and resp.status_code == 200 and not getattr(g, "arq_cierre", False):
                tid = (resp.get_json(silent=True) or {}).get("id")
                if tid:
                    t = turno(tid)
                    li = libro_info(t["empresa_id"])
                    res = J(t.get("resumen"), {})
                    conteo = J(t.get("conteo"), {})
                    aid = db().execute("INSERT INTO pos_arqueos(turno_id,libro_id,grupo_id,ficha_id,cajero_id,supervisor_id,tipo,estado,creado,iniciado,confrontado,cerrado,"
                                       "conteo_cajero,cajero_entrego,esperado,contado,diferencia,resumen,cajon,hallazgos,firma_cajero,conforme,ajuste) "
                                       "VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                                       (tid, t["empresa_id"], li["grupo_id"], li["ficha_id"], t["usuario_id"], None, "autocierre", "cerrado", ahora(), t["abierto"],
                                        t["cerrado"], t["cerrado"], json.dumps(conteo), t["cerrado"], t["esperado"], t["real"], t["diferencia"],
                                        json.dumps(res, ensure_ascii=False), json.dumps(cajon_turno(t, res) if res else {}), t.get("obs_cierre") or "",
                                        t["cerrado"], 1, json.dumps(res.get("ajuste"), ensure_ascii=False) if res.get("ajuste") else None)).lastrowid
                    a = arqueo(aid)
                    a["acta_numero"] = numero_acta()
                    db().execute("UPDATE pos_arqueos SET acta_numero=? WHERE id=?", (a["acta_numero"], aid))
                    db().execute("UPDATE pos_arqueos SET acta=? WHERE id=?", (json.dumps(armar_acta(a), ensure_ascii=False), aid))
                    db().execute("DELETE FROM pos_conteos WHERE turno_id=?", (tid,))
                    db().commit()
        except Exception:
            app.logger.exception("acta autocierre")
        return resp

    # ------------------------------------------------------------ planilla de conteo del cajero (borrador por turno)
    @app.get("/api/pos/conteo")
    @login_requerido
    def api_pos_conteo():
        eid = eid_sesion(g.u)
        t = turno_abierto(eid, g.u["id"]) if eid else None
        if not t:
            return jsonify({"turno": None})
        r = db().execute("SELECT conteo, actualizado FROM pos_conteos WHERE turno_id=? AND usuario_id=?", (t["id"], g.u["id"])).fetchone()
        a = arqueo_activo_turno(t["id"])
        return jsonify({"turno": t["id"], "conteo": J(r["conteo"], {}) if r else {}, "actualizado": r["actualizado"] if r else None,
                        "arqueo": {"id": a["id"], "supervisor": nombre_u(a["supervisor_id"]), "estado": a["estado"]} if a else None})

    @app.put("/api/pos/conteo")
    @login_requerido
    def api_pos_conteo_guardar():
        eid = eid_sesion(g.u)
        t = turno_abierto(eid, g.u["id"]) if eid else None
        if not t:
            abort(400, "No tiene un turno abierto")
        d = request.get_json(force=True)
        c = {k: int(v) for k, v in (d.get("conteo") or {}).items() if k in DEN and str(v).strip().lstrip("-").isdigit() and int(v) >= 0}
        db().execute("INSERT INTO pos_conteos(turno_id,usuario_id,conteo,actualizado) VALUES(?,?,?,?) "
                     "ON CONFLICT(turno_id,usuario_id) DO UPDATE SET conteo=excluded.conteo, actualizado=excluded.actualizado",
                     (t["id"], g.u["id"], json.dumps(c), ahora()))
        db().commit()
        return jsonify({"ok": True})

    # ------------------------------------------------------------ avisos (para el menú y la franja de arriba)
    @app.get("/api/arqueos/avisos")
    @login_requerido
    def api_arq_avisos():
        q = ",".join("?" * len(ABIERTOS))
        sup = rows(db().execute(f"SELECT id, estado, cajero_id FROM pos_arqueos WHERE supervisor_id=? AND estado IN ({q})", (g.u["id"], *ABIERTOS)))
        caj = rows(db().execute(f"SELECT id, estado, supervisor_id FROM pos_arqueos WHERE cajero_id=? AND estado IN ({q})", (g.u["id"], *ABIERTOS)))
        sup = [a for a in sup if not oculto(arqueo(a["id"]))]
        caj = [a for a in caj if not oculto(arqueo(a["id"]))]
        out = {"supervisor": [{"id": a["id"], "estado": a["estado"], "cajero": nombre_u(a["cajero_id"])} for a in sup],
               "cajero": [{"id": a["id"], "estado": a["estado"], "supervisor": nombre_u(a["supervisor_id"])} for a in caj]}
        if es_instr():
            out["en_curso"] = db().execute(f"SELECT COUNT(*) FROM pos_arqueos WHERE estado IN ({q})", ABIERTOS).fetchone()[0]
        return jsonify(out)

    # ------------------------------------------------------------ lista de arqueos
    def fila(a):
        li = libro_info(a["libro_id"])
        return {"id": a["id"], "turno_id": a["turno_id"], "tipo": a["tipo"], "tipo_txt": TIPOS.get(a["tipo"], a["tipo"]), "estado": a["estado"],
                "estado_txt": ESTADOS.get(a["estado"], a["estado"]), "creado": a["creado"], "cerrado": a["cerrado"],
                "cajero": nombre_u(a["cajero_id"]), "cajero_id": a["cajero_id"], "supervisor": nombre_u(a["supervisor_id"]) or "—",
                "supervisor_id": a["supervisor_id"], "empresa": li["empresa"], "practica": li["practica"], "ficha": li["ficha"],
                "acta_numero": a["acta_numero"], "esperado": a["esperado"], "contado": a["contado"], "diferencia": a["diferencia"],
                "conforme": a["conforme"], "cajero_entrego": bool(a["cajero_entrego"]), "sup_entrego": bool(a["sup_entrego"]),
                "vobo": vobo_de(a), "editada": len(J(a.get("ediciones"), []))}

    def vobo_de(a):
        if not a.get("vobo"):
            return None
        return {"fecha": a["vobo"], "por": nombre_u(a.get("vobo_por")), "obs": a.get("vobo_obs") or ""}

    @app.get("/api/arqueos")
    @login_requerido
    def api_arq_lista():
        q = ",".join("?" * len(ABIERTOS))
        if es_instr():
            abiertos = rows(db().execute(f"SELECT * FROM pos_arqueos WHERE estado IN ({q}) ORDER BY id DESC", ABIERTOS))
        else:
            abiertos = rows(db().execute(f"SELECT * FROM pos_arqueos WHERE estado IN ({q}) AND (supervisor_id=? OR cajero_id=?) ORDER BY id DESC",
                                         (*ABIERTOS, g.u["id"], g.u["id"])))
        out = {"arqueos": [fila(a) for a in abiertos if not oculto(a)], "yo": g.u["id"]}
        if es_instr():
            # turnos abiertos de la ficha actual (para designar supervisor)
            L = ns["_libros_ficha"]()
            ts = []
            if L:
                qq = ",".join("?" * len(L))
                for t in db().execute(f"SELECT * FROM pos_turnos WHERE estado='abierto' AND empresa_id IN ({qq}) ORDER BY id", list(L)):
                    t = dict(t)
                    gp, prac = L[t["empresa_id"]]
                    res = resumen_turno(t)
                    act = db().execute(f"SELECT id, estado, supervisor_id FROM pos_arqueos WHERE turno_id=? AND estado IN ({q}) ORDER BY id DESC LIMIT 1",
                                       (t["id"], *ABIERTOS)).fetchone()
                    ts.append({"id": t["id"], "empresa": gp["nombre"], "practica": prac, "cajero": nombre_u(t["usuario_id"]), "cajero_id": t["usuario_id"],
                               "abierto": t["abierto"], "fecha": t["fecha"], "base": t["base"], "n_ventas": res["n_ventas"], "total_ventas": res["total_ventas"],
                               "arqueo": {"id": act["id"], "estado": act["estado"], "supervisor": nombre_u(act["supervisor_id"])} if act else None})
            ts.sort(key=lambda x: (x["empresa"].lower(), x["cajero"].lower()))
            out["turnos"] = ts
        return jsonify(out)

    @app.get("/api/arqueos/candidatos")
    @instructor_requerido
    def api_arq_candidatos():
        """Todas las personas que pueden ser supervisoras: aprendices de todas las fichas, invitados y el instructor."""
        us = rows(db().execute("SELECT u.id, u.nombre, u.username, u.role, u.cargo, e.nombre empresa, f.id ficha_id, f.nombre ficha FROM users u "
                               "LEFT JOIN empresas e ON e.id=u.empresa_id LEFT JOIN fichas f ON f.id=e.ficha_id WHERE u.activo=1 "
                               "ORDER BY u.role='instructor' DESC, f.id IS NULL, f.id, e.nombre, u.nombre"))
        for u in us:
            u["nombre"] = u["nombre"] or u["username"]
            u["grupo"] = "Instructor" if u["role"] == "instructor" else (f"{u['ficha']} · {u['empresa']}" if u["empresa"] else
                                                                        ("Supervisores invitados" if u["cargo"] == "supervisor" else "Sin empresa"))
        return jsonify(us)

    @app.post("/api/arqueos")
    @instructor_requerido
    def api_arq_crear():
        d = request.get_json(force=True)
        t = turno(int(d.get("turno_id") or 0))
        if t["estado"] != "abierto":
            abort(400, "Ese turno ya está cerrado")
        q = ",".join("?" * len(ABIERTOS))
        if db().execute(f"SELECT 1 FROM pos_arqueos WHERE turno_id=? AND estado IN ({q})", (t["id"], *ABIERTOS)).fetchone():
            abort(400, "Esa caja ya tiene un arqueo designado. Termínelo o anúlelo primero.")
        nuevo = d.get("nuevo") or None
        if nuevo:
            us = re.sub(r"\s+", "", (nuevo.get("username") or "").strip().lower())
            pw = nuevo.get("password") or ""
            nom = (nuevo.get("nombre") or "").strip()
            if len(nom) < 3:
                abort(400, "Escriba el nombre completo del supervisor")
            if len(us) < 3:
                abort(400, "El usuario debe tener 3 caracteres o más, sin espacios")
            if len(pw) < 4:
                abort(400, "La clave debe tener 4 caracteres o más")
            if db().execute("SELECT 1 FROM users WHERE username=?", (us,)).fetchone():
                abort(400, f"El usuario «{us}» ya existe. Escójalo en la lista o use otro.")
            sid = db().execute("INSERT INTO users(username,nombre,pw,role,empresa_id,cargo,creado) VALUES(?,?,?,?,?,?,?)",
                               (us, nom, generate_password_hash(pw), "aprendiz", None, "supervisor", ahora())).lastrowid
        else:
            sid = int(d.get("supervisor_id") or 0)
            if not db().execute("SELECT 1 FROM users WHERE id=? AND activo=1", (sid,)).fetchone():
                abort(400, "Escoja quién hace el arqueo")
        if sid == t["usuario_id"]:
            abort(400, "El cajero no puede arquear su propia caja. Escoja otra persona.")
        tipo = d.get("tipo") if d.get("tipo") in ("sorpresa", "cierre") else "sorpresa"
        li = libro_info(t["empresa_id"])
        aid = db().execute("INSERT INTO pos_arqueos(turno_id,libro_id,grupo_id,ficha_id,cajero_id,supervisor_id,asignado_por,tipo,estado,creado,notas,instrucciones) "
                           "VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",
                           (t["id"], t["empresa_id"], li["grupo_id"], li["ficha_id"], t["usuario_id"], sid, g.u["id"], tipo, "asignado", ahora(), "[]",
                            (d.get("instrucciones") or "").strip()[:600])).lastrowid
        a = arqueo(aid)
        nota(a, g.u["id"], "instructor", f"Designa a {nombre_u(sid)} como supervisor para el {TIPOS[tipo].lower()} de la caja de {nombre_u(t['usuario_id'])}.", True)
        db().commit()
        return jsonify({"ok": True, "id": aid, "supervisor_id": sid})

    # ------------------------------------------------------------ detalle del arqueo (lo que ve cada uno)
    def vista(a, rol):
        t = turno(a["turno_id"])
        li = libro_info(a["libro_id"])
        ver_todo = rol == "instructor" or a["estado"] in ("conciliacion", "por_firmar", "cerrado", "anulado")
        ambos = bool(a["cajero_entrego"] and a["sup_entrego"])
        cc, cs = J(a["conteo_cajero"], {}), J(a["conteo_sup"], {})
        out = fila(a)
        out.update({"rol": rol, "instrucciones": a["instrucciones"], "notas": J(a["notas"], []), "rondas": a["rondas"],
                    "iniciado": a["iniciado"], "confrontado": a["confrontado"],
                    "turno": {k: t[k] for k in ("id", "fecha", "abierto", "cerrado", "estado", "base")},
                    "cajero_info": info_usuario(a["cajero_id"]), "supervisor_info": info_usuario(a["supervisor_id"]) if a["supervisor_id"] else None,
                    "asignado_por": nombre_u(a["asignado_por"]), "libro": li,
                    "hallazgos": a["hallazgos"], "recomendaciones": a["recomendaciones"], "responde": a["responde"], "descargos": a["descargos"],
                    "salvedad": a["salvedad"], "firma_sup": a["firma_sup"], "firma_cajero": a["firma_cajero"], "motivo_anula": a["motivo_anula"]})
        # cada uno ve su propio conteo; el del otro solo cuando los dos entregaron (o el instructor)
        out["mi_conteo"] = cs if rol == "supervisor" else cc if rol == "cajero" else None
        out["conteo_cajero"] = cc if (rol in ("cajero", "instructor") or ambos or ver_todo) else None
        out["conteo_sup"] = cs if (rol in ("supervisor", "instructor") or ambos or ver_todo) else None
        out["comparacion"] = comparar(cc, cs) if (ambos or rol == "instructor") else None
        if a["estado"] in ("en_curso", "conciliacion", "por_firmar") or (a["estado"] == "asignado" and rol == "instructor"):
            if t["estado"] == "abierto":
                out["cajon"] = cajon_turno(t)
        elif a.get("cajon"):
            out["cajon"] = J(a["cajon"], {})
        if ver_todo:
            if a["estado"] in ("conciliacion", "por_firmar", "cerrado") and a.get("resumen"):
                res = J(a["resumen"], {})
            else:
                res = resumen_turno(t) if t["estado"] == "abierto" else J(t.get("resumen"), {})
            out["sistema"] = {k: res.get(k) for k in ("medios", "total_ventas", "efectivo", "redondeo", "ingresos", "retiros", "dev_efectivo",
                                                      "devoluciones", "esperado", "n_ventas", "sin_detalle")}
            out["sistema"]["base"] = t["base"]
            out["esperado"] = a["esperado"] if a["esperado"] is not None else res.get("esperado")
        if a["estado"] == "cerrado" and a.get("acta"):
            out["acta"] = J(a["acta"], {})
        return out

    @app.get("/api/arqueos/<int:aid>")
    @login_requerido
    def api_arq_ver(aid):
        a = arqueo(aid)
        if oculto(a):
            abort(404, "Arqueo no encontrado")
        return jsonify(vista(a, rol_en(a)))

    def exige_estado(a, *estados):
        if a["estado"] not in estados:
            abort(400, "El arqueo ya no está en ese paso (" + ESTADOS.get(a["estado"], a["estado"]) + "). Actualice la página.")

    @app.post("/api/arqueos/<int:aid>/iniciar")
    @login_requerido
    def api_arq_iniciar(aid):
        a = arqueo(aid)
        rol = rol_en(a)
        if rol == "cajero":
            abort(403, "El arqueo lo inicia el supervisor")
        exige_estado(a, "asignado")
        t = turno(a["turno_id"])
        if t["estado"] != "abierto":
            abort(400, "El cajero ya cerró ese turno. El instructor puede anular este arqueo.")
        db().execute("UPDATE pos_arqueos SET estado='en_curso', iniciado=? WHERE id=?", (ahora(), aid))
        nota(a, g.u["id"], rol, "Inicia el arqueo. La caja queda suspendida: no se registran ventas ni movimientos hasta firmar el acta.", True)
        db().commit()
        return jsonify({"ok": True})

    @app.put("/api/arqueos/<int:aid>/conteo")
    @login_requerido
    def api_arq_conteo(aid):
        a = arqueo(aid)
        rol = rol_en(a)
        exige_estado(a, "en_curso")
        if rol not in ("cajero", "supervisor"):
            abort(403, "Solo cuentan el cajero y el supervisor")
        if a["cajero_entrego" if rol == "cajero" else "sup_entrego"]:
            abort(400, "Usted ya entregó su conteo")
        d = request.get_json(force=True)
        c = {k: int(v) for k, v in (d.get("conteo") or {}).items() if k in DEN and str(v).strip().isdigit() and int(v) > 0}
        db().execute(f"UPDATE pos_arqueos SET {'conteo_cajero' if rol == 'cajero' else 'conteo_sup'}=? WHERE id=?", (json.dumps(c), aid))
        db().commit()
        return jsonify({"ok": True})

    @app.post("/api/arqueos/<int:aid>/entregar")
    @login_requerido
    def api_arq_entregar(aid):
        a = arqueo(aid)
        rol = rol_en(a)
        exige_estado(a, "en_curso")
        if rol not in ("cajero", "supervisor"):
            abort(403, "Solo entregan conteo el cajero y el supervisor")
        d = request.get_json(force=True) or {}
        c = {k: int(v) for k, v in (d.get("conteo") or {}).items() if k in DEN and str(v).strip().isdigit() and int(v) > 0}
        col, ent = ("conteo_cajero", "cajero_entrego") if rol == "cajero" else ("conteo_sup", "sup_entrego")
        if a[ent]:
            abort(400, "Usted ya entregó su conteo")
        db().execute(f"UPDATE pos_arqueos SET {col}=?, {ent}=? WHERE id=?", (json.dumps(c), ahora(), aid))
        nota(a, g.u["id"], rol, f"Entrega su conteo{' (ronda ' + str(a['rondas']) + ')' if a['rondas'] > 1 else ''}: $ {suma_den(c):,.0f}.".replace(",", "."), True)
        db().commit()
        return jsonify({"ok": True})

    @app.post("/api/arqueos/<int:aid>/nota")
    @login_requerido
    def api_arq_nota(aid):
        a = arqueo(aid)
        rol = rol_en(a)
        if a["estado"] in ("cerrado", "anulado"):
            abort(400, "El acta ya está cerrada")
        texto = (request.get_json(force=True).get("texto") or "").strip()
        if not texto:
            abort(400, "Escriba la anotación")
        nota(a, g.u["id"], rol, texto)
        db().commit()
        return jsonify({"ok": True})

    @app.post("/api/arqueos/<int:aid>/reconteo")
    @login_requerido
    def api_arq_reconteo(aid):
        a = arqueo(aid)
        rol = rol_en(a)
        if rol == "cajero":
            abort(403, "El reconteo lo pide el supervisor")
        exige_estado(a, "en_curso", "conciliacion")
        motivo = (request.get_json(force=True).get("motivo") or "").strip()
        db().execute("UPDATE pos_arqueos SET estado='en_curso', cajero_entrego=NULL, sup_entrego=NULL, rondas=rondas+1, esperado=NULL, contado=NULL, "
                     "diferencia=NULL, resumen=NULL, confrontado=NULL WHERE id=?", (aid,))
        nota(a, g.u["id"], rol, f"Pide reconteo (ronda {a['rondas'] + 1}){': ' + motivo if motivo else ''}. Los dos vuelven a contar.", True)
        db().commit()
        return jsonify({"ok": True})

    @app.post("/api/arqueos/<int:aid>/confrontar")
    @login_requerido
    def api_arq_confrontar(aid):
        a = arqueo(aid)
        rol = rol_en(a)
        if rol == "cajero":
            abort(403, "La confrontación la hace el supervisor")
        exige_estado(a, "en_curso")
        if not a["sup_entrego"]:
            abort(400, "Primero entregue su conteo")
        d = request.get_json(force=True) or {}
        if not a["cajero_entrego"] and not d.get("sin_cajero"):
            abort(400, "El cajero todavía no entrega su conteo")
        t = turno(a["turno_id"])
        if t["estado"] != "abierto":
            abort(400, "El turno ya está cerrado")
        res = resumen_turno(t)
        contado = suma_den(J(a["conteo_sup"], {}))
        dif = contado - res["esperado"]
        db().execute("UPDATE pos_arqueos SET estado='conciliacion', confrontado=?, esperado=?, contado=?, diferencia=?, resumen=?, cajon=? WHERE id=?",
                     (ahora(), res["esperado"], contado, dif, json.dumps(res, ensure_ascii=False), json.dumps(cajon_turno(t, res)), aid))
        txt = "cuadra" if abs(dif) < 1 else (f"sobrante de $ {abs(dif):,.0f}" if dif > 0 else f"faltante de $ {abs(dif):,.0f}").replace(",", ".")
        nota(a, g.u["id"], rol, ("Confronta el conteo con el sistema" + (" sin el conteo del cajero" if not a["cajero_entrego"] else "") + f": la caja {txt}."), True)
        db().commit()
        return jsonify({"ok": True, "esperado": res["esperado"], "contado": contado, "diferencia": dif})

    @app.post("/api/arqueos/<int:aid>/firmar_supervisor")
    @login_requerido
    def api_arq_firma_sup(aid):
        a = arqueo(aid)
        rol = rol_en(a)
        if rol == "cajero":
            abort(403, "Esta firma es del supervisor")
        exige_estado(a, "conciliacion")
        d = request.get_json(force=True)
        hall = (d.get("hallazgos") or "").strip()
        if len(hall) < 10:
            abort(400, "Escriba los hallazgos del arqueo (qué encontró y cómo estaba la caja)")
        responde = d.get("responde") if d.get("responde") in ("cajero", "empresa") else "cajero"
        db().execute("UPDATE pos_arqueos SET estado='por_firmar', hallazgos=?, recomendaciones=?, responde=?, firma_sup=? WHERE id=?",
                     (hall[:2000], (d.get("recomendaciones") or "").strip()[:2000], responde, ahora(), aid))
        nota(a, g.u["id"], rol, "Firma el acta como supervisor y la pasa al cajero para sus descargos y firma.", True)
        db().commit()
        return jsonify({"ok": True})

    @app.post("/api/arqueos/<int:aid>/devolver")
    @login_requerido
    def api_arq_devolver_sup(aid):
        """El supervisor retira su firma para corregir el acta (antes de que firme el cajero)."""
        a = arqueo(aid)
        rol = rol_en(a)
        if rol == "cajero":
            abort(403, "Solo el supervisor")
        exige_estado(a, "por_firmar")
        db().execute("UPDATE pos_arqueos SET estado='conciliacion', firma_sup=NULL WHERE id=?", (aid,))
        nota(a, g.u["id"], rol, "Retira su firma para corregir el acta.", True)
        db().commit()
        return jsonify({"ok": True})

    def armar_acta(a):
        """Foto completa del acta al momento de cerrarla (no cambia aunque después cambie algo en el sistema)."""
        t = turno(a["turno_id"])
        res = J(a.get("resumen"), {})
        cc, cs = J(a.get("conteo_cajero"), {}), J(a.get("conteo_sup"), {})
        caj = J(a.get("cajon"), {})
        base = {"numero": a["acta_numero"], "tipo": a["tipo"], "tipo_txt": TIPOS.get(a["tipo"], a["tipo"]), "libro": libro_info(a["libro_id"]),
                "cajero": info_usuario(a["cajero_id"]), "supervisor": info_usuario(a["supervisor_id"]) if a["supervisor_id"] else None,
                "designado_por": nombre_u(a["asignado_por"]), "instrucciones": a.get("instrucciones"),
                "turno": {k: t[k] for k in ("id", "fecha", "abierto", "base")}, "iniciado": a["iniciado"], "confrontado": a["confrontado"],
                "cerrado": a["cerrado"], "rondas": a.get("rondas") or 1,
                "conteo_cajero": cc, "conteo_sup": cs, "cajon": caj,
                "sistema": {k: res.get(k) for k in ("medios", "total_ventas", "efectivo", "redondeo", "ingresos", "retiros", "dev_efectivo",
                                                    "devoluciones", "esperado", "n_ventas", "sin_detalle", "base_billetes")},
                "esperado": a["esperado"], "contado": a["contado"], "diferencia": a["diferencia"],
                "notas": J(a.get("notas"), []), "hallazgos": a.get("hallazgos"), "recomendaciones": a.get("recomendaciones"),
                "responde": a.get("responde"), "descargos": a.get("descargos"), "conforme": a.get("conforme"), "salvedad": a.get("salvedad"),
                "firma_sup": a.get("firma_sup"), "firma_cajero": a.get("firma_cajero"), "ajuste": J(a.get("ajuste"), None)}
        base["sistema"]["base"] = t["base"]
        base["verificacion"] = hashlib.sha1(json.dumps([a["id"], a["acta_numero"], a["contado"], a["esperado"], cc, cs, a["cerrado"]],
                                                       sort_keys=True).encode()).hexdigest()[:12].upper()
        return base

    @app.post("/api/arqueos/<int:aid>/firmar_cajero")
    @login_requerido
    def api_arq_firma_cajero(aid):
        a = arqueo(aid)
        rol = rol_en(a)
        if rol == "supervisor":
            abort(403, "Esta firma es del cajero")
        exige_estado(a, "por_firmar")
        d = request.get_json(force=True)
        sin_firma = rol == "instructor"
        conforme = 1 if d.get("conforme", True) else 0
        salvedad = (d.get("salvedad") or "").strip()[:1500]
        if not conforme and len(salvedad) < 5 and not sin_firma:
            abort(400, "Si firma con salvedad, escriba en qué no está de acuerdo")
        a["descargos"] = (d.get("descargos") or "").strip()[:2000]
        a["conforme"], a["salvedad"] = (None if sin_firma else conforme), salvedad
        a["firma_cajero"] = None if sin_firma else ahora()
        a["cerrado"] = ahora()
        t = turno(a["turno_id"])
        res = J(a["resumen"], {})
        if a["tipo"] == "cierre" and t["estado"] == "abierto":
            # el turno se cierra con el conteo del supervisor; si hay diferencia se hace el ajuste AC (como en el cierre normal)
            res = resumen_turno(t)
            dif = (a["contado"] or 0) - res["esperado"]
            a["esperado"], a["diferencia"] = res["esperado"], dif
            if abs(dif) >= 1:
                res["ajuste"] = ajuste_arqueo(t["empresa_id"], t, dif, a["responde"])
                a["ajuste"] = json.dumps(res["ajuste"], ensure_ascii=False)
            obs = f"Cerrado por arqueo con supervisor ({nombre_u(a['supervisor_id'])})."
            db().execute("UPDATE pos_turnos SET estado='cerrado', cerrado=?, esperado=?, real=?, diferencia=?, conteo=?, obs_cierre=?, resumen=?, cerrado_por=? WHERE id=?",
                         (ahora(), res["esperado"], a["contado"], dif, a["conteo_sup"] or "{}", obs, json.dumps(res, ensure_ascii=False), g.u["id"], t["id"]))
            a["resumen"] = json.dumps(res, ensure_ascii=False)
            db().execute("DELETE FROM pos_conteos WHERE turno_id=?", (t["id"],))
        a["estado"] = "cerrado"
        a["acta_numero"] = numero_acta()
        if sin_firma:
            nota(a, g.u["id"], "instructor", "Cierra el acta sin la firma del cajero." + (" Motivo: " + salvedad if salvedad else ""), True)
        else:
            nota(a, g.u["id"], "cajero", "Firma el acta " + ("de conformidad." if conforme else "con salvedad."), True)
        db().execute("UPDATE pos_arqueos SET estado='cerrado', descargos=?, conforme=?, salvedad=?, firma_cajero=?, cerrado=?, acta_numero=?, esperado=?, "
                     "diferencia=?, resumen=?, ajuste=? WHERE id=?",
                     (a["descargos"], a["conforme"], a["salvedad"], a["firma_cajero"], a["cerrado"], a["acta_numero"], a["esperado"], a["diferencia"],
                      a["resumen"], a.get("ajuste"), aid))
        a = arqueo(aid)
        db().execute("UPDATE pos_arqueos SET acta=? WHERE id=?", (json.dumps(armar_acta(a), ensure_ascii=False), aid))
        db().commit()
        return jsonify({"ok": True, "acta": a["acta_numero"]})

    @app.post("/api/arqueos/<int:aid>/anular")
    @instructor_requerido
    def api_arq_anular(aid):
        a = arqueo(aid)
        exige_estado(a, *ABIERTOS)
        motivo = (request.get_json(force=True).get("motivo") or "").strip()[:500]
        db().execute("UPDATE pos_arqueos SET estado='anulado', motivo_anula=?, cerrado=? WHERE id=?", (motivo, ahora(), aid))
        nota(a, g.u["id"], "instructor", "Anula el arqueo" + (": " + motivo if motivo else "") + ". La caja vuelve a operar.", True)
        db().commit()
        return jsonify({"ok": True})

    # ------------------------------------------------------------ repositorio de actas
    @app.get("/api/actas")
    @login_requerido
    def api_actas():
        if es_instr():
            f = request.args.get("ficha")
            if f == "todas":
                L = rows(db().execute("SELECT * FROM pos_arqueos WHERE estado='cerrado' ORDER BY cerrado DESC, id DESC"))
            else:
                fid = int(f) if f and f.isdigit() else ficha_actual()
                L = rows(db().execute("SELECT * FROM pos_arqueos WHERE estado='cerrado' AND ficha_id=? ORDER BY cerrado DESC, id DESC", (fid,)))
        else:
            L = rows(db().execute("SELECT * FROM pos_arqueos WHERE estado='cerrado' AND (cajero_id=? OR supervisor_id=?) ORDER BY cerrado DESC, id DESC",
                                  (g.u["id"], g.u["id"])))
        anul = []
        if es_instr():
            anul = [fila(a) for a in rows(db().execute("SELECT * FROM pos_arqueos WHERE estado='anulado' ORDER BY id DESC LIMIT 50"))]
        return jsonify({"actas": [fila(a) for a in L if not oculto(a)], "anulados": anul, "ficha": ficha_actual() if es_instr() else None})

    @app.get("/api/actas/<int:aid>")
    @login_requerido
    def api_acta_ver(aid):
        a = arqueo(aid)
        rol_en(a)
        if oculto(a):
            abort(404, "Arqueo no encontrado")
        if a["estado"] != "cerrado":
            abort(400, "Esa acta todavía no está firmada")
        acta = J(a["acta"], None) or armar_acta(a)
        acta["id"] = a["id"]
        acta["vobo"] = vobo_de(a)
        acta["ediciones"] = J(a.get("ediciones"), [])
        acta["estado"] = a["estado"]
        if es_instr():
            t = db().execute("SELECT estado FROM pos_turnos WHERE id=?", (a["turno_id"],)).fetchone()
            acta["turno_estado"] = t["estado"] if t else None
        return jsonify(acta)

    @app.delete("/api/actas/<int:aid>")
    @instructor_requerido
    def api_acta_borrar(aid):
        a = arqueo(aid)
        if a["estado"] not in ("cerrado", "anulado"):
            abort(400, "Primero anule el arqueo")
        db().execute("DELETE FROM pos_arqueos WHERE id=?", (aid,))
        db().commit()
        return jsonify({"ok": True})

    # ------------------------------------------------------------ v1.61: el instructor corrige el acta y le da el visto bueno
    pesos = ns["pesos"]

    def _ajuste_id(t):
        try:
            return ((json.loads(t.get("resumen") or "{}") or {}).get("ajuste") or {}).get("id")
        except Exception:
            return None

    def _sincronizar_turno(a, contado, conteo, responde, obs):
        """Arqueo de cierre o cierre normal: el turno (cerrado) queda con el conteo corregido y se rehace el ajuste AC."""
        t = turno(a["turno_id"])
        if t["estado"] != "cerrado":
            return None
        con = db()
        viejo = _ajuste_id(t)
        if viejo and con.execute("SELECT 1 FROM documentos WHERE id=? AND empresa_id=?", (viejo, t["empresa_id"])).fetchone():
            con.execute("DELETE FROM asientos WHERE documento_id=?", (viejo,))
            con.execute("DELETE FROM documentos WHERE id=?", (viejo,))
        res = resumen_turno(t)
        dif = contado - res["esperado"]
        if abs(dif) >= 1:
            res["ajuste"] = ajuste_arqueo(t["empresa_id"], t, dif, responde)
            con.execute("UPDATE documentos SET usuario_id=? WHERE id=?", (t["usuario_id"], res["ajuste"]["id"]))
        con.execute("UPDATE pos_turnos SET esperado=?, real=?, diferencia=?, conteo=?, obs_cierre=?, resumen=? WHERE id=?",
                    (res["esperado"], contado, dif, json.dumps(conteo or {}), t["obs_cierre"] if obs is None else obs,
                     json.dumps(res, ensure_ascii=False), t["id"]))
        return res

    @app.put("/api/actas/<int:aid>")
    @instructor_requerido
    def api_acta_editar(aid):
        """Corrige el acta: conteos, total contado (si no hay detalle), saldo del sistema (arqueo sorpresa), textos y firma del cajero."""
        a = arqueo(aid)
        if a["estado"] not in ("conciliacion", "por_firmar", "cerrado"):
            abort(400, "Solo se corrige un arqueo que ya pasó la confrontación (o un acta firmada)")
        d = request.get_json(force=True) or {}
        motivo = (d.get("motivo") or "").strip()
        if len(motivo) < 4:
            abort(400, "Escriba qué corrigió y por qué (queda en el acta)")
        auto = a["tipo"] == "autocierre"
        antes = {"contado": a["contado"], "esperado": a["esperado"], "diferencia": a["diferencia"]}
        cambios = []
        # conteos
        if "conteo_cajero" in d:
            c = limpia_den(d.get("conteo_cajero")) or {}
            if c != J(a["conteo_cajero"], {}):
                a["conteo_cajero"] = json.dumps(c)
                cambios.append("conteo del cajero")
        if "conteo_sup" in d and not auto:
            c = limpia_den(d.get("conteo_sup")) or {}
            if c != J(a["conteo_sup"], {}):
                a["conteo_sup"] = json.dumps(c)
                cambios.append("conteo del supervisor")
        oficial = J(a["conteo_cajero"] if auto else a["conteo_sup"], {})
        if oficial:
            contado = suma_den(oficial)
        elif str(d.get("contado", "")).strip() != "":
            contado = pesos(d.get("contado"))
        else:
            contado = a["contado"] or 0
        if contado != (a["contado"] or 0):
            cambios.append("efectivo contado")
        # saldo del sistema: en un arqueo sorpresa es el del momento del arqueo (se puede corregir a mano);
        # en los de cierre es el del turno cerrado y se recalcula con lo que hoy tiene el turno
        esperado = a["esperado"] or 0
        if a["tipo"] == "sorpresa" and str(d.get("esperado", "")).strip() != "":
            nuevo = pesos(d.get("esperado"))
            if nuevo != esperado:
                esperado = nuevo
                cambios.append("saldo según el sistema")
        textos = [("hallazgos", "hallazgos" if not auto else "observaciones", 2000), ("recomendaciones", "recomendaciones", 2000),
                  ("descargos", "descargos del cajero", 2000), ("salvedad", "salvedad", 1500)]
        for k, nom, mx in textos:
            if k in d:
                v = (d.get(k) or "").strip()[:mx]
                if v != (a.get(k) or ""):
                    a[k] = v
                    cambios.append(nom)
        if d.get("responde") in ("cajero", "empresa") and d.get("responde") != (a.get("responde") or "cajero"):
            a["responde"] = d["responde"]
            cambios.append("quién responde por el faltante")
        if "conforme" in d and a["estado"] == "cerrado" and a.get("firma_cajero") and not auto:
            v = 1 if d.get("conforme") else 0
            if v != a.get("conforme"):
                a["conforme"] = v
                cambios.append("firma del cajero (conforme / con salvedad)")
        dif = contado - esperado
        a["contado"], a["esperado"], a["diferencia"] = contado, esperado, dif
        # cierre del turno y ajuste AC
        res_nuevo = None
        if a["estado"] == "cerrado" and a["tipo"] in ("cierre", "autocierre") and d.get("sincronizar", True):
            res_nuevo = _sincronizar_turno(a, contado, oficial, a.get("responde"), a["hallazgos"] if auto and "hallazgos" in d else None)
            if res_nuevo is not None:
                if res_nuevo["esperado"] != antes["esperado"]:
                    cambios.append("saldo según el sistema (recalculado con el turno)")
                a["esperado"], a["diferencia"] = res_nuevo["esperado"], contado - res_nuevo["esperado"]
                a["resumen"] = json.dumps(res_nuevo, ensure_ascii=False)
                a["ajuste"] = json.dumps(res_nuevo["ajuste"], ensure_ascii=False) if res_nuevo.get("ajuste") else None
        if not cambios:
            abort(400, "No cambió nada")
        ed = J(a.get("ediciones"), [])
        ed.append({"hora": ahora(), "quien": nombre_u(g.u["id"]), "motivo": motivo[:600], "cambios": cambios,
                   "antes": antes, "despues": {"contado": a["contado"], "esperado": a["esperado"], "diferencia": a["diferencia"]}})
        a["ediciones"] = json.dumps(ed, ensure_ascii=False)
        db().execute("UPDATE pos_arqueos SET conteo_cajero=?, conteo_sup=?, contado=?, esperado=?, diferencia=?, hallazgos=?, recomendaciones=?, "
                     "descargos=?, salvedad=?, responde=?, conforme=?, resumen=?, ajuste=?, ediciones=? WHERE id=?",
                     (a["conteo_cajero"], a["conteo_sup"], a["contado"], a["esperado"], a["diferencia"], a.get("hallazgos"), a.get("recomendaciones"),
                      a.get("descargos"), a.get("salvedad"), a.get("responde"), a.get("conforme"), a.get("resumen"), a.get("ajuste"), a["ediciones"], aid))
        nota(a, g.u["id"], "instructor", "Corrige el acta (" + ", ".join(cambios) + "): " + motivo[:400], True)
        if a["estado"] == "cerrado":
            a = arqueo(aid)
            db().execute("UPDATE pos_arqueos SET acta=? WHERE id=?", (json.dumps(armar_acta(a), ensure_ascii=False), aid))
        db().commit()
        a = arqueo(aid)
        return jsonify({"ok": True, "cambios": cambios, "contado": a["contado"], "esperado": a["esperado"], "diferencia": a["diferencia"],
                        "ajuste": J(a.get("ajuste"), None)})

    def _dar_vobo(aid, obs):
        a = arqueo(aid)
        if a["estado"] != "cerrado":
            abort(400, "El visto bueno se da a un acta ya firmada")
        db().execute("UPDATE pos_arqueos SET vobo=?, vobo_por=?, vobo_obs=? WHERE id=?", (ahora(), g.u["id"], (obs or "").strip()[:600], aid))

    @app.post("/api/actas/<int:aid>/vobo")
    @instructor_requerido
    def api_acta_vobo(aid):
        _dar_vobo(aid, (request.get_json(force=True) or {}).get("obs"))
        db().commit()
        return jsonify({"ok": True})

    @app.delete("/api/actas/<int:aid>/vobo")
    @instructor_requerido
    def api_acta_vobo_quitar(aid):
        arqueo(aid)
        db().execute("UPDATE pos_arqueos SET vobo=NULL, vobo_por=NULL, vobo_obs=NULL WHERE id=?", (aid,))
        db().commit()
        return jsonify({"ok": True})

    @app.post("/api/actas/vobo")
    @instructor_requerido
    def api_actas_vobo_varias():
        d = request.get_json(force=True) or {}
        n = 0
        for x in d.get("ids") or []:
            a = db().execute("SELECT estado, vobo FROM pos_arqueos WHERE id=?", (int(x),)).fetchone()
            if a and a["estado"] == "cerrado" and not a["vobo"]:
                _dar_vobo(int(x), d.get("obs"))
                n += 1
        db().commit()
        return jsonify({"ok": True, "n": n})

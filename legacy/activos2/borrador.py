"""Borrador, revisión antes de enviar y código de corrección (compartido por Activos I y Activos II, 2026-11-26).

- Lo que registra el aprendiz (ventas, compras, recibos, pagos, comprobantes, activos, depreciaciones…) queda en
  BORRADOR: ya está guardado y se ve en sus libros, pero él lo puede editar, rehacer o eliminar todas las veces que
  quiera, sin gastar sus ediciones. En «📝 Mis borradores» el sistema revisa sus borradores (asientos que no cuadran,
  caja o bancos en negativo, fechas futuras, documentos repetidos, inventario negativo…) y él oprime «Enviar».
- Ya enviado, el documento queda como antes: el aprendiz solo tiene sus 2 ediciones (edicion_aprendiz.py).
- El instructor puede dar un CÓDIGO de corrección (para un documento o para todo el libro). El aprendiz lo escribe y
  lo enviado vuelve a borrador, para corregir todo y volver a enviar. El instructor también puede reabrir sin código.
- El instructor sigue pudiendo editar, anular y eliminar todo, siempre.
- Las ventas POS (y el ajuste de arqueo AC) no quedan en borrador: la caja se corrige como en la vida real,
  con devolución, o la corrige el instructor.

Se instala al final de cada app, DESPUÉS de edicion_aprendiz:  import borrador; borrador.instalar(globals())
Tablas nuevas: borradores, codigos_correccion. No cambia las demás.
"""
import json
import random
import re
from datetime import datetime, timedelta

from flask import abort, g, jsonify, request, session

ESQUEMA = """
CREATE TABLE IF NOT EXISTS borradores (
  documento_id INTEGER PRIMARY KEY, usuario_id INTEGER NOT NULL, libro_id INTEGER NOT NULL,
  estado TEXT NOT NULL DEFAULT 'borrador', creado TEXT, enviado TEXT, veces INTEGER DEFAULT 0, reabierto TEXT);
CREATE INDEX IF NOT EXISTS ix_borr_usuario ON borradores(usuario_id, libro_id, estado);
CREATE TABLE IF NOT EXISTS codigos_correccion (
  id INTEGER PRIMARY KEY, codigo TEXT NOT NULL, usuario_id INTEGER NOT NULL, libro_id INTEGER, documento_id INTEGER,
  nota TEXT, instructor_id INTEGER, creado TEXT, vence TEXT, usado TEXT, docs INTEGER);
CREATE INDEX IF NOT EXISTS ix_codcorr ON codigos_correccion(codigo);
"""

NO_BORRADOR = {"POS", "AC"}          # la caja no se deja en borrador
RUTAS_DOC = re.compile(r"^/api/documentos/(\d+)(/rehacer|/anular)?/?$")
LETRAS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"


def instalar(ns):
    app, db, rows = ns["app"], ns["db"], ns["rows"]
    login_requerido, instructor_requerido = ns["login_requerido"], ns["instructor_requerido"]
    corrigiendo, ahora = ns["corrigiendo"], ns["ahora"]
    NOMBRE_DOC = ns.get("NOMBRE_DOC", {})

    con = ns["sqlite3"].connect(ns["DB"], timeout=30)
    con.executescript(ESQUEMA)
    if not con.execute("SELECT 1 FROM settings WHERE k='borrador_aprendiz'").fetchone():
        con.execute("INSERT INTO settings(k, v) VALUES('borrador_aprendiz', '1')")
    con.commit()
    con.close()

    def err(msg, code=400):
        return jsonify({"error": msg}), code

    def activo():
        r = db().execute("SELECT v FROM settings WHERE k='borrador_aprendiz'").fetchone()
        return (r["v"] if r else "1") == "1"

    def _usuario():
        uid = session.get("uid")
        if not uid:
            return None
        r = db().execute("SELECT * FROM users WHERE id=? AND activo=1", (uid,)).fetchone()
        return dict(r) if r else None

    def es_aprendiz(u):
        return bool(u) and u["role"] != "instructor" and not corrigiendo()

    def es_instructor(u):
        return bool(u) and (u["role"] == "instructor" or corrigiendo())

    def estado_doc(did):
        r = db().execute("SELECT * FROM borradores WHERE documento_id=?", (did,)).fetchone()
        return dict(r) if r else None

    def en_borrador(did, uid=None):
        r = estado_doc(did)
        return bool(r) and r["estado"] == "borrador" and (uid is None or r["usuario_id"] == uid)

    def dueno_libro(lid):
        r = db().execute("SELECT dueno_id FROM empresas WHERE id=?", (lid,)).fetchone()
        return r["dueno_id"] if r else None

    # ------------------------------------------------------------ lo nuevo del aprendiz queda en borrador
    @app.after_request
    def _borr_nuevos(resp):
        try:
            docs = getattr(g, "docs_nuevos", None)
            u = getattr(g, "u", None)
            if not docs or not u or resp.status_code >= 400 or not es_aprendiz(u) or not activo():
                return resp
            con = db()
            n = 0
            for did in docs:
                d = con.execute("SELECT id, tipo, empresa_id, referencia FROM documentos WHERE id=?", (did,)).fetchone()
                if not d or d["tipo"] in NO_BORRADOR:
                    continue
                con.execute("INSERT OR IGNORE INTO borradores(documento_id, usuario_id, libro_id, estado, creado) VALUES(?,?,?,?,?)",
                            (did, u["id"], d["empresa_id"], "borrador", ahora()))
                n += 1
            if n:
                con.commit()
                if resp.is_json:
                    data = resp.get_json(silent=True)
                    if isinstance(data, dict):
                        data["borrador"] = True
                        resp.set_data(json.dumps(data, ensure_ascii=False))
        except Exception:
            app.logger.exception("borrador nuevos")
        return resp

    # ------------------------------------------------------------ permiso: el aprendiz corrige libremente SUS borradores
    # Se usa el mismo permiso de una petición de devoluciones.py (g.dev_permiso), así la edición no cuenta en las 2.
    @app.before_request
    def _borr_permiso():
        if request.method not in ("PUT", "DELETE", "POST"):
            return
        m = RUTAS_DOC.match(request.path)
        if not m:
            return
        sufijo = m.group(2)
        if (request.method == "POST" and not sufijo) or (request.method != "POST" and sufijo):
            return
        u = _usuario()
        if not es_aprendiz(u):
            return
        did = int(m.group(1))
        if en_borrador(did, u["id"]):
            g.borr_permiso = did
            if sufijo != "/anular":
                g.dev_permiso = did

    pc0 = ns["puede_corregir"]

    def puede_corregir():
        return bool(g.get("borr_permiso")) or pc0()

    ns["puede_corregir"] = puede_corregir

    mc0 = ns["_marca_correccion"]

    def _marca_correccion(accion):
        if g.get("borr_permiso"):
            return ""          # en borrador no se deja marca: todavía es su trabajo en curso
        return mc0(accion)

    ns["_marca_correccion"] = _marca_correccion

    @app.after_request
    def _borr_eliminado(resp):
        did = g.get("borr_permiso")
        if did and request.method == "DELETE" and resp.status_code < 400:
            try:
                db().execute("DELETE FROM borradores WHERE documento_id=?", (did,))
                db().commit()
            except Exception:
                app.logger.exception("borrador eliminado")
        return resp

    # el devoluciones.py anota en su historial lo que cambió el aprendiz: en un borrador no hay devolución, no pasa nada.

    # ------------------------------------------------------------ revisión antes de enviar
    def revisar(lid, uid, solo_ids=None):
        """Problemas de los borradores del aprendiz en ese libro (usa el mismo análisis que ve el instructor)."""
        ids = [r["documento_id"] for r in db().execute(
            "SELECT b.documento_id FROM borradores b JOIN documentos d ON d.id=b.documento_id WHERE b.usuario_id=? AND b.libro_id=? AND b.estado='borrador'",
            (uid, lid))]
        if solo_ids:
            ids = [i for i in ids if i in solo_ids]
        A = None
        try:
            A = ns["corr_analizar"](lid)
        except Exception:
            app.logger.exception("borrador analizar")
        docs = []
        generales = []
        if A:
            por_id = {d["id"]: d for d in A["documentos"]}
            for did in ids:
                d = por_id.get(did)
                if not d:
                    continue
                docs.append({"id": d["id"], "tipo": d["tipo"], "nombre_tipo": d["nombre_tipo"], "numero": d["numero"], "fecha": d["fecha"],
                             "tercero": d["tercero"], "total": d["total"], "estado": d["estado"], "pendiente": d["pendiente"],
                             "problemas": d["problemas"], "asiento": [{"cuenta": l["cuenta"], "cuenta_nombre": l.get("cuenta_nombre"), "debito": l["debito"], "credito": l["credito"]} for l in d["asiento"]]})
            for p in A["problemas"]:
                if p.get("seccion") in ("dinero", "inventario", "contrarios", "turnos"):
                    generales.append({"nivel": p["nivel"], "texto": p["texto"], "doc": p.get("doc")})
        else:
            for did in ids:
                d = db().execute("SELECT id, tipo, numero, fecha, total, estado FROM documentos WHERE id=?", (did,)).fetchone()
                if d:
                    docs.append(dict(d, nombre_tipo=NOMBRE_DOC.get(d["tipo"], d["tipo"]), problemas=[], asiento=[], pendiente=False, tercero=None))
        # orden: los que tienen errores primero
        docs.sort(key=lambda d: (0 if any(p["nivel"] == "mal" for p in d["problemas"]) else 1 if d["problemas"] else 2, d["fecha"], d["id"]))
        return docs, generales

    def libro_aprendiz():
        u = _usuario()
        if not u:
            abort(401, "Inicie sesión")
        g.u = u
        e = ns["empresa_actual"]()
        return u, e

    @app.get("/api/borradores", endpoint="borr_lista")
    @login_requerido
    def borr_lista():
        u, e = libro_aprendiz()
        docs, generales = revisar(e["id"], u["id"])
        env = db().execute("SELECT COUNT(*) FROM borradores WHERE usuario_id=? AND libro_id=? AND estado='enviado'", (u["id"], e["id"])).fetchone()[0]
        return jsonify({"activo": activo(), "documentos": docs, "generales": generales, "enviados": env,
                        "mal": sum(1 for d in docs if any(p["nivel"] == "mal" for p in d["problemas"])) + sum(1 for p in generales if p["nivel"] == "mal")})

    @app.post("/api/borradores/enviar", endpoint="borr_enviar")
    @login_requerido
    def borr_enviar():
        u, e = libro_aprendiz()
        if not es_aprendiz(u):
            return err("Solo el aprendiz envía sus borradores")
        d = request.get_json(force=True) or {}
        ids = [int(x) for x in (d.get("ids") or []) if str(x).isdigit()]
        q = "SELECT documento_id FROM borradores WHERE usuario_id=? AND libro_id=? AND estado='borrador'"
        todos = [r[0] for r in db().execute(q, (u["id"], e["id"]))]
        sel = todos if d.get("todos") else [i for i in ids if i in todos]
        if not sel:
            return err("No hay borradores para enviar")
        db().execute(f"UPDATE borradores SET estado='enviado', enviado=?, veces=COALESCE(veces,0)+1 WHERE documento_id IN ({','.join('?' * len(sel))})",
                     (ahora(), *sel))
        db().commit()
        return jsonify({"ok": True, "enviados": len(sel), "quedan": len(todos) - len(sel)})

    @app.get("/api/borradores/doc/<int:did>", endpoint="borr_doc")
    @login_requerido
    def borr_doc(did):
        u = g.u
        e = ns["empresa_actual"]()
        d = db().execute("SELECT id, tipo, numero, estado, usuario_id, empresa_id FROM documentos WHERE id=? AND empresa_id=?", (did, e["id"])).fetchone()
        if not d:
            abort(404)
        b = estado_doc(did)
        out = {"activo": activo(), "estado": (b or {}).get("estado") or ("" if d["tipo"] in NO_BORRADOR else "enviado"),
               "enviado": (b or {}).get("enviado"), "aprendiz": es_aprendiz(u), "instructor": es_instructor(u),
               "propio": (b or {}).get("usuario_id") == u["id"] or dueno_libro(e["id"]) == u["id"], "tipo": d["tipo"], "sin_borrador": d["tipo"] in NO_BORRADOR}
        if not b:
            out["estado"] = "" if d["tipo"] in NO_BORRADOR else "sin_registro"
        if out["estado"] == "borrador" and es_aprendiz(u):
            docs, generales = revisar(e["id"], u["id"], {did})
            out["problemas"] = docs[0]["problemas"] if docs else []
        if d["tipo"] == "AF":
            try:
                a = db().execute("SELECT id FROM activos WHERE documento_id=?", (did,)).fetchone()
                out["activo_id"] = a["id"] if a else None
            except Exception:
                pass
        dueno = dueno_libro(e["id"])
        if es_instructor(u) and dueno:
            r = db().execute("SELECT id, nombre, username, role FROM users WHERE id=?", (dueno,)).fetchone()
            if r and r["role"] != "instructor":
                out["dueno"] = {"id": r["id"], "nombre": r["nombre"] or r["username"], "libro": e["id"]}
        return jsonify(out)

    # ------------------------------------------------------------ código de corrección
    def _vigente(c):
        return not c["usado"] and (not c["vence"] or c["vence"] >= ahora())

    def reabrir(uid, lid, did, motivo):
        """Pone otra vez en borrador lo que el aprendiz ya había enviado (un documento o todo el libro)."""
        con = db()
        if did:
            docs = con.execute("SELECT id, tipo, empresa_id FROM documentos WHERE id=?", (did,)).fetchall()
        else:
            docs = con.execute("SELECT id, tipo, empresa_id FROM documentos WHERE empresa_id=? AND usuario_id=?", (lid, uid)).fetchall()
        n = 0
        for d in docs:
            if d["tipo"] in NO_BORRADOR:
                continue
            ref = con.execute("SELECT referencia FROM documentos WHERE id=?", (d["id"],)).fetchone()["referencia"] or ""
            if not did and ref in ("SALDO INICIAL", "INV. INICIAL"):
                continue  # los saldos iniciales del libro no se reabren solos
            con.execute("INSERT INTO borradores(documento_id, usuario_id, libro_id, estado, creado, reabierto) VALUES(?,?,?,?,?,?) "
                        "ON CONFLICT(documento_id) DO UPDATE SET estado='borrador', reabierto=?, usuario_id=?",
                        (d["id"], uid, d["empresa_id"], "borrador", ahora(), motivo, motivo, uid))
            n += 1
        return n

    def _codigo_nuevo():
        con = db()
        for _ in range(50):
            c = "".join(random.choice(LETRAS) for _ in range(6))
            if not con.execute("SELECT 1 FROM codigos_correccion WHERE codigo=? AND usado IS NULL", (c,)).fetchone():
                return c
        return "".join(random.choice(LETRAS) for _ in range(8))

    def _instr():
        u = _usuario()
        if not es_instructor(u):
            abort(403, "Solo el instructor")
        g.u = u
        return u

    def _libros_aprendiz(uid):
        r = db().execute("SELECT id, nombre, username, empresa_id FROM users WHERE id=? AND role!='instructor'", (uid,)).fetchone()
        if not r:
            abort(404, "Aprendiz no encontrado")
        cols = {x[1] for x in db().execute("PRAGMA table_info(empresas)")}
        q = "SELECT e.id, e.nombre" + (", e.ejercicio_id" if "ejercicio_id" in cols else ", NULL AS ejercicio_id") + " FROM empresas e WHERE e.dueno_id=? ORDER BY e.id"
        out = []
        for e in db().execute(q, (uid,)):
            nombre = "Taller general"
            if e["ejercicio_id"]:
                x = db().execute("SELECT titulo FROM ejercicios WHERE id=?", (e["ejercicio_id"],)).fetchone()
                nombre = f"Práctica «{x['titulo'] if x else e['ejercicio_id']}»"
            n = db().execute("SELECT COUNT(*) FROM documentos WHERE empresa_id=?", (e["id"],)).fetchone()[0]
            b = db().execute("SELECT COUNT(*) FROM borradores WHERE libro_id=? AND estado='borrador'", (e["id"],)).fetchone()[0]
            out.append({"id": e["id"], "nombre": nombre, "docs": n, "borradores": b})
        return dict(r), out

    @app.get("/api/instructor/borradores/<int:uid>", endpoint="borr_instr_info")
    def borr_instr_info(uid):
        _instr()
        a, libros = _libros_aprendiz(uid)
        cods = rows(db().execute("SELECT * FROM codigos_correccion WHERE usuario_id=? ORDER BY id DESC LIMIT 20", (uid,)))
        for c in cods:
            c["vigente"] = _vigente(c)
            if c["documento_id"]:
                d = db().execute("SELECT numero FROM documentos WHERE id=?", (c["documento_id"],)).fetchone()
                c["doc_numero"] = d["numero"] if d else "(eliminado)"
        bor = {str(r[0]): r[1] for r in db().execute("SELECT documento_id, estado FROM borradores WHERE usuario_id=?", (uid,))}
        return jsonify({"aprendiz": {"id": a["id"], "nombre": a["nombre"] or a["username"]}, "libros": libros, "codigos": cods, "estados": bor})

    @app.post("/api/instructor/codigos_correccion", endpoint="borr_codigo_crear")
    def borr_codigo_crear():
        u = _instr()
        d = request.get_json(force=True) or {}
        uid = int(d.get("usuario_id") or 0)
        did = int(d.get("documento_id") or 0) or None
        lid = int(d.get("libro_id") or 0) or None
        if did:
            r = db().execute("SELECT empresa_id FROM documentos WHERE id=?", (did,)).fetchone()
            if not r:
                abort(404, "Documento no encontrado")
            lid = r["empresa_id"]
            uid = uid or dueno_libro(lid)
        if not uid:
            return err("Falta el aprendiz")
        a, libros = _libros_aprendiz(uid)
        if lid and lid not in [x["id"] for x in libros]:
            return err("Ese libro no es de este aprendiz")
        if not lid:
            lid = libros[0]["id"] if libros else None
        if not lid:
            return err("Este aprendiz todavía no tiene libros")
        dias = max(1, min(30, int(d.get("dias") or 3)))
        vence = (datetime.strptime(ahora()[:19], "%Y-%m-%d %H:%M:%S") + timedelta(days=dias)).strftime("%Y-%m-%d %H:%M:%S")
        codigo = _codigo_nuevo()
        db().execute("INSERT INTO codigos_correccion(codigo, usuario_id, libro_id, documento_id, nota, instructor_id, creado, vence) VALUES(?,?,?,?,?,?,?,?)",
                     (codigo, uid, lid, did, (d.get("nota") or "").strip()[:500], session.get("corrige_uid") or u["id"], ahora(), vence))
        reab = 0
        if d.get("ya"):   # reabrir de una vez, sin que el aprendiz escriba el código
            reab = reabrir(uid, lid, did, f"Reabierto por el instructor el {ahora()}")
            db().execute("UPDATE codigos_correccion SET usado=?, docs=? WHERE codigo=? AND usuario_id=?", (ahora() + " (reabierto por el instructor)", reab, codigo, uid))
        db().commit()
        return jsonify({"ok": True, "codigo": codigo, "vence": vence, "aprendiz": a["nombre"] or a["username"], "reabiertos": reab})

    @app.delete("/api/instructor/codigos_correccion/<int:cid>", endpoint="borr_codigo_borrar")
    def borr_codigo_borrar(cid):
        _instr()
        db().execute("DELETE FROM codigos_correccion WHERE id=? AND usado IS NULL", (cid,))
        db().commit()
        return jsonify({"ok": True})

    @app.post("/api/borradores/codigo", endpoint="borr_usar_codigo")
    @login_requerido
    def borr_usar_codigo():
        u = g.u
        if not es_aprendiz(u):
            return err("El código lo escribe el aprendiz en su cuenta")
        cod = re.sub(r"[^A-Z0-9]", "", (request.get_json(force=True) or {}).get("codigo", "").upper())
        c = db().execute("SELECT * FROM codigos_correccion WHERE codigo=? AND usuario_id=? ORDER BY id DESC LIMIT 1", (cod, u["id"])).fetchone()
        if not c:
            return err("Ese código no es válido para usted. Revise que esté bien escrito o pídale otro al instructor.")
        if c["usado"]:
            return err("Ese código ya se usó. Pídale otro al instructor.")
        if c["vence"] and c["vence"] < ahora():
            return err("Ese código ya venció. Pídale otro al instructor.")
        n = reabrir(u["id"], c["libro_id"], c["documento_id"], f"Código {cod} del {ahora()}")
        db().execute("UPDATE codigos_correccion SET usado=?, docs=? WHERE id=?", (ahora(), n, c["id"]))
        db().commit()
        try:
            lib = db().execute("SELECT ejercicio_id FROM empresas WHERE id=?", (c["libro_id"],)).fetchone() if c["libro_id"] else None
        except Exception:
            lib = None
        msg = (f"Listo: {n} documento(s) volvieron a borrador. Corrija lo que necesite y vuelva a enviarlos."
               if n else "El código es válido, pero no había documentos para reabrir.")
        otro = False
        try:
            e = ns["empresa_actual"]()
            otro = bool(c["libro_id"]) and e["id"] != c["libro_id"]
        except Exception:
            pass
        if otro:
            msg += " Ojo: esos documentos están en otro libro" + (" (una práctica)" if lib and lib["ejercicio_id"] else "") + "; entre a ese libro para verlos."
        return jsonify({"ok": True, "reabiertos": n, "mensaje": msg, "documento_id": c["documento_id"]})

    # ------------------------------------------------------------ ajuste del instructor: encender o apagar el borrador
    @app.get("/api/instructor/borrador_aprendiz", endpoint="borr_modo_ver")
    @instructor_requerido
    def borr_modo_ver():
        return jsonify({"activo": activo()})

    @app.put("/api/instructor/borrador_aprendiz", endpoint="borr_modo")
    @instructor_requerido
    def borr_modo():
        v = "1" if (request.get_json(force=True) or {}).get("activo") else "0"
        db().execute("INSERT INTO settings(k, v) VALUES('borrador_aprendiz', ?) ON CONFLICT(k) DO UPDATE SET v=?", (v, v))
        db().commit()
        return jsonify({"activo": v == "1"})

    # ------------------------------------------------------------ estado (contador del menú) y errores del instructor (qué es borrador)
    def _envolver(nombre, fn):
        v0 = app.view_functions.get(nombre)
        if v0:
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
                    out["borrador_activo"] = activo()
                    if es_aprendiz(u):
                        out["borradores"] = db().execute("SELECT COUNT(*) FROM borradores b JOIN documentos d ON d.id=b.documento_id WHERE b.usuario_id=? AND b.estado='borrador'",
                                                         (u["id"],)).fetchone()[0]
                    return jsonify(out)
            except Exception:
                app.logger.exception("borrador estado")
            return resp
        return v

    _envolver("api_estado", _con_estado)

    def _con_errores(v0):
        def v(*a, **k):
            resp = v0(*a, **k)
            try:
                if getattr(resp, "status_code", 200) != 200 or not resp.is_json:
                    return resp
                out = resp.get_json()
                if isinstance(out, dict) and out.get("libro"):
                    out["borradores"] = [r[0] for r in db().execute("SELECT documento_id FROM borradores WHERE libro_id=? AND estado='borrador'", (out["libro"],))]
                    out["enviados"] = {str(r[0]): r[1] for r in db().execute("SELECT documento_id, enviado FROM borradores WHERE libro_id=? AND estado='enviado'", (out["libro"],))}
                    return jsonify(out)
            except Exception:
                app.logger.exception("borrador errores")
            return resp
        return v

    _envolver("corr_errores", _con_errores)

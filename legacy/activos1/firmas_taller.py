"""Firmas contables → empresas de taller → trabajo propio de cada aprendiz (Etapa 3, 2026-12-01, SOLO en la copia de prueba).

Cómo se arma sobre lo que ya existe (no cambia tablas viejas):
- FIRMA            = la empresa que crea el instructor dentro de la ficha (empresas.grupo_id IS NULL). Los aprendices
                     de la firma son los usuarios con users.empresa_id = esa empresa.
- EMPRESA DE TALLER = un ejercicio de esa firma (ejercicios.grupos = [firma]). Cada taller nuevo es una empresa nueva.
- TRABAJO PROPIO   = el libro de práctica de cada aprendiz en ese ejercicio (libro_de(firma, uid, xid=taller)).
                     Nadie escribe en el libro de otro.

Tablas nuevas (solo se agregan): firmas_taller (instrucciones), firmas_asig (a quién se le asignó), firmas_docs
(documentos del taller), firmas_clave_vista (clave leída de un Excel esperando que el instructor la confirme) y
firmas_entregas (en curso → enviada → devuelta / aprobada, con historial).

Se instala al final de la app:  import firmas_taller; firmas_taller.instalar(globals())
"""
import json
import os
import re
import secrets

from flask import abort, g, jsonify, request, send_file, session

ESQUEMA = """
CREATE TABLE IF NOT EXISTS firmas_taller (xid INTEGER PRIMARY KEY, descripcion TEXT, creado TEXT, por INTEGER);
CREATE TABLE IF NOT EXISTS firmas_asig (xid INTEGER NOT NULL, uid INTEGER NOT NULL, creado TEXT, PRIMARY KEY (xid, uid));
CREATE TABLE IF NOT EXISTS firmas_docs (id INTEGER PRIMARY KEY, xid INTEGER NOT NULL, nombre TEXT, archivo TEXT, tam INTEGER, subido TEXT);
CREATE TABLE IF NOT EXISTS firmas_clave_vista (xid INTEGER PRIMARY KEY, datos TEXT, fuente TEXT, creado TEXT);
CREATE TABLE IF NOT EXISTS firmas_entregas (
  xid INTEGER NOT NULL, uid INTEGER NOT NULL, estado TEXT NOT NULL, enviado TEXT, revisado TEXT, observacion TEXT,
  correctas INTEGER, total INTEGER, historial TEXT, PRIMARY KEY (xid, uid));
"""

MAX_DOC = 15 * 1024 * 1024
# lo que el aprendiz sí puede hacer aunque su taller ya esté enviado (salir, cambiar su clave, enviar, etc.)
LIBRES = ("/api/login", "/api/logout", "/api/practica/salir", "/api/practica/entrar", "/api/firmas/", "/api/clave", "/api/mi_clave", "/api/perfil",
          "/api/aula/", "/api/miserrores")


def instalar(ns):
    app, db, rows = ns["app"], ns["db"], ns["rows"]
    login_requerido, instructor_requerido = ns["login_requerido"], ns["instructor_requerido"]
    ahora, corrigiendo = ns["ahora"], ns["corrigiendo"]
    gph = ns["generate_password_hash"]
    CARPETA = os.path.join(ns["DATA"], "firmas_docs")
    os.makedirs(CARPETA, exist_ok=True)

    con = ns["sqlite3"].connect(ns["DB"], timeout=30)
    con.executescript(ESQUEMA)
    con.commit()
    con.close()

    def err(msg, code=400):
        return jsonify({"error": msg}), code

    def comparar(ej, lid, con_clave=False):
        return ns["comparar"](ej, lid, con_clave)  # la versión más nueva (la app la redefine varias veces)

    # ------------------------------------------------------------------ ayudas
    def firma(gid_):
        f = db().execute("SELECT * FROM empresas WHERE id=? AND grupo_id IS NULL", (gid_,)).fetchone()
        if not f:
            abort(404, "Esa firma no existe")
        return dict(f)

    def taller(xid):
        x = db().execute("SELECT * FROM ejercicios WHERE id=?", (xid,)).fetchone()
        if not x:
            abort(404, "Esa empresa de taller no existe")
        x = dict(x)
        gs = json.loads(x["grupos"] or "[]")
        x["firma_id"] = gs[0] if len(gs) == 1 else None
        d = db().execute("SELECT descripcion FROM firmas_taller WHERE xid=?", (xid,)).fetchone()
        x["descripcion"] = d["descripcion"] if d else ""
        return x

    def firma_para(x, uid):
        """Firma del trabajo: la del taller si es de una sola firma; si no (ejercicios de antes, para todas), la del aprendiz."""
        if x.get("firma_id"):
            return x["firma_id"]
        r = db().execute("SELECT empresa_id FROM users WHERE id=?", (uid,)).fetchone()
        return r["empresa_id"] if r else None

    def visible_para(x, uid, gid_):
        return bool(gid_) and any(e["id"] == x["id"] for e in ns["ejercicios_de"](gid_, True)) and le_toca(x, uid)

    def asignados(xid):
        return [r[0] for r in db().execute("SELECT uid FROM firmas_asig WHERE xid=?", (xid,))]

    def le_toca(x, uid):
        """Asignación por firma: si en la firma del aprendiz no se escogió a nadie, la práctica es para todos los de esa firma."""
        a = asignados(x["id"] if isinstance(x, dict) else x)
        if not a:
            return True
        r = db().execute("SELECT empresa_id FROM users WHERE id=?", (uid,)).fetchone()
        gid_ = r["empresa_id"] if r else None
        de_su_firma = [u for u in a if db().execute("SELECT 1 FROM users WHERE id=? AND empresa_id=?", (u, gid_)).fetchone()]
        return not de_su_firma or uid in de_su_firma

    def aprendices(gid_):
        return rows(db().execute("SELECT id, nombre, username, ultimo FROM users WHERE empresa_id=? AND role='aprendiz' AND activo=1 "
                                 "ORDER BY nombre, username", (gid_,)))

    def nombre(u):
        return (u.get("nombre") or u.get("username") or "?").strip()

    def entrega(xid, uid):
        r = db().execute("SELECT * FROM firmas_entregas WHERE xid=? AND uid=?", (xid, uid)).fetchone()
        if not r:
            return None
        r = dict(r)
        r["historial"] = json.loads(r["historial"] or "[]")
        return r

    def estado_de(x, uid):
        e = entrega(x["id"], uid)
        if e:
            return e["estado"], e
        f = firma_para(x, uid)
        lid = ns["libro_de"](f, uid, crear=False, xid=x["id"]) if f else None
        return ("en_curso" if lid else "sin_empezar"), None

    def guardar_entrega(xid, uid, estado, obs=None, quien=None, extra=None):
        e = entrega(xid, uid) or {"historial": []}
        h = e["historial"] + [{"fecha": ahora(), "que": estado, "obs": obs or "", "por": quien}]
        campos = {"estado": estado, "historial": json.dumps(h, ensure_ascii=False)}
        if estado == "enviada":
            campos["enviado"] = ahora()
        else:
            campos["revisado"] = ahora()
            campos["observacion"] = obs or ""
        campos.update(extra or {})
        db().execute("INSERT INTO firmas_entregas(xid, uid, estado) VALUES(?,?,?) ON CONFLICT(xid, uid) DO NOTHING", (xid, uid, estado))
        db().execute("UPDATE firmas_entregas SET " + ", ".join(k + "=?" for k in campos) + " WHERE xid=? AND uid=?", (*campos.values(), xid, uid))

    def tiene_clave(x):
        return bool(x.get("clave_id") or x.get("clave_json"))

    def docs(xid):
        return rows(db().execute("SELECT id, nombre, tam, subido FROM firmas_docs WHERE xid=? ORDER BY id", (xid,)))

    # ------------------------------------------------------------------ 1) firmas
    @app.get("/api/firmas")
    @instructor_requerido
    def firmas_lista():
        f = ns["ficha_actual"]()
        out = []
        for e in rows(db().execute("SELECT id, nombre, codigo FROM empresas WHERE grupo_id IS NULL AND ficha_id=? ORDER BY id", (f,))):
            ts = ns["ejercicios_de"](e["id"], False)
            e["aprendices"] = len(aprendices(e["id"]))
            e["talleres"] = len(ts)
            e["abiertas"] = sum(1 for x in ts if x["publicado"] and x.get("practica_activa"))
            out.append(e)
        return jsonify({"firmas": out, "ficha": f})

    @app.post("/api/firmas")
    @instructor_requerido
    def firmas_crear():
        r = ns["api_crear_empresa"]()  # la misma creación de siempre (plan de cuentas, código para unirse, ficha actual)
        session.pop("empresa_id", None)
        return r

    @app.get("/api/firmas/<int:gid_>")
    @instructor_requerido
    def firma_ver(gid_):
        f = firma(gid_)
        aps = aprendices(gid_)
        ts = []
        ids = [a["id"] for a in aps]
        for x in ns["ejercicios_de"](gid_, False):
            x = taller(x["id"])
            mios = [a for a in ids if le_toca(x, a)]
            cuenta = {"devuelta": 0, "aprobada": 0}
            if ids:
                for r in db().execute("SELECT estado, COUNT(*) n FROM firmas_entregas WHERE xid=? AND uid IN (%s) GROUP BY estado" % ",".join("?" * len(ids)), (x["id"], *ids)):
                    cuenta[r["estado"]] = r["n"]
            empezaron = sum(1 for a in mios if ns["libro_de"](gid_, a, crear=False, xid=x["id"]))
            ts.append({"id": x["id"], "titulo": x["titulo"], "hasta": x["hasta"], "abierto": bool(x["publicado"] and x.get("practica_activa")),
                       "publicado": bool(x["publicado"]), "compartida": not x["firma_id"], "asignados": len(mios), "todos": len(mios) == len(ids),
                       "empezaron": empezaron, "clave": tiene_clave(x), "docs": len(docs(x["id"])), **cuenta})
        otras = rows(db().execute("SELECT id, nombre FROM empresas WHERE grupo_id IS NULL AND ficha_id=? AND id<>? ORDER BY id", (f["ficha_id"], gid_)))
        return jsonify({"firma": {k: f[k] for k in ("id", "nombre", "codigo")}, "aprendices": aps, "talleres": ts, "otras": otras})

    @app.put("/api/firmas/<int:gid_>")
    @instructor_requerido
    def firma_renombrar(gid_):
        firma(gid_)
        n = (request.get_json(force=True).get("nombre") or "").strip()
        if not n:
            return err("Escriba el nombre de la firma")
        db().execute("UPDATE empresas SET nombre=? WHERE id=?", (n, gid_))
        db().commit()
        return jsonify({"ok": True})

    @app.post("/api/firmas/<int:gid_>/aprendices")
    @instructor_requerido
    def firma_agregar_aprendiz(gid_):
        firma(gid_)
        d = request.get_json(force=True)
        us = re.sub(r"\s+", "", (d.get("username") or "").strip().lower())
        nom = (d.get("nombre") or "").strip()
        if len(us) < 3:
            return err("El usuario debe tener 3 letras o más, sin espacios")
        if not nom:
            return err("Escriba el nombre del aprendiz")
        temporal = "aula" + str(1000 + secrets.randbelow(9000))
        try:
            uid = db().execute("INSERT INTO users(username,nombre,pw,role,empresa_id,cargo,creado) VALUES(?,?,?,?,?,?,?)",
                               (us, nom, gph(temporal), "aprendiz", gid_, "auxiliar", ahora())).lastrowid
        except ns["sqlite3"].IntegrityError:
            return err(f"El usuario «{us}» ya existe. Escoja otro.")
        try:
            db().execute("UPDATE users SET clave_temporal=1 WHERE id=?", (uid,))
        except Exception:  # noqa: BLE001  (si la columna no existe, la clave queda como normal)
            pass
        db().commit()
        return jsonify({"ok": True, "id": uid, "temporal": temporal})

    @app.put("/api/firmas/aprendiz/<int:uid>")
    @instructor_requerido
    def firma_editar_aprendiz(uid):
        """Restablecer la clave (queda temporal) o pasar al aprendiz a otra firma de la ficha."""
        if not db().execute("SELECT 1 FROM users WHERE id=? AND role='aprendiz'", (uid,)).fetchone():
            abort(404)
        d = request.get_json(force=True)
        if d.get("password"):
            if len(d["password"]) < 4:
                return err("La clave debe tener 4 caracteres o más")
            db().execute("UPDATE users SET pw=? WHERE id=?", (gph(d["password"]), uid))
            try:
                db().execute("UPDATE users SET clave_temporal=1 WHERE id=?", (uid,))
            except Exception:  # noqa: BLE001
                pass
        if d.get("firma"):
            firma(int(d["firma"]))
            db().execute("UPDATE users SET empresa_id=? WHERE id=?", (int(d["firma"]), uid))
        db().commit()
        return jsonify({"ok": True})

    # ------------------------------------------------------------------ 2) empresas de taller
    @app.post("/api/firmas/<int:gid_>/talleres")
    @instructor_requerido
    def taller_crear(gid_):
        f = firma(gid_)
        d = request.get_json(force=True)
        titulo = (d.get("titulo") or "").strip()
        if not titulo:
            return err("Escriba el nombre de la empresa de taller (por ejemplo: Papelería El Lápiz · diciembre)")
        hasta = ns["fecha_ok"](d.get("hasta") or ns["hoy"]())
        xid = db().execute("INSERT INTO ejercicios(titulo,hasta,clave_id,grupos,publicado,orden,creado,ficha_id,practica_activa) VALUES(?,?,?,?,?,?,?,?,0)",
                           (titulo, hasta, None, json.dumps([gid_]), 1, 0, ahora(), f["ficha_id"] or ns["ficha_actual"]())).lastrowid
        db().execute("INSERT INTO firmas_taller(xid, descripcion, creado, por) VALUES(?,?,?,?)", (xid, (d.get("descripcion") or "").strip(), ahora(), g.u["id"]))
        db().commit()
        return jsonify({"ok": True, "id": xid})

    @app.get("/api/firmas/taller/<int:xid>")
    @instructor_requerido
    def taller_ver(xid):
        x = taller(xid)
        fid = x["firma_id"] or request.args.get("firma", type=int)
        if not fid:
            return err("Abra esta práctica desde una firma.")
        f = firma(fid)
        aps = []
        for a in aprendices(fid):
            est, e = estado_de(x, a["id"])
            aps.append({"id": a["id"], "nombre": nombre(a), "asignado": le_toca(x, a["id"]), "estado": est})
        asg = [a for a in aps if not a["asignado"]]
        clave = None
        if x.get("clave_json"):
            c = json.loads(x["clave_json"])
            clave = {"tipo": "excel", "fuente": c.get("fuente"), "cuentas": len(c.get("puntos") or {}), "fecha": c.get("fecha")}
        elif x.get("clave_id"):
            clave = {"tipo": "libro", "cuentas": len((ns["_clave_puntos"](x) or {}))}
        base = ns["base_practica"](xid)
        vista = db().execute("SELECT fuente FROM firmas_clave_vista WHERE xid=?", (xid,)).fetchone()
        return jsonify({"taller": {k: x[k] for k in ("id", "titulo", "hasta", "descripcion")}, "abierto": bool(x["publicado"] and x.get("practica_activa")),
                        "firma": {"id": f["id"], "nombre": f["nombre"]}, "todos": not asg, "aprendices": aps, "docs": docs(xid), "compartida": not x["firma_id"],
                        "publicado": bool(x["publicado"]),
                        "clave": clave, "clave_pendiente": vista["fuente"] if vista else None, "datos_iniciales": bool(base)})

    @app.put("/api/firmas/taller/<int:xid>")
    @instructor_requerido
    def taller_editar(xid):
        x = taller(xid)
        d = request.get_json(force=True)
        if "titulo" in d:
            t = (d.get("titulo") or "").strip()
            if not t:
                return err("Escriba el nombre")
            db().execute("UPDATE ejercicios SET titulo=? WHERE id=?", (t, xid))
        if "hasta" in d:
            db().execute("UPDATE ejercicios SET hasta=? WHERE id=?", (ns["fecha_ok"](d["hasta"]), xid))
        if "descripcion" in d:
            db().execute("INSERT INTO firmas_taller(xid, descripcion, creado, por) VALUES(?,?,?,?) ON CONFLICT(xid) DO UPDATE SET descripcion=excluded.descripcion",
                         (xid, (d.get("descripcion") or "").strip(), ahora(), g.u["id"]))
        if "abierto" in d:
            db().execute("UPDATE ejercicios SET publicado=1, practica_activa=? WHERE id=?", (1 if d["abierto"] else 0, xid))
        if "asignados" in d:  # lista vacía = todos los aprendices de la firma (cada firma por aparte)
            fid = x["firma_id"] or int(d.get("firma") or 0)
            ids = {a["id"] for a in aprendices(fid)} if fid else set()
            if ids:
                db().execute("DELETE FROM firmas_asig WHERE xid=? AND uid IN (%s)" % ",".join("?" * len(ids)), (xid, *ids))
            sel = [int(u) for u in d.get("asignados") or [] if int(u) in ids]
            if sel and len(sel) < len(ids):
                db().executemany("INSERT INTO firmas_asig(xid, uid, creado) VALUES(?,?,?)", [(xid, u, ahora()) for u in sel])
        db().commit()
        return jsonify({"ok": True})

    @app.delete("/api/firmas/taller/<int:xid>")
    @instructor_requerido
    def taller_borrar(xid):
        """Solo si ningún aprendiz ha empezado: así nunca se pierde trabajo de un aprendiz."""
        if not taller(xid)["firma_id"]:
            return err("Esta práctica es de varias firmas; adminístrela desde «Ejercicios y prácticas».")
        n = db().execute("SELECT COUNT(*) FROM empresas e JOIN users u ON u.id=e.dueno_id WHERE e.ejercicio_id=? AND u.role='aprendiz'", (xid,)).fetchone()[0]
        if n:
            return err(f"{n} aprendiz(es) ya empezaron esta empresa de taller. No se borra para no perder su trabajo; ciérrela en su lugar.")
        for r in db().execute("SELECT archivo FROM firmas_docs WHERE xid=?", (xid,)).fetchall():
            try:
                os.remove(os.path.join(CARPETA, r["archivo"]))
            except OSError:
                pass
        for t in ("firmas_docs", "firmas_asig", "firmas_taller", "firmas_clave_vista", "firmas_entregas"):
            db().execute(f"DELETE FROM {t} WHERE xid=?", (xid,))
        return ns["api_borrar_ejercicio"](xid)

    @app.post("/api/firmas/taller/<int:xid>/preparar")
    @instructor_requerido
    def taller_preparar(xid):
        """El instructor entra a SU copia de la empresa de taller para dejar los datos iniciales (o hacer la solución)."""
        x = taller(xid)
        if not x["firma_id"]:
            return err("Este ejercicio es de antes (para varias firmas); prepárelo desde «Ejercicios y prácticas».")
        session.pop("practica_ver", None)
        session["empresa_id"] = x["firma_id"]
        session["practica"] = xid
        ns["libro_de"](x["firma_id"], g.u["id"], xid=xid)
        return jsonify({"ok": True})

    # ------------------------------------------------------------------ 3) documentos del taller
    @app.post("/api/firmas/taller/<int:xid>/docs")
    @instructor_requerido
    def doc_subir(xid):
        taller(xid)
        f = request.files.get("archivo")
        if not f or not f.filename:
            return err("Escoja un archivo")
        datos = f.read(MAX_DOC + 1)
        if len(datos) > MAX_DOC:
            return err("El archivo pasa de 15 MB")
        nom = os.path.basename(f.filename)[:120]
        did = db().execute("INSERT INTO firmas_docs(xid, nombre, tam, subido) VALUES(?,?,?,?)", (xid, nom, len(datos), ahora())).lastrowid
        archivo = f"{xid}_{did}_{re.sub(r'[^A-Za-z0-9._-]+', '_', nom)}"
        with open(os.path.join(CARPETA, archivo), "wb") as fh:
            fh.write(datos)
        db().execute("UPDATE firmas_docs SET archivo=? WHERE id=?", (archivo, did))
        db().commit()
        return jsonify({"ok": True, "id": did})

    @app.delete("/api/firmas/doc/<int:did>")
    @instructor_requerido
    def doc_quitar(did):
        r = db().execute("SELECT archivo FROM firmas_docs WHERE id=?", (did,)).fetchone()
        if not r:
            abort(404)
        try:
            os.remove(os.path.join(CARPETA, r["archivo"]))
        except OSError:
            pass
        db().execute("DELETE FROM firmas_docs WHERE id=?", (did,))
        db().commit()
        return jsonify({"ok": True})

    @app.get("/api/firmas/doc/<int:did>")
    @login_requerido
    def doc_bajar(did):
        r = db().execute("SELECT * FROM firmas_docs WHERE id=?", (did,)).fetchone()
        if not r:
            abort(404)
        if g.u["role"] != "instructor":
            x = taller(r["xid"])
            if not visible_para(x, g.u["id"], g.u["empresa_id"]):
                abort(404)
        return send_file(os.path.join(CARPETA, r["archivo"]), download_name=r["nombre"], as_attachment=request.args.get("bajar") == "1")

    # ------------------------------------------------------------------ 4) clave aparte, con vista previa
    @app.post("/api/firmas/taller/<int:xid>/clave/vista")
    @instructor_requerido
    def clave_vista(xid):
        taller(xid)
        f = request.files.get("archivo")
        if not f or not (f.filename or "").lower().endswith((".xlsx", ".xlsm")):
            return err("Suba un archivo de Excel (.xlsx)")
        try:
            puntos = ns["leer_clave_excel"](f.stream)
        except Exception:  # noqa: BLE001
            return err("No se pudo leer ese Excel. Ábralo, guárdelo de nuevo como .xlsx e inténtelo otra vez.")
        if not puntos:
            return err("El Excel no tiene filas de clave. Descargue la plantilla y llénela (Cuenta, código, nombre, débito, crédito).")
        db().execute("INSERT INTO firmas_clave_vista(xid, datos, fuente, creado) VALUES(?,?,?,?) ON CONFLICT(xid) DO UPDATE SET datos=excluded.datos, "
                     "fuente=excluded.fuente, creado=excluded.creado", (xid, json.dumps(puntos, ensure_ascii=False), os.path.basename(f.filename), ahora()))
        db().commit()
        return jsonify({"ok": True, **_vista(xid)})

    def _vista(xid):
        r = db().execute("SELECT * FROM firmas_clave_vista WHERE xid=?", (xid,)).fetchone()
        if not r:
            return {"filas": [], "fuente": None}
        p = json.loads(r["datos"])
        filas = []
        for k in sorted(p):
            v = p[k]["valor"]
            filas.append({"codigo": k[1:], "nombre": re.sub(r"^Cuenta\s+\S+\s*", "", p[k]["etiqueta"]), "debito": v if v > 0 else 0, "credito": -v if v < 0 else 0})
        return {"filas": filas, "fuente": r["fuente"], "debitos": sum(x["debito"] for x in filas), "creditos": sum(x["credito"] for x in filas)}

    @app.get("/api/firmas/taller/<int:xid>/clave/vista")
    @instructor_requerido
    def clave_vista_ver(xid):
        return jsonify(_vista(xid))

    @app.post("/api/firmas/taller/<int:xid>/clave/confirmar")
    @instructor_requerido
    def clave_confirmar(xid):
        taller(xid)
        r = db().execute("SELECT * FROM firmas_clave_vista WHERE xid=?", (xid,)).fetchone()
        if not r:
            return err("Primero suba el Excel de la clave")
        db().execute("UPDATE ejercicios SET clave_json=?, clave_id=NULL WHERE id=?",
                     (json.dumps({"puntos": json.loads(r["datos"]), "fuente": r["fuente"], "fecha": ahora()}, ensure_ascii=False), xid))
        db().execute("DELETE FROM firmas_clave_vista WHERE xid=?", (xid,))
        db().commit()
        return jsonify({"ok": True})

    @app.delete("/api/firmas/taller/<int:xid>/clave/vista")
    @instructor_requerido
    def clave_vista_cancelar(xid):
        db().execute("DELETE FROM firmas_clave_vista WHERE xid=?", (xid,))
        db().commit()
        return jsonify({"ok": True})

    @app.post("/api/firmas/taller/<int:xid>/clave/mi_solucion")
    @instructor_requerido
    def clave_mi_solucion(xid):
        """La clave es lo que el instructor registró en SU copia de la empresa de taller."""
        x = taller(xid)
        lid = ns["libro_de"](x["firma_id"], g.u["id"], crear=False, xid=xid) if x["firma_id"] else None
        if not lid:
            return err("Primero entre a su copia de la empresa de taller y registre la solución.")
        db().execute("UPDATE ejercicios SET clave_id=?, clave_json=NULL WHERE id=?", (lid, xid))
        db().commit()
        return jsonify({"ok": True})

    @app.delete("/api/firmas/taller/<int:xid>/clave")
    @instructor_requerido
    def clave_quitar(xid):
        db().execute("UPDATE ejercicios SET clave_id=NULL, clave_json=NULL WHERE id=?", (xid,))
        db().commit()
        return jsonify({"ok": True})

    # ------------------------------------------------------------------ 5) por revisar · revisar entrega
    @app.get("/api/firmas/en_vivo")
    @instructor_requerido
    def en_vivo():
        """Lo que cada aprendiz va haciendo en las prácticas abiertas, sin esperar a que envíe nada."""
        solo = request.args.get("firma", type=int)
        fs = rows(db().execute("SELECT id, nombre FROM empresas WHERE grupo_id IS NULL AND ficha_id=? ORDER BY id", (ns["ficha_actual"](),)))
        out, sin = [], []
        for f in fs:
            if solo and f["id"] != solo:
                continue
            aps = aprendices(f["id"])
            for x in ns["ejercicios_de"](f["id"], True):
                x = taller(x["id"])
                for a in aps:
                    if not le_toca(x, a["id"]):
                        continue
                    lid = ns["libro_de"](f["id"], a["id"], crear=False, xid=x["id"])
                    if not lid:
                        sin.append({"aprendiz": nombre(a), "firma": f["nombre"], "taller": x["titulo"]})
                        continue
                    d = db().execute("SELECT COUNT(*) n, MAX(COALESCE(creado, fecha)) u FROM documentos WHERE empresa_id=? AND estado='activo'", (lid,)).fetchone()
                    r = comparar(x, lid)
                    e = entrega(x["id"], a["id"])
                    est = e["estado"] if e and e["estado"] in ("devuelta", "aprobada") else "en_curso"
                    out.append({"xid": x["id"], "uid": a["id"], "aprendiz": nombre(a), "firma": f["nombre"], "firma_id": f["id"], "taller": x["titulo"],
                                "documentos": d["n"], "ultimo": d["u"], "correctas": r.get("correctas"), "total": r.get("total"),
                                "sin_clave": bool(r.get("sin_clave")), "cuadro": bool(r.get("cuadro")), "estado": est,
                                "revisado": (e or {}).get("revisado")})
        out.sort(key=lambda z: (z["estado"] == "aprobada", -(int(re.sub(r"\D", "", z["ultimo"] or "") or 0))))
        return jsonify({"lista": out, "sin_empezar": sin, "firmas": fs})

    @app.get("/api/firmas/avance")
    @instructor_requerido
    def avance_aprendices():
        """Cuadro: cada aprendiz (por firma) × cada empresa (la principal + las de práctica), con lo que lleva y para entrar directo."""
        solo = request.args.get("firma", type=int)
        fs = rows(db().execute("SELECT id, nombre FROM empresas WHERE grupo_id IS NULL AND ficha_id=? ORDER BY nombre", (ns["ficha_actual"](),)))
        out = []
        for f in fs:
            if solo and f["id"] != solo:
                continue
            xs = [taller(x["id"]) for x in ns["ejercicios_de"](f["id"], True)]
            emps = [{"xid": 0, "titulo": "Empresa principal"}] + [{"xid": x["id"], "titulo": x["titulo"], "abierta": bool(x.get("practica_activa"))} for x in xs]
            filas = []
            for a in aprendices(f["id"]):
                celdas = []
                lid0 = ns["libro_de"](f["id"], a["id"], crear=False)
                n0 = db().execute("SELECT COUNT(*) n, MAX(COALESCE(creado, fecha)) u FROM documentos WHERE empresa_id=? AND estado='activo'", (lid0,)).fetchone() if lid0 else None
                celdas.append({"xid": 0, "libro": lid0, "documentos": n0["n"] if n0 else 0, "ultimo": n0["u"] if n0 else None})
                for x in xs:
                    if not le_toca(x, a["id"]):
                        celdas.append({"xid": x["id"], "no_asignada": True})
                        continue
                    lid = ns["libro_de"](f["id"], a["id"], crear=False, xid=x["id"])
                    if not lid:
                        celdas.append({"xid": x["id"], "libro": None})
                        continue
                    d = db().execute("SELECT COUNT(*) n, MAX(COALESCE(creado, fecha)) u, (SELECT nombre FROM empresas WHERE id=?) nom FROM documentos WHERE empresa_id=? AND estado='activo'", (lid, lid)).fetchone()
                    try:
                        r = comparar(x, lid)
                    except Exception:  # noqa: BLE001
                        r = {}
                    e = entrega(x["id"], a["id"])
                    celdas.append({"xid": x["id"], "libro": lid, "nombre": d["nom"], "documentos": d["n"], "ultimo": d["u"],
                                   "correctas": r.get("correctas"), "total": r.get("total"), "sin_clave": bool(r.get("sin_clave")), "cuadro": bool(r.get("cuadro")),
                                   "estado": e["estado"] if e and e["estado"] in ("devuelta", "aprobada") else "en_curso"})
                filas.append({"uid": a["id"], "aprendiz": nombre(a), "celdas": celdas})
            out.append({"id": f["id"], "nombre": f["nombre"], "empresas": emps, "aprendices": filas})
        return jsonify({"firmas": out, "todas": fs})

    @app.get("/api/firmas/por_revisar")
    @instructor_requerido
    def por_revisar():
        out = []
        for r in rows(db().execute("""SELECT fe.xid, fe.uid, fe.enviado, fe.correctas, fe.total, x.titulo, u.nombre, u.username,
                                      (SELECT COUNT(*) FROM firmas_entregas o WHERE o.xid=fe.xid AND o.uid=fe.uid) n
                                      FROM firmas_entregas fe JOIN ejercicios x ON x.id=fe.xid JOIN users u ON u.id=fe.uid
                                      WHERE fe.estado='enviada' ORDER BY fe.enviado, fe.xid, u.nombre""")):
            x = taller(r["xid"])
            fid = firma_para(x, r["uid"])
            f = db().execute("SELECT nombre FROM empresas WHERE id=?", (fid,)).fetchone() if fid else None
            veces = sum(1 for h in (entrega(r["xid"], r["uid"]) or {}).get("historial", []) if h["que"] == "enviada")
            out.append({"xid": r["xid"], "uid": r["uid"], "aprendiz": nombre(r), "taller": r["titulo"], "firma": f["nombre"] if f else "",
                        "enviado": r["enviado"], "correctas": r["correctas"], "total": r["total"], "veces": veces})
        return jsonify({"lista": out})

    @app.get("/api/firmas/entrega/<int:xid>/<int:uid>")
    @instructor_requerido
    def entrega_ver(xid, uid):
        x = taller(xid)
        u = db().execute("SELECT id, nombre, username FROM users WHERE id=?", (uid,)).fetchone()
        fid = firma_para(x, uid)
        if not u or not fid:
            abort(404)
        lid = ns["libro_de"](fid, uid, crear=False, xid=xid)
        r = comparar(x, lid, con_clave=True) if lid else {"correctas": 0, "total": 0, "items": [], "sin_clave": not tiene_clave(x)}
        ndocs = db().execute("SELECT COUNT(*) FROM documentos WHERE empresa_id=? AND estado='activo'", (lid,)).fetchone()[0] if lid else 0
        est, e = estado_de(x, uid)
        f = firma(fid)
        lista = rows(db().execute("SELECT id, tipo, numero, fecha, total, creado FROM documentos WHERE empresa_id=? AND estado='activo' ORDER BY COALESCE(creado, fecha) DESC, id DESC LIMIT 200", (lid,))) if lid else []
        emp = db().execute("SELECT nombre FROM empresas WHERE id=?", (lid,)).fetchone() if lid else None
        return jsonify({"taller": {"id": xid, "titulo": x["titulo"], "hasta": x["hasta"]}, "firma": f["nombre"], "aprendiz": {"id": uid, "nombre": nombre(dict(u))},
                        "estado": est, "entrega": e, "libro": lid, "documentos": ndocs, "lista_docs": lista, "empresa": emp["nombre"] if emp else x["titulo"],
                        "resultado": r, "clave": tiene_clave(x)})

    @app.post("/api/firmas/entrega/<int:xid>/<int:uid>/abrir")
    @instructor_requerido
    def entrega_abrir(xid, uid):
        """El instructor mira el trabajo del aprendiz dentro del sistema contable (su libro de esa empresa de taller)."""
        x = taller(xid)
        fid = firma_para(x, uid)
        if not fid or not db().execute("SELECT 1 FROM users WHERE id=? AND empresa_id=? AND role='aprendiz'", (uid, fid)).fetchone():
            return err("Ese aprendiz ya no está en la firma")
        if not ns["libro_de"](fid, uid, crear=False, xid=xid):
            return err("Este aprendiz todavía no ha abierto la empresa de taller")
        session["empresa_id"] = fid
        session["practica"] = xid
        session["practica_ver"] = uid
        return jsonify({"ok": True})

    def _decidir(xid, uid, estado):
        x = taller(xid)
        if not ns["libro_de"](firma_para(x, uid) or 0, uid, crear=False, xid=xid):
            return err("Este aprendiz todavía no ha empezado esta práctica.")
        obs = (request.get_json(force=True).get("observacion") or "").strip()
        if estado == "devuelta" and len(obs) < 5:
            return err("Escriba qué debe corregir el aprendiz.")
        guardar_entrega(xid, uid, estado, obs, g.u["id"])
        if estado == "devuelta":
            lid = ns["libro_de"](firma_para(x, uid), uid, crear=False, xid=xid)
            try:
                db().execute("UPDATE borradores SET estado='borrador', reabierto=? WHERE libro_id=? AND estado='enviado'", (ahora(), lid))
            except Exception:  # noqa: BLE001
                pass
        db().commit()
        return jsonify({"ok": True})

    @app.post("/api/firmas/entrega/<int:xid>/<int:uid>/aprobar")
    @instructor_requerido
    def entrega_aprobar(xid, uid):
        return _decidir(xid, uid, "aprobada")

    @app.post("/api/firmas/entrega/<int:xid>/<int:uid>/devolver")
    @instructor_requerido
    def entrega_devolver(xid, uid):
        return _decidir(xid, uid, "devuelta")

    # ------------------------------------------------------------------ 6) el aprendiz: mis talleres, enviar
    def mis(uid, gid_):
        out = []
        for x in ns["ejercicios_de"](gid_, True):
            if not le_toca(x, uid):
                continue
            x = taller(x["id"])
            est, e = estado_de(x, uid)
            nom = x["titulo"]
            try:  # nombre de la empresa: el que el aprendiz le haya puesto; si sigue igual al de la firma, el título
                lid = ns["libro_de"](gid_, uid, crear=False, xid=x["id"])
                if lid:
                    r_ = db().execute("SELECT nombre FROM empresas WHERE id=?", (lid,)).fetchone()
                    f_ = db().execute("SELECT nombre FROM empresas WHERE id=?", (gid_,)).fetchone()
                    if r_ and r_["nombre"] and (not f_ or r_["nombre"].strip() != (f_["nombre"] or "").strip()):
                        nom = r_["nombre"]
            except Exception:  # noqa: BLE001
                pass
            out.append({"id": x["id"], "titulo": x["titulo"], "empresa": nom, "abierta": bool(x.get("practica_activa")), "hasta": x["hasta"], "descripcion": x["descripcion"], "docs": docs(x["id"]),
                        "estado": est, "observacion": (e or {}).get("observacion") or "", "enviado": (e or {}).get("enviado"),
                        "historial": [h for h in (e or {}).get("historial", []) if h["que"] in ("devuelta", "aprobada", "enviada")]})
        return out

    @app.get("/api/firmas/mis_talleres")
    @login_requerido
    def mis_talleres():
        if g.u["role"] == "instructor" and not corrigiendo():
            return err("Esta página es la del aprendiz")
        gid_ = g.u["empresa_id"]
        if not gid_:
            return jsonify({"firma": None, "talleres": []})
        f = db().execute("SELECT id, nombre FROM empresas WHERE id=?", (gid_,)).fetchone()
        return jsonify({"firma": dict(f) if f else None, "talleres": mis(g.u["id"], gid_), "practica": session.get("practica")})

    @app.post("/api/firmas/taller/<int:xid>/abrir")
    @login_requerido
    def aprendiz_abrir(xid):
        x = taller(xid)
        if g.u["role"] != "instructor" and not le_toca(x, g.u["id"]):
            abort(404)
        return ns["api_entrar_practica"]()

    @app.post("/api/firmas/taller/<int:xid>/enviar")
    @login_requerido
    def aprendiz_enviar(xid):
        x = taller(xid)
        uid = g.u["id"]
        if g.u["role"] == "instructor" or not visible_para(x, uid, g.u["empresa_id"]):
            abort(404)
        est, _ = estado_de(x, uid)
        if est in ("enviada", "aprobada"):
            return err("Este taller ya está enviado.")
        lid = ns["libro_de"](g.u["empresa_id"], uid, crear=False, xid=xid)
        if not lid or not db().execute("SELECT 1 FROM documentos WHERE empresa_id=? AND estado='activo' AND usuario_id=? LIMIT 1", (lid, uid)).fetchone():
            return err("Todavía no ha registrado nada en esta empresa de taller.")
        r = comparar(x, lid)
        guardar_entrega(xid, uid, "enviada", (request.get_json(silent=True) or {}).get("nota"), uid,
                        {"correctas": r.get("correctas"), "total": r.get("total")})
        try:  # lo que tenía en borrador queda enviado junto con el taller
            db().execute("UPDATE borradores SET estado='enviado', enviado=?, veces=COALESCE(veces,0)+1 WHERE libro_id=? AND estado='borrador'", (ahora(), lid))
        except Exception:  # noqa: BLE001
            pass
        db().commit()
        return jsonify({"ok": True})

    @app.get("/api/firmas/mi_entrega")
    @login_requerido
    def mi_entrega():
        """Estado del taller en el que está el aprendiz ahora (para la banda de arriba)."""
        xid = session.get("practica")
        if not xid or g.u["role"] == "instructor":
            return jsonify({"xid": None})
        x = taller(xid)
        est, e = estado_de(x, g.u["id"])
        return jsonify({"xid": xid, "estado": est, "observacion": (e or {}).get("observacion") or ""})

    # ------------------------------------------------------------------ protecciones
    @app.before_request
    def _firmas_guardia():
        p = request.path
        if not p.startswith("/api/"):
            return None
        uid = session.get("uid")
        if not uid or session.get("corrige_uid"):
            return None
        u = db().execute("SELECT role, empresa_id FROM users WHERE id=?", (uid,)).fetchone()
        if not u or u["role"] == "instructor":
            return None
        # entrar a una empresa de taller que no le asignaron
        if p == "/api/practica/entrar" and request.method == "POST":
            xid = int((request.get_json(silent=True) or {}).get("ejercicio_id") or 0)
            if xid and not le_toca(xid, uid):
                return err("Esa empresa de taller no le fue asignada.", 404)
            return None
        return None  # nada más se bloquea: el aprendiz sigue trabajando y el instructor lo ve en vivo

    # ------------------------------------------------------------------ cada empresa de práctica con SUS propios datos (nombre, NIT, logo, facturas)
    # Antes, cambiar el nombre o el logo dentro de una práctica lo cambiaba en todo el Grupo Colaborativo (firma).
    # Ahora, si el libro es de una práctica (empresas.ejercicio_id), se guarda solo en ese libro.
    gid_orig = ns["gid"]

    def llave(e):
        return e["id"] if e.get("ejercicio_id") else gid_orig(e)

    def _ajuste(k, e):
        r = db().execute("SELECT v FROM settings WHERE k=?", (f"{k}_{llave(e)}",)).fetchone()
        return (r["v"] if hasattr(r, "keys") else r[0]) if r else None

    def logo_v(e):
        return _ajuste("logo_v", e)

    def docdatos_de(e):
        try:
            x = json.loads(_ajuste("docdatos", e) or "{}")
        except Exception:  # noqa: BLE001
            x = {}
        return {k: (x.get(k) or "") for k in ns["DOCDATOS"]}

    def impresion_de(e):
        out = dict(ns["IMPRESION_DEF"])
        try:
            out.update({k: v for k, v in json.loads(_ajuste("impresion", e) or "{}").items() if k in ns["IMPRESION_DEF"] and v in ns["TAMANOS_IMP"]})
        except Exception:  # noqa: BLE001
            pass
        return out

    ns["logo_v"], ns["docdatos_de"], ns["impresion_de"] = logo_v, docdatos_de, impresion_de

    def _poner(k, v):
        db().execute("INSERT INTO settings(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v", (k, v))

    # Cambiar los datos de la empresa principal (firma) NO debe tocar las empresas de práctica:
    # cada una nace aparte y guarda lo que el aprendiz le ponga. El programa de siempre copiaba los datos
    # a todos los libros del grupo (WHERE id=? OR grupo_id=?); aquí se guardan antes y se devuelven después.
    CAMPOS_PROPIOS = ["nombre", "nit", "direccion", "ciudad", "telefono", "actividad", "responsable_iva"]

    def _sin_tocar_practicas(firma_id, vista, *a, **k):
        cols = [c for c in CAMPOS_PROPIOS if c in {r[1] for r in db().execute("PRAGMA table_info(empresas)")}]
        antes = db().execute(f"SELECT id,{','.join(cols)} FROM empresas WHERE grupo_id=? AND ejercicio_id IS NOT NULL", (firma_id,)).fetchall()
        r = vista(*a, **k)
        try:
            for x in antes:
                db().execute("UPDATE empresas SET " + ",".join(f"{c}=?" for c in cols) + " WHERE id=?", [x[c] for c in cols] + [x["id"]])
            db().commit()
        except Exception:  # noqa: BLE001
            app.logger.exception("firmas: devolver datos de las practicas")
        return r

    vista_inst = app.view_functions.get("api_editar_empresa")
    if vista_inst:
        def editar_empresa_instructor(eid, *a, **k):
            return _sin_tocar_practicas(eid, vista_inst, eid, *a, **k)
        app.view_functions["api_editar_empresa"] = instructor_requerido(editar_empresa_instructor)

    vista_emp = app.view_functions.get("api_editar_mi_empresa")
    if vista_emp:
        def editar_empresa_propia(*a, **k):
            e = ns["empresa_actual"]()
            if not e.get("ejercicio_id"):
                return _sin_tocar_practicas(gid_orig(e), vista_emp, *a, **k)  # taller general: como siempre, sin tocar las prácticas
            d = request.get_json(force=True)
            sets = [(c, (d.get(c) or "").strip()) for c in ns["CAMPOS_EMPRESA"] if c in d]
            if any(c == "nombre" and not v for c, v in sets):
                return err("Escriba el nombre de la empresa")
            L = e["id"]
            if "logo" in d:
                lg = d.get("logo") or ""
                if lg and (not lg.startswith(ns["LOGO_TIPOS"]) or len(lg) > 600000):
                    return err("El logo debe ser una imagen PNG o JPG de menos de 400 KB")
                if lg:
                    _poner(f"logo_{L}", lg)
                    _poner(f"logo_v_{L}", secrets.token_hex(4))
                else:
                    db().execute("DELETE FROM settings WHERE k IN (?,?)", (f"logo_{L}", f"logo_v_{L}"))
            if isinstance(d.get("docdatos"), dict):
                x = docdatos_de(e)
                x.update({c: str(v or "").strip()[:600] for c, v in d["docdatos"].items() if c in ns["DOCDATOS"]})
                _poner(f"docdatos_{L}", json.dumps(x))
            if isinstance(d.get("impresion"), dict):
                imp = impresion_de(e)
                imp.update({c: v for c, v in d["impresion"].items() if c in ns["IMPRESION_DEF"] and v in ns["TAMANOS_IMP"]})
                _poner(f"impresion_{L}", json.dumps(imp))
            if sets:
                db().execute("UPDATE empresas SET " + ",".join(f"{c}=?" for c, _ in sets) + " WHERE id=?", [v for _, v in sets] + [L])
            db().commit()
            return jsonify({"ok": True})
        app.view_functions["api_editar_mi_empresa"] = login_requerido(editar_empresa_propia)

    vista_logo = app.view_functions.get("api_logo_empresa")
    if vista_logo:
        def logo_propio(*a, **k):
            import base64
            from flask import Response
            e = ns["empresa_actual"]()
            if not e.get("ejercicio_id"):
                return vista_logo(*a, **k)
            v = _ajuste("logo", e)
            if not v:
                abort(404)
            tipo, datos = v[5:].split(";base64,", 1)
            resp = Response(base64.b64decode(datos), mimetype=tipo)
            resp.headers["Cache-Control"] = "private, max-age=31536000"
            return resp
        app.view_functions["api_logo_empresa"] = login_requerido(logo_propio)

    # el aprendiz solo ve en «Ejercicios y prácticas» las empresas de taller que le asignaron
    vista_ej = app.view_functions.get("api_ejercicios")
    if vista_ej:
        def api_ejercicios_firmas(*a, **k):
            r = vista_ej(*a, **k)
            try:
                if g.u["role"] == "instructor" or corrigiendo():
                    return r
                d = r.get_json()
                d["ejercicios"] = [e for e in d.get("ejercicios", []) if le_toca(e["id"], g.u["id"])]
                return jsonify(d)
            except Exception:  # noqa: BLE001
                return r
        app.view_functions["api_ejercicios"] = api_ejercicios_firmas

    # ------------------------------------------------------------------ la pantalla (firmas.js vive junto a este archivo, no en static/)
    AQUI_F = os.path.dirname(os.path.abspath(__file__))

    @app.get("/firmas/firmas.js")
    def firmas_js():
        return send_file(os.path.join(AQUI_F, "firmas.js"), mimetype="text/javascript", max_age=0)

    vista_ix = app.view_functions.get("index")
    if vista_ix:
        def index_firmas(*a, **k):
            r = vista_ix(*a, **k)
            try:
                html, st, h = r
                v = str(int(os.path.getmtime(os.path.join(AQUI_F, "firmas.js"))))
                html = html.replace("</body>", f'<script src="firmas/firmas.js?v={v}"></script>\n</body>', 1)
                return html, st, h
            except Exception:  # noqa: BLE001
                return r
        app.view_functions["index"] = index_firmas

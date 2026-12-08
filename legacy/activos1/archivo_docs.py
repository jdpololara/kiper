"""Archivo de documentos (2026-12-07). Taller Activos I.

Un «drive» por empresa (Grupo Colaborativo + empresa de taller) donde los aprendices guardan, en carpetas,
los soportes que les llegan a la Bandeja de entrada (o que suben desde el computador), como el archivo
contable de una empresa real. Cada documento se marca «Pendiente» o «Contabilizado».

- Todos los integrantes del grupo ven la misma carpeta, desde cualquier computador. El instructor la ve
  cuando entra a la empresa del grupo.
- Al guardar desde un correo se COPIA el adjunto (si después se borra el correo, el archivo sigue).
- Borrar un documento lo manda a la Papelera (se puede recuperar). Una carpeta solo se borra vacía.
- No toca la contabilidad ni las tablas existentes: crea ad_carpeta y ad_doc en la misma base y guarda los
  archivos en data/archivo/.

Se instala desde activos_app.py, DESPUÉS de sencillo:
    try:
        import archivo_docs
        archivo_docs.instalar(globals())
    except Exception:
        app.logger.exception("archivo_docs")
"""
import os
import shutil
import uuid

AQUI_AD = os.path.dirname(os.path.abspath(__file__))
MAX_ARCH = 10 * 1024 * 1024
CARPETAS_INICIALES = [
    "Facturas de compra",
    "Facturas de venta",
    "Recibos de caja",
    "Comprobantes de egreso",
    "Consignaciones y transferencias",
    "Extractos bancarios",
    "Cotizaciones, órdenes y remisiones",
    "Arqueos y caja menor",
    "Otros documentos",
]
ESQUEMA = """
CREATE TABLE IF NOT EXISTS ad_carpeta (
  id INTEGER PRIMARY KEY, gid INTEGER NOT NULL, xid INTEGER NOT NULL DEFAULT 0, padre_id INTEGER,
  nombre TEXT NOT NULL, orden INTEGER DEFAULT 0, creado TEXT);
CREATE INDEX IF NOT EXISTS ix_ad_carpeta ON ad_carpeta(gid, xid);
CREATE TABLE IF NOT EXISTS ad_doc (
  id INTEGER PRIMARY KEY, gid INTEGER NOT NULL, xid INTEGER NOT NULL DEFAULT 0, carpeta_id INTEGER,
  nombre TEXT NOT NULL, archivo TEXT, ruta TEXT, tam INTEGER, correo_id INTEGER, correo_arch_id INTEGER,
  correo_asunto TEXT, estado TEXT DEFAULT 'pendiente', nota TEXT, por_uid INTEGER, por_nombre TEXT,
  creado TEXT, cambiado TEXT, borrado TEXT);
CREATE INDEX IF NOT EXISTS ix_ad_doc ON ad_doc(gid, xid, carpeta_id);
"""


def instalar(ns):
    from flask import abort, g, jsonify, request, send_from_directory

    app, db, rows = ns["app"], ns["db"], ns["rows"]
    lr = ns["login_requerido"]
    CARP = os.path.join(ns["DATA"], "archivo")
    os.makedirs(CARP, exist_ok=True)
    con = ns["sqlite3"].connect(ns["DB"], timeout=30)
    con.executescript(ESQUEMA)
    con.commit()
    con.close()

    # ---- la pantalla: archivo_docs.js va al final de la página (después de sencillo.js)
    vista_ix = app.view_functions.get("index")
    if vista_ix:
        def index_archivo(*a, **k):
            r = vista_ix(*a, **k)
            try:
                html, st, h = r
                v = str(int(os.path.getmtime(os.path.join(AQUI_AD, "static", "archivo_docs.js"))))
                html = html.replace("</body>", f'<script src="static/archivo_docs.js?v={v}"></script>\n</body>', 1)
                return html, st, h
            except Exception:  # noqa: BLE001
                return r
        app.view_functions["index"] = index_archivo

    def ahora():
        return ns["ahora"]()

    def err(msg, code=400):
        return jsonify({"error": msg}), code

    def nombre_u(u):
        return ((u["nombre"] if "nombre" in u.keys() else None) or u["username"] or "?").strip()

    def contexto():
        """(gid, xid) de la empresa donde se está trabajando: el Grupo Colaborativo y la empresa de taller."""
        try:
            e = ns["empresa_actual"]()
        except Exception:  # noqa: BLE001
            abort(400, "Entre primero a una empresa")
        return (e.get("grupo_id") or e["id"]), (e.get("ejercicio_id") or 0), e

    def asegurar_carpetas(gid, xid):
        c = db()
        if c.execute("SELECT 1 FROM ad_carpeta WHERE gid=? AND xid=? LIMIT 1", (gid, xid)).fetchone():
            return
        for i, n in enumerate(CARPETAS_INICIALES):
            c.execute("INSERT INTO ad_carpeta(gid, xid, padre_id, nombre, orden, creado) VALUES(?,?,?,?,?,?)", (gid, xid, None, n, i + 1, ahora()))
        c.commit()

    def carpeta(gid, xid, cid):
        r = db().execute("SELECT * FROM ad_carpeta WHERE id=? AND gid=? AND xid=?", (cid, gid, xid)).fetchone()
        if not r:
            abort(404, "Carpeta no encontrada")
        return dict(r)

    def doc(gid, xid, did):
        r = db().execute("SELECT * FROM ad_doc WHERE id=? AND gid=? AND xid=?", (did, gid, xid)).fetchone()
        if not r:
            abort(404, "Documento no encontrado")
        return dict(r)

    def limpio(s, n=150):
        s = " ".join((s or "").replace("/", "-").replace("\\", "-").split())
        return s[:n]

    def ext_de(nom):
        b, e = os.path.splitext(nom or "")
        return e.lower()[:10] if e else ""

    def nombre_final(nombre, archivo):
        """Nombre que escribe el aprendiz; si no le pone la extensión, se le agrega la del archivo."""
        n = limpio(nombre) or limpio(archivo) or "documento"
        e = ext_de(archivo)
        if e and not n.lower().endswith(e):
            n += e
        return n

    def vista_doc(d):
        return {"id": d["id"], "carpeta_id": d["carpeta_id"], "nombre": d["nombre"], "archivo": d["archivo"], "tam": d["tam"] or 0,
                "correo_id": d["correo_id"], "correo_asunto": d["correo_asunto"], "estado": d["estado"] or "pendiente",
                "nota": d["nota"] or "", "por": d["por_nombre"] or "", "creado": d["creado"], "cambiado": d["cambiado"], "borrado": d["borrado"]}

    def guardar(gid, xid, cid, nombre, archivo, origen_path=None, stream=None, correo=None):
        carpeta(gid, xid, cid)
        ruta = f"{gid}_{xid}_{uuid.uuid4().hex[:10]}{ext_de(archivo)}"
        destino = os.path.join(CARP, ruta)
        if origen_path:
            shutil.copyfile(origen_path, destino)
        else:
            stream.save(destino)
        u = g.u
        c = db()
        did = c.execute("INSERT INTO ad_doc(gid, xid, carpeta_id, nombre, archivo, ruta, tam, correo_id, correo_arch_id, correo_asunto, estado, por_uid, por_nombre, creado) "
                        "VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                        (gid, xid, cid, nombre_final(nombre, archivo), archivo, ruta, os.path.getsize(destino),
                         (correo or {}).get("id"), (correo or {}).get("arch_id"), (correo or {}).get("asunto"),
                         "pendiente", u["id"], nombre_u(u), ahora())).lastrowid
        c.commit()
        return did

    # ------------------------------------------------------------------ consultar
    @app.get("/api/archivo", endpoint="ad_lista")
    @lr
    def ad_lista():
        gid, xid, e = contexto()
        asegurar_carpetas(gid, xid)
        cs = rows(db().execute("SELECT id, padre_id, nombre, orden FROM ad_carpeta WHERE gid=? AND xid=? ORDER BY orden, nombre", (gid, xid)))
        cuenta = {r["carpeta_id"]: (r["n"], r["p"]) for r in db().execute(
            "SELECT carpeta_id, COUNT(*) n, SUM(CASE WHEN COALESCE(estado,'pendiente')='pendiente' THEN 1 ELSE 0 END) p "
            "FROM ad_doc WHERE gid=? AND xid=? AND borrado IS NULL GROUP BY carpeta_id", (gid, xid))}
        for x in cs:
            x["n"], x["pendientes"] = cuenta.get(x["id"], (0, 0))
        ds = rows(db().execute("SELECT * FROM ad_doc WHERE gid=? AND xid=? ORDER BY COALESCE(cambiado, creado) DESC, id DESC", (gid, xid)))
        try:
            emp = titulo(gid, xid)
        except Exception:  # noqa: BLE001
            emp = e.get("nombre") or ""
        return jsonify({"empresa": emp, "carpetas": cs, "docs": [vista_doc(d) for d in ds if not d["borrado"]],
                        "papelera": [vista_doc(d) for d in ds if d["borrado"]]})

    def titulo(gid, xid):
        r = db().execute("SELECT nombre FROM empresas WHERE id=?", (gid,)).fetchone()
        t = r["nombre"] if r else ""
        if xid:
            x = db().execute("SELECT titulo FROM ejercicios WHERE id=?", (xid,)).fetchone()
            if x:
                t += " · " + x["titulo"]
        return t

    @app.get("/api/archivo/doc/<int:did>/ver", endpoint="ad_ver")
    @lr
    def ad_ver(did):
        gid, xid, _ = contexto()
        d = doc(gid, xid, did)
        return send_from_directory(CARP, d["ruta"], download_name=d["nombre"], as_attachment=request.args.get("bajar") == "1")

    @app.get("/api/archivo/correo/<int:corr>", endpoint="ad_de_correo")
    @lr
    def ad_de_correo(corr):
        """Adjuntos de un correo que ya están en el archivo de esta empresa (para marcarlos en la Bandeja)."""
        gid, xid, _ = contexto()
        r = db().execute("SELECT d.id, d.correo_arch_id, d.nombre, c.nombre carpeta FROM ad_doc d LEFT JOIN ad_carpeta c ON c.id=d.carpeta_id "
                         "WHERE d.gid=? AND d.xid=? AND d.correo_id=? AND d.borrado IS NULL", (gid, xid, corr))
        return jsonify(rows(r))

    # ------------------------------------------------------------------ guardar
    @app.post("/api/archivo/desde_correo", endpoint="ad_desde_correo")
    @lr
    def ad_desde_correo():
        gid, xid, _ = contexto()
        f = request.get_json(force=True) or {}
        aid = int(f.get("arch_id") or 0)
        a = db().execute("SELECT * FROM sc_correo_arch WHERE id=?", (aid,)).fetchone()
        if not a:
            return err("No se encontró el adjunto", 404)
        # el mismo permiso de la Bandeja: si no puede abrir el adjunto, no lo puede guardar
        ver = app.view_functions.get("sc_correo_arch")
        if not ver:
            return err("La Bandeja de entrada no está disponible", 500)
        try:
            r = ver.__wrapped__(aid) if hasattr(ver, "__wrapped__") else ver(aid)
            if hasattr(r, "close"):
                r.close()
        except Exception:  # noqa: BLE001
            return err("No tiene acceso a ese correo", 403)
        m = db().execute("SELECT id, asunto FROM sc_correo WHERE id=?", (a["correo_id"],)).fetchone()
        origen = os.path.join(ns["DATA"], "correo", a["ruta"])
        if not os.path.isfile(origen):
            return err("El archivo del correo ya no existe", 404)
        did = guardar(gid, xid, int(f.get("carpeta_id") or 0), f.get("nombre") or a["nombre"], a["nombre"], origen_path=origen,
                      correo={"id": a["correo_id"], "arch_id": aid, "asunto": m["asunto"] if m else None})
        return jsonify({"ok": True, "id": did})

    @app.post("/api/archivo/subir", endpoint="ad_subir")
    @lr
    def ad_subir():
        gid, xid, _ = contexto()
        a = request.files.get("archivo")
        if not a or not a.filename:
            return err("Elija el archivo")
        a.stream.seek(0, os.SEEK_END)
        tam = a.stream.tell()
        a.stream.seek(0)
        if tam > MAX_ARCH:
            return err("El archivo pasa de 10 MB")
        did = guardar(gid, xid, int(request.form.get("carpeta_id") or 0), request.form.get("nombre") or a.filename, a.filename, stream=a)
        return jsonify({"ok": True, "id": did})

    # ------------------------------------------------------------------ ordenar
    @app.post("/api/archivo/carpeta", endpoint="ad_carpeta_nueva")
    @lr
    def ad_carpeta_nueva():
        gid, xid, _ = contexto()
        f = request.get_json(force=True) or {}
        n = limpio(f.get("nombre"), 80)
        if not n:
            return err("Escriba el nombre de la carpeta")
        padre = int(f.get("padre_id") or 0) or None
        if padre:
            p = carpeta(gid, xid, padre)
            if p["padre_id"]:
                return err("Se pueden hacer subcarpetas de un solo nivel (por ejemplo: Facturas de compra › Noviembre)")
        if db().execute("SELECT 1 FROM ad_carpeta WHERE gid=? AND xid=? AND COALESCE(padre_id,0)=? AND lower(nombre)=lower(?)", (gid, xid, padre or 0, n)).fetchone():
            return err("Ya hay una carpeta con ese nombre")
        o = (db().execute("SELECT MAX(orden) FROM ad_carpeta WHERE gid=? AND xid=?", (gid, xid)).fetchone()[0] or 0) + 1
        cid = db().execute("INSERT INTO ad_carpeta(gid, xid, padre_id, nombre, orden, creado) VALUES(?,?,?,?,?,?)", (gid, xid, padre, n, o, ahora())).lastrowid
        db().commit()
        return jsonify({"ok": True, "id": cid})

    @app.put("/api/archivo/carpeta/<int:cid>", endpoint="ad_carpeta_cambiar")
    @lr
    def ad_carpeta_cambiar(cid):
        gid, xid, _ = contexto()
        carpeta(gid, xid, cid)
        n = limpio((request.get_json(force=True) or {}).get("nombre"), 80)
        if not n:
            return err("Escriba el nombre de la carpeta")
        db().execute("UPDATE ad_carpeta SET nombre=? WHERE id=?", (n, cid))
        db().commit()
        return jsonify({"ok": True})

    @app.delete("/api/archivo/carpeta/<int:cid>", endpoint="ad_carpeta_borrar")
    @lr
    def ad_carpeta_borrar(cid):
        gid, xid, _ = contexto()
        carpeta(gid, xid, cid)
        if db().execute("SELECT 1 FROM ad_carpeta WHERE padre_id=?", (cid,)).fetchone():
            return err("La carpeta tiene subcarpetas. Bórrelas primero.")
        if db().execute("SELECT 1 FROM ad_doc WHERE carpeta_id=? AND borrado IS NULL", (cid,)).fetchone():
            return err("La carpeta tiene documentos. Muévalos o bórrelos primero.")
        # lo que esté en la papelera de esa carpeta queda sin carpeta (se recupera en «Otros documentos»)
        db().execute("UPDATE ad_doc SET carpeta_id=NULL WHERE carpeta_id=?", (cid,))
        db().execute("DELETE FROM ad_carpeta WHERE id=?", (cid,))
        db().commit()
        return jsonify({"ok": True})

    @app.put("/api/archivo/doc/<int:did>", endpoint="ad_doc_cambiar")
    @lr
    def ad_doc_cambiar(did):
        gid, xid, _ = contexto()
        d = doc(gid, xid, did)
        f = request.get_json(force=True) or {}
        sets, vals = [], []
        if "nombre" in f:
            sets.append("nombre=?"); vals.append(nombre_final(f["nombre"], d["archivo"]))
        if "carpeta_id" in f:
            carpeta(gid, xid, int(f["carpeta_id"] or 0)); sets.append("carpeta_id=?"); vals.append(int(f["carpeta_id"]))
        if "estado" in f:
            sets.append("estado=?"); vals.append("contabilizado" if f["estado"] == "contabilizado" else "pendiente")
        if "nota" in f:
            sets.append("nota=?"); vals.append((f["nota"] or "")[:300])
        if f.get("recuperar"):
            cid = d["carpeta_id"]
            if not cid or not db().execute("SELECT 1 FROM ad_carpeta WHERE id=?", (cid,)).fetchone():
                asegurar_carpetas(gid, xid)
                r = db().execute("SELECT id FROM ad_carpeta WHERE gid=? AND xid=? ORDER BY (nombre='Otros documentos') DESC, orden DESC LIMIT 1", (gid, xid)).fetchone()
                sets.append("carpeta_id=?"); vals.append(r["id"])
            sets.append("borrado=NULL")
        if not sets:
            return jsonify({"ok": True})
        sets.append("cambiado=?"); vals.append(ahora())
        db().execute(f"UPDATE ad_doc SET {', '.join(sets)} WHERE id=?", (*vals, did))
        db().commit()
        return jsonify({"ok": True})

    @app.delete("/api/archivo/doc/<int:did>", endpoint="ad_doc_borrar")
    @lr
    def ad_doc_borrar(did):
        """Primero a la Papelera; si ya está en la Papelera, se borra del todo."""
        gid, xid, _ = contexto()
        d = doc(gid, xid, did)
        if not d["borrado"]:
            db().execute("UPDATE ad_doc SET borrado=? WHERE id=?", (ahora(), did))
            db().commit()
            return jsonify({"ok": True, "papelera": True})
        db().execute("DELETE FROM ad_doc WHERE id=?", (did,))
        db().commit()
        try:
            os.remove(os.path.join(CARP, d["ruta"]))
        except OSError:
            pass
        return jsonify({"ok": True, "papelera": False})

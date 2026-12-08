"""Etapa 2 (2026-12-01) · Contraseñas: se restablecen, no se consultan.

Este archivo REEMPLAZA al «clave visible» del 26-nov (que guardaba una copia legible de la clave de cada aprendiz
en users.clave_ver para que el instructor la viera). Se deja con el mismo nombre para no tocar el enganche
de cada programa. Ahora:
  - Ya no se guarda ninguna copia legible. Al arrancar, borra las copias que había (columna clave_ver vacía,
    con secure_delete para que no queden restos en el archivo). Las claves cifradas, las que sirven para entrar,
    no se tocan: nadie pierde su acceso.
  - Cuando el instructor (o el administrador de la empresa en Activos) le pone una clave a otra persona, o crea
    su usuario, esa clave queda como TEMPORAL (users.clave_temporal = 1): al entrar, el aprendiz debe escoger
    una nueva (GET/POST /api/clave_temporal, pantalla en static/clave_segura.js).
  - /api/claves_ver queda vacía, por si una pantalla vieja la pide.

Mismo archivo en taller_costos, activos1, activos2 y portal.
"""
import re
import sqlite3

COLUMNA_VIEJA = "clave_ver"
TEMPORAL = "clave_temporal"


def _norm(us):
    return re.sub(r"\s+", "", (us or "").strip().lower())


def _preparar(con):
    cols = [r[1] for r in con.execute("PRAGMA table_info(users)").fetchall()]
    if not cols:
        return
    if TEMPORAL not in cols:
        con.execute(f"ALTER TABLE users ADD COLUMN {TEMPORAL} INTEGER DEFAULT 0")
    if COLUMNA_VIEJA in cols:
        n = con.execute(f"SELECT COUNT(*) FROM users WHERE COALESCE({COLUMNA_VIEJA},'')<>''").fetchone()[0]
        if n:
            con.execute("PRAGMA secure_delete=ON")
            con.execute(f"UPDATE users SET {COLUMNA_VIEJA}='' WHERE COALESCE({COLUMNA_VIEJA},'')<>''")
            print(f"clave segura: se borraron {n} copias legibles de contraseñas")
    con.commit()


def guardar_directo(ruta_db, usuario, clave, campo_pw):
    """Lo llamaba el portal para guardar la copia legible. Ya no guarda nada."""
    return None


def instalar(G, taller):
    from flask import jsonify, request, session
    from werkzeug.security import generate_password_hash

    app = G["app"]
    ruta_db = G.get("DB_PATH") or G.get("DB")
    campo_pw = "password" if taller == "costos" else "pw"
    if taller == "costos":
        rutas_crear = ("/api/admin/usuarios",)
        pref_editar = "/api/admin/usuarios/"
        ruta_mia = "/api/clave"
    else:
        rutas_crear = ("/api/usuarios",)
        pref_editar = "/api/usuarios/"
        ruta_mia = "/api/mi_clave"

    def conectar():
        return sqlite3.connect(ruta_db, timeout=30)

    if ruta_db:
        try:
            c = conectar()
            try:
                _preparar(c)
            finally:
                c.close()
        except Exception as e:  # noqa: BLE001
            print("clave segura: no se pudo preparar la base:", e)

    def uid_sesion():
        if session.get("corrige_uid"):  # el instructor está «entrando como» un aprendiz: no aplica
            return None
        return session.get("uid")

    @app.after_request
    def _clave_temporal_al_poner(resp):
        """Clave puesta por otra persona (instructor o administrador) = temporal."""
        try:
            if request.method not in ("POST", "PUT") or resp.status_code != 200:
                return resp
            p = request.path
            d = request.get_json(silent=True) or {}
            if request.method == "POST" and p == ruta_mia and uid_sesion():  # cambió su propia clave: ya no es temporal
                con = conectar()
                con.execute(f"UPDATE users SET {TEMPORAL}=0 WHERE id=?", (uid_sesion(),))
                con.commit()
                con.close()
                return resp
            if not isinstance(d, dict) or not d.get("password") or not session.get("uid"):
                return resp
            yo = session.get("uid")
            con = None
            if request.method == "POST" and p in rutas_crear:
                con = conectar()
                con.execute(f"UPDATE users SET {TEMPORAL}=1 WHERE username=? AND id<>? AND role<>'instructor'", (_norm(d.get("username")), yo))
            elif request.method == "PUT" and p.startswith(pref_editar):
                uid = p[len(pref_editar):].strip("/")
                if uid.isdigit() and int(uid) != yo:
                    con = conectar()
                    con.execute(f"UPDATE users SET {TEMPORAL}=1 WHERE id=? AND role<>'instructor'", (int(uid),))
            if con is not None:
                con.commit()
                con.close()
        except Exception as e:  # noqa: BLE001 · nunca dañar la respuesta por esto
            print("clave segura:", e)
        return resp

    @app.get("/api/claves_ver")
    def api_claves_ver():
        return jsonify({})

    @app.get("/api/clave_temporal")
    def api_clave_temporal():
        uid = uid_sesion()
        if not uid:
            return jsonify(temporal=False)
        con = conectar()
        try:
            r = con.execute(f"SELECT COALESCE({TEMPORAL},0) FROM users WHERE id=?", (uid,)).fetchone()
        finally:
            con.close()
        return jsonify(temporal=bool(r and r[0]))

    @app.post("/api/clave_temporal")
    def api_clave_temporal_cambiar():
        uid = uid_sesion()
        if not uid:
            return jsonify(error="Inicie sesión."), 401
        d = request.get_json(silent=True) or {}
        nueva = str(d.get("nueva") or "")
        if len(nueva) < 4:
            return jsonify(error="La contraseña nueva debe tener 4 caracteres o más."), 400
        con = conectar()
        try:
            r = con.execute(f"SELECT COALESCE({TEMPORAL},0) FROM users WHERE id=?", (uid,)).fetchone()
            if not r or not r[0]:
                return jsonify(error="Su contraseña no es temporal. Cámbiela desde su perfil."), 400
            con.execute(f"UPDATE users SET {campo_pw}=?, {TEMPORAL}=0 WHERE id=?", (generate_password_hash(nueva), uid))
            con.commit()
        finally:
            con.close()
        return jsonify(ok=True)

"""Entrada única desde el Portal de talleres (kiper.pythonanywhere.com/portal).

El mismo archivo va en cada taller (taller_costos, activos1, activos2). Agrega dos rutas:
  /sso?t=...      el portal manda al usuario con un pase firmado que dura 2 minutos; el taller
                  le abre la sesión con su propio usuario (mismo nombre de usuario).
  /ir_portal      desde el taller, vuelve al portal sin escribir otra vez la clave.
No cambia las tablas de los talleres; solo crea el usuario en Activos I/II cuando ya existe en
Costos (lo mismo que hace hoy el inicio de sesión normal).
"""
import os
import secrets
import sqlite3
import time

from flask import redirect, request, session
from itsdangerous import URLSafeTimedSerializer, BadSignature, SignatureExpired

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))  # /home/kiper
SECRETO = os.path.join(RAIZ, "portal", "data", "secret.key")
COSTOS_DB = os.path.join(RAIZ, "taller_costos", "data", "taller.db")
VIGENCIA = 120
_usados = {}


def _clave():
    os.makedirs(os.path.dirname(SECRETO), exist_ok=True)
    if not os.path.exists(SECRETO):
        with open(SECRETO, "w") as f:
            f.write(secrets.token_hex(32))
    with open(SECRETO) as f:
        return f.read().strip()


def firmador(para):
    return URLSafeTimedSerializer(_clave(), salt="portal-sso-" + para)


def crear_pase(para, username, taller=""):
    return firmador(para).dumps({"u": username.lower(), "n": secrets.token_hex(8), "t": taller})


def leer_pase(para, token):
    """Devuelve el contenido del pase si es válido, no ha vencido y no se ha usado."""
    try:
        d = firmador(para).loads(token, max_age=VIGENCIA)
    except (BadSignature, SignatureExpired):
        return None
    ahora = time.time()
    for k in [k for k, v in _usados.items() if v < ahora - VIGENCIA * 2]:
        _usados.pop(k, None)
    if d.get("n") in _usados:
        return None
    _usados[d.get("n")] = ahora
    return d


def _hash_costos(username):
    if not os.path.exists(COSTOS_DB):
        return None
    try:
        c = sqlite3.connect(f"file:{COSTOS_DB}?mode=ro", uri=True)
        r = c.execute("SELECT password, nombre, role FROM users WHERE username=?", (username,)).fetchone()
        c.close()
        return r
    except Exception:
        return None


def _pagina_error(base, msg):
    return (f"""<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>No se pudo entrar</title><body style="font-family:system-ui,Arial;background:#f4f7f7;color:#1d2b2a;display:grid;place-items:center;min-height:100vh;margin:0">
<div style="background:#fff;border-radius:14px;padding:28px;max-width:420px;box-shadow:0 4px 20px #0001;text-align:center">
<h2 style="margin-top:0;color:#178a80">No se pudo entrar</h2><p>{msg}</p>
<p><a href="{base}" style="color:#178a80">Entrar con usuario y clave</a> · <a href="/portal/" style="color:#178a80">Volver al portal</a></p></div>""", 403)


def instalar(G, taller):
    """G = globals() del taller. taller = 'costos' | 'activos1' | 'activos2'."""
    app = G["app"]
    db = G["db"]
    tipo = taller
    carpeta = os.path.basename(os.path.dirname(os.path.abspath(G.get("__file__") or "")))
    if carpeta.startswith("t_"):  # taller creado desde el portal: tiene su propio pase
        taller = carpeta

    def entrar_costos(us):
        con = db()
        r = con.execute("SELECT id FROM users WHERE username=?", (us,)).fetchone()
        if not r and taller != "costos":
            hc = _hash_costos(us)  # taller nuevo tipo Costos: llega con el usuario del Taller de Costos
            if hc:
                cur = con.execute("INSERT INTO users(username, nombre, password, role, company_id, created_at) VALUES(?,?,?,?,?,?)",
                                  (us, hc[1] or us, hc[0], "instructor" if hc[2] == "instructor" else "aprendiz", None, G["now"]()))
                con.commit()
                r = {"id": cur.lastrowid}
        if not r:
            return "Su usuario no existe en este taller."
        session.clear()
        session.permanent = True
        session["uid"] = r["id"]
        return None

    def entrar_activos(us):
        con = db()
        r = con.execute("SELECT * FROM users WHERE username=?", (us,)).fetchone()
        if not r:
            hc = _hash_costos(us)
            if not hc:
                return "Su usuario todavía no está en este taller. Pídale al instructor que lo cree."
            rol = "instructor" if hc[2] == "instructor" else "aprendiz"
            cur = con.execute("INSERT INTO users(username,nombre,pw,role,empresa_id,cargo,creado) VALUES(?,?,?,?,?,?,?)",
                              (us, hc[1] or us, hc[0], rol, None, None if rol == "instructor" else "auxiliar", G["ahora"]()))
            con.commit()
            r = con.execute("SELECT * FROM users WHERE id=?", (cur.lastrowid,)).fetchone()
        if not r["activo"]:
            return "Este usuario está desactivado en este taller. Hable con el instructor."
        if r["role"] != "instructor" and r["empresa_id"]:
            e = con.execute("SELECT activa FROM empresas WHERE id=?", (r["empresa_id"],)).fetchone()
            if e and not e["activa"]:
                return "La empresa de este usuario está cerrada. Hable con el instructor."
        session.clear()
        session.permanent = True
        session["uid"] = r["id"]
        con.execute("UPDATE users SET ultimo=? WHERE id=?", (G["ahora"](), r["id"]))
        con.commit()
        return None

    entrar = entrar_costos if tipo == "costos" else entrar_activos

    @app.get("/sso", endpoint="portal_sso_entrar")
    def _sso():
        base = request.script_root + "/"
        d = leer_pase(taller, request.args.get("t") or "")
        if not d:
            return _pagina_error(base, "El enlace ya se usó o venció. Vuelva al portal y entre otra vez.")
        msg = entrar(d["u"])
        if msg:
            return _pagina_error(base, msg)
        return redirect(base)

    @app.get("/ir_portal", endpoint="portal_sso_volver")
    def _volver():
        uid = session.get("corrige_uid") or session.get("uid")
        r = db().execute("SELECT username FROM users WHERE id=?", (uid,)).fetchone() if uid else None
        if not r:
            return redirect("/portal/")
        return redirect("/portal/sso?t=" + crear_pase("portal", r["username"], taller))

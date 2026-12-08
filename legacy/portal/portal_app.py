"""Portal de talleres (kiper.pythonanywhere.com/portal).

Una sola entrada para el instructor y los aprendices: se inicia sesión una vez, se escoge el
taller y se entra sin volver a escribir la clave. Cada taller sigue siendo la misma aplicación
de siempre, con su propia base de datos; el portal solo LEE esas bases (modo solo lectura) y
guarda lo suyo (nombres de las tarjetas, orden, enlaces) en /home/kiper/portal/data/portal.db.
"""
import os
import sqlite3
import sys
from datetime import datetime, timedelta, timezone
from functools import wraps

from flask import Flask, g, jsonify, redirect, request, send_from_directory, session
from werkzeug.security import check_password_hash

AQUI = os.path.dirname(os.path.abspath(__file__))
RAIZ = os.path.dirname(AQUI)  # /home/kiper
DATA = os.path.join(AQUI, "data")
DB = os.path.join(DATA, "portal.db")
VERSION = "1.0"

sys.path.insert(0, AQUI)
import portal_sso  # noqa: E402  (mismo archivo que va en cada taller)
import montador  # noqa: E402

# Talleres que ya existen. ruta = donde está montado; db = su base (solo lectura desde aquí).
BASE = [
    {"id": "costos", "nombre": "Costos II", "ruta": "/", "tipo": "costos",
     "desc": "Estado de costos: procesos, pedidos, estándar y ABC por Grupo Colaborativo.",
     "db": os.path.join(RAIZ, "taller_costos", "data", "taller.db"), "campo_pw": "password", "color": "#178a80"},
    {"id": "activos1", "nombre": "Activos I", "ruta": "/activos/", "tipo": "activos1",
     "desc": "Sistema contable: ventas, POS, caja, bancos, arqueo y conciliación bancaria.",
     "db": os.path.join(RAIZ, "activos1", "data", "activos.db"), "campo_pw": "pw", "color": "#2f6fb0"},
    {"id": "activos2", "nombre": "Activos II", "ruta": "/activos2/", "tipo": "activos2",
     "desc": "Inventarios con kárdex, propiedad, planta y equipo y depreciación.",
     "db": os.path.join(RAIZ, "activos2", "data", "taller_a2.db"), "campo_pw": "pw", "color": "#8a5a17"},
]
BASE_TIPO = {t["tipo"]: t for t in BASE}
NOMBRE_DB = {"costos": "taller.db", "activos1": "activos.db", "activos2": "taller_a2.db"}
NOMBRE_TIPO = {"costos": "Costos (estado de costos)", "activos1": "Sistema contable (como Activos I)",
               "activos2": "Inventarios y activos fijos (como Activos II)"}


def copias():
    """Talleres creados desde el portal (registro en data/copias.json)."""
    out = []
    for slug, c in montador.leer_registro().items():
        b = BASE_TIPO.get(c.get("tipo"))
        if not b:
            continue
        out.append({"id": "t_" + slug, "slug": slug, "nombre": c.get("nombre") or slug, "ruta": "/t/" + slug + "/",
                    "tipo": c["tipo"], "desc": "", "color": b["color"], "campo_pw": b["campo_pw"], "copia": True,
                    "activo": c.get("activo", True), "creado": c.get("creado", ""),
                    "db": os.path.join(montador.carpeta_de(slug), "data", NOMBRE_DB[c["tipo"]])})
    return out


def todos(incluir_archivados=False):
    return BASE + [c for c in copias() if incluir_archivados or c["activo"]]


def por_id(tid, incluir_archivados=False):
    return next((t for t in todos(incluir_archivados) if t["id"] == tid), None)


POR_ID = {t["id"]: t for t in BASE}


def _secreto():
    os.makedirs(DATA, exist_ok=True)
    p = os.path.join(DATA, "sesion.key")
    if not os.path.exists(p):
        import secrets
        with open(p, "w") as f:
            f.write(secrets.token_hex(32))
    with open(p) as f:
        return f.read().strip()


app = Flask(__name__, static_folder=os.path.join(AQUI, "static"), static_url_path="/static")
app.json.sort_keys = False
app.config.update(
    SECRET_KEY=_secreto(),
    SESSION_COOKIE_NAME="portal_sesion",
    SESSION_COOKIE_SAMESITE="Lax",
    SESSION_COOKIE_HTTPONLY=True,
    PERMANENT_SESSION_LIFETIME=timedelta(days=14),
)


def ahora():
    return datetime.now(timezone(timedelta(hours=-5))).strftime("%Y-%m-%d %H:%M")


def db():
    if "db" not in g:
        os.makedirs(DATA, exist_ok=True)
        g.db = sqlite3.connect(DB, timeout=15)
        g.db.row_factory = sqlite3.Row
        g.db.executescript("""
        CREATE TABLE IF NOT EXISTS tarjetas (
          id TEXT PRIMARY KEY, nombre TEXT, descr TEXT, color TEXT, visible INTEGER DEFAULT 1,
          orden INTEGER DEFAULT 0, tipo TEXT DEFAULT 'taller', url TEXT, creado TEXT);
        CREATE TABLE IF NOT EXISTS entradas (username TEXT, taller TEXT, cuando TEXT);
        """)
    return g.db


@app.teardown_appcontext
def _cerrar(exc):
    c = g.pop("db", None)
    if c:
        c.close()


def leer(t, sql, args=()):
    """Consulta de solo lectura a la base de un taller."""
    if not os.path.exists(t["db"]):
        return []
    try:
        c = sqlite3.connect(f"file:{t['db']}?mode=ro", uri=True, timeout=10)
        c.row_factory = sqlite3.Row
        r = c.execute(sql, args).fetchall()
        c.close()
        return r
    except Exception:
        return []


def fila_usuario(t, us):
    r = leer(t, f"SELECT * FROM users WHERE username=?", (us,))
    return dict(r[0]) if r else None


def err(m, c=400):
    return jsonify({"error": m}), c


# ---------------------------------------------------------------- quién es y a qué talleres puede entrar
def registrado(f):
    """Aprendiz registrado en un taller = tiene su empresa ahí (Activos: empresa_id; Costos: company_id)."""
    return bool(f.get("empresa_id") or f.get("company_id"))


def acceso(us, verificados):
    """Para cada taller dice si el usuario puede entrar sin volver a escribir la clave.
    verificados = talleres donde ya se comprobó su clave (o de donde llegó con sesión abierta).
    Reglas (las mismas del inicio de sesión de cada taller):
      - su clave se comprobó en ese taller, o la clave guardada es la misma de un taller comprobado;
      - el instructor de Costos entra a Activos I y II con su misma clave;
      - un aprendiz de Costos que aún no está en Activos I/II queda creado al entrar."""
    lista = todos()
    campo = {t["id"]: t["campo_pw"] for t in lista}
    filas = {t["id"]: fila_usuario(t, us) for t in lista}
    hashes = {tid: (f or {}).get(campo[tid]) for tid, f in filas.items()}
    ok_hash = {hashes[v] for v in verificados if hashes.get(v)}
    costos_ok = "costos" in verificados and filas.get("costos")
    # instructor comprobado en algún taller: entra a los demás donde su mismo usuario también es instructor
    instr_ok = any((filas.get(v) or {}).get("role") == "instructor" for v in verificados)
    out = {}
    for t in lista:
        f = filas[t["id"]]
        if f is None:
            # 2026-11-29: solo el instructor estrena un taller desde el portal; el aprendiz solo ve donde está registrado
            out[t["id"]] = bool(instr_ok and ((costos_ok and t["id"] != "costos") or t.get("copia")))
            continue
        if f.get("activo", 1) == 0:
            out[t["id"]] = False
            continue
        if f.get("role") != "instructor" and not registrado(f):
            out[t["id"]] = False
            continue
        out[t["id"]] = (t["id"] in verificados or hashes[t["id"]] in ok_hash
                        or bool(instr_ok and f.get("role") == "instructor"))
    return out, filas


def yo():
    us = session.get("us")
    if not us:
        return None
    if "yo" not in g:
        ver = set(session.get("ver") or [])
        acc, filas = acceso(us, ver)
        inst = any((f or {}).get("role") == "instructor" and acc.get(tid) for tid, f in filas.items())
        nombre = next((f.get("nombre") for f in filas.values() if f and f.get("nombre")), us)
        g.yo = {"username": us, "nombre": nombre, "instructor": inst, "acceso": acc, "filas": filas}
    return g.yo


def login_req(f):
    @wraps(f)
    def w(*a, **k):
        if not yo():
            return err("Inicie sesión", 401)
        return f(*a, **k)
    return w


def instr_req(f):
    @wraps(f)
    def w(*a, **k):
        u = yo()
        if not u:
            return err("Inicie sesión", 401)
        if not u["instructor"]:
            return err("Solo el instructor", 403)
        return f(*a, **k)
    return w


# ---------------------------------------------------------------- páginas
@app.route("/")
def index():
    with open(os.path.join(AQUI, "static", "index.html"), encoding="utf-8") as f:
        html = f.read()
    return html.replace("__V__", VERSION), 200, {"Cache-Control": "no-store"}


@app.post("/api/login")
def api_login():
    d = request.get_json(force=True)
    us = (d.get("username") or "").strip().lower()
    pw = d.get("password") or ""
    if not us or not pw:
        return err("Escriba usuario y clave")
    ver = []
    for t in BASE:
        f = fila_usuario(t, us)
        if f and f.get(t["campo_pw"]) and check_password_hash(f[t["campo_pw"]], pw):
            ver.append(t["id"])
            try:  # el instructor podrá ver la clave actual del aprendiz en ese taller
                import clave_visible
                clave_visible.guardar_directo(t["db"], us, pw, t["campo_pw"])
            except Exception as _e:
                print("clave_visible:", _e)
    if not ver:
        return err("Usuario o clave incorrectos", 401)
    session.clear()
    session.permanent = True
    session["us"] = us
    session["ver"] = ver
    return jsonify({"ok": True})


@app.post("/api/salir")
def api_salir():
    session.clear()
    return jsonify({"ok": True})


@app.get("/sso")
def sso():
    """Llega desde un taller (botón «Mis talleres») con un pase firmado."""
    d = portal_sso.leer_pase("portal", request.args.get("t") or "")
    if d:
        ver = set(session.get("ver") or []) if session.get("us") == d["u"] else set()
        if por_id(d.get("t") or ""):
            ver.add(d["t"])
        session.clear()
        session.permanent = True
        session["us"] = d["u"]
        session["ver"] = sorted(ver)
    return redirect(request.script_root + "/")


def tarjetas_cfg():
    return {r["id"]: dict(r) for r in db().execute("SELECT * FROM tarjetas")}


def resumen(t):
    """Cifras rápidas para el instructor (solo lectura)."""
    hace7 = (datetime.now(timezone(timedelta(hours=-5))) - timedelta(days=7)).strftime("%Y-%m-%d")
    if t["tipo"] == "costos":
        a = leer(t, "SELECT COUNT(*) FROM users WHERE role!='instructor'")
        e = leer(t, "SELECT COUNT(*) FROM companies")
        return {"aprendices": a[0][0] if a else 0, "empresas": e[0][0] if e else 0}
    a = leer(t, "SELECT COUNT(*), SUM(CASE WHEN ultimo>=? THEN 1 ELSE 0 END) FROM users WHERE role!='instructor' AND activo=1", (hace7,))
    e = leer(t, "SELECT COUNT(*) FROM empresas WHERE grupo_id IS NULL AND activa=1 AND COALESCE(ejercicio_id,0)=0")
    if not e:
        e = leer(t, "SELECT COUNT(*) FROM empresas WHERE grupo_id IS NULL AND activa=1")
    return {"aprendices": a[0][0] if a else 0, "activos7": (a[0][1] or 0) if a else 0, "empresas": e[0][0] if e else 0}


@app.get("/api/estado")
def api_estado():
    u = yo()
    if not u:
        return jsonify({"usuario": None, "version": VERSION})
    cfg = tarjetas_cfg()
    out = []
    for i, t in enumerate(todos(u["instructor"])):
        c = cfg.get(t["id"], {})
        visible = c.get("visible", 1)
        if not u["instructor"] and not visible:
            continue
        fila = u["filas"].get(t["id"])
        if not u["instructor"] and not u["acceso"].get(t["id"]):
            continue  # 2026-11-29: el aprendiz solo ve el taller donde está registrado
        x = {"id": t["id"], "tipo": "taller", "nombre": c.get("nombre") or t["nombre"], "desc": c.get("descr") or t["desc"],
             "color": c.get("color") or t["color"], "visible": visible, "orden": c.get("orden", i),
             "ruta": t["ruta"], "puede": u["acceso"].get(t["id"]), "esta": bool(fila),
             "rol": (fila or {}).get("role"), "copia": bool(t.get("copia")), "activo": t.get("activo", True),
             "tipo_taller": t["tipo"], "creado": t.get("creado", "")}
        if t.get("copia") and not t["activo"]:
            if not u["instructor"]:
                continue
            x["puede"] = False
        if u["instructor"] and t.get("activo", True):
            x["resumen"] = resumen(t)
        out.append(x)
    for c in cfg.values():
        if c["tipo"] == "enlace" and u["instructor"]:  # enlaces solo para el instructor (2026-11-29)
            out.append({"id": c["id"], "tipo": "enlace", "nombre": c["nombre"], "desc": c["descr"] or "", "url": c["url"],
                        "color": c["color"] or "#5b6b6a", "visible": c["visible"], "orden": c["orden"]})
    out.sort(key=lambda x: (x["orden"], x["nombre"]))
    return jsonify({"usuario": {"username": u["username"], "nombre": u["nombre"], "instructor": u["instructor"]},
                    "talleres": out, "tipos": NOMBRE_TIPO if u["instructor"] else {}, "version": VERSION})


@app.get("/ir/<tid>")
def ir(tid):
    u = yo()
    t = por_id(tid)
    if not t:
        return redirect(request.script_root + "/")
    if u and not u["instructor"]:
        c = db().execute("SELECT visible FROM tarjetas WHERE id=?", (tid,)).fetchone()
        if c and not c["visible"]:
            return redirect(request.script_root + "/")
    if not u or not u["acceso"].get(tid):
        return redirect(t["ruta"])  # que entre con la clave de ese taller
    db().execute("INSERT INTO entradas(username, taller, cuando) VALUES(?,?,?)", (u["username"], tid, ahora()))
    db().commit()
    return redirect(t["ruta"].rstrip("/") + "/sso?t=" + portal_sso.crear_pase(tid, u["username"]))


# ---------------------------------------------------------------- instructor: arreglar las tarjetas
@app.post("/api/tarjeta")
@instr_req
def api_tarjeta():
    d = request.get_json(force=True)
    tid = (d.get("id") or "").strip()
    nombre = (d.get("nombre") or "").strip()[:80]
    if not nombre:
        return err("Escriba el nombre")
    con = db()
    es_taller = bool(por_id(tid, True))
    if es_taller or con.execute("SELECT 1 FROM tarjetas WHERE id=?", (tid,)).fetchone():
        if not con.execute("SELECT 1 FROM tarjetas WHERE id=?", (tid,)).fetchone():
            ids = [t["id"] for t in todos(True)]
            con.execute("INSERT INTO tarjetas(id, tipo, orden, creado) VALUES(?,?,?,?)",
                        (tid, "taller", ids.index(tid), ahora()))
        con.execute("UPDATE tarjetas SET nombre=?, descr=?, color=?, visible=?, url=COALESCE(?, url) WHERE id=?",
                    (nombre, (d.get("desc") or "").strip()[:300], d.get("color") or None, 1 if d.get("visible", True) else 0,
                     (d.get("url") or None) if not es_taller else None, tid))
        if tid.startswith("t_"):
            cambiar_registro(tid[2:], nombre=nombre)
    else:  # enlace nuevo (Drive, guía, formulario, etc.)
        url = (d.get("url") or "").strip()
        if not url.startswith(("http://", "https://")):
            return err("El enlace debe empezar por https://")
        n = con.execute("SELECT COALESCE(MAX(orden), 10) + 1 FROM tarjetas").fetchone()[0]
        import secrets
        con.execute("INSERT INTO tarjetas(id, nombre, descr, color, visible, orden, tipo, url, creado) VALUES(?,?,?,?,?,?,?,?,?)",
                    ("e" + secrets.token_hex(4), nombre, (d.get("desc") or "").strip()[:300], d.get("color") or "#5b6b6a",
                     1 if d.get("visible", True) else 0, max(n, len(BASE)), "enlace", url, ahora()))
    con.commit()
    return jsonify({"ok": True})


@app.post("/api/orden")
@instr_req
def api_orden():
    ids = request.get_json(force=True).get("ids") or []
    con = db()
    for i, tid in enumerate(ids):
        if por_id(tid, True) and not con.execute("SELECT 1 FROM tarjetas WHERE id=?", (tid,)).fetchone():
            con.execute("INSERT INTO tarjetas(id, tipo, creado) VALUES(?,?,?)", (tid, "taller", ahora()))
        con.execute("UPDATE tarjetas SET orden=? WHERE id=?", (i, tid))
    con.commit()
    return jsonify({"ok": True})


@app.post("/api/tarjeta/<tid>/borrar")
@instr_req
def api_borrar(tid):
    if por_id(tid, True):
        return err("Los talleres no se borran desde aquí; puede ocultarlos o archivarlos.")
    db().execute("DELETE FROM tarjetas WHERE id=? AND tipo='enlace'", (tid,))
    db().commit()
    return jsonify({"ok": True})


@app.get("/api/entradas")
@instr_req
def api_entradas():
    r = db().execute("SELECT username, taller, cuando FROM entradas ORDER BY rowid DESC LIMIT 60").fetchall()
    return jsonify([dict(x) for x in r])


# ---------------------------------------------------------------- instructor: crear talleres nuevos (copia vacía de un tipo)
import json  # noqa: E402
import re  # noqa: E402
import unicodedata  # noqa: E402
import threading  # noqa: E402

_lock_reg = threading.Lock()


def guardar_registro(reg):
    os.makedirs(DATA, exist_ok=True)
    tmp = montador.REGISTRO + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(reg, f, ensure_ascii=False, indent=1)
    os.replace(tmp, montador.REGISTRO)


def cambiar_registro(slug, **campos):
    with _lock_reg:
        reg = montador.leer_registro()
        if slug in reg:
            reg[slug].update(campos)
            guardar_registro(reg)


def hacer_slug(nombre):
    s = unicodedata.normalize("NFKD", nombre).encode("ascii", "ignore").decode().lower()
    s = re.sub(r"[^a-z0-9]+", "_", s).strip("_")[:24].strip("_") or "taller"
    return s


@app.post("/api/crear")
@instr_req
def api_crear():
    d = request.get_json(force=True)
    tipo = d.get("tipo")
    nombre = (d.get("nombre") or "").strip()[:80]
    if tipo not in montador.TIPOS:
        return err("Escoja el tipo de taller")
    if len(nombre) < 3:
        return err("Escriba un nombre de 3 letras o más")
    with _lock_reg:
        reg = montador.leer_registro()
        base = hacer_slug(d.get("direccion") or nombre)
        slug, n = base, 2
        while slug in reg or os.path.lexists(montador.carpeta_de(slug)):
            slug, n = f"{base}_{n}", n + 1
        montador.sincronizar(slug, tipo)
        reg[slug] = {"tipo": tipo, "nombre": nombre, "creado": ahora(), "por": yo()["username"], "activo": True}
        guardar_registro(reg)
    tid = "t_" + slug
    con = db()
    orden = con.execute("SELECT COALESCE(MAX(orden), 0) + 1 FROM tarjetas").fetchone()[0]
    con.execute("INSERT OR REPLACE INTO tarjetas(id, nombre, descr, color, visible, orden, tipo, url, creado) VALUES(?,?,?,?,?,?,?,?,?)",
                (tid, nombre, (d.get("desc") or "").strip()[:300], d.get("color") or BASE_TIPO[tipo]["color"],
                 1 if d.get("visible", True) else 0, max(orden, len(todos(True))), "taller", None, ahora()))
    con.commit()
    return jsonify({"ok": True, "id": tid, "ruta": "/t/" + slug + "/"})


@app.post("/api/archivar/<tid>")
@instr_req
def api_archivar(tid):
    if not tid.startswith("t_") or not por_id(tid, True):
        return err("Solo se archivan los talleres creados desde el portal")
    activo = bool(request.get_json(force=True).get("activo"))
    cambiar_registro(tid[2:], activo=activo)
    return jsonify({"ok": True})


# ---------------------------------------------------------------- 2026-12-06: eliminar un taller creado (borra todo)
import shutil  # noqa: E402
import time  # noqa: E402

PAPELERA = os.path.join(DATA, "papelera")


def _limpiar_papelera(dias=7):
    try:
        for n in os.listdir(PAPELERA):
            p = os.path.join(PAPELERA, n)
            if time.time() - os.path.getmtime(p) > dias * 86400:
                shutil.rmtree(p, ignore_errors=True)
    except OSError:
        pass


@app.post("/api/eliminar/<tid>")
@instr_req
def api_eliminar(tid):
    """Borra un taller creado desde el portal: su carpeta /home/kiper/t_<slug> (datos propios + enlaces al código),
    su registro y su tarjeta. Los talleres originales (Costos, Activos I, Activos II) no se pueden borrar.
    Se guarda una copia de sus datos 7 días en portal/data/papelera/."""
    t = por_id(tid, True)
    if not tid.startswith("t_") or not t or not t.get("copia"):
        return err("Solo se pueden eliminar los talleres creados desde el portal")
    if not (request.get_json(force=True) or {}).get("confirmar"):
        return err("Falta confirmar")
    slug = tid[2:]
    if not re.fullmatch(r"[a-z0-9][a-z0-9_-]*", slug):
        return err("Nombre de taller no válido")
    carpeta = montador.carpeta_de(slug)
    if os.path.dirname(os.path.realpath(carpeta)) != montador.RAIZ or os.path.islink(carpeta):
        return err("No se pudo ubicar la carpeta del taller")
    with _lock_reg:
        reg = montador.leer_registro()
        reg.pop(slug, None)
        guardar_registro(reg)
    con = db()
    con.execute("DELETE FROM tarjetas WHERE id=?", (tid,))
    con.commit()
    os.makedirs(PAPELERA, exist_ok=True)
    _limpiar_papelera()
    datos = os.path.join(carpeta, "data")
    if os.path.isdir(datos) and not os.path.islink(datos):
        shutil.move(datos, os.path.join(PAPELERA, f"{slug}_{datetime.now().strftime('%Y%m%d_%H%M%S')}"))
    if os.path.isdir(carpeta):
        # dentro solo hay enlaces al código original: se quitan los enlaces, nunca lo que apuntan
        for n in os.listdir(carpeta):
            p = os.path.join(carpeta, n)
            if os.path.islink(p) or os.path.isfile(p):
                os.unlink(p)
            else:
                shutil.rmtree(p, ignore_errors=True)
        try:
            os.rmdir(carpeta)
        except OSError:
            pass
    return jsonify({"ok": True})

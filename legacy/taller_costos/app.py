"""
Taller de Costos II - SENA
Plataforma web para desarrollar el taller de costeo por grupos (empresas).

Ejecutar en local:   python app.py      (abre http://localhost:5000)
Requisitos:          pip install flask
"""
import json
import os
import re
import zipfile
import xml.etree.ElementTree as ET
import secrets
import sqlite3
import uuid
from datetime import datetime, timezone, timedelta
from functools import wraps

from flask import Flask, g, jsonify, request, send_from_directory, session, abort
from werkzeug.security import generate_password_hash, check_password_hash

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DATA_DIR = os.environ.get("TALLER_DATA_DIR", os.path.join(BASE_DIR, "data"))
DB_PATH = os.path.join(DATA_DIR, "taller.db")
UPLOAD_DIR = os.path.join(DATA_DIR, "imagenes")
os.makedirs(UPLOAD_DIR, exist_ok=True)

TIPOS = {
    "fabrica": "Mi Fábrica (proyecto del curso)",
    "estado": "Elementos y estado de costos",
    "procesos": "Costos por procesos",
    "pedidos": "Órdenes de trabajo (pedidos)",
    "estandar": "Costo estándar",
    "abc": "Costeo ABC",
}
EXT_IMG = {"png", "jpg", "jpeg", "gif", "webp"}


def _secret_key():
    env = os.environ.get("TALLER_SECRET")
    if env:
        return env
    path = os.path.join(DATA_DIR, "secret.key")
    if not os.path.exists(path):
        with open(path, "w") as f:
            f.write(secrets.token_hex(32))
    with open(path) as f:
        return f.read().strip()


app = Flask(__name__, static_folder="static", static_url_path="/static")
app.json.sort_keys = False
app.config.update(
    SECRET_KEY=_secret_key(),
    MAX_CONTENT_LENGTH=8 * 1024 * 1024,
    PERMANENT_SESSION_LIFETIME=timedelta(days=14),
    SESSION_COOKIE_SAMESITE="Lax",
)

SCHEMA = """
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT UNIQUE NOT NULL,
  nombre TEXT NOT NULL,
  password TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'aprendiz',
  company_id INTEGER,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS companies (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nombre TEXT NOT NULL,
  grupo TEXT DEFAULT '',
  producto TEXT DEFAULT '',
  descripcion TEXT DEFAULT '',
  codigo TEXT UNIQUE NOT NULL,
  galeria INTEGER DEFAULT 0,
  created_by INTEGER,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS exercises (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  company_id INTEGER NOT NULL,
  tipo TEXT NOT NULL,
  titulo TEXT NOT NULL,
  data TEXT NOT NULL DEFAULT '{}',
  version INTEGER NOT NULL DEFAULT 1,
  created_by INTEGER,
  created_at TEXT NOT NULL,
  updated_by INTEGER,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS images (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  company_id INTEGER NOT NULL,
  exercise_id INTEGER,
  filename TEXT NOT NULL,
  titulo TEXT DEFAULT '',
  user_id INTEGER,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  company_id INTEGER,
  exercise_id INTEGER,
  user_id INTEGER,
  user_nombre TEXT,
  accion TEXT NOT NULL,
  detalle TEXT DEFAULT '',
  snapshot TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS settings (
  clave TEXT PRIMARY KEY,
  valor TEXT
);
CREATE TABLE IF NOT EXISTS respuestas (
  exercise_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  data TEXT NOT NULL DEFAULT '{}',
  correctas INTEGER NOT NULL DEFAULT 0,
  total INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (exercise_id, user_id)
);
CREATE TABLE IF NOT EXISTS banco (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tipo TEXT NOT NULL,
  titulo TEXT NOT NULL,
  descripcion TEXT DEFAULT '',
  data TEXT NOT NULL DEFAULT '{}',
  created_by INTEGER,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS claves (
  company_id INTEGER NOT NULL,
  ref TEXT NOT NULL,
  data TEXT NOT NULL DEFAULT '{}',
  fuente TEXT DEFAULT '',
  updated_at TEXT NOT NULL,
  PRIMARY KEY (company_id, ref)
);
CREATE INDEX IF NOT EXISTS idx_hist_company ON history(company_id, id);
CREATE INDEX IF NOT EXISTS idx_hist_ex ON history(exercise_id, id);
"""


def now():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def db():
    if "db" not in g:
        g.db = sqlite3.connect(DB_PATH)
        g.db.row_factory = sqlite3.Row
        g.db.execute("PRAGMA foreign_keys = ON")
    return g.db


@app.teardown_appcontext
def close_db(exc):
    conn = g.pop("db", None)
    if conn is not None:
        conn.close()


def init_db():
    conn = sqlite3.connect(DB_PATH)
    conn.executescript(SCHEMA)
    cols = {r[1] for r in conn.execute("PRAGMA table_info(companies)")}
    if "ficha" not in cols:
        conn.execute("ALTER TABLE companies ADD COLUMN ficha TEXT DEFAULT '{}'")
    if "logo" not in cols:
        conn.execute("ALTER TABLE companies ADD COLUMN logo TEXT DEFAULT ''")
    if "liberado" not in cols:
        conn.execute("ALTER TABLE companies ADD COLUMN liberado INTEGER DEFAULT 0")
    conn.execute("INSERT OR IGNORE INTO settings(clave, valor) VALUES('modo', 'abierto')")
    # v8.1: al instalar, los resultados quedan ocultos (el instructor los libera por empresa)
    if not conn.execute("SELECT 1 FROM settings WHERE clave='v81_ocultos'").fetchone():
        conn.execute("INSERT OR REPLACE INTO settings(clave, valor) VALUES('resultados', 'ocultos')")
        conn.execute("INSERT OR REPLACE INTO settings(clave, valor) VALUES('v81_ocultos', '1')")
    conn.commit()
    conn.close()


init_db()


def rows(cur):
    return [dict(r) for r in cur.fetchall()]


VERSION = "12.16"  # versión instalada (se ve en /api/estado)


def setting(clave, default=None):
    r = db().execute("SELECT valor FROM settings WHERE clave=?", (clave,)).fetchone()
    return r["valor"] if r else default


# ---------------------------------------------------------------- auth helpers
def current_user():
    uid = session.get("uid")
    if not uid:
        return None
    if "user" not in g:
        r = db().execute("SELECT id, username, nombre, role, company_id FROM users WHERE id=?", (uid,)).fetchone()
        g.user = dict(r) if r else None
        if g.user and session.get("corrige_uid"):
            ins = db().execute("SELECT nombre FROM users WHERE id=? AND role='instructor'", (session["corrige_uid"],)).fetchone()
            g.user["corrige"] = ins["nombre"] if ins else "Instructor"
    return g.user


def corrigiendo():
    """El instructor entró a la cuenta de un aprendiz para corregir."""
    return bool(session.get("corrige_uid"))


def login_required(f):
    @wraps(f)
    def wrapper(*a, **kw):
        if not current_user():
            return jsonify(error="Debes iniciar sesión."), 401
        return f(*a, **kw)
    return wrapper


def instructor_required(f):
    @wraps(f)
    def wrapper(*a, **kw):
        u = current_user()
        if not u:
            return jsonify(error="Debes iniciar sesión."), 401
        if u["role"] != "instructor":
            return jsonify(error="Solo el instructor puede hacer esto."), 403
        return f(*a, **kw)
    return wrapper


def get_company(cid):
    r = db().execute("SELECT * FROM companies WHERE id=?", (cid,)).fetchone()
    if not r:
        abort(404)
    return dict(r)


def can_edit(company_id):
    u = current_user()
    return bool(u) and (u["role"] == "instructor" or u["company_id"] == company_id)


def can_view(company):
    return can_edit(company["id"]) or bool(company["galeria"])


def modo_para(c):
    """Cómo ve los resultados del sistema el usuario actual en esta empresa."""
    u = current_user()
    if u and (u["role"] == "instructor" or corrigiendo()):
        return "siempre"
    m = setting("resultados", "ocultos")
    if m == "ocultos" and c.get("liberado"):
        return "siempre"
    return m


def aprendices(cid):
    return rows(db().execute("SELECT id, nombre FROM users WHERE company_id=? AND role='aprendiz' ORDER BY nombre", (cid,)))


def avance_ejercicio(eid, cid):
    """Quién cuadró todos sus cálculos en este ejercicio (cada aprendiz con su propia cuenta)."""
    resp = {r["user_id"]: r for r in db().execute("SELECT user_id, correctas, total, updated_at FROM respuestas WHERE exercise_id=?", (eid,))}
    out = []
    for m in aprendices(cid):
        r = resp.get(m["id"])
        ok, tot = (r["correctas"], r["total"]) if r else (0, 0)
        out.append({"id": m["id"], "nombre": m["nombre"], "correctas": ok, "total": tot,
                    "cuadro": bool(tot) and ok >= tot, "updated_at": r["updated_at"] if r else None})
    return {"integrantes": out, "cuadraron": sum(1 for x in out if x["cuadro"]),
            "completo": bool(out) and all(x["cuadro"] for x in out)}


def log(company_id, accion, detalle="", exercise_id=None, snapshot=None):
    u = current_user()
    t = now()
    db().execute(
        "INSERT INTO history(company_id, exercise_id, user_id, user_nombre, accion, detalle, snapshot, created_at, updated_at)"
        " VALUES(?,?,?,?,?,?,?,?,?)",
        (company_id, exercise_id, u["id"] if u else None, (u["nombre"] + (" (corrección del instructor)" if u.get("corrige") else "")) if u else "", accion, detalle,
         snapshot, t, t),
    )


def new_code():
    alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
    while True:
        code = "".join(secrets.choice(alphabet) for _ in range(6))
        if not db().execute("SELECT 1 FROM companies WHERE codigo=?", (code,)).fetchone():
            return code


@app.errorhandler(404)
def nf(e):
    if request.path.startswith("/api/"):
        return jsonify(error="No encontrado."), 404
    return e


@app.errorhandler(413)
def too_big(e):
    return jsonify(error="El archivo es demasiado grande (máximo 8 MB)."), 413


# ---------------------------------------------------------------- páginas
@app.route("/")
def index():
    with open(os.path.join(app.static_folder, "index.html"), encoding="utf-8") as f:
        html = f.read()
    html = html.replace("__BASE__", (request.script_root or "") + "/")
    return html, 200, {"Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-cache"}


# ---------------------------------------------------------------- sesión
@app.get("/api/estado")
def estado():
    hay = db().execute("SELECT COUNT(*) c FROM users").fetchone()["c"] > 0
    u = current_user()
    ejemplo = setting("empresa_ejemplo") if u and u["role"] == "instructor" else None
    dev = {}
    if u:
        if u["role"] == "instructor":
            dev["dev_revisar"] = db().execute("SELECT COUNT(*) FROM devoluciones WHERE estado='corregido'").fetchone()[0]
        else:
            dev["por_corregir"] = db().execute("SELECT COUNT(*) FROM devoluciones WHERE user_id=? AND estado='por_corregir'", (u["id"],)).fetchone()[0]
    return jsonify(version=VERSION, instalado=hay, usuario=u, ejemplo=ejemplo, registro=setting("modo", "abierto"), tipos=TIPOS,
                   sesion=int(setting("sesion", "1") or 1), conciliacion=conciliacion_para(u), **dev)


@app.post("/api/registro")
def registro():
    d = request.get_json(force=True)
    username = (d.get("username") or "").strip().lower()
    nombre = (d.get("nombre") or "").strip()
    password = d.get("password") or ""
    if len(username) < 3 or not username.replace(".", "").replace("_", "").isalnum():
        return jsonify(error="El usuario debe tener al menos 3 letras o números (sin espacios)."), 400
    if len(nombre) < 3:
        return jsonify(error="Escribe tu nombre completo."), 400
    if len(password) < 4:
        return jsonify(error="La contraseña debe tener al menos 4 caracteres."), 400
    conn = db()
    if conn.execute("SELECT 1 FROM users WHERE username=?", (username,)).fetchone():
        return jsonify(error="Ese usuario ya existe. Elige otro."), 400
    primero = conn.execute("SELECT COUNT(*) c FROM users").fetchone()["c"] == 0
    role = "instructor" if primero else "aprendiz"
    if not primero and setting("modo", "abierto") != "abierto":
        return jsonify(error="El registro está cerrado. Pide al instructor que te cree la cuenta."), 403

    company_id = None
    codigo = (d.get("codigo") or "").strip().upper()
    if not primero and codigo:
        c = conn.execute("SELECT id FROM companies WHERE codigo=?", (codigo,)).fetchone()
        if not c:
            return jsonify(error="No existe una empresa con ese código."), 400
        company_id = c["id"]
    cur = conn.execute(
        "INSERT INTO users(username, nombre, password, role, company_id, created_at) VALUES(?,?,?,?,?,?)",
        (username, nombre, generate_password_hash(password), role, company_id, now()),
    )
    session.clear()
    session.permanent = True
    session["uid"] = cur.lastrowid
    if company_id:
        log(company_id, "se unió a la empresa", nombre)
    conn.commit()
    return jsonify(usuario=current_user())


@app.post("/api/login")
def login():
    d = request.get_json(force=True)
    username = (d.get("username") or "").strip().lower()
    r = db().execute("SELECT * FROM users WHERE username=?", (username,)).fetchone()
    if not r or not check_password_hash(r["password"], d.get("password") or ""):
        return jsonify(error="Usuario o contraseña incorrectos."), 401
    session.clear()
    session.permanent = True
    session["uid"] = r["id"]
    return jsonify(usuario=current_user())


@app.post("/api/logout")
def logout():
    session.clear()
    return jsonify(ok=True)


@app.post("/api/admin/entrar_como/<int:uid>")
@instructor_required
def entrar_como(uid):
    """Modo corrección: el instructor entra a la cuenta del aprendiz (ve y corrige lo mismo que él)."""
    a = db().execute("SELECT id, nombre, role, company_id FROM users WHERE id=?", (uid,)).fetchone()
    if not a or a["role"] == "instructor":
        return jsonify(error="Aprendiz no encontrado."), 404
    if not a["company_id"]:
        return jsonify(error="Este aprendiz todavía no tiene empresa."), 400
    yo = current_user()["id"]
    session.clear()
    session.permanent = True
    session["uid"] = a["id"]
    session["corrige_uid"] = yo
    return jsonify(ok=True, nombre=a["nombre"], company_id=a["company_id"])


@app.post("/api/corregir/salir")
def salir_correccion():
    yo, aprendiz = session.get("corrige_uid"), session.get("uid")
    if not yo:
        return jsonify(ok=True)
    session.clear()
    if db().execute("SELECT 1 FROM users WHERE id=? AND role='instructor'", (yo,)).fetchone():
        session.permanent = True
        session["uid"] = yo
    a = db().execute("SELECT company_id FROM users WHERE id=?", (aprendiz,)).fetchone()
    return jsonify(ok=True, aprendiz=aprendiz, company_id=a["company_id"] if a else None)


@app.post("/api/clave")
@login_required
def cambiar_clave():
    d = request.get_json(force=True)
    u = current_user()
    r = db().execute("SELECT password FROM users WHERE id=?", (u["id"],)).fetchone()
    if not check_password_hash(r["password"], d.get("actual") or ""):
        return jsonify(error="La contraseña actual no es correcta."), 400
    if len(d.get("nueva") or "") < 4:
        return jsonify(error="La nueva contraseña debe tener al menos 4 caracteres."), 400
    db().execute("UPDATE users SET password=? WHERE id=?", (generate_password_hash(d["nueva"]), u["id"]))
    db().commit()
    return jsonify(ok=True)


# ---------------------------------------------------------------- empresas
def company_summary(c):
    conn = db()
    c = dict(c)
    c["miembros"] = rows(conn.execute("SELECT id, nombre, username FROM users WHERE company_id=? ORDER BY nombre", (c["id"],)))
    c["ejercicios"] = conn.execute("SELECT COUNT(*) n FROM exercises WHERE company_id=?", (c["id"],)).fetchone()["n"]
    c["imagenes"] = conn.execute("SELECT COUNT(*) n FROM images WHERE company_id=?", (c["id"],)).fetchone()["n"]
    last = conn.execute("SELECT updated_at FROM history WHERE company_id=? ORDER BY updated_at DESC LIMIT 1", (c["id"],)).fetchone()
    c["ultima_actividad"] = last["updated_at"] if last else c["created_at"]
    c["puede_editar"] = can_edit(c["id"])
    if not c["puede_editar"]:
        c.pop("codigo", None)
    try:
        c["ficha"] = json.loads(c.get("ficha") or "{}") or {}
    except ValueError:
        c["ficha"] = {}
    logo = c.pop("logo", "") or ""
    c["logo_v"] = logo.rsplit("_", 1)[-1].split(".")[0] if logo else ""
    return c


@app.get("/api/empresas")
@login_required
def empresas():
    u = current_user()
    conn = db()
    if u["role"] == "instructor":
        cs = conn.execute("SELECT * FROM companies ORDER BY nombre").fetchall()
    else:
        cs = conn.execute("SELECT * FROM companies WHERE id=? OR galeria=1 ORDER BY nombre", (u["company_id"] or -1,)).fetchall()
    return jsonify([company_summary(c) for c in cs])


@app.post("/api/empresas")
@login_required
def crear_empresa():
    u = current_user()
    d = request.get_json(force=True)
    nombre = (d.get("nombre") or "").strip()
    if len(nombre) < 2:
        return jsonify(error="Escribe el nombre de la empresa."), 400
    if u["role"] != "instructor" and u["company_id"]:
        return jsonify(error="Ya perteneces a una empresa. Pide al instructor que te cambie si lo necesitas."), 400
    conn = db()
    cur = conn.execute(
        "INSERT INTO companies(nombre, grupo, producto, descripcion, codigo, created_by, created_at) VALUES(?,?,?,?,?,?,?)",
        (nombre, (d.get("grupo") or "").strip(), (d.get("producto") or "").strip(),
         (d.get("descripcion") or "").strip(), new_code(), u["id"], now()),
    )
    cid = cur.lastrowid
    if u["role"] != "instructor":
        conn.execute("UPDATE users SET company_id=? WHERE id=?", (cid, u["id"]))
    log(cid, "creó la empresa", nombre)
    conn.commit()
    return jsonify(id=cid)


@app.post("/api/empresas/unirse")
@login_required
def unirse():
    u = current_user()
    codigo = (request.get_json(force=True).get("codigo") or "").strip().upper()
    c = db().execute("SELECT * FROM companies WHERE codigo=?", (codigo,)).fetchone()
    if not c:
        return jsonify(error="No existe una empresa con ese código."), 400
    if u["role"] == "instructor":
        return jsonify(id=c["id"])
    if u["company_id"] and u["company_id"] != c["id"]:
        return jsonify(error="Ya perteneces a otra empresa. Pide al instructor que te cambie."), 400
    db().execute("UPDATE users SET company_id=? WHERE id=?", (c["id"], u["id"]))
    log(c["id"], "se unió a la empresa", u["nombre"])
    db().commit()
    return jsonify(id=c["id"])


@app.get("/api/empresas/<int:cid>")
@login_required
def empresa(cid):
    c = get_company(cid)
    if not can_view(c):
        return jsonify(error="No tienes acceso a esta empresa."), 403
    conn = db()
    out = company_summary(c)
    out["lista_ejercicios"] = rows(conn.execute(
        "SELECT e.id, e.tipo, e.titulo, e.created_at, e.updated_at, u.nombre AS actualizado_por "
        "FROM exercises e LEFT JOIN users u ON u.id = e.updated_by WHERE e.company_id=? ORDER BY e.id", (cid,)))
    refs = {}
    for r in conn.execute("SELECT id, data FROM exercises WHERE company_id=?", (cid,)):
        try:
            refs[r["id"]] = (json.loads(r["data"] or "{}") or {}).get("curso_ref")
        except ValueError:
            refs[r["id"]] = None
    for e in out["lista_ejercicios"]:
        e["curso_ref"] = refs.get(e["id"])
        if out["puede_editar"]:
            e["avance"] = avance_ejercicio(e["id"], cid)
    out["modo_resultados"] = modo_para(c)
    out["sesion"] = int(setting("sesion", "1") or 1)
    out["lista_imagenes"] = rows(conn.execute(
        "SELECT i.id, i.titulo, i.exercise_id, i.created_at, u.nombre AS subida_por "
        "FROM images i LEFT JOIN users u ON u.id = i.user_id WHERE i.company_id=? ORDER BY i.id DESC", (cid,)))
    return jsonify(out)


@app.put("/api/empresas/<int:cid>")
@login_required
def editar_empresa(cid):
    c = get_company(cid)
    if not can_edit(cid):
        return jsonify(error="No puedes editar esta empresa."), 403
    d = request.get_json(force=True)
    campos = {k: (d.get(k) if d.get(k) is not None else c[k]) for k in ("nombre", "grupo", "producto", "descripcion")}
    galeria = 1 if d.get("galeria", c["galeria"]) else 0
    try:
        ficha_ant = json.loads(c["ficha"] or "{}") or {}
    except (ValueError, IndexError, KeyError):
        ficha_ant = {}
    ficha = ficha_ant
    if isinstance(d.get("ficha"), dict):
        ficha = {str(k)[:40]: str(v)[:2000] for k, v in d["ficha"].items() if v is not None}
    db().execute("UPDATE companies SET nombre=?, grupo=?, producto=?, descripcion=?, galeria=?, ficha=? WHERE id=?",
                 (campos["nombre"], campos["grupo"], campos["producto"], campos["descripcion"], galeria,
                  json.dumps(ficha, ensure_ascii=False), cid))
    cambios = [k for k in campos if str(campos[k]) != str(c[k])]
    cambios += ["ficha: " + k for k in ficha if str(ficha.get(k, "")) != str(ficha_ant.get(k, ""))]
    if galeria != c["galeria"]:
        cambios.append("publicada en galería" if galeria else "retirada de la galería")
    log(cid, "editó los datos de la empresa", ", ".join(cambios))
    db().commit()
    return jsonify(ok=True)


@app.delete("/api/empresas/<int:cid>")
@instructor_required
def borrar_empresa(cid):
    get_company(cid)
    conn = db()
    _borrar_archivos_empresa(conn, cid)
    conn.execute("DELETE FROM images WHERE company_id=?", (cid,))
    conn.execute("DELETE FROM respuestas WHERE exercise_id IN (SELECT id FROM exercises WHERE company_id=?)", (cid,))
    conn.execute("DELETE FROM exercises WHERE company_id=?", (cid,))
    conn.execute("DELETE FROM claves WHERE company_id=?", (cid,))
    conn.execute("DELETE FROM history WHERE company_id=?", (cid,))
    conn.execute("UPDATE users SET company_id=NULL WHERE company_id=?", (cid,))
    conn.execute("DELETE FROM companies WHERE id=?", (cid,))
    if setting("empresa_ejemplo") == str(cid):
        conn.execute("DELETE FROM settings WHERE clave='empresa_ejemplo'")
    conn.commit()
    return jsonify(ok=True)


def _borrar_archivos_empresa(conn, cid, logo=True):
    for img in conn.execute("SELECT filename FROM images WHERE company_id=?", (cid,)).fetchall():
        try:
            os.remove(os.path.join(UPLOAD_DIR, img["filename"]))
        except OSError:
            pass
    if logo:
        lg = conn.execute("SELECT logo FROM companies WHERE id=?", (cid,)).fetchone()
        if lg and lg["logo"]:
            try:
                os.remove(os.path.join(UPLOAD_DIR, lg["logo"]))
            except OSError:
                pass


@app.post("/api/empresas/<int:cid>/vaciar")
@instructor_required
def vaciar_empresa(cid):
    """Deja la empresa en blanco: conserva nombre, código e integrantes; borra ejercicios, cálculos, imágenes, ficha, logo e historial."""
    c = get_company(cid)
    conn = db()
    _borrar_archivos_empresa(conn, cid)
    conn.execute("DELETE FROM images WHERE company_id=?", (cid,))
    conn.execute("DELETE FROM respuestas WHERE exercise_id IN (SELECT id FROM exercises WHERE company_id=?)", (cid,))
    conn.execute("DELETE FROM exercises WHERE company_id=?", (cid,))
    conn.execute("DELETE FROM claves WHERE company_id=?", (cid,))
    conn.execute("DELETE FROM history WHERE company_id=?", (cid,))
    conn.execute("UPDATE companies SET ficha='{}', logo='', liberado=0 WHERE id=?", (cid,))
    log(cid, "dejó la empresa en blanco", c["nombre"])
    conn.commit()
    return jsonify(ok=True)


# ---------------------------------------------------------------- leer el Excel Mi Fábrica (sin librerías extra)
_NS = {"m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}
_RID = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id"


def leer_xlsx(fileobj, max_fila=400):
    """Devuelve [(nombre_hoja, {"B6": valor, ...})] con los valores guardados en el archivo (columnas A a H)."""
    z = zipfile.ZipFile(fileobj)
    nombres = set(z.namelist())
    compartidas = []
    if "xl/sharedStrings.xml" in nombres:
        for si in ET.fromstring(z.read("xl/sharedStrings.xml")).findall("m:si", _NS):
            compartidas.append("".join(t.text or "" for t in si.iter("{%s}t" % _NS["m"])))
    wb = ET.fromstring(z.read("xl/workbook.xml"))
    rels = {}
    if "xl/_rels/workbook.xml.rels" in nombres:
        for r in ET.fromstring(z.read("xl/_rels/workbook.xml.rels")):
            rels[r.get("Id")] = r.get("Target")
    out = []
    for sh in wb.find("m:sheets", _NS):
        destino = rels.get(sh.get(_RID), "")
        destino = destino.lstrip("/")
        ruta = destino if destino.startswith("xl/") else "xl/" + destino
        if ruta not in nombres:
            continue
        celdas = {}
        for c in ET.fromstring(z.read(ruta)).iter("{%s}c" % _NS["m"]):
            ref = c.get("r") or ""
            m = re.match(r"([A-Z]+)(\d+)$", ref)
            if not m or len(m.group(1)) > 1 or m.group(1) > "H" or int(m.group(2)) > max_fila:
                continue
            t = c.get("t")
            v = c.find("m:v", _NS)
            if t == "inlineStr":
                val = "".join(x.text or "" for x in c.iter("{%s}t" % _NS["m"]))
            elif v is None or v.text is None:
                continue
            elif t == "s":
                try:
                    val = compartidas[int(v.text)]
                except (ValueError, IndexError):
                    continue
            elif t in ("str", "e"):
                val = v.text
            elif t == "b":
                val = v.text == "1"
            else:
                try:
                    f = float(v.text)
                    val = int(f) if f.is_integer() else f
                except ValueError:
                    val = v.text
            if val in ("", None):
                continue
            celdas[ref] = val
        out.append((sh.get("name"), celdas))
    return out


@app.post("/api/empresas/<int:cid>/leer_excel")
@login_required
def leer_excel(cid):
    get_company(cid)
    if not can_edit(cid):
        return jsonify(error="Solo los integrantes de la empresa pueden cargar sus avances."), 403
    f = request.files.get("archivo")
    if not f:
        return jsonify(error="No llegó ningún archivo."), 400
    if not (f.filename or "").lower().endswith((".xlsx", ".xlsm")):
        return jsonify(error="El archivo debe ser de Excel (.xlsx). Si lo tiene en .xls, ábralo en Excel y guárdelo como .xlsx."), 400
    try:
        hojas = leer_xlsx(f.stream)
    except (zipfile.BadZipFile, ET.ParseError, KeyError):
        return jsonify(error="No se pudo leer ese Excel. Ábralo en Excel, guárdelo de nuevo como .xlsx e inténtelo otra vez."), 400
    out = []
    for nombre, celdas in hojas:
        titulo = str(celdas.get("A1", ""))
        if not titulo.startswith("Mi Fábrica"):
            continue
        out.append({"hoja": nombre, "titulo": titulo, "celdas": celdas})
    if not out:
        return jsonify(error="Ese Excel no tiene hojas de «Mi Fábrica». Suban el archivo SesionN_MiFabrica que trabajaron en clase."), 400
    return jsonify(hojas=out)


# ---------------------------------------------------------------- evaluación final (banco de ejercicios del jurado)
@app.get("/api/evaluacion")
@login_required
def evaluacion():
    u = current_user()
    conn = db()
    asign = []
    q = ("SELECT e.id, e.company_id, e.tipo, e.titulo, e.updated_at, e.data, c.nombre AS empresa FROM exercises e "
         "JOIN companies c ON c.id = e.company_id WHERE e.data LIKE '%\"curso_ref\": \"evaluacion\"%'")
    args = []
    if u["role"] != "instructor":
        q += " AND e.company_id=?"
        args.append(u["company_id"] or -1)
    for r in conn.execute(q + " ORDER BY c.nombre, e.id", args).fetchall():
        try:
            ev = (json.loads(r["data"] or "{}") or {}).get("evaluacion") or {}
        except ValueError:
            ev = {}
        x = {k: r[k] for k in ("id", "company_id", "tipo", "titulo", "updated_at", "empresa")}
        x["banco"] = ev.get("banco")
        x["asignado"] = ev.get("asignado")
        if can_edit(r["company_id"]):
            x["avance"] = avance_ejercicio(r["id"], r["company_id"])
        asign.append(x)
    banco = rows(conn.execute("SELECT id, tipo, titulo, descripcion, created_at FROM banco ORDER BY tipo, id")) \
        if u["role"] == "instructor" else []
    empresas_ = rows(conn.execute("SELECT id, nombre FROM companies ORDER BY nombre")) if u["role"] == "instructor" else []
    return jsonify(asignados=asign, banco=banco, empresas=empresas_, ejemplo=setting("empresa_ejemplo") if u["role"] == "instructor" else None)


@app.get("/api/evaluacion/banco/<int:bid>")
@instructor_required
def ver_banco(bid):
    r = db().execute("SELECT * FROM banco WHERE id=?", (bid,)).fetchone()
    if not r:
        abort(404)
    r = dict(r)
    r["data"] = json.loads(r["data"] or "{}")
    return jsonify(r)


@app.post("/api/evaluacion/banco")
@instructor_required
def agregar_banco():
    d = request.get_json(force=True)
    tipo, titulo = d.get("tipo"), (d.get("titulo") or "").strip()
    if tipo not in TIPOS or tipo == "fabrica":
        return jsonify(error="Ese tipo de ejercicio no se puede usar en la evaluación."), 400
    if len(titulo) < 3:
        return jsonify(error="Escriba un título para el ejercicio."), 400
    data = d.get("data") or {}
    data.pop("manual", None)
    data.pop("notas", None)
    data.pop("evaluacion", None)
    if data.get("curso_ref"):
        data.pop("curso_ref", None)
    cur = db().execute("INSERT INTO banco(tipo, titulo, descripcion, data, created_by, created_at) VALUES(?,?,?,?,?,?)",
                       (tipo, titulo, (d.get("descripcion") or "").strip()[:500], json.dumps(data, ensure_ascii=False),
                        current_user()["id"], now()))
    db().commit()
    return jsonify(id=cur.lastrowid)


@app.delete("/api/evaluacion/banco/<int:bid>")
@instructor_required
def borrar_banco(bid):
    db().execute("DELETE FROM banco WHERE id=?", (bid,))
    db().commit()
    return jsonify(ok=True)


@app.post("/api/evaluacion/asignar")
@instructor_required
def asignar_evaluacion():
    """Crea el ejercicio elegido por el jurado en cada empresa, sin los cálculos: los aprendices lo desarrollan."""
    d = request.get_json(force=True)
    tipo, titulo = d.get("tipo"), (d.get("titulo") or "").strip()
    if tipo not in TIPOS or not titulo:
        return jsonify(error="Falta el ejercicio."), 400
    base = d.get("data") or {}
    u = current_user()
    t = now()
    conn = db()
    creados = []
    for cid in d.get("empresas") or []:
        if not conn.execute("SELECT 1 FROM companies WHERE id=?", (cid,)).fetchone():
            continue
        data = json.loads(json.dumps(base))
        data["manual"], data["notas"] = {}, {}
        data["curso_ref"] = "evaluacion"
        data["evaluacion"] = {"banco": d.get("banco"), "asignado": t}
        tit = "Evaluación · " + titulo
        cur = conn.execute("INSERT INTO exercises(company_id, tipo, titulo, data, created_by, created_at, updated_by, updated_at)"
                           " VALUES(?,?,?,?,?,?,?,?)", (cid, tipo, tit, json.dumps(data, ensure_ascii=False), u["id"], t, u["id"], t))
        log(cid, "asignó el ejercicio de evaluación", tit, cur.lastrowid)
        creados.append({"empresa": cid, "id": cur.lastrowid})
    conn.commit()
    return jsonify(creados=creados)


@app.get("/api/tablero")
@login_required
def tablero():
    """Datos del tablero de Inicio: avance de cada empresa y de cada aprendiz (sin repetir la lista de empresas)."""
    u = current_user()
    conn = db()
    ej = setting("empresa_ejemplo")
    if u["role"] == "instructor":
        cs = conn.execute("SELECT id, nombre, grupo, producto FROM companies WHERE id<>? ORDER BY nombre", (int(ej) if ej else -1,)).fetchall()
    else:
        cs = conn.execute("SELECT id, nombre, grupo, producto FROM companies WHERE id=?", (u["company_id"] or -1,)).fetchall()
    empresas_ = []
    for c in cs:
        c = dict(c)
        c["miembros"] = aprendices(c["id"])
        exs = []
        for e in conn.execute("SELECT id, tipo, titulo, data, updated_at FROM exercises WHERE company_id=? ORDER BY id", (c["id"],)).fetchall():
            try:
                ref = (json.loads(e["data"] or "{}") or {}).get("curso_ref")
            except ValueError:
                ref = None
            if e["tipo"] == "fabrica":
                ref = "fabrica"
            x = {"id": e["id"], "tipo": e["tipo"], "titulo": e["titulo"], "ref": ref, "updated_at": e["updated_at"],
                 "avance": avance_ejercicio(e["id"], c["id"])}
            exs.append(x)
        c["ejercicios"] = exs
        last = conn.execute("SELECT updated_at FROM history WHERE company_id=? ORDER BY updated_at DESC LIMIT 1", (c["id"],)).fetchone()
        c["ultima_actividad"] = last["updated_at"] if last else None
        empresas_.append(c)
    q = ("SELECT h.company_id, c.nombre AS empresa, h.exercise_id, e.titulo AS ejercicio, h.user_nombre, h.accion, h.updated_at "
         "FROM history h LEFT JOIN companies c ON c.id = h.company_id LEFT JOIN exercises e ON e.id = h.exercise_id ")
    if u["role"] == "instructor":
        act = rows(conn.execute(q + "WHERE h.company_id<>? ORDER BY h.updated_at DESC, h.id DESC LIMIT 8", (int(ej) if ej else -1,)))
    else:
        act = rows(conn.execute(q + "WHERE h.company_id=? ORDER BY h.updated_at DESC, h.id DESC LIMIT 6", (u["company_id"] or -1,)))
    sin_empresa = conn.execute("SELECT COUNT(*) n FROM users WHERE role='aprendiz' AND company_id IS NULL").fetchone()["n"] \
        if u["role"] == "instructor" else 0
    return jsonify(empresas=empresas_, actividad=act, sin_empresa=sin_empresa, sesion=int(setting("sesion", "1") or 1))


@app.get("/api/empresas/<int:cid>/historial")
@login_required
def historial(cid):
    c = get_company(cid)
    if not can_edit(cid):
        return jsonify(error="No tienes acceso al historial de esta empresa."), 403
    ex = request.args.get("ejercicio", type=int)
    q = ("SELECT h.id, h.exercise_id, h.user_nombre, h.accion, h.detalle, h.created_at, h.updated_at, "
         "h.snapshot IS NOT NULL AS tiene_version, e.titulo AS ejercicio "
         "FROM history h LEFT JOIN exercises e ON e.id = h.exercise_id WHERE h.company_id=?")
    args = [cid]
    if ex:
        q += " AND h.exercise_id=?"
        args.append(ex)
    q += " ORDER BY h.updated_at DESC, h.id DESC LIMIT 500"
    return jsonify(rows(db().execute(q, args)))


# ---------------------------------------------------------------- ejercicios
def get_exercise(eid):
    r = db().execute("SELECT * FROM exercises WHERE id=?", (eid,)).fetchone()
    if not r:
        abort(404)
    return dict(r)


@app.post("/api/empresas/<int:cid>/ejercicios")
@login_required
def crear_ejercicio(cid):
    get_company(cid)
    if not can_edit(cid):
        return jsonify(error="No puedes crear ejercicios en esta empresa."), 403
    d = request.get_json(force=True)
    tipo = d.get("tipo")
    if tipo not in TIPOS:
        return jsonify(error="Tipo de costeo no válido."), 400
    titulo = (d.get("titulo") or TIPOS[tipo]).strip()
    data = d.get("data") or {}
    u = current_user()
    t = now()
    cur = db().execute(
        "INSERT INTO exercises(company_id, tipo, titulo, data, created_by, created_at, updated_by, updated_at)"
        " VALUES(?,?,?,?,?,?,?,?)",
        (cid, tipo, titulo, json.dumps(data, ensure_ascii=False), u["id"], t, u["id"], t),
    )
    log(cid, "creó el ejercicio", f"{TIPOS[tipo]}: {titulo}", cur.lastrowid, json.dumps(data, ensure_ascii=False))
    db().commit()
    return jsonify(id=cur.lastrowid)


@app.get("/api/ejercicios/<int:eid>")
@login_required
def ejercicio(eid):
    e = get_exercise(eid)
    c = get_company(e["company_id"])
    if not can_view(c):
        return jsonify(error="No tienes acceso a este ejercicio."), 403
    e["data"] = json.loads(e["data"])
    e["empresa"] = {"id": c["id"], "nombre": c["nombre"], "grupo": c["grupo"], "producto": c["producto"]}
    e["puede_editar"] = can_edit(c["id"])
    e["modo_resultados"] = modo_para(c)
    if current_user()["role"] == "instructor":
        m = setting("resultados", "ocultos")
        e["modo_aprendiz"] = "siempre" if (m == "ocultos" and c.get("liberado")) else m
    u = current_user()
    mia = db().execute("SELECT data FROM respuestas WHERE exercise_id=? AND user_id=?", (eid, u["id"])).fetchone()
    e["mis_respuestas"] = json.loads(mia["data"]) if mia else {}
    e["avance"] = avance_ejercicio(eid, c["id"]) if can_edit(c["id"]) else None
    if e["avance"] and u["role"] == "instructor":
        todas = {r["user_id"]: json.loads(r["data"] or "{}") for r in
                 db().execute("SELECT user_id, data FROM respuestas WHERE exercise_id=?", (eid,))}
        for m in e["avance"]["integrantes"]:
            m["respuestas"] = todas.get(m["id"], {})
    e["imagenes"] = rows(db().execute("SELECT id, titulo FROM images WHERE exercise_id=? ORDER BY id", (eid,)))
    up = db().execute("SELECT nombre FROM users WHERE id=?", (e["updated_by"],)).fetchone()
    e["actualizado_por"] = up["nombre"] if up else ""
    e["integrantes"] = [r["nombre"] for r in db().execute("SELECT nombre FROM users WHERE company_id=? ORDER BY nombre", (c["id"],))]
    return jsonify(e)


_FALTA = object()


def unir_cambios(base, mio, otro):
    """Une a 3 vías: lo que YO cambié respecto a la base gana; lo que no toqué queda como lo dejó el compañero."""
    if mio == base:
        return otro
    if otro == base or otro is _FALTA:
        return mio
    if mio is _FALTA:
        return _FALTA if otro == base else otro
    if isinstance(mio, dict) and isinstance(otro, dict):
        b = base if isinstance(base, dict) else {}
        out = {}
        for k in list(otro.keys()) + [k for k in mio.keys() if k not in otro]:
            v = unir_cambios(b.get(k, _FALTA), mio.get(k, _FALTA), otro.get(k, _FALTA))
            if v is not _FALTA:
                out[k] = v
        return out
    if isinstance(mio, list) and isinstance(otro, list) and isinstance(base, list) and len(mio) == len(otro) == len(base):
        return [unir_cambios(x, y, z) for x, y, z in zip(base, mio, otro)]
    return mio


@app.put("/api/ejercicios/<int:eid>")
@login_required
def guardar_ejercicio(eid):
    e = get_exercise(eid)
    if not can_edit(e["company_id"]):
        return jsonify(error="No puedes editar este ejercicio."), 403
    d = request.get_json(force=True)
    fusion = False
    if int(d.get("version", 0)) != e["version"]:
        # v12.16: si el navegador manda la base (lo que tenía antes de sus cambios), se unen los cambios de los dos
        # compañeros en vez de perder los del que guardó de segundo.
        if not isinstance(d.get("base"), dict):
            return jsonify(error="conflicto", mensaje="Otro compañero guardó cambios en este ejercicio. Recarga para ver la última versión.",
                           version=e["version"]), 409
        try:
            actual = json.loads(e["data"] or "{}")
        except ValueError:
            actual = {}
        d["data"] = unir_cambios(d["base"], d.get("data") or {}, actual)
        fusion = True
    u = current_user()
    t = now()
    titulo = (d.get("titulo") or e["titulo"]).strip()
    data_json = json.dumps(d.get("data") or {}, ensure_ascii=False)
    conn = db()
    conn.execute("UPDATE exercises SET data=?, titulo=?, version=version+1, updated_by=?, updated_at=? WHERE id=?",
                 (data_json, titulo, u["id"], t, eid))
    seccion = (d.get("seccion") or "").strip()
    # Agrupa las ediciones seguidas del mismo usuario (10 min) en una sola línea del historial.
    last = conn.execute("SELECT * FROM history WHERE exercise_id=? ORDER BY id DESC LIMIT 1", (eid,)).fetchone()
    limite = (datetime.now(timezone.utc) - timedelta(minutes=10)).isoformat(timespec="seconds")
    if last and last["user_id"] == u["id"] and last["accion"] == "editó el ejercicio" and last["updated_at"] >= limite:
        partes = [p for p in (last["detalle"] or "").split(" · ") if p]
        for sec in seccion.split(" · "):
            if sec and sec not in partes:
                partes.append(sec)
        conn.execute("UPDATE history SET detalle=?, snapshot=?, updated_at=? WHERE id=?",
                     (" · ".join(partes), data_json, t, last["id"]))
    else:
        log(e["company_id"], "editó el ejercicio", seccion, eid, data_json)
    conn.commit()
    if fusion:
        return jsonify(version=e["version"] + 1, updated_at=t, data=d["data"], fusion=True)
    return jsonify(version=e["version"] + 1, updated_at=t)


@app.put("/api/ejercicios/<int:eid>/respuestas")
@login_required
def guardar_respuestas(eid):
    """Cada integrante guarda SUS cálculos; el conteo de correctas lo calcula el navegador con los datos actuales."""
    e = get_exercise(eid)
    if not can_edit(e["company_id"]):
        return jsonify(error="No puedes trabajar en este ejercicio."), 403
    d = request.get_json(force=True)
    u = current_user()
    data = d.get("data") if isinstance(d.get("data"), dict) else {}
    data = {str(k)[:80]: str(v)[:60] for k, v in data.items() if v not in (None, "")}
    ok, tot = int(d.get("correctas") or 0), int(d.get("total") or 0)
    conn = db()
    ant = conn.execute("SELECT correctas, total FROM respuestas WHERE exercise_id=? AND user_id=?", (eid, u["id"])).fetchone()
    conn.execute("INSERT OR REPLACE INTO respuestas(exercise_id, user_id, data, correctas, total, updated_at) VALUES(?,?,?,?,?,?)",
                 (eid, u["id"], json.dumps(data, ensure_ascii=False), ok, tot, now()))
    if u["role"] == "aprendiz" and tot and ok >= tot and not (ant and ant["total"] and ant["correctas"] >= ant["total"]):
        log(e["company_id"], "cuadró todos sus cálculos", e["titulo"], eid)
    conn.commit()
    return jsonify(ok=True, avance=avance_ejercicio(eid, e["company_id"]))


@app.put("/api/ejercicios/<int:eid>/conteos")
@instructor_required
def actualizar_conteos(eid):
    """El instructor recalcula el avance de todos con los datos actuales del ejercicio."""
    get_exercise(eid)
    d = request.get_json(force=True)
    conn = db()
    for uid, par in (d.get("conteos") or {}).items():
        conn.execute("UPDATE respuestas SET correctas=?, total=? WHERE exercise_id=? AND user_id=?",
                     (int(par[0]), int(par[1]), eid, int(uid)))
    conn.commit()
    return jsonify(ok=True)


# ---------------------------------------------------------------- v12: clave del taller y revisión por aprendiz
# La clave de un ejercicio son los DATOS CORRECTOS (como debería quedar); el navegador calcula con ellos los
# resultados correctos y compara los cálculos de cada aprendiz. Se guarda por empresa y por «ref»
# (curso_ref del ejercicio, 'fabrica', o 'ex<id>' para ejercicios sueltos), así sirve aunque el ejercicio se cree después.
@app.get("/api/empresas/<int:cid>/claves")
@instructor_required
def claves_empresa(cid):
    get_company(cid)
    out = {}
    for r in db().execute("SELECT ref, data, fuente, updated_at FROM claves WHERE company_id=?", (cid,)):
        out[r["ref"]] = {"data": json.loads(r["data"] or "{}"), "fuente": r["fuente"], "updated_at": r["updated_at"]}
    return jsonify(out)


@app.put("/api/empresas/<int:cid>/claves")
@instructor_required
def guardar_claves(cid):
    """Recibe {ref: {data, fuente}} (o {ref: null} para quitarla)."""
    get_company(cid)
    d = request.get_json(force=True) or {}
    conn = db()
    n = 0
    for ref, v in (d.get("claves") or {}).items():
        ref = str(ref)[:40]
        if not v:
            conn.execute("DELETE FROM claves WHERE company_id=? AND ref=?", (cid, ref))
            continue
        data = v.get("data") if isinstance(v.get("data"), dict) else {}
        for k in ("manual", "notas"):
            data.pop(k, None)
        conn.execute("INSERT OR REPLACE INTO claves(company_id, ref, data, fuente, updated_at) VALUES(?,?,?,?,?)",
                     (cid, ref, json.dumps(data, ensure_ascii=False), str(v.get("fuente") or "")[:200], now()))
        n += 1
    if n:
        log(cid, "cargó la clave del taller", ", ".join(str(k) for k, v in (d.get("claves") or {}).items() if v))
    conn.commit()
    return jsonify(ok=True, guardadas=n)


@app.get("/api/revision")
@instructor_required
def revision():
    """Todo lo necesario para revisar, aprendiz por aprendiz, lo que logró en cada ejercicio."""
    conn = db()
    emps = []
    for c in conn.execute("SELECT id, nombre, grupo, producto FROM companies ORDER BY nombre"):
        cid = c["id"]
        exs = []
        for e in conn.execute("SELECT id, tipo, titulo, data, updated_at FROM exercises WHERE company_id=? ORDER BY id", (cid,)):
            try:
                data = json.loads(e["data"] or "{}")
            except ValueError:
                data = {}
            exs.append({"id": e["id"], "tipo": e["tipo"], "titulo": e["titulo"], "data": data,
                        "curso_ref": data.get("curso_ref"), "updated_at": e["updated_at"]})
        ids = [x["id"] for x in exs] or [-1]
        resp = rows(conn.execute("SELECT exercise_id, user_id, data, updated_at FROM respuestas WHERE exercise_id IN (%s)"
                                 % ",".join("?" * len(ids)), ids))
        for r in resp:
            r["data"] = json.loads(r["data"] or "{}")
        cl = {r["ref"]: {"data": json.loads(r["data"] or "{}"), "fuente": r["fuente"], "updated_at": r["updated_at"]}
              for r in conn.execute("SELECT ref, data, fuente, updated_at FROM claves WHERE company_id=?", (cid,))}
        emps.append({"id": cid, "nombre": c["nombre"], "grupo": c["grupo"], "producto": c["producto"],
                     "aprendices": aprendices(cid), "ejercicios": exs, "respuestas": resp, "claves": cl})
    return jsonify(empresas=emps, sesion=int(setting("sesion", "1") or 1))


@app.put("/api/empresas/<int:cid>/liberar")
@instructor_required
def liberar_resultados(cid):
    get_company(cid)
    v = 1 if request.get_json(force=True).get("liberado") else 0
    db().execute("UPDATE companies SET liberado=? WHERE id=?", (v, cid))
    log(cid, "mostró los resultados del sistema" if v else "ocultó los resultados del sistema")
    db().commit()
    return jsonify(ok=True)


@app.delete("/api/ejercicios/<int:eid>")
@login_required
def borrar_ejercicio(eid):
    e = get_exercise(eid)
    if not can_edit(e["company_id"]):
        return jsonify(error="No puedes borrar este ejercicio."), 403
    conn = db()
    log(e["company_id"], "borró el ejercicio", f"{TIPOS.get(e['tipo'], e['tipo'])}: {e['titulo']}", None, e["data"])
    conn.execute("UPDATE images SET exercise_id=NULL WHERE exercise_id=?", (eid,))
    conn.execute("UPDATE history SET exercise_id=NULL WHERE exercise_id=?", (eid,))
    conn.execute("DELETE FROM exercises WHERE id=?", (eid,))
    conn.commit()
    return jsonify(ok=True)


@app.get("/api/historial/<int:hid>")
@login_required
def version(hid):
    h = db().execute("SELECT * FROM history WHERE id=?", (hid,)).fetchone()
    if not h or not h["snapshot"]:
        abort(404)
    if not can_edit(h["company_id"]):
        return jsonify(error="No tienes acceso."), 403
    return jsonify(id=h["id"], user_nombre=h["user_nombre"], updated_at=h["updated_at"], exercise_id=h["exercise_id"],
                   data=json.loads(h["snapshot"]))


@app.post("/api/historial/<int:hid>/restaurar")
@login_required
def restaurar(hid):
    h = db().execute("SELECT * FROM history WHERE id=?", (hid,)).fetchone()
    if not h or not h["snapshot"] or not h["exercise_id"]:
        abort(404)
    if not can_edit(h["company_id"]):
        return jsonify(error="No tienes acceso."), 403
    u = current_user()
    t = now()
    db().execute("UPDATE exercises SET data=?, version=version+1, updated_by=?, updated_at=? WHERE id=?",
                 (h["snapshot"], u["id"], t, h["exercise_id"]))
    log(h["company_id"], "restauró una versión anterior",
        f"versión de {h['user_nombre']} ({h['updated_at'][:16].replace('T', ' ')} UTC)", h["exercise_id"], h["snapshot"])
    db().commit()
    return jsonify(ok=True)


# ---------------------------------------------------------------- logo de la empresa
LOGO_MAX = 600 * 1024  # el navegador lo reduce antes de subirlo; esto es solo un tope


@app.post("/api/empresas/<int:cid>/logo")
@login_required
def subir_logo(cid):
    c = get_company(cid)
    if not can_edit(cid):
        return jsonify(error="No puedes cambiar el logo de esta empresa."), 403
    f = request.files.get("archivo")
    if not f:
        return jsonify(error="Selecciona una imagen."), 400
    datos = f.read(LOGO_MAX + 1)
    if len(datos) > LOGO_MAX:
        return jsonify(error="El logo es demasiado grande. Prueba con otra imagen."), 400
    if datos.startswith(b"\x89PNG"):
        ext = "png"
    elif datos.startswith(b"\xff\xd8\xff"):
        ext = "jpg"
    elif datos.startswith(b"RIFF") and datos[8:12] == b"WEBP":
        ext = "webp"
    else:
        return jsonify(error="El logo debe ser una imagen PNG, JPG o WEBP."), 400
    nombre = f"logo_{cid}_{uuid.uuid4().hex[:10]}.{ext}"
    with open(os.path.join(UPLOAD_DIR, nombre), "wb") as out:
        out.write(datos)
    if c["logo"]:
        try:
            os.remove(os.path.join(UPLOAD_DIR, c["logo"]))
        except OSError:
            pass
    db().execute("UPDATE companies SET logo=? WHERE id=?", (nombre, cid))
    log(cid, "cambió el logo de la empresa")
    db().commit()
    return jsonify(ok=True)


@app.delete("/api/empresas/<int:cid>/logo")
@login_required
def quitar_logo(cid):
    c = get_company(cid)
    if not can_edit(cid):
        return jsonify(error="No puedes cambiar el logo de esta empresa."), 403
    if c["logo"]:
        try:
            os.remove(os.path.join(UPLOAD_DIR, c["logo"]))
        except OSError:
            pass
    db().execute("UPDATE companies SET logo='' WHERE id=?", (cid,))
    log(cid, "quitó el logo de la empresa")
    db().commit()
    return jsonify(ok=True)


@app.get("/api/empresas/<int:cid>/logo")
@login_required
def ver_logo(cid):
    c = get_company(cid)
    if not can_view(c) and not c["galeria"]:
        abort(403)
    if not c["logo"]:
        abort(404)
    return send_from_directory(UPLOAD_DIR, c["logo"], max_age=86400)


# ---------------------------------------------------------------- imágenes
@app.post("/api/empresas/<int:cid>/imagenes")
@login_required
def subir_imagen(cid):
    get_company(cid)
    if not can_edit(cid):
        return jsonify(error="No puedes subir imágenes a esta empresa."), 403
    f = request.files.get("archivo")
    if not f or not f.filename:
        return jsonify(error="Selecciona una imagen."), 400
    ext = f.filename.rsplit(".", 1)[-1].lower() if "." in f.filename else ""
    if ext not in EXT_IMG:
        return jsonify(error="Solo se permiten imágenes (png, jpg, gif, webp)."), 400
    head = f.stream.read(16)
    f.stream.seek(0)
    firmas = (b"\x89PNG", b"\xff\xd8\xff", b"GIF8", b"RIFF")
    if not head.startswith(firmas):
        return jsonify(error="El archivo no parece ser una imagen válida."), 400
    exercise_id = request.form.get("ejercicio", type=int)
    if exercise_id:
        e = get_exercise(exercise_id)
        if e["company_id"] != cid:
            exercise_id = None
    nombre = f"{cid}_{uuid.uuid4().hex}.{ext}"
    f.save(os.path.join(UPLOAD_DIR, nombre))
    titulo = (request.form.get("titulo") or f.filename).strip()[:200]
    u = current_user()
    cur = db().execute("INSERT INTO images(company_id, exercise_id, filename, titulo, user_id, created_at) VALUES(?,?,?,?,?,?)",
                       (cid, exercise_id, nombre, titulo, u["id"], now()))
    log(cid, "subió una imagen", titulo, exercise_id)
    db().commit()
    return jsonify(id=cur.lastrowid)


@app.get("/api/imagenes/<int:iid>")
@login_required
def ver_imagen(iid):
    r = db().execute("SELECT * FROM images WHERE id=?", (iid,)).fetchone()
    if not r:
        abort(404)
    if not can_view(get_company(r["company_id"])):
        abort(403)
    return send_from_directory(UPLOAD_DIR, r["filename"], max_age=3600)


@app.delete("/api/imagenes/<int:iid>")
@login_required
def borrar_imagen(iid):
    r = db().execute("SELECT * FROM images WHERE id=?", (iid,)).fetchone()
    if not r:
        abort(404)
    if not can_edit(r["company_id"]):
        return jsonify(error="No puedes borrar esta imagen."), 403
    try:
        os.remove(os.path.join(UPLOAD_DIR, r["filename"]))
    except OSError:
        pass
    db().execute("DELETE FROM images WHERE id=?", (iid,))
    log(r["company_id"], "borró una imagen", r["titulo"], r["exercise_id"])
    db().commit()
    return jsonify(ok=True)


# ---------------------------------------------------------------- instructor
@app.get("/api/admin/usuarios")
@instructor_required
def usuarios():
    return jsonify(rows(db().execute(
        "SELECT u.id, u.username, u.nombre, u.role, u.company_id, u.created_at, c.nombre AS empresa "
        "FROM users u LEFT JOIN companies c ON c.id = u.company_id ORDER BY u.role DESC, c.nombre, u.nombre")))


@app.post("/api/admin/usuarios")
@instructor_required
def crear_usuario():
    d = request.get_json(force=True)
    username = (d.get("username") or "").strip().lower()
    nombre = (d.get("nombre") or "").strip()
    password = d.get("password") or ""
    if len(username) < 3 or len(nombre) < 3 or len(password) < 4:
        return jsonify(error="Completa usuario (3+), nombre y contraseña (4+)."), 400
    if db().execute("SELECT 1 FROM users WHERE username=?", (username,)).fetchone():
        return jsonify(error="Ese usuario ya existe."), 400
    role = "instructor" if d.get("role") == "instructor" else "aprendiz"
    company_id = d.get("company_id") or None
    db().execute("INSERT INTO users(username, nombre, password, role, company_id, created_at) VALUES(?,?,?,?,?,?)",
                 (username, nombre, generate_password_hash(password), role, company_id, now()))
    if company_id:
        log(company_id, "agregó un integrante", nombre)
    db().commit()
    return jsonify(ok=True)


@app.put("/api/admin/usuarios/<int:uid>")
@instructor_required
def editar_usuario(uid):
    d = request.get_json(force=True)
    r = db().execute("SELECT * FROM users WHERE id=?", (uid,)).fetchone()
    if not r:
        abort(404)
    conn = db()
    if "company_id" in d:
        nueva = d["company_id"] or None
        if nueva != r["company_id"]:
            conn.execute("UPDATE users SET company_id=? WHERE id=?", (nueva, uid))
            if r["company_id"]:
                log(r["company_id"], "retiró a un integrante", r["nombre"])
            if nueva:
                log(nueva, "agregó un integrante", r["nombre"])
    if d.get("password"):
        if len(d["password"]) < 4:
            return jsonify(error="La contraseña debe tener al menos 4 caracteres."), 400
        conn.execute("UPDATE users SET password=? WHERE id=?", (generate_password_hash(d["password"]), uid))
    if d.get("role") in ("instructor", "aprendiz") and uid != current_user()["id"]:
        conn.execute("UPDATE users SET role=? WHERE id=?", (d["role"], uid))
    if d.get("nombre"):
        conn.execute("UPDATE users SET nombre=? WHERE id=?", (d["nombre"].strip(), uid))
    conn.commit()
    return jsonify(ok=True)


@app.delete("/api/admin/usuarios/<int:uid>")
@instructor_required
def borrar_usuario(uid):
    if uid == current_user()["id"]:
        return jsonify(error="No puedes borrar tu propia cuenta."), 400
    db().execute("DELETE FROM users WHERE id=?", (uid,))
    db().commit()
    return jsonify(ok=True)


@app.get("/api/admin/ajustes")
@instructor_required
def ajustes():
    return jsonify(modo=setting("modo", "abierto"), resultados=setting("resultados", "ocultos"),
                   sesion=int(setting("sesion", "1") or 1))


@app.put("/api/admin/ajustes")
@instructor_required
def guardar_ajustes():
    d = request.get_json(force=True)
    conn = db()
    if d.get("modo") in ("abierto", "cerrado"):
        conn.execute("INSERT OR REPLACE INTO settings(clave, valor) VALUES('modo', ?)", (d["modo"],))
    if d.get("resultados") in ("siempre", "despues", "ocultos"):
        conn.execute("INSERT OR REPLACE INTO settings(clave, valor) VALUES('resultados', ?)", (d["resultados"],))
    if str(d.get("sesion", "")).isdigit() and 1 <= int(d["sesion"]) <= 15:
        conn.execute("INSERT OR REPLACE INTO settings(clave, valor) VALUES('sesion', ?)", (str(int(d["sesion"])),))
    conn.commit()
    return jsonify(ok=True)


@app.post("/api/admin/importar_curso")
@instructor_required
def importar_curso():
    """Carga las empresas del curso (Mi Fábrica) sin borrar nada: crea la empresa si no existe
    y le agrega el ejercicio Mi Fábrica solo si todavía no lo tiene. Se puede repetir sin duplicar.
    v11.1: desactivado a pedido del instructor (cada Grupo Colaborativo crea su empresa y sube su Excel)."""
    return jsonify(error="La carga de las 10 empresas del curso está desactivada: cada Grupo Colaborativo crea su empresa y sube su Excel."), 410
    d = request.get_json(force=True)
    conn = db()
    u = current_user()
    t = now()
    out = []
    for e in d.get("empresas") or []:
        nombre = (e.get("nombre") or "").strip()
        if len(nombre) < 2:
            continue
        cid = e.get("destino")
        creada = False
        if cid:
            if not conn.execute("SELECT 1 FROM companies WHERE id=?", (cid,)).fetchone():
                out.append({"nombre": nombre, "error": "La empresa elegida ya no existe."})
                continue
        else:
            cur = conn.execute(
                "INSERT INTO companies(nombre, grupo, producto, descripcion, codigo, created_by, created_at) VALUES(?,?,?,?,?,?,?)",
                (nombre, (e.get("grupo") or "").strip(), (e.get("producto") or "").strip(),
                 (e.get("descripcion") or "").strip(), new_code(), u["id"], t))
            cid = cur.lastrowid
            creada = True
            log(cid, "creó la empresa", nombre + " (importada del curso)")
        ya = conn.execute("SELECT id FROM exercises WHERE company_id=? AND tipo='fabrica'", (cid,)).fetchone()
        eid = ya["id"] if ya else None
        if not ya:
            data = e.get("data") or {}
            titulo = (e.get("titulo") or "Mi Fábrica · avances de clase").strip()
            cur = conn.execute(
                "INSERT INTO exercises(company_id, tipo, titulo, data, created_by, created_at, updated_by, updated_at)"
                " VALUES(?,?,?,?,?,?,?,?)",
                (cid, "fabrica", titulo, json.dumps(data, ensure_ascii=False), u["id"], t, u["id"], t))
            eid = cur.lastrowid
            log(cid, "creó el ejercicio", f"{TIPOS['fabrica']}: {titulo} (avances de las sesiones 1 a 3)", eid,
                json.dumps(data, ensure_ascii=False))
        nuevos = 0
        for m in e.get("integrantes") or []:
            un = (m.get("username") or "").strip().lower()
            nom = (m.get("nombre") or "").strip()
            pw = m.get("password") or ""
            if len(un) < 3 or len(nom) < 3 or len(pw) < 4:
                continue
            if conn.execute("SELECT 1 FROM users WHERE username=?", (un,)).fetchone():
                continue
            conn.execute("INSERT INTO users(username, nombre, password, role, company_id, created_at) VALUES(?,?,?,?,?,?)",
                         (un, nom, generate_password_hash(pw), "aprendiz", cid, t))
            log(cid, "agregó un integrante", nom)
            nuevos += 1
        codigo = conn.execute("SELECT codigo FROM companies WHERE id=?", (cid,)).fetchone()["codigo"]
        out.append({"nombre": nombre, "id": cid, "creada": creada, "ejercicio": eid, "ejercicio_nuevo": not ya,
                    "integrantes_nuevos": nuevos, "codigo": codigo})
    conn.commit()
    return jsonify(resultado=out)


@app.post("/api/admin/empresa_ejemplo")
@instructor_required
def empresa_ejemplo():
    """Crea (o completa) la empresa de ejemplo del docente con todos sus ejercicios resueltos.
    No duplica: si ya existe, solo agrega los ejercicios que le falten (por título)."""
    d = request.get_json(force=True)
    emp = d.get("empresa") or {}
    conn = db()
    u = current_user()
    t = now()
    cid = setting("empresa_ejemplo")
    c = conn.execute("SELECT id FROM companies WHERE id=?", (cid,)).fetchone() if cid else None
    creada = False
    if not c:
        nombre = (emp.get("nombre") or "Empresa de ejemplo").strip()
        cur = conn.execute(
            "INSERT INTO companies(nombre, grupo, producto, descripcion, codigo, created_by, created_at, ficha) VALUES(?,?,?,?,?,?,?,?)",
            (nombre, (emp.get("grupo") or "").strip(), (emp.get("producto") or "").strip(), (emp.get("descripcion") or "").strip(),
             new_code(), u["id"], t, json.dumps(emp.get("ficha") or {}, ensure_ascii=False)))
        cid = cur.lastrowid
        creada = True
        conn.execute("INSERT OR REPLACE INTO settings(clave, valor) VALUES('empresa_ejemplo', ?)", (str(cid),))
        log(cid, "creó la empresa de ejemplo del docente", nombre)
    cid = int(cid)
    existentes = {}
    for r in conn.execute("SELECT id, titulo, tipo, data FROM exercises WHERE company_id=?", (cid,)).fetchall():
        existentes[r["titulo"]] = r
    out = []
    for e in d.get("ejercicios") or []:
        tipo, titulo = e.get("tipo"), (e.get("titulo") or "").strip()
        if tipo not in TIPOS or not titulo:
            continue
        if titulo in existentes:
            # completar: los bloques que en la plataforma estén vacíos se llenan con los del ejemplo (no se pisa nada escrito)
            r = existentes[titulo]
            try:
                actual = json.loads(r["data"] or "{}")
            except ValueError:
                continue
            nuevo = e.get("data") or {}
            cambio = False
            for k, v in nuevo.items():
                if k in ("manual", "notas"):
                    continue
                if isinstance(v, dict) and isinstance(actual.get(k), dict):
                    for k2, v2 in v.items():
                        if actual[k].get(k2) in (None, "") and v2 not in (None, ""):
                            actual[k][k2] = v2
                            cambio = True
                elif actual.get(k) in (None, "", {}, []) and v not in (None, "", {}, []):
                    actual[k] = v
                    cambio = True
            if cambio:
                conn.execute("UPDATE exercises SET data=?, updated_by=?, updated_at=?, version=version+1 WHERE id=?",
                             (json.dumps(actual, ensure_ascii=False), u["id"], t, r["id"]))
                out.append({"id": r["id"], "tipo": r["tipo"], "titulo": titulo, "actualizado": True})
                log(cid, "completó el ejercicio de ejemplo", titulo, r["id"])
            continue
        data = json.dumps(e.get("data") or {}, ensure_ascii=False)
        cur = conn.execute("INSERT INTO exercises(company_id, tipo, titulo, data, created_by, created_at, updated_by, updated_at)"
                           " VALUES(?,?,?,?,?,?,?,?)", (cid, tipo, titulo, data, u["id"], t, u["id"], t))
        out.append({"id": cur.lastrowid, "tipo": tipo, "titulo": titulo})
        log(cid, "creó el ejercicio", f"{TIPOS[tipo]}: {titulo} (ejemplo resuelto)", cur.lastrowid)
    conn.commit()
    return jsonify(id=cid, creada=creada, nuevos=out)


@app.get("/api/admin/actividad")
@instructor_required
def actividad():
    return jsonify(rows(db().execute(
        "SELECT h.id, h.company_id, c.nombre AS empresa, h.exercise_id, e.titulo AS ejercicio, h.user_nombre, h.accion, "
        "h.detalle, h.updated_at FROM history h LEFT JOIN companies c ON c.id = h.company_id "
        "LEFT JOIN exercises e ON e.id = h.exercise_id ORDER BY h.updated_at DESC, h.id DESC LIMIT 300")))


@app.get("/api/admin/respaldo")
@instructor_required
def respaldo():
    """Descarga una copia de la base de datos (sin imágenes)."""
    stamp = datetime.now().strftime("%Y%m%d_%H%M")
    tmp = os.path.join(DATA_DIR, f"respaldo_{stamp}.db")
    src = sqlite3.connect(DB_PATH)
    dst = sqlite3.connect(tmp)
    src.backup(dst)
    src.close()
    dst.close()
    resp = send_from_directory(DATA_DIR, os.path.basename(tmp), as_attachment=True)

    @resp.call_on_close
    def _cleanup():
        try:
            os.remove(tmp)
        except OSError:
            pass
    return resp


# ---------------------------------------------------------------- módulo de conciliación bancaria (carpeta conciliacion/)
try:
    from conciliacion.conciliacion_flask import init_conciliacion
    init_conciliacion(app, DB_PATH, clave_sesion="uid")
except ImportError:
    pass


def conciliacion_para(u):
    ext = app.extensions.get("conciliacion")
    if not ext or not u:
        return False
    try:
        return bool(ext["activo_para"](u))
    except Exception:
        return False


# ---------------------------------------------------------------- v12.4: devolver al aprendiz para que él mismo corrija
# El instructor le devuelve a un aprendiz un ejercicio (o un paso) con una observación. El aprendiz lo ve en
# «Por corregir» y dentro del ejercicio; corrige sus cálculos (o los datos del Grupo Colaborativo) y oprime
# «Ya lo corregí». El instructor lo da por bueno o lo devuelve otra vez. Todo queda en el historial.
def _dev_init():
    conn = sqlite3.connect(DB_PATH)
    conn.executescript("""
CREATE TABLE IF NOT EXISTS devoluciones (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, company_id INTEGER, exercise_id INTEGER,
  paso TEXT, paso_titulo TEXT, observacion TEXT, estado TEXT DEFAULT 'por_corregir', respuesta TEXT, historial TEXT,
  instructor_id INTEGER, creada TEXT, actualizada TEXT);
CREATE INDEX IF NOT EXISTS ix_dev_user ON devoluciones(user_id, estado);
""")
    conn.commit()
    conn.close()


_dev_init()


def _dev_hist(d, quien, accion, texto):
    try:
        h = json.loads((d or {}).get("historial") or "[]") or []
    except ValueError:
        h = []
    h.append({"fecha": now(), "quien": quien, "accion": accion, "texto": (texto or "")[:2000]})
    return json.dumps(h, ensure_ascii=False)


def _dev_instr():
    """Quién devuelve: el instructor (también si está dentro de la cuenta de un aprendiz corrigiendo)."""
    u = current_user()
    if not u:
        return None
    if u["role"] == "instructor":
        return u
    if corrigiendo():
        r = db().execute("SELECT id, nombre FROM users WHERE id=? AND role='instructor'", (session["corrige_uid"],)).fetchone()
        return dict(r) if r else None
    return None


def _dev_lista(where, args):
    L = rows(db().execute(
        "SELECT d.*, u.nombre aprendiz, c.nombre empresa, c.grupo, e.titulo ejercicio, e.tipo FROM devoluciones d "
        "JOIN users u ON u.id=d.user_id LEFT JOIN companies c ON c.id=d.company_id LEFT JOIN exercises e ON e.id=d.exercise_id WHERE " + where +
        " ORDER BY CASE d.estado WHEN 'corregido' THEN 0 WHEN 'por_corregir' THEN 1 ELSE 2 END, d.actualizada DESC", args))
    for d in L:
        try:
            d["historial"] = json.loads(d.get("historial") or "[]")
        except ValueError:
            d["historial"] = []
        d["ejercicio_borrado"] = bool(d["exercise_id"]) and not d["ejercicio"]
    return L


@app.post("/api/devoluciones")
@login_required
def dev_crear():
    ins = _dev_instr()
    if not ins:
        return jsonify(error="Solo el instructor"), 403
    d = request.get_json(force=True) or {}
    obs = (d.get("observacion") or "").strip()
    if len(obs) < 3:
        return jsonify(error="Escriba qué debe corregir el aprendiz"), 400
    conn = db()
    ap = conn.execute("SELECT id, nombre, company_id, role FROM users WHERE id=?", (int(d.get("user_id") or 0),)).fetchone()
    if not ap or ap["role"] == "instructor":
        return jsonify(error="Aprendiz no encontrado"), 404
    xid = int(d.get("exercise_id") or 0) or None
    cid = ap["company_id"]
    if xid:
        e = conn.execute("SELECT company_id FROM exercises WHERE id=?", (xid,)).fetchone()
        if not e:
            return jsonify(error="Ejercicio no encontrado"), 404
        cid = e["company_id"]
    paso = (d.get("paso") or "").strip()[:60] or None
    paso_t = (d.get("paso_titulo") or "").strip()[:120] or None
    previa = conn.execute("SELECT * FROM devoluciones WHERE user_id=? AND COALESCE(exercise_id,0)=? AND COALESCE(paso,'')=? AND estado IN ('por_corregir','corregido')",
                          (ap["id"], xid or 0, paso or "")).fetchone()
    if previa:
        conn.execute("UPDATE devoluciones SET observacion=?, estado='por_corregir', historial=?, actualizada=?, instructor_id=? WHERE id=?",
                     (obs, _dev_hist(dict(previa), ins["nombre"], "devuelto", obs), now(), ins["id"], previa["id"]))
        nid = previa["id"]
    else:
        nid = conn.execute("INSERT INTO devoluciones(user_id, company_id, exercise_id, paso, paso_titulo, observacion, estado, historial, instructor_id, creada, actualizada) "
                           "VALUES(?,?,?,?,?,?,'por_corregir',?,?,?,?)",
                           (ap["id"], cid, xid, paso, paso_t, obs, _dev_hist({}, ins["nombre"], "devuelto", obs), ins["id"], now(), now())).lastrowid
    conn.commit()
    return jsonify(ok=True, id=nid, aprendiz=ap["nombre"])


@app.get("/api/devoluciones")
@login_required
def dev_mias():
    u = current_user()
    if u["role"] == "instructor":
        where, args = "1=1", []
        if request.args.get("user_id"):
            where, args = "d.user_id=?", [int(request.args["user_id"])]
        if request.args.get("exercise_id"):
            where += " AND d.exercise_id=?"
            args.append(int(request.args["exercise_id"]))
        return jsonify(_dev_lista(where, args))
    where, args = "d.user_id=?", [u["id"]]
    if request.args.get("exercise_id"):
        where += " AND d.exercise_id=?"
        args.append(int(request.args["exercise_id"]))
    return jsonify(_dev_lista(where, args))


@app.post("/api/devoluciones/<int:vid>/<accion>")
@login_required
def dev_accion(vid, accion):
    u = current_user()
    conn = db()
    d = conn.execute("SELECT * FROM devoluciones WHERE id=?", (vid,)).fetchone()
    if not d:
        return jsonify(error="No encontrada"), 404
    d = dict(d)
    b = request.get_json(force=True, silent=True) or {}
    if accion in ("listo", "seguir"):
        if d["user_id"] != u["id"]:
            return jsonify(error="No es suya"), 403
        if accion == "listo":
            if d["estado"] != "por_corregir":
                return jsonify(error="Esto ya no está por corregir"), 400
            txt = (b.get("respuesta") or "").strip()[:2000]
            conn.execute("UPDATE devoluciones SET estado='corregido', respuesta=?, historial=?, actualizada=? WHERE id=?",
                         (txt, _dev_hist(d, u["nombre"], "corregido", txt or "Ya lo corregí"), now(), vid))
        else:
            if d["estado"] != "corregido":
                return jsonify(error="Esto no está esperando revisión"), 400
            conn.execute("UPDATE devoluciones SET estado='por_corregir', historial=?, actualizada=? WHERE id=?",
                         (_dev_hist(d, u["nombre"], "sigue", "Siguió corrigiendo"), now(), vid))
    else:
        ins = _dev_instr()
        if not ins:
            return jsonify(error="Solo el instructor"), 403
        if accion == "aceptar":
            conn.execute("UPDATE devoluciones SET estado='aceptada', historial=?, actualizada=? WHERE id=?",
                         (_dev_hist(d, ins["nombre"], "aceptado", b.get("observacion") or "Quedó bien"), now(), vid))
        elif accion == "devolver":
            obs = (b.get("observacion") or "").strip()
            if len(obs) < 3:
                return jsonify(error="Escriba qué le falta corregir"), 400
            conn.execute("UPDATE devoluciones SET estado='por_corregir', observacion=?, historial=?, actualizada=? WHERE id=?",
                         (obs, _dev_hist(d, ins["nombre"], "devuelto", obs), now(), vid))
        elif accion == "borrar":
            conn.execute("DELETE FROM devoluciones WHERE id=?", (vid,))
        else:
            return jsonify(error="Acción no válida"), 400
    conn.commit()
    return jsonify(ok=True)


# ---------------------------------------------------------------- datos personales y consolidado de aprendices (común a los tres talleres)
import perfiles  # noqa: E402
perfiles.instalar(app, current_user, "costos")


if __name__ == "__main__":
    port = int(os.environ.get("PORT", 5000))
    print(f"\n  Taller de Costos II listo: abre http://localhost:{port}\n"
          f"  En la misma red WiFi, los aprendices entran con la IP de este equipo, ej. http://192.168.1.10:{port}\n")
    app.run(host="0.0.0.0", port=port, debug=False, threaded=True)


# ---------------------------------------------------------------- portal de talleres: entrar sin volver a escribir la clave
try:
    import portal_sso  # noqa: E402
    portal_sso.instalar(globals(), "costos")
except Exception as _e_portal:  # si fallara, el taller sigue igual
    print("Portal no se enlazó:", _e_portal)


# ---------------------------------------------------------------- clave visible: el instructor ve la clave actual del aprendiz
try:
    import clave_visible  # noqa: E402
    clave_visible.instalar(globals(), "costos")
except Exception as _e_clave:  # si fallara, el taller sigue igual
    print("Clave visible no se instaló:", _e_clave)


# ---------------------------------------------------------------- v12.8: el instructor corrige directamente los cálculos de un aprendiz
try:
    import corregir_valores  # noqa: E402
    corregir_valores.instalar(globals())
except Exception as _e_corr:  # si fallara, el taller sigue igual
    print("Corregir valores no se instaló:", _e_corr)


# ---------------------------------------------------------------- v12.11: «Mis errores» con pistas y límite de correcciones del instructor
try:
    import mis_errores  # noqa: E402
    mis_errores.instalar(globals())
except Exception as _e_mis:  # si fallara, el taller sigue igual
    print("Mis errores no se instaló:", _e_mis)


# ---------------------------------------------------------------- v12.15 (Etapa 2): la clave de Costos se queda en el servidor
try:
    import clave_privada  # noqa: E402
    clave_privada.instalar(globals())
except Exception:  # noqa: BLE001
    app.logger.exception("clave_privada")


# ================================================================ Aula Contable común (2026-11-29): notas, talleres, entregas, vocabulario
try:
    import aula_comun  # noqa: E402
    aula_comun.instalar(globals(), "costos")
except Exception:  # noqa: BLE001
    app.logger.exception("aula_comun")

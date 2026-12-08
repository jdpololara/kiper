"""Datos personales de cada aprendiz y consolidado del instructor con notas de actividades.

Es el MISMO archivo en los tres talleres (Costos, Activos I y Activos II). Los tres guardan en una sola
base de datos aparte, /home/kiper/perfiles/perfiles.db (fuera de las carpetas data/ de cada taller),
y el usuario (username) es la llave: el aprendiz llena sus datos una sola vez y se ven en los tres talleres.

Uso, al final de cada app:
    import perfiles
    perfiles.instalar(app, usuario_actual, "costos" | "activos1" | "activos2")
donde usuario_actual() devuelve un dict con username, nombre y role (o None si no hay sesión).
"""
import json
import os
import re
import sqlite3
from datetime import datetime, timedelta

from flask import Response, jsonify, request

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))  # /home/kiper
DB_PERFILES = os.environ.get("PERFILES_DB", os.path.join(RAIZ, "perfiles", "perfiles.db"))
BASES = {  # solo lectura: de aquí salen los aprendices de cada taller
    "costos": os.path.join(RAIZ, "taller_costos", "data", "taller.db"),
    "activos1": os.path.join(RAIZ, "activos1", "data", "activos.db"),
    "activos2": os.path.join(RAIZ, "activos2", "data", "taller_a2.db"),
}
NOMBRE_TALLER = {"costos": "Costos II", "activos1": "Activos I", "activos2": "Activos II"}

# (clave, etiqueta, obligatorio)
CAMPOS = [
    ("nombres", "Nombres", True), ("apellidos", "Apellidos", True),
    ("tipo_doc", "Tipo de documento", True), ("documento", "Número de documento", True),
    ("fecha_nac", "Fecha de nacimiento", False), ("genero", "Género", False),
    ("correo", "Correo personal", True), ("correo_sena", "Correo SENA (misena)", False),
    ("celular", "Celular", True), ("telefono", "Otro teléfono", False),
    ("direccion", "Dirección", False), ("barrio", "Barrio", False),
    ("municipio", "Municipio", False), ("departamento", "Departamento", False),
    ("eps", "EPS", False), ("rh", "Tipo de sangre (RH)", False),
    ("ficha", "Número de ficha", True), ("programa", "Programa de formación", False),
    ("jornada", "Jornada", False), ("grupo", "Grupo Colaborativo", True),
    ("emerg_nombre", "Contacto de emergencia", False), ("emerg_parentesco", "Parentesco", False),
    ("emerg_tel", "Teléfono de emergencia", False), ("observaciones", "Observaciones", False),
]
CLAVES = [c[0] for c in CAMPOS]
OBLIGATORIOS = [c[0] for c in CAMPOS if c[2]]


def ahora():
    return (datetime.utcnow() - timedelta(hours=5)).strftime("%Y-%m-%d %H:%M")  # hora de Colombia


def con():
    os.makedirs(os.path.dirname(DB_PERFILES), exist_ok=True)
    c = sqlite3.connect(DB_PERFILES, timeout=15)
    c.row_factory = sqlite3.Row
    c.executescript("""
CREATE TABLE IF NOT EXISTS perfiles (username TEXT PRIMARY KEY, datos TEXT NOT NULL DEFAULT '{}',
  oculto INTEGER DEFAULT 0, actualizado TEXT, actualizado_por TEXT);
CREATE TABLE IF NOT EXISTS actividades (id INTEGER PRIMARY KEY AUTOINCREMENT, nombre TEXT NOT NULL,
  ficha TEXT DEFAULT '', fecha TEXT DEFAULT '', descripcion TEXT DEFAULT '', creado TEXT);
CREATE TABLE IF NOT EXISTS notas (actividad_id INTEGER NOT NULL, username TEXT NOT NULL, nota TEXT,
  actualizado TEXT, PRIMARY KEY (actividad_id, username));
""")
    return c


def solo_lectura(ruta):
    if not os.path.exists(ruta):
        return None
    try:
        c = sqlite3.connect(f"file:{ruta}?mode=ro", uri=True, timeout=10)
        c.row_factory = sqlite3.Row
        return c
    except Exception:
        return None


def datos_de(c, username):
    r = c.execute("SELECT datos FROM perfiles WHERE username=?", (username,)).fetchone()
    try:
        d = json.loads(r["datos"]) if r else {}
    except Exception:
        d = {}
    return {k: d.get(k, "") for k in CLAVES}


def faltan(d):
    return [k for k in OBLIGATORIOS if not str(d.get(k) or "").strip()]


def limpiar(d):
    out = {}
    for k in CLAVES:
        v = d.get(k, "")
        v = "" if v is None else str(v).strip()
        out[k] = v[:1000] if k == "observaciones" else v[:200]
    if out["documento"]:
        out["documento"] = re.sub(r"[\s.]", "", out["documento"])
    if out["correo"]:
        out["correo"] = out["correo"].lower()
    if out["correo_sena"]:
        out["correo_sena"] = out["correo_sena"].lower()
    return out


# ---------------------------------------------------------------- aprendices de los tres talleres
def _ficha_a1(c, empresa_id):
    try:
        r = c.execute("SELECT f.nombre FROM empresas e JOIN empresas p ON p.id=COALESCE(e.grupo_id, e.id) "
                      "LEFT JOIN fichas f ON f.id=p.ficha_id WHERE e.id=?", (empresa_id,)).fetchone()
        return r["nombre"] if r and r["nombre"] else ""
    except Exception:
        return ""


def personas():
    """{username: {nombre, talleres:{taller:{empresa, ficha, ultimo}}, instructor:bool}}"""
    P = {}

    def poner(us, nombre, taller, info, es_instr):
        us = (us or "").strip().lower()
        if not us:
            return
        p = P.setdefault(us, {"username": us, "nombre": "", "talleres": {}, "instructor": False})
        if nombre and not p["nombre"]:
            p["nombre"] = nombre
        p["instructor"] = p["instructor"] or es_instr
        p["talleres"][taller] = info

    c = solo_lectura(BASES["costos"])
    if c:
        try:
            for r in c.execute("SELECT u.username, u.nombre, u.role, c.nombre emp, c.grupo FROM users u "
                               "LEFT JOIN companies c ON c.id=u.company_id"):
                emp = r["emp"] or ""
                if emp and r["grupo"]:
                    emp += f" ({r['grupo']})"
                poner(r["username"], r["nombre"], "costos", {"empresa": emp}, r["role"] == "instructor")
        except Exception:
            pass
        c.close()
    for t in ("activos1", "activos2"):
        c = solo_lectura(BASES[t])
        if not c:
            continue
        try:
            for r in c.execute("SELECT u.username, u.nombre, u.role, u.activo, u.ultimo, u.empresa_id, "
                               "COALESCE(p.nombre, e.nombre) emp FROM users u LEFT JOIN empresas e ON e.id=u.empresa_id "
                               "LEFT JOIN empresas p ON p.id=e.grupo_id"):
                info = {"empresa": r["emp"] or "", "ultimo": r["ultimo"] or "", "activo": r["activo"]}
                if t == "activos1" and r["empresa_id"]:
                    info["ficha"] = _ficha_a1(c, r["empresa_id"])
                poner(r["username"], r["nombre"], t, info, r["role"] == "instructor")
        except Exception:
            pass
        c.close()
    return P


def num(v):
    s = str(v or "").strip().replace(",", ".")
    try:
        return float(s)
    except ValueError:
        return None


def consolidado():
    c = con()
    P = personas()
    perf = {r["username"]: r for r in c.execute("SELECT * FROM perfiles")}
    for us in perf:  # alguien con datos pero que ya no está en ningún taller
        if us not in P:
            P[us] = {"username": us, "nombre": "", "talleres": {}, "instructor": False}
    acts = [dict(r) for r in c.execute("SELECT * FROM actividades ORDER BY COALESCE(NULLIF(fecha,''),'9999'), id")]
    notas = {}
    for r in c.execute("SELECT * FROM notas"):
        notas.setdefault(r["username"], {})[str(r["actividad_id"])] = r["nota"] or ""
    filas = []
    for us, p in P.items():
        if p["instructor"]:
            continue
        d = datos_de(c, us)
        pr = perf.get(us)
        ficha = d["ficha"] or (p["talleres"].get("activos1") or {}).get("ficha", "")
        nombre = " ".join(x for x in (d["nombres"], d["apellidos"]) if x) or p["nombre"] or us
        filas.append({"username": us, "nombre": nombre, "nombre_taller": p["nombre"], "datos": d,
                      "ficha": ficha, "talleres": p["talleres"], "faltan": faltan(d),
                      "oculto": bool(pr and pr["oculto"]), "actualizado": pr["actualizado"] if pr else "",
                      "notas": notas.get(us, {})})
    filas.sort(key=lambda f: ((f["datos"]["apellidos"] or f["nombre"]).lower(), f["nombre"].lower()))
    fichas = sorted({f["ficha"] for f in filas if f["ficha"]} | {a["ficha"] for a in acts if a["ficha"]})
    c.close()
    return {"filas": filas, "actividades": acts, "fichas": fichas,
            "campos": [{"k": k, "t": t, "o": o} for k, t, o in CAMPOS], "talleres": NOMBRE_TALLER}


def excel(ficha, taller, ver_ocultos):
    import excel_simple
    C = consolidado()
    filas = [f for f in C["filas"] if (ver_ocultos or not f["oculto"]) and (not ficha or f["ficha"] == ficha)
             and (not taller or taller in f["talleres"])]
    acts = [a for a in C["actividades"] if not ficha or not a["ficha"] or a["ficha"] == ficha]
    cab = ["#N°", "Apellidos", "Nombres"] + [t for k, t, o in CAMPOS if k not in ("nombres", "apellidos")] + \
          ["Usuario", "Empresa Costos II", "Empresa Activos I", "Ficha en Activos I", "Empresa Activos II", "Datos completos"] + \
          [a["nombre"] for a in acts] + (["Promedio"] if acts else [])
    out = [cab]
    for i, f in enumerate(filas, 1):
        d, t = f["datos"], f["talleres"]
        fila = [i, d["apellidos"] or "", d["nombres"] or (f["nombre"] if not d["apellidos"] else "")]
        for k, _, _ in CAMPOS:
            if k in ("nombres", "apellidos"):
                continue
            v = f["ficha"] if k == "ficha" else d[k]
            fila.append(v)
        fila += [f["username"], (t.get("costos") or {}).get("empresa", ""), (t.get("activos1") or {}).get("empresa", ""),
                 (t.get("activos1") or {}).get("ficha", ""), (t.get("activos2") or {}).get("empresa", ""),
                 "Sí" if not f["faltan"] else "Faltan: " + ", ".join(dict((k, tt) for k, tt, o in CAMPOS)[k] for k in f["faltan"])]
        vals = []
        for a in acts:
            v = f["notas"].get(str(a["id"]), "")
            n = num(v)
            fila.append(n if n is not None else v)
            if n is not None:
                vals.append(n)
        if acts:
            fila.append(round(sum(vals) / len(vals), 2) if vals else "")
        out.append(fila)
    anchos = [5, 20, 20] + [14] * (len(CAMPOS) - 2) + [14, 24, 24, 14, 24, 18] + [12] * len(acts) + [10]
    hoja2 = [["#Actividad", "Ficha", "Fecha", "Descripción"]] + \
            [[a["nombre"], a["ficha"] or "Todas", a["fecha"], a["descripcion"]] for a in acts]
    return excel_simple.escribir([("Aprendices", out, anchos), ("Actividades", hoja2, [30, 14, 12, 60])])


# ---------------------------------------------------------------- rutas
def instalar(app, usuario_actual, taller):
    def yo():
        try:
            u = usuario_actual()
        except Exception:
            u = None
        return u

    def err(m, c=400):
        return jsonify({"error": m}), c

    def instr():
        u = yo()
        return u if u and u.get("role") == "instructor" else None

    @app.get("/api/perfil", endpoint="perfil_ver")
    def _ver():
        u = yo()
        if not u:
            return err("Inicie sesión", 401)
        us = u["username"].lower()
        otro = (request.args.get("u") or "").strip().lower()
        if otro and otro != us:
            if u.get("role") != "instructor":
                return err("Solo el instructor", 403)
            us = otro
        c = con()
        d = datos_de(c, us)
        r = c.execute("SELECT actualizado, actualizado_por FROM perfiles WHERE username=?", (us,)).fetchone()
        c.close()
        if not d["nombres"] and not d["apellidos"] and us == u["username"].lower() and u.get("nombre"):
            partes = u["nombre"].split()  # sugerencia: el nombre con que se registró
            n = 2 if len(partes) >= 4 else 1  # 4 palabras: 2 nombres y 2 apellidos; 2 o 3: 1 nombre y el resto apellidos
            d["_sugerido"] = {"nombres": " ".join(partes[:n]), "apellidos": " ".join(partes[n:])}
        return jsonify({"username": us, "yo": {"username": u["username"], "nombre": u.get("nombre"), "role": u.get("role")},
                        "datos": d, "faltan": faltan(d), "actualizado": r["actualizado"] if r else "",
                        "actualizado_por": r["actualizado_por"] if r else "", "taller": taller,
                        "campos": [{"k": k, "t": t, "o": o} for k, t, o in CAMPOS]})

    @app.post("/api/perfil", endpoint="perfil_guardar")
    def _guardar():
        u = yo()
        if not u:
            return err("Inicie sesión", 401)
        b = request.get_json(force=True) or {}
        us = u["username"].lower()
        otro = (b.get("u") or "").strip().lower()
        if otro and otro != us:
            if u.get("role") != "instructor":
                return err("Solo el instructor", 403)
            us = otro
        d = limpiar(b.get("datos") or {})
        if d["correo"] and not re.match(r"^[^@\s]+@[^@\s]+\.[^@\s]+$", d["correo"]):
            return err("El correo personal no parece válido")
        if d["correo_sena"] and not re.match(r"^[^@\s]+@[^@\s]+\.[^@\s]+$", d["correo_sena"]):
            return err("El correo SENA no parece válido")
        if d["documento"] and not re.match(r"^[0-9A-Za-z-]{4,20}$", d["documento"]):
            return err("El número de documento solo lleva números (sin puntos ni espacios)")
        c = con()
        c.execute("INSERT INTO perfiles(username, datos, actualizado, actualizado_por) VALUES(?,?,?,?) "
                  "ON CONFLICT(username) DO UPDATE SET datos=excluded.datos, actualizado=excluded.actualizado, "
                  "actualizado_por=excluded.actualizado_por",
                  (us, json.dumps(d, ensure_ascii=False), ahora(), f"{u['username']} ({NOMBRE_TALLER.get(taller, taller)})"))
        c.commit()
        c.close()
        return jsonify({"ok": True, "faltan": faltan(d)})

    @app.get("/api/perfiles/consolidado", endpoint="perfiles_consolidado")
    def _cons():
        if not instr():
            return err("Solo el instructor", 403)
        return jsonify(consolidado())

    @app.get("/api/perfiles/excel", endpoint="perfiles_excel")
    def _excel():
        if not instr():
            return err("Solo el instructor", 403)
        ficha = request.args.get("ficha") or ""
        datos = excel(ficha, request.args.get("taller") or "", request.args.get("ocultos") == "1")
        nom = "Consolidado_aprendices" + (("_" + re.sub(r"[^0-9A-Za-z]+", "_", ficha)) if ficha else "") + ".xlsx"
        return Response(datos, mimetype="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                        headers={"Content-Disposition": f'attachment; filename="{nom}"', "Cache-Control": "no-store"})

    @app.post("/api/perfiles/actividades", endpoint="perfiles_act_nueva")
    def _act_nueva():
        if not instr():
            return err("Solo el instructor", 403)
        b = request.get_json(force=True) or {}
        nombre = (b.get("nombre") or "").strip()[:80]
        if not nombre:
            return err("Escriba el nombre de la actividad")
        c = con()
        cur = c.execute("INSERT INTO actividades(nombre, ficha, fecha, descripcion, creado) VALUES(?,?,?,?,?)",
                        (nombre, (b.get("ficha") or "").strip()[:60], (b.get("fecha") or "").strip()[:10],
                         (b.get("descripcion") or "").strip()[:500], ahora()))
        c.commit()
        c.close()
        return jsonify({"ok": True, "id": cur.lastrowid})

    @app.post("/api/perfiles/actividades/<int:aid>", endpoint="perfiles_act_editar")
    def _act_editar(aid):
        if not instr():
            return err("Solo el instructor", 403)
        b = request.get_json(force=True) or {}
        c = con()
        if b.get("borrar"):
            c.execute("DELETE FROM notas WHERE actividad_id=?", (aid,))
            c.execute("DELETE FROM actividades WHERE id=?", (aid,))
        else:
            nombre = (b.get("nombre") or "").strip()[:80]
            if not nombre:
                return err("Escriba el nombre de la actividad")
            c.execute("UPDATE actividades SET nombre=?, ficha=?, fecha=?, descripcion=? WHERE id=?",
                      (nombre, (b.get("ficha") or "").strip()[:60], (b.get("fecha") or "").strip()[:10],
                       (b.get("descripcion") or "").strip()[:500], aid))
        c.commit()
        c.close()
        return jsonify({"ok": True})

    @app.post("/api/perfiles/nota", endpoint="perfiles_nota")
    def _nota():
        if not instr():
            return err("Solo el instructor", 403)
        b = request.get_json(force=True) or {}
        us = (b.get("username") or "").strip().lower()
        nota = str(b.get("nota") or "").strip()[:15]
        if not us:
            return err("Falta el aprendiz")
        c = con()
        if not c.execute("SELECT 1 FROM actividades WHERE id=?", (b.get("actividad_id"),)).fetchone():
            c.close()
            return err("Esa actividad ya no existe")
        if nota:
            c.execute("INSERT INTO notas(actividad_id, username, nota, actualizado) VALUES(?,?,?,?) "
                      "ON CONFLICT(actividad_id, username) DO UPDATE SET nota=excluded.nota, actualizado=excluded.actualizado",
                      (b["actividad_id"], us, nota, ahora()))
        else:
            c.execute("DELETE FROM notas WHERE actividad_id=? AND username=?", (b["actividad_id"], us))
        c.commit()
        c.close()
        return jsonify({"ok": True})

    @app.post("/api/perfiles/ocultar", endpoint="perfiles_ocultar")
    def _ocultar():
        if not instr():
            return err("Solo el instructor", 403)
        b = request.get_json(force=True) or {}
        us = (b.get("username") or "").strip().lower()
        c = con()
        c.execute("INSERT INTO perfiles(username, oculto) VALUES(?,?) ON CONFLICT(username) DO UPDATE SET oculto=excluded.oculto",
                  (us, 1 if b.get("oculto") else 0))
        c.commit()
        c.close()
        return jsonify({"ok": True})

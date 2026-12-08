"""Etapa 2 (2026-12-01) · La clave de Costos II se queda en el servidor.

Antes, «Mis errores» le enviaba al navegador del aprendiz los DATOS CORRECTOS (la clave) de todos los ejercicios
y el navegador comparaba. Ahora:
  - El navegador del INSTRUCTOR calcula, con calc.js y modulos.js, los resultados correctos de cada clave
    (exactos y con redondeo a 0 y 2 decimales) y los guarda aquí en la tabla claves_res. Lo hace solo, cada vez
    que el instructor abre el taller y hay una clave nueva o cambiada.
  - Al aprendiz el servidor le manda solo el resultado de la revisión: «bien», «revisar» o «sin escribir» por
    cada cálculo. El valor correcto solo va si el instructor dejó «ve el valor correcto» encendido.
  - Mientras escribe una corrección, el ✔/✘ lo responde el servidor (POST /api/miserrores/<eid>/comprobar).

Se engancha al final de app.py, después de mis_errores:  import clave_privada; clave_privada.instalar(globals())
Tabla nueva (no cambia las que ya existen): claves_res(company_id, ref, tipo, hash, pasos, updated_at).
"""
import hashlib
import json
import math
import re
import sqlite3

MOTOR = "1"  # si cambian los cálculos, subir este número para que el instructor recalcule todo

ESQUEMA = """
CREATE TABLE IF NOT EXISTS claves_res (
  company_id INTEGER NOT NULL, ref TEXT NOT NULL, tipo TEXT NOT NULL, hash TEXT NOT NULL,
  pasos TEXT NOT NULL, updated_at TEXT, PRIMARY KEY (company_id, ref, tipo));
"""


# ------------------------------------------------------------------ comparación (igual que calc.js · Costos.aceptado)
def parse_num(s):
    if isinstance(s, bool):
        return math.nan
    if isinstance(s, (int, float)):
        return float(s)
    if s is None:
        return math.nan
    t = re.sub(r"[\s$%]", "", str(s).strip())
    if not t:
        return math.nan
    neg = False
    if re.fullmatch(r"\(.*\)", t):
        neg, t = True, t[1:-1]
    if "," in t:
        t = t.replace(".", "").replace(",", ".", 1)
    elif t.count(".") > 1 or re.fullmatch(r"-?\d{1,3}\.\d{3}", t):
        t = t.replace(".", "")
    if t == "":
        x = 0.0
    elif re.fullmatch(r"[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?", t):
        x = float(t)
    else:
        return math.nan
    return -x if neg else x


def decimales(s):
    if isinstance(s, (int, float)):
        m = re.search(r"\.(\d+)", repr(s) if isinstance(s, float) else str(s))
        return len(m.group(1)) if m else 0
    t = re.sub(r"[\s$%()]", "", str(s).strip())
    if "," in t:
        m = re.match(r"\d*", t.split(",")[1])
        return len(m.group(0)) if m else 0
    if t.count(".") > 1 or re.fullmatch(r"-?\d{1,3}\.\d{3}", t):
        return 0
    m = re.search(r"\.(\d+)", t)
    return len(m.group(1)) if m else 0


def finito(x):
    return isinstance(x, (int, float)) and not isinstance(x, bool) and math.isfinite(x)


def igual(escrito, correcto):
    a = parse_num(escrito)
    b = correcto if finito(correcto) else parse_num(correcto)
    if not (math.isfinite(a) and finito(b)):
        return False
    d = min(decimales(escrito), 8)
    return abs(a - b) <= 0.5 * 10 ** (-d) + 1e-9 * max(1, abs(b))


def aceptado(escrito, it):
    """it = {v, v0, v2, kind}: resultado exacto y con redondeo (0 y 2 decimales) de la clave."""
    b = it.get("v")
    if igual(escrito, b):
        return True
    kind = it.get("kind") or "money"
    if kind != "money":
        return False
    a = parse_num(escrito)
    if not (math.isfinite(a) and finito(b)):
        return False

    def cerca(x):
        return finito(x) and abs(a - x) <= 2 + 1e-9 * abs(x)

    return cerca(b) or cerca(it.get("v0")) or cerca(it.get("v2"))


def vacio(v):
    return v is None or str(v).strip() == ""


def revisar(pasos, man, con_valor):
    """Mismo resultado que rvRevisar(ex, clave, man) de revision.js, sin mandar la clave."""
    man = man or {}
    ok = tot = vacios = 0
    out = []
    for p in pasos:
        items = []
        for it in p.get("items") or []:
            m = man.get(it["key"])
            st = "vacio" if vacio(m) else ("ok" if aceptado(m, it) else "mal")
            x = {"key": it["key"], "label": it.get("label") or it["key"], "kind": it.get("kind") or "money",
                 "mio": m, "st": st, "propio": False}
            if con_valor:
                x["correcto"] = it.get("v")
            items.append(x)
        if not items:
            continue
        o = sum(1 for x in items if x["st"] == "ok")
        ok += o
        tot += len(items)
        vacios += sum(1 for x in items if x["st"] == "vacio")
        out.append({"n": p.get("n"), "titulo": p.get("titulo") or "", "items": items, "ok": o, "tot": len(items)})
    return {"pasos": out, "ok": ok, "tot": tot, "vacios": vacios, "conClave": True}


def huella(data):
    return hashlib.sha1((MOTOR + "|" + json.dumps(data or {}, sort_keys=True, ensure_ascii=False)).encode("utf-8")).hexdigest()


def ref_de(e, data):
    if e["tipo"] == "fabrica":
        return "fabrica"
    return (data or {}).get("curso_ref") or f"ex{e['id']}"


def instalar(ns):
    app, db, jsonify, request = ns["app"], ns["db"], ns["jsonify"], ns["request"]
    login_required, instructor_required = ns["login_required"], ns["instructor_required"]
    current_user, get_exercise, can_view, get_company, now = ns["current_user"], ns["get_exercise"], ns["can_view"], ns["get_company"], ns["now"]

    c = sqlite3.connect(ns["DB_PATH"])
    c.executescript(ESQUEMA)
    c.commit()
    c.close()

    def ver_correcto(conn, cid, uid):
        """Igual que mis_errores.config(): todos → grupo → aprendiz; el último que diga algo manda."""
        ver = 0
        try:
            for clave in ((0, 0), (cid, 0), (cid, uid)):
                f = conn.execute("SELECT ver_correcto FROM correccion_config WHERE company_id=? AND user_id=?", clave).fetchone()
                if f and f["ver_correcto"] is not None:
                    ver = f["ver_correcto"]
        except sqlite3.Error:
            pass
        return bool(ver)

    def claves_de(conn, cid):
        out = {}
        for r in conn.execute("SELECT ref, data FROM claves WHERE company_id=?", (cid,)):
            try:
                out[r["ref"]] = json.loads(r["data"] or "{}")
            except ValueError:
                out[r["ref"]] = {}
        return out

    def veredicto(conn, cid, e, data, claves, man, con_valor):
        """None = el ejercicio no tiene clave (el navegador compara con los datos del grupo, como siempre).
        {"pendiente": True} = tiene clave pero el instructor todavía no ha abierto el taller para prepararla."""
        ref = ref_de(e, data)
        if ref not in claves:
            return None
        r = conn.execute("SELECT hash, pasos FROM claves_res WHERE company_id=? AND ref=? AND tipo=?", (cid, ref, e["tipo"])).fetchone()
        if not r or r["hash"] != huella(claves[ref]):
            return {"pendiente": True}
        try:
            pasos = json.loads(r["pasos"] or "[]")
        except ValueError:
            return {"pendiente": True}
        return revisar(pasos, man, con_valor)

    def es_aprendiz():
        u = current_user()
        return u and u["role"] != "instructor"

    def resp_de(conn, eid, uid):
        f = conn.execute("SELECT data FROM respuestas WHERE exercise_id=? AND user_id=?", (eid, uid)).fetchone()
        try:
            return json.loads(f["data"] or "{}") if f else {}
        except ValueError:
            return {}

    # ------------------------------------------------------------ «Mis errores» del aprendiz: sin la clave
    _datos = app.view_functions.get("mis_errores_datos")
    if _datos:
        def mis_errores_sin_clave(*a, **k):
            resp = _datos(*a, **k)
            if not es_aprendiz():
                return resp
            r0 = resp[0] if isinstance(resp, tuple) else resp
            if getattr(r0, "status_code", 200) != 200:
                return resp
            D = r0.get_json() or {}
            D.pop("claves", None)  # nunca sale la clave hacia el aprendiz
            conn = db()
            u = current_user()
            cid = (D.get("empresa") or {}).get("id")
            if not cid:
                return jsonify(D)
            claves = claves_de(conn, cid)
            ver = ver_correcto(conn, cid, u["id"])
            vered = {}
            for e in D.get("ejercicios") or []:
                vered[str(e["id"])] = veredicto(conn, cid, e, e.get("data") or {}, claves, resp_de(conn, e["id"], u["id"]), ver)
            D["veredictos"] = vered
            D["clave_privada"] = True
            return jsonify(D)
        app.view_functions["mis_errores_datos"] = mis_errores_sin_clave

    _guardar = app.view_functions.get("mis_errores_guardar")
    if _guardar:
        def guardar_con_veredicto(eid, *a, **k):
            resp = _guardar(eid, *a, **k)
            if not es_aprendiz():
                return resp
            r0 = resp[0] if isinstance(resp, tuple) else resp
            if getattr(r0, "status_code", 200) != 200:
                return resp
            try:
                D = r0.get_json() or {}
                conn = db()
                u = current_user()
                e = get_exercise(eid)
                data = json.loads(e["data"] or "{}")
                cid = e["company_id"]
                D["veredicto"] = veredicto(conn, cid, e, data, claves_de(conn, cid), resp_de(conn, eid, u["id"]), ver_correcto(conn, cid, u["id"]))
                return jsonify(D)
            except Exception:  # noqa: BLE001 · nunca dañar el guardado
                return resp
        app.view_functions["mis_errores_guardar"] = guardar_con_veredicto

    @app.post("/api/miserrores/<int:eid>/comprobar")
    @login_required
    def mis_errores_comprobar(eid):
        """✔ o ✘ de lo que el aprendiz va escribiendo, sin decirle el valor correcto."""
        e = get_exercise(eid)
        c = get_company(e["company_id"])
        if not can_view(c):
            return jsonify(error="No tienes acceso a este ejercicio."), 403
        d = request.get_json(force=True) or {}
        valores = d.get("valores") if isinstance(d.get("valores"), dict) else {}
        conn = db()
        data = json.loads(e["data"] or "{}")
        ref = ref_de(e, data)
        claves = claves_de(conn, e["company_id"])
        if ref not in claves:
            return jsonify(sin_clave=True, resultado={})
        r = conn.execute("SELECT hash, pasos FROM claves_res WHERE company_id=? AND ref=? AND tipo=?", (e["company_id"], ref, e["tipo"])).fetchone()
        if not r or r["hash"] != huella(claves[ref]):
            return jsonify(pendiente=True, resultado={})
        items = {it["key"]: it for p in json.loads(r["pasos"] or "[]") for it in p.get("items") or []}
        out = {}
        for key, v in list(valores.items())[:200]:
            it = items.get(str(key))
            if it is not None and not vacio(v):
                out[str(key)] = aceptado(str(v)[:60], it)
        return jsonify(resultado=out)

    # ------------------------------------------------------------ el navegador del instructor prepara las claves
    @app.get("/api/claves_res/pendientes")
    @instructor_required
    def claves_res_pendientes():
        conn = db()
        hechas = {(r["company_id"], r["ref"], r["tipo"]): r["hash"] for r in conn.execute("SELECT company_id, ref, tipo, hash FROM claves_res")}
        tipos = {}
        for e in conn.execute("SELECT id, company_id, tipo, data FROM exercises"):
            try:
                data = json.loads(e["data"] or "{}")
            except ValueError:
                data = {}
            tipos.setdefault((e["company_id"], ref_de(e, data)), set()).add(e["tipo"])
        out = []
        for r in conn.execute("SELECT company_id, ref, data FROM claves"):
            try:
                data = json.loads(r["data"] or "{}")
            except ValueError:
                data = {}
            h = huella(data)
            for t in sorted(tipos.get((r["company_id"], r["ref"]), ())):
                if hechas.get((r["company_id"], r["ref"], t)) != h:
                    out.append({"cid": r["company_id"], "ref": r["ref"], "tipo": t, "hash": h, "data": data})
        return jsonify(pendientes=out[:60], total=len(out))

    @app.put("/api/claves_res")
    @instructor_required
    def claves_res_guardar():
        d = request.get_json(force=True) or {}
        conn = db()
        n = 0
        for x in (d.get("lista") or [])[:60]:
            try:
                cid, ref, tipo, h = int(x["cid"]), str(x["ref"])[:40], str(x["tipo"])[:30], str(x["hash"])[:60]
                pasos = x.get("pasos") if isinstance(x.get("pasos"), list) else []
            except (KeyError, TypeError, ValueError):
                continue
            conn.execute("INSERT OR REPLACE INTO claves_res(company_id, ref, tipo, hash, pasos, updated_at) VALUES(?,?,?,?,?,?)",
                         (cid, ref, tipo, h, json.dumps(pasos, ensure_ascii=False), now()))
            n += 1
        conn.commit()
        return jsonify(ok=True, guardadas=n)

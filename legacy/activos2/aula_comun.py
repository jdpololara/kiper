"""Aula Contable común a los 3 talleres (Costos II, Activos I, Activos II) · 2026-11-29.

- Notas: cada ejercicio del taller es una actividad con nota automática (puntos que cuadran con la clave × escala).
  El instructor fija la escala y desde qué nota es Aprobado; puede cambiar una nota a mano.
- Talleres y guías: el instructor sube el taller (PDF u otro archivo) con instrucciones; el aprendiz lo ve en una ventana
  al entrar (o al entrar a la práctica), lo descarga y lo encuentra en el repositorio.
- Entregas: si el taller recibe entregas, el aprendiz sube sus archivos (como en Classroom); el instructor los descarga
  y califica (esa nota entra a Notas).
- Vocabulario: SENA (instructor, aprendiz, ficha, ambiente de formación, competencia…) u otra institución (docente,
  estudiante, grupo, aula, asignatura…). Lo aplica static/aula.js en pantalla.

Base de datos y archivos APARTE: /home/kiper/aula/aula.db y /home/kiper/aula/archivos/ (no toca data/ de ningún taller).
El MISMO archivo va en las 3 carpetas: los talleres comparten proceso y Python lo importa una sola vez. Por eso no guarda
nada a nivel de módulo: todo vive dentro de instalar().
Uso, al final de cada app:  import aula_comun; aula_comun.instalar(globals(), "activos1"|"activos2"|"costos")
"""
import io
import json
import os
import re
import secrets
import sqlite3
import zipfile
from datetime import datetime, timedelta, timezone

from flask import Response, g, jsonify, request, send_file, session

MAX_ARCHIVO = 10 * 1024 * 1024
EXT_OK = {"pdf", "doc", "docx", "xls", "xlsx", "xlsm", "ppt", "pptx", "csv", "txt", "png", "jpg", "jpeg", "gif", "webp", "zip", "odt", "ods", "odp"}
TIPOS = {"pdf": "application/pdf", "png": "image/png", "jpg": "image/jpeg", "jpeg": "image/jpeg", "gif": "image/gif", "webp": "image/webp",
         "txt": "text/plain; charset=utf-8", "csv": "text/csv; charset=utf-8"}
NOMBRES_TALLER = {"costos": "Costos II", "activos1": "Activos I", "activos2": "Activos II"}

VOCAB_SENA = {"instructor": "instructor", "instructores": "instructores", "aprendiz": "aprendiz", "aprendices": "aprendices",
              "ficha": "ficha", "fichas": "fichas", "ambiente": "ambiente de formación", "competencia": "competencia",
              "grupo_colab": "Grupo Colaborativo", "grupos_colab": "Grupos Colaborativos", "institucion": "SENA"}
VOCAB_OTRA = {"instructor": "docente", "instructores": "docentes", "aprendiz": "estudiante", "aprendices": "estudiantes",
              "ficha": "grupo", "fichas": "grupos", "ambiente": "aula", "competencia": "asignatura",
              "grupo_colab": "equipo de trabajo", "grupos_colab": "equipos de trabajo", "institucion": ""}

ESQUEMA = """
CREATE TABLE IF NOT EXISTS config (taller TEXT, ambito INTEGER, clave TEXT, valor TEXT, PRIMARY KEY (taller, ambito, clave));
CREATE TABLE IF NOT EXISTS notas_manual (taller TEXT, ambito INTEGER, ref TEXT, username TEXT, nota REAL, comentario TEXT,
    por TEXT, fecha TEXT, PRIMARY KEY (taller, ambito, ref, username));
CREATE TABLE IF NOT EXISTS actividad_cfg (taller TEXT, ambito INTEGER, ref TEXT, peso REAL DEFAULT 1, incluir INTEGER DEFAULT 1,
    PRIMARY KEY (taller, ambito, ref));
CREATE TABLE IF NOT EXISTS archivos (id INTEGER PRIMARY KEY, token TEXT UNIQUE, nombre TEXT, ruta TEXT, ext TEXT, tamano INTEGER,
    subido_por TEXT, fecha TEXT);
CREATE TABLE IF NOT EXISTS talleres (id INTEGER PRIMARY KEY, taller TEXT, ambito INTEGER, titulo TEXT, descripcion TEXT,
    archivo_id INTEGER, ejercicio_ref TEXT, recibe_entregas INTEGER DEFAULT 0, fecha_limite TEXT, mostrar_al_entrar INTEGER DEFAULT 1,
    publicado INTEGER DEFAULT 1, orden INTEGER DEFAULT 0, creado TEXT, borrado INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS entregas (id INTEGER PRIMARY KEY, taller_id INTEGER, username TEXT, nombre TEXT, archivo_id INTEGER,
    fecha TEXT, borrado INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS entrega_nota (taller_id INTEGER, username TEXT, comentario_ap TEXT, enviado TEXT, devuelto TEXT,
    PRIMARY KEY (taller_id, username));
CREATE TABLE IF NOT EXISTS vistos (taller_id INTEGER, username TEXT, fecha TEXT, PRIMARY KEY (taller_id, username));
CREATE TABLE IF NOT EXISTS practica_estado (taller TEXT, ambito INTEGER, ref TEXT, activa INTEGER DEFAULT 1, titulo TEXT, por TEXT,
    fecha TEXT, PRIMARY KEY (taller, ambito, ref));
"""


def ahora():
    return datetime.now(timezone(timedelta(hours=-5))).strftime("%Y-%m-%d %H:%M:%S")


def instalar(ns, taller):
    app = ns["app"]
    AQUI = os.path.dirname(os.path.abspath(ns.get("__file__") or __file__))
    BASE = os.environ.get("AULA_DIR") or os.path.join(os.path.dirname(AQUI), "aula")
    ARCH = os.path.join(BASE, "archivos")
    os.makedirs(ARCH, exist_ok=True)
    DBP = os.path.join(BASE, "aula.db")
    if (app.config.get("MAX_CONTENT_LENGTH") or 0) < MAX_ARCHIVO + 2 * 1024 * 1024:
        app.config["MAX_CONTENT_LENGTH"] = MAX_ARCHIVO + 2 * 1024 * 1024
    A1, A2, CO = taller == "activos1", taller == "activos2", taller == "costos"

    def con():
        c = sqlite3.connect(DBP, timeout=20)
        c.row_factory = sqlite3.Row
        return c

    c0 = con()
    c0.executescript(ESQUEMA)
    c0.commit()
    c0.close()

    def err(m, c=400):
        return jsonify({"error": m}), c

    # ------------------------------------------------------------------ usuario, ámbito (ficha) y aprendices
    def yo():
        try:
            u = ns["usuario"]() if not CO else ns["current_user"]()
        except Exception:
            u = None
        if u and not CO:
            g.u = u
        return u

    def es_instr(u):
        if not u or u.get("role") != "instructor":
            return False
        if CO:
            return True
        try:
            return not ns["corrigiendo"]()
        except Exception:
            return True

    def grupo_de(u):
        if CO:
            return u.get("company_id")
        return u.get("empresa_id")

    def ambito(u):
        if not A1:
            return 0
        if es_instr(u):
            return int(ns["ficha_actual"]() or 1)
        gr = grupo_de(u)
        return int(ns["ficha_de_empresa"](gr) if gr else 1)

    def grupos_del_ambito(amb):
        db = ns["db"]()
        if CO:
            return [dict(r) for r in db.execute("SELECT id, nombre FROM companies ORDER BY nombre")]
        if A1:
            return [dict(r) for r in db.execute("SELECT id, nombre FROM empresas WHERE grupo_id IS NULL AND ficha_id=? ORDER BY nombre", (amb,))]
        return [dict(r) for r in db.execute("SELECT id, nombre FROM empresas WHERE grupo_id IS NULL ORDER BY nombre")]

    def aprendices_de(gr):
        db = ns["db"]()
        if CO:
            q = "SELECT id, username, nombre FROM users WHERE company_id=? AND role='aprendiz' ORDER BY nombre"
        else:
            q = "SELECT id, username, nombre FROM users WHERE empresa_id=? AND role='aprendiz' AND COALESCE(activo,1)=1 ORDER BY nombre"
        return [dict(r) for r in db.execute(q, (gr,))]

    # ------------------------------------------------------------------ actividades automáticas (ejercicios) y sus resultados
    def ejercicios_y_resultados(amb, solo_user=None):
        """[(grupo, [aprendiz]), ...], actividades [{ref,titulo,fecha,publicado,cerrada}], res[(username, ref)] = (correctas, total, empezo)"""
        acts, res, grupos = {}, {}, []
        db = ns["db"]()
        for gr in grupos_del_ambito(amb):
            aps = aprendices_de(gr["id"])
            if solo_user:
                aps = [a for a in aps if a["username"] == solo_user]
                if not aps:
                    continue
            grupos.append((gr, aps))
            if CO:
                for e in db.execute("SELECT id, tipo, titulo, data FROM exercises WHERE company_id=? ORDER BY id", (gr["id"],)):
                    try:
                        d = json.loads(e["data"] or "{}")
                    except ValueError:
                        d = {}
                    ref = "c_" + (d.get("curso_ref") or e["tipo"] or str(e["id"]))
                    acts.setdefault(ref, {"ref": ref, "titulo": e["titulo"] or e["tipo"], "fecha": "", "publicado": 1, "cerrada": 0, "orden": e["id"]})
                    rr = {r["user_id"]: r for r in db.execute("SELECT user_id, correctas, total FROM respuestas WHERE exercise_id=?", (e["id"],))}
                    for a in aps:
                        r = rr.get(a["id"])
                        if r and r["total"]:
                            res[(a["username"], ref)] = (r["correctas"] or 0, r["total"], True)
                continue
            exs = ns["ejercicios_de"](gr["id"], False)
            for ej in exs:
                ref = f"ej{ej['id']}"
                cerr = bool(ej.get("cerrada")) or (A1 and not ej.get("practica_activa"))
                acts.setdefault(ref, {"ref": ref, "titulo": ej["titulo"], "fecha": ej.get("hasta") or "", "publicado": int(ej.get("publicado") or 0),
                                      "cerrada": int(cerr), "orden": (ej.get("orden") or 0) * 100000 + ej["id"],
                                      "sin_clave": not (ej.get("clave_id") or ej.get("clave_json"))})
            libro_base = {}
            for a in aps:
                for ej in exs:
                    try:
                        if A1:
                            lp = ns["libro_de"](gr["id"], a["id"], crear=False, xid=ej["id"])
                        else:
                            if a["id"] not in libro_base:
                                libro_base[a["id"]] = ns["libro_de"](gr["id"], a["id"], crear=False)
                            lp = libro_base[a["id"]]
                        if not lp:
                            continue
                        r = ns["comparar"](ej, lp)
                        if r.get("total") and not r.get("correctas") and not empezo(db, lp):
                            continue  # entró pero no ha hecho nada: sin nota (no un cero)
                        if r.get("total"):
                            res[(a["username"], f"ej{ej['id']}")] = (r["correctas"], r["total"], True)
                    except Exception:
                        app.logger.exception("aula: comparar")
        return grupos, sorted(acts.values(), key=lambda x: (x.get("fecha") or "9999", x["orden"])), res

    def empezo(db, lid):
        try:
            if A1:
                r = db.execute("SELECT COALESCE(tocado,0) FROM empresas WHERE id=?", (lid,)).fetchone()
                return bool(r and r[0])
            r = db.execute("SELECT COUNT(*) FROM documentos WHERE empresa_id=? AND estado='activo'", (lid,)).fetchone()
            return bool(r and r[0])
        except Exception:
            return True

    def cfg(c, amb):
        d = {"escala": 5.0, "aprobado_desde": 3.5, "ver": "ambos", "modo": "promedio", "decimales": 1, "peso_conceptos": 30}
        for r in c.execute("SELECT clave, valor FROM config WHERE taller=? AND ambito=?", (taller, amb)):
            try:
                d[r["clave"]] = json.loads(r["valor"])
            except ValueError:
                d[r["clave"]] = r["valor"]
        return d

    def desactivadas(c, amb):
        """2026-12-04: prácticas que el instructor desactivó: no salen en Notas, ni en el Excel, ni en lo pendiente del aprendiz."""
        return {r["ref"]: (r["titulo"] or r["ref"]) for r in c.execute(
            "SELECT ref, titulo FROM practica_estado WHERE taller=? AND ambito=? AND activa=0", (taller, amb))}

    def vocab(c):
        r = c.execute("SELECT valor FROM config WHERE taller='*' AND ambito=0 AND clave='vocabulario'").fetchone()
        try:
            v = json.loads(r["valor"]) if r else {}
        except ValueError:
            v = {}
        base = dict(VOCAB_SENA)
        base.update({k: x for k, x in (v.get("terminos") or {}).items() if isinstance(x, str) and x.strip()})
        return {"preset": v.get("preset") or "sena", "terminos": base}

    def calcular(amb, solo_user=None):
        c = con()
        C = cfg(c, amb)
        grupos, acts, res = ejercicios_y_resultados(amb, solo_user)
        des = desactivadas(c, amb)
        fuera = [{"ref": a["ref"], "titulo": a["titulo"]} for a in acts if a["ref"] in des]
        acts = [a for a in acts if a["ref"] not in des]
        # talleres con entregas = actividades calificadas a mano
        # si el taller es de una práctica, su entrega (conceptos) va justo al lado de la nota de la práctica
        pos = {a["ref"]: i for i, a in enumerate(acts)}
        extra = []
        for t in c.execute("SELECT * FROM talleres WHERE taller=? AND ambito=? AND recibe_entregas=1 AND borrado=0 ORDER BY id", (taller, amb)):
            if t["ejercicio_ref"] in des or f"t{t['id']}" in des:
                continue
            x = {"ref": f"t{t['id']}", "titulo": t["titulo"], "fecha": (t["fecha_limite"] or "")[:10], "publicado": t["publicado"],
                 "cerrada": 0, "orden": 10 ** 9 + t["id"], "entrega": True}
            pr = t["ejercicio_ref"]
            if pr and pr in pos:
                p_ = acts[pos[pr]]
                p_["con_conceptos"] = True
                # 2026-12-06: los conceptos ya NO son otra columna/nota: se mezclan dentro de la nota de la práctica
                p_["conceptos_ref"] = x["ref"]
                p_["conceptos_taller"] = t["id"]
            else:
                extra.append((10 ** 6 + t["id"], x))
        acts = [a for _, a in sorted([(i, a) for i, a in enumerate(acts)] + extra, key=lambda z: z[0])]
        man = {(r["username"], r["ref"]): dict(r) for r in c.execute("SELECT * FROM notas_manual WHERE taller=? AND ambito=?", (taller, amb))}
        acfg = {r["ref"]: dict(r) for r in c.execute("SELECT * FROM actividad_cfg WHERE taller=? AND ambito=?", (taller, amb))}
        entregados = {(r["taller_id"], r["username"]) for r in c.execute(
            "SELECT DISTINCT e.taller_id, e.username FROM entregas e JOIN talleres t ON t.id=e.taller_id WHERE t.taller=? AND t.ambito=? AND e.borrado=0", (taller, amb))}
        c.close()
        esc_, desde = float(C["escala"] or 5), float(C["aprobado_desde"] or 0)
        for a in acts:
            k = acfg.get(a["ref"]) or {}
            a["peso"] = float(k.get("peso") if k.get("peso") is not None else 1)
            a["incluir"] = int(k.get("incluir") if k.get("incluir") is not None else 1)
        filas = []
        for gr, aps in grupos:
            for ap in aps:
                notas, suma, pesos = {}, 0.0, 0.0
                for a in acts:
                    ref, n, auto, m = a["ref"], None, None, man.get((ap["username"], a["ref"]))
                    r = res.get((ap["username"], ref))
                    if r:
                        auto = round(r[0] / r[1] * esc_, 2) if r[1] else None
                    n = m["nota"] if m and m["nota"] is not None else auto
                    x = {"nota": n, "auto": auto, "manual": bool(m and m["nota"] is not None), "comentario": (m or {}).get("comentario") or "",
                         "puntos": f"{r[0]}/{r[1]}" if r else ""}
                    if a.get("entrega"):
                        x["entregado"] = (int(ref[1:]), ap["username"]) in entregados
                    if a.get("conceptos_ref"):
                        mc = man.get((ap["username"], a["conceptos_ref"]))
                        nc = mc["nota"] if mc and mc["nota"] is not None else None
                        x["sistema"], x["conceptos"] = n, nc
                        x["conceptos_entregado"] = (a["conceptos_taller"], ap["username"]) in entregados
                        if nc is not None:
                            w = min(max(float(C.get("peso_conceptos", 30) or 0), 0), 100) / 100.0
                            n = nc if n is None else round(n * (1 - w) + nc * w, 2)
                            x["nota"] = n
                    notas[ref] = x
                    if n is not None and a["incluir"] and a["publicado"]:
                        p = a["peso"] if C["modo"] == "pesos" else 1.0
                        suma += n * p
                        pesos += p
                fin = round(suma / pesos, 2) if pesos else None
                filas.append({"username": ap["username"], "nombre": ap["nombre"] or ap["username"], "uid": ap["id"], "grupo": gr["nombre"],
                              "grupo_id": gr["id"], "notas": notas, "final": fin,
                              "aprobado": None if fin is None else fin >= desde - 1e-9})
        return {"config": C, "actividades": acts, "filas": filas, "taller": taller, "nombre_taller": NOMBRES_TALLER[taller], "ambito": amb,
                "desactivadas": fuera}

    # ------------------------------------------------------------------ rutas: estado, notas
    @app.get("/api/aula/estado", endpoint="aula_estado")
    def _estado():
        u = yo()
        if not u:
            return jsonify({"usuario": None})
        amb = ambito(u)
        c = con()
        out = {"taller": taller, "nombre_taller": NOMBRES_TALLER[taller], "instructor": es_instr(u), "vocabulario": vocab(c),
               "config": cfg(c, amb), "ambito": amb}
        ts = [dict(r) for r in c.execute("SELECT t.id, t.titulo, t.ejercicio_ref, t.mostrar_al_entrar, t.recibe_entregas, t.fecha_limite, t.archivo_id, "
                                         "(SELECT 1 FROM vistos v WHERE v.taller_id=t.id AND v.username=?) visto FROM talleres t "
                                         "WHERE t.taller=? AND t.ambito=? AND t.publicado=1 AND t.borrado=0 ORDER BY t.orden, t.id",
                                         (u["username"], taller, amb))]
        des = desactivadas(c, amb)
        ts = [t for t in ts if t["ejercicio_ref"] not in des and f"t{t['id']}" not in des]
        out["desactivadas"] = sorted(des)
        if es_instr(u):
            out["talleres"] = len(ts)
            out["entregas_nuevas"] = c.execute("""SELECT COUNT(DISTINCT e.taller_id || '/' || e.username) FROM entregas e JOIN talleres t ON t.id=e.taller_id
                LEFT JOIN notas_manual n ON n.taller=t.taller AND n.ambito=t.ambito AND n.ref='t'||t.id AND n.username=e.username
                WHERE t.taller=? AND t.ambito=? AND e.borrado=0 AND t.borrado=0 AND n.nota IS NULL""", (taller, amb)).fetchone()[0]
        else:
            ent = {r["taller_id"] for r in c.execute("SELECT DISTINCT taller_id FROM entregas WHERE username=? AND borrado=0", (u["username"],))}
            out["por_ver"] = [{"id": t["id"], "titulo": t["titulo"], "ejercicio_ref": t["ejercicio_ref"]} for t in ts if t["mostrar_al_entrar"] and not t["visto"]]
            out["por_entregar"] = sum(1 for t in ts if t["recibe_entregas"] and t["id"] not in ent)
            out["practica_talleres"] = {t["ejercicio_ref"]: t["id"] for t in ts if t["ejercicio_ref"]}
        c.close()
        return jsonify(out)

    @app.get("/api/aula/notas", endpoint="aula_notas")
    def _notas():
        u = yo()
        if not u:
            return err("Inicie sesión", 401)
        amb = ambito(u)
        if es_instr(u):
            return jsonify(calcular(amb))
        r = calcular(amb, solo_user=u["username"])
        C = r["config"]
        acts = [a for a in r["actividades"] if a["publicado"]]
        fila = r["filas"][0] if r["filas"] else None
        if fila and C.get("ver") == "resultado":
            for x in fila["notas"].values():
                x["nota"] = None if x["nota"] is None else (1 if x["nota"] >= float(C["aprobado_desde"]) - 1e-9 else 0)
                x["solo_resultado"] = True
            fila["final"] = None if fila["final"] is None else (1 if fila["aprobado"] else 0)
        return jsonify({"config": C, "actividades": acts, "fila": fila, "nombre_taller": r["nombre_taller"]})

    @app.post("/api/aula/notas/config", endpoint="aula_notas_config")
    def _notas_cfg():
        u = yo()
        if not es_instr(u):
            return err("Solo el instructor", 403)
        d = request.get_json(force=True) or {}
        amb = ambito(u)
        c = con()
        for k in ("escala", "aprobado_desde", "ver", "modo", "peso_conceptos"):
            if k in d:
                v = d[k]
                if k in ("escala", "aprobado_desde", "peso_conceptos"):
                    try:
                        v = float(str(v).replace(",", "."))
                    except ValueError:
                        return err("Escriba un número")
                c.execute("INSERT OR REPLACE INTO config VALUES(?,?,?,?)", (taller, amb, k, json.dumps(v)))
        C = cfg(c, amb)
        if not (0 < float(C["aprobado_desde"]) <= float(C["escala"])):
            c.rollback()
            c.close()
            return err("La nota para aprobar debe estar entre 0 y la escala")
        c.commit()
        c.close()
        return jsonify({"ok": True})

    @app.post("/api/aula/notas/actividad", endpoint="aula_notas_actividad")
    def _notas_act():
        u = yo()
        if not es_instr(u):
            return err("Solo el instructor", 403)
        d = request.get_json(force=True) or {}
        amb, ref = ambito(u), str(d.get("ref") or "")
        c = con()
        r = c.execute("SELECT * FROM actividad_cfg WHERE taller=? AND ambito=? AND ref=?", (taller, amb, ref)).fetchone()
        peso = float(str(d.get("peso", r["peso"] if r else 1)).replace(",", ".") or 1)
        inc = int(bool(d.get("incluir", r["incluir"] if r else 1)))
        c.execute("INSERT OR REPLACE INTO actividad_cfg VALUES(?,?,?,?,?)", (taller, amb, ref, peso, inc))
        c.commit()
        c.close()
        return jsonify({"ok": True})

    @app.post("/api/aula/practicas/estado", endpoint="aula_practica_estado")
    def _practica_estado():
        """Activar o desactivar una práctica (ref ej<id>, c_<ref> o t<id>). Desactivada no sale en Notas ni en el Excel. No borra nada."""
        u = yo()
        if not es_instr(u):
            return err("Solo el instructor", 403)
        d = request.get_json(force=True) or {}
        ref = str(d.get("ref") or "").strip()[:60]
        if not re.fullmatch(r"(ej\d+|t\d+|c_[\w-]+)", ref):
            return err("Práctica no válida")
        activa = 1 if d.get("activa") else 0
        c = con()
        c.execute("INSERT OR REPLACE INTO practica_estado VALUES(?,?,?,?,?,?,?)",
                  (taller, ambito(u), ref, activa, str(d.get("titulo") or "")[:200], u["username"], ahora()))
        c.commit()
        c.close()
        return jsonify({"ok": True, "activa": activa})

    @app.post("/api/aula/notas/manual", endpoint="aula_notas_manual")
    def _notas_man():
        u = yo()
        if not es_instr(u):
            return err("Solo el instructor", 403)
        d = request.get_json(force=True) or {}
        amb, ref, us = ambito(u), str(d.get("ref") or ""), str(d.get("username") or "").lower()
        if not ref or not us:
            return err("Falta la actividad o el aprendiz")
        c = con()
        C = cfg(c, amb)
        nota = d.get("nota")
        if nota in ("", None):
            nota = None
        else:
            try:
                nota = float(str(nota).replace(",", "."))
            except ValueError:
                return err("Escriba un número")
            if not 0 <= nota <= float(C["escala"]):
                return err(f"La nota va de 0 a {C['escala']:g}")
        com = (d.get("comentario") or "").strip()[:1000]
        if nota is None and not com:
            c.execute("DELETE FROM notas_manual WHERE taller=? AND ambito=? AND ref=? AND username=?", (taller, amb, ref, us))
        else:
            c.execute("INSERT OR REPLACE INTO notas_manual VALUES(?,?,?,?,?,?,?,?)", (taller, amb, ref, us, nota, com, u["username"], ahora()))
        c.commit()
        c.close()
        return jsonify({"ok": True})

    @app.get("/api/aula/notas.xlsx", endpoint="aula_notas_xlsx")
    def _notas_xlsx():
        u = yo()
        if not es_instr(u):
            return err("Solo el instructor", 403)
        r = calcular(ambito(u))
        import excel_simple
        C, acts = r["config"], [a for a in r["actividades"] if a["publicado"]]
        filas = [["#Aprendiz", "Usuario", "Grupo Colaborativo"] + [a["titulo"] for a in acts] + ["Nota del taller", "Resultado"]]
        for f in r["filas"]:
            filas.append([f["nombre"], f["username"], f["grupo"]] + [f["notas"][a["ref"]]["nota"] for a in acts]
                         + [f["final"], "" if f["aprobado"] is None else ("Aprobado" if f["aprobado"] else "No aprobado")])
        filas += [[], [f"Escala 0 a {C['escala']:g}. Aprobado desde {C['aprobado_desde']:g}."]]
        data = excel_simple.escribir([("Notas", filas, [28, 14, 22] + [16] * len(acts) + [14, 14])])
        return Response(data, mimetype="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                        headers={"Content-Disposition": f"attachment; filename=Notas_{taller}.xlsx"})

    # ------------------------------------------------------------------ archivos
    def guardar_archivo(f, u):
        nombre = os.path.basename(f.filename or "archivo").strip() or "archivo"
        ext = nombre.rsplit(".", 1)[-1].lower() if "." in nombre else ""
        if ext not in EXT_OK:
            raise ValueError(f"Ese tipo de archivo (.{ext or '?'}) no se puede subir. Use PDF, Word, Excel, PowerPoint, imagen o ZIP.")
        data = f.read(MAX_ARCHIVO + 1)
        if len(data) > MAX_ARCHIVO:
            raise ValueError("El archivo pesa más de 10 MB. Redúzcalo o divídalo.")
        if not data:
            raise ValueError("El archivo está vacío")
        tok = secrets.token_hex(12)
        ruta = f"{tok}.{ext}"
        with open(os.path.join(ARCH, ruta), "wb") as fh:
            fh.write(data)
        c = con()
        aid = c.execute("INSERT INTO archivos(token,nombre,ruta,ext,tamano,subido_por,fecha) VALUES(?,?,?,?,?,?,?)",
                        (tok, nombre[:180], ruta, ext, len(data), u["username"], ahora())).lastrowid
        c.commit()
        c.close()
        return aid

    def puede_ver_archivo(u, aid):
        if es_instr(u):
            return True
        c = con()
        ok = c.execute("SELECT 1 FROM talleres WHERE archivo_id=? AND publicado=1 AND borrado=0 AND taller=?", (aid, taller)).fetchone() or \
            c.execute("SELECT 1 FROM entregas WHERE archivo_id=? AND username=?", (aid, u["username"])).fetchone()
        c.close()
        return bool(ok)

    @app.get("/api/aula/archivo/<int:aid>", endpoint="aula_archivo")
    def _archivo(aid):
        u = yo()
        if not u:
            return err("Inicie sesión", 401)
        if not puede_ver_archivo(u, aid):
            return err("No puede ver ese archivo", 403)
        c = con()
        a = c.execute("SELECT * FROM archivos WHERE id=?", (aid,)).fetchone()
        c.close()
        p = os.path.join(ARCH, a["ruta"]) if a else ""
        if not a or not os.path.exists(p):
            return err("El archivo ya no existe", 404)
        ver = request.args.get("ver") == "1" and a["ext"] in TIPOS
        return send_file(p, mimetype=TIPOS.get(a["ext"], "application/octet-stream"), as_attachment=not ver, download_name=a["nombre"],
                         max_age=0)

    # ------------------------------------------------------------------ talleres y guías
    def taller_json(t, c, u, instr):
        a = c.execute("SELECT id, nombre, ext, tamano FROM archivos WHERE id=?", (t["archivo_id"],)).fetchone() if t["archivo_id"] else None
        x = {k: t[k] for k in ("id", "titulo", "descripcion", "ejercicio_ref", "recibe_entregas", "fecha_limite", "mostrar_al_entrar", "publicado", "creado")}
        x["archivo"] = dict(a) if a else None
        x["vencido"] = bool(t["fecha_limite"] and t["fecha_limite"] < ahora()[:16].replace(" ", "T"))
        if instr:
            x["vistos"] = c.execute("SELECT COUNT(*) FROM vistos WHERE taller_id=?", (t["id"],)).fetchone()[0]
            x["entregas"] = c.execute("SELECT COUNT(DISTINCT username) FROM entregas WHERE taller_id=? AND borrado=0", (t["id"],)).fetchone()[0]
        else:
            x["visto"] = bool(c.execute("SELECT 1 FROM vistos WHERE taller_id=? AND username=?", (t["id"], u["username"])).fetchone())
            x["mis_archivos"] = [dict(r) for r in c.execute(
                "SELECT e.id, e.fecha, a.id archivo_id, a.nombre, a.tamano FROM entregas e JOIN archivos a ON a.id=e.archivo_id "
                "WHERE e.taller_id=? AND e.username=? AND e.borrado=0 ORDER BY e.id", (t["id"], u["username"]))]
            n = c.execute("SELECT nota, comentario FROM notas_manual WHERE taller=? AND ambito=? AND ref=? AND username=?",
                          (taller, t["ambito"], f"t{t['id']}", u["username"])).fetchone()
            en = c.execute("SELECT * FROM entrega_nota WHERE taller_id=? AND username=?", (t["id"], u["username"])).fetchone()
            x["calificado"] = dict(n) if n else None
            x["comentario_ap"] = en["comentario_ap"] if en else ""
        return x

    @app.get("/api/aula/talleres", endpoint="aula_talleres")
    def _talleres():
        u = yo()
        if not u:
            return err("Inicie sesión", 401)
        instr, amb = es_instr(u), ambito(u)
        c = con()
        q = "SELECT * FROM talleres WHERE taller=? AND ambito=? AND borrado=0" + ("" if instr else " AND publicado=1") + " ORDER BY orden, id DESC"
        des = desactivadas(c, amb)
        out = [taller_json(t, c, u, instr) for t in c.execute(q, (taller, amb)).fetchall()
               if instr or (t["ejercicio_ref"] not in des and f"t{t['id']}" not in des)]
        for x in out:
            x["desactivada"] = x["ejercicio_ref"] in des
        c.close()
        ejs = []
        if instr or CO:
            try:
                if CO:
                    db = ns["db"]()
                    vistos = set()
                    cid = None if instr else u.get("company_id")
                    sql = "SELECT id, tipo, titulo, data FROM exercises" + ("" if instr else " WHERE company_id=?") + " ORDER BY id"
                    for e in db.execute(sql, () if instr else (cid,)):
                        try:
                            d = json.loads(e["data"] or "{}")
                        except ValueError:
                            d = {}
                        ref = "c_" + (d.get("curso_ref") or e["tipo"])
                        if ref not in vistos and (instr or ref not in des):
                            vistos.add(ref)
                            ejs.append({"ref": ref, "titulo": e["titulo"] or e["tipo"], "id": e["id"], "desactivada": ref in des})
                else:
                    gs = grupos_del_ambito(amb)
                    vistos = set()
                    for gr in gs or [{"id": None}]:
                        for ej in ns["ejercicios_de"](gr["id"], False):
                            if ej["id"] not in vistos:
                                vistos.add(ej["id"])
                                ejs.append({"ref": f"ej{ej['id']}", "titulo": ej["titulo"], "desactivada": f"ej{ej['id']}" in des})
            except Exception:
                app.logger.exception("aula: ejercicios")
        return jsonify({"talleres": out, "ejercicios": ejs, "instructor": instr})

    @app.post("/api/aula/talleres", endpoint="aula_taller_guardar")
    def _taller_guardar():
        u = yo()
        if not es_instr(u):
            return err("Solo el instructor", 403)
        f = request.form
        titulo = (f.get("titulo") or "").strip()
        if not titulo:
            return err("Escriba el nombre del taller")
        amb = ambito(u)
        aid = None
        arch = request.files.get("archivo")
        if arch and arch.filename:
            try:
                aid = guardar_archivo(arch, u)
            except ValueError as e:
                return err(str(e))
        tid = int(f.get("id") or 0)
        vals = dict(titulo=titulo[:200], descripcion=(f.get("descripcion") or "").strip()[:5000], ejercicio_ref=(f.get("ejercicio_ref") or "").strip() or None,
                    recibe_entregas=1 if f.get("recibe_entregas") in ("1", "true", "on") else 0, fecha_limite=(f.get("fecha_limite") or "").strip() or None,
                    mostrar_al_entrar=1 if f.get("mostrar_al_entrar") in ("1", "true", "on") else 0,
                    publicado=1 if f.get("publicado") in ("1", "true", "on") else 0)
        c = con()
        if tid:
            t = c.execute("SELECT * FROM talleres WHERE id=? AND taller=?", (tid, taller)).fetchone()
            if not t:
                c.close()
                return err("Taller no encontrado", 404)
            if aid:
                vals["archivo_id"] = aid
            if f.get("quitar_archivo") == "1" and not aid:
                vals["archivo_id"] = None
            c.execute("UPDATE talleres SET " + ",".join(f"{k}=?" for k in vals) + " WHERE id=?", (*vals.values(), tid))
            if f.get("volver_a_mostrar") == "1":
                c.execute("DELETE FROM vistos WHERE taller_id=?", (tid,))
        elif vals["ejercicio_ref"] and c.execute("SELECT 1 FROM talleres WHERE taller=? AND ambito=? AND ejercicio_ref=? AND borrado=0",
                                                  (taller, amb, vals["ejercicio_ref"])).fetchone():
            c.close()
            return err("Esa práctica ya tiene su taller: use «Cambiar el taller»")
        else:
            tid = c.execute("INSERT INTO talleres(taller,ambito,titulo,descripcion,archivo_id,ejercicio_ref,recibe_entregas,fecha_limite,mostrar_al_entrar,publicado,creado) "
                            "VALUES(?,?,?,?,?,?,?,?,?,?,?)", (taller, amb, vals["titulo"], vals["descripcion"], aid, vals["ejercicio_ref"], vals["recibe_entregas"],
                                                            vals["fecha_limite"], vals["mostrar_al_entrar"], vals["publicado"], ahora())).lastrowid
        c.commit()
        c.close()
        return jsonify({"ok": True, "id": tid})

    @app.post("/api/aula/talleres/<int:tid>/borrar", endpoint="aula_taller_borrar")
    def _taller_borrar(tid):
        u = yo()
        if not es_instr(u):
            return err("Solo el instructor", 403)
        c = con()
        c.execute("UPDATE talleres SET borrado=1, publicado=0 WHERE id=? AND taller=?", (tid, taller))
        c.commit()
        c.close()
        return jsonify({"ok": True})

    @app.post("/api/aula/talleres/<int:tid>/visto", endpoint="aula_taller_visto")
    def _taller_visto(tid):
        u = yo()
        if not u:
            return err("Inicie sesión", 401)
        c = con()
        c.execute("INSERT OR IGNORE INTO vistos VALUES(?,?,?)", (tid, u["username"], ahora()))
        c.commit()
        c.close()
        return jsonify({"ok": True})

    # ------------------------------------------------------------------ entregas
    def taller_abierto(c, tid, u):
        t = c.execute("SELECT * FROM talleres WHERE id=? AND taller=? AND borrado=0 AND publicado=1", (tid, taller)).fetchone()
        if not t or not t["recibe_entregas"] or t["ambito"] != ambito(u):
            return None, "Este taller no recibe entregas"
        n = c.execute("SELECT nota FROM notas_manual WHERE taller=? AND ambito=? AND ref=? AND username=?", (taller, t["ambito"], f"t{tid}", u["username"])).fetchone()
        en = c.execute("SELECT devuelto FROM entrega_nota WHERE taller_id=? AND username=?", (tid, u["username"])).fetchone()
        if n and n["nota"] is not None and not (en and en["devuelto"]):
            return None, "El instructor ya calificó su entrega. Si necesita cambiarla, pídale que se la devuelva."
        return t, None

    @app.post("/api/aula/entregas/<int:tid>", endpoint="aula_entregar")
    def _entregar(tid):
        u = yo()
        if not u or es_instr(u):
            return err("Solo el aprendiz entrega", 403)
        c = con()
        t, m = taller_abierto(c, tid, u)
        c.close()
        if not t:
            return err(m)
        fs = [f for f in request.files.getlist("archivo") if f and f.filename]
        com = (request.form.get("comentario") or "").strip()[:2000]
        if not fs and not com:
            return err("Escoja el archivo que va a entregar")
        ids = []
        try:
            for f in fs:
                ids.append(guardar_archivo(f, u))
        except ValueError as e:
            return err(str(e))
        c = con()
        for aid in ids:
            c.execute("INSERT INTO entregas(taller_id,username,nombre,archivo_id,fecha) VALUES(?,?,?,?,?)", (tid, u["username"], u.get("nombre") or u["username"], aid, ahora()))
        c.execute("INSERT INTO entrega_nota(taller_id,username,comentario_ap,enviado) VALUES(?,?,?,?) ON CONFLICT(taller_id,username) DO UPDATE SET "
                  "comentario_ap=COALESCE(NULLIF(excluded.comentario_ap,''),comentario_ap), enviado=excluded.enviado, devuelto=NULL",
                  (tid, u["username"], com, ahora()))
        c.commit()
        c.close()
        return jsonify({"ok": True, "subidos": len(ids)})

    @app.post("/api/aula/entregas/archivo/<int:eid>/quitar", endpoint="aula_entrega_quitar")
    def _entrega_quitar(eid):
        u = yo()
        if not u:
            return err("Inicie sesión", 401)
        c = con()
        e = c.execute("SELECT * FROM entregas WHERE id=?", (eid,)).fetchone()
        if not e or (e["username"] != u["username"] and not es_instr(u)):
            c.close()
            return err("No encontrado", 404)
        if not es_instr(u):
            t, m = taller_abierto(c, e["taller_id"], u)
            if not t:
                c.close()
                return err(m)
        c.execute("UPDATE entregas SET borrado=1 WHERE id=?", (eid,))
        c.commit()
        c.close()
        return jsonify({"ok": True})

    @app.get("/api/aula/entregas/<int:tid>", endpoint="aula_entregas_ver")
    def _entregas_ver(tid):
        u = yo()
        if not es_instr(u):
            return err("Solo el instructor", 403)
        amb = ambito(u)
        c = con()
        t = c.execute("SELECT * FROM talleres WHERE id=? AND taller=?", (tid, taller)).fetchone()
        if not t:
            c.close()
            return err("No encontrado", 404)
        arch = {}
        for r in c.execute("SELECT e.id, e.username, e.fecha, a.id archivo_id, a.nombre, a.tamano, a.ext FROM entregas e JOIN archivos a ON a.id=e.archivo_id "
                           "WHERE e.taller_id=? AND e.borrado=0 ORDER BY e.id", (tid,)):
            arch.setdefault(r["username"], []).append(dict(r))
        notas = {r["username"]: dict(r) for r in c.execute("SELECT username, nota, comentario FROM notas_manual WHERE taller=? AND ambito=? AND ref=?",
                                                          (taller, amb, f"t{tid}"))}
        en = {r["username"]: dict(r) for r in c.execute("SELECT * FROM entrega_nota WHERE taller_id=?", (tid,))}
        C = cfg(c, amb)
        tj = taller_json(t, c, u, True)
        c.close()
        filas = []
        for gr in grupos_del_ambito(amb):
            for ap in aprendices_de(gr["id"]):
                fs = arch.get(ap["username"], [])
                e = en.get(ap["username"]) or {}
                ult = max((x["fecha"] for x in fs), default="")
                filas.append({"username": ap["username"], "nombre": ap["nombre"] or ap["username"], "grupo": gr["nombre"], "archivos": fs,
                              "ultima": ult, "tarde": bool(ult and t["fecha_limite"] and ult[:16] > t["fecha_limite"].replace("T", " ")[:16]),
                              "comentario_ap": e.get("comentario_ap") or "", "devuelto": e.get("devuelto"),
                              "nota": (notas.get(ap["username"]) or {}).get("nota"), "obs": (notas.get(ap["username"]) or {}).get("comentario") or ""})
        return jsonify({"taller": tj, "filas": filas, "config": C})

    @app.post("/api/aula/entregas/<int:tid>/devolver", endpoint="aula_entrega_devolver")
    def _entrega_devolver(tid):
        u = yo()
        if not es_instr(u):
            return err("Solo el instructor", 403)
        d = request.get_json(force=True) or {}
        us = str(d.get("username") or "").lower()
        c = con()
        c.execute("INSERT INTO entrega_nota(taller_id,username,devuelto) VALUES(?,?,?) ON CONFLICT(taller_id,username) DO UPDATE SET devuelto=excluded.devuelto",
                  (tid, us, ahora()))
        obs = (d.get("comentario") or "").strip()
        if obs:
            amb = ambito(u)
            c.execute("INSERT INTO notas_manual VALUES(?,?,?,?,NULL,?,?,?) ON CONFLICT(taller,ambito,ref,username) DO UPDATE SET comentario=excluded.comentario, nota=NULL",
                      (taller, amb, f"t{tid}", us, obs, u["username"], ahora()))
        c.commit()
        c.close()
        return jsonify({"ok": True})

    @app.get("/api/aula/entregas/<int:tid>/todo.zip", endpoint="aula_entregas_zip")
    def _entregas_zip(tid):
        u = yo()
        if not es_instr(u):
            return err("Solo el instructor", 403)
        c = con()
        t = c.execute("SELECT titulo FROM talleres WHERE id=? AND taller=?", (tid, taller)).fetchone()
        rs = c.execute("SELECT e.username, e.nombre ap, a.nombre, a.ruta FROM entregas e JOIN archivos a ON a.id=e.archivo_id WHERE e.taller_id=? AND e.borrado=0 ORDER BY e.username, e.id", (tid,)).fetchall()
        c.close()
        if not t:
            return err("No encontrado", 404)
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
            usados = set()
            for r in rs:
                p = os.path.join(ARCH, r["ruta"])
                if not os.path.exists(p):
                    continue
                carpeta = re.sub(r"[^\w\- ]", "", r["ap"] or r["username"]).strip() or r["username"]
                n = f"{carpeta}/{r['nombre']}"
                i = 2
                while n in usados:
                    n = f"{carpeta}/{i}_{r['nombre']}"
                    i += 1
                usados.add(n)
                z.write(p, n)
        nombre = re.sub(r"[^\w\-]+", "_", t["titulo"])[:60] or "entregas"
        return Response(buf.getvalue(), mimetype="application/zip", headers={"Content-Disposition": f"attachment; filename=Entregas_{nombre}.zip"})

    # ------------------------------------------------------------------ vocabulario / institución
    @app.post("/api/aula/vocabulario", endpoint="aula_vocabulario")
    def _vocab():
        u = yo()
        if not es_instr(u):
            return err("Solo el instructor", 403)
        d = request.get_json(force=True) or {}
        preset = d.get("preset") if d.get("preset") in ("sena", "otra", "propio") else "sena"
        base = VOCAB_SENA if preset == "sena" else VOCAB_OTRA
        ter = dict(base)
        if preset != "sena":
            for k, v in (d.get("terminos") or {}).items():
                if k in ter and isinstance(v, str) and v.strip():
                    ter[k] = v.strip()[:60]
        c = con()
        c.execute("INSERT OR REPLACE INTO config VALUES('*',0,'vocabulario',?)", (json.dumps({"preset": preset, "terminos": ter}),))
        c.commit()
        c.close()
        return jsonify({"ok": True})

    @app.get("/api/aula/espacio", endpoint="aula_espacio")
    def _espacio():
        u = yo()
        if not es_instr(u):
            return err("Solo el instructor", 403)
        tot = 0
        for n in os.listdir(ARCH):
            try:
                tot += os.path.getsize(os.path.join(ARCH, n))
            except OSError:
                pass
        return jsonify({"bytes": tot})

    if CO:
        instalar_practicas_costos(ns, app, con, err, yo, es_instr, desactivadas)


# ====================================================================== Costos II: crear, eliminar y desactivar prácticas (2026-12-04)
# En Costos cada Grupo Colaborativo tiene su propia copia del ejercicio dentro de su empresa. Una «práctica» = todos los
# ejercicios con la misma referencia (c_<curso_ref o tipo>), que es también la columna de Notas.
# - Crear: el instructor crea el ejercicio en las empresas que escoja (en blanco, ejemplo de clase, copia de un ejercicio o del banco),
#   sin cálculos, con la referencia nueva c_pr<número> → una sola columna en Notas.
# - Desactivar: no se borra nada; el aprendiz deja de verla (lista, tablero, abrirla, empezarla) y no sale en Notas ni en el Excel.
# - Eliminar: borra el ejercicio en las empresas (como «Borrar ejercicio»: queda la copia en el historial de cada empresa).
def instalar_practicas_costos(ns, app, con, err, yo, es_instr, desactivadas):
    db, log, now, TIPOS_C = ns["db"], ns["log"], ns["now"], ns["TIPOS"]
    PROPIAS = {"c_fabrica", "c_mes1", "c_mes2", "c_estandar", "c_abc"}  # las del Plan de clases (Mi Fábrica)

    def ref_de(tipo, data_txt):
        try:
            d = json.loads(data_txt or "{}") or {}
        except ValueError:
            d = {}
        return "c_" + (d.get("curso_ref") or tipo)

    def ocultas():
        c = con()
        try:
            return desactivadas(c, 0)
        finally:
            c.close()

    def aprendiz_sin_corregir():
        u = ns["current_user"]()
        return bool(u) and u.get("role") != "instructor" and not ns["corrigiendo"]()

    # ---------------- el aprendiz no ve las prácticas desactivadas
    @app.before_request
    def _pc_bloquear():
        p = request.path
        if not p.startswith("/api/") or not aprendiz_sin_corregir():
            return None
        des = None
        m = re.fullmatch(r"/api/ejercicios/(\d+)(/.*)?", p)
        if m:
            r = db().execute("SELECT tipo, data FROM exercises WHERE id=?", (int(m.group(1)),)).fetchone()
            des = ocultas()
            if r and ref_de(r["tipo"], r["data"]) in des:
                return err("Esta práctica está desactivada por el instructor.", 403)
        m = re.fullmatch(r"/api/empresas/\d+/ejercicios", p)
        if m and request.method == "POST":
            d = request.get_json(silent=True) or {}
            ref = "c_" + (((d.get("data") or {}).get("curso_ref")) or str(d.get("tipo") or ""))
            if ref in (des if des is not None else ocultas()):
                return err("Esta práctica está desactivada por el instructor.", 403)
        return None

    @app.after_request
    def _pc_filtrar(resp):
        try:
            p = request.path
            if request.method != "GET" or resp.status_code != 200 or not resp.is_json:
                return resp
            if not (re.fullmatch(r"/api/empresas/\d+", p) or p in ("/api/tablero", "/api/evaluacion")):
                return resp
            if not aprendiz_sin_corregir():
                return resp
            des = ocultas()
            if not des:
                return resp
            d = resp.get_json()
            ids = None

            def oculta_id(eid):
                nonlocal ids
                if ids is None:
                    ids = {r["id"] for r in db().execute("SELECT id, tipo, data FROM exercises") if ref_de(r["tipo"], r["data"]) in des}
                return eid in ids
            if "lista_ejercicios" in d:
                d["lista_ejercicios"] = [e for e in d["lista_ejercicios"] if not oculta_id(e["id"])]
                if "lista_imagenes" in d:
                    d["lista_imagenes"] = [i for i in d["lista_imagenes"] if not (i.get("exercise_id") and oculta_id(i["exercise_id"]))]
            for emp in d.get("empresas") or []:
                if isinstance(emp, dict) and "ejercicios" in emp:
                    emp["ejercicios"] = [e for e in emp["ejercicios"] if not oculta_id(e["id"])]
            if "asignados" in d:
                d["asignados"] = [e for e in d["asignados"] if not oculta_id(e["id"])]
            if "actividad" in d:
                d["actividad"] = [a for a in d["actividad"] if not (a.get("exercise_id") and oculta_id(a["exercise_id"]))]
            resp.set_data(json.dumps(d, ensure_ascii=False))
        except Exception:  # noqa: BLE001
            app.logger.exception("practicas costos: filtrar")
        return resp

    # ---------------- el instructor: lista, crear, activar/desactivar (ruta común), eliminar
    def solo_instr():
        u = yo()
        return u if es_instr(u) else None

    def empresa_ejemplo():
        try:
            return int(ns["setting"]("empresa_ejemplo") or 0)
        except (TypeError, ValueError):
            return 0

    @app.get("/api/aula/costos/practicas", endpoint="aula_costos_practicas")
    def _pc_lista():
        if not solo_instr():
            return err("Solo el instructor", 403)
        des = ocultas()
        ej = empresa_ejemplo()
        emps = [dict(r) for r in db().execute(
            "SELECT c.id, c.nombre, c.grupo, (SELECT COUNT(*) FROM users u WHERE u.company_id=c.id AND u.role='aprendiz') aprendices "
            "FROM companies c ORDER BY c.nombre")]
        for e in emps:
            e["ejemplo"] = e["id"] == ej
        nom = {e["id"]: e["nombre"] for e in emps}
        pr = {}
        for r in db().execute("SELECT id, company_id, tipo, titulo, data, updated_at FROM exercises ORDER BY id"):
            ref = ref_de(r["tipo"], r["data"])
            x = pr.setdefault(ref, {"ref": ref, "titulo": r["titulo"], "tipo": r["tipo"], "tipo_nombre": TIPOS_C.get(r["tipo"], r["tipo"]),
                                    "plan": ref in PROPIAS, "creada": bool(re.fullmatch(r"c_pr\d+", ref)), "evaluacion": ref == "c_evaluacion",
                                    "activa": ref not in des, "ejercicios": []})
            if r["company_id"] != ej and all(e["ejemplo"] for e in x["ejercicios"]):
                x["titulo"] = r["titulo"]
            x["ejercicios"].append({"id": r["id"], "empresa_id": r["company_id"], "empresa": nom.get(r["company_id"], "?"),
                                    "titulo": r["titulo"], "ejemplo": r["company_id"] == ej, "actualizado": r["updated_at"]})
        orden = ["c_fabrica", "c_mes1", "c_mes2", "c_estandar", "c_abc"]
        lista = sorted(pr.values(), key=lambda x: (orden.index(x["ref"]) if x["ref"] in orden else 99, x["ejercicios"][0]["id"]))
        fuentes = [{"id": r["id"], "titulo": r["titulo"], "tipo": r["tipo"], "empresa": nom.get(r["company_id"], "?")}
                   for r in db().execute("SELECT id, company_id, tipo, titulo FROM exercises ORDER BY company_id<>?, id", (ej,))]
        banco = [dict(r) for r in db().execute("SELECT id, tipo, titulo FROM banco ORDER BY tipo, id")]
        return jsonify({"practicas": lista, "empresas": emps, "fuentes": fuentes, "banco": banco, "tipos": TIPOS_C})

    def limpiar(data):
        data = json.loads(json.dumps(data or {}))
        for k in ("manual", "notas", "evaluacion"):
            data.pop(k, None)
        data["manual"], data["notas"] = {}, {}
        return data

    @app.post("/api/aula/costos/practicas", endpoint="aula_costos_practica_crear")
    def _pc_crear():
        u = solo_instr()
        if not u:
            return err("Solo el instructor", 403)
        d = request.get_json(force=True) or {}
        titulo = str(d.get("titulo") or "").strip()[:150]
        if len(titulo) < 3:
            return err("Escriba el nombre de la práctica")
        ref_existente = str(d.get("ref") or "")
        f = d.get("fuente") or {}
        conn = db()
        tipo = d.get("tipo")
        if f.get("clase") == "ejercicio":
            r = conn.execute("SELECT tipo, data FROM exercises WHERE id=?", (int(f.get("id") or 0),)).fetchone()
            if not r:
                return err("No encontré el ejercicio para copiar")
            tipo, base = r["tipo"], json.loads(r["data"] or "{}")
        elif f.get("clase") == "banco":
            r = conn.execute("SELECT tipo, data FROM banco WHERE id=?", (int(f.get("id") or 0),)).fetchone()
            if not r:
                return err("No encontré ese ejercicio del banco")
            tipo, base = r["tipo"], json.loads(r["data"] or "{}")
        else:
            base = d.get("data") or {}
        if tipo not in TIPOS_C:
            return err("Escoja el sistema de costeo")
        base = limpiar(base)
        if ref_existente and re.fullmatch(r"c_[\w-]+", ref_existente) and ref_existente not in PROPIAS:
            cref = ref_existente[2:]
        else:
            n = int(datetime.now().strftime("%y%m%d%H%M%S"))
            usados = [int(m_.group(1)) for r in conn.execute("SELECT tipo, data FROM exercises")
                      for m_ in [re.fullmatch(r"c_pr(\d+)", ref_de(r["tipo"], r["data"]))] if m_]
            cref = f"pr{max([n] + [x + 1 for x in usados])}"
        base["curso_ref"] = cref
        ids = [int(x) for x in (d.get("empresas") or []) if str(x).isdigit()]
        if not ids:
            return err("Escoja al menos una empresa")
        t = now()
        creados = []
        for cid in ids:
            if not conn.execute("SELECT 1 FROM companies WHERE id=?", (cid,)).fetchone():
                continue
            ya = [r["id"] for r in conn.execute("SELECT id, tipo, data FROM exercises WHERE company_id=?", (cid,)) if ref_de(r["tipo"], r["data"]) == "c_" + cref]
            if ya:
                continue
            txt = json.dumps(base, ensure_ascii=False)
            cur = conn.execute("INSERT INTO exercises(company_id, tipo, titulo, data, created_by, created_at, updated_by, updated_at) VALUES(?,?,?,?,?,?,?,?)",
                               (cid, tipo, titulo, txt, u["id"], t, u["id"], t))
            log(cid, "creó la práctica del instructor", f"{TIPOS_C[tipo]}: {titulo}", cur.lastrowid, txt)
            creados.append(cur.lastrowid)
        conn.commit()
        return jsonify({"ok": True, "ref": "c_" + cref, "creados": len(creados)})

    @app.post("/api/aula/costos/practicas/borrar", endpoint="aula_costos_practica_borrar")
    def _pc_borrar():
        u = solo_instr()
        if not u:
            return err("Solo el instructor", 403)
        d = request.get_json(force=True) or {}
        ref = str(d.get("ref") or "")
        if ref == "c_fabrica":
            return err("Mi Fábrica es la base de todas las sesiones: no se puede eliminar. Si no la quiere en Notas, desactívela.")
        solo = {int(x) for x in (d.get("ejercicios") or []) if str(x).isdigit()}
        conn = db()
        n = 0
        for r in conn.execute("SELECT * FROM exercises ORDER BY id").fetchall():
            if ref_de(r["tipo"], r["data"]) != ref or (solo and r["id"] not in solo):
                continue
            log(r["company_id"], "borró la práctica (instructor)", f"{TIPOS_C.get(r['tipo'], r['tipo'])}: {r['titulo']}", None, r["data"])
            conn.execute("UPDATE images SET exercise_id=NULL WHERE exercise_id=?", (r["id"],))
            conn.execute("UPDATE history SET exercise_id=NULL WHERE exercise_id=?", (r["id"],))
            conn.execute("DELETE FROM exercises WHERE id=?", (r["id"],))
            n += 1
        conn.commit()
        if not solo:
            c = con()
            c.execute("DELETE FROM practica_estado WHERE taller='costos' AND ambito=0 AND ref=?", (ref,))
            c.commit()
            c.close()
        return jsonify({"ok": True, "borrados": n})

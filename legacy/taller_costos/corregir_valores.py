"""v12.8 · El instructor corrige directamente los cálculos (casillas «Tu cálculo») de un aprendiz.

Se engancha al final de app.py:  import corregir_valores; corregir_valores.instalar(globals())
No crea tablas: escribe en «respuestas» (los cálculos de cada aprendiz) y deja constancia en el historial.
"""
import json


def instalar(ns):
    app, db, jsonify, request = ns["app"], ns["db"], ns["jsonify"], ns["request"]
    instructor_required, get_exercise, log, now = ns["instructor_required"], ns["get_exercise"], ns["log"], ns["now"]

    @app.put("/api/instructor/respuestas/<int:eid>/<int:uid>")
    @instructor_required
    def instructor_corrige_respuestas(eid, uid):
        e = get_exercise(eid)
        conn = db()
        a = conn.execute("SELECT id, nombre, role, company_id FROM users WHERE id=?", (uid,)).fetchone()
        if not a or a["role"] != "aprendiz":
            return jsonify(error="Aprendiz no encontrado."), 404
        if a["company_id"] != e["company_id"]:
            return jsonify(error="Ese aprendiz no es de esta empresa."), 400
        d = request.get_json(force=True) or {}
        cambios = d.get("cambios") if isinstance(d.get("cambios"), dict) else {}
        fila = conn.execute("SELECT data FROM respuestas WHERE exercise_id=? AND user_id=?", (eid, uid)).fetchone()
        try:
            data = json.loads(fila["data"] or "{}") if fila else {}
        except ValueError:
            data = {}
        detalle = []
        for k, v in cambios.items():
            k = str(k)[:80]
            nuevo = "" if v is None else str(v).strip()[:60]
            viejo = str(data.get(k, ""))
            if nuevo == viejo:
                continue
            if nuevo:
                data[k] = nuevo
            else:
                data.pop(k, None)
            etq = str((d.get("etiquetas") or {}).get(k) or k)[:80]
            detalle.append(f"{etq}: {viejo or '(vacío)'} → {nuevo or '(vacío)'}")
        if not detalle:
            return jsonify(ok=True, cambios=0)
        ok, tot = int(d.get("correctas") or 0), int(d.get("total") or 0)
        conn.execute("INSERT OR REPLACE INTO respuestas(exercise_id, user_id, data, correctas, total, updated_at) VALUES(?,?,?,?,?,?)",
                     (eid, uid, json.dumps(data, ensure_ascii=False), ok, tot, now()))
        log(e["company_id"], "corrigió los cálculos de " + a["nombre"], " · ".join(detalle)[:1500], eid)
        conn.commit()
        return jsonify(ok=True, cambios=len(detalle))

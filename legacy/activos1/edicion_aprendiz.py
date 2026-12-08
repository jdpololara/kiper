"""Edición de documentos por el aprendiz (2026-11-26).

El aprendiz puede editar sus propios documentos (el asiento y los datos de arriba, o los productos y valores de una
venta o compra) hasta MAX veces por documento. Después solo el instructor puede corregirlo. Usa las mismas rutas
que el instructor (PUT /api/documentos/<id> y POST /api/documentos/<id>/rehacer), con un permiso que dura solo esa
petición. No puede eliminar documentos.
"""
from functools import wraps

from flask import abort, g, jsonify

MAX = 3


def instalar(ns):
    app, db = ns["app"], ns["db"]
    orig_puede = ns["puede_corregir"]
    orig_marca = ns["_marca_correccion"]

    def max_de(uid):
        """v2026-11-28: el instructor fija el límite (mis_errores.py); None = sin límite. Sin configurar: MAX."""
        f = ns.get("limite_ediciones_de")
        try:
            return f(uid) if f else MAX
        except Exception:
            return MAX

    def _tabla():
        db().execute("CREATE TABLE IF NOT EXISTS ediciones_aprendiz(documento_id INTEGER PRIMARY KEY, n INTEGER NOT NULL DEFAULT 0)")

    def usadas(did):
        _tabla()
        r = db().execute("SELECT n FROM ediciones_aprendiz WHERE documento_id=?", (did,)).fetchone()
        return (r[0] if r else 0) or 0

    def puede_corregir():
        return bool(g.get("edit_apr")) or orig_puede()

    def marca(accion):
        n = g.get("edit_apr")
        if n:
            quien = g.u["nombre"] or g.u["username"]
            acc = "Editado" if accion.startswith("Corregido") else accion
            mx = max_de(g.u["id"])
            return f" [{acc} por el aprendiz {quien} el {ns['ahora']()} · edición {n}{'' if mx is None else ' de ' + str(mx)}]"
        return orig_marca(accion)

    ns["puede_corregir"] = puede_corregir
    ns["_marca_correccion"] = marca

    def es_aprendiz(u):
        return u and u["role"] != "instructor" and not ns["corrigiendo"]()

    def motivo(d, asiento):
        if d["estado"] != "activo":
            return "El documento está anulado"
        mx = max_de(g.u["id"]) if getattr(g, "u", None) else MAX
        if mx is not None and usadas(d["id"]) >= mx:
            return (f"Ya usó {'la edición' if mx == 1 else 'las ' + str(mx) + ' ediciones'} de {d['numero']}. Si necesita otro cambio, pídaselo al instructor."
                    if mx else f"El instructor no permite editar documentos. Si {d['numero']} tiene un error, pídale que se lo corrija o se lo devuelva.")
        if asiento and (d["asiento_estado"] if "asiento_estado" in d.keys() else None) == "pendiente":
            return "Primero elabore el asiento de este documento (está pendiente)."
        return None

    def envolver(ep, asiento):
        orig = app.view_functions.get(ep)
        if not orig:
            return

        @wraps(orig)
        def w(did, *a, **k):
            u = ns["usuario"]()
            if not es_aprendiz(u):
                return orig(did, *a, **k)
            g.u = u
            try:
                if orig_puede():   # documento devuelto por el instructor «por corregir»: no cuenta como edición
                    return orig(did, *a, **k)
            except Exception:
                pass
            e = ns["empresa_actual"]()
            d = db().execute("SELECT * FROM documentos WHERE id=? AND empresa_id=?", (did, e["id"])).fetchone()
            if not d:
                abort(404, "Documento no encontrado")
            m = motivo(d, asiento)
            if m:
                return jsonify({"error": m}), 403
            g.edit_apr = usadas(did) + 1
            try:
                resp = orig(did, *a, **k)
            finally:
                n = g.edit_apr
                g.edit_apr = None
            code = resp[1] if isinstance(resp, tuple) and len(resp) > 1 else getattr(resp, "status_code", 200)
            if code < 400:
                _tabla()
                db().execute("INSERT INTO ediciones_aprendiz(documento_id, n) VALUES(?, ?) ON CONFLICT(documento_id) DO UPDATE SET n=?", (did, n, n))
                db().commit()
            return resp
        app.view_functions[ep] = w

    envolver("api_editar_doc", True)
    envolver("corr_rehacer", False)

    @app.get("/api/documentos/<int:did>/ediciones", endpoint="ediciones_aprendiz")
    @ns["login_requerido"]
    def ediciones(did):
        e = ns["empresa_actual"]()
        d = db().execute("SELECT * FROM documentos WHERE id=? AND empresa_id=?", (did, e["id"])).fetchone()
        if not d:
            abort(404)
        n = usadas(did)
        mx = max_de(g.u["id"]) if g.u["role"] != "instructor" else MAX
        return jsonify({"max": mx if mx is not None else 999, "sin_limite": mx is None, "usadas": n, "quedan": 999 if mx is None else max(0, mx - n), "activo": d["estado"] == "activo",
                        "asiento_pendiente": ("asiento_estado" in d.keys() and d["asiento_estado"] == "pendiente"),
                        "aprendiz": es_aprendiz(g.u)})

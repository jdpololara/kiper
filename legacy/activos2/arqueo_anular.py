"""Activos I v1.67 · Anular un arqueo con supervisor y volver a empezar (pedido 2026-11-28).

- El instructor puede anular un arqueo en cualquier estado, también uno ya firmado (acta cerrada) y el acta
  automática del cierre que hizo el cajero solo (autocierre).
- Si el turno de caja quedó cerrado (por el arqueo de cierre o porque el cajero cerró), se DEVUELVE el cierre:
  el turno vuelve a quedar abierto, se borra el ajuste AC (faltante/sobrante) y la planilla de conteo,
  y las demás actas de cierre de ese turno quedan anuladas. El cajero vuelve a contar y a cerrar.
- «Volver a empezar»: se crea un arqueo nuevo, en «Designado, sin empezar», con el mismo cajero, supervisor,
  tipo e instrucciones. El anulado queda en «Arqueos anulados» para consulta.
- También: cuando el instructor reabre un turno desde la corrección de caja, el acta automática de ese cierre se anula.
Se instala al final de activos_app.py: `import arqueo_anular; arqueo_anular.instalar(globals())`.
"""
import json

from flask import abort, g, jsonify, request


def instalar(ns):
    app, db, rows, ahora = ns["app"], ns["db"], ns["rows"], ns["ahora"]
    instructor_requerido = ns["instructor_requerido"]

    def arqueo(aid):
        r = db().execute("SELECT * FROM pos_arqueos WHERE id=?", (aid,)).fetchone()
        if not r:
            abort(404, "Arqueo no encontrado")
        return dict(r)

    def turno(tid):
        r = db().execute("SELECT * FROM pos_turnos WHERE id=?", (tid,)).fetchone()
        return dict(r) if r else None

    def nota(aid, texto):
        r = db().execute("SELECT notas FROM pos_arqueos WHERE id=?", (aid,)).fetchone()
        try:
            L = json.loads(r["notas"] or "[]") if r else []
        except Exception:
            L = []
        u = g.u if isinstance(g.u, dict) else dict(g.u)
        L.append({"hora": ahora(), "quien": u.get("nombre") or u.get("username"), "rol": "instructor", "texto": texto[:600], "auto": True})
        db().execute("UPDATE pos_arqueos SET notas=? WHERE id=?", (json.dumps(L, ensure_ascii=False), aid))

    def ajuste_id(t):
        try:
            return ((json.loads(t.get("resumen") or "{}") or {}).get("ajuste") or {}).get("id")
        except Exception:
            return None

    def info(a):
        t = turno(a["turno_id"])
        otro = None
        if t and t["estado"] == "cerrado":
            o = db().execute("SELECT id FROM pos_turnos WHERE empresa_id=? AND usuario_id=? AND estado='abierto' AND id<>?",
                             (t["empresa_id"], t["usuario_id"], t["id"])).fetchone()
            otro = o["id"] if o else None
        return {"id": a["id"], "estado": a["estado"], "tipo": a["tipo"], "acta": a.get("acta_numero"),
                "turno": t and {"id": t["id"], "estado": t["estado"], "cerrado": t.get("cerrado"), "real": t.get("real"),
                                "diferencia": t.get("diferencia"), "ajuste": ajuste_id(t)},
                "otro_turno_abierto": otro, "puede_reiniciar": a["tipo"] != "autocierre" and bool(a.get("supervisor_id"))}

    def devolver_cierre(t, motivo, salvo=None):
        """Turno cerrado → abierto otra vez; borra ajuste AC, planilla y anula las actas de cierre de ese turno."""
        con = db()
        did = ajuste_id(t)
        if did and con.execute("SELECT 1 FROM documentos WHERE id=? AND empresa_id=?", (did, t["empresa_id"])).fetchone():
            con.execute("DELETE FROM asientos WHERE documento_id=?", (did,))
            con.execute("DELETE FROM documentos WHERE id=?", (did,))
        con.execute("UPDATE pos_turnos SET estado='abierto', cerrado=NULL, esperado=NULL, real=NULL, diferencia=NULL, conteo=NULL, "
                    "obs_cierre=NULL, resumen=NULL, cerrado_por=NULL WHERE id=?", (t["id"],))
        con.execute("DELETE FROM pos_conteos WHERE turno_id=?", (t["id"],))
        for o in rows(con.execute("SELECT id FROM pos_arqueos WHERE turno_id=? AND estado='cerrado' AND tipo IN ('cierre','autocierre') AND id<>?",
                                  (t["id"], salvo or 0))):
            con.execute("UPDATE pos_arqueos SET estado='anulado', motivo_anula=? WHERE id=?", (motivo, o["id"]))
            nota(o["id"], "Acta anulada: " + motivo)
        return did

    @app.get("/api/arqueos/<int:aid>/anular_info")
    @instructor_requerido
    def arq_anular_info(aid):
        return jsonify(info(arqueo(aid)))

    def api_arq_anular_v2(aid):
        a = arqueo(aid)
        if a["estado"] == "anulado":
            abort(400, "Este arqueo ya está anulado")
        d = request.get_json(force=True) or {}
        motivo = (d.get("motivo") or "").strip()[:500]
        devolver = d.get("devolver_cierre", True)
        reiniciar = d.get("reiniciar", True) and a["tipo"] != "autocierre" and bool(a.get("supervisor_id"))
        t = turno(a["turno_id"])
        hecho = []
        if devolver and t and t["estado"] == "cerrado":
            otro = db().execute("SELECT id FROM pos_turnos WHERE empresa_id=? AND usuario_id=? AND estado='abierto' AND id<>?",
                                (t["empresa_id"], t["usuario_id"], t["id"])).fetchone()
            if otro:
                abort(400, f"El cajero ya abrió otro turno (N.° {otro['id']}). Ciérrelo o elimínelo antes de devolver este cierre, "
                           "o quite la marca «Devolver también el cierre de caja».")
            did = devolver_cierre(t, "se devolvió el cierre del turno al anular el arqueo " + (a.get("acta_numero") or "N.° " + str(aid)), salvo=aid)
            hecho.append("el turno " + str(t["id"]) + " volvió a quedar abierto" + (" y se borró el ajuste de caja" if did else ""))
        db().execute("UPDATE pos_arqueos SET estado='anulado', motivo_anula=?, cerrado=COALESCE(cerrado, ?) WHERE id=?", (motivo, ahora(), aid))
        nota(aid, "Anula el arqueo" + (": " + motivo if motivo else "") + ". " + ("; ".join(hecho).capitalize() + ". " if hecho else "")
             + "La caja vuelve a operar.")
        nuevo = None
        if reiniciar:
            nuevo = db().execute("INSERT INTO pos_arqueos(turno_id,libro_id,grupo_id,ficha_id,cajero_id,supervisor_id,asignado_por,tipo,estado,creado,instrucciones,notas) "
                                 "VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",
                                 (a["turno_id"], a["libro_id"], a.get("grupo_id"), a.get("ficha_id"), a["cajero_id"], a["supervisor_id"],
                                  g.u["id"], a["tipo"], "asignado", ahora(), a.get("instrucciones"), "[]")).lastrowid
            nota(nuevo, f"Arqueo nuevo: el instructor anuló el arqueo N.° {aid}" + (": " + motivo if motivo else "") + ". Se empieza de nuevo.")
            hecho.append(f"quedó designado un arqueo nuevo (N.° {nuevo}) con el mismo supervisor")
        db().commit()
        return jsonify({"ok": True, "nuevo": nuevo, "hecho": hecho})

    # reemplaza la vista original (solo dejaba anular arqueos sin firmar y no tocaba el turno)
    for regla in app.url_map.iter_rules():
        if regla.rule == "/api/arqueos/<int:aid>/anular":
            app.view_functions[regla.endpoint] = instructor_requerido(api_arq_anular_v2)

    # reabrir un turno desde la corrección de caja: anular también el acta automática de ese cierre
    if "corr_turno_reabrir" in app.view_functions:
        _orig = app.view_functions["corr_turno_reabrir"]

        def corr_turno_reabrir_v2(tid):
            resp = _orig(tid)
            try:
                code = resp[1] if isinstance(resp, tuple) else getattr(resp, "status_code", 200)
                if code == 200:
                    t = turno(tid)
                    if t and t["estado"] == "abierto":
                        for o in rows(db().execute("SELECT id FROM pos_arqueos WHERE turno_id=? AND estado='cerrado' AND tipo IN ('cierre','autocierre')", (tid,))):
                            db().execute("UPDATE pos_arqueos SET estado='anulado', motivo_anula=? WHERE id=?",
                                         ("el instructor reabrió el turno", o["id"]))
                            nota(o["id"], "Acta anulada: el instructor reabrió el turno.")
                        db().commit()
            except Exception:
                app.logger.exception("anular acta al reabrir turno")
            return resp

        app.view_functions["corr_turno_reabrir"] = corr_turno_reabrir_v2

"""Aula Contable más sencilla, estilo Alegra (2026-12-06). Activos I y II (mismo archivo en las dos carpetas).

- Pone static/sencillo.js en la página DESPUÉS de firmas.js (así sus cambios al menú y a la barra quedan de últimos).
- Menú: grupo «Herramientas» con «Taller de esta empresa» de primero; el instructor cambia de empresa arriba
  (empresa principal del Grupo Colaborativo y sus empresas de taller); «Pasos de su empresa» queda plegado.
Nada de la base de datos cambia en esta parte.
"""
import os

AQUI_S = os.path.dirname(os.path.abspath(__file__))


def instalar(ns):
    app = ns["app"]

    vista_ix = app.view_functions.get("index")
    if vista_ix:
        def index_sencillo(*a, **k):
            r = vista_ix(*a, **k)
            try:
                html, st, h = r
                v = str(int(os.path.getmtime(os.path.join(AQUI_S, "static", "sencillo.js"))))
                html = html.replace("</body>", f'<script src="static/sencillo.js?v={v}"></script>\n</body>', 1)
                return html, st, h
            except Exception:  # noqa: BLE001
                return r
        app.view_functions["index"] = index_sencillo

    try:
        _cambiar_tipo_todo(ns)
    except Exception:  # noqa: BLE001
        app.logger.exception("sencillo: cambiar tipo")
    try:
        _sin_desactivadas(ns)
    except Exception:  # noqa: BLE001
        app.logger.exception("sencillo: desactivadas")
    try:
        _correo(ns)
    except Exception:  # noqa: BLE001
        app.logger.exception("sencillo: correo")
    try:
        _buscar(ns)
    except Exception:  # noqa: BLE001
        app.logger.exception("sencillo: buscar")


# ============================================================ Parte 3 (2026-12-06): cambiar CUALQUIER documento a otro tipo
# Se suma a corrige_todo.py (que ya pasa FV ↔ POS ↔ FC y RC ↔ CE ↔ CONS ↔ CC ↔ NB):
#   - Documento soporte (DS) entra con las ventas y compras: FC ↔ DS se cambia en el sitio (mismo asiento y kárdex);
#     FV/POS ↔ DS se devuelve el inventario y se registra otra vez, como las demás.
#   - Notas débito (NDV, NDC) entran con los documentos de solo asiento (recibo, egreso, comprobante…).
#   - Devoluciones (NCV, NCC), ajustes de inventario (AJ) y ajustes de arqueo (AC) pasan a Comprobante contable:
#     se devuelve lo que movieron en el inventario y se conserva el asiento para corregirlo con ✏️.
#   - Ventas y compras pasan a Cotización, Remisión u Orden de compra (sin contabilidad ni inventario), y esas
#     tres se cambian entre sí mientras estén abiertas.
COM_SIN_CONTA = {"COT": "Cotización", "REM": "Remisión", "OC": "Orden de compra"}
RUTA_COM = {"COT": "cotizaciones", "REM": "remisiones", "OC": "ordenes"}
A_CC = ("NCV", "NCC", "AJ", "AC")


def _cambiar_tipo_todo(ns):
    import json
    import re

    from flask import abort, g, jsonify, request

    import corrige_todo as CT

    app, db = ns["app"], ns["db"]
    NOMBRE_DOC = ns.get("NOMBRE_DOC", {})
    if "DS" not in CT.COMERCIALES:
        CT.COMERCIALES = tuple(CT.COMERCIALES) + ("DS",)
    for t in ("NDV", "NDC"):
        if t not in CT.SIMPLES:
            CT.SIMPLES = tuple(CT.SIMPLES) + (t,)
    v_tipos, v_camb = app.view_functions.get("ct_tipos"), app.view_functions.get("ct_cambiar")
    if not v_tipos or not v_camb:
        return
    lr = ns["login_requerido"]

    def nom(t):
        return COM_SIN_CONTA.get(t) or NOMBRE_DOC.get(t, t)

    def err(msg, code=400):
        return jsonify({"error": msg}), code

    def _doc(did):
        e = ns["empresa_actual"]()
        u = getattr(g, "u", None)
        if not u or not (u["role"] == "instructor" or ns["corrigiendo"]()):
            abort(403, "Solo el instructor puede cambiar el tipo de un documento")
        d = db().execute("SELECT * FROM documentos WHERE id=? AND empresa_id=?", (did, e["id"])).fetchone()
        if not d:
            abort(404, "Documento no encontrado")
        return e, dict(d)

    def hijos(did):
        return [r["numero"] for r in db().execute("SELECT numero FROM documentos WHERE aplica_a=? AND estado='activo'", (did,))]

    def extras(d):
        """Tipos que se suman a los de corrige_todo para este documento."""
        t, out = d["tipo"], []
        if d["estado"] != "activo":
            return out
        if t == "FC":
            out.append(("DS", "productos"))
        if t == "DS":
            out.append(("FC", "productos"))
        if t in A_CC:
            out.append(("CC", "asiento"))
        if t in ("FV", "POS", "FC", "DS") and not hijos(d["id"]):
            for x in (("COT", "REM") if t in ("FV", "POS") else ("OC",)):
                out.append((x, "comercial"))
        return out

    def marca(antes, tipo_antes):
        try:
            return ns["_marca_correccion"](f"Tipo cambiado (antes era {antes}, {nom(tipo_antes)})")
        except Exception:  # noqa: BLE001
            return f" [Tipo cambiado por el instructor el {ns['ahora']()} (antes era {antes})]"

    def limpiar(obs):
        return re.sub(r"\s*\[(Corregido|Anulado|Tipo cambiado|Productos corregidos)[^\]]*\]", "", (obs or "").strip())

    @lr
    def ct_tipos(did):
        e, d = _doc(did)
        r = v_tipos.__wrapped__(did) if hasattr(v_tipos, "__wrapped__") else v_tipos(did)
        x = r.get_json() if hasattr(r, "get_json") else None
        if not isinstance(x, dict):
            return r
        ya = {t["tipo"] for t in x.get("tipos") or []}
        for t, modo in extras(d):
            if t not in ya:
                x.setdefault("tipos", []).append({"tipo": t, "nombre": nom(t), "modo": modo})
        if x.get("tipos"):
            x["motivo"] = None
        for t in x.get("tipos") or []:
            t["nombre"] = nom(t["tipo"])
        return jsonify(x)

    @lr
    def ct_cambiar(did):
        e, doc = _doc(did)
        dd = dict(request.get_json(force=True) or {})
        nuevo = (dd.get("tipo") or "").upper()
        t0, eid, con, antes = doc["tipo"], e["id"], db(), doc["numero"]
        if doc["estado"] != "activo":
            return err("El documento está anulado.")
        # ---- FC ↔ DS: la misma compra con otro nombre (mismo asiento, mismo kárdex)
        if {t0, nuevo} == {"FC", "DS"} and not dd.get("items"):
            numero = ns["siguiente_numero"](eid, nuevo)
            con.execute("UPDATE documentos SET tipo=?, numero=?, observaciones=? WHERE id=?",
                        (nuevo, numero, (doc.get("observaciones") or "").strip() + marca(antes, t0), did))
            con.commit()
            return jsonify({"ok": True, "id": did, "numero": numero, "antes": antes, "tipo": nuevo, "nombre": nom(nuevo), "aplicados": []})
        # ---- devoluciones y ajustes → comprobante contable (se devuelve el inventario, queda el asiento)
        if t0 in A_CC and nuevo == "CC":
            try:
                r = ns["_anular_efectos"](eid, did, doc)
                if r is not None:
                    con.rollback()
                    return r
                numero = ns["siguiente_numero"](eid, "CC")
                sets = "tipo='CC', numero=?, observaciones=?, aplica_a=NULL"
                if "turno_id" in doc:
                    sets += ", turno_id=NULL"
                con.execute(f"UPDATE documentos SET {sets} WHERE id=?", (numero, (doc.get("observaciones") or "").strip() + marca(antes, t0), did))
                if dd.get("voltear"):
                    con.execute("UPDATE asientos SET debito=credito, credito=debito WHERE documento_id=?", (did,))
                con.commit()
            except Exception:
                con.rollback()
                raise
            return jsonify({"ok": True, "id": did, "numero": numero, "antes": antes, "tipo": "CC", "nombre": nom("CC"), "aplicados": []})
        # ---- venta / compra → cotización, remisión u orden de compra (sin contabilidad ni inventario)
        if nuevo in COM_SIN_CONTA:
            if (nuevo, "comercial") not in extras(doc):
                return err(f"{antes} no se puede pasar a «{nom(nuevo)}».")
            try:
                det = json.loads(doc.get("detalle") or "[]")
            except Exception:  # noqa: BLE001
                det = []
            its = det.get("items", []) if isinstance(det, dict) else (det if isinstance(det, list) else [])
            items, sub, iva = [], 0.0, 0.0
            for it in its:
                if not isinstance(it, dict):
                    continue
                cant = float(it.get("cantidad") or 0)
                if cant <= 0:
                    continue
                base = float(it.get("base") or 0) or cant * float(it.get("precio") or 0)
                v_iva = float(it.get("iva") or 0)
                items.append({"producto_id": it.get("producto_id"), "codigo": it.get("codigo") or "", "nombre": it.get("nombre") or it.get("descripcion") or "",
                              "cantidad": cant, "precio": float(it.get("precio") or (base / cant if cant else 0)),
                              "descuento": float(it.get("descuento_pct") or it.get("descuento") or 0), "iva_pct": float(it.get("iva_pct") or 0),
                              "base": base, "iva": v_iva})
                sub += base
                iva += v_iva
            if not items:
                return err(f"{antes} no tiene productos: no se puede pasar a «{nom(nuevo)}».")
            try:
                try:
                    ns["_revertir_inventario"](con, doc)
                except Exception as ex:  # noqa: BLE001
                    con.rollback()
                    return err(f"No se puede quitar {antes} como está: {getattr(ex, 'description', ex)}. "
                               "Lo que movió en el inventario ya se usó después; corrija primero esos documentos.")
                tiene_kx = con.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='kardex'").fetchone()
                if tiene_kx:
                    for pid, primero in con.execute("SELECT producto_id, MIN(id) FROM kardex WHERE documento_id=? GROUP BY producto_id", (did,)).fetchall():
                        if not con.execute("SELECT 1 FROM kardex WHERE producto_id=? AND id>? AND COALESCE(documento_id,0)!=?", (pid, primero, did)).fetchone():
                            con.execute("DELETE FROM kardex WHERE producto_id=? AND documento_id=?", (pid, did))
                    con.execute("UPDATE kardex SET documento_id=NULL WHERE documento_id=?", (did,))
                con.execute("DELETE FROM asientos WHERE documento_id=?", (did,))
                con.execute("DELETE FROM documentos WHERE id=?", (did,))
                pat = re.compile(r"^" + nuevo + r"-(\d+)$")
                n = max([int(m.group(1)) for (x,) in con.execute("SELECT numero FROM docs_comerciales WHERE empresa_id=? AND tipo=?", (eid, nuevo))
                         for m in [pat.match(x or "")] if m] + [0]) + 1
                numero = f"{nuevo}-{n:04d}"
                obs = limpiar(doc.get("observaciones")) + marca(antes, t0)
                nid = con.execute("INSERT INTO docs_comerciales(empresa_id,tipo,numero,fecha,tercero_id,subtotal,iva,total,detalle,observaciones,estado,usuario_id,creado) "
                                  "VALUES(?,?,?,?,?,?,?,?,?,?,'abierta',?,?)",
                                  (eid, nuevo, numero, doc["fecha"], doc["tercero_id"], sub, iva, sub + iva, json.dumps(items, ensure_ascii=False), obs,
                                   doc["usuario_id"], doc["creado"])).lastrowid
                tv = doc.get("turno_id")
                if tv and "corr_recalcular_cierre" in ns:
                    t = con.execute("SELECT estado FROM pos_turnos WHERE id=?", (tv,)).fetchone()
                    if t and t["estado"] == "cerrado":
                        ns["corr_recalcular_cierre"](eid, tv)
                con.commit()
            except Exception:
                con.rollback()
                raise
            return jsonify({"ok": True, "id": nid, "numero": numero, "antes": antes, "tipo": nuevo, "nombre": nom(nuevo), "aplicados": [],
                            "ruta": f"#/{RUTA_COM[nuevo]}/{nid}"})
        # ---- lo demás lo hace corrige_todo (FV/POS/FC/DS con productos, recibos, egresos, notas…)
        if nuevo == "DS" and t0 != "FC":
            g.forzar_tipo = "DS"
            try:
                return v_camb.__wrapped__(did) if hasattr(v_camb, "__wrapped__") else v_camb(did)
            finally:
                g.forzar_tipo = None
        return v_camb.__wrapped__(did) if hasattr(v_camb, "__wrapped__") else v_camb(did)

    app.view_functions["ct_tipos"] = ct_tipos
    app.view_functions["ct_cambiar"] = ct_cambiar

    # ---- cotización ↔ remisión ↔ orden de compra (mientras esté abierta)
    @app.post("/api/sencillo/com/<int:cid>/tipo", endpoint="sc_com_tipo")
    @lr
    def sc_com_tipo(cid):
        e = ns["empresa_actual"]()
        u = getattr(g, "u", None)
        if not u or not (u["role"] == "instructor" or ns["corrigiendo"]()):
            abort(403, "Solo el instructor puede cambiar el tipo de un documento")
        con = db()
        x = con.execute("SELECT * FROM docs_comerciales WHERE id=? AND empresa_id=?", (cid, e["id"])).fetchone()
        if not x:
            abort(404, "Documento no encontrado")
        x = dict(x)
        nuevo = ((request.get_json(force=True) or {}).get("tipo") or "").upper()
        if nuevo not in COM_SIN_CONTA or nuevo == x["tipo"]:
            return err("Escoja otro tipo")
        if x["estado"] != "abierta":
            return err(f"{x['numero']} ya está {x['estado']}: solo se cambia el tipo mientras está abierta.")
        pat = re.compile(r"^" + nuevo + r"-(\d+)$")
        n = max([int(m.group(1)) for (y,) in con.execute("SELECT numero FROM docs_comerciales WHERE empresa_id=? AND tipo=?", (e["id"], nuevo))
                 for m in [pat.match(y or "")] if m] + [0]) + 1
        numero = f"{nuevo}-{n:04d}"
        obs = (x.get("observaciones") or "").strip() + f" [Tipo cambiado por el instructor (antes era {x['numero']})]"
        con.execute("UPDATE docs_comerciales SET tipo=?, numero=?, observaciones=? WHERE id=?", (nuevo, numero, obs.strip(), cid))
        con.commit()
        return jsonify({"ok": True, "id": cid, "numero": numero, "antes": x["numero"], "ruta": f"#/{RUTA_COM[nuevo]}/{cid}"})


# ============================================================ Parte 4 (2026-12-06): correo interno «Bandeja de entrada»
# El instructor le manda a cada empresa (Grupo Colaborativo + empresa principal o de taller) sus documentos soporte
# (facturas, órdenes de compra, extractos…) como si fuera un correo. Los aprendices los reciben en la empresa donde
# están, los abren, y con «Registrar como …» van al formulario para registrarlos. También escriben y envían archivos o
# documentos del sistema al instructor o a otra empresa (otro Grupo Colaborativo). Todo queda dentro del taller.
ESQUEMA_CORREO = """
CREATE TABLE IF NOT EXISTS sc_correo (
  id INTEGER PRIMARY KEY, ficha_id INTEGER, de_uid INTEGER, de_nombre TEXT, de_firma INTEGER, de_xid INTEGER DEFAULT 0,
  para TEXT NOT NULL, firma_id INTEGER, xid INTEGER DEFAULT 0, para_uid INTEGER, asunto TEXT, cuerpo TEXT,
  doc TEXT, resp_a INTEGER, creado TEXT);
CREATE INDEX IF NOT EXISTS ix_sc_correo_f ON sc_correo(firma_id, xid);
CREATE TABLE IF NOT EXISTS sc_correo_arch (id INTEGER PRIMARY KEY, correo_id INTEGER, nombre TEXT, ruta TEXT, tam INTEGER);
CREATE TABLE IF NOT EXISTS sc_correo_visto (correo_id INTEGER, uid INTEGER, leido TEXT, registrado TEXT, PRIMARY KEY(correo_id, uid));
CREATE TABLE IF NOT EXISTS sc_remitente (id INTEGER PRIMARY KEY, xid INTEGER, nombre TEXT, nit TEXT, correo TEXT, tipo TEXT, creado TEXT);
CREATE TABLE IF NOT EXISTS sc_plan (id INTEGER PRIMARY KEY, xid INTEGER, rem_id INTEGER, asunto TEXT, cuerpo TEXT, llega TEXT, creado TEXT);
CREATE TABLE IF NOT EXISTS sc_plan_arch (id INTEGER PRIMARY KEY, plan_id INTEGER, nombre TEXT, ruta TEXT, tam INTEGER);
"""
MAX_ADJ = 10 * 1024 * 1024


def _correo(ns):
    import json
    import uuid

    from flask import abort, g, jsonify, request, send_from_directory
    from werkzeug.utils import secure_filename

    app, db, rows = ns["app"], ns["db"], ns["rows"]
    lr = ns["login_requerido"]

    def ahora():
        return ns["ahora"]()
    NOMBRE_DOC = ns.get("NOMBRE_DOC", {})
    CARP = os.path.join(ns["DATA"], "correo")
    os.makedirs(CARP, exist_ok=True)
    con = ns["sqlite3"].connect(ns["DB"], timeout=30)
    con.executescript(ESQUEMA_CORREO)
    cols = {r[1] for r in con.execute("PRAGMA table_info(sc_correo)")}
    for c_, t_ in (("llega", "TEXT"), ("rem_id", "INTEGER"), ("plan_id", "INTEGER"), ("para_correo", "TEXT")):
        if c_ not in cols:
            con.execute(f"ALTER TABLE sc_correo ADD COLUMN {c_} {t_}")
    con.commit()
    con.close()

    def err(msg, code=400):
        return jsonify({"error": msg}), code

    def es_instr():
        return g.u["role"] == "instructor" and not ns["corrigiendo"]()

    def nombre_u(u):
        return ((u["nombre"] if "nombre" in u.keys() else None) or u["username"] or "?").strip()

    def ficha_de(firma):
        try:
            return ns["ficha_de_empresa"](firma)
        except Exception:  # noqa: BLE001
            return None

    def contexto():
        """(firma, xid, libro) de donde está trabajando el aprendiz; para el instructor, de la empresa que tiene abierta."""
        try:
            e = ns["empresa_actual"]()
        except Exception:  # noqa: BLE001
            if es_instr():
                return None, 0, None
            gid = g.u["empresa_id"]
            return gid, 0, None
        return (e.get("grupo_id") or e["id"]), (e.get("ejercicio_id") or 0), e["id"]

    def titulo_xid(xid):
        if not xid:
            return "Empresa principal"
        r = db().execute("SELECT titulo FROM ejercicios WHERE id=?", (xid,)).fetchone()
        return r["titulo"] if r else f"Empresa {xid}"

    def nombre_firma(fid):
        if not fid:
            return "Todos los Grupos Colaborativos"
        r = db().execute("SELECT nombre FROM empresas WHERE id=?", (fid,)).fetchone()
        return r["nombre"] if r else "?"

    def visible(m):
        """¿El usuario puede ver este correo?"""
        u = g.u
        if es_instr():
            return True
        if m["de_uid"] == u["id"]:
            return True
        if (m.get("llega") or "") > ahora():
            return False
        if m["para"] == "aprendiz":
            return m["para_uid"] == u["id"]
        if m["para"] != "empresa":
            return False
        gid = u["empresa_id"]
        if m["para_uid"] and m["para_uid"] != u["id"]:
            return False
        if m["firma_id"]:
            return m["firma_id"] == gid
        return m["ficha_id"] == ficha_de(gid)

    def recibidos_aprendiz(gid, xid):
        u = g.u
        q = ("SELECT * FROM sc_correo WHERE de_uid!=? AND ((para='aprendiz' AND para_uid=?) OR (para='empresa' AND xid=? AND "
             "(firma_id=? OR (firma_id IS NULL AND ficha_id=?)) AND (para_uid IS NULL OR para_uid=?))) AND COALESCE(llega,'')<=? "
             "ORDER BY COALESCE(llega, creado) DESC, id DESC LIMIT 300")
        return rows(db().execute(q, (u["id"], u["id"], xid, gid, ficha_de(gid), u["id"], ahora())))

    def resumen(m, uid):
        v = db().execute("SELECT leido, registrado FROM sc_correo_visto WHERE correo_id=? AND uid=?", (m["id"], uid)).fetchone()
        n = db().execute("SELECT COUNT(*) FROM sc_correo_arch WHERE correo_id=?", (m["id"],)).fetchone()[0]
        para = ("Instructor" if m["para"] == "instructor" else
                (nombre_firma(m["firma_id"]) + " · " + titulo_xid(m["xid"])) if m["para"] == "empresa" else "")
        if m["para_uid"]:
            r = db().execute("SELECT nombre, username FROM users WHERE id=?", (m["para_uid"],)).fetchone()
            if r:
                para = (para + " · " if para else "") + nombre_u(r)
        if m.get("para_correo"):
            para = m["para_correo"] + (" (le llega a usted)" if es_instr() else "")
        de = m["de_nombre"] or "?"
        if m["de_firma"]:
            de += " · " + nombre_firma(m["de_firma"]) + ("" if m["de_xid"] is None else " · " + titulo_xid(m["de_xid"]))
        if m.get("rem_id"):
            r = db().execute("SELECT nombre, correo FROM sc_remitente WHERE id=?", (m["rem_id"],)).fetchone()
            if r:
                de = (r["nombre"] or de) + (f" <{r['correo']}>" if r["correo"] else "")
            if not es_instr():
                try:
                    para = ns["empresa_actual"]().get("nombre") or para
                except Exception:  # noqa: BLE001
                    pass
        return {"id": m["id"], "asunto": m["asunto"] or "(sin asunto)", "de": de, "para": para, "creado": m.get("llega") or m["creado"],
                "leido": bool(v and v["leido"]), "registrado": v["registrado"] if v else None, "adjuntos": n, "con_doc": bool(m["doc"]),
                "vista": (m["cuerpo"] or "")[:90]}

    def sin_desact(ms):
        fuera = _desactivadas_ids(ns)
        if not fuera:
            return ms
        return [m for m in ms if not ((m.get("xid") or 0) in fuera or (m.get("de_xid") or 0) in fuera)]

    def buscar_correo(q):
        u = g.u
        lk = f"%{q}%"
        if es_instr():
            ms = rows(db().execute("SELECT * FROM sc_correo WHERE (de_uid=? OR para='instructor') AND (asunto LIKE ? OR cuerpo LIKE ? OR de_nombre LIKE ?) ORDER BY id DESC LIMIT 30",
                                   (u["id"], lk, lk, lk)))
        else:
            gid, xid, _ = contexto()
            mios = rows(db().execute("SELECT * FROM sc_correo WHERE de_uid=? ORDER BY id DESC LIMIT 300", (u["id"],)))
            ms = [m for m in (recibidos_aprendiz(gid, xid) if gid else []) + mios
                  if q.lower() in ((m["asunto"] or "") + " " + (m["cuerpo"] or "") + " " + (m["de_nombre"] or "")).lower()]
        return [{"t": m["asunto"] or "(sin asunto)", "s": f"{m['de_nombre'] or ''} · {(m['creado'] or '')[:10]}", "h": f"#/correo/{m['id']}"} for m in sin_desact(ms)]
    ns["_sc_correo_buscar"] = buscar_correo

    @app.get("/api/correo", endpoint="sc_correo_lista")
    @lr
    def sc_correo_lista():
        caja = request.args.get("caja") or "recibidos"
        u = g.u
        if es_instr():
            f = ns["ficha_actual"]()
            if caja == "enviados":
                ms = rows(db().execute("SELECT * FROM sc_correo WHERE de_uid=? AND plan_id IS NULL ORDER BY id DESC LIMIT 300", (u["id"],)))
            else:
                ms = rows(db().execute("SELECT * FROM sc_correo WHERE para='instructor' AND (ficha_id IS NULL OR ficha_id=?) ORDER BY id DESC LIMIT 300", (f,)))
            return jsonify({"instructor": True, "caja": caja, "correos": [resumen(m, u["id"]) for m in sin_desact(ms)]})
        gid, xid, _ = contexto()
        if not gid:
            return jsonify({"caja": caja, "correos": [], "empresa": None})
        ms = rows(db().execute("SELECT * FROM sc_correo WHERE de_uid=? ORDER BY id DESC LIMIT 300", (u["id"],))) if caja == "enviados" else recibidos_aprendiz(gid, xid)
        return jsonify({"caja": caja, "correos": [resumen(m, u["id"]) for m in sin_desact(ms)], "empresa": nombre_firma(gid) + " · " + titulo_xid(xid)})

    @app.get("/api/correo/sin_leer", endpoint="sc_correo_sin_leer")
    @lr
    def sc_correo_sin_leer():
        u = g.u
        if es_instr():
            ms = sin_desact(rows(db().execute("SELECT id, xid, de_xid FROM sc_correo WHERE para='instructor' AND (ficha_id IS NULL OR ficha_id=?)", (ns["ficha_actual"](),))))
        else:
            gid, xid, _ = contexto()
            ms = recibidos_aprendiz(gid, xid) if gid else []
        if not ms:
            return jsonify({"n": 0})
        ids = [m["id"] for m in ms]
        leidos = {r[0] for r in db().execute(f"SELECT correo_id FROM sc_correo_visto WHERE uid=? AND leido IS NOT NULL AND correo_id IN ({','.join('?' * len(ids))})", (u["id"], *ids))}
        return jsonify({"n": sum(1 for i in ids if i not in leidos)})

    def uno(cid):
        m = db().execute("SELECT * FROM sc_correo WHERE id=?", (cid,)).fetchone()
        if not m or not visible(dict(m)):
            abort(404, "Correo no encontrado")
        return dict(m)

    def destinatarios(m):
        """Aprendices que deben recibir un correo a una empresa (para «Leído por»)."""
        if m["para"] == "aprendiz":
            ids = [m["para_uid"]]
        elif m["para"] == "empresa":
            if m["para_uid"]:
                ids = [m["para_uid"]]
            elif m["firma_id"]:
                ids = [r[0] for r in db().execute("SELECT id FROM users WHERE empresa_id=? AND role='aprendiz' AND activo=1", (m["firma_id"],))]
            else:
                ids = [r[0] for r in db().execute("SELECT u.id FROM users u JOIN empresas e ON e.id=u.empresa_id WHERE u.role='aprendiz' AND u.activo=1 "
                                                   "AND e.grupo_id IS NULL AND COALESCE(e.ficha_id,1)=?", (m["ficha_id"] or 1,))]
        else:
            return []
        out = []
        for uid in ids:
            r = db().execute("SELECT u.nombre, u.username, v.leido, v.registrado FROM users u LEFT JOIN sc_correo_visto v ON v.uid=u.id AND v.correo_id=? WHERE u.id=?", (m["id"], uid)).fetchone()
            if r:
                out.append({"uid": uid, "nombre": nombre_u(r), "leido": r["leido"], "registrado": r["registrado"]})
        return sorted(out, key=lambda x: x["nombre"].lower())

    @app.get("/api/correo/<int:cid>", endpoint="sc_correo_ver")
    @lr
    def sc_correo_ver(cid):
        m = uno(cid)
        u = g.u
        if m["de_uid"] != u["id"]:
            db().execute("INSERT INTO sc_correo_visto(correo_id, uid, leido) VALUES(?,?,?) ON CONFLICT(correo_id, uid) DO UPDATE SET leido=COALESCE(leido, excluded.leido)",
                         (cid, u["id"], ahora()))
            db().commit()
        x = resumen(m, u["id"])
        x.update({"cuerpo": m["cuerpo"] or "", "doc": json.loads(m["doc"]) if m["doc"] else None, "mio": m["de_uid"] == u["id"],
                  "puede_responder": True,
                  "archivos": rows(db().execute("SELECT id, nombre, tam FROM sc_correo_arch WHERE correo_id=? ORDER BY id", (cid,)))})
        if es_instr() and m["de_uid"] == u["id"]:
            x["destinatarios"] = destinatarios(m)
        return jsonify(x)

    @app.post("/api/correo/<int:cid>/registrado", endpoint="sc_correo_registrado")
    @lr
    def sc_correo_registrado(cid):
        uno(cid)
        como = ((request.get_json(force=True) or {}).get("como") or "registrado")[:80]
        db().execute("INSERT INTO sc_correo_visto(correo_id, uid, leido, registrado) VALUES(?,?,?,?) ON CONFLICT(correo_id, uid) DO UPDATE SET registrado=excluded.registrado",
                     (cid, g.u["id"], ahora(), f"{como} · {ahora()}"))
        db().commit()
        return jsonify({"ok": True})

    @app.get("/api/correo/arch/<int:aid>", endpoint="sc_correo_arch")
    @lr
    def sc_correo_arch(aid):
        a = db().execute("SELECT * FROM sc_correo_arch WHERE id=?", (aid,)).fetchone()
        if not a:
            abort(404)
        uno(a["correo_id"])
        return send_from_directory(CARP, a["ruta"], download_name=a["nombre"], as_attachment=request.args.get("bajar") == "1")

    @app.get("/api/correo/destinos", endpoint="sc_correo_destinos")
    @lr
    def sc_correo_destinos():
        if es_instr():
            f = ns["ficha_actual"]()
            fs = rows(db().execute("SELECT id, nombre FROM empresas WHERE grupo_id IS NULL AND COALESCE(ficha_id,1)=? ORDER BY nombre", (f,)))
            for x in fs:
                x["empresas"] = [{"xid": 0, "titulo": "Empresa principal"}] + [{"xid": e["id"], "titulo": e["titulo"]} for e in ns["ejercicios_de"](x["id"], False)]
                x["aprendices"] = [{"uid": a["id"], "nombre": nombre_u(a)} for a in db().execute(
                    "SELECT id, nombre, username FROM users WHERE empresa_id=? AND role='aprendiz' AND activo=1 ORDER BY nombre, username", (x["id"],))]
            return jsonify({"instructor": True, "firmas": fs})
        gid, xid, _ = contexto()
        if not gid:
            return jsonify({"firmas": []})
        f = ficha_de(gid)
        otras = rows(db().execute("SELECT id, nombre FROM empresas WHERE grupo_id IS NULL AND COALESCE(ficha_id,1)=? AND id!=? ORDER BY nombre", (f or 1, gid)))
        sug = rows(db().execute("SELECT nombre, correo, tipo FROM sc_remitente WHERE xid=? ORDER BY nombre", (xid,))) if xid else []
        return jsonify({"firmas": otras, "xid": xid, "empresa": titulo_xid(xid), "sugeridos": sug})

    @app.get("/api/correo/mis_docs", endpoint="sc_correo_mis_docs")
    @lr
    def sc_correo_mis_docs():
        try:
            e = ns["empresa_actual"]()
        except Exception:  # noqa: BLE001
            return jsonify([])
        ds = rows(db().execute("SELECT d.id, d.tipo, d.numero, d.fecha, d.total, t.nombre tercero FROM documentos d LEFT JOIN terceros t ON t.id=d.tercero_id "
                               "WHERE d.empresa_id=? AND d.estado='activo' ORDER BY d.fecha DESC, d.id DESC LIMIT 300", (e["id"],)))
        for d in ds:
            d["nombre"] = NOMBRE_DOC.get(d["tipo"], d["tipo"])
        if db().execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='docs_comerciales'").fetchone():
            for d in rows(db().execute("SELECT c.id, c.tipo, c.numero, c.fecha, c.total, t.nombre tercero FROM docs_comerciales c LEFT JOIN terceros t ON t.id=c.tercero_id "
                                       "WHERE c.empresa_id=? AND c.estado!='anulada' ORDER BY c.fecha DESC, c.id DESC LIMIT 100", (e["id"],))):
                d["nombre"] = COM_SIN_CONTA.get(d["tipo"], d["tipo"])
                d["id"] = "c" + str(d["id"])
                ds.append(d)
        return jsonify(ds)

    def foto_doc(ref):
        """Copia del documento del sistema (como quedó al enviarlo), para que el otro lo vea aunque no tenga ese libro."""
        e = ns["empresa_actual"]()
        emp = {"nombre": e.get("nombre"), "nit": e.get("nit"), "direccion": e.get("direccion")}
        if str(ref).startswith("c"):
            r = db().execute("SELECT c.*, t.nombre tercero, t.doc tercero_doc FROM docs_comerciales c LEFT JOIN terceros t ON t.id=c.tercero_id WHERE c.id=? AND c.empresa_id=?",
                             (int(str(ref)[1:]), e["id"])).fetchone()
            if not r:
                abort(404, "Documento no encontrado")
            its = json.loads(r["detalle"] or "[]")
            return {"tipo": r["tipo"], "nombre": COM_SIN_CONTA.get(r["tipo"], r["tipo"]), "numero": r["numero"], "fecha": r["fecha"], "empresa": emp,
                    "tercero": r["tercero"], "tercero_doc": r["tercero_doc"], "subtotal": r["subtotal"], "iva": r["iva"], "total": r["total"],
                    "items": [{"nombre": i.get("nombre"), "cantidad": i.get("cantidad"), "precio": i.get("precio"), "iva": i.get("iva"), "total": (i.get("base") or 0) + (i.get("iva") or 0)} for i in its],
                    "asiento": [], "observaciones": r["observaciones"]}
        r = db().execute("SELECT d.*, t.nombre tercero, t.doc tercero_doc FROM documentos d LEFT JOIN terceros t ON t.id=d.tercero_id WHERE d.id=? AND d.empresa_id=?",
                         (int(ref), e["id"])).fetchone()
        if not r:
            abort(404, "Documento no encontrado")
        r = dict(r)
        try:
            det = json.loads(r.get("detalle") or "[]")
        except Exception:  # noqa: BLE001
            det = []
        its = det.get("items", []) if isinstance(det, dict) else (det if isinstance(det, list) else [])
        items = [{"nombre": i.get("nombre") or i.get("descripcion"), "cantidad": i.get("cantidad"), "precio": i.get("precio"), "iva": i.get("iva"),
                  "total": (i.get("base") or 0) + (i.get("iva") or 0)} for i in its if isinstance(i, dict)]
        try:
            asi = [{"cuenta": x["cuenta"], "debito": x["debito"], "credito": x["credito"]} for x in db().execute("SELECT cuenta, debito, credito FROM asientos WHERE documento_id=? ORDER BY id", (r["id"],))]
        except Exception:  # noqa: BLE001
            asi = []
        return {"tipo": r["tipo"], "nombre": NOMBRE_DOC.get(r["tipo"], r["tipo"]), "numero": r["numero"], "fecha": r["fecha"], "empresa": emp,
                "tercero": r.get("tercero"), "tercero_doc": r.get("tercero_doc"), "subtotal": r.get("subtotal"), "iva": r.get("iva"), "total": r.get("total"),
                "items": items, "asiento": asi, "observaciones": r.get("observaciones")}

    @app.post("/api/correo", endpoint="sc_correo_enviar")
    @lr
    def sc_correo_enviar():
        u = g.u
        f = request.form
        asunto = (f.get("asunto") or "").strip()[:200]
        cuerpo = (f.get("cuerpo") or "").strip()[:20000]
        para = f.get("para") or ""
        resp_a = f.get("resp_a", type=int)
        archivos = [a for a in request.files.getlist("archivos") if a and a.filename]
        if not asunto and not cuerpo and not archivos and not f.get("doc"):
            return err("Escriba el asunto o el mensaje")
        firma_id = f.get("firma_id", type=int) or None
        xid = f.get("xid", type=int) or 0
        para_uid = f.get("para_uid", type=int) or None
        para_correo = None
        if es_instr():
            de_firma, de_xid, ficha = None, None, ns["ficha_actual"]()
            if resp_a:
                o = uno(resp_a)
                if o["de_uid"] == u["id"]:
                    return err("Ese correo es suyo")
                para, firma_id, xid, para_uid = "aprendiz", o["de_firma"], o["de_xid"] or 0, o["de_uid"]
            elif para != "empresa":
                return err("Escoja a qué empresa lo manda")
            if firma_id and not db().execute("SELECT 1 FROM empresas WHERE id=? AND grupo_id IS NULL", (firma_id,)).fetchone():
                return err("Ese Grupo Colaborativo no existe")
        else:
            gid, cx, _ = contexto()
            if not gid:
                return err("Primero entre a su empresa")
            de_firma, de_xid, ficha = gid, cx, ficha_de(gid)
            # 2026-12-06: el aprendiz escribe a quién lo manda (cualquier correo); como es didáctico, le llega al instructor
            para_correo = (f.get("para_correo") or "").strip()[:200] or None
            if para_correo:
                if resp_a:
                    uno(resp_a)
                para, firma_id, xid, para_uid = "instructor", None, 0, None
            elif resp_a:
                o = uno(resp_a)
                if o["de_firma"] and o["de_firma"] != gid:
                    para, firma_id, xid, para_uid = "empresa", o["de_firma"], o["de_xid"] or 0, None
                else:
                    para, firma_id, xid, para_uid = "instructor", None, 0, None
            elif para == "instructor":
                firma_id, xid, para_uid = None, 0, None
            elif para == "empresa":
                if not firma_id or firma_id == gid:
                    return err("Escoja la otra empresa")
                if ficha_de(firma_id) != ficha:
                    return err("Esa empresa no es de su grupo")
                xid, para_uid = cx, None
            else:
                return err("Escoja a quién se lo manda")
        tam = 0
        for a in archivos:
            a.stream.seek(0, os.SEEK_END)
            tam += a.stream.tell()
            a.stream.seek(0)
        if tam > MAX_ADJ:
            return err("Los archivos pasan de 10 MB. Mande menos o más livianos.")
        doc = None
        if f.get("doc"):
            doc = json.dumps(foto_doc(f.get("doc")), ensure_ascii=False)
        c = db()
        cid = c.execute("INSERT INTO sc_correo(ficha_id, de_uid, de_nombre, de_firma, de_xid, para, firma_id, xid, para_uid, asunto, cuerpo, doc, resp_a, creado, para_correo) "
                        "VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                        (ficha, u["id"], nombre_u(u) + (" (instructor)" if es_instr() else ""), de_firma, de_xid, para, firma_id, xid, para_uid,
                         asunto or "(sin asunto)", cuerpo, doc, resp_a, ahora(), para_correo)).lastrowid
        for a in archivos:
            nom = (a.filename or "archivo").strip()[:150]
            ruta = f"{cid}_{uuid.uuid4().hex[:8]}_{secure_filename(nom) or 'archivo'}"
            a.save(os.path.join(CARP, ruta))
            c.execute("INSERT INTO sc_correo_arch(correo_id, nombre, ruta, tam) VALUES(?,?,?,?)", (cid, nom, ruta, os.path.getsize(os.path.join(CARP, ruta))))
        c.commit()
        return jsonify({"ok": True, "id": cid})

    # ------------------------------------------------ 2026-12-06: «Correos del taller» (simulación por empresa de taller)
    # El instructor arma, para cada empresa de taller (ejercicio xid), los remitentes ficticios (proveedor, cliente, banco)
    # y los correos con fecha y hora de llegada. Los manda a los Grupos Colaborativos (copia por grupo, con días de corrimiento
    # opcionales) y el aprendiz solo los ve en la Bandeja de ESA empresa cuando ya llegó la hora.
    from datetime import datetime as _dt, timedelta as _td

    def solo_instr():
        if not es_instr():
            abort(403)

    def ejer(xid):
        r = db().execute("SELECT * FROM ejercicios WHERE id=?", (xid,)).fetchone()
        if not r:
            abort(404, "Empresa de taller no encontrada")
        return dict(r)

    def firmas_de(ej):
        gs = json.loads(ej.get("grupos") or "[]")
        fs = rows(db().execute("SELECT id, nombre FROM empresas WHERE grupo_id IS NULL AND COALESCE(ficha_id,1)=? ORDER BY nombre", (ej.get("ficha_id") or 1,)))
        return [f for f in fs if not gs or f["id"] in gs]

    def fecha(x):
        x = (x or "").strip().replace("T", " ")
        for fm in ("%Y-%m-%d %H:%M:%S", "%Y-%m-%d %H:%M", "%Y-%m-%d"):
            try:
                return _dt.strptime(x, fm)
            except ValueError:
                pass
        return None

    def fstr(d):
        return d.strftime("%Y-%m-%d %H:%M:%S")

    def correr(x, dias):
        d = fecha(x)
        return fstr(d + _td(days=dias)) if d else x

    def guardar_arch(prefijo, archivos):
        out = []
        for a in archivos:
            nom = (a.filename or "archivo").strip()[:150]
            ruta = f"{prefijo}_{uuid.uuid4().hex[:8]}_{secure_filename(nom) or 'archivo'}"
            a.save(os.path.join(CARP, ruta))
            out.append((nom, ruta, os.path.getsize(os.path.join(CARP, ruta))))
        return out

    def tam_ok(archivos):
        tam = 0
        for a in archivos:
            a.stream.seek(0, os.SEEK_END)
            tam += a.stream.tell()
            a.stream.seek(0)
        return tam <= MAX_ADJ

    def entregar(plan, firma, llega):
        """Crea o actualiza la copia del correo programado para un Grupo Colaborativo."""
        c = db()
        rem = c.execute("SELECT nombre FROM sc_remitente WHERE id=?", (plan["rem_id"],)).fetchone()
        ex = c.execute("SELECT id FROM sc_correo WHERE plan_id=? AND firma_id=?", (plan["id"], firma)).fetchone()
        if ex:
            c.execute("UPDATE sc_correo SET llega=?, asunto=?, cuerpo=?, rem_id=?, de_nombre=? WHERE id=?",
                      (llega, plan["asunto"], plan["cuerpo"], plan["rem_id"], rem["nombre"] if rem else "?", ex["id"]))
            cid = ex["id"]
        else:
            cid = c.execute("INSERT INTO sc_correo(ficha_id, de_uid, de_nombre, de_firma, de_xid, para, firma_id, xid, para_uid, asunto, cuerpo, doc, resp_a, creado, llega, rem_id, plan_id) "
                            "VALUES(?,?,?,NULL,NULL,'empresa',?,?,NULL,?,?,NULL,NULL,?,?,?,?)",
                            (ficha_de(firma), g.u["id"], rem["nombre"] if rem else "?", firma, plan["xid"], plan["asunto"], plan["cuerpo"], ahora(), llega,
                             plan["rem_id"], plan["id"])).lastrowid
        ya = {r[0] for r in c.execute("SELECT ruta FROM sc_correo_arch WHERE correo_id=?", (cid,))}
        for a in c.execute("SELECT nombre, ruta, tam FROM sc_plan_arch WHERE plan_id=? ORDER BY id", (plan["id"],)).fetchall():
            if a["ruta"] not in ya:
                c.execute("INSERT INTO sc_correo_arch(correo_id, nombre, ruta, tam) VALUES(?,?,?,?)", (cid, a["nombre"], a["ruta"], a["tam"]))
        return cid

    def borrar_copia(cid):
        c = db()
        rutas = [r[0] for r in c.execute("SELECT ruta FROM sc_correo_arch WHERE correo_id=?", (cid,))]
        c.execute("DELETE FROM sc_correo_arch WHERE correo_id=?", (cid,))
        c.execute("DELETE FROM sc_correo_visto WHERE correo_id=?", (cid,))
        c.execute("DELETE FROM sc_correo WHERE id=?", (cid,))
        for r in rutas:
            quitar_archivo(r)

    def quitar_archivo(ruta):
        c = db()
        if c.execute("SELECT 1 FROM sc_correo_arch WHERE ruta=?", (ruta,)).fetchone() or c.execute("SELECT 1 FROM sc_plan_arch WHERE ruta=?", (ruta,)).fetchone():
            return
        try:
            os.remove(os.path.join(CARP, ruta))
        except OSError:
            pass

    @app.get("/api/sencillo/taller/<int:xid>/correos", endpoint="sc_taller_correos")
    @lr
    def sc_taller_correos(xid):
        solo_instr()
        ej = ejer(xid)
        fs = firmas_de(ej)
        ya = ahora()
        rems = rows(db().execute("SELECT * FROM sc_remitente WHERE xid=? ORDER BY tipo, nombre", (xid,)))
        planes = rows(db().execute("SELECT * FROM sc_plan WHERE xid=? ORDER BY llega, id", (xid,)))
        for p in planes:
            p["archivos"] = rows(db().execute("SELECT id, nombre, tam FROM sc_plan_arch WHERE plan_id=? ORDER BY id", (p["id"],)))
            envs = []
            for m in rows(db().execute("SELECT id, firma_id, llega FROM sc_correo WHERE plan_id=? ORDER BY llega", (p["id"],))):
                dest = destinatarios({**m, "para": "empresa", "para_uid": None, "ficha_id": None})
                envs.append({"correo_id": m["id"], "firma_id": m["firma_id"], "firma": nombre_firma(m["firma_id"]), "llega": m["llega"],
                             "entregado": (m["llega"] or "") <= ya, "total": len(dest), "leidos": sum(1 for d in dest if d["leido"]),
                             "registrados": sum(1 for d in dest if d["registrado"])})
            p["envios"] = envs
        return jsonify({"xid": xid, "titulo": ej["titulo"], "ahora": ya, "remitentes": rems, "planes": planes, "firmas": fs})

    @app.post("/api/sencillo/taller/<int:xid>/remitentes", endpoint="sc_taller_rem")
    @lr
    def sc_taller_rem(xid):
        solo_instr()
        ejer(xid)
        d = request.get_json(force=True) or {}
        nombre = (d.get("nombre") or "").strip()[:150]
        if not nombre:
            return err("Escriba el nombre de la empresa que envía")
        vals = (nombre, (d.get("nit") or "").strip()[:40], (d.get("correo") or "").strip()[:150], (d.get("tipo") or "Proveedor").strip()[:30])
        if d.get("id"):
            db().execute("UPDATE sc_remitente SET nombre=?, nit=?, correo=?, tipo=? WHERE id=? AND xid=?", (*vals, int(d["id"]), xid))
            rid = int(d["id"])
            db().execute("UPDATE sc_correo SET de_nombre=? WHERE rem_id=?", (nombre, rid))
        else:
            rid = db().execute("INSERT INTO sc_remitente(xid, nombre, nit, correo, tipo, creado) VALUES(?,?,?,?,?,?)", (xid, *vals, ahora())).lastrowid
        db().commit()
        return jsonify({"ok": True, "id": rid})

    @app.delete("/api/sencillo/remitente/<int:rid>", endpoint="sc_rem_borrar")
    @lr
    def sc_rem_borrar(rid):
        solo_instr()
        if db().execute("SELECT 1 FROM sc_plan WHERE rem_id=?", (rid,)).fetchone():
            return err("Ese remitente tiene correos. Bórrelos primero o cámbieles el remitente.")
        db().execute("DELETE FROM sc_remitente WHERE id=?", (rid,))
        db().commit()
        return jsonify({"ok": True})

    @app.post("/api/sencillo/taller/<int:xid>/planes", endpoint="sc_taller_plan")
    @lr
    def sc_taller_plan(xid):
        solo_instr()
        ejer(xid)
        f = request.form
        rem_id = f.get("rem_id", type=int)
        if not rem_id or not db().execute("SELECT 1 FROM sc_remitente WHERE id=? AND xid=?", (rem_id, xid)).fetchone():
            return err("Escoja quién lo envía (remitente)")
        asunto = (f.get("asunto") or "").strip()[:200]
        cuerpo = (f.get("cuerpo") or "").strip()[:20000]
        if not asunto:
            return err("Escriba el asunto")
        d = fecha(f.get("llega"))
        if not d:
            return err("Escriba la fecha y la hora en que llega")
        llega = fstr(d)
        archivos = [a for a in request.files.getlist("archivos") if a and a.filename]
        if not tam_ok(archivos):
            return err("Los archivos pasan de 10 MB. Mande menos o más livianos.")
        c = db()
        pid = f.get("id", type=int)
        if pid:
            viejo = c.execute("SELECT * FROM sc_plan WHERE id=? AND xid=?", (pid, xid)).fetchone()
            if not viejo:
                return err("Correo no encontrado", 404)
            c.execute("UPDATE sc_plan SET rem_id=?, asunto=?, cuerpo=?, llega=? WHERE id=?", (rem_id, asunto, cuerpo, llega, pid))
            corr = (d - fecha(viejo["llega"])) if fecha(viejo["llega"]) else _td(0)
        else:
            pid = c.execute("INSERT INTO sc_plan(xid, rem_id, asunto, cuerpo, llega, creado) VALUES(?,?,?,?,?,?)", (xid, rem_id, asunto, cuerpo, llega, ahora())).lastrowid
            corr = _td(0)
        for nom, ruta, tam in guardar_arch(f"p{pid}", archivos):
            c.execute("INSERT INTO sc_plan_arch(plan_id, nombre, ruta, tam) VALUES(?,?,?,?)", (pid, nom, ruta, tam))
        for aid in request.form.getlist("quitar_arch"):
            a = c.execute("SELECT ruta FROM sc_plan_arch WHERE id=? AND plan_id=?", (int(aid), pid)).fetchone()
            if a:
                c.execute("DELETE FROM sc_plan_arch WHERE id=?", (int(aid),))
                ids = [r[0] for r in c.execute("SELECT id FROM sc_correo WHERE plan_id=?", (pid,))]
                if ids:
                    c.execute(f"DELETE FROM sc_correo_arch WHERE ruta=? AND correo_id IN ({','.join('?' * len(ids))})", (a["ruta"], *ids))
                quitar_archivo(a["ruta"])
        plan = dict(c.execute("SELECT * FROM sc_plan WHERE id=?", (pid,)).fetchone())
        for m in rows(c.execute("SELECT id, firma_id, llega FROM sc_correo WHERE plan_id=?", (pid,))):
            nl = fstr(fecha(m["llega"]) + corr) if fecha(m["llega"]) else llega
            entregar(plan, m["firma_id"], nl)
        c.commit()
        return jsonify({"ok": True, "id": pid})

    @app.delete("/api/sencillo/plan/<int:pid>", endpoint="sc_plan_borrar")
    @lr
    def sc_plan_borrar(pid):
        """Borra el correo programado y sus copias que todavía no han llegado. Los que ya llegaron se quedan en las bandejas."""
        solo_instr()
        c = db()
        for m in rows(c.execute("SELECT id FROM sc_correo WHERE plan_id=? AND COALESCE(llega,'')>?", (pid, ahora()))):
            borrar_copia(m["id"])
        rutas = [r[0] for r in c.execute("SELECT ruta FROM sc_plan_arch WHERE plan_id=?", (pid,))]
        c.execute("DELETE FROM sc_plan_arch WHERE plan_id=?", (pid,))
        c.execute("UPDATE sc_correo SET plan_id=NULL WHERE plan_id=?", (pid,))
        c.execute("DELETE FROM sc_plan WHERE id=?", (pid,))
        for r in rutas:
            quitar_archivo(r)
        c.commit()
        return jsonify({"ok": True})

    @app.post("/api/sencillo/taller/<int:xid>/enviar", endpoint="sc_taller_enviar")
    @lr
    def sc_taller_enviar(xid):
        """Manda los correos programados a los Grupos Colaborativos. dias = {firma_id: n} corre la llegada n días para ese grupo."""
        solo_instr()
        ej = ejer(xid)
        d = request.get_json(force=True) or {}
        validas = {f["id"] for f in firmas_de(ej)}
        firmas = [int(x) for x in (d.get("firmas") or validas) if int(x) in validas]
        if not firmas:
            return err("Escoja a qué Grupos Colaborativos se los manda")
        q = "SELECT * FROM sc_plan WHERE xid=?"
        planes = rows(db().execute(q, (xid,)))
        if d.get("planes"):
            sel = {int(x) for x in d["planes"]}
            planes = [p for p in planes if p["id"] in sel]
        if not planes:
            return err("No hay correos para mandar")
        dias = d.get("dias") or {}
        n = 0
        for p in planes:
            for fid in firmas:
                k = dias.get(str(fid), 0) if isinstance(dias, dict) else dias
                try:
                    k = int(k or 0)
                except (TypeError, ValueError):
                    k = 0
                entregar(p, fid, correr(p["llega"], k))
                n += 1
        db().commit()
        return jsonify({"ok": True, "n": n})

    @app.post("/api/sencillo/taller/<int:xid>/mover", endpoint="sc_taller_mover")
    @lr
    def sc_taller_mover(xid):
        """Corre N días todas las fechas de los correos de este taller que todavía no han llegado."""
        solo_instr()
        ejer(xid)
        try:
            dias = int((request.get_json(force=True) or {}).get("dias") or 0)
        except (TypeError, ValueError):
            dias = 0
        if not dias:
            return err("Escriba cuántos días (por ejemplo 7 o -2)")
        c = db()
        ya = ahora()
        for p in rows(c.execute("SELECT id, llega FROM sc_plan WHERE xid=? AND COALESCE(llega,'')>?", (xid, ya))):
            c.execute("UPDATE sc_plan SET llega=? WHERE id=?", (correr(p["llega"], dias), p["id"]))
        n = 0
        for m in rows(c.execute("SELECT id, llega FROM sc_correo WHERE xid=? AND plan_id IS NOT NULL AND COALESCE(llega,'')>?", (xid, ya))):
            c.execute("UPDATE sc_correo SET llega=? WHERE id=?", (correr(m["llega"], dias), m["id"]))
            n += 1
        c.commit()
        return jsonify({"ok": True, "n": n})


# ============================================================ 2026-12-06: talleres desactivados = fuera de todo
# El instructor desactiva un taller (empresa de práctica) desde la práctica o desde Notas (aula_comun.py, tabla
# practica_estado en aula.db). Desde ahora un taller desactivado no sale en ninguna parte (Empresa ▾, Cambiar cuenta,
# Avance, Revisar en vivo, Mis empresas del aprendiz, Bandeja de entrada, Herramientas › Taller…). Solo queda en
# «Empresas de taller» del instructor, AL FINAL de la lista y marcado «(desactivada)», para poder activarlo otra vez.
def _desactivadas_ids(ns):
    import sqlite3
    from flask import g, has_request_context
    if has_request_context() and getattr(g, "_sc_desact", None) is not None:
        return g._sc_desact
    base = os.environ.get("AULA_DIR") or os.path.join(os.path.dirname(AQUI_S), "aula")
    ids = set()
    try:
        c = sqlite3.connect(os.path.join(base, "aula.db"), timeout=10)
        try:
            for (ref,) in c.execute("SELECT ref FROM practica_estado WHERE taller=? AND activa=0", (ns.get("TALLER") or "activos1",)):
                if str(ref).startswith("ej") and str(ref)[2:].isdigit():
                    ids.add(int(str(ref)[2:]))
        finally:
            c.close()
    except Exception:  # noqa: BLE001
        pass
    if has_request_context():
        g._sc_desact = ids
    return ids


def _sin_desactivadas(ns):
    from flask import g, has_request_context, jsonify, request

    app = ns["app"]
    ed0 = ns["ejercicios_de"]

    def gestion():
        """El instructor administrando sus talleres: ahí sí los ve todos."""
        if not has_request_context():
            return True
        u = getattr(g, "u", None)
        p = request.path
        return bool(u) and u["role"] == "instructor" and (p.startswith("/api/ejercicios") or p.startswith("/api/instructor/ejercicios") or p.startswith("/api/aula"))

    def ejercicios_de(grupo, solo_publicados):
        out = ed0(grupo, solo_publicados)
        if gestion():
            return out
        fuera = _desactivadas_ids(ns)
        return [x for x in out if x["id"] not in fuera] if fuera else out

    ns["ejercicios_de"] = ejercicios_de

    v = app.view_functions.get("api_ejercicios")
    if v:
        def api_ejercicios_ordenada(*a, **k):
            r = v(*a, **k)
            try:
                d = r.get_json()
                fuera = _desactivadas_ids(ns)
                lst = d.get("ejercicios") if isinstance(d, dict) else d
                if not isinstance(lst, list) or not fuera:
                    return r
                act = [x for x in lst if x.get("id") not in fuera]
                des = [dict(x, desactivada=True, titulo=(x.get("titulo") or "") + " (desactivada)") for x in lst if x.get("id") in fuera]
                if isinstance(d, dict):
                    d["ejercicios"] = act + des
                    return jsonify(d)
                return jsonify(act + des)
            except Exception:  # noqa: BLE001
                return r
        app.view_functions["api_ejercicios"] = api_ejercicios_ordenada
    ns["_sc_desactivadas"] = lambda: _desactivadas_ids(ns)


# ============================================================ 2026-12-06: buscar cualquier cosa (barra de arriba)
def _buscar(ns):
    from flask import g, jsonify, request

    app, db, rows = ns["app"], ns["db"], ns["rows"]
    NOMBRE_DOC = ns.get("NOMBRE_DOC", {})

    @app.get("/api/sencillo/buscar", endpoint="sc_buscar")
    @ns["login_requerido"]
    def sc_buscar():
        q = (request.args.get("q") or "").strip()
        if len(q) < 2:
            return jsonify({"grupos": []})
        lk = f"%{q}%"
        u = g.u
        instr = u["role"] == "instructor" and not ns["corrigiendo"]()
        out = []

        def grupo(titulo, items):
            if items:
                out.append({"titulo": titulo, "items": items[:8]})

        e = None
        try:
            e = ns["empresa_actual"]()
        except Exception:  # noqa: BLE001
            e = None
        c = db()
        if e:
            eid = e["id"]
            grupo("Documentos", [{"t": f"{d['numero']} · {NOMBRE_DOC.get(d['tipo'], d['tipo'])}", "s": f"{d['fecha']} · {d['tercero'] or ''} · $ {d['total'] or 0:,.0f}".replace(",", "."),
                                  "h": f"#/doc/{d['id']}"} for d in rows(c.execute(
                "SELECT d.id, d.tipo, d.numero, d.fecha, d.total, t.nombre tercero FROM documentos d LEFT JOIN terceros t ON t.id=d.tercero_id "
                "WHERE d.empresa_id=? AND (d.numero LIKE ? OR t.nombre LIKE ? OR d.observaciones LIKE ? OR d.referencia LIKE ?) ORDER BY d.fecha DESC, d.id DESC LIMIT 8",
                (eid, lk, lk, lk, lk)))])
            if c.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='docs_comerciales'").fetchone():
                ruta = {"COT": "cotizaciones", "REM": "remisiones", "OC": "ordenes"}
                grupo("Cotizaciones, remisiones y órdenes", [{"t": d["numero"], "s": f"{d['fecha']} · {d['tercero'] or ''}", "h": f"#/{ruta.get(d['tipo'], 'cotizaciones')}/{d['id']}"}
                                                            for d in rows(c.execute("SELECT c.id, c.tipo, c.numero, c.fecha, t.nombre tercero FROM docs_comerciales c LEFT JOIN terceros t ON t.id=c.tercero_id "
                                                                                    "WHERE c.empresa_id=? AND (c.numero LIKE ? OR t.nombre LIKE ?) ORDER BY c.id DESC LIMIT 8", (eid, lk, lk)))])
            grupo("Contactos", [{"t": t["nombre"], "s": f"{t['tipo'] or ''} · {t['doc'] or ''}", "h": "#/terceros", "tercero": t["id"]}
                                for t in rows(c.execute("SELECT id, nombre, doc, tipo FROM terceros WHERE empresa_id=? AND (nombre LIKE ? OR doc LIKE ? OR correo LIKE ?) ORDER BY nombre LIMIT 8", (eid, lk, lk, lk)))])
            grupo("Productos", [{"t": p["nombre"], "s": f"{p['codigo'] or ''} · existencias {p['stock'] or 0:g}", "h": f"#/items/{p['id']}"}
                                for p in rows(c.execute("SELECT id, nombre, codigo, stock FROM productos WHERE empresa_id=? AND (nombre LIKE ? OR codigo LIKE ?) ORDER BY nombre LIMIT 8", (eid, lk, lk)))])
            grupo("Bancos y cajas", [{"t": b["nombre"], "s": b["numero"] or "", "h": "#/bancos"}
                                     for b in rows(c.execute("SELECT id, nombre, numero FROM bancos WHERE empresa_id=? AND (nombre LIKE ? OR numero LIKE ?) LIMIT 5", (eid, lk, lk)))])
            grupo("Cuentas (PUC)", [{"t": f"{x['codigo']} {x['nombre']}", "s": "Catálogo de cuentas", "h": f"#/reporte/auxiliar_cuenta/tipo=inicio&cuenta={x['codigo']}"}
                                    for x in rows(c.execute("SELECT codigo, nombre FROM cuentas WHERE empresa_id=? AND (codigo LIKE ? OR nombre LIKE ?) ORDER BY codigo LIMIT 8", (eid, q + "%", lk)))])
        if instr:
            ficha = ns["ficha_actual"]()
            fuera = ns["_sc_desactivadas"]() if "_sc_desactivadas" in ns else set()
            grupo("Aprendices", [{"t": a["nombre"] or a["username"], "s": f"{a['username']} · {a['firma'] or 'sin Grupo Colaborativo'}", "h": f"#/empresas/aprendices/{a['empresa_id'] or ''}".rstrip("/")}
                                 for a in rows(c.execute("SELECT u.nombre, u.username, u.empresa_id, e.nombre firma FROM users u LEFT JOIN empresas e ON e.id=u.empresa_id "
                                                         "WHERE u.role='aprendiz' AND (u.nombre LIKE ? OR u.username LIKE ?) AND (e.id IS NULL OR COALESCE(e.ficha_id,1)=?) ORDER BY u.nombre LIMIT 10",
                                                         (lk, lk, ficha)))])
            grupo("Grupos Colaborativos", [{"t": f["nombre"], "s": "Entrar a la empresa", "entrar": f["id"]}
                                           for f in rows(c.execute("SELECT id, nombre FROM empresas WHERE grupo_id IS NULL AND COALESCE(ficha_id,1)=? AND nombre LIKE ? ORDER BY nombre LIMIT 8", (ficha, lk)))])
            grupo("Empresas de taller", [{"t": x["titulo"], "s": "Taller", "h": f"#/ejercicios/{x['id']}"}
                                         for x in rows(c.execute("SELECT id, titulo FROM ejercicios WHERE COALESCE(ficha_id,1)=? AND titulo LIKE ? ORDER BY id DESC LIMIT 12", (ficha, lk)))
                                         if x["id"] not in fuera])
        if "_sc_correo_buscar" in ns:
            try:
                grupo("Bandeja de entrada", ns["_sc_correo_buscar"](q))
            except Exception:  # noqa: BLE001
                app.logger.exception("buscar correo")
        return jsonify({"grupos": out})

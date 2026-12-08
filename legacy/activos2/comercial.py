"""Módulo comercial compartido (Activos I y Activos II).

- Listas de precio (General + las que cree la empresa: porcentaje sobre el precio o valor fijo por producto).
- Numeraciones (prefijo, número inicial y final, resolución) para FV, POS, cotizaciones, remisiones y órdenes de compra.
- Cotizaciones (COT), remisiones (REM) y órdenes de compra (OC): documentos que NO mueven contabilidad ni inventario.
  Se convierten en factura de venta / factura de compra; al guardar esa factura quedan «facturadas».

Se instala al final de cada app con:  import comercial; comercial.instalar(globals())
No cambia nada de lo que ya existe: envuelve siguiente_numero, clonar_libro, /api/maestros y /api/documentos/<tipo>.
"""
import json
import re

from flask import abort, g, has_request_context, jsonify, request

TIPOS_COM = {"COT": "Cotización", "REM": "Remisión", "OC": "Orden de compra"}
TIPOS_NUM = {"FV": "Factura de venta", "POS": "Documento POS", "COT": "Cotización", "REM": "Remisión", "OC": "Orden de compra"}
PERMISO_COM = {"COT": "ventas", "REM": "ventas", "OC": "compras"}

ESQUEMA = """
CREATE TABLE IF NOT EXISTS listas_precio (
  id INTEGER PRIMARY KEY, empresa_id INTEGER NOT NULL, nombre TEXT NOT NULL, tipo TEXT DEFAULT 'porcentaje',
  porcentaje REAL DEFAULT 0, precios TEXT DEFAULT '{}', descripcion TEXT, activa INTEGER DEFAULT 1, creado TEXT);
CREATE TABLE IF NOT EXISTS numeraciones (
  id INTEGER PRIMARY KEY, empresa_id INTEGER NOT NULL, tipo TEXT NOT NULL, nombre TEXT NOT NULL, prefijo TEXT NOT NULL,
  inicio INTEGER DEFAULT 1, fin INTEGER, resolucion TEXT, vence TEXT, preferida INTEGER DEFAULT 0, activa INTEGER DEFAULT 1, creado TEXT);
CREATE TABLE IF NOT EXISTS docs_comerciales (
  id INTEGER PRIMARY KEY, empresa_id INTEGER NOT NULL, tipo TEXT NOT NULL, numero TEXT NOT NULL, fecha TEXT NOT NULL,
  vence TEXT, tercero_id INTEGER, lista_id INTEGER, subtotal REAL DEFAULT 0, iva REAL DEFAULT 0, total REAL DEFAULT 0,
  detalle TEXT DEFAULT '[]', observaciones TEXT, estado TEXT DEFAULT 'abierta', factura_id INTEGER, factura_numero TEXT,
  usuario_id INTEGER, creado TEXT);
CREATE INDEX IF NOT EXISTS ix_lp_emp ON listas_precio(empresa_id);
CREATE INDEX IF NOT EXISTS ix_num_emp ON numeraciones(empresa_id, tipo);
CREATE INDEX IF NOT EXISTS ix_dcom_emp ON docs_comerciales(empresa_id, tipo);
"""
MIS_TABLAS = ("docs_comerciales", "listas_precio", "numeraciones")


def instalar(ns):
    app, db, rows = ns["app"], ns["db"], ns["rows"]
    login_requerido, empresa_actual, exige = ns["login_requerido"], ns["empresa_actual"], ns["exige"]
    pesos, num, fecha_ok, hoy, ahora = ns["pesos"], ns["num"], ns["fecha_ok"], ns["hoy"], ns["ahora"]
    PREFIJO = ns["PREFIJO"]
    sqlite3 = ns["sqlite3"]

    # ------------------------------------------------------------ tablas
    con = sqlite3.connect(ns["DB"], timeout=30)
    con.executescript(ESQUEMA)
    con.commit()
    con.close()

    def err(msg, code=400):
        return jsonify({"error": msg}), code

    # ------------------------------------------------------------ numeración de documentos (con numeraciones propias)
    def numeracion(eid, nid, tipo):
        if not nid:
            return None
        r = db().execute("SELECT * FROM numeraciones WHERE id=? AND empresa_id=? AND tipo=? AND activa=1", (nid, eid, tipo)).fetchone()
        return dict(r) if r else None

    def proximo(eid, tabla, tipo, pref, inicio, fin, etiqueta):
        pat = re.compile(r"^" + re.escape(pref) + r"-(\d+)$")
        n = max([int(m.group(1)) for (x,) in db().execute(f"SELECT numero FROM {tabla} WHERE empresa_id=? AND tipo=?", (eid, tipo))
                 for m in [pat.match(x or "")] if m] + [int(inicio or 1) - 1]) + 1
        if fin and n > int(fin):
            abort(400, f"La numeración «{etiqueta}» llegó a su número final ({fin}). Cree otra numeración o amplíe el rango.")
        return f"{pref}-{n:04d}"

    def siguiente_numero(eid, tipo):
        nid = getattr(g, "numeracion_id", None) if has_request_context() else None
        nu = numeracion(eid, nid, tipo) if tipo in ("FV", "POS") else None
        if nu:
            return proximo(eid, "documentos", tipo, nu["prefijo"], nu["inicio"], nu["fin"], nu["nombre"])
        return proximo(eid, "documentos", tipo, PREFIJO[tipo], 1, None, tipo)
    ns["siguiente_numero"] = siguiente_numero

    def numero_com(eid, tipo, nid):
        nu = numeracion(eid, nid, tipo)
        if nu:
            return proximo(eid, "docs_comerciales", tipo, nu["prefijo"], nu["inicio"], nu["fin"], nu["nombre"])
        return proximo(eid, "docs_comerciales", tipo, tipo, 1, None, tipo)

    # ------------------------------------------------------------ los libros de cada aprendiz también los copian
    ns["TABLAS_LIBRO"] = tuple(ns["TABLAS_LIBRO"]) + MIS_TABLAS
    clonar_base = ns["clonar_libro"]

    def clonar_libro(src, dst, *a, **k):
        clonar_base(src, dst, *a, **k)
        try:
            copiar_comercial(src, dst, completo=not k.get("solo_inicio") and not (a and a[0]))
        except Exception:
            app.logger.exception("copiar comercial")
    ns["clonar_libro"] = clonar_libro

    def copiar_comercial(src, dst, completo):
        c = db()
        clave = lambda r: ((r["codigo"] or "").strip().lower(), (r["nombre"] or "").strip().lower())
        pd = {clave(r): r["id"] for r in c.execute("SELECT id, codigo, nombre FROM productos WHERE empresa_id=?", (dst,))}
        pmap = {r["id"]: pd.get(clave(r)) for r in c.execute("SELECT id, codigo, nombre FROM productos WHERE empresa_id=?", (src,))}
        lmap, nmap = {}, {}
        for r in rows(c.execute("SELECT * FROM listas_precio WHERE empresa_id=? ORDER BY id", (src,))):
            try:
                pr = {str(pmap.get(int(k2)) or k2): v for k2, v in json.loads(r["precios"] or "{}").items()}
            except Exception:
                pr = {}
            lmap[r["id"]] = c.execute("INSERT INTO listas_precio(empresa_id,nombre,tipo,porcentaje,precios,descripcion,activa,creado) VALUES(?,?,?,?,?,?,?,?)",
                                      (dst, r["nombre"], r["tipo"], r["porcentaje"], json.dumps(pr), r["descripcion"], r["activa"], r["creado"])).lastrowid
        for r in rows(c.execute("SELECT * FROM numeraciones WHERE empresa_id=? ORDER BY id", (src,))):
            nmap[r["id"]] = c.execute("INSERT INTO numeraciones(empresa_id,tipo,nombre,prefijo,inicio,fin,resolucion,vence,preferida,activa,creado) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
                                      (dst, r["tipo"], r["nombre"], r["prefijo"], r["inicio"], r["fin"], r["resolucion"], r["vence"], r["preferida"], r["activa"], r["creado"])).lastrowid
        if not completo:
            return
        tk = lambda r: ((r["doc"] or "").strip(), (r["nombre"] or "").strip().lower())
        td = {tk(r): r["id"] for r in c.execute("SELECT id, doc, nombre FROM terceros WHERE empresa_id=?", (dst,))}
        tmap = {r["id"]: td.get(tk(r)) for r in c.execute("SELECT id, doc, nombre FROM terceros WHERE empresa_id=?", (src,))}
        fd = {(r["tipo"], r["numero"]): r["id"] for r in c.execute("SELECT id, tipo, numero FROM documentos WHERE empresa_id=?", (dst,))}
        fs = {r["id"]: (r["tipo"], r["numero"]) for r in c.execute("SELECT id, tipo, numero FROM documentos WHERE empresa_id=?", (src,))}
        for r in rows(c.execute("SELECT * FROM docs_comerciales WHERE empresa_id=? ORDER BY id", (src,))):
            try:
                det = json.loads(r["detalle"] or "[]")
                for it in det:
                    if it.get("producto_id"):
                        it["producto_id"] = pmap.get(it["producto_id"]) or it["producto_id"]
            except Exception:
                det = []
            c.execute("INSERT INTO docs_comerciales(empresa_id,tipo,numero,fecha,vence,tercero_id,lista_id,subtotal,iva,total,detalle,observaciones,estado,factura_id,factura_numero,usuario_id,creado) "
                      "VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                      (dst, r["tipo"], r["numero"], r["fecha"], r["vence"], tmap.get(r["tercero_id"]), lmap.get(r["lista_id"]), r["subtotal"], r["iva"], r["total"],
                       json.dumps(det, ensure_ascii=False), r["observaciones"], r["estado"], fd.get(fs.get(r["factura_id"])), r["factura_numero"], r["usuario_id"], r["creado"]))

    # ------------------------------------------------------------ datos para la interfaz
    def config_de(eid):
        c = db()
        listas = rows(c.execute("SELECT * FROM listas_precio WHERE empresa_id=? ORDER BY nombre", (eid,)))
        for x in listas:
            try:
                x["precios"] = json.loads(x["precios"] or "{}")
            except Exception:
                x["precios"] = {}
        nums = rows(c.execute("SELECT * FROM numeraciones WHERE empresa_id=? ORDER BY tipo, preferida DESC, nombre", (eid,)))
        for x in nums:
            x["proximo"] = proximo(eid, "docs_comerciales" if x["tipo"] in TIPOS_COM else "documentos", x["tipo"], x["prefijo"], x["inicio"], None, x["nombre"])
        return listas, nums

    v_maestros = app.view_functions["api_maestros"]

    def api_maestros_c(*a, **k):
        resp = v_maestros(*a, **k)
        try:
            data = resp.get_json()
            data["listas_precio"], data["numeraciones"] = config_de(empresa_actual()["id"])
            data["tipos_num"] = TIPOS_NUM
            return jsonify(data)
        except Exception:
            app.logger.exception("maestros comercial")
            return resp
    app.view_functions["api_maestros"] = api_maestros_c

    v_crear = app.view_functions["api_crear_doc"]
    ns["_COM_PROPIOS"] = {}

    def api_crear_doc_c(tipo):
        d = request.get_json(force=True, silent=True) or {}
        try:
            g.numeracion_id = int(d.get("numeracion_id") or 0) or None
        except (TypeError, ValueError):
            g.numeracion_id = None
        propio = ns["_COM_PROPIOS"].get((tipo or "").upper())
        resp = propio(d) if propio else v_crear(tipo)
        origen = d.get("origen_id")
        if origen and getattr(resp, "status_code", 200) < 400:
            try:
                r = resp.get_json()
                e = empresa_actual()
                db().execute("UPDATE docs_comerciales SET estado='facturada', factura_id=?, factura_numero=? WHERE id=? AND empresa_id=? AND estado='abierta'",
                             (r["id"], r["numero"], int(origen), e["id"]))
                db().commit()
            except Exception:
                app.logger.exception("origen comercial")
        return resp
    app.view_functions["api_crear_doc"] = login_requerido(api_crear_doc_c)

    # ------------------------------------------------------------ listas de precio
    @app.post("/api/com/listas", endpoint="com_lista_nueva")
    @app.put("/api/com/listas/<int:lid>", endpoint="com_lista_editar")
    @login_requerido
    def api_lista(lid=None):
        e = empresa_actual()
        exige("maestros")
        d = request.get_json(force=True) or {}
        nombre = (d.get("nombre") or "").strip()
        if not nombre:
            return err("Escriba el nombre de la lista")
        if nombre.lower() == "general":
            return err("«General» es la lista de siempre (el precio de cada producto). Use otro nombre.")
        tipo = "valor" if d.get("tipo") == "valor" else "porcentaje"
        pct = num(d.get("porcentaje"))
        if tipo == "porcentaje" and not pct:
            return err("Escriba el porcentaje (por ejemplo -10 para un descuento del 10 %, o 15 para subir el 15 %)")
        if pct <= -100:
            return err("El descuento no puede ser del 100 % o más")
        precios = {}
        for k2, v in (d.get("precios") or {}).items():
            v = pesos(v)
            if v > 0:
                precios[str(int(k2))] = v
        c = db()
        if c.execute("SELECT 1 FROM listas_precio WHERE empresa_id=? AND lower(nombre)=lower(?) AND id<>?", (e["id"], nombre, lid or 0)).fetchone():
            return err("Ya hay una lista con ese nombre")
        vals = (nombre, tipo, pct, json.dumps(precios), (d.get("descripcion") or "").strip(), 1 if d.get("activa", True) else 0)
        if lid:
            if not c.execute("SELECT 1 FROM listas_precio WHERE id=? AND empresa_id=?", (lid, e["id"])).fetchone():
                abort(404, "Lista no encontrada")
            c.execute("UPDATE listas_precio SET nombre=?, tipo=?, porcentaje=?, precios=?, descripcion=?, activa=? WHERE id=?", (*vals, lid))
        else:
            lid = c.execute("INSERT INTO listas_precio(nombre,tipo,porcentaje,precios,descripcion,activa,empresa_id,creado) VALUES(?,?,?,?,?,?,?,?)",
                            (*vals, e["id"], ahora())).lastrowid
        c.commit()
        return jsonify({"ok": True, "id": lid})

    @app.delete("/api/com/listas/<int:lid>", endpoint="com_lista_borrar")
    @login_requerido
    def api_lista_borrar(lid):
        e = empresa_actual()
        exige("maestros")
        db().execute("DELETE FROM listas_precio WHERE id=? AND empresa_id=?", (lid, e["id"]))
        db().commit()
        return jsonify({"ok": True})

    # ------------------------------------------------------------ numeraciones
    @app.post("/api/com/numeraciones", endpoint="com_num_nueva")
    @app.put("/api/com/numeraciones/<int:nid>", endpoint="com_num_editar")
    @login_requerido
    def api_numeracion(nid=None):
        e = empresa_actual()
        exige("maestros")
        d = request.get_json(force=True) or {}
        tipo = (d.get("tipo") or "").upper()
        if tipo not in TIPOS_NUM:
            return err("Escoja el tipo de documento")
        nombre = (d.get("nombre") or "").strip() or TIPOS_NUM[tipo]
        prefijo = re.sub(r"[^A-Z0-9]", "", (d.get("prefijo") or "").upper())[:8]
        if not prefijo:
            return err("Escriba el prefijo (letras o números, por ejemplo FE, SETP, POS2)")
        inicio = int(num(d.get("inicio"), 1) or 1)
        fin = int(num(d.get("fin"))) or None
        if inicio < 1:
            return err("El número inicial debe ser 1 o más")
        if fin and fin < inicio:
            return err("El número final debe ser mayor que el inicial")
        c = db()
        if c.execute("SELECT 1 FROM numeraciones WHERE empresa_id=? AND tipo=? AND prefijo=? AND id<>?", (e["id"], tipo, prefijo, nid or 0)).fetchone():
            return err(f"Ya hay una numeración de {TIPOS_NUM[tipo].lower()} con el prefijo {prefijo}")
        pref = 1 if d.get("preferida") else 0
        vals = (tipo, nombre, prefijo, inicio, fin, (d.get("resolucion") or "").strip(), (d.get("vence") or "").strip() or None, pref,
                1 if d.get("activa", True) else 0)
        if nid:
            if not c.execute("SELECT 1 FROM numeraciones WHERE id=? AND empresa_id=?", (nid, e["id"])).fetchone():
                abort(404, "Numeración no encontrada")
            c.execute("UPDATE numeraciones SET tipo=?, nombre=?, prefijo=?, inicio=?, fin=?, resolucion=?, vence=?, preferida=?, activa=? WHERE id=?", (*vals, nid))
        else:
            nid = c.execute("INSERT INTO numeraciones(tipo,nombre,prefijo,inicio,fin,resolucion,vence,preferida,activa,empresa_id,creado) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
                            (*vals, e["id"], ahora())).lastrowid
        if pref:
            c.execute("UPDATE numeraciones SET preferida=0 WHERE empresa_id=? AND tipo=? AND id<>?", (e["id"], tipo, nid))
        c.commit()
        return jsonify({"ok": True, "id": nid})

    @app.delete("/api/com/numeraciones/<int:nid>", endpoint="com_num_borrar")
    @login_requerido
    def api_numeracion_borrar(nid):
        e = empresa_actual()
        exige("maestros")
        c = db()
        r = c.execute("SELECT * FROM numeraciones WHERE id=? AND empresa_id=?", (nid, e["id"])).fetchone()
        if not r:
            abort(404, "Numeración no encontrada")
        tabla = "docs_comerciales" if r["tipo"] in TIPOS_COM else "documentos"
        if c.execute(f"SELECT 1 FROM {tabla} WHERE empresa_id=? AND tipo=? AND numero LIKE ?", (e["id"], r["tipo"], r["prefijo"] + "-%")).fetchone():
            c.execute("UPDATE numeraciones SET activa=0, preferida=0 WHERE id=?", (nid,))
            c.commit()
            return jsonify({"ok": True, "desactivada": True})
        c.execute("DELETE FROM numeraciones WHERE id=?", (nid,))
        c.commit()
        return jsonify({"ok": True})

    # ------------------------------------------------------------ cotizaciones, remisiones y órdenes de compra
    def items_com(eid, items):
        out, sub, iva = [], 0, 0
        c = db()
        for it in items or []:
            cant = num(it.get("cantidad"))
            if cant <= 0:
                continue
            pid = it.get("producto_id")
            p = c.execute("SELECT * FROM productos WHERE id=? AND empresa_id=?", (pid, eid)).fetchone() if pid else None
            if pid and not p:
                abort(400, "Producto no encontrado")
            desc = (it.get("descripcion") or (p["nombre"] if p else "")).strip()
            if not desc:
                continue
            precio = pesos(it.get("precio") if it.get("precio") not in (None, "") else (p["precio"] if p else 0))
            piva = num(it.get("iva") if it.get("iva") not in (None, "") else (p["iva"] if p else 0))
            desc_pct = max(0, min(100, num(it.get("descuento"))))
            bruto = pesos(cant * precio)
            base = bruto - pesos(bruto * desc_pct / 100)
            v_iva = pesos(base * piva / 100)
            out.append({"producto_id": p["id"] if p else None, "codigo": p["codigo"] if p else "", "nombre": desc, "cantidad": cant, "precio": precio,
                        "descuento": desc_pct, "iva_pct": piva, "base": base, "iva": v_iva})
            sub += base
            iva += v_iva
        if not out:
            abort(400, "Agregue al menos un producto con cantidad")
        return out, sub, iva

    def doc_com(eid, did):
        r = db().execute("SELECT d.*, t.nombre tercero, t.doc tercero_doc, t.direccion tercero_dir, t.telefono tercero_tel, t.correo tercero_correo, "
                         "u.nombre usuario, l.nombre lista FROM docs_comerciales d LEFT JOIN terceros t ON t.id=d.tercero_id "
                         "LEFT JOIN users u ON u.id=d.usuario_id LEFT JOIN listas_precio l ON l.id=d.lista_id WHERE d.id=? AND d.empresa_id=?", (did, eid)).fetchone()
        if not r:
            abort(404, "Documento no encontrado")
        x = dict(r)
        try:
            x["detalle"] = json.loads(x["detalle"] or "[]")
        except Exception:
            x["detalle"] = []
        return x

    @app.get("/api/com/docs", endpoint="com_docs")
    @login_requerido
    def api_docs_com():
        e = empresa_actual()
        tipo = (request.args.get("tipo") or "COT").upper()
        out = rows(db().execute("SELECT d.id, d.tipo, d.numero, d.fecha, d.vence, d.total, d.estado, d.factura_id, d.factura_numero, d.observaciones, "
                                "t.nombre tercero FROM docs_comerciales d LEFT JOIN terceros t ON t.id=d.tercero_id "
                                "WHERE d.empresa_id=? AND d.tipo=? ORDER BY d.fecha DESC, d.id DESC LIMIT 500", (e["id"], tipo)))
        return jsonify(out)

    @app.get("/api/com/docs/<int:did>", endpoint="com_doc")
    @login_requerido
    def api_doc_com(did):
        e = empresa_actual()
        return jsonify(doc_com(e["id"], did))

    @app.post("/api/com/docs/<tipo>", endpoint="com_doc_nuevo")
    @app.put("/api/com/docs/<int:did>", endpoint="com_doc_editar")
    @login_requerido
    def api_doc_com_guardar(tipo=None, did=None):
        e = empresa_actual()
        c = db()
        previo = doc_com(e["id"], did) if did else None
        tipo = previo["tipo"] if previo else (tipo or "").upper()
        if tipo not in TIPOS_COM:
            abort(404)
        exige(PERMISO_COM[tipo])
        if previo and previo["estado"] != "abierta":
            return err("Este documento ya está " + previo["estado"] + "; no se puede modificar")
        d = request.get_json(force=True) or {}
        t = c.execute("SELECT * FROM terceros WHERE id=? AND empresa_id=?", (d.get("tercero_id"), e["id"])).fetchone()
        if not t:
            return err("Escoja el " + ("proveedor" if tipo == "OC" else "cliente"))
        fecha = fecha_ok(d.get("fecha") or hoy())
        vence = (d.get("vence") or "").strip() or None
        if vence:
            vence = fecha_ok(vence)
            if vence < fecha:
                return err("La fecha de vencimiento no puede ser anterior a la fecha del documento")
        items, sub, iva = items_com(e["id"], d.get("items"))
        lista = int(num(d.get("lista_id"))) or None
        vals = (fecha, vence, t["id"], lista, sub, iva, sub + iva, json.dumps(items, ensure_ascii=False), (d.get("observaciones") or "").strip())
        if previo:
            c.execute("UPDATE docs_comerciales SET fecha=?, vence=?, tercero_id=?, lista_id=?, subtotal=?, iva=?, total=?, detalle=?, observaciones=? WHERE id=?", (*vals, did))
            numero = previo["numero"]
        else:
            numero = numero_com(e["id"], tipo, int(num(d.get("numeracion_id"))) or None)
            did = c.execute("INSERT INTO docs_comerciales(fecha,vence,tercero_id,lista_id,subtotal,iva,total,detalle,observaciones,empresa_id,tipo,numero,usuario_id,creado) "
                            "VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)", (*vals, e["id"], tipo, numero, g.u["id"], ahora())).lastrowid
        c.commit()
        return jsonify({"ok": True, "id": did, "numero": numero})

    @app.post("/api/com/docs/<int:did>/estado", endpoint="com_doc_estado")
    @login_requerido
    def api_doc_com_estado(did):
        e = empresa_actual()
        x = doc_com(e["id"], did)
        exige(PERMISO_COM[x["tipo"]])
        nuevo = (request.get_json(force=True) or {}).get("estado")
        if nuevo not in ("anulada", "abierta"):
            return err("Estado no válido")
        if x["estado"] == "facturada":
            return err(f"Ya se facturó ({x['factura_numero']}). Si hay que reversar, anule esa factura.")
        db().execute("UPDATE docs_comerciales SET estado=? WHERE id=?", (nuevo, did))
        db().commit()
        return jsonify({"ok": True})

    @app.delete("/api/com/docs/<int:did>", endpoint="com_doc_borrar")
    @login_requerido
    def api_doc_com_borrar(did):
        e = empresa_actual()
        x = doc_com(e["id"], did)
        exige(PERMISO_COM[x["tipo"]])
        if x["estado"] == "facturada":
            return err("Ya se facturó: no se puede borrar")
        db().execute("DELETE FROM docs_comerciales WHERE id=?", (did,))
        db().commit()
        return jsonify({"ok": True})

    instalar_docs(ns)


# ====================================================================== documentos contables nuevos
# NDV / NDC: notas débito (aumentan lo que nos debe el cliente / lo que le debemos al proveedor).
# DS: documento soporte (compra a quien no está obligado a facturar): usa el mismo registro de la factura de compra.
# NCV / NCC en Activos I: devoluciones en ventas y en compras (Activos II ya las tenía, con kárdex).
# Facturas recurrentes: plantillas que generan facturas de venta cuando llega la fecha.
NOMBRES_NUEVOS = {"NDV": "Nota débito en venta", "NDC": "Nota débito en compra", "DS": "Documento soporte",
                  "NCV": "Devolución en venta (nota crédito)", "NCC": "Devolución en compra (nota crédito)"}
ESQUEMA_REC = """
CREATE TABLE IF NOT EXISTS recurrentes (
  id INTEGER PRIMARY KEY, empresa_id INTEGER NOT NULL, nombre TEXT, tercero_id INTEGER, dia INTEGER DEFAULT 1, cada INTEGER DEFAULT 1,
  inicio TEXT, fin TEXT, items TEXT DEFAULT '[]', forma TEXT DEFAULT 'credito', medio TEXT, banco_id INTEGER, observaciones TEXT,
  numeracion_id INTEGER, activa INTEGER DEFAULT 1, ultima TEXT, generadas INTEGER DEFAULT 0, creado TEXT);
CREATE INDEX IF NOT EXISTS ix_rec_emp ON recurrentes(empresa_id);
"""


def _sumar_meses(f, n, dia):
    y, m = int(f[:4]), int(f[5:7]) + n
    y, m = y + (m - 1) // 12, (m - 1) % 12 + 1
    return f"{y:04d}-{m:02d}-{min(dia, 28):02d}"


def fechas_pendientes(r, hasta, maximo=12):
    """Fechas en que la factura recurrente debía salir y todavía no se ha generado (hasta hoy)."""
    dia, cada = int(r["dia"] or 1), max(1, int(r["cada"] or 1))
    ini = r["inicio"] or hasta
    f = _sumar_meses(ini, 0, dia)
    if f < ini:
        f = _sumar_meses(ini, 1, dia)
    out = []
    tope = min(hasta, r["fin"]) if r["fin"] else hasta
    while f <= tope and len(out) < maximo:
        if not r["ultima"] or f > r["ultima"]:
            out.append(f)
        f = _sumar_meses(f, cada, dia)
    return out


def instalar_docs(ns):
    app, db, rows = ns["app"], ns["db"], ns["rows"]
    login_requerido, empresa_actual, exige = ns["login_requerido"], ns["empresa_actual"], ns["exige"]
    pesos, num, fecha_ok, hoy, ahora = ns["pesos"], ns["num"], ns["fecha_ok"], ns["hoy"], ns["ahora"]
    tercero_ok, cuenta_medio, asegurar_cuenta = ns["tercero_ok"], ns["cuenta_medio"], ns["asegurar_cuenta"]
    es_a1 = "registrar_devolucion" not in ns
    CT = ns.get("CT") or {}  # programa único: cuentas de ventas/IVA de cada taller
    sqlite3 = ns["sqlite3"]
    con = sqlite3.connect(ns["DB"], timeout=30)
    con.executescript(ESQUEMA_REC)
    con.commit()
    con.close()
    ns["TABLAS_LIBRO"] = tuple(ns["TABLAS_LIBRO"]) + ("recurrentes",)
    for k, v in NOMBRES_NUEVOS.items():
        ns["PREFIJO"].setdefault(k, k)
        ns["NOMBRE_DOC"].setdefault(k, v)

    # el registro de la compra sirve también para el documento soporte: solo cambia el tipo y el consecutivo
    cd_base = ns["crear_documento"]

    def crear_documento(eid, tipo, *a, **k):
        ft = getattr(g, "forzar_tipo", None) if has_request_context() else None
        if ft and tipo == "FC":
            tipo = ft
        return cd_base(eid, tipo, *a, **k)
    ns["crear_documento"] = crear_documento

    def respuesta(did, numero):
        db().commit()
        return jsonify({"ok": True, "id": did, "numero": numero})

    # ------------------------------------------------------------ documento soporte
    def crear_ds(d):
        e = empresa_actual()
        exige("compras")
        g.forzar_tipo = "DS"
        try:
            did, numero = ns["registrar_compra"](e["id"], d, g.u["id"])
        finally:
            g.forzar_tipo = None
        return respuesta(did, numero)
    ns["_COM_PROPIOS"]["DS"] = crear_ds

    # ------------------------------------------------------------ notas débito
    def crear_nd(tipo):
        def f(d):
            e = empresa_actual()
            eid = e["id"]
            venta = tipo == "NDV"
            exige("ventas" if venta else "compras")
            c = db()
            fecha = fecha_ok(d.get("fecha") or hoy())
            t = tercero_ok(eid, d.get("tercero_id"))
            ref = ""
            if d.get("factura_id"):
                fx = c.execute("SELECT numero, referencia, tipo FROM documentos WHERE id=? AND empresa_id=? AND tercero_id=?", (d["factura_id"], eid, t["id"])).fetchone()
                if not fx:
                    abort(400, "La factura escogida no es de ese tercero")
                ref = fx["numero"] + (f" ({fx['referencia']})" if fx["referencia"] and not venta else "")
            items, sub, iva, lineas = [], 0, 0, []
            for it in d.get("items") or []:
                base = pesos(it.get("valor"))
                if base <= 0:
                    continue
                cta = re.sub(r"\D", "", it.get("cuenta") or "")
                if not asegurar_cuenta(c, eid, cta):
                    abort(400, "Escoja la cuenta de cada concepto")
                piva = num(it.get("iva"))
                v_iva = pesos(base * piva / 100)
                desc = (it.get("descripcion") or "").strip() or ("Mayor valor" if venta else "Cargo del proveedor")
                items.append({"descripcion": desc, "nombre": desc, "cantidad": 1, "precio": base, "base": base, "iva": v_iva, "iva_pct": piva, "cuenta": cta})
                lineas.append(dict(cuenta=cta, concepto=desc, **({"credito": base} if venta else {"debito": base})))
                sub += base
                iva += v_iva
            if not items:
                abort(400, "Escriba al menos un concepto con valor")
            if iva:
                lineas.append(dict(cuenta=CT.get("iva_gen", "240801") if venta else CT.get("iva_desc", "240802"), concepto="IVA de la nota débito", **({"credito": iva} if venta else {"debito": iva})))
            total = sub + iva
            forma = "credito" if d.get("forma") == "credito" else "contado"
            banco_id, medio = None, d.get("medio") or "banco"
            if forma == "credito":
                cta = "130505" if venta else "220505"
            else:
                cta, banco_id = cuenta_medio(eid, medio, d.get("banco_id"))
            lado = {"debito": total} if venta else {"credito": total}
            lineas.append(dict(cuenta=cta, banco_id=banco_id, concepto=f"Nota débito {ref or ''} {t['nombre']}".replace("  ", " "), **lado))
            cab = dict(tercero_id=t["id"], forma=forma, medio=medio if forma == "contado" else None, banco_id=banco_id,
                       subtotal=sub, iva=iva, retencion=0, total=total, detalle=items)
            did, numero = crear_documento(eid, tipo, fecha, lineas, g.u["id"], cab, (d.get("observaciones") or "").strip() or None, ref or None)
            return respuesta(did, numero)
        return f
    ns["_COM_PROPIOS"]["NDV"] = crear_nd("NDV")
    ns["_COM_PROPIOS"]["NDC"] = crear_nd("NDC")

    # ------------------------------------------------------------ devoluciones (solo Activos I; Activos II ya las tiene)
    def ya_devuelto(fid, pid, tipo):
        n = 0
        for (det,) in db().execute("SELECT detalle FROM documentos WHERE aplica_a=? AND tipo=? AND estado='activo'", (fid, tipo)):
            try:
                n += sum(num(x.get("cantidad")) for x in json.loads(det or "[]") if x.get("producto_id") == pid)
            except Exception:
                pass
        return n

    def crear_dev(tipo):
        def f(d):
            e = empresa_actual()
            eid = e["id"]
            venta = tipo == "NCV"
            exige("ventas" if venta else "compras")
            c = db()
            fecha = fecha_ok(d.get("fecha") or hoy())
            fx = c.execute("SELECT * FROM documentos WHERE id=? AND empresa_id=? AND estado='activo'", (d.get("aplica_a"), eid)).fetchone()
            if not fx or (venta and fx["tipo"] not in ("FV", "POS")) or (not venta and fx["tipo"] not in ("FC", "DS")):
                abort(400, "Escoja la factura de la que se devuelve la mercancía")
            det = json.loads(fx["detalle"] or "[]")
            fitems = det.get("items", []) if isinstance(det, dict) else det
            t = tercero_ok(eid, fx["tercero_id"])
            ret_pct = (fx["retencion"] or 0) / fx["subtotal"] * 100 if fx["subtotal"] else 0
            items, base_t, iva_t, ret_t, costo_t = [], 0, 0, 0, 0
            for it in d.get("items") or []:
                cant = num(it.get("cantidad"))
                if cant <= 0:
                    continue
                fi = next((x for x in fitems if x.get("producto_id") == int(it.get("producto_id") or 0)), None)
                if not fi:
                    abort(400, "Ese producto no está en la factura")
                queda = fi["cantidad"] - ya_devuelto(fx["id"], fi["producto_id"], tipo)
                if cant > queda + 1e-9:
                    abort(400, f"No puede devolver más de lo facturado de {fi['nombre']} (quedan {queda:g})")
                base = pesos(fi["base"] * cant / fi["cantidad"])
                v_iva = pesos(base * (fi.get("iva_pct") or 0) / 100)
                ret = pesos(base * ret_pct / 100)
                costo = pesos((fi.get("costo") or 0) * cant / fi["cantidad"]) if venta else base
                items.append({"producto_id": fi["producto_id"], "nombre": fi["nombre"], "cantidad": cant, "precio": fi.get("precio"),
                              "base": base, "iva": v_iva, "iva_pct": fi.get("iva_pct") or 0, "retencion": ret, "costo": costo})
                base_t += base
                iva_t += v_iva
                ret_t += ret
                costo_t += costo
            if not items:
                abort(400, "Escriba la cantidad que se devuelve")
            neto = base_t + iva_t - ret_t
            medio, banco_id = None, None
            if fx["forma"] == "credito":
                contra = dict(cuenta="130505" if venta else "220505")
            else:
                medio = d.get("medio") or "efectivo"
                cta, banco_id = cuenta_medio(eid, medio, d.get("banco_id"))
                contra = dict(cuenta=cta, banco_id=banco_id)
            if venta:
                lineas = [dict(cuenta="417505", concepto=f"Devolución de {fx['numero']}", debito=base_t)]
                if iva_t:
                    lineas.append(dict(cuenta="240801", concepto="IVA de la devolución", debito=iva_t))
                if ret_t:
                    lineas.append(dict(cuenta="135515", concepto="Reverso retención que nos practicaron", credito=ret_t))
                lineas.append(dict(contra, concepto=f"Devolución {t['nombre']}", credito=neto))
                if costo_t:
                    lineas.append(dict(cuenta="143505", concepto="Vuelve la mercancía al inventario al costo", debito=costo_t))
                    lineas.append(dict(cuenta="613535", concepto="Menor costo de ventas", credito=costo_t))
            else:
                lineas = [dict(contra, concepto=f"Devolución a {t['nombre']}", debito=neto)]
                if ret_t:
                    lineas.append(dict(cuenta="236540", concepto="Reverso de la retención", debito=ret_t))
                lineas.append(dict(cuenta="143505", concepto=f"Devolución de mercancía {fx['numero']}", credito=base_t))
                if iva_t:
                    lineas.append(dict(cuenta="240802", concepto="Reverso IVA descontable", credito=iva_t))
            cab = dict(tercero_id=t["id"], forma=fx["forma"], medio=medio, banco_id=banco_id, subtotal=base_t, iva=iva_t,
                       retencion=0, total=neto, aplica_a=fx["id"], detalle=items)
            obs = (d.get("observaciones") or "").strip() or f"Devolución de la factura {fx['numero']} {fx['referencia'] or ''}".strip()
            did, numero = crear_documento(eid, tipo, fecha, lineas, g.u["id"], cab, obs, fx["numero"])
            for it in items:
                p = c.execute("SELECT stock, costo FROM productos WHERE id=?", (it["producto_id"],)).fetchone()
                if venta:
                    c.execute("UPDATE productos SET stock=stock+? WHERE id=?", (it["cantidad"], it["producto_id"]))
                elif p:
                    st = (p["stock"] or 0) - it["cantidad"]
                    nuevo = ((max(p["stock"] or 0, 0) * (p["costo"] or 0)) - it["base"]) / st if st > 0 else p["costo"]
                    c.execute("UPDATE productos SET stock=?, costo=? WHERE id=?", (st, round(max(nuevo or 0, 0), 2), it["producto_id"]))
            if venta and medio == "efectivo" and "turno_abierto" in ns and d.get("en_turno", True):
                tu = ns["turno_abierto"](eid, g.u["id"])
                if tu:
                    c.execute("UPDATE documentos SET turno_id=? WHERE id=?", (tu["id"], did))
            return respuesta(did, numero)
        return f
    if es_a1:
        ns["_COM_PROPIOS"]["NCV"] = crear_dev("NCV")
        ns["_COM_PROPIOS"]["NCC"] = crear_dev("NCC")

    # ------------------------------------------------------------ facturas recurrentes
    def rec_de(eid, rid):
        r = db().execute("SELECT * FROM recurrentes WHERE id=? AND empresa_id=?", (rid, eid)).fetchone()
        if not r:
            abort(404, "Factura recurrente no encontrada")
        return dict(r)

    @app.get("/api/com/recurrentes", endpoint="com_rec_lista")
    @login_requerido
    def api_rec_lista():
        e = empresa_actual()
        out = rows(db().execute("SELECT r.*, t.nombre tercero FROM recurrentes r LEFT JOIN terceros t ON t.id=r.tercero_id WHERE r.empresa_id=? ORDER BY r.id DESC", (e["id"],)))
        for r in out:
            try:
                r["items"] = json.loads(r["items"] or "[]")
            except Exception:
                r["items"] = []
            r["total"] = sum(pesos(num(i.get("cantidad")) * num(i.get("precio")) * (1 + num(i.get("iva")) / 100)) for i in r["items"])
            r["pendientes"] = fechas_pendientes(r, hoy()) if r["activa"] else []
            r["proxima"] = (fechas_pendientes(dict(r, ultima=max(r["ultima"] or "", hoy())), "9999-12-31", 1) or [None])[0] if r["activa"] else None
            r["facturas"] = rows(db().execute("SELECT id, numero, fecha, total FROM documentos WHERE empresa_id=? AND tipo='FV' AND observaciones LIKE ? ORDER BY fecha DESC, id DESC LIMIT 24",
                                              (e["id"], f"%[REC-{r['id']}]%")))
        return jsonify(out)

    @app.post("/api/com/recurrentes", endpoint="com_rec_nueva")
    @app.put("/api/com/recurrentes/<int:rid>", endpoint="com_rec_editar")
    @login_requerido
    def api_rec_guardar(rid=None):
        e = empresa_actual()
        exige("ventas")
        d = request.get_json(force=True) or {}
        t = tercero_ok(e["id"], d.get("tercero_id"))
        items = []
        for it in d.get("items") or []:
            if it.get("producto_id") and num(it.get("cantidad")) > 0:
                if not db().execute("SELECT 1 FROM productos WHERE id=? AND empresa_id=?", (it["producto_id"], e["id"])).fetchone():
                    abort(400, "Producto no encontrado")
                items.append({"producto_id": int(it["producto_id"]), "cantidad": num(it["cantidad"]), "precio": pesos(it.get("precio")), "iva": num(it.get("iva"))})
        if not items:
            return jsonify({"error": "Agregue al menos un producto"}), 400
        dia = int(num(d.get("dia"), 1) or 1)
        if not 1 <= dia <= 28:
            return jsonify({"error": "El día del mes debe estar entre 1 y 28"}), 400
        inicio = fecha_ok(d.get("inicio") or hoy())
        fin = fecha_ok(d["fin"]) if d.get("fin") else None
        forma = "contado" if d.get("forma") == "contado" else "credito"
        vals = ((d.get("nombre") or "").strip() or f"Factura mensual a {t['nombre']}", t["id"], dia, max(1, int(num(d.get("cada"), 1) or 1)), inicio, fin,
                json.dumps(items), forma, d.get("medio") if forma == "contado" else None, int(num(d.get("banco_id"))) or None,
                (d.get("observaciones") or "").strip(), int(num(d.get("numeracion_id"))) or None, 1 if d.get("activa", True) else 0)
        c = db()
        if rid:
            rec_de(e["id"], rid)
            c.execute("UPDATE recurrentes SET nombre=?, tercero_id=?, dia=?, cada=?, inicio=?, fin=?, items=?, forma=?, medio=?, banco_id=?, observaciones=?, numeracion_id=?, activa=? WHERE id=?", (*vals, rid))
        else:
            rid = c.execute("INSERT INTO recurrentes(nombre,tercero_id,dia,cada,inicio,fin,items,forma,medio,banco_id,observaciones,numeracion_id,activa,empresa_id,creado) "
                            "VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)", (*vals, e["id"], ahora())).lastrowid
        c.commit()
        return jsonify({"ok": True, "id": rid})

    @app.delete("/api/com/recurrentes/<int:rid>", endpoint="com_rec_borrar")
    @login_requerido
    def api_rec_borrar(rid):
        e = empresa_actual()
        exige("ventas")
        db().execute("DELETE FROM recurrentes WHERE id=? AND empresa_id=?", (rid, e["id"]))
        db().commit()
        return jsonify({"ok": True})

    @app.post("/api/com/recurrentes/<int:rid>/generar", endpoint="com_rec_generar")
    @login_requerido
    def api_rec_generar(rid):
        e = empresa_actual()
        exige("ventas")
        r = rec_de(e["id"], rid)
        if not r["activa"]:
            return jsonify({"error": "La factura recurrente está pausada"}), 400
        fechas = fechas_pendientes(r, hoy())
        if not fechas:
            return jsonify({"error": "No hay facturas pendientes por generar todavía"}), 400
        items = json.loads(r["items"] or "[]")
        hechas = []
        g.numeracion_id = r["numeracion_id"]
        for f in fechas:
            d = {"tercero_id": r["tercero_id"], "fecha": f, "forma": r["forma"], "medio": r["medio"] or "transferencia", "banco_id": r["banco_id"],
                 "items": [dict(i) for i in items], "observaciones": f"{r['nombre']} · periodo {f[:7]} [REC-{r['id']}]" + (f" · {r['observaciones']}" if r["observaciones"] else "")}
            did, numero = ns["registrar_venta"](e["id"], "FV", d, g.u["id"])
            hechas.append({"id": did, "numero": numero, "fecha": f})
            db().execute("UPDATE recurrentes SET ultima=?, generadas=COALESCE(generadas,0)+1 WHERE id=?", (f, rid))
        db().commit()
        return jsonify({"ok": True, "facturas": hechas})

    # los libros de los aprendices también reciben las facturas recurrentes de la plantilla
    clonar_prev = ns["clonar_libro"]

    def clonar_libro(src, dst, *a, **k):
        clonar_prev(src, dst, *a, **k)
        try:
            c = db()
            tk = lambda r: ((r["doc"] or "").strip(), (r["nombre"] or "").strip().lower())
            td = {tk(r): r["id"] for r in c.execute("SELECT id, doc, nombre FROM terceros WHERE empresa_id=?", (dst,))}
            tmap = {r["id"]: td.get(tk(r)) for r in c.execute("SELECT id, doc, nombre FROM terceros WHERE empresa_id=?", (src,))}
            pk = lambda r: ((r["codigo"] or "").strip().lower(), (r["nombre"] or "").strip().lower())
            pd = {pk(r): r["id"] for r in c.execute("SELECT id, codigo, nombre FROM productos WHERE empresa_id=?", (dst,))}
            pmap = {r["id"]: pd.get(pk(r)) for r in c.execute("SELECT id, codigo, nombre FROM productos WHERE empresa_id=?", (src,))}
            bk = lambda r: ((r["nombre"] or "").strip().lower(), (r["numero"] or "").strip())
            bd = {bk(r): r["id"] for r in c.execute("SELECT id, nombre, numero FROM bancos WHERE empresa_id=?", (dst,))}
            bmap = {r["id"]: bd.get(bk(r)) for r in c.execute("SELECT id, nombre, numero FROM bancos WHERE empresa_id=?", (src,))}
            completo = not k.get("solo_inicio") and not (a and a[0])
            for r in rows(c.execute("SELECT * FROM recurrentes WHERE empresa_id=? ORDER BY id", (src,))):
                its = [dict(i, producto_id=pmap.get(i.get("producto_id")) or i.get("producto_id")) for i in json.loads(r["items"] or "[]")]
                c.execute("INSERT INTO recurrentes(empresa_id,nombre,tercero_id,dia,cada,inicio,fin,items,forma,medio,banco_id,observaciones,numeracion_id,activa,ultima,generadas,creado) "
                          "VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                          (dst, r["nombre"], tmap.get(r["tercero_id"]), r["dia"], r["cada"], r["inicio"], r["fin"], json.dumps(its), r["forma"], r["medio"],
                           bmap.get(r["banco_id"]), r["observaciones"], None, r["activa"], r["ultima"] if completo else None, r["generadas"] if completo else 0, r["creado"]))
        except Exception:
            app.logger.exception("copiar recurrentes")
    ns["clonar_libro"] = clonar_libro

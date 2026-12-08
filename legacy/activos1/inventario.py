"""Módulo de Inventario como en un sistema contable real (estilo Alegra), igual en Activos I y Activos II.

Pantallas: Ítems de venta (lista y ficha con su kárdex), Valor de inventario (a una fecha y por bodega), Ajustes de
inventario (varias líneas, aumentar o disminuir), Gestión de ítems (importar y exportar con Excel), Bodegas con
traslados, Categorías con sus cuentas. Usa el kárdex del taller (promedio ponderado o PEPS): nada de lo que hay se cambia.

Se instala al final del programa: inventario.instalar(globals()).
"""
import io
import json

from flask import Response, abort, g, has_request_context, jsonify, request

ESQUEMA = """
CREATE TABLE IF NOT EXISTS bodegas (
  id INTEGER PRIMARY KEY, empresa_id INTEGER NOT NULL, nombre TEXT NOT NULL, direccion TEXT, observaciones TEXT,
  principal INTEGER DEFAULT 0, activa INTEGER DEFAULT 1, creado TEXT);
CREATE TABLE IF NOT EXISTS prod_bodega (
  id INTEGER PRIMARY KEY, empresa_id INTEGER NOT NULL, producto_id INTEGER NOT NULL, bodega_id INTEGER NOT NULL,
  minimo REAL, maximo REAL, UNIQUE(producto_id, bodega_id));
CREATE TABLE IF NOT EXISTS traslados_bod (
  id INTEGER PRIMARY KEY, empresa_id INTEGER NOT NULL, numero TEXT, fecha TEXT, origen INTEGER, destino INTEGER,
  items TEXT DEFAULT '[]', observaciones TEXT, estado TEXT DEFAULT 'activo', usuario_id INTEGER, creado TEXT);
CREATE TABLE IF NOT EXISTS categorias_inv (
  id INTEGER PRIMARY KEY, empresa_id INTEGER NOT NULL, nombre TEXT NOT NULL, descripcion TEXT,
  cuenta_inv TEXT, cuenta_ventas TEXT, cuenta_costo TEXT, cuenta_dev TEXT, creado TEXT);
CREATE INDEX IF NOT EXISTS ix_bod_emp ON bodegas(empresa_id);
CREATE INDEX IF NOT EXISTS ix_tras_emp ON traslados_bod(empresa_id);
"""

XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"


def instalar(ns):
    app, db, rows = ns["app"], ns["db"], ns["rows"]
    login_requerido, empresa_actual, exige = ns["login_requerido"], ns["empresa_actual"], ns["exige"]
    pesos, num, fecha_ok, hoy, ahora = ns["pesos"], ns["num"], ns["fecha_ok"], ns["hoy"], ns["ahora"]
    crear_documento, kx_entrada, kx_salida = ns["crear_documento"], ns["kx_entrada"], ns["kx_salida"]
    metodo_inv, producto_de, r0, CT = ns["metodo_inv"], ns["producto_de"], ns["r0"], ns["CT"]
    sin_imagen = ns["sin_imagen"]
    import excel_simple

    con = ns["sqlite3"].connect(ns["DB"], timeout=30)
    con.executescript(ESQUEMA)
    kcols = {r[1] for r in con.execute("PRAGMA table_info(kardex)")}
    if "bodega_id" not in kcols:
        con.execute("ALTER TABLE kardex ADD COLUMN bodega_id INTEGER")
    pcols = {r[1] for r in con.execute("PRAGMA table_info(productos)")}
    for c, t in (("descripcion", "TEXT"), ("categoria", "TEXT"), ("tipo_item", "TEXT DEFAULT 'producto'")):
        if c not in pcols:
            con.execute(f"ALTER TABLE productos ADD COLUMN {c} {t}")
    con.commit()
    con.close()
    ns["TABLAS_LIBRO"] = tuple(ns["TABLAS_LIBRO"]) + ("bodegas", "prod_bodega", "traslados_bod", "categorias_inv")

    def err(msg, code=400):
        return jsonify({"error": msg}), code

    # ------------------------------------------------------------ bodegas: la principal se crea sola
    def bodega_principal(eid):
        c = db()
        r = c.execute("SELECT id FROM bodegas WHERE empresa_id=? AND principal=1", (eid,)).fetchone()
        if r:
            return r["id"]
        bid = c.execute("INSERT INTO bodegas(empresa_id,nombre,principal,activa,creado) VALUES(?,?,1,1,?)",
                        (eid, "Principal", ahora())).lastrowid
        return bid

    def bodegas_de(eid):
        bodega_principal(eid)
        return rows(db().execute("SELECT * FROM bodegas WHERE empresa_id=? ORDER BY principal DESC, nombre", (eid,)))

    # cada movimiento del kárdex queda en una bodega (la que se escogió en el ajuste; si no, la principal)
    mov_base = ns["_mov"]

    def _mov(eid, pid, did, *a, **k):
        mov_base(eid, pid, did, *a, **k)
        c = db()
        kid = c.execute("SELECT last_insert_rowid()").fetchone()[0]
        bid = getattr(g, "bodega_id", None) if has_request_context() else None
        if not bid and did:
            r = c.execute("SELECT bodega_id FROM kardex WHERE documento_id=? AND producto_id=? AND bodega_id IS NOT NULL AND id<>? LIMIT 1",
                          (did, pid, kid)).fetchone()
            bid = r["bodega_id"] if r else None
        if bid:
            c.execute("UPDATE kardex SET bodega_id=? WHERE id=?", (bid, kid))
    ns["_mov"] = _mov

    def existencias(eid, hasta=None):
        """{producto_id: {bodega_id: cantidad}} a una fecha (incluye traslados entre bodegas)."""
        c = db()
        bp = bodega_principal(eid)
        validas = {b["id"] for b in bodegas_de(eid)}
        out = {}
        q = "SELECT producto_id, bodega_id, SUM(ent_cant)-SUM(sal_cant) n FROM kardex WHERE empresa_id=?"
        args = [eid]
        if hasta:
            q += " AND fecha<=?"
            args.append(hasta)
        for r in c.execute(q + " GROUP BY producto_id, bodega_id", args):
            b = r["bodega_id"] if r["bodega_id"] in validas else bp
            out.setdefault(r["producto_id"], {}).setdefault(b, 0)
            out[r["producto_id"]][b] += r["n"] or 0
        q = "SELECT origen, destino, items FROM traslados_bod WHERE empresa_id=? AND estado='activo'"
        args = [eid]
        if hasta:
            q += " AND fecha<=?"
            args.append(hasta)
        for t in c.execute(q, args):
            for it in json.loads(t["items"] or "[]"):
                d = out.setdefault(it["producto_id"], {})
                d[t["origen"]] = d.get(t["origen"], 0) - it["cantidad"]
                d[t["destino"]] = d.get(t["destino"], 0) + it["cantidad"]
        return out

    def saldo_a(pid, hasta):
        r = db().execute("SELECT saldo_cant, saldo_total FROM kardex WHERE producto_id=? AND fecha<=? ORDER BY id DESC LIMIT 1", (pid, hasta)).fetchone()
        return (r["saldo_cant"], r["saldo_total"]) if r else (0, 0)

    def cuenta_a(eid, cuenta, hasta):
        return db().execute("SELECT COALESCE(SUM(a.debito)-SUM(a.credito),0) FROM asientos a JOIN documentos d ON d.id=a.documento_id "
                            "WHERE a.empresa_id=? AND d.estado='activo' AND a.cuenta=? AND a.fecha<=?", (eid, cuenta, hasta)).fetchone()[0] or 0

    def cuentas_item(p, cats):
        c = cats.get(p.get("categoria") or "") or {}
        return {"inventario": c.get("cuenta_inv") or "143505", "ventas": c.get("cuenta_ventas") or CT["ventas"],
                "costo": c.get("cuenta_costo") or CT["costo_venta"], "devoluciones": c.get("cuenta_dev") or "417505"}

    def categorias(eid):
        return {c["nombre"]: c for c in rows(db().execute("SELECT * FROM categorias_inv WHERE empresa_id=?", (eid,)))}

    def excel(nombre, hojas):
        return Response(excel_simple.escribir(hojas), mimetype=XLSX, headers={"Content-Disposition": f'attachment; filename="{nombre}.xlsx"'})

    # ------------------------------------------------------------ Ítems de venta
    @app.get("/api/inv/items", endpoint="inv_items")
    @login_requerido
    def inv_items():
        e = empresa_actual()
        eid = e["id"]
        ex = existencias(eid)
        mins = {}
        for r in db().execute("SELECT producto_id, SUM(minimo) mi, SUM(maximo) ma FROM prod_bodega WHERE empresa_id=? GROUP BY producto_id", (eid,)):
            mins[r["producto_id"]] = (r["mi"], r["ma"])
        prods = sin_imagen(rows(db().execute("SELECT * FROM productos WHERE empresa_id=? ORDER BY nombre", (eid,))))
        for p in prods:
            p["costo_prom"] = (p["valor"] / p["stock"]) if p.get("stock") else (p.get("costo") or 0)
            p["minimo"], p["maximo"] = mins.get(p["id"], (None, None))
            p["bajo_minimo"] = p["minimo"] is not None and (p["stock"] or 0) < p["minimo"]
            p["por_bodega"] = ex.get(p["id"], {})
        return jsonify({"items": prods, "metodo": metodo_inv(eid), "bodegas": bodegas_de(eid),
                        "categorias": sorted({p["categoria"] for p in prods if p.get("categoria")} | set(categorias(eid)))})

    @app.get("/api/inv/items/<int:pid>", endpoint="inv_item")
    @login_requerido
    def inv_item(pid):
        e = empresa_actual()
        eid = e["id"]
        p = dict(producto_de(eid, pid))
        p.pop("imagen", None)
        c = db()
        ex = existencias(eid).get(pid, {})
        cfg = {r["bodega_id"]: dict(r) for r in c.execute("SELECT * FROM prod_bodega WHERE producto_id=?", (pid,))}
        bods = []
        for b in bodegas_de(eid):
            k = cfg.get(b["id"], {})
            ini = c.execute("SELECT COALESCE(SUM(ent_cant),0) FROM kardex WHERE producto_id=? AND tipo='SI'", (pid,)).fetchone()[0] if b["principal"] else 0
            bods.append({"id": b["id"], "nombre": b["nombre"], "principal": b["principal"], "inicial": ini, "actual": ex.get(b["id"], 0),
                         "minimo": k.get("minimo"), "maximo": k.get("maximo")})
        movs = rows(c.execute("SELECT k.*, d.numero, d.tipo doc_tipo, d.estado FROM kardex k LEFT JOIN documentos d ON d.id=k.documento_id "
                              "WHERE k.producto_id=? ORDER BY k.id", (pid,)))
        for m in movs:
            m["capas"] = json.loads(m["capas"] or "[]")
        docs = rows(c.execute("SELECT DISTINCT d.id, d.tipo, d.numero, d.fecha, d.total, d.estado, t.nombre tercero FROM kardex k "
                              "JOIN documentos d ON d.id=k.documento_id LEFT JOIN terceros t ON t.id=d.tercero_id WHERE k.producto_id=? ORDER BY d.fecha, d.id", (pid,)))
        tot = {"compras": 0, "ventas": 0, "devoluciones": 0, "ajustes": 0}
        for m in movs:
            if m["anulado"]:
                continue
            t = m["tipo"] or ""
            if t in ("Compra", "Flete"):
                tot["compras"] += m["ent_cant"]
            elif t == "Venta":
                tot["ventas"] += m["sal_cant"]
            elif t.startswith("Dev"):
                tot["devoluciones"] += m["ent_cant"] - m["sal_cant"]
            elif t in ("Ajuste +", "Ajuste -", "Faltante", "Sobrante"):
                tot["ajustes"] += m["ent_cant"] - m["sal_cant"]
        p["costo_prom"] = (p["valor"] / p["stock"]) if p.get("stock") else (p.get("costo") or 0)
        return jsonify({"item": p, "metodo": metodo_inv(eid), "bodegas": bods, "movimientos": movs, "documentos": docs,
                        "cuentas": cuentas_item(p, categorias(eid)), "totales": tot})

    @app.put("/api/inv/items/<int:pid>", endpoint="inv_item_editar")
    @login_requerido
    def inv_item_editar(pid):
        e = empresa_actual()
        exige("maestros")
        eid = e["id"]
        producto_de(eid, pid)
        d = request.get_json(force=True) or {}
        sets = []
        for k in ("descripcion", "categoria", "unidad"):
            if k in d:
                sets.append((k, (d.get(k) or "").strip() or None))
        if "activo" in d:
            sets.append(("activo", 1 if d.get("activo") else 0))
        if sets:
            db().execute("UPDATE productos SET " + ",".join(f"{k}=?" for k, _ in sets) + " WHERE id=? AND empresa_id=?", [v for _, v in sets] + [pid, eid])
        for b in d.get("bodegas") or []:
            mi = None if b.get("minimo") in (None, "") else num(b.get("minimo"))
            ma = None if b.get("maximo") in (None, "") else num(b.get("maximo"))
            db().execute("INSERT INTO prod_bodega(empresa_id,producto_id,bodega_id,minimo,maximo) VALUES(?,?,?,?,?) "
                         "ON CONFLICT(producto_id,bodega_id) DO UPDATE SET minimo=excluded.minimo, maximo=excluded.maximo",
                         (eid, pid, int(b["id"]), mi, ma))
        db().commit()
        return jsonify({"ok": True})

    def _kardex_filas(pid):
        movs = rows(db().execute("SELECT k.*, d.numero FROM kardex k LEFT JOIN documentos d ON d.id=k.documento_id WHERE k.producto_id=? ORDER BY k.id", (pid,)))
        filas = [["#Fecha", "Documento", "Detalle", "Entrada cant.", "Entrada c/u", "Entrada total", "Salida cant.", "Salida c/u", "Salida total",
                  "Saldo cant.", "Saldo costo unitario", "Saldo total"]]
        for m in movs:
            filas.append([m["fecha"], m["numero"] or "", f"{m['tipo']} {m['detalle'] or ''}" + (" (anulado)" if m["anulado"] else ""),
                          m["ent_cant"] or None, round(m["ent_cu"], 2) if m["ent_cant"] else None, m["ent_total"] or None,
                          m["sal_cant"] or None, round(m["sal_cu"], 2) if m["sal_cant"] else None, m["sal_total"] or None,
                          m["saldo_cant"], round(m["saldo_total"] / m["saldo_cant"], 2) if m["saldo_cant"] else 0, m["saldo_total"]])
        return filas

    @app.get("/api/inv/items/<int:pid>/kardex.xlsx", endpoint="inv_kardex_excel")
    @login_requerido
    def inv_kardex_excel(pid):
        e = empresa_actual()
        p = producto_de(e["id"], pid)
        met = "PEPS" if metodo_inv(e["id"]) == "peps" else "Promedio ponderado"
        filas = [["#" + e["nombre"]], [f"#Kárdex {p['codigo'] or ''} {p['nombre']}"], [f"Método: {met} · Unidad: {p.get('unidad') or 'unidad'} · Valores sin IVA"], []]
        filas += _kardex_filas(pid)
        return excel(f"Kardex_{(p['codigo'] or p['nombre'])[:20]}", [("Kárdex", filas, [11, 12, 34, 10, 12, 14, 10, 12, 14, 10, 14, 14])])

    # ------------------------------------------------------------ Valor de inventario (a una fecha, por bodega)
    def _valor(eid, hasta, bodega):
        ex = existencias(eid, hasta)
        out = []
        for p in rows(db().execute("SELECT id, codigo, nombre, unidad, categoria, deterioro, activo FROM productos WHERE empresa_id=? ORDER BY nombre", (eid,))):
            cant, tot = saldo_a(p["id"], hasta)
            cu = tot / cant if cant else 0
            if bodega:
                cant = ex.get(p["id"], {}).get(bodega, 0)
                tot = r0(cant * cu)
            p.update(cantidad=cant, costo_prom=cu, total=tot)
            out.append(p)
        return out

    @app.get("/api/inv/valor", endpoint="inv_valor")
    @login_requerido
    def inv_valor():
        e = empresa_actual()
        eid = e["id"]
        hasta = fecha_ok(request.args.get("hasta") or hoy())
        bodega = request.args.get("bodega", type=int)
        filas = _valor(eid, hasta, bodega)
        suma = sum(f["total"] for f in filas)
        return jsonify({"filas": filas, "hasta": hasta, "bodega": bodega, "bodegas": bodegas_de(eid), "metodo": metodo_inv(eid),
                        "total": suma, "cuenta_1435": cuenta_a(eid, "143505", hasta), "deterioro": -cuenta_a(eid, "149905", hasta)})

    @app.get("/api/inv/valor.xlsx", endpoint="inv_valor_excel")
    @login_requerido
    def inv_valor_excel():
        e = empresa_actual()
        hasta = fecha_ok(request.args.get("hasta") or hoy())
        bodega = request.args.get("bodega", type=int)
        bn = next((b["nombre"] for b in bodegas_de(e["id"]) if b["id"] == bodega), "Todas")
        filas = [["#" + e["nombre"]], ["#Valor de inventario"], [f"Con corte a {hasta} · Bodega: {bn} · Método: {'PEPS' if metodo_inv(e['id']) == 'peps' else 'Promedio ponderado'}"], [],
                 ["#Código", "Ítem", "Categoría", "Cantidad", "Unidad", "Estado", "Costo unitario", "Total"]]
        tot = 0
        for f in _valor(e["id"], hasta, bodega):
            filas.append([f["codigo"] or "", f["nombre"], f["categoria"] or "", f["cantidad"], f["unidad"] or "unidad",
                          "Activo" if f["activo"] else "Inactivo", round(f["costo_prom"], 2), f["total"]])
            tot += f["total"]
        filas.append(["#Total", None, None, None, None, None, None, tot])
        return excel(f"Valor_inventario_{hasta}", [("Valor de inventario", filas, [10, 36, 16, 10, 10, 10, 14, 16])])

    # ------------------------------------------------------------ Ajustes de inventario (varias líneas, + o −)
    @app.post("/api/inv/ajustes", endpoint="inv_ajuste")
    @login_requerido
    def inv_ajuste():
        e = empresa_actual()
        exige("inventario")
        eid = e["id"]
        d = request.get_json(force=True) or {}
        fecha = fecha_ok(d.get("fecha") or hoy())
        bodega = int(d.get("bodega_id") or bodega_principal(eid))
        if not db().execute("SELECT 1 FROM bodegas WHERE id=? AND empresa_id=?", (bodega, eid)).fetchone():
            return err("Escoja la bodega")
        lineas_in = [x for x in (d.get("items") or []) if num(x.get("cantidad")) > 0 and x.get("producto_id")]
        if not lineas_in:
            return err("Agregue al menos un ítem con cantidad")
        ex = existencias(eid)
        g.bodega_id = bodega
        did, numero = crear_documento(eid, "AJ", fecha, [dict(cuenta="143505", concepto="temporal", debito=1), dict(cuenta="143505", concepto="temporal", credito=1)],
                                      g.u["id"], dict(total=0), (d.get("observaciones") or "").strip() or None, "Ajuste de inventario")
        db().execute("DELETE FROM asientos WHERE documento_id=?", (did,))
        items, total_aj = [], 0
        for x in lineas_in:
            p = producto_de(eid, x["producto_id"])
            cant = num(x.get("cantidad"))
            sube = x.get("tipo") != "-"
            antes = ex.get(p["id"], {}).get(bodega, 0)
            if sube:
                cu = num(x.get("costo")) or ((p["valor"] / p["stock"]) if p["stock"] else (p["costo"] or 0))
                if cu <= 0:
                    abort(400, f"Escriba el costo unitario de {p['nombre']}")
                v = kx_entrada(eid, p["id"], did, fecha, "Ajuste +", f"{numero} aumento", cant, r0(cant * cu))
                lin = [("143505", v, 0, f"Ajuste: aumento de {cant:g} {p['nombre']}"), ("425035", 0, v, f"Sobrante de inventario {p['nombre']}")]
            else:
                if cant > antes + 1e-9:
                    abort(400, f"En la bodega escogida hay {antes:g} de {p['nombre']}: no se pueden sacar {cant:g}")
                v, _ = kx_salida(eid, p["id"], did, fecha, "Ajuste -", f"{numero} disminución", cant)
                lin = [("529595", v, 0, f"Faltante de inventario {p['nombre']}"), ("143505", 0, v, f"Ajuste: disminución de {cant:g} {p['nombre']}")]
            for cta, deb, cre, txt in lin:
                db().execute("INSERT INTO asientos(documento_id,empresa_id,fecha,cuenta,concepto,debito,credito) VALUES(?,?,?,?,?,?,?)",
                             (did, eid, fecha, cta, txt, deb, cre))
            items.append({"producto_id": p["id"], "codigo": p["codigo"], "nombre": p["nombre"], "tipo": "+" if sube else "-", "cantidad": cant,
                          "cantidad_antes": antes, "cantidad_final": antes + (cant if sube else -cant), "precio": v / cant, "base": v, "iva": 0, "iva_pct": 0})
            total_aj += v if sube else -v
        bn = db().execute("SELECT nombre FROM bodegas WHERE id=?", (bodega,)).fetchone()["nombre"]
        det = {"clase": "ajuste", "bodega_id": bodega, "bodega": bn, "items": items}
        db().execute("UPDATE documentos SET detalle=?, total=? WHERE id=?", (json.dumps(det, ensure_ascii=False), sum(i["base"] for i in items), did))
        db().commit()
        return jsonify({"ok": True, "id": did, "numero": numero, "total_ajustado": total_aj})

    # ------------------------------------------------------------ Bodegas y traslados
    @app.get("/api/inv/bodegas", endpoint="inv_bodegas")
    @login_requerido
    def inv_bodegas():
        e = empresa_actual()
        eid = e["id"]
        ex = existencias(eid)
        bods = bodegas_de(eid)
        vals = {p["id"]: (p["valor"] / p["stock"] if p["stock"] else 0) for p in rows(db().execute("SELECT id, valor, stock FROM productos WHERE empresa_id=?", (eid,)))}
        for b in bods:
            b["items"] = sum(1 for d in ex.values() if abs(d.get(b["id"], 0)) > 1e-9)
            b["valor"] = r0(sum(d.get(b["id"], 0) * vals.get(pid, 0) for pid, d in ex.items()))
        tras = rows(db().execute("SELECT * FROM traslados_bod WHERE empresa_id=? ORDER BY id DESC", (eid,)))
        nb = {b["id"]: b["nombre"] for b in bods}
        for t in tras:
            t["items"] = json.loads(t["items"] or "[]")
            t["origen_nombre"], t["destino_nombre"] = nb.get(t["origen"], "?"), nb.get(t["destino"], "?")
        return jsonify({"bodegas": bods, "traslados": tras})

    @app.post("/api/inv/bodegas", endpoint="inv_bodega_nueva")
    @app.put("/api/inv/bodegas/<int:bid>", endpoint="inv_bodega_editar")
    @login_requerido
    def inv_bodega(bid=None):
        e = empresa_actual()
        exige("inventario")
        d = request.get_json(force=True) or {}
        nombre = (d.get("nombre") or "").strip()
        if not nombre:
            return err("Escriba el nombre de la bodega")
        bodega_principal(e["id"])
        if bid:
            db().execute("UPDATE bodegas SET nombre=?, direccion=?, observaciones=?, activa=? WHERE id=? AND empresa_id=?",
                         (nombre, d.get("direccion"), d.get("observaciones"), 0 if d.get("activa") is False else 1, bid, e["id"]))
        else:
            bid = db().execute("INSERT INTO bodegas(empresa_id,nombre,direccion,observaciones,principal,activa,creado) VALUES(?,?,?,?,0,1,?)",
                               (e["id"], nombre, d.get("direccion"), d.get("observaciones"), ahora())).lastrowid
        db().commit()
        return jsonify({"ok": True, "id": bid})

    @app.post("/api/inv/traslados", endpoint="inv_traslado")
    @login_requerido
    def inv_traslado():
        e = empresa_actual()
        exige("inventario")
        eid = e["id"]
        d = request.get_json(force=True) or {}
        o, de = int(d.get("origen") or 0), int(d.get("destino") or 0)
        validas = {b["id"]: b["nombre"] for b in bodegas_de(eid)}
        if o not in validas or de not in validas or o == de:
            return err("Escoja una bodega de origen y otra de destino")
        ex = existencias(eid)
        items = []
        for x in d.get("items") or []:
            cant = num(x.get("cantidad"))
            if cant <= 0 or not x.get("producto_id"):
                continue
            p = producto_de(eid, x["producto_id"])
            hay = ex.get(p["id"], {}).get(o, 0)
            if cant > hay + 1e-9:
                return err(f"En {validas[o]} hay {hay:g} de {p['nombre']}: no se pueden trasladar {cant:g}")
            items.append({"producto_id": p["id"], "codigo": p["codigo"], "nombre": p["nombre"], "cantidad": cant})
        if not items:
            return err("Agregue al menos un ítem con cantidad")
        n = db().execute("SELECT COUNT(*) FROM traslados_bod WHERE empresa_id=?", (eid,)).fetchone()[0] + 1
        tid = db().execute("INSERT INTO traslados_bod(empresa_id,numero,fecha,origen,destino,items,observaciones,usuario_id,creado) VALUES(?,?,?,?,?,?,?,?,?)",
                           (eid, f"TB-{n:04d}", fecha_ok(d.get("fecha") or hoy()), o, de, json.dumps(items, ensure_ascii=False),
                            (d.get("observaciones") or "").strip() or None, g.u["id"], ahora())).lastrowid
        db().commit()
        return jsonify({"ok": True, "id": tid, "numero": f"TB-{n:04d}"})

    @app.post("/api/inv/traslados/<int:tid>/anular", endpoint="inv_traslado_anular")
    @login_requerido
    def inv_traslado_anular(tid):
        e = empresa_actual()
        exige("inventario")
        db().execute("UPDATE traslados_bod SET estado='anulado' WHERE id=? AND empresa_id=?", (tid, e["id"]))
        db().commit()
        return jsonify({"ok": True})

    # ------------------------------------------------------------ Categorías (con sus cuentas)
    @app.get("/api/inv/categorias", endpoint="inv_categorias")
    @login_requerido
    def inv_categorias():
        e = empresa_actual()
        eid = e["id"]
        cats = categorias(eid)
        cuenta = {}
        for (c,) in db().execute("SELECT categoria FROM productos WHERE empresa_id=? AND categoria IS NOT NULL", (eid,)):
            cuenta[c] = cuenta.get(c, 0) + 1
        out = []
        for nom in sorted(set(cats) | set(cuenta)):
            c = cats.get(nom) or {"id": None, "nombre": nom}
            c["items"] = cuenta.get(nom, 0)
            out.append(c)
        return jsonify({"categorias": out, "defecto": {"inventario": "143505", "ventas": CT["ventas"], "costo": CT["costo_venta"], "devoluciones": "417505"}})

    @app.post("/api/inv/categorias", endpoint="inv_categoria_nueva")
    @app.put("/api/inv/categorias/<int:cid>", endpoint="inv_categoria_editar")
    @login_requerido
    def inv_categoria(cid=None):
        e = empresa_actual()
        exige("maestros")
        eid = e["id"]
        d = request.get_json(force=True) or {}
        nombre = (d.get("nombre") or "").strip()[:40]
        if not nombre:
            return err("Escriba el nombre de la categoría")
        vals = (nombre, (d.get("descripcion") or "").strip() or None, d.get("cuenta_inv") or None, d.get("cuenta_ventas") or None,
                d.get("cuenta_costo") or None, d.get("cuenta_dev") or None)
        if cid:
            viejo = db().execute("SELECT nombre FROM categorias_inv WHERE id=? AND empresa_id=?", (cid, eid)).fetchone()
            if not viejo:
                abort(404)
            db().execute("UPDATE categorias_inv SET nombre=?, descripcion=?, cuenta_inv=?, cuenta_ventas=?, cuenta_costo=?, cuenta_dev=? WHERE id=?", vals + (cid,))
            db().execute("UPDATE productos SET categoria=? WHERE empresa_id=? AND categoria=?", (nombre, eid, viejo["nombre"]))
        else:
            cid = db().execute("INSERT INTO categorias_inv(nombre,descripcion,cuenta_inv,cuenta_ventas,cuenta_costo,cuenta_dev,empresa_id,creado) VALUES(?,?,?,?,?,?,?,?)",
                               vals + (eid, ahora())).lastrowid
        for pid in d.get("productos") or []:
            db().execute("UPDATE productos SET categoria=? WHERE id=? AND empresa_id=?", (nombre, int(pid), eid))
        db().commit()
        return jsonify({"ok": True, "id": cid})

    @app.delete("/api/inv/categorias/<int:cid>", endpoint="inv_categoria_borrar")
    @login_requerido
    def inv_categoria_borrar(cid):
        e = empresa_actual()
        exige("maestros")
        r = db().execute("SELECT nombre FROM categorias_inv WHERE id=? AND empresa_id=?", (cid, e["id"])).fetchone()
        if r:
            db().execute("UPDATE productos SET categoria=NULL WHERE empresa_id=? AND categoria=?", (e["id"], r["nombre"]))
            db().execute("DELETE FROM categorias_inv WHERE id=?", (cid,))
            db().commit()
        return jsonify({"ok": True})

    # ------------------------------------------------------------ Gestión de ítems: plantilla, importar y exportar con Excel
    COLS = ["Código", "Nombre", "Precio de venta", "IVA %", "Unidad", "Categoría", "Cantidad inicial", "Costo unitario"]

    @app.get("/api/inv/plantilla.xlsx", endpoint="inv_plantilla")
    @login_requerido
    def inv_plantilla():
        filas = [["#Ítems para importar"], ["Una fila por ítem. Si escribe cantidad inicial y costo unitario se registra el inventario inicial (143505 contra 310505) y se abre su kárdex."], [],
                 ["#" + COLS[0]] + COLS[1:], ["T-01", "Termo de acero 500 ml", 35000, 19, "unidad", "Hogar", 20, 18000],
                 ["T-02", "Termo infantil 350 ml", 28000, 19, "unidad", "Hogar", None, None]]
        return excel("Plantilla_items", [("Ítems", filas, [10, 34, 14, 8, 10, 14, 14, 14])])

    @app.get("/api/inv/items.xlsx", endpoint="inv_items_excel")
    @login_requerido
    def inv_items_excel():
        e = empresa_actual()
        filas = [["#" + e["nombre"]], ["#Ítems de venta"], [f"Generado el {ahora()}"], [], ["#Código", "Nombre", "Precio de venta", "IVA %", "Unidad", "Categoría", "Existencias", "Costo unitario", "Valor", "Estado"]]
        for p in rows(db().execute("SELECT * FROM productos WHERE empresa_id=? ORDER BY nombre", (e["id"],))):
            filas.append([p["codigo"] or "", p["nombre"], p["precio"], p["iva"], p.get("unidad") or "unidad", p.get("categoria") or "", p["stock"],
                          round(p["valor"] / p["stock"], 2) if p["stock"] else None, p["valor"], "Activo" if p["activo"] else "Inactivo"])
        return excel("Items_de_venta", [("Ítems", filas, [10, 34, 14, 8, 10, 14, 12, 14, 14, 10])])

    @app.post("/api/inv/importar", endpoint="inv_importar")
    @login_requerido
    def inv_importar():
        e = empresa_actual()
        exige("maestros")
        eid = e["id"]
        f = request.files.get("archivo")
        if not f:
            return err("Escoja el archivo de Excel")
        try:
            hojas = excel_simple.leer(io.BytesIO(f.read()))
        except Exception:  # noqa: BLE001
            return err("No se pudo leer el archivo. Use la plantilla en Excel (.xlsx).")
        filas = hojas[0][1] if hojas else []
        enc = next((i for i, r in enumerate(filas) if any(str(c or "").strip().lower() == "nombre" for c in r)), None)
        if enc is None:
            return err("No encontré la fila de títulos (debe tener una columna «Nombre»). Use la plantilla.")
        tit = [str(c or "").strip().lower() for c in filas[enc]]

        def col(*nombres):
            return next((i for i, t in enumerate(tit) if any(t.startswith(n) for n in nombres)), None)
        ic, inom, ipre, iiva, iun, icat, ican, icos = (col("código", "codigo"), col("nombre"), col("precio"), col("iva"), col("unidad"),
                                                         col("categor"), col("cantidad"), col("costo"))
        fecha = fecha_ok(request.form.get("fecha") or e.get("fecha_inicio") or hoy())
        creados, saltados, errores = [], [], []
        existentes = {(r["codigo"] or "").strip().upper() for r in db().execute("SELECT codigo FROM productos WHERE empresa_id=?", (eid,)) if r["codigo"]}

        def v(r, i):
            return r[i] if i is not None and i < len(r) else None
        for n, r in enumerate(filas[enc + 1:], start=enc + 2):
            nombre = str(v(r, inom) or "").strip()
            if not nombre:
                continue
            cod = str(v(r, ic) or "").strip()
            if cod and cod.upper() in existentes:
                saltados.append(f"Fila {n}: {cod} ya existe")
                continue
            try:
                cant, costo = num(v(r, ican)), num(v(r, icos))
                pid = db().execute("INSERT INTO productos(codigo,nombre,precio,iva,unidad,categoria,empresa_id) VALUES(?,?,?,?,?,?,?)",
                                   (cod, nombre, pesos(v(r, ipre)), num(v(r, iiva), 19), str(v(r, iun) or "unidad").strip() or "unidad",
                                    str(v(r, icat) or "").strip() or None, eid)).lastrowid
                if cant > 0 and costo > 0:
                    val = pesos(cant * costo)
                    did, _ = crear_documento(eid, "CC", fecha, [dict(cuenta="143505", concepto=f"Inventario inicial {nombre}", debito=val),
                                                                dict(cuenta="310505", concepto=f"Aporte en mercancías {nombre}", credito=val)],
                                             g.u["id"], {"total": val}, f"Inventario inicial: {cant:g} un. de {nombre} a {costo:,.0f}", "INV. INICIAL")
                    kx_entrada(eid, pid, did, fecha, "SI", "Saldo inicial", cant, val)
                creados.append(nombre)
                if cod:
                    existentes.add(cod.upper())
            except Exception as ex:  # noqa: BLE001
                errores.append(f"Fila {n}: {getattr(ex, 'description', ex)}")
        db().commit()
        return jsonify({"ok": True, "creados": creados, "saltados": saltados, "errores": errores})

    # ------------------------------------------------------------ capa educativa: el kárdex del ítem frente a la clave
    @app.get("/api/inv/items/<int:pid>/clave", endpoint="inv_item_clave")
    @login_requerido
    def inv_item_clave(pid):
        e = empresa_actual()
        p = producto_de(e["id"], pid)
        instr = g.u["role"] == "instructor"
        norm = ns.get("_cod_norm") or (lambda k: str(k or "").strip().upper())
        if e.get("ejercicio_id"):
            xs = rows(db().execute("SELECT * FROM ejercicios WHERE id=?", (e["ejercicio_id"],)))
        else:
            xs = ns["ejercicios_de"](ns["gid"](e), not instr)
        mios = {norm(p["codigo"] or ""), norm(p["nombre"])}
        out = []
        for ej in xs:
            pts = ns["_clave_puntos"](ej) or {}
            k = next((k for k in pts if k[:1] == "k" and norm(k[1:]) in mios), None)
            if not k:
                continue
            c = pts[k]
            cant, tot = saldo_a(pid, ej["hasta"])
            ok = abs((c.get("valor") or 0) - tot) <= 1 and (c.get("cant") is None or abs((c.get("cant") or 0) - cant) < 1e-6)
            it = {"ejercicio": ej["titulo"], "hasta": ej["hasta"], "ok": ok, "mio_cant": cant, "mio_valor": tot,
                  "cant_ok": c.get("cant") is None or abs((c.get("cant") or 0) - cant) < 1e-6}
            if instr:
                it.update(clave_cant=c.get("cant"), clave_valor=c.get("valor"))
            out.append(it)
        return jsonify({"comparaciones": out, "instructor": instr})

    ns["inv_existencias"] = existencias
    ns["bodega_principal"] = bodega_principal

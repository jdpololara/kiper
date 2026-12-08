"""Mis errores (Activos I y II, 2026-11-28). Código idéntico en los dos talleres.

Aprendiz: GET /api/miserrores → sus errores con «cómo corregirlo», por libro (taller general o práctica):
  · lo que el sistema encuentra en el libro (asiento que no cuadra, pendiente, caja en negativo, repetidos…), con corr_analizar;
  · si el instructor tiene clave, la comparación documento por documento (paso_a_paso_comparar), con lo que falta,
    lo que sobra y lo que cambia en cada documento.
Instructor: lo mismo por aprendiz (?uid=), un resumen de todos (/api/instructor/miserrores_resumen) y el límite de
ediciones por documento (antes fijo en 2) por todos / grupo / aprendiz, y si el aprendiz ve los valores de la clave.

Se engancha al final de la app (después de correccion, paso_a_paso y edicion_aprendiz):
    import errores_aprendiz; errores_aprendiz.instalar(globals())
Tabla nueva: correccion_config(company_id, user_id, limite, ver_correcto). company_id = plantilla del grupo (0 = todos).
limite NULL = hereda, -1 = sin límite, n = ediciones por documento.
"""
import json
import re

from flask import abort, g, jsonify, request, session

LIMITE_DEFECTO = 3

ESQUEMA = """CREATE TABLE IF NOT EXISTS correccion_config (
  company_id INTEGER NOT NULL, user_id INTEGER NOT NULL, limite INTEGER, ver_correcto INTEGER,
  actualizado TEXT, PRIMARY KEY (company_id, user_id))"""

COMO = {
    "tercero": "Abra {doc} › «✏️ Editar» y cambie el {quien}.",
    "forma": "Abra {doc} › «🧾 Productos y valores» y cambie la forma de pago (contado o crédito).",
    "medio": "Abra {doc} › «🧾 Productos y valores» y cambie el medio de pago (efectivo, banco…).",
    "pago": "Abra {doc} › «🧾 Productos y valores» y corrija cuánto se pagó por cada medio.",
    "producto": "Abra {doc} › «🧾 Productos y valores» y corrija los productos.",
    "cantidad": "Abra {doc} › «🧾 Productos y valores» y corrija la cantidad.",
    "precio": "Abra {doc} › «🧾 Productos y valores» y corrija el precio.",
    "iva_pct": "Abra {doc} › «🧾 Productos y valores» y corrija el IVA del producto.",
    "subtotal": "Abra {doc} › «🧾 Productos y valores»: el subtotal sale de las cantidades y los precios.",
    "iva": "Abra {doc} › «🧾 Productos y valores»: el IVA sale de los productos y su porcentaje.",
    "total": "Abra {doc} › «🧾 Productos y valores» y revise cantidades, precios e IVA.",
    "cuenta": "Abra {doc} › «✏️ Editar» el asiento y cambie la cuenta.",
    "asiento": "Abra {doc} › «✏️ Editar» el asiento (débitos y créditos).",
    "fecha": "Abra {doc} › «✏️ Editar» y corrija la fecha.",
}
OCULTO = {
    "tercero": "El {quien} no es el correcto.",
    "forma": "La forma de pago (contado o crédito) no es la correcta.",
    "medio": "El medio de pago no es el correcto.",
    "pago": "Lo pagado por cada medio no coincide.",
    "producto": "Los productos no coinciden (sobra o falta uno).",
    "cantidad": "Una cantidad no coincide.",
    "precio": "Un precio no coincide.",
    "iva_pct": "El IVA de un producto no coincide.",
    "subtotal": "El subtotal no coincide.",
    "iva": "El IVA no coincide.",
    "total": "El total no coincide.",
    "fecha": "La fecha no coincide.",
}


def instalar(ns):
    app, db, rows = ns["app"], ns["db"], ns["rows"]
    login_requerido, instructor_requerido = ns["login_requerido"], ns["instructor_requerido"]
    libro_de, corrigiendo, ahora = ns["libro_de"], ns["corrigiendo"], ns["ahora"]
    A1 = "ficha_actual" in ns
    NOMBRE_DOC = ns.get("NOMBRE_DOC", {})

    def _tabla():
        db().execute(ESQUEMA)

    with app.app_context():
        try:
            _tabla()
            db().commit()
        except Exception:
            pass

    def _cols(t):
        return {r[1] for r in db().execute(f'PRAGMA table_info("{t}")')}

    # ------------------------------------------------------------ configuración (límite y ver valores)
    def filas_config():
        _tabla()
        return {(r["company_id"], r["user_id"]): dict(r) for r in db().execute("SELECT * FROM correccion_config")}

    def config(grupo, uid, todas=None):
        todas = todas if todas is not None else filas_config()
        lim, ver, origen = LIMITE_DEFECTO, 0, "el sistema (3 por documento)"
        for clave, nom in (((0, 0), "todos los grupos"), ((grupo or 0, 0), "el grupo"), ((grupo or 0, uid), "este aprendiz")):
            f = todas.get(clave)
            if not f:
                continue
            if f["limite"] is not None:
                lim, origen = (None if f["limite"] < 0 else f["limite"]), nom
            if f["ver_correcto"] is not None:
                ver = f["ver_correcto"]
        lim, origen = None, "sin límite (2026-12-06: el aprendiz corrige las veces que necesite)"
        return {"limite": lim, "ver_correcto": bool(ver), "origen": origen,
                "propio": todas.get((grupo or 0, uid)) or {}, "grupo": todas.get((grupo or 0, 0)) or {}, "global": todas.get((0, 0)) or {}}

    def limite_de(uid):
        """Ediciones por documento que tiene este aprendiz (None = sin límite). Lo usa edicion_aprendiz."""
        u = db().execute("SELECT empresa_id FROM users WHERE id=?", (uid,)).fetchone()
        return config(u["empresa_id"] if u else 0, uid)["limite"]

    ns["limite_ediciones_de"] = limite_de

    # ------------------------------------------------------------ fecha de trabajo (fin del periodo) que fija el instructor
    # Un documento solo es de «fecha futura» si pasa de: hoy, la fecha de trabajo del taller y la fecha de corte de los ejercicios del libro.
    def fecha_trabajo():
        v = _get("fecha_trabajo", None)
        return v if isinstance(v, str) and re.match(r"^\d{4}-\d{2}-\d{2}$", v) else None

    def fecha_limite(lid):
        cands = [fecha_trabajo()]
        try:
            e = db().execute("SELECT * FROM empresas WHERE id=?", (lid,)).fetchone()
            if e:
                e = dict(e)
                if A1 and e.get("ejercicio_id"):
                    r = db().execute("SELECT hasta FROM ejercicios WHERE id=?", (e["ejercicio_id"],)).fetchone()
                    cands.append(r[0] if r else None)
                else:
                    grupo = e.get("grupo_id") or e["id"]
                    cands += [x.get("hasta") for x in ns["ejercicios_de"](grupo, False)]
        except Exception:
            pass
        cands = [c for c in cands if c and c != "9999-12-31"]
        return max(cands) if cands else None

    ns["fecha_limite"] = fecha_limite

    # ------------------------------------------------------------ prácticas cerradas: sus errores no salen en ninguna parte
    # Activos I: práctica cerrada = practica_activa 0 (el instructor la cierra en Ejercicios). Activos II: columna nueva ejercicios.cerrada.
    # En las pantallas de errores, revisión y paso a paso (g._sin_cerradas) los ejercicios cerrados no existen; en Ejercicios el
    # instructor los sigue viendo para volver a abrirlos. El aprendiz no ve en Activos II un ejercicio cerrado. Nada se borra.
    if not A1:
        with app.app_context():
            try:
                if "cerrada" not in _cols("ejercicios"):
                    db().execute("ALTER TABLE ejercicios ADD COLUMN cerrada INTEGER DEFAULT 0")
                    db().commit()
            except Exception:
                pass

    def ej_cerrado(ej):
        if A1:
            return not ej.get("practica_activa")
        return bool(ej.get("cerrada"))

    def libro_cerrado(lid):
        """Activos I: el libro es de una práctica cerrada."""
        if not A1:
            return False
        try:
            r = db().execute("SELECT x.practica_activa FROM empresas e JOIN ejercicios x ON x.id=e.ejercicio_id WHERE e.id=?", (lid,)).fetchone()
            return bool(r) and not r[0]
        except Exception:
            return False

    ns["ej_cerrado"], ns["libro_cerrado"] = ej_cerrado, libro_cerrado
    _ejercicios_base = ns["ejercicios_de"]

    def ejercicios_de_sin_cerradas(grupo, solo_publicados):
        out = _ejercicios_base(grupo, solo_publicados)
        try:
            quitar = (solo_publicados and not A1) or getattr(g, "_sin_cerradas", False)
        except Exception:
            quitar = bool(solo_publicados and not A1)
        return [x for x in out if not ej_cerrado(x)] if quitar else out

    ns["ejercicios_de"] = ejercicios_de_sin_cerradas
    SIN_CERRADAS = {"api_revision", "api_revision_aprendiz", "corr_errores", "miserrores", "miserrores_resumen", "paso_a_paso"}

    @app.before_request
    def _marcar_sin_cerradas():
        if request.endpoint in SIN_CERRADAS:
            g._sin_cerradas = True

    if not A1:
        @app.post("/api/instructor/ejercicios/<int:xid>/cerrar", endpoint="ejercicio_cerrar")
        @instructor_requerido
        def api_cerrar(xid):
            v = 1 if (request.get_json(force=True) or {}).get("cerrada") else 0
            db().execute("UPDATE ejercicios SET cerrada=? WHERE id=?", (v, xid))
            db().commit()
            return jsonify({"ok": True, "cerrada": v})

        @app.get("/api/instructor/ejercicios_cerrados", endpoint="ejercicios_cerrados")
        @instructor_requerido
        def api_cerrados():
            return jsonify({str(r["id"]): bool(r["cerrada"]) for r in db().execute("SELECT id, COALESCE(cerrada,0) cerrada FROM ejercicios")})

        _ver_ej = app.view_functions.get("api_ejercicio")
        if _ver_ej:
            @login_requerido
            def api_ejercicio_cerrado(xid):
                if g.u["role"] != "instructor" and not corrigiendo():
                    r = db().execute("SELECT COALESCE(cerrada,0) FROM ejercicios WHERE id=?", (xid,)).fetchone()
                    if r and r[0]:
                        abort(404, "Esta práctica está cerrada.")
                return _ver_ej(xid)
            app.view_functions["api_ejercicio"] = api_ejercicio_cerrado

    # ------------------------------------------------------------ explicar un punto de la clave de saldos: por qué, cómo y por dónde
    MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"]

    def _mes(per):
        try:
            return f"{MESES[int(per[5:7]) - 1]} de {per[:4]}"
        except Exception:
            return per

    def _pz(v):
        return "$ " + f"{round(abs(v or 0)):,}".replace(",", ".")

    def explicar_punto(ej, it, lid):
        """it = renglón de comparar(con_clave=True) que NO cuadra → {"porque", "como", "ir": [{"txt", "hash"}]}."""
        k = it.get("clave") or ""
        tipo, resto = k[:1], k[1:]
        mio, ok = it.get("mio") or 0, it.get("correcto")
        con = db()
        porque, como, ir = "", "", []
        try:
            if tipo in ("a", "m", "p") and "_af_buscar" in ns:
                cod, _, per = resto.partition("|")
                try:
                    desde = (json.loads(ej.get("clave_json") or "{}") or {}).get("desde") or "2026-11-01"
                except ValueError:
                    desde = "2026-11-01"
                a, n = ns["_af_buscar"](lid, cod, desde)
                if not a:
                    porque = f"No se encontró en su libro el activo {cod} (comprado desde el {desde}): no lo ha registrado o lo registró con otro nombre."
                    como = "Registre la compra del activo con los datos del enunciado (Activos fijos › Nuevo activo)."
                    ir = [{"txt": "Ir a Activos fijos", "hash": "#/activos"}]
                elif n > 1:
                    porque = f"El activo {cod} está registrado {n} veces."
                    como = "Deje uno solo: anule la compra repetida (y su depreciación, si la registró)."
                    ir = [{"txt": "Ir a Activos fijos", "hash": "#/activos"}]
                elif tipo == "a":
                    porque = f"El costo del activo en su libro es {_pz(mio)} y debe ser {_pz(ok)}." + (" (Al costo se le suman el transporte, la instalación y los impuestos no descontables.)" if ok and mio and ok > mio else "")
                    como = f"Abra el activo {a['codigo']} › «Editar» y corrija el costo (o anule la compra y regístrela de nuevo)."
                    ir = [{"txt": f"Abrir {a['codigo']}", "hash": f"#/activos/{a['id']}"}]
                elif tipo == "p":
                    porque = f"De la factura de {a['codigo']} lleva pagado {_pz(mio)} y debe quedar pagado {_pz(ok)}."
                    como = "Registre (o corrija) el pago al proveedor en Pagos y egresos, aplicado a la factura de ese activo."
                    ir = [{"txt": "Ir a Pagos y egresos", "hash": "#/pagos"}]
                else:  # depreciación del mes
                    calc = ns["_calcular_cierre"](lid, per, {}, True) if "_calcular_cierre" in ns else {"filas": []}
                    f = next((x for x in calc["filas"] if x["id"] == a["id"]), None)
                    if not mio:
                        porque = f"No tiene registrada la depreciación de {_mes(per)} de {a['codigo']} {a['nombre']}."
                        if f and f.get("pide_unidades"):
                            porque += " Este activo se deprecia por unidades de producción: cuando registró ese mes no escribió las unidades, y por eso el sistema lo dejó por fuera."
                            como = f"Vaya a Depreciación del mes › {_mes(per)}, escriba las unidades (km, horas…) de {a['codigo']} que dice el enunciado y oprima «Registrar». Solo se registra lo que falta."
                        elif (a.get("fecha_uso") or "") > f"{per}-31":
                            porque += f" El activo dice que empezó a usarse el {a['fecha_uso']}, después de ese mes."
                            como = f"Si se usó desde {_mes(per)}, abra {a['codigo']} › «Editar» y corrija la fecha de uso; luego registre la depreciación del mes."
                        else:
                            como = f"Vaya a Depreciación del mes › {_mes(per)} y oprima «Registrar» (solo se registra lo que falta)."
                        ir = [{"txt": f"Depreciación de {_mes(per)}", "hash": f"#/depreciacion/{per}"}, {"txt": f"Ver {a['codigo']}", "hash": f"#/activos/{a['id']}"}]
                    else:
                        porque = f"La depreciación de {_mes(per)} de {a['codigo']} es {_pz(mio)} y debe ser {_pz(ok)}: revise el costo, el valor residual, la vida útil, el método y la fecha de uso del activo" + (" (y las unidades del mes)." if f and f.get("pide_unidades") is not None and a.get("metodo") == "unidades" else ".")
                        como = f"Corrija los datos del activo ({a['codigo']} › «Editar»), anule el comprobante de depreciación de {_mes(per)} y vuelva a registrarlo."
                        ir = [{"txt": f"Ver {a['codigo']}", "hash": f"#/activos/{a['id']}"}, {"txt": f"Depreciación de {_mes(per)}", "hash": f"#/depreciacion/{per}"}]
            elif tipo == "k":
                p = None
                for r in con.execute("SELECT id, codigo, nombre FROM productos WHERE empresa_id=?", (lid,)):
                    if re.sub(r"[\s\-_.]+", "", str(r["codigo"] or r["nombre"] or "")).upper() == re.sub(r"[\s\-_.]+", "", resto).upper():
                        p = r
                        break
                if not p:
                    porque = f"En su libro no existe el producto {resto}: no lo ha creado, o lo creó con otro código, y por eso su kárdex no tiene saldo."
                    como = f"Cree el producto con el código {resto} en Productos y registre sus compras y ventas con los datos del enunciado."
                    ir = [{"txt": "Ir a Productos", "hash": "#/productos"}, {"txt": "Ir a Inventario", "hash": "#/inventario"}]
                else:
                    cq, oq = it.get("mio_cant"), it.get("correcto_cant")
                    porque = f"El kárdex de {p['codigo']} termina con {_pz(mio)}" + (f" ({cq:g} u)" if cq is not None else "") + f" y debe terminar con {_pz(ok)}" + (f" ({oq:g} u)" if oq is not None else "") + "."
                    como = "Abra el kárdex y compare movimiento por movimiento con el enunciado: le falta o le sobra una compra o venta, o una cantidad o un costo está mal."
                    ir = [{"txt": f"Abrir kárdex {p['codigo']}", "hash": f"#/inventario/{p['id']}"}]
            elif tipo == "c":
                cta = resto
                hasta = ej.get("hasta") or "9999-12-31"
                docs = rows(con.execute("SELECT d.id, d.numero, d.fecha, SUM(a.debito-a.credito) v FROM asientos a JOIN documentos d ON d.id=a.documento_id "
                                        "WHERE a.empresa_id=? AND d.estado='activo' AND a.fecha<=? AND a.cuenta=? GROUP BY d.id ORDER BY d.fecha, d.id", (lid, hasta, cta)))
                if not docs:
                    porque = f"Ningún documento de su libro mueve la cuenta {cta}: le falta registrar ese movimiento, o lo registró en otra cuenta."
                    como = "Busque en el enunciado qué operación usa esta cuenta y regístrela (o corrija el asiento donde usó otra cuenta)."
                else:
                    porque = f"Su saldo es {_pz(mio)} y debe ser {_pz(ok or 0)}. Estos documentos mueven la cuenta: " + ", ".join(f"{d['numero']} ({d['fecha']}) {'+' if d['v'] >= 0 else '−'}{_pz(d['v'])}" for d in docs[:8]) + ("…" if len(docs) > 8 else "") + "."
                    como = "Revise esos documentos contra el enunciado (valores, medio de pago y cuentas del asiento): le sobra o le falta uno, o un valor está mal."
                    ir = [{"txt": f"Abrir {d['numero']}", "hash": f"#/doc/{d['id']}"} for d in docs[:4]]
        except Exception:
            app.logger.exception("explicar_punto")
        return {"porque": porque, "como": como, "ir": ir}

    ns["explicar_punto"] = explicar_punto

    def saldos_ejercicios(lid, ver, instr):
        """Activos II: los saldos que no cuadran con la clave de cada ejercicio (solo los publicados para el aprendiz)."""
        out = []
        if A1 or "comparar" not in ns:
            return out
        e = db().execute("SELECT grupo_id FROM empresas WHERE id=?", (lid,)).fetchone()
        grupo = (e["grupo_id"] if e else None) or lid
        for ej in ns["ejercicios_de"](grupo, False):
            if (not ej.get("publicado") and not instr) or ej_cerrado(ej):
                continue
            try:
                r = ns["comparar"](ej, lid, con_clave=True)
            except Exception:
                continue
            if r.get("sin_clave"):
                continue
            for it in r["items"]:
                if it["ok"]:
                    continue
                x = explicar_punto(ej, it, lid)
                et = re.sub(r"^Cuenta\s+", "", it["etiqueta"])
                texto = (f"«{ej['titulo']}» · {et}: " + (x["porque"] if ver else "no cuadra con la clave.")) + ("" if ej.get("publicado") else " (ejercicio sin publicar: el aprendiz todavía no lo ve)")
                out.append({"fuente": "saldo", "nivel": "mal" if ej.get("publicado") else "aviso", "doc": None, "numero": None, "fecha": None,
                            "texto": texto, "como": x["como"], "ir": x["ir"], "origen": [], "ediciones": None})
        return out

    @app.get("/api/instructor/fecha_trabajo", endpoint="fecha_trabajo_ver")
    @instructor_requerido
    def api_fecha_ver():
        return jsonify({"fecha": fecha_trabajo(), "hoy": ns["hoy"]()})

    @app.put("/api/instructor/fecha_trabajo", endpoint="fecha_trabajo_poner")
    @instructor_requerido
    def api_fecha_poner():
        v = ((request.get_json(force=True) or {}).get("fecha") or "").strip()[:10]
        if v and not re.match(r"^\d{4}-\d{2}-\d{2}$", v):
            return jsonify({"error": "Fecha inválida (use AAAA-MM-DD)."}), 400
        con = db()
        con.execute("INSERT OR REPLACE INTO settings(k, v) VALUES('fecha_trabajo', ?)", (json.dumps(v or None),))
        con.commit()
        return jsonify({"ok": True, "fecha": v or None})

    def usadas(did):
        try:
            r = db().execute("SELECT n FROM ediciones_aprendiz WHERE documento_id=?", (did,)).fetchone()
            return (r[0] if r else 0) or 0
        except Exception:
            return 0

    # ------------------------------------------------------------ libros del aprendiz
    def libros_de(uid, grupo, para_aprendiz):
        con = db()
        out = []
        lid = libro_de(grupo, uid, crear=False)
        if lid:
            out.append({"id": lid, "nombre": "Taller general"})
        if A1 and "ejercicio_id" in _cols("empresas"):
            for r in con.execute("SELECT e.id, x.titulo FROM empresas e JOIN ejercicios x ON x.id=e.ejercicio_id WHERE e.grupo_id=? AND e.dueno_id=? "
                                 "AND e.ejercicio_id IS NOT NULL ORDER BY x.id", (grupo, uid)):
                if para_aprendiz and "practica_oculta" in ns and ns["practica_oculta"](r["id"]):
                    continue
                if libro_cerrado(r["id"]):  # práctica cerrada: sus errores no salen
                    continue
                out.append({"id": r["id"], "nombre": f"Práctica «{r['titulo']}»"})
        for x in out:
            r = con.execute("SELECT COUNT(*) n, MAX(creado) ult FROM documentos WHERE empresa_id=? AND usuario_id=?", (x["id"], uid)).fetchone()
            x["docs"], x["ultimo"] = r["n"], r["ult"] or ""
        return out

    # ------------------------------------------------------------ clave con la que se compara ese libro
    def _get(k, defecto=None):
        try:
            r = db().execute("SELECT v FROM settings WHERE k=?", (k,)).fetchone()
            return json.loads(r[0]) if r and r[0] else defecto
        except Exception:
            return defecto

    def clave_para(grupo, lid):
        e = db().execute("SELECT * FROM empresas WHERE id=?", (lid,)).fetchone()
        if not e:
            return None, None, None, None
        e = dict(e)
        try:
            todos = ns["ejercicios_de"](grupo, False)
        except Exception:
            todos = []
        if A1:
            xid = e.get("ejercicio_id")
            ejs = [x for x in todos if x["id"] == xid] if xid else []
            try:
                ficha = ns["ficha_de_empresa"](grupo)
            except Exception:
                ficha = 1
            ctx = f"ej{xid}" if xid else f"gen{ficha}"
        else:
            ejs, ctx = todos, "a2"
        guardada = (_get("paso_ref", {}) or {}).get(ctx)
        propia = next((x for x in ejs if x.get("clave_id")), None)
        aviso = None
        if "paso_elegir" in ns:  # misma elección que «Comparar paso a paso» (y si la guardada no sirve, un libro que cuadra)
            try:
                valor, aviso, _ = ns["paso_elegir"](e, grupo, lid, ejs, None, guardada, propia)
            except Exception:
                app.logger.exception("miserrores elegir clave")
                valor = guardada or (str(propia["clave_id"]) if propia else "none")
        else:
            valor = guardada or (str(propia["clave_id"]) if propia else "none")
        ej_hasta = (ejs[0].get("hasta") if (A1 and ejs) else None) or "9999-12-31"
        if not valor or valor == "none":
            return None, None, None, None
        if str(valor).startswith("x"):
            c = next((c for c in (_get("claves_paso", []) or []) if c.get("id") == valor), None)
            return (c, f"Excel: {c['nombre']}", "9999-12-31", None) if c else (None, None, None, None)
        try:
            cid = int(valor)
        except ValueError:
            return None, None, None, None
        if cid == lid or not db().execute("SELECT 1 FROM empresas WHERE id=?", (cid,)).fetchone():
            return None, None, None, None
        ej = next((x for x in todos if x.get("clave_id") == cid), None)
        if ej:
            return cid, f"Clave del ejercicio «{ej['titulo']}»", (ej.get("hasta") or "9999-12-31"), aviso
        nom = ns["paso_nombre_libro"](cid) if "paso_nombre_libro" in ns else "otro libro"
        return cid, f"Libro de {nom}", ej_hasta, aviso

    # ------------------------------------------------------------ convertir hallazgos en «error + cómo corregir»
    def como_problema(p, docnum):
        t = p.get("texto", "")
        d = docnum or "el documento"
        if "no cuadra" in t:
            return f"Abra {d} › «✏️ Editar» el asiento: la suma de los débitos debe ser igual a la de los créditos."
        if "No tiene asiento" in t:
            return f"Abra {d} y elabore el asiento (o pídale al instructor que lo revise)."
        if "no ha elaborado el asiento" in t:
            return f"Abra {d} y oprima «✍️ Elaborar el asiento»."
        if "repetido" in t:
            return "Si es el mismo movimiento registrado dos veces, anule uno de los dos."
        if "negativo" in t and p.get("seccion") == "dinero":
            return "No puede salir más dinero del que hay. Revise las fechas (el saldo inicial debe ir primero), los pagos que eran por banco y no en efectivo, y si le falta registrar un ingreso."
        if "existencias negativas" in t:
            return "Vendió más de lo que tenía: le falta registrar una compra o una cantidad vendida está mal."
        if "contrario a su naturaleza" in t:
            return "Revise los asientos de esa cuenta: puede que esté al revés (débito por crédito) o que haya usado esa cuenta en lugar de otra."
        if "sigue abierto" in t:
            return "Entre al POS y cierre el turno con el conteo de la caja."
        if "Recalcular" in t:
            return "Pídale al instructor que recalcule el cierre del turno."
        if "sobrante" in t or "faltante" in t:
            return "Revise el conteo de billetes y monedas del cierre y las ventas en efectivo del turno."
        if "fecha futura" in t:
            return f"Abra {d} › «✏️ Editar» y corrija la fecha."
        if "crédito y no tiene" in t:
            return f"Abra {d} › «✏️ Editar» y escoja el cliente o proveedor."
        if "no dice de qué banco" in t:
            return f"Abra {d} › «✏️ Editar» el asiento y escoja la cuenta bancaria en esa línea."
        if "no está en el plan de cuentas" in t:
            return "Cree esa cuenta en el plan de cuentas o cambie el asiento a una cuenta que exista."
        if "abonaron más" in t:
            return "Revise los recibos o egresos que aplicó a esa factura: alguno sobra o tiene un valor de más."
        return ""

    def ocultar(dif, quien):
        c = dif.get("campo")
        if c in ("asiento", "cuenta"):
            if "No ha elaborado" in dif["txt"]:
                return dif["txt"]
            ctas = re.findall(r"cuenta (\d{4,})", dif["txt"])
            if c == "cuenta" and ctas:
                return f"Asiento: la cuenta {ctas[0]} no es la que corresponde a ese valor."
            if "al revés" in dif["txt"] and ctas:
                return f"Asiento: la cuenta {ctas[0]} está al revés (débito por crédito)."
            if "le falta la cuenta" in dif["txt"]:
                return "Asiento: le falta una cuenta."
            if "le sobra la cuenta" in dif["txt"] and ctas:
                return f"Asiento: la cuenta {ctas[0]} no va en este asiento."
            return f"Asiento: revise el valor de la cuenta {ctas[0]}." if ctas else "Asiento: revise las cuentas y los valores."
        if c == "fecha" and "ANTES de sus saldos iniciales" in dif["txt"]:
            return dif["txt"]
        if c == "producto":
            m = re.search(r"le (falta|sobra) «([^»]+)»", dif["txt"])
            if m:
                return f"Producto: le {m.group(1)} «{m.group(2)}»."
        if c in ("cantidad", "precio", "iva_pct"):
            m = re.search(r"«([^»]+)»", dif["txt"])
            nom = {"cantidad": "La cantidad", "precio": "El precio", "iva_pct": "El IVA"}[c]
            if m:
                return f"{nom} de «{m.group(1)}» no es la correcta."
        return OCULTO.get(c, "Este dato no coincide con la clave.").format(quien=quien)

    def _m(v):
        return "$ " + f"{round(v or 0):,}".replace(",", ".")

    def _sm(v):
        return ("+" if v > 0 else "−") + _m(abs(v))

    def saldos_con_origen(lid, P, ver, es_excel):
        """Saldos que no cuadran (con la clave de saldos del ejercicio o, si no hay, con la referencia) y DE DÓNDE viene cada diferencia:
        los documentos donde esa cuenta se mueve distinto que en la referencia (o que faltan / sobran)."""
        out = []
        dif = {}  # cuenta → (etiqueta, mío, correcto)
        e = db().execute("SELECT * FROM empresas WHERE id=?", (lid,)).fetchone()
        xid = (dict(e).get("ejercicio_id") if e else None) if A1 else None
        if xid and "comparar" in ns:
            r = db().execute("SELECT * FROM ejercicios WHERE id=?", (xid,)).fetchone()
            if r and (r["clave_json"] or r["clave_id"]):
                try:
                    c = ns["comparar"](dict(r), lid, True)
                    for it in c.get("items") or []:
                        if not it["ok"]:
                            dif[it["clave"][1:]] = (re.sub(r"^Cuenta\s+", "", it["etiqueta"]), it["mio"], it.get("correcto") or 0)
                except Exception:
                    app.logger.exception("miserrores saldos")
        if not dif and P and not es_excel:  # sin clave de saldos: los saldos que salen de la referencia
            sk, sm, nom = {}, {}, {}
            for f in P["filas"]:
                for lado, acc in (("k", sk), ("m", sm)):
                    for l in (f[lado] or {}).get("asiento") or []:
                        acc[l["cuenta"]] = acc.get(l["cuenta"], 0) + (l["debito"] or 0) - (l["credito"] or 0)
                        nom.setdefault(l["cuenta"], l.get("nombre") or "")
            for cta in set(sk) | set(sm):
                if abs(sk.get(cta, 0) - sm.get(cta, 0)) > 1:
                    dif[cta] = (f"{cta} {nom.get(cta, '')}".strip(), sm.get(cta, 0), sk.get(cta, 0))
        for cta in sorted(dif):
            et, mio, ok = dif[cta]
            origen = []
            if P and not es_excel:
                for f in P["filas"]:
                    def mueve(d):
                        return sum((l["debito"] or 0) - (l["credito"] or 0) for l in (d or {}).get("asiento") or [] if l["cuenta"] == cta)
                    ek, em = mueve(f["k"]), mueve(f["m"])
                    if abs(ek - em) <= 1:
                        continue
                    d = f["m"] or f["k"]
                    quien = (" " + " ".join(d["tercero"].split())) if d.get("tercero") else ""
                    if f["estado"] == "falta":
                        txt = f"Le falta {d['nombre_tipo']}{quien} del {d['fecha']}" + (f": movía esta cuenta {_sm(ek)}." if ver else ".")
                    elif f["estado"] == "sobra":
                        txt = f"{d['numero']}{quien}: no está en la clave" + (f" y mueve esta cuenta {_sm(em)}." if ver else ".")
                    else:
                        det = "; ".join(x["txt"] for x in f["dif"] if x["nivel"] != "info" and x["campo"] in ("medio", "forma", "pago", "total", "cuenta", "asiento", "cantidad", "precio", "iva_pct", "producto"))
                        txt = (f"{d['numero']}{quien}: aquí esta cuenta debía moverse {_sm(ek) if abs(ek) > 0.5 else '$ 0'} y usted la movió {_sm(em) if abs(em) > 0.5 else '$ 0'}." if ver
                               else f"{d['numero']}{quien}: aquí esta cuenta se mueve distinto que en la clave.") + (f" ({det})" if det and ver else "")
                    origen.append(txt)
            texto = (f"Saldo de la cuenta {et}: usted tiene {_m(mio)} y debe quedar {_m(ok)} (diferencia {_m(mio - ok)})." if ver
                     else f"El saldo de la cuenta {et} no cuadra con la clave.")
            como = "Corrija estos documentos y el saldo cuadra solo (de aquí viene la diferencia):" if origen else \
                   "Revise los documentos que mueven esta cuenta (fechas, medio de pago, valores y asiento) contra el enunciado."
            out.append({"fuente": "saldo", "nivel": "mal", "doc": None, "numero": None, "fecha": None, "texto": texto, "como": como,
                        "origen": origen, "ediciones": None})
        return out

    def errores_de_libro(uid, grupo, lid, ver):
        A = ns["corr_analizar"](lid)
        cfg_lim = config(grupo, uid)["limite"]
        docs = {d["id"]: d for d in A["documentos"]}
        items = []

        def ed(did):
            if not did:
                return None
            n = usadas(did)
            return {"usadas": n, "limite": cfg_lim, "quedan": None if cfg_lim is None else max(0, cfg_lim - n)}

        # 1) lo que el sistema encuentra en el libro
        for p in A["problemas"]:
            if p.get("si_tarde") and "paso_a_paso_comparar" in ns and clave_para(grupo, lid)[0] is not None:
                continue  # ya sale una vez, frente a la clave («los saldos iniciales tienen fecha…»)
            d = docs.get(p.get("doc")) if p.get("doc") else None
            items.append({"fuente": "libro", "nivel": p["nivel"], "doc": d["id"] if d else None, "numero": d["numero"] if d else None,
                          "fecha": d["fecha"] if d else None, "texto": p["texto"], "como": como_problema(p, d["numero"] if d else None),
                          "ediciones": ed(d["id"]) if d else None})
        # 2) comparación con la clave, documento por documento
        clave, clave_nombre, hasta, aviso_ref = clave_para(grupo, lid)
        resumen = None
        negativo = None
        P = None
        if clave is not None and "paso_a_paso_comparar" in ns:
            try:
                P = ns["paso_a_paso_comparar"](clave, lid, hasta)
            except Exception:
                app.logger.exception("miserrores paso a paso")
                P = None
        corte = hasta
        if not corte or corte == "9999-12-31":
            e0 = db().execute("SELECT ejercicio_id FROM empresas WHERE id=?", (lid,)).fetchone() if A1 else None
            x0 = db().execute("SELECT hasta FROM ejercicios WHERE id=?", (e0[0],)).fetchone() if e0 and e0[0] else None
            corte = x0[0] if x0 else None
        if corte and corte != "9999-12-31":
            tarde = rows(db().execute("SELECT id, numero, fecha FROM documentos WHERE empresa_id=? AND estado='activo' AND fecha>? ORDER BY fecha, id", (lid, corte)))
            if tarde:
                nums = ", ".join(f"{d['numero']} ({d['fecha']})" for d in tarde[:12]) + ("…" if len(tarde) > 12 else "")
                items.append({"fuente": "saldo", "tarde": True, "nivel": "mal", "doc": tarde[0]["id"], "numero": tarde[0]["numero"], "fecha": None,
                              "texto": f"{len(tarde)} documento(s) con fecha posterior al {corte}, que es la fecha de corte del ejercicio: no cuentan en la revisión ni en los saldos. {nums}.",
                              "como": f"Abra cada uno › «✏️ Editar» y ponga la fecha del enunciado ({corte} o antes). Si la fecha está bien, el instructor puede correr la fecha de corte del ejercicio.",
                              "ediciones": ed(tarde[0]["id"])})
        items.extend(saldos_con_origen(lid, P, ver, isinstance(clave, dict)))
        try:
            items.extend(saldos_ejercicios(lid, ver, ver and g.u.get("role") == "instructor"))
        except Exception:
            app.logger.exception("miserrores saldos ejercicios")
        if True:
            if P:
                resumen = P["resumen"]
                for f in P["filas"]:
                    k, m = f["k"], f["m"]
                    if f["estado"] == "falta":
                        txt = f"Le falta registrar: {k['nombre_tipo']} del {k['fecha']}" + (f" a {k['tercero']} por {round(k['total'] or 0):,} pesos".replace(",", ".") if ver and k.get("tercero") else (f" por {round(k['total'] or 0):,} pesos".replace(",", ".") if ver else "")) + "."
                        items.append({"fuente": "clave", "nivel": "mal", "doc": None, "numero": k["numero"] if ver else None, "fecha": k["fecha"],
                                      "texto": txt, "como": "Regístrelo con los datos del enunciado (" + (k["nombre_tipo"] or "documento") + ").", "ediciones": None})
                    elif f["estado"] == "sobra":
                        items.append({"fuente": "clave", "nivel": "mal", "doc": m["id"], "numero": m["numero"], "fecha": m["fecha"],
                                      "texto": f"{m['numero']}: {f['nota']}", "como": "Si no iba o está repetido, anúlelo. Si cree que sí va, revise sus datos con el enunciado.",
                                      "ediciones": ed(m["id"])})
                    elif f["estado"] == "dif":
                        # 2026-12-04: UN solo error por documento, con la lista de lo que tiene distinto (antes salía una línea por cada
                        # diferencia y un documento mal emparejado llenaba la pantalla de «errores» que no se sabía dónde estaban)
                        quien = "proveedor" if (k.get("tipo") in ("FC", "CE")) else "cliente" if k.get("tipo") in ("FV", "POS", "RC") else "tercero"
                        difs = [x for x in f["dif"] if x["nivel"] != "info"]
                        if not difs:
                            continue
                        lista, comos = [], []
                        for x in difs:
                            t = x["txt"] if ver else ocultar(x, quien)
                            if t not in lista:
                                lista.append(t)
                            c = ("Abra {doc} y oprima «✍️ Elaborar el asiento»." if "No ha elaborado" in x["txt"] else COMO.get(x["campo"], "Abra {doc} y revíselo.")).format(doc=m["numero"], quien=quien)
                            if c not in comos:
                                comos.append(c)
                        dt = f"{m['nombre_tipo']} del {m['fecha']}" + (f", {' '.join((m.get('tercero') or '').split())}" if m.get("tercero") else "") + \
                             (", por " + f"{round(m['total'] or 0):,}".replace(",", ".") + " pesos" if m.get("total") else "")
                        if len(lista) == 1:
                            texto = f"{m['numero']} ({dt}): {lista[0]}"
                            origen = []
                        else:
                            texto = f"{m['numero']} ({dt}): tiene {len(lista)} cosas distintas a la clave."
                            origen = lista
                        items.append({"fuente": "clave", "nivel": "mal", "doc": m["id"], "numero": m["numero"], "fecha": m["fecha"],
                                      "campo": difs[0]["campo"], "campos": [x["campo"] for x in difs], "texto": texto,
                                      "como": " ".join(comos[:3]), "origen": origen, "ediciones": ed(m["id"])})
                if P.get("si_tarde"):
                    st = P["si_tarde"]
                    ant = st["antes"]
                    items.append({"fuente": "clave", "nivel": "mal", "doc": st.get("doc"), "numero": st.get("numero"), "fecha": st["fecha"],
                                  "texto": f"{st.get('numero') or 'Saldos iniciales'}: los saldos iniciales tienen fecha {st['fecha']}, pero hay {len(ant)} documento(s) con fecha anterior "
                                           f"({', '.join(ant[:6])}{'…' if len(ant) > 6 else ''}). Así la caja y el banco quedan en negativo esos días.",
                                  "como": f"Abra {st.get('numero') or 'el comprobante de saldos iniciales'} › «✏️ Editar» y póngale la fecha del primer día del ejercicio (antes de todos los documentos). Es UN solo cambio.",
                                  "origen": [], "ediciones": ed(st.get("doc"))})
                if P.get("negativo"):
                    n = P["negativo"]
                    negativo = {"numero": n["numero"], "fecha": n["fecha"], "razones": n["razones"] if ver else []}
        # 2026-12-04: los saldos que no cuadran son CONSECUENCIA de los documentos de arriba: no se cuentan como errores aparte
        hay_docs = any(i["fuente"] == "clave" for i in items)
        n_docs = db().execute("SELECT COUNT(*) FROM documentos WHERE empresa_id=? AND estado='activo'", (lid,)).fetchone()[0]
        if not n_docs and hay_docs:
            # libro vacío: un solo aviso en vez de una lista de «le falta» y de saldos en cero
            faltan = sum(1 for i in items if i["fuente"] == "clave")
            items = [i for i in items if i["fuente"] not in ("clave", "saldo")]
            items.insert(0, {"fuente": "clave", "nivel": "mal", "doc": None, "numero": None, "fecha": None,
                             "texto": f"Todavía no ha registrado nada en este libro (la clave tiene {faltan} documento(s)).",
                             "como": "Entre a la práctica y registre los documentos del enunciado.", "origen": [], "ediciones": None})
        for it in items:
            if it["fuente"] == "saldo" and not it.get("tarde") and hay_docs:
                it["nivel"] = "aviso"
                it["consecuencia"] = True
                it["como"] = "Se arregla solo al corregir estos documentos (están en la lista de arriba):"
        # quitar repetidos (el mismo texto del mismo documento)
        vistos, unicos = set(), []
        for it in items:
            kk = (it["doc"], it["texto"])
            if kk in vistos:
                continue
            vistos.add(kk)
            unicos.append(it)
        orden = {"mal": 0, "aviso": 1}
        fu = {"clave": 1, "libro": 2, "saldo": 3}
        unicos.sort(key=lambda i: (0 if i.get("tarde") else fu.get(i["fuente"], 3), orden.get(i["nivel"], 2), i["fecha"] or "9999", i["numero"] or ""))
        if clave_nombre and not ver and clave_nombre.startswith("Libro de"):
            clave_nombre = "un libro que cuadra con la clave del ejercicio"
        return {"items": unicos, "clave_nombre": clave_nombre, "resumen_clave": resumen, "negativo": negativo, "aviso_clave": aviso_ref if ver else None,
                "mal": sum(1 for i in unicos if i["nivel"] == "mal"), "avisos": sum(1 for i in unicos if i["nivel"] != "mal")}

    # ------------------------------------------------------------ aprendiz (o instructor con ?uid=)
    @app.get("/api/miserrores", endpoint="miserrores")
    @login_requerido
    def api_miserrores():
        u = g.u
        con = db()
        instr = u["role"] == "instructor" and not corrigiendo()
        if instr:
            uid = request.args.get("uid", type=int)
            a = con.execute("SELECT * FROM users WHERE id=? AND role='aprendiz'", (uid,)).fetchone()
            if not a:
                abort(404, "Aprendiz no encontrado")
            a = dict(a)
        else:
            a = u
        grupo = a.get("empresa_id")
        if not grupo:
            return jsonify({"sin_empresa": True})
        libros = libros_de(a["id"], grupo, not instr)
        if not libros:
            return jsonify({"sin_libro": True, "aprendiz": {"id": a["id"], "nombre": a["nombre"] or a["username"]}})
        pedido = request.args.get("libro", type=int)
        ids = [x["id"] for x in libros]
        actual = None
        if not instr:
            try:
                actual = ns["empresa_actual"]()["id"]
            except Exception:
                actual = None
        lid = pedido if pedido in ids else (actual if actual in ids else max(libros, key=lambda x: (x["ultimo"], -x["id"]))["id"])
        cfg = config(grupo, a["id"])
        ver = instr or cfg["ver_correcto"]
        emp = con.execute("SELECT nombre FROM empresas WHERE id=?", (grupo,)).fetchone()
        out = {"aprendiz": {"id": a["id"], "nombre": a["nombre"] or a["username"]}, "empresa": {"id": grupo, "nombre": emp["nombre"] if emp else ""},
               "libros": libros, "libro": lid, "libro_actual": actual, "config": cfg, "ver": ver, "instr": instr}
        out.update(errores_de_libro(a["id"], grupo, lid, ver))
        for x in libros:  # cuántos errores tiene cada libro (para los botones)
            if x["id"] == lid:
                x["mal"] = out["mal"]
                continue
            try:
                x["mal"] = errores_de_libro(a["id"], grupo, x["id"], False)["mal"]
            except Exception:
                x["mal"] = None
        if instr:
            out["compas"] = [{"id": r["id"], "nombre": r["nombre"] or r["username"]} for r in con.execute(
                "SELECT id, nombre, username FROM users WHERE empresa_id=? AND role='aprendiz' AND activo=1 ORDER BY nombre", (grupo,))]
        return jsonify(out)

    # ------------------------------------------------------------ resumen de todos (instructor)
    @app.get("/api/instructor/miserrores_resumen", endpoint="miserrores_resumen")
    @instructor_requerido
    def api_resumen():
        con = db()
        q, args = "SELECT id, nombre FROM empresas WHERE grupo_id IS NULL", []
        if A1:
            q += " AND COALESCE(ficha_id,1)=?"
            args.append(ns["ficha_actual"]())
        todas = filas_config()
        grupos = []
        tot_mal = 0
        for e in rows(con.execute(q + " ORDER BY nombre", args)):
            aps = []
            for a in con.execute("SELECT id, nombre, username FROM users WHERE empresa_id=? AND role='aprendiz' AND activo=1 ORDER BY nombre", (e["id"],)):
                libros = libros_de(a["id"], e["id"], False)
                cfg = config(e["id"], a["id"], todas)
                fila = {"id": a["id"], "nombre": a["nombre"] or a["username"], "limite": cfg["limite"], "origen": cfg["origen"], "propio": cfg["propio"],
                        "libros": []}
                for lb in libros:
                    if not lb["docs"] and lb["nombre"] != "Taller general":
                        continue
                    try:
                        r = errores_de_libro(a["id"], e["id"], lb["id"], True)
                        primero = next((i for i in r["items"] if i["nivel"] == "mal"), None)
                        fila["libros"].append({"id": lb["id"], "nombre": lb["nombre"], "docs": lb["docs"], "mal": r["mal"], "avisos": r["avisos"],
                                               "con_clave": bool(r["clave_nombre"]), "primero": primero["texto"] if primero else ""})
                        tot_mal += r["mal"]
                    except Exception:
                        app.logger.exception("resumen miserrores")
                aps.append(fila)
            grupos.append({"id": e["id"], "nombre": e["nombre"], "config": todas.get((e["id"], 0)) or {}, "aprendices": aps})
        return jsonify({"grupos": grupos, "global": todas.get((0, 0)) or {}, "total_mal": tot_mal, "defecto": LIMITE_DEFECTO, "fecha_trabajo": fecha_trabajo()})

    @app.put("/api/instructor/miserrores_config", endpoint="miserrores_config")
    @instructor_requerido
    def api_config():
        d = request.get_json(force=True) or {}
        cid, uid = int(d.get("company_id") or 0), int(d.get("user_id") or 0)
        _tabla()
        con = db()
        f = con.execute("SELECT limite, ver_correcto FROM correccion_config WHERE company_id=? AND user_id=?", (cid, uid)).fetchone()
        lim = f["limite"] if f else None
        ver = f["ver_correcto"] if f else None
        if "limite" in d:
            v = d.get("limite")
            v = "" if v is None else str(v).strip().lower()
            if v in ("", "heredar"):
                lim = None
            elif v in ("sin", "sin limite", "sin límite"):
                lim = -1
            else:
                try:
                    lim = max(0, int(v))
                except ValueError:
                    return jsonify({"error": "Escriba un número entero (0, 1, 2…), «sin» para sin límite, o déjelo vacío."}), 400
        if "ver_correcto" in d:
            v = d.get("ver_correcto")
            ver = None if v in (None, "", "heredar") else (1 if v in (1, True, "1", "si") else 0)
        con.execute("INSERT OR REPLACE INTO correccion_config(company_id, user_id, limite, ver_correcto, actualizado) VALUES(?,?,?,?,?)",
                    (cid, uid, lim, ver, ahora()))
        con.commit()
        return jsonify({"ok": True})

    @app.post("/api/miserrores/abrir", endpoint="miserrores_abrir")
    @login_requerido
    def api_abrir():
        """Deja al aprendiz en el libro del error (taller general o práctica) y dice a dónde ir."""
        d = request.get_json(force=True) or {}
        lid, did = int(d.get("libro") or 0), int(d.get("doc") or 0)
        e = db().execute("SELECT * FROM empresas WHERE id=?", (lid,)).fetchone()
        if not e or e["dueno_id"] != g.u["id"] or e["grupo_id"] != g.u.get("empresa_id"):
            return jsonify({"error": "Ese libro no es suyo."}), 400
        e = dict(e)
        if A1:
            if e.get("ejercicio_id"):
                if ns["practica_oculta"](lid) and not corrigiendo():
                    return jsonify({"error": "Esa práctica está cerrada."}), 400
                session["practica"] = e["ejercicio_id"]
            else:
                session.pop("practica", None)
        ir = "#/"
        if did and db().execute("SELECT 1 FROM documentos WHERE id=? AND empresa_id=?", (did, lid)).fetchone():
            ir = f"#/doc/{did}"
        return jsonify({"ok": True, "ir": ir})

    @app.post("/api/instructor/miserrores_reiniciar", endpoint="miserrores_reiniciar")
    @instructor_requerido
    def api_reiniciar():
        """Devuelve las ediciones de un documento (o de todos los de un aprendiz en un libro) a cero."""
        d = request.get_json(force=True) or {}
        con = db()
        try:
            if d.get("documento_id"):
                con.execute("DELETE FROM ediciones_aprendiz WHERE documento_id=?", (int(d["documento_id"]),))
            elif d.get("user_id"):
                con.execute("DELETE FROM ediciones_aprendiz WHERE documento_id IN (SELECT id FROM documentos WHERE usuario_id=?)", (int(d["user_id"]),))
            con.commit()
        except Exception:
            pass
        return jsonify({"ok": True})

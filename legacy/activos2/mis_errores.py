"""Mis errores (Activos I y II, 2026-11-28). Código idéntico en los dos talleres.

Aprendiz: GET /api/miserrores → sus errores con «cómo corregirlo», por libro (taller general o práctica):
  · lo que el sistema encuentra en el libro (asiento que no cuadra, pendiente, caja en negativo, repetidos…), con corr_analizar;
  · si el instructor tiene clave, la comparación documento por documento (paso_a_paso_comparar), con lo que falta,
    lo que sobra y lo que cambia en cada documento.
Instructor: lo mismo por aprendiz (?uid=), un resumen de todos (/api/instructor/miserrores_resumen) y el límite de
ediciones por documento (antes fijo en 2) por todos / grupo / aprendiz, y si el aprendiz ve los valores de la clave.

Se engancha al final de la app (después de correccion, paso_a_paso y edicion_aprendiz):
    import mis_errores; mis_errores.instalar(globals())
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
        return {"limite": lim, "ver_correcto": bool(ver), "origen": origen,
                "propio": todas.get((grupo or 0, uid)) or {}, "grupo": todas.get((grupo or 0, 0)) or {}, "global": todas.get((0, 0)) or {}}

    def limite_de(uid):
        """Ediciones por documento que tiene este aprendiz (None = sin límite). Lo usa edicion_aprendiz."""
        u = db().execute("SELECT empresa_id FROM users WHERE id=?", (uid,)).fetchone()
        return config(u["empresa_id"] if u else 0, uid)["limite"]

    ns["limite_ediciones_de"] = limite_de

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
            return None, None, None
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
        valor = guardada or (str(propia["clave_id"]) if propia else "none")
        if not valor or valor == "none":
            return None, None, None
        if str(valor).startswith("x"):
            c = next((c for c in (_get("claves_paso", []) or []) if c.get("id") == valor), None)
            return (c, f"Excel: {c['nombre']}", "9999-12-31") if c else (None, None, None)
        try:
            cid = int(valor)
        except ValueError:
            return None, None, None
        if cid == lid or not db().execute("SELECT 1 FROM empresas WHERE id=?", (cid,)).fetchone():
            return None, None, None
        ej = next((x for x in todos if x.get("clave_id") == cid), None)
        return cid, (f"Clave del ejercicio «{ej['titulo']}»" if ej else "Clave del instructor"), ((ej or {}).get("hasta") or "9999-12-31")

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
            d = docs.get(p.get("doc")) if p.get("doc") else None
            items.append({"fuente": "libro", "nivel": p["nivel"], "doc": d["id"] if d else None, "numero": d["numero"] if d else None,
                          "fecha": d["fecha"] if d else None, "texto": p["texto"], "como": como_problema(p, d["numero"] if d else None),
                          "ediciones": ed(d["id"]) if d else None})
        # 2) comparación con la clave, documento por documento
        clave, clave_nombre, hasta = clave_para(grupo, lid)
        resumen = None
        negativo = None
        if clave is not None and "paso_a_paso_comparar" in ns:
            try:
                P = ns["paso_a_paso_comparar"](clave, lid, hasta)
            except Exception:
                app.logger.exception("miserrores paso a paso")
                P = None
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
                        quien = "proveedor" if (k.get("tipo") in ("FC", "CE")) else "cliente" if k.get("tipo") in ("FV", "POS", "RC") else "tercero"
                        for x in f["dif"]:
                            if x["nivel"] == "info":
                                continue
                            texto = x["txt"] if ver else ocultar(x, quien)
                            items.append({"fuente": "clave", "nivel": "mal", "doc": m["id"], "numero": m["numero"], "fecha": m["fecha"],
                                          "campo": x["campo"], "texto": f"{m['numero']}: {texto}",
                                          "como": ("Abra {doc} y oprima «✍️ Elaborar el asiento»." if "No ha elaborado" in x["txt"] else COMO.get(x["campo"], "Abra {doc} y revíselo.")).format(doc=m["numero"], quien=quien),
                                          "ediciones": ed(m["id"])})
                if P.get("negativo"):
                    n = P["negativo"]
                    negativo = {"numero": n["numero"], "fecha": n["fecha"], "razones": n["razones"] if ver else []}
        # quitar repetidos (el mismo texto del mismo documento)
        vistos, unicos = set(), []
        for it in items:
            kk = (it["doc"], it["texto"])
            if kk in vistos:
                continue
            vistos.add(kk)
            unicos.append(it)
        orden = {"mal": 0, "aviso": 1}
        unicos.sort(key=lambda i: (orden.get(i["nivel"], 2), i["fecha"] or "9999", i["numero"] or ""))
        return {"items": unicos, "clave_nombre": clave_nombre, "resumen_clave": resumen, "negativo": negativo,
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
        return jsonify({"grupos": grupos, "global": todas.get((0, 0)) or {}, "total_mal": tot_mal, "defecto": LIMITE_DEFECTO})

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

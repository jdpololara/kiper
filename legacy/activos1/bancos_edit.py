"""Editar, cambiar saldos y eliminar cuentas bancarias (2026-11-27).

Mismo archivo en Activos I y Activos II. Se instala al final de la app con
`import bancos_edit; bancos_edit.instalar(globals())`.

- GET    /api/bancos_edit/<bid>             datos de la cuenta, saldo inicial, saldo actual y documentos que la mueven
- PUT    /api/bancos_edit/<bid>             nombre, número, tipo, cuenta PUC, saldo inicial y fecha (rehace su asiento)
- DELETE /api/bancos_edit/<bid>?anular=1    borra la cuenta; si tiene movimientos los anula primero (solo el instructor)
"""
import json

from flask import abort, g, jsonify, request

REF = "SALDO INICIAL"


def instalar(ns):
    app, db = ns["app"], ns["db"]
    login_requerido = ns["login_requerido"]

    def F(nombre):  # siempre la versión actual (otros módulos envuelven estas funciones)
        return ns[nombre]

    def es_instr():
        return g.u["role"] == "instructor" or F("corrigiendo")()

    def banco_de(eid, bid):
        b = db().execute("SELECT * FROM bancos WHERE id=? AND empresa_id=?", (bid, eid)).fetchone()
        if not b:
            abort(404, "Cuenta bancaria no encontrada")
        return dict(b)

    def hay_tabla(t):
        return bool(db().execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?", (t,)).fetchone())

    def contar(t, bid):
        return db().execute(f"SELECT COUNT(*) FROM {t} WHERE banco_id=?", (bid,)).fetchone()[0] if hay_tabla(t) else 0

    def tiene_origen():
        return "origen_id" in {r[1] for r in db().execute("PRAGMA table_info(bancos)")}

    def saldo_ini(bid):
        r = db().execute("SELECT COALESCE(SUM(a.debito)-SUM(a.credito),0) FROM asientos a JOIN documentos d ON d.id=a.documento_id "
                         "WHERE a.banco_id=? AND d.estado='activo' AND d.referencia=?", (bid, REF)).fetchone()
        return r[0] or 0

    def saldo_total(bid):
        r = db().execute("SELECT COALESCE(SUM(a.debito)-SUM(a.credito),0) FROM asientos a JOIN documentos d ON d.id=a.documento_id "
                         "WHERE a.banco_id=? AND d.estado='activo'", (bid,)).fetchone()
        return r[0] or 0

    def docs_que_mueven(eid, bid):
        """Documentos activos (sin contar el saldo inicial) que mueven la cuenta, más los que se aplican a ellos."""
        con = db()
        ids = [r[0] for r in con.execute(
            "SELECT DISTINCT d.id FROM asientos a JOIN documentos d ON d.id=a.documento_id WHERE a.banco_id=? AND d.empresa_id=? "
            "AND d.estado='activo' AND COALESCE(d.referencia,'')!=?", (bid, eid, REF))]
        vistos, pila = set(ids), list(ids)
        hay_af = hay_tabla("activos") and hay_tabla("depreciaciones") and hay_tabla("novedades")
        while pila:
            x = pila.pop()
            hijos = [r[0] for r in con.execute("SELECT id FROM documentos WHERE aplica_a=? AND estado='activo'", (x,)).fetchall()]
            if hay_af:  # Activos II: depreciaciones y novedades del activo fijo que se compró con ese documento
                hijos += [r[0] for r in con.execute(
                    "SELECT dp.documento_id FROM depreciaciones dp JOIN activos a ON a.id=dp.activo_id JOIN documentos z ON z.id=dp.documento_id "
                    "WHERE a.documento_id=? AND z.estado='activo' UNION SELECT n.documento_id FROM novedades n JOIN activos a ON a.id=n.activo_id "
                    "JOIN documentos z ON z.id=n.documento_id WHERE a.documento_id=? AND z.estado='activo' AND n.tipo!='alta' AND n.documento_id!=?", (x, x, x))]
            for h in hijos:
                if h and h not in vistos:
                    vistos.add(h)
                    pila.append(h)
        directos = set(ids)
        out = []
        for d in con.execute("SELECT id, tipo, numero, fecha, total, aplica_a FROM documentos WHERE id IN (%s) ORDER BY id DESC"
                             % ",".join("?" * len(vistos)), list(vistos)).fetchall() if vistos else []:
            x = dict(d)
            x["directo"] = x["id"] in directos
            mov = con.execute("SELECT COALESCE(SUM(debito)-SUM(credito),0) FROM asientos WHERE documento_id=? AND banco_id=?", (x["id"], bid)).fetchone()[0]
            x["valor_banco"] = mov or 0
            otros = [r[0] for r in con.execute("SELECT DISTINCT b.nombre FROM asientos a JOIN bancos b ON b.id=a.banco_id "
                                                "WHERE a.documento_id=? AND a.banco_id!=?", (x["id"], bid))]
            x["otros_bancos"] = otros
            out.append(x)
        return out

    def copias_en_libros(e, b):
        """Si e es la plantilla del grupo: la misma cuenta en los libros de los aprendices."""
        if e.get("grupo_id"):
            return []
        con = db()
        if tiene_origen():
            q = ("SELECT b.*, x.dueno_id FROM bancos b JOIN empresas x ON x.id=b.empresa_id WHERE x.grupo_id=? AND b.origen_id=?", (e["id"], b["id"]))
        else:
            q = ("SELECT b.*, x.dueno_id FROM bancos b JOIN empresas x ON x.id=b.empresa_id WHERE x.grupo_id=? AND b.nombre=? AND COALESCE(b.numero,'')=?",
                 (e["id"], b["nombre"], b["numero"] or ""))
        return [dict(r) for r in con.execute(*q)]

    def quitar_saldo_inicial(eid, bid):
        """Saca la cuenta de los comprobantes de saldo inicial y ajusta el aporte de los socios (310505)."""
        con = db()
        for (did,) in con.execute("SELECT DISTINCT d.id FROM documentos d JOIN asientos a ON a.documento_id=d.id WHERE d.empresa_id=? AND a.banco_id=? "
                                  "AND d.referencia=?", (eid, bid, REF)).fetchall():
            neto = con.execute("SELECT COALESCE(SUM(debito)-SUM(credito),0) FROM asientos WHERE documento_id=? AND banco_id=?", (did, bid)).fetchone()[0] or 0
            con.execute("DELETE FROM asientos WHERE documento_id=? AND banco_id=?", (did, bid))
            if neto:
                cap = con.execute("SELECT * FROM asientos WHERE documento_id=? AND cuenta='310505' AND banco_id IS NULL ORDER BY id LIMIT 1", (did,)).fetchone()
                if cap:
                    v = (cap["credito"] or 0) - (cap["debito"] or 0) - neto
                    con.execute("UPDATE asientos SET credito=?, debito=? WHERE id=?", (max(v, 0), max(-v, 0), cap["id"]))
            con.execute("DELETE FROM asientos WHERE documento_id=? AND COALESCE(debito,0)=0 AND COALESCE(credito,0)=0", (did,))
            tot = con.execute("SELECT COALESCE(SUM(debito),0) FROM asientos WHERE documento_id=?", (did,)).fetchone()[0] or 0
            if not tot:
                con.execute("DELETE FROM asientos WHERE documento_id=?", (did,))
                con.execute("DELETE FROM documentos WHERE id=?", (did,))
            else:
                con.execute("UPDATE documentos SET total=? WHERE id=?", (tot, did))

    def poner_saldo_inicial(eid, b, valor, fecha):
        """Deja el saldo inicial de la cuenta en `valor` a `fecha`, contra 310505 (aporte de los socios)."""
        con = db()
        quitar_saldo_inicial(eid, b["id"])
        if valor:
            concepto = f"Saldo inicial {b['nombre']} {b['numero'] or ''}".strip()
            lb = dict(cuenta=b["cuenta"], banco_id=b["id"], concepto=concepto, debito=max(valor, 0), credito=max(-valor, 0))
            lc = dict(cuenta="310505", concepto="Aporte de los socios", debito=max(-valor, 0), credito=max(valor, 0))
            doc = con.execute("SELECT * FROM documentos WHERE empresa_id=? AND referencia=? AND estado='activo' AND fecha=? ORDER BY id LIMIT 1",
                              (eid, REF, fecha)).fetchone()
            if doc:  # se agrega al comprobante de apertura que ya existe en esa fecha
                did = doc["id"]
                con.execute("INSERT INTO asientos(documento_id,empresa_id,fecha,cuenta,banco_id,concepto,debito,credito) VALUES(?,?,?,?,?,?,?,?)",
                            (did, eid, fecha, lb["cuenta"], b["id"], concepto, lb["debito"], lb["credito"]))
                cap = con.execute("SELECT * FROM asientos WHERE documento_id=? AND cuenta='310505' AND banco_id IS NULL ORDER BY id LIMIT 1", (did,)).fetchone()
                if cap:
                    v = (cap["credito"] or 0) - (cap["debito"] or 0) + valor
                    con.execute("UPDATE asientos SET credito=?, debito=? WHERE id=?", (max(v, 0), max(-v, 0), cap["id"]))
                else:
                    con.execute("INSERT INTO asientos(documento_id,empresa_id,fecha,cuenta,concepto,debito,credito) VALUES(?,?,?,?,?,?,?)",
                                (did, eid, fecha, "310505", lc["concepto"], lc["debito"], lc["credito"]))
                con.execute("DELETE FROM asientos WHERE documento_id=? AND COALESCE(debito,0)=0 AND COALESCE(credito,0)=0", (did,))
                tot = con.execute("SELECT COALESCE(SUM(debito),0) FROM asientos WHERE documento_id=?", (did,)).fetchone()[0] or 0
                con.execute("UPDATE documentos SET total=? WHERE id=?", (tot, did))
            else:
                F("crear_documento")(eid, "CC", fecha, [lb, lc], g.u["id"], {"total": abs(valor)}, f"Saldo inicial {b['nombre']}", REF)
        con.execute("UPDATE bancos SET saldo_inicial=?, fecha_inicial=? WHERE id=?", (valor, fecha, b["id"]))

    def borrar_cuenta(bid):
        con = db()
        for t in ("extractos", "conciliaciones"):
            if hay_tabla(t):
                con.execute(f"DELETE FROM {t} WHERE banco_id=?", (bid,))
        con.execute("DELETE FROM bancos WHERE id=?", (bid,))

    # ------------------------------------------------------------------ rutas
    @app.get("/api/bancos_edit/<int:bid>")
    @login_requerido
    def api_bancos_edit_ver(bid):
        e = F("empresa_actual")()
        b = banco_de(e["id"], bid)
        con = db()
        docs = docs_que_mueven(e["id"], bid)
        si = con.execute("SELECT MIN(d.fecha) FROM asientos a JOIN documentos d ON d.id=a.documento_id WHERE a.banco_id=? AND d.estado='activo' AND d.referencia=?",
                         (bid, REF)).fetchone()[0]
        n_ext, n_conc = contar("extractos", bid), contar("conciliaciones", bid)
        ctas = [dict(r) for r in con.execute("SELECT codigo, nombre FROM cuentas WHERE empresa_id=? AND (codigo LIKE '1110%' OR codigo LIKE '1120%' OR codigo=?) ORDER BY codigo",
                                             (e["id"], b["cuenta"]))]
        copias = copias_en_libros(e, b)
        return jsonify({
            "banco": b, "saldo_inicial": saldo_ini(bid), "fecha_inicial": si or b.get("fecha_inicial") or e.get("fecha_inicio") or F("hoy")(),
            "saldo_actual": saldo_total(bid), "documentos": docs, "extractos": n_ext, "conciliaciones": n_conc, "cuentas": ctas,
            "es_plantilla": not e.get("grupo_id"), "copias": len(copias), "instructor": es_instr(),
        })

    @app.put("/api/bancos_edit/<int:bid>")
    @login_requerido
    def api_bancos_edit_guardar(bid):
        e = F("empresa_actual")()
        F("exige")("contab")
        b = banco_de(e["id"], bid)
        d = request.get_json(force=True)
        con = db()
        nombre = (d.get("nombre") or "").strip()
        if not nombre:
            return F("err")("Escriba el nombre del banco")
        numero = (d.get("numero") or "").strip()
        tipo = d.get("tipo") or b.get("tipo") or "Cuenta corriente"
        cuenta = (d.get("cuenta") or b["cuenta"]).strip()
        if not con.execute("SELECT 1 FROM cuentas WHERE empresa_id=? AND codigo=?", (e["id"], cuenta)).fetchone():
            return F("err")(f"La cuenta {cuenta} no está en el plan de cuentas")
        if not cuenta.startswith("11"):
            return F("err")("La cuenta PUC de un banco debe ser del grupo 11 (disponible)")
        cambia_saldo = "saldo_inicial" in d and d.get("saldo_inicial") not in (None, "")
        valor = F("pesos")(d.get("saldo_inicial")) if cambia_saldo else None
        fecha = F("fecha_ok")(d.get("fecha_inicial") or b.get("fecha_inicial") or F("hoy")())
        copias = copias_en_libros(e, b) if d.get("a_libros") else []

        def aplicar(eid, bb):
            con.execute("UPDATE bancos SET nombre=?, numero=?, tipo=?, cuenta=? WHERE id=?", (nombre, numero, tipo, cuenta, bb["id"]))
            if cuenta != bb["cuenta"]:
                if not con.execute("SELECT 1 FROM cuentas WHERE empresa_id=? AND codigo=?", (eid, cuenta)).fetchone():
                    c0 = con.execute("SELECT nombre, naturaleza FROM cuentas WHERE empresa_id=? AND codigo=?", (e["id"], cuenta)).fetchone()
                    con.execute("INSERT INTO cuentas(empresa_id,codigo,nombre,naturaleza) VALUES(?,?,?,?)", (eid, cuenta, c0["nombre"], c0["naturaleza"]))
                # todo lo registrado en esa cuenta bancaria pasa a la cuenta PUC nueva
                con.execute("UPDATE asientos SET cuenta=? WHERE banco_id=? AND cuenta=?", (cuenta, bb["id"], bb["cuenta"]))
            nb = dict(bb, nombre=nombre, numero=numero, tipo=tipo, cuenta=cuenta)
            if cambia_saldo and (round(valor) != round(saldo_ini(bb["id"])) or fecha != (bb.get("fecha_inicial") or fecha)):
                poner_saldo_inicial(eid, nb, valor, fecha)
            con.execute("UPDATE asientos SET concepto=? WHERE banco_id=? AND documento_id IN (SELECT id FROM documentos WHERE referencia=?)",
                        (f"Saldo inicial {nombre} {numero}".strip(), bb["id"], REF))

        aplicar(e["id"], b)
        for c in copias:
            aplicar(c["empresa_id"], c)
        if not e.get("grupo_id") and not d.get("a_libros"):
            # sin propagar el saldo, igual reciben el nombre, número y tipo (como antes)
            for c in copias_en_libros(e, dict(b)):
                con.execute("UPDATE bancos SET nombre=?, numero=?, tipo=? WHERE id=?", (nombre, numero, tipo, c["id"]))
        con.commit()
        return jsonify({"ok": True, "saldo_inicial": saldo_ini(bid), "saldo_actual": saldo_total(bid), "libros": len(copias)})

    @app.delete("/api/bancos_edit/<int:bid>")
    @login_requerido
    def api_bancos_edit_borrar(bid):
        e = F("empresa_actual")()
        F("exige")("contab")
        b = banco_de(e["id"], bid)
        con = db()
        docs = docs_que_mueven(e["id"], bid)
        anulados = []
        if docs:
            if request.args.get("anular") != "1":
                return F("err")(f"La cuenta tiene {len(docs)} documento(s). Confirme que quiere anularlos.")
            if not es_instr():
                return F("err")("La cuenta tiene documentos registrados. Solo el instructor puede borrarla anulando esos documentos.")
            anular = app.view_functions["api_anular"]
            for x in docs:  # del más reciente al más antiguo: primero los que se aplican a otros
                if con.execute("SELECT estado FROM documentos WHERE id=?", (x["id"],)).fetchone()[0] != "activo":
                    continue
                try:
                    r = anular(x["id"])
                except Exception as ex:  # noqa: BLE001
                    r = getattr(ex, "description", None) or str(ex)
                    r = (jsonify({"error": r}), 400)
                code = r[1] if isinstance(r, tuple) else getattr(r, "status_code", 200)
                if code >= 400:
                    body = r[0] if isinstance(r, tuple) else r
                    try:
                        msg = body.get_json().get("error")
                    except Exception:  # noqa: BLE001
                        msg = "no se pudo anular"
                    return F("err")(f"Se anularon {len(anulados)} documento(s), pero {x['numero']} no se pudo anular: {msg}. "
                                    "La cuenta no se borró; corrija eso y vuelva a intentar.")
                anulados.append(x["numero"])
        quitar_saldo_inicial(e["id"], bid)
        borrar_cuenta(bid)
        quedan = []
        for c in copias_en_libros(e, b):  # plantilla: también sale de los libros de aprendices que no la han usado
            if docs_que_mueven(c["empresa_id"], c["id"]):
                quedan.append(c["dueno_id"])
                continue
            quitar_saldo_inicial(c["empresa_id"], c["id"])
            borrar_cuenta(c["id"])
        con.commit()
        return jsonify({"ok": True, "anulados": anulados, "libros_con_movimientos": len(quedan)})

    ns["VERSION_BANCOS_EDIT"] = "1"

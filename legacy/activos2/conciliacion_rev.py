"""Revisión y corrección de conciliaciones bancarias y arqueos por el instructor (solo Activos I, v1.62).

Conciliaciones
- GET  /api/instructor/conc_rev            todas las conciliaciones de los aprendices de la ficha (taller y prácticas),
                                           con el estado de los 5 pasos y cuántas cosas tiene mal cada paso.
- GET  /api/instructor/conc_rev/detalle    ?libro=&banco_id=&periodo=  errores paso por paso, comparados con la
                                           respuesta correcta y explicados en palabras sencillas.
- POST /api/instructor/conc_rev/accion     {libro, banco_id, periodo, accion, paso?, obs?}
      reabrir | cerrar | aprobar | desaprobar | respuesta | quitar_nb | observacion | quitar_obs | reiniciar
- POST /api/instructor/conc_rev/abrir      {libro}  deja la sesión del instructor viendo ese libro (taller o práctica)
- La observación del instructor (y la devolución) le aparece al aprendiz arriba de su conciliación.

Arqueos
- GET  /api/instructor/arqueo_explica/<id>  por qué el acta tiene diferencia: cómo se calcula lo que debía haber,
                                           conteo del cajero contra el del supervisor y contra la caja, trampas
                                           puestas en ese turno y pistas (dígitos invertidos, billete, venta…).

Se instala al final de activos_app.py con:  import conciliacion_rev; conciliacion_rev.instalar(globals())
No crea tablas ni cambia columnas: guarda en el JSON de conciliaciones.datos.
"""
import json
import re
from datetime import date

from flask import abort, g, jsonify, request, session

EXPLICA_CLASE = {
    "transito": "Consignación en tránsito: la empresa ya la registró (entra en el libro) pero el banco todavía no la muestra. Se SUMA al saldo del extracto.",
    "pendiente": "Cheque o pago pendiente de cobro: la empresa ya lo registró como salida pero el banco todavía no lo ha pagado. Se RESTA del saldo del extracto.",
    "nd": "Nota débito: el banco cobró algo (comisión, cuota de manejo, GMF 4x1000, chequera…) que la empresa no ha registrado. Se RESTA del saldo de libros y se registra con un asiento (crédito al banco).",
    "nc": "Nota crédito: el banco abonó algo (intereses, una transferencia o consignación directa de un cliente) que la empresa no ha registrado. Se SUMA al saldo de libros y se registra con un asiento (débito al banco).",
    "error": "Error del banco: el banco se equivocó (por ejemplo cobró un cheque que no es de la empresa). No se registra en libros: se le pide al banco que lo corrija.",
}
NOMBRE_CLASE = {"transito": "Consignación en tránsito", "pendiente": "Cheque o pago pendiente de cobro", "nd": "Nota débito no registrada",
                "nc": "Nota crédito no registrada", "error": "Error del banco", "": "(sin clasificar)"}
EXPLICA_CAMPO = {
    "saldo_extracto": ("Saldo según extracto", "Saldo final del extracto: saldo anterior + créditos − débitos del banco."),
    "transito": ("(+) Consignaciones en tránsito", "Suma de las consignaciones que están en el libro y no en el extracto."),
    "pendientes": ("(−) Cheques y pagos pendientes", "Suma de los cheques o pagos que están en el libro y el banco no ha pagado."),
    "errores": ("(±) Errores del banco", "Suma de los errores del banco. Si el banco cobró de más se escribe positivo (se devuelve al saldo); si abonó de más, negativo."),
    "ajustado_extracto": ("= Saldo ajustado (extracto)", "Saldo extracto + tránsito − pendientes ± errores."),
    "saldo_libros": ("Saldo según libros", "Saldo del libro de bancos al final del mes, ANTES de registrar los ajustes."),
    "notas_credito": ("(+) Notas crédito no registradas", "Suma de los abonos del banco que la empresa no había registrado."),
    "notas_debito": ("(−) Notas débito no registradas", "Suma de los cobros del banco que la empresa no había registrado."),
    "ajustado_libros": ("= Saldo ajustado (libros)", "Saldo libros + notas crédito − notas débito. Debe dar igual al ajustado del extracto."),
}
NOMBRE_PASO = {"punteo": "1. Punteo", "clasificar": "2. Partidas conciliatorias", "estado": "3. Estado de conciliación",
               "asiento": "4. Asiento de ajuste", "verificar": "5. Verificación"}


def instalar(ns):
    app, db, rows = ns["app"], ns["db"], ns["rows"]
    login_requerido, instructor_requerido = ns["login_requerido"], ns["instructor_requerido"]
    ahora, num = ns["ahora"], ns["num"]
    PASOS = ns["PASOS_CONC"]
    CAMPOS = ns["CAMPOS_ESTADO"]

    def err(msg, code=400):
        return jsonify({"error": msg}), code

    def J(s, d):
        try:
            return json.loads(s) if s else d
        except Exception:
            return d

    def nombre_u(uid):
        r = db().execute("SELECT nombre, username FROM users WHERE id=?", (uid,)).fetchone() if uid else None
        return (r["nombre"] or r["username"]) if r else "?"

    def libro(lid):
        e = db().execute("SELECT * FROM empresas WHERE id=?", (lid,)).fetchone()
        if not e:
            abort(404, "Libro no encontrado")
        return dict(e)

    def banco_libro(lid, bid):
        b = db().execute("SELECT * FROM bancos WHERE id=? AND empresa_id=?", (bid, lid)).fetchone()
        if not b:
            abort(404, "Esa cuenta bancaria no está en ese libro")
        return dict(b)

    def nombre_libro(e):
        if e.get("ejercicio_id"):
            x = db().execute("SELECT titulo FROM ejercicios WHERE id=?", (e["ejercicio_id"],)).fetchone()
            return "Práctica «" + (x["titulo"] if x else "?") + "»"
        return "Taller general"

    def pares(libro_f, ext):
        """Mismo punteo que la solución, pero recordando qué línea va con cuál."""
        usados, par = set(), {}
        for l in sorted(libro_f, key=lambda r: r["fecha"]):
            cands = [e for e in ext if e["id"] not in usados and not e["error"] and
                     ((l["deb"] and round(e["cred"]) == round(l["deb"])) or (l["cred"] and round(e["deb"]) == round(l["cred"])))]
            if cands:
                e = min(cands, key=lambda e: abs(date.fromisoformat((e["fecha"] or l["fecha"])[:10]).toordinal() - date.fromisoformat(l["fecha"]).toordinal()))
                usados.add(e["id"])
                par[l["id"]] = e["id"]
        return par

    def cargar(lid, bid, periodo):
        """Todo lo de una conciliación de un libro: datos guardados, trabajo del dueño y la solución."""
        e = libro(lid)
        b = banco_libro(lid, bid)
        periodo = ns["periodo_ok"](periodo)
        x, datos, fila, libro_f, ext, libro_ini = ns["base_conciliacion"](bid, periodo)
        if not x:
            abort(400, "No hay extracto de ese mes para esa cuenta")
        sol = ns["solucion"](libro_f, ext, libro_ini, x["saldo_inicial"])
        uid = e.get("dueno_id")
        mio = ((datos.get("u") or {}).get(str(uid)) or {}) if uid else {}
        return e, b, periodo, x, datos, fila, libro_f, ext, libro_ini, sol, uid, mio

    def malos_por_paso(mio, sol, b, libro_f):
        ids = {r["id"] for r in libro_f}
        out = {}
        for k in PASOS:
            try:
                ok, det = ns["revisar_paso"](k, mio, sol, b, ids)
            except Exception:
                ok, det = False, {}
            n = det.get("malos")
            if n is None and k == "estado":
                n = sum(1 for v in (det.get("campos") or {}).values() if not v)
            if n is None and k == "asiento":
                n = len(det.get("msgs") or [])
            if n is None:
                n = 0 if ok else 1
            out[k] = {"ok_ahora": bool(ok), "malos": int(n)}
        return out

    def guardar(lid, bid, periodo, datos, estado=None):
        ns["_guardar_datos"](lid, bid, periodo, datos, estado)

    # ------------------------------------------------------------ lista de toda la ficha
    @app.get("/api/instructor/conc_rev")
    @instructor_requerido
    def conc_rev_lista():
        con = db()
        fid = request.args.get("ficha", type=int) or ns["ficha_actual"]()
        grupos = rows(con.execute("SELECT id, nombre FROM empresas WHERE grupo_id IS NULL AND ficha_id=? ORDER BY nombre", (fid,)))
        out = []
        for gp in grupos:
            libros = rows(con.execute(
                "SELECT e.id, e.dueno_id, e.ejercicio_id, u.nombre, u.username, x.titulo FROM empresas e JOIN users u ON u.id=e.dueno_id "
                "LEFT JOIN ejercicios x ON x.id=e.ejercicio_id WHERE e.grupo_id=? AND u.role='aprendiz' ORDER BY u.nombre", (gp["id"],)))
            for L in libros:
                for b in rows(con.execute("SELECT * FROM bancos WHERE empresa_id=?", (L["id"],))):
                    pb = ns["banco_ext"](b["id"])
                    for xt in rows(con.execute("SELECT periodo FROM extractos WHERE banco_id=? AND publicado=1 ORDER BY periodo", (pb,))):
                        try:
                            e, bb, per, x, datos, fila, libro_f, ext, libro_ini, sol, uid, mio = cargar(L["id"], b["id"], xt["periodo"])
                            mal = malos_por_paso(mio, sol, bb, libro_f)
                        except Exception:  # noqa: BLE001
                            continue
                        pasos = mio.get("pasos") or {}
                        obs = datos.get("obs_instr") or {}
                        out.append({
                            "grupo": gp["nombre"], "grupo_id": gp["id"], "libro_id": L["id"], "libro": ("Práctica «" + (L["titulo"] or "?") + "»") if L["ejercicio_id"] else "Taller general",
                            "ejercicio_id": L["ejercicio_id"], "aprendiz": L["nombre"] or L["username"], "usuario_id": L["dueno_id"],
                            "banco_id": b["id"], "banco": b["nombre"], "periodo": xt["periodo"],
                            "estado": fila["estado"] if fila else "sin_empezar" if not mio else "abierta",
                            "empezo": bool(mio), "nb_numero": datos.get("nb_numero"), "obs": obs.get("texto"),
                            "pasos": {k: {"ok": bool((pasos.get(k) or {}).get("ok")), "intentos": int((pasos.get(k) or {}).get("intentos") or 0),
                                          "por_instr": bool((pasos.get(k) or {}).get("por_instr")), "malos": mal[k]["malos"]} for k in PASOS},
                            "hechos": sum(1 for k in PASOS if (pasos.get(k) or {}).get("ok")),
                        })
        fichas = rows(con.execute("SELECT id, nombre FROM fichas ORDER BY id"))
        return jsonify({"filas": out, "ficha": fid, "fichas": fichas, "pasos": [[k, NOMBRE_PASO[k]] for k in PASOS]})

    # ------------------------------------------------------------ errores paso por paso
    @app.get("/api/instructor/conc_rev/detalle")
    @instructor_requerido
    def conc_rev_detalle():
        lid = request.args.get("libro", type=int)
        bid = request.args.get("banco_id", type=int)
        e, b, per, x, datos, fila, libro_f, ext, libro_ini, sol, uid, mio = cargar(lid, bid, request.args.get("periodo"))
        par = pares(libro_f, ext)
        inv = {v: k for k, v in par.items()}
        L = {r["id"]: r for r in libro_f}
        E = {r["id"]: r for r in ext}
        ml = set(mio.get("ok_libro") or []) & set(L)
        me = set(mio.get("ok_ext") or [])
        pasos = mio.get("pasos") or {}

        def txt_l(r):
            return f"{r['fecha'][5:]} · {r['doc']} · {r['det']}"

        def txt_e(r):
            return f"{(r['fecha'] or '')[5:]} · {r['desc']}"

        # 1. punteo
        punteo = []
        for r in libro_f:
            debe, marco = r["id"] in sol["ok_libro"], r["id"] in ml
            if debe == marco:
                continue
            if debe:
                o = E.get(par.get(r["id"]))
                exp = "Debía marcarse: aparece en el extracto como «" + (txt_e(o) if o else "?") + "» por el mismo valor."
            else:
                exp = ("Lo marcó, pero en el extracto no hay un movimiento por ese valor en sentido contrario (o ya se usó con otra línea). "
                       "Queda sin marcar: es " + ("una consignación en tránsito" if r["deb"] else "un cheque o pago pendiente de cobro") +
                       ". Si el banco sí lo muestra pero por otro valor, el documento quedó mal registrado: corríjalo.")
            punteo.append({"lado": "Libro", "fecha": r["fecha"], "detalle": f"{r['doc']} · {r['det']}", "valor": r["deb"] or r["cred"],
                           "sentido": "entra" if r["deb"] else "sale", "marcó": marco, "debía": debe, "explica": exp})
        for r in ext:
            debe, marco = r["id"] in sol["ok_ext"], r["id"] in me
            if debe == marco:
                continue
            if debe:
                o = L.get(inv.get(r["id"]))
                exp = "Debía marcarse: está en el libro como «" + (txt_l(o) if o else "?") + "» por el mismo valor."
            elif r["error"]:
                exp = "Lo marcó, pero es un ERROR del banco: no tiene pareja en el libro. Queda sin marcar y se clasifica como error del banco."
            else:
                exp = ("Lo marcó, pero no está en el libro de la empresa. Queda sin marcar: es una " +
                       ("nota débito (el banco cobró y la empresa no lo registró)." if r["deb"] else "nota crédito (el banco abonó y la empresa no lo registró)."))
            punteo.append({"lado": "Extracto", "fecha": r["fecha"], "detalle": r["desc"], "valor": r["deb"] or r["cred"],
                           "sentido": "débito" if r["deb"] else "crédito", "marcó": marco, "debía": debe, "explica": exp})

        # 2. clasificar
        cl = mio.get("clase") or {}
        clasif = []
        for k, v in sol["clase"].items():
            r = L.get(int(k[1:])) if k[0] == "l" and k[1:].isdigit() else E.get(k[1:])
            if not r:
                continue
            puso = cl.get(k, "")
            clasif.append({"lado": "Libro" if k[0] == "l" else "Extracto", "fecha": r.get("fecha"),
                           "detalle": (f"{r['doc']} · {r['det']}" if k[0] == "l" else r["desc"]), "valor": r["deb"] or r["cred"],
                           "puso": NOMBRE_CLASE.get(puso, puso), "correcta": NOMBRE_CLASE.get(v, v), "bien": puso == v, "explica": EXPLICA_CLASE.get(v, "")})

        # 3. estado
        val = mio.get("estado_val") or {}
        estado = []
        for k in CAMPOS:
            puso = val.get(k)
            bien = puso not in ("", None) and round(num(puso)) == round(sol["estado"][k])
            estado.append({"campo": k, "nombre": EXPLICA_CAMPO[k][0], "puso": puso, "correcto": sol["estado"][k], "bien": bien, "explica": EXPLICA_CAMPO[k][1]})

        # 4. asiento
        ok_a, det_a = ns["revisar_paso"]("asiento", mio, sol, b, set(L))
        lineas = []
        for l in mio.get("asiento") or []:
            if not (num(l.get("debito")) or num(l.get("credito"))):
                continue
            c = str(l.get("cuenta") or "")
            nom = f"{b['cuenta']} {b['nombre']}" if c.startswith("banco:") else c
            if c and not c.startswith("banco:"):
                r = db().execute("SELECT nombre FROM cuentas WHERE empresa_id=? AND codigo=?", (lid, c)).fetchone()
                if r:
                    nom = f"{c} {r['nombre']}"
            lineas.append({"cuenta": nom, "concepto": l.get("concepto"), "debito": num(l.get("debito")), "credito": num(l.get("credito"))})
        propuesta = propuesta_asiento(sol, b)

        # 5. verificar
        todo = ns["libro_banco"](bid, per)
        saldo_hoy = libro_ini + sum(r["deb"] - r["cred"] for r in todo if not r["prev"])

        nb = (datos.get("nb_docs") or [None])[0]
        return jsonify({
            "libro_id": lid, "libro": nombre_libro(e), "empresa": e["nombre"], "grupo_id": e.get("grupo_id") or e["id"], "ejercicio_id": e.get("ejercicio_id"),
            "aprendiz": nombre_u(uid), "usuario_id": uid, "banco_id": bid, "banco": b["nombre"], "periodo": per,
            "estado": fila["estado"] if fila else "abierta", "empezo": bool(mio), "actualizado": fila["actualizado"] if fila else None,
            "pasos": {k: {"ok": bool((pasos.get(k) or {}).get("ok")), "intentos": int((pasos.get(k) or {}).get("intentos") or 0),
                          "por_instr": bool((pasos.get(k) or {}).get("por_instr"))} for k in PASOS},
            "nombres_pasos": [[k, NOMBRE_PASO[k]] for k in PASOS],
            "punteo": punteo, "clasificar": clasif, "estado_c": estado,
            "asiento": {"lineas": lineas, "bien": ok_a, "msgs": det_a.get("msgs") or [], "sin_notas": bool(det_a.get("sin_notas")),
                        "notas": [{"desc": n["desc"], "deb": n["deb"], "cred": n["cred"]} for n in sol["notas"]], "propuesta": propuesta,
                        "nd": sol["nd"], "nc": sol["nc"]},
            "verificar": {"puso": mio.get("verif_val"), "correcto": sol["estado"]["ajustado_libros"], "saldo_hoy": saldo_hoy,
                          "bien": mio.get("verif_val") not in (None, "") and round(num(mio.get("verif_val"))) == round(sol["estado"]["ajustado_libros"])},
            "nb_numero": datos.get("nb_numero"), "nb_doc": nb, "obs": datos.get("obs_instr"),
            "historial": datos.get("hist_instr") or [],
        })

    def propuesta_asiento(sol, b):
        """Asiento sugerido para las notas del banco (el instructor puede cambiar las cuentas en la conciliación)."""
        out = []
        for n in sol["notas"]:
            d = (n.get("desc") or "").lower()
            if n.get("cuenta_contra"):   # corrección de un error de la empresa (error_empresa.py)
                cta = n["cuenta_contra"]
                bco = {"cuenta": f"banco:{b['id']}", "concepto": n["desc"], "debito": round(n["cred"]), "credito": round(n["deb"])}
                otra = {"cuenta": cta, "concepto": n["desc"], "debito": round(n["deb"]), "credito": round(n["cred"])}
                out += [otra, bco] if n["deb"] else [bco, otra]
            elif n["deb"]:
                cta = "511595" if re.search(r"gmf|4 ?x ?1[\.,]?000|gravamen", d) else "530515" if re.search(r"comisi", d) else "530505"
                out.append({"cuenta": cta, "concepto": n["desc"], "debito": round(n["deb"]), "credito": 0})
                out.append({"cuenta": f"banco:{b['id']}", "concepto": n["desc"], "debito": 0, "credito": round(n["deb"])})
            else:
                cta = "421005" if re.search(r"inter", d) else "130505" if re.search(r"transfer|abono|consign|recib", d) else "425050"
                out.append({"cuenta": f"banco:{b['id']}", "concepto": n["desc"], "debito": round(n["cred"]), "credito": 0})
                out.append({"cuenta": cta, "concepto": n["desc"], "debito": 0, "credito": round(n["cred"])})
        return out

    # ------------------------------------------------------------ acciones del instructor
    def hist(datos, texto):
        h = datos.setdefault("hist_instr", [])
        h.append({"fecha": ahora(), "por": nombre_u(g.u["id"]), "texto": texto})
        del h[:-40]

    def devolver(lid, uid, titulo, obs):
        """Deja la conciliación en «Por corregir» del aprendiz (misma tabla que las demás devoluciones)."""
        con = db()
        if not con.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='devoluciones'").fetchone():
            return
        quien = nombre_u(g.u["id"])
        h = json.dumps([{"fecha": ahora(), "quien": quien, "accion": "devuelto", "texto": obs}], ensure_ascii=False)
        previa = con.execute("SELECT id, historial FROM devoluciones WHERE usuario_id=? AND libro_id=? AND documento_id IS NULL AND titulo=? "
                             "AND estado IN ('por_corregir','corregido')", (uid, lid, titulo)).fetchone()
        if previa:
            hh = J(previa["historial"], [])
            hh.append({"fecha": ahora(), "quien": quien, "accion": "devuelto", "texto": obs})
            con.execute("UPDATE devoluciones SET observacion=?, estado='por_corregir', historial=?, actualizada=? WHERE id=?",
                        (obs, json.dumps(hh, ensure_ascii=False), ahora(), previa["id"]))
        else:
            con.execute("INSERT INTO devoluciones(usuario_id, libro_id, documento_id, titulo, observacion, estado, historial, instructor_id, creada, actualizada) "
                        "VALUES(?,?,NULL,?,?,'por_corregir',?,?,?,?)", (uid, lid, titulo, obs, h, g.u["id"], ahora(), ahora()))

    def borrar_nb(lid, datos):
        con = db()
        for did in datos.get("nb_docs") or []:
            ids = [r["id"] for r in con.execute("SELECT id FROM asientos WHERE documento_id=?", (did,))]
            con.execute("DELETE FROM asientos WHERE documento_id=?", (did,))
            con.execute("DELETE FROM documentos WHERE id=? AND empresa_id=?", (did, lid))
            datos["ok_libro_ref"] = [i for i in datos.get("ok_libro_ref", []) if i not in ids]
        datos.pop("nb_docs", None)
        datos.pop("nb_numero", None)

    @app.post("/api/instructor/conc_rev/accion")
    @instructor_requerido
    def conc_rev_accion():
        d = request.get_json(force=True) or {}
        lid, bid = int(d.get("libro") or 0), int(d.get("banco_id") or 0)
        acc, paso = d.get("accion"), d.get("paso")
        obs = (d.get("obs") or "").strip()[:1500]
        e, b, per, x, datos, fila, libro_f, ext, libro_ini, sol, uid, _ = cargar(lid, bid, d.get("periodo"))
        if not uid:
            return err("Ese libro no tiene dueño")
        mio = ns["datos_de"](datos, uid)
        pasos = mio.setdefault("pasos", {})
        estado = None
        if paso is not None and paso not in PASOS:
            return err("Paso desconocido")
        titulo = f"Conciliación {b['nombre']} · {per}"
        if acc == "reabrir":
            estado = "abierta"
            if obs:
                datos["obs_instr"] = {"texto": obs, "fecha": ahora(), "por": nombre_u(g.u["id"])}
                devolver(lid, uid, titulo, obs)
            hist(datos, "Reabrió la conciliación" + (": " + obs if obs else ""))
        elif acc == "cerrar":
            estado = "cerrada"
            hist(datos, "Cerró la conciliación")
        elif acc == "observacion":
            if len(obs) < 3:
                return err("Escriba la observación para el aprendiz")
            datos["obs_instr"] = {"texto": obs, "fecha": ahora(), "por": nombre_u(g.u["id"])}
            if d.get("devolver", True):
                devolver(lid, uid, titulo, obs)
                estado = "abierta"
            hist(datos, "Observación al aprendiz: " + obs)
        elif acc == "quitar_obs":
            datos.pop("obs_instr", None)
            hist(datos, "Quitó la observación")
        elif acc in ("aprobar", "desaprobar"):
            if not paso:
                return err("Falta el paso")
            st = pasos.setdefault(paso, {})
            st["ok"] = acc == "aprobar"
            st["por_instr"] = acc == "aprobar"
            if acc == "aprobar" and paso == "punteo":
                datos["ok_libro_ref"] = sorted(set(datos.get("ok_libro_ref", [])) | set(sol["ok_libro"]))
            hist(datos, ("Dio por bueno" if acc == "aprobar" else "Quitó el visto bueno de") + " el paso " + NOMBRE_PASO[paso])
        elif acc == "respuesta":
            if not paso:
                return err("Falta el paso")
            if paso == "punteo":
                mio["ok_libro"] = sorted(sol["ok_libro"])
                mio["ok_ext"] = sorted(sol["ok_ext"])
                datos["ok_libro_ref"] = sorted(set(datos.get("ok_libro_ref", [])) | set(sol["ok_libro"]))
            elif paso == "clasificar":
                mio["clase"] = dict(sol["clase"])
            elif paso == "estado":
                mio["estado_val"] = {k: round(sol["estado"][k]) for k in CAMPOS}
            elif paso == "asiento":
                mio["asiento"] = propuesta_asiento(sol, b)
            elif paso == "verificar":
                mio["verif_val"] = round(sol["estado"]["ajustado_libros"])
            ok, _ = ns["revisar_paso"](paso, mio, sol, b, {r["id"] for r in libro_f})
            st = pasos.setdefault(paso, {})
            st["ok"] = bool(ok) or paso == "asiento" and not sol["notas"]
            st["por_instr"] = True
            hist(datos, "Puso la respuesta correcta en el paso " + NOMBRE_PASO[paso])
        elif acc == "quitar_nb":
            if not datos.get("nb_docs"):
                return err("No hay asiento de ajuste registrado")
            n = datos.get("nb_numero")
            borrar_nb(lid, datos)
            pasos.setdefault("verificar", {})["ok"] = False
            estado = "abierta"
            hist(datos, f"Eliminó el asiento de ajuste {n} para que se registre de nuevo")
        elif acc == "registrar_nb":
            # el instructor registra el asiento que está escrito en el paso 4 (si está bien)
            if datos.get("nb_docs"):
                return err(f"Ya está registrado ({datos.get('nb_numero')})")
            ok, det = ns["revisar_paso"]("asiento", mio, sol, b, {r["id"] for r in libro_f})
            if not ok:
                return err("El asiento del paso 4 no está bien: " + " ".join(det.get("msgs") or []))
            if not sol["notas"]:
                return err("Este mes no hay notas del banco por registrar")
            con = db()
            lineas = []
            for l in mio.get("asiento") or []:
                if not (num(l.get("debito")) or num(l.get("credito"))):
                    continue
                cta, banco_id = l["cuenta"], None
                if str(cta).startswith("banco:"):
                    cta, banco_id = b["cuenta"], bid
                elif not ns["asegurar_cuenta"](con, lid, cta):
                    return err(f"La cuenta {cta} no está en el plan de cuentas")
                lineas.append(dict(cuenta=cta, banco_id=banco_id, concepto=l.get("concepto") or "Ajuste de conciliación",
                                   debito=num(l.get("debito")), credito=num(l.get("credito"))))
            import calendar
            fecha = f"{per}-{calendar.monthrange(int(per[:4]), int(per[5:7]))[1]:02d}"
            did, numero = ns["crear_documento"](lid, "NB", fecha, lineas, uid, dict(banco_id=bid, total=sum(l["debito"] for l in lineas)),
                                                f"Ajustes de la conciliación de {b['nombre']} · {per}", f"Conciliación {per}")
            datos["nb_docs"], datos["nb_numero"] = [did], numero
            nuevos = [r["id"] for r in con.execute("SELECT id FROM asientos WHERE documento_id=? AND banco_id=?", (did, bid))]
            datos["ok_libro_ref"] = sorted(set(datos.get("ok_libro_ref", [])) | set(nuevos))
            pasos.setdefault("asiento", {})["ok"] = True
            hist(datos, f"Registró el asiento de ajuste {numero}")
        elif acc == "reiniciar":
            borrar_nb(lid, datos)
            db().execute("DELETE FROM conciliaciones WHERE banco_id=? AND periodo=?", (bid, per))
            db().commit()
            return jsonify({"ok": True})
        else:
            return err("Acción desconocida")
        guardar(lid, bid, per, datos, estado)
        db().commit()
        return jsonify({"ok": True})

    @app.post("/api/instructor/conc_rev/abrir")
    @instructor_requerido
    def conc_rev_abrir():
        """Deja al instructor viendo ese libro (taller general o práctica), para corregir en la pantalla del aprendiz."""
        e = libro(int((request.get_json(force=True) or {}).get("libro") or 0))
        grupo = e.get("grupo_id") or e["id"]
        session.pop("practica", None)
        session.pop("practica_ver", None)
        if e.get("ejercicio_id"):
            session["empresa_id"] = grupo
            session["practica"] = e["ejercicio_id"]
            if e.get("dueno_id") and e["dueno_id"] != g.u["id"]:
                session["practica_ver"] = e["dueno_id"]
        else:
            session["empresa_id"] = e["id"]
        r = db().execute("SELECT ficha_id FROM empresas WHERE id=?", (grupo,)).fetchone()
        if r and r["ficha_id"]:
            session["ficha_id"] = r["ficha_id"]
        return jsonify({"ok": True})

    # ------------------------------------------------------------ el aprendiz ve la observación del instructor
    vf = app.view_functions.get("api_conciliacion")
    if vf:
        def api_conciliacion_obs(*a, **k):
            resp = vf(*a, **k)
            try:
                if getattr(resp, "is_json", False) and resp.status_code == 200:
                    d = resp.get_json()
                    bid = request.args.get("banco_id", type=int)
                    per = request.args.get("periodo")
                    datos, _ = ns["conciliacion_datos"](bid, per)
                    d["obs_instr"] = datos.get("obs_instr")
                    d["libro_id"] = getattr(g, "emp", {}).get("id") if getattr(g, "emp", None) else None
                    resp.set_data(json.dumps(d, ensure_ascii=False))
            except Exception:  # noqa: BLE001
                app.logger.exception("conc_rev obs")
            return resp
        app.view_functions["api_conciliacion"] = api_conciliacion_obs

    # ------------------------------------------------------------ arqueos: ¿por qué hay diferencia?
    @app.get("/api/instructor/arqueo_explica/<int:aid>")
    @instructor_requerido
    def arqueo_explica(aid):
        con = db()
        a = con.execute("SELECT * FROM pos_arqueos WHERE id=?", (aid,)).fetchone()
        if not a:
            abort(404, "Arqueo no encontrado")
        a = dict(a)
        acta = J(a.get("acta"), None) or {}
        sis = acta.get("sistema") or J(a.get("resumen"), {}) or {}
        t = con.execute("SELECT * FROM pos_turnos WHERE id=?", (a["turno_id"],)).fetchone()
        t = dict(t) if t else {}
        esperado = num(a.get("esperado") if a.get("esperado") is not None else acta.get("esperado"))
        contado = num(a.get("contado") if a.get("contado") is not None else acta.get("contado"))
        dif = contado - esperado
        base = num(sis.get("base") if sis.get("base") is not None else t.get("base"))
        calc = [
            ["Base (dinero con que abrió la caja)", base],
            ["(+) Ventas en efectivo", num(sis.get("efectivo"))],
            ["(+) Redondeo", num(sis.get("redondeo"))],
            ["(+) Ingresos de efectivo", num(sis.get("ingresos"))],
            ["(−) Retiros de efectivo", -num(sis.get("retiros"))],
            ["(−) Devoluciones en efectivo", -num(sis.get("dev_efectivo"))],
        ]
        calc = [c for c in calc if c[1] or c[0].startswith("Base")]
        DEN = ns["DENOMINACIONES"]

        def den_de(c):
            c = c or {}
            if isinstance(c, dict) and "den" in c and isinstance(c["den"], dict):
                c = c["den"]
            return {k: int(num(v)) for k, v in (c or {}).items() if k in DEN and num(v)}
        cc, cs, caj = den_de(acta.get("conteo_cajero") or J(a.get("conteo_cajero"), {})), den_de(acta.get("conteo_sup") or J(a.get("conteo_sup"), {})), \
            den_de(acta.get("cajon") or J(a.get("cajon"), {}))
        filas_den = []
        for k in DEN:
            v = [cc.get(k, 0), cs.get(k, 0), caj.get(k, 0)]
            if any(v):
                filas_den.append({"den": k, "valor": int(k[1:]), "cajero": v[0], "supervisor": v[1], "caja": v[2],
                                  "dif_cajero": v[0] != v[2] and bool(caj), "dif_sup": v[1] != v[2] and bool(caj) and bool(cs)})
        suma = lambda m: sum(int(k[1:]) * n for k, n in m.items())
        trampas = rows(con.execute("SELECT tipo, descripcion, creado FROM pos_trampas WHERE turno_id=? ORDER BY id", (a["turno_id"],))) \
            if con.execute("SELECT 1 FROM sqlite_master WHERE name='pos_trampas'").fetchone() else []
        secretos = rows(con.execute("SELECT den, n, nota, creado FROM pos_cajon_ajustes WHERE turno_id=? ORDER BY id", (a["turno_id"],))) \
            if con.execute("SELECT 1 FROM sqlite_master WHERE name='pos_cajon_ajustes'").fetchone() else []
        pistas = []
        ad = abs(round(dif))
        if ad < 1:
            pistas.append("No hay diferencia: lo contado es igual a lo que debía haber.")
        else:
            pistas.append(("FALTANTE" if dif < 0 else "SOBRANTE") + f" de ${ad:,.0f}".replace(",", ".") + ": se contó " +
                          ("menos" if dif < 0 else "más") + " de lo que el sistema dice que debía haber.")
            if cc and caj and suma(cc) != suma(caj):
                pistas.append("El conteo del cajero no coincide con la caja: puede ser un error al contar (revise la tabla de billetes y monedas).")
            if cs and caj and suma(cs) == suma(caj) and suma(cc) != suma(caj):
                pistas.append("El supervisor contó igual que la caja: el error es del conteo del cajero.")
            if caj and abs(suma(caj) - esperado) >= 1:
                pistas.append("La caja misma no tiene lo que debía haber: el dinero realmente falta o sobra (vueltas mal dadas, una venta mal registrada o una trampa del instructor).")
            if base and abs(ad - base) < 1:
                pistas.append("La diferencia es igual a la BASE de apertura: puede que el cajero no haya contado la base, o la haya sacado de la caja.")
            if ad % 9 == 0:
                pistas.append("La diferencia se divide exacto entre 9: puede ser de DÍGITOS INVERTIDOS al escribir un valor (por ejemplo 54.000 en vez de 45.000).")
            if ad in [int(k[1:]) for k in DEN]:
                pistas.append("La diferencia es igual a un billete o moneda: puede ser un billete que no se contó, uno de más o un billete falso.")
            if t.get("empresa_id"):
                ventas = rows(con.execute("SELECT numero, total, medio FROM documentos WHERE empresa_id=? AND turno_id=? AND estado='activo' AND tipo='POS'",
                                          (t["empresa_id"], t["id"])))
                igual = [v for v in ventas if abs(round(num(v["total"])) - ad) < 1]
                if igual:
                    pistas.append("La diferencia es igual a la venta " + ", ".join(v["numero"] for v in igual) +
                                  ": revise si se registró dos veces, si el medio de pago está mal (efectivo/tarjeta) o si no se cobró.")
        for tr in trampas:
            pistas.append("Trampa del instructor en este turno: " + (tr.get("descripcion") or tr.get("tipo") or ""))
        if secretos:
            pistas.append(f"Usted alteró la caja en secreto {len(secretos)} vez(ces) en este turno.")
        return jsonify({"id": aid, "numero": a.get("acta_numero"), "tipo": a.get("tipo"), "estado": a.get("estado"),
                        "calculo": calc, "esperado": esperado, "contado": contado, "diferencia": dif,
                        "conteo_cajero": suma(cc) if cc else None, "conteo_sup": suma(cs) if cs else None, "caja": suma(caj) if caj else None,
                        "denominaciones": filas_den, "trampas": trampas, "secretos": secretos, "pistas": pistas,
                        "cajero_id": a.get("cajero_id"), "libro_id": a.get("libro_id"), "turno_id": a.get("turno_id"),
                        "turno_estado": t.get("estado")})

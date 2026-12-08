"""Prácticas con clave de cartera y conciliación (Activos I): Esperanza (clases 4-6), El Faro (integrador) y Los Andes (evaluación).

Se activan una vez con el archivo practica_cartera.json  {"fichas": [1, 2]}  junto a activos_app.py; al arrancar crean, por ficha, tres
ejercicios CERRADOS (el instructor los activa el día de cada clase). La práctica del instructor queda como clave: lo que el aprendiz
haga se compara con ella (saldos por cuenta). Cada práctica trae terceros, producto, banco y saldos iniciales ya cargados.
El archivo se renombra a .aplicado al terminar. Si algo falla, el taller sigue igual.
"""
import json
import os
import secrets


def instalar(ns):
    app, db = ns["app"], ns["db"]
    g = ns["g"]
    AQUI = ns["AQUI"]
    ruta = os.path.join(AQUI, "practica_cartera.json")
    if not os.path.exists(ruta):
        return
    C = ns["cartera_core"]
    ahora, crear_documento = ns["ahora"], ns["crear_documento"]
    libro_de, registrar_venta, registrar_cobro_pago = ns["libro_de"], ns["registrar_venta"], ns["registrar_cobro_pago"]
    registrar_devolucion = ns["registrar_devolucion"]

    def base(fid, titulo, hasta, prod, banco, saldos, terceros):
        """Crea el ejercicio y el libro del instructor con terceros, producto, banco y saldos iniciales. Devuelve (xid, eid, ctx)."""
        con = db()
        gr = con.execute("SELECT id FROM empresas WHERE grupo_id IS NULL AND ficha_id=? ORDER BY id LIMIT 1", (fid,)).fetchone()
        ins = con.execute("SELECT * FROM users WHERE role='instructor' ORDER BY id LIMIT 1").fetchone()
        if not gr or not ins:
            raise RuntimeError(f"ficha {fid}: no hay empresa base o instructor")
        uid = ins["id"]
        g.u = dict(ins)
        orden = (con.execute("SELECT MAX(orden) FROM ejercicios").fetchone()[0] or 0) + 1
        xid = con.execute("INSERT INTO ejercicios(titulo,hasta,clave_id,grupos,publicado,orden,creado,ficha_id,practica_activa) VALUES(?,?,?,?,?,?,?,?,0)",
                          (titulo, hasta, None, "[]", 1, orden, ahora(), fid)).lastrowid
        eid = libro_de(gr["id"], uid, xid=xid)
        con.execute("UPDATE empresas SET tocado=1 WHERE id=?", (eid,))
        T = {}
        for tipo, doc, nom in terceros:
            T[nom] = con.execute("INSERT INTO terceros(empresa_id,tipo,doc,nombre) VALUES(?,?,?,?)", (eid, tipo, doc, nom)).lastrowid
        cod, nom, precio, costo, stock = prod
        pid = con.execute("INSERT INTO productos(empresa_id,codigo,nombre,precio,costo,iva,stock) VALUES(?,?,?,?,?,?,?)", (eid, cod, nom, precio, costo, 19, stock)).lastrowid
        v = stock * costo
        ini = base_f = saldos["inicio"]
        crear_documento(eid, "CC", ini, [dict(cuenta="143505", concepto=f"Inventario inicial {nom}", debito=v),
                                         dict(cuenta="310505", concepto=f"Aporte en mercancías {nom}", credito=v)], uid, {"total": v},
                        f"Inventario inicial: {stock:g} un. de {nom} a {costo:,.0f}", "INV. INICIAL")
        bnom, bnum, bsaldo = banco
        bid = con.execute("INSERT INTO bancos(empresa_id,nombre,numero,tipo,cuenta,saldo_inicial,fecha_inicial) VALUES(?,?,?,?,?,?,?)",
                          (eid, bnom, bnum, "Cuenta corriente", "111005", bsaldo, ini)).lastrowid
        lin = [dict(cuenta="111005", banco_id=bid, concepto=f"Saldo inicial {bnom}", debito=bsaldo)]
        extra_c = 0
        for cta, concepto, valor, nat, ter in saldos.get("extra", []):
            lin.append(dict(cuenta=cta, concepto=concepto, debito=valor if nat == "D" else 0, credito=valor if nat == "C" else 0,
                            tercero_id=T[ter] if ter else None))
        cap = sum(l.get("debito", 0) for l in lin) - sum(l.get("credito", 0) for l in lin)
        lin.append(dict(cuenta="310505", concepto="Aporte de los socios", credito=cap))
        crear_documento(eid, "CC", ini, lin, uid, dict(total=sum(l.get("debito", 0) for l in lin)), "Saldos iniciales", "SALDO INICIAL")
        return xid, eid, dict(uid=uid, T=T, pid=pid, bid=bid, con=con)

    def total(eid, cta, nat="D"):
        r = db().execute("SELECT COALESCE(SUM(a.debito-a.credito),0) FROM asientos a JOIN documentos d ON d.id=a.documento_id "
                         "WHERE a.empresa_id=? AND a.cuenta=? AND d.estado='activo'", (eid, cta)).fetchone()[0]
        return round(r if nat == "D" else -r)

    def esperanza(fid):
        xid, eid, c = base(fid, "Cartera: Distribuidora La Esperanza (clases 4 a 6)", "2026-11-30", ("M1", "Mercancía varia", 100000, 50000, 1000),
                           ("Bancolombia", "012-345678-9", 2000000),
                           {"inicio": "2026-07-01", "extra": [("139905", "Deterioro de cartera ya registrado", 400000, "C", None)]},
                           [("cliente", "900.100.001-1", n) for n in ["Tienda Don Pepe", "Supermercado El Ahorro", "Restaurante Sabor Andino", "Ferretería Central",
                                                                      "Colegio San José", "Panadería Buen Día", "Papelería Mi Barrio"]])
        uid, T, pid, bid = c["uid"], c["T"], c["pid"], c["bid"]
        F = {}
        for cli, fe, pl, q in [("Tienda Don Pepe", "2026-10-05", 30, 10), ("Supermercado El Ahorro", "2026-10-20", 30, 20), ("Restaurante Sabor Andino", "2026-09-10", 30, 15),
                               ("Ferretería Central", "2026-11-03", 30, 8), ("Colegio San José", "2026-11-18", 45, 30), ("Panadería Buen Día", "2026-07-15", 30, 5),
                               ("Papelería Mi Barrio", "2026-11-01", 30, 10)]:
            F[cli], _ = registrar_venta(eid, "FV", {"fecha": fe, "tercero_id": T[cli], "forma": "credito", "plazo": pl, "items": [{"producto_id": pid, "cantidad": q}]}, uid)
        rc = lambda fe, cli, v: registrar_cobro_pago(eid, "RC", {"fecha": fe, "tercero_id": T[cli], "valor": v, "medio": "banco", "banco_id": bid, "aplica_a": F[cli]}, uid)
        rc("2026-11-09", "Papelería Mi Barrio", 1170000)
        C["aplicar"](eid, uid, {"tipo": "descuento", "factura_id": F["Papelería Mi Barrio"], "valor": 20000, "fecha": "2026-11-09"})
        rc("2026-11-15", "Tienda Don Pepe", 500000)
        registrar_devolucion(eid, "NCV", {"fecha": "2026-11-22", "aplica_a": F["Restaurante Sabor Andino"], "items": [{"producto_id": pid, "cantidad": 1}]}, uid)
        rc("2026-11-25", "Colegio San José", 1000000)
        C["anticipo"](eid, uid, {"fecha": "2026-11-28", "tercero_id": T["Restaurante Sabor Andino"], "valor": 500000, "medio": "banco", "banco_id": bid})
        f120, _ = registrar_venta(eid, "FV", {"fecha": "2026-11-29", "tercero_id": T["Restaurante Sabor Andino"], "forma": "credito", "plazo": 30,
                                              "items": [{"producto_id": pid, "cantidad": 4}]}, uid)
        C["aplicar"](eid, uid, {"tipo": "anticipo", "factura_id": f120, "valor": 476000, "fecha": "2026-11-29"})
        C["deterioro"](eid, uid, {"corte": "2026-11-30"})
        C["castigo"](eid, uid, {"factura_id": F["Panadería Buen Día"], "fecha": "2026-11-30"})
        assert total(eid, "130505") == 8258000 and total(eid, "139905", "C") == 293920 and total(eid, "280505", "C") == 24000, \
            (total(eid, "130505"), total(eid, "139905", "C"), total(eid, "280505", "C"))
        db().execute("UPDATE ejercicios SET clave_id=? WHERE id=?", (eid, xid))
        return xid

    def integrador(fid, titulo, p):
        xid, eid, c = base(fid, titulo, "2026-12-15", ("M1", "Mercancía varia", 100000, p["costo"], p["stock"]), ("Bancolombia", "012-345678-9", p["banco0"]),
                           {"inicio": "2026-12-01", "extra": [("220505", "Saldo inicial proveedores", p["prov0"], "C", p["prov"])]},
                           [("cliente", "900.200.00%d-1" % i, n) for i, n in enumerate(p["clientes"], 1)] + [("proveedor", "800.300.001-1", p["prov"])])
        uid, T, pid, bid = c["uid"], c["T"], c["pid"], c["bid"]
        d = p["f"]
        fv = lambda fe, cli, q, **k: registrar_venta(eid, "FV", dict({"fecha": fe, "tercero_id": T[cli], "items": [{"producto_id": pid, "cantidad": q}]}, **k), uid)[0]
        h = [fv(fe, cli, q, forma="credito", plazo=30) for fe, cli, q in p["hist"]]
        f_cr = fv(d[0], p["c_cr"], p["q_cr"], forma="credito", plazo=30)
        registrar_cobro_pago(eid, "RC", {"fecha": d[1], "tercero_id": T[p["c_abono"]], "valor": p["abono"], "medio": "banco", "banco_id": bid, "aplica_a": h[1]}, uid)
        fv(d[2], p["c_ct"], p["q_ct"], forma="contado", medio="banco", banco_id=bid)
        C["anticipo"](eid, uid, {"fecha": d[3], "tercero_id": T[p["c_cr"]], "valor": p["anticipo"], "medio": "banco", "banco_id": bid})
        registrar_cobro_pago(eid, "CE", {"fecha": d[4], "tercero_id": T[p["prov"]], "valor": p["pago_prov"], "medio": "banco", "banco_id": bid, "cuenta": "220505",
                                         "concepto": "Pago a proveedores", "referencia": p["chq"], "cheque": True}, uid)
        registrar_devolucion(eid, "NCV", {"fecha": d[5], "aplica_a": f_cr, "items": [{"producto_id": pid, "cantidad": 1}]}, uid)
        C["aplicar"](eid, uid, {"tipo": "anticipo", "factura_id": f_cr, "valor": p["anticipo"], "fecha": d[7]})
        fv(d[6], p["c_ct"], p["q_ct2"], forma="contado", medio="banco", banco_id=bid)
        # extracto publicado y nota bancaria de la clave
        X = lambda fecha, desc, deb=0, cred=0: {"id": "x" + secrets.token_hex(4), "fecha": fecha, "desc": desc, "deb": deb, "cred": cred}
        filas = [X(d[1], "Abono transferencia " + p["c_abono"], cred=p["abono"]), X(d[2], "Abono transferencia " + p["c_ct"], cred=p["ct_total"]),
                 X(d[3], "Abono transferencia anticipo " + p["c_cr"], cred=p["anticipo"]), X(d[8], "Abono de intereses", cred=p["intereses"]),
                 X(d[8], "Comisión por manejo de cuenta", deb=p["com_man"])]
        db().execute("INSERT INTO extractos(empresa_id,banco_id,periodo,saldo_inicial,filas,publicado,actualizado) VALUES(?,?,?,?,?,?,?)",
                     (eid, bid, "2026-12", p["banco0"], json.dumps(filas, ensure_ascii=False), 1, ahora()))
        crear_documento(eid, "NB", d[8], [
            dict(cuenta="111005", banco_id=bid, concepto="Abono de intereses", debito=p["intereses"]),
            dict(cuenta="421005", concepto="Intereses de la cuenta", credito=p["intereses"]),
            dict(cuenta="530515", concepto="Comisión por manejo de cuenta", debito=p["com_man"]),
            dict(cuenta="111005", banco_id=bid, concepto="Comisión por manejo de cuenta", credito=p["com_man"])], uid,
            dict(banco_id=bid, total=p["intereses"] + p["com_man"]), "Ajustes de la conciliación de Bancolombia · 2026-12", "Conciliación 2026-12")
        C["deterioro"](eid, uid, {"corte": "2026-12-15"})
        assert total(eid, "111005") == p["ajustado"] and total(eid, "130505") == p["cartera"] and total(eid, "139905", "C") == p["det"], \
            (total(eid, "111005"), total(eid, "130505"), total(eid, "139905", "C"))
        db().execute("UPDATE ejercicios SET clave_id=? WHERE id=?", (eid, xid))
        return xid

    FARO = dict(costo=60000, stock=400, banco0=5000000, prov0=2000000, prov="Papelera Distribuciones SAS",
                clientes=["Cafetería Los Pinos", "Hotel Cumbre", "Almacén Central", "Restaurante La Plaza"],
                f=["2026-12-02", "2026-12-04", "2026-12-05", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-15", "2026-12-14", "2026-12-15"],
                hist=[("2026-10-01", "Cafetería Los Pinos", 10), ("2026-11-20", "Hotel Cumbre", 25)],
                c_cr="Almacén Central", q_cr=20, c_abono="Hotel Cumbre", abono=1000000, c_ct="Restaurante La Plaza", q_ct=5, q_ct2=3, ct_total=595000,
                anticipo=400000, chq="7001", pago_prov=1500000, intereses=7000, com_man=32000, ajustado=5827000, cartera=5026000, det=157360)
    ANDES = dict(costo=55000, stock=400, banco0=4200000, prov0=1500000, prov="Insumos del Llano SAS",
                 clientes=["Tienda La Estación", "Comercial Horizonte", "Ferretería Norte", "Panadería El Trigal"],
                 f=["2026-12-03", "2026-12-05", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11", "2026-12-15", "2026-12-14", "2026-12-15"],
                 hist=[("2026-10-05", "Tienda La Estación", 12), ("2026-11-25", "Comercial Horizonte", 19)],
                 c_cr="Ferretería Norte", q_cr=16, c_abono="Comercial Horizonte", abono=800000, c_ct="Panadería El Trigal", q_ct=4, q_ct2=2, ct_total=476000,
                 anticipo=300000, chq="8001", pago_prov=1200000, intereses=5000, com_man=28000, ajustado=4791000, cartera=4374000, det=172260)

    hechos = []
    try:
        with open(ruta, encoding="utf-8") as fh:
            cfg = json.load(fh)
        with app.test_request_context("/"):
            for fid in cfg.get("fichas") or []:
                try:
                    r = [esperanza(int(fid)), integrador(int(fid), "Integrador: cartera y conciliación · Comercial El Faro", FARO),
                         integrador(int(fid), "Evaluación: cartera y conciliación · Comercial Los Andes", ANDES)]
                    db().commit()
                    hechos.append(f"ficha {fid}: ejercicios {r}")
                except Exception as ex:  # noqa: BLE001
                    db().rollback()
                    hechos.append(f"ficha {fid}: ERROR {ex!r}")
                    app.logger.exception("practicas cartera")
    except Exception as ex:  # noqa: BLE001
        hechos.append(f"ERROR {ex!r}")
    with open(ruta + ".aplicado.txt", "w", encoding="utf-8") as fh:
        fh.write("\n".join(hechos))
    os.replace(ruta, ruta + ".aplicado")

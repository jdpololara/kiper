"""Taller Activos II · contenido del curso (16 sesiones) y respuestas esperadas.

Todo valor esperado se CALCULA aquí a partir de los datos del caso
(Asesorías Contables El Progreso S.A.S.), así la clave no depende de copiar
cifras a mano. test_a2.py compara estos cálculos con la planeación del curso.
"""
import math

EMPRESA_CASO = "Asesorías Contables El Progreso S.A.S."
NIT_CASO = "901.678.432-5"


def r(x):
    """Redondeo al peso, mitad hacia arriba (como Excel)."""
    return int(math.floor(x + 0.5)) if x >= 0 else -int(math.floor(-x + 0.5))


def fm(x, dec=0):
    """Formato colombiano: 1.234.567,89"""
    s = f"{abs(x):,.{dec}f}".replace(",", "X").replace(".", ",").replace("X", ".")
    return ("-" if x < 0 else "") + s


def p(x, dec=0):
    return "$" + fm(x, dec)


# --------------------------------------------------------------------------- plan de cuentas
CUENTAS = {
    "110505": "Caja general",
    "111005": "Bancos - moneda nacional",
    "130505": "Clientes nacionales",
    "135515": "Anticipo de impuestos - retención en la fuente",
    "135595": "Anticipo de impuestos - otros (IVA activo fijo productivo)",
    "143505": "Mercancías no fabricadas por la empresa",
    "149905": "Deterioro de inventarios",
    "152405": "Muebles y enseres",
    "152805": "Equipo de procesamiento de datos",
    "154008": "Flota y equipo de transporte - furgones",
    "159215": "Depreciación acumulada - equipo de oficina",
    "159220": "Depreciación acumulada - equipo de computación",
    "159235": "Depreciación acumulada - flota y equipo de transporte",
    "163505": "Licencias - programa contable (software)",
    "169835": "Amortización acumulada - derechos",
    "169840": "Amortización acumulada - licencias",
    "170520": "Gastos pagados por anticipado - seguros",
    "171016": "Cargos diferidos - programas para computador",
    "220505": "Proveedores nacionales",
    "236540": "Retención en la fuente - compras",
    "240805": "IVA generado en ventas",
    "240810": "IVA descontable en compras",
    "413595": "Comercio - venta de otros productos",
    "417505": "Devoluciones en ventas",
    "425035": "Utilidad en venta de propiedades, planta y equipo",
    "516015": "Depreciación - equipo de oficina",
    "516020": "Depreciación - equipo de computación",
    "516510": "Amortización - intangibles",
    "519595": "Gastos diversos - otros",
    "524540": "Mantenimiento - flota y equipo de transporte",
    "526035": "Depreciación - flota y equipo de transporte",
    "529595": "Gastos diversos de ventas - otros (faltantes de inventario)",
    "529915": "Deterioro de inventarios (gasto)",
    "531015": "Pérdida en venta de propiedades, planta y equipo",
    "613595": "Costo de ventas - otros productos",
}

# --------------------------------------------------------------------------- datos del caso
IVA = 0.19
RET_COMPRAS = 0.025
RET_VEHICULOS = 0.01
BASE_RET = 1_414_000  # 27 UVT 2026 redondeado

INV_INICIAL = [
    ("P01", "Papel térmico 80 x 70 mm (paquete x 10 rollos)", 120, 28_500),
    ("P02", "Tóner genérico para impresora láser (unidad)", 40, 45_000),
    ("P03", "Combo teclado y mouse inalámbrico (unidad)", 150, 22_000),
    ("P04", "Impresora térmica POS 80 mm (unidad)", 8, 250_000),
]

KCOLS = ["Fecha", "Doc.", "Ent. cant.", "Ent. c/u", "Ent. total", "Sal. cant.", "Sal. c/u", "Sal. total",
         "Saldo cant.", "Promedio", "Saldo total"]


def kardex(si_cant, si_total, movs):
    """Kárdex por promedio ponderado. Cada salida se calcula con el promedio exacto y se redondea al peso."""
    filas = [dict(fecha="01-nov", doc="SI", saldo_cant=si_cant, prom=si_total / si_cant, saldo_total=si_total, tipo="SI")]
    cant, tot = si_cant, si_total
    for m in movs:
        f = dict(fecha=m["fecha"], doc=m["doc"], tipo=m["tipo"])
        if m["tipo"] == "E":  # compra
            et = m.get("total", r(m["cant"] * m.get("cu", 0)))
            f.update(ent_cant=m["cant"], ent_cu=et / m["cant"], ent_total=et)
            cant += m["cant"]; tot += et
        elif m["tipo"] == "S":  # venta / faltante
            cu = tot / cant
            st = r(m["cant"] * cu)
            f.update(sal_cant=m["cant"], sal_cu=cu, sal_total=st)
            cant -= m["cant"]; tot -= st
        elif m["tipo"] == "DV":  # devolución en venta: entra al costo con que salió
            et = r(m["cant"] * m["cu"])
            f.update(ent_cant=m["cant"], ent_cu=et / m["cant"], ent_total=et)
            cant += m["cant"]; tot += et
        elif m["tipo"] == "DC":  # devolución en compra: sale al costo de la compra
            st = r(m["cant"] * m["cu"])
            f.update(sal_cant=m["cant"], sal_cu=m["cu"], sal_total=st)
            cant -= m["cant"]; tot -= st
        f.update(saldo_cant=cant, prom=tot / cant if cant else 0, saldo_total=tot)
        filas.append(f)
    return filas


# --------------------------------------------------------------------------- constructor de sesiones
class Sesion:
    def __init__(self, n, titulo, bloque, objetivo, metodo, herramienta, norma, enunciado):
        self.d = dict(n=n, titulo=titulo, bloque=bloque, objetivo=objetivo, metodo=metodo,
                      herramienta=herramienta, norma=norma, enunciado=enunciado,
                      pasos=[], evidencias=[], campos={}, solucion="")
        self.esperado = {}
        self.asientos = []  # asientos de la clave (para el libro diario de la sesión 13)

    def paso(self, titulo, instructivo):
        p_ = dict(titulo=titulo, instructivo=instructivo, items=[])
        self.d["pasos"].append(p_)
        return p_

    def f(self, k, label, tipo, esperado=None, **kw):
        c = dict(label=label, tipo=tipo)
        c.update(kw)
        self.d["campos"][k] = c
        if tipo != "texto":
            self.esperado[k] = esperado
        return k

    def campos(self, p_, keys, titulo=None):
        p_["items"].append(dict(tipo="campos", campos=list(keys), titulo=titulo))

    def nota(self, p_, html):
        p_["items"].append(dict(tipo="nota", html=html))

    def texto(self, p_, k, label, filas=4):
        self.f(k, label, "texto", filas=filas)
        p_["items"].append(dict(tipo="texto", k=k))

    def tabla(self, p_, titulo, cols, filas):
        p_["items"].append(dict(tipo="tabla", titulo=titulo, cols=cols, filas=filas))

    def asiento(self, p_, k, fecha, doc, concepto, lineas, filas=None):
        lineas = [[c, r(d), r(cr)] for c, d, cr in lineas]
        self.f(k, f"{fecha} · {doc} · {concepto}", "asiento", lineas, fecha=fecha, doc=doc, concepto=concepto,
               filas=filas or max(len(lineas) + 1, 3))
        p_["items"].append(dict(tipo="asiento", k=k))
        self.asientos.append(dict(fecha=fecha, doc=doc, concepto=concepto, lineas=lineas))

    def kardex_tabla(self, p_, pref, titulo, filas, preguntar_cu_entrada=False, desde=0, inicio_texto=None):
        """Convierte filas de kardex() en una tabla con casillas. Lo que viene del enunciado se muestra fijo."""
        out = []
        for i, fl in enumerate(filas):
            if i < desde:
                continue
            cel = [fl["fecha"], fl["doc"]] + [""] * 9
            if fl["tipo"] == "SI" or i == desde and desde > 0:
                if i == desde and desde > 0:
                    cel[0], cel[1] = fl["fecha"], inicio_texto or "Viene"
                cel[8], cel[9], cel[10] = fm(fl["saldo_cant"]), fm(fl["prom"], 2), fm(fl["saldo_total"])
                out.append(cel)
                continue
            k = f"{pref}_{i}"
            if fl["tipo"] in ("E", "DV"):
                cel[2] = fm(fl["ent_cant"])
                if fl["tipo"] == "E" and not preguntar_cu_entrada:
                    cel[3] = fm(fl["ent_cu"], 2)
                elif fl["tipo"] == "E":
                    cel[3] = {"k": self.f(k + "_ecu", f"{fl['doc']} · entrada c/u", "dec", fl["ent_cu"])}
                cel[4] = {"k": self.f(k + "_et", f"{fl['doc']} · entrada total", "pesos", fl["ent_total"])}
            else:
                cel[5] = fm(fl["sal_cant"])
                cel[6] = {"k": self.f(k + "_scu", f"{fl['doc']} · salida c/u", "dec", fl["sal_cu"])}
                cel[7] = {"k": self.f(k + "_st", f"{fl['doc']} · salida total", "pesos", fl["sal_total"])}
            cel[8] = {"k": self.f(k + "_sc", f"{fl['doc']} · saldo cantidad", "num", fl["saldo_cant"])}
            cel[9] = {"k": self.f(k + "_pr", f"{fl['doc']} · promedio", "dec", fl["prom"])}
            cel[10] = {"k": self.f(k + "_sv", f"{fl['doc']} · saldo total", "pesos", fl["saldo_total"])}
            out.append(cel)
        self.tabla(p_, titulo, KCOLS, out)

    def evidencia(self, que, tipo, instrumento, criterio):
        self.d["evidencias"].append(dict(que=que, tipo=tipo, instrumento=instrumento, criterio=criterio))

    def publico(self):
        return self.d


def tabla_datos(cols, filas):
    h = "<table class='datos'><thead><tr>" + "".join(f"<th>{c}</th>" for c in cols) + "</tr></thead><tbody>"
    for fl in filas:
        h += "<tr>" + "".join(f"<td>{c}</td>" for c in fl) + "</tr>"
    return h + "</tbody></table>"


SEL_SINO = ["Sí", "No"]

# --------------------------------------------------------------------------- BLOQUE A
def s1():
    s = Sesion(1, "Reconocimiento y medición inicial de la PPYE", "A",
               "Determinar si un desembolso es PPYE, gasto o gasto pagado por anticipado, y calcular el costo inicial de cada activo según la política contable.",
               "Modelo del costo (17.10): precio de compra + impuestos no recuperables + costos necesarios para dejar el activo listo para usarse. Política de cuantía.",
               "Simulador contable + Excel", "NIIF Pymes 17.4, 17.9 a 17.14 · Fierro y Fierro, pp. 297-315",
               "<p>Entre el 2 y el 3 de noviembre de 2026, la empresa hace estas compras. Clasifique cada desembolso, calcule el costo de cada activo y registre los asientos.</p>"
               + tabla_datos(["Soporte", "Hecho", "Datos"], [
                   ["FV-20931", "Furgoneta TRX-915 a crédito (Autos del Sur S.A.)", "Precio $70.000.000 + IVA 19 %. Retención 1 %. Activo fijo real productivo: el IVA va a 135595."],
                   ["CE-201", "Matrícula y SOAT de la furgoneta (pago por banco)", "Matrícula $1.200.000; SOAT de un año $900.000."],
                   ["FC-TT-450", "Equipos de cómputo a crédito (Tecnología Total S.A.S.)", "2 computadores a $2.900.000 y una impresora de $1.200.000 (bienes $7.000.000) + instalación $200.000, todo + IVA. Retención 2,5 % sobre los bienes. Uso administrativo: IVA al costo."],
                   ["FM-1180", "Juego de mobiliario a crédito (Muebles y Oficinas S.A.S.)", "4 escritorios y 2 archivadores, un solo conjunto, $5.000.000 + IVA. Retención 2,5 %. IVA al costo."],
                   ["CE-202", "Flete de los muebles (pago por banco)", "$50.000."],
                   ["CE-203", "2 sillas de contado", "$325.000 cada una + IVA (valor unitario menor a la cuantía)."],
               ]))
    furg, matr, soat = 70_000_000, 1_200_000, 900_000
    bienes, inst = 7_000_000, 200_000
    mueb, flete = 5_000_000, 50_000
    silla = 325_000
    iva_f = r(furg * IVA); ret_f = r(furg * RET_VEHICULOS); prov_f = furg + iva_f - ret_f
    costo_f = furg + matr
    base_c = bienes + inst; iva_c = r(base_c * IVA); costo_c = base_c + iva_c; ret_c = r(bienes * RET_COMPRAS)
    iva_m = r(mueb * IVA); costo_m = mueb + iva_m + flete; ret_m = r(mueb * RET_COMPRAS)
    iva_s = r(2 * silla * IVA)

    op_cls = ["Costo de la PPYE", "Gasto pagado por anticipado", "Gasto del periodo", "Impuesto descontable (no es costo)"]
    p1 = s.paso("1. Clasifique cada desembolso",
                "<p>Pregúntese por cada valor: <b>¿es necesario para dejar el activo listo para usarse?</b> Si sí, es <b>costo de la PPYE</b> (17.10). "
                "Si paga un servicio que se consume en los meses siguientes (un seguro de un año), es <b>gasto pagado por anticipado</b> (1705). "
                "Si el bien cuesta menos que la cuantía de la política ($1.000.000 por unidad), va al <b>gasto del periodo</b>.</p>"
                "<p>El IVA depende de la política: en activos de uso administrativo se <b>suma al costo</b>; en activos fijos reales productivos (la furgoneta) va a <b>135595</b> para descontarlo en renta. "
                "En compras que van al gasto, el IVA es descontable (240810).</p>")
    s.campos(p1, [
        s.f("c_iva_furg", "IVA de la furgoneta", "sel", "Impuesto descontable (no es costo)", opciones=op_cls),
        s.f("c_matricula", "Matrícula de la furgoneta", "sel", "Costo de la PPYE", opciones=op_cls),
        s.f("c_soat", "SOAT de un año", "sel", "Gasto pagado por anticipado", opciones=op_cls),
        s.f("c_inst", "Instalación de los equipos de cómputo", "sel", "Costo de la PPYE", opciones=op_cls),
        s.f("c_iva_comp", "IVA de los equipos de cómputo", "sel", "Costo de la PPYE", opciones=op_cls),
        s.f("c_flete", "Flete de los muebles", "sel", "Costo de la PPYE", opciones=op_cls),
        s.f("c_sillas", "Las 2 sillas", "sel", "Gasto del periodo", opciones=op_cls),
    ])
    p2 = s.paso("2. Impuestos y valor a pagar a cada proveedor",
                "<p><b>IVA</b> = base × 19 %. <b>Retención</b> = base de los bienes × tarifa (vehículos 1 %, compras 2,5 %; solo si la base llega a 27 UVT = $1.414.000).</p>"
                "<p><b>Valor a pagar al proveedor</b> = base + IVA − retención. La retención no la pagamos al proveedor: la consignamos a la DIAN.</p>")
    s.campos(p2, [
        s.f("iva_f", "IVA de la furgoneta", "pesos", iva_f),
        s.f("ret_f", "Retención de la furgoneta (1 %)", "pesos", ret_f),
        s.f("prov_f", "Por pagar a Autos del Sur S.A.", "pesos", prov_f),
        s.f("iva_c", "IVA de los equipos de cómputo (bienes + instalación)", "pesos", iva_c),
        s.f("ret_c", "Retención de los equipos (2,5 % de los bienes)", "pesos", ret_c),
        s.f("prov_c", "Por pagar a Tecnología Total S.A.S.", "pesos", costo_c - ret_c),
        s.f("iva_m", "IVA de los muebles", "pesos", iva_m),
        s.f("ret_m", "Retención de los muebles", "pesos", ret_m),
        s.f("prov_m", "Por pagar a Muebles y Oficinas S.A.S.", "pesos", mueb + iva_m - ret_m),
        s.f("iva_s", "IVA de las 2 sillas (descontable)", "pesos", iva_s),
    ])
    p3 = s.paso("3. Costo inicial de cada activo",
                "<p>Costo = precio + impuestos no recuperables (IVA al costo cuando la política lo dice) + todo lo necesario para dejarlo listo (matrícula, instalación, flete). "
                "No suman: el SOAT (es anticipado), el IVA que va a 135595 ni las sillas (van al gasto).</p>")
    s.campos(p3, [
        s.f("costo_f", "Furgoneta TRX-915 (154008)", "pesos", costo_f),
        s.f("costo_c", "Computadores e impresora (152805)", "pesos", costo_c),
        s.f("costo_m", "Escritorios y archivadores (152405)", "pesos", costo_m),
        s.f("costo_t", "Total PPYE reconocida", "pesos", costo_f + costo_c + costo_m),
    ])
    p4 = s.paso("4. Asientos en el libro diario",
                "<p>Escriba el código de la cuenta (puede buscarla por nombre) y el valor en Débito o en Crédito. Revise que las <b>sumas sean iguales</b>.</p>"
                "<p>Pistas: el activo va al débito por su costo; el IVA descontable al débito; la retención y el proveedor al crédito; los pagos por banco acreditan 111005.</p>")
    s.asiento(p4, "a_fv20931", "02/11/2026", "FV-20931", "Compra a crédito de la furgoneta TRX-915",
              [("154008", furg, 0), ("135595", iva_f, 0), ("236540", 0, ret_f), ("220505", 0, prov_f)])
    s.asiento(p4, "a_ce201", "02/11/2026", "CE-201", "Matrícula y SOAT de la furgoneta",
              [("154008", matr, 0), ("170520", soat, 0), ("111005", 0, matr + soat)])
    s.asiento(p4, "a_fctt450", "03/11/2026", "FC-TT-450", "Compra a crédito de equipos de cómputo",
              [("152805", costo_c, 0), ("236540", 0, ret_c), ("220505", 0, costo_c - ret_c)])
    s.asiento(p4, "a_fm1180", "03/11/2026", "FM-1180", "Compra a crédito de escritorios y archivadores",
              [("152405", mueb + iva_m, 0), ("236540", 0, ret_m), ("220505", 0, mueb + iva_m - ret_m)])
    s.asiento(p4, "a_ce202", "03/11/2026", "CE-202", "Flete de los muebles hasta la oficina",
              [("152405", flete, 0), ("111005", 0, flete)])
    s.asiento(p4, "a_ce203", "03/11/2026", "CE-203", "Compra de contado de 2 sillas (gasto por cuantía)",
              [("519595", 2 * silla, 0), ("240810", iva_s, 0), ("111005", 0, 2 * silla + iva_s)])
    p5 = s.paso("5. Evidencia del Grupo Colaborativo",
                "<p>Escriban la hoja de vida de los 3 activos (costo, ubicación, responsable, soporte) en la plantilla del expediente. Aquí respondan el boleto de salida.</p>")
    s.texto(p5, "t_boleto", "Boleto de salida: ¿por qué la matrícula sí es costo y el SOAT no? (citen la norma)")
    s.evidencia("Asientos de compra en el libro diario y hoja de vida con los 3 activos (costo, ubicación, responsable, soporte).",
                "Producto", "Lista de chequeo", "Costo correcto de cada activo; IVA tratado según la política; SOAT fuera del costo; sillas al gasto; sumas iguales.")
    s.evidencia("Boleto de salida individual: ¿por qué la matrícula sí es costo y el SOAT no?", "Conocimiento", "Boleto de salida",
                "Responde citando 17.10 (costos necesarios para dejar el activo listo).")
    return s


FURG_COSTO, FURG_RES, FURG_VIDA = 71_200_000, 13_600_000, 8
KM = [60_000, 58_000, 55_000, 52_000, 50_000, 45_000, 42_000, 38_000]
COMP_COSTO, MUEB_COSTO, MUEB_RES = 8_568_000, 6_000_000, 600_000
LIC_COSTO, LIC_MESES = 5_400_000, 36


def tabla_lr(costo, res, n):
    dep = (costo - res) / n
    out, vl, ac = [], costo, 0
    for i in range(n):
        d = r(dep) if i < n - 1 else (vl - res)
        ac += d; out.append((vl, d, ac, vl - d)); vl -= d
    return out


def tabla_up(costo, res, unidades):
    tarifa = (costo - res) / sum(unidades)
    out, vl, ac = [], costo, 0
    for i, u in enumerate(unidades):
        d = r(u * tarifa) if i < len(unidades) - 1 else (vl - res)
        ac += d; out.append((vl, d, ac, vl - d)); vl -= d
    return out


def tabla_sd(costo, res, n):
    suma = n * (n + 1) // 2
    out, vl, ac = [], costo, 0
    for i in range(n):
        d = r((costo - res) * (n - i) / suma) if i < n - 1 else (vl - res)
        ac += d; out.append((vl, d, ac, vl - d)); vl -= d
    return out


def tabla_dec(costo, res, n, tasa):
    out, vl, ac = [], costo, 0
    for i in range(n):
        d = r(vl * tasa) if i < n - 1 else (vl - res)
        if vl - d < res:
            d = vl - res
        ac += d; out.append((vl, d, ac, vl - d)); vl -= d
    return out


def s2():
    s = Sesion(2, "Depreciación de la PPYE: los cuatro métodos", "A",
               "Calcular la depreciación de un activo por los cuatro métodos, comparar su efecto en los resultados y justificar el método que escoge la política contable.",
               "Línea recta, unidades de producción, suma de los dígitos de los años y saldos decrecientes (tasa fija). Importe depreciable = costo − valor residual.",
               "Excel (hoja de vida y ficha del activo)", "NIIF Pymes 17.16 a 17.23 · Fierro y Fierro, pp. 316-330",
               "<p><b>Furgoneta TRX-915</b>: costo $71.200.000, valor residual $13.600.000, vida útil 8 años o 400.000 km. "
               "Recorrido esperado por año (km): 60.000, 58.000, 55.000, 52.000, 50.000, 45.000, 42.000, 38.000.</p>"
               "<p>Elabore la tabla de depreciación anual por los cuatro métodos. Luego calcule la depreciación de noviembre de 2026 de los tres activos de la sesión 1 con la política (línea recta) y registre el asiento. "
               "Pregunta adicional: si en noviembre la furgoneta recorrió 4.800 km, ¿cuánto sería la depreciación del mes por unidades de producción?</p>"
               "<p>Datos de la sesión 1: computadores $8.568.000, 5 años, sin residual · muebles $6.000.000, 10 años, residual $600.000. La furgoneta la usa el área comercial (gasto de ventas 5260); los demás son de administración (5160).</p>")
    imp = FURG_COSTO - FURG_RES
    tasa = 1 - (FURG_RES / FURG_COSTO) ** (1 / FURG_VIDA)
    tasa_r = round(tasa * 100, 2)
    p1 = s.paso("1. Datos base de cada método",
                "<ul><li><b>Importe depreciable</b> = costo − valor residual.</li>"
                "<li><b>Unidades de producción</b>: tarifa por km = importe depreciable ÷ km totales.</li>"
                "<li><b>Suma de dígitos</b>: 1 + 2 + … + n (o n × (n + 1) ÷ 2).</li>"
                "<li><b>Saldos decrecientes</b>: tasa = 1 − (residual ÷ costo)<sup>1/n</sup>. En la calculadora: (13.600.000 ÷ 71.200.000) elevado a 0,125. Escriba la tasa en % con 2 decimales.</li></ul>")
    s.campos(p1, [
        s.f("imp", "Importe depreciable", "pesos", imp),
        s.f("lr_anual", "Línea recta: depreciación anual", "pesos", imp / FURG_VIDA),
        s.f("lr_mes", "Línea recta: depreciación mensual", "pesos", imp / FURG_VIDA / 12),
        s.f("up_tarifa", "Unidades de producción: tarifa por km", "dec", imp / sum(KM)),
        s.f("sd_suma", "Suma de los dígitos (n = 8)", "num", 36),
        s.f("sdec_tasa", "Saldos decrecientes: tasa anual (%)", "pct", tasa_r),
    ])
    metodos = [
        ("lr", "Línea recta", tabla_lr(FURG_COSTO, FURG_RES, 8),
         "<p>La depreciación es igual todos los años. Valor en libros final = valor en libros inicial − depreciación del año. El año 8 debe terminar exactamente en el residual ($13.600.000).</p>"),
        ("up", "Unidades de producción", tabla_up(FURG_COSTO, FURG_RES, KM),
         "<p>Depreciación del año = km del año × tarifa por km. Como los km cambian, la cuota cambia.</p>"),
        ("sd", "Suma de los dígitos de los años", tabla_sd(FURG_COSTO, FURG_RES, 8),
         "<p>Año 1 = importe depreciable × 8/36; año 2 × 7/36; … año 8 × 1/36. Siempre sobre el importe depreciable, no sobre el valor en libros.</p>"),
        ("dec", f"Saldos decrecientes (tasa {fm(tasa_r, 2)} %)", tabla_dec(FURG_COSTO, FURG_RES, 8, tasa_r / 100),
         f"<p>Depreciación del año = valor en libros al inicio del año × {fm(tasa_r, 2)} % (use la tasa redondeada a 2 decimales y redondee cada cuota al peso). "
         "En el <b>último año</b> no use la tasa: deprecie lo que falte para dejar el valor en libros en el residual.</p>"),
    ]
    for pref, nombre, filas, ins in metodos:
        pp = s.paso(f"{len(s.d['pasos']) + 1}. Tabla: {nombre}", ins)
        out = []
        for i, (vli, d, ac, vlf) in enumerate(filas, 1):
            fila = [str(i)]
            if pref == "up":
                fila.append(fm(KM[i - 1]))
            if pref == "sd":
                fila.append(f"{9 - i}/36")
            fila += [fm(vli) if i == 1 else "",
                     {"k": s.f(f"{pref}_d{i}", f"{nombre} · depreciación año {i}", "pesos", d)},
                     {"k": s.f(f"{pref}_f{i}", f"{nombre} · valor en libros final año {i}", "pesos", vlf)}]
            out.append(fila)
        cols = ["Año"] + (["Km"] if pref == "up" else []) + (["Fracción"] if pref == "sd" else []) + ["VL inicial", "Depreciación del año", "Valor en libros final"]
        s.tabla(pp, nombre, cols, out)
    lr, up, sd, dc = (m[2] for m in metodos)
    p6 = s.paso("6. Compare el año 1",
                "<p>Mire la depreciación del año 1 en las cuatro tablas. Los métodos acelerados (suma de dígitos y saldos decrecientes) cargan más gasto al principio.</p>")
    s.campos(p6, [s.f("mayor_a1", "¿Qué método da la mayor depreciación en el año 1?", "sel", "Saldos decrecientes",
                      opciones=["Línea recta", "Unidades de producción", "Suma de dígitos", "Saldos decrecientes"])])
    cuota_f = r(imp / 96); cuota_c = r(COMP_COSTO / 60); cuota_m = r((MUEB_COSTO - MUEB_RES) / 120)
    p7 = s.paso("7. Depreciación de noviembre (política: línea recta) y asiento",
                "<p>Cuota mensual = (costo − residual) ÷ vida útil en <b>meses</b>. La furgoneta se deprecia por gasto de ventas (526035); computadores (516020) y muebles (516015) por gasto de administración. "
                "La contrapartida es la depreciación acumulada de cada grupo (1592).</p>")
    s.campos(p7, [
        s.f("nov_f", "Cuota de noviembre: furgoneta", "pesos", cuota_f),
        s.f("nov_c", "Cuota de noviembre: computadores", "pesos", cuota_c),
        s.f("nov_m", "Cuota de noviembre: muebles", "pesos", cuota_m),
        s.f("nov_up", "Furgoneta por unidades de producción con 4.800 km", "pesos", 4800 * imp / sum(KM)),
    ])
    s.asiento(p7, "a_cc301", "30/11/2026", "CC-301", "Depreciación de noviembre de 2026 (línea recta)",
              [("526035", cuota_f, 0), ("516020", cuota_c, 0), ("516015", cuota_m, 0),
               ("159235", 0, cuota_f), ("159220", 0, cuota_c), ("159215", 0, cuota_m)])
    p8 = s.paso("8. Evidencia del Grupo Colaborativo", "<p>Escriban un párrafo argumentado. Relacionen el método con el patrón de uso del activo (17.22) y con la uniformidad de la política (10.7).</p>")
    s.texto(p8, "t_parrafo", "¿Qué método refleja mejor el desgaste de la furgoneta y por qué la política escoge línea recta?", 6)
    s.evidencia("Tablas de los 4 métodos, cuadro comparativo y asiento de depreciación de noviembre.", "Producto", "Lista de chequeo",
                "Importe depreciable correcto; cada tabla termina en el valor residual; tasa de saldos decrecientes bien calculada; asiento con la cuenta de gasto según el área.")
    s.evidencia("Párrafo del GC: ¿qué método refleja mejor el desgaste de la furgoneta y por qué la política escoge línea recta?", "Desempeño",
                "Rúbrica de argumentación", "Relaciona el método con el patrón de uso (17.22) y la uniformidad de la política (10.7).")
    s.extra = dict(lr=lr, up=up, sd=sd, dec=dc, tasa=tasa)
    return s


def s3():
    s = Sesion(3, "El intangible: la licencia de software contable", "A",
               "Reconocer una licencia de software como activo intangible, determinar su vida útil y calcular su amortización mensual.",
               "Amortización en línea recta durante el plazo de la licencia, sin valor residual (Sección 18). Antes se llamaba «cargo diferido» (171016); hoy es intangible.",
               "Excel + Siigo", "NIIF Pymes 18.2, 18.4, 18.18 a 18.22",
               "<p>El 1 de noviembre de 2026 la firma compra una licencia de software contable en la nube por 3 años (FS-7741), $5.400.000, pagada por transferencia. "
               "El servicio de computación en la nube está excluido de IVA. Además paga $600.000 por capacitar a los auxiliares en el programa.</p>"
               "<p>Registre la compra, calcule la amortización mensual, elabore la tabla de amortización por años y registre la amortización de noviembre.</p>")
    cuota = LIC_COSTO / LIC_MESES
    p1 = s.paso("1. Reconocimiento",
                "<p>Un intangible se reconoce si es <b>identificable</b>, la empresa lo <b>controla</b> y espera <b>beneficios futuros</b> (18.2). "
                "La capacitación del personal no se capitaliza: es gasto del periodo (18.15). La cuenta de la licencia es 163505; su amortización acumulada, 169840.</p>")
    s.campos(p1, [
        s.f("cls_lic", "La licencia de 3 años es…", "sel", "Activo intangible (163505)",
            opciones=["Activo intangible (163505)", "Cargo diferido (171016)", "Gasto del periodo", "PPYE (152805)"]),
        s.f("cls_cap", "La capacitación de $600.000 es…", "sel", "Gasto del periodo",
            opciones=["Mayor valor de la licencia", "Gasto del periodo", "Gasto pagado por anticipado"]),
        s.f("lic_costo", "Costo de la licencia", "pesos", LIC_COSTO),
    ])
    p2 = s.paso("2. Vida útil y cuota mensual", "<p>La vida útil es el plazo de la licencia en <b>meses</b>. Cuota mensual = costo ÷ meses (sin residual).</p>")
    s.campos(p2, [s.f("lic_meses", "Vida útil (meses)", "num", LIC_MESES), s.f("lic_cuota", "Amortización mensual", "pesos", cuota)])
    p3 = s.paso("3. Tabla de amortización por años",
                "<p>Cuente los meses de cada año desde noviembre de 2026: 2026 tiene 2 meses (nov y dic), 2027 y 2028 tienen 12, y 2029 los que faltan para llegar a 36. "
                "Amortización del año = meses × cuota. El valor en libros final de 2029 debe ser $0.</p>")
    meses = [2, 12, 12, 10]
    vl, ac, filas = LIC_COSTO, 0, []
    for i, (an, m) in enumerate(zip([2026, 2027, 2028, 2029], meses)):
        a = r(m * cuota); ac += a
        filas.append([str(an), {"k": s.f(f"am_m{an}", f"Meses de {an}", "num", m)}, fm(vl) if i == 0 else "",
                      {"k": s.f(f"am_a{an}", f"Amortización {an}", "pesos", a)},
                      {"k": s.f(f"am_ac{an}", f"Acumulada {an}", "pesos", ac)},
                      {"k": s.f(f"am_vl{an}", f"Valor en libros final {an}", "pesos", vl - a)}])
        vl -= a
    s.tabla(p3, "Tabla de amortización de la licencia", ["Año", "Meses", "VL inicial", "Amortización del año", "Amortización acumulada", "Valor en libros final"], filas)
    p4 = s.paso("4. Asientos", "<p>La compra: licencia al débito contra bancos. La amortización de noviembre: gasto 516510 contra 169840 (no 169835, que es de derechos).</p>")
    s.asiento(p4, "a_fs7741", "01/11/2026", "FS-7741", "Compra de la licencia de software contable en la nube (3 años)",
              [("163505", LIC_COSTO, 0), ("111005", 0, LIC_COSTO)])
    s.asiento(p4, "a_cc302", "30/11/2026", "CC-302", "Amortización de noviembre de la licencia",
              [("516510", cuota, 0), ("169840", 0, cuota)])
    p5 = s.paso("5. Evidencia del Grupo Colaborativo", "<p>Completen la ficha INT-001 en la hoja de vida del expediente.</p>")
    s.texto(p5, "t_boleto", "Boleto de salida: diferencia entre el antiguo cargo diferido y el intangible de la Sección 18.")
    s.evidencia("Ficha del intangible INT-001 en la hoja de vida y los dos asientos.", "Producto", "Lista de chequeo",
                "Licencia en 163505; capacitación fuera del costo; cuota de $150.000; amortización contra 169840 (no 169835).")
    s.evidencia("Boleto de salida: diferencia entre el antiguo cargo diferido y el intangible.", "Conocimiento", "Boleto de salida",
                "Explica que hoy solo se reconoce si cumple la definición de intangible y que se amortiza en su vida útil.")
    return s


def s4():
    s = Sesion(4, "Novedades de los activos: mantenimiento, mejora, cambio de estimación y venta", "A",
               "Distinguir un mantenimiento (gasto) de una mejora (mayor valor del activo), recalcular la depreciación por un cambio de estimación y registrar la venta y baja de un activo con su utilidad o pérdida.",
               "Línea recta con cambio de estimación hacia adelante (17.19); baja en cuentas (17.27 a 17.30).",
               "Excel (hoja «Novedades»)", "NIIF Pymes 17.6, 17.19, 17.27 a 17.30 · Fierro y Fierro, pp. 331-360",
               "<p>Suponga que ya pasaron dos años. Registre estas novedades:</p><ol>"
               "<li><b>15/03/2028 (CE-640)</b>: mantenimiento preventivo de la furgoneta (frenos, aceite, alineación) por $1.400.000 + IVA, pagado por banco (Taller Automotriz El Piñón).</li>"
               "<li><b>31/10/2028 (FE-3088)</b>: la firma vende a crédito los 3 equipos de cómputo (PPE-002: 2 computadores y la impresora) a Juan Carlos Pérez Rojas por $4.000.000 + IVA. La depreciación está registrada hasta octubre de 2028 (24 meses).</li>"
               "<li><b>01/11/2028 (FV-1520)</b>: a la furgoneta, que lleva 24 meses depreciados, se le instala una caja refrigerada por $9.600.000 + IVA, a crédito (Carrocerías Frío S.A.S., retención 2,5 %). "
               "Con la mejora, la vida útil restante pasa de 72 a 96 meses y el residual a $15.000.000. Calcule la nueva cuota mensual y registre la depreciación de noviembre de 2028 (CC-1128).</li></ol>"
               "<p>Recuerde: computadores $8.568.000 con cuota de $142.800; furgoneta $71.200.000 con cuota de $600.000.</p>")
    mant = 1_400_000; iva_mant = r(mant * IVA)
    ac_c = 24 * 142_800; vl_c = COMP_COSTO - ac_c; precio = 4_000_000; iva_v = r(precio * IVA); perd = vl_c - precio
    mej = 9_600_000; iva_mej = r(mej * IVA); ret_mej = r(mej * RET_COMPRAS)
    ac_f = 24 * 600_000; vl_f = FURG_COSTO - ac_f; base = vl_f + mej; cuota = (base - 15_000_000) / 96
    p1 = s.paso("1. Mantenimiento de la furgoneta",
                "<p>Un <b>mantenimiento</b> conserva el activo en su estado (no aumenta capacidad ni vida útil): es gasto (17.6). Como la furgoneta es del área comercial, va a 524540. Su IVA es descontable (240810).</p>")
    s.campos(p1, [s.f("cls_mant", "El mantenimiento es…", "sel", "Gasto del periodo", opciones=["Gasto del periodo", "Mayor valor del activo"]),
                  s.f("iva_mant", "IVA descontable del mantenimiento", "pesos", iva_mant)])
    s.asiento(p1, "a_ce640", "15/03/2028", "CE-640", "Mantenimiento preventivo de la furgoneta",
              [("524540", mant, 0), ("240810", iva_mant, 0), ("111005", 0, mant + iva_mant)])
    p2 = s.paso("2. Venta y baja de los equipos de cómputo",
                "<p>Depreciación acumulada = meses × cuota. Valor en libros = costo − acumulada. Resultado = precio de venta − valor en libros: si es positivo es <b>utilidad</b> (4250), si es negativo es <b>pérdida</b> (531015).</p>"
                "<p>En el asiento se cancelan el costo (crédito 152805) y la acumulada (débito 159220); el cliente paga precio + IVA.</p>")
    s.campos(p2, [
        s.f("v_ac", "Depreciación acumulada a oct-2028", "pesos", ac_c),
        s.f("v_vl", "Valor en libros de los equipos", "pesos", vl_c),
        s.f("v_tipo", "La venta genera…", "sel", "Pérdida", opciones=["Utilidad", "Pérdida"]),
        s.f("v_res", "Valor de la utilidad o pérdida", "pesos", abs(perd)),
    ])
    s.asiento(p2, "a_fe3088", "31/10/2028", "FE-3088", "Venta a crédito de los equipos de cómputo usados (baja del activo)",
              [("130505", precio + iva_v, 0), ("159220", ac_c, 0), ("531015", perd, 0), ("152805", 0, COMP_COSTO), ("240805", 0, iva_v)])
    p3 = s.paso("3. Mejora de la furgoneta",
                "<p>Una <b>mejora</b> aumenta la capacidad o la vida útil: se suma al costo (154008). Su IVA va a 135595, igual que el de la furgoneta. "
                "Nueva base a depreciar = valor en libros a octubre de 2028 + mejora.</p>")
    s.campos(p3, [
        s.f("cls_mej", "La caja refrigerada es…", "sel", "Mayor valor del activo", opciones=["Gasto del periodo", "Mayor valor del activo"]),
        s.f("m_iva", "IVA de la mejora (135595)", "pesos", iva_mej),
        s.f("m_ret", "Retención de la mejora", "pesos", ret_mej),
        s.f("m_prov", "Por pagar a Carrocerías Frío S.A.S.", "pesos", mej + iva_mej - ret_mej),
        s.f("m_ac", "Depreciación acumulada de la furgoneta a oct-2028", "pesos", ac_f),
        s.f("m_vl", "Valor en libros de la furgoneta a oct-2028", "pesos", vl_f),
        s.f("m_base", "Nueva base (valor en libros + mejora)", "pesos", base),
    ])
    s.asiento(p3, "a_fv1520", "01/11/2028", "FV-1520", "Mejora: instalación de caja refrigerada en la furgoneta",
              [("154008", mej, 0), ("135595", iva_mej, 0), ("236540", 0, ret_mej), ("220505", 0, mej + iva_mej - ret_mej)])
    p4 = s.paso("4. Cambio de estimación: nueva cuota",
                "<p>El cambio de estimación es <b>hacia adelante</b> (17.19): no se toca lo ya depreciado. Nueva cuota = (nueva base − nuevo residual) ÷ nueva vida restante en meses. Redondee al peso.</p>")
    s.campos(p4, [s.f("m_cuota", "Nueva cuota mensual", "pesos", cuota)])
    s.asiento(p4, "a_cc1128", "30/11/2028", "CC-1128", "Depreciación de la furgoneta con la nueva estimación",
              [("526035", cuota, 0), ("159235", 0, cuota)])
    p5 = s.paso("5. Evidencia del Grupo Colaborativo", "<p>Preparen el caso oral.</p>")
    s.texto(p5, "t_caso", "Caso oral: ¿qué pasa si la mejora se hubiera registrado como gasto?")
    s.evidencia("Hoja «Novedades» con las 3 novedades y sus asientos; ficha de la furgoneta con la cuota recalculada.", "Producto", "Lista de chequeo",
                "Clasifica bien mantenimiento y mejora; utilidad o pérdida bien calculada; nueva cuota sin reexpresar meses anteriores.")
    s.evidencia("Caso oral: «¿Qué pasa si la mejora se hubiera registrado como gasto?»", "Desempeño", "Lista de verificación oral",
                "Identifica la subvaloración del activo y la sobrevaloración del gasto.")
    return s


def s5():
    s = Sesion(5, "Corte 1: hoja de vida de los activos y activos fijos en Siigo", "A",
               "Consolidar la hoja de vida de la PPYE y el intangible al corte de noviembre, crear los activos en Siigo y comprobar que la depreciación automática coincide con el Excel.",
               "Línea recta mensual (política) y cierre de mes: depreciación y amortización.",
               "Excel + Siigo (módulo de activos fijos)", "NIIF Pymes 17.31 y 18.27",
               "<p>Con los datos de las sesiones 1 a 3, complete la hoja de vida al 30 de noviembre de 2026, cree los 4 activos en Siigo, ejecute la depreciación y amortización del mes y compare los resultados.</p>")
    act = [("PPE-001", "Furgoneta de reparto", "154008", FURG_COSTO, FURG_RES, 96),
           ("PPE-002", "Equipos de cómputo (2 computadores e impresora)", "152805", COMP_COSTO, 0, 60),
           ("PPE-003", "Escritorios y archivadores", "152405", MUEB_COSTO, MUEB_RES, 120),
           ("INT-001", "Licencia de software contable en la nube (3 años)", "163505", LIC_COSTO, 0, 36)]
    p1 = s.paso("1. Hoja de vida al 30 de noviembre de 2026",
                "<p>Cuota mensual = (costo − residual) ÷ vida útil en meses. Meses al corte = 1 (noviembre). Acumulado = cuota × meses. Valor en libros = costo − acumulado.</p>")
    filas, tc, tq, ta, tv = [], 0, 0, 0, 0
    for cod, nom, cta, c, res, m in act:
        q = r((c - res) / m)
        filas.append([cod, nom, cta, fm(c), fm(res), str(m),
                      {"k": s.f(f"hv_q_{cod}", f"{cod} · cuota mensual", "pesos", q)},
                      {"k": s.f(f"hv_a_{cod}", f"{cod} · acumulado al 30-nov", "pesos", q)},
                      {"k": s.f(f"hv_v_{cod}", f"{cod} · valor en libros", "pesos", c - q)}])
        tc += c; tq += q; ta += q; tv += c - q
    filas.append(["", "Totales", "", {"k": s.f("hv_tc", "Total costo", "pesos", tc)}, "", "",
                  {"k": s.f("hv_tq", "Total cuotas", "pesos", tq)}, {"k": s.f("hv_ta", "Total acumulado", "pesos", ta)},
                  {"k": s.f("hv_tv", "Total valor en libros", "pesos", tv)}])
    s.tabla(p1, "Hoja de vida de los activos", ["Código", "Activo", "Cuenta", "Costo", "Residual", "Vida (meses)", "Cuota mensual", "Acumulado al 30-nov", "Valor en libros"], filas)
    p2 = s.paso("2. Asiento de cierre de noviembre",
                "<p>Un solo comprobante con la depreciación de los 3 activos y la amortización de la licencia. Gasto de ventas para la furgoneta, de administración para los demás.</p>")
    s.asiento(p2, "a_cierre", "30/11/2026", "CC-301/302", "Cierre de noviembre: depreciación y amortización",
              [("526035", 600_000, 0), ("516020", 142_800, 0), ("516015", 45_000, 0), ("516510", 150_000, 0),
               ("159235", 0, 600_000), ("159220", 0, 142_800), ("159215", 0, 45_000), ("169840", 0, 150_000)])
    p3 = s.paso("3. Siigo y evidencia",
                "<p>En Siigo: creen el grupo de activos con sus cuentas (activo, acumulada, gasto) y la ficha de cada activo con costo, fecha, vida útil y residual; ejecuten el proceso de depreciación del mes. Las cuotas deben ser iguales a las de esta hoja.</p>")
    s.campos(p3, [s.f("siigo_ok", "¿Las cuotas de Siigo coinciden con las de la hoja de vida?", "sel", "Sí", opciones=SEL_SINO)])
    s.texto(p3, "t_obs", "Observaciones del GC sobre la comparación con Siigo (si algo no coincidió, ¿qué era?)")
    s.evidencia("Entrega parcial 1: hoja de vida con la PPYE y el intangible (costo, residual, vida útil, método, cuota, acumulado, valor en libros, ubicación, responsable, soporte).",
                "Producto", "Lista de chequeo del expediente", "Semáforo en verde; 4 activos completos; totales iguales a la tabla de la solución.")
    s.evidencia("Reporte de activos fijos de Siigo con la depreciación de noviembre.", "Desempeño", "Lista de verificación en Siigo",
                "Las cuotas de Siigo coinciden con el Excel; el comprobante de depreciación queda contabilizado.")
    return s


# --------------------------------------------------------------------------- BLOQUE B (inventarios)
P04_MOVS = [dict(fecha="04-nov", doc="FC-3310", tipo="E", cant=12, cu=262_000),
            dict(fecha="09-nov", doc="FE-2101", tipo="S", cant=15, precio=390_000),
            dict(fecha="13-nov", doc="FC-3352", tipo="E", cant=10, cu=270_000),
            dict(fecha="20-nov", doc="FE-2102", tipo="S", cant=9, precio=395_000)]


def p04_completo():
    k = kardex(8, 2_000_000, P04_MOVS)
    cu_fe2102 = k[4]["sal_cu"]
    movs = P04_MOVS + [dict(fecha="23-nov", doc="NC-V-015", tipo="DV", cant=2, cu=cu_fe2102),
                       dict(fecha="26-nov", doc="NC-C-088", tipo="DC", cant=1, cu=270_000)]
    return kardex(8, 2_000_000, movs)


def compra(base, ret=True):
    iva = r(base * IVA)
    rt = r(base * RET_COMPRAS) if ret and base >= BASE_RET else 0
    return iva, rt, base + iva - rt


NOTA_PROM = ("<p class='aviso'>El promedio se escribe con 2 decimales, pero cada salida se calcula con el valor exacto (saldo ÷ cantidad) y se redondea al peso. "
             "Así el saldo del kárdex siempre es igual a la cuenta 143505.</p>")
INS_KARDEX = ("<ul><li><b>Entrada</b>: total = cantidad × costo unitario sin IVA. Nuevo saldo = saldo anterior + entrada; <b>promedio = saldo total ÷ saldo cantidad</b>.</li>"
              "<li><b>Salida</b>: sale al promedio vigente (el último calculado). Total = cantidad × promedio exacto, redondeado al peso. El promedio no cambia con una salida.</li>"
              "<li>El precio de venta <b>no</b> entra al kárdex: el kárdex va siempre al costo.</li></ul>")


def s6():
    s = Sesion(6, "Kárdex por promedio ponderado y el doble asiento de la venta", "B",
               "Elaborar el kárdex de un producto por promedio ponderado y registrar las compras y ventas a crédito, incluido el costo de ventas.",
               "Promedio ponderado (13.18) en sistema permanente.", "Excel (plantilla del expediente)", "NIIF Pymes 13.1, 13.4, 13.18 · Fierro y Fierro, pp. 225-240",
               "<p><b>Impresora térmica POS (P04)</b>. Saldo inicial 1-nov: 8 u a $250.000. Proveedor: POS Tecnología S.A.S. Elabore el kárdex y los asientos (IVA 19 %, retención 2,5 % en compras desde $1.414.000).</p>"
               + tabla_datos(["Fecha", "Documento", "Operación", "Tercero", "Cantidad", "Valor unitario sin IVA"], [
                   ["04/11/2026", "FC-3310", "Compra a crédito", "POS Tecnología S.A.S.", "12", "$262.000"],
                   ["09/11/2026", "FE-2101", "Venta a crédito", "Juan Carlos Pérez Rojas", "15", "$390.000"],
                   ["13/11/2026", "FC-3352", "Compra a crédito", "POS Tecnología S.A.S.", "10", "$270.000"],
                   ["20/11/2026", "FE-2102", "Venta a crédito", "Constructora Horizonte S.A.S.", "9", "$395.000"]]))
    k = kardex(8, 2_000_000, P04_MOVS)
    p1 = s.paso("1. Kárdex P04 por promedio ponderado", INS_KARDEX + NOTA_PROM)
    s.kardex_tabla(p1, "k4", "Kárdex P04 · promedio ponderado", k)
    ventas = 15 * 390_000 + 9 * 395_000
    costo = k[2]["sal_total"] + k[4]["sal_total"]
    p2 = s.paso("2. Resultado de las ventas", "<p>Ventas = cantidad × precio de venta (sin IVA). Costo de ventas = suma de las salidas del kárdex. Utilidad bruta = ventas − costo.</p>")
    s.campos(p2, [s.f("ventas", "Ventas del mes (sin IVA)", "pesos", ventas), s.f("costo", "Costo de ventas", "pesos", costo),
                  s.f("ub", "Utilidad bruta", "pesos", ventas - costo)])
    p3 = s.paso("3. Asientos de compras y ventas",
                "<p><b>Compra</b>: 143505 por el valor sin IVA, 240810 el IVA; al crédito la retención (236540) y el proveedor (220505).</p>"
                "<p><b>Venta = dos asientos en uno</b>: (1) el ingreso: cliente 130505 contra venta 413595 e IVA generado 240805; (2) el costo: 613595 contra 143505 por el valor de la salida del kárdex.</p>")
    for m, kk in ((P04_MOVS[0], k[1]), (P04_MOVS[2], k[3])):
        iva, rt, prov = compra(kk["ent_total"])
        s.asiento(p3, "a_" + m["doc"].replace("-", "").lower(), f"{m['fecha'][:2]}/11/2026", m["doc"], f"Compra a crédito - {m['cant']} impresoras POS",
                  [("143505", kk["ent_total"], 0), ("240810", iva, 0), ("236540", 0, rt), ("220505", 0, prov)])
    for m, kk in ((P04_MOVS[1], k[2]), (P04_MOVS[3], k[4])):
        v = m["cant"] * m["precio"]; iva = r(v * IVA)
        s.asiento(p3, "a_" + m["doc"].replace("-", "").lower(), f"{m['fecha'][:2]}/11/2026", m["doc"], f"Venta a crédito - {m['cant']} impresoras POS",
                  [("130505", v + iva, 0), ("413595", 0, v), ("240805", 0, iva), ("613595", kk["sal_total"], 0), ("143505", 0, kk["sal_total"])])
    # orden cronológico en la clave
    s.asientos.sort(key=lambda a: a["fecha"])
    p4 = s.paso("4. Evidencia del Grupo Colaborativo", "")
    s.texto(p4, "t_boleto", "Boleto de salida: ¿por qué la venta tiene dos partes?")
    s.evidencia("Kárdex P04 y 4 asientos en la plantilla, con el diario en sumas iguales.", "Producto", "Lista de chequeo",
                "Saldo final 6 u por $1.594.400; IVA fuera del costo; retención solo cuando la base supera 27 UVT; costo de ventas registrado en cada venta.")
    s.evidencia("Boleto de salida: ¿por qué la venta tiene dos partes?", "Conocimiento", "Boleto de salida", "Distingue ingreso (precio de venta) y costo (promedio del kárdex).")
    return s


P01_COMPRA = dict(cant=200, cu=30_000, desc=0.05, flete=114_000)


def p01_kardex(con_faltante=False):
    b = P01_COMPRA["cant"] * P01_COMPRA["cu"]; base = b - r(b * P01_COMPRA["desc"])
    movs = [dict(fecha="05-nov", doc="FC-1877", tipo="E", cant=200, total=base + P01_COMPRA["flete"]),
            dict(fecha="10-nov", doc="FE-2103", tipo="S", cant=150)]
    if con_faltante:
        movs.append(dict(fecha="30-nov", doc="AJ-001", tipo="S", cant=2))
    return kardex(120, 3_420_000, movs)


def s7():
    s = Sesion(7, "Costo de adquisición del inventario: descuento comercial, flete, IVA y retención", "B",
               "Determinar el costo de adquisición de una compra de inventario con descuento comercial y flete, y su efecto en el promedio.",
               "Promedio ponderado con costo de adquisición (13.6): precio − descuentos comerciales + fletes y otros costos para traer la mercancía.",
               "Excel + Siigo (comprobante contable)", "NIIF Pymes 13.5 a 13.7 · Fierro y Fierro, pp. 241-250",
               "<p><b>Papel térmico (P01)</b>. Saldo inicial: 120 paquetes a $28.500. El 05/11 se compran a crédito a Papeles del Valle S.A.S. (FC-1877) 200 paquetes a $30.000 con descuento comercial del 5 % en la factura, + IVA, retención 2,5 %. "
               "Ese día se paga por banco el flete a Transportes Rápidos del Centro por $114.000 (CE-205; excluido de IVA; no hay retención porque no llega a 4 UVT). "
               "El 10/11 se venden a crédito a Juan Carlos Pérez Rojas (FE-2103) 150 paquetes a $42.000 + IVA.</p>")
    bruto = 200 * 30_000; desc = r(bruto * 0.05); base = bruto - desc
    iva, rt, prov = compra(base)
    costo = base + 114_000
    k = p01_kardex()
    p1 = s.paso("1. Costo de adquisición de la compra",
                "<p>El <b>descuento comercial</b> (el que viene en la factura) se resta del precio. El IVA y la retención se calculan sobre el valor después del descuento. "
                "El <b>flete</b> para traer la mercancía se suma al costo (13.6). El IVA descontable <b>no</b> es costo.</p>")
    s.campos(p1, [s.f("bruto", "Valor bruto (200 × $30.000)", "pesos", bruto), s.f("desc", "Descuento comercial 5 %", "pesos", desc),
                  s.f("base", "Base de la compra", "pesos", base), s.f("iva", "IVA descontable", "pesos", iva), s.f("ret", "Retención 2,5 %", "pesos", rt),
                  s.f("prov", "Por pagar a Papeles del Valle", "pesos", prov), s.f("costo", "Costo de la compra (base + flete)", "pesos", costo),
                  s.f("cu", "Costo unitario de la compra", "dec", costo / 200)])
    p2 = s.paso("2. Kárdex P01", INS_KARDEX + NOTA_PROM)
    s.kardex_tabla(p2, "k1", "Kárdex P01 · promedio ponderado", k, preguntar_cu_entrada=True)
    p3 = s.paso("3. Utilidad bruta de la venta", "")
    s.campos(p3, [s.f("venta", "Venta (150 × $42.000)", "pesos", 150 * 42_000), s.f("ub", "Utilidad bruta", "pesos", 150 * 42_000 - k[2]["sal_total"])])
    p4 = s.paso("4. Asientos", "<p>La compra va por la base (después del descuento). El flete es otro asiento (CE-205) que también debita 143505. La venta lleva su doble asiento.</p>")
    s.asiento(p4, "a_fc1877", "05/11/2026", "FC-1877", "Compra a crédito de 200 paquetes de papel térmico con descuento comercial del 5 %",
              [("143505", base, 0), ("240810", iva, 0), ("236540", 0, rt), ("220505", 0, prov)])
    s.asiento(p4, "a_ce205", "05/11/2026", "CE-205", "Flete de la compra FC-1877 (transporte de carga, excluido de IVA)",
              [("143505", 114_000, 0), ("111005", 0, 114_000)])
    v = 150 * 42_000; iv = r(v * IVA); c = k[2]["sal_total"]
    s.asiento(p4, "a_fe2103", "10/11/2026", "FE-2103", "Venta a crédito de 150 paquetes de papel térmico",
              [("130505", v + iv, 0), ("413595", 0, v), ("240805", 0, iv), ("613595", c, 0), ("143505", 0, c)])
    p5 = s.paso("5. Evidencia del Grupo Colaborativo", "<p>Registren además el comprobante de la compra en Siigo.</p>")
    s.texto(p5, "t_obs", "Expliquen en sus palabras por qué el descuento se resta y el flete se suma al costo.")
    s.evidencia("Kárdex P01 con el flete capitalizado, asientos de compra, flete y venta, y la hoja de cálculo del costo unitario.", "Producto", "Lista de chequeo",
                "Descuento comercial restado; flete sumado al costo; IVA y retención fuera del costo; promedio correcto.")
    s.evidencia("Comprobante contable de la compra registrado en Siigo.", "Desempeño", "Observación directa", "Usa cuentas y terceros correctos; sumas iguales.")
    return s


def p02_kardex():
    return kardex(40, 1_800_000, [dict(fecha="10-nov", doc="FC-5520", tipo="E", cant=30, cu=47_000),
                                  dict(fecha="12-nov", doc="FE-2104", tipo="S", cant=25)])


def p03_kardex(con_compra=False):
    movs = [dict(fecha="12-nov", doc="FE-2104", tipo="S", cant=80)]
    if con_compra:
        movs.append(dict(fecha="24-nov", doc="FC-7781", tipo="E", cant=100, cu=21_000))
    return kardex(150, 3_300_000, movs)


def s8():
    s = Sesion(8, "Ventas a crédito de varios productos, cartera y proveedores", "B",
               "Registrar una venta a crédito con varios productos y retención practicada por el cliente, y controlar los saldos de clientes y proveedores.",
               "Promedio ponderado en dos kárdex a la vez (un costo por producto, un solo ingreso).", "Excel + Siigo",
               "NIIF Pymes 13.18 y Sección 11 · Fierro y Fierro, pp. 225-240",
               "<ol><li><b>10/11</b>: compra a crédito a Insumos Láser Ltda. (FC-5520) de 30 tóner (P02) a $47.000 + IVA. Saldo inicial P02: 40 u a $45.000.</li>"
               "<li><b>12/11</b>: venta a crédito a Supermercado La Economía S.A.S., agente de retención (FE-2104): 25 tóner a $68.000 y 80 combos teclado y mouse (P03, saldo inicial 150 u a $22.000) a $35.000, + IVA. El cliente nos retiene el 2,5 %.</li>"
               "<li><b>25/11</b>: el supermercado abona $3.000.000 por transferencia (RC-301).</li>"
               "<li><b>27/11</b>: se paga por banco a POS Tecnología S.A.S. la factura FC-3310 de la sesión 6 (CE-206).</li></ol>")
    k2, k3 = p02_kardex(), p03_kardex()
    base_c = 30 * 47_000; iva_c, rt_c, prov_c = compra(base_c)
    p1 = s.paso("1. Compra de tóner",
                "<p>Compare la base con 27 UVT ($1.414.000): si es menor, <b>no</b> se practica retención. Luego calcule el nuevo promedio = (saldo + compra) ÷ unidades.</p>")
    s.campos(p1, [s.f("aplica_ret", "¿Se practica retención en la FC-5520?", "sel", "No", opciones=SEL_SINO),
                  s.f("iva_c", "IVA de la compra", "pesos", iva_c), s.f("prov_c", "Por pagar a Insumos Láser", "pesos", prov_c),
                  s.f("prom_p02", "Nuevo promedio del P02", "dec", k2[1]["prom"])])
    base_v = 25 * 68_000 + 80 * 35_000; iva_v = r(base_v * IVA); ret_v = r(base_v * RET_COMPRAS); cli = base_v + iva_v - ret_v
    c2, c3 = k2[2]["sal_total"], k3[1]["sal_total"]
    p2 = s.paso("2. Venta de dos productos",
                "<p>Un solo ingreso (suma de los dos productos) y <b>dos costos</b>, uno por kárdex. La retención que nos practica el cliente es un <b>anticipo de nuestro impuesto</b> (135515) y disminuye lo que nos paga.</p>")
    s.campos(p2, [s.f("v_base", "Base de la venta", "pesos", base_v), s.f("v_iva", "IVA generado", "pesos", iva_v),
                  s.f("v_ret", "Retención que nos practican", "pesos", ret_v), s.f("v_cli", "Valor a cobrar al cliente", "pesos", cli),
                  s.f("v_c2", "Costo del tóner vendido", "pesos", c2), s.f("v_c3", "Costo de los combos vendidos", "pesos", c3),
                  s.f("v_ct", "Costo total de la venta", "pesos", c2 + c3)])
    p3 = s.paso("3. Kárdex P02 y P03", INS_KARDEX + NOTA_PROM)
    s.kardex_tabla(p3, "k2", "Kárdex P02 · promedio ponderado", k2)
    s.kardex_tabla(p3, "k3", "Kárdex P03 · promedio ponderado (hasta la sesión 8)", k3)
    p4 = s.paso("4. Cartera y proveedores",
                "<p>Saldo del cliente = lo que se le facturó − lo que abonó. Al proveedor se le paga el <b>neto</b> que quedó en 220505 (la retención ya se le descontó).</p>")
    s.campos(p4, [s.f("saldo_cli", "Saldo del Supermercado después del abono", "pesos", cli - 3_000_000),
                  s.f("pago_pos", "Valor pagado a POS Tecnología (FC-3310)", "pesos", 3_662_760)])
    p5 = s.paso("5. Asientos", "")
    s.asiento(p5, "a_fc5520", "10/11/2026", "FC-5520", "Compra a crédito de 30 tóner (base menor a 27 UVT: sin retención)",
              [("143505", base_c, 0), ("240810", iva_c, 0), ("220505", 0, prov_c)])
    s.asiento(p5, "a_fe2104", "12/11/2026", "FE-2104", "Venta a crédito de tóner y combos; el cliente nos practica retención del 2,5 %",
              [("130505", cli, 0), ("135515", ret_v, 0), ("413595", 0, base_v), ("240805", 0, iva_v), ("613595", c2 + c3, 0), ("143505", 0, c2 + c3)])
    s.asiento(p5, "a_rc301", "25/11/2026", "RC-301", "Recaudo parcial de la factura FE-2104", [("111005", 3_000_000, 0), ("130505", 0, 3_000_000)])
    s.asiento(p5, "a_ce206", "27/11/2026", "CE-206", "Pago al proveedor de la factura FC-3310", [("220505", 3_662_760, 0), ("111005", 0, 3_662_760)])
    s.evidencia("Kárdex P02 y P03, asientos y auxiliar de clientes y proveedores por tercero.", "Producto", "Lista de chequeo",
                "Un ingreso y dos costos en la venta; retención del cliente en 135515; saldo del supermercado $2.242.500; FC-3310 pagada por el neto.")
    s.evidencia("Mini prueba de 5 preguntas sobre base de retención y retención que nos practican.", "Conocimiento", "Cuestionario", "Mínimo 4 de 5 respuestas correctas.")
    return s


def s9():
    s = Sesion(9, "Devoluciones en compras y en ventas", "B",
               "Registrar devoluciones en ventas y en compras y su efecto en el kárdex, el IVA y la retención.",
               "Promedio ponderado: la devolución en venta entra al costo con que salió; la devolución en compra sale al costo de la compra.",
               "Excel + Siigo (notas crédito)", "Fierro y Fierro, pp. 251-258",
               "<p>Continúe el kárdex P04 de la sesión 6 (saldo 6 u por $1.594.400).</p><ul>"
               "<li><b>23/11 (NC-V-015)</b>: Constructora Horizonte S.A.S. devuelve 2 impresoras de la FE-2102 (precio $395.000 + IVA).</li>"
               "<li><b>26/11 (NC-C-088)</b>: la firma devuelve a POS Tecnología S.A.S. 1 impresora de la FC-3352 (costo $270.000 + IVA; a esa factura se le practicó retención del 2,5 %).</li></ul>")
    k = p04_completo()
    dv, dc = k[5], k[6]
    p1 = s.paso("1. Devolución en venta",
                "<p>Las unidades devueltas por el cliente <b>vuelven al kárdex al mismo costo con que salieron</b> en la FE-2102 (no al precio de venta). "
                "Se reversa el ingreso en 417505 (devoluciones en ventas), el IVA generado y se disminuye la cartera.</p>")
    s.campos(p1, [s.f("dv_cu", "Costo unitario con que salieron en la FE-2102", "dec", k[4]["sal_cu"]),
                  s.f("dv_costo", "Costo de las 2 unidades devueltas", "pesos", dv["ent_total"]),
                  s.f("dv_ing", "Ingreso que se reversa (417505)", "pesos", 2 * 395_000),
                  s.f("dv_iva", "IVA generado que se reversa", "pesos", r(2 * 395_000 * IVA)),
                  s.f("dv_cli", "Disminución de la cartera", "pesos", 2 * 395_000 + r(2 * 395_000 * IVA))])
    p2 = s.paso("2. Devolución en compra",
                "<p>La unidad devuelta al proveedor <b>sale al costo de la compra</b> ($270.000). Se reversa el IVA descontable y la retención proporcional; el proveedor disminuye por el neto.</p>")
    iva_d = r(270_000 * IVA); ret_d = r(270_000 * RET_COMPRAS)
    s.campos(p2, [s.f("dc_iva", "IVA descontable que se reversa", "pesos", iva_d), s.f("dc_ret", "Retención que se reversa", "pesos", ret_d),
                  s.f("dc_prov", "Disminución del proveedor", "pesos", 270_000 + iva_d - ret_d)])
    p3 = s.paso("3. Kárdex P04 con las devoluciones",
                "<p>Continúe desde el saldo de la sesión 6. La devolución en venta es una <b>entrada</b>; la devolución en compra es una <b>salida</b>. Recalcule el promedio después de cada una.</p>" + NOTA_PROM)
    s.kardex_tabla(p3, "k4d", "Kárdex P04 · devoluciones", k, desde=4, inicio_texto="Saldo al 20-nov")
    p4 = s.paso("4. Notas crédito", "<p>La nota crédito al cliente también tiene dos partes: ingreso (417505, IVA, cliente) y costo (vuelve a 143505 y disminuye 613595).</p>")
    s.asiento(p4, "a_ncv015", "23/11/2026", "NC-V-015", "Nota crédito al cliente: devuelve 2 impresoras de la FE-2102",
              [("417505", 790_000, 0), ("240805", 150_100, 0), ("130505", 0, 940_100), ("143505", dv["ent_total"], 0), ("613595", 0, dv["ent_total"])])
    s.asiento(p4, "a_ncc088", "26/11/2026", "NC-C-088", "Nota crédito del proveedor: devolvemos 1 impresora de la FC-3352",
              [("220505", 270_000 + iva_d - ret_d, 0), ("236540", ret_d, 0), ("143505", 0, 270_000), ("240810", 0, iva_d)])
    s.evidencia("Kárdex P04 corregido y las dos notas crédito en el diario.", "Producto", "Lista de chequeo",
                "Devolución en venta al costo de salida y en 417505; devolución en compra al costo de compra; IVA y retención reversados.")
    return s


def s10():
    s = Sesion(10, "Fórmulas de costo y política contable: PEPS, promedio ponderado e identificación específica", "B",
               "Aplicar las fórmulas de costo que admite la Sección 13 a las mismas operaciones, analizar su efecto en la utilidad y redactar la política contable de inventarios.",
               "PEPS, promedio ponderado e identificación específica. UEPS no está permitido (13.18). Uniformidad de la política (10.7).",
               "Excel", "NIIF Pymes 13.17, 13.18, 10.7 · Fierro y Fierro, pp. 259-270",
               "<p>Con las 4 operaciones de la impresora POS de la sesión 6 (sin las devoluciones), calcule el costo de ventas y el inventario final por PEPS y por identificación específica, y compárelos con el promedio ponderado.</p>"
               "<p>Recuerde: SI 8 u a $250.000 · FC-3310 entran 12 u a $262.000 · FE-2101 salen 15 u · FC-3352 entran 10 u a $270.000 · FE-2102 salen 9 u. Ventas del mes $9.405.000.</p>"
               "<p>Para identificación específica, los seriales vendidos fueron:</p>"
               + tabla_datos(["Factura", "Unidades vendidas y lote de origen"], [
                   ["FE-2101", "3 u del inventario inicial ($250.000) + 12 u del FC-3310 ($262.000)"],
                   ["FE-2102", "3 u del inventario inicial ($250.000) + 6 u del FC-3352 ($270.000)"]]))
    # PEPS
    capas = [[8, 250_000]]
    def sale(c):
        tot = 0
        while c:
            t = min(c, capas[0][0]); tot += t * capas[0][1]; capas[0][0] -= t; c -= t
            if capas[0][0] == 0:
                capas.pop(0)
        return tot
    capas.append([12, 262_000]); pe1 = sale(15); capas.append([10, 270_000]); pe2 = sale(9)
    pe_inv = sum(a * b for a, b in capas)
    ie1 = 3 * 250_000 + 12 * 262_000; ie2 = 3 * 250_000 + 6 * 270_000
    ie_inv = 2 * 250_000 + 4 * 270_000
    k = kardex(8, 2_000_000, P04_MOVS); pp_c = k[2]["sal_total"] + k[4]["sal_total"]; pp_inv = k[4]["saldo_total"]
    ventas = 9_405_000
    p1 = s.paso("1. PEPS (primeras en entrar, primeras en salir)",
                "<p>Lleve las <b>capas</b> de existencias: cada compra es una capa con su costo. Cada venta toma primero las unidades de la capa más antigua; cuando se acaba, pasa a la siguiente. "
                "El inventario final queda con los costos más recientes.</p>")
    s.campos(p1, [s.f("pe1", "Costo de la FE-2101 (15 u)", "pesos", pe1), s.f("pe2", "Costo de la FE-2102 (9 u)", "pesos", pe2),
                  s.f("pe_c", "Costo de ventas PEPS", "pesos", pe1 + pe2), s.f("pe_inv", "Inventario final PEPS (6 u)", "pesos", pe_inv),
                  s.f("pe_ub", "Utilidad bruta PEPS", "pesos", ventas - pe1 - pe2)])
    p2 = s.paso("2. Identificación específica",
                "<p>Cada unidad sale con el costo <b>de su propio lote</b>, según la tabla de seriales. Sirve para bienes no intercambiables (equipos con serial). Las que quedan en bodega son las que no se vendieron de cada lote.</p>")
    s.campos(p2, [s.f("ie1", "Costo de la FE-2101", "pesos", ie1), s.f("ie2", "Costo de la FE-2102", "pesos", ie2),
                  s.f("ie_c", "Costo de ventas identificación específica", "pesos", ie1 + ie2),
                  s.f("ie_inv", "Inventario final identificación específica", "pesos", ie_inv),
                  s.f("ie_ub", "Utilidad bruta identificación específica", "pesos", ventas - ie1 - ie2)])
    p3 = s.paso("3. Promedio ponderado y comparación",
                "<p>Tome los valores del kárdex de la sesión 6. Compruebe que en las tres fórmulas: costo de ventas + inventario final = mismo total (lo disponible para la venta).</p>")
    s.campos(p3, [s.f("pp_c", "Costo de ventas promedio ponderado", "pesos", pp_c), s.f("pp_inv", "Inventario final promedio ponderado", "pesos", pp_inv),
                  s.f("pp_ub", "Utilidad bruta promedio ponderado", "pesos", ventas - pp_c),
                  s.f("disp", "Costo de ventas + inventario final (igual en las tres)", "pesos", pp_c + pp_inv),
                  s.f("mayor_ub", "Con precios al alza, ¿qué fórmula da la mayor utilidad?", "sel", "PEPS", opciones=["PEPS", "Promedio ponderado", "Identificación específica"]),
                  s.f("dif", "Diferencia de utilidad entre PEPS y promedio", "pesos", (ventas - pe1 - pe2) - (ventas - pp_c)),
                  s.f("ueps", "¿La NIIF para las Pymes permite UEPS?", "sel", "No", opciones=SEL_SINO)])
    p4 = s.paso("4. Política contable de inventarios del GC",
                "<p>Una página: fórmula de costo escogida y por qué, medición inicial (qué entra al costo), medición posterior (menor entre costo y VNR) y deterioro. Debe aplicarse igual a productos similares (13.17).</p>")
    s.texto(p4, "t_politica", "Política contable de inventarios del Grupo Colaborativo", 10)
    s.evidencia("Cuadro comparativo de las tres fórmulas y política contable de inventarios del GC (1 página).", "Producto", "Rúbrica de la política contable",
                "Cálculos correctos; la política nombra la fórmula, la justifica y se aplica igual a productos similares (13.17); no usa UEPS.")
    s.evidencia("Exposición de 3 minutos del GC: ¿qué fórmula escogería y por qué?", "Desempeño", "Rúbrica de sustentación",
                "Relaciona la fórmula con la utilidad y con el resultado de aprendizaje (criterio de medición).")
    s.extra = dict(pe=(pe1, pe2, pe_inv), ie=(ie1, ie2, ie_inv), pp=(pp_c, pp_inv))
    return s


def s11():
    s = Sesion(11, "Inventario en Siigo: productos, compras con soporte y reporte de kárdex", "B",
               "Crear productos con su grupo contable en Siigo, registrar facturas de compra y venta y comparar el kárdex de Siigo con el de Excel.",
               "Promedio ponderado calculado por Siigo (sistema permanente).", "Siigo (módulo de inventario)", "Siigo: inventario, registro de compras y soportes",
               "<p>Cree en Siigo los productos P01 a P04 con el grupo contable (inventario 143505, ingreso 413595, costo 613595, devoluciones 417505). "
               "Registre la factura de compra <b>FC-7781</b> del 24/11 a Distribuidora Periféricos S.A.S.: 100 combos teclado y mouse (P03) a $21.000 + IVA, retención 2,5 %. "
               "Saque el reporte de kárdex de P03 y compárelo con el Excel.</p>")
    base = 100 * 21_000; iva, rt, prov = compra(base)
    k = p03_kardex(True)
    p1 = s.paso("1. Factura de compra FC-7781", "<p>Base = cantidad × costo sin IVA. Revise si la base llega a 27 UVT para la retención.</p>")
    s.campos(p1, [s.f("base", "Base", "pesos", base), s.f("iva", "IVA", "pesos", iva), s.f("ret", "Retención", "pesos", rt), s.f("prov", "Por pagar al proveedor", "pesos", prov)])
    p2 = s.paso("2. Kárdex P03 esperado (Siigo = Excel)", INS_KARDEX + NOTA_PROM)
    s.kardex_tabla(p2, "k3s", "Kárdex P03 · promedio ponderado", k)
    p3 = s.paso("3. Asiento de la compra y comparación con Siigo",
                "<p>El asiento que Siigo genera solo debe ser igual a este. Si el kárdex de Siigo no coincide, revisen cantidades, grupo contable y fecha del documento.</p>")
    s.asiento(p3, "a_fc7781", "24/11/2026", "FC-7781", "Factura de compra en Siigo: 100 combos teclado y mouse",
              [("143505", base, 0), ("240810", iva, 0), ("236540", 0, rt), ("220505", 0, prov)])
    s.campos(p3, [s.f("siigo_ok", "¿El kárdex de Siigo dio 170 u por el mismo valor que el Excel?", "sel", "Sí", opciones=SEL_SINO)])
    s.texto(p3, "t_obs", "Observaciones del GC sobre la comparación con Siigo")
    s.evidencia("Reporte de kárdex de Siigo de P03 y comprobante de la factura de compra, al lado del kárdex de Excel.", "Desempeño", "Lista de verificación en Siigo",
                "Productos con grupo contable correcto; saldo 170 u por $3.640.000 en ambos; soporte adjunto.")
    return s


def s12():
    s = Sesion(12, "Control del inventario: toma física, valor neto realizable y deterioro", "B",
               "Ajustar el inventario por diferencias de toma física y medirlo al menor entre costo y valor neto realizable.",
               "Menor entre costo y VNR (13.19); deterioro de inventarios (27.2 a 27.4).", "CloudLabs (control de inventarios) + Excel",
               "NIIF Pymes 13.19 y 27.2 a 27.4 · Fierro y Fierro, pp. 271-288",
               "<ol><li><b>Toma física del 30/11 (AJ-001)</b>: del papel térmico P01 el kárdex muestra 170 paquetes y se cuentan 168. La diferencia no tiene explicación.</li>"
               "<li><b>Impresoras POS P04 (AJ-002)</b>: saldo 7 u, promedio $265.123,86. Salió un modelo nuevo; el precio de venta estimado baja a $300.000 y los costos para vender (comisión y transporte) son $45.000 por unidad.</li></ol>")
    k1 = p01_kardex(True); k4 = p04_completo()
    falt = k1[3]["sal_total"]
    vnr = 300_000 - 45_000; costo_u = k4[-1]["prom"]; cant = k4[-1]["saldo_cant"]; saldo = k4[-1]["saldo_total"]
    det = saldo - cant * vnr
    p1 = s.paso("1. Faltante en la toma física",
                "<p>El faltante sale del kárdex al <b>promedio exacto</b> (saldo ÷ cantidad, sin redondear) y se redondea al peso. Va al gasto (529595).</p>")
    s.campos(p1, [s.f("f_cant", "Unidades faltantes", "num", 2), s.f("f_valor", "Valor del faltante", "pesos", falt)])
    s.kardex_tabla(p1, "k1f", "Kárdex P01 con el faltante", k1, desde=2, inicio_texto="Saldo al 10-nov")
    p2 = s.paso("2. Valor neto realizable y deterioro",
                "<p><b>VNR</b> = precio de venta estimado − costos para vender. Si el costo es mayor que el VNR, hay <b>deterioro</b> = (costo unitario − VNR) × unidades "
                "(o saldo del kárdex − unidades × VNR). Se registra en la cuenta correctora 149905: el kárdex sigue al costo.</p>")
    s.campos(p2, [s.f("vnr", "VNR por unidad", "pesos", vnr), s.f("hay_det", "¿Hay deterioro?", "sel", "Sí", opciones=SEL_SINO),
                  s.f("det", "Valor del deterioro", "pesos", det), s.f("neto", "Inventario P04 neto", "pesos", saldo - det)])
    p3 = s.paso("3. Asientos de ajuste", "")
    s.asiento(p3, "a_aj001", "30/11/2026", "AJ-001", "Faltante de 2 paquetes de papel térmico en la toma física", [("529595", falt, 0), ("143505", 0, falt)])
    s.asiento(p3, "a_aj002", "30/11/2026", "AJ-002", "Deterioro de las impresoras POS: el costo supera el valor neto realizable", [("529915", det, 0), ("149905", 0, det)])
    p4 = s.paso("4. Evidencia del Grupo Colaborativo", "<p>Acta de toma física firmada por el GC y pantallazo de la práctica en CloudLabs.</p>")
    s.texto(p4, "t_acta", "Resumen del acta de toma física (qué se contó, qué diferencia hubo y cómo se ajustó)")
    s.evidencia("Acta de toma física firmada por el GC, prueba de VNR y asientos de ajuste.", "Producto", "Lista de chequeo",
                "Faltante valorado al promedio; VNR = precio − costos de venta; deterioro en cuenta correctora, no en el kárdex.")
    s.evidencia("Evidencia de la práctica en CloudLabs (pantallazo o reporte).", "Desempeño", "Observación directa", "Completa la simulación de control de inventarios.")
    return s


def mayor(asientos):
    m = {}
    for a in asientos:
        for c, d, cr in a["lineas"]:
            x = m.setdefault(c, [0, 0]); x[0] += d; x[1] += cr
    return m


def s13(bloque_b):
    s = Sesion(13, "Corte 2: libro diario completo y cuadre del inventario", "B",
               "Integrar en un libro diario todas las compras y ventas a crédito con el movimiento del inventario y comprobar que la cuenta 143505 es igual a la suma de los kárdex.",
               "Cuadre del sistema permanente: saldo inicial + entradas − salidas = suma de kárdex.", "Excel + Siigo", "Sección 13 completa",
               "<p>Con los asientos de las sesiones 6 a 12, elabore el resumen del libro diario por cuentas, el mayor de la 143505 y el cuadre con los kárdex al 30 de noviembre. "
               "Saldo inicial de 143505 al 1-nov: $10.520.000.</p>")
    m = mayor(bloque_b)
    tot = sum(v[0] for v in m.values())
    k1 = p01_kardex(True); k2 = p02_kardex(); k3 = p03_kardex(True); k4 = p04_completo()
    sal = [("P01", k1[-1]), ("P02", k2[-1]), ("P03", k3[-1]), ("P04", k4[-1])]
    p1 = s.paso("1. Saldo de cada kárdex al 30 de noviembre",
                "<p>Tome el último saldo de cada kárdex: P01 (sesiones 7 y 12), P02 (sesión 8), P03 (sesiones 8 y 11) y P04 (sesiones 6 y 9).</p>")
    filas = []
    for cod, fl in sal:
        filas.append([cod, {"k": s.f(f"c_{cod}", f"{cod} · cantidad", "num", fl["saldo_cant"])},
                      {"k": s.f(f"v_{cod}", f"{cod} · saldo del kárdex", "pesos", fl["saldo_total"])}])
    suma = sum(fl["saldo_total"] for _, fl in sal)
    filas.append(["Total", "", {"k": s.f("v_total", "Suma de los kárdex", "pesos", suma)}])
    s.tabla(p1, "Cuadre de kárdex", ["Producto", "Cantidad", "Saldo del kárdex"], filas)
    p2 = s.paso("2. Mayor de la 143505",
                "<p>Sume todos los débitos y todos los créditos de 143505 en los comprobantes de las sesiones 6 a 12 (compras, fletes, devoluciones, costo de las ventas, faltante). "
                "Saldo final = saldo inicial + débitos − créditos. Debe ser igual a la suma de los kárdex.</p>")
    d, c = m["143505"]
    s.campos(p2, [s.f("m_d", "Débitos de 143505", "pesos", d), s.f("m_c", "Créditos de 143505", "pesos", c),
                  s.f("m_s", "Saldo final de 143505", "pesos", 10_520_000 + d - c),
                  s.f("cuadra", "¿143505 es igual a la suma de los kárdex?", "sel", "Sí", opciones=SEL_SINO)])
    p3 = s.paso("3. Resumen del libro diario por cuentas",
                "<p>El diario del bloque B tiene 16 comprobantes. Sume, por cuenta, los débitos y los créditos. El total de débitos debe ser igual al total de créditos.</p>")
    filas = []
    for cta in sorted(m):
        dd, cc = m[cta]
        filas.append([cta, CUENTAS.get(cta, ""),
                      {"k": s.f(f"d_{cta}", f"{cta} · débitos", "pesos", dd)} if dd else "",
                      {"k": s.f(f"c_{cta}", f"{cta} · créditos", "pesos", cc)} if cc else ""])
    filas.append(["", "Sumas iguales", {"k": s.f("tot_d", "Total débitos", "pesos", tot)}, {"k": s.f("tot_c", "Total créditos", "pesos", tot)}])
    s.tabla(p3, "Resumen del diario (sesiones 6 a 12)", ["Cuenta", "Nombre", "Débitos", "Créditos"], filas)
    s.d["comprobantes"] = len(bloque_b)
    s.evidencia("Entrega parcial 2: libro diario de compras y ventas a crédito con el movimiento del inventario, balance de prueba y cuadre 143505 = kárdex.", "Producto",
                "Lista de chequeo del expediente", "Sumas iguales; 143505 = suma de kárdex; ningún saldo negativo; terceros completos.")
    s.evidencia("Prueba corta de inventarios (20 min, individual).", "Conocimiento", "Cuestionario", "Mínimo 70 % de respuestas correctas.")
    s.extra = dict(mayor=m, total=tot, suma=suma)
    return s


# --------------------------------------------------------------------------- BLOQUE C
def s14(m):
    s = Sesion(14, "Presentación en los estados financieros y tablero de control", "C",
               "Presentar los inventarios, la PPYE y el intangible en el estado de situación financiera, calcular indicadores y redactar las revelaciones.",
               "Presentación y revelación (13.22, 17.31, 18.27); margen bruto.", "Excel (tablero)", "NIIF Pymes 13.22, 17.31, 18.27",
               "<p>Con los resultados de las sesiones 1 a 13, prepare al 30 de noviembre de 2026: (a) la parte del estado de situación financiera de inventarios, PPYE e intangibles; "
               "(b) el estado de resultados hasta la utilidad bruta y el margen; (c) una revelación corta de inventarios.</p>")
    inv = 10_520_000 + m["143505"][0] - m["143505"][1]; det = m["149905"][1]
    ppye = FURG_COSTO + COMP_COSTO + MUEB_COSTO; dep = 600_000 + 142_800 + 45_000
    vb = m["413595"][1]; dev = m["417505"][0]; cv = m["613595"][0] - m["613595"][1]
    vn = vb - dev; ub = vn - cv
    p1 = s.paso("1. Estado de situación financiera (extracto)",
                "<p>Los inventarios se presentan al costo menos el deterioro (cuenta correctora). La PPYE al costo menos la depreciación acumulada; el intangible menos su amortización acumulada.</p>")
    s.campos(p1, [s.f("inv", "Inventarios al costo (143505)", "pesos", inv), s.f("det", "Deterioro de inventarios (149905)", "pesos", det),
                  s.f("inv_n", "Inventarios, neto", "pesos", inv - det), s.f("ppye", "PPYE al costo", "pesos", ppye),
                  s.f("dep", "Depreciación acumulada", "pesos", dep), s.f("ppye_n", "PPYE, neto", "pesos", ppye - dep),
                  s.f("int_n", "Intangibles, neto", "pesos", LIC_COSTO - 150_000)])
    p2 = s.paso("2. Estado de resultados (extracto) y margen",
                "<p>Ventas netas = ventas brutas (413595) − devoluciones (417505). Costo de ventas = débitos − créditos de 613595. Margen bruto = utilidad bruta ÷ ventas netas × 100 (2 decimales).</p>")
    s.campos(p2, [s.f("vb", "Ventas brutas (413595)", "pesos", vb), s.f("dev", "Devoluciones en ventas (417505)", "pesos", dev),
                  s.f("vn", "Ventas netas", "pesos", vn), s.f("cv", "Costo de ventas (613595)", "pesos", cv), s.f("ub", "Utilidad bruta", "pesos", ub),
                  s.f("margen", "Margen bruto (%)", "pct", round(ub / vn * 100, 2)),
                  s.f("g_dep", "Gastos de depreciación y amortización de noviembre", "pesos", dep + 150_000),
                  s.f("g_inv", "Faltante y deterioro de inventarios", "pesos", m["529595"][0] + m["529915"][0])])
    p3 = s.paso("3. Revelación de inventarios",
                "<p>Una revelación corta dice: cómo se miden los inventarios (menor entre costo y VNR), qué fórmula de costo se usa, el deterioro reconocido y el costo de ventas del periodo. Cuiden la ortografía.</p>")
    s.texto(p3, "t_rev", "Revelación de inventarios del GC", 6)
    s.texto(p3, "t_guion", "Guion de 7 minutos para la sustentación (quién dice qué)", 6)
    s.evidencia("Expediente completo con tablero actualizado, extractos de estados financieros y revelaciones; guion de 7 minutos.", "Producto",
                "Lista de chequeo del expediente", "Cifras iguales a la solución; revelaciones sin errores de ortografía; margen bien interpretado.")
    return s


def s15():
    s = Sesion(15, "Evaluación integrada y ensayo de la sustentación", "C",
               "Demostrar el dominio de las fórmulas de costo y de los métodos de depreciación, y ensayar la sustentación con coevaluación.",
               "PEPS, suma de los dígitos y doble saldo decreciente (tasa = 2 ÷ vida útil), con datos nuevos.", "Papel o formulario + Excel", "Secciones 13 y 17",
               "<ol><li><b>Lector de código de barras (P05), fórmula PEPS</b>: saldo inicial 10 u a $80.000; compra a crédito FC-901 de 20 u a $84.000 + IVA; venta a crédito FE-2190 (28/11/2026) de 25 u a $130.000 + IVA. "
               "Calcule el costo de ventas, el inventario final y el asiento de la venta.</li>"
               "<li><b>Planta eléctrica</b>: costo $18.000.000, residual $2.000.000, vida útil 5 años. Elabore la tabla por suma de dígitos y por doble saldo decreciente.</li></ol>")
    cv = 10 * 80_000 + 15 * 84_000; invf = 5 * 84_000; v = 25 * 130_000; iv = r(v * IVA)
    p1 = s.paso("1. PEPS del lector de código de barras", "<p>Salen primero las unidades del saldo inicial y luego las de la compra.</p>")
    s.campos(p1, [s.f("cv", "Costo de ventas", "pesos", cv), s.f("inv_c", "Unidades en el inventario final", "num", 5),
                  s.f("inv", "Inventario final", "pesos", invf)])
    s.asiento(p1, "a_fe2190", "28/11/2026", "FE-2190", "Venta a crédito de 25 lectores (PEPS)",
              [("130505", v + iv, 0), ("413595", 0, v), ("240805", 0, iv), ("613595", cv, 0), ("143505", 0, cv)])
    sd = tabla_sd(18_000_000, 2_000_000, 5); dd = tabla_dec(18_000_000, 2_000_000, 5, 0.4)
    for pref, nombre, filas, ins in (("sd", "Suma de los dígitos", sd, "<p>Suma = 15. Fracciones 5/15, 4/15, 3/15, 2/15, 1/15 sobre el importe depreciable ($16.000.000).</p>"),
                                     ("dd", "Doble saldo decreciente (40 %)", dd, "<p>Tasa = 2 ÷ 5 = 40 % sobre el <b>valor en libros</b> de cada año. No se baja del residual: el último año se ajusta.</p>")):
        pp = s.paso(f"{len(s.d['pasos']) + 1}. Planta eléctrica · {nombre}", ins)
        out = []
        for i, (vli, d, ac, vlf) in enumerate(filas, 1):
            out.append([str(i)] + ([f"{6 - i}/15"] if pref == "sd" else []) + [fm(vli) if i == 1 else "",
                       {"k": s.f(f"{pref}_d{i}", f"{nombre} · depreciación año {i}", "pesos", d)},
                       {"k": s.f(f"{pref}_f{i}", f"{nombre} · valor en libros final año {i}", "pesos", vlf)}])
        s.tabla(pp, nombre, ["Año"] + (["Fracción"] if pref == "sd" else []) + ["VL inicial", "Depreciación del año", "Valor en libros final"], out)
    p4 = s.paso("4. Coevaluación", "<p>Anoten las sugerencias que les dieron los otros Grupos Colaborativos en el ensayo de la sustentación.</p>")
    s.texto(p4, "t_sug", "Sugerencias recibidas (mínimo 3) y cómo las van a aplicar", 6)
    s.evidencia("Prueba integrada individual.", "Conocimiento", "Cuestionario con clave",
                "Mínimo 70 %: kárdex PEPS correcto, asiento de la venta con costo y las dos tablas terminando en el residual.")
    s.evidencia("Ensayo de la sustentación con coevaluación entre GC.", "Desempeño", "Lista de chequeo de coevaluación",
                "Cada GC recibe al menos 3 sugerencias y las anota para la sesión 16.")
    s.extra = dict(sd=sd, dd=dd)
    return s


def s16():
    s = Sesion(16, "Muestra contable: sustentación ante instructores y coordinación", "C",
               "Sustentar el expediente de activos e inventarios demostrando el criterio de medición aplicado según la política contable.",
               "Todos los del curso: línea recta, unidades de producción, suma de dígitos, saldos decrecientes; promedio ponderado, PEPS e identificación específica.",
               "Excel + Siigo + video beam", "Lista de chequeo y rúbrica del curso",
               "<p><b>Caso relámpago que plantea el jurado.</b> Respondan sin mirar las soluciones.</p>"
               "<p><b>Agenda</b>: bienvenida (5 min) · sustentación por GC: 7 minutos de presentación y 3 de preguntas · recorrido sugerido: semáforo → un kárdex → una venta a crédito en Siigo → ficha de la furgoneta → ficha de la licencia → tablero · cierre y juicio evaluativo.</p>")
    k4 = p04_completo()
    p1 = s.paso("1. Caso relámpago", "<p>Usen lo que ya calcularon en el curso. El kárdex P04 final es el de la sesión 9.</p>")
    s.campos(p1, [s.f("q1", "Activo de $12.000.000, residual $1.200.000, 5 años: cuota mensual en línea recta", "pesos", (12_000_000 - 1_200_000) / 60),
                  s.f("q2", "Con el kárdex P04 final, costo de vender 2 impresoras", "pesos", 2 * k4[-1]["prom"]),
                  s.f("q3", "Valor en libros de la licencia al 31 de diciembre de 2026", "pesos", LIC_COSTO - 2 * 150_000),
                  s.f("q4", "¿Por qué el IVA de la compra de mercancía no se suma al costo del inventario?", "sel",
                      "Porque es descontable: se recupera restándolo del IVA generado",
                      opciones=["Porque lo paga el cliente final", "Porque es descontable: se recupera restándolo del IVA generado",
                                "Porque la política lo lleva al gasto", "Porque se suma solo en el kárdex de Siigo"])])
    p2 = s.paso("2. Preparación de la sustentación", "")
    s.texto(p2, "t_criterio", "En tres frases: ¿qué criterio de medición aplicó el GC a la PPYE, al intangible y a los inventarios, y por qué?", 6)
    s.evidencia("Entrega final: Expediente de activos e inventarios (Excel) con respaldo en Siigo.", "Producto", "Lista de chequeo del expediente", "Todos los criterios en «Sí».")
    s.evidencia("Sustentación del GC y respuesta al caso relámpago.", "Desempeño", "Rúbrica de sustentación", "Nivel «Satisfactorio» o superior en todos los criterios.")
    return s


# --------------------------------------------------------------------------- armado
def construir():
    ss = [s1(), s2(), s3(), s4(), s5(), s6(), s7(), s8(), s9(), s10(), s11(), s12()]
    bloque_b = [a for s in ss if 6 <= s.d["n"] <= 12 for a in s.asientos]
    x13 = s13(bloque_b)
    ss.append(x13)
    ss.append(s14(x13.extra["mayor"]))
    ss += [s15(), s16()]
    return ss


SESIONES = construir()
POR_N = {s.d["n"]: s for s in SESIONES}
BLOQUES = {"A": "Bloque A · Propiedades, planta y equipo e intangible",
           "B": "Bloque B · Inventarios", "C": "Bloque C · Integración"}

POLITICAS = [
    ("Cuantía de PPYE", "Se reconoce como PPYE el bien con costo unitario igual o mayor a $1.000.000 y uso esperado de más de un año; lo menor va al gasto."),
    ("Medición de la PPYE", "Modelo del costo. El IVA de los activos de uso administrativo se suma al costo; el IVA de los activos fijos reales productivos (la furgoneta) se lleva a 135595 para descontarlo en renta (art. 258-1 ET)."),
    ("Depreciación", "Línea recta, mes completo desde el mes en que el activo está disponible para usarse. Furgoneta 8 años, residual $13.600.000; computadores 5 años, sin residual; muebles 10 años, residual $600.000."),
    ("Intangibles", "Licencia de software: costo de adquisición, amortización en línea recta durante el plazo de la licencia, sin residual."),
    ("Inventarios", "Sistema permanente; fórmula de costo promedio ponderado (se calcula después de cada entrada). Medición al menor entre costo y valor neto realizable."),
    ("Impuestos en compras y ventas", "IVA 19 %. Retención en la fuente por compras 2,5 % desde 27 UVT ($1.414.000); vehículos 1 %. El transporte de carga está excluido de IVA."),
]


# --------------------------------------------------------------------------- corrección
TOL = {"pesos": 1.0, "dec": 0.011, "pct": 0.011, "num": 0.0}


def a_numero(v):
    if v is None:
        return None
    if isinstance(v, (int, float)):
        return float(v)
    t = str(v).strip().replace("$", "").replace(" ", "").replace("%", "")
    if not t:
        return None
    neg = t.startswith("-") or t.startswith("−")
    t = t.lstrip("-−")
    if "," in t:
        t = t.replace(".", "").replace(",", ".")
    elif t.count(".") > 1 or (t.count(".") == 1 and len(t.split(".")[1]) == 3):
        t = t.replace(".", "")
    try:
        x = float(t)
    except ValueError:
        return None
    return -x if neg else x


def revisar_asiento(resp, esperado):
    """resp: [{cuenta, debito, credito}]. Compara por cuenta y lado (sumando líneas repetidas).
    Devuelve (ok_total, marcas_por_linea)."""
    lineas = []
    for l in resp or []:
        c = str((l or {}).get("cuenta") or "").strip()[:6]
        d = a_numero(l.get("debito")) or 0
        cr = a_numero(l.get("credito")) or 0
        lineas.append((c, d, cr))
    if not any(c or d or cr for c, d, cr in lineas):
        return None, []
    esp = {}
    for c, d, cr in esperado:
        if d:
            esp[(c, "D")] = esp.get((c, "D"), 0) + d
        if cr:
            esp[(c, "C")] = esp.get((c, "C"), 0) + cr
    dad = {}
    for c, d, cr in lineas:
        if d:
            dad[(c, "D")] = dad.get((c, "D"), 0) + d
        if cr:
            dad[(c, "C")] = dad.get((c, "C"), 0) + cr
    marcas = []
    for c, d, cr in lineas:
        if not (c or d or cr):
            marcas.append(None)
            continue
        lado = "D" if d else "C"
        val = d or cr
        k = (c, lado)
        ok = k in esp and (abs(dad.get(k, 0) - esp[k]) <= 1 or abs(val - esp[k]) <= 1) and not (d and cr)
        marcas.append(bool(ok))
    ok_total = set(esp) == set(dad) and all(abs(dad[k] - esp[k]) <= 1 for k in esp)
    return ok_total, marcas


def revisar(sesion, respuestas, keys=None):
    """Devuelve {k: True/False/None} y {k: [marcas por línea]} para asientos."""
    c = sesion.d["campos"]; esp = sesion.esperado
    marcas, lineas = {}, {}
    for k in (keys if keys is not None else esp.keys()):
        if k not in esp:
            continue
        t = c[k]["tipo"]; v = respuestas.get(k)
        if t == "asiento":
            ok, ml = revisar_asiento(v, esp[k])
            marcas[k] = ok; lineas[k] = ml
        elif t == "sel":
            marcas[k] = None if not v else (str(v) == esp[k])
        else:
            x = a_numero(v)
            if x is None:
                marcas[k] = None
            else:
                e = float(esp[k])
                if t == "pesos":
                    e = r(e)
                marcas[k] = abs(x - e) <= TOL[t] + 1e-9
    return marcas, lineas


def esperado_para_mostrar(sesion):
    """Valores esperados con formato, para el instructor."""
    out = {}
    for k, v in sesion.esperado.items():
        t = sesion.d["campos"][k]["tipo"]
        if t == "asiento":
            out[k] = v
        elif t == "sel":
            out[k] = v
        elif t == "pesos":
            out[k] = fm(r(v))
        elif t in ("dec", "pct"):
            out[k] = fm(v, 2)
        else:
            out[k] = fm(v)
    return out


def total_calificable(sesion):
    return len(sesion.esperado)

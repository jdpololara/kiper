"""Subir el extracto del banco desde un archivo (Excel, CSV o PDF) DENTRO de Conciliación bancaria (2026-11-30, v3.3).

Mismo archivo en Activos I y Activos II. Se instala al final de la app con
`import extracto_archivo; extracto_archivo.instalar(globals())`.

En Bancos › Conciliación bancaria, si la cuenta no tiene extracto de ese mes, el aprendiz (o el instructor) sube el
archivo del banco; el navegador lo lee, aquí se arma (saldo anterior, movimientos, saldo final) y queda guardado para
ESA cuenta y ese mes. Lo que el instructor ya había publicado sigue funcionando igual.

- POST /api/extracto_subir/leer   renglones del archivo -> extracto armado (no guarda)
- GET  /api/extracto_subir        ¿esa cuenta tiene extracto del mes? ¿lo subió el mismo libro?
- PUT  /api/extracto_subir        guardar el extracto de esa cuenta y mes
"""
import json
import re
import secrets
import unicodedata
from datetime import date
from functools import wraps

from flask import abort, g, jsonify, request

MESES = {"ene": 1, "feb": 2, "mar": 3, "abr": 4, "may": 5, "jun": 6, "jul": 7, "ago": 8, "sep": 9, "set": 9, "oct": 10, "nov": 11, "dic": 12,
         "jan": 1, "apr": 4, "aug": 8, "dec": 12}
BANCOS = ["bancolombia", "davivienda", "bbva", "banco de bogota", "banco de occidente", "banco popular", "banco agrario", "av villas",
          "banco caja social", "colpatria", "scotiabank", "itau", "gnb sudameris", "banco falabella", "nequi", "bancoomeva", "banco w", "pichincha"]


def sin_tildes(s):
    return "".join(c for c in unicodedata.normalize("NFD", str(s or "")) if unicodedata.category(c) != "Mn").lower()


# ---------------------------------------------------------------- leer números y fechas
RE_DINERO = re.compile(r"^\(?-?\s*\$?\s*-?\s*\d[\d.,\s]*\)?-?$")


def dinero(v, estricto=False):
    """Valor en pesos de una celda, o None. Acepta 4,800,000.00 / 4.800.000,00 / -45.000 / (45.000) / $ 1.250.000.
    estricto: el texto debe tener separador de miles, decimales o signo (para no confundir el número de un cheque)."""
    if isinstance(v, bool) or v is None:
        return None
    if isinstance(v, (int, float)):
        return round(float(v), 2)
    s = str(v).strip().replace(" ", " ")
    if not s or not RE_DINERO.match(s):
        return None
    neg = s.startswith("(") and s.endswith(")") or "-" in s
    t = re.sub(r"[^\d.,]", "", s)
    if not t or not re.search(r"\d", t):
        return None
    if estricto and not re.search(r"[.,]", t) and not neg and "$" not in s:
        return None
    if "." in t and "," in t:
        dec = "." if t.rfind(".") > t.rfind(",") else ","
        mil = "," if dec == "." else "."
        t = t.replace(mil, "").replace(dec, ".")
    elif "," in t or "." in t:
        sep = "," if "," in t else "."
        partes = t.split(sep)
        if len(partes) > 2 or len(partes[-1]) == 3:
            t = t.replace(sep, "")          # separador de miles
        else:
            t = t.replace(sep, ".")         # decimales
    try:
        n = float(t)
    except ValueError:
        return None
    return round(-n if neg else n, 2)


def fecha_celda(v, anio, orden_md=False):
    """(año, mes, día) de una celda o None."""
    if v is None:
        return None
    if isinstance(v, (int, float)) and not isinstance(v, bool):
        if 30000 < v < 80000:  # número de serie de Excel
            d = date.fromordinal(date(1899, 12, 30).toordinal() + int(v))
            return d.year, d.month, d.day
        return None
    s = sin_tildes(v).strip()
    m = re.match(r"^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})", s)
    if m:
        return int(m[1]), int(m[2]), int(m[3])
    m = re.match(r"^(\d{1,2})[-/.](\d{1,2})(?:[-/.](\d{2,4}))?(?:\s|$|t)", s + " ")
    if m:
        a, b = int(m[1]), int(m[2])
        y = int(m[3]) if m[3] else anio
        if y and y < 100:
            y += 2000
        d, mes = (b, a) if orden_md else (a, b)
        if mes > 12 and d <= 12:
            d, mes = mes, d
        if 1 <= mes <= 12 and 1 <= d <= 31 and y:
            return y, mes, d
        return None
    m = re.match(r"^(\d{1,2})[\s/-]*([a-z]{3})[a-z]*\.?(?:[\s/-]*(\d{2,4}))?$", s)
    if m and m[2] in MESES:
        y = int(m[3]) if m[3] else anio
        if y and y < 100:
            y += 2000
        return (y, MESES[m[2]], int(m[1])) if y else None
    return None


def es_fecha_texto(v):
    return fecha_celda(v, 2000) is not None


# ---------------------------------------------------------------- armar el extracto
CLAVES_COL = {
    "fecha": ["fecha", "date", "dia"],
    "deb": ["debito", "debitos", "cargo", "cargos", "retiro", "retiros", "salida", "salidas", "egreso", "egresos", "debe", "debit", "debits", "withdrawal", "withdrawals"],
    "cred": ["credito", "creditos", "abono", "abonos", "deposito", "depositos", "consignacion", "consignaciones", "entrada", "entradas", "ingreso", "ingresos", "haber", "credit", "credits", "deposit", "deposits"],
    "valor": ["valor", "monto", "importe", "movimiento", "cantidad", "amount"],
    "saldo": ["saldo", "balance"],
    "doc": ["dcto", "documento", "doc", "referencia", "ref", "cheque", "numero", "comprobante"],
    "desc": ["descripcion", "description", "concepto", "detalle", "transaccion", "movimiento", "operacion", "glosa"],
    "suc": ["sucursal", "oficina", "canal"],
}
CARGO_TXT = re.compile(r"pago de cheque|cheque pagado|cobro|comision|cuota|gmf|4x1000|4 x 1000|impto|impuesto|nota debito|retiro|cargo|iva|debito automatico|pago ", re.I)
ABONO_TXT = re.compile(r"consignacion|deposito|abono|transf recib|transferencia recibida|nota credito|interes|recaudo|recibid", re.I)


def _celdas(fila):
    return [c for c in fila]


def _texto(c):
    return "" if c is None else (str(c).strip() if not isinstance(c, float) else ("%.2f" % c))


def mapa_columnas(fila):
    """Si este renglón es un encabezado (Fecha, Descripción, Valor...), dice en qué columna está cada cosa."""
    m = {}
    for i, c in enumerate(fila):
        t = sin_tildes(c).strip(" .:")
        if not t or len(t) > 40:
            continue
        pal = re.findall(r"[a-z0-9]+", t)
        for k in ("fecha", "saldo", "deb", "cred", "doc", "suc", "desc", "valor"):
            if k in m:
                continue
            if any(p in CLAVES_COL[k] for p in pal) or (k == "deb" and re.search(r"debit|retir|cargo", t)) or (k == "cred" and re.search(r"credit|abono|deposit", t)):
                if k == "saldo" and ("anterior" in t or "inicial" in t):
                    continue
                if k == "valor" and ("deb" in m and "cred" in m):
                    continue
                m[k] = i
                break
    return m if "fecha" in m and (("deb" in m and "cred" in m) or "valor" in m or "saldo" in m) else None


def columnas_alineadas(filas, cols, anio, orden_md):
    """¿Los renglones con fecha tienen sus valores justo debajo de los títulos?"""
    n = bien = 0
    for r in filas:
        if not r or cols["fecha"] >= len(r) or not fecha_celda(r[cols["fecha"]], anio, orden_md):
            continue
        n += 1
        vals = [r[cols[k]] if cols.get(k) is not None and cols[k] < len(r) else None for k in ("deb", "cred", "valor", "saldo")]
        if any(dinero(v) is not None for v in vals if v not in (None, "")):
            bien += 1
    return n == 0 or bien >= 0.7 * n


def leer_extracto(renglones, nombre="", es_pdf=False):
    """renglones: lista de listas (celdas). Devuelve el extracto armado y avisos."""
    filas_in = [[c for c in (r or [])] for r in (renglones or []) if r]
    txt_todo = "\n".join(" ".join(_texto(c) for c in r) for r in filas_in[:60])
    avisos = []

    # año y mes de referencia (DESDE/HASTA, fecha de corte o cualquier fecha completa del encabezado)
    anio = None
    for r in filas_in[:40]:
        for c in r:
            f = fecha_celda(c, None)
            if f and f[0] and 2000 < f[0] < 2100:
                anio = f[0]
                break
        if anio:
            break
    m_hasta = re.search(r"hasta\W*(\d{4})[-/.](\d{1,2})|hasta\W*\d{1,2}[-/.](\d{1,2})[-/.](\d{4})", sin_tildes(txt_todo))
    periodo_ref = None
    if m_hasta:
        periodo_ref = f"{m_hasta[1]}-{int(m_hasta[2]):02d}" if m_hasta[1] else f"{m_hasta[4]}-{int(m_hasta[3]):02d}"
        anio = int(periodo_ref[:4])
    if not anio:
        m = re.search(r"(20\d\d)", nombre or "")
        anio = int(m[1]) if m else date.today().year

    # ¿las fechas vienen mes/día (formato de EE. UU.)?
    orden_md = False
    for r in filas_in:
        if r and isinstance(r[0], str):
            m = re.match(r"^\s*(\d{1,2})[/-](\d{1,2})", r[0])
            if m and int(m[2]) > 12:
                orden_md = True
                break

    # datos de la cuenta
    banco = numero = tipo = ""
    for r in filas_in[:25]:
        for i, c in enumerate(r):
            t = _texto(c)
            st = sin_tildes(t)
            if not banco:
                mb = re.search(r"\bbanco\s+(?!de\s+la\s+republica)[a-z0-9 ]{3,30}", st)
                if mb and "bancos" not in st[:mb.start() + 6]:
                    banco = re.sub(r"\s{2,}.*$", "", t[mb.start():mb.start() + len(mb[0])]).strip().title()
                else:
                    for b in BANCOS:
                        if re.search(r"\b" + b + r"\b", st):
                            banco = b.title().replace("Bbva", "BBVA")
                            break
            if not numero and re.search(r"numero|n[o°º]\.?\s*(de\s*)?cuenta|cuenta\s*n|nro|\bno\.?\s*$|\bno\.\s*\d|account", st):
                mn = re.search(r"(\d[\d -]{4,}\d)", t)
                if mn and not fecha_celda(mn[1], anio):
                    numero = mn[1].strip()
                else:
                    for c2 in r[i + 1:i + 3]:
                        mn = re.search(r"^\s*(\d[\d -]{4,}\d)\s*$", _texto(c2))
                        if mn:
                            numero = mn[1].strip()
                            break
            if not tipo:
                if "corriente" in st:
                    tipo = "Corriente"
                elif "ahorro" in st:
                    tipo = "Ahorros"

    # saldo anterior y saldo final escritos en el extracto
    def valor_tras(r, i, label_txt):
        resto = re.sub(r".*?" + label_txt, "", sin_tildes(_texto(r[i])), count=1)
        v = dinero(resto.replace("$", "").strip(" :"), estricto=False) if re.search(r"\d", resto) else None
        if v is not None:
            return v
        for c2 in r[i + 1:i + 4]:
            if _texto(c2) in ("$", ""):
                continue
            return dinero(c2)
        return None

    saldo_ant = saldo_fin = None
    for r in filas_in:
        for i, c in enumerate(r):
            st = sin_tildes(_texto(c))
            if saldo_ant is None and re.search(r"saldo\s+(anterior|inicial)", st):
                saldo_ant = valor_tras(r, i, r"saldo\s+(anterior|inicial)")
            elif saldo_fin is None and re.search(r"saldo\s+(actual|final|nuevo|a la fecha|al corte)|nuevo saldo", st):
                saldo_fin = valor_tras(r, i, r"(saldo\s+(actual|final|nuevo|a la fecha|al corte)|nuevo saldo)")

    # encabezado de columnas (Excel/CSV). En el PDF las columnas no coinciden, se lee renglón por renglón.
    cols, ini = None, 0
    for k, r in enumerate(filas_in[:80]):
        m = mapa_columnas(r)
        if m:
            cols, ini = m, k + 1
            break
    if cols and (es_pdf or not columnas_alineadas(filas_in[ini:], cols, anio, orden_md)):
        cols = None  # PDF o columnas corridas: se lee renglón por renglón

    movs = []
    for r in filas_in[ini:]:
        if not r:
            continue
        # la fecha: en su columna, o la primera celda con algo
        if cols and cols["fecha"] < len(r):
            fc = r[cols["fecha"]]
        else:
            fc = next((c for c in r if _texto(c)), None)
        f = fecha_celda(fc, anio, orden_md)
        if not f:
            continue
        linea = sin_tildes(" ".join(_texto(c) for c in r))
        if re.search(r"saldo\s+(anterior|inicial)", linea):
            if saldo_ant is None:
                nums = [dinero(c) for c in r if c is not fc and dinero(c) is not None]
                if nums:
                    saldo_ant = nums[-1]
            continue
        if re.search(r"^\W*(total|saldo\s+(final|actual))", linea.replace(sin_tildes(_texto(fc)), "", 1).strip()):
            continue
        deb = cred = 0.0
        saldo = None
        desc_partes = []
        if cols:
            def col(k):
                i = cols.get(k)
                return r[i] if i is not None and i < len(r) else None
            if "deb" in cols and "cred" in cols:
                deb, cred = abs(dinero(col("deb")) or 0), abs(dinero(col("cred")) or 0)
                if not deb and not cred and "valor" in cols:
                    v = dinero(col("valor")) or 0
                    deb, cred = (-v, 0) if v < 0 else (0, v)
            elif "valor" in cols:
                v = dinero(col("valor")) or 0
                deb, cred = (-v, 0.0) if v < 0 else (0.0, v)
                deb, cred = abs(deb), abs(cred)
            saldo = dinero(col("saldo")) if "saldo" in cols else None
            usados = {cols[k] for k in cols if k in ("fecha", "deb", "cred", "valor", "saldo")}
            for i, c in enumerate(r):
                if i in usados or not _texto(c):
                    continue
                desc_partes.append(_texto(c) if not isinstance(c, float) else str(int(c)))
            if "valor" in cols and not ("deb" in cols and "cred" in cols):
                pass
        else:
            plata, sobra = [], []
            vio_fecha = False
            for c in r:
                if c is fc and not vio_fecha:
                    vio_fecha = True
                    continue
                t = _texto(c)
                if not t or t == "$":
                    continue
                v = dinero(c, estricto=True)
                if v is not None:
                    plata.append(v)
                else:
                    sobra.append(t)
            if not plata:
                continue
            if len(plata) >= 2:
                saldo = plata[-1]
                v = next((x for x in plata[:-1] if x), 0)
            else:
                v = plata[0]
            deb, cred = (abs(v), 0.0) if v < 0 else (0.0, v)
            desc_partes = sobra
        desc = re.sub(r"\s+", " ", " ".join(desc_partes)).strip()
        if not deb and not cred:
            continue
        movs.append({"fecha": f"{f[0]:04d}-{f[1]:02d}-{f[2]:02d}", "desc": desc[:90], "deb": round(deb, 2), "cred": round(cred, 2), "saldo": saldo})

    # el signo: si hay columna de saldo, manda el saldo; si no, el signo del valor o la palabra (cheque, cuota, consignación...)
    hay_saldo = sum(1 for x in movs if x["saldo"] is not None) >= max(1, len(movs) // 2)
    if movs and hay_saldo:
        prev = saldo_ant
        if prev is None and movs[0]["saldo"] is not None:
            m0 = movs[0]
            v = m0["deb"] or m0["cred"]
            # el primer saldo: ¿sumó o restó? se decide por la palabra
            resta = bool(CARGO_TXT.search(sin_tildes(m0["desc"]))) and not ABONO_TXT.search(sin_tildes(m0["desc"])) if not m0["deb"] else True
            prev = round(m0["saldo"] + v if resta else m0["saldo"] - v, 2)
            saldo_ant = prev
            avisos.append("El saldo anterior no venía escrito: se calculó con el primer movimiento.")
        for x in movs:
            v = x["deb"] or x["cred"]
            if x["saldo"] is not None and prev is not None:
                d = round(x["saldo"] - prev, 2)
                if abs(abs(d) - v) < 0.6:
                    x["deb"], x["cred"] = (v, 0.0) if d < 0 else (0.0, v)
                prev = x["saldo"]
            elif prev is not None:
                prev = round(prev + x["cred"] - x["deb"], 2)
    elif movs and all(x["cred"] and not x["deb"] for x in movs):
        # todo vino positivo y sin saldo: se separa por la palabra
        for x in movs:
            if CARGO_TXT.search(sin_tildes(x["desc"])) and not ABONO_TXT.search(sin_tildes(x["desc"])):
                x["deb"], x["cred"] = x["cred"], 0.0
        avisos.append("Los valores no traían signo: los cargos se reconocieron por la descripción. Revíselos.")

    if saldo_ant is None:
        saldo_ant = 0
        avisos.append("No se encontró el saldo anterior. Escríbalo.")
    calc = round(saldo_ant + sum(x["cred"] - x["deb"] for x in movs), 2)
    if saldo_fin is None and movs and movs[-1]["saldo"] is not None:
        saldo_fin = movs[-1]["saldo"]
    if not movs:
        avisos.append("No se encontraron movimientos. Revise que el archivo tenga una columna de fecha y otra de valor.")

    # mes del extracto: el de HASTA o el que más se repite en los movimientos
    cuenta_mes = {}
    for x in movs:
        cuenta_mes[x["fecha"][:7]] = cuenta_mes.get(x["fecha"][:7], 0) + 1
    periodo = periodo_ref or (max(cuenta_mes, key=cuenta_mes.get) if cuenta_mes else date.today().strftime("%Y-%m"))

    filas = [{"id": "x" + secrets.token_hex(4), "fecha": x["fecha"], "desc": x["desc"], "deb": round(x["deb"]), "cred": round(x["cred"]), "error": False} for x in movs]
    return {"banco": banco, "numero": numero, "tipo": tipo, "periodo": periodo, "saldo_inicial": round(saldo_ant),
            "saldo_final_leido": None if saldo_fin is None else round(saldo_fin), "saldo_final_calc": round(calc),
            "cuadra": saldo_fin is not None and abs(round(calc) - round(saldo_fin)) < 1, "filas": filas, "avisos": avisos}


# ---------------------------------------------------------------- instalar en la app
def instalar(ns):
    """El extracto se sube dentro de Conciliación bancaria: cada quien (aprendiz o instructor) lo sube para SU cuenta y mes."""
    app, db, rows = ns["app"], ns["db"], ns["rows"]
    login_requerido = ns["login_requerido"]

    def F(n):
        return ns[n]

    listo = {"ok": False}

    def asegurar():
        if listo["ok"]:
            return
        c = db()
        cols = {r[1] for r in c.execute("PRAGMA table_info(extractos)")}
        if "subido_por" not in cols:
            c.execute("ALTER TABLE extractos ADD COLUMN subido_por INTEGER")
        if "archivo" not in cols:
            c.execute("ALTER TABLE extractos ADD COLUMN archivo TEXT")
        c.commit()
        listo["ok"] = True

    # El extracto de una cuenta: primero el que se subió para ESA cuenta; si no hay, el que publicó el instructor (como antes).
    extracto_antes = ns["extracto"]

    def errores_del_instructor(x):
        """Errores del banco: el aprendiz que sube el extracto toma las marcas «¿Error del banco?» que el instructor
        puso al subir ese mismo extracto en su libro (misma fecha y mismo valor, mismo mes). Prefiere su ficha."""
        try:
            c = db()
            u = c.execute("SELECT role FROM users WHERE id=?", (x.get("subido_por"),)).fetchone() if x.get("subido_por") else None
            if not x.get("subido_por") or (u and u["role"] == "instructor"):
                return x
            g0 = c.execute("SELECT e.grupo_id FROM bancos b JOIN empresas e ON e.id=b.empresa_id WHERE b.id=?", (x["banco_id"],)).fetchone()
            g0 = g0["grupo_id"] if g0 else None
            refs = c.execute("SELECT x.filas, COALESCE(e.grupo_id, e.id) grupo_id FROM extractos x JOIN users u ON u.id=x.subido_por JOIN bancos b ON b.id=x.banco_id "
                             "JOIN empresas e ON e.id=b.empresa_id WHERE x.periodo=? AND u.role='instructor' AND x.banco_id<>?",
                             (x["periodo"], x["banco_id"])).fetchall()
            if any(r["grupo_id"] == g0 for r in refs):
                refs = [r for r in refs if r["grupo_id"] == g0]
            marcas = set()
            for r in refs:
                for f in json.loads(r["filas"] or "[]"):
                    if f.get("error"):
                        marcas.add(((f.get("fecha") or "")[:10], round(float(f.get("deb") or 0)), round(float(f.get("cred") or 0))))
            for f in x["filas"]:
                if ((f.get("fecha") or "")[:10], round(float(f.get("deb") or 0)), round(float(f.get("cred") or 0))) in marcas:
                    f["error"] = True
        except Exception:  # noqa: BLE001
            app.logger.exception("errores del instructor")
        return x

    def extracto(bid, periodo, crear=False):
        try:
            if bid and F("banco_ext")(bid) != bid:
                x = db().execute("SELECT * FROM extractos WHERE banco_id=? AND periodo=?", (bid, periodo)).fetchone()
                if x:
                    x = dict(x)
                    x["filas"] = json.loads(x["filas"] or "[]")
                    return errores_del_instructor(x)
        except Exception:  # noqa: BLE001
            app.logger.exception("extracto propio")
        x = extracto_antes(bid, periodo, crear)
        if x and x.get("id") and x.get("subido_por"):
            x = errores_del_instructor(x)
        return x

    ns["extracto"] = extracto

    @app.post("/api/extracto_subir/leer")
    @login_requerido
    def es_leer():
        d = request.get_json(force=True) or {}
        r = d.get("renglones")
        if not isinstance(r, list) or not r:
            abort(400, "El archivo llegó vacío")
        return jsonify(leer_extracto(r[:5000], d.get("nombre") or "", bool(d.get("pdf"))))

    @app.get("/api/extracto_subir")
    @login_requerido
    def es_estado():
        asegurar()
        e = F("empresa_actual")()
        bid = int(request.args.get("banco_id") or 0)
        F("banco_de")(e["id"], bid)
        p = F("periodo_ok")(request.args.get("periodo"))
        x = extracto(bid, p)
        visible = bool(x and (x["publicado"] or g.u["role"] == "instructor"))
        propio = bool(x and x.get("banco_id") == bid and x.get("subido_por"))
        c = db().execute("SELECT estado FROM conciliaciones WHERE banco_id=? AND periodo=?", (bid, p)).fetchone()
        return jsonify({"hay": visible, "propio": propio, "archivo": (x or {}).get("archivo") if propio else None,
                        "puede_cambiar": (not visible) or (propio and not (c and c["estado"] == "cerrada"))})

    @app.put("/api/extracto_subir")
    @login_requerido
    def es_guardar():
        asegurar()
        e = F("empresa_actual")()
        F("exige")("conciliacion")
        d = request.get_json(force=True) or {}
        bid = int(d.get("banco_id") or 0)
        F("banco_de")(e["id"], bid)
        p = F("periodo_ok")(d.get("periodo"))
        x = extracto(bid, p)
        if x and not (x.get("banco_id") == bid and x.get("subido_por")) and (x["publicado"] or g.u["role"] == "instructor") and g.u["role"] != "instructor":
            abort(400, "Esta cuenta ya tiene el extracto de ese mes")
        c = db().execute("SELECT estado FROM conciliaciones WHERE banco_id=? AND periodo=?", (bid, p)).fetchone()
        if c and c["estado"] == "cerrada" and g.u["role"] != "instructor":
            abort(400, "Esta conciliación ya está cerrada")
        filas = []
        for f in d.get("filas") or []:
            deb, cred = F("pesos")(f.get("deb")), F("pesos")(f.get("cred"))
            if not deb and not cred:
                continue
            fid = str(f.get("id") or "")
            if not re.match(r"^x[0-9a-z]+$", fid):
                fid = "x" + secrets.token_hex(4)
            filas.append({"id": fid, "fecha": (f.get("fecha") or "")[:10], "desc": (f.get("desc") or "").strip()[:90], "deb": deb, "cred": cred, "error": bool(f.get("error"))})
        if not filas:
            abort(400, "El extracto no tiene movimientos")
        filas.sort(key=lambda f: f["fecha"])
        db().execute("INSERT INTO extractos(empresa_id,banco_id,periodo,saldo_inicial,filas,publicado,actualizado,subido_por,archivo) VALUES(?,?,?,?,?,1,?,?,?) "
                     "ON CONFLICT(banco_id,periodo) DO UPDATE SET saldo_inicial=excluded.saldo_inicial, filas=excluded.filas, publicado=1, "
                     "actualizado=excluded.actualizado, subido_por=excluded.subido_por, archivo=excluded.archivo",
                     (e["id"], bid, p, F("pesos")(d.get("saldo_inicial")), json.dumps(filas, ensure_ascii=False), F("ahora")(), g.u["id"], (d.get("archivo") or "")[:120]))
        db().commit()
        return jsonify({"ok": True})

    # Lista de extractos del libro: también los que se subieron para una cuenta propia.
    def api_extractos_v3():
        e = F("empresa_actual")()
        c = db()
        out, vistos = [], set()
        for b in rows(c.execute("SELECT * FROM bancos WHERE empresa_id=? ORDER BY id", (e["id"],))):
            for t in dict.fromkeys((b["id"], F("banco_ext")(b["id"]))):
                q = "SELECT id, periodo, saldo_inicial, publicado, actualizado FROM extractos WHERE banco_id=?"
                if g.u["role"] != "instructor":
                    q += " AND publicado=1"
                for x in rows(c.execute(q, (t,))):
                    if (b["id"], x["periodo"]) in vistos:
                        continue
                    vistos.add((b["id"], x["periodo"]))
                    x.update({"banco_id": b["id"], "banco": b["nombre"]})
                    out.append(x)
        out.sort(key=lambda x: x["periodo"], reverse=True)
        return jsonify(out)

    app.view_functions["api_extractos"] = login_requerido(api_extractos_v3)

"""Conciliación como en la vida real: ERROR DE LA EMPRESA (2026-12-02).

Antes, si la empresa registró un movimiento por un valor equivocado (p. ej. la consignación de 1.530.000 que el banco
muestra por 1.350.000), el aprendiz tenía que ANULAR el documento y registrarlo de nuevo antes del punteo, porque el
punteo solo empareja valores exactos. En una empresa real no se anula: la diferencia se corrige con el asiento de ajuste.

Ahora el sistema reconoce el error de la empresa:
- Una línea del libro y una del extracto que quedaron sin pareja, en el mismo sentido (entra/crédito o sale/débito),
  y que son el mismo movimiento: un cheque con el mismo número, o (si no es cheque) fechas a 5 días o menos, valores
  parecidos (el menor es al menos la mitad del mayor) y una diferencia que se divide por 9 (regla del 9).
- En el punteo NO se marcan (no tienen el mismo valor). En el Paso 2 las dos se clasifican «Error de la empresa».
- Paso 3: «(±) Errores de la empresa» del lado de los libros (valor del banco − valor de la empresa; negativo si resta).
- Paso 4: el asiento de ajuste incluye la corrección (p. ej. 413505 D 180.000 / Bancos C 180.000).
- Si el aprendiz ya corrigió el documento (anuló y registró de nuevo), no hay error y todo sigue como antes.

Se instala al final de la app:  import error_empresa; error_empresa.instalar(globals())
No crea tablas ni cambia datos.
"""
import json
import re
from datetime import date

from flask import g, request

CLASE = "empresa"
CAMPO = "errores_empresa"


def _dias(a, b):
    try:
        return abs(date.fromisoformat((a or "")[:10]).toordinal() - date.fromisoformat((b or "")[:10]).toordinal())
    except ValueError:
        return 99


def _cheque_libro(r):
    m = re.search(r"CH-?\s*0*(\d{3,})", r.get("doc") or "", re.I)
    return m.group(1) if m else None


def _mismo_cheque(l, e):
    n = _cheque_libro(l)
    return bool(n) and re.search(r"(?<!\d)0*" + re.escape(n) + r"(?!\d)", e.get("desc") or "") is not None


def pares_error_empresa(libro, ext, ok_libro, ok_ext):
    """Parejas (línea del libro, línea del extracto) que son el mismo movimiento registrado con otro valor por la empresa."""
    libres_l = [r for r in libro if r["id"] not in ok_libro and not r.get("prev")]
    libres_e = [e for e in ext if e["id"] not in ok_ext and not e.get("error")]
    usados, pares = set(), []
    for l in sorted(libres_l, key=lambda r: r["fecha"]):
        vl = round(l["deb"] or l["cred"])
        cands = []
        for e in libres_e:
            if e["id"] in usados:
                continue
            if l["deb"] and not e["cred"] or l["cred"] and not e["deb"]:
                continue  # sentido contrario (espejo)
            ve = round(e["cred"] if l["deb"] else e["deb"])
            if not ve or ve == vl:
                continue
            if l["cred"] and _cheque_libro(l):
                cheque, regla9 = _mismo_cheque(l, e), False   # un cheque solo se empareja con su mismo número
            else:
                cheque = False
                regla9 = (abs(vl - ve) % 9 == 0 and min(vl, ve) / max(vl, ve) >= 0.5 and _dias(l["fecha"], e["fecha"]) <= 5)
            if cheque or regla9:
                cands.append((0 if cheque else 1, _dias(l["fecha"], e["fecha"]), abs(vl - ve), e))
        if cands:
            e = min(cands, key=lambda c: c[:3])[3]
            usados.add(e["id"])
            pares.append((l, e))
    return pares


def instalar(ns):
    app = ns["app"]
    sol0 = ns["solucion"]
    rev0 = ns["revisar_paso"]
    CAMPOS = ns["CAMPOS_ESTADO"]
    if CAMPO not in CAMPOS:
        CAMPOS.insert(CAMPOS.index("ajustado_libros"), CAMPO)

    try:  # nombres y explicaciones para la revisión del instructor
        import conciliacion_rev as cr
        cr.NOMBRE_CLASE[CLASE] = "Error de la empresa (en libros)"
        cr.EXPLICA_CLASE[CLASE] = ("Error de la empresa: el movimiento está en los dos lados, pero la empresa lo registró por otro valor "
                                   "(regla del 9 o mismo número de cheque). Las dos líneas quedan sin marcar en el punteo, la diferencia "
                                   "va en «Errores de la empresa» del lado de los libros y se corrige en el asiento de ajuste.")
        cr.EXPLICA_CAMPO[CAMPO] = ("(±) Errores de la empresa", "Valor del banco − valor que registró la empresa. Si la empresa registró de más "
                                   "una consignación (o de menos un cheque), es negativo: resta del saldo de libros.")
        cr.EXPLICA_CAMPO["ajustado_libros"] = ("= Saldo ajustado (libros)", "Saldo libros + notas crédito − notas débito ± errores de la empresa. "
                                               "Debe dar igual al ajustado del extracto.")
    except Exception:  # noqa: BLE001
        app.logger.exception("error_empresa: nombres")

    def solucion(libro, ext, libro_ini, ext_ini):
        sol = sol0(libro, ext, libro_ini, ext_ini)
        pares = pares_error_empresa(libro, ext, sol["ok_libro"], sol["ok_ext"])
        st = sol["estado"]
        st[CAMPO] = 0
        sol["pares_empresa"] = []
        if not pares:
            return sol
        quitar = {e["id"] for _, e in pares}
        corr_d = corr_c = 0
        notas = [n for n in sol["notas"] if n["id"] not in quitar]
        for l, e in pares:
            sol["clase"][f"l{l['id']}"] = CLASE
            sol["clase"][f"e{e['id']}"] = CLASE
            st["transito"] -= l["deb"]
            st["pendientes"] -= l["cred"]
            st["notas_credito"] -= e["cred"]
            st["notas_debito"] -= e["deb"]
            corr = (e["cred"] - e["deb"]) - (l["deb"] - l["cred"])   # lo que hay que sumar al banco en libros
            st[CAMPO] += corr
            if corr > 0:
                corr_d += corr
            else:
                corr_c += -corr
            v_l, v_e = l["deb"] or l["cred"], e["cred"] or e["deb"]
            pz = lambda v: f"{v:,.0f}".replace(",", ".")  # noqa: E731
            contra = None
            try:  # la cuenta contraria del documento mal registrado (p. ej. 413505 Ventas): ahí va la corrección
                r = ns["db"]().execute("SELECT cuenta FROM asientos WHERE documento_id=? AND banco_id IS NULL ORDER BY id LIMIT 1",
                                       (l.get("documento_id"),)).fetchone()
                contra = r[0] if r else None
            except Exception:  # noqa: BLE001
                pass
            notas.append({"id": "ee_" + str(l["id"]), "fecha": e.get("fecha"), "error": False, "empresa": True, "cuenta_contra": contra,
                          "desc": f"Corrección error de la empresa: {l['doc']} registrado por {pz(v_l)}; el banco muestra {pz(v_e)}",
                          "deb": -corr if corr < 0 else 0, "cred": corr if corr > 0 else 0, "cta": "x"})
            sol["pares_empresa"].append({"libro": l["id"], "ext": e["id"], "correccion": corr})
        st["ajustado_extracto"] = round(st["saldo_extracto"] + st["transito"] - st["pendientes"] + st["errores"], 2)
        st["ajustado_libros"] = round(st["saldo_libros"] + st["notas_credito"] - st["notas_debito"] + st[CAMPO], 2)
        sol["notas"] = notas
        sol["nc"] = st["notas_credito"] + corr_d
        sol["nd"] = st["notas_debito"] + corr_c
        sol["diferencia"] = round(st["ajustado_extracto"] - st["ajustado_libros"], 2)
        sol["cuadra"] = round(st["ajustado_extracto"]) == round(st["ajustado_libros"])
        return sol

    def revisar_paso(paso, datos, sol, banco, libro_ids):
        if paso == "estado":
            val = dict(datos.get("estado_val") or {})
            if val.get(CAMPO) in (None, "") and round(sol["estado"].get(CAMPO) or 0) == 0:
                val[CAMPO] = 0   # meses sin error de la empresa: la casilla nueva puede quedar vacía
            datos = dict(datos, estado_val=val)
        ok, det = rev0(paso, datos, sol, banco, libro_ids)
        if paso == "asiento" and sol.get("pares_empresa") and det.get("msgs"):
            det["msgs"] = [m.replace("a las notas crédito.", "a las notas crédito más las correcciones de errores de la empresa.")
                            .replace("a las notas débito.", "a las notas débito más las correcciones de errores de la empresa.") for m in det["msgs"]]
        return ok, det

    ns["solucion"] = solucion
    ns["revisar_paso"] = revisar_paso

    # Al quedar bien el punteo, las líneas del libro con error de la empresa quedan como «ya concilidas»: el mes siguiente no
    # aparecen como pendientes (la corrección quedó en el asiento de ajuste).
    @app.after_request
    def _ee_punteo(resp):
        try:
            if request.path != "/api/conciliacion/revisar" or request.method != "POST" or resp.status_code >= 400:
                return resp
            d = request.get_json(silent=True) or {}
            r = resp.get_json(silent=True) or {}
            if d.get("paso") != "punteo" or not r.get("ok"):
                return resp
            e = ns["empresa_actual"]()
            bid, p = int(d.get("banco_id") or 0), d.get("periodo")
            x, datos, fila, libro, ext, libro_ini = ns["base_conciliacion"](bid, p)
            if not x:
                return resp
            sol = solucion(libro, ext, libro_ini, x["saldo_inicial"])
            ids = [pp["libro"] for pp in sol.get("pares_empresa") or []]
            if ids:
                datos["ok_libro_ref"] = sorted(set(datos.get("ok_libro_ref", [])) | set(ids))
                ns["_guardar_datos"](e["id"], bid, p, datos)
                ns["db"]().commit()
        except Exception:  # noqa: BLE001
            app.logger.exception("error_empresa: punteo")
        return resp

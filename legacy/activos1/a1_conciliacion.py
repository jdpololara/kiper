"""Lógica de la conciliación bancaria (tomada del módulo de conciliación del instructor).

No depende de Flask ni de Django: recibe el trabajo del aprendiz como un dict
(el mismo JSON que guarda la página) y devuelve la conciliación y los ajustes.

Estructura del trabajo:
{
  "libroIni": 35000000, "extIni": 35000000,
  "libro": [{"id","fecha","doc","det","deb","cred","ok","prev"}],
  "ext":   [{"id","fecha","desc","deb","cred","ok","cta"}]
}
libro.deb = entra al banco, libro.cred = sale.
ext.deb = el banco nos resta (nota débito), ext.cred = nos suma (nota crédito).
prev = partida pendiente del mes anterior: ya está en el saldo inicial, solo se puntea.
"""
import re

CUENTA_BANCOS = "111005 Bancos"


def _v(x):
    try:
        return float(x or 0)
    except (TypeError, ValueError):
        return 0.0


def es_error_banco(fila):
    return bool(re.search(r"error", fila.get("cta") or "", re.I))


def tipo_partida_libro(fila):
    if _v(fila.get("deb")) > 0:
        return "Consignación en tránsito"
    texto = f"{fila.get('doc') or ''} {fila.get('det') or ''}"
    if re.match(r"^\s*ch", fila.get("doc") or "", re.I) or re.search(r"cheque", texto, re.I):
        return "Cheque pendiente de cobro"
    return "Pago aún no debitado"


def calcular(trabajo):
    libro = trabajo.get("libro") or []
    ext = trabajo.get("ext") or []
    saldo_libros = _v(trabajo.get("libroIni")) + sum(
        _v(r.get("deb")) - _v(r.get("cred")) for r in libro if not r.get("prev"))
    saldo_extracto = _v(trabajo.get("extIni")) + sum(
        _v(r.get("cred")) - _v(r.get("deb")) for r in ext)

    transito = [r for r in libro if not r.get("ok") and _v(r.get("deb")) > 0]
    pendientes = [r for r in libro if not r.get("ok") and _v(r.get("cred")) > 0]
    ext_sin = [r for r in ext if not r.get("ok") and (_v(r.get("deb")) > 0 or _v(r.get("cred")) > 0)]
    errores = [r for r in ext_sin if es_error_banco(r)]
    notas = [r for r in ext_sin if not es_error_banco(r)]

    ajustado_ext = (saldo_extracto
                    + sum(_v(r["deb"]) for r in transito)
                    - sum(_v(r["cred"]) for r in pendientes)
                    + sum(_v(r.get("deb")) - _v(r.get("cred")) for r in errores))
    ajustado_lib = saldo_libros + sum(_v(r.get("cred")) - _v(r.get("deb")) for r in notas)

    punteo = {
        "entradas_libro": sum(_v(r.get("deb")) for r in libro if r.get("ok")),
        "entradas_extracto": sum(_v(r.get("cred")) for r in ext if r.get("ok")),
        "salidas_libro": sum(_v(r.get("cred")) for r in libro if r.get("ok")),
        "salidas_extracto": sum(_v(r.get("deb")) for r in ext if r.get("ok")),
    }
    punteo["cuadra"] = (round(punteo["entradas_libro"]) == round(punteo["entradas_extracto"])
                        and round(punteo["salidas_libro"]) == round(punteo["salidas_extracto"]))

    marcados = sum(1 for r in libro if r.get("ok")) + sum(1 for r in ext if r.get("ok"))
    return {
        "marcados": marcados,
        "saldo_libros": round(saldo_libros, 2),
        "saldo_extracto": round(saldo_extracto, 2),
        "transito": transito, "pendientes": pendientes,
        "errores_banco": errores, "notas": notas,
        "ajustado_extracto": round(ajustado_ext, 2),
        "ajustado_libros": round(ajustado_lib, 2),
        "diferencia": round(ajustado_ext - ajustado_lib, 2),
        "cuadra": round(ajustado_ext) == round(ajustado_lib),
        "punteo": punteo,
        "asientos": asientos_ajuste(notas),
    }


def asientos_ajuste(notas):
    """Un comprobante: contrapartidas de cada nota y 111005 consolidado."""
    lineas, deb_bancos, cred_bancos, faltan = [], 0.0, 0.0, 0
    for r in notas:
        cta = (r.get("cta") or "").strip()
        if not cta:
            faltan += 1
            cta = "(falta la cuenta)"
        if _v(r.get("deb")) > 0:
            lineas.append({"cuenta": cta, "concepto": r.get("desc", ""), "debito": _v(r["deb"]), "credito": 0})
            cred_bancos += _v(r["deb"])
        if _v(r.get("cred")) > 0:
            lineas.append({"cuenta": cta, "concepto": r.get("desc", ""), "debito": 0, "credito": _v(r["cred"])})
            deb_bancos += _v(r["cred"])
    if deb_bancos:
        lineas.insert(0, {"cuenta": CUENTA_BANCOS, "concepto": "Notas crédito del extracto", "debito": deb_bancos, "credito": 0})
    if cred_bancos:
        lineas.append({"cuenta": CUENTA_BANCOS, "concepto": "Notas débito del extracto", "debito": 0, "credito": cred_bancos})
    total_d = sum(l["debito"] for l in lineas)
    total_c = sum(l["credito"] for l in lineas)
    return {"lineas": lineas, "total_debito": total_d, "total_credito": total_c,
            "sumas_iguales": round(total_d) == round(total_c), "faltan_cuentas": faltan}


def caso_ejemplo(tipo, x=649100):
    """Casos del curso (Plan ajustado, Anexo B). x = CONS-0002 del grupo."""
    def L(f, d, t, deb=0, cred=0, prev=False):
        return {"fecha": f, "doc": d, "det": t, "deb": deb, "cred": cred, "ok": False, "prev": prev}

    def E(f, t, deb=0, cred=0):
        return {"fecha": f, "desc": t, "deb": deb, "cred": cred, "ok": False, "cta": ""}

    if tipo == "oct":
        datos = dict(periodo="Octubre de 2026", libroIni=35000000, extIni=35000000, libro=[
            L("2026-10-30", "CONS-0001", "Consignación del saldo inicial de caja", 1800000),
            L("2026-10-30", "FV-0107", "Transferencia de Diana Molina", 238000),
            L("2026-10-31", "CONS-0002", "Consignación después del arqueo", x)], ext=[
            E("2026-10-29", "Transferencia recibida Colegio San José", cred=500000),
            E("2026-10-30", "Consignación en efectivo CONS-0001", cred=1800000),
            E("2026-10-30", "Transferencia recibida Diana Molina", cred=238000),
            E("2026-10-31", "Cuota de manejo", deb=18000),
            E("2026-10-31", "IVA cuota de manejo", deb=3420)])
    elif tipo == "nov":
        datos = dict(periodo="Noviembre de 2026", libroIni=37516580 + x, extIni=37516580, libro=[
            L("2026-10-31", "CONS-0002", "Consignación en tránsito de octubre", x, prev=True),
            L("2026-11-09", "CONS-0003", "Consignación FV-0109 Martín Cárdenas", 952000),
            L("2026-11-09", "CH-0004", "Papelería Central SAS, FE-2250", cred=1428000),
            L("2026-11-10", "TR FE-4620", "Transferencia a Tecnología Express SAS", cred=690000),
            L("2026-11-10", "TR FE-8812", "Transferencia a Distribuidora La Economía", cred=297500),
            L("2026-11-10", "FV-0110", "Transferencia de Colegio Santa Fe SAS", 1080000),
            L("2026-11-10", "CONS-0004", "Consignación FV-0111 Paula Herrera", 357000),
            L("2026-11-11", "CH-0002", "Apertura de caja menor", cred=1000000),
            L("2026-11-12", "CH-0003", "Reembolso de caja menor", cred=210000),
            L("2026-11-30", "CONS-0005", "Consignación FV-0113", 595000)], ext=[
            E("2026-11-03", "Consignación en efectivo", cred=x),
            E("2026-11-09", "Consignación en efectivo", cred=952000),
            E("2026-11-10", "Consignación en efectivo", cred=357000),
            E("2026-11-10", "Transferencia enviada Tecnología Express", deb=690000),
            E("2026-11-10", "Transferencia enviada Distribuidora La Economía", deb=297500),
            E("2026-11-10", "Transferencia recibida Colegio Santa Fe", cred=1080000),
            E("2026-11-11", "Cheque pagado No. 0002", deb=1000000),
            E("2026-11-12", "Cheque pagado No. 0003", deb=210000),
            E("2026-11-30", "GMF 4 x 1.000", deb=8790),
            E("2026-11-30", "Cuota de manejo", deb=18000),
            E("2026-11-30", "IVA cuota de manejo", deb=3420),
            E("2026-11-30", "Chequera", deb=45000),
            E("2026-11-30", "IVA chequera", deb=8550),
            E("2026-11-30", "Intereses", cred=12000),
            E("2026-11-30", "Retención en la fuente sobre intereses", deb=840)])
    else:
        datos = dict(periodo="", libroIni=0, extIni=0, libro=[], ext=[])
    for i, r in enumerate(datos["libro"]):
        r["id"] = f"l{i + 1}"
    for i, r in enumerate(datos["ext"]):
        r["id"] = f"e{i + 1}"
    datos["banco"] = "Bancolombia · cuenta corriente"
    return datos

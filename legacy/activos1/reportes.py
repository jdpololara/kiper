"""Catálogo PUC completo y sección «Reportes» (compartido por Activos I y Activos II).

Este archivo es IGUAL en /home/kiper/activos1 y /home/kiper/activos2 (los dos talleres corren en el mismo
proceso y Python carga un solo módulo «reportes»), así que no guarda nada propio de un taller a nivel de módulo:
todo lo de cada taller llega por instalar(app, ...).

- PUC: puc_completo.json (decreto 2650 de 1993: clases, grupos, cuentas y subcuentas). Es un catálogo de consulta
  común a todas las empresas; la tabla «cuentas» de cada libro sigue siendo «las cuentas que usa la empresa».
  Una subcuenta del catálogo se agrega sola al libro la primera vez que se usa (asegurar_cuenta), así no se tocan
  las cuentas que ya tienen los aprendices ni las claves de las prácticas.
- Reportes: cada reporte se calcula aquí con el libro que el usuario tiene abierto (empresa_actual: su libro, el de
  la práctica activa o el que el instructor está viendo), filtrado por periodo, y se entrega como JSON (pantalla e
  impresión) o como Excel.
"""
import json
import os
import re
from datetime import date, datetime, timedelta

from flask import Response, jsonify, request

AQUI = os.path.dirname(os.path.abspath(__file__))
with open(os.path.join(AQUI, "puc_completo.json"), encoding="utf-8") as _f:
    PUC_LISTA = json.load(_f)                       # [[codigo, nombre, naturaleza], ...]
CAT = {c: n for c, n, _ in PUC_LISTA}
NAT = {c: t for c, _, t in PUC_LISTA}
NIVELES = {1: "Clase", 2: "Grupo", 4: "Cuenta", 6: "Subcuenta"}


def nombre_libro(cta):
    """Nombre con que entra una subcuenta del catálogo al libro: «Cuenta - Subcuenta» (como las que ya traía el taller)."""
    if len(cta) == 6 and cta[:4] in CAT:
        return f"{CAT[cta[:4]]} - {CAT[cta][:1].lower() + CAT[cta][1:]}"
    return CAT.get(cta, cta)


def asegurar_cuenta(con, eid, cta):
    """True si la cuenta está en el libro; si no está pero es una subcuenta del PUC, la agrega y devuelve True."""
    cta = str(cta or "")
    if con.execute("SELECT 1 FROM cuentas WHERE empresa_id=? AND codigo=?", (eid, cta)).fetchone():
        return True
    if len(cta) == 6 and cta in CAT:
        con.execute("INSERT OR IGNORE INTO cuentas(empresa_id,codigo,nombre,naturaleza) VALUES(?,?,?,?)", (eid, cta, nombre_libro(cta), NAT[cta]))
        return True
    return False


# ---------------------------------------------------------------- catálogo de reportes
# clave: (categoría, título, descripción, modo, solo_A2)  modo: periodo | corte | sin
REPORTES = {
    # Ventas
    "ventas_generales": ("ventas", "Ventas generales", "Todas las facturas de venta y ventas POS del periodo con su valor antes de IVA, IVA y total.", "periodo", False),
    "ventas_cliente": ("ventas", "Ventas por cliente", "Cuánto le vendió a cada cliente en el periodo.", "periodo", False),
    "ventas_producto": ("ventas", "Ventas por producto", "Cantidades y valores vendidos de cada producto o servicio.", "periodo", False),
    "rentabilidad_producto": ("ventas", "Rentabilidad por producto", "Venta, costo, utilidad y margen de cada producto.", "periodo", False),
    "ventas_vendedor": ("ventas", "Ventas por vendedor", "Ventas de cada vendedor o de quien elaboró el documento.", "periodo", False),
    "ventas_medio": ("ventas", "Ventas por medio de pago", "Efectivo, tarjetas, transferencias y crédito (los pagos combinados se reparten).", "periodo", False),
    "ventas_dia": ("ventas", "Ventas por día", "Total vendido cada día del periodo.", "periodo", False),
    "ventas_mes": ("ventas", "Ventas por mes", "Total vendido cada mes (útil con el periodo «Año»).", "periodo", False),
    "devoluciones_ventas": ("ventas", "Devoluciones en ventas", "Notas crédito por devoluciones de clientes.", "periodo", True),
    # Administrativos
    "cxc": ("administrativos", "Cuentas por cobrar", "Facturas a crédito con saldo pendiente a la fecha de corte.", "corte", False),
    "cxp": ("administrativos", "Cuentas por pagar", "Facturas de compra a crédito con saldo pendiente a la fecha de corte.", "corte", False),
    "compras_generales": ("administrativos", "Compras generales", "Todas las facturas de compra del periodo.", "periodo", False),
    "compras_proveedor": ("administrativos", "Compras por proveedor", "Cuánto le compró a cada proveedor.", "periodo", False),
    "pagos_recibidos": ("administrativos", "Pagos recibidos", "Recibos de caja del periodo (abonos de clientes y otros ingresos).", "periodo", False),
    "pagos_realizados": ("administrativos", "Pagos realizados", "Comprobantes de egreso del periodo.", "periodo", False),
    "inventario_valorizado": ("administrativos", "Inventario valorizado", "Existencias, costo unitario y valor de cada producto (saldo actual).", "sin", False),
    "turnos_caja": ("administrativos", "Turnos de caja (POS)", "Aperturas y cierres de caja con su sobrante o faltante.", "periodo", False),
    "kardex_movimientos": ("administrativos", "Movimientos de inventario (kárdex)", "Entradas y salidas de inventario del periodo por producto.", "periodo", True),
    "activos_fijos": ("administrativos", "Activos fijos y depreciación", "Costo, depreciación acumulada y valor en libros de cada activo a la fecha de corte.", "corte", True),
    # Financieros
    "flujo_efectivo": ("financieros", "Flujo de efectivo", "Saldo inicial, entradas, salidas y saldo final de caja y bancos, y de dónde vino y a dónde fue el dinero.", "periodo", False),
    # Contables
    "estado_situacion": ("contables", "Estado de situación financiera", "Activos, pasivos y patrimonio a la fecha de corte (balance general).", "corte", False),
    "estado_resultados": ("contables", "Estado de resultados", "Ingresos, costos, gastos y utilidad del periodo.", "periodo", False),
    "balance_prueba": ("contables", "Balance de prueba", "Saldo anterior, débitos, créditos y saldo final por clase, grupo, cuenta y subcuenta.", "periodo", False),
    "balance_tercero": ("contables", "Balance de prueba por tercero", "Saldos de cada cuenta separados por tercero.", "periodo", False),
    "libro_diario": ("contables", "Libro diario", "Todos los asientos del periodo en orden de fecha.", "periodo", False),
    "libro_mayor": ("contables", "Libro mayor y balances", "Saldo anterior, movimientos y saldo final de cada cuenta de 4 dígitos.", "periodo", False),
    "auxiliar_cuenta": ("contables", "Auxiliar por cuenta", "Movimientos de cada subcuenta con su saldo acumulado.", "periodo", False),
    "auxiliar_tercero": ("contables", "Auxiliar por tercero", "Movimientos de cada tercero con su saldo acumulado.", "periodo", False),
    "comprobantes_tipo": ("contables", "Comprobantes por tipo", "Cuántos documentos de cada tipo se hicieron y por cuánto.", "periodo", False),
    "documentos_anulados": ("contables", "Documentos anulados", "Documentos anulados en el periodo.", "periodo", False),
    "catalogo_puc": ("contables", "Catálogo de cuentas (PUC)", "Plan Único de Cuentas completo, con las cuentas que usa la empresa y su saldo.", "corte", False),
    # Fiscales
    "iva": ("fiscales", "IVA generado y descontable", "IVA de ventas y de compras por tarifa y saldo de la cuenta 2408.", "periodo", False),
    "retenciones_practicadas": ("fiscales", "Retenciones practicadas (borrador formulario 350)", "Retenciones en la fuente que la empresa practicó y debe declarar (cuentas 2365, 2367, 2368).", "periodo", False),
    "retenciones_a_favor": ("fiscales", "Retenciones que le practicaron", "Anticipos y retenciones a favor de la empresa (cuenta 1355).", "periodo", False),
    "auxiliar_impuestos": ("fiscales", "Auxiliar de impuestos", "Movimientos de IVA, retenciones y anticipos del periodo.", "periodo", False),
    # Para trabajar
    "cartera_edades": ("trabajar", "Cartera por edades", "Saldos por cobrar por cliente: sin vencer, 1-30, 31-60, 61-90 y más de 90 días.", "corte", False),
    "cxp_edades": ("trabajar", "Cuentas por pagar por edades", "Saldos por pagar por proveedor según los días de vencimiento.", "corte", False),
    "estado_cuenta": ("trabajar", "Estado de cuenta de un tercero", "Facturas, abonos y saldo de un cliente o proveedor.", "periodo", False),
}
CATEGORIAS = [("ventas", "Ventas"), ("administrativos", "Administrativos"), ("financieros", "Financieros"),
              ("contables", "Contables"), ("fiscales", "Fiscales"), ("trabajar", "Para trabajar")]
MEDIOS = {"efectivo": "Efectivo", "transferencia": "Transferencia", "banco": "Banco / transferencia", "tarjeta": "Tarjeta",
          "tarjeta_credito": "Tarjeta de crédito", "tarjeta_debito": "Tarjeta débito", "credito": "Crédito", "combinado": "Combinado"}


def _items(det):
    if not det:
        return [], {}
    try:
        d = json.loads(det) if isinstance(det, str) else det
    except Exception:
        return [], {}
    if isinstance(d, list):
        return d, {}
    return d.get("items") or [], d


def _f(x):
    return float(x or 0)


def _fecha(s):
    try:
        return datetime.strptime(str(s)[:10], "%Y-%m-%d").date()
    except Exception:
        return None


def _nivel(c):
    return {1: 1, 2: 2, 4: 3, 6: 4}.get(len(c), 5)


def instalar(app, db, empresa_actual, login_requerido, rows, err, taller="A1"):
    A2 = taller == "A2"

    def tablas():
        return {r[0] for r in db().execute("SELECT name FROM sqlite_master WHERE type='table'")}

    # ------------------------------------------------------------ utilidades del libro
    def nombres(eid):
        n = {r["codigo"]: r["nombre"] for r in db().execute("SELECT codigo,nombre FROM cuentas WHERE empresa_id=?", (eid,))}
        return lambda c: n.get(c) or CAT.get(c) or (nombre_libro(c) if len(c) == 6 else "") or c

    def movs(eid, desde=None, hasta=None, extra="", args=()):
        q = ("SELECT a.cuenta, a.tercero_id, SUM(a.debito) d, SUM(a.credito) c FROM asientos a JOIN documentos d ON d.id=a.documento_id "
             "WHERE a.empresa_id=? AND d.estado='activo'")
        p = [eid]
        if desde:
            q += " AND a.fecha>=?"
            p.append(desde)
        if hasta:
            q += " AND a.fecha<=?"
            p.append(hasta)
        q += extra + " GROUP BY a.cuenta, a.tercero_id"
        return db().execute(q, p + list(args)).fetchall()

    def saldos_cta(eid, desde=None, hasta=None):
        s = {}
        for r in movs(eid, desde, hasta):
            x = s.setdefault(r["cuenta"], [0.0, 0.0])
            x[0] += r["d"] or 0
            x[1] += r["c"] or 0
        return s

    def antes(f):
        x = _fecha(f)
        return (x - timedelta(days=1)).isoformat() if x else None

    def terceros(eid):
        return {r["id"]: r for r in db().execute("SELECT id,nombre,doc,tipo FROM terceros WHERE empresa_id=?", (eid,))}

    def docs(eid, tipos, desde, hasta, estado="activo"):
        q = ("SELECT d.*, t.nombre tercero, t.doc nit, u.nombre elaboro FROM documentos d LEFT JOIN terceros t ON t.id=d.tercero_id "
             "LEFT JOIN users u ON u.id=d.usuario_id WHERE d.empresa_id=? AND d.estado=? AND d.tipo IN (%s) AND d.fecha BETWEEN ? AND ? "
             "ORDER BY d.fecha, d.id") % ",".join("?" * len(tipos))
        return db().execute(q, [eid, estado, *tipos, desde, hasta]).fetchall()

    def signo(d):
        return -1 if d["tipo"] in ("NCV", "NCC") else 1

    def fila(c, **k):
        r = {"c": c}
        r.update({a: b for a, b in k.items() if b not in (None, False)})
        return r

    def col(t, tipo="texto"):
        return {"t": t, "tipo": tipo}

    # ------------------------------------------------------------ reportes
    def r_ventas_generales(eid, a):
        tipos = ["FV", "POS"] + ["NCV"]
        F, T = [], [0, 0, 0, 0]
        for d in docs(eid, tipos, a["desde"], a["hasta"]):
            s = signo(d)
            _, det = _items(d["detalle"])
            medio = "Crédito" if d["forma"] == "credito" else ("Combinado" if len(det.get("pagos") or []) > 1 else MEDIOS.get(d["medio"] or "", d["medio"] or ""))
            v = [s * _f(d["subtotal"]), s * _f(d["iva"]), s * _f(d["retencion"]), s * _f(d["total"])]
            T = [x + y for x, y in zip(T, v)]
            F.append(fila([d["fecha"], d["numero"], d["tercero"] or "", d["nit"] or "", medio, *v], h=f"doc/{d['id']}"))
        return dict(columnas=[col("Fecha", "fecha"), col("Número"), col("Cliente"), col("NIT / CC"), col("Forma de pago"), col("Antes de IVA", "dinero"),
                              col("IVA", "dinero"), col("Retención", "dinero"), col("Total", "dinero")],
                    filas=F, total=["Total", "", f"{len(F)} documentos", "", "", *T])

    def _agrupar_ventas(eid, a, clave):
        tipos = ["FV", "POS"] + ["NCV"]
        G = {}
        for d in docs(eid, tipos, a["desde"], a["hasta"]):
            s = signo(d)
            k = clave(d)
            x = G.setdefault(k, [0, 0, 0, 0])
            x[0] += 1 if s > 0 else 0
            x[1] += s * _f(d["subtotal"])
            x[2] += s * _f(d["iva"])
            x[3] += s * _f(d["total"])
        return G

    def r_ventas_cliente(eid, a):
        G = _agrupar_ventas(eid, a, lambda d: (d["tercero"] or "Sin cliente", d["nit"] or ""))
        F = [fila([k[0], k[1], v[0], v[1], v[2], v[3]]) for k, v in sorted(G.items(), key=lambda kv: -kv[1][3])]
        tot = [sum(v[i] for v in G.values()) for i in range(4)]
        return dict(columnas=[col("Cliente"), col("NIT / CC"), col("Facturas", "numero"), col("Antes de IVA", "dinero"), col("IVA", "dinero"), col("Total", "dinero")],
                    filas=F, total=["Total", "", *tot])

    def _items_vendidos(eid, a):
        tipos = ["FV", "POS"] + ["NCV"]
        G = {}
        prods = {p["id"]: p for p in db().execute("SELECT id,codigo,nombre FROM productos WHERE empresa_id=?", (eid,))}
        for d in docs(eid, tipos, a["desde"], a["hasta"]):
            s = signo(d)
            its, _ = _items(d["detalle"])
            for i in its:
                pr = prods.get(i.get("producto_id"))
                k = (pr["codigo"] or "", pr["nombre"]) if pr else (i.get("codigo") or "", i.get("nombre") or i.get("descripcion") or "Sin nombre")
                x = G.setdefault(k, [0, 0, 0, 0])
                cant = _f(i.get("cantidad"))
                x[0] += s * cant
                x[1] += s * _f(i.get("base"))
                x[2] += s * _f(i.get("iva"))
                cu = i.get("costo")
                x[3] += s * _f(cu)
        return G

    def r_ventas_producto(eid, a):
        G = _items_vendidos(eid, a)
        F = [fila([k[0], k[1], v[0], v[1], v[2], v[1] + v[2]]) for k, v in sorted(G.items(), key=lambda kv: -kv[1][1])]
        tot = [sum(v[0] for v in G.values()), sum(v[1] for v in G.values()), sum(v[2] for v in G.values())]
        return dict(columnas=[col("Código"), col("Producto"), col("Cantidad", "numero"), col("Antes de IVA", "dinero"), col("IVA", "dinero"), col("Total", "dinero")],
                    filas=F, total=["Total", "", tot[0], tot[1], tot[2], tot[1] + tot[2]])

    def r_rentabilidad_producto(eid, a):
        G = _items_vendidos(eid, a)
        F = []
        for k, v in sorted(G.items(), key=lambda kv: -(kv[1][1] - kv[1][3])):
            u = v[1] - v[3]
            F.append(fila([k[0], k[1], v[0], v[1], v[3], u, (u / v[1] * 100) if v[1] else None]))
        V, C = sum(v[1] for v in G.values()), sum(v[3] for v in G.values())
        return dict(columnas=[col("Código"), col("Producto"), col("Cantidad", "numero"), col("Ventas", "dinero"), col("Costo", "dinero"),
                              col("Utilidad", "dinero"), col("Margen", "pct")],
                    filas=F, total=["Total", "", sum(v[0] for v in G.values()), V, C, V - C, ((V - C) / V * 100) if V else None],
                    notas=["El costo es el costo promedio del producto en el momento de la venta."])

    def r_ventas_vendedor(eid, a):
        def quien(d):
            _, det = _items(d["detalle"])
            return ((det.get("vendedor") or "").strip() or d["elaboro"] or "Sin vendedor",)
        G = _agrupar_ventas(eid, a, quien)
        F = [fila([k[0], v[0], v[1], v[2], v[3]]) for k, v in sorted(G.items(), key=lambda kv: -kv[1][3])]
        return dict(columnas=[col("Vendedor"), col("Documentos", "numero"), col("Antes de IVA", "dinero"), col("IVA", "dinero"), col("Total", "dinero")],
                    filas=F, total=["Total", *[sum(v[i] for v in G.values()) for i in range(4)]],
                    notas=["En el POS se toma el vendedor escogido al cobrar; si no hay, quien elaboró el documento."])

    def r_ventas_medio(eid, a):
        G = {}
        tipos = ["FV", "POS"] + ["NCV"]
        for d in docs(eid, tipos, a["desde"], a["hasta"]):
            s = signo(d)
            _, det = _items(d["detalle"])
            if d["forma"] == "credito":
                partes = [("credito", _f(d["total"]))]
            elif det.get("pagos"):
                partes = [(p.get("medio") or "efectivo", _f(p.get("valor"))) for p in det["pagos"]]
                dif = _f(d["total"]) - sum(v for _, v in partes)
                if abs(dif) > 0.5:  # redondeo o cambio
                    partes[0] = (partes[0][0], partes[0][1] + dif)
            else:
                partes = [(d["medio"] or "efectivo", _f(d["total"]))]
            for m, v in partes:
                x = G.setdefault(m, [0, 0])
                x[0] += 1 if s > 0 else 0
                x[1] += s * v
        T = sum(v[1] for v in G.values())
        F = [fila([MEDIOS.get(k, k), v[0], v[1], (v[1] / T * 100) if T else None]) for k, v in sorted(G.items(), key=lambda kv: -kv[1][1])]
        return dict(columnas=[col("Medio de pago"), col("Pagos", "numero"), col("Valor", "dinero"), col("Participación", "pct")],
                    filas=F, total=["Total", sum(v[0] for v in G.values()), T, 100 if T else None])

    def _por_fecha(eid, a, n):
        G = _agrupar_ventas(eid, a, lambda d: (d["fecha"][:n],))
        F = [fila([k[0], v[0], v[1], v[2], v[3]]) for k, v in sorted(G.items())]
        return dict(columnas=[col("Día" if n == 10 else "Mes", "fecha" if n == 10 else "texto"), col("Documentos", "numero"), col("Antes de IVA", "dinero"),
                              col("IVA", "dinero"), col("Total", "dinero")],
                    filas=F, total=["Total", *[sum(v[i] for v in G.values()) for i in range(4)]], grafica=True)

    def r_ventas_dia(eid, a):
        return _por_fecha(eid, a, 10)

    def r_ventas_mes(eid, a):
        return _por_fecha(eid, a, 7)

    def r_devoluciones_ventas(eid, a):
        F, T = [], [0, 0, 0]
        for d in docs(eid, ["NCV"], a["desde"], a["hasta"]):
            f = db().execute("SELECT numero FROM documentos WHERE id=?", (d["aplica_a"],)).fetchone() if d["aplica_a"] else None
            v = [_f(d["subtotal"]), _f(d["iva"]), _f(d["total"])]
            T = [x + y for x, y in zip(T, v)]
            F.append(fila([d["fecha"], d["numero"], d["tercero"] or "", f["numero"] if f else (d["referencia"] or ""), d["observaciones"] or "", *v], h=f"doc/{d['id']}"))
        return dict(columnas=[col("Fecha", "fecha"), col("Nota crédito"), col("Cliente"), col("Factura"), col("Motivo"), col("Antes de IVA", "dinero"), col("IVA", "dinero"), col("Total", "dinero")],
                    filas=F, total=["Total", f"{len(F)} notas", "", "", "", *T])

    # -------- cuentas por cobrar / pagar
    def pendientes(eid, tipos, corte):
        out = []
        for d in db().execute("SELECT d.*, t.nombre tercero, t.doc nit FROM documentos d LEFT JOIN terceros t ON t.id=d.tercero_id "
                              "WHERE d.empresa_id=? AND d.estado='activo' AND d.forma='credito' AND d.tipo IN (%s) AND d.fecha<=? ORDER BY d.fecha, d.id"
                              % ",".join("?" * len(tipos)), [eid, *tipos, corte]):
            neto = _f(d["total"]) - _f(d["retencion"])
            abon = db().execute("SELECT COALESCE(SUM(total),0) FROM documentos WHERE aplica_a=? AND estado='activo' AND fecha<=?", (d["id"], corte)).fetchone()[0]
            saldo = round(neto - _f(abon))
            if saldo <= 0:
                continue
            _, det = _items(d["detalle"])
            try:
                plazo = int(det.get("plazo") or 30)
            except Exception:
                plazo = 30
            vence = (_fecha(d["fecha"]) or date.today()) + timedelta(days=plazo)
            dias = ((_fecha(corte) or date.today()) - vence).days
            out.append(dict(d=d, neto=neto, abonos=_f(abon), saldo=saldo, vence=vence.isoformat(), dias=dias))
        return out

    def _lista_pend(eid, a, tipos, quien):
        P = pendientes(eid, tipos, a["hasta"])
        F = [fila([p["d"]["fecha"], p["d"]["numero"], p["d"]["tercero"] or "", p["vence"], (f"{p['dias']} días vencida" if p["dias"] > 0 else "Al día"),
                   p["neto"], p["abonos"], p["saldo"]], h=f"doc/{p['d']['id']}") for p in P]
        return dict(columnas=[col("Fecha", "fecha"), col("Factura"), col(quien), col("Vence", "fecha"), col("Estado"), col("Valor", "dinero"),
                              col("Abonos", "dinero"), col("Saldo", "dinero")],
                    filas=F, total=["Total", f"{len(F)} facturas", "", "", "", sum(p["neto"] for p in P), sum(p["abonos"] for p in P), sum(p["saldo"] for p in P)],
                    notas=["El vencimiento usa el plazo de la factura (30 días si no tiene)."])

    def r_cxc(eid, a):
        return _lista_pend(eid, a, ["FV", "POS", "NDV", "VA"], "Cliente")

    def r_cxp(eid, a):
        return _lista_pend(eid, a, ["FC", "DS", "NDC", "AF"], "Proveedor")

    def _edades(eid, a, tipos, quien):
        G = {}
        for p in pendientes(eid, tipos, a["hasta"]):
            k = (p["d"]["tercero"] or "Sin tercero", p["d"]["nit"] or "")
            x = G.setdefault(k, [0] * 6)
            i = 0 if p["dias"] <= 0 else 1 if p["dias"] <= 30 else 2 if p["dias"] <= 60 else 3 if p["dias"] <= 90 else 4
            x[i] += p["saldo"]
            x[5] += p["saldo"]
        F = [fila([k[0], k[1], *v]) for k, v in sorted(G.items(), key=lambda kv: -kv[1][5])]
        return dict(columnas=[col(quien), col("NIT / CC"), col("Sin vencer", "dinero"), col("1 a 30 días", "dinero"), col("31 a 60 días", "dinero"),
                              col("61 a 90 días", "dinero"), col("Más de 90", "dinero"), col("Total", "dinero")],
                    filas=F, total=["Total", "", *[sum(v[i] for v in G.values()) for i in range(6)]])

    def r_cartera_edades(eid, a):
        return _edades(eid, a, ["FV", "POS", "NDV", "VA"], "Cliente")

    def r_cxp_edades(eid, a):
        return _edades(eid, a, ["FC", "DS", "NDC", "AF"], "Proveedor")

    def r_compras_generales(eid, a):
        tipos = ["FC", "DS"] + ["NCC"]
        F, T = [], [0, 0, 0, 0]
        for d in docs(eid, tipos, a["desde"], a["hasta"]):
            s = signo(d)
            v = [s * _f(d["subtotal"]), s * _f(d["iva"]), s * _f(d["retencion"]), s * _f(d["total"])]
            T = [x + y for x, y in zip(T, v)]
            F.append(fila([d["fecha"], d["numero"], d["referencia"] or "", d["tercero"] or "", "Crédito" if d["forma"] == "credito" else MEDIOS.get(d["medio"] or "", d["medio"] or "Contado"), *v],
                          h=f"doc/{d['id']}"))
        return dict(columnas=[col("Fecha", "fecha"), col("Número"), col("Factura del proveedor"), col("Proveedor"), col("Forma de pago"), col("Antes de IVA", "dinero"),
                              col("IVA", "dinero"), col("Retención", "dinero"), col("Total", "dinero")],
                    filas=F, total=["Total", f"{len(F)} documentos", "", "", "", *T])

    def r_compras_proveedor(eid, a):
        tipos = ["FC", "DS"] + ["NCC"]
        G = {}
        for d in docs(eid, tipos, a["desde"], a["hasta"]):
            s = signo(d)
            x = G.setdefault((d["tercero"] or "Sin proveedor", d["nit"] or ""), [0, 0, 0, 0])
            x[0] += 1 if s > 0 else 0
            x[1] += s * _f(d["subtotal"])
            x[2] += s * _f(d["iva"])
            x[3] += s * _f(d["total"])
        F = [fila([k[0], k[1], *v]) for k, v in sorted(G.items(), key=lambda kv: -kv[1][3])]
        return dict(columnas=[col("Proveedor"), col("NIT / CC"), col("Facturas", "numero"), col("Antes de IVA", "dinero"), col("IVA", "dinero"), col("Total", "dinero")],
                    filas=F, total=["Total", "", *[sum(v[i] for v in G.values()) for i in range(4)]])

    def _recibos(eid, a, tipo, quien):
        F, T = [], 0
        for d in docs(eid, [tipo], a["desde"], a["hasta"]):
            f = db().execute("SELECT numero FROM documentos WHERE id=?", (d["aplica_a"],)).fetchone() if d["aplica_a"] else None
            T += _f(d["total"])
            F.append(fila([d["fecha"], d["numero"], d["tercero"] or "", f["numero"] if f else (d["observaciones"] or d["referencia"] or ""),
                           MEDIOS.get(d["medio"] or "", d["medio"] or ""), _f(d["total"])], h=f"doc/{d['id']}"))
        return dict(columnas=[col("Fecha", "fecha"), col("Número"), col(quien), col("Factura o concepto"), col("Medio"), col("Valor", "dinero")],
                    filas=F, total=["Total", f"{len(F)} documentos", "", "", "", T])

    def r_pagos_recibidos(eid, a):
        return _recibos(eid, a, "RC", "Recibido de")

    def r_pagos_realizados(eid, a):
        return _recibos(eid, a, "CE", "Pagado a")

    def r_inventario_valorizado(eid, a):
        cols = {r[1] for r in db().execute("PRAGMA table_info(productos)")}
        F, T = [], 0
        for p in db().execute("SELECT * FROM productos WHERE empresa_id=? ORDER BY codigo, nombre", (eid,)):
            if "activo" in cols and p["activo"] == 0:
                continue
            st = _f(p["stock"])
            val = _f(p["valor"]) if "valor" in cols and (p["valor"] or st == 0) else st * _f(p["costo"])
            cu = val / st if st else _f(p["costo"])
            T += val
            F.append(fila([p["codigo"] or "", p["nombre"], (p["unidad"] if "unidad" in cols else "") or "unidad", st, cu, val, _f(p["precio"])]))
        return dict(columnas=[col("Código"), col("Producto"), col("Unidad"), col("Existencias", "numero"), col("Costo unitario", "dinero"), col("Valor", "dinero"),
                              col("Precio de venta", "dinero")],
                    filas=F, total=["Total", f"{len(F)} productos", "", "", "", T, ""], notas=["Muestra el saldo actual del inventario."])

    def r_turnos_caja(eid, a):
        if "pos_turnos" not in tablas():
            return dict(columnas=[col("Turno")], filas=[], total=None)
        F = []
        for t in db().execute("SELECT t.*, u.nombre cajero FROM pos_turnos t LEFT JOIN users u ON u.id=t.usuario_id WHERE t.empresa_id=? AND t.fecha BETWEEN ? AND ? ORDER BY t.id",
                              (eid, a["desde"], a["hasta"])):
            ventas = db().execute("SELECT COALESCE(SUM(total),0), COUNT(*) FROM documentos WHERE turno_id=? AND estado='activo' AND tipo='POS'", (t["id"],)).fetchone() \
                if "turno_id" in {r[1] for r in db().execute("PRAGMA table_info(documentos)")} else (0, 0)
            dif = t["diferencia"]
            F.append(fila([t["id"], t["fecha"], t["cajero"] or "", "Cerrado" if t["estado"] == "cerrado" else "Abierto", ventas[1], _f(ventas[0]), _f(t["base"]),
                           t["esperado"], t["real"], dif, ("Sobrante" if (dif or 0) > 0.5 else "Faltante" if (dif or 0) < -0.5 else ("Cuadró" if t["estado"] == "cerrado" else ""))]))
        return dict(columnas=[col("Turno", "numero"), col("Fecha", "fecha"), col("Cajero"), col("Estado"), col("Ventas", "numero"), col("Total vendido", "dinero"),
                              col("Base", "dinero"), col("Esperado", "dinero"), col("Real", "dinero"), col("Diferencia", "dinero"), col("Resultado")],
                    filas=F, total=None)

    def r_kardex_movimientos(eid, a):
        if "kardex" not in tablas():
            return dict(columnas=[col("Producto")], filas=[], total=None)
        F = []
        prods = {p["id"]: p for p in db().execute("SELECT id,codigo,nombre FROM productos WHERE empresa_id=?", (eid,))}
        actual = None
        for k in db().execute("SELECT * FROM kardex WHERE empresa_id=? AND COALESCE(anulado,0)=0 AND fecha BETWEEN ? AND ? ORDER BY producto_id, id",
                              (eid, a["desde"], a["hasta"])):
            if k["producto_id"] != actual:
                actual = k["producto_id"]
                p = prods.get(actual) or {"codigo": "", "nombre": "Producto"}
                F.append(fila([f"{p['codigo'] or ''} {p['nombre']}".strip(), "", "", "", "", "", "", "", ""], b=True, s=True))
            F.append(fila([k["fecha"], k["detalle"] or k["tipo"] or "", _f(k["ent_cant"]) or "", _f(k["ent_total"]) or "", _f(k["sal_cant"]) or "", _f(k["sal_total"]) or "",
                           _f(k["saldo_cant"]), _f(k["saldo_total"]), (_f(k["saldo_total"]) / _f(k["saldo_cant"])) if _f(k["saldo_cant"]) else 0],
                          h=f"doc/{k['documento_id']}" if k["documento_id"] else None))
        return dict(columnas=[col("Fecha", "fecha"), col("Detalle"), col("Entradas (cant.)", "numero"), col("Entradas ($)", "dinero"), col("Salidas (cant.)", "numero"),
                              col("Salidas ($)", "dinero"), col("Saldo (cant.)", "numero"), col("Saldo ($)", "dinero"), col("Costo unitario", "dinero")],
                    filas=F, total=None)

    def r_activos_fijos(eid, a):
        if "activos" not in tablas():
            return dict(columnas=[col("Activo")], filas=[], total=None)
        F, T = [], [0, 0, 0]
        for x in db().execute("SELECT * FROM activos WHERE empresa_id=? AND COALESCE(fecha_compra, fecha_uso, '') <= ? ORDER BY codigo, id", (eid, a["hasta"])):
            dep = db().execute("SELECT COALESCE(SUM(valor),0) FROM depreciaciones WHERE activo_id=? AND periodo<=?", (x["id"], a["hasta"][:7])).fetchone()[0]
            acum = _f(x["acum_inicial"]) + _f(dep)
            nov = db().execute("SELECT COALESCE(SUM(valor),0) FROM novedades WHERE activo_id=? AND tipo='mejora' AND fecha<=?", (x["id"], a["hasta"])).fetchone()[0] \
                if "novedades" in tablas() else 0
            costo = _f(x["costo"]) + _f(nov)
            T = [T[0] + costo, T[1] + acum, T[2] + costo - acum]
            F.append(fila([x["codigo"] or "", x["nombre"], x["clase"], x["fecha_uso"] or x["fecha_compra"] or "", x["vida_meses"], (x["metodo"] or "").replace("_", " "),
                           costo, acum, costo - acum, x["estado"]]))
        return dict(columnas=[col("Código"), col("Activo"), col("Clase"), col("En uso desde", "fecha"), col("Vida (meses)", "numero"), col("Método"), col("Costo", "dinero"),
                              col("Depreciación acumulada", "dinero"), col("Valor en libros", "dinero"), col("Estado")],
                    filas=F, total=["Total", "", "", "", "", "", *T, ""])

    # -------- financieros
    def r_flujo_efectivo(eid, a):
        nom = nombres(eid)
        bancos = {b["id"]: b for b in db().execute("SELECT id,nombre,numero FROM bancos WHERE empresa_id=?", (eid,))}
        base = ("SELECT a.cuenta, a.banco_id, SUM(a.debito) d, SUM(a.credito) c FROM asientos a JOIN documentos d ON d.id=a.documento_id "
                "WHERE a.empresa_id=? AND d.estado='activo' AND a.cuenta LIKE '11%' AND a.fecha{} GROUP BY a.cuenta, a.banco_id")
        ini = {(r["cuenta"], r["banco_id"]): _f(r["d"]) - _f(r["c"]) for r in db().execute(base.format("<?"), (eid, a["desde"]))}
        per = {(r["cuenta"], r["banco_id"]): (_f(r["d"]), _f(r["c"])) for r in db().execute(base.format(" BETWEEN ? AND ?"), (eid, a["desde"], a["hasta"]))}
        F, T = [fila(["Caja y bancos", "", "", "", ""], b=True, s=True)], [0, 0, 0, 0]
        for k in sorted(set(ini) | set(per), key=lambda k: (k[0], k[1] or 0)):
            i, (d, c) = ini.get(k, 0), per.get(k, (0, 0))
            if not any(abs(v) > 0.5 for v in (i, d, c)):
                continue
            n = f"{k[0]} {nom(k[0])}" + (f" · {bancos[k[1]]['nombre']} {bancos[k[1]]['numero'] or ''}".rstrip() if k[1] in bancos else "")
            T = [T[0] + i, T[1] + d, T[2] + c, T[3] + i + d - c]
            F.append(fila([n, i, d, c, i + d - c], n=1))
        F.append(fila(["Total caja y bancos", *T], b=True))
        # de dónde viene y a dónde va el dinero: contrapartidas por tipo de documento
        q = ("SELECT d.tipo, SUM(a.debito) d, SUM(a.credito) c FROM asientos a JOIN documentos d ON d.id=a.documento_id WHERE a.empresa_id=? AND d.estado='activo' "
             "AND a.cuenta LIKE '11%' AND a.fecha BETWEEN ? AND ? GROUP BY d.tipo")
        NOMB = {"FV": "Ventas de contado (facturas)", "POS": "Ventas POS", "RC": "Cobros a clientes y otros ingresos", "FC": "Compras de contado",
                "CE": "Pagos a proveedores, gastos y otros", "CONS": "Consignaciones y traslados entre caja y bancos", "CC": "Comprobantes contables (saldos iniciales y ajustes)",
                "NB": "Notas bancarias", "AC": "Ajustes de arqueo de caja", "NCV": "Devoluciones en ventas", "NCC": "Devoluciones en compras",
                "AF": "Compra de activos fijos", "VA": "Venta de activos fijos", "NOV": "Novedades de activos fijos", "AJ": "Ajustes de inventario"}
        R = db().execute(q, (eid, a["desde"], a["hasta"])).fetchall()
        F.append(fila(["Entradas y salidas de dinero por tipo de documento", "", "", "", ""], b=True, s=True))
        for r in sorted(R, key=lambda r: -(_f(r["d"]) - _f(r["c"]))):
            if abs(_f(r["d"]) - _f(r["c"])) < 0.5 and r["tipo"] == "CONS":
                F.append(fila([NOMB.get(r["tipo"], r["tipo"]) + " (no cambian el total)", "", _f(r["d"]), _f(r["c"]), 0], n=1))
                continue
            F.append(fila([NOMB.get(r["tipo"], r["tipo"]), "", _f(r["d"]), _f(r["c"]), _f(r["d"]) - _f(r["c"])], n=1))
        return dict(columnas=[col("Concepto"), col("Saldo inicial", "dinero"), col("Entradas", "dinero"), col("Salidas", "dinero"), col("Saldo final / neto", "dinero")],
                    filas=F, total=None,
                    notas=["Entradas = débitos a cuentas del grupo 11 (disponible); salidas = créditos. Los traslados entre caja y bancos entran y salen por el mismo valor."])

    # -------- contables
    def arbol(sal, hasta_nivel=4):
        """sal: {cuenta: valor o [..]} → {código de cada nivel: suma}. Cuentas auxiliares (8+ dígitos) suman a su subcuenta."""
        out = {}
        for c, v in sal.items():
            vs = v if isinstance(v, (list, tuple)) else [v]
            pref = [c[:1], c[:2], c[:4], c[:6]][:hasta_nivel] + ([c] if len(c) > 6 and hasta_nivel >= 5 else [])
            for p in dict.fromkeys(p for p in pref if p):
                x = out.setdefault(p, [0.0] * len(vs))
                for i, y in enumerate(vs):
                    x[i] += y
        return out

    def niv_max(a, defecto=4):
        return {"clase": 1, "grupo": 2, "cuenta": 3, "subcuenta": 4, "auxiliar": 5}.get(a.get("nivel") or "", defecto)

    def r_balance_prueba(eid, a):
        nom = nombres(eid)
        ini = {c: v[0] - v[1] for c, v in saldos_cta(eid, None, antes(a["desde"])).items()}
        per = saldos_cta(eid, a["desde"], a["hasta"])
        data = {}
        for c in set(ini) | set(per):
            d, cr = per.get(c, [0, 0])
            data[c] = [ini.get(c, 0), d, cr, ini.get(c, 0) + d - cr]
        nmax = niv_max(a)
        A = arbol(data, nmax)
        F = []
        for c in sorted(A, key=lambda c: (c.ljust(10, "0"), len(c))):
            v = A[c]
            if not any(abs(x) > 0.5 for x in v):
                continue
            nv = _nivel(c)
            if nv > nmax:
                continue
            F.append(fila([c, nom(c), NIVELES.get(len(c), "Auxiliar"), *v], n=nv - 1, b=nv <= 2))
        T = [sum(v[i] for c, v in data.items()) for i in range(4)]
        return dict(columnas=[col("Código"), col("Cuenta"), col("Nivel"), col("Saldo anterior", "dinero"), col("Débitos", "dinero"), col("Créditos", "dinero"), col("Saldo final", "dinero")],
                    filas=F, total=["", "Sumas iguales", "", T[0], T[1], T[2], T[3]], niveles=True,
                    notas=["Saldos con signo: positivo = débito, negativo = crédito. Si los débitos y créditos son iguales, la partida doble está completa."])

    def r_balance_tercero(eid, a):
        nom = nombres(eid)
        ter = terceros(eid)
        ini = {}
        for r in movs(eid, None, antes(a["desde"])):
            ini[(r["cuenta"], r["tercero_id"])] = _f(r["d"]) - _f(r["c"])
        per = {(r["cuenta"], r["tercero_id"]): (_f(r["d"]), _f(r["c"])) for r in movs(eid, a["desde"], a["hasta"])}
        F, act = [], None
        T = [0, 0, 0, 0]
        for k in sorted(set(ini) | set(per), key=lambda k: (k[0], (ter.get(k[1]) or {"nombre": "~"})["nombre"])):
            i, (d, c) = ini.get(k, 0), per.get(k, (0, 0))
            if not any(abs(x) > 0.5 for x in (i, d, c, i + d - c)):
                continue
            if k[0] != act:
                act = k[0]
                F.append(fila([k[0], nom(k[0]), "", "", "", "", ""], b=True, s=True))
            t = ter.get(k[1])
            F.append(fila(["", t["nombre"] if t else "Sin tercero", (t["doc"] or "") if t else "", i, d, c, i + d - c], n=1))
            T = [T[0] + i, T[1] + d, T[2] + c, T[3] + i + d - c]
        return dict(columnas=[col("Cuenta"), col("Tercero"), col("NIT / CC"), col("Saldo anterior", "dinero"), col("Débitos", "dinero"), col("Créditos", "dinero"), col("Saldo final", "dinero")],
                    filas=F, total=["", "Sumas iguales", "", *T])

    def r_libro_diario(eid, a):
        nom = nombres(eid)
        F, ult, T = [], None, [0, 0]
        for x in db().execute("SELECT a.*, d.numero, d.tipo, t.nombre tercero FROM asientos a JOIN documentos d ON d.id=a.documento_id LEFT JOIN terceros t ON t.id=a.tercero_id "
                              "WHERE a.empresa_id=? AND d.estado='activo' AND a.fecha BETWEEN ? AND ? ORDER BY a.fecha, d.id, a.id", (eid, a["desde"], a["hasta"])):
            nuevo = x["documento_id"] != ult
            ult = x["documento_id"]
            T = [T[0] + _f(x["debito"]), T[1] + _f(x["credito"])]
            F.append(fila([x["fecha"] if nuevo else "", x["numero"] if nuevo else "", x["cuenta"], nom(x["cuenta"]), x["tercero"] or "", x["concepto"] or "",
                           _f(x["debito"]) or "", _f(x["credito"]) or ""], h=f"doc/{x['documento_id']}" if nuevo else None, sep=nuevo))
        return dict(columnas=[col("Fecha", "fecha"), col("Documento"), col("Código"), col("Cuenta"), col("Tercero"), col("Detalle"), col("Débito", "dinero"), col("Crédito", "dinero")],
                    filas=F, total=["Totales", "", "", "", "", "", T[0], T[1]])

    def r_libro_mayor(eid, a):
        a = dict(a, nivel=a.get("nivel") or "cuenta")
        r = r_balance_prueba(eid, a)
        r["notas"] = ["Libro mayor y balances: saldo anterior, movimientos del periodo y nuevo saldo de cada cuenta. Cambie el nivel para ver más o menos detalle."]
        return r

    def _auxiliar(eid, a, por):
        nom = nombres(eid)
        ter = terceros(eid)
        filtro_c = re.sub(r"\D", "", a.get("cuenta") or "")
        filtro_t = a.get("tercero") or ""
        extra, args = "", []
        if filtro_c:
            extra += " AND a.cuenta LIKE ?"
            args.append(filtro_c + "%")
        if filtro_t:
            extra += " AND a.tercero_id=?"
            args.append(int(filtro_t))
        clave = (lambda r: r["cuenta"]) if por == "cuenta" else (lambda r: r["tercero_id"] or 0)
        ini = {}
        for r in movs(eid, None, antes(a["desde"]), extra, args):
            ini[clave(r)] = ini.get(clave(r), 0) + _f(r["d"]) - _f(r["c"])
        q = ("SELECT a.*, d.numero, d.tipo, t.nombre tercero FROM asientos a JOIN documentos d ON d.id=a.documento_id LEFT JOIN terceros t ON t.id=a.tercero_id "
             "WHERE a.empresa_id=? AND d.estado='activo' AND a.fecha BETWEEN ? AND ?" + extra)
        M = {}
        for x in db().execute(q, [eid, a["desde"], a["hasta"], *args]):
            M.setdefault(clave(x), []).append(x)
        F = []
        llaves = set(ini) | set(M)
        if por == "cuenta":
            orden = sorted(llaves)
        else:
            orden = sorted(llaves, key=lambda k: (ter.get(k) or {"nombre": "~"})["nombre"])
        for k in orden:
            s0 = ini.get(k, 0)
            L = sorted(M.get(k, []), key=lambda x: (x["fecha"], x["documento_id"], x["id"]))
            if not L and abs(s0) < 0.5:
                continue
            tit = f"{k} {nom(k)}" if por == "cuenta" else ((ter[k]["nombre"] + (f" · {ter[k]['doc']}" if ter[k]["doc"] else "")) if k in ter else "Sin tercero")
            F.append(fila([tit, "", "", "Saldo anterior", "", "", s0], b=True, s=True))
            s, td, tc = s0, 0, 0
            for x in L:
                s += _f(x["debito"]) - _f(x["credito"])
                td += _f(x["debito"])
                tc += _f(x["credito"])
                otro = (x["tercero"] or "") if por == "cuenta" else f"{x['cuenta']} {nom(x['cuenta'])}"
                F.append(fila([x["fecha"], x["numero"], otro, x["concepto"] or "", _f(x["debito"]) or "", _f(x["credito"]) or "", s], n=1, h=f"doc/{x['documento_id']}"))
            F.append(fila(["", "", "", "Total y saldo final", td, tc, s], b=True))
        return dict(columnas=[col("Fecha", "fecha"), col("Documento"), col("Tercero" if por == "cuenta" else "Cuenta"), col("Detalle"), col("Débito", "dinero"),
                              col("Crédito", "dinero"), col("Saldo", "dinero")], filas=F, total=None)

    def r_auxiliar_cuenta(eid, a):
        return _auxiliar(eid, a, "cuenta")

    def r_auxiliar_tercero(eid, a):
        return _auxiliar(eid, a, "tercero")

    def r_comprobantes_tipo(eid, a):
        G = {}
        for d in db().execute("SELECT d.tipo, COUNT(*) n, COALESCE(SUM(d.total),0) t, MIN(d.numero) a, MAX(d.numero) b FROM documentos d "
                              "WHERE d.empresa_id=? AND d.estado='activo' AND d.fecha BETWEEN ? AND ? GROUP BY d.tipo", (eid, a["desde"], a["hasta"])):
            G[d["tipo"]] = d
        NOMB = {"AC": "Ajuste de arqueo de caja", "FV": "Factura de venta", "POS": "Venta POS", "FC": "Factura de compra", "RC": "Recibo de caja", "CE": "Comprobante de egreso",
                "CONS": "Consignación / traslado", "NB": "Nota bancaria", "CC": "Comprobante contable", "NCV": "Nota crédito en ventas", "NCC": "Nota crédito en compras",
                "AJ": "Ajuste de inventario", "AF": "Adquisición de activo fijo", "DEP": "Depreciación del mes", "NOV": "Novedad de activo fijo", "VA": "Venta o baja de activo"}
        F = [fila([k, NOMB.get(k, k), v["n"], f"{v['a']} a {v['b']}", _f(v["t"])]) for k, v in sorted(G.items())]
        return dict(columnas=[col("Tipo"), col("Documento"), col("Cantidad", "numero"), col("Numeración"), col("Valor total", "dinero")],
                    filas=F, total=["Total", "", sum(v["n"] for v in G.values()), "", sum(_f(v["t"]) for v in G.values())])

    def r_documentos_anulados(eid, a):
        F = []
        for d in db().execute("SELECT d.*, t.nombre tercero, u.nombre elaboro FROM documentos d LEFT JOIN terceros t ON t.id=d.tercero_id LEFT JOIN users u ON u.id=d.usuario_id "
                              "WHERE d.empresa_id=? AND d.estado='anulado' AND d.fecha BETWEEN ? AND ? ORDER BY d.fecha, d.id", (eid, a["desde"], a["hasta"])):
            F.append(fila([d["fecha"], d["numero"], d["tercero"] or "", d["elaboro"] or "", d["observaciones"] or "", _f(d["total"])], h=f"doc/{d['id']}"))
        return dict(columnas=[col("Fecha", "fecha"), col("Documento"), col("Tercero"), col("Elaboró"), col("Observaciones"), col("Valor", "dinero")], filas=F,
                    total=["Total", f"{len(F)} anulados", "", "", "", sum(f["c"][5] for f in F)])

    def r_catalogo_puc(eid, a):
        mias = {r["codigo"]: r for r in db().execute("SELECT codigo,nombre,naturaleza FROM cuentas WHERE empresa_id=?", (eid,))}
        sal = {c: v[0] - v[1] for c, v in saldos_cta(eid, None, a["hasta"]).items()}
        A = arbol(sal, 5)
        solo = a.get("uso") == "si"
        nmax = niv_max(a, 4)
        cods = sorted(set(CAT) | set(mias), key=lambda c: (c.ljust(10, "0"), len(c)))
        F = []
        for c in cods:
            nv = _nivel(c)
            if nv > nmax:
                continue
            if a.get("uso") == "si" and not (c in mias or any(m.startswith(c) for m in mias)):
                continue
            m = mias.get(c)
            nat = (m["naturaleza"] if m else NAT.get(c)) or ""
            F.append(fila([c, (m["nombre"] if m else CAT.get(c, "")), NIVELES.get(len(c), "Auxiliar"), "Débito" if nat == "D" else "Crédito",
                           "Sí" if m else ("" if len(c) < 6 else "No"), A.get(c, [0])[0] if c in A else ""], n=nv - 1, b=nv <= 2))
        return dict(columnas=[col("Código"), col("Nombre"), col("Nivel"), col("Naturaleza"), col("En el libro"), col("Saldo", "dinero")], filas=F, total=None, niveles=True,
                    notas=[f"Plan Único de Cuentas (decreto 2650 de 1993): {len(CAT)} cuentas. {'Solo las cuentas que usa la empresa. ' if solo else ''}"
                           "Las subcuentas que no están en el libro se agregan solas la primera vez que se usan."])

    # -------- estados financieros
    def r_estado_situacion(eid, a):
        nom = nombres(eid)
        sal = {c: v[0] - v[1] for c, v in saldos_cta(eid, None, a["hasta"]).items()}
        util = -sum(v for c, v in sal.items() if c[:1] in "4567")
        nmax = niv_max(a, 3)
        A = arbol(sal, nmax)
        F = []

        def seccion(clase, titulo, sg):
            tot = sg * A.get(clase, [0])[0]
            F.append(fila([clase, titulo, ""], b=True, s=True))
            for c in sorted([c for c in A if c.startswith(clase) and len(c) > 1], key=lambda c: (c.ljust(10, "0"), len(c))):
                nv = _nivel(c)
                v = sg * A[c][0]
                if abs(v) < 0.5 or nv > nmax:
                    continue
                F.append(fila([c, nom(c), v], n=nv - 1, b=nv == 2))
            return tot
        ta = seccion("1", "ACTIVO", 1)
        F.append(fila(["", "TOTAL ACTIVO", ta], b=True, t=True))
        tp = seccion("2", "PASIVO", -1)
        F.append(fila(["", "TOTAL PASIVO", tp], b=True, t=True))
        tpat = seccion("3", "PATRIMONIO", -1)
        F.append(fila(["", "Resultado del ejercicio (utilidad o pérdida aún sin cerrar)", util], n=1))
        F.append(fila(["", "TOTAL PATRIMONIO", tpat + util], b=True, t=True))
        F.append(fila(["", "TOTAL PASIVO + PATRIMONIO", tp + tpat + util], b=True, t=True))
        dif = ta - (tp + tpat + util)
        notas = ["Activo = Pasivo + Patrimonio." + (" ✔ El estado cuadra." if abs(dif) < 1 else f" ✘ Hay una diferencia de {dif:,.0f}: revise los asientos.")]
        return dict(columnas=[col("Código"), col("Cuenta"), col("Valor", "dinero")], filas=F, total=None, niveles=True, notas=notas)

    def r_estado_resultados(eid, a):
        nom = nombres(eid)
        sal = {c: v[0] - v[1] for c, v in saldos_cta(eid, a["desde"], a["hasta"]).items()}
        nmax = niv_max(a, 3)
        A = arbol(sal, nmax)
        F = []

        def bloque(pref, titulo, sg):
            tot = sg * sum(v for c, v in sal.items() if any(c.startswith(p) for p in pref))
            F.append(fila(["", titulo, tot], b=True, s=True))
            for c in sorted([c for c in A if any(c.startswith(p) for p in pref) and len(c) > 2 and len(c) > min(len(p) for p in pref)], key=lambda c: (c.ljust(10, "0"), len(c))):
                nv = _nivel(c)
                v = sg * A[c][0]
                if abs(v) < 0.5 or nv > nmax:
                    continue
                F.append(fila([c, nom(c), v], n=nv - 2))
            return tot
        ing = bloque(["41"], "Ingresos operacionales", -1)
        cos = bloque(["6", "7"], "Costo de ventas", 1)
        ub = ing - cos
        F.append(fila(["", "UTILIDAD BRUTA", ub], b=True, t=True))
        g1 = bloque(["51"], "Gastos operacionales de administración", 1)
        g2 = bloque(["52"], "Gastos operacionales de ventas", 1)
        uo = ub - g1 - g2
        F.append(fila(["", "UTILIDAD OPERACIONAL", uo], b=True, t=True))
        i2 = bloque(["42", "47", "48"], "Ingresos no operacionales", -1)
        g3 = bloque(["53"], "Gastos no operacionales", 1)
        uai = uo + i2 - g3
        F.append(fila(["", "UTILIDAD ANTES DE IMPUESTOS", uai], b=True, t=True))
        imp = bloque(["54", "59"], "Impuesto de renta y otros", 1)
        un = uai - imp
        F.append(fila(["", "UTILIDAD (O PÉRDIDA) NETA DEL PERIODO", un], b=True, t=True))
        return dict(columnas=[col("Código"), col("Cuenta"), col("Valor", "dinero")], filas=F, total=None, niveles=True,
                    notas=[f"Margen bruto: {ub / ing * 100:.1f} %. Margen neto: {un / ing * 100:.1f} %." if ing else "No hay ingresos en el periodo."])

    # -------- fiscales
    def r_iva(eid, a):
        F = []
        def tarifas(tipos):
            G = {}
            for d in docs(eid, tipos, a["desde"], a["hasta"]):
                s = signo(d)
                its, _ = _items(d["detalle"])
                if not its and (_f(d["subtotal"]) or _f(d["iva"])):
                    its = [{"iva_pct": round(_f(d["iva"]) / _f(d["subtotal"]) * 100) if _f(d["subtotal"]) else 0, "base": d["subtotal"], "iva": d["iva"]}]
                for i in its:
                    t = _f(i.get("iva_pct"))
                    x = G.setdefault(t, [0, 0])
                    x[0] += s * _f(i.get("base"))
                    x[1] += s * _f(i.get("iva"))
            return G
        V = tarifas(["FV", "POS"] + ["NCV"])
        C = tarifas(["FC", "DS"] + ["NCC"])
        F.append(fila(["IVA generado en ventas", "", ""], b=True, s=True))
        for t, v in sorted(V.items()):
            F.append(fila([f"Tarifa {t:g} %" if t else "Exentas / excluidas (0 %)", v[0], v[1]], n=1))
        F.append(fila(["Total IVA generado", sum(v[0] for v in V.values()), sum(v[1] for v in V.values())], b=True))
        F.append(fila(["IVA descontable en compras", "", ""], b=True, s=True))
        for t, v in sorted(C.items()):
            F.append(fila([f"Tarifa {t:g} %" if t else "Exentas / excluidas (0 %)", v[0], v[1]], n=1))
        F.append(fila(["Total IVA descontable", sum(v[0] for v in C.values()), sum(v[1] for v in C.values())], b=True))
        neto = sum(v[1] for v in V.values()) - sum(v[1] for v in C.values())
        F.append(fila(["IVA a pagar (o saldo a favor si es negativo) según documentos", "", neto], b=True, t=True))
        mv = saldos_cta(eid, a["desde"], a["hasta"])
        cont = sum(v[1] - v[0] for c, v in mv.items() if c.startswith("2408"))
        F.append(fila(["Movimiento neto de la cuenta 2408 en contabilidad", "", cont], n=1))
        return dict(columnas=[col("Concepto"), col("Base", "dinero"), col("IVA", "dinero")], filas=F, total=None,
                    notas=["Sirve de apoyo para la declaración de IVA (formulario 300). Las dos cifras de abajo deberían coincidir si todos los asientos están completos."])

    def _ret(eid, a, prefijos, lado, quien):
        nom = nombres(eid)
        ter = terceros(eid)
        G = {}
        for r in movs(eid, a["desde"], a["hasta"]):
            if not any(r["cuenta"].startswith(p) for p in prefijos):
                continue
            v = (_f(r["c"]) - _f(r["d"])) if lado == "C" else (_f(r["d"]) - _f(r["c"]))
            G.setdefault(r["cuenta"], {}).setdefault(r["tercero_id"], 0)
            G[r["cuenta"]][r["tercero_id"]] += v
        F, T = [], 0
        for c in sorted(G):
            sub = sum(G[c].values())
            if abs(sub) < 0.5:
                continue
            F.append(fila([f"{c} {nom(c)}", "", sub], b=True, s=True))
            for t, v in sorted(G[c].items(), key=lambda kv: -kv[1]):
                if abs(v) >= 0.5:
                    x = ter.get(t)
                    F.append(fila([x["nombre"] if x else "Sin tercero", (x["doc"] or "") if x else "", v], n=1))
            T += sub
        return dict(columnas=[col(quien), col("NIT / CC"), col("Valor", "dinero")], filas=F, total=["Total", "", T])

    def r_retenciones_practicadas(eid, a):
        r = _ret(eid, a, ["2365", "2367", "2368"], "C", "Concepto / tercero retenido")
        r["notas"] = ["Valor neto retenido en el periodo (créditos menos débitos). Es lo que se lleva al formulario 350 de retenciones en la fuente."]
        return r

    def r_retenciones_a_favor(eid, a):
        r = _ret(eid, a, ["1355"], "D", "Concepto / quien retuvo")
        r["notas"] = ["Retenciones y anticipos que los clientes le descontaron a la empresa: se restan del impuesto a cargo."]
        return r

    def r_auxiliar_impuestos(eid, a):
        r = _auxiliar(eid, dict(a, cuenta=""), "cuenta")
        # dejar solo cuentas de impuestos
        F, dentro = [], False
        for f in r["filas"]:
            if f.get("s"):
                dentro = bool(re.match(r"^(2408|2365|2367|2368|1355|2404|2412)", str(f["c"][0])))
            if dentro:
                F.append(f)
        r["filas"] = F
        return r

    def r_estado_cuenta(eid, a):
        ter = terceros(eid)
        tid = int(a.get("tercero") or 0)
        if not tid:
            return dict(columnas=[col("Aviso")], filas=[fila(["Escoja un cliente o proveedor en «Tercero» para ver su estado de cuenta."])], total=None, pide="tercero")
        t = ter.get(tid)
        if not t:
            return dict(columnas=[col("Aviso")], filas=[fila(["Ese tercero no está en este libro."])], total=None, pide="tercero")
        F = []
        cxc = cxp = 0
        for d in db().execute("SELECT * FROM documentos WHERE empresa_id=? AND estado='activo' AND tercero_id=? AND fecha<=? ORDER BY fecha, id", (eid, tid, a["hasta"])):
            if d["tipo"] in ("FV", "POS", "FC", "NCV", "NCC", "NDV", "NDC", "DS", "AF", "VA") or d["aplica_a"]:
                pass
            else:
                continue
            cargo = abono = 0
            if d["tipo"] in ("FV", "POS", "NDV", "VA") and d["forma"] == "credito":
                cargo = _f(d["total"]) - _f(d["retencion"])
                cxc += cargo
                lado = "Por cobrar"
            elif d["tipo"] in ("FC", "DS", "NDC", "AF") and d["forma"] == "credito":
                cargo = _f(d["total"]) - _f(d["retencion"])
                cxp += cargo
                lado = "Por pagar"
            elif d["aplica_a"]:
                f = db().execute("SELECT tipo FROM documentos WHERE id=?", (d["aplica_a"],)).fetchone()
                abono = _f(d["total"])
                if f and f["tipo"] in ("FC", "DS", "NDC", "AF"):
                    cxp -= abono
                    lado = "Por pagar"
                else:
                    cxc -= abono
                    lado = "Por cobrar"
            else:
                lado = "Contado"
            if d["fecha"] < a["desde"]:
                continue
            F.append(fila([d["fecha"], d["numero"], lado, d["observaciones"] or d["referencia"] or "", _f(d["total"]) if not d["aplica_a"] else "", abono or "",
                           cxc if lado == "Por cobrar" else (cxp if lado == "Por pagar" else "")], h=f"doc/{d['id']}"))
        return dict(columnas=[col("Fecha", "fecha"), col("Documento"), col("Tipo"), col("Detalle"), col("Valor", "dinero"), col("Abono", "dinero"), col("Saldo", "dinero")],
                    filas=F, total=None,
                    subtitulo=f"{t['nombre']}{' · ' + t['doc'] if t['doc'] else ''} · Por cobrar: {cxc:,.0f} · Por pagar: {cxp:,.0f}".replace(",", "."))

    FUN = {k: v for k, v in locals().items() if k.startswith("r_")}

    # ------------------------------------------------------------ rutas
    def lista():
        return [dict(clave=k, cat=v[0], titulo=v[1], desc=v[2], modo=v[3]) for k, v in REPORTES.items() if A2 or not v[4]]

    def calcular(clave):
        if clave not in REPORTES or (REPORTES[clave][4] and not A2):
            return None, None
        e = empresa_actual()
        hoy = date.today().isoformat()
        args = {k: (request.args.get(k) or "").strip() for k in ("desde", "hasta", "nivel", "cuenta", "tercero", "uso")}
        if not re.match(r"^\d{4}-\d{2}-\d{2}$", args["hasta"]):
            args["hasta"] = hoy
        if not re.match(r"^\d{4}-\d{2}-\d{2}$", args["desde"]):
            args["desde"] = "0000-01-01" if REPORTES[clave][3] != "periodo" else args["hasta"][:8] + "01"
        if REPORTES[clave][3] != "periodo":
            args["desde"] = "0000-01-01"
        r = FUN["r_" + clave](e["id"], args)
        cat, tit, desc, modo, _ = REPORTES[clave]
        r.update(clave=clave, titulo=tit, desc=desc, modo=modo, categoria=cat, desde=args["desde"], hasta=args["hasta"],
                 empresa=dict(nombre=e["nombre"], nit=e.get("nit") or ""), generado=datetime.now().strftime("%Y-%m-%d %H:%M"))
        return r, e

    @app.get("/api/puc")
    @login_requerido
    def api_puc_completo():
        resp = jsonify(PUC_LISTA)
        resp.headers["Cache-Control"] = "private, max-age=86400"
        return resp

    @app.get("/api/reportes")
    @login_requerido
    def api_reportes_lista():
        e = empresa_actual()
        ters = rows(db().execute("SELECT id,nombre,doc,tipo FROM terceros WHERE empresa_id=? ORDER BY nombre", (e["id"],)))
        return jsonify({"reportes": lista(), "categorias": CATEGORIAS, "terceros": ters})

    @app.get("/api/reportes/<clave>")
    @login_requerido
    def api_reporte(clave):
        r, _ = calcular(clave)
        if r is None:
            return err("Ese reporte no existe", 404)
        return jsonify(r)

    @app.get("/api/reportes/<clave>/excel")
    @login_requerido
    def api_reporte_excel(clave):
        import excel_simple
        r, e = calcular(clave)
        if r is None:
            return err("Ese reporte no existe", 404)
        cols = r["columnas"]
        per = (f"Con corte a {r['hasta']}" if r["modo"] != "periodo" else f"Del {r['desde']} al {r['hasta']}") if r["modo"] != "sin" else f"Generado el {r['generado']}"
        filas = [["#" + r["empresa"]["nombre"]], [f"NIT {r['empresa']['nit']}" if r["empresa"]["nit"] else ""], ["#" + r["titulo"]], [per]]
        if r.get("subtitulo"):
            filas.append([r["subtitulo"]])
        filas += [[], ["#" + cols[0]["t"]] + [c["t"] for c in cols[1:]]]

        def val(v, tipo):
            if v is None or v == "":
                return None
            if tipo in ("dinero",):
                return round(float(v), 2)
            if tipo in ("numero", "pct") and isinstance(v, (int, float)):
                return round(float(v), 2) if tipo == "pct" else (int(v) if float(v).is_integer() else float(v))
            return v
        for f in r["filas"]:
            c = list(f["c"]) + [""] * (len(cols) - len(f["c"]))
            sangria = "   " * int(f.get("n") or 0)
            fila_x = []
            for i, (v, k) in enumerate(zip(c, cols)):
                x = val(v, k["tipo"])
                if i in (0, 1) and isinstance(x, str) and k["tipo"] == "texto" and sangria and (i == 1 or cols[0]["tipo"] != "texto" or not str(c[0])):
                    x = sangria + x
                fila_x.append(x)
            if f.get("s") or (f.get("b") and f.get("t")):
                fila_x[0] = "#" + str(fila_x[0] if fila_x[0] is not None else "")
            filas.append(fila_x)
        if r.get("total"):
            filas.append(["#" + str(r["total"][0] or "")] + [val(v, k["tipo"]) for v, k in zip(r["total"][1:], cols[1:])])
        for n in r.get("notas") or []:
            filas.append([])
            filas.append([n])
        anchos = []
        for i, c in enumerate(cols):
            largo = max([len(str(c["t"]))] + [len(str(f["c"][i])) for f in r["filas"][:400] if i < len(f["c"]) and f["c"][i] not in (None, "")] + [0])
            anchos.append(17 if c["tipo"] == "dinero" else min(max(12, largo + 2), 60 if c["tipo"] == "texto" else 14))
        datos = excel_simple.escribir([(r["titulo"][:31], filas, anchos)])
        nombre = re.sub(r"[^A-Za-z0-9_-]+", "_", f"{r['titulo']}_{r['hasta'] if r['modo'] != 'periodo' else r['desde'] + '_a_' + r['hasta']}")
        return Response(datos, mimetype="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                        headers={"Content-Disposition": f'attachment; filename="{nombre}.xlsx"'})

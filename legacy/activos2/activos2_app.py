"""Taller Activos I y II · un solo sistema contable de práctica (SENA). 2026-11-29: Activos I y Activos II usan este
mismo programa; cada carpeta conserva sus datos (Activos I: data/activos.db, Activos II: data/taller_a2.db).

Flask + sqlite3, sin ORM. Base de datos propia en data/activos.db (no toca el
taller de costos). El instructor crea empresas y, dentro de cada empresa, los
usuarios. Cada empresa registra ventas, POS, compras, cobros, pagos y
consignaciones; todo genera asientos automáticos y alimenta el libro de bancos
que se concilia contra el extracto que publica el instructor.
"""
import json
import os
import re
import secrets
import sqlite3
from datetime import date, datetime
from functools import wraps

from flask import Flask, Response, abort, g, jsonify, request, send_from_directory, session
from werkzeug.security import check_password_hash, generate_password_hash

try:
    from a1_conciliacion import calcular
except ImportError:  # cuando se carga como paquete
    from .a1_conciliacion import calcular


# ---------------------------------------------------------------- hora de Colombia (UTC-5, sin horario de verano)
# El servidor está en UTC: todo el proceso trabaja en hora de Colombia.
os.environ["TZ"] = "<-05>5"
try:
    import time as _time
    _time.tzset()
except AttributeError:  # Windows
    pass

AQUI = os.path.dirname(os.path.abspath(__file__))
DATA = os.path.join(AQUI, "data")
# ---------------------------------------------------------------- cuál taller es (mismo programa en las dos carpetas)
# Activos II tiene su base de datos con otro nombre; también se puede fijar con data/taller.txt («activos1» o «activos2»).
def _cual_taller():
    t = ""
    try:
        with open(os.path.join(DATA, "taller.txt")) as f:
            t = f.read().strip()
    except OSError:
        pass
    if t in ("activos1", "activos2"):
        return t
    return "activos2" if os.path.exists(os.path.join(DATA, "taller_a2.db")) else "activos1"


TALLER = _cual_taller()
ES_A2 = TALLER == "activos2"
NOMBRE_TALLER = "Activos II" if ES_A2 else "Activos I"
DB = os.path.join(DATA, "taller_a2.db" if ES_A2 else "activos.db")
# Cuentas que cada taller usó desde el comienzo (las claves de los ejercicios ya hechos dependen de ellas)
CT = ({"ventas": "413595", "iva_gen": "240805", "iva_desc": "240810", "costo_venta": "613595"} if ES_A2 else
      {"ventas": "413505", "iva_gen": "240801", "iva_desc": "240802", "costo_venta": "613535"})
VERSION = "3.0"
# Copia de prueba creada desde el portal (/home/kiper/t_<nombre>): no escribe en las bases comunes (Aula, perfiles)
ES_COPIA = os.path.basename(AQUI).startswith("t_")
import sys as _sys  # noqa: E402
if AQUI not in _sys.path:
    _sys.path.append(AQUI)


def _secret():
    os.makedirs(DATA, exist_ok=True)
    p = os.path.join(DATA, "secret.key")
    if not os.path.exists(p):
        with open(p, "w") as f:
            f.write(secrets.token_hex(32))
    with open(p) as f:
        return f.read().strip()


app = Flask(__name__, static_folder=os.path.join(AQUI, "static"), static_url_path="/static")
app.config.update(
    SECRET_KEY=_secret(),
    SESSION_COOKIE_NAME="a2_sesion" if ES_A2 else "activos1_sesion",
    SESSION_COOKIE_SAMESITE="Lax",
    SESSION_COOKIE_HTTPONLY=True,
    PERMANENT_SESSION_LIFETIME=60 * 60 * 24 * 14,
    MAX_CONTENT_LENGTH=4 * 1024 * 1024,
    JSON_SORT_KEYS=False,
)

# ---------------------------------------------------------------- base de datos
ESQUEMA = """
CREATE TABLE IF NOT EXISTS empresas (
  id INTEGER PRIMARY KEY, nombre TEXT NOT NULL, nit TEXT, direccion TEXT, ciudad TEXT,
  telefono TEXT, actividad TEXT, responsable_iva INTEGER DEFAULT 1, fecha_inicio TEXT,
  activa INTEGER DEFAULT 1, creado TEXT);
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY, username TEXT UNIQUE NOT NULL, nombre TEXT, pw TEXT NOT NULL,
  role TEXT NOT NULL, empresa_id INTEGER, cargo TEXT, activo INTEGER DEFAULT 1, creado TEXT, ultimo TEXT);
CREATE TABLE IF NOT EXISTS cuentas (
  id INTEGER PRIMARY KEY, empresa_id INTEGER NOT NULL, codigo TEXT NOT NULL, nombre TEXT NOT NULL,
  naturaleza TEXT, UNIQUE(empresa_id, codigo));
CREATE TABLE IF NOT EXISTS bancos (
  id INTEGER PRIMARY KEY, empresa_id INTEGER NOT NULL, nombre TEXT NOT NULL, numero TEXT, tipo TEXT,
  cuenta TEXT DEFAULT '111005', saldo_inicial REAL DEFAULT 0, fecha_inicial TEXT, activo INTEGER DEFAULT 1);
CREATE TABLE IF NOT EXISTS terceros (
  id INTEGER PRIMARY KEY, empresa_id INTEGER NOT NULL, tipo TEXT, doc TEXT, nombre TEXT NOT NULL,
  telefono TEXT, correo TEXT, direccion TEXT);
CREATE TABLE IF NOT EXISTS productos (
  id INTEGER PRIMARY KEY, empresa_id INTEGER NOT NULL, codigo TEXT, nombre TEXT NOT NULL,
  precio REAL DEFAULT 0, costo REAL DEFAULT 0, iva REAL DEFAULT 19, stock REAL DEFAULT 0, activo INTEGER DEFAULT 1);
CREATE TABLE IF NOT EXISTS documentos (
  id INTEGER PRIMARY KEY, empresa_id INTEGER NOT NULL, tipo TEXT NOT NULL, numero TEXT NOT NULL,
  fecha TEXT NOT NULL, tercero_id INTEGER, forma TEXT, medio TEXT, banco_id INTEGER, referencia TEXT,
  subtotal REAL DEFAULT 0, iva REAL DEFAULT 0, retencion REAL DEFAULT 0, total REAL DEFAULT 0,
  aplica_a INTEGER, detalle TEXT, observaciones TEXT, estado TEXT DEFAULT 'activo',
  usuario_id INTEGER, creado TEXT);
CREATE TABLE IF NOT EXISTS asientos (
  id INTEGER PRIMARY KEY, documento_id INTEGER NOT NULL, empresa_id INTEGER NOT NULL, fecha TEXT,
  cuenta TEXT NOT NULL, banco_id INTEGER, tercero_id INTEGER, concepto TEXT,
  debito REAL DEFAULT 0, credito REAL DEFAULT 0, ext_ref TEXT);
CREATE TABLE IF NOT EXISTS extractos (
  id INTEGER PRIMARY KEY, empresa_id INTEGER NOT NULL, banco_id INTEGER NOT NULL, periodo TEXT NOT NULL,
  saldo_inicial REAL DEFAULT 0, filas TEXT DEFAULT '[]', publicado INTEGER DEFAULT 0, actualizado TEXT,
  UNIQUE(banco_id, periodo));
CREATE TABLE IF NOT EXISTS conciliaciones (
  id INTEGER PRIMARY KEY, empresa_id INTEGER NOT NULL, banco_id INTEGER NOT NULL, periodo TEXT NOT NULL,
  datos TEXT DEFAULT '{}', estado TEXT DEFAULT 'abierta', usuario_id INTEGER, actualizado TEXT,
  UNIQUE(banco_id, periodo));
CREATE TABLE IF NOT EXISTS kardex (
  id INTEGER PRIMARY KEY, empresa_id INTEGER NOT NULL, producto_id INTEGER NOT NULL, documento_id INTEGER,
  fecha TEXT, tipo TEXT, detalle TEXT, ent_cant REAL DEFAULT 0, ent_cu REAL DEFAULT 0, ent_total REAL DEFAULT 0,
  sal_cant REAL DEFAULT 0, sal_cu REAL DEFAULT 0, sal_total REAL DEFAULT 0, saldo_cant REAL DEFAULT 0,
  saldo_total REAL DEFAULT 0, promedio REAL DEFAULT 0, capas TEXT, consumo TEXT, anulado INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS activos (
  id INTEGER PRIMARY KEY, empresa_id INTEGER NOT NULL, codigo TEXT, nombre TEXT NOT NULL, clase TEXT NOT NULL,
  area TEXT DEFAULT 'admin', fecha_compra TEXT, fecha_uso TEXT, costo REAL DEFAULT 0, residual REAL DEFAULT 0,
  vida_meses INTEGER DEFAULT 12, metodo TEXT DEFAULT 'linea_recta', unidades_total REAL DEFAULT 0,
  acum_inicial REAL DEFAULT 0, ubicacion TEXT, responsable TEXT, soporte TEXT, estado TEXT DEFAULT 'activo',
  re_desde INTEGER, re_base REAL, re_residual REAL, re_vida INTEGER, documento_id INTEGER, creado TEXT);
CREATE TABLE IF NOT EXISTS depreciaciones (
  id INTEGER PRIMARY KEY, empresa_id INTEGER NOT NULL, activo_id INTEGER NOT NULL, periodo TEXT NOT NULL,
  mes_n INTEGER, unidades REAL, valor REAL, documento_id INTEGER);
CREATE TABLE IF NOT EXISTS novedades (
  id INTEGER PRIMARY KEY, empresa_id INTEGER NOT NULL, activo_id INTEGER NOT NULL, fecha TEXT, tipo TEXT,
  descripcion TEXT, valor REAL DEFAULT 0, documento_id INTEGER, creado TEXT);
CREATE TABLE IF NOT EXISTS settings (k TEXT PRIMARY KEY, v TEXT);
CREATE TABLE IF NOT EXISTS ejercicios (
  id INTEGER PRIMARY KEY, titulo TEXT NOT NULL, hasta TEXT NOT NULL, clave_id INTEGER, grupos TEXT, publicado INTEGER DEFAULT 1,
  orden INTEGER DEFAULT 0, creado TEXT, clave_json TEXT);
CREATE INDEX IF NOT EXISTS ix_asi_emp ON asientos(empresa_id, cuenta);
CREATE INDEX IF NOT EXISTS ix_asi_doc ON asientos(documento_id);
CREATE INDEX IF NOT EXISTS ix_doc_emp ON documentos(empresa_id, tipo);
"""

# Plan de cuentas inicial (PUC Colombia, decreto 2650). Cada empresa puede editarlo.
PUC = [
    ("110505", "Caja general", "D"), ("110510", "Cajas menores", "D"),
    ("111005", "Bancos - moneda nacional", "D"), ("112005", "Cuentas de ahorro - bancos", "D"),
    ("130505", "Clientes nacionales", "D"), ("136595", "Cuentas por cobrar a trabajadores - faltantes de caja", "D"), ("135515", "Anticipo retención en la fuente", "D"),
    ("135517", "Anticipo impuesto a las ventas retenido", "D"),
    ("143505", "Mercancías no fabricadas por la empresa", "D"),
    ("152405", "Equipo de oficina - muebles y enseres", "D"), ("152805", "Equipo de cómputo", "D"),
    ("220505", "Proveedores nacionales", "C"), ("233595", "Costos y gastos por pagar - otros", "C"),
    ("236540", "Retención en la fuente - compras", "C"), ("236525", "Retención en la fuente - servicios", "C"),
    ("240801", "IVA generado en ventas", "C"), ("240802", "IVA descontable en compras", "D"),
    ("310505", "Capital suscrito y pagado", "C"),
    ("413505", "Comercio al por mayor y al por menor", "C"), ("417505", "Devoluciones en ventas", "D"),
    ("421005", "Ingresos financieros - intereses", "C"), ("429581", "Ingresos diversos - sobrantes de caja", "C"), ("425050", "Ingresos diversos - reintegro de otros costos", "C"),
    ("510506", "Gastos de personal - sueldos", "D"), ("511595", "Impuestos - gravamen a los movimientos financieros", "D"),
    ("512010", "Arrendamientos - construcciones y edificaciones", "D"), ("513525", "Servicios - acueducto y alcantarillado", "D"),
    ("513530", "Servicios - energía eléctrica", "D"), ("513535", "Servicios - teléfono e internet", "D"),
    ("519530", "Útiles, papelería y fotocopias", "D"), ("519595", "Gastos diversos - otros", "D"),
    ("530505", "Gastos bancarios", "D"), ("530515", "Comisiones", "D"), ("530520", "Intereses", "D"),
    ("613535", "Costo de ventas - comercio al por menor", "D"),
]
# 2026-11-29 programa único: también las cuentas de activos fijos, deterioro y ajustes de inventario (de Activos II).
# Las de ventas, IVA y costo de ventas son las de cada taller (CT), para que sus claves sigan sirviendo.
_PUC_EXTRA = [
    ('110505', 'Caja general', 'D'),
    ('110510', 'Cajas menores', 'D'),
    ('111005', 'Bancos - moneda nacional', 'D'),
    ('112005', 'Cuentas de ahorro - bancos', 'D'),
    ('130505', 'Clientes nacionales', 'D'),
    ('136595', 'Cuentas por cobrar a trabajadores - faltantes de caja', 'D'),
    ('135515', 'Anticipo de impuestos - retención en la fuente', 'D'),
    ('135517', 'Anticipo de impuestos - IVA retenido', 'D'),
    ('135595', 'Anticipo de impuestos - otros (IVA activos fijos reales productivos)', 'D'),
    ('143505', 'Mercancías no fabricadas por la empresa', 'D'),
    ('149905', 'Deterioro de inventarios', 'C'),
    ('150405', 'Terrenos urbanos', 'D'),
    ('151605', 'Construcciones y edificaciones', 'D'),
    ('152005', 'Maquinaria y equipo', 'D'),
    ('152405', 'Muebles y enseres', 'D'),
    ('152805', 'Equipo de procesamiento de datos', 'D'),
    ('154005', 'Flota y equipo de transporte - autos y camionetas', 'D'),
    ('154008', 'Flota y equipo de transporte - furgones', 'D'),
    ('159205', 'Depreciación acumulada - construcciones y edificaciones', 'C'),
    ('159210', 'Depreciación acumulada - maquinaria y equipo', 'C'),
    ('159215', 'Depreciación acumulada - equipo de oficina', 'C'),
    ('159220', 'Depreciación acumulada - equipo de computación', 'C'),
    ('159235', 'Depreciación acumulada - flota y equipo de transporte', 'C'),
    ('163505', 'Licencias - programas de computador (software)', 'D'),
    ('169840', 'Amortización acumulada - licencias', 'C'),
    ('170520', 'Gastos pagados por anticipado - seguros', 'D'),
    ('220505', 'Proveedores nacionales', 'C'),
    ('233595', 'Costos y gastos por pagar - otros', 'C'),
    ('236540', 'Retención en la fuente - compras', 'C'),
    ('236525', 'Retención en la fuente - servicios', 'C'),
    ('240805', 'IVA generado en ventas', 'C'),
    ('240810', 'IVA descontable en compras', 'D'),
    ('310505', 'Capital suscrito y pagado', 'C'),
    ('413595', 'Comercio - venta de otros productos', 'C'),
    ('417505', 'Devoluciones en ventas', 'D'),
    ('421005', 'Ingresos financieros - intereses', 'C'),
    ('429581', 'Ingresos diversos - sobrantes de caja', 'C'),
    ('424504', 'Utilidad en venta de propiedades, planta y equipo', 'C'),
    ('425035', 'Sobrantes de inventario', 'C'),
    ('425050', 'Reintegro de otros costos y gastos', 'C'),
    ('425095', 'Recuperación de deterioro de inventarios', 'C'),
    ('510506', 'Gastos de personal - sueldos', 'D'),
    ('511595', 'Impuestos - gravamen a los movimientos financieros', 'D'),
    ('512010', 'Arrendamientos - construcciones y edificaciones', 'D'),
    ('513530', 'Servicios - energía eléctrica', 'D'),
    ('514540', 'Mantenimiento - flota y equipo de transporte (administración)', 'D'),
    ('514595', 'Mantenimiento y reparaciones - otros (administración)', 'D'),
    ('516005', 'Depreciación - construcciones y edificaciones', 'D'),
    ('516010', 'Depreciación - maquinaria y equipo', 'D'),
    ('516015', 'Depreciación - equipo de oficina', 'D'),
    ('516020', 'Depreciación - equipo de computación', 'D'),
    ('516035', 'Depreciación - flota y equipo de transporte', 'D'),
    ('516510', 'Amortización - intangibles', 'D'),
    ('519530', 'Útiles, papelería y fotocopias', 'D'),
    ('519595', 'Gastos diversos - otros', 'D'),
    ('524540', 'Mantenimiento - flota y equipo de transporte (ventas)', 'D'),
    ('524595', 'Mantenimiento y reparaciones - otros (ventas)', 'D'),
    ('526005', 'Depreciación - construcciones y edificaciones (ventas)', 'D'),
    ('526010', 'Depreciación - maquinaria y equipo (ventas)', 'D'),
    ('526015', 'Depreciación - equipo de oficina (ventas)', 'D'),
    ('526020', 'Depreciación - equipo de computación (ventas)', 'D'),
    ('526035', 'Depreciación - flota y equipo de transporte (ventas)', 'D'),
    ('526510', 'Amortización - intangibles (ventas)', 'D'),
    ('529595', 'Gastos diversos de ventas - otros (faltantes de inventario)', 'D'),
    ('529915', 'Deterioro de inventarios (gasto)', 'D'),
    ('530505', 'Gastos bancarios', 'D'),
    ('530520', 'Intereses', 'D'),
    ('531015', 'Pérdida en venta y retiro de propiedades, planta y equipo', 'D'),
    ('613595', 'Costo de ventas - otros productos', 'D'),
]
_OTRO_TALLER = {"413505", "240801", "240802", "613535"} if ES_A2 else {"413595", "240805", "240810", "613595"}
PUC = [c for c in PUC if c[0] not in _OTRO_TALLER] + [c for c in _PUC_EXTRA if c[0] not in _OTRO_TALLER and c[0] not in {x[0] for x in PUC}]

PREFIJO = {"AC": "AC", "FV": "FV", "POS": "POS", "FC": "FC", "RC": "RC", "CE": "CE", "CONS": "CONS", "CC": "CC", "NB": "NB",
           "NCV": "NC-V", "NCC": "NC-C", "AJ": "AJ", "AF": "AF", "DEP": "DEP", "NOV": "NOV", "VA": "VA"}
NOMBRE_DOC = {"AC": "Ajuste de arqueo de caja (sobrante o faltante)", "FV": "Factura de venta", "POS": "Venta POS", "FC": "Factura de compra", "RC": "Recibo de caja",
              "CE": "Comprobante de egreso", "CONS": "Consignación / traslado", "CC": "Comprobante contable", "NB": "Nota bancaria (ajuste de conciliación)",
              "NCV": "Nota crédito - devolución en ventas", "NCC": "Nota crédito del proveedor - devolución en compras",
              "AJ": "Ajuste de inventario", "AF": "Adquisición de activo fijo", "DEP": "Depreciación y amortización del mes",
              "NOV": "Novedad de activo fijo", "VA": "Venta o baja de activo fijo"}

# Clases de activos: cuenta del activo, acumulada, gasto de administración y gasto de ventas.
CLASES = {
    "terrenos": dict(nombre="Terrenos (no se deprecian)", activo="150405", acum=None, adm=None, ven=None),
    "construcciones": dict(nombre="Construcciones y edificaciones", activo="151605", acum="159205", adm="516005", ven="526005"),
    "maquinaria": dict(nombre="Maquinaria y equipo", activo="152005", acum="159210", adm="516010", ven="526010"),
    "muebles": dict(nombre="Muebles y enseres / equipo de oficina", activo="152405", acum="159215", adm="516015", ven="526015"),
    "computo": dict(nombre="Equipo de cómputo", activo="152805", acum="159220", adm="516020", ven="526020"),
    "vehiculos": dict(nombre="Flota y equipo de transporte", activo="154008", acum="159235", adm="516035", ven="526035"),
    "licencias": dict(nombre="Intangible: licencias de software", activo="163505", acum="169840", adm="516510", ven="526510"),
}
METODOS = {"linea_recta": "Línea recta", "unidades": "Unidades de producción", "suma_digitos": "Suma de los dígitos de los años",
           "saldos_decrecientes": "Saldos decrecientes (tasa fija)", "doble_saldo": "Doble saldo decreciente"}

# Qué puede hacer cada cargo dentro de la empresa.
TODO = {"ventas", "pos", "compras", "cobros", "pagos", "traslados", "maestros", "contab", "conciliacion", "activos", "inventario"}
CARGOS = {
    "administrador": TODO | {"usuarios"},
    "contador": set(TODO),
    "auxiliar": set(TODO),
    "almacenista": {"inventario", "compras", "maestros"},
    "cajero": {"pos", "cobros", "traslados"},
    "vendedor": {"ventas", "pos", "maestros"},
}


def db():
    if "db" not in g:
        g.db = sqlite3.connect(DB, timeout=30)  # con muchos aprendices a la vez: esperar en vez de fallar
        g.db.row_factory = sqlite3.Row
        g.db.execute("PRAGMA foreign_keys = ON")
    return g.db


@app.teardown_appcontext
def _cerrar(_):
    c = g.pop("db", None)
    if c is not None:
        c.close()


def _esquema_inventario(con):
    """Programa único (2026-11-29): kárdex por producto (promedio o PEPS), activos fijos y método de inventario en los dos talleres.
    Los productos que ya existían sin kárdex arrancan con un renglón «Saldo inicial» con sus existencias y su costo."""
    con.executescript("CREATE INDEX IF NOT EXISTS ix_kar ON kardex(producto_id, id);\n"
                      "CREATE INDEX IF NOT EXISTS ix_dep ON depreciaciones(activo_id, periodo);")
    ecols = {r[1] for r in con.execute("PRAGMA table_info(empresas)")}
    if "metodo_inv" not in ecols:
        con.execute("ALTER TABLE empresas ADD COLUMN metodo_inv TEXT DEFAULT 'promedio'")
    pcols = {r[1] for r in con.execute("PRAGMA table_info(productos)")}
    for c, t in (("valor", "REAL DEFAULT 0"), ("capas", "TEXT DEFAULT '[]'"), ("deterioro", "REAL DEFAULT 0"), ("unidad", "TEXT DEFAULT 'unidad'")):
        if c not in pcols:
            con.execute(f"ALTER TABLE productos ADD COLUMN {c} {t}")
    if con.execute("SELECT 1 FROM settings WHERE k='kardex_inicial'").fetchone():
        return
    hoy_ = datetime.now().strftime("%Y-%m-%d")
    for pid, eid, stock, costo, fi in con.execute(
            "SELECT p.id, p.empresa_id, COALESCE(p.stock,0), COALESCE(p.costo,0), e.fecha_inicio FROM productos p "
            "LEFT JOIN empresas e ON e.id=p.empresa_id WHERE NOT EXISTS (SELECT 1 FROM kardex k WHERE k.producto_id=p.id)").fetchall():
        valor = float(round(stock * costo)) if stock else 0.0
        capas = json.dumps([[stock, valor]] if stock > 0 else [])
        con.execute("UPDATE productos SET valor=?, capas=? WHERE id=?", (valor, capas, pid))
        if stock:
            con.execute("INSERT INTO kardex(empresa_id,producto_id,documento_id,fecha,tipo,detalle,ent_cant,ent_cu,ent_total,saldo_cant,saldo_total,promedio,capas) "
                        "VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)",
                        (eid, pid, None, fi or hoy_, "SI", "Saldo al empezar el kárdex", stock, costo, valor, stock, valor, costo, capas))
    con.execute("INSERT INTO settings(k,v) VALUES('kardex_inicial', ?)", (hoy_,))


def init_db():
    os.makedirs(DATA, exist_ok=True)
    con = sqlite3.connect(DB)
    con.executescript(ESQUEMA)
    cols = {r[1] for r in con.execute("PRAGMA table_info(empresas)")}
    if "codigo" not in cols:
        con.execute("ALTER TABLE empresas ADD COLUMN codigo TEXT")
    for c in ("grupo_id", "dueno_id", "tocado"):
        if c not in cols:
            con.execute(f"ALTER TABLE empresas ADD COLUMN {c} INTEGER")
    if "origen_id" not in {r[1] for r in con.execute("PRAGMA table_info(bancos)")}:
        con.execute("ALTER TABLE bancos ADD COLUMN origen_id INTEGER")
    con.execute("CREATE INDEX IF NOT EXISTS ix_emp_grupo ON empresas(grupo_id, dueno_id)")
    # fichas (grupos de formación): cada una con sus propias empresas y aprendices. Lo que ya existía es la ficha 1.
    con.execute("CREATE TABLE IF NOT EXISTS fichas (id INTEGER PRIMARY KEY, nombre TEXT NOT NULL, creado TEXT)")
    if not con.execute("SELECT 1 FROM fichas").fetchone():
        con.execute("INSERT INTO fichas(id, nombre, creado) VALUES(1, 'Ficha 1', ?)", (datetime.now().strftime("%Y-%m-%d %H:%M"),))
    if "ficha_id" not in cols:
        con.execute("ALTER TABLE empresas ADD COLUMN ficha_id INTEGER")
    if "ejercicio_id" not in cols:  # libro de práctica de un ejercicio (aparte del taller general)
        con.execute("ALTER TABLE empresas ADD COLUMN ejercicio_id INTEGER")
    if "practica_activa" not in {r[1] for r in con.execute("PRAGMA table_info(ejercicios)")}:  # el instructor abre la práctica
        con.execute("ALTER TABLE ejercicios ADD COLUMN practica_activa INTEGER DEFAULT 0")
    if not con.execute("SELECT 1 FROM settings WHERE k='practicas_en_blanco'").fetchone():
        for (lid,) in con.execute("SELECT id FROM empresas WHERE ejercicio_id IS NOT NULL").fetchall():
            for t in ("asientos", "documentos", "extractos", "conciliaciones", "productos", "terceros", "bancos", "cuentas"):
                con.execute(f"DELETE FROM {t} WHERE empresa_id=?", (lid,))
            con.executemany("INSERT INTO cuentas(empresa_id,codigo,nombre,naturaleza) VALUES(?,?,?,?)", [(lid, *c) for c in PUC])
            con.execute("INSERT INTO terceros(empresa_id,tipo,doc,nombre) VALUES(?,?,?,?)", (lid, "cliente", "222222222222", "Consumidor final"))
            con.execute("UPDATE empresas SET tocado=0 WHERE id=?", (lid,))
        con.execute("INSERT INTO settings(k,v) VALUES('practicas_en_blanco','1')")
    con.execute("UPDATE empresas SET ficha_id=1 WHERE ficha_id IS NULL AND grupo_id IS NULL")
    if "ficha_id" not in {r[1] for r in con.execute("PRAGMA table_info(ejercicios)")}:
        con.execute("ALTER TABLE ejercicios ADD COLUMN ficha_id INTEGER")
    con.execute("UPDATE ejercicios SET ficha_id=1 WHERE ficha_id IS NULL")
    dcols = {r[1] for r in con.execute("PRAGMA table_info(documentos)")}
    for c, t in (("asiento_clave", "TEXT"), ("asiento_estado", "TEXT"), ("asiento_intentos", "INTEGER"), ("asiento_aprendiz", "TEXT")):
        if c not in dcols:
            con.execute(f"ALTER TABLE documentos ADD COLUMN {c} {t}")
    _esquema_inventario(con)
    con.commit()
    con.close()


def _respaldo_antes_v3():
    """Una sola vez: copia de la base tal como estaba antes del programa único (data/<base>.antes_v3)."""
    dest = DB + ".antes_v3"
    if os.path.exists(DB) and not os.path.exists(dest):
        a, b = sqlite3.connect(DB, timeout=30), sqlite3.connect(dest)
        try:
            a.backup(b)
        finally:
            b.close()
            a.close()


try:
    _respaldo_antes_v3()
except Exception as _e_rv3:  # si fallara, el taller sigue igual
    print("Respaldo antes de v3 no se hizo:", _e_rv3)
init_db()


def _aplicar_recuperacion():
    """Restablece claves olvidadas. Se sube data/recuperar_clave.json con [{"taller": "activos"|"costos",
    "username": ..., "hash": <hash werkzeug>}] y se recarga la web app. El archivo se borra al aplicarlo."""
    p = os.path.join(DATA, "recuperar_clave.json")
    if not os.path.exists(p):
        return
    try:
        with open(p, encoding="utf-8") as f:
            items = json.load(f)
        for it in items:
            h, us = it.get("hash") or "", (it.get("username") or "").strip().lower()
            if not h.startswith(("scrypt:", "pbkdf2:")) or not us:
                continue
            if it.get("taller") == "costos" and os.path.exists(COSTOS_DB):
                con = sqlite3.connect(COSTOS_DB, timeout=20)
                con.execute("UPDATE users SET password=? WHERE username=? AND role='instructor'", (h, us))
            else:
                con = sqlite3.connect(DB, timeout=20)
                con.execute("UPDATE users SET pw=? WHERE username=? AND role='instructor'", (h, us))
            con.commit()
            con.close()
    finally:
        os.remove(p)


def ahora():
    return datetime.now().strftime("%Y-%m-%d %H:%M:%S")


def hoy():
    return date.today().isoformat()


def rows(cur):
    return [dict(r) for r in cur]


def num(x, d=0.0):
    try:
        if isinstance(x, str):
            x = x.replace(" ", "").replace("$", "")
            if x.count(",") and x.count("."):
                x = x.replace(".", "").replace(",", ".")
            elif x.count(",") == 1 and len(x.split(",")[1]) <= 2:
                x = x.replace(",", ".")
            else:
                x = x.replace(",", "")
        return float(x)
    except (TypeError, ValueError):
        return d


def pesos(x):
    return float(round(num(x)))


def fecha_ok(s):
    s = (s or "").strip()[:10]
    if not re.match(r"^\d{4}-\d{2}-\d{2}$", s):
        abort(400, "Fecha inválida (use AAAA-MM-DD)")
    return s


def err(msg, code=400):
    return jsonify({"error": msg}), code


@app.errorhandler(400)
@app.errorhandler(401)
@app.errorhandler(403)
@app.errorhandler(404)
def _http_err(e):
    if request.path.startswith("/api/"):
        return jsonify({"error": getattr(e, "description", str(e))}), e.code
    return e


# ---------------------------------------------------------------- sesión y permisos
def usuario():
    uid = session.get("uid")
    if not uid:
        return None
    u = db().execute("SELECT * FROM users WHERE id=? AND activo=1", (uid,)).fetchone()
    return dict(u) if u else None


def login_requerido(f):
    @wraps(f)
    def w(*a, **k):
        u = usuario()
        if not u:
            abort(401, "Inicie sesión")
        g.u = u
        return f(*a, **k)
    return w


def instructor_requerido(f):
    @wraps(f)
    def w(*a, **k):
        u = usuario()
        if not u:
            abort(401, "Inicie sesión")
        if u["role"] != "instructor":
            abort(403, "Solo el instructor")
        g.u = u
        return f(*a, **k)
    return w


def empresa_actual():
    """Empresa sobre la que se trabaja. El instructor la elige; el aprendiz tiene la suya."""
    u = g.u
    eid = eid_sesion(u)
    if not eid:
        abort(400, "Elija una empresa")
    e = db().execute("SELECT * FROM empresas WHERE id=?", (eid,)).fetchone()
    if not e:
        abort(404, "Empresa no encontrada")
    g.emp = dict(e)
    return dict(e)


def eid_sesion(u):
    """Libro en el que trabaja el usuario: el del taller general o, si entró a una práctica, el de esa práctica."""
    if u["role"] == "instructor":
        eid = session.get("empresa_id")
        r = db().execute("SELECT COALESCE(grupo_id, id) gr FROM empresas WHERE id=?", (eid,)).fetchone() if eid else None
        grupo = r["gr"] if r else None
    else:
        grupo = u["empresa_id"]
        eid = libro_de(grupo, u["id"]) if grupo else None
    xp = session.get("practica")
    if xp and grupo:
        if any(x["id"] == xp and (u["role"] == "instructor" or x.get("practica_activa") or corrigiendo()) for x in ejercicios_de(grupo, u["role"] != "instructor" and not corrigiendo())):
            ver = session.get("practica_ver") if u["role"] == "instructor" else None
            if ver and db().execute("SELECT 1 FROM users WHERE id=? AND empresa_id=? AND role='aprendiz'", (ver, grupo)).fetchone():
                return libro_de(grupo, ver, xid=xp)  # el instructor está viendo la práctica de un aprendiz
            session.pop("practica_ver", None)
            return libro_de(grupo, u["id"], xid=xp)
        session.pop("practica", None)
    return eid


# ---------------------------------------------------------------- libros de cada integrante
# La empresa que crea el instructor es la PLANTILLA del Grupo Colaborativo (grupo_id NULL).
# Cada integrante trabaja en su propia copia (empresas.grupo_id = plantilla, dueno_id = usuario).
def gid(e):
    return e.get("grupo_id") or e["id"]


def ficha_actual():
    """Ficha que el instructor está viendo (si está dentro de una empresa, la de esa empresa)."""
    eid = session.get("empresa_id")
    if eid:
        r = db().execute("SELECT p.ficha_id FROM empresas e JOIN empresas p ON p.id=COALESCE(e.grupo_id, e.id) WHERE e.id=?", (eid,)).fetchone()
        if r and r["ficha_id"]:
            session["ficha_id"] = r["ficha_id"]
    f = session.get("ficha_id")
    if f and db().execute("SELECT 1 FROM fichas WHERE id=?", (f,)).fetchone():
        return f
    r = db().execute("SELECT id FROM fichas ORDER BY id LIMIT 1").fetchone()
    session["ficha_id"] = r["id"] if r else 1
    return session["ficha_id"]


def ficha_de_empresa(eid):
    r = db().execute("SELECT p.ficha_id FROM empresas e JOIN empresas p ON p.id=COALESCE(e.grupo_id, e.id) WHERE e.id=?", (eid,)).fetchone()
    return (r["ficha_id"] if r else None) or 1


@app.get("/api/instructor/fichas")
@instructor_requerido
def api_fichas():
    con = db()
    out = []
    for f in rows(con.execute("SELECT * FROM fichas ORDER BY id")):
        f["empresas"] = con.execute("SELECT COUNT(*) FROM empresas WHERE ficha_id=? AND grupo_id IS NULL", (f["id"],)).fetchone()[0]
        f["aprendices"] = con.execute("SELECT COUNT(*) FROM users u JOIN empresas e ON e.id=u.empresa_id WHERE e.ficha_id=? AND u.role='aprendiz'", (f["id"],)).fetchone()[0]
        out.append(f)
    return jsonify({"fichas": out, "actual": ficha_actual()})


@app.post("/api/instructor/fichas")
@instructor_requerido
def api_crear_ficha():
    nombre = (request.get_json(force=True).get("nombre") or "").strip()
    if not nombre:
        return err("Escriba el nombre o número de la ficha")
    fid = db().execute("INSERT INTO fichas(nombre, creado) VALUES(?,?)", (nombre, ahora())).lastrowid
    db().commit()
    session.pop("empresa_id", None)
    session["ficha_id"] = fid
    return jsonify({"ok": True, "id": fid})


@app.put("/api/instructor/fichas/<int:fid>")
@instructor_requerido
def api_renombrar_ficha(fid):
    nombre = (request.get_json(force=True).get("nombre") or "").strip()
    if not nombre:
        return err("Escriba el nombre de la ficha")
    db().execute("UPDATE fichas SET nombre=? WHERE id=?", (nombre, fid))
    db().commit()
    return jsonify({"ok": True})


@app.delete("/api/instructor/fichas/<int:fid>")
@instructor_requerido
def api_borrar_ficha(fid):
    if db().execute("SELECT 1 FROM empresas WHERE ficha_id=? AND grupo_id IS NULL", (fid,)).fetchone():
        return err("Esta ficha todavía tiene empresas. Bórrelas primero.")
    if db().execute("SELECT COUNT(*) FROM fichas").fetchone()[0] <= 1:
        return err("Debe quedar al menos una ficha")
    db().execute("DELETE FROM fichas WHERE id=?", (fid,))
    db().execute("DELETE FROM ejercicios WHERE ficha_id=?", (fid,))
    db().commit()
    session.pop("ficha_id", None)
    return jsonify({"ok": True})


@app.post("/api/instructor/fichas/<int:fid>/entrar")
@instructor_requerido
def api_entrar_ficha(fid):
    if not db().execute("SELECT 1 FROM fichas WHERE id=?", (fid,)).fetchone():
        abort(404, "Ficha no encontrada")
    session.pop("empresa_id", None)
    session["ficha_id"] = fid
    return jsonify({"ok": True})


TABLAS_LIBRO = ("asientos", "documentos", "kardex", "depreciaciones", "novedades", "activos", "extractos", "conciliaciones", "productos", "terceros", "bancos", "cuentas")


def vaciar_libro(eid):
    for t in TABLAS_LIBRO:
        db().execute(f"DELETE FROM {t} WHERE empresa_id=?", (eid,))


def clonar_libro(src, dst, solo_inicio=False):
    """Copia cuentas, terceros, bancos, productos, documentos y asientos de una empresa en otra (ids nuevos).
    solo_inicio: copia la configuración y los saldos/inventario iniciales, pero no los movimientos."""
    con = db()
    con.execute("INSERT INTO cuentas(empresa_id,codigo,nombre,naturaleza) SELECT ?,codigo,nombre,naturaleza FROM cuentas WHERE empresa_id=?", (dst, src))
    M = {}

    def copiar(tabla, remap, extra=None, filtro=None):
        m = {}
        for r in rows(con.execute(f"SELECT * FROM {tabla} WHERE empresa_id=? ORDER BY id", (src,))):
            if filtro and not filtro(r):
                continue
            viejo = r.pop("id")
            r["empresa_id"] = dst
            for col, mapa in remap.items():
                if r.get(col) is not None:
                    r[col] = M[mapa].get(r[col], r[col])
            if extra:
                extra(r, viejo)
            cols = list(r)
            m[viejo] = con.execute(f"INSERT INTO {tabla}({','.join(cols)}) VALUES({','.join('?' * len(cols))})", [r[c] for c in cols]).lastrowid
        M[tabla] = m

    copiar("terceros", {})
    copiar("bancos", {}, lambda r, viejo: r.__setitem__("origen_id", r.get("origen_id") or viejo))
    copiar("productos", {})
    if solo_inicio:
        copiar("documentos", {"tercero_id": "terceros", "banco_id": "bancos"},
               filtro=lambda r: r.get("estado") == "activo" and r.get("referencia") in DOCS_DE_INICIO)
        copiar("asientos", {"documento_id": "documentos", "banco_id": "bancos", "tercero_id": "terceros"},
               filtro=lambda r: r["documento_id"] in M["documentos"])
        hubo_mov = con.execute("SELECT 1 FROM documentos WHERE empresa_id=? AND COALESCE(referencia,'') NOT IN (?,?) LIMIT 1",
                               (src, *DOCS_DE_INICIO)).fetchone()
        if hubo_mov:  # las existencias quedan como al principio (lo que dice el inventario inicial)
            ini = {}
            for d in con.execute("SELECT observaciones FROM documentos WHERE empresa_id=? AND referencia='INV. INICIAL' AND estado='activo'", (src,)):
                mt = re.match(r"Inventario inicial: ([\d.]+) un\. de (.+) a ([\d,]+)$", d["observaciones"] or "")
                if mt:
                    ini[mt.group(2)] = (float(mt.group(1)), float(mt.group(3).replace(",", "")))
            for pr in con.execute("SELECT id, nombre FROM productos WHERE empresa_id=?", (dst,)).fetchall():
                st, co = ini.get(pr["nombre"], (0, None))
                con.execute("UPDATE productos SET stock=?, costo=COALESCE(?, costo) WHERE id=?", (st, co, pr["id"]))
    else:
        copiar("documentos", {"tercero_id": "terceros", "banco_id": "bancos"})
        copiar("asientos", {"documento_id": "documentos", "banco_id": "bancos", "tercero_id": "terceros"})
    # kárdex y activos fijos (programa único): en «solo inicio» solo lo de los documentos de inicio
    solo = (lambda r: r.get("documento_id") is None or r["documento_id"] in M["documentos"]) if solo_inicio else None
    copiar("kardex", {"producto_id": "productos", "documento_id": "documentos"}, filtro=solo)
    copiar("activos", {"documento_id": "documentos"}, filtro=solo)
    copiar("depreciaciones", {"activo_id": "activos", "documento_id": "documentos"}, filtro=solo)
    copiar("novedades", {"activo_id": "activos", "documento_id": "documentos"}, filtro=solo)
    if solo_inicio:  # existencias y valor = último renglón copiado del kárdex
        for pr in con.execute("SELECT id FROM productos WHERE empresa_id=?", (dst,)).fetchall():
            k = con.execute("SELECT saldo_cant, saldo_total, capas FROM kardex WHERE producto_id=? AND anulado=0 ORDER BY id DESC LIMIT 1", (pr["id"],)).fetchone()
            if k:
                con.execute("UPDATE productos SET stock=?, valor=?, capas=?, costo=CASE WHEN ?<>0 THEN ?/? ELSE costo END WHERE id=?",
                            (k["saldo_cant"], k["saldo_total"], k["capas"] or "[]", k["saldo_cant"], k["saldo_total"], k["saldo_cant"], pr["id"]))
            elif con.execute("SELECT 1 FROM kardex WHERE empresa_id=? LIMIT 1", (src,)).fetchone():
                con.execute("UPDATE productos SET stock=0, valor=0, capas='[]' WHERE id=?", (pr["id"],))

    def rj(x):
        if isinstance(x, list):
            return [rj(i) for i in x]
        if isinstance(x, dict):
            o = {k: rj(v) for k, v in x.items()}
            if isinstance(o.get("producto_id"), int):
                o["producto_id"] = M["productos"].get(o["producto_id"], o["producto_id"])
            if isinstance(o.get("activo_id"), int):
                o["activo_id"] = M["activos"].get(o["activo_id"], o["activo_id"])
            return o
        return x
    for nuevo in M["documentos"].values():
        d = con.execute("SELECT aplica_a, detalle FROM documentos WHERE id=?", (nuevo,)).fetchone()
        try:
            det = json.dumps(rj(json.loads(d["detalle"] or "[]")), ensure_ascii=False)
        except Exception:
            det = d["detalle"]
        con.execute("UPDATE documentos SET aplica_a=?, detalle=? WHERE id=?", (M["documentos"].get(d["aplica_a"], d["aplica_a"]), det, nuevo))


def libro_de(grupo, uid, crear=True, xid=None):
    """Libro del usuario dentro del Grupo Colaborativo; la primera vez se crea copiando la plantilla.
    Con xid es el libro de PRÁCTICA de ese ejercicio: otra empresa aparte que no toca el taller general."""
    con = db()
    r = con.execute("SELECT id FROM empresas WHERE grupo_id=? AND dueno_id=? AND COALESCE(ejercicio_id,0)=?", (grupo, uid, xid or 0)).fetchone()
    if r:
        return r["id"]
    if not crear:
        return None
    gp = con.execute("SELECT * FROM empresas WHERE id=? AND grupo_id IS NULL", (grupo,)).fetchone()
    if not gp:
        return None
    lid = con.execute("INSERT INTO empresas(nombre,nit,direccion,ciudad,telefono,actividad,responsable_iva,fecha_inicio,activa,creado,grupo_id,dueno_id,tocado,ejercicio_id) "
                      "VALUES(?,?,?,?,?,?,?,?,1,?,?,?,0,?)",
                      (gp["nombre"], gp["nit"], gp["direccion"], gp["ciudad"], gp["telefono"], gp["actividad"], gp["responsable_iva"],
                       gp["fecha_inicio"], ahora(), grupo, uid, xid)).lastrowid
    if xid:
        llenar_practica(lid, xid, uid)
    else:
        clonar_libro(grupo, lid)
    con.commit()
    return lid


DOCS_DE_INICIO = ("SALDO INICIAL", "INV. INICIAL")


def base_practica(xid):
    """Práctica del instructor para ese ejercicio: lo que tenga de configuración (bancos, terceros, productos, saldos iniciales)
    es el punto de partida de los aprendices. None si el instructor todavía no ha preparado nada."""
    r = db().execute("""SELECT e.id,
        (SELECT COUNT(*) FROM terceros t WHERE t.empresa_id=e.id) + (SELECT COUNT(*) FROM bancos b WHERE b.empresa_id=e.id)*5
        + (SELECT COUNT(*) FROM productos p WHERE p.empresa_id=e.id)*5 + (SELECT COUNT(*) FROM documentos d WHERE d.empresa_id=e.id) n
        FROM empresas e JOIN users u ON u.id=e.dueno_id WHERE e.ejercicio_id=? AND u.role='instructor' ORDER BY n DESC, e.id DESC LIMIT 1""", (xid,)).fetchone()
    return r["id"] if r and r["n"] > 1 else None


def llenar_practica(lid, xid, uid):
    """Aprendiz: copia la configuración de la práctica del instructor (sin movimientos). Instructor (o sin base): sistema en blanco."""
    base = base_practica(xid)
    u = db().execute("SELECT role FROM users WHERE id=?", (uid,)).fetchone()
    if base and base != lid and not (u and u["role"] == "instructor"):
        clonar_libro(base, lid, solo_inicio=True)
    else:
        libro_en_blanco(lid)


def resincronizar_practicas(xid, todas=False):
    """Las prácticas de los aprendices que no han empezado (o todas, si el instructor lo pide) se vuelven a llenar con la base."""
    n = 0
    for r in db().execute("""SELECT e.id, e.dueno_id FROM empresas e JOIN users u ON u.id=e.dueno_id
                             WHERE e.ejercicio_id=? AND u.role!='instructor'""" + ("" if todas else " AND COALESCE(e.tocado,0)=0"), (xid,)).fetchall():
        vaciar_libro(r["id"])
        llenar_practica(r["id"], xid, r["dueno_id"])
        db().execute("UPDATE empresas SET tocado=0 WHERE id=?", (r["id"],))
        n += 1
    db().commit()
    return n


def libro_en_blanco(lid):
    """La práctica empieza vacía: el aprendiz crea bancos, terceros, productos, saldos iniciales y registra todo de nuevo."""
    con = db()
    con.executemany("INSERT INTO cuentas(empresa_id,codigo,nombre,naturaleza) VALUES(?,?,?,?)", [(lid, *c) for c in PUC])
    con.execute("INSERT INTO terceros(empresa_id,tipo,doc,nombre) VALUES(?,?,?,?)", (lid, "cliente", "222222222222", "Consumidor final"))


def resincronizar_libros(grupo):
    """Los libros que su dueño todavía no ha tocado se vuelven a copiar de la plantilla (así reciben los cambios del instructor)."""
    n = 0
    for r in db().execute("SELECT id FROM empresas WHERE grupo_id=? AND COALESCE(tocado,0)=0 AND ejercicio_id IS NULL", (grupo,)).fetchall():
        vaciar_libro(r["id"])
        clonar_libro(grupo, r["id"])
        n += 1
    if n:
        db().commit()


def info_libro(e):
    con = db()
    grupo = gid(e)
    if not e.get("grupo_id"):
        out = {"tipo": "plantilla", "nombre": "Plantilla del grupo"}
    else:
        u = con.execute("SELECT nombre, username, role FROM users WHERE id=?", (e["dueno_id"],)).fetchone()
        out = {"tipo": "clave" if u and u["role"] == "instructor" else "aprendiz", "nombre": (u["nombre"] or u["username"]) if u else "?"}
    out["grupo_id"] = grupo
    out["actual"] = e["id"]
    xp = e.get("ejercicio_id")
    if g.u["role"] == "instructor" and xp:
        # dentro de una práctica: la práctica del instructor (punto de partida) y la de cada aprendiz; no se sale de la práctica
        lst = [{"clave": "clave", "nombre": "Mi práctica (punto de partida de los aprendices)", "id": libro_de(grupo, g.u["id"], crear=False, xid=xp)}]
        for u in con.execute("SELECT id, nombre, username FROM users WHERE empresa_id=? AND role='aprendiz' ORDER BY nombre", (grupo,)):
            lst.append({"clave": str(u["id"]), "nombre": f"Práctica de {u['nombre'] or u['username']}", "id": libro_de(grupo, u["id"], crear=False, xid=xp)})
        out["libros"] = lst
    elif g.u["role"] == "instructor":
        lst = [{"clave": "plantilla", "nombre": "Plantilla del grupo (lo que reciben los aprendices)", "id": grupo},
               {"clave": "clave", "nombre": "Mi libro (para hacer el ejercicio)", "id": libro_de(grupo, g.u["id"], crear=False)}]
        for u in con.execute("SELECT id, nombre, username FROM users WHERE empresa_id=? AND role='aprendiz' ORDER BY nombre", (grupo,)):
            lst.append({"clave": str(u["id"]), "nombre": f"Libro de {u['nombre'] or u['username']}", "id": libro_de(grupo, u["id"], crear=False)})
        out["libros"] = lst
    return out


def asegurar_admin(grupo):
    """El primer aprendiz de la empresa (el más antiguo) queda como administrador si el grupo no tiene ninguno."""
    if not grupo:
        return
    con = db()
    if con.execute("SELECT 1 FROM users WHERE empresa_id=? AND role='aprendiz' AND cargo='administrador' AND activo=1", (grupo,)).fetchone():
        return
    r = con.execute("SELECT id FROM users WHERE empresa_id=? AND role='aprendiz' AND activo=1 ORDER BY id LIMIT 1", (grupo,)).fetchone()
    if r:
        con.execute("UPDATE users SET cargo='administrador' WHERE id=?", (r["id"],))
        con.commit()


def banco_ext(bid):
    """Cuenta bancaria de la plantilla a la que pertenece el extracto (el banco lo publica una vez para todo el grupo)."""
    r = db().execute("SELECT origen_id FROM bancos WHERE id=?", (bid,)).fetchone()
    return (r["origen_id"] if r and r["origen_id"] else bid)


def banco_en_libro(lid, pbid):
    r = db().execute("SELECT id FROM bancos WHERE empresa_id=? AND (origen_id=? OR id=?) ORDER BY id LIMIT 1", (lid, pbid, pbid)).fetchone()
    return r["id"] if r else None


def trabajador(e):
    """De quién es el trabajo que se ve: el dueño del libro (o quien esté en la plantilla)."""
    return e.get("dueno_id") or g.u["id"]


@app.after_request
def _marcar_libros(resp):
    try:
        e, u = getattr(g, "emp", None), getattr(g, "u", None)
        if e and u and request.method in ("POST", "PUT", "DELETE") and resp.status_code < 400:
            if e.get("grupo_id") and e.get("dueno_id") == u["id"] and e.get("ejercicio_id") and u["role"] == "instructor" \
                    and not request.path.startswith(("/api/practica", "/api/logout")):
                resincronizar_practicas(e["ejercicio_id"])
            if e.get("grupo_id") and e.get("dueno_id") == u["id"] and not e.get("tocado"):
                db().execute("UPDATE empresas SET tocado=1 WHERE id=?", (e["id"],))
                db().commit()
            elif not e.get("grupo_id") and u["role"] == "instructor" and not request.path.startswith(
                    ("/api/extracto", "/api/conciliacion", "/api/instructor/libro", "/api/instructor/reiniciar", "/api/mi_clave", "/api/logout")):
                resincronizar_libros(e["id"])
    except Exception:
        app.logger.exception("libros")
    return resp


def permisos(u):
    if u["role"] == "instructor":
        return set(CARGOS["administrador"]) | {"instructor"}
    # cada aprendiz lleva sus propios libros: todos registran todo; el cargo solo da «crear usuarios» al administrador
    return set(CARGOS["auxiliar"]) | ({"usuarios"} if u.get("cargo") == "administrador" else set())


def corrigiendo():
    """El instructor entró a la cuenta de un aprendiz para corregir (la sesión recuerda quién es el instructor)."""
    return bool(session.get("corrige_uid"))


def corrector_nombre():
    if not corrigiendo():
        return None
    r = db().execute("SELECT nombre, username FROM users WHERE id=? AND role='instructor'", (session["corrige_uid"],)).fetchone()
    return (r["nombre"] or r["username"]) if r else None


def puede_corregir():
    return g.u["role"] == "instructor" or corrigiendo()


def exige(permiso):
    if permiso not in permisos(g.u):
        abort(403, "Su cargo en la empresa no permite esta acción")


# ---------------------------------------------------------------- páginas
@app.route("/")
def index():
    with open(os.path.join(AQUI, "static", "index.html"), encoding="utf-8") as f:
        html = f.read()
    base = (request.script_root or "") + "/"
    html = html.replace("__BASE__", base).replace("__V__", VERSION).replace("Taller Activos I<", f"Taller {NOMBRE_TALLER}<").replace("%3EA1%3C", "%3EA2%3C" if ES_A2 else "%3EA1%3C").replace("<head>", '<head><script>window.TALLER="' + TALLER + '";</script>', 1)
    return html, 200, {"Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store"}


# ---------------------------------------------------------------- autenticación
@app.get("/api/estado")
def api_estado():
    hay = db().execute("SELECT COUNT(*) FROM users WHERE role='instructor'").fetchone()[0]
    u = usuario()
    out = {"necesita_instructor": hay == 0, "usuario": None, "version": VERSION, "taller": TALLER, "nombre_taller": NOMBRE_TALLER}
    if u:
        if u["role"] == "aprendiz" and u["empresa_id"] and u.get("cargo") != "administrador":
            asegurar_admin(u["empresa_id"])
            u = usuario()
        g.u = u
        out["usuario"] = {k: u[k] for k in ("id", "username", "nombre", "role", "empresa_id", "cargo")}
        out["permisos"] = sorted(permisos(u) | ({"corregir"} if (u["role"] == "instructor" or corrigiendo()) else set()))
        if corrigiendo():
            out["corrige"] = {"instructor": corrector_nombre(), "aprendiz": u["nombre"] or u["username"]}
        out["taller_guiado"] = guiado_activo(u)
        if u["role"] == "instructor":
            f = db().execute("SELECT id, nombre FROM fichas WHERE id=?", (ficha_actual(),)).fetchone()
            out["ficha"] = dict(f) if f else None
            out["fichas"] = [dict(x) for x in db().execute("SELECT id, nombre FROM fichas ORDER BY id").fetchall()]
        eid = eid_sesion(u)
        if eid:
            e = db().execute("SELECT * FROM empresas WHERE id=?", (eid,)).fetchone()
            if e:
                e = dict(e)
                gp = db().execute("SELECT codigo FROM empresas WHERE id=?", (gid(e),)).fetchone()
                if gp and not gp["codigo"]:
                    asegurar_codigos()
                    gp = db().execute("SELECT codigo FROM empresas WHERE id=?", (gid(e),)).fetchone()
                e["codigo"] = gp["codigo"] if gp else None
                out["libro"] = info_libro(e)
                if e.get("ejercicio_id"):
                    x = db().execute("SELECT id, titulo, hasta FROM ejercicios WHERE id=?", (e["ejercicio_id"],)).fetchone()
                    out["practica"] = dict(x) if x else {"id": e["ejercicio_id"], "titulo": "Práctica"}
                    out["practica"]["con_base"] = bool(base_practica(e["ejercicio_id"]))
                    out["practica"]["es_base"] = u["role"] == "instructor" and e.get("dueno_id") == u["id"]
                    if u["role"] == "instructor" and e.get("dueno_id") != u["id"]:
                        out["practica"]["viendo"] = out["libro"]["nombre"]
            out["empresa"] = e if e else None
            if e:
                e["impresion"] = impresion_de(e)
                e["logo"] = logo_v(e)
                e["docdatos"] = docdatos_de(e)
                out["pendientes"] = pendientes_de(e["id"])
        out["asientos_aprendiz"] = asientos_por_aprendiz()
        out["marca_agua"] = marca_agua()
    return jsonify(out)


@app.post("/api/instalar")
def api_instalar():
    d = request.get_json(force=True)
    con = db()
    if con.execute("SELECT COUNT(*) FROM users WHERE role='instructor'").fetchone()[0]:
        return err("Ya hay un instructor")
    us, pw = (d.get("username") or "").strip().lower(), d.get("password") or ""
    if len(us) < 3 or len(pw) < 6:
        return err("Usuario de 3 letras o más y clave de 6 o más")
    cur = con.execute("INSERT INTO users(username,nombre,pw,role,creado) VALUES(?,?,?,?,?)",
                      (us, d.get("nombre") or us, generate_password_hash(pw), "instructor", ahora()))
    con.commit()
    session.clear()
    session.permanent = True
    session["uid"] = cur.lastrowid
    return jsonify({"ok": True})


COSTOS_DB = os.path.join(os.path.dirname(AQUI), "taller_costos", "data", "taller.db")


def clave_costos_ok(username, pw):
    """El instructor también puede entrar con la clave que usa en el taller de costos (solo lectura)."""
    if not pw or not os.path.exists(COSTOS_DB):
        return False
    try:
        con = sqlite3.connect(f"file:{COSTOS_DB}?mode=ro", uri=True)
        r = con.execute("SELECT password FROM users WHERE username=? AND role='instructor'", (username,)).fetchone()
        con.close()
        return bool(r and check_password_hash(r[0], pw))
    except Exception:
        return False


_aplicar_recuperacion()


# ---------------------------------------------------------------- taller guiado de conciliación (módulo del instructor)
def _usuario_guiado():
    uid = session.get("uid")
    if not uid:
        return None
    r = db().execute("SELECT id, username, nombre, role, empresa_id AS company_id FROM users WHERE id=? AND activo=1", (uid,)).fetchone()
    return dict(r) if r else None


try:
    from conciliacion_guiada.conciliacion_flask import init_conciliacion
    init_conciliacion(app, DB, usuario_actual=_usuario_guiado, url_prefix="/conciliacion", url_inicio="../")
except ImportError:
    pass


def guiado_activo(u):
    ext = app.extensions.get("conciliacion")
    try:
        return bool(ext and ext["activo_para"](u))
    except Exception:
        return False


@app.post("/api/login")
def api_login():
    d = request.get_json(force=True)
    us = (d.get("username") or "").strip().lower()
    r = db().execute("SELECT * FROM users WHERE username=?", (us,)).fetchone()
    pw = d.get("password") or ""
    if not r and pw:
        hc = hash_costos_aprendiz(us, pw)
        if hc:  # aprendiz del Taller de Costos: entra con su misma clave y luego escribe el código de su empresa
            cur = db().execute("INSERT INTO users(username,nombre,pw,role,empresa_id,cargo,creado) VALUES(?,?,?,?,?,?,?)",
                               (us, nombre_costos(us), hc, "aprendiz", None, "auxiliar", ahora()))
            db().commit()
            r = db().execute("SELECT * FROM users WHERE id=?", (cur.lastrowid,)).fetchone()
    if not r or not (check_password_hash(r["pw"], pw) or (r["role"] == "instructor" and clave_costos_ok(us, pw))):
        return err("Usuario o clave incorrectos", 401)
    if not r["activo"]:
        return err("Este usuario está desactivado. Hable con el instructor.", 403)
    if r["role"] != "instructor" and r["empresa_id"]:
        e = db().execute("SELECT activa FROM empresas WHERE id=?", (r["empresa_id"],)).fetchone()
        if e and not e["activa"]:
            return err("La empresa de este usuario está cerrada. Hable con el instructor.", 403)
    session.clear()
    session.permanent = True
    session["uid"] = r["id"]
    db().execute("UPDATE users SET ultimo=? WHERE id=?", (ahora(), r["id"]))
    db().commit()
    return jsonify({"ok": True})


@app.post("/api/logout")
def api_logout():
    session.clear()
    return jsonify({"ok": True})


@app.post("/api/mi_clave")
@login_requerido
def api_mi_clave():
    d = request.get_json(force=True)
    r = db().execute("SELECT pw FROM users WHERE id=?", (g.u["id"],)).fetchone()
    if not check_password_hash(r["pw"], d.get("actual") or ""):
        return err("La clave actual no es correcta")
    if len(d.get("nueva") or "") < 6:
        return err("La clave nueva debe tener 6 caracteres o más")
    db().execute("UPDATE users SET pw=? WHERE id=?", (generate_password_hash(d["nueva"]), g.u["id"]))
    db().commit()
    return jsonify({"ok": True})


# ---------------------------------------------------------------- instructor: empresas
def saldos_empresa(eid):
    con = db()
    s = {}
    for r in con.execute("SELECT cuenta, SUM(a.debito)-SUM(a.credito) s FROM asientos a JOIN documentos d ON d.id=a.documento_id "
                         "WHERE a.empresa_id=? AND d.estado='activo' GROUP BY cuenta", (eid,)):
        s[r["cuenta"]] = r["s"] or 0
    return s


@app.get("/api/instructor/empresas")
@instructor_requerido
def api_empresas():
    con = db()
    asegurar_codigos()
    out = []
    for e in rows(con.execute("SELECT * FROM empresas WHERE grupo_id IS NULL AND ficha_id=? ORDER BY id", (ficha_actual(),))):
        eid = e["id"]
        e["usuarios"] = con.execute("SELECT COUNT(*) FROM users WHERE empresa_id=?", (eid,)).fetchone()[0]
        e["documentos"] = con.execute("SELECT COUNT(*) FROM documentos d JOIN empresas l ON l.id=d.empresa_id WHERE l.grupo_id=? AND l.ejercicio_id IS NULL AND d.usuario_id=l.dueno_id "
                                      "AND d.estado='activo'", (eid,)).fetchone()[0]
        e["bancos"] = []
        for b in rows(con.execute("SELECT * FROM bancos WHERE empresa_id=?", (eid,))):
            b["saldo"] = saldo_banco(b["id"])
            e["bancos"].append(b)
        e["conciliaciones"] = []
        for x in rows(con.execute("SELECT x.banco_id, x.periodo, b.nombre banco FROM extractos x JOIN bancos b ON b.id=x.banco_id "
                                  "WHERE x.empresa_id=? AND x.publicado=1 ORDER BY x.periodo", (eid,))):
            try:
                eq = avance_grupo(eid, x["banco_id"], x["periodo"])
                x["estado"] = "cerrada" if eq["completa"] else "abierta"
                x["diferencia"] = f"{eq['completos']} de {eq['total']} terminaron"
            except Exception:
                x["estado"], x["diferencia"] = "abierta", "?"
            e["conciliaciones"].append(x)
        out.append(e)
    return jsonify(out)


@app.post("/api/instructor/empresas")
@instructor_requerido
def api_crear_empresa():
    d = request.get_json(force=True)
    nombre = (d.get("nombre") or "").strip()
    if not nombre:
        return err("Escriba el nombre de la empresa")
    fi = fecha_ok(d.get("fecha_inicio") or hoy())
    con = db()
    cur = con.execute("INSERT INTO empresas(nombre,nit,direccion,ciudad,telefono,actividad,responsable_iva,fecha_inicio,creado) VALUES(?,?,?,?,?,?,?,?,?)",
                      (nombre, d.get("nit"), d.get("direccion"), d.get("ciudad"), d.get("telefono"), d.get("actividad"),
                       1 if d.get("responsable_iva", True) else 0, fi, ahora()))
    eid = cur.lastrowid
    con.execute("UPDATE empresas SET codigo=? WHERE id=?", (nuevo_codigo(), eid))
    con.executemany("INSERT INTO cuentas(empresa_id,codigo,nombre,naturaleza) VALUES(?,?,?,?)", [(eid, *c) for c in PUC])
    con.execute("UPDATE empresas SET metodo_inv=? WHERE id=?", ("peps" if d.get("metodo_inv") == "peps" else "promedio", eid))
    con.execute("INSERT INTO terceros(empresa_id,tipo,doc,nombre) VALUES(?,?,?,?)", (eid, "cliente", "222222222222", "Consumidor final"))
    # saldos iniciales
    caja = pesos(d.get("saldo_caja"))
    lineas = []
    if caja:
        lineas.append(dict(cuenta="110505", concepto="Saldo inicial de caja", debito=caja))
    bnombre = (d.get("banco_nombre") or "").strip()
    if bnombre:
        bsaldo = pesos(d.get("banco_saldo"))
        bc = con.execute("INSERT INTO bancos(empresa_id,nombre,numero,tipo,cuenta,saldo_inicial,fecha_inicial) VALUES(?,?,?,?,?,?,?)",
                         (eid, bnombre, d.get("banco_numero"), d.get("banco_tipo") or "Cuenta corriente", "111005", bsaldo, fi))
        if bsaldo:
            lineas.append(dict(cuenta="111005", banco_id=bc.lastrowid, concepto=f"Saldo inicial {bnombre}", debito=bsaldo))
    tot = sum(l["debito"] for l in lineas)
    if tot:
        lineas.append(dict(cuenta="310505", concepto="Aporte de los socios", credito=tot))
        crear_documento(eid, "CC", fi, lineas, observaciones="Saldos iniciales", referencia="SALDO INICIAL", uid=g.u["id"], cabecera={"total": tot})
    con.execute("UPDATE empresas SET ficha_id=? WHERE id=?", (ficha_actual(), eid))
    if d.get("cargar_caso"):
        cargar_caso(eid, g.u["id"], fi)
    con.commit()
    session["empresa_id"] = eid
    return jsonify({"ok": True, "id": eid})


@app.put("/api/instructor/empresas/<int:eid>")
@instructor_requerido
def api_editar_empresa(eid):
    d = request.get_json(force=True)
    campos = ["nombre", "nit", "direccion", "ciudad", "telefono", "actividad", "responsable_iva", "activa", "metodo_inv"]
    if d.get("metodo_inv") not in (None, "promedio", "peps"):
        return err("Método de inventario inválido")
    if "metodo_inv" in d and db().execute("SELECT COUNT(*) FROM kardex WHERE empresa_id=? AND tipo NOT IN ('SI')", (eid,)).fetchone()[0]:
        e0 = db().execute("SELECT metodo_inv FROM empresas WHERE id=?", (eid,)).fetchone()
        if e0 and e0["metodo_inv"] != d["metodo_inv"]:
            return err("La empresa ya tiene movimientos de inventario: el método no se puede cambiar (uniformidad, NIIF 10.7)")
    sets = [(k, d[k]) for k in campos if k in d]
    if sets:
        db().execute("UPDATE empresas SET " + ",".join(f"{k}=?" for k, _ in sets) + " WHERE id=?", [v for _, v in sets] + [eid])
        # los libros de los integrantes llevan los mismos datos de la empresa (el método solo si no tienen movimientos)
        for lid, in db().execute("SELECT id FROM empresas WHERE grupo_id=?", (eid,)).fetchall():
            ls = [(k, v) for k, v in sets if k != "metodo_inv" or not db().execute(
                "SELECT 1 FROM kardex WHERE empresa_id=? AND tipo NOT IN ('SI') LIMIT 1", (lid,)).fetchone()]
            if ls:
                db().execute("UPDATE empresas SET " + ",".join(f"{k}=?" for k, _ in ls) + " WHERE id=?", [v for _, v in ls] + [lid])
        db().commit()
    return jsonify({"ok": True})


@app.delete("/api/instructor/empresas/<int:eid>")
@instructor_requerido
def api_borrar_empresa(eid):
    d = request.get_json(silent=True) or {}
    con = db()
    e = con.execute("SELECT nombre FROM empresas WHERE id=?", (eid,)).fetchone()
    if not e:
        abort(404)
    if (d.get("confirmar") or "").strip().lower() != e["nombre"].strip().lower():
        return err("Para borrar escriba el nombre exacto de la empresa")
    for lid, in con.execute("SELECT id FROM empresas WHERE grupo_id=?", (eid,)).fetchall():
        vaciar_libro(lid)
        con.execute("DELETE FROM empresas WHERE id=?", (lid,))
    vaciar_libro(eid)
    con.execute("UPDATE users SET empresa_id=NULL WHERE empresa_id=? AND role='aprendiz'", (eid,))
    con.execute("DELETE FROM empresas WHERE id=?", (eid,))
    con.commit()
    session.pop("empresa_id", None)
    return jsonify({"ok": True})


@app.post("/api/instructor/entrar/<int:eid>")
@instructor_requerido
def api_entrar(eid):
    session.pop("practica", None)
    if not db().execute("SELECT 1 FROM empresas WHERE id=? AND grupo_id IS NULL", (eid,)).fetchone():
        abort(404)
    session["empresa_id"] = eid
    return jsonify({"ok": True})


@app.post("/api/instructor/salir")
@instructor_requerido
def api_salir_empresa():
    session.pop("empresa_id", None)
    session.pop("practica", None)
    session.pop("practica_ver", None)
    return jsonify({"ok": True})


@app.post("/api/instructor/ejemplo")
@instructor_requerido
def api_ejemplo():
    fid = ficha_actual()
    eid = crear_empresa_ejemplo(g.u["id"])
    db().execute("UPDATE empresas SET ficha_id=? WHERE id=?", (fid, eid))
    db().commit()
    session["empresa_id"] = eid
    return jsonify({"ok": True, "id": eid})


@app.get("/api/instructor/respaldo")
@instructor_requerido
def api_respaldo():
    nombre = f"activos_respaldo_{datetime.now().strftime('%Y%m%d_%H%M')}.db"
    dst = os.path.join(DATA, "respaldo_tmp.db")
    src = sqlite3.connect(DB)
    out = sqlite3.connect(dst)
    src.backup(out)
    out.close()
    src.close()
    return send_from_directory(DATA, "respaldo_tmp.db", as_attachment=True, download_name=nombre)


# ---------------------------------------------------------------- usuarios de la empresa
def puede_usuarios(eid):
    if g.u["role"] == "instructor":
        return True
    return g.u["empresa_id"] == eid and "usuarios" in permisos(g.u)


@app.get("/api/usuarios")
@login_requerido
def api_usuarios():
    e = empresa_actual()
    us = rows(db().execute("SELECT id,username,nombre,cargo,activo,ultimo,creado FROM users WHERE empresa_id=? ORDER BY nombre", (gid(e),)))
    for u in us:
        lid = libro_de(gid(e), u["id"], crear=False)
        u["libro_id"] = lid
        u["documentos"] = db().execute("SELECT COUNT(*) FROM documentos WHERE empresa_id=? AND usuario_id=? AND estado='activo'", (lid, u["id"])).fetchone()[0] if lid else 0
    return jsonify(us)


@app.post("/api/usuarios")
@login_requerido
def api_crear_usuario():
    e = empresa_actual()
    if not puede_usuarios(gid(e)):
        abort(403, "Solo el instructor o el administrador de la empresa")
    d = request.get_json(force=True)
    us = re.sub(r"\s+", "", (d.get("username") or "").strip().lower())
    pw = d.get("password") or ""
    if len(us) < 3:
        return err("El usuario debe tener 3 caracteres o más, sin espacios")
    if len(pw) < 4:
        return err("La clave debe tener 4 caracteres o más")
    cargo = d.get("cargo") if d.get("cargo") in CARGOS else "auxiliar"
    try:
        db().execute("INSERT INTO users(username,nombre,pw,role,empresa_id,cargo,creado) VALUES(?,?,?,?,?,?,?)",
                     (us, (d.get("nombre") or us).strip(), generate_password_hash(pw), "aprendiz", gid(e), cargo, ahora()))
        db().commit()
    except sqlite3.IntegrityError:
        return err(f"El usuario «{us}» ya existe. Escoja otro.")
    return jsonify({"ok": True})


@app.put("/api/usuarios/<int:uid>")
@login_requerido
def api_editar_usuario(uid):
    e = empresa_actual()
    if not puede_usuarios(gid(e)):
        abort(403)
    r = db().execute("SELECT * FROM users WHERE id=? AND empresa_id=?", (uid, gid(e))).fetchone()
    if not r:
        abort(404)
    d = request.get_json(force=True)
    if "nombre" in d:
        db().execute("UPDATE users SET nombre=? WHERE id=?", (d["nombre"], uid))
    if d.get("cargo") in CARGOS:
        db().execute("UPDATE users SET cargo=? WHERE id=?", (d["cargo"], uid))
    if "activo" in d:
        db().execute("UPDATE users SET activo=? WHERE id=?", (1 if d["activo"] else 0, uid))
    if d.get("password"):
        if len(d["password"]) < 4:
            return err("La clave debe tener 4 caracteres o más")
        db().execute("UPDATE users SET pw=? WHERE id=?", (generate_password_hash(d["password"]), uid))
    db().commit()
    return jsonify({"ok": True})


@app.delete("/api/usuarios/<int:uid>")
@login_requerido
def api_borrar_usuario(uid):
    e = empresa_actual()
    if not puede_usuarios(gid(e)):
        abort(403)
    if uid == g.u["id"]:
        return err("No puede borrarse a sí mismo")
    if not db().execute("SELECT 1 FROM users WHERE id=? AND empresa_id=?", (uid, gid(e))).fetchone():
        abort(404)
    for lb in db().execute("SELECT id FROM empresas WHERE dueno_id=? AND grupo_id IS NOT NULL", (uid,)).fetchall():
        vaciar_libro(lb["id"])
        db().execute("DELETE FROM empresas WHERE id=?", (lb["id"],))
    if session.get("empresa_id") and not db().execute("SELECT 1 FROM empresas WHERE id=?", (session["empresa_id"],)).fetchone():
        session["empresa_id"] = gid(e)
    db().execute("DELETE FROM users WHERE id=? AND empresa_id=?", (uid, gid(e)))
    db().commit()
    return jsonify({"ok": True})


# ---------------------------------------------------------------- maestros
@app.get("/api/maestros")
@login_requerido
def api_maestros():
    e = empresa_actual()
    con = db()
    bancos = rows(con.execute("SELECT * FROM bancos WHERE empresa_id=? ORDER BY id", (e["id"],)))
    for b in bancos:
        b["saldo"] = saldo_banco(b["id"])
    return jsonify({
        "empresa": e,
        "cuentas": rows(con.execute("SELECT codigo,nombre,naturaleza FROM cuentas WHERE empresa_id=? ORDER BY codigo", (e["id"],))),
        "bancos": bancos,
        "terceros": rows(con.execute("SELECT * FROM terceros WHERE empresa_id=? ORDER BY nombre", (e["id"],))),
        "productos": sin_imagen(rows(con.execute("SELECT * FROM productos WHERE empresa_id=? ORDER BY nombre", (e["id"],)))),
        "cargos": list(CARGOS),
        "nombres_doc": NOMBRE_DOC,
    })


@app.post("/api/terceros")
@app.put("/api/terceros/<int:tid>")
@login_requerido
def api_tercero(tid=None):
    e = empresa_actual()
    exige("maestros") if g.u["role"] != "instructor" and not ({"ventas", "compras", "pos"} & permisos(g.u)) else None
    d = request.get_json(force=True)
    nombre = (d.get("nombre") or "").strip()
    if not nombre:
        return err("Escriba el nombre")
    vals = (d.get("tipo") or "cliente", (d.get("doc") or "").strip(), nombre, d.get("telefono"), d.get("correo"), d.get("direccion"))
    if tid:
        db().execute("UPDATE terceros SET tipo=?,doc=?,nombre=?,telefono=?,correo=?,direccion=? WHERE id=? AND empresa_id=?", vals + (tid, e["id"]))
    else:
        tid = db().execute("INSERT INTO terceros(tipo,doc,nombre,telefono,correo,direccion,empresa_id) VALUES(?,?,?,?,?,?,?)", vals + (e["id"],)).lastrowid
    db().commit()
    return jsonify({"ok": True, "id": tid})


@app.post("/api/productos")
@app.put("/api/productos/<int:pid>")
@login_requerido
def api_producto(pid=None):
    e = empresa_actual()
    exige("maestros")
    d = request.get_json(force=True)
    nombre = (d.get("nombre") or "").strip()
    if not nombre:
        return err("Escriba el nombre del producto")
    vals = ((d.get("codigo") or "").strip(), nombre, pesos(d.get("precio")), num(d.get("iva"), 19), (d.get("unidad") or "unidad").strip())
    con = db()
    if pid:
        con.execute("UPDATE productos SET codigo=?,nombre=?,precio=?,iva=?,unidad=? WHERE id=? AND empresa_id=?", vals + (pid, e["id"]))
    else:
        stock, costo = num(d.get("stock")), num(d.get("costo"))
        pid = con.execute("INSERT INTO productos(codigo,nombre,precio,iva,unidad,empresa_id) VALUES(?,?,?,?,?,?)",
                          vals + (e["id"],)).lastrowid
        if stock > 0 and costo > 0:
            v = pesos(stock * costo)
            fecha = fecha_ok(d.get("fecha") or e["fecha_inicio"] or hoy())
            did, _ = crear_documento(e["id"], "CC", fecha, [
                dict(cuenta="143505", concepto=f"Inventario inicial {nombre}", debito=v),
                dict(cuenta="310505", concepto=f"Aporte en mercancías {nombre}", credito=v)],
                observaciones=f"Inventario inicial: {num(stock):g} un. de {nombre} a {costo:,.0f}", referencia="INV. INICIAL",
                uid=g.u["id"], cabecera={"total": v})
            kx_entrada(e["id"], pid, did, fecha, "SI", "Saldo inicial", stock, v)
    con.commit()
    return jsonify({"ok": True, "id": pid})


@app.post("/api/bancos")
@app.put("/api/bancos/<int:bid>")
@login_requerido
def api_banco(bid=None):
    e = empresa_actual()
    exige("contab")
    d = request.get_json(force=True)
    nombre = (d.get("nombre") or "").strip()
    if not nombre:
        return err("Escriba el nombre del banco")
    cuenta = (d.get("cuenta") or "111005").strip()
    con = db()
    if bid:
        con.execute("UPDATE bancos SET nombre=?,numero=?,tipo=? WHERE id=? AND empresa_id=?",
                    (nombre, d.get("numero"), d.get("tipo"), bid, e["id"]))
        if not e.get("grupo_id"):
            con.execute("UPDATE bancos SET nombre=?,numero=?,tipo=? WHERE origen_id=?", (nombre, d.get("numero"), d.get("tipo"), bid))
    else:
        saldo = pesos(d.get("saldo_inicial"))
        fi = fecha_ok(d.get("fecha_inicial") or hoy())
        bid = con.execute("INSERT INTO bancos(empresa_id,nombre,numero,tipo,cuenta,saldo_inicial,fecha_inicial) VALUES(?,?,?,?,?,?,?)",
                          (e["id"], nombre, d.get("numero"), d.get("tipo") or "Cuenta corriente", cuenta, saldo, fi)).lastrowid
        if saldo:
            crear_documento(e["id"], "CC", fi, [
                dict(cuenta=cuenta, banco_id=bid, concepto=f"Saldo inicial {nombre}", debito=saldo),
                dict(cuenta="310505", concepto="Aporte de los socios", credito=saldo)],
                observaciones=f"Saldo inicial {nombre}", referencia="SALDO INICIAL", uid=g.u["id"], cabecera={"total": saldo})
        if not e.get("grupo_id"):
            # la plantilla gana una cuenta: también la reciben los libros que ya se están trabajando
            for lb in con.execute("SELECT id FROM empresas WHERE grupo_id=? AND tocado=1 AND ejercicio_id IS NULL", (e["id"],)).fetchall():
                nb = con.execute("INSERT INTO bancos(empresa_id,nombre,numero,tipo,cuenta,saldo_inicial,fecha_inicial,origen_id) VALUES(?,?,?,?,?,?,?,?)",
                                 (lb["id"], nombre, d.get("numero"), d.get("tipo") or "Cuenta corriente", cuenta, saldo, fi, bid)).lastrowid
                if saldo:
                    crear_documento(lb["id"], "CC", fi, [
                        dict(cuenta=cuenta, banco_id=nb, concepto=f"Saldo inicial {nombre}", debito=saldo),
                        dict(cuenta="310505", concepto="Aporte de los socios", credito=saldo)],
                        observaciones=f"Saldo inicial {nombre}", referencia="SALDO INICIAL", uid=g.u["id"], cabecera={"total": saldo})
    con.commit()
    return jsonify({"ok": True, "id": bid})


def quitar_de_saldos_iniciales(eid, bid):
    """Saca el saldo inicial de un banco de los comprobantes de apertura y ajusta el aporte de los socios."""
    con = db()
    for d in con.execute("SELECT DISTINCT d.id FROM documentos d JOIN asientos a ON a.documento_id=d.id WHERE d.empresa_id=? AND a.banco_id=? "
                         "AND d.referencia='SALDO INICIAL'", (eid, bid)).fetchall():
        did = d["id"]
        neto = con.execute("SELECT COALESCE(SUM(debito)-SUM(credito),0) FROM asientos WHERE documento_id=? AND banco_id=?", (did, bid)).fetchone()[0] or 0
        con.execute("DELETE FROM asientos WHERE documento_id=? AND banco_id=?", (did, bid))
        cap = con.execute("SELECT * FROM asientos WHERE documento_id=? AND cuenta='310505' ORDER BY id LIMIT 1", (did,)).fetchone()
        if cap and neto:
            v = (cap["credito"] or 0) - (cap["debito"] or 0) - neto
            con.execute("UPDATE asientos SET credito=?, debito=? WHERE id=?", (max(v, 0), max(-v, 0), cap["id"]))
        con.execute("DELETE FROM asientos WHERE documento_id=? AND debito=0 AND credito=0", (did,))
        tot = con.execute("SELECT COALESCE(SUM(debito),0) FROM asientos WHERE documento_id=?", (did,)).fetchone()[0] or 0
        if not tot:
            con.execute("DELETE FROM asientos WHERE documento_id=?", (did,))
            con.execute("DELETE FROM documentos WHERE id=?", (did,))
        else:
            con.execute("UPDATE documentos SET total=? WHERE id=?", (tot, did))


@app.delete("/api/bancos/<int:bid>")
@login_requerido
def api_borrar_banco(bid):
    e = empresa_actual()
    exige("contab")
    b = banco_de(e["id"], bid)
    con = db()
    n = con.execute("SELECT COUNT(DISTINCT d.id) FROM asientos a JOIN documentos d ON d.id=a.documento_id WHERE a.banco_id=? AND d.estado='activo' "
                    "AND COALESCE(d.referencia,'')!='SALDO INICIAL'", (bid,)).fetchone()[0]
    if n:
        return err(f"La cuenta {b['nombre']} {b['numero'] or ''} ya tiene {n} documento(s) registrados. Anúlelos primero si de verdad quiere borrarla.")
    quitar_de_saldos_iniciales(e["id"], bid)
    con.execute("DELETE FROM extractos WHERE banco_id=?", (bid,))
    con.execute("DELETE FROM conciliaciones WHERE banco_id=?", (bid,))
    con.execute("DELETE FROM bancos WHERE id=?", (bid,))
    con.commit()
    return jsonify({"ok": True})


# ---------------------------------------------------------------- saldos iniciales de las cuentas
@app.get("/api/saldos_iniciales")
@login_requerido
def api_saldos_iniciales():
    e = empresa_actual()
    con = db()
    lineas = {}
    fecha = None
    for a in con.execute("SELECT a.*, d.fecha dfecha FROM asientos a JOIN documentos d ON d.id=a.documento_id WHERE d.empresa_id=? AND d.estado='activo' "
                         "AND d.referencia='SALDO INICIAL' ORDER BY d.fecha", (e["id"],)):
        fecha = fecha or a["dfecha"]
        if a["cuenta"] == "310505" and not a["banco_id"]:
            continue
        k = f"banco:{a['banco_id']}" if a["banco_id"] else a["cuenta"]
        x = lineas.setdefault(k, {"clave": k, "debito": 0, "credito": 0})
        x["debito"] += a["debito"] or 0
        x["credito"] += a["credito"] or 0
    for x in lineas.values():
        neto = x["debito"] - x["credito"]
        x["debito"], x["credito"] = max(neto, 0), max(-neto, 0)
    inv = con.execute("SELECT COALESCE(SUM(a.debito)-SUM(a.credito),0) FROM asientos a JOIN documentos d ON d.id=a.documento_id WHERE d.empresa_id=? "
                      "AND d.estado='activo' AND d.referencia='INV. INICIAL' AND a.cuenta='143505'", (e["id"],)).fetchone()[0] or 0
    return jsonify({"fecha": fecha or e.get("fecha_inicio") or hoy(), "lineas": [x for x in lineas.values() if x["debito"] or x["credito"]],
                    "inventario_productos": inv})


@app.put("/api/saldos_iniciales")
@login_requerido
def api_guardar_saldos_iniciales():
    """Reemplaza el comprobante de apertura. La diferencia entre débitos y créditos queda en 310505 (aporte de los socios)."""
    e = empresa_actual()
    exige("contab")
    d = request.get_json(force=True)
    fecha = fecha_ok(d.get("fecha") or e.get("fecha_inicio") or hoy())
    con = db()
    bancos = {b["id"]: dict(b) for b in con.execute("SELECT * FROM bancos WHERE empresa_id=?", (e["id"],))}
    ctas = {c["codigo"] for c in con.execute("SELECT codigo FROM cuentas WHERE empresa_id=?", (e["id"],))}
    lineas, saldo_banco_ini = [], {}
    for l in d.get("lineas") or []:
        deb, cred = pesos(l.get("debito")), pesos(l.get("credito"))
        if not deb and not cred:
            continue
        k = str(l.get("clave") or "")
        if k.startswith("banco:"):
            bid = int(k[6:] or 0)
            if bid not in bancos:
                return err("Cuenta bancaria no encontrada")
            b = bancos[bid]
            lineas.append(dict(cuenta=b["cuenta"], banco_id=bid, concepto=f"Saldo inicial {b['nombre']} {b['numero'] or ''}".strip(), debito=deb, credito=cred))
            saldo_banco_ini[bid] = deb - cred
        else:
            if k not in ctas or k == "310505":
                return err(f"La cuenta {k} no está en el plan de cuentas")
            lineas.append(dict(cuenta=k, concepto="Saldo inicial", debito=deb, credito=cred))
    dif = sum(l["debito"] for l in lineas) - sum(l["credito"] for l in lineas)
    if dif:
        lineas.append(dict(cuenta="310505", concepto="Aporte de los socios (saldos iniciales)", debito=max(-dif, 0), credito=max(dif, 0)))
    for r in con.execute("SELECT id FROM documentos WHERE empresa_id=? AND referencia='SALDO INICIAL'", (e["id"],)).fetchall():
        con.execute("DELETE FROM asientos WHERE documento_id=?", (r["id"],))
        con.execute("DELETE FROM documentos WHERE id=?", (r["id"],))
    if lineas:
        crear_documento(e["id"], "CC", fecha, lineas, g.u["id"], {"total": sum(l["debito"] for l in lineas)}, "Saldos iniciales", "SALDO INICIAL")
    for bid in bancos:
        con.execute("UPDATE bancos SET saldo_inicial=?, fecha_inicial=? WHERE id=?", (saldo_banco_ini.get(bid, 0), fecha, bid))
    con.execute("UPDATE empresas SET fecha_inicio=? WHERE id=?", (fecha, e["id"]))
    con.commit()
    return jsonify({"ok": True})


@app.post("/api/cuentas")
@login_requerido
def api_cuenta():
    e = empresa_actual()
    exige("contab")
    d = request.get_json(force=True)
    cod = re.sub(r"\D", "", d.get("codigo") or "")
    if len(cod) < 4 or not (d.get("nombre") or "").strip():
        return err("Código de 4 a 10 dígitos y nombre")
    nat = "D" if cod[0] in "15679" else "C"
    db().execute("INSERT INTO cuentas(empresa_id,codigo,nombre,naturaleza) VALUES(?,?,?,?) ON CONFLICT(empresa_id,codigo) DO UPDATE SET nombre=excluded.nombre",
                 (e["id"], cod, d["nombre"].strip(), nat))
    db().commit()
    return jsonify({"ok": True})


# ---------------------------------------------------------------- borrar registros maestros (si no tienen movimientos)
CUENTAS_DEL_SISTEMA = {"110505", "110510", "111005", "112005", "130505", "135515", "135517", "143505", "220505", "236525", "236540",
                       "310505"} | set(CT.values())


@app.delete("/api/terceros/<int:tid>")
@login_requerido
def api_borrar_tercero(tid):
    e = empresa_actual()
    exige("maestros")
    con = db()
    t = con.execute("SELECT * FROM terceros WHERE id=? AND empresa_id=?", (tid, e["id"])).fetchone()
    if not t:
        abort(404)
    n = con.execute("SELECT COUNT(DISTINCT d.id) FROM documentos d LEFT JOIN asientos a ON a.documento_id=d.id WHERE d.empresa_id=? AND d.estado='activo' "
                    "AND (d.tercero_id=? OR a.tercero_id=?)", (e["id"], tid, tid)).fetchone()[0]
    if n:
        return err(f"{t['nombre']} tiene {n} documento(s) registrados. Anúlelos primero si de verdad quiere borrarlo.")
    con.execute("DELETE FROM terceros WHERE id=?", (tid,))
    con.commit()
    return jsonify({"ok": True})


@app.delete("/api/productos/<int:pid>")
@login_requerido
def api_borrar_producto(pid):
    e = empresa_actual()
    exige("maestros")
    con = db()
    pr = con.execute("SELECT * FROM productos WHERE id=? AND empresa_id=?", (pid, e["id"])).fetchone()
    if not pr:
        abort(404)
    n = sum(1 for d in con.execute("SELECT detalle FROM documentos WHERE empresa_id=? AND estado='activo' AND tipo IN ('FV','POS','FC')", (e["id"],))
            if re.search(rf'"producto_id":\s*{pid}\b', d["detalle"] or ""))
    if n:
        return err(f"{pr['nombre']} aparece en {n} factura(s). Anúlelas primero si de verdad quiere borrarlo.")
    # su inventario inicial (143505 contra 310505) también se quita
    for d in con.execute("SELECT id FROM documentos WHERE empresa_id=? AND referencia='INV. INICIAL' AND observaciones LIKE ?",
                         (e["id"], f"Inventario inicial: % de {pr['nombre']} a %")).fetchall():
        con.execute("DELETE FROM asientos WHERE documento_id=?", (d["id"],))
        con.execute("DELETE FROM documentos WHERE id=?", (d["id"],))
    con.execute("DELETE FROM productos WHERE id=?", (pid,))
    con.commit()
    return jsonify({"ok": True})


@app.delete("/api/cuentas/<codigo>")
@login_requerido
def api_borrar_cuenta(codigo):
    e = empresa_actual()
    exige("contab")
    con = db()
    if codigo in CUENTAS_DEL_SISTEMA:
        return err(f"La cuenta {codigo} la usa el sistema para registrar ventas, compras, bancos o saldos iniciales. Se puede renombrar, pero no borrar.")
    if con.execute("SELECT 1 FROM bancos WHERE empresa_id=? AND cuenta=?", (e["id"], codigo)).fetchone():
        return err(f"La cuenta {codigo} la usa una cuenta bancaria")
    n = con.execute("SELECT COUNT(*) FROM asientos a JOIN documentos d ON d.id=a.documento_id WHERE a.empresa_id=? AND a.cuenta=? AND d.estado='activo'",
                    (e["id"], codigo)).fetchone()[0]
    if n:
        return err(f"La cuenta {codigo} tiene {n} movimiento(s). No se puede borrar.")
    con.execute("DELETE FROM cuentas WHERE empresa_id=? AND codigo=?", (e["id"], codigo))
    con.commit()
    return jsonify({"ok": True})


# ---------------------------------------------------------------- documentos y asientos
def siguiente_numero(eid, tipo):
    n = max([int(m.group(1)) for (x,) in db().execute("SELECT numero FROM documentos WHERE empresa_id=? AND tipo=?", (eid, tipo))
             for m in [re.search(r"(\d+)$", x or "")] if m] or [0]) + 1
    return f"{PREFIJO[tipo]}-{n:04d}"


def crear_documento(eid, tipo, fecha, lineas, uid, cabecera=None, observaciones=None, referencia=None, vacio=False):
    lineas = [l for l in lineas if pesos(l.get("debito")) or pesos(l.get("credito"))]
    td = sum(pesos(l.get("debito")) for l in lineas)
    tc = sum(pesos(l.get("credito")) for l in lineas)
    if round(td) != round(tc):
        abort(400, f"El asiento no cuadra: débitos {cop(td)} y créditos {cop(tc)}")
    if not lineas and not vacio:
        abort(400, "El documento no tiene valores")
    cab = dict(cabecera or {})
    con = db()
    numero = siguiente_numero(eid, tipo)
    cur = con.execute(
        "INSERT INTO documentos(empresa_id,tipo,numero,fecha,tercero_id,forma,medio,banco_id,referencia,subtotal,iva,retencion,total,aplica_a,detalle,observaciones,usuario_id,creado) "
        "VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
        (eid, tipo, numero, fecha, cab.get("tercero_id"), cab.get("forma"), cab.get("medio"), cab.get("banco_id"), referencia,
         cab.get("subtotal", 0), cab.get("iva", 0), cab.get("retencion", 0), cab.get("total", td), cab.get("aplica_a"),
         json.dumps(cab.get("detalle") or [], ensure_ascii=False), observaciones, uid, ahora()))
    did = cur.lastrowid
    for l in lineas:
        con.execute("INSERT INTO asientos(documento_id,empresa_id,fecha,cuenta,banco_id,tercero_id,concepto,debito,credito,ext_ref) VALUES(?,?,?,?,?,?,?,?,?,?)",
                    (did, eid, fecha, l["cuenta"], l.get("banco_id"), l.get("tercero_id", cab.get("tercero_id")),
                     l.get("concepto") or "", pesos(l.get("debito")), pesos(l.get("credito")), l.get("ext_ref")))
    _anotar_doc_nuevo(did)
    return did, numero


# ---------------------------------------------------------------- asientos hechos por el aprendiz
# Cuando está activo, el documento (factura, recibo, compra...) se registra igual, pero su asiento contable
# queda PENDIENTE: el sistema lo guarda como clave (documentos.asiento_clave) y el aprendiz lo elabora.
# Si está bien, se registra en los libros; si no, el sistema le dice qué revisar.
NO_LO_HACE_EL_APRENDIZ = {"CC", "NB"}          # el comprobante y la nota bancaria ya los escribe él
DOCS_INICIALES_APR = ("SALDO INICIAL", "INV. INICIAL")


def asientos_por_aprendiz():
    r = db().execute("SELECT v FROM settings WHERE k='asientos_aprendiz'").fetchone()
    return (r["v"] if r else "0") == "1"


def _anotar_doc_nuevo(did):
    try:
        lst = getattr(g, "docs_nuevos", None)
        if lst is None:
            lst = g.docs_nuevos = []
        lst.append(did)
    except Exception:
        pass


@app.after_request
def _asientos_al_aprendiz(resp):
    try:
        docs = getattr(g, "docs_nuevos", None)
        u = getattr(g, "u", None)
        if not docs or not u or resp.status_code >= 400 or u["role"] == "instructor" or corrigiendo() or not asientos_por_aprendiz():
            return resp
        con = db()
        pend = []
        for did in docs:
            d = con.execute("SELECT * FROM documentos WHERE id=?", (did,)).fetchone()
            if not d or d["tipo"] in NO_LO_HACE_EL_APRENDIZ or (d["referencia"] or "") in DOCS_INICIALES_APR:
                continue
            if '"modo": "inicial"' in (d["detalle"] or ""):   # saldo inicial de un activo fijo
                continue
            lin = rows(con.execute("SELECT cuenta, banco_id, tercero_id, concepto, debito, credito, ext_ref FROM asientos WHERE documento_id=? ORDER BY id", (did,)))
            if not lin:
                continue
            con.execute("UPDATE documentos SET asiento_clave=?, asiento_estado='pendiente', asiento_intentos=0, asiento_aprendiz=NULL WHERE id=?",
                        (json.dumps(lin, ensure_ascii=False), did))
            con.execute("DELETE FROM asientos WHERE documento_id=?", (did,))
            pend.append(did)
        if pend:
            con.commit()
            if resp.is_json:
                data = resp.get_json(silent=True)
                if isinstance(data, dict):
                    data["asiento_pendiente"] = True
                    data["pendientes_ids"] = pend
                    resp.set_data(json.dumps(data, ensure_ascii=False))
    except Exception:
        app.logger.exception("asientos del aprendiz")
    return resp


def _neto_por_cuenta(lineas):
    """{(cuenta, banco_id): valor neto (débito positivo, crédito negativo)}"""
    m = {}
    for l in lineas:
        k = (str(l["cuenta"]), l.get("banco_id") or None)
        m[k] = m.get(k, 0) + pesos(l.get("debito")) - pesos(l.get("credito"))
    return {k: v for k, v in m.items() if abs(v) >= 0.5}


def revisar_asiento(clave, lineas, intentos, nombres):
    """Compara el asiento del aprendiz con el del sistema. Devuelve (correcto, mensajes)."""
    nom = lambda c: f"{c} {nombres.get(c, '')}".strip()
    lado = lambda v: "débito" if v > 0 else "crédito"
    K = _neto_por_cuenta(clave)
    # si el aprendiz escribió la cuenta del banco sin escoger cuál, se toma la del documento
    bancos_clave = {}
    for (c, b) in K:
        if b:
            bancos_clave.setdefault(c, set()).add(b)
    norm = []
    for l in lineas:
        l = dict(l)
        if not l.get("banco_id") and len(bancos_clave.get(l["cuenta"], ())) == 1:
            l["banco_id"] = next(iter(bancos_clave[l["cuenta"]]))
        norm.append(l)
    A = _neto_por_cuenta(norm)
    msgs = []
    td = sum(pesos(l.get("debito")) for l in lineas)
    tc = sum(pesos(l.get("credito")) for l in lineas)
    cuadra = abs(td - tc) < 1
    if not cuadra:
        msgs.append({"ok": False, "txt": f"El asiento no cuadra: los débitos suman {td:,.0f} y los créditos {tc:,.0f}. En todo asiento las dos columnas deben sumar lo mismo.".replace(",", ".")})
    usadas = set()
    for k, v in A.items():
        c, b = k
        if k in K:
            usadas.add(k)
            kv = K[k]
            if (kv > 0) != (v > 0):
                msgs.append({"ok": False, "txt": f"{nom(c)}: la cuenta sí va, pero en el otro lado. Piense si aumenta o disminuye y cuál es su naturaleza."})
            elif abs(kv - v) > 1:
                msgs.append({"ok": False, "txt": f"{nom(c)}: la cuenta y el lado ({lado(v)}) están bien, pero el valor no. Revise el cálculo (base, IVA, retención, costo…)."})
            else:
                msgs.append({"ok": True, "txt": f"{nom(c)} al {lado(v)}: correcto."})
        elif any(kc == c for (kc, kb) in K):
            otro = next(x for x in K if x[0] == c and x not in A)  if any(x[0] == c and x not in A for x in K) else None
            if otro:
                usadas.add(otro)
            msgs.append({"ok": False, "txt": f"{nom(c)}: la cuenta va, pero es otra cuenta bancaria. Revise en qué banco entró o salió el dinero."})
        else:
            parecida = [x for x in K if x not in A and x[0][:4] == c[:4]]
            if parecida:
                msgs.append({"ok": False, "txt": f"{nom(c)} no es la cuenta correcta, pero va bien encaminado: la que va es otra subcuenta del mismo grupo ({c[:4]})."})
            else:
                msgs.append({"ok": False, "txt": f"{nom(c)} no va en este asiento."})
    faltan = [k for k in K if k not in A and k not in usadas]
    if faltan:
        txt = f"Le falta{'n' if len(faltan) > 1 else ''} {len(faltan)} cuenta{'s' if len(faltan) > 1 else ''} en el asiento."
        if intentos >= 3:
            txt += " Pista: " + "; ".join(f"{nom(c)} (al {lado(K[(c, b)])})" for c, b in faltan) + "."
        else:
            txt += " Revise todo lo que pasó con la operación: dinero, cuentas por cobrar o pagar, impuestos, inventario y costo."
        msgs.append({"ok": False, "txt": txt})
    correcto = cuadra and all(m["ok"] for m in msgs) and not faltan and set(A) == set(K)
    return correcto, msgs


def _lineas_del_aprendiz(eid, crudas):
    con = db()
    out = []
    for l in crudas or []:
        cta = str(l.get("cuenta") or "").strip()
        deb, cre = pesos(l.get("debito")), pesos(l.get("credito"))
        if not cta and not deb and not cre:
            continue
        banco_id = None
        if cta.startswith("banco:"):
            b = con.execute("SELECT * FROM bancos WHERE id=? AND empresa_id=?", (int(cta[6:] or 0), eid)).fetchone()
            if not b:
                abort(400, "Banco no encontrado")
            cta, banco_id = b["cuenta"], b["id"]
        if not cta:
            abort(400, "Hay una línea con valor pero sin cuenta")
        if not asegurar_cuenta(con, eid, cta):
            abort(400, f"La cuenta {cta} no está en el plan de cuentas")
        if deb and cre:
            abort(400, f"La línea de la cuenta {cta} tiene débito y crédito a la vez: use una línea para cada lado")
        if deb < 0 or cre < 0:
            abort(400, "Los valores van en positivo")
        if not deb and not cre:
            continue
        out.append(dict(cuenta=cta, banco_id=banco_id, concepto=(l.get("concepto") or "")[:200], debito=deb, credito=cre))
    return out


def _postear_clave(con, d, eid):
    for l in json.loads(d["asiento_clave"] or "[]"):
        con.execute("INSERT INTO asientos(documento_id,empresa_id,fecha,cuenta,banco_id,tercero_id,concepto,debito,credito,ext_ref) VALUES(?,?,?,?,?,?,?,?,?,?)",
                    (d["id"], eid, d["fecha"], l["cuenta"], l.get("banco_id"), l.get("tercero_id") or d["tercero_id"], l.get("concepto") or "",
                     pesos(l.get("debito")), pesos(l.get("credito")), l.get("ext_ref")))


@app.post("/api/documentos/<int:did>/asiento")
@login_requerido
def api_asiento_aprendiz(did):
    e = empresa_actual()
    con = db()
    d = con.execute("SELECT * FROM documentos WHERE id=? AND empresa_id=?", (did, e["id"])).fetchone()
    if not d:
        abort(404, "Documento no encontrado")
    if d["asiento_estado"] != "pendiente":
        return err("Este documento ya tiene su asiento registrado")
    if d["estado"] != "activo":
        return err("El documento está anulado: ya no necesita asiento")
    b = request.get_json(force=True) or {}
    if b.get("sistema"):   # el instructor registra el asiento del sistema (desde su cuenta o en modo corrección)
        if not puede_corregir():
            abort(403, "Solo el instructor puede registrar el asiento del sistema")
        _postear_clave(con, dict(d), e["id"])
        con.execute("UPDATE documentos SET asiento_estado='sistema' WHERE id=?", (did,))
        con.commit()
        return jsonify({"ok": True, "correcto": True, "mensajes": [{"ok": True, "txt": "Se registró el asiento del sistema."}]})
    lineas = _lineas_del_aprendiz(e["id"], b.get("lineas"))
    if not lineas:
        return err("Escriba las cuentas del asiento con su débito o crédito")
    intentos = (d["asiento_intentos"] or 0) + 1
    nombres = {r["codigo"]: r["nombre"] for r in con.execute("SELECT codigo, nombre FROM cuentas WHERE empresa_id=?", (e["id"],))}
    correcto, msgs = revisar_asiento(json.loads(d["asiento_clave"] or "[]"), lineas, intentos, nombres)
    guardado = json.dumps({"lineas": lineas, "mensajes": msgs, "correcto": correcto, "fecha": ahora()}, ensure_ascii=False)
    if correcto:
        _postear_clave(con, dict(d), e["id"])
        con.execute("UPDATE documentos SET asiento_estado='ok', asiento_intentos=?, asiento_aprendiz=? WHERE id=?", (intentos, guardado, did))
        msgs.append({"ok": True, "txt": "¡Asiento correcto! Ya quedó registrado en sus libros."})
    else:
        con.execute("UPDATE documentos SET asiento_intentos=?, asiento_aprendiz=? WHERE id=?", (intentos, guardado, did))
    con.commit()
    return jsonify({"ok": True, "correcto": correcto, "mensajes": msgs, "intentos": intentos})


@app.get("/api/asientos_pendientes")
@login_requerido
def api_asientos_pendientes():
    e = empresa_actual()
    return jsonify(rows(db().execute(
        "SELECT d.id, d.tipo, d.numero, d.fecha, d.total, d.asiento_intentos, t.nombre tercero FROM documentos d LEFT JOIN terceros t ON t.id=d.tercero_id "
        "WHERE d.empresa_id=? AND d.estado='activo' AND d.asiento_estado='pendiente' ORDER BY d.fecha, d.id", (e["id"],))))


def pendientes_de(eid):
    return db().execute("SELECT COUNT(*) FROM documentos WHERE empresa_id=? AND estado='activo' AND asiento_estado='pendiente'", (eid,)).fetchone()[0]


def resumen_asientos(uid, grupo):
    """Cómo le va a un aprendiz con sus asientos (en todos sus libros del grupo)."""
    r = db().execute(
        "SELECT SUM(d.asiento_estado='ok') ok, SUM(d.asiento_estado='pendiente') pend, SUM(d.asiento_estado='sistema') sis, "
        "SUM(d.asiento_estado='ok' AND d.asiento_intentos=1) primera, SUM(COALESCE(d.asiento_intentos,0)) intentos "
        "FROM documentos d JOIN empresas e ON e.id=d.empresa_id WHERE e.grupo_id=? AND e.dueno_id=? AND d.estado='activo' AND d.asiento_estado IS NOT NULL",
        (grupo, uid)).fetchone()
    tot = (r["ok"] or 0) + (r["pend"] or 0) + (r["sis"] or 0)
    if not tot:
        return None
    return {"ok": r["ok"] or 0, "pendientes": r["pend"] or 0, "sistema": r["sis"] or 0, "primera": r["primera"] or 0,
            "intentos": r["intentos"] or 0, "total": tot}


def detalle_asientos(uid, grupo):
    return rows(db().execute(
        "SELECT d.id, d.tipo, d.numero, d.fecha, d.total, d.asiento_estado, d.asiento_intentos, (e.id <> (SELECT MIN(x.id) FROM empresas x WHERE x.grupo_id=e.grupo_id AND x.dueno_id=e.dueno_id)) practica FROM documentos d JOIN empresas e ON e.id=d.empresa_id "
        "WHERE e.grupo_id=? AND e.dueno_id=? AND d.estado='activo' AND d.asiento_estado IS NOT NULL ORDER BY d.fecha, d.id", (grupo, uid)))


# ---------------------------------------------------------------- marca de agua «DIDÁCTICO» (la decide el instructor para todo el taller)
MARCA_DEF = {"texto": "DIDÁCTICO", "activa": True, "modo": "mosaico", "tam": "mediana", "opac": "suave"}
MARCA_OPC = {"modo": ("mosaico", "diagonal", "centro", "vertical", "horizontal", "mosaico_vertical"), "tam": ("pequena", "mediana", "grande"), "opac": ("suave", "media", "fuerte")}


def marca_agua():
    out = dict(MARCA_DEF)
    r = db().execute("SELECT v FROM settings WHERE k='marca_agua'").fetchone()
    try:
        x = json.loads(r["v"] if hasattr(r, "keys") else r[0]) if r else {}
        out["activa"] = bool(x.get("activa", True))
        out.update({k: x[k] for k in MARCA_OPC if x.get(k) in MARCA_OPC[k]})
        if str(x.get("texto") or "").strip():
            out["texto"] = str(x["texto"]).strip()[:40]
    except Exception:
        pass
    return out


@app.put("/api/instructor/marca_agua")
@instructor_requerido
def api_marca_agua():
    d = request.get_json(force=True) or {}
    x = marca_agua()
    if "activa" in d:
        x["activa"] = bool(d["activa"])
    x.update({k: d[k] for k in MARCA_OPC if d.get(k) in MARCA_OPC[k]})
    if "texto" in d:
        x["texto"] = str(d.get("texto") or "").strip()[:40] or MARCA_DEF["texto"]
    db().execute("INSERT INTO settings(k,v) VALUES('marca_agua',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v", (json.dumps(x),))
    db().commit()
    return jsonify({"ok": True, "marca_agua": x})


@app.get("/api/instructor/asientos_aprendiz")
@instructor_requerido
def api_ver_modo_asientos():
    return jsonify({"activo": asientos_por_aprendiz()})


@app.put("/api/instructor/asientos_aprendiz")
@instructor_requerido
def api_modo_asientos():
    v = "1" if (request.get_json(force=True) or {}).get("activo") else "0"
    db().execute("INSERT INTO settings(k,v) VALUES('asientos_aprendiz',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v", (v,))
    db().commit()
    return jsonify({"ok": True, "activo": v == "1"})


def cuenta_medio(eid, medio, banco_id):
    """Devuelve (cuenta, banco_id) del medio de pago."""
    if medio == "efectivo":
        return "110505", None
    if medio == "caja_menor":
        return "110510", None
    b = db().execute("SELECT * FROM bancos WHERE id=? AND empresa_id=?", (banco_id, eid)).fetchone()
    if not b:
        abort(400, "Escoja la cuenta bancaria")
    return b["cuenta"], b["id"]


def tercero_ok(eid, tid, obligatorio=True):
    if not tid:
        if obligatorio:
            abort(400, "Escoja el tercero")
        return None
    t = db().execute("SELECT * FROM terceros WHERE id=? AND empresa_id=?", (tid, eid)).fetchone()
    if not t:
        abort(400, "Tercero no encontrado")
    return dict(t)


def saldo_pendiente(doc_id):
    """Saldo por cobrar o por pagar de una factura a crédito."""
    con = db()
    d = con.execute("SELECT * FROM documentos WHERE id=?", (doc_id,)).fetchone()
    if not d or d["forma"] != "credito" or d["estado"] != "activo":
        return 0
    neto = d["total"] - (d["retencion"] or 0)
    abon = con.execute("SELECT COALESCE(SUM(total),0) FROM documentos WHERE aplica_a=? AND estado='activo'", (doc_id,)).fetchone()[0]
    return round(neto - abon)


# ================================================================ utilidades de Activos II
import math  # noqa: E402


def cop(v, dec=0):
    """Número en formato colombiano: 1.234.567,89"""
    return f"{v:,.{dec}f}".replace(",", "X").replace(".", ",").replace("X", ".")


def r0(x):
    """Redondeo al peso, mitad hacia arriba (como Excel)."""
    x = float(x or 0)
    return float(math.floor(x + 0.5)) if x >= 0 else -float(math.floor(-x + 0.5))


def periodo_de(fecha):
    return (fecha or "")[:7]


def meses_entre(p1, p2):
    """Meses de p1 a p2 (AAAA-MM), contando ambos: mismo mes = 1."""
    y1, m1 = int(p1[:4]), int(p1[5:7])
    y2, m2 = int(p2[:4]), int(p2[5:7])
    return (y2 - y1) * 12 + (m2 - m1) + 1


def fin_de_mes(p):
    y, m = int(p[:4]), int(p[5:7])
    ny, nm_ = (y + 1, 1) if m == 12 else (y, m + 1)
    return (date(ny, nm_, 1).toordinal() - 1, date.fromordinal(date(ny, nm_, 1).toordinal() - 1).isoformat())[1]


def periodo_valido(p):
    if not re.match(r"^\d{4}-\d{2}$", p or "") or not 1 <= int(p[5:7]) <= 12:
        abort(400, "Periodo inválido (use AAAA-MM)")
    return p


# ================================================================ KÁRDEX (promedio ponderado o PEPS)
def metodo_inv(eid):
    r = db().execute("SELECT metodo_inv FROM empresas WHERE id=?", (eid,)).fetchone()
    return (r and r["metodo_inv"]) or "promedio"


def producto_de(eid, pid):
    p = db().execute("SELECT * FROM productos WHERE id=? AND empresa_id=?", (pid, eid)).fetchone()
    if not p:
        abort(400, "Producto no encontrado")
    return dict(p)


def _guardar_prod(pid, cant, tot, capas):
    cant = round(cant, 6)
    tot = r0(tot) if abs(tot) > 0.001 else 0.0
    costo = tot / cant if cant else 0
    db().execute("UPDATE productos SET stock=?, valor=?, costo=?, capas=? WHERE id=?",
                 (cant, tot, round(costo, 6), json.dumps(capas), pid))


def _mov(eid, pid, did, fecha, tipo, detalle, cant, tot, capas, ent=None, sal=None, consumo=None):
    ec, et = ent or (0, 0)
    sc, st = sal or (0, 0)
    db().execute("INSERT INTO kardex(empresa_id,producto_id,documento_id,fecha,tipo,detalle,ent_cant,ent_cu,ent_total,sal_cant,sal_cu,sal_total,"
                 "saldo_cant,saldo_total,promedio,capas,consumo) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                 (eid, pid, did, fecha, tipo, detalle, ec, (et / ec) if ec else 0, et, sc, (st / sc) if sc else 0, st,
                  cant, r0(tot), (tot / cant) if cant else 0, json.dumps(capas), json.dumps(consumo) if consumo else None))


def kx_entrada(eid, pid, did, fecha, tipo, detalle, cant, total, capas_volver=None):
    """Entrada al kárdex. cant puede ser 0 (flete o costo adicional: solo suma valor)."""
    p = producto_de(eid, pid)
    met = metodo_inv(eid)
    capas = json.loads(p["capas"] or "[]") if met == "peps" else []
    total = r0(total)
    if met == "peps":
        if capas_volver:  # devolución de una venta o anulación: vuelven las mismas capas al frente
            capas = [list(c) for c in capas_volver] + capas
        elif cant > 0:
            capas.append([cant, total])
        elif capas:
            capas[-1][1] += total
        else:
            abort(400, f"No hay existencias de {p['nombre']} a las cuales sumarles el costo adicional")
    nc, nt = (p["stock"] or 0) + cant, (p["valor"] or 0) + total
    _guardar_prod(pid, nc, nt, capas)
    _mov(eid, pid, did, fecha, tipo, detalle, nc, nt, capas, ent=(cant, total))
    return total


def kx_salida(eid, pid, did, fecha, tipo, detalle, cant, cu_fijo=None):
    """Salida del kárdex. Devuelve (costo total, capas consumidas). cu_fijo: sale a un costo dado (devolución en compra)."""
    p = producto_de(eid, pid)
    met = metodo_inv(eid)
    stock, valor = p["stock"] or 0, p["valor"] or 0
    if cant <= 0:
        abort(400, "Cantidad inválida")
    if cant > stock + 1e-9:
        abort(400, f"No hay suficientes existencias de {p['nombre']}: hay {stock:g} y se quieren sacar {cant:g}")
    capas = json.loads(p["capas"] or "[]") if met == "peps" else []
    consumo = []
    if met == "peps":
        falta = cant
        orden = list(range(len(capas)))
        if cu_fijo is not None:  # primero las capas con ese costo
            orden.sort(key=lambda i: 0 if abs(capas[i][1] / capas[i][0] - cu_fijo) < 0.01 else 1)
        tot = 0
        for i in orden:
            if falta <= 1e-9:
                break
            c, v = capas[i]
            t = min(falta, c)
            vt = v if t == c else r0(v * t / c)
            capas[i] = [c - t, v - vt]
            consumo.append([t, vt])
            tot += vt
            falta -= t
        capas = [c for c in capas if c[0] > 1e-9]
        if cu_fijo is not None:
            tot = r0(cant * cu_fijo)
    else:
        if cu_fijo is not None:
            tot = r0(cant * cu_fijo)
        elif abs(cant - stock) < 1e-9:
            tot = valor  # sale todo: deja el saldo en cero exacto
        else:
            tot = r0(cant * valor / stock)
    nc, nt = stock - cant, valor - tot
    _guardar_prod(pid, nc, nt, capas)
    _mov(eid, pid, did, fecha, tipo, detalle, nc, nt, capas, sal=(cant, tot), consumo=consumo or None)
    return tot, consumo


def kx_revertir_doc(eid, did, fecha, motivo):
    """Anula los movimientos de kárdex de un documento con movimientos contrarios."""
    con = db()
    movs = rows(con.execute("SELECT * FROM kardex WHERE documento_id=? AND anulado=0 ORDER BY id DESC", (did,)))
    for m in movs:
        if m["ent_cant"] or m["ent_total"]:
            if m["ent_cant"]:
                kx_salida(eid, m["producto_id"], did, fecha, "ANUL", motivo, m["ent_cant"], cu_fijo=m["ent_total"] / m["ent_cant"])
            else:
                p = producto_de(eid, m["producto_id"])
                capas = json.loads(p["capas"] or "[]")
                if capas:
                    capas[-1][1] -= m["ent_total"]
                _guardar_prod(p["id"], p["stock"], (p["valor"] or 0) - m["ent_total"], capas)
                _mov(eid, p["id"], did, fecha, "ANUL", motivo, p["stock"], (p["valor"] or 0) - m["ent_total"], capas, sal=(0, m["ent_total"]))
        else:
            consumo = json.loads(m["consumo"]) if m["consumo"] else None
            kx_entrada(eid, m["producto_id"], did, fecha, "ANUL", motivo, m["sal_cant"], m["sal_total"], capas_volver=consumo)
    con.execute("UPDATE kardex SET anulado=1 WHERE documento_id=?", (did,))


def _items_venta(eid, items):
    out, subtotal, iva = [], 0, 0
    for it in items or []:
        cant = num(it.get("cantidad"))
        if cant <= 0:
            continue
        p = producto_de(eid, it.get("producto_id"))
        precio = pesos(it.get("precio") if it.get("precio") not in (None, "") else p["precio"])
        base = pesos(cant * precio)
        piva = num(it.get("iva") if it.get("iva") not in (None, "") else p["iva"])
        v_iva = pesos(base * piva / 100)
        out.append({"producto_id": p["id"], "codigo": p["codigo"], "nombre": p["nombre"], "cantidad": cant, "precio": precio,
                    "iva_pct": piva, "base": base, "iva": v_iva})
        subtotal += base
        iva += v_iva
    if not out:
        abort(400, "Agregue al menos un producto con cantidad")
    return out, subtotal, iva


# ---------------------------------------------------------------- POS: billetes, monedas y arqueo
# b = billete, m = moneda (el de 1.000 existe de las dos formas)
DENOMINACIONES = ["b100000", "b50000", "b20000", "b10000", "b5000", "b2000", "b1000", "m1000", "m500", "m200", "m100", "m50"]
DEN_CAMBIO = ["b100000", "b50000", "b20000", "b10000", "b5000", "b2000", "m1000", "m500", "m200", "m100", "m50"]


def limpia_den(x):
    out = {}
    for k, v in (x or {}).items():
        n = int(num(v))
        if k in DENOMINACIONES and n > 0:
            out[k] = n
    return out


def suma_den(x):
    return sum(int(k[1:]) * n for k, n in x.items())


def cambio_en_den(valor):
    """Reparte el cambio en billetes y monedas (de mayor a menor). Devuelve (dict, lo que no alcanza a dar en monedas)."""
    out, resto = {}, int(round(valor))
    for k in DEN_CAMBIO:
        v = int(k[1:])
        if resto >= v:
            out[k], resto = resto // v, resto % v
    return out, resto


def pos_detalle(d, items, total, forma, medio):
    factura = "electronica" if d.get("factura") == "electronica" else "pos"
    det = {"items": items, "factura": factura, "recibido": 0, "cambio": 0}
    if d.get("vendedor"):
        v = db().execute("SELECT nombre, username FROM users WHERE id=?", (d.get("vendedor"),)).fetchone()
        if v:
            det["vendedor"] = v["nombre"] or v["username"]
    if d.get("_pagos"):
        det["pagos"] = d["_pagos"]
    if forma == "credito":
        det["plazo"] = int(num(d.get("plazo"))) or 30
        return det
    cash = d.get("_efectivo", 0) if d.get("_pagos") else (total if medio == "efectivo" else 0)
    if not cash:
        det["recibido"] = pesos(total)
        return det
    bill = limpia_den(d.get("billetes"))
    recibido = suma_den(bill) if bill else pesos(d.get("recibido") or cash)
    if recibido + 0.5 < cash:
        abort(400, f"El dinero recibido ({recibido:,.0f}) no alcanza para pagar {cash:,.0f} en efectivo".replace(",", "."))
    cambio = max(0, recibido - cash)
    det.update(recibido=recibido, cambio=cambio, efectivo=cash)
    if bill:
        cb, resto = cambio_en_den(cambio)
        det.update(billetes=bill, cambio_billetes=cb, redondeo=resto)
    return det


@app.get("/api/arqueo")
@login_requerido
def api_arqueo():
    e = empresa_actual()
    exige("pos")
    fecha = fecha_ok(request.args.get("fecha") or hoy())
    uid = request.args.get("usuario") or ""
    con = db()
    q = ("SELECT d.id,d.numero,d.total,d.forma,d.medio,d.detalle,d.usuario_id,u.nombre usuario,t.nombre tercero FROM documentos d "
         "LEFT JOIN users u ON u.id=d.usuario_id LEFT JOIN terceros t ON t.id=d.tercero_id "
         "WHERE d.empresa_id=? AND d.tipo='POS' AND d.estado='activo' AND d.fecha=?")
    args = [e["id"], fecha]
    todos = rows(con.execute(q + " ORDER BY d.id", args))
    usuarios = {}
    for r in todos:
        usuarios[r["usuario_id"]] = r["usuario"]
    if uid:
        todos = [r for r in todos if str(r["usuario_id"]) == str(uid)]
    entra = {k: 0 for k in DENOMINACIONES}
    sale = {k: 0 for k in DENOMINACIONES}
    medios, facturas, ventas = {}, {"pos": 0, "electronica": 0}, []
    efectivo, sin_detalle, redondeo = 0, 0, 0
    for r in todos:
        det = json.loads(r["detalle"] or "{}")
        if not isinstance(det, dict):
            det = {}
        clave = "credito" if r["forma"] == "credito" else (r["medio"] or "efectivo")
        pg = _pagos_doc(r, det)
        for m_, v_ in pg:
            medios[m_] = medios.get(m_, 0) + v_
        facturas[det.get("factura") or "pos"] = facturas.get(det.get("factura") or "pos", 0) + r["total"]
        cash_ = sum(v_ for m_, v_ in pg if m_ == "efectivo")
        if cash_:
            efectivo += cash_
            if det.get("billetes"):
                for k, n in det["billetes"].items():
                    entra[k] = entra.get(k, 0) + n
                for k, n in (det.get("cambio_billetes") or {}).items():
                    sale[k] = sale.get(k, 0) + n
                redondeo += det.get("redondeo") or 0
            else:
                sin_detalle += cash_
        ventas.append({"id": r["id"], "numero": r["numero"], "tercero": r["tercero"], "usuario": r["usuario"], "total": r["total"], "medio": clave,
                       "factura": det.get("factura") or "pos", "recibido": det.get("recibido"), "cambio": det.get("cambio"),
                       "billetes": det.get("billetes") or {}, "cambio_billetes": det.get("cambio_billetes") or {}})
    # otros movimientos de la caja general ese día (recibos, egresos, consignaciones...) que no traen billetes
    otros = 0
    if not uid:
        otros = con.execute("SELECT COALESCE(SUM(a.debito-a.credito),0) FROM asientos a JOIN documentos d ON d.id=a.documento_id "
                            "WHERE a.empresa_id=? AND a.cuenta='110505' AND d.estado='activo' AND d.tipo<>'POS' AND a.fecha=?",
                            (e["id"], fecha)).fetchone()[0]
    return jsonify({"fecha": fecha, "denominaciones": DENOMINACIONES, "entra": entra, "sale": sale, "medios": medios, "facturas": facturas,
                    "efectivo": efectivo, "sin_detalle": sin_detalle, "redondeo": redondeo, "otros_caja": otros, "ventas": ventas,
                    "usuarios": [{"id": k, "nombre": v} for k, v in usuarios.items()]})



# ================================================================ POS: turnos de caja (apertura y cierre)
# Cada cajero abre su turno con una base inicial (en billetes y monedas). Las ventas del POS quedan ligadas al turno
# (documentos.turno_id) y toman la fecha del turno. Durante el turno puede haber ingresos o retiros de efectivo.
# Al cerrar se cuenta la caja (arqueo por denominación) y se guarda el resultado: esperado, real y diferencia.
MEDIOS_TURNO = ["efectivo", "tarjeta_debito", "tarjeta_credito", "transferencia", "credito"]


def init_pos_db():
    con = sqlite3.connect(DB)
    con.execute("""CREATE TABLE IF NOT EXISTS pos_turnos (
      id INTEGER PRIMARY KEY, empresa_id INTEGER NOT NULL, usuario_id INTEGER NOT NULL, fecha TEXT NOT NULL,
      abierto TEXT NOT NULL, cerrado TEXT, estado TEXT DEFAULT 'abierto', base REAL DEFAULT 0, base_billetes TEXT,
      obs_apertura TEXT, esperado REAL, real REAL, diferencia REAL, conteo TEXT, obs_cierre TEXT, resumen TEXT, cerrado_por INTEGER)""")
    con.execute("CREATE INDEX IF NOT EXISTS ix_turno_emp ON pos_turnos(empresa_id, usuario_id, estado)")
    con.execute("""CREATE TABLE IF NOT EXISTS pos_movimientos (
      id INTEGER PRIMARY KEY, turno_id INTEGER NOT NULL, empresa_id INTEGER NOT NULL, usuario_id INTEGER,
      tipo TEXT NOT NULL, valor REAL NOT NULL, concepto TEXT, creado TEXT)""")
    dcols = {r[1] for r in con.execute("PRAGMA table_info(documentos)")}
    if "turno_id" not in dcols:
        con.execute("ALTER TABLE documentos ADD COLUMN turno_id INTEGER")
    if "categoria" not in {r[1] for r in con.execute("PRAGMA table_info(productos)")}:
        con.execute("ALTER TABLE productos ADD COLUMN categoria TEXT")
    con.commit()
    con.close()


init_pos_db()


def turno_abierto(eid, uid):
    r = db().execute("SELECT * FROM pos_turnos WHERE empresa_id=? AND usuario_id=? AND estado='abierto' ORDER BY id DESC LIMIT 1", (eid, uid)).fetchone()
    return dict(r) if r else None


def pos_lineas_pagos(eid, d, total, nombre):
    """Pago con uno o varios métodos (combinado). Devuelve (líneas débito, medio, banco_id) y deja en d los datos para el detalle."""
    pagos, lineas = [], []
    for p in d.get("pagos") or []:
        medio = p.get("medio") or "efectivo"
        if medio not in ("efectivo", "tarjeta_debito", "tarjeta_credito", "transferencia"):
            abort(400, "Método de pago no válido")
        valor = pesos(p.get("valor"))
        if valor <= 0:
            continue
        cta, bid = cuenta_medio(eid, medio, p.get("banco_id"))
        pagos.append({"medio": medio, "valor": valor, "banco_id": bid})
        lineas.append(dict(cuenta=cta, banco_id=bid, concepto=f"Venta de contado {nombre} ({medio.replace('_', ' ')})", debito=valor))
    if not pagos:
        abort(400, "Escriba el valor del pago")
    suma = sum(p["valor"] for p in pagos)
    if abs(suma - total) > 0.5:
        abort(400, f"Los pagos suman {suma:,.0f} y la venta es de {total:,.0f}. Deben ser iguales.".replace(",", "."))
    d["_pagos"] = pagos
    d["_efectivo"] = sum(p["valor"] for p in pagos if p["medio"] == "efectivo")
    medios = {p["medio"] for p in pagos}
    medio = pagos[0]["medio"] if len(pagos) == 1 else "combinado"
    banco = pagos[0]["banco_id"] if len(medios) == 1 else None
    return lineas, medio, banco


def _pagos_doc(r, det):
    """[(medio, valor)] de una venta POS: la venta combinada trae su lista; las demás, un solo medio."""
    if r["forma"] == "credito":
        return [("credito", r["total"])]
    if det.get("pagos"):
        return [(p["medio"], p["valor"]) for p in det["pagos"]]
    return [(r["medio"] or "efectivo", r["total"])]


def resumen_turno(t):
    con = db()
    docs = rows(con.execute("SELECT d.id,d.tipo,d.numero,d.fecha,d.total,d.forma,d.medio,d.detalle,d.creado,t.nombre tercero FROM documentos d "
                            "LEFT JOIN terceros t ON t.id=d.tercero_id WHERE d.empresa_id=? AND d.turno_id=? AND d.estado='activo' ORDER BY d.id",
                            (t["empresa_id"], t["id"])))
    medios = {k: 0 for k in MEDIOS_TURNO}
    entra = {k: 0 for k in DENOMINACIONES}
    sale = {k: 0 for k in DENOMINACIONES}
    ventas, devol = [], []
    total_ventas = efectivo = redondeo = sin_detalle = dev_efectivo = dev_otros = 0
    facturas = {"pos": 0, "electronica": 0}
    for r in docs:
        det = json.loads(r["detalle"] or "{}")
        if not isinstance(det, dict):
            det = {}
        if r["tipo"] == "POS":
            total_ventas += r["total"]
            facturas[det.get("factura") or "pos"] = facturas.get(det.get("factura") or "pos", 0) + r["total"]
            pg = _pagos_doc(r, det)
            for m, v in pg:
                medios[m] = medios.get(m, 0) + v
            cash = sum(v for m, v in pg if m == "efectivo")
            if cash:
                efectivo += cash
                if det.get("billetes"):
                    for k, n in det["billetes"].items():
                        entra[k] = entra.get(k, 0) + n
                    for k, n in (det.get("cambio_billetes") or {}).items():
                        sale[k] = sale.get(k, 0) + n
                    redondeo += det.get("redondeo") or 0
                else:
                    sin_detalle += cash
            ventas.append({"id": r["id"], "numero": r["numero"], "tercero": r["tercero"], "total": r["total"], "creado": r["creado"],
                           "medio": "credito" if r["forma"] == "credito" else (r["medio"] or "efectivo"), "pagos": pg,
                           "factura": det.get("factura") or "pos", "vendedor": det.get("vendedor"),
                           "recibido": det.get("recibido"), "cambio": det.get("cambio")})
        else:  # devolución (nota crédito) hecha durante el turno
            if r["forma"] == "credito":
                continue
            if (r["medio"] or "") == "efectivo":
                dev_efectivo += r["total"]
            else:
                dev_otros += r["total"]
            devol.append({"id": r["id"], "numero": r["numero"], "tercero": r["tercero"], "total": r["total"], "medio": r["medio"], "creado": r["creado"]})
    movs = rows(con.execute("SELECT m.*, u.nombre usuario FROM pos_movimientos m LEFT JOIN users u ON u.id=m.usuario_id WHERE m.turno_id=? ORDER BY m.id", (t["id"],)))
    ingresos = sum(m["valor"] for m in movs if m["tipo"] == "ingreso")
    retiros = sum(m["valor"] for m in movs if m["tipo"] == "retiro")
    base_bill = json.loads(t.get("base_billetes") or "{}") or {}
    esperado = (t["base"] or 0) + efectivo + redondeo + ingresos - retiros - dev_efectivo
    contado_mov = (t["base"] or 0) + sum(v for k, v in medios.items() if k != "credito") + ingresos - retiros - dev_efectivo - dev_otros
    return {"medios": medios, "total_ventas": total_ventas, "efectivo": efectivo, "redondeo": redondeo, "sin_detalle": sin_detalle,
            "devoluciones": dev_efectivo + dev_otros, "dev_efectivo": dev_efectivo, "dev_otros": dev_otros, "ingresos": ingresos, "retiros": retiros,
            "total_movimientos": contado_mov, "esperado": esperado, "entra": entra, "sale": sale, "base_billetes": base_bill,
            "facturas": facturas, "ventas": ventas, "devol": devol, "movimientos": movs, "n_ventas": len(ventas)}


def _turno_json(t, con_resumen=True):
    u = db().execute("SELECT nombre, username FROM users WHERE id=?", (t["usuario_id"],)).fetchone()
    out = dict(t)
    out["cajero"] = (u["nombre"] or u["username"]) if u else ""
    out["base_billetes"] = json.loads(t.get("base_billetes") or "{}") or {}
    out["conteo"] = json.loads(t.get("conteo") or "{}") or {}
    if t["estado"] == "cerrado" and t.get("resumen"):
        out["resumen"] = json.loads(t["resumen"])
    elif con_resumen:
        out["resumen"] = resumen_turno(t)
    else:
        out.pop("resumen", None)
    return out


def _vendedores(e):
    gr = e.get("grupo_id") or e["id"]
    con = db()
    us = rows(con.execute("SELECT id, nombre, username FROM users WHERE empresa_id=? AND role<>'instructor' ORDER BY nombre", (gr,)))
    ids = {u["id"] for u in us}
    if g.u["id"] not in ids:
        us.insert(0, {"id": g.u["id"], "nombre": g.u["nombre"], "username": g.u["username"]})
    return [{"id": u["id"], "nombre": u["nombre"] or u["username"]} for u in us]


@app.get("/api/pos/turno")
@login_requerido
def api_pos_turno():
    e = empresa_actual()
    exige("pos")
    t = turno_abierto(e["id"], g.u["id"])
    ult = db().execute("SELECT * FROM pos_turnos WHERE empresa_id=? AND usuario_id=? AND estado='cerrado' ORDER BY id DESC LIMIT 1",
                       (e["id"], g.u["id"])).fetchone()
    return jsonify({"turno": _turno_json(t) if t else None, "vendedores": _vendedores(e),
                    "ultimo": _turno_json(dict(ult), False) if ult else None, "hoy": hoy()})


@app.post("/api/pos/turno/abrir")
@login_requerido
def api_pos_abrir():
    e = empresa_actual()
    exige("pos")
    if turno_abierto(e["id"], g.u["id"]):
        abort(400, "Usted ya tiene un turno abierto. Ciérrelo antes de abrir otro.")
    d = request.get_json(force=True)
    bill = limpia_den(d.get("billetes"))
    base = suma_den(bill) if bill else pesos(d.get("base"))
    if base < 0:
        abort(400, "La base no puede ser negativa")
    tid = db().execute("INSERT INTO pos_turnos(empresa_id,usuario_id,fecha,abierto,estado,base,base_billetes,obs_apertura) VALUES(?,?,?,?,?,?,?,?)",
                       (e["id"], g.u["id"], fecha_ok(d.get("fecha") or hoy()), ahora(), "abierto", base, json.dumps(bill),
                        (d.get("observaciones") or "").strip()[:500])).lastrowid
    db().commit()
    return jsonify({"ok": True, "id": tid})


@app.post("/api/pos/turno/movimiento")
@login_requerido
def api_pos_movimiento():
    e = empresa_actual()
    exige("pos")
    t = turno_abierto(e["id"], g.u["id"])
    if not t:
        abort(400, "No tiene un turno abierto")
    d = request.get_json(force=True)
    tipo = "retiro" if d.get("tipo") == "retiro" else "ingreso"
    valor = pesos(d.get("valor"))
    concepto = (d.get("concepto") or "").strip()[:200]
    if valor <= 0:
        abort(400, "Escriba el valor")
    if not concepto:
        abort(400, "Escriba el motivo del " + tipo)
    if tipo == "retiro" and valor > resumen_turno(t)["esperado"] + 0.5:
        abort(400, "No hay tanto efectivo en la caja")
    db().execute("INSERT INTO pos_movimientos(turno_id,empresa_id,usuario_id,tipo,valor,concepto,creado) VALUES(?,?,?,?,?,?,?)",
                 (t["id"], e["id"], g.u["id"], tipo, valor, concepto, ahora()))
    db().commit()
    return jsonify({"ok": True})


@app.delete("/api/pos/turno/movimiento/<int:mid>")
@login_requerido
def api_pos_mov_borrar(mid):
    e = empresa_actual()
    exige("pos")
    t = turno_abierto(e["id"], g.u["id"])
    if not t or not db().execute("SELECT 1 FROM pos_movimientos WHERE id=? AND turno_id=?", (mid, t["id"])).fetchone():
        abort(400, "Solo se borran movimientos del turno abierto")
    db().execute("DELETE FROM pos_movimientos WHERE id=?", (mid,))
    db().commit()
    return jsonify({"ok": True})


# ---------------------------------------------------------------- ajuste de arqueo: sobrante o faltante al cerrar el turno
CUENTAS_ARQUEO = {"136595": ("Cuentas por cobrar a trabajadores - faltantes de caja", "D"),
                  "519595": ("Gastos diversos - otros", "D"),
                  "429581": ("Ingresos diversos - sobrantes de caja", "C")}


def ajuste_arqueo(eid, t, dif, responde=None):
    """Documento AC con el asiento de la diferencia del arqueo. Faltante: a cargo del cajero (136595) o gasto de la empresa (519595).
    Sobrante: ingreso diverso (429581). Si los asientos los hace el aprendiz, queda pendiente para que él lo elabore."""
    con = db()
    v = round(abs(dif))
    if dif < 0:
        cta = "519595" if responde == "empresa" else "136595"
        quien = "la empresa lo asume como gasto" if cta == "519595" else "responde el cajero"
        lineas = [dict(cuenta=cta, concepto=f"Faltante de caja turno {t['id']} ({quien})", debito=v),
                  dict(cuenta="110505", concepto=f"Faltante de caja turno {t['id']}", credito=v)]
        obs = f"Faltante en el arqueo del turno {t['id']}: {v:,.0f} ({quien})".replace(",", ".")
    else:
        cta = "429581"
        lineas = [dict(cuenta="110505", concepto=f"Sobrante de caja turno {t['id']}", debito=v),
                  dict(cuenta=cta, concepto=f"Sobrante de caja turno {t['id']}", credito=v)]
        obs = f"Sobrante en el arqueo del turno {t['id']}: {v:,.0f}".replace(",", ".")
    for c in ("110505", cta):
        if not con.execute("SELECT 1 FROM cuentas WHERE empresa_id=? AND codigo=?", (eid, c)).fetchone() and c in CUENTAS_ARQUEO:
            con.execute("INSERT INTO cuentas(empresa_id,codigo,nombre,naturaleza) VALUES(?,?,?,?)", (eid, c, *CUENTAS_ARQUEO[c]))
    did, numero = crear_documento(eid, "AC", t["fecha"], lineas, g.u["id"], dict(total=v, medio="efectivo"), obs, f"Arqueo turno {t['id']}")
    con.execute("UPDATE documentos SET turno_id=NULL WHERE id=?", (did,))
    return {"id": did, "numero": numero, "tipo": "faltante" if dif < 0 else "sobrante", "valor": v, "cuenta": cta}


@app.post("/api/pos/turno/cerrar")
@login_requerido
def api_pos_cerrar():
    e = empresa_actual()
    exige("pos")
    t = turno_abierto(e["id"], g.u["id"])
    if not t:
        abort(400, "No tiene un turno abierto")
    d = request.get_json(force=True)
    conteo = limpia_den(d.get("conteo"))
    if conteo:
        real = suma_den(conteo)
    elif str(d.get("real", "")).strip() != "":
        real = pesos(d.get("real"))
    else:
        abort(400, "Escriba el dinero real que hay en la caja (o cuente los billetes y monedas)")
    res = resumen_turno(t)
    dif = real - res["esperado"]
    if abs(dif) >= 1:
        res["ajuste"] = ajuste_arqueo(e["id"], t, dif, d.get("responde"))
    db().execute("UPDATE pos_turnos SET estado='cerrado', cerrado=?, esperado=?, real=?, diferencia=?, conteo=?, obs_cierre=?, resumen=?, cerrado_por=? WHERE id=?",
                 (ahora(), res["esperado"], real, dif, json.dumps(conteo), (d.get("observaciones") or "").strip()[:800],
                  json.dumps(res, ensure_ascii=False), session.get("corrige_uid") or g.u["id"], t["id"]))
    db().commit()
    return jsonify({"ok": True, "id": t["id"], "esperado": res["esperado"], "real": real, "diferencia": dif, "ajuste": res.get("ajuste")})


# ================================================================ v1.40 ARQUEO SORPRESA DEL INSTRUCTOR (solo lo ve el instructor)
# El instructor pasa puesto por puesto (por ejemplo con un iPad), cuenta el efectivo del turno abierto de cada aprendiz y lo
# guarda aquí. No toca el turno, ni las ventas, ni los asientos del aprendiz. Después se compara con el cierre que haga el aprendiz.
def init_arqueo_instr():
    con = sqlite3.connect(DB)
    con.execute("""CREATE TABLE IF NOT EXISTS pos_arqueos_instr (
      id INTEGER PRIMARY KEY, turno_id INTEGER NOT NULL, empresa_id INTEGER NOT NULL, usuario_id INTEGER NOT NULL, instructor_id INTEGER,
      ficha_id INTEGER, creado TEXT NOT NULL, esperado REAL, real REAL, diferencia REAL, conteo TEXT, resumen TEXT, observacion TEXT)""")
    con.commit()
    con.close()


init_arqueo_instr()


def _libros_ficha():
    """{libro_id: (plantilla, nombre de la práctica o None)} de todas las empresas de la ficha actual."""
    con = db()
    out = {}
    for gp in con.execute("SELECT id, nombre FROM empresas WHERE grupo_id IS NULL AND ficha_id=?", (ficha_actual(),)):
        out[gp["id"]] = (dict(gp), None)
        for l in con.execute("SELECT e.id, e.ejercicio_id, x.titulo FROM empresas e LEFT JOIN ejercicios x ON x.id=e.ejercicio_id WHERE e.grupo_id=?", (gp["id"],)):
            out[l["id"]] = (dict(gp), l["titulo"] if l["ejercicio_id"] else None)
    return out


def _turno_instr(tid):
    t = db().execute("SELECT * FROM pos_turnos WHERE id=?", (tid,)).fetchone()
    if not t:
        abort(404, "Turno no encontrado")
    L = _libros_ficha()
    if t["empresa_id"] not in L:
        abort(404, "Ese turno no es de esta ficha")
    return dict(t), L[t["empresa_id"]]


def _nombre_u(uid):
    u = db().execute("SELECT nombre, username, role FROM users WHERE id=?", (uid,)).fetchone()
    return ((u["nombre"] or u["username"]) if u else "?"), (u["role"] if u else "")


@app.get("/api/instructor/arqueo_caja")
@instructor_requerido
def api_arq_instr_lista():
    """Empresas de la ficha con cada aprendiz y sus turnos de caja abiertos (taller o práctica)."""
    con = db()
    L = _libros_ficha()
    n_arq = {r["turno_id"]: r["n"] for r in con.execute("SELECT turno_id, COUNT(*) n FROM pos_arqueos_instr GROUP BY turno_id")}
    turnos = {}
    if L:
        q = ",".join("?" * len(L))
        for t in con.execute(f"SELECT * FROM pos_turnos WHERE estado='abierto' AND empresa_id IN ({q}) ORDER BY id", list(L)):
            t = dict(t)
            res = resumen_turno(t)
            gp, prac = L[t["empresa_id"]]
            turnos.setdefault((gp["id"], t["usuario_id"]), []).append({
                "id": t["id"], "fecha": t["fecha"], "abierto": t["abierto"], "base": t["base"], "practica": prac,
                "n_ventas": res["n_ventas"], "total_ventas": res["total_ventas"], "arqueos": n_arq.get(t["id"], 0)})
    out = []
    for gid_, (gp, prac) in L.items():
        if prac is not None or gp["id"] != gid_:
            continue
        aps = []
        for u in aprendices_empresa(gp["id"]):
            aps.append({"id": u["id"], "nombre": u["nombre"] or u["username"], "turnos": turnos.pop((gp["id"], u["id"]), [])})
        otros = [{"id": uid, "nombre": _nombre_u(uid)[0] + (" (instructor)" if _nombre_u(uid)[1] == "instructor" else ""), "turnos": ts}
                 for (g_, uid), ts in list(turnos.items()) if g_ == gp["id"]]
        out.append({"id": gp["id"], "nombre": gp["nombre"], "aprendices": aps + otros})
    out.sort(key=lambda e: e["nombre"].lower())
    return jsonify({"empresas": out})


@app.get("/api/instructor/arqueo_caja/turno/<int:tid>")
@instructor_requerido
def api_arq_instr_turno(tid):
    t, (gp, prac) = _turno_instr(tid)
    res = resumen_turno(t)
    arqs = rows(db().execute("SELECT id, creado, esperado, real, diferencia, observacion FROM pos_arqueos_instr WHERE turno_id=? ORDER BY id", (tid,)))
    aj = rows(db().execute("SELECT den, SUM(n) n FROM pos_cajon_ajustes WHERE turno_id=? GROUP BY den HAVING SUM(n)<>0", (tid,)))
    tr = rows(db().execute("SELECT id, tipo, descripcion, creado FROM pos_trampas WHERE turno_id=? ORDER BY id", (tid,)))
    return jsonify({"cajon": cajon_turno(t, res), "cajon_ajustes": {a["den"]: a["n"] for a in aj}, "trampas": tr,
                    "ventas": [{k: v[k] for k in ("id", "numero", "total", "medio", "tercero")} for v in res["ventas"]],
                    "turno": {k: t[k] for k in ("id", "fecha", "abierto", "cerrado", "estado", "base")}, "empresa": gp["nombre"], "practica": prac,
                    "aprendiz": _nombre_u(t["usuario_id"])[0], "resumen": {k: res[k] for k in ("medios", "total_ventas", "efectivo", "redondeo", "ingresos",
                    "retiros", "dev_efectivo", "esperado", "n_ventas", "sin_detalle")}, "base_billetes": res["base_billetes"], "arqueos": arqs})


@app.post("/api/instructor/arqueo_caja")
@instructor_requerido
def api_arq_instr_guardar():
    d = request.get_json(force=True)
    t, (gp, prac) = _turno_instr(int(d.get("turno_id") or 0))
    if t["estado"] != "abierto":
        abort(400, "Ese turno ya se cerró; el arqueo sorpresa se hace con el turno abierto")
    conteo = limpia_den(d.get("conteo"))
    if conteo:
        real = suma_den(conteo)
    elif str(d.get("real", "")).strip() != "":
        real = pesos(d.get("real"))
    else:
        abort(400, "Cuente los billetes y monedas o escriba el total contado")
    res = resumen_turno(t)
    dif = real - res["esperado"]
    guardar = {k: res[k] for k in ("medios", "total_ventas", "efectivo", "redondeo", "ingresos", "retiros", "dev_efectivo", "esperado", "n_ventas")}
    aid = db().execute("INSERT INTO pos_arqueos_instr(turno_id,empresa_id,usuario_id,instructor_id,ficha_id,creado,esperado,real,diferencia,conteo,resumen,observacion) "
                       "VALUES(?,?,?,?,?,?,?,?,?,?,?,?)", (t["id"], t["empresa_id"], t["usuario_id"], g.u["id"], ficha_actual(), ahora(), res["esperado"], real, dif,
                                                          json.dumps(conteo), json.dumps(guardar, ensure_ascii=False), (d.get("observacion") or "").strip()[:800])).lastrowid
    db().commit()
    return jsonify({"ok": True, "id": aid, "esperado": res["esperado"], "real": real, "diferencia": dif})


# ================================================================ v1.41 CAJA VIRTUAL (cajón de billetes y monedas del turno)
# Como no hay dinero físico, cada turno tiene un cajón virtual: base de apertura + billetes recibidos − vueltas entregadas
# (lo que se registró sin detalle de billetes, los ingresos, retiros y devoluciones se reparten de mayor a menor).
# El instructor puede alterarlo en secreto desde el arqueo sorpresa (pos_cajon_ajustes); el aprendiz solo ve el cajón resultante.
def init_cajon():
    con = sqlite3.connect(DB)
    con.execute("""CREATE TABLE IF NOT EXISTS pos_cajon_ajustes (
      id INTEGER PRIMARY KEY, turno_id INTEGER NOT NULL, den TEXT NOT NULL, n INTEGER NOT NULL, instructor_id INTEGER, creado TEXT, nota TEXT)""")
    con.commit()
    con.close()


init_cajon()


def _quitar_de_cajon(caj, valor):
    """Saca un valor del cajón con los billetes y monedas que haya (de mayor a menor; si no alcanza exacto, cambia uno más grande)."""
    resto = int(round(valor))
    for k in DENOMINACIONES:
        v = int(k[1:])
        while resto >= v and caj.get(k, 0) > 0:
            caj[k] -= 1
            resto -= v
    if resto > 0:  # partir un billete más grande y devolver el cambio al cajón
        for k in reversed(DENOMINACIONES):
            v = int(k[1:])
            if caj.get(k, 0) > 0 and v > resto:
                caj[k] -= 1
                for kk, nn in cambio_en_den(v - resto)[0].items():
                    caj[kk] = caj.get(kk, 0) + nn
                resto = 0
                break
    return resto


def _normalizar_cajon(caj):
    """Si se dieron vueltas con monedas o billetes que no había, se «cambia» uno más grande (el total no cambia)."""
    if caj.get("b1000", 0) < 0:  # billete y moneda de mil valen lo mismo
        caj["m1000"] = caj.get("m1000", 0) + caj["b1000"]
        caj["b1000"] = 0
    for _ in range(300):
        neg = [k for k in reversed(DEN_CAMBIO) if caj.get(k, 0) < 0]
        if not neg:
            break
        k = neg[0]
        v = int(k[1:])
        mayor = next((x for x in reversed(DENOMINACIONES) if int(x[1:]) > v and caj.get(x, 0) > 0), None)
        if not mayor:
            break
        caj[mayor] -= 1
        resto = int(mayor[1:])
        n = min(resto // v, 10)
        caj[k] = caj.get(k, 0) + n
        for kk, nn in cambio_en_den(resto - n * v)[0].items():
            caj[kk] = caj.get(kk, 0) + nn
    return caj


def cajon_turno(t, res=None, con_ajustes=True):
    res = res or resumen_turno(t)
    ef = efecto_trampas(t["id"])
    caj = {k: 0 for k in DENOMINACIONES}
    base_bill = res["base_billetes"] or {}
    if base_bill:
        for k, n in base_bill.items():
            caj[k] = caj.get(k, 0) + int(n)
    else:
        for k, n in cambio_en_den((t["base"] or 0) + ef["base"])[0].items():
            caj[k] += n
    for k, n in res["entra"].items():
        caj[k] = caj.get(k, 0) + n
    for k, n in res["sale"].items():
        caj[k] = caj.get(k, 0) - n
    for k, n in cambio_en_den(max(0, res["sin_detalle"] + ef["sin_detalle"] + res["ingresos"] + ef["ingresos"]))[0].items():
        caj[k] += n
    for k, n in ef["den"].items():
        caj[k] = caj.get(k, 0) + n
    _normalizar_cajon(caj)
    _quitar_de_cajon(caj, res["retiros"] + ef["retiros"] + res["dev_efectivo"])
    if con_ajustes:
        for a in db().execute("SELECT den, n FROM pos_cajon_ajustes WHERE turno_id=?", (t["id"],)):
            caj[a["den"]] = caj.get(a["den"], 0) + a["n"]
    _normalizar_cajon(caj)
    caj = {k: max(0, n) for k, n in caj.items()}
    return caj


@app.get("/api/pos/cajon")
@login_requerido
def api_pos_cajon():
    e = empresa_actual()
    exige("pos")
    t = turno_abierto(e["id"], g.u["id"])
    if not t:
        return jsonify({"turno": None})
    caj = cajon_turno(t)
    return jsonify({"turno": {"id": t["id"], "fecha": t["fecha"], "abierto": t["abierto"]}, "cajon": caj, "total": suma_den(caj)})


@app.post("/api/instructor/arqueo_caja/cajon")
@instructor_requerido
def api_arq_instr_cajon():
    d = request.get_json(force=True)
    t, _ = _turno_instr(int(d.get("turno_id") or 0))
    if t["estado"] != "abierto":
        abort(400, "Ese turno ya se cerró")
    actual = cajon_turno(t)
    n_cambios = 0
    for k, n in (d.get("cambios") or {}).items():
        n = int(num(n))
        if k not in DENOMINACIONES or not n:
            continue
        if actual.get(k, 0) + n < 0:
            n = -actual.get(k, 0)
        if n:
            db().execute("INSERT INTO pos_cajon_ajustes(turno_id,den,n,instructor_id,creado,nota) VALUES(?,?,?,?,?,?)",
                         (t["id"], k, n, g.u["id"], ahora(), (d.get("nota") or "").strip()[:300]))
            n_cambios += 1
    db().commit()
    return jsonify({"ok": True, "cambios": n_cambios, "cajon": cajon_turno(t)})


@app.delete("/api/instructor/arqueo_caja/cajon/<int:tid>")
@instructor_requerido
def api_arq_instr_cajon_deshacer(tid):
    t, _ = _turno_instr(tid)
    db().execute("DELETE FROM pos_cajon_ajustes WHERE turno_id=?", (t["id"],))
    db().commit()
    return jsonify({"ok": True})


# ================================================================ v1.42 TRAMPAS DEL INSTRUCTOR (errores a propósito en el turno de un aprendiz)
# Solo el instructor las ve. Cada trampa guarda lo que había antes para deshacerla. La caja virtual NO cambia con la
# trampa (el dinero "físico" sigue siendo el mismo): así el error aparece como faltante o sobrante en el arqueo y el cierre.
TRAMPAS = {
    "duplicada": "Venta digitada dos veces",
    "tarjeta": "Venta en efectivo registrada como tarjeta",
    "digitos": "Dígitos invertidos",
    "falso": "Billete falso en la caja",
}


def init_trampas():
    con = sqlite3.connect(DB)
    con.execute("""CREATE TABLE IF NOT EXISTS pos_trampas (
      id INTEGER PRIMARY KEY, turno_id INTEGER NOT NULL, empresa_id INTEGER NOT NULL, usuario_id INTEGER, tipo TEXT NOT NULL,
      descripcion TEXT, doc_id INTEGER, original TEXT, efecto TEXT, instructor_id INTEGER, creado TEXT)""")
    con.commit()
    con.close()


init_trampas()


def efecto_trampas(tid):
    """Suma de lo que las trampas de un turno deben compensar en la caja virtual."""
    out = {"den": {}, "sin_detalle": 0, "retiros": 0, "ingresos": 0, "base": 0}
    for r in db().execute("SELECT efecto FROM pos_trampas WHERE turno_id=?", (tid,)):
        ef = json.loads(r["efecto"] or "{}")
        for k, n in (ef.get("den") or {}).items():
            out["den"][k] = out["den"].get(k, 0) + n
        for k in ("sin_detalle", "retiros", "ingresos", "base"):
            out[k] += ef.get(k) or 0
    return out


def _invertir(v):
    """54.000 → 45.000: cambia de lugar las dos primeras cifras distintas de cero... o las dos primeras."""
    s = str(int(round(v)))
    if len(s) < 2:
        return None
    for i in range(len(s) - 1):
        if s[i] != s[i + 1]:
            n = int(s[:i] + s[i + 1] + s[i] + s[i + 2:])
            return n if n != v and n > 0 else None
    return None


def _venta_trampa(t, doc_id, solo_efectivo):
    q = "SELECT * FROM documentos WHERE empresa_id=? AND turno_id=? AND tipo='POS' AND estado='activo'"
    p = [t["empresa_id"], t["id"]]
    if doc_id:
        q += " AND id=?"
        p.append(doc_id)
    docs = [dict(r) for r in db().execute(q + " ORDER BY id DESC", p)]
    usados = {r["doc_id"] for r in db().execute("SELECT doc_id FROM pos_trampas WHERE turno_id=? AND doc_id IS NOT NULL", (t["id"],))}
    for d in docs:
        if d["id"] in usados:
            continue
        if solo_efectivo and not (d["forma"] == "contado" and (d["medio"] or "efectivo") == "efectivo"):
            continue
        return d
    abort(400, "No hay una venta que sirva para esta trampa" + (" (debe ser de contado en efectivo)" if solo_efectivo else "") + ". Pida al aprendiz que haga más ventas.")


@app.post("/api/instructor/trampas")
@instructor_requerido
def api_trampa_poner():
    d = request.get_json(force=True)
    t, _ = _turno_instr(int(d.get("turno_id") or 0))
    if t["estado"] != "abierto":
        abort(400, "Las trampas se ponen con el turno abierto")
    tipo = d.get("tipo")
    if tipo not in TRAMPAS:
        abort(400, "Trampa no válida")
    con = db()
    eid = t["empresa_id"]
    original, efecto, doc_id = {}, {}, None
    if tipo == "duplicada":
        v = _venta_trampa(t, d.get("doc_id"), False)
        det = json.loads(v["detalle"] or "{}")
        cash = sum(val for m, val in _pagos_doc(v, det) if m == "efectivo")
        for k in ("billetes", "cambio_billetes", "redondeo", "recibido", "cambio"):  # la copia no trae dinero a la caja
            det.pop(k, None)
        cols = [c for c in v if c not in ("id",)]
        v2 = dict(v, numero=siguiente_numero(eid, "POS"), creado=ahora(), detalle=json.dumps(det, ensure_ascii=False))
        nid = con.execute(f"INSERT INTO documentos({','.join(cols)}) VALUES({','.join('?' * len(cols))})", [v2[c] for c in cols]).lastrowid
        for a in con.execute("SELECT * FROM asientos WHERE documento_id=?", (v["id"],)).fetchall():
            a = dict(a)
            a.pop("id")
            a["documento_id"] = nid
            con.execute(f"INSERT INTO asientos({','.join(a)}) VALUES({','.join('?' * len(a))})", list(a.values()))
        for it in det.get("items") or []:
            kx_salida(eid, it["producto_id"], nid, v2["fecha"], "Venta", f"{v2['numero']} (copia)", it["cantidad"])
        doc_id = nid
        original = {"copia_de": v["id"], "items": det.get("items") or []}
        efecto = {"sin_detalle": -cash}
        desc = f"{v2['numero']} es copia de {v['numero']} ({pesos(v['total']):,.0f})".replace(",", ".")
    elif tipo == "tarjeta":
        v = _venta_trampa(t, d.get("doc_id"), True)
        b = con.execute("SELECT * FROM bancos WHERE empresa_id=? ORDER BY id LIMIT 1", (eid,)).fetchone()
        if not b:
            abort(400, "Ese libro no tiene cuenta bancaria para la tarjeta")
        det = json.loads(v["detalle"] or "{}")
        lineas = rows(con.execute("SELECT id, cuenta, banco_id FROM asientos WHERE documento_id=?", (v["id"],)))
        original = {"medio": v["medio"], "banco_id": v["banco_id"], "detalle": v["detalle"], "referencia": v["referencia"],
                    "asiento_clave": v["asiento_clave"], "asientos": lineas}
        if det.get("billetes"):
            den = {}
            for k, n in det["billetes"].items():
                den[k] = den.get(k, 0) + n
            for k, n in (det.get("cambio_billetes") or {}).items():
                den[k] = den.get(k, 0) - n
            efecto = {"den": den}
        else:
            efecto = {"sin_detalle": v["total"]}
        for k in ("billetes", "cambio_billetes", "redondeo", "recibido", "cambio"):
            det.pop(k, None)
        con.execute("UPDATE documentos SET medio='tarjeta_debito', banco_id=?, detalle=?, referencia=? WHERE id=?",
                    (b["id"], json.dumps(det, ensure_ascii=False), (v["referencia"] or "").replace("Efectivo", "Tarjeta débito") or None, v["id"]))
        con.execute("UPDATE asientos SET cuenta=?, banco_id=? WHERE documento_id=? AND cuenta='110505' AND debito>0", (b["cuenta"], b["id"], v["id"]))
        if v["asiento_clave"]:
            cl = json.loads(v["asiento_clave"])
            for l in cl:
                if l.get("cuenta") == "110505" and (l.get("debito") or 0) > 0:
                    l["cuenta"], l["banco_id"] = b["cuenta"], b["id"]
            con.execute("UPDATE documentos SET asiento_clave=? WHERE id=?", (json.dumps(cl, ensure_ascii=False), v["id"]))
        doc_id = v["id"]
        desc = f"{v['numero']} ({pesos(v['total']):,.0f}) pasó de efectivo a tarjeta débito".replace(",", ".")
    elif tipo == "digitos":
        m = con.execute("SELECT * FROM pos_movimientos WHERE turno_id=? ORDER BY id DESC LIMIT 1", (t["id"],)).fetchone()
        usados = {json.loads(r["original"] or "{}").get("mov_id") for r in con.execute("SELECT original FROM pos_trampas WHERE turno_id=? AND tipo='digitos'", (t["id"],))}
        if m and m["id"] not in usados and _invertir(m["valor"]):
            nuevo = _invertir(m["valor"])
            con.execute("UPDATE pos_movimientos SET valor=? WHERE id=?", (nuevo, m["id"]))
            original = {"mov_id": m["id"], "valor": m["valor"]}
            efecto = {("retiros" if m["tipo"] == "retiro" else "ingresos"): (m["valor"] - nuevo) * (1 if m["tipo"] == "retiro" else 1)}
            desc = f"{'Retiro' if m['tipo'] == 'retiro' else 'Ingreso'} de {pesos(m['valor']):,.0f} quedó por {nuevo:,.0f}".replace(",", ".")
        else:
            if "base" in usados:
                abort(400, "Ya invirtió los dígitos de la base de este turno")
            nuevo = _invertir(t["base"] or 0)
            if not nuevo:
                abort(400, "No hay un valor al que se le puedan invertir los dígitos (haga que registre un retiro o ingreso de efectivo)")
            con.execute("UPDATE pos_turnos SET base=? WHERE id=?", (nuevo, t["id"]))
            original = {"mov_id": "base", "valor": t["base"]}
            efecto = {"base": (t["base"] or 0) - nuevo}
            desc = f"Base inicial de {pesos(t['base']):,.0f} quedó por {nuevo:,.0f}".replace(",", ".")
    else:  # billete falso: un billete grande de la caja no vale nada
        caj = cajon_turno(t)
        k = next((x for x in ("b50000", "b20000", "b100000", "b10000") if caj.get(x)), None)
        if not k:
            abort(400, "La caja no tiene billetes grandes")
        efecto = {"den": {k: -1}}
        desc = f"Billete falso de {int(k[1:]):,}: no cuenta".replace(",", ".")
    tid_ = con.execute("INSERT INTO pos_trampas(turno_id,empresa_id,usuario_id,tipo,descripcion,doc_id,original,efecto,instructor_id,creado) VALUES(?,?,?,?,?,?,?,?,?,?)",
                       (t["id"], eid, t["usuario_id"], tipo, desc, doc_id, json.dumps(original, ensure_ascii=False), json.dumps(efecto), g.u["id"], ahora())).lastrowid
    con.commit()
    return jsonify({"ok": True, "id": tid_, "descripcion": desc})


@app.post("/api/instructor/trampas/<int:xid>/deshacer")
@instructor_requerido
def api_trampa_deshacer(xid):
    con = db()
    tr = con.execute("SELECT * FROM pos_trampas WHERE id=?", (xid,)).fetchone()
    if not tr:
        abort(404, "Trampa no encontrada")
    _turno_instr(tr["turno_id"])  # que sea de esta ficha
    o = json.loads(tr["original"] or "{}")
    if tr["tipo"] == "duplicada" and tr["doc_id"]:
        dd = con.execute("SELECT empresa_id FROM documentos WHERE id=?", (tr["doc_id"],)).fetchone()
        if dd:
            kx_revertir_doc(dd["empresa_id"], tr["doc_id"], hoy(), "Trampa deshecha")
        con.execute("DELETE FROM asientos WHERE documento_id=?", (tr["doc_id"],))
        con.execute("DELETE FROM documentos WHERE id=?", (tr["doc_id"],))
    elif tr["tipo"] == "tarjeta" and tr["doc_id"]:
        con.execute("UPDATE documentos SET medio=?, banco_id=?, detalle=?, referencia=?, asiento_clave=? WHERE id=?",
                    (o.get("medio"), o.get("banco_id"), o.get("detalle"), o.get("referencia"), o.get("asiento_clave"), tr["doc_id"]))
        for l in o.get("asientos") or []:
            con.execute("UPDATE asientos SET cuenta=?, banco_id=? WHERE id=?", (l["cuenta"], l["banco_id"], l["id"]))
    elif tr["tipo"] == "digitos":
        if o.get("mov_id") == "base":
            con.execute("UPDATE pos_turnos SET base=? WHERE id=?", (o["valor"], tr["turno_id"]))
        elif o.get("mov_id"):
            con.execute("UPDATE pos_movimientos SET valor=? WHERE id=?", (o["valor"], o["mov_id"]))
    con.execute("DELETE FROM pos_trampas WHERE id=?", (xid,))
    con.commit()
    return jsonify({"ok": True})


@app.get("/api/instructor/trampas")
@instructor_requerido
def api_trampas_lista():
    L = _libros_ficha()
    out = []
    for r in rows(db().execute("SELECT x.*, t.estado t_estado, t.diferencia t_diferencia FROM pos_trampas x LEFT JOIN pos_turnos t ON t.id=x.turno_id ORDER BY x.id DESC")):
        if r["empresa_id"] not in L:
            continue
        gp, prac = L[r["empresa_id"]]
        r.update(empresa=gp["nombre"], practica=prac, aprendiz=_nombre_u(r["usuario_id"])[0], nombre=TRAMPAS.get(r["tipo"], r["tipo"]))
        r.pop("original", None)
        r.pop("efecto", None)
        out.append(r)
    return jsonify({"trampas": out})


@app.get("/api/instructor/arqueo_caja/hechos")
@instructor_requerido
def api_arq_instr_hechos():
    L = _libros_ficha()
    out = []
    for a in rows(db().execute("SELECT a.*, t.estado t_estado, t.fecha t_fecha, t.cerrado t_cerrado, t.esperado t_esperado, t.real t_real, t.diferencia t_diferencia "
                               "FROM pos_arqueos_instr a LEFT JOIN pos_turnos t ON t.id=a.turno_id ORDER BY a.id DESC LIMIT 500")):
        if a["empresa_id"] not in L:
            continue
        gp, prac = L[a["empresa_id"]]
        a["empresa"], a["practica"], a["aprendiz"] = gp["nombre"], prac, _nombre_u(a["usuario_id"])[0]
        a["conteo"] = json.loads(a["conteo"] or "{}")
        a.pop("resumen", None)
        out.append(a)
    return jsonify({"arqueos": out})


@app.delete("/api/instructor/arqueo_caja/<int:aid>")
@instructor_requerido
def api_arq_instr_borrar(aid):
    db().execute("DELETE FROM pos_arqueos_instr WHERE id=?", (aid,))
    db().commit()
    return jsonify({"ok": True})


@app.get("/api/pos/turnos")
@login_requerido
def api_pos_turnos():
    e = empresa_actual()
    exige("pos")
    ts = rows(db().execute("SELECT * FROM pos_turnos WHERE empresa_id=? ORDER BY id DESC LIMIT 300", (e["id"],)))
    out = []
    for t in ts:
        j = _turno_json(t, con_resumen=(t["estado"] == "abierto"))
        r = j.get("resumen") or {}
        j["total_ventas"] = r.get("total_ventas", 0)
        j["n_ventas"] = r.get("n_ventas", 0)
        if t["estado"] == "abierto":
            j["esperado"] = r.get("esperado")
        j.pop("resumen", None)
        out.append(j)
    return jsonify(out)


@app.get("/api/pos/turnos/<int:tid>")
@login_requerido
def api_pos_turno_ver(tid):
    e = empresa_actual()
    exige("pos")
    t = db().execute("SELECT * FROM pos_turnos WHERE id=? AND empresa_id=?", (tid, e["id"])).fetchone()
    if not t:
        abort(404, "Turno no encontrado")
    return jsonify(_turno_json(dict(t)))


@app.get("/api/pos/categorias")
@login_requerido
def api_pos_categorias():
    e = empresa_actual()
    return jsonify([r[0] for r in db().execute("SELECT DISTINCT categoria FROM productos WHERE empresa_id=? AND COALESCE(categoria,'')<>'' ORDER BY categoria", (e["id"],))])


@app.put("/api/productos/<int:pid>/categoria")
@login_requerido
def api_producto_categoria(pid):
    e = empresa_actual()
    exige("maestros")
    d = request.get_json(force=True)
    db().execute("UPDATE productos SET categoria=? WHERE id=? AND empresa_id=?", ((d.get("categoria") or "").strip()[:40] or None, pid, e["id"]))
    db().commit()
    return jsonify({"ok": True})



# ================================================================ imagen de cada producto (se ve en las tarjetas del POS)
# Se guarda como data URL (achicada en el navegador) en productos.imagen; así se copia sola a los libros de cada aprendiz.
# A las listas (maestros, inventario) no se manda la imagen sino «img» (una versión corta) y se pide aparte.
def init_img_db():
    con = sqlite3.connect(DB)
    if "imagen" not in {r[1] for r in con.execute("PRAGMA table_info(productos)")}:
        con.execute("ALTER TABLE productos ADD COLUMN imagen TEXT")
    con.commit()
    con.close()


init_img_db()


# Carga única de imágenes para productos que ya existen: se sube imagenes_productos.json junto a la app
# ([{"palabras": ["resma"], "imagen": data URL}]) y se recarga. Solo pone imagen a productos SIN imagen cuyo nombre
# contenga alguna de las palabras (sin tildes ni mayúsculas). Luego renombra el archivo a .aplicado (con el resumen).
def _cargar_imagenes_iniciales():
    import unicodedata
    ruta = os.path.join(AQUI, "imagenes_productos.json")
    if not os.path.exists(ruta):
        return
    norm = lambda t: " ".join(unicodedata.normalize("NFKD", t or "").encode("ascii", "ignore").decode().lower().split())
    try:
        with open(ruta, encoding="utf-8") as f:
            reglas = json.load(f)
        con = sqlite3.connect(DB)
        hechos = []
        for pid, nombre in con.execute("SELECT id, nombre FROM productos WHERE imagen IS NULL OR imagen=''").fetchall():
            n = norm(nombre)
            for r in reglas:
                if any(norm(p) in n for p in r["palabras"]):
                    con.execute("UPDATE productos SET imagen=? WHERE id=?", (r["imagen"], pid))
                    hechos.append(f"{pid}\t{nombre}\t{r['palabras'][0]}")
                    break
        con.commit()
        con.close()
        with open(ruta + ".aplicado.txt", "w", encoding="utf-8") as f:
            f.write("\n".join(hechos))
        os.replace(ruta, ruta + ".aplicado")
    except Exception:
        app.logger.exception("imagenes iniciales")


_cargar_imagenes_iniciales()


def sin_imagen(lista):
    import zlib
    for p in lista:
        im = p.pop("imagen", None)
        p["img"] = format(zlib.crc32(im.encode()), "x") if im else ""
    return lista


@app.get("/api/productos/<int:pid>/imagen")
@login_requerido
def api_producto_imagen(pid):
    import base64
    e = empresa_actual()
    r = db().execute("SELECT imagen FROM productos WHERE id=? AND empresa_id=?", (pid, e["id"])).fetchone()
    if not r or not r["imagen"]:
        abort(404, "Sin imagen")
    m = re.match(r"^data:(image/(?:png|jpeg|webp|gif));base64,(.+)$", r["imagen"], re.S)
    if not m:
        abort(404, "Sin imagen")
    resp = Response(base64.b64decode(m.group(2)), mimetype=m.group(1))
    resp.headers["Cache-Control"] = "private, max-age=31536000"
    return resp


@app.put("/api/productos/<int:pid>/imagen")
@login_requerido
def api_producto_imagen_poner(pid):
    e = empresa_actual()
    exige("maestros")
    d = request.get_json(force=True) or {}
    im = (d.get("imagen") or "").strip()
    if im and not re.match(r"^data:image/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=\s]+$", im):
        abort(400, "La imagen debe ser PNG, JPG o WEBP")
    if len(im) > 600000:
        abort(400, "La imagen es muy pesada. Use una más pequeña.")
    if not db().execute("SELECT 1 FROM productos WHERE id=? AND empresa_id=?", (pid, e["id"])).fetchone():
        abort(404, "Producto no encontrado")
    db().execute("UPDATE productos SET imagen=? WHERE id=? AND empresa_id=?", (im or None, pid, e["id"]))
    db().commit()
    return jsonify({"ok": True, "img": sin_imagen([{"imagen": im or None}])[0]["img"]})


def registrar_venta(eid, tipo, d, uid):
    fecha = fecha_ok(d.get("fecha") or hoy())
    if tipo == "POS" and not d.get("tercero_id"):
        t = db().execute("SELECT id FROM terceros WHERE empresa_id=? AND doc='222222222222'", (eid,)).fetchone()
        d["tercero_id"] = t["id"] if t else None
    t = tercero_ok(eid, d.get("tercero_id"))
    items, subtotal, iva = _items_venta(eid, d.get("items"))
    forma = "credito" if (tipo in ("FV", "POS") and d.get("forma") == "credito") else "contado"
    if tipo == "POS" and forma == "credito" and (t.get("doc") or "") == "222222222222":
        abort(400, "A consumidor final no se le vende a crédito. Escoja o cree el cliente con su documento.")
    ret_pct = num(d.get("retencion_pct"))
    ret = pesos(subtotal * ret_pct / 100) if ret_pct else 0
    total = subtotal + iva
    banco_id, medio = None, d.get("medio") or "efectivo"
    lineas = []
    if forma == "credito":
        lineas.append(dict(cuenta="130505", concepto=f"Venta a crédito {t['nombre']}", debito=total - ret))
    elif tipo == "POS" and d.get("pagos"):
        pl, medio, banco_id = pos_lineas_pagos(eid, d, total - ret, t["nombre"])
        lineas += pl
    else:
        cta, banco_id = cuenta_medio(eid, medio, d.get("banco_id"))
        lineas.append(dict(cuenta=cta, banco_id=banco_id, concepto=f"Venta de contado {t['nombre']}", debito=total - ret))
    if ret:
        lineas.append(dict(cuenta="135515", concepto=f"Retención en la fuente {ret_pct:g}% que nos practicaron", debito=ret))
    lineas.append(dict(cuenta=CT["ventas"], concepto="Venta de mercancías", credito=subtotal))
    if iva:
        lineas.append(dict(cuenta=CT["iva_gen"], concepto="IVA generado", credito=iva))
    cab = dict(tercero_id=t["id"], forma=forma, medio=medio if forma == "contado" else None, banco_id=banco_id,
               subtotal=subtotal, iva=iva, retencion=ret, total=total, detalle=items)
    # el documento se crea primero (sin costo) para que el kárdex lo referencie; luego se agrega el costo
    lineas_tmp = list(lineas)
    did, numero = crear_documento(eid, tipo, fecha, lineas_tmp, uid, cab, d.get("observaciones"), d.get("referencia"))
    costo_total = 0
    for it in items:
        c, consumo = kx_salida(eid, it["producto_id"], did, fecha, "Venta", f"{numero} {t['nombre']}", it["cantidad"])
        it["costo"] = c
        it["costo_unit"] = c / it["cantidad"]
        it["consumo"] = consumo
        costo_total += c
        db().execute("INSERT INTO asientos(documento_id,empresa_id,fecha,cuenta,tercero_id,concepto,debito,credito) VALUES(?,?,?,?,?,?,?,?)",
                     (did, eid, fecha, CT["costo_venta"], t["id"], f"Costo de {it['nombre']}", c, 0))
        db().execute("INSERT INTO asientos(documento_id,empresa_id,fecha,cuenta,tercero_id,concepto,debito,credito) VALUES(?,?,?,?,?,?,?,?)",
                     (did, eid, fecha, "143505", t["id"], f"Salida de {it['nombre']}", 0, c))
    det = items if tipo == "FV" else pos_detalle(d, items, total, forma, medio)
    db().execute("UPDATE documentos SET detalle=? WHERE id=?", (json.dumps(det, ensure_ascii=False), did))
    return did, numero


def registrar_compra(eid, d, uid):
    fecha = fecha_ok(d.get("fecha") or hoy())
    t = tercero_ok(eid, d.get("tercero_id"))
    con = db()
    items, subtotal, iva, lineas, kx = [], 0, 0, [], []
    for it in d.get("items") or []:
        cant = num(it.get("cantidad"), 1)
        precio = pesos(it.get("precio"))
        if precio <= 0:
            continue
        clase = it.get("clase") or ("mercancia" if it.get("producto_id") else "cuenta")
        bruto = pesos((cant if clase != "flete" else 1) * precio)
        desc_pct = num(it.get("descuento"))
        desc = pesos(bruto * desc_pct / 100) if desc_pct else 0
        base = bruto - desc
        piva = num(it.get("iva"), 0)
        v_iva = pesos(base * piva / 100)
        if clase in ("mercancia", "flete"):
            p = producto_de(eid, it.get("producto_id"))
            if clase == "mercancia":
                if cant <= 0:
                    abort(400, "Cantidad inválida")
                desc_t = f"Compra de {p['nombre']}"
            else:
                desc_t = f"Flete / costo adicional de {p['nombre']}"
                cant = 0
            cta = "143505"
            items.append({"producto_id": p["id"], "nombre": desc_t if clase == "flete" else p["nombre"], "clase": clase, "cantidad": cant,
                          "precio": precio, "bruto": bruto, "descuento_pct": desc_pct, "descuento": desc, "iva_pct": piva,
                          "base": base, "iva": v_iva, "cuenta": cta})
            kx.append((p["id"], clase, cant, base, p["nombre"]))
        else:
            cta = re.sub(r"\D", "", it.get("cuenta") or "")
            if not asegurar_cuenta(con, eid, cta):
                abort(400, "Escoja la cuenta del gasto")
            desc_t = (it.get("descripcion") or "Compra").strip()
            items.append({"descripcion": desc_t, "clase": "cuenta", "cantidad": cant, "precio": precio, "bruto": bruto, "descuento_pct": desc_pct,
                          "descuento": desc, "iva_pct": piva, "base": base, "iva": v_iva, "cuenta": cta})
        lineas.append(dict(cuenta=cta, concepto=desc_t + (f" (descuento {desc_pct:g}%)" if desc else ""), debito=base))
        subtotal += base
        iva += v_iva
    if not items:
        abort(400, "Agregue al menos una línea con valor")
    if iva:
        lineas.append(dict(cuenta=CT["iva_desc"], concepto="IVA descontable", debito=iva))
    ret_pct = num(d.get("retencion_pct"))
    ret = pesos(subtotal * ret_pct / 100) if ret_pct else 0
    total = subtotal + iva
    forma = "credito" if d.get("forma") == "credito" else "contado"
    banco_id, medio = None, d.get("medio") or "banco"
    if ret:
        lineas.append(dict(cuenta="236540", concepto=f"Retención en la fuente {ret_pct:g}%", credito=ret))
    if forma == "credito":
        lineas.append(dict(cuenta="220505", concepto=f"Compra a crédito {t['nombre']}", credito=total - ret))
    else:
        cta, banco_id = cuenta_medio(eid, medio, d.get("banco_id"))
        lineas.append(dict(cuenta=cta, banco_id=banco_id, concepto=f"Pago de contado a {t['nombre']}", credito=total - ret))
    cab = dict(tercero_id=t["id"], forma=forma, medio=medio if forma == "contado" else None, banco_id=banco_id,
               subtotal=subtotal, iva=iva, retencion=ret, total=total, detalle=items)
    for it in items:
        it["retencion_pct"] = ret_pct
    did, numero = crear_documento(eid, "FC", fecha, lineas, uid, cab, d.get("observaciones"), (d.get("referencia") or "").strip())
    for pid, clase, cant, base, nom in kx:
        kx_entrada(eid, pid, did, fecha, "Compra" if clase == "mercancia" else "Flete", f"{numero} {t['nombre']}", cant, base)
    return did, numero


def registrar_cobro_pago(eid, tipo, d, uid):
    """RC: cobro a cliente. CE: pago a proveedor o gasto directo."""
    fecha = fecha_ok(d.get("fecha") or hoy())
    t = tercero_ok(eid, d.get("tercero_id"))
    valor = pesos(d.get("valor"))
    if valor <= 0:
        abort(400, "Escriba el valor")
    medio = d.get("medio") or "banco"
    cta_medio, banco_id = cuenta_medio(eid, medio, d.get("banco_id"))
    aplica = d.get("aplica_a") or None
    ref = (d.get("referencia") or "").strip()
    if tipo == "CE" and medio == "banco" and d.get("cheque"):
        ref = ref if ref.upper().startswith("CH") else f"CH-{ref}" if ref else "CH"
    con = db()
    if aplica:
        f = con.execute("SELECT * FROM documentos WHERE id=? AND empresa_id=?", (aplica, eid)).fetchone()
        esperado = ("FV", "POS", "NDV", "VA") if tipo == "RC" else ("FC", "DS", "NDC", "AF")
        if not f or f["tipo"] not in esperado:
            abort(400, "Factura no encontrada")
        pend = saldo_pendiente(f["id"])
        if valor > pend + 0.5:
            abort(400, f"El valor supera el saldo pendiente de {f['numero']} ({cop(pend)})")
        contra = "130505" if tipo == "RC" else "220505"
        concepto = f"{'Abono' if valor < pend else 'Pago'} {f['numero']}"
    else:
        contra = re.sub(r"\D", "", d.get("cuenta") or "")
        if not asegurar_cuenta(con, eid, contra):
            abort(400, "Escoja la factura o la cuenta contable")
        concepto = (d.get("concepto") or "").strip() or ("Ingreso" if tipo == "RC" else "Pago")
    if tipo == "RC":
        lineas = [dict(cuenta=cta_medio, banco_id=banco_id, concepto=f"{concepto} - {t['nombre']}", debito=valor),
                  dict(cuenta=contra, concepto=concepto, credito=valor)]
    else:
        lineas = [dict(cuenta=contra, concepto=concepto, debito=valor),
                  dict(cuenta=cta_medio, banco_id=banco_id, concepto=f"{concepto} - {t['nombre']}", credito=valor)]
    cab = dict(tercero_id=t["id"], medio=medio, banco_id=banco_id, total=valor, aplica_a=aplica)
    return crear_documento(eid, tipo, fecha, lineas, uid, cab, d.get("observaciones"), ref)


def registrar_traslado(eid, d, uid):
    fecha = fecha_ok(d.get("fecha") or hoy())
    valor = pesos(d.get("valor"))
    if valor <= 0:
        abort(400, "Escriba el valor")
    o_cta, o_b = cuenta_medio(eid, d.get("origen") or "efectivo", d.get("origen_banco"))
    d_cta, d_b = cuenta_medio(eid, d.get("destino") or "banco", d.get("destino_banco"))
    if (o_cta, o_b) == (d_cta, d_b):
        abort(400, "El origen y el destino son iguales")
    desc = (d.get("concepto") or "").strip() or "Consignación del efectivo de caja"
    lineas = [dict(cuenta=d_cta, banco_id=d_b, concepto=desc, debito=valor),
              dict(cuenta=o_cta, banco_id=o_b, concepto=desc, credito=valor)]
    return crear_documento(eid, "CONS", fecha, lineas, uid, dict(total=valor, banco_id=d_b or o_b, medio=d.get("origen")),
                           d.get("observaciones"), (d.get("referencia") or "").strip())


def registrar_comprobante(eid, d, uid):
    fecha = fecha_ok(d.get("fecha") or hoy())
    con = db()
    lineas = []
    for l in d.get("lineas") or []:
        cta = (l.get("cuenta") or "").strip()
        banco_id = None
        if cta.startswith("banco:"):
            b = con.execute("SELECT * FROM bancos WHERE id=? AND empresa_id=?", (int(cta[6:]), eid)).fetchone()
            if not b:
                abort(400, "Banco no encontrado")
            cta, banco_id = b["cuenta"], b["id"]
        if not cta:
            continue
        if not asegurar_cuenta(con, eid, cta):
            abort(400, f"La cuenta {cta} no está en el plan de cuentas")
        lineas.append(dict(cuenta=cta, banco_id=banco_id, concepto=l.get("concepto") or d.get("concepto") or "",
                           debito=pesos(l.get("debito")), credito=pesos(l.get("credito")), tercero_id=l.get("tercero_id") or None))
    tot = sum(l["debito"] for l in lineas)
    return crear_documento(eid, "CC", fecha, lineas, uid, dict(total=tot), d.get("observaciones") or d.get("concepto"),
                           (d.get("referencia") or "").strip())




PERMISO_DOC = {"FV": "ventas", "POS": "pos", "FC": "compras", "RC": "cobros", "CE": "pagos", "CONS": "traslados", "CC": "contab",
               "NCV": "ventas", "NCC": "compras", "AJ": "inventario"}


@app.post("/api/documentos/<tipo>")
@login_requerido
def api_crear_doc(tipo):
    tipo = tipo.upper()
    if tipo not in PERMISO_DOC:
        abort(404)
    e = empresa_actual()
    exige(PERMISO_DOC[tipo])
    d = request.get_json(force=True)
    uid = g.u["id"]
    turno = turno_abierto(e["id"], uid) if tipo in ("POS", "NCV") else None
    if tipo == "POS":
        if not turno:
            abort(400, "Abra el turno de caja antes de vender en el POS")
        d["fecha"] = turno["fecha"]
    if tipo in ("FV", "POS"):
        did, numero = registrar_venta(e["id"], tipo, d, uid)
    elif tipo == "FC":
        did, numero = registrar_compra(e["id"], d, uid)
    elif tipo in ("RC", "CE"):
        did, numero = registrar_cobro_pago(e["id"], tipo, d, uid)
    elif tipo == "CONS":
        did, numero = registrar_traslado(e["id"], d, uid)
    elif tipo in ("NCV", "NCC"):
        did, numero = registrar_devolucion(e["id"], tipo, d, uid)
    elif tipo == "AJ":
        did, numero = registrar_ajuste(e["id"], d, uid)
    else:
        did, numero = registrar_comprobante(e["id"], d, uid)
    if turno and (tipo == "POS" or (tipo == "NCV" and d.get("en_turno", True))):
        db().execute("UPDATE documentos SET turno_id=? WHERE id=?", (turno["id"], did))
    db().commit()
    return jsonify({"ok": True, "id": did, "numero": numero})


@app.get("/api/documentos")
@login_requerido
def api_documentos():
    e = empresa_actual()
    tipos = [t.strip().upper() for t in (request.args.get("tipo") or "").split(",") if t.strip()]
    q = ("SELECT d.*, t.nombre tercero, t.doc tercero_doc, u.nombre usuario, b.nombre banco FROM documentos d "
         "LEFT JOIN terceros t ON t.id=d.tercero_id LEFT JOIN users u ON u.id=d.usuario_id LEFT JOIN bancos b ON b.id=d.banco_id "
         "WHERE d.empresa_id=?")
    args = [e["id"]]
    if tipos:
        q += " AND d.tipo IN (%s)" % ",".join("?" * len(tipos))
        args += tipos
    q += " ORDER BY d.fecha DESC, d.id DESC LIMIT 500"
    out = rows(db().execute(q, args))
    for d in out:
        d["detalle"] = json.loads(d["detalle"] or "[]")
        d.pop("asiento_clave", None)
        d.pop("asiento_aprendiz", None)
        if d["forma"] == "credito":
            d["pendiente"] = saldo_pendiente(d["id"])
    return jsonify(out)


@app.get("/api/documentos/<int:did>")
@login_requerido
def api_documento(did):
    e = empresa_actual()
    con = db()
    d = con.execute("SELECT d.*, t.nombre tercero, t.doc tercero_doc, t.direccion tercero_dir, t.telefono tercero_tel, t.correo tercero_correo, u.nombre usuario, b.nombre banco, b.numero banco_numero "
                    "FROM documentos d LEFT JOIN terceros t ON t.id=d.tercero_id LEFT JOIN users u ON u.id=d.usuario_id "
                    "LEFT JOIN bancos b ON b.id=d.banco_id WHERE d.id=? AND d.empresa_id=?", (did, e["id"])).fetchone()
    if not d:
        abort(404)
    d = dict(d)
    d["detalle"] = json.loads(d["detalle"] or "[]")
    d["asientos"] = rows(con.execute("SELECT a.*, c.nombre cuenta_nombre, b.nombre banco FROM asientos a LEFT JOIN cuentas c ON c.empresa_id=a.empresa_id AND c.codigo=a.cuenta "
                                     "LEFT JOIN bancos b ON b.id=a.banco_id WHERE documento_id=? ORDER BY a.id", (did,)))
    if d["aplica_a"]:
        f = con.execute("SELECT numero FROM documentos WHERE id=?", (d["aplica_a"],)).fetchone()
        d["aplica_numero"] = f["numero"] if f else None
    if d["forma"] == "credito":
        d["pendiente"] = saldo_pendiente(did)
        d["abonos"] = rows(con.execute("SELECT id,numero,fecha,total FROM documentos WHERE aplica_a=? AND estado='activo'", (did,)))
    try:
        d["asiento_aprendiz"] = json.loads(d.get("asiento_aprendiz") or "null")
    except Exception:
        d["asiento_aprendiz"] = None
    clave = json.loads(d.pop("asiento_clave", None) or "[]")
    if d.get("asiento_estado") == "pendiente":
        d["asiento_pendiente"] = True
        if puede_corregir():
            nombres = {r["codigo"]: r["nombre"] for r in con.execute("SELECT codigo, nombre FROM cuentas WHERE empresa_id=?", (e["id"],))}
            bn = {r["id"]: r["nombre"] for r in con.execute("SELECT id, nombre FROM bancos WHERE empresa_id=?", (e["id"],))}
            d["asiento_clave"] = [dict(l, cuenta_nombre=nombres.get(l["cuenta"], ""), banco=bn.get(l.get("banco_id"))) for l in clave]
    if d["tipo"] in ("FV", "POS"):  # código único simulado (taller de práctica)
        import hashlib
        d["cufe"] = hashlib.sha384(f'{d["numero"]}|{d["fecha"]}|{d["total"]}|{e.get("nit")}|{d.get("tercero_doc")}|{d["id"]}|{d.get("creado")}'.encode()).hexdigest()
    d["empresa"] = e
    return jsonify(d)


@app.post("/api/documentos/<int:did>/anular")
@login_requerido
def api_anular(did):
    e = empresa_actual()
    eid = e["id"]
    if not ({"contab", "instructor"} & permisos(g.u)):
        abort(403, "Solo el contador, el administrador o el instructor pueden anular")
    con = db()
    d = con.execute("SELECT * FROM documentos WHERE id=? AND empresa_id=?", (did, eid)).fetchone()
    if not d or d["estado"] != "activo":
        abort(404)
    if con.execute("SELECT COUNT(*) FROM documentos WHERE aplica_a=? AND estado='activo'", (did,)).fetchone()[0]:
        return err("Primero anule los recibos, egresos o devoluciones que se aplican a esta factura")
    r = _anular_efectos(eid, did, d)
    if r is not None:
        return r
    con.execute("UPDATE documentos SET estado='anulado', observaciones=COALESCE(observaciones,'') || ? WHERE id=?",
                (_marca_correccion("Anulado") if corrigiendo() else f" [Anulado por {g.u['nombre']} el {ahora()}]", did))
    con.commit()
    return jsonify({"ok": True})


def _anular_efectos(eid, did, d):
    """Reversa kárdex, deterioro y activos fijos de un documento. Devuelve una respuesta de error o None."""
    con = db()
    det = json.loads(d["detalle"] or "[]")
    motivo = f"Anulación {d['numero']}"
    # inventario
    kx_revertir_doc(eid, did, hoy(), motivo)
    if d["tipo"] == "AJ" and isinstance(det, dict) and det.get("clase") == "vnr":
        con.execute("UPDATE productos SET deterioro=? WHERE id=?", (det["anterior"], det["producto_id"]))
    # activos fijos
    if d["tipo"] == "AF":
        a = con.execute("SELECT * FROM activos WHERE documento_id=?", (did,)).fetchone()
        if a:
            if con.execute("SELECT COUNT(*) FROM depreciaciones dp JOIN documentos x ON x.id=dp.documento_id WHERE dp.activo_id=? AND x.estado='activo'", (a["id"],)).fetchone()[0] \
                    or con.execute("SELECT COUNT(*) FROM novedades n JOIN documentos x ON x.id=n.documento_id WHERE n.activo_id=? AND x.estado='activo' AND n.tipo!='alta'", (a["id"],)).fetchone()[0]:
                return err("Este activo ya tiene depreciaciones o novedades: anúlelas primero")
            con.execute("UPDATE activos SET estado='anulado' WHERE id=?", (a["id"],))
    if d["tipo"] == "DEP":
        con.execute("DELETE FROM depreciaciones WHERE documento_id=?", (did,))
    if d["tipo"] == "NOV" and isinstance(det, dict) and det.get("activo_id"):
        a = con.execute("SELECT * FROM activos WHERE id=?", (det["activo_id"],)).fetchone()
        posteriores = con.execute("SELECT COUNT(*) FROM depreciaciones dp JOIN documentos x ON x.id=dp.documento_id WHERE dp.activo_id=? AND x.estado='activo' AND x.id>?",
                                  (det["activo_id"], did)).fetchone()[0]
        if posteriores and det.get("tipo") in ("mejora", "estimacion"):
            return err("Después de esta novedad ya se registró depreciación: anule primero esas depreciaciones")
        pv = det.get("previo") or {}
        if a and pv:
            con.execute("UPDATE activos SET costo=?, re_desde=?, re_base=?, re_residual=?, re_vida=? WHERE id=?",
                        (pv["costo"], pv["re_desde"], pv["re_base"], pv["re_residual"], pv["re_vida"], a["id"]))
    if d["tipo"] == "VA" and isinstance(det, dict) and det.get("activo_id"):
        con.execute("UPDATE activos SET estado='activo' WHERE id=?", (det["activo_id"],))
    return None


def _hay_tabla(t):
    return bool(db().execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?", (t,)).fetchone())

def _revertir_inventario(con, d):
    """Programa único: reversa el kárdex (y activos fijos) del documento con movimientos contrarios."""
    d = dict(d)
    r = _anular_efectos(d["empresa_id"], d["id"], d)
    if r is not None:
        abort(r)


# ================================================================ modo corrección del instructor
# El instructor entra a la cuenta de un aprendiz (ve y hace exactamente lo que ve el aprendiz) y puede
# además editar o eliminar documentos. Un botón lo devuelve a su cuenta.
@app.post("/api/instructor/entrar_como/<int:uid>")
@instructor_requerido
def api_entrar_como(uid):
    a = db().execute("SELECT * FROM users WHERE id=? AND role!='instructor'", (uid,)).fetchone()
    if not a:
        abort(404, "Aprendiz no encontrado")
    if not a["activo"]:
        return err("Este aprendiz está desactivado. Actívelo primero en Usuarios.")
    if not a["empresa_id"]:
        return err("Este aprendiz todavía no tiene empresa. Asígnele una primero.")
    previo = {k: session.get(k) for k in ("empresa_id", "practica", "ficha_id")}
    yo = g.u["id"]
    session.clear()
    session.permanent = True
    session["uid"] = a["id"]
    session["corrige_uid"] = yo
    session["corrige_prev"] = previo
    return jsonify({"ok": True, "nombre": a["nombre"] or a["username"]})


@app.post("/api/corregir/salir")
def api_corregir_salir():
    yo = session.get("corrige_uid")
    if not yo:
        return jsonify({"ok": True})
    previo = session.get("corrige_prev") or {}
    aprendiz = session.get("uid")
    session.clear()
    r = db().execute("SELECT id FROM users WHERE id=? AND role='instructor' AND activo=1", (yo,)).fetchone()
    if r:
        session.permanent = True
        session["uid"] = yo
        for k, v in previo.items():
            if v:
                session[k] = v
    return jsonify({"ok": True, "aprendiz": aprendiz})


def _doc_para_corregir(did):
    e = empresa_actual()
    if not puede_corregir():
        abort(403, "Solo el instructor puede editar o eliminar documentos")
    d = db().execute("SELECT * FROM documentos WHERE id=? AND empresa_id=?", (did, e["id"])).fetchone()
    if not d:
        abort(404, "Documento no encontrado")
    return e, dict(d)


def _marca_correccion(accion):
    quien = corrector_nombre() or g.u["nombre"] or g.u["username"]
    return f" [{accion} por el instructor {quien} el {ahora()}]"


@app.put("/api/documentos/<int:did>")
@login_requerido
def api_editar_doc(did):
    """Corrige un documento: fecha, tercero, referencia, observaciones, valor y las líneas del asiento."""
    e, doc = _doc_para_corregir(did)
    d = request.get_json(force=True)
    con = db()
    fecha = fecha_ok(d.get("fecha") or doc["fecha"])
    tid = d.get("tercero_id") or None
    if tid and not con.execute("SELECT 1 FROM terceros WHERE id=? AND empresa_id=?", (tid, e["id"])).fetchone():
        return err("Tercero no encontrado")
    bancos = {}
    for b in con.execute("SELECT id, cuenta FROM bancos WHERE empresa_id=? ORDER BY id", (e["id"],)):
        bancos.setdefault(b["cuenta"], b["id"])
    ids_bancos = {r["id"] for r in con.execute("SELECT id FROM bancos WHERE empresa_id=?", (e["id"],))}
    lineas = []
    for l in d.get("lineas") or []:
        cta = str(l.get("cuenta") or "").strip()
        deb, cre = pesos(l.get("debito")), pesos(l.get("credito"))
        if not cta and not deb and not cre:
            continue
        if not asegurar_cuenta(con, e["id"], cta):
            return err(f"La cuenta {cta or '(vacía)'} no está en el plan de cuentas")
        if not deb and not cre:
            continue
        bid = l.get("banco_id") or None
        bid = int(bid) if bid and int(bid) in ids_bancos else bancos.get(cta)
        lt = l.get("tercero_id") or None
        lineas.append((cta, bid, lt, (l.get("concepto") or "")[:200], deb, cre, l.get("ext_ref")))
    if not lineas:
        return err("El asiento no tiene valores")
    td, tc = sum(x[4] for x in lineas), sum(x[5] for x in lineas)
    if round(td) != round(tc):
        return err(f"El asiento no cuadra: débitos {td:,.0f} y créditos {tc:,.0f}".replace(",", "."))
    total = pesos(d.get("total")) if d.get("total") not in (None, "") else doc["total"]
    obs = (d.get("observaciones") if "observaciones" in d else doc["observaciones"]) or ""
    con.execute("UPDATE documentos SET fecha=?, tercero_id=?, referencia=?, observaciones=?, total=? WHERE id=?",
                (fecha, tid, (d.get("referencia") if "referencia" in d else doc["referencia"]), obs.strip() + _marca_correccion("Corregido"), total, did))
    con.execute("DELETE FROM asientos WHERE documento_id=?", (did,))
    con.execute("UPDATE documentos SET asiento_estado='instructor' WHERE id=? AND asiento_estado='pendiente'", (did,))
    for cta, bid, lt, conc, deb, cre, ref in lineas:
        con.execute("INSERT INTO asientos(documento_id,empresa_id,fecha,cuenta,banco_id,tercero_id,concepto,debito,credito,ext_ref) VALUES(?,?,?,?,?,?,?,?,?,?)",
                    (did, e["id"], fecha, cta, bid, lt or tid, conc, deb, cre, ref))
    con.commit()
    return jsonify({"ok": True})


@app.delete("/api/documentos/<int:did>")
@login_requerido
def api_eliminar_doc(did):
    """Elimina el documento del todo (con su asiento). Si estaba activo, primero se reversan sus efectos."""
    e, doc = _doc_para_corregir(did)
    con = db()
    hijos = [r["numero"] for r in con.execute("SELECT numero FROM documentos WHERE aplica_a=? AND estado='activo'", (did,))]
    if hijos:
        return err("Primero elimine o anule los documentos que se aplican a este: " + ", ".join(hijos))
    if doc["estado"] == "activo":
        r = _anular_efectos(e["id"], did, doc)
        if r is not None:
            return r
    # kárdex: si después no hubo otros movimientos del producto, se borran del todo el movimiento y su reverso
    for pid, primero in con.execute("SELECT producto_id, MIN(id) FROM kardex WHERE documento_id=? GROUP BY producto_id", (did,)).fetchall():
        if not con.execute("SELECT 1 FROM kardex WHERE producto_id=? AND id>? AND COALESCE(documento_id,0)!=?", (pid, primero, did)).fetchone():
            con.execute("DELETE FROM kardex WHERE producto_id=? AND documento_id=?", (pid, did))
    con.execute("UPDATE documentos SET aplica_a=NULL WHERE aplica_a=?", (did,))
    # si era el asiento de ajuste de una conciliación, la conciliación vuelve a permitir registrarlo
    for c in rows(con.execute("SELECT id, datos FROM conciliaciones WHERE empresa_id=?", (e["id"],))) if True else []:
        try:
            dt = json.loads(c["datos"] or "{}")
        except Exception:
            continue
        if did in (dt.get("nb_docs") or []):
            dt.pop("nb_docs", None)
            dt.pop("nb_numero", None)
            con.execute("UPDATE conciliaciones SET datos=? WHERE id=?", (json.dumps(dt), c["id"]))
    con.execute("DELETE FROM asientos WHERE documento_id=?", (did,))
    con.execute("DELETE FROM documentos WHERE id=?", (did,))
    con.commit()
    return jsonify({"ok": True, "numero": doc["numero"]})


# ---------------------------------------------------------------- informes
# ---------------------------------------------------------------- Inicio: resumen del negocio (como un sistema contable real)
def _items_de(detalle):
    try:
        det = json.loads(detalle or "[]")
    except Exception:
        return []
    its = det.get("items", []) if isinstance(det, dict) else det
    return [x for x in its if isinstance(x, dict)]


def _plazo_de(detalle):
    try:
        det = json.loads(detalle or "{}")
        return int(det.get("plazo") or 30) if isinstance(det, dict) else 30
    except Exception:
        return 30


def _sumar_dias(f, n):
    from datetime import timedelta
    try:
        return (date.fromisoformat(f[:10]) + timedelta(days=n)).isoformat()
    except Exception:
        return f


def _cartera(eid, tipos):
    """Facturas a crédito con saldo: vigentes y vencidas (a hoy)."""
    hoy_ = hoy()
    out = {"total": 0, "vigentes": 0, "vencidas": 0, "n_vigentes": 0, "n_vencidas": 0}
    ph = ",".join("?" * len(tipos))
    for d in db().execute(f"SELECT id, fecha, detalle FROM documentos WHERE empresa_id=? AND tipo IN ({ph}) AND forma='credito' AND estado='activo'", (eid, *tipos)).fetchall():
        s = saldo_pendiente(d["id"])
        if s <= 0:
            continue
        k = "vencidas" if _sumar_dias(d["fecha"], _plazo_de(d["detalle"])) < hoy_ else "vigentes"
        out[k] += s
        out["n_" + k] += 1
        out["total"] += s
    return out


@app.get("/api/resumen_negocio")
@login_requerido
def api_resumen_negocio():
    e = empresa_actual()
    eid = e["id"]
    con = db()
    h = hoy()
    desde = (request.args.get("desde") or h[:8] + "01")[:10]
    hasta = (request.args.get("hasta") or h)[:10]
    if hasta < desde:
        desde, hasta = hasta, desde
    ant_d, ant_h = str(int(desde[:4]) - 1) + desde[4:], str(int(hasta[:4]) - 1) + hasta[4:]
    if ant_d.endswith("02-29"):
        ant_d = ant_d[:-2] + "28"
    if ant_h.endswith("02-29"):
        ant_h = ant_h[:-2] + "28"
    ventas = con.execute("SELECT d.id, d.fecha, d.tercero_id, d.total, d.iva, d.detalle, t.nombre FROM documentos d LEFT JOIN terceros t ON t.id=d.tercero_id "
                         "WHERE d.empresa_id=? AND d.tipo IN ('FV','POS') AND d.estado='activo' AND d.fecha BETWEEN ? AND ?", (eid, desde, hasta)).fetchall()
    devol = con.execute("SELECT total, iva, detalle FROM documentos WHERE empresa_id=? AND tipo='NCV' AND estado='activo' AND fecha BETWEEN ? AND ?", (eid, desde, hasta)).fetchall()
    ventas_ant = con.execute("SELECT fecha, total FROM documentos WHERE empresa_id=? AND tipo IN ('FV','POS') AND estado='activo' AND fecha BETWEEN ? AND ?", (eid, ant_d, ant_h)).fetchall()
    dia = lambda rs: {k: sum(r["total"] for r in rs if r["fecha"][:10] == k) for k in {r["fecha"][:10] for r in rs}}
    prods, clientes, unidades = {}, {}, 0
    for v in ventas:
        for it in _items_de(v["detalle"]):
            k = it.get("producto_id") or it.get("nombre")
            p = prods.setdefault(k, {"nombre": it.get("nombre") or "", "codigo": it.get("codigo") or "", "cantidad": 0, "valor": 0})
            p["cantidad"] += num(it.get("cantidad"))
            p["valor"] += num(it.get("base")) + num(it.get("iva"))
            unidades += num(it.get("cantidad"))
        c = clientes.setdefault(v["tercero_id"], {"nombre": v["nombre"] or "Sin cliente", "valor": 0, "docs": 0})
        c["valor"] += v["total"]
        c["docs"] += 1
    for nd in devol:
        for it in _items_de(nd["detalle"]):
            unidades -= num(it.get("cantidad"))
    gastos = rows(con.execute(
        "SELECT a.cuenta, c.nombre, SUM(a.debito)-SUM(a.credito) valor FROM asientos a JOIN documentos d ON d.id=a.documento_id "
        "LEFT JOIN cuentas c ON c.empresa_id=a.empresa_id AND c.codigo=a.cuenta "
        "WHERE a.empresa_id=? AND d.estado='activo' AND a.fecha BETWEEN ? AND ? AND a.cuenta LIKE '5%' GROUP BY a.cuenta HAVING valor>0 ORDER BY valor DESC", (eid, desde, hasta)))
    flujo = rows(con.execute(
        "SELECT a.fecha, SUM(a.debito) entra, SUM(a.credito) sale FROM asientos a JOIN documentos d ON d.id=a.documento_id "
        "WHERE a.empresa_id=? AND d.estado='activo' AND a.fecha BETWEEN ? AND ? AND (a.cuenta LIKE '1105%' OR a.cuenta LIKE '1110%' OR a.cuenta LIKE '1120%') "
        "AND COALESCE(d.referencia,'') NOT IN ('SALDO INICIAL') GROUP BY a.fecha ORDER BY a.fecha", (eid, desde, hasta)))
    try:
        pend = int(pendientes_de(eid))
    except Exception:
        pend = 0
    return jsonify({
        "desde": desde, "hasta": hasta, "ant_desde": ant_d, "ant_hasta": ant_h,
        "cxc": _cartera(eid, ("FV", "POS", "NDV", "VA")), "cxp": _cartera(eid, ("FC", "DS", "NDC", "AF")),
        "impuestos_venta": round(sum(v["iva"] or 0 for v in ventas) - sum(n["iva"] or 0 for n in devol)),
        "productos_vendidos": round(unidades, 2),
        "devoluciones": round(sum(n["total"] for n in devol)),
        "clientes_con_ventas": len([k for k in clientes]),
        "ventas_total": round(sum(v["total"] for v in ventas)), "ventas_total_ant": round(sum(v["total"] for v in ventas_ant)),
        "ventas_dia": dia(ventas), "ventas_dia_ant": dia(ventas_ant),
        "gastos": gastos, "flujo": flujo,
        "top_productos": sorted(prods.values(), key=lambda x: -x["valor"])[:10],
        "top_clientes": sorted(clientes.values(), key=lambda x: -x["valor"])[:10],
        "asientos_pendientes": pend,
    })


@app.get("/api/resumen")
@login_requerido
def api_resumen():
    e = empresa_actual()
    s = saldos_empresa(e["id"])
    con = db()
    mes = hoy()[:7]
    ventas_mes = con.execute("SELECT COALESCE(SUM(subtotal),0) FROM documentos WHERE empresa_id=? AND tipo IN ('FV','POS') AND estado='activo' AND substr(fecha,1,7)=?", (e["id"], mes)).fetchone()[0]
    compras_mes = con.execute("SELECT COALESCE(SUM(subtotal),0) FROM documentos WHERE empresa_id=? AND tipo='FC' AND estado='activo' AND substr(fecha,1,7)=?", (e["id"], mes)).fetchone()[0]
    bancos = rows(con.execute("SELECT * FROM bancos WHERE empresa_id=?", (e["id"],)))
    for b in bancos:
        b["saldo"] = saldo_banco(b["id"])
    ult = rows(con.execute("SELECT d.id,d.tipo,d.numero,d.fecha,d.total,d.estado,d.referencia,d.observaciones,t.nombre tercero FROM documentos d LEFT JOIN terceros t ON t.id=d.tercero_id "
                           "WHERE d.empresa_id=? ORDER BY d.id DESC LIMIT 8", (e["id"],)))
    ppye = sum(v for k, v in s.items() if k[:2] in ("15", "16"))
    return jsonify({
        "caja": s.get("110505", 0) + s.get("110510", 0), "bancos": bancos,
        "cxc": s.get("130505", 0), "cxp": -s.get("220505", 0), "inventario": s.get("143505", 0) + s.get("149905", 0),
        "ppye": ppye, "ventas_mes": ventas_mes, "compras_mes": compras_mes, "mes": mes, "ultimos": ult,
        "activos": con.execute("SELECT COUNT(*) FROM activos WHERE empresa_id=? AND estado='activo'", (e["id"],)).fetchone()[0],
    })


@app.get("/api/libro_diario")
@login_requerido
def api_libro_diario():
    e = empresa_actual()
    desde, hasta = request.args.get("desde") or "0000", request.args.get("hasta") or "9999"
    return jsonify(rows(db().execute(
        "SELECT a.*, d.numero, d.tipo, c.nombre cuenta_nombre, t.nombre tercero, b.nombre banco FROM asientos a JOIN documentos d ON d.id=a.documento_id "
        "LEFT JOIN cuentas c ON c.empresa_id=a.empresa_id AND c.codigo=a.cuenta LEFT JOIN terceros t ON t.id=a.tercero_id "
        "LEFT JOIN bancos b ON b.id=a.banco_id WHERE a.empresa_id=? AND d.estado='activo' AND a.fecha BETWEEN ? AND ? "
        "ORDER BY a.fecha, d.id, a.id", (e["id"], desde, hasta))))


@app.get("/api/balance")
@login_requerido
def api_balance():
    e = empresa_actual()
    hasta = request.args.get("hasta") or "9999"
    r = rows(db().execute(
        "SELECT a.cuenta, c.nombre, c.naturaleza, SUM(a.debito) debitos, SUM(a.credito) creditos FROM asientos a JOIN documentos d ON d.id=a.documento_id "
        "LEFT JOIN cuentas c ON c.empresa_id=a.empresa_id AND c.codigo=a.cuenta WHERE a.empresa_id=? AND d.estado='activo' AND a.fecha<=? "
        "GROUP BY a.cuenta ORDER BY a.cuenta", (e["id"], hasta)))
    return jsonify(r)


@app.get("/api/auxiliar")
@login_requerido
def api_auxiliar():
    e = empresa_actual()
    cta = request.args.get("cuenta") or ""
    bid = request.args.get("banco_id")
    q = ("SELECT a.*, d.numero, d.tipo, d.referencia, t.nombre tercero FROM asientos a JOIN documentos d ON d.id=a.documento_id "
         "LEFT JOIN terceros t ON t.id=a.tercero_id WHERE a.empresa_id=? AND d.estado='activo'")
    args = [e["id"]]
    if bid:
        q += " AND a.banco_id=?"
        args.append(int(bid))
    else:
        q += " AND a.cuenta=?"
        args.append(cta)
    q += " ORDER BY a.fecha, a.id"
    return jsonify(rows(db().execute(q, args)))


# ---------------------------------------------------------------- bancos, extractos y conciliación
def saldo_banco(bid, antes_de=None):
    q = ("SELECT COALESCE(SUM(a.debito)-SUM(a.credito),0) FROM asientos a JOIN documentos d ON d.id=a.documento_id "
         "WHERE a.banco_id=? AND d.estado='activo'")
    args = [bid]
    if antes_de:
        q += " AND a.fecha < ?"
        args.append(antes_de)
    return db().execute(q, args).fetchone()[0] or 0


def periodo_ok(p):
    if not re.match(r"^\d{4}-\d{2}$", p or ""):
        abort(400, "Periodo inválido (AAAA-MM)")
    return p


def periodo_anterior(p):
    y, m = int(p[:4]), int(p[5:7])
    return f"{y - 1}-12" if m == 1 else f"{y}-{m - 1:02d}"


def fin_periodo(p):
    return p + "-31"


def banco_de(eid, bid):
    b = db().execute("SELECT * FROM bancos WHERE id=? AND empresa_id=?", (bid, eid)).fetchone()
    if not b:
        abort(404, "Banco no encontrado")
    return dict(b)


def extracto(bid, periodo, crear=False):
    con = db()
    bid = banco_ext(bid)
    x = con.execute("SELECT * FROM extractos WHERE banco_id=? AND periodo=?", (bid, periodo)).fetchone()
    if x:
        x = dict(x)
        x["filas"] = json.loads(x["filas"] or "[]")
        return x
    if not crear:
        return None
    return {"id": None, "banco_id": bid, "periodo": periodo, "saldo_inicial": saldo_inicial_extracto(bid, periodo), "filas": [], "publicado": 0}


def saldo_inicial_extracto(bid, periodo):
    con = db()
    bid = banco_ext(bid)
    prev = con.execute("SELECT * FROM extractos WHERE banco_id=? AND periodo<? ORDER BY periodo DESC LIMIT 1", (bid, periodo)).fetchone()
    if prev:
        filas = json.loads(prev["filas"] or "[]")
        return round(prev["saldo_inicial"] + sum(num(f.get("cred")) - num(f.get("deb")) for f in filas))
    b = con.execute("SELECT saldo_inicial FROM bancos WHERE id=?", (bid,)).fetchone()
    return b["saldo_inicial"] if b else 0


def marcados_anteriores(bid, periodo):
    ok = set()
    for c in db().execute("SELECT datos FROM conciliaciones WHERE banco_id=? AND periodo<?", (bid, periodo)):
        d = json.loads(c["datos"] or "{}")
        ok.update(d.get("ok_libro_ref", d.get("ok_libro", [])))
    return ok


def libro_banco(bid, periodo):
    """Movimientos del libro para el periodo y partidas anteriores sin puntear."""
    con = db()
    ini = periodo + "-01"
    ya = marcados_anteriores(bid, periodo)
    filas = []
    for a in con.execute("SELECT a.*, d.numero, d.tipo, d.referencia, t.nombre tercero FROM asientos a JOIN documentos d ON d.id=a.documento_id "
                         "LEFT JOIN terceros t ON t.id=a.tercero_id WHERE a.banco_id=? AND d.estado='activo' AND a.fecha<=? ORDER BY a.fecha, a.id",
                         (bid, fin_periodo(periodo))):
        prev = a["fecha"] < ini
        if (a["referencia"] or "") == "SALDO INICIAL" or (prev and a["id"] in ya):
            continue
        doc = a["numero"]
        if a["referencia"]:
            doc = f"{a['referencia']} · {a['numero']}" if a["referencia"].upper().startswith("CH") else f"{a['numero']} · {a['referencia']}"
        filas.append({"id": a["id"], "fecha": a["fecha"], "doc": doc, "det": (a["concepto"] or "") + (f" ({a['tercero']})" if a["tercero"] and a["tercero"] not in (a["concepto"] or "") else ""),
                      "deb": a["debito"], "cred": a["credito"], "prev": prev, "ext_ref": a["ext_ref"], "documento_id": a["documento_id"]})
    return filas


def conciliacion_datos(bid, periodo):
    c = db().execute("SELECT * FROM conciliaciones WHERE banco_id=? AND periodo=?", (bid, periodo)).fetchone()
    return (json.loads(c["datos"] or "{}") if c else {}), (dict(c) if c else None)


def es_error_ext(f):
    return bool(f.get("error")) or bool(re.search(r"error", f.get("desc") or "", re.I))


def base_conciliacion(bid, periodo):
    """Libro y extracto del periodo, sin marcas."""
    x = extracto(bid, periodo)
    datos, fila = conciliacion_datos(bid, periodo)
    nb = set(datos.get("nb_docs", []))
    libro = [r for r in libro_banco(bid, periodo) if r["documento_id"] not in nb]
    ext = [{"id": f["id"], "fecha": f.get("fecha"), "desc": f.get("desc"), "deb": num(f.get("deb")), "cred": num(f.get("cred")),
            "error": es_error_ext(f)} for f in (x["filas"] if x else [])]
    apertura = db().execute("SELECT COALESCE(SUM(a.debito)-SUM(a.credito),0) FROM asientos a JOIN documentos d ON d.id=a.documento_id "
                            "WHERE a.banco_id=? AND d.estado='activo' AND d.referencia='SALDO INICIAL' AND a.fecha BETWEEN ? AND ?",
                            (bid, periodo + "-01", fin_periodo(periodo))).fetchone()[0] or 0
    libro_ini = saldo_banco(bid, periodo + "-01") + apertura
    return x, datos, fila, libro, ext, libro_ini


def solucion(libro, ext, libro_ini, ext_ini):
    """Respuesta correcta: punteo por valor y sentido (el más cercano en fecha) y la conciliación que resulta."""
    usados, par = set(), {}
    for l in sorted(libro, key=lambda r: r["fecha"]):
        cands = [e for e in ext if e["id"] not in usados and not e["error"] and
                 ((l["deb"] and round(e["cred"]) == round(l["deb"])) or (l["cred"] and round(e["deb"]) == round(l["cred"])))]
        if cands:
            e = min(cands, key=lambda e: abs(date.fromisoformat((e["fecha"] or l["fecha"])[:10]).toordinal() - date.fromisoformat(l["fecha"]).toordinal()))
            usados.add(e["id"])
            par[l["id"]] = e["id"]
    tl = [dict(r, ok=r["id"] in par) for r in libro]
    te = [dict(r, ok=r["id"] in usados, cta="error" if r["error"] else "x") for r in ext]
    calc = calcular({"libroIni": libro_ini, "extIni": ext_ini, "libro": tl, "ext": te})
    clase = {}
    for r in tl:
        if not r["ok"]:
            clase[f"l{r['id']}"] = "transito" if r["deb"] > 0 else "pendiente"
    for r in te:
        if not r["ok"]:
            clase[f"e{r['id']}"] = "error" if r["error"] else ("nd" if r["deb"] > 0 else "nc")
    nd = sum(r["deb"] for r in calc["notas"])
    nc = sum(r["cred"] for r in calc["notas"])
    estado = {
        "saldo_extracto": calc["saldo_extracto"],
        "transito": sum(r["deb"] for r in calc["transito"]),
        "pendientes": sum(r["cred"] for r in calc["pendientes"]),
        "errores": sum(r["deb"] - r["cred"] for r in calc["errores_banco"]),
        "ajustado_extracto": calc["ajustado_extracto"],
        "saldo_libros": calc["saldo_libros"],
        "notas_credito": nc, "notas_debito": nd,
        "ajustado_libros": calc["ajustado_libros"],
    }
    return {"ok_libro": set(par), "ok_ext": usados, "clase": clase, "estado": estado, "nd": nd, "nc": nc,
            "notas": calc["notas"], "cuadra": calc["cuadra"], "diferencia": calc["diferencia"]}


PASOS_CONC = ["punteo", "clasificar", "estado", "asiento", "verificar"]
CAMPOS_ESTADO = ["saldo_extracto", "transito", "pendientes", "errores", "ajustado_extracto", "saldo_libros", "notas_credito", "notas_debito", "ajustado_libros"]


def revisar_paso(paso, datos, sol, banco, libro_ids):
    """Devuelve (ok, detalle) sin revelar la respuesta."""
    if paso == "punteo":
        ml = set(datos.get("ok_libro", [])) & libro_ids
        me = set(datos.get("ok_ext", []))
        malos = len(ml ^ sol["ok_libro"]) + len(me ^ sol["ok_ext"])
        return malos == 0, {"malos": malos}
    if paso == "clasificar":
        cl = datos.get("clase", {})
        malos = sum(1 for k, v in sol["clase"].items() if cl.get(k) != v)
        return malos == 0, {"malos": malos}
    if paso == "estado":
        val = datos.get("estado_val", {})
        campos = {k: (k in val and val[k] not in ("", None) and round(num(val[k])) == round(sol["estado"][k])) for k in CAMPOS_ESTADO}
        return all(campos.values()), {"campos": campos}
    if paso == "asiento":
        lineas = [l for l in datos.get("asiento", []) if num(l.get("debito")) or num(l.get("credito"))]
        msgs = []
        td, tc = sum(num(l.get("debito")) for l in lineas), sum(num(l.get("credito")) for l in lineas)
        if not sol["notas"]:
            return (not lineas), {"msgs": [] if not lineas else ["Este mes no hay notas del banco por registrar: el asiento debe quedar vacío."], "sin_notas": True}
        if not lineas:
            msgs.append("Escriban las líneas del asiento.")
        if round(td) != round(tc):
            msgs.append("Las sumas no son iguales (débitos y créditos).")
        bco = [l for l in lineas if str(l.get("cuenta")) == f"banco:{banco['id']}"]
        if round(sum(num(l.get("debito")) for l in bco)) != round(sol["nc"]):
            msgs.append("Lo que se debita al banco no corresponde a las notas crédito.")
        if round(sum(num(l.get("credito")) for l in bco)) != round(sol["nd"]):
            msgs.append("Lo que se acredita al banco no corresponde a las notas débito.")
        if any(not str(l.get("cuenta") or "") for l in lineas):
            msgs.append("Hay líneas sin cuenta.")
        return not msgs, {"msgs": msgs}
    if paso == "verificar":
        v = datos.get("verif_val")
        ok = v not in (None, "") and round(num(v)) == round(sol["estado"]["ajustado_libros"])
        return ok, {}
    return False, {}


def datos_de(datos, uid):
    """Trabajo de un integrante dentro de la conciliación de la empresa."""
    return datos.setdefault("u", {}).setdefault(str(uid), {})


def aprendices_empresa(eid):
    return rows(db().execute("SELECT id, nombre, username, cargo FROM users WHERE empresa_id=? AND role='aprendiz' AND activo=1 ORDER BY nombre", (eid,)))


def avance_grupo(grupo, pbid, periodo):
    """Como en el taller de costos: cada integrante hace todos los pasos, cada uno en su propio libro."""
    out = []
    ini, fin = periodo + "-01", fin_periodo(periodo)
    for a in aprendices_empresa(grupo):
        lid = libro_de(grupo, a["id"], crear=False)
        bl = banco_en_libro(lid, pbid) if lid else None
        datos = conciliacion_datos(bl, periodo)[0] if bl else {}
        u = (datos.get("u") or {}).get(str(a["id"]), {})
        pasos = u.get("pasos", {})
        docs = db().execute("SELECT COUNT(*) FROM documentos WHERE empresa_id=? AND usuario_id=? AND estado='activo' AND fecha BETWEEN ? AND ?",
                            (lid, a["id"], ini, fin)).fetchone()[0] if lid else 0
        out.append({"id": a["id"], "nombre": a["nombre"] or a["username"], "cargo": a["cargo"],
                    "pasos": {k: {"ok": bool((pasos.get(k) or {}).get("ok")), "intentos": int((pasos.get(k) or {}).get("intentos") or 0)} for k in PASOS_CONC},
                    "hechos": sum(1 for k in PASOS_CONC if (pasos.get(k) or {}).get("ok")), "documentos": docs, "libro_id": lid,
                    "nb": datos.get("nb_numero")})
    completos = sum(1 for x in out if x["hechos"] == len(PASOS_CONC))
    return {"integrantes": out, "completos": completos, "total": len(out), "completa": bool(out) and completos == len(out)}


def vista_conciliacion(e, bid, periodo, usuario):
    instructor = usuario["role"] == "instructor"
    x, datos, fila, libro, ext, libro_ini = base_conciliacion(bid, periodo)
    nb = set(datos.get("nb_docs", []))
    mio = datos_de(datos, trabajador(e))
    ok_l, ok_e = set(mio.get("ok_libro", [])), set(mio.get("ok_ext", []))
    todo_libro = libro_banco(bid, periodo)
    filas_l = [dict(r, ok=r["id"] in ok_l or r["documento_id"] in nb, ajuste=r["documento_id"] in nb) for r in todo_libro]
    filas_e = [dict(r, ok=r["id"] in ok_e) for r in ext]
    if not instructor:
        for r in filas_e:
            r.pop("error", None)
    saldo_libros_hoy = libro_ini + sum(r["deb"] - r["cred"] for r in todo_libro if not r["prev"])
    saldo_ext = (x["saldo_inicial"] if x else 0) + sum(r["cred"] - r["deb"] for r in ext)
    nb_por = None
    if nb:
        r = db().execute("SELECT u.nombre FROM documentos d LEFT JOIN users u ON u.id=d.usuario_id WHERE d.id=?", (list(nb)[0],)).fetchone()
        nb_por = r["nombre"] if r else None
    out = {"libro": filas_l, "ext": filas_e, "libro_ini": libro_ini, "ext_ini": x["saldo_inicial"] if x else 0,
           "saldo_libros": saldo_libros_hoy, "saldo_extracto": saldo_ext,
           "extracto_publicado": bool(x and x["publicado"]), "hay_extracto": bool(x),
           "estado": fila["estado"] if fila else "abierta", "actualizado": fila["actualizado"] if fila else None,
           "pasos": mio.get("pasos", {}), "clase": mio.get("clase", {}), "estado_val": mio.get("estado_val", {}),
           "asiento": mio.get("asiento", []), "verif_val": mio.get("verif_val"), "nb_numero": datos.get("nb_numero"),
           "nb_doc": (list(nb)[0] if nb else None), "nb_por": nb_por, "equipo": avance_grupo(gid(e), banco_ext(bid), periodo),
           "tipo_libro": info_libro(e)["tipo"]}
    if instructor and x:
        sol = solucion(libro, ext, libro_ini, x["saldo_inicial"])
        out["solucion"] = {"ok_libro": sorted(sol["ok_libro"]), "ok_ext": sorted(sol["ok_ext"]), "clase": sol["clase"], "estado": sol["estado"],
                           "notas": [{"desc": n["desc"], "deb": n["deb"], "cred": n["cred"]} for n in sol["notas"]]}
    return out


@app.get("/api/extractos")
@login_requerido
def api_extractos():
    e = empresa_actual()
    q = "SELECT x.id,x.banco_id,x.periodo,x.saldo_inicial,x.publicado,x.actualizado,b.nombre banco FROM extractos x JOIN bancos b ON b.id=x.banco_id WHERE x.empresa_id=?"
    if g.u["role"] != "instructor":
        q += " AND x.publicado=1"
    out = []
    for x in rows(db().execute(q + " ORDER BY x.periodo DESC", (gid(e),))):
        x["banco_id"] = banco_en_libro(e["id"], x["banco_id"])
        if x["banco_id"]:
            out.append(x)
    return jsonify(out)


@app.get("/api/extracto")
@login_requerido
def api_extracto():
    e = empresa_actual()
    bid = int(request.args.get("banco_id") or 0)
    banco_de(e["id"], bid)
    p = periodo_ok(request.args.get("periodo"))
    x = extracto(bid, p, crear=g.u["role"] == "instructor")
    if not x or (g.u["role"] != "instructor" and not x["publicado"]):
        return jsonify(None)
    return jsonify(x)


@app.put("/api/extracto")
@instructor_requerido
def api_guardar_extracto():
    e = empresa_actual()
    d = request.get_json(force=True)
    bid = int(d.get("banco_id") or 0)
    banco_de(e["id"], bid)
    p = periodo_ok(d.get("periodo"))
    filas = []
    for i, f in enumerate(d.get("filas") or []):
        deb, cred = pesos(f.get("deb")), pesos(f.get("cred"))
        if not deb and not cred:
            continue
        fid = str(f.get("id") or "")
        if not re.match(r"^x[0-9a-z]+$", fid):
            fid = "x" + secrets.token_hex(4)
        filas.append({"id": fid, "fecha": (f.get("fecha") or "")[:10], "desc": (f.get("desc") or "").strip(), "deb": deb, "cred": cred, "error": bool(f.get("error"))})
    filas.sort(key=lambda f: f["fecha"])
    bid = banco_ext(bid)
    eid_x = db().execute("SELECT empresa_id FROM bancos WHERE id=?", (bid,)).fetchone()[0]
    db().execute("INSERT INTO extractos(empresa_id,banco_id,periodo,saldo_inicial,filas,publicado,actualizado) VALUES(?,?,?,?,?,?,?) "
                 "ON CONFLICT(banco_id,periodo) DO UPDATE SET saldo_inicial=excluded.saldo_inicial, filas=excluded.filas, publicado=excluded.publicado, actualizado=excluded.actualizado",
                 (eid_x, bid, p, pesos(d.get("saldo_inicial")), json.dumps(filas, ensure_ascii=False), 1 if d.get("publicado") else 0, ahora()))
    db().commit()
    return jsonify({"ok": True})


@app.delete("/api/extracto")
@instructor_requerido
def api_borrar_extracto():
    e = empresa_actual()
    bid = int(request.args.get("banco_id") or 0)
    banco_de(e["id"], bid)
    db().execute("DELETE FROM extractos WHERE banco_id=? AND periodo=?", (banco_ext(bid), periodo_ok(request.args.get("periodo"))))
    db().commit()
    return jsonify({"ok": True})


@app.get("/api/extracto/sugerir")
@instructor_requerido
def api_sugerir_extracto():
    """Filas del extracto a partir del libro del periodo (el instructor luego quita o agrega)."""
    e = empresa_actual()
    bid = int(request.args.get("banco_id") or 0)
    banco_de(e["id"], bid)
    p = periodo_ok(request.args.get("periodo"))
    filas = []
    for r in libro_banco(bid, p):
        if r["ext_ref"]:
            continue  # ajustes de conciliación: el banco ya los tiene
        desc = r["det"]
        doc = r["doc"]
        if r["cred"] > 0 and doc.upper().startswith("CH"):
            desc = f"Cheque pagado No. {re.sub(r'[^0-9]', '', doc.split('·')[0]) or doc}"
        elif r["cred"] > 0:
            desc = f"Transferencia enviada - {r['det']}"
        elif "CONS" in doc:
            desc = "Consignación en efectivo"
        else:
            desc = f"Abono recibido - {r['det']}"
        filas.append({"id": "x" + secrets.token_hex(4), "fecha": r["fecha"] if not r["prev"] else p + "-02", "desc": desc[:80],
                      "deb": r["cred"], "cred": r["deb"]})
    return jsonify({"filas": filas, "saldo_inicial": saldo_inicial_extracto(bid, p)})


@app.get("/api/conciliacion")
@login_requerido
def api_conciliacion():
    e = empresa_actual()
    bid = int(request.args.get("banco_id") or 0)
    b = banco_de(e["id"], bid)
    p = periodo_ok(request.args.get("periodo"))
    res = vista_conciliacion(e, bid, p, g.u)
    if g.u["role"] != "instructor" and not res["extracto_publicado"]:
        res["ext"] = []
        res["ext_ini"] = res["saldo_extracto"] = 0
    res["banco"] = b
    return jsonify(res)


def _guardar_datos(eid, bid, p, datos, estado=None):
    db().execute("INSERT INTO conciliaciones(empresa_id,banco_id,periodo,datos,estado,usuario_id,actualizado) VALUES(?,?,?,?,COALESCE(?,'abierta'),?,?) "
                 "ON CONFLICT(banco_id,periodo) DO UPDATE SET datos=excluded.datos, estado=COALESCE(?, conciliaciones.estado), usuario_id=excluded.usuario_id, actualizado=excluded.actualizado",
                 (eid, bid, p, json.dumps(datos), estado, g.u["id"], ahora(), estado))


def _abrir(d):
    e = empresa_actual()
    exige("conciliacion")
    bid = int(d.get("banco_id") or 0)
    b = banco_de(e["id"], bid)
    p = periodo_ok(d.get("periodo"))
    x = extracto(bid, p)
    if not x or (g.u["role"] != "instructor" and not x["publicado"]):
        abort(400, "El extracto de este mes todavía no está publicado")
    datos, fila = conciliacion_datos(bid, p)
    if fila and fila["estado"] == "cerrada" and g.u["role"] != "instructor" and not corrigiendo():
        abort(400, "Esta conciliación ya está cerrada")
    return e, b, bid, p, datos


@app.put("/api/conciliacion")
@login_requerido
def api_guardar_conciliacion():
    """Guarda el borrador del grupo (marcas, clasificación, valores y asiento)."""
    d = request.get_json(force=True)
    e, b, bid, p, datos = _abrir(d)
    mio = datos_de(datos, trabajador(e))
    if "ok_libro" in d:
        mio["ok_libro"] = [int(i) for i in d.get("ok_libro", [])]
        mio["ok_ext"] = [str(i) for i in d.get("ok_ext", [])]
    if "clase" in d:
        mio["clase"] = {str(k): str(v)[:20] for k, v in (d.get("clase") or {}).items() if v}
    if "estado_val" in d:
        mio["estado_val"] = {k: (pesos(v) if v not in ("", None) else "") for k, v in (d.get("estado_val") or {}).items() if k in CAMPOS_ESTADO}
    if "asiento" in d:
        mio["asiento"] = [{"cuenta": str(l.get("cuenta") or "")[:20], "concepto": str(l.get("concepto") or "")[:80],
                           "debito": pesos(l.get("debito")), "credito": pesos(l.get("credito"))} for l in (d.get("asiento") or [])][:30]
    if "verif_val" in d:
        mio["verif_val"] = pesos(d["verif_val"]) if d["verif_val"] not in ("", None) else ""
    estado = d.get("estado") if d.get("estado") in ("abierta", "cerrada") else None
    if estado == "cerrada" and g.u["role"] != "instructor" and not all((mio.get("pasos", {}).get(k) or {}).get("ok") for k in PASOS_CONC):
        return err("Para cerrar, termine primero los 5 pasos")
    _guardar_datos(e["id"], bid, p, datos, estado)
    db().commit()
    return jsonify({"ok": True})


@app.post("/api/conciliacion/revisar")
@login_requerido
def api_revisar_conciliacion():
    d = request.get_json(force=True)
    paso = d.get("paso")
    if paso not in PASOS_CONC:
        abort(400, "Paso desconocido")
    e, b, bid, p, datos = _abrir(d)
    x, datos, fila, libro, ext, libro_ini = base_conciliacion(bid, p)
    sol = solucion(libro, ext, libro_ini, x["saldo_inicial"])
    ids = {r["id"] for r in libro}
    mio = datos_de(datos, trabajador(e))
    pasos = mio.setdefault("pasos", {})
    # los pasos anteriores deben seguir bien
    for prev in PASOS_CONC[:PASOS_CONC.index(paso)]:
        if prev == "verificar":
            continue
        ok_prev, _ = revisar_paso(prev, mio, sol, b, ids)
        if not ok_prev:
            pasos.setdefault(prev, {})["ok"] = False
            _guardar_datos(e["id"], bid, p, datos)
            db().commit()
            return jsonify({"ok": False, "paso_pendiente": prev, "detalle": {}})
    if paso == "verificar" and not datos.get("nb_docs") and sol["notas"]:
        return err("Primero registren el asiento de ajuste en los libros")
    ok, det = revisar_paso(paso, mio, sol, b, ids)
    if ok and paso == "punteo":
        datos["ok_libro_ref"] = sorted(sol["ok_libro"])
    st = pasos.setdefault(paso, {})
    st["intentos"] = int(st.get("intentos") or 0) + 1
    st["ok"] = ok
    if ok and paso == "asiento" and det.get("sin_notas"):
        pasos.setdefault("verificar", {})
    _guardar_datos(e["id"], bid, p, datos)
    db().commit()
    return jsonify({"ok": ok, "detalle": det, "intentos": st["intentos"]})


@app.post("/api/conciliacion/registrar")
@login_requerido
def api_registrar_asiento():
    """Registra en libros el asiento de ajuste que escribió el grupo (ya revisado)."""
    d = request.get_json(force=True)
    e, b, bid, p, datos = _abrir(d)
    if datos.get("nb_docs"):
        return err(f"El asiento de ajuste de este mes ya está registrado en su libro ({datos.get('nb_numero')})")
    mio = datos_de(datos, trabajador(e))
    if not (mio.get("pasos", {}).get("asiento") or {}).get("ok"):
        return err("Primero revisen el asiento y corríjanlo hasta que esté bien")
    con = db()
    lineas = []
    for l in mio.get("asiento", []):
        cta, banco_id = l["cuenta"], None
        if cta.startswith("banco:"):
            cta, banco_id = b["cuenta"], bid
        elif not asegurar_cuenta(con, e["id"], cta):
            return err(f"La cuenta {cta} no está en el plan de cuentas")
        lineas.append(dict(cuenta=cta, banco_id=banco_id, concepto=l.get("concepto") or "Ajuste de conciliación", debito=l["debito"], credito=l["credito"]))
    import calendar
    fecha = f"{p}-{calendar.monthrange(int(p[:4]), int(p[5:7]))[1]:02d}"
    did, numero = crear_documento(e["id"], "NB", fecha, lineas, g.u["id"], dict(banco_id=bid, total=sum(l["debito"] for l in lineas)),
                                  f"Ajustes de la conciliación de {b['nombre']} · {p}", f"Conciliación {p}")
    datos["nb_docs"] = [did]
    datos["nb_numero"] = numero
    nuevos = [r["id"] for r in con.execute("SELECT id FROM asientos WHERE documento_id=? AND banco_id=?", (did, bid))]
    datos["ok_libro_ref"] = sorted(set(datos.get("ok_libro_ref", [])) | set(nuevos))
    _guardar_datos(e["id"], bid, p, datos)
    con.commit()
    return jsonify({"ok": True, "numero": numero})


@app.post("/api/conciliacion/reiniciar")
@instructor_requerido
def api_reiniciar_conciliacion():
    """El instructor borra el trabajo del grupo (y anula la nota bancaria que hayan registrado)."""
    e = empresa_actual()
    d = request.get_json(force=True)
    bid = int(d.get("banco_id") or 0)
    banco_de(e["id"], bid)
    p = periodo_ok(d.get("periodo"))
    if d.get("usuario_id"):
        # se borra el trabajo de ese integrante en SU libro (y se anula la nota bancaria que haya registrado)
        lid = libro_de(gid(e), int(d["usuario_id"]), crear=False)
        if lid:
            e, bid = {"id": lid}, banco_en_libro(lid, banco_ext(bid))
        if not lid or not bid:
            return jsonify({"ok": True})
    datos, _ = conciliacion_datos(bid, p)
    for did in datos.get("nb_docs", []):
        db().execute("UPDATE documentos SET estado='anulado' WHERE id=? AND empresa_id=?", (did, e["id"]))
    db().execute("DELETE FROM conciliaciones WHERE banco_id=? AND periodo=?", (bid, p))
    db().commit()
    return jsonify({"ok": True})




# ---------------------------------------------------------------- registro de aprendices con el código de la empresa
def nuevo_codigo():
    alfabeto = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
    while True:
        c = "".join(secrets.choice(alfabeto) for _ in range(6))
        if not db().execute("SELECT 1 FROM empresas WHERE codigo=? AND grupo_id IS NULL", (c,)).fetchone():
            return c


def asegurar_codigos():
    for r in db().execute("SELECT id FROM empresas WHERE grupo_id IS NULL AND (codigo IS NULL OR codigo='')").fetchall():
        db().execute("UPDATE empresas SET codigo=? WHERE id=?", (nuevo_codigo(), r["id"]))
    db().commit()


def _costos_ro():
    return sqlite3.connect(f"file:{COSTOS_DB}?mode=ro", uri=True)


def hash_costos_aprendiz(username, pw):
    """Si el usuario existe en el Taller de Costos como aprendiz y la clave es correcta, devuelve su hash (solo lectura)."""
    if not os.path.exists(COSTOS_DB):
        return None
    try:
        con = _costos_ro()
        r = con.execute("SELECT password FROM users WHERE username=? AND role!='instructor'", (username,)).fetchone()
        con.close()
        return r[0] if r and check_password_hash(r[0], pw) else None
    except Exception:
        return None


def nombre_costos(username):
    try:
        con = _costos_ro()
        r = con.execute("SELECT nombre FROM users WHERE username=?", (username,)).fetchone()
        con.close()
        return r[0] if r and r[0] else username
    except Exception:
        return username


def es_instructor_costos(us):
    try:
        con = _costos_ro()
        r = con.execute("SELECT 1 FROM users WHERE username=? AND role='instructor'", (us,)).fetchone()
        con.close()
        return bool(r)
    except Exception:
        return False


def empresa_por_codigo(codigo):
    codigo = re.sub(r"\s+", "", codigo or "").upper()
    asegurar_codigos()
    e = db().execute("SELECT * FROM empresas WHERE codigo=? AND grupo_id IS NULL", (codigo,)).fetchone() if codigo else None
    if not e:
        abort(400, "No hay ninguna empresa con ese código. Pídaselo al instructor.")
    if not e["activa"]:
        abort(403, "Esa empresa está cerrada. Hable con el instructor.")
    return e


@app.post("/api/registro")
def api_registro():
    """El aprendiz crea su propio usuario con el código de 6 letras de la empresa de su Grupo Colaborativo."""
    d = request.get_json(force=True)
    e = empresa_por_codigo(d.get("codigo"))
    nombre = (d.get("nombre") or "").strip()
    us = re.sub(r"\s+", "", (d.get("username") or "").strip().lower())
    pw = d.get("password") or ""
    if len(nombre) < 3:
        return err("Escriba su nombre completo")
    if len(us) < 3:
        return err("El usuario debe tener 3 caracteres o más, sin espacios")
    if len(pw) < 4:
        return err("La clave debe tener 4 caracteres o más")
    if d.get("password2") is not None and pw != d.get("password2"):
        return err("Las dos claves no coinciden")
    if es_instructor_costos(us) or db().execute("SELECT 1 FROM users WHERE username=?", (us,)).fetchone():
        return err(f"El usuario «{us}» ya existe. Escoja otro.")
    cur = db().execute("INSERT INTO users(username,nombre,pw,role,empresa_id,cargo,creado,ultimo) VALUES(?,?,?,?,?,?,?,?)",
                       (us, nombre, generate_password_hash(pw), "aprendiz", e["id"], "auxiliar", ahora(), ahora()))
    db().commit()
    asegurar_admin(e["id"])
    session.clear()
    session.permanent = True
    session["uid"] = cur.lastrowid
    return jsonify({"ok": True, "empresa": e["nombre"]})


@app.post("/api/unirme")
@login_requerido
def api_unirme():
    """El aprendiz entra (o se cambia) a la empresa de su grupo con el código. Lo que registró antes queda en esa empresa."""
    if g.u["role"] == "instructor":
        return err("El instructor entra a las empresas desde «Empresas»")
    e = empresa_por_codigo(request.get_json(force=True).get("codigo"))
    if e["id"] != g.u["empresa_id"]:
        db().execute("UPDATE users SET empresa_id=?, cargo='auxiliar' WHERE id=?", (e["id"], g.u["id"]))
        db().commit()
        asegurar_admin(g.u["empresa_id"])
    asegurar_admin(e["id"])
    return jsonify({"ok": True, "empresa": e["nombre"]})



# ---------------------------------------------------------------- tamaño de impresión de documentos (por empresa del grupo)
IMPRESION_DEF = {"pos": "80mm", "fv": "80mm", "otros": "carta"}
TAMANOS_IMP = ("80mm", "carta", "media")


def impresion_de(e):
    out = dict(IMPRESION_DEF)
    try:
        r = db().execute("SELECT v FROM settings WHERE k=?", (f"impresion_{gid(e)}",)).fetchone()
        if r:
            out.update({k: v for k, v in json.loads(r["v"] if hasattr(r, "keys") else r[0]).items() if k in IMPRESION_DEF and v in TAMANOS_IMP})
    except Exception:
        pass
    return out


# ---------------------------------------------------------------- logo de la empresa (data URL en settings, por empresa del grupo)
LOGO_TIPOS = ("data:image/png;base64,", "data:image/jpeg;base64,", "data:image/webp;base64,")


def logo_v(e):
    r = db().execute("SELECT v FROM settings WHERE k=?", (f"logo_v_{gid(e)}",)).fetchone()
    return (r["v"] if hasattr(r, "keys") else r[0]) if r else None


@app.get("/api/empresa/logo")
@login_requerido
def api_logo_empresa():
    import base64
    e = empresa_actual()
    r = db().execute("SELECT v FROM settings WHERE k=?", (f"logo_{gid(e)}",)).fetchone()
    if not r:
        abort(404)
    v = r["v"] if hasattr(r, "keys") else r[0]
    tipo, datos = v[5:].split(";base64,", 1)
    resp = Response(base64.b64decode(datos), mimetype=tipo)
    resp.headers["Cache-Control"] = "private, max-age=31536000"
    return resp


# ---------------------------------------------------------------- datos extra para las facturas (correo, web, resoluciones)
DOCDATOS = ("correo", "web", "res_fv", "res_pos")


def docdatos_de(e):
    r = db().execute("SELECT v FROM settings WHERE k=?", (f"docdatos_{gid(e)}",)).fetchone()
    try:
        x = json.loads((r["v"] if hasattr(r, "keys") else r[0])) if r else {}
    except Exception:
        x = {}
    return {k: (x.get(k) or "") for k in DOCDATOS}


CAMPOS_EMPRESA = ("nombre", "nit", "direccion", "ciudad", "telefono", "actividad")


@app.put("/api/empresa")
@login_requerido
def api_editar_mi_empresa():
    """Cualquier integrante puede poner los datos reales de su empresa (el instructor deja un nombre genérico)."""
    e = empresa_actual()
    d = request.get_json(force=True)
    sets = [(k, (d.get(k) or "").strip()) for k in CAMPOS_EMPRESA if k in d]
    if any(k == "nombre" and not v for k, v in sets):
        return err("Escriba el nombre de la empresa")
    if "logo" in d:
        lg = d.get("logo") or ""
        if lg and (not lg.startswith(LOGO_TIPOS) or len(lg) > 600000):
            return err("El logo debe ser una imagen PNG o JPG de menos de 400 KB")
        if lg:
            for k, v in ((f"logo_{gid(e)}", lg), (f"logo_v_{gid(e)}", secrets.token_hex(4))):
                db().execute("INSERT INTO settings(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v", (k, v))
        else:
            db().execute("DELETE FROM settings WHERE k IN (?,?)", (f"logo_{gid(e)}", f"logo_v_{gid(e)}"))
        db().commit()
    if isinstance(d.get("docdatos"), dict):
        x = docdatos_de(e)
        x.update({k: str(v or "").strip()[:600] for k, v in d["docdatos"].items() if k in DOCDATOS})
        db().execute("INSERT INTO settings(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v", (f"docdatos_{gid(e)}", json.dumps(x)))
        db().commit()
    if isinstance(d.get("impresion"), dict):
        imp = impresion_de(e)
        imp.update({k: v for k, v in d["impresion"].items() if k in IMPRESION_DEF and v in TAMANOS_IMP})
        db().execute("INSERT INTO settings(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v", (f"impresion_{gid(e)}", json.dumps(imp)))
        db().commit()
    if sets:
        db().execute("UPDATE empresas SET " + ",".join(f"{k}=?" for k, _ in sets) + " WHERE id=? OR grupo_id=?", [v for _, v in sets] + [gid(e), gid(e)])
        db().commit()
    return jsonify({"ok": True})


@app.post("/api/instructor/empresas/<int:eid>/codigo")
@instructor_requerido
def api_nuevo_codigo(eid):
    db().execute("UPDATE empresas SET codigo=? WHERE id=?", (nuevo_codigo(), eid))
    db().commit()
    return jsonify({"ok": True})


@app.get("/api/instructor/usuarios")
@instructor_requerido
def api_todos_usuarios():
    return jsonify(rows(db().execute(
        "SELECT u.id, u.username, u.nombre, u.empresa_id, u.activo, u.ultimo, e.nombre empresa FROM users u LEFT JOIN empresas e ON e.id=u.empresa_id "
        "WHERE u.role='aprendiz' AND (u.empresa_id IS NULL OR e.ficha_id=?) ORDER BY e.nombre IS NOT NULL, e.nombre, u.nombre", (ficha_actual(),))))


@app.post("/api/instructor/usuarios/<int:uid>/empresa")
@instructor_requerido
def api_mover_usuario(uid):
    """Pone a un aprendiz en otra empresa (o lo deja sin empresa). Lo que registró antes se queda en su empresa anterior."""
    destino = request.get_json(force=True).get("empresa_id")
    if destino and not db().execute("SELECT 1 FROM empresas WHERE id=? AND grupo_id IS NULL", (destino,)).fetchone():
        abort(404, "Empresa no encontrada")
    if not db().execute("SELECT 1 FROM users WHERE id=? AND role='aprendiz'", (uid,)).fetchone():
        abort(404, "Aprendiz no encontrado")
    antes = db().execute("SELECT empresa_id FROM users WHERE id=?", (uid,)).fetchone()["empresa_id"]
    if (int(destino) if destino else None) != antes:
        db().execute("UPDATE users SET empresa_id=?, cargo='auxiliar' WHERE id=?", (int(destino) if destino else None, uid))
        db().commit()
        asegurar_admin(antes)
    asegurar_admin(int(destino) if destino else None)
    return jsonify({"ok": True})

@app.post("/api/instructor/libro")
@instructor_requerido
def api_ver_libro():
    e = empresa_actual()
    grupo = gid(e)
    k = str(request.get_json(force=True).get("libro") or "plantilla")
    if session.get("practica") and e.get("ejercicio_id"):
        # dentro de la práctica: cambia de aprendiz sin salir de la práctica
        if k in ("clave", "plantilla"):
            session.pop("practica_ver", None)
        else:
            u = db().execute("SELECT id FROM users WHERE id=? AND empresa_id=? AND role='aprendiz'", (int(k), grupo)).fetchone()
            if not u:
                abort(404, "Integrante no encontrado")
            session["practica_ver"] = u["id"]
        return jsonify({"ok": True})
    session.pop("practica", None)
    session.pop("practica_ver", None)
    if k == "plantilla":
        session["empresa_id"] = grupo
    elif k == "clave":
        session["empresa_id"] = libro_de(grupo, g.u["id"])
    else:
        u = db().execute("SELECT id FROM users WHERE id=? AND empresa_id=?", (int(k), grupo)).fetchone()
        if not u:
            abort(404, "Integrante no encontrado")
        session["empresa_id"] = libro_de(grupo, u["id"])
    return jsonify({"ok": True})


@app.post("/api/instructor/reiniciar")
@instructor_requerido
def api_reiniciar_libros():
    """Vuelve a copiar la plantilla en el libro de un integrante. Se pierde lo que había registrado."""
    e = empresa_actual()
    grupo = gid(e)
    lid = libro_de(grupo, int(request.get_json(force=True).get("usuario_id") or 0), crear=False)
    if lid:
        vaciar_libro(lid)
        clonar_libro(grupo, lid)
        db().execute("UPDATE empresas SET tocado=0 WHERE id=?", (lid,))
        db().commit()
    return jsonify({"ok": True})


# ---------------------------------------------------------------- empresa de ejemplo
def crear_empresa_ejemplo(uid):
    """Comercializadora con un mes de movimientos y su extracto, para practicar o mostrar en clase."""
    con = db()
    n = con.execute("SELECT COUNT(*) FROM empresas WHERE nombre LIKE 'Papelería El Cuaderno%'").fetchone()[0]
    nombre = "Papelería El Cuaderno SAS" + (f" ({n + 1})" if n else "")
    y, m = date.today().year, date.today().month
    pm = f"{y - 1}-12" if m == 1 else f"{y}-{m - 1:02d}"  # mes anterior completo
    F = lambda d: f"{pm}-{d:02d}"
    eid = con.execute("INSERT INTO empresas(nombre,nit,direccion,ciudad,telefono,actividad,responsable_iva,fecha_inicio,creado) VALUES(?,?,?,?,?,?,?,?,?)",
                      (nombre, "901.456.789-3", "Calle 10 # 5-21", "Valledupar", "605 5801234", "Comercio de papelería y útiles escolares", 1, F(1), ahora())).lastrowid
    con.execute("UPDATE empresas SET codigo=? WHERE id=?", (nuevo_codigo(), eid))
    con.executemany("INSERT INTO cuentas(empresa_id,codigo,nombre,naturaleza) VALUES(?,?,?,?)", [(eid, *c) for c in PUC])
    T = {}
    for tipo, doc, nom in [("cliente", "222222222222", "Consumidor final"), ("cliente", "900.111.222-1", "Colegio San José"),
                           ("cliente", "1.065.432.100", "Diana Molina"), ("cliente", "900.333.444-5", "Colegio Santa Fe SAS"),
                           ("proveedor", "800.555.666-7", "Distribuidora La Economía SAS"), ("proveedor", "830.777.888-9", "Papeles del Caribe SAS"),
                           ("proveedor", "900.999.000-1", "Inmobiliaria Centro SAS")]:
        T[nom] = con.execute("INSERT INTO terceros(empresa_id,tipo,doc,nombre) VALUES(?,?,?,?)", (eid, tipo, doc, nom)).lastrowid
    P = {}
    for cod, nom, precio, costo, stock in [("CU100", "Cuaderno 100 hojas", 6500, 3800, 200), ("LAP12", "Caja de lápices x12", 9800, 5600, 80),
                                            ("RES500", "Resma papel carta", 24000, 17500, 60), ("MAR", "Marcador borrable", 4200, 2300, 150)]:
        P[cod] = con.execute("INSERT INTO productos(empresa_id,codigo,nombre,precio,costo,iva,stock) VALUES(?,?,?,?,?,?,?)",
                             (eid, cod, nom, precio, costo, 19, 0)).lastrowid
    bid = con.execute("INSERT INTO bancos(empresa_id,nombre,numero,tipo,cuenta,saldo_inicial,fecha_inicial) VALUES(?,?,?,?,?,?,?)",
                      (eid, "Bancolombia", "123-456789-01", "Cuenta corriente", "111005", 35000000, F(1))).lastrowid
    inv = 200 * 3800 + 80 * 5600 + 60 * 17500 + 150 * 2300
    did_si, _ = crear_documento(eid, "CC", F(1), [
        dict(cuenta="110505", concepto="Saldo inicial de caja", debito=2500000),
        dict(cuenta="111005", banco_id=bid, concepto="Saldo inicial Bancolombia", debito=35000000),
        dict(cuenta="143505", concepto="Inventario inicial de mercancías", debito=inv),
        dict(cuenta="310505", concepto="Aporte de los socios", credito=37500000 + inv)], uid,
        dict(total=37500000 + inv), "Saldos iniciales", "SALDO INICIAL")
    for cod, st, cu in [("CU100", 200, 3800), ("LAP12", 80, 5600), ("RES500", 60, 17500), ("MAR", 150, 2300)]:
        kx_entrada(eid, P[cod], did_si, F(1), "SI", "Saldo inicial", st, st * cu)
    it = lambda cod, c: {"producto_id": P[cod], "cantidad": c}
    registrar_venta(eid, "POS", {"fecha": F(3), "items": [it("CU100", 10), it("MAR", 6)], "medio": "efectivo", "recibido": 120000}, uid)
    registrar_venta(eid, "POS", {"fecha": F(4), "items": [it("LAP12", 3), it("CU100", 4)], "medio": "tarjeta", "banco_id": bid}, uid)
    fv1, _ = registrar_venta(eid, "FV", {"fecha": F(5), "tercero_id": T["Colegio San José"], "forma": "credito", "items": [it("CU100", 60), it("RES500", 10)]}, uid)
    registrar_traslado(eid, {"fecha": F(6), "valor": 1800000, "origen": "efectivo", "destino": "banco", "destino_banco": bid, "concepto": "Consignación del efectivo de caja"}, uid)
    fc1, _ = registrar_compra(eid, {"fecha": F(8), "tercero_id": T["Papeles del Caribe SAS"], "forma": "credito", "referencia": "FE-2250",
                                    "items": [{"producto_id": P["RES500"], "cantidad": 40, "precio": 17500, "iva": 19}], "retencion_pct": 2.5}, uid)
    registrar_compra(eid, {"fecha": F(9), "tercero_id": T["Inmobiliaria Centro SAS"], "forma": "contado", "medio": "banco", "banco_id": bid,
                           "referencia": "FE-8812", "items": [{"cuenta": "512010", "descripcion": "Arriendo del local", "cantidad": 1, "precio": 1500000, "iva": 0}]}, uid)
    registrar_cobro_pago(eid, "RC", {"fecha": F(12), "tercero_id": T["Colegio San José"], "valor": 500000, "medio": "banco", "banco_id": bid,
                                     "aplica_a": fv1, "referencia": "Transferencia"}, uid)
    registrar_venta(eid, "FV", {"fecha": F(15), "tercero_id": T["Diana Molina"], "forma": "contado", "medio": "transferencia", "banco_id": bid,
                                "items": [it("LAP12", 10), it("MAR", 20)]}, uid)
    registrar_cobro_pago(eid, "CE", {"fecha": F(20), "tercero_id": T["Papeles del Caribe SAS"], "valor": 600000, "medio": "banco", "banco_id": bid,
                                     "aplica_a": fc1, "referencia": "0001", "cheque": True}, uid)
    registrar_venta(eid, "FV", {"fecha": F(27), "tercero_id": T["Colegio Santa Fe SAS"], "forma": "contado", "medio": "transferencia", "banco_id": bid,
                                "items": [it("RES500", 15)]}, uid)
    registrar_traslado(eid, {"fecha": F(28), "valor": 700000, "origen": "efectivo", "destino": "banco", "destino_banco": bid, "concepto": "Consignación del efectivo de caja"}, uid)
    # extracto: queda en tránsito la consignación del día 28 y el cheque del día 20 sin cobrar
    filas = []
    for r in libro_banco(bid, pm):
        if (r["ext_ref"] or (r["deb"] and r["fecha"] == F(28)) or r["doc"].upper().startswith("CH")):
            continue
        desc = "Consignación en efectivo" if "CONS" in r["doc"] else ("Transferencia enviada" if r["cred"] else "Abono recibido") + f" - {r['det']}"
        filas.append({"id": "x" + secrets.token_hex(4), "fecha": r["fecha"], "desc": desc[:80], "deb": r["cred"], "cred": r["deb"]})
    salidas = sum(f["deb"] for f in filas)
    filas += [{"id": "x" + secrets.token_hex(4), "fecha": F(28), "desc": "GMF 4 x 1.000", "deb": round(salidas * 0.004), "cred": 0},
              {"id": "x" + secrets.token_hex(4), "fecha": F(28), "desc": "Cuota de manejo", "deb": 18000, "cred": 0},
              {"id": "x" + secrets.token_hex(4), "fecha": F(28), "desc": "IVA cuota de manejo", "deb": 3420, "cred": 0},
              {"id": "x" + secrets.token_hex(4), "fecha": F(28), "desc": "Intereses cuenta", "deb": 0, "cred": 12000},
              {"id": "x" + secrets.token_hex(4), "fecha": F(28), "desc": "Consignación de otro cliente", "deb": 0, "cred": 250000, "error": True}]
    filas.sort(key=lambda f: f["fecha"])
    con.execute("INSERT INTO extractos(empresa_id,banco_id,periodo,saldo_inicial,filas,publicado,actualizado) VALUES(?,?,?,?,?,?,?)",
                (eid, bid, pm, 35000000, json.dumps(filas, ensure_ascii=False), 1, ahora()))
    con.commit()
    return eid


# ================================================================ v1.8 EJERCICIOS CON CLAVE Y REVISIÓN APRENDIZ POR APRENDIZ
# Igual que en Activos II: el instructor hace la solución en «Mi libro» (o sube la clave en Excel) y cada ejercicio
# compara, a una fecha de corte, los saldos de las cuentas del libro de cada integrante contra esa clave.
import excel_simple  # noqa: E402
from flask import Response  # noqa: E402

PARTES = [("11", "Efectivo: caja y bancos"), ("13", "Cuentas por cobrar"), ("14", "Inventarios"), ("15", "Propiedad, planta y equipo"),
          ("1", "Otros activos"), ("22", "Proveedores"), ("23", "Cuentas por pagar"), ("24", "Impuestos (IVA y otros)"),
          ("2", "Otros pasivos"), ("3", "Patrimonio"), ("4", "Ingresos"), ("5", "Gastos"), ("6", "Costo de ventas"), ("7", "Costos de producción")]


PARTES = [("11", "Efectivo: caja y bancos"), ("13", "Cuentas por cobrar"), ("14", "Inventarios (cuentas)"), ("15", "Propiedad, planta y equipo"),
          ("16", "Intangibles"), ("17", "Diferidos"), ("1", "Otros activos"), ("22", "Proveedores"), ("23", "Cuentas por pagar"), ("24", "Impuestos (IVA y otros)"),
          ("2", "Otros pasivos"), ("3", "Patrimonio"), ("4", "Ingresos"), ("5", "Gastos"), ("6", "Costo de ventas"), ("7", "Costos de producción")]


def parte_de(k):
    """Parte del taller a la que pertenece un punto que se revisa (para ver qué partes logró cada aprendiz)."""
    if k.startswith("k"):
        return "Kárdex de inventarios"
    cta = k[1:]
    for pre, nom in PARTES:
        if cta.startswith(pre):
            return nom
    return "Otras cuentas"


def puntos_libro(eid, hasta):
    con = db()
    out = {}
    nombres = {r["codigo"]: r["nombre"] for r in con.execute("SELECT codigo,nombre FROM cuentas WHERE empresa_id=?", (eid,))}
    for r in con.execute("SELECT a.cuenta, SUM(a.debito)-SUM(a.credito) s FROM asientos a JOIN documentos d ON d.id=a.documento_id "
                         "WHERE a.empresa_id=? AND d.estado='activo' AND a.fecha<=? GROUP BY a.cuenta", (eid, hasta)):
        if abs(r["s"] or 0) > 0.5:
            out["c" + r["cuenta"]] = {"etiqueta": f"Cuenta {r['cuenta']} {nombres.get(r['cuenta'], '')}", "valor": r["s"], "cant": None}
    for p in con.execute("SELECT id, codigo, nombre FROM productos WHERE empresa_id=?", (eid,)):
        k = con.execute("SELECT saldo_cant, saldo_total FROM kardex WHERE producto_id=? AND fecha<=? ORDER BY id DESC LIMIT 1", (p["id"], hasta)).fetchone()
        if k and (abs(k["saldo_cant"]) > 1e-9 or abs(k["saldo_total"]) > 0.5):
            out["k" + (p["codigo"] or p["nombre"])] = {"etiqueta": f"Kárdex {p['codigo'] or ''} {p['nombre']}", "valor": k["saldo_total"], "cant": k["saldo_cant"]}
    return out


def _clave_puntos(ej):
    if ej.get("clave_json"):
        try:
            return json.loads(ej["clave_json"]).get("puntos") or {}
        except ValueError:
            return {}
    cache = g.setdefault("_claves", {})
    k = (ej["clave_id"], ej["hasta"])
    if k not in cache:
        cache[k] = puntos_libro(ej["clave_id"], ej["hasta"]) if ej["clave_id"] else None
    return cache[k]


def comparar(ej, libro_id, con_clave=False):
    clave = _clave_puntos(ej)
    if clave is None:
        return {"correctas": 0, "total": 0, "items": [], "sin_clave": True}
    mio = puntos_libro(libro_id, ej["hasta"]) if libro_id else {}
    if not any(k[:1] == "k" for k in clave):  # la clave no revisa kárdex: no se cuenta (claves viejas de Activos I)
        mio = {k: v for k, v in mio.items() if k[:1] != "k"}
    items = []
    for k in sorted(set(clave) | set(mio), key=lambda x: (x[0] != "c", x)):
        c, m = clave.get(k), mio.get(k)
        ok = bool(c and m and abs(c["valor"] - m["valor"]) <= 1 and (c["cant"] is None or abs((c["cant"] or 0) - (m["cant"] or 0)) < 1e-6))
        it = {"clave": k, "etiqueta": (c or m)["etiqueta"] + ("" if c else " (no debería tener saldo)"), "ok": ok, "parte": parte_de(k),
              "mio": m["valor"] if m else 0, "mio_cant": m["cant"] if m else None}
        if con_clave:
            it["correcto"] = c["valor"] if c else 0
            it["correcto_cant"] = c["cant"] if c else None
        items.append(it)
    ok = sum(1 for i in items if i["ok"])
    return {"correctas": ok, "total": len(items), "items": items, "cuadro": bool(items) and ok == len(items)}


def faltan_cortas(r):
    """v-pendientes (2026-11-26): nombres cortos de los saldos que NO cuadran (para ver rápido qué le falta a cada aprendiz)."""
    out = []
    for i in r.get("items") or []:
        if i.get("ok"):
            continue
        et = re.sub(r"^Cuenta\s+\d+\s*", "", i.get("etiqueta") or "").replace(" (no debería tener saldo)", "").strip() or i.get("etiqueta") or ""
        out.append(et + (" (le sobra)" if "(no debería tener saldo)" in (i.get("etiqueta") or "") else ""))
    return out


def extras_caja(ej, clave_libro, libro):
    """Otras cosas que pide un ejercicio de caja: cerrar el turno del POS y, si el título habla de arqueo, el acta firmada."""
    out = []
    try:
        con = db()
        if not clave_libro or not con.execute("SELECT 1 FROM pos_turnos WHERE empresa_id=? LIMIT 1", (clave_libro,)).fetchone():
            return out
        ab = cer = 0
        if libro:
            ab = con.execute("SELECT COUNT(*) FROM pos_turnos WHERE empresa_id=? AND estado='abierto'", (libro,)).fetchone()[0]
            cer = con.execute("SELECT COUNT(*) FROM pos_turnos WHERE empresa_id=? AND estado='cerrado'", (libro,)).fetchone()[0]
        out.append({"ok": bool(cer) and not ab, "txt": "Abrir y cerrar el turno de caja del POS",
                    "det": (f"{cer} turno(s) cerrado(s)" + (f", {ab} todavía abierto(s)" if ab else "")) if (cer or ab) else "no ha abierto ningún turno"})
        if "arqueo" in (ej.get("titulo") or "").lower():
            try:
                n = con.execute("SELECT COUNT(*) FROM pos_arqueos WHERE libro_id=? AND estado='cerrado' AND acta_numero IS NOT NULL", (libro,)).fetchone()[0] if libro else 0
                curso = con.execute("SELECT COUNT(*) FROM pos_arqueos WHERE libro_id=? AND estado NOT IN ('cerrado','anulado')", (libro,)).fetchone()[0] if libro else 0
                out.append({"ok": bool(n), "txt": "Arqueo de caja con acta firmada",
                            "det": f"{n} acta(s) firmada(s)" if n else ("hay un arqueo sin terminar (falta firmar el acta)" if curso else "no tiene acta de arqueo")})
            except Exception:
                pass
    except Exception:
        pass
    return out


def ejercicios_de(grupo, solo_publicados):
    ficha = ficha_de_empresa(grupo) if grupo else ficha_actual()
    # Para el aprendiz solo existen los ejercicios publicados cuya práctica está ABIERTA (v1.57: la cerrada no aparece en ninguna parte)
    q = "SELECT * FROM ejercicios WHERE COALESCE(ficha_id,1)=?" + (" AND publicado=1 AND COALESCE(practica_activa,0)=1" if solo_publicados else "") + " ORDER BY orden, hasta, id"
    out = []
    for ej in rows(db().execute(q, (ficha,))):
        gs = json.loads(ej["grupos"] or "[]")
        if grupo is None or not gs or grupo in gs:
            out.append(ej)
    return out


def practica_oculta(libro_id):
    """True si ese libro es la práctica de un ejercicio cerrado (o no publicado): el aprendiz no la ve en ninguna parte."""
    if not libro_id:
        return False
    r = db().execute("SELECT x.publicado, COALESCE(x.practica_activa,0) act FROM empresas e JOIN ejercicios x ON x.id=e.ejercicio_id WHERE e.id=?",
                     (libro_id,)).fetchone()
    return bool(r) and not (r["publicado"] and r["act"])


def avance_ejercicio(ej, grupo):
    ints = []
    for u in aprendices_empresa(grupo):
        r = comparar(ej, libro_de(grupo, u["id"], crear=False, xid=ej["id"]))
        ints.append({"id": u["id"], "nombre": u["nombre"] or u["username"], "correctas": r["correctas"], "total": r["total"], "cuadro": r.get("cuadro", False), "faltan": faltan_cortas(r)})
    return {"integrantes": ints, "cuadraron": sum(1 for x in ints if x["cuadro"]),
            "completo": bool(ints) and all(x["cuadro"] for x in ints), "sin_clave": not (ej["clave_id"] or ej.get("clave_json"))}


@app.get("/api/ejercicios")
@login_requerido
def api_ejercicios():
    ins = g.u["role"] == "instructor"
    grupo = None
    if not ins or session.get("empresa_id"):
        e = empresa_actual()
        grupo = gid(e) if e else None
    out = []
    for ej in ejercicios_de(grupo, not ins):
        x = {k: ej[k] for k in ("id", "titulo", "hasta", "publicado", "clave_id", "orden", "practica_activa")}
        x["grupos"] = json.loads(ej["grupos"] or "[]")
        if grupo:
            x["avance"] = avance_ejercicio(ej, grupo)
            if not ins:
                r = comparar(ej, libro_de(grupo, g.u["id"], crear=False, xid=ej["id"]))
                x["mio"] = {"correctas": r["correctas"], "total": r["total"], "cuadro": r.get("cuadro", False)}
        if ins:
            b = base_practica(ej["id"])
            x["base"] = dict(db().execute("""SELECT (SELECT COUNT(*) FROM bancos WHERE empresa_id=?) bancos,
                (SELECT COUNT(*) FROM terceros WHERE empresa_id=?) terceros, (SELECT COUNT(*) FROM productos WHERE empresa_id=?) productos,
                (SELECT COUNT(*) FROM documentos WHERE empresa_id=? AND referencia IN (?,?) AND estado='activo') iniciales""",
                (b, b, b, b, *DOCS_DE_INICIO)).fetchone()) if b else None
            x["clave_excel"] = bool(ej.get("clave_json"))
            c = db().execute("SELECT e.nombre, u.nombre un FROM empresas e LEFT JOIN users u ON u.id=e.dueno_id WHERE e.id=?", (ej["clave_id"],)).fetchone() if ej["clave_id"] else None
            x["clave_nombre"] = f"{c['un'] or 'Instructor'} · {c['nombre']}" if c else None
            if ej.get("clave_json"):
                x["clave_nombre"] = "Excel · " + (json.loads(ej["clave_json"]).get("fuente") or "archivo")
        out.append(x)
    return jsonify({"ejercicios": out, "grupo": grupo})


@app.get("/api/ejercicios/<int:xid>")
@login_requerido
def api_ejercicio(xid):
    ej = db().execute("SELECT * FROM ejercicios WHERE id=?", (xid,)).fetchone()
    if not ej:
        abort(404)
    ej = dict(ej)
    ins = g.u["role"] == "instructor"
    e = empresa_actual()
    if not e:
        return err("Entre primero a una empresa")
    grupo = gid(e)
    if not ins and not corrigiendo() and not (ej["publicado"] and ej.get("practica_activa")):
        abort(404)
    if ins:
        uid = request.args.get("usuario_id", type=int)
        if uid:  # el aprendiz se revisa con SU empresa, no con la que el instructor tenga abierta
            ua = db().execute("SELECT empresa_id FROM users WHERE id=? AND role='aprendiz'", (uid,)).fetchone()
            if ua and ua["empresa_id"]:
                grupo = ua["empresa_id"]
        libro = libro_de(grupo, uid, crear=False, xid=ej["id"]) if uid else (libro_de(grupo, g.u["id"], crear=False, xid=ej["id"]) or e["id"])
    else:
        uid, libro = g.u["id"], libro_de(grupo, g.u["id"], crear=False, xid=ej["id"])
    r = comparar(ej, libro, con_clave=ins)
    return jsonify({"id": ej["id"], "titulo": ej["titulo"], "hasta": ej["hasta"], "usuario_id": uid, "resultado": r,
                    "avance": avance_ejercicio(ej, grupo)})


def _datos_ejercicio(d):
    titulo = (d.get("titulo") or "").strip()
    if not titulo:
        abort(400, "Escriba el nombre del ejercicio (por ejemplo: Sesión 2 · Ventas y compras de noviembre)")
    hasta = fecha_ok(d.get("hasta"))
    clave = d.get("clave_id") or None
    if clave and not db().execute("SELECT 1 FROM empresas WHERE id=?", (clave,)).fetchone():
        abort(400, "Libro clave no encontrado")
    grupos = [int(x) for x in (d.get("grupos") or []) if str(x).isdigit()]
    return titulo, hasta, int(clave) if clave else None, json.dumps(grupos), 1 if d.get("publicado", True) else 0, int(num(d.get("orden")))


@app.post("/api/instructor/ejercicios")
@instructor_requerido
def api_crear_ejercicio():
    t = _datos_ejercicio(request.get_json(force=True))
    cur = db().execute("INSERT INTO ejercicios(titulo,hasta,clave_id,grupos,publicado,orden,creado,ficha_id) VALUES(?,?,?,?,?,?,?,?)", t + (ahora(), ficha_actual()))
    db().commit()
    return jsonify({"ok": True, "id": cur.lastrowid})


@app.put("/api/instructor/ejercicios/<int:xid>")
@instructor_requerido
def api_editar_ejercicio(xid):
    t = _datos_ejercicio(request.get_json(force=True))
    db().execute("UPDATE ejercicios SET titulo=?, hasta=?, clave_id=?, grupos=?, publicado=?, orden=? WHERE id=?", t + (xid,))
    db().commit()
    return jsonify({"ok": True})


@app.delete("/api/instructor/ejercicios/<int:xid>")
@instructor_requerido
def api_borrar_ejercicio(xid):
    for r in db().execute("SELECT id FROM empresas WHERE ejercicio_id=?", (xid,)).fetchall():
        vaciar_libro(r["id"])
        db().execute("DELETE FROM empresas WHERE id=?", (r["id"],))
    db().execute("DELETE FROM ejercicios WHERE id=?", (xid,))
    db().commit()
    return jsonify({"ok": True})


@app.get("/api/instructor/claves")
@instructor_requerido
def api_claves():
    """Libros que pueden servir de clave: «Mi libro» del instructor en cada empresa."""
    f = ficha_actual()
    r = rows(db().execute("SELECT e.id, e.nombre || COALESCE(' (práctica «' || x.titulo || '»)', '') nombre, e.grupo_id FROM empresas e "
                          "JOIN users u ON u.id=e.dueno_id JOIN empresas p ON p.id=e.grupo_id LEFT JOIN ejercicios x ON x.id=e.ejercicio_id "
                          "WHERE u.role='instructor' AND p.ficha_id=? ORDER BY e.nombre, e.ejercicio_id", (f,)))
    grupos = rows(db().execute("SELECT id, nombre FROM empresas WHERE grupo_id IS NULL AND ficha_id=? ORDER BY id", (f,)))
    return jsonify({"claves": r, "grupos": grupos})


def _sin_tildes(x):
    import unicodedata
    return "".join(c for c in unicodedata.normalize("NFD", str(x or "")).lower() if unicodedata.category(c) != "Mn").strip()


def leer_clave_excel(stream):
    """Filas «Cuenta | código | nombre | saldo débito | saldo crédito» (o código y saldo directamente)."""
    puntos = {}
    for _, filas in excel_simple.leer(stream):
        for f in filas:
            f = list(f) + [None] * 6
            if _sin_tildes(f[0]) == "cuenta":
                cod = str(f[1] if f[1] is not None else "").strip()
                if cod.endswith(".0"):
                    cod = cod[:-2]
                if cod:
                    puntos["c" + cod] = {"etiqueta": f"Cuenta {cod} {f[2] or ''}".strip(), "valor": num(f[3]) - num(f[4]), "cant": None}
            elif re.fullmatch(r"\d{4,10}(\.0)?", str(f[0] or "").strip()):
                cod = str(f[0]).strip().replace(".0", "")
                nums = [x for x in f[1:6] if isinstance(x, (int, float))]
                nombre = next((x for x in f[1:3] if isinstance(x, str)), "")
                nums = [x for x in f[1:9] if isinstance(x, (int, float))]
                if nums:
                    # balance de prueba con movimientos y saldos: se toman las dos últimas columnas (saldo débito y saldo crédito)
                    v = nums[-2] - nums[-1] if len(nums) >= 4 else (nums[0] - nums[1] if len(nums) >= 2 else nums[0])
                    puntos["c" + cod] = {"etiqueta": f"Cuenta {cod} {nombre}".strip(), "valor": v, "cant": None}
    # si vienen subtotales (clase, grupo, cuenta) junto con las subcuentas, se quedan solo las subcuentas
    cods = [k[1:] for k in puntos]
    puntos = {k: v for k, v in puntos.items() if not any(o != k[1:] and o.startswith(k[1:]) for o in cods)}
    return {k: v for k, v in puntos.items() if abs(v["valor"] or 0) > 0.5}


@app.get("/api/instructor/plantilla_clave.xlsx")
@instructor_requerido
def api_plantilla_clave():
    """Excel en blanco para escribir la solución: una fila por cuenta del plan de cuentas."""
    filas = [["#Solución del ejercicio"], ["#Escriba el saldo final de cada cuenta en la columna de débito o de crédito. Deje en blanco las que quedan en cero. Puede agregar filas con otras cuentas."], [],
             ["#Tipo", "Código", "Nombre", "Saldo débito", "Saldo crédito"]]
    for cod, nombre, _ in PUC:
        filas.append(["Cuenta", cod, nombre, None, None])
    datos = excel_simple.escribir([("Clave", filas, [10, 12, 44, 16, 16])])
    return Response(datos, mimetype="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                    headers={"Content-Disposition": 'attachment; filename="Plantilla_solucion_ejercicio.xlsx"'})


@app.post("/api/instructor/ejercicios/<int:xid>/clave_excel")
@instructor_requerido
def api_clave_excel(xid):
    if not db().execute("SELECT 1 FROM ejercicios WHERE id=?", (xid,)).fetchone():
        abort(404)
    f = request.files.get("archivo")
    if not f or not (f.filename or "").lower().endswith((".xlsx", ".xlsm")):
        return err("Suba un archivo de Excel (.xlsx)")
    try:
        puntos = leer_clave_excel(f.stream)
    except Exception:
        return err("No se pudo leer ese Excel. Ábralo, guárdelo de nuevo como .xlsx e inténtelo otra vez.")
    if not puntos:
        return err("El Excel no tiene filas de clave. Descargue la plantilla y llénela (Cuenta, código, nombre, débito, crédito).")
    db().execute("UPDATE ejercicios SET clave_json=? WHERE id=?", (json.dumps({"puntos": puntos, "fuente": f.filename, "fecha": ahora()}, ensure_ascii=False), xid))
    db().commit()
    return jsonify({"ok": True, "puntos": len(puntos)})


@app.delete("/api/instructor/ejercicios/<int:xid>/clave_excel")
@instructor_requerido
def api_quitar_clave_excel(xid):
    db().execute("UPDATE ejercicios SET clave_json=NULL WHERE id=?", (xid,))
    db().commit()
    return jsonify({"ok": True})


# v1.48 / v2.27: botón «Eliminar la clave»: el ejercicio queda sin clave (ni libro ni Excel) y se puede cargar después.
@app.delete("/api/instructor/ejercicios/<int:xid>/clave")
@instructor_requerido
def api_eliminar_clave(xid):
    db().execute("UPDATE ejercicios SET clave_id=NULL, clave_json=NULL WHERE id=?", (xid,))
    db().commit()
    return jsonify({"ok": True})


@app.get("/api/instructor/ejercicios/<int:xid>/clave.xlsx")
@instructor_requerido
def api_bajar_clave(xid):
    ej = db().execute("SELECT * FROM ejercicios WHERE id=?", (xid,)).fetchone()
    if not ej:
        abort(404)
    ej = dict(ej)
    puntos = _clave_puntos(ej) or {}
    filas = [[f"#Clave · {ej['titulo']}"], [f"Saldos con corte al {ej['hasta']}. Puede cambiar los valores o agregar filas y volver a subir el archivo como clave."], [],
             ["#Tipo", "Código", "Nombre", "Saldo débito", "Saldo crédito"]]
    for k in sorted(puntos):
        p = puntos[k]
        v = round(p["valor"], 2)
        filas.append(["Cuenta", k[1:], re.sub(r"^Cuenta\s+\S+\s*", "", p["etiqueta"]), v if v > 0 else None, -v if v < 0 else None])
    datos = excel_simple.escribir([("Clave", filas, [10, 12, 40, 16, 16])])
    nombre = re.sub(r"[^A-Za-z0-9_-]+", "_", "Clave_" + ej["titulo"])[:60] + ".xlsx"
    return Response(datos, mimetype="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                    headers={"Content-Disposition": f'attachment; filename="{nombre}"'})


def _conciliaciones_de(grupo, uid):
    """Estado de los 5 pasos de cada conciliación publicada para un aprendiz."""
    out = []
    for x in db().execute("SELECT x.banco_id, x.periodo, b.nombre FROM extractos x JOIN bancos b ON b.id=x.banco_id "
                          "WHERE x.empresa_id=? AND x.publicado=1 ORDER BY x.periodo, b.nombre", (grupo,)).fetchall():
        try:
            av = avance_grupo(grupo, x["banco_id"], x["periodo"])
        except Exception:
            continue
        m = next((i for i in av["integrantes"] if i["id"] == uid), None)
        if m:
            out.append({"banco": x["nombre"], "periodo": x["periodo"], "hechos": m["hechos"], "total": len(PASOS_CONC),
                        "pasos": [{"paso": k, "ok": m["pasos"][k]["ok"], "intentos": m["pasos"][k]["intentos"]} for k in PASOS_CONC]})
    return out


def _docs_por_tipo(eid, hasta):
    return {r["tipo"]: r["n"] for r in db().execute(
        "SELECT tipo, COUNT(*) n FROM documentos WHERE empresa_id=? AND estado='activo' AND fecha<=? GROUP BY tipo", (eid, hasta))}


@app.post("/api/practica/entrar")
@login_requerido
def api_entrar_practica():
    """Entra al libro de práctica del ejercicio: otra empresa aparte, copia de la plantilla. El taller general no se toca."""
    xid = int(request.get_json(force=True).get("ejercicio_id") or 0)
    session.pop("practica", None)
    session.pop("practica_ver", None)
    e = empresa_actual()
    grupo = gid(e)
    ej = next((x for x in ejercicios_de(grupo, g.u["role"] != "instructor" and not corrigiendo()) if x["id"] == xid), None)
    if not ej:
        abort(404, "Ese ejercicio no está disponible para esta empresa")
    if g.u["role"] != "instructor" and not ej.get("practica_activa") and not corrigiendo():
        return err("La práctica de este ejercicio todavía está cerrada. El instructor la abre cuando vayan a hacerla.")
    session["practica"] = xid
    libro_de(grupo, g.u["id"], xid=xid)
    return jsonify({"ok": True})


@app.post("/api/instructor/ejercicios/<int:xid>/practica")
@instructor_requerido
def api_activar_practica(xid):
    """Abre o cierra la práctica para los aprendices. Al cerrarla, quien esté adentro vuelve al taller principal; lo que hizo se guarda."""
    db().execute("UPDATE ejercicios SET practica_activa=? WHERE id=?", (1 if request.get_json(force=True).get("activa") else 0, xid))
    db().commit()
    return jsonify({"ok": True})


@app.post("/api/instructor/ejercicios/<int:xid>/reiniciar_practicas")
@instructor_requerido
def api_reiniciar_practicas(xid):
    """Vuelve a poner en todas las prácticas de los aprendices los datos iniciales del instructor (borra lo que registraron ahí)."""
    return jsonify({"ok": True, "n": resincronizar_practicas(xid, todas=True)})


@app.post("/api/practica/salir")
@login_requerido
def api_salir_practica():
    session.pop("practica", None)
    return jsonify({"ok": True})


@app.post("/api/practica/reiniciar")
@login_requerido
def api_reiniciar_practica():
    e = empresa_actual()
    if not e.get("ejercicio_id") or e.get("dueno_id") != g.u["id"]:
        return err("Primero entre a la práctica")
    vaciar_libro(e["id"])
    llenar_practica(e["id"], e["ejercicio_id"], g.u["id"])
    db().execute("UPDATE empresas SET tocado=0 WHERE id=?", (e["id"],))
    db().commit()
    g.emp = None
    return jsonify({"ok": True})


@app.get("/api/instructor/revision")
@instructor_requerido
def api_revision():
    out = []
    for e in rows(db().execute("SELECT id, nombre FROM empresas WHERE grupo_id IS NULL AND ficha_id=? ORDER BY nombre", (ficha_actual(),))):
        exs = ejercicios_de(e["id"], False)
        aps = []
        for u in aprendices_empresa(e["id"]):
            res = {}
            libro = False
            for ej in exs:
                lp = libro_de(e["id"], u["id"], crear=False, xid=ej["id"])
                libro = libro or bool(lp)
                r = comparar(ej, lp)
                res[ej["id"]] = {"correctas": r["correctas"], "total": r["total"], "cuadro": r.get("cuadro", False), "sin_clave": r.get("sin_clave", False),
                                 "faltan": faltan_cortas(r), "empezo": bool(lp)}
            conc = _conciliaciones_de(e["id"], u["id"])
            aps.append({"id": u["id"], "nombre": u["nombre"] or u["username"], "tiene_libro": bool(libro), "ej": res, "asientos": resumen_asientos(u["id"], e["id"]),
                        "conc": {"hechos": sum(c["hechos"] for c in conc), "total": sum(c["total"] for c in conc)} if conc else None})
        out.append({"id": e["id"], "nombre": e["nombre"], "aprendices": aps,
                    "ejercicios": [{"id": x["id"], "titulo": x["titulo"], "hasta": x["hasta"], "sin_clave": not (x["clave_id"] or x.get("clave_json"))} for x in exs]})
    return jsonify({"empresas": out})


@app.get("/api/instructor/revision/<int:uid>")
@instructor_requerido
def api_revision_aprendiz(uid):
    u = db().execute("SELECT id, nombre, username, empresa_id FROM users WHERE id=? AND role='aprendiz'", (uid,)).fetchone()
    if not u or not u["empresa_id"]:
        abort(404, "Aprendiz no encontrado o sin empresa")
    grupo = u["empresa_id"]
    emp = db().execute("SELECT nombre FROM empresas WHERE id=?", (grupo,)).fetchone()
    libro = libro_de(grupo, uid, crear=False)
    exs = []
    for ej in ejercicios_de(grupo, False):
        lp = libro_de(grupo, uid, crear=False, xid=ej["id"])
        r = comparar(ej, lp, con_clave=True)
        r["empezo"] = bool(lp)
        docs = None
        if ej["clave_id"] and not ej.get("clave_json"):
            dk, dm = _docs_por_tipo(ej["clave_id"], ej["hasta"]), (_docs_por_tipo(lp, ej["hasta"]) if lp else {})
            docs = [{"tipo": t, "nombre": NOMBRE_DOC.get(t, t), "clave": dk.get(t, 0), "mio": dm.get(t, 0)} for t in sorted(set(dk) | set(dm))]
        exs.append({"id": ej["id"], "titulo": ej["titulo"], "hasta": ej["hasta"], "publicado": ej["publicado"], "resultado": r, "documentos": docs,
                    "extras": extras_caja(ej, ej["clave_id"], lp)})
    return jsonify({"aprendiz": {"id": u["id"], "nombre": u["nombre"] or u["username"]}, "empresa": {"id": grupo, "nombre": emp["nombre"] if emp else ""},
                    "tiene_libro": bool(libro), "companeros": [{"id": c["id"], "nombre": c["nombre"] or c["username"]} for c in aprendices_empresa(grupo)],
                    "ejercicios": exs, "conciliaciones": _conciliaciones_de(grupo, uid),
                    "asientos": resumen_asientos(uid, grupo), "asientos_docs": detalle_asientos(uid, grupo)})



# ================================================================ v1.31 PRÁCTICA DE CLASE: ARQUEO DE CAJA Y CONCILIACIÓN
# Se crea sola si existe practica_clase.json ({"fichas": [1, 2]}) junto a este archivo: un ejercicio por ficha (cerrado),
# con la práctica del instructor como clave (datos iniciales + movimientos + ajuste de arqueo + nota bancaria) y el extracto publicado.
TITULO_PRACTICA_AC = "Arqueo de caja y conciliación bancaria · noviembre"


def crear_practica_arqueo(fid, xid_existente=None):
    con = db()
    if not xid_existente and con.execute("SELECT 1 FROM ejercicios WHERE ficha_id=? AND titulo=?", (fid, TITULO_PRACTICA_AC)).fetchone():
        return None
    gr = con.execute("SELECT id FROM empresas WHERE grupo_id IS NULL AND ficha_id=? ORDER BY id LIMIT 1", (fid,)).fetchone()
    ins = con.execute("SELECT * FROM users WHERE role='instructor' ORDER BY id LIMIT 1").fetchone()
    if not gr or not ins:
        return None
    uid = ins["id"]
    g.u = dict(ins)
    if xid_existente:
        xid = xid_existente
    else:
        orden = (con.execute("SELECT MAX(orden) FROM ejercicios").fetchone()[0] or 0) + 1
        xid = con.execute("INSERT INTO ejercicios(titulo,hasta,clave_id,grupos,publicado,orden,creado,ficha_id,practica_activa) VALUES(?,?,?,?,?,?,?,?,0)",
                          (TITULO_PRACTICA_AC, "2026-11-30", None, "[]", 1, orden, ahora(), fid)).lastrowid
    eid = libro_de(gr["id"], uid, xid=xid)
    con.execute("UPDATE empresas SET tocado=1 WHERE id=?", (eid,))
    F = lambda d: f"2026-11-{d:02d}"
    T = {}
    for tipo, doc, nom in [("cliente", "900.123.456-7", "Colegio Los Andes"), ("cliente", "901.222.333-4", "Tienda Escolar La 14"),
                           ("proveedor", "800.444.555-6", "Distribuidora Escolar del Meta SAS"), ("proveedor", "900.777.888-9", "Inmobiliaria Centro SAS"),
                           ("proveedor", "892.000.111-2", "Electrificadora del Meta SA")]:
        T[nom] = con.execute("INSERT INTO terceros(empresa_id,tipo,doc,nombre) VALUES(?,?,?,?)", (eid, tipo, doc, nom)).lastrowid
    P = {}
    for cod, nom, precio, costo, stock in [("CU100", "Cuaderno 100 hojas", 6500, 3800, 300), ("LAP12", "Caja de lápices x12", 9800, 5600, 100),
                                            ("RES500", "Resma papel carta", 24000, 17500, 80), ("MAR", "Marcador borrable", 4200, 2300, 200)]:
        P[cod] = con.execute("INSERT INTO productos(empresa_id,codigo,nombre,precio,costo,iva,stock) VALUES(?,?,?,?,?,?,?)",
                             (eid, cod, nom, precio, costo, 19, stock)).lastrowid
        v = stock * costo
        crear_documento(eid, "CC", F(1), [dict(cuenta="143505", concepto=f"Inventario inicial {nom}", debito=v),
                                          dict(cuenta="310505", concepto=f"Aporte en mercancías {nom}", credito=v)], uid, {"total": v},
                        f"Inventario inicial: {stock:g} un. de {nom} a {costo:,.0f}", "INV. INICIAL")
    bid = con.execute("INSERT INTO bancos(empresa_id,nombre,numero,tipo,cuenta,saldo_inicial,fecha_inicial) VALUES(?,?,?,?,?,?,?)",
                      (eid, "Banco de Bogotá", "456-78901-2", "Cuenta corriente", "111005", 9000000, F(1))).lastrowid
    crear_documento(eid, "CC", F(1), [
        dict(cuenta="110505", concepto="Saldo inicial de caja", debito=2000000),
        dict(cuenta="111005", banco_id=bid, concepto="Saldo inicial Banco de Bogotá", debito=9000000),
        dict(cuenta="130505", concepto="Saldo inicial cartera Tienda Escolar La 14", debito=714000, tercero_id=T["Tienda Escolar La 14"]),
        dict(cuenta="310505", concepto="Aporte de los socios", credito=11714000)], uid, dict(total=11714000), "Saldos iniciales", "SALDO INICIAL")
    it = lambda cod, c: {"producto_id": P[cod], "cantidad": c}
    # movimientos del mes (la clave)
    fc1, _ = registrar_compra(eid, {"fecha": F(3), "tercero_id": T["Distribuidora Escolar del Meta SAS"], "forma": "credito", "referencia": "FE-3301",
                                    "items": [{"producto_id": P["CU100"], "cantidad": 200, "precio": 3800, "iva": 19}]}, uid)
    registrar_cobro_pago(eid, "CE", {"fecha": F(5), "tercero_id": T["Inmobiliaria Centro SAS"], "valor": 1800000, "medio": "banco", "banco_id": bid,
                                     "cuenta": "512010", "concepto": "Arriendo del local noviembre", "referencia": "0101", "cheque": True}, uid)
    registrar_venta(eid, "FV", {"fecha": F(10), "tercero_id": T["Colegio Los Andes"], "forma": "contado", "medio": "transferencia", "banco_id": bid,
                                "items": [it("CU100", 150), it("RES500", 40)]}, uid)
    tid = con.execute("INSERT INTO pos_turnos(empresa_id,usuario_id,fecha,abierto,estado,base,base_billetes,obs_apertura) VALUES(?,?,?,?,?,?,?,?)",
                      (eid, uid, F(13), ahora(), "abierto", 200000, "{}", "Base inicial de $ 200.000")).lastrowid
    for items, pagos in [([it("CU100", 10), it("MAR", 5)], [{"medio": "efectivo", "valor": 102340}]),
                         ([it("CU100", 20)], [{"medio": "tarjeta_debito", "valor": 154700, "banco_id": bid}]),
                         ([it("RES500", 6)], [{"medio": "efectivo", "valor": 171360}]),
                         ([it("MAR", 10)], [{"medio": "efectivo", "valor": 49980}])]:
        did, _ = registrar_venta(eid, "POS", {"fecha": F(13), "items": items, "pagos": pagos}, uid)
        con.execute("UPDATE documentos SET turno_id=? WHERE id=?", (tid, did))
    t = dict(con.execute("SELECT * FROM pos_turnos WHERE id=?", (tid,)).fetchone())
    res = resumen_turno(t)
    real = res["esperado"] - 12300
    res["ajuste"] = ajuste_arqueo(eid, t, real - res["esperado"], "cajero")
    con.execute("UPDATE pos_turnos SET estado='cerrado', cerrado=?, esperado=?, real=?, diferencia=?, conteo=?, obs_cierre=?, resumen=?, cerrado_por=? WHERE id=?",
                (ahora(), res["esperado"], real, real - res["esperado"], "{}", "Faltan $ 12.300; responde el cajero",
                 json.dumps(res, ensure_ascii=False), uid, tid))
    registrar_traslado(eid, {"fecha": F(14), "valor": 1000000, "origen": "efectivo", "destino": "banco", "destino_banco": bid}, uid)
    registrar_cobro_pago(eid, "CE", {"fecha": F(18), "tercero_id": T["Distribuidora Escolar del Meta SAS"], "valor": 904400, "medio": "banco", "banco_id": bid,
                                     "aplica_a": fc1, "referencia": "0102", "cheque": True}, uid)
    registrar_cobro_pago(eid, "CE", {"fecha": F(21), "tercero_id": T["Electrificadora del Meta SA"], "valor": 386000, "medio": "banco", "banco_id": bid,
                                     "cuenta": "513530", "concepto": "Energía eléctrica octubre", "referencia": "Transferencia"}, uid)
    registrar_traslado(eid, {"fecha": F(29), "valor": 800000, "origen": "efectivo", "destino": "banco", "destino_banco": bid}, uid)
    # extracto del banco: cheque 0102 sin cobrar, consignación del 29 en tránsito, notas del banco y un error del banco
    X = lambda dia, desc, deb=0, cred=0, error=False: dict({"id": "x" + secrets.token_hex(4), "fecha": F(dia), "desc": desc, "deb": deb, "cred": cred},
                                                            **({"error": True} if error else {}))
    filas = [X(7, "Cheque pagado No. 0101", deb=1800000), X(10, "Abono transferencia Colegio Los Andes", cred=2302650),
             X(13, "Abono ventas datáfono (tarjeta débito)", cred=154700), X(14, "Consignación en efectivo", cred=1000000),
             X(21, "Transferencia enviada Electrificadora del Meta", deb=386000), X(25, "Transferencia recibida Tienda Escolar La 14", cred=714000),
             X(27, "Cheque pagado No. 0099", deb=95000, error=True), X(30, "Comisión datáfono", deb=2320), X(30, "Cuota de manejo", deb=18500),
             X(30, "GMF 4 x 1.000", deb=8744), X(30, "Intereses de la cuenta", cred=4860)]
    con.execute("INSERT INTO extractos(empresa_id,banco_id,periodo,saldo_inicial,filas,publicado,actualizado) VALUES(?,?,?,?,?,?,?)",
                (eid, bid, "2026-11", 9000000, json.dumps(filas, ensure_ascii=False), 1, ahora()))
    # nota bancaria de la clave (lo que debe quedar después de conciliar)
    crear_documento(eid, "NB", F(30), [
        dict(cuenta="111005", banco_id=bid, concepto="Transferencia recibida Tienda Escolar La 14", debito=714000),
        dict(cuenta="130505", concepto="Abono Tienda Escolar La 14", credito=714000, tercero_id=T["Tienda Escolar La 14"]),
        dict(cuenta="111005", banco_id=bid, concepto="Intereses de la cuenta", debito=4860),
        dict(cuenta="421005", concepto="Intereses de la cuenta", credito=4860),
        dict(cuenta="530515", concepto="Comisión datáfono", debito=2320),
        dict(cuenta="530505", concepto="Cuota de manejo", debito=18500),
        dict(cuenta="511595", concepto="GMF 4 x 1.000", debito=8744),
        dict(cuenta="111005", banco_id=bid, concepto="Notas débito del banco", credito=29564)], uid,
        dict(banco_id=bid, total=748424), "Ajustes de la conciliación de Banco de Bogotá · 2026-11", "Conciliación 2026-11")
    con.execute("UPDATE ejercicios SET clave_id=? WHERE id=?", (eid, xid))
    con.commit()
    return xid


def _practica_de_clase():
    ruta = os.path.join(AQUI, "practica_clase.json")
    if not os.path.exists(ruta):
        return
    hechos = []
    try:
        with open(ruta, encoding="utf-8") as f:
            cfg = json.load(f)
        with app.test_request_context("/"):
            for fid in cfg.get("fichas") or []:
                try:
                    hechos.append(f"ficha {fid}: ejercicio {crear_practica_arqueo(int(fid))}")
                except Exception as ex:
                    db().rollback()
                    hechos.append(f"ficha {fid}: ERROR {ex!r}")
                    app.logger.exception("practica de clase")
    except Exception as ex:
        hechos.append(f"ERROR {ex!r}")
    with open(ruta + ".aplicado.txt", "w", encoding="utf-8") as f:
        f.write("\n".join(hechos))
    os.replace(ruta, ruta + ".aplicado")


_practica_de_clase()


# v1.44: cargar el arqueo y la conciliación de noviembre en un ejercicio que ya existe (cargar_ejercicio.json {"ejercicios": [5]}).
# La práctica del instructor queda como clave y base; las prácticas de aprendices SIN documentos se vuelven a llenar con esa base.
def cargar_arqueo_en_ejercicio(xid):
    con = db()
    ej = con.execute("SELECT * FROM ejercicios WHERE id=?", (xid,)).fetchone()
    if not ej:
        return "no existe"
    ya = con.execute("SELECT e.id FROM empresas e JOIN users u ON u.id=e.dueno_id WHERE e.ejercicio_id=? AND u.role='instructor'", (xid,)).fetchone()
    if ya and con.execute("SELECT (SELECT COUNT(*) FROM documentos WHERE empresa_id=?) + (SELECT COUNT(*) FROM productos WHERE empresa_id=?) "
                          "+ (SELECT COUNT(*) FROM bancos WHERE empresa_id=?)", (ya["id"],) * 3).fetchone()[0]:
        return f"la práctica del instructor ({ya['id']}) ya tiene datos; no se hizo nada"
    crear_practica_arqueo(ej["ficha_id"] or 1, xid_existente=xid)
    con.execute("UPDATE ejercicios SET clave_json=NULL, hasta='2026-11-30' WHERE id=?", (xid,))
    hechos = []
    for r in con.execute("""SELECT e.id, e.dueno_id FROM empresas e JOIN users u ON u.id=e.dueno_id WHERE e.ejercicio_id=? AND u.role!='instructor'
                            AND NOT EXISTS (SELECT 1 FROM documentos d WHERE d.empresa_id=e.id)""", (xid,)).fetchall():
        vaciar_libro(r["id"])
        llenar_practica(r["id"], xid, r["dueno_id"])
        con.execute("UPDATE empresas SET tocado=0 WHERE id=?", (r["id"],))
        hechos.append(r["id"])
    con.commit()
    clave = con.execute("SELECT clave_id FROM ejercicios WHERE id=?", (xid,)).fetchone()[0]
    return f"clave {clave}; prácticas de aprendices llenadas: {hechos}"


def _cargar_ejercicio():
    ruta = os.path.join(AQUI, "cargar_ejercicio.json")
    if not os.path.exists(ruta):
        return
    hechos = []
    try:
        with open(ruta, encoding="utf-8") as f:
            cfg = json.load(f)
        with app.test_request_context("/"):
            for xid in cfg.get("ejercicios") or []:
                try:
                    hechos.append(f"ejercicio {xid}: {cargar_arqueo_en_ejercicio(int(xid))}")
                except Exception as ex:
                    db().rollback()
                    hechos.append(f"ejercicio {xid}: ERROR {ex!r}")
                    app.logger.exception("cargar ejercicio")
    except Exception as ex:
        hechos.append(f"ERROR {ex!r}")
    with open(ruta + ".aplicado.txt", "w", encoding="utf-8") as f:
        f.write("\n".join(hechos))
    os.replace(ruta, ruta + ".aplicado")



# ================================================================ PROGRAMA ÚNICO (2026-11-29): lo que traía Activos II
# Kárdex (promedio/PEPS), devoluciones con kárdex, toma física y deterioro, activos fijos y depreciación, estados financieros,
# caso El Progreso y las prácticas de kárdex y de activos fijos. Ahora está en los dos talleres.

# ================================================================ devoluciones
def _ya_devuelto(fid, pid):
    tot = 0
    for r in db().execute("SELECT detalle FROM documentos WHERE aplica_a=? AND tipo IN ('NCV','NCC') AND estado='activo'", (fid,)):
        for it in json.loads(r["detalle"] or "[]"):
            if it.get("producto_id") == pid:
                tot += it["cantidad"]
    return tot


def registrar_devolucion(eid, tipo, d, uid):
    """NCV: el cliente nos devuelve mercancía. NCC: devolvemos mercancía al proveedor."""
    fecha = fecha_ok(d.get("fecha") or hoy())
    con = db()
    f = con.execute("SELECT * FROM documentos WHERE id=? AND empresa_id=? AND estado='activo'", (d.get("aplica_a"), eid)).fetchone()
    if not f or (tipo == "NCV" and f["tipo"] not in ("FV", "POS")) or (tipo == "NCC" and f["tipo"] not in ("FC", "DS")):
        abort(400, "Escoja la factura de la que se devuelve la mercancía")
    det = json.loads(f["detalle"] or "[]")
    fitems = det.get("items", []) if isinstance(det, dict) else det
    t = tercero_ok(eid, f["tercero_id"])
    items, base_t, iva_t, ret_t = [], 0, 0, 0
    for it in d.get("items") or []:
        cant = num(it.get("cantidad"))
        if cant <= 0:
            continue
        fi = next((x for x in fitems if x.get("producto_id") == int(it.get("producto_id") or 0) and x.get("clase", "mercancia") == "mercancia"), None)
        if not fi:
            abort(400, "Ese producto no está en la factura")
        if cant > fi["cantidad"] - _ya_devuelto(f["id"], fi["producto_id"]) + 1e-9:
            abort(400, f"No puede devolver más de lo facturado de {fi['nombre']} (quedan {fi['cantidad'] - _ya_devuelto(f['id'], fi['producto_id']):g})")
        base = pesos(fi["base"] * cant / fi["cantidad"])
        v_iva = pesos(base * fi["iva_pct"] / 100)
        ret_pct = (f["retencion"] or 0) / f["subtotal"] * 100 if f["subtotal"] else 0
        ret = pesos(base * ret_pct / 100)
        items.append({"producto_id": fi["producto_id"], "nombre": fi["nombre"], "cantidad": cant, "precio": fi.get("precio"),
                      "base": base, "iva": v_iva, "iva_pct": fi["iva_pct"], "retencion": ret,
                      "costo_unit": fi.get("costo_unit") if tipo == "NCV" else base / cant,
                      "consumo": fi.get("consumo")})
        base_t += base
        iva_t += v_iva
        ret_t += ret
    if not items:
        abort(400, "Escriba la cantidad que se devuelve")
    neto = base_t + iva_t - ret_t
    medio, banco_id = None, None
    if f["forma"] == "credito":
        contra = dict(cuenta="130505" if tipo == "NCV" else "220505")
    else:
        medio = d.get("medio") or "banco"
        cta, banco_id = cuenta_medio(eid, medio, d.get("banco_id"))
        contra = dict(cuenta=cta, banco_id=banco_id)
    if tipo == "NCV":
        lineas = [dict(cuenta="417505", concepto=f"Devolución de {f['numero']}", debito=base_t)]
        if iva_t:
            lineas.append(dict(cuenta=CT["iva_gen"], concepto="IVA de la devolución", debito=iva_t))
        if ret_t:
            lineas.append(dict(cuenta="135515", concepto="Reverso retención que nos practicaron", credito=ret_t))
        lineas.append(dict(contra, concepto=f"Devolución {t['nombre']}", credito=neto))
    else:
        lineas = [dict(contra, concepto=f"Devolución a {t['nombre']}", debito=neto)]
        if ret_t:
            lineas.append(dict(cuenta="236540", concepto="Reverso de la retención", debito=ret_t))
        lineas.append(dict(cuenta="143505", concepto=f"Devolución de mercancía {f['numero']}", credito=base_t))
        if iva_t:
            lineas.append(dict(cuenta=CT["iva_desc"], concepto="Reverso IVA descontable", credito=iva_t))
    cab = dict(tercero_id=t["id"], forma=f["forma"], medio=medio, banco_id=banco_id, subtotal=base_t, iva=iva_t,
               retencion=0, total=neto, aplica_a=f["id"] if f["forma"] == "credito" else None, detalle=items)
    obs = (d.get("observaciones") or "").strip() or f"Devolución de la factura {f['numero']} {f['referencia'] or ''}".strip()
    did, numero = crear_documento(eid, tipo, fecha, lineas, uid, cab, obs, f["numero"])
    if f["forma"] != "credito":
        db().execute("UPDATE documentos SET aplica_a=? WHERE id=?", (f["id"], did))
    costo_t = 0
    for it in items:
        if tipo == "NCV":
            cu = it.get("costo_unit") or 0
            consumo = None
            if metodo_inv(eid) == "peps" and it.get("consumo"):
                # vuelven las unidades de las primeras capas que salieron, hasta completar la cantidad
                falta, consumo = it["cantidad"], []
                for c, v in it["consumo"]:
                    if falta <= 0:
                        break
                    tt = min(falta, c)
                    consumo.append([tt, v if tt == c else r0(v * tt / c)])
                    falta -= tt
                total = sum(v for _, v in consumo)
            else:
                total = r0(it["cantidad"] * cu)
            kx_entrada(eid, it["producto_id"], did, fecha, "Dev. venta", f"{numero} {t['nombre']}", it["cantidad"], total, capas_volver=consumo)
            it["costo"] = total
            costo_t += total
        else:
            kx_salida(eid, it["producto_id"], did, fecha, "Dev. compra", f"{numero} {t['nombre']}", it["cantidad"], cu_fijo=it["costo_unit"])
    if tipo == "NCV" and costo_t:
        for cta, deb, cre, txt in (("143505", costo_t, 0, "Vuelve la mercancía al inventario al costo"), (CT["costo_venta"], 0, costo_t, "Menor costo de ventas")):
            db().execute("INSERT INTO asientos(documento_id,empresa_id,fecha,cuenta,tercero_id,concepto,debito,credito) VALUES(?,?,?,?,?,?,?,?)",
                         (did, eid, fecha, cta, t["id"], txt, deb, cre))
    db().execute("UPDATE documentos SET detalle=? WHERE id=?", (json.dumps(items, ensure_ascii=False), did))
    return did, numero


# ================================================================ ajustes de inventario: toma física y deterioro
def registrar_ajuste(eid, d, uid):
    fecha = fecha_ok(d.get("fecha") or hoy())
    p = producto_de(eid, d.get("producto_id"))
    clase = d.get("clase")
    if clase == "toma":
        contado = num(d.get("contado"), -1)
        if contado < 0:
            abort(400, "Escriba la cantidad contada en la toma física")
        dif = round(contado - (p["stock"] or 0), 6)
        if dif == 0:
            abort(400, "No hay diferencia entre el kárdex y la toma física")
        did, numero = crear_documento(eid, "AJ", fecha, [dict(cuenta="143505", concepto="temporal", debito=1), dict(cuenta="143505", concepto="temporal", credito=1)],
                                      uid, dict(total=0), d.get("observaciones"), "Toma física")
        db().execute("DELETE FROM asientos WHERE documento_id=?", (did,))
        if dif < 0:
            v, _ = kx_salida(eid, p["id"], did, fecha, "Faltante", f"{numero} toma física", -dif)
            lineas = [("529595", v, 0, f"Faltante de {-dif:g} {p['nombre']}"), ("143505", 0, v, "Salida por faltante")]
        else:
            cu = (p["valor"] / p["stock"]) if p["stock"] else (p["costo"] or 0)
            if metodo_inv(eid) == "peps":
                capas = json.loads(p["capas"] or "[]")
                cu = capas[-1][1] / capas[-1][0] if capas else cu
            v = kx_entrada(eid, p["id"], did, fecha, "Sobrante", f"{numero} toma física", dif, r0(dif * cu))
            lineas = [("143505", v, 0, f"Sobrante de {dif:g} {p['nombre']}"), ("425035", 0, v, "Sobrante de inventario")]
        for cta, deb, cre, txt in lineas:
            db().execute("INSERT INTO asientos(documento_id,empresa_id,fecha,cuenta,concepto,debito,credito) VALUES(?,?,?,?,?,?,?)",
                         (did, eid, fecha, cta, txt, deb, cre))
        det = dict(clase="toma", producto_id=p["id"], nombre=p["nombre"], kardex=p["stock"], contado=contado, diferencia=dif, valor=v)
        db().execute("UPDATE documentos SET detalle=?, total=? WHERE id=?", (json.dumps(det, ensure_ascii=False), v, did))
        return did, numero
    if clase == "vnr":
        precio, gastos = num(d.get("precio_estimado")), num(d.get("costos_venta"))
        if precio <= 0:
            abort(400, "Escriba el precio de venta estimado")
        vnr = precio - gastos
        stock, valor = p["stock"] or 0, p["valor"] or 0
        necesario = max(0, r0(valor - stock * vnr))
        ajuste = necesario - (p["deterioro"] or 0)
        if abs(ajuste) < 0.5:
            abort(400, f"No hay ajuste: el deterioro necesario ({cop(necesario)}) ya está registrado")
        if ajuste > 0:
            lineas = [dict(cuenta="529915", concepto=f"Deterioro {p['nombre']}: costo mayor que el VNR", debito=ajuste),
                      dict(cuenta="149905", concepto=f"Deterioro {p['nombre']}", credito=ajuste)]
        else:
            lineas = [dict(cuenta="149905", concepto=f"Reversión del deterioro {p['nombre']}", debito=-ajuste),
                      dict(cuenta="425095", concepto="Recuperación de deterioro de inventarios", credito=-ajuste)]
        det = dict(clase="vnr", producto_id=p["id"], nombre=p["nombre"], cantidad=stock, costo_total=valor, costo_unit=(valor / stock) if stock else 0,
                   precio_estimado=precio, costos_venta=gastos, vnr=vnr, necesario=necesario, anterior=p["deterioro"] or 0, ajuste=ajuste)
        did, numero = crear_documento(eid, "AJ", fecha, lineas, uid, dict(total=abs(ajuste), detalle=det), d.get("observaciones"), "Valor neto realizable")
        db().execute("UPDATE productos SET deterioro=? WHERE id=?", (necesario, p["id"]))
        return did, numero
    abort(400, "Tipo de ajuste inválido")


# ================================================================ ACTIVOS FIJOS E INTANGIBLES
def clase_de(a):
    c = CLASES.get(a["clase"])
    if not c:
        abort(400, "Clase de activo inválida")
    return c


def tabla_anual(a):
    """Proyección anual del método original: [(año, VL inicial, depreciación, acumulada, VL final)]."""
    costo, res = a["costo"] - 0, a["residual"] or 0
    n_m = int(a["vida_meses"] or 0)
    if a["clase"] == "terrenos" or n_m <= 0:
        return []
    anos = math.ceil(n_m / 12)
    imp = costo - res
    met = a["metodo"]
    out, vl, ac = [], costo, 0
    tasa = None
    if met == "saldos_decrecientes":
        tasa = round(1 - (res / costo) ** (1 / anos), 4) if res > 0 and costo > 0 else None
    if met == "doble_saldo":
        tasa = 2 / anos
    suma = anos * (anos + 1) // 2
    for k in range(1, anos + 1):
        if met == "suma_digitos":
            dep = r0(imp * (anos - k + 1) / suma)
        elif met in ("saldos_decrecientes", "doble_saldo") and tasa:
            dep = r0(vl * tasa)
        elif met == "unidades":
            dep = None
        else:
            dep = r0(imp / n_m * min(12, n_m - 12 * (k - 1)))
        if dep is None:
            out.append((k, vl, None, None, None))
            continue
        if k == anos or vl - dep < res:
            dep = vl - res
        ac += dep
        out.append((k, vl, dep, ac, vl - dep))
        vl -= dep
    return out


def tasa_metodo(a):
    anos = math.ceil((a["vida_meses"] or 12) / 12)
    if a["metodo"] == "saldos_decrecientes" and a["residual"] and a["costo"]:
        return round(1 - (a["residual"] / a["costo"]) ** (1 / anos), 4)
    if a["metodo"] == "doble_saldo":
        return 2 / anos
    return None


def acumulada(a, hasta_periodo=None):
    q = ("SELECT COALESCE(SUM(dp.valor),0) FROM depreciaciones dp JOIN documentos d ON d.id=dp.documento_id "
         "WHERE dp.activo_id=? AND d.estado='activo'")
    args = [a["id"]]
    if hasta_periodo:
        q += " AND dp.periodo<=?"
        args.append(hasta_periodo)
    return (a["acum_inicial"] or 0) + (db().execute(q, args).fetchone()[0] or 0)


def ultimo_mes_depreciado(a):
    r = db().execute("SELECT MAX(dp.mes_n) FROM depreciaciones dp JOIN documentos d ON d.id=dp.documento_id WHERE dp.activo_id=? AND d.estado='activo'",
                     (a["id"],)).fetchone()[0]
    return r or 0


def cuota_mes(a, periodo, unidades=None):
    """Cuota de depreciación o amortización del periodo (AAAA-MM). Devuelve (cuota, mes_n, explicación)."""
    if a["clase"] == "terrenos":
        return 0, 0, "Los terrenos no se deprecian"
    if not a["fecha_uso"] or periodo < periodo_de(a["fecha_uso"]):
        return 0, 0, "Todavía no está disponible para usarse"
    n = meses_entre(periodo_de(a["fecha_uso"]), periodo)
    vida = int(a["vida_meses"])
    ac = acumulada(a)
    vl = a["costo"] - ac
    res = a["residual"] or 0
    pendiente = r0(vl - res)
    if pendiente <= 0:
        return 0, n, "Ya está totalmente depreciado"
    if a["re_desde"] and n >= a["re_desde"]:
        vida_r = int(a["re_vida"])
        k = n - a["re_desde"] + 1
        if k > vida_r:
            return 0, n, "Terminó su vida útil"
        cuota = r0((a["re_base"] - a["re_residual"]) / vida_r)
        expl = f"Cambio de estimación: ({cop(a['re_base'])} − {cop(a['re_residual'])}) ÷ {vida_r} meses"
        if k == vida_r:
            cuota = r0(vl - a["re_residual"])
        return max(0, min(cuota, pendiente)), n, expl
    if n > vida:
        return 0, n, "Terminó su vida útil"
    met = a["metodo"]
    imp = a["costo"] - res
    if met == "unidades":
        if unidades is None:
            abort(400, f"Escriba las unidades (km, horas…) que trabajó {a['nombre']} en el mes")
        tarifa = imp / a["unidades_total"] if a["unidades_total"] else 0
        cuota = r0(num(unidades) * tarifa)
        expl = f"{cop(num(unidades))} unidades × {cop(tarifa, 4)} por unidad"
    elif met == "linea_recta":
        cuota = r0(imp / vida)
        expl = f"({cop(a['costo'])} − {cop(res)}) ÷ {vida} meses"
    else:
        k = math.ceil(n / 12)
        tabla = tabla_anual(a)
        anual = tabla[k - 1][2] if k <= len(tabla) else 0
        mes_en_ano = n - 12 * (k - 1)
        cuota = r0(anual / 12)
        if mes_en_ano == 12 or n == vida:
            ya = r0(anual / 12) * (mes_en_ano - 1)
            cuota = anual - ya
        expl = f"Año {k} del método ({METODOS[met]}): {cop(anual)} ÷ 12"
    if n == vida:
        cuota = pendiente
    return max(0, min(cuota, pendiente)), n, expl


def activo_dict(a, periodo=None):
    a = dict(a)
    c = CLASES.get(a["clase"], {})
    a["clase_nombre"] = c.get("nombre", a["clase"])
    a["metodo_nombre"] = METODOS.get(a["metodo"], a["metodo"])
    a["acumulada"] = acumulada(a)
    a["valor_libros"] = a["costo"] - a["acumulada"]
    a["cuenta"] = c.get("activo")
    a["meses_depreciados"] = ultimo_mes_depreciado(a)
    a["intangible"] = a["clase"] == "licencias"
    tasa = tasa_metodo(a)
    a["tasa"] = round(tasa * 100, 2) if tasa else None
    return a


def _lineas_pago(eid, d, total_neto, tercero, concepto):
    forma = "credito" if d.get("forma") == "credito" else "contado"
    if forma == "credito":
        return dict(cuenta="220505", concepto=f"{concepto} - {tercero['nombre']}", credito=total_neto), forma, None, None
    medio = d.get("medio") or "banco"
    cta, bid = cuenta_medio(eid, medio, d.get("banco_id"))
    return dict(cuenta=cta, banco_id=bid, concepto=f"{concepto} - {tercero['nombre']}", credito=total_neto), forma, medio, bid


def _validar_activo(d):
    clase = d.get("clase")
    if clase not in CLASES:
        abort(400, "Escoja la clase de activo")
    met = d.get("metodo") or "linea_recta"
    if met not in METODOS:
        abort(400, "Método inválido")
    vida = int(num(d.get("vida_meses")))
    if clase != "terrenos" and vida <= 0:
        abort(400, "Escriba la vida útil en meses")
    if met == "unidades" and num(d.get("unidades_total")) <= 0:
        abort(400, "Para unidades de producción escriba las unidades totales esperadas (km, horas…)")
    if met == "saldos_decrecientes" and pesos(d.get("residual")) <= 0:
        abort(400, "Saldos decrecientes necesita un valor residual mayor que cero (si no tiene residual use doble saldo decreciente)")
    if clase == "licencias" and met not in ("linea_recta",):
        abort(400, "El intangible se amortiza en línea recta (política de la empresa)")
    area = "ventas" if d.get("area") == "ventas" else "admin"
    return clase, met, vida, area


@app.get("/api/activos")
@login_requerido
def api_activos():
    e = empresa_actual()
    lista = [activo_dict(a) for a in db().execute("SELECT * FROM activos WHERE empresa_id=? AND estado!='anulado' ORDER BY codigo, id", (e["id"],))]
    return jsonify({"activos": lista, "clases": CLASES, "metodos": METODOS})


@app.get("/api/activos/<int:aid>")
@login_requerido
def api_activo(aid):
    e = empresa_actual()
    a = db().execute("SELECT * FROM activos WHERE id=? AND empresa_id=?", (aid, e["id"])).fetchone()
    if not a:
        abort(404)
    out = activo_dict(a)
    mejoras = db().execute("SELECT COALESCE(SUM(n.valor),0) FROM novedades n LEFT JOIN documentos d ON d.id=n.documento_id "
                           "WHERE n.activo_id=? AND n.tipo='mejora' AND (d.estado IS NULL OR d.estado='activo')", (aid,)).fetchone()[0]
    out["tabla"] = tabla_anual(dict(a, costo=a["costo"] - mejoras))
    out["costo_original"] = a["costo"] - mejoras
    out["depreciaciones"] = rows(db().execute(
        "SELECT dp.*, d.numero, d.id doc FROM depreciaciones dp JOIN documentos d ON d.id=dp.documento_id WHERE dp.activo_id=? AND d.estado='activo' ORDER BY dp.periodo", (aid,)))
    out["novedades"] = rows(db().execute(
        "SELECT n.*, d.numero FROM novedades n LEFT JOIN documentos d ON d.id=n.documento_id WHERE n.activo_id=? AND (d.estado IS NULL OR d.estado='activo') ORDER BY n.fecha, n.id", (aid,)))
    if out["documento_id"]:
        dd = db().execute("SELECT numero FROM documentos WHERE id=?", (out["documento_id"],)).fetchone()
        out["documento_numero"] = dd["numero"] if dd else None
    return jsonify(out)


@app.post("/api/activos")
@login_requerido
def api_crear_activo():
    e = empresa_actual()
    exige("activos")
    d = request.get_json(force=True)
    eid = e["id"]
    nombre = (d.get("nombre") or "").strip()
    if not nombre:
        abort(400, "Escriba el nombre del activo")
    clase, met, vida, area = _validar_activo(d)
    c = CLASES[clase]
    fecha = fecha_ok(d.get("fecha") or hoy())
    fecha_uso = fecha_ok(d.get("fecha_uso") or fecha)
    residual = pesos(d.get("residual"))
    modo = d.get("modo") or "compra"
    codigo = (d.get("codigo") or "").strip() or f"{'INT' if clase == 'licencias' else 'PPE'}-{db().execute('SELECT COUNT(*) FROM activos WHERE empresa_id=?', (eid,)).fetchone()[0] + 1:03d}"
    if modo == "inicial":
        costo = pesos(d.get("costo"))
        acum = pesos(d.get("acum_inicial"))
        if costo <= 0:
            abort(400, "Escriba el costo")
        lineas = [dict(cuenta=c["activo"], concepto=f"Saldo inicial {nombre}", debito=costo)]
        if acum and c["acum"]:
            lineas.append(dict(cuenta=c["acum"], concepto=f"Depreciación acumulada inicial {nombre}", credito=acum))
        lineas.append(dict(cuenta="310505", concepto="Aporte de los socios", credito=costo - acum))
        did, numero = crear_documento(eid, "AF", fecha, lineas, g.u["id"], dict(total=costo, detalle={"modo": "inicial"}),
                                      d.get("observaciones") or f"Saldo inicial de {nombre}", codigo)
        detalle = {}
    else:
        t = tercero_ok(eid, d.get("tercero_id"))
        precio = pesos(d.get("precio"))
        if precio <= 0:
            abort(400, "Escriba el precio de compra (sin IVA)")
        iva_pct = num(d.get("iva_pct"), 19)
        trat = d.get("iva_trat") or "costo"
        adic = []
        for x in d.get("adicionales") or []:
            v = pesos(x.get("valor"))
            if v > 0:
                adic.append(dict(descripcion=(x.get("descripcion") or "Costo adicional").strip(), valor=v, iva_pct=num(x.get("iva_pct"))))
        iva = pesos(precio * iva_pct / 100) + sum(pesos(x["valor"] * x["iva_pct"] / 100) for x in adic)
        base = precio + sum(x["valor"] for x in adic)
        costo = base + (iva if trat == "costo" else 0)
        ret_pct = num(d.get("retencion_pct"))
        ret = pesos(precio * ret_pct / 100) if ret_pct else 0
        lineas = [dict(cuenta=c["activo"], concepto=f"{nombre}" + (" (incluye IVA, política: IVA al costo)" if trat == "costo" and iva else ""),
                       debito=costo)]
        if iva and trat != "costo":
            lineas.append(dict(cuenta="135595" if trat == "135595" else CT["iva_desc"],
                               concepto="IVA activo fijo real productivo (art. 258-1 ET)" if trat == "135595" else "IVA descontable", debito=iva))
        if ret:
            lineas.append(dict(cuenta="236540", concepto=f"Retención en la fuente {ret_pct:g}%", credito=ret))
        lp, forma, medio, bid = _lineas_pago(eid, d, base + iva - ret, t, "Compra de activo")
        lineas.append(lp)
        detalle = dict(precio=precio, adicionales=adic, iva=iva, iva_pct=iva_pct, iva_trat=trat, retencion=ret, retencion_pct=ret_pct)
        cab = dict(tercero_id=t["id"], forma=forma, medio=medio, banco_id=bid, subtotal=base, iva=iva, retencion=ret, total=base + iva,
                   detalle=[dict(descripcion=nombre, cantidad=1, precio=precio, base=precio, iva=pesos(precio * iva_pct / 100), cuenta=c["activo"])]
                   + [dict(descripcion=x["descripcion"], cantidad=1, precio=x["valor"], base=x["valor"], iva=pesos(x["valor"] * x["iva_pct"] / 100), cuenta=c["activo"]) for x in adic])
        did, numero = crear_documento(eid, "AF", fecha, lineas, g.u["id"], cab, d.get("observaciones"), (d.get("referencia") or "").strip() or codigo)
        acum = 0
    if residual >= costo and clase != "terrenos":
        abort(400, "El valor residual debe ser menor que el costo")
    cur = db().execute("INSERT INTO activos(empresa_id,codigo,nombre,clase,area,fecha_compra,fecha_uso,costo,residual,vida_meses,metodo,unidades_total,"
                       "acum_inicial,ubicacion,responsable,soporte,documento_id,creado) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                       (eid, codigo, nombre, clase, area, fecha, fecha_uso, costo, residual, vida, met, num(d.get("unidades_total")),
                        acum, d.get("ubicacion"), d.get("responsable"), d.get("soporte") or numero, did, ahora()))
    db().execute("INSERT INTO novedades(empresa_id,activo_id,fecha,tipo,descripcion,valor,documento_id,creado) VALUES(?,?,?,?,?,?,?,?)",
                 (eid, cur.lastrowid, fecha, "alta", "Compra" if modo == "compra" else "Saldo inicial", costo, did, ahora()))
    db().commit()
    return jsonify({"ok": True, "id": cur.lastrowid, "documento": did, "numero": numero})


@app.put("/api/activos/<int:aid>")
@login_requerido
def api_editar_activo(aid):
    e = empresa_actual()
    exige("activos")
    a = db().execute("SELECT * FROM activos WHERE id=? AND empresa_id=?", (aid, e["id"])).fetchone()
    if not a:
        abort(404)
    d = request.get_json(force=True)
    for k in ("nombre", "codigo", "ubicacion", "responsable", "soporte"):
        if k in d:
            db().execute(f"UPDATE activos SET {k}=? WHERE id=?", ((d[k] or "").strip(), aid))
    if "area" in d:
        db().execute("UPDATE activos SET area=? WHERE id=?", ("ventas" if d["area"] == "ventas" else "admin", aid))
    tecnicos = [k for k in ("metodo", "vida_meses", "residual", "unidades_total", "fecha_uso") if k in d]
    if tecnicos:
        if ultimo_mes_depreciado(dict(a)):
            return err("Ya tiene depreciación registrada: para cambiar vida útil o residual use «Cambio de estimación»")
        nd = dict(a)
        nd.update({k: d[k] for k in tecnicos})
        _validar_activo(nd)
        db().execute("UPDATE activos SET metodo=?, vida_meses=?, residual=?, unidades_total=?, fecha_uso=? WHERE id=?",
                     (nd["metodo"], int(num(nd["vida_meses"])), pesos(nd["residual"]), num(nd["unidades_total"]), fecha_ok(nd["fecha_uso"]), aid))
    db().commit()
    return jsonify({"ok": True})


@app.get("/api/depreciacion")
@login_requerido
def api_depreciacion_previa():
    """Vista previa del cierre de un mes: qué activos se deprecian y cuánto."""
    e = empresa_actual()
    p = periodo_valido(request.args.get("periodo") or hoy()[:7])
    unidades = json.loads(request.args.get("unidades") or "{}")
    return jsonify(_calcular_cierre(e["id"], p, unidades, previa=True))


def _calcular_cierre(eid, p, unidades, previa):
    out = []
    for a in db().execute("SELECT * FROM activos WHERE empresa_id=? AND estado='activo' ORDER BY codigo", (eid,)):
        a = dict(a)
        if a["clase"] == "terrenos":
            continue
        ya = db().execute("SELECT d.numero FROM depreciaciones dp JOIN documentos d ON d.id=dp.documento_id WHERE dp.activo_id=? AND dp.periodo=? AND d.estado='activo'",
                          (a["id"], p)).fetchone()
        fila = dict(id=a["id"], codigo=a["codigo"], nombre=a["nombre"], metodo=METODOS[a["metodo"]], clase=a["clase"], area=a["area"],
                    pide_unidades=a["metodo"] == "unidades" and not (a["re_desde"]), ya=ya["numero"] if ya else None)
        if ya:
            fila.update(cuota=0, nota=f"Ya se registró en {ya['numero']}")
        else:
            u = unidades.get(str(a["id"]))
            if fila["pide_unidades"] and (u in (None, "")):
                if previa:
                    fila.update(cuota=None, nota="Escriba las unidades del mes")
                    out.append(fila)
                    continue
            cuota, n, expl = cuota_mes(a, p, u)
            fila.update(cuota=cuota, mes_n=n, nota=expl, unidades=u)
        out.append(fila)
    return {"periodo": p, "filas": out, "total": sum(f["cuota"] or 0 for f in out)}


@app.post("/api/depreciacion")
@login_requerido
def api_depreciar():
    e = empresa_actual()
    exige("activos")
    d = request.get_json(force=True)
    p = periodo_valido(d.get("periodo"))
    calc = _calcular_cierre(e["id"], p, d.get("unidades") or {}, previa=False)
    filas = [f for f in calc["filas"] if f.get("cuota")]
    if not filas:
        return err("No hay nada que depreciar en ese mes (ya se registró o los activos no están en uso)")
    gasto, acum = {}, {}
    for f in filas:
        c = CLASES[f["clase"]]
        cg = c["ven"] if f["area"] == "ventas" else c["adm"]
        gasto[cg] = gasto.get(cg, 0) + f["cuota"]
        acum[c["acum"]] = acum.get(c["acum"], 0) + f["cuota"]
    lineas = [dict(cuenta=k, concepto=f"{'Amortización' if k.startswith(('5165', '5265')) else 'Depreciación'} de {nomb_mes(p)}", debito=v) for k, v in gasto.items()]
    lineas += [dict(cuenta=k, concepto=f"Acumulada {nomb_mes(p)}", credito=v) for k, v in acum.items()]
    did, numero = crear_documento(e["id"], "DEP", fin_de_mes(p), lineas, g.u["id"],
                                  dict(total=calc["total"], detalle=[{k: f.get(k) for k in ("codigo", "nombre", "metodo", "cuota", "unidades", "nota", "mes_n")} for f in filas]),
                                  f"Depreciación y amortización de {nomb_mes(p)}", p)
    for f in filas:
        db().execute("INSERT INTO depreciaciones(empresa_id,activo_id,periodo,mes_n,unidades,valor,documento_id) VALUES(?,?,?,?,?,?,?)",
                     (e["id"], f["id"], p, f["mes_n"], num(f.get("unidades")) if f.get("unidades") not in (None, "") else None, f["cuota"], did))
    db().commit()
    return jsonify({"ok": True, "id": did, "numero": numero})


MESES_N = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"]


def nomb_mes(p):
    return f"{MESES_N[int(p[5:7]) - 1]} de {p[:4]}"


@app.post("/api/activos/<int:aid>/novedad")
@login_requerido
def api_novedad(aid):
    """Mantenimiento (gasto), mejora (mayor valor + nueva estimación) o cambio de estimación."""
    e = empresa_actual()
    exige("activos")
    eid = e["id"]
    a = db().execute("SELECT * FROM activos WHERE id=? AND empresa_id=? AND estado='activo'", (aid, eid)).fetchone()
    if not a:
        abort(404, "Activo no encontrado o ya dado de baja")
    a = dict(a)
    c = CLASES[a["clase"]]
    d = request.get_json(force=True)
    tipo = d.get("tipo")
    fecha = fecha_ok(d.get("fecha") or hoy())
    desc = (d.get("descripcion") or "").strip()
    previo = {k: a[k] for k in ("costo", "re_desde", "re_base", "re_residual", "re_vida")}
    did = numero = None
    valor = 0
    if tipo in ("mantenimiento", "mejora"):
        t = tercero_ok(eid, d.get("tercero_id"))
        valor = pesos(d.get("valor"))
        if valor <= 0:
            abort(400, "Escriba el valor sin IVA")
        iva = pesos(valor * num(d.get("iva_pct"), 19) / 100)
        ret_pct = num(d.get("retencion_pct"))
        ret = pesos(valor * ret_pct / 100) if ret_pct else 0
        if tipo == "mantenimiento":
            cta = ("524540" if a["clase"] == "vehiculos" else "524595") if a["area"] == "ventas" else ("514540" if a["clase"] == "vehiculos" else "514595")
            lineas = [dict(cuenta=cta, concepto=f"Mantenimiento {a['nombre']}: {desc}", debito=valor)]
            if iva:
                lineas.append(dict(cuenta=CT["iva_desc"], concepto="IVA descontable", debito=iva))
            costo_mejora = 0
        else:
            trat = d.get("iva_trat") or "costo"
            costo_mejora = valor + (iva if trat == "costo" else 0)
            lineas = [dict(cuenta=c["activo"], concepto=f"Mejora {a['nombre']}: {desc}", debito=costo_mejora)]
            if iva and trat != "costo":
                lineas.append(dict(cuenta="135595" if trat == "135595" else CT["iva_desc"], concepto="IVA de la mejora", debito=iva))
        if ret:
            lineas.append(dict(cuenta="236540", concepto=f"Retención en la fuente {ret_pct:g}%", credito=ret))
        lp, forma, medio, bid = _lineas_pago(eid, d, valor + iva - ret, t, "Mantenimiento" if tipo == "mantenimiento" else "Mejora")
        lineas.append(lp)
        det = dict(tipo=tipo, activo_id=aid, previo=previo)
        did, numero = crear_documento(eid, "NOV", fecha, lineas, g.u["id"],
                                      dict(tercero_id=t["id"], forma=forma, medio=medio, banco_id=bid, subtotal=valor, iva=iva, retencion=ret, total=valor + iva,
                                           detalle=det), f"{'Mantenimiento' if tipo == 'mantenimiento' else 'Mejora'} de {a['codigo']} {a['nombre']}: {desc}",
                                      (d.get("referencia") or "").strip())
        if tipo == "mejora":
            db().execute("UPDATE activos SET costo=costo+? WHERE id=?", (costo_mejora, aid))
            a["costo"] += costo_mejora
            valor = costo_mejora
    elif tipo != "estimacion":
        abort(400, "Tipo de novedad inválido")
    if tipo in ("mejora", "estimacion"):
        nueva_vida = int(num(d.get("nueva_vida")))
        if nueva_vida <= 0:
            abort(400, "Escriba la vida útil restante en meses (desde el próximo mes que se deprecie)")
        nuevo_res = pesos(d.get("nuevo_residual")) if d.get("nuevo_residual") not in (None, "") else (a["re_residual"] if a["re_desde"] else a["residual"])
        desde = ultimo_mes_depreciado(a) + 1
        base = a["costo"] - acumulada(a)
        if nuevo_res >= base:
            abort(400, "El nuevo residual debe ser menor que el valor en libros")
        db().execute("UPDATE activos SET re_desde=?, re_base=?, re_residual=?, re_vida=? WHERE id=?", (desde, base, nuevo_res, nueva_vida, aid))
        if tipo == "estimacion":
            did, numero = crear_documento(eid, "NOV", fecha, [], g.u["id"], dict(total=0, detalle=dict(tipo=tipo, activo_id=aid, previo=previo)),
                                          f"Cambio de estimación de {a['codigo']} (no genera asiento: cambia la cuota desde el próximo mes)", "", vacio=True)
        desc = (desc + " · " if desc else "") + f"Nueva base {cop(base)}, residual {cop(nuevo_res)}, vida restante {nueva_vida} meses → cuota {cop(r0((base - nuevo_res) / nueva_vida))}"
    db().execute("INSERT INTO novedades(empresa_id,activo_id,fecha,tipo,descripcion,valor,documento_id,creado) VALUES(?,?,?,?,?,?,?,?)",
                 (eid, aid, fecha, tipo, desc, valor, did, ahora()))
    db().commit()
    return jsonify({"ok": True, "id": did, "numero": numero})


@app.post("/api/activos/<int:aid>/retiro")
@login_requerido
def api_retiro(aid):
    """Venta o baja del activo: se cancelan el costo y la depreciación acumulada; la diferencia es utilidad o pérdida."""
    e = empresa_actual()
    exige("activos")
    eid = e["id"]
    a = db().execute("SELECT * FROM activos WHERE id=? AND empresa_id=? AND estado='activo'", (aid, eid)).fetchone()
    if not a:
        abort(404, "Activo no encontrado o ya retirado")
    a = dict(a)
    c = CLASES[a["clase"]]
    d = request.get_json(force=True)
    fecha = fecha_ok(d.get("fecha") or hoy())
    venta = d.get("tipo") == "venta"
    ac = acumulada(a)
    vl = a["costo"] - ac
    lineas = []
    precio = iva = 0
    t = None
    forma, medio, bid = None, None, None
    if venta:
        t = tercero_ok(eid, d.get("tercero_id"))
        precio = pesos(d.get("precio"))
        if precio <= 0:
            abort(400, "Escriba el precio de venta sin IVA")
        iva = pesos(precio * num(d.get("iva_pct"), 19) / 100)
        forma = "credito" if d.get("forma") == "credito" else "contado"
        if forma == "credito":
            lineas.append(dict(cuenta="130505", concepto=f"Venta de {a['nombre']} - {t['nombre']}", debito=precio + iva))
        else:
            medio = d.get("medio") or "banco"
            cta, bid = cuenta_medio(eid, medio, d.get("banco_id"))
            lineas.append(dict(cuenta=cta, banco_id=bid, concepto=f"Venta de {a['nombre']} - {t['nombre']}", debito=precio + iva))
    if ac and c["acum"]:
        lineas.append(dict(cuenta=c["acum"], concepto="Se cancela la depreciación acumulada", debito=ac))
    resultado = precio - vl
    if resultado < 0:
        lineas.append(dict(cuenta="531015", concepto=f"Pérdida en {'venta' if venta else 'retiro'} de {a['nombre']}", debito=-resultado))
    lineas.append(dict(cuenta=c["activo"], concepto=f"Se da de baja {a['codigo']} {a['nombre']}", credito=a["costo"]))
    if iva:
        lineas.append(dict(cuenta=CT["iva_gen"], concepto="IVA generado", credito=iva))
    if resultado > 0:
        lineas.append(dict(cuenta="424504", concepto=f"Utilidad en venta de {a['nombre']}", credito=resultado))
    det = dict(activo_id=aid, costo=a["costo"], acumulada=ac, valor_libros=vl, precio=precio, resultado=resultado, tipo="venta" if venta else "baja")
    did, numero = crear_documento(eid, "VA", fecha, lineas, g.u["id"],
                                  dict(tercero_id=t["id"] if t else None, forma=forma, medio=medio, banco_id=bid, subtotal=precio, iva=iva, total=precio + iva, detalle=det),
                                  (d.get("observaciones") or "").strip() or f"{'Venta' if venta else 'Baja'} de {a['codigo']} {a['nombre']}", (d.get("referencia") or "").strip())
    db().execute("UPDATE activos SET estado=? WHERE id=?", ("vendido" if venta else "baja", aid))
    db().execute("INSERT INTO novedades(empresa_id,activo_id,fecha,tipo,descripcion,valor,documento_id,creado) VALUES(?,?,?,?,?,?,?,?)",
                 (eid, aid, fecha, "venta" if venta else "baja",
                  f"Valor en libros {cop(vl)}; {'utilidad' if resultado > 0 else 'pérdida'} {cop(abs(resultado))}", precio, did, ahora()))
    db().commit()
    return jsonify({"ok": True, "id": did, "numero": numero})

# ================================================================ inventario: kárdex y valor del inventario
@app.get("/api/kardex")
@login_requerido
def api_kardex():
    e = empresa_actual()
    pid = request.args.get("producto_id", type=int)
    p = producto_de(e["id"], pid)
    movs = rows(db().execute("SELECT k.*, d.numero, d.estado FROM kardex k LEFT JOIN documentos d ON d.id=k.documento_id WHERE k.producto_id=? ORDER BY k.id", (pid,)))
    for m in movs:
        m["capas"] = json.loads(m["capas"] or "[]")
    return jsonify({"producto": sin_imagen([dict(p)])[0], "movimientos": movs, "metodo": metodo_inv(e["id"])})


@app.get("/api/inventario")
@login_requerido
def api_inventario():
    e = empresa_actual()
    prods = sin_imagen(rows(db().execute("SELECT * FROM productos WHERE empresa_id=? ORDER BY codigo, nombre", (e["id"],))))
    s = saldos_empresa(e["id"])
    return jsonify({"productos": prods, "metodo": metodo_inv(e["id"]), "cuenta_143505": s.get("143505", 0),
                    "deterioro_149905": -s.get("149905", 0), "suma_kardex": sum(p["valor"] or 0 for p in prods)})

@app.get("/api/estados")
@login_requerido
def api_estados():
    """Estado de situación financiera y estado de resultados resumidos a una fecha."""
    e = empresa_actual()
    hasta = request.args.get("hasta") or "9999-12-31"
    desde = request.args.get("desde") or "0000-01-01"
    con = db()
    nombres = {r["codigo"]: r["nombre"] for r in con.execute("SELECT codigo,nombre FROM cuentas WHERE empresa_id=?", (e["id"],))}

    def saldos(q, args):
        return {r["cuenta"]: r["s"] or 0 for r in con.execute(q, args)}
    base = ("SELECT a.cuenta, SUM(a.debito)-SUM(a.credito) s FROM asientos a JOIN documentos d ON d.id=a.documento_id "
            "WHERE a.empresa_id=? AND d.estado='activo' AND a.fecha<=? {} GROUP BY a.cuenta")
    bal = saldos(base.format(""), (e["id"], hasta))
    res = saldos(base.format("AND a.fecha>=?"), (e["id"], hasta, desde))
    item = lambda c, v: {"cuenta": c, "nombre": nombres.get(c, c), "valor": v}  # noqa: E731
    grupos = {
        "corriente": [item(c, v) for c, v in sorted(bal.items()) if c[:2] in ("11", "12", "13", "14") and abs(v) > 0.5],
        "no_corriente": [item(c, v) for c, v in sorted(bal.items()) if c[:2] in ("15", "16", "17", "18", "19") and abs(v) > 0.5],
        "pasivo": [item(c, -v) for c, v in sorted(bal.items()) if c[0] == "2" and abs(v) > 0.5],
        "patrimonio": [item(c, -v) for c, v in sorted(bal.items()) if c[0] == "3" and abs(v) > 0.5],
        "ingresos": [item(c, -v) for c, v in sorted(res.items()) if c[0] == "4" and abs(v) > 0.5],
        "costos": [item(c, v) for c, v in sorted(res.items()) if c[0] in ("6", "7") and abs(v) > 0.5],
        "gastos": [item(c, v) for c, v in sorted(res.items()) if c[0] == "5" and abs(v) > 0.5],
    }
    util_ejercicio = -sum(v for c, v in bal.items() if c[0] in "4567")
    ventas_netas = -sum(v for c, v in res.items() if c.startswith("41"))
    costo = sum(v for c, v in res.items() if c[0] in "67")
    ub = ventas_netas - costo
    return jsonify({"grupos": grupos, "utilidad_ejercicio": util_ejercicio, "ventas_netas": ventas_netas, "costo_ventas": costo,
                    "utilidad_bruta": ub, "margen_bruto": round(ub / ventas_netas * 100, 2) if ventas_netas else None,
                    "utilidad_periodo": -sum(v for c, v in res.items() if c[0] in "4567"), "desde": desde, "hasta": hasta})

# ================================================================ datos del caso (Asesorías Contables El Progreso S.A.S.)
CASO_TERCEROS = [
    ("proveedor", "800.111.222-1", "Autos del Sur S.A."), ("proveedor", "900.222.333-2", "Tecnología Total S.A.S."),
    ("proveedor", "900.333.444-3", "Muebles y Oficinas S.A.S."), ("proveedor", "900.444.555-4", "POS Tecnología S.A.S."),
    ("proveedor", "900.555.666-5", "Papeles del Valle S.A.S."), ("proveedor", "900.666.777-6", "Transportes Rápidos del Centro"),
    ("proveedor", "830.777.888-7", "Insumos Láser Ltda."), ("proveedor", "900.888.999-8", "Distribuidora Periféricos S.A.S."),
    ("proveedor", "901.999.000-9", "Carrocerías Frío S.A.S."), ("proveedor", "79.456.123", "Taller Automotriz El Piñón"),
    ("proveedor", "901.123.456-0", "Nube Contable S.A.S. (licencias)"), ("proveedor", "899.999.061-9", "Organismo de Tránsito"),
    ("proveedor", "860.002.400-2", "Aseguradora Previsora"),
    ("cliente", "1.098.765.432", "Juan Carlos Pérez Rojas"), ("cliente", "900.765.432-1", "Constructora Horizonte S.A.S."),
    ("cliente", "890.123.987-6", "Supermercado La Economía S.A.S."),
]
CASO_PRODUCTOS = [("P01", "Papel térmico 80 x 70 mm (paquete x 10 rollos)", 42_000, 120, 28_500, "paquete"),
                  ("P02", "Tóner genérico para impresora láser", 68_000, 40, 45_000, "unidad"),
                  ("P03", "Combo teclado y mouse inalámbrico", 35_000, 150, 22_000, "unidad"),
                  ("P04", "Impresora térmica POS 80 mm", 390_000, 8, 250_000, "unidad")]


def cargar_caso(eid, uid, fecha):
    con = db()
    for tipo, doc, nom in CASO_TERCEROS:
        if not con.execute("SELECT 1 FROM terceros WHERE empresa_id=? AND nombre=?", (eid, nom)).fetchone():
            con.execute("INSERT INTO terceros(empresa_id,tipo,doc,nombre) VALUES(?,?,?,?)", (eid, tipo, doc, nom))
    for cod, nom, precio, cant, cu, unidad in CASO_PRODUCTOS:
        if con.execute("SELECT 1 FROM productos WHERE empresa_id=? AND codigo=?", (eid, cod)).fetchone():
            continue
        pid = con.execute("INSERT INTO productos(empresa_id,codigo,nombre,precio,iva,unidad) VALUES(?,?,?,?,?,?)", (eid, cod, nom, precio, 19, unidad)).lastrowid
        v = cant * cu
        did, _ = crear_documento(eid, "CC", fecha, [dict(cuenta="143505", concepto=f"Inventario inicial {nom}", debito=v),
                                                    dict(cuenta="310505", concepto=f"Aporte en mercancías {nom}", credito=v)],
                                 uid, dict(total=v), f"Inventario inicial: {cant} {unidad} de {nom} a {cop(cu)}", "INV. INICIAL")
        kx_entrada(eid, pid, did, fecha, "SI", "Saldo inicial", cant, v)


@app.post("/api/instructor/caso/<int:eid>")
@instructor_requerido
def api_cargar_caso(eid):
    e = db().execute("SELECT * FROM empresas WHERE id=?", (eid,)).fetchone()
    if not e:
        abort(404)
    cargar_caso(eid, g.u["id"], e["fecha_inicio"] or hoy())
    db().commit()
    return jsonify({"ok": True})

# ---------------------------------------------------------------- v2.38 (2026-11-26): práctica de kárdex en el libro de cada aprendiz
# Si la clave (clave_json) trae "solo_clave": true, solo se revisan los puntos de la clave (por ejemplo el kárdex de UN
# producto nuevo); el resto de saldos de la empresa del aprendiz no cuenta. El código del producto se compara sin
# importar mayúsculas, espacios ni guiones.
_comparar_base_v238 = comparar


def _cod_norm(k):
    return re.sub(r"[\s\-_.]+", "", str(k or "")).upper()


def comparar(ej, libro_id, con_clave=False):  # noqa: F811
    try:
        cj = json.loads(ej.get("clave_json") or "null") or {}
    except (ValueError, AttributeError):
        cj = {}
    if not cj.get("solo_clave"):
        return _comparar_base_v238(ej, libro_id, con_clave)
    clave = cj.get("puntos") or {}
    mio = puntos_libro(libro_id, ej["hasta"]) if libro_id else {}
    mio_n = {(k[0], _cod_norm(k[1:])): v for k, v in mio.items()}
    items = []
    for k in sorted(clave, key=lambda x: (x[0] != "c", x)):
        c = clave[k]
        m = mio.get(k) or mio_n.get((k[0], _cod_norm(k[1:])))
        ok = bool(m and abs(c["valor"] - m["valor"]) <= 1 and (c["cant"] is None or abs((c["cant"] or 0) - (m["cant"] or 0)) < 1e-6))
        it = {"clave": k, "etiqueta": c["etiqueta"], "ok": ok, "parte": parte_de(k),
              "mio": m["valor"] if m else 0, "mio_cant": m["cant"] if m else None}
        if con_clave:
            it["correcto"] = c["valor"]
            it["correcto_cant"] = c["cant"]
        items.append(it)
    ok = sum(1 for i in items if i["ok"])
    return {"correctas": ok, "total": len(items), "items": items, "cuadro": bool(items) and ok == len(items)}


def _crear_practica_kardex():
    p = os.path.join(AQUI, "practica_kardex.json")
    if not os.path.exists(p):
        return
    with open(p, encoding="utf-8") as fh:
        cfg = json.load(fh)
    con = sqlite3.connect(DB)
    try:
        marca = "practica_kardex_" + str(cfg.get("id", "1"))
        if con.execute("SELECT 1 FROM settings WHERE k=?", (marca,)).fetchone():
            return
        cj = {"puntos": cfg["puntos"], "fuente": cfg.get("fuente", "Enunciado de la práctica"), "fecha": ahora(), "solo_clave": True}
        cur = con.execute("INSERT INTO ejercicios(titulo,hasta,clave_id,grupos,publicado,orden,creado,clave_json) VALUES(?,?,?,?,?,?,?,?)",
                          (cfg["titulo"], cfg["hasta"], None, "[]", 0, int(cfg.get("orden", 0)), ahora(), json.dumps(cj, ensure_ascii=False)))
        con.execute("INSERT INTO settings(k,v) VALUES(?,?)", (marca, str(cur.lastrowid)))
        con.commit()
    finally:
        con.close()


try:
    _crear_practica_kardex()
except Exception as _e_pk:  # si fallara, el taller sigue igual
    print("Práctica de kárdex no se creó:", _e_pk)


# v2.39 (2026-11-26): la compra de un activo fijo a crédito (documento AF) queda como cuenta por pagar al proveedor
# y se paga desde «Pagos y egresos» escogiéndola en «Factura que se paga» (debita 220505, una sola vez).

# v2.40 (2026-11-26): en la hoja de vida, «Reversar la venta o baja» (anula el VA y el activo vuelve) y «Eliminar este activo»
# (anula la compra AF). La venta de un activo a crédito (VA) se cobra desde Recibos de caja.


# ---------------------------------------------------------------- v2.41 (2026-11-26): editar TODO de un activo ya registrado
# Nombre, clase, área, fechas, proveedor, precio, IVA, costos adicionales, retención, forma de pago, método, vida útil,
# residual, unidades. Se rehace el asiento de la compra (mismo número AF) y se recalculan las depreciaciones ya
# registradas de ese activo (cada DEP se rehace con las cuotas nuevas). Así los libros quedan coherentes.


def _reescribir_lineas(did, eid, fecha, lineas, tercero_id=None):
    con = db()
    lineas = [l for l in lineas if pesos(l.get("debito")) or pesos(l.get("credito"))]
    td = sum(pesos(l.get("debito")) for l in lineas)
    tc = sum(pesos(l.get("credito")) for l in lineas)
    if round(td) != round(tc):
        abort(400, f"El asiento no cuadra: débitos {cop(td)} y créditos {cop(tc)}")
    doc = con.execute("SELECT * FROM documentos WHERE id=?", (did,)).fetchone()
    lin = [dict(cuenta=l["cuenta"], banco_id=l.get("banco_id"), tercero_id=l.get("tercero_id", tercero_id), concepto=l.get("concepto") or "",
                debito=pesos(l.get("debito")), credito=pesos(l.get("credito")), ext_ref=l.get("ext_ref")) for l in lineas]
    if doc["asiento_estado"] == "pendiente":
        con.execute("UPDATE documentos SET asiento_clave=? WHERE id=?", (json.dumps(lin, ensure_ascii=False), did))
        return
    if doc["asiento_clave"]:
        con.execute("UPDATE documentos SET asiento_clave=? WHERE id=?", (json.dumps(lin, ensure_ascii=False), did))
    con.execute("DELETE FROM asientos WHERE documento_id=?", (did,))
    for l in lin:
        con.execute("INSERT INTO asientos(documento_id,empresa_id,fecha,cuenta,banco_id,tercero_id,concepto,debito,credito,ext_ref) VALUES(?,?,?,?,?,?,?,?,?,?)",
                    (did, eid, fecha, l["cuenta"], l["banco_id"], l["tercero_id"], l["concepto"], l["debito"], l["credito"], l["ext_ref"]))


def _rehacer_dep(did, eid):
    """Rehace el asiento de un documento DEP a partir de las cuotas guardadas en la tabla depreciaciones."""
    con = db()
    doc = con.execute("SELECT * FROM documentos WHERE id=?", (did,)).fetchone()
    filas = rows(con.execute("SELECT dp.*, a.codigo, a.nombre, a.clase, a.area, a.metodo FROM depreciaciones dp JOIN activos a ON a.id=dp.activo_id "
                             "WHERE dp.documento_id=? ORDER BY a.codigo", (did,)))
    p = doc["referencia"] or doc["fecha"][:7]
    if not filas:
        con.execute("DELETE FROM asientos WHERE documento_id=?", (did,))
        con.execute("UPDATE documentos SET estado='anulado', total=0, observaciones=COALESCE(observaciones,'') || ? WHERE id=?",
                    (" [Anulado: al editar el activo ya no le quedó ninguna cuota]", did))
        return
    gasto, acum = {}, {}
    for f in filas:
        c = CLASES[f["clase"]]
        cg = c["ven"] if f["area"] == "ventas" else c["adm"]
        gasto[cg] = gasto.get(cg, 0) + f["valor"]
        acum[c["acum"]] = acum.get(c["acum"], 0) + f["valor"]
    try:
        nm_ = nomb_mes(p)
    except Exception:
        nm_ = p
    lineas = [dict(cuenta=k, concepto=f"{'Amortización' if k.startswith(('5165', '5265')) else 'Depreciación'} de {nm_}", debito=v) for k, v in gasto.items()]
    lineas += [dict(cuenta=k, concepto=f"Acumulada {nm_}", credito=v) for k, v in acum.items()]
    viejo = {x.get("codigo"): x for x in (json.loads(doc["detalle"] or "[]") or []) if isinstance(x, dict)}
    det = []
    for f in filas:
        x = dict(viejo.get(f["codigo"]) or {})
        x.update(codigo=f["codigo"], nombre=f["nombre"], metodo=METODOS.get(f["metodo"], f["metodo"]), cuota=f["valor"], unidades=f["unidades"], mes_n=f["mes_n"])
        det.append(x)
    total = sum(f["valor"] for f in filas)
    con.execute("UPDATE documentos SET total=?, detalle=? WHERE id=?", (total, json.dumps(det, ensure_ascii=False), did))
    _reescribir_lineas(did, eid, doc["fecha"], lineas)


def _inferir_compra(a, doc):
    """Datos de la factura del activo para llenar el formulario de edición."""
    out = dict(modo="compra")
    det = json.loads(doc["detalle"] or "[]") if doc else []
    if isinstance(det, dict) and det.get("modo") == "inicial":
        return dict(modo="inicial", costo=a["costo"], acum_inicial=a["acum_inicial"] or 0, observaciones=doc["observaciones"] if doc else "")
    if not doc:
        return out
    if doc["asiento_estado"] == "pendiente" and doc["asiento_clave"]:
        lin = json.loads(doc["asiento_clave"])
    else:
        lin = rows(db().execute("SELECT cuenta, debito, credito FROM asientos WHERE documento_id=?", (doc["id"],)))
    cuentas = {l["cuenta"] for l in lin}
    items = det if isinstance(det, list) else []
    precio = items[0]["precio"] if items else 0
    iva0 = items[0].get("iva", 0) if items else 0
    out.update(tercero_id=doc["tercero_id"], referencia=doc["referencia"], precio=precio,
               iva_pct=round(iva0 * 100 / precio) if precio else 19,
               iva_trat="135595" if "135595" in cuentas else ("descontable" if CT["iva_desc"] in cuentas else "costo"),
               retencion_pct=round((doc["retencion"] or 0) * 100 / precio, 2) if precio and doc["retencion"] else 0,
               adicionales=[dict(descripcion=x.get("descripcion"), valor=x.get("precio"), iva_pct=round(x.get("iva", 0) * 100 / x["precio"]) if x.get("precio") else 0) for x in items[1:]],
               forma=doc["forma"] or "contado", medio=doc["medio"], banco_id=doc["banco_id"], observaciones=doc["observaciones"] or "")
    return out


_api_activo_base_v241 = app.view_functions["api_activo"]


def _api_activo_v241(aid):
    resp = _api_activo_base_v241(aid)
    try:
        data = resp.get_json()
        a = db().execute("SELECT * FROM activos WHERE id=?", (aid,)).fetchone()
        doc = db().execute("SELECT * FROM documentos WHERE id=?", (a["documento_id"],)).fetchone() if a and a["documento_id"] else None
        data["compra"] = _inferir_compra(dict(a), doc)
        return jsonify(data)
    except Exception:
        return resp


app.view_functions["api_activo"] = _api_activo_v241


@app.post("/api/activos/<int:aid>/editar_todo")
@login_requerido
def api_editar_todo_activo(aid):
    e = empresa_actual()
    exige("activos")
    eid = e["id"]
    con = db()
    a = con.execute("SELECT * FROM activos WHERE id=? AND empresa_id=?", (aid, eid)).fetchone()
    if not a:
        abort(404)
    a = dict(a)
    if a["estado"] != "activo":
        return err("Este activo está vendido o dado de baja: primero reverse la venta o baja y después edítelo")
    nov = con.execute("SELECT n.tipo, d.numero FROM novedades n JOIN documentos d ON d.id=n.documento_id WHERE n.activo_id=? AND d.estado='activo' AND n.tipo IN ('mejora','estimacion')",
                      (aid,)).fetchall()
    nov += con.execute("SELECT n.tipo, NULL numero FROM novedades n WHERE n.activo_id=? AND n.documento_id IS NULL AND n.tipo IN ('mejora','estimacion')", (aid,)).fetchall()
    if nov or a["re_desde"]:
        return err("Este activo tiene una mejora o un cambio de estimación registrado"
                   + (f" ({', '.join(x['numero'] for x in nov if x['numero'])})" if any(x['numero'] for x in nov) else "")
                   + ": anúlelo primero, edite el activo y vuelva a registrarlo")
    d = request.get_json(force=True)
    nombre = (d.get("nombre") or "").strip()
    if not nombre:
        abort(400, "Escriba el nombre del activo")
    clase, met, vida, area = _validar_activo(d)
    c = CLASES[clase]
    fecha = fecha_ok(d.get("fecha") or a["fecha_compra"])
    fecha_uso = fecha_ok(d.get("fecha_uso") or fecha)
    residual = pesos(d.get("residual"))
    modo = d.get("modo") or "compra"
    codigo = (d.get("codigo") or "").strip() or a["codigo"]
    doc = con.execute("SELECT * FROM documentos WHERE id=?", (a["documento_id"],)).fetchone() if a["documento_id"] else None
    if not doc or doc["estado"] != "activo":
        return err("No se encontró el documento de la compra de este activo")
    abonado = con.execute("SELECT COALESCE(SUM(total),0) FROM documentos WHERE aplica_a=? AND estado='activo'", (doc["id"],)).fetchone()[0] or 0
    if modo == "inicial":
        costo = pesos(d.get("costo"))
        acum = pesos(d.get("acum_inicial"))
        if costo <= 0:
            abort(400, "Escriba el costo")
        lineas = [dict(cuenta=c["activo"], concepto=f"Saldo inicial {nombre}", debito=costo)]
        if acum and c["acum"]:
            lineas.append(dict(cuenta=c["acum"], concepto=f"Depreciación acumulada inicial {nombre}", credito=acum))
        lineas.append(dict(cuenta="310505", concepto="Aporte de los socios", credito=costo - acum))
        cab = dict(tercero_id=None, forma=None, medio=None, banco_id=None, subtotal=0, iva=0, retencion=0, total=costo, detalle={"modo": "inicial"})
        if abonado:
            return err("La compra tiene pagos aplicados: anúlelos antes de pasarla a saldo inicial")
    else:
        t = tercero_ok(eid, d.get("tercero_id"))
        precio = pesos(d.get("precio"))
        if precio <= 0:
            abort(400, "Escriba el precio de compra (sin IVA)")
        iva_pct = num(d.get("iva_pct"), 19)
        trat = d.get("iva_trat") or "costo"
        adic = []
        for x in d.get("adicionales") or []:
            v = pesos(x.get("valor"))
            if v > 0:
                adic.append(dict(descripcion=(x.get("descripcion") or "Costo adicional").strip(), valor=v, iva_pct=num(x.get("iva_pct"))))
        iva = pesos(precio * iva_pct / 100) + sum(pesos(x["valor"] * x["iva_pct"] / 100) for x in adic)
        base = precio + sum(x["valor"] for x in adic)
        costo = base + (iva if trat == "costo" else 0)
        ret_pct = num(d.get("retencion_pct"))
        ret = pesos(precio * ret_pct / 100) if ret_pct else 0
        lineas = [dict(cuenta=c["activo"], concepto=f"{nombre}" + (" (incluye IVA, política: IVA al costo)" if trat == "costo" and iva else ""), debito=costo)]
        if iva and trat != "costo":
            lineas.append(dict(cuenta="135595" if trat == "135595" else CT["iva_desc"],
                               concepto="IVA activo fijo real productivo (art. 258-1 ET)" if trat == "135595" else "IVA descontable", debito=iva))
        if ret:
            lineas.append(dict(cuenta="236540", concepto=f"Retención en la fuente {ret_pct:g}%", credito=ret))
        lp, forma, medio, bid = _lineas_pago(eid, d, base + iva - ret, t, "Compra de activo")
        lineas.append(lp)
        if abonado and forma != "credito":
            return err("La compra tiene pagos aplicados: no se puede pasar a contado. Anule primero esos pagos")
        if abonado and base + iva - ret < abonado - 0.5:
            return err(f"Ya se le pagaron {cop(abonado)} al proveedor por esta compra: el nuevo valor a pagar no puede ser menor. Anule o ajuste primero esos pagos")
        if abonado and t["id"] != doc["tercero_id"]:
            return err("La compra tiene pagos aplicados a ese proveedor: anúlelos antes de cambiar el proveedor")
        acum = 0
        cab = dict(tercero_id=t["id"], forma=forma, medio=medio, banco_id=bid, subtotal=base, iva=iva, retencion=ret, total=base + iva,
                   detalle=[dict(descripcion=nombre, cantidad=1, precio=precio, base=precio, iva=pesos(precio * iva_pct / 100), cuenta=c["activo"])]
                   + [dict(descripcion=x["descripcion"], cantidad=1, precio=x["valor"], base=x["valor"], iva=pesos(x["valor"] * x["iva_pct"] / 100), cuenta=c["activo"]) for x in adic])
    if residual >= costo and clase != "terrenos":
        abort(400, "El valor residual debe ser menor que el costo")
    # 1) documento de la compra: mismo número, asiento nuevo
    con.execute("UPDATE documentos SET fecha=?, tercero_id=?, forma=?, medio=?, banco_id=?, referencia=?, subtotal=?, iva=?, retencion=?, total=?, detalle=?, observaciones=? WHERE id=?",
                (fecha, cab["tercero_id"], cab["forma"], cab["medio"], cab["banco_id"],
                 (d.get("referencia") or "").strip() or (doc["referencia"] if modo != "inicial" else codigo) or codigo,
                 cab["subtotal"], cab["iva"], cab["retencion"], cab["total"], json.dumps(cab["detalle"], ensure_ascii=False),
                 (d.get("observaciones") or "").strip() or doc["observaciones"], doc["id"]))
    _reescribir_lineas(doc["id"], eid, fecha, lineas, cab["tercero_id"])
    # 2) hoja de vida
    con.execute("UPDATE activos SET codigo=?, nombre=?, clase=?, area=?, fecha_compra=?, fecha_uso=?, costo=?, residual=?, vida_meses=?, metodo=?, unidades_total=?, "
                "acum_inicial=?, ubicacion=?, responsable=? WHERE id=?",
                (codigo, nombre, clase, area, fecha, fecha_uso, costo, residual, vida, met, num(d.get("unidades_total")), acum,
                 (d.get("ubicacion") or "").strip(), (d.get("responsable") or "").strip(), aid))
    con.execute("UPDATE novedades SET fecha=?, valor=? WHERE activo_id=? AND tipo='alta'", (fecha, costo, aid))
    # 3) depreciaciones ya registradas: se recalculan mes por mes con los datos nuevos
    viejas = rows(con.execute("SELECT dp.* FROM depreciaciones dp JOIN documentos x ON x.id=dp.documento_id WHERE dp.activo_id=? AND x.estado='activo' ORDER BY dp.periodo", (aid,)))
    docs_dep = sorted({v["documento_id"] for v in viejas})
    con.execute("DELETE FROM depreciaciones WHERE activo_id=? AND documento_id IN (%s)" % ",".join("?" * len(docs_dep)), (aid, *docs_dep)) if docs_dep else None
    cambios = []
    for v in viejas:
        an = dict(con.execute("SELECT * FROM activos WHERE id=?", (aid,)).fetchone())
        u = v["unidades"]
        if an["metodo"] == "unidades" and u is None:
            u = 0
        cuota, n, _ = cuota_mes(an, v["periodo"], u)
        if cuota > 0:
            con.execute("INSERT INTO depreciaciones(empresa_id,activo_id,periodo,mes_n,unidades,valor,documento_id) VALUES(?,?,?,?,?,?,?)",
                        (eid, aid, v["periodo"], n, v["unidades"], cuota, v["documento_id"]))
        cambios.append(dict(periodo=v["periodo"], antes=v["valor"], ahora=cuota))
    for did in docs_dep:
        _rehacer_dep(did, eid)
    con.commit()
    return jsonify({"ok": True, "numero": doc["numero"], "depreciaciones": cambios})

# ---------------------------------------------------------------- v2.44 (2026-11-27): clave del taller «compra y depreciación de activos fijos»
# Si la clave (clave_json) trae "activos_fijos": true, se revisa activo por activo del libro del aprendiz (compras desde
# el 1 de noviembre de 2026): a<código> = costo del activo, m<código>|AAAA-MM = depreciación de ese mes,
# p<código> = lo pagado de la factura de ese activo. El activo se busca por el nombre (palabras clave) y si no, por el código.
_comparar_base_v244 = comparar
_AF_PALABRAS = {"PPE-001": ("portátil", "portatil", "computador"), "PPE-002": ("servidor", "ups"), "PPE-003": ("estacion", "estación", "escritorio"),
                "PPE-004": ("camioneta", "klm"), "PPE-005": ("planta", "kva")}


def _af_buscar(libro_id, codigo, desde):
    acts = rows(db().execute("SELECT * FROM activos WHERE empresa_id=? AND estado!='anulado' AND fecha_compra>=? ORDER BY id", (libro_id, desde)))
    pal = _AF_PALABRAS.get(codigo, ())
    por_nombre = [a for a in acts if any(p in (a["nombre"] or "").lower() for p in pal)]
    if por_nombre:
        return por_nombre[-1], len(por_nombre)
    por_cod = [a for a in acts if _cod_norm(a["codigo"]) == _cod_norm(codigo)]
    return (por_cod[-1], len(por_cod)) if por_cod else (None, 0)


def comparar(ej, libro_id, con_clave=False):  # noqa: F811
    try:
        cj = json.loads(ej.get("clave_json") or "null") or {}
    except (ValueError, AttributeError):
        cj = {}
    if not cj.get("activos_fijos"):
        return _comparar_base_v244(ej, libro_id, con_clave)
    desde = cj.get("desde") or "2026-11-01"
    items = []
    cache = {}
    for k, c in cj.get("puntos", {}).items():
        tipo, resto = k[0], k[1:]
        cod, _, per = resto.partition("|")
        if cod not in cache:
            cache[cod] = _af_buscar(libro_id, cod, desde) if libro_id else (None, 0)
        a, n = cache[cod]
        mio = None
        if a:
            if tipo == "a":
                mio = a["costo"]
            elif tipo == "m":
                r = db().execute("SELECT dp.valor FROM depreciaciones dp JOIN documentos x ON x.id=dp.documento_id WHERE dp.activo_id=? AND dp.periodo=? AND x.estado='activo'",
                                 (a["id"], per)).fetchone()
                mio = r["valor"] if r else None
            elif tipo == "p" and a["documento_id"]:
                mio = db().execute("SELECT COALESCE(SUM(total),0) FROM documentos WHERE aplica_a=? AND estado='activo'", (a["documento_id"],)).fetchone()[0] or None
        ok = mio is not None and abs(mio - c["valor"]) <= 1
        et = c["etiqueta"] + ("" if a else " (no encontró el activo)") + (f" (registrado {n} veces)" if n > 1 else "")
        it = {"clave": k, "etiqueta": et, "ok": ok, "parte": "Activos fijos", "mio": mio or 0, "mio_cant": None}
        if con_clave:
            it["correcto"] = c["valor"]
            it["correcto_cant"] = None
        items.append(it)
    ok = sum(1 for i in items if i["ok"])
    return {"correctas": ok, "total": len(items), "items": items, "cuadro": bool(items) and ok == len(items)}


def _crear_practica_af():
    p = os.path.join(AQUI, "practica_af.json")
    if not os.path.exists(p):
        return
    with open(p, encoding="utf-8") as fh:
        cfg = json.load(fh)
    con = sqlite3.connect(DB)
    try:
        marca = "practica_af_" + str(cfg.get("id", "1"))
        if con.execute("SELECT 1 FROM settings WHERE k=?", (marca,)).fetchone():
            return
        cj = {"puntos": cfg["puntos"], "fuente": cfg.get("fuente", "Enunciado"), "fecha": ahora(), "activos_fijos": True, "desde": cfg.get("desde", "2026-11-01")}
        cur = con.execute("INSERT INTO ejercicios(titulo,hasta,clave_id,grupos,publicado,orden,creado,clave_json) VALUES(?,?,?,?,?,?,?,?)",
                          (cfg["titulo"], cfg["hasta"], None, "[]", 0, int(cfg.get("orden", 0)), ahora(), json.dumps(cj, ensure_ascii=False)))
        con.execute("INSERT INTO settings(k,v) VALUES(?,?)", (marca, str(cur.lastrowid)))
        con.commit()
    finally:
        con.close()


try:
    _crear_practica_af()
except Exception as _e_af:  # si fallara, el taller sigue igual
    print("Práctica de activos fijos no se creó:", _e_af)


# ---------------------------------------------------------------- PUC completo y Reportes (módulo compartido reportes.py, v1.34)
import reportes  # noqa: E402
from reportes import asegurar_cuenta  # noqa: E402,F401
reportes.instalar(app, db=db, empresa_actual=empresa_actual, login_requerido=login_requerido, rows=rows, err=err, taller="A2")


# ---------------------------------------------------------------- una sola vez: horas viejas (UTC) a hora de Colombia
def _migrar_hora_colombia():
    from datetime import timedelta
    con = sqlite3.connect(DB)
    try:
        con.execute("CREATE TABLE IF NOT EXISTS settings (k TEXT PRIMARY KEY, v TEXT)")
        if con.execute("SELECT 1 FROM settings WHERE k='hora_colombia'").fetchone():
            return
        pat = re.compile(r"^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2})?$")

        def mueve(s):
            t = "T" in s
            fmt = "%Y-%m-%d %H:%M:%S" if len(s) == 19 else "%Y-%m-%d %H:%M"
            r = (datetime.strptime(s.replace("T", " "), fmt) - timedelta(hours=5)).strftime(fmt)
            return r.replace(" ", "T") if t else r

        for (t,) in con.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").fetchall():
            if t == "settings":
                continue
            for c in [r[1] for r in con.execute(f'PRAGMA table_info("{t}")').fetchall()]:
                for rid, v in con.execute(f'SELECT rowid, "{c}" FROM "{t}" WHERE typeof("{c}")=\'text\' AND length("{c}") IN (16,19)').fetchall():
                    if pat.match(v):
                        con.execute(f'UPDATE "{t}" SET "{c}"=? WHERE rowid=?', (mueve(v), rid))
        emb = re.compile(r"(el )(\d{4}-\d{2}-\d{2} \d{2}:\d{2}(?::\d{2})?)")
        for rid, v in con.execute("SELECT id, observaciones FROM documentos WHERE observaciones LIKE '% el 20%'").fetchall():
            con.execute("UPDATE documentos SET observaciones=? WHERE id=?", (emb.sub(lambda m: m.group(1) + mueve(m.group(2)), v), rid))
        con.execute("INSERT OR REPLACE INTO settings(k, v) VALUES('hora_colombia', ?)", (datetime.now().strftime("%Y-%m-%d %H:%M:%S"),))
        con.commit()
    finally:
        con.close()


_migrar_hora_colombia()


if __name__ == "__main__":
    app.run(debug=True, port=5001)


_cargar_ejercicio()  # al final: necesita asegurar_cuenta (reportes) ya cargado


# ---------------------------------------------------------------- listas de precio, numeraciones, cotizaciones, remisiones, órdenes de compra
import comercial  # noqa: E402
comercial.instalar(globals())


# ---------------------------------------------------------------- corrección total del instructor (turnos, errores por aprendiz, ?libro=)
import correccion  # noqa: E402
correccion.instalar(globals())


# ================================================================ v1.47 PRÁCTICA DE CLASE: CAJA DEL DÍA EN EL POS (abrir y cerrar turno)
# Se crea sola si existe practica_pos.json ({"fichas": [1, 2]}) junto a este archivo: un ejercicio por ficha, CERRADO a los aprendices.
# Datos iniciales (terceros, banco, 4 productos, saldos) en la práctica del instructor, que además queda resuelta y sirve de clave.
TITULO_PRACTICA_POS = "Caja del día: abrir y cerrar turno en el POS"


def crear_practica_pos(fid):
    con = db()
    if con.execute("SELECT 1 FROM ejercicios WHERE ficha_id=? AND titulo=?", (fid, TITULO_PRACTICA_POS)).fetchone():
        return "ya existía"
    gr = con.execute("SELECT id FROM empresas WHERE grupo_id IS NULL AND ficha_id=? ORDER BY id LIMIT 1", (fid,)).fetchone()
    ins = con.execute("SELECT * FROM users WHERE role='instructor' ORDER BY id LIMIT 1").fetchone()
    if not gr or not ins:
        return "sin empresa o sin instructor"
    uid = ins["id"]
    g.u = dict(ins)
    orden = (con.execute("SELECT MAX(orden) FROM ejercicios").fetchone()[0] or 0) + 1
    xid = con.execute("INSERT INTO ejercicios(titulo,hasta,clave_id,grupos,publicado,orden,creado,ficha_id,practica_activa) VALUES(?,?,?,?,?,?,?,?,0)",
                      (TITULO_PRACTICA_POS, "2026-12-31", None, "[]", 1, orden, ahora(), fid)).lastrowid
    eid = libro_de(gr["id"], uid, xid=xid)
    con.execute("UPDATE empresas SET tocado=1 WHERE id=?", (eid,))
    INI, DIA = "2026-11-01", "2026-11-25"
    T = {}
    for tipo, doc, nom in [("proveedor", "900.555.111-3", "Distribuidora Papelera del Llano SAS"),
                           ("proveedor", "901.333.222-8", "Mayorista Escolar San Juan"),
                           ("cliente", "800.246.810-1", "Colegio Santa Inés")]:
        T[nom] = con.execute("INSERT INTO terceros(empresa_id,tipo,doc,nombre) VALUES(?,?,?,?)", (eid, tipo, doc, nom)).lastrowid
    P = {}
    for cod, nom, precio, costo, stock, cat in [("CUA100", "Cuaderno cosido 100 hojas", 5000, 3000, 40, "Cuadernos"),
                                                 ("BOL12", "Caja de bolígrafos x12", 10000, 6000, 20, "Escritura"),
                                                 ("COL12", "Colores x12", 15000, 9000, 15, "Escritura"),
                                                 ("TIJ", "Tijeras escolares", 5000, 2500, 30, "Útiles")]:
        P[cod] = con.execute("INSERT INTO productos(empresa_id,codigo,nombre,precio,costo,iva,stock,categoria) VALUES(?,?,?,?,?,?,?,?)",
                             (eid, cod, nom, precio, costo, 19, stock, cat)).lastrowid
        v = stock * costo
        crear_documento(eid, "CC", INI, [dict(cuenta="143505", concepto=f"Inventario inicial {nom}", debito=v),
                                         dict(cuenta="310505", concepto=f"Aporte en mercancías {nom}", credito=v)], uid, {"total": v},
                        f"Inventario inicial: {stock:g} un. de {nom} a {costo:,.0f}", "INV. INICIAL")
    bid = con.execute("INSERT INTO bancos(empresa_id,nombre,numero,tipo,cuenta,saldo_inicial,fecha_inicial) VALUES(?,?,?,?,?,?,?)",
                      (eid, "Bancolombia", "123-456789-01", "Cuenta corriente", "111005", 5000000, INI)).lastrowid
    crear_documento(eid, "CC", INI, [
        dict(cuenta="110505", concepto="Saldo inicial de caja general", debito=300000),
        dict(cuenta="111005", banco_id=bid, concepto="Saldo inicial Bancolombia", debito=5000000),
        dict(cuenta="310505", concepto="Aporte de los socios", credito=5300000)], uid, dict(total=5300000), "Saldos iniciales", "SALDO INICIAL")
    # ---- la solución (clave)
    it = lambda cod, c: {"producto_id": P[cod], "cantidad": c}
    registrar_compra(eid, {"fecha": DIA, "tercero_id": T["Distribuidora Papelera del Llano SAS"], "forma": "credito", "referencia": "FE-7781",
                           "items": [{"producto_id": P["CUA100"], "cantidad": 60, "precio": 3500, "iva": 19}]}, uid)
    base_bill = {"b50000": 2, "b20000": 3, "b10000": 2, "b5000": 2, "b2000": 3, "m1000": 3, "m500": 1, "m200": 1, "m100": 1, "m50": 4}
    tid = con.execute("INSERT INTO pos_turnos(empresa_id,usuario_id,fecha,abierto,estado,base,base_billetes,obs_apertura) VALUES(?,?,?,?,?,?,?,?)",
                      (eid, uid, DIA, ahora(), "abierto", 200000, json.dumps(base_bill), "Base de $ 200.000 contada por billetes y monedas")).lastrowid

    def venta(items, pagos=None, billetes=None, **extra):
        d = {"fecha": DIA, "items": items, **extra}
        if pagos:
            d["pagos"] = pagos
        if billetes:
            d["billetes"] = billetes
        did, _ = registrar_venta(eid, "POS", d, uid)
        con.execute("UPDATE documentos SET turno_id=? WHERE id=?", (tid, did))

    venta([it("CUA100", 2), it("BOL12", 1)], [{"medio": "efectivo", "valor": 23800}], {"b50000": 1})
    venta([it("COL12", 1), it("TIJ", 1)], [{"medio": "tarjeta_debito", "valor": 23800, "banco_id": bid}])
    venta([it("CUA100", 3)], [{"medio": "efectivo", "valor": 17850}], {"b20000": 1})
    registrar_compra(eid, {"fecha": DIA, "tercero_id": T["Mayorista Escolar San Juan"], "forma": "contado", "medio": "efectivo", "referencia": "R-0456",
                           "items": [{"producto_id": P["TIJ"], "cantidad": 10, "precio": 2500, "iva": 19}]}, uid)
    con.execute("INSERT INTO pos_movimientos(turno_id,empresa_id,usuario_id,tipo,valor,concepto,creado) VALUES(?,?,?,?,?,?,?)",
                (tid, eid, uid, "retiro", 29750, "Pago de contado a Mayorista Escolar San Juan (10 tijeras)", ahora()))
    venta([it("COL12", 2), it("BOL12", 2)], [{"medio": "efectivo", "valor": 20000}, {"medio": "transferencia", "valor": 39500, "banco_id": bid}],
          {"b20000": 1})
    venta([it("CUA100", 10)], tercero_id=T["Colegio Santa Inés"], forma="credito", plazo=30)
    venta([it("TIJ", 4)], [{"medio": "efectivo", "valor": 23800}], {"b20000": 1, "b2000": 2})
    t = dict(con.execute("SELECT * FROM pos_turnos WHERE id=?", (tid,)).fetchone())
    res = resumen_turno(t)
    caj = cajon_turno(t, res)
    _quitar_de_cajon(caj, 5000)
    real = res["esperado"] - 5000
    res["ajuste"] = ajuste_arqueo(eid, t, real - res["esperado"], "cajero")
    con.execute("UPDATE pos_turnos SET estado='cerrado', cerrado=?, esperado=?, real=?, diferencia=?, conteo=?, obs_cierre=?, resumen=?, cerrado_por=? WHERE id=?",
                (ahora(), res["esperado"], real, real - res["esperado"], json.dumps({k: n for k, n in caj.items() if n}),
                 "Falta un billete de $ 5.000; responde el cajero", json.dumps(res, ensure_ascii=False), uid, tid))
    con.execute("UPDATE ejercicios SET clave_id=? WHERE id=?", (eid, xid))
    con.commit()
    return f"ejercicio {xid}, clave {eid}, turno {tid}, esperado {res['esperado']:.0f}"


def _practica_pos():
    ruta = os.path.join(AQUI, "practica_pos.json")
    if not os.path.exists(ruta):
        return
    hechos = []
    try:
        with open(ruta, encoding="utf-8") as f:
            cfg = json.load(f)
        with app.test_request_context("/"):
            for fid in cfg.get("fichas") or []:
                try:
                    hechos.append(f"ficha {fid}: {crear_practica_pos(int(fid))}")
                except Exception as ex:
                    db().rollback()
                    hechos.append(f"ficha {fid}: ERROR {ex!r}")
                    app.logger.exception("practica pos")
    except Exception as ex:
        hechos.append(f"ERROR {ex!r}")
    with open(ruta + ".aplicado.txt", "w", encoding="utf-8") as f:
        f.write("\n".join(hechos))
    os.replace(ruta, ruta + ".aplicado")


_practica_pos()


# ================================================================ v1.56 EVALUACIÓN: COMPRAS, VENTAS POS Y ARQUEO CON ACTA
# Se crea sola si existe practica_eval_caja.json ({"fichas": [1, 2]}) junto a este archivo: un ejercicio por ficha, CERRADO.
# El aprendiz empieza SOLO con los saldos iniciales (caja, banco, capital) y el «Consumidor final»: crea él mismo los
# 3 productos, los 3 proveedores y los 2 clientes. La práctica del instructor queda resuelta y es la clave.
TITULO_EVAL_CAJA = "Evaluación: compras, ventas en el POS y arqueo con acta"


def _xids_practica_sin_datos():
    r = db().execute("SELECT v FROM settings WHERE k='practicas_sin_datos'").fetchone()
    try:
        return set(json.loads(r["v"])) if r else set()
    except Exception:
        return set()


_llenar_practica_base = llenar_practica


def llenar_practica(lid, xid, uid):  # noqa: F811  (envuelve la original)
    _llenar_practica_base(lid, xid, uid)
    if xid in _xids_practica_sin_datos():
        u = db().execute("SELECT role FROM users WHERE id=?", (uid,)).fetchone()
        if not (u and u["role"] == "instructor"):
            db().execute("DELETE FROM productos WHERE empresa_id=?", (lid,))
            db().execute("DELETE FROM terceros WHERE empresa_id=? AND COALESCE(doc,'')!='222222222222'", (lid,))


def crear_eval_caja(fid):
    con = db()
    if con.execute("SELECT 1 FROM ejercicios WHERE ficha_id=? AND titulo=?", (fid, TITULO_EVAL_CAJA)).fetchone():
        return "ya existía"
    gr = con.execute("SELECT id FROM empresas WHERE grupo_id IS NULL AND ficha_id=? ORDER BY id LIMIT 1", (fid,)).fetchone()
    ins = con.execute("SELECT * FROM users WHERE role='instructor' ORDER BY id LIMIT 1").fetchone()
    if not gr or not ins:
        return "sin empresa o sin instructor"
    uid = ins["id"]
    g.u = dict(ins)
    orden = (con.execute("SELECT MAX(orden) FROM ejercicios").fetchone()[0] or 0) + 1
    xid = con.execute("INSERT INTO ejercicios(titulo,hasta,clave_id,grupos,publicado,orden,creado,ficha_id,practica_activa) VALUES(?,?,?,?,?,?,?,?,0)",
                      (TITULO_EVAL_CAJA, "2026-12-31", None, "[]", 1, orden, ahora(), fid)).lastrowid
    sd = _xids_practica_sin_datos() | {xid}
    con.execute("INSERT INTO settings(k,v) VALUES('practicas_sin_datos',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v", (json.dumps(sorted(sd)),))
    eid = libro_de(gr["id"], uid, xid=xid)
    con.execute("UPDATE empresas SET tocado=1 WHERE id=?", (eid,))
    INI, DIA = "2026-11-25", "2026-11-26"
    bid = con.execute("INSERT INTO bancos(empresa_id,nombre,numero,tipo,cuenta,saldo_inicial,fecha_inicial) VALUES(?,?,?,?,?,?,?)",
                      (eid, "Bancolombia", "456-123789-00", "Cuenta corriente", "111005", 3000000, INI)).lastrowid
    crear_documento(eid, "CC", INI, [
        dict(cuenta="110505", concepto="Saldo inicial de caja general", debito=500000),
        dict(cuenta="111005", banco_id=bid, concepto="Saldo inicial Bancolombia", debito=3000000),
        dict(cuenta="310505", concepto="Aporte de los socios", credito=3500000)], uid, dict(total=3500000), "Saldos iniciales", "SALDO INICIAL")
    # ---- la solución (clave): lo que el aprendiz crea y registra
    T = {}
    for tipo, doc, nom in [("proveedor", "900.321.654-1", "Importadora Digital SAS"),
                           ("proveedor", "901.456.789-2", "Distribuidora Móvil Colombia SAS"),
                           ("proveedor", "800.987.123-4", "Accesorios El Centro SAS"),
                           ("cliente", "1.122.334.455", "Laura Martínez"),
                           ("cliente", "900.765.432-1", "Hotel Los Llanos SAS")]:
        T[nom] = con.execute("INSERT INTO terceros(empresa_id,tipo,doc,nombre) VALUES(?,?,?,?)", (eid, tipo, doc, nom)).lastrowid
    P = {}
    for cod, nom, precio, cat in [("AUD01", "Audífonos de cable", 20000, "Audio"),
                                  ("CAR01", "Cargador USB-C", 25000, "Carga"),
                                  ("FUN01", "Funda para celular", 10000, "Protección")]:
        P[cod] = con.execute("INSERT INTO productos(empresa_id,codigo,nombre,precio,costo,iva,stock,categoria) VALUES(?,?,?,?,?,?,?,?)",
                             (eid, cod, nom, precio, 0, 19, 0, cat)).lastrowid
    compra = lambda prov, cod, cant, costo, ref, **f: registrar_compra(eid, {"fecha": DIA, "tercero_id": T[prov], "referencia": ref,
                                                                             "items": [{"producto_id": P[cod], "cantidad": cant, "precio": costo, "iva": 19}], **f}, uid)
    compra("Importadora Digital SAS", "AUD01", 10, 12000, "FE-1203", forma="credito")
    compra("Distribuidora Móvil Colombia SAS", "CAR01", 10, 15000, "FE-5530", forma="contado", medio="banco", banco_id=bid)
    compra("Accesorios El Centro SAS", "FUN01", 20, 6000, "FE-0871", forma="contado", medio="efectivo")
    base_bill = {"b50000": 1, "b20000": 3, "b10000": 4, "b5000": 4, "b2000": 5, "m1000": 10, "m500": 10, "m200": 15, "m100": 20}
    tid = con.execute("INSERT INTO pos_turnos(empresa_id,usuario_id,fecha,abierto,estado,base,base_billetes,obs_apertura) VALUES(?,?,?,?,?,?,?,?)",
                      (eid, uid, DIA, ahora(), "abierto", 200000, json.dumps(base_bill), "Base de $ 200.000 contada por billetes y monedas")).lastrowid
    it = lambda cod, c: {"producto_id": P[cod], "cantidad": c}

    def venta(items, pagos=None, billetes=None, **extra):
        d = {"fecha": DIA, "items": items, **extra}
        if pagos:
            d["pagos"] = pagos
        if billetes:
            d["billetes"] = billetes
        did, _ = registrar_venta(eid, "POS", d, uid)
        con.execute("UPDATE documentos SET turno_id=? WHERE id=?", (tid, did))

    venta([it("AUD01", 1), it("FUN01", 1)], [{"medio": "efectivo", "valor": 35700}], {"b50000": 1})
    venta([it("CAR01", 1)], [{"medio": "tarjeta_debito", "valor": 29750, "banco_id": bid}], tercero_id=T["Laura Martínez"])
    venta([it("FUN01", 2)], [{"medio": "efectivo", "valor": 23800}], {"b20000": 1, "b5000": 1})
    venta([it("CAR01", 3), it("AUD01", 3)], tercero_id=T["Hotel Los Llanos SAS"], forma="credito", plazo=30)
    venta([it("AUD01", 1), it("CAR01", 1)], [{"medio": "transferencia", "valor": 53550, "banco_id": bid}])
    t = dict(con.execute("SELECT * FROM pos_turnos WHERE id=?", (tid,)).fetchone())
    res = resumen_turno(t)
    caj = cajon_turno(t, res)
    real = suma_den({k: n for k, n in caj.items() if n})
    con.execute("UPDATE pos_turnos SET estado='cerrado', cerrado=?, esperado=?, real=?, diferencia=?, conteo=?, obs_cierre=?, resumen=?, cerrado_por=? WHERE id=?",
                (ahora(), res["esperado"], real, real - res["esperado"], json.dumps({k: n for k, n in caj.items() if n}),
                 "Arqueo de cierre con supervisor: la caja cuadra", json.dumps(res, ensure_ascii=False), uid, tid))
    con.execute("UPDATE ejercicios SET clave_id=? WHERE id=?", (eid, xid))
    con.commit()
    return f"ejercicio {xid}, clave {eid}, turno {tid}, esperado {res['esperado']:.0f}, contado {real:.0f}"


def _eval_caja():
    ruta = os.path.join(AQUI, "practica_eval_caja.json")
    if not os.path.exists(ruta):
        return
    hechos = []
    try:
        with open(ruta, encoding="utf-8") as f:
            cfg = json.load(f)
        with app.test_request_context("/"):
            for fid in cfg.get("fichas") or []:
                try:
                    hechos.append(f"ficha {fid}: {crear_eval_caja(int(fid))}")
                except Exception as ex:
                    db().rollback()
                    hechos.append(f"ficha {fid}: ERROR {ex!r}")
                    app.logger.exception("evaluacion caja")
    except Exception as ex:
        hechos.append(f"ERROR {ex!r}")
    with open(ruta + ".aplicado.txt", "w", encoding="utf-8") as f:
        f.write("\n".join(hechos))
    os.replace(ruta, ruta + ".aplicado")


_eval_caja()


# ---------------------------------------------------------------- devolver al aprendiz para que él mismo corrija
import devoluciones  # noqa: E402
devoluciones.instalar(globals())


# ---------------------------------------------------------------- v1.52 arqueo de caja con supervisor y repositorio de actas
import arqueos  # noqa: E402
arqueos.instalar(globals())


# ---------------------------------------------------------------- datos personales y consolidado de aprendices (común a los tres talleres)
import perfiles  # noqa: E402
if not ES_COPIA:
    perfiles.instalar(app, usuario, TALLER)


# ---------------------------------------------------------------- portal de talleres: entrar sin volver a escribir la clave
try:
    import portal_sso  # noqa: E402
    portal_sso.instalar(globals(), TALLER)
except Exception as _e_portal:  # si fallara, el taller sigue igual
    print("Portal no se enlazó:", _e_portal)


# ---------------------------------------------------------------- clave visible: el instructor ve la clave actual del aprendiz
try:
    import clave_visible  # noqa: E402
    clave_visible.instalar(globals(), TALLER)
except Exception as _e_clave:  # si fallara, el taller sigue igual
    print("Clave visible no se instaló:", _e_clave)


# ---------------------------------------------------------------- comparación paso a paso contra la clave (solo lectura)
try:
    import paso_a_paso  # noqa: E402
    paso_a_paso.instalar(globals())
except Exception as _e_paso:  # si fallara, el taller sigue igual
    print("Paso a paso no se instaló:", _e_paso)


# ---------------------------------------------------------------- 2026-11-26: el aprendiz edita sus documentos hasta 2 veces
try:
    import edicion_aprendiz  # noqa: E402
    edicion_aprendiz.instalar(globals())
except Exception:  # noqa: BLE001
    app.logger.exception("edicion_aprendiz")


# ---------------------------------------------------------------- v1.62: el instructor revisa y corrige conciliaciones; ¿por qué hay diferencia en el arqueo?
try:
    import conciliacion_rev  # noqa: E402
    conciliacion_rev.instalar(globals())
except Exception:  # noqa: BLE001
    app.logger.exception("conciliacion_rev")


# ---------------------------------------------------------------- 2026-11-26: borrador, revisión antes de enviar y código de corrección
try:
    import borrador  # noqa: E402
    borrador.instalar(globals())
except Exception:  # noqa: BLE001
    app.logger.exception("borrador")
VERSION = "1.63"


# v1.64: comparación paso a paso con clave en blanco o desde Excel
VERSION = "1.64"


# ---------------------------------------------------------------- 2026-11-27: editar saldos y eliminar cuentas bancarias
try:
    import bancos_edit  # noqa: E402
    bancos_edit.instalar(globals())
except Exception:  # noqa: BLE001
    app.logger.exception("bancos_edit")
VERSION = "1.65"


# ---------------------------------------------------------------- 2026-11-28: «Mis errores» con cómo corregir + límite de ediciones del instructor
try:
    import errores_aprendiz  # noqa: E402  (nombre distinto al mis_errores.py de Costos: los talleres comparten proceso)
    errores_aprendiz.instalar(globals())
except Exception:  # noqa: BLE001
    app.logger.exception("errores_aprendiz")
VERSION = "1.66"


# ---------------------------------------------------------------- 2026-11-28: anular arqueo con supervisor devuelve todo (y el cierre del cajero)
try:
    import arqueo_anular  # noqa: E402
    arqueo_anular.instalar(globals())
except Exception:  # noqa: BLE001
    app.logger.exception("arqueo_anular")
VERSION = "1.68"


# ---------------------------------------------------------------- v1.69 (2026-11-28): cargar las claves que faltaban
# cargar_claves.json (se aplica una sola vez, con marca en settings):
#   "ejercicios": {"<id>": {"hasta": corte, "fuente": texto, "puntos": {...}}}  → clave de saldos del ejercicio (solo si no tiene clave)
#   "taller_general": {"libro": id, "instructor": id, "fichas": [..], "nombre": texto} → clave paso a paso (Excel) del taller general
#      de cada ficha, copiada del libro indicado y escogida como «Comparar con» del taller general.
# Un punto de la clave puede traer "otros": [valores] que también se aceptan como correctos (p. ej. un precio dictado de dos maneras).
_comparar_base_v169 = comparar


def comparar(ej, libro_id, con_clave=False):  # noqa: F811
    r = _comparar_base_v169(ej, libro_id, con_clave)
    try:
        pts = (json.loads(ej.get("clave_json") or "null") or {}).get("puntos") or {}
    except (ValueError, AttributeError, TypeError):
        pts = {}
    if not any(isinstance(p, dict) and p.get("otros") for p in pts.values()):
        return r
    items = r.get("items") or []
    for it in items:
        p = pts.get(it.get("clave"))
        if p and not it.get("ok") and it.get("mio") and any(abs(float(o) - float(it["mio"])) <= 1 for o in p.get("otros") or []):
            it["ok"] = True
            it["otro_valor"] = True
    ok = sum(1 for i in items if i.get("ok"))
    r["correctas"] = ok
    r["cuadro"] = bool(items) and ok == len(items)
    return r


import io  # noqa: E402


def _cargar_claves_v169():
    ruta = os.path.join(AQUI, "cargar_claves.json")
    if not os.path.exists(ruta):
        return
    with open(ruta, encoding="utf-8") as fh:
        cfg = json.load(fh)
    con = sqlite3.connect(DB)
    try:
        con.execute("CREATE TABLE IF NOT EXISTS settings (k TEXT PRIMARY KEY, v TEXT)")
        for xid, c in (cfg.get("ejercicios") or {}).items():
            marca = f"clave_cargada_ej{xid}_{c.get('marca', 'v1')}"
            if con.execute("SELECT 1 FROM settings WHERE k=?", (marca,)).fetchone():
                continue
            con.execute("INSERT INTO settings(k, v) VALUES(?, ?)", (marca, ahora()))
            r = con.execute("SELECT clave_id, clave_json FROM ejercicios WHERE id=?", (int(xid),)).fetchone()
            if r and not r[0] and not r[1]:
                cj = {"puntos": c["puntos"], "fuente": c.get("fuente") or "Clave del instructor", "fecha": ahora()}
                con.execute("UPDATE ejercicios SET clave_json=?, hasta=COALESCE(?, hasta) WHERE id=?",
                            (json.dumps(cj, ensure_ascii=False), c.get("hasta"), int(xid)))
        con.commit()
        tg = cfg.get("taller_general")
        marca_tg = "clave_taller_general_" + str((tg or {}).get("marca", "v1"))
        if not tg or con.execute("SELECT 1 FROM settings WHERE k=?", (marca_tg,)).fetchone():
            return
        con.execute("INSERT INTO settings(k, v) VALUES(?, ?)", (marca_tg, ahora()))
        con.commit()
    finally:
        con.close()
    with app.test_client() as cl:
        for f in tg.get("fichas") or [1]:
            with cl.session_transaction() as s:
                s.clear()
                s["uid"] = int(tg["instructor"])
                s["ficha_id"] = int(f)
            rr = cl.get(f"/api/instructor/paso_a_paso/descargar?clave={int(tg['libro'])}")
            if rr.status_code != 200:
                print("Clave del taller general no se pudo copiar:", rr.status_code)
                continue
            rr2 = cl.post("/api/instructor/paso_a_paso/excel", content_type="multipart/form-data",
                          data={"archivo": (io.BytesIO(rr.data), "Clave_taller_general.xlsx"), "nombre": tg.get("nombre") or "Clave del taller general",
                                "ctx": f"gen{int(f)}"})
            print("Clave del taller general, ficha", f, rr2.status_code, rr2.get_data(as_text=True)[:200])


try:
    _cargar_claves_v169()
except Exception as _e_cc:  # si fallara, el taller sigue igual
    print("Claves que faltaban no se cargaron:", _e_cc)
VERSION = "3.0"


# ================================================================ Inventario como en un sistema contable real (2026-11-29)
try:
    import inventario  # noqa: E402
    inventario.instalar(globals())
except Exception:  # noqa: BLE001
    app.logger.exception("inventario")


# ================================================================ Aula Contable común (2026-11-29): notas, talleres, entregas, vocabulario
try:
    import aula_comun  # noqa: E402
    if not ES_COPIA:
        aula_comun.instalar(globals(), TALLER)
except Exception:  # noqa: BLE001
    app.logger.exception("aula_comun")


# ================================================================ Prácticas de cierre de Activos II (2026-11-30): inventarios y otros activos, sin publicar
try:
    import practicas_cierre  # noqa: E402
    practicas_cierre.crear(DB, ahora, AQUI)
except Exception as _e_pc:  # si fallara, el taller sigue igual
    print("Prácticas de cierre no se crearon:", _e_pc)


# ================================================================ Cartera: deterioro, castigo, anticipos y descuentos (2026-11-30)
VERSION = "3.1"
try:
    import cartera  # noqa: E402
    cartera.instalar(globals())
except Exception:  # noqa: BLE001
    app.logger.exception("cartera")

try:
    import practicas_cartera  # noqa: E402
    practicas_cartera.instalar(globals())
except Exception:  # noqa: BLE001
    app.logger.exception("practicas_cartera")


# ================================================================ Subir el extracto del banco desde un archivo (2026-11-30)
VERSION = "3.2"
try:
    import extracto_archivo  # noqa: E402
    extracto_archivo.instalar(globals())
except Exception:  # noqa: BLE001
    app.logger.exception("extracto_archivo")


# ================================================================ Borrar prácticas pedidas por el instructor (una vez, con borrar_practicas.json)
try:
    import borrar_practicas  # noqa: E402
    borrar_practicas.aplicar(DB, AQUI)
except Exception:  # noqa: BLE001
    app.logger.exception("borrar_practicas")


# ================================================================ Etapa 2 (2026-12-01): contraseñas se restablecen, no se consultan
VERSION = "3.3"


# ================================================================ Conciliación: error de la empresa como en la vida real (2026-12-02)
try:
    import error_empresa  # noqa: E402
    error_empresa.instalar(globals())
except Exception:  # noqa: BLE001
    app.logger.exception("error_empresa")

# ================================================================ Sin borradores + el instructor corrige todo, también el tipo de documento (2026-12-04)
VERSION = "3.4"
try:
    import corrige_todo  # noqa: E402
    corrige_todo.instalar(globals())
except Exception:  # noqa: BLE001
    app.logger.exception("corrige_todo")


# ================================================================ Medio de pago al corregir un documento (2026-12-04)
VERSION = "3.5"
try:
    import medio_pago_doc  # noqa: E402
    medio_pago_doc.instalar(globals())
except Exception:  # noqa: BLE001
    app.logger.exception("medio_pago_doc")



# ================================================================ Aula Contable: firmas, prácticas como empresas y revisión en vivo (2026-12-05)
try:
    import firmas_taller  # noqa: E402
    firmas_taller.instalar(globals())
except Exception:  # noqa: BLE001
    app.logger.exception("firmas_taller")


# ================================================================ Aula Contable más sencilla, estilo Alegra (2026-12-06)
VERSION = "3.6"
try:
    import sencillo  # noqa: E402
    sencillo.instalar(globals())
except Exception:  # noqa: BLE001
    app.logger.exception("sencillo")
# ================================================================ Empresa de taller con PEPS si su nombre dice «PEPS» (2026-12-07)
try:
    import peps_practica  # noqa: E402
    peps_practica.instalar(globals())
except Exception:  # noqa: BLE001
    app.logger.exception("peps_practica")


# ================================================================ Archivo de documentos (2026-12-07)
try:
    import archivo_docs  # noqa: E402
    archivo_docs.instalar(globals())
except Exception:  # noqa: BLE001
    app.logger.exception("archivo_docs")


# ================================================================ Empresa maestra del instructor: entra siempre, datos de inicio y solución (2026-12-07)
try:
    import maestra  # noqa: E402
    maestra.instalar(globals())
except Exception:  # noqa: BLE001
    app.logger.exception("maestra")

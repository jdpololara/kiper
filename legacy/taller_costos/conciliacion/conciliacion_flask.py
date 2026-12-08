"""Módulo de conciliación bancaria para Taller de Costos (Flask + sqlite3, sin ORM).

Instalación en taller_costos/app.py, después de crear `app`:

    from conciliacion.conciliacion_flask import init_conciliacion
    init_conciliacion(app, DB_PATH)          # DB_PATH = ruta de data/taller.db

Usa la tabla `users` existente (id, username, nombre, role, company_id) solo para
leer. Crea dos tablas propias: modulo_permiso y trabajo_conciliacion.
El usuario que ha iniciado sesión se toma de session["user_id"]; si la app usa otra
clave, pásela con clave_sesion="..." o entregue su propia función usuario_actual.
"""
import json
import os
import sqlite3
from datetime import datetime

from flask import Blueprint, abort, jsonify, redirect, render_template_string, request, session, url_for

try:
    from .conciliacion_logica import calcular
except ImportError:
    from conciliacion_logica import calcular

MODULO = "conciliacion"
_AQUI = os.path.dirname(os.path.abspath(__file__))

ESQUEMA = """
CREATE TABLE IF NOT EXISTS modulo_permiso (
    usuario_id  INTEGER NOT NULL,
    modulo      TEXT    NOT NULL,
    activo      INTEGER NOT NULL DEFAULT 0,
    actualizado TEXT,
    PRIMARY KEY (usuario_id, modulo)
);
CREATE TABLE IF NOT EXISTS trabajo_conciliacion (
    usuario_id  INTEGER PRIMARY KEY,
    datos       TEXT    NOT NULL,
    actualizado TEXT
);
"""


def _ahora():
    return datetime.now().strftime("%Y-%m-%d %H:%M:%S")


def init_conciliacion(app, db_path, usuario_actual=None, clave_sesion="user_id", url_prefix="/conciliacion", url_inicio="/"):

    def conectar():
        con = sqlite3.connect(db_path)
        con.row_factory = sqlite3.Row
        return con

    with conectar() as con:
        con.executescript(ESQUEMA)

    if usuario_actual is None:
        def usuario_actual():
            uid = session.get(clave_sesion)
            if uid is None:
                return None
            with conectar() as con:
                return con.execute("SELECT id, username, nombre, role, company_id FROM users WHERE id = ?",
                                   (uid,)).fetchone()

    def es_instructor(u):
        return u is not None and u["role"] == "instructor"

    def activo_para(u):
        if u is None:
            return False
        if es_instructor(u):
            return True
        with conectar() as con:
            f = con.execute("SELECT activo FROM modulo_permiso WHERE usuario_id = ? AND modulo = ?",
                            (u["id"], MODULO)).fetchone()
        return bool(f and f["activo"])

    with open(os.path.join(_AQUI, "plantilla", "conciliacion.html"), encoding="utf-8") as f:
        PAGINA = f.read()

    bp = Blueprint("conciliacion", __name__, url_prefix=url_prefix)

    def requiere_usuario():
        u = usuario_actual()
        if u is None:
            abort(401)
        return u

    def requiere_instructor():
        u = requiere_usuario()
        if not es_instructor(u):
            abort(403)
        return u

    def csrf():
        gen = app.jinja_env.globals.get("csrf_token")
        return gen() if callable(gen) else ""

    # ---------- aprendiz ----------
    @bp.route("/")
    def pagina():
        u = requiere_usuario()
        if not activo_para(u):
            return render_template_string(BLOQUEADO), 403
        return render_template_string(PAGINA, api_url=url_for("conciliacion.api_trabajo"), csrf_token=csrf(), url_inicio=url_inicio)

    @bp.route("/api/trabajo", methods=["GET", "PUT"])
    def api_trabajo():
        u = requiere_usuario()
        if not activo_para(u):
            abort(403)
        with conectar() as con:
            if request.method == "GET":
                f = con.execute("SELECT datos FROM trabajo_conciliacion WHERE usuario_id = ?", (u["id"],)).fetchone()
                return jsonify(datos=json.loads(f["datos"]) if f else None)
            datos = request.get_json(silent=True)
            if not isinstance(datos, dict) or not isinstance(datos.get("libro"), list):
                abort(400)
            texto = json.dumps(datos, ensure_ascii=False)
            if len(texto) > 500_000:
                abort(413)
            con.execute("INSERT INTO trabajo_conciliacion (usuario_id, datos, actualizado) VALUES (?, ?, ?) "
                        "ON CONFLICT(usuario_id) DO UPDATE SET datos = excluded.datos, actualizado = excluded.actualizado",
                        (u["id"], texto, _ahora()))
        return jsonify(ok=True)

    # ---------- instructor ----------
    @bp.route("/instructor")
    def panel():
        requiere_instructor()
        with conectar() as con:
            filas_db = con.execute("""
                SELECT u.id, COALESCE(NULLIF(u.nombre, ''), u.username) AS nombre, u.company_id, c.nombre AS empresa_nombre,
                       COALESCE(p.activo, 0) AS activo, t.datos, t.actualizado
                FROM users u
                LEFT JOIN modulo_permiso p ON p.usuario_id = u.id AND p.modulo = ?
                LEFT JOIN trabajo_conciliacion t ON t.usuario_id = u.id
                LEFT JOIN companies c ON c.id = u.company_id
                WHERE u.role = 'aprendiz'
                ORDER BY c.nombre, nombre""", (MODULO,)).fetchall()
        filas = []
        for f in filas_db:
            datos = json.loads(f["datos"]) if f["datos"] else None
            filas.append(dict(id=f["id"], nombre=f["nombre"], activo=bool(f["activo"]),
                              empresa=(datos or {}).get("empresa") or "", grupo=f["empresa_nombre"] or "",
                              actualizado=f["actualizado"] or "", res=calcular(datos) if datos else None))
        return render_template_string(PANEL, filas=filas, csrf_token=csrf())

    @bp.route("/instructor/permiso", methods=["POST"])
    def permiso():
        requiere_instructor()
        activo = 1 if request.form.get("activo") == "1" else 0
        with conectar() as con:
            if request.form.get("todos") == "1":
                ids = [r["id"] for r in con.execute("SELECT id FROM users WHERE role = 'aprendiz'")]
            else:
                ids = request.form.getlist("usuario_id", type=int)
            for uid in ids:
                con.execute("INSERT INTO modulo_permiso (usuario_id, modulo, activo, actualizado) VALUES (?, ?, ?, ?) "
                            "ON CONFLICT(usuario_id, modulo) DO UPDATE SET activo = excluded.activo, actualizado = excluded.actualizado",
                            (uid, MODULO, activo, _ahora()))
        return redirect(url_for("conciliacion.panel"))

    @bp.route("/instructor/ver/<int:usuario_id>")
    def ver(usuario_id):
        requiere_instructor()
        with conectar() as con:
            f = con.execute("SELECT datos, actualizado FROM trabajo_conciliacion WHERE usuario_id = ?",
                            (usuario_id,)).fetchone()
        if f is None:
            abort(404)
        datos = json.loads(f["datos"])
        return render_template_string(DETALLE, d=datos, r=calcular(datos), actualizado=f["actualizado"] or "")

    app.register_blueprint(bp)
    # Para el menú de la app: {% if conciliacion_activa %} ... {% endif %}
    @app.context_processor
    def _menu_conciliacion():
        try:
            u = usuario_actual()
        except Exception:
            u = None
        return dict(conciliacion_activa=activo_para(u), conciliacion_es_instructor=es_instructor(u))

    app.extensions["conciliacion"] = dict(activo_para=activo_para, usuario_actual=usuario_actual)
    return bp


# ---------- plantillas cortas (sin depender del diseño del sistema) ----------
_ESTILO = """<style>
body{font-family:system-ui,sans-serif;margin:0;background:#f6f8f4;color:#1b2419}
.w{max-width:1000px;margin:0 auto;padding:24px 16px;display:grid;gap:16px}
table{border-collapse:collapse;width:100%;background:#fff}th,td{padding:8px;border-bottom:1px solid #d5ddd0;text-align:left}
th{background:#eef2ea;font-size:.8rem;text-transform:uppercase;letter-spacing:.05em}.n{text-align:right;font-variant-numeric:tabular-nums}
.si{color:#1d6b3a;font-weight:700}.no{color:#a3361f;font-weight:700}button{font:inherit;padding:6px 12px;border-radius:6px;border:1px solid #c5cfbf;background:#fff;cursor:pointer}
button.on{background:#2f7d0a;color:#fff;border-color:#2f7d0a}.tbl{overflow-x:auto}form{display:inline}
</style>"""

BLOQUEADO = _ESTILO + """<title>Conciliación bancaria</title><div class="w"><p><a href="/">← Volver al taller</a></p><h1>Conciliación bancaria</h1>
<p>Este módulo todavía no está activo para usted. El instructor lo activa cuando corresponda.</p></div>"""

PANEL = _ESTILO + """<title>Conciliación · instructor</title><div class="w">
<p><a href="/">← Volver al taller</a></p>
<h1>Conciliación bancaria · aprendices</h1>
<p>Active el módulo solo a quienes deben empezar. El aprendiz lo ve en cuanto usted lo activa.</p>
<div>
 <form method="post" action="{{ url_for('conciliacion.permiso') }}"><input type="hidden" name="csrf_token" value="{{ csrf_token }}">
  <input type="hidden" name="todos" value="1"><input type="hidden" name="activo" value="1"><button class="on">Activar a todos</button></form>
 <form method="post" action="{{ url_for('conciliacion.permiso') }}"><input type="hidden" name="csrf_token" value="{{ csrf_token }}">
  <input type="hidden" name="todos" value="1"><input type="hidden" name="activo" value="0"><button>Desactivar a todos</button></form>
</div>
<div class="tbl"><table><tr><th>Aprendiz</th><th>Grupo</th><th>Empresa</th><th>Módulo</th><th>¿Cuadra?</th><th class="n">Diferencia</th><th>Último cambio</th><th></th></tr>
{% for f in filas %}<tr><td>{{ f.nombre }}</td><td>{{ f.grupo if f.grupo is not none else '' }}</td><td>{{ f.empresa }}</td>
<td><form method="post" action="{{ url_for('conciliacion.permiso') }}"><input type="hidden" name="csrf_token" value="{{ csrf_token }}">
<input type="hidden" name="usuario_id" value="{{ f.id }}"><input type="hidden" name="activo" value="{{ 0 if f.activo else 1 }}">
<button class="{{ 'on' if f.activo else '' }}">{{ 'Activo' if f.activo else 'Inactivo' }}</button></form></td>
<td>{% if not f.res %}Sin empezar{% elif not f.res.marcados %}Sin puntear{% else %}<span class="{{ 'si' if f.res.cuadra else 'no' }}">{{ 'Sí' if f.res.cuadra else 'No' }}</span>{% if not f.res.punteo.cuadra %} · punteo con error{% endif %}{% endif %}</td>
<td class="n">{{ '{:,.0f}'.format(f.res.diferencia|abs).replace(',', '.') if f.res else '' }}</td>
<td>{{ f.actualizado[8:10] ~ '/' ~ f.actualizado[5:7] ~ ' ' ~ f.actualizado[11:16] if f.actualizado else '' }}</td>
<td>{% if f.res %}<a href="{{ url_for('conciliacion.ver', usuario_id=f.id) }}">Ver</a>{% endif %}</td></tr>
{% else %}<tr><td colspan="8">No hay aprendices registrados.</td></tr>{% endfor %}
</table></div></div>"""

DETALLE = _ESTILO + """{% macro m(v) %}{{ '{:,.0f}'.format(v).replace(',', '.') }}{% endmacro %}
<title>Conciliación · {{ d.empresa }}</title><div class="w">
<p><a href="{{ url_for('conciliacion.panel') }}">← Volver</a></p>
<h1>{{ d.empresa or 'Sin nombre' }} · {{ d.periodo }}</h1>
<p>{{ d.elaboro }} · último cambio {{ actualizado }} ·
<span class="{{ 'si' if r.cuadra else 'no' }}">{{ 'La conciliación cuadra' if r.cuadra else 'No cuadra: diferencia ' ~ m(r.diferencia|abs) }}</span>
{% if not r.punteo.cuadra %} · <span class="no">el punteo no coincide</span>{% endif %}</p>
<div class="tbl"><table><tr><th>Desde el extracto</th><th class="n">Valor</th></tr>
<tr><td>Saldo según extracto</td><td class="n">{{ m(r.saldo_extracto) }}</td></tr>
{% for p in r.transito %}<tr><td>+ Consignación en tránsito {{ p.doc }}</td><td class="n">{{ m(p.deb) }}</td></tr>{% endfor %}
{% for p in r.pendientes %}<tr><td>− Pendiente de cobro {{ p.doc }}</td><td class="n">{{ m(-p.cred) }}</td></tr>{% endfor %}
{% for p in r.errores_banco %}<tr><td>Error del banco: {{ p.desc }}</td><td class="n">{{ m(p.deb - p.cred) }}</td></tr>{% endfor %}
<tr><th>Saldo ajustado</th><th class="n">{{ m(r.ajustado_extracto) }}</th></tr></table></div>
<div class="tbl"><table><tr><th>Desde libros</th><th class="n">Valor</th></tr>
<tr><td>Saldo en libros</td><td class="n">{{ m(r.saldo_libros) }}</td></tr>
{% for p in r.notas %}<tr><td>{{ '+ Nota crédito' if p.cred else '− Nota débito' }}: {{ p.desc }}</td><td class="n">{{ m(p.cred - p.deb) }}</td></tr>{% endfor %}
<tr><th>Saldo ajustado</th><th class="n">{{ m(r.ajustado_libros) }}</th></tr></table></div>
<div class="tbl"><table><tr><th>Cuenta</th><th>Concepto</th><th class="n">Débito</th><th class="n">Crédito</th></tr>
{% for l in r.asientos.lineas %}<tr><td>{{ l.cuenta }}</td><td>{{ l.concepto }}</td><td class="n">{{ m(l.debito) if l.debito }}</td><td class="n">{{ m(l.credito) if l.credito }}</td></tr>{% endfor %}
<tr><th colspan="2">Sumas iguales</th><th class="n">{{ m(r.asientos.total_debito) }}</th><th class="n">{{ m(r.asientos.total_credito) }}</th></tr></table></div>
</div>"""

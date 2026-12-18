/**
 * Taller guiado de conciliación de Activos (legacy/activos2/conciliacion_guiada/conciliacion_flask.py, montado en
 * /conciliacion): página libre de conciliación, taller guiado de 15 pasos (octubre, noviembre y preguntas de cierre)
 * y el panel del instructor. Tablas modulo_permiso, trabajo_conciliacion y taller_conciliacion del schema del taller.
 * El usuario sale de la sesión del taller (users.empresa_id hace de company_id).
 */
import { calcular, v } from '@/lib/comun/conciliacion-logica';
import { db, type Row } from '@/lib/server/db';
import { pyDumps, pyLoads, pyRound } from '@/lib/server/py';
import { abort, json, type Ctx } from '@/lib/server/taller-app';
import type { Activos } from './base';
import { PAGINA_CONCILIACION, PAGINA_TALLER } from './conciliacion-paginas';

const MODULO = 'conciliacion';
/** datetime.now() del servidor (PythonAnywhere estaba en UTC). */
const ahora = () => new Date().toISOString().slice(0, 19).replace('T', ' ');
const TOTAL_PASOS = 15;
const PASOS_TALLER: [string, string][] = [
  ...[['oct', 'Octubre'], ['nov', 'Noviembre']].flatMap(([m, n]) => [['hechos', '¿Qué toca el banco?'], ['aux', 'Libro auxiliar'], ['ext', 'Extracto'], ['punteo', 'Punteo'],
    ['partidas', 'Partidas conciliatorias'], ['conc', 'Conciliación'], ['ajustes', 'Asientos de ajuste']].map(([k, t]) => [`${m}-${k}`, `${n} · ${t}`] as [string, string])),
  ['cierre', 'Preguntas de cierre'],
];
const PREGUNTAS = [
  '¿Por qué el cheque 0004 no lleva asiento de ajuste, si el banco todavía no lo ha pagado?',
  'La consignación CONS-0005 se hizo el 30 de noviembre por la tarde. ¿En qué extracto debe aparecer y qué hacen si no aparece?',
  '¿Por qué la retención de 840 sobre los intereses es un activo para la empresa y no un gasto?',
  'Si el extracto mostrara el cheque 0003 pagado por 2.100.000 en lugar de 210.000, ¿quién se equivocó, lleva asiento y qué hace la empresa?',
  '¿Por qué no debe conciliar la misma persona que maneja la chequera?',
];

/** Avance del taller guiado: pasos correctos, intentos y valor X. */
function resumenTaller(datos: Row | null) {
  if (!datos || !Object.keys(datos).length) return null;
  const pasos: Row = datos.pasos || {};
  const hechos = PASOS_TALLER.filter(([k]) => (pasos[k] || {}).ok).length;
  const intentos = Object.values(pasos).reduce((s: number, p) => s + Math.trunc(Number((p || {}).intentos || 0)), 0);
  return { hechos, total: TOTAL_PASOS, intentos, x: datos.X ?? null, terminado: hechos === TOTAL_PASOS };
}

const ESTILO = `<style>
body{font-family:system-ui,sans-serif;margin:0;background:#f6f8f4;color:#1b2419}
.w{max-width:1000px;margin:0 auto;padding:24px 16px;display:grid;gap:16px}
table{border-collapse:collapse;width:100%;background:#fff}th,td{padding:8px;border-bottom:1px solid #d5ddd0;text-align:left}
th{background:#eef2ea;font-size:.8rem;text-transform:uppercase;letter-spacing:.05em}.n{text-align:right;font-variant-numeric:tabular-nums}
.si{color:#1d6b3a;font-weight:700}.no{color:#a3361f;font-weight:700}button{font:inherit;padding:6px 12px;border-radius:6px;border:1px solid #c5cfbf;background:#fff;cursor:pointer}
button.on{background:#2f7d0a;color:#fff;border-color:#2f7d0a}.tbl{overflow-x:auto}form{display:inline}
</style>`;
const e = (s: unknown) => (s === null || s === undefined ? 'None' : String(s)).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&#34;').replace(/'/g, '&#39;');
/** '{:,.0f}'.format(x).replace(',', '.') */
const m = (x: number) => {
  const n = pyRound(x);
  return (n < 0 ? '-' : '') + Math.abs(n).toFixed(0).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
};
const html = (cuerpo: string, status = 200) => new Response(cuerpo, { status, headers: { 'Content-Type': 'text/html; charset=utf-8' } });

export function rutasConciliacionGuiada(A: Activos) {
  const { app } = A;
  const RAIZ = A.BASE.replace(/\/$/, ''); // request.script_root
  const BASE = `${RAIZ}/conciliacion`;
  const INICIO = `${RAIZ}/`; // url_inicio="../" desde /conciliacion/; Next quita la barra final, así que va completo
  const volver = `<a href="${RAIZ}/">← Volver a Activos I</a>`;
  const BLOQUEADO = ESTILO + `<title>Conciliación bancaria</title><div class="w"><p>${volver}</p><h1>Conciliación bancaria</h1>
<p>Este módulo todavía no está activo para usted. El instructor lo activa cuando corresponda.</p></div>`;

  async function usuario(c: Ctx): Promise<Row | null> {
    const uid = c.sesion.uid;
    if (!uid) return null;
    const r = await db.get('SELECT id, username, nombre, role, empresa_id AS company_id FROM users WHERE id=? AND activo=1', uid);
    return r ? { ...r } : null;
  }
  async function activoPara(u: Row | null) {
    if (!u) return false;
    if (u.role === 'instructor') return true;
    const f = await db.get('SELECT activo FROM modulo_permiso WHERE usuario_id = ? AND modulo = ?', u.id, MODULO);
    return !!(f && f.activo);
  }
  async function requiereUsuario(c: Ctx) {
    const u = await usuario(c);
    if (!u) abort(401);
    return u;
  }
  async function requiereInstructor(c: Ctx) {
    const u = await requiereUsuario(c);
    if (u.role !== 'instructor') abort(403);
    return u;
  }
  const redirigir = (c: Ctx, ruta: string, status = 302) => new Response(null, { status, headers: { Location: new URL(ruta, c.url).toString() } });

  // ---------- aprendiz ----------
  // Next.js quita la barra final (/conciliacion/ → /conciliacion): la página se sirve en las dos.
  const pagina = async (c: Ctx) => {
    const u = await requiereUsuario(c);
    if (!(await activoPara(u))) return html(BLOQUEADO, 403);
    return html(PAGINA_CONCILIACION.replace(/__CSRF_TOKEN__/g, '').replace(/__API_URL__/g, `${BASE}/api/trabajo`).replace(/__URL_INICIO__/g, INICIO));
  };
  app.get('/conciliacion', pagina, 'conciliacion.pagina');
  app.get('/conciliacion/', pagina, 'conciliacion.pagina');

  app.get('/conciliacion/api/trabajo', async (c) => {
    const u = await requiereUsuario(c);
    if (!(await activoPara(u))) abort(403);
    const f = await db.get('SELECT datos FROM trabajo_conciliacion WHERE usuario_id = ?', u.id);
    return json({ datos: f ? pyLoads(f.datos, null) : null });
  }, 'conciliacion.api_trabajo');

  app.put('/conciliacion/api/trabajo', async (c) => {
    const u = await requiereUsuario(c);
    if (!(await activoPara(u))) abort(403);
    const datos = await c.json<Row>();
    if (!datos || Array.isArray(datos) || !Array.isArray(datos.libro)) abort(400);
    const texto = pyDumps(datos);
    if (texto.length > 500_000) abort(413);
    await db.run('INSERT INTO trabajo_conciliacion (usuario_id, datos, actualizado) VALUES (?, ?, ?) ' +
      'ON CONFLICT (usuario_id) DO UPDATE SET datos = excluded.datos, actualizado = excluded.actualizado', u.id, texto, ahora());
    return { ok: true };
  }, 'conciliacion.api_trabajo_put');

  // ---------- taller guiado ----------
  app.get('/conciliacion/taller', async (c) => {
    const u = await requiereUsuario(c);
    if (!(await activoPara(u))) return html(BLOQUEADO, 403);
    return html(PAGINA_TALLER.replace(/__CSRF_TOKEN__/g, '').replace(/__API_URL__/g, `${BASE}/api/taller`).replace(/__URL_INICIO__/g, INICIO)
      .replace(/__URL_LIBRE__/g, BASE));
  }, 'conciliacion.taller');

  app.get('/conciliacion/api/taller', async (c) => {
    const u = await requiereUsuario(c);
    if (!(await activoPara(u))) abort(403);
    const f = await db.get('SELECT datos FROM taller_conciliacion WHERE usuario_id = ?', u.id);
    return json({ datos: f ? pyLoads(f.datos, null) : null });
  }, 'conciliacion.api_taller');

  app.put('/conciliacion/api/taller', async (c) => {
    const u = await requiereUsuario(c);
    if (!(await activoPara(u))) abort(403);
    const datos = await c.json<Row>();
    const esDict = (x: unknown) => !!x && typeof x === 'object' && !Array.isArray(x);
    if (!esDict(datos) || !esDict(datos.pasos)) abort(400);
    const previo = await db.get('SELECT datos FROM taller_conciliacion WHERE usuario_id = ?', u.id);
    if (previo) { // la X no se cambia una vez fijada; solo el instructor reinicia
      const xPrevio = (pyLoads<Row>(previo.datos, {}) || {}).X;
      if (xPrevio !== null && xPrevio !== undefined) datos.X = xPrevio;
    }
    const texto = pyDumps(datos);
    if (texto.length > 300_000) abort(413);
    await db.run('INSERT INTO taller_conciliacion (usuario_id, datos, actualizado) VALUES (?, ?, ?) ' +
      'ON CONFLICT (usuario_id) DO UPDATE SET datos = excluded.datos, actualizado = excluded.actualizado', u.id, texto, ahora());
    return { ok: true };
  }, 'conciliacion.api_taller_put');

  // ---------- instructor ----------
  const form = (campos: string, boton: string) => `<form method="post" action="${BASE}/instructor/permiso"><input type="hidden" name="csrf_token" value="">\n  ${campos}${boton}</form>`;
  app.get('/conciliacion/instructor', async (c) => {
    await requiereInstructor(c);
    const filas = await db.all(`
      SELECT u.id, COALESCE(NULLIF(u.nombre, ''), u.username) AS nombre, (SELECT e.nombre FROM empresas e WHERE e.id = u.empresa_id) AS company_id,
             COALESCE(p.activo, 0) AS activo, t.datos, t.actualizado, tl.datos AS taller
      FROM users u
      LEFT JOIN modulo_permiso p ON p.usuario_id = u.id AND p.modulo = ?
      LEFT JOIN trabajo_conciliacion t ON t.usuario_id = u.id
      LEFT JOIN taller_conciliacion tl ON tl.usuario_id = u.id
      WHERE u.role = 'aprendiz'
      ORDER BY u.empresa_id NULLS FIRST, nombre, u.id`, MODULO);
    const cuerpo = filas.map((f) => {
      const datos: Row | null = f.datos ? pyLoads<Row | null>(f.datos, null) : null;
      const res = datos ? calcular(datos) : null;
      const tl = resumenTaller(f.taller ? pyLoads<Row | null>(f.taller, null) : null);
      const act: string = f.actualizado || '';
      const taller = !tl ? 'Sin empezar' : `<a href="${BASE}/instructor/taller/${f.id}">${tl.hechos} de ${tl.total} pasos</a>${tl.terminado ? ' <span class="si">✓</span>' : ''}<br><small>${tl.intentos} intentos · X = ${tl.x ? m(Number(tl.x)) : '—'}</small>`;
      const estado = !res ? 'Sin empezar' : !res.marcados ? 'Sin puntear'
        : `<span class="${res.cuadra ? 'si' : 'no'}">${res.cuadra ? 'Sí' : 'No'}</span>${!res.punteo.cuadra ? ' · punteo con error' : ''}`;
      return `<tr><td>${e(f.nombre)}</td><td>${f.company_id === null || f.company_id === undefined ? '' : e(f.company_id)}</td><td>${e((datos || {}).empresa || '')}</td>
<td>${form(`<input type="hidden" name="usuario_id" value="${f.id}"><input type="hidden" name="activo" value="${f.activo ? 0 : 1}">`, `<button class="${f.activo ? 'on' : ''}">${f.activo ? 'Activo' : 'Inactivo'}</button>`)}</td>
<td>${taller}</td>
<td>${estado}</td>
<td class="n">${res ? m(Math.abs(res.diferencia)) : ''}</td>
<td>${act ? e(`${act.slice(8, 10)}/${act.slice(5, 7)} ${act.slice(11, 16)}`) : ''}</td>
<td>${res ? `<a href="${BASE}/instructor/ver/${f.id}">Ver</a>` : ''}</td></tr>`;
    }).join('\n') || '<tr><td colspan="9">No hay aprendices registrados.</td></tr>';
    return html(ESTILO + `<title>Conciliación · instructor</title><div class="w">
<p>${volver}</p>
<h1>Conciliación bancaria · aprendices</h1>
<p>Active el módulo solo a quienes deben empezar. El aprendiz lo ve en cuanto usted lo activa: el taller guiado está en <a href="${BASE}/taller">/conciliacion/taller</a> y la página libre en <a href="${BASE}">/conciliacion/</a>.</p>
<div>
 ${form('<input type="hidden" name="todos" value="1"><input type="hidden" name="activo" value="1">', '<button class="on">Activar a todos</button>')}
 ${form('<input type="hidden" name="todos" value="1"><input type="hidden" name="activo" value="0">', '<button>Desactivar a todos</button>')}
</div>
<div class="tbl"><table><tr><th>Aprendiz</th><th>Grupo</th><th>Empresa</th><th>Módulo</th><th>Taller</th><th>Página libre: ¿cuadra?</th><th class="n">Diferencia</th><th>Último cambio</th><th></th></tr>
${cuerpo}
</table></div></div>`);
  }, 'conciliacion.panel');

  app.post('/conciliacion/instructor/permiso', async (c) => {
    await requiereInstructor(c);
    let f: FormData;
    try {
      f = await c.form();
    } catch {
      f = new FormData();
    }
    const activo = f.get('activo') === '1' ? 1 : 0;
    const ids = f.get('todos') === '1'
      ? (await db.all("SELECT id FROM users WHERE role = 'aprendiz' ORDER BY id")).map((r) => r.id as number)
      : f.getAll('usuario_id').filter((x) => typeof x === 'string' && /^\s*[+-]?\d+\s*$/.test(x)).map((x) => parseInt(String(x), 10));
    for (const uid of ids) {
      await db.run('INSERT INTO modulo_permiso (usuario_id, modulo, activo, actualizado) VALUES (?, ?, ?, ?) ' +
        'ON CONFLICT (usuario_id, modulo) DO UPDATE SET activo = excluded.activo, actualizado = excluded.actualizado', uid, MODULO, activo, ahora());
    }
    return redirigir(c, `${BASE}/instructor`);
  }, 'conciliacion.permiso');

  app.get('/conciliacion/instructor/taller/<int:usuario_id>', async (c) => {
    await requiereInstructor(c);
    const uid = Number(c.params.usuario_id);
    const f = await db.get('SELECT datos, actualizado FROM taller_conciliacion WHERE usuario_id = ?', uid);
    const u = await db.get("SELECT COALESCE(NULLIF(nombre, ''), username) AS nombre FROM users WHERE id = ?", uid);
    if (!f) abort(404);
    const d: Row = pyLoads<Row>(f.datos, {}) || {};
    const pasos: Row = d.pasos || {};
    const res = resumenTaller(d) || { hechos: 0, total: TOTAL_PASOS, intentos: 0 };
    const cierre: Row = (pasos.cierre || {}).r || {};
    const nombre = u ? u.nombre : uid;
    const filas = PASOS_TALLER.map(([k, t], i) => {
      const p = pasos[k] || {};
      const intentos = 'intentos' in p ? p.intentos : 0;
      const estado = p.ok ? '<span class="si">Correcto</span>' : intentos ? '<span class="no">En corrección</span>' : 'Pendiente';
      return `<tr><td>${i + 1}. ${e(t)}</td><td>${estado}</td><td class="n">${e(intentos)}</td></tr>`;
    }).join('');
    const resp = PREGUNTAS.map((q, i) => `<p><b>${i + 1}. ${e(q)}</b><br>${e(cierre[`q${i}`] || 'Sin responder')}</p>`).join('\n');
    const X = Number(d.X || 0);
    return html(ESTILO + `<title>Taller · ${e(nombre)}</title><div class="w">
<p><a href="${BASE}/instructor">← Volver</a></p>
<h1>Taller de conciliación · ${e(nombre)}</h1>
<p>X (CONS-0002) = ${d.X ? m(X) : '—'} · ${res.hechos} de ${res.total} pasos ·
${res.intentos} intentos · último cambio ${e(f.actualizado || '')}</p>
<p>Saldos ajustados esperados con su X: octubre ${m(37516580 + X)} ·
noviembre ${m(36802480 + X)}</p>
<div class="tbl"><table><tr><th>Paso</th><th>Estado</th><th class="n">Intentos</th></tr>
${filas}
</table></div>
<h2>Respuestas de cierre</h2>
${resp}
<form method="post" action="${BASE}/instructor/taller/${uid}/reiniciar">
<input type="hidden" name="csrf_token" value="">
<button onclick="return confirm('¿Borrar el avance del taller de este aprendiz?')">Reiniciar el taller de este aprendiz (borra su avance y le deja escribir otra X)</button></form>
</div>`);
  }, 'conciliacion.ver_taller');

  app.post('/conciliacion/instructor/taller/<int:usuario_id>/reiniciar', async (c) => {
    await requiereInstructor(c);
    await db.run('DELETE FROM taller_conciliacion WHERE usuario_id = ?', Number(c.params.usuario_id));
    return redirigir(c, `${BASE}/instructor`);
  }, 'conciliacion.reiniciar_taller');

  app.get('/conciliacion/instructor/ver/<int:usuario_id>', async (c) => {
    await requiereInstructor(c);
    const f = await db.get('SELECT datos, actualizado FROM trabajo_conciliacion WHERE usuario_id = ?', Number(c.params.usuario_id));
    if (!f) abort(404);
    const d: Row = pyLoads<Row>(f.datos, {}) || {};
    const r = calcular(d);
    const filas = (xs: Row[], fn: (p: Row) => string) => xs.map(fn).join('');
    return html(ESTILO + `
<title>Conciliación · ${e(d.empresa ?? '')}</title><div class="w">
<p><a href="${BASE}/instructor">← Volver</a></p>
<h1>${e(d.empresa || 'Sin nombre')} · ${e(d.periodo ?? '')}</h1>
<p>${e(d.elaboro ?? '')} · último cambio ${e(f.actualizado || '')} ·
<span class="${r.cuadra ? 'si' : 'no'}">${r.cuadra ? 'La conciliación cuadra' : 'No cuadra: diferencia ' + m(Math.abs(r.diferencia))}</span>
${!r.punteo.cuadra ? ' · <span class="no">el punteo no coincide</span>' : ''}</p>
<div class="tbl"><table><tr><th>Desde el extracto</th><th class="n">Valor</th></tr>
<tr><td>Saldo según extracto</td><td class="n">${m(r.saldo_extracto)}</td></tr>
${filas(r.transito, (p) => `<tr><td>+ Consignación en tránsito ${e(p.doc)}</td><td class="n">${m(v(p.deb))}</td></tr>`)}
${filas(r.pendientes, (p) => `<tr><td>− Pendiente de cobro ${e(p.doc)}</td><td class="n">${m(-v(p.cred))}</td></tr>`)}
${filas(r.errores_banco, (p) => `<tr><td>Error del banco: ${e(p.desc)}</td><td class="n">${m(v(p.deb) - v(p.cred))}</td></tr>`)}
<tr><th>Saldo ajustado</th><th class="n">${m(r.ajustado_extracto)}</th></tr></table></div>
<div class="tbl"><table><tr><th>Desde libros</th><th class="n">Valor</th></tr>
<tr><td>Saldo en libros</td><td class="n">${m(r.saldo_libros)}</td></tr>
${filas(r.notas, (p) => `<tr><td>${p.cred ? '+ Nota crédito' : '− Nota débito'}: ${e(p.desc)}</td><td class="n">${m(v(p.cred) - v(p.deb))}</td></tr>`)}
<tr><th>Saldo ajustado</th><th class="n">${m(r.ajustado_libros)}</th></tr></table></div>
<div class="tbl"><table><tr><th>Cuenta</th><th>Concepto</th><th class="n">Débito</th><th class="n">Crédito</th></tr>
${filas(r.asientos.lineas, (l) => `<tr><td>${e(l.cuenta)}</td><td>${e(l.concepto)}</td><td class="n">${l.debito ? m(l.debito) : ''}</td><td class="n">${l.credito ? m(l.credito) : ''}</td></tr>`)}
<tr><th colspan="2">Sumas iguales</th><th class="n">${m(r.asientos.total_debito)}</th><th class="n">${m(r.asientos.total_credito)}</th></tr></table></div>
</div>`);
  }, 'conciliacion.ver');
}

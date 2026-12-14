/**
 * Módulo de conciliación bancaria (legacy/taller_costos/conciliacion/): la lógica de conciliacion_logica.py y las
 * páginas de conciliacion_flask.py, montadas en /costos/conciliacion/. Usa las tablas modulo_permiso y
 * trabajo_conciliacion del schema costos.
 */
import { db, type Row } from '@/lib/server/db';
import { pyDumps, pyLoads, pyRound } from '@/lib/server/py';
import { abort, json, type Ctx } from '@/lib/server/taller-app';
import { app, conciliacionPara, type Usuario } from './base';
import { PAGINA_CONCILIACION } from './conciliacion-pagina';

const MODULO = 'conciliacion';
/** datetime.now() del servidor (PythonAnywhere estaba en UTC): "2026-12-13 20:49:05". */
const ahora = () => new Date().toISOString().slice(0, 19).replace('T', ' ');
const BASE = '/costos/conciliacion';
const INICIO = '/costos/';
const CUENTA_BANCOS = '111005 Bancos';

// ------------------------------------------------------------------ lógica (conciliacion_logica.py)
const v = (x: unknown) => {
  const n = typeof x === 'number' ? x : x === null || x === undefined || x === '' || x === false ? 0 : Number(x);
  return Number.isFinite(n) ? n : 0;
};
const esErrorBanco = (f: Row) => /error/i.test(f.cta || '');
const suma = (xs: number[]) => xs.reduce((s, x) => s + x, 0);

function asientosAjuste(notas: Row[]) {
  const lineas: Row[] = [];
  let debBancos = 0, credBancos = 0, faltan = 0;
  for (const r of notas) {
    let cta = String(r.cta || '').trim();
    if (!cta) {
      faltan++;
      cta = '(falta la cuenta)';
    }
    if (v(r.deb) > 0) {
      lineas.push({ cuenta: cta, concepto: r.desc ?? '', debito: v(r.deb), credito: 0 });
      credBancos += v(r.deb);
    }
    if (v(r.cred) > 0) {
      lineas.push({ cuenta: cta, concepto: r.desc ?? '', debito: 0, credito: v(r.cred) });
      debBancos += v(r.cred);
    }
  }
  if (debBancos) lineas.unshift({ cuenta: CUENTA_BANCOS, concepto: 'Notas crédito del extracto', debito: debBancos, credito: 0 });
  if (credBancos) lineas.push({ cuenta: CUENTA_BANCOS, concepto: 'Notas débito del extracto', debito: 0, credito: credBancos });
  const totD = suma(lineas.map((l) => l.debito)), totC = suma(lineas.map((l) => l.credito));
  return { lineas, total_debito: totD, total_credito: totC, sumas_iguales: pyRound(totD) === pyRound(totC), faltan_cuentas: faltan };
}

export function calcular(t: Row) {
  const libro: Row[] = t.libro || [], ext: Row[] = t.ext || [];
  const saldoLibros = v(t.libroIni) + suma(libro.filter((r) => !r.prev).map((r) => v(r.deb) - v(r.cred)));
  const saldoExtracto = v(t.extIni) + suma(ext.map((r) => v(r.cred) - v(r.deb)));
  const transito = libro.filter((r) => !r.ok && v(r.deb) > 0);
  const pendientes = libro.filter((r) => !r.ok && v(r.cred) > 0);
  const extSin = ext.filter((r) => !r.ok && (v(r.deb) > 0 || v(r.cred) > 0));
  const errores = extSin.filter(esErrorBanco), notas = extSin.filter((r) => !esErrorBanco(r));
  const ajExt = saldoExtracto + suma(transito.map((r) => v(r.deb))) - suma(pendientes.map((r) => v(r.cred))) + suma(errores.map((r) => v(r.deb) - v(r.cred)));
  const ajLib = saldoLibros + suma(notas.map((r) => v(r.cred) - v(r.deb)));
  const punteo: Row = {
    entradas_libro: suma(libro.filter((r) => r.ok).map((r) => v(r.deb))),
    entradas_extracto: suma(ext.filter((r) => r.ok).map((r) => v(r.cred))),
    salidas_libro: suma(libro.filter((r) => r.ok).map((r) => v(r.cred))),
    salidas_extracto: suma(ext.filter((r) => r.ok).map((r) => v(r.deb))),
  };
  punteo.cuadra = pyRound(punteo.entradas_libro) === pyRound(punteo.entradas_extracto) && pyRound(punteo.salidas_libro) === pyRound(punteo.salidas_extracto);
  return {
    marcados: libro.filter((r) => r.ok).length + ext.filter((r) => r.ok).length,
    saldo_libros: pyRound(saldoLibros, 2), saldo_extracto: pyRound(saldoExtracto, 2),
    transito, pendientes, errores_banco: errores, notas,
    ajustado_extracto: pyRound(ajExt, 2), ajustado_libros: pyRound(ajLib, 2), diferencia: pyRound(ajExt - ajLib, 2),
    cuadra: pyRound(ajExt) === pyRound(ajLib), punteo, asientos: asientosAjuste(notas),
  };
}

// ------------------------------------------------------------------ páginas
const ESTILO = `<style>
body{font-family:system-ui,sans-serif;margin:0;background:#f6f8f4;color:#1b2419}
.w{max-width:1000px;margin:0 auto;padding:24px 16px;display:grid;gap:16px}
table{border-collapse:collapse;width:100%;background:#fff}th,td{padding:8px;border-bottom:1px solid #d5ddd0;text-align:left}
th{background:#eef2ea;font-size:.8rem;text-transform:uppercase;letter-spacing:.05em}.n{text-align:right;font-variant-numeric:tabular-nums}
.si{color:#1d6b3a;font-weight:700}.no{color:#a3361f;font-weight:700}button{font:inherit;padding:6px 12px;border-radius:6px;border:1px solid #c5cfbf;background:#fff;cursor:pointer}
button.on{background:#2f7d0a;color:#fff;border-color:#2f7d0a}.tbl{overflow-x:auto}form{display:inline}
</style>`;
const BLOQUEADO = ESTILO + `<title>Conciliación bancaria</title><div class="w"><p><a href="${INICIO}">← Volver al taller</a></p><h1>Conciliación bancaria</h1>
<p>Este módulo todavía no está activo para usted. El instructor lo activa cuando corresponda.</p></div>`;

const e = (s: unknown) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&#34;').replace(/'/g, '&#39;');
/** '{:,.0f}'.format(x).replace(',', '.') */
const m = (x: number) => {
  const n = pyRound(x);
  return (n < 0 ? '-' : '') + Math.abs(n).toFixed(0).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
};
const html = (cuerpo: string, status = 200) => new Response(cuerpo, { status, headers: { 'Content-Type': 'text/html; charset=utf-8' } });

async function usuario(c: Ctx): Promise<Usuario | null> {
  const uid = c.sesion.uid;
  if (uid === undefined || uid === null) return null;
  return (await db.get<Usuario>('SELECT id, username, nombre, role, company_id FROM users WHERE id = ?', uid)) ?? null;
}
async function requiereUsuario(c: Ctx) {
  const u = await usuario(c);
  if (!u) abort(401, 'Debes iniciar sesión.');
  return u;
}
async function requiereInstructor(c: Ctx) {
  const u = await requiereUsuario(c);
  if (u.role !== 'instructor') abort(403);
  return u;
}

app.get('/conciliacion', async (c) => {
  const u = await requiereUsuario(c);
  if (!(await conciliacionPara(u))) return html(BLOQUEADO, 403);
  return html(PAGINA_CONCILIACION.replace(/\{\{ csrf_token \}\}/g, '').replace(/\{\{ api_url \}\}/g, `${BASE}/api/trabajo`).replace(/\{\{ url_inicio \}\}/g, INICIO));
}, 'conciliacion.pagina');

app.get('/conciliacion/api/trabajo', async (c) => {
  const u = await requiereUsuario(c);
  if (!(await conciliacionPara(u))) abort(403);
  const f = await db.get('SELECT datos FROM trabajo_conciliacion WHERE usuario_id = ?', u.id);
  return json({ datos: f ? pyLoads(f.datos, null) : null });
}, 'conciliacion.api_trabajo');

app.put('/conciliacion/api/trabajo', async (c) => {
  const u = await requiereUsuario(c);
  if (!(await conciliacionPara(u))) abort(403);
  const datos = await c.json<Row>();
  if (Array.isArray(datos) || !Array.isArray(datos.libro)) abort(400);
  const texto = pyDumps(datos);
  if (texto.length > 500_000) abort(413);
  await db.run('INSERT INTO trabajo_conciliacion (usuario_id, datos, actualizado) VALUES (?, ?, ?) ' +
    'ON CONFLICT (usuario_id) DO UPDATE SET datos = excluded.datos, actualizado = excluded.actualizado', u.id, texto, ahora());
  return { ok: true };
}, 'conciliacion.api_trabajo_put');

app.get('/conciliacion/instructor', async (c) => {
  await requiereInstructor(c);
  const filas = await db.all(`
    SELECT u.id, COALESCE(NULLIF(u.nombre, ''), u.username) AS nombre, u.company_id, c.nombre AS empresa_nombre,
           COALESCE(p.activo, 0) AS activo, t.datos, t.actualizado
    FROM users u
    LEFT JOIN modulo_permiso p ON p.usuario_id = u.id AND p.modulo = ?
    LEFT JOIN trabajo_conciliacion t ON t.usuario_id = u.id
    LEFT JOIN companies c ON c.id = u.company_id
    WHERE u.role = 'aprendiz'
    ORDER BY c.nombre NULLS FIRST, nombre`, MODULO);
  const form = (campos: string, boton: string) => `<form method="post" action="${BASE}/instructor/permiso"><input type="hidden" name="csrf_token" value="">${campos}${boton}</form>`;
  const cuerpo = filas.map((f) => {
    const datos: Row | null = f.datos ? pyLoads<Row | null>(f.datos, null) : null;
    const res = datos ? calcular(datos) : null;
    const act: string = f.actualizado || '';
    const estado = !res ? 'Sin empezar' : !res.marcados ? 'Sin puntear'
      : `<span class="${res.cuadra ? 'si' : 'no'}">${res.cuadra ? 'Sí' : 'No'}</span>${!res.punteo.cuadra ? ' · punteo con error' : ''}`;
    return `<tr><td>${e(f.nombre)}</td><td>${e(f.empresa_nombre ?? '')}</td><td>${e((datos || {}).empresa || '')}</td>
<td>${form(`<input type="hidden" name="usuario_id" value="${f.id}"><input type="hidden" name="activo" value="${f.activo ? 0 : 1}">`, `<button class="${f.activo ? 'on' : ''}">${f.activo ? 'Activo' : 'Inactivo'}</button>`)}</td>
<td>${estado}</td>
<td class="n">${res ? m(Math.abs(res.diferencia)) : ''}</td>
<td>${act ? e(`${act.slice(8, 10)}/${act.slice(5, 7)} ${act.slice(11, 16)}`) : ''}</td>
<td>${res ? `<a href="${BASE}/instructor/ver/${f.id}">Ver</a>` : ''}</td></tr>`;
  }).join('\n') || '<tr><td colspan="8">No hay aprendices registrados.</td></tr>';
  return html(ESTILO + `<title>Conciliación · instructor</title><div class="w">
<p><a href="${INICIO}">← Volver al taller</a></p>
<h1>Conciliación bancaria · aprendices</h1>
<p>Active el módulo solo a quienes deben empezar. El aprendiz lo ve en cuanto usted lo activa.</p>
<div>
 ${form('<input type="hidden" name="todos" value="1"><input type="hidden" name="activo" value="1">', '<button class="on">Activar a todos</button>')}
 ${form('<input type="hidden" name="todos" value="1"><input type="hidden" name="activo" value="0">', '<button>Desactivar a todos</button>')}
</div>
<div class="tbl"><table><tr><th>Aprendiz</th><th>Grupo</th><th>Empresa</th><th>Módulo</th><th>¿Cuadra?</th><th class="n">Diferencia</th><th>Último cambio</th><th></th></tr>
${cuerpo}
</table></div></div>`);
}, 'conciliacion.panel');

app.post('/conciliacion/instructor/permiso', async (c) => {
  await requiereInstructor(c);
  const f = await c.form();
  const activo = f.get('activo') === '1' ? 1 : 0;
  const ids = f.get('todos') === '1'
    ? (await db.all("SELECT id FROM users WHERE role = 'aprendiz'")).map((r) => r.id as number)
    : f.getAll('usuario_id').map((x) => Number(x)).filter((x) => Number.isInteger(x));
  for (const uid of ids) {
    await db.run('INSERT INTO modulo_permiso (usuario_id, modulo, activo, actualizado) VALUES (?, ?, ?, ?) ' +
      'ON CONFLICT (usuario_id, modulo) DO UPDATE SET activo = excluded.activo, actualizado = excluded.actualizado', uid, MODULO, activo, ahora());
  }
  return Response.redirect(new URL(`${BASE}/instructor`, c.url), 302);
}, 'conciliacion.permiso');

app.get('/conciliacion/instructor/ver/<int:usuario_id>', async (c) => {
  await requiereInstructor(c);
  const f = await db.get('SELECT datos, actualizado FROM trabajo_conciliacion WHERE usuario_id = ?', Number(c.params.usuario_id));
  if (!f) abort(404);
  const d: Row = pyLoads<Row>(f.datos, {}) || {};
  const r = calcular(d);
  const filas = (xs: Row[], fn: (p: Row) => string) => xs.map(fn).join('');
  return html(ESTILO + `
<title>Conciliación · ${e(d.empresa)}</title><div class="w">
<p><a href="${BASE}/instructor">← Volver</a></p>
<h1>${e(d.empresa || 'Sin nombre')} · ${e(d.periodo)}</h1>
<p>${e(d.elaboro)} · último cambio ${e(f.actualizado || '')} ·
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

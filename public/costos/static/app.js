/* Taller de Costos II · interfaz principal */
'use strict';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));
const esc = (s) => String(s === null || s === undefined ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const S = { user: null, tipos: {}, instalado: true, registro: 'abierto' };
const MODULOS = {};
let POLL = null;

/* ------------------------------------------------------------------ formato */
const nf0 = new Intl.NumberFormat('es-CO', { maximumFractionDigits: 0 });
const nf2 = new Intl.NumberFormat('es-CO', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const nf1 = new Intl.NumberFormat('es-CO', { maximumFractionDigits: 1 });
const nfx = new Intl.NumberFormat('es-CO', { maximumFractionDigits: 4 });
const F = {
  money(v) {
    if (v === null || v === undefined || !isFinite(v)) return '—';
    const r = Math.round(v * 100) / 100;
    const s = Math.abs(r) < 100000 && !Number.isInteger(r) ? nf2.format(Math.abs(r)) : nf0.format(Math.abs(Math.round(r)));
    return (r < 0 ? '−$ ' : '$ ') + s;
  },
  unid(v) { return !isFinite(v) ? '—' : (Number.isInteger(Math.round(v * 100) / 100) ? nf0.format(v) : nf2.format(v)); },
  num(v) { return !isFinite(v) ? '—' : nfx.format(v); },
  pct(v) { return !isFinite(v) ? '—' : nf2.format(v * 100) + ' %'; },
  any(v, kind) { return (F[kind] || F.num)(v); },
  fecha(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    return d.toLocaleString('es-CO', { timeZone: 'America/Bogota', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  },
  input(v) { return (v === null || v === undefined || v === '') ? '' : (typeof v === 'number' ? nfx.format(v) : String(v)); },
};

/* ------------------------------------------------------------------ utilidades */
async function api(method, url, body, isForm) {
  const opt = { method, headers: {}, credentials: 'same-origin' };
  if (body !== undefined) {
    if (isForm) opt.body = body;
    else { opt.headers['Content-Type'] = 'application/json'; opt.body = JSON.stringify(body); }
  }
  const r = await fetch(url, opt);
  let data = null;
  try { data = await r.json(); } catch (e) { data = {}; }
  if (!r.ok) {
    if (r.status === 401 && !url.includes('/login')) { S.user = null; location.hash = '#/login'; }
    const err = new Error(data.mensaje || data.error || 'Error ' + r.status);
    err.status = r.status; err.data = data;
    throw err;
  }
  return data;
}
function toast(msg, ms = 2800) {
  const t = $('#toast');
  t.textContent = msg; t.hidden = false;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => { t.hidden = true; }, ms);
}
function modal(html, opts = {}) {
  const m = $('#modal'), b = $('#modal-box');
  b.className = 'modal-box' + (opts.ancho ? ' ancho' : '');
  b.innerHTML = html;
  m.hidden = false;
  m.onclick = (e) => { if (e.target === m) cerrarModal(); };
  return b;
}
function cerrarModal() { $('#modal').hidden = true; $('#modal-box').innerHTML = ''; }
function confirmar(msg) { return window.confirm(msg); }
function getPath(o, path) { return path.split('.').reduce((a, k) => (a === null || a === undefined ? undefined : a[k]), o); }
function setPath(o, path, v) {
  const ks = path.split('.');
  let a = o;
  ks.slice(0, -1).forEach((k, i) => {
    if (a[k] === undefined || a[k] === null) a[k] = /^\d+$/.test(ks[i + 1]) ? [] : {};
    a = a[k];
  });
  a[ks[ks.length - 1]] = v;
}
function vacio(v) { return v === undefined || v === null || String(v).trim() === ''; }
function formData(form) {
  const o = {};
  new FormData(form).forEach((v, k) => { o[k] = v; });
  return o;
}

/* ------------------------------------------------------------------ navegación */
const ICO = {
  inicio: '<path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/><path d="M10 20v-6h4v6"/>',
  empresa: '<path d="M3 21h18"/><path d="M5 21V8l6-4v17"/><path d="M11 21V10l8 3v8"/><path d="M8 10v.01M8 14v.01M8 18v.01M15 15v.01M15 18v.01"/>',
  plan: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/><path d="M8 14h3M8 17h6"/>',
  aprende: '<path d="M4 5a2 2 0 012-2h13v16H6a2 2 0 00-2 2z"/><path d="M4 19V5"/><path d="M9 7h6M9 11h6"/>',
  galeria: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  panel: '<path d="M12 3l8 4v5c0 5-3.5 8-8 9-4.5-1-8-4-8-9V7z"/><path d="M9 12l2 2 4-4"/>',
  cuenta: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/>',
  salir: '<path d="M15 4h4v16h-4"/><path d="M10 8l-4 4 4 4"/><path d="M6 12h10"/>',
  ayuda: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 015 .5c0 1.5-2.5 2-2.5 3.5"/><path d="M12 17v.01"/>',
};
const ico = (k) => `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">${ICO[k]}</svg>`;

function renderNav() {
  const nav = $('#nav');
  const sinMenu = !S.user;
  document.body.classList.toggle('sin-menu', sinMenu);
  if (sinMenu) { nav.innerHTML = ''; $('#side-pie').innerHTML = ''; $('#top-der').innerHTML = ''; pintarBandaCorreccion(); return; }
  const ins = S.user.role === 'instructor';
  const h = location.hash.replace(/^#/, '') || '/';
  const act = (re) => (re.test(h) ? 'activo' : '');
  const miEmp = S.user.company_id ? '#/empresa/' + S.user.company_id : '#/';
  const item = (href, k, txt, cls) => `<a href="${href}" class="${cls}">${ico(k)}<span>${txt}</span></a>`;
  nav.innerHTML = `
    ${item('#/', 'inicio', 'Inicio', act(/^\/$/))}
    ${ins ? item('#/empresas', 'empresa', 'Empresas', act(/^\/(empresas?|ejercicio)(\/|$)/)) : item(miEmp, 'empresa', 'Mi empresa', act(/^\/(empresa|ejercicio)/))}
    ${ins ? item('#/admin/curso', 'plan', 'Plan de clases', act(/^\/admin\/curso/)) : (S.user.company_id ? item(miEmp, 'plan', 'Plan de clases', '') : '')}
    ${item('#/taller', 'plan', 'Taller integrador', act(/^\/taller/))}
    ${item('#/evaluacion', 'panel', 'Evaluación', act(/^\/evaluacion/))}
    ${item('#/guia', 'aprende', 'Aprende', act(/^\/guia/))}
    ${item('#/galeria', 'galeria', 'Galería', act(/^\/galeria/))}
    ${ins ? item('#/avance', 'panel', 'Avance de aprendices', act(/^\/avance/)) : ''}
    ${ins ? item('#/revision', 'panel', 'Revisión con clave', act(/^\/revision/)) : ''}
    ${ins ? item('#/admin/usuarios', 'panel', 'Panel del instructor', act(/^\/admin\/(usuarios|actividad|ajustes)/)) : ''}
    <div class="nav-sep">Mi cuenta</div>
    ${item('#/cuenta', 'cuenta', 'Mi cuenta', act(/^\/cuenta/))}
    <a href="javascript:void(0)" id="btn-salir">${ico('salir')}<span>Salir</span></a>`;
  const ses = S.sesion || 1;
  $('#side-pie').innerHTML = `<div class="pie-sesion"><div class="row" style="justify-content:space-between"><small>Avance del curso</small><b>Sesión ${ses} de 15</b></div>
    <div class="barra"><span style="width:${Math.round(ses / 15 * 100)}%"></span></div></div>`;
  pintarBandaCorreccion();
  const ini = S.user.nombre.split(' ').filter(Boolean).slice(0, 2).map((x) => x[0]).join('').toUpperCase();
  $('#top-der').innerHTML = `<span class="chip sesion-chip">Sesión ${ses} de 15</span>
    <a class="ico-btn" href="#/guia" title="Aprende">${ico('ayuda')}</a>
    <a class="avatar-top" href="#/cuenta" title="Mi cuenta"><span class="avatar">${esc(ini)}</span><span class="quien"><b>${esc(S.user.nombre)}</b><small>${ins ? 'Instructor' : 'Aprendiz'}</small></span></a>`;
  $('#btn-salir').onclick = async () => { await api('POST', 'api/logout'); S.user = null; location.hash = '#/login'; };
}
function setTitulo(t) { const el = $('#top-titulo'); if (el) el.textContent = t || ''; }
function cerrarMenu() { document.body.classList.remove('menu-abierto'); }
document.addEventListener('DOMContentLoaded', () => {
  const hb = $('#hamb'); if (hb) hb.onclick = () => document.body.classList.toggle('menu-abierto');
  const v = $('#velo'); if (v) v.onclick = cerrarMenu;
});

/* Tarjetas de resumen (estilo tablero) */
function resumenCards(items) {
  return `<div class="resumen">${items.map((it) => `<div class="res-card">
    <div class="res-tit">${it.titulo}</div><div class="res-val">${it.valor}</div>
    ${it.barra !== undefined ? `<div class="barra"><span style="width:${Math.max(0, Math.min(100, it.barra))}%"></span></div>` : ''}
    ${it.nota ? `<div class="res-nota">${it.nota}</div>` : ''}</div>`).join('')}</div>`;
}

async function router() {
  if (POLL) { clearInterval(POLL); POLL = null; }
  if (EX && EX.dirty) await guardarEjercicio();
  if (EX && EX.respDirty) await guardarRespuestas(true);
  EX = null;
  cerrarModal();
  const h = location.hash.replace(/^#/, '') || '/';
  const parts = h.split('/').filter(Boolean);
  const app = $('#app');
  if (!S.user && !['login', 'registro'].includes(parts[0])) { location.hash = S.instalado ? '#/login' : '#/registro'; return; }
  renderNav();
  cerrarMenu();
  setTitulo({ '': 'Inicio', empresas: 'Empresas', empresa: 'Empresa', ejercicio: 'Ejercicio', galeria: 'Galería', taller: 'Taller integrador', evaluacion: 'Evaluación', guia: 'Aprende', admin: 'Panel del instructor', cuenta: 'Mi cuenta', revision: 'Revisión con clave', avance: 'Avance de aprendices' }[parts[0] || ''] || '');
  window.scrollTo(0, 0);
  try {
    if (parts[0] === 'login') return pageLogin(app);
    if (parts[0] === 'registro') return pageRegistro(app);
    if (parts[0] === 'empresas') return await pageEmpresas(app);
    if (parts[0] === 'empresa') return await pageEmpresa(app, +parts[1], parts[2] || 'ejercicios');
    if (parts[0] === 'ejercicio') return await pageEjercicio(app, +parts[1]);
    if (parts[0] === 'galeria') return await pageGaleria(app);
    if (parts[0] === 'guia') return pageGuia(app, parts[1]);
    if (parts[0] === 'taller') return await pageTaller(app);
    if (parts[0] === 'evaluacion') return await pageEvaluacion(app);
    if (parts[0] === 'admin') return await pageAdmin(app, parts[1] || 'usuarios');
    if (parts[0] === 'cuenta') return pageCuenta(app);
    if (parts[0] === 'avance' && S.user.role === 'instructor' && typeof pageAvance === 'function') return await pageAvance(app);
    if (parts[0] === 'revision') return await pageRevision(app, +parts[1] || 0, +parts[2] || 0);
    return await pageInicio(app);
  } catch (e) {
    app.innerHTML = `<div class="card"><div class="error">${esc(e.message)}</div><a href="#/">Volver al inicio</a></div>`;
  }
}

/* ------------------------------------------------------------------ autenticación */
function pageLogin(app) {
  if (S.user) { location.hash = '#/'; return; }
  app.innerHTML = `
  <div class="auth">
    <div class="card">
      <h1>Ingresar</h1>
      <p class="muted">Plataforma del taller de Costos II: cada grupo trabaja en su empresa y el sistema calcula y revisa los costeos.</p>
      <div id="err"></div>
      <form id="f">
        <label class="campo"><span>Usuario</span><input name="username" autocomplete="username" required></label>
        <label class="campo"><span>Contraseña</span><input name="password" type="password" autocomplete="current-password" required></label>
        <button class="primario" style="width:100%;justify-content:center">Ingresar</button>
      </form>
      ${S.registro === 'abierto' ? '<p style="margin-top:14px">¿No tienes cuenta? <a href="#/registro">Regístrate aquí</a></p>' : '<p class="muted" style="margin-top:14px">Si no tienes cuenta, pídela al instructor.</p>'}
    </div>
  </div>`;
  $('#f').onsubmit = async (e) => {
    e.preventDefault();
    try {
      const r = await api('POST', 'api/login', formData(e.target));
      S.user = r.usuario; location.hash = '#/';
    } catch (er) { $('#err').innerHTML = `<div class="error">${esc(er.message)}</div>`; }
  };
}

function pageRegistro(app) {
  if (S.user) { location.hash = '#/'; return; }
  const primero = !S.instalado;
  app.innerHTML = `
  <div class="auth">
    <div class="card">
      <h1>${primero ? 'Configurar la plataforma' : 'Crear mi cuenta'}</h1>
      ${primero ? '<div class="info">Esta es la primera cuenta: quedará como <b>instructor</b> (administrador). Después los aprendices se registran y se unen a sus empresas.</div>'
        : '<p class="muted">Si tu grupo ya creó la empresa, escribe el código que les aparece en la página de la empresa. Si no, déjalo vacío y créala después.</p>'}
      <div id="err"></div>
      <form id="f">
        <label class="campo"><span>Nombre completo</span><input name="nombre" required></label>
        <label class="campo"><span>Usuario (sin espacios)</span><input name="username" autocomplete="username" required></label>
        <label class="campo"><span>Contraseña</span><input name="password" type="password" autocomplete="new-password" required></label>
        ${primero ? '' : '<label class="campo"><span>Código de la empresa (opcional)</span><input name="codigo" placeholder="Ej. K7M2QX" style="text-transform:uppercase"></label>'}
        <button class="primario" style="width:100%;justify-content:center">${primero ? 'Crear cuenta del instructor' : 'Crear cuenta'}</button>
      </form>
      ${primero ? '' : '<p style="margin-top:14px">¿Ya tienes cuenta? <a href="#/login">Ingresa</a></p>'}
    </div>
  </div>`;
  $('#f').onsubmit = async (e) => {
    e.preventDefault();
    try {
      const r = await api('POST', 'api/registro', formData(e.target));
      S.user = r.usuario; S.instalado = true; location.hash = '#/';
    } catch (er) { $('#err').innerHTML = `<div class="error">${esc(er.message)}</div>`; }
  };
}

function pageCuenta(app) {
  app.innerHTML = `
  <div class="auth"><div class="card">
    <h2>Mi cuenta</h2>
    <p><b>${esc(S.user.nombre)}</b><br><span class="muted">Usuario: ${esc(S.user.username)}</span></p>
    <h3>Cambiar contraseña</h3>
    <div id="err"></div>
    <form id="f">
      <label class="campo"><span>Contraseña actual</span><input name="actual" type="password" required></label>
      <label class="campo"><span>Nueva contraseña</span><input name="nueva" type="password" required></label>
      <button class="primario">Guardar</button>
    </form>
  </div></div>`;
  $('#f').onsubmit = async (e) => {
    e.preventDefault();
    try { await api('POST', 'api/clave', formData(e.target)); toast('Contraseña actualizada'); e.target.reset(); }
    catch (er) { $('#err').innerHTML = `<div class="error">${esc(er.message)}</div>`; }
  };
}

/* ------------------------------------------------------------------ inicio */
async function pageInicio(app) {
  const u = S.user;
  if (u.role !== 'instructor') {
    const me = await api('GET', 'api/estado');
    S.user = me.usuario;
    if (S.conciliacion !== !!me.conciliacion) { S.conciliacion = !!me.conciliacion; renderNav(); }
    if (S.user.company_id) return tableroAprendiz(app);
    app.innerHTML = `
      <h1>Hola, ${esc(u.nombre.split(' ')[0])}</h1>
      <p class="muted">Todavía no perteneces a una empresa. Únete a la de tu grupo con el código o créala.</p>
      <div class="grid c2">
        <div class="card"><h2>Unirme a la empresa de mi grupo</h2>
          <p class="muted">Pide el código a un compañero: aparece en la página de la empresa.</p>
          <div id="err1"></div>
          <form id="f1" class="row"><input name="codigo" placeholder="Código, ej. K7M2QX" style="max-width:220px;text-transform:uppercase" required><button class="primario">Unirme</button></form>
        </div>
        <div class="card"><h2>Crear la empresa de mi grupo</h2>
          <div id="err2"></div>
          <form id="f2">${camposEmpresa({})}<button class="primario">Crear empresa</button></form>
        </div>
      </div>`;
    $('#f1').onsubmit = async (e) => {
      e.preventDefault();
      try { const r = await api('POST', 'api/empresas/unirse', formData(e.target)); S.user.company_id = r.id; location.hash = '#/empresa/' + r.id; }
      catch (er) { $('#err1').innerHTML = `<div class="error">${esc(er.message)}</div>`; }
    };
    $('#f2').onsubmit = async (e) => {
      e.preventDefault();
      try { const r = await api('POST', 'api/empresas', formData(e.target)); S.user.company_id = r.id; location.hash = '#/empresa/' + r.id; }
      catch (er) { $('#err2').innerHTML = `<div class="error">${esc(er.message)}</div>`; }
    };
    return;
  }
  // La empresa de ejemplo del docente se crea sola la primera vez que el instructor entra
  let revisado = false;
  try { revisado = sessionStorage.getItem('ejemplo_v') === '102'; } catch (e) { /* nada */ }
  if (!S.ejemplo || !revisado) {
    try {
      const nuevo = !S.ejemplo, r = await crearEmpresaEjemplo(); S.ejemplo = String(r.id);
      if (nuevo) toast('Se creó su empresa de ejemplo: Panadería El Buen Trigo');
      else if (r.nuevos.length) toast('Se completó su empresa de ejemplo');
      try { sessionStorage.setItem('ejemplo_v', '102'); } catch (e) { /* nada */ }
    } catch (e) { console.warn(e); }
  }
  return tableroInstructor(app);
}
async function pageEmpresas(app) {
  if (S.user.role !== 'instructor') { location.hash = S.user.company_id ? '#/empresa/' + S.user.company_id : '#/'; return; }
  const todas = await api('GET', 'api/empresas');
  const ej = todas.find((c) => String(c.id) === String(S.ejemplo));
  const cs = todas.filter((c) => c !== ej);
  app.innerHTML = `
    <div class="row" style="margin-bottom:14px"><h1 style="margin:0">Empresas</h1><span class="spacer"></span>
      <button class="primario" id="nueva">+ Nueva empresa</button></div>
    ${ej ? `<h2 style="margin:18px 0 10px">🍞 Mi empresa de ejemplo</h2>
      <p class="muted" style="margin-top:-4px">Resuelta paso a paso: proyéctela en clase para mostrar cómo se hace cada sesión. Los aprendices no la ven.</p>
      <div class="grid c3">${tarjetaEmpresa(ej)}</div>` : ''}
    <h2 style="margin:18px 0 10px">Empresas de los aprendices <small class="muted">(${cs.length})</small></h2>
    ${cs.length ? '' : '<div class="info">Aún no hay empresas. Créalas tú o pide a cada grupo que se registre y cree la suya.</div>'}
    <div class="grid c3">${cs.map(tarjetaEmpresa).join('')}</div>`;
  $('#nueva').onclick = () => {
    const b = modal(`<h2>Nueva empresa</h2><div id="err"></div><form id="f">${camposEmpresa({})}
      <div class="row"><button class="primario">Crear</button><button type="button" onclick="cerrarModal()">Cancelar</button></div></form>`);
    $('#f', b).onsubmit = async (e) => {
      e.preventDefault();
      try { const r = await api('POST', 'api/empresas', formData(e.target)); cerrarModal(); location.hash = '#/empresa/' + r.id; }
      catch (er) { $('#err', b).innerHTML = `<div class="error">${esc(er.message)}</div>`; }
    };
  };
}
/* ------------------------------------------------------------------ v11.3: tablero de Inicio */
const REFS_TABLERO = [['fabrica', 'Mi Fábrica'], ['mes1', 'Procesos mes 1'], ['mes2', 'Procesos mes 2'], ['estandar', 'Costo estándar'], ['abc', 'ABC']];
function resumenAprendices(emp) {
  return emp.miembros.map((m) => {
    let ok = 0, tot = 0, cuadrados = 0, ultima = null, trabajados = 0;
    emp.ejercicios.forEach((e) => {
      const x = (e.avance.integrantes || []).find((i) => i.id === m.id);
      if (!x) return;
      ok += x.correctas; tot += x.total;
      if (x.cuadro) cuadrados++;
      if (x.total) trabajados++;
      if (x.updated_at && (!ultima || x.updated_at > ultima)) ultima = x.updated_at;
    });
    return { ...m, empresa: emp.nombre, empresa_id: emp.id, ok, tot, pct: tot ? Math.round(ok / tot * 100) : 0, cuadrados, trabajados, ultima };
  });
}
function celdaRef(emp, ref) {
  const e = emp.ejercicios.find((x) => x.ref === ref);
  if (!e) return '<span class="tb-celda vacia" title="No ha empezado">—</span>';
  const av = e.avance, n = av.integrantes.length;
  const cls = av.completo ? 'ok' : av.cuadraron ? 'medio' : 'bajo';
  return `<a class="tb-celda ${cls}" href="#/ejercicio/${e.id}" title="${av.cuadraron} de ${n} integrantes cuadraron">${av.completo ? '✔' : `${av.cuadraron}/${n || 0}`}</a>`;
}
function barraH(pct, txt) { return `<div class="tb-barra"><span style="width:${Math.max(0, Math.min(100, pct))}%"></span></div><small class="muted">${txt}</small>`; }

async function tableroInstructor(app) {
  const t = await api('GET', 'api/tablero');
  const ses = t.sesion || S.sesion || 1, planS = PLAN_CURSO[ses - 1];
  const emps = t.empresas;
  const alumnos = emps.flatMap(resumenAprendices);
  const exs = emps.flatMap((e) => e.ejercicios);
  const completos = exs.filter((e) => e.avance.completo).length;
  const evals = exs.filter((e) => e.ref === 'evaluacion').length;
  const hoyRef = planS.ref;
  const alDia = emps.filter((e) => { const x = e.ejercicios.find((y) => y.ref === hoyRef); return x && x.avance.integrantes.some((i) => i.correctas > 0); }).length;
  const atrasados = alumnos.filter((a) => a.ok === 0).sort((a, b) => a.empresa.localeCompare(b.empresa));
  const ranking = alumnos.slice().sort((a, b) => b.pct - a.pct || b.ok - a.ok);
  const pctEmp = (e) => { const r = resumenAprendices(e); const ok = r.reduce((s, a) => s + a.ok, 0), tot = r.reduce((s, a) => s + a.tot, 0); return tot ? Math.round(ok / tot * 100) : 0; };
  app.innerHTML = `
    <div class="row" style="margin-bottom:14px"><h1 style="margin:0">Tablero del curso</h1><span class="spacer"></span>
      <a class="btn" href="#/admin/tutorial">📗 Tutorial</a>${S.ejemplo ? `<a class="btn" href="#/empresa/${S.ejemplo}">🍞 Panadería de ejemplo</a>` : ''}<a class="btn" href="#/empresas">${ico('empresa')} Ver empresas</a></div>
    ${resumenCards([
      { titulo: 'Sesión de hoy', valor: `${ses} <small>de 15</small>`, barra: ses / 15 * 100, nota: esc(planS.tema) },
      { titulo: 'Grupos Colaborativos', valor: emps.length, nota: `${emps.filter((e) => !e.miembros.length).length} sin integrantes${t.sin_empresa ? ` · ${t.sin_empresa} aprendices sin empresa` : ''}` },
      { titulo: 'Al día con la sesión de hoy', valor: `${alDia} <small>de ${emps.length}</small>`, barra: emps.length ? alDia / emps.length * 100 : 0, nota: 'Ya empezaron: ' + esc(planS.avance) },
      { titulo: 'Aprendices', valor: alumnos.length, nota: `${atrasados.length} sin ningún cálculo correcto` },
      { titulo: 'Ejercicios completos', valor: `${completos} <small>de ${exs.length}</small>`, barra: exs.length ? completos / exs.length * 100 : 0, nota: evals ? `${evals} de evaluación asignados` : 'Completo = todos los integrantes cuadraron' },
    ])}
    ${!emps.length ? `<div class="info" style="margin-top:14px">Todavía no hay empresas de aprendices. Cada Grupo Colaborativo se registra, crea su empresa y sube sus avances con <b>📥 Cargar avances desde Excel</b>. Aquí verá cómo va cada uno.</div>` : `
    <div class="card" style="margin-top:14px"><h3 style="margin-top:0">Avance de cada Grupo Colaborativo</h3>
      <p class="muted" style="margin-top:-4px">Cada casilla dice cuántos integrantes cuadraron todos sus cálculos (✔ = todos). La columna marcada es la de la sesión de hoy.</p>
      <div class="tabla-scroll"><table class="tablero-tabla"><thead><tr><th>Empresa</th>${REFS_TABLERO.map(([r, n]) => `<th class="c ${r === hoyRef ? 'hoy' : ''}">${n}</th>`).join('')}<th>Cálculos correctos</th><th>Última actividad</th></tr></thead><tbody>
      ${emps.map((e) => `<tr><td><a href="#/empresa/${e.id}"><b>${esc(e.nombre)}</b></a>${e.grupo ? `<br><small class="muted">${esc(e.grupo)}</small>` : ''}<br><small class="muted">${e.miembros.length} integrante${e.miembros.length === 1 ? '' : 's'}</small></td>
        ${REFS_TABLERO.map(([r]) => `<td class="c ${r === hoyRef ? 'hoy' : ''}">${celdaRef(e, r)}</td>`).join('')}
        <td style="min-width:140px">${barraH(pctEmp(e), pctEmp(e) + ' %')}</td><td><small>${e.ultima_actividad ? F.fecha(e.ultima_actividad) : '<span class="muted">Sin actividad</span>'}</small></td></tr>`).join('')}
      </tbody></table></div></div>
    <div class="grid c2">
      <div class="card"><h3 style="margin-top:0">⚠ Aprendices que necesitan ayuda</h3>
        ${atrasados.length ? `<p class="muted" style="margin-top:-4px">Todavía no tienen ningún cálculo correcto con su propia cuenta.</p><ul class="tb-lista">${atrasados.map((a) => `<li><b>${esc(a.nombre)}</b> · <a href="#/empresa/${a.empresa_id}">${esc(a.empresa)}</a> <button class="mini" data-como="${a.id}">✏️ Corregir</button><br><small class="muted">${a.ultima ? 'Último cálculo: ' + F.fecha(a.ultima) : 'No ha escrito cálculos'}</small></li>`).join('')}</ul>`
          : '<p class="muted">Todos los aprendices tienen al menos un cálculo correcto. 👏</p>'}</div>
      <div class="card"><h3 style="margin-top:0">📈 Avance de cada aprendiz</h3>
        ${ranking.length ? `<div class="tb-rank">${ranking.map((a) => `<div class="tb-fila"><div><b>${esc(a.nombre)}</b> <small class="muted">${esc(a.empresa)}</small></div>${barraH(a.pct, `${a.ok} de ${a.tot} cálculos · ${a.cuadrados} ejercicio${a.cuadrados === 1 ? '' : 's'} cuadrado${a.cuadrados === 1 ? '' : 's'}`)}</div>`).join('')}</div>`
          : '<p class="muted">Cuando los aprendices escriban sus cálculos, aquí verá el avance de cada uno.</p>'}</div>
    </div>`}
    <div class="card"><h3 style="margin-top:0">Actividad reciente</h3>
      <ul class="historial">${t.actividad.map((h) => `<li><span class="cuando">${F.fecha(h.updated_at)}</span><span><a href="#/empresa/${h.company_id}">${esc(h.empresa || '')}</a> · <b>${esc(h.user_nombre || '')}</b> ${esc(h.accion)}${h.ejercicio ? ` <a href="#/ejercicio/${h.exercise_id}">“${esc(h.ejercicio)}”</a>` : ''}</span></li>`).join('') || '<li class="muted">Sin actividad todavía.</li>'}</ul></div>`;
}

async function tableroAprendiz(app) {
  const t = await api('GET', 'api/tablero');
  const emp = t.empresas[0];
  if (!emp) { location.hash = '#/empresa/' + S.user.company_id; return; }
  const ses = t.sesion || S.sesion || 1, planS = PLAN_CURSO[ses - 1];
  const yo = resumenAprendices({ ...emp, miembros: [{ id: S.user.id, nombre: S.user.nombre }] })[0];
  const equipo = resumenAprendices(emp);
  const hoyEx = emp.ejercicios.find((e) => e.ref === planS.ref);
  const miHoy = hoyEx && hoyEx.avance.integrantes.find((i) => i.id === S.user.id);
  const evals = emp.ejercicios.filter((e) => e.ref === 'evaluacion');
  const mis = emp.ejercicios.filter((e) => e.ref !== 'evaluacion').map((e) => ({ e, m: e.avance.integrantes.find((i) => i.id === S.user.id) || { correctas: 0, total: 0 } }));
  const faltan = mis.filter(({ m }) => !m.cuadro);
  app.innerHTML = `
    <div class="row" style="margin-bottom:14px"><h1 style="margin:0">Hola, ${esc(S.user.nombre.split(' ')[0])}</h1><span class="spacer"></span>
      <a class="btn" href="#/empresa/${emp.id}">${ico('empresa')} Ir a ${esc(emp.nombre)}</a></div>
    ${resumenCards([
      { titulo: 'Sesión de hoy', valor: `${ses} <small>de 15</small>`, barra: ses / 15 * 100, nota: esc(planS.tema) },
      { titulo: 'Mis cálculos correctos', valor: `${yo.ok} <small>de ${yo.tot}</small>`, barra: yo.pct, nota: `${yo.pct} % de lo que he trabajado` },
      { titulo: 'Ejercicios que cuadré', valor: `${yo.cuadrados} <small>de ${mis.length}</small>`, barra: mis.length ? yo.cuadrados / mis.length * 100 : 0, nota: 'Cuadrar = todos mis cálculos con ✔' },
      { titulo: 'Mi Grupo Colaborativo', valor: emp.miembros.length, nota: esc(emp.nombre) },
    ])}
    <div class="grid c2" style="margin-top:14px">
      <div class="card tb-hoy"><h3 style="margin-top:0">🎯 Tarea de hoy · Sesión ${ses}</h3>
        <p><b>${esc(planS.tema)}</b><br><span class="muted">Avance: ${esc(planS.avance)}</span></p>
        ${planS.ref === 'final' ? '<p>Hoy es la muestra final: revisen la pestaña <a href="#/evaluacion">Evaluación</a>.</p>'
          : hoyEx ? `<p>${miHoy && miHoy.cuadro ? '✔ Ya cuadraste todos tus cálculos de este ejercicio.' : `Llevas <b>${miHoy ? miHoy.correctas : 0} de ${miHoy && miHoy.total ? miHoy.total : '?'}</b> cálculos correctos en este ejercicio.`}</p>`
          : '<p class="muted">Tu empresa todavía no tiene el ejercicio de hoy: al abrirlo se crea solo.</p>'}
        <button class="primario" id="ir-hoy">Abrir la sesión de hoy →</button>
        ${!emp.ejercicios.some((e) => e.ref === 'fabrica') ? '<p class="muted" style="margin-top:10px">¿Ya llevaban avances en Excel? En <a href="#/empresa/' + emp.id + '">su empresa</a> presionen <b>📥 Cargar avances desde Excel</b>.</p>' : ''}</div>
      <div class="card"><h3 style="margin-top:0">📋 Lo que me falta</h3>
        ${evals.length ? `<p>🏁 <b>Evaluación:</b> ${evals.map((e) => `<a href="#/ejercicio/${e.id}">${esc(e.titulo)}</a>`).join(', ')}</p>` : ''}
        ${faltan.length ? `<div class="tb-rank">${faltan.map(({ e, m }) => `<div class="tb-fila"><div><a href="#/ejercicio/${e.id}"><b>${esc(e.titulo)}</b></a></div>${barraH(m.total ? m.correctas / m.total * 100 : 0, m.total ? `${m.correctas} de ${m.total} cálculos correctos` : 'Sin cálculos todavía')}</div>`).join('')}</div>`
          : mis.length ? '<p>✔ Cuadraste todos los ejercicios de tu empresa. ¡Muy bien!</p>' : '<p class="muted">Tu empresa aún no tiene ejercicios. Empiecen por la sesión 1 en el Plan de clases.</p>'}</div>
    </div>
    <div class="grid c2">
      <div class="card"><h3 style="margin-top:0">👥 Cómo va mi grupo</h3>
        <div class="tb-rank">${equipo.map((a) => `<div class="tb-fila"><div><b>${esc(a.nombre)}</b>${a.id === S.user.id ? ' <small class="chip verde">tú</small>' : ''}</div>${barraH(a.pct, `${a.ok} de ${a.tot} cálculos · ${a.cuadrados} cuadrado${a.cuadrados === 1 ? '' : 's'}`)}</div>`).join('')}</div>
        <p class="muted">Un ejercicio queda completo cuando todos los integrantes cuadran con su propia cuenta.</p></div>
      <div class="card"><h3 style="margin-top:0">Actividad reciente</h3>
        <ul class="historial">${t.actividad.map((h) => `<li><span class="cuando">${F.fecha(h.updated_at)}</span><span><b>${esc(h.user_nombre || '')}</b> ${esc(h.accion)}${h.ejercicio ? ` <a href="#/ejercicio/${h.exercise_id}">“${esc(h.ejercicio)}”</a>` : ''}</span></li>`).join('') || '<li class="muted">Sin actividad todavía.</li>'}</ul></div>
    </div>`;
  $('#ir-hoy').onclick = () => (planS.ref === 'final' ? (location.hash = '#/evaluacion') : irASesion(ses, emp.id));
}

function camposEmpresa(c) {
  return `
    <label class="campo"><span>Nombre de la empresa</span><input name="nombre" value="${esc(c.nombre)}" required></label>
    <label class="campo"><span>Grupo Colaborativo</span><input name="grupo" value="${esc(c.grupo)}" placeholder="Ej. Grupo Colaborativo 3"></label>
    <label class="campo"><span>Producto o servicio principal</span><input name="producto" value="${esc(c.producto)}"></label>
    <label class="campo"><span>Descripción</span><textarea name="descripcion">${esc(c.descripcion)}</textarea></label>`;
}
function tarjetaEmpresa(c) {
  return `<a class="card empresa-card" href="#/empresa/${c.id}">
    <div class="row" style="flex-wrap:nowrap">${logoEmpresa(c)}<h3 style="margin:0">${esc(c.nombre)}</h3><span class="spacer"></span>${c.grupo ? `<span class="chip verde">${esc(c.grupo)}</span>` : ''}</div>
    ${c.producto ? `<div class="muted">${esc(c.producto)}</div>` : ''}
    <div class="row" style="gap:6px">
      <span class="chip">${c.miembros.length} integrante${c.miembros.length === 1 ? '' : 's'}</span>
      <span class="chip">${c.ejercicios} ejercicio${c.ejercicios === 1 ? '' : 's'}</span>
      <span class="chip">${c.imagenes} ${c.imagenes === 1 ? 'imagen' : 'imágenes'}</span>
      ${c.galeria ? '<span class="chip verde">En galería</span>' : ''}
    </div>
    <small>Última actividad: ${F.fecha(c.ultima_actividad)}</small>
  </a>`;
}

async function pageGaleria(app) {
  const cs = (await api('GET', 'api/empresas')).filter((c) => c.galeria);
  app.innerHTML = `<h1>Galería de empresas</h1>
    <p class="muted">Empresas que publicaron su trabajo para mostrarlo al grupo. Cada empresa decide si se publica desde la pestaña “Datos de la empresa”.</p>
    ${cs.length ? `<div class="grid c3">${cs.map(tarjetaEmpresa).join('')}</div>` : '<div class="info">Todavía ninguna empresa está publicada en la galería.</div>'}`;
}

/* ------------------------------------------------------------------ empresa */
async function pageEmpresa(app, id, tab) {
  const c = await api('GET', 'api/empresas/' + id);
  const ed = c.puede_editar;
  if (tab === 'datos') tab = 'ficha';
  const tabs = [['ejercicios', 'Ejercicios de costeo'], ['ficha', 'Ficha de la empresa'], ['imagenes', 'Imágenes'], ...(ed ? [['historial', 'Historial']] : [])];
  app.innerHTML = `
    <div class="row" style="align-items:flex-start;margin-bottom:6px;flex-wrap:nowrap">
      ${logoEmpresa(c, 'grande')}
      <div style="min-width:0"><h1 style="margin-bottom:2px">${esc(c.nombre)}</h1>
        ${(c.ficha || {}).eslogan ? `<div class="eslogan">“${esc(c.ficha.eslogan)}”</div>` : ''}
        <div class="row" style="gap:6px">${c.grupo ? `<span class="chip verde">${esc(c.grupo)}</span>` : ''}${c.producto ? `<span class="chip">${esc(c.producto)}</span>` : ''}
        ${ed ? '' : '<span class="chip">Solo lectura</span>'}</div></div>
      <span class="spacer"></span>
      ${ed ? `<div style="text-align:right"><small class="muted">Código para unirse</small><br><span class="codigo">${esc(c.codigo)}</span>
        ${S.user.role === 'instructor' ? `<div style="margin-top:8px"><button class="mini ${c.liberado ? '' : 'primario'}" id="liberar">${c.liberado ? '🔒 Volver a ocultar resultados' : '👁 Mostrar resultados a esta empresa'}</button></div>
        <div class="row" style="margin-top:6px;gap:6px;justify-content:flex-end"><button class="mini primario" id="clave-emp" title="Cargue las respuestas correctas para revisar a cada aprendiz">🔑 Clave del taller</button><a class="btn mini" href="#/revision/${c.id}">📋 Revisar aprendices</a></div>
        <div class="row" style="margin-top:6px;gap:6px;justify-content:flex-end"><button class="mini" id="vaciar-emp" title="Borra ejercicios, cálculos, imágenes, ficha e historial. Conserva el nombre, el código y los integrantes.">🧹 Dejar en blanco</button><button class="mini peligro" id="eliminar-emp">🗑 Eliminar empresa</button></div>` : ''}</div>` : ''}
    </div>
    ${c.descripcion ? `<p class="muted">${esc(c.descripcion)}</p>` : ''}
    <p><small class="muted">Integrantes: ${c.miembros.map((m) => esc(m.nombre)).join(', ') || 'nadie todavía'}</small></p>
    ${(() => {
      const ses = c.sesion || S.sesion || 1;
      const refs = ['fabrica', 'mes1', 'mes2', 'estandar', 'abc'];
      const hechos = refs.filter((r) => exDeRef(c.lista_ejercicios, r)).length;
      const ult = c.lista_ejercicios.slice().sort((a, b) => (b.updated_at || '').localeCompare(a.updated_at || ''))[0];
      return resumenCards([
        { titulo: 'Sesión de hoy', valor: `${ses} <small>de 15</small>`, barra: ses / 15 * 100, nota: esc(PLAN_CURSO[ses - 1].avance) },
        { titulo: 'Avances de Mi Fábrica', valor: `${hechos} <small>de 5</small>`, barra: hechos / 5 * 100, nota: 'Mi Fábrica, procesos mes 1 y 2, estándar y ABC' },
        { titulo: 'Ejercicios', valor: c.lista_ejercicios.length, nota: ult ? 'Último cambio: ' + F.fecha(ult.updated_at) : 'Sin ejercicios todavía' },
        { titulo: 'Integrantes', valor: c.miembros.length, nota: `${c.lista_imagenes.length} imágenes adjuntas` },
      ]);
    })()}
    <div class="tabs">${tabs.map(([k, t]) => `<a href="#/empresa/${id}/${k}" class="${tab === k ? 'activo' : ''}">${t}</a>`).join('')}</div>
    <div id="tab"></div>`;
  const ve = $('#vaciar-emp');
  if (ve) ve.onclick = async () => {
    if (!confirmar(`¿Dejar en blanco “${c.nombre}”?\n\nSe borran todos sus ejercicios, los cálculos de los integrantes, las imágenes, la ficha, el logo y el historial. Se conservan el nombre, el código y los integrantes.\n\nNo se puede deshacer.`)) return;
    await api('POST', `api/empresas/${c.id}/vaciar`); toast('La empresa quedó en blanco'); router();
  };
  const ee = $('#eliminar-emp');
  if (ee) ee.onclick = async () => {
    if (!confirmar(`¿Eliminar del todo “${c.nombre}”?\n\nSe borra la empresa con sus ejercicios, imágenes e historial. Los integrantes conservan su cuenta y podrán crear o unirse a otra empresa.\n\nNo se puede deshacer.`)) return;
    await api('DELETE', 'api/empresas/' + c.id); toast('Empresa eliminada'); location.hash = '#/empresas';
  };
  const ck = $('#clave-emp');
  if (ck) ck.onclick = () => abrirClaves(c);
  const lb = $('#liberar');
  if (lb) lb.onclick = async () => { await api('PUT', `api/empresas/${c.id}/liberar`, { liberado: !c.liberado }); toast(c.liberado ? 'Resultados ocultos otra vez' : 'Resultados visibles para esta empresa'); router(); };
  const el = $('#tab');
  if (tab === 'imagenes') return tabImagenes(el, c);
  if (tab === 'historial' && ed) return tabHistorial(el, c);
  if (tab === 'ficha') return tabDatos(el, c);
  return tabEjercicios(el, c);
}

const RUTA = {
  estado: { ico: '🧾', txt: 'Clasificar las erogaciones en materiales directos, mano de obra directa, CIF y gastos, y armar el estado de costos y el estado de resultados.' },
  procesos: { ico: '🏭', txt: 'Producción continua por departamentos: informe de cantidades, unidades equivalentes, costo unitario e informe de costos (promedio ponderado).' },
  pedidos: { ico: '📋', txt: 'Producción por pedido: hoja de costos por orden de trabajo, tasa presupuestada de CIF y CIF sub o sobreaplicados.' },
  estandar: { ico: '📏', txt: 'Costos predeterminados: hoja de costos estándar y variaciones de materiales, mano de obra y CIF.' },
  abc: { ico: '🧩', txt: 'Recursos → actividades → objetos de costo con direccionadores, y comparación con el costeo tradicional.' },
};

function tabEjercicios(el, c) {
  const ed = c.puede_editar;
  const porTipo = Object.keys(S.tipos).filter((t) => t !== 'fabrica').map((t) => ({ t, list: c.lista_ejercicios.filter((e) => e.tipo === t) }));
  el.innerHTML = `
    ${ed ? `<div class="card importar-excel"><div class="row"><div style="flex:1;min-width:220px"><b>📥 ¿Ya llevaban avances en Excel?</b><br><small class="muted">Suban su archivo <b>Mi Fábrica</b> de clase y la plataforma llena sus ejercicios con lo que ya tienen.</small></div>
      <button class="primario" id="importar-excel">Cargar avances desde Excel</button></div></div>` : ''}
    ${planCursoHTML(c)}
    <div class="row" style="margin-bottom:12px"><h3 style="margin:0">Práctica por tema</h3>
      <span class="muted">Ejercicios de clase de cada tema, en el orden del curso. ¿Dudas con un término? Vean <a href="#/guia">Aprende</a>.</span>
      <span class="spacer"></span>${ed ? '<button class="primario" id="nuevo">+ Nuevo ejercicio</button>' : ''}</div>
    <div class="ruta">${porTipo.map(({ t, list }, i) => `
      <div class="card paso-ruta">
        <div class="row"><span class="num-ruta">${i + 1}</span><h3 style="margin:0">${(RUTA[t] || {}).ico || ''} ${esc(S.tipos[t])}</h3><span class="spacer"></span><span class="chip">${list.length}</span></div>
        <p class="muted" style="margin:6px 0 8px">${(RUTA[t] || {}).txt || ''}</p>
        ${list.length ? `<table><tbody>${list.map((e) => `
          <tr><td><a href="#/ejercicio/${e.id}"><b>${esc(e.titulo)}</b></a><br><small class="muted">Actualizado ${F.fecha(e.updated_at)}${e.actualizado_por ? ' por ' + esc(e.actualizado_por) : ''}</small>${htmlAvance(e.avance)}</td>
          <td class="n">${ed ? `<button class="mini peligro" data-borrar="${e.id}" data-titulo="${esc(e.titulo)}">Borrar</button>` : ''}</td></tr>`).join('')}</tbody></table>`
        : '<p class="muted">Sin ejercicios todavía.</p>'}
        ${ed ? `<div style="margin-top:8px"><button class="mini" data-nuevo="${t}">+ Nuevo ejercicio de este tema</button></div>` : ''}
      </div>`).join('')}
    </div>`;
  bindPlanCurso(el, c);
  if (!ed) return;
  $('#importar-excel').onclick = () => abrirImportarExcel(c);
  const abrirNuevo = (tipoSel) => {
    const b = modal(`<h2>Nuevo ejercicio</h2><div id="err"></div>
      <form id="f">
        <label class="campo"><span>Sistema de costeo</span><select name="tipo">${Object.entries(S.tipos).map(([k, v]) => `<option value="${k}" ${k === tipoSel ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></label>
        <label class="campo"><span>Título</span><input name="titulo" placeholder="Ej. Estado de costos de marzo"></label>
        <label class="campo"><span>¿Cómo empezar?</span><select name="plantilla">
          <option value="blanco">En blanco (los datos de nuestra empresa)</option>
          <option value="ejemplo">Con el ejemplo de clase (para practicar)</option></select></label>
        <div class="row"><button class="primario">Crear</button><button type="button" onclick="cerrarModal()">Cancelar</button></div>
      </form>`);
    $('#f', b).onsubmit = async (e) => {
      e.preventDefault();
      const d = formData(e.target);
      const data = Costos.plantillas[d.tipo][d.plantilla]();
      try {
        const r = await api('POST', `api/empresas/${c.id}/ejercicios`, { tipo: d.tipo, titulo: d.titulo || S.tipos[d.tipo], data });
        cerrarModal(); location.hash = '#/ejercicio/' + r.id;
      } catch (er) { $('#err', b).innerHTML = `<div class="error">${esc(er.message)}</div>`; }
    };
  };
  $('#nuevo').onclick = () => abrirNuevo();
  $$('[data-nuevo]', el).forEach((b) => { b.onclick = () => abrirNuevo(b.dataset.nuevo); });
  $$('[data-borrar]', el).forEach((b) => {
    b.onclick = async () => {
      if (!confirmar(`¿Borrar el ejercicio “${b.dataset.titulo}”? Quedará registrado en el historial.`)) return;
      await api('DELETE', 'api/ejercicios/' + b.dataset.borrar); toast('Ejercicio borrado'); router();
    };
  });
}

/* Reduce la imagen en el navegador antes de subirla (máx. 1600 px) */
async function prepararImagen(file) {
  if (!/^image\/(png|jpe?g|webp)$/.test(file.type)) return file;
  try {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    if (k === 1 && file.size < 900000) return file;
    const cv = document.createElement('canvas');
    cv.width = Math.round(bmp.width * k); cv.height = Math.round(bmp.height * k);
    const ctx = cv.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height);
    ctx.drawImage(bmp, 0, 0, cv.width, cv.height);
    const blob = await new Promise((res) => cv.toBlob(res, 'image/jpeg', 0.85));
    return new File([blob], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' });
  } catch (e) { return file; }
}
async function subirImagen(companyId, file, titulo, ejercicioId) {
  const f = await prepararImagen(file);
  const fd = new FormData();
  fd.append('archivo', f);
  fd.append('titulo', titulo || file.name);
  if (ejercicioId) fd.append('ejercicio', ejercicioId);
  return api('POST', `api/empresas/${companyId}/imagenes`, fd, true);
}
function verImagen(id, titulo) {
  modal(`<div class="row" style="margin-bottom:10px"><b>${esc(titulo)}</b><span class="spacer"></span><button class="mini" onclick="cerrarModal()">Cerrar</button></div>
    <img src="api/imagenes/${id}" alt="${esc(titulo)}">`, { ancho: true });
}
function htmlGaleria(imgs, editable) {
  if (!imgs.length) return '<p class="muted">No hay imágenes.</p>';
  return `<div class="galeria">${imgs.map((i) => `
    <figure><img src="api/imagenes/${i.id}" alt="${esc(i.titulo)}" loading="lazy" data-ver="${i.id}" data-titulo="${esc(i.titulo)}">
      <figcaption><span>${esc(i.titulo)}</span>${i.subida_por ? `<small>${esc(i.subida_por)} · ${F.fecha(i.created_at)}</small>` : ''}
      ${editable ? `<button class="mini peligro no-imprimir" data-borrar-img="${i.id}">Borrar</button>` : ''}</figcaption></figure>`).join('')}</div>`;
}
function bindGaleria(el, onBorrar) {
  $$('[data-ver]', el).forEach((im) => { im.onclick = () => verImagen(im.dataset.ver, im.dataset.titulo); });
  $$('[data-borrar-img]', el).forEach((b) => {
    b.onclick = async () => {
      if (!confirmar('¿Borrar esta imagen?')) return;
      await api('DELETE', 'api/imagenes/' + b.dataset.borrarImg); toast('Imagen borrada'); onBorrar();
    };
  });
}
function tabImagenes(el, c) {
  const ed = c.puede_editar;
  const ejs = c.lista_ejercicios;
  el.innerHTML = `
    ${ed ? `<div class="card"><h3>Adjuntar imagen</h3>
      <p class="muted">Fotos del proceso, del producto, de la planta, de los cálculos hechos a mano… Se reducen automáticamente para no ocupar mucho espacio.</p>
      <div id="err"></div>
      <form id="f" class="grid c3" style="align-items:end">
        <label class="campo"><span>Imagen(es)</span><input type="file" name="archivo" accept="image/*" multiple required></label>
        <label class="campo"><span>Título o descripción</span><input name="titulo" placeholder="Ej. Línea de empaque"></label>
        <label class="campo"><span>Relacionar con un ejercicio (opcional)</span><select name="ejercicio"><option value="">— Ninguno —</option>
          ${ejs.map((e) => `<option value="${e.id}">${esc(e.titulo)}</option>`).join('')}</select></label>
        <div><button class="primario" id="subir">Subir</button></div>
      </form></div>` : ''}
    <div class="card"><h3>Imágenes de la empresa</h3>${htmlGaleria(c.lista_imagenes, ed)}</div>`;
  bindGaleria(el, () => router());
  if (!ed) return;
  $('#f').onsubmit = async (e) => {
    e.preventDefault();
    const files = Array.from(e.target.archivo.files);
    const titulo = e.target.titulo.value;
    const ej = e.target.ejercicio.value;
    $('#subir').disabled = true;
    try {
      for (const f of files) await subirImagen(c.id, f, titulo ? (files.length > 1 ? `${titulo} (${f.name})` : titulo) : f.name, ej);
      toast(files.length > 1 ? 'Imágenes subidas' : 'Imagen subida'); router();
    } catch (er) { $('#err').innerHTML = `<div class="error">${esc(er.message)}</div>`; $('#subir').disabled = false; }
  };
}

async function tabHistorial(el, c, ejercicioId) {
  const hs = await api('GET', `api/empresas/${c.id}/historial` + (ejercicioId ? `?ejercicio=${ejercicioId}` : ''));
  el.innerHTML = `<div class="card">
    <p class="muted">Cada acción de cada integrante queda registrada. Las ediciones seguidas de una misma persona se agrupan en una sola línea (10 minutos). Puedes volver a una versión anterior de un ejercicio con “Restaurar”.</p>
    ${hs.length ? `<ul class="historial">${hs.map((h) => `
      <li><span class="cuando">${F.fecha(h.updated_at)}</span>
        <span><b>${esc(h.user_nombre || 'Sistema')}</b> ${esc(h.accion)}${h.ejercicio && !ejercicioId ? ` <a href="#/ejercicio/${h.exercise_id}">“${esc(h.ejercicio)}”</a>` : ''}
        ${h.detalle ? `<br><small class="muted">${esc(h.detalle)}</small>` : ''}</span>
        <span class="spacer"></span>
        ${h.tiene_version && h.exercise_id ? `<button class="mini" data-restaurar="${h.id}">Restaurar esta versión</button>` : ''}
      </li>`).join('')}</ul>` : '<p class="muted">Sin actividad todavía.</p>'}
  </div>`;
  $$('[data-restaurar]', el).forEach((b) => {
    b.onclick = async () => {
      if (!confirmar('¿Volver el ejercicio a esta versión? La versión actual queda guardada en el historial por si la necesitas.')) return;
      await api('POST', `api/historial/${b.dataset.restaurar}/restaurar`);
      toast('Versión restaurada');
      const h = hs.find((x) => String(x.id) === b.dataset.restaurar);
      location.hash = '#/ejercicio/' + h.exercise_id;
      if (ejercicioId) { cerrarModal(); router(); }
    };
  });
}

const FICHA = [
  ['Identificación', [['razon_social', 'Razón social'], ['nit', 'NIT'], ['sector', 'Sector o actividad económica'], ['fundacion', 'Año de fundación'], ['eslogan', 'Eslogan']]],
  ['Contacto', [['ciudad', 'Ciudad'], ['direccion', 'Dirección de la planta'], ['telefono', 'Teléfono'], ['correo', 'Correo'], ['redes', 'Página web o redes sociales']]],
  ['La empresa', [['mision', 'Misión', 1], ['vision', 'Visión', 1], ['valores', 'Valores', 1], ['proceso', 'Proceso productivo (Depto 1 → Depto 2)', 1], ['servicio', 'Servicio que presta (para el ABC)'], ['clientes', 'Clientes y mercado', 1], ['roles', 'Roles de los integrantes (gerente, contador, jefe de producción…)', 1]]],
];
function logoEmpresa(c, tam) {
  const ini = String(c.nombre || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((x) => x[0]).join('').toUpperCase();
  return c.logo_v ? `<img class="logo-emp ${tam || ''}" src="api/empresas/${c.id}/logo?v=${esc(c.logo_v)}" alt="Logo de ${esc(c.nombre)}">`
    : `<span class="logo-emp vacio ${tam || ''}">${esc(ini)}</span>`;
}
/* Reduce la imagen en el navegador (máx. 512 px) para que el logo pese poco en el servidor */
function reducirLogo(file) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, 512 / Math.max(img.width, img.height));
      const cv = document.createElement('canvas');
      cv.width = Math.max(1, Math.round(img.width * k)); cv.height = Math.max(1, Math.round(img.height * k));
      cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
      URL.revokeObjectURL(img.src);
      cv.toBlob((png) => {
        if (png && png.size <= 400 * 1024) return resolve(png);
        cv.toBlob((w) => (w ? resolve(w) : reject(new Error('No se pudo procesar la imagen.'))), 'image/webp', 0.85);
      }, 'image/png');
    };
    img.onerror = () => reject(new Error('Ese archivo no es una imagen que se pueda abrir.'));
    img.src = URL.createObjectURL(file);
  });
}

function tabDatos(el, c) {
  const ed = c.puede_editar, f = c.ficha || {};
  const vista = FICHA.map(([grupo, campos]) => {
    const llenos = campos.filter(([k]) => f[k]);
    if (!llenos.length) return '';
    return `<div class="ficha-grupo"><h4>${grupo}</h4><dl>${llenos.map(([k, t]) => `<dt>${t}</dt><dd>${esc(f[k]).replace(/\n/g, '<br>')}</dd>`).join('')}</dl></div>`;
  }).join('');
  el.innerHTML = `
    <div class="card ficha-portada">
      <div class="row" style="flex-wrap:nowrap;align-items:center">${logoEmpresa(c, 'xl')}
        <div><h2 style="margin:0">${esc(c.nombre)}</h2>${f.eslogan ? `<div class="eslogan">“${esc(f.eslogan)}”</div>` : ''}
        <div class="row" style="gap:6px;margin-top:6px">${c.grupo ? `<span class="chip verde">${esc(c.grupo)}</span>` : ''}${c.producto ? `<span class="chip">${esc(c.producto)}</span>` : ''}${f.sector ? `<span class="chip">${esc(f.sector)}</span>` : ''}</div></div></div>
      ${c.descripcion ? `<p style="margin-top:12px">${esc(c.descripcion)}</p>` : ''}
      ${vista ? `<div class="ficha-vista">${vista}</div>` : `<p class="muted" style="margin-top:12px">Todavía no han llenado la ficha.${ed ? ' Háganlo abajo.' : ''}</p>`}
      <div class="ficha-grupo"><h4>Integrantes</h4><p>${c.miembros.map((m) => esc(m.nombre)).join(', ') || '<span class="muted">Nadie todavía</span>'}</p></div>
    </div>
    ${ed ? `<div class="grid c2">
      <div class="card"><h3>Logo</h3>
        <div class="row" style="flex-wrap:nowrap">${logoEmpresa(c, 'xl')}<div>
          <p class="muted">PNG, JPG o WEBP. Se reduce solo a 512 px para que no ocupe espacio en el servidor.</p>
          <div id="err-logo"></div>
          <label class="btn">Elegir imagen<input type="file" id="logo-file" accept="image/png,image/jpeg,image/webp" hidden></label>
          ${c.logo_v ? '<button class="peligro" id="quitar-logo">Quitar logo</button>' : ''}</div></div></div>
      <div class="card"><h3>Integrantes y código</h3>
        <ul>${c.miembros.map((m) => `<li>${esc(m.nombre)} <small class="muted">(${esc(m.username)})</small></li>`).join('') || '<li class="muted">Nadie todavía</li>'}</ul>
        <p class="muted">Para agregar compañeros, compártanles el código <span class="codigo">${esc(c.codigo)}</span>: lo escriben al registrarse o en su página de inicio.</p>
        ${S.user.role === 'instructor' ? '<button class="peligro" id="borrar-emp">Borrar empresa</button>' : ''}</div></div>
    <div class="card"><h3>Editar la ficha</h3><div id="err"></div>
      <form id="f">
        <div class="ficha-form"><div class="ficha-grupo"><h4>Datos básicos</h4>${camposEmpresa(c)}
          <label class="row" style="margin:6px 0 4px"><input type="checkbox" name="galeria" ${c.galeria ? 'checked' : ''} style="width:auto"> Publicar en la galería (otros grupos pueden ver los ejercicios en modo lectura)</label></div>
        ${FICHA.map(([grupo, campos]) => `<div class="ficha-grupo"><h4>${grupo}</h4>${campos.map(([k, t, area]) => `<label class="campo"><span>${t}</span>${area
          ? `<textarea name="f_${k}">${esc(f[k] || '')}</textarea>` : `<input name="f_${k}" value="${esc(f[k] || '')}">`}</label>`).join('')}</div>`).join('')}</div>
        <button class="primario">Guardar ficha</button></form></div>` : ''}`;
  if (!ed) return;
  $('#f').onsubmit = async (e) => {
    e.preventDefault();
    const d = formData(e.target), ficha = {};
    Object.keys(d).filter((k) => k.startsWith('f_')).forEach((k) => { ficha[k.slice(2)] = d[k]; delete d[k]; });
    d.ficha = ficha;
    d.galeria = e.target.galeria.checked;
    try { await api('PUT', 'api/empresas/' + c.id, d); toast('Ficha guardada'); router(); }
    catch (er) { $('#err').innerHTML = `<div class="error">${esc(er.message)}</div>`; }
  };
  $('#logo-file').onchange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const blob = await reducirLogo(file);
      const fd = new FormData();
      fd.append('archivo', blob, 'logo.' + (blob.type === 'image/webp' ? 'webp' : 'png'));
      await api('POST', `api/empresas/${c.id}/logo`, fd, true);
      toast('Logo actualizado'); router();
    } catch (er) { $('#err-logo').innerHTML = `<div class="error">${esc(er.message)}</div>`; }
  };
  const ql = $('#quitar-logo');
  if (ql) ql.onclick = async () => { if (!confirmar('¿Quitar el logo de la empresa?')) return; await api('DELETE', `api/empresas/${c.id}/logo`); toast('Logo quitado'); router(); };
  const be = $('#borrar-emp');
  if (be) be.onclick = async () => {
    if (!confirmar(`¿Borrar la empresa “${c.nombre}” con todos sus ejercicios, imágenes e historial? No se puede deshacer.`)) return;
    await api('DELETE', 'api/empresas/' + c.id); toast('Empresa borrada'); location.hash = '#/empresas';
  };
}

/* ------------------------------------------------------------------ panel del instructor */
async function pageAdmin(app, tab) {
  if (S.user.role !== 'instructor') { location.hash = '#/'; return; }
  const tabs = [['tutorial', '📗 Tutorial del instructor'], ['curso', 'Curso y sesiones'], ['usuarios', 'Usuarios'], ['actividad', 'Actividad reciente'], ['ajustes', 'Ajustes y respaldo']];
  app.innerHTML = `<h1>Panel del instructor</h1>
    <div class="tabs">${tabs.map(([k, t]) => `<a href="#/admin/${k}" class="${tab === k ? 'activo' : ''}">${t}</a>`).join('')}</div><div id="tab"></div>`;
  const el = $('#tab');
  if (tab === 'curso') return tabCurso(el);
  if (tab === 'tutorial') return tabTutorial(el);
  if (tab === 'actividad') {
    const hs = await api('GET', 'api/admin/actividad');
    el.innerHTML = `<div class="card"><ul class="historial">${hs.map((h) => `
      <li><span class="cuando">${F.fecha(h.updated_at)}</span>
      <span><a href="#/empresa/${h.company_id}">${esc(h.empresa || '')}</a> · <b>${esc(h.user_nombre)}</b> ${esc(h.accion)}
      ${h.ejercicio ? `<a href="#/ejercicio/${h.exercise_id}">“${esc(h.ejercicio)}”</a>` : ''}${h.detalle ? `<br><small class="muted">${esc(h.detalle)}</small>` : ''}</span></li>`).join('') || '<li class="muted">Sin actividad.</li>'}</ul></div>`;
    return;
  }
  if (tab === 'ajustes') {
    const a = await api('GET', 'api/admin/ajustes');
    el.innerHTML = `<div class="grid c2">
      <div class="card"><h3>Ajustes</h3><form id="f">
        <label class="campo"><span>Registro de aprendices</span><select name="modo">
          <option value="abierto" ${a.modo === 'abierto' ? 'selected' : ''}>Abierto: cualquiera con el enlace puede crear su cuenta</option>
          <option value="cerrado" ${a.modo === 'cerrado' ? 'selected' : ''}>Cerrado: solo el instructor crea cuentas</option></select></label>
        <label class="campo"><span>Resultados del sistema</span><select name="resultados">
          <option value="siempre" ${a.resultados === 'siempre' ? 'selected' : ''}>Mostrar siempre (modo práctica)</option>
          <option value="despues" ${a.resultados === 'despues' ? 'selected' : ''}>Mostrar solo después de que el aprendiz escriba su cálculo (modo evaluación)</option>
          <option value="ocultos" ${a.resultados === 'ocultos' ? 'selected' : ''}>Ocultos: el aprendiz solo ve si cuadra (✔/✘) hasta que yo los muestre a cada empresa</option></select></label>
        <button class="primario">Guardar ajustes</button></form></div>
      <div class="card"><h3>Respaldo</h3>
        <p class="muted">Descarga una copia de la base de datos (empresas, usuarios, ejercicios e historial). Guárdala al final de cada sesión. Las imágenes están en la carpeta <code>data/imagenes</code> del servidor.</p>
        <a class="btn" href="api/admin/respaldo">Descargar respaldo</a></div></div>`;
    $('#f').onsubmit = async (e) => { e.preventDefault(); await api('PUT', 'api/admin/ajustes', formData(e.target)); toast('Ajustes guardados'); };
    return;
  }
  const [us, cs] = await Promise.all([api('GET', 'api/admin/usuarios'), api('GET', 'api/empresas')]); // Etapa 2: ya no se ven las contraseñas
  const opts = (sel) => `<option value="">— Sin empresa —</option>` + cs.map((c) => `<option value="${c.id}" ${sel === c.id ? 'selected' : ''}>${esc(c.nombre)}</option>`).join('');
  el.innerHTML = `
    <div class="card"><h3>Crear cuenta</h3><div id="err"></div>
      <form id="f" class="grid c3" style="align-items:end">
        <label class="campo"><span>Nombre completo</span><input name="nombre" required></label>
        <label class="campo"><span>Usuario</span><input name="username" required></label>
        <label class="campo"><span>Contraseña</span><input name="password" required></label>
        <label class="campo"><span>Empresa</span><select name="company_id">${opts(null)}</select></label>
        <label class="campo"><span>Rol</span><select name="role"><option value="aprendiz">Aprendiz</option><option value="instructor">Instructor</option></select></label>
        <div><button class="primario">Crear</button></div>
      </form></div>
    <div class="card tabla-scroll"><h3>Usuarios (${us.length})</h3>
      <table><thead><tr><th>Nombre</th><th>Usuario</th><th>Rol</th><th>Empresa</th><th></th></tr></thead><tbody>
      ${us.map((u) => `<tr><td>${esc(u.nombre)}</td><td>${esc(u.username)}</td><td>${u.role === 'instructor' ? 'Instructor' : 'Aprendiz'}</td>
        <td><select data-emp="${u.id}" style="min-width:180px">${opts(u.company_id)}</select></td>
        <td class="n">${u.role !== 'instructor' && u.company_id ? `<button class="mini primario" data-como="${u.id}">✏️ Entrar como este aprendiz</button> ` : ''}<button class="mini" data-clave="${u.id}" data-nombre="${esc(u.nombre)}">Restablecer contraseña</button>
        ${u.id !== S.user.id ? `<button class="mini peligro" data-borrar="${u.id}" data-nombre="${esc(u.nombre)}">Borrar</button>` : ''}</td></tr>`).join('')}
      </tbody></table></div>`;
  $('#f').onsubmit = async (e) => {
    e.preventDefault();
    const d = formData(e.target); d.company_id = d.company_id ? +d.company_id : null;
    try { await api('POST', 'api/admin/usuarios', d); toast('Cuenta creada'); router(); }
    catch (er) { $('#err').innerHTML = `<div class="error">${esc(er.message)}</div>`; }
  };
  activarOjos();
  $$('[data-emp]').forEach((s) => { s.onchange = async () => { await api('PUT', 'api/admin/usuarios/' + s.dataset.emp, { company_id: s.value ? +s.value : null }); toast('Empresa actualizada'); }; });
  $$('[data-clave]').forEach((b) => {
    b.onclick = () => restablecerClave('api/admin/usuarios/' + b.dataset.clave, b.dataset.nombre, () => router());
  });
  $$('[data-borrar]').forEach((b) => {
    b.onclick = async () => {
      if (!confirmar(`¿Borrar la cuenta de ${b.dataset.nombre}? Su historial se conserva.`)) return;
      await api('DELETE', 'api/admin/usuarios/' + b.dataset.borrar); toast('Cuenta borrada'); router();
    };
  });
}

/* ================================================================== EDITOR DE EJERCICIOS */
let EX = null;

/* ------------------------------------------------------------------ Aprende: guía del curso */
function pageGuia(app) {
  const M = F.money;
  const ej = Costos.plantillas.estado.ejemplo();
  const R = Costos.calc.estado(ej);
  const libro = (rows) => H.tabla(['Concepto', 'Detalle', 'Total'], rows.map(([t, d, v, cls]) => ({ cls: cls || '', c: [t, d === '' ? '' : M(d), v === '' ? '' : M(v)] })), { cls: 'libro' });
  const sec = [
    ['ruta', 'Ruta del curso'], ['elementos', 'Elementos del costo'], ['sistemas', 'Órdenes vs. procesos'],
    ['estado', 'Estado de costos'], ['procesos', 'Costos por procesos'], ['pedidos', 'Órdenes de trabajo'],
    ['estandar', 'Costo estándar'], ['abc', 'Costeo ABC'], ['glosario', 'Glosario'],
  ];
  app.innerHTML = `<div class="guia">
  <div class="card">
    <h2>Aprende: contabilidad de costos paso a paso</h2>
    <p>Este resumen sigue el orden y los términos de los materiales de clase (libro de Sinisterra, guías y archivos de Excel del curso).
      Cada tema tiene un ejercicio en la plataforma; dentro de cada paso pueden abrir <b>📘 Ver este paso resuelto con el ejemplo de clase</b>.</p>
    <div class="indice">${sec.map(([id, t]) => `<a class="btn mini" href="javascript:void(0)" data-ir-sec="${id}">${t}</a>`).join('')}</div>
  </div>

  <div class="card" id="g-ruta"><h3>1. Ruta del curso</h3>
    <div class="flujo">
      <span class="caja">① Elementos y estado de costos</span><span class="flecha">→</span>
      <span class="caja">② Costos por procesos</span><span class="flecha">→</span>
      <span class="caja">③ Órdenes de trabajo</span><span class="flecha">→</span>
      <span class="caja">④ Costo estándar</span><span class="flecha">→</span>
      <span class="caja">⑤ Costeo ABC</span>
    </div>
    <p>Primero se aprende a <b>clasificar</b> lo que gasta la empresa y a armar el <b>estado de costos</b>. Luego se ve cómo se acumulan
      los costos según la forma de producir (por <b>procesos</b> o por <b>órdenes</b>), cómo se fijan costos por anticipado (<b>estándar</b>)
      y cómo repartir mejor los indirectos (<b>ABC</b>).</p>
  </div>

  <div class="card" id="g-elementos"><h3>2. Los tres elementos del costo</h3>
    <p>Toda erogación de una empresa manufacturera es <b>costo</b> (se vuelve parte del producto) o <b>gasto</b> (sirve para administrar o vender).
      El costo de producción tiene tres elementos. Ejemplo: la fábrica de arequipe <i>Doña Clara</i>.</p>
    <div class="elementos">
      <div class="elem mp"><h4>Materiales directos (MD)</h4>Se identifican y miden en cada unidad producida.<br><small class="muted">Leche, azúcar, el frasco de vidrio.</small></div>
      <div class="elem mod"><h4>Mano de obra directa (MOD)</h4>Salario y prestaciones de quienes transforman el producto.<br><small class="muted">Operarios de cocción y envasado.</small></div>
      <div class="elem cif"><h4>Costos indirectos (CIF)</h4>Necesarios para producir, pero no se pueden medir por unidad.<br><small class="muted">Gas, arriendo y depreciación de la planta, supervisor, materiales indirectos (bicarbonato, etiquetas), seguros de fábrica.</small></div>
      <div class="elem gas"><h4>Gastos (no son costo)</h4>De administración y de ventas: van al estado de resultados.<br><small class="muted">Contador, gerente, publicidad, vendedores, fletes de entrega.</small></div>
    </div>
    <p style="margin-top:10px"><b>Costo primo</b> = MD + MOD. <b>Costo de conversión</b> = MOD + CIF. <b>Costo de producción</b> = MD + MOD + CIF.</p>
  </div>

  <div class="card" id="g-sistemas"><h3>3. ¿Órdenes de trabajo o procesos?</h3>
    ${H.tabla(['', 'Órdenes de trabajo (pedidos)', 'Procesos'], [
      ['Cómo se produce', 'Por lotes o pedidos distintos, según lo que pide el cliente', 'En forma continua, productos iguales'],
      ['Dónde se acumula el costo', 'En la <b>hoja de costos</b> de cada orden', 'En el <b>informe de costos</b> de cada departamento'],
      ['Período', 'Cuando termina la orden', 'Cada período (mes)'],
      ['Costo unitario', 'Costo de la orden ÷ unidades de la orden', 'Costos del departamento ÷ unidades equivalentes'],
      ['Ejemplos', 'Muebles a la medida, imprenta, taller de confección', 'Arequipe, gaseosas, cemento, panadería industrial'],
    ], { cls: 'txt' })}
  </div>

  <div class="card" id="g-estado"><h3>4. Formato del estado de costos (libro de clase)</h3>
    <p>Ejemplo <b>Manufacturas Tecsa Ltda.</b> El estado se arma de arriba hacia abajo: materiales usados → costo de producción → costo de terminados → costo de ventas.</p>
    <div class="grid c2"><div>
      <h4 class="titulo-estado">Costo de materiales directos usados</h4>
      ${libro([
        ['Materiales directos – inicial', ej.materiales.inicial, ''],
        ['Más: compras netas (694.700 − 17.200)', R['m.compras_netas'], ''],
        ['Materiales disponibles para usar', R['m.disponibles'], '', 'sub'],
        ['Menos: materiales directos – final', ej.materiales.final, ''],
        ['Costo de materiales directos usados', '', R['m.usados'], 'total'],
      ])}
    </div><div>
      ${H.estadoLibro(R, { titulo: 'Estado del costo de ventas' })}
    </div></div>
    <p>Fórmulas clave:</p>
    <ul>
      <li><b>Costos de producción del período</b> = materiales usados + MOD + CIF.</li>
      <li><b>Costo de productos terminados</b> = costos de producción + productos en proceso inicial − productos en proceso final.</li>
      <li><b>Costo de ventas</b> = costo de terminados + productos terminados inicial − productos terminados final.</li>
      <li><b>Utilidad operacional</b> = ventas netas − costo de ventas − gastos de administración − gastos de ventas (Tecsa: ${M(R['e.utilidad_op'])}).</li>
    </ul>
  </div>

  <div class="card" id="g-procesos"><h3>5. Costos por procesos (promedio ponderado)</h3>
    <ol>
      <li><b>Informe de cantidades:</b> unidades por distribuir (iniciadas o recibidas del departamento anterior) = terminadas y transferidas + en proceso final + perdidas. En el segundo departamento las unidades <b>no se duplican</b>: solo pasan, quedan en proceso o se dañan.</li>
      <li><b>Producción equivalente (unidades equivalentes):</b> terminadas + (en proceso final × % de avance) para cada elemento. Las unidades perdidas normales no se incluyen; su costo lo absorben las buenas.</li>
      <li><b>Costo unitario:</b> costo de cada elemento ÷ sus unidades equivalentes. En el segundo departamento se suma el costo recibido del anterior.</li>
      <li><b>Informe de costos:</b> costo de lo transferido + costo del inventario final en proceso = total de costos por distribuir (debe cuadrar).</li>
    </ol>
  </div>

  <div class="card" id="g-pedidos"><h3>6. Órdenes de trabajo (pedidos)</h3>
    <ol>
      <li><b>Tasa presupuestada de CIF</b> = CIF presupuestados ÷ base presupuestada (horas de MOD, horas máquina, costo de MOD…).</li>
      <li><b>Hoja de costos por orden:</b> materiales (requisiciones) + MOD (tiempo de los operarios) + CIF aplicados (base real de la orden × tasa).</li>
      <li><b>CIF reales vs. aplicados:</b> si los reales son mayores hay CIF <b>subaplicados</b> (se suman al costo de ventas); si son menores, <b>sobreaplicados</b> (se restan).</li>
    </ol>
  </div>

  <div class="card" id="g-estandar"><h3>7. Costo estándar</h3>
    <p>Es el costo que <i>debería</i> tener una unidad, fijado antes de producir. La <b>hoja de costos estándar</b> dice cantidad estándar × precio estándar por elemento. Al final se comparan los costos reales con los estándar:</p>
    <ul>
      <li><b>Materiales:</b> variación de precio = (precio real − estándar) × cantidad real; variación de cantidad = (cantidad real − estándar permitida) × precio estándar.</li>
      <li><b>Mano de obra:</b> variación de tarifa (precio) y de eficiencia (horas).</li>
      <li><b>CIF:</b> análisis de tres variaciones (presupuesto, capacidad y eficiencia) o de dos (presupuesto y volumen).</li>
    </ul>
    <p>En la plataforma: <span class="desf">D = desfavorable</span> (costó más de lo previsto) y <span class="fav">F = favorable</span>.</p>
  </div>

  <div class="card" id="g-abc"><h3>8. Costeo basado en actividades (ABC)</h3>
    <div class="flujo"><span class="caja">Recursos</span><span class="flecha">→ direccionador de recursos →</span><span class="caja">Actividades</span><span class="flecha">→ direccionador de actividades →</span><span class="caja">Objetos de costo</span></div>
    <ul>
      <li><b>Recursos:</b> lo que se consume (salarios, arriendo, servicios, depreciación).</li>
      <li><b>Actividades:</b> lo que se hace (comprar, alistar máquinas, atender clientes, controlar calidad).</li>
      <li><b>Objetos de costo:</b> productos, servicios o clientes que se costean.</li>
      <li><b>Direccionadores (inductores o generadores de costo):</b> la medida que reparte el costo, por ejemplo % de tiempo, número de órdenes, horas de asesoría.</li>
    </ul>
    <p>Tasa de la actividad = costo de la actividad ÷ total del direccionador. Al final se compara con el costeo tradicional (una sola tasa).</p>
  </div>

  <div class="card" id="g-glosario"><h3>9. Glosario</h3>
    <dl>
      <dt>Erogación</dt><dd>Todo desembolso de la empresa; se clasifica en costo o gasto.</dd>
      <dt>Inventario de productos en proceso</dt><dd>Unidades empezadas pero no terminadas al cierre del período.</dd>
      <dt>Inventario de productos terminados</dt><dd>Unidades terminadas que aún no se han vendido.</dd>
      <dt>Unidades equivalentes</dt><dd>Unidades en proceso expresadas como si estuvieran terminadas (por su % de avance).</dd>
      <dt>Unidades perdidas (dañadas) normales / anormales</dt><dd>Las normales son propias del proceso y las asumen las unidades buenas; las anormales se llevan como pérdida del período.</dd>
      <dt>Hoja de costos</dt><dd>Documento donde se acumulan los materiales, la MOD y los CIF de una orden de trabajo.</dd>
      <dt>Requisición de materiales</dt><dd>Documento con el que producción pide materiales al almacén para una orden.</dd>
      <dt>Tasa presupuestada</dt><dd>CIF presupuestados ÷ nivel de actividad presupuestado; sirve para aplicar los CIF a las órdenes.</dd>
      <dt>CIF aplicados, subaplicados y sobreaplicados</dt><dd>Aplicados = base real × tasa. La diferencia con los CIF reales ajusta el costo de ventas.</dd>
      <dt>Costo estándar</dt><dd>Costo predeterminado por unidad, con cantidades y precios previstos.</dd>
      <dt>Variación</dt><dd>Diferencia entre lo real y lo estándar: desfavorable si lo real es mayor, favorable si es menor.</dd>
      <dt>Direccionador</dt><dd>Medida que relaciona el consumo de recursos con actividades, o de actividades con productos.</dd>
    </dl>
  </div>
  </div>`;
  $$('[data-ir-sec]', app).forEach((a) => { a.onclick = () => { const t = document.getElementById('g-' + a.dataset.irSec); if (t) t.scrollIntoView({ behavior: 'smooth' }); }; });
}

/* ------------------------------------------------------------------ Plan del curso: Mi Fábrica sesión a sesión */
const PLAN_CURSO = [
  { n: 1, dia: 'Semana 1 · martes', tema: 'Elementos del costo: MP, MOD, CIF y costo vs. gasto', avance: 'Ficha de la empresa y tarjeta de datos', ref: 'fabrica', paso: 'ficha' },
  { n: 2, dia: 'Semana 1 · jueves', tema: 'Costos por procesos: departamentos y diferencia con órdenes', avance: 'Costos por departamento', ref: 'fabrica', paso: 'deptos' },
  { n: 3, dia: 'Semana 1 · viernes', tema: 'Informe de cantidades', avance: 'Informe de cantidades de su fábrica', ref: 'fabrica', paso: 'cantidades' },
  { n: 4, dia: 'Semana 2 · martes', tema: 'Producción equivalente y grado de avance', avance: 'Producción equivalente', ref: 'mes1', paso: 'equivalente' },
  { n: 5, dia: 'Semana 2 · jueves', tema: 'Informe de costos del departamento 1', avance: 'Costo unitario de cada elemento', ref: 'mes1', paso: 'costos' },
  { n: 6, dia: 'Semana 2 · viernes', tema: 'Segundo departamento y costos recibidos', avance: 'Informe de costos de los dos departamentos', ref: 'mes1', paso: 'distribucion' },
  { n: 7, dia: 'Semana 3 · martes', tema: 'Inventario inicial con promedio ponderado', avance: 'Mes 2 de su fábrica', ref: 'mes2', paso: 'datos' },
  { n: 8, dia: 'Semana 3 · jueves', tema: 'Unidades perdidas y asientos contables', avance: 'Asientos contables del mes', ref: 'mes1', paso: 'asientos' },
  { n: 9, dia: 'Semana 3 · viernes', tema: 'Estado de costos de producción y ventas', avance: 'Estado de costos (parte 1 del entregable)', ref: 'mes1', paso: 'estado' },
  { n: 10, dia: 'Semana 4 · martes', tema: 'Costo estándar: concepto y hoja estándar', avance: 'Hoja de costo estándar de su producto', ref: 'estandar', paso: 'hoja' },
  { n: 11, dia: 'Semana 4 · jueves', tema: 'Variaciones de MP (precio y cantidad) y MOD (tarifa y eficiencia)', avance: 'Producción real y variaciones de MP y MOD', ref: 'estandar', paso: 'real' },
  { n: 12, dia: 'Semana 4 · viernes', tema: 'Variaciones de CIF: favorable o desfavorable', avance: 'Informe de variaciones con recomendaciones', ref: 'estandar', paso: 'var_cif' },
  { n: 13, dia: 'Semana 5 · martes', tema: 'ABC: recursos, actividades y direccionadores', avance: 'Mapa de actividades de su servicio', ref: 'abc', paso: 'recursos' },
  { n: 14, dia: 'Semana 5 · jueves', tema: 'ABC frente al costeo tradicional', avance: 'Sistema ABC del servicio (parte 2 del entregable)', ref: 'abc', paso: 'resultados' },
  { n: 15, dia: 'Semana 5 · viernes', tema: 'Muestra final y entrevista de trabajo', avance: 'Informes finales para la muestra', ref: 'final' },
];
const REF_CURSO = {
  fabrica: { tipo: 'fabrica', titulo: 'Mi Fábrica · avances de clase' },
  mes1: { tipo: 'procesos', titulo: 'Mi Fábrica · costos por procesos (mes 1)' },
  mes2: { tipo: 'procesos', titulo: 'Mi Fábrica · mes 2 con inventario inicial' },
  estandar: { tipo: 'estandar', titulo: 'Mi Fábrica · costo estándar' },
  abc: { tipo: 'abc', titulo: 'Mi Fábrica · ABC del servicio' },
};
const exDeRef = (lista, ref) => lista.find((e) => ref === 'fabrica' ? (e.tipo === 'fabrica') : e.curso_ref === ref);

/* Arma los datos de cada ejercicio con lo que el Grupo Colaborativo ya tiene en Mi Fábrica (así cada sesión sigue sobre la misma empresa) */
async function semillaCurso(ref, lista) {
  const fe = exDeRef(lista, 'fabrica');
  if (!fe) throw new Error('Primero creen Mi Fábrica (sesión 1).');
  const F = (await api('GET', 'api/ejercicios/' + fe.id)).data;
  const G = F.general || {}, RF = Costos.calc.fabrica(F), n = Costos.n;
  const mes1 = () => ({
    curso_ref: 'mes1',
    general: { producto: `${G.producto || ''}${G.empresa ? ' · ' + G.empresa : ''}`, periodo: 'Mes 1',
      enunciado: `Datos de Mi Fábrica: ${n(RF['q.d1.iniciadas'])} unidades iniciadas; en proceso al final ${n((F.cantidades || {}).if_d1)} en ${G.depto1 || 'Depto 1'} y ${n((F.cantidades || {}).if_d2)} en ${G.depto2 || 'Depto 2'}. Los costos del mes vienen del Avance 2. En la sesión 4 escriban el grado de avance de las unidades en proceso.` },
    deptos: [
      { nombre: G.depto1 || 'Departamento 1', iniciadas: RF['q.d1.iniciadas'], if_unid: n((F.cantidades || {}).if_d1), if_pct_mp: 100, mp: RF['d1.mp'], mod: RF['d1.mod'], cif: RF['d1.cif'] },
      { nombre: G.depto2 || 'Departamento 2', if_unid: n((F.cantidades || {}).if_d2), if_pct_mp: 0, mp: RF['d2.mp'], mod: RF['d2.mod'], cif: RF['d2.cif'] },
    ],
    estado: { precio: n(G.precio) || '' }, manual: {}, notas: {},
  });
  if (ref === 'mes1') return mes1();
  if (ref === 'mes2') {
    const e1 = exDeRef(lista, 'mes1');
    const D1 = e1 ? (await api('GET', 'api/ejercicios/' + e1.id)).data : mes1();
    const R1 = Costos.calc.procesos(D1);
    return {
      curso_ref: 'mes2',
      general: { ...(D1.general || {}), periodo: 'Mes 2', con_ii: 1,
        enunciado: 'Mes 2: lo que quedó en proceso al final del mes 1 es ahora el inventario inicial de cada departamento (unidades y costos ya cargados). Escriban las unidades iniciadas, las que quedan en proceso al final y los costos del mes 2.' },
      deptos: (D1.deptos || []).map((p, i) => ({
        nombre: p.nombre, iniciadas: i === 0 ? p.iniciadas : undefined,
        ii_unid: R1['d' + i + '.if'], ii_ant: i ? Math.round(R1['d' + i + '.if_ant']) : undefined,
        ii_mp: Math.round(R1['d' + i + '.if_mp']), ii_mod: Math.round(R1['d' + i + '.if_mod']), ii_cif: Math.round(R1['d' + i + '.if_cif']),
        if_unid: p.if_unid, if_pct_mp: p.if_pct_mp, if_pct_mod: p.if_pct_mod, if_pct_cif: p.if_pct_cif, mp: p.mp, mod: p.mod, cif: p.cif,
      })),
      estado: { precio: (D1.estado || {}).precio, inv_ini_pt_unid: R1['e.pt_fin_unid'] > 0 ? R1['e.pt_fin_unid'] : '', inv_ini_pt_valor: R1['e.pt_fin_unid'] > 0 ? Math.round(R1['e.inv_fin_pt']) : '' },
      manual: {}, notas: {},
    };
  }
  if (ref === 'estandar') {
    const prod = n(G.produccion), op = n(G.operarios), horasMes = 192;
    return {
      curso_ref: 'estandar',
      general: { producto: G.producto || '', unidad: G.unidad || 'unidad',
        enunciado: `Hoja estándar armada con la tarjeta de datos de Mi Fábrica: cantidades y precios de materia prima por unidad, y ${op} operarios de ${horasMes} horas al mes para ${prod} unidades. Ajusten los estándares si lo necesitan; en la sesión 11 escriban lo que pasó en el mes real.` },
      ppto: { ventas: prod, inv_final: 0, inv_inicial: 0 },
      mp: (F.mp || []).map((m) => ({ nombre: m.nombre, unidad: m.um, cant_std: m.cant, precio_std: m.precio })),
      mod: [{ nombre: 'Operarios de producción', horas_std: prod ? +(op * horasMes / prod).toFixed(4) : '', tarifa_std: Math.round(n(G.salario) * (1 + n(G.factor)) / horasMes) }],
      cif: { presupuesto_fijo: RF['f.cif'], presupuesto_variable: 0, metodo: 'flexible' },
      real: {}, manual: {}, notas: {},
    };
  }
  if (ref === 'abc') {
    return {
      curso_ref: 'abc',
      general: { empresa: `${G.servicio || 'Servicio'} · ${G.empresa || ''}` },
      recursos: [{ nombre: '', pct: [] }],
      actividades: [{ nombre: 'Actividad 1', inductor: '', consumo: [] }],
      objetos: [{ nombre: G.servicio || 'Servicio 1', unidades: 1, margen: 30 }],
      manual: {}, notas: {},
    };
  }
  throw new Error('Paso del curso desconocido.');
}

function abrirEnPaso(id, tipo, pasoId) {
  const mod = MODULOS[tipo];
  let i = mod ? mod.pasos.findIndex((p) => p.id === pasoId) : 0;
  if (pasoId === 'informe' && mod) i = mod.pasos.length;
  try { localStorage.setItem('paso_' + id, Math.max(0, i)); } catch (e) { /* nada */ }
  location.hash = '#/ejercicio/' + id;
}

function planCursoHTML(c) {
  const ins = S.user.role === 'instructor';
  const act = c.sesion || S.sesion || 1;
  const lista = c.lista_ejercicios;
  const fab = exDeRef(lista, 'fabrica');
  return `<div class="card plan-curso">
    <div class="row"><h3 style="margin:0">📅 Plan de clases · Mi Fábrica</h3><span class="chip verde">Vamos en la sesión ${act} de 15</span>
      <span class="spacer"></span><button class="mini" id="plan-toggle">Ver las 15 sesiones</button></div>
    <p class="muted" style="margin:6px 0 10px">Cada clase agrega un avance sobre la misma empresa, hasta el estado de costos, el costo estándar y el ABC del servicio. ${fab ? '' : '<b>Esta empresa todavía no tiene Mi Fábrica:</b> empiecen por la sesión 1.'}</p>
    <ol class="sesiones">${PLAN_CURSO.map((s) => {
      const e = s.ref === 'final' ? null : exDeRef(lista, s.ref);
      const estado = s.n < act ? 'hecha' : s.n === act ? 'hoy' : 'futura';
      const abierta = s.n <= act || ins;
      let btn = '';
      if (s.ref === 'final') btn = abierta ? '<a class="btn mini" href="#/galeria">Abrir galería</a>' : '';
      else if (e) btn = abierta ? `<button class="mini ${estado === 'hoy' ? 'primario' : ''}" data-abrir="${e.id}" data-tipo="${e.tipo}" data-pasoid="${s.paso}">Abrir</button>` : '';
      else if (abierta && c.puede_editar) btn = `<button class="mini ${estado === 'hoy' ? 'primario' : ''}" data-empezar="${s.ref}" data-pasoid="${s.paso}">Empezar</button>`;
      return `<li class="sesion ${estado}" ${estado === 'futura' || estado === 'hecha' ? 'data-plegable="1"' : ''}>
        <span class="num-ruta">${s.n}</span>
        <div class="txt"><b>${esc(s.tema)}</b><br><small class="muted">${s.dia} · Avance: ${esc(s.avance)}</small>${e ? htmlAvance(e.avance) : ''}</div>
        <div class="acc">${estado === 'hecha' ? '<span class="chk ok">✔</span>' : ''}${estado === 'hoy' ? '<span class="chip verde">Hoy</span>' : ''}${!abierta ? '<small class="muted">🔒 Se abre en la sesión ' + s.n + '</small>' : ''}${btn}</div></li>`;
    }).join('')}</ol></div>`;
}

function bindPlanCurso(el, c) {
  const pl = $('.plan-curso', el);
  if (!pl) return;
  const act = c.sesion || S.sesion || 1;
  const plegar = (si) => $$('.sesion', pl).forEach((li, i) => { li.hidden = si && Math.abs(i + 1 - act) > 1; });
  let plegado = true; plegar(true);
  $('#plan-toggle', pl).onclick = () => { plegado = !plegado; plegar(plegado); $('#plan-toggle', pl).textContent = plegado ? 'Ver las 15 sesiones' : 'Ver solo las de esta semana'; };
  $$('[data-abrir]', pl).forEach((b) => { b.onclick = () => abrirEnPaso(+b.dataset.abrir, b.dataset.tipo, b.dataset.pasoid); });
  $$('[data-empezar]', pl).forEach((b) => {
    b.onclick = async () => {
      const ref = b.dataset.empezar, info = REF_CURSO[ref];
      b.disabled = true;
      try {
        const data = ref === 'fabrica' ? Costos.plantillas.fabrica.blanco() : await semillaCurso(ref, c.lista_ejercicios);
        const r = await api('POST', `api/empresas/${c.id}/ejercicios`, { tipo: info.tipo, titulo: info.titulo, data });
        abrirEnPaso(r.id, info.tipo, b.dataset.pasoid);
      } catch (er) { toast(er.message); b.disabled = false; }
    };
  });
}

/* Panel del instructor: sesión actual y empresa de ejemplo */
async function tabCurso(el) {
  const a = await api('GET', 'api/admin/ajustes');
  el.innerHTML = `
    <div class="card"><h3>Sesión actual del curso</h3>
      <p class="muted">Los aprendices ven abiertas las sesiones hasta esta; las siguientes aparecen con candado. Cámbiela al empezar cada clase.</p>
      <div class="row"><select id="sesion">${PLAN_CURSO.map((s) => `<option value="${s.n}" ${a.sesion === s.n ? 'selected' : ''}>Sesión ${s.n} · ${esc(s.tema)}</option>`).join('')}</select>
      <button class="primario" id="guardar-sesion">Guardar</button></div></div>
    <div class="card"><h3>🍞 Empresa de ejemplo del docente · Panadería El Buen Trigo</h3>
      <p class="muted">La empresa de las presentaciones de clase, con todos los pasos resueltos (sesiones 1 a 15): Mi Fábrica, procesos de abril y mayo, unidades perdidas, estado de costos, costo estándar y ABC. Es solo suya: proyéctela para mostrar cómo se hace y luego cada Grupo Colaborativo trabaja la suya. Si ya existe, solo se completa lo que le falte.</p>
      <div class="row"><button class="primario" id="crear-ejemplo">Crear o completar la empresa de ejemplo</button><span id="res-ejemplo"></span></div></div>
    <div class="card"><h3>📥 Empresas de los Grupos Colaborativos</h3>
      <p class="muted">Cada Grupo Colaborativo crea su propia empresa al registrarse y luego, dentro de su empresa, presiona <b>Cargar avances desde Excel</b> para subir lo que ya lleva en su archivo Mi Fábrica.</p></div>`;
  $('#guardar-sesion').onclick = async () => { const v = +$('#sesion').value; await api('PUT', 'api/admin/ajustes', { sesion: v }); S.sesion = v; toast('Sesión actual: ' + v); };
  $('#crear-ejemplo').onclick = async () => {
    $('#crear-ejemplo').disabled = true;
    try {
      const r = await crearEmpresaEjemplo();
      $('#res-ejemplo').innerHTML = `<a href="#/empresa/${r.id}">Abrir la empresa de ejemplo →</a>`;
      toast(r.nuevos.length ? `Empresa de ejemplo lista (${r.nuevos.length} ejercicios resueltos)` : 'La empresa de ejemplo ya estaba completa');
    } catch (er) { $('#res-ejemplo').innerHTML = `<span class="no-cuadra">${esc(er.message)}</span>`; }
    $('#crear-ejemplo').disabled = false;
  };
}

/* Taller integrador del curso: la ruta de las 15 sesiones (empresa de clase + avance de cada Grupo Colaborativo) */
async function pageTaller(app) {
  const ses = await (await fetch('static/curso/taller_integrador.json?v=112')).json();
  const hoy = S.sesion || 1, ins = S.user.role === 'instructor';
  const miEmp = S.user.company_id ? `#/empresa/${S.user.company_id}` : '#/';
  const destino = ins ? S.ejemplo : S.user.company_id;
  app.innerHTML = `
    <div class="row" style="margin-bottom:6px"><h1 style="margin:0">Taller integrador · Costos II</h1><span class="spacer"></span>
      <a class="btn" href="static/curso/Taller_integrador_Costos_II.docx?v=114" download>📄 Descargar el taller (Word)</a>
      ${ins ? '<a class="btn" href="static/curso/Taller_integrador_Ruta_1_pagina.pptx" download>📊 Lámina para proyectar</a>' : ''}</div>
    <p class="muted">Cada sesión tiene un <b>ejercicio de clase</b> con la Panadería El Buen Trigo y un <b>avance</b> que cada Grupo Colaborativo hace con su propia fábrica en la plataforma. Al final se entregan dos partes: el estado de costos (sesión 9) y el sistema ABC (sesión 14), y en la sesión 15 se sustenta.</p>
    <div class="taller-lista">${ses.map((x) => `
      <div class="card taller-sesion ${x.sesion === hoy ? 'hoy' : x.sesion < hoy ? 'hecha' : ''}">
        <div class="row" style="flex-wrap:nowrap;align-items:flex-start">
          <span class="taller-num">${x.sesion}</span>
          <div style="flex:1;min-width:0"><div class="row" style="gap:8px"><h3 style="margin:0">${esc(x.tema)}</h3>${x.sesion === hoy ? '<span class="chip ok">Hoy</span>' : ''}</div>
            <small class="muted">${esc(x.dia)}</small>
            <dl class="taller-dl">
              <dt>🍞 Ejercicio de clase</dt><dd>${esc(x.ejercicio_clase)}</dd>
              <dt>🏭 Avance de su fábrica</dt><dd>${esc(x.avance_excel)}</dd>
              <dt>💻 En la plataforma</dt><dd>${esc(x.plataforma)}</dd>
              <dt>✅ Evidencia</dt><dd>${esc(x.evidencia)}</dd>
            </dl>${destino ? `<div style="margin-top:8px"><button class="mini ${x.sesion === hoy ? 'primario' : ''}" data-ir-sesion="${x.sesion}" ${sesionAbierta(x.sesion) ? '' : 'disabled'}>${ins ? 'Abrir en la panadería' : 'Ir a esta sesión'}${sesionAbierta(x.sesion) ? ' →' : ' 🔒'}</button></div>` : ''}</div></div></div>`).join('')}</div>
    <div class="row" style="margin-top:10px">${ins ? '<a class="btn primario" href="#/admin/tutorial">📗 Tutorial del instructor</a>' : `<a class="btn primario" href="${miEmp}">Ir al Plan de clases de mi empresa</a>`}</div>`;
  $$('[data-ir-sesion]').forEach((b) => { b.onclick = () => irASesion(+b.dataset.irSesion, destino); });
  const h = $('.taller-sesion.hoy');
  if (h) h.scrollIntoView({ block: 'center' });
}

/* ------------------------------------------------------------------ navegar de una sesión a otra */
function refDeEjercicio(ex) { return ex.tipo === 'fabrica' ? 'fabrica' : (ex.data || {}).curso_ref; }
/* Sesión del plan que corresponde al paso abierto de un ejercicio del curso */
function sesionDeEjercicio(ex, pasoIdx) {
  const ref = refDeEjercicio(ex);
  const del = PLAN_CURSO.filter((s) => s.ref === ref);
  if (!del.length) return null;
  const mod = MODULOS[ex.tipo];
  const idx = (s) => mod.pasos.findIndex((p) => p.id === s.paso);
  const exacta = del.find((s) => idx(s) === pasoIdx);
  if (exacta) return exacta;
  const antes = del.filter((s) => idx(s) >= 0 && idx(s) <= pasoIdx).sort((a, b) => idx(b) - idx(a));
  if (pasoIdx >= mod.pasos.length) return del.slice().sort((a, b) => b.n - a.n)[0];
  return antes[0] || del[0];
}
const sesionAbierta = (n) => (S.user && S.user.role === 'instructor') || n <= (S.sesion || 1);
async function irASesion(n, cid) {
  const s = PLAN_CURSO[n - 1];
  if (!s) return;
  if (!sesionAbierta(n)) { toast(`La sesión ${n} se abre cuando el instructor la active.`); return; }
  if (!s.ref || s.ref === 'final') { location.hash = '#/empresa/' + cid; toast(`Sesión ${n}: ${s.avance}`); return; }
  const c = await api('GET', 'api/empresas/' + cid);
  let e = exDeRef(c.lista_ejercicios, s.ref);
  if (!e) {
    if (!c.puede_editar) { location.hash = '#/empresa/' + cid; return; }
    const info = REF_CURSO[s.ref];
    try {
      const data = s.ref === 'fabrica' ? Costos.plantillas.fabrica.blanco() : await semillaCurso(s.ref, c.lista_ejercicios);
      e = await api('POST', `api/empresas/${cid}/ejercicios`, { tipo: info.tipo, titulo: info.titulo, data });
      e.tipo = info.tipo;
      toast(`Se creó «${info.titulo}» para la sesión ${n}`);
    } catch (er) { toast(er.message); location.hash = '#/empresa/' + cid; return; }
  }
  const mod = MODULOS[e.tipo];
  const i = Math.max(0, mod ? mod.pasos.findIndex((p) => p.id === s.paso) : 0);
  if (EX && String(EX.id) === String(e.id) && location.hash === '#/ejercicio/' + e.id) { irPaso(i); return; }
  abrirEnPaso(e.id, e.tipo, s.paso);
}
function pintarNavSesion() {
  const el = $('#nav-sesion');
  if (!el || !EX) return;
  const s = sesionDeEjercicio(EX.ex, EX.paso);
  if (!s) { el.innerHTML = ''; return; }
  const ant = PLAN_CURSO[s.n - 2], sig = PLAN_CURSO[s.n];
  const boton = (x, txt, id) => x ? `<button class="mini ${id === 'ses-sig' ? 'primario' : ''}" id="${id}" ${sesionAbierta(x.n) ? '' : 'disabled title="Se abre cuando el instructor active esa sesión"'}>${txt}${sesionAbierta(x.n) ? '' : ' 🔒'}</button>` : '';
  const ins = S.user.role === 'instructor';
  el.innerHTML = `<span class="ns-actual"><b>Sesión ${s.n} de 15</b> · ${esc(s.tema)}</span><span class="spacer"></span>
    ${ins && s.n !== S.sesion ? `<button class="mini" id="ses-hoy" title="Los aprendices verán abiertas las sesiones hasta esta">Hacer esta la sesión de hoy</button>` : ''}
    ${boton(ant, `← Sesión ${ant ? ant.n : ''}`, 'ses-ant')}${boton(sig, `Sesión ${sig ? sig.n : ''} →`, 'ses-sig')}`;
  const cid = EX.ex.empresa.id;
  if ($('#ses-ant')) $('#ses-ant').onclick = () => irASesion(ant.n, cid);
  if ($('#ses-sig')) $('#ses-sig').onclick = () => irASesion(sig.n, cid);
  if ($('#ses-hoy')) $('#ses-hoy').onclick = async () => { await api('PUT', 'api/admin/ajustes', { sesion: s.n }); S.sesion = s.n; renderNav(); pintarNavSesion(); toast('Sesión de hoy: ' + s.n); };
}

/* ------------------------------------------------------------------ v11: cargar los avances desde el Excel Mi Fábrica */
/* Lee una hoja «Mi Fábrica · …» (archivo SesionN_MiFabrica) buscando las filas por su texto, así sirve el Excel de cualquier sesión */
function leerHojaMiFabrica(celdas) {
  const filas = {};
  Object.keys(celdas).forEach((ref) => { const m = /^A(\d+)$/.exec(ref); if (m && typeof celdas[ref] === 'string') filas[+m[1]] = celdas[ref].trim(); });
  const nums = Object.keys(filas).map(Number).sort((a, b) => a - b);
  const v = (col, r) => (r ? celdas[col + r] : undefined);
  const num = (x) => (typeof x === 'number' ? x : (typeof x === 'string' && x.trim() !== '' && isFinite(Costos.parseNum(x)) ? Costos.parseNum(x) : undefined));
  const ini = {};
  nums.forEach((r) => { const m = /^AVANCE (\d+)/.exec(filas[r]); if (m && !ini[m[1]]) ini[m[1]] = r; });
  const fin = (n) => { const sig = Object.values(ini).filter((r) => r > (ini[n] || 0)).sort((a, b) => a - b)[0]; return sig || 1e9; };
  const buscar = (txt, n, exacto) => {
    const a = n ? ini[n] : 0, b = n ? fin(n) : (ini[2] || 1e9);
    if (n && !a) return null;
    return nums.find((r) => r > a && r < b && (exacto ? filas[r] === txt : filas[r].startsWith(txt))) || null;
  };
  const B = (txt, n, exacto) => v('B', buscar(txt, n, exacto));
  const general = {
    empresa: String(celdas.A1 || '').replace(/^Mi Fábrica\s*·\s*/, '').trim(),
    producto: B('Producto', 0, true), unidad: B('Unidad de producto'), produccion: num(B('Producción mensual')), precio: num(B('Precio de venta')),
    operarios: num(B('Operarios de producción')), servicio: B('Servicio para el ABC'), salario: num(B('Salario mensual por operario')), factor: num(B('Factor prestacional')),
  };
  const dep = String(B('Departamentos del proceso') || '').split(/→|->/).map((x) => x.trim()).filter(Boolean);
  if (dep[0]) general.depto1 = dep[0];
  if (dep[1]) general.depto2 = dep[1];
  Object.keys(general).forEach((k) => { if (general[k] === undefined || general[k] === '') delete general[k]; });
  // materias primas y CIF de la tarjeta
  const mp = [], cif = [];
  const hMat = buscar('Material', 0, true);
  if (hMat) for (let r = hMat + 1; r < hMat + 40 && filas[r] !== 'Total MP'; r++) { if (!filas[r]) continue; mp.push({ nombre: filas[r], um: v('B', r) || '', cant: num(v('C', r)), precio: num(v('D', r)), depto: 1 }); }
  const hCif = nums.find((r) => r > (hMat || 0) && r < (ini[2] || 1e9) && filas[r] === 'Concepto');
  if (hCif) for (let r = hCif + 1; r < hCif + 40 && !/^Total CIF/.test(filas[r] || ''); r++) { if (!filas[r]) continue; cif.push({ nombre: filas[r], valor: num(v('B', r)) }); }
  const avances = [1];
  const fab = { general, mp, cif, cantidades: {} };
  // Avance 2
  if (ini[2]) {
    const pA = buscar('Paso A', 2);
    let elegidos = 0;
    if (pA) mp.forEach((m, i) => { const t = String(v('C', pA + 2 + i) || ''); if (/2/.test(t)) { m.depto = 2; elegidos++; } else if (/1/.test(t)) { m.depto = 1; elegidos++; } });
    const op = num(B('Operarios en el Depto 1', 2));
    if (op !== undefined) fab.op_d1 = op;
    const pC = buscar('Paso C', 2);
    let cifs = 0;
    if (pC) cif.forEach((c, i) => { const x = num(v('C', pC + 2 + i)); if (x !== undefined) { c.d1 = x; cifs++; } });
    if (elegidos || op !== undefined || cifs) avances.push(2);
  }
  const resFab = {}, resMes1 = {};
  const put = (obj, key, x) => { const y = num(x); if (y !== undefined) obj[key] = F.input(y); };
  // Avance 3
  if (ini[3]) {
    const i1 = num(B('Unidades en proceso al final del mes · Depto 1', 3)), i2 = num(B('Unidades en proceso al final del mes · Depto 2', 3));
    if (i1 !== undefined) fab.cantidades.if_d1 = i1;
    if (i2 !== undefined) fab.cantidades.if_d2 = i2;
    const rt = buscar('Terminadas y transferidas', 3), rr = buscar('Recibidas del departamento anterior', 3);
    put(resFab, 'q.d1.term', v('B', rt)); put(resFab, 'q.d2.term', v('C', rt)); put(resFab, 'q.d2.recibidas', v('C', rr));
    if (i1 !== undefined || Object.keys(resFab).length) avances.push(3);
  }
  // Avance 4 en adelante: Mi Fábrica · procesos mes 1
  let grados = null;
  const pct = (x) => { const y = num(x); return y === undefined ? undefined : (y <= 1 ? Math.round(y * 10000) / 100 : y); };
  if (ini[4]) {
    grados = [{ mp: pct(B('Grado de avance MP · Depto 1', 4)), conv: pct(B('Grado de avance conversión · Depto 1', 4)) },
      { mp: pct(B('Grado de avance MP · Depto 2', 4)), conv: pct(B('Grado de avance conversión · Depto 2', 4)) }];
    const ue = [['UE de MP · Depto 1', ['d0.eu_mp']], ['UE de conversión · Depto 1', ['d0.eu_mod', 'd0.eu_cif']], ['UE de MP · Depto 2', ['d1.eu_mp']], ['UE de conversión · Depto 2', ['d1.eu_mod', 'd1.eu_cif']]];
    ue.forEach(([t, ks]) => ks.forEach((k) => put(resMes1, k, B(t, 4))));
    avances.push(4);
  }
  const mapa = {
    5: [['Costo unitario de MP', 'd0.cu_mp'], ['Costo unitario de MOD', 'd0.cu_mod'], ['Costo unitario de CIF', 'd0.cu_cif'], ['Costo unitario total del Depto 1', 'd0.cu_total'],
      ['Costo transferido al Depto 2', 'd0.transferido'], ['Costo de las unidades en proceso del Depto 1', 'd0.if_costo']],
    6: [['Costo unitario recibido del Depto 1', 'd1.cu_ant'], ['Costo unitario de MP del Depto 2', 'd1.cu_mp'], ['Costo unitario de MOD del Depto 2', 'd1.cu_mod'],
      ['Costo unitario de CIF del Depto 2', 'd1.cu_cif'], ['Costo unitario final del producto', 'd1.cu_total'], ['Costo de las unidades terminadas', 'd1.transferido'],
      ['Costo de las unidades en proceso del Depto 2', 'd1.if_costo']],
    9: [['Materia prima utilizada', 'e.mp_usada'], ['Costo de producción del período', 'e.costo_prod'], ['Costo de los productos terminados', 'e.costo_terminados'],
      ['Inventario final de productos terminados', 'e.inv_fin_pt'], ['Costo de ventas', 'e.costo_ventas'], ['Utilidad bruta', 'e.utilidad_bruta'], ['Utilidad operacional', 'e.utilidad_op']],
  };
  Object.entries(mapa).forEach(([n, lista]) => { if (!ini[n]) return; const antes = Object.keys(resMes1).length; lista.forEach(([t, k]) => put(resMes1, k, B(t, +n))); if (Object.keys(resMes1).length > antes) avances.push(+n); });
  let estado = null;
  if (ini[9]) {
    estado = { inv_ini_mp: num(B('Inventario inicial de MP', 9)), inv_fin_mp: num(B('Inventario final de MP', 9)), compras_mp: num(B('Compras de MP', 9)),
      vendidas: num(B('Unidades vendidas', 9)), gastos_admin: num(B('Gastos de administración', 9)) };
    Object.keys(estado).forEach((k) => { if (estado[k] === undefined) delete estado[k]; });
  }
  const ultimo = Math.max(...Object.keys(ini).map(Number), 1);
  return { fab, resFab, resMes1, grados, estado, avances, ultimo, puntaje: avances.length * 10 + Object.keys(resFab).length + Object.keys(resMes1).length };
}

function contarClaves(mod, data, man) {
  const R = mod.calc(data);
  let ok = 0, tot = 0;
  mod.pasos.forEach((p) => p.claves && p.claves(data, R).forEach((c) => {
    if (c.grupo) return;
    tot++;
    const a = Costos.parseNum(man[c.key]), b = R[c.key];
    if (!vacio(man[c.key]) && Costos.aceptado(man[c.key], c.key, R, c.kind || 'money', () => mod.calc(data))) ok++;
  }));
  return [ok, tot];
}

async function guardarImportado(cid, x) {
  let c = await api('GET', 'api/empresas/' + cid);
  // 1. Mi Fábrica
  const fe = exDeRef(c.lista_ejercicios, 'fabrica');
  let fid;
  if (fe) {
    const ex = await api('GET', 'api/ejercicios/' + fe.id);
    const d = ex.data || {};
    const nuevo = { ...d, general: { ...(d.general || {}), ...x.fab.general }, cantidades: { ...(d.cantidades || {}), ...x.fab.cantidades } };
    if (x.fab.mp.length) nuevo.mp = x.fab.mp;
    if (x.fab.cif.length) nuevo.cif = x.fab.cif;
    if (x.fab.op_d1 !== undefined) nuevo.op_d1 = x.fab.op_d1;
    await api('PUT', 'api/ejercicios/' + fe.id, { data: nuevo, version: ex.version, seccion: 'Cargado desde el Excel' });
    const man = { ...(ex.mis_respuestas || {}), ...x.resFab };
    const [ok, tot] = contarClaves(MODULOS.fabrica, nuevo, man);
    if (Object.keys(x.resFab).length) await api('PUT', `api/ejercicios/${fe.id}/respuestas`, { data: man, correctas: ok, total: tot });
    fid = fe.id;
  } else {
    const data = { ...Costos.plantillas.fabrica.blanco(), ...x.fab, general: { ...Costos.plantillas.fabrica.blanco().general, ...x.fab.general } };
    if (!data.mp.length) data.mp = [{ depto: 1 }];
    if (!data.cif.length) data.cif = [{}];
    const r = await api('POST', `api/empresas/${cid}/ejercicios`, { tipo: 'fabrica', titulo: REF_CURSO.fabrica.titulo, data });
    fid = r.id;
    if (Object.keys(x.resFab).length) {
      const [ok, tot] = contarClaves(MODULOS.fabrica, data, x.resFab);
      await api('PUT', `api/ejercicios/${fid}/respuestas`, { data: x.resFab, correctas: ok, total: tot });
    }
  }
  // 2. Procesos mes 1 (desde el Avance 4)
  if (!x.grados) return { fid };
  c = await api('GET', 'api/empresas/' + cid);
  const aplicar = (d) => {
    (d.deptos || []).forEach((p, i) => {
      const g = x.grados[i];
      if (!g) return;
      if (g.mp !== undefined) p.if_pct_mp = g.mp;
      if (g.conv !== undefined) { p.if_pct_mod = g.conv; p.if_pct_cif = g.conv; }
    });
    if (x.estado) d.estado = { ...(d.estado || {}), ...x.estado };
    return d;
  };
  const e1 = exDeRef(c.lista_ejercicios, 'mes1');
  let mid, data;
  if (e1) {
    const ex = await api('GET', 'api/ejercicios/' + e1.id);
    data = aplicar(ex.data || {});
    await api('PUT', 'api/ejercicios/' + e1.id, { data, version: ex.version, seccion: 'Cargado desde el Excel' });
    mid = e1.id;
    x.resMes1 = { ...(ex.mis_respuestas || {}), ...x.resMes1 };
  } else {
    data = aplicar(await semillaCurso('mes1', c.lista_ejercicios));
    mid = (await api('POST', `api/empresas/${cid}/ejercicios`, { tipo: 'procesos', titulo: REF_CURSO.mes1.titulo, data })).id;
  }
  if (Object.keys(x.resMes1).length) {
    const [ok, tot] = contarClaves(MODULOS.procesos, data, x.resMes1);
    await api('PUT', `api/ejercicios/${mid}/respuestas`, { data: x.resMes1, correctas: ok, total: tot });
  }
  return { fid, mid };
}

function abrirImportarExcel(c) {
  const b = modal(`<h2>📥 Cargar nuestros avances desde el Excel</h2>
    <p>Suban el archivo de Excel <b>Mi Fábrica</b> que vienen trabajando en clase (por ejemplo <i>Sesion4_MiFabrica_Aprendices.xlsx</i>). La plataforma toma los datos de su empresa y los cálculos que ya escribieron, y los pone en sus ejercicios.</p>
    <p class="muted">Cada integrante puede subir el suyo: los cálculos se guardan con la cuenta de quien sube el archivo. Los datos de la empresa (tarjeta, materias primas, CIF y unidades) se reemplazan por los del Excel.</p>
    <div id="err"></div>
    <label class="campo"><span>Archivo de Excel (.xlsx)</span><input type="file" id="xls" accept=".xlsx,.xlsm"></label>
    <div id="hojas"></div>
    <div class="row" style="margin-top:10px"><button class="primario" id="cargar" disabled>Cargar en ${esc(c.nombre)}</button><button type="button" onclick="cerrarModal()">Cancelar</button></div>`, { ancho: true });
  let leidas = [];
  const pintar = () => {
    const sel = $('input[name=hoja]:checked', b);
    $('#cargar', b).disabled = !sel;
  };
  $('#xls', b).onchange = async (e) => {
    const f = e.target.files[0];
    $('#err', b).innerHTML = ''; $('#hojas', b).innerHTML = '<p class="muted">Leyendo el archivo…</p>';
    if (!f) return;
    try {
      const fd = new FormData(); fd.append('archivo', f);
      const r = await api('POST', `api/empresas/${c.id}/leer_excel`, fd, true);
      leidas = r.hojas.map((h) => ({ ...h, x: leerHojaMiFabrica(h.celdas) }));
      const norm = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]/g, '');
      let mejor = leidas.findIndex((h) => norm(h.x.fab.general.empresa) && norm(h.x.fab.general.empresa) === norm(c.nombre));
      if (mejor < 0) mejor = leidas.reduce((m, h, i) => (h.x.puntaje > leidas[m].x.puntaje ? i : m), 0);
      $('#hojas', b).innerHTML = `<p><b>¿Cuál hoja es la de su empresa?</b></p><div class="lista-hojas">${leidas.map((h, i) => {
        const res = Object.keys(h.x.resFab).length + Object.keys(h.x.resMes1).length;
        return `<label class="hoja-op"><input type="radio" name="hoja" value="${i}" ${i === mejor ? 'checked' : ''}>
          <span><b>${esc(h.hoja)}</b> · ${esc(h.x.fab.general.empresa || '')}<br><small class="muted">Avances con datos: ${h.x.avances.join(', ')} · ${res} cálculos escritos</small></span></label>`;
      }).join('')}</div>`;
      $$('input[name=hoja]', b).forEach((x) => { x.onchange = pintar; });
      pintar();
    } catch (er) { $('#hojas', b).innerHTML = ''; $('#err', b).innerHTML = `<div class="error">${esc(er.message)}</div>`; }
  };
  $('#cargar', b).onclick = async () => {
    const sel = $('input[name=hoja]:checked', b);
    if (!sel) return;
    const h = leidas[+sel.value];
    $('#cargar', b).disabled = true; $('#cargar', b).textContent = 'Cargando…';
    try {
      const r = await guardarImportado(c.id, h.x);
      cerrarModal();
      toast(`Listo: se cargaron los avances ${h.x.avances.join(', ')} del Excel`, 5000);
      location.hash = '#/ejercicio/' + (r.mid || r.fid);
    } catch (er) { $('#err', b).innerHTML = `<div class="error">${esc(er.message)}</div>`; $('#cargar', b).disabled = false; $('#cargar', b).textContent = 'Cargar'; }
  };
}

/* ------------------------------------------------------------------ v11: Evaluación final ante jurado */
/* Ejercicios que siempre están disponibles (los ejemplos de clase); el banco del instructor se suma a estos */
async function ejerciciosFijos() {
  const out = [];
  const nombres = { estado: 'Elementos y estado de costos · Manufacturas Tecsa', procesos: 'Costos por procesos · JARA S.A.', pedidos: 'Órdenes de trabajo · Muebles El Roble', estandar: 'Costo estándar · archivo COSTO ESTÁNDAR', abc: 'Costeo ABC · ejemplo de clase' };
  Object.keys(nombres).forEach((t) => { if (Costos.plantillas[t] && Costos.plantillas[t].ejemplo) out.push({ clave: 'fijo-' + t, tipo: t, titulo: nombres[t], origen: 'Ejemplo de clase', datos: () => Costos.plantillas[t].ejemplo() }); });
  try {
    const base = await (await fetch('static/curso/empresa_ejemplo.json?v=112')).json();
    (base.ejercicios || []).filter((e) => e.tipo !== 'fabrica').forEach((e, i) => out.push({ clave: 'pan-' + i, tipo: e.tipo, titulo: 'Panadería · ' + e.titulo.replace(/^Mi Fábrica · /, ''), origen: 'Panadería El Buen Trigo', datos: () => JSON.parse(JSON.stringify(e.data)) }));
  } catch (e) { /* sin panadería */ }
  return out;
}

async function pageEvaluacion(app) {
  const ins = S.user.role === 'instructor';
  const r = await api('GET', 'api/evaluacion');
  const fijos = await ejerciciosFijos();
  const filaAsig = (a) => `<tr><td>${ins ? `<a href="#/empresa/${a.company_id}">${esc(a.empresa)}</a>` : ''}</td><td><a href="#/ejercicio/${a.id}"><b>${esc(a.titulo)}</b></a><br><small class="muted">${esc(S.tipos[a.tipo] || a.tipo)} · ${F.fecha(a.updated_at)}</small></td>
    <td>${htmlAvance(a.avance, true)}</td>${ins ? `<td class="n"><button class="mini" data-liberar="${a.company_id}">👁 Mostrar resultados</button></td>` : ''}</tr>`;
  if (!ins) {
    app.innerHTML = `<h1>Evaluación</h1>
      <div class="card"><h3 style="margin-top:0">🎯 Ejercicio de la muestra final</h3>
        ${r.asignados.length ? `<p>El jurado escogió este ejercicio para su empresa. Desarróllenlo completo: cada integrante escribe sus cálculos en <b>Tu cálculo</b> de cada paso. Al final presenten el <b>Informe final</b>.</p>
        <table><tbody>${r.asignados.map(filaAsig).join('')}</tbody></table>`
        : '<p class="muted">Todavía no hay ejercicio de evaluación. El día de la muestra final el jurado escogerá uno y aparecerá aquí.</p>'}</div>
      ${S.user.company_id ? `<div class="card"><h3 style="margin-top:0">🏋️ Practicar para la evaluación</h3>
        <p>Escojan un tema y la plataforma les crea un ejercicio de práctica con los datos ya puestos y sus cálculos vacíos.</p>
        <div class="row"><select id="prac">${fijos.map((f, i) => `<option value="${i}">${esc(S.tipos[f.tipo])} · ${esc(f.titulo)}</option>`).join('')}</select>
        <button class="primario" id="practicar">Crear práctica</button></div></div>` : ''}`;
    const p = $('#practicar');
    if (p) p.onclick = async () => {
      const f = fijos[+$('#prac').value];
      const data = f.datos(); data.manual = {}; data.notas = {}; delete data.curso_ref;
      const x = await api('POST', `api/empresas/${S.user.company_id}/ejercicios`, { tipo: f.tipo, titulo: 'Práctica · ' + f.titulo, data });
      location.hash = '#/ejercicio/' + x.id;
    };
    return;
  }
  const todos = [...fijos, ...r.banco.map((b) => ({ clave: 'banco-' + b.id, banco: b.id, tipo: b.tipo, titulo: b.titulo, origen: 'Banco del instructor', descripcion: b.descripcion }))];
  const porTipo = Object.keys(S.tipos).filter((t) => t !== 'fabrica').map((t) => ({ t, list: todos.filter((x) => x.tipo === t) })).filter((g) => g.list.length);
  const ejemplo = String(r.ejemplo || S.ejemplo || '');
  app.innerHTML = `<h1>Evaluación</h1>
    <p class="muted">Para la muestra final: el jurado escoge un ejercicio, usted lo asigna a las empresas y los aprendices lo desarrollan completo en la plataforma. Los resultados del sistema siguen ocultos para ellos hasta que usted los muestre.</p>
    <div class="grid c2">
      <div class="card"><h3 style="margin-top:0">1. Escoja el ejercicio</h3>
        ${porTipo.map(({ t, list }) => `<div class="ev-grupo"><h4>${(RUTA[t] || {}).ico || ''} ${esc(S.tipos[t])}</h4>${list.map((x) => `
          <label class="hoja-op"><input type="radio" name="ev" value="${esc(x.clave)}"><span><b>${esc(x.titulo)}</b><br><small class="muted">${esc(x.origen)}${x.descripcion ? ' · ' + esc(x.descripcion) : ''}</small></span>
          ${x.banco ? `<button class="mini peligro" data-quitar="${x.banco}" title="Quitar del banco">✕</button>` : ''}</label>`).join('')}</div>`).join('')}
        <div class="row" style="margin-top:8px"><button id="sortear">🎲 Sortear uno</button></div>
        <p class="muted" style="margin-top:10px"><b>¿Cómo agrego más ejercicios?</b> Cree el ejercicio en su empresa de ejemplo (o en cualquier empresa), llénelo con los datos del enunciado y, dentro del ejercicio, presione <b>➕ Agregar al banco de evaluación</b>. Aparecerá aquí.</p></div>
      <div class="card"><h3 style="margin-top:0">2. ¿Para qué empresas?</h3>
        <label class="row"><input type="checkbox" id="todas" style="width:auto"> <b>Todas las empresas de aprendices</b></label>
        <div class="lista-emp">${r.empresas.map((e) => `<label class="row"><input type="checkbox" name="emp" value="${e.id}" style="width:auto" ${String(e.id) === ejemplo ? '' : ''}> ${esc(e.nombre)}${String(e.id) === ejemplo ? ' <small class="muted">(su empresa de ejemplo)</small>' : ''}</label>`).join('') || '<p class="muted">Aún no hay empresas.</p>'}</div>
        <div id="err"></div>
        <button class="primario" id="asignar" style="margin-top:10px">3. Asignar el ejercicio</button>
        <p class="muted">Se crea una copia del ejercicio en cada empresa, con los datos del enunciado y los cálculos vacíos.</p></div>
    </div>
    <div class="card"><h3 style="margin-top:0">Resultados de la evaluación</h3>
      ${r.asignados.length ? `<div class="tabla-scroll"><table><thead><tr><th>Empresa</th><th>Ejercicio</th><th>Avance de cada integrante</th><th></th></tr></thead><tbody>${r.asignados.map(filaAsig).join('')}</tbody></table></div>`
        : '<p class="muted">Todavía no ha asignado ningún ejercicio.</p>'}</div>`;
  $('#todas').onchange = (e) => { $$('input[name=emp]').forEach((x) => { x.checked = e.target.checked && x.value !== ejemplo; }); };
  $('#sortear').onclick = () => {
    const ops = $$('input[name=ev]');
    if (!ops.length) return;
    const x = ops[Math.floor(Math.random() * ops.length)];
    x.checked = true; x.closest('label').scrollIntoView({ behavior: 'smooth', block: 'center' });
    toast('Salió: ' + x.closest('label').querySelector('b').textContent, 4000);
  };
  $$('[data-quitar]').forEach((b) => { b.onclick = async (e) => { e.preventDefault(); if (!confirmar('¿Quitar este ejercicio del banco?')) return; await api('DELETE', 'api/evaluacion/banco/' + b.dataset.quitar); router(); }; });
  $$('[data-liberar]').forEach((b) => { b.onclick = async () => { await api('PUT', `api/empresas/${b.dataset.liberar}/liberar`, { liberado: true }); toast('Ahora esa empresa ve los resultados del sistema'); }; });
  $('#asignar').onclick = async () => {
    const sel = $('input[name=ev]:checked');
    const emps = $$('input[name=emp]:checked').map((x) => +x.value);
    if (!sel) { $('#err').innerHTML = '<div class="error">Escoja primero el ejercicio.</div>'; return; }
    if (!emps.length) { $('#err').innerHTML = '<div class="error">Marque al menos una empresa.</div>'; return; }
    const x = todos.find((t) => t.clave === sel.value);
    if (!confirmar(`¿Asignar «${x.titulo}» a ${emps.length} empresa(s)?`)) return;
    const data = x.banco ? (await api('GET', 'api/evaluacion/banco/' + x.banco)).data : x.datos();
    delete data.curso_ref;
    await api('POST', 'api/evaluacion/asignar', { tipo: x.tipo, titulo: x.titulo, data, banco: x.banco || x.clave, empresas: emps });
    toast('Ejercicio asignado'); router();
  };
}

async function agregarAlBanco() {
  const b = modal(`<h2>➕ Agregar al banco de evaluación</h2>
    <p class="muted">Se guarda una copia de este ejercicio con sus datos, sin los cálculos de nadie. Luego aparece en <a href="#/evaluacion">Evaluación</a> para que el jurado lo escoja.</p><div id="err"></div>
    <form id="f"><label class="campo"><span>Nombre del ejercicio</span><input name="titulo" value="${esc(EX.ex.titulo.replace(/^Evaluación · /, ''))}"></label>
    <label class="campo"><span>Nota para el jurado (opcional)</span><input name="descripcion" placeholder="Ej. Nivel medio, 2 departamentos con unidades perdidas"></label>
    <div class="row"><button class="primario">Agregar</button><button type="button" onclick="cerrarModal()">Cancelar</button></div></form>`);
  $('#f', b).onsubmit = async (e) => {
    e.preventDefault();
    const d = formData(e.target);
    try {
      await api('POST', 'api/evaluacion/banco', { tipo: EX.ex.tipo, titulo: d.titulo, descripcion: d.descripcion, data: JSON.parse(JSON.stringify(EX.data)) });
      cerrarModal(); toast('Agregado al banco de evaluación');
    } catch (er) { $('#err', b).innerHTML = `<div class="error">${esc(er.message)}</div>`; }
  };
}

/* Tutorial del instructor: qué hacer en cada sesión y qué hace el aprendiz en cada paso */
const NOMBRE_TIPO = { fabrica: 'Mi Fábrica (sesiones 1 a 3)', procesos: 'Costos por procesos', estandar: 'Costo estándar', abc: 'Costeo ABC', estado: 'Elementos y estado de costos', pedidos: 'Órdenes de trabajo (pedidos)' };
async function tabTutorial(el) {
  let lista = [];
  if (S.ejemplo) { try { lista = (await api('GET', 'api/empresas/' + S.ejemplo)).lista_ejercicios || []; } catch (e) { lista = []; } }
  const abrirLink = (s) => {
    if (!s.ref || s.ref === 'final') return '';
    const e = exDeRef(lista, s.ref);
    return e ? `<button class="mini primario" data-abrir="${e.id}" data-tipo="${e.tipo}" data-paso="${s.paso || ''}">Abrir en la panadería</button>` : '';
  };
  const pasoTxt = (s) => { const r = REF_CURSO[s.ref]; if (!r) return ''; const m = MODULOS[r.tipo]; const p = m && m.pasos.find((x) => x.id === s.paso); return p ? ` → paso <b>${esc(p.titulo)}</b>` : ''; };
  el.innerHTML = `
    <div class="card tutorial-intro"><h2 style="margin-top:0">📗 Cómo se trabaja una clase con la plataforma</h2>
      <ol class="pasos-clase">
        <li><b>Antes de clase:</b> en <a href="#/admin/curso">Curso y sesiones</a> cambie la <b>sesión actual</b>. Los aprendices ven abiertas las sesiones hasta esa.</li>
        <li><b>Explique con la panadería:</b> abra su empresa de ejemplo (Panadería El Buen Trigo) en el ejercicio y paso de la sesión y proyéctela. Abra el desplegable <b>📘 ¿Qué debo hacer en este paso?</b> y léalo con ellos: dice qué hacer, las fórmulas y los números de la panadería.</li>
        <li><b>Muestre lo que ven ellos:</b> con el botón <b>🎓 Ver como aprendiz</b> verá las casillas vacías y sin el resultado del sistema. Usted sí ve el resultado al lado de cada casilla (dice <i>“solo lo ve usted”</i>) para poder revisar.</li>
        <li><b>Los aprendices trabajan su empresa:</b> cada uno entra con su cuenta, abre <b>Plan de clases</b> y presiona <b>Empezar</b> o <b>Abrir</b> en la sesión del día. Llenan los datos de su fábrica y escriben sus cálculos en <b>Tu cálculo</b>. La columna <b>Revisión</b> les dice ✔ Correcto o ✘ Revisa, sin darles el número.</li>
        <li><b>Para hacer las cuentas</b> tienen la <b>🧮 Calculadora</b> (botón abajo a la derecha): hacen la operación y con <i>“Escribir el resultado en la casilla”</i> la pasan a la casilla donde estaban.</li>
        <li><b>Revise quién trabajó:</b> en la página de cada empresa y en cada ejercicio ve quién cuadró (✔ Ana · ○ Beto). El ejercicio queda <b>✔ Completo</b> solo cuando todos los integrantes cuadraron con su propia cuenta.</li>
        <li><b>Al final, si quiere:</b> en la empresa presione <b>👁 Mostrar resultados a esta empresa</b> para que vean los valores correctos y corrijan.</li>
      </ol></div>
    <div class="card"><h2 style="margin-top:0">Sesión por sesión</h2>
      <div class="tabla-scroll"><table class="tutorial-tabla"><thead><tr><th>#</th><th>Tema y avance</th><th>Qué proyectar</th><th>Qué hacen los aprendices</th><th>Para revisar</th></tr></thead><tbody>
      ${PLAN_CURSO.map((s) => { const t = TUTORIAL_SESIONES[s.n] || {}; return `<tr class="${s.n === S.sesion ? 'hoy' : ''}"><td><b>${s.n}</b><br><small class="muted">${esc(s.dia)}</small></td>
        <td><b>${esc(s.tema)}</b><br><small class="muted">Avance: ${esc(s.avance)}</small>${s.ref && REF_CURSO[s.ref] ? `<br><small>Ejercicio: ${esc(REF_CURSO[s.ref].titulo)}${pasoTxt(s)}</small>` : ''}</td>
        <td>${esc(t.proyecte || '')}<div style="margin-top:6px">${abrirLink(s)}</div></td><td>${esc(t.aprendices || '')}</td><td>${esc(t.claves || '')}</td></tr>`; }).join('')}
      </tbody></table></div>
      ${S.ejemplo ? '' : '<p class="muted">Su empresa de ejemplo aún no existe: entre a Inicio y se crea sola.</p>'}</div>
    <div class="card"><h2 style="margin-top:0">Qué hace el aprendiz en cada paso</h2>
      <p class="muted">Es lo mismo que ven los aprendices en el desplegable 📘 de cada paso.</p>
      ${Object.keys(INSTRUCTIVOS).map((tipo) => `<details class="tutorial-modulo"><summary>${esc(NOMBRE_TIPO[tipo] || tipo)}</summary>
        ${(MODULOS[tipo] ? MODULOS[tipo].pasos : []).map((p, i) => INSTRUCTIVOS[tipo][p.id] ? `<h4>Paso ${i + 1}. ${esc(p.titulo)}</h4>${htmlInstructivo(tipo, p.id, true)}` : '').join('')}
      </details>`).join('')}</div>`;
  $$('[data-abrir]', el).forEach((b) => { b.onclick = () => abrirEnPaso(+b.dataset.abrir, b.dataset.tipo, b.dataset.paso); });
}

/* Empresa de ejemplo del docente: se crea en el servidor y luego se llenan los cálculos del instructor
   con los resultados del sistema, para que cada paso aparezca resuelto (✔). */
async function crearEmpresaEjemplo() {
  const base = await (await fetch('static/curso/empresa_ejemplo.json?v=102')).json();
  const r = await api('POST', 'api/admin/empresa_ejemplo', base);
  for (const x of r.nuevos) {
    const ex = await api('GET', 'api/ejercicios/' + x.id);
    const mod = MODULOS[ex.tipo];
    if (!mod) continue;
    const R = mod.calc(ex.data), man = {};
    let tot = 0;
    mod.pasos.forEach((p) => p.claves && p.claves(ex.data, R).forEach((c) => {
      if (c.grupo) return;
      tot++;
      if (isFinite(R[c.key])) man[c.key] = F.input(Math.round(R[c.key] * 100) / 100);
    }));
    await api('PUT', `api/ejercicios/${x.id}/respuestas`, { data: man, correctas: Object.keys(man).length, total: tot });
  }
  return r;
}

/* Ayudantes para que cada módulo arme sus pasos */
const H = {
  num(path, opts = {}) {
    const v = getPath(EX.data, path);
    return `<input class="num ${opts.cls || ''}" data-path="${path}" data-type="num" value="${esc(F.input(v))}" placeholder="${esc(opts.ph || '0')}" inputmode="decimal" ${EX.editable ? '' : 'disabled'}>`;
  },
  txt(path, opts = {}) {
    const v = getPath(EX.data, path);
    return `<input data-path="${path}" data-type="txt" value="${esc(v)}" placeholder="${esc(opts.ph || '')}" ${EX.editable ? '' : 'disabled'}>`;
  },
  area(path, ph) {
    return `<textarea data-path="${path}" data-type="txt" placeholder="${esc(ph || '')}" ${EX.editable ? '' : 'disabled'}>${esc(getPath(EX.data, path))}</textarea>`;
  },
  sel(path, options) {
    const v = getPath(EX.data, path);
    return `<select data-path="${path}" data-type="txt" ${EX.editable ? '' : 'disabled'}>${options.map(([k, t]) => `<option value="${k}" ${String(v) === String(k) ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>`;
  },
  campo(label, control) { return `<label class="campo"><span>${label}</span>${control}</label>`; },
  out(key, kind) { return `<span data-out="${key}" data-kind="${kind || 'num'}"></span>`; },
  live(name, libre) { return `<div data-live="${name}" ${libre ? 'data-libre="1"' : ''}></div>`; },
  add(list, label, tpl) {
    return EX.editable ? `<button class="mini no-imprimir" data-acc="add" data-list="${list}" data-tpl='${esc(JSON.stringify(tpl || {}))}'>+ ${label}</button>` : '';
  },
  del(list, idx, label) {
    return EX.editable ? `<button class="mini peligro no-imprimir" data-acc="del" data-list="${list}" data-idx="${idx}" title="Quitar">${label || '✕'}</button>` : '';
  },
  /* Tabla "Tu cálculo vs. sistema" */
  manual(claves, titulo) {
    if (!claves.length) return '';
    return `<div class="tabla-scroll"><table class="manual">
      <thead><tr><th>${titulo || 'Cálculo'}</th><th class="n">Tu cálculo</th><th class="n">Resultado del sistema${esInstructorViendo() ? '<br><small class="solo-usted">👁 solo lo ve usted</small>' : ''}</th><th>Revisión</th></tr></thead>
      <tbody>${claves.map((c) => c.grupo ? `<tr class="grupo"><td colspan="4">${esc(c.grupo)}</td></tr>` : `
        <tr><td>${c.label}${c.ayuda ? `<br><small class="muted">${c.ayuda}</small>` : ''}</td>
        <td class="n"><input class="num corto" data-manual="${c.key}" value="${esc(EX.manual[c.key] || '')}" placeholder="escribe" inputmode="decimal" ${EX.editable ? '' : 'disabled'}></td>
        <td class="n sys" data-sys="${c.key}" data-kind="${c.kind || 'money'}"></td>
        <td class="chk-celda"><span class="chk" data-chk="${c.key}"></span></td></tr>`).join('')}</tbody></table></div>`;
  },
  /* Versión de solo lectura para el informe */
  manualRO(claves, R) {
    const fil = claves.filter((c) => !c.grupo);
    if (!fil.length) return '';
    return `<table class="manual"><thead><tr><th>Cálculo</th><th class="n">Tu cálculo</th><th class="n">Sistema</th><th>Revisión</th></tr></thead><tbody>
      ${claves.map((c) => {
        if (c.grupo) return `<tr class="grupo"><td colspan="4">${esc(c.grupo)}</td></tr>`;
        const m = EX.manual[c.key];
        const st = estadoClave(c.key, R);
        return `<tr><td>${c.label}</td><td class="n">${vacio(m) ? '<span class="muted">—</span>' : esc(m)}</td>
          <td class="n">${visibleClave(c.key) ? F.any(R[c.key], c.kind || 'money') : '🔒'}</td>
          <td>${st === 'ok' ? '<span class="chk ok">✔ Correcto</span>' : st === 'mal' ? '<span class="chk mal">✘ Revisar</span>' : '<span class="chk vacio">Sin calcular</span>'}</td></tr>`;
      }).join('')}</tbody></table>`;
  },
  tabla(head, filas, opts = {}) {
    return `<div class="tabla-scroll"><table class="${opts.cls || ''}"><thead><tr>${head.map((h, i) => `<th class="${i ? 'n' : ''}">${h}</th>`).join('')}</tr></thead>
      <tbody>${filas.map((f) => {
        if (f.grupo) return `<tr class="grupo"><td colspan="${head.length}">${f.grupo}</td></tr>`;
        const cells = f.c || f;
        return `<tr class="${f.cls || ''}">${cells.map((x, i) => `<td class="${i ? 'n' : ''}">${x}</td>`).join('')}</tr>`;
      }).join('')}</tbody></table></div>`;
  },

  /* Estado de costos en el formato del libro de clase (columna de detalle + columna de totales) */
  estadoLibro(R, o = {}) {
    const M = F.money;
    const fila = (t, det, tot, cls) => ({ cls: cls || '', c: [t, det === '' || det == null ? '' : M(det), tot === '' || tot == null ? '' : M(tot)] });
    const f = [];
    if (o.mat) {
      f.push(fila('Materiales directos – inicial', o.mat.ini, ''));
      f.push(fila('Más: compras netas de materiales', o.mat.compras, ''));
      f.push(fila('Materiales disponibles para usar', o.mat.disp, '', 'sub'));
      f.push(fila('Menos: materiales directos – final', o.mat.fin, ''));
    }
    f.push(fila('Costo de materiales directos usados', '', R['e.mp_usada']));
    f.push(fila('Costo de mano de obra directa', '', R['e.mod']));
    if (o.cifDet && o.cifDet.length) {
      f.push({ grupo: o.cifLabel || 'Costos indirectos de fabricación' });
      o.cifDet.forEach(([t, v]) => f.push(fila('&nbsp;&nbsp;' + t, v, '')));
      f.push(fila('Total costos indirectos de fabricación', '', R['e.cif']));
    } else f.push(fila(o.cifLabel || 'Costos indirectos de fabricación', '', R['e.cif']));
    f.push(fila('Costos de producción del período', '', R['e.costo_prod'], 'sub'));
    f.push(fila('Más: productos en proceso – inicial', '', R['e.inv_ini_pp']));
    f.push(fila('Costo de productos en proceso', '', R['e.costo_en_proceso'], 'sub'));
    f.push(fila(o.ppFinLabel || 'Menos: productos en proceso – final', '', R['e.inv_fin_pp']));
    f.push(fila('Costo de productos terminados', '', R['e.costo_terminados'], 'sub'));
    f.push(fila('Más: productos terminados – inicial', '', R['e.inv_ini_pt']));
    f.push(fila('Costo de productos disponibles para la venta', '', R['e.disponible_venta'], 'sub'));
    f.push(fila(o.ptFinLabel || 'Menos: productos terminados – final', '', R['e.inv_fin_pt']));
    if (o.ajuste) {
      f.push(fila('Costo de ventas sin ajustar', '', o.ajuste.sin, 'sub'));
      f.push(fila(o.ajuste.label, '', Math.abs(o.ajuste.valor || 0)));
      f.push(fila('Costo de ventas ajustado', '', R['e.costo_ventas'], 'total'));
    } else f.push(fila('Costo de ventas', '', R['e.costo_ventas'], 'total'));
    return `<h4 class="titulo-estado">${o.titulo || 'Estado de costos de producción y ventas'}</h4>` + H.tabla(['Concepto', 'Detalle', 'Total'], f, { cls: 'libro' });
  },
  resultadosLibro(R, o = {}) {
    const M = F.money;
    const fila = (t, det, tot, cls) => ({ cls: cls || '', c: [t, det === '' ? '' : M(det), tot === '' ? '' : M(tot)] });
    const f = [];
    if (o.devoluciones) {
      f.push(fila(o.ingresosLabel || 'Ingresos operacionales', R['e.ingresos'], ''));
      f.push(fila('Menos: devoluciones en ventas', R['e.devol_ventas'], ''));
      f.push(fila('Ventas netas', '', R['e.ventas'], 'sub'));
    } else f.push(fila(o.ingresosLabel || 'Ingresos operacionales (ventas netas)', '', R['e.ventas'], 'sub'));
    f.push(fila('Menos: costo de ventas', '', R['e.costo_ventas']));
    f.push(fila('Utilidad bruta', '', R['e.utilidad_bruta'], 'sub'));
    f.push({ grupo: 'Menos: gastos operacionales' });
    f.push(fila('&nbsp;&nbsp;De administración', R['e.gastos_admin'], ''));
    f.push(fila('&nbsp;&nbsp;De ventas', R['e.gastos_ventas'], ''));
    f.push(fila('Total gastos operacionales', '', R['e.gastos']));
    f.push(fila('Utilidad operacional', '', R['e.utilidad_op'], 'total'));
    return `<h4 class="titulo-estado">${o.titulo || 'Estado de resultados'}</h4>` + H.tabla(['Concepto', 'Detalle', 'Total'], f, { cls: 'libro' }) +
      `<p class="muted" style="margin-top:4px">Margen bruto ${F.pct(R['e.margen_bruto'])} · Margen operacional ${F.pct(R['e.margen_op'])}</p>`;
  },
  /* El paso resuelto con los datos del ejemplo de clase (solo lectura) */
  ejemplo(p) {
    const pl = Costos.plantillas[EX.ex.tipo];
    if (!p.ejemplo || !pl || !pl.ejemplo) return '';
    const datos = EX.data, edit = EX.editable, man = EX.manual;
    let html = '';
    try {
      const ej = pl.ejemplo();
      ej.manual = ej.manual || {}; ej.notas = ej.notas || {};
      EX.data = ej; EX.editable = false; EX.manual = {};
      const R = EX.mod.calc(ej);
      const tmp = document.createElement('div');
      tmp.innerHTML = p.ejemplo(ej, R);
      tmp.querySelectorAll('[data-out]').forEach((el) => { el.textContent = F.any(R[el.dataset.out], el.dataset.kind); el.removeAttribute('data-out'); });
      tmp.querySelectorAll('[data-path],[data-manual],[data-acc]').forEach((el) => {
        if (el.dataset.acc) { el.remove(); return; }
        el.removeAttribute('data-path'); el.removeAttribute('data-manual'); el.disabled = true;
      });
      tmp.querySelectorAll('[data-live],[data-chart],[data-sys],[data-chk]').forEach((el) => { ['live', 'chart', 'sys', 'chk'].forEach((a) => el.removeAttribute('data-' + a)); });
      html = tmp.innerHTML;
    } catch (e) { html = `<p class="muted">No se pudo mostrar el ejemplo (${esc(e.message)}).</p>`; }
    finally { EX.data = datos; EX.editable = edit; EX.manual = man; }
    return `<details class="card ejemplo no-imprimir"><summary>📘 Ver este paso resuelto con el ejemplo de clase: <b>${esc(EX.mod.ejemploNombre || 'ejemplo')}</b></summary>
      <p class="muted">Así queda este paso con los datos del ejemplo de clase. Úsenlo como guía; los datos de su empresa van en los cuadros de abajo.</p>
      <div class="ejemplo-cuerpo">${html}</div></details>`;
  },
  kpis(items) { return `<div class="kpis">${items.map(([l, v]) => `<div class="kpi"><div class="l">${l}</div><div class="v">${v}</div></div>`).join('')}</div>`; },
  canvas(name, alta) { return `<div class="grafica ${alta ? 'alta' : ''}"><canvas data-chart="${name}"></canvas></div>`; },
  var(v) {
    if (Math.abs(v) < 0.005) return '<span class="muted">$ 0</span>';
    return v > 0 ? `<span class="desf">${F.money(v)} D</span>` : `<span class="fav">${F.money(-v)} F</span>`;
  },
};

const COLORES = { mp: '#2a78d6', mod: '#eb6834', cif: '#1baf7a', ant: '#6250d6', serie: ['#2a78d6', '#eb6834', '#1baf7a', '#eda100', '#e87ba4', '#008300', '#6250d6', '#e34948'], ok: '#1b7f2a', mal: '#c0362c', gris: '#9aa39c' };
const CH = {
  base(type, labels, datasets, opts = {}) {
    const money = opts.money !== false;
    const fmt = money ? F.money : F.unid;
    return {
      type,
      data: { labels, datasets: datasets.map((d) => ({ borderRadius: type === 'bar' ? 4 : 0, borderSkipped: false, borderWidth: type === 'doughnut' ? 2 : 0, borderColor: '#fff', maxBarThickness: 46, ...d })) },
      options: {
        responsive: true, maintainAspectRatio: false, animation: { duration: 300 },
        indexAxis: opts.horizontal ? 'y' : 'x',
        plugins: {
          legend: { display: datasets.length > 1 || type === 'doughnut', position: 'bottom', labels: { boxWidth: 12, color: '#4f5b54' } },
          title: { display: !!opts.titulo, text: opts.titulo, color: '#1d2a22', font: { size: 13, weight: '600' }, align: 'start' },
          tooltip: { callbacks: { label: (c) => `${c.dataset.label || c.label}: ${fmt(c.raw)}` } },
        },
        scales: type === 'doughnut' ? {} : {
          x: { stacked: !!opts.stacked, grid: { display: !!opts.horizontal, color: '#eef1ee' }, ticks: opts.horizontal ? { color: '#4f5b54', callback: (v) => fmtCorto(v, money) } : { color: '#4f5b54' } },
          y: { stacked: !!opts.stacked, grid: { display: !opts.horizontal, color: '#eef1ee' }, ticks: opts.horizontal ? { color: '#4f5b54' } : { color: '#4f5b54', callback: (v) => fmtCorto(v, money) }, beginAtZero: true },
        },
      },
    };
  },
  bar(labels, datasets, opts) { return CH.base('bar', labels, datasets, opts); },
  dona(labels, values, colors, opts = {}) {
    return CH.base('doughnut', labels, [{ data: values, backgroundColor: colors, label: opts.label || '' }], opts);
  },
};
function fmtCorto(v, money) {
  const a = Math.abs(v), s = money ? '$' : '';
  if (a >= 1e9) return s + nf2.format(v / 1e9).replace(/,00$/, '') + ' mil M';
  if (a >= 1e6) return s + nf2.format(v / 1e6).replace(/,00$/, '') + ' M';
  if (a >= 1e3) return s + nf1.format(v / 1e3) + ' mil';
  return s + F.unid(v);
}

/* v12.4 · tipo (unid/money/num) de cada cálculo de un ejercicio, para la regla de redondeo */
function kindClave(mod, data, R, key) {
  for (const p of mod.pasos) {
    if (!p.claves) continue;
    let ks = []; try { ks = p.claves(data, R) || []; } catch (e) { ks = []; }
    const c = ks.find((x) => x.key === key);
    if (c) return c.kind || 'money';
  }
  return 'money';
}
function claveCorrecta(key, R) {
  const m = EX.manual[key];
  const a = Costos.parseNum(m), b = R[key];
  if (!isFinite(a) || !isFinite(b)) return false;
  return Costos.aceptado(m, key, R, kindClave(EX.mod, EX.data, R, key), () => EX.mod.calc(EX.data));
}
function estadoClave(key, R) {
  if (vacio(EX.manual[key])) return 'vacio';
  return claveCorrecta(key, R) ? 'ok' : 'mal';
}
function esInstructorViendo() { return S.user && S.user.role === 'instructor' && !EX.simulado; }
function avisoModo() {
  if (S.user && S.user.role === 'instructor') {
    return EX.simulado
      ? `<div class="aviso-instructor simulado"><b>🎓 Está viendo el ejercicio como lo ve un aprendiz</b> (${EX.simulado === 'ocultos' ? 'resultados ocultos: solo ✔/✘' : EX.simulado === 'despues' ? 'el resultado aparece después de escribir' : 'resultados visibles: usted ya se los mostró a esta empresa'}). Las casillas aparecen vacías y nada de lo que escriba aquí se guarda. <button class="mini" id="vista-aprendiz">Volver a mi vista de instructor</button></div>`
      : `<div class="aviso-instructor"><b>👁 Vista del instructor:</b> usted ve el <b>resultado del sistema</b> al lado de cada casilla. Los aprendices no lo ven: ellos escriben su cálculo y solo les sale ✔ Correcto o ✘ Revisa (hasta que usted les muestre los resultados). <button class="mini primario" id="vista-aprendiz">🎓 Ver como aprendiz</button></div>`;
  }
  if (EX.soloChk) return '<div class="aviso">🔒 Escribe tus cálculos en la columna <b>Tu cálculo</b>: la columna <b>Revisión</b> te dice si cuadran (✔) o no (✘). El resultado del sistema se verá cuando el instructor lo muestre. Los cuadros del paso aparecen cuando hayas escrito todos tus cálculos. Si no sabes qué hacer, abre <b>📘 ¿Qué debo hacer en este paso?</b></div>';
  if (EX.ocultar) return '<div class="aviso">Modo evaluación: los resultados del sistema aparecen después de que escribas tu propio cálculo.</div>';
  return '';
}
function bindAvisoModo() {
  const b = $('#vista-aprendiz');
  if (!b) return;
  b.onclick = () => {
    if (EX.simulado) {
      EX.simulado = null; EX.manual = EX.manualReal; EX.ocultar = EX.ocultarReal; EX.soloChk = EX.soloChkReal;
    } else {
      EX.manualReal = EX.manual; EX.ocultarReal = EX.ocultar; EX.soloChkReal = EX.soloChk;
      EX.simulado = EX.ex.modo_aprendiz || 'ocultos'; EX.manual = {}; EX.ocultar = EX.simulado !== 'siempre'; EX.soloChk = EX.simulado === 'ocultos';
    }
    $('#aviso-modo').innerHTML = avisoModo(); bindAvisoModo(); renderPaso();
  };
}
function visibleClave(key) { return !EX.soloChk && (!EX.ocultar || !vacio(EX.manual[key])); }

function pasosConInforme() {
  return [...EX.mod.pasos, { id: 'informe', titulo: 'Informe final', informe: true }];
}

async function pageEjercicio(app, id) {
  const ex = await api('GET', 'api/ejercicios/' + id);
  const mod = MODULOS[ex.tipo];
  ex.data.manual = ex.data.manual || {};
  ex.data.notas = ex.data.notas || {};
  let paso = 0;
  try { paso = +(localStorage.getItem('paso_' + id) || 0); } catch (e) { /* sin almacenamiento */ }
  EX = { id, ex, mod, data: ex.data, version: ex.version, editable: ex.puede_editar,
    ocultar: ex.modo_resultados === 'despues' || ex.modo_resultados === 'ocultos', soloChk: ex.modo_resultados === 'ocultos',
    manual: ex.mis_respuestas || {}, avance: ex.avance,
    paso, charts: [], dirty: false, saving: false, cambios: 0, R: {} };
  EX.base = clonar(ex.data);
  if (EX.paso >= pasosConInforme().length) EX.paso = 0;
  setTimeout(sincronizarAvance, 300);
  app.innerHTML = `
    <div class="no-imprimir"><a href="#/empresa/${ex.empresa.id}">← ${esc(ex.empresa.nombre)}</a></div>
    <div class="ejercicio-head">
      <div style="flex:1;min-width:260px">
        <input class="titulo" id="titulo" value="${esc(ex.titulo)}" ${EX.editable ? '' : 'disabled'}>
        <div class="row" style="gap:6px;margin-top:4px"><span class="chip verde">${esc(S.tipos[ex.tipo])}</span>
        <span class="estado-guardado" id="estado">${EX.editable ? 'Los cambios se guardan solos' : 'Solo lectura'}</span></div>
      </div>
      <div class="row no-imprimir">
        ${EX.editable ? '<button id="btn-img">📎 Adjuntar imagen</button><button id="btn-hist">Historial</button>' : ''}
        ${S.user.role === 'instructor' && ex.tipo !== 'fabrica' ? '<button id="btn-banco" title="Para que el jurado lo pueda escoger en Evaluación">➕ Agregar al banco de evaluación</button>' : ''}
        <button id="btn-print">🖨 Imprimir / PDF</button>
      </div>
    </div>
    <div id="aviso-modo" class="no-imprimir">${avisoModo()}</div>
    <div id="avance-equipo" class="no-imprimir"></div>
    <div id="conflicto"></div>
    <div id="nav-sesion" class="nav-sesion no-imprimir"></div>
    <div class="pasos" id="pasos"></div>
    <div id="paso"></div>`;
  bindAvisoModo();
  if ($('#btn-banco')) $('#btn-banco').onclick = agregarAlBanco;
  $('#btn-print').onclick = () => { if (!pasosConInforme()[EX.paso].informe) irPaso(pasosConInforme().length - 1); setTimeout(() => window.print(), 600); };
  if (EX.editable) {
    $('#titulo').oninput = () => cambio('Título');
    $('#btn-hist').onclick = () => {
      const b = modal('<div class="row"><h2 style="margin:0">Historial del ejercicio</h2><span class="spacer"></span><button class="mini" onclick="cerrarModal()">Cerrar</button></div><div id="h"></div>', { ancho: true });
      tabHistorial($('#h', b), { id: ex.empresa.id }, id);
    };
    $('#btn-img').onclick = () => {
      const b = modal(`<h2>Adjuntar imagen a este ejercicio</h2><div id="err"></div>
        <form id="f"><label class="campo"><span>Imagen</span><input type="file" name="archivo" accept="image/*" required></label>
        <label class="campo"><span>Descripción</span><input name="titulo" placeholder="Ej. Cálculo a mano del paso 3"></label>
        <div class="row"><button class="primario">Subir</button><button type="button" onclick="cerrarModal()">Cancelar</button></div></form>`);
      $('#f', b).onsubmit = async (e) => {
        e.preventDefault();
        try {
          const f = e.target.archivo.files[0];
          const r = await subirImagen(ex.empresa.id, f, e.target.titulo.value || f.name, id);
          EX.ex.imagenes.push({ id: r.id, titulo: e.target.titulo.value || f.name });
          cerrarModal(); toast('Imagen adjunta: aparece en el Informe final');
          if (pasosConInforme()[EX.paso].informe) renderPaso();
        } catch (er) { $('#err', b).innerHTML = `<div class="error">${esc(er.message)}</div>`; }
      };
    };
  }
  renderPaso();
  POLL = setInterval(revisarRemoto, 15000);
}

function irPaso(i) {
  EX.paso = i;
  try { localStorage.setItem('paso_' + EX.id, i); } catch (e) { /* nada */ }
  renderPaso();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function renderPasos() {
  const R = EX.R;
  $('#pasos').innerHTML = pasosConInforme().map((p, i) => {
    let prog = '';
    if (!p.informe && p.claves) {
      const ks = p.claves(EX.data, R).filter((c) => !c.grupo);
      if (ks.length) {
        const ok = ks.filter((c) => estadoClave(c.key, R) === 'ok').length;
        prog = `<span class="prog">${ok}/${ks.length} ✔</span>`;
      }
    }
    return `<button data-paso="${i}" class="${i === EX.paso ? 'activo' : ''}"><span class="num">${p.informe ? '★' : i + 1}</span>${esc(p.titulo)} ${prog}</button>`;
  }).join('');
  $$('#pasos [data-paso]').forEach((b) => { b.onclick = () => irPaso(+b.dataset.paso); });
}

function renderPaso() {
  EX.charts.forEach((c) => c.destroy());
  EX.charts = [];
  EX.R = EX.mod.calc(EX.data);
  const p = pasosConInforme()[EX.paso];
  const cont = $('#paso');
  if (p.informe) {
    cont.innerHTML = informe();
  } else {
    cont.innerHTML = `
      ${p.intro ? `<div class="paso-intro">${p.intro}</div>` : ''}
      ${htmlInstructivo(EX.ex.tipo, p.id, false)}
      ${EX.ocultar ? '' : H.ejemplo(p)}
      ${p.render(EX.data, EX.R)}
      <div class="card notas"><h3>Explicación del grupo</h3>
        <p class="muted">Escriban con sus palabras cómo resolvieron este paso. Aparece en el informe final.</p>
        ${H.area('notas.' + p.id, 'Ej. Primero sumamos las unidades que quedaron en proceso…')}</div>
      <div class="row no-imprimir">
        ${EX.paso > 0 ? `<button data-ir="${EX.paso - 1}">← Paso anterior</button>` : ''}<span class="spacer"></span>
        <button class="primario" data-ir="${EX.paso + 1}">${EX.paso + 1 === pasosConInforme().length - 1 ? 'Ver informe final →' : 'Siguiente paso →'}</button>
      </div>`;
  }
  $$('[data-ir]', cont).forEach((b) => { b.onclick = () => irPaso(+b.dataset.ir); });
  if (p.informe) bindGaleria(cont, () => {});
  bindEditor(cont);
  refrescar();
  pintarNavSesion();
}

function bindEditor(cont) {
  const seccion = pasosConInforme()[EX.paso].titulo;
  $$('[data-path]', cont).forEach((el) => {
    const ev = el.tagName === 'SELECT' ? 'change' : 'input';
    el.addEventListener(ev, () => {
      let v = el.value;
      if (el.dataset.type === 'num') { const x = Costos.parseNum(v); v = vacio(v) ? '' : (isFinite(x) ? x : v); }
      setPath(EX.data, el.dataset.path, v);
      if (el.tagName === 'SELECT' && el.dataset.rerender !== '0') { cambio(seccion); renderPaso(); return; }
      cambio(seccion); refrescar();
    });
    if (el.dataset.type === 'num') el.addEventListener('blur', () => { const v = getPath(EX.data, el.dataset.path); if (typeof v === 'number') el.value = F.input(v); });
  });
  $$('[data-manual]', cont).forEach((el) => {
    el.addEventListener('input', () => { EX.manual[el.dataset.manual] = el.value; cambioResp(); refrescar(); });
  });
  $$('[data-acc]', cont).forEach((b) => {
    b.onclick = () => {
      const list = b.dataset.list;
      let arr = getPath(EX.data, list);
      if (!Array.isArray(arr)) { arr = []; setPath(EX.data, list, arr); }
      if (b.dataset.acc === 'add') {
        arr.push(JSON.parse(b.dataset.tpl || '{}'));
        if (EX.mod.onAdd) EX.mod.onAdd(list, arr.length - 1, EX.data);
      } else {
        if (!confirmar('¿Quitar esta fila?')) return;
        const idx = +b.dataset.idx;
        arr.splice(idx, 1);
        if (EX.mod.onDel) EX.mod.onDel(list, idx, EX.data);
      }
      cambio(seccion); renderPaso();
    };
  });
}

function refrescar() {
  const R = EX.R = EX.mod.calc(EX.data);
  const cont = $('#paso');
  $$('[data-out]', cont).forEach((el) => { el.textContent = F.any(R[el.dataset.out], el.dataset.kind); });
  $$('[data-sys]', cont).forEach((el) => {
    const k = el.dataset.sys;
    el.innerHTML = visibleClave(k) ? esc(F.any(R[k], el.dataset.kind)) : `<span class="muted">${EX.soloChk ? '🔒 oculto' : '🔒 escribe el tuyo'}</span>`;
  });
  $$('[data-chk]', cont).forEach((el) => {
    const st = estadoClave(el.dataset.chk, R);
    el.className = 'chk ' + st;
    el.textContent = st === 'ok' ? '✔ Correcto' : st === 'mal' ? '✘ Revisa' : '—';
  });
  const p = pasosConInforme()[EX.paso];
  const faltan = EX.ocultar && !p.informe && p.claves ? p.claves(EX.data, R).filter((c) => !c.grupo && vacio(EX.manual[c.key])).length : 0;
  const faltanTodo = EX.ocultar && p.informe ? EX.mod.pasos.reduce((s, q) => s + (q.claves ? q.claves(EX.data, R).filter((c) => !c.grupo && vacio(EX.manual[c.key])).length : 0), 0) : 0;
  EX.charts.forEach((c) => c.destroy());
  EX.charts = [];
  $$('[data-live]', cont).forEach((el) => {
    const name = el.dataset.live;
    if (!el.dataset.libre && (faltan || faltanTodo)) {
      el.innerHTML = `<div class="bloqueado">🔒 Completa tus cálculos (${faltan || faltanTodo} pendientes) para ver los cuadros y las gráficas del sistema.</div>`;
      return;
    }
    try { el.innerHTML = EX.mod.live[name](EX.data, R); } catch (e) { el.innerHTML = `<div class="aviso">No se pudo calcular: revisa los datos (${esc(e.message)})</div>`; }
  });
  $$('canvas[data-chart]', cont).forEach((cv) => {
    const fn = EX.mod.charts && EX.mod.charts[cv.dataset.chart];
    if (!fn || typeof Chart === 'undefined') return;
    try { EX.charts.push(new Chart(cv, fn(EX.data, R))); } catch (e) { console.error(e); }
  });
  renderPasos();
}

function informe() {
  const R = EX.R, ex = EX.ex, d = EX.data;
  const hoy = new Date().toLocaleDateString('es-CO', { day: '2-digit', month: 'long', year: 'numeric' });
  return `
    <div class="card informe-seccion">
      <h2>${esc($('#titulo') ? $('#titulo').value : ex.titulo)}</h2>
      <p><b>Empresa:</b> ${esc(ex.empresa.nombre)}${ex.empresa.grupo ? ' · ' + esc(ex.empresa.grupo) : ''}${ex.empresa.producto ? ' · ' + esc(ex.empresa.producto) : ''}<br>
      <b>Sistema de costeo:</b> ${esc(S.tipos[ex.tipo])}<br>
      <b>Integrantes:</b> ${esc((ex.integrantes || []).join(', ') || '—')}<br>
      <b>Fecha:</b> ${hoy}</p>
      ${(d.general && d.general.enunciado) ? `<p><b>Enunciado:</b> ${esc(d.general.enunciado)}</p>` : ''}
      <div class="row no-imprimir"><button class="primario" onclick="window.print()">🖨 Imprimir o guardar como PDF</button>
      <span class="muted">En la ventana de impresión elige “Guardar como PDF”.</span></div>
    </div>
    ${EX.mod.pasos.map((p, i) => `
      <div class="card informe-seccion">
        <h3>Paso ${i + 1}. ${esc(p.titulo)}</h3>
        ${p.resumen ? p.resumen(d, R) : ''}
        ${p.claves ? H.manualRO(p.claves(d, R), R) : ''}
        ${d.notas[p.id] ? `<p style="margin-top:10px"><b>Explicación del grupo:</b><br>${esc(d.notas[p.id]).replace(/\n/g, '<br>')}</p>` : ''}
      </div>`).join('')}
    ${EX.avance ? `<div class="card informe-seccion"><h3>Trabajo de cada integrante</h3>${htmlAvance(EX.avance, true)}</div>` : ''}
    <div class="card informe-seccion"><h3>Resultados y gráficas</h3>${H.live('informe')}</div>
    <div class="card informe-seccion"><h3>Imágenes del ejercicio</h3>${htmlGaleria(ex.imagenes || [], false)}</div>`;
}

/* ------------------------------------------------------------------ cálculos propios de cada integrante */
function conteoClaves(manual, R) {
  const man = manual || {};
  let ok = 0, tot = 0;
  EX.mod.pasos.forEach((p) => {
    if (!p.claves) return;
    p.claves(EX.data, R).forEach((c) => {
      if (c.grupo) return;
      tot++;
      const a = Costos.parseNum(man[c.key]), b = R[c.key];
      if (!vacio(man[c.key]) && Costos.aceptado(man[c.key], c.key, R, c.kind || 'money', () => EX.mod.calc(EX.data))) ok++;
    });
  });
  return [ok, tot];
}
function cambioResp() {
  if (!EX || !EX.editable || EX.simulado) return;
  EX.respDirty = true;
  $('#estado').textContent = 'Guardando tus cálculos…';
  clearTimeout(EX.tr);
  EX.tr = setTimeout(guardarRespuestas, 900);
}
async function guardarRespuestas(silencio) {
  const ex = EX;
  if (!ex || !ex.editable) return;
  clearTimeout(ex.tr);
  ex.respDirty = false;
  const [ok, tot] = conteoClaves(ex.manual, ex.mod.calc(ex.data));
  try {
    const r = await api('PUT', `api/ejercicios/${ex.id}/respuestas`, { data: ex.manual, correctas: ok, total: tot });
    ex.avance = r.avance;
    if (EX === ex) {
      pintarAvance();
      if (!silencio) $('#estado').textContent = 'Tus cálculos se guardaron ✓ ' + new Date().toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit' });
    }
  } catch (e) { if (EX === ex && !silencio) $('#estado').textContent = '⚠ No se pudieron guardar tus cálculos: ' + e.message; }
}
/* Recalcula el avance con los datos actuales (los datos pueden cambiar después de que alguien cuadró) */
async function sincronizarAvance() {
  if (!EX || !EX.editable || !EX.avance) return;
  const R = EX.mod.calc(EX.data);
  if (S.user.role === 'instructor') {
    const conteos = {};
    let cambio = false;
    EX.avance.integrantes.forEach((m) => {
      if (!m.respuestas) return;
      const [ok, tot] = conteoClaves(m.respuestas, R);
      if (ok !== m.correctas || tot !== m.total) { conteos[m.id] = [ok, tot]; m.correctas = ok; m.total = tot; m.cuadro = !!tot && ok >= tot; cambio = true; }
    });
    EX.avance.cuadraron = EX.avance.integrantes.filter((m) => m.cuadro).length;
    EX.avance.completo = EX.avance.integrantes.length > 0 && EX.avance.integrantes.every((m) => m.cuadro);
    if (cambio) { try { await api('PUT', `api/ejercicios/${EX.id}/conteos`, { conteos }); } catch (e) { /* nada */ } }
    pintarAvance();
  } else {
    const yo = EX.avance.integrantes.find((m) => m.id === S.user.id);
    const [ok, tot] = conteoClaves(EX.manual, R);
    if (yo && (yo.correctas !== ok || yo.total !== tot) && Object.keys(EX.manual).length) await guardarRespuestas(true);
    else pintarAvance();
  }
}
function pintarAvance() {
  const el = $('#avance-equipo');
  if (!el || !EX || !EX.avance) return;
  el.innerHTML = htmlAvance(EX.avance, true);
}
function htmlAvance(av, grande) {
  if (!av || !av.integrantes.length) return grande ? '<div class="avance-equipo"><span class="muted">Cuando los aprendices se unan a la empresa, aquí se ve quién cuadró sus cálculos.</span></div>' : '';
  const n = av.integrantes.length;
  const chips = av.integrantes.map((m) => `<span class="chip ${m.cuadro ? 'ok' : 'falta'}" title="${m.correctas} de ${m.total || '?'} cálculos correctos">${m.cuadro ? '✔' : '○'} ${esc(m.nombre.split(' ')[0])}${grande ? ` <small>${m.correctas}/${m.total || '–'}</small>` : ''}</span>`).join('');
  const tit = av.completo ? '<b class="cuadra">✔ Ejercicio completo: todos los integrantes cuadraron</b>' : `<b>${av.cuadraron} de ${n} integrantes cuadraron</b>`;
  if (!grande) return `<div class="avance-mini">${av.completo ? '<span class="chip ok">✔ Completo</span>' : `<span class="chip falta">${av.cuadraron}/${n} cuadraron</span>`}</div>`;
  return `<div class="avance-equipo"><div class="row">${tit}<span class="muted">El ejercicio queda completo cuando cada integrante, con su propia cuenta, cuadra todos sus cálculos.</span></div>
    <div class="row" style="gap:6px;margin-top:6px">${chips}</div></div>`;
}

function cambio(seccion) {
  if (!EX || !EX.editable) return;
  EX.dirty = true; EX.cambios++; (EX.secciones = EX.secciones || new Set()).add(seccion);
  $('#estado').textContent = 'Guardando…';
  clearTimeout(EX.t);
  EX.t = setTimeout(guardarEjercicio, 1200);
}

async function guardarEjercicio() {
  if (!EX || !EX.dirty) return;
  if (EX.saving) { EX.otra = true; return; }
  const ex = EX;
  clearTimeout(ex.t);
  ex.saving = true;
  const c = ex.cambios;
  const secs = Array.from(ex.secciones || []); ex.secciones = new Set();
  const enviado = clonar(ex.data);
  try {
    const r = await api('PUT', 'api/ejercicios/' + ex.id, { data: enviado, base: ex.base, version: ex.version, titulo: $('#titulo') ? $('#titulo').value : ex.ex.titulo, seccion: secs.join(' · ') });
    ex.version = r.version;
    if (r.fusion && r.data) {
      // otro compañero guardó al mismo tiempo: el servidor unió los cambios de los dos (nada se pierde)
      const local = unirCambios(enviado, ex.data, r.data);
      ex.base = clonar(r.data);
      const distinto = JSON.stringify(local) !== JSON.stringify(ex.data);
      ex.data = local; ex.data.manual = ex.data.manual || {}; ex.data.notas = ex.data.notas || {};
      if (distinto && EX === ex) repintarConservandoFoco();
    } else ex.base = enviado;
    if (ex.cambios === c) ex.dirty = false;
    const est = $('#estado');
    if (est && EX === ex) est.textContent = 'Guardado ✓ ' + new Date().toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit' });
  } catch (e) {
    if (e.status === 409) {
      ex.dirty = false;
      if (EX === ex) $('#conflicto').innerHTML = `<div class="error">${esc(e.message)} Tus últimos cambios no se guardaron. <button class="mini" onclick="router()">Recargar</button></div>`;
    } else if (EX === ex) { $('#estado').textContent = '⚠ No se pudo guardar: ' + e.message; }
  } finally {
    ex.saving = false;
    if (ex.otra || (ex.dirty && ex.cambios !== c)) { ex.otra = false; if (EX === ex) ex.t = setTimeout(guardarEjercicio, 400); }
  }
}

function clonar(x) { return x === undefined ? undefined : JSON.parse(JSON.stringify(x)); }
const FALTA_ = { falta: true };
/* Une a 3 vías (igual que unir_cambios en app.py): lo que yo cambié respecto a la base gana; lo demás queda como lo dejó el otro. */
function unirCambios(base, mio, otro) {
  const ig = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  if (ig(mio, base)) return otro;
  if (otro === FALTA_ || ig(otro, base)) return mio;
  if (mio === FALTA_) return otro;
  const obj = (v) => v && typeof v === 'object' && !Array.isArray(v) && v !== FALTA_;
  if (obj(mio) && obj(otro)) {
    const b = obj(base) ? base : {};
    const out = {};
    [...Object.keys(otro), ...Object.keys(mio).filter((k) => !(k in otro))].forEach((k) => {
      const v = unirCambios(k in b ? b[k] : FALTA_, k in mio ? mio[k] : FALTA_, k in otro ? otro[k] : FALTA_);
      if (v !== FALTA_) out[k] = v;
    });
    return out;
  }
  if (Array.isArray(mio) && Array.isArray(otro) && Array.isArray(base) && mio.length === otro.length && otro.length === base.length) return mio.map((x, i) => unirCambios(base[i], x, otro[i]));
  return mio;
}
/* Vuelve a pintar el paso sin sacar al aprendiz de la casilla donde está escribiendo. */
function repintarConservandoFoco() {
  const a = document.activeElement;
  const sel = a && a.dataset ? (a.dataset.path ? `[data-path="${CSS.escape(a.dataset.path)}"]` : a.dataset.manual ? `[data-manual="${CSS.escape(a.dataset.manual)}"]` : '') : '';
  const pos = sel && typeof a.selectionStart === 'number' ? [a.selectionStart, a.selectionEnd] : null;
  const val = sel ? a.value : null;
  renderPaso();
  if (!sel) return;
  const b = document.querySelector('#paso ' + sel);
  if (!b) return;
  b.value = val; b.focus();
  if (pos) { try { b.setSelectionRange(pos[0], pos[1]); } catch (e) { /* nada */ } }
}

async function revisarRemoto() {
  if (!EX || EX.dirty || EX.saving || document.hidden) return;
  const act = document.activeElement;
  if (act && $('#app').contains(act) && /INPUT|TEXTAREA|SELECT/.test(act.tagName)) return;
  try {
    const ex = await api('GET', 'api/ejercicios/' + EX.id);
    if (!EX || ex.version <= EX.version || EX.dirty) return;
    ex.data.manual = ex.data.manual || {}; ex.data.notas = ex.data.notas || {};
    EX.data = ex.data; EX.base = clonar(ex.data); EX.version = ex.version; EX.ex.imagenes = ex.imagenes;
    if ($('#titulo')) $('#titulo').value = ex.titulo;
    renderPaso();
    toast(`${ex.actualizado_por || 'Un compañero'} actualizó el ejercicio`);
  } catch (e) { /* silencio */ }
}

window.addEventListener('beforeunload', (e) => {
  if (EX && EX.respDirty) guardarRespuestas(true);
  if (EX && EX.dirty) {
    navigator.sendBeacon && guardarEjercicio();
    e.preventDefault(); e.returnValue = '';
  }
});

async function iniciar() {
  try {
    const st = await api('GET', 'api/estado');
    S.user = st.usuario; S.ejemplo = st.ejemplo; S.tipos = st.tipos; S.sesion = st.sesion || 1; S.conciliacion = !!st.conciliacion; S.instalado = st.instalado; S.registro = st.registro;
  } catch (e) { /* servidor no disponible */ }
  window.addEventListener('hashchange', router);
  router();
}
window.addEventListener('load', iniciar);

/* ------------------------------------------------------------------ modo corrección del instructor */
function pintarBandaCorreccion() {
  let b = document.getElementById('banda-corr');
  const c = S.user && S.user.corrige;
  if (!c) { if (b) b.remove(); return; }
  if (!b) { b = document.createElement('div'); b.id = 'banda-corr'; b.className = 'banda-corr no-imprimir'; const m = $('#app'); m.parentNode.insertBefore(b, m); }
  b.innerHTML = `<span>✏️ <b>Modo corrección.</b> Está dentro de la cuenta de <b>${esc(S.user.nombre)}</b> y ve lo mismo que el aprendiz, con los resultados del sistema a la vista. Lo que cambie (cálculos, datos, ejercicios) queda en su cuenta.</span>
    <button class="primario" id="btn-volver-corr">← Volver a mi cuenta de instructor</button>`;
  $('#btn-volver-corr').onclick = volverDeCorreccion;
}
async function entrarComo(uid) {
  try {
    if (EX && EX.dirty) await guardarEjercicio();
    if (EX && EX.respDirty) await guardarRespuestas(true);
    const r = await api('POST', 'api/admin/entrar_como/' + uid);
    const st = await api('GET', 'api/estado');
    S.user = st.usuario;
    EX = null;
    location.hash = '#/empresa/' + r.company_id;
    if (location.hash === '#/empresa/' + r.company_id) router();
    toast('Ahora está en la cuenta de ' + r.nombre);
  } catch (e) { toast(e.message); }
}
async function volverDeCorreccion() {
  try {
    if (EX && EX.dirty) await guardarEjercicio();
    if (EX && EX.respDirty) await guardarRespuestas(true);
    const r = await api('POST', 'api/corregir/salir');
    const st = await api('GET', 'api/estado');
    S.user = st.usuario; S.ejemplo = st.ejemplo;
    EX = null;
    location.hash = r.company_id && r.aprendiz ? `#/revision/${r.company_id}/${r.aprendiz}` : '#/';
    toast('Volvió a su cuenta de instructor');
  } catch (e) { toast(e.message); }
}
document.addEventListener('click', (ev) => {
  const b = ev.target.closest('[data-como]');
  if (!b) return;
  ev.preventDefault(); ev.stopPropagation();
  entrarComo(b.dataset.como);
});

// clave visible (solo instructor): celda con la clave actual del aprendiz, oculta hasta oprimir 👁
const celdaClaveVer = (cv, id, cls) => cv[id] ? `<td style="white-space:nowrap"><code data-cv="${esc(cv[id])}">••••••</code> <button class="${cls}" data-ojo title="Ver u ocultar la clave">👁</button></td>`
  : `<td class="muted" title="Las claves de antes están cifradas. Se verá apenas el aprendiz vuelva a entrar o cuando usted le ponga una clave nueva.">Se verá cuando vuelva a entrar</td>`;
function activarOjos() {
  const ver = (c, si) => { c.textContent = si ? c.dataset.cv : "••••••"; c.dataset.vis = si ? "1" : ""; };
  document.querySelectorAll("[data-ojo]").forEach((b) => b.onclick = () => { const c = b.parentElement.querySelector("[data-cv]"); ver(c, !c.dataset.vis); });
  document.querySelectorAll("[data-ojotodos]").forEach((b) => b.onclick = () => { const cs = [...document.querySelectorAll("[data-cv]")]; const si = cs.some((c) => !c.dataset.vis); cs.forEach((c) => ver(c, si)); });
}

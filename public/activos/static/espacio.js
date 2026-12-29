/* Espacio del instructor (Activos I y II) · 2026-11-29.
   Pedido de JOSE DAVID: que el inicio del instructor se parezca al «Espacio Contador» (menú lateral simple, saludo,
   lista de empresas con buscador y filtro, y solo el botón para entrar; sin datos internos de cada empresa).
   - #/empresas            → Inicio del instructor (sus empresas + «Hoy en clase»).
   - #/empresas/aprendices → Mis aprendices (buscar, cambiar de empresa, revisar, entrar como el aprendiz).
   - #/empresas/configurar → lo que antes estaba arriba de las empresas (fichas, asientos, borrador, marca de agua,
                             empresa de ejemplo, respaldo).
   Solo usa las rutas que ya existían en el servidor. No cambia nada del sistema contable.
   Se carga DE ÚLTIMO en index.html. Para volver atrás: quitar esa línea. */
'use strict';
(function () {
  if (typeof marco !== 'function' || typeof RUTAS !== 'object' || !RUTAS.empresas) return;
  const A1 = (window.TALLER !== "activos2");
  const ORIG = RUTAS.empresas;            // la página vieja (ya envuelta por panel.js: saca al instructor de la empresa)
  const q = (s, r) => (r || document).querySelector(s);
  const qq = (s, r) => [...(r || document).querySelectorAll(s)];
  const h = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const yo = () => esInstr() && !(typeof corrigiendo === 'function' && corrigiendo());
  const sub = () => location.hash.replace(/^#\/?/, '').split('/');
  const E = { filtro: 'todas', pag: 0, buscar: '', aula: null };
  const POR_PAG = 10;
  const SV = (p) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${p}</svg>`;
  const IC = {
    entrar: SV('<path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4M10 17l5-5-5-5M15 12H3"/>'),
    puntos: SV('<circle cx="12" cy="5" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="12" cy="19" r="1"/>'),
    filtro: SV('<path d="M22 3H2l8 9.5V19l4 2v-8.5z"/>'),
    lupa: SV('<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/>'),
    tareas: SV('<path d="M9 11l3 3 8-8"/><path d="M20 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/>'),
    aprend: SV('<circle cx="9" cy="8" r="3.5"/><path d="M2 20c0-3.5 3-6 7-6s7 2.5 7 6"/><path d="M16 4a3.5 3.5 0 0 1 0 7M18 14c2.3.6 4 2.8 4 6"/>'),
    revisar: SV('<path d="M9 11l3 3 8-8"/><path d="M4 6h5M4 12h3M4 18h9"/>'),
    ejer: SV('<path d="M9 3h6M10 3v6L4.5 18.5A1.6 1.6 0 0 0 6 21h12a1.6 1.6 0 0 0 1.5-2.5L14 9V3"/><path d="M7 15h10"/>'),
    notas: SV('<circle cx="12" cy="9" r="6"/><path d="M8.5 14L7 22l5-3 5 3-1.5-8"/>'),
    calc: SV('<rect x="5" y="2" width="14" height="20" rx="2"/><path d="M8 6h8M8 11h.01M12 11h.01M16 11h.01M8 15h.01M12 15h.01M16 15h.01M8 18h.01M12 18h.01M16 18h.01"/>'),
    caja: SV('<path d="M12 3v18M17 7H9.5a3 3 0 0 0 0 6h5a3 3 0 0 1 0 6H6"/>'),
    config: SV('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>'),
    inicio: SV('<path d="M3 11l9-8 9 8v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>'),
    conc: SV('<path d="M3 10l9-6 9 6M5 10v8M9 10v8M15 10v8M19 10v8M3 20h18"/>'),
  };

  // ------------------------------------------------------------------ estilos
  if (!q('#css-espacio')) {
    const st = document.createElement('style');
    st.id = 'css-espacio';
    st.textContent = `
.au-talleres{display:none!important}
.ei{max-width:1120px;margin:0 auto}
.ei-cab{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap;margin:4px 0 18px}
.ei-cab h1{margin:0 0 4px;font-size:24px}.ei-cab .sub{margin:0}
.ei-cols{display:grid;grid-template-columns:minmax(0,1fr) 290px;gap:22px;align-items:start}
@media (max-width:900px){.ei-cols{grid-template-columns:1fr}}
.ei h3.ei-t{margin:0 0 10px;font-size:16px}
.ei-caja{background:#fff;border:1px solid var(--borde);border-radius:12px;box-shadow:var(--sombra);overflow:visible}
.ei-herr{display:flex;gap:10px;align-items:center;padding:12px;flex-wrap:wrap}
.ei-bus{position:relative;flex:0 1 300px}.ei-bus svg{position:absolute;left:10px;top:50%;width:16px;height:16px;transform:translateY(-50%);color:var(--suave)}
.ei-bus input{padding-left:34px;margin:0}
.ei-fil{position:relative}
.ei-bt{display:inline-flex;align-items:center;gap:6px;background:#fff;border:1px solid var(--borde);border-radius:8px;padding:8px 12px;cursor:pointer;font:inherit;color:var(--texto);font-weight:600}
.ei-bt svg{width:15px;height:15px}.ei-bt:hover{background:var(--fondo)}
.ei-bt.on{border-color:var(--verde);color:var(--verde-o);background:var(--verde-c)}
.ei-menu{position:absolute;z-index:30;top:calc(100% + 4px);left:0;background:#fff;border:1px solid var(--borde);border-radius:10px;box-shadow:0 8px 24px rgba(0,0,0,.12);min-width:210px;padding:6px;display:none}
.ei-menu.der{left:auto;right:0}.ei-menu.abre{display:block}
.ei-menu button,.ei-menu a{display:flex;width:100%;gap:8px;align-items:center;text-align:left;background:none;border:0;padding:8px 10px;border-radius:7px;cursor:pointer;font:inherit;color:var(--texto);text-decoration:none;font-size:14px}
.ei-menu button:hover,.ei-menu a:hover{background:var(--fondo)}.ei-menu .sel{color:var(--verde-o);font-weight:700}
.ei-tab{width:100%;border-collapse:collapse}
.ei-tab th{background:#f7f9fa;font-size:12.5px;font-weight:600;color:var(--suave);text-align:left;padding:10px 16px;border-top:1px solid var(--borde);border-bottom:1px solid var(--borde);text-transform:none;letter-spacing:0}
.ei-tab td{padding:12px 16px;border-bottom:1px solid #eef1f3;vertical-align:middle}
.ei-tab tr:hover td{background:#fafcfc}
.ei-nom{font-weight:700;text-transform:uppercase;max-width:340px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ei-nit{font-size:12.5px;color:var(--suave);margin-top:2px;display:flex;gap:6px;align-items:center}
.ei-av{display:flex;align-items:center}
.ei-av span{width:26px;height:26px;border-radius:50%;background:var(--verde-c);color:var(--verde-o);border:2px solid #fff;font-size:10.5px;font-weight:700;display:grid;place-items:center;margin-left:-6px}
.ei-av span:first-child{margin-left:0}.ei-av small{margin-left:8px;color:var(--suave)}
.ei-acc{display:flex;gap:4px;justify-content:flex-end;align-items:center}
.ei-ic{width:34px;height:34px;border-radius:8px;border:0;background:none;display:grid;place-items:center;cursor:pointer;color:var(--texto);position:relative}
.ei-ic svg{width:18px;height:18px}.ei-ic:hover{background:var(--verde-c);color:var(--verde-o)}
.ei-ent{display:inline-flex;align-items:center;gap:6px;border:1px solid var(--verde);background:#fff;color:var(--verde-o);border-radius:8px;padding:6px 12px;font:inherit;font-weight:600;cursor:pointer}.ei-ent svg{width:16px;height:16px}.ei-ent:hover{background:var(--verde);color:#fff}
.ei-lib{display:flex;gap:12px;align-items:flex-start;padding:10px 0;border-bottom:1px solid #eef1f3}.ei-lib>span{font-size:22px;line-height:1}.ei-lib div{flex:1;min-width:0}
.ei-pie{display:flex;justify-content:flex-end;align-items:center;gap:6px;padding:12px 16px;color:var(--suave);font-size:14px}
.ei-pie button{border:0;background:none;cursor:pointer;font-size:18px;color:var(--texto);padding:2px 8px;border-radius:6px}
.ei-pie button:disabled{color:#c8d0d6;cursor:default}
.ei-vacio{padding:34px 16px;text-align:center;color:var(--suave)}
.ei-hoy{padding:16px;min-height:280px;display:flex;flex-direction:column}
.ei-fecha{font-size:13px;color:var(--suave);margin-bottom:12px}
.ei-pend a{display:flex;justify-content:space-between;gap:8px;align-items:center;padding:10px 0;border-bottom:1px solid #eef1f3;color:var(--texto);text-decoration:none;font-size:14px}
.ei-pend a:hover{color:var(--verde-o)}.ei-pend b{min-width:26px;text-align:center;border-radius:20px;padding:2px 8px;font-size:12.5px;background:var(--ambar-c);color:var(--ambar)}
.ei-pend b.r{background:var(--rojo-c);color:var(--rojo)}
.ei-dia{margin:auto 0;text-align:center;padding:20px 6px}.ei-dia b{display:block;font-size:17px;margin-bottom:6px}.ei-dia p{margin:0 0 14px;color:var(--suave);font-size:13.5px}
.ei-res{display:flex;gap:16px;flex-wrap:wrap;font-size:13px;color:var(--suave);margin-top:auto;padding-top:12px;border-top:1px solid #eef1f3}
.ei-res b{color:var(--texto);font-size:15px}
.ei-cod{font-size:34px;font-weight:800;letter-spacing:.25em;text-align:center;padding:14px;background:var(--verde-c);color:var(--verde-o);border-radius:10px;margin:10px 0}
.ei-q{width:26px;height:26px;border-radius:50%;border:1px solid var(--borde);background:#fff;color:var(--verde-o);font-weight:800;cursor:pointer;margin-left:-4px;flex-shrink:0}.ei-q:hover{background:var(--verde-c)}
.ei-tabs{display:flex;gap:4px;flex-wrap:wrap;border-bottom:2px solid var(--borde);margin:14px 0 12px;position:sticky;top:0;z-index:5;background:var(--fondo);padding-top:4px}
.ei-tabs button{border:0;background:none;padding:10px 14px;font:inherit;font-weight:600;color:var(--suave);cursor:pointer;border-bottom:3px solid transparent;margin-bottom:-2px;border-radius:8px 8px 0 0}
.ei-tabs button:hover{color:var(--texto);background:#fff}.ei-tabs button.act{color:var(--verde-o);border-bottom-color:var(--verde);background:#fff}
.ei-tabs button span{font-size:12px;background:var(--fondo);border-radius:20px;padding:1px 7px;margin-left:4px;color:var(--suave)}.ei-tabs button span.n{background:var(--rojo-c);color:var(--rojo)}
.ei-oculto{display:none!important}
.cr-emp.ei-emp{cursor:pointer;user-select:none;border-radius:6px;padding:6px 8px;margin-top:4px}.cr-emp.ei-emp:hover{background:var(--fondo)}.cr-emp.ei-emp small{color:var(--suave);font-weight:400;margin-left:4px}.ei-chev{display:inline-block;width:12px;color:var(--suave)}
@media print{.ei-oculto{display:block!important}.ei-tabs,.ei-mas{display:none!important}}
.ei-libsel{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin:8px 0}.ei-libsel span{font-weight:700;font-size:14px}.ei-libsel select{width:auto;min-width:300px;max-width:100%;margin:0}
.ei-mas{display:inline-block}.ei-mas .ei-menu{min-width:240px}.ei-mi{display:flex!important;width:100%;gap:8px;align-items:center;text-align:left;background:none!important;border:0!important;padding:8px 10px;border-radius:7px;cursor:pointer;font:inherit;color:var(--texto)!important;text-decoration:none;font-size:14px;font-weight:400}
.ei-mi:hover{background:var(--fondo)!important}
.ei-det{margin-top:8px;border:1px solid var(--borde);border-radius:10px;padding:8px 12px;background:#fafbfc}.ei-det summary{cursor:pointer;font-weight:600}.ei-det .me-lim{margin-top:8px}
.nav .ei-sep{height:1px;background:var(--borde);margin:8px 10px}
.nav .ei-badge{margin-left:auto;background:var(--ambar-c);color:var(--ambar);border-radius:20px;padding:0 7px;font-size:11.5px;font-weight:700}
.ei-nombres{display:flex;flex-wrap:wrap;gap:4px;max-width:420px}.ei-nombres span{background:#eef6f4;color:#18594d;border-radius:12px;padding:2px 9px;font-size:12.5px;font-weight:600}.ei-nombres span.hit{background:#ffe58a;color:#5a4500}
@media (max-width:640px){.ei-tab .ei-col-ap{display:none}.ei-nom{max-width:190px}}
`;
    document.head.appendChild(st);
  }

  // ------------------------------------------------------------------ datos
  async function aulaEstado() {
    try { E.aula = await (await fetch('api/aula/estado', { credentials: 'same-origin' })).json(); } catch (e) { E.aula = E.aula || {}; }
    return E.aula || {};
  }
  async function salirDeEmpresa() {
    if (S.estado.empresa || S.estado.practica) {
      await api('instructor/salir', { body: {} });
      S.estado = await (await fetch('api/estado')).json();
      S.m = null;
    }
  }
  const iniciales = (n) => String(n || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((x) => x[0].toUpperCase()).join('');
  const saludo = () => { const x = new Date().getHours(); return x < 12 ? 'Buenos días' : x < 19 ? 'Buenas tardes' : 'Buenas noches'; };
  const hoyLargo = () => { const s = new Date().toLocaleDateString('es-CO', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }); return s[0].toUpperCase() + s.slice(1); };

  // ------------------------------------------------------------------ menú lateral del instructor (fuera de una empresa)
  const menuAntes = menu;
  menu = function () {
    try {
      if (!S.estado || !S.estado.usuario || !yo() || S.estado.empresa) return menuAntes();
      const a = E.aula || {};
      const nT = (a.entregas_nuevas || 0) + (S.estado.dev_revisar || 0);
      const it = (href, ic, t, x = '', dh) => `<a href="${href}"${dh !== undefined ? ` data-h="${dh}"` : ''}>${ic}<span class="nt">${t}</span>${x}</a>`;
      return [
        S.estado.ficha && A1 ? `<div class="nemp" title="Ficha">${h(S.estado.ficha.nombre)}</div>` : '',
        it('#/empresas', IC.inicio, 'Inicio', '', 'empresas'),
        it('#/aula', IC.tareas, 'Tareas del instructor', nT ? `<span class="ei-badge">${nT}</span>` : '', 'aula'),
        '<div class="ei-sep"></div>',
        it('#/empresas/aprendices', IC.aprend, 'Mis aprendices', '', 'empresas/aprendices'),
        it('#/revision', IC.revisar, 'Revisión con la clave', '', 'revision'),
        it('#/ejercicios', IC.ejer, 'Ejercicios y prácticas', a.entregas_nuevas ? `<span class="ei-badge">${a.entregas_nuevas}</span>` : '', 'ejercicios'),
        it('#/notas', IC.notas, 'Notas y aprobación', '', 'notas'),
        '<div class="ei-sep"></div>',
        A1 && RUTAS.arqueo_instr ? it('#/arqueo_instr', IC.caja, 'Arqueo sorpresa', '', 'arqueo_instr') : '',
        A1 && RUTAS.conciliacion !== undefined ? '' : '',
        `<a href="#" data-calc="1">${IC.calc}<span class="nt">Calculadora</span></a>`,
        it('#/empresas/configurar', IC.config, 'Configuración', '', 'empresas/configurar'),
      ].join('');
    } catch (er) { console.error('espacio menu', er); return menuAntes(); }
  };

  // el instructor sin empresa abierta llega a su Inicio (antes llegaba al Panel)
  const rutaAntes = ruta;
  ruta = async function () {
    const p = sub();
    if (S.estado && S.estado.usuario && yo() && !S.estado.empresa && !p[0]) { location.replace('#/empresas'); return; }
    return rutaAntes();
  };

  // ------------------------------------------------------------------ las 3 páginas
  RUTAS.empresas = async () => {
    if (!yo()) return ORIG();
    const p = sub();
    if (p[1] === 'configurar') return configurar();
    await salirDeEmpresa();
    if (p[1] === 'aprendices') return aprendices(p[2] ? +p[2] : null);
    return inicio();
  };

  async function inicio() {
    const [lista, usuarios, au] = await Promise.all([api('instructor/empresas'), api('instructor/usuarios'), aulaEstado()]);
    E.lista = lista; E.usuarios = usuarios;
    const u = S.estado.usuario;
    const sinEmp = usuarios.filter((x) => !x.empresa_id).length;
    const pend = [
      [au.entregas_nuevas, 'Entregas por calificar', '#/ejercicios'],
      [S.estado.dev_revisar, 'Devueltos que ya corrigieron', '#/porcorregir'],
      [sinEmp, 'Aprendices sin empresa', '#/empresas/aprendices/0', 'r'],
    ].filter((x) => x[0]);
    marco('Inicio', `<div class="ei">
      <div class="ei-cab"><div><h1>¡${saludo()}, ${h(u.nombre || u.username)}!</h1>
        <p class="sub">Gestione todas las empresas de sus Grupos Colaborativos en un solo lugar.</p></div>
        <button class="btn" id="einueva">+ Nueva empresa</button></div>
      <div class="ei-cols">
        <section><h3 class="ei-t">Sus empresas</h3><div class="ei-caja">
          <div class="ei-herr"><div class="ei-bus">${IC.lupa}<input id="ebus" placeholder="Buscar empresa, NIT o aprendiz" value="${h(E.buscar)}" autocomplete="off"></div>
            <div class="ei-fil"><button class="ei-bt ${E.filtro !== 'todas' ? 'on' : ''}" id="efil">${IC.filtro}Filtrar</button>
              <div class="ei-menu" id="efilm">${[['todas', 'Todas'], ['activas', 'Activas'], ['cerradas', 'Cerradas'], ['con', 'Con aprendices'], ['sin', 'Sin aprendices']].map(([k, t]) => `<button data-fil="${k}" class="${E.filtro === k ? 'sel' : ''}">${E.filtro === k ? '✓ ' : ''}${t}</button>`).join('')}</div></div></div>
          <div class="tabla-env" style="border:0;border-radius:0;overflow:visible"><table class="ei-tab"><thead><tr><th>Empresa / NIT</th><th class="ei-col-ap">Aprendices</th><th style="text-align:right;padding-right:22px">Acciones</th></tr></thead><tbody id="ecuerpo"></tbody></table></div>
          <div class="ei-pie" id="epie"></div></div></section>
        <aside><h3 class="ei-t">Hoy en clase</h3><div class="ei-caja ei-hoy">
          <div class="ei-fecha">${hoyLargo()}</div>
          ${pend.length ? `<div class="ei-pend">${pend.map(([n, t, href, c]) => `<a href="${href}"><span>${t}</span><b class="${c || ''}">${n}</b></a>`).join('')}</div>
            <div style="margin:14px 0"><a class="btn sec peq" href="#/aula">Ver todas las tareas</a></div>`
          : `<div class="ei-dia"><b>¡Está al día! 🎉</b><p>No tiene entregas por calificar ni correcciones pendientes.</p><a class="btn sec peq" href="#/aula">Ver tareas del instructor</a></div>`}
          <div class="ei-res"><span><b>${lista.length}</b> empresa${lista.length === 1 ? '' : 's'}</span><span><b>${usuarios.length}</b> aprendi${usuarios.length === 1 ? 'z' : 'ces'}</span>${A1 && S.estado.ficha ? `<span>${h(S.estado.ficha.nombre)}</span>` : ''}</div>
        </div></aside>
      </div></div>`);
    q('#einueva').onclick = () => formEmpresa();
    const bus = q('#ebus');
    bus.oninput = () => { E.buscar = bus.value; E.pag = 0; filas(); };
    q('#efil').onclick = (ev) => { ev.stopPropagation(); q('#efilm').classList.toggle('abre'); };
    qq('[data-fil]').forEach((b) => b.onclick = () => { E.filtro = b.dataset.fil; E.pag = 0; inicio(); });
    filas();
  }

  function filas() {
    const L = E.lista, U = E.usuarios;
    const deE = (id) => U.filter((x) => x.empresa_id === id);
    const t = E.buscar.trim().toLowerCase();
    let v = L.filter((e) => !t || (e.nombre || '').toLowerCase().includes(t) || String(e.nit || '').includes(t) || deE(e.id).some((x) => ((x.nombre || '') + ' ' + (x.username || '')).toLowerCase().includes(t)));
    if (E.filtro === 'activas') v = v.filter((e) => e.activa);
    if (E.filtro === 'cerradas') v = v.filter((e) => !e.activa);
    if (E.filtro === 'con') v = v.filter((e) => deE(e.id).length);
    if (E.filtro === 'sin') v = v.filter((e) => !deE(e.id).length);
    const n = v.length, ini = Math.min(E.pag * POR_PAG, Math.max(0, n - 1)), pag = v.slice(ini, ini + POR_PAG);
    q('#ecuerpo').innerHTML = pag.map((e) => {
      const ap = deE(e.id);
      return `<tr><td><div class="ei-nom" title="${h(e.nombre)}">${h(e.nombre)}</div><div class="ei-nit">${h(e.nit || 'Sin NIT')}${e.activa ? '' : ' <span class="etq r">Cerrada</span>'}</div></td>
        <td class="ei-col-ap">${ap.length ? `<div class="ei-nombres">${ap.map((x) => { const pn = String(x.nombre || x.username || '?').trim().split(/\s+/)[0]; const hit = t && ((x.nombre || '') + ' ' + (x.username || '')).toLowerCase().includes(t); return `<span class="${hit ? 'hit' : ''}" title="${h(x.nombre || x.username)}">${h(pn)}</span>`; }).join('')}</div><small class="ayuda">${ap.length} aprendi${ap.length === 1 ? 'z' : 'ces'}</small>` : '<span class="ayuda">Sin aprendices</span>'}</td>
        <td><div class="ei-acc"><button class="ei-ent" data-eent="${e.id}" title="Entrar a la empresa">${IC.entrar}<span>Entrar</span></button>
          <div class="ei-fil"><button class="ei-ic" data-emas="${e.id}" title="Más opciones">${IC.puntos}</button>
            <div class="ei-menu der">
              <button data-eent="${e.id}">Entrar a la empresa</button>
              <button data-ecod="${e.id}">Código para los aprendices</button>
              <a href="#/empresas/aprendices/${e.id}">Ver sus aprendices</a>
              <button data-eedi="${e.id}">Editar datos de la empresa</button>
            </div></div></div></td></tr>`;
    }).join('') || `<tr><td colspan="3"><div class="ei-vacio">${L.length ? 'Ninguna empresa coincide con la búsqueda o el filtro.' : 'Todavía no hay empresas. Cree una por cada Grupo Colaborativo con «+ Nueva empresa».'}</div></td></tr>`;
    q('#epie').innerHTML = `<span>${n ? `${ini + 1}-${ini + pag.length} de ${n}` : '0 de 0'}</span><button id="eant" ${ini === 0 ? 'disabled' : ''}>‹</button><button id="esig" ${ini + POR_PAG >= n ? 'disabled' : ''}>›</button>`;
    q('#eant').onclick = () => { E.pag--; filas(); };
    q('#esig').onclick = () => { E.pag++; filas(); };
    qq('[data-emas]').forEach((b) => b.onclick = (ev) => { ev.stopPropagation(); const m = b.nextElementSibling, ab = m.classList.contains('abre'); qq('.ei-menu.abre').forEach((x) => x.classList.remove('abre')); m.classList.toggle('abre', !ab); });
    qq('[data-eent]').forEach((b) => b.onclick = () => intenta(async () => { await api('instructor/entrar/' + b.dataset.eent, { body: {} }); history.replaceState(null, '', location.pathname + '#/'); await iniciar(); }));
    qq('[data-eedi]').forEach((b) => b.onclick = () => formEmpresa(L.find((e) => e.id == b.dataset.eedi)));
    qq('[data-ecod]').forEach((b) => b.onclick = () => verCodigo(L.find((e) => e.id == b.dataset.ecod)));
  }
  document.addEventListener('click', (ev) => { if (!ev.target.closest || !ev.target.closest('.ei-fil')) qq('.ei-menu.abre').forEach((x) => x.classList.remove('abre')); });

  function verCodigo(e) {
    modal(`<h2 style="margin-top:0">Código para los aprendices</h2><p class="ayuda">Los aprendices de <b>${h(e.nombre)}</b> escriben este código en «Crear mi usuario» para quedar en esta empresa.</p>
      <div class="ei-cod">${h(e.codigo || '—')}</div>
      <div class="acciones"><button class="btn" id="ecopiar">Copiar</button><button class="btn gris" id="enuevo">Poner un código nuevo</button><button class="btn gris" id="ecerrar" style="margin-left:auto">Cerrar</button></div>
      <p class="ayuda">Si pone un código nuevo, el anterior deja de servir para crear usuarios (los que ya entraron siguen igual).</p>`);
    q('#ecerrar').onclick = cerrarModal;
    q('#ecopiar').onclick = () => { try { navigator.clipboard.writeText(e.codigo); toast('Código copiado'); } catch (er) { toast('Cópielo a mano: ' + e.codigo); } };
    q('#enuevo').onclick = () => { if (confirm('¿Poner un código nuevo? El anterior deja de servir.')) intenta(async () => { await api(`instructor/empresas/${e.id}/codigo`, { body: {} }); toast('Código nuevo'); E.lista = await api('instructor/empresas'); verCodigo(E.lista.find((x) => x.id === e.id)); }); };
  }

  // ------------------------------------------------------------------ Mis aprendices
  async function aprendices(eid) {
    const [lista, U] = await Promise.all([api('instructor/empresas'), api('instructor/usuarios')]);
    const sel = eid === 0 ? '0' : eid ? String(eid) : '';
    marco('Mis aprendices', `<div class="ei">
      <div class="ei-cab"><div><h1>Mis aprendices</h1><p class="sub">Cada aprendiz crea su usuario con el código de su empresa. Aquí puede pasarlo a otra empresa, revisarlo o entrar a su cuenta para corregir.</p></div></div>
      <div class="ei-caja"><div class="ei-herr"><div class="ei-bus">${IC.lupa}<input id="abus" placeholder="Buscar por nombre o usuario" autocomplete="off"></div>
        <select id="aemp" style="width:auto;margin:0"><option value="">Todas las empresas</option><option value="0" ${sel === '0' ? 'selected' : ''}>— Sin empresa —</option>${lista.map((e) => `<option value="${e.id}" ${sel === String(e.id) ? 'selected' : ''}>${h(e.nombre)}</option>`).join('')}</select>
        <span class="ayuda" id="acuenta" style="margin-left:auto"></span></div>
        <div class="tabla-env" style="border:0;border-radius:0"><table class="ei-tab"><thead><tr><th>Aprendiz</th><th>Empresa</th><th class="ei-col-ap">Último ingreso</th><th style="text-align:right;padding-right:22px">Acciones</th></tr></thead><tbody id="acuerpo"></tbody></table></div></div></div>`);
    const optE = (v) => `<option value="">— Sin empresa —</option>` + lista.map((e) => `<option value="${e.id}" ${e.id === v ? 'selected' : ''}>${h(e.nombre)}</option>`).join('');
    const pintarF = () => {
      const t = q('#abus').value.trim().toLowerCase(), fe = q('#aemp').value;
      const v = U.filter((x) => (!t || (x.nombre || '').toLowerCase().includes(t) || (x.username || '').toLowerCase().includes(t)) && (fe === '' || (fe === '0' ? !x.empresa_id : x.empresa_id === +fe)));
      q('#acuenta').textContent = `${v.length} de ${U.length} aprendi${U.length === 1 ? 'z' : 'ces'}`;
      q('#acuerpo').innerHTML = v.map((x) => `<tr><td><div style="display:flex;gap:10px;align-items:center"><div class="ei-av"><span>${h(iniciales(x.nombre))}</span></div><div><b>${h(x.nombre)}</b>${x.activo === 0 ? ' <span class="etq r">Inactivo</span>' : ''}<div class="ei-nit"><code>${h(x.username)}</code></div></div></div></td>
        <td><select data-mover="${x.id}" style="width:auto;margin:0;${x.empresa_id ? '' : 'border-color:var(--ambar)'}">${optE(x.empresa_id)}</select></td>
        <td class="ei-col-ap ayuda">${h(x.ultimo || 'nunca')}</td>
        <td><div class="ei-acc">${x.empresa_id ? `<a class="btn gris peq" href="#/revision/${x.id}">Revisar</a><button class="btn peq" data-como="${x.id}" title="Entrar a su cuenta para corregir">✏️ Entrar a su cuenta</button>` : ''}</div></td></tr>`).join('')
        || '<tr><td colspan="4"><div class="ei-vacio">No hay aprendices con esa búsqueda.</div></td></tr>';
      qq('[data-mover]').forEach((s) => s.onchange = () => intenta(async () => {
        await api(`instructor/usuarios/${s.dataset.mover}/empresa`, { body: { empresa_id: s.value ? +s.value : null } });
        const x = U.find((y) => y.id === +s.dataset.mover); x.empresa_id = s.value ? +s.value : null;
        toast('Aprendiz actualizado'); pintarF();
      }));
    };
    q('#abus').oninput = pintarF; q('#aemp').onchange = pintarF;
    pintarF();
  }

  // ------------------------------------------------------------------ Configuración (la parte de arriba de la página vieja)
  async function configurar() {
    await ORIG();
    const v = q('#vista');
    if (!v) return;
    // quitar las tarjetas de empresas y la lista de aprendices (ahora están en Inicio y en Mis aprendices)
    qq('.rejilla', v).forEach((x) => x.remove());
    const tapr = q('#tapr', v); if (tapr) tapr.closest('.tarjeta').remove();
    qq('h2', v).forEach((x) => { if (/Aprendices y su empresa/.test(x.textContent)) { let n = x.nextElementSibling; while (n) { const s = n.nextElementSibling; n.remove(); n = s; } x.remove(); } });
    qq('.tarjeta', v).forEach((x) => { if (/Todavía no hay empresas/.test(x.textContent)) x.remove(); });
    const ent = qq('.entre', v).find((x) => q('#bnueva', x));
    if (ent) {
      const h1 = q('h1', ent); if (h1) { h1.textContent = 'Empresas'; h1.style.fontSize = '18px'; }
      const p = q('.sub', ent); if (p) p.textContent = 'Las empresas se manejan desde Inicio. Aquí puede crear la empresa de ejemplo o descargar el respaldo de todo el taller.';
      const b = q('#bnueva', ent); if (b) b.remove();
    }
    const tit = q('.barra .titulo'); if (tit) tit.textContent = 'Configuración';
    v.insertAdjacentHTML('afterbegin', `<div class="ei-cab"><div><h1>⚙️ Configuración del taller</h1><p class="sub">${A1 ? 'Fichas, ' : ''}cómo trabajan los aprendices (asientos y borrador), marca de agua y respaldo.</p></div></div>`);
    try { menuAula(); } catch (e) { /* nada */ }
  }
  const menuAula = () => { const n = q('.nav'); if (n) { n.innerHTML = menu(); navActivo(); } };


  // ------------------------------------------------------------------ selector de libros más claro (dentro de una empresa)
  // Antes: «Plantilla del grupo (lo que reciben los aprendices)», «Mi libro (para hacer el ejercicio)», «Libro de …».
  // Ahora en dos grupos: «Para preparar (solo usted)» y «Libros de los aprendices», con un botón «?» que explica.
  function arreglarLibros() {
    const s = q('#sellibro');
    if (!s || S.estado.practica || s.dataset.ei) return;
    s.dataset.ei = '1';
    const val = s.value;
    const prep = document.createElement('optgroup'), apr = document.createElement('optgroup');
    prep.label = 'Para preparar (solo usted)'; apr.label = 'Libros de los aprendices';
    [...s.options].forEach((o) => {
      const sin = /sin abrir/.test(o.textContent);
      if (o.value === 'plantilla') { o.textContent = '📋 Datos de arranque (lo que recibe cada aprendiz)'; prep.appendChild(o); }
      else if (o.value === 'clave') { o.textContent = '✍️ Mi solución (la clave)' + (sin ? ' · sin empezar' : ''); prep.appendChild(o); }
      else { o.textContent = '👤 ' + o.textContent.replace(/^Libro de /, '').replace(/\s*\(sin abrir\)/, '') + (sin ? ' · no ha entrado' : ''); apr.appendChild(o); }
    });
    s.innerHTML = '';
    if (apr.children.length) s.appendChild(apr);
    s.appendChild(prep);
    s.value = val;
    s.style.maxWidth = '320px';
    s.title = 'Qué libro está viendo';
    s.insertAdjacentHTML('afterend', '<button type="button" class="ei-q" id="elibq" title="¿Qué son estos libros?">?</button>');
    q('#elibq').onclick = () => {
      modal(`<h2 style="margin-top:0">¿Qué libro estoy viendo?</h2>
        <p>Cada aprendiz trabaja en <b>su propio libro</b> de la empresa. Usted puede abrir cualquiera de estos:</p>
        <div class="ei-lib"><span>👤</span><div><b>Libro de cada aprendiz</b><br><span class="ayuda">Lo que ese aprendiz registró. Escójalo para revisarlo o corregirlo. <b>Es lo que usted usa en el día a día.</b></span></div></div>
        <div class="ei-lib"><span>📋</span><div><b>Datos de arranque</b> (antes «Plantilla del grupo»)<br><span class="ayuda">Lo que usted deja aquí (bancos, saldos iniciales, clientes, proveedores y productos) se copia a cada aprendiz la primera vez que entra. Solo se usa para preparar la empresa.</span></div></div>
        <div class="ei-lib"><span>✍️</span><div><b>Mi solución</b> (antes «Mi libro»)<br><span class="ayuda">Aquí usted puede hacer el ejercicio completo. La revisión compara el libro de cada aprendiz contra esta solución. Si usted sube la clave en Excel, no necesita usarlo.</span></div></div>
        <div class="acciones"><button class="btn" id="elibok">Entendido</button></div>`);
      q('#elibok').onclick = cerrarModal;
    };
  }
  const marcoAntes = marco;
  marco = function () { const r = marcoAntes.apply(this, arguments); try { if (esInstr()) arreglarLibros(); } catch (e) { console.error('espacio libros', e); } return r; };


  // ------------------------------------------------------------------ pantallas de revisión más ordenadas (pedido 2026-11-29)
  // «Errores y documentos por aprendiz» (#/errores/<id>) y «Lo que ve el aprendiz y cómo corregir» (#/miserrores/<id>):
  // el libro se escoge en una lista desplegable, los botones secundarios van en «Más acciones ▾» y las secciones
  // largas quedan en pestañas (Resumen · Paso a paso · Caja y bancos · Documentos). No cambia lo que muestran.
  const TABK = (k) => { try { return localStorage.getItem('ei_tab_' + k); } catch (e) { return null; } };
  const TABG = (k, v) => { try { localStorage.setItem('ei_tab_' + k, v); } catch (e) { /* nada */ } };
  function libroLista(cont, sel, rutaRe) {
    // cambia una fila de botones de libro (enlaces) por una lista desplegable
    const links = qq('a[href]', cont).filter((a) => rutaRe.test(a.getAttribute('href')));
    if (links.length < 2 || cont.dataset.eilib) return;
    cont.dataset.eilib = '1';
    const act = links.find((a) => !a.classList.contains('sec')) || links[0];
    const opts = links.map((a) => `<option value="${h(a.getAttribute('href'))}" ${a === act ? 'selected' : ''}>${h(a.textContent.replace(/\s+/g, ' ').trim())}</option>`).join('');
    cont.innerHTML = `<label class="ei-libsel"><span>📚 Libro o práctica que revisa</span><select>${opts}</select></label>`;
    q('select', cont).onchange = (ev) => { location.hash = ev.target.value; };
  }
  function masAcciones(cont, dejar) {
    if (!cont) return;
    let m = q(':scope > .ei-fil.ei-mas', cont);
    const mover = qq('.btn', cont).filter((b) => !b.closest('.ei-mas') && !dejar(b));
    if (!mover.length) return;
    if (!m) {
      cont.insertAdjacentHTML('beforeend', `<div class="ei-fil ei-mas"><button type="button" class="ei-bt">Más acciones ▾</button><div class="ei-menu der"></div></div>`);
      m = q(':scope > .ei-fil.ei-mas', cont);
      q('.ei-bt', m).onclick = (ev) => { ev.stopPropagation(); const mm = q('.ei-menu', m), ab = mm.classList.contains('abre'); qq('.ei-menu.abre').forEach((x) => x.classList.remove('abre')); mm.classList.toggle('abre', !ab); };
    }
    const menuEl = q('.ei-menu', m);
    mover.forEach((b) => { b.classList.remove('btn', 'sec', 'gris', 'peq'); b.classList.add('ei-mi'); menuEl.appendChild(b); });
  }
  function pestañas(cont, clave, grupos, antesDe) {
    // grupos: [[id, título, [elementos], cuenta]]; los vacíos no salen
    const G = grupos.filter((g) => g[2].length);
    if (G.length < 2) return;
    let barra = q(':scope > .ei-tabs', cont);
    const guard = TABK(clave);
    let act = (barra && barra.dataset.act) || (G.find((g) => g[0] === guard) ? guard : G[0][0]);
    if (!G.find((g) => g[0] === act)) act = G[0][0];
    const html = G.map(([id, t, , n]) => `<button type="button" data-eitab="${id}" class="${id === act ? 'act' : ''}">${t}${n ? ` <span class="${/^✘/.test(String(n)) ? 'n' : ''}">${n}</span>` : ''}</button>`).join('');
    if (!barra) { antesDe.insertAdjacentHTML('beforebegin', `<div class="ei-tabs no-imp"></div>`); barra = q(':scope > .ei-tabs', cont); }
    if (barra.dataset.h !== html) { barra.innerHTML = html; barra.dataset.h = html; }
    barra.dataset.act = act;
    G.forEach(([id, , els]) => els.forEach((el) => { el.dataset.eigrp = id; el.classList.toggle('ei-oculto', id !== act); }));
    qq('[data-eitab]', barra).forEach((b) => b.onclick = () => { barra.dataset.act = b.dataset.eitab; TABG(clave, b.dataset.eitab); ordenarRevision(true); window.scrollTo({ top: Math.max(0, barra.getBoundingClientRect().top + window.scrollY - 70) }); });
  }
  function irPestaña(el) {
    const g = el && el.closest('[data-eigrp]'), barra = g && g.parentElement && q(':scope > .ei-tabs', g.parentElement);
    if (g && barra && barra.dataset.act !== g.dataset.eigrp) { barra.dataset.act = g.dataset.eigrp; ordenarRevision(true); }
  }
  const EMP_AB = new Set();
  function listaPlegable() {
    const L = q('#crlista'); if (!L) return;
    const busca = ((q('#crbusap') || {}).value || '').trim();
    qq('.cr-emp', L).forEach((e) => {
      const hijos = []; let n = e.nextElementSibling;
      while (n && !n.classList.contains('cr-emp')) { hijos.push(n); n = n.nextElementSibling; }
      const nom = e.dataset.nom || e.textContent.trim();
      if (!e.dataset.nom) { e.dataset.nom = nom; if (hijos.some((x) => x.classList.contains('act'))) EMP_AB.add(nom); }
      const ab = !!busca || EMP_AB.has(nom);
      const nAp = hijos.filter((x) => x.classList.contains('cr-ap')).length;
      const html = `<span class="ei-chev">${ab ? '▾' : '▸'}</span> ${h(nom)} <small>${nAp}</small>`;
      if (e.innerHTML !== html) e.innerHTML = html;
      e.classList.add('ei-emp');
      hijos.forEach((x) => x.classList.toggle('ei-oculto', !ab));
      e.onclick = () => { EMP_AB.has(nom) ? EMP_AB.delete(nom) : EMP_AB.add(nom); listaPlegable(); };
    });
  }
  function ordenarErrores() {
    listaPlegable();
    const der = q('.cr-der');
    if (!der || !q(':scope > .entre', der)) return;
    const cab = q(':scope > .entre', der);
    masAcciones(q('.acciones', cab), (b) => b.hasAttribute('data-como') || /^←|→$/.test(b.textContent.trim()));
    const fil = qq(':scope > .cr-filtros', der).find((x) => /Libro:/.test(x.textContent));
    if (fil) libroLista(fil, null, /^#\/errores\//);
    const kids = [...der.children].filter((x) => x !== cab && !x.classList.contains('cr-filtros') && !x.classList.contains('ei-tabs'));
    const G = { res: [], paso: [], caja: [], docs: [] };
    kids.forEach((x) => {
      const t = x.textContent;
      if (x.id === 'cr-docs') G.docs.push(x);
      else if (x.matches('details.pp, .pp') || /Comparar paso a paso/.test(t.slice(0, 80))) G.paso.push(x);
      else if (/^cr-(caja|banco|contr|turnos)/.test(x.id) || /^\s*(Inventario negativo|Turnos de caja|No hay movimientos de caja)/.test(t) || q('#cr-turnos', x)) G.caja.push(x);
      else G.res.push(x);
    });
    const nDocs = (q('#crn', der) || {}).textContent || '';
    const nProb = qq('.cr-prob li.mal', der).length;
    pestañas(der, 'errores', [
      ['res', '📋 Resumen', G.res, nProb ? '✘ ' + nProb : ''],
      ['paso', '🔍 Paso a paso con la clave', G.paso, ''],
      ['caja', '💵 Caja y bancos', G.caja, ''],
      ['docs', '📄 Documentos', G.docs, nDocs.replace(/[^\d].*$/, '') || ''],
    ], kids[0] || der.lastChild);
  }
  function ordenarMisErrores() {
    const v = q('#vista');
    const cabT = v && q(':scope > .tarjeta', v);
    if (!cabT || !q('#me-otro', cabT)) return;   // solo la vista del instructor
    qq(':scope > .acciones', cabT).forEach((a) => libroLista(a, null, /^#\/miserrores\//));
    const lim = q('.me-lim', cabT);
    if (lim && !lim.closest('details')) {
      const n = (lim.textContent.match(/aprendiz:\s*([^\(]*)/) || [])[1] || '';
      const d = document.createElement('details');
      d.className = 'ei-det';
      d.innerHTML = `<summary>⚙️ Ediciones permitidas y valores de la clave <span class="ayuda">(${h(n.trim())})</span></summary>`;
      lim.replaceWith(d); d.appendChild(lim);
    }
    const secs = qq(':scope > .tarjeta', v).filter((x) => q('.me-sec', x));
    const nom = (x) => q('.me-sec', x).textContent;
    const cuenta = (x) => qq(':scope > :not(.me-sec)', x).length;
    const pick = (re) => secs.filter((x) => re.test(nom(x)));
    const G = [['saldos', '💰 Saldos que no cuadran', pick(/^Saldos/)], ['clave', '📄 Frente a la clave', pick(/^Frente a la clave/)], ['libro', '🔎 Lo que encuentra el sistema', pick(/^Lo que el sistema/)]];
    pestañas(v, 'miserrores', G.map((g) => [...g, g[2].length ? '✘ ' + g[2].reduce((s, x) => s + cuenta(x), 0) : '']), secs[0] || v.lastChild);
  }
  let ordTimer = null, ordando = false;
  function ordenarRevision(ya) {
    if (ordando) return;
    const r = sub()[0];
    if (!yo() || (r !== 'errores' && r !== 'miserrores')) return;
    const go = () => { ordando = true; try { if (r === 'errores') ordenarErrores(); else ordenarMisErrores(); } catch (e) { console.error('espacio revisión', e); } ordando = false; };
    if (ya) return go();
    clearTimeout(ordTimer); ordTimer = setTimeout(go, 60);
  }
  new MutationObserver(() => { if (!ordando) ordenarRevision(); }).observe(document.getElementById('app') || document.body, { childList: true, subtree: true });
  // «ver documento» / «ver turnos» llevan a la pestaña donde está eso
  document.addEventListener('click', (ev) => {
    const b = ev.target.closest && ev.target.closest('[data-irdoc], [data-irsec]');
    if (!b || !q('.ei-tabs')) return;
    const bar = q('.cr-der > .ei-tabs');
    if (b.dataset.irdoc && bar && bar.dataset.act !== 'docs') { bar.dataset.act = 'docs'; ordenarRevision(true); }
    if (b.dataset.irsec) irPestaña(document.getElementById(b.dataset.irsec));
  }, true);

  // al cargar, traer las cifras del aula para el menú (una sola vez) y repintar el menú
  aulaEstado().then(() => { try { if (yo() && !S.estado.empresa && q('.nav')) menuAula(); } catch (e) { /* nada */ } });
})();

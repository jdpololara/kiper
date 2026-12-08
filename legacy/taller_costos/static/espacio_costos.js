/* Espacio del instructor · Costos II · 2026-11-29.
   Igual que en Activos I y II: el Inicio del instructor se parece al «Espacio Contador» (saludo, «Sus empresas» con
   buscador y filtro, solo el botón Entrar y un menú ⋮). El «Tablero del curso» de antes sigue en #/tablero.
   Solo usa lo que ya existía en el servidor. Se carga DESPUÉS de aula.js. Para volver atrás: quitar esa línea. */
'use strict';
(function () {
  if (typeof renderNav !== 'function' || typeof pageInicio !== 'function') return;
  const q = (s, r) => (r || document).querySelector(s);
  const qq = (s, r) => [...(r || document).querySelectorAll(s)];
  const h = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const yo = () => !!S.user && S.user.role === 'instructor' && !S.user.corrige;
  const E = { filtro: 'todas', pag: 0, buscar: '' };
  const POR_PAG = 10;
  const SV = (p) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${p}</svg>`;
  const IC = {
    entrar: SV('<path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4M10 17l5-5-5-5M15 12H3"/>'),
    puntos: SV('<circle cx="12" cy="5" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="12" cy="19" r="1"/>'),
    filtro: SV('<path d="M22 3H2l8 9.5V19l4 2v-8.5z"/>'),
    lupa: SV('<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/>'),
  };
  if (!q('#css-espacio-c')) {
    const st = document.createElement('style');
    st.id = 'css-espacio-c';
    st.textContent = `
.au-talleres{display:none!important}
.ei{--verde-o:var(--verde-osc);--verde-c:var(--verde-claro);--suave:var(--tinta-2);--texto:var(--tinta);--ambar:#8a5a00;--ambar-c:#fff4d6;--rojo:#c0362c;--rojo-c:#fdecea;max-width:1120px;margin:0 auto}
.ei-cab{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap;margin:4px 0 18px}
.ei-cab h1{margin:0 0 4px;font-size:24px}.ei-cab p{margin:0;color:var(--suave)}
.ei-cols{display:grid;grid-template-columns:minmax(0,1fr) 290px;gap:22px;align-items:start}
@media (max-width:900px){.ei-cols{grid-template-columns:1fr}}
.ei h3.ei-t{margin:0 0 10px;font-size:16px}
.ei-caja{background:#fff;border:1px solid var(--borde);border-radius:12px;box-shadow:0 1px 3px rgba(0,0,0,.06)}
.ei-herr{display:flex;gap:10px;align-items:center;padding:12px;flex-wrap:wrap}
.ei-bus{position:relative;flex:0 1 300px}.ei-bus svg{position:absolute;left:10px;top:50%;width:16px;height:16px;transform:translateY(-50%);color:var(--suave)}
.ei-bus input{padding-left:34px;margin:0;width:100%}
.ei-fil{position:relative}
.ei-bt{display:inline-flex;align-items:center;gap:6px;background:#fff;border:1px solid var(--borde);border-radius:8px;padding:8px 12px;cursor:pointer;font:inherit;color:var(--texto);font-weight:600}
.ei-bt svg{width:15px;height:15px}.ei-bt:hover{background:var(--fondo)}.ei-bt.on{border-color:var(--verde);color:var(--verde-o);background:var(--verde-c)}
.ei-menu{position:absolute;z-index:30;top:calc(100% + 4px);left:0;background:#fff;border:1px solid var(--borde);border-radius:10px;box-shadow:0 8px 24px rgba(0,0,0,.12);min-width:210px;padding:6px;display:none}
.ei-menu.der{left:auto;right:0}.ei-menu.abre{display:block}
.ei-menu button,.ei-menu a{display:flex;width:100%;gap:8px;align-items:center;text-align:left;background:none;border:0;padding:8px 10px;border-radius:7px;cursor:pointer;font:inherit;color:var(--texto);text-decoration:none;font-size:14px}
.ei-menu button:hover,.ei-menu a:hover{background:var(--fondo)}.ei-menu .sel{color:var(--verde-o);font-weight:700}
.ei-tab{width:100%;border-collapse:collapse}
.ei-tab th{background:#f7f9fa;font-size:12.5px;font-weight:600;color:var(--suave);text-align:left;padding:10px 16px;border-top:1px solid var(--borde);border-bottom:1px solid var(--borde)}
.ei-tab td{padding:12px 16px;border-bottom:1px solid #eef1f3;vertical-align:middle}
.ei-tab tr:hover td{background:#fafcfc}
.ei-nom{font-weight:700;text-transform:uppercase;max-width:340px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ei-nit{font-size:12.5px;color:var(--suave);margin-top:2px;display:flex;gap:6px;align-items:center}
.ei-tag{font-size:11.5px;border:1px solid var(--borde);border-radius:6px;padding:0 6px;color:var(--texto);text-transform:none;font-weight:600}
.ei-av{display:flex;align-items:center}
.ei-av span{width:26px;height:26px;border-radius:50%;background:var(--verde-c);color:var(--verde-o);border:2px solid #fff;font-size:10.5px;font-weight:700;display:grid;place-items:center;margin-left:-6px}
.ei-av span:first-child{margin-left:0}.ei-av small{margin-left:8px;color:var(--suave)}
.ei-acc{display:flex;gap:4px;justify-content:flex-end;align-items:center}
.ei-ic{width:34px;height:34px;border-radius:8px;border:0;background:none;display:grid;place-items:center;cursor:pointer;color:var(--texto)}
.ei-ic svg{width:18px;height:18px}.ei-ic:hover{background:var(--verde-c);color:var(--verde-o)}
.ei-ent{display:inline-flex;align-items:center;gap:6px;border:1px solid var(--verde);background:#fff;color:var(--verde-o);border-radius:8px;padding:6px 12px;font:inherit;font-weight:600;cursor:pointer;text-decoration:none}
.ei-ent svg{width:16px;height:16px}.ei-ent:hover{background:var(--verde);color:#fff}
.ei-pie{display:flex;justify-content:flex-end;align-items:center;gap:6px;padding:12px 16px;color:var(--suave);font-size:14px}
.ei-pie button{border:0;background:none;cursor:pointer;font-size:18px;color:var(--texto);padding:2px 8px;border-radius:6px}.ei-pie button:disabled{color:#c8d0d6;cursor:default}
.ei-vacio{padding:34px 16px;text-align:center;color:var(--suave)}
.ei-hoy{padding:16px;min-height:280px;display:flex;flex-direction:column}
.ei-fecha{font-size:13px;color:var(--suave);margin-bottom:12px}
.ei-pend a{display:flex;justify-content:space-between;gap:8px;align-items:center;padding:10px 0;border-bottom:1px solid #eef1f3;color:var(--texto);text-decoration:none;font-size:14px}
.ei-pend a:hover{color:var(--verde-o)}.ei-pend b{min-width:26px;text-align:center;border-radius:20px;padding:2px 8px;font-size:12.5px;background:var(--ambar-c);color:var(--ambar)}.ei-pend b.r{background:var(--rojo-c);color:var(--rojo)}
.ei-dia{margin:auto 0;text-align:center;padding:20px 6px}.ei-dia b{display:block;font-size:17px;margin-bottom:6px}.ei-dia p{margin:0 0 14px;color:var(--suave);font-size:13.5px}
.ei-res{display:flex;gap:16px;flex-wrap:wrap;font-size:13px;color:var(--suave);margin-top:auto;padding-top:12px;border-top:1px solid #eef1f3}.ei-res b{color:var(--texto);font-size:15px}
.ei-cod{font-size:34px;font-weight:800;letter-spacing:.25em;text-align:center;padding:14px;background:var(--verde-claro);color:var(--verde-osc);border-radius:10px;margin:10px 0}
.ei-sesion{display:flex;justify-content:space-between;font-size:13.5px;margin-bottom:6px}.ei-barra{height:6px;background:#eef1f3;border-radius:6px;overflow:hidden;margin-bottom:8px}.ei-barra span{display:block;height:100%;background:var(--verde)}
@media (max-width:640px){.ei-tab .ei-col-ap{display:none}.ei-nom{max-width:190px}}
`;
    document.head.appendChild(st);
  }
  const iniciales = (n) => String(n || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((x) => x[0].toUpperCase()).join('');
  const saludo = () => { const x = new Date().getHours(); return x < 12 ? 'Buenos días' : x < 19 ? 'Buenas tardes' : 'Buenas noches'; };
  const hoyLargo = () => { const s = new Date().toLocaleDateString('es-CO', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }); return s[0].toUpperCase() + s.slice(1); };
  const hashH = () => location.hash.replace(/^#/, '') || '/';

  // ------------------------------------------------------------------ rutas
  const inicioAntes = pageInicio, empresasAntes = pageEmpresas;
  pageInicio = async function (app) {
    if (yo() && /^\/tablero/.test(hashH())) { const r = await inicioAntes(app); try { setTitulo('Tablero del curso'); } catch (e) { /* nada */ } return r; }
    if (yo() && hashH() === '/') return espacio(app);
    return inicioAntes(app);
  };
  pageEmpresas = async function (app) { return yo() ? espacio(app) : empresasAntes(app); };

  // ------------------------------------------------------------------ menú lateral: «Empresas» ya es el Inicio; el tablero queda aparte
  const navAntes = renderNav;
  renderNav = function () {
    navAntes.apply(this, arguments);
    try {
      const nav = q('#nav');
      if (!nav || !yo()) return;
      const emp = q('a[href="#/empresas"]', nav);
      if (emp) emp.remove();
      if (!q('a[href="#/tablero"]', nav)) {
        const ini = q('a[href="#/"]', nav);
        const a = document.createElement('a');
        a.href = '#/tablero';
        a.className = /^\/tablero/.test(hashH()) ? 'activo' : '';
        a.innerHTML = (typeof ico === 'function' ? ico('panel') : '') + '<span>Tablero del curso</span>';
        if (ini) ini.after(a);
        if (ini && /^\/(empresas|empresa|ejercicio)(\/|$)/.test(hashH())) ini.classList.add('activo');
      }
    } catch (e) { console.error('espacio nav', e); }
  };

  // ------------------------------------------------------------------ Inicio del instructor
  async function espacio(app) {
    try { setTitulo('Inicio'); } catch (e) { /* nada */ }
    const [todas, au, us] = await Promise.all([api('GET', 'api/empresas'), api('GET', 'api/aula/estado').catch(() => ({})), api('GET', 'api/admin/usuarios').catch(() => [])]);
    const ej = todas.find((c) => String(c.id) === String(S.ejemplo));
    E.lista = ej ? [ej, ...todas.filter((c) => c !== ej)] : todas;
    E.ej = ej;
    const apr = (Array.isArray(us) ? us : (us.usuarios || [])).filter((u) => u.role !== 'instructor');
    const sinEmp = apr.filter((u) => !u.company_id).length;
    const devN = (S.dev && S.dev.n) || 0;
    const pend = [
      [au.entregas_nuevas, 'Entregas por calificar', '#/practicas'],
      [devN, 'Devueltos que ya corrigieron', '#/porcorregir'],
      [sinEmp, 'Aprendices sin empresa', '#/admin/usuarios', 'r'],
    ].filter((x) => x[0]);
    const ses = S.sesion || 1;
    app.innerHTML = `<div class="ei">
      <div class="ei-cab"><div><h1>¡${saludo()}, ${h(S.user.nombre)}!</h1><p>Gestione todas las empresas de sus Grupos Colaborativos en un solo lugar.</p></div>
        <button class="primario" id="einueva">+ Nueva empresa</button></div>
      <div class="ei-cols">
        <section><h3 class="ei-t">Sus empresas</h3><div class="ei-caja">
          <div class="ei-herr"><div class="ei-bus">${IC.lupa}<input id="ebus" placeholder="Buscar empresa o producto" value="${h(E.buscar)}" autocomplete="off"></div>
            <div class="ei-fil"><button class="ei-bt ${E.filtro !== 'todas' ? 'on' : ''}" id="efil">${IC.filtro}Filtrar</button>
              <div class="ei-menu" id="efilm">${[['todas', 'Todas'], ['con', 'Con aprendices'], ['sin', 'Sin aprendices']].map(([k, t]) => `<button data-fil="${k}" class="${E.filtro === k ? 'sel' : ''}">${E.filtro === k ? '✓ ' : ''}${t}</button>`).join('')}</div></div></div>
          <div style="overflow-x:auto"><table class="ei-tab"><thead><tr><th>Empresa / producto</th><th class="ei-col-ap">Aprendices</th><th style="text-align:right;padding-right:22px">Acciones</th></tr></thead><tbody id="ecuerpo"></tbody></table></div>
          <div class="ei-pie" id="epie"></div></div></section>
        <aside><h3 class="ei-t">Hoy en clase</h3><div class="ei-caja ei-hoy">
          <div class="ei-fecha">${hoyLargo()}</div>
          <div class="ei-sesion"><span>Avance del curso</span><b>Sesión ${ses} de 15</b></div><div class="ei-barra"><span style="width:${Math.round(ses / 15 * 100)}%"></span></div>
          ${pend.length ? `<div class="ei-pend">${pend.map(([n, t, href, c]) => `<a href="${href}"><span>${t}</span><b class="${c || ''}">${n}</b></a>`).join('')}</div>
            <div style="margin:14px 0"><a class="ei-ent" href="#/tablero">Ver el tablero del curso</a></div>`
          : `<div class="ei-dia"><b>¡Está al día! 🎉</b><p>No tiene entregas por calificar ni correcciones pendientes.</p><a class="ei-ent" href="#/tablero">Ver el tablero del curso</a></div>`}
          <div class="ei-res"><span><b>${todas.length - (ej ? 1 : 0)}</b> empresas</span><span><b>${apr.length}</b> aprendices</span></div>
        </div></aside>
      </div></div>`;
    q('#einueva').onclick = () => { const r = empresasAntes; nuevaEmpresa(r); };
    const bus = q('#ebus');
    bus.oninput = () => { E.buscar = bus.value; E.pag = 0; filas(); };
    q('#efil').onclick = (ev) => { ev.stopPropagation(); q('#efilm').classList.toggle('abre'); };
    qq('[data-fil]').forEach((b) => b.onclick = () => { E.filtro = b.dataset.fil; E.pag = 0; espacio(app); });
    filas();
  }
  function nuevaEmpresa() {
    const b = modal(`<h2>Nueva empresa</h2><div id="err"></div><form id="f">${camposEmpresa({})}
      <div class="row"><button class="primario">Crear</button><button type="button" onclick="cerrarModal()">Cancelar</button></div></form>`);
    q('#f', b).onsubmit = async (e) => {
      e.preventDefault();
      try { const r = await api('POST', 'api/empresas', formData(e.target)); cerrarModal(); location.hash = '#/empresa/' + r.id; }
      catch (er) { q('#err', b).innerHTML = `<div class="error">${h(er.message)}</div>`; }
    };
  }
  function filas() {
    const t = E.buscar.trim().toLowerCase();
    let v = E.lista.filter((c) => !t || (c.nombre || '').toLowerCase().includes(t) || (c.producto || '').toLowerCase().includes(t));
    if (E.filtro === 'con') v = v.filter((c) => c.miembros.length);
    if (E.filtro === 'sin') v = v.filter((c) => !c.miembros.length);
    const n = v.length, ini = Math.min(E.pag * POR_PAG, Math.max(0, n - 1)), pag = v.slice(ini, ini + POR_PAG);
    q('#ecuerpo').innerHTML = pag.map((c) => {
      const ap = c.miembros || [], esEj = c === E.ej;
      return `<tr><td><div class="ei-nom" title="${h(c.nombre)}">${h(c.nombre)}</div><div class="ei-nit">${h(c.producto || c.grupo || '')}${esEj ? ' <span class="ei-tag">Ejemplo del instructor</span>' : ''}</div></td>
        <td class="ei-col-ap">${ap.length ? `<div class="ei-av">${ap.slice(0, 4).map((x) => `<span title="${h(x.nombre)}">${h(iniciales(x.nombre))}</span>`).join('')}<small>${ap.length} aprendi${ap.length === 1 ? 'z' : 'ces'}</small></div>` : `<span style="color:var(--suave)">${esEj ? 'Solo usted' : 'Sin aprendices'}</span>`}</td>
        <td><div class="ei-acc"><a class="ei-ent" href="#/empresa/${c.id}" title="Entrar a la empresa">${IC.entrar}<span>Entrar</span></a>
          <div class="ei-fil"><button class="ei-ic" data-emas="${c.id}" title="Más opciones">${IC.puntos}</button>
            <div class="ei-menu der">
              <a href="#/empresa/${c.id}">Entrar a la empresa</a>
              ${c.codigo && !esEj ? `<button data-ecod="${c.id}">Código para los aprendices</button>` : ''}
              ${esEj ? '' : `<a href="#/revision/${c.id}">Revisión con la clave</a>`}
              <a href="#/admin/usuarios">Ver los aprendices</a>
            </div></div></div></td></tr>`;
    }).join('') || `<tr><td colspan="3"><div class="ei-vacio">${E.lista.length ? 'Ninguna empresa coincide con la búsqueda o el filtro.' : 'Todavía no hay empresas. Cree una con «+ Nueva empresa» o pida a cada grupo que cree la suya.'}</div></td></tr>`;
    q('#epie').innerHTML = `<span>${n ? `${ini + 1}-${ini + pag.length} de ${n}` : '0 de 0'}</span><button id="eant" ${ini === 0 ? 'disabled' : ''}>‹</button><button id="esig" ${ini + POR_PAG >= n ? 'disabled' : ''}>›</button>`;
    q('#eant').onclick = () => { E.pag--; filas(); };
    q('#esig').onclick = () => { E.pag++; filas(); };
    qq('[data-emas]').forEach((b) => b.onclick = (ev) => { ev.stopPropagation(); const m = b.nextElementSibling, ab = m.classList.contains('abre'); qq('.ei-menu.abre').forEach((x) => x.classList.remove('abre')); m.classList.toggle('abre', !ab); });
    qq('[data-ecod]').forEach((b) => b.onclick = () => {
      const c = E.lista.find((x) => x.id == b.dataset.ecod);
      const m = modal(`<h2>Código para los aprendices</h2><p class="muted">Los aprendices de <b>${h(c.nombre)}</b> escriben este código al registrarse para quedar en esta empresa.</p>
        <div class="ei-cod">${h(c.codigo)}</div><div class="row"><button class="primario" id="ecopiar">Copiar</button><button type="button" onclick="cerrarModal()">Cerrar</button></div>`);
      q('#ecopiar', m).onclick = () => { try { navigator.clipboard.writeText(c.codigo); toast('Código copiado'); } catch (e) { toast('Cópielo a mano: ' + c.codigo); } };
    });
  }
  document.addEventListener('click', (ev) => { if (!ev.target.closest || !ev.target.closest('.ei-fil')) qq('.ei-menu.abre').forEach((x) => x.classList.remove('abre')); });
})();

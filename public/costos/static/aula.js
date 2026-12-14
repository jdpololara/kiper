/* Aula Contable común (Costos II, Activos I, Activos II) · 2026-11-29.
   - El sistema contable queda como un programa real: todo lo de la clase (notas, talleres, entregas, mis errores,
     mis borradores, por corregir, herramientas…) vive dentro de «🎓 Aula Contable».
   - Instructor: «Panel del instructor» con botones por taller, cifras, «Revisar a un aprendiz» y 5 desplegables.
   - Notas con Aprobado / No aprobado, talleres en ventana y PDF, entregas de archivos, vocabulario por institución.
   Se carga DE ÚLTIMO en index.html (el mismo archivo en los 3 talleres). Para volver atrás: quitar esa línea. */
'use strict';
(function () {
  const ACT = typeof marco === 'function' && typeof RUTAS === 'object';   // Activos I / II
  const COS = !ACT && typeof renderNav === 'function';                     // Costos II
  if (!ACT && !COS) return;
  const A1 = ACT && !RUTAS.activos;
  const A = { est: null, cargando: null };
  const q = (s, r) => (r || document).querySelector(s);
  const qq = (s, r) => [...(r || document).querySelectorAll(s)];
  const h = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const chev = '<svg class="chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 9l6 6 6-6"/></svg>';
  const cerrarModalApp = () => { try { if (typeof cerrarModal === 'function') cerrarModal(); } catch (e) { /* nada */ } };

  // ------------------------------------------------------------------ utilidades
  async function api(url, opt = {}) {
    const o = { method: opt.method || (opt.body || opt.form ? 'POST' : 'GET'), credentials: 'same-origin', headers: {} };
    if (opt.form) o.body = opt.form;
    else if (opt.body) { o.body = JSON.stringify(opt.body); o.headers['Content-Type'] = 'application/json'; }
    const r = await fetch('api/aula/' + url, o);
    let d = null;
    try { d = await r.json(); } catch (e) { d = null; }
    if (!r.ok || (d && d.error)) throw new Error((d && d.error) || (r.status === 413 ? 'El archivo pesa demasiado (máximo 10 MB).' : 'No se pudo completar'));
    return d;
  }
  const aviso = (m, mal) => { try { if (typeof toast === 'function') return ACT ? toast(m, mal) : toast(m); } catch (e) { /* nada */ } alert(m); };
  const usuario = () => ACT ? (S.estado && S.estado.usuario) : S.user;
  const corrigiendoYa = () => { try { return (typeof corrigiendo === 'function' && corrigiendo()) || !!(S.estado && (S.estado.corrige || S.estado.corrigiendo)) || !!(S.user && S.user.corrige); } catch (e) { return false; } };
  const esI = () => { const u = usuario(); return !!u && u.role === 'instructor' && !corrigiendoYa(); };
  const fnum = (x, d = 1) => x == null ? '—' : (+x).toLocaleString('es-CO', { minimumFractionDigits: d, maximumFractionDigits: d });
  const fecha = (s) => { if (!s) return ''; const d = new Date(String(s).replace(' ', 'T')); return isNaN(d) ? s : d.toLocaleString('es-CO', { day: 'numeric', month: 'short', hour: s.length > 10 ? 'numeric' : undefined, minute: s.length > 10 ? '2-digit' : undefined }); };
  const peso = (b) => b > 1048576 ? fnum(b / 1048576, 1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB';
  const T = (k) => {
    const kl = k.toLowerCase(), t = (A.est && A.est.vocabulario && A.est.vocabulario.terminos[kl]) || ({ grupo_colab: 'Grupo Colaborativo', grupos_colab: 'Grupos Colaborativos' }[kl]) || kl;
    return k[0] !== kl[0] ? t[0].toUpperCase() + t.slice(1) : t;
  };

  async function estado(forzar) {
    if (A.est && !forzar) return A.est;
    if (!A.cargando) A.cargando = api('estado').then((d) => { A.est = d; A.cargando = null; aplicarVocab(); return d; }).catch(() => { A.cargando = null; return A.est; });
    return A.cargando;
  }

  // ------------------------------------------------------------------ pintar una página en el taller
  function pintar(titulo, html) {
    const cuerpo = `<div class="au">${html}</div>`;
    if (ACT) marco(titulo, cuerpo);
    else {
      try { if (typeof setTitulo === 'function') setTitulo(titulo); } catch (e) { /* nada */ }
      q('#app').innerHTML = cuerpo;
      try { renderNav(); } catch (e) { /* nada */ }
    }
    marcarMenu();
    aplicarVocab();
  }

  // ------------------------------------------------------------------ menú lateral
  const PROPIAS = ['aula', 'notas', 'talleres', 'entregas', 'practicas'];
  const PRAC = () => ACT ? '#/ejercicios' : '#/practicas';   // «Ejercicios y prácticas»: ahí mismo van el taller (PDF) y la entrega
  const sub = (r, t, x = '') => `<a href="#/${r}" data-h="${r}" class="nsub-a"><span class="nt">${t}</span>${x}</a>`;
  const lbl = (t) => `<div class="au-lbl">${t}</div>`;
  const badge = (n, c = 'a') => n ? ` <span class="etq ${c}" style="margin-left:auto">${n}</span>` : '';

  if (ACT) {
    const menuAntes = menu;
    menu = function () {
      const hh = menuAntes();
      try {
        if (!S.estado || !S.estado.usuario) return hh;
        const tpl = document.createElement('template');
        tpl.innerHTML = hh;
        const R = tpl.content;
        const tomar = (sel) => { const a = R.querySelector(sel); return a ? a.outerHTML.replace(/<svg[\s\S]*?<\/svg>/g, '').replace(/class="[^"]*"/, '').replace(/^<a /, '<a class="nsub-a" ') : ''; };
        const conciliacion = A1 && !esI() && S.estado.taller_guiado ? [tomar('a[href="conciliacion/taller"]'), tomar('a[href="conciliacion/"]')] : [];
        R.querySelectorAll('.naula, .nherr, .ninstr-blq').forEach((x) => x.remove());
        R.querySelectorAll('a[data-h="miserrores"], a[data-h="borradores"], a[data-h="porcorregir"], a[data-h="erroresap"]').forEach((x) => x.remove());
        const e = S.estado.empresa, est = A.est || {};
        let items;
        if (esI()) {
          items = [sub('aula', '🏠 Panel del instructor'), sub('notas', '🏅 Notas y aprobación'), sub('ejercicios', '🧪 Ejercicios y prácticas', badge(est.entregas_nuevas)),
            lbl('Herramientas'), '<a href="#" data-calc="1" class="nsub-a"><span class="nt">Calculadora</span></a>',
            A1 && e && puede('pos') ? sub('pos/cajon', 'Caja para contar billetes') : ''];
        } else {
          items = [sub('aula', '🏠 Inicio del aula'), sub('notas', '🏅 Mis notas'),
            e ? sub('ejercicios', '🧪 Ejercicios y prácticas', badge(est.por_entregar)) : '', ...conciliacion,
            e ? lbl('Mi trabajo') : '',
            e && RUTAS.borradores ? sub('borradores', '📝 Mis borradores', badge(S.estado.borradores)) : '',
            e && RUTAS.miserrores ? sub('miserrores', '🔎 Mis errores') : '',
            e && RUTAS.porcorregir ? sub('porcorregir', '↩ Por corregir', badge(S.estado.por_corregir, 'r')) : '',
            e && typeof verPend === 'function' && verPend() ? sub('pendientes', '✍️ Asientos pendientes', badge(S.estado.pendientes)) : '',
            e && puede('pos') && RUTAS.arqueo ? lbl('Caja') : '',
            e && puede('pos') && RUTAS.arqueo ? sub('arqueo', 'Arqueo de caja') : '',
            RUTAS.arqueos ? sub('arqueos', 'Arqueos con supervisor') : '',
            RUTAS.actas ? sub('actas', 'Repositorio de actas') : '',
            lbl('Herramientas'), '<a href="#" data-calc="1" class="nsub-a"><span class="nt">Calculadora</span></a>',
            A1 && e && puede('pos') ? sub('pos/cajon', 'Caja para contar billetes') : ''];
        }
        const n = esI() ? (est.entregas_nuevas || 0) : (S.estado.por_corregir || 0) + (est.por_entregar || 0);
        const aula = `<div class="naula ngrp" data-g="aula"><button type="button" class="ncab naula-t"><span class="nt">🎓 Aula Contable</span>${badge(n, esI() ? 'a' : 'r')}${chev}</button><div class="nsub">${items.filter(Boolean).join('')}</div></div>`;
        const d = document.createElement('div');
        d.appendChild(R);
        return d.innerHTML + aula;
      } catch (er) { console.error('aula menu', er); return hh; }
    };
    // el instructor llega al panel; las páginas del aula funcionan sin empresa abierta
    const rutaAntes = ruta;
    ruta = async function () {
      const p = location.hash.replace(/^#\/?/, '').split('/');
      if (S.estado && S.estado.usuario && PROPIAS.includes(p[0])) {
        try { await RUTAS[p[0]](p.slice(1)); } catch (e) { marco('Error', `<div class="aviso mal">${h(e.message)}</div>`); }
        window.scrollTo(0, 0);
        return;
      }
      if (S.estado && S.estado.usuario && esI() && !S.estado.empresa && !p[0]) { location.replace('#/aula'); return; }
      return rutaAntes();
    };
    PROPIAS.forEach((r) => { RUTAS[r] = (p) => PAG[r](p || []); });
  }

  if (COS) {
    const rnAntes = renderNav;
    renderNav = function () {
      rnAntes.apply(this, arguments);
      try {
        const nav = q('#nav');
        if (!nav || !S.user) return;
        const u = S.user, hs = location.hash.replace(/^#/, '') || '/';
        const quitar = esI() ? ['a[href="#/avance"]', 'a[href="#/revision"]', '[data-cvnav]', '.me-nav', '.dev-nav', 'a[href="#/admin/usuarios"]', '[data-calc]']
          : ['.me-nav', '.dev-nav', '[data-calc]'];
        quitar.forEach((s) => qq(s, nav).forEach((x) => x.remove()));
        qq('.nav-sep', nav).forEach((x) => { if (/Herramientas/.test(x.textContent)) x.remove(); });
        qq('[data-aula]', nav).forEach((x) => x.remove());
        const it = (r, ic, t, n, c = 'a') => `<a href="#/${r}" data-aula="1" class="${hs.startsWith('/' + r.split('/')[0]) ? 'activo' : ''}">${typeof ico === 'function' ? ico(ic) : ''}<span>${t}</span>${n ? `<span class="me-badge au-b${c}">${n}</span>` : ''}</a>`;
        const est = A.est || {};
        const items = esI()
          ? [it('aula', 'panel', '🏠 Panel del instructor'), it('notas', 'panel', '🏅 Notas y aprobación'), it('practicas', 'plan', '🧪 Ejercicios y prácticas', est.entregas_nuevas)]
          : [it('aula', 'panel', '🏠 Inicio del aula'), it('notas', 'panel', '🏅 Mis notas'), it('practicas', 'plan', '🧪 Ejercicios y prácticas', est.por_entregar),
            it('miserrores', 'panel', '🔎 Mis errores', S.me && S.me.n), it('porcorregir', 'panel', '↩ Por corregir', S.dev && S.dev.n, 'r')];
        items.push(`<a href="javascript:void(0)" data-calc="1" data-aula="1">${typeof ico === 'function' ? ico('calc') : ''}<span>Calculadora</span></a>`);
        const html = `<div class="nav-sep au-sep" data-aula="1">🎓 Aula Contable</div>${items.join('')}`;
        const sep = qq('.nav-sep', nav).find((x) => /Mi cuenta/.test(x.textContent));
        if (sep) sep.insertAdjacentHTML('beforebegin', html); else nav.insertAdjacentHTML('beforeend', html);
        if (PROPIAS.some((r) => hs.startsWith('/' + r)) || /^\/(miserrores|porcorregir)/.test(hs)) qq('#nav a.activo:not([data-aula])').forEach((x) => x.classList.remove('activo'));
      } catch (er) { console.error('aula menu', er); }
      aplicarVocab();
    };
    const piAntes = pageInicio;
    pageInicio = async function (app) {
      const p = location.hash.replace(/^#\/?/, '').split('/');
      if (S.user && PROPIAS.includes(p[0])) return PAG[p[0]](p.slice(1));
      return piAntes.apply(this, arguments);
    };
  }

  function marcarMenu() {
    if (!ACT) return;
    const r = location.hash.replace(/^#\/?/, '').split('/')[0];
    if (!PROPIAS.includes(r)) return;
    qq('.nav a').forEach((a) => a.classList.toggle('act', a.dataset.h === r));
    const g = q('.nav .ngrp[data-g="aula"]');
    if (g) g.classList.add('abierto');
  }

  // ------------------------------------------------------------------ ventana propia
  function ventana(html, ancho) {
    cerrarVentana();
    const d = document.createElement('div');
    d.className = 'au-ov';
    d.innerHTML = `<div class="au-win" style="${ancho ? `max-width:${ancho}px` : ''}"><button class="au-x" aria-label="Cerrar">×</button><div class="au au-wc">${html}</div></div>`;
    document.body.appendChild(d);
    d.addEventListener('click', (e) => { if (e.target === d || e.target.closest('.au-x')) cerrarVentana(); });
    aplicarVocab(d);
    return d;
  }
  function cerrarVentana() { qq('.au-ov').forEach((x) => x.remove()); }

  const urlArchivo = (id, ver) => `api/aula/archivo/${id}${ver ? '?ver=1' : ''}`;
  function visor(a) {
    if (!a) return '';
    const movil = window.innerWidth < 760;
    if (a.ext === 'pdf' && !movil) return `<iframe class="au-pdf" src="${urlArchivo(a.id, 1)}#view=FitH" title="${h(a.nombre)}"></iframe>`;
    if (/^(png|jpe?g|gif|webp)$/.test(a.ext)) return `<img class="au-img" src="${urlArchivo(a.id, 1)}" alt="${h(a.nombre)}">`;
    return '';
  }
  function botonesArchivo(a) {
    if (!a) return '';
    return `<a class="btn" href="${urlArchivo(a.id)}" download>⬇ Descargar ${a.ext === 'pdf' ? 'PDF' : 'archivo'}</a>
      ${a.ext === 'pdf' || /^(png|jpe?g|gif|webp)$/.test(a.ext) ? `<a class="btn sec" href="${urlArchivo(a.id, 1)}" target="_blank" rel="noopener">↗ Abrir en otra pestaña</a>` : ''}
      <span class="ayuda">${h(a.nombre)} · ${peso(a.tamano)}</span>`;
  }

  async function verTaller(id, alEntrar) {
    const r = await api('talleres');
    const t = r.talleres.find((x) => x.id === +id);
    if (!t) return;
    const w = ventana(`<div class="au-wt"><h2 style="margin:0">📄 ${h(t.titulo)}</h2>
      ${alEntrar ? `<p class="ayuda" style="margin:4px 0 0">El ${T('instructor')} publicó este taller. Léalo antes de empezar.</p>` : ''}</div>
      ${t.fecha_limite ? `<p class="au-lim ${t.vencido ? 'r' : ''}">📅 Entregar hasta: <b>${fecha(t.fecha_limite)}</b>${t.vencido ? ' (ya pasó la fecha)' : ''}</p>` : ''}
      ${t.descripcion ? `<div class="au-desc">${h(t.descripcion).replace(/\n/g, '<br>')}</div>` : ''}
      ${visor(t.archivo)}
      <div class="au-fila">${botonesArchivo(t.archivo)}</div>
      <div class="au-fila" style="justify-content:flex-end;border-top:1px solid var(--au-borde);padding-top:12px;margin-top:12px">
        ${t.recibe_entregas && !esI() ? `<button class="btn sec" data-auentregar="${t.id}">📤 Entregar mi trabajo</button>` : ''}
        <button class="btn" data-auvisto="${t.id}">✔ Ya lo leí</button></div>`, 980);
    w.addEventListener('click', async (e) => {
      if (e.target.closest('[data-aucerrar]')) cerrarVentana();
      const b = e.target.closest('[data-auvisto]');
      if (b) { cerrarVentana(); try { await api(`talleres/${b.dataset.auvisto}/visto`, { body: {} }); await estado(true); repintarMenu(); } catch (er) { /* nada */ } }
    });
    if (!t.visto) api(`talleres/${t.id}/visto`, { body: {} }).catch(() => {});
  }

  // ventana al entrar al sistema y al entrar a una práctica
  async function avisosAlEntrar() {
    const u = usuario();
    if (!u || esI()) return;
    const e = await estado(true);
    if (!e || q('.au-ov')) return;
    repintarMenu();
    let ref = null;
    if (ACT && S.estado.practica && S.estado.practica.id) ref = 'ej' + S.estado.practica.id;
    const tp = ref && e.practica_talleres && e.practica_talleres[ref];
    const clave = 'au_vista_' + (tp ? 'p' + tp + '_' + ref : 'ini');
    let ya = false;
    try { ya = sessionStorage.getItem(clave) === '1'; sessionStorage.setItem(clave, '1'); } catch (er) { ya = false; }
    if (tp && !ya) return verTaller(tp, true);
    let pend = (e.por_ver || []).filter((x) => !x.ejercicio_ref || x.ejercicio_ref === ref || !ref);
    if (ACT && !ref && pend.some((x) => x.ejercicio_ref)) {
      try { const ej = await window.api('ejercicios'); const ok = new Set((ej.ejercicios || []).filter((x) => !A1 || x.practica_activa).map((x) => 'ej' + x.id)); pend = pend.filter((x) => !x.ejercicio_ref || ok.has(x.ejercicio_ref)); }
      catch (er) { pend = pend.filter((x) => !x.ejercicio_ref); }
    }
    if (!tp && !ya && pend.length) verTaller(pend[0].id, true);
  }
  function repintarMenu() {
    try {
      if (ACT) { const n = q('aside .nav') || q('.nav'); if (n) { n.innerHTML = menu(); marcarMenu(); if (typeof navActivo === 'function') navActivo(); } }
      else renderNav();
    } catch (e) { /* nada */ }
  }
  // en el aviso amarillo de la práctica: botón para volver a ver el taller
  if (ACT) {
    const marcoAntes = marco;
    marco = function (t, html) {
      marcoAntes(t, html);
      try {
        const e = A.est;
        if (e && !esI() && S.estado.practica && S.estado.practica.id && e.practica_talleres) {
          const tp = e.practica_talleres['ej' + S.estado.practica.id];
          const caja = q('#bpsal') && q('#bpsal').parentElement;
          if (tp && caja && !q('#auvt')) caja.insertAdjacentHTML('afterbegin', `<button class="btn sec peq" id="auvt">📄 Ver el taller</button>`);
          if (q('#auvt')) q('#auvt').onclick = () => verTaller(tp);
        }
      } catch (er) { /* nada */ }
      aplicarVocab();
    };
    const iniAntes = iniciar;
    iniciar = async function () {
      await iniAntes.apply(this, arguments);
      if (S.estado && S.estado.usuario) { await estado(true); repintarMenu(); avisosAlEntrar(); }
    };
  }

  // ------------------------------------------------------------------ páginas
  const PAG = {};
  const tile = (href, ic, t, d, n, extra = '') => `<a class="au-tile" href="${href}" ${extra}><span class="au-ic">${ic}</span><span><b>${t}</b>${n ? ` <span class="etq ${n[1]}">${n[0]}</span>` : ''}<small>${d}</small></span></a>`;
  const sec = (id, t, d, tiles) => { const ts = tiles.filter(Boolean); if (!ts.length) return ''; let ab = false; try { ab = localStorage.getItem('au_sec_' + id) === '1'; } catch (e) { /* nada */ }
    return `<details class="au-sec" data-sec="${id}" ${ab ? 'open' : ''}><summary><span><b>${t}</b><small>${d}</small></span>${chev}</summary><div class="au-grid">${ts.join('')}</div></details>`; };
  const ligarSecs = () => qq('.au-sec').forEach((d) => d.addEventListener('toggle', () => { try { localStorage.setItem('au_sec_' + d.dataset.sec, d.open ? '1' : '0'); } catch (e) { /* nada */ } }));
  const resEtq = (n, C, grande) => n == null ? '<span class="etq">Sin nota</span>' : n >= C.aprobado_desde - 1e-9 ? `<span class="etq v${grande ? ' au-gr' : ''}">✔ Aprobado</span>` : `<span class="etq r${grande ? ' au-gr' : ''}">✘ No aprobado</span>`;
  const R = (r) => ACT ? !!RUTAS[r] : true;

  PAG.aula = async () => {
    const e = await estado(true);
    if (!esI()) {
      let N = null;
      try { N = await api('notas'); } catch (er) { N = null; }
      const f = N && N.fila, C = N && N.config;
      const emp = ACT ? S.estado.empresa : S.user.company_id;
      const tiles = [
        tile('#/notas', '🏅', 'Mis notas', f && f.final != null ? (C.ver === 'resultado' ? 'Resultado del taller' : `Nota del taller: ${fnum(f.final)}`) : 'Todavía sin notas', f && f.aprobado != null ? (f.aprobado ? ['✔ Aprobado', 'v'] : ['✘ No aprobado', 'r']) : null),
        (ACT && emp) || COS ? tile(PRAC(), '🧪', 'Ejercicios y prácticas', 'El taller de cada práctica (PDF), hacer la práctica y entregar su trabajo', e.por_entregar ? [`${e.por_entregar} por entregar`, 'a'] : null) : '',
        COS && emp ? tile('#/empresa/' + emp, '🏭', 'Mi empresa', 'Los ejercicios de su Grupo Colaborativo') : '',
        ACT && emp && RUTAS.borradores ? tile('#/borradores', '📝', 'Mis borradores', 'Documentos que todavía no envía', S.estado.borradores ? [S.estado.borradores, 'a'] : null) : '',
        R('porcorregir') && emp ? tile('#/porcorregir', '↩', 'Por corregir', `El ${T('instructor')} le devolvió algo con una observación`, (ACT ? S.estado.por_corregir : S.dev && S.dev.n) ? [ACT ? S.estado.por_corregir : S.dev.n, 'r'] : null) : '',
        R('miserrores') && emp ? tile('#/miserrores', '🔎', 'Mis errores', 'Qué está mal y cómo corregirlo') : '',
        ACT && emp && typeof verPend === 'function' && verPend() ? tile('#/pendientes', '✍️', 'Asientos pendientes', 'Asientos que usted debe elaborar', S.estado.pendientes ? [S.estado.pendientes, 'a'] : null) : '',
        ACT && emp && puede('pos') && RUTAS.arqueo ? tile('#/arqueo', '🪙', 'Arqueo de caja', 'Contar la caja y hacer el acta') : '',
        ACT && RUTAS.actas ? tile('#/actas', '📄', 'Repositorio de actas', 'Sus actas de arqueo') : '',
      ];
      pintar('Aula Contable', `<h1>🎓 Aula Contable</h1><p class="sub">Aquí está todo lo de la clase. ${ACT ? 'El sistema contable (Ingresos, Gastos, Bancos…) queda igual que un programa real.' : ''}</p>
        <div class="au-grid">${tiles.filter(Boolean).join('')}</div>`);
      return;
    }
    // ---- panel del instructor
    let N = null;
    try { N = await api('notas'); } catch (er) { N = { filas: [], config: {} }; }
    const filas = N.filas || [], C = N.config || {};
    const noAp = filas.filter((x) => x.aprobado === false).length, sinN = filas.filter((x) => x.final == null).length;
    const grupos = [...new Set(filas.map((x) => x.grupo))];
    const est = ACT ? S.estado : {};
    const talleres = [['costos', '📊 Costos II', '/'], ['activos1', '🏦 Activos I', '/activos/'], ['activos2', '🏗 Activos II', '/activos2/']];
    const mio = e.taller;
    const otrosHref = (p) => (location.port && !/pythonanywhere/.test(location.host) ? '#/aula' : p + '#/aula');
    const Sx = ACT ? [
      sec('seguir', '👀 Seguir la clase', `Cómo van los ${T('aprendices')}`, [
        R('revision') && tile('#/revision', '📋', `Revisión de toda la ${T('ficha')}`, `Avance de cada ${T('aprendiz')} contra la clave`),
        R('conc_rev') && tile('#/conc_rev', '🏦', `Conciliaciones de ${T('aprendices')}`, 'Revisar, reabrir y corregir'),
        R('arqueos') && tile('#/arqueos', '🪙', 'Arqueos con supervisor', 'Salas de arqueo'),
        R('arqueo_instr') && tile('#/arqueo_instr', '🎯', 'Arqueo sorpresa', `Contar la caja de un ${T('aprendiz')}`),
        A1 && tile('conciliacion/instructor', '🧭', 'Taller guiado de conciliación', `Avance de los ${T('aprendices')}`),
      ]),
      sec('corregir', '✏️ Corregir', 'Errores, documentos, devueltos y asientos', [
        R('erroresap') && tile('#/erroresap', '🔎', `Errores de ${T('aprendices')}`, 'Qué está mal y cómo se corrige'),
        R('errores') && tile('#/errores', '📄', `Errores y documentos por ${T('aprendiz')}`, 'Documento por documento'),
        R('porcorregir') && tile('#/porcorregir', '↩', `Devueltos a ${T('aprendices')}`, 'Lo que usted devolvió con observación', est.dev_revisar ? [`${est.dev_revisar} corregidos`, 'a'] : null),
        R('pendientes') && est.empresa && tile('#/pendientes', '✍️', 'Asientos pendientes', `Asientos que los ${T('aprendices')} deben hacer`),
      ]),
      sec('calificar', '🏅 Calificar', 'Notas, Aprobado / No aprobado, entregas y actas', [
        tile('#/notas', '🏅', 'Notas y aprobación', `Aprobado desde ${fnum(C.aprobado_desde)} (de 0 a ${fnum(C.escala, 0)})`, noAp ? [`${noAp} no aprobados`, 'r'] : null),
        tile(PRAC(), '📥', 'Entregas de conceptos', 'Por práctica: descargar y calificar', e.entregas_nuevas ? [`${e.entregas_nuevas} por calificar`, 'a'] : null),
        R('actas') && tile('#/actas', '📄', 'Actas de arqueo y visto bueno', 'Dar Vo. Bo. a las actas'),
        tile('#', '📋', `Consolidado de ${T('aprendices')}`, 'Datos personales y Excel', null, 'data-perfil="consolidado"'),
      ]),
      sec('preparar', '📝 Preparar la clase', 'Talleres, ejercicios, claves y extractos', [
        tile(PRAC(), '🧪', 'Ejercicios y prácticas', 'Subir el taller (PDF) de cada práctica', e.talleres ? [`${e.talleres} publicados`, 'v'] : null),
        R('ejercicios') && tile('#/ejercicios', '🧪', 'Ejercicios, prácticas y claves', 'Crear, publicar, cerrar'),
        R('extractos') && est.empresa && tile('#/extractos', '🏦', 'Extractos bancarios', 'Publicar el extracto del mes'),
      ]),
      sec('config', '⚙️ Configurar', 'Empresas, fichas, usuarios y palabras de la institución', [
        tile('#/empresas', '🏢', `Empresas, ${T('fichas')} y ajustes`, 'Códigos de entrada, borrador, asientos'),
        R('usuarios') && est.empresa && tile('#/usuarios', '👥', 'Usuarios de la empresa', 'Claves y cargos'),
        tile('#', '🗣', 'Institución y palabras', `Hoy: ${T('instructor')}, ${T('aprendiz')}, ${T('ficha')}…`, null, 'data-auvocab="1"'),
      ]),
    ] : [
      sec('seguir', '👀 Seguir la clase', `Cómo van los ${T('aprendices')}`, [
        tile('#/avance', '📈', `Avance de ${T('aprendices')}`, 'Avance por paso y qué le falta a cada uno'),
        tile('#/revision', '📋', 'Revisión con clave', `${T('Aprendiz')} por ${T('aprendiz')} contra la clave`),
        tile('#/admin/actividad', '🕒', 'Actividad reciente', 'Quién entró y qué hizo'),
      ]),
      sec('corregir', '✏️ Corregir', 'Errores, valores y devueltos', [
        tile('#/errores', '🔎', `Errores por ${T('aprendiz')}`, 'Qué está mal y cómo se corrige'),
        tile('#/corregir', '🧮', 'Revisar y corregir valores', 'Datos del Grupo Colaborativo por corregir'),
        tile('#/porcorregir', '↩', `Devueltos a ${T('aprendices')}`, 'Lo que usted devolvió con observación'),
      ]),
      sec('calificar', '🏅 Calificar', 'Notas, Aprobado / No aprobado y entregas', [
        tile('#/notas', '🏅', 'Notas y aprobación', `Aprobado desde ${fnum(C.aprobado_desde)} (de 0 a ${fnum(C.escala, 0)})`, noAp ? [`${noAp} no aprobados`, 'r'] : null),
        tile(PRAC(), '📥', 'Entregas de conceptos', 'Por práctica: descargar y calificar', e.entregas_nuevas ? [`${e.entregas_nuevas} por calificar`, 'a'] : null),
        tile('#', '📋', `Consolidado de ${T('aprendices')}`, 'Datos personales y Excel', null, 'data-perfil="consolidado"'),
      ]),
      sec('preparar', '📝 Preparar la clase', 'Talleres, empresas y plan', [
        tile(PRAC(), '🧪', 'Ejercicios y prácticas', 'Subir el taller (PDF) de cada práctica', e.talleres ? [`${e.talleres} publicados`, 'v'] : null),
        tile('#/empresas', '🏭', 'Empresas y ejercicios', 'Crear ejercicios y cargar la clave'),
        tile('#/admin/curso', '🗓', 'Plan de clases', 'Sesiones del curso'),
      ]),
      sec('config', '⚙️ Configurar', 'Usuarios, ajustes y palabras de la institución', [
        tile('#/admin/usuarios', '👥', 'Usuarios', 'Claves y cuentas'),
        tile('#/admin/ajustes', '🔧', 'Ajustes del taller', 'Registro, resultados, sesión'),
        tile('#', '🗣', 'Institución y palabras', `Hoy: ${T('instructor')}, ${T('aprendiz')}, ${T('ficha')}…`, null, 'data-auvocab="1"'),
      ]),
    ];
    pintar('Panel del instructor', `<div class="au-entre"><div><h1>🎓 Panel del ${T('instructor')}</h1><p class="sub">Escoja la tarea. Todo está ordenado en los desplegables.</p></div></div>
      <div class="au-talleres" style="display:none">${talleres.map(([k, t, p]) => `<a href="${k === mio ? '#/aula' : otrosHref(p)}" class="${k === mio ? 'act' : ''}">${t}</a>`).join('')}</div>
      <div class="au-cifras">
        <a href="#/notas"><b>${filas.length}</b><span>${T('aprendices')}${ACT && A1 && S.estado.ficha ? ' de ' + h(S.estado.ficha.nombre) : ''}</span></a>
        <a href="${PRAC()}"><b class="${e.entregas_nuevas ? 'a' : ''}">${e.entregas_nuevas || 0}</b><span>entregas por calificar</span></a>
        ${ACT && est.dev_revisar != null ? `<a href="#/porcorregir"><b class="${est.dev_revisar ? 'a' : ''}">${est.dev_revisar || 0}</b><span>devueltos ya corregidos</span></a>` : ''}
        <a href="#/notas"><b class="${noAp ? 'r' : ''}">${noAp}</b><span>no aprobados</span></a>
        <a href="#/notas"><b>${sinN}</b><span>sin nota todavía</span></a>
      </div>
      <div class="tarjeta au-rev"><h3 style="margin:0 0 4px">🔍 Revisar a un ${T('aprendiz')}</h3>
        <div class="au-fila"><select id="aurg"><option value="">${T('Grupo_colab')}: todos</option>${grupos.map((g) => `<option>${h(g)}</option>`).join('')}</select>
          <select id="aura"><option value="">— Escoja el ${T('aprendiz')} —</option></select></div>
        <div class="au-fila" id="aurb"><span class="ayuda">Escoja un ${T('aprendiz')} para ver los botones.</span></div></div>
      ${Sx.join('')}`);
    ligarSecs();
    const llenar = () => { const gsel = q('#aurg').value; q('#aura').innerHTML = `<option value="">— Escoja el ${T('aprendiz')} (${filas.filter((x) => !gsel || x.grupo === gsel).length}) —</option>` + filas.filter((x) => !gsel || x.grupo === gsel).map((x) => `<option value="${x.uid}" data-g="${x.grupo_id}">${h(x.nombre)}${x.final != null ? ` · ${fnum(x.final)}` : ''}</option>`).join(''); };
    llenar();
    q('#aurg').onchange = () => { llenar(); q('#aurb').innerHTML = `<span class="ayuda">Escoja un ${T('aprendiz')} para ver los botones.</span>`; };
    q('#aura').onchange = () => {
      const o = q('#aura').selectedOptions[0], uid = q('#aura').value;
      if (!uid) return;
      const b = (href, t, x = '') => `<a class="btn sec peq" href="${href}" ${x}>${t}</a>`;
      q('#aurb').innerHTML = ACT ? [
        R('revision') && b(`#/revision/${uid}`, '✔ Revisión con la clave'),
        R('miserrores') && b(`#/miserrores/${uid}`, '🔎 Errores y cómo corregir'),
        R('errores') && b(`#/errores/${uid}`, '📄 Documentos'),
        b(`#/notas/${uid}`, '🏅 Notas'),
        b('#', `👤 Entrar como el ${T('aprendiz')}`, `data-auentrar="${uid}"`),
      ].filter(Boolean).join('') : [
        b(`#/revision/${o.dataset.g}/${uid}`, '✔ Revisión con la clave'),
        b(`#/errores/${uid}`, '🔎 Errores y cómo corregir'),
        b(`#/empresa/${o.dataset.g}`, '🏭 Su empresa'),
        b(`#/notas/${uid}`, '🏅 Notas'),
      ].join('');
      aplicarVocab(q('#aurb'));
    };
  };

  // ---------------------------------------------------------------- notas
  PAG.notas = async (p) => {
    const N = await api('notas');
    const C = N.config;
    const dec = C.escala >= 20 ? 0 : 1;
    if (!esI()) {
      const f = N.fila, acts = N.actividades, solo = C.ver === 'resultado';
      if (!f) { pintar('Mis notas', `<h1>🏅 Mis notas</h1><div class="aviso">Todavía no está en una empresa de un Grupo Colaborativo. Cuando entre, aquí verá sus notas.</div>`); return; }
      pintar('Mis notas', `<h1>🏅 Mis notas · ${h(N.nombre_taller)}</h1><p class="sub">Se llenan solas: cada ejercicio, práctica o taller que el ${T('instructor')} agrega aparece aquí y se califica.</p>
        <div class="tarjeta au-res">
          ${solo ? '' : `<div><div class="ayuda">Nota del taller</div><div class="au-num">${fnum(f.final, dec)}</div></div>`}
          <div>${resEtq(f.aprobado == null ? null : (f.aprobado ? 99 : -1), C, true)}<div class="ayuda" style="margin-top:6px">Aprobado desde <b>${fnum(C.aprobado_desde, dec)}</b> · No aprobado por debajo (escala de 0 a ${fnum(C.escala, 0)})</div></div></div>
        <div class="tabla-env"><table><tr><th>Ejercicio, práctica o taller</th><th>Fecha</th>${solo ? '' : '<th class="num">Nota</th>'}<th>Resultado</th><th></th></tr>
        ${acts.map((a) => { const x = f.notas[a.ref] || {}; const n = x.nota; return `<tr><td><b>${h(a.titulo)}</b>${a.entrega ? ' <span class="etq">Entrega de conceptos</span>' : a.con_conceptos ? ' <span class="etq">Práctica</span>' : ''}${x.comentario ? `<div class="ayuda">💬 ${h(x.comentario)}</div>` : ''}</td><td>${h(fecha(a.fecha))}</td>
          ${solo ? '' : `<td class="num"><b>${fnum(n, dec)}</b></td>`}<td>${n == null ? `<span class="etq">${a.entrega ? (x.entregado ? 'Entregado: falta calificar' : 'Pendiente: no lo ha entregado') : 'Pendiente: todavía no lo hace'}</span>` : solo ? (n ? '<span class="etq v">✔ Aprobado</span>' : '<span class="etq r">✘ No aprobado</span>') : resEtq(n, C)}</td>
          <td>${a.entrega ? `<button class="btn sec peq" data-auentregar="${a.ref.slice(1)}">${x.entregado ? 'Ver entrega' : 'Entregar'}</button>` : n == null ? `<a class="btn peq" href="${PRAC()}">Hacerlo</a>` : (R('miserrores') ? '<a class="btn sec peq" href="#/miserrores">Ver mis errores</a>' : '')}</td></tr>`; }).join('') || '<tr><td colspan="5" class="ayuda">Todavía no hay ejercicios publicados.</td></tr>'}
        </table></div>
        <p class="ayuda">La nota de cada ejercicio sale del porcentaje de puntos que le cuadran con la clave (100 % = ${fnum(C.escala, 0)}). Las entregas las califica el ${T('instructor')}. Si él cambia una nota a mano, aquí ve la que él dejó.</p>`);
      return;
    }
    const acts = N.actividades, filasT = N.filas;
    const sel = +(p[0] || 0);
    const grupos = [...new Set(filasT.map((x) => x.grupo))];
    const pinta = () => {
      const gsel = q('#augf') ? q('#augf').value : '', fsel = q('#auff') ? q('#auff').value : '';
      let fs = filasT.filter((x) => (!gsel || x.grupo === gsel) && (!sel || x.uid === sel));
      if (fsel === 'na') fs = fs.filter((x) => x.aprobado === false);
      if (fsel === 'sn') fs = fs.filter((x) => x.final == null);
      q('#autab').innerHTML = `<tr><th>${T('Aprendiz')}</th><th>${T('Grupo_colab')}</th>${acts.map((a) => `<th class="num au-th ${a.incluir && a.publicado ? '' : 'au-fuera'}" data-auact="${h(a.ref)}" title="Clic: peso y si cuenta para la nota">${a.practica_ref ? `<span class="au-cpt">↳ Conceptos</span><br><span class="etq a">entrega</span>` : h(a.titulo)}${a.con_conceptos ? '<br><span class="etq v">práctica (clave)</span>' : a.entrega && !a.practica_ref ? '<br><span class="etq">Entrega</span>' : ''}${!a.publicado ? '<br><span class="etq">Sin publicar</span>' : !a.incluir ? '<br><span class="etq">No cuenta</span>' : C.modo === 'pesos' ? `<br><span class="etq">peso ${fnum(a.peso, 0)}</span>` : ''}${a.sin_clave ? '<br><span class="etq a">Sin clave</span>' : ''}</th>`).join('')}<th class="num">Nota del taller</th><th>Resultado</th></tr>
        ${fs.map((f) => `<tr><td><b>${h(f.nombre)}</b></td><td>${h(f.grupo)}</td>${acts.map((a) => { const x = f.notas[a.ref] || {}; const n = x.nota;
          return `<td class="num au-nc ${n == null ? '' : n >= C.aprobado_desde - 1e-9 ? 'au-ok' : 'au-mal'}" data-aunota="${h(a.ref)}" data-u="${h(f.username)}" title="${x.puntos ? `Puntos que cuadran: ${x.puntos}. ` : ''}${x.conceptos != null ? `Sistema ${fnum(x.sistema, dec)} + conceptos ${fnum(x.conceptos, dec)} (${fnum(C.peso_conceptos == null ? 30 : C.peso_conceptos, 0)} %). ` : ''}Clic para cambiar a mano">${fnum(n, dec)}${x.manual ? ' <span title="Cambiada a mano">✏️</span>' : ''}${x.comentario ? ' 💬' : ''}${a.entrega && x.entregado && n == null ? ' <span class="etq a">por calificar</span>' : ''}${x.conceptos_entregado && x.conceptos == null ? ' <span class="etq a">conceptos por calificar</span>' : ''}</td>`; }).join('')}
          <td class="num"><b>${fnum(f.final, dec)}</b></td><td>${resEtq(f.final, C)}</td></tr>`).join('') || `<tr><td colspan="${acts.length + 4}" class="ayuda">No hay ${T('aprendices')} con ese filtro.</td></tr>`}`;
      const ap = fs.filter((x) => x.aprobado === true).length, na = fs.filter((x) => x.aprobado === false).length, sn = fs.filter((x) => x.final == null).length;
      q('#auresu').innerHTML = `Resumen: <b>${ap} aprobados</b>, <b>${na} no aprobados</b>, <b>${sn} sin nota</b>.`;
      aplicarVocab(q('.au'));
    };
    pintar('Notas y aprobación', `<div class="au-entre"><div><h1>🏅 Notas y aprobación</h1><p class="sub">${h(N.nombre_taller)}${ACT && A1 && S.estado.ficha ? ' · ' + h(S.estado.ficha.nombre) : ''}. Cada práctica es una columna con una sola nota. Si la práctica pide entrega de conceptos, la nota de conceptos que usted pone en la entrega queda DENTRO de la nota de la práctica (no es otra calificación).</p></div>
      <div class="au-fila"><a class="btn sec" href="api/aula/notas.xlsx">⬇ Excel</a></div></div>
      ${sel ? `<div class="aviso">Viendo solo a un ${T('aprendiz')}. <a href="#/notas">Ver todos</a></div>` : ''}
      <div class="tarjeta"><h3 style="margin-top:0">Regla de aprobación</h3>
        <div class="au-regla">
          <label>Escala<select id="auesc"><option value="5">0 a 5</option><option value="10">0 a 10</option><option value="100">0 a 100</option></select></label>
          <label>Aprobado desde<input id="audes" inputmode="decimal" style="width:90px" value="${fnum(C.aprobado_desde, dec)}"></label>
          <label>El ${T('aprendiz')} ve<select id="auver"><option value="ambos">La nota y Aprobado / No aprobado</option><option value="resultado">Solo Aprobado / No aprobado</option></select></label>
          <label>Nota del taller<select id="aumod"><option value="promedio">Promedio de los ejercicios</option><option value="pesos">Promedio con pesos</option></select></label>
          <label>Conceptos dentro de la práctica<span style="display:flex;align-items:center;gap:4px"><input id="aupc" inputmode="numeric" style="width:60px" value="${fnum(C.peso_conceptos == null ? 30 : C.peso_conceptos, 0)}">%</span></label>
          <button class="btn" id="augc" style="align-self:flex-end">Guardar regla</button></div>
        <div class="au-barra"><span class="na" style="flex:${C.aprobado_desde}">0 a ${fnum(C.aprobado_desde - (dec ? 0.1 : 1), dec)} · ✘ No aprobado</span><span class="ap" style="flex:${C.escala - C.aprobado_desde}">${fnum(C.aprobado_desde, dec)} a ${fnum(C.escala, dec)} · ✔ Aprobado</span></div></div>
      <div class="au-fila"><select id="augf"><option value="">Todos los ${T('grupos_colab')}</option>${grupos.map((g) => `<option>${h(g)}</option>`).join('')}</select>
        <select id="auff"><option value="">Todos</option><option value="na">Solo No aprobados</option><option value="sn">Solo sin nota</option></select>
        <span class="ayuda">✏️ Clic en una nota para cambiarla a mano · clic en el título de una columna para su peso o para que no cuente.</span></div>
      <div class="tabla-env"><table class="au-tab" id="autab"></table></div>
      <div class="aviso ok" id="auresu"></div>
      ${(N.desactivadas || []).length ? `<div class="tarjeta"><h3 style="margin-top:0">🚫 Prácticas desactivadas</h3><p class="ayuda" style="margin-top:0">No salen en esta tabla ni en el Excel y no cuentan para la nota. No se borró nada: actívelas y vuelven con sus notas.</p>
        ${N.desactivadas.map((x) => `<div class="au-fila" style="justify-content:space-between;border-top:1px solid var(--au-borde);padding-top:6px"><b>${h(x.titulo)}</b><button class="btn sec peq" data-auestado="${h(x.ref)}" data-v="1" data-autit="${h(x.titulo)}">✅ Activar</button></div>`).join('')}</div>` : ''}`);
    q('#auesc').value = String(C.escala); q('#auver').value = C.ver; q('#aumod').value = C.modo;
    q('#augf').onchange = pinta; q('#auff').onchange = pinta;
    pinta();
    q('#augc').onclick = async () => {
      try { await api('notas/config', { body: { escala: q('#auesc').value, aprobado_desde: q('#audes').value, ver: q('#auver').value, modo: q('#aumod').value, peso_conceptos: q('#aupc').value } }); aviso('Regla guardada'); PAG.notas(p); } catch (e) { aviso(e.message, true); }
    };
    q('#autab').addEventListener('click', (ev) => {
      const td = ev.target.closest('[data-aunota]');
      if (td) {
        const f = filasT.find((x) => x.username === td.dataset.u), a = acts.find((x) => x.ref === td.dataset.aunota), x = f.notas[a.ref] || {};
        const w = ventana(`<h2 style="margin-top:0">✏️ ${h(f.nombre)}</h2><p class="sub">${h(a.titulo)}</p>
          ${x.auto != null ? `<p>Nota automática (contra la clave): <b>${fnum(x.auto, dec)}</b>${x.puntos ? ` · ${x.puntos} puntos cuadran` : ''}</p>` : a.entrega ? '' : '<p class="ayuda">Todavía no tiene nota automática.</p>'}
          <label class="au-campo">Nota a mano (vacía = usar la automática)<input id="aunm" inputmode="decimal" value="${x.manual ? fnum(x.nota, dec) : ''}"></label>
          <label class="au-campo">Comentario para el ${T('aprendiz')}<textarea id="aunc" rows="3">${h(x.comentario || '')}</textarea></label>
          <div class="au-fila" style="justify-content:flex-end"><button class="btn" id="aung">Guardar</button></div>`, 520);
        q('#aung', w).onclick = async () => {
          try { await api('notas/manual', { body: { ref: a.ref, username: f.username, nota: q('#aunm', w).value, comentario: q('#aunc', w).value } }); cerrarVentana(); PAG.notas(p); } catch (e) { aviso(e.message, true); }
        };
        return;
      }
      const th = ev.target.closest('[data-auact]');
      if (th) {
        const a = acts.find((x) => x.ref === th.dataset.auact);
        const w = ventana(`<h2 style="margin-top:0">${h(a.titulo)}</h2>
          <label class="au-chk"><input type="checkbox" id="auinc" ${a.incluir ? 'checked' : ''}> Cuenta para la nota del taller</label>
          <label class="au-campo">Peso (solo si la nota es «Promedio con pesos»)<input id="aupes" inputmode="decimal" value="${fnum(a.peso, 0)}"></label>
          <div class="au-fila" style="justify-content:space-between">${a.practica_ref ? '<span></span>' : `<button class="btn gris" data-auestado="${h(a.ref)}" data-v="0" data-autit="${h(a.titulo)}" title="No se borra nada: deja de salir en Notas y en el Excel">🚫 Desactivar (que no salga en Notas)</button>`}<button class="btn" id="auag">Guardar</button></div>`, 520);
        q('#auag', w).onclick = async () => {
          try { await api('notas/actividad', { body: { ref: a.ref, incluir: q('#auinc', w).checked, peso: q('#aupes', w).value } }); cerrarVentana(); PAG.notas(p); } catch (e) { aviso(e.message, true); }
        };
      }
    });
  };

  // ---------------------------------------------------------------- talleres y entregas
  // ------------------------------------------------------------------ taller (PDF) y entrega de cada práctica
  // No hay un módulo aparte: en «Ejercicios y prácticas» cada práctica trae su taller y la entrega de conceptos.
  PAG.talleres = (p) => (p[0] && esI() ? entregasDe(+p[0]) : location.replace(PRAC()));
  PAG.entregas = (p) => (p[0] && esI() ? entregasDe(+p[0]) : location.replace(PRAC()));

  async function talleresPorRef() {
    const r = await api('talleres');
    const m = {};
    r.talleres.forEach((t) => { if (t.ejercicio_ref && !m[t.ejercicio_ref]) m[t.ejercicio_ref] = t; });
    A.tpr = m;
    return { m, r };
  }
  // 2026-12-04: desactivar una práctica = no sale en Notas ni en el Excel (no se borra nada). En Activos además se cierra para los aprendices.
  const estaDesactivada = (ref) => !!(A.est && (A.est.desactivadas || []).includes(ref));
  const btnEstadoPractica0 = (ref, titulo) => esI() && /^(ej\d+|c_[\w-]+)$/.test(ref) ? (estaDesactivada(ref)
    ? `<span class="etq r">🚫 Desactivada: no sale en Notas</span><button class="btn sec peq" data-auestado="${h(ref)}" data-v="1" data-autit="${h(titulo)}">✅ Activar</button>`
    : `<button class="btn gris peq" data-auestado="${h(ref)}" data-v="0" data-autit="${h(titulo)}" title="No se borra nada: deja de salir en Notas y en el Excel">🚫 Desactivar</button>`) : '';
  async function cambiarEstadoPractica(ref, titulo, activa) {
    if (!activa && !confirm(`¿Desactivar «${titulo}»?\n\nNo se borra nada. Deja de salir en Notas y en el Excel${ACT ? ' y la práctica se cierra para los aprendices' : ' y los aprendices dejan de verla'}.\nLa puede volver a activar cuando quiera.`)) return false;
    await api('practicas/estado', { body: { ref, titulo, activa: !!activa } });
    if (ACT && !activa && /^ej\d+$/.test(ref)) {
      try { await fetch(`api/instructor/ejercicios/${ref.slice(2)}/practica`, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ activa: false }) }); } catch (e) { /* nada */ }
    }
    await estado(true);
    aviso(activa ? `Activada: «${titulo}» vuelve a salir en Notas${ACT ? '. Si quiere que los aprendices la vean, ábrala en Ejercicios.' : ''}` : `Desactivada: «${titulo}» ya no sale en Notas`);
    return true;
  }
  document.addEventListener('click', async (ev) => {
    const b = ev.target.closest('[data-auestado]');
    if (!b) return;
    ev.preventDefault();
    b.disabled = true;
    try { if (await cambiarEstadoPractica(b.dataset.auestado, b.dataset.autit || 'la práctica', b.dataset.v === '1')) { cerrarVentana(); recargarVista(); } }
    catch (e) { aviso(e.message, true); }
    b.disabled = false;
  });
  const estadoEnt = (t) => !t.recibe_entregas ? '' : t.calificado && t.calificado.nota != null ? `<span class="etq v">Conceptos calificados: ${fnum(t.calificado.nota)}</span>`
    : t.calificado && t.calificado.comentario && !t.mis_archivos.length ? '<span class="etq r">Devuelto para corregir</span>'
      : t.mis_archivos.length ? '<span class="etq v">✔ Entregado</span>' : t.vencido ? '<span class="etq r">Sin entregar · fecha vencida</span>' : '<span class="etq a">Por entregar</span>';
  function tira(ref, titulo, t, sinEstado) {
    const btnEstadoPractica = sinEstado ? () => '' : btnEstadoPractica0;
    if (esI()) {
      if (!t) return `<div class="au au-tira au-tira-v"><span>📄 Esta práctica todavía no tiene el taller.</span><div class="au-fila"><button class="btn peq" data-autsub="${h(ref)}" data-autit="${h(titulo)}">⬆ Subir el taller (PDF)</button>${btnEstadoPractica(ref, titulo)}</div></div>`;
      return `<div class="au au-tira"><div><div>📄 <b>Taller:</b> ${t.archivo ? h(t.archivo.nombre) : 'sin archivo'} <span class="ayuda">· ${t.vistos} lo han visto</span></div>
        <div>📤 <b>Entrega de conceptos:</b> ${t.recibe_entregas ? `${t.entregas} entregada${t.entregas === 1 ? '' : 's'}${t.fecha_limite ? ` · hasta ${fecha(t.fecha_limite)}` : ''}` : '<span class="ayuda">no pide entrega</span>'}</div></div>
        <div class="au-fila">${t.recibe_entregas ? `<a class="btn peq" href="#/entregas/${t.id}">📥 Entregas y notas (${t.entregas})</a>` : ''}<button class="btn sec peq" data-auver="${t.id}">👁 Ver</button><button class="btn sec peq" data-autsub="${h(ref)}" data-autit="${h(titulo)}">✏️ Cambiar el taller</button>${btnEstadoPractica(ref, titulo)}</div></div>`;
    }
    if (!t) return '';
    return `<div class="au au-tira"><div>📄 <b>Taller de la práctica</b> ${estadoEnt(t)}${t.fecha_limite && t.recibe_entregas ? `<div class="ayuda">📅 Entregar hasta ${fecha(t.fecha_limite)}</div>` : ''}</div>
      <div class="au-fila"><button class="btn sec peq" data-auver="${t.id}">👁 Ver el taller</button>${t.archivo ? `<a class="btn sec peq" href="${urlArchivo(t.archivo.id)}" download>⬇ PDF</a>` : ''}${t.recibe_entregas ? `<button class="btn peq" data-auentregar="${t.id}">📤 ${t.mis_archivos.length ? 'Ver mi entrega' : 'Entregar mi trabajo'}</button>` : ''}</div></div>`;
  }
  function recargarVista() {
    const p = location.hash.replace(/^#\/?/, '').split('/');
    try { if (ACT) ruta(); else if (PROPIAS.includes(p[0])) PAG[p[0]](p.slice(1)); } catch (e) { /* nada */ }
  }
  const camposTaller = (t, dflt) => `
        <label class="au-campo">Archivo del taller (PDF recomendado, máximo 10 MB)${t && t.archivo ? ` · hoy: <b>${h(t.archivo.nombre)}</b> (escoja otro solo si lo quiere cambiar)` : ''}<input type="file" name="archivo" accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.png,.jpg,.jpeg,.zip"></label>
        <label class="au-chk"><input type="checkbox" name="recibe_entregas" value="1" ${!t || t.recibe_entregas ? 'checked' : ''}> Los ${T('aprendices')} entregan un trabajo de conceptos (usted lo califica y sale en Notas al lado de la práctica)</label>
        <label class="au-campo">Fecha límite de la entrega (opcional)<input type="datetime-local" name="fecha_limite" value="${h(((t && t.fecha_limite) || '').slice(0, 16))}"></label>`;
  function editarTallerPractica(ref, titulo, t) {
    const w = ventana(`<h2 style="margin-top:0">📄 Taller de «${h(titulo)}»</h2>
      <p class="ayuda" style="margin-top:0">Al ${T('aprendiz')} le sale en una ventana cuando entra a esta práctica, lo puede descargar en PDF y entrega aquí mismo su trabajo de conceptos.</p>
      <form id="auft">${camposTaller(t)}
        <label class="au-campo">Instrucciones (opcional)<textarea name="descripcion" rows="3" placeholder="Qué deben entregar, cómo…">${h((t && t.descripcion) || '')}</textarea></label>
        <label class="au-chk"><input type="checkbox" name="mostrar_al_entrar" value="1" ${!t || t.mostrar_al_entrar ? 'checked' : ''}> Mostrarlo en una ventana al entrar a la práctica</label>
        ${t ? '<label class="au-chk"><input type="checkbox" name="volver_a_mostrar" value="1"> Volver a mostrarlo a todos (por ejemplo, si cambió el PDF)</label>' : ''}
        <input type="hidden" name="titulo" value="${h((t && t.titulo) || titulo)}"><input type="hidden" name="ejercicio_ref" value="${h(ref)}">
        <input type="hidden" name="publicado" value="1"><input type="hidden" name="id" value="${t ? t.id : ''}">
        <div class="au-fila" style="justify-content:space-between">${t ? '<button type="button" class="btn gris" id="auftq">🗑 Quitar el taller</button>' : '<span></span>'}<button class="btn" id="auftg">${t ? 'Guardar cambios' : 'Subir el taller'}</button></div></form>`, 620);
    q('#auft', w).onsubmit = async (ev) => {
      ev.preventDefault();
      const fd = new FormData(q('#auft', w));
      if (!t && !(fd.get('archivo') && fd.get('archivo').name)) { aviso('Escoja el archivo del taller (PDF)', true); return; }
      const bt = q('#auftg', w); bt.disabled = true; bt.textContent = 'Subiendo…';
      try { await api('talleres', { form: fd }); cerrarVentana(); aviso('Taller guardado en la práctica'); await estado(true); repintarMenu(); recargarVista(); }
      catch (e) { aviso(e.message, true); bt.disabled = false; bt.textContent = 'Guardar'; }
    };
    if (q('#auftq', w)) q('#auftq', w).onclick = async () => {
      if (!confirm('¿Quitar el taller de esta práctica? Las entregas que tenga quedan guardadas pero ya no se ven.')) return;
      try { await api(`talleres/${t.id}/borrar`, { body: {} }); cerrarVentana(); aviso('Taller quitado'); await estado(true); recargarVista(); } catch (e) { aviso(e.message, true); }
    };
  }

  // ventana de entrega del aprendiz (como Classroom), desde la práctica, sus notas o la ventana del taller
  async function entregarVentana(tid) {
    const r = await api('talleres');
    const t = r.talleres.find((x) => x.id === +tid);
    if (!t) return aviso('Ese taller ya no está disponible', true);
    const cal = t.calificado && t.calificado.nota != null;
    const w = ventana(`<h2 style="margin-top:0">📤 Mi entrega · ${h(t.titulo)}</h2>
      <div class="au-fila">${estadoEnt(t)}${t.fecha_limite ? `<span class="ayuda">📅 Entregar hasta ${fecha(t.fecha_limite)}${t.vencido ? ' (ya pasó la fecha)' : ''}</span>` : ''}<button class="btn sec peq" data-auver="${t.id}" style="margin-left:auto">👁 Ver el taller</button></div>
      ${t.descripcion ? `<div class="au-desc">${h(t.descripcion).replace(/\n/g, '<br>')}</div>` : ''}
      ${t.calificado && t.calificado.comentario ? `<div class="aviso">💬 <b>${T('Instructor')}:</b> ${h(t.calificado.comentario)}</div>` : ''}
      <div class="au-ent"><b>Archivos entregados</b>
        ${t.mis_archivos.length ? `<ul class="au-lista">${t.mis_archivos.map((a) => `<li>📎 <a href="${urlArchivo(a.archivo_id)}" download>${h(a.nombre)}</a> <span class="ayuda">${peso(a.tamano)} · ${fecha(a.fecha)}</span> ${cal ? '' : `<button class="au-xs" data-auquitar="${a.id}" title="Quitar">✕</button>`}</li>`).join('')}</ul>` : '<p class="ayuda" style="margin:4px 0">Todavía no ha subido nada.</p>'}
        ${cal ? `<p class="ayuda">El ${T('instructor')} ya calificó su entrega. Si necesita cambiarla, pídale que se la devuelva.</p>` : `<form class="au-subir" id="ausub"><input type="file" name="archivo" multiple accept=".pdf,.doc,.docx,.xls,.xlsx,.xlsm,.ppt,.pptx,.png,.jpg,.jpeg,.zip,.csv,.txt,.odt,.ods">
          <input name="comentario" placeholder="Comentario para el ${T('instructor')} (opcional)" value="${h(t.comentario_ap || '')}">
          <button class="btn">📤 ${t.mis_archivos.length ? 'Agregar o volver a entregar' : 'Entregar'}</button></form><div class="ayuda">PDF, Word, Excel, PowerPoint, imágenes o ZIP · máximo 10 MB por archivo.</div>`}</div>`, 680);
    w.addEventListener('click', async (ev) => {
      const v = ev.target.closest('[data-auver]');
      if (v) return verTaller(v.dataset.auver);
      const x = ev.target.closest('[data-auquitar]');
      if (x && confirm('¿Quitar este archivo de su entrega?')) { try { await api(`entregas/archivo/${x.dataset.auquitar}/quitar`, { body: {} }); entregarVentana(tid); recargarVista(); } catch (e) { aviso(e.message, true); } }
    });
    const f = q('#ausub', w);
    if (f) f.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const bt = f.querySelector('button'); bt.disabled = true; bt.textContent = 'Subiendo…';
      try { const d = await api(`entregas/${tid}`, { form: new FormData(f) }); aviso(d.subidos ? `Entregado (${d.subidos} archivo${d.subidos === 1 ? '' : 's'})` : 'Comentario guardado'); await estado(true); repintarMenu(); entregarVentana(tid); recargarVista(); }
      catch (e) { aviso(e.message, true); bt.disabled = false; bt.textContent = '📤 Entregar'; }
    });
  }

  // Activos: el taller y la entrega van dentro de «Ejercicios y prácticas» (lista, detalle y crear/editar ejercicio)
  if (ACT && typeof RUTAS.ejercicios === 'function') {
    const ejAntes = RUTAS.ejercicios;
    RUTAS.ejercicios = async (p) => {
      await ejAntes(p);
      p = p || [];
      try {
        const { m } = await talleresPorRef();
        if (!p[0]) {
          qq('.tarjeta').forEach((card) => {
            if (card.querySelector('.au-tira') || card.closest('.au-tira')) return;
            const el = card.querySelector('[data-edx], [data-prac], a[href^="#/ejercicios/"]');
            if (!el) return;
            const id = el.dataset.edx || el.dataset.prac || el.getAttribute('href').split('/')[2];
            const tit = (card.querySelector('h3') || {}).textContent || 'la práctica';
            const html = id ? tira('ej' + id, tit.trim(), m['ej' + id]) : '';
            if (html) card.insertAdjacentHTML('beforeend', html);
          });
          const h1 = q('main h1') || q('h1');
          if (h1 && esI() && !q('#auejay')) h1.parentElement.insertAdjacentHTML('beforeend', `<p class="ayuda" id="auejay">📄 Cada práctica tiene su <b>taller en PDF</b> (le sale al ${T('aprendiz')} al entrar a la práctica) y la <b>entrega de conceptos</b>. En Notas salen juntas: la práctica contra la clave y los conceptos que usted califica.</p>`);
        } else {
          const h1 = q('main h1') || q('h1');
          const html = tira('ej' + p[0], h1 ? h1.textContent.trim() : 'la práctica', m['ej' + p[0]]);
          if (h1 && html && !q('.au-tira')) h1.insertAdjacentHTML('afterend', html);
        }
        aplicarVocab();
      } catch (e) { console.error('aula tiras', e); }
    };
  }
  if (ACT && typeof formEjercicio === 'function') {
    const feAntes = formEjercicio;
    formEjercicio = async function (x) {
      await feAntes.apply(this, arguments);
      try {
        x = x || {};
        const { m } = await talleresPorRef();
        const t = x.id ? m['ej' + x.id] : null;
        const box = q('#fex');
        if (!box || q('#aufex')) return;
        const acc = [...box.querySelectorAll(':scope > .acciones')].pop();
        acc.insertAdjacentHTML('beforebegin', `<div class="au tarjeta" id="aufex" style="margin:8px 0;padding:12px"><b>📄 Taller de la práctica (PDF)</b> ${t && t.archivo ? `<span class="etq v">cargado: ${h(t.archivo.nombre)}</span>` : '<span class="etq">sin taller</span>'}
          <p class="ayuda" style="margin:4px 0 8px">Al ${T('aprendiz')} le sale en una ventana cuando entra a la práctica y lo puede descargar. Su trabajo de conceptos lo entrega aquí mismo y en Notas sale al lado de la nota de la práctica.</p>${camposTaller(t)}</div>`);
        aplicarVocab();
        q('#bgex').addEventListener('click', () => {
          const c = q('#aufex');
          A.fexPend = { ejId: x.id || null, t, f: c.querySelector('[name=archivo]').files[0] || null, ent: c.querySelector('[name=recibe_entregas]').checked,
            lim: c.querySelector('[name=fecha_limite]').value, titulo: (q('#fex [name=titulo]') || {}).value || 'Práctica' };
        }, true);
      } catch (e) { console.error('aula form ejercicio', e); }
    };
    const apiApp = window.api;
    window.api = async function (url, opt) {
      const r = await apiApp.apply(this, arguments);
      const P = A.fexPend;
      if (P && /^instructor\/ejercicios(\/\d+)?$/.test(url) && opt && (opt.method === 'POST' || opt.method === 'PUT')) {
        A.fexPend = null;
        const id = P.ejId || (r && r.id);
        const cambia = P.f || (P.t && (!!P.t.recibe_entregas !== P.ent || (P.t.fecha_limite || '').slice(0, 16) !== P.lim || P.t.titulo !== P.titulo));
        if (id && cambia) {
          const fd = new FormData();
          fd.append('titulo', P.titulo); fd.append('ejercicio_ref', 'ej' + id); fd.append('publicado', '1');
          fd.append('mostrar_al_entrar', !P.t || P.t.mostrar_al_entrar ? '1' : '0');
          if (P.ent) fd.append('recibe_entregas', '1');
          fd.append('fecha_limite', P.lim || '');
          if (P.t) { fd.append('id', P.t.id); fd.append('descripcion', P.t.descripcion || ''); if (P.f) fd.append('volver_a_mostrar', '1'); }
          if (P.f) fd.append('archivo', P.f);
          try { await api('talleres', { form: fd }); await estado(true); } catch (e) { aviso('El ejercicio se guardó, pero el taller no: ' + e.message, true); }
        }
      }
      return r;
    };
  }

  // Costos: «Ejercicios y prácticas» en el aula, con el taller y la entrega de cada ejercicio del curso
  PAG.practicas = async () => {
    if (ACT) return location.replace('#/ejercicios');
    if (esI()) return practicasCostosInstr();
    const { m, r } = await talleresPorRef();
    const lista = r.ejercicios || [];
    pintar('Ejercicios y prácticas', `<h1>🧪 Ejercicios y prácticas</h1><p class="sub">${esI() ? `Cada ejercicio del curso tiene aquí su <b>taller en PDF</b> y la <b>entrega de conceptos</b>. El ejercicio se califica solo contra la clave y la entrega la califica usted; en Notas salen juntas.` : `Aquí está el taller de cada ejercicio. Véalo o descárguelo, haga el ejercicio en su empresa y entregue su trabajo de conceptos.`}</p>
      ${lista.map((e) => `<div class="tarjeta au-tc"><div class="au-entre"><h3 style="margin:0">🧪 ${h(e.titulo)}</h3>${!esI() && e.id ? `<a class="btn sec peq" href="#/ejercicio/${e.id}">Hacer el ejercicio</a>` : ''}</div>
        ${tira(e.ref, e.titulo, m[e.ref]) || `<p class="ayuda" style="margin:8px 0 0">El ${T('instructor')} todavía no subió el taller de este ejercicio.</p>`}</div>`).join('')
        || `<div class="aviso">${esI() ? 'Todavía no hay ejercicios en las empresas.' : 'Su empresa todavía no tiene ejercicios.'}</div>`}
      ${esI() ? '<p class="ayuda" id="auesp"></p>' : ''}`);
    if (esI()) api('espacio').then((d) => { if (q('#auesp')) q('#auesp').textContent = `Espacio usado por talleres y entregas: ${peso(d.bytes)}. La cuenta gratuita del servidor tiene 512 MB en total.`; }).catch(() => {});
  };
  // Costos II · 2026-12-04: el instructor crea, desactiva y elimina prácticas (cada Grupo Colaborativo tiene su copia en su empresa)
  async function practicasCostosInstr() {
    const [{ m }, P] = await Promise.all([talleresPorRef(), api('costos/practicas')]);
    await estado(true);
    const emps = P.empresas, grupos = emps.filter((e) => !e.ejemplo);
    const etqTipo = (x) => x.plan ? '<span class="etq">Plan de clases · Mi Fábrica</span>' : x.creada ? '<span class="etq v">Creada por usted</span>' : x.evaluacion ? '<span class="etq a">Evaluación</span>' : '<span class="etq">Ejercicio suelto</span>';
    const tarjeta = (x) => {
      const enG = x.ejercicios.filter((e) => !e.ejemplo), faltan = grupos.filter((g) => !x.ejercicios.some((e) => e.empresa_id === g.id));
      return `<div class="tarjeta au-tc ${x.activa ? '' : 'au-pdes'}" data-pref="${h(x.ref)}">
        <div class="au-entre"><div><h3 style="margin:0">${x.activa ? '🧪' : '🚫'} ${h(x.titulo)}</h3>
          <div class="ayuda">${h(x.tipo_nombre)} · ${etqTipo(x)} ${x.activa ? '<span class="etq v">Activa: sale en Notas</span>' : '<span class="etq r">Desactivada: los aprendices no la ven y no sale en Notas</span>'}</div>
          <div class="ayuda" style="margin-top:4px">Está en ${enG.length} de ${grupos.length} empresas${x.ejercicios.some((e) => e.ejemplo) ? ' + la empresa de ejemplo' : ''}: ${x.ejercicios.map((e) => `<a href="#/ejercicio/${e.id}">${h(e.empresa)}</a>`).join(', ')}${faltan.length ? `<br>Le falta a: ${faltan.map((g) => h(g.nombre)).join(', ')}` : ''}</div></div>
          <div class="au-fila">${x.activa ? `<button class="btn gris peq" data-auestado="${h(x.ref)}" data-v="0" data-autit="${h(x.titulo)}">🚫 Desactivar</button>` : `<button class="btn peq" data-auestado="${h(x.ref)}" data-v="1" data-autit="${h(x.titulo)}">✅ Activar</button>`}
            ${faltan.length && !x.plan ? `<button class="btn sec peq" data-pagregar="${h(x.ref)}">➕ Ponerla en las que faltan</button>` : ''}
            ${x.ref === 'c_fabrica' ? '' : `<button class="btn rojo peq" data-pborrar="${h(x.ref)}">🗑 Eliminar</button>`}</div></div>
        ${tira(x.ref, x.titulo, m[x.ref], true) || ''}</div>`;
    };
    const act = P.practicas.filter((x) => x.activa), des = P.practicas.filter((x) => !x.activa);
    pintar('Ejercicios y prácticas', `<div class="au-entre"><div><h1>🧪 Ejercicios y prácticas</h1>
      <p class="sub">Cada práctica es una columna de Notas. Cada ${T('Grupo_colab')} la hace en su propia empresa. Aquí puede <b>crear</b> una práctica nueva, <b>desactivarla</b> (no se borra nada: los ${T('aprendices')} dejan de verla y no sale en Notas ni en el Excel) o <b>eliminarla</b>. También el taller en PDF y la entrega de conceptos de cada una.</p></div>
      <div class="au-fila"><button class="btn" id="aupnueva">➕ Crear práctica</button></div></div>
      ${act.map(tarjeta).join('') || '<div class="aviso">No hay prácticas activas.</div>'}
      ${des.length ? `<h2 style="margin:18px 0 6px">🚫 Desactivadas (${des.length})</h2>${des.map(tarjeta).join('')}` : ''}
      <p class="ayuda" id="auesp"></p>`);
    api('espacio').then((d) => { if (q('#auesp')) q('#auesp').textContent = `Espacio usado por talleres y entregas: ${peso(d.bytes)}. La cuenta gratuita del servidor tiene 512 MB en total.`; }).catch(() => {});
    q('#aupnueva').onclick = () => crearPracticaCostos(P);
    qq('[data-pborrar]').forEach((b) => { b.onclick = () => borrarPracticaCostos(P.practicas.find((x) => x.ref === b.dataset.pborrar)); });
    qq('[data-pagregar]').forEach((b) => { b.onclick = async () => {
      const x = P.practicas.find((y) => y.ref === b.dataset.pagregar), base = x.ejercicios.find((e) => !e.ejemplo) || x.ejercicios[0];
      const faltan = grupos.filter((g) => !x.ejercicios.some((e) => e.empresa_id === g.id));
      if (!confirm(`¿Poner «${x.titulo}» en ${faltan.map((g) => g.nombre).join(', ')}?\n\nSe copia el enunciado de ${base.empresa}, sin los cálculos.`)) return;
      b.disabled = true;
      try {
        const r = await api('costos/practicas', { body: { titulo: x.titulo, ref: x.ref, fuente: { clase: 'ejercicio', id: base.id }, empresas: faltan.map((g) => g.id), conservar_ref: true } });
        aviso(`Listo: creada en ${r.creados} empresa(s)`); practicasCostosInstr();
      } catch (e) { aviso(e.message, true); b.disabled = false; }
    }; });
  }

  function crearPracticaCostos(P) {
    const grupos = P.empresas.filter((e) => !e.ejemplo), ej = P.empresas.find((e) => e.ejemplo);
    const w = ventana(`<h2 style="margin-top:0">➕ Crear práctica</h2>
      <p class="ayuda" style="margin-top:0">Se crea el ejercicio en la empresa de cada ${T('Grupo_colab')} que escoja, sin cálculos: ellos lo desarrollan. Sale como una columna nueva en Notas.</p>
      <form id="aupf">
        <label class="au-campo">Nombre de la práctica<input name="titulo" required placeholder="Ej. Práctica · Costos por procesos · Lácteos del Valle"></label>
        <label class="au-campo">¿De dónde salen los datos?<select name="clase">
          <option value="ejemplo">Ejemplo de clase del sistema de costeo</option>
          <option value="blanco">En blanco (cada grupo escribe los datos)</option>
          <option value="ejercicio">Copia de un ejercicio que ya existe (sin los cálculos)</option>
          ${P.banco.length ? '<option value="banco">Del banco de ejercicios de la evaluación</option>' : ''}</select></label>
        <label class="au-campo" data-c="tipo">Sistema de costeo<select name="tipo">${Object.entries(P.tipos).filter(([k]) => k !== 'fabrica').map(([k, v]) => `<option value="${k}">${h(v)}</option>`).join('')}</select></label>
        <label class="au-campo" data-c="ejercicio" hidden>Ejercicio para copiar<select name="ejercicio">${P.fuentes.map((f) => `<option value="${f.id}">${h(f.empresa)} · ${h(f.titulo)}</option>`).join('')}</select></label>
        <label class="au-campo" data-c="banco" hidden>Ejercicio del banco<select name="banco">${P.banco.map((b) => `<option value="${b.id}">${h(P.tipos[b.tipo] || b.tipo)} · ${h(b.titulo)}</option>`).join('')}</select></label>
        <div class="au-campo">Empresas que la reciben
          <div class="au-fila" style="flex-direction:column;align-items:flex-start;gap:2px">${grupos.map((g) => `<label class="au-chk"><input type="checkbox" name="emp" value="${g.id}" checked> ${h(g.nombre)} <span class="ayuda">(${g.aprendices} ${T('aprendices')})</span></label>`).join('')}
          ${ej ? `<label class="au-chk"><input type="checkbox" name="emp" value="${ej.id}"> ${h(ej.nombre)} <span class="ayuda">(su empresa de ejemplo, para resolverla usted)</span></label>` : ''}</div></div>
        <div class="au-fila" style="justify-content:flex-end"><button class="btn" id="aupg">Crear la práctica</button></div></form>`, 640);
    const f = q('#aupf', w);
    const ver = () => { const c = f.clase.value; q('[data-c="tipo"]', w).hidden = !(c === 'ejemplo' || c === 'blanco'); q('[data-c="ejercicio"]', w).hidden = c !== 'ejercicio'; q('[data-c="banco"]', w).hidden = c !== 'banco'; };
    f.clase.onchange = ver; ver();
    f.onsubmit = async (ev) => {
      ev.preventDefault();
      const c = f.clase.value, tipo = f.tipo.value;
      const empresas = qq('input[name="emp"]:checked', f).map((i) => +i.value);
      if (!empresas.length) return aviso('Escoja al menos una empresa', true);
      const body = { titulo: f.titulo.value.trim(), tipo, empresas, fuente: { clase: c } };
      if (c === 'ejercicio') body.fuente.id = +f.ejercicio.value;
      if (c === 'banco') body.fuente.id = +f.banco.value;
      if (c === 'ejemplo' || c === 'blanco') {
        const pl = window.Costos && Costos.plantillas[tipo];
        body.data = pl ? (c === 'ejemplo' && pl.ejemplo ? pl.ejemplo() : pl.blanco()) : {};
      }
      const bt = q('#aupg', w); bt.disabled = true; bt.textContent = 'Creando…';
      try { const r = await api('costos/practicas', { body }); cerrarVentana(); aviso(`Práctica creada en ${r.creados} empresa(s)`); practicasCostosInstr(); }
      catch (e) { aviso(e.message, true); bt.disabled = false; bt.textContent = 'Crear la práctica'; }
    };
  }

  function borrarPracticaCostos(x) {
    const w = ventana(`<h2 style="margin-top:0">🗑 Eliminar «${h(x.titulo)}»</h2>
      <div class="aviso">Se borra el ejercicio en las empresas que marque, con lo que el grupo haya escrito. Queda una copia en el historial de cada empresa. ${x.plan ? '<br><b>Ojo:</b> es del Plan de clases (Mi Fábrica): si la elimina, el grupo puede volver a empezarla desde el plan.' : ''}<br>Si solo quiere que no salga en Notas, mejor <b>desactívela</b>: no se pierde nada.</div>
      <div class="au-fila" style="flex-direction:column;align-items:flex-start;gap:2px;margin:10px 0">${x.ejercicios.map((e) => `<label class="au-chk"><input type="checkbox" name="pe" value="${e.id}" checked> ${h(e.empresa)} <span class="ayuda">· ${h(e.titulo)}</span></label>`).join('')}</div>
      <label class="au-campo">Para confirmar escriba <b>ELIMINAR</b><input id="aupconf" autocomplete="off"></label>
      <div class="au-fila" style="justify-content:space-between"><button class="btn gris" data-auestado="${h(x.ref)}" data-v="0" data-autit="${h(x.titulo)}" ${x.activa ? '' : 'hidden'}>🚫 Mejor desactivarla</button><button class="btn rojo" id="aupb">🗑 Eliminar</button></div>`, 600);
    q('#aupb', w).onclick = async () => {
      if (q('#aupconf', w).value.trim().toUpperCase() !== 'ELIMINAR') return aviso('Escriba ELIMINAR para confirmar', true);
      const ids = qq('input[name="pe"]:checked', w).map((i) => +i.value);
      if (!ids.length) return aviso('Marque al menos una empresa', true);
      const todas = ids.length === x.ejercicios.length;
      try { const r = await api('costos/practicas/borrar', { body: { ref: x.ref, ejercicios: todas ? [] : ids } }); cerrarVentana(); aviso(`Eliminada en ${r.borrados} empresa(s)`); practicasCostosInstr(); }
      catch (e) { aviso(e.message, true); }
    };
  }

  // clics de las tiras (en páginas del aula y en las del sistema)
  document.addEventListener('click', (ev) => {
    const en = ev.target.closest('[data-auentregar]');
    if (en) { ev.preventDefault(); return entregarVentana(en.dataset.auentregar); }
    const su = ev.target.closest('[data-autsub]');
    if (su) { ev.preventDefault(); return editarTallerPractica(su.dataset.autsub, su.dataset.autit, (A.tpr || {})[su.dataset.autsub]); }
    const v = ev.target.closest('.au-tira [data-auver]');
    if (v) { ev.preventDefault(); return verTaller(v.dataset.auver); }
  });

  async function entregasDe(tid) {
    const r = await api(`entregas/${tid}`);
    const t = r.taller, C = r.config, dec = C.escala >= 20 ? 0 : 1;
    const ent = r.filas.filter((x) => x.archivos.length).length;
    pintar('Entregas', `<div class="au-entre"><div><a href="${PRAC()}" class="ayuda">← Ejercicios y prácticas</a><h1>📥 ${h(t.titulo)}</h1>
      <p class="sub">${ent} de ${r.filas.length} ${T('aprendices')} entregaron${t.fecha_limite ? ` · fecha límite ${fecha(t.fecha_limite)}` : ''}. La nota que ponga aquí pasa a «Notas y aprobación».</p></div>
      <div class="au-fila">${ent ? `<a class="btn sec" href="api/aula/entregas/${tid}/todo.zip">⬇ Descargar todo (.zip)</a>` : ''}<button class="btn sec" data-auver="${tid}">👁 Ver el taller</button></div></div>
      <div class="au-fila"><select id="auef"><option value="">Todos</option><option value="si">Entregaron</option><option value="no">No han entregado</option><option value="cal">Por calificar</option></select></div>
      <div class="tabla-env"><table class="au-tab"><tr><th>${T('Aprendiz')}</th><th>${T('Grupo_colab')}</th><th>Archivos</th><th>Entregó</th><th>Nota (0 a ${fnum(C.escala, 0)})</th><th>Observación</th><th></th></tr>
      ${r.filas.map((f) => `<tr data-ef="${f.archivos.length ? 'si' : 'no'}${f.archivos.length && f.nota == null ? ' cal' : ''}"><td><b>${h(f.nombre)}</b>${f.comentario_ap ? `<div class="ayuda">💬 ${h(f.comentario_ap)}</div>` : ''}</td><td>${h(f.grupo)}</td>
        <td>${f.archivos.map((a) => `<div>📎 <a href="${urlArchivo(a.archivo_id, a.ext === 'pdf' ? 1 : 0)}" target="_blank" rel="noopener">${h(a.nombre)}</a> <span class="ayuda">${peso(a.tamano)}</span></div>`).join('') || '<span class="ayuda">—</span>'}</td>
        <td>${f.ultima ? `${fecha(f.ultima)}${f.tarde ? ' <span class="etq r">tarde</span>' : ''}` : '<span class="etq">Sin entregar</span>'}${f.devuelto ? '<div><span class="etq a">devuelto</span></div>' : ''}</td>
        <td><input class="au-in" data-n="${h(f.username)}" inputmode="decimal" value="${f.nota == null ? '' : fnum(f.nota, dec)}" style="width:70px"></td>
        <td><input class="au-in" data-o="${h(f.username)}" value="${h(f.obs)}" placeholder="Comentario"></td>
        <td style="white-space:nowrap"><button class="btn peq" data-aug="${h(f.username)}">Guardar</button> ${f.archivos.length ? `<button class="btn gris peq" data-audev="${h(f.username)}" title="Que lo corrija y lo vuelva a entregar">↩</button>` : ''}</td></tr>`).join('')}
      </table></div>`);
    q('#auef').onchange = () => { const v = q('#auef').value; qq('tr[data-ef]').forEach((tr) => { tr.style.display = !v || tr.dataset.ef.split(' ').includes(v) ? '' : 'none'; }); };
    q('.au').addEventListener('click', async (ev) => {
      const v = ev.target.closest('[data-auver]');
      if (v) return verTaller(v.dataset.auver);
      const g = ev.target.closest('[data-aug]');
      if (g) {
        const us = g.dataset.aug;
        try { await api('notas/manual', { body: { ref: 't' + tid, username: us, nota: q(`[data-n="${CSS.escape(us)}"]`).value, comentario: q(`[data-o="${CSS.escape(us)}"]`).value } }); aviso('Nota guardada'); await estado(true); repintarMenu(); }
        catch (e) { aviso(e.message, true); }
      }
      const d = ev.target.closest('[data-audev]');
      if (d) {
        const us = d.dataset.audev, obs = q(`[data-o="${CSS.escape(us)}"]`).value.trim();
        if (!obs) { aviso('Escriba en «Observación» qué debe corregir y vuelva a oprimir ↩', true); q(`[data-o="${CSS.escape(us)}"]`).focus(); return; }
        try { await api(`entregas/${tid}/devolver`, { body: { username: us, comentario: obs } }); aviso('Devuelto: el aprendiz puede volver a entregar'); entregasDe(tid); } catch (e) { aviso(e.message, true); }
      }
    });
  }


  // ---------------------------------------------------------------- institución y palabras
  const ETQ_VOCAB = [['institucion', 'Institución'], ['instructor', 'Quien enseña'], ['instructores', '…en plural'], ['aprendiz', 'Quien aprende'], ['aprendices', '…en plural'],
    ['ficha', 'El grupo de clase (ficha)'], ['fichas', '…en plural'], ['ambiente', 'Dónde se da la clase'], ['competencia', 'Lo que se enseña'],
    ['grupo_colab', 'Equipo de trabajo'], ['grupos_colab', '…en plural']];
  async function editarVocab() {
    const e = await estado(true);
    const v = e.vocabulario;
    const w = ventana(`<h2 style="margin-top:0">🗣 Institución y palabras</h2>
      <p class="sub">El taller nació para el SENA. Si lo usa en un colegio, universidad u otra institución, cambie las palabras y todos las verán así en los 3 talleres.</p>
      <div class="au-fila"><label class="au-chk"><input type="radio" name="aupr" value="sena" ${v.preset === 'sena' ? 'checked' : ''}> SENA (instructor, aprendiz, ficha, ambiente de formación, competencia…)</label></div>
      <div class="au-fila"><label class="au-chk"><input type="radio" name="aupr" value="otra" ${v.preset !== 'sena' ? 'checked' : ''}> Otra institución (docente, estudiante, grupo, aula, asignatura…) · puede cambiar cada palabra</label></div>
      <div class="au-vgrid" id="auvg">${ETQ_VOCAB.map(([k, t]) => `<label class="au-campo">${t}<input data-k="${k}" value="${h(v.terminos[k] || '')}"></label>`).join('')}</div>
      <div class="au-fila" style="justify-content:flex-end"><button class="btn" id="auvgu">Guardar</button></div>`, 720);
    const OTRA = { instructor: 'docente', instructores: 'docentes', aprendiz: 'estudiante', aprendices: 'estudiantes', ficha: 'grupo', fichas: 'grupos', ambiente: 'aula', competencia: 'asignatura', grupo_colab: 'equipo de trabajo', grupos_colab: 'equipos de trabajo', institucion: '' };
    const upd = () => { const sena = q('input[name="aupr"]:checked', w).value === 'sena'; qq('#auvg input', w).forEach((i) => { i.disabled = sena; }); };
    qq('input[name="aupr"]', w).forEach((r) => r.addEventListener('change', () => { if (r.value === 'otra' && r.checked && v.preset === 'sena') qq('#auvg input', w).forEach((i) => { i.value = OTRA[i.dataset.k]; }); upd(); }));
    upd();
    q('#auvgu', w).onclick = async () => {
      const terminos = {}; qq('#auvg input', w).forEach((i) => { terminos[i.dataset.k] = i.value; });
      try { await api('vocabulario', { body: { preset: q('input[name="aupr"]:checked', w).value, terminos } }); cerrarVentana(); location.reload(); } catch (er) { aviso(er.message, true); }
    };
  }

  // ---------------------------------------------------------------- vocabulario en pantalla
  let REEMP = null;
  function construirReemplazos() {
    const v = A.est && A.est.vocabulario;
    if (!v || v.preset === 'sena') { REEMP = null; return; }
    const t = v.terminos, may = (s) => s ? s[0].toUpperCase() + s.slice(1) : s;
    const fem = (s) => /a$|ión$|dad$/.test((s || '').split(' ')[0]);
    const art = (s, def) => (fem(s) ? def[1] : def[0]);
    const pares = [];
    const add = (de, a) => { if (a != null && a !== '') { pares.push([de, a]); pares.push([may(de), may(a)]); } };
    // con artículo primero (el género puede cambiar: «la ficha» → «el grupo»)
    for (const [d0, d1] of [['la', ['el', 'la']], ['una', ['un', 'una']], ['esta', ['este', 'esta']], ['esa', ['ese', 'esa']], ['nueva', ['nuevo', 'nueva']], ['otra', ['otro', 'otra']], ['cada', ['cada', 'cada']], ['su', ['su', 'su']], ['de la', ['del', 'de la']]]) add(`${d0} ficha`, `${art(t.ficha, d1)} ${t.ficha}`);
    for (const [d0, d1] of [['las', ['los', 'las']], ['otras', ['otros', 'otras']]]) add(`${d0} fichas`, `${art(t.fichas, d1)} ${t.fichas}`);
    add('ambiente de formación', t.ambiente); add('ambientes de formación', t.ambiente + 's');
    add('Grupos Colaborativos', t.grupos_colab); add('Grupo Colaborativo', t.grupo_colab);
    add('instructores', t.instructores); add('instructor', t.instructor); add('instructora', t.instructor);
    add('aprendices', t.aprendices); add('aprendiz', t.aprendiz);
    add('fichas', t.fichas); add('ficha', t.ficha); add('competencias', t.competencia + 's'); add('competencia', t.competencia);
    if (t.institucion) pares.push(['SENA', t.institucion]);
    const mapa = new Map(pares);
    const claves = [...mapa.keys()].sort((a, b) => b.length - a.length).map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    REEMP = { re: new RegExp(`(^|[^\\wáéíóúñÁÉÍÓÚÑ])(${claves.join('|')})(?=$|[^\\wáéíóúñÁÉÍÓÚÑ])`, 'g'), mapa };
  }
  function cambiar(s) { return s.replace(REEMP.re, (m, a, b) => a + (REEMP.mapa.get(b) || b)); }
  function aplicarVocab(raiz) {
    if (!A.est) return;
    if (REEMP === null && A.est.vocabulario && A.est.vocabulario.preset !== 'sena') construirReemplazos();
    if (!REEMP) return;
    const r = raiz || document.body;
    const tw = document.createTreeWalker(r, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (n.parentElement && /^(SCRIPT|STYLE|TEXTAREA|CODE|PRE)$/.test(n.parentElement.tagName)) || !n.nodeValue.trim() ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT });
    const ns = [];
    while (tw.nextNode()) ns.push(tw.currentNode);
    ns.forEach((n) => { const v = cambiar(n.nodeValue); if (v !== n.nodeValue) n.nodeValue = v; });
    qq('[placeholder],[title]', r).forEach((el) => { ['placeholder', 'title'].forEach((k) => { const v = el.getAttribute(k); if (v) { const c = cambiar(v); if (c !== v) el.setAttribute(k, c); } }); });
    if (r === document.body) { const c = cambiar(document.title); if (c !== document.title) document.title = c; }
  }
  let obsT = null;
  const obs = new MutationObserver(() => { if (!REEMP) return; clearTimeout(obsT); obsT = setTimeout(() => { obs.disconnect(); aplicarVocab(); obs.observe(document.body, { childList: true, subtree: true }); }, 60); });

  // ---------------------------------------------------------------- clics generales
  document.addEventListener('click', async (ev) => {
    const v = ev.target.closest('[data-auvocab]');
    if (v) { ev.preventDefault(); return editarVocab(); }
    const en = ev.target.closest('[data-auentrar]');
    if (en) {
      ev.preventDefault();
      try { await (await fetch(`api/instructor/entrar_como/${en.dataset.auentrar}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).json(); location.hash = '#/'; if (typeof iniciar === 'function') await iniciar(); } catch (e) { aviso(e.message, true); }
    }
    if (COS) {
      const c = ev.target.closest('a[data-calc][data-aula]');
      if (c) { ev.preventDefault(); const b = document.getElementById('calc-abrir'); if (b) b.click(); if (typeof cerrarMenu === 'function') cerrarMenu(); }
    }
  });

  // ---------------------------------------------------------------- estilos
  const css = document.createElement('style');
  css.textContent = `
:root{--au-borde:var(--borde,#dde3e8);--au-verde:var(--verde,var(--primario,#178a80));--au-verde-c:var(--verde-c,#e6f4f2);--au-suave:var(--suave,#5f6f7e);--au-rojo:var(--rojo,#c0392b);--au-rojo-c:var(--rojo-c,#fdecea);--au-ambar:var(--ambar,#b7791f)}
.au h1{margin:0 0 4px}.au .sub{color:var(--au-suave);margin:0 0 14px}.au .ayuda{color:var(--au-suave);font-size:13px}
.au .tarjeta{background:#fff;border:1px solid var(--au-borde);border-radius:12px;padding:16px;margin:10px 0}
.au .btn{display:inline-flex;align-items:center;gap:6px;background:var(--au-verde);color:#fff;border:0;border-radius:8px;padding:8px 14px;font-weight:600;cursor:pointer;text-decoration:none;font:inherit;font-weight:600;white-space:nowrap}
.au .btn.sec{background:#fff;color:var(--au-verde);border:1px solid var(--au-verde)}.au .btn.gris{background:#eef1f4;color:#33414e}.au .btn.peq{padding:5px 10px;font-size:13px}.au .btn:disabled{opacity:.6}
.au .etq{display:inline-block;padding:2px 8px;border-radius:12px;font-size:12px;background:#eef1f4;color:var(--au-suave);white-space:nowrap;font-weight:500}
.au .etq.v{background:var(--au-verde-c);color:var(--au-verde)}.au .etq.r{background:var(--au-rojo-c);color:var(--au-rojo)}.au .etq.a{background:#fff6e0;color:var(--au-ambar)}
.au .aviso{background:#fff6e0;border:1px solid #f0d9a8;color:#7a5410;padding:10px 12px;border-radius:8px;margin:10px 0;font-size:14px}.au .aviso.ok{background:var(--au-verde-c);border-color:#bfe3de;color:#0f6a62}
.au .tabla-env{overflow-x:auto;background:#fff;border:1px solid var(--au-borde);border-radius:12px}.au table{width:100%;border-collapse:collapse;font-size:14px}
.au th{text-align:left;font-size:11.5px;text-transform:uppercase;letter-spacing:.4px;color:var(--au-suave);padding:10px;border-bottom:1px solid var(--au-borde);background:#f8fafb;vertical-align:bottom}.au td{padding:9px 10px;border-bottom:1px solid #eef1f4;vertical-align:top}.au .num{text-align:right}
.au select{width:auto}.au .au-campo select,.au .au-campo input{width:100%}.au select,.au input,.au textarea{font:inherit;padding:8px 10px;border:1px solid var(--au-borde);border-radius:8px;background:#fff;max-width:100%;box-sizing:border-box}
.au-lbl{font-size:10.5px;font-weight:700;letter-spacing:.6px;text-transform:uppercase;opacity:.55;padding:8px 14px 2px 34px}
.au-entre{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap}.au-fila{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:8px 0}
.au-res{display:flex;gap:30px;align-items:center;flex-wrap:wrap}.au-num{font-size:44px;font-weight:700;color:var(--au-verde);line-height:1}.au .etq.au-gr{font-size:18px;padding:6px 14px;border-radius:20px;font-weight:700}
.au-regla{display:flex;flex-wrap:wrap;gap:14px}.au-regla label{display:flex;flex-direction:column;gap:4px;font-size:13px;color:var(--au-suave)}
.au-barra{display:flex;margin-top:14px;border-radius:8px;overflow:hidden;font-size:13px;font-weight:600}.au-barra span{padding:8px 10px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.au-barra .na{background:var(--au-rojo-c);color:var(--au-rojo)}.au-barra .ap{background:var(--au-verde-c);color:var(--au-verde)}
.au-tab td.au-ok{color:#0f6a62;font-weight:600}.au-tab td.au-mal{color:var(--au-rojo);font-weight:600;background:#fff7f6}.au-nc{cursor:pointer}.au-nc:hover{outline:2px solid var(--au-verde-c)}.au-th{cursor:pointer}.au-cpt{font-weight:700;color:var(--au-ambar)}.au-fuera{opacity:.55}
.au-pdes{opacity:.75;border-style:dashed}.btn.rojo{background:#b42318;color:#fff;border-color:#b42318}.au-tira{display:flex;flex-wrap:wrap;gap:8px 16px;align-items:center;justify-content:space-between;margin-top:12px;padding:10px 12px;border:1px solid var(--au-borde);border-left:4px solid var(--au-verde);border-radius:10px;background:#f7faf9;font-size:14px}.au-tira.au-tira-v{border-left-color:var(--au-ambar);background:#fffaf0}.au-tira .au-fila{margin:0}
.au-talleres{display:flex;gap:6px;flex-wrap:wrap;margin:6px 0 14px}.au-talleres a{padding:9px 16px;border-radius:10px;border:1px solid var(--au-borde);background:#fff;text-decoration:none;color:inherit;font-weight:600}.au-talleres a.act{background:var(--au-verde);color:#fff;border-color:var(--au-verde)}
.au-cifras{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin-bottom:4px}.au-cifras a{background:#fff;border:1px solid var(--au-borde);border-radius:10px;padding:12px 14px;text-decoration:none;color:var(--au-suave);font-size:13px;display:flex;flex-direction:column}
.au-cifras b{font-size:26px;color:#1f2d3a}.au-cifras b.a{color:var(--au-ambar)}.au-cifras b.r{color:var(--au-rojo)}.au-rev select{min-width:220px;width:auto}
.au-sec{background:#fff;border:1px solid var(--au-borde);border-radius:12px;margin:10px 0}.au-sec summary{list-style:none;cursor:pointer;display:flex;justify-content:space-between;align-items:center;padding:14px 16px}
.au-sec summary::-webkit-details-marker{display:none}.au-sec summary small,.au-tile small{display:block;color:var(--au-suave);font-weight:400;font-size:12.5px;margin-top:2px}.au-sec summary b{font-size:16px}
.au-sec .chev{width:18px;flex:none;transition:transform .2s}.au-sec[open] .chev{transform:rotate(180deg)}.au-sec .au-grid{padding:0 16px 16px}
.au-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:10px}
.au-tile{display:flex;gap:12px;align-items:flex-start;padding:12px 14px;border:1px solid var(--au-borde);border-radius:10px;background:#fff;text-decoration:none;color:inherit}.au-tile:hover{border-color:var(--au-verde);background:var(--au-verde-c)}.au-ic{font-size:22px;line-height:1}
.au-tc.au-sel{border-color:var(--au-verde);box-shadow:0 0 0 3px var(--au-verde-c)}.au-desc{background:#f8fafb;border-radius:8px;padding:10px 12px;margin:10px 0;font-size:14px;line-height:1.5}
.au-ent{border-top:1px dashed var(--au-borde);margin-top:12px;padding-top:10px}.au-lista{margin:6px 0;padding-left:4px;list-style:none}.au-lista li{margin:4px 0}
.au-subir{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:8px}.au-subir input[name=comentario]{flex:1;min-width:200px}.au-xs{border:0;background:none;color:var(--au-rojo);cursor:pointer;font-size:14px}
.au-ov{position:fixed;inset:0;background:rgba(15,25,35,.55);z-index:9000;display:flex;align-items:flex-start;justify-content:center;padding:4vh 12px;overflow:auto}
.au-win{background:#fff;border-radius:14px;width:100%;max-width:760px;padding:22px;position:relative;box-shadow:0 20px 60px rgba(0,0,0,.3)}.au-x{position:absolute;top:8px;right:12px;border:0;background:none;font-size:26px;cursor:pointer;color:var(--au-suave)}
.au-pdf{width:100%;height:62vh;border:1px solid var(--au-borde);border-radius:8px;margin-top:10px}.au-img{max-width:100%;border-radius:8px;margin-top:10px}.au-lim{margin:8px 0}.au-lim.r{color:var(--au-rojo)}
.au-campo{display:flex;flex-direction:column;gap:4px;font-size:13px;color:var(--au-suave);margin:10px 0}.au-campo input,.au-campo textarea,.au-campo select{color:#1f2d3a}.au-chk{display:flex;gap:8px;align-items:flex-start;margin:8px 0;font-size:14px;cursor:pointer}.au-chk input{margin-top:3px;width:auto!important;flex:none}
.au-vgrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:0 12px}.au-in{width:100%}
.au-sep{font-weight:700}.au-ba,.au-br{margin-left:auto}.au-br{background:var(--au-rojo)!important}
@media (max-width:640px){.au-pdf{height:50vh}.au-cifras b{font-size:22px}.au-rev select{min-width:0;width:100%}}`;
  document.head.appendChild(css);

  // ---------------------------------------------------------------- arranque
  const arrancar = async () => {
    if (!usuario()) return;
    await estado(true);
    repintarMenu();
    obs.observe(document.body, { childList: true, subtree: true });
    aplicarVocab();
    if (COS) {
      const p = location.hash.replace(/^#\/?/, '').split('/');
      if (PROPIAS.includes(p[0])) PAG[p[0]](p.slice(1));
    } else if (PROPIAS.includes(location.hash.replace(/^#\/?/, '').split('/')[0])) ruta();
    avisosAlEntrar();
  };
  if (COS) {
    // Costos carga el usuario en su arranque: esperar a que exista
    let n = 0;
    const t = setInterval(() => { n++; if (S.user) { clearInterval(t); arrancar(); } else if (n > 40) clearInterval(t); }, 250);
    window.addEventListener('hashchange', () => { if (S.user && !A.est) arrancar(); });
  } else {
    let n = 0;
    const t = setInterval(() => { n++; if (S.estado && S.estado.usuario) { clearInterval(t); arrancar(); } else if (n > 40) clearInterval(t); }, 250);
  }
})();

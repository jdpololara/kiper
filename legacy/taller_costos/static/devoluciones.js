/* Taller de Costos II · v12.4: devolver al aprendiz para que él mismo corrija.
   Instructor: «↩ Devolver para corregir» en Revisión con clave (por aprendiz) y dentro de cada ejercicio (un paso o todo
   el ejercicio), con una observación. Página «Devueltos a aprendices».
   Aprendiz: «Por corregir» en el menú, aviso en el inicio y dentro del ejercicio; corrige y oprime «Ya lo corregí». */
'use strict';
(function () {
  const st = document.createElement('style');
  st.textContent = `
.dev-caja{border:2px solid #c0392b;background:#fff5f4;border-radius:12px;padding:12px 14px;margin:10px 0}
.dev-caja.esperando{border-color:#d99a1e;background:#fff9ec}
.dev-caja h3{margin:0 0 6px;font-size:1.02rem}
.dev-obs{white-space:pre-wrap;background:#fff;border:1px solid rgba(0,0,0,.08);border-radius:8px;padding:8px 10px;margin:6px 0;font-size:.98rem}
.dev-hist{margin:6px 0 0;padding-left:18px;font-size:.82rem;color:#667}
.dev-frases{display:flex;flex-wrap:wrap;gap:6px;margin:6px 0}
.dev-st{display:inline-block;font-size:.78rem;font-weight:700;border-radius:999px;padding:2px 9px}
.dev-st.r{background:#fde4e1;color:#a3261a}.dev-st.a{background:#fff1cf;color:#7a5410}.dev-st.v{background:#dff3ee;color:#0f6b5f}
.dev-item{border-top:1px dashed rgba(0,0,0,.12);padding-top:8px;margin-top:8px}
.dev-item:first-of-type{border-top:0;margin-top:0;padding-top:0}
.dev-filtros{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin:8px 0 12px}
.dev-filtros .sel{outline:2px solid #178a80}
#nav .dev-badge{margin-left:auto;background:#c0392b;color:#fff;border-radius:999px;font-size:.72rem;padding:1px 7px;font-weight:700}
@media print{.dev-caja{display:none}}`;
  document.head.appendChild(st);

  const EST = { por_corregir: ['Por corregir', 'r'], corregido: ['Corregido · esperando revisión', 'a'], aceptada: ['Quedó bien', 'v'] };
  const etq = (e) => `<span class="dev-st ${(EST[e] || ['', ''])[1]}">${(EST[e] || [e])[0]}</span>`;
  const ACC = { devuelto: '↩ Devuelto', corregido: '✅ Dijo que corrigió', aceptado: '👍 Quedó bien', sigue: '✏️ Siguió corrigiendo' };
  const hist = (H) => H && H.length ? `<ul class="dev-hist">${H.map((h) => `<li><b>${esc(F.fecha(h.fecha))}</b> · ${esc(h.quien)} · ${ACC[h.accion] || esc(h.accion)}${h.texto ? ': ' + esc(h.texto) : ''}</li>`).join('')}</ul>` : '';
  const FRASES = ['Revise las unidades equivalentes', 'Revise el costo unitario', 'Revise los grados de avance', 'Los datos del Grupo Colaborativo no coinciden con el enunciado',
    'Revise el estado de costos', 'Falta la explicación del grupo', 'Revise los CIF', 'Revise el costo de lo vendido'];
  const esInstr = () => S.user && S.user.role === 'instructor';
  const queEs = (v) => `${v.ejercicio ? `<b>${esc(v.ejercicio)}</b>` : v.ejercicio_borrado ? '<b>Ejercicio borrado</b>' : '<b>Todo su trabajo</b>'}${v.paso_titulo ? ` · paso «${esc(v.paso_titulo)}»` : ''}`;

  // ------------------------------------------------------------------ contador del menú
  S.dev = S.dev || { n: 0, t: 0 };
  async function contar(forzar) {
    if (!S.user) return;
    if (!forzar && Date.now() - S.dev.t < 8000) return;
    S.dev.t = Date.now();
    try {
      const st = await api('GET', 'api/estado');
      const n = esInstr() ? (st.dev_revisar || 0) : (st.por_corregir || 0);
      if (n !== S.dev.n) { S.dev.n = n; pintarMenu(); }
    } catch (e) { /* sin red */ }
  }
  function pintarMenu() {
    const nav = $('#nav');
    if (!nav || !S.user) return;
    $$('.dev-nav', nav).forEach((x) => x.remove());
    const h = location.hash.replace(/^#/, '') || '/';
    const n = S.dev.n;
    const html = `<a href="#/porcorregir" class="dev-nav ${/^\/porcorregir/.test(h) ? 'activo' : ''}">${ico('panel')}<span>${esInstr() ? 'Devueltos a aprendices' : '↩ Por corregir'}</span>${n ? `<span class="dev-badge">${n}</span>` : ''}</a>`;
    const ref = esInstr() ? nav.querySelector('a[href="#/revision"]') : nav.querySelector('a[href="#/"]');
    if (ref) ref.insertAdjacentHTML('afterend', html);
    if ($('#nav a.activo:not(.dev-nav)') && /^\/porcorregir/.test(h)) $('#nav a.activo:not(.dev-nav)').classList.remove('activo');
  }
  const rn0 = renderNav;
  renderNav = function () { rn0(); if (S.user) { pintarMenu(); contar(); } };

  // ------------------------------------------------------------------ ventanas
  function devolver(o, listo) {  // o = { user_id, aprendiz, ejercicios:[{id,titulo,tipo}], exercise_id, paso }
    const opcEj = (o.ejercicios || []).map((e) => `<option value="${e.id}" ${e.id === o.exercise_id ? 'selected' : ''}>${esc(e.titulo)}</option>`).join('');
    const b = modal(`<h2 style="margin-top:0">↩ Devolver para corregir</h2>
      ${o.aprendices ? `<label class="campo"><span>Aprendiz</span><select id="dvap">${o.aprendices.map((a) => `<option value="${a.id}">${esc(a.nombre)}</option>`).join('')}</select></label>` : `<p>Se le devuelve a <b>${esc(o.aprendiz)}</b>.</p>`}
      <label class="campo"><span>Ejercicio</span><select id="dvej"><option value="">Todo su trabajo (sin ejercicio en particular)</option>${opcEj}</select></label>
      <label class="campo"><span>Paso (opcional)</span><select id="dvpaso"></select></label>
      <label class="campo"><span>¿Qué debe corregir? (el aprendiz lo lee tal cual)</span><textarea id="dvobs" rows="4" style="width:100%" placeholder="Ej.: Las unidades equivalentes de MOD no tienen en cuenta el grado de avance del inventario final."></textarea></label>
      <div class="dev-frases">${FRASES.map((f) => `<button type="button" class="mini" data-frase="${esc(f)}">${esc(f)}</button>`).join('')}</div>
      <p class="muted">El aprendiz lo verá en «Por corregir» y dentro del ejercicio. Cuando diga que ya corrigió, le aparece a usted en «Devueltos a aprendices».</p>
      <div class="row"><button class="primario" id="dvok">↩ Devolver</button><button onclick="cerrarModal()">Cancelar</button></div>`);
    const pasos = () => {
      const e = (o.ejercicios || []).find((x) => x.id === +$('#dvej', b).value), mod = e && MODULOS[e.tipo];
      $('#dvpaso', b).innerHTML = `<option value="">Todo el ejercicio</option>${mod ? mod.pasos.map((p, i) => `<option value="${esc(p.id)}" ${p.id === o.paso ? 'selected' : ''}>${i + 1}. ${esc(p.titulo)}</option>`).join('') : ''}`;
    };
    $('#dvej', b).onchange = pasos; pasos();
    $$('[data-frase]', b).forEach((x) => { x.onclick = () => { const t = $('#dvobs', b); t.value = (t.value.trim() ? t.value.trim() + '\n' : '') + x.dataset.frase + '.'; t.focus(); }; });
    $('#dvok', b).onclick = async () => {
      try {
        const sel = $('#dvpaso', b);
        const r = await api('POST', 'api/devoluciones', { user_id: o.aprendices ? +$('#dvap', b).value : o.user_id, exercise_id: +$('#dvej', b).value || null,
          paso: sel.value || null, paso_titulo: sel.value ? sel.selectedOptions[0].text.replace(/^\d+\.\s*/, '') : null, observacion: $('#dvobs', b).value });
        cerrarModal(); toast(`Devuelto a ${r.aprendiz}. Lo verá en «Por corregir».`); contar(true);
        if (listo) listo();
      } catch (e) { toast(e.message); }
    };
  }
  function accion(id, acc, listo, previa) {
    const hacer = async (body) => { try { await api('POST', `api/devoluciones/${id}/${acc}`, body || {}); cerrarModal(); toast({ aceptar: 'Marcado como bien corregido', devolver: 'Devuelto otra vez', borrar: 'Devolución quitada', listo: 'Listo. El instructor lo revisará.', seguir: 'Siga corrigiendo' }[acc]); contar(true); if (listo) listo(); } catch (e) { toast(e.message); } };
    if (acc === 'devolver') {
      const b = modal(`<h2 style="margin-top:0">↩ Devolver otra vez</h2><label class="campo"><span>¿Qué le falta corregir?</span><textarea id="dvobs2" rows="4" style="width:100%">${esc(previa || '')}</textarea></label>
        <div class="row"><button class="primario" id="dvok2">↩ Devolver</button><button onclick="cerrarModal()">Cancelar</button></div>`);
      $('#dvok2', b).onclick = () => hacer({ observacion: $('#dvobs2', b).value });
      return;
    }
    if (acc === 'listo') {
      const b = modal(`<h2 style="margin-top:0">✅ Ya lo corregí</h2><p>El instructor lo revisará. Si quiere, cuéntele qué cambió.</p><textarea id="dvres" rows="3" style="width:100%" placeholder="Ej.: Corregí las unidades equivalentes de MOD y CIF."></textarea>
        <div class="row"><button class="primario" id="dvlisto">Enviar al instructor</button><button onclick="cerrarModal()">Cancelar</button></div>`);
      $('#dvlisto', b).onclick = () => hacer({ respuesta: $('#dvres', b).value });
      return;
    }
    if (acc === 'borrar' && !confirmar('¿Quitar esta devolución? El aprendiz deja de verla.')) return;
    hacer();
  }
  window.DEV = { devolver, accion };

  function item(v, instr, enEjercicio) {
    return `<div class="dev-item" data-devid="${v.id}"><div class="row" style="gap:8px">${instr ? `<b>${esc(v.aprendiz)}</b> <small class="muted">${esc(v.empresa || '')}</small> · ` : ''}${queEs(v)}<span class="spacer"></span>${etq(v.estado)}</div>
      <div class="dev-obs">${esc(v.observacion)}</div>
      ${v.respuesta && v.estado !== 'por_corregir' ? `<p style="margin:4px 0"><b>${instr ? 'El aprendiz dice' : 'Usted escribió'}:</b> ${esc(v.respuesta)}</p>` : ''}
      <div class="row" style="gap:6px">${instr
        ? `${v.estado === 'corregido' ? '<button class="mini primario" data-dv="aceptar">👍 Quedó bien</button>' : ''}<button class="mini" data-dv="devolver">↩ ${v.estado === 'aceptada' ? 'Volver a devolver' : 'Devolver otra vez'}</button>${v.exercise_id && !enEjercicio && !v.ejercicio_borrado ? `<a class="btn mini" href="#/ejercicio/${v.exercise_id}">Abrir el ejercicio</a>` : ''}${v.company_id ? `<a class="btn mini" href="#/revision/${v.company_id}/${v.user_id}">Revisión con clave</a>` : ''}<button class="mini" data-dv="borrar">Quitar</button>`
        : `${v.exercise_id && !v.ejercicio_borrado && v.estado !== 'aceptada' ? (enEjercicio ? (v.paso ? `<button class="mini" data-dvpaso="${esc(v.paso)}">Ir a ese paso</button>` : '') : `<a class="btn mini" href="#/ejercicio/${v.exercise_id}">Abrir el ejercicio</a>`) : ''}${v.estado === 'por_corregir' ? '<button class="mini primario" data-dv="listo">✅ Ya lo corregí</button>' : ''}${v.estado === 'corregido' ? '<button class="mini" data-dv="seguir">✏️ Seguir corrigiendo</button>' : ''}`}</div>
      <details><summary class="muted" style="font-size:.85rem">Historial</summary>${hist(v.historial)}</details></div>`;
  }
  function ligar(cont, L, listo) {
    $$('[data-dv]', cont).forEach((b) => { b.onclick = () => { const id = +b.closest('[data-devid]').dataset.devid, v = L.find((x) => x.id === id); accion(id, b.dataset.dv, listo, v && v.observacion); }; });
    $$('[data-dvpaso]', cont).forEach((b) => { b.onclick = () => { const i = pasosConInforme().findIndex((p) => p.id === b.dataset.dvpaso); if (i >= 0) irPaso(i); }; });
  }

  // ------------------------------------------------------------------ página: Por corregir / Devueltos a aprendices
  let FIL = 'abiertas', BUS = '';
  async function pageDevoluciones(app) {
    const instr = esInstr();
    setTitulo(instr ? 'Devueltos a aprendices' : 'Por corregir');
    contar(true);
    const L = await api('GET', 'api/devoluciones');
    const n = (e) => L.filter((v) => v.estado === e).length;
    app.innerHTML = `<h1>${instr ? 'Devueltos a aprendices' : 'Por corregir'}</h1><p class="muted">${instr
      ? 'Lo que usted les devolvió a los aprendices para que ellos mismos lo corrijan. Arriba salen los que ya dicen que corrigieron: revíselos y márquelos «Quedó bien» o devuélvalos otra vez. Para devolver algo nuevo use «↩ Devolver para corregir» en Revisión con clave (en cada aprendiz) o dentro del ejercicio.'
      : 'El instructor revisó su trabajo y le devolvió esto para que usted lo corrija. Abra el ejercicio, corrija y oprima «Ya lo corregí».'}</p>
      <div class="dev-filtros">${[['abiertas', `Pendientes (${n('por_corregir') + n('corregido')})`], ['corregido', `${instr ? 'Para revisar' : 'Esperando revisión'} (${n('corregido')})`], ['por_corregir', `Por corregir (${n('por_corregir')})`], ['aceptada', `Quedaron bien (${n('aceptada')})`], ['todas', 'Todas']]
        .map(([k, t]) => `<button class="mini ${FIL === k ? 'sel' : ''}" data-dvf="${k}">${t}</button>`).join('')}${instr ? `<input id="dvbus" placeholder="Buscar aprendiz, empresa…" value="${esc(BUS)}" style="max-width:240px">` : ''}</div>
      <div id="dvlista"></div>`;
    const pintar = () => {
      const F2 = L.filter((v) => (FIL === 'abiertas' ? v.estado !== 'aceptada' : FIL === 'todas' ? true : v.estado === FIL)
        && (!BUS || `${v.aprendiz} ${v.empresa} ${v.ejercicio} ${v.observacion}`.toLowerCase().includes(BUS.toLowerCase())));
      $('#dvlista').innerHTML = F2.length ? F2.map((v) => `<div class="card">${item(v, instr, false)}</div>`).join('') : `<div class="info">${instr ? 'No hay nada con este filtro.' : '🎉 No tiene nada por corregir.'}</div>`;
      ligar($('#dvlista'), L, () => pageDevoluciones(app));
    };
    pintar();
    $$('[data-dvf]').forEach((b) => { b.onclick = () => { FIL = b.dataset.dvf; $$('[data-dvf]').forEach((x) => x.classList.toggle('sel', x === b)); pintar(); }; });
    if ($('#dvbus')) $('#dvbus').oninput = (ev) => { BUS = ev.target.value; pintar(); };
  }
  const pi0 = pageInicio;
  pageInicio = async function (app) {
    if (/^#\/porcorregir/.test(location.hash) && S.user) return pageDevoluciones(app);
    return pi0(app);
  };

  // aviso en el inicio del aprendiz
  const ta0 = tableroAprendiz;
  tableroAprendiz = async function (app) {
    await ta0(app);
    await contar(true);
    if (S.dev.n && !$('#dvaviso')) app.insertAdjacentHTML('afterbegin', `<div class="dev-caja" id="dvaviso"><div class="row"><span>↩ El instructor le devolvió <b>${S.dev.n} ${S.dev.n === 1 ? 'cosa' : 'cosas'}</b> para que usted ${S.dev.n === 1 ? 'la corrija' : 'las corrija'}.</span><span class="spacer"></span><a class="btn mini primario" href="#/porcorregir">Ver qué debo corregir</a></div></div>`);
  };

  // ------------------------------------------------------------------ dentro del ejercicio
  const pe0 = pageEjercicio;
  pageEjercicio = async function (app, id) {
    await pe0(app, id);
    const ex = EX && EX.ex;
    if (!ex) return;
    const L = await api('GET', 'api/devoluciones?exercise_id=' + id);
    const instr = esInstr() && !S.user.corrige;
    const ab = L.filter((v) => v.estado !== 'aceptada');
    const sitio = $('#avance-equipo');
    if (!sitio) return;
    let html = '';
    if (ab.length) {
      html = `<div class="dev-caja ${ab.every((v) => v.estado === 'corregido') ? 'esperando' : ''}" id="dvex"><h3>↩ ${instr ? `Devuelto a aprendices en este ejercicio (${ab.length})` : 'El instructor le devolvió este ejercicio para que lo corrija'}</h3>
        ${!instr ? '<p class="muted" style="margin:2px 0 6px">Corrija sus cálculos (o, si se lo piden, los datos del Grupo Colaborativo) y oprima «Ya lo corregí».</p>' : ''}${ab.map((v) => item(v, instr, true)).join('')}</div>`;
    }
    if (esInstr()) {
      const integ = ((ex.avance && ex.avance.integrantes) || []).filter((m) => m.id && m.role !== 'instructor');
      if (integ.length) html += `<div class="row no-imprimir" style="margin:6px 0"><button class="mini" id="dvexbtn">↩ Devolver este ejercicio (o un paso) a un aprendiz</button></div>`;
      sitio.insertAdjacentHTML('beforebegin', html);
      if ($('#dvexbtn')) $('#dvexbtn').onclick = () => devolver({ aprendices: integ.map((m) => ({ id: m.id, nombre: m.nombre })), ejercicios: [{ id, titulo: ex.titulo, tipo: ex.tipo }], exercise_id: id, paso: (pasosConInforme()[EX.paso] || {}).id }, () => router());
    } else sitio.insertAdjacentHTML('beforebegin', html);
    if ($('#dvex')) ligar($('#dvex'), L, () => router());
  };

  // ------------------------------------------------------------------ Revisión con clave: devolver al aprendiz
  if (typeof rvAprendiz === 'function') {
    const rva0 = rvAprendiz;
    rvAprendiz = function (app, cid, uid) {
      rva0(app, cid, uid);
      const emp = RV.empresas.find((x) => x.id === cid), a = emp && emp.aprendices.find((x) => x.id === uid);
      if (!a) return;
      const fila = $('.row.no-imprimir', app);
      if (fila) fila.insertAdjacentHTML('beforeend', '<button class="mini" id="dvrv">↩ Devolver para corregir</button>');
      const exs = emp.ejercicios.filter((e) => MODULOS[e.tipo]).map((e) => ({ id: e.id, titulo: e.titulo, tipo: e.tipo }));
      $('#dvrv').onclick = () => devolver({ user_id: uid, aprendiz: a.nombre, ejercicios: exs, exercise_id: exs.length ? exs[0].id : null }, () => pintarLista());
      const h1 = $('h1', app);
      const caja = document.createElement('div');
      caja.id = 'dvrvlista';
      if (h1 && h1.nextElementSibling) h1.nextElementSibling.after(caja);
      async function pintarLista() {
        const L = await api('GET', 'api/devoluciones?user_id=' + uid);
        const ab = L.filter((v) => v.estado !== 'aceptada').length;
        caja.innerHTML = L.length ? `<details class="card" ${ab ? 'open' : ''}><summary><b>↩ Devuelto para corregir</b> · ${ab} pendiente(s) de ${L.length}</summary>${L.map((v) => item(v, true, false)).join('')}</details>` : '';
        ligar(caja, L, pintarLista);
      }
      pintarLista();
    };
  }
})();

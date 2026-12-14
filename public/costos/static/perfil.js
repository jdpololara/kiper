/* Mis datos personales (aprendiz e instructor) y Consolidado de aprendices con notas de actividades (instructor).
   El MISMO archivo en Costos II, Activos I y Activos II. Los datos viven en una sola base compartida:
   el aprendiz los llena una vez y se ven en los tres talleres. Se carga de último en index.html. */
'use strict';
(function () {
  const PF = (window.PF = {});
  const e = (x) => String(x ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const aviso = (m, mal) => { try { if (typeof toast === 'function') return toast(m, mal === true && toast.length > 1 ? true : undefined); } catch (er) { /* nada */ } };

  async function pedir(url, body) {
    const o = { method: body === undefined ? 'GET' : 'POST', headers: {}, credentials: 'same-origin' };
    if (body !== undefined) { o.headers['Content-Type'] = 'application/json'; o.body = JSON.stringify(body); }
    const r = await fetch('api/' + url, o);
    let d = null;
    try { d = await r.json(); } catch (er) { /* vacío */ }
    if (!r.ok) { const x = new Error((d && d.error) || 'Error ' + r.status); x.status = r.status; throw x; }
    return d;
  }

  const OPC = {
    tipo_doc: ['CC - Cédula de ciudadanía', 'TI - Tarjeta de identidad', 'CE - Cédula de extranjería', 'PPT - Permiso por protección temporal', 'PEP - Permiso especial de permanencia', 'PA - Pasaporte'],
    genero: ['Femenino', 'Masculino', 'Otro', 'Prefiero no decir'],
    rh: ['O+', 'O-', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-'],
    jornada: ['Mañana', 'Tarde', 'Noche', 'Mixta', 'Fin de semana', 'Virtual'],
  };
  const TIPO = { fecha_nac: 'date', correo: 'email', correo_sena: 'email', celular: 'tel', telefono: 'tel', emerg_tel: 'tel', documento: 'text' };
  const SECC = [
    ['🪪 Identificación', ['nombres', 'apellidos', 'tipo_doc', 'documento', 'fecha_nac', 'genero']],
    ['📞 Contacto', ['correo', 'correo_sena', 'celular', 'telefono', 'direccion', 'barrio', 'municipio', 'departamento']],
    ['🎓 Formación SENA', ['ficha', 'programa', 'jornada', 'grupo']],
    ['❤️ Salud y emergencia', ['eps', 'rh', 'emerg_nombre', 'emerg_parentesco', 'emerg_tel']],
    ['📝 Otros', ['observaciones']],
  ];
  const PISTA = { ficha: 'Ej. 2977431', grupo: 'Nombre o número de su Grupo Colaborativo', programa: 'Ej. Tecnólogo en Gestión Contable y de Información Financiera', correo_sena: 'usuario@soy.sena.edu.co', documento: 'Solo números, sin puntos' };

  // ------------------------------------------------------------ ventana grande (encima de todo el taller)
  function hoja(titulo, html) {
    cerrar();
    const d = document.createElement('div');
    d.id = 'pf-hoja';
    d.className = 'pf-hoja';
    d.innerHTML = `<div class="pf-barra"><button type="button" class="pf-btn pf-sec" id="pf-x">← Volver</button><b>${e(titulo)}</b><span style="flex:1"></span><span id="pf-barra-der"></span></div><div class="pf-cuerpo" id="pf-cuerpo">${html}</div>`;
    document.body.appendChild(d);
    document.body.classList.add('pf-abierta');
    d.querySelector('#pf-x').onclick = cerrar;
    return d;
  }
  function cerrar() {
    const d = document.getElementById('pf-hoja');
    if (d) d.remove();
    document.body.classList.remove('pf-abierta');
  }
  PF.cerrar = cerrar;
  document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && document.getElementById('pf-hoja') && !document.querySelector('.pf-modal')) cerrar(); });

  // ------------------------------------------------------------ mis datos personales
  PF.datos = async function (usuario, alGuardar) {
    let R;
    try { R = await pedir('perfil' + (usuario ? '?u=' + encodeURIComponent(usuario) : '')); } catch (er) { return aviso(er.message, true); }
    const C = {}; R.campos.forEach((c) => { C[c.k] = c; });
    const D = R.datos, sug = D._sugerido || {};
    const ajeno = R.username !== (R.yo.username || '').toLowerCase();
    const campo = (k) => {
      const c = C[k], v = D[k] || sug[k] || '';
      const lab = `<label for="pf-${k}">${e(c.t)}${c.o ? ' <span class="pf-ob">*</span>' : ''}</label>`;
      let inp;
      if (OPC[k]) {
        const ops = OPC[k].slice(); if (v && !ops.includes(v)) ops.unshift(v);
        inp = `<select id="pf-${k}" name="${k}"><option value="">— Escoja —</option>${ops.map((o) => `<option ${o === v ? 'selected' : ''}>${e(o)}</option>`).join('')}</select>`;
      } else if (k === 'observaciones') inp = `<textarea id="pf-${k}" name="${k}" rows="3" placeholder="${ajeno ? 'Notas del instructor o del aprendiz' : 'Algo que el instructor deba saber (opcional)'}">${e(v)}</textarea>`;
      else inp = `<input id="pf-${k}" name="${k}" type="${TIPO[k] || 'text'}" value="${e(v)}" placeholder="${e(PISTA[k] || '')}" ${k === 'documento' ? 'inputmode="numeric"' : ''}>`;
      return `<div class="pf-campo ${k === 'observaciones' || k === 'programa' || k === 'direccion' ? 'pf-ancho' : ''}">${lab}${inp}</div>`;
    };
    const titulo = ajeno ? 'Datos personales de ' + R.username : 'Mis datos personales';
    hoja(titulo, `<div class="pf-centro">
      <div class="pf-tarjeta pf-intro">${ajeno
        ? `<p>Está viendo y puede corregir los datos del aprendiz <b>@${e(R.username)}</b>.</p>`
        : `<p>Llene sus datos <b>una sola vez</b>: sirven para Costos II, Activos I y Activos II. El instructor los usa para el listado oficial de la ficha. Los campos con <span class="pf-ob">*</span> son obligatorios.</p>`}
        ${R.faltan.length ? `<p class="pf-falta">Faltan: ${R.faltan.map((k) => e(C[k].t)).join(', ')}.</p>` : '<p class="pf-ok">✔ Sus datos están completos.</p>'}
        ${R.actualizado ? `<p class="pf-suave">Última actualización: ${e(R.actualizado)}${R.actualizado_por ? ' · ' + e(R.actualizado_por) : ''}</p>` : ''}</div>
      <form id="pf-form">${SECC.map(([t, ks]) => `<div class="pf-tarjeta"><h3>${t}</h3><div class="pf-grid">${ks.map(campo).join('')}</div></div>`).join('')}
      <div class="pf-err" id="pf-err"></div>
      <div class="pf-acciones"><button class="pf-btn" type="submit">Guardar mis datos</button><button class="pf-btn pf-sec" type="button" id="pf-cancel">Cancelar</button></div></form></div>`);
    if (ajeno) document.querySelector('#pf-form .pf-acciones .pf-btn').textContent = 'Guardar datos del aprendiz';
    document.getElementById('pf-cancel').onclick = cerrar;
    document.getElementById('pf-form').onsubmit = async (ev) => {
      ev.preventDefault();
      const datos = {};
      new FormData(ev.target).forEach((v, k) => { datos[k] = v; });
      try {
        const r = await pedir('perfil', { datos, u: ajeno ? R.username : undefined });
        cerrar();
        quitarRecordatorio();
        aviso(r.faltan.length ? 'Datos guardados. Todavía faltan algunos obligatorios.' : 'Datos guardados ✔');
        if (alGuardar) alGuardar();
      } catch (er) { document.getElementById('pf-err').textContent = er.message; }
    };
  };

  // ------------------------------------------------------------ consolidado del instructor
  const Z = { ficha: '', taller: '', q: '', incompletos: false, ocultos: false, vista: 'datos' };
  try { Object.assign(Z, JSON.parse(localStorage.getItem('pf_filtros') || '{}')); } catch (er) { /* nada */ }
  const guardarZ = () => { try { localStorage.setItem('pf_filtros', JSON.stringify({ ficha: Z.ficha, taller: Z.taller, vista: Z.vista })); } catch (er) { /* nada */ } };
  let K = null;

  PF.consolidado = async function () {
    hoja('Consolidado de aprendices', '<p class="pf-suave">Cargando…</p>');
    await recargar();
  };
  async function recargar() {
    try { K = await pedir('perfiles/consolidado'); } catch (er) { document.getElementById('pf-cuerpo').innerHTML = `<p class="pf-err">${e(er.message)}</p>`; return; }
    if (Z.ficha && !K.fichas.includes(Z.ficha)) Z.ficha = '';
    pintar();
  }
  const actsVisibles = () => K.actividades.filter((a) => !Z.ficha || !a.ficha || a.ficha === Z.ficha);
  function filtradas() {
    const q = Z.q.trim().toLowerCase();
    return K.filas.filter((f) => (Z.ocultos || !f.oculto) && (!Z.ficha || f.ficha === Z.ficha) && (!Z.taller || f.talleres[Z.taller])
      && (!Z.incompletos || f.faltan.length) && (!q || [f.nombre, f.nombre_taller, f.username, f.datos.documento, f.datos.grupo, f.datos.correo].join(' ').toLowerCase().includes(q)));
  }
  const num = (v) => { const n = parseFloat(String(v ?? '').trim().replace(',', '.')); return isNaN(n) ? null : n; };
  const promedio = (f, acts) => { const v = acts.map((a) => num(f.notas[a.id])).filter((x) => x !== null); return v.length ? (v.reduce((s, x) => s + x, 0) / v.length) : null; };
  const fmt = (n) => (n === null ? '' : (Math.round(n * 100) / 100).toLocaleString('es-CO'));
  const claseNota = (v) => { const s = String(v || '').trim().toUpperCase(); return s === 'A' ? 'pf-a' : s === 'D' ? 'pf-d' : ''; };
  const talleresDe = (f) => Object.keys(K.talleres).filter((t) => f.talleres[t]).map((t) => `<span class="pf-chip" title="${e(f.talleres[t].empresa || 'sin empresa')}">${e(K.talleres[t])}</span>`).join(' ');

  function pintar() {
    const F = filtradas(), A = actsVisibles();
    const completos = F.filter((f) => !f.faltan.length).length;
    const sel = (id, ops, v) => `<select id="${id}">${ops.map(([k, t]) => `<option value="${e(k)}" ${k === v ? 'selected' : ''}>${e(t)}</option>`).join('')}</select>`;
    const qs = new URLSearchParams({ ficha: Z.ficha, taller: Z.taller, ocultos: Z.ocultos ? '1' : '' }).toString();
    let tabla;
    if (Z.vista === 'datos') {
      tabla = `<table class="pf-tabla"><thead><tr><th>N°</th><th>Aprendiz</th><th>Documento</th><th>Celular</th><th>Correo</th><th>Ficha</th><th>Grupo Colaborativo</th><th>Talleres</th><th>Datos</th><th></th></tr></thead><tbody>
        ${F.map((f, i) => `<tr class="${f.oculto ? 'pf-oculto' : ''}"><td>${i + 1}</td><td><b>${e(f.nombre)}</b><br><small class="pf-suave">@${e(f.username)}</small></td>
          <td>${e(f.datos.tipo_doc.split(' ')[0])} ${e(f.datos.documento)}</td><td>${e(f.datos.celular)}</td><td class="pf-corto">${e(f.datos.correo)}</td>
          <td>${e(f.ficha)}</td><td>${e(f.datos.grupo)}</td><td>${talleresDe(f)}</td>
          <td>${f.faltan.length ? `<span class="pf-falta" title="Faltan: ${e(f.faltan.map((k) => (K.campos.find((c) => c.k === k) || {}).t).join(', '))}">Faltan ${f.faltan.length}</span>` : '<span class="pf-ok">✔ Completos</span>'}</td>
          <td class="pf-nw"><button class="pf-btn pf-peq pf-sec" data-ver="${e(f.username)}">Ver / editar</button> <button class="pf-btn pf-peq pf-gris" data-ocultar="${e(f.username)}" data-v="${f.oculto ? 0 : 1}" title="${f.oculto ? 'Volver a mostrar en el consolidado' : 'Quitar del consolidado (p. ej. un usuario de prueba o alguien que se retiró). No borra nada.'}">${f.oculto ? 'Mostrar' : 'Ocultar'}</button></td></tr>`).join('') || '<tr><td colspan="10" class="pf-suave">No hay aprendices con este filtro.</td></tr>'}
        </tbody></table>`;
    } else {
      tabla = `<table class="pf-tabla pf-notas"><thead><tr><th>N°</th><th>Aprendiz</th><th>Ficha</th>${A.map((a) => `<th class="pf-act"><button type="button" data-act="${a.id}" title="${e((a.descripcion || '') + (a.fecha ? ' · ' + a.fecha : '') + ' · Clic para cambiar o borrar')}">${e(a.nombre)}${a.ficha ? `<small>${e(a.ficha)}</small>` : ''}${a.fecha ? `<small>${e(a.fecha)}</small>` : ''}</button></th>`).join('')}<th>Promedio</th></tr></thead><tbody>
        ${F.map((f, i) => `<tr class="${f.oculto ? 'pf-oculto' : ''}"><td>${i + 1}</td><td><b>${e(f.nombre)}</b><br><small class="pf-suave">${e(f.datos.grupo || '')}</small></td><td>${e(f.ficha)}</td>
          ${A.map((a) => `<td class="pf-celda"><input class="pf-nota ${claseNota(f.notas[a.id])}" data-u="${e(f.username)}" data-a="${a.id}" value="${e(f.notas[a.id] || '')}" maxlength="15" aria-label="Nota de ${e(f.nombre)} en ${e(a.nombre)}"></td>`).join('')}
          <td class="pf-prom" data-prom="${e(f.username)}">${fmt(promedio(f, A))}</td></tr>`).join('') || `<tr><td colspan="${A.length + 4}" class="pf-suave">No hay aprendices con este filtro.</td></tr>`}
        </tbody></table>
        ${A.length ? '<p class="pf-suave">Escriba la nota (número, o A = aprobado / D = deficiente) y se guarda sola al salir de la casilla. Enter baja al siguiente aprendiz. Clic en el nombre de una actividad para cambiarla o borrarla. El promedio usa solo las notas con número.</p>'
        : '<div class="pf-tarjeta"><p>Todavía no hay actividades. Oprima <b>«+ Nueva actividad»</b> (por ejemplo «Taller procesos mes 1», «Quiz arqueo», «Evidencia conciliación») y luego escriba las notas aquí.</p></div>'}`;
    }
    document.getElementById('pf-cuerpo').innerHTML = `
      <div class="pf-resumen"><div><b>${F.length}</b><small>aprendices</small></div><div><b>${completos}</b><small>con datos completos</small></div><div><b>${F.length - completos}</b><small>con datos por llenar</small></div><div><b>${A.length}</b><small>actividades</small></div></div>
      <div class="pf-filtros">
        <div class="pf-tabs"><button type="button" data-vista="datos" class="${Z.vista === 'datos' ? 'act' : ''}">Datos personales</button><button type="button" data-vista="notas" class="${Z.vista === 'notas' ? 'act' : ''}">Notas de actividades</button></div>
        <label>Ficha ${sel('pf-ficha', [['', 'Todas']].concat(K.fichas.map((x) => [x, x])), Z.ficha)}</label>
        <label>Taller ${sel('pf-taller', [['', 'Todos']].concat(Object.entries(K.talleres)), Z.taller)}</label>
        <input id="pf-q" type="search" placeholder="Buscar nombre, documento, grupo…" value="${e(Z.q)}">
        <label class="pf-chk"><input type="checkbox" id="pf-inc" ${Z.incompletos ? 'checked' : ''}> Solo datos incompletos</label>
        <label class="pf-chk"><input type="checkbox" id="pf-ocu" ${Z.ocultos ? 'checked' : ''}> Ver ocultos</label>
        <span style="flex:1"></span>
        <button type="button" class="pf-btn pf-sec" id="pf-nueva">+ Nueva actividad</button>
        <a class="pf-btn" href="api/perfiles/excel?${qs}" download>⬇ Descargar Excel</a>
      </div>
      <div class="pf-scroll">${tabla}</div>
      <p class="pf-suave">La ficha sale de lo que escribió cada aprendiz en sus datos (o, si no la escribió, de la ficha de su empresa en Activos I). Si un aprendiz no aparece, es porque todavía no ha entrado a ninguno de los tres talleres.</p>`;
    ligar();
  }

  function ligar() {
    const c = document.getElementById('pf-cuerpo');
    c.querySelectorAll('[data-vista]').forEach((b) => { b.onclick = () => { Z.vista = b.dataset.vista; guardarZ(); pintar(); }; });
    c.querySelector('#pf-ficha').onchange = (ev) => { Z.ficha = ev.target.value; guardarZ(); pintar(); };
    c.querySelector('#pf-taller').onchange = (ev) => { Z.taller = ev.target.value; guardarZ(); pintar(); };
    c.querySelector('#pf-inc').onchange = (ev) => { Z.incompletos = ev.target.checked; pintar(); };
    c.querySelector('#pf-ocu').onchange = (ev) => { Z.ocultos = ev.target.checked; pintar(); };
    const q = c.querySelector('#pf-q');
    q.oninput = () => { Z.q = q.value; clearTimeout(q._t); q._t = setTimeout(() => { const p = q.selectionStart; pintar(); const n = document.getElementById('pf-q'); n.focus(); try { n.setSelectionRange(p, p); } catch (er) { /* nada */ } }, 250); };
    c.querySelector('#pf-nueva').onclick = () => editarActividad(null);
    c.querySelectorAll('[data-act]').forEach((b) => { b.onclick = () => editarActividad(K.actividades.find((a) => String(a.id) === b.dataset.act)); });
    c.querySelectorAll('[data-ver]').forEach((b) => { b.onclick = () => PF.datos(b.dataset.ver, () => PF.consolidado()); });
    c.querySelectorAll('[data-ocultar]').forEach((b) => {
      b.onclick = async () => { try { await pedir('perfiles/ocultar', { username: b.dataset.ocultar, oculto: b.dataset.v === '1' }); await recargar(); } catch (er) { aviso(er.message, true); } };
    });
    c.querySelectorAll('.pf-nota').forEach((inp) => {
      inp.onkeydown = (ev) => {
        if (ev.key !== 'Enter' && ev.key !== 'ArrowDown' && ev.key !== 'ArrowUp') return;
        ev.preventDefault();
        const todas = [...c.querySelectorAll(`.pf-nota[data-a="${inp.dataset.a}"]`)];
        const i = todas.indexOf(inp) + (ev.key === 'ArrowUp' ? -1 : 1);
        if (todas[i]) { todas[i].focus(); todas[i].select(); } else inp.blur();
      };
      inp.onchange = async () => {
        const f = K.filas.find((x) => x.username === inp.dataset.u);
        const v = inp.value.trim();
        inp.classList.add('pf-guardando');
        try {
          await pedir('perfiles/nota', { username: inp.dataset.u, actividad_id: +inp.dataset.a, nota: v });
          if (v) f.notas[inp.dataset.a] = v; else delete f.notas[inp.dataset.a];
          inp.className = 'pf-nota ' + claseNota(v) + ' pf-guardada';
          setTimeout(() => inp.classList.remove('pf-guardada'), 900);
          const p = c.querySelector(`[data-prom="${CSS.escape(inp.dataset.u)}"]`);
          if (p) p.textContent = fmt(promedio(f, actsVisibles()));
        } catch (er) { inp.classList.remove('pf-guardando'); inp.classList.add('pf-error'); aviso('No se guardó la nota: ' + er.message, true); }
      };
    });
  }

  function editarActividad(a) {
    const m = document.createElement('div');
    m.className = 'pf-modal';
    m.innerHTML = `<form class="pf-modal-caja"><h3>${a ? 'Cambiar actividad' : 'Nueva actividad'}</h3>
      <div class="pf-campo"><label>Nombre de la actividad <span class="pf-ob">*</span></label><input name="nombre" maxlength="80" value="${e(a ? a.nombre : '')}" placeholder="Ej. Taller costos por procesos" required></div>
      <div class="pf-grid"><div class="pf-campo"><label>Fecha</label><input name="fecha" type="date" value="${e(a ? a.fecha : '')}"></div>
      <div class="pf-campo"><label>Ficha</label><input name="ficha" list="pf-fichas" value="${e(a ? a.ficha : Z.ficha)}" placeholder="Vacío = todas las fichas"><datalist id="pf-fichas">${K.fichas.map((x) => `<option value="${e(x)}">`).join('')}</datalist></div></div>
      <div class="pf-campo"><label>Descripción (opcional)</label><textarea name="descripcion" rows="2">${e(a ? a.descripcion : '')}</textarea></div>
      <div class="pf-err" id="pf-merr"></div>
      <div class="pf-acciones"><button class="pf-btn" type="submit">Guardar</button><button class="pf-btn pf-sec" type="button" data-cerrar>Cancelar</button>${a ? '<span style="flex:1"></span><button class="pf-btn pf-rojo" type="button" data-borrar>Borrar actividad</button>' : ''}</div></form>`;
    document.body.appendChild(m);
    const f = m.querySelector('form');
    f.nombre.focus();
    m.querySelector('[data-cerrar]').onclick = () => m.remove();
    m.onclick = (ev) => { if (ev.target === m) m.remove(); };
    if (a) m.querySelector('[data-borrar]').onclick = async () => {
      const n = K.filas.filter((x) => x.notas[a.id]).length;
      if (!confirm(`¿Borrar la actividad «${a.nombre}»${n ? ` y sus ${n} notas` : ''}? No se puede deshacer.`)) return;
      try { await pedir('perfiles/actividades/' + a.id, { borrar: true }); m.remove(); await recargar(); aviso('Actividad borrada'); } catch (er) { m.querySelector('#pf-merr').textContent = er.message; }
    };
    f.onsubmit = async (ev) => {
      ev.preventDefault();
      const b = { nombre: f.nombre.value, fecha: f.fecha.value, ficha: f.ficha.value, descripcion: f.descripcion.value };
      try {
        await pedir('perfiles/actividades' + (a ? '/' + a.id : ''), b);
        m.remove(); Z.vista = 'notas'; guardarZ(); await recargar(); aviso(a ? 'Actividad cambiada' : 'Actividad creada: ya puede escribir las notas');
      } catch (er) { m.querySelector('#pf-merr').textContent = er.message; }
    };
  }

  // ------------------------------------------------------------ enlaces en el menú de cada taller
  document.addEventListener('click', (ev) => {
    const a = ev.target.closest && ev.target.closest('[data-perfil]');
    if (!a) return;
    ev.preventDefault();
    const p = document.getElementById('pperfil'); if (p) p.classList.remove('abierto');
    const lat = document.getElementById('lat'); if (lat) lat.classList.remove('abierto');
    document.body.classList.remove('menu-abierto');
    if (a.dataset.perfil === 'consolidado') PF.consolidado(); else PF.datos();
  });
  const IC_DATOS = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" class="pf-ic"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="11" r="2.5"/><path d="M5.5 17c.8-1.8 2-2.6 3.5-2.6s2.7.8 3.5 2.6M15 10h3M15 14h3"/></svg>';
  const IC_CONS = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" class="pf-ic"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M3 15h18M9 3v18"/></svg>';

  // Activos I y II: menú de perfil (arriba a la derecha) y Aula Contable › Instructor
  if (typeof perfilBtn === 'function') {
    const perfilBtnSinDatos = perfilBtn;
    perfilBtn = function () {
      let h = perfilBtnSinDatos();
      const inst = S.estado && S.estado.usuario && S.estado.usuario.role === 'instructor';
      const extra = `<a href="#" data-perfil="datos">${IC_DATOS}Mis datos personales</a>` + (inst ? `<a href="#" data-perfil="consolidado">${IC_CONS}Consolidado de aprendices</a>` : '');
      return h.replace('<a href="#/clave">', extra + '<a href="#/clave">');
    };
  }
  if (typeof menu === 'function' && typeof RUTAS !== 'undefined') {
    const menuSinCons = menu;
    menu = function () {
      const h = menuSinCons();
      if (!S.estado || !S.estado.usuario || S.estado.usuario.role !== 'instructor') return h;
      const enl = '<a href="#" data-perfil="consolidado" class="nsub-a"><span class="nt">📋 Consolidado de aprendices y notas</span></a>';
      const m = h.match(/<a href="#\/revision" data-h="revision"[^>]*>[\s\S]*?<\/a>/);
      return m ? h.replace(m[0], m[0] + enl) : h;
    };
  }
  // Costos II: sección «Mi cuenta» del menú lateral y página Mi cuenta
  if (typeof renderNav === 'function' && typeof pageCuenta === 'function') {
    const renderNavSinDatos = renderNav;
    renderNav = function () {
      renderNavSinDatos.apply(this, arguments);
      const nav = document.getElementById('nav');
      const c = nav && nav.querySelector('a[href="#/cuenta"]');
      if (!c || !S.user) return;
      const mk = (tipo, txt, ic) => { const a = c.cloneNode(true); a.setAttribute('href', '#'); a.dataset.perfil = tipo; a.classList.remove('activo', 'act', 'active'); const sp = a.querySelector('span:not(.avatar)') || a; const svg = a.querySelector('svg'); if (svg) svg.outerHTML = ic.replace(`class="pf-ic"`, `class="ico"`); if (sp !== a) sp.textContent = txt; else a.textContent = txt; return a; };
      const items = [mk('datos', 'Mis datos personales', IC_DATOS)];
      if (S.user.role === 'instructor') items.push(mk('consolidado', 'Consolidado de aprendices', IC_CONS));
      let ref = c;
      items.forEach((it) => { ref.after(it); ref = it; });
    };
    const pageCuentaSinDatos = pageCuenta;
    pageCuenta = function (app) {
      pageCuentaSinDatos(app);
      const card = app.querySelector('.card');
      if (!card) return;
      const d = document.createElement('div');
      d.innerHTML = `<h3>Mis datos personales</h3><p class="muted">Nombre completo, documento, correo, celular, ficha y Grupo Colaborativo. Se llenan una sola vez para los tres talleres.</p>
        <button class="primario" type="button" data-perfil="datos">Llenar / ver mis datos</button>${S.user.role === 'instructor' ? ' <button type="button" data-perfil="consolidado">Consolidado de aprendices</button>' : ''}`;
      card.querySelector('h3') ? card.insertBefore(d, card.querySelector('h3')) : card.appendChild(d);
    };
  }

  // ------------------------------------------------------------ recordatorio al aprendiz si le faltan datos
  let revisado = false;
  function quitarRecordatorio() { const r = document.getElementById('pf-rec'); if (r) r.remove(); }
  async function revisar() {
    if (revisado) return;
    let R;
    try { R = await pedir('perfil'); } catch (er) { return; } // sin sesión todavía: se intenta al cambiar de página
    revisado = true;
    if (R.yo.role === 'instructor' || !R.faltan.length) return;
    try { if (sessionStorage.getItem('pf_rec_no')) return; } catch (er) { /* nada */ }
    const d = document.createElement('div');
    d.id = 'pf-rec';
    d.className = 'pf-rec';
    d.innerHTML = `<span>📝 <b>Complete sus datos personales</b> (documento, correo, celular, ficha y Grupo Colaborativo). Toma un minuto.</span><button class="pf-btn pf-peq" type="button" data-perfil="datos">Llenar ahora</button><button class="pf-btn pf-peq pf-gris" type="button" id="pf-rec-no">Después</button>`;
    document.body.appendChild(d);
    d.querySelector('#pf-rec-no').onclick = () => { try { sessionStorage.setItem('pf_rec_no', '1'); } catch (er) { /* nada */ } quitarRecordatorio(); };
    d.querySelector('[data-perfil]').addEventListener('click', quitarRecordatorio);
  }
  window.addEventListener('hashchange', () => { setTimeout(revisar, 600); });
  setTimeout(revisar, 1500);
  setTimeout(revisar, 5000);

  // ------------------------------------------------------------ estilos
  const css = document.createElement('style');
  css.id = 'css-perfil';
  css.textContent = `
.pf-hoja{position:fixed;inset:0;z-index:950;background:#f4f7f8;display:flex;flex-direction:column;font-family:inherit;color:#1f2d3a}
body.pf-abierta{overflow:hidden}
.pf-barra{display:flex;align-items:center;gap:12px;padding:10px 16px;background:#fff;border-bottom:1px solid #dde3e8;font-size:1.05rem}
.pf-cuerpo{flex:1;overflow:auto;padding:16px}
.pf-centro{max-width:860px;margin:0 auto}
.pf-tarjeta{background:#fff;border:1px solid #dde3e8;border-radius:12px;padding:14px 16px;margin-bottom:12px}
.pf-tarjeta h3{margin:0 0 10px;font-size:1rem}
.pf-tarjeta p{margin:4px 0}
.pf-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:10px 14px}
.pf-campo{display:flex;flex-direction:column;gap:4px;font-size:.9rem;margin-bottom:6px}
.pf-campo.pf-ancho{grid-column:1/-1}
.pf-campo label{font-weight:600;color:#3b4b59}
.pf-campo input,.pf-campo select,.pf-campo textarea{font:inherit;padding:8px 10px;border:1px solid #c9d3db;border-radius:8px;background:#fff;width:100%;box-sizing:border-box}
.pf-campo input:focus,.pf-campo select:focus,.pf-campo textarea:focus{outline:2px solid #178a8055;border-color:#178a80}
.pf-ob{color:#b3261e}
.pf-falta{color:#a15c00;font-weight:600}
.pf-ok{color:#0f6a62;font-weight:600}
.pf-suave{color:#5f6f7e;font-size:.85rem}
.pf-err{color:#b3261e;font-weight:600;min-height:1.2em;margin:6px 0}
.pf-acciones{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:8px 0 30px}
.pf-btn{display:inline-flex;align-items:center;gap:6px;font:inherit;font-size:.9rem;border:1px solid #178a80;background:#178a80;color:#fff;padding:8px 14px;border-radius:8px;cursor:pointer;text-decoration:none;white-space:nowrap}
.pf-btn.pf-sec{background:#e6f4f2;color:#0f6a62}
.pf-btn.pf-gris{background:#fff;color:#5f6f7e;border-color:#c9d3db}
.pf-btn.pf-rojo{background:#fff;color:#b3261e;border-color:#e3b4b0}
.pf-btn.pf-peq{padding:4px 9px;font-size:.8rem}
.pf-resumen{display:flex;gap:10px;flex-wrap:wrap;margin-bottom:12px}
.pf-resumen div{background:#fff;border:1px solid #dde3e8;border-radius:12px;padding:8px 16px;min-width:120px}
.pf-resumen b{display:block;font-size:1.4rem;color:#0f6a62}
.pf-resumen small{color:#5f6f7e}
.pf-filtros{display:flex;flex-wrap:wrap;gap:8px 12px;align-items:center;margin-bottom:10px;font-size:.9rem}
.pf-filtros select,.pf-filtros input[type=search]{font:inherit;padding:6px 8px;border:1px solid #c9d3db;border-radius:8px;background:#fff}
.pf-filtros input[type=search]{min-width:220px}
.pf-hoja .pf-filtros label{display:inline-flex!important;flex-direction:row!important;align-items:center;gap:6px;margin:0!important;width:auto!important;font-weight:600;color:#3b4b59}
.pf-hoja .pf-filtros select{width:auto!important;margin:0}
.pf-hoja .pf-filtros input[type=search]{width:auto!important;flex:0 1 260px;margin:0}
.pf-hoja .pf-filtros input[type=checkbox]{width:auto!important;margin:0}
.pf-hoja .pf-filtros .pf-chk{font-weight:400}
.pf-tabs{display:inline-flex;border:1px solid #178a80;border-radius:9px;overflow:hidden}
.pf-tabs button{font:inherit;border:none;background:#fff;color:#0f6a62;padding:7px 12px;cursor:pointer}
.pf-tabs button.act{background:#178a80;color:#fff}
.pf-scroll{overflow:auto;background:#fff;border:1px solid #dde3e8;border-radius:12px;max-height:calc(100vh - 290px)}
.pf-tabla{border-collapse:collapse;width:100%;font-size:.86rem}
.pf-tabla th{position:sticky;top:0;background:#eef3f5;text-align:left;padding:8px;border-bottom:1px solid #dde3e8;z-index:1;vertical-align:bottom}
.pf-tabla td{padding:6px 8px;border-bottom:1px solid #eef1f3;vertical-align:middle}
.pf-tabla tr:hover td{background:#f8fbfb}
.pf-tabla .pf-corto{max-width:190px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.pf-nw{white-space:nowrap}
.pf-oculto td{opacity:.5}
.pf-chip{display:inline-block;background:#e6f4f2;color:#0f6a62;border-radius:20px;padding:1px 8px;font-size:.75rem;margin:1px 0}
.pf-act button{font:inherit;font-weight:700;background:none;border:none;cursor:pointer;color:#0f6a62;text-align:center;padding:0;min-width:80px}
.pf-act button:hover{text-decoration:underline}
.pf-act small{display:block;font-weight:400;color:#5f6f7e;font-size:.72rem}
.pf-notas td:nth-child(2){min-width:180px}
.pf-celda{text-align:center}
.pf-nota{width:70px;text-align:center;font:inherit;padding:5px;border:1px solid #c9d3db;border-radius:6px;background:#fff}
.pf-nota:focus{outline:2px solid #178a8055;border-color:#178a80}
.pf-nota.pf-a{background:#e3f4e6;color:#1b6b2e;font-weight:700}
.pf-nota.pf-d{background:#fbe4e2;color:#a3261e;font-weight:700}
.pf-nota.pf-guardando{border-color:#e0a800}
.pf-nota.pf-guardada{border-color:#178a80;box-shadow:0 0 0 2px #178a8044}
.pf-nota.pf-error{border-color:#b3261e;background:#fff3f2}
.pf-prom{font-weight:700;text-align:center;color:#0f6a62}
.pf-modal{position:fixed;inset:0;z-index:960;background:rgba(15,30,40,.45);display:flex;align-items:center;justify-content:center;padding:12px}
.pf-modal-caja{background:#fff;border-radius:14px;padding:16px 18px;width:100%;max-width:520px;box-shadow:0 12px 34px rgba(0,0,0,.25)}
.pf-modal-caja h3{margin:0 0 12px}
.pf-modal-caja .pf-acciones{margin-bottom:0}
.pf-rec{position:fixed;left:16px;bottom:16px;z-index:940;max-width:560px;background:#fffbea;border:1px solid #e0c060;border-radius:12px;padding:10px 12px;display:flex;gap:8px;align-items:center;flex-wrap:wrap;box-shadow:0 6px 20px rgba(0,0,0,.15);font-size:.9rem}
.pf-rec span{flex:1 1 260px}
.pf-ic{width:18px;height:18px;flex:none}
@media (max-width:640px){.pf-cuerpo{padding:10px}.pf-filtros input[type=search]{min-width:0;flex:1 1 100%}.pf-scroll{max-height:none}.pf-rec{left:8px;right:8px}}
@media print{.pf-barra,.pf-filtros,.pf-rec{display:none!important}.pf-hoja{position:static}.pf-scroll{max-height:none;overflow:visible}}
`;
  document.head.appendChild(css);
}());

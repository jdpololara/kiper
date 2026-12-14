/* Archivo de documentos — Taller Activos I (2026-12-07).
   Un «drive» de la empresa: carpetas donde el grupo guarda los soportes que le llegan a la Bandeja de entrada
   (o que sube desde el computador), y marca cada uno «Pendiente» o «Contabilizado».
   1) Menú: «Archivo de documentos» dentro de «Herramientas» (después de «Taller de esta empresa»).
   2) Página #/archivo (#/archivo/c/ID abre una carpeta; #/archivo/pendientes; #/archivo/papelera).
   3) Al abrir un correo: junto a cada adjunto, «📁 Guardar en carpeta» (o «✓ En …» si ya lo guardaron).
   Usa api/archivo/* (archivo_docs.py). Lo pone archivo_docs.py al final de la página, después de sencillo.js. */
'use strict';
(function () {
  if (typeof RUTAS !== 'object' || typeof marco !== 'function' || typeof menu !== 'function') return;
  if (typeof ICON === 'object' && !ICON.archivo) ICON.archivo = '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>';
  const icono = (k) => (typeof ic === 'function' && typeof ICON === 'object' && ICON[k] ? ic(k) : '');
  const hayEmpresa = () => !!(S.estado && S.estado.usuario && S.estado.empresa);
  const tam = (b) => (b > 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round((b || 0) / 1024)) + ' KB');
  const fecha = (s) => (s ? s.slice(0, 16).replace('T', ' ') : '');
  const ext = (n) => ((n || '').match(/\.([a-z0-9]{1,6})$/i) || [, ''])[1].toLowerCase();
  const sinExt = (n) => (n || '').replace(/\.[a-z0-9]{1,6}$/i, '');
  const icoDoc = (n) => { const e = ext(n); return e === 'pdf' ? '📕' : ['xls', 'xlsx', 'csv'].includes(e) ? '📗' : ['doc', 'docx'].includes(e) ? '📘' : ['png', 'jpg', 'jpeg', 'gif', 'webp'].includes(e) ? '🖼️' : '📄'; };
  const seVe = (n) => ['pdf', 'png', 'jpg', 'jpeg', 'gif', 'webp', 'txt'].includes(ext(n));

  const css = document.createElement('style');
  css.textContent = `
.ad-wrap{display:grid;grid-template-columns:270px 1fr;gap:16px;align-items:start}
.ad-arbol{background:#fff;border:1px solid var(--borde,#e3e6ea);border-radius:10px;padding:8px}
.ad-arbol a{display:flex;align-items:center;gap:8px;padding:7px 9px;border-radius:7px;text-decoration:none;color:inherit;font-size:14px}
.ad-arbol a:hover{background:#f1f5f4}.ad-arbol a.on{background:#e6f3ef;font-weight:600}
.ad-arbol a .n{display:none}.ad-arbol a .p{background:#fdecc8;color:#7a5410;border-radius:9px;padding:0 6px;font-size:11.5px;margin-left:auto}
.ad-arbol .sub{padding-left:26px}.ad-arbol hr{border:0;border-top:1px solid #eceff1;margin:6px 4px}
.ad-cab{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:10px}
.ad-cab input[type=search]{max-width:260px}
.ad-docs{background:#fff;border:1px solid var(--borde,#e3e6ea);border-radius:10px;overflow:hidden}
.ad-doc{display:grid;grid-template-columns:34px 1fr auto auto;gap:10px;align-items:center;padding:10px 12px;border-top:1px solid #eef1f3}
.ad-doc:first-child{border-top:0}.ad-doc:hover{background:#fafcfb}
.ad-doc .ico{font-size:22px;text-align:center}.ad-doc .nom{font-weight:600;cursor:pointer;word-break:break-word}.ad-doc .nom:hover{text-decoration:underline}
.ad-doc .meta{font-size:12.5px;color:#6b7785;margin-top:2px}
.ad-est{border:0;border-radius:14px;padding:4px 10px;font-size:12.5px;cursor:pointer;white-space:nowrap}
.ad-est.pendiente{background:#fdecc8;color:#7a5410}.ad-est.contabilizado{background:#d9f2e6;color:#1d6b47}
.ad-acc{white-space:nowrap}.ad-acc button,.ad-acc a{border:1px solid var(--borde,#dde3e8);background:#fff;border-radius:7px;width:30px;height:28px;cursor:pointer;font-size:14px;line-height:26px;padding:0;margin-left:3px;display:inline-block;text-align:center;text-decoration:none;color:#33475b}
.ad-acc button:hover,.ad-acc a:hover{background:#eef6f4}
.ad-vacio{padding:28px;text-align:center;color:#6b7785}
.ad-tarjetas{display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:10px;margin-bottom:14px}
.ad-tarj{background:#fff;border:1px solid var(--borde,#e3e6ea);border-radius:10px;padding:12px;cursor:pointer;text-decoration:none;color:inherit}
.ad-tarj:hover{border-color:#9cc9bb;background:#fafcfb}.ad-tarj b{display:block;margin:4px 0 2px}.ad-tarj .ayuda{font-size:12.5px}
.ad-guardar{display:inline-flex;gap:6px;align-items:center;border:1px dashed #9cc9bb;background:#f3faf7;color:#1d6b47;border-radius:8px;padding:5px 9px;margin:4px 8px 4px -2px;cursor:pointer;font-size:13px}
.ad-guardar.ya{border-style:solid;background:#e6f3ef;cursor:pointer}
.ad-visor iframe,.ad-visor img{width:100%;height:70vh;border:1px solid #dde3e8;border-radius:8px;background:#f7f8f9;object-fit:contain}
@media (max-width:820px){.ad-wrap{grid-template-columns:1fr}.ad-doc{grid-template-columns:30px 1fr}.ad-doc .ad-est,.ad-doc .ad-acc{grid-column:2}}`;
  document.head.appendChild(css);

  /* ------------------------------------------------------------ 1) menú */
  const menuAntes = menu;
  menu = function () {
    const h = menuAntes.apply(this, arguments);
    try {
      if (!hayEmpresa() || h.indexOf('data-h="archivo"') >= 0) return h;
      const tpl = document.createElement('template');
      tpl.innerHTML = h;
      const R = tpl.content;
      // 2026-12-07: va dentro de «Herramientas» (grupo que arma sencillo.js), después de «Taller de esta empresa»
      const herr = R.querySelector('.ngrp[data-g="herramientas"] .nsub');
      const link = document.createElement('template');
      if (herr) {
        link.innerHTML = '<a href="#/archivo" data-h="archivo" class="nsub-a"><span class="nt">Archivo de documentos</span></a>';
        const tal = herr.querySelector('a[data-h="taller"]');
        if (tal) tal.after(link.content); else herr.prepend(link.content);
      } else {
        link.innerHTML = `<a href="#/archivo" data-h="archivo">${icono('archivo')}<span class="nt">Archivo de documentos</span></a>`;
        const ban = R.querySelector('a[data-h="correo"]');
        if (ban) ban.after(link.content); else R.appendChild(link.content);
      }
      const d = document.createElement('div');
      d.appendChild(R);
      return d.innerHTML;
    } catch (e) { console.error('archivo menu', e); return h; }
  };

  /* ------------------------------------------------------------ datos */
  const AD = { d: null };
  async function cargar() { AD.d = await api('archivo'); return AD.d; }
  const raices = () => AD.d.carpetas.filter((c) => !c.padre_id);
  const hijas = (id) => AD.d.carpetas.filter((c) => c.padre_id === id);
  const carp = (id) => AD.d.carpetas.find((c) => c.id === id);
  const rutaCarp = (id) => { const c = carp(id); if (!c) return '—'; const p = c.padre_id ? carp(c.padre_id) : null; return p ? `${p.nombre} › ${c.nombre}` : c.nombre; };
  const totalCon = (c) => { let n = c.n, p = c.pendientes; hijas(c.id).forEach((h) => { n += h.n; p += h.pendientes; }); return [n, p]; };
  function opcionesCarpetas(sel) {
    return raices().map((c) => `<option value="${c.id}" ${c.id === sel ? 'selected' : ''}>${esc(c.nombre)}</option>` +
      hijas(c.id).map((h) => `<option value="${h.id}" ${h.id === sel ? 'selected' : ''}>&nbsp;&nbsp;&nbsp;↳ ${esc(h.nombre)}</option>`).join('')).join('');
  }

  /* ------------------------------------------------------------ 2) página */
  function arbol(vista, cid) {
    const pend = AD.d.docs.filter((d) => d.estado !== 'contabilizado').length;
    // las subcarpetas solo se ven cuando se abre su carpeta (2026-12-07)
    const it = (c, sub, nh, abierta) => { const [n, p] = sub ? [c.n, c.pendientes] : totalCon(c);
      return `<a href="#/archivo/c/${c.id}" class="${sub ? 'sub ' : ''}${cid === c.id ? 'on' : ''}" title="${nh ? nh + ' subcarpeta' + (nh > 1 ? 's' : '') : ''}">${sub ? '📂' : abierta && nh ? '📂' : '📁'} <span>${esc(c.nombre)}${nh && !abierta ? ' <small style="color:#8a96a3">▸</small>' : ''}</span><span class="n">${n || ''}</span>${p ? `<span class="p" title="Pendientes por contabilizar">${p}</span>` : ''}</a>`; };
    return `<nav class="ad-arbol">
      <a href="#/archivo" class="${vista === 'inicio' ? 'on' : ''}">🗂️ <span>Todas las carpetas</span><span class="n">${AD.d.docs.length || ''}</span></a>
      <a href="#/archivo/pendientes" class="${vista === 'pendientes' ? 'on' : ''}">⏳ <span>Pendientes por contabilizar</span>${pend ? `<span class="p">${pend}</span>` : ''}</a>
      <hr>${raices().map((c) => { const abierta = cid && (cid === c.id || (carp(cid) || {}).padre_id === c.id); const hs = hijas(c.id);
        return it(c, false, hs.length, abierta) + (abierta ? hs.map((h) => it(h, true)).join('') : ''); }).join('')}
      <hr><a href="#/archivo/papelera" class="${vista === 'papelera' ? 'on' : ''}">🗑️ <span>Papelera</span><span class="n">${AD.d.papelera.length || ''}</span></a></nav>`;
  }

  function filaDoc(d, enPapelera) {
    const origen = d.correo_asunto ? `📧 Del correo «${esc(d.correo_asunto)}»` : '📤 Subido desde el computador';
    return `<div class="ad-doc" data-d="${d.id}">
      <div class="ico">${icoDoc(d.nombre)}</div>
      <div><div class="nom" data-ver="${d.id}" title="Ver el documento">${esc(d.nombre)}</div>
        <div class="meta">${origen} · ${esc(d.por)} · ${fecha(d.creado)} · ${tam(d.tam)}${AD.vista !== 'carpeta' ? ` · <b>${esc(rutaCarp(d.carpeta_id))}</b>` : ''}${d.nota ? `<br>📝 ${esc(d.nota)}` : ''}</div></div>
      ${enPapelera ? `<span class="ayuda">Borrado ${fecha(d.borrado)}</span>` : `<button class="ad-est ${d.estado}" data-est="${d.id}" title="Clic para cambiar">${d.estado === 'contabilizado' ? '✅ Contabilizado' : '⏳ Pendiente'}</button>`}
      <div class="ad-acc">${enPapelera
        ? `<button data-rec="${d.id}" title="Recuperar">↩</button><button data-bor="${d.id}" title="Borrar para siempre">✕</button>`
        : `<button data-ver="${d.id}" title="Ver">👁</button><a href="api/archivo/doc/${d.id}/ver?bajar=1" title="Descargar">⬇</a><button data-edi="${d.id}" title="Cambiar nombre, mover o anotar">✏️</button><button data-bor="${d.id}" title="Mandar a la papelera">🗑</button>`}</div></div>`;
  }

  async function pagina(p) {
    p = p || [];
    await cargar();
    let vista = 'inicio', cid = null, docs = AD.d.docs, titulo = 'Todas las carpetas';
    if (p[0] === 'c' && carp(+p[1])) { vista = 'carpeta'; cid = +p[1]; const ids = [cid, ...hijas(cid).map((h) => h.id)]; docs = docs.filter((d) => ids.includes(d.carpeta_id)); titulo = rutaCarp(cid); }
    else if (p[0] === 'pendientes') { vista = 'pendientes'; docs = docs.filter((d) => d.estado !== 'contabilizado'); titulo = 'Pendientes por contabilizar'; }
    else if (p[0] === 'papelera') { vista = 'papelera'; docs = AD.d.papelera; titulo = 'Papelera'; }
    AD.vista = vista; AD.cid = cid;
    const c = cid ? carp(cid) : null;
    const cuerpo = vista === 'inicio'
      ? `<div class="ad-tarjetas">${raices().map((x) => { const [n, pp] = totalCon(x); return `<a class="ad-tarj" href="#/archivo/c/${x.id}"><span style="font-size:24px">📁</span><b>${esc(x.nombre)}</b><span class="ayuda">${n ? n + ' documento' + (n > 1 ? 's' : '') : 'Vacía'}${pp ? ` · <span style="color:#7a5410">${pp} pendiente${pp > 1 ? 's' : ''}</span>` : ''}</span></a>`; }).join('')}</div>
         <h3 style="margin:6px 0 8px">Guardados hace poco</h3>`
      : '';
    const lista = (vista === 'inicio' ? docs.slice(0, 12) : docs);
    marco('Archivo de documentos', `<div class="entre"><div><h1>Archivo de documentos</h1>
        <p class="sub">Archivo de <b>${esc(AD.d.empresa || 'la empresa')}</b>. Guarden aquí cada soporte que les llega al correo, en su carpeta, y márquenlo cuando ya esté contabilizado. Lo ve todo el grupo.</p></div>
        <div class="acciones"><button class="btn" id="adsub">📤 Subir archivo</button><button class="btn sec" id="adnc">📁 Nueva carpeta</button></div></div>
      <div class="ad-wrap">${arbol(vista, cid)}<div>
        <div class="ad-cab"><h2 style="margin:0;flex:1 1 auto">${esc(titulo)}</h2>
          ${c ? `<button class="btn gris peq" id="adren">Cambiar nombre</button>${!c.padre_id ? '<button class="btn gris peq" id="adsubc">+ Subcarpeta</button>' : ''}<button class="btn gris peq" id="adbc">Borrar carpeta</button>` : ''}
          <input type="search" id="adq" placeholder="Buscar por nombre…"></div>
        ${cuerpo}
        <div class="ad-docs" id="adlista">${lista.length ? lista.map((d) => filaDoc(d, vista === 'papelera')).join('')
          : `<div class="ad-vacio">${vista === 'papelera' ? 'La papelera está vacía.' : vista === 'pendientes' ? '¡Todo está contabilizado! 🎉' : 'Todavía no hay documentos aquí.<br>Abra un correo de la <a href="#/correo">Bandeja de entrada</a> y use «📁 Guardar en carpeta» junto al adjunto, o suba un archivo.'}</div>`}</div>
        ${vista === 'papelera' && docs.length ? '<p class="ayuda" style="margin-top:8px">Lo que se borra de la papelera ya no se puede recuperar.</p>' : ''}
      </div></div>`);
    ligar(docs);
  }

  function ligar(docs) {
    const q = document.getElementById('adq');
    q.oninput = () => {
      const t = q.value.trim().toLowerCase();
      const base = t ? (AD.vista === 'papelera' ? AD.d.papelera : AD.d.docs).filter((d) => (d.nombre + ' ' + (d.correo_asunto || '') + ' ' + (d.nota || '')).toLowerCase().includes(t)) : (AD.vista === 'inicio' ? docs.slice(0, 12) : docs);
      document.getElementById('adlista').innerHTML = base.length ? base.map((d) => filaDoc(d, AD.vista === 'papelera')).join('') : '<div class="ad-vacio">No hay documentos con ese nombre.</div>';
      ligarFilas();
    };
    document.getElementById('adsub').onclick = () => subir(AD.cid);
    document.getElementById('adnc').onclick = () => nuevaCarpeta(null);
    const $i = (id) => document.getElementById(id);
    if ($i('adsubc')) $i('adsubc').onclick = () => nuevaCarpeta(AD.cid);
    if ($i('adren')) $i('adren').onclick = () => { const c = carp(AD.cid); const n = prompt('Nuevo nombre de la carpeta', c.nombre); if (n && n.trim() && n !== c.nombre) intenta(async () => { await api('archivo/carpeta/' + c.id, { method: 'PUT', body: { nombre: n } }); toast('Carpeta renombrada'); pagina(['c', c.id]); }); };
    if ($i('adbc')) $i('adbc').onclick = () => { const c = carp(AD.cid); if (confirm(`¿Borrar la carpeta «${c.nombre}»? Solo se puede si está vacía.`)) intenta(async () => { await api('archivo/carpeta/' + c.id, { method: 'DELETE' }); toast('Carpeta borrada'); location.hash = c.padre_id ? '#/archivo/c/' + c.padre_id : '#/archivo'; }); };
    ligarFilas();
  }

  function ligarFilas() {
    const todos = [...AD.d.docs, ...AD.d.papelera];
    const D = (id) => todos.find((d) => d.id === +id);
    const recargar = () => pagina(location.hash.replace(/^#\/?/, '').split('/').slice(1));
    document.querySelectorAll('#adlista [data-ver]').forEach((b) => b.onclick = () => ver(D(b.dataset.ver)));
    document.querySelectorAll('#adlista [data-est]').forEach((b) => b.onclick = () => intenta(async () => {
      const d = D(b.dataset.est); const nuevo = d.estado === 'contabilizado' ? 'pendiente' : 'contabilizado';
      await api('archivo/doc/' + d.id, { method: 'PUT', body: { estado: nuevo } }); toast(nuevo === 'contabilizado' ? 'Marcado como contabilizado' : 'Marcado como pendiente'); recargar(); }));
    document.querySelectorAll('#adlista [data-edi]').forEach((b) => b.onclick = () => editar(D(b.dataset.edi)));
    document.querySelectorAll('#adlista [data-rec]').forEach((b) => b.onclick = () => intenta(async () => { await api('archivo/doc/' + b.dataset.rec, { method: 'PUT', body: { recuperar: true } }); toast('Documento recuperado'); recargar(); }));
    document.querySelectorAll('#adlista [data-bor]').forEach((b) => b.onclick = () => {
      const d = D(b.dataset.bor);
      const msg = d.borrado ? `¿Borrar «${d.nombre}» para siempre? Ya no se puede recuperar.` : `¿Mandar «${d.nombre}» a la papelera?`;
      if (confirm(msg)) intenta(async () => { await api('archivo/doc/' + d.id, { method: 'DELETE' }); toast(d.borrado ? 'Borrado' : 'Está en la papelera'); recargar(); });
    });
  }

  function anchoModal(px) { const c = document.querySelector('#modal .modal-caja'); if (c) c.style.maxWidth = px + 'px'; }

  function ver(d) {
    if (!d) return;
    const url = `api/archivo/doc/${d.id}/ver`;
    const e = ext(d.nombre);
    modal(`<div class="ad-visor"><div class="entre" style="gap:8px;align-items:flex-start"><h2 style="margin:0">${icoDoc(d.nombre)} ${esc(d.nombre)}</h2>
        <div style="white-space:nowrap"><a class="btn gris peq" href="${url}" target="_blank" rel="noopener">↗ Otra pestaña</a> <a class="btn gris peq" href="${url}?bajar=1">⬇ Descargar</a> <button class="btn gris peq" onclick="cerrarModal()">✕</button></div></div>
      <p class="ayuda" style="margin:6px 0">${esc(rutaCarp(d.carpeta_id))} · ${d.estado === 'contabilizado' ? '✅ Contabilizado' : '⏳ Pendiente'}${d.correo_asunto ? ` · Del correo «${esc(d.correo_asunto)}»` : ''}</p>
      ${seVe(d.nombre) ? (['png', 'jpg', 'jpeg', 'gif', 'webp'].includes(e) ? `<img src="${url}" alt="">` : `<iframe src="${url}"></iframe>`) : '<div class="tarjeta ayuda">Este tipo de archivo no se puede ver aquí. Descárguelo para abrirlo.</div>'}</div>`);
    anchoModal(980);
  }

  function editar(d) {
    modal(`<h2 style="margin-top:0">✏️ ${esc(d.nombre)}</h2>
      <div class="campo"><label>Nombre</label><input id="aden" value="${esc(sinExt(d.nombre))}"></div>
      <div class="campo"><label>Carpeta</label><select id="adec">${opcionesCarpetas(d.carpeta_id)}</select></div>
      <div class="campo"><label>Nota (opcional)</label><input id="adeo" value="${esc(d.nota)}" placeholder="Ej.: falta la firma del proveedor; se registró con CE-0005"></div>
      <div class="acciones"><button class="btn" id="adeg">Guardar</button><button class="btn gris" onclick="cerrarModal()">Cancelar</button></div>`);
    anchoModal(560);
    document.getElementById('adeg').onclick = () => intenta(async () => {
      await api('archivo/doc/' + d.id, { method: 'PUT', body: { nombre: document.getElementById('aden').value, carpeta_id: +document.getElementById('adec').value, nota: document.getElementById('adeo').value } });
      cerrarModal(); toast('Cambios guardados'); pagina(location.hash.replace(/^#\/?/, '').split('/').slice(1));
    });
  }

  function nuevaCarpeta(padre) {
    const P = padre ? carp(padre) : null;
    modal(`<h2 style="margin-top:0">📁 Nueva ${P ? 'subcarpeta en «' + esc(P.nombre) + '»' : 'carpeta'}</h2>
      <div class="campo"><label>Nombre</label><input id="adnn" placeholder="${P ? 'Ej.: Noviembre 2026' : 'Ej.: Notas crédito'}"></div>
      ${P ? '' : `<div class="campo"><label>Dentro de (opcional)</label><select id="adnp"><option value="">— Carpeta principal —</option>${raices().map((c) => `<option value="${c.id}">${esc(c.nombre)}</option>`).join('')}</select></div>`}
      <div class="acciones"><button class="btn" id="adng">Crear</button><button class="btn gris" onclick="cerrarModal()">Cancelar</button></div>`);
    anchoModal(520);
    document.getElementById('adnn').focus();
    document.getElementById('adng').onclick = () => intenta(async () => {
      const sel = document.getElementById('adnp');
      const r = await api('archivo/carpeta', { body: { nombre: document.getElementById('adnn').value, padre_id: padre || (sel && sel.value ? +sel.value : null) } });
      cerrarModal(); toast('Carpeta creada'); location.hash = '#/archivo/c/' + r.id;
    });
  }

  function subir(cid) {
    modal(`<h2 style="margin-top:0">📤 Subir un archivo al archivo de la empresa</h2>
      <div class="campo"><label>Archivo (PDF, Excel, imagen… hasta 10 MB)</label><input type="file" id="adsf"></div>
      <div class="campo"><label>Carpeta</label><select id="adsc"><option value="">Elija la carpeta…</option>${opcionesCarpetas(cid)}</select></div>
      <div class="campo"><label>Nombre con el que queda archivado</label><input id="adsn" placeholder="Ej.: FE-1020 Papelería El Lápiz"></div>
      <div class="acciones"><button class="btn" id="adsg">Subir</button><button class="btn gris" onclick="cerrarModal()">Cancelar</button></div>`);
    anchoModal(560);
    const f = document.getElementById('adsf'), n = document.getElementById('adsn');
    f.onchange = () => { if (f.files[0] && !n.value) n.value = sinExt(f.files[0].name); };
    document.getElementById('adsg').onclick = () => intenta(async () => {
      const a = f.files[0], c = document.getElementById('adsc').value;
      if (!a) throw new Error('Elija el archivo');
      if (!c) throw new Error('Elija la carpeta donde va');
      if (a.size > 10 * 1048576) throw new Error('El archivo pasa de 10 MB');
      const fd = new FormData(); fd.append('archivo', a, a.name); fd.append('carpeta_id', c); fd.append('nombre', n.value);
      const b = document.getElementById('adsg'); b.disabled = true; b.textContent = 'Subiendo…';
      try {
        const r = await fetch('api/archivo/subir', { method: 'POST', body: fd, credentials: 'same-origin' });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error || 'No se pudo subir');
      } finally { b.disabled = false; b.textContent = 'Subir'; }
      cerrarModal(); toast('Archivo guardado'); location.hash = '#/archivo/c/' + c; if (AD.cid === +c) pagina(['c', c]);
    });
  }

  /* ---- celular: tocar fuera del menú lateral lo cierra (sin activar lo que esté debajo) */
  document.addEventListener('click', (ev) => {
    const lat = document.getElementById('lat');
    if (!lat || !lat.classList.contains('abierto')) return;
    if (lat.contains(ev.target) || (ev.target.closest && ev.target.closest('.menu-btn'))) return;
    lat.classList.remove('abierto');
    ev.preventDefault(); ev.stopPropagation();
  }, true);

  RUTAS.archivo = async (p) => {
    if (!hayEmpresa()) return marco('Archivo de documentos', '<div class="aviso">Entre primero a una empresa para ver su archivo de documentos.</div>');
    return pagina(p);
  };

  /* ------------------------------------------------------------ 3) en el correo: «📁 Guardar en carpeta» */
  async function guardarDesdeCorreo(aid, nombre, asunto, alListo) {
    if (!AD.d) await cargar();
    modal(`<h2 style="margin-top:0">📁 Guardar en el archivo de la empresa</h2>
      <p class="ayuda" style="margin-top:0">${icoDoc(nombre)} <b>${esc(nombre)}</b>${asunto ? ` · del correo «${esc(asunto)}»` : ''}</p>
      <div class="campo"><label>¿En qué carpeta va?</label><select id="adgc"><option value="">Elija la carpeta…</option>${opcionesCarpetas(null)}</select>
        <div class="ayuda">¿No está la carpeta? Créela en <a href="#/archivo" onclick="cerrarModal()">Archivo de documentos</a>.</div></div>
      <div class="campo"><label>Nombre con el que queda archivado</label><input id="adgn" value="${esc(sinExt(nombre))}"><div class="ayuda">Sugerencia: tipo y número del documento y el tercero. Ej.: «FE-1020 Papelería El Lápiz».</div></div>
      <label style="display:flex;gap:8px;align-items:center;margin:8px 0"><input type="checkbox" id="adgk" style="width:auto"> Ya lo contabilizamos</label>
      <div class="acciones"><button class="btn" id="adgg">Guardar</button><button class="btn gris" onclick="cerrarModal()">Cancelar</button></div>`);
    anchoModal(560);
    document.getElementById('adgg').onclick = () => intenta(async () => {
      const c = document.getElementById('adgc').value;
      if (!c) throw new Error('Elija la carpeta donde va');
      const r = await api('archivo/desde_correo', { body: { arch_id: aid, carpeta_id: +c, nombre: document.getElementById('adgn').value } });
      if (document.getElementById('adgk').checked) await api('archivo/doc/' + r.id, { method: 'PUT', body: { estado: 'contabilizado' } });
      cerrarModal(); toast('Guardado en «' + rutaCarp(+c) + '»'); AD.d = null;
      if (alListo) alListo();
    });
  }

  async function decorarCorreo(cid) {
    if (!hayEmpresa()) return;
    const adj = [...document.querySelectorAll('#vista a.sc-adj[href*="api/correo/arch/"]')];
    if (!adj.length) return;
    let ya = [];
    try { ya = await api('archivo/correo/' + cid); } catch (e) { return; }
    const asunto = (document.querySelector('#vista .sc-leer h1') || {}).textContent || '';
    adj.forEach((a) => {
      const aid = +(a.getAttribute('href').match(/arch\/(\d+)/) || [])[1];
      if (!aid) return;
      const sig = a.nextElementSibling;
      if (sig && sig.classList.contains('ad-guardar')) sig.remove();
      const g = ya.find((x) => x.correo_arch_id === aid);
      const nombre = (a.textContent || '').replace(/^\s*📄\s*/, '').replace(/\s+\d+(\.\d+)?\s*(KB|MB)\s*$/, '').trim();
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'ad-guardar' + (g ? ' ya' : '');
      b.innerHTML = g ? `✓ En «${esc(g.carpeta || 'archivo')}»` : '📁 Guardar en carpeta';
      b.title = g ? 'Ya está en el archivo. Clic para ir a la carpeta.' : 'Guardar este adjunto en el archivo de la empresa';
      b.onclick = (ev) => { ev.preventDefault(); ev.stopPropagation();
        if (g) { location.hash = '#/archivo'; return; }
        guardarDesdeCorreo(aid, nombre, asunto, () => decorarCorreo(cid)); };
      a.after(b);
    });
  }

  if (RUTAS.correo) {
    const correoAntes = RUTAS.correo;
    RUTAS.correo = async (p) => {
      const r = await correoAntes(p);
      try { if (p && /^\d+$/.test(p[0] || '')) await decorarCorreo(+p[0]); } catch (e) { console.error('archivo correo', e); }
      return r;
    };
  }
})();

/* Aula Contable (2026-12-05): se AGREGA al menú «Mis firmas» y «Revisar en vivo» (instructor) y «Mis empresas de práctica» (aprendiz). Firmas = Grupos Colaborativos; empresas = prácticas de siempre; nada se bloquea.
   Instructor: Mis firmas · Firma · Empresa de taller (documentos, clave con vista previa, aprendices) · Por revisar · Revisar entrega.
   Aprendiz: Mis talleres · abrir la empresa · Enviar · ver correcciones.
   Todo lo demás del sistema sigue igual, en «Más opciones». Se carga DE ÚLTIMO en index.html. */
'use strict';
(function () {
  if (typeof RUTAS !== 'object' || typeof marco !== 'function') return;
  const F = { pend: 0, mia: null };
  const yo = () => S.estado && S.estado.usuario;
  const instr = () => yo() && S.estado.usuario.role === 'instructor' && !S.estado.corrige;
  const fecha = (s) => { if (!s) return ''; const d = new Date(String(s).replace(' ', 'T')); return isNaN(d) ? String(s).slice(0, 16) : d.toLocaleString('es-CO', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }); };
  const ESTADO = {
    sin_empezar: ['gris', 'Sin empezar'], en_curso: ['a', 'Trabajando'], enviada: ['a', 'Enviado, por revisar'],
    devuelta: ['r', 'Devuelto para corregir'], aprobada: ['v', 'Aprobado'],
  };
  const etq = (e) => { const [c, t] = ESTADO[e] || ['gris', e]; return `<span class="etq ${c === 'gris' ? '' : c} fm-etq">${t}</span>`; };
  const sub = () => location.hash.replace(/^#\/?/, '').split('/');
  const tam = (n) => n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';
  const subir = async (url, archivo) => {
    const fd = new FormData(); fd.append('archivo', archivo);
    const r = await fetch('api/' + url, { method: 'POST', body: fd, credentials: 'same-origin' });
    let d = {}; try { d = await r.json(); } catch (e) { /* vacío */ }
    if (!r.ok) throw new Error(d.error || 'Error ' + r.status);
    return d;
  };

  const css = document.createElement('style');
  css.textContent = `.fm-cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:14px;margin-top:14px}
.fm-card{background:#fff;border:1px solid var(--borde);border-radius:12px;padding:16px;box-shadow:var(--sombra);cursor:pointer;display:flex;flex-direction:column;gap:6px;text-decoration:none;color:var(--texto)}
.fm-card:hover{border-color:var(--verde)}.fm-card h3{margin:0;font-size:17px}.fm-card small{color:var(--suave)}
.fm-card .fm-num{display:flex;gap:14px;flex-wrap:wrap;font-size:13px;color:var(--suave)}.fm-card .fm-num b{color:var(--texto);font-size:15px}
.fm-nuevo{border-style:dashed;align-items:center;justify-content:center;color:var(--verde-o);font-weight:600;min-height:120px}
.fm-cab{display:flex;gap:10px;align-items:center;justify-content:space-between;flex-wrap:wrap;margin-bottom:6px}
.fm-cab h2{margin:0;font-size:20px}.fm-migas{font-size:13px;color:var(--suave);margin-bottom:4px}.fm-migas a{color:var(--suave)}
.fm-sec{background:#fff;border:1px solid var(--borde);border-radius:12px;padding:16px;margin-top:14px}
.fm-sec h3{margin:0 0 4px;font-size:16px;display:flex;align-items:center;gap:8px}.fm-sec>p{margin:2px 0 10px;color:var(--suave);font-size:14px}
.fm-paso{display:inline-grid;place-items:center;width:24px;height:24px;border-radius:50%;background:var(--verde-c);color:var(--verde-o);font-size:13px;font-weight:700}
.fm-fila{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
.fm-lista{list-style:none;padding:0;margin:0}.fm-lista li{display:flex;gap:10px;align-items:center;justify-content:space-between;padding:8px 0;border-bottom:1px solid var(--borde);flex-wrap:wrap}
.fm-lista li:last-child{border-bottom:0}
.fm-etq{white-space:nowrap;align-self:flex-start}.fm-priv{background:#f3eefc;color:#5b3fa0;border-radius:20px;padding:2px 9px;font-size:12px;font-weight:600}
.fm-obs{background:var(--rojo-c);border-left:4px solid var(--rojo);padding:10px 12px;border-radius:8px;margin:8px 0;white-space:pre-wrap}
.fm-obs.ok{background:var(--verde-c);border-left-color:var(--verde)}
.fm-banda{display:flex;gap:10px;align-items:center;justify-content:space-between;flex-wrap:wrap;background:#fff;border:1px solid var(--borde);border-left:4px solid var(--verde);border-radius:10px;padding:10px 14px;margin-bottom:12px}
.fm-grande{font-size:28px;font-weight:700}.fm-mal td{background:#fff7f6}
a[href="conciliacion/instructor"],a[href="conciliacion/taller"]{display:none!important}
.fm-blq{margin:4px 0}.fm-blq .fm-tit{font-size:11px;text-transform:uppercase;letter-spacing:.05em;color:var(--verde-o);font-weight:700;padding:6px 10px 2px}.fm-apr td{opacity:.6}
.nav .fm-badge{margin-left:auto;background:var(--ambar-c);color:var(--ambar);border-radius:20px;padding:0 7px;font-size:11.5px;font-weight:700}
.fm-acciones{display:flex;gap:8px;flex-wrap:wrap;padding:12px 0}.fm-acciones.fm-pegado{position:sticky;bottom:0;background:var(--fondo)}
@media (max-width:640px){.fm-cards{grid-template-columns:1fr}}`;
  document.head.appendChild(css);


  /* «Ejercicios y prácticas» y el «Taller guiado de conciliación» ya no salen en el menú (las prácticas están en Mis firmas / Mis empresas de práctica) */
  function quitarDelMenu(html) {
    const t = document.createElement('template'); t.innerHTML = html;
    t.content.querySelectorAll('a[data-h="ejercicios"], a[href="#/ejercicios"], a[href="conciliacion/taller"], a[href="conciliacion/instructor"]').forEach((x) => x.remove());
    t.content.querySelectorAll('.ngrp').forEach((g) => { const s = g.querySelector(':scope > .nsub'); if (s && !s.querySelector('a')) g.remove(); });
    const d = document.createElement('div'); d.appendChild(t.content); return d.innerHTML;
  }

  /* ------------------------------------------------------------------ menú: se AGREGA «Aula Contable» arriba; el menú de siempre no cambia */
  const menuAntes = menu;
  const CHEV = '<svg class="chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 9l6 6 6-6"/></svg>';
  const ICG = {
    seguir: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="8" r="3.5"/><path d="M2 20c0-3.5 3-6 7-6s7 2.5 7 6"/><path d="M16 4a3.5 3.5 0 0 1 0 7M18 14c2.3.6 4 2.8 4 6"/></svg>',
    calificar: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="9" r="6"/><path d="M8.5 14L7 22l5-3 5 3-1.5-8"/></svg>',
    grupos: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="7" width="18" height="13" rx="2"/><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>',
    ajustes: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.4-.6-.6-2.4z"/></svg>',
  };
  const enlace = (h, t) => `<a href="#/${h}" data-h="${h}" class="nsub-a"><span class="nt">${t}</span></a>`;
  function grupoHTML(id, titulo, items) {
    return `<div class="ngrp" data-g="fm_${id}"><button type="button" class="ncab">${ICG[id] || ''}<span class="nt">${titulo}</span>${CHEV}</button><div class="nsub">${items}</div></div>`;
  }
  /* Instructor fuera de una empresa: todo en menús desplegables, según lo que se hace */
  function menuInstructorFuera(html) {
    const t = document.createElement('template'); t.innerHTML = html;
    const raiz = t.content;
    // menos cosas: el «Tablero de tareas» y el panel viejo repetían lo que ya muestra «Revisar en vivo» (siguen existiendo, solo salen del menú)
    const FUERA = ['empresas/tablero', 'aula', 'aprendices', 'porrevisar', 'revision', 'errores', 'notas', 'firmas'];
    const DEST = { 'empresas/aprendices': 'ajustes' };
    const G = { seguir: [], ajustes: [] };
    [...raiz.children].forEach((el) => {
      if (el.matches('.nsep, .ei-sep')) { el.remove(); return; }
      if (!el.matches('a')) return;           // títulos (Ficha …) y grupos que ya son desplegables se quedan
      const h = el.getAttribute('data-h');
      if (h === 'empresas' || h === 'aulac') return;            // Inicio y Aula Contable quedan arriba, solos
      if (FUERA.includes(h)) { el.remove(); return; }
      el.classList.add('nsub-a'); el.classList.remove('act');
      G[DEST[h] || 'ajustes'].push(el.outerHTML); el.remove();
    });
    const titulo = { seguir: 'Revisar y calificar', ajustes: 'Grupos y ajustes' };
    const d = document.createElement('div'); d.appendChild(raiz);
    const ini = d.querySelector('a[data-h="empresas"]');
    const grupos = Object.keys(G).filter((k) => G[k].length).map((k) => grupoHTML(k, titulo[k], G[k].join(''))).join('');
    if (ini) ini.insertAdjacentHTML('afterend', '<div class="nsep"></div>' + grupos); else d.insertAdjacentHTML('beforeend', grupos);
    return d.innerHTML;
  }
  /* Dentro de una empresa: nada suelto; «Volver» usa el renglón de siempre y lo nuevo va dentro de «Aula Contable» */
  function meterEnAula(html, items, volver) {
    const t = document.createElement('template'); t.innerHTML = html;
    const d = document.createElement('div'); d.appendChild(t.content);
    if (volver) {
      const v = d.querySelector('a.ao-volver');
      if (v) { v.setAttribute('data-fmvolver', '1'); v.querySelector('.nt').textContent = volver.t; }
      else items = `<a href="#" data-fmvolver="1" class="nsub-a"><span class="nt">${esc(volver.t)}</span></a>` + items;
    }
    const sub = d.querySelector('.naula > .nsub');
    if (sub) sub.insertAdjacentHTML('afterbegin', items);
    else if (items) d.insertAdjacentHTML('afterbegin', items.replace(/ class="nsub-a"/g, ''));
    return d.innerHTML;
  }
  menu = function () {
    let viejo = menuAntes();
    try {
      if (!yo()) return viejo;
      viejo = quitarDelMenu(viejo);
      if (instr()) {
        let volver = null; try { volver = JSON.parse(sessionStorage.getItem('fm_volver') || 'null'); } catch (e) { /* nada */ }
        if (S.estado.empresa) return meterEnAula(viejo.replace(/<a [^>]*data-h="aula"[^>]*>.*?<\/a>/, ''), '', volver);
        return menuInstructorFuera(viejo).replace(/(<a [^>]*data-h="empresas"[^>]*>.*?<\/a>)/, '$1<a href="#/firmas" data-h="aulac"><span class="nt">🎓 Aula Contable</span></a>');
      }
      if (S.estado.practica || !S.estado.usuario.empresa_id) return viejo;
      return meterEnAula(viejo, enlace('mistalleres', '📂 Mis empresas'), null);
    } catch (e) { console.error('aula contable menú', e); return viejo; }
  };
  document.addEventListener('click', (ev) => {
    const v = ev.target.closest('[data-fmvolver]');
    if (!v) return;
    ev.preventDefault();
    let destino = '#/aprendices'; try { destino = JSON.parse(sessionStorage.getItem('fm_volver')).h; } catch (e) { /* nada */ }
    sessionStorage.removeItem('fm_volver');
    intenta(async () => { await api('instructor/salir', { body: {} }); location.hash = destino; await iniciar(); });
  });

  /* ------------------------------------------------------------------ rutas (sin redirigir: al entrar todo sigue como siempre) */
  const PROPIAS = ['aprendices', 'firmas', 'firma', 'tallerf', 'porrevisar', 'entrega', 'mistalleres', 'mitaller'];
  const rutaAntes = ruta;
  ruta = async function () {
    const p = sub();
    if (yo() && PROPIAS.includes(p[0])) {
      clearInterval(F.vivo);
      try { await PAG[p[0]](p.slice(1)); } catch (e) { marco('Error', `<div class="aviso mal">${esc(e.message)}</div>`); }
      window.scrollTo(0, 0);
      return;
    }
    clearInterval(F.vivo);
    return rutaAntes();
  };
  PROPIAS.forEach((r) => { RUTAS[r] = (p) => PAG[r](p || []); });

  async function fueraDeEmpresa() {
    if (S.estado.empresa || S.estado.practica) {
      await api('instructor/salir', { body: {} });
      S.estado = await (await fetch('api/estado')).json();
      S.m = null;
    }
  }

  const PAG = {};
  const estTaller = (t) => !t.publicado ? '<span class="etq">Sin publicar</span>' : t.abierto ? '<span class="etq v">Abierta a los aprendices</span>' : '<span class="etq">Cerrada (no la ven)</span>';

  /* ================================================================== INSTRUCTOR */
  PAG.firmas = async () => {
    await fueraDeEmpresa();
    const d = await api('firmas');
    marco('Mis firmas', `<div class="fm-cab"><div><h2>Mis firmas</h2><div class="fm-migas">${esc(S.estado.ficha ? S.estado.ficha.nombre : '')} · cada firma es uno de sus Grupos Colaborativos, con sus mismos aprendices</div></div>
      </div>
      <div class="fm-cards">${d.firmas.map((f) => `<a class="fm-card" href="#/firma/${f.id}"><h3>${esc(f.nombre)}</h3><small>Código para unirse: <b>${esc(f.codigo || '')}</b></small>
        <div class="fm-num"><span><b>${f.aprendices}</b> aprendices</span><span><b>${f.talleres}</b> prácticas</span><span><b>${f.abiertas}</b> abiertas</span></div></a>`).join('')}
        <button class="fm-card fm-nuevo" id="fmnueva">＋ Nuevo Grupo Colaborativo</button></div>`);
    $('#fmnueva').onclick = () => {
      modal(`<h3>Nuevo Grupo Colaborativo (firma)</h3><label>Nombre</label><input id="fmn" placeholder="Firma Contable Los Andes">
        <div class="fm-fila" style="margin-top:12px"><button class="btn" id="fmok">Crear</button><button class="btn gris" onclick="cerrarModal()">Cancelar</button></div>`);
      setTimeout(() => $('#fmn').focus(), 50);
      $('#fmok').onclick = () => intenta(async () => { const r = await api('firmas', { body: { nombre: $('#fmn').value } }); cerrarModal(); S.estado = await (await fetch('api/estado')).json(); location.hash = '#/firma/' + r.id; });
    };
  };

  PAG.firma = async (p) => {
    await fueraDeEmpresa();
    const id = +p[0];
    const d = await api('firmas/' + id);
    const f = d.firma;
    marco(f.nombre, `<div class="fm-migas"><a href="#/firmas">Mis firmas</a> ›</div>
      <div class="fm-cab"><h2>${esc(f.nombre)}</h2><div class="fm-fila"><span class="chip">Código para unirse: ${esc(f.codigo || '')}</span><button class="btn gris peq" id="fmren">Cambiar nombre</button></div></div>
      <div class="fm-sec"><h3>Prácticas y ejercicios (las empresas)</h3><p>Son las prácticas de siempre. Cada aprendiz trabaja en su propia copia de cada una, y usted ve su avance en vivo.</p>
        <div class="fm-cards">${d.talleres.map((t) => `<a class="fm-card" href="#/tallerf/${t.id}/${id}"><h3>${esc(t.titulo)}</h3>
          <small>${estTaller(t)}${t.compartida ? ' <span class="etq">de varias firmas</span>' : ''}</small>
          <div class="fm-num"><span><b>${t.empezaron}</b> de ${t.asignados} empezaron</span><span><b>${t.docs}</b> documentos</span><span>${t.clave ? '🔒 con clave' : '⚠️ sin clave'}</span></div>
          <div class="fm-num">${t.devuelta ? `<span class="etq r">${t.devuelta} devueltos</span>` : ''}${t.aprobada ? `<span class="etq v">${t.aprobada} aprobados</span>` : ''}</div></a>`).join('')}
          <button class="fm-card fm-nuevo" id="fmtnuevo">＋ Nueva práctica (empresa)</button></div></div>
      <div class="fm-sec"><h3>Aprendices de la firma (${d.aprendices.length})</h3><p>Pueden unirse solos con el código de arriba, o usted los agrega aquí. Las contraseñas no se ven: se restablecen.</p>
        <ul class="fm-lista">${d.aprendices.map((a) => `<li><span><b>${esc(a.nombre || a.username)}</b> <small style="color:var(--suave)">@${esc(a.username)}${a.ultimo ? ' · entró ' + esc(fecha(a.ultimo)) : ' · no ha entrado'}</small></span>
          <span class="fm-fila"><button class="btn gris peq" data-rest="${a.id}" data-n="${esc(a.nombre || a.username)}">Restablecer contraseña</button>
          ${d.otras.length ? `<select class="peq" data-mover="${a.id}" style="width:auto"><option value="">Pasar a otra firma…</option>${d.otras.map((o) => `<option value="${o.id}">${esc(o.nombre)}</option>`).join('')}</select>` : ''}</span></li>`).join('') || '<li>Todavía no hay aprendices.</li>'}</ul>
        <div class="fm-fila" style="margin-top:10px"><button class="btn sec" id="fmapr">＋ Agregar aprendiz</button></div></div>`);
    $('#fmren').onclick = () => { const n = prompt('Nuevo nombre de la firma:', f.nombre); if (n) intenta(async () => { await api('firmas/' + id, { method: 'PUT', body: { nombre: n } }); PAG.firma(p); }); };
    $$('[data-rest]').forEach((b) => b.onclick = () => restablecerClave('api/firmas/aprendiz/' + b.dataset.rest, b.dataset.n, () => PAG.firma(p)));
    $$('[data-mover]').forEach((s) => s.onchange = () => { if (!s.value) return; if (confirm('¿Pasar este aprendiz a la otra firma? Lo que ya hizo en esta firma se guarda.')) intenta(async () => { await api('firmas/aprendiz/' + s.dataset.mover, { method: 'PUT', body: { firma: +s.value } }); toast('Aprendiz cambiado de firma'); PAG.firma(p); }); else s.value = ''; });
    $('#fmapr').onclick = () => {
      modal(`<h3>Agregar aprendiz a ${esc(f.nombre)}</h3><label>Nombre completo</label><input id="fman"><label>Usuario (para entrar, sin espacios)</label><input id="fmau" autocapitalize="off">
        <p style="color:var(--suave);font-size:14px">El sistema le da una contraseña temporal; al entrar, el aprendiz escoge la suya.</p>
        <div class="fm-fila"><button class="btn" id="fmaok">Agregar</button><button class="btn gris" onclick="cerrarModal()">Cancelar</button></div>`);
      $('#fmaok').onclick = () => intenta(async () => {
        const r = await api(`firmas/${id}/aprendices`, { body: { nombre: $('#fman').value, username: $('#fmau').value } });
        modal(`<h3>Aprendiz agregado</h3><p>Dele estos datos. La contraseña solo se muestra esta vez.</p><p>Usuario: <b>${esc($('#fmau').value.trim().toLowerCase())}</b></p>
          <div class="cs-clave" style="font:700 1.8rem ui-monospace,monospace;letter-spacing:3px;text-align:center;background:#eef7f5;border-radius:10px;padding:12px">${esc(r.temporal)}</div>
          <button class="btn" style="margin-top:12px" onclick="cerrarModal()">Listo</button>`);
        const ob = new MutationObserver(() => { if ($('#modal').classList.contains('oculto')) { ob.disconnect(); PAG.firma(p); } });
        ob.observe($('#modal'), { attributes: true });
      });
    };
    $('#fmtnuevo').onclick = () => {
      modal(`<h3>Nueva práctica (empresa)</h3><p>Solo para los aprendices de ${esc(f.nombre)}. Después le sube los documentos y la clave, y la abre.</p>
        <label>Nombre de la empresa</label><input id="fmtt" placeholder="Papelería El Lápiz · diciembre">
        <label>Fecha de corte (hasta qué día se revisa)</label><input id="fmth" type="date" value="${new Date().toISOString().slice(0, 10)}">
        <label>Instrucciones para el aprendiz</label><textarea id="fmtd" rows="4" placeholder="Registre las compras y ventas de diciembre con los documentos adjuntos…"></textarea>
        <div class="fm-fila" style="margin-top:12px"><button class="btn" id="fmtok">Crear práctica</button><button class="btn gris" onclick="cerrarModal()">Cancelar</button></div>`);
      setTimeout(() => $('#fmtt').focus(), 50);
      $('#fmtok').onclick = () => intenta(async () => { const r = await api(`firmas/${id}/talleres`, { body: { titulo: $('#fmtt').value, hasta: $('#fmth').value, descripcion: $('#fmtd').value } }); cerrarModal(); location.hash = `#/tallerf/${r.id}/${id}`; });
    };
  };

  PAG.tallerf = async (p) => {
    await fueraDeEmpresa();
    const xid = +p[0], fid = +(p[1] || 0);
    const d = await api('firmas/taller/' + xid + (fid ? '?firma=' + fid : ''));
    const t = d.taller;
    const nAsig = d.aprendices.filter((a) => a.asignado).length;
    let claveHtml;
    if (d.clave_pendiente) claveHtml = '<div id="fmvista">Cargando vista previa…</div>';
    else if (d.clave) claveHtml = `<p>✔ ${d.clave.tipo === 'excel' ? `Clave cargada desde <b>${esc(d.clave.fuente || 'Excel')}</b>` : 'La clave es <b>su propia solución</b> en el sistema'} · ${d.clave.cuentas} cuentas. <span class="fm-priv">🔒 Solo usted y el sistema la ven</span></p>
      <div class="fm-fila"><label class="btn gris peq" style="cursor:pointer">Cambiar por otro Excel<input type="file" id="fmcx" accept=".xlsx,.xlsm" hidden></label><button class="btn gris peq" id="fmcq">Quitar la clave</button></div>`;
    else claveHtml = `<p>Todavía no tiene clave. Sin clave, el sistema no puede comparar el trabajo de los aprendices.</p>
      <div class="fm-fila"><label class="btn sec" style="cursor:pointer">Subir la clave en Excel<input type="file" id="fmcx" accept=".xlsx,.xlsm" hidden></label>
      <a class="btn gris peq" href="api/instructor/plantilla_clave.xlsx">Descargar plantilla</a><button class="btn gris peq" id="fmcm">Usar mi propia solución</button></div>`;
    marco(t.titulo, `<div class="fm-migas"><a href="#/firmas">Mis firmas</a> › <a href="#/firma/${d.firma.id}">${esc(d.firma.nombre)}</a> ›</div>
      <div class="fm-cab"><h2>${esc(t.titulo)}</h2><div class="fm-fila">${d.abierto ? '<span class="etq v">Abierta a los aprendices</span><button class="btn gris peq" id="fmcerrar">Cerrar</button>' : `<span class="etq">${d.publicado ? 'Cerrada' : 'Sin publicar'}</span><button class="btn" id="fmabrir">Abrir a los aprendices</button>`}</div></div>
      ${d.compartida ? '<div class="aviso">Esta práctica es de <b>varias firmas</b>: el nombre, los documentos, la clave y abrir o cerrar valen para todas. La asignación de aprendices es solo de esta firma.</div>' : ''}
      <div class="fm-sec"><h3><span class="fm-paso">1</span> Datos de la empresa</h3><p>Fecha de corte: <b>${esc(t.hasta)}</b></p>
        <div style="white-space:pre-wrap;background:var(--fondo);border-radius:8px;padding:10px">${esc(t.descripcion) || '<i style="color:var(--suave)">Sin instrucciones todavía.</i>'}</div>
        <div class="fm-fila" style="margin-top:8px"><button class="btn gris peq" id="fmedit">Editar nombre, fecha e instrucciones</button>
        ${d.compartida ? '' : '<button class="btn gris peq" id="fmprep">'}${d.compartida ? '' : `${d.datos_iniciales ? 'Ver o cambiar los datos iniciales' : 'Poner datos iniciales (bancos, clientes, saldos)'}</button>`}</div>
        <p style="font-size:13px;color:var(--suave);margin:6px 0 0">${d.datos_iniciales ? '✔ Tiene datos iniciales: cada aprendiz empieza con ellos (sin movimientos).' : 'Opcional: lo que usted deje de bancos, clientes, proveedores, productos y saldos iniciales es el punto de partida de cada aprendiz.'}</p></div>
      <div class="fm-sec"><h3><span class="fm-paso">2</span> Aprendices asignados (${nAsig} de ${d.aprendices.length})</h3><p>Por defecto, todos los de la firma. Quite el ✔ a quien no deba hacerla.</p>
        <ul class="fm-lista">${d.aprendices.map((a) => `<li><label style="display:flex;gap:8px;align-items:center"><input type="checkbox" data-asig="${a.id}" ${a.asignado ? 'checked' : ''} style="width:auto">${esc(a.nombre)}</label>
          <span class="fm-fila">${etq(a.estado)}${a.estado !== 'sin_empezar' ? `<a class="btn gris peq" href="#/entrega/${xid}/${a.id}">Revisar</a>` : ''}</span></li>`).join('') || '<li>La firma no tiene aprendices todavía.</li>'}</ul>
        ${d.aprendices.length ? '<button class="btn gris peq" id="fmasig" style="margin-top:8px">Guardar asignación</button>' : ''}</div>
      <div class="fm-sec"><h3><span class="fm-paso">3</span> Documentos para el aprendiz</h3><p>Facturas, extractos, enunciado en PDF… El aprendiz los ve dentro de su taller.</p>
        <ul class="fm-lista">${d.docs.map((x) => `<li><a href="api/firmas/doc/${x.id}" target="_blank" rel="noopener">📄 ${esc(x.nombre)}</a><span class="fm-fila"><small style="color:var(--suave)">${tam(x.tam)}</small><button class="btn gris peq" data-qdoc="${x.id}">Quitar</button></span></li>`).join('') || '<li style="color:var(--suave)">Sin documentos.</li>'}</ul>
        <label class="btn sec peq" style="cursor:pointer;margin-top:8px;display:inline-block">＋ Subir documento<input type="file" id="fmdoc" hidden multiple></label></div>
      <div class="fm-sec"><h3><span class="fm-paso">4</span> Clave (respuestas) <span class="fm-priv">🔒 privada</span></h3><p>La clave nunca llega al navegador del aprendiz. Si la sube en Excel, primero verá lo que el sistema entendió y la confirma.</p>${claveHtml}</div>
      <div class="fm-acciones"><a class="btn gris" href="#/firma/${d.firma.id}">← Volver a la firma</a>${d.compartida ? '' : '<button class="btn gris peq" id="fmborrar" style="margin-left:auto">Borrar esta práctica</button>'}</div>`);
    const recargar = () => PAG.tallerf(p);
    const put = (body) => intenta(async () => { await api('firmas/taller/' + xid, { method: 'PUT', body }); recargar(); });
    if ($('#fmabrir')) $('#fmabrir').onclick = () => { if (!d.clave && !confirm('Esta práctica todavía no tiene clave. ¿Abrirla de todas formas? (puede subir la clave después)')) return; put({ abierto: true }); };
    if ($('#fmcerrar')) $('#fmcerrar').onclick = () => { if (confirm('¿Cerrarla? Los aprendices dejan de verla; su trabajo se guarda.')) put({ abierto: false }); };
    $('#fmedit').onclick = () => {
      modal(`<h3>Editar práctica</h3><label>Nombre</label><input id="fmet" value="${esc(t.titulo)}"><label>Fecha de corte</label><input id="fmeh" type="date" value="${esc(t.hasta)}">
        <label>Instrucciones para el aprendiz</label><textarea id="fmed" rows="5">${esc(t.descripcion)}</textarea>
        <div class="fm-fila" style="margin-top:12px"><button class="btn" id="fmeok">Guardar</button><button class="btn gris" onclick="cerrarModal()">Cancelar</button></div>`);
      $('#fmeok').onclick = () => intenta(async () => { await api('firmas/taller/' + xid, { method: 'PUT', body: { titulo: $('#fmet').value, hasta: $('#fmeh').value, descripcion: $('#fmed').value } }); cerrarModal(); recargar(); });
    };
    if ($('#fmprep')) $('#fmprep').onclick = () => intenta(async () => { await api(`firmas/taller/${xid}/preparar`, { body: {} }); sessionStorage.setItem('fm_volver', JSON.stringify({ h: `#/tallerf/${xid}/${d.firma.id}`, t: '← Volver a la práctica' })); history.replaceState(null, '', '#/'); await iniciar(); toast('Está en SU copia de la práctica'); });
    if ($('#fmasig')) $('#fmasig').onclick = () => put({ firma: d.firma.id, asignados: $$('[data-asig]').filter((c) => c.checked).map((c) => +c.dataset.asig) });
    $$('[data-qdoc]').forEach((b) => b.onclick = () => { if (confirm('¿Quitar este documento?')) intenta(async () => { await api('firmas/doc/' + b.dataset.qdoc, { method: 'DELETE' }); recargar(); }); });
    $('#fmdoc').onchange = (ev) => intenta(async () => { for (const a of ev.target.files) await subir(`firmas/taller/${xid}/docs`, a); toast('Documento subido'); recargar(); });
    if ($('#fmcx')) $('#fmcx').onchange = (ev) => intenta(async () => { await subir(`firmas/taller/${xid}/clave/vista`, ev.target.files[0]); recargar(); });
    if ($('#fmcq')) $('#fmcq').onclick = () => { if (confirm('¿Quitar la clave? Los aprendices quedan sin revisión hasta que suba otra.')) intenta(async () => { await api(`firmas/taller/${xid}/clave`, { method: 'DELETE' }); recargar(); }); };
    if ($('#fmcm')) $('#fmcm').onclick = () => { if (confirm('La clave será lo que usted registre en SU copia de esta práctica (botón «Poner datos iniciales»). ¿Usarla como clave?')) intenta(async () => { await api(`firmas/taller/${xid}/clave/mi_solucion`, { body: {} }); toast('Clave: su propia solución'); recargar(); }); };
    if ($('#fmborrar')) $('#fmborrar').onclick = () => { if (confirm('¿Borrar esta práctica? Solo se puede si ningún aprendiz ha empezado.')) intenta(async () => { await api('firmas/taller/' + xid, { method: 'DELETE' }); location.hash = '#/firma/' + d.firma.id; }); };
    if (d.clave_pendiente) {
      const v = await api(`firmas/taller/${xid}/clave/vista`);
      $('#fmvista').innerHTML = `<div class="aviso">Revise lo que el sistema leyó del archivo <b>${esc(v.fuente)}</b>. Si está bien, confírmelo; si no, corrija el Excel y súbalo otra vez.</div>
        <div class="tabla-env" style="max-height:360px;overflow:auto"><table><tr><th>Cuenta</th><th>Nombre</th><th class="n">Débito</th><th class="n">Crédito</th></tr>
        ${v.filas.map((f) => `<tr><td>${esc(f.codigo)}</td><td>${esc(f.nombre)}</td><td class="n">${f.debito ? $m(f.debito) : ''}</td><td class="n">${f.credito ? $m(f.credito) : ''}</td></tr>`).join('')}
        <tr><th colspan="2">Sumas (${v.filas.length} cuentas)</th><th class="n">${$m(v.debitos)}</th><th class="n">${$m(v.creditos)}</th></tr></table></div>
        ${Math.abs(v.debitos - v.creditos) > 1 ? `<p class="aviso mal">Las sumas no son iguales (diferencia ${$m(v.debitos - v.creditos)}). Revise el Excel antes de confirmar.</p>` : '<p style="color:var(--verde-o)">✔ Débitos y créditos suman igual.</p>'}
        <div class="fm-fila"><button class="btn" id="fmcok">Confirmar esta clave</button><button class="btn gris" id="fmcno">Cancelar</button></div>`;
      $('#fmcok').onclick = () => intenta(async () => { await api(`firmas/taller/${xid}/clave/confirmar`, { body: {} }); toast('Clave guardada'); recargar(); });
      $('#fmcno').onclick = () => intenta(async () => { await api(`firmas/taller/${xid}/clave/vista`, { method: 'DELETE' }); recargar(); });
    }
  };

  if (RUTAS.aula) {
    const aulaAntes = RUTAS.aula;
    RUTAS.aula = function () { if (instr()) { location.replace('#/firmas'); return; } return aulaAntes.apply(this, arguments); };
  }
  /* ---- barra de arriba del Aula Contable, igual a la maqueta: pocas opciones y lo demás en «Más opciones ▾» ---- */
  const cssCab = document.createElement('style');
  cssCab.textContent = `.ac-cab{display:flex;align-items:center;gap:12px;flex-wrap:wrap;padding:4px 0 14px;margin:-4px 0 20px;border-bottom:1px solid var(--borde)}
.ac-logo{font-weight:800;font-size:19px;color:var(--verde-o);margin-right:8px;text-decoration:none}
.ac-nav{display:flex;gap:2px;flex-wrap:wrap;flex:0 1 auto}.ac-nav a{padding:8px 10px;border-radius:8px;color:var(--texto);text-decoration:none;font-weight:600;font-size:14.5px;white-space:nowrap}.ac-grupos{margin-left:auto}.ac-mas>button{white-space:nowrap}
.ac-nav a.on{background:var(--verde-c);color:var(--verde-o)}.ac-cnt{background:var(--rojo);color:#fff;border-radius:999px;font-size:12px;padding:1px 7px;margin-left:4px}
.ac-grupos{display:flex;gap:6px;flex-wrap:wrap}.ac-mas{position:relative}.ac-mas>button.on{border-color:var(--verde);color:var(--verde-o);background:var(--verde-c)}.ac-menu a.on{background:var(--verde-c);color:var(--verde-o);font-weight:600}.ac-mas>button{border:1px solid var(--borde);background:#fff;border-radius:8px;padding:8px 12px;font-weight:600;font-size:14px;cursor:pointer;color:var(--texto)}
.ac-menu{position:absolute;right:0;top:110%;background:#fff;border:1px solid var(--borde);border-radius:10px;box-shadow:0 8px 24px rgb(0 0 0/.12);min-width:250px;padding:6px;z-index:30;display:none}
.ac-menu.abierto{display:block}.ac-menu a{display:block;padding:8px 10px;border-radius:6px;font-size:14px;color:var(--texto);text-decoration:none}.ac-menu a:hover{background:var(--fondo)}
.ac-menu small{display:block;color:var(--suave);font-size:12px;padding:8px 10px 2px;text-transform:uppercase;letter-spacing:.04em}
@media(max-width:640px){.ac-nav{order:3;flex-basis:100%;overflow-x:auto;flex-wrap:nowrap}.ac-nav a{white-space:nowrap;padding:6px 8px;font-size:14px}.ac-logo{flex:1}}`;
  document.head.appendChild(cssCab);
  const RUTAS_AULA = { firmas: 'firmas', firma: 'firmas', tallerf: 'firmas', aprendices: 'aprendices', porrevisar: 'porrevisar', entrega: 'porrevisar', ejercicios: 'ejercicios' };
  const GRUPOS_AULA = [
    ['Seguir y calificar', [['#/revision', 'Revisión con la clave'], ['#/notas', 'Notas y aprobación'], ['#/conc_rev', 'Conciliaciones de aprendices'], ['#/erroresap', 'Errores de aprendices'], ['#/errores', 'Errores y documentos por aprendiz'], ['#/porcorregir', 'Devueltos a aprendices']]],
    ['Herramientas', [['#" data-calc="1', 'Calculadora'], ['#/arqueos', 'Arqueos con supervisor'], ['#/arqueo_instr', 'Arqueo sorpresa'], ['#/actas', 'Actas de arqueo y visto bueno']]],
    ['Ajustes', [['#/empresas/aprendices', 'Mis aprendices'], ['#" data-perfil="consolidado', 'Consolidado de aprendices'], ['#/empresas/configurar', 'Empresas, fichas y ajustes'], ['#" data-auvocab="1', 'Institución y palabras']]],
  ];
  const existe = (h) => { if (!h.startsWith('#/')) return true; const r = h.replace(/^#\//, '').split('/')[0]; return !!RUTAS[r] || PROPIAS.includes(r); };
  function cabeceraAula() {
    if (!instr() || S.estado.empresa) return;
    const hs = location.hash.replace(/^#\/?/, '');
    const r = hs.split('/')[0] || '';
    if (!r || hs === 'empresas') return;          // el Inicio del instructor queda como está
    const v = document.getElementById('vista'); if (!v || document.getElementById('accab')) return;
    const act = RUTAS_AULA[r];
    const n = (F.vivoLista || []).filter((x) => x.estado !== 'aprobada').length;
    const it = [['firmas', 'Mis firmas'], ['aprendices', 'Avance de cada aprendiz'], ['porrevisar', 'Por revisar'], ['ejercicios', 'Empresas de taller']].filter(([k]) => existe('#/' + k));
    const grupos = GRUPOS_AULA.map(([t, L], gi) => {
      const items = L.filter(([h]) => existe(h.split('"')[0]));
      if (!items.length) return '';
      const on = items.some(([h]) => h.startsWith('#/') && ('#/' + hs + '/').startsWith(h.split('"')[0] + '/'));
      return `<div class="ac-mas"><button type="button" class="${on ? 'on' : ''}" data-acg="${gi}">${t} ▾</button><div class="ac-menu" data-acm="${gi}">${items.map(([h, x]) => `<a href="${h}"${('#/' + hs + '/').startsWith(h.split('"')[0] + '/') && h.startsWith('#/') ? ' class="on"' : ''}>${x}</a>`).join('')}</div></div>`;
    }).join('');
    const div = document.createElement('div'); div.id = 'accab'; div.className = 'ac-cab';
    div.innerHTML = `<a class="ac-logo" href="#/firmas">Aula Contable</a><nav class="ac-nav">${it.map(([k, t]) => `<a href="#/${k}" class="${act === k ? 'on' : ''}">${t}${k === 'porrevisar' ? `<span class="ac-cnt" id="accnt" ${n ? '' : 'hidden'}>${n}</span>` : ''}</a>`).join('')}</nav>
      <div class="ac-grupos">${grupos}</div>`;
    v.prepend(div);
    div.querySelectorAll('[data-acg]').forEach((b) => b.onclick = (ev) => {
      ev.stopPropagation();
      const m = div.querySelector(`[data-acm="${b.dataset.acg}"]`); const abrir = !m.classList.contains('abierto');
      div.querySelectorAll('.ac-menu').forEach((x) => x.classList.toggle('abierto', false));
      m.classList.toggle('abierto', abrir);
    });
    div.querySelectorAll('.ac-menu a').forEach((a) => a.addEventListener('click', () => div.querySelectorAll('.ac-menu').forEach((x) => x.classList.toggle('abierto', false))));
    if (!F.vivoLista) api('firmas/en_vivo').then((d) => { F.vivoLista = d.lista; const c = document.getElementById('accnt'); const k = d.lista.filter((x) => x.estado !== 'aprobada').length; if (c) { c.textContent = k; c.hidden = !k; } }).catch(() => {});
  }
  document.addEventListener('click', (ev) => { if (!ev.target.closest('.ac-mas')) document.querySelectorAll('.ac-menu').forEach((x) => x.classList.toggle('abierto', false)); });

  /* ---- cuadro: cada aprendiz × cada empresa, con un clic entra a ver su trabajo ---- */
  const cssAv = document.createElement('style');
  cssAv.textContent = `.fm-av td,.fm-av th{text-align:center;vertical-align:middle}.fm-av td:first-child,.fm-av th:first-child{text-align:left;position:sticky;left:0;background:#fff;z-index:1}
.fm-av .fm-cel{display:inline-flex;flex-direction:column;align-items:center;gap:2px;min-width:92px;padding:6px 8px;border:1px solid var(--borde);border-radius:10px;background:#fff;cursor:pointer;font:inherit;color:inherit}
.fm-av .fm-cel:hover{border-color:var(--verde);background:var(--verde-c)}.fm-av .fm-cel b{font-size:14px}.fm-av .fm-cel small{color:var(--suave);font-size:11.5px}
.fm-av .fm-cel.ok{border-color:var(--verde);background:var(--verde-c)}.fm-av .fm-cel.dev{border-color:var(--rojo)}.fm-av .fm-nada{color:var(--suave);font-size:12px}
.fm-av th small{display:block;font-weight:400;color:var(--suave)}`;
  document.head.appendChild(cssAv);
  PAG.aprendices = async () => {
    await fueraDeEmpresa();
    const filtro = sessionStorage.getItem('fm_ffirma') || '';
    const d = await api('firmas/avance' + (filtro ? '?firma=' + filtro : ''));
    const celda = (f, c, uid) => {
      if (c.no_asignada) return '<span class="fm-nada">no asignada</span>';
      const vol = 'data-fmvol="#/aprendices"';
      if (!c.xid) return `<button class="fm-cel" data-fment="${f.id},0,${uid}" ${vol} title="Entrar a ver su empresa principal"><b>${c.documentos}</b><small>documentos</small><small>Entrar ›</small></button>`;
      if (!c.libro) return '<span class="fm-nada">sin empezar</span>';
      const cls = c.estado === 'aprobada' || c.cuadro ? 'ok' : c.estado === 'devuelta' ? 'dev' : '';
      const nota = c.sin_clave ? `${c.documentos} doc.` : `${c.correctas} de ${c.total}`;
      return `<button class="fm-cel ${cls}" data-fment="${f.id},${c.xid},${uid}" ${vol} title="Entrar a ver lo que lleva en ${esc(c.nombre || '')}"><b>${nota}</b><small>${c.sin_clave ? 'sin clave' : c.documentos + ' doc.'}${c.estado === 'aprobada' ? ' · ✔ aprobado' : c.estado === 'devuelta' ? ' · ↩ corregir' : ''}</small><small>Entrar ›</small></button>
        <div><a href="#/entrega/${c.xid}/${uid}" style="font-size:11.5px">Revisar</a></div>`;
    };
    const bloques = d.firmas.map((f) => `<div class="fm-sec"><h3>${esc(f.nombre)} <small style="font-weight:400;color:var(--suave)">· ${f.aprendices.length} aprendices</small></h3>
      ${f.aprendices.length ? `<div class="tabla-env"><table class="fm-av"><tr><th>Aprendiz</th>${f.empresas.map((e) => `<th>${esc(e.titulo)}${e.xid ? `<small>${e.abierta ? 'abierta' : 'cerrada'}</small>` : '<small>del Grupo Colaborativo</small>'}</th>`).join('')}</tr>
      ${f.aprendices.map((a) => `<tr><td><b>${esc(a.aprendiz)}</b></td>${a.celdas.map((c) => `<td>${celda(f, c, a.uid)}</td>`).join('')}</tr>`).join('')}</table></div>` : '<p class="ayuda">Esta firma no tiene aprendices.</p>'}</div>`).join('');
    marco('Avance de cada aprendiz', `<div class="fm-cab"><div><h2>Avance de cada aprendiz</h2><div class="fm-migas">Toque una casilla para entrar a ver el trabajo de ese aprendiz en esa empresa. Arriba a la izquierda tendrá «← Volver» para regresar aquí.</div></div>
      <select id="fmff" style="width:auto"><option value="">Todas las firmas</option>${d.todas.map((f) => `<option value="${f.id}" ${String(f.id) === filtro ? 'selected' : ''}>${esc(f.nombre)}</option>`).join('')}</select></div>
      ${bloques || '<div class="fm-sec">No hay firmas en esta ficha.</div>'}`);
    $('#fmff').onchange = (ev) => { sessionStorage.setItem('fm_ffirma', ev.target.value); PAG.aprendices(); };
  };
  document.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-fment]');
    if (!b) return;
    ev.preventDefault(); ev.stopPropagation();
    const [fid, xid, uid] = b.dataset.fment.split(',').map(Number);
    intenta(async () => {
      if (xid) await api(`firmas/entrega/${xid}/${uid}/abrir`, { body: {} });
      else { await api('instructor/entrar/' + fid, { body: {} }); await api('instructor/libro', { body: { libro: String(uid) } }); }
      const vol = b.dataset.fmvol || '#/aprendices';
      sessionStorage.setItem('fm_volver', JSON.stringify({ h: vol, t: vol === '#/porrevisar' ? '← Volver a Revisar en vivo' : '← Volver al avance de aprendices' }));
      history.replaceState(null, '', '#/'); await iniciar();
    });
  }, true);

  PAG.porrevisar = async () => {
    await fueraDeEmpresa();
    const filtro = sessionStorage.getItem('fm_ffirma') || '';
    const pintar = async () => {
      const d = await api('firmas/en_vivo' + (filtro ? '?firma=' + filtro : ''));
      F.vivoLista = d.lista;
      if (!location.hash.startsWith('#/porrevisar')) return;
      const filas = d.lista.map((x) => `<tr class="clic${x.estado === 'aprobada' ? ' fm-apr' : ''}" onclick="location.hash='#/entrega/${x.xid}/${x.uid}'"><td><b>${esc(x.aprendiz)}</b></td><td>${esc(x.firma)}</td><td>${esc(x.taller)}</td>
        <td class="n">${x.sin_clave ? '<small>sin clave</small>' : `<b style="color:${x.cuadro ? 'var(--verde-o)' : 'inherit'}">${x.correctas} de ${x.total}</b>`}</td><td class="n">${x.documentos}</td><td>${esc(fecha(x.ultimo)) || '—'}</td>
        <td>${x.estado === 'en_curso' ? '<span class="etq a fm-etq">Trabajando</span>' : etq(x.estado)}</td><td style="white-space:nowrap"><button class="btn peq" data-fment="${x.firma_id},${x.xid},${x.uid}" data-fmvol="#/porrevisar">Entrar</button> <a class="btn gris peq" href="#/entrega/${x.xid}/${x.uid}">Revisar</a></td></tr>`).join('');
      const t = $('#fmvivo');
      const html = d.lista.length ? `<div class="tabla-env"><table><tr><th>Aprendiz</th><th>Firma</th><th>Práctica (empresa)</th><th class="n">Coinciden con la clave</th><th class="n">Documentos</th><th>Último movimiento</th><th>Estado</th><th></th></tr>${filas}</table></div>`
        : '<div class="fm-sec"><h3>Todavía nadie ha empezado</h3><p>Cuando un aprendiz registre algo en una práctica abierta, aparece aquí al momento.</p></div>';
      const sin = d.sin_empezar.length ? `<details class="fm-sec"><summary><b>${d.sin_empezar.length} todavía no han empezado</b></summary><ul class="fm-lista">${d.sin_empezar.map((x) => `<li><span>${esc(x.aprendiz)}</span><small style="color:var(--suave)">${esc(x.firma)} · ${esc(x.taller)}</small></li>`).join('')}</ul></details>` : '';
      if (t) { t.innerHTML = html + sin; $('#fmhora').textContent = new Date().toLocaleTimeString('es-CO', { hour: 'numeric', minute: '2-digit', second: '2-digit' }); return d; }
      marco('Revisar en vivo', `<div class="fm-cab"><div><h2>Revisar en vivo</h2><div class="fm-migas">Lo que cada aprendiz va haciendo en las prácticas abiertas. Se actualiza solo cada 30 segundos · <span id="fmhora"></span></div></div>
        <select id="fmff" style="width:auto"><option value="">Todas las firmas</option>${d.firmas.map((f) => `<option value="${f.id}" ${String(f.id) === filtro ? 'selected' : ''}>${esc(f.nombre)}</option>`).join('')}</select></div>
        <div id="fmvivo">${html + sin}</div>`);
      $('#fmhora').textContent = new Date().toLocaleTimeString('es-CO', { hour: 'numeric', minute: '2-digit', second: '2-digit' });
      $('#fmff').onchange = (ev) => { sessionStorage.setItem('fm_ffirma', ev.target.value); PAG.porrevisar(); };
      return d;
    };
    await pintar();
    clearInterval(F.vivo);
    F.vivo = setInterval(() => { if (!document.hidden && location.hash.startsWith('#/porrevisar')) pintar().catch(() => {}); }, 30000);
  };

  /* Revisar a un aprendiz: igual a la maqueta (pestañas Resumen / Frente a la clave / Documentos / Historial; Aprobar · Devolver · Siguiente; lo demás en «Más ▾») */
  const cssRv = document.createElement('style');
  cssRv.textContent = `.rv-migas{color:var(--suave);margin:0 0 14px}.rv-migas a{color:var(--verde-o);text-decoration:none}
.rv-top{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap}.rv-quien{display:flex;gap:14px;align-items:center}
.rv-av{width:52px;height:52px;border-radius:50%;background:var(--verde-c);color:var(--verde-o);display:grid;place-items:center;font-weight:700;font-size:17px;flex:none}
.rv-quien h2{margin:0;font-size:30px;line-height:1.1}.rv-quien p{margin:2px 0 0;color:var(--suave)}
.rv-mas{position:relative}.rv-menu{position:absolute;right:0;top:calc(100% + 6px);background:#fff;border:1px solid var(--borde);border-radius:10px;box-shadow:0 8px 24px rgba(0,0,0,.12);min-width:250px;z-index:20;padding:6px;display:none}
.rv-menu.abierto{display:block}.rv-menu button{display:block;width:100%;text-align:left;border:0;background:none;padding:9px 12px;border-radius:7px;font:inherit;cursor:pointer;color:inherit}.rv-menu button:hover{background:var(--fondo)}
.rv-tabs{display:flex;gap:4px;border-bottom:1px solid var(--borde);margin:20px 0 18px;flex-wrap:wrap}.rv-tabs a{padding:10px 14px;cursor:pointer;font-weight:600;color:var(--suave);border-bottom:3px solid transparent;margin-bottom:-1px;text-decoration:none}
.rv-tabs a.on{color:var(--texto);border-color:var(--verde)}
.rv-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:14px}.rv-box{border:1px solid var(--borde);border-radius:14px;padding:20px;background:#fff}
.rv-box .k{color:var(--suave)}.rv-box .v{font-size:34px;font-weight:800;line-height:1.2;margin-top:6px}
.rv-acc{display:flex;gap:10px;align-items:center;flex-wrap:wrap;border-top:1px solid var(--borde);padding:14px 0;margin-top:18px;position:sticky;bottom:0;background:var(--fondo)}
.rv-ok{background:#2e7d4f!important;border-color:#2e7d4f!important;color:#fff!important}.rv-dev{background:#fff!important;color:var(--rojo)!important;border:1px solid var(--rojo)!important}
.rv-doc{display:flex;gap:12px;align-items:center;padding:10px 0;border-bottom:1px solid var(--borde)}.rv-doc .ico{background:var(--verde-c);color:var(--verde-o);font-weight:700;font-size:12px;border-radius:8px;padding:8px 6px;min-width:44px;text-align:center}
.bien{color:var(--verde-o);font-weight:600}.mal{color:var(--rojo);font-weight:600}`;
  document.head.appendChild(cssRv);
  const iniciales = (n) => String(n || '?').trim().split(/\s+/).slice(0, 2).map((x) => x[0]).join('').toUpperCase();
  PAG.entrega = async (p) => {
    await fueraDeEmpresa();
    const [xid, uid] = [+p[0], +p[1]];
    const tab = p[2] || 'res';
    const [d, viv] = await Promise.all([api(`firmas/entrega/${xid}/${uid}`), F.vivoLista ? Promise.resolve({ lista: F.vivoLista }) : api('firmas/en_vivo')]);
    F.vivoLista = viv.lista;
    const lista = viv.lista;
    const k = lista.findIndex((x) => x.xid === xid && x.uid === uid);
    const pend = lista.filter((x) => x.estado !== 'aprobada' && !(x.xid === xid && x.uid === uid));
    const sig = pend.find((x) => lista.indexOf(x) > k) || pend[0];
    const r = d.resultado;
    const malos = (r.items || []).filter((i) => !i.ok);
    const hist = (d.entrega && d.entrega.historial) || [];
    const base = `#/entrega/${xid}/${uid}`;
    const tabs = [['res', 'Resumen'], ['cla', 'Frente a la clave'], ['doc', 'Documentos'], ['his', 'Historial']];
    let c = '';
    if (tab === 'res') c = `<div class="rv-grid"><div class="rv-box"><div class="k">Frente a la clave</div><div class="v">${r.sin_clave ? '—' : `${r.correctas} de ${r.total}`}</div></div>
        <div class="rv-box"><div class="k">Documentos hechos</div><div class="v">${d.documentos}</div></div>
        <div class="rv-box"><div class="k">Estado</div><div class="v" style="font-size:26px">${d.estado === 'aprobada' ? '✔ Aprobado' : d.estado === 'devuelta' ? '↩ Corrigiendo' : 'Trabajando'}</div></div></div>
      <p style="color:var(--suave);margin-top:16px">${r.sin_clave ? 'Esta empresa no tiene clave: revise su trabajo con «Más ▾ › Entrar a ver su trabajo».' : r.cuadro || !malos.length ? 'Todo coincide con la clave.' : 'Lo que el sistema encontró: ' + malos.slice(0, 3).map((i) => esc(i.etiqueta)).join(', ') + (malos.length > 3 ? ` y ${malos.length - 3} más` : '') + ' no coinciden con la clave.'}</p>`;
    if (tab === 'cla') c = r.sin_clave ? '<p style="color:var(--suave)">Esta empresa no tiene clave para comparar.</p>'
      : `<div class="tabla-env"><table><tr><th>Dato</th><th class="n">Aprendiz</th><th class="n">Clave</th><th></th></tr>${(r.items || []).map((i) => `<tr><td>${esc(i.etiqueta)}</td><td class="n">${$m(i.mio)}</td><td class="n">${$m(i.correcto)}</td><td>${i.ok ? '<span class="bien">Bien</span>' : '<span class="mal">Revisar</span>'}</td></tr>`).join('')}</table></div>`;
    if (tab === 'doc') c = (d.lista_docs || []).length ? d.lista_docs.map((x) => `<div class="rv-doc"><span class="ico">${esc(x.tipo)}</span><div style="flex:1"><b>${esc(x.numero)}</b><div style="color:var(--suave);font-size:13px">${esc(x.fecha || '')}</div></div><b>${$m(x.total || 0)}</b></div>`).join('')
      : '<p style="color:var(--suave)">Todavía no ha registrado documentos en esta empresa.</p>';
    if (tab === 'his') c = hist.length ? hist.slice().reverse().map((h) => `<p>${esc(fecha(h.fecha))} · ${h.que === 'aprobada' ? 'usted aprobó' : h.que === 'devuelta' ? 'usted le pidió corregir' : h.que === 'enviada' ? 'envió al instructor' : esc(h.que)}${h.obs ? ': ' + esc(h.obs) : ''}</p>`).join('')
      : `<p style="color:var(--suave)">Sin decisiones todavía.${(d.lista_docs || [])[0] ? ' Último documento: ' + esc(fecha(d.lista_docs[0].creado || d.lista_docs[0].fecha)) : ''}</p>`;
    marco('Revisar', `<p class="rv-migas"><a href="#/porrevisar">‹ Volver a Revisar en vivo</a>${k >= 0 ? ` · ${k + 1} de ${lista.length}` : ''}</p>
      <div class="rv-top"><div class="rv-quien"><span class="rv-av">${esc(iniciales(d.aprendiz.nombre))}</span><div><h2>${esc(d.aprendiz.nombre)}</h2><p>${esc(d.empresa || d.taller.titulo)} · ${esc(S.estado.nombre_taller || '')} · ${esc(d.firma)}</p></div></div>
        <div class="rv-mas"><button class="btn gris" id="rvmas">Más ▾</button><div class="rv-menu" id="rvmenu">
          ${d.libro ? '<button data-rv="ver">Entrar a ver su trabajo</button>' : ''}<button data-rv="como">Entrar como el aprendiz para corregir</button><button data-rv="imp">Imprimir esta revisión</button></div></div></div>
      <div class="rv-tabs">${tabs.map(([t, x]) => `<a class="${t === tab ? 'on' : ''}" href="${base}/${t}">${x}</a>`).join('')}</div>${c}
      <div class="rv-box" id="rvdevbox" style="display:none;margin-top:16px"><label for="fmobs">Explicación para ${esc(d.aprendiz.nombre)}</label><textarea id="fmobs" rows="3" placeholder="Ej.: revise el IVA de la compra 3: es el 19 % de 200.000. Luego corrija el asiento."></textarea>
        <div style="display:flex;gap:8px;margin-top:10px"><button class="btn rv-dev" id="fmdev2">Devolver al aprendiz</button><button class="btn gris" id="rvcanc">Cancelar</button></div></div>
      <div class="rv-acc">${d.libro ? '<button class="btn rv-ok" id="fmapro">✓ Aprobar</button><button class="btn rv-dev" id="fmdev">↩ Devolver con explicación</button>' : '<span style="color:var(--suave)">Todavía no ha empezado esta empresa.</span>'}<span style="flex:1"></span>${sig ? `<a class="btn gris" href="#/entrega/${sig.xid}/${sig.uid}">Siguiente ›</a>` : ''}</div>`);
    $('#rvmas').onclick = (ev) => { ev.stopPropagation(); $('#rvmenu').classList.toggle('abierto'); };
    document.addEventListener('click', () => { const m = $('#rvmenu'); if (m) m.classList.remove('abierto'); }, { once: true });
    $$('#rvmenu [data-rv]').forEach((b) => b.onclick = () => {
      const q = b.dataset.rv;
      if (q === 'imp') { window.print(); return; }
      if (q === 'como') { intenta(async () => { await api('instructor/entrar_como/' + uid, { body: {} }); history.replaceState(null, '', '#/'); location.reload(); }); return; }
      intenta(async () => { await api(`firmas/entrega/${xid}/${uid}/abrir`, { body: {} }); sessionStorage.setItem('fm_volver', JSON.stringify({ h: base, t: '← Volver a la revisión' })); history.replaceState(null, '', '#/'); await iniciar(); });
    });
    const decidir = (que) => intenta(async () => {
      await api(`firmas/entrega/${xid}/${uid}/${que}`, { body: { observacion: $('#fmobs').value } });
      toast(que === 'aprobar' ? 'Aprobado' : 'Devuelto al aprendiz con su explicación');
      F.vivoLista = null;
      location.hash = sig ? `#/entrega/${sig.xid}/${sig.uid}` : '#/porrevisar';
    });
    if ($('#fmapro')) $('#fmapro').onclick = () => decidir('aprobar');
    if ($('#fmdev')) $('#fmdev').onclick = () => { $('#rvdevbox').style.display = ''; $('#fmobs').focus(); };
    if ($('#rvcanc')) $('#rvcanc').onclick = () => { $('#rvdevbox').style.display = 'none'; };
    if ($('#fmdev2')) $('#fmdev2').onclick = () => decidir('devolver');
  };

  /* ================================================================== APRENDIZ (se agrega; lo de siempre sigue igual) */
  PAG.mistalleres = async () => {
    if (instr()) { location.replace('#/firmas'); return; }
    if (S.estado.practica) { await api('practica/salir', { body: {} }); S.estado = await (await fetch('api/estado')).json(); }
    const d = await api('firmas/mis_talleres');
    marco('Mis empresas de práctica', `<div class="fm-cab"><div><h2>Mis empresas de práctica</h2><div class="fm-migas">${d.firma ? 'Firma: <b>' + esc(d.firma.nombre) + '</b> · cada práctica es una empresa; usted trabaja en su propia copia' : ''}</div></div></div>
      <div class="fm-cards">${d.talleres.map((t) => `<a class="fm-card" href="#/mitaller/${t.id}"><h3>${esc(t.titulo)}</h3>${t.estado === 'en_curso' ? '<span class="etq a fm-etq">Trabajando</span>' : etq(t.estado)}
        <small>${t.docs.length} documento(s)</small>${t.estado === 'devuelta' ? `<div class="fm-obs">${esc(t.observacion)}</div>` : ''}</a>`).join('')}</div>
      ${d.firma && !d.talleres.length ? '<div class="fm-sec"><h3>No tiene prácticas abiertas</h3><p>Cuando el instructor abra una práctica, aparece aquí.</p></div>' : ''}`);
  };

  PAG.mitaller = async (p) => {
    const xid = +p[0];
    const d = await api('firmas/mis_talleres');
    const t = d.talleres.find((x) => x.id === xid);
    if (!t) { location.replace('#/mistalleres'); return; }
    marco(t.titulo, `<div class="fm-migas"><a href="#/mistalleres">Mis empresas de práctica</a> ›</div>
      <div class="fm-cab"><h2>${esc(t.titulo)}</h2>${t.estado === 'en_curso' ? '<span class="etq a fm-etq">Trabajando</span>' : etq(t.estado)}</div>
      ${t.estado === 'devuelta' ? `<div class="fm-obs"><b>El instructor le pide corregir:</b>\n${esc(t.observacion)}</div>` : ''}
      ${t.estado === 'aprobada' ? `<div class="fm-obs ok"><b>✔ Aprobado.</b>${t.observacion ? '\n' + esc(t.observacion) : ''}</div>` : ''}
      <div class="fm-sec"><h3><span class="fm-paso">1</span> Lea las instrucciones y los documentos</h3>
        <div style="white-space:pre-wrap">${esc(t.descripcion) || '<i style="color:var(--suave)">El instructor no dejó instrucciones escritas aquí.</i>'}</div>
        <ul class="fm-lista" style="margin-top:8px">${t.docs.map((x) => `<li><a href="api/firmas/doc/${x.id}" target="_blank" rel="noopener">📄 ${esc(x.nombre)}</a><a class="btn gris peq" href="api/firmas/doc/${x.id}?bajar=1">Descargar</a></li>`).join('')}</ul></div>
      <div class="fm-sec"><h3><span class="fm-paso">2</span> Haga el trabajo en la empresa</h3><p>Se abre el sistema contable con SU copia de la empresa. El instructor ve su avance mientras usted trabaja; aquí verá si le aprueba o le pide corregir algo.</p>
        <button class="btn sec" id="fmentrar">${t.estado === 'sin_empezar' ? 'Empezar' : 'Abrir la empresa'}</button></div>
      ${t.historial.filter((h) => h.que !== 'enviada').length ? `<div class="fm-sec"><h3>Correcciones del instructor</h3><ul class="fm-lista">${t.historial.filter((h) => h.que !== 'enviada').reverse().map((h) => `<li><span>${etq(h.que)} ${esc(h.obs || '')}</span><small style="color:var(--suave)">${esc(fecha(h.fecha))}</small></li>`).join('')}</ul></div>` : ''}`);
    $('#fmentrar').onclick = () => intenta(async () => { await api(`firmas/taller/${xid}/abrir`, { body: { ejercicio_id: xid } }); F.mia = null; history.replaceState(null, '', '#/'); await iniciar(); });
  };

  /* ---- aprendiz: está en una EMPRESA (no en una «práctica»); cambia de empresa desde arriba, como en Alegra ---- */
  const esAprendiz = () => yo() && S.estado.usuario.role !== 'instructor' && !S.estado.corrige;
  const PAL = /(^|[^A-Za-zÁÉÍÓÚáéíóúñÑ])([Pp])r[aá]ctica(s?)(?![A-Za-zÁÉÍÓÚáéíóúñÑ])/g;
  const cambiaPal = (t) => t.replace(PAL, (m, a, p, s) => a + (p === 'P' ? 'E' : 'e') + 'mpresa' + s);
  function sinPractica(raiz) {
    if (!raiz || !esAprendiz()) return;
    const w = document.createTreeWalker(raiz, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (/r[aá]ctica/i.test(n.nodeValue) && !n.parentElement.closest('textarea,script,style,[contenteditable],.marca')) ? 1 : 3 });
    const L = []; let n; while ((n = w.nextNode())) L.push(n);
    L.forEach((x) => { const t = cambiaPal(x.nodeValue); if (t !== x.nodeValue) x.nodeValue = t; });
    raiz.querySelectorAll && raiz.querySelectorAll('[title],[placeholder]').forEach((el) => {
      ['title', 'placeholder'].forEach((k) => { const v = el.getAttribute(k); if (v && /r[aá]ctica/i.test(v)) el.setAttribute(k, cambiaPal(v)); });
    });
  }
  let obsPal = null, tPal = 0;
  function vigilarPalabras() {
    if (obsPal) return;
    const app = document.getElementById('app'); if (!app) return;
    obsPal = new MutationObserver(() => { clearTimeout(tPal); tPal = setTimeout(() => sinPractica(app), 60); });
    obsPal.observe(app, { childList: true, subtree: true });
  }
  async function listaEmpresas() {
    if (F.emp && Date.now() - F.emp.t < 20000) return F.emp;
    const d = await api('firmas/mis_talleres');
    F.emp = { t: Date.now(), firma: d.firma, lista: (d.talleres || []).filter((x) => x.abierta || (S.estado.practica && x.id === S.estado.practica.id)) };
    return F.emp;
  }
  function selectorEmpresa() {
    const barra = document.querySelector('.barra'); if (!barra) return;
    const tit = barra.querySelector('.titulo');
    // quita los letreros de empresa / «Práctica …» / «Mis libros»; deja el selector de otros libros si existe
    [...barra.children].forEach((c) => { if (c.matches('span.chip') && !c.closest('.perfil')) c.remove(); });
    const sl = barra.querySelector('#sellibro'); if (sl) sl.querySelectorAll('option').forEach((o) => { o.textContent = o.textContent.replace(/^🧪\s*/, ''); });
    const box = document.createElement('label'); box.id = 'fmemp'; box.className = 'fm-emp';
    const nomAct = S.estado.empresa ? S.estado.empresa.nombre : '';
    box.innerHTML = `<span>🏢</span><select title="Cambiar de empresa"><option>${esc(nomAct)}</option></select>`;
    if (tit) tit.after(box); else barra.prepend(box);
    const sel = box.querySelector('select');
    listaEmpresas().then((d) => {
      if (!d.firma) return;
      const act = S.estado.practica ? S.estado.practica.id : 0;
      const ops = [{ v: 0, n: d.firma.nombre }].concat(d.lista.map((x) => ({ v: x.id, n: x.empresa || x.titulo })));
      sel.innerHTML = ops.map((o) => `<option value="${o.v}" ${o.v === act ? 'selected' : ''}>${esc(o.n)}</option>`).join('');
      sel.onchange = () => intenta(async () => {
        const v = +sel.value;
        if (v) await api(`firmas/taller/${v}/abrir`, { body: { ejercicio_id: v } });
        else await api('practica/salir', { body: {} });
        F.mia = null; F.emp = null;
        history.replaceState(null, '', '#/'); await iniciar();
      });
    }).catch(() => {});
  }
  const cssEmp = document.createElement('style');
  cssEmp.textContent = `.fm-emp{display:inline-flex;align-items:center;gap:6px;background:var(--verde-c,#e6f4ee);border:1px solid var(--borde);border-radius:999px;padding:2px 4px 2px 10px;margin-left:6px}
.fm-emp select{border:0;background:transparent;font-weight:600;color:var(--verde,#1f7a5a);max-width:280px;padding:4px 6px;cursor:pointer;width:auto}`;
  document.head.appendChild(cssEmp);

  /* aviso arriba, dentro de la empresa, SOLO si el instructor le pidió corregir o ya la aprobó */
  const marcoAntes = marco;
  marco = function () {
    const r = marcoAntes.apply(this, arguments);
    try { cabeceraAula(); } catch (e) { console.error('aula contable cabecera', e); }
    try {
      if (esAprendiz()) {
        const av = document.getElementById('bpsal'); if (av) { const a = av.closest('.aviso'); if (a) a.remove(); }
        selectorEmpresa();
        vigilarPalabras(); sinPractica(document.getElementById('app'));
      }
    } catch (e) { console.error('aula contable empresa', e); }
    try {
      if (yo() && !instr() && S.estado.practica && !S.estado.corrige) {
        const pintar = (m) => {
          if (!['devuelta', 'aprobada'].includes(m.estado)) return;
          const v = $('#vista'); if (!v || $('#fmbanda')) return;
          const div = document.createElement('div'); div.id = 'fmbanda'; div.className = 'fm-banda';
          div.innerHTML = `<span>${etq(m.estado)} ${m.estado === 'devuelta' ? 'El instructor le pide corregir: ' + esc(m.observacion) : 'El instructor aprobó su trabajo en esta empresa.' + (m.observacion ? ' ' + esc(m.observacion) : '')}</span>`;
          v.prepend(div);
        };
        if (F.mia && F.mia.xid === S.estado.practica.id && Date.now() - F.mia.t < 15000) pintar(F.mia);
        else api('firmas/mi_entrega').then((m) => { if (m.xid) { F.mia = { ...m, t: Date.now() }; pintar(m); } }).catch(() => {});
      }
    } catch (e) { console.error('aula contable aviso', e); }
    return r;
  };
}());

/* Aula Contable más sencilla, estilo Alegra (2026-12-06). Activos I y II.
   Se carga DE ÚLTIMO (lo pone sencillo.py después de firmas.js). No cambia nada de la contabilidad:
   1) Menú: grupo «Herramientas» (con «Taller de esta empresa» de primero, calculadora, caja, arqueos y actas).
   2) Instructor dentro de una empresa: «Empresa ▾» arriba para pasar a la empresa principal del Grupo Colaborativo
      o a cualquiera de sus empresas de taller sin volver al Inicio. Al lado sigue el selector del aprendiz.
   3) «Pasos de su empresa» queda plegado en una sola línea (se abre con un clic).
   4) Página #/taller: el enunciado (PDF) y los archivos del taller de la empresa donde está.
   5) Ya no hay límite de correcciones: se esconden las casillas para fijarlo. */
'use strict';
(function () {
  if (typeof menu !== 'function' || typeof marco !== 'function' || typeof RUTAS !== 'object') return;
  const instr = () => !!(S.estado && S.estado.usuario && S.estado.usuario.role === 'instructor');
  const chev = '<svg class="chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 9l6 6 6-6"/></svg>';
  const icono = (k) => (typeof ic === 'function' && typeof ICON === 'object' && ICON[k] ? ic(k) : '');
  if (typeof ICON === 'object' && !ICON.herram) ICON.herram = '<path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.4-.6-.6-2.4z"/>';
  const SC = (window.SENCILLO = window.SENCILLO || {});

  /* ------------------------------------------------------------ 1) menú: grupo «Herramientas» */
  const MOVER = ['[data-calc]', 'a[data-h="pos/cajon"]', 'a[data-h="arqueo"]', 'a[data-h="arqueos"]', 'a[data-h="actas"]', 'a[data-h="arqueo_instr"]'];
  SC.extrasMenu = SC.extrasMenu || [];   // otras partes (Bandeja de entrada) agregan aquí
  const menuAntes = menu;
  menu = function () {
    const h = menuAntes.apply(this, arguments);
    try {
      if (!S.estado || !S.estado.usuario || !S.estado.empresa) return h;
      const tpl = document.createElement('template');
      tpl.innerHTML = h;
      const R = tpl.content;
      const items = ['<a href="#/taller" data-h="taller" class="nsub-a"><span class="nt">Taller de esta empresa</span></a>'];
      const ya = new Set();
      MOVER.forEach((sel) => R.querySelectorAll(sel).forEach((a) => {
        const k = a.getAttribute('data-h') || 'calc';
        a.remove();
        if (ya.has(k)) return;
        ya.add(k);
        a.querySelectorAll('svg').forEach((s) => s.remove());
        a.className = 'nsub-a';
        items.push(a.outerHTML);
      }));
      R.querySelectorAll('.nherr').forEach((x) => x.remove());
      // títulos que quedaron sin nada debajo en el Aula Contable («Caja», «Herramientas»)
      R.querySelectorAll('.au-lbl').forEach((l) => { const n = l.nextElementSibling; if (!n || n.classList.contains('au-lbl')) l.remove(); });
      const grupo = document.createElement('div');
      grupo.className = 'ngrp';
      grupo.dataset.g = 'herramientas';
      grupo.innerHTML = `<button type="button" class="ncab">${icono('herram')}<span class="nt">Herramientas</span>${chev}</button><div class="nsub">${items.join('')}</div>`;
      const cfg = R.querySelector('.ngrp[data-g="config"]');
      if (cfg) cfg.before(grupo); else R.appendChild(grupo);
      SC.extrasMenu.forEach((f) => { try { f(R); } catch (e) { console.error('sencillo extra menu', e); } });
      const d = document.createElement('div');
      d.appendChild(R);
      return d.innerHTML;
    } catch (e) { console.error('sencillo menu', e); return h; }
  };

  /* ------------------------------------------------------------ 2) instructor: «Empresa ▾» arriba */
  let AV = null;   // caché del avance del Grupo Colaborativo
  async function avance(gid) {
    if (AV && AV.gid === gid && Date.now() - AV.t < 30000) return AV.d;
    const d = await api('firmas/avance?firma=' + gid);
    const f = (d.firmas || []).find((x) => x.id === gid) || (d.firmas || [])[0];
    AV = { gid, t: Date.now(), d: f };
    return f;
  }
  function uidActual() {
    const L = S.estado.libro;
    if (!L || !L.libros) return 0;
    const x = L.libros.find((o) => o.id && o.id === L.actual);
    return x && /^\d+$/.test(String(x.clave)) ? +x.clave : 0;
  }
  async function cambiarEmpresa(gid, xid, sel) {
    const f = await avance(gid);
    const col = (f.empresas || []).findIndex((e) => (e.xid || 0) === xid);
    let uid = uidActual();
    if (xid) {
      const tiene = (u) => { const a = (f.aprendices || []).find((y) => y.uid === u); const c = a && a.celdas[col]; return c && c.libro && !c.no_asignada; };
      if (!uid || !tiene(uid)) { const a = (f.aprendices || []).find((y) => tiene(y.uid)); uid = a ? a.uid : 0; }
      if (!uid) { toast('Ningún aprendiz ha empezado esa empresa todavía.', true); if (sel) sel.value = String(S.estado.practica ? S.estado.practica.id : 0); return; }
      await api(`firmas/entrega/${xid}/${uid}/abrir`, { body: {} });
    } else {
      if (S.estado.practica) { try { await api('practica/salir', { body: {} }); } catch (e) { /* sigue */ } }
      await api('instructor/entrar/' + gid, { body: {} });
      if (uid) { try { await api('instructor/libro', { body: { libro: String(uid) } }); } catch (e) { /* ese aprendiz no tiene libro aquí */ } }
    }
    AV = null;
    history.replaceState(null, '', '#/');
    await iniciar();
  }
  function barraInstructor() {
    if (!instr() || !S.estado.empresa || !S.estado.libro) return;
    const barra = document.querySelector('.barra');
    if (!barra || barra.querySelector('#scemp')) return;
    const gid = S.estado.libro.grupo_id || S.estado.empresa.grupo_id || S.estado.empresa.id;
    if (!gid) return;
    // el letrero con el nombre de la empresa y el aviso amarillo de práctica quedan dentro del desplegable
    [...barra.children].forEach((c) => { if (c.matches('span.chip') && !c.closest('.perfil')) c.remove(); });
    const bp = document.getElementById('bpsal');
    if (bp) { const a = bp.closest('.aviso'); if (a) a.remove(); }
    const act = S.estado.practica ? S.estado.practica.id : 0;
    const box = document.createElement('label');
    box.id = 'scemp';
    box.className = 'sc-emp';
    box.title = 'Cambiar de empresa sin volver al Inicio';
    box.innerHTML = `<span>Empresa</span><select><option value="${act}">${esc(S.estado.practica ? S.estado.practica.titulo : S.estado.empresa.nombre)}</option></select>`;
    const tit = barra.querySelector('.titulo');
    if (tit) tit.after(box); else barra.prepend(box);
    const sl = barra.querySelector('#sellibro');
    if (sl && !sl.closest('.sc-apr')) {
      const w = document.createElement('label');
      w.className = 'sc-emp sc-apr';
      w.innerHTML = '<span>Aprendiz</span>';
      sl.before(w);
      w.appendChild(sl);
      sl.classList.remove('chip');
      sl.removeAttribute('style');
    }
    const sel = box.querySelector('select');
    avance(gid).then((f) => {
      if (!f) return;
      const ops = (f.empresas || []).map((e) => ({ v: e.xid || 0, n: e.xid ? e.titulo + (e.abierta ? '' : ' (cerrada)') : f.nombre + ' · principal' }));
      if (!ops.length) return;
      sel.innerHTML = `<optgroup label="Grupo Colaborativo">${ops.filter((o) => !o.v).map((o) => `<option value="0" ${!act ? 'selected' : ''}>${esc(o.n)}</option>`).join('')}</optgroup>`
        + (ops.some((o) => o.v) ? `<optgroup label="Empresas de taller">${ops.filter((o) => o.v).map((o) => `<option value="${o.v}" ${o.v === act ? 'selected' : ''}>${esc(o.n)}</option>`).join('')}</optgroup>` : '');
      sel.onchange = () => intenta(() => cambiarEmpresa(gid, +sel.value, sel));
    }).catch(() => {});
  }

  /* ------------------------------------------------------------ 3) «Pasos de su empresa» plegado */
  function plegarPasos(raiz) {
    (raiz || document).querySelectorAll('.ao-pasos:not([data-sc])').forEach((box) => {
      box.dataset.sc = '1';
      const m = /(\d+)\s+de\s+(\d+)\s+pasos/.exec(box.textContent || '');
      const det = document.createElement('details');
      det.className = 'sc-pasos';
      det.open = sessionStorage.getItem('sc_pasos') === '1';
      det.innerHTML = `<summary><b>Pasos de su empresa</b>${m ? `<span class="sc-pp">${m[1]} de ${m[2]} completados</span>` : ''}<span class="sc-ver">${chev}</span></summary>`;
      det.addEventListener('toggle', () => sessionStorage.setItem('sc_pasos', det.open ? '1' : '0'));
      box.before(det);
      det.appendChild(box);
    });
  }
  new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) if (n.nodeType === 1 && (n.matches('.ao-pasos') || n.querySelector('.ao-pasos'))) { plegarPasos(); return; } })
    .observe(document.documentElement, { childList: true, subtree: true });

  const marcoAntes = marco;
  marco = function () {
    const r = marcoAntes.apply(this, arguments);
    try { barraInstructor(); } catch (e) { console.error('sencillo barra', e); }
    try { plegarPasos(); } catch (e) { console.error('sencillo pasos', e); }
    return r;
  };

  /* ------------------------------------------------------------ 4) Taller de esta empresa */
  const tam = (n) => (n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round((n || 0) / 1024)) + ' KB');
  const esPdf = (n) => /\.pdf$/i.test(n || '');
  RUTAS.taller = async () => {
    const P = S.estado.practica;
    const gid = S.estado.libro && S.estado.libro.grupo_id;
    let titulo = P ? P.titulo : (S.estado.empresa ? S.estado.empresa.nombre : ''), desc = '', docs = [], hasta = P ? P.hasta : '';
    const pdfs = [];
    if (P) {
      try {
        if (instr()) {
          const t = await api(`firmas/taller/${P.id}` + (gid ? '?firma=' + gid : ''));
          desc = (t.taller && t.taller.descripcion) || '';
          docs = (t.docs || []).map((d) => ({ ...d, url: `api/firmas/doc/${d.id}` }));
        } else {
          const m = await api('firmas/mis_talleres');
          const x = (m.talleres || []).find((y) => y.id === P.id) || {};
          desc = x.descripcion || '';
          docs = (x.docs || []).map((d) => ({ ...d, url: `api/firmas/doc/${d.id}` }));
        }
      } catch (e) { /* sin firmas: solo lo del aula */ }
    }
    try {
      const au = await api('aula/talleres');
      (au.talleres || []).filter((t) => (P ? t.ejercicio_ref === 'ej' + P.id : !t.ejercicio_ref) && t.archivo && !t.desactivada).forEach((t) => {
        pdfs.push({ id: 'a' + t.archivo.id, nombre: t.archivo.nombre, tam: t.archivo.tamano, url: `api/aula/archivo/${t.archivo.id}?ver=1`, bajar: `api/aula/archivo/${t.archivo.id}`, titulo: t.titulo, desc: t.descripcion });
        if (!desc && t.descripcion) desc = t.descripcion;
      });
    } catch (e) { /* sin aula */ }
    const todos = pdfs.concat(docs.map((d) => ({ id: d.id, nombre: d.nombre, tam: d.tam, url: d.url, bajar: d.url + '?bajar=1', firmas: true })));
    const primero = todos.find((d) => esPdf(d.nombre));
    const lista = todos.map((d) => `<div class="sc-doc"><span class="sc-ext">${esc(((d.nombre || '').split('.').pop() || '').toUpperCase().slice(0, 4))}</span>
      <div style="flex:1;min-width:0"><b>${esc(d.nombre)}</b><div class="ayuda">${tam(d.tam)}${d.titulo ? ' · ' + esc(d.titulo) : ''}</div></div>
      <a class="btn sec peq" href="${d.url}" target="_blank" rel="noopener">Ver</a><a class="btn sec peq" href="${d.bajar}">Descargar</a>
      ${instr() && d.firmas ? `<button class="btn gris peq" data-scquitar="${d.id}" title="Quitar este archivo del taller">Quitar</button>` : ''}</div>`).join('');
    const mas = instr() && P ? `<details class="sc-mas"><summary class="btn sec">Más ${chev}</summary><div class="sc-menu">
        <label class="sc-mi">Subir un archivo al taller<input type="file" id="scsubir" hidden></label>
        <a class="sc-mi" href="#/firmas">Preparar empresas de taller</a></div></details>` : '';
    const vacio = P ? 'Esta empresa aún no tiene taller.' + (instr() ? ' Use «Más ▾ › Subir un archivo al taller».' : ' Pregúntele al instructor.')
      : 'Está en la empresa principal del Grupo Colaborativo. Cada empresa de taller tiene su propio taller: cambie de empresa arriba.';
    marco('Taller de esta empresa', `<div class="sc-cab"><div><h1 style="margin:0">Taller de esta empresa</h1><p class="ayuda" style="margin:4px 0 0">${esc(titulo)}${hasta ? ' · hasta el ' + esc(hasta) : ''}</p></div>${mas}</div>
      ${desc ? `<div class="tarjeta" style="white-space:pre-line">${esc(desc)}</div>` : ''}
      ${todos.length ? `<div class="tarjeta">${lista}</div>` : `<div class="aviso">${vacio}</div>`}
      ${primero ? `<div class="tarjeta sc-visor"><iframe src="${primero.url}" title="${esc(primero.nombre)}"></iframe></div>` : ''}`);
    const up = document.getElementById('scsubir');
    if (up) up.onchange = () => intenta(async () => {
      const f = up.files[0]; if (!f) return;
      const fd = new FormData(); fd.append('archivo', f);
      const r = await fetch(`api/firmas/taller/${P.id}/docs`, { method: 'POST', body: fd });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || 'No se pudo subir');
      toast('Archivo agregado al taller'); RUTAS.taller();
    });
    document.querySelectorAll('[data-scquitar]').forEach((b) => (b.onclick = () => {
      if (!confirm('¿Quitar este archivo del taller?')) return;
      intenta(async () => { await api('firmas/doc/' + b.dataset.scquitar, { method: 'DELETE' }); RUTAS.taller(); });
    }));
  };

  /* ------------------------------------------------------------ estilos */
  const css = document.createElement('style');
  css.id = 'css-sencillo';
  css.textContent = `
.sc-emp{display:inline-flex;align-items:center;gap:6px;border:1px solid var(--borde,#dde3e8);border-radius:10px;padding:2px 4px 2px 10px;background:#fff;margin-left:8px;font-size:13px;color:var(--suave,#5f6f7e)}
.sc-emp select{border:0;background:transparent;font-weight:600;color:var(--texto,#1f2933);max-width:260px;padding:5px 4px;cursor:pointer;width:auto;font-size:14px}
.sc-emp:first-of-type{border-color:var(--verde,#178a80)}
details.sc-pasos{background:#fff;border:1px solid var(--borde,#dde3e8);border-radius:12px;margin-bottom:14px}
details.sc-pasos>summary{list-style:none;display:flex;align-items:center;gap:10px;padding:12px 16px;cursor:pointer}
details.sc-pasos>summary::-webkit-details-marker{display:none}
details.sc-pasos .sc-pp{color:var(--suave,#5f6f7e);font-size:13px}
details.sc-pasos .sc-ver{margin-left:auto;display:flex}details.sc-pasos .sc-ver svg{width:18px;height:18px;transition:transform .15s}
details.sc-pasos[open] .sc-ver svg{transform:rotate(180deg)}
details.sc-pasos>.ao-pasos{border:0;border-top:1px solid var(--borde,#dde3e8);border-radius:0 0 12px 12px;margin:0}
.sc-cab{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap;margin-bottom:14px}
.sc-doc{display:flex;align-items:center;gap:10px;padding:8px 0;border-bottom:1px solid var(--borde,#eef1f4)}.sc-doc:last-child{border-bottom:0}
.sc-ext{width:42px;height:48px;border-radius:6px;background:#fdecec;color:#b42318;font-weight:700;font-size:11px;display:flex;align-items:center;justify-content:center;flex:none}
.sc-visor iframe{width:100%;height:75vh;border:0;border-radius:8px;background:#f4f6f8}
details.sc-mas{position:relative}details.sc-mas>summary{list-style:none;display:inline-flex;align-items:center;gap:4px}details.sc-mas>summary::-webkit-details-marker{display:none}
details.sc-mas>summary svg{width:16px;height:16px}
.sc-menu{position:absolute;right:0;top:calc(100% + 6px);background:#fff;border:1px solid var(--borde,#dde3e8);border-radius:10px;box-shadow:0 12px 28px rgba(0,0,0,.14);padding:6px;min-width:240px;z-index:50;display:flex;flex-direction:column}
.sc-mi{padding:9px 12px;border-radius:6px;cursor:pointer;color:inherit;text-decoration:none}.sc-mi:hover{background:var(--verde-c,#e6f4f2)}
label:has(> #me-lu),label:has(> #me-lg),label:has(> #me-lall),label:has(> [data-lg]),td:has(> [data-lu]),#me-lrei{display:none!important}
@media (max-width:760px){.sc-emp{margin-left:0}.sc-emp select{max-width:150px}}
@media print{.sc-emp,details.sc-mas{display:none!important}}`;
  document.head.appendChild(css);
}());

/* Parte 3 (2026-12-06): cotización ↔ remisión ↔ orden de compra, para el instructor, mientras esté abierta. */
(function () {
  if (typeof verCom !== "function") return;
  const verCom0 = verCom;
  const NOM = { COT: "Cotización", REM: "Remisión", OC: "Orden de compra" };
  verCom = function (tipo, d) {
    verCom0(tipo, d);
    const u = S.estado && S.estado.usuario;
    if (!u || !(u.role === "instructor" || S.estado.corrige) || d.estado !== "abierta") return;
    const ac = document.querySelector("#vista .acciones") || document.querySelector(".acciones.no-imp");
    if (!ac || document.getElementById("sccomt")) return;
    ac.insertAdjacentHTML("beforeend", '<button class="btn sec" id="sccomt" title="Cotización ↔ remisión ↔ orden de compra">🔁 Cambiar tipo</button>');
    document.getElementById("sccomt").onclick = () => {
      const otros = Object.keys(NOM).filter((t) => t !== tipo);
      modal(`<h2 style="margin-top:0">🔁 Cambiar el tipo de ${esc(d.numero)}</h2><p class="ayuda">Hoy es <b>${NOM[tipo]}</b>. Conserva fecha, tercero y productos; toma el número que sigue en el tipo nuevo.</p>
        <div id="sccops">${otros.map((t) => `<label class="ct-op"><input type="radio" name="scct" value="${t}"><span><b>${NOM[t]}</b></span></label>`).join("")}</div>
        <div class="acciones"><button class="btn" id="sccok">Cambiar</button><button class="btn gris" onclick="cerrarModal()">Cancelar</button></div>`);
      document.getElementById("sccok").onclick = () => intenta(async () => {
        const i = document.querySelector("#sccops input:checked");
        if (!i) throw new Error("Escoja el tipo correcto");
        const r = await api(`sencillo/com/${d.id}/tipo`, { body: { tipo: i.value } });
        cerrarModal(); toast(`${r.antes} ahora es ${r.numero}`); location.hash = r.ruta;
      });
    };
  };
})();

/* Parte 4 (2026-12-06): «Bandeja de entrada», correo interno de cada empresa.
   El instructor manda a cada empresa (Grupo Colaborativo + empresa principal o de taller) sus documentos soporte;
   los aprendices los reciben, los abren, los registran («Registrar como…») y también envían archivos o documentos
   del sistema al instructor o a otra empresa. */
(function () {
  if (typeof menu !== 'function' || typeof RUTAS !== 'object') return;
  const instr = () => !!(S.estado && S.estado.usuario && S.estado.usuario.role === 'instructor' && !S.estado.corrige);
  const SC = (window.SENCILLO = window.SENCILLO || {});
  if (typeof ICON === 'object' && !ICON.correo) ICON.correo = '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/>';
  const icono = (k) => (typeof ic === 'function' && typeof ICON === 'object' && ICON[k] ? ic(k) : '');
  const css = document.createElement('style');
  css.textContent = `.sc-badge{margin-left:auto;background:#d93025;color:#fff;border-radius:10px;font-size:11px;font-weight:700;padding:1px 7px;line-height:16px}
.sc-badge:empty{display:none}
.sc-mails{background:#fff;border:1px solid var(--borde,#e3e6ea);border-radius:10px;overflow:hidden}
.sc-mail{display:grid;grid-template-columns:14px minmax(140px,1.1fr) 3fr auto;gap:12px;align-items:center;padding:11px 14px;border-bottom:1px solid var(--borde,#eef0f2);cursor:pointer}
.sc-mail:last-child{border-bottom:0}.sc-mail:hover{background:#f6faf9}
.sc-mail .pt{width:8px;height:8px;border-radius:50%;background:transparent}.sc-mail.nuevo .pt{background:#0f8a74}
.sc-mail.nuevo .q,.sc-mail.nuevo .as{font-weight:700}.sc-mail .q{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.sc-mail .as{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.sc-mail .vp{color:#777;font-weight:400}
.sc-mail .fe{color:#777;font-size:12.5px;white-space:nowrap;text-align:right}
.sc-tabs{display:flex;gap:4px;margin:6px 0 12px;border-bottom:1px solid var(--borde,#e3e6ea)}
.sc-tabs a{padding:8px 14px;text-decoration:none;color:#555;border-bottom:2px solid transparent;margin-bottom:-1px}
.sc-tabs a.on{color:#0f8a74;border-color:#0f8a74;font-weight:600}
.sc-leer{background:#fff;border:1px solid var(--borde,#e3e6ea);border-radius:10px;padding:18px 20px}
.sc-leer .cuerpo{white-space:pre-wrap;line-height:1.55;margin:14px 0}
.sc-adj{display:inline-flex;gap:8px;align-items:center;border:1px solid var(--borde,#dfe3e6);border-radius:8px;padding:6px 10px;margin:4px 6px 4px 0;text-decoration:none;color:inherit;background:#fafbfc}
.sc-doc{border:1px solid var(--borde,#dfe3e6);border-radius:10px;padding:12px 14px;margin:10px 0;background:#fcfdfd}
.sc-doc table{width:100%;font-size:13px}.sc-doc td,.sc-doc th{padding:4px 6px}
.sc-bar{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:14px}
@media (max-width:760px){.sc-mail{grid-template-columns:10px 1fr;}.sc-mail .as{grid-column:2}.sc-mail .fe{grid-column:2;text-align:left}}`;
  document.head.appendChild(css);

  /* ---- menú: «Bandeja de entrada» debajo de Inicio, con el número de correos sin leer */
  SC.sinLeer = SC.sinLeer || { n: 0, t: 0 };
  function pintarBadge() { const b = document.getElementById('scbadge'); if (b) b.textContent = SC.sinLeer.n ? String(SC.sinLeer.n) : ''; }
  async function contar(forzar) {
    if (!S.estado || !S.estado.usuario) return;
    if (!forzar && Date.now() - SC.sinLeer.t < 60000) return pintarBadge();
    SC.sinLeer.t = Date.now();
    try { SC.sinLeer.n = (await api('correo/sin_leer')).n || 0; } catch (e) { /* sin empresa todavía */ }
    pintarBadge();
  }
  const menuAntes = menu;
  menu = function () {
    const h = menuAntes.apply(this, arguments);
    try {
      if (!S.estado || !S.estado.usuario || h.indexOf('data-h="correo"') >= 0) return h;
      if (!instr() && !S.estado.empresa) return h;
      const tpl = document.createElement('template');
      tpl.innerHTML = h;
      const R = tpl.content;
      const link = document.createElement('template');
      link.innerHTML = `<a href="#/correo" data-h="correo">${icono('correo')}<span class="nt">Bandeja de entrada</span><span class="sc-badge" id="scbadge">${SC.sinLeer.n || ''}</span></a>`;
      const ini = [...R.querySelectorAll('a')].find((a) => (a.querySelector('.nt') || a).textContent.trim() === 'Inicio');
      if (ini) ini.after(link.content); else R.prepend(link.content);
      setTimeout(() => contar(false), 50);
      const d = document.createElement('div');
      d.appendChild(R);
      return d.innerHTML;
    } catch (e) { console.error('correo menu', e); return h; }
  };

  const fecha = (s) => { if (!s) return ''; const hoyS = new Date().toISOString().slice(0, 10); return s.slice(0, 10) === hoyS ? s.slice(11, 16) : s.slice(0, 10); };
  const tam = (b) => (b > 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB');
  const REGISTRAR = [['compras/nueva', 'Factura de compra'], ['soporte/nuevo', 'Documento soporte'], ['ordenes/nueva', 'Orden de compra'], ['pagos', 'Pago realizado (egreso)'],
    ['ventas/nueva', 'Factura de venta'], ['cotizaciones/nueva', 'Cotización'], ['cobros', 'Pago recibido (recibo de caja)'], ['contabilidad/comprobante', 'Comprobante contable'],
    ['conciliacion', 'Conciliación bancaria (extracto)']];

  function docHtml(d) {
    if (!d) return '';
    const e = d.empresa || {};
    return `<div class="sc-doc"><div class="entre"><div><b>${esc(d.nombre || d.tipo)} ${esc(d.numero || '')}</b><div class="ayuda">${esc(e.nombre || '')}${e.nit ? ' · NIT ' + esc(e.nit) : ''} · ${esc(d.fecha || '')}</div></div>
      <div style="text-align:right"><div class="ayuda">${d.tipo === 'FC' || d.tipo === 'OC' || d.tipo === 'DS' ? 'Proveedor' : 'Cliente / tercero'}</div><b>${esc(d.tercero || '—')}</b></div></div>
      ${d.items && d.items.length ? `<div class="tabla-env" style="margin-top:8px"><table><tr><th>Descripción</th><th class="n">Cant.</th><th class="n">Valor unit.</th><th class="n">IVA</th><th class="n">Total</th></tr>
        ${d.items.map((i) => `<tr><td>${esc(i.nombre || '')}</td><td class="n">${(+i.cantidad || 0).toLocaleString('es-CO')}</td><td class="n">${$m(i.precio || 0)}</td><td class="n">${$m(i.iva || 0)}</td><td class="n">${$m(i.total || 0)}</td></tr>`).join('')}</table></div>` : ''}
      ${!d.items || !d.items.length ? (d.asiento || []).length ? `<div class="tabla-env" style="margin-top:8px"><table><tr><th>Cuenta</th><th class="n">Débito</th><th class="n">Crédito</th></tr>${d.asiento.map((a) => `<tr><td>${esc(a.cuenta)}</td><td class="n">${a.debito ? $m(a.debito) : ''}</td><td class="n">${a.credito ? $m(a.credito) : ''}</td></tr>`).join('')}</table></div>` : '' : ''}
      <div style="text-align:right;margin-top:6px">${d.subtotal ? `Subtotal ${$m(d.subtotal)} · IVA ${$m(d.iva || 0)} · ` : ''}<b>Total ${$m(d.total || 0)}</b></div>
      ${d.observaciones ? `<div class="ayuda">${esc(d.observaciones)}</div>` : ''}</div>`;
  }

  async function lista(caja) {
    const L = await api('correo?caja=' + caja);
    const sub = L.instructor ? 'Lo que les manda a las empresas y lo que le escriben los aprendices.' : `Correo de <b>${esc(L.empresa || 'su empresa')}</b>: aquí le llegan las facturas, órdenes de compra y demás soportes para registrar.`;
    marco('Bandeja de entrada', `<div class="entre"><div><h1>Bandeja de entrada</h1><p class="sub">${sub}</p></div><div class="acciones"><a class="btn" href="#/correo/nuevo">✉️ Redactar</a></div></div>
      <div class="sc-tabs"><a href="#/correo" class="${caja === 'recibidos' ? 'on' : ''}">Recibidos</a><a href="#/correo/enviados" class="${caja === 'enviados' ? 'on' : ''}">Enviados</a></div>
      ${L.correos.length ? `<div class="sc-mails">${L.correos.map((m) => `<div class="sc-mail ${caja === 'recibidos' && !m.leido ? 'nuevo' : ''}" data-id="${m.id}"><span class="pt"></span>
        <span class="q">${esc(caja === 'enviados' ? 'Para: ' + (m.para || '') : m.de)}</span>
        <span class="as">${esc(m.asunto)} <span class="vp">— ${esc(m.vista)}</span></span>
        <span class="fe">${m.adjuntos || m.con_doc ? '📎 ' : ''}${m.registrado ? '<span class="etq v">Registrado</span> ' : ''}${fecha(m.creado)}</span></div>`).join('')}</div>`
      : `<div class="tarjeta ayuda">${caja === 'enviados' ? 'Todavía no ha enviado correos.' : 'No tiene correos. Cuando el instructor le mande documentos, aparecen aquí.'}</div>`}`);
    document.querySelectorAll('.sc-mail').forEach((r) => r.onclick = () => { location.hash = '#/correo/' + r.dataset.id; });
    contar(true);
  }

  async function leer(id) {
    const m = await api('correo/' + id);
    const yo = !instr();
    marco(m.asunto, `<div class="acciones no-imp"><a class="btn gris" href="#/correo${m.mio ? '/enviados' : ''}">← Bandeja</a></div>
      <div class="sc-leer"><h1 style="margin:0 0 6px">${esc(m.asunto)}</h1>
        <div class="ayuda"><b>De:</b> ${esc(m.de)}<br><b>Para:</b> ${esc(m.para || '')}<br>${esc(m.creado || '')}</div>
        <div class="cuerpo">${esc(m.cuerpo || '')}</div>
        ${m.archivos.length ? `<div>${m.archivos.map((a) => `<a class="sc-adj" href="api/correo/arch/${a.id}" target="_blank" rel="noopener">📄 ${esc(a.nombre)} <span class="ayuda">${tam(a.tam)}</span></a>`).join('')}</div>` : ''}
        ${docHtml(m.doc)}
        <div class="sc-bar no-imp">${!m.mio ? '<a class="btn sec" href="#/correo/nuevo/' + m.id + '">↩ Responder</a>' : ''}
          ${yo && !m.mio && S.estado.empresa ? `<select id="screg" style="width:auto"><option value="">Registrar como…</option>${REGISTRAR.map(([h, t]) => `<option value="${h}">${t}</option>`).join('')}</select>` : ''}
          ${m.registrado ? `<span class="etq v">Registrado: ${esc(m.registrado)}</span>` : ''}</div>
        ${m.destinatarios ? `<h3 style="margin-top:18px">Leído por ${m.destinatarios.filter((d) => d.leido).length} de ${m.destinatarios.length}</h3>
          <div class="tabla-env"><table><tr><th>Aprendiz</th><th>Lo abrió</th><th>Lo registró</th></tr>${m.destinatarios.map((d) => `<tr><td>${esc(d.nombre)}</td><td>${d.leido ? esc(d.leido) : '<span class="ayuda">Todavía no</span>'}</td><td>${esc(d.registrado || '')}</td></tr>`).join('')}</table></div>` : ''}
      </div>`);
    const s = document.getElementById('screg');
    if (s) s.onchange = () => intenta(async () => {
      if (!s.value) return;
      const t = s.options[s.selectedIndex].text;
      await api(`correo/${m.id}/registrado`, { body: { como: t } });
      toast(`Abra el formulario y registre ${m.doc ? m.doc.numero || 'el documento' : 'el documento'} con los datos del correo.`);
      location.hash = '#/' + s.value;
    });
    contar(true);
  }

  async function redactar(resp) {
    const D = await api('correo/destinos');
    const R = resp ? await api('correo/' + resp) : null;
    let para = '';
    // 2026-12-06: el aprendiz escribe a quién lo manda (como en un correo de verdad); le llega al instructor
    const libre = !D.instructor;
    const sug = libre ? ['Instructor', ...D.firmas.map((f) => f.nombre), ...(D.sugeridos || []).map((r) => r.correo ? `${r.nombre} <${r.correo}>` : r.nombre)] : [];
    if (libre) para = `<div class="campo" style="grid-column:1/-1;flex:1 1 100%"><label>Para</label><input id="scpl" list="scpl-l" value="${R ? esc(R.de) : ''}" placeholder="Escriba el correo o el nombre: ej. ventas@ellapiz.co" autocomplete="off">
        <datalist id="scpl-l">${sug.map((x) => `<option value="${esc(x)}">`).join('')}</datalist>
        <div class="ayuda">Puede escribir cualquier correo. Como es un ejercicio de clase, el mensaje le llega al instructor.</div></div>`;
    else if (R) para = `<div class="campo"><label>Para</label><input value="${esc(R.de)}" disabled></div>`;
    else if (D.instructor) {
      para = `<div class="campo"><label>Grupo Colaborativo</label><select id="scf"><option value="">Todos los Grupos Colaborativos</option>${D.firmas.map((f) => `<option value="${f.id}">${esc(f.nombre)}</option>`).join('')}</select></div>
        <div class="campo"><label>Empresa</label><select id="scx"></select></div>
        <div class="campo"><label>Aprendiz</label><select id="scu"></select></div>`;
    } else {
      para = `<div class="campo"><label>Para</label><select id="scp"><option value="instructor">Instructor</option>${D.firmas.map((f) => `<option value="${f.id}">${esc(f.nombre)} · ${esc(D.empresa || '')}</option>`).join('')}</select></div>`;
    }
    const docs = S.estado.empresa ? await api('correo/mis_docs').catch(() => []) : [];
    marco('Redactar', `<div class="acciones no-imp"><a class="btn gris" href="#/correo">← Bandeja</a></div><h1>${R ? 'Responder' : 'Nuevo correo'}</h1>
      <div class="tarjeta"><div class="campos">${para}</div>
        <div class="campo"><label>Asunto</label><input id="sca" value="${R ? esc(/^re:/i.test(R.asunto) ? R.asunto : 'Re: ' + R.asunto) : ''}" placeholder="Ej.: Factura de compra de mercancía FC-1020"></div>
        <div class="campo"><label>Mensaje</label><textarea id="scc" rows="7" placeholder="Escriba el mensaje"></textarea></div>
        <div class="campos"><div class="campo"><label>Adjuntar archivos (PDF, Excel, imágenes… hasta 10 MB)</label><input type="file" id="scarch" multiple></div>
          ${docs.length ? `<div class="campo"><label>Adjuntar un documento del sistema</label><select id="scd"><option value="">Ninguno</option>${docs.map((d) => `<option value="${d.id}">${esc(d.numero)} · ${esc(d.nombre)} · ${esc(d.tercero || '')} · ${$m(d.total || 0)}</option>`).join('')}</select></div>` : ''}</div>
        <div class="acciones"><button class="btn" id="scenv">Enviar</button><a class="btn gris" href="#/correo">Cancelar</a></div></div>`);
    if (D.instructor && !R) {
      const f = document.getElementById('scf'), x = document.getElementById('scx'), u = document.getElementById('scu');
      const llenar = () => {
        const F = D.firmas.find((z) => String(z.id) === f.value);
        const emps = F ? F.empresas : Object.values(D.firmas.flatMap((z) => z.empresas).reduce((o, e) => (o[e.xid] = o[e.xid] || e, o), {}));
        const xv = x.value;
        x.innerHTML = emps.map((e) => `<option value="${e.xid}">${esc(e.titulo)}</option>`).join('');
        if ([...x.options].some((o) => o.value === xv)) x.value = xv;
        u.innerHTML = '<option value="">Todos los aprendices de la empresa</option>' + (F ? F.aprendices.map((a) => `<option value="${a.uid}">${esc(a.nombre)}</option>`).join('') : '');
        u.disabled = !F;
      };
      f.onchange = llenar; llenar();
    }
    document.getElementById('scenv').onclick = () => intenta(async () => {
      const fd = new FormData();
      fd.append('asunto', document.getElementById('sca').value);
      fd.append('cuerpo', document.getElementById('scc').value);
      if (libre) {
        const v = document.getElementById('scpl').value.trim();
        if (!v) throw new Error('Escriba a quién se lo manda');
        const F = D.firmas.find((f) => f.nombre.toLowerCase() === v.toLowerCase());
        if (R) fd.append('resp_a', R.id);
        if (v.toLowerCase() === 'instructor') { if (!R) fd.append('para', 'instructor'); }
        else if (F && !(R && v === R.de)) { fd.append('para', 'empresa'); fd.append('firma_id', F.id); }
        else if (R && v === R.de && !/[<@]/.test(v)) { /* respuesta normal */ }
        else fd.append('para_correo', v);
      } else if (R) fd.append('resp_a', R.id);
      else if (D.instructor) {
        fd.append('para', 'empresa');
        fd.append('firma_id', document.getElementById('scf').value);
        fd.append('xid', document.getElementById('scx').value || '0');
        fd.append('para_uid', document.getElementById('scu').value);
      } else {
        const v = document.getElementById('scp').value;
        if (v === 'instructor') fd.append('para', 'instructor'); else { fd.append('para', 'empresa'); fd.append('firma_id', v); }
      }
      const d = document.getElementById('scd');
      if (d && d.value) fd.append('doc', d.value);
      let total = 0;
      [...document.getElementById('scarch').files].forEach((a) => { total += a.size; fd.append('archivos', a, a.name); });
      if (total > 10 * 1048576) throw new Error('Los archivos pasan de 10 MB.');
      const b = document.getElementById('scenv'); b.disabled = true; b.textContent = 'Enviando…';
      try {
        const r = await fetch('api/correo', { method: 'POST', body: fd, credentials: 'same-origin' });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error || 'No se pudo enviar');
      } finally { b.disabled = false; b.textContent = 'Enviar'; }
      toast('Correo enviado');
      location.hash = '#/correo/enviados';
    });
  }

  // la Bandeja también funciona sin empresa abierta (instructor en su Inicio)
  if (typeof ruta === 'function') {
    const rutaAntesC = ruta;
    ruta = async function () {
      const p = location.hash.replace(/^#\/?/, '').split('/');
      if (p[0] === 'correo' && S.estado && S.estado.usuario && !S.estado.empresa) {
        try { await RUTAS.correo(p.slice(1)); } catch (e) { marco('Error', `<div class="aviso mal">${esc(e.message)}</div>`); }
        window.scrollTo(0, 0);
        return;
      }
      return rutaAntesC();
    };
  }
  RUTAS.correo = async (p) => {
    p = p || [];
    if (p[0] === 'nuevo') return redactar(p[1] ? +p[1] : null);
    if (p[0] === 'enviados') return lista('enviados');
    if (p[0] && /^\d+$/.test(p[0])) return leer(+p[0]);
    return lista('recibidos');
  };
})();

/* 2026-12-06 (2): barra de arriba como Alegra, para que no se corra la pantalla.
   - El POS sale del menú de la izquierda y queda en «Mis soluciones» (botón de cuadritos arriba), junto a Contabilidad
     y Aula Contable.
   - «+» arriba: crear rápido (factura de venta, venta POS, factura de compra, pagos, cotización, orden de compra…).
   - Un solo botón con el nombre de la empresa abre «Cambiar cuenta» (con buscador): su espacio, las empresas
     (principal y de taller), el libro de cada aprendiz y la ficha. Los selectores sueltos se esconden. */
(function () {
  if (typeof menu !== 'function' || typeof marco !== 'function') return;
  const instr = () => !!(S.estado && S.estado.usuario && S.estado.usuario.role === 'instructor' && !S.estado.corrige);
  const pu = (p) => (typeof puede === 'function' ? puede(p) : true);
  const css = document.createElement('style');
  css.textContent = `.sc-oculto{display:none!important}
#scbar{display:flex;align-items:center;gap:8px;margin-left:auto;margin-right:8px;position:relative}
#scbar .sc-ib{width:36px;height:36px;border:1px solid var(--borde,#dde3e8);border-radius:9px;background:#fff;display:inline-flex;align-items:center;justify-content:center;cursor:pointer;color:#33475b;padding:0;font-size:20px;line-height:1}
#scbar .sc-ib:hover,#scbar .sc-cta:hover{background:#f3f7f6}
#scbar .sc-ib svg{width:19px;height:19px}
#scbar .sc-cta,#scbar #sccta2{display:inline-flex;align-items:center;gap:8px;border:1px solid var(--borde,#dde3e8);border-radius:9px;background:#fff;padding:5px 10px;cursor:pointer;max-width:240px;font-weight:600;color:#1f2933;font-size:14px}
#scbar #sccta2{border-color:transparent;background:transparent;cursor:default;pointer-events:none;box-shadow:none}
#scbar .sc-cta .n{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#scbar .sc-cta .ini{flex:0 0 auto;width:24px;height:24px;border-radius:6px;background:#e3f3ef;color:#0f7a66;font-size:12px;display:inline-flex;align-items:center;justify-content:center;font-weight:700}
.sc-pop2{position:absolute;top:44px;right:0;z-index:60;background:#fff;border:1px solid #e3e6ea;border-radius:12px;box-shadow:0 10px 30px rgba(20,30,40,.16);min-width:300px;max-width:360px;max-height:70vh;overflow:auto;padding:8px 0}
.sc-pop2 h4{margin:6px 14px 4px;font-size:13px;color:#6b7785;font-weight:600}
.sc-pop2 .tit{display:flex;justify-content:space-between;align-items:center;padding:4px 14px 8px;font-weight:700;font-size:15px}
.sc-pop2 .tit button{border:0;background:none;font-size:18px;cursor:pointer;color:#666}
.sc-pop2 input.bus{margin:0 12px 6px;width:calc(100% - 24px)!important}
.sc-pop2 .it{display:flex;align-items:center;gap:10px;padding:8px 14px;cursor:pointer;text-decoration:none;color:#1f2933;font-size:14px;width:100%;border:0;background:none;text-align:left}
.sc-pop2 .it:hover{background:#f3f7f6}
.sc-pop2 .it .ok{margin-left:auto;color:#0f8a74;font-weight:700}
.sc-pop2 .it small{display:block;color:#6b7785;font-weight:400;font-size:12.5px}
.sc-pop2 .it .ico{flex:0 0 auto;width:34px;height:34px;border-radius:8px;background:#e8f5f2;display:inline-flex;align-items:center;justify-content:center;font-size:18px}
.sc-pop2 .sep{border-top:1px solid #eef0f2;margin:6px 0}
.sc-pop2 .sub{padding:4px 14px 2px 22px;font-size:12px;color:#8a96a3;text-transform:uppercase;letter-spacing:.03em}
.sc-mas2{min-width:230px}.sc-mas2 .it{padding:7px 16px}
@media (max-width:760px){#scbar .sc-cta{max-width:130px}#scbar{gap:4px}.sc-pop2{position:fixed;left:8px;right:8px;top:56px;max-width:none}}
.sc-bus{position:relative;display:flex;align-items:center}
.sc-bus input{width:300px!important;max-width:34vw;height:36px;padding:6px 10px 6px 34px!important;border:1px solid var(--borde,#dde3e8)!important;border-radius:9px!important;background:#fff;font-size:14px}
.sc-bus svg{position:absolute;left:10px;width:17px;height:17px;color:#7a8794;pointer-events:none}
.sc-busres{left:0;right:auto;min-width:420px;max-width:520px}
.sc-busres .it b{font-weight:600}.sc-busres .it.sel{background:#eaf5f2}
@media (max-width:760px){.sc-bus input{width:120px!important}.sc-busres{min-width:0}}
#scficha{display:flex;align-items:center;gap:6px;margin-top:5px;font-size:12px;color:#6b7785;font-weight:500}
#scficha select{width:auto!important;max-width:150px;padding:2px 6px!important;font-size:12.5px;border:1px solid var(--borde,#dde3e8);border-radius:7px;background:#fff;font-weight:600;color:#1f2933;height:auto}
@media print{#scbar{display:none!important}}`;
  document.head.appendChild(css);

  /* ---- el POS sale del menú de la izquierda */
  const menuAntes = menu;
  menu = function () {
    const h = menuAntes.apply(this, arguments);
    if (h.indexOf('data-h="pos"') < 0) return h;
    try {
      const tpl = document.createElement('template');
      tpl.innerHTML = h;
      tpl.content.querySelectorAll('a[data-h="pos"]').forEach((a) => a.remove());
      const d = document.createElement('div');
      d.appendChild(tpl.content);
      return d.innerHTML;
    } catch (e) { return h; }
  };

  const ICO = {
    mas: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 5v14M5 12h14"/></svg>',
    grid: '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="5" r="2"/><circle cx="12" cy="5" r="2"/><circle cx="19" cy="5" r="2"/><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/><circle cx="5" cy="19" r="2"/><circle cx="12" cy="19" r="2"/><circle cx="19" cy="19" r="2"/></svg>',
  };
  const ini = (n) => String(n || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((x) => x[0].toUpperCase()).join('');
  let abierto = null;
  function cerrar() { if (abierto) { abierto.remove(); abierto = null; } }
  document.addEventListener('click', (ev) => { if (abierto && !ev.target.closest('.sc-pop2') && !ev.target.closest('#scbar button') && !ev.target.closest('.sc-bus')) cerrar(); });
  document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') cerrar(); });
  window.addEventListener('hashchange', cerrar);
  function abrir(html, clase) {
    const bar = document.getElementById('scbar');
    const yaEra = abierto && abierto.dataset.k === clase;
    cerrar();
    if (yaEra || !bar) return null;
    const p = document.createElement('div');
    p.className = 'sc-pop2 ' + clase;
    p.dataset.k = clase;
    p.innerHTML = html;
    bar.appendChild(p);
    abierto = p;
    return p;
  }

  function solucionesHtml() {
    const r = (location.hash.replace(/^#\/?/, '').split('/')[0]) || '';
    const its = [['📒', 'Contabilidad', 'Facture, registre y controle su inventario.', '#/', r !== 'pos']];
    if (pu('pos')) its.push(['🧾', 'POS', 'Venda y facture en la caja (abrir y cerrar turno).', '#/pos', r === 'pos']);
    its.push(['🎓', 'Aula Contable', instr() ? 'Revise y califique a sus aprendices.' : 'Sus empresas de práctica y talleres.', instr() ? '#/firmas' : '#/mistalleres', false]);
    return `<h4>Mis soluciones</h4>${its.map(([i, t, s, h, ok]) => `<a class="it" href="${h}"><span class="ico">${i}</span><span><b>${t}</b><small>${s}</small></span>${ok ? '<span class="ok">✓</span>' : ''}</a>`).join('')}`;
  }
  function crearHtml() {
    const its = [
      pu('ventas') && ['Factura de venta', '#/ventas/nueva'], pu('pos') && ['Venta POS', '#/pos'], pu('cobros') && ['Pago recibido (recibo de caja)', '#/cobros'],
      pu('ventas') && ['Cotización', '#/cotizaciones/nueva'], pu('ventas') && ['Remisión', '#/remisiones/nueva'], 'sep',
      pu('compras') && ['Factura de compra', '#/compras/nueva'], pu('pagos') && ['Pago (comprobante de egreso)', '#/pagos'], pu('compras') && ['Orden de compra', '#/ordenes/nueva'],
      pu('compras') && ['Documento soporte', '#/soporte/nuevo'], 'sep',
      ['Ítem de venta', '#/items/nuevo'], ['Contacto', '#/terceros'], ['Comprobante contable', '#/contabilidad/comprobante'],
    ].filter(Boolean);
    return its.map((x) => (x === 'sep' ? '<div class="sep"></div>' : `<a class="it" href="${x[1]}">${x[0]}</a>`)).join('');
  }

  // secciones de «Cambiar cuenta» a partir de los selectores que ya existían (se esconden y se manejan desde aquí)
  function fuentes(barra) {
    const out = [];
    const add = (sel, titulo) => { if (sel && sel.options.length) out.push({ sel, titulo }); };
    add(barra.querySelector('#scemp select'), 'Empresas');
    add(barra.querySelector('#fmemp select'), 'Empresas');
    add(barra.querySelector('#sellibro'), 'Libro que está viendo');
    return out;
  }
  async function cuentaHtml(barra) {
    let h = '<div class="tit">Cambiar cuenta<button type="button" data-x="1" title="Cerrar">×</button></div><input class="bus" placeholder="Buscar…">';
    if (instr()) {
      h += `<h4>Su espacio</h4><a class="it" href="#/empresas"><span class="ico">🏠</span><span><b>Inicio del instructor</b><small>Sus Grupos Colaborativos y aprendices</small></span>${S.estado.empresa ? '' : '<span class="ok">✓</span>'}</a>`;
    }
    const fs = fuentes(barra);
    if (instr() && !S.estado.empresa) {
      try {
        const F = await api('firmas');
        if ((F.firmas || []).length) h += `<div class="sep"></div><h4>Grupos Colaborativos</h4>${F.firmas.map((f) => `<button type="button" class="it" data-ent="${f.id}"><span class="ico" style="font-size:12px;font-weight:700;color:#0f7a66">${esc(ini(f.nombre))}</span><span><b>${esc(f.nombre)}</b><small>${f.aprendices} aprendices · ${f.talleres} empresas de taller</small></span></button>`).join('')}`;
      } catch (e) { /* sin firmas */ }
    }
    fs.forEach((F, i) => {
      h += `<div class="sep"></div><h4>${F.titulo}</h4>`;
      [...F.sel.children].forEach((c) => {
        const ops = c.tagName === 'OPTGROUP' ? [...c.children] : [c];
        if (c.tagName === 'OPTGROUP' && fs.length && c.label) h += `<div class="sub">${esc(c.label)}</div>`;
        ops.forEach((o) => { h += `<button type="button" class="it" data-f="${i}" data-v="${esc(o.value)}"><span>${esc(o.textContent.trim())}</span>${o.selected ? '<span class="ok">✓</span>' : ''}</button>`; });
      });
    });
    return { h, fs };
  }

  function nombreActual(barra) {
    if (S.estado.practica && S.estado.practica.titulo) {
      const s = barra.querySelector('#fmemp select');
      if (s && s.selectedIndex >= 0) return s.options[s.selectedIndex].textContent.trim();
      return S.estado.practica.titulo;
    }
    if (S.estado.empresa) return S.estado.empresa.nombre;
    return instr() ? 'Espacio del instructor' : '';
  }

  /* ---- buscar cualquier cosa: menú, documentos, contactos, productos, cuentas, aprendices, grupos, talleres, correos */
  let tBus = null, nBus = 0;
  function menuCoincide(q) {
    const vistos = new Set();
    return [...document.querySelectorAll('.nav a[href^="#/"]')].map((a) => ({ t: (a.querySelector('.nt') || a).textContent.trim(), h: a.getAttribute('href') }))
      .filter((x) => x.t && x.t.toLowerCase().includes(q.toLowerCase()) && !vistos.has(x.h) && vistos.add(x.h)).slice(0, 6).map((x) => ({ t: x.t, s: 'Ir a esta página', h: x.h }));
  }
  function ligarBuscar(inp) {
    if (!inp) return;
    const pintar = (grupos, q) => {
      const todos = [];
      let h = '';
      grupos.forEach((g) => { h += `<h4>${esc(g.titulo)}</h4>`; g.items.forEach((x) => { todos.push(x); h += `<button type="button" class="it" data-i="${todos.length - 1}"><span><b>${esc(x.t)}</b>${x.s ? `<small>${esc(x.s)}</small>` : ''}</span></button>`; }); h += '<div class="sep"></div>'; });
      if (!todos.length) h = `<div class="ayuda" style="padding:12px 16px">No se encontró nada con «${esc(q)}».</div>`;
      cerrar();
      const p = abrir(h, 'sc-busres');
      if (!p) return;
      p.querySelectorAll('[data-i]').forEach((b) => b.onclick = () => ir(todos[+b.dataset.i]));
      p._todos = todos;
    };
    const ir = (x) => intenta(async () => {
      cerrar(); inp.value = '';
      if (x.entrar) { await api('instructor/entrar/' + x.entrar, { body: {} }); history.replaceState(null, '', location.pathname + '#/'); await iniciar(); return; }
      if (location.hash === x.h) { if (typeof ruta === 'function') await ruta(); } else location.hash = x.h;
      if (x.tercero) { let n = 0; const iv = setInterval(() => { const b = document.querySelector(`[data-t="${x.tercero}"]`); if (b || ++n > 25) { clearInterval(iv); if (b) b.click(); } }, 150); }
    });
    inp.oninput = () => {
      clearTimeout(tBus);
      const q = inp.value.trim();
      if (q.length < 2) { if (abierto && abierto.dataset.k === 'sc-busres') cerrar(); return; }
      tBus = setTimeout(async () => {
        const n = ++nBus;
        let r = { grupos: [] };
        try { r = await api('sencillo/buscar?q=' + encodeURIComponent(q)); } catch (e) { /* sin conexión */ }
        if (n !== nBus) return;
        const m = menuCoincide(q);
        pintar((m.length ? [{ titulo: 'Páginas del sistema', items: m }] : []).concat(r.grupos || []), q);
      }, 250);
    };
    inp.onkeydown = (ev) => {
      if (ev.key === 'Enter' && abierto && abierto._todos && abierto._todos.length) { ev.preventDefault(); ir(abierto._todos[0]); }
      if (ev.key === 'Escape') { cerrar(); inp.blur(); }
    };
  }


  function barraAlegra() {
    const barra = document.querySelector('.barra');
    if (!barra || !S.estado || !S.estado.usuario || barra.querySelector('#scbar')) return;
    ['#scemp', '.sc-apr', '#fmemp', '#elibq', '#bvgen', '.fichatop'].forEach((q) => barra.querySelectorAll(q).forEach((x) => x.classList.add('sc-oculto')));
    barra.querySelectorAll('span.chip').forEach((x) => x.classList.add('sc-oculto'));
    // la ficha (salón) va debajo del nombre del taller, arriba a la izquierda
    const fsel = barra.querySelector('#selfichatop');
    const marcaTxt = document.querySelector('.lateral .marca > div:last-child');
    if (fsel && marcaTxt && !document.getElementById('scficha')) {
      const w = document.createElement('label');
      w.id = 'scficha';
      w.title = 'Cambiar de ficha (salón)';
      w.innerHTML = '<span>Ficha</span>';
      w.appendChild(fsel);
      marcaTxt.appendChild(w);
    }
    const bar = document.createElement('div');
    bar.id = 'scbar';
    const enEmp = !!S.estado.empresa;
    const nom = nombreActual(barra);
    bar.innerHTML = `<label class="sc-bus" title="Buscar en todo el sistema"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg><input id="scbusq" placeholder="Buscar" autocomplete="off"></label>`
      + (enEmp ? `<button type="button" class="sc-ib" id="scmas" title="Crear">${ICO.mas}</button><button type="button" class="sc-ib" id="scsol" title="Mis soluciones: Contabilidad, POS y Aula Contable">${ICO.grid}</button>` : '')
      + (nom ? `<button type="button" class="sc-cta" id="sccta" title="Cambiar de empresa"><span class="ini">${esc(ini(nom))}</span><span class="n">${esc(nom)}</span><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 9l6 6 6-6"/></svg></button>` : '');
    const perfil = barra.querySelector('#bperfil');
    if (perfil) perfil.before(bar); else barra.appendChild(bar);
    const m = bar.querySelector('#scmas'), s = bar.querySelector('#scsol'), c = bar.querySelector('#sccta');
    ligarBuscar(bar.querySelector('#scbusq'));
    if (m) m.onclick = () => abrir(crearHtml(), 'sc-mas2');
    if (s) s.onclick = () => abrir(solucionesHtml(), 'sc-sol');
    if (c) c.onclick = async () => {
      if (abierto && abierto.dataset.k === 'sc-cuenta') return cerrar();
      const { h, fs } = await cuentaHtml(barra);
      const p = abrir(h, 'sc-cuenta');
      if (!p) return;
      p.querySelector('[data-x]').onclick = cerrar;
      const bus = p.querySelector('input.bus');
      bus.oninput = () => { const q = bus.value.trim().toLowerCase(); p.querySelectorAll('.it').forEach((x) => { x.style.display = !q || x.textContent.toLowerCase().includes(q) ? '' : 'none'; }); };
      setTimeout(() => bus.focus(), 30);
      p.querySelectorAll('[data-f]').forEach((b) => b.onclick = () => {
        const F = fs[+b.dataset.f];
        cerrar();
        if (!F || F.sel.value === b.dataset.v) return;
        F.sel.value = b.dataset.v;
        F.sel.dispatchEvent(new Event('change', { bubbles: true }));
      });
      p.querySelectorAll('[data-ent]').forEach((b) => b.onclick = () => intenta(async () => {
        cerrar();
        await api('instructor/entrar/' + b.dataset.ent, { body: {} });
        history.replaceState(null, '', location.pathname + '#/');
        await iniciar();
      }));
    };
  }

  const marcoAntes = marco;
  marco = function () {
    const r = marcoAntes.apply(this, arguments);
    try { barraAlegra(); } catch (e) { console.error('barra alegra', e); }
    // el selector de empresas se llena después: se vuelve a poner el nombre cuando llega
    setTimeout(() => { const b = document.querySelector('#sccta .n'); const barra = document.querySelector('.barra'); if (b && barra) b.textContent = nombreActual(barra); }, 1200);
    return r;
  };
})();

/* 2026-12-06 (3): inicio del aprendiz como el «Espacio Contador» de Alegra.
   Al entrar al sistema el aprendiz ve «Sus empresas» (la principal de su Grupo Colaborativo y cada empresa de taller
   abierta) y escoge con «Entrar». Solo desde ahí cambia de empresa: dentro de una empresa el primer renglón del menú es
   «← Volver a mis empresas» y ya no hay selector de empresa arriba. */
(function () {
  if (typeof menu !== 'function' || typeof marco !== 'function' || typeof RUTAS !== 'object') return;
  const aprendiz = () => !!(S.estado && S.estado.usuario && S.estado.usuario.role !== 'instructor' && !S.estado.corrige);
  const OK = 'sc_emp_ok';
  const enEsp = () => /^#\/(misempresas|mistalleres)?$/.test(location.hash.replace(/\/$/, '')) && (location.hash.startsWith('#/mis') || !sessionStorage.getItem(OK));
  const css = document.createElement('style');
  css.textContent = `.sc-esp{display:grid;grid-template-columns:minmax(0,1fr) 300px;gap:22px;align-items:start}
.sc-esp .tab{background:#fff;border:1px solid var(--borde,#e3e6ea);border-radius:12px;overflow:hidden}
.sc-esp .tab .cab{display:flex;gap:10px;padding:12px;border-bottom:1px solid #eef0f2}
.sc-esp .tab .cab input{max-width:320px}
.sc-esp table{width:100%;border-collapse:collapse}.sc-esp th{background:#f7f8f9;text-align:left;font-size:13px;color:#5f6f7e;padding:10px 14px;font-weight:600}
.sc-esp td{padding:12px 14px;border-top:1px solid #eef0f2;vertical-align:middle}
.sc-esp .nom{font-weight:700;text-transform:uppercase;letter-spacing:.01em}.sc-esp .sub2{color:#7a8794;font-size:13px}
.sc-esp .ent{display:inline-flex;align-items:center;gap:6px;border:1px solid #178a80;color:#0f7a66;background:#fff;border-radius:8px;padding:6px 14px;font-weight:600;cursor:pointer}
.sc-esp .ent:hover{background:#eef8f5}.sc-esp .aqui{font-size:12px;color:#0f7a66;font-weight:600;margin-left:6px}
.sc-esp .lado{background:#fff;border:1px solid var(--borde,#e3e6ea);border-radius:12px;padding:16px}
@media (max-width:900px){.sc-esp{grid-template-columns:1fr}}`;
  document.head.appendChild(css);

  const menuAntes = menu;
  menu = function () {
    if (enEsp() && aprendiz()) {
      const ic = (k) => (typeof ICON === 'object' && ICON[k] && typeof window.ic === 'function' ? window.ic(k) : '');
      return `<div class="nemp">Su espacio</div><a href="#/misempresas" data-h="misempresas">${ic('inicio')}<span class="nt">Mis empresas</span></a>`;
    }
    let h = menuAntes.apply(this, arguments);
    if (aprendiz() && S.estado.empresa && h.indexOf('sc-volver') < 0) {
      h = `<a href="#/misempresas" class="ao-volver sc-volver" title="Volver a la lista de sus empresas"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="18" height="18"><path d="M15 18l-6-6 6-6"/></svg><span class="nt">Volver a mis empresas</span></a>` + h;
    }
    return h;
  };

  // dentro de una empresa el aprendiz ya no cambia de empresa desde arriba
  const marcoAntes = marco;
  marco = function () {
    const r = marcoAntes.apply(this, arguments);
    if (aprendiz()) {
      const b = document.querySelector('.barra');
      if (b) {
        b.querySelectorAll('#fmemp').forEach((x) => x.remove());
        if (enEsp()) b.querySelectorAll('#scmas,#scsol').forEach((x) => x.remove());
        const cta = b.querySelector('#sccta');
        if (cta) {
          const n = cta.cloneNode(true);
          n.id = 'sccta2';
          cta.replaceWith(n);
          // 2026-12-06: solo muestra el nombre (no es un botón): la empresa se cambia en «Volver a mis empresas»
          n.removeAttribute('title'); n.setAttribute('tabindex', '-1'); n.setAttribute('aria-disabled', 'true');
          n.querySelectorAll('svg').forEach((x) => x.remove());
          if (enEsp()) { const t = n.querySelector('.n'); if (t) t.textContent = 'Mis empresas'; const i = n.querySelector('.ini'); if (i) i.textContent = '🏢'; }
        }
      }
    }
    return r;
  };

  const saludo = () => { const x = new Date().getHours(); return x < 12 ? 'Buenos días' : x < 19 ? 'Buenas tardes' : 'Buenas noches'; };
  const ESTADO = { aprobada: '<span class="etq v">Aprobada</span>', devuelta: '<span class="etq r">Por corregir</span>', enviada: '<span class="etq">Enviada</span>' };

  async function espacio() {
    const D = await api('firmas/mis_talleres');
    const u = S.estado.usuario;
    const act = D.practica || (S.estado.practica ? S.estado.practica.id : 0) || 0;
    const filas = [];
    if (D.firma) filas.push({ v: 0, nom: D.firma.nombre, sub: 'Empresa principal de su Grupo Colaborativo', est: '' });
    (D.talleres || []).filter((t) => t.abierta).forEach((t) => filas.push({ v: t.id, nom: t.empresa || t.titulo, sub: (t.empresa && t.empresa !== t.titulo ? t.titulo + ' · ' : '') + 'Empresa de taller' + (t.hasta ? ' · hasta ' + t.hasta : ''), est: ESTADO[t.estado] || '' }));
    {
      marco('Mis empresas', `<div class="entre"><div><h1>¡${saludo()}, ${esc((u.nombre || u.username || '').split(/\s+/)[0])}!</h1><p class="sub">Escoja la empresa donde va a trabajar hoy. Para pasar a otra empresa vuelva siempre a esta página.</p></div></div>
        <div class="sc-esp"><div><h3 style="margin:6px 0 10px">Sus empresas</h3><div class="tab"><div class="cab"><input id="scespq" placeholder="Buscar empresa"></div>
          <table><tr><th>Empresa</th><th>Estado</th><th style="text-align:right">Acciones</th></tr><tbody id="scespb">
          ${filas.map((f) => `<tr data-q="${esc((f.nom + ' ' + f.sub).toLowerCase())}"><td><div class="nom">${esc(f.nom)}${f.v === act && S.estado.empresa ? '<span class="aqui">● aquí estaba</span>' : ''}</div><div class="sub2">${esc(f.sub)}</div></td><td>${f.est}</td>
            <td style="text-align:right"><button class="ent" data-ent="${f.v}">→ Entrar</button></td></tr>`).join('') || '<tr><td colspan="3" class="ayuda">Todavía no tiene empresas. Pídale al instructor el código de su Grupo Colaborativo.</td></tr>'}
          </tbody></table></div></div>
          <aside class="lado"><b>${esc(new Date().toLocaleDateString('es-CO', { weekday: 'long', day: 'numeric', month: 'long' }))}</b>
            <p class="ayuda" style="margin-top:10px">${(D.talleres || []).some((t) => t.estado === 'devuelta') ? 'Tiene trabajos <b>por corregir</b>: entre a esa empresa y revise lo que le pidió el instructor.' : '¡Está al día! Entre a una empresa para seguir trabajando.'}</p>
            <p class="ayuda">Los documentos que le mande el instructor llegan a la <b>Bandeja de entrada</b> de cada empresa.</p></aside></div>`);
    }
    const q = document.getElementById('scespq');
    q.oninput = () => { const t = q.value.trim().toLowerCase(); document.querySelectorAll('#scespb tr[data-q]').forEach((r) => { r.style.display = !t || r.dataset.q.includes(t) ? '' : 'none'; }); };
    document.querySelectorAll('[data-ent]').forEach((b) => b.onclick = () => intenta(async () => {
      const v = +b.dataset.ent;
      b.disabled = true;
      if (v) await api(`firmas/taller/${v}/abrir`, { body: { ejercicio_id: v } });
      else if (S.estado.practica) await api('practica/salir', { body: {} });
      sessionStorage.setItem(OK, '1');
      history.replaceState(null, '', location.pathname + '#/');
      await iniciar();
    }));
  }
  RUTAS.misempresas = () => espacio();

  if (typeof ruta === 'function') {
    const rutaAntes = ruta;
    ruta = async function () {
      const p = location.hash.replace(/^#\/?/, '').split('/');
      if (aprendiz() && S.estado.empresa) {
        const pedirEspacio = p[0] === 'misempresas' || p[0] === 'mistalleres' || (!p[0] && !sessionStorage.getItem(OK));
        if (pedirEspacio) {
          if (p[0] !== 'misempresas') history.replaceState(null, '', location.pathname + '#/misempresas');
          try { await espacio(); } catch (e) { marco('Error', `<div class="aviso mal">${esc(e.message)}</div>`); }
          window.scrollTo(0, 0);
          return;
        }
      }
      return rutaAntes();
    };
  }
  // al salir del sistema se vuelve a mostrar el espacio la próxima vez
  document.addEventListener('click', (ev) => { if (ev.target.closest && ev.target.closest('#bsalir')) sessionStorage.removeItem(OK); }, true);
})();

/* 2026-12-06 (6): «Correos del taller». Para cada empresa de taller el instructor arma los remitentes ficticios
   (proveedor, cliente, banco) y los correos con fecha y hora de llegada; los manda a los Grupos Colaborativos de una vez
   (cada grupo puede recibirlos unos días después) y puede «Mover todas las fechas». El aprendiz los ve en la Bandeja
   de ESA empresa, de parte del proveedor/cliente/banco, cuando ya llegó la hora. */
(function () {
  if (typeof RUTAS === 'undefined' || typeof marco !== 'function') return;
  const instr = () => !!(S.estado && S.estado.usuario && S.estado.usuario.role === 'instructor' && !S.estado.corrige);
  const MES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  const cuando = (s) => {
    if (!s) return '';
    const d = new Date(s.replace(' ', 'T'));
    if (isNaN(d)) return s;
    let h = d.getHours(); const am = h < 12 ? 'am' : 'pm'; h = h % 12 || 12;
    return `${d.getDate()} ${MES[d.getMonth()]} · ${h}:${String(d.getMinutes()).padStart(2, '0')} ${am}`;
  };
  const ini = (n) => (n || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((x) => x[0]).join('').toUpperCase();
  const TIPOS = ['Proveedor', 'Cliente', 'Banco', 'Otro'];
  const css = document.createElement('style');
  css.textContent = `.sct-rem{display:inline-flex;width:30px;height:30px;border-radius:50%;background:#e7f3f0;color:#0f6e5d;font-weight:700;font-size:12px;align-items:center;justify-content:center;margin-right:8px;vertical-align:middle}
  .sct-est{font-size:12px;padding:2px 8px;border-radius:10px;background:#eef0f2;color:#555;white-space:nowrap}.sct-est.v{background:#e3f5ec;color:#16794a}
  .sct-menu{position:relative;display:inline-block}.sct-menu .pop{position:absolute;right:0;top:100%;z-index:50;background:#fff;border:1px solid #dde2e6;border-radius:8px;box-shadow:0 6px 20px rgba(0,0,0,.12);min-width:260px;padding:6px;display:none}
  .sct-menu.abierto .pop{display:block}.sct-menu .pop a{display:block;padding:8px 10px;border-radius:6px;color:inherit;text-decoration:none}.sct-menu .pop a:hover{background:#f2f6f5}
  .sct-env{font-size:12px;color:#555;line-height:1.5}`;
  document.head.appendChild(css);

  function desplegable(btnHtml, items) {
    return `<span class="sct-menu"><button class="btn sec" type="button" data-sctm>${btnHtml} ▾</button><div class="pop">${items}</div></span>`;
  }
  document.addEventListener('click', (ev) => {
    const b = ev.target.closest && ev.target.closest('[data-sctm]');
    document.querySelectorAll('.sct-menu.abierto').forEach((m) => { if (!b || m !== b.parentNode) m.classList.remove('abierto'); });
    if (b) b.parentNode.classList.toggle('abierto');
  });

  async function talleres() {
    const r = await api('ejercicios');
    return (r.ejercicios || r || []).filter((x) => !/\(desactivada\)/.test(x.titulo || '') && !x.desactivada);
  }

  function estado(p) {
    if (!p.envios.length) return '<span class="sct-est">Sin enviar</span>';
    const ent = p.envios.filter((e) => e.entregado);
    if (!ent.length) return `<span class="sct-est">Programado · ${p.envios.length} grupo${p.envios.length > 1 ? 's' : ''}</span>`;
    const t = ent.reduce((a, e) => a + e.total, 0), l = ent.reduce((a, e) => a + e.leidos, 0);
    return `<span class="sct-est v">Entregado · ${l} de ${t} lo abrieron</span>${ent.length < p.envios.length ? ` <span class="sct-est">${p.envios.length - ent.length} grupo(s) programado</span>` : ''}`;
  }

  async function pagina(xid) {
    if (!instr()) { location.hash = '#/correo'; return; }
    const [D, Ts] = await Promise.all([api(`sencillo/taller/${xid}/correos`), talleres().catch(() => [])]);
    const otros = Ts.filter((t) => t.id !== xid).map((t) => `<a href="#/correostaller/${t.id}">${esc(t.titulo)}</a>`).join('');
    marco('Correos del taller', `<div class="acciones no-imp"><a class="btn gris" href="#/correo">← Bandeja de entrada</a>${otros ? desplegable('Otra empresa de taller', otros) : ''}</div>
      <h1>📬 Correos del taller «${esc(D.titulo)}»</h1>
      <p class="sub">Arme aquí los correos que van a recibir las empresas de este taller. Cada correo llega de parte de un proveedor, cliente o banco (no de usted) en la fecha y hora que usted escoja.</p>
      <div class="tarjeta"><div class="entre"><h3 style="margin:0">Remitentes del taller</h3><button class="btn sec" id="sctrem">+ Agregar remitente</button></div>
        ${D.remitentes.length ? `<div class="tabla-env" style="margin-top:8px"><table><tr><th>Empresa que envía</th><th>NIT</th><th>Correo que verán los aprendices</th><th>Es</th><th></th></tr>
          ${D.remitentes.map((r) => `<tr><td><span class="sct-rem">${esc(ini(r.nombre))}</span>${esc(r.nombre)}</td><td>${esc(r.nit || '')}</td><td>${esc(r.correo || '')}</td><td>${esc(r.tipo || '')}</td>
            <td class="n">${desplegable('⋯', `<a href="#" data-rem-ed="${r.id}">Editar</a><a href="#" data-rem-del="${r.id}">Eliminar</a>`)}</td></tr>`).join('')}</table></div>`
          : '<p class="ayuda">Primero agregue quién envía los correos: el proveedor, el cliente o el banco de esta empresa.</p>'}</div>
      <div class="tarjeta"><div class="entre"><h3 style="margin:0">Correos programados (${D.planes.length})</h3>
        <div class="acciones">${D.planes.length ? '<button class="btn sec" id="sctmov">📅 Mover todas las fechas…</button>' : ''}<button class="btn sec" id="sctnue" ${D.remitentes.length ? '' : 'disabled'}>+ Nuevo correo</button>${D.planes.length ? '<button class="btn" id="sctenv">Enviar a los Grupos Colaborativos</button>' : ''}</div></div>
        ${D.planes.length ? `<div class="tabla-env" style="margin-top:8px"><table><tr><th>Llega el</th><th>De</th><th>Asunto</th><th>Adjunto</th><th>Para</th><th>Estado</th><th></th></tr>
          ${D.planes.map((p) => { const r = D.remitentes.find((x) => x.id === p.rem_id) || {}; return `<tr><td style="white-space:nowrap">${esc(cuando(p.llega))}</td><td>${esc(r.nombre || '?')}</td><td>${esc(p.asunto)}</td>
            <td>${p.archivos.map((a) => '📄 ' + esc(a.nombre)).join('<br>')}</td>
            <td class="sct-env">${p.envios.length ? p.envios.map((e) => `${esc(e.firma)}${e.llega !== p.llega ? ' · ' + esc(cuando(e.llega)) : ''}`).join('<br>') : '<span class="ayuda">—</span>'}</td>
            <td>${estado(p)}</td><td class="n">${desplegable('⋯', `<a href="#" data-pl-ed="${p.id}">Editar</a><a href="#" data-pl-env="${p.id}">Enviar este correo…</a><a href="#" data-pl-del="${p.id}">Eliminar</a>`)}</td></tr>`; }).join('')}</table></div>`
          : '<p class="ayuda">Todavía no hay correos. Con «+ Nuevo correo» escoge el remitente, escribe el mensaje, adjunta la factura o el extracto y pone la fecha y hora de llegada.</p>'}
        <p class="ayuda" style="margin-top:10px">El aprendiz ve el correo en la Bandeja de esta empresa, de parte del remitente, solo cuando llega la fecha y hora. «Mover todas las fechas» corre los correos que todavía no han llegado (por ejemplo, si se cancela una clase).</p></div>`);
    const $q = (s) => document.querySelector(s);
    const otra = () => pagina(xid);
    $q('#sctrem').onclick = () => formRem(xid, null, otra);
    document.querySelectorAll('[data-rem-ed]').forEach((a) => a.onclick = (e) => { e.preventDefault(); formRem(xid, D.remitentes.find((r) => r.id === +a.dataset.remEd), otra); });
    document.querySelectorAll('[data-rem-del]').forEach((a) => a.onclick = (e) => { e.preventDefault(); intenta(async () => { await api('sencillo/remitente/' + a.dataset.remDel, { method: 'DELETE' }); toast('Remitente eliminado'); otra(); }); });
    if ($q('#sctnue')) $q('#sctnue').onclick = () => formPlan(xid, D, null, otra);
    document.querySelectorAll('[data-pl-ed]').forEach((a) => a.onclick = (e) => { e.preventDefault(); formPlan(xid, D, D.planes.find((p) => p.id === +a.dataset.plEd), otra); });
    document.querySelectorAll('[data-pl-del]').forEach((a) => a.onclick = (e) => {
      e.preventDefault();
      modal(`<h2 style="margin-top:0">¿Eliminar este correo?</h2><p>Se quita de la lista y de las bandejas donde todavía no ha llegado. Donde ya llegó, se queda.</p>
        <div class="acciones"><button class="btn gris" onclick="cerrarModal()">Cancelar</button><button class="btn rojo" id="sctdel">Sí, eliminar</button></div>`);
      $q('#sctdel').onclick = () => intenta(async () => { await api('sencillo/plan/' + a.dataset.plDel, { method: 'DELETE' }); cerrarModal(); toast('Correo eliminado'); otra(); });
    });
    document.querySelectorAll('[data-pl-env]').forEach((a) => a.onclick = (e) => { e.preventDefault(); formEnviar(xid, D, [+a.dataset.plEnv], otra); });
    if ($q('#sctenv')) $q('#sctenv').onclick = () => formEnviar(xid, D, null, otra);
    if ($q('#sctmov')) $q('#sctmov').onclick = () => {
      modal(`<h2 style="margin-top:0">📅 Mover todas las fechas</h2><p>Corre los correos de este taller que todavía no han llegado. Use un número negativo para adelantarlos.</p>
        <div class="campo"><label>¿Cuántos días?</label><input id="sctdias" type="number" value="7" style="width:120px"></div>
        <div class="acciones"><button class="btn gris" onclick="cerrarModal()">Cancelar</button><button class="btn" id="sctmok">Mover</button></div>`);
      $q('#sctmok').onclick = () => intenta(async () => { const r = await api(`sencillo/taller/${xid}/mover`, { body: { dias: +$q('#sctdias').value } }); cerrarModal(); toast(`Fechas movidas (${r.n} correo(s) en las bandejas)`); otra(); });
    };
  }

  function formRem(xid, r, listo) {
    r = r || {};
    modal(`<h2 style="margin-top:0">${r.id ? 'Editar' : 'Agregar'} remitente</h2>
      <div class="campo"><label>Empresa que envía</label><input id="srn" value="${esc(r.nombre || '')}" placeholder="Ej.: Distribuidora El Lápiz SAS"></div>
      <div class="campos"><div class="campo"><label>NIT</label><input id="srt" value="${esc(r.nit || '')}" placeholder="900.456.123-1"></div>
        <div class="campo"><label>Es</label><select id="srp">${TIPOS.map((t) => `<option ${t === (r.tipo || 'Proveedor') ? 'selected' : ''}>${t}</option>`).join('')}</select></div></div>
      <div class="campo"><label>Correo que verán los aprendices</label><input id="src" value="${esc(r.correo || '')}" placeholder="ventas@ellapiz.co"></div>
      <div class="acciones"><button class="btn gris" onclick="cerrarModal()">Cancelar</button><button class="btn" id="srok">Guardar</button></div>`);
    document.getElementById('srok').onclick = () => intenta(async () => {
      const v = (i) => document.getElementById(i).value;
      await api(`sencillo/taller/${xid}/remitentes`, { body: { id: r.id || null, nombre: v('srn'), nit: v('srt'), tipo: v('srp'), correo: v('src') } });
      cerrarModal(); toast('Remitente guardado'); listo();
    });
  }

  function formPlan(xid, D, p, listo) {
    p = p || {};
    const def = (() => { const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(7, 0, 0, 0); return d; })();
    const loc = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}T${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    modal(`<h2 style="margin-top:0">${p.id ? 'Editar correo' : 'Nuevo correo del taller'}</h2>
      <div class="campos"><div class="campo"><label>De (remitente)</label><select id="spr">${D.remitentes.map((r) => `<option value="${r.id}" ${r.id === p.rem_id ? 'selected' : ''}>${esc(r.nombre)} · ${esc(r.tipo || '')}</option>`).join('')}</select></div>
        <div class="campo"><label>Llega el (fecha y hora)</label><input id="spl" type="datetime-local" value="${p.llega ? p.llega.slice(0, 16).replace(' ', 'T') : loc(def)}"></div></div>
      <div class="campo"><label>Asunto</label><input id="spa" value="${esc(p.asunto || '')}" placeholder="Ej.: Factura de compra FE-2031"></div>
      <div class="campo"><label>Mensaje</label><textarea id="spc" rows="6" placeholder="Buenos días, adjuntamos la factura…">${esc(p.cuerpo || '')}</textarea></div>
      ${(p.archivos || []).length ? `<div class="campo"><label>Adjuntos (marque para quitar)</label>${p.archivos.map((a) => `<label style="display:block;font-weight:normal"><input type="checkbox" data-quitar="${a.id}" style="width:auto"> 📄 ${esc(a.nombre)}</label>`).join('')}</div>` : ''}
      <div class="campo"><label>Adjuntar factura, orden, extracto… (hasta 10 MB)</label><input type="file" id="spf" multiple></div>
      ${p.id && p.envios && p.envios.length ? '<p class="ayuda">Los cambios también llegan a las copias que ya mandó a los Grupos Colaborativos.</p>' : ''}
      <div class="acciones"><button class="btn gris" onclick="cerrarModal()">Cancelar</button><button class="btn" id="spok">Guardar</button></div>`);
    const c = document.querySelector('#modal .modal-caja'); if (c) c.style.maxWidth = '640px';
    document.getElementById('spok').onclick = () => intenta(async () => {
      const fd = new FormData();
      const v = (i) => document.getElementById(i).value;
      if (p.id) fd.append('id', p.id);
      fd.append('rem_id', v('spr')); fd.append('llega', v('spl')); fd.append('asunto', v('spa')); fd.append('cuerpo', v('spc'));
      document.querySelectorAll('[data-quitar]').forEach((x) => { if (x.checked) fd.append('quitar_arch', x.dataset.quitar); });
      let total = 0;
      [...document.getElementById('spf').files].forEach((a) => { total += a.size; fd.append('archivos', a, a.name); });
      if (total > 10 * 1048576) throw new Error('Los archivos pasan de 10 MB.');
      const r = await fetch(`api/sencillo/taller/${xid}/planes`, { method: 'POST', body: fd, credentials: 'same-origin' });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'No se pudo guardar');
      cerrarModal(); toast('Correo guardado'); listo();
    });
  }

  function formEnviar(xid, D, planes, listo) {
    if (!D.firmas.length) return toast('Este taller no tiene Grupos Colaborativos', true);
    modal(`<h2 style="margin-top:0">Enviar a los Grupos Colaborativos</h2>
      <p>${planes ? 'Este correo' : `Los ${D.planes.length} correos`} llegan a la Bandeja de «${esc(D.titulo)}» de cada grupo que marque, en la fecha programada. Si a un grupo le quiere dar más tiempo, escriba cuántos días después le llegan.</p>
      <div class="tabla-env"><table><tr><th><input type="checkbox" id="sctodos" checked style="width:auto"></th><th>Grupo Colaborativo</th><th>Días después</th></tr>
        ${D.firmas.map((f) => `<tr><td><input type="checkbox" data-f="${f.id}" checked style="width:auto"></td><td>${esc(f.nombre)}</td><td><input type="number" data-d="${f.id}" value="0" style="width:80px"></td></tr>`).join('')}</table></div>
      <p class="ayuda">Si ya se lo había mandado a un grupo, no se repite: se actualiza la fecha.</p>
      <div class="acciones"><button class="btn gris" onclick="cerrarModal()">Cancelar</button><button class="btn" id="sceok">Enviar</button></div>`);
    const t = document.getElementById('sctodos');
    t.onchange = () => document.querySelectorAll('[data-f]').forEach((x) => { x.checked = t.checked; });
    document.getElementById('sceok').onclick = () => intenta(async () => {
      const firmas = [...document.querySelectorAll('[data-f]')].filter((x) => x.checked).map((x) => +x.dataset.f);
      if (!firmas.length) throw new Error('Marque al menos un Grupo Colaborativo');
      const dias = {}; document.querySelectorAll('[data-d]').forEach((x) => { dias[x.dataset.d] = +x.value || 0; });
      const r = await api(`sencillo/taller/${xid}/enviar`, { body: { firmas, dias, planes } });
      cerrarModal(); toast(`Listo: ${r.n} correo(s) programados en las bandejas`); listo();
    });
  }

  RUTAS.correostaller = async (p) => {
    const xid = +(p && p[0]);
    if (xid) return pagina(xid);
    const Ts = await talleres();
    marco('Correos del taller', `<div class="acciones no-imp"><a class="btn gris" href="#/correo">← Bandeja de entrada</a></div><h1>📬 Correos del taller</h1>
      <p class="sub">Escoja la empresa de taller para armar sus correos.</p>
      <div class="tarjeta">${Ts.length ? Ts.map((t) => `<a class="sc-adj" style="display:block" href="#/correostaller/${t.id}">🏢 ${esc(t.titulo)}</a>`).join('') : '<p class="ayuda">No hay empresas de taller activas.</p>'}</div>`);
  };

  // funciona también sin empresa abierta (instructor en su Inicio)
  if (typeof ruta === 'function') {
    const rutaAntes = ruta;
    ruta = async function () {
      const p = location.hash.replace(/^#\/?/, '').split('/');
      if (p[0] === 'correostaller' && S.estado && S.estado.usuario && !S.estado.empresa) {
        try { await RUTAS.correostaller(p.slice(1)); } catch (e) { marco('Error', `<div class="aviso mal">${esc(e.message)}</div>`); }
        window.scrollTo(0, 0);
        return;
      }
      return rutaAntes();
    };
  }

  // botón «Correos del taller ▾» en la Bandeja del instructor y «📬 Correos» en cada práctica de «Empresas de taller»
  const marcoAntes = marco;
  marco = function (titulo) {
    const r = marcoAntes.apply(this, arguments);
    try {
      if (!instr()) return r;
      const h = location.hash;
      if (/^#\/correo(\/enviados)?$/.test(h)) {
        const acc = document.querySelector('#vista .acciones, main .acciones, .acciones');
        if (acc && !acc.querySelector('[data-sctb]')) {
          const s = document.createElement('span');
          s.dataset.sctb = '1';
          s.innerHTML = desplegable('📬 Correos del taller', '<span class="ayuda" style="padding:8px;display:block">Cargando…</span>');
          acc.prepend(s);
          talleres().then((Ts) => { s.querySelector('.pop').innerHTML = Ts.length ? Ts.map((t) => `<a href="#/correostaller/${t.id}">${esc(t.titulo)}</a>`).join('') : '<span class="ayuda" style="padding:8px;display:block">No hay empresas de taller activas</span>'; }).catch(() => {});
        }
      }
    } catch (e) { console.error('correos taller', e); }
    return r;
  };
  if (typeof RUTAS.ejercicios === 'function') {
    const ejAntes = RUTAS.ejercicios;
    RUTAS.ejercicios = async (p) => {
      const r = await ejAntes(p);
      try {
        if (instr()) {
          const vistos = new Set();
          document.querySelectorAll('[data-actp]').forEach((b) => {
            const id = b.dataset.actp;
            if (vistos.has(id)) return; vistos.add(id);
            const a = document.createElement('a');
            a.className = 'btn sec peq'; a.href = '#/correostaller/' + id; a.textContent = '📬 Correos del taller'; a.style.marginLeft = '6px';
            b.after(a);
          });
        }
      } catch (e) { console.error(e); }
      return r;
    };
  }
})();

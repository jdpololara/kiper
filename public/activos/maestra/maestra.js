/* «Mi espacio de instructor» (2026-12-07): una pantalla suya, aparte de los Grupos Colaborativos.
   Selector arriba con SOLO las empresas de taller. Lo que deja en cada una alimenta a todos los aprendices y es la solución. */
(function () {
  const esInstr = () => !!(S && S.estado && S.estado.usuario && S.estado.usuario.role === 'instructor' && !S.estado.corrige);
  const enEspacio = () => esInstr() && S.estado.practica && S.estado.practica.es_base && !S.estado.practica.viendo;
  let lista = null, t0 = 0;
  async function maestras(forzar) {
    if (!forzar && lista && Date.now() - t0 < 60000) return lista;
    lista = (await api('maestras')).maestras; t0 = Date.now();
    return lista;
  }
  async function entrar(xid) {
    await api('maestras/' + xid + '/entrar', { body: {} });
    lista = null;
    history.replaceState(null, '', '#/');
    await iniciar();
  }
  async function salir() {
    try { await api('practica/salir', { body: {} }); } catch (e) { /* sigue */ }
    history.replaceState(null, '', '#/');
    await iniciar();
  }
  window.entrarMaestra = (xid) => intenta(() => entrar(xid));
  window.salirEspacio = () => intenta(salir);

  RUTAS.maestras = async () => {
    const l = await maestras(true);
    const porFicha = {};
    l.forEach((m) => { (porFicha[m.ficha || 'Sin ficha'] = porFicha[m.ficha || 'Sin ficha'] || []).push(m); });
    const fila = (m) => `<tr class="clic" onclick="entrarMaestra(${m.id})"><td><b>${esc(m.titulo)}</b><br><span class="ayuda">corte ${esc(m.hasta)} · ${m.abierta ? 'abierta a los aprendices' : 'cerrada a los aprendices'}</span></td>
      <td>${m.tiene ? `${m.terceros} contactos · ${m.productos} productos · ${m.documentos} documentos` : '<span class="ayuda">vacía: entre y cárguela</span>'}</td>
      <td>${m.es_clave ? '<span class="etq v">Es la solución</span>' : m.otra_clave ? '<span class="etq">Usa otra clave</span>' : '<span class="ayuda">—</span>'}</td>
      <td style="white-space:nowrap"><button class="btn peq">Entrar</button>${m.tiene && !m.es_clave ? ` <button class="btn gris peq" data-mcl="${m.id}">Usar como solución</button>` : ''}</td></tr>`;
    marco('Mi espacio de instructor', `<h1>Mi espacio de instructor</h1>
      <p class="sub">Su propia empresa por cada empresa de taller, aparte de los Grupos Colaborativos. No tiene que entrar a ningún grupo.</p>
      <div class="tarjeta"><ol style="margin:0 0 0 18px;padding:0">
        <li><b>Alimenta a todos:</b> los contactos, productos con inventario inicial, bancos y saldos iniciales que deje aquí son con lo que empiezan TODOS los aprendices (los que no han registrado nada se actualizan solos).</li>
        <li><b>Es la solución:</b> los documentos que registre aquí son la clave contra la que se revisa a cada aprendiz.</li>
        <li>Cambie de empresa de taller con el selector de arriba. Para volver a su Inicio: «Salir de mi espacio».</li></ol></div>
      ${Object.keys(porFicha).map((f) => `<h2>${esc(f)}</h2><div class="tabla-env"><table><tr><th>Empresa de taller</th><th>Lo que tiene</th><th>Solución</th><th></th></tr>${porFicha[f].map(fila).join('')}</table></div>`).join('')
        || '<div class="tarjeta ayuda">Todavía no hay empresas de taller. Créelas en «Empresas de taller».</div>'}`);
    document.querySelectorAll('[data-mcl]').forEach((b) => b.onclick = (ev) => { ev.stopPropagation(); intenta(async () => { await api('maestras/' + b.dataset.mcl + '/clave', { body: {} }); toast('Listo: es la solución'); RUTAS.maestras([]); }); });
  };

  // ---- barra de arriba dentro del espacio: solo empresas de taller
  async function barraEspacio() {
    const barra = document.querySelector('.barra');
    if (!barra || barra.querySelector('#mesp')) return;
    barra.querySelectorAll('#scemp, .sc-apr, #sellibro').forEach((x) => x.remove());
    [...barra.children].forEach((c) => { if (c.matches('span.chip') && !c.closest('.perfil')) c.remove(); });
    const w = document.createElement('div');
    w.id = 'mesp';
    w.style.cssText = 'display:flex;flex-wrap:wrap;gap:8px;align-items:center';
    w.innerHTML = `<span style="background:#39A900;color:#fff;border-radius:999px;padding:3px 10px;font-size:13px;font-weight:700">Mi espacio de instructor</span>
      <select id="mespsel" style="width:auto;max-width:340px" title="Empresas de taller"><option>${esc(S.estado.practica.titulo)}</option></select>
      <button class="btn gris peq" onclick="salirEspacio()">Salir de mi espacio</button>`;
    const tit = barra.querySelector('.titulo');
    if (tit) tit.after(w); else barra.prepend(w);
    const l = await maestras();
    const sel = w.querySelector('#mespsel');
    const fichas = [...new Set(l.map((m) => m.ficha || 'Sin ficha'))];
    sel.innerHTML = fichas.map((f) => `<optgroup label="${esc(f)}">${l.filter((m) => (m.ficha || 'Sin ficha') === f).map((m) => `<option value="${m.id}" ${m.id === S.estado.practica.id ? 'selected' : ''}>${esc(m.titulo)}</option>`).join('')}</optgroup>`).join('')
      + '<optgroup label="—"><option value="lista">📋 Ver todas</option></optgroup>';
    sel.onchange = () => { if (sel.value === 'lista') { location.hash = '#/maestras'; return; } intenta(() => entrar(+sel.value)); };
  }
  function aviso() {
    const v = document.getElementById('vista');
    if (!v || v.querySelector('.m-aviso')) return;
    v.querySelectorAll(':scope > .aviso').forEach((a) => { if (/práctica|Práctica/.test(a.textContent) && a.querySelector('#bpsal')) a.remove(); });
    const d = document.createElement('div');
    d.className = 'aviso m-aviso';
    d.style.cssText = 'border-color:#39A900;background:#EEF6E8;color:#1b2530';
    d.innerHTML = `Está en <b>su empresa «${esc(S.estado.practica.titulo)}»</b>. Lo que deje aquí (contactos, productos, inventario inicial, bancos) es con lo que empiezan los aprendices; lo que registre es la solución.`;
    v.prepend(d);
  }
  function enlaceMenu() {
    const nav = document.querySelector('nav.nav');
    if (!nav || nav.querySelector('.m-esp')) return;
    const a = document.createElement('a');
    a.href = '#/maestras'; a.className = 'm-esp'; a.dataset.h = 'maestras';
    a.innerHTML = '<span class="nt">🧑‍🏫 Mi espacio de instructor</span>';
    a.style.cssText = 'font-weight:700';
    nav.prepend(a);
  }
  new MutationObserver(() => {
    try {
      if (!esInstr()) return;
      enlaceMenu();
      if (enEspacio()) { barraEspacio(); aviso(); }
    } catch (e) { /* nada */ }
  }).observe(document.documentElement, { childList: true, subtree: true });
})();

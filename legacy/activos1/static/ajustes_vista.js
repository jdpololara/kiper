/* ajustes_vista.js · Taller Activos I (2026-12-07)
   1) El menú «+» (y los demás de la barra superior) se abre debajo del botón que lo abrió.
   2) Barra superior: nada se sale de la pantalla (computador y celular).
   3) Nombres largos: se parten en renglones en lugar de salirse de su caja.
   Solo CSS y posición; no cambia datos ni rutas. */
(function () {
  if (window.__ajustesVista) return; window.__ajustesVista = 1;

  const css = `
  /* ---- Barra superior ---- */
  .barra{min-width:0}
  .barra > *{min-width:0}
  #scbar{min-width:0;flex:0 1 auto}
  #scbar .sc-bus{flex:0 1 300px;min-width:0}
  #scbar .sc-bus input{width:100% !important;max-width:none !important;min-width:0}
  #scbar .sc-ib{flex:0 0 36px}
  #scbar .sc-cta{flex:0 1 auto;min-width:0}
  .perfil-btn{min-width:0;flex-shrink:1}
  .pnom{min-width:0}
  @media (max-width:1200px){ .pnom{max-width:120px} #scbar .sc-cta{max-width:200px} #scbar .sc-bus{flex-basis:220px} }
  @media (max-width:1200px){ body.av-chip #scbar .sc-cta{display:none} }
  @media (max-width:1100px){ .pnom,.perfil-btn .chev{display:none} .perfil-btn{padding:2px;border:0} }
  @media (max-width:760px){
    .barra{gap:6px;padding:8px 8px}
    #scbar{flex:1 1 auto;margin-right:0;gap:4px}
    #scbar .sc-bus{flex:1 1 auto}
    #scbar .sc-bus input{padding-left:30px !important}
    #scbar .sc-ib{flex:0 0 34px;width:34px;height:34px}
    body.av-chip #scbar .sc-cta{display:none}
    #crempsel{flex:0 1 auto;min-width:0;max-width:34vw;overflow:hidden}
    .perfil-btn{flex:0 0 auto}
  }
  @media (max-width:420px){ #crempsel{max-width:28vw} }

  /* ---- Contenido: los nombres no se salen de su caja ---- */
  #vista, .contenido{min-width:0;overflow-wrap:anywhere}
  .contenido .card, .contenido section, .ei-caja{min-width:0}
  [class*="cols"] > *, [class*="grid"] > *{min-width:0}
  h1, h2, h3, .titulo-pag, .sub, .ayuda{overflow-wrap:anywhere}
  .tabla-env, .tabla-wrap{max-width:100%;overflow-x:auto}
  .ei-cols{grid-template-columns:minmax(0,1fr) 290px}
  @media (max-width:1150px){ .ei-cols{grid-template-columns:minmax(0,1fr)} }
  td, th{overflow-wrap:normal}
  td b, td strong, .chip, .etq{overflow-wrap:anywhere}
  .ei-nom{white-space:normal !important;max-width:none !important;overflow-wrap:anywhere}
  .sc-mas2{min-width:270px}
  .sc-pop2 .it{white-space:normal}
  `;
  const st = document.createElement('style'); st.id = 'ajustes-vista'; st.textContent = css;
  document.head.appendChild(st);

  // ---- Menús de la barra: debajo de su botón ----
  let ultimo = null;
  document.addEventListener('click', (ev) => {
    const b = ev.target.closest && ev.target.closest('#scbar button');
    if (!b) return;
    ultimo = b;
    setTimeout(() => document.querySelectorAll('#scbar > .sc-pop2').forEach(ubicar), 0);
  }, true);

  function ubicar(pop) {
    if (!pop || !ultimo) return;
    if (window.innerWidth <= 760) { pop.style.left = ''; pop.style.right = ''; return; }
    const bar = document.getElementById('scbar'); if (!bar || pop.parentElement !== bar) return;
    if (pop.classList.contains('sc-busres')) return;            // resultados de búsqueda: ya van bajo el buscador
    pop.style.right = 'auto';
    const br = bar.getBoundingClientRect(), bt = ultimo.getBoundingClientRect();
    let izq = bt.left - br.left;
    pop.style.left = izq + 'px';
    const w = pop.getBoundingClientRect().width, max = document.documentElement.clientWidth - 8;
    if (br.left + izq + w > max) izq = Math.max(8 - br.left, max - w - br.left);
    pop.style.left = izq + 'px';
  }
  function vigilar() {
    const bar = document.getElementById('scbar');
    if (!bar) return setTimeout(vigilar, 500);
    new MutationObserver((ms) => {
      for (const m of ms) for (const n of m.addedNodes)
        if (n.nodeType === 1 && n.classList.contains('sc-pop2')) ubicar(n);
    }).observe(bar, { childList: true });
  }
  vigilar();

  // En el celular, si ya está el selector de empresa de la izquierda, se esconde el repetido.
  function chip() {
    const c = document.getElementById('crempsel');
    document.body.classList.toggle('av-chip', !!(c && c.offsetParent));
  }
  setInterval(chip, 800); window.addEventListener('resize', chip); chip();
})();

/* Herramientas: un solo lugar en el menú para lo administrativo (no contable):
   calculadora, caja de billetes y monedas, arqueos, actas de arqueo y arqueo sorpresa del instructor.
   Se carga de último en index.html: toma el menú ya armado por los demás archivos y mueve esos enlaces. */
'use strict';
(function () {
  ICON.herram = '<path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.4-.6-.6-2.4z"/>';
  ICON.calc = '<rect x="5" y="2" width="14" height="20" rx="2"/><path d="M8 6h8M8 11h.01M12 11h.01M16 11h.01M8 15h.01M12 15h.01M16 15h.01M8 19h.01M12 19h4"/>';
  if (typeof PICON !== 'undefined') PICON.calc = ICON.calc;

  // [ruta (data-h), texto en Herramientas]; el orden es el del menú
  const MOVER = [
    ['pos/cajon', 'Caja de billetes y monedas'],
    ['arqueo', 'Arqueo de caja'],
    ['arqueos', null],              // «Arqueos con supervisor» / «Arqueos de caja (supervisor)»: se deja el texto
    ['actas', 'Repositorio de actas'],
    ['arqueo_instr', 'Arqueo sorpresa de caja'],
  ];
  const chev = '<svg class="chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 9l6 6 6-6"/></svg>';
  const reEsc = (s) => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');

  const menuSinHerr = menu;
  menu = function () {
    let h = menuSinHerr();
    if (!S.estado || !S.estado.usuario) return h;
    const items = [`<a href="#" data-calc="1" class="nsub-a"><span class="nt">Calculadora</span></a>`];
    const ya = {};
    for (const [r, txt] of MOVER) {
      const re = new RegExp(`<a href="#/${reEsc(r)}" data-h="${reEsc(r)}"[^>]*>[\\s\\S]*?<\\/a>`, 'g');
      let m, primero = null;
      while ((m = re.exec(h))) if (!primero) primero = m[0];
      if (primero) h = h.replace(re, '');
      let a = primero;
      // la caja de billetes (solo Activos I) vive en el POS; aquí también queda a la mano
      if (!a && r === 'pos/cajon' && (window.TALLER !== "activos2") && S.estado.empresa && puede('pos') && typeof htmlCajon === 'function') a = `<a href="#/pos/cajon" data-h="pos/cajon"><span class="nt">${txt}</span></a>`;
      if (!a || ya[r]) continue;
      ya[r] = 1;
      a = a.replace(/<svg[\s\S]*?<\/svg>/g, '').replace(/class="[^"]*"/, '').replace(/^<a /, '<a class="nsub-a" ');
      if (txt) a = a.replace(/<span class="nt">[\s\S]*?<\/span>/, `<span class="nt">${txt}</span>`);
      items.push(a);
    }
    // si el Aula Contable quedó vacía (p. ej. un supervisor invitado), se quita
    h = h.replace(/<div class="naula ngrp[^"]*" data-g="aula"><button[\s\S]*?<\/button><div class="nsub"><\/div><\/div>/, '');
    const grupo = `<div class="ngrp nherr" data-g="herramientas"><button type="button" class="ncab">${ic('herram')}<span class="nt">Herramientas</span>${chev}</button><div class="nsub">${items.join('')}</div></div>`;
    const i = h.search(/<div class="naula ngrp/);
    if (i >= 0) return h.slice(0, i) + grupo + h.slice(i);
    const j = h.search(/<a href="#\/unirme"/);
    if (j >= 0) return h.slice(0, j) + grupo + h.slice(j);
    return h + grupo;
  };

  // en el POS (menú propio) también se puede abrir la calculadora
  if (typeof menuPOS === 'function') {
    const menuPOSSinHerr = menuPOS;
    menuPOS = function (act) {
      return menuPOSSinHerr(act).replace('<div class="nsep"></div>', `<a href="#" data-calc="1" title="Calculadora">${pic('calc')}<span class="nt">Calculadora</span></a><div class="nsep"></div>`);
    };
  }

  // abrir / cerrar la calculadora desde el menú (la ventana queda abierta al cambiar de página)
  document.addEventListener('click', (ev) => {
    const a = ev.target.closest && ev.target.closest('[data-calc]');
    if (!a) return;
    ev.preventDefault();
    const b = document.getElementById('calc-abrir');
    if (b) b.click();
    const lat = document.getElementById('lat'); if (lat) lat.classList.remove('abierto');
  });

  // estilos: la calculadora ya no tiene botón flotante (se abre desde Herramientas)
  const css = document.createElement('style');
  css.id = 'css-herramientas';
  css.textContent = `
.calc-abrir{display:none!important}
.calc{position:fixed;right:18px;bottom:18px;z-index:901;width:290px;background:#fff;border:1px solid var(--borde,#dde3e8);border-radius:16px;box-shadow:0 12px 34px rgba(0,0,0,.22);padding:10px 12px 12px}
.calc-barra{display:flex;align-items:center;cursor:move;user-select:none;margin-bottom:6px}
.calc-barra .spacer{flex:1}
.calc-x{border:none;background:none;font-size:1rem;cursor:pointer;padding:2px 6px}
.calc-hist{font-size:.78rem;color:var(--suave,#5f6f7e);text-align:right}
.calc-pantalla{width:100%;font-size:1.25rem;text-align:right;padding:8px 10px;border-radius:10px;box-sizing:border-box;border:1px solid var(--borde,#dde3e8)}
.calc-res{text-align:right;font-weight:700;color:var(--verde-o,#0f6a62);min-height:1.4em;margin:4px 2px 8px}
.calc-teclas{display:grid;grid-template-columns:repeat(4,1fr);gap:6px}
.calc-teclas button{display:flex;justify-content:center;align-items:center;padding:10px 0;font-size:1.05rem;border-radius:10px;border:1px solid var(--borde,#dde3e8);background:#fff;cursor:pointer}
.calc-teclas button.op{background:var(--verde-c,#e6f4f2);color:var(--verde-o,#0f6a62);font-weight:700}
.calc-teclas button.borrar{color:#b3261e}
.calc-teclas button.igual{grid-column:span 4;background:var(--verde,#178a80);color:#fff;font-weight:700}
.calc-usar{width:100%;margin-top:8px;font-size:.85rem;border:1px solid var(--verde,#178a80);background:var(--verde-c,#e6f4f2);color:var(--verde-o,#0f6a62);border-radius:8px;padding:7px;cursor:pointer}
.calc-nota{font-size:.72rem;color:var(--suave,#5f6f7e);margin:6px 0 0}
@media (max-width:640px){.calc{right:8px;left:8px;width:auto}}
@media print{.calc{display:none!important}}
body.imprimiendo .calc,body.imp-zona .calc{display:none!important}
`;
  document.head.appendChild(css);
}());

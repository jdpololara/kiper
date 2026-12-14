/* Herramientas: apartado del menú para lo que no es propio del taller contable (por ahora, la calculadora).
   Se carga de último en index.html. */
'use strict';
(function () {
  ICO.calc = '<rect x="5" y="2" width="14" height="20" rx="2"/><path d="M8 6h8M8 11h.01M12 11h.01M16 11h.01M8 15h.01M12 15h.01M16 15h.01M8 19h.01M12 19h4"/>';
  const rnSinHerr = renderNav;
  renderNav = function () {
    rnSinHerr();
    const nav = $('#nav');
    if (!nav || !S.user || nav.querySelector('[data-calc]')) return;
    const html = `<div class="nav-sep">Herramientas</div><a href="javascript:void(0)" data-calc="1">${ico('calc')}<span>Calculadora</span></a>`;
    const sep = [...nav.querySelectorAll('.nav-sep')].find((x) => /Mi cuenta/.test(x.textContent));
    if (sep) sep.insertAdjacentHTML('beforebegin', html); else nav.insertAdjacentHTML('beforeend', html);
  };
  document.addEventListener('click', (ev) => {
    const a = ev.target.closest && ev.target.closest('[data-calc]');
    if (!a || a.dataset.aula) return; // el enlace del menú Aula (aula.js) ya abre la calculadora; abrirla aquí otra vez la cerraba
    ev.preventDefault();
    const b = document.getElementById('calc-abrir');
    if (b) b.click();
    if (typeof cerrarMenu === 'function') cerrarMenu();
  });
  const css = document.createElement('style');
  css.textContent = '.calc-abrir{display:none!important}.calc{bottom:18px}';
  document.head.appendChild(css);
  if (S.user) renderNav();
}());

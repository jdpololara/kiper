/* Enlace «Mis talleres» para volver al Portal de talleres (kiper.pythonanywhere.com/portal).
   Va en Costos, Activos I y Activos II; se carga de último en index.html.
   2026-11-29: solo el instructor ve «Mis talleres»; el aprendiz se queda en su taller. */
'use strict';
(function () {
  const IC = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" class="pf-ic"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg>';
  const esInstrP = () => { try { const u = (S.estado && S.estado.usuario) || S.user; return !!u && u.role === 'instructor'; } catch (e) { return false; } };
  const destino = () => (document.querySelector('base') ? document.querySelector('base').getAttribute('href') : '/').replace(/\/?$/, '/') + 'ir_portal';
  // Activos I y II: menú de perfil (arriba a la derecha), de primero
  if (typeof perfilBtn === 'function') {
    const sinPortal = perfilBtn;
    perfilBtn = function () {
      const h = sinPortal.apply(this, arguments);
      if (!esInstrP()) return h;
      const i = h.indexOf('</div></div>', h.indexOf('class="pcab"'));
      if (i < 0) return h;
      return h.slice(0, i + 12) + `<a href="${destino()}" data-portal="1">${IC}Mis talleres (cambiar de taller)</a>` + h.slice(i + 12);
    };
  }
  // Costos II: menú lateral, sección «Mi cuenta»
  if (typeof renderNav === 'function') {
    const sinPortal = renderNav;
    renderNav = function () {
      sinPortal.apply(this, arguments);
      const nav = document.getElementById('nav');
      if (!nav || typeof S === 'undefined' || !S.user || !esInstrP() || nav.querySelector('[data-portal]')) return;
      const c = nav.querySelector('a[href="#/cuenta"]');
      const a = document.createElement('a');
      a.href = destino(); a.dataset.portal = '1';
      a.innerHTML = IC.replace('class="pf-ic"', 'class="ico"') + '<span>Mis talleres</span>';
      if (c) c.before(a); else nav.appendChild(a);
    };
    if (typeof S !== 'undefined' && S.user) renderNav();
  }
  const css = document.createElement('style');
  css.textContent = '[data-portal] svg{flex:none}';
  document.head.appendChild(css);
}());

/* Calculadora emergente: botón flotante 🧮 en todas las páginas.
   Se puede usar con el ratón o el teclado, y el resultado se puede pasar a la última casilla usada. */
'use strict';
(function () {
  let ultimaCasilla = null;
  document.addEventListener('focusin', (e) => {
    const t = e.target;
    if (t && t.matches && t.matches('input.num, input[data-manual], input[inputmode]') && !t.closest('#calc')) ultimaCasilla = t;
  });

  const fmt = (x) => {
    if (!isFinite(x)) return 'Error';
    const r = Math.round(x * 1e6) / 1e6;
    return r.toLocaleString('es-CO', { maximumFractionDigits: 6 });
  };
  // "1.234,5" o "1234.5" → número; la expresión solo admite números y + − × ÷ ( ) %
  function evaluar(expr) {
    let t = expr.replace(/×/g, '*').replace(/÷/g, '/').replace(/−/g, '-').replace(/\s/g, '');
    t = t.replace(/\d[\d.,]*/g, (n) => {
      if (n.includes(',')) return n.replace(/\./g, '').replace(',', '.');
      if ((n.match(/\./g) || []).length > 1 || /^\d{1,3}\.\d{3}$/.test(n)) return n.replace(/\./g, '');
      return n;
    });
    t = t.replace(/(\d+(?:\.\d+)?)%/g, '($1/100)');
    if (!/^[0-9+\-*/().]*$/.test(t) || !t) throw new Error('expr');
    // eslint-disable-next-line no-new-func
    return Function('"use strict";return (' + t + ')')();
  }

  const teclas = [['C', 'borrar'], ['⌫', 'atras'], ['%', '%'], ['÷', '÷'], ['7', '7'], ['8', '8'], ['9', '9'], ['×', '×'], ['4', '4'], ['5', '5'], ['6', '6'], ['−', '−'],
    ['1', '1'], ['2', '2'], ['3', '3'], ['+', '+'], ['(', '('], ['0', '0'], [',', ','], [')', ')']];

  function crear() {
    const box = document.createElement('div');
    box.id = 'calc'; box.className = 'calc no-imprimir'; box.hidden = true;
    box.innerHTML = `
      <div class="calc-barra" id="calc-barra"><b>🧮 Calculadora</b><span class="spacer"></span><button class="calc-x" id="calc-cerrar" title="Cerrar">✕</button></div>
      <div class="calc-hist" id="calc-hist"></div>
      <input class="calc-pantalla" id="calc-pantalla" autocomplete="off" inputmode="decimal" placeholder="Ej. 3.250.000 / 12.500">
      <div class="calc-res" id="calc-res">&nbsp;</div>
      <div class="calc-teclas">${teclas.map(([t, v]) => `<button type="button" data-k="${v}" class="${/[÷×−+%]/.test(t) ? 'op' : ''}${v === 'borrar' ? ' borrar' : ''}">${t}</button>`).join('')}
        <button type="button" data-k="=" class="igual">=</button></div>
      <button type="button" class="calc-usar" id="calc-usar">↙ Escribir el resultado en la casilla</button>
      <p class="calc-nota">Use el punto para miles y la coma para decimales, como en la plataforma. También sirve el teclado: Enter calcula y Esc cierra.</p>`;
    document.body.appendChild(box);
    const btn = document.createElement('button');
    btn.id = 'calc-abrir'; btn.className = 'calc-abrir no-imprimir'; btn.title = 'Calculadora'; btn.innerHTML = '🧮<span> Calculadora</span>';
    document.body.appendChild(btn);

    const pant = box.querySelector('#calc-pantalla'), res = box.querySelector('#calc-res'), hist = box.querySelector('#calc-hist');
    let ultimo = null;
    const historial = [];
    const vista = () => {
      try { const v = evaluar(pant.value); res.textContent = '= ' + fmt(v); ultimo = v; } catch (e) { res.innerHTML = '&nbsp;'; ultimo = null; }
    };
    const igual = () => {
      vista();
      if (ultimo === null) { res.textContent = 'Revise la operación'; return; }
      historial.unshift(`${pant.value} = <b>${fmt(ultimo)}</b>`); historial.length = Math.min(historial.length, 4);
      hist.innerHTML = historial.map((h) => `<div>${h}</div>`).join('');
      pant.value = fmt(ultimo); vista();
    };
    box.querySelector('.calc-teclas').addEventListener('click', (e) => {
      const k = e.target.dataset && e.target.dataset.k;
      if (!k) return;
      if (k === 'borrar') pant.value = '';
      else if (k === 'atras') pant.value = pant.value.slice(0, -1);
      else if (k === '=') return igual();
      else pant.value += k;
      vista(); pant.focus();
    });
    pant.addEventListener('input', vista);
    pant.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === '=') { e.preventDefault(); igual(); }
      if (e.key === 'Escape') cerrar();
    });
    const abrir = () => { box.hidden = false; btn.classList.add('activo'); pant.focus(); };
    const cerrar = () => { box.hidden = true; btn.classList.remove('activo'); };
    btn.onclick = () => (box.hidden ? abrir() : cerrar());
    box.querySelector('#calc-cerrar').onclick = cerrar;
    box.querySelector('#calc-usar').onclick = () => {
      vista();
      if (ultimo === null) { res.textContent = 'Primero haga una operación'; return; }
      if (!ultimaCasilla || !document.body.contains(ultimaCasilla) || ultimaCasilla.disabled) { res.textContent = 'Haga clic primero en la casilla donde va el resultado'; return; }
      ultimaCasilla.value = fmt(Math.round(ultimo * 100) / 100);
      ultimaCasilla.dispatchEvent(new Event('input', { bubbles: true }));
      ultimaCasilla.focus();
    };
    // mover la ventana arrastrando la barra
    const barra = box.querySelector('#calc-barra');
    barra.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button')) return;
      const r = box.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top;
      const mover = (ev) => {
        box.style.left = Math.max(0, Math.min(window.innerWidth - r.width, ev.clientX - dx)) + 'px';
        box.style.top = Math.max(0, Math.min(window.innerHeight - 60, ev.clientY - dy)) + 'px';
        box.style.right = 'auto'; box.style.bottom = 'auto';
      };
      const soltar = () => { document.removeEventListener('pointermove', mover); document.removeEventListener('pointerup', soltar); };
      document.addEventListener('pointermove', mover); document.addEventListener('pointerup', soltar);
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', crear); else crear();
  if (typeof window !== 'undefined') window.evaluarCalc = evaluar;
}());

/* v12.7 · Sesiones claras: cada sesión dice qué ejercicio es, de dónde salen los datos
   y por qué a veces vuelve al paso 1. Solo cambia lo que se ve; no toca los datos. */
(function () {
  const EJ = {
    fabrica: {
      num: 1, nombre: 'Mi Fábrica', ses: '1, 2 y 3',
      datos: 'La tarjeta de datos de su empresa: producción, operarios, salario, precio, materiales y CIF.',
      porque: 'Es el primer ejercicio. Aquí se ordenan los datos que después usan los demás ejercicios.',
    },
    mes1: {
      num: 2, nombre: 'Costos por procesos · mes 1', ses: '4, 5, 6, 8 y 9',
      datos: 'Los pasos 1 y 2 ya vienen llenos con lo que hicieron en Mi Fábrica: unidades iniciadas y en proceso (Avance 3) y costos de cada departamento (Avance 2). En la panadería este mes es abril.',
      porque: 'Sigue a Mi Fábrica: en la sesión 4 se empieza en el paso 3 (producción equivalente). En la sesión 7 se pasa un momento al mes 2 y en las sesiones 8 (asientos) y 9 (estado de costos) se vuelve aquí.',
    },
    mes2: {
      num: 3, nombre: 'Costos por procesos · mes 2 con inventario inicial', ses: '7',
      datos: 'Lo que quedó en proceso al final del mes 1 ya viene cargado como inventario inicial (unidades y costos). Ustedes escriben las unidades que se inician, las que quedan en proceso y los costos del mes 2. En la panadería es mayo: entran los 500 panes que quedaron fermentando en abril.',
      porque: 'Vuelve al paso 1 «Datos y departamentos» porque es OTRO MES, y cada mes es un ejercicio aparte. El mes 1 no se borra: sigue guardado y en la sesión 8 se regresa a él.',
    },
    estandar: {
      num: 4, nombre: 'Costo estándar', ses: '10, 11 y 12',
      datos: 'La hoja estándar se arma con la tarjeta de Mi Fábrica (producción normal, operarios y materiales). La producción real del mes la da el enunciado.',
      porque: 'Es otro método de costos, por eso empieza en su propio paso 1.',
    },
    abc: {
      num: 5, nombre: 'Costeo ABC del servicio', ses: '13 y 14',
      datos: 'Los recursos del servicio de la empresa (salarios, arriendo, transporte) y las actividades que los consumen.',
      porque: 'Es otro método aplicado al servicio, por eso empieza en su propio paso 1.',
    },
  };
  window.EJERCICIOS_CURSO = EJ;
  const css = document.createElement('style');
  css.textContent = `
    .ses-ejercicio { flex-basis: 100%; border-top: 1px dashed var(--borde); padding-top: 6px; margin-top: 2px; }
    .ses-ejercicio.cambio { background: #fff7e6; border: 1px solid #f0c36d; border-radius: 10px; padding: 8px 10px; }
    .ses-ejercicio .chip.naranja { background: #f59e0b; color: #fff; }
    .ses-detalle p { margin: 6px 0; font-size: .92rem; }
    .ses-mapa { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
    .ses-ej { display: inline-flex; flex-direction: column; border: 1px solid var(--borde); border-radius: 10px; padding: 4px 10px; font-size: .82rem; background: #fff; }
    .ses-ej b { color: var(--verde-osc); }
    .ses-ej small { color: #6b7280; }
    .ses-ej.actual { border-color: var(--verde); background: var(--verde-claro); font-weight: 600; }
    .pasos button .ses-tag { font-size: .72rem; opacity: .7; margin-left: 4px; color: inherit; }
    .pasos button.activo .ses-tag { opacity: .9; }
    .ses-chip { display: inline-block; margin-top: 3px; font-size: .78rem; padding: 1px 8px; border-radius: 99px; background: var(--verde-claro); color: var(--verde-osc); }
    .ses-chip.nuevo { background: #fff1d6; color: #8a5300; }
    .ses-explica { background: #f7faf9; border: 1px solid var(--borde); border-radius: 10px; padding: 8px 12px; margin: 0 0 10px; font-size: .92rem; }
    #nav-sesion button small { margin-left: 4px; opacity: .85; color: inherit; font-size: .75rem; }`;
  document.head.appendChild(css);
  const ORDEN = ['fabrica', 'mes1', 'mes2', 'estandar', 'abc'];
  const ej = (ref) => EJ[ref];

  /* Mapa de los 5 ejercicios: cuál va en cada sesión */
  function mapaHTML(refActual) {
    return `<div class="ses-mapa">${ORDEN.map((r) => {
      const x = EJ[r];
      return `<span class="ses-ej ${r === refActual ? 'actual' : ''}" title="${esc(x.nombre)}"><b>${x.num}</b> ${esc(x.nombre.replace('Costos por procesos · ', 'Procesos · '))}<small>${/[,y]/.test(x.ses) ? 'Sesiones' : 'Sesión'} ${x.ses}</small></span>`;
    }).join('')}</div>`;
  }

  /* Barra de sesión dentro del ejercicio: agrega qué ejercicio es y por qué */
  const navOriginal = window.pintarNavSesion;
  window.pintarNavSesion = function () {
    navOriginal();
    const el = $('#nav-sesion');
    if (!el || !EX || !el.innerHTML) return;
    const ref = refDeEjercicio(EX.ex), x = ej(ref);
    if (!x) return;
    const s = sesionDeEjercicio(EX.ex, EX.paso);
    const sig = s && PLAN_CURSO[s.n], ant = s && PLAN_CURSO[s.n - 2];
    const aviso = (y) => {
      if (!y || !y.ref || y.ref === ref) return '';
      if (y.ref === 'final') return ' · muestra final';
      const e2 = ej(y.ref);
      return e2 ? ` · ${(e2.num < x.num ? 'vuelve al' : 'pasa al')} ejercicio ${e2.num}` : '';
    };
    if ($('#ses-sig', el) && aviso(sig)) $('#ses-sig', el).insertAdjacentHTML('beforeend', `<small>${esc(aviso(sig))}</small>`);
    if ($('#ses-ant', el) && aviso(ant)) $('#ses-ant', el).insertAdjacentHTML('beforeend', `<small>${esc(aviso(ant))}</small>`);
    let cambio = false;
    try {
      const k = 'ses_ultimo_ref_' + EX.ex.empresa.id, antes = sessionStorage.getItem(k);
      cambio = !!antes && antes !== ref;
      sessionStorage.setItem(k, ref);
    } catch (e) { /* nada */ }
    el.insertAdjacentHTML('beforeend', `<div class="ses-ejercicio ${cambio ? 'cambio' : ''}">
      <div class="row" style="gap:8px;align-items:center">
        ${cambio ? '<span class="chip naranja">Cambió de ejercicio</span>' : ''}
        <b>Ejercicio ${x.num} de 5 · ${esc(x.nombre)}</b><small class="muted">(${/[,y]/.test(x.ses) ? 'sesiones' : 'sesión'} ${x.ses})</small>
        <span class="spacer"></span><button class="mini" id="ses-mas">${cambio ? 'Ocultar' : '¿Por qué?'}</button></div>
      <div class="ses-detalle" ${cambio ? '' : 'hidden'}>
        <p><b>De dónde salen los datos:</b> ${esc(x.datos)}</p>
        <p><b>Por qué empieza aquí:</b> ${esc(x.porque)}</p>
        ${mapaHTML(ref)}
      </div></div>`);
    const det = $('.ses-detalle', el);
    $('#ses-mas', el).onclick = () => { det.hidden = !det.hidden; $('#ses-mas', el).textContent = det.hidden ? '¿Por qué?' : 'Ocultar'; };
  };

  /* Debajo de cada paso, la sesión en que se trabaja */
  const pasosOriginal = window.renderPasos;
  window.renderPasos = function () {
    pasosOriginal();
    if (!EX) return;
    const ref = refDeEjercicio(EX.ex);
    if (!ej(ref)) return;
    const pasos = (MODULOS[EX.ex.tipo] || {}).pasos || [];
    const iEq = pasos.findIndex((p) => p.id === 'equivalente');
    $$('#pasos [data-paso]').forEach((b) => {
      const i = +b.dataset.paso;
      let txt = '';
      if (ref === 'mes1' && i < iEq) txt = '· viene de Mi Fábrica';
      else { const s = sesionDeEjercicio(EX.ex, i); if (s) txt = '· ses. ' + s.n; }
      if (txt) b.insertAdjacentHTML('beforeend', `<small class="ses-tag">${txt}</small>`);
    });
  };

  /* Plan de clases: el número de ejercicio en cada sesión y el mapa arriba */
  const planOriginal = window.planCursoHTML;
  window.planCursoHTML = function (c) {
    return planOriginal(c).replace('<ol class="sesiones">', `<div class="ses-explica"><b>La ruta tiene 5 ejercicios.</b> Algunas sesiones abren un ejercicio nuevo y por eso los pasos vuelven a empezar en 1. Ejemplo: la sesión 7 abre el mes 2 (otro mes, con inventario inicial) y la sesión 8 regresa al mes 1.${mapaHTML('')}</div><ol class="sesiones">`);
  };
  const bindOriginal = window.bindPlanCurso;
  window.bindPlanCurso = function (el, c) {
    bindOriginal(el, c);
    const pl = $('.plan-curso', el);
    if (!pl) return;
    let previo = null;
    $$('.sesiones > .sesion', pl).forEach((li, i) => {
      const s = PLAN_CURSO[i], x = s && ej(s.ref);
      const sm = $('.txt small', li);
      if (!x || !sm) { previo = s && s.ref; return; }
      const nuevo = previo && previo !== s.ref;
      const pasos = (MODULOS[REF_CURSO[s.ref].tipo] || {}).pasos || [];
      const ip = pasos.findIndex((p) => p.id === s.paso);
      const extra = nuevo ? (EJ[previo] && EJ[previo].num > x.num ? ' · vuelve a este ejercicio' : ' · ejercicio nuevo') : '';
      sm.insertAdjacentHTML('afterend', `<br><span class="ses-chip ${nuevo ? 'nuevo' : ''}">Ejercicio ${x.num}: ${esc(x.nombre)}${ip >= 0 ? ' · paso ' + (ip + 1) : ''}${extra}</span>`);
      previo = s.ref;
    });
  };
})();

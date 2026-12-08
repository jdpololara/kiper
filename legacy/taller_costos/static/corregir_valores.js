/* v12.8 · Revisar y corregir valores (Costos II).
   1. Revisión de los DATOS de un ejercicio de procesos: avisa en palabras sencillas qué dato está mal, qué efecto tiene
      (por ejemplo, por qué el costo de ventas sale casi en cero) y cómo corregirlo. Se ve dentro del ejercicio
      (pasos 2, 6 y 7) para aprendices e instructor, y en la página del instructor.
   2. «Por qué el costo de ventas da este valor»: el cálculo completo con los números del ejercicio.
   3. Página del instructor #/corregir: escoge empresa → ejercicio → aprendiz y ve cada casilla con lo que escribió,
      el valor correcto, cómo se calcula y por qué no coincide; puede corregir la casilla allí mismo y guardar.
   Se carga después de avance.js y revision.js. No cambia ninguna fórmula de calc.js. */
'use strict';

(function () {
  const M = (v) => F.money(v), U = (v) => F.unid(v), P = (v) => F.pct(v);
  const nn = (v) => Costos.n(v);
  const PASO_NOM = ['1 Datos y departamentos', '2 Informe de cantidades', '3 Producción equivalente', '4 Costos y costo unitario', '5 Distribución del costo', '6 Estado de costos', '7 Asientos contables'];

  /* ------------------------------------------------------------ 1. revisión de los datos de procesos */
  function diagProcesos(d, R, oculto) {
    const out = [];
    const deps = d.deptos || [];
    const nom = (i) => (deps[i] && deps[i].nombre ? String(deps[i].nombre).trim() : 'Departamento ' + (i + 1));
    const e = d.estado || {};
    const add = (grave, paso, t, como) => out.push({ grave: grave ? 1 : 0, paso, t, como });
    deps.forEach((p, i) => {
      const k = 'd' + i + '.';
      const tot = R[k + 'total'], IF = R[k + 'if'], perd = R[k + 'perdidas'], term = R[k + 'terminadas'];
      if (i === 0 && !(nn(p.iniciadas) > 0)) add(1, 1, `${nom(i)}: faltan las unidades iniciadas.`, 'En el paso 2 «Informe de cantidades» escriban las unidades que se pusieron en producción en el mes.');
      if (tot > 0 && term < 0) add(1, 1, `${nom(i)}: quedan en proceso y perdidas ${U(IF + perd)} unidades, pero solo había ${U(tot)}.`, `En el paso 2 corrijan «Unidades en proceso al final» (o las perdidas): deben sumar menos de ${U(tot)}.`);
      else if (tot > 0 && term === 0) add(1, 1, `${nom(i)}: no termina ninguna unidad. Las ${U(tot)} unidades que había quedaron en proceso${perd ? ' o perdidas' : ''}.`, `En el paso 2 revisen «Unidades en proceso al final» de ${nom(i)}: escribieron ${U(IF)}. Solo debe quedar una parte en proceso (miren el enunciado o Mi Fábrica, Avance 3).`);
      [['if_pct_mp', 'materia prima'], ['if_pct_mod', 'mano de obra'], ['if_pct_cif', 'CIF']].forEach(([c, t]) => {
        if (!vacio(p[c]) && (nn(p[c]) < 0 || nn(p[c]) > 100)) add(1, 2, `${nom(i)}: el grado de avance de ${t} es ${F.input(p[c])} %; debe estar entre 0 y 100.`, 'En el paso 3 escriban el porcentaje como número de 0 a 100 (50 = 50 %).');
      });
      if (IF > 0 && vacio(p.if_pct_mod)) add(0, 2, `${nom(i)}: falta el grado de avance de mano de obra; el sistema lo toma como 0 %.`, 'En el paso 3 escriban el % de avance de mano de obra (y de CIF si es distinto).');
      if (!(nn(p.mod) > 0)) add(0, 3, `${nom(i)}: la mano de obra del período está en cero.`, 'En el paso 4 escriban la mano de obra del departamento (Mi Fábrica, Avance 2).');
      if (!(nn(p.cif) > 0)) add(0, 3, `${nom(i)}: los CIF del período están en cero.`, 'En el paso 4 escriban los CIF del departamento (Mi Fábrica, Avance 2).');
      if (i === 0 && !(nn(p.mp) > 0)) add(0, 3, `${nom(i)}: la materia prima del período está en cero.`, 'En el paso 4 escriban la materia prima del primer departamento.');
      if (Math.abs(R[k + 'cuadre'] || 0) > 1) add(0, 4, `${nom(i)}: lo distribuido no cuadra con el total por distribuir (diferencia ${M(R[k + 'cuadre'])}).`, 'Revisen los grados de avance del paso 3 y los costos del paso 4.');
    });
    const last = deps.length - 1;
    if (last >= 0 && R.terminados_unid === 0 && R[`d${last}.total`] > 0) {
      add(1, 1, `No llega ningún producto terminado a la bodega: el costo de los productos terminados queda en ${oculto ? 'cero' : M(R.terminados_costo)} y por eso el costo de ventas sale en cero o casi en cero.`, 'Corrijan primero las unidades en proceso al final (paso 2). Cuando haya unidades terminadas, el costo de ventas se calcula solo.');
    }
    // estado de costos
    const vend = nn(e.vendidas), disp = R['e.pt_disp_unid'];
    const algoEstado = Object.keys(e).some((x) => !vacio(e[x]));
    if (vacio(e.vendidas)) {
      add(0, 5, 'No escribieron las unidades vendidas: las ventas y el costo de ventas quedan en $ 0.', 'En el paso 6 «Estado de costos» escriban las «Unidades vendidas» del enunciado. Si este ejercicio no pide estado de costos (por ejemplo, mayo de la Panadería), ignoren este aviso.');
    } else if (vend > disp + 0.5) {
      add(1, 5, `Venden ${U(vend)} unidades, pero solo hay ${U(disp)} disponibles (inventario inicial ${U(nn(e.inv_ini_pt_unid))} + terminadas ${U(R.terminados_unid)}). El inventario final queda en ${U(R['e.pt_fin_unid'])} unidades y el costo de ventas no tiene sentido.`, 'Revisen las unidades vendidas (paso 6) o el informe de cantidades (paso 2): no se puede vender más de lo que hay en la bodega.');
    }
    if (!vacio(e.vendidas) && !(nn(e.precio) > 0)) add(0, 5, 'Falta el precio de venta: las ventas y la utilidad quedan en $ 0.', 'En el paso 6 escriban el «Precio de venta por unidad».');
    if (R.terminados_unid > 0 && (Math.abs(nn(e.inv_ini_pt_unid) - R.terminados_unid) < 0.5 || (R.terminados_costo > 0 && Math.abs(nn(e.inv_ini_pt_valor) - R.terminados_costo) < 2))) {
      add(1, 5, `El inventario inicial de terminados (${U(nn(e.inv_ini_pt_unid))} unidades${oculto ? '' : ', ' + M(nn(e.inv_ini_pt_valor))}) es igual a lo que se terminó ESTE mes. Parece que escribieron las terminadas del mes como inventario inicial: así se cuentan dos veces y las unidades disponibles quedan dobles.`,
        'En el paso 6 el inventario inicial de terminados es solo lo que ya había en la bodega ANTES de empezar el mes (del mes anterior). Si es el primer mes, déjenlo vacío o en 0. Las terminadas del mes se suman solas.');
    }
    if (nn(e.inv_ini_pt_unid) > 0 && !(nn(e.inv_ini_pt_valor) > 0)) add(1, 5, `Hay ${U(nn(e.inv_ini_pt_unid))} unidades en el inventario inicial de terminados, pero su valor está en $ 0.`, 'En el paso 6 escriban el valor (en pesos) de ese inventario inicial.');
    if (!(nn(e.inv_ini_pt_unid) > 0) && nn(e.inv_ini_pt_valor) > 0) add(1, 5, `El inventario inicial de terminados tiene valor ${M(nn(e.inv_ini_pt_valor))} pero 0 unidades.`, 'En el paso 6 escriban también cuántas unidades eran.');
    if (R['e.detalle_mp'] && Math.abs(R['e.mp_diferencia']) >= 1) {
      const sosp = [['inv_ini_mp', 'Inventario inicial de materia prima'], ['inv_fin_mp', 'Inventario final de materia prima']]
        .filter(([c]) => nn(e[c]) > 0 && nn(e[c]) < Math.max(100000, R['e.mp_periodo'] * 0.005)).map(([c, t]) => `«${t}» = ${F.input(e[c])}`);
      add(1, 5, (oculto ? 'La materia prima del estado (inventario inicial + compras − inventario final) no es igual a la materia prima cargada a los departamentos. Por eso el costo de los productos terminados del estado no cuadraría con lo que pasó a la bodega.'
        : `La materia prima utilizada del estado (inventario inicial ${M(R['e.inv_ini_mp'])} + compras ${M(R['e.compras_mp'])} − inventario final ${M(R['e.inv_fin_mp'])} = ${M(R['e.mp_usada'])}) no es igual a la materia prima cargada a los departamentos (${M(R['e.mp_periodo'])}). Diferencia: ${M(R['e.mp_diferencia'])}. Por eso el costo de los productos terminados del estado (${M(R['e.costo_terminados'])}) no cuadra con lo que pasó a la bodega (${M(R.terminados_costo)}).`) + `${sosp.length ? ` Ojo: ${sosp.join(' y ')} parece una cantidad de unidades, no pesos.` : ''}`,
        'En el paso 6: si no tienen el detalle de compras e inventarios de materia prima, borren esas tres casillas. Si lo tienen, deben cumplir: inventario inicial + compras − inventario final = materia prima de los departamentos.');
    } else if (!oculto && Math.abs(R['e.costo_terminados'] - R.terminados_costo) > 1 && R.terminados_unid > 0) {
      add(1, 5, `El costo de los productos terminados del estado (${M(R['e.costo_terminados'])}) no cuadra con el costo transferido a la bodega (${M(R.terminados_costo)}).`, 'Revisen los inventarios del paso 6 y los costos del paso 4.');
    }
    if (oculto) { /* sin cifras de resultados para el aprendiz */ } else if (R['e.costo_ventas'] < -0.5) add(1, 5, `El costo de ventas sale negativo (${M(R['e.costo_ventas'])}).`, 'Revisen las unidades vendidas y el inventario inicial de terminados (paso 6).');
    else if (vend > 0 && vend <= disp && R['e.costo_prod'] > 0 && R['e.costo_ventas'] < R['e.costo_prod'] * 0.05 && !out.some((x) => x.grave)) {
      add(1, 5, `El costo de ventas (${M(R['e.costo_ventas'])}) es muy pequeño frente al costo de producción del mes (${M(R['e.costo_prod'])}).`, 'Revisen las unidades vendidas, el inventario inicial de terminados y las unidades en proceso al final.');
    }
    if (!algoEstado) out.forEach((x) => { if (x.paso === 5 && !x.grave) x.leve = 1; });
    return out;
  }
  window.diagProcesos = diagProcesos;

  function diagHTML(lista, opts) {
    opts = opts || {};
    if (!lista.length) return opts.siOk ? '<div class="cv-ok">✔ No se ven errores en los datos de este ejercicio.</div>' : '';
    const graves = lista.filter((x) => x.grave).length;
    return `<div class="cv-diag ${graves ? 'grave' : ''}"><b>${graves ? '⚠ Hay datos que dañan los resultados' : 'ℹ Revise estos datos'}</b> <small>(${lista.length} ${lista.length === 1 ? 'aviso' : 'avisos'})</small>
      <ol>${lista.map((x) => `<li class="${x.grave ? 'g' : ''}"><span>${x.grave ? '✘' : '•'} ${x.t}</span>${x.como ? `<br><small><b>Cómo corregirlo:</b> ${x.como}</small>` : ''}${opts.eid && x.paso !== undefined ? ` <button class="mini" data-cvir="${opts.eid}" data-paso="${x.paso}">Ir al paso ${x.paso + 1} para corregir</button>` : ''}</li>`).join('')}</ol></div>`;
  }

  /* ------------------------------------------------------------ 2. por qué el costo de ventas da este valor */
  function explicaCV(d, R) {
    const e = d.estado || {};
    const iiU = nn(e.inv_ini_pt_unid), iiV = nn(e.inv_ini_pt_valor), vend = nn(e.vendidas);
    const filas = [
      ['Materia prima utilizada', R['e.detalle_mp'] ? `${M(R['e.inv_ini_mp'])} + ${M(R['e.compras_mp'])} − ${M(R['e.inv_fin_mp'])}` : 'suma de la materia prima de los departamentos', M(R['e.mp_usada'])],
      ['Costo de producción del período', `${M(R['e.mp_usada'])} + MOD ${M(R['e.mod'])} + CIF ${M(R['e.cif'])}`, M(R['e.costo_prod'])],
      ['Costo de los productos terminados', `${M(R['e.costo_prod'])} + inv. inicial en proceso ${M(R['e.inv_ini_pp'])} − inv. final en proceso ${M(R['e.inv_fin_pp'])}`, M(R['e.costo_terminados'])],
      ['Unidades disponibles para vender', `${U(iiU)} del inventario inicial + ${U(R.terminados_unid)} terminadas`, U(R['e.pt_disp_unid'])],
      ['Costo promedio de cada unidad', `(${M(iiV)} + ${M(R['e.costo_terminados'])}) ÷ ${U(R['e.pt_disp_unid'])}`, M(R['e.pt_cu'])],
      ['Inventario final de terminados', `(${U(R['e.pt_disp_unid'])} − ${U(vend)} vendidas) = ${U(R['e.pt_fin_unid'])} × ${M(R['e.pt_cu'])}`, M(R['e.inv_fin_pt'])],
      ['Costo de ventas', `${M(iiV)} + ${M(R['e.costo_terminados'])} − ${M(R['e.inv_fin_pt'])}`, M(R['e.costo_ventas'])],
    ];
    return `<details class="cv-explica" ${R['e.costo_ventas'] < R['e.costo_prod'] * 0.05 ? 'open' : ''}><summary><b>🔎 ¿Por qué el costo de ventas da ${M(R['e.costo_ventas'])}?</b> Ver el cálculo con los números de este ejercicio</summary>
      <table><thead><tr><th>Concepto</th><th>Cómo se calcula</th><th class="n">Resultado</th></tr></thead><tbody>
      ${filas.map((f, i) => `<tr class="${i === filas.length - 1 ? 'total' : ''}"><td>${f[0]}</td><td><small>${f[1]}</small></td><td class="n"><b>${f[2]}</b></td></tr>`).join('')}</tbody></table>
      <p class="muted" style="margin:6px 0 0">Comprobación: ${U(Math.min(vend, R['e.pt_disp_unid']))} unidades vendidas × ${M(R['e.pt_cu'])} ≈ ${M(Math.min(vend, R['e.pt_disp_unid']) * R['e.pt_cu'])}.</p></details>`;
  }
  window.explicaCV = explicaCV;

  /* ------------------------------------------------------------ enganche dentro del ejercicio */
  if (typeof MODULOS !== 'undefined' && MODULOS.procesos) {
    const mp = MODULOS.procesos;
    mp.live.cvDiag = (d, R) => {
      const ins = S.user && S.user.role === 'instructor' && !EX.simulado;
      const L = diagProcesos(d, R, !ins && !!(EX && EX.ocultar));
      const paso = typeof EX !== 'undefined' && EX ? EX.paso : -1;
      const aqui = L.filter((x) => x.paso === paso || (x.grave && paso >= 5));
      const otros = L.length - aqui.length;
      return diagHTML(aqui) + (otros && aqui.length !== L.length ? `<p class="muted cv-otros">Hay ${otros} aviso(s) más en otros pasos de este ejercicio.</p>` : '');
    };
    mp.live.cvExplica = (d, R) => explicaCV(d, R);
    [1, 5, 6].forEach((i) => {
      const p = mp.pasos[i];
      if (!p || p.__cv) return;
      const r0 = p.render;
      p.render = (d, R) => `${H.live('cvDiag', true)}${r0(d, R)}${i === 5 ? `<div class="card">${H.live('cvExplica')}</div>` : ''}`;
      p.__cv = 1;
    });
  }

  /* ------------------------------------------------------------ 3. explicar cada casilla */
  function explicar(tipo, key, d, R) {
    const m = /^d(\d+)\.(.+)$/.exec(key);
    if (tipo === 'procesos' && m) {
      const i = +m[1], c = m[2], k = 'd' + i + '.';
      const deps = d.deptos || [], p = deps[i] || {};
      const ant = i ? ((deps[i - 1] || {}).nombre || 'el departamento anterior') : '';
      const IF = R[k + 'if'], term = R[k + 'terminadas'];
      const pc = { mp: R[k + 'pmp'], mod: R[k + 'pmod'], cif: R[k + 'pcif'] };
      const T = {
        recibidas: `Son las terminadas de ${esc(ant)}: ${U(R[k + 'recibidas'])}`,
        total: `${i ? 'Recibidas' : 'Iniciadas'} ${U(R[k + 'recibidas'])}${R[k + 'ii'] ? ` + en proceso al inicio ${U(R[k + 'ii'])}` : ''} = ${U(R[k + 'total'])}`,
        terminadas: `Total ${U(R[k + 'total'])} − en proceso al final ${U(IF)}${R[k + 'perdidas'] ? ` − perdidas ${U(R[k + 'perdidas'])}` : ''} = ${U(term)}`,
        eu_ant: `Terminadas ${U(term)} + en proceso ${U(IF)} × 100 % = ${U(R[k + 'eu_ant'])}`,
        transferido: `Terminadas ${U(term)} × costo unitario acumulado ${M(R[k + 'cu_total'])} = ${M(R[k + 'transferido'])}`,
        if_costo: [i ? `Costo del depto anterior: ${U(IF)} u × 100 % × ${M(R[k + 'cu_ant'])} = ${M(R[k + 'if_ant'])}` : '',
          `Materia prima: ${U(IF)} u × ${P(pc.mp)} = ${U(IF * pc.mp)} UE × ${M(R[k + 'cu_mp'])} = ${M(R[k + 'if_mp'])}`,
          `Mano de obra: ${U(IF)} u × ${P(pc.mod)} = ${U(IF * pc.mod)} UE × ${M(R[k + 'cu_mod'])} = ${M(R[k + 'if_mod'])}`,
          `CIF: ${U(IF)} u × ${P(pc.cif)} = ${U(IF * pc.cif)} UE × ${M(R[k + 'cu_cif'])} = ${M(R[k + 'if_cif'])}`,
          `<b>Total = ${M(R[k + 'if_costo'])}</b>`,
          `<i>Se calcula elemento por elemento, no con el costo unitario acumulado, porque cada elemento tiene distinto grado de avance${i ? ' (lo que viene del depto anterior está al 100 %)' : ''}.</i>`].filter(Boolean).join('<br>'),
        cu_ant: `Costo recibido ${M(R[k + 'c_ant'])} ÷ ${U(R[k + 'eu_ant'])} unidades equivalentes = ${M(R[k + 'cu_ant'])}`,
        cu_total: `${i ? `${M(R[k + 'cu_ant'])} + ` : ''}${M(R[k + 'cu_mp'])} + ${M(R[k + 'cu_mod'])} + ${M(R[k + 'cu_cif'])} = ${M(R[k + 'cu_total'])}`,
      };
      ['mp', 'mod', 'cif'].forEach((x) => {
        T['eu_' + x] = `Terminadas ${U(term)} + en proceso ${U(IF)} × ${P(pc[x])} = ${U(R[k + 'eu_' + x])}`;
        T['cu_' + x] = `${R[k + 'ii'] ? `(Inv. inicial + período) ` : ''}${M(R[k + 'c_' + x])} ÷ ${U(R[k + 'eu_' + x])} unidades equivalentes = ${M(R[k + 'cu_' + x])}`;
      });
      void p;
      return T[c] || '';
    }
    const e = d.estado || {};
    const E = {
      'e.mp_usada': R['e.detalle_mp'] ? `Inv. inicial ${M(R['e.inv_ini_mp'])} + compras ${M(R['e.compras_mp'])} − inv. final ${M(R['e.inv_fin_mp'])} = ${M(R['e.mp_usada'])}` : `Suma de la materia prima de los departamentos = ${M(R['e.mp_usada'])}`,
      'e.costo_prod': `MP ${M(R['e.mp_usada'])} + MOD ${M(R['e.mod'])} + CIF ${M(R['e.cif'])} = ${M(R['e.costo_prod'])}`,
      'e.costo_terminados': `Costo de producción ${M(R['e.costo_prod'])} + inv. inicial en proceso ${M(R['e.inv_ini_pp'])} − inv. final en proceso ${M(R['e.inv_fin_pp'])} = ${M(R['e.costo_terminados'])}`,
      'e.inv_fin_pt': `Disponibles = inventario inicial de terminados ${U(nn(e.inv_ini_pt_unid))} + terminadas este mes ${U(R.terminados_unid)} = ${U(R['e.pt_disp_unid'])}<br>(${U(R['e.pt_disp_unid'])} disponibles − ${U(nn(e.vendidas))} vendidas) = ${U(R['e.pt_fin_unid'])} × costo promedio ${M(R['e.pt_cu'])} = ${M(R['e.inv_fin_pt'])}`,
      'e.costo_ventas': `Inv. inicial de terminados ${M(R['e.inv_ini_pt'])} + terminados ${M(R['e.costo_terminados'])} − inv. final ${M(R['e.inv_fin_pt'])} = ${M(R['e.costo_ventas'])}`,
      'e.utilidad_bruta': `Ventas ${M(R['e.ventas'])} − costo de ventas ${M(R['e.costo_ventas'])} = ${M(R['e.utilidad_bruta'])}`,
      'e.utilidad_op': `Utilidad bruta ${M(R['e.utilidad_bruta'])} − gastos ${M(R['e.gastos'])} = ${M(R['e.utilidad_op'])}`,
    };
    if (E[key] && tipo === 'procesos') return E[key];
    if (tipo === 'fabrica') {
      const g = d.general || {};
      const FB = {
        'f.mod': `${U(nn(g.operarios))} operarios × ${M(nn(g.salario))} × (1 + ${F.num(nn(g.factor))}) = ${M(R['f.mod'])}`,
        'f.mp': `Σ (cantidad × precio de cada materia prima) ${M(R['f.mp_u'])} × ${U(nn(g.produccion))} unidades = ${M(R['f.mp'])}`,
        'f.cif': `Suma de los CIF del mes = ${M(R['f.cif'])}`,
        'f.costo': `MP ${M(R['f.mp'])} + MOD ${M(R['f.mod'])} + CIF ${M(R['f.cif'])} = ${M(R['f.costo'])}`,
        'f.cu': `${M(R['f.costo'])} ÷ ${U(nn(g.produccion))} unidades = ${M(R['f.cu'])}`,
        'd1.costo': `MP ${M(R['d1.mp'])} + MOD ${M(R['d1.mod'])} + CIF ${M(R['d1.cif'])} = ${M(R['d1.costo'])}`,
        'd2.costo': `MP ${M(R['d2.mp'])} + MOD ${M(R['d2.mod'])} + CIF ${M(R['d2.cif'])} = ${M(R['d2.costo'])}`,
        'd1.cu': `${M(R['d1.costo'])} ÷ ${U(nn(g.produccion))} = ${M(R['d1.cu'])}`,
        'd2.cu': `${M(R['d2.costo'])} ÷ ${U(nn(g.produccion))} = ${M(R['d2.cu'])}`,
        'f.queda_u': `Precio ${M(nn(g.precio))} − (${M(R['d1.cu'])} + ${M(R['d2.cu'])}) = ${M(R['f.queda_u'])}`,
        'q.d1.term': `Iniciadas ${U(R['q.d1.iniciadas'])} − en proceso ${U(R['q.d1.if'])} = ${U(R['q.d1.term'])}`,
        'q.d2.recibidas': `Son las terminadas del departamento 1: ${U(R['q.d2.recibidas'])}`,
        'q.d2.term': `Recibidas ${U(R['q.d2.total'])} − en proceso ${U(R['q.d2.if'])} = ${U(R['q.d2.term'])}`,
      };
      return FB[key] || '';
    }
    return '';
  }

  window.cvExplicar = explicar;

  function pista(x, todos, R) {
    if (x.st !== 'mal') return '';
    const a = Costos.parseNum(x.mio), b = x.correcto;
    if (!isFinite(a)) return 'No es un número: escriban solo cifras (puntos de miles y coma decimal).';
    if (x.propio) return 'Coincide con los datos del grupo, pero esos datos no son los de la clave: corrijan primero los datos.';
    if (b && Math.abs(a + b) < Math.max(1, Math.abs(b) * 0.0005)) return 'Tiene el signo al revés.';
    if (b && (Costos.igual(x.mio, b * 100) || Costos.igual(x.mio, b / 100))) return 'Parece que corrió la coma (está multiplicado o dividido por 100).';
    if (b && (Costos.igual(x.mio, b * 1000) || Costos.igual(x.mio, b / 1000))) return 'Parece que le sobran o le faltan tres ceros.';
    const otro = todos.find((y) => y.key !== x.key && isFinite(y.correcto) && y.correcto && Costos.igual(x.mio, y.correcto));
    if (otro) return `Ese valor es el de «${otro.label}»: lo escribió en la casilla equivocada.`;
    if (b && Math.abs(a - b) <= Math.abs(b) * 0.02) return `Está cerca (diferencia ${F.any(a - b, x.kind)}). Suele ser un redondeo hecho antes de tiempo: que redondee solo al final o use el costo unitario con decimales.`;
    return 'No se parece al correcto: revise la fórmula de la columna «Cómo se calcula».';
  }

  /* ------------------------------------------------------------ estilos */
  const st = document.createElement('style');
  st.textContent = `.cv-diag{border:2px solid #e3c27a;background:#fffaf0;border-radius:10px;padding:10px 12px;margin:0 0 12px}.cv-diag.grave{border-color:#e8a0a0;background:#fff5f5}
  .cv-diag ol{margin:6px 0 0;padding-left:22px}.cv-diag li{margin:6px 0;line-height:1.4}.cv-diag li.g>span{color:#a12a2a;font-weight:600}
  .cv-ok{border:1px solid #a9d8c6;background:#f2fbf7;color:#17654f;border-radius:10px;padding:8px 12px;margin:0 0 12px}.cv-otros{margin:-6px 0 10px;font-size:.85rem}
  .cv-explica summary{cursor:pointer}.cv-explica table{margin-top:8px}.cv-explica tr.total td{border-top:2px solid var(--borde);font-weight:700}
  table.cv td{vertical-align:top}table.cv td.como{font-size:.82rem;color:var(--tinta-2);min-width:220px}table.cv td.como .pista{color:#a12a2a;display:block;margin-top:3px}
  table.cv input.cv-in{width:130px;text-align:right}table.cv tr.cambiado td{background:#fff9db}.cv-tabs{display:flex;flex-wrap:wrap;gap:6px;margin:8px 0}
  .cv-tabs button.sel{background:var(--verde);color:#fff;border-color:var(--verde)}.cv-formula{white-space:normal;min-width:260px;font-size:.76rem;color:var(--tinta-2);text-align:left;font-weight:400;line-height:1.35;margin-top:4px;padding:5px 7px;background:#f4f8fb;border-left:3px solid var(--verde);border-radius:4px;max-width:380px;margin-left:auto}table.manual td.sys{vertical-align:top}
  .cv-barra{position:sticky;bottom:0;background:var(--fondo,#fff);padding:10px 0;border-top:1px solid var(--borde);display:flex;gap:8px;flex-wrap:wrap;align-items:center;z-index:5}`;
  document.head.appendChild(st);

  document.addEventListener('click', (ev) => {
    const b = ev.target.closest && ev.target.closest('[data-cvir]');
    if (!b) return;
    ev.preventDefault();
    try { localStorage.setItem('paso_' + b.dataset.cvir, b.dataset.paso); } catch (e) { /* nada */ }
    if (typeof EX !== 'undefined' && EX && EX.id === +b.dataset.cvir && typeof irPaso === 'function') { irPaso(+b.dataset.paso); return; }
    location.hash = '#/ejercicio/' + b.dataset.cvir;
  });

  /* ------------------------------------------------------------ 4. página del instructor */
  function alertasEj(emp, e) {
    let L = [];
    if (e.tipo === 'procesos') { try { L = diagProcesos(e.data || {}, Costos.calc.procesos(rvPrepCV(e.data))); } catch (er) { L = []; } }
    if (e.tipo === 'procesos' && e.curso_ref === 'mes1' && typeof avChequeos === 'function' && !/ejemplo del instructor/i.test(emp.grupo || '')) { // la Panadería usa otros datos en abril a propósito
      try {
        avChequeos(emp).filter((c) => /^Procesos mes 1/.test(c.t) && /Mi Fábrica/.test(c.t)).forEach((c) => L.push({ grave: c.grave ? 1 : 0, paso: /en proceso/.test(c.t) ? 1 : (/grado/.test(c.t) ? 2 : 3), t: c.t, como: 'Comparen con Mi Fábrica (Avances 2 y 3) y corrijan el dato en el ejercicio.' }));
      } catch (er) { /* nada */ }
    }
    return L;
  }
  function rvPrepCV(d) { const x = JSON.parse(JSON.stringify(d || {})); x.manual = {}; return x; }

  async function pageCorregir(app, eid, uid) {
    rvEstilos();
    const RVd = await api('GET', 'api/revision');
    if (!eid) return listaCorregir(app, RVd);
    let emp = null, e = null;
    RVd.empresas.forEach((x) => { const f = x.ejercicios.find((y) => y.id === eid); if (f) { emp = x; e = f; } });
    if (!e) { app.innerHTML = '<div class="error">Ejercicio no encontrado</div><a href="#/corregir">Volver</a>'; return; }
    return ejercicioCorregir(app, emp, e, uid);
  }
  window.pageCorregir = pageCorregir;

  function listaCorregir(app, RVd) {
    const bloques = RVd.empresas.map((emp) => {
      const exs = rvEjerciciosRevisables(emp), resp = rvRespuestas(emp);
      if (!exs.length) return '';
      const filas = exs.map((e) => {
        const L = alertasEj(emp, e), g = L.filter((x) => x.grave).length;
        let conMal = 0, conVac = 0;
        emp.aprendices.forEach((a) => {
          const rr = (resp[e.id] || {})[a.id];
          const r = rvRevisar(e, emp.claves[refDe(e)], (rr || {}).data);
          if (!r || !rr) return;
          const mal = r.pasos.reduce((s, p) => s + p.items.filter((x) => x.st === 'mal').length, 0);
          if (mal) conMal++; else if (r.vacios) conVac++;
        });
        return `<tr><td><b>${esc(e.titulo)}</b></td>
          <td>${L.length ? `<span class="rv-st ${g ? 'mal' : 'vacio'}">${g ? '✘ ' + g + ' grave(s)' : ''}${g && L.length > g ? ' · ' : ''}${L.length > g ? (L.length - g) + ' aviso(s)' : ''}</span>` : '<span class="rv-st ok">✔ sin errores</span>'}</td>
          <td class="n">${conMal ? `<span class="rv-st mal">${conMal}</span>` : '0'} <small class="muted">de ${emp.aprendices.length}</small></td>
          <td><a class="btn mini primario" href="#/corregir/${e.id}">Revisar y corregir</a></td></tr>`;
      }).join('');
      return `<div class="card"><div class="row"><h3 style="margin:0">${esc(emp.nombre)}</h3>${emp.grupo ? `<span class="chip verde">${esc(emp.grupo)}</span>` : ''}</div>
        <div class="tabla-scroll" style="margin-top:8px"><table><thead><tr><th>Ejercicio</th><th>Datos del Grupo Colaborativo</th><th class="n">Aprendices con cálculos mal</th><th></th></tr></thead><tbody>${filas}</tbody></table></div></div>`;
    }).join('');
    app.innerHTML = `<h1>Revisar y corregir valores</h1>
      <p class="muted">Escoja un ejercicio. Verá primero si los <b>datos del Grupo Colaborativo</b> tienen errores (por ejemplo, unidades en proceso que no dejan terminar nada y por eso el costo de ventas sale casi en cero) y cómo corregirlos. Después verá, aprendiz por aprendiz, cada casilla con lo que escribió, el valor correcto, cómo se calcula y por qué no coincide. Puede corregir la casilla allí mismo.</p>
      ${bloques || '<div class="info">Todavía no hay ejercicios con cálculos.</div>'}`;
  }

  function ejercicioCorregir(app, emp, e, uid) {
    const mod = MODULOS[e.tipo], cl = emp.claves[refDe(e)], resp = rvRespuestas(emp);
    const dk = rvPrepCV(cl ? cl.data : e.data), Rk = mod.calc(dk);
    const L = alertasEj(emp, e);
    const aps = emp.aprendices;
    const estado = (a) => { const r = rvRevisar(e, cl, (((resp[e.id] || {})[a.id]) || {}).data); return r; };
    if (!uid && aps.length) {
      const conMal = aps.find((a) => { const r = estado(a); return r && r.pasos.some((p) => p.items.some((x) => x.st === 'mal')); });
      uid = (conMal || aps[0]).id;
    }
    const a = aps.find((x) => x.id === uid);
    const tabs = aps.map((x) => { const r = estado(x); return `<button class="mini ${x.id === uid ? 'sel' : ''}" data-cvap="${x.id}">${esc(x.nombre)} ${r && r.tot ? `<small>${r.ok}/${r.tot}</small>` : ''}</button>`; }).join('');
    const rr = a ? (resp[e.id] || {})[a.id] : null;
    const man = Object.assign({}, (rr || {}).data || {});
    const r = a ? rvRevisar(e, cl, man) : null;
    const todos = r ? r.pasos.flatMap((p) => p.items) : [];
    const graves = L.filter((x) => x.grave).length;
    const cuerpo = !a ? '<div class="info">Esta empresa todavía no tiene aprendices.</div>' : `
      <div class="row"><h2 style="margin:0">${esc(a.nombre)}</h2>${r ? rvCelda(r) : ''}<span class="spacer"></span>
        <button class="mini" data-como="${a.id}">✏️ Entrar como este aprendiz</button><a class="btn mini" href="#/revision/${emp.id}/${a.id}">↩ Devolver / ver revisión completa</a></div>
      <p class="muted" style="margin:4px 0 8px">${rr ? 'Último cambio del aprendiz: ' + F.fecha(rr.updated_at) : 'Todavía no ha escrito cálculos en este ejercicio.'} · Se compara con ${cl ? '<b>la clave</b> que usted cargó' : '<b>los datos del grupo</b> (no hay clave)'}.</p>
      ${graves && !cl ? '<div class="aviso" style="margin-bottom:8px"><b>Ojo:</b> como los datos del grupo tienen errores, un cálculo puede salir ✔ y aun así estar mal (coincide con datos equivocados). Corrija primero los datos o cargue la clave.</div>' : ''}
      ${r ? r.pasos.map((p) => `<div class="rv-paso">Paso ${p.n}. ${esc(p.titulo)} · ${p.ok === p.tot ? '<span class="rv-st ok">✔ todo bien</span>' : `<span class="rv-st ${p.ok ? 'vacio' : 'mal'}">${p.ok} de ${p.tot}</span>`}</div>
        <div class="tabla-scroll"><table class="cv"><thead><tr><th>Cálculo</th><th class="n">Escribió</th><th class="n">Correcto</th><th>Revisión</th><th>Cómo se calcula</th><th>Corregir</th></tr></thead><tbody>
        ${p.items.map((x) => { const como = explicar(e.tipo, x.key, dk, Rk), pi = pista(x, todos, Rk); return `<tr data-k="${esc(x.key)}">
          <td>${x.label}</td><td class="n">${vacio(x.mio) ? '<span class="muted">—</span>' : esc(x.mio)}</td><td class="n"><b>${F.any(x.correcto, x.kind)}</b></td>
          <td>${x.st === 'ok' ? '<span class="rv-st ok">✔</span>' : x.st === 'mal' ? '<span class="rv-st mal">✘ No coincide</span>' : '<span class="rv-st vacio">Sin escribir</span>'}</td>
          <td class="como">${como || '<span class="muted">Vea el paso en el ejercicio (📘 ejemplo resuelto).</span>'}${pi ? `<span class="pista">✘ ${esc(pi)}</span>` : ''}</td>
          <td><input class="num cv-in" data-cvk="${esc(x.key)}" data-lbl="${esc(String(x.label).replace(/<[^>]+>/g, ''))}" value="${esc(x.mio || '')}" placeholder="vacío" inputmode="decimal">
            ${x.st !== 'ok' && isFinite(x.correcto) ? `<button class="mini" data-cvpon="${esc(x.key)}" title="Poner el valor correcto">= correcto</button>` : ''}</td></tr>`; }).join('')}
        </tbody></table></div>`).join('') : '<p class="muted">Este ejercicio no tiene cálculos que revisar.</p>'}
      <div class="cv-barra"><button class="primario" id="cv-guardar" disabled>💾 Guardar correcciones</button><button class="mini" id="cv-todos">Poner el correcto en todas las ✘ y vacías</button><span id="cv-msg" class="muted"></span></div>`;
    const prev = aps[aps.indexOf(a) - 1], sig = aps[aps.indexOf(a) + 1];
    app.innerHTML = `<div class="row no-imprimir"><a href="#/corregir">← Revisar y corregir valores</a><span class="spacer"></span><a class="btn mini" href="#/ejercicio/${e.id}">Abrir el ejercicio</a>
        ${prev ? `<a class="btn mini" href="#/corregir/${e.id}/${prev.id}">← ${esc(prev.nombre)}</a>` : ''}${sig ? `<a class="btn mini" href="#/corregir/${e.id}/${sig.id}">${esc(sig.nombre)} →</a>` : ''}</div>
      <h1 style="margin:8px 0 2px">${esc(e.titulo)}</h1><p class="muted" style="margin-top:0">${esc(emp.nombre)}${emp.grupo ? ' · ' + esc(emp.grupo) : ''}</p>
      <div class="card"><h3>1. Datos del Grupo Colaborativo</h3>
        <p class="muted" style="margin-top:0">Si un dato está mal, todos los cálculos que salen de él quedan mal. Corríjalo en el ejercicio (usted puede editarlo directamente) y vuelva a esta página.</p>
        ${diagHTML(L, { eid: e.id, siOk: true })}
        ${e.tipo === 'procesos' ? explicaCV(e.data || {}, Costos.calc.procesos(rvPrepCV(e.data))) : ''}</div>
      <div class="card"><h3>2. Cálculos de cada aprendiz</h3><div class="cv-tabs">${tabs}</div>${cuerpo}</div>`;
    $$('[data-cvap]').forEach((b) => { b.onclick = () => { location.hash = `#/corregir/${e.id}/${b.dataset.cvap}`; }; });
    if (!a || !r) return;
    const cambios = {}, etiquetas = {};
    const marcar = (inp) => {
      const k = inp.dataset.cvk, v = inp.value.trim();
      if (v === String(man[k] || '')) delete cambios[k]; else { cambios[k] = v; etiquetas[k] = inp.dataset.lbl; }
      inp.closest('tr').classList.toggle('cambiado', k in cambios);
      const n = Object.keys(cambios).length;
      $('#cv-guardar').disabled = !n;
      $('#cv-msg').textContent = n ? `${n} casilla(s) cambiada(s) sin guardar` : '';
    };
    $$('[data-cvk]').forEach((inp) => { inp.oninput = () => marcar(inp); });
    const poner = (k) => {
      const x = todos.find((y) => y.key === k), inp = $(`[data-cvk="${CSS.escape(k)}"]`);
      if (!x || !inp || !isFinite(x.correcto)) return;
      const v = x.kind === 'unid' ? Math.round(x.correcto) : Math.round(x.correcto * 100) / 100;
      inp.value = F.input(v); marcar(inp);
    };
    $$('[data-cvpon]').forEach((b) => { b.onclick = () => poner(b.dataset.cvpon); });
    $('#cv-todos').onclick = () => { todos.filter((x) => x.st !== 'ok').forEach((x) => poner(x.key)); };
    $('#cv-guardar').onclick = async () => {
      const nuevo = Object.assign({}, man);
      Object.keys(cambios).forEach((k) => { if (cambios[k]) nuevo[k] = cambios[k]; else delete nuevo[k]; });
      const r2 = rvRevisar(e, null, nuevo);
      try {
        $('#cv-guardar').disabled = true;
        const res = await api('PUT', `api/instructor/respuestas/${e.id}/${a.id}`, { cambios, etiquetas, correctas: r2 ? r2.ok : 0, total: r2 ? r2.tot : 0 });
        toast(`Se guardaron ${res.cambios} corrección(es) de ${a.nombre}. Queda en el historial de la empresa.`);
        router();
      } catch (er) { $('#cv-guardar').disabled = false; $('#cv-msg').textContent = '⚠ ' + er.message; }
    };
  }


  /* ------------------------------------------------------------ v12.9 · fórmula bajo cada «Resultado del sistema» (solo instructor) */
  if (typeof refrescar === 'function') {
    const refrescar0 = refrescar;
    refrescar = function () {
      refrescar0.apply(this, arguments);
      try {
        if (!EX || typeof esInstructorViendo !== 'function' || !esInstructorViendo()) return;
        $$('#paso [data-sys]').forEach((el) => {
          const f = explicar(EX.ex.tipo, el.dataset.sys, EX.data, EX.R);
          if (f) el.insertAdjacentHTML('beforeend', `<div class="cv-formula"><b>De dónde sale:</b><br>${f}</div>`);
        });
      } catch (e) { /* nada */ }
    };
  }

  /* ------------------------------------------------------------ menú y ruta */
  const rn0 = renderNav;
  renderNav = function () {
    rn0();
    const nav = $('#nav');
    if (!nav || !S.user || S.user.role !== 'instructor' || nav.querySelector('[data-cvnav]')) return;
    const h = location.hash.replace(/^#/, '') || '/';
    const html = `<a href="#/corregir" data-cvnav="1" class="${/^\/corregir/.test(h) ? 'activo' : ''}">${ico('panel')}<span>Revisar y corregir valores</span></a>`;
    const rev = nav.querySelector('a[href="#/revision"]');
    if (rev) rev.insertAdjacentHTML('afterend', html); else nav.insertAdjacentHTML('beforeend', html);
    if (/^\/corregir/.test(h)) $$('#nav a.activo:not([data-cvnav])').forEach((x) => x.classList.remove('activo'));
  };
  const pi0 = pageInicio;
  pageInicio = async function (app) {
    const m = /^#\/corregir(?:\/(\d+))?(?:\/(\d+))?/.exec(location.hash);
    if (m && S.user && S.user.role === 'instructor') { setTitulo('Revisar y corregir valores'); return pageCorregir(app, +m[1] || 0, +m[2] || 0); }
    return pi0(app);
  };
  if (S.user) renderNav();
}());

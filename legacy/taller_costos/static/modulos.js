/* Los cuatro sistemas de costeo: pasos, cuadros y gráficas */
'use strict';

const M = F.money, U = F.unid;
const oculto = () => typeof EX !== 'undefined' && EX && EX.soloChk;
const sumF = (arr, f) => (arr || []).reduce((s, x, i) => s + f(x, i), 0);

/* ================================================================== PROCESOS */
MODULOS.procesos = (() => {
  const deps = (d) => d.deptos || [];
  const nom = (d, i) => esc(deps(d)[i].nombre || 'Depto ' + (i + 1));
  const cab = (d) => ['Concepto', ...deps(d).map((p, i) => nom(d, i))];
  const k = (i, s) => 'd' + i + '.' + s;
  const conII = (d) => !!(d.general || {}).con_ii;

  function tablaCantidades(d, R) {
    return H.tabla(cab(d), [
      { grupo: 'Unidades por distribuir' },
      ['Iniciadas (Depto 1) / recibidas del departamento anterior', ...deps(d).map((p, i) => U(R[k(i, 'recibidas')]))],
      ...(conII(d) ? [['En proceso al inicio', ...deps(d).map((p, i) => U(R[k(i, 'ii')]))]] : []),
      { cls: 'sub', c: ['Total por distribuir', ...deps(d).map((p, i) => U(R[k(i, 'total')]))] },
      { grupo: 'Unidades distribuidas' },
      ['Terminadas y transferidas', ...deps(d).map((p, i) => U(R[k(i, 'terminadas')]))],
      ['En proceso al final', ...deps(d).map((p, i) => U(R[k(i, 'if')]))],
      ['Perdidas (normales)', ...deps(d).map((p, i) => U(R[k(i, 'perdidas')]))],
      { cls: 'total', c: ['Total distribuido', ...deps(d).map((p, i) => U(R[k(i, 'distribuido')]))] },
    ]);
  }
  function tablaEU(d, R) {
    return H.tabla(cab(d), [
      ['Terminadas y transferidas', ...deps(d).map((p, i) => U(R[k(i, 'terminadas')]))],
      { grupo: 'Producción equivalente' },
      ['Costo del departamento anterior', ...deps(d).map((p, i) => i ? U(R[k(i, 'eu_ant')]) : 'no aplica')],
      ['Materia prima', ...deps(d).map((p, i) => U(R[k(i, 'eu_mp')]))],
      ['Mano de obra directa', ...deps(d).map((p, i) => U(R[k(i, 'eu_mod')]))],
      ['Costos indirectos de fabricación', ...deps(d).map((p, i) => U(R[k(i, 'eu_cif')]))],
    ]);
  }
  function informeCostos(d, R) {
    const fila = (t, s, kind, cls) => ({ cls, c: [t, ...deps(d).map((p, i) => F.any(R[k(i, s)], kind || 'money'))] });
    return H.tabla(cab(d), [
      { grupo: 'Costos por distribuir' },
      { c: ['Costo recibido del departamento anterior', ...deps(d).map((p, i) => i ? M(R[k(i, 'c_ant_recibido')]) : '—')] },
      ...(conII(d) ? [fila('Inventario inicial en proceso', 'ii_costo')] : []),
      { c: ['Materia prima del período', ...deps(d).map((p) => M(Costos.n(p.mp)))] },
      { c: ['Mano de obra del período', ...deps(d).map((p) => M(Costos.n(p.mod)))] },
      { c: ['CIF del período', ...deps(d).map((p) => M(Costos.n(p.cif)))] },
      fila('Total costos por distribuir', 'costo_total', 'money', 'sub'),
      { grupo: 'Costo unitario (costo ÷ producción equivalente)' },
      { c: ['Costo del departamento anterior', ...deps(d).map((p, i) => i ? M(R[k(i, 'cu_ant')]) : '—')] },
      fila('Materia prima', 'cu_mp'), fila('Mano de obra directa', 'cu_mod'), fila('CIF', 'cu_cif'),
      fila('Costo unitario acumulado', 'cu_total', 'money', 'sub'),
      { grupo: 'Costos distribuidos' },
      fila('Terminadas y transferidas (unidades × costo unitario)', 'transferido'),
      fila('En proceso al final', 'if_costo'),
      { cls: 'total', c: ['Total costos distribuidos', ...deps(d).map((p, i) => M(R[k(i, 'transferido')] + R[k(i, 'if_costo')]))] },
      { c: ['Revisión', ...deps(d).map((p, i) => Math.abs(R[k(i, 'cuadre')]) < 1 ? '<span class="cuadra">✔ Cuadra</span>' : `<span class="no-cuadra">✘ Diferencia ${M(R[k(i, 'cuadre')])}</span>`)] },
    ]);
  }
  function estadoCostos(d, R) {
    const det = R['e.detalle_mp'];
    let av = '';
    if (det && Math.abs(R['e.mp_diferencia']) >= 1) av += `<div class="aviso">Los materiales directos usados (${M(R['e.mp_usada'])}) no coinciden con la materia prima cargada a los departamentos (${M(R['e.mp_periodo'])}). Revisen inventarios y compras.</div>`;
    if (deps(d).length && Math.abs(R['e.costo_terminados'] - R['e.check_terminados']) >= 1 && !det) av += `<div class="aviso">El costo de terminados no coincide con lo transferido a bodega por el último departamento.</div>`;
    return H.estadoLibro(R, {
      mat: det ? { ini: R['e.inv_ini_mp'], compras: R['e.compras_mp'], disp: R['e.mp_disponible'], fin: R['e.inv_fin_mp'] } : null,
    }) + av;
  }
  function estadoResultados(d, R) {
    const e = d.estado || {};
    return H.resultadosLibro(R, { ingresosLabel: `Ingresos operacionales (${U(Costos.n(e.vendidas))} unidades × ${M(Costos.n(e.precio))})` });
  }
  function asientos(d, R) {
    const n = Costos.n, filas = [];
    let num = 0;
    const as = (titulo, mov) => {
      num++;
      filas.push({ grupo: `${num}. ${titulo}` });
      mov.forEach(([cta, db, cr]) => filas.push([cr ? '&nbsp;&nbsp;&nbsp;&nbsp;' + cta : cta, db ? M(db) : '', cr ? M(cr) : '']));
    };
    deps(d).forEach((p, i) => {
      const mp = n(p.mp), mod = n(p.mod), cif = n(p.cif);
      if (!(mp + mod + cif)) return;
      const cta = 'Inventario de productos en proceso – ' + nom(d, i);
      as(`Costos del período cargados a ${nom(d, i)}`, [[cta, mp + mod + cif, 0],
        ...(mp ? [['Inventario de materiales (requisiciones)', 0, mp]] : []), ...(mod ? [['Nómina de fábrica (MOD)', 0, mod]] : []), ...(cif ? [['CIF aplicados', 0, cif]] : [])]);
    });
    deps(d).forEach((p, i) => {
      const t = R[k(i, 'transferido')];
      if (!t) return;
      const ult = i === deps(d).length - 1;
      as(ult ? 'Productos terminados que pasan a la bodega' : `Transferencia de ${nom(d, i)} a ${nom(d, i + 1)}`,
        [[ult ? 'Inventario de productos terminados' : 'Inventario de productos en proceso – ' + nom(d, i + 1), t, 0], ['Inventario de productos en proceso – ' + nom(d, i), 0, t]]);
    });
    if (R['e.ventas']) as('Venta del período', [['Clientes (o Caja)', R['e.ventas'], 0], ['Ingresos operacionales', 0, R['e.ventas']]]);
    if (R['e.costo_ventas']) as('Costo de lo vendido', [['Costo de ventas', R['e.costo_ventas'], 0], ['Inventario de productos terminados', 0, R['e.costo_ventas']]]);
    if (!filas.length) return '<p class="muted">Llenen los pasos anteriores para ver los asientos.</p>';
    return H.tabla(['Cuenta', 'Débito', 'Crédito'], filas, { cls: 'libro' }) +
      (sumF(deps(d), (p, i) => R[k(i, 'perdidas')]) ? '<p class="muted" style="margin-top:6px">Las unidades perdidas normales no llevan asiento propio: su costo queda dentro del costo de las unidades buenas.</p>' : '');
  }
  const kpis = (d, R) => H.kpis([
    ['Unidades terminadas', U(R.terminados_unid)],
    ['Costo de terminados', M(R.terminados_costo)],
    ['Costo unitario final', M(R.cu_final)],
    ['Costo de ventas', M(R['e.costo_ventas'])],
    ['Utilidad operacional', M(R['e.utilidad_op'])],
  ]);

  return {
    ejemploNombre: 'JARA S.A. (archivo COSTOS POR PROCESOS)',
    calc: Costos.calc.procesos,
    onDel(list, idx, d) { /* nada especial */ },
    pasos: [
      {
        id: 'datos', titulo: 'Datos y departamentos',
        intro: '<p><b>Costos por procesos:</b> la producción es continua y pasa por varios departamentos. Cada departamento acumula sus costos y los transfiere al siguiente junto con las unidades terminadas. Aquí se usa el <b>método del promedio ponderado</b>.</p><p>Escriban el producto, el período y los departamentos por los que pasa la producción, en orden.</p>',
        render: (d) => `
          <div class="card"><div class="grid c2">
            ${H.campo('Producto', H.txt('general.producto', { ph: 'Ej. Chocolate de mesa x 500 g' }))}
            ${H.campo('Período', H.txt('general.periodo', { ph: 'Ej. Abril' }))}
          </div>
          ${H.campo('¿Quedaron unidades sin terminar del período anterior (inventario inicial de productos en proceso)?', H.sel('general.con_ii', [['', 'No, todos los departamentos empiezan sin unidades en proceso'], ['1', 'Sí, hay inventario inicial en proceso']]))}${H.campo('Enunciado o situación de la empresa', H.area('general.enunciado', 'Copien aquí el enunciado del ejercicio o describan su empresa'))}</div>
          <div class="card"><div class="seccion-titulo"><h3>Departamentos (en el orden en que pasa la producción)</h3></div>
            <table><thead><tr><th>#</th><th>Nombre del departamento</th><th></th></tr></thead><tbody>
            ${deps(d).map((p, i) => `<tr><td>${i + 1}</td><td class="ancho">${H.txt(`deptos.${i}.nombre`, { ph: 'Ej. Mezcla y amasado' })}</td><td class="n">${deps(d).length > 1 ? H.del('deptos', i) : ''}</td></tr>`).join('')}
            </tbody></table><div style="margin-top:10px">${H.add('deptos', 'Agregar departamento', { nombre: 'Departamento ' + (deps(d).length + 1), if_pct_mp: 100 })}</div></div>`,
        resumen: (d) => `<p>Producto: <b>${esc((d.general || {}).producto || '—')}</b> · Período: <b>${esc((d.general || {}).periodo || '—')}</b><br>Departamentos: ${deps(d).map((p, i) => nom(d, i)).join(' → ')}</p>`,
      },
      {
        id: 'cantidades', titulo: 'Informe de cantidades',
        ejemplo: (d, R) => tablaCantidades(d, R),
        intro: '<p>Primero se cuentan las <b>unidades físicas</b>. Lo que hay por distribuir (inventario inicial + iniciadas o recibidas) debe ser igual a lo distribuido (terminadas + en proceso al final + perdidas).</p><p class="formula">Terminadas = Total por distribuir − En proceso al final − Perdidas</p>',
        render: (d) => `
          <div class="card"><h3>Datos de unidades</h3>
            ${H.tabla(cab(d), [
              ['Unidades iniciadas (puestas en producción en el primer departamento)', ...deps(d).map((p, i) => i === 0 ? H.num(`deptos.${i}.iniciadas`) : '<span class="muted">no aplica</span>')],
              ['Unidades recibidas del departamento anterior <small class="muted">(se calculan solas: son las terminadas del anterior)</small>', ...deps(d).map((p, i) => i === 0 ? '<span class="muted">no aplica</span>' : H.out(k(i, 'recibidas'), 'unid'))],
              ...(conII(d) ? [['Unidades en proceso al inicio <small class="muted">(solo las que quedaron sin terminar en ESTE departamento el mes anterior; no escriban aquí las recibidas)</small>', ...deps(d).map((p, i) => H.num(`deptos.${i}.ii_unid`))]] : []),
              ['Unidades en proceso al final del período', ...deps(d).map((p, i) => H.num(`deptos.${i}.if_unid`))],
              ['Unidades perdidas o dañadas en el proceso (normales)', ...deps(d).map((p, i) => H.num(`deptos.${i}.perdidas`))],
            ])}
            <p class="muted" style="margin-top:8px">En los departamentos siguientes no se inician unidades nuevas: se reciben las terminadas del anterior y se terminan, quedan en proceso o se pierden.${conII(d) ? '' : ' Si hubo unidades sin terminar del mes anterior, actívelo en el paso 1.'}</p>
            ${H.live('avisoII', true)}</div>
          <div class="card"><h3>Tus cálculos</h3>${H.manual(MODULOS.procesos.pasos[1].claves(d), 'Concepto')}</div>
          <div class="card"><h3>Informe de cantidades del sistema</h3>${H.live('cantidades')}</div>`,
        claves: (d) => deps(d).flatMap((p, i) => [
          { grupo: nom(d, i) },
          ...(i ? [{ key: k(i, 'recibidas'), label: 'Unidades recibidas del departamento anterior', kind: 'unid' }] : []),
          { key: k(i, 'total'), label: 'Total unidades por distribuir', kind: 'unid' },
          { key: k(i, 'terminadas'), label: 'Unidades terminadas y transferidas', kind: 'unid' },
        ]),
        resumen: (d, R) => visibleTodo(MODULOS.procesos.pasos[1], d, R) ? tablaCantidades(d, R) : '',
      },
      {
        id: 'equivalente', titulo: 'Producción equivalente',
        ejemplo: (d, R) => tablaEU(d, R),
        intro: '<p>Las unidades que quedan en proceso no están completas. Se convierten en <b>unidades equivalentes</b> según su grado de avance en cada elemento del costo. Por lo general la materia prima entra completa al inicio (100 %) y la mano de obra y los CIF avanzan juntos.</p><p class="formula">Producción equivalente = Terminadas + (En proceso al final × % de avance)</p><p class="muted">Las unidades perdidas normales no se incluyen: su costo lo absorben las unidades buenas.</p>',
        render: (d) => `
          <div class="card"><h3>Grado de avance de las unidades en proceso al final</h3>
            ${H.tabla(cab(d), [
              ['Unidades en proceso al final', ...deps(d).map((p, i) => H.out(k(i, 'if'), 'unid'))],
              ['% de avance en materia prima', ...deps(d).map((p, i) => H.num(`deptos.${i}.if_pct_mp`, { ph: '100' }))],
              ['% de avance en mano de obra', ...deps(d).map((p, i) => H.num(`deptos.${i}.if_pct_mod`))],
              ['% de avance en CIF', ...deps(d).map((p, i) => H.num(`deptos.${i}.if_pct_cif`, { ph: 'igual a MOD' }))],
            ])}<p class="muted" style="margin-top:8px">Escriban el porcentaje como número: 50 significa 50 %. Si dejan vacío el % de CIF, se usa el mismo de la mano de obra.</p></div>
          <div class="card"><h3>Tus cálculos</h3>${H.manual(MODULOS.procesos.pasos[2].claves(d), 'Producción equivalente')}</div>
          <div class="card"><h3>Producción equivalente del sistema</h3>${H.live('eu')}</div>`,
        claves: (d) => deps(d).flatMap((p, i) => [
          { grupo: nom(d, i) },
          ...(i ? [{ key: k(i, 'eu_ant'), label: 'Costo del departamento anterior', kind: 'unid' }] : []),
          { key: k(i, 'eu_mp'), label: 'Materia prima', kind: 'unid' },
          { key: k(i, 'eu_mod'), label: 'Mano de obra directa', kind: 'unid' },
          { key: k(i, 'eu_cif'), label: 'Costos indirectos de fabricación', kind: 'unid' },
        ]),
        resumen: (d, R) => visibleTodo(MODULOS.procesos.pasos[2], d, R) ? tablaEU(d, R) : '',
      },
      {
        id: 'costos', titulo: 'Costos y costo unitario',
        ejemplo: (d, R) => H.tabla(cab(d), [['Costo del departamento anterior', ...deps(d).map((p, i) => i ? `${M(R[k(i, 'c_ant')])} ÷ ${U(R[k(i, 'eu_ant')])} = <b>${M(R[k(i, 'cu_ant')])}</b>` : '—')], ...[['mp', 'Materia prima'], ['mod', 'Mano de obra directa'], ['cif', 'CIF']].map(([e, t]) => [t, ...deps(d).map((p, i) => `${M(R[k(i, 'c_' + e)])} ÷ ${U(R[k(i, 'eu_' + e)])} = <b>${M(R[k(i, 'cu_' + e)])}</b>`)]), { cls: 'total', c: ['Costo unitario acumulado', ...deps(d).map((p, i) => M(R[k(i, 'cu_total')]))] }]),
        intro: '<p>Se suman los costos de cada elemento (inventario inicial + costos del período) y se dividen entre su producción equivalente. En los departamentos siguientes también se reparte el <b>costo recibido del departamento anterior</b>.</p><p class="formula">Costo unitario del elemento = (Costo inventario inicial + Costo del período) ÷ Producción equivalente</p>',
        render: (d) => `
          ${conII(d) ? `<div class="card"><h3>Costos del inventario inicial en proceso</h3>
            ${H.tabla(cab(d), [
              ['Costo del departamento anterior (en el inventario inicial)', ...deps(d).map((p, i) => i ? H.num(`deptos.${i}.ii_ant`) : '<span class="muted">no aplica</span>')],
              ['Materia prima', ...deps(d).map((p, i) => H.num(`deptos.${i}.ii_mp`))],
              ['Mano de obra directa', ...deps(d).map((p, i) => H.num(`deptos.${i}.ii_mod`))],
              ['CIF', ...deps(d).map((p, i) => H.num(`deptos.${i}.ii_cif`))],
            ])}<p class="muted" style="margin-top:8px">El costo del departamento anterior que llega este mes se calcula solo; aquí va únicamente lo que traían las unidades en proceso del mes pasado.</p></div>` : ''}
          <div class="card"><h3>Costos del período</h3>
            ${H.tabla(cab(d), [
              ['Costo recibido del departamento anterior <small class="muted">(se calcula solo)</small>', ...deps(d).map((p, i) => i ? H.out(k(i, 'c_ant_recibido'), 'money') : '<span class="muted">no aplica</span>')],
              ['Materia prima', ...deps(d).map((p, i) => H.num(`deptos.${i}.mp`))],
              ['Mano de obra directa', ...deps(d).map((p, i) => H.num(`deptos.${i}.mod`))],
              ['Costos indirectos de fabricación', ...deps(d).map((p, i) => H.num(`deptos.${i}.cif`))],
            ])}</div>
          <div class="card"><h3>Tus cálculos</h3>${H.manual(MODULOS.procesos.pasos[3].claves(d), 'Costo unitario')}</div>
          <div class="card"><h3>Costos por departamento</h3>${H.live('costos')}</div>`,
        claves: (d) => deps(d).flatMap((p, i) => [
          { grupo: nom(d, i) },
          ...(i ? [{ key: k(i, 'cu_ant'), label: 'Costo unitario del departamento anterior' }] : []),
          { key: k(i, 'cu_mp'), label: 'Costo unitario de materia prima' },
          { key: k(i, 'cu_mod'), label: 'Costo unitario de mano de obra' },
          { key: k(i, 'cu_cif'), label: 'Costo unitario de CIF' },
          { key: k(i, 'cu_total'), label: 'Costo unitario acumulado (total)' },
        ]),
      },
      {
        id: 'distribucion', titulo: 'Distribución del costo',
        ejemplo: (d, R) => informeCostos(d, R),
        intro: '<p>Con el costo unitario se reparte el costo total del departamento entre lo que se terminó y lo que quedó en proceso. Lo terminado pasa al siguiente departamento (o a la bodega de productos terminados).</p><p class="formula">Costo transferido = Unidades terminadas × Costo unitario acumulado</p><p class="formula">Costo en proceso = Σ (Unidades equivalentes en proceso × Costo unitario de cada elemento)</p><p>La suma de los dos debe ser igual al total de costos por distribuir.</p>',
        render: (d) => `
          <div class="card"><h3>Tus cálculos</h3>${H.manual(MODULOS.procesos.pasos[4].claves(d), 'Distribución')}</div>
          <div class="card"><h3>Informe de costos de producción por departamento</h3>${H.live('informeCostos')}</div>`,
        claves: (d) => deps(d).flatMap((p, i) => [
          { grupo: nom(d, i) },
          { key: k(i, 'transferido'), label: i === deps(d).length - 1 ? 'Costo transferido a productos terminados' : 'Costo transferido al siguiente departamento' },
          { key: k(i, 'if_costo'), label: 'Costo del inventario final en proceso' },
        ]),
        resumen: (d, R) => visibleTodo(MODULOS.procesos.pasos[4], d, R) ? informeCostos(d, R) : '',
      },
      {
        id: 'estado', titulo: 'Estado de costos',
        ejemplo: (d, R) => `<div class="grid c2"><div>${estadoCostos(d, R)}</div><div>${estadoResultados(d, R)}</div></div>`,
        intro: '<p>El <b>estado de costos de producción y ventas</b> resume el período: parte de la materia prima utilizada, suma la mano de obra y los CIF, ajusta los inventarios de productos en proceso y de productos terminados y llega al costo de lo vendido.</p><p class="muted">Si no tienen el detalle de compras e inventarios de materia prima, déjenlos vacíos: se usa la materia prima cargada a los departamentos. El inventario final de productos terminados se valora por promedio ponderado.</p>',
        render: (d) => `
          <div class="card"><div class="grid c2">
            <div><h3>Materia prima (opcional)</h3>
              ${H.campo('Inventario inicial de materia prima', H.num('estado.inv_ini_mp'))}
              ${H.campo('Compras de materia prima', H.num('estado.compras_mp'))}
              ${H.campo('Inventario final de materia prima', H.num('estado.inv_fin_mp'))}</div>
            <div><h3>Productos terminados y ventas</h3>
              <div class="grid c2">${H.campo('Inv. inicial de terminados (unidades)', H.num('estado.inv_ini_pt_unid'))}
              ${H.campo('Inv. inicial de terminados (valor)', H.num('estado.inv_ini_pt_valor'))}</div>
              <div class="grid c2">${H.campo('Unidades vendidas', H.num('estado.vendidas'))}
              ${H.campo('Precio de venta por unidad', H.num('estado.precio'))}</div>
              <div class="grid c2">${H.campo('Gastos de administración', H.num('estado.gastos_admin'))}
              ${H.campo('Gastos de ventas', H.num('estado.gastos_ventas'))}</div></div>
          </div></div>
          <div class="card"><h3>Tus cálculos</h3>${H.manual(MODULOS.procesos.pasos[5].claves(d), 'Estado de costos')}</div>
          <div class="card">${H.live('estado')}</div>`,
        claves: () => [
          { key: 'e.mp_usada', label: 'Materia prima utilizada' },
          { key: 'e.costo_prod', label: 'Costo de producción del período' },
          { key: 'e.costo_terminados', label: 'Costo de los productos terminados' },
          { key: 'e.inv_fin_pt', label: 'Inventario final de productos terminados' },
          { key: 'e.costo_ventas', label: 'Costo de los productos vendidos' },
          { key: 'e.utilidad_bruta', label: 'Utilidad bruta' },
          { key: 'e.utilidad_op', label: 'Utilidad operacional' },
        ],
      },
      {
        id: 'asientos', titulo: 'Asientos contables',
        intro: '<p>Cada movimiento del costo se registra en la contabilidad. Los costos del período se cargan al <b>inventario de productos en proceso</b> de cada departamento; lo terminado pasa (se <b>transfiere</b>) al siguiente departamento y, del último, al <b>inventario de productos terminados</b>. Al vender, el costo sale de la bodega al <b>costo de ventas</b>.</p><p class="formula">Débito = Crédito en cada asiento</p>',
        render: (d) => `
          <div class="card"><h3>Tus cálculos</h3>${H.manual(MODULOS.procesos.pasos[6].claves(d), 'Valor del asiento')}</div>
          <div class="card"><h3>Asientos del mes</h3>${H.live('asientos')}</div>`,
        claves: (d) => [...deps(d).map((p, i) => ({ key: k(i, 'transferido'), label: i === deps(d).length - 1 ? 'Débito a inventario de productos terminados' : `Transferencia de ${nom(d, i)} a ${nom(d, i + 1)}` })),
          { key: 'e.costo_ventas', label: 'Débito a costo de ventas' }],
      },
    ],
    live: {
      asientos: (d, R) => asientos(d, R),
      avisoII: (d, R) => deps(d).map((p, i) => R[k(i, 'ii_igual_recibidas')] ? `<div class="aviso">${nom(d, i)}: las unidades en proceso al inicio son iguales a las recibidas del departamento anterior. Si escribieron allí las recibidas, bórrenlas: se suman solas y quedarían duplicadas.</div>` : '').join(''),
      cantidades: (d, R) => tablaCantidades(d, R) + deps(d).map((p, i) => R[k(i, 'terminadas')] < 0 ? `<div class="error">${nom(d, i)}: las unidades en proceso y perdidas superan las disponibles.</div>` : '').join(''),
      eu: (d, R) => tablaEU(d, R),
      costos: (d, R) => `<div class="grid c2"><div>${H.tabla(cab(d), [
          ['Costo del departamento anterior', ...deps(d).map((p, i) => i ? M(R[k(i, 'c_ant')]) : '—')],
          ['Materia prima', ...deps(d).map((p, i) => M(R[k(i, 'c_mp')]))],
          ['Mano de obra directa', ...deps(d).map((p, i) => M(R[k(i, 'c_mod')]))],
          ['CIF', ...deps(d).map((p, i) => M(R[k(i, 'c_cif')]))],
          { cls: 'total', c: ['Total por distribuir', ...deps(d).map((p, i) => M(R[k(i, 'costo_total')]))] },
          { cls: 'sub', c: ['Costo unitario acumulado', ...deps(d).map((p, i) => M(R[k(i, 'cu_total')]))] },
        ])}</div><div>${H.canvas('costoUnitario')}</div></div>`,
      informeCostos: (d, R) => informeCostos(d, R),
      estado: (d, R) => `${kpis(d, R)}<div class="grid c2"><div>${estadoCostos(d, R)}</div><div>${estadoResultados(d, R)}${H.canvas('composicion')}</div></div>`,
      informe: (d, R) => `${kpis(d, R)}<h3>Informe de costos de producción</h3>${informeCostos(d, R)}
        <div class="grid c2" style="margin-top:14px"><div>${estadoCostos(d, R)}</div><div>${estadoResultados(d, R)}</div></div>
        <div class="grid c2" style="margin-top:14px"><div>${H.canvas('costoUnitario')}</div><div>${H.canvas('composicion')}</div></div>
        <div style="margin-top:14px">${H.canvas('unidades')}</div>`,
    },
    charts: {
      costoUnitario: (d, R) => CH.bar(deps(d).map((p, i) => p.nombre || 'Depto ' + (i + 1)), [
        { label: 'Del depto anterior', data: deps(d).map((p, i) => R[k(i, 'cu_ant')]), backgroundColor: COLORES.ant },
        { label: 'Materia prima', data: deps(d).map((p, i) => R[k(i, 'cu_mp')]), backgroundColor: COLORES.mp },
        { label: 'Mano de obra', data: deps(d).map((p, i) => R[k(i, 'cu_mod')]), backgroundColor: COLORES.mod },
        { label: 'CIF', data: deps(d).map((p, i) => R[k(i, 'cu_cif')]), backgroundColor: COLORES.cif },
      ], { stacked: true, titulo: 'Cómo se acumula el costo unitario por departamento' }),
      composicion: (d, R) => CH.dona(['Materia prima', 'Mano de obra', 'CIF'], [R['e.mp_usada'], R['e.mod'], R['e.cif']],
        [COLORES.mp, COLORES.mod, COLORES.cif], { titulo: 'Composición del costo de producción del período' }),
      unidades: (d, R) => CH.bar(deps(d).map((p, i) => p.nombre || 'Depto ' + (i + 1)), [
        { label: 'Terminadas y transferidas', data: deps(d).map((p, i) => R[k(i, 'terminadas')]), backgroundColor: COLORES.serie[0] },
        { label: 'En proceso al final', data: deps(d).map((p, i) => R[k(i, 'if')]), backgroundColor: COLORES.serie[1] },
        { label: 'Perdidas', data: deps(d).map((p, i) => R[k(i, 'perdidas')]), backgroundColor: COLORES.serie[3] },
      ], { stacked: true, money: false, titulo: 'Flujo de unidades por departamento' }),
    },
  };
})();

function visibleTodo(paso, d, R) {
  return !EX.ocultar || paso.claves(d, R).every((c) => c.grupo || !vacio(EX.data.manual[c.key]));
}

/* ================================================================== PEDIDOS */
MODULOS.pedidos = (() => {
  const ords = (d) => d.ordenes || [];
  const BASES = [['horas_mod', 'Horas de mano de obra directa'], ['horas_maq', 'Horas máquina'], ['costo_mod', 'Costo de la mano de obra directa'], ['costo_mp', 'Costo de la materia prima'], ['unidades', 'Unidades producidas']];
  const ESTADOS = [['proceso', 'En proceso (queda en inventario de productos en proceso)'], ['terminada', 'Terminada, sin vender (inventario de terminados)'], ['vendida', 'Terminada y vendida']];
  const baseNom = (d) => (BASES.find((b) => b[0] === (d.cif || {}).base) || BASES[0])[1];
  const tasaKind = (d) => ['costo_mod', 'costo_mp'].includes((d.cif || {}).base) ? 'num' : 'money';
  const estNom = (e) => ({ proceso: 'En proceso', terminada: 'Terminada', vendida: 'Vendida' })[e] || 'Vendida';
  const k = (i, s) => 'o' + i + '.' + s;
  const onom = (d, i) => esc(ords(d)[i].numero || 'Orden ' + (i + 1));

  function hojas(d, R) {
    return H.tabla(['Orden', 'Cliente / producto', 'Estado', 'Unid.', 'Saldo inicial', 'MP', 'MOD', 'CIF aplicados', 'Costo total', 'Costo unitario', 'Precio', 'Utilidad'],
      [...ords(d).map((o, i) => [onom(d, i), esc([o.cliente, o.producto].filter(Boolean).join(' · ')), estNom(o.estado), U(Costos.n(o.unidades)),
        M(R[k(i, 'saldo')]), M(R[k(i, 'mp')]), M(R[k(i, 'mod')]), M(R[k(i, 'cif')]), `<b>${M(R[k(i, 'total')])}</b>`, M(R[k(i, 'cu')]), M(R[k(i, 'precio')]),
        `${M(R[k(i, 'utilidad')])} <small class="muted">(${F.pct(R[k(i, 'margen')])})</small>`]),
      { cls: 'total', c: ['Total', '', '', '', M(sumF(ords(d), (o, i) => R[k(i, 'saldo')])), M(sumF(ords(d), (o, i) => R[k(i, 'mp')])), M(sumF(ords(d), (o, i) => R[k(i, 'mod')])),
        M(R.cif_aplicados), M(sumF(ords(d), (o, i) => R[k(i, 'total')])), '', M(sumF(ords(d), (o, i) => R[k(i, 'precio')])), ''] }]);
  }
  function estado(d, R) {
    const det = R['e.detalle_mp'];
    let av = '';
    if (det && Math.abs(R['e.mp_diferencia']) >= 1) av = `<div class="aviso">Los materiales directos usados (${M(R['e.mp_usada'])}) no coinciden con las requisiciones cargadas a las órdenes (${M(R['e.mp_usada'] - R['e.mp_diferencia'])}).</div>`;
    return H.estadoLibro(R, {
      mat: det ? { ini: R['e.inv_ini_mp'], compras: R['e.compras_mp'], disp: R['e.mp_disponible'], fin: R['e.inv_fin_mp'] } : null,
      cifLabel: 'Costos indirectos aplicados',
      ppFinLabel: 'Menos: productos en proceso – final (órdenes en proceso)',
      ptFinLabel: 'Menos: productos terminados – final (órdenes terminadas sin vender)',
      ajuste: { label: R.variacion_cif >= 0 ? 'Más: costos indirectos subaplicados' : 'Menos: costos indirectos sobreaplicados', valor: R.variacion_cif, sin: R['e.costo_ventas_sin'] },
    }) + av;
  }
  function resultados(d, R) {
    return H.resultadosLibro(R, { ingresosLabel: 'Ingresos operacionales (órdenes vendidas)' });
  }
  function cifTabla(d, R) {
    return H.tabla(['CIF', 'Valor'], [['CIF reales del período', M(R.cif_reales)], ['CIF aplicados a las órdenes', M(R.cif_aplicados)],
      { cls: 'total', c: [R.variacion_cif > 0 ? 'CIF subaplicados (reales mayores: se suman al costo de ventas)' : R.variacion_cif < 0 ? 'CIF sobreaplicados (aplicados mayores: se restan del costo de ventas)' : 'Sin variación', M(Math.abs(R.variacion_cif))] }]);
  }

  return {
    ejemploNombre: 'Muebles El Roble',
    calc: Costos.calc.pedidos,
    pasos: [
      {
        id: 'tasa', titulo: 'Tasa presupuestada de CIF',
        ejemplo: (d, R) => `<p>${esc(baseNom(d))}: CIF presupuestados ${M(Costos.n(d.cif.presupuesto))} ÷ ${U(Costos.n(d.cif.base_presupuestada))} = <b>${F.any(R.tasa, tasaKind(d))}</b> por cada unidad de la base.</p>`,
        intro: '<p><b>Costeo por órdenes de trabajo (pedidos):</b> cada pedido se costea por separado en su <b>hoja de costos</b>. La materia prima y la mano de obra se cargan con lo que realmente consumió la orden; los CIF se aplican con una <b>tasa presupuestada</b>.</p><p class="formula">Tasa CIF = CIF presupuestados ÷ Base presupuestada</p>',
        render: (d) => `
          <div class="card"><div class="grid c2">${H.campo('Período', H.txt('general.periodo', { ph: 'Ej. Marzo' }))}</div>
            ${H.campo('Enunciado o situación de la empresa', H.area('general.enunciado', 'Copien aquí el enunciado o describan su empresa'))}</div>
          <div class="card"><h3>Presupuesto de CIF</h3><div class="grid c3">
            ${H.campo('Base para aplicar los CIF', H.sel('cif.base', BASES))}
            ${H.campo('CIF presupuestados del período', H.num('cif.presupuesto'))}
            ${H.campo('Base presupuestada (' + esc(baseNom(d).toLowerCase()) + ')', H.num('cif.base_presupuestada'))}</div></div>
          <div class="card"><h3>Tus cálculos</h3>${H.manual(MODULOS.pedidos.pasos[0].claves(d), 'Tasa')}</div>`,
        claves: (d) => [{ key: 'tasa', label: 'Tasa presupuestada de CIF (por cada unidad de la base)', kind: tasaKind(d) }],
        resumen: (d) => `<p>Base: <b>${esc(baseNom(d))}</b> · CIF presupuestados: <b>${M(Costos.n((d.cif || {}).presupuesto))}</b> · Base presupuestada: <b>${U(Costos.n((d.cif || {}).base_presupuestada))}</b></p>`,
      },
      {
        id: 'ordenes', titulo: 'Requisiciones y tiempo',
        intro: '<p>Registren cada orden con sus <b>requisiciones de materia prima</b> y las <b>horas de mano de obra</b> trabajadas (tarjetas de tiempo). Indiquen si al final del período la orden quedó en proceso, terminada o vendida.</p>',
        render: (d) => ords(d).map((o, i) => `
          <div class="card">
            <div class="seccion-titulo"><h3>Orden ${onom(d, i)}</h3><span class="spacer"></span>${H.del('ordenes', i, 'Quitar orden')}</div>
            <div class="grid c3">
              ${H.campo('Número de orden', H.txt(`ordenes.${i}.numero`))}
              ${H.campo('Cliente', H.txt(`ordenes.${i}.cliente`))}
              ${H.campo('Producto', H.txt(`ordenes.${i}.producto`))}
              ${H.campo('Unidades del pedido', H.num(`ordenes.${i}.unidades`))}
              ${H.campo('Precio de venta total del pedido', H.num(`ordenes.${i}.precio`))}
              ${H.campo('Estado al cierre del período', H.sel(`ordenes.${i}.estado`, ESTADOS))}
              ${H.campo('Costo acumulado de períodos anteriores (si venía en proceso)', H.num(`ordenes.${i}.saldo_ini`))}
              ${(d.cif || {}).base === 'horas_maq' ? H.campo('Horas máquina usadas', H.num(`ordenes.${i}.horas_maq`)) : ''}
            </div>
            <div class="grid c2">
              <div><h4>Materiales directos (requisiciones de materias primas)</h4>
                <table><thead><tr><th>Material</th><th class="n">Cantidad</th><th class="n">Valor unitario</th><th class="n">Subtotal</th><th></th></tr></thead><tbody>
                ${(o.mp || []).map((r, j) => `<tr><td class="ancho">${H.txt(`ordenes.${i}.mp.${j}.desc`)}</td><td>${H.num(`ordenes.${i}.mp.${j}.cant`, { cls: 'corto' })}</td><td>${H.num(`ordenes.${i}.mp.${j}.valor`, { cls: 'corto' })}</td>
                  <td class="n">${M(Costos.n(r.cant) * Costos.n(r.valor))}</td><td>${H.del(`ordenes.${i}.mp`, j)}</td></tr>`).join('')}
                </tbody></table>${H.add(`ordenes.${i}.mp`, 'Agregar material')}</div>
              <div><h4>Mano de obra directa (tarjetas de tiempo)</h4>
                <table><thead><tr><th>Operario / labor</th><th class="n">Horas</th><th class="n">Valor hora</th><th class="n">Subtotal</th><th></th></tr></thead><tbody>
                ${(o.mod || []).map((r, j) => `<tr><td class="ancho">${H.txt(`ordenes.${i}.mod.${j}.desc`)}</td><td>${H.num(`ordenes.${i}.mod.${j}.horas`, { cls: 'corto' })}</td><td>${H.num(`ordenes.${i}.mod.${j}.tarifa`, { cls: 'corto' })}</td>
                  <td class="n">${M(Costos.n(r.horas) * Costos.n(r.tarifa))}</td><td>${H.del(`ordenes.${i}.mod`, j)}</td></tr>`).join('')}
                </tbody></table>${H.add(`ordenes.${i}.mod`, 'Agregar labor')}</div>
            </div>
          </div>`).join('') + `<div class="card">${H.add('ordenes', 'Agregar orden de trabajo', { numero: 'OP-' + String(ords(d).length + 1).padStart(3, '0'), estado: 'proceso', mp: [{}], mod: [{}] })}</div>`,
        resumen: (d) => H.tabla(['Orden', 'Cliente', 'Producto', 'Unidades', 'Estado'], ords(d).map((o, i) => [onom(d, i), esc(o.cliente || ''), esc(o.producto || ''), U(Costos.n(o.unidades)), estNom(o.estado)])),
      },
      {
        id: 'hojas', titulo: 'Hojas de costos',
        ejemplo: (d, R) => hojas(d, R),
        intro: '<p>La <b>hoja de costos</b> de cada orden suma la materia prima, la mano de obra y los CIF aplicados (base consumida × tasa). El costo unitario es el costo total entre las unidades del pedido.</p><p class="formula">CIF aplicados = Base consumida por la orden × Tasa presupuestada</p>',
        render: (d) => `
          <div class="card"><h3>Tus cálculos</h3>${H.manual(MODULOS.pedidos.pasos[2].claves(d), 'Hoja de costos')}</div>
          <div class="card"><h3>Hojas de costos del sistema</h3>${H.live('hojas')}</div>`,
        claves: (d) => ords(d).flatMap((o, i) => [
          { grupo: 'Orden ' + (o.numero || i + 1) },
          { key: k(i, 'mp'), label: 'Materia prima' }, { key: k(i, 'mod'), label: 'Mano de obra directa' },
          { key: k(i, 'cif'), label: 'CIF aplicados' }, { key: k(i, 'total'), label: 'Costo total de la orden' },
          { key: k(i, 'cu'), label: 'Costo unitario' },
        ]),
      },
      {
        id: 'estado', titulo: 'CIF y estado de costos',
        ejemplo: (d, R) => `${cifTabla(d, R)}<div class="grid c2" style="margin-top:10px"><div>${estado(d, R)}</div><div>${resultados(d, R)}</div></div>`,
        intro: '<p>Al cierre se comparan los <b>CIF reales</b> con los <b>aplicados</b>. Si los reales son mayores hay CIF <b>subaplicados</b> (se suman al costo de ventas); si son menores, <b>sobreaplicados</b> (se restan). Luego se prepara el estado de costos.</p>',
        render: (d) => `
          <div class="card"><div class="grid c3">
            ${H.campo('CIF reales del período', H.num('cif.reales'))}
            ${H.campo('Inventario inicial de materia prima (opcional)', H.num('estado.inv_ini_mp'))}
            ${H.campo('Compras de materia prima (opcional)', H.num('estado.compras_mp'))}
            ${H.campo('Inventario final de materia prima (opcional)', H.num('estado.inv_fin_mp'))}
            ${H.campo('Inventario inicial de productos terminados', H.num('estado.inv_ini_pt'))}
            ${H.campo('Otras ventas (del inventario inicial)', H.num('estado.otras_ventas'))}
            ${H.campo('Gastos de administración', H.num('estado.gastos_admin'))}
            ${H.campo('Gastos de ventas', H.num('estado.gastos_ventas'))}
          </div></div>
          <div class="card"><h3>Tus cálculos</h3>
            <p class="muted">La variación se escribe con signo: positiva si los CIF quedaron subaplicados, negativa si quedaron sobreaplicados.</p>
            ${H.manual(MODULOS.pedidos.pasos[3].claves(d), 'Concepto')}</div>
          <div class="card">${H.live('estado')}</div>`,
        claves: () => [
          { key: 'cif_aplicados', label: 'Total CIF aplicados' }, { key: 'variacion_cif', label: 'Variación de CIF (reales − aplicados)' },
          { key: 'e.costo_prod', label: 'Costo de producción del período' }, { key: 'e.costo_terminados', label: 'Costo de los productos terminados' },
          { key: 'e.costo_ventas', label: 'Costo de ventas ajustado' }, { key: 'e.utilidad_bruta', label: 'Utilidad bruta' }, { key: 'e.utilidad_op', label: 'Utilidad operacional' },
        ],
      },
    ],
    live: {
      hojas: (d, R) => `${hojas(d, R)}<div class="grid c2" style="margin-top:14px"><div>${H.canvas('ordenes')}</div><div>${H.canvas('precioCosto')}</div></div>`,
      estado: (d, R) => `${H.kpis([['Tasa CIF', F.any(R.tasa, tasaKind(d))], ['CIF aplicados', M(R.cif_aplicados)], ['Costo de ventas ajustado', M(R['e.costo_ventas'])], ['Utilidad operacional', M(R['e.utilidad_op'])]])}
        ${cifTabla(d, R)}<div class="grid c2" style="margin-top:14px"><div>${estado(d, R)}</div><div>${resultados(d, R)}${H.canvas('composicion')}</div></div>`,
      informe: (d, R) => `${H.kpis([['Órdenes', R.n_ordenes], ['Tasa CIF', F.any(R.tasa, tasaKind(d))], ['Costo de producción', M(R['e.costo_prod'])], ['Costo de ventas ajustado', M(R['e.costo_ventas'])], ['Utilidad operacional', M(R['e.utilidad_op'])]])}
        <h3>Hojas de costos</h3>${hojas(d, R)}<div style="margin-top:14px">${cifTabla(d, R)}</div>
        <div class="grid c2" style="margin-top:14px"><div>${estado(d, R)}</div><div>${resultados(d, R)}</div></div>
        <div class="grid c2" style="margin-top:14px"><div>${H.canvas('ordenes')}</div><div>${H.canvas('precioCosto')}</div></div>`,
    },
    charts: {
      ordenes: (d, R) => CH.bar(ords(d).map((o, i) => o.numero || 'Orden ' + (i + 1)), [
        { label: 'Saldo inicial', data: ords(d).map((o, i) => R[k(i, 'saldo')]), backgroundColor: COLORES.ant },
        { label: 'Materia prima', data: ords(d).map((o, i) => R[k(i, 'mp')]), backgroundColor: COLORES.mp },
        { label: 'Mano de obra', data: ords(d).map((o, i) => R[k(i, 'mod')]), backgroundColor: COLORES.mod },
        { label: 'CIF aplicados', data: ords(d).map((o, i) => R[k(i, 'cif')]), backgroundColor: COLORES.cif },
      ], { stacked: true, titulo: 'Costo de cada orden por elemento' }),
      precioCosto: (d, R) => CH.bar(ords(d).map((o, i) => o.numero || 'Orden ' + (i + 1)), [
        { label: 'Costo total', data: ords(d).map((o, i) => R[k(i, 'total')]), backgroundColor: COLORES.serie[0] },
        { label: 'Precio de venta', data: ords(d).map((o, i) => R[k(i, 'precio')]), backgroundColor: COLORES.serie[1] },
      ], { titulo: 'Costo frente a precio de venta' }),
      composicion: (d, R) => CH.dona(['Materia prima', 'Mano de obra', 'CIF aplicados'], [R['e.mp_usada'], R['e.mod'], R['e.cif']], [COLORES.mp, COLORES.mod, COLORES.cif], { titulo: 'Composición del costo de producción' }),
    },
  };
})();

/* ================================================================== ESTÁNDAR */
MODULOS.estandar = (() => {
  const mp = (d) => d.mp || [], mod = (d) => d.mod || [];
  const nm = (r, i, t) => esc(r.nombre || t + ' ' + (i + 1));

  function hoja(d, R) {
    return H.tabla(['Elemento', 'Cantidad estándar', 'Precio / tarifa estándar', 'Costo estándar por unidad'], [
      { grupo: 'Materia prima' },
      ...mp(d).map((r, i) => [nm(r, i, 'Material'), `${F.num(Costos.n(r.cant_std))} ${esc(r.unidad || '')}`, M(Costos.n(r.precio_std)), M(R['mp' + i + '.std_u'])]),
      { cls: 'sub', c: ['Total materia prima', '', '', M(R.mp_u)] },
      { grupo: 'Mano de obra directa' },
      ...mod(d).map((r, i) => [nm(r, i, 'Operación'), F.num(Costos.n(r.horas_std)) + ' h', M(Costos.n(r.tarifa_std)), M(R['mod' + i + '.std_u'])]),
      { cls: 'sub', c: ['Total mano de obra', F.num(R.h_std_u) + ' h', '', M(R.mod_u)] },
      { grupo: 'Costos indirectos de fabricación' },
      ['CIF fijos', F.num(R.h_std_u) + ' h', M(R.tasa_fija), M(R.cif_fijo_u)],
      ['CIF variables', F.num(R.h_std_u) + ' h', M(R.tasa_var), M(R.cif_var_u)],
      { cls: 'sub', c: ['Total CIF', '', M(R.tasa), M(R.cif_u)] },
      { cls: 'total', c: ['COSTO ESTÁNDAR POR UNIDAD', '', '', M(R.std_u)] },
    ]);
  }
  function variaciones(d, R) {
    return H.tabla(['Elemento', 'Estándar', 'Real', 'Variación de precio / tarifa / presupuesto', 'Variación de cantidad / eficiencia / capacidad', 'Variación total'], [
      { grupo: 'Materia prima' },
      ...mp(d).map((r, i) => [nm(r, i, 'Material'), M(R['mp' + i + '.std']), M(R['mp' + i + '.real']), H.var(R['mp' + i + '.vp']), H.var(R['mp' + i + '.vq']), H.var(R['mp' + i + '.vt'])]),
      { grupo: 'Mano de obra directa' },
      ...mod(d).map((r, i) => [nm(r, i, 'Operación'), M(R['mod' + i + '.std']), M(R['mod' + i + '.real']), H.var(R['mod' + i + '.vt']), H.var(R['mod' + i + '.ve']), H.var(R['mod' + i + '.vtot'])]),
      { grupo: 'CIF' },
      ['CIF', M(R.cif_aplicado), M(R.cif_real), H.var(R.cif_vppto), `${H.var(R.cif_vcap)} cap. · ${H.var(R.cif_vefi)} efic.`, H.var(R.cif_vtot)],
      { cls: 'total', c: ['TOTAL', M(R.total_std), M(R.total_real), '', '', H.var(R.total_var)] },
    ]) + '<p class="muted" style="margin-top:6px">D = desfavorable (el real costó más que el estándar) · F = favorable (costó menos).</p>';
  }
  function cifProc(d, R) {
    if (R.flexible) {
      return `<div class="grid c2"><div><h4>Presupuesto flexible · 3 variaciones</h4>${H.tabla(['Concepto', 'Valor'], [
        [`Tasa total ${M(R.tasa)} = fija ${M(R.tasa_fija)} + variable ${M(R.tasa_var)} por hora`, ''],
        ['CIF reales', M(R.cif_real)],
        [`Presupuesto de CIF fijos (${M(R.tasa_fija)} × ${U(R.h_ppto)} h de capacidad normal)`, M(R.cif_fijo)],
        [`Presupuesto ajustado a horas reales (${M(R.cif_fijo)} + ${M(R.tasa_var)} × ${U(R.h_real)} h)`, M(R.cif_ppto_ajustado)],
        ['Variación de presupuesto = reales − presupuesto ajustado', H.var(R.cif_vppto)],
        [`Variación de capacidad = presupuesto ajustado − ${M(R.tasa)} × ${U(R.h_real)} h reales`, H.var(R.cif_vcap)],
        [`Variación de eficiencia = (${U(R.h_real)} h reales − ${U(R.h_std)} h estándar) × ${M(R.tasa)}`, H.var(R.cif_vefi)],
        { cls: 'total', c: ['Variación total = reales − aplicados', H.var(R.cif_vtot)] }])}</div>
        <div><p class="muted">CIF aplicados = ${U(R.h_std)} h estándar × ${M(R.tasa)} = ${M(R.cif_aplicado)}</p>
        <p class="muted">Positiva = desfavorable (D) · negativa = favorable (F).</p></div></div>`;
    }
    return `<div class="grid c2"><div><h4>Procedimiento de 3 variaciones</h4>${H.tabla(['Concepto', 'Valor'], [
        ['CIF reales', M(R.cif_real)], ['CIF presupuestados', M(R.cif_ppto)], ['Variación de presupuesto', H.var(R.cif_vppto)],
        [`Variación de capacidad: (${U(R.h_ppto)} h ppto − ${U(R.h_real)} h reales) × ${M(R.tasa)}`, H.var(R.cif_vcap)],
        [`Variación de eficiencia: (${U(R.h_real)} h reales − ${U(R.h_std)} h estándar) × ${M(R.tasa)}`, H.var(R.cif_vefi)],
        { cls: 'total', c: ['Variación total de CIF', H.var(R.cif_vtot)] }])}</div>
      <div><h4>Procedimiento de 2 variaciones</h4>${H.tabla(['Concepto', 'Valor'], [
        ['Variación de presupuesto (reales − presupuestados)', H.var(R.cif_vppto)],
        [`Variación de capacidad: (${U(R.h_ppto)} h ppto − ${U(R.h_std)} h estándar) × ${M(R.tasa)}`, H.var(R.cif_vcap2)],
        { cls: 'total', c: ['Variación total de CIF', H.var(R.cif_vppto + R.cif_vcap2)] }])}
        <p class="muted">CIF aplicados = ${U(R.h_std)} h estándar × ${M(R.tasa)} = ${M(R.cif_aplicado)}</p></div></div>`;
  }
  const kp = (R) => H.kpis([['Costo estándar unitario', M(R.std_u)], ['Costo real unitario', M(R.real_u)], ['Unidades reales', U(R.U)], ['Variación neta', H.var(R.total_var)]]);

  return {
    ejemploNombre: 'Producto A (archivo COSTO ESTÁNDAR)',
    calc: Costos.calc.estandar,
    pasos: [
      {
        id: 'hoja', titulo: 'Hoja de costo estándar',
        ejemplo: (d, R) => hoja(d, R),
        intro: '<p><b>Costo estándar:</b> es el costo planeado de una unidad, calculado antes de producir con estudios técnicos. Se predetermina la materia prima (cantidad y precio), la mano de obra (tiempo y tarifa) y los CIF (con una tasa sobre la capacidad normal).</p><p class="formula">Producción presupuestada = Ventas + Inventario final deseado − Inventario inicial</p><p class="formula">Tasa CIF = CIF presupuestados ÷ Horas presupuestadas (producción presupuestada × horas estándar por unidad)</p>',
        render: (d) => `
          <div class="card"><div class="grid c2">${H.campo('Producto', H.txt('general.producto'))}${H.campo('Unidad de producto', H.txt('general.unidad', { ph: 'unidad' }))}</div>
            ${H.campo('Enunciado', H.area('general.enunciado', 'Copien aquí el enunciado o describan su producto'))}</div>
          <div class="card"><h3>Materia prima estándar por unidad</h3>
            <table><thead><tr><th>Material</th><th>Unidad de medida</th><th class="n">Cantidad por unidad</th><th class="n">Precio estándar</th><th class="n">Costo por unidad</th><th></th></tr></thead><tbody>
            ${mp(d).map((r, i) => `<tr><td class="ancho">${H.txt(`mp.${i}.nombre`)}</td><td>${H.txt(`mp.${i}.unidad`, { ph: 'kilo' })}</td><td>${H.num(`mp.${i}.cant_std`, { cls: 'corto' })}</td><td>${H.num(`mp.${i}.precio_std`, { cls: 'corto' })}</td><td class="n">${H.out('mp' + i + '.std_u', 'money')}</td><td>${H.del('mp', i)}</td></tr>`).join('')}
            </tbody></table>${H.add('mp', 'Agregar material')}</div>
          <div class="card"><h3>Mano de obra estándar por unidad</h3>
            <table><thead><tr><th>Operación / departamento</th><th class="n">Horas por unidad</th><th class="n">Tarifa estándar por hora</th><th class="n">Costo por unidad</th><th></th></tr></thead><tbody>
            ${mod(d).map((r, i) => `<tr><td class="ancho">${H.txt(`mod.${i}.nombre`)}</td><td>${H.num(`mod.${i}.horas_std`, { cls: 'corto' })}</td><td>${H.num(`mod.${i}.tarifa_std`, { cls: 'corto' })}</td><td class="n">${H.out('mod' + i + '.std_u', 'money')}</td><td>${H.del('mod', i)}</td></tr>`).join('')}
            </tbody></table>${H.add('mod', 'Agregar operación')}</div>
          <div class="card"><div class="grid c2">
            <div><h3>Presupuesto de producción</h3>
              ${H.campo('Unidades a vender (presupuesto de ventas)', H.num('ppto.ventas'))}
              ${H.campo('(+) Inventario final deseado', H.num('ppto.inv_final'))}
              ${H.campo('(−) Inventario inicial', H.num('ppto.inv_inicial'))}</div>
            <div><h3>CIF presupuestados</h3>
              ${H.campo('CIF fijos presupuestados', H.num('cif.presupuesto_fijo'))}
              ${H.campo('CIF variables presupuestados', H.num('cif.presupuesto_variable'))}
              <p class="muted">La base de distribución son las horas de mano de obra directa presupuestadas.</p></div></div></div>
          <div class="card"><h3>Tus cálculos</h3>${H.manual(MODULOS.estandar.pasos[0].claves(d), 'Hoja de costo estándar')}</div>
          <div class="card"><h3>Hoja de costo estándar del sistema</h3>${H.live('hoja')}</div>`,
        claves: () => [
          { key: 'ppto_unid', label: 'Producción presupuestada (unidades)', kind: 'unid' },
          { key: 'h_ppto', label: 'Horas de MOD presupuestadas', kind: 'unid' },
          { key: 'tasa', label: 'Tasa de CIF por hora' },
          { key: 'mp_u', label: 'Materia prima estándar por unidad' },
          { key: 'mod_u', label: 'Mano de obra estándar por unidad' },
          { key: 'cif_u', label: 'CIF estándar por unidad' },
          { key: 'std_u', label: 'Costo estándar total por unidad' },
        ],
        resumen: (d, R) => visibleTodo(MODULOS.estandar.pasos[0], d, R) ? hoja(d, R) : '',
      },
      {
        id: 'real', titulo: 'Producción real',
        intro: '<p>Registren lo que <b>realmente</b> pasó: unidades producidas, cantidades de material usadas, horas trabajadas, precios y tarifas pagadas y CIF reales. El estándar permitido para la producción real es la cantidad estándar por unidad × unidades reales.</p><p class="formula">Cantidad estándar permitida = Cantidad estándar por unidad × Unidades reales</p>',
        render: (d) => `
          <div class="card"><div class="grid c3">${H.campo('Unidades realmente producidas', H.num('real.unidades'))}${H.campo('CIF reales del período', H.num('cif.reales'))}</div></div>
          <div class="card"><h3>Materia prima real (total del período)</h3>
            <table><thead><tr><th>Material</th><th class="n">Cantidad real usada</th><th class="n">Precio real</th><th class="n">Costo real</th></tr></thead><tbody>
            ${mp(d).map((r, i) => `<tr><td>${nm(r, i, 'Material')}</td><td>${H.num(`mp.${i}.cant_real`, { cls: 'corto' })}</td><td>${H.num(`mp.${i}.precio_real`, { cls: 'corto' })}</td><td class="n">${H.out('mp' + i + '.real', 'money')}</td></tr>`).join('')}
            </tbody></table></div>
          <div class="card"><h3>Mano de obra real (total del período)</h3>
            <table><thead><tr><th>Operación</th><th class="n">Horas reales</th><th class="n">Tarifa real</th><th class="n">Costo real</th></tr></thead><tbody>
            ${mod(d).map((r, i) => `<tr><td>${nm(r, i, 'Operación')}</td><td>${H.num(`mod.${i}.horas_real`, { cls: 'corto' })}</td><td>${H.num(`mod.${i}.tarifa_real`, { cls: 'corto' })}</td><td class="n">${H.out('mod' + i + '.real', 'money')}</td></tr>`).join('')}
            </tbody></table></div>
          <div class="card"><h3>Tus cálculos</h3>${H.manual(MODULOS.estandar.pasos[1].claves(d), 'Estándar permitido')}</div>
          <div class="card"><h3>Estándar frente a real</h3>${H.live('real')}</div>`,
        claves: (d) => [
          ...mp(d).map((r, i) => ({ key: 'mp' + i + '.qe', label: 'Cantidad estándar permitida de ' + nm(r, i, 'material'), kind: 'unid' })),
          ...mod(d).map((r, i) => ({ key: 'mod' + i + '.he', label: 'Horas estándar permitidas de ' + nm(r, i, 'operación'), kind: 'unid' })),
          { key: 'total_std', label: 'Costo estándar de la producción real' },
          { key: 'total_real', label: 'Costo real de la producción' },
        ],
      },
      {
        id: 'var_mp', titulo: 'Variaciones de MP y MOD',
        ejemplo: (d, R) => variaciones(d, R),
        intro: '<p>Se separa la diferencia entre lo real y lo estándar en dos causas: <b>precio</b> (se pagó distinto) y <b>cantidad</b> (se usó distinto).</p><p class="formula">MP precio = (Precio real − Precio estándar) × Cantidad real</p> <p class="formula">MP cantidad = (Cantidad real − Cantidad estándar) × Precio estándar</p><p class="formula">MOD tarifa = (Tarifa real − Tarifa estándar) × Horas reales</p> <p class="formula">MOD eficiencia = (Horas reales − Horas estándar) × Tarifa estándar</p><p><b>Signo:</b> escriban la variación positiva si es desfavorable (D) y negativa si es favorable (F).</p>',
        render: (d) => `
          <div class="card"><h3>Tus cálculos</h3>${H.manual(MODULOS.estandar.pasos[2].claves(d), 'Variación')}</div>
          <div class="card"><h3>Variaciones del sistema</h3>${H.live('varmp')}</div>`,
        claves: (d) => [
          ...mp(d).flatMap((r, i) => [{ grupo: 'Materia prima: ' + (r.nombre || 'material ' + (i + 1)) },
            { key: 'mp' + i + '.vp', label: 'Variación de precio' }, { key: 'mp' + i + '.vq', label: 'Variación de cantidad' }]),
          ...mod(d).flatMap((r, i) => [{ grupo: 'Mano de obra: ' + (r.nombre || 'operación ' + (i + 1)) },
            { key: 'mod' + i + '.vt', label: 'Variación de tarifa (precio)' }, { key: 'mod' + i + '.ve', label: 'Variación de eficiencia (cantidad)' }]),
        ],
      },
      {
        id: 'var_cif', titulo: 'Variaciones de CIF',
        ejemplo: (d, R) => cifProc(d, R),
        intro: '<p>Para los CIF se comparan los reales con los aplicados (horas estándar × tasa) y la diferencia se explica en tres partes: <b>presupuesto</b>, <b>capacidad</b> y <b>eficiencia</b>. Elijan abajo el método (en la sesión 12 se usa el presupuesto flexible); debajo aparecen sus fórmulas.</p><p class="formula">Variación total = CIF reales − CIF aplicados</p><p><b>Signo:</b> positiva = desfavorable, negativa = favorable.</p>',
        render: (d) => `
          <div class="card">${H.campo('Método para las variaciones de CIF', H.sel('cif.metodo', [['', 'Presupuesto fijo (archivo COSTO ESTÁNDAR)'], ['flexible', 'Presupuesto flexible: tasa fija + variable (sesión 12)']]))}
            <p class="muted">${(d.cif || {}).metodo === 'flexible' ? 'Presupuesto = reales − (fijos + tasa variable × horas reales) · Capacidad = presupuesto ajustado − tasa × horas reales · Eficiencia = (horas reales − horas estándar) × tasa.' : 'Presupuesto = reales − presupuestados · Capacidad = (horas presupuestadas − horas reales) × tasa · Eficiencia = (horas reales − horas estándar) × tasa.'}</p></div>
          <div class="card"><h3>Tus cálculos</h3>${H.manual(MODULOS.estandar.pasos[3].claves(d), 'Variación de CIF')}</div>
          <div class="card"><h3>Variaciones de CIF del sistema</h3>${H.live('varcif')}</div>`,
        claves: (d) => [
          ...((d && (d.cif || {}).metodo === 'flexible') ? [{ key: 'cif_fijo', label: 'Presupuesto de CIF fijos' }, { key: 'cif_ppto_ajustado', label: 'Presupuesto ajustado a horas reales' }] : []),
          { key: 'cif_aplicado', label: 'CIF aplicados (estándar)' }, { key: 'cif_vppto', label: 'Variación de presupuesto' },
          { key: 'cif_vcap', label: 'Variación de capacidad' }, { key: 'cif_vefi', label: 'Variación de eficiencia' },
          { key: 'cif_vtot', label: 'Variación total de CIF' },
        ],
      },
    ],
    live: {
      hoja: (d, R) => hoja(d, R),
      real: (d, R) => `${H.tabla(['Elemento', 'Estándar permitido', 'Real', 'Diferencia'], [
          ['Materia prima', M(R.mp_std), M(R.mp_real), H.var(R.mp_vt)], ['Mano de obra directa', M(R.mod_std), M(R.mod_real), H.var(R.mod_vtot)],
          ['CIF', M(R.cif_aplicado), M(R.cif_real), H.var(R.cif_vtot)], { cls: 'total', c: ['Total', M(R.total_std), M(R.total_real), H.var(R.total_var)] }])}
        <div style="margin-top:14px">${H.canvas('stdReal')}</div>`,
      varmp: (d, R) => `${variaciones(d, R)}<div style="margin-top:14px">${H.canvas('variaciones', true)}</div>`,
      varcif: (d, R) => `${cifProc(d, R)}<div style="margin-top:14px">${H.canvas('variaciones', true)}</div>`,
      informe: (d, R) => `${kp(R)}<h3>Hoja de costo estándar</h3>${hoja(d, R)}<h3 style="margin-top:14px">Resumen de variaciones</h3>${variaciones(d, R)}
        <div style="margin-top:14px">${cifProc(d, R)}</div>
        <div class="grid c2" style="margin-top:14px"><div>${H.canvas('stdReal')}</div><div>${H.canvas('variaciones')}</div></div>`,
    },
    charts: {
      stdReal: (d, R) => CH.bar(['Materia prima', 'Mano de obra', 'CIF'], [
        { label: 'Estándar', data: [R.mp_std, R.mod_std, R.cif_aplicado], backgroundColor: COLORES.serie[0] },
        { label: 'Real', data: [R.mp_real, R.mod_real, R.cif_real], backgroundColor: COLORES.serie[1] },
      ], { titulo: 'Costo estándar frente a costo real' }),
      variaciones: (d, R) => {
        const items = [
          ...mp(d).flatMap((r, i) => [[`MP precio · ${r.nombre || i + 1}`, R['mp' + i + '.vp']], [`MP cantidad · ${r.nombre || i + 1}`, R['mp' + i + '.vq']]]),
          ...mod(d).flatMap((r, i) => [[`MOD tarifa · ${r.nombre || i + 1}`, R['mod' + i + '.vt']], [`MOD eficiencia · ${r.nombre || i + 1}`, R['mod' + i + '.ve']]]),
          ['CIF presupuesto', R.cif_vppto], ['CIF capacidad', R.cif_vcap], ['CIF eficiencia', R.cif_vefi],
        ];
        const cfg = CH.bar(items.map((x) => x[0]), [{ label: 'Variación (+ desfavorable, − favorable)', data: items.map((x) => x[1]), backgroundColor: items.map((x) => x[1] > 0 ? COLORES.mal : COLORES.ok) }],
          { horizontal: true, titulo: 'Variaciones: rojo = desfavorable, verde = favorable' });
        cfg.options.plugins.tooltip.callbacks.label = (c) => `${c.raw > 0 ? 'Desfavorable' : 'Favorable'}: ${M(Math.abs(c.raw))}`;
        cfg.options.scales.x.beginAtZero = false;
        return cfg;
      },
    },
  };
})();

/* ================================================================== ABC */
MODULOS.abc = (() => {
  const rec = (d) => d.recursos || [], act = (d) => d.actividades || [], obj = (d) => d.objetos || [];
  const an = (d, j) => esc(act(d)[j].nombre || 'Actividad ' + (j + 1));
  const on = (d, m) => esc(obj(d)[m].nombre || 'Objeto ' + (m + 1));

  function matriz(d, R) {
    return H.tabla(['Recurso', 'Valor', ...act(d).map((a, j) => an(d, j))], [
      ...rec(d).map((r, i) => [esc(r.nombre || 'Recurso ' + (i + 1)), M(Costos.n(r.valor)), ...act(d).map((a, j) => M(R['r' + i + '.a' + j]))]),
      { cls: 'total', c: ['Costo de cada actividad', M(R.total_recursos), ...act(d).map((a, j) => M(R['a' + j + '.costo']))] },
    ]);
  }
  function asignacion(d, R) {
    return H.tabla(['Actividad', 'Direccionador', 'Tasa por direccionador', ...obj(d).map((o, m) => on(d, m))], [
      ...act(d).map((a, j) => [an(d, j), esc(a.inductor || ''), M(R['a' + j + '.tasa']), ...obj(d).map((o, m) => M(R['a' + j + '.o' + m]))]),
      { cls: 'total', c: ['Costo total por objeto', '', '', ...obj(d).map((o, m) => M(R['o' + m + '.costo']))] },
    ]);
  }
  function precios(d, R) {
    return H.tabla(['Objeto de costo', 'Costo ABC total', 'Unidades / clientes', 'Costo unitario', 'Margen', 'Utilidad por unidad', 'Precio de venta'],
      obj(d).map((o, m) => [on(d, m), M(R['o' + m + '.costo']), U(Costos.n(o.unidades)), M(R['o' + m + '.cu']), F.pct(R['o' + m + '.margen']), M(R['o' + m + '.utilidad_u']), `<b>${M(R['o' + m + '.precio'])}</b>`]));
  }
  function tradicional(d, R) {
    return `<h4>Comparación con el costeo tradicional</h4><p class="muted">El costeo tradicional reparte todos los costos con una sola base (aquí, las unidades). El ABC los reparte según lo que cada objeto consume de cada actividad.</p>` +
      H.tabla(['Objeto', 'Costo ABC', 'Costo tradicional', 'Diferencia'], obj(d).map((o, m) => [on(d, m), M(R['o' + m + '.costo']), M(R['o' + m + '.trad']),
        R['o' + m + '.dif'] > 0.5 ? `<span class="desf">+${M(R['o' + m + '.dif'])} (subcosteado)</span>` : R['o' + m + '.dif'] < -0.5 ? `<span class="fav">${M(R['o' + m + '.dif'])} (sobrecosteado)</span>` : '$ 0']));
  }

  return {
    ejemploNombre: 'A&H Asesorías Empresariales (archivo COSTOS ABC)',
    calc: Costos.calc.abc,
    onAdd(list, idx, d) { /* las columnas nuevas quedan vacías */ },
    onDel(list, idx, d) {
      if (list === 'actividades') rec(d).forEach((r) => { if (Array.isArray(r.pct)) r.pct.splice(idx, 1); });
      if (list === 'objetos') act(d).forEach((a) => { if (Array.isArray(a.consumo)) a.consumo.splice(idx, 1); });
    },
    pasos: [
      {
        id: 'recursos', titulo: 'Recursos y actividades',
        intro: '<p><b>Costeo basado en actividades (ABC):</b> los recursos (salarios, arriendo, servicios…) se consumen en <b>actividades</b>, y las actividades las consumen los <b>productos o servicios</b>. Primero se listan las actividades y se reparte cada recurso entre ellas con un porcentaje (direccionador de primer nivel, por ejemplo % de tiempo u horas hombre). Cada fila debe sumar 100 %.</p>',
        render: (d, R) => `
          <div class="card"><div class="grid c2">${H.campo('Empresa', H.txt('general.empresa'))}</div>${H.campo('Enunciado', H.area('general.enunciado', 'Copien aquí el enunciado o describan su empresa de servicios'))}</div>
          <div class="card"><h3>Actividades</h3>
            <table><thead><tr><th>#</th><th>Actividad</th><th></th></tr></thead><tbody>
            ${act(d).map((a, j) => `<tr><td>${j + 1}</td><td class="ancho">${H.txt(`actividades.${j}.nombre`)}</td><td class="n">${act(d).length > 1 ? H.del('actividades', j) : ''}</td></tr>`).join('')}
            </tbody></table>${H.add('actividades', 'Agregar actividad', { nombre: '', consumo: [] })}</div>
          <div class="card tabla-scroll"><h3>Recursos y direccionador de primer nivel (% de cada recurso que consume cada actividad)</h3>
            <table><thead><tr><th>Recurso</th><th class="n">Valor del período</th>${act(d).map((a, j) => `<th class="n">${an(d, j)}</th>`).join('')}<th class="n">Suma %</th><th></th></tr></thead><tbody>
            ${rec(d).map((r, i) => `<tr><td class="ancho">${H.txt(`recursos.${i}.nombre`)}</td><td>${H.num(`recursos.${i}.valor`)}</td>
              ${act(d).map((a, j) => `<td>${H.num(`recursos.${i}.pct.${j}`, { cls: 'corto' })}</td>`).join('')}
              <td class="n"><span data-out="r${i}.suma_pct" data-kind="num"></span> %</td><td>${H.del('recursos', i)}</td></tr>`).join('')}
            </tbody></table>${H.add('recursos', 'Agregar recurso', { nombre: '', pct: [] })}
            ${H.live('sumas', true)}</div>`,
        resumen: (d) => `<p>Actividades: ${act(d).map((a, j) => an(d, j)).join(', ')}.<br>Recursos: ${rec(d).map((r) => esc(r.nombre || '—') + ' (' + M(Costos.n(r.valor)) + ')').join(', ')}.</p>`,
      },
      {
        id: 'actividades', titulo: 'Costo de las actividades',
        ejemplo: (d, R) => `<div class="tabla-scroll">${matriz(d, R)}</div>`,
        intro: '<p>Cada recurso se multiplica por el porcentaje asignado a cada actividad. La suma de cada columna es el <b>costo de la actividad</b>. El total de las actividades debe ser igual al total de los recursos.</p><p class="formula">Costo asignado = Valor del recurso × % de la actividad</p>',
        render: (d) => `
          <div class="card"><h3>Tus cálculos</h3>${H.manual(MODULOS.abc.pasos[1].claves(d), 'Actividad')}</div>
          <div class="card tabla-scroll"><h3>Matriz recursos – actividades del sistema</h3>${H.live('matriz')}</div>`,
        claves: (d) => [...act(d).map((a, j) => ({ key: 'a' + j + '.costo', label: 'Costo de ' + an(d, j) })), { key: 'total_actividades', label: 'Total costo de actividades' }],
        resumen: (d, R) => visibleTodo(MODULOS.abc.pasos[1], d, R) ? `<div class="tabla-scroll">${matriz(d, R)}</div>` : '',
      },
      {
        id: 'inductores', titulo: 'Direccionadores y objetos de costo',
        intro: '<p>Ahora se definen los <b>objetos de costo</b> (productos, servicios, informes, clientes…) y, para cada actividad, su <b>direccionador de segundo nivel</b> (número de clientes, horas, documentos, % de participación…) y cuánto consume cada objeto.</p><p class="formula">Tasa del direccionador = Costo de la actividad ÷ Total del direccionador</p>',
        render: (d) => `
          <div class="card tabla-scroll"><h3>Objetos de costo</h3>
            <table><thead><tr><th>Producto / servicio</th><th class="n">Unidades o clientes</th><th class="n">Margen de utilidad %</th><th></th></tr></thead><tbody>
            ${obj(d).map((o, m) => `<tr><td class="ancho">${H.txt(`objetos.${m}.nombre`)}</td><td>${H.num(`objetos.${m}.unidades`, { cls: 'corto' })}</td><td>${H.num(`objetos.${m}.margen`, { cls: 'corto' })}</td><td>${obj(d).length > 1 ? H.del('objetos', m) : ''}</td></tr>`).join('')}
            </tbody></table>${H.add('objetos', 'Agregar objeto de costo', { nombre: '', unidades: 1, margen: 30 })}</div>
          <div class="card tabla-scroll"><h3>Direccionadores (drivers) de segundo nivel: cuánto consume cada objeto de cada actividad</h3>
            <table><thead><tr><th>Actividad</th><th>Direccionador (cómo se mide)</th>${obj(d).map((o, m) => `<th class="n">${on(d, m)}</th>`).join('')}<th class="n">Total direccionador</th></tr></thead><tbody>
            ${act(d).map((a, j) => `<tr><td>${an(d, j)}</td><td class="ancho">${H.txt(`actividades.${j}.inductor`, { ph: 'Ej. N.º de documentos' })}</td>
              ${obj(d).map((o, m) => `<td>${H.num(`actividades.${j}.consumo.${m}`, { cls: 'corto' })}</td>`).join('')}
              <td class="n">${H.out('a' + j + '.inductor_total', 'num')}</td></tr>`).join('')}
            </tbody></table></div>
          <div class="card"><h3>Tus cálculos</h3>${H.manual(MODULOS.abc.pasos[2].claves(d), 'Tasa por direccionador')}</div>`,
        claves: (d) => act(d).map((a, j) => ({ key: 'a' + j + '.tasa', label: 'Tasa de ' + an(d, j) + (a.inductor ? ` <small class="muted">(por ${esc(a.inductor)})</small>` : '') })),
      },
      {
        id: 'resultados', titulo: 'Costo y precio por objeto',
        ejemplo: (d, R) => `${asignacion(d, R)}${precios(d, R)}`,
        intro: '<p>Cada objeto recibe de cada actividad su consumo × la tasa del direccionador. La suma es su <b>costo ABC</b>; dividido entre las unidades da el costo unitario, y con el margen se calcula el precio.</p><p class="formula">Precio = Costo unitario × (1 + Margen)</p>',
        render: (d) => `
          <div class="card"><h3>Tus cálculos</h3>${H.manual(MODULOS.abc.pasos[3].claves(d), 'Objeto de costo')}</div>
          <div class="card">${H.live('resultados')}</div>`,
        claves: (d) => obj(d).flatMap((o, m) => [{ grupo: obj(d)[m].nombre || 'Objeto ' + (m + 1) },
          { key: 'o' + m + '.costo', label: 'Costo ABC total' }, { key: 'o' + m + '.cu', label: 'Costo unitario' }, { key: 'o' + m + '.precio', label: 'Precio de venta' }]),
      },
    ],
    live: {
      sumas: (d, R) => {
        const malas = rec(d).map((r, i) => [r, i]).filter(([r, i]) => Math.abs(R['r' + i + '.suma_pct'] - 100) > 0.01 && Costos.n(r.valor));
        return malas.length ? `<div class="aviso">Revisen los porcentajes: ${malas.map(([r, i]) => `${esc(r.nombre || 'Recurso ' + (i + 1))} suma ${F.num(R['r' + i + '.suma_pct'])} %`).join(' · ')}. Cada recurso debe sumar 100 %.</div>`
          : '<p class="cuadra" style="margin-top:8px">✔ Todos los recursos están distribuidos al 100 %.</p>';
      },
      matriz: (d, R) => `${matriz(d, R)}${Math.abs(R.sin_asignar) > 1 ? `<div class="aviso">Quedan ${M(R.sin_asignar)} de recursos sin asignar a actividades.</div>` : ''}
        <div class="grid c2" style="margin-top:14px"><div>${H.canvas('actividades')}</div><div>${H.canvas('recursos')}</div></div>`,
      resultados: (d, R) => `${H.kpis([['Total recursos', M(R.total_recursos)], ['Costo asignado a objetos', M(R.total_objetos)], ['Actividades', act(d).length], ['Objetos de costo', obj(d).length]])}
        <h3>Asignación de actividades a objetos de costo</h3>${asignacion(d, R)}
        <h3 style="margin-top:14px">Costo unitario y precio</h3>${precios(d, R)}
        <div style="margin-top:14px">${tradicional(d, R)}</div>
        <div class="grid c2" style="margin-top:14px"><div>${H.canvas('objetos')}</div><div>${H.canvas('abcTrad')}</div></div>`,
      informe: (d, R) => `${H.kpis([['Total recursos', M(R.total_recursos)], ['Costo asignado a objetos', M(R.total_objetos)]])}
        <h3>Matriz recursos – actividades</h3><div class="tabla-scroll">${matriz(d, R)}</div>
        <h3 style="margin-top:14px">Asignación a objetos de costo</h3>${asignacion(d, R)}
        <h3 style="margin-top:14px">Costo unitario y precio</h3>${precios(d, R)}<div style="margin-top:14px">${tradicional(d, R)}</div>
        <div class="grid c2" style="margin-top:14px"><div>${H.canvas('actividades')}</div><div>${H.canvas('objetos')}</div></div>`,
    },
    charts: {
      actividades: (d, R) => CH.bar(act(d).map((a, j) => a.nombre || 'Actividad ' + (j + 1)), [{ label: 'Costo de la actividad', data: act(d).map((a, j) => R['a' + j + '.costo']), backgroundColor: COLORES.serie[0] }],
        { horizontal: true, titulo: 'Costo de cada actividad' }),
      recursos: (d, R) => {
        const rs = rec(d).map((r, i) => [r.nombre || 'Recurso ' + (i + 1), Costos.n(r.valor)]).sort((a, b) => b[1] - a[1]);
        const top = rs.slice(0, 5); const otros = rs.slice(5).reduce((s, x) => s + x[1], 0);
        if (otros) top.push(['Otros', otros]);
        return CH.dona(top.map((x) => x[0]), top.map((x) => x[1]), top.map((x, i) => x[0] === 'Otros' ? COLORES.gris : COLORES.serie[i]), { titulo: 'Recursos consumidos' });
      },
      objetos: (d, R) => CH.bar(obj(d).map((o, m) => o.nombre || 'Objeto ' + (m + 1)), act(d).slice(0, 8).map((a, j) => ({
        label: a.nombre || 'Actividad ' + (j + 1), data: obj(d).map((o, m) => R['a' + j + '.o' + m]), backgroundColor: COLORES.serie[j % 8],
      })), { stacked: true, titulo: 'Costo de cada objeto según las actividades que consume' }),
      abcTrad: (d, R) => CH.bar(obj(d).map((o, m) => o.nombre || 'Objeto ' + (m + 1)), [
        { label: 'Costo ABC', data: obj(d).map((o, m) => R['o' + m + '.costo']), backgroundColor: COLORES.serie[0] },
        { label: 'Costo tradicional', data: obj(d).map((o, m) => R['o' + m + '.trad']), backgroundColor: COLORES.serie[1] },
      ], { titulo: 'ABC frente al costeo tradicional' }),
    },
  };
})();

/* ================================================================== ELEMENTOS Y ESTADO DE COSTOS */
MODULOS.estado = (() => {
  const ero = (d) => d.erogaciones || [];
  const CL = [['', '— Elegir —'], ['MD', 'Materiales directos (MP)'], ['MOD', 'Mano de obra directa (MOD)'], ['CIF', 'Costos indirectos de fabricación (CIF)'], ['GADM', 'Gasto de administración'], ['GVEN', 'Gasto de ventas']];
  const cifDet = (d) => ero(d).filter((x) => x.clase === 'CIF' && Costos.n(x.valor)).map((x) => [esc(x.desc || 'Costo indirecto'), Costos.n(x.valor)]);
  const resumenClases = (d, R) => H.tabla(['Elemento', 'Valor'], [
    ['Materiales directos (consumidos directamente)', M(R['t.MD'])], ['Mano de obra directa', M(R['t.MOD'])], ['Costos indirectos de fabricación', M(R['t.CIF'])],
    { cls: 'sub', c: ['Total costo de producción del período (sin inventarios)', M(R['t.costo_total'])] },
    ['Gastos de administración', M(R['t.GADM'])], ['Gastos de ventas', M(R['t.GVEN'])],
  ]);
  const materiales = (d, R) => R['m.detalle'] ? H.tabla(['Estado del costo de materiales directos usados', 'Valor'], [
    ['Materiales directos – inicial', M(Costos.n((d.materiales || {}).inicial))],
    ['Más: compras de materiales', M(Costos.n((d.materiales || {}).compras))],
    ['Menos: devoluciones en compras', M(Costos.n((d.materiales || {}).devoluciones))],
    ['Compras netas de materiales', M(R['m.compras_netas'])],
    { cls: 'sub', c: ['Materiales disponibles para usar', M(R['m.disponibles'])] },
    ['Menos: materiales directos – final', M(Costos.n((d.materiales || {}).final))],
    ...(R['t.MD'] ? [['Más: materiales directos clasificados en las erogaciones', M(R['t.MD'])]] : []),
    { cls: 'total', c: ['Costo de materiales directos usados', M(R['m.usados'])] },
  ]) : `<p class="muted">Sin inventarios ni compras de materiales: los materiales directos usados son los clasificados como MP en las erogaciones (${M(R['t.MD'])}).</p>`;
  const estado = (d, R) => H.estadoLibro(R, { cifDet: cifDet(d), titulo: 'Estado del costo de ventas' }) +
    (R['u.producidas'] ? `<p style="margin-top:6px">Costo unitario = ${M(R['e.costo_terminados'])} ÷ ${U(R['u.producidas'])} unidades = <b>${M(R['u.costo_unitario'])}</b></p>` : '');
  const resultadosT = (d, R) => H.resultadosLibro(R, { devoluciones: true });
  const kp = (R) => H.kpis([['Costos de producción del período', M(R['e.costo_prod'])], ['Costo de productos terminados', M(R['e.costo_terminados'])],
    ['Costo de ventas', M(R['e.costo_ventas'])], ['Utilidad operacional', M(R['e.utilidad_op'])]]);

  return {
    ejemploNombre: 'Manufacturas Tecsa Ltda. (libro de clase, cap. 1)',
    calc: Costos.calc.estado,
    pasos: [
      {
        id: 'clasificar', titulo: 'Clasificar las erogaciones',
        ejemplo: (d, R) => H.tabla(['Erogación', 'Clasificación', 'Valor'], ero(d).map((x) => [esc(x.desc), (CL.find((c) => c[0] === x.clase) || CL[0])[1], M(Costos.n(x.valor))])) + resumenClases(d, R),
        intro: '<p>Todo lo que la empresa paga en el período es una <b>erogación</b>. Si se usa para <b>fabricar</b>, es <b>costo</b> y pertenece a uno de los tres elementos: <b>materiales directos</b> (la materia prima que forma parte del producto y se mide por unidad), <b>mano de obra directa</b> (los operarios que transforman la materia prima, con sus prestaciones y aportes) o <b>costos indirectos de fabricación</b> (todo lo demás de la fábrica: materiales indirectos, mano de obra indirecta, arriendo, servicios, depreciación y seguros de la planta). Si se usa para administrar o vender, es <b>gasto</b>.</p><p class="formula">Costo de producción = Materiales directos + Mano de obra directa + Costos indirectos</p>',
        render: (d) => `
          <div class="card"><div class="grid c2">${H.campo('Empresa', H.txt('general.empresa'))}${H.campo('Período', H.txt('general.periodo', { ph: 'Ej. Marzo' }))}</div>
            ${H.campo('Enunciado', H.area('general.enunciado', 'Copien aquí el enunciado'))}</div>
          <div class="card tabla-scroll"><h3>① Erogaciones del período y su clasificación</h3>
            <table><thead><tr><th>Erogación</th><th class="n">Valor</th><th>¿Qué es?</th><th></th></tr></thead><tbody>
            ${ero(d).map((x, i) => `<tr><td class="ancho">${H.txt(`erogaciones.${i}.desc`, { ph: 'Ej. Harina de trigo' })}</td><td>${H.num(`erogaciones.${i}.valor`)}</td>
              <td style="min-width:230px">${H.sel(`erogaciones.${i}.clase`, CL).replace('data-type="txt"', 'data-type="txt" data-rerender="0"')}</td><td>${H.del('erogaciones', i)}</td></tr>`).join('')}
            </tbody></table>${H.add('erogaciones', 'Agregar erogación')}
            <p class="muted" style="margin-top:8px">Si la empresa maneja inventario y compras de materiales, no escriban aquí las compras: van en el paso 2.</p></div>
          <div class="card"><h3>② Tus cálculos</h3>${H.manual(MODULOS.estado.pasos[0].claves(d), 'Total por elemento')}</div>
          <div class="card"><h3>③ Resultado del sistema</h3>${H.live('clases')}</div>`,
        claves: () => [{ key: 't.MD', label: 'Total materiales directos (de las erogaciones)' }, { key: 't.MOD', label: 'Total mano de obra directa' },
          { key: 't.CIF', label: 'Total costos indirectos de fabricación' }, { key: 't.gastos', label: 'Total gastos (administración + ventas)' }],
      },
      {
        id: 'materiales', titulo: 'Costo de materiales directos usados',
        ejemplo: (d, R) => materiales(d, R),
        intro: '<p>Cuando la empresa compra materiales y los guarda en el almacén, no todo lo comprado se usa en el período. El <b>estado del costo de materiales directos usados</b> parte del inventario inicial, suma las compras netas y resta lo que quedó al final.</p><p class="formula">Materiales disponibles = Inventario inicial + Compras − Devoluciones en compras</p> <p class="formula">Materiales directos usados = Disponibles − Inventario final</p><p class="muted">Si su empresa no maneja inventario de materiales, dejen este paso vacío.</p>',
        render: (d) => `
          <div class="card"><h3>① Datos de materiales</h3><div class="grid c2">
            ${H.campo('Materiales directos – inventario inicial', H.num('materiales.inicial'))}
            ${H.campo('Compras de materiales', H.num('materiales.compras'))}
            ${H.campo('Devoluciones en compras', H.num('materiales.devoluciones'))}
            ${H.campo('Materiales directos – inventario final', H.num('materiales.final'))}</div></div>
          <div class="card"><h3>② Tus cálculos</h3>${H.manual(MODULOS.estado.pasos[1].claves(d), 'Materiales')}</div>
          <div class="card"><h3>③ Resultado del sistema</h3>${H.live('materiales')}</div>`,
        claves: (d, R) => [...(R && R['m.detalle'] ? [{ key: 'm.compras_netas', label: 'Compras netas de materiales' }, { key: 'm.disponibles', label: 'Materiales disponibles para usar' }] : []),
          { key: 'm.usados', label: 'Costo de materiales directos usados' }],
      },
      {
        id: 'estado', titulo: 'Estado de costos de producción y ventas',
        ejemplo: (d, R) => estado(d, R),
        intro: '<p>Con los tres elementos se obtienen los <b>costos de producción del período</b>. Luego se ajustan los inventarios de <b>productos en proceso</b> (lo que quedó a medio hacer) y de <b>productos terminados</b> (lo que se fabricó y no se ha vendido) para llegar al <b>costo de ventas</b>.</p><p class="formula">Costo de productos terminados = Costos de producción + Productos en proceso inicial − Productos en proceso final</p> <p class="formula">Costo de ventas = Productos terminados inicial + Costo de productos terminados − Productos terminados final</p>',
        render: (d) => `
          <div class="card"><h3>① Inventarios</h3><div class="grid c2">
            ${H.campo('Productos en proceso – inicial', H.num('inventarios.pp_inicial'))}
            ${H.campo('Productos en proceso – final', H.num('inventarios.pp_final'))}
            ${H.campo('Productos terminados – inicial', H.num('inventarios.pt_inicial'))}
            ${H.campo('Productos terminados – final', H.num('inventarios.pt_final'))}
            ${H.campo('Unidades terminadas en el período (opcional, para el costo unitario)', H.num('inventarios.unidades'))}</div></div>
          <div class="card"><h3>② Tus cálculos</h3>${H.manual(MODULOS.estado.pasos[2].claves(d), 'Estado de costos')}</div>
          <div class="card"><h3>③ Resultado del sistema</h3>${H.live('estado')}</div>`,
        claves: (d) => [{ key: 'e.costo_prod', label: 'Costos de producción del período' }, { key: 'e.costo_en_proceso', label: 'Costo de productos en proceso' },
          { key: 'e.costo_terminados', label: 'Costo de productos terminados' }, { key: 'e.disponible_venta', label: 'Costo de productos disponibles para la venta' },
          { key: 'e.costo_ventas', label: 'Costo de ventas' }, ...(Costos.n((d.inventarios || {}).unidades) ? [{ key: 'u.costo_unitario', label: 'Costo unitario de producción' }] : [])],
      },
      {
        id: 'resultados', titulo: 'Estado de resultados',
        ejemplo: (d, R) => resultadosT(d, R),
        intro: '<p>El costo de ventas pasa al <b>estado de resultados</b>: a las ventas netas se les resta el costo de ventas para obtener la <b>utilidad bruta</b>, y a esta los gastos operacionales (administración y ventas, clasificados en el paso 1) para llegar a la <b>utilidad operacional</b>. Es la única diferencia con el estado de resultados de una empresa comercial: el costo de ventas sale del estado de costos.</p>',
        render: (d) => `
          <div class="card"><h3>① Ventas</h3><div class="grid c2">
            ${H.campo('Ingresos operacionales (ventas brutas)', H.num('ventas.ingresos'))}
            ${H.campo('Devoluciones en ventas', H.num('ventas.devoluciones'))}</div></div>
          <div class="card"><h3>② Tus cálculos</h3>${H.manual(MODULOS.estado.pasos[3].claves(d), 'Estado de resultados')}</div>
          <div class="card"><h3>③ Resultado del sistema</h3>${H.live('resultados')}</div>`,
        claves: () => [{ key: 'e.ventas', label: 'Ventas netas' }, { key: 'e.utilidad_bruta', label: 'Utilidad bruta' }, { key: 'e.utilidad_op', label: 'Utilidad operacional' }],
      },
    ],
    live: {
      clases: (d, R) => `${R['t.sin_clasificar'] ? `<div class="aviso">Hay ${R['t.sin_clasificar']} erogaciones sin clasificar.</div>` : ''}<div class="grid c2"><div>${resumenClases(d, R)}</div><div>${H.canvas('elementos')}</div></div>`,
      materiales: (d, R) => materiales(d, R),
      estado: (d, R) => `${kp(R)}${estado(d, R)}`,
      resultados: (d, R) => `<div class="grid c2"><div>${resultadosT(d, R)}</div><div>${H.canvas('cascada')}</div></div>`,
      informe: (d, R) => `${kp(R)}<div class="grid c2"><div>${materiales(d, R)}<div style="margin-top:12px">${resultadosT(d, R)}</div></div><div>${estado(d, R)}</div></div>
        <div class="grid c2" style="margin-top:14px"><div>${H.canvas('elementos')}</div><div>${H.canvas('cascada')}</div></div>`,
    },
    charts: {
      elementos: (d, R) => CH.dona(['Materiales directos usados', 'Mano de obra directa', 'Costos indirectos'], [R['m.usados'], R['t.MOD'], R['t.CIF']], [COLORES.mp, COLORES.mod, COLORES.cif], { titulo: 'Elementos del costo de producción' }),
      cascada: (d, R) => CH.bar(['Ventas netas', 'Costo de ventas', 'Utilidad bruta', 'Gastos operacionales', 'Utilidad operacional'], [{
        label: 'Valor', data: [R['e.ventas'], R['e.costo_ventas'], R['e.utilidad_bruta'], R['e.gastos'], R['e.utilidad_op']],
        backgroundColor: [COLORES.serie[0], COLORES.serie[1], COLORES.serie[0], COLORES.serie[1], COLORES.serie[2]] }], { titulo: 'De las ventas a la utilidad operacional' }),
    },
  };
})();

/* ================================================================== MI FÁBRICA (proyecto del curso) */
MODULOS.fabrica = (() => {
  const g = (d) => d.general || {};
  const d1 = (d) => esc(g(d).depto1 || 'Depto 1');
  const d2 = (d) => esc(g(d).depto2 || 'Depto 2');
  const mp = (d) => d.mp || [];
  const cif = (d) => d.cif || [];
  const DEP = [['1', 'Depto 1'], ['2', 'Depto 2']];
  const selR = (path, opts) => H.sel(path, opts).replace('data-type="txt"', 'data-type="txt" data-rerender="0"');

  const tarjeta = (d, R) => `${H.kpis([['MP por unidad', M(R['f.mp_u'])], ['MOD por unidad', M(R['f.mod_u'])], ['CIF por unidad', M(R['f.cif_u'])], ['Costo por unidad', M(R['f.cu'])], ['Precio de venta', M(R['f.precio'])]])}
    ${H.tabla(['Elemento', 'Del mes', 'Por unidad'], [
      ['Materias primas directas (MP)', M(R['f.mp']), M(R['f.mp_u'])],
      ['Mano de obra directa (MOD)', M(R['f.mod']), M(R['f.mod_u'])],
      ['Costos indirectos de fabricación (CIF)', M(R['f.cif']), M(R['f.cif_u'])],
      { cls: 'total', c: ['Costo de producción', M(R['f.costo']), M(R['f.cu'])] },
    ])}
    ${R['f.precio'] ? `<p style="margin-top:6px">Solo en materia prima se va el <b>${F.pct(R['f.mp_pct_precio'])}</b> del precio de venta.</p>` : ''}`;
  const informeDeptos = (d, R) => `${H.tabla(['Elemento', d1(d), d2(d), 'Total fábrica'], [
      ['MP', M(R['d1.mp']), M(R['d2.mp']), M(R['f.mp'])],
      ['MOD', M(R['d1.mod']), M(R['d2.mod']), M(R['f.mod'])],
      ['CIF', M(R['d1.cif']), M(R['d2.cif']), M(R['f.cif'])],
      { cls: 'sub', c: ['Costo del departamento', M(R['d1.costo']), M(R['d2.costo']), M(R['f.costo'])] },
      { cls: 'total', c: ['Costo que agrega a cada unidad', M(R['d1.cu']), M(R['d2.cu']), M(R['f.cu_deptos'])] },
    ])}
    ${R['cif_negativo'] ? '<div class="aviso">A algún CIF le pusieron al Depto 1 más de lo que vale: revisen el paso C.</div>' : ''}
    <p style="margin-top:6px"><b>El viaje:</b> una unidad sale de ${d1(d)} costando <b>${M(R['d1.cu'])}</b>, ${d2(d)} le agrega <b>${M(R['d2.cu'])}</b> y llega a la bodega costando <b>${M(R['f.cu_deptos'])}</b>.</p>
    ${R['f.precio'] ? H.kpis([['Costo por unidad', M(R['f.cu_deptos'])], ['Precio de venta', M(R['f.precio'])], ['Nos queda por unidad (antes de gastos)', M(R['f.queda_u'])], ['Margen sobre el precio', F.pct(R['f.margen'])]]) : ''}`;
  const informeCant = (d, R) => `${H.tabla(['Informe de cantidades', d1(d), d2(d)], [
      { grupo: 'Unidades por distribuir' },
      ['Iniciadas en el departamento', U(R['q.d1.iniciadas']), 'no aplica'],
      ['Recibidas del departamento anterior', 'no aplica', U(R['q.d2.recibidas'])],
      { cls: 'sub', c: ['Total por distribuir', U(R['q.d1.total']), U(R['q.d2.total'])] },
      { grupo: 'Unidades distribuidas' },
      ['Terminadas y transferidas (Depto 1 → Depto 2; Depto 2 → bodega)', U(R['q.d1.term']), U(R['q.d2.term'])],
      ['En proceso al final del mes', U(R['q.d1.if']), U(R['q.d2.if'])],
      { cls: 'total', c: ['Total distribuido', U(R['q.d1.term'] + R['q.d1.if']), U(R['q.d2.term'] + R['q.d2.if'])] },
    ])}
    ${R['q.negativo'] ? '<div class="aviso">Quedan más unidades en proceso que las que entraron: revisen los datos.</div>' : ''}
    <p style="margin-top:6px">De <b>${U(R['q.d1.iniciadas'])}</b> unidades que empezamos, <b>${U(R['q.d2.term'])}</b> llegaron a la bodega; <b>${U(R['q.en_proceso'])}</b> quedaron a medio hacer para el próximo mes.</p>`;

  return {
    ejemploNombre: 'Panadería El Buen Trigo (ejercicio de clase)',
    calc: Costos.calc.fabrica,
    pasos: [
      {
        id: 'ficha', titulo: 'Avance 1 · Ficha y tarjeta de datos',
        ejemplo: (d, R) => `<p><b>${esc(g(d).empresa)}</b>: ${U(Costos.n(g(d).produccion))} panes al mes, ${d1(d)} → ${d2(d)}.</p>` + tarjeta(d, R),
        intro: '<p><b>Sesión 1.</b> Su empresa produce en serie, productos iguales y por etapas: por eso costea <b>por procesos</b>. Llenen la ficha y la tarjeta de datos. La tarjeta es la <b>base de datos de la fábrica</b> para todo el curso: con ella se arman el informe de costos, el estado de costos, el costo estándar y el ABC.</p><p class="formula">MOD del mes = operarios × salario × (1 + factor prestacional)</p> <p class="formula">Costo por unidad = (MP + MOD + CIF del mes) ÷ producción del mes</p>',
        render: (d) => `
          <div class="card"><h3>① Ficha de la empresa</h3><div class="grid c2">
            ${H.campo('Nombre de la empresa', H.txt('general.empresa'))}${H.campo('Eslogan', H.txt('general.eslogan'))}
            ${H.campo('Integrantes del Grupo Colaborativo', H.txt('general.integrantes', { ph: 'Nombres separados por coma' }))}${H.campo('Misión en una frase', H.txt('general.mision'))}
            ${H.campo('Producto principal', H.txt('general.producto'))}${H.campo('Unidad de producto', H.txt('general.unidad', { ph: 'unidad, bolsa, libra…' }))}
            ${H.campo('Departamento 1', H.txt('general.depto1'))}${H.campo('Departamento 2', H.txt('general.depto2'))}
            ${H.campo('Servicio que también presta (para el ABC)', H.txt('general.servicio'))}</div>
            ${H.campo('¿Por qué nuestra empresa costea por procesos?', H.area('general.por_que', 'Produce en serie, productos iguales y por etapas…'))}
            <div class="grid c2">${H.campo('Un ejemplo de MP', H.txt('general.ej_mp'))}${H.campo('Un ejemplo de MOD', H.txt('general.ej_mod'))}
            ${H.campo('Un ejemplo de CIF', H.txt('general.ej_cif'))}${H.campo('Un ejemplo de gasto', H.txt('general.ej_gasto'))}</div></div>
          <div class="card"><h3>② Tarjeta de datos</h3><div class="grid c2">
            ${H.campo('Producción mensual (unidades)', H.num('general.produccion'))}${H.campo('Precio de venta ($)', H.num('general.precio'))}
            ${H.campo('Operarios de producción (MOD)', H.num('general.operarios'))}${H.campo('Salario mensual por operario ($)', H.num('general.salario'))}
            ${H.campo('Factor prestacional (ej. 0,52)', H.num('general.factor'))}${H.campo('MOD del mes', `<div class="out-grande">${H.out('f.mod', 'money')}</div>`)}</div>
            <h4 style="margin-top:12px">Materias primas directas</h4>
            <div class="tabla-scroll"><table><thead><tr><th>Material</th><th>Unidad de medida</th><th class="n">Cantidad por unidad de producto</th><th class="n">Precio por unidad de medida</th><th class="n">Costo MP por unidad</th><th class="n">Costo MP del mes</th><th></th></tr></thead><tbody>
            ${mp(d).map((m, i) => `<tr><td class="ancho">${H.txt(`mp.${i}.nombre`)}</td><td>${H.txt(`mp.${i}.um`, { ph: 'kg' })}</td><td>${H.num(`mp.${i}.cant`)}</td><td>${H.num(`mp.${i}.precio`)}</td>
              <td class="n">${H.out('mp' + i + '.u', 'money')}</td><td class="n">${H.out('mp' + i + '.mes', 'money')}</td><td>${H.del('mp', i)}</td></tr>`).join('')}
            <tr class="total"><td>Total MP</td><td></td><td></td><td></td><td class="n">${H.out('f.mp_u', 'money')}</td><td class="n">${H.out('f.mp', 'money')}</td><td></td></tr>
            </tbody></table></div>${H.add('mp', 'Agregar materia prima', { depto: 1 })}
            <h4 style="margin-top:12px">Costos indirectos de fabricación del mes</h4>
            <div class="tabla-scroll"><table><thead><tr><th>Concepto</th><th class="n">Valor mensual</th><th></th></tr></thead><tbody>
            ${cif(d).map((c, i) => `<tr><td class="ancho">${H.txt(`cif.${i}.nombre`)}</td><td>${H.num(`cif.${i}.valor`)}</td><td>${H.del('cif', i)}</td></tr>`).join('')}
            <tr class="total"><td>Total CIF del mes</td><td class="n">${H.out('f.cif', 'money')}</td><td></td></tr></tbody></table></div>${H.add('cif', 'Agregar CIF')}</div>
          <div class="card"><h3>③ Tus cálculos</h3>${H.manual(MODULOS.fabrica.pasos[0].claves(d), 'Tarjeta de datos')}</div>
          <div class="card"><h3>④ Resultado del sistema</h3>${H.live('tarjeta')}</div>`,
        claves: () => [{ key: 'f.mod', label: 'MOD del mes' }, { key: 'f.mp', label: 'Total MP del mes' }, { key: 'f.cif', label: 'Total CIF del mes' },
          { key: 'f.costo', label: 'Costo de producción del mes' }, { key: 'f.cu', label: '¿Cuánto nos cuesta una unidad?' }],
      },
      {
        id: 'deptos', titulo: 'Avance 2 · Costos por departamento',
        ejemplo: (d, R) => informeDeptos(d, R),
        intro: '<p><b>Sesión 2.</b> En costos por procesos el costo <b>viaja</b> por la fábrica: cada departamento le agrega su parte. Repartan los costos del mes entre los dos departamentos.</p><p class="muted">Pista: si un CIF es de una máquina, va al departamento donde está la máquina; si es de toda la planta (arriendo, aseo), mitad y mitad.</p>',
        render: (d, R) => `
          <div class="card tabla-scroll"><h3>Paso A · ¿En qué departamento entra cada materia prima?</h3>
            <table><thead><tr><th>Material</th><th class="n">Costo MP del mes</th><th>Entra en</th></tr></thead><tbody>
            ${mp(d).map((m, i) => `<tr><td>${esc(m.nombre || 'Material ' + (i + 1))}</td><td class="n">${H.out('mp' + i + '.mes', 'money')}</td><td style="min-width:200px">${selR(`mp.${i}.depto`, [['1', 'Depto 1 · ' + (g(d).depto1 || '')], ['2', 'Depto 2 · ' + (g(d).depto2 || '')]])}</td></tr>`).join('')}
            </tbody></table></div>
          <div class="card"><h3>Paso B · ¿Cuántos operarios trabajan en el Depto 1?</h3><div class="grid c2">
            ${H.campo(`Operarios en ${d1(d)}`, H.num('op_d1'))}
            ${H.campo(`Operarios en ${d2(d)} (se calcula)`, `<div class="out-grande">${H.out('d2.op', 'unid')}</div>`)}</div></div>
          <div class="card tabla-scroll"><h3>Paso C · ¿Cuánto de cada CIF le toca al Depto 1?</h3>
            <table><thead><tr><th>Concepto</th><th class="n">Valor del mes</th><th class="n">Valor al Depto 1</th><th class="n">Queda para el Depto 2</th></tr></thead><tbody>
            ${cif(d).map((c, i) => `<tr><td>${esc(c.nombre || 'CIF ' + (i + 1))}</td><td class="n">${M(Costos.n(c.valor))}</td><td>${H.num(`cif.${i}.d1`)}</td><td class="n">${H.out('cif' + i + '.d2', 'money')}</td></tr>`).join('')}
            </tbody></table></div>
          <div class="card"><h3>Tus cálculos</h3>${H.manual(MODULOS.fabrica.pasos[1].claves(d), 'Costos por departamento')}</div>
          <div class="card"><h3>Resultado · Informe de costos por departamento</h3>${H.live('deptos')}</div>`,
        claves: (d) => [{ key: 'd1.costo', label: `Costo del departamento ${d1(d)}` }, { key: 'd2.costo', label: `Costo del departamento ${d2(d)}` },
          { key: 'd1.cu', label: `Costo que agrega ${d1(d)} a cada unidad` }, { key: 'd2.cu', label: `Costo que agrega ${d2(d)} a cada unidad` },
          ...(Costos.n(g(d).precio) ? [{ key: 'f.queda_u', label: 'Nos queda por unidad (precio − costo)' }] : [])],
      },
      {
        id: 'cantidades', titulo: 'Avance 3 · Informe de cantidades',
        ejemplo: (d, R) => informeCant(d, R),
        intro: '<p><b>Sesión 3.</b> Hoy no hay pesos, solo unidades: cuántas se terminan y cuántas quedan a medio hacer al cerrar el mes. En el Depto 2 las unidades <b>no se duplican</b>: solo llegan las que terminó el Depto 1.</p><p class="formula">Regla de oro: lo que entra = lo que sale + lo que se queda</p> <p class="formula">Terminadas = Total por distribuir − En proceso al final</p>',
        render: (d) => `
          <div class="card"><h3>① Datos del mes</h3><div class="grid c2">
            ${H.campo('Unidades iniciadas en el Depto 1 (si lo dejan vacío, es la producción mensual)', H.num('cantidades.iniciadas', { ph: F.input(Costos.n(g(d).produccion)) }))}
            ${H.campo(`En proceso al final del mes · ${d1(d)}`, H.num('cantidades.if_d1'))}
            ${H.campo(`En proceso al final del mes · ${d2(d)}`, H.num('cantidades.if_d2'))}</div></div>
          <div class="card"><h3>② Tus cálculos</h3>${H.manual(MODULOS.fabrica.pasos[2].claves(d), 'Informe de cantidades')}</div>
          <div class="card"><h3>③ Resultado del sistema</h3>${H.live('cantidades')}</div>
          <div class="card"><h3>¿Qué sigue?</h3><p>Desde la sesión 4 su fábrica continúa en <b>Costos por procesos · mes 1</b> (producción equivalente, informe de costos y estado de costos), luego en <b>costo estándar</b> y en el <b>ABC del servicio</b>. Los datos de esta tarjeta pasan solos: búsquenlo en el <b>Plan de clases</b> de la empresa.</p></div>`,
        claves: (d) => [{ key: 'q.d1.term', label: `Terminadas y transferidas por ${d1(d)}`, kind: 'unid' }, { key: 'q.d2.recibidas', label: `Recibidas por ${d2(d)}`, kind: 'unid' },
          { key: 'q.d2.term', label: 'Llegan a la bodega', kind: 'unid' }],
      },
    ],
    live: {
      tarjeta: (d, R) => `<div class="grid c2"><div>${tarjeta(d, R)}</div><div>${H.canvas('elementos')}</div></div>`,
      deptos: (d, R) => `<div class="grid c2"><div>${informeDeptos(d, R)}</div><div>${H.canvas('deptos')}</div></div>`,
      cantidades: (d, R) => `<div class="grid c2"><div>${informeCant(d, R)}</div><div>${H.canvas('cantidades')}</div></div>`,
      informe: (d, R) => `<h3>Tarjeta de datos</h3><div class="grid c2"><div>${tarjeta(d, R)}</div><div>${H.canvas('elementos')}</div></div>
        <h3 style="margin-top:14px">Costos por departamento</h3><div class="grid c2"><div>${informeDeptos(d, R)}</div><div>${H.canvas('deptos')}</div></div>
        <h3 style="margin-top:14px">Informe de cantidades</h3><div class="grid c2"><div>${informeCant(d, R)}</div><div>${H.canvas('cantidades')}</div></div>`,
    },
    charts: {
      elementos: (d, R) => CH.dona(['Materias primas', 'Mano de obra directa', 'CIF'], [R['f.mp'], R['f.mod'], R['f.cif']], [COLORES.mp, COLORES.mod, COLORES.cif], { titulo: '¿De qué está hecho el costo?' }),
      deptos: (d, R) => CH.bar([g(d).depto1 || 'Depto 1', g(d).depto2 || 'Depto 2'], [
        { label: 'MP', data: [R['d1.mp'], R['d2.mp']], backgroundColor: COLORES.mp },
        { label: 'MOD', data: [R['d1.mod'], R['d2.mod']], backgroundColor: COLORES.mod },
        { label: 'CIF', data: [R['d1.cif'], R['d2.cif']], backgroundColor: COLORES.cif }], { stacked: true, titulo: 'Costo de cada departamento' }),
      cantidades: (d, R) => CH.bar([g(d).depto1 || 'Depto 1', g(d).depto2 || 'Depto 2'], [
        { label: 'Terminadas y transferidas', data: [R['q.d1.term'], R['q.d2.term']], backgroundColor: COLORES.serie[2] },
        { label: 'En proceso al final', data: [R['q.d1.if'], R['q.d2.if']], backgroundColor: COLORES.serie[3] }], { stacked: true, money: false, titulo: 'Unidades de cada departamento' }),
    },
  };
})();

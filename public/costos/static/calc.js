/* Cálculos de los cuatro sistemas de costeo. Funciones puras: reciben los datos del
   ejercicio y devuelven un objeto plano R con todos los resultados (clave -> número). */
(function (root) {
  'use strict';

  const n = (v) => {
    if (v === null || v === undefined || v === '') return 0;
    const x = typeof v === 'number' ? v : parseNum(v);
    return isFinite(x) ? x : 0;
  };
  const pct = (v, def) => (v === null || v === undefined || v === '' ? def : n(v)) / 100;
  /* v12.4 · RED: si no es null, se recalcula como lo haría un aprendiz que redondea: cada costo unitario o tasa (división ≥ 1)
     a RED decimales y las unidades equivalentes a enteros. Solo sirve para ACEPTAR resultados que vienen de valores redondeados. */
  let RED = null;
  const rdec = (x) => { if (RED === null || !isFinite(x) || Math.abs(x) < 1) return x; const f = Math.pow(10, RED); return Math.round(x * f) / f; };
  const ru = (x) => (RED === null ? x : Math.round(x));
  const div = (a, b) => (b ? rdec(a / b) : 0);
  const sum = (arr, f) => (arr || []).reduce((s, x, i) => s + (f ? f(x, i) : n(x)), 0);

  /* Interpreta números escritos al estilo colombiano: 1.234.567,89 · 1234567.89 · $ 1.200 · 45% */
  function parseNum(s) {
    if (typeof s === 'number') return s;
    if (s === null || s === undefined) return NaN;
    let t = String(s).trim().replace(/[\s$%]/g, '');
    if (!t) return NaN;
    let neg = false;
    if (/^\(.*\)$/.test(t)) { neg = true; t = t.slice(1, -1); }
    if (t.includes(',')) {
      t = t.replace(/\./g, '').replace(',', '.');
    } else if ((t.match(/\./g) || []).length > 1 || /^-?\d{1,3}\.\d{3}$/.test(t)) {
      t = t.replace(/\./g, '');
    }
    const x = Number(t);
    return neg ? -x : x;
  }

  /* ------------------------------------------------------------------ PROCESOS */
  function calcProcesos(d) {
    const R = {};
    const deps = d.deptos || [];
    let prevTerm = 0, prevTrans = 0;
    // Inventario inicial en proceso: solo si el ejercicio lo activa (evita confundirlo con lo recibido)
    const conII = !!(d.general || {}).con_ii;
    const g = (v) => (conII ? n(v) : 0);
    deps.forEach((p, i) => {
      const k = 'd' + i + '.';
      const ii = g(p.ii_unid);
      const rec = i === 0 ? n(p.iniciadas) : prevTerm;
      const total = ii + rec;
      const IF = n(p.if_unid), perd = n(p.perdidas);
      const term = total - IF - perd;
      const pmp = pct(p.if_pct_mp, 100), pmod = pct(p.if_pct_mod, 0);
      const pcif = (p.if_pct_cif === undefined || p.if_pct_cif === '' || p.if_pct_cif === null) ? pmod : pct(p.if_pct_cif, 0);
      R[k + 'ii'] = ii; R[k + 'recibidas'] = rec; R[k + 'total'] = total;
      R[k + 'terminadas'] = term; R[k + 'if'] = IF; R[k + 'perdidas'] = perd;
      R[k + 'distribuido'] = term + IF + perd;
      R[k + 'pmp'] = pmp; R[k + 'pmod'] = pmod; R[k + 'pcif'] = pcif;
      R[k + 'eu_ant'] = i === 0 ? 0 : term + IF;
      R[k + 'eu_mp'] = ru(term + IF * pmp);
      R[k + 'eu_mod'] = ru(term + IF * pmod);
      R[k + 'eu_cif'] = ru(term + IF * pcif);
      R[k + 'if_eq_mp'] = IF * pmp; R[k + 'if_eq_mod'] = IF * pmod; R[k + 'if_eq_cif'] = IF * pcif;
      const c = {
        ant: (i === 0 ? 0 : g(p.ii_ant) + prevTrans),
        mp: g(p.ii_mp) + n(p.mp),
        mod: g(p.ii_mod) + n(p.mod),
        cif: g(p.ii_cif) + n(p.cif),
      };
      R[k + 'c_ant_recibido'] = i === 0 ? 0 : prevTrans;
      R[k + 'ii_costo'] = (i === 0 ? 0 : g(p.ii_ant)) + g(p.ii_mp) + g(p.ii_mod) + g(p.ii_cif);
      R[k + 'ii_igual_recibidas'] = (i > 0 && ii > 0 && Math.abs(ii - rec) < 0.5) ? 1 : 0;
      R[k + 'periodo_costo'] = n(p.mp) + n(p.mod) + n(p.cif);
      ['ant', 'mp', 'mod', 'cif'].forEach((e) => { R[k + 'c_' + e] = c[e]; });
      R[k + 'costo_total'] = c.ant + c.mp + c.mod + c.cif;
      R[k + 'cu_ant'] = div(c.ant, R[k + 'eu_ant']);
      R[k + 'cu_mp'] = div(c.mp, R[k + 'eu_mp']);
      R[k + 'cu_mod'] = div(c.mod, R[k + 'eu_mod']);
      R[k + 'cu_cif'] = div(c.cif, R[k + 'eu_cif']);
      R[k + 'cu_propio'] = R[k + 'cu_mp'] + R[k + 'cu_mod'] + R[k + 'cu_cif'];
      R[k + 'cu_total'] = R[k + 'cu_ant'] + R[k + 'cu_propio'];
      R[k + 'transferido'] = term * R[k + 'cu_total'];
      R[k + 'if_ant'] = IF * R[k + 'cu_ant'];
      R[k + 'if_mp'] = IF * pmp * R[k + 'cu_mp'];
      R[k + 'if_mod'] = IF * pmod * R[k + 'cu_mod'];
      R[k + 'if_cif'] = IF * pcif * R[k + 'cu_cif'];
      R[k + 'if_costo'] = R[k + 'if_ant'] + R[k + 'if_mp'] + R[k + 'if_mod'] + R[k + 'if_cif'];
      R[k + 'cuadre'] = R[k + 'costo_total'] - R[k + 'transferido'] - R[k + 'if_costo'];
      prevTerm = term; prevTrans = R[k + 'transferido'];
    });
    const last = deps.length - 1;
    R.n_deptos = deps.length;
    R.terminados_unid = last >= 0 ? R['d' + last + '.terminadas'] : 0;
    R.terminados_costo = last >= 0 ? R['d' + last + '.transferido'] : 0;
    R.cu_final = last >= 0 ? R['d' + last + '.cu_total'] : 0;

    // Estado de costos de producción y de ventas
    const e = d.estado || {};
    const mpPer = sum(deps, (p) => n(p.mp)), modPer = sum(deps, (p) => n(p.mod)), cifPer = sum(deps, (p) => n(p.cif));
    R['e.mp_periodo'] = mpPer; R['e.mod'] = modPer; R['e.cif'] = cifPer;
    estadoComun(R, e, mpPer, modPer, cifPer,
      sum(deps, (p, i) => R['d' + i + '.ii_costo']),
      sum(deps, (p, i) => R['d' + i + '.if_costo']));
    R['e.check_terminados'] = R.terminados_costo;
    // Inventario de producto terminado (promedio ponderado)
    const iiU = n(e.inv_ini_pt_unid), iiV = n(e.inv_ini_pt_valor), vend = n(e.vendidas);
    const dispU = iiU + R.terminados_unid;
    R['e.pt_disp_unid'] = dispU;
    R['e.pt_cu'] = div(iiV + R['e.costo_terminados'], dispU);
    R['e.pt_fin_unid'] = dispU - vend;
    R['e.inv_ini_pt'] = iiV;
    R['e.inv_fin_pt'] = R['e.pt_fin_unid'] * R['e.pt_cu'];
    R['e.disponible_venta'] = iiV + R['e.costo_terminados'];
    R['e.costo_ventas'] = R['e.disponible_venta'] - R['e.inv_fin_pt'];
    R['e.ventas'] = vend * n(e.precio);
    resultados(R, e);
    return R;
  }

  function estadoComun(R, e, mpPer, mod, cif, iipp, ifpp) {
    const detalle = n(e.compras_mp) > 0 || n(e.inv_ini_mp) > 0 || n(e.inv_fin_mp) > 0;
    R['e.detalle_mp'] = detalle ? 1 : 0;
    R['e.inv_ini_mp'] = n(e.inv_ini_mp); R['e.compras_mp'] = n(e.compras_mp); R['e.inv_fin_mp'] = n(e.inv_fin_mp);
    R['e.mp_disponible'] = n(e.inv_ini_mp) + n(e.compras_mp);
    R['e.mp_usada'] = detalle ? R['e.mp_disponible'] - n(e.inv_fin_mp) : mpPer;
    R['e.mp_diferencia'] = R['e.mp_usada'] - mpPer;
    R['e.mod'] = mod; R['e.cif'] = cif;
    R['e.costo_prod'] = R['e.mp_usada'] + mod + cif;
    R['e.inv_ini_pp'] = iipp; R['e.inv_fin_pp'] = ifpp;
    R['e.costo_en_proceso'] = R['e.costo_prod'] + iipp;
    R['e.costo_terminados'] = R['e.costo_prod'] + iipp - ifpp;
  }

  function resultados(R, e) {
    R['e.utilidad_bruta'] = R['e.ventas'] - R['e.costo_ventas'];
    R['e.gastos_admin'] = n(e.gastos_admin); R['e.gastos_ventas'] = n(e.gastos_ventas);
    R['e.gastos'] = R['e.gastos_admin'] + R['e.gastos_ventas'];
    R['e.utilidad_op'] = R['e.utilidad_bruta'] - R['e.gastos'];
    R['e.margen_bruto'] = div(R['e.utilidad_bruta'], R['e.ventas']);
    R['e.margen_op'] = div(R['e.utilidad_op'], R['e.ventas']);
  }

  /* ------------------------------------------------------------------ PEDIDOS */
  function calcPedidos(d) {
    const R = {};
    const c = d.cif || {};
    R.tasa = div(n(c.presupuesto), n(c.base_presupuestada));
    const ords = d.ordenes || [];
    let tMP = 0, tMOD = 0, tCIF = 0, tSaldo = 0, ifpp = 0, ifpt = 0, ventas = 0, costoVend = 0;
    ords.forEach((o, i) => {
      const k = 'o' + i + '.';
      const mp = sum(o.mp, (r) => n(r.cant) * n(r.valor));
      const mod = sum(o.mod, (r) => n(r.horas) * n(r.tarifa));
      const horas = sum(o.mod, (r) => n(r.horas));
      let base = horas;
      if (c.base === 'horas_maq') base = n(o.horas_maq);
      else if (c.base === 'costo_mod') base = mod;
      else if (c.base === 'unidades') base = n(o.unidades);
      else if (c.base === 'costo_mp') base = mp;
      const cif = base * R.tasa;
      const saldo = n(o.saldo_ini);
      const total = saldo + mp + mod + cif;
      R[k + 'mp'] = mp; R[k + 'mod'] = mod; R[k + 'horas'] = horas; R[k + 'base'] = base;
      R[k + 'cif'] = cif; R[k + 'saldo'] = saldo; R[k + 'total'] = total;
      R[k + 'cu'] = div(total, n(o.unidades));
      R[k + 'precio'] = n(o.precio);
      R[k + 'utilidad'] = n(o.precio) - total;
      R[k + 'margen'] = div(n(o.precio) - total, n(o.precio));
      tMP += mp; tMOD += mod; tCIF += cif; tSaldo += saldo;
      if (o.estado === 'proceso') ifpp += total;
      else if (o.estado === 'terminada') ifpt += total;
      else { ventas += n(o.precio); costoVend += total; }
    });
    R.n_ordenes = ords.length;
    R.cif_aplicados = tCIF;
    R.cif_reales = n(c.reales);
    R.variacion_cif = R.cif_reales - tCIF; // + subaplicados, − sobreaplicados
    const e = d.estado || {};
    estadoComun(R, e, tMP, tMOD, tCIF, tSaldo, ifpp);
    R['e.inv_ini_pt'] = n(e.inv_ini_pt);
    R['e.inv_fin_pt'] = ifpt;
    R['e.disponible_venta'] = n(e.inv_ini_pt) + R['e.costo_terminados'];
    R['e.costo_ventas_sin'] = R['e.disponible_venta'] - ifpt;
    R['e.variacion_cif'] = R.variacion_cif;
    R['e.costo_ventas'] = R['e.costo_ventas_sin'] + R.variacion_cif;
    R['e.ventas'] = ventas + n(e.otras_ventas);
    R.costo_vendidas = costoVend;
    resultados(R, e);
    return R;
  }

  /* ------------------------------------------------------------------ ESTÁNDAR */
  function calcEstandar(d) {
    const R = {};
    const p = d.ppto || {};
    R.ppto_unid = n(p.ventas) + n(p.inv_final) - n(p.inv_inicial);
    const mp = d.mp || [], mod = d.mod || [];
    R.h_std_u = sum(mod, (r) => n(r.horas_std));
    R.h_ppto = R.ppto_unid * R.h_std_u;
    const c = d.cif || {};
    R.cif_fijo = n(c.presupuesto_fijo); R.cif_var = n(c.presupuesto_variable);
    R.cif_ppto = R.cif_fijo + R.cif_var;
    R.tasa = div(R.cif_ppto, R.h_ppto);
    R.tasa_fija = div(R.cif_fijo, R.h_ppto); R.tasa_var = div(R.cif_var, R.h_ppto);
    mp.forEach((r, i) => { R['mp' + i + '.std_u'] = n(r.cant_std) * n(r.precio_std); });
    mod.forEach((r, i) => { R['mod' + i + '.std_u'] = n(r.horas_std) * n(r.tarifa_std); });
    R.mp_u = sum(mp, (r, i) => R['mp' + i + '.std_u']);
    R.mod_u = sum(mod, (r, i) => R['mod' + i + '.std_u']);
    R.cif_u = R.h_std_u * R.tasa;
    R.cif_fijo_u = R.h_std_u * R.tasa_fija; R.cif_var_u = R.h_std_u * R.tasa_var;
    R.std_u = R.mp_u + R.mod_u + R.cif_u;

    const U = n((d.real || {}).unidades);
    R.U = U;
    let mpStd = 0, mpReal = 0, vpMP = 0, vqMP = 0;
    mp.forEach((r, i) => {
      const k = 'mp' + i + '.';
      const qe = n(r.cant_std) * U, qr = n(r.cant_real);
      R[k + 'qe'] = qe; R[k + 'std'] = qe * n(r.precio_std); R[k + 'real'] = qr * n(r.precio_real);
      R[k + 'vp'] = (n(r.precio_real) - n(r.precio_std)) * qr;
      R[k + 'vq'] = (qr - qe) * n(r.precio_std);
      R[k + 'vt'] = R[k + 'real'] - R[k + 'std'];
      mpStd += R[k + 'std']; mpReal += R[k + 'real']; vpMP += R[k + 'vp']; vqMP += R[k + 'vq'];
    });
    let modStd = 0, modReal = 0, vtMOD = 0, veMOD = 0, hReal = 0;
    mod.forEach((r, i) => {
      const k = 'mod' + i + '.';
      const he = n(r.horas_std) * U, hr = n(r.horas_real);
      R[k + 'he'] = he; R[k + 'std'] = he * n(r.tarifa_std); R[k + 'real'] = hr * n(r.tarifa_real);
      R[k + 'vt'] = (n(r.tarifa_real) - n(r.tarifa_std)) * hr;
      R[k + 've'] = (hr - he) * n(r.tarifa_std);
      R[k + 'vtot'] = R[k + 'real'] - R[k + 'std'];
      modStd += R[k + 'std']; modReal += R[k + 'real']; vtMOD += R[k + 'vt']; veMOD += R[k + 've']; hReal += hr;
    });
    Object.assign(R, { mp_std: mpStd, mp_real: mpReal, mp_vp: vpMP, mp_vq: vqMP, mp_vt: mpReal - mpStd,
      mod_std: modStd, mod_real: modReal, mod_vt: vtMOD, mod_ve: veMOD, mod_vtot: modReal - modStd });
    R.h_real = hReal;
    R.h_std = R.h_std_u * U;
    R.cif_aplicado = R.h_std * R.tasa;
    R.cif_real = n(c.reales);
    R.cif_vtot = R.cif_real - R.cif_aplicado;
    // Método del presupuesto flexible (sesión 12): el presupuesto se ajusta a las horas reales
    R.flexible = c.metodo === 'flexible' ? 1 : 0;
    R.cif_ppto_ajustado = R.cif_fijo + R.tasa_var * R.h_real;
    R.cif_vppto = R.flexible ? R.cif_real - R.cif_ppto_ajustado : R.cif_real - R.cif_ppto;
    R.cif_vcap = R.flexible ? R.cif_ppto_ajustado - R.tasa * R.h_real : (R.h_ppto - R.h_real) * R.tasa;
    R.cif_vefi = (R.h_real - R.h_std) * R.tasa;
    R.cif_vcap2 = (R.h_ppto - R.h_std) * R.tasa;
    R.total_std = mpStd + modStd + R.cif_aplicado;
    R.total_real = mpReal + modReal + R.cif_real;
    R.total_var = R.total_real - R.total_std;
    R.real_u = div(R.total_real, U);
    return R;
  }

  /* ------------------------------------------------------------------ ABC */
  function calcABC(d) {
    const R = {};
    const rec = d.recursos || [], act = d.actividades || [], obj = d.objetos || [];
    rec.forEach((r, i) => {
      R['r' + i + '.suma_pct'] = sum(act, (a, j) => n((r.pct || [])[j]));
      act.forEach((a, j) => { R['r' + i + '.a' + j] = n(r.valor) * n((r.pct || [])[j]) / 100; });
    });
    R.total_recursos = sum(rec, (r) => n(r.valor));
    act.forEach((a, j) => {
      const k = 'a' + j + '.';
      R[k + 'costo'] = sum(rec, (r, i) => R['r' + i + '.a' + j]);
      R[k + 'inductor_total'] = sum(obj, (o, m) => n((a.consumo || [])[m]));
      R[k + 'tasa'] = div(R[k + 'costo'], R[k + 'inductor_total']);
      obj.forEach((o, m) => { R[k + 'o' + m] = n((a.consumo || [])[m]) * R[k + 'tasa']; });
    });
    R.total_actividades = sum(act, (a, j) => R['a' + j + '.costo']);
    R.sin_asignar = R.total_recursos - R.total_actividades;
    const totU = sum(obj, (o) => n(o.unidades));
    obj.forEach((o, m) => {
      const k = 'o' + m + '.';
      R[k + 'costo'] = sum(act, (a, j) => R['a' + j + '.o' + m]);
      R[k + 'cu'] = div(R[k + 'costo'], n(o.unidades));
      R[k + 'margen'] = pct(o.margen, 0);
      R[k + 'utilidad_u'] = R[k + 'cu'] * R[k + 'margen'];
      R[k + 'precio'] = R[k + 'cu'] + R[k + 'utilidad_u'];
      R[k + 'trad'] = R.total_actividades * div(n(o.unidades), totU);
      R[k + 'trad_cu'] = div(R[k + 'trad'], n(o.unidades));
      R[k + 'dif'] = R[k + 'costo'] - R[k + 'trad'];
    });
    R.total_objetos = sum(obj, (o, m) => R['o' + m + '.costo']);
    return R;
  }


  /* ------------------------------------------------------------------ ELEMENTOS Y ESTADO DE COSTOS
     Formato del libro de clase (Sinisterra, cap. 1): estado del costo de materiales directos usados,
     estado del costo de productos terminados, estado del costo de ventas y estado de resultados. */
  const CLASES = ['MD', 'MOD', 'CIF', 'GADM', 'GVEN'];
  function calcEstado(d) {
    const R = {};
    const ero = d.erogaciones || [];
    CLASES.forEach((c) => { R['t.' + c] = sum(ero.filter((x) => x.clase === c), (x) => n(x.valor)); });
    R['t.sin_clasificar'] = ero.filter((x) => !x.clase && n(x.valor)).length;
    R['t.costo_total'] = R['t.MD'] + R['t.MOD'] + R['t.CIF'];
    R['t.gastos'] = R['t.GADM'] + R['t.GVEN'];
    const m = d.materiales || {};
    const det = n(m.inicial) > 0 || n(m.compras) > 0 || n(m.final) > 0;
    R['m.detalle'] = det ? 1 : 0;
    R['m.compras_netas'] = n(m.compras) - n(m.devoluciones);
    R['m.disponibles'] = n(m.inicial) + R['m.compras_netas'];
    R['m.usados'] = det ? R['m.disponibles'] - n(m.final) + R['t.MD'] : R['t.MD'];
    R['e.mp_usada'] = R['m.usados'];
    R['e.mod'] = R['t.MOD'];
    R['e.cif'] = R['t.CIF'];
    R['e.costo_prod'] = R['m.usados'] + R['t.MOD'] + R['t.CIF'];
    const i = d.inventarios || {};
    R['e.inv_ini_pp'] = n(i.pp_inicial); R['e.inv_fin_pp'] = n(i.pp_final);
    R['e.costo_en_proceso'] = R['e.costo_prod'] + R['e.inv_ini_pp'];
    R['e.costo_terminados'] = R['e.costo_en_proceso'] - R['e.inv_fin_pp'];
    R['e.inv_ini_pt'] = n(i.pt_inicial); R['e.inv_fin_pt'] = n(i.pt_final);
    R['e.disponible_venta'] = R['e.inv_ini_pt'] + R['e.costo_terminados'];
    R['e.costo_ventas'] = R['e.disponible_venta'] - R['e.inv_fin_pt'];
    R['u.producidas'] = n(i.unidades);
    R['u.costo_unitario'] = div(R['e.costo_terminados'], n(i.unidades));
    const v = d.ventas || {};
    R['e.ingresos'] = n(v.ingresos); R['e.devol_ventas'] = n(v.devoluciones);
    R['e.ventas'] = R['e.ingresos'] - R['e.devol_ventas'];
    R['e.gastos_admin'] = R['t.GADM']; R['e.gastos_ventas'] = R['t.GVEN'];
    R['e.utilidad_bruta'] = R['e.ventas'] - R['e.costo_ventas'];
    R['e.gastos'] = R['t.gastos'];
    R['e.utilidad_op'] = R['e.utilidad_bruta'] - R['e.gastos'];
    R['e.margen_bruto'] = div(R['e.utilidad_bruta'], R['e.ventas']);
    R['e.margen_op'] = div(R['e.utilidad_op'], R['e.ventas']);
    return R;
  }


  /* ------------------------------------------------------------------ MI FÁBRICA (proyecto del curso, avances 1 a 3)
     Igual a las hojas "Empresa N" del Excel MiFabrica: tarjeta de datos, costos por departamento e informe de cantidades. */
  function calcFabrica(d) {
    const R = {};
    const g = d.general || {};
    const prod = n(g.produccion), op = n(g.operarios), sal = n(g.salario), fac = n(g.factor);
    const modOp = sal * (1 + fac);
    R['f.mod_operario'] = modOp;
    R['f.mod'] = op * modOp;
    R['f.mod_u'] = div(R['f.mod'], prod);
    const mp = d.mp || [];
    mp.forEach((m, i) => { R['mp' + i + '.u'] = n(m.cant) * n(m.precio); R['mp' + i + '.mes'] = R['mp' + i + '.u'] * prod; });
    R['f.mp_u'] = sum(mp, (m, i) => R['mp' + i + '.u']);
    R['f.mp'] = sum(mp, (m, i) => R['mp' + i + '.mes']);
    const cif = d.cif || [];
    R['f.cif'] = sum(cif, (c) => n(c.valor));
    R['f.cif_u'] = div(R['f.cif'], prod);
    R['f.costo'] = R['f.mp'] + R['f.mod'] + R['f.cif'];
    R['f.cu'] = div(R['f.costo'], prod);
    R['f.precio'] = n(g.precio);
    R['f.mp_pct_precio'] = div(R['f.mp_u'], n(g.precio));
    // Avance 2: costos por departamento
    R['d1.mp'] = sum(mp, (m, i) => (String(m.depto) === '2' ? 0 : R['mp' + i + '.mes']));
    R['d2.mp'] = R['f.mp'] - R['d1.mp'];
    const op1 = Math.min(n(d.op_d1), op);
    R['d1.op'] = op1; R['d2.op'] = op - op1;
    R['d1.mod'] = op1 * modOp; R['d2.mod'] = R['f.mod'] - R['d1.mod'];
    cif.forEach((c, i) => { const v = c.d1 === undefined || c.d1 === '' ? 0 : n(c.d1); R['cif' + i + '.d1'] = v; R['cif' + i + '.d2'] = n(c.valor) - v; });
    R['d1.cif'] = sum(cif, (c, i) => R['cif' + i + '.d1']);
    R['d2.cif'] = R['f.cif'] - R['d1.cif'];
    R['cif_negativo'] = cif.some((c, i) => R['cif' + i + '.d2'] < -0.5 || R['cif' + i + '.d1'] < -0.5) ? 1 : 0;
    ['d1', 'd2'].forEach((k) => { R[k + '.costo'] = R[k + '.mp'] + R[k + '.mod'] + R[k + '.cif']; R[k + '.cu'] = div(R[k + '.costo'], prod); });
    R['f.cu_deptos'] = R['d1.cu'] + R['d2.cu'];
    R['f.queda_u'] = n(g.precio) - R['f.cu_deptos'];
    R['f.margen'] = div(R['f.queda_u'], n(g.precio));
    // Avance 3: informe de cantidades
    const c = d.cantidades || {};
    const ini = c.iniciadas === undefined || c.iniciadas === '' ? prod : n(c.iniciadas);
    R['q.d1.iniciadas'] = ini; R['q.d1.total'] = ini;
    R['q.d1.if'] = n(c.if_d1); R['q.d1.term'] = ini - n(c.if_d1);
    R['q.d2.recibidas'] = R['q.d1.term']; R['q.d2.total'] = R['q.d1.term'];
    R['q.d2.if'] = n(c.if_d2); R['q.d2.term'] = R['q.d2.total'] - n(c.if_d2);
    R['q.en_proceso'] = n(c.if_d1) + n(c.if_d2);
    R['q.negativo'] = R['q.d1.term'] < 0 || R['q.d2.term'] < 0 ? 1 : 0;
    return R;
  }

  /* ------------------------------------------------------------------ Plantillas */
  const plantillas = {
    fabrica: {
      blanco: () => ({
        general: { empresa: '', producto: '', unidad: 'unidad', depto1: 'Departamento 1', depto2: 'Departamento 2', salario: 1800000, factor: 0.52 },
        mp: [{ depto: 1 }, { depto: 1 }], cif: [{}, {}], cantidades: {}, manual: {}, notas: {},
      }),
      ejemplo: () => ({
        general: { empresa: 'Panadería El Buen Trigo', producto: 'Pan', unidad: 'pan', produccion: 12000,
          depto1: 'Mezcla y amasado', depto2: 'Horneado y empaque', operarios: 2, salario: 1800000, factor: 0.527777778, servicio: 'Desayunos empresariales',
          por_que: 'Produce en serie panes iguales, por etapas: primero se mezcla y amasa, luego se hornea y empaca.' },
        mp: [
          { nombre: 'Harina de trigo', um: 'kg', cant: 0.104166667, precio: 1000, depto: 1 },
          { nombre: 'Queso costeño', um: 'kg', cant: 0.005, precio: 15000, depto: 1 },
          { nombre: 'Huevos', um: 'unidad', cant: 0.1, precio: 350, depto: 1 },
          { nombre: 'Mantequilla y margarina', um: 'kg', cant: 0.004, precio: 7916.666667, depto: 1 },
          { nombre: 'Azúcar', um: 'kg', cant: 0.004166667, precio: 4200, depto: 1 },
        ],
        cif: [
          { nombre: 'Supervisor de producción', valor: 2500000, d1: 1250000 }, { nombre: 'Energía eléctrica', valor: 480000, d1: 220000 },
          { nombre: 'Gas del horno', valor: 650000, d1: 0 }, { nombre: 'Arriendo de la planta', valor: 1200000, d1: 600000 },
          { nombre: 'Depreciación horno y amasadora', valor: 300000, d1: 100000 }, { nombre: 'Levadura, sal y esencias', valor: 120000, d1: 120000 },
          { nombre: 'Mantenimiento de la amasadora', valor: 150000, d1: 150000 }, { nombre: 'Aseo de la planta', valor: 100000, d1: 50000 },
        ],
        op_d1: 1,
        cantidades: { iniciadas: 12500, if_d1: 500, if_d2: 400 },
        manual: {}, notas: {},
      }),
    },
    estado: {
      blanco: () => ({
        general: { empresa: '', periodo: '' },
        erogaciones: [{}, {}, {}],
        materiales: {}, inventarios: {}, ventas: {}, manual: {}, notas: {},
      }),
      ejemplo: () => ({
        general: { empresa: 'Manufacturas Tecsa Ltda.', periodo: 'Año pasado',
          enunciado: 'Ejemplo del libro de clase (Sinisterra, Contabilidad de costos, cap. 1). Con las erogaciones del año y los inventarios iniciales y finales, preparar el estado del costo de materiales directos usados, el estado del costo de productos terminados, el estado del costo de ventas y el estado de resultados.' },
        erogaciones: [
          { desc: 'Salarios y prestaciones de los operarios de producción', valor: 1150000, clase: 'MOD' },
          { desc: 'Materiales indirectos', valor: 32000, clase: 'CIF' },
          { desc: 'Mano de obra indirecta (supervisión, almacén)', valor: 362000, clase: 'CIF' },
          { desc: 'Arrendamiento de la fábrica', valor: 184000, clase: 'CIF' },
          { desc: 'Seguros de fábrica', valor: 274000, clase: 'CIF' },
          { desc: 'Depreciación de fábrica', valor: 82500, clase: 'CIF' },
          { desc: 'Impuesto predial de la fábrica', valor: 37500, clase: 'CIF' },
          { desc: 'Suministros de fábrica', valor: 353000, clase: 'CIF' },
          { desc: 'Gastos de administración', valor: 815300, clase: 'GADM' },
          { desc: 'Gastos de ventas', valor: 1113900, clase: 'GVEN' },
        ],
        materiales: { inicial: 170000, compras: 694700, devoluciones: 17200, final: 152000 },
        inventarios: { pp_inicial: 415500, pp_final: 310000, pt_inicial: 512000, pt_final: 495000 },
        ventas: { ingresos: 7118000, devoluciones: 223000 },
        manual: {}, notas: {},
      }),
    },
    procesos: {
      blanco: () => ({
        general: { producto: '', periodo: '' },
        deptos: [
          { nombre: 'Departamento 1', if_pct_mp: 100 },
          { nombre: 'Departamento 2', if_pct_mp: 100 },
        ],
        estado: {}, manual: {}, notas: {},
      }),
      ejemplo: () => ({
        general: { producto: 'Producto único (ejercicio JARA S.A.)', periodo: 'Mes de enero',
          enunciado: 'La compañía manufacturera JARA S.A. costea su producción por procesos y fabrica un solo producto en tres departamentos (A, B y C). Los materiales se agregan al inicio del Dpto A; la mano de obra y los CIF se aplican de manera uniforme.' },
        deptos: [
          { nombre: 'Dpto A', iniciadas: 3880, if_unid: 780, if_pct_mp: 100, if_pct_mod: 50, if_pct_cif: 50, mp: 620000, mod: 390000, cif: 208000 },
          { nombre: 'Dpto B', if_unid: 1160, if_pct_mp: 100, if_pct_mod: 40, if_pct_cif: 40, mod: 244100, cif: 130200 },
          { nombre: 'Dpto C', if_unid: 940, if_pct_mp: 100, if_pct_mod: 30, if_pct_cif: 30, mod: 120000, cif: 62000 },
        ],
        estado: { vendidas: 800, precio: 950, gastos_admin: 120000, gastos_ventas: 80000 },
        manual: {}, notas: {},
      }),
    },
    pedidos: {
      blanco: () => ({
        general: { periodo: '' },
        cif: { base: 'horas_mod' },
        ordenes: [{ numero: 'OP-001', estado: 'proceso', mp: [{}], mod: [{}] }],
        estado: {}, manual: {}, notas: {},
      }),
      ejemplo: () => ({
        general: { periodo: 'Mes de marzo', enunciado: 'Muebles El Roble fabrica sobre pedido. Asigna los CIF con una tasa predeterminada por hora de mano de obra directa. En el mes trabajó tres órdenes de producción.' },
        cif: { base: 'horas_mod', presupuesto: 24000000, base_presupuestada: 3000, reales: 4000000 },
        ordenes: [
          { numero: 'OP-101', cliente: 'Hotel Sol', producto: 'Mesas de comedor', unidades: 20, estado: 'vendida', precio: 10500000,
            mp: [{ desc: 'Tablones de madera', cant: 40, valor: 85000 }, { desc: 'Herrajes', cant: 20, valor: 25000 }],
            mod: [{ desc: 'Carpintero', horas: 120, tarifa: 12000 }, { desc: 'Pintor', horas: 40, tarifa: 11000 }] },
          { numero: 'OP-102', cliente: 'Colegio Andino', producto: 'Sillas', unidades: 50, estado: 'terminada', precio: 9000000,
            mp: [{ desc: 'Madera para sillas', cant: 50, valor: 40000 }, { desc: 'Tela tapizado', cant: 50, valor: 15000 }],
            mod: [{ desc: 'Carpintero', horas: 150, tarifa: 12000 }, { desc: 'Tapicero', horas: 50, tarifa: 11000 }] },
          { numero: 'OP-103', cliente: 'Oficinas Centro', producto: 'Escritorios', unidades: 10, estado: 'proceso', precio: 7000000,
            mp: [{ desc: 'Tablones de madera', cant: 30, valor: 85000 }],
            mod: [{ desc: 'Carpintero', horas: 80, tarifa: 12000 }] },
        ],
        estado: { gastos_admin: 900000, gastos_ventas: 600000 },
        manual: {}, notas: {},
      }),
    },
    estandar: {
      blanco: () => ({
        general: { producto: '', unidad: 'unidad' },
        ppto: {}, mp: [{}], mod: [{}], cif: {}, real: {}, manual: {}, notas: {},
      }),
      ejemplo: () => ({
        general: { producto: 'Producto A (ejemplo de clase)', unidad: 'unidad',
          enunciado: 'Ejemplo del archivo COSTO ESTÁNDAR: cada unidad necesita 7 kilos de materia prima a $2,80 y 7 horas de mano de obra a $2,10. Se presupuestaron 280 unidades con CIF de $3.920. Se fabricaron realmente 315 unidades.' },
        ppto: { ventas: 280, inv_final: 0, inv_inicial: 0 },
        mp: [{ nombre: 'Materia prima A', unidad: 'kilo', cant_std: 7, precio_std: 2.8, cant_real: 2215, precio_real: 3 }],
        mod: [{ nombre: 'Operación', horas_std: 7, tarifa_std: 2.1, horas_real: 2170, tarifa_real: 2.12 }],
        cif: { presupuesto_fijo: 1960, presupuesto_variable: 1960, reales: 4725 },
        real: { unidades: 315 },
        manual: {}, notas: {},
      }),
    },
    abc: {
      blanco: () => ({
        general: { empresa: '' },
        recursos: [{ nombre: '', pct: [] }],
        actividades: [{ nombre: 'Actividad 1', inductor: '', consumo: [] }],
        objetos: [{ nombre: 'Servicio 1', unidades: 1, margen: 30 }],
        manual: {}, notas: {},
      }),
      ejemplo: () => {
        const p = [3, 6, 12, 45, 15, 19];
        const rec = [['Salarios', 17050646], ['Arrendamiento', 1500000], ['Papelería', 350000], ['Servicios públicos', 350000],
          ['Depreciación', 264000], ['Seguros', 292000], ['Industria y comercio', 150000]]
          .map(([nombre, valor]) => ({ nombre, valor, pct: p.slice() }));
        rec.push({ nombre: 'Licencia de software', valor: 4200000, pct: [0, 0, 12, 50, 15, 23] });
        const cons = [45, 25, 10, 20];
        return {
          general: { empresa: 'A&H Asesorías Empresariales SAS',
            enunciado: 'Ejemplo del archivo COSTOS ABC: la firma presta servicios contables. Reparte sus recursos entre seis actividades y luego cuesta cada informe con inductores de segundo nivel. Margen de utilidad del 45% por informe; se atienden 10 clientes.' },
          recursos: rec,
          actividades: ['Recolectar información', 'Organizar los documentos', 'Revisar información contable', 'Procesar información',
            'Realizar cierre contable', 'Preparar informes'].map((nombre) => ({ nombre, inductor: 'Participación %', consumo: cons.slice() })),
          objetos: [['Estado de situación financiera'], ['Estado de resultados'], ['Estado de cambios en el patrimonio'], ['Flujo de efectivo']]
            .map(([nombre]) => ({ nombre, unidades: 10, margen: 45 })),
          manual: {}, notas: {},
        };
      },
    },
  };

  /* v12.4 · ¿El valor escrito es el correcto, admitiendo redondeo (no aproximaciones)?
     - Vale el valor exacto redondeado a los decimales que escribió el aprendiz (1.234,567 → 1.235 · 1.234,6 · 1.234,57).
     - En pesos (no en unidades) se admite hasta $ 2 de diferencia por redondeo.
     - En pesos también vale el resultado que sale si el aprendiz redondeó antes los costos unitarios/tasas
       (a pesos o a 2 decimales) y las unidades equivalentes: así no hay que recalcular lo ya entregado.
     Aproximaciones mayores (p. ej. 9.960 en vez de 10.000) siguen siendo ✘. */
  function decimales(s) {
    if (typeof s === 'number') { const m = String(s).match(/\.(\d+)/); return m ? m[1].length : 0; }
    let t = String(s).trim().replace(/[\s$%()]/g, '');
    if (t.includes(',')) { const m = t.split(',')[1].match(/^\d*/); return m ? m[0].length : 0; }
    if ((t.match(/\./g) || []).length > 1 || /^-?\d{1,3}\.\d{3}$/.test(t)) return 0;
    const m = t.match(/\.(\d+)/); return m ? m[1].length : 0;
  }
  function igual(escrito, correcto) {
    const a = parseNum(escrito), b = typeof correcto === 'number' ? correcto : parseNum(correcto);
    if (!isFinite(a) || !isFinite(b)) return false;
    const d = Math.min(decimales(escrito), 8);
    return Math.abs(a - b) <= 0.5 * Math.pow(10, -d) + 1e-9 * Math.max(1, Math.abs(b));
  }
  const CACHE = typeof WeakMap !== 'undefined' ? new WeakMap() : null;
  function conRedondeo(dec, fn) { const antes = RED; RED = dec; try { return fn() || {}; } catch (e) { return {}; } finally { RED = antes; } }
  /* escrito: lo que escribió el aprendiz · key/R: resultado exacto · kind: 'unid' o pesos · recalc(): vuelve a calcular con los mismos datos */
  function aceptado(escrito, key, R, kind, recalc) {
    const b = R ? R[key] : undefined;
    if (igual(escrito, b)) return true;
    if (kind && kind !== 'money') return false; // unidades, porcentajes y tasas: solo redondeo normal
    const a = parseNum(escrito);
    if (!isFinite(a) || !isFinite(b)) return false;
    const cerca = (x) => isFinite(x) && Math.abs(a - x) <= 2 + 1e-9 * Math.abs(x);
    if (cerca(b)) return true;
    if (!recalc || !R) return false;
    let alt = CACHE && CACHE.get(R);
    if (!alt) { alt = [conRedondeo(0, recalc), conRedondeo(2, recalc)]; if (CACHE) CACHE.set(R, alt); }
    return alt.some((Rx) => cerca(Rx[key]));
  }
  const api = { parseNum, igual, aceptado, conRedondeo, n, calc: { fabrica: calcFabrica, estado: calcEstado, procesos: calcProcesos, pedidos: calcPedidos, estandar: calcEstandar, abc: calcABC }, plantillas };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Costos = api;
})(this);

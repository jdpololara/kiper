/**
 * activos_app.py líneas 5477-5972: activos fijos e intangibles (compra o saldo inicial, hoja de vida, depreciación
 * del mes por cualquiera de los 5 métodos, mantenimiento, mejora, cambio de estimación y venta o baja).
 */
import { db, type Row } from '@/lib/server/db';
import { pyG, pyLoads, pyRound } from '@/lib/server/py';
import { abort, error, json } from '@/lib/server/taller-app';
import { ahora, fechaOk, hoy, num, pesos, type Activos } from './base';
import { CLASES, METODOS } from './constantes';
import { cop, finDeMes, mesesEntre, periodoDe, periodoValido, r0 } from './documentos';

const MESES_N = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
export const nombMes = (p: string) => `${MESES_N[parseInt(p.slice(5, 7), 10) - 1]} de ${p.slice(0, 4)}`;
type Clase = { nombre: string; activo: string; acum: string | null; adm: string | null; ven: string | null };
const CL = CLASES as unknown as Record<string, Clase>;
const MET = METODOS as unknown as Record<string, string>;

export function claseDe(a: Row): Clase {
  const c = CL[a.clase];
  if (!c) abort(400, 'Clase de activo inválida');
  return c;
}

/** Proyección anual del método original: [año, VL inicial, depreciación, acumulada, VL final]. */
export function tablaAnual(a: Row): (number | null)[][] {
  const costo = a.costo - 0, res = a.residual || 0;
  const nM = Math.trunc(a.vida_meses || 0);
  if (a.clase === 'terrenos' || nM <= 0) return [];
  const anos = Math.ceil(nM / 12);
  const imp = costo - res;
  const met = a.metodo;
  const out: (number | null)[][] = [];
  let vl = costo, ac = 0, tasa: number | null = null;
  if (met === 'saldos_decrecientes') tasa = res > 0 && costo > 0 ? pyRound(1 - (res / costo) ** (1 / anos), 4) : null;
  if (met === 'doble_saldo') tasa = 2 / anos;
  const suma = Math.floor((anos * (anos + 1)) / 2);
  for (let k = 1; k <= anos; k++) {
    let dep: number | null;
    if (met === 'suma_digitos') dep = r0((imp * (anos - k + 1)) / suma);
    else if ((met === 'saldos_decrecientes' || met === 'doble_saldo') && tasa) dep = r0(vl * tasa);
    else if (met === 'unidades') dep = null;
    else dep = r0((imp / nM) * Math.min(12, nM - 12 * (k - 1)));
    if (dep === null) {
      out.push([k, vl, null, null, null]);
      continue;
    }
    if (k === anos || vl - dep < res) dep = vl - res;
    ac += dep;
    out.push([k, vl, dep, ac, vl - dep]);
    vl -= dep;
  }
  return out;
}

export function tasaMetodo(a: Row) {
  const anos = Math.ceil((a.vida_meses || 12) / 12);
  if (a.metodo === 'saldos_decrecientes' && a.residual && a.costo) return pyRound(1 - (a.residual / a.costo) ** (1 / anos), 4);
  if (a.metodo === 'doble_saldo') return 2 / anos;
  return null;
}

export function rutasActivosFijos(A: Activos) {
  const { app } = A;

  async function acumulada(a: Row, hastaPeriodo: string | null = null) {
    let q = "SELECT COALESCE(SUM(dp.valor),0) n FROM depreciaciones dp JOIN documentos d ON d.id=dp.documento_id WHERE dp.activo_id=? AND d.estado='activo'";
    const args: unknown[] = [a.id];
    if (hastaPeriodo) {
      q += ' AND dp.periodo<=?';
      args.push(hastaPeriodo);
    }
    return (a.acum_inicial || 0) + (Number((await db.get(q, ...args))!.n) || 0);
  }
  async function ultimoMesDepreciado(a: Row) {
    const r = await db.get("SELECT MAX(dp.mes_n) n FROM depreciaciones dp JOIN documentos d ON d.id=dp.documento_id WHERE dp.activo_id=? AND d.estado='activo'", a.id);
    return Number(r?.n) || 0;
  }

  /** Cuota de depreciación o amortización del periodo: [cuota, mes_n, explicación]. */
  async function cuotaMes(a: Row, periodo: string, unidades: unknown = null): Promise<[number, number, string]> {
    if (a.clase === 'terrenos') return [0, 0, 'Los terrenos no se deprecian'];
    if (!a.fecha_uso || periodo < periodoDe(a.fecha_uso)) return [0, 0, 'Todavía no está disponible para usarse'];
    const n = mesesEntre(periodoDe(a.fecha_uso), periodo);
    const vida = Math.trunc(a.vida_meses);
    const vl = a.costo - (await acumulada(a));
    const res = a.residual || 0;
    const pendiente = r0(vl - res);
    if (pendiente <= 0) return [0, n, 'Ya está totalmente depreciado'];
    if (a.re_desde && n >= a.re_desde) {
      const vidaR = Math.trunc(a.re_vida);
      const k = n - a.re_desde + 1;
      if (k > vidaR) return [0, n, 'Terminó su vida útil'];
      let cuota = r0((a.re_base - a.re_residual) / vidaR);
      const expl = `Cambio de estimación: (${cop(a.re_base)} − ${cop(a.re_residual)}) ÷ ${vidaR} meses`;
      if (k === vidaR) cuota = r0(vl - a.re_residual);
      return [Math.max(0, Math.min(cuota, pendiente)), n, expl];
    }
    if (n > vida) return [0, n, 'Terminó su vida útil'];
    const met = a.metodo;
    const imp = a.costo - res;
    let cuota: number, expl: string;
    if (met === 'unidades') {
      if (unidades === null || unidades === undefined) abort(400, `Escriba las unidades (km, horas…) que trabajó ${a.nombre} en el mes`);
      const tarifa = a.unidades_total ? imp / a.unidades_total : 0;
      cuota = r0(num(unidades) * tarifa);
      expl = `${cop(num(unidades))} unidades × ${cop(tarifa, 4)} por unidad`;
    } else if (met === 'linea_recta') {
      cuota = r0(imp / vida);
      expl = `(${cop(a.costo)} − ${cop(res)}) ÷ ${vida} meses`;
    } else {
      const k = Math.ceil(n / 12);
      const tabla = tablaAnual(a);
      const anual = k <= tabla.length ? (tabla[k - 1][2] as number) : 0;
      const mesEnAno = n - 12 * (k - 1);
      cuota = r0(anual / 12);
      if (mesEnAno === 12 || n === vida) cuota = anual - r0(anual / 12) * (mesEnAno - 1);
      expl = `Año ${k} del método (${MET[met]}): ${cop(anual)} ÷ 12`;
    }
    if (n === vida) cuota = pendiente;
    return [Math.max(0, Math.min(cuota, pendiente)), n, expl];
  }

  async function activoDict(a0: Row) {
    const a: Row = { ...a0 };
    const c = CL[a.clase] as Clase | undefined;
    a.clase_nombre = c ? c.nombre : a.clase;
    a.metodo_nombre = MET[a.metodo] ?? a.metodo;
    a.acumulada = await acumulada(a);
    a.valor_libros = a.costo - a.acumulada;
    a.cuenta = c ? c.activo : null;
    a.meses_depreciados = await ultimoMesDepreciado(a);
    a.intangible = a.clase === 'licencias';
    const tasa = tasaMetodo(a);
    a.tasa = tasa ? pyRound(tasa * 100, 2) : null;
    return a;
  }

  async function lineasPago(eid: number, d: Row, totalNeto: number, tercero: Row, concepto: string): Promise<[Row, string, string | null, number | null]> {
    if (d.forma === 'credito') return [{ cuenta: '220505', concepto: `${concepto} - ${tercero.nombre}`, credito: totalNeto }, 'credito', null, null];
    const medio = d.medio || 'banco';
    const [cta, bid] = await A.cuentaMedio(eid, medio, d.banco_id);
    return [{ cuenta: cta, banco_id: bid, concepto: `${concepto} - ${tercero.nombre}`, credito: totalNeto }, 'contado', medio, bid];
  }

  function validarActivo(d: Row): [string, string, number, string] {
    const clase = d.clase;
    if (!(clase in CL)) abort(400, 'Escoja la clase de activo');
    const met = d.metodo || 'linea_recta';
    if (!(met in MET)) abort(400, 'Método inválido');
    const vida = Math.trunc(num(d.vida_meses));
    if (clase !== 'terrenos' && vida <= 0) abort(400, 'Escriba la vida útil en meses');
    if (met === 'unidades' && num(d.unidades_total) <= 0) abort(400, 'Para unidades de producción escriba las unidades totales esperadas (km, horas…)');
    if (met === 'saldos_decrecientes' && pesos(d.residual) <= 0) abort(400, 'Saldos decrecientes necesita un valor residual mayor que cero (si no tiene residual use doble saldo decreciente)');
    if (clase === 'licencias' && met !== 'linea_recta') abort(400, 'El intangible se amortiza en línea recta (política de la empresa)');
    return [clase, met, vida, d.area === 'ventas' ? 'ventas' : 'admin'];
  }

  app.get('/api/activos', async (c) => {
    await A.login(c);
    const e = await A.empresaActual(c);
    const lista = [];
    for (const a of await db.all("SELECT * FROM activos WHERE empresa_id=? AND estado!='anulado' ORDER BY codigo NULLS FIRST, id", e.id)) lista.push(await activoDict(a));
    return json({ activos: lista, clases: CLASES, metodos: METODOS });
  }, 'api_activos');

  app.get('/api/activos/<int:aid>', async (c) => {
    await A.login(c);
    const e = await A.empresaActual(c);
    const aid = Number(c.params.aid);
    const a = await db.get('SELECT * FROM activos WHERE id=? AND empresa_id=?', aid, e.id);
    if (!a) abort(404);
    const out = await activoDict(a);
    const mejoras = Number((await db.get(`SELECT COALESCE(SUM(n.valor),0) n FROM novedades n LEFT JOIN documentos d ON d.id=n.documento_id
      WHERE n.activo_id=? AND n.tipo='mejora' AND (d.estado IS NULL OR d.estado='activo')`, aid))!.n);
    out.tabla = tablaAnual({ ...a, costo: a.costo - mejoras });
    out.costo_original = a.costo - mejoras;
    out.depreciaciones = await db.all("SELECT dp.*, d.numero, d.id doc FROM depreciaciones dp JOIN documentos d ON d.id=dp.documento_id WHERE dp.activo_id=? AND d.estado='activo' ORDER BY dp.periodo, dp.id", aid);
    out.novedades = await db.all("SELECT n.*, d.numero FROM novedades n LEFT JOIN documentos d ON d.id=n.documento_id WHERE n.activo_id=? AND (d.estado IS NULL OR d.estado='activo') ORDER BY n.fecha, n.id", aid);
    if (out.documento_id) {
      const dd = await db.get('SELECT numero FROM documentos WHERE id=?', out.documento_id);
      out.documento_numero = dd ? dd.numero : null;
    }
    return json(out);
  }, 'api_activo');

  app.post('/api/activos', async (c) => {
    const u = await A.login(c);
    const e = await A.empresaActual(c);
    A.exige(c, 'activos');
    const d = await c.json<Row>();
    const eid = e.id;
    const nombre = String(d.nombre || '').trim();
    if (!nombre) abort(400, 'Escriba el nombre del activo');
    const [clase, met, vida, area] = validarActivo(d);
    const cl = CL[clase];
    const fecha = fechaOk(d.fecha || hoy());
    const fechaUso = fechaOk(d.fecha_uso || fecha);
    const residual = pesos(d.residual);
    const modo = d.modo || 'compra';
    const n0 = Number((await db.get('SELECT COUNT(*) n FROM activos WHERE empresa_id=?', eid))!.n);
    const codigo = String(d.codigo || '').trim() || `${clase === 'licencias' ? 'INT' : 'PPE'}-${String(n0 + 1).padStart(3, '0')}`;
    let costo: number, acum: number, did: number, numero: string;
    if (modo === 'inicial') {
      costo = pesos(d.costo);
      acum = pesos(d.acum_inicial);
      if (costo <= 0) abort(400, 'Escriba el costo');
      const lineas: Row[] = [{ cuenta: cl.activo, concepto: `Saldo inicial ${nombre}`, debito: costo }];
      if (acum && cl.acum) lineas.push({ cuenta: cl.acum, concepto: `Depreciación acumulada inicial ${nombre}`, credito: acum });
      lineas.push({ cuenta: '310505', concepto: 'Aporte de los socios', credito: costo - acum });
      [did, numero] = await A.crearDocumento(c, eid, 'AF', fecha, lineas, u.id, { total: costo, detalle: { modo: 'inicial' } }, d.observaciones || `Saldo inicial de ${nombre}`, codigo);
    } else {
      const t = (await A.terceroOk(eid, d.tercero_id))!;
      const precio = pesos(d.precio);
      if (precio <= 0) abort(400, 'Escriba el precio de compra (sin IVA)');
      const ivaPct = num(d.iva_pct, 19);
      const trat = d.iva_trat || 'costo';
      const adic: Row[] = [];
      for (const x of Array.isArray(d.adicionales) ? d.adicionales : []) {
        const v = pesos(x.valor);
        if (v > 0) adic.push({ descripcion: String(x.descripcion || 'Costo adicional').trim(), valor: v, iva_pct: num(x.iva_pct) });
      }
      const iva = pesos((precio * ivaPct) / 100) + adic.reduce((s, x) => s + pesos((x.valor * x.iva_pct) / 100), 0);
      const base = precio + adic.reduce((s, x) => s + x.valor, 0);
      costo = base + (trat === 'costo' ? iva : 0);
      const retPct = num(d.retencion_pct);
      const ret = retPct ? pesos((precio * retPct) / 100) : 0;
      const lineas: Row[] = [{ cuenta: cl.activo, concepto: nombre + (trat === 'costo' && iva ? ' (incluye IVA, política: IVA al costo)' : ''), debito: costo }];
      if (iva && trat !== 'costo') {
        lineas.push({ cuenta: trat === '135595' ? '135595' : A.CT.iva_desc, concepto: trat === '135595' ? 'IVA activo fijo real productivo (art. 258-1 ET)' : 'IVA descontable', debito: iva });
      }
      if (ret) lineas.push({ cuenta: '236540', concepto: `Retención en la fuente ${pyG(retPct)}%`, credito: ret });
      const [lp, forma, medio, bid] = await lineasPago(eid, d, base + iva - ret, t, 'Compra de activo');
      lineas.push(lp);
      const detalle = [{ descripcion: nombre, cantidad: 1, precio, base: precio, iva: pesos((precio * ivaPct) / 100), cuenta: cl.activo },
        ...adic.map((x) => ({ descripcion: x.descripcion, cantidad: 1, precio: x.valor, base: x.valor, iva: pesos((x.valor * x.iva_pct) / 100), cuenta: cl.activo }))];
      [did, numero] = await A.crearDocumento(c, eid, 'AF', fecha, lineas, u.id,
        { tercero_id: t.id, forma, medio, banco_id: bid, subtotal: base, iva, retencion: ret, total: base + iva, detalle }, d.observaciones ?? null, String(d.referencia || '').trim() || codigo);
      acum = 0;
    }
    if (residual >= costo && clase !== 'terrenos') abort(400, 'El valor residual debe ser menor que el costo');
    const aid = (await db.run(`INSERT INTO activos(empresa_id,codigo,nombre,clase,area,fecha_compra,fecha_uso,costo,residual,vida_meses,metodo,unidades_total,
      acum_inicial,ubicacion,responsable,soporte,documento_id,creado) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) RETURNING id`,
    eid, codigo, nombre, clase, area, fecha, fechaUso, costo, residual, vida, met, num(d.unidades_total), acum, d.ubicacion ?? null, d.responsable ?? null,
    d.soporte || numero, did, ahora())).id;
    await db.run('INSERT INTO novedades(empresa_id,activo_id,fecha,tipo,descripcion,valor,documento_id,creado) VALUES(?,?,?,?,?,?,?,?)',
      eid, aid, fecha, 'alta', modo === 'compra' ? 'Compra' : 'Saldo inicial', costo, did, ahora());
    return { ok: true, id: aid, documento: did, numero };
  }, 'api_crear_activo');

  app.put('/api/activos/<int:aid>', async (c) => {
    await A.login(c);
    const e = await A.empresaActual(c);
    A.exige(c, 'activos');
    const aid = Number(c.params.aid);
    const a = await db.get('SELECT * FROM activos WHERE id=? AND empresa_id=?', aid, e.id);
    if (!a) abort(404);
    const d = await c.json<Row>();
    for (const k of ['nombre', 'codigo', 'ubicacion', 'responsable', 'soporte']) if (k in d) await db.run(`UPDATE activos SET ${k}=? WHERE id=?`, String(d[k] || '').trim(), aid);
    if ('area' in d) await db.run('UPDATE activos SET area=? WHERE id=?', d.area === 'ventas' ? 'ventas' : 'admin', aid);
    const tecnicos = ['metodo', 'vida_meses', 'residual', 'unidades_total', 'fecha_uso'].filter((k) => k in d);
    if (tecnicos.length) {
      if (await ultimoMesDepreciado(a)) return error('Ya tiene depreciación registrada: para cambiar vida útil o residual use «Cambio de estimación»');
      const nd: Row = { ...a };
      for (const k of tecnicos) nd[k] = d[k];
      validarActivo(nd);
      await db.run('UPDATE activos SET metodo=?, vida_meses=?, residual=?, unidades_total=?, fecha_uso=? WHERE id=?',
        nd.metodo, Math.trunc(num(nd.vida_meses)), pesos(nd.residual), num(nd.unidades_total), fechaOk(nd.fecha_uso), aid);
    }
    return { ok: true };
  }, 'api_editar_activo');

  async function calcularCierre(eid: number, p: string, unidades: Row, previa: boolean) {
    const out: Row[] = [];
    for (const a0 of await db.all("SELECT * FROM activos WHERE empresa_id=? AND estado='activo' ORDER BY codigo NULLS FIRST, id", eid)) {
      const a = { ...a0 };
      if (a.clase === 'terrenos') continue;
      const ya = await db.get("SELECT d.numero FROM depreciaciones dp JOIN documentos d ON d.id=dp.documento_id WHERE dp.activo_id=? AND dp.periodo=? AND d.estado='activo'", a.id, p);
      const fila: Row = { id: a.id, codigo: a.codigo, nombre: a.nombre, metodo: MET[a.metodo], clase: a.clase, area: a.area, pide_unidades: a.metodo === 'unidades' && !a.re_desde, ya: ya ? ya.numero : null };
      if (ya) Object.assign(fila, { cuota: 0, nota: `Ya se registró en ${ya.numero}` });
      else {
        const u = unidades[String(a.id)];
        if (fila.pide_unidades && (u === null || u === undefined || u === '') && previa) {
          Object.assign(fila, { cuota: null, nota: 'Escriba las unidades del mes' });
          out.push(fila);
          continue;
        }
        const [cuota, n, expl] = await cuotaMes(a, p, u);
        Object.assign(fila, { cuota, mes_n: n, nota: expl, unidades: u ?? null });
      }
      out.push(fila);
    }
    return { periodo: p, filas: out, total: out.reduce((s, f) => s + (f.cuota || 0), 0) };
  }

  /** Vista previa del cierre de un mes: qué activos se deprecian y cuánto. */
  app.get('/api/depreciacion', async (c) => {
    await A.login(c);
    const e = await A.empresaActual(c);
    const p = periodoValido(c.args.get('periodo') || hoy().slice(0, 7));
    const unidades = (pyLoads<Row>(c.args.get('unidades') || '{}', {}) || {}) as Row;
    return json(await calcularCierre(e.id, p, unidades, true));
  }, 'api_depreciacion_previa');

  app.post('/api/depreciacion', async (c) => {
    const u = await A.login(c);
    const e = await A.empresaActual(c);
    A.exige(c, 'activos');
    const d = await c.json<Row>();
    const p = periodoValido(d.periodo);
    const calc = await calcularCierre(e.id, p, d.unidades || {}, false);
    const filas = calc.filas.filter((f) => f.cuota);
    if (!filas.length) return error('No hay nada que depreciar en ese mes (ya se registró o los activos no están en uso)');
    const gasto = new Map<string, number>(), acum = new Map<string, number>();
    for (const f of filas) {
      const cl = CL[f.clase];
      const cg = (f.area === 'ventas' ? cl.ven : cl.adm)!;
      gasto.set(cg, (gasto.get(cg) || 0) + f.cuota);
      acum.set(cl.acum!, (acum.get(cl.acum!) || 0) + f.cuota);
    }
    const lineas: Row[] = [...gasto].map(([k, v]) => ({ cuenta: k, concepto: `${k.startsWith('5165') || k.startsWith('5265') ? 'Amortización' : 'Depreciación'} de ${nombMes(p)}`, debito: v }));
    lineas.push(...[...acum].map(([k, v]) => ({ cuenta: k, concepto: `Acumulada ${nombMes(p)}`, credito: v })));
    const detalle = filas.map((f) => Object.fromEntries(['codigo', 'nombre', 'metodo', 'cuota', 'unidades', 'nota', 'mes_n'].map((k) => [k, f[k] ?? null])));
    const [did, numero] = await A.crearDocumento(c, e.id, 'DEP', finDeMes(p), lineas, u.id, { total: calc.total, detalle }, `Depreciación y amortización de ${nombMes(p)}`, p);
    for (const f of filas) {
      await db.run('INSERT INTO depreciaciones(empresa_id,activo_id,periodo,mes_n,unidades,valor,documento_id) VALUES(?,?,?,?,?,?,?)',
        e.id, f.id, p, f.mes_n, f.unidades !== null && f.unidades !== undefined && f.unidades !== '' ? num(f.unidades) : null, f.cuota, did);
    }
    return { ok: true, id: did, numero };
  }, 'api_depreciar');

  /** Mantenimiento (gasto), mejora (mayor valor + nueva estimación) o cambio de estimación. */
  app.post('/api/activos/<int:aid>/novedad', async (c) => {
    const u = await A.login(c);
    const e = await A.empresaActual(c);
    A.exige(c, 'activos');
    const eid = e.id, aid = Number(c.params.aid);
    const a0 = await db.get("SELECT * FROM activos WHERE id=? AND empresa_id=? AND estado='activo'", aid, eid);
    if (!a0) abort(404, 'Activo no encontrado o ya dado de baja');
    const a: Row = { ...a0 };
    const cl = CL[a.clase];
    const d = await c.json<Row>();
    const tipo = d.tipo;
    const fecha = fechaOk(d.fecha || hoy());
    let desc = String(d.descripcion || '').trim();
    const previo = Object.fromEntries(['costo', 're_desde', 're_base', 're_residual', 're_vida'].map((k) => [k, a[k]]));
    let did: number | null = null, numero: string | null = null, valor = 0;
    if (tipo === 'mantenimiento' || tipo === 'mejora') {
      const t = (await A.terceroOk(eid, d.tercero_id))!;
      valor = pesos(d.valor);
      if (valor <= 0) abort(400, 'Escriba el valor sin IVA');
      const iva = pesos((valor * num(d.iva_pct, 19)) / 100);
      const retPct = num(d.retencion_pct);
      const ret = retPct ? pesos((valor * retPct) / 100) : 0;
      let lineas: Row[], costoMejora = 0;
      if (tipo === 'mantenimiento') {
        const cta = a.area === 'ventas' ? (a.clase === 'vehiculos' ? '524540' : '524595') : (a.clase === 'vehiculos' ? '514540' : '514595');
        lineas = [{ cuenta: cta, concepto: `Mantenimiento ${a.nombre}: ${desc}`, debito: valor }];
        if (iva) lineas.push({ cuenta: A.CT.iva_desc, concepto: 'IVA descontable', debito: iva });
      } else {
        const trat = d.iva_trat || 'costo';
        costoMejora = valor + (trat === 'costo' ? iva : 0);
        lineas = [{ cuenta: cl.activo, concepto: `Mejora ${a.nombre}: ${desc}`, debito: costoMejora }];
        if (iva && trat !== 'costo') lineas.push({ cuenta: trat === '135595' ? '135595' : A.CT.iva_desc, concepto: 'IVA de la mejora', debito: iva });
      }
      if (ret) lineas.push({ cuenta: '236540', concepto: `Retención en la fuente ${pyG(retPct)}%`, credito: ret });
      const [lp, forma, medio, bid] = await lineasPago(eid, d, valor + iva - ret, t, tipo === 'mantenimiento' ? 'Mantenimiento' : 'Mejora');
      lineas.push(lp);
      [did, numero] = await A.crearDocumento(c, eid, 'NOV', fecha, lineas, u.id,
        { tercero_id: t.id, forma, medio, banco_id: bid, subtotal: valor, iva, retencion: ret, total: valor + iva, detalle: { tipo, activo_id: aid, previo } },
        `${tipo === 'mantenimiento' ? 'Mantenimiento' : 'Mejora'} de ${a.codigo} ${a.nombre}: ${desc}`, String(d.referencia || '').trim());
      if (tipo === 'mejora') {
        await db.run('UPDATE activos SET costo=costo+? WHERE id=?', costoMejora, aid);
        a.costo += costoMejora;
        valor = costoMejora;
      }
    } else if (tipo !== 'estimacion') abort(400, 'Tipo de novedad inválido');
    if (tipo === 'mejora' || tipo === 'estimacion') {
      const nuevaVida = Math.trunc(num(d.nueva_vida));
      if (nuevaVida <= 0) abort(400, 'Escriba la vida útil restante en meses (desde el próximo mes que se deprecie)');
      const nuevoRes = d.nuevo_residual !== null && d.nuevo_residual !== undefined && d.nuevo_residual !== '' ? pesos(d.nuevo_residual) : a.re_desde ? a.re_residual : a.residual;
      const desde = (await ultimoMesDepreciado(a)) + 1;
      const base = a.costo - (await acumulada(a));
      if (nuevoRes >= base) abort(400, 'El nuevo residual debe ser menor que el valor en libros');
      await db.run('UPDATE activos SET re_desde=?, re_base=?, re_residual=?, re_vida=? WHERE id=?', desde, base, nuevoRes, nuevaVida, aid);
      if (tipo === 'estimacion') {
        [did, numero] = await A.crearDocumento(c, eid, 'NOV', fecha, [], u.id, { total: 0, detalle: { tipo, activo_id: aid, previo } },
          `Cambio de estimación de ${a.codigo} (no genera asiento: cambia la cuota desde el próximo mes)`, '', true);
      }
      desc = (desc ? desc + ' · ' : '') + `Nueva base ${cop(base)}, residual ${cop(nuevoRes)}, vida restante ${nuevaVida} meses → cuota ${cop(r0((base - nuevoRes) / nuevaVida))}`;
    }
    await db.run('INSERT INTO novedades(empresa_id,activo_id,fecha,tipo,descripcion,valor,documento_id,creado) VALUES(?,?,?,?,?,?,?,?)', eid, aid, fecha, tipo, desc, valor, did, ahora());
    return { ok: true, id: did, numero };
  }, 'api_novedad');

  /** Venta o baja del activo: se cancelan el costo y la depreciación acumulada; la diferencia es utilidad o pérdida. */
  app.post('/api/activos/<int:aid>/retiro', async (c) => {
    const u = await A.login(c);
    const e = await A.empresaActual(c);
    A.exige(c, 'activos');
    const eid = e.id, aid = Number(c.params.aid);
    const a0 = await db.get("SELECT * FROM activos WHERE id=? AND empresa_id=? AND estado='activo'", aid, eid);
    if (!a0) abort(404, 'Activo no encontrado o ya retirado');
    const a: Row = { ...a0 };
    const cl = CL[a.clase];
    const d = await c.json<Row>();
    const fecha = fechaOk(d.fecha || hoy());
    const venta = d.tipo === 'venta';
    const ac = await acumulada(a);
    const vl = a.costo - ac;
    const lineas: Row[] = [];
    let precio = 0, iva = 0, t: Row | null = null, forma: string | null = null, medio: string | null = null, bid: number | null = null;
    if (venta) {
      t = (await A.terceroOk(eid, d.tercero_id))!;
      precio = pesos(d.precio);
      if (precio <= 0) abort(400, 'Escriba el precio de venta sin IVA');
      iva = pesos((precio * num(d.iva_pct, 19)) / 100);
      forma = d.forma === 'credito' ? 'credito' : 'contado';
      if (forma === 'credito') lineas.push({ cuenta: '130505', concepto: `Venta de ${a.nombre} - ${t!.nombre}`, debito: precio + iva });
      else {
        medio = d.medio || 'banco';
        let cta: string;
        [cta, bid] = await A.cuentaMedio(eid, medio!, d.banco_id);
        lineas.push({ cuenta: cta, banco_id: bid, concepto: `Venta de ${a.nombre} - ${t!.nombre}`, debito: precio + iva });
      }
    }
    if (ac && cl.acum) lineas.push({ cuenta: cl.acum, concepto: 'Se cancela la depreciación acumulada', debito: ac });
    const resultado = precio - vl;
    if (resultado < 0) lineas.push({ cuenta: '531015', concepto: `Pérdida en ${venta ? 'venta' : 'retiro'} de ${a.nombre}`, debito: -resultado });
    lineas.push({ cuenta: cl.activo, concepto: `Se da de baja ${a.codigo} ${a.nombre}`, credito: a.costo });
    if (iva) lineas.push({ cuenta: A.CT.iva_gen, concepto: 'IVA generado', credito: iva });
    if (resultado > 0) lineas.push({ cuenta: '424504', concepto: `Utilidad en venta de ${a.nombre}`, credito: resultado });
    const det = { activo_id: aid, costo: a.costo, acumulada: ac, valor_libros: vl, precio, resultado, tipo: venta ? 'venta' : 'baja' };
    const [did, numero] = await A.crearDocumento(c, eid, 'VA', fecha, lineas, u.id,
      { tercero_id: t ? t.id : null, forma, medio, banco_id: bid, subtotal: precio, iva, total: precio + iva, detalle: det },
      String(d.observaciones || '').trim() || `${venta ? 'Venta' : 'Baja'} de ${a.codigo} ${a.nombre}`, String(d.referencia || '').trim());
    await db.run('UPDATE activos SET estado=? WHERE id=?', venta ? 'vendido' : 'baja', aid);
    await db.run('INSERT INTO novedades(empresa_id,activo_id,fecha,tipo,descripcion,valor,documento_id,creado) VALUES(?,?,?,?,?,?,?,?)',
      eid, aid, fecha, venta ? 'venta' : 'baja', `Valor en libros ${cop(vl)}; ${resultado > 0 ? 'utilidad' : 'pérdida'} ${cop(Math.abs(resultado))}`, precio, did, ahora());
    return { ok: true, id: did, numero };
  }, 'api_retiro');

  Object.assign(A, { acumulada, ultimoMesDepreciado, cuotaMes, activoDict, lineasPago, validarActivo, calcularCierre, claseDe, tablaAnual, tasaMetodo, nombMes });
}



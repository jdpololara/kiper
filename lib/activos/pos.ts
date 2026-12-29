/**
 * activos_app.py líneas 2131-2520: POS (billetes, monedas y arqueo), turnos de caja (apertura, movimientos, cierre)
 * y el ajuste de arqueo (sobrante o faltante al cerrar el turno).
 */
import { db, type Row } from '@/lib/server/db';
import { pyDumps, pyDumpsAscii, pyRound } from '@/lib/server/py';
import { abort, json, type Ctx } from '@/lib/server/taller-app';
import { ahora, fechaOk, hoy, json as jl, miles, num, pesos, type Activos } from './base';

/** b = billete, m = moneda (el de 1.000 existe de las dos formas) */
export const DENOMINACIONES = ['b100000', 'b50000', 'b20000', 'b10000', 'b5000', 'b2000', 'b1000', 'm1000', 'm500', 'm200', 'm100', 'm50'];
const DEN_CAMBIO = ['b100000', 'b50000', 'b20000', 'b10000', 'b5000', 'b2000', 'm1000', 'm500', 'm200', 'm100', 'm50'];
export const MEDIOS_TURNO = ['efectivo', 'tarjeta_debito', 'tarjeta_credito', 'transferencia', 'credito'];
const CUENTAS_ARQUEO: Record<string, [string, string]> = {
  136595: ['Cuentas por cobrar a trabajadores - faltantes de caja', 'D'],
  519595: ['Gastos diversos - otros', 'D'],
  429581: ['Ingresos diversos - sobrantes de caja', 'C'],
};
const puntos = (x: number) => miles(x).replace(/,/g, '.');

export function limpiaDen(x: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (x && typeof x === 'object') {
    for (const [k, v] of Object.entries(x)) {
      const n = Math.trunc(num(v));
      if (DENOMINACIONES.includes(k) && n > 0) out[k] = n;
    }
  }
  return out;
}
export const sumaDen = (x: Record<string, number>) => Object.entries(x).reduce((s, [k, n]) => s + parseInt(k.slice(1), 10) * n, 0);
/** Reparte el cambio en billetes y monedas (de mayor a menor): [denominaciones, lo que no alcanza a dar en monedas]. */
export function cambioEnDen(valor: number): [Record<string, number>, number] {
  const out: Record<string, number> = {};
  let resto = pyRound(valor);
  for (const k of DEN_CAMBIO) {
    const v = parseInt(k.slice(1), 10);
    if (resto >= v) [out[k], resto] = [Math.floor(resto / v), resto % v];
  }
  return [out, resto];
}
/** [(medio, valor)] de una venta POS: la combinada trae su lista; las demás, un solo medio. */
export function pagosDoc(r: Row, det: Row): [string, number][] {
  if (r.forma === 'credito') return [['credito', r.total]];
  if (Array.isArray(det.pagos) && det.pagos.length) return det.pagos.map((p: Row) => [p.medio, p.valor]);
  return [[r.medio || 'efectivo', r.total]];
}
const detDict = (s: string | null) => {
  const d = jl(s || '{}', {});
  return d && typeof d === 'object' && !Array.isArray(d) ? (d as Row) : {};
};

export function rutasPos(A: Activos) {
  const { app } = A;

  async function posDetalle(d: Row, items: Row[], total: number, forma: string, medio: string) {
    const det: Row = { items, factura: d.factura === 'electronica' ? 'electronica' : 'pos', recibido: 0, cambio: 0 };
    if (d.vendedor) {
      const v = await db.get('SELECT nombre, username FROM users WHERE id=?', d.vendedor);
      if (v) det.vendedor = v.nombre || v.username;
    }
    if (d._pagos) det.pagos = d._pagos;
    if (forma === 'credito') {
      det.plazo = Math.trunc(num(d.plazo)) || 30;
      return det;
    }
    const cash = d._pagos ? d._efectivo ?? 0 : medio === 'efectivo' ? total : 0;
    if (!cash) {
      det.recibido = pesos(total);
      return det;
    }
    const bill = limpiaDen(d.billetes);
    const recibido = Object.keys(bill).length ? sumaDen(bill) : pesos(d.recibido || cash);
    if (recibido + 0.5 < cash) abort(400, `El dinero recibido (${puntos(recibido)}) no alcanza para pagar ${puntos(cash)} en efectivo`);
    const cambio = Math.max(0, recibido - cash);
    Object.assign(det, { recibido, cambio, efectivo: cash });
    if (Object.keys(bill).length) {
      const [cb, resto] = cambioEnDen(cambio);
      Object.assign(det, { billetes: bill, cambio_billetes: cb, redondeo: resto });
    }
    return det;
  }

  app.get('/api/arqueo', async (c) => {
    await A.login(c);
    const e = await A.empresaActual(c);
    A.exige(c, 'pos');
    const fecha = fechaOk(c.args.get('fecha') || hoy());
    const uid = c.args.get('usuario') || '';
    let todos = await db.all(`SELECT d.id,d.numero,d.total,d.forma,d.medio,d.detalle,d.usuario_id,u.nombre usuario,t.nombre tercero FROM documentos d
      LEFT JOIN users u ON u.id=d.usuario_id LEFT JOIN terceros t ON t.id=d.tercero_id
      WHERE d.empresa_id=? AND d.tipo='POS' AND d.estado='activo' AND d.fecha=? ORDER BY d.id`, e.id, fecha);
    const usuarios = new Map<number, string>();
    for (const r of todos) usuarios.set(r.usuario_id, r.usuario);
    if (uid) todos = todos.filter((r) => String(r.usuario_id) === uid);
    const entra: Row = Object.fromEntries(DENOMINACIONES.map((k) => [k, 0]));
    const sale: Row = Object.fromEntries(DENOMINACIONES.map((k) => [k, 0]));
    const medios: Row = {}, facturas: Row = { pos: 0, electronica: 0 };
    const ventas = [];
    let efectivo = 0, sinDetalle = 0, redondeo = 0;
    for (const r of todos) {
      const det = detDict(r.detalle);
      const clave = r.forma === 'credito' ? 'credito' : r.medio || 'efectivo';
      const pg = pagosDoc(r, det);
      for (const [m, v] of pg) medios[m] = (medios[m] || 0) + v;
      const fac = det.factura || 'pos';
      facturas[fac] = (facturas[fac] || 0) + r.total;
      const cash = pg.filter(([m]) => m === 'efectivo').reduce((s, [, v]) => s + v, 0);
      if (cash) {
        efectivo += cash;
        if (det.billetes && Object.keys(det.billetes).length) {
          for (const [k, n] of Object.entries(det.billetes)) entra[k] = (entra[k] || 0) + (n as number);
          for (const [k, n] of Object.entries(det.cambio_billetes || {})) sale[k] = (sale[k] || 0) + (n as number);
          redondeo += det.redondeo || 0;
        } else sinDetalle += cash;
      }
      ventas.push({
        id: r.id, numero: r.numero, tercero: r.tercero, usuario: r.usuario, total: r.total, medio: clave, factura: fac,
        recibido: det.recibido ?? null, cambio: det.cambio ?? null, billetes: det.billetes || {}, cambio_billetes: det.cambio_billetes || {},
      });
    }
    // otros movimientos de la caja general ese día (recibos, egresos, consignaciones...) que no traen billetes
    let otros = 0;
    if (!uid) {
      otros = Number((await db.get(`SELECT COALESCE(SUM(a.debito-a.credito),0) n FROM asientos a JOIN documentos d ON d.id=a.documento_id
        WHERE a.empresa_id=? AND a.cuenta='110505' AND d.estado='activo' AND d.tipo<>'POS' AND a.fecha=?`, e.id, fecha))!.n);
    }
    return json({
      fecha, denominaciones: DENOMINACIONES, entra, sale, medios, facturas, efectivo, sin_detalle: sinDetalle, redondeo, otros_caja: otros, ventas,
      usuarios: [...usuarios].map(([id, nombre]) => ({ id, nombre })),
    });
  }, 'api_arqueo');

  // ================================================================ turnos de caja (apertura y cierre)
  async function turnoAbierto(eid: number, uid: number) {
    const r = await db.get("SELECT * FROM pos_turnos WHERE empresa_id=? AND usuario_id=? AND estado='abierto' ORDER BY id DESC LIMIT 1", eid, uid);
    return r ? { ...r } : null;
  }

  /** Pago con uno o varios métodos: [líneas débito, medio, banco_id]; deja en d los datos para el detalle. */
  async function posLineasPagos(eid: number, d: Row, total: number, nombre: string): Promise<[Row[], string, number | null]> {
    const pagos: Row[] = [], lineas: Row[] = [];
    for (const p of Array.isArray(d.pagos) ? d.pagos : []) {
      const medio = p.medio || 'efectivo';
      if (!['efectivo', 'tarjeta_debito', 'tarjeta_credito', 'transferencia'].includes(medio)) abort(400, 'Método de pago no válido');
      const valor = pesos(p.valor);
      if (valor <= 0) continue;
      const [cta, bid] = await A.cuentaMedio(eid, medio, p.banco_id);
      pagos.push({ medio, valor, banco_id: bid });
      lineas.push({ cuenta: cta, banco_id: bid, concepto: `Venta de contado ${nombre} (${medio.replace(/_/g, ' ')})`, debito: valor });
    }
    if (!pagos.length) abort(400, 'Escriba el valor del pago');
    const suma = pagos.reduce((s, p) => s + p.valor, 0);
    if (Math.abs(suma - total) > 0.5) abort(400, `Los pagos suman ${puntos(suma)} y la venta es de ${puntos(total)}. Deben ser iguales.`);
    d._pagos = pagos;
    d._efectivo = pagos.filter((p) => p.medio === 'efectivo').reduce((s, p) => s + p.valor, 0);
    const medios = new Set(pagos.map((p) => p.medio));
    return [lineas, pagos.length === 1 ? pagos[0].medio : 'combinado', medios.size === 1 ? pagos[0].banco_id : null];
  }

  async function resumenTurno(t: Row) {
    const docs = await db.all(`SELECT d.id,d.tipo,d.numero,d.fecha,d.total,d.forma,d.medio,d.detalle,d.creado,t.nombre tercero FROM documentos d
      LEFT JOIN terceros t ON t.id=d.tercero_id WHERE d.empresa_id=? AND d.turno_id=? AND d.estado='activo' ORDER BY d.id`, t.empresa_id, t.id);
    const medios: Row = Object.fromEntries(MEDIOS_TURNO.map((k) => [k, 0]));
    const entra: Row = Object.fromEntries(DENOMINACIONES.map((k) => [k, 0]));
    const sale: Row = Object.fromEntries(DENOMINACIONES.map((k) => [k, 0]));
    const ventas: Row[] = [], devol: Row[] = [];
    let totalVentas = 0, efectivo = 0, redondeo = 0, sinDetalle = 0, devEfectivo = 0, devOtros = 0;
    const facturas: Row = { pos: 0, electronica: 0 };
    for (const r of docs) {
      const det = detDict(r.detalle);
      if (r.tipo === 'POS') {
        totalVentas += r.total;
        const fac = det.factura || 'pos';
        facturas[fac] = (facturas[fac] || 0) + r.total;
        const pg = pagosDoc(r, det);
        for (const [m, v] of pg) medios[m] = (medios[m] || 0) + v;
        const cash = pg.filter(([m]) => m === 'efectivo').reduce((s, [, v]) => s + v, 0);
        if (cash) {
          efectivo += cash;
          if (det.billetes && Object.keys(det.billetes).length) {
            for (const [k, n] of Object.entries(det.billetes)) entra[k] = (entra[k] || 0) + (n as number);
            for (const [k, n] of Object.entries(det.cambio_billetes || {})) sale[k] = (sale[k] || 0) + (n as number);
            redondeo += det.redondeo || 0;
          } else sinDetalle += cash;
        }
        ventas.push({
          id: r.id, numero: r.numero, tercero: r.tercero, total: r.total, creado: r.creado, medio: r.forma === 'credito' ? 'credito' : r.medio || 'efectivo',
          pagos: pg, factura: fac, vendedor: det.vendedor ?? null, recibido: det.recibido ?? null, cambio: det.cambio ?? null,
        });
      } else { // devolución (nota crédito) hecha durante el turno
        if (r.forma === 'credito') continue;
        if ((r.medio || '') === 'efectivo') devEfectivo += r.total;
        else devOtros += r.total;
        devol.push({ id: r.id, numero: r.numero, tercero: r.tercero, total: r.total, medio: r.medio, creado: r.creado });
      }
    }
    const movs = await db.all('SELECT m.*, u.nombre usuario FROM pos_movimientos m LEFT JOIN users u ON u.id=m.usuario_id WHERE m.turno_id=? ORDER BY m.id', t.id);
    const ingresos = movs.filter((m) => m.tipo === 'ingreso').reduce((s, m) => s + m.valor, 0);
    const retiros = movs.filter((m) => m.tipo === 'retiro').reduce((s, m) => s + m.valor, 0);
    const baseBill = jl(t.base_billetes || '{}', {}) || {};
    const esperado = (t.base || 0) + efectivo + redondeo + ingresos - retiros - devEfectivo;
    const contadoMov = (t.base || 0) + Object.entries(medios).filter(([k]) => k !== 'credito').reduce((s, [, v]) => s + v, 0) + ingresos - retiros - devEfectivo - devOtros;
    return {
      medios, total_ventas: totalVentas, efectivo, redondeo, sin_detalle: sinDetalle, devoluciones: devEfectivo + devOtros, dev_efectivo: devEfectivo,
      dev_otros: devOtros, ingresos, retiros, total_movimientos: contadoMov, esperado, entra, sale, base_billetes: baseBill, facturas, ventas, devol,
      movimientos: movs, n_ventas: ventas.length,
    } as Row;
  }

  async function turnoJson(t: Row, conResumen = true) {
    const u = await db.get('SELECT nombre, username FROM users WHERE id=?', t.usuario_id);
    const out: Row = { ...t };
    out.cajero = u ? u.nombre || u.username : '';
    out.base_billetes = jl(t.base_billetes || '{}', {}) || {};
    out.conteo = jl(t.conteo || '{}', {}) || {};
    if (t.estado === 'cerrado' && t.resumen) out.resumen = jl(t.resumen, null);
    else if (conResumen) out.resumen = await resumenTurno(t);
    else delete out.resumen;
    return out;
  }

  async function vendedores(c: Ctx, e: Row) {
    const yo = A.yo(c);
    const us = await db.all("SELECT id, nombre, username FROM users WHERE empresa_id=? AND role<>'instructor' ORDER BY nombre NULLS FIRST", e.grupo_id || e.id);
    if (!us.some((u) => u.id === yo.id)) us.unshift({ id: yo.id, nombre: yo.nombre, username: yo.username });
    return us.map((u) => ({ id: u.id, nombre: u.nombre || u.username }));
  }

  app.get('/api/pos/turno', async (c) => {
    const u = await A.login(c);
    const e = await A.empresaActual(c);
    A.exige(c, 'pos');
    const t = await turnoAbierto(e.id, u.id);
    const ult = await db.get("SELECT * FROM pos_turnos WHERE empresa_id=? AND usuario_id=? AND estado='cerrado' ORDER BY id DESC LIMIT 1", e.id, u.id);
    return json({ turno: t ? await turnoJson(t) : null, vendedores: await vendedores(c, e), ultimo: ult ? await turnoJson({ ...ult }, false) : null, hoy: hoy() });
  }, 'api_pos_turno');

  app.post('/api/pos/turno/abrir', async (c) => {
    const u = await A.login(c);
    const e = await A.empresaActual(c);
    A.exige(c, 'pos');
    if (await turnoAbierto(e.id, u.id)) abort(400, 'Usted ya tiene un turno abierto. Ciérrelo antes de abrir otro.');
    const d = await c.json<Row>();
    const bill = limpiaDen(d.billetes);
    const base = Object.keys(bill).length ? sumaDen(bill) : pesos(d.base);
    if (base < 0) abort(400, 'La base no puede ser negativa');
    const tid = (await db.run('INSERT INTO pos_turnos(empresa_id,usuario_id,fecha,abierto,estado,base,base_billetes,obs_apertura) VALUES(?,?,?,?,?,?,?,?) RETURNING id',
      e.id, u.id, fechaOk(d.fecha || hoy()), ahora(), 'abierto', base, pyDumpsAscii(bill), String(d.observaciones || '').trim().slice(0, 500))).id;
    return { ok: true, id: tid };
  }, 'api_pos_abrir');

  app.post('/api/pos/turno/movimiento', async (c) => {
    const u = await A.login(c);
    const e = await A.empresaActual(c);
    A.exige(c, 'pos');
    const t = await turnoAbierto(e.id, u.id);
    if (!t) abort(400, 'No tiene un turno abierto');
    const d = await c.json<Row>();
    const tipo = d.tipo === 'retiro' ? 'retiro' : 'ingreso';
    const valor = pesos(d.valor);
    const concepto = String(d.concepto || '').trim().slice(0, 200);
    if (valor <= 0) abort(400, 'Escriba el valor');
    if (!concepto) abort(400, 'Escriba el motivo del ' + tipo);
    if (tipo === 'retiro' && valor > (await resumenTurno(t)).esperado + 0.5) abort(400, 'No hay tanto efectivo en la caja');
    await db.run('INSERT INTO pos_movimientos(turno_id,empresa_id,usuario_id,tipo,valor,concepto,creado) VALUES(?,?,?,?,?,?,?)', t.id, e.id, u.id, tipo, valor, concepto, ahora());
    return { ok: true };
  }, 'api_pos_movimiento');

  app.delete('/api/pos/turno/movimiento/<int:mid>', async (c) => {
    const u = await A.login(c);
    const e = await A.empresaActual(c);
    A.exige(c, 'pos');
    const mid = Number(c.params.mid);
    const t = await turnoAbierto(e.id, u.id);
    if (!t || !(await db.get('SELECT 1 FROM pos_movimientos WHERE id=? AND turno_id=?', mid, t.id))) abort(400, 'Solo se borran movimientos del turno abierto');
    await db.run('DELETE FROM pos_movimientos WHERE id=?', mid);
    return { ok: true };
  }, 'api_pos_mov_borrar');

  /** Documento AC con el asiento de la diferencia del arqueo. Faltante: a cargo del cajero (136595) o gasto (519595); sobrante: 429581. */
  async function ajusteArqueo(c: Ctx, eid: number, t: Row, dif: number, responde: unknown = null) {
    const v = pyRound(Math.abs(dif));
    let cta: string, lineas: Row[], obs: string;
    if (dif < 0) {
      cta = responde === 'empresa' ? '519595' : '136595';
      const quien = cta === '519595' ? 'la empresa lo asume como gasto' : 'responde el cajero';
      lineas = [{ cuenta: cta, concepto: `Faltante de caja turno ${t.id} (${quien})`, debito: v }, { cuenta: '110505', concepto: `Faltante de caja turno ${t.id}`, credito: v }];
      obs = `Faltante en el arqueo del turno ${t.id}: ${puntos(v)} (${quien})`;
    } else {
      cta = '429581';
      lineas = [{ cuenta: '110505', concepto: `Sobrante de caja turno ${t.id}`, debito: v }, { cuenta: cta, concepto: `Sobrante de caja turno ${t.id}`, credito: v }];
      obs = `Sobrante en el arqueo del turno ${t.id}: ${puntos(v)}`;
    }
    for (const x of ['110505', cta]) {
      if (!(await db.get('SELECT 1 FROM cuentas WHERE empresa_id=? AND codigo=?', eid, x)) && x in CUENTAS_ARQUEO) {
        await db.run('INSERT INTO cuentas(empresa_id,codigo,nombre,naturaleza) VALUES(?,?,?,?)', eid, x, ...CUENTAS_ARQUEO[x]);
      }
    }
    const [did, numero] = await A.crearDocumento(c, eid, 'AC', t.fecha, lineas, A.yo(c).id, { total: v, medio: 'efectivo' }, obs, `Arqueo turno ${t.id}`);
    await db.run('UPDATE documentos SET turno_id=NULL WHERE id=?', did);
    return { id: did, numero, tipo: dif < 0 ? 'faltante' : 'sobrante', valor: v, cuenta: cta };
  }

  app.post('/api/pos/turno/cerrar', async (c) => {
    const u = await A.login(c);
    const e = await A.empresaActual(c);
    A.exige(c, 'pos');
    const t = await turnoAbierto(e.id, u.id);
    if (!t) abort(400, 'No tiene un turno abierto');
    const d = await c.json<Row>();
    const conteo = limpiaDen(d.conteo);
    let real: number;
    if (Object.keys(conteo).length) real = sumaDen(conteo);
    else if (String(d.real ?? '').trim() !== '') real = pesos(d.real);
    else abort(400, 'Escriba el dinero real que hay en la caja (o cuente los billetes y monedas)');
    const res = await resumenTurno(t);
    const dif = real - res.esperado;
    if (Math.abs(dif) >= 1) res.ajuste = await ajusteArqueo(c, e.id, t, dif, d.responde);
    await db.run('UPDATE pos_turnos SET estado=\'cerrado\', cerrado=?, esperado=?, "real"=?, diferencia=?, conteo=?, obs_cierre=?, resumen=?, cerrado_por=? WHERE id=?',
      ahora(), res.esperado, real, dif, pyDumpsAscii(conteo), String(d.observaciones || '').trim().slice(0, 800), pyDumps(res), c.sesion.corrige_uid || u.id, t.id);
    return { ok: true, id: t.id, esperado: res.esperado, real, diferencia: dif, ajuste: res.ajuste ?? null };
  }, 'api_pos_cerrar');

  Object.assign(A, { posDetalle, turnoAbierto, posLineasPagos, resumenTurno, turnoJson, vendedores, ajusteArqueo });
}

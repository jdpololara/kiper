/** activos_app.py líneas 3631-3803: Inicio (resumen del negocio), resumen, libro diario, balance y auxiliar. */
import { db, type Row } from '@/lib/server/db';
import { pyRound } from '@/lib/server/py';
import { json } from '@/lib/server/taller-app';
import { hoy, json as jl, num, type Activos } from './base';

/** Ítems de un documento (lista o {"items": [...]}). */
export function itemsDe(detalle: string | null): Row[] {
  const det = jl(detalle || '[]', []) as Row;
  const its = det && !Array.isArray(det) && typeof det === 'object' ? det.items || [] : det;
  return (Array.isArray(its) ? its : []).filter((x) => x && typeof x === 'object' && !Array.isArray(x));
}
function plazoDe(detalle: string | null) {
  const det = jl(detalle || '{}', null) as Row | null;
  if (!det || typeof det !== 'object' || Array.isArray(det)) return 30;
  return Math.trunc(Number(det.plazo || 30)) || 30;
}
function sumarDias(f: string, n: number) {
  const d = new Date(f.slice(0, 10) + 'T00:00:00Z');
  if (Number.isNaN(d.getTime())) return f;
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function rutasInformes(A: Activos) {
  const { app } = A;

  /** Facturas a crédito con saldo: vigentes y vencidas (a hoy). */
  async function cartera(eid: number, tipos: string[]) {
    const h = hoy();
    const out: Row = { total: 0, vigentes: 0, vencidas: 0, n_vigentes: 0, n_vencidas: 0 };
    for (const d of await db.all(`SELECT id, fecha, detalle FROM documentos WHERE empresa_id=? AND tipo IN (${tipos.map(() => '?').join(',')}) AND forma='credito' AND estado='activo' ORDER BY id`, eid, ...tipos)) {
      const s = await A.saldoPendiente(d.id);
      if (s <= 0) continue;
      const k = sumarDias(d.fecha, plazoDe(d.detalle)) < h ? 'vencidas' : 'vigentes';
      out[k] += s;
      out['n_' + k] += 1;
      out.total += s;
    }
    return out;
  }

  app.get('/api/resumen_negocio', async (c) => {
    await A.login(c);
    const e = await A.empresaActual(c);
    const eid = e.id;
    const h = hoy();
    let desde = (c.args.get('desde') || h.slice(0, 8) + '01').slice(0, 10);
    let hasta = (c.args.get('hasta') || h).slice(0, 10);
    if (hasta < desde) [desde, hasta] = [hasta, desde];
    let antD = String(parseInt(desde.slice(0, 4), 10) - 1) + desde.slice(4), antH = String(parseInt(hasta.slice(0, 4), 10) - 1) + hasta.slice(4);
    if (antD.endsWith('02-29')) antD = antD.slice(0, -2) + '28';
    if (antH.endsWith('02-29')) antH = antH.slice(0, -2) + '28';
    const ventas = await db.all(`SELECT d.id, d.fecha, d.tercero_id, d.total, d.iva, d.detalle, t.nombre FROM documentos d LEFT JOIN terceros t ON t.id=d.tercero_id
      WHERE d.empresa_id=? AND d.tipo IN ('FV','POS') AND d.estado='activo' AND d.fecha BETWEEN ? AND ? ORDER BY d.id`, eid, desde, hasta);
    const devol = await db.all("SELECT total, iva, detalle FROM documentos WHERE empresa_id=? AND tipo='NCV' AND estado='activo' AND fecha BETWEEN ? AND ? ORDER BY id", eid, desde, hasta);
    const ventasAnt = await db.all("SELECT fecha, total FROM documentos WHERE empresa_id=? AND tipo IN ('FV','POS') AND estado='activo' AND fecha BETWEEN ? AND ? ORDER BY id", eid, antD, antH);
    const dia = (rs: Row[]) => {
      const o: Row = {};
      for (const r of rs) o[r.fecha.slice(0, 10)] = (o[r.fecha.slice(0, 10)] || 0) + r.total;
      return o;
    };
    const prods = new Map<unknown, Row>(), clientes = new Map<unknown, Row>();
    let unidades = 0;
    for (const v of ventas) {
      for (const it of itemsDe(v.detalle)) {
        const k = it.producto_id || it.nombre;
        if (!prods.has(k)) prods.set(k, { nombre: it.nombre || '', codigo: it.codigo || '', cantidad: 0, valor: 0 });
        const p = prods.get(k)!;
        p.cantidad += num(it.cantidad);
        p.valor += num(it.base) + num(it.iva);
        unidades += num(it.cantidad);
      }
      if (!clientes.has(v.tercero_id)) clientes.set(v.tercero_id, { nombre: v.nombre || 'Sin cliente', valor: 0, docs: 0 });
      const cl = clientes.get(v.tercero_id)!;
      cl.valor += v.total;
      cl.docs += 1;
    }
    for (const nd of devol) for (const it of itemsDe(nd.detalle)) unidades -= num(it.cantidad);
    const gastos = await db.all(`SELECT a.cuenta, c.nombre, SUM(a.debito)-SUM(a.credito) valor FROM asientos a JOIN documentos d ON d.id=a.documento_id
      LEFT JOIN cuentas c ON c.empresa_id=a.empresa_id AND c.codigo=a.cuenta
      WHERE a.empresa_id=? AND d.estado='activo' AND a.fecha BETWEEN ? AND ? AND a.cuenta LIKE '5%' GROUP BY a.cuenta, c.nombre
      HAVING SUM(a.debito)-SUM(a.credito)>0 ORDER BY valor DESC, a.cuenta`, eid, desde, hasta);
    const flujo = await db.all(`SELECT a.fecha, SUM(a.debito) entra, SUM(a.credito) sale FROM asientos a JOIN documentos d ON d.id=a.documento_id
      WHERE a.empresa_id=? AND d.estado='activo' AND a.fecha BETWEEN ? AND ? AND (a.cuenta LIKE '1105%' OR a.cuenta LIKE '1110%' OR a.cuenta LIKE '1120%')
      AND COALESCE(d.referencia,'') NOT IN ('SALDO INICIAL') GROUP BY a.fecha ORDER BY a.fecha`, eid, desde, hasta);
    const suma = (rs: Row[], k: string) => rs.reduce((s, r) => s + (r[k] || 0), 0);
    const porValor = (m: Map<unknown, Row>) => [...m.values()].sort((a, b) => b.valor - a.valor).slice(0, 10);
    return json({
      desde, hasta, ant_desde: antD, ant_hasta: antH,
      cxc: await cartera(eid, ['FV', 'POS', 'NDV', 'VA']), cxp: await cartera(eid, ['FC', 'DS', 'NDC', 'AF']),
      impuestos_venta: pyRound(suma(ventas, 'iva') - suma(devol, 'iva')), productos_vendidos: pyRound(unidades, 2),
      devoluciones: pyRound(suma(devol, 'total')), clientes_con_ventas: clientes.size,
      ventas_total: pyRound(suma(ventas, 'total')), ventas_total_ant: pyRound(suma(ventasAnt, 'total')),
      ventas_dia: dia(ventas), ventas_dia_ant: dia(ventasAnt), gastos, flujo,
      top_productos: porValor(prods), top_clientes: porValor(clientes), asientos_pendientes: await A.pendientesDe(eid),
    });
  }, 'api_resumen_negocio');

  app.get('/api/resumen', async (c) => {
    await A.login(c);
    const e = await A.empresaActual(c);
    const s = await A.saldosEmpresa(e.id);
    const mes = hoy().slice(0, 7);
    const sumaDocs = async (tipos: string) => Number((await db.get(`SELECT COALESCE(SUM(subtotal),0) n FROM documentos WHERE empresa_id=? AND tipo IN (${tipos}) AND estado='activo' AND substr(fecha,1,7)=?`, e.id, mes))!.n);
    const bancos = [];
    for (const b of await db.all('SELECT * FROM bancos WHERE empresa_id=? ORDER BY id', e.id)) bancos.push({ ...b, saldo: await A.saldoBanco(b.id) });
    const ult = await db.all(`SELECT d.id,d.tipo,d.numero,d.fecha,d.total,d.estado,d.referencia,d.observaciones,t.nombre tercero FROM documentos d LEFT JOIN terceros t ON t.id=d.tercero_id
      WHERE d.empresa_id=? ORDER BY d.id DESC LIMIT 8`, e.id);
    const ppye = Object.entries(s).filter(([k]) => ['15', '16'].includes(k.slice(0, 2))).reduce((t, [, v]) => t + (v as number), 0);
    const g = (k: string) => (s[k] as number) || 0;
    return json({
      caja: g('110505') + g('110510'), bancos, cxc: g('130505'), cxp: -g('220505'), inventario: g('143505') + g('149905'), ppye,
      ventas_mes: await sumaDocs("'FV','POS'"), compras_mes: await sumaDocs("'FC'"), mes, ultimos: ult,
      activos: Number((await db.get("SELECT COUNT(*) n FROM activos WHERE empresa_id=? AND estado='activo'", e.id))!.n),
    });
  }, 'api_resumen');

  app.get('/api/libro_diario', async (c) => {
    await A.login(c);
    const e = await A.empresaActual(c);
    return json(await db.all(`SELECT a.*, d.numero, d.tipo, c.nombre cuenta_nombre, t.nombre tercero, b.nombre banco FROM asientos a JOIN documentos d ON d.id=a.documento_id
      LEFT JOIN cuentas c ON c.empresa_id=a.empresa_id AND c.codigo=a.cuenta LEFT JOIN terceros t ON t.id=a.tercero_id
      LEFT JOIN bancos b ON b.id=a.banco_id WHERE a.empresa_id=? AND d.estado='activo' AND a.fecha BETWEEN ? AND ? ORDER BY a.fecha, d.id, a.id`,
    e.id, c.args.get('desde') || '0000', c.args.get('hasta') || '9999'));
  }, 'api_libro_diario');

  app.get('/api/balance', async (c) => {
    await A.login(c);
    const e = await A.empresaActual(c);
    return json(await db.all(`SELECT a.cuenta, c.nombre, c.naturaleza, SUM(a.debito) debitos, SUM(a.credito) creditos FROM asientos a JOIN documentos d ON d.id=a.documento_id
      LEFT JOIN cuentas c ON c.empresa_id=a.empresa_id AND c.codigo=a.cuenta WHERE a.empresa_id=? AND d.estado='activo' AND a.fecha<=?
      GROUP BY a.cuenta, c.nombre, c.naturaleza ORDER BY a.cuenta`, e.id, c.args.get('hasta') || '9999'));
  }, 'api_balance');

  app.get('/api/auxiliar', async (c) => {
    await A.login(c);
    const e = await A.empresaActual(c);
    const bid = c.args.get('banco_id');
    let q = `SELECT a.*, d.numero, d.tipo, d.referencia, t.nombre tercero FROM asientos a JOIN documentos d ON d.id=a.documento_id
      LEFT JOIN terceros t ON t.id=a.tercero_id WHERE a.empresa_id=? AND d.estado='activo'`;
    const args: unknown[] = [e.id];
    if (bid) {
      q += ' AND a.banco_id=?';
      args.push(parseInt(bid, 10));
    } else {
      q += ' AND a.cuenta=?';
      args.push(c.args.get('cuenta') || '');
    }
    return json(await db.all(q + ' ORDER BY a.fecha, a.id', ...args));
  }, 'api_auxiliar');

  Object.assign(A, { cartera, itemsDe });
}

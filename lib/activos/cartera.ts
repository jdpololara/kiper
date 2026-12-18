/**
 * cartera.py: cartera de clientes (Activos I y II): deterioro por edades, castigo, anticipos de clientes y descuento
 * por pronto pago. La mora se cuenta desde el vencimiento (fecha + plazo).
 * Deterioro: CC D 519910 / C 139905 por lo que falta (si sobra, se reversa contra 425050).
 * Castigo: CC con aplica_a = factura: D 139905 (lo ya provisionado) + D 519910 (el resto) / C 130505.
 * Anticipo: recibo de caja contra 280505; aplicarlo: CC D 280505 / C 130505. Pronto pago: CC D 530535 / C 130505.
 */
import { db, type Row } from '@/lib/server/db';
import { pyFloat, pyFloatRepr, pyRound } from '@/lib/server/py';
import { abort, json, type Ctx } from '@/lib/server/taller-app';
import { fechaOk, hoy, pesos, type Activos } from './base';

const TRAMOS = ['Sin vencer', '1 a 30 días', '31 a 60 días', '61 a 90 días', 'Más de 90 días'];
const PCT0 = [1, 3, 10, 25, 50];
const TIPOS_CARTERA = ['FV', 'POS', 'NDV', 'VA'];
const DIA = 86400000;

function fecha(s: unknown): number | null {
  const m = /^(\d+)-(\d+)-(\d+)/.exec(String(s ?? '').slice(0, 10));
  if (!m) return null;
  const t = Date.UTC(+m[1], +m[2] - 1, +m[3]);
  return Number.isNaN(t) ? null : t;
}
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
const tramo = (dias: number) => (dias <= 0 ? 0 : dias <= 30 ? 1 : dias <= 60 ? 2 : dias <= 90 ? 3 : 4);
/** float(x) de Python: lo que no es número no pasa. */
function flotante(x: unknown): number | null {
  if (typeof x === 'boolean') return +x;
  if (x === null || x === undefined || typeof x === 'object') return null;
  const v = pyFloat(x);
  return Number.isNaN(v) && !/^\s*[+-]?nan\s*$/i.test(String(x)) ? null : v;
}

export function rutasCartera(A: Activos) {
  const { app } = A;

  async function politica(eid: number): Promise<number[]> {
    const r = await db.get('SELECT pct FROM cartera_politica WHERE empresa_id=?', eid);
    try {
      const p = r ? JSON.parse(r.pct) : null;
      if (p && p.length === 5) {
        const out = (p as unknown[]).map(flotante);
        if (out.every((x) => x !== null)) return out as number[];
      }
    } catch {
      /* política dañada: la de siempre */
    }
    return [...PCT0];
  }

  async function pendientes(eid: number, corte: string) {
    const out: Row[] = [];
    const q = `SELECT d.*, t.nombre tercero, t.doc nit FROM documentos d LEFT JOIN terceros t ON t.id=d.tercero_id
      WHERE d.empresa_id=? AND d.estado='activo' AND d.forma='credito' AND d.tipo IN (${TIPOS_CARTERA.map(() => '?').join(',')}) AND d.fecha<=? ORDER BY d.fecha, d.id`;
    for (const d of await db.all(q, eid, ...TIPOS_CARTERA, corte)) {
      const neto = Number(d.total || 0) - Number(d.retencion || 0);
      const abon = Number((await db.get("SELECT COALESCE(SUM(total),0) n FROM documentos WHERE aplica_a=? AND estado='activo' AND fecha<=?", d.id, corte))!.n);
      const saldo = pyRound(neto - abon);
      if (saldo <= 0) continue;
      let plazo = 30;
      try {
        const det = d.detalle ? JSON.parse(d.detalle) : {};
        if (det && typeof det === 'object' && !Array.isArray(det)) {
          const v = det.plazo || 30;
          const n = typeof v === 'number' ? Math.trunc(v) : /^\s*[+-]?\d+\s*$/.test(String(v)) ? parseInt(String(v), 10) : NaN;
          plazo = Number.isNaN(n) ? 30 : n;
        }
      } catch {
        plazo = 30;
      }
      const vence = fecha(d.fecha)! + plazo * DIA;
      const dias = Math.round((fecha(corte)! - vence) / DIA);
      out.push({ id: d.id, numero: d.numero, tipo: d.tipo, fecha: d.fecha, tercero_id: d.tercero_id, cliente: d.tercero || 'Sin tercero',
        plazo, vence: iso(vence), dias, saldo, tramo: tramo(dias) });
    }
    return out;
  }

  async function saldoCuenta(eid: number, cta: string, corte: string, tercero: unknown = null) {
    let q = `SELECT COALESCE(SUM(a.debito-a.credito),0) n FROM asientos a JOIN documentos d ON d.id=a.documento_id
      WHERE a.empresa_id=? AND a.cuenta=? AND d.estado='activo' AND a.fecha<=?`;
    const args: unknown[] = [eid, cta, corte];
    if (tercero) {
      q += ' AND a.tercero_id=?';
      args.push(tercero);
    }
    return pyRound(Number((await db.get(q, ...args))!.n));
  }

  async function calculo(eid: number, corte: string) {
    const pct = await politica(eid);
    const P = await pendientes(eid, corte);
    const tr = pct.map((p, i) => ({ tramo: TRAMOS[i], pct: p, saldo: 0, deterioro: 0 }));
    for (const p of P) {
      p.pct = pct[p.tramo];
      p.deterioro = pyRound((p.saldo * p.pct) / 100);
      tr[p.tramo].saldo += p.saldo;
    }
    for (const t of tr) {
      t.deterioro = pyRound((t.saldo * t.pct) / 100);
      t.saldo = pyRound(t.saldo);
    }
    const necesario = tr.reduce((s, t) => s + t.deterioro, 0);
    const previo = -(await saldoCuenta(eid, '139905', corte));
    return { corte, politica: pct, tramos: tr, total_cartera: tr.reduce((s, t) => s + t.saldo, 0), necesario, previo, ajuste: necesario - previo, facturas: P };
  }
  const corteDe = (c: Ctx, d: Row = {}) => fechaOk(d.corte || c.args.get('corte') || hoy());

  app.get('/api/cartera/deterioro', async (c) => {
    await A.login(c);
    return json(await calculo((await A.empresaActual(c)).id, corteDe(c)));
  }, 'api_cartera_det');

  app.put('/api/cartera/politica', async (c) => {
    await A.login(c);
    const e = await A.empresaActual(c);
    A.exige(c, 'contab');
    const crudo = ((await c.json<Row>()) || {}).pct || [];
    const pct = (Array.isArray(crudo) ? crudo : typeof crudo === 'string' ? [...crudo] : Object.keys(crudo)).map(flotante);
    if (pct.some((x) => x === null)) abort(400, 'Escriba un porcentaje en cada tramo');
    if (pct.length !== 5 || (pct as number[]).some((x) => x < 0 || x > 100)) abort(400, 'Los porcentajes van de 0 a 100, uno por tramo');
    await db.run('INSERT INTO cartera_politica(empresa_id,pct) VALUES(?,?) ON CONFLICT(empresa_id) DO UPDATE SET pct=excluded.pct', e.id,
      '[' + (pct as number[]).map(pyFloatRepr).join(', ') + ']'); // json.dumps de floats: [1.0, 3.0, …]
    return { ok: true };
  }, 'api_cartera_pol');

  // ---------------------------------------------------------------- operaciones (las usan las pantallas y las prácticas con clave)
  async function opDeterioro(c: Ctx, eid: number, uid: number, d: Row) {
    const corte = fechaOk((d || {}).corte || hoy());
    const f = fechaOk((d || {}).fecha || corte);
    const k = await calculo(eid, corte);
    const aj = k.ajuste;
    if (aj === 0) abort(400, `No hay ajuste: el deterioro necesario (${A.cop(k.necesario)}) ya está registrado`);
    for (const cta of ['519910', '139905', '425050']) await A.asegurarCuenta(eid, cta);
    const lin = aj > 0
      ? [{ cuenta: '519910', concepto: 'Gasto por deterioro de cartera al ' + corte, debito: aj }, { cuenta: '139905', concepto: 'Deterioro acumulado de clientes', credito: aj }]
      : [{ cuenta: '139905', concepto: 'Reversión del deterioro de cartera', debito: -aj }, { cuenta: '425050', concepto: 'Recuperación del deterioro de cartera', credito: -aj }];
    const [did, numero] = await A.crearDocumento(c, eid, 'CC', f, lin, uid, { total: Math.abs(aj) },
      `Deterioro de cartera al ${corte}: necesario ${A.cop(k.necesario)}, ya registrado ${A.cop(k.previo)}`, 'DETERIORO');
    return { ok: true, id: did, numero, ajuste: aj };
  }

  async function facturaDe(eid: number, id: unknown) {
    const f = await db.get('SELECT * FROM documentos WHERE id=? AND empresa_id=?', id ?? null, eid);
    if (!f || !TIPOS_CARTERA.includes(f.tipo)) abort(400, 'Escoja una factura de venta a crédito');
    return f;
  }

  async function opCastigo(c: Ctx, eid: number, uid: number, d: Row) {
    const fe = fechaOk(d.fecha || hoy());
    const f = await facturaDe(eid, d.factura_id);
    const P = (await pendientes(eid, fe)).filter((p) => p.id === f.id);
    if (!P.length) abort(400, 'Esa factura no tiene saldo pendiente');
    const p = P[0];
    const pct = (await politica(eid))[p.tramo];
    const prov = pyRound((p.saldo * pct) / 100);
    const disponible = Math.max(0, -(await saldoCuenta(eid, '139905', fe)));
    const usa = Math.min(prov, disponible, p.saldo);
    for (const cta of ['519910', '139905']) await A.asegurarCuenta(eid, cta);
    const tid = f.tercero_id;
    const lin: Row[] = [];
    if (usa) lin.push({ cuenta: '139905', concepto: `Se usa el deterioro de ${f.numero}`, debito: usa, tercero_id: tid });
    if (p.saldo - usa) lin.push({ cuenta: '519910', concepto: `Castigo de ${f.numero}: lo no provisionado`, debito: p.saldo - usa, tercero_id: tid });
    lin.push({ cuenta: '130505', concepto: `Castigo de cartera ${f.numero}`, credito: p.saldo, tercero_id: tid });
    const [did, numero] = await A.crearDocumento(c, eid, 'CC', fe, lin, uid, { total: p.saldo, aplica_a: f.id, tercero_id: tid },
      (d.observaciones || 'Cartera incobrable') + ` · mora ${p.dias} días`, 'CASTIGO');
    return { ok: true, id: did, numero, saldo: p.saldo, usa_deterioro: usa };
  }

  async function opAnticipo(c: Ctx, eid: number, uid: number, d0: Row) {
    const d: Row = { ...d0, cuenta: '280505', concepto: 'Anticipo de cliente' };
    delete d.aplica_a;
    const [did, numero] = await A.registrarCobroPago(c, eid, 'RC', d, uid);
    return { ok: true, id: did, numero };
  }

  async function opAplicar(c: Ctx, eid: number, uid: number, d: Row) {
    const tipo = d.tipo;
    if (tipo !== 'anticipo' && tipo !== 'descuento') abort(400, 'Escoja si aplica un anticipo o un descuento');
    const fe = fechaOk(d.fecha || hoy());
    const valor = pesos(d.valor);
    if (valor <= 0) abort(400, 'Escriba el valor');
    const f = await facturaDe(eid, d.factura_id);
    const pend = await A.saldoPendiente(f.id);
    if (valor > pend + 0.5) abort(400, `El valor supera el saldo pendiente de ${f.numero} (${A.cop(pend)})`);
    const tid = f.tercero_id;
    let lin: Row[], ref: string, obs: string;
    if (tipo === 'anticipo') {
      const disp = -(await saldoCuenta(eid, '280505', fe, tid));
      if (valor > disp + 0.5) abort(400, `Ese cliente solo tiene ${A.cop(Math.max(disp, 0))} de anticipo disponible`);
      lin = [{ cuenta: '280505', concepto: `Se aplica el anticipo a ${f.numero}`, debito: valor, tercero_id: tid },
        { cuenta: '130505', concepto: `Anticipo aplicado a ${f.numero}`, credito: valor, tercero_id: tid }];
      [ref, obs] = ['ANTICIPO', 'Aplicación de anticipo de cliente'];
    } else {
      await A.asegurarCuenta(eid, '530535');
      lin = [{ cuenta: '530535', concepto: `Descuento por pronto pago ${f.numero}`, debito: valor, tercero_id: tid },
        { cuenta: '130505', concepto: `Descuento por pronto pago ${f.numero}`, credito: valor, tercero_id: tid }];
      [ref, obs] = ['DESCUENTO', 'Descuento por pronto pago'];
    }
    const [did, numero] = await A.crearDocumento(c, eid, 'CC', fe, lin, uid, { total: valor, aplica_a: f.id, tercero_id: tid }, d.observaciones || obs, ref);
    return { ok: true, id: did, numero };
  }

  A.carteraCore = { deterioro: opDeterioro, castigo: opCastigo, anticipo: opAnticipo, aplicar: opAplicar, calculo };

  const op = (nombre: string, permiso: string, fn: (c: Ctx, eid: number, uid: number, d: Row) => Promise<Row>, ruta: string) =>
    app.post(ruta, async (c) => {
      const u = await A.login(c);
      const e = await A.empresaActual(c);
      A.exige(c, permiso);
      return json(await fn(c, e.id, u.id, (await c.json<Row>()) || {}));
    }, nombre);
  op('api_cartera_reg_det', 'contab', opDeterioro, '/api/cartera/deterioro');
  op('api_cartera_castigo', 'contab', opCastigo, '/api/cartera/castigo');

  app.get('/api/cartera/anticipos', async (c) => {
    await A.login(c);
    const e = await A.empresaActual(c);
    const corte = corteDe(c);
    const ant: Row[] = [];
    for (const r of await db.all(`SELECT a.tercero_id, t.nombre, COALESCE(SUM(a.credito-a.debito),0) saldo FROM asientos a JOIN documentos d ON d.id=a.documento_id
      LEFT JOIN terceros t ON t.id=a.tercero_id WHERE a.empresa_id=? AND a.cuenta='280505' AND d.estado='activo' AND a.fecha<=? GROUP BY a.tercero_id, t.nombre
      ORDER BY a.tercero_id NULLS FIRST`, e.id, corte)) {
      if (pyRound(Number(r.saldo)) > 0) ant.push({ tercero_id: r.tercero_id, cliente: r.nombre || 'Sin tercero', disponible: pyRound(Number(r.saldo)) });
    }
    return json({ anticipos: ant, facturas: await pendientes(e.id, corte) });
  }, 'api_cartera_anticipos');

  op('api_cartera_anticipo', 'cobros', opAnticipo, '/api/cartera/anticipo');
  op('api_cartera_aplicar', 'contab', opAplicar, '/api/cartera/aplicar');
}

/**
 * medio_pago_doc.py (2026-12-04): el medio de pago se puede cambiar al corregir un documento. Envuelve
 * PUT /api/documentos/<id> (api_editar_doc, ya envuelta por corrección y ediciones del aprendiz):
 *  1) antes: si el cuerpo trae «pago» = [{lado, medio, banco_id}], las líneas de caja/bancos de ese lado pasan a la
 *     cuenta del medio escogido; en todas las líneas el banco queda solo si la cuenta es la de ese banco.
 *  2) después (si se guardó): el documento toma el medio, la cuenta bancaria y la forma que dice su asiento; en el POS
 *     también el detalle de pagos y efectivo, y si el turno ya estaba cerrado se recalcula.
 * (El arreglo de una sola vez con arreglar_medios.json ya se aplicó en producción: no se porta.)
 */
import { db, intentar, type Row } from '@/lib/server/db';
import { pyDumps } from '@/lib/server/py';
import { error, type Ctx } from '@/lib/server/taller-app';
import type { Activos } from './base';
import { intONull, llamar } from './util';

const PAGO = ['1105', '1110', '1120']; // caja, bancos, cuentas de ahorro
const BANCARIOS = ['banco', 'transferencia', 'tarjeta', 'tarjeta_debito', 'tarjeta_credito', 'cheque'];
const LADO: Record<string, string> = { RC: 'debito', FV: 'debito', POS: 'debito', CE: 'credito', FC: 'credito' };
const POR_COBRAR: Record<string, string> = { FV: '1305', POS: '1305', FC: '2205' };

const pstr = (x: unknown) => (x === true ? 'True' : x === false ? 'False' : String(x));
const dig = (x: unknown) => (x || x === 0 ? pstr(x) : '').replace(/\D/g, '');
/** float(str(x).replace(",", ".")) o 0.0 */
function num(x: unknown): number {
  if (x === null || x === undefined || x === '') return 0;
  if (typeof x === 'number') return x;
  const s = pstr(x).replace(/,/g, '.').trim();
  return /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(s) ? Number(s) : 0;
}
const esPago = (cta: unknown) => PAGO.some((p) => dig(cta).startsWith(p));
const ladoDe = (l: Row) => (num(l.debito) ? 'debito' : num(l.credito) ? 'credito' : null);
const esDict = (v: unknown): v is Row => !!v && typeof v === 'object' && !Array.isArray(v);
const oNull = (v: unknown) => v || null;

function medioDeCuenta(cta0: unknown, previo: unknown, tipo: string, pedido: unknown = null) {
  const cta = dig(cta0);
  if (cta.startsWith('110510')) return 'caja_menor';
  if (cta.startsWith('1105')) return 'efectivo';
  if (BANCARIOS.includes(pedido as string)) return pedido as string;
  if (BANCARIOS.includes(previo as string)) return previo as string;
  return tipo === 'FV' || tipo === 'POS' ? 'transferencia' : 'banco';
}

/** Detalle de una venta POS (pagos, efectivo, billetes) de acuerdo con el medio nuevo. */
async function detallePos(doc: Row, nuevo: Row): Promise<Row | null> {
  let det: unknown;
  try {
    det = JSON.parse(doc.detalle || '{}');
  } catch {
    det = {};
  }
  if (!esDict(det)) return null;
  let total = Number(doc.total || 0);
  const totN = await db.get('SELECT total FROM documentos WHERE id=?', doc.id);
  total = totN ? Number(totN.total || 0) : total;
  const quitar = (...ks: string[]) => ks.forEach((k) => delete det[k]);
  if (nuevo.forma === 'credito') {
    quitar('pagos', 'efectivo', 'billetes', 'cambio_billetes', 'redondeo');
    Object.assign(det, { recibido: 0, cambio: 0 });
    if (!('plazo' in det)) det.plazo = 30;
  } else {
    let cash: number;
    if (nuevo.pagos && nuevo.pagos.length) {
      det.pagos = nuevo.pagos;
      cash = (nuevo.pagos as Row[]).filter((p) => p.medio === 'efectivo').reduce((s, p) => s + p.valor, 0);
    } else {
      delete det.pagos;
      cash = nuevo.medio === 'efectivo' ? total : 0;
    }
    const CASH = ['efectivo', 'recibido', 'cambio', 'billetes', 'cambio_billetes', 'redondeo'];
    if (det.efectivo && !det.efectivo_antes) det.efectivo_antes = Object.fromEntries(CASH.filter((x) => x in det).map((x) => [x, det[x]])); // para devolverlo
    const antes: Row = det.efectivo_antes || {};
    if (cash) {
      if (Math.abs(Number(det.efectivo || 0) - cash) <= 0.5 && (det.recibido || 0) + 0.5 >= cash) {
        /* el efectivo no cambió: quedan los billetes con que pagó */
      } else if (Math.abs(Number(antes.efectivo || 0) - cash) <= 0.5) {
        Object.assign(det, antes); // vuelve al efectivo que tenía: se recuperan sus billetes
      } else {
        quitar('billetes', 'cambio_billetes', 'redondeo'); // el efectivo cambió: ya no se sabe con qué billetes pagó
        Object.assign(det, { efectivo: cash, recibido: cash, cambio: 0 });
      }
    } else {
      quitar('efectivo', 'billetes', 'cambio_billetes', 'redondeo');
      Object.assign(det, { recibido: total, cambio: 0 });
    }
  }
  return det;
}

type Slot = [string, string, number | null];

/** Qué dicen las líneas del asiento sobre el pago: [nuevo, null] o [null, mensaje de error]. */
async function derivar(doc: Row, L: unknown[], slots: Record<string, Slot>): Promise<[Row | null, string | null]> {
  const tipo = doc.tipo, did = doc.id;
  let nuevo: Row | null = null;
  const Ld = L.filter(esDict);
  if (tipo === 'CONS') {
    const par = (l: Row): [string, unknown] => [dig(l.cuenta), oNull(l.banco_id)];
    const ent = Ld.filter((l) => ladoDe(l) === 'debito' && esPago(l.cuenta)).map(par);
    const sal = Ld.filter((l) => ladoDe(l) === 'credito' && esPago(l.cuenta)).map(par);
    const k = (p: [string, unknown]) => `${p[0]}|${pstr(p[1])}`;
    if (new Set(ent.map(k)).size === 1 && new Set(sal.map(k)).size === 1) {
      const [[dc, db_], [oc, ob]] = [ent[0], sal[0]];
      if (dc === oc && db_ === ob) return [null, 'En la consignación el dinero sale y entra a la misma cuenta. Cambie el origen o el destino.'];
      const om = oc.startsWith('110510') ? 'caja_menor' : oc.startsWith('1105') ? 'efectivo' : 'banco';
      nuevo = { medio: om, banco_id: db_ || ob };
    }
  } else if (tipo in LADO) {
    const lado = LADO[tipo];
    const pl = Ld.filter((l) => ladoDe(l) === lado && esPago(l.cuenta));
    const cuentas = new Map<string, [string, unknown]>();
    for (const l of pl) {
      const p: [string, unknown] = [dig(l.cuenta), oNull(l.banco_id)];
      cuentas.set(`${p[0]}|${pstr(p[1])}`, p);
    }
    const pedido = (slots[lado] ?? [null])[0];
    if (cuentas.size === 1) {
      const [c, b] = [...cuentas.values()][0];
      nuevo = { medio: medioDeCuenta(c, doc.medio, tipo, pedido), banco_id: !c.startsWith('1105') ? b : null, forma: 'contado' };
    } else if (cuentas.size > 1 && tipo === 'POS') {
      const pagos: Row[] = [];
      let viejos: Row[] = [];
      try {
        viejos = (JSON.parse(doc.detalle || '{}') || {}).pagos || [];
      } catch {
        viejos = [];
      }
      for (const l of pl) {
        const c = dig(l.cuenta), b = oNull(l.banco_id);
        const m = c.startsWith('1105') ? 'efectivo' : (viejos.find((p) => p.banco_id === b && p.medio !== 'efectivo')?.medio ?? 'transferencia');
        pagos.push({ medio: m, valor: num(l.debito), banco_id: m === 'efectivo' ? null : b });
      }
      nuevo = { medio: 'combinado', banco_id: null, forma: 'contado', pagos };
    } else if (!cuentas.size && tipo in POR_COBRAR && Ld.some((l) => dig(l.cuenta).startsWith(POR_COBRAR[tipo]) && ladoDe(l) === lado)) {
      nuevo = { medio: null, banco_id: null, forma: 'credito' };
    }
    if (nuevo && tipo in POR_COBRAR && doc.forma === 'credito' && nuevo.forma === 'contado') {
      const hijos = (await db.all("SELECT numero FROM documentos WHERE aplica_a=? AND estado='activo' ORDER BY id", did)).map((r) => r.numero);
      if (hijos.length) return [null, `${doc.numero} es a crédito y ya tiene abonos (${hijos.join(', ')}). Para pasarla a contado, primero anule o elimine esos abonos.`];
    }
  }
  return [nuevo, null];
}

/** El documento toma el medio, el banco y la forma que dice su asiento. */
async function actualizarDoc(doc: Row, nuevo: Row) {
  const sets = ['medio=?', 'banco_id=?'];
  const vals: unknown[] = [nuevo.medio, nuevo.banco_id];
  if ('forma' in nuevo && doc.tipo in POR_COBRAR) {
    sets.push('forma=?');
    vals.push(nuevo.forma);
  }
  if (doc.tipo === 'POS') {
    const det = await detallePos(doc, nuevo);
    if (det !== null) {
      sets.push('detalle=?');
      vals.push(pyDumps(det));
    }
  }
  await db.run(`UPDATE documentos SET ${sets.join(', ')} WHERE id=?`, ...vals, doc.id);
}

export function rutasMedioPagoDoc(A: Activos) {
  A.app.reemplazar('api_editar_doc', (orig) => async (c: Ctx) => {
    const did = Number(c.params.did);
    const body = await c.json<Row>();
    if (!esDict(body) || !Array.isArray(body.lineas)) return orig(c);
    const doc0 = await db.get('SELECT * FROM documentos WHERE id=?', did);
    if (!doc0) return orig(c);
    const doc: Row = { ...doc0 };
    const tipo = doc.tipo, eid = doc.empresa_id;
    const bancos = new Map<number, string>((await db.all('SELECT id, cuenta FROM bancos WHERE empresa_id=? ORDER BY id', eid)).map((r) => [r.id, r.cuenta]));

    // ---- 1) medio escogido por lado
    const slots: Record<string, Slot> = {};
    for (const p of (body.pago || []) as unknown[]) {
      if (!esDict(p) || !['debito', 'credito'].includes(p.lado)) continue;
      const m = p.medio || 'efectivo';
      if (m === 'efectivo') slots[p.lado] = [m, '110505', null];
      else if (m === 'caja_menor') slots[p.lado] = [m, '110510', null];
      else {
        const bid = intONull(p.banco_id || 0) ?? 0;
        if (!bancos.has(bid)) return error('Escoja la cuenta bancaria del medio de pago', 400);
        slots[p.lado] = [m, bancos.get(bid)!, bid];
      }
    }
    const L = body.lineas as unknown[];
    for (const l of L) {
      if (!esDict(l)) continue;
      const lado = ladoDe(l);
      if (lado && lado in slots && esPago(l.cuenta)) {
        const [, cta, b] = slots[lado];
        [l.cuenta, l.banco_id] = [cta, b || ''];
      }
      const cta = dig(l.cuenta);
      const bid = intONull(l.banco_id || 0) ?? 0;
      if (bid && bancos.get(bid) === cta) continue;
      // el banco de la línea no corresponde a su cuenta: el del medio escogido o el primero con esa cuenta
      const cand = [...Object.values(slots).filter((s) => s[2] && bancos.get(s[2]) === cta).map((s) => s[2]), ...[...bancos].filter(([, k]) => k === cta).map(([i]) => i)];
      l.banco_id = cand.length ? cand[0] : '';
    }

    // ---- 2) qué dice el asiento nuevo sobre el pago
    const [nuevo, msg] = await derivar(doc, L, slots);
    if (msg) return error(msg, 400);
    const resp = await llamar(orig, c);
    if (resp.status >= 400 || !nuevo) return resp;

    // ---- 3) el documento queda diciendo lo mismo que su asiento
    await intentar(async () => {
      await actualizarDoc(doc, nuevo);
    }, undefined);
    await intentar(async () => {
      const tid = doc.turno_id; // venta de un turno ya cerrado: el cierre se recalcula con el medio nuevo
      if (tipo === 'POS' && tid) {
        const t = await db.get('SELECT estado FROM pos_turnos WHERE id=?', tid);
        if (t && t.estado === 'cerrado') await A.corrRecalcularCierre(c, eid, tid);
      }
    }, undefined);
    return resp;
  });
}

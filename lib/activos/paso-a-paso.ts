/**
 * paso_a_paso.py: compara cada DOCUMENTO de la clave con el que el aprendiz registró para ese paso (tercero, forma y
 * medio de pago, productos, totales, asiento, fecha), con el saldo corrido de caja y bancos. También la clave
 * «paso a paso» en Excel (settings: claves_paso, paso_ref). Solo lectura del libro.
 */
import { ratio } from '@/lib/server/difflib';
import { db, intentar, type Row } from '@/lib/server/db';
import { escribirExcel, Flotante, type Celda } from '@/lib/server/excel';
import { pyDumps, pyG, pyRound, pyStr } from '@/lib/server/py';
import { leerExcelSimple } from '@/lib/server/xlsx';
import { abort, error, json, type Ctx } from '@/lib/server/taller-app';
import { ahora, json as jl, miles, type Activos } from './base';
import { NOMBRE_DOC } from './constantes';
import { intONull } from './util';

const CAJA = '1105', BANCO = ['1110', '1120'];
const empieza = (s: unknown, ps: string[]) => ps.some((p) => String(s).startsWith(p));

export function normPaso(s0: unknown) {
  let s = String(s0 ?? '').normalize('NFKD').replace(/[^\x00-\x7f]/g, '').toLowerCase();
  s = s.replace(/[^a-z0-9 ]+/g, ' ');
  s = s.replace(/\b(s ?a ?s|sas|s ?a|ltda|e ?u|y cia)\b/g, ' ');
  return s.replace(/\s+/g, ' ').trim();
}
export function parecido(a0: unknown, b0: unknown) {
  const a = normPaso(a0), b = normPaso(b0);
  if (!a && !b) return 1;
  if (!a || !b) return 0;
  if (a === b || (a.length > 3 && b.includes(a)) || (b.length > 3 && a.includes(b))) return 1;
  return ratio(a, b);
}
const pts = (v: number) => miles(Math.abs(v)).replace(/,/g, '.');
const P = (v: unknown) => (v !== null && v !== undefined ? '$ ' + pts(Number(v || 0)) : '—');
const SP = (v0: unknown) => {
  const v = Number(v0 || 0);
  return (v > 0 ? '+' : v < 0 ? '−' : '') + pts(v);
};
const C = (v: unknown) => pyG(Number(v || 0)).replace('.', ',');
const MEDIOS: Record<string, string> = {
  efectivo: 'efectivo', banco: 'banco', transferencia: 'transferencia', tarjeta: 'tarjeta', tarjeta_debito: 'tarjeta débito',
  tarjeta_credito: 'tarjeta crédito', credito: 'a crédito', cheque: 'cheque', nequi: 'Nequi', daviplata: 'Daviplata',
};
const M_ = (x: string) => MEDIOS[x] ?? x;
const NOM_FAM: Record<string, string> = { venta: 'Venta', compra: 'Compra', saldo_inicial: 'Saldos iniciales', inv_inicial: 'Inventario inicial' };
const cmpTxt = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const sinRepetir = (xs: string[]) => [...new Set(xs)].sort(cmpTxt);
/** "abc".strip(" ·") de Python */
const stripCh = (s: string, ch: string) => {
  let i = 0, j = s.length;
  while (i < j && ch.includes(s[i])) i++;
  while (j > i && ch.includes(s[j - 1])) j--;
  return s.slice(i, j);
};
class ErrorExcel extends Error {}

const COLS = ['Paso', 'Documento', 'Fecha', 'Tercero', 'Forma de pago', 'Medio de pago', 'Producto o concepto', 'Cantidad', 'Precio unitario',
  'IVA %', 'Total del documento', 'Caja (+ entra / - sale)', 'Bancos (+ entra / - sale)'];
const DOCS_XL: Record<string, [string, string]> = {
  'saldo inicial': ['CC', 'SALDO INICIAL'], 'saldos iniciales': ['CC', 'SALDO INICIAL'], 'inventario inicial': ['CC', 'INV. INICIAL'],
  compra: ['FC', ''], 'factura de compra': ['FC', ''], 'venta pos': ['POS', ''], pos: ['POS', ''], venta: ['POS', ''],
  'factura de venta': ['FV', ''], 'recibo de caja': ['RC', ''], recibo: ['RC', ''], egreso: ['CE', ''], 'comprobante de egreso': ['CE', ''],
  consignacion: ['CONS', ''], 'consignacion / traslado': ['CONS', ''], traslado: ['CONS', ''], 'ajuste de arqueo': ['AC', ''],
  'nota bancaria': ['NB', ''], 'comprobante contable': ['CC', ''], comprobante: ['CC', ''],
};
const NOM_XL: Record<string, string> = { FC: 'Compra', POS: 'Venta POS', FV: 'Factura de venta', RC: 'Recibo de caja', CE: 'Egreso', CONS: 'Consignación',
  AC: 'Ajuste de arqueo', NB: 'Nota bancaria', CC: 'Comprobante contable' };
const MEDIO_XL: Record<string, string> = { efectivo: 'efectivo', banco: 'banco', transferencia: 'transferencia', tarjeta: 'tarjeta', 'tarjeta debito': 'tarjeta_debito',
  debito: 'tarjeta_debito', 'tarjeta credito': 'tarjeta_credito', cheque: 'cheque', credito: 'credito', 'a credito': 'credito' };
const AYUDA_XL = [
  'Cada fila es un producto de un documento. Si un documento tiene varios productos, repita el mismo número de Paso en varias filas.',
  'Documento: Saldo inicial, Compra, Venta POS, Factura de venta, Recibo de caja, Egreso, Consignación, Ajuste de arqueo, Nota bancaria o Comprobante contable.',
  'Fecha: 2026-11-25 o 25/11/2026. Forma de pago: contado o crédito. Medio de pago: efectivo, banco, transferencia, tarjeta débito, tarjeta crédito o cheque.',
  'IVA %: 19, 5 o 0. Total del documento: si lo deja vacío se calcula con cantidad x precio + IVA.',
  'Caja y Bancos: cuánto entra (+) o sale (-) de la caja y de los bancos con ese documento. Si los deja vacíos se calculan solos con la forma y el medio de pago.',
  'En el Saldo inicial escriba en Caja y en Bancos el saldo con que arranca la empresa.',
  'El asiento contable no se compara con esta clave (solo documentos, productos, valores, medios de pago y el movimiento de caja y bancos).',
];

function familia(d: Row) {
  const t = d.tipo, ref = String(d.referencia || '').toUpperCase();
  if (t === 'FV' || t === 'POS') return 'venta';
  if (t === 'FC' || t === 'DS') return 'compra';
  if (t === 'CC' && ref === 'SALDO INICIAL') return 'saldo_inicial';
  if (t === 'CC' && ref === 'INV. INICIAL') return 'inv_inicial';
  return t;
}
function numXl(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return v;
  let t = String(v).replace(/\$/g, '').replace(/ /g, '').trim();
  const neg = t.startsWith('-') || t.startsWith('−');
  t = t.replace(/^[-−+]+/, '');
  if (t.includes(',') && t.includes('.')) t = t.replace(/\./g, '').replace(/,/g, '.');
  else if (/,\d{1,2}$/.test(t)) t = t.replace(/,/g, '.');
  else t = t.replace(/[.,](?=\d{3}(\D|$))/g, '');
  if (!/^\s*(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?\s*$/.test(t)) return null;
  const n = parseFloat(t);
  return neg ? -n : n;
}
function fechaXl(v: unknown) {
  if (typeof v === 'number' && v > 20000) return new Date(Date.UTC(1899, 11, 30) + Math.trunc(v) * 86400000).toISOString().slice(0, 10);
  const t = pyStr(v ?? '').trim().slice(0, 10);
  const m = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(t);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return t;
}

export function rutasPasoAPaso(A: Activos) {
  const { app } = A;
  const NOM = NOMBRE_DOC as Record<string, string>;

  // ------------------------------------------------------------ leer un libro
  async function leer(lid: number, hasta: string) {
    const cuentas: Record<string, string> = Object.fromEntries((await db.all('SELECT codigo, nombre FROM cuentas WHERE empresa_id=?', lid)).map((r) => [r.codigo, r.nombre]));
    const tnom = new Map((await db.all('SELECT id, nombre FROM terceros WHERE empresa_id=?', lid)).map((r) => [r.id, r.nombre]));
    const bnom = new Map((await db.all('SELECT id, nombre FROM bancos WHERE empresa_id=?', lid)).map((r) => [r.id, r.nombre]));
    const prods = new Map((await db.all('SELECT * FROM productos WHERE empresa_id=?', lid)).map((r) => [r.id, r]));
    const asis = new Map<number, Row[]>();
    for (const a of await db.all('SELECT * FROM asientos WHERE empresa_id=? ORDER BY id', lid)) {
      if (!asis.has(a.documento_id)) asis.set(a.documento_id, []);
      asis.get(a.documento_id)!.push(a);
    }
    const docs: Row[] = [], anulados: Row[] = [];
    for (const d of await db.all('SELECT * FROM documentos WHERE empresa_id=? AND fecha<=? ORDER BY fecha, id', lid, hasta)) {
      let det: unknown = jl(d.detalle || '[]', undefined);
      if (det === undefined) det = [];
      const esD = !!det && typeof det === 'object' && !Array.isArray(det);
      const crudos = (esD ? (det as Row).items ?? [] : Array.isArray(det) ? det : []) as Row[];
      const items: Row[] = [];
      for (const it of crudos) {
        if (!it || typeof it !== 'object' || Array.isArray(it)) continue;
        const p = it.producto_id ? prods.get(it.producto_id) : undefined;
        items.push({ nombre: (p || {}).nombre || it.nombre || it.descripcion || it.concepto || '', codigo: (p || {}).codigo || it.codigo || '',
          cantidad: Number(it.cantidad || 0), precio: Number(('precio' in it ? it.precio : 'costo' in it ? it.costo : 'valor' in it ? it.valor : 0) || 0),
          iva_pct: it.iva_pct !== null && it.iva_pct !== undefined ? it.iva_pct : null, cuenta: it.cuenta || '' });
      }
      const pagos = esD ? (det as Row).pagos : null;
      const lin = asis.get(d.id) ?? [];
      const neto: Record<string, number> = {};
      for (const l of lin) neto[l.cuenta] = (neto[l.cuenta] ?? 0) + (l.debito || 0) - (l.credito || 0);
      const caja = Object.entries(neto).filter(([k]) => k.startsWith(CAJA)).reduce((s, [, v]) => s + v, 0);
      const banco = Object.entries(neto).filter(([k]) => empieza(k, BANCO)).reduce((s, [, v]) => s + v, 0);
      const x: Row = {
        id: d.id, tipo: d.tipo, fam: familia(d), nombre_tipo: NOM[d.tipo] ?? d.tipo, numero: d.numero, fecha: d.fecha, tercero: tnom.get(d.tercero_id) || '',
        forma: d.forma || '', medio: d.medio || '', banco: bnom.get(d.banco_id) || '', referencia: d.referencia || '', observaciones: d.observaciones || '',
        subtotal: d.subtotal || 0, iva: d.iva || 0, total: d.total || 0, items,
        pagos: ((Array.isArray(pagos) ? pagos : []) as Row[]).filter((p) => p && typeof p === 'object' && !Array.isArray(p)).map((p) => ({ medio: p.medio ?? null, valor: p.valor || 0 })),
        asiento: lin.map((l) => ({ cuenta: l.cuenta, nombre: cuentas[l.cuenta] ?? '', debito: l.debito || 0, credito: l.credito || 0 })),
        neto, caja, banco_ef: banco, pendiente: d.asiento_estado === 'pendiente', estado: d.estado, turno_id: d.turno_id ?? null, creado: d.creado || '',
      };
      (d.estado === 'activo' ? docs : anulados).push(x);
    }
    return { docs, anulados, cuentas };
  }

  // ------------------------------------------------------------ emparejar documentos de la clave con los del aprendiz
  function mediosDe(d: Row): string[] {
    if (d.pagos && d.pagos.length) return sinRepetir((d.pagos as Row[]).filter((p) => p.medio).map((p) => p.medio));
    if (d.forma === 'credito') return ['credito'];
    return d.medio ? [d.medio] : [];
  }
  const igualLista = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);
  function generico(t: unknown) {
    const n = normPaso(t);
    return ['', 'consumidor final', 'cliente general', 'cliente mostrador'].includes(n) || n.startsWith('clientes varios') || n.startsWith('cliente varios');
  }
  function esProducto(i: Row, d: Row) {
    const cta = String(i.cuenta || '');
    if (i.codigo || cta.startsWith('14')) return true;
    if (cta) return false;
    const neto = d.neto || {};
    return !Object.keys(neto).length || Object.keys(neto).some((c) => c.startsWith('14'));
  }
  const conProductos = (k: Row, m: Row) => (['venta', 'compra'].includes(k.fam) && (k.items as Row[]).some((i) => esProducto(i, k))) ||
    (['venta', 'compra'].includes(m.fam) && (m.items as Row[]).some((i) => esProducto(i, m)));

  function puntaje(k: Row, m: Row, rk: number, rm: number, n: number) {
    if (k.fam !== m.fam) return -1;
    let s = 1.0;
    if (Math.abs((k.total || 0) - (m.total || 0)) <= 1) s += 4;
    else if (k.total && Math.abs((k.total || 0) - (m.total || 0)) / k.total < 0.2) s += 1;
    let pt = k.tercero || m.tercero ? parecido(k.tercero, m.tercero) : 0.6;
    if (generico(k.tercero) && generico(m.tercero)) pt = 1;
    s += pt >= 0.6 ? (generico(k.tercero) ? 1 : 3) * pt : 0;
    let hitR: number | null = null;
    if (conProductos(k, m)) {
      const nk = new Set((k.items as Row[]).filter((i) => esProducto(i, k)).map((i) => normPaso(i.nombre)));
      const nm = new Set((m.items as Row[]).filter((i) => esProducto(i, m)).map((i) => normPaso(i.nombre)));
      const hit = [...nk].filter((a) => [...nm].some((b) => parecido(a, b) >= 0.7)).length;
      hitR = hit / Math.max(nk.size, nm.size, 1);
      s += 2.5 * hitR;
    }
    const tk = Math.abs(k.total || 0), tm = Math.abs(m.total || 0);
    if (tk > 1 && tm > 1 && Math.abs(tk - tm) / Math.max(tk, tm) > 0.25 && (hitR === null || hitR < 0.5)) return -1;
    if (igualLista(mediosDe(k), mediosDe(m))) s += 1;
    if (k.forma === m.forma) s += 0.5;
    if (k.referencia && normPaso(k.referencia) === normPaso(m.referencia)) s += 1;
    if (Math.abs((k.caja || 0) - (m.caja || 0)) <= 1 && Math.abs((k.banco_ef || 0) - (m.banco_ef || 0)) <= 1 && !m.pendiente) s += 0.5;
    s += 0.6 * (1 - Math.abs(rk - rm) / Math.max(n, 1));
    return s;
  }
  function emparejar(K: Row[], M: Row[]) {
    const n = Math.max(K.length, M.length, 1);
    const pares: [number, number, number][] = [];
    K.forEach((k, i) => M.forEach((m, j) => {
      const p = puntaje(k, m, i, j, n);
      if (p >= 4.5) pares.push([p, i, j]);
    }));
    pares.sort((a, b) => b[0] - a[0] || b[1] - a[1] || b[2] - a[2]);
    const uk = new Set<number>(), um = new Set<number>(), par = new Map<number, number>();
    for (const [, i, j] of pares) {
      if (uk.has(i) || um.has(j)) continue;
      uk.add(i);
      um.add(j);
      par.set(i, j);
    }
    return par;
  }

  // ------------------------------------------------------------ comparar un par de documentos campo por campo
  function compararDocs(k0: Row, m0: Row, siFecha: string | null) {
    const dif: Row[] = [];
    const add = (campo: string, cl: unknown, mi: unknown, txt: string, nivel = 'mal') => dif.push({ campo, clave: cl, mio: mi, txt, nivel });
    let k = k0, m = m0;
    if ((k.tercero || m.tercero) && parecido(k.tercero, m.tercero) < 0.75 && !(generico(k.tercero) && generico(m.tercero))) {
      const quien = k.fam === 'compra' ? 'Proveedor' : k.fam === 'venta' ? 'Cliente' : 'Tercero';
      add('tercero', k.tercero, m.tercero, `${quien}: en la clave es «${k.tercero || 'sin tercero'}» y registró «${m.tercero || 'sin tercero'}».`);
    }
    if (k.forma && m.forma && k.forma !== m.forma) {
      add('forma', k.forma, m.forma, `Forma de pago: en la clave es ${k.forma === 'credito' ? 'a crédito' : 'de contado'} y la registró ${m.forma === 'credito' ? 'a crédito' : 'de contado'}.`);
    }
    const mk = mediosDe(k), mm = mediosDe(m);
    if (k.forma === m.forma && !igualLista(mk, mm) && (mk.length || mm.length)) {
      add('medio', mk.map(M_).join(', '), mm.map(M_).join(', '), `Medio de pago: en la clave es ${mk.map(M_).join(' + ') || '—'} y registró ${mm.map(M_).join(' + ') || '—'}.`);
    } else if (k.pagos.length && m.pagos.length && k.pagos.length > 1) {
      const vk: Row = {}, vm: Row = {};
      for (const p of k.pagos) vk[p.medio] = p.valor;
      for (const p of m.pagos) vm[p.medio] = p.valor;
      for (const me of sinRepetir([...Object.keys(vk), ...Object.keys(vm)])) {
        if (Math.abs((vk[me] || 0) - (vm[me] || 0)) > 1) add('pago', P(vk[me] ?? null), P(vm[me] ?? null), `Pago en ${M_(me)}: en la clave ${P(vk[me] ?? null)} y registró ${P(vm[me] ?? null)}.`);
      }
    }
    // productos
    const usados = new Set<number>();
    const prod = conProductos(k, m);
    let kI = prod ? (k.items as Row[]).filter((i) => esProducto(i, k)) : [];
    let mI = prod ? (m.items as Row[]).filter((i) => esProducto(i, m)) : [];
    const seguro = (i: Row) => !!i.codigo || String(i.cuenta || '').startsWith('14');
    if (kI.length && !mI.length) kI = kI.filter(seguro);
    if (mI.length && !kI.length) mI = mI.filter(seguro);
    k = { ...k, items: kI };
    m = { ...m, items: mI };
    for (const ik of kI) {
      let mejor: number | null = null, pm = 0;
      mI.forEach((im, j) => {
        if (usados.has(j)) return;
        let p: number;
        if (ik.codigo && ik.codigo === im.codigo) p = 1.0;
        else if (!ik.codigo && !im.codigo && ik.cuenta && ik.cuenta === im.cuenta) p = 0.95;
        else {
          p = parecido(ik.nombre, im.nombre);
          if (p < 0.6 && !ik.codigo && Math.abs(ik.cantidad - im.cantidad) < 0.0001 && Math.abs(ik.precio - im.precio) <= 1) p = 0.6;
        }
        if (p > pm) {
          mejor = j;
          pm = p;
        }
      });
      if (mejor === null || pm < 0.6) {
        add('producto', ik.nombre, '', `Producto: le falta «${ik.nombre}» (${C(ik.cantidad)} u a ${P(ik.precio)}).`);
        continue;
      }
      usados.add(mejor);
      const im = mI[mejor];
      if (Math.abs(ik.cantidad - im.cantidad) > 0.0001) add('cantidad', C(ik.cantidad), C(im.cantidad), `Cantidad de «${ik.nombre}»: en la clave ${C(ik.cantidad)} y registró ${C(im.cantidad)}.`);
      if (Math.abs(ik.precio - im.precio) > 1) add('precio', P(ik.precio), P(im.precio), `Precio de «${ik.nombre}»: en la clave ${P(ik.precio)} y registró ${P(im.precio)}.`);
      if (ik.iva_pct !== null && im.iva_pct !== null && Math.abs(Number(ik.iva_pct) - Number(im.iva_pct)) > 0.01) {
        const a = pyG(Number(ik.iva_pct)), b = pyG(Number(im.iva_pct));
        add('iva_pct', `${a} %`, `${b} %`, `IVA de «${ik.nombre}»: en la clave ${a} % y registró ${b} %.`);
      }
    }
    mI.forEach((im, j) => {
      if (!usados.has(j)) add('producto', '', im.nombre, `Producto: le sobra «${im.nombre}» (${C(im.cantidad)} u a ${P(im.precio)}), no va en este documento.`);
    });
    // totales
    for (const [campo, nom] of [['subtotal', 'Subtotal'], ['iva', 'IVA'], ['total', 'Total']]) {
      if (Math.abs((k[campo] || 0) - (m[campo] || 0)) > 1 && (campo === 'total' || (['venta', 'compra'].includes(k.fam) && (k.items.length || m.items.length)))) {
        add(campo, P(k[campo]), P(m[campo]), `${nom}: en la clave ${P(k[campo])} y registró ${P(m[campo])}.`);
      }
    }
    // asiento
    if (m.pendiente && !k.pendiente) {
      add('asiento', '', 'pendiente', 'No ha elaborado el asiento: este documento todavía no cuenta en los libros (no mueve caja, bancos ni ninguna cuenta).');
    } else if (!k.sin_asiento && (Object.keys(k.neto).length || Object.keys(m.neto).length)) {
      const nk: Record<string, number> = { ...k.neto }, nm: Record<string, number> = { ...m.neto };
      for (const c of Object.keys(nk)) {
        if (c in nm && Math.abs(nk[c] - nm[c]) <= 1) {
          delete nk[c];
          delete nm[c];
        }
      }
      const cnK = (c: string) => (k._cn || {})[c] ?? '', cnM = (c: string) => (m._cn || {})[c] ?? '';
      for (const c of Object.keys(nk)) {
        for (const c2 of Object.keys(nm)) {
          if (!(c2 in nk) && Math.abs(nk[c] - nm[c2]) <= 1) {
            add('cuenta', c, c2, `Asiento: usó la cuenta ${c2} ${cnM(c2)} en vez de la ${c} ${cnK(c)} (${P(nk[c])} ${nk[c] > 0 ? 'débito' : 'crédito'}).`.replace(/ {2}/g, ' '));
            delete nk[c];
            delete nm[c2];
            break;
          }
        }
      }
      for (const c of sinRepetir([...Object.keys(nk), ...Object.keys(nm)])) {
        const vk = nk[c] ?? 0, vm = nm[c] ?? 0;
        if (Math.abs(vk - vm) <= 1) continue;
        const nomc = (k._cn || {})[c] || ((m._cn || {})[c] ?? '');
        const lado = (v: number) => (Math.abs(v) > 0.5 ? `${P(v)} ${v > 0 ? 'débito' : 'crédito'}` : 'nada');
        let t: string;
        if (!(c in nm) || Math.abs(vm) <= 0.5) t = `Asiento: le falta la cuenta ${c} ${nomc} por ${lado(vk)}.`;
        else if (!(c in nk) || Math.abs(vk) <= 0.5) t = `Asiento: le sobra la cuenta ${c} ${nomc} por ${lado(vm)}.`;
        else if (vk * vm < 0) t = `Asiento: la cuenta ${c} ${nomc} está al revés: en la clave ${lado(vk)} y registró ${lado(vm)}.`;
        else t = `Asiento: la cuenta ${c} ${nomc} en la clave es ${lado(vk)} y registró ${lado(vm)}.`;
        add('asiento', lado(vk), lado(vm), t.replace(/ {2}/g, ' '));
      }
    }
    // fecha
    if (siFecha && m.fam !== 'saldo_inicial' && m.fecha < siFecha && k.fecha !== m.fecha) {
      add('fecha', k.fecha, m.fecha, `Fecha: lo registró el ${m.fecha}, ANTES de sus saldos iniciales (del ${siFecha}); en ese momento su caja y su banco todavía no tienen dinero.`);
    } else if (siFecha && m.fam !== 'saldo_inicial' && m.fecha < siFecha) {
      // la fecha del documento está bien: lo que está mal es la de los saldos iniciales (ver «si_tarde»)
    } else if (k.fecha !== m.fecha) add('fecha', k.fecha, m.fecha, `Fecha: en la clave ${k.fecha} y registró ${m.fecha}.`, 'info');
    return dif;
  }
  const CAMPOS_RES = ['id', 'tipo', 'nombre_tipo', 'numero', 'fecha', 'tercero', 'forma', 'medio', 'banco', 'referencia', 'total', 'subtotal', 'iva', 'items', 'pagos',
    'asiento', 'pendiente', 'caja', 'banco_ef', 'turno_id', 'observaciones'];
  const resumenDoc = (d: Row | null) => (d ? Object.fromEntries(CAMPOS_RES.map((k) => [k, d[k]])) : null);

  async function turnosDe(lid: number) {
    return intentar(async () => {
      const out: Row[] = [];
      for (const t of await db.all('SELECT * FROM pos_turnos WHERE empresa_id=? ORDER BY id', lid)) {
        const r = (await db.get("SELECT COUNT(*) n, COALESCE(SUM(total),0) tv FROM documentos WHERE turno_id=? AND estado='activo'", t.id))!;
        let esperado = t.esperado;
        if (t.estado === 'abierto') esperado = await intentar(async () => (await A.resumenTurno(t)).esperado, esperado);
        out.push({ id: t.id, fecha: t.fecha, estado: t.estado, base: t.base || 0, esperado, real: t.real, diferencia: t.diferencia, ventas: Number(r.n), total_ventas: Number(r.tv) });
      }
      return out;
    }, [] as Row[]);
  }
  function compararTurnos(tk0: Row[], tm: Row[]) {
    const tk = tk0.filter((t) => t.ventas).length ? tk0.filter((t) => t.ventas) : tk0.slice(0, 1);
    const out: Row[] = [];
    for (const t of tk) {
      const cand = [...tm].sort((a, b) => -(a.ventas || 0) + (b.ventas || 0) || a.id - b.id);
      const m = cand[0] ?? null;
      const dif: string[] = [];
      if (!m) dif.push('No ha abierto ningún turno de caja en el POS.');
      else {
        if (m.estado !== 'cerrado') dif.push('El turno sigue abierto: falta cerrarlo con el conteo del dinero.');
        if (Math.abs((t.base || 0) - (m.base || 0)) > 1) dif.push(`Base de apertura: en la clave ${P(t.base)} y en su turno abrió con ${P(m.base)}.`);
        if (t.ventas !== m.ventas) dif.push(`Ventas dentro del turno: en la clave ${t.ventas} y en su turno ${m.ventas} (alguna venta quedó por fuera del turno, repetida o le falta).`);
        if (Math.abs((t.total_ventas || 0) - (m.total_ventas || 0)) > 1) dif.push(`Total vendido en el turno: en la clave ${P(t.total_ventas)} y en su turno ${P(m.total_ventas)}.`);
        if (m.estado === 'cerrado' && t.esperado !== null && t.esperado !== undefined && Math.abs((t.esperado || 0) - (m.esperado || 0)) > 1) {
          dif.push(`Efectivo esperado al cerrar: en la clave ${P(t.esperado)} y en su cierre ${P(m.esperado)}.`);
        }
        if (m.estado === 'cerrado' && Math.abs((t.diferencia || 0) - (m.diferencia || 0)) > 1) {
          const d = m.diferencia || 0;
          const sf = d > 0 ? 'sobrante' : 'faltante';
          dif.push(`Diferencia del arqueo: en la clave ${P(t.diferencia)} y cerró con ${sf} de ${P(d)} ` +
            `(contó ${P(m.real)} y el sistema esperaba ${P(m.esperado)}). Ese ${sf} se registró solo como ajuste AC y cambia la caja.`);
        }
      }
      for (const x of tm) {
        if (x === m) continue;
        const d = x.diferencia || 0;
        if (x.estado === 'cerrado' && Math.abs(d) >= 1) {
          dif.push(`Además tiene el turno ${x.id} cerrado con ${d > 0 ? 'sobrante' : 'faltante'} de ${P(d)} (abrió con base ${P(x.base)}, ` +
            `el sistema esperaba ${P(x.esperado)} y contó ${P(x.real)}). Ese turno generó un ajuste AC que la clave no tiene.`);
        } else if (x.estado === 'abierto') dif.push(`Además tiene el turno ${x.id} abierto (${x.ventas} venta(s)).`);
      }
      out.push({ clave: t, mio: m, otros: tm.filter((x) => x !== m), dif, ok: !!m && !dif.length });
    }
    return out;
  }

  // ------------------------------------------------------------ la comparación completa
  async function pasoAPaso(claveId: number | Row, libroId: number, hasta: string) {
    const K = typeof claveId === 'object'
      ? { docs: (claveId.docs as Row[]).filter((d) => (d.fecha || '') <= hasta).map((d) => ({ ...d })), anulados: [] as Row[], cuentas: {} as Record<string, string> }
      : await leer(claveId, hasta);
    const M = await leer(libroId, hasta);
    for (const d of K.docs) d._cn = K.cuentas;
    for (const d of M.docs) d._cn = M.cuentas;
    const kd = K.docs, md = M.docs;
    const par = emparejar(kd, md);
    const inv = new Map([...par].map(([i, j]) => [j, i]));
    const sis = md.filter((d) => d.fam === 'saldo_inicial').map((d) => d.fecha as string);
    const siFecha = sis.length ? sis.reduce((a, b) => (b < a ? b : a)) : null;
    let sC = 0, sB = 0;
    const libroCaja = new Map<number, [number, number]>();
    let primeroNeg: Row | null = null;
    for (const d of md) {
      sC += d.caja;
      sB += d.banco_ef;
      libroCaja.set(d.id, [sC, sB]);
      if (sC < -0.5 && primeroNeg === null) primeroNeg = d;
    }
    const filas: Row[] = [];
    const sobraDesp = new Map<number, number[]>();
    let ultimo = -1;
    md.forEach((_m, j) => {
      if (inv.has(j)) ultimo = inv.get(j)!;
      else {
        if (!sobraDesp.has(ultimo)) sobraDesp.set(ultimo, []);
        sobraDesp.get(ultimo)!.push(j);
      }
    });
    const firmas = new Map<string, number[]>();
    const firma = (m: Row) => JSON.stringify([m.fam, pyRound(m.total || 0), normPaso(m.tercero)]);
    md.forEach((m, j) => {
      if (!firmas.has(firma(m))) firmas.set(firma(m), []);
      firmas.get(firma(m))!.push(j);
    });
    const filaSobra = (j: number) => {
      const m = md[j];
      const rep = firmas.get(firma(m))!.filter((x) => x !== j).map((x) => md[x].numero);
      let nota: string;
      if (m.tipo === 'AC') nota = 'Es el ajuste automático del arqueo: su turno cerró con diferencia (sobrante o faltante) y la clave no tiene. Revise el conteo del cierre.';
      else if (rep.length) nota = `Parece repetido: tiene otro igual (${rep.join(', ')}). Si es el mismo movimiento, debe anular uno.`;
      else nota = 'Este documento no está en la clave: registró algo que no iba (o con datos tan distintos que no se pudo reconocer).';
      return { estado: 'sobra', k: null, m, dif: [], nota } as Row;
    };
    for (const j of sobraDesp.get(-1) ?? []) filas.push(filaSobra(j));
    kd.forEach((k, i) => {
      if (par.has(i)) {
        const m = md[par.get(i)!];
        const dif = compararDocs(k, m, siFecha);
        filas.push({ estado: dif.some((x) => x.nivel !== 'info') ? 'dif' : 'ok', k, m, dif, nota: '' });
      } else {
        filas.push({ estado: 'falta', k, m: null, dif: [], nota: 'No registró este documento' + (Math.abs(k.caja) > 0.5
          ? (k.caja < 0 ? `: por eso desde aquí su caja tiene ${P(k.caja)} de más.` : `: por eso desde aquí a su caja le faltan ${P(k.caja)}.`) : '.') });
      }
      for (const j of sobraDesp.get(i) ?? []) filas.push(filaSobra(j));
    });
    let ck = 0, cm = 0, bk = 0, bm = 0;
    let pdc: number | null = null, pdb: number | null = null;
    filas.forEach((f, n) => {
      const k = f.k, m = f.m;
      const ek = k ? k.caja : 0, em = m ? m.caja : 0, ebk = k ? k.banco_ef : 0, ebm = m ? m.banco_ef : 0;
      ck += ek;
      cm += em;
      bk += ebk;
      bm += ebm;
      f.caja = { ek, em, k: ck, m: cm, ok: Math.abs(ck - cm) <= 1, mueve: Math.abs(ek) > 0.5 || Math.abs(em) > 0.5 };
      f.bancos = { ek: ebk, em: ebm, k: bk, m: bm, ok: Math.abs(bk - bm) <= 1, mueve: Math.abs(ebk) > 0.5 || Math.abs(ebm) > 0.5 };
      if (pdc === null && Math.abs(ck - cm) > 1) {
        pdc = n;
        f.inicio_dif_caja = true;
      }
      if (pdb === null && Math.abs(bk - bm) > 1) {
        pdb = n;
        f.inicio_dif_banco = true;
      }
      if (m) {
        const [sc, sb] = libroCaja.get(m.id) ?? [null, null];
        f.libro_caja = sc;
        f.libro_banco = sb;
        if (primeroNeg && m.id === primeroNeg.id) f.queda_negativo = true;
      }
    });
    // ¿por qué la caja queda en negativo?
    let negativo: Row | null = null;
    if (primeroNeg) {
      const pn = primeroNeg;
      const razones: string[] = [];
      if (siFecha && pn.fecha < siFecha) {
        razones.push(`Sus saldos iniciales tienen fecha ${siFecha}, pero ${pn.numero} tiene fecha ${pn.fecha} (anterior). ` +
          'En el libro, ordenado por fecha, ese pago sale de una caja que todavía no tiene dinero. Corrija la fecha del saldo inicial o la de los documentos.');
      }
      const antes = filas.filter((f) => f.caja.mueve && Math.abs(f.caja.ek - f.caja.em) > 1 &&
        ((f.m && f.m.fecha <= pn.fecha) || (!f.m && f.k && f.k.fecha <= pn.fecha)));
      for (const f of antes) {
        const d = f.m || f.k;
        if (f.estado === 'falta') razones.push(`Le falta ${f.k.numero} (${NOM_FAM[f.k.fam] ?? f.k.nombre_tipo} del ${f.k.fecha}), que en la clave mueve la caja ${SP(f.caja.ek)}.`);
        else if (f.estado === 'sobra') razones.push(`${d.numero} no está en la clave y saca de caja ${SP(f.caja.em)}. ${f.nota}`);
        else {
          const det = (f.dif as Row[]).filter((x) => ['medio', 'forma', 'asiento', 'cuenta', 'total', 'pago'].includes(x.campo)).map((x) => x.txt).join(' ') || 'revise el documento';
          razones.push(`${f.m.numero}: en la clave mueve la caja ${SP(f.caja.ek)} y en su libro ${SP(f.caja.em)}. ${det}`);
        }
      }
      if (!razones.length) razones.push('Revise la fecha de los documentos: en la clave el dinero entra antes de salir.');
      negativo = { numero: pn.numero, fecha: pn.fecha, saldo: libroCaja.get(pn.id)![0], razones };
    }
    const tk = typeof claveId === 'object' ? ((claveId.turnos || []) as Row[]) : await turnosDe(claveId);
    const tm = await turnosDe(libroId);
    const turnos = tk.length ? compararTurnos(tk, tm) : [];
    const cuenta = Object.fromEntries(['ok', 'dif', 'falta', 'sobra'].map((e) => [e, filas.filter((f) => f.estado === e).length]));
    for (const f of filas) {
      f.k = resumenDoc(f.k);
      f.m = resumenDoc(f.m);
    }
    const si = md.find((d) => d.fam === 'saldo_inicial');
    const antesSi = siFecha ? md.filter((d) => d.fam !== 'saldo_inicial' && d.fecha < siFecha) : [];
    return {
      filas, resumen: { ...cuenta, pasos: kd.length, primera_dif_caja: pdc, primera_dif_banco: pdb, caja_final: { k: ck, m: cm }, bancos_final: { k: bk, m: bm } },
      negativo, turnos, anulados: M.anulados.map(resumenDoc), si_fecha: siFecha,
      si_tarde: siFecha && antesSi.length ? { fecha: siFecha, doc: si?.id ?? null, numero: si?.numero ?? null, antes: antesSi.map((d) => d.numero + ' (' + d.fecha + ')') } : null,
    } as Row;
  }

  // ------------------------------------------------------------ ajustes guardados (tabla settings)
  const get = async <T>(k: string, defecto: T): Promise<T> => intentar(async () => {
    const r = await db.get('SELECT v FROM settings WHERE k=?', k);
    return r && r.v ? (JSON.parse(r.v) as T) : defecto;
  }, defecto);
  const set = async (k: string, v: unknown) => {
    await db.run('INSERT INTO settings(k, v) VALUES(?, ?) ON CONFLICT(k) DO UPDATE SET v=excluded.v', k, pyDumps(v));
  };
  const ficha = async (c: Ctx, grupo: number | null = null) => intentar(async () => (grupo ? await A.fichaDeEmpresa(grupo) : await A.fichaActual(c)), 1);

  // ------------------------------------------------------------ clave paso a paso en Excel
  function leerExcelPasos(buf: Uint8Array): Row[] {
    for (const [, filasX] of leerExcelSimple(buf)) {
      let cab: string[] | null = null;
      const idx: Record<string, number> = {};
      const pasos = new Map<string, Row>();
      const orden: string[] = [];
      let ultimo: string | null = null;
      for (const fila of filasX) {
        const celdas = fila.map((c) => (c === null || c === undefined ? '' : c));
        if (cab === null) {
          const txt = celdas.map((c) => normPaso(pyStr(c).replace(/^#+/, '')));
          if (txt.includes('paso') && txt.includes('documento')) {
            cab = txt;
            txt.forEach((t, j) => {
              for (const [nom, clave] of [['paso', 'paso'], ['documento', 'doc'], ['fecha', 'fecha'], ['tercero', 'tercero'], ['forma', 'forma'], ['medio', 'medio'],
                ['producto', 'producto'], ['cantidad', 'cant'], ['precio', 'precio'], ['iva', 'iva'], ['total', 'total'], ['caja', 'caja'], ['banco', 'bancos']]) {
                if (t.startsWith(nom) && !(clave in idx)) idx[clave] = j;
              }
            });
          }
          continue;
        }
        const val = (k: string) => (k in idx && idx[k] < celdas.length ? celdas[idx[k]] : '');
        if (!celdas.some((c) => pyStr(c).trim())) continue;
        let paso = pyStr(val('paso')).trim();
        if (paso.endsWith('.0')) paso = paso.slice(0, -2);
        const docn = normPaso(val('doc'));
        if (!paso && !docn && ultimo) paso = ultimo;
        if (!paso) continue;
        if (!pasos.has(paso)) {
          const [tipo, ref] = DOCS_XL[docn] ?? [null, null];
          if (!tipo) {
            throw new ErrorExcel(`Paso ${paso}: no reconozco el documento «${pyStr(val('doc'))}». Use: Saldo inicial, Compra, Venta POS, Factura de venta, Recibo de caja, Egreso, Consignación, Ajuste de arqueo, Nota bancaria o Comprobante contable.`);
          }
          const forma = normPaso(val('forma')).includes('credito') ? 'credito' : 'contado';
          let medio = MEDIO_XL[normPaso(val('medio'))] ?? normPaso(val('medio'));
          if (forma === 'credito') medio = '';
          pasos.set(paso, { tipo, referencia: ref, fecha: fechaXl(val('fecha')), tercero: pyStr(val('tercero')).trim(), forma, medio, items: [],
            total: numXl(val('total')), caja: numXl(val('caja')), banco_ef: numXl(val('bancos')) });
          orden.push(paso);
        }
        const d = pasos.get(paso)!;
        for (const [k, v] of [['total', numXl(val('total'))], ['caja', numXl(val('caja'))], ['banco_ef', numXl(val('bancos'))]] as [string, number | null][]) {
          if (d[k] === null && v !== null) d[k] = v;
        }
        const prod = pyStr(val('producto')).trim();
        if (prod) {
          let iva = numXl(val('iva'));
          if (iva !== null && iva > 0 && iva <= 1) iva *= 100;
          d.items.push({ nombre: prod, codigo: '', cantidad: numXl(val('cant')) || 1, precio: numXl(val('precio')) || 0, iva_pct: iva, cuenta: '' });
        }
        ultimo = paso;
      }
      if (!orden.length) continue;
      const docs: Row[] = [];
      orden.forEach((paso, n) => {
        const d = pasos.get(paso)!;
        const sub = (d.items as Row[]).reduce((s, i) => s + i.cantidad * i.precio, 0);
        const iva = (d.items as Row[]).reduce((s, i) => s + (i.cantidad * i.precio * (i.iva_pct || 0)) / 100, 0);
        const total = d.total !== null ? d.total : pyRound(sub + iva);
        let caja = d.caja, banco = d.banco_ef;
        if (caja === null && banco === null) {
          caja = banco = 0;
          const signo = ({ POS: 1, FV: 1, RC: 1, FC: -1, CE: -1 } as Record<string, number>)[d.tipo] ?? 0;
          if (d.tipo === 'CONS') [caja, banco] = ['efectivo', ''].includes(d.medio) ? [-total, total] : [total, -total];
          else if (d.forma === 'contado' && signo) {
            if (['efectivo', ''].includes(d.medio)) caja = signo * total;
            else banco = signo * total;
          }
        }
        Object.assign(d, { id: -(n + 1), fam: familia({ tipo: d.tipo, referencia: d.referencia }), nombre_tipo: NOM[d.tipo] ?? d.tipo, numero: `Paso ${paso}`, banco: '',
          observaciones: '', subtotal: pyRound(sub), iva: pyRound(iva), total, pagos: [], asiento: [], neto: {}, caja: caja || 0, banco_ef: banco || 0,
          pendiente: false, estado: 'activo', turno_id: null, creado: '', sin_asiento: true });
        docs.push(d);
      });
      docs.sort((a, b) => cmpTxt(a.fecha || '', b.fecha || ''));
      return docs;
    }
    return [];
  }
  const flo = (v: unknown): Celda => (v === null || v === undefined ? null : typeof v === 'number' ? new Flotante(v) : (v as Celda));
  function filasExcel(docs: Row[]) {
    const filas: Celda[][] = [['#' + COLS[0], ...COLS.slice(1)]];
    docs.forEach((d, n0) => {
      const n = n0 + 1;
      const nom = d.fam === 'saldo_inicial' ? 'Saldo inicial' : d.fam === 'inv_inicial' ? 'Inventario inicial' : NOM_XL[d.tipo] ?? d.tipo;
      const medio = ((d.pagos || []) as Row[]).filter((p) => p.medio).map((p) => p.medio).join('+') || d.medio || '';
      const base: Celda[] = [n, nom, d.fecha, d.tercero || '', d.forma === 'credito' ? 'crédito' : d.forma ? 'contado' : '', medio.replace(/_/g, ' ')];
      const its = (d.items || []) as Row[];
      const caja = pyRound(d.caja || 0), banco = pyRound(d.banco_ef || 0);
      if (!its.length) filas.push([...base, '', null, null, null, d.total ? flo(d.total) : 0, caja, banco]); // `d.get("total") or 0`: un 0.0 queda como entero 0
      its.forEach((i, j) => filas.push([...base, i.nombre, flo(i.cantidad), flo(i.precio), flo(i.iva_pct), // en Flask el IVA % del detalle es float
        j === 0 ? flo(d.total) : null, j === 0 ? caja : null, j === 0 ? banco : null]));
    });
    return filas;
  }
  function xlsx(filas: Celda[][], nombre: string) {
    const datos = escribirExcel([['Clave paso a paso', filas, [6, 18, 12, 30, 12, 14, 30, 9, 14, 7, 16, 16, 16]],
      ['Cómo llenarla', [['#Cómo llenar la clave paso a paso'], ...AYUDA_XL.map((t) => [t])], [120]]]);
    return new Response(new Uint8Array(datos), { headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': `attachment; filename="${nombre}"`,
    } });
  }
  const clavesExcel = async (f: number | null = null) => ((await get<Row[]>('claves_paso', [])) || []).filter((c) => f === null || (c.ficha ?? 1) === f);
  const claveExcel = async (cid: string) => (await clavesExcel()).find((c) => c.id === cid) ?? null;

  // ------------------------------------------------------------ opciones de clave para un libro
  async function nombreLibro(lid: number) {
    const r = await db.get('SELECT e.nombre, e.dueno_id, u.nombre un, u.username, u.role FROM empresas e LEFT JOIN users u ON u.id=e.dueno_id WHERE e.id=?', lid);
    if (!r) return '';
    const quien = r.un || r.username || '';
    return stripCh(`${r.nombre} · ${r.role === 'instructor' ? 'su libro (instructor)' : quien}`, ' ·');
  }
  async function cuadreLibros(c: Ctx, xid: number | null, f: number) {
    const out = new Map<number, Row>();
    if (!xid) return out;
    const r = await db.get('SELECT * FROM ejercicios WHERE id=?', xid);
    if (!r || !(r.clave_json || r.clave_id)) return out;
    const ej = { ...r };
    for (const e of await db.all(`SELECT e.id, (SELECT COUNT(*) FROM documentos d WHERE d.empresa_id=e.id AND d.estado='activo') n FROM empresas e
      WHERE e.ejercicio_id=? AND e.dueno_id IS NOT NULL AND COALESCE((SELECT ficha_id FROM empresas p WHERE p.id=e.grupo_id),1)=? ORDER BY e.id`, xid, f)) {
      if (!Number(e.n) || e.id === ej.clave_id) continue;
      const cmp: Row | null = await intentar<Row | null>(() => A.comparar(c, ej, e.id), null);
      if (!cmp) continue;
      out.set(e.id, { cuadra: !!cmp.cuadro, malas: (cmp.total || 0) - (cmp.correctas || 0), docs: Number(e.n) });
    }
    return out;
  }
  function mejorRef(cu: Map<number, Row>, excluir: number) {
    const ok = [...cu].filter(([k, v]) => v.cuadra && k !== excluir);
    if (!ok.length) return null;
    const cuantos = new Map<number, number>();
    for (const [, v] of ok) cuantos.set(v.docs, (cuantos.get(v.docs) ?? 0) + 1);
    return ok.sort((a, b) => -cuantos.get(a[1].docs)! + cuantos.get(b[1].docs)! || a[0] - b[0])[0][0];
  }
  async function elegir(c: Ctx, e: Row, grupo: number, libro: number, _ejs: Row[], pedido: string, guardada: unknown, propia: Row | null | undefined): Promise<[string, string | null, Map<number, Row>]> {
    const valor = String(pedido || guardada || (propia ? String(propia.clave_id) : 'none'));
    const xid = e.ejercicio_id ?? null;
    const cu = xid ? await cuadreLibros(c, xid, await ficha(c, grupo)) : new Map<number, Row>();
    if (!cu.size) return [valor, null, cu];
    const v = intONull(typeof valor === 'string' && /^\s*[+-]?\d+\s*$/.test(valor) ? valor : null);
    const alt = mejorRef(cu, libro);
    const nom = async (lid: number) => (await nombreLibro(lid)).split(' · ').slice(-1)[0];
    if (valor === 'none' && !pedido && (guardada === null || guardada === undefined) && alt) {
      return [String(alt), `El ejercicio solo tiene clave de saldos. Para ver documento por documento se compara con el libro de ${await nom(alt)}, que cuadra con esa clave.`, cu];
    }
    if ((v !== null && cu.has(v)) || v === libro) {
      if (v === libro || !cu.get(v!)?.cuadra) {
        const motivo = v === libro ? 'es el mismo libro que está revisando' : `no cuadra con la clave de saldos del ejercicio (${cu.get(v!)!.malas} cuenta(s) distintas)`;
        if (pedido && v !== libro) return [valor, `Ojo: el libro escogido ${motivo}; lo que salga como diferencia puede ser error de ese libro y no de este.`, cu];
        if (alt) return [String(alt), `La referencia guardada (libro de ${await nom(v!)}) ${motivo}. Se compara con el libro de ${await nom(alt)}, que sí cuadra con la clave.`, cu];
      }
    }
    return [valor, null, cu];
  }
  async function opciones(c: Ctx, grupo: number, libro: number, ejs: Row[], cu: Map<number, Row>, soloPropias: boolean) {
    const out: Row[] = [];
    const vistos = new Set<number>();
    const todos = [...ejs];
    if (!soloPropias) {
      await intentar(async () => {
        for (const x of await A.ejerciciosDe(c, grupo, false)) if (!todos.some((y) => y.id === x.id)) todos.push(x);
      }, undefined);
    }
    for (const ej of todos) {
      if (ej.clave_id && ej.clave_id !== libro && !vistos.has(ej.clave_id)) {
        vistos.add(ej.clave_id);
        out.push({ id: String(ej.clave_id), nombre: `Clave del ejercicio «${ej.titulo}»`, hasta: ej.hasta, tipo: 'ejercicio', ej: ej.id });
      }
    }
    for (const x of await clavesExcel(await ficha(c, grupo))) out.push({ id: x.id, nombre: `Excel: ${x.nombre} (${x.docs.length} pasos)`, tipo: 'excel' });
    const r = await db.get('SELECT ejercicio_id FROM empresas WHERE id=?', libro);
    const xid = r ? r.ejercicio_id : null;
    let cond = 'e.dueno_id IS NOT NULL AND e.id<>?';
    const args: unknown[] = [libro];
    cond += ' AND ' + (xid ? 'e.ejercicio_id=?' : 'e.ejercicio_id IS NULL');
    if (xid) args.push(xid);
    cond += ' AND COALESCE((SELECT ficha_id FROM empresas p WHERE p.id=e.grupo_id),1)=?';
    args.push(await ficha(c, grupo));
    const libs: Row[] = [];
    for (const x of await db.all(`SELECT e.id, e.grupo_id, (SELECT COUNT(*) FROM documentos d WHERE d.empresa_id=e.id AND d.estado='activo') n FROM empresas e
      WHERE ${cond} ORDER BY (e.grupo_id=?) DESC NULLS LAST, e.grupo_id NULLS FIRST, e.id`, ...args, grupo)) {
      if (Number(x.n) && !vistos.has(x.id)) {
        const k = cu.get(x.id);
        const marca = k ? (k.cuadra ? '✔ cuadra con la clave · ' : `✘ no cuadra (${k.malas}) · `) : '';
        libs.push({ id: String(x.id), nombre: `${marca}Libro de ${await nombreLibro(x.id)} (${Number(x.n)} doc.)`, tipo: 'libro', mismo_grupo: x.grupo_id === grupo, cuadra: k ? k.cuadra : null });
      }
    }
    const rango = (x: Row) => (x.cuadra ? 0 : x.cuadra === null ? 1 : 2);
    libs.sort((a, b) => rango(a) - rango(b));
    return [...out, ...libs].slice(0, 150);
  }
  const contexto = async (c: Ctx, e: Row, grupo: number) => (e.ejercicio_id ? `ej${e.ejercicio_id}` : `gen${await ficha(c, grupo)}`);
  async function resolverClave(valor: string): Promise<[number | Row | null, string | null]> {
    if (!valor || valor === 'none') return [null, null];
    if (valor.startsWith('x')) {
      const x = await claveExcel(valor);
      return x ? [x, `Excel: ${x.nombre}`] : [null, null];
    }
    if (!/^\s*[+-]?\d+\s*$/.test(valor)) return [null, null];
    const lid = parseInt(valor, 10);
    if (!(await db.get('SELECT 1 FROM empresas WHERE id=?', lid))) return [null, null];
    return [lid, `Libro de ${await nombreLibro(lid)}`];
  }

  app.get('/api/instructor/paso_a_paso', async (c) => {
    await A.instructor(c);
    const uid = intONull(c.args.get('uid'));
    const ejId = intONull(c.args.get('ej'));
    let libro = intONull(c.args.get('libro'));
    const pedido = (c.args.get('clave') || '').trim();
    let grupo: number | null = null;
    if (uid) {
      const u = await db.get('SELECT empresa_id FROM users WHERE id=?', uid);
      grupo = u ? u.empresa_id : null;
    }
    if (!libro && uid && grupo) libro = ejId ? await A.libroDe(grupo, uid, false, ejId) : await A.libroDe(grupo, uid, false);
    if (!libro) return json({ sin_libro: true });
    const e0 = await db.get('SELECT * FROM empresas WHERE id=?', libro);
    if (!e0) abort(404, 'Libro no encontrado');
    const e: Row = { ...e0 };
    const g: number = grupo || e.grupo_id || e.id;
    let ejs = await A.ejerciciosDe(c, g, false);
    const xid = e.ejercicio_id;
    ejs = xid ? ejs.filter((x: Row) => x.id === xid) : [];
    const ctx = await contexto(c, e, g);
    const guardada = ((await get<Row>('paso_ref', {})) || {})[ctx];
    const propia = ejs.find((x: Row) => x.clave_id) ?? null;
    const [valor, avisoRef, cu] = await elegir(c, e, g, libro, ejs, pedido, guardada, propia);
    const ops = await opciones(c, g, libro, ejs, cu, true);
    const base: Row = { libro, libro_nombre: await nombreLibro(libro), opciones: ops, ctx, valor, aviso: avisoRef, propia: propia ? String(propia.clave_id) : null, hasta: null,
      solo_excel: ejs.filter((x: Row) => x.clave_json && !x.clave_id).map((x: Row) => x.titulo) };
    const [clave, nombre] = await resolverClave(valor);
    if (clave === null) {
      return json({ ...base, sin_clave: true, valor: valor !== 'none' && (pedido || guardada) ? 'none' : valor, aviso: valor !== 'none' ? 'La clave escogida ya no existe.' : avisoRef });
    }
    if (clave === libro) return json({ ...base, sin_clave: true, error: 'Escoja un libro distinto al que está revisando.' });
    const ej = typeof clave !== 'object' ? ((await A.ejerciciosDe(c, g, false)) as Row[]).find((x) => x.clave_id === clave) ?? null : null;
    const hasta = (ej || {}).hasta || (ejs.length ? ejs[0].hasta : null) || c.args.get('hasta') || '9999-12-31';
    const out = await pasoAPaso(clave, libro, hasta);
    Object.assign(out, base);
    out.hasta = hasta !== '9999-12-31' ? hasta : null;
    out.ejercicio = ej ? { id: ej.id, titulo: ej.titulo } : null;
    out.clave = valor;
    out.clave_nombre = ej ? `Clave del ejercicio «${ej.titulo}»` : nombre;
    out.es_excel = typeof clave === 'object';
    if (ej) out.tareas = await intentar(() => A.extrasCaja(ej, clave as number, libro), []);
    return json(out);
  }, 'paso_a_paso');

  app.post('/api/instructor/paso_a_paso/ref', async (c) => {
    await A.instructor(c);
    const d = await c.json<Row>();
    const ctx = String(d.ctx || ''), valor = String(d.valor || '');
    if (!/^(ej\d+|gen\d+|a2)$/.test(ctx)) return error('Contexto no válido', 400);
    const refs = (await get<Row>('paso_ref', {})) || {};
    if (valor === '' || valor === 'auto') delete refs[ctx];
    else refs[ctx] = valor;
    await set('paso_ref', refs);
    return { ok: true };
  }, 'paso_a_paso_ref');

  app.get('/api/instructor/paso_a_paso/plantilla', async (c) => {
    await A.instructor(c);
    const ej: Celda[][] = [
      [1, 'Saldo inicial', '2026-11-25', '', '', '', '', null, null, null, 3500000, 500000, 3000000],
      [2, 'Compra', '2026-11-26', 'Importadora Digital SAS', 'crédito', '', 'Audífonos de cable', 10, 12000, 19, null, null, null],
      [3, 'Compra', '2026-11-26', 'Distribuidora Móvil Colombia SAS', 'contado', 'banco', 'Cargador USB-C', 10, 15000, 19, null, null, null],
      [4, 'Venta POS', '2026-11-26', 'Consumidor final', 'contado', 'efectivo', 'Audífonos de cable', 1, 20000, 19, null, null, null],
      [4, '', '', '', '', '', 'Funda para celular', 1, 10000, 19, null, null, null],
    ];
    return xlsx([['#' + COLS[0], ...COLS.slice(1)], ...ej], 'Plantilla_clave_paso_a_paso.xlsx');
  }, 'paso_a_paso_plantilla');

  app.get('/api/instructor/paso_a_paso/descargar', async (c) => {
    await A.instructor(c);
    const [clave, nombre] = await resolverClave(c.args.get('clave') || '');
    if (clave === null) abort(404, 'Escoja primero una clave o un libro');
    const docs = typeof clave === 'object' ? clave.docs : (await leer(clave, c.args.get('hasta') || '9999-12-31')).docs;
    const nom = String(nombre || 'clave').normalize('NFKD').replace(/[^\x00-\x7f]/g, '').replace(/[^A-Za-z0-9_-]+/g, '_').slice(0, 50);
    return xlsx(filasExcel(docs), `Clave_paso_a_paso_${nom}.xlsx`);
  }, 'paso_a_paso_descargar');

  app.post('/api/instructor/paso_a_paso/excel', async (c) => {
    await A.instructor(c);
    const form = await c.form();
    const f = form.get('archivo');
    if (!f || typeof f === 'string' || !/\.(xlsx|xlsm)$/i.test(f.name || '')) return error('Suba un archivo de Excel (.xlsx)', 400);
    let docs: Row[];
    try {
      docs = leerExcelPasos(new Uint8Array(await f.arrayBuffer()));
    } catch (ex) {
      if (ex instanceof ErrorExcel) return error(ex.message, 400);
      return error('No se pudo leer ese Excel. Descargue la plantilla, llénela y guárdela como .xlsx.', 400);
    }
    if (!docs.length) return error('No encontré pasos. La primera fila debe tener los títulos (Paso, Documento, Fecha…) como en la plantilla.', 400);
    const nombre = String(form.get('nombre') || '').trim() || f.name.replace(/\.xls[xm]$/i, '');
    const lst = (await get<Row[]>('claves_paso', [])) || [];
    const nid = 'x' + (Math.max(0, ...lst.map((x) => parseInt(String(x.id).slice(1), 10))) + 1);
    lst.push({ id: nid, nombre: nombre.slice(0, 80), docs, fuente: f.name, ficha: await ficha(c), fecha: ahora() });
    await set('claves_paso', lst);
    const ctx = String(form.get('ctx') || '');
    if (/^(ej\d+|gen\d+|a2)$/.test(ctx)) {
      const refs = (await get<Row>('paso_ref', {})) || {};
      refs[ctx] = nid;
      await set('paso_ref', refs);
    }
    return { ok: true, id: nid, pasos: docs.length };
  }, 'paso_a_paso_subir');

  app.delete('/api/instructor/paso_a_paso/excel/<cid>', async (c) => {
    await A.instructor(c);
    const cid = c.params.cid;
    await set('claves_paso', ((await get<Row[]>('claves_paso', [])) || []).filter((x) => x.id !== cid));
    await set('paso_ref', Object.fromEntries(Object.entries((await get<Row>('paso_ref', {})) || {}).filter(([, v]) => v !== cid)));
    return { ok: true };
  }, 'paso_a_paso_borrar');

  Object.assign(A, { pasoAPasoComparar: pasoAPaso, pasoElegir: elegir, pasoNombreLibro: nombreLibro, pasoLeer: leer });
}

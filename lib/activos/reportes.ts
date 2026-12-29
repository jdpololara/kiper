/**
 * reportes.py: sección «Reportes» (compartida por Activos I y II). Cada reporte se calcula con el libro abierto
 * (empresaActual) y se entrega como JSON (pantalla e impresión) o como Excel. El catálogo PUC y asegurar_cuenta ya
 * están en documentos.ts.
 *
 * Detalles de Python que se respetan: fila() omite las marcas falsas (None, False y también 0, porque 0 == False);
 * los GROUP BY llevan el ORDER BY que daba SQLite para que los empates queden en el mismo orden.
 */
import { db, type Row } from '@/lib/server/db';
import { escribirExcel, Flotante, type Celda } from '@/lib/server/excel';
import { pyG, pyInt, pyRound } from '@/lib/server/py';
import { error, json, type Ctx } from '@/lib/server/taller-app';
import { ahora, hoy, json as jl, miles, type Activos } from './base';
import { CAT, NAT, PUC_LISTA, nombreLibro } from './documentos';

type Rep = [cat: string, titulo: string, desc: string, modo: 'periodo' | 'corte' | 'sin', soloA2: boolean];
const REPORTES: Record<string, Rep> = {
  ventas_generales: ['ventas', 'Ventas generales', 'Todas las facturas de venta y ventas POS del periodo con su valor antes de IVA, IVA y total.', 'periodo', false],
  ventas_cliente: ['ventas', 'Ventas por cliente', 'Cuánto le vendió a cada cliente en el periodo.', 'periodo', false],
  ventas_producto: ['ventas', 'Ventas por producto', 'Cantidades y valores vendidos de cada producto o servicio.', 'periodo', false],
  rentabilidad_producto: ['ventas', 'Rentabilidad por producto', 'Venta, costo, utilidad y margen de cada producto.', 'periodo', false],
  ventas_vendedor: ['ventas', 'Ventas por vendedor', 'Ventas de cada vendedor o de quien elaboró el documento.', 'periodo', false],
  ventas_medio: ['ventas', 'Ventas por medio de pago', 'Efectivo, tarjetas, transferencias y crédito (los pagos combinados se reparten).', 'periodo', false],
  ventas_dia: ['ventas', 'Ventas por día', 'Total vendido cada día del periodo.', 'periodo', false],
  ventas_mes: ['ventas', 'Ventas por mes', 'Total vendido cada mes (útil con el periodo «Año»).', 'periodo', false],
  devoluciones_ventas: ['ventas', 'Devoluciones en ventas', 'Notas crédito por devoluciones de clientes.', 'periodo', true],
  cxc: ['administrativos', 'Cuentas por cobrar', 'Facturas a crédito con saldo pendiente a la fecha de corte.', 'corte', false],
  cxp: ['administrativos', 'Cuentas por pagar', 'Facturas de compra a crédito con saldo pendiente a la fecha de corte.', 'corte', false],
  compras_generales: ['administrativos', 'Compras generales', 'Todas las facturas de compra del periodo.', 'periodo', false],
  compras_proveedor: ['administrativos', 'Compras por proveedor', 'Cuánto le compró a cada proveedor.', 'periodo', false],
  pagos_recibidos: ['administrativos', 'Pagos recibidos', 'Recibos de caja del periodo (abonos de clientes y otros ingresos).', 'periodo', false],
  pagos_realizados: ['administrativos', 'Pagos realizados', 'Comprobantes de egreso del periodo.', 'periodo', false],
  inventario_valorizado: ['administrativos', 'Inventario valorizado', 'Existencias, costo unitario y valor de cada producto (saldo actual).', 'sin', false],
  turnos_caja: ['administrativos', 'Turnos de caja (POS)', 'Aperturas y cierres de caja con su sobrante o faltante.', 'periodo', false],
  kardex_movimientos: ['administrativos', 'Movimientos de inventario (kárdex)', 'Entradas y salidas de inventario del periodo por producto.', 'periodo', true],
  activos_fijos: ['administrativos', 'Activos fijos y depreciación', 'Costo, depreciación acumulada y valor en libros de cada activo a la fecha de corte.', 'corte', true],
  flujo_efectivo: ['financieros', 'Flujo de efectivo', 'Saldo inicial, entradas, salidas y saldo final de caja y bancos, y de dónde vino y a dónde fue el dinero.', 'periodo', false],
  estado_situacion: ['contables', 'Estado de situación financiera', 'Activos, pasivos y patrimonio a la fecha de corte (balance general).', 'corte', false],
  estado_resultados: ['contables', 'Estado de resultados', 'Ingresos, costos, gastos y utilidad del periodo.', 'periodo', false],
  balance_prueba: ['contables', 'Balance de prueba', 'Saldo anterior, débitos, créditos y saldo final por clase, grupo, cuenta y subcuenta.', 'periodo', false],
  balance_tercero: ['contables', 'Balance de prueba por tercero', 'Saldos de cada cuenta separados por tercero.', 'periodo', false],
  libro_diario: ['contables', 'Libro diario', 'Todos los asientos del periodo en orden de fecha.', 'periodo', false],
  libro_mayor: ['contables', 'Libro mayor y balances', 'Saldo anterior, movimientos y saldo final de cada cuenta de 4 dígitos.', 'periodo', false],
  auxiliar_cuenta: ['contables', 'Auxiliar por cuenta', 'Movimientos de cada subcuenta con su saldo acumulado.', 'periodo', false],
  auxiliar_tercero: ['contables', 'Auxiliar por tercero', 'Movimientos de cada tercero con su saldo acumulado.', 'periodo', false],
  comprobantes_tipo: ['contables', 'Comprobantes por tipo', 'Cuántos documentos de cada tipo se hicieron y por cuánto.', 'periodo', false],
  documentos_anulados: ['contables', 'Documentos anulados', 'Documentos anulados en el periodo.', 'periodo', false],
  catalogo_puc: ['contables', 'Catálogo de cuentas (PUC)', 'Plan Único de Cuentas completo, con las cuentas que usa la empresa y su saldo.', 'corte', false],
  iva: ['fiscales', 'IVA generado y descontable', 'IVA de ventas y de compras por tarifa y saldo de la cuenta 2408.', 'periodo', false],
  retenciones_practicadas: ['fiscales', 'Retenciones practicadas (borrador formulario 350)', 'Retenciones en la fuente que la empresa practicó y debe declarar (cuentas 2365, 2367, 2368).', 'periodo', false],
  retenciones_a_favor: ['fiscales', 'Retenciones que le practicaron', 'Anticipos y retenciones a favor de la empresa (cuenta 1355).', 'periodo', false],
  auxiliar_impuestos: ['fiscales', 'Auxiliar de impuestos', 'Movimientos de IVA, retenciones y anticipos del periodo.', 'periodo', false],
  cartera_edades: ['trabajar', 'Cartera por edades', 'Saldos por cobrar por cliente: sin vencer, 1-30, 31-60, 61-90 y más de 90 días.', 'corte', false],
  cxp_edades: ['trabajar', 'Cuentas por pagar por edades', 'Saldos por pagar por proveedor según los días de vencimiento.', 'corte', false],
  estado_cuenta: ['trabajar', 'Estado de cuenta de un tercero', 'Facturas, abonos y saldo de un cliente o proveedor.', 'periodo', false],
};
const CATEGORIAS = [['ventas', 'Ventas'], ['administrativos', 'Administrativos'], ['financieros', 'Financieros'],
  ['contables', 'Contables'], ['fiscales', 'Fiscales'], ['trabajar', 'Para trabajar']];
const MEDIOS: Record<string, string> = {
  efectivo: 'Efectivo', transferencia: 'Transferencia', banco: 'Banco / transferencia', tarjeta: 'Tarjeta',
  tarjeta_credito: 'Tarjeta de crédito', tarjeta_debito: 'Tarjeta débito', credito: 'Crédito', combinado: 'Combinado',
};
const NIVELES: Record<number, string> = { 1: 'Clase', 2: 'Grupo', 4: 'Cuenta', 6: 'Subcuenta' };

const f_ = (x: unknown) => Number(x || 0);
function items(det: unknown): [Row[], Row] {
  if (!det) return [[], {}];
  const d = typeof det === 'string' ? jl(det, undefined) : det;
  if (d === undefined) return [[], {}];
  if (Array.isArray(d)) return [d, {}];
  if (!d || typeof d !== 'object') return [[], {}];
  return [((d as Row).items || []) as Row[], d as Row];
}
const esFecha = (s: unknown) => {
  const t = String(s ?? '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(t)) return null;
  const d = new Date(t + 'T00:00:00Z');
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== t ? null : d;
};
const iso = (d: Date) => d.toISOString().slice(0, 10);
const masDias = (d: Date, n: number) => new Date(d.getTime() + n * 86400000);
const nivel = (c: string) => ({ 1: 1, 2: 2, 4: 3, 6: 4 } as Record<number, number>)[c.length] ?? 5;
const ordenCod = (a: string, b: string) => cmp([a.padEnd(10, '0'), a.length], [b.padEnd(10, '0'), b.length]);
/** Comparación de tuplas como Python (cadenas por código, números por valor). */
function cmp(a: unknown[], b: unknown[]): number {
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    const x = a[i] as string | number, y = b[i] as string | number;
    if (x < y) return -1;
    if (x > y) return 1;
  }
  return a.length - b.length;
}
const suma = (xs: number[]) => xs.reduce((s, x) => s + x, 0);
/** int(x or 30) de Python con respaldo si falla. */
function intO(v: unknown, d: number) {
  if (!v) return d;
  if (typeof v === 'number') return Math.trunc(v);
  const s = String(v).trim();
  return /^[+-]?\d+$/.test(s) ? parseInt(s, 10) : d;
}

/** fila(c, **k): las marcas con valor falso (None, False, 0) no se incluyen. */
function fila(c: unknown[], k: Row = {}): Row {
  const r: Row = { c };
  for (const [a, b] of Object.entries(k)) if (b !== null && b !== undefined && b !== false && b !== 0) r[a] = b;
  return r;
}
const col = (t: string, tipo = 'texto') => ({ t, tipo });

/** Agrupación con llaves de tupla, en orden de inserción (dict de Python). */
class Grupos<V> {
  m = new Map<string, [unknown[], V]>();
  obtener(k: unknown[], ini: () => V): V {
    const s = JSON.stringify(k);
    if (!this.m.has(s)) this.m.set(s, [k, ini()]);
    return this.m.get(s)![1];
  }
  get items() {
    return [...this.m.values()];
  }
  get valores() {
    return [...this.m.values()].map((x) => x[1]);
  }
}

export function rutasReportes(A: Activos) {
  const { app } = A;
  const A2 = true; // los dos talleres instalan reportes con taller="A2" (programa único)

  // ------------------------------------------------------------ utilidades del libro
  async function nombres(eid: number) {
    const n = new Map((await db.all('SELECT codigo,nombre FROM cuentas WHERE empresa_id=?', eid)).map((r) => [r.codigo, r.nombre]));
    return (c: string) => n.get(c) || CAT.get(c) || (c.length === 6 ? nombreLibro(c) : '') || c;
  }
  async function movs(eid: number, desde?: string | null, hasta?: string | null, extra = '', args: unknown[] = []) {
    let q = "SELECT a.cuenta, a.tercero_id, SUM(a.debito) d, SUM(a.credito) c FROM asientos a JOIN documentos d ON d.id=a.documento_id WHERE a.empresa_id=? AND d.estado='activo'";
    const p: unknown[] = [eid];
    if (desde) {
      q += ' AND a.fecha>=?';
      p.push(desde);
    }
    if (hasta) {
      q += ' AND a.fecha<=?';
      p.push(hasta);
    }
    q += extra + ' GROUP BY a.cuenta, a.tercero_id ORDER BY a.cuenta, a.tercero_id NULLS FIRST';
    return db.all(q, ...p, ...args);
  }
  async function saldosCta(eid: number, desde?: string | null, hasta?: string | null) {
    const s = new Map<string, [number, number]>();
    for (const r of await movs(eid, desde, hasta)) {
      if (!s.has(r.cuenta)) s.set(r.cuenta, [0, 0]);
      const x = s.get(r.cuenta)!;
      x[0] += f_(r.d);
      x[1] += f_(r.c);
    }
    return s;
  }
  const antes = (f: string) => {
    const x = esFecha(f);
    return x ? iso(masDias(x, -1)) : null;
  };
  async function terceros(eid: number) {
    return new Map((await db.all('SELECT id,nombre,doc,tipo FROM terceros WHERE empresa_id=?', eid)).map((r) => [r.id as number, r]));
  }
  async function docs(eid: number, tipos: string[], desde: string, hasta: string, estado = 'activo') {
    return db.all(`SELECT d.*, t.nombre tercero, t.doc nit, u.nombre elaboro FROM documentos d LEFT JOIN terceros t ON t.id=d.tercero_id
      LEFT JOIN users u ON u.id=d.usuario_id WHERE d.empresa_id=? AND d.estado=? AND d.tipo IN (${tipos.map(() => '?').join(',')}) AND d.fecha BETWEEN ? AND ?
      ORDER BY d.fecha, d.id`, eid, estado, ...tipos, desde, hasta);
  }
  const signo = (d: Row) => (['NCV', 'NCC'].includes(d.tipo) ? -1 : 1);
  const numeroDe = async (id: unknown) => (id ? await db.get('SELECT numero FROM documentos WHERE id=?', id) : undefined);

  type Args = Record<string, string>;
  type Fn = (eid: number, a: Args) => Promise<Row>;
  const R: Record<string, Fn> = {};

  // ------------------------------------------------------------ ventas
  R.ventas_generales = async (eid, a) => {
    const F: Row[] = [];
    let T = [0, 0, 0, 0];
    for (const d of await docs(eid, ['FV', 'POS', 'NCV'], a.desde, a.hasta)) {
      const s = signo(d);
      const [, det] = items(d.detalle);
      const medio = d.forma === 'credito' ? 'Crédito' : ((det.pagos || []).length > 1 ? 'Combinado' : MEDIOS[d.medio || ''] ?? (d.medio || ''));
      const v = [s * f_(d.subtotal), s * f_(d.iva), s * f_(d.retencion), s * f_(d.total)];
      T = T.map((x, i) => x + v[i]);
      F.push(fila([d.fecha, d.numero, d.tercero || '', d.nit || '', medio, ...v], { h: `doc/${d.id}` }));
    }
    return { columnas: [col('Fecha', 'fecha'), col('Número'), col('Cliente'), col('NIT / CC'), col('Forma de pago'), col('Antes de IVA', 'dinero'),
      col('IVA', 'dinero'), col('Retención', 'dinero'), col('Total', 'dinero')], filas: F, total: ['Total', '', `${F.length} documentos`, '', '', ...T] };
  };
  async function agruparVentas(eid: number, a: Args, clave: (d: Row) => unknown[]) {
    const G = new Grupos<number[]>();
    for (const d of await docs(eid, ['FV', 'POS', 'NCV'], a.desde, a.hasta)) {
      const s = signo(d);
      const x = G.obtener(clave(d), () => [0, 0, 0, 0]);
      x[0] += s > 0 ? 1 : 0;
      x[1] += s * f_(d.subtotal);
      x[2] += s * f_(d.iva);
      x[3] += s * f_(d.total);
    }
    return G;
  }
  const porValor = <V>(G: Grupos<V>, f: (v: V) => number) => [...G.items].sort((p, q) => f(q[1]) - f(p[1]));
  const sumas = (G: Grupos<number[]>, n: number) => Array.from({ length: n }, (_, i) => suma(G.valores.map((v) => v[i])));

  R.ventas_cliente = async (eid, a) => {
    const G = await agruparVentas(eid, a, (d) => [d.tercero || 'Sin cliente', d.nit || '']);
    const F = porValor(G, (v) => v[3]).map(([k, v]) => fila([k[0], k[1], ...v]));
    return { columnas: [col('Cliente'), col('NIT / CC'), col('Facturas', 'numero'), col('Antes de IVA', 'dinero'), col('IVA', 'dinero'), col('Total', 'dinero')],
      filas: F, total: ['Total', '', ...sumas(G, 4)] };
  };
  async function itemsVendidos(eid: number, a: Args) {
    const G = new Grupos<number[]>();
    const prods = new Map((await db.all('SELECT id,codigo,nombre FROM productos WHERE empresa_id=?', eid)).map((p) => [p.id, p]));
    for (const d of await docs(eid, ['FV', 'POS', 'NCV'], a.desde, a.hasta)) {
      const s = signo(d);
      const [its] = items(d.detalle);
      for (const i of its) {
        const pr = prods.get(i.producto_id);
        const k = pr ? [pr.codigo || '', pr.nombre] : [i.codigo || '', i.nombre || i.descripcion || 'Sin nombre'];
        const x = G.obtener(k, () => [0, 0, 0, 0]);
        x[0] += s * f_(i.cantidad);
        x[1] += s * f_(i.base);
        x[2] += s * f_(i.iva);
        x[3] += s * f_(i.costo);
      }
    }
    return G;
  }
  R.ventas_producto = async (eid, a) => {
    const G = await itemsVendidos(eid, a);
    const F = porValor(G, (v) => v[1]).map(([k, v]) => fila([k[0], k[1], v[0], v[1], v[2], v[1] + v[2]]));
    const t = sumas(G, 3);
    return { columnas: [col('Código'), col('Producto'), col('Cantidad', 'numero'), col('Antes de IVA', 'dinero'), col('IVA', 'dinero'), col('Total', 'dinero')],
      filas: F, total: ['Total', '', t[0], t[1], t[2], t[1] + t[2]] };
  };
  R.rentabilidad_producto = async (eid, a) => {
    const G = await itemsVendidos(eid, a);
    const F = porValor(G, (v) => v[1] - v[3]).map(([k, v]) => {
      const u = v[1] - v[3];
      return fila([k[0], k[1], v[0], v[1], v[3], u, v[1] ? (u / v[1]) * 100 : null]);
    });
    const [Q, V, , C] = sumas(G, 4);
    return { columnas: [col('Código'), col('Producto'), col('Cantidad', 'numero'), col('Ventas', 'dinero'), col('Costo', 'dinero'), col('Utilidad', 'dinero'), col('Margen', 'pct')],
      filas: F, total: ['Total', '', Q, V, C, V - C, V ? ((V - C) / V) * 100 : null],
      notas: ['El costo es el costo promedio del producto en el momento de la venta.'] };
  };
  R.ventas_vendedor = async (eid, a) => {
    const G = await agruparVentas(eid, a, (d) => {
      const [, det] = items(d.detalle);
      return [String(det.vendedor || '').trim() || d.elaboro || 'Sin vendedor'];
    });
    const F = porValor(G, (v) => v[3]).map(([k, v]) => fila([k[0], ...v]));
    return { columnas: [col('Vendedor'), col('Documentos', 'numero'), col('Antes de IVA', 'dinero'), col('IVA', 'dinero'), col('Total', 'dinero')],
      filas: F, total: ['Total', ...sumas(G, 4)], notas: ['En el POS se toma el vendedor escogido al cobrar; si no hay, quien elaboró el documento.'] };
  };
  R.ventas_medio = async (eid, a) => {
    const G = new Grupos<number[]>();
    for (const d of await docs(eid, ['FV', 'POS', 'NCV'], a.desde, a.hasta)) {
      const s = signo(d);
      const [, det] = items(d.detalle);
      let partes: [string, number][];
      if (d.forma === 'credito') partes = [['credito', f_(d.total)]];
      else if (det.pagos && det.pagos.length) {
        partes = (det.pagos as Row[]).map((p) => [p.medio || 'efectivo', f_(p.valor)]);
        const dif = f_(d.total) - suma(partes.map((p) => p[1]));
        if (Math.abs(dif) > 0.5) partes[0] = [partes[0][0], partes[0][1] + dif];
      } else partes = [[d.medio || 'efectivo', f_(d.total)]];
      for (const [m, v] of partes) {
        const x = G.obtener([m], () => [0, 0]);
        x[0] += s > 0 ? 1 : 0;
        x[1] += s * v;
      }
    }
    const T = suma(G.valores.map((v) => v[1]));
    const F = porValor(G, (v) => v[1]).map(([k, v]) => fila([MEDIOS[k[0] as string] ?? k[0], v[0], v[1], T ? (v[1] / T) * 100 : null]));
    return { columnas: [col('Medio de pago'), col('Pagos', 'numero'), col('Valor', 'dinero'), col('Participación', 'pct')],
      filas: F, total: ['Total', suma(G.valores.map((v) => v[0])), T, T ? 100 : null] };
  };
  async function porFecha(eid: number, a: Args, n: number) {
    const G = await agruparVentas(eid, a, (d) => [String(d.fecha).slice(0, n)]);
    const F = [...G.items].sort((p, q) => cmp(p[0], q[0])).map(([k, v]) => fila([k[0], ...v]));
    return { columnas: [col(n === 10 ? 'Día' : 'Mes', n === 10 ? 'fecha' : 'texto'), col('Documentos', 'numero'), col('Antes de IVA', 'dinero'),
      col('IVA', 'dinero'), col('Total', 'dinero')], filas: F, total: ['Total', ...sumas(G, 4)], grafica: true };
  }
  R.ventas_dia = (eid, a) => porFecha(eid, a, 10);
  R.ventas_mes = (eid, a) => porFecha(eid, a, 7);
  R.devoluciones_ventas = async (eid, a) => {
    const F: Row[] = [];
    let T = [0, 0, 0];
    for (const d of await docs(eid, ['NCV'], a.desde, a.hasta)) {
      const f = await numeroDe(d.aplica_a);
      const v = [f_(d.subtotal), f_(d.iva), f_(d.total)];
      T = T.map((x, i) => x + v[i]);
      F.push(fila([d.fecha, d.numero, d.tercero || '', f ? f.numero : d.referencia || '', d.observaciones || '', ...v], { h: `doc/${d.id}` }));
    }
    return { columnas: [col('Fecha', 'fecha'), col('Nota crédito'), col('Cliente'), col('Factura'), col('Motivo'), col('Antes de IVA', 'dinero'), col('IVA', 'dinero'), col('Total', 'dinero')],
      filas: F, total: ['Total', `${F.length} notas`, '', '', '', ...T] };
  };

  // ------------------------------------------------------------ cuentas por cobrar / pagar
  async function pendientes(eid: number, tipos: string[], corte: string) {
    const out: Row[] = [];
    for (const d of await db.all(`SELECT d.*, t.nombre tercero, t.doc nit FROM documentos d LEFT JOIN terceros t ON t.id=d.tercero_id
      WHERE d.empresa_id=? AND d.estado='activo' AND d.forma='credito' AND d.tipo IN (${tipos.map(() => '?').join(',')}) AND d.fecha<=? ORDER BY d.fecha, d.id`, eid, ...tipos, corte)) {
      const neto = f_(d.total) - f_(d.retencion);
      const abon = f_((await db.get("SELECT COALESCE(SUM(total),0) s FROM documentos WHERE aplica_a=? AND estado='activo' AND fecha<=?", d.id, corte))!.s);
      const saldo = pyRound(neto - abon);
      if (saldo <= 0) continue;
      const [, det] = items(d.detalle);
      const plazo = intO(det.plazo, 30);
      const hoyD = esFecha(hoy())!;
      const vence = masDias(esFecha(d.fecha) || hoyD, plazo);
      const dias = Math.round(((esFecha(corte) || hoyD).getTime() - vence.getTime()) / 86400000);
      out.push({ d, neto, abonos: abon, saldo, vence: iso(vence), dias });
    }
    return out;
  }
  async function listaPend(eid: number, a: Args, tipos: string[], quien: string) {
    const P = await pendientes(eid, tipos, a.hasta);
    const F = P.map((p) => fila([p.d.fecha, p.d.numero, p.d.tercero || '', p.vence, p.dias > 0 ? `${p.dias} días vencida` : 'Al día', p.neto, p.abonos, p.saldo], { h: `doc/${p.d.id}` }));
    return { columnas: [col('Fecha', 'fecha'), col('Factura'), col(quien), col('Vence', 'fecha'), col('Estado'), col('Valor', 'dinero'), col('Abonos', 'dinero'), col('Saldo', 'dinero')],
      filas: F, total: ['Total', `${F.length} facturas`, '', '', '', suma(P.map((p) => p.neto)), suma(P.map((p) => p.abonos)), suma(P.map((p) => p.saldo))],
      notas: ['El vencimiento usa el plazo de la factura (30 días si no tiene).'] };
  }
  const CXC = ['FV', 'POS', 'NDV', 'VA'], CXP = ['FC', 'DS', 'NDC', 'AF'];
  R.cxc = (eid, a) => listaPend(eid, a, CXC, 'Cliente');
  R.cxp = (eid, a) => listaPend(eid, a, CXP, 'Proveedor');
  async function edades(eid: number, a: Args, tipos: string[], quien: string) {
    const G = new Grupos<number[]>();
    for (const p of await pendientes(eid, tipos, a.hasta)) {
      const x = G.obtener([p.d.tercero || 'Sin tercero', p.d.nit || ''], () => [0, 0, 0, 0, 0, 0]);
      const i = p.dias <= 0 ? 0 : p.dias <= 30 ? 1 : p.dias <= 60 ? 2 : p.dias <= 90 ? 3 : 4;
      x[i] += p.saldo;
      x[5] += p.saldo;
    }
    const F = porValor(G, (v) => v[5]).map(([k, v]) => fila([k[0], k[1], ...v]));
    return { columnas: [col(quien), col('NIT / CC'), col('Sin vencer', 'dinero'), col('1 a 30 días', 'dinero'), col('31 a 60 días', 'dinero'),
      col('61 a 90 días', 'dinero'), col('Más de 90', 'dinero'), col('Total', 'dinero')], filas: F, total: ['Total', '', ...sumas(G, 6)] };
  }
  R.cartera_edades = (eid, a) => edades(eid, a, CXC, 'Cliente');
  R.cxp_edades = (eid, a) => edades(eid, a, CXP, 'Proveedor');
  R.compras_generales = async (eid, a) => {
    const F: Row[] = [];
    let T = [0, 0, 0, 0];
    for (const d of await docs(eid, ['FC', 'DS', 'NCC'], a.desde, a.hasta)) {
      const s = signo(d);
      const v = [s * f_(d.subtotal), s * f_(d.iva), s * f_(d.retencion), s * f_(d.total)];
      T = T.map((x, i) => x + v[i]);
      F.push(fila([d.fecha, d.numero, d.referencia || '', d.tercero || '', d.forma === 'credito' ? 'Crédito' : MEDIOS[d.medio || ''] ?? (d.medio || 'Contado'), ...v], { h: `doc/${d.id}` }));
    }
    return { columnas: [col('Fecha', 'fecha'), col('Número'), col('Factura del proveedor'), col('Proveedor'), col('Forma de pago'), col('Antes de IVA', 'dinero'),
      col('IVA', 'dinero'), col('Retención', 'dinero'), col('Total', 'dinero')], filas: F, total: ['Total', `${F.length} documentos`, '', '', '', ...T] };
  };
  R.compras_proveedor = async (eid, a) => {
    const G = new Grupos<number[]>();
    for (const d of await docs(eid, ['FC', 'DS', 'NCC'], a.desde, a.hasta)) {
      const s = signo(d);
      const x = G.obtener([d.tercero || 'Sin proveedor', d.nit || ''], () => [0, 0, 0, 0]);
      x[0] += s > 0 ? 1 : 0;
      x[1] += s * f_(d.subtotal);
      x[2] += s * f_(d.iva);
      x[3] += s * f_(d.total);
    }
    const F = porValor(G, (v) => v[3]).map(([k, v]) => fila([k[0], k[1], ...v]));
    return { columnas: [col('Proveedor'), col('NIT / CC'), col('Facturas', 'numero'), col('Antes de IVA', 'dinero'), col('IVA', 'dinero'), col('Total', 'dinero')],
      filas: F, total: ['Total', '', ...sumas(G, 4)] };
  };
  async function recibos(eid: number, a: Args, tipo: string, quien: string) {
    const F: Row[] = [];
    let T = 0;
    for (const d of await docs(eid, [tipo], a.desde, a.hasta)) {
      const f = await numeroDe(d.aplica_a);
      T += f_(d.total);
      F.push(fila([d.fecha, d.numero, d.tercero || '', f ? f.numero : d.observaciones || d.referencia || '', MEDIOS[d.medio || ''] ?? (d.medio || ''), f_(d.total)], { h: `doc/${d.id}` }));
    }
    return { columnas: [col('Fecha', 'fecha'), col('Número'), col(quien), col('Factura o concepto'), col('Medio'), col('Valor', 'dinero')],
      filas: F, total: ['Total', `${F.length} documentos`, '', '', '', T] };
  }
  R.pagos_recibidos = (eid, a) => recibos(eid, a, 'RC', 'Recibido de');
  R.pagos_realizados = (eid, a) => recibos(eid, a, 'CE', 'Pagado a');
  R.inventario_valorizado = async (eid) => {
    const F: Row[] = [];
    let T = 0;
    for (const p of await db.all('SELECT * FROM productos WHERE empresa_id=? ORDER BY codigo, nombre', eid)) {
      if (p.activo === 0) continue;
      const st = f_(p.stock);
      const val = p.valor || st === 0 ? f_(p.valor) : st * f_(p.costo);
      const cu = st ? val / st : f_(p.costo);
      T += val;
      F.push(fila([p.codigo || '', p.nombre, p.unidad || 'unidad', st, cu, val, f_(p.precio)]));
    }
    return { columnas: [col('Código'), col('Producto'), col('Unidad'), col('Existencias', 'numero'), col('Costo unitario', 'dinero'), col('Valor', 'dinero'),
      col('Precio de venta', 'dinero')], filas: F, total: ['Total', `${F.length} productos`, '', '', '', T, ''], notas: ['Muestra el saldo actual del inventario.'] };
  };
  R.turnos_caja = async (eid, a) => {
    const F: Row[] = [];
    for (const t of await db.all('SELECT t.*, u.nombre cajero FROM pos_turnos t LEFT JOIN users u ON u.id=t.usuario_id WHERE t.empresa_id=? AND t.fecha BETWEEN ? AND ? ORDER BY t.id', eid, a.desde, a.hasta)) {
      const v = (await db.get("SELECT COALESCE(SUM(total),0) s, COUNT(*) n FROM documentos WHERE turno_id=? AND estado='activo' AND tipo='POS'", t.id))!;
      const dif = t.diferencia;
      F.push(fila([t.id, t.fecha, t.cajero || '', t.estado === 'cerrado' ? 'Cerrado' : 'Abierto', Number(v.n), f_(v.s), f_(t.base), t.esperado, t.real, dif,
        (dif || 0) > 0.5 ? 'Sobrante' : (dif || 0) < -0.5 ? 'Faltante' : t.estado === 'cerrado' ? 'Cuadró' : '']));
    }
    return { columnas: [col('Turno', 'numero'), col('Fecha', 'fecha'), col('Cajero'), col('Estado'), col('Ventas', 'numero'), col('Total vendido', 'dinero'),
      col('Base', 'dinero'), col('Esperado', 'dinero'), col('Real', 'dinero'), col('Diferencia', 'dinero'), col('Resultado')], filas: F, total: null };
  };
  R.kardex_movimientos = async (eid, a) => {
    const F: Row[] = [];
    const prods = new Map((await db.all('SELECT id,codigo,nombre FROM productos WHERE empresa_id=?', eid)).map((p) => [p.id, p]));
    let actual: unknown = undefined;
    for (const k of await db.all('SELECT * FROM kardex WHERE empresa_id=? AND COALESCE(anulado,0)=0 AND fecha BETWEEN ? AND ? ORDER BY producto_id, id', eid, a.desde, a.hasta)) {
      if (k.producto_id !== actual) {
        actual = k.producto_id;
        const p = prods.get(actual) || { codigo: '', nombre: 'Producto' };
        F.push(fila([`${p.codigo || ''} ${p.nombre}`.trim(), '', '', '', '', '', '', '', ''], { b: true, s: true }));
      }
      F.push(fila([k.fecha, k.detalle || k.tipo || '', f_(k.ent_cant) || '', f_(k.ent_total) || '', f_(k.sal_cant) || '', f_(k.sal_total) || '',
        f_(k.saldo_cant), f_(k.saldo_total), f_(k.saldo_cant) ? f_(k.saldo_total) / f_(k.saldo_cant) : 0], { h: k.documento_id ? `doc/${k.documento_id}` : null }));
    }
    return { columnas: [col('Fecha', 'fecha'), col('Detalle'), col('Entradas (cant.)', 'numero'), col('Entradas ($)', 'dinero'), col('Salidas (cant.)', 'numero'),
      col('Salidas ($)', 'dinero'), col('Saldo (cant.)', 'numero'), col('Saldo ($)', 'dinero'), col('Costo unitario', 'dinero')], filas: F, total: null };
  };
  R.activos_fijos = async (eid, a) => {
    const F: Row[] = [];
    let T = [0, 0, 0];
    for (const x of await db.all("SELECT * FROM activos WHERE empresa_id=? AND COALESCE(fecha_compra, fecha_uso, '') <= ? ORDER BY codigo, id", eid, a.hasta)) {
      const dep = (await db.get('SELECT COALESCE(SUM(valor),0) s FROM depreciaciones WHERE activo_id=? AND periodo<=?', x.id, a.hasta.slice(0, 7)))!.s;
      const acum = f_(x.acum_inicial) + f_(dep);
      const nov = (await db.get("SELECT COALESCE(SUM(valor),0) s FROM novedades WHERE activo_id=? AND tipo='mejora' AND fecha<=?", x.id, a.hasta))!.s;
      const costo = f_(x.costo) + f_(nov);
      T = [T[0] + costo, T[1] + acum, T[2] + costo - acum];
      F.push(fila([x.codigo || '', x.nombre, x.clase, x.fecha_uso || x.fecha_compra || '', x.vida_meses, String(x.metodo || '').replace(/_/g, ' '), costo, acum, costo - acum, x.estado]));
    }
    return { columnas: [col('Código'), col('Activo'), col('Clase'), col('En uso desde', 'fecha'), col('Vida (meses)', 'numero'), col('Método'), col('Costo', 'dinero'),
      col('Depreciación acumulada', 'dinero'), col('Valor en libros', 'dinero'), col('Estado')], filas: F, total: ['Total', '', '', '', '', '', ...T, ''] };
  };

  // ------------------------------------------------------------ financieros
  R.flujo_efectivo = async (eid, a) => {
    const nom = await nombres(eid);
    const bancos = new Map((await db.all('SELECT id,nombre,numero FROM bancos WHERE empresa_id=?', eid)).map((b) => [b.id, b]));
    const base = (cond: string) => `SELECT a.cuenta, a.banco_id, SUM(a.debito) d, SUM(a.credito) c FROM asientos a JOIN documentos d ON d.id=a.documento_id
      WHERE a.empresa_id=? AND d.estado='activo' AND a.cuenta LIKE '11%' AND a.fecha${cond} GROUP BY a.cuenta, a.banco_id ORDER BY a.cuenta, a.banco_id NULLS FIRST`;
    const llave = (r: Row) => JSON.stringify([r.cuenta, r.banco_id ?? null]);
    const ini = new Map<string, number>(), per = new Map<string, [number, number]>(), todas = new Map<string, [string, number | null]>();
    for (const r of await db.all(base('<?'), eid, a.desde)) {
      ini.set(llave(r), f_(r.d) - f_(r.c));
      todas.set(llave(r), [r.cuenta, r.banco_id ?? null]);
    }
    for (const r of await db.all(base(' BETWEEN ? AND ?'), eid, a.desde, a.hasta)) {
      per.set(llave(r), [f_(r.d), f_(r.c)]);
      todas.set(llave(r), [r.cuenta, r.banco_id ?? null]);
    }
    const F: Row[] = [fila(['Caja y bancos', '', '', '', ''], { b: true, s: true })];
    let T = [0, 0, 0, 0];
    for (const [s, k] of [...todas.entries()].sort((p, q) => cmp([p[1][0], p[1][1] || 0], [q[1][0], q[1][1] || 0]))) {
      const i = ini.get(s) ?? 0, [d, c] = per.get(s) ?? [0, 0];
      if (![i, d, c].some((v) => Math.abs(v) > 0.5)) continue;
      const b = k[1] !== null ? bancos.get(k[1]) : undefined;
      const n = `${k[0]} ${nom(k[0])}` + (b ? ` · ${b.nombre} ${b.numero || ''}`.trimEnd() : '');
      T = [T[0] + i, T[1] + d, T[2] + c, T[3] + i + d - c];
      F.push(fila([n, i, d, c, i + d - c], { n: 1 }));
    }
    F.push(fila(['Total caja y bancos', ...T], { b: true }));
    const NOMB: Record<string, string> = {
      FV: 'Ventas de contado (facturas)', POS: 'Ventas POS', RC: 'Cobros a clientes y otros ingresos', FC: 'Compras de contado',
      CE: 'Pagos a proveedores, gastos y otros', CONS: 'Consignaciones y traslados entre caja y bancos', CC: 'Comprobantes contables (saldos iniciales y ajustes)',
      NB: 'Notas bancarias', AC: 'Ajustes de arqueo de caja', NCV: 'Devoluciones en ventas', NCC: 'Devoluciones en compras',
      AF: 'Compra de activos fijos', VA: 'Venta de activos fijos', NOV: 'Novedades de activos fijos', AJ: 'Ajustes de inventario',
    };
    const Rr = await db.all(`SELECT d.tipo, SUM(a.debito) d, SUM(a.credito) c FROM asientos a JOIN documentos d ON d.id=a.documento_id WHERE a.empresa_id=? AND d.estado='activo'
      AND a.cuenta LIKE '11%' AND a.fecha BETWEEN ? AND ? GROUP BY d.tipo ORDER BY d.tipo`, eid, a.desde, a.hasta);
    F.push(fila(['Entradas y salidas de dinero por tipo de documento', '', '', '', ''], { b: true, s: true }));
    for (const r of [...Rr].sort((p, q) => (f_(q.d) - f_(q.c)) - (f_(p.d) - f_(p.c)))) {
      if (Math.abs(f_(r.d) - f_(r.c)) < 0.5 && r.tipo === 'CONS') {
        F.push(fila([(NOMB[r.tipo] ?? r.tipo) + ' (no cambian el total)', '', f_(r.d), f_(r.c), 0], { n: 1 }));
        continue;
      }
      F.push(fila([NOMB[r.tipo] ?? r.tipo, '', f_(r.d), f_(r.c), f_(r.d) - f_(r.c)], { n: 1 }));
    }
    return { columnas: [col('Concepto'), col('Saldo inicial', 'dinero'), col('Entradas', 'dinero'), col('Salidas', 'dinero'), col('Saldo final / neto', 'dinero')],
      filas: F, total: null,
      notas: ['Entradas = débitos a cuentas del grupo 11 (disponible); salidas = créditos. Los traslados entre caja y bancos entran y salen por el mismo valor.'] };
  };

  // ------------------------------------------------------------ contables
  /** {cuenta: [valores]} → {código de cada nivel: suma}. Cuentas auxiliares (8+ dígitos) suman a su subcuenta. */
  function arbol(sal: Map<string, number[]>, hastaNivel = 4) {
    const out = new Map<string, number[]>();
    for (const [c, vs] of sal) {
      const pref = [c.slice(0, 1), c.slice(0, 2), c.slice(0, 4), c.slice(0, 6)].slice(0, hastaNivel).concat(c.length > 6 && hastaNivel >= 5 ? [c] : []);
      for (const p of new Set(pref.filter(Boolean))) {
        if (!out.has(p)) out.set(p, vs.map(() => 0));
        const x = out.get(p)!;
        vs.forEach((y, i) => (x[i] += y));
      }
    }
    return out;
  }
  const nivMax = (a: Args, d = 4) => ({ clase: 1, grupo: 2, cuenta: 3, subcuenta: 4, auxiliar: 5 } as Record<string, number>)[a.nivel || ''] ?? d;
  const dif = (s: Map<string, [number, number]>) => new Map([...s].map(([c, v]) => [c, [v[0] - v[1]]]));

  R.balance_prueba = async (eid, a) => {
    const nom = await nombres(eid);
    const ini = new Map([...(await saldosCta(eid, null, antes(a.desde)))].map(([c, v]) => [c, v[0] - v[1]]));
    const per = await saldosCta(eid, a.desde, a.hasta);
    const data = new Map<string, number[]>();
    for (const c of new Set([...ini.keys(), ...per.keys()])) {
      const [d, cr] = per.get(c) ?? [0, 0];
      const i = ini.get(c) ?? 0;
      data.set(c, [i, d, cr, i + d - cr]);
    }
    const nmax = nivMax(a);
    const Ar = arbol(data, nmax);
    const F: Row[] = [];
    for (const c of [...Ar.keys()].sort(ordenCod)) {
      const v = Ar.get(c)!;
      if (!v.some((x) => Math.abs(x) > 0.5)) continue;
      const nv = nivel(c);
      if (nv > nmax) continue;
      F.push(fila([c, nom(c), NIVELES[c.length] ?? 'Auxiliar', ...v], { n: nv - 1, b: nv <= 2 }));
    }
    const T = [0, 1, 2, 3].map((i) => suma([...data.values()].map((v) => v[i])));
    return { columnas: [col('Código'), col('Cuenta'), col('Nivel'), col('Saldo anterior', 'dinero'), col('Débitos', 'dinero'), col('Créditos', 'dinero'), col('Saldo final', 'dinero')],
      filas: F, total: ['', 'Sumas iguales', '', T[0], T[1], T[2], T[3]], niveles: true,
      notas: ['Saldos con signo: positivo = débito, negativo = crédito. Si los débitos y créditos son iguales, la partida doble está completa.'] };
  };
  R.balance_tercero = async (eid, a) => {
    const nom = await nombres(eid);
    const ter = await terceros(eid);
    const k_ = (r: Row) => JSON.stringify([r.cuenta, r.tercero_id ?? null]);
    const ini = new Map<string, number>(), per = new Map<string, [number, number]>(), todas = new Map<string, [string, number | null]>();
    for (const r of await movs(eid, null, antes(a.desde))) {
      ini.set(k_(r), f_(r.d) - f_(r.c));
      todas.set(k_(r), [r.cuenta, r.tercero_id ?? null]);
    }
    for (const r of await movs(eid, a.desde, a.hasta)) {
      per.set(k_(r), [f_(r.d), f_(r.c)]);
      todas.set(k_(r), [r.cuenta, r.tercero_id ?? null]);
    }
    const F: Row[] = [];
    let act: string | null = null;
    let T = [0, 0, 0, 0];
    const nomT = (id: number | null) => (id !== null && ter.get(id)?.nombre) || '~';
    for (const [s, k] of [...todas.entries()].sort((p, q) => cmp([p[1][0], nomT(p[1][1])], [q[1][0], nomT(q[1][1])]))) {
      const i = ini.get(s) ?? 0, [d, c] = per.get(s) ?? [0, 0];
      if (![i, d, c, i + d - c].some((x) => Math.abs(x) > 0.5)) continue;
      if (k[0] !== act) {
        act = k[0];
        F.push(fila([k[0], nom(k[0]), '', '', '', '', ''], { b: true, s: true }));
      }
      const t = k[1] !== null ? ter.get(k[1]) : undefined;
      F.push(fila(['', t ? t.nombre : 'Sin tercero', t ? t.doc || '' : '', i, d, c, i + d - c], { n: 1 }));
      T = [T[0] + i, T[1] + d, T[2] + c, T[3] + i + d - c];
    }
    return { columnas: [col('Cuenta'), col('Tercero'), col('NIT / CC'), col('Saldo anterior', 'dinero'), col('Débitos', 'dinero'), col('Créditos', 'dinero'), col('Saldo final', 'dinero')],
      filas: F, total: ['', 'Sumas iguales', '', ...T] };
  };
  R.libro_diario = async (eid, a) => {
    const nom = await nombres(eid);
    const F: Row[] = [];
    let ult: unknown = undefined;
    let T = [0, 0];
    for (const x of await db.all(`SELECT a.*, d.numero, d.tipo, t.nombre tercero FROM asientos a JOIN documentos d ON d.id=a.documento_id LEFT JOIN terceros t ON t.id=a.tercero_id
      WHERE a.empresa_id=? AND d.estado='activo' AND a.fecha BETWEEN ? AND ? ORDER BY a.fecha, d.id, a.id`, eid, a.desde, a.hasta)) {
      const nuevo = x.documento_id !== ult;
      ult = x.documento_id;
      T = [T[0] + f_(x.debito), T[1] + f_(x.credito)];
      F.push(fila([nuevo ? x.fecha : '', nuevo ? x.numero : '', x.cuenta, nom(x.cuenta), x.tercero || '', x.concepto || '', f_(x.debito) || '', f_(x.credito) || ''],
        { h: nuevo ? `doc/${x.documento_id}` : null, sep: nuevo }));
    }
    return { columnas: [col('Fecha', 'fecha'), col('Documento'), col('Código'), col('Cuenta'), col('Tercero'), col('Detalle'), col('Débito', 'dinero'), col('Crédito', 'dinero')],
      filas: F, total: ['Totales', '', '', '', '', '', T[0], T[1]] };
  };
  R.libro_mayor = async (eid, a) => {
    const r = await R.balance_prueba(eid, { ...a, nivel: a.nivel || 'cuenta' });
    r.notas = ['Libro mayor y balances: saldo anterior, movimientos del periodo y nuevo saldo de cada cuenta. Cambie el nivel para ver más o menos detalle.'];
    return r;
  };
  async function auxiliar(eid: number, a: Args, por: 'cuenta' | 'tercero') {
    const nom = await nombres(eid);
    const ter = await terceros(eid);
    const filtroC = (a.cuenta || '').replace(/\D/g, '');
    const filtroT = a.tercero || '';
    let extra = '';
    const args: unknown[] = [];
    if (filtroC) {
      extra += ' AND a.cuenta LIKE ?';
      args.push(filtroC + '%');
    }
    if (filtroT) {
      const t = pyInt(filtroT);
      if (Number.isNaN(t)) throw new Error('invalid literal for int()');
      extra += ' AND a.tercero_id=?';
      args.push(t);
    }
    const clave = (r: Row): string | number => (por === 'cuenta' ? r.cuenta : r.tercero_id || 0);
    const ini = new Map<string | number, number>();
    for (const r of await movs(eid, null, antes(a.desde), extra, args)) ini.set(clave(r), (ini.get(clave(r)) ?? 0) + f_(r.d) - f_(r.c));
    const M = new Map<string | number, Row[]>();
    for (const x of await db.all(`SELECT a.*, d.numero, d.tipo, t.nombre tercero FROM asientos a JOIN documentos d ON d.id=a.documento_id LEFT JOIN terceros t ON t.id=a.tercero_id
      WHERE a.empresa_id=? AND d.estado='activo' AND a.fecha BETWEEN ? AND ?${extra} ORDER BY a.id`, eid, a.desde, a.hasta, ...args)) {
      if (!M.has(clave(x))) M.set(clave(x), []);
      M.get(clave(x))!.push(x);
    }
    const F: Row[] = [];
    const llaves = [...new Set([...ini.keys(), ...M.keys()])];
    const orden = por === 'cuenta' ? llaves.sort((p, q) => cmp([p], [q]))
      : llaves.sort((p, q) => cmp([ter.get(p as number)?.nombre ?? '~'], [ter.get(q as number)?.nombre ?? '~']));
    for (const k of orden) {
      const s0 = ini.get(k) ?? 0;
      const L = [...(M.get(k) ?? [])].sort((p, q) => cmp([p.fecha, p.documento_id, p.id], [q.fecha, q.documento_id, q.id]));
      if (!L.length && Math.abs(s0) < 0.5) continue;
      const t = ter.get(k as number);
      const tit = por === 'cuenta' ? `${k} ${nom(k as string)}` : t ? t.nombre + (t.doc ? ` · ${t.doc}` : '') : 'Sin tercero';
      F.push(fila([tit, '', '', 'Saldo anterior', '', '', s0], { b: true, s: true }));
      let s = s0, td = 0, tc = 0;
      for (const x of L) {
        s += f_(x.debito) - f_(x.credito);
        td += f_(x.debito);
        tc += f_(x.credito);
        const otro = por === 'cuenta' ? x.tercero || '' : `${x.cuenta} ${nom(x.cuenta)}`;
        F.push(fila([x.fecha, x.numero, otro, x.concepto || '', f_(x.debito) || '', f_(x.credito) || '', s], { n: 1, h: `doc/${x.documento_id}` }));
      }
      F.push(fila(['', '', '', 'Total y saldo final', td, tc, s], { b: true }));
    }
    return { columnas: [col('Fecha', 'fecha'), col('Documento'), col(por === 'cuenta' ? 'Tercero' : 'Cuenta'), col('Detalle'), col('Débito', 'dinero'),
      col('Crédito', 'dinero'), col('Saldo', 'dinero')], filas: F, total: null } as Row;
  }
  R.auxiliar_cuenta = (eid, a) => auxiliar(eid, a, 'cuenta');
  R.auxiliar_tercero = (eid, a) => auxiliar(eid, a, 'tercero');
  R.comprobantes_tipo = async (eid, a) => {
    const G = await db.all(`SELECT d.tipo, COUNT(*) n, COALESCE(SUM(d.total),0) t, MIN(d.numero) a, MAX(d.numero) b FROM documentos d
      WHERE d.empresa_id=? AND d.estado='activo' AND d.fecha BETWEEN ? AND ? GROUP BY d.tipo ORDER BY d.tipo`, eid, a.desde, a.hasta);
    const NOMB: Record<string, string> = {
      AC: 'Ajuste de arqueo de caja', FV: 'Factura de venta', POS: 'Venta POS', FC: 'Factura de compra', RC: 'Recibo de caja', CE: 'Comprobante de egreso',
      CONS: 'Consignación / traslado', NB: 'Nota bancaria', CC: 'Comprobante contable', NCV: 'Nota crédito en ventas', NCC: 'Nota crédito en compras',
      AJ: 'Ajuste de inventario', AF: 'Adquisición de activo fijo', DEP: 'Depreciación del mes', NOV: 'Novedad de activo fijo', VA: 'Venta o baja de activo',
    };
    const F = G.map((v) => fila([v.tipo, NOMB[v.tipo] ?? v.tipo, Number(v.n), `${v.a} a ${v.b}`, f_(v.t)]));
    return { columnas: [col('Tipo'), col('Documento'), col('Cantidad', 'numero'), col('Numeración'), col('Valor total', 'dinero')],
      filas: F, total: ['Total', '', suma(G.map((v) => Number(v.n))), '', suma(G.map((v) => f_(v.t)))] };
  };
  R.documentos_anulados = async (eid, a) => {
    const F: Row[] = [];
    for (const d of await db.all(`SELECT d.*, t.nombre tercero, u.nombre elaboro FROM documentos d LEFT JOIN terceros t ON t.id=d.tercero_id LEFT JOIN users u ON u.id=d.usuario_id
      WHERE d.empresa_id=? AND d.estado='anulado' AND d.fecha BETWEEN ? AND ? ORDER BY d.fecha, d.id`, eid, a.desde, a.hasta)) {
      F.push(fila([d.fecha, d.numero, d.tercero || '', d.elaboro || '', d.observaciones || '', f_(d.total)], { h: `doc/${d.id}` }));
    }
    return { columnas: [col('Fecha', 'fecha'), col('Documento'), col('Tercero'), col('Elaboró'), col('Observaciones'), col('Valor', 'dinero')], filas: F,
      total: ['Total', `${F.length} anulados`, '', '', '', suma(F.map((f) => f.c[5]))] };
  };
  R.catalogo_puc = async (eid, a) => {
    const mias = new Map((await db.all('SELECT codigo,nombre,naturaleza FROM cuentas WHERE empresa_id=?', eid)).map((r) => [r.codigo as string, r]));
    const Ar = arbol(dif(await saldosCta(eid, null, a.hasta)), 5);
    const solo = a.uso === 'si';
    const nmax = nivMax(a, 4);
    const cods = [...new Set([...CAT.keys(), ...mias.keys()])].sort(ordenCod);
    const misCods = [...mias.keys()];
    const F: Row[] = [];
    for (const c of cods) {
      const nv = nivel(c);
      if (nv > nmax) continue;
      if (solo && !(mias.has(c) || misCods.some((m) => m.startsWith(c)))) continue;
      const m = mias.get(c);
      const nat = (m ? m.naturaleza : NAT.get(c)) || '';
      F.push(fila([c, m ? m.nombre : CAT.get(c) ?? '', NIVELES[c.length] ?? 'Auxiliar', nat === 'D' ? 'Débito' : 'Crédito',
        m ? 'Sí' : c.length < 6 ? '' : 'No', Ar.has(c) ? Ar.get(c)![0] : ''], { n: nv - 1, b: nv <= 2 }));
    }
    return { columnas: [col('Código'), col('Nombre'), col('Nivel'), col('Naturaleza'), col('En el libro'), col('Saldo', 'dinero')], filas: F, total: null, niveles: true,
      notas: [`Plan Único de Cuentas (decreto 2650 de 1993): ${CAT.size} cuentas. ${solo ? 'Solo las cuentas que usa la empresa. ' : ''}` +
        'Las subcuentas que no están en el libro se agregan solas la primera vez que se usan.'] };
  };

  // ------------------------------------------------------------ estados financieros
  R.estado_situacion = async (eid, a) => {
    const nom = await nombres(eid);
    const sal = dif(await saldosCta(eid, null, a.hasta));
    const util = -suma([...sal].filter(([c]) => '4567'.includes(c.slice(0, 1))).map(([, v]) => v[0]));
    const nmax = nivMax(a, 3);
    const Ar = arbol(sal, nmax);
    const F: Row[] = [];
    const seccion = (clase: string, titulo: string, sg: number) => {
      const tot = sg * (Ar.get(clase) ?? [0])[0];
      F.push(fila([clase, titulo, ''], { b: true, s: true }));
      for (const c of [...Ar.keys()].filter((c) => c.startsWith(clase) && c.length > 1).sort(ordenCod)) {
        const nv = nivel(c);
        const v = sg * Ar.get(c)![0];
        if (Math.abs(v) < 0.5 || nv > nmax) continue;
        F.push(fila([c, nom(c), v], { n: nv - 1, b: nv === 2 }));
      }
      return tot;
    };
    const ta = seccion('1', 'ACTIVO', 1);
    F.push(fila(['', 'TOTAL ACTIVO', ta], { b: true, t: true }));
    const tp = seccion('2', 'PASIVO', -1);
    F.push(fila(['', 'TOTAL PASIVO', tp], { b: true, t: true }));
    const tpat = seccion('3', 'PATRIMONIO', -1);
    F.push(fila(['', 'Resultado del ejercicio (utilidad o pérdida aún sin cerrar)', util], { n: 1 }));
    F.push(fila(['', 'TOTAL PATRIMONIO', tpat + util], { b: true, t: true }));
    F.push(fila(['', 'TOTAL PASIVO + PATRIMONIO', tp + tpat + util], { b: true, t: true }));
    const d = ta - (tp + tpat + util);
    const notas = ['Activo = Pasivo + Patrimonio.' + (Math.abs(d) < 1 ? ' ✔ El estado cuadra.' : ` ✘ Hay una diferencia de ${miles(d)}: revise los asientos.`)];
    return { columnas: [col('Código'), col('Cuenta'), col('Valor', 'dinero')], filas: F, total: null, niveles: true, notas };
  };
  R.estado_resultados = async (eid, a) => {
    const nom = await nombres(eid);
    const sal = dif(await saldosCta(eid, a.desde, a.hasta));
    const nmax = nivMax(a, 3);
    const Ar = arbol(sal, nmax);
    const F: Row[] = [];
    const bloque = (pref: string[], titulo: string, sg: number) => {
      const de = (c: string) => pref.some((p) => c.startsWith(p));
      const tot = sg * suma([...sal].filter(([c]) => de(c)).map(([, v]) => v[0]));
      F.push(fila(['', titulo, tot], { b: true, s: true }));
      const minLen = Math.min(...pref.map((p) => p.length));
      for (const c of [...Ar.keys()].filter((c) => de(c) && c.length > 2 && c.length > minLen).sort(ordenCod)) {
        const nv = nivel(c);
        const v = sg * Ar.get(c)![0];
        if (Math.abs(v) < 0.5 || nv > nmax) continue;
        F.push(fila([c, nom(c), v], { n: nv - 2 }));
      }
      return tot;
    };
    const ing = bloque(['41'], 'Ingresos operacionales', -1);
    const cos = bloque(['6', '7'], 'Costo de ventas', 1);
    const ub = ing - cos;
    F.push(fila(['', 'UTILIDAD BRUTA', ub], { b: true, t: true }));
    const g1 = bloque(['51'], 'Gastos operacionales de administración', 1);
    const g2 = bloque(['52'], 'Gastos operacionales de ventas', 1);
    const uo = ub - g1 - g2;
    F.push(fila(['', 'UTILIDAD OPERACIONAL', uo], { b: true, t: true }));
    const i2 = bloque(['42', '47', '48'], 'Ingresos no operacionales', -1);
    const g3 = bloque(['53'], 'Gastos no operacionales', 1);
    const uai = uo + i2 - g3;
    F.push(fila(['', 'UTILIDAD ANTES DE IMPUESTOS', uai], { b: true, t: true }));
    const imp = bloque(['54', '59'], 'Impuesto de renta y otros', 1);
    const un = uai - imp;
    F.push(fila(['', 'UTILIDAD (O PÉRDIDA) NETA DEL PERIODO', un], { b: true, t: true }));
    return { columnas: [col('Código'), col('Cuenta'), col('Valor', 'dinero')], filas: F, total: null, niveles: true,
      notas: [ing ? `Margen bruto: ${((ub / ing) * 100).toFixed(1)} %. Margen neto: ${((un / ing) * 100).toFixed(1)} %.` : 'No hay ingresos en el periodo.'] };
  };

  // ------------------------------------------------------------ fiscales
  R.iva = async (eid, a) => {
    const F: Row[] = [];
    const tarifas = async (tipos: string[]) => {
      const G = new Map<number, number[]>();
      for (const d of await docs(eid, tipos, a.desde, a.hasta)) {
        const s = signo(d);
        let [its] = items(d.detalle);
        if (!its.length && (f_(d.subtotal) || f_(d.iva))) its = [{ iva_pct: f_(d.subtotal) ? pyRound((f_(d.iva) / f_(d.subtotal)) * 100) : 0, base: d.subtotal, iva: d.iva }];
        for (const i of its) {
          const t = f_(i.iva_pct);
          if (!G.has(t)) G.set(t, [0, 0]);
          const x = G.get(t)!;
          x[0] += s * f_(i.base);
          x[1] += s * f_(i.iva);
        }
      }
      return G;
    };
    const V = await tarifas(['FV', 'POS', 'NCV']);
    const C = await tarifas(['FC', 'DS', 'NCC']);
    const lista = (G: Map<number, number[]>) => [...G].sort((p, q) => p[0] - q[0]);
    F.push(fila(['IVA generado en ventas', '', ''], { b: true, s: true }));
    for (const [t, v] of lista(V)) F.push(fila([t ? `Tarifa ${pyG(t)} %` : 'Exentas / excluidas (0 %)', v[0], v[1]], { n: 1 }));
    const sv = [suma([...V.values()].map((v) => v[0])), suma([...V.values()].map((v) => v[1]))];
    F.push(fila(['Total IVA generado', sv[0], sv[1]], { b: true }));
    F.push(fila(['IVA descontable en compras', '', ''], { b: true, s: true }));
    for (const [t, v] of lista(C)) F.push(fila([t ? `Tarifa ${pyG(t)} %` : 'Exentas / excluidas (0 %)', v[0], v[1]], { n: 1 }));
    const sc = [suma([...C.values()].map((v) => v[0])), suma([...C.values()].map((v) => v[1]))];
    F.push(fila(['Total IVA descontable', sc[0], sc[1]], { b: true }));
    F.push(fila(['IVA a pagar (o saldo a favor si es negativo) según documentos', '', sv[1] - sc[1]], { b: true, t: true }));
    const mv = await saldosCta(eid, a.desde, a.hasta);
    const cont = suma([...mv].filter(([c]) => c.startsWith('2408')).map(([, v]) => v[1] - v[0]));
    F.push(fila(['Movimiento neto de la cuenta 2408 en contabilidad', '', cont], { n: 1 }));
    return { columnas: [col('Concepto'), col('Base', 'dinero'), col('IVA', 'dinero')], filas: F, total: null,
      notas: ['Sirve de apoyo para la declaración de IVA (formulario 300). Las dos cifras de abajo deberían coincidir si todos los asientos están completos.'] };
  };
  async function ret(eid: number, a: Args, prefijos: string[], lado: 'C' | 'D', quien: string) {
    const nom = await nombres(eid);
    const ter = await terceros(eid);
    const G = new Map<string, Map<number | null, number>>();
    for (const r of await movs(eid, a.desde, a.hasta)) {
      if (!prefijos.some((p) => r.cuenta.startsWith(p))) continue;
      const v = lado === 'C' ? f_(r.c) - f_(r.d) : f_(r.d) - f_(r.c);
      if (!G.has(r.cuenta)) G.set(r.cuenta, new Map());
      const g = G.get(r.cuenta)!;
      g.set(r.tercero_id ?? null, (g.get(r.tercero_id ?? null) ?? 0) + v);
    }
    const F: Row[] = [];
    let T = 0;
    for (const c of [...G.keys()].sort((p, q) => cmp([p], [q]))) {
      const sub = suma([...G.get(c)!.values()]);
      if (Math.abs(sub) < 0.5) continue;
      F.push(fila([`${c} ${nom(c)}`, '', sub], { b: true, s: true }));
      for (const [t, v] of [...G.get(c)!].sort((p, q) => q[1] - p[1])) {
        if (Math.abs(v) >= 0.5) {
          const x = t !== null ? ter.get(t) : undefined;
          F.push(fila([x ? x.nombre : 'Sin tercero', x ? x.doc || '' : '', v], { n: 1 }));
        }
      }
      T += sub;
    }
    return { columnas: [col(quien), col('NIT / CC'), col('Valor', 'dinero')], filas: F, total: ['Total', '', T] } as Row;
  }
  R.retenciones_practicadas = async (eid, a) => {
    const r = await ret(eid, a, ['2365', '2367', '2368'], 'C', 'Concepto / tercero retenido');
    r.notas = ['Valor neto retenido en el periodo (créditos menos débitos). Es lo que se lleva al formulario 350 de retenciones en la fuente.'];
    return r;
  };
  R.retenciones_a_favor = async (eid, a) => {
    const r = await ret(eid, a, ['1355'], 'D', 'Concepto / quien retuvo');
    r.notas = ['Retenciones y anticipos que los clientes le descontaron a la empresa: se restan del impuesto a cargo.'];
    return r;
  };
  R.auxiliar_impuestos = async (eid, a) => {
    const r = await auxiliar(eid, { ...a, cuenta: '' }, 'cuenta');
    const F: Row[] = [];
    let dentro = false;
    for (const f of r.filas as Row[]) {
      if (f.s) dentro = /^(2408|2365|2367|2368|1355|2404|2412)/.test(String(f.c[0]));
      if (dentro) F.push(f);
    }
    r.filas = F;
    return r;
  };
  R.estado_cuenta = async (eid, a) => {
    const ter = await terceros(eid);
    const tid = a.tercero ? pyInt(a.tercero) : 0;
    if (Number.isNaN(tid)) throw new Error('invalid literal for int()');
    if (!tid) return { columnas: [col('Aviso')], filas: [fila(['Escoja un cliente o proveedor en «Tercero» para ver su estado de cuenta.'])], total: null, pide: 'tercero' };
    const t = ter.get(tid);
    if (!t) return { columnas: [col('Aviso')], filas: [fila(['Ese tercero no está en este libro.'])], total: null, pide: 'tercero' };
    const F: Row[] = [];
    let cxc = 0, cxp = 0;
    const TIPOS = ['FV', 'POS', 'FC', 'NCV', 'NCC', 'NDV', 'NDC', 'DS', 'AF', 'VA'];
    for (const d of await db.all("SELECT * FROM documentos WHERE empresa_id=? AND estado='activo' AND tercero_id=? AND fecha<=? ORDER BY fecha, id", eid, tid, a.hasta)) {
      if (!(TIPOS.includes(d.tipo) || d.aplica_a)) continue;
      let abono = 0;
      let lado: string;
      if (CXC.includes(d.tipo) && d.forma === 'credito') {
        cxc += f_(d.total) - f_(d.retencion);
        lado = 'Por cobrar';
      } else if (CXP.includes(d.tipo) && d.forma === 'credito') {
        cxp += f_(d.total) - f_(d.retencion);
        lado = 'Por pagar';
      } else if (d.aplica_a) {
        const f = await db.get('SELECT tipo FROM documentos WHERE id=?', d.aplica_a);
        abono = f_(d.total);
        if (f && CXP.includes(f.tipo)) {
          cxp -= abono;
          lado = 'Por pagar';
        } else {
          cxc -= abono;
          lado = 'Por cobrar';
        }
      } else lado = 'Contado';
      if (d.fecha < a.desde) continue;
      F.push(fila([d.fecha, d.numero, lado, d.observaciones || d.referencia || '', !d.aplica_a ? f_(d.total) : '', abono || '',
        lado === 'Por cobrar' ? cxc : lado === 'Por pagar' ? cxp : ''], { h: `doc/${d.id}` }));
    }
    return { columnas: [col('Fecha', 'fecha'), col('Documento'), col('Tipo'), col('Detalle'), col('Valor', 'dinero'), col('Abono', 'dinero'), col('Saldo', 'dinero')],
      filas: F, total: null,
      subtitulo: `${t.nombre}${t.doc ? ' · ' + t.doc : ''} · Por cobrar: ${miles(cxc)} · Por pagar: ${miles(cxp)}`.replace(/,/g, '.') };
  };

  // ------------------------------------------------------------ rutas
  const lista = () => Object.entries(REPORTES).filter(([, v]) => A2 || !v[4]).map(([k, v]) => ({ clave: k, cat: v[0], titulo: v[1], desc: v[2], modo: v[3] }));

  async function calcular(c: Ctx, clave: string): Promise<[Row, Row] | [null, null]> {
    if (!(clave in REPORTES) || (REPORTES[clave][4] && !A2)) return [null, null];
    const e = await A.empresaActual(c);
    const args: Args = {};
    for (const k of ['desde', 'hasta', 'nivel', 'cuenta', 'tercero', 'uso']) args[k] = (c.args.get(k) || '').trim();
    const [cat, tit, desc, modo] = REPORTES[clave];
    if (!/^\d{4}-\d{2}-\d{2}$/.test(args.hasta)) args.hasta = hoy();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(args.desde)) args.desde = modo !== 'periodo' ? '0000-01-01' : args.hasta.slice(0, 8) + '01';
    if (modo !== 'periodo') args.desde = '0000-01-01';
    const r = await R[clave](e.id, args);
    Object.assign(r, { clave, titulo: tit, desc, modo, categoria: cat, desde: args.desde, hasta: args.hasta,
      empresa: { nombre: e.nombre, nit: e.nit || '' }, generado: ahora().slice(0, 16) });
    return [r, e];
  }

  app.get('/api/puc', async (c) => {
    await A.login(c);
    return json(PUC_LISTA, 200, { 'Cache-Control': 'private, max-age=86400' });
  }, 'api_puc_completo');

  app.get('/api/reportes', async (c) => {
    await A.login(c);
    const e = await A.empresaActual(c);
    const ters = await db.all('SELECT id,nombre,doc,tipo FROM terceros WHERE empresa_id=? ORDER BY nombre', e.id);
    return json({ reportes: lista(), categorias: CATEGORIAS, terceros: ters });
  }, 'api_reportes_lista');

  app.get('/api/reportes/<clave>', async (c) => {
    await A.login(c);
    const [r] = await calcular(c, c.params.clave);
    if (r === null) return error('Ese reporte no existe', 404);
    return json(r);
  }, 'api_reporte');

  app.get('/api/reportes/<clave>/excel', async (c) => {
    await A.login(c);
    const [r] = await calcular(c, c.params.clave);
    if (r === null) return error('Ese reporte no existe', 404);
    const cols = r.columnas as { t: string; tipo: string }[];
    const per = r.modo !== 'sin' ? (r.modo !== 'periodo' ? `Con corte a ${r.hasta}` : `Del ${r.desde} al ${r.hasta}`) : `Generado el ${r.generado}`;
    const filas: Celda[][] = [['#' + r.empresa.nombre], [r.empresa.nit ? `NIT ${r.empresa.nit}` : ''], ['#' + r.titulo], [per]];
    if (r.subtitulo) filas.push([r.subtitulo]);
    filas.push([], ['#' + cols[0].t, ...cols.slice(1).map((k) => k.t)]);
    const val = (v: unknown, tipo: string): Celda => {
      if (v === null || v === undefined || v === '') return null;
      const r2 = (x: number) => {
        const r = pyRound(x, 2);
        return r === 0 && (x < 0 || Object.is(x, -0)) ? -0 : r; // round(-0.0, 2) de Python sigue siendo -0.0
      };
      if (tipo === 'dinero') return new Flotante(r2(Number(v)));
      if ((tipo === 'numero' || tipo === 'pct') && typeof v === 'number') {
        if (tipo === 'pct') return new Flotante(r2(v));
        return Number.isInteger(v) ? v : new Flotante(v);
      }
      if (typeof v === 'number') return Number.isInteger(v) ? v : new Flotante(v);
      return v as Celda;
    };
    for (const f of r.filas as Row[]) {
      const cc = [...f.c, ...Array(Math.max(0, cols.length - f.c.length)).fill('')];
      const sangria = '   '.repeat(Math.trunc(Number(f.n || 0)));
      const fx: Celda[] = cols.map((k, i) => {
        let x = val(cc[i], k.tipo);
        if (i < 2 && typeof x === 'string' && k.tipo === 'texto' && sangria && (i === 1 || cols[0].tipo !== 'texto' || !String(cc[0]))) x = sangria + x;
        return x;
      });
      if (f.s || (f.b && f.t)) {
        const p = fx[0];
        fx[0] = '#' + (p === null || p === undefined ? '' : p instanceof Flotante ? String(p.v) : String(p));
      }
      filas.push(fx);
    }
    if (r.total) filas.push(['#' + String(r.total[0] || ''), ...(r.total as unknown[]).slice(1, cols.length).map((v, i) => val(v, cols[i + 1].tipo))]);
    for (const n of (r.notas as string[]) || []) filas.push([], [n]);
    const anchos = cols.map((k, i) => {
      const largos = (r.filas as Row[]).slice(0, 400).filter((f) => i < f.c.length && f.c[i] !== null && f.c[i] !== undefined && f.c[i] !== '')
        .map((f) => (typeof f.c[i] === 'number' && k.tipo === 'dinero' ? String(f.c[i]) : String(f.c[i])).length);
      const largo = Math.max(k.t.length, ...largos, 0);
      return k.tipo === 'dinero' ? 17 : Math.min(Math.max(12, largo + 2), k.tipo === 'texto' ? 60 : 14);
    });
    const datos = escribirExcel([[String(r.titulo).slice(0, 31), filas, anchos]]);
    const nombre = `${r.titulo}_${r.modo !== 'periodo' ? r.hasta : r.desde + '_a_' + r.hasta}`.replace(/[^A-Za-z0-9_-]+/g, '_');
    return new Response(new Uint8Array(datos), { headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': `attachment; filename="${nombre}.xlsx"`,
    } });
  }, 'api_reporte_excel');

  return { REPORTES, calcularReporte: calcular };
}


/**
 * extracto_archivo.py (v3.3): subir el extracto del banco desde un archivo (Excel, CSV o PDF) dentro de Conciliación
 * bancaria. El navegador lee el archivo y manda los renglones; aquí se arma (saldo anterior, movimientos, saldo final)
 * y queda guardado para ESA cuenta y ese mes.
 *   POST /api/extracto_subir/leer   renglones del archivo -> extracto armado (no guarda)
 *   GET  /api/extracto_subir        ¿esa cuenta tiene extracto del mes? ¿lo subió el mismo libro?
 *   PUT  /api/extracto_subir        guardar el extracto de esa cuenta y mes
 * Los números que llegan del navegador: un entero de JS es int en Python y uno con decimales, float (así los manda
 * JSON.stringify), y así se tratan aquí.
 */
import { randomBytes } from 'node:crypto';
import { db, intentar, type Row } from '@/lib/server/db';
import { pyBool, pyDumps, pyFloatRepr, pyRound } from '@/lib/server/py';
import { abort, json } from '@/lib/server/taller-app';
import { ahora, hoy, pesos, type Activos } from './base';

type Celda = unknown;
const MESES: Record<string, number> = { ene: 1, feb: 2, mar: 3, abr: 4, may: 5, jun: 6, jul: 7, ago: 8, sep: 9, set: 9, oct: 10, nov: 11, dic: 12, jan: 1, apr: 4, aug: 8, dec: 12 };
const BANCOS = ['bancolombia', 'davivienda', 'bbva', 'banco de bogota', 'banco de occidente', 'banco popular', 'banco agrario', 'av villas',
  'banco caja social', 'colpatria', 'scotiabank', 'itau', 'gnb sudameris', 'banco falabella', 'nequi', 'bancoomeva', 'banco w', 'pichincha'];

const esFloat = (v: unknown): v is number => typeof v === 'number' && !Number.isInteger(v);
/** str(v) de Python para lo que manda el navegador. */
function pstr(v: unknown): string {
  if (v === null || v === undefined) return 'None';
  if (v === true) return 'True';
  if (v === false) return 'False';
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : pyFloatRepr(v);
  return String(v);
}
/** str(s or "") sin tildes y en minúscula. */
export const sinTildes = (s: unknown) => (s ? pstr(s) : '').normalize('NFD').replace(/\p{Mn}/gu, '').toLowerCase();
const strip = (s: string, chars = ' \t\n\r\x0b\x0c') => {
  let a = 0, b = s.length;
  while (a < b && chars.includes(s[a])) a++;
  while (b > a && chars.includes(s[b - 1])) b--;
  return s.slice(a, b);
};
const strip0 = (s: string) => s.replace(/^\s+|\s+$/g, '');
const r2 = (x: number) => pyRound(x, 2);
const pslice = (s: string, n: number) => Array.from(s).slice(0, n).join('');
/** .title() de Python. */
function titulo(s: string) {
  let out = '', prev = false;
  for (const ch of s) {
    const letra = ch.toLowerCase() !== ch.toUpperCase();
    out += letra ? (prev ? ch.toLowerCase() : ch.toUpperCase()) : ch;
    prev = letra;
  }
  return out;
}

// ---------------------------------------------------------------- leer números y fechas
const RE_DINERO = /^\(?-?\s*\$?\s*-?\s*\d[\d.,\s]*\)?-?$/;

/** Valor en pesos de una celda, o null. estricto: el texto debe tener separador, decimales o signo (no confundir un cheque). */
export function dinero(v: Celda, estricto = false): number | null {
  if (typeof v === 'boolean' || v === null || v === undefined) return null;
  if (typeof v === 'number') return r2(v);
  const s = strip0(pstr(v)).replace(/\u00a0/g, ' ');
  if (!s || !RE_DINERO.test(s)) return null;
  const neg = (s.startsWith('(') && s.endsWith(')')) || s.includes('-');
  let t = s.replace(/[^\d.,]/g, '');
  if (!t || !/\d/.test(t)) return null;
  if (estricto && !/[.,]/.test(t) && !neg && !s.includes('$')) return null;
  if (t.includes('.') && t.includes(',')) {
    const dec = t.lastIndexOf('.') > t.lastIndexOf(',') ? '.' : ',';
    const mil = dec === '.' ? ',' : '.';
    t = t.split(mil).join('').split(dec).join('.');
  } else if (t.includes(',') || t.includes('.')) {
    const sep = t.includes(',') ? ',' : '.';
    const partes = t.split(sep);
    t = partes.length > 2 || partes[partes.length - 1].length === 3 ? partes.join('') : partes.join('.');
  }
  if (!/^(\d+\.?\d*|\.\d+)$/.test(t)) return null;
  const n = Number(t);
  return r2(neg ? -n : n);
}

/** [año, mes, día] de una celda o null. */
export function fechaCelda(v: Celda, anio: number | null, ordenMd = false): [number, number, number] | null {
  if (v === null || v === undefined) return null;
  if (typeof v === 'number') {
    if (v > 30000 && v < 80000) { // número de serie de Excel
      const d = new Date(Date.UTC(1899, 11, 30) + Math.trunc(v) * 86400000);
      return [d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()];
    }
    return null;
  }
  const s = strip0(sinTildes(v));
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(s);
  if (m) return [+m[1], +m[2], +m[3]];
  m = /^(\d{1,2})[-/.](\d{1,2})(?:[-/.](\d{2,4}))?(?:\s|$|t)/.exec(s + ' ');
  if (m) {
    const a = +m[1], b = +m[2];
    let y = m[3] ? +m[3] : anio;
    if (y && y < 100) y += 2000;
    let [d, mes] = ordenMd ? [b, a] : [a, b];
    if (mes > 12 && d <= 12) [d, mes] = [mes, d];
    if (mes >= 1 && mes <= 12 && d >= 1 && d <= 31 && y) return [y, mes, d];
    return null;
  }
  m = /^(\d{1,2})[\s/-]*([a-z]{3})[a-z]*\.?(?:[\s/-]*(\d{2,4}))?$/.exec(s);
  if (m && m[2] in MESES) {
    let y = m[3] ? +m[3] : anio;
    if (y && y < 100) y += 2000;
    return y ? [y, MESES[m[2]], +m[1]] : null;
  }
  return null;
}

// ---------------------------------------------------------------- armar el extracto
const CLAVES_COL: Record<string, string[]> = {
  fecha: ['fecha', 'date', 'dia'],
  deb: ['debito', 'debitos', 'cargo', 'cargos', 'retiro', 'retiros', 'salida', 'salidas', 'egreso', 'egresos', 'debe', 'debit', 'debits', 'withdrawal', 'withdrawals'],
  cred: ['credito', 'creditos', 'abono', 'abonos', 'deposito', 'depositos', 'consignacion', 'consignaciones', 'entrada', 'entradas', 'ingreso', 'ingresos', 'haber', 'credit', 'credits', 'deposit', 'deposits'],
  valor: ['valor', 'monto', 'importe', 'movimiento', 'cantidad', 'amount'],
  saldo: ['saldo', 'balance'],
  doc: ['dcto', 'documento', 'doc', 'referencia', 'ref', 'cheque', 'numero', 'comprobante'],
  desc: ['descripcion', 'description', 'concepto', 'detalle', 'transaccion', 'movimiento', 'operacion', 'glosa'],
  suc: ['sucursal', 'oficina', 'canal'],
};
const CARGO_TXT = /pago de cheque|cheque pagado|cobro|comision|cuota|gmf|4x1000|4 x 1000|impto|impuesto|nota debito|retiro|cargo|iva|debito automatico|pago /i;
const ABONO_TXT = /consignacion|deposito|abono|transf recib|transferencia recibida|nota credito|interes|recaudo|recibid/i;

const texto = (c: Celda) => (c === null || c === undefined ? '' : esFloat(c) ? c.toFixed(2) : strip0(pstr(c)));

type Cols = Record<string, number>;
function mapaColumnas(fila: Celda[]): Cols | null {
  const m: Cols = {};
  fila.forEach((c, i) => {
    const t = strip(sinTildes(c), ' .:');
    if (!t || t.length > 40) return;
    const pal = t.match(/[a-z0-9]+/g) || [];
    for (const k of ['fecha', 'saldo', 'deb', 'cred', 'doc', 'suc', 'desc', 'valor']) {
      if (k in m) continue;
      if (pal.some((p) => CLAVES_COL[k].includes(p)) || (k === 'deb' && /debit|retir|cargo/.test(t)) || (k === 'cred' && /credit|abono|deposit/.test(t))) {
        if (k === 'saldo' && (t.includes('anterior') || t.includes('inicial'))) continue;
        if (k === 'valor' && 'deb' in m && 'cred' in m) continue;
        m[k] = i;
        break;
      }
    }
  });
  return 'fecha' in m && (('deb' in m && 'cred' in m) || 'valor' in m || 'saldo' in m) ? m : null;
}

function columnasAlineadas(filas: Celda[][], cols: Cols, anio: number, ordenMd: boolean) {
  let n = 0, bien = 0;
  for (const r of filas) {
    if (!r.length || cols.fecha >= r.length || !fechaCelda(r[cols.fecha], anio, ordenMd)) continue;
    n++;
    const vals = ['deb', 'cred', 'valor', 'saldo'].map((k) => (cols[k] !== undefined && cols[k] < r.length ? r[cols[k]] : null));
    if (vals.some((v) => v !== null && v !== undefined && v !== '' && dinero(v) !== null)) bien++;
  }
  return n === 0 || bien >= 0.7 * n;
}

const hexAzar = () => 'x' + randomBytes(4).toString('hex');
const filaDe = (r: unknown): Celda[] => (Array.isArray(r) ? [...r] : typeof r === 'string' ? Array.from(r) : r && typeof r === 'object' ? Object.keys(r) : []);
const truthy = (r: unknown) => !!r && !(Array.isArray(r) && !r.length) && !(typeof r === 'object' && !Array.isArray(r) && !Object.keys(r as object).length);

/** renglones: lista de listas (celdas). Devuelve el extracto armado y avisos. */
export function leerExtracto(renglones: unknown[], nombre = '', esPdf = false) {
  const filasIn: Celda[][] = (renglones || []).filter(truthy).map(filaDe);
  const txtTodo = filasIn.slice(0, 60).map((r) => r.map(texto).join(' ')).join('\n');
  const avisos: string[] = [];

  // año y mes de referencia (DESDE/HASTA, fecha de corte o cualquier fecha completa del encabezado)
  let anio: number | null = null;
  for (const r of filasIn.slice(0, 40)) {
    for (const c of r) {
      const f = fechaCelda(c, null);
      if (f && f[0] && f[0] > 2000 && f[0] < 2100) {
        anio = f[0];
        break;
      }
    }
    if (anio) break;
  }
  const mh = /hasta\W*(\d{4})[-/.](\d{1,2})|hasta\W*\d{1,2}[-/.](\d{1,2})[-/.](\d{4})/.exec(sinTildes(txtTodo));
  let periodoRef: string | null = null;
  if (mh) {
    periodoRef = mh[1] ? `${mh[1]}-${String(+mh[2]).padStart(2, '0')}` : `${mh[4]}-${String(+mh[3]).padStart(2, '0')}`;
    anio = +periodoRef.slice(0, 4);
  }
  if (!anio) {
    const m = /(20\d\d)/.exec(nombre || '');
    anio = m ? +m[1] : +hoy().slice(0, 4);
  }

  // ¿las fechas vienen mes/día (formato de EE. UU.)?
  let ordenMd = false;
  for (const r of filasIn) {
    if (r.length && typeof r[0] === 'string') {
      const m = /^\s*(\d{1,2})[/-](\d{1,2})/.exec(r[0]);
      if (m && +m[2] > 12) {
        ordenMd = true;
        break;
      }
    }
  }

  // datos de la cuenta
  let banco = '', numero = '', tipo = '';
  for (const r of filasIn.slice(0, 25)) {
    r.forEach((c, i) => {
      const t = texto(c);
      const st = sinTildes(t);
      if (!banco) {
        const mb = /\bbanco\s+(?!de\s+la\s+republica)[a-z0-9 ]{3,30}/.exec(st);
        if (mb && !st.slice(0, mb.index + 6).includes('bancos')) {
          banco = titulo(strip0(t.slice(mb.index, mb.index + mb[0].length).replace(/\s{2,}.*$/, '')));
        } else {
          for (const b of BANCOS) {
            if (new RegExp('\\b' + b + '\\b').test(st)) {
              banco = titulo(b).replace('Bbva', 'BBVA');
              break;
            }
          }
        }
      }
      if (!numero && /numero|n[o°º]\.?\s*(de\s*)?cuenta|cuenta\s*n|nro|\bno\.?\s*$|\bno\.\s*\d|account/.test(st)) {
        const mn = /(\d[\d -]{4,}\d)/.exec(t);
        if (mn && !fechaCelda(mn[1], anio)) numero = strip0(mn[1]);
        else {
          for (const c2 of r.slice(i + 1, i + 3)) {
            const m2 = /^\s*(\d[\d -]{4,}\d)\s*$/.exec(texto(c2));
            if (m2) {
              numero = strip0(m2[1]);
              break;
            }
          }
        }
      }
      if (!tipo) {
        if (st.includes('corriente')) tipo = 'Corriente';
        else if (st.includes('ahorro')) tipo = 'Ahorros';
      }
    });
  }

  // saldo anterior y saldo final escritos en el extracto
  const valorTras = (r: Celda[], i: number, label: string): number | null => {
    const resto = sinTildes(texto(r[i])).replace(new RegExp('.*?' + label), '');
    const v = /\d/.test(resto) ? dinero(strip(resto.split('$').join(''), ' :'), false) : null;
    if (v !== null) return v;
    for (const c2 of r.slice(i + 1, i + 4)) {
      if (['$', ''].includes(texto(c2))) continue;
      return dinero(c2);
    }
    return null;
  };
  let saldoAnt: number | null = null, saldoFin: number | null = null;
  for (const r of filasIn) {
    r.forEach((c, i) => {
      const st = sinTildes(texto(c));
      if (saldoAnt === null && /saldo\s+(anterior|inicial)/.test(st)) saldoAnt = valorTras(r, i, 'saldo\\s+(anterior|inicial)');
      else if (saldoFin === null && /saldo\s+(actual|final|nuevo|a la fecha|al corte)|nuevo saldo/.test(st)) {
        saldoFin = valorTras(r, i, '(saldo\\s+(actual|final|nuevo|a la fecha|al corte)|nuevo saldo)');
      }
    });
  }

  // encabezado de columnas (Excel/CSV). En el PDF las columnas no coinciden: se lee renglón por renglón.
  let cols: Cols | null = null, ini = 0;
  for (let k = 0; k < Math.min(80, filasIn.length); k++) {
    const m = mapaColumnas(filasIn[k]);
    if (m) {
      cols = m;
      ini = k + 1;
      break;
    }
  }
  if (cols && (esPdf || !columnasAlineadas(filasIn.slice(ini), cols, anio, ordenMd))) cols = null;

  type Mov = { fecha: string; desc: string; deb: number; cred: number; saldo: number | null };
  const movs: Mov[] = [];
  for (const r of filasIn.slice(ini)) {
    if (!r.length) continue;
    // la fecha: en su columna, o la primera celda con algo
    let fi: number;
    if (cols && cols.fecha < r.length) fi = cols.fecha;
    else fi = r.findIndex((c) => texto(c));
    const fc = fi >= 0 ? r[fi] : null;
    const f = fechaCelda(fc, anio, ordenMd);
    if (!f) continue;
    const linea = sinTildes(r.map(texto).join(' '));
    if (/saldo\s+(anterior|inicial)/.test(linea)) {
      if (saldoAnt === null) {
        const nums = r.filter((c, j) => j !== fi && dinero(c) !== null).map((c) => dinero(c)!);
        if (nums.length) saldoAnt = nums[nums.length - 1];
      }
      continue;
    }
    if (/^\W*(total|saldo\s+(final|actual))/.test(strip0(linea.replace(sinTildes(texto(fc)), '')))) continue;
    let deb = 0, cred = 0, saldo: number | null = null;
    let partes: string[] = [];
    if (cols) {
      const C = cols;
      const col = (k: string) => (C[k] !== undefined && C[k] < r.length ? r[C[k]] : null);
      if ('deb' in C && 'cred' in C) {
        deb = Math.abs(dinero(col('deb')) || 0);
        cred = Math.abs(dinero(col('cred')) || 0);
        if (!deb && !cred && 'valor' in C) {
          const v = dinero(col('valor')) || 0;
          [deb, cred] = v < 0 ? [-v, 0] : [0, v];
        }
      } else if ('valor' in C) {
        const v = dinero(col('valor')) || 0;
        [deb, cred] = v < 0 ? [-v, 0] : [0, v];
        [deb, cred] = [Math.abs(deb), Math.abs(cred)];
      }
      saldo = 'saldo' in C ? dinero(col('saldo')) : null;
      const usados = new Set(Object.keys(C).filter((k) => ['fecha', 'deb', 'cred', 'valor', 'saldo'].includes(k)).map((k) => C[k]));
      r.forEach((c, i) => {
        if (usados.has(i) || !texto(c)) return;
        partes.push(esFloat(c) ? String(Math.trunc(c)) : texto(c));
      });
    } else {
      const plata: number[] = [], sobra: string[] = [];
      let vioFecha = false;
      r.forEach((c, j) => {
        if (j === fi && !vioFecha) {
          vioFecha = true;
          return;
        }
        const t = texto(c);
        if (!t || t === '$') return;
        const v = dinero(c, true);
        if (v !== null) plata.push(v);
        else sobra.push(t);
      });
      if (!plata.length) continue;
      let v: number;
      if (plata.length >= 2) {
        saldo = plata[plata.length - 1];
        v = plata.slice(0, -1).find((x) => x) ?? 0;
      } else v = plata[0];
      [deb, cred] = v < 0 ? [Math.abs(v), 0] : [0, v];
      partes = sobra;
    }
    const desc = strip0(partes.join(' ').replace(/\s+/g, ' '));
    if (!deb && !cred) continue;
    movs.push({ fecha: `${String(f[0]).padStart(4, '0')}-${String(f[1]).padStart(2, '0')}-${String(f[2]).padStart(2, '0')}`, desc: pslice(desc, 90), deb: r2(deb), cred: r2(cred), saldo });
  }

  // el signo: si hay columna de saldo, manda el saldo; si no, el signo del valor o la palabra (cheque, cuota, consignación...)
  const haySaldo = movs.filter((x) => x.saldo !== null).length >= Math.max(1, Math.floor(movs.length / 2));
  if (movs.length && haySaldo) {
    let prev: number | null = saldoAnt;
    if (prev === null && movs[0].saldo !== null) {
      const m0 = movs[0];
      const v = m0.deb || m0.cred;
      const resta = !m0.deb ? CARGO_TXT.test(sinTildes(m0.desc)) && !ABONO_TXT.test(sinTildes(m0.desc)) : true;
      prev = r2(resta ? m0.saldo! + v : m0.saldo! - v);
      saldoAnt = prev;
      avisos.push('El saldo anterior no venía escrito: se calculó con el primer movimiento.');
    }
    for (const x of movs) {
      const v = x.deb || x.cred;
      if (x.saldo !== null && prev !== null) {
        const d = r2(x.saldo - prev);
        if (Math.abs(Math.abs(d) - v) < 0.6) [x.deb, x.cred] = d < 0 ? [v, 0] : [0, v];
        prev = x.saldo;
      } else if (prev !== null) prev = r2(prev + x.cred - x.deb);
    }
  } else if (movs.length && movs.every((x) => x.cred && !x.deb)) {
    // todo vino positivo y sin saldo: se separa por la palabra
    for (const x of movs) {
      if (CARGO_TXT.test(sinTildes(x.desc)) && !ABONO_TXT.test(sinTildes(x.desc))) [x.deb, x.cred] = [x.cred, 0];
    }
    avisos.push('Los valores no traían signo: los cargos se reconocieron por la descripción. Revíselos.');
  }

  if (saldoAnt === null) {
    saldoAnt = 0;
    avisos.push('No se encontró el saldo anterior. Escríbalo.');
  }
  const calc = r2(saldoAnt + movs.reduce((s, x) => s + (x.cred - x.deb), 0));
  if (saldoFin === null && movs.length && movs[movs.length - 1].saldo !== null) saldoFin = movs[movs.length - 1].saldo;
  if (!movs.length) avisos.push('No se encontraron movimientos. Revise que el archivo tenga una columna de fecha y otra de valor.');

  // mes del extracto: el de HASTA o el que más se repite en los movimientos
  const cuentaMes = new Map<string, number>();
  for (const x of movs) cuentaMes.set(x.fecha.slice(0, 7), (cuentaMes.get(x.fecha.slice(0, 7)) ?? 0) + 1);
  let mejor: string | null = null;
  for (const [k, n] of cuentaMes) if (mejor === null || n > cuentaMes.get(mejor)!) mejor = k;
  const periodo = periodoRef || mejor || hoy().slice(0, 7);

  const filas = movs.map((x) => ({ id: hexAzar(), fecha: x.fecha, desc: x.desc, deb: pyRound(x.deb), cred: pyRound(x.cred), error: false }));
  const sf = saldoFin as number | null;
  return { banco, numero, tipo, periodo, saldo_inicial: pyRound(saldoAnt), saldo_final_leido: sf === null ? null : pyRound(sf), saldo_final_calc: pyRound(calc),
    cuadra: sf !== null && Math.abs(pyRound(calc) - pyRound(sf)) < 1, filas, avisos };
}

// ---------------------------------------------------------------- instalar en la app
export function rutasExtractoArchivo(A: Activos) {
  const { app } = A;
  const n = (v: unknown) => Number(v || 0);

  /** El aprendiz que sube el extracto toma las marcas «¿Error del banco?» que puso el instructor al subir ese mismo extracto. */
  async function erroresDelInstructor(x: Row) {
    await intentar(async () => {
      const u = x.subido_por ? await db.get('SELECT role FROM users WHERE id=?', x.subido_por) : null;
      if (!x.subido_por || (u && u.role === 'instructor')) return;
      const g0r = await db.get('SELECT e.grupo_id FROM bancos b JOIN empresas e ON e.id=b.empresa_id WHERE b.id=?', x.banco_id);
      const g0 = g0r ? g0r.grupo_id : null;
      let refs = await db.all(`SELECT x.filas, COALESCE(e.grupo_id, e.id) grupo_id FROM extractos x JOIN users u ON u.id=x.subido_por JOIN bancos b ON b.id=x.banco_id
        JOIN empresas e ON e.id=b.empresa_id WHERE x.periodo=? AND u.role='instructor' AND x.banco_id<>? ORDER BY x.id`, x.periodo, x.banco_id);
      if (refs.some((r) => r.grupo_id === g0)) refs = refs.filter((r) => r.grupo_id === g0);
      const clave = (f: Row) => `${String(f.fecha || '').slice(0, 10)}|${pyRound(n(f.deb))}|${pyRound(n(f.cred))}`;
      const marcas = new Set<string>();
      for (const r of refs) for (const f of JSON.parse(r.filas || '[]') as Row[]) if (f.error) marcas.add(clave(f));
      for (const f of x.filas as Row[]) if (marcas.has(clave(f))) f.error = true;
    }, undefined);
    return x;
  }

  const extractoAntes = A.extracto;
  A.extracto = async (bid: number, periodo: string, crear = false) => {
    const propio = await intentar(async () => {
      if (bid && (await A.bancoExt(bid)) !== bid) {
        const x = await db.get('SELECT * FROM extractos WHERE banco_id=? AND periodo=?', bid, periodo);
        if (x) return erroresDelInstructor({ ...x, filas: JSON.parse(x.filas || '[]') });
      }
      return null;
    }, null);
    if (propio) return propio;
    let x = await extractoAntes(bid, periodo, crear);
    if (x && x.id && x.subido_por) x = await erroresDelInstructor(x);
    return x;
  };

  app.post('/api/extracto_subir/leer', async (c) => {
    await A.login(c);
    const d = (await c.json<Row>()) || {};
    const r = d.renglones;
    if (!Array.isArray(r) || !r.length) abort(400, 'El archivo llegó vacío');
    return json(leerExtracto(r.slice(0, 5000), d.nombre ? pstr(d.nombre) : '', pyBool(d.pdf)));
  }, 'es_leer');

  app.get('/api/extracto_subir', async (c) => {
    const u = await A.login(c);
    const e = await A.empresaActual(c);
    const bid = parseInt(c.args.get('banco_id') || '0', 10) || 0;
    await A.bancoDe(e.id, bid);
    const p = A.periodoOk(c.args.get('periodo'));
    const x = await A.extracto(bid, p);
    const visible = !!(x && (x.publicado || u.role === 'instructor'));
    const propio = !!(x && x.banco_id === bid && x.subido_por);
    const k = await db.get('SELECT estado FROM conciliaciones WHERE banco_id=? AND periodo=?', bid, p);
    return json({ hay: visible, propio, archivo: propio ? (x || {}).archivo ?? null : null,
      puede_cambiar: !visible || (propio && !(k && k.estado === 'cerrada')) });
  }, 'es_estado');

  app.put('/api/extracto_subir', async (c) => {
    const u = await A.login(c);
    const e = await A.empresaActual(c);
    A.exige(c, 'conciliacion');
    const d = (await c.json<Row>()) || {};
    const bid = Math.trunc(Number(d.banco_id || 0)) || 0;
    await A.bancoDe(e.id, bid);
    const p = A.periodoOk(d.periodo);
    const x = await A.extracto(bid, p);
    const instr = u.role === 'instructor';
    if (x && !(x.banco_id === bid && x.subido_por) && (x.publicado || instr) && !instr) abort(400, 'Esta cuenta ya tiene el extracto de ese mes');
    const k = await db.get('SELECT estado FROM conciliaciones WHERE banco_id=? AND periodo=?', bid, p);
    if (k && k.estado === 'cerrada' && !instr) abort(400, 'Esta conciliación ya está cerrada');
    const filas: Row[] = [];
    for (const f of (d.filas || []) as Row[]) {
      const deb = pesos(f.deb), cred = pesos(f.cred);
      if (!deb && !cred) continue;
      let fid = f.id ? pstr(f.id) : '';
      if (!/^x[0-9a-z]+$/.test(fid)) fid = hexAzar();
      filas.push({ id: fid, fecha: String(f.fecha || '').slice(0, 10), desc: pslice(strip0(String(f.desc || '')), 90), deb, cred, error: !!f.error });
    }
    if (!filas.length) abort(400, 'El extracto no tiene movimientos');
    filas.sort((a, b) => (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : 0));
    await db.run(`INSERT INTO extractos(empresa_id,banco_id,periodo,saldo_inicial,filas,publicado,actualizado,subido_por,archivo) VALUES(?,?,?,?,?,1,?,?,?)
      ON CONFLICT(banco_id,periodo) DO UPDATE SET saldo_inicial=excluded.saldo_inicial, filas=excluded.filas, publicado=1,
      actualizado=excluded.actualizado, subido_por=excluded.subido_por, archivo=excluded.archivo`,
    e.id, bid, p, pesos(d.saldo_inicial), pyDumps(filas), ahora(), u.id, pslice(String(d.archivo || ''), 120));
    return { ok: true };
  }, 'es_guardar');

  // Lista de extractos del libro: también los que se subieron para una cuenta propia.
  A.app.reemplazar('api_extractos', () => async (c) => {
    const u = await A.login(c);
    const e = await A.empresaActual(c);
    const out: Row[] = [];
    const vistos = new Set<string>();
    for (const b of await db.all('SELECT * FROM bancos WHERE empresa_id=? ORDER BY id', e.id)) {
      for (const t of [...new Set([b.id, await A.bancoExt(b.id)])]) {
        let q = 'SELECT id, periodo, saldo_inicial, publicado, actualizado FROM extractos WHERE banco_id=?';
        if (u.role !== 'instructor') q += ' AND publicado=1';
        for (const x of await db.all(q + ' ORDER BY periodo', t)) {
          if (vistos.has(`${b.id}|${x.periodo}`)) continue;
          vistos.add(`${b.id}|${x.periodo}`);
          out.push({ ...x, banco_id: b.id, banco: b.nombre });
        }
      }
    }
    out.sort((a, b) => (a.periodo < b.periodo ? 1 : a.periodo > b.periodo ? -1 : 0));
    return json(out);
  });
}

/** Lectura mínima de .xlsx sin librerías (como leer_xlsx de app.py): ZIP con zlib y XML con expresiones regulares. */
import { inflateRawSync } from 'node:zlib';

export class XlsxError extends Error {}

/** Archivos dentro del ZIP (lee el directorio central). */
export function leerZip(buf: Uint8Array): Map<string, () => Buffer> {
  const b = Buffer.from(buf);
  let fin = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 65557); i--) {
    if (b.readUInt32LE(i) === 0x06054b50) { fin = i; break; }
  }
  if (fin < 0) throw new XlsxError('No es un ZIP');
  const n = b.readUInt16LE(fin + 10);
  let p = b.readUInt32LE(fin + 16);
  const out = new Map<string, () => Buffer>();
  for (let i = 0; i < n; i++) {
    if (b.readUInt32LE(p) !== 0x02014b50) throw new XlsxError('ZIP dañado');
    const metodo = b.readUInt16LE(p + 10), tam = b.readUInt32LE(p + 20);
    const ln = b.readUInt16LE(p + 28), le = b.readUInt16LE(p + 30), lc = b.readUInt16LE(p + 32), loc = b.readUInt32LE(p + 42);
    const nombre = b.subarray(p + 46, p + 46 + ln).toString('utf8');
    out.set(nombre, () => {
      const ini = loc + 30 + b.readUInt16LE(loc + 26) + b.readUInt16LE(loc + 28);
      const datos = b.subarray(ini, ini + tam);
      if (metodo === 0) return Buffer.from(datos);
      if (metodo === 8) return inflateRawSync(datos);
      throw new XlsxError('Compresión no soportada');
    });
    p += 46 + ln + le + lc;
  }
  return out;
}

const ent = (s: string) => s.replace(/&(lt|gt|quot|apos|amp|#x[0-9a-f]+|#\d+);/gi, (_, e: string) =>
  e[0] === '#' ? String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10))
    : ({ lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' } as Record<string, string>)[e.toLowerCase()]);
const attr = (tag: string, n: string) => {
  const m = tag.match(new RegExp(`\\s${n}="([^"]*)"`));
  return m ? ent(m[1]) : null;
};
const textos = (xml: string) => [...xml.matchAll(/<(?:\w+:)?t(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?t>|<(?:\w+:)?t(?:\s[^>]*)?\/>/g)].map((m) => ent(m[1] ?? '')).join('');

export type Celda = string | number | boolean;

/** [(nombre_hoja, {"B6": valor})] con columnas A..H y filas hasta maxFila, igual que la versión de Python. */
export function leerXlsx(buf: Uint8Array, maxFila = 400): [string, Record<string, Celda>][] {
  const z = leerZip(buf);
  const leer = (n: string) => {
    const f = z.get(n);
    if (!f) throw new XlsxError('Falta ' + n);
    return f().toString('utf8');
  };
  const compartidas = z.has('xl/sharedStrings.xml')
    ? [...leer('xl/sharedStrings.xml').matchAll(/<(?:\w+:)?si>([\s\S]*?)<\/(?:\w+:)?si>/g)].map((m) => textos(m[1])) : [];
  const wb = leer('xl/workbook.xml');
  const rels: Record<string, string> = {};
  if (z.has('xl/_rels/workbook.xml.rels')) {
    for (const m of leer('xl/_rels/workbook.xml.rels').matchAll(/<(?:\w+:)?Relationship\b[^>]*>/g)) rels[attr(m[0], 'Id') ?? ''] = attr(m[0], 'Target') ?? '';
  }
  const out: [string, Record<string, Celda>][] = [];
  for (const m of wb.matchAll(/<(?:\w+:)?sheet\b[^>]*>/g)) {
    const destino = (rels[attr(m[0], 'r:id') ?? ''] ?? '').replace(/^\/+/, '');
    const ruta = destino.startsWith('xl/') ? destino : 'xl/' + destino;
    if (!z.has(ruta)) continue;
    const celdas: Record<string, Celda> = {};
    for (const c of leer(ruta).matchAll(/<(?:\w+:)?c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g)) {
      const tag = '<c' + c[1] + '>', cuerpo = c[2] ?? '';
      const ref = attr(tag, 'r') ?? '';
      const mr = ref.match(/^([A-Z]+)(\d+)$/);
      if (!mr || mr[1].length > 1 || mr[1] > 'H' || parseInt(mr[2], 10) > maxFila) continue;
      const t = attr(tag, 't');
      const v = cuerpo.match(/<(?:\w+:)?v(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?v>/);
      let val: Celda;
      if (t === 'inlineStr') val = textos(cuerpo);
      else if (!v) continue;
      else if (t === 's') {
        const i = parseInt(v[1], 10);
        if (Number.isNaN(i) || i >= compartidas.length) continue;
        val = compartidas[i];
      } else if (t === 'str' || t === 'e') val = ent(v[1]);
      else if (t === 'b') val = v[1] === '1';
      else {
        const f = Number(v[1]);
        val = v[1].trim() !== '' && Number.isFinite(f) ? f : ent(v[1]);
      }
      if (val === '' || val === null) continue;
      celdas[ref] = val;
    }
    out.push([attr(m[0], 'name') ?? '', celdas]);
  }
  return out;
}

/** excel_simple.leer() de Activos: [(nombre_hoja, filas)] con los valores guardados (no fórmulas), columnas A..AE. */
export function leerExcelSimple(buf: Uint8Array): [string, (string | number | null)[][]][] {
  const z = leerZip(buf);
  const leer = (n: string) => {
    const f = z.get(n);
    if (!f) throw new XlsxError('Falta ' + n);
    return f().toString('utf8');
  };
  const compartidas = z.has('xl/sharedStrings.xml')
    ? [...leer('xl/sharedStrings.xml').matchAll(/<(?:\w+:)?si>([\s\S]*?)<\/(?:\w+:)?si>/g)].map((m) => textos(m[1])) : [];
  const wb = leer('xl/workbook.xml');
  const rels: Record<string, string> = {};
  for (const m of leer('xl/_rels/workbook.xml.rels').matchAll(/<(?:\w+:)?Relationship\b[^>]*>/g)) rels[attr(m[0], 'Id') ?? ''] = attr(m[0], 'Target') ?? '';
  const out: [string, (string | number | null)[][]][] = [];
  for (const m of wb.matchAll(/<(?:\w+:)?sheet\b[^>]*>/g)) {
    const destino = (rels[attr(m[0], 'r:id') ?? ''] ?? '').replace(/^\/+/, '');
    const ruta = destino.startsWith('xl/') ? destino : 'xl/' + destino;
    if (!z.has(ruta)) continue;
    const filas = new Map<number, (string | number | null)[]>();
    for (const c of leer(ruta).matchAll(/<(?:\w+:)?c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g)) {
      const tag = '<c' + c[1] + '>', cuerpo = c[2] ?? '';
      const mr = (attr(tag, 'r') ?? '').match(/^([A-Z]+)(\d+)$/);
      if (!mr) continue;
      const ci = [...mr[1]].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
      if (ci > 30) continue;
      const t = attr(tag, 't');
      const v = cuerpo.match(/<(?:\w+:)?v(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?v>/);
      let val: string | number;
      if (t === 'inlineStr') val = textos(cuerpo);
      else if (!v) continue;
      else if (t === 's') {
        const i = parseInt(v[1], 10);
        if (Number.isNaN(i) || i >= compartidas.length) continue;
        val = compartidas[i];
      } else if (t === 'str' || t === 'e') val = ent(v[1]);
      else {
        const f = Number(v[1]);
        val = v[1].trim() !== '' && !Number.isNaN(f) ? f : ent(v[1]);
      }
      const ri = parseInt(mr[2], 10);
      if (!filas.has(ri)) filas.set(ri, []);
      const fila = filas.get(ri)!;
      while (fila.length <= ci) fila.push(null);
      fila[ci] = val;
    }
    out.push([attr(m[0], 'name') ?? '', [...filas.keys()].sort((a, b) => a - b).map((k) => filas.get(k)!)]);
  }
  return out;
}

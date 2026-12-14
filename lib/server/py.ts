/** Utilidades para que el código portado se comporte como el de Python/Flask. */

/** json.dumps(x, ensure_ascii=False): mismos separadores (", " y ": "), así siguen sirviendo los LIKE sobre JSON guardado. */
export function pyDumps(v: unknown): string {
  if (v === null || v === undefined) return 'null';
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : 'null';
  if (typeof v === 'string') return JSON.stringify(v);
  if (Array.isArray(v)) return '[' + v.map(pyDumps).join(', ') + ']';
  if (typeof v === 'object') {
    return '{' + Object.entries(v as Record<string, unknown>)
      .filter(([, x]) => x !== undefined)
      .map(([k, x]) => JSON.stringify(k) + ': ' + pyDumps(x)).join(', ') + '}';
  }
  return JSON.stringify(String(v));
}

/** json.loads que tolera texto vacío o dañado (devuelve `porDefecto`). */
export function pyLoads<T = unknown>(s: string | null | undefined, porDefecto: T): T {
  if (!s) return porDefecto;
  try {
    return (JSON.parse(s) as T) ?? porDefecto;
  } catch {
    return porDefecto;
  }
}

/** datetime.now(timezone.utc).isoformat(timespec="seconds") -> "2026-12-13T19:55:00+00:00". */
export const utcIso = (d = new Date()) => d.toISOString().slice(0, 19) + '+00:00';

/** Verdad de Python: None, False, 0, "", [] y {} son falsos. */
export function pyBool(v: unknown): boolean {
  if (Array.isArray(v)) return v.length > 0;
  if (v && typeof v === 'object') return Object.keys(v).length > 0;
  return !!v;
}

/** int(x) de Python para lo que llega en JSON o en la URL; NaN si no se puede. */
export const pyInt = (v: unknown) => (typeof v === 'number' ? Math.trunc(v) : parseInt(String(v ?? '').trim(), 10));

export const esDict = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** repr(float) de Python: 100.0, 0.1, 1e-05, 1e+16. */
export function pyFloatRepr(x: number): string {
  if (Number.isNaN(x)) return 'nan';
  if (!Number.isFinite(x)) return x > 0 ? 'inf' : '-inf';
  if (x === 0) return Object.is(x, -0) ? '-0.0' : '0.0';
  const [mant, e] = x.toExponential().split('e');
  const exp = Number(e);
  const neg = mant.startsWith('-');
  const dig = mant.replace(/^-/, '').replace('.', '');
  let s: string;
  if (exp >= -4 && exp < 16) {
    if (exp >= 0) {
      const ent = dig.slice(0, exp + 1).padEnd(exp + 1, '0');
      const frac = dig.slice(exp + 1);
      s = ent + '.' + (frac || '0');
    } else s = '0.' + '0'.repeat(-exp - 1) + dig;
  } else {
    s = dig[0] + (dig.length > 1 ? '.' + dig.slice(1) : '') + 'e' + (exp < 0 ? '-' : '+') + String(Math.abs(exp)).padStart(2, '0');
  }
  return (neg ? '-' : '') + s;
}

/** round(x, n) de Python (exacto sobre el binario, empates al par). */
export function pyRound(x: number, n = 0): number {
  if (!Number.isFinite(x)) return x;
  const exacto = Math.abs(x).toFixed(100);
  const [ent, frac] = exacto.split('.');
  const resto = frac.slice(n);
  if (/^50*$/.test(resto)) {
    const digitos = (ent + frac.slice(0, n)).replace(/^0+(?=\d)/, '');
    const ultimo = Number(digitos[digitos.length - 1]);
    const base = Number(ent + '.' + frac.slice(0, n));
    const r = ultimo % 2 === 0 ? base : base + 10 ** -n;
    return Math.sign(x) * Number(r.toFixed(n));
  }
  return Number(x.toFixed(n));
}

/** '{:g}'.format(x) para notas y escalas (5 → "5", 3.5 → "3.5"). */
export const pyG = (x: number) => String(Number(Number(x).toPrecision(6)));

/** str(v) de Python para valores que llegan en JSON. */
export function pyStr(v: unknown): string {
  if (v === null || v === undefined) return 'None';
  if (typeof v === 'boolean') return v ? 'True' : 'False';
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : pyFloatRepr(v);
  if (typeof v === 'string') return v;
  return pyDumps(v).replace(/"/g, "'");
}

/** float(str) de Python (acepta espacios, signo, exponente, inf/nan). NaN si no es número. */
export function pyFloat(s: unknown): number {
  if (typeof s === 'number') return s;
  const t = String(s ?? '').trim();
  if (/^[+-]?(\d[\d_]*\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(t)) return Number(t.replace(/_/g, ''));
  if (/^[+-]?(inf|infinity)$/i.test(t)) return t.startsWith('-') ? -Infinity : Infinity;
  if (/^[+-]?nan$/i.test(t)) return NaN;
  return NaN;
}

/**
 * json.dumps(json.loads(texto), sort_keys=True, ensure_ascii=False) de Python, leyendo los números tal como están
 * escritos (100.0 sigue siendo float) para que la huella sha1 coincida con la que calculó Flask.
 */
export function pyDumpsOrdenado(texto: string): string {
  let i = 0;
  const ws = () => { while (i < texto.length && ' \t\n\r'.includes(texto[i])) i++; };
  const valor = (): string => {
    ws();
    const ch = texto[i];
    if (ch === '{') {
      i++;
      const pares = new Map<string, string>();
      ws();
      if (texto[i] === '}') { i++; return '{}'; }
      for (;;) {
        ws();
        const k = cadena();
        ws(); i++; // :
        pares.set(k, valor());
        ws();
        if (texto[i++] === '}') break;
      }
      const claves = [...pares.keys()].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
      return '{' + claves.map((k) => JSON.stringify(k) + ': ' + pares.get(k)).join(', ') + '}';
    }
    if (ch === '[') {
      i++;
      const xs: string[] = [];
      ws();
      if (texto[i] === ']') { i++; return '[]'; }
      for (;;) {
        xs.push(valor());
        ws();
        if (texto[i++] === ']') break;
      }
      return '[' + xs.join(', ') + ']';
    }
    if (ch === '"') return JSON.stringify(cadena());
    for (const [lit, py] of [['true', 'true'], ['false', 'false'], ['null', 'null'], ['NaN', 'NaN'], ['Infinity', 'Infinity'], ['-Infinity', '-Infinity']]) {
      if (texto.startsWith(lit, i)) { i += lit.length; return py; }
    }
    const m = /^-?\d+(\.\d+)?([eE][+-]?\d+)?/.exec(texto.slice(i));
    if (!m) throw new SyntaxError('JSON no válido');
    i += m[0].length;
    if (!m[1] && !m[2]) return BigInt(m[0]).toString();
    return pyFloatRepr(Number(m[0]));
  };
  const cadena = (): string => {
    const ini = i;
    i++;
    while (texto[i] !== '"') i += texto[i] === '\\' ? 2 : 1;
    i++;
    return JSON.parse(texto.slice(ini, i));
  };
  return valor();
}

/** json.dumps(x) de Python con ensure_ascii=True (lo que no es ASCII sale como \uXXXX). */
export const pyDumpsAscii = (v: unknown) =>
  pyDumps(v).replace(/[\u007f-￿]/g, (ch) => '\\u' + ch.charCodeAt(0).toString(16).padStart(4, '0'));

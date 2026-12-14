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

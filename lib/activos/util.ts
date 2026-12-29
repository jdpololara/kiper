/** Utilidades para portar los módulos de Activos que envuelven vistas (como app.view_functions en Flask). */
import { HttpError, json, type Ctx, type Manejador } from '@/lib/server/taller-app';

/** La respuesta de una vista: lo que devuelva la función, como Response. */
export async function llamar(fn: Manejador, c: Ctx): Promise<Response> {
  const out = await fn(c);
  return out instanceof Response ? out : json(out);
}
/** resp.get_json(): el JSON de una respuesta (o null). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function cuerpo(r: Response): Promise<any> {
  try {
    return await r.clone().json();
  } catch {
    return null;
  }
}
/** int(x) de Python que devuelve null si falla (TypeError/ValueError). */
export function intONull(v: unknown): number | null {
  if (v === null || v === undefined || typeof v === 'boolean') return typeof v === 'boolean' ? +v : null;
  if (typeof v === 'number') return Number.isFinite(v) ? Math.trunc(v) : null;
  const s = String(v).trim().replace(/_/g, '');
  return /^[+-]?\d+$/.test(s) ? parseInt(s, 10) : null;
}
/** Como la vista de Flask que corre otra vista y deja pasar su abort(). */
export const esHttp = (e: unknown): e is HttpError => e instanceof HttpError;

import { leerPase } from '@/lib/server/pase';
import { guardarSesion, leerSesion } from '@/lib/server/sesion';
import { COOKIE, type SesionPortal } from '@/lib/server/portal';
import { porId } from '@/lib/server/talleres';

/** Llega desde un taller (botón «Mis talleres») con un pase firmado. */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const d = await leerPase('portal', url.searchParams.get('t') ?? '');
  if (d) {
    const s = await leerSesion<SesionPortal>(COOKIE);
    const ver = new Set(s.us === d.u ? (s.ver ?? []) : []);
    if (porId(d.t ?? '')) ver.add(d.t);
    await guardarSesion(COOKIE, { us: d.u, ver: [...ver].sort() });
  }
  return Response.redirect(new URL('/', url), 302);
}

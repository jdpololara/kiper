import { db } from '@/lib/server/db';
import { ahora } from '@/lib/server/http';
import { crearPase } from '@/lib/server/pase';
import { yo } from '@/lib/server/portal';
import { porId } from '@/lib/server/talleres';

export async function GET(req: Request, ctx: RouteContext<'/ir/[tid]'>) {
  const { tid } = await ctx.params;
  const ir = (ruta: string) => Response.redirect(new URL(ruta, req.url), 302);
  const u = await yo();
  const t = porId(tid);
  if (!t) return ir('/');
  if (u && !u.instructor) {
    const c = await db.get('SELECT visible FROM portal.tarjetas WHERE id = ?', tid);
    if (c && !c.visible) return ir('/');
  }
  if (!u || !u.acceso[tid]) return ir(t.ruta); // que entre con la clave de ese taller
  await db.run('INSERT INTO portal.entradas (username, taller, cuando) VALUES (?, ?, ?)', u.username, tid, ahora());
  return ir(t.ruta.replace(/\/$/, '') + '/sso?t=' + crearPase(tid, u.username));
}

import { db } from '@/lib/server/db';
import { err, ok } from '@/lib/server/http';
import { soloInstructor } from '@/lib/server/instructor';
import { porId } from '@/lib/server/talleres';

export async function POST(_req: Request, ctx: RouteContext<'/api/tarjeta/[tid]/borrar'>) {
  const u = await soloInstructor();
  if (u instanceof Response) return u;
  const { tid } = await ctx.params;
  if (porId(tid)) return err('Los talleres no se borran desde aquí; puede ocultarlos o archivarlos.');
  await db.run("DELETE FROM portal.tarjetas WHERE id = ? AND tipo = 'enlace'", tid);
  return ok();
}

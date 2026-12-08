import { db, tx } from '@/lib/server/db';
import { ahora, cuerpo, ok } from '@/lib/server/http';
import { soloInstructor } from '@/lib/server/instructor';
import { porId } from '@/lib/server/talleres';

export async function POST(req: Request) {
  const u = await soloInstructor();
  if (u instanceof Response) return u;
  const ids = (await cuerpo<{ ids?: string[] }>(req)).ids ?? [];
  return tx(async () => {
    for (const [i, tid] of ids.entries()) {
      if (porId(tid) && !(await db.get('SELECT 1 FROM portal.tarjetas WHERE id = ?', tid))) {
        await db.run('INSERT INTO portal.tarjetas (id, tipo, creado) VALUES (?, ?, ?)', tid, 'taller', ahora());
      }
      await db.run('UPDATE portal.tarjetas SET orden = ? WHERE id = ?', i, tid);
    }
    return ok();
  });
}

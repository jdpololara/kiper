import { randomBytes } from 'node:crypto';
import { db, tx } from '@/lib/server/db';
import { ahora, cuerpo, err, ok } from '@/lib/server/http';
import { soloInstructor } from '@/lib/server/instructor';
import { BASE, porId, todos } from '@/lib/server/talleres';

type D = { id?: string; nombre?: string; desc?: string; color?: string; visible?: boolean; url?: string };

export async function POST(req: Request) {
  const u = await soloInstructor();
  if (u instanceof Response) return u;
  const d = await cuerpo<D>(req);
  const tid = (d.id ?? '').trim();
  const nombre = (d.nombre ?? '').trim().slice(0, 80);
  if (!nombre) return err('Escriba el nombre');
  const desc = (d.desc ?? '').trim().slice(0, 300);
  const visible = d.visible ?? true ? 1 : 0;
  return tx(async () => {
    const esTaller = !!porId(tid);
    const existe = await db.get('SELECT 1 FROM portal.tarjetas WHERE id = ?', tid);
    if (esTaller || existe) {
      if (!existe) {
        const ids = todos(true).map((t) => t.id);
        await db.run('INSERT INTO portal.tarjetas (id, tipo, orden, creado) VALUES (?, ?, ?, ?)', tid, 'taller', ids.indexOf(tid), ahora());
      }
      await db.run('UPDATE portal.tarjetas SET nombre = ?, descr = ?, color = ?, visible = ?, url = COALESCE(?, url) WHERE id = ?',
        nombre, desc, d.color || null, visible, !esTaller ? d.url || null : null, tid);
    } else {
      // enlace nuevo (Drive, guía, formulario, etc.)
      const url = (d.url ?? '').trim();
      if (!/^https?:\/\//.test(url)) return err('El enlace debe empezar por https://');
      const n = Number((await db.get('SELECT COALESCE(MAX(orden), 10) + 1 n FROM portal.tarjetas'))?.n);
      await db.run('INSERT INTO portal.tarjetas (id, nombre, descr, color, visible, orden, tipo, url, creado) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        'e' + randomBytes(4).toString('hex'), nombre, desc, d.color || '#5b6b6a', visible, Math.max(n, BASE.length), 'enlace', url, ahora());
    }
    return ok();
  });
}

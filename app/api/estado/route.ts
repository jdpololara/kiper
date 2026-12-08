import { db } from '@/lib/server/db';
import { resumen, VERSION, yo } from '@/lib/server/portal';
import { NOMBRE_TIPO, todos } from '@/lib/server/talleres';

type Tarjeta = { id: string; nombre: string | null; descr: string | null; color: string | null; visible: number; orden: number; tipo: string; url: string | null };

export async function GET() {
  const u = await yo();
  if (!u) return Response.json({ usuario: null, version: VERSION });
  const cfg = Object.fromEntries((await db.all<Tarjeta>('SELECT * FROM portal.tarjetas')).map((r) => [r.id, r]));
  const out: Record<string, unknown>[] = [];
  for (const [i, t] of todos(u.instructor).entries()) {
    const c: Partial<Tarjeta> = cfg[t.id] ?? {};
    const visible = c.visible ?? 1;
    if (!u.instructor && !visible) continue;
    const fila = u.filas[t.id];
    if (!u.instructor && !u.acceso[t.id]) continue; // el aprendiz solo ve el taller donde está registrado
    const x: Record<string, unknown> = {
      id: t.id, tipo: 'taller', nombre: c.nombre || t.nombre, desc: c.descr || t.desc, color: c.color || t.color,
      visible, orden: c.orden ?? i, ruta: t.ruta, puede: u.acceso[t.id], esta: !!fila, rol: fila?.role ?? null,
      copia: !!t.copia, activo: t.activo ?? true, tipo_taller: t.tipo, creado: t.creado ?? '',
    };
    if (u.instructor && (t.activo ?? true)) x.resumen = await resumen(t);
    out.push(x);
  }
  for (const c of Object.values(cfg)) {
    if (c.tipo === 'enlace' && u.instructor) {
      out.push({ id: c.id, tipo: 'enlace', nombre: c.nombre, desc: c.descr || '', url: c.url, color: c.color || '#5b6b6a', visible: c.visible, orden: c.orden });
    }
  }
  out.sort((a, b) => Number(a.orden) - Number(b.orden) || String(a.nombre).localeCompare(String(b.nombre)));
  return Response.json({
    usuario: { username: u.username, nombre: u.nombre, instructor: u.instructor },
    talleres: out, tipos: u.instructor ? NOMBRE_TIPO : {}, version: VERSION,
  });
}

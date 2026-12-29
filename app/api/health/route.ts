import { connection } from 'next/server';
import { getPool } from '@/lib/server/db';
import { limpiarSubidas } from '@/lib/server/subidas';

/**
 * Estado del despliegue. El cron de Vercel (vercel.json) la llama a diario para que Supabase no pause el proyecto.
 * Una consulta directa a Postgres no le cuenta a Supabase como actividad (kiper-prod se pausó con el cron andando),
 * así que además se hace una llamada real a su API (listar los buckets de Storage con la clave secreta).
 */
export async function GET() {
  await connection(); // siempre dinámica: consulta la base en cada llamada
  let db = 'sin configurar';
  let schemas: string[] = [];
  if (process.env.DATABASE_URL) {
    try {
      // Qué schemas de talleres existen: sirve para ver qué migraciones tiene cada entorno.
      const r = await getPool().query<{ s: string }>(
        "select schema_name s from information_schema.schemata where schema_name = any($1) order by 1",
        [['costos', 'activos1', 'activos2', 'portal', 'aula', 'perfiles']],
      );
      schemas = r.rows.map((x) => x.s);
      db = 'ok';
    } catch {
      db = 'error';
    }
  }
  let api = 'sin configurar';
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, clave = process.env.SUPABASE_SECRET_KEY;
  if (url && clave) {
    try {
      const r = await fetch(`${url.replace(/\/$/, '')}/storage/v1/bucket`, {
        headers: { apikey: clave, Authorization: `Bearer ${clave}` }, cache: 'no-store', signal: AbortSignal.timeout(8000),
      });
      api = r.ok ? 'ok' : `error ${r.status}`;
    } catch {
      api = 'error';
    }
  }
  // de paso, borra las subidas grandes que quedaron sin usar de días anteriores
  const subidas_borradas = await limpiarSubidas().catch(() => -1);
  return Response.json({ ok: true, app: 'kiper', db, api, subidas_borradas, schemas, entorno: process.env.VERCEL_ENV ?? 'local' });
}

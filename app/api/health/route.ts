import { connection } from 'next/server';
import { getPool } from '@/lib/server/db';

/** Estado del despliegue: sirve para el cron de Vercel que evita que Supabase se pause. */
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
  return Response.json({ ok: true, app: 'kiper', db, schemas, entorno: process.env.VERCEL_ENV ?? 'local' });
}

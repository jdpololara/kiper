import { connection } from 'next/server';
import { getPool } from '@/lib/server/db';

/** Estado del despliegue: sirve para el cron de Vercel que evita que Supabase se pause. */
export async function GET() {
  await connection(); // siempre dinámica: consulta la base en cada llamada
  let db = 'sin configurar';
  if (process.env.DATABASE_URL) {
    try {
      await getPool().query('select 1');
      db = 'ok';
    } catch {
      db = 'error';
    }
  }
  return Response.json({ ok: true, app: 'kiper', db, entorno: process.env.VERCEL_ENV ?? 'local' });
}

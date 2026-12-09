import { db } from '@/lib/server/db';
import { soloInstructor } from '@/lib/server/instructor';

export async function GET() {
  const u = await soloInstructor();
  if (u instanceof Response) return u;
  return Response.json(await db.all('SELECT username, taller, cuando FROM portal.entradas ORDER BY id DESC LIMIT 60'));
}

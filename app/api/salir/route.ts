import { ok } from '@/lib/server/http';
import { borrarSesion } from '@/lib/server/sesion';
import { COOKIE } from '@/lib/server/portal';

export async function POST() {
  await borrarSesion(COOKIE);
  return ok();
}

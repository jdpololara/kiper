import { err, ok, cuerpo } from '@/lib/server/http';
import { verificarClave } from '@/lib/server/claves';
import { guardarSesion } from '@/lib/server/sesion';
import { COOKIE, filaUsuario } from '@/lib/server/portal';
import { BASE } from '@/lib/server/talleres';

export async function POST(req: Request) {
  const d = await cuerpo<{ username?: string; password?: string }>(req);
  const us = (d.username ?? '').trim().toLowerCase();
  const pw = d.password ?? '';
  if (!us || !pw) return err('Escriba usuario y clave');
  const ver: string[] = [];
  for (const t of BASE) {
    const f = await filaUsuario(t, us);
    if (f && verificarClave(f[t.campo_pw], pw)) ver.push(t.id);
  }
  if (!ver.length) return err('Usuario o clave incorrectos', 401);
  await guardarSesion(COOKIE, { us, ver });
  return ok();
}

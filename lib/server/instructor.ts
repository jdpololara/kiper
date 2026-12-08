import { err } from './http';
import { yo, type Yo } from './portal';

/** Igual que @instr_req del portal: devuelve el usuario o la respuesta de error. */
export async function soloInstructor(): Promise<Yo | Response> {
  const u = await yo();
  if (!u) return err('Inicie sesión', 401);
  if (!u.instructor) return err('Solo el instructor', 403);
  return u;
}

/**
 * Pase del portal a un taller (y de vuelta): firmado, dura 2 minutos y sirve una sola vez.
 * En Flask los pases usados se guardaban en memoria; aquí van a portal.pases_usados porque
 * cada función de Vercel tiene su propia memoria.
 */
import { randomBytes } from 'node:crypto';
import { db } from './db';
import { firmar, leerFirmado } from './firma';

const VIGENCIA = 120;
export type Pase = { u: string; n: string; t: string };

export function crearPase(para: string, username: string, taller = ''): string {
  return firmar({ u: username.toLowerCase(), n: randomBytes(8).toString('hex'), t: taller }, `portal-sso-${para}`);
}

export async function leerPase(para: string, token: string): Promise<Pase | null> {
  const d = leerFirmado<Pase>(token, `portal-sso-${para}`, VIGENCIA);
  if (!d?.n) return null;
  await db.run("DELETE FROM portal.pases_usados WHERE usado < now() - interval '10 minutes'");
  const r = await db.run('INSERT INTO portal.pases_usados (nonce) VALUES (?) ON CONFLICT DO NOTHING', d.n);
  return r.changes === 1 ? d : null;
}

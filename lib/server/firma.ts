/** Firma HMAC de datos en JSON (cookies de sesión y pases del portal). Clave: SESSION_SECRET. */
import { createHmac, timingSafeEqual } from 'node:crypto';

function secreto() {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 32) throw new Error('Falta SESSION_SECRET (mínimo 32 caracteres)');
  return s;
}

const b64 = (b: Buffer | string) => Buffer.from(b).toString('base64url');

/** Devuelve `<datos>.<tiempo>.<firma>`; `sal` separa usos (cada cookie o tipo de pase firma distinto). */
export function firmar(datos: unknown, sal: string): string {
  const cuerpo = `${b64(JSON.stringify(datos))}.${Math.floor(Date.now() / 1000).toString(36)}`;
  const f = createHmac('sha256', `${sal}:${secreto()}`).update(cuerpo).digest();
  return `${cuerpo}.${b64(f)}`;
}

/** Lee lo firmado con `firmar`; null si la firma no coincide o pasaron más de `maxSeg` segundos. */
export function leerFirmado<T>(token: string | undefined | null, sal: string, maxSeg: number): T | null {
  if (!token) return null;
  const partes = token.split('.');
  if (partes.length !== 3) return null;
  const [datos, t, f] = partes;
  const esperado = createHmac('sha256', `${sal}:${secreto()}`).update(`${datos}.${t}`).digest();
  const dada = Buffer.from(f, 'base64url');
  if (dada.length !== esperado.length || !timingSafeEqual(dada, esperado)) return null;
  if (Date.now() / 1000 - parseInt(t, 36) > maxSeg) return null;
  try {
    return JSON.parse(Buffer.from(datos, 'base64url').toString('utf8')) as T;
  } catch {
    return null;
  }
}

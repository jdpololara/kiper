/**
 * Claves compatibles con werkzeug (generate_password_hash / check_password_hash), para que
 * las claves que ya tienen los aprendices sigan sirviendo sin cambiarlas.
 *   scrypt:32768:8:1$<sal>$<hex>      (formato por defecto de werkzeug 3; el que hay en los datos)
 *   pbkdf2:sha256:<iteraciones>$<sal>$<hex>
 */
import { pbkdf2Sync, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

const SAL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

function sal(n = 16) {
  const b = randomBytes(n);
  return Array.from(b, (x) => SAL[x % SAL.length]).join('');
}

function derivar(metodo: string, clave: string, salt: string): Buffer | null {
  const partes = metodo.split(':');
  if (partes[0] === 'scrypt') {
    const [n, r, p] = [partes[1] ?? '32768', partes[2] ?? '8', partes[3] ?? '1'].map(Number);
    return scryptSync(clave, salt, 64, { N: n, r, p, maxmem: 132 * n * r * p });
  }
  if (partes[0] === 'pbkdf2') {
    const digest = partes[1] ?? 'sha256';
    const iter = Number(partes[2] ?? 600000);
    const largos: Record<string, number> = { sha1: 20, sha256: 32, sha512: 64 };
    if (!largos[digest]) return null;
    return pbkdf2Sync(clave, salt, iter, largos[digest], digest);
  }
  return null;
}

export function verificarClave(hash: string | null | undefined, clave: string): boolean {
  if (!hash || !clave) return false;
  const [metodo, salt, hex] = hash.split('$');
  if (!metodo || salt === undefined || !hex) return false;
  const esperado = Buffer.from(hex, 'hex');
  const calc = derivar(metodo, clave, salt);
  return !!calc && calc.length === esperado.length && timingSafeEqual(calc, esperado);
}

/** Igual que werkzeug.generate_password_hash con sus valores por defecto (scrypt, sal de 16). */
export function hashClave(clave: string): string {
  const metodo = 'scrypt:32768:8:1';
  const s = sal();
  return `${metodo}$${s}$${derivar(metodo, clave, s)!.toString('hex')}`;
}

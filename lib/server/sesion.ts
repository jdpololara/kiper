/**
 * Sesión en cookie firmada, como la de Flask: cada app conserva su propia cookie y su ruta,
 * igual que en PythonAnywhere (portal en /, Costos en /costos/, Activos en /activos/ ...).
 */
import { cookies } from 'next/headers';
import { firmar, leerFirmado } from './firma';

const DIAS = 14;

export type Sesion = Record<string, unknown>;

export async function leerSesion<T extends Sesion = Sesion>(nombre: string): Promise<T> {
  const c = (await cookies()).get(nombre)?.value;
  return (leerFirmado<T>(c, `sesion:${nombre}`, DIAS * 86400) ?? {}) as T;
}

export async function guardarSesion(nombre: string, datos: Sesion, ruta = '/') {
  (await cookies()).set(nombre, firmar(datos, `sesion:${nombre}`), {
    path: ruta,
    httpOnly: true,
    sameSite: 'lax',
    secure: !!process.env.VERCEL, // en Vercel siempre hay HTTPS
    maxAge: DIAS * 86400,
  });
}

export async function borrarSesion(nombre: string, ruta = '/') {
  (await cookies()).set(nombre, '', { path: ruta, maxAge: 0 });
}

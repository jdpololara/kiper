/**
 * Archivos que suben los usuarios (logos, imágenes, PDFs). En Vercel van a Supabase Storage (bucket privado
 * por taller). En local y en las pruebas, a una carpeta (ARCHIVOS_DIR, por defecto .archivos/).
 */
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { archivoGrande } from './subidas';

const URL_SB = process.env.NEXT_PUBLIC_SUPABASE_URL;
const CLAVE = process.env.SUPABASE_SECRET_KEY;
const usaStorage = !!(URL_SB && CLAVE);
// Solo local/pruebas: turbopackIgnore evita que Vercel empaquete todo el proyecto al ver rutas dinámicas.
const carpeta = process.env.ARCHIVOS_DIR || join(/* turbopackIgnore: true */ process.cwd(), '.archivos');

const TIPOS: Record<string, string> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
  pdf: 'application/pdf', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};
export const tipoDe = (nombre: string) => TIPOS[nombre.split('.').pop()?.toLowerCase() ?? ''] ?? 'application/octet-stream';
const ruta = (bucket: string, nombre: string) => `${encodeURIComponent(bucket)}/${nombre.split('/').map(encodeURIComponent).join('/')}`;
const auth = () => ({ apikey: CLAVE!, Authorization: `Bearer ${CLAVE}` });

export async function guardarArchivo(bucket: string, nombre: string, datos: Uint8Array) {
  if (!usaStorage) {
    const f = join(/* turbopackIgnore: true */ carpeta, bucket, nombre);
    await mkdir(dirname(f), { recursive: true });
    await writeFile(f, datos);
    return;
  }
  const r = await fetch(`${URL_SB}/storage/v1/object/${ruta(bucket, nombre)}`, {
    method: 'POST', headers: { ...auth(), 'Content-Type': tipoDe(nombre), 'x-upsert': 'true' }, body: datos as BodyInit,
  });
  if (!r.ok) throw new Error(`Storage: no se pudo guardar ${nombre} (${r.status})`);
}

export async function leerArchivo(bucket: string, nombre: string): Promise<Uint8Array | null> {
  if (!usaStorage) {
    try {
      return new Uint8Array(await readFile(join(/* turbopackIgnore: true */ carpeta, bucket, nombre)));
    } catch {
      return null;
    }
  }
  const r = await fetch(`${URL_SB}/storage/v1/object/authenticated/${ruta(bucket, nombre)}`, { headers: auth() });
  return r.ok ? new Uint8Array(await r.arrayBuffer()) : null;
}

/** Como os.remove envuelto en try: si no existe, no pasa nada. */
export async function borrarArchivo(bucket: string, nombre: string) {
  try {
    if (!usaStorage) return await rm(join(/* turbopackIgnore: true */ carpeta, bucket, nombre), { force: true });
    await fetch(`${URL_SB}/storage/v1/object/${encodeURIComponent(bucket)}`, {
      method: 'DELETE', headers: { ...auth(), 'Content-Type': 'application/json' }, body: JSON.stringify({ prefixes: [nombre] }),
    });
  } catch {
    /* como en Flask: un archivo que no se pudo borrar no daña la petición */
  }
}

/** send_from_directory(..., max_age=...) */
export async function enviarArchivo(bucket: string, nombre: string, maxAge: number): Promise<Response> {
  const datos = await leerArchivo(bucket, nombre);
  if (!datos) return Response.json({ error: 'No encontrado.' }, { status: 404 });
  const grande = await archivoGrande(bucket, nombre, datos.length);
  if (grande) return grande;
  return new Response(datos as BodyInit, { headers: { 'Content-Type': tipoDe(nombre), 'Cache-Control': `public, max-age=${maxAge}` } });
}

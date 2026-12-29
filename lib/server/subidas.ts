/**
 * Archivos grandes sin pasar por el límite de Vercel (4,5 MB por petición y por respuesta).
 *
 * Subir: public/comun/subidas.js intercepta los fetch con FormData. Si el cuerpo pasa de 3,5 MB, pide a
 * POST <taller>/api/subida un permiso firmado, sube el archivo directo a Supabase Storage (bucket privado
 * «subidas») y en el FormData deja solo una referencia firmada: «__subida__:{"ref":…,"nombre":…,"tipo":…}».
 * Ctx.form() (taller-app) cambia esas referencias por el archivo, así que las rutas no se enteran.
 *
 * Bajar: archivoGrande() redirige a un enlace firmado de Supabase cuando el archivo pasa de 4 MB.
 *
 * En local y en las pruebas (sin Supabase) no aplica: /api/subida responde sin url y el navegador manda el
 * archivo como siempre.
 */
import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';

const URL_SB = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, '');
const CLAVE = process.env.SUPABASE_SECRET_KEY;
const usaStorage = !!(URL_SB && CLAVE);
export const BUCKET_SUBIDAS = 'subidas';
export const MAX_SUBIDA = 50 * 1024 * 1024;
/** Lo más grande que se devuelve por la función; lo demás va por enlace firmado. */
const MAX_RESPUESTA = 4 * 1024 * 1024;
const PREFIJO = '__subida__:';
const auth = () => ({ apikey: CLAVE!, Authorization: `Bearer ${CLAVE}` });
const enc = (p: string) => p.split('/').map(encodeURIComponent).join('/');

function firma(ruta: string) {
  const secreto = process.env.SESSION_SECRET;
  if (!secreto) throw new Error('Falta SESSION_SECRET');
  return createHmac('sha256', secreto).update(`subida:${ruta}`).digest('base64url');
}
const nombreSeguro = (n: string) => n.normalize('NFKD').replace(/[^\x20-\x7e]/g, '').replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^[._]+/, '').slice(0, 80) || 'archivo';

/** Permiso para subir un archivo directo a Storage. Sin Supabase (local) devuelve {}: el navegador lo manda normal. */
export async function firmarSubida(nombre: string, tam: number): Promise<{ url?: string; ref?: string }> {
  if (!usaStorage) return {};
  const ruta = `${new Date().toISOString().slice(0, 10)}/${randomUUID()}/${nombreSeguro(nombre)}`;
  const r = await fetch(`${URL_SB}/storage/v1/object/upload/sign/${BUCKET_SUBIDAS}/${enc(ruta)}`, { method: 'POST', headers: auth() });
  if (!r.ok) throw new Error(`Storage: no se pudo preparar la subida (${r.status})`);
  const { url } = (await r.json()) as { url: string };
  void tam;
  return { url: `${URL_SB}/storage/v1${url}`, ref: `${ruta}|${firma(ruta)}` };
}

function rutaDe(ref: unknown): string | null {
  if (typeof ref !== 'string') return null;
  const i = ref.lastIndexOf('|');
  if (i < 0) return null;
  const ruta = ref.slice(0, i), f = Buffer.from(ref.slice(i + 1)), bien = Buffer.from(firma(ruta));
  return f.length === bien.length && timingSafeEqual(f, bien) && !ruta.includes('..') ? ruta : null;
}

/** Cambia las referencias «__subida__:…» del formulario por el archivo que el navegador subió a Storage. */
export async function resolverSubidas(fd: FormData): Promise<FormData> {
  const refs = [...fd.entries()].filter(([, v]) => typeof v === 'string' && v.startsWith(PREFIJO));
  if (!refs.length || !usaStorage) return fd;
  const out = new FormData();
  const usadas: string[] = [];
  for (const [k, v] of fd.entries()) {
    if (typeof v !== 'string' || !v.startsWith(PREFIJO)) {
      out.append(k, v);
      continue;
    }
    let d: { ref?: string; nombre?: string; tipo?: string };
    try {
      d = JSON.parse(v.slice(PREFIJO.length));
    } catch {
      d = {};
    }
    const ruta = rutaDe(d.ref);
    if (!ruta) continue; // referencia falsa: como si no hubiera mandado el archivo
    const r = await fetch(`${URL_SB}/storage/v1/object/authenticated/${BUCKET_SUBIDAS}/${enc(ruta)}`, { headers: auth() });
    if (!r.ok) continue;
    out.append(k, new File([await r.arrayBuffer()], String(d.nombre || ruta.split('/').pop()), { type: String(d.tipo || '') }));
    usadas.push(ruta);
  }
  if (usadas.length) {
    await fetch(`${URL_SB}/storage/v1/object/${BUCKET_SUBIDAS}`, {
      method: 'DELETE', headers: { ...auth(), 'Content-Type': 'application/json' }, body: JSON.stringify({ prefixes: usadas }),
    }).catch(() => undefined);
  }
  return out;
}

/** Si el archivo es muy grande para devolverlo desde la función, redirige a un enlace firmado de Storage (2 minutos). */
export async function archivoGrande(bucket: string, nombre: string, tam: number, descarga?: string): Promise<Response | null> {
  if (!usaStorage || tam <= MAX_RESPUESTA) return null;
  const r = await fetch(`${URL_SB}/storage/v1/object/sign/${encodeURIComponent(bucket)}/${enc(nombre)}`, {
    method: 'POST', headers: { ...auth(), 'Content-Type': 'application/json' }, body: JSON.stringify({ expiresIn: 120 }),
  });
  if (!r.ok) return null;
  const { signedURL } = (await r.json()) as { signedURL: string };
  const url = new URL(`${URL_SB}/storage/v1${signedURL}`);
  if (descarga) url.searchParams.set('download', descarga);
  return new Response(null, { status: 302, headers: { Location: url.toString(), 'Cache-Control': 'no-store' } });
}

/** Borra las subidas que quedaron sin usar (carpetas de días anteriores). La llama el cron diario (/api/health). */
export async function limpiarSubidas(): Promise<number> {
  if (!usaStorage) return 0;
  const listar = async (prefix: string) => {
    const r = await fetch(`${URL_SB}/storage/v1/object/list/${BUCKET_SUBIDAS}`, {
      method: 'POST', headers: { ...auth(), 'Content-Type': 'application/json' }, body: JSON.stringify({ prefix, limit: 1000 }),
    });
    return r.ok ? ((await r.json()) as { name: string; id: string | null }[]) : [];
  };
  const hoy = new Date().toISOString().slice(0, 10);
  const viejas: string[] = [];
  for (const dia of await listar('')) {
    if (dia.id !== null || dia.name >= hoy) continue; // carpetas (id null) de días anteriores
    for (const sub of await listar(`${dia.name}/`)) {
      for (const f of await listar(`${dia.name}/${sub.name}/`)) if (f.id) viejas.push(`${dia.name}/${sub.name}/${f.name}`);
    }
  }
  if (viejas.length) {
    await fetch(`${URL_SB}/storage/v1/object/${BUCKET_SUBIDAS}`, {
      method: 'DELETE', headers: { ...auth(), 'Content-Type': 'application/json' }, body: JSON.stringify({ prefixes: viejas }),
    });
  }
  return viejas.length;
}

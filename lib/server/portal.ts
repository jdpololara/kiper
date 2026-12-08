/** Lógica del portal (legacy/portal/portal_app.py): quién es el usuario y a qué talleres entra. */
import { db, type Row } from './db';
import { leerSesion } from './sesion';
import { todos, type TallerBase } from './talleres';

export const COOKIE = 'portal_sesion';
export const VERSION = '1.0';
export type SesionPortal = { us?: string; ver?: string[] };

export async function filaUsuario(t: TallerBase, us: string): Promise<Row | undefined> {
  try {
    return await db.get(`SELECT * FROM ${t.schema}.users WHERE username = ?`, us);
  } catch {
    return undefined;
  }
}

/** Aprendiz registrado en un taller = tiene su empresa ahí (Activos: empresa_id; Costos: company_id). */
const registrado = (f: Row) => !!(f.empresa_id || f.company_id);

/**
 * Para cada taller dice si el usuario puede entrar sin volver a escribir la clave.
 * verificados = talleres donde ya se comprobó su clave (o de donde llegó con sesión abierta).
 */
export async function acceso(us: string, verificados: Set<string>) {
  const lista = todos();
  const filas: Record<string, Row | undefined> = {};
  for (const t of lista) filas[t.id] = await filaUsuario(t, us);
  const hashes: Record<string, string | undefined> = {};
  for (const t of lista) hashes[t.id] = filas[t.id]?.[t.campo_pw];
  const okHash = new Set([...verificados].map((v) => hashes[v]).filter(Boolean));
  const costosOk = verificados.has('costos') && !!filas.costos;
  const instrOk = [...verificados].some((v) => filas[v]?.role === 'instructor');
  const out: Record<string, boolean> = {};
  for (const t of lista) {
    const f = filas[t.id];
    if (!f) {
      // solo el instructor estrena un taller desde el portal; el aprendiz solo ve donde está registrado
      out[t.id] = instrOk && ((costosOk && t.id !== 'costos') || !!t.copia);
      continue;
    }
    if ((f.activo ?? 1) === 0) { out[t.id] = false; continue; }
    if (f.role !== 'instructor' && !registrado(f)) { out[t.id] = false; continue; }
    out[t.id] = verificados.has(t.id) || okHash.has(hashes[t.id]) || (instrOk && f.role === 'instructor');
  }
  return { acceso: out, filas };
}

export type Yo = { username: string; nombre: string; instructor: boolean; acceso: Record<string, boolean>; filas: Record<string, Row | undefined> };

export async function yo(): Promise<Yo | null> {
  const s = await leerSesion<SesionPortal>(COOKIE);
  if (!s.us) return null;
  const { acceso: acc, filas } = await acceso(s.us, new Set(s.ver ?? []));
  const instructor = Object.entries(filas).some(([tid, f]) => f?.role === 'instructor' && acc[tid]);
  const nombre = Object.values(filas).find((f) => f?.nombre)?.nombre ?? s.us;
  return { username: s.us, nombre, instructor, acceso: acc, filas };
}

/** Cifras rápidas para el instructor. */
export async function resumen(t: TallerBase) {
  const hace7 = new Date(Date.now() - 5 * 3600e3 - 7 * 86400e3).toISOString().slice(0, 10);
  const n = (v: unknown) => Number(v ?? 0);
  try {
    if (t.tipo === 'costos') {
      const a = await db.get(`SELECT COUNT(*) c FROM ${t.schema}.users WHERE role <> 'instructor'`);
      const e = await db.get(`SELECT COUNT(*) c FROM ${t.schema}.companies`);
      return { aprendices: n(a?.c), empresas: n(e?.c) };
    }
    const a = await db.get(
      `SELECT COUNT(*) c, SUM(CASE WHEN ultimo >= ? THEN 1 ELSE 0 END) s FROM ${t.schema}.users WHERE role <> 'instructor' AND activo = 1`, hace7);
    const e = await db.get(
      `SELECT COUNT(*) c FROM ${t.schema}.empresas WHERE grupo_id IS NULL AND activa = 1 AND COALESCE(ejercicio_id, 0) = 0`);
    return { aprendices: n(a?.c), activos7: n(a?.s), empresas: n(e?.c) };
  } catch {
    return { aprendices: 0, empresas: 0 };
  }
}

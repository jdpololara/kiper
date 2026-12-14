/** Taller de Costos II: estado, usuario actual y ayudas comunes (legacy/taller_costos/app.py, líneas 1-316). */
import { db, type Row } from '@/lib/server/db';
import { abort, TallerApp, type Ctx } from '@/lib/server/taller-app';
import { utcIso } from '@/lib/server/py';

export const VERSION = '12.16';
export const BUCKET = 'costos';
export const app = new TallerApp({ schema: 'costos', cookie: 'costos_sesion', base: '/costos/' });

export const TIPOS: Record<string, string> = {
  fabrica: 'Mi Fábrica (proyecto del curso)',
  estado: 'Elementos y estado de costos',
  procesos: 'Costos por procesos',
  pedidos: 'Órdenes de trabajo (pedidos)',
  estandar: 'Costo estándar',
  abc: 'Costeo ABC',
};
export const EXT_IMG = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp']);

export const now = () => utcIso();

export async function setting(clave: string, porDefecto: string | null = null): Promise<string | null> {
  const r = await db.get('SELECT valor FROM settings WHERE clave=?', clave);
  return r ? r.valor : porDefecto;
}
export async function sesionN() {
  return parseInt((await setting('sesion', '1')) || '1', 10) || 1;
}

export type Usuario = { id: number; username: string; nombre: string; role: string; company_id: number | null; corrige?: string };

export async function currentUser(c: Ctx): Promise<Usuario | null> {
  const uid = c.sesion.uid;
  if (!uid) return null;
  if (!c.cache.has('user')) {
    const r = await db.get<Usuario>('SELECT id, username, nombre, role, company_id FROM users WHERE id=?', uid);
    const u: Usuario | null = r ? { ...r } : null;
    if (u && c.sesion.corrige_uid) {
      const ins = await db.get("SELECT nombre FROM users WHERE id=? AND role='instructor'", c.sesion.corrige_uid);
      u.corrige = ins ? ins.nombre : 'Instructor';
    }
    c.cache.set('user', u);
  }
  return c.cache.get('user') as Usuario | null;
}
export const corrigiendo = (c: Ctx) => !!c.sesion.corrige_uid;

/** @login_required */
export async function login(c: Ctx): Promise<Usuario> {
  const u = await currentUser(c);
  if (!u) abort(401, 'Debes iniciar sesión.');
  return u;
}
/** @instructor_required */
export async function instructor(c: Ctx): Promise<Usuario> {
  const u = await login(c);
  if (u.role !== 'instructor') abort(403, 'Solo el instructor puede hacer esto.');
  return u;
}

export async function getCompany(cid: number): Promise<Row> {
  const r = await db.get('SELECT * FROM companies WHERE id=?', cid);
  if (!r) abort(404);
  return { ...r };
}
export async function canEdit(c: Ctx, companyId: number | null | undefined) {
  const u = await currentUser(c);
  return !!u && (u.role === 'instructor' || u.company_id === companyId);
}
export async function canView(c: Ctx, company: Row) {
  return (await canEdit(c, company.id)) || !!company.galeria;
}

export async function modoPara(c: Ctx, co: Row) {
  const u = await currentUser(c);
  if (u && (u.role === 'instructor' || corrigiendo(c))) return 'siempre';
  const m = await setting('resultados', 'ocultos');
  if (m === 'ocultos' && co.liberado) return 'siempre';
  return m;
}

export const aprendices = (cid: number) =>
  db.all("SELECT id, nombre FROM users WHERE company_id=? AND role='aprendiz' ORDER BY nombre", cid);

/** Quién cuadró todos sus cálculos en este ejercicio. */
export async function avanceEjercicio(eid: number, cid: number) {
  const resp = new Map((await db.all('SELECT user_id, correctas, total, updated_at FROM respuestas WHERE exercise_id=?', eid)).map((r) => [r.user_id, r]));
  const out = (await aprendices(cid)).map((m) => {
    const r = resp.get(m.id);
    const [ok, tot] = r ? [r.correctas, r.total] : [0, 0];
    return { id: m.id, nombre: m.nombre, correctas: ok, total: tot, cuadro: !!tot && ok >= tot, updated_at: r ? r.updated_at : null };
  });
  return { integrantes: out, cuadraron: out.filter((x) => x.cuadro).length, completo: out.length > 0 && out.every((x) => x.cuadro) };
}

export async function log(c: Ctx, companyId: number | null, accion: string, detalle = '', exerciseId: number | null = null, snapshot: string | null = null) {
  const u = await currentUser(c);
  const t = now();
  await db.run(
    'INSERT INTO history(company_id, exercise_id, user_id, user_nombre, accion, detalle, snapshot, created_at, updated_at) VALUES(?,?,?,?,?,?,?,?,?)',
    companyId, exerciseId, u ? u.id : null, u ? u.nombre + (u.corrige ? ' (corrección del instructor)' : '') : '', accion, detalle, snapshot, t, t,
  );
}

export async function newCode() {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (;;) {
    const code = Array.from(crypto.getRandomValues(new Uint32Array(6)), (x) => abc[x % abc.length]).join('');
    if (!(await db.get('SELECT 1 FROM companies WHERE codigo=?', code))) return code;
  }
}

/** Conciliación bancaria: activa para el instructor o con permiso en modulo_permiso. */
export async function conciliacionPara(u: Usuario | null) {
  if (!u) return false;
  if (u.role === 'instructor') return true;
  const f = await db.get("SELECT activo FROM modulo_permiso WHERE usuario_id = ? AND modulo = 'conciliacion'", u.id);
  return !!(f && f.activo);
}

/**
 * Módulos de Activos que comparten los tres talleres: perfiles.py (datos personales), portal_sso.py (entrar desde el
 * portal y volver) y clave_visible.py (clave temporal que pone el instructor o el administrador de la empresa).
 */
import { instalarPerfiles } from '@/lib/comun/perfiles';
import { hashClave } from '@/lib/server/claves';
import { db } from '@/lib/server/db';
import { crearPase, leerPase } from '@/lib/server/pase';
import { json } from '@/lib/server/taller-app';
import { ahora, type Activos } from './base';

const paginaError = (base: string, msg: string) => new Response(
  `<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>No se pudo entrar</title><body style="font-family:system-ui,Arial;background:#f4f7f7;color:#1d2b2a;display:grid;place-items:center;min-height:100vh;margin:0">
<div style="background:#fff;border-radius:14px;padding:28px;max-width:420px;box-shadow:0 4px 20px #0001;text-align:center">
<h2 style="margin-top:0;color:#178a80">No se pudo entrar</h2><p>${msg}</p>
<p><a href="${base}" style="color:#178a80">Entrar con usuario y clave</a> · <a href="/" style="color:#178a80">Volver al portal</a></p></div>`,
  { status: 403, headers: { 'Content-Type': 'text/html; charset=utf-8' } });

export function rutasPortal(A: Activos) {
  const { app } = A;

  // ---------------------------------------------------------------- perfiles.instalar(app, usuario, TALLER)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  instalarPerfiles(app, (c) => A.usuario(c) as Promise<any>, A.taller);

  // ---------------------------------------------------------------- portal_sso.instalar(globals(), TALLER)
  async function entrar(c: Parameters<typeof A.usuario>[0], us: string) {
    let r = await db.get('SELECT * FROM users WHERE username=?', us);
    if (!r) {
      const hc = await db.get('SELECT password, nombre, role FROM costos.users WHERE username=?', us);
      if (!hc) return 'Su usuario todavía no está en este taller. Pídale al instructor que lo cree.';
      const rol = hc.role === 'instructor' ? 'instructor' : 'aprendiz';
      const id = (await db.run('INSERT INTO users(username,nombre,pw,role,empresa_id,cargo,creado) VALUES(?,?,?,?,?,?,?) RETURNING id',
        us, hc.nombre || us, hc.password, rol, null, rol === 'instructor' ? null : 'auxiliar', ahora())).id;
      r = await db.get('SELECT * FROM users WHERE id=?', id);
    }
    if (!r!.activo) return 'Este usuario está desactivado en este taller. Hable con el instructor.';
    if (r!.role !== 'instructor' && r!.empresa_id) {
      const e = await db.get('SELECT activa FROM empresas WHERE id=?', r!.empresa_id);
      if (e && !e.activa) return 'La empresa de este usuario está cerrada. Hable con el instructor.';
    }
    c.limpiarSesion();
    c.sesion.uid = r!.id;
    await db.run('UPDATE users SET ultimo=? WHERE id=?', ahora(), r!.id);
    return null;
  }
  app.get('/sso', async (c) => {
    const d = await leerPase(A.taller, c.args.get('t') || '');
    if (!d) return paginaError(A.BASE, 'El enlace ya se usó o venció. Vuelva al portal y entre otra vez.');
    const msg = await entrar(c, d.u);
    if (msg) return paginaError(A.BASE, msg);
    return Response.redirect(new URL(A.BASE, c.url), 302);
  }, 'portal_sso_entrar');
  app.get('/ir_portal', async (c) => {
    const uid = c.sesion.corrige_uid || c.sesion.uid;
    const r = uid ? await db.get('SELECT username FROM users WHERE id=?', uid) : null;
    if (!r) return Response.redirect(new URL('/', c.url), 302);
    return Response.redirect(new URL('/sso?t=' + crearPase('portal', r.username, A.taller), c.url), 302);
  }, 'portal_sso_volver');

  // ---------------------------------------------------------------- clave_visible.instalar(globals(), TALLER)
  const uidSesion = (s: Record<string, unknown>) => (s.corrige_uid ? null : (s.uid as number | undefined) ?? null);
  const norm = (us: unknown) => String(us || '').trim().toLowerCase().replace(/\s+/g, '');
  /** Clave puesta por otra persona (instructor o administrador) = temporal. */
  app.afterRequest(async (c, resp) => {
    if (!['POST', 'PUT'].includes(c.req.method) || resp.status !== 200) return;
    const p = c.ruta;
    const d = await c.json<Record<string, unknown>>();
    if (c.req.method === 'POST' && p === '/api/mi_clave' && uidSesion(c.sesion)) {
      await db.run('UPDATE users SET clave_temporal=0 WHERE id=?', uidSesion(c.sesion));
      return;
    }
    const yo = c.sesion.uid;
    if (!d || !d.password || !yo) return;
    if (c.req.method === 'POST' && p === '/api/usuarios') {
      await db.run("UPDATE users SET clave_temporal=1 WHERE username=? AND id<>? AND role<>'instructor'", norm(d.username), yo);
    } else if (c.req.method === 'PUT' && p.startsWith('/api/usuarios/')) {
      const uid = p.slice('/api/usuarios/'.length).replace(/^\/+|\/+$/g, '');
      if (/^\d+$/.test(uid) && Number(uid) !== yo) await db.run("UPDATE users SET clave_temporal=1 WHERE id=? AND role<>'instructor'", Number(uid));
    }
  });
  app.get('/api/claves_ver', () => json({}), 'api_claves_ver');
  app.get('/api/clave_temporal', async (c) => {
    const uid = uidSesion(c.sesion);
    if (!uid) return { temporal: false };
    const r = await db.get('SELECT COALESCE(clave_temporal,0) t FROM users WHERE id=?', uid);
    return { temporal: !!(r && r.t) };
  }, 'api_clave_temporal');
  app.post('/api/clave_temporal', async (c) => {
    const uid = uidSesion(c.sesion);
    if (!uid) return json({ error: 'Inicie sesión.' }, 401);
    const nueva = String((await c.json<Record<string, unknown>>()).nueva || '');
    if (nueva.length < 4) return json({ error: 'La contraseña nueva debe tener 4 caracteres o más.' }, 400);
    const r = await db.get('SELECT COALESCE(clave_temporal,0) t FROM users WHERE id=?', uid);
    if (!r || !r.t) return json({ error: 'Su contraseña no es temporal. Cámbiela desde su perfil.' }, 400);
    await db.run('UPDATE users SET pw=?, clave_temporal=0 WHERE id=?', hashClave(nueva), uid);
    return { ok: true };
  }, 'api_clave_temporal_cambiar');
}

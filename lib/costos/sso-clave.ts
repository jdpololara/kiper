/** Entrada desde el portal (portal_sso.py) y clave temporal (clave_visible.py) para Costos. */
import { db } from '@/lib/server/db';
import { hashClave } from '@/lib/server/claves';
import { crearPase, leerPase } from '@/lib/server/pase';
import { app } from './base';

const paginaError = (base: string, msg: string) => new Response(
  `<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>No se pudo entrar</title><body style="font-family:system-ui,Arial;background:#f4f7f7;color:#1d2b2a;display:grid;place-items:center;min-height:100vh;margin:0">
<div style="background:#fff;border-radius:14px;padding:28px;max-width:420px;box-shadow:0 4px 20px #0001;text-align:center">
<h2 style="margin-top:0;color:#178a80">No se pudo entrar</h2><p>${msg}</p>
<p><a href="${base}" style="color:#178a80">Entrar con usuario y clave</a> · <a href="/" style="color:#178a80">Volver al portal</a></p></div>`,
  { status: 403, headers: { 'Content-Type': 'text/html; charset=utf-8' } });

app.get('/sso', async (c) => {
  const base = '/costos/';
  const d = await leerPase('costos', c.args.get('t') || '');
  if (!d) return paginaError(base, 'El enlace ya se usó o venció. Vuelva al portal y entre otra vez.');
  const r = await db.get('SELECT id FROM users WHERE username=?', d.u);
  if (!r) return paginaError(base, 'Su usuario no existe en este taller.');
  c.limpiarSesion();
  c.sesion.uid = r.id;
  return Response.redirect(new URL(base, c.url), 302);
}, 'portal_sso_entrar');

app.get('/ir_portal', async (c) => {
  const uid = c.sesion.corrige_uid || c.sesion.uid;
  const r = uid ? await db.get('SELECT username FROM users WHERE id=?', uid) : null;
  if (!r) return Response.redirect(new URL('/', c.url), 302);
  return Response.redirect(new URL('/sso?t=' + crearPase('portal', r.username, 'costos'), c.url), 302);
}, 'portal_sso_volver');

// ---------------------------------------------------------------- clave temporal
const uidSesion = (s: Record<string, unknown>) => (s.corrige_uid ? null : (s.uid as number | undefined) ?? null);

/** Clave puesta por otra persona (instructor) = temporal; si el usuario cambia la suya, deja de serlo. */
app.afterRequest(async (c, resp) => {
  if ((c.req.method !== 'POST' && c.req.method !== 'PUT') || resp.status !== 200) return;
  const d = await c.json<Record<string, unknown>>();
  const yoMio = uidSesion(c.sesion);
  if (c.req.method === 'POST' && c.ruta === '/api/clave' && yoMio) {
    await db.run('UPDATE users SET clave_temporal=0 WHERE id=?', yoMio);
    return;
  }
  const yo = c.sesion.uid;
  if (!d || !d.password || !yo) return;
  if (c.req.method === 'POST' && c.ruta === '/api/admin/usuarios') {
    await db.run("UPDATE users SET clave_temporal=1 WHERE username=? AND id<>? AND role<>'instructor'", String(d.username || '').trim().toLowerCase(), yo);
  } else if (c.req.method === 'PUT' && c.ruta.startsWith('/api/admin/usuarios/')) {
    const uid = c.ruta.slice('/api/admin/usuarios/'.length).replace(/\//g, '');
    if (/^\d+$/.test(uid) && Number(uid) !== yo) await db.run("UPDATE users SET clave_temporal=1 WHERE id=? AND role<>'instructor'", Number(uid));
  }
});

app.get('/api/claves_ver', () => ({}));

app.get('/api/clave_temporal', async (c) => {
  const uid = uidSesion(c.sesion);
  if (!uid) return { temporal: false };
  const r = await db.get('SELECT COALESCE(clave_temporal,0) t FROM users WHERE id=?', uid);
  return { temporal: !!(r && r.t) };
});

app.post('/api/clave_temporal', async (c) => {
  const uid = uidSesion(c.sesion);
  if (!uid) return Response.json({ error: 'Inicie sesión.' }, { status: 401 });
  const nueva = String((await c.json<Record<string, unknown>>()).nueva || '');
  if (nueva.length < 4) return Response.json({ error: 'La contraseña nueva debe tener 4 caracteres o más.' }, { status: 400 });
  const r = await db.get('SELECT COALESCE(clave_temporal,0) t FROM users WHERE id=?', uid);
  if (!r || !r.t) return Response.json({ error: 'Su contraseña no es temporal. Cámbiela desde su perfil.' }, { status: 400 });
  await db.run('UPDATE users SET password=?, clave_temporal=0 WHERE id=?', hashClave(nueva), uid);
  return { ok: true };
});

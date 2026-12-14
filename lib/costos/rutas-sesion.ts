/** Sesión, registro y modo corrección (app.py 326-444). */
import { db } from '@/lib/server/db';
import { hashClave, verificarClave } from '@/lib/server/claves';
import { error, json } from '@/lib/server/taller-app';
import { app, conciliacionPara, currentUser, instructor, log, login, now, setting, TIPOS, VERSION, sesionN } from './base';

app.get('/api/estado', async (c) => {
  const hay = Number((await db.get('SELECT COUNT(*) c FROM users'))!.c) > 0;
  const u = await currentUser(c);
  const ejemplo = u && u.role === 'instructor' ? await setting('empresa_ejemplo') : null;
  const dev: Record<string, number> = {};
  if (u) {
    if (u.role === 'instructor') dev.dev_revisar = Number((await db.get("SELECT COUNT(*) n FROM devoluciones WHERE estado='corregido'"))!.n);
    else dev.por_corregir = Number((await db.get("SELECT COUNT(*) n FROM devoluciones WHERE user_id=? AND estado='por_corregir'", u.id))!.n);
  }
  return {
    version: VERSION, instalado: hay, usuario: u, ejemplo, registro: await setting('modo', 'abierto'), tipos: TIPOS,
    sesion: await sesionN(), conciliacion: await conciliacionPara(u), ...dev,
  };
});

app.post('/api/registro', async (c) => {
  const d = await c.json<Record<string, string>>();
  const username = (d.username || '').trim().toLowerCase();
  const nombre = (d.nombre || '').trim();
  const password = d.password || '';
  if (username.length < 3 || !/^[\p{L}\p{N}]+$/u.test(username.replace(/[._]/g, ''))) {
    return error('El usuario debe tener al menos 3 letras o números (sin espacios).');
  }
  if (nombre.length < 3) return error('Escribe tu nombre completo.');
  if (password.length < 4) return error('La contraseña debe tener al menos 4 caracteres.');
  if (await db.get('SELECT 1 FROM users WHERE username=?', username)) return error('Ese usuario ya existe. Elige otro.');
  const primero = Number((await db.get('SELECT COUNT(*) c FROM users'))!.c) === 0;
  const role = primero ? 'instructor' : 'aprendiz';
  if (!primero && (await setting('modo', 'abierto')) !== 'abierto') {
    return error('El registro está cerrado. Pide al instructor que te cree la cuenta.', 403);
  }
  let companyId: number | null = null;
  const codigo = (d.codigo || '').trim().toUpperCase();
  if (!primero && codigo) {
    const co = await db.get('SELECT id FROM companies WHERE codigo=?', codigo);
    if (!co) return error('No existe una empresa con ese código.');
    companyId = co.id;
  }
  const r = await db.run('INSERT INTO users(username, nombre, password, role, company_id, created_at) VALUES(?,?,?,?,?,?) RETURNING id',
    username, nombre, hashClave(password), role, companyId, now());
  c.limpiarSesion();
  c.sesion.uid = r.id;
  if (companyId) await log(c, companyId, 'se unió a la empresa', nombre);
  return { usuario: await currentUser(c) };
});

app.post('/api/login', async (c) => {
  const d = await c.json<Record<string, string>>();
  const username = (d.username || '').trim().toLowerCase();
  const r = await db.get('SELECT * FROM users WHERE username=?', username);
  if (!r || !verificarClave(r.password, d.password || '')) return error('Usuario o contraseña incorrectos.', 401);
  c.limpiarSesion();
  c.sesion.uid = r.id;
  return { usuario: await currentUser(c) };
});

app.post('/api/logout', async (c) => {
  c.limpiarSesion();
  return { ok: true };
});

app.post('/api/admin/entrar_como/<int:uid>', async (c) => {
  const yo = await instructor(c);
  const a = await db.get('SELECT id, nombre, role, company_id FROM users WHERE id=?', Number(c.params.uid));
  if (!a || a.role === 'instructor') return error('Aprendiz no encontrado.', 404);
  if (!a.company_id) return error('Este aprendiz todavía no tiene empresa.');
  c.limpiarSesion();
  c.sesion.uid = a.id;
  c.sesion.corrige_uid = yo.id;
  return { ok: true, nombre: a.nombre, company_id: a.company_id };
});

app.post('/api/corregir/salir', async (c) => {
  const yo = c.sesion.corrige_uid, aprendiz = c.sesion.uid;
  if (!yo) return { ok: true };
  c.limpiarSesion();
  if (await db.get("SELECT 1 FROM users WHERE id=? AND role='instructor'", yo)) c.sesion.uid = yo;
  const a = await db.get('SELECT company_id FROM users WHERE id=?', aprendiz);
  return { ok: true, aprendiz, company_id: a ? a.company_id : null };
});

app.post('/api/clave', async (c) => {
  const u = await login(c);
  const d = await c.json<Record<string, string>>();
  const r = await db.get('SELECT password FROM users WHERE id=?', u.id);
  if (!verificarClave(r!.password, d.actual || '')) return error('La contraseña actual no es correcta.');
  if ((d.nueva || '').length < 4) return error('La nueva contraseña debe tener al menos 4 caracteres.');
  await db.run('UPDATE users SET password=? WHERE id=?', hashClave(d.nueva), u.id);
  return json({ ok: true });
});

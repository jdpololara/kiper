/** Empresas, Excel «Mi Fábrica», logo e imágenes (app.py 446-712 y 1165-1291). */
import { randomBytes } from 'node:crypto';
import { db, type Row } from '@/lib/server/db';
import { borrarArchivo, enviarArchivo, guardarArchivo } from '@/lib/server/archivos';
import { esDict, pyDumps, pyLoads } from '@/lib/server/py';
import { abort, error, type Ctx } from '@/lib/server/taller-app';
import { leerXlsx, XlsxError } from '@/lib/server/xlsx';
import {
  app, avanceEjercicio, BUCKET, canEdit, canView, currentUser, EXT_IMG, getCompany, instructor, log, login, modoPara,
  newCode, now, sesionN, setting,
} from './base';

const img = (n: string) => `imagenes/${n}`;

async function companySummary(c: Ctx, co: Row) {
  const x: Row = { ...co };
  x.miembros = await db.all('SELECT id, nombre, username FROM users WHERE company_id=? ORDER BY nombre', x.id);
  x.ejercicios = Number((await db.get('SELECT COUNT(*) n FROM exercises WHERE company_id=?', x.id))!.n);
  x.imagenes = Number((await db.get('SELECT COUNT(*) n FROM images WHERE company_id=?', x.id))!.n);
  const last = await db.get('SELECT updated_at FROM history WHERE company_id=? ORDER BY updated_at DESC LIMIT 1', x.id);
  x.ultima_actividad = last ? last.updated_at : x.created_at;
  x.puede_editar = await canEdit(c, x.id);
  if (!x.puede_editar) delete x.codigo;
  x.ficha = pyLoads(x.ficha || '{}', {}) || {};
  const logo: string = x.logo || '';
  delete x.logo;
  x.logo_v = logo ? logo.split('_').pop()!.split('.')[0] : '';
  return x;
}

app.get('/api/empresas', async (c) => {
  const u = await login(c);
  const cs = u.role === 'instructor'
    ? await db.all('SELECT * FROM companies ORDER BY nombre')
    : await db.all('SELECT * FROM companies WHERE id=? OR galeria=1 ORDER BY nombre', u.company_id || -1);
  const out = [];
  for (const co of cs) out.push(await companySummary(c, co));
  return out;
});

app.post('/api/empresas', async (c) => {
  const u = await login(c);
  const d = await c.json<Record<string, string>>();
  const nombre = (d.nombre || '').trim();
  if (nombre.length < 2) return error('Escribe el nombre de la empresa.');
  if (u.role !== 'instructor' && u.company_id) return error('Ya perteneces a una empresa. Pide al instructor que te cambie si lo necesitas.');
  const r = await db.run('INSERT INTO companies(nombre, grupo, producto, descripcion, codigo, created_by, created_at) VALUES(?,?,?,?,?,?,?) RETURNING id',
    nombre, (d.grupo || '').trim(), (d.producto || '').trim(), (d.descripcion || '').trim(), await newCode(), u.id, now());
  if (u.role !== 'instructor') await db.run('UPDATE users SET company_id=? WHERE id=?', r.id, u.id);
  await log(c, r.id, 'creó la empresa', nombre);
  return { id: r.id };
});

app.post('/api/empresas/unirse', async (c) => {
  const u = await login(c);
  const codigo = ((await c.json<Record<string, string>>()).codigo || '').trim().toUpperCase();
  const co = await db.get('SELECT * FROM companies WHERE codigo=?', codigo);
  if (!co) return error('No existe una empresa con ese código.');
  if (u.role === 'instructor') return { id: co.id };
  if (u.company_id && u.company_id !== co.id) return error('Ya perteneces a otra empresa. Pide al instructor que te cambie.');
  await db.run('UPDATE users SET company_id=? WHERE id=?', co.id, u.id);
  await log(c, co.id, 'se unió a la empresa', u.nombre);
  return { id: co.id };
});

app.get('/api/empresas/<int:cid>', async (c) => {
  await login(c);
  const cid = Number(c.params.cid);
  const co = await getCompany(cid);
  if (!(await canView(c, co))) return error('No tienes acceso a esta empresa.', 403);
  const out = await companySummary(c, co);
  out.lista_ejercicios = await db.all(
    'SELECT e.id, e.tipo, e.titulo, e.created_at, e.updated_at, u.nombre AS actualizado_por ' +
    'FROM exercises e LEFT JOIN users u ON u.id = e.updated_by WHERE e.company_id=? ORDER BY e.id', cid);
  const refs = new Map<number, unknown>();
  for (const r of await db.all('SELECT id, data FROM exercises WHERE company_id=?', cid)) {
    refs.set(r.id, (pyLoads<Row>(r.data || '{}', {}) || {}).curso_ref ?? null);
  }
  for (const e of out.lista_ejercicios) {
    e.curso_ref = refs.get(e.id) ?? null;
    if (out.puede_editar) e.avance = await avanceEjercicio(e.id, cid);
  }
  out.modo_resultados = await modoPara(c, co);
  out.sesion = await sesionN();
  out.lista_imagenes = await db.all(
    'SELECT i.id, i.titulo, i.exercise_id, i.created_at, u.nombre AS subida_por ' +
    'FROM images i LEFT JOIN users u ON u.id = i.user_id WHERE i.company_id=? ORDER BY i.id DESC', cid);
  return out;
});

app.put('/api/empresas/<int:cid>', async (c) => {
  await login(c);
  const cid = Number(c.params.cid);
  const co = await getCompany(cid);
  if (!(await canEdit(c, cid))) return error('No puedes editar esta empresa.', 403);
  const d = await c.json<Row>();
  const campos: Record<string, unknown> = {};
  for (const k of ['nombre', 'grupo', 'producto', 'descripcion']) campos[k] = d[k] ?? co[k];
  const galeria = (d.galeria !== undefined ? d.galeria : co.galeria) ? 1 : 0;
  const fichaAnt: Record<string, unknown> = pyLoads(co.ficha || '{}', {}) || {};
  let ficha = fichaAnt;
  if (esDict(d.ficha)) {
    ficha = Object.fromEntries(Object.entries(d.ficha).filter(([, v]) => v !== null && v !== undefined)
      .map(([k, v]) => [String(k).slice(0, 40), (typeof v === 'string' ? v : pyStr(v)).slice(0, 2000)]));
  }
  await db.run('UPDATE companies SET nombre=?, grupo=?, producto=?, descripcion=?, galeria=?, ficha=? WHERE id=?',
    campos.nombre, campos.grupo, campos.producto, campos.descripcion, galeria, pyDumps(ficha), cid);
  const cambios = Object.keys(campos).filter((k) => pyStr(campos[k]) !== pyStr(co[k]));
  for (const k of Object.keys(ficha)) if (pyStr(ficha[k] ?? '') !== pyStr(fichaAnt[k] ?? '')) cambios.push('ficha: ' + k);
  if (galeria !== co.galeria) cambios.push(galeria ? 'publicada en galería' : 'retirada de la galería');
  await log(c, cid, 'editó los datos de la empresa', cambios.join(', '));
  return { ok: true };
});

/** str() de Python para valores sencillos de JSON. */
function pyStr(v: unknown): string {
  if (v === null || v === undefined) return 'None';
  if (v === true) return 'True';
  if (v === false) return 'False';
  if (typeof v === 'object') return pyDumps(v).replace(/\btrue\b/g, 'True').replace(/\bfalse\b/g, 'False').replace(/\bnull\b/g, 'None').replace(/"/g, "'");
  return String(v);
}

async function borrarArchivosEmpresa(cid: number, conLogo = true) {
  for (const r of await db.all('SELECT filename FROM images WHERE company_id=?', cid)) await borrarArchivo(BUCKET, img(r.filename));
  if (conLogo) {
    const lg = await db.get('SELECT logo FROM companies WHERE id=?', cid);
    if (lg && lg.logo) await borrarArchivo(BUCKET, img(lg.logo));
  }
}

async function vaciar(cid: number) {
  await borrarArchivosEmpresa(cid);
  await db.run('DELETE FROM images WHERE company_id=?', cid);
  await db.run('DELETE FROM respuestas WHERE exercise_id IN (SELECT id FROM exercises WHERE company_id=?)', cid);
  await db.run('DELETE FROM exercises WHERE company_id=?', cid);
  await db.run('DELETE FROM claves WHERE company_id=?', cid);
  await db.run('DELETE FROM history WHERE company_id=?', cid);
}

app.delete('/api/empresas/<int:cid>', async (c) => {
  await instructor(c);
  const cid = Number(c.params.cid);
  await getCompany(cid);
  await vaciar(cid);
  await db.run('UPDATE users SET company_id=NULL WHERE company_id=?', cid);
  await db.run('DELETE FROM companies WHERE id=?', cid);
  if ((await setting('empresa_ejemplo')) === String(cid)) await db.run("DELETE FROM settings WHERE clave='empresa_ejemplo'");
  return { ok: true };
});

app.post('/api/empresas/<int:cid>/vaciar', async (c) => {
  await instructor(c);
  const cid = Number(c.params.cid);
  const co = await getCompany(cid);
  await vaciar(cid);
  await db.run("UPDATE companies SET ficha='{}', logo='', liberado=0 WHERE id=?", cid);
  await log(c, cid, 'dejó la empresa en blanco', co.nombre);
  return { ok: true };
});

app.post('/api/empresas/<int:cid>/leer_excel', async (c) => {
  await login(c);
  const cid = Number(c.params.cid);
  await getCompany(cid);
  if (!(await canEdit(c, cid))) return error('Solo los integrantes de la empresa pueden cargar sus avances.', 403);
  const f = (await c.form()).get('archivo');
  if (!(f instanceof File)) return error('No llegó ningún archivo.');
  if (!/\.(xlsx|xlsm)$/i.test(f.name || '')) {
    return error('El archivo debe ser de Excel (.xlsx). Si lo tiene en .xls, ábralo en Excel y guárdelo como .xlsx.');
  }
  let hojas;
  try {
    hojas = leerXlsx(new Uint8Array(await f.arrayBuffer()));
  } catch (e) {
    if (e instanceof XlsxError || e instanceof RangeError || e instanceof Error) {
      return error('No se pudo leer ese Excel. Ábralo en Excel, guárdelo de nuevo como .xlsx e inténtelo otra vez.');
    }
    throw e;
  }
  const out = hojas.filter(([, celdas]) => String(celdas.A1 ?? '').startsWith('Mi Fábrica'))
    .map(([hoja, celdas]) => ({ hoja, titulo: String(celdas.A1 ?? ''), celdas }));
  if (!out.length) return error('Ese Excel no tiene hojas de «Mi Fábrica». Suban el archivo SesionN_MiFabrica que trabajaron en clase.');
  return { hojas: out };
});

// ---------------------------------------------------------------- logo
const LOGO_MAX = 600 * 1024;

function extImagen(b: Uint8Array): string | null {
  const s = Buffer.from(b.subarray(0, 12));
  if (s.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]))) return 'png';
  if (s.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return 'jpg';
  if (s.subarray(0, 4).toString('latin1') === 'RIFF' && s.subarray(8, 12).toString('latin1') === 'WEBP') return 'webp';
  return null;
}

app.post('/api/empresas/<int:cid>/logo', async (c) => {
  await login(c);
  const cid = Number(c.params.cid);
  const co = await getCompany(cid);
  if (!(await canEdit(c, cid))) return error('No puedes cambiar el logo de esta empresa.', 403);
  const f = (await c.form()).get('archivo');
  if (!(f instanceof File)) return error('Selecciona una imagen.');
  const datos = new Uint8Array(await f.arrayBuffer());
  if (datos.length > LOGO_MAX) return error('El logo es demasiado grande. Prueba con otra imagen.');
  const ext = extImagen(datos);
  if (!ext) return error('El logo debe ser una imagen PNG, JPG o WEBP.');
  const nombre = `logo_${cid}_${randomBytes(5).toString('hex')}.${ext}`;
  await guardarArchivo(BUCKET, img(nombre), datos);
  if (co.logo) await borrarArchivo(BUCKET, img(co.logo));
  await db.run('UPDATE companies SET logo=? WHERE id=?', nombre, cid);
  await log(c, cid, 'cambió el logo de la empresa');
  return { ok: true };
});

app.delete('/api/empresas/<int:cid>/logo', async (c) => {
  await login(c);
  const cid = Number(c.params.cid);
  const co = await getCompany(cid);
  if (!(await canEdit(c, cid))) return error('No puedes cambiar el logo de esta empresa.', 403);
  if (co.logo) await borrarArchivo(BUCKET, img(co.logo));
  await db.run("UPDATE companies SET logo='' WHERE id=?", cid);
  await log(c, cid, 'quitó el logo de la empresa');
  return { ok: true };
});

app.get('/api/empresas/<int:cid>/logo', async (c) => {
  await login(c);
  const co = await getCompany(Number(c.params.cid));
  if (!(await canView(c, co)) && !co.galeria) abort(403);
  if (!co.logo) abort(404);
  return enviarArchivo(BUCKET, img(co.logo), 86400);
});

// ---------------------------------------------------------------- imágenes
app.post('/api/empresas/<int:cid>/imagenes', async (c) => {
  await login(c);
  const cid = Number(c.params.cid);
  await getCompany(cid);
  if (!(await canEdit(c, cid))) return error('No puedes subir imágenes a esta empresa.', 403);
  const form = await c.form();
  const f = form.get('archivo');
  if (!(f instanceof File) || !f.name) return error('Selecciona una imagen.');
  const ext = f.name.includes('.') ? f.name.split('.').pop()!.toLowerCase() : '';
  if (!EXT_IMG.has(ext)) return error('Solo se permiten imágenes (png, jpg, gif, webp).');
  const datos = new Uint8Array(await f.arrayBuffer());
  const head = Buffer.from(datos.subarray(0, 16));
  const firmas = [[0x89, 0x50, 0x4e, 0x47], [0xff, 0xd8, 0xff], [0x47, 0x49, 0x46, 0x38], [0x52, 0x49, 0x46, 0x46]];
  if (!firmas.some((s) => head.subarray(0, s.length).equals(Buffer.from(s)))) return error('El archivo no parece ser una imagen válida.');
  let exerciseId: number | null = parseInt(String(form.get('ejercicio') ?? ''), 10) || null;
  if (exerciseId) {
    const e = await db.get('SELECT company_id FROM exercises WHERE id=?', exerciseId);
    if (!e) abort(404);
    if (e.company_id !== cid) exerciseId = null;
  }
  const nombre = `${cid}_${randomBytes(16).toString('hex')}.${ext}`;
  await guardarArchivo(BUCKET, img(nombre), datos);
  const titulo = (String(form.get('titulo') ?? '') || f.name).trim().slice(0, 200);
  const u = (await currentUser(c))!;
  const r = await db.run('INSERT INTO images(company_id, exercise_id, filename, titulo, user_id, created_at) VALUES(?,?,?,?,?,?) RETURNING id',
    cid, exerciseId, nombre, titulo, u.id, now());
  await log(c, cid, 'subió una imagen', titulo, exerciseId);
  return { id: r.id };
});

app.get('/api/imagenes/<int:iid>', async (c) => {
  await login(c);
  const r = await db.get('SELECT * FROM images WHERE id=?', Number(c.params.iid));
  if (!r) abort(404);
  if (!(await canView(c, await getCompany(r.company_id)))) abort(403);
  return enviarArchivo(BUCKET, img(r.filename), 3600);
});

app.delete('/api/imagenes/<int:iid>', async (c) => {
  await login(c);
  const iid = Number(c.params.iid);
  const r = await db.get('SELECT * FROM images WHERE id=?', iid);
  if (!r) abort(404);
  if (!(await canEdit(c, r.company_id))) return error('No puedes borrar esta imagen.', 403);
  await borrarArchivo(BUCKET, img(r.filename));
  await db.run('DELETE FROM images WHERE id=?', iid);
  await log(c, r.company_id, 'borró una imagen', r.titulo, r.exercise_id);
  return { ok: true };
});

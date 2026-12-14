/** Instructor: usuarios, ajustes, empresa de ejemplo, actividad, respaldo y devoluciones (app.py 1294-1716). */
import { db, type Row } from '@/lib/server/db';
import { hashClave } from '@/lib/server/claves';
import { ahora } from '@/lib/server/http';
import { pyDumps, pyLoads } from '@/lib/server/py';
import { abort, error, json, type Ctx } from '@/lib/server/taller-app';
import { app, corrigiendo, currentUser, instructor, log, login, newCode, now, sesionN, setting, TIPOS } from './base';

app.get('/api/admin/usuarios', async (c) => {
  await instructor(c);
  return json(await db.all(
    'SELECT u.id, u.username, u.nombre, u.role, u.company_id, u.created_at, c.nombre AS empresa ' +
    'FROM users u LEFT JOIN companies c ON c.id = u.company_id ORDER BY u.role DESC, c.nombre NULLS FIRST, u.nombre'));
});

app.post('/api/admin/usuarios', async (c) => {
  await instructor(c);
  const d = await c.json<Row>();
  const username = String(d.username || '').trim().toLowerCase();
  const nombre = String(d.nombre || '').trim();
  const password = String(d.password || '');
  if (username.length < 3 || nombre.length < 3 || password.length < 4) return error('Completa usuario (3+), nombre y contraseña (4+).');
  if (await db.get('SELECT 1 FROM users WHERE username=?', username)) return error('Ese usuario ya existe.');
  const role = d.role === 'instructor' ? 'instructor' : 'aprendiz';
  const companyId = d.company_id || null;
  await db.run('INSERT INTO users(username, nombre, password, role, company_id, created_at) VALUES(?,?,?,?,?,?)',
    username, nombre, hashClave(password), role, companyId, now());
  if (companyId) await log(c, companyId, 'agregó un integrante', nombre);
  return { ok: true };
});

app.put('/api/admin/usuarios/<int:uid>', async (c) => {
  const yo = await instructor(c);
  const uid = Number(c.params.uid);
  const d = await c.json<Row>();
  const r = await db.get('SELECT * FROM users WHERE id=?', uid);
  if (!r) abort(404);
  if ('company_id' in d) {
    const nueva = d.company_id || null;
    if (nueva !== r.company_id) {
      await db.run('UPDATE users SET company_id=? WHERE id=?', nueva, uid);
      if (r.company_id) await log(c, r.company_id, 'retiró a un integrante', r.nombre);
      if (nueva) await log(c, nueva, 'agregó un integrante', r.nombre);
    }
  }
  if (d.password) {
    if (String(d.password).length < 4) return error('La contraseña debe tener al menos 4 caracteres.');
    await db.run('UPDATE users SET password=? WHERE id=?', hashClave(String(d.password)), uid);
  }
  if ((d.role === 'instructor' || d.role === 'aprendiz') && uid !== yo.id) await db.run('UPDATE users SET role=? WHERE id=?', d.role, uid);
  if (d.nombre) await db.run('UPDATE users SET nombre=? WHERE id=?', String(d.nombre).trim(), uid);
  return { ok: true };
});

app.delete('/api/admin/usuarios/<int:uid>', async (c) => {
  const yo = await instructor(c);
  const uid = Number(c.params.uid);
  if (uid === yo.id) return error('No puedes borrar tu propia cuenta.');
  await db.run('DELETE FROM users WHERE id=?', uid);
  return { ok: true };
});

app.get('/api/admin/ajustes', async (c) => {
  await instructor(c);
  return { modo: await setting('modo', 'abierto'), resultados: await setting('resultados', 'ocultos'), sesion: await sesionN() };
});

const guardarAjuste = (clave: string, valor: string) =>
  db.run('INSERT INTO settings(clave, valor) VALUES(?, ?) ON CONFLICT (clave) DO UPDATE SET valor=excluded.valor', clave, valor);

app.put('/api/admin/ajustes', async (c) => {
  await instructor(c);
  const d = await c.json<Row>();
  if (d.modo === 'abierto' || d.modo === 'cerrado') await guardarAjuste('modo', d.modo);
  if (['siempre', 'despues', 'ocultos'].includes(d.resultados)) await guardarAjuste('resultados', d.resultados);
  const s = String(d.sesion ?? '');
  if (/^\d+$/.test(s) && Number(s) >= 1 && Number(s) <= 15) await guardarAjuste('sesion', String(Number(s)));
  return { ok: true };
});

app.post('/api/admin/importar_curso', async (c) => {
  await instructor(c);
  return error('La carga de las 10 empresas del curso está desactivada: cada Grupo Colaborativo crea su empresa y sube su Excel.', 410);
});

const vacio = (v: unknown) => v === null || v === undefined || v === '' ||
  (Array.isArray(v) && !v.length) || (typeof v === 'object' && v !== null && !Array.isArray(v) && !Object.keys(v).length);

app.post('/api/admin/empresa_ejemplo', async (c) => {
  const u = await instructor(c);
  const d = await c.json<Row>();
  const emp: Row = d.empresa || {};
  const t = now();
  let cid: string | number | null = await setting('empresa_ejemplo');
  const existe = cid ? await db.get('SELECT id FROM companies WHERE id=?', parseInt(String(cid), 10) || -1) : null;
  let creada = false;
  if (!existe) {
    const nombre = String(emp.nombre || 'Empresa de ejemplo').trim();
    const r = await db.run('INSERT INTO companies(nombre, grupo, producto, descripcion, codigo, created_by, created_at, ficha) VALUES(?,?,?,?,?,?,?,?) RETURNING id',
      nombre, String(emp.grupo || '').trim(), String(emp.producto || '').trim(), String(emp.descripcion || '').trim(), await newCode(), u.id, t, pyDumps(emp.ficha || {}));
    cid = r.id;
    creada = true;
    await guardarAjuste('empresa_ejemplo', String(cid));
    await log(c, cid, 'creó la empresa de ejemplo del docente', nombre);
  }
  const id = parseInt(String(cid), 10);
  const existentes = new Map((await db.all('SELECT id, titulo, tipo, data FROM exercises WHERE company_id=?', id)).map((r) => [r.titulo, r]));
  const out: Row[] = [];
  for (const e of d.ejercicios || []) {
    const tipo = e.tipo, titulo = String(e.titulo || '').trim();
    if (!(tipo in TIPOS) || !titulo) continue;
    const r = existentes.get(titulo);
    if (r) {
      const actual = pyLoads<Row | null>(r.data || '{}', null);
      if (!actual) continue;
      let cambio = false;
      for (const [k, v] of Object.entries((e.data || {}) as Row)) {
        if (k === 'manual' || k === 'notas') continue;
        if (v && typeof v === 'object' && !Array.isArray(v) && actual[k] && typeof actual[k] === 'object' && !Array.isArray(actual[k])) {
          for (const [k2, v2] of Object.entries(v as Row)) {
            if ((actual[k][k2] === null || actual[k][k2] === undefined || actual[k][k2] === '') && v2 !== null && v2 !== '') {
              actual[k][k2] = v2;
              cambio = true;
            }
          }
        } else if (vacio(actual[k]) && !vacio(v)) {
          actual[k] = v;
          cambio = true;
        }
      }
      if (cambio) {
        await db.run('UPDATE exercises SET data=?, updated_by=?, updated_at=?, version=version+1 WHERE id=?', pyDumps(actual), u.id, t, r.id);
        out.push({ id: r.id, tipo: r.tipo, titulo, actualizado: true });
        await log(c, id, 'completó el ejercicio de ejemplo', titulo, r.id);
      }
      continue;
    }
    const ins = await db.run('INSERT INTO exercises(company_id, tipo, titulo, data, created_by, created_at, updated_by, updated_at) VALUES(?,?,?,?,?,?,?,?) RETURNING id',
      id, tipo, titulo, pyDumps(e.data || {}), u.id, t, u.id, t);
    out.push({ id: ins.id, tipo, titulo });
    await log(c, id, 'creó el ejercicio', `${TIPOS[tipo]}: ${titulo} (ejemplo resuelto)`, ins.id);
  }
  return { id, creada, nuevos: out };
});

app.get('/api/admin/actividad', async (c) => {
  await instructor(c);
  return json(await db.all(
    'SELECT h.id, h.company_id, c.nombre AS empresa, h.exercise_id, e.titulo AS ejercicio, h.user_nombre, h.accion, ' +
    'h.detalle, h.updated_at FROM history h LEFT JOIN companies c ON c.id = h.company_id ' +
    'LEFT JOIN exercises e ON e.id = h.exercise_id ORDER BY h.updated_at DESC, h.id DESC LIMIT 300'));
});

/** Respaldo: en Flask era una copia de la .db; aquí, todas las tablas del taller en un JSON descargable. */
app.get('/api/admin/respaldo', async (c) => {
  await instructor(c);
  const tablas = (await db.all("SELECT table_name t FROM information_schema.tables WHERE table_schema='costos' ORDER BY 1")).map((r) => r.t as string);
  const datos: Row = {};
  for (const t of tablas) datos[t] = await db.all(`SELECT * FROM costos."${t.replace(/"/g, '""')}"`);
  const stamp = ahora().replace(/[-:]/g, '').replace(' ', '_');
  return new Response(JSON.stringify({ taller: 'costos', generado: utcAhora(), tablas: datos }), {
    headers: { 'Content-Type': 'application/json', 'Content-Disposition': `attachment; filename="respaldo_${stamp}.json"` },
  });
});
const utcAhora = () => now();

// ---------------------------------------------------------------- devoluciones (v12.4)
function devHist(d: Row | null, quien: string, accion: string, texto: string) {
  const h: Row[] = pyLoads<Row[]>(d?.historial || '[]', []) || [];
  h.push({ fecha: now(), quien, accion, texto: (texto || '').slice(0, 2000) });
  return pyDumps(h);
}

async function devInstr(c: Ctx) {
  const u = await currentUser(c);
  if (!u) return null;
  if (u.role === 'instructor') return u;
  if (corrigiendo(c)) {
    const r = await db.get("SELECT id, nombre FROM users WHERE id=? AND role='instructor'", c.sesion.corrige_uid);
    return r ? { ...r } : null;
  }
  return null;
}

async function devLista(where: string, args: unknown[]) {
  const L = await db.all(
    'SELECT d.*, u.nombre aprendiz, c.nombre empresa, c.grupo, e.titulo ejercicio, e.tipo FROM devoluciones d ' +
    'JOIN users u ON u.id=d.user_id LEFT JOIN companies c ON c.id=d.company_id LEFT JOIN exercises e ON e.id=d.exercise_id WHERE ' + where +
    " ORDER BY CASE d.estado WHEN 'corregido' THEN 0 WHEN 'por_corregir' THEN 1 ELSE 2 END, d.actualizada DESC", ...args);
  for (const d of L) {
    d.historial = pyLoads(d.historial || '[]', []);
    d.ejercicio_borrado = !!d.exercise_id && !d.ejercicio;
  }
  return L;
}

app.post('/api/devoluciones', async (c) => {
  await login(c);
  const ins = await devInstr(c);
  if (!ins) return error('Solo el instructor', 403);
  const d = await c.json<Row>();
  const obs = String(d.observacion || '').trim();
  if (obs.length < 3) return error('Escriba qué debe corregir el aprendiz');
  const ap = await db.get('SELECT id, nombre, company_id, role FROM users WHERE id=?', parseInt(d.user_id || 0, 10) || 0);
  if (!ap || ap.role === 'instructor') return error('Aprendiz no encontrado', 404);
  const xid = parseInt(d.exercise_id || 0, 10) || null;
  let cid = ap.company_id;
  if (xid) {
    const e = await db.get('SELECT company_id FROM exercises WHERE id=?', xid);
    if (!e) return error('Ejercicio no encontrado', 404);
    cid = e.company_id;
  }
  const paso = String(d.paso || '').trim().slice(0, 60) || null;
  const pasoT = String(d.paso_titulo || '').trim().slice(0, 120) || null;
  const previa = await db.get("SELECT * FROM devoluciones WHERE user_id=? AND COALESCE(exercise_id,0)=? AND COALESCE(paso,'')=? AND estado IN ('por_corregir','corregido')",
    ap.id, xid || 0, paso || '');
  let nid: number;
  if (previa) {
    await db.run("UPDATE devoluciones SET observacion=?, estado='por_corregir', historial=?, actualizada=?, instructor_id=? WHERE id=?",
      obs, devHist(previa, ins.nombre, 'devuelto', obs), now(), ins.id, previa.id);
    nid = previa.id;
  } else {
    nid = (await db.run("INSERT INTO devoluciones(user_id, company_id, exercise_id, paso, paso_titulo, observacion, estado, historial, instructor_id, creada, actualizada) " +
      "VALUES(?,?,?,?,?,?,'por_corregir',?,?,?,?) RETURNING id",
    ap.id, cid, xid, paso, pasoT, obs, devHist(null, ins.nombre, 'devuelto', obs), ins.id, now(), now())).id;
  }
  return { ok: true, id: nid, aprendiz: ap.nombre };
});

app.get('/api/devoluciones', async (c) => {
  const u = await login(c);
  let where: string, args: unknown[];
  if (u.role === 'instructor') {
    [where, args] = ['1=1', []];
    if (c.args.get('user_id')) [where, args] = ['d.user_id=?', [parseInt(c.args.get('user_id')!, 10)]];
  } else [where, args] = ['d.user_id=?', [u.id]];
  if (c.args.get('exercise_id')) {
    where += ' AND d.exercise_id=?';
    args.push(parseInt(c.args.get('exercise_id')!, 10));
  }
  return json(await devLista(where, args));
});

app.post('/api/devoluciones/<int:vid>/<accion>', async (c) => {
  const u = await login(c);
  const vid = Number(c.params.vid), accion = c.params.accion;
  const d = await db.get('SELECT * FROM devoluciones WHERE id=?', vid);
  if (!d) return error('No encontrada', 404);
  const b = await c.json<Row>();
  if (accion === 'listo' || accion === 'seguir') {
    if (d.user_id !== u.id) return error('No es suya', 403);
    if (accion === 'listo') {
      if (d.estado !== 'por_corregir') return error('Esto ya no está por corregir');
      const txt = String(b.respuesta || '').trim().slice(0, 2000);
      await db.run("UPDATE devoluciones SET estado='corregido', respuesta=?, historial=?, actualizada=? WHERE id=?",
        txt, devHist(d, u.nombre, 'corregido', txt || 'Ya lo corregí'), now(), vid);
    } else {
      if (d.estado !== 'corregido') return error('Esto no está esperando revisión');
      await db.run("UPDATE devoluciones SET estado='por_corregir', historial=?, actualizada=? WHERE id=?",
        devHist(d, u.nombre, 'sigue', 'Siguió corrigiendo'), now(), vid);
    }
  } else {
    const ins = await devInstr(c);
    if (!ins) return error('Solo el instructor', 403);
    if (accion === 'aceptar') {
      await db.run("UPDATE devoluciones SET estado='aceptada', historial=?, actualizada=? WHERE id=?",
        devHist(d, ins.nombre, 'aceptado', b.observacion || 'Quedó bien'), now(), vid);
    } else if (accion === 'devolver') {
      const obs = String(b.observacion || '').trim();
      if (obs.length < 3) return error('Escriba qué le falta corregir');
      await db.run("UPDATE devoluciones SET estado='por_corregir', observacion=?, historial=?, actualizada=? WHERE id=?",
        obs, devHist(d, ins.nombre, 'devuelto', obs), now(), vid);
    } else if (accion === 'borrar') {
      await db.run('DELETE FROM devoluciones WHERE id=?', vid);
    } else return error('Acción no válida');
  }
  return { ok: true };
});

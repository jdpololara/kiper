/** Evaluación, tablero, historial, ejercicios, respuestas, claves y revisión (app.py 715-1162). */
import { db, type Row } from '@/lib/server/db';
import { esDict, pyDumps, pyInt, pyLoads } from '@/lib/server/py';
import { abort, error, json, type Ctx } from '@/lib/server/taller-app';
import {
  app, aprendices, avanceEjercicio, canEdit, canView, currentUser, getCompany, instructor, log, login, modoPara, now,
  sesionN, setting, TIPOS,
} from './base';

async function getExercise(eid: number): Promise<Row> {
  const r = await db.get('SELECT * FROM exercises WHERE id=?', eid);
  if (!r) abort(404);
  return { ...r };
}
const refDe = (data: string | null) => (pyLoads<Row>(data || '{}', {}) || {}).curso_ref ?? null;

// ---------------------------------------------------------------- evaluación final
app.get('/api/evaluacion', async (c) => {
  const u = await login(c);
  let q = 'SELECT e.id, e.company_id, e.tipo, e.titulo, e.updated_at, e.data, c.nombre AS empresa FROM exercises e ' +
    `JOIN companies c ON c.id = e.company_id WHERE e.data LIKE '%"curso_ref": "evaluacion"%'`;
  const args: unknown[] = [];
  if (u.role !== 'instructor') {
    q += ' AND e.company_id=?';
    args.push(u.company_id || -1);
  }
  const asign = [];
  for (const r of await db.all(q + ' ORDER BY c.nombre, e.id', ...args)) {
    const ev: Row = (pyLoads<Row>(r.data || '{}', {}) || {}).evaluacion || {};
    const x: Row = { id: r.id, company_id: r.company_id, tipo: r.tipo, titulo: r.titulo, updated_at: r.updated_at, empresa: r.empresa };
    x.banco = ev.banco ?? null;
    x.asignado = ev.asignado ?? null;
    if (await canEdit(c, r.company_id)) x.avance = await avanceEjercicio(r.id, r.company_id);
    asign.push(x);
  }
  const esI = u.role === 'instructor';
  return {
    asignados: asign,
    banco: esI ? await db.all('SELECT id, tipo, titulo, descripcion, created_at FROM banco ORDER BY tipo, id') : [],
    empresas: esI ? await db.all('SELECT id, nombre FROM companies ORDER BY nombre') : [],
    ejemplo: esI ? await setting('empresa_ejemplo') : null,
  };
});

app.get('/api/evaluacion/banco/<int:bid>', async (c) => {
  await instructor(c);
  const r = await db.get('SELECT * FROM banco WHERE id=?', Number(c.params.bid));
  if (!r) abort(404);
  return { ...r, data: pyLoads(r.data || '{}', {}) };
});

app.post('/api/evaluacion/banco', async (c) => {
  const u = await instructor(c);
  const d = await c.json<Row>();
  const tipo = d.tipo, titulo = String(d.titulo || '').trim();
  if (!(tipo in TIPOS) || tipo === 'fabrica') return error('Ese tipo de ejercicio no se puede usar en la evaluación.');
  if (titulo.length < 3) return error('Escriba un título para el ejercicio.');
  const data: Row = d.data || {};
  delete data.manual;
  delete data.notas;
  delete data.evaluacion;
  if (data.curso_ref) delete data.curso_ref;
  const r = await db.run('INSERT INTO banco(tipo, titulo, descripcion, data, created_by, created_at) VALUES(?,?,?,?,?,?) RETURNING id',
    tipo, titulo, String(d.descripcion || '').trim().slice(0, 500), pyDumps(data), u.id, now());
  return { id: r.id };
});

app.delete('/api/evaluacion/banco/<int:bid>', async (c) => {
  await instructor(c);
  await db.run('DELETE FROM banco WHERE id=?', Number(c.params.bid));
  return { ok: true };
});

app.post('/api/evaluacion/asignar', async (c) => {
  const u = await instructor(c);
  const d = await c.json<Row>();
  const tipo = d.tipo, titulo = String(d.titulo || '').trim();
  if (!(tipo in TIPOS) || !titulo) return error('Falta el ejercicio.');
  const base = d.data || {};
  const t = now();
  const creados = [];
  for (const cid of d.empresas || []) {
    if (!(await db.get('SELECT 1 FROM companies WHERE id=?', cid))) continue;
    const data: Row = JSON.parse(JSON.stringify(base));
    data.manual = {};
    data.notas = {};
    data.curso_ref = 'evaluacion';
    data.evaluacion = { banco: d.banco ?? null, asignado: t };
    const tit = 'Evaluación · ' + titulo;
    const r = await db.run('INSERT INTO exercises(company_id, tipo, titulo, data, created_by, created_at, updated_by, updated_at) VALUES(?,?,?,?,?,?,?,?) RETURNING id',
      cid, tipo, tit, pyDumps(data), u.id, t, u.id, t);
    await log(c, cid, 'asignó el ejercicio de evaluación', tit, r.id);
    creados.push({ empresa: cid, id: r.id });
  }
  return { creados };
});

// ---------------------------------------------------------------- tablero
app.get('/api/tablero', async (c) => {
  const u = await login(c);
  const ej = await setting('empresa_ejemplo');
  const ejId = ej ? parseInt(ej, 10) : -1;
  const cs = u.role === 'instructor'
    ? await db.all('SELECT id, nombre, grupo, producto FROM companies WHERE id<>? ORDER BY nombre', ejId)
    : await db.all('SELECT id, nombre, grupo, producto FROM companies WHERE id=?', u.company_id || -1);
  const empresas = [];
  for (const co of cs) {
    const x: Row = { ...co, miembros: await aprendices(co.id) };
    const exs = [];
    for (const e of await db.all('SELECT id, tipo, titulo, data, updated_at FROM exercises WHERE company_id=? ORDER BY id', co.id)) {
      const ref = e.tipo === 'fabrica' ? 'fabrica' : refDe(e.data);
      exs.push({ id: e.id, tipo: e.tipo, titulo: e.titulo, ref, updated_at: e.updated_at, avance: await avanceEjercicio(e.id, co.id) });
    }
    x.ejercicios = exs;
    const last = await db.get('SELECT updated_at FROM history WHERE company_id=? ORDER BY updated_at DESC LIMIT 1', co.id);
    x.ultima_actividad = last ? last.updated_at : null;
    empresas.push(x);
  }
  const q = 'SELECT h.company_id, c.nombre AS empresa, h.exercise_id, e.titulo AS ejercicio, h.user_nombre, h.accion, h.updated_at ' +
    'FROM history h LEFT JOIN companies c ON c.id = h.company_id LEFT JOIN exercises e ON e.id = h.exercise_id ';
  const actividad = u.role === 'instructor'
    ? await db.all(q + 'WHERE h.company_id<>? ORDER BY h.updated_at DESC, h.id DESC LIMIT 8', ejId)
    : await db.all(q + 'WHERE h.company_id=? ORDER BY h.updated_at DESC, h.id DESC LIMIT 6', u.company_id || -1);
  const sinEmpresa = u.role === 'instructor'
    ? Number((await db.get("SELECT COUNT(*) n FROM users WHERE role='aprendiz' AND company_id IS NULL"))!.n) : 0;
  return { empresas, actividad, sin_empresa: sinEmpresa, sesion: await sesionN() };
});

app.get('/api/empresas/<int:cid>/historial', async (c) => {
  await login(c);
  const cid = Number(c.params.cid);
  await getCompany(cid);
  if (!(await canEdit(c, cid))) return error('No tienes acceso al historial de esta empresa.', 403);
  const ex = parseInt(c.args.get('ejercicio') ?? '', 10);
  let q = 'SELECT h.id, h.exercise_id, h.user_nombre, h.accion, h.detalle, h.created_at, h.updated_at, ' +
    '(h.snapshot IS NOT NULL)::int AS tiene_version, e.titulo AS ejercicio ' +
    'FROM history h LEFT JOIN exercises e ON e.id = h.exercise_id WHERE h.company_id=?';
  const args: unknown[] = [cid];
  if (ex) {
    q += ' AND h.exercise_id=?';
    args.push(ex);
  }
  return json(await db.all(q + ' ORDER BY h.updated_at DESC, h.id DESC LIMIT 500', ...args));
});

// ---------------------------------------------------------------- ejercicios
app.post('/api/empresas/<int:cid>/ejercicios', async (c) => {
  const u = await login(c);
  const cid = Number(c.params.cid);
  await getCompany(cid);
  if (!(await canEdit(c, cid))) return error('No puedes crear ejercicios en esta empresa.', 403);
  const d = await c.json<Row>();
  const tipo = d.tipo;
  if (!(tipo in TIPOS)) return error('Tipo de costeo no válido.');
  const titulo = String(d.titulo || TIPOS[tipo]).trim();
  const data = pyDumps(d.data || {});
  const t = now();
  const r = await db.run('INSERT INTO exercises(company_id, tipo, titulo, data, created_by, created_at, updated_by, updated_at) VALUES(?,?,?,?,?,?,?,?) RETURNING id',
    cid, tipo, titulo, data, u.id, t, u.id, t);
  await log(c, cid, 'creó el ejercicio', `${TIPOS[tipo]}: ${titulo}`, r.id, data);
  return { id: r.id };
});

app.get('/api/ejercicios/<int:eid>', async (c) => {
  const u = await login(c);
  const eid = Number(c.params.eid);
  const e = await getExercise(eid);
  const co = await getCompany(e.company_id);
  if (!(await canView(c, co))) return error('No tienes acceso a este ejercicio.', 403);
  e.data = pyLoads(e.data, {});
  e.empresa = { id: co.id, nombre: co.nombre, grupo: co.grupo, producto: co.producto };
  e.puede_editar = await canEdit(c, co.id);
  e.modo_resultados = await modoPara(c, co);
  if (u.role === 'instructor') {
    const m = await setting('resultados', 'ocultos');
    e.modo_aprendiz = m === 'ocultos' && co.liberado ? 'siempre' : m;
  }
  const mia = await db.get('SELECT data FROM respuestas WHERE exercise_id=? AND user_id=?', eid, u.id);
  e.mis_respuestas = mia ? pyLoads(mia.data, {}) : {};
  e.avance = e.puede_editar ? await avanceEjercicio(eid, co.id) : null;
  if (e.avance && u.role === 'instructor') {
    const todas = new Map((await db.all('SELECT user_id, data FROM respuestas WHERE exercise_id=?', eid)).map((r) => [r.user_id, pyLoads(r.data || '{}', {})]));
    for (const m of e.avance.integrantes) (m as Row).respuestas = todas.get(m.id) ?? {};
  }
  e.imagenes = await db.all('SELECT id, titulo FROM images WHERE exercise_id=? ORDER BY id', eid);
  const up = await db.get('SELECT nombre FROM users WHERE id=?', e.updated_by);
  e.actualizado_por = up ? up.nombre : '';
  e.integrantes = (await db.all('SELECT nombre FROM users WHERE company_id=? ORDER BY nombre', co.id)).map((r) => r.nombre);
  return e;
});

const FALTA = Symbol('falta');
type V = unknown;
const igual = (a: V, b: V): boolean => {
  if (a === b) return true;
  if (typeof a !== typeof b || a === null || b === null || typeof a !== 'object') return typeof a === 'number' && typeof b === 'number' ? a === b : false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a as object), kb = Object.keys(b as object);
  return ka.length === kb.length && ka.every((k) => k in (b as object) && igual((a as Row)[k], (b as Row)[k]));
};

/** Une a 3 vías: lo que YO cambié respecto a la base gana; lo que no toqué queda como lo dejó el compañero. */
function unirCambios(base: V, mio: V, otro: V): V {
  if (igual(mio, base)) return otro;
  if (igual(otro, base) || otro === FALTA) return mio;
  if (mio === FALTA) return igual(otro, base) ? FALTA : otro;
  if (esDict(mio) && esDict(otro)) {
    const b = esDict(base) ? base : {};
    const out: Row = {};
    for (const k of [...Object.keys(otro), ...Object.keys(mio).filter((k) => !(k in otro))]) {
      const v = unirCambios(k in b ? b[k] : FALTA, k in mio ? mio[k] : FALTA, k in otro ? otro[k] : FALTA);
      if (v !== FALTA) out[k] = v;
    }
    return out;
  }
  if (Array.isArray(mio) && Array.isArray(otro) && Array.isArray(base) && mio.length === otro.length && otro.length === base.length) {
    return base.map((x, i) => unirCambios(x, mio[i], otro[i]));
  }
  return mio;
}

app.put('/api/ejercicios/<int:eid>', async (c) => {
  const u = await login(c);
  const eid = Number(c.params.eid);
  const e = await getExercise(eid);
  if (!(await canEdit(c, e.company_id))) return error('No puedes editar este ejercicio.', 403);
  const d = await c.json<Row>();
  let fusion = false;
  if (pyInt(d.version ?? 0) !== e.version) {
    if (!esDict(d.base)) {
      return json({ error: 'conflicto', mensaje: 'Otro compañero guardó cambios en este ejercicio. Recarga para ver la última versión.', version: e.version }, 409);
    }
    d.data = unirCambios(d.base, d.data || {}, pyLoads(e.data || '{}', {}));
    fusion = true;
  }
  const t = now();
  const titulo = String(d.titulo || e.titulo).trim();
  const dataJson = pyDumps(d.data || {});
  await db.run('UPDATE exercises SET data=?, titulo=?, version=version+1, updated_by=?, updated_at=? WHERE id=?', dataJson, titulo, u.id, t, eid);
  const seccion = String(d.seccion || '').trim();
  const last = await db.get('SELECT * FROM history WHERE exercise_id=? ORDER BY id DESC LIMIT 1', eid);
  const limite = new Date(Date.now() - 10 * 60e3).toISOString().slice(0, 19) + '+00:00';
  if (last && last.user_id === u.id && last.accion === 'editó el ejercicio' && last.updated_at >= limite) {
    const partes = String(last.detalle || '').split(' · ').filter(Boolean);
    for (const sec of seccion.split(' · ')) if (sec && !partes.includes(sec)) partes.push(sec);
    await db.run('UPDATE history SET detalle=?, snapshot=?, updated_at=? WHERE id=?', partes.join(' · '), dataJson, t, last.id);
  } else {
    await log(c, e.company_id, 'editó el ejercicio', seccion, eid, dataJson);
  }
  if (fusion) return { version: e.version + 1, updated_at: t, data: d.data, fusion: true };
  return { version: e.version + 1, updated_at: t };
});

app.put('/api/ejercicios/<int:eid>/respuestas', async (c) => {
  const u = await login(c);
  const eid = Number(c.params.eid);
  const e = await getExercise(eid);
  if (!(await canEdit(c, e.company_id))) return error('No puedes trabajar en este ejercicio.', 403);
  const d = await c.json<Row>();
  const bruto: Row = esDict(d.data) ? d.data : {};
  const data = Object.fromEntries(Object.entries(bruto).filter(([, v]) => v !== null && v !== '')
    .map(([k, v]) => [String(k).slice(0, 80), (typeof v === 'string' ? v : typeof v === 'boolean' ? (v ? 'True' : 'False') : String(v)).slice(0, 60)]));
  const ok = pyInt(d.correctas || 0), tot = pyInt(d.total || 0);
  const ant = await db.get('SELECT correctas, total FROM respuestas WHERE exercise_id=? AND user_id=?', eid, u.id);
  await db.run(
    'INSERT INTO respuestas(exercise_id, user_id, data, correctas, total, updated_at) VALUES(?,?,?,?,?,?) ' +
    'ON CONFLICT (exercise_id, user_id) DO UPDATE SET data=excluded.data, correctas=excluded.correctas, total=excluded.total, updated_at=excluded.updated_at',
    eid, u.id, pyDumps(data), ok, tot, now());
  if (u.role === 'aprendiz' && tot && ok >= tot && !(ant && ant.total && ant.correctas >= ant.total)) {
    await log(c, e.company_id, 'cuadró todos sus cálculos', e.titulo, eid);
  }
  return { ok: true, avance: await avanceEjercicio(eid, e.company_id) };
}, 'guardar_respuestas');

app.put('/api/ejercicios/<int:eid>/conteos', async (c) => {
  await instructor(c);
  const eid = Number(c.params.eid);
  await getExercise(eid);
  const d = await c.json<Row>();
  for (const [uid, par] of Object.entries((d.conteos || {}) as Record<string, unknown[]>)) {
    await db.run('UPDATE respuestas SET correctas=?, total=? WHERE exercise_id=? AND user_id=?', pyInt(par[0]), pyInt(par[1]), eid, pyInt(uid));
  }
  return { ok: true };
});

// ---------------------------------------------------------------- clave del taller y revisión
const clavesDe = async (cid: number) => Object.fromEntries((await db.all('SELECT ref, data, fuente, updated_at FROM claves WHERE company_id=?', cid))
  .map((r) => [r.ref, { data: pyLoads(r.data || '{}', {}), fuente: r.fuente, updated_at: r.updated_at }]));

app.get('/api/empresas/<int:cid>/claves', async (c) => {
  await instructor(c);
  const cid = Number(c.params.cid);
  await getCompany(cid);
  return json(await clavesDe(cid));
});

app.put('/api/empresas/<int:cid>/claves', async (c) => {
  await instructor(c);
  const cid = Number(c.params.cid);
  await getCompany(cid);
  const d = await c.json<Row>();
  const claves: Row = d.claves || {};
  let n = 0;
  for (const [ref0, v] of Object.entries(claves)) {
    const ref = String(ref0).slice(0, 40);
    if (!v || (typeof v === 'object' && !Object.keys(v).length)) {
      await db.run('DELETE FROM claves WHERE company_id=? AND ref=?', cid, ref);
      continue;
    }
    const data: Row = esDict(v.data) ? v.data : {};
    delete data.manual;
    delete data.notas;
    await db.run('INSERT INTO claves(company_id, ref, data, fuente, updated_at) VALUES(?,?,?,?,?) ' +
      'ON CONFLICT (company_id, ref) DO UPDATE SET data=excluded.data, fuente=excluded.fuente, updated_at=excluded.updated_at',
      cid, ref, pyDumps(data), String(v.fuente || '').slice(0, 200), now());
    n++;
  }
  if (n) await log(c, cid, 'cargó la clave del taller', Object.entries(claves).filter(([, v]) => v && (typeof v !== 'object' || Object.keys(v).length)).map(([k]) => k).join(', '));
  return { ok: true, guardadas: n };
});

export async function revisionDatos() {
  const emps = [];
  for (const co of await db.all('SELECT id, nombre, grupo, producto FROM companies ORDER BY nombre')) {
    const cid = co.id;
    const exs = (await db.all('SELECT id, tipo, titulo, data, updated_at FROM exercises WHERE company_id=? ORDER BY id', cid)).map((e) => {
      const data: Row = pyLoads(e.data || '{}', {});
      return { id: e.id, tipo: e.tipo, titulo: e.titulo, data, curso_ref: data.curso_ref ?? null, updated_at: e.updated_at };
    });
    const ids = exs.length ? exs.map((x) => x.id) : [-1];
    const resp = (await db.all(`SELECT exercise_id, user_id, data, updated_at FROM respuestas WHERE exercise_id IN (${ids.map(() => '?').join(',')}) ORDER BY exercise_id, user_id`, ...ids))
      .map((r) => ({ ...r, data: pyLoads(r.data || '{}', {}) }));
    emps.push({ id: cid, nombre: co.nombre, grupo: co.grupo, producto: co.producto, aprendices: await aprendices(cid), ejercicios: exs, respuestas: resp, claves: await clavesDe(cid) });
  }
  return { empresas: emps, sesion: await sesionN() };
}

app.get('/api/revision', async (c) => {
  await instructor(c);
  return revisionDatos();
}, 'revision');

app.put('/api/empresas/<int:cid>/liberar', async (c) => {
  await instructor(c);
  const cid = Number(c.params.cid);
  await getCompany(cid);
  const v = (await c.json<Row>()).liberado ? 1 : 0;
  await db.run('UPDATE companies SET liberado=? WHERE id=?', v, cid);
  await log(c, cid, v ? 'mostró los resultados del sistema' : 'ocultó los resultados del sistema');
  return { ok: true };
});

app.delete('/api/ejercicios/<int:eid>', async (c) => {
  await login(c);
  const eid = Number(c.params.eid);
  const e = await getExercise(eid);
  if (!(await canEdit(c, e.company_id))) return error('No puedes borrar este ejercicio.', 403);
  await log(c, e.company_id, 'borró el ejercicio', `${TIPOS[e.tipo] ?? e.tipo}: ${e.titulo}`, null, e.data);
  await db.run('UPDATE images SET exercise_id=NULL WHERE exercise_id=?', eid);
  await db.run('UPDATE history SET exercise_id=NULL WHERE exercise_id=?', eid);
  await db.run('DELETE FROM exercises WHERE id=?', eid);
  return { ok: true };
});

app.get('/api/historial/<int:hid>', async (c) => {
  await login(c);
  const h = await db.get('SELECT * FROM history WHERE id=?', Number(c.params.hid));
  if (!h || !h.snapshot) abort(404);
  if (!(await canEdit(c, h.company_id))) return error('No tienes acceso.', 403);
  return { id: h.id, user_nombre: h.user_nombre, updated_at: h.updated_at, exercise_id: h.exercise_id, data: pyLoads(h.snapshot, null) };
});

app.post('/api/historial/<int:hid>/restaurar', async (c) => {
  const u = await login(c);
  const h = await db.get('SELECT * FROM history WHERE id=?', Number(c.params.hid));
  if (!h || !h.snapshot || !h.exercise_id) abort(404);
  if (!(await canEdit(c, h.company_id))) return error('No tienes acceso.', 403);
  await db.run('UPDATE exercises SET data=?, version=version+1, updated_by=?, updated_at=? WHERE id=?', h.snapshot, u.id, now(), h.exercise_id);
  await log(c, h.company_id, 'restauró una versión anterior',
    `versión de ${h.user_nombre} (${String(h.updated_at).slice(0, 16).replace('T', ' ')} UTC)`, h.exercise_id, h.snapshot);
  return { ok: true };
});

export { getExercise };
export type { Ctx };
void currentUser;

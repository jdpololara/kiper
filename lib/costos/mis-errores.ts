/**
 * «Mis errores» (mis_errores.py), la clave en el servidor (clave_privada.py) y la corrección directa del instructor
 * (corregir_valores.py). En Flask se instalaban encima de app.py reemplazando vistas; aquí se reemplazan con
 * app.reemplazar(nombre, …), en el mismo orden: corregir_valores, mis_errores, clave_privada.
 */
import { createHash } from 'node:crypto';
import { db, type Row } from '@/lib/server/db';
import { esDict, pyDumps, pyDumpsOrdenado, pyFloatRepr, pyInt, pyLoads, pyStr, utcIso } from '@/lib/server/py';
import { error, json, type Ctx, type Manejador } from '@/lib/server/taller-app';
import {
  app, aprendices, avanceEjercicio, canEdit, canView, corrigiendo, currentUser, getCompany, instructor, log, login, now,
} from './base';
import { getExercise } from './rutas-ejercicios';

const GRACIA_MIN = 15;
const LIMITE_DEFECTO: number | null = null;
const MOTOR = '1';

/** Respuesta de una vista (objeto o Response) como {status, datos}. */
async function leerSalida(out: unknown): Promise<{ status: number; datos: Row | null }> {
  if (out instanceof Response) {
    try {
      return { status: out.status, datos: await out.clone().json() };
    } catch {
      return { status: out.status, datos: null };
    }
  }
  return { status: 200, datos: out as Row };
}

const guardarResp = (eid: number, uid: number, data: Row, ok: number, tot: number) => db.run(
  'INSERT INTO respuestas(exercise_id, user_id, data, correctas, total, updated_at) VALUES(?,?,?,?,?,?) ' +
  'ON CONFLICT (exercise_id, user_id) DO UPDATE SET data=excluded.data, correctas=excluded.correctas, total=excluded.total, updated_at=excluded.updated_at',
  eid, uid, pyDumps(data), ok, tot, now());

async function leerResp(eid: number, uid: number): Promise<Row> {
  const f = await db.get('SELECT data FROM respuestas WHERE exercise_id=? AND user_id=?', eid, uid);
  return f ? pyLoads<Row>(f.data || '{}', {}) || {} : {};
}

const textoValor = (v: unknown) => (v === null || v === undefined ? '' : pyStr(v).trim().slice(0, 60));

// ================================================================ corregir_valores.py (v12.8)
app.put('/api/instructor/respuestas/<int:eid>/<int:uid>', async (c) => {
  await instructor(c);
  const eid = Number(c.params.eid), uid = Number(c.params.uid);
  const e = await getExercise(eid);
  const a = await db.get('SELECT id, nombre, role, company_id FROM users WHERE id=?', uid);
  if (!a || a.role !== 'aprendiz') return error('Aprendiz no encontrado.', 404);
  if (a.company_id !== e.company_id) return error('Ese aprendiz no es de esta empresa.', 400);
  const d = await c.json<Row>();
  const cambios: Row = esDict(d.cambios) ? d.cambios : {};
  const data = await leerResp(eid, uid);
  const detalle: string[] = [];
  for (const [k0, v] of Object.entries(cambios)) {
    const k = String(k0).slice(0, 80);
    const nuevo = textoValor(v);
    const viejo = data[k] === undefined ? '' : pyStr(data[k]);
    if (nuevo === viejo) continue;
    if (nuevo) data[k] = nuevo;
    else delete data[k];
    const etq = String((d.etiquetas || {})[k] || k).slice(0, 80);
    detalle.push(`${etq}: ${viejo || '(vacío)'} → ${nuevo || '(vacío)'}`);
  }
  if (!detalle.length) return { ok: true, cambios: 0 };
  await guardarResp(eid, uid, data, pyInt(d.correctas || 0), pyInt(d.total || 0));
  await log(c, e.company_id, 'corrigió los cálculos de ' + a.nombre, detalle.join(' · ').slice(0, 1500), eid);
  return { ok: true, cambios: detalle.length };
}, 'instructor_corrige_respuestas');

// ================================================================ mis_errores.py (v12.11)
async function cerradas(): Promise<Set<string>> {
  const r = await db.get("SELECT valor FROM settings WHERE clave='practicas_cerradas'");
  const v = r && r.valor ? pyLoads<unknown>(r.valor, []) : [];
  return new Set(Array.isArray(v) ? v.map(String) : []);
}

app.get('/api/instructor/practicas_cerradas', async (c) => {
  await instructor(c);
  const cerr = await cerradas();
  const practicas = (await db.all('SELECT titulo, COUNT(DISTINCT company_id) n FROM exercises GROUP BY titulo ORDER BY MIN(id)'))
    .map((r) => ({ titulo: r.titulo, grupos: r.n, cerrada: cerr.has(r.titulo) }));
  return { practicas };
}, 'practicas_lista');

app.put('/api/instructor/practicas_cerradas', async (c) => {
  await instructor(c);
  const d = await c.json<Row>();
  const t = String(d.titulo || '').trim();
  if (!t) return error('Falta el nombre del ejercicio.', 400);
  const cerr = await cerradas();
  if (d.cerrada) cerr.add(t);
  else cerr.delete(t);
  const lista = [...cerr].sort();
  await db.run("INSERT INTO settings(clave, valor) VALUES('practicas_cerradas', ?) ON CONFLICT (clave) DO UPDATE SET valor=excluded.valor", pyDumps(lista));
  return { ok: true, cerradas: lista };
}, 'practicas_poner');

app.reemplazar('revision', (anterior) => async (c) => {
  const out = await anterior(c);
  const cerr = await cerradas();
  if (!cerr.size) return out;
  const { status, datos } = await leerSalida(out);
  if (status !== 200 || !datos) return out;
  for (const emp of datos.empresas || []) {
    const fuera = new Set((emp.ejercicios || []).filter((e: Row) => cerr.has(e.titulo)).map((e: Row) => e.id));
    emp.ejercicios = (emp.ejercicios || []).filter((e: Row) => !fuera.has(e.id));
    emp.respuestas = (emp.respuestas || []).filter((r: Row) => !fuera.has(r.exercise_id));
  }
  datos.cerradas = [...cerr].sort();
  return json(datos);
});

type Config = { limite: number | null; ver_correcto: boolean; origen: string; propio: Row; grupo: Row; global: Row };

async function filasConfig() {
  return new Map((await db.all('SELECT * FROM correccion_config')).map((r) => [`${r.company_id}/${r.user_id}`, { ...r }]));
}

async function config(cid: number, uid: number, todas?: Map<string, Row>): Promise<Config> {
  todas = todas ?? (await filasConfig());
  let lim: number | null = LIMITE_DEFECTO;
  let ver: unknown = 0;
  let origen = LIMITE_DEFECTO === null ? 'el sistema (sin límite)' : `el sistema (${LIMITE_DEFECTO} por ejercicio)`;
  for (const [clave, nom] of [['0/0', 'todos los grupos'], [`${cid}/0`, 'el grupo'], [`${cid}/${uid}`, 'este aprendiz']]) {
    const f = todas.get(clave);
    if (!f) continue;
    if (f.limite !== null) [lim, origen] = [f.limite < 0 ? null : f.limite, nom];
    if (f.ver_correcto !== null) ver = f.ver_correcto;
  }
  // 2026-12-06: sin límite (el aprendiz corrige las veces que necesite), aunque haya algo configurado.
  [lim, origen] = [null, 'sin límite (2026-12-06: el aprendiz corrige las veces que necesite)'];
  return { limite: lim, ver_correcto: !!ver, origen, propio: todas.get(`${cid}/${uid}`) || {}, grupo: todas.get(`${cid}/0`) || {}, global: todas.get('0/0') || {} };
}

async function uso(eid: number, uid: number) {
  const r = await db.get('SELECT usadas, extra FROM correccion_uso WHERE exercise_id=? AND user_id=?', eid, uid);
  return r ? { usadas: r.usadas as number, extra: r.extra as number } : { usadas: 0, extra: 0 };
}
const quedan = (cfg: Config, us: { usadas: number; extra: number }) => (cfg.limite === null ? null : Math.max(0, cfg.limite + us.extra - us.usadas));

async function primera(eid: number, uid: number) {
  return new Map((await db.all('SELECT k, t FROM resp_primera WHERE exercise_id=? AND user_id=?', eid, uid)).map((r) => [r.k as string, r.t as string]));
}
async function marcarPrimeras(eid: number, uid: number, data: Row, antes: Row) {
  const t = now();
  for (const [k, v] of Object.entries(data)) {
    if (v !== null && v !== '' && (antes[k] === undefined || antes[k] === null || antes[k] === '')) {
      await db.run('INSERT INTO resp_primera(exercise_id, user_id, k, t) VALUES(?,?,?,?) ON CONFLICT DO NOTHING', eid, uid, k, t);
    }
  }
}
const corteGracia = () => utcIso(new Date(Date.now() - GRACIA_MIN * 60_000));

app.get('/api/miserrores', async (c) => {
  const u = await login(c);
  let a: Row;
  if (u.role === 'instructor') {
    const uid = pyInt(c.args.get('uid') || 0) || 0;
    const r = await db.get('SELECT id, nombre, role, company_id FROM users WHERE id=?', uid);
    if (!r || r.role !== 'aprendiz') return error('Aprendiz no encontrado.', 404);
    a = { ...r };
  } else a = { id: u.id, nombre: u.nombre, company_id: u.company_id };
  const cid = a.company_id;
  if (!cid) return error('Todavía no perteneces a un Grupo Colaborativo.', 400);
  const emp = await db.get('SELECT id, nombre, grupo FROM companies WHERE id=?', cid);
  const cerr = await cerradas();
  const exs: Row[] = [];
  for (const e of await db.all('SELECT id, tipo, titulo, data, updated_at FROM exercises WHERE company_id=? ORDER BY id', cid)) {
    if (cerr.has(e.titulo)) continue;
    const data: Row = pyLoads<Row>(e.data || '{}', {}) || {};
    exs.push({ id: e.id, tipo: e.tipo, titulo: e.titulo, data, curso_ref: data.curso_ref ?? null });
  }
  const resp: Row = {};
  for (const r of await db.all('SELECT exercise_id, data, updated_at FROM respuestas WHERE user_id=?', a.id)) {
    const data = pyLoads<unknown>(r.data || '{}', undefined);
    if (data !== undefined) resp[r.exercise_id] = { data, updated_at: r.updated_at };
  }
  const cl: Row = {};
  for (const r of await db.all('SELECT ref, data FROM claves WHERE company_id=?', cid)) cl[r.ref] = { data: pyLoads(r.data || '{}', {}) };
  const usos: Row = {};
  for (const e of exs) usos[e.id] = await uso(e.id, a.id);
  const out: Row = {
    empresa: emp ? { ...emp } : null, aprendiz: { id: a.id, nombre: a.nombre }, ejercicios: exs, respuestas: resp,
    claves: cl, config: await config(cid, a.id), uso: usos, gracia_min: GRACIA_MIN,
  };
  if (u.role === 'instructor') out.compas = await aprendices(cid);
  return out;
}, 'mis_errores_datos');

app.put('/api/miserrores/<int:eid>', async (c) => {
  const u = await login(c);
  const eid = Number(c.params.eid);
  const e = await getExercise(eid);
  const d = await c.json<Row>();
  const instr = u.role === 'instructor';
  let uid: number, nombre: string;
  if (instr) {
    uid = pyInt(d.uid || 0) || 0;
    const a = await db.get('SELECT id, nombre, role, company_id FROM users WHERE id=?', uid);
    if (!a || a.role !== 'aprendiz' || a.company_id !== e.company_id) return error('Ese aprendiz no es de este grupo.', 400);
    nombre = a.nombre;
  } else {
    if (!(await canEdit(c, e.company_id))) return error('No puedes trabajar en este ejercicio.', 403);
    [uid, nombre] = [u.id, u.nombre];
  }
  const cambios: Row = esDict(d.cambios) ? d.cambios : {};
  const data = await leerResp(eid, uid);
  const antes = { ...data };
  const detalle: string[] = [];
  let reescritos = 0;
  const etqs: Row = d.etiquetas || {};
  for (const [k0, v] of Object.entries(cambios)) {
    const k = String(k0).slice(0, 80);
    const nuevo = textoValor(v);
    const viejo = data[k] === undefined || data[k] === null || data[k] === '' ? '' : pyStr(data[k]);
    if (nuevo === viejo) continue;
    if (viejo) reescritos++;
    if (nuevo) data[k] = nuevo;
    else delete data[k];
    detalle.push(`${String(etqs[k] || k).slice(0, 80)}: ${viejo || '(vacío)'} → ${nuevo || '(vacío)'}`);
  }
  if (!detalle.length) return { ok: true, cambios: 0, uso: await uso(eid, uid) };
  const cfg = await config(e.company_id, uid);
  const us = await uso(eid, uid);
  const cuenta = !instr && !corrigiendo(c) && reescritos > 0 && cfg.limite !== null;
  if (cuenta && cfg.limite !== null && (quedan(cfg, us) ?? 0) <= 0) {
    const totC = cfg.limite + us.extra;
    return json({
      error: `Ya usó ${totC === 1 ? 'su corrección' : 'sus ' + totC + ' correcciones'} de este ejercicio. Pídale al instructor que le dé otra oportunidad.`,
      sin_correcciones: true, uso: us,
    }, 403);
  }
  await guardarResp(eid, uid, data, pyInt(d.correctas || 0), pyInt(d.total || 0));
  await marcarPrimeras(eid, uid, data, antes);
  if (cuenta) {
    await db.run('INSERT INTO correccion_uso(exercise_id, user_id, usadas, extra, actualizado) VALUES(?,?,1,0,?) ' +
      'ON CONFLICT (exercise_id, user_id) DO UPDATE SET usadas=correccion_uso.usadas+1, actualizado=excluded.actualizado', eid, uid, now());
  }
  await log(c, e.company_id, instr ? 'corrigió en «Mis errores» de ' + nombre : 'corrigió en «Mis errores»', detalle.join(' · ').slice(0, 1500), eid);
  const usDespues = await uso(eid, uid);
  return { ok: true, cambios: detalle.length, uso: usDespues, quedan: quedan(cfg, usDespues) };
}, 'mis_errores_guardar');

/** int() estricto de Python para lo que escribe el instructor. */
function enteroEstricto(v: unknown): number {
  if (typeof v === 'boolean') return +v;
  if (typeof v === 'number') return Math.trunc(v);
  const s = String(v);
  if (/^\s*[+-]?\d+\s*$/.test(s)) return parseInt(s, 10);
  throw new TypeError('no es entero');
}
function numONone(v: unknown): number | null {
  if (v === null || v === undefined || v === '' || v === 'heredar') return null;
  if (v === 'sin') return -1;
  return Math.max(0, enteroEstricto(v));
}

app.get('/api/instructor/correcciones', async (c) => {
  await instructor(c);
  const todas = await filasConfig();
  const usos = new Map<number, { usadas: number; extra: number }>();
  for (const r of await db.all('SELECT exercise_id, user_id, usadas, extra FROM correccion_uso')) {
    const x = usos.get(r.user_id) || { usadas: 0, extra: 0 };
    x.usadas += r.usadas;
    x.extra += r.extra;
    usos.set(r.user_id, x);
  }
  const grupos = [];
  for (const emp of await db.all('SELECT id, nombre, grupo FROM companies ORDER BY nombre')) {
    const aps = [];
    for (const a of await aprendices(emp.id)) {
      const cfg = await config(emp.id, a.id, todas);
      aps.push({ id: a.id, nombre: a.nombre, limite: cfg.limite, origen: cfg.origen, ver_correcto: cfg.ver_correcto, propio: cfg.propio, uso: usos.get(a.id) || { usadas: 0, extra: 0 } });
    }
    grupos.push({ id: emp.id, nombre: emp.nombre, grupo: emp.grupo, config: todas.get(`${emp.id}/0`) || {}, aprendices: aps });
  }
  return { grupos, global_: todas.get('0/0') || {}, gracia_min: GRACIA_MIN };
}, 'correcciones_resumen');

app.put('/api/instructor/correcciones/config', async (c) => {
  await instructor(c);
  const d = await c.json<Row>();
  const cid = pyInt(d.company_id || 0) || 0, uid = pyInt(d.user_id || 0) || 0;
  const f = await db.get('SELECT limite, ver_correcto FROM correccion_config WHERE company_id=? AND user_id=?', cid, uid);
  let lim = f ? f.limite : null;
  let ver = f ? f.ver_correcto : null;
  if ('limite' in d) {
    try {
      lim = numONone(d.limite);
    } catch {
      return error('Escriba un número entero de correcciones (0, 1, 2…), o déjelo vacío.', 400);
    }
  }
  if ('ver_correcto' in d) {
    const v = d.ver_correcto;
    ver = v === null || v === '' || v === 'heredar' ? null : v === 1 || v === true || v === '1' || v === 'si' ? 1 : 0;
  }
  await db.run('INSERT INTO correccion_config(company_id, user_id, limite, ver_correcto, actualizado) VALUES(?,?,?,?,?) ' +
    'ON CONFLICT (company_id, user_id) DO UPDATE SET limite=excluded.limite, ver_correcto=excluded.ver_correcto, actualizado=excluded.actualizado',
    cid, uid, lim, ver, now());
  const quien = !cid ? 'todos los grupos' : !uid ? 'el grupo' : 'un aprendiz';
  const txt = lim === null || lim === -1 ? 'sin límite' : `${lim} por ejercicio`;
  await log(c, cid || null, 'cambió el límite de correcciones', `${quien}: ${txt}; ver valor correcto: ${ver === null ? 'hereda' : ver ? 'sí' : 'no'}`);
  return { ok: true };
}, 'correcciones_config');

app.post('/api/instructor/correcciones/extra', async (c) => {
  await instructor(c);
  const d = await c.json<Row>();
  const uid = pyInt(d.user_id || 0) || 0;
  const a = await db.get("SELECT id, nombre, company_id FROM users WHERE id=? AND role='aprendiz'", uid);
  if (!a) return error('Aprendiz no encontrado.', 404);
  const eids = d.exercise_id ? [pyInt(d.exercise_id)]
    : (await db.all('SELECT id FROM exercises WHERE company_id=?', a.company_id)).map((r) => r.id as number);
  const n = pyInt(d.n || 0) || 0;
  for (const eid of eids) {
    if (d.reiniciar) {
      await db.run('INSERT INTO correccion_uso(exercise_id, user_id, usadas, extra, actualizado) VALUES(?,?,0,0,?) ' +
        'ON CONFLICT (exercise_id, user_id) DO UPDATE SET usadas=0, extra=0, actualizado=excluded.actualizado', eid, uid, now());
    } else {
      await db.run('INSERT INTO correccion_uso(exercise_id, user_id, usadas, extra, actualizado) VALUES(?,?,0,?,?) ' +
        'ON CONFLICT (exercise_id, user_id) DO UPDATE SET extra=correccion_uso.extra+excluded.extra, actualizado=excluded.actualizado', eid, uid, n, now());
    }
  }
  await log(c, a.company_id, d.reiniciar ? 'reinició las correcciones de ' + a.nombre : 'dio más correcciones a ' + a.nombre, n ? `+${n}` : '');
  return { ok: true };
}, 'correcciones_extra');

// El paso normal respeta el límite: lo escrito hace más de GRACIA_MIN minutos se cambia solo desde «Mis errores».
app.reemplazar('guardar_respuestas', (vista0: Manejador) => async (c: Ctx) => {
  const u = await currentUser(c);
  if (!u || u.role !== 'aprendiz' || corrigiendo(c)) return vista0(c);
  const eid = Number(c.params.eid);
  const e = await getExercise(eid);
  if (!(await canEdit(c, e.company_id))) return error('No puedes trabajar en este ejercicio.', 403);
  const d = await c.json<Row>();
  const bruto: Row = esDict(d.data) ? d.data : {};
  const data: Row = Object.fromEntries(Object.entries(bruto).filter(([, v]) => v !== null && v !== '')
    .map(([k, v]) => [String(k).slice(0, 80), pyStr(v).slice(0, 60)]));
  const antes = await leerResp(eid, u.id);
  const cfg = await config(e.company_id, u.id);
  const bloqueadas: Row = {};
  if (cfg.limite !== null) {
    const prim = await primera(eid, u.id);
    const corte = corteGracia();
    for (const [k, viejo] of Object.entries(antes)) {
      if (viejo === null || viejo === '' || data[k] === viejo) continue;
      const t = prim.get(k);
      if (t === undefined || t < corte) {
        bloqueadas[k] = viejo;
        data[k] = viejo;
      }
    }
  }
  const ok = pyInt(d.correctas || 0), tot = pyInt(d.total || 0);
  const ant = await db.get('SELECT correctas, total FROM respuestas WHERE exercise_id=? AND user_id=?', eid, u.id);
  await guardarResp(eid, u.id, data, ok, tot);
  await marcarPrimeras(eid, u.id, data, antes);
  if (tot && ok >= tot && !Object.keys(bloqueadas).length && !(ant && ant.total && ant.correctas >= ant.total)) {
    await log(c, e.company_id, 'cuadró todos sus cálculos', e.titulo, eid);
  }
  const out: Row = { ok: true, avance: await avanceEjercicio(eid, e.company_id) };
  if (Object.keys(bloqueadas).length) {
    out.bloqueadas = bloqueadas;
    out.quedan = quedan(cfg, await uso(eid, u.id));
  }
  return out;
});

// v12.16: el paso dice ANTES de escribir qué casillas están con candado (solo si hay límite).
app.get('/api/ejercicios/<int:eid>/candados', async (c) => {
  const u = await login(c);
  const eid = Number(c.params.eid);
  const e = await getExercise(eid);
  if (!u || u.role !== 'aprendiz' || corrigiendo(c)) return { limite: null, keys: [] };
  const cfg = await config(e.company_id, u.id);
  if (cfg.limite === null) return { limite: null, keys: [] };
  const prim = await primera(eid, u.id);
  const corte = corteGracia();
  const antes = await leerResp(eid, u.id);
  const keys = Object.entries(antes).filter(([k, v]) => v !== null && v !== '' && (!prim.has(k) || prim.get(k)! < corte)).map(([k]) => k);
  return { limite: cfg.limite, quedan: quedan(cfg, await uso(eid, u.id)), keys, gracia_min: GRACIA_MIN };
}, 'candados_paso');

// ================================================================ clave_privada.py (Etapa 2): la clave se queda en el servidor
// Comparación igual que calc.js · Costos.aceptado.
function parseNum(s: unknown): number {
  if (typeof s === 'boolean') return NaN;
  if (typeof s === 'number') return s;
  if (s === null || s === undefined) return NaN;
  let t = String(s).trim().replace(/[\s$%]/g, '');
  if (!t) return NaN;
  let neg = false;
  if (/^\(.*\)$/.test(t)) [neg, t] = [true, t.slice(1, -1)];
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
  else if ((t.match(/\./g) || []).length > 1 || /^-?\d{1,3}\.\d{3}$/.test(t)) t = t.replace(/\./g, '');
  let x: number;
  if (t === '') x = 0;
  else if (/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(t)) x = parseFloat(t);
  else return NaN;
  return neg ? -x : x;
}

function decimales(s: unknown): number {
  if (typeof s === 'number') {
    const m = /\.(\d+)/.exec(Number.isInteger(s) ? String(s) : pyFloatRepr(s));
    return m ? m[1].length : 0;
  }
  const t = pyStr(s).trim().replace(/[\s$%()]/g, '');
  if (t.includes(',')) return (/^\d*/.exec(t.split(',')[1]) || [''])[0].length;
  if ((t.match(/\./g) || []).length > 1 || /^-?\d{1,3}\.\d{3}$/.test(t)) return 0;
  const m = /\.(\d+)/.exec(t);
  return m ? m[1].length : 0;
}

const finito = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);

function igual(escrito: unknown, correcto: unknown) {
  const a = parseNum(escrito);
  const b = finito(correcto) ? correcto : parseNum(correcto);
  if (!(Number.isFinite(a) && finito(b))) return false;
  const d = Math.min(decimales(escrito), 8);
  return Math.abs(a - b) <= 0.5 * 10 ** -d + 1e-9 * Math.max(1, Math.abs(b));
}

function aceptado(escrito: unknown, it: Row) {
  const b = it.v;
  if (igual(escrito, b)) return true;
  if ((it.kind || 'money') !== 'money') return false;
  const a = parseNum(escrito);
  if (!(Number.isFinite(a) && finito(b))) return false;
  const cerca = (x: unknown) => finito(x) && Math.abs(a - x) <= 2 + 1e-9 * Math.abs(x);
  return cerca(b) || cerca(it.v0) || cerca(it.v2);
}

const vacio = (v: unknown) => v === null || v === undefined || pyStr(v).trim() === '';

function revisar(pasos: Row[], man: Row, conValor: boolean) {
  man = man || {};
  let ok = 0, tot = 0, vacios = 0;
  const out = [];
  for (const p of pasos) {
    const items = [];
    for (const it of p.items || []) {
      const m = man[it.key];
      const st = vacio(m) ? 'vacio' : aceptado(m, it) ? 'ok' : 'mal';
      const x: Row = { key: it.key, label: it.label || it.key, kind: it.kind || 'money', mio: m ?? null, st, propio: false };
      if (conValor) x.correcto = it.v ?? null;
      items.push(x);
    }
    if (!items.length) continue;
    const o = items.filter((x) => x.st === 'ok').length;
    ok += o;
    tot += items.length;
    vacios += items.filter((x) => x.st === 'vacio').length;
    out.push({ n: p.n ?? null, titulo: p.titulo || '', items, ok: o, tot: items.length });
  }
  return { pasos: out, ok, tot, vacios, conClave: true };
}

/** sha1(MOTOR | json.dumps(data, sort_keys=True)) sobre el texto guardado, como en Python. */
function huella(texto: string | null) {
  let base = '{}';
  try {
    const v = JSON.parse(texto || '{}');
    if (v && (typeof v !== 'object' || Object.keys(v).length)) base = pyDumpsOrdenado(texto!);
  } catch {
    base = '{}';
  }
  return createHash('sha1').update(MOTOR + '|' + base, 'utf8').digest('hex');
}

const refDe = (e: Row, data: Row) => (e.tipo === 'fabrica' ? 'fabrica' : (data || {}).curso_ref || `ex${e.id}`);

async function verCorrecto(cid: number, uid: number) {
  let ver: unknown = 0;
  for (const [a, b] of [[0, 0], [cid, 0], [cid, uid]]) {
    const f = await db.get('SELECT ver_correcto FROM correccion_config WHERE company_id=? AND user_id=?', a, b);
    if (f && f.ver_correcto !== null) ver = f.ver_correcto;
  }
  return !!ver;
}

/** ref → texto JSON guardado de la clave. */
async function clavesDe(cid: number) {
  return new Map((await db.all('SELECT ref, data FROM claves WHERE company_id=?', cid)).map((r) => [r.ref as string, (r.data as string) || '{}']));
}

async function veredicto(cid: number, e: Row, data: Row, claves: Map<string, string>, man: Row, conValor: boolean) {
  const ref = refDe(e, data);
  if (!claves.has(ref)) return null;
  const r = await db.get('SELECT hash, pasos FROM claves_res WHERE company_id=? AND ref=? AND tipo=?', cid, ref, e.tipo);
  if (!r || r.hash !== huella(claves.get(ref)!)) return { pendiente: true };
  const pasos = pyLoads<Row[] | undefined>(r.pasos || '[]', undefined);
  if (!Array.isArray(pasos)) return { pendiente: true };
  return revisar(pasos, man, conValor);
}

const esAprendiz = async (c: Ctx) => {
  const u = await currentUser(c);
  return !!u && u.role !== 'instructor';
};

// Como en Flask: las vistas devuelven errores como (jsonify(...), 4xx) y el envoltorio de clave_privada mira el
// status_code del Response (200), así que al aprendiz esos errores le llegan con 200 y lo que agrega el envoltorio.
app.reemplazar('mis_errores_datos', (anterior) => async (c) => {
  const out = await anterior(c);
  if (!(await esAprendiz(c))) return out;
  const { datos } = await leerSalida(out);
  if (!datos) return out;
  delete datos.claves; // nunca sale la clave hacia el aprendiz
  const u = (await currentUser(c))!;
  const cid = (datos.empresa || {}).id;
  if (!cid) return json(datos);
  const claves = await clavesDe(cid);
  const ver = await verCorrecto(cid, u.id);
  const vered: Row = {};
  for (const e of datos.ejercicios || []) vered[String(e.id)] = await veredicto(cid, e, e.data || {}, claves, await leerResp(e.id, u.id), ver);
  datos.veredictos = vered;
  datos.clave_privada = true;
  return json(datos);
});

app.reemplazar('mis_errores_guardar', (anterior) => async (c) => {
  const out = await anterior(c);
  if (!(await esAprendiz(c))) return out;
  const { datos } = await leerSalida(out);
  if (!datos) return out;
  const u = (await currentUser(c))!;
  const eid = Number(c.params.eid);
  const e = await getExercise(eid);
  const cid = e.company_id;
  datos.veredicto = await veredicto(cid, e, pyLoads<Row>(e.data || '{}', {}) || {}, await clavesDe(cid), await leerResp(eid, u.id), await verCorrecto(cid, u.id));
  return json(datos);
});

app.post('/api/miserrores/<int:eid>/comprobar', async (c) => {
  await login(c);
  const eid = Number(c.params.eid);
  const e = await getExercise(eid);
  const co = await getCompany(e.company_id);
  if (!(await canView(c, co))) return error('No tienes acceso a este ejercicio.', 403);
  const d = await c.json<Row>();
  const valores: Row = esDict(d.valores) ? d.valores : {};
  const data = pyLoads<Row>(e.data || '{}', {}) || {};
  const ref = refDe(e, data);
  const claves = await clavesDe(e.company_id);
  if (!claves.has(ref)) return { sin_clave: true, resultado: {} };
  const r = await db.get('SELECT hash, pasos FROM claves_res WHERE company_id=? AND ref=? AND tipo=?', e.company_id, ref, e.tipo);
  if (!r || r.hash !== huella(claves.get(ref)!)) return { pendiente: true, resultado: {} };
  const items = new Map<string, Row>();
  for (const p of pyLoads<Row[]>(r.pasos || '[]', [])) for (const it of p.items || []) items.set(String(it.key), it);
  const resultado: Row = {};
  for (const [key, v] of Object.entries(valores).slice(0, 200)) {
    const it = items.get(String(key));
    if (it !== undefined && !vacio(v)) resultado[String(key)] = aceptado(pyStr(v).slice(0, 60), it);
  }
  return { resultado };
}, 'mis_errores_comprobar');

app.get('/api/claves_res/pendientes', async (c) => {
  await instructor(c);
  const hechas = new Map((await db.all('SELECT company_id, ref, tipo, hash FROM claves_res')).map((r) => [`${r.company_id}\u0000${r.ref}\u0000${r.tipo}`, r.hash]));
  const tipos = new Map<string, Set<string>>();
  for (const e of await db.all('SELECT id, company_id, tipo, data FROM exercises')) {
    const k = `${e.company_id}\u0000${refDe(e, pyLoads<Row>(e.data || '{}', {}) || {})}`;
    if (!tipos.has(k)) tipos.set(k, new Set());
    tipos.get(k)!.add(e.tipo);
  }
  const out = [];
  for (const r of await db.all('SELECT company_id, ref, data FROM claves')) {
    const data = pyLoads<Row>(r.data || '{}', {});
    const h = huella(r.data || '{}');
    for (const t of [...(tipos.get(`${r.company_id}\u0000${r.ref}`) || [])].sort()) {
      if (hechas.get(`${r.company_id}\u0000${r.ref}\u0000${t}`) !== h) out.push({ cid: r.company_id, ref: r.ref, tipo: t, hash: h, data });
    }
  }
  return { pendientes: out.slice(0, 60), total: out.length };
}, 'claves_res_pendientes');

app.put('/api/claves_res', async (c) => {
  await instructor(c);
  const d = await c.json<Row>();
  let n = 0;
  for (const x of (Array.isArray(d.lista) ? d.lista : []).slice(0, 60)) {
    if (!esDict(x) || !('cid' in x) || !('ref' in x) || !('tipo' in x) || !('hash' in x)) continue;
    const cid = pyInt(x.cid);
    if (Number.isNaN(cid)) continue;
    const pasos = Array.isArray(x.pasos) ? x.pasos : [];
    await db.run('INSERT INTO claves_res(company_id, ref, tipo, hash, pasos, updated_at) VALUES(?,?,?,?,?,?) ' +
      'ON CONFLICT (company_id, ref, tipo) DO UPDATE SET hash=excluded.hash, pasos=excluded.pasos, updated_at=excluded.updated_at',
      cid, pyStr(x.ref).slice(0, 40), pyStr(x.tipo).slice(0, 30), pyStr(x.hash).slice(0, 60), pyDumps(pasos), now());
    n++;
  }
  return { ok: true, guardadas: n };
}, 'claves_res_guardar');

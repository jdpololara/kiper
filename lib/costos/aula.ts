/**
 * Aula común instalada en Costos (aula_comun.instalar(globals(), "costos")) y la gestión de prácticas de Costos
 * (instalar_practicas_costos): crear, eliminar y desactivar prácticas. En Costos cada Grupo Colaborativo tiene su
 * copia del ejercicio; una «práctica» = todos los ejercicios con la misma referencia c_<curso_ref o tipo>.
 */
import { instalarAula, type Actividad, claveRes, type UsuarioAula } from '@/lib/comun/aula';
import { db, type Row } from '@/lib/server/db';
import { pyDumps, pyLoads } from '@/lib/server/py';
import { error, json } from '@/lib/server/taller-app';
import { app, corrigiendo, currentUser, log, now, setting, TIPOS } from './base';

const refDe = (tipo: string, dataTxt: string | null) => 'c_' + ((pyLoads<Row>(dataTxt || '{}', {}) || {}).curso_ref || tipo);

const { desactivadas } = instalarAula(app, {
  taller: 'costos',
  usuario: async (c) => (await currentUser(c)) as UsuarioAula | null,
  esInstr: async (_c, u) => !!u && u.role === 'instructor',
  ambito: async () => 0,
  gruposDelAmbito: async () => (await db.all('SELECT id, nombre FROM companies ORDER BY nombre')).map((r) => ({ ...r })),
  aprendicesDe: async (gr) => (await db.all("SELECT id, username, nombre FROM users WHERE company_id=? AND role='aprendiz' ORDER BY nombre", gr)).map((r) => ({ ...r })),
  async resultadosGrupo(gr, aps, acts, res) {
    for (const e of await db.all('SELECT id, tipo, titulo, data FROM exercises WHERE company_id=? ORDER BY id', gr.id)) {
      const d: Row = pyLoads<Row>(e.data || '{}', {}) || {};
      const ref = 'c_' + (d.curso_ref || e.tipo || String(e.id));
      if (!acts.has(ref)) acts.set(ref, { ref, titulo: e.titulo || e.tipo, fecha: '', publicado: 1, cerrada: 0, orden: e.id } as Actividad);
      const rr = new Map((await db.all('SELECT user_id, correctas, total FROM respuestas WHERE exercise_id=?', e.id)).map((r) => [r.user_id, r]));
      for (const a of aps) {
        const r = rr.get(a.id);
        if (r && r.total) res.set(claveRes(a.username, ref), [r.correctas || 0, r.total, true]);
      }
    }
  },
  async ejerciciosParaTalleres(_c, u, instr, des) {
    const ejs = [];
    const vistos = new Set<string>();
    const filas = instr
      ? await db.all('SELECT id, tipo, titulo, data FROM exercises ORDER BY id')
      : await db.all('SELECT id, tipo, titulo, data FROM exercises WHERE company_id=? ORDER BY id', u.company_id ?? null);
    for (const e of filas) {
      const ref = refDe(e.tipo, e.data);
      if (!vistos.has(ref) && (instr || !des.has(ref))) {
        vistos.add(ref);
        ejs.push({ ref, titulo: e.titulo || e.tipo, id: e.id, desactivada: des.has(ref) });
      }
    }
    return ejs;
  },
});

// ====================================================================== prácticas de Costos (2026-12-04)
const PROPIAS = new Set(['c_fabrica', 'c_mes1', 'c_mes2', 'c_estandar', 'c_abc']); // las del Plan de clases (Mi Fábrica)
const ocultas = () => desactivadas(0);

async function aprendizSinCorregir(c: Parameters<typeof currentUser>[0]) {
  const u = await currentUser(c);
  return !!u && u.role !== 'instructor' && !corrigiendo(c);
}
const DESACTIVADA = 'Esta práctica está desactivada por el instructor.';

// El aprendiz no ve las prácticas desactivadas (lista, tablero, abrirla, empezarla).
app.beforeRequest(async (c) => {
  const p = c.ruta;
  if (!p.startsWith('/api/') || !(await aprendizSinCorregir(c))) return;
  let des: Map<string, string> | null = null;
  let m = /^\/api\/ejercicios\/(\d+)(\/.*)?$/.exec(p);
  if (m) {
    const r = await db.get('SELECT tipo, data FROM exercises WHERE id=?', Number(m[1]));
    des = await ocultas();
    if (r && des.has(refDe(r.tipo, r.data))) return error(DESACTIVADA, 403);
  }
  m = /^\/api\/empresas\/\d+\/ejercicios$/.exec(p);
  if (m && c.req.method === 'POST') {
    const d = await c.json<Row>();
    const ref = 'c_' + (((d.data || {}).curso_ref) || String(d.tipo ?? ''));
    if ((des ?? (await ocultas())).has(ref)) return error(DESACTIVADA, 403);
  }
});

app.afterRequest(async (c, resp) => {
  const p = c.ruta;
  if (c.req.method !== 'GET' || resp.status !== 200 || !(resp.headers.get('content-type') || '').includes('json')) return;
  if (!(/^\/api\/empresas\/\d+$/.test(p) || p === '/api/tablero' || p === '/api/evaluacion')) return;
  if (!(await aprendizSinCorregir(c))) return;
  const des = await ocultas();
  if (!des.size) return;
  const d: Row = await resp.clone().json();
  let ids: Set<number> | null = null;
  const ocultaId = async (eid: number) => {
    if (!ids) ids = new Set((await db.all('SELECT id, tipo, data FROM exercises')).filter((r) => des.has(refDe(r.tipo, r.data))).map((r) => r.id));
    return ids.has(eid);
  };
  const filtrar = async <T extends Row>(xs: T[], fn: (x: T) => Promise<boolean>) => {
    const out: T[] = [];
    for (const x of xs) if (!(await fn(x))) out.push(x);
    return out;
  };
  if ('lista_ejercicios' in d) {
    d.lista_ejercicios = await filtrar(d.lista_ejercicios, (e) => ocultaId(e.id));
    if ('lista_imagenes' in d) d.lista_imagenes = await filtrar(d.lista_imagenes, async (i) => !!i.exercise_id && (await ocultaId(i.exercise_id)));
  }
  for (const emp of d.empresas || []) {
    if (emp && typeof emp === 'object' && 'ejercicios' in emp) emp.ejercicios = await filtrar(emp.ejercicios, (e: Row) => ocultaId(e.id));
  }
  if ('asignados' in d) d.asignados = await filtrar(d.asignados, (e) => ocultaId(e.id));
  if ('actividad' in d) d.actividad = await filtrar(d.actividad, async (a) => !!a.exercise_id && (await ocultaId(a.exercise_id)));
  const h = new Headers(resp.headers);
  h.delete('content-length');
  return new Response(JSON.stringify(d), { status: resp.status, headers: h });
});

// ---------------- el instructor: lista, crear, eliminar
const soloInstr = async (c: Parameters<typeof currentUser>[0]) => {
  const u = await currentUser(c);
  return u && u.role === 'instructor' ? u : null;
};
const empresaEjemplo = async () => parseInt((await setting('empresa_ejemplo')) || '0', 10) || 0;

app.get('/api/aula/costos/practicas', async (c) => {
  if (!(await soloInstr(c))) return error('Solo el instructor', 403);
  const des = await ocultas();
  const ej = await empresaEjemplo();
  const emps = (await db.all(`SELECT c.id, c.nombre, c.grupo, (SELECT COUNT(*) FROM users u WHERE u.company_id=c.id AND u.role='aprendiz') aprendices
    FROM companies c ORDER BY c.nombre`)).map((r): Row => ({ ...r, aprendices: Number(r.aprendices), ejemplo: r.id === ej }));
  const nom = new Map(emps.map((e) => [e.id, e.nombre]));
  const pr = new Map<string, Row>();
  for (const r of await db.all('SELECT id, company_id, tipo, titulo, data, updated_at FROM exercises ORDER BY id')) {
    const ref = refDe(r.tipo, r.data);
    if (!pr.has(ref)) {
      pr.set(ref, {
        ref, titulo: r.titulo, tipo: r.tipo, tipo_nombre: TIPOS[r.tipo] ?? r.tipo, plan: PROPIAS.has(ref), creada: /^c_pr\d+$/.test(ref),
        evaluacion: ref === 'c_evaluacion', activa: !des.has(ref), ejercicios: [],
      });
    }
    const x = pr.get(ref)!;
    if (r.company_id !== ej && x.ejercicios.every((e: Row) => e.ejemplo)) x.titulo = r.titulo;
    x.ejercicios.push({ id: r.id, empresa_id: r.company_id, empresa: nom.get(r.company_id) ?? '?', titulo: r.titulo, ejemplo: r.company_id === ej, actualizado: r.updated_at });
  }
  const orden = ['c_fabrica', 'c_mes1', 'c_mes2', 'c_estandar', 'c_abc'];
  const pos = (ref: string) => (orden.includes(ref) ? orden.indexOf(ref) : 99);
  const lista = [...pr.values()].sort((a, b) => pos(a.ref) - pos(b.ref) || a.ejercicios[0].id - b.ejercicios[0].id);
  const fuentes = (await db.all('SELECT id, company_id, tipo, titulo FROM exercises ORDER BY company_id<>?, id', ej))
    .map((r) => ({ id: r.id, titulo: r.titulo, tipo: r.tipo, empresa: nom.get(r.company_id) ?? '?' }));
  const banco = (await db.all('SELECT id, tipo, titulo FROM banco ORDER BY tipo, id')).map((r) => ({ ...r }));
  return json({ practicas: lista, empresas: emps, fuentes, banco, tipos: TIPOS });
}, 'aula_costos_practicas');

function limpiarData(data: unknown) {
  const d: Row = JSON.parse(JSON.stringify(data || {}));
  for (const k of ['manual', 'notas', 'evaluacion']) delete d[k];
  d.manual = {};
  d.notas = {};
  return d;
}

/** "%y%m%d%H%M%S" (hora del servidor; PythonAnywhere estaba en UTC). */
const marcaHora = () => Number(new Date().toISOString().replace(/\D/g, '').slice(2, 14));

app.post('/api/aula/costos/practicas', async (c) => {
  const u = await soloInstr(c);
  if (!u) return error('Solo el instructor', 403);
  const d = await c.json<Row>();
  const titulo = String(d.titulo ?? '').trim().slice(0, 150);
  if (titulo.length < 3) return error('Escriba el nombre de la práctica');
  const refExistente = String(d.ref || '');
  const f: Row = d.fuente || {};
  let tipo: string | undefined = d.tipo;
  let base: unknown;
  if (f.clase === 'ejercicio') {
    const r = await db.get('SELECT tipo, data FROM exercises WHERE id=?', parseInt(f.id || 0, 10) || 0);
    if (!r) return error('No encontré el ejercicio para copiar');
    [tipo, base] = [r.tipo, pyLoads(r.data || '{}', {})];
  } else if (f.clase === 'banco') {
    const r = await db.get('SELECT tipo, data FROM banco WHERE id=?', parseInt(f.id || 0, 10) || 0);
    if (!r) return error('No encontré ese ejercicio del banco');
    [tipo, base] = [r.tipo, pyLoads(r.data || '{}', {})];
  } else base = d.data || {};
  if (!tipo || !(tipo in TIPOS)) return error('Escoja el sistema de costeo');
  const datos = limpiarData(base);
  let cref: string;
  if (refExistente && /^c_[\p{L}\p{N}_-]+$/u.test(refExistente) && !PROPIAS.has(refExistente)) cref = refExistente.slice(2);
  else {
    const usados = (await db.all('SELECT tipo, data FROM exercises')).map((r) => /^c_pr(\d+)$/.exec(refDe(r.tipo, r.data))).filter(Boolean).map((m) => Number(m![1]));
    cref = `pr${Math.max(marcaHora(), ...usados.map((x) => x + 1))}`;
  }
  datos.curso_ref = cref;
  const ids = (Array.isArray(d.empresas) ? d.empresas : []).filter((x: unknown) => /^\d+$/.test(String(x))).map(Number);
  if (!ids.length) return error('Escoja al menos una empresa');
  const t = now();
  let creados = 0;
  for (const cid of ids) {
    if (!(await db.get('SELECT 1 FROM companies WHERE id=?', cid))) continue;
    const ya = (await db.all('SELECT id, tipo, data FROM exercises WHERE company_id=?', cid)).some((r) => refDe(r.tipo, r.data) === 'c_' + cref);
    if (ya) continue;
    const txt = pyDumps(datos);
    const r = await db.run('INSERT INTO exercises(company_id, tipo, titulo, data, created_by, created_at, updated_by, updated_at) VALUES(?,?,?,?,?,?,?,?) RETURNING id',
      cid, tipo, titulo, txt, u.id, t, u.id, t);
    await log(c, cid, 'creó la práctica del instructor', `${TIPOS[tipo]}: ${titulo}`, r.id, txt);
    creados++;
  }
  return { ok: true, ref: 'c_' + cref, creados };
}, 'aula_costos_practica_crear');

app.post('/api/aula/costos/practicas/borrar', async (c) => {
  if (!(await soloInstr(c))) return error('Solo el instructor', 403);
  const d = await c.json<Row>();
  const ref = String(d.ref || '');
  if (ref === 'c_fabrica') return error('Mi Fábrica es la base de todas las sesiones: no se puede eliminar. Si no la quiere en Notas, desactívela.');
  const solo = new Set((Array.isArray(d.ejercicios) ? d.ejercicios : []).filter((x: unknown) => /^\d+$/.test(String(x))).map(Number));
  let n = 0;
  for (const r of await db.all('SELECT * FROM exercises ORDER BY id')) {
    if (refDe(r.tipo, r.data) !== ref || (solo.size && !solo.has(r.id))) continue;
    await log(c, r.company_id, 'borró la práctica (instructor)', `${TIPOS[r.tipo] ?? r.tipo}: ${r.titulo}`, null, r.data);
    await db.run('UPDATE images SET exercise_id=NULL WHERE exercise_id=?', r.id);
    await db.run('UPDATE history SET exercise_id=NULL WHERE exercise_id=?', r.id);
    await db.run('DELETE FROM exercises WHERE id=?', r.id);
    n++;
  }
  if (!solo.size) await db.run("DELETE FROM aula.practica_estado WHERE taller='costos' AND ambito=0 AND ref=?", ref);
  return { ok: true, borrados: n };
}, 'aula_costos_practica_borrar');

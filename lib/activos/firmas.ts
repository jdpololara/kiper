/**
 * firmas_taller.py (Etapa 3, 2026-12-01): firmas contables → empresas de taller → trabajo propio de cada aprendiz.
 * - FIRMA: la empresa que crea el instructor en la ficha (empresas.grupo_id IS NULL); sus aprendices son users.empresa_id.
 * - EMPRESA DE TALLER: un ejercicio de esa firma (ejercicios.grupos = [firma]).
 * - TRABAJO PROPIO: el libro de práctica de cada aprendiz en ese ejercicio. Nadie escribe en el libro de otro.
 * Tablas: firmas_taller, firmas_asig, firmas_docs, firmas_clave_vista, firmas_entregas. Los documentos del taller van
 * al almacenamiento de archivos (bucket del taller, carpeta firmas_docs/).
 * Además: cada empresa de práctica con SUS propios datos (nombre, NIT, logo, facturas) y el aprendiz solo ve las
 * empresas de taller que le asignaron.
 */
import { randomBytes, randomInt } from 'node:crypto';
import { disposicion } from '@/lib/comun/aula';
import { borrarArchivo, guardarArchivo, leerArchivo } from '@/lib/server/archivos';
import { hashClave } from '@/lib/server/claves';
import { archivoGrande } from '@/lib/server/subidas';
import { db, intentar, type Row } from '@/lib/server/db';
import { pyDumps, pyDumpsAscii } from '@/lib/server/py';
import { abort, error, json, type Ctx } from '@/lib/server/taller-app';
import { ahora, fechaOk, hoy, json as jl, type Activos } from './base';
import { CAMPOS_EMPRESA, DOCDATOS, IMPRESION_DEF, TAMANOS_IMP } from './constantes';
import { leerClaveExcel } from './ejercicios';
import { cuerpo, intONull, llamar } from './util';

const MAX_DOC = 15 * 1024 * 1024;
const LOGO_TIPOS = ['data:image/png;base64,', 'data:image/jpeg;base64,', 'data:image/webp;base64,'];
const CAMPOS_PROPIOS = ['nombre', 'nit', 'direccion', 'ciudad', 'telefono', 'actividad', 'responsable_iva'];
const MIME: Record<string, string> = {
  pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', txt: 'text/plain; charset=utf-8',
  csv: 'text/csv; charset=utf-8', doc: 'application/msword', xls: 'application/vnd.ms-excel', ppt: 'application/vnd.ms-powerpoint', zip: 'application/zip',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
};
const mime = (nombre: string) => MIME[nombre.split('.').pop()?.toLowerCase() ?? ''] ?? 'application/octet-stream';
const argInt = (v: string | null) => (v !== null && /^[+-]?\d+$/.test(v.trim()) ? parseInt(v, 10) : null); // request.args.get(..., type=int)
const esDict = (v: unknown): v is Row => !!v && typeof v === 'object' && !Array.isArray(v);

export function rutasFirmas(A: Activos) {
  const { app } = A;
  const BUCKET = A.taller;
  const err = (msg: string, code = 400) => error(msg, code);
  const comparar = (c: Ctx, ej: Row, lid: number, conClave = false) => A.comparar(c, ej, lid, conClave);

  // ------------------------------------------------------------------ ayudas
  async function firma(gid: number) {
    const f = await db.get('SELECT * FROM empresas WHERE id=? AND grupo_id IS NULL', gid);
    if (!f) abort(404, 'Esa firma no existe');
    return { ...f };
  }
  async function taller(xid: number) {
    const x0 = await db.get('SELECT * FROM ejercicios WHERE id=?', xid);
    if (!x0) abort(404, 'Esa empresa de taller no existe');
    const x: Row = { ...x0 };
    const gs = JSON.parse(x.grupos || '[]');
    x.firma_id = gs.length === 1 ? gs[0] : null;
    const d = await db.get('SELECT descripcion FROM firmas_taller WHERE xid=?', xid);
    x.descripcion = d ? d.descripcion : '';
    return x;
  }
  /** Firma del trabajo: la del taller si es de una sola firma; si no (ejercicios de antes), la del aprendiz. */
  async function firmaPara(x: Row, uid: number): Promise<number | null> {
    if (x.firma_id) return x.firma_id;
    const r = await db.get('SELECT empresa_id FROM users WHERE id=?', uid);
    return r ? r.empresa_id : null;
  }
  async function visiblePara(c: Ctx, x: Row, uid: number, gid: number | null) {
    return !!gid && (await A.ejerciciosDe(c, gid, true)).some((e: Row) => e.id === x.id) && (await leToca(x, uid));
  }
  const asignados = async (xid: number) => (await db.all('SELECT uid FROM firmas_asig WHERE xid=? ORDER BY uid', xid)).map((r) => r.uid as number);
  /** Asignación por firma: si en la firma del aprendiz no se escogió a nadie, la práctica es para todos los de esa firma. */
  async function leToca(x: Row | number, uid: number) {
    const a = await asignados(typeof x === 'object' ? x.id : x);
    if (!a.length) return true;
    const r = await db.get('SELECT empresa_id FROM users WHERE id=?', uid);
    const gid = r ? r.empresa_id : null;
    const deSuFirma: number[] = [];
    for (const u of a) if (await db.get('SELECT 1 FROM users WHERE id=? AND empresa_id=?', u, gid)) deSuFirma.push(u);
    return !deSuFirma.length || deSuFirma.includes(uid);
  }
  const aprendices = async (gid: number) => (await db.all("SELECT id, nombre, username, ultimo FROM users WHERE empresa_id=? AND role='aprendiz' AND activo=1 ORDER BY nombre, username, id", gid)).map((r) => ({ ...r }));
  const nombre = (u: Row) => String(u.nombre || u.username || '?').trim();
  async function entrega(xid: number, uid: number) {
    const r = await db.get('SELECT * FROM firmas_entregas WHERE xid=? AND uid=?', xid, uid);
    if (!r) return null;
    return { ...r, historial: JSON.parse(r.historial || '[]') } as Row;
  }
  async function estadoDe(x: Row, uid: number): Promise<[string, Row | null]> {
    const e = await entrega(x.id, uid);
    if (e) return [e.estado, e];
    const f = await firmaPara(x, uid);
    const lid = f ? await A.libroDe(f, uid, false, x.id) : null;
    return [lid ? 'en_curso' : 'sin_empezar', null];
  }
  async function guardarEntrega(xid: number, uid: number, estado: string, obs: unknown = null, quien: unknown = null, extra: Row | null = null) {
    const e = (await entrega(xid, uid)) || { historial: [] };
    const h = [...e.historial, { fecha: ahora(), que: estado, obs: obs || '', por: quien ?? null }];
    const campos: Row = { estado, historial: pyDumps(h) };
    if (estado === 'enviada') campos.enviado = ahora();
    else {
      campos.revisado = ahora();
      campos.observacion = obs || '';
    }
    Object.assign(campos, extra || {});
    await db.run('INSERT INTO firmas_entregas(xid, uid, estado) VALUES(?,?,?) ON CONFLICT(xid, uid) DO NOTHING', xid, uid, estado);
    await db.run('UPDATE firmas_entregas SET ' + Object.keys(campos).map((k) => k + '=?').join(', ') + ' WHERE xid=? AND uid=?', ...Object.values(campos), xid, uid);
  }
  const tieneClave = (x: Row) => !!(x.clave_id || x.clave_json);
  const docs = async (xid: number) => (await db.all('SELECT id, nombre, tam, subido FROM firmas_docs WHERE xid=? ORDER BY id', xid)).map((r) => ({ ...r }));
  const abierto = (x: Row) => !!(x.publicado && x.practica_activa);
  const cuentaDocs = (lid: number) => db.get("SELECT COUNT(*) n, MAX(COALESCE(creado, fecha)) u FROM documentos WHERE empresa_id=? AND estado='activo'", lid);

  // ------------------------------------------------------------------ 1) firmas
  app.get('/api/firmas', async (c) => {
    await A.instructor(c);
    const f = await A.fichaActual(c);
    const out: Row[] = [];
    for (const e0 of await db.all('SELECT id, nombre, codigo FROM empresas WHERE grupo_id IS NULL AND ficha_id=? ORDER BY id', f)) {
      const e: Row = { ...e0 };
      const ts = await A.ejerciciosDe(c, e.id, false);
      e.aprendices = (await aprendices(e.id)).length;
      e.talleres = ts.length;
      e.abiertas = ts.filter((x: Row) => abierto(x)).length;
      out.push(e);
    }
    return json({ firmas: out, ficha: f });
  }, 'firmas_lista');

  app.post('/api/firmas', async (c) => {
    await A.instructor(c);
    const r = await llamar(app.vista('api_crear_empresa')!, c); // la misma creación de siempre
    delete c.sesion.empresa_id;
    return r;
  }, 'firmas_crear');

  app.get('/api/firmas/<int:gid_>', async (c) => {
    await A.instructor(c);
    const gid = Number(c.params.gid_);
    const f = await firma(gid);
    const aps = await aprendices(gid);
    const ids = aps.map((a) => a.id as number);
    const ts: Row[] = [];
    for (const x0 of await A.ejerciciosDe(c, gid, false)) {
      const x = await taller(x0.id);
      const mios: number[] = [];
      for (const a of ids) if (await leToca(x, a)) mios.push(a);
      const cuenta: Row = { devuelta: 0, aprobada: 0 };
      if (ids.length) {
        for (const r of await db.all(`SELECT estado, COUNT(*) n FROM firmas_entregas WHERE xid=? AND uid IN (${ids.map(() => '?').join(',')}) GROUP BY estado ORDER BY estado`, x.id, ...ids)) {
          cuenta[r.estado] = Number(r.n);
        }
      }
      let empezaron = 0;
      for (const a of mios) if (await A.libroDe(gid, a, false, x.id)) empezaron++;
      ts.push({ id: x.id, titulo: x.titulo, hasta: x.hasta, abierto: abierto(x), publicado: !!x.publicado, compartida: !x.firma_id, asignados: mios.length,
        todos: mios.length === ids.length, empezaron, clave: tieneClave(x), docs: (await docs(x.id)).length, ...cuenta });
    }
    const otras = (await db.all('SELECT id, nombre FROM empresas WHERE grupo_id IS NULL AND ficha_id=? AND id<>? ORDER BY id', f.ficha_id, gid)).map((r) => ({ ...r }));
    return json({ firma: { id: f.id, nombre: f.nombre, codigo: f.codigo }, aprendices: aps, talleres: ts, otras });
  }, 'firma_ver');

  app.put('/api/firmas/<int:gid_>', async (c) => {
    await A.instructor(c);
    const gid = Number(c.params.gid_);
    await firma(gid);
    const n = String((await c.json<Row>()).nombre || '').trim();
    if (!n) return err('Escriba el nombre de la firma');
    await db.run('UPDATE empresas SET nombre=? WHERE id=?', n, gid);
    return { ok: true };
  }, 'firma_renombrar');

  app.post('/api/firmas/<int:gid_>/aprendices', async (c) => {
    await A.instructor(c);
    const gid = Number(c.params.gid_);
    await firma(gid);
    const d = await c.json<Row>();
    const us = String(d.username || '').trim().toLowerCase().replace(/\s+/g, '');
    const nom = String(d.nombre || '').trim();
    if (us.length < 3) return err('El usuario debe tener 3 letras o más, sin espacios');
    if (!nom) return err('Escriba el nombre del aprendiz');
    const temporal = 'aula' + String(1000 + randomInt(9000));
    const uid = await intentar(async () => (await db.run('INSERT INTO users(username,nombre,pw,role,empresa_id,cargo,creado) VALUES(?,?,?,?,?,?,?) RETURNING id',
      us, nom, hashClave(temporal), 'aprendiz', gid, 'auxiliar', ahora())).id as number, null);
    if (uid === null) return err(`El usuario «${us}» ya existe. Escoja otro.`);
    await intentar(() => db.run('UPDATE users SET clave_temporal=1 WHERE id=?', uid), undefined);
    return { ok: true, id: uid, temporal };
  }, 'firma_agregar_aprendiz');

  /** Restablecer la clave (queda temporal) o pasar al aprendiz a otra firma de la ficha. */
  app.put('/api/firmas/aprendiz/<int:uid>', async (c) => {
    await A.instructor(c);
    const uid = Number(c.params.uid);
    if (!(await db.get("SELECT 1 FROM users WHERE id=? AND role='aprendiz'", uid))) abort(404);
    const d = await c.json<Row>();
    if (d.password) {
      if (String(d.password).length < 4) return err('La clave debe tener 4 caracteres o más');
      await db.run('UPDATE users SET pw=? WHERE id=?', hashClave(String(d.password)), uid);
      await intentar(() => db.run('UPDATE users SET clave_temporal=1 WHERE id=?', uid), undefined);
    }
    if (d.firma) {
      const fi = intONull(d.firma);
      if (fi === null) abort(500);
      await firma(fi);
      await db.run('UPDATE users SET empresa_id=? WHERE id=?', fi, uid);
    }
    return { ok: true };
  }, 'firma_editar_aprendiz');

  // ------------------------------------------------------------------ 2) empresas de taller
  app.post('/api/firmas/<int:gid_>/talleres', async (c) => {
    const u = await A.instructor(c);
    const gid = Number(c.params.gid_);
    const f = await firma(gid);
    const d = await c.json<Row>();
    const titulo = String(d.titulo || '').trim();
    if (!titulo) return err('Escriba el nombre de la empresa de taller (por ejemplo: Papelería El Lápiz · diciembre)');
    const hasta = fechaOk(d.hasta || hoy());
    const xid = (await db.run('INSERT INTO ejercicios(titulo,hasta,clave_id,grupos,publicado,orden,creado,ficha_id,practica_activa) VALUES(?,?,?,?,?,?,?,?,0) RETURNING id',
      titulo, hasta, null, pyDumps([gid]), 1, 0, ahora(), f.ficha_id || (await A.fichaActual(c)))).id;
    await db.run('INSERT INTO firmas_taller(xid, descripcion, creado, por) VALUES(?,?,?,?)', xid, String(d.descripcion || '').trim(), ahora(), u.id);
    return { ok: true, id: xid };
  }, 'taller_crear');

  app.get('/api/firmas/taller/<int:xid>', async (c) => {
    await A.instructor(c);
    const xid = Number(c.params.xid);
    const x = await taller(xid);
    const fid = x.firma_id || argInt(c.args.get('firma'));
    if (!fid) return err('Abra esta práctica desde una firma.');
    const f = await firma(fid);
    const aps: Row[] = [];
    for (const a of await aprendices(fid)) {
      const [est] = await estadoDe(x, a.id);
      aps.push({ id: a.id, nombre: nombre(a), asignado: await leToca(x, a.id), estado: est });
    }
    const asg = aps.filter((a) => !a.asignado);
    let clave: Row | null = null;
    if (x.clave_json) {
      const k = JSON.parse(x.clave_json);
      clave = { tipo: 'excel', fuente: k.fuente ?? null, cuentas: Object.keys(k.puntos || {}).length, fecha: k.fecha ?? null };
    } else if (x.clave_id) clave = { tipo: 'libro', cuentas: Object.keys((await A.clavePuntos(c, x)) || {}).length };
    const base = await A.basePractica(xid);
    const vista = await db.get('SELECT fuente FROM firmas_clave_vista WHERE xid=?', xid);
    return json({ taller: { id: x.id, titulo: x.titulo, hasta: x.hasta, descripcion: x.descripcion }, abierto: abierto(x), firma: { id: f.id, nombre: f.nombre },
      todos: !asg.length, aprendices: aps, docs: await docs(xid), compartida: !x.firma_id, publicado: !!x.publicado,
      clave, clave_pendiente: vista ? vista.fuente : null, datos_iniciales: !!base });
  }, 'taller_ver');

  app.put('/api/firmas/taller/<int:xid>', async (c) => {
    const u = await A.instructor(c);
    const xid = Number(c.params.xid);
    const x = await taller(xid);
    const d = await c.json<Row>();
    if ('titulo' in d) {
      const t = String(d.titulo || '').trim();
      if (!t) return err('Escriba el nombre');
      await db.run('UPDATE ejercicios SET titulo=? WHERE id=?', t, xid);
    }
    if ('hasta' in d) await db.run('UPDATE ejercicios SET hasta=? WHERE id=?', fechaOk(d.hasta), xid);
    if ('descripcion' in d) {
      await db.run('INSERT INTO firmas_taller(xid, descripcion, creado, por) VALUES(?,?,?,?) ON CONFLICT(xid) DO UPDATE SET descripcion=excluded.descripcion',
        xid, String(d.descripcion || '').trim(), ahora(), u.id);
    }
    if ('abierto' in d) await db.run('UPDATE ejercicios SET publicado=1, practica_activa=? WHERE id=?', d.abierto ? 1 : 0, xid);
    if ('asignados' in d) { // lista vacía = todos los aprendices de la firma (cada firma por aparte)
      const fid = x.firma_id || intONull(d.firma || 0) || 0;
      const ids = new Set(fid ? (await aprendices(fid)).map((a) => a.id as number) : []);
      if (ids.size) await db.run(`DELETE FROM firmas_asig WHERE xid=? AND uid IN (${[...ids].map(() => '?').join(',')})`, xid, ...ids);
      const sel: number[] = [];
      for (const v of (d.asignados || []) as unknown[]) {
        const n = intONull(v);
        if (n === null) abort(500);
        if (ids.has(n)) sel.push(n);
      }
      if (sel.length && sel.length < ids.size) for (const s of sel) await db.run('INSERT INTO firmas_asig(xid, uid, creado) VALUES(?,?,?)', xid, s, ahora());
    }
    return { ok: true };
  }, 'taller_editar');

  /** Solo si ningún aprendiz ha empezado: así nunca se pierde trabajo de un aprendiz. */
  app.delete('/api/firmas/taller/<int:xid>', async (c) => {
    await A.instructor(c);
    const xid = Number(c.params.xid);
    if (!(await taller(xid)).firma_id) return err('Esta práctica es de varias firmas; adminístrela desde «Ejercicios y prácticas».');
    const n = Number((await db.get("SELECT COUNT(*) n FROM empresas e JOIN users u ON u.id=e.dueno_id WHERE e.ejercicio_id=? AND u.role='aprendiz'", xid))!.n);
    if (n) return err(`${n} aprendiz(es) ya empezaron esta empresa de taller. No se borra para no perder su trabajo; ciérrela en su lugar.`);
    for (const r of await db.all('SELECT archivo FROM firmas_docs WHERE xid=?', xid)) if (r.archivo) await borrarArchivo(BUCKET, `firmas_docs/${r.archivo}`);
    for (const t of ['firmas_docs', 'firmas_asig', 'firmas_taller', 'firmas_clave_vista', 'firmas_entregas']) await db.run(`DELETE FROM ${t} WHERE xid=?`, xid);
    return llamar(app.vista('api_borrar_ejercicio')!, c);
  }, 'taller_borrar');

  /** El instructor entra a SU copia de la empresa de taller para dejar los datos iniciales (o hacer la solución). */
  app.post('/api/firmas/taller/<int:xid>/preparar', async (c) => {
    const u = await A.instructor(c);
    const xid = Number(c.params.xid);
    const x = await taller(xid);
    if (!x.firma_id) return err('Este ejercicio es de antes (para varias firmas); prepárelo desde «Ejercicios y prácticas».');
    delete c.sesion.practica_ver;
    c.sesion.empresa_id = x.firma_id;
    c.sesion.practica = xid;
    await A.libroDe(x.firma_id, u.id, true, xid);
    return { ok: true };
  }, 'taller_preparar');

  // ------------------------------------------------------------------ 3) documentos del taller
  app.post('/api/firmas/taller/<int:xid>/docs', async (c) => {
    await A.instructor(c);
    const xid = Number(c.params.xid);
    await taller(xid);
    let form: FormData;
    try {
      form = await c.form();
    } catch {
      form = new FormData();
    }
    const f = form.get('archivo');
    if (!f || typeof f === 'string' || !f.name) return err('Escoja un archivo');
    const datos = new Uint8Array(await f.arrayBuffer());
    if (datos.length > MAX_DOC) return err('El archivo pasa de 15 MB');
    const nom = Array.from(f.name.split('/').pop() || '').slice(0, 120).join('');
    const did = (await db.run('INSERT INTO firmas_docs(xid, nombre, tam, subido) VALUES(?,?,?,?) RETURNING id', xid, nom, datos.length, ahora())).id;
    const archivo = `${xid}_${did}_${nom.replace(/[^A-Za-z0-9._-]+/g, '_')}`;
    await guardarArchivo(BUCKET, `firmas_docs/${archivo}`, datos);
    await db.run('UPDATE firmas_docs SET archivo=? WHERE id=?', archivo, did);
    return { ok: true, id: did };
  }, 'doc_subir');

  app.delete('/api/firmas/doc/<int:did>', async (c) => {
    await A.instructor(c);
    const did = Number(c.params.did);
    const r = await db.get('SELECT archivo FROM firmas_docs WHERE id=?', did);
    if (!r) abort(404);
    if (r.archivo) await borrarArchivo(BUCKET, `firmas_docs/${r.archivo}`);
    await db.run('DELETE FROM firmas_docs WHERE id=?', did);
    return { ok: true };
  }, 'doc_quitar');

  app.get('/api/firmas/doc/<int:did>', async (c) => {
    const u = await A.login(c);
    const did = Number(c.params.did);
    const r = await db.get('SELECT * FROM firmas_docs WHERE id=?', did);
    if (!r) abort(404);
    if (u.role !== 'instructor') {
      const x = await taller(r.xid);
      if (!(await visiblePara(c, x, u.id, u.empresa_id))) abort(404);
    }
    const datos = r.archivo ? await leerArchivo(BUCKET, `firmas_docs/${r.archivo}`) : null;
    if (!datos) abort(404);
    const grande = await archivoGrande(BUCKET, `firmas_docs/${r.archivo}`, datos.length, c.args.get('bajar') === '1' ? r.nombre || 'archivo' : undefined);
    if (grande) return grande;
    return new Response(datos as BodyInit, { headers: { 'Content-Type': mime(r.nombre || ''), 'Content-Disposition': disposicion(r.nombre || 'archivo', c.args.get('bajar') === '1'),
      'Cache-Control': 'no-cache' } });
  }, 'doc_bajar');

  // ------------------------------------------------------------------ 4) clave aparte, con vista previa
  async function vistaClave(xid: number): Promise<Row> {
    const r = await db.get('SELECT * FROM firmas_clave_vista WHERE xid=?', xid);
    if (!r) return { filas: [], fuente: null };
    const p = JSON.parse(r.datos) as Record<string, Row>;
    const filas = Object.keys(p).sort().map((k) => {
      const v = p[k].valor;
      return { codigo: k.slice(1), nombre: String(p[k].etiqueta).replace(/^Cuenta\s+\S+\s*/, ''), debito: v > 0 ? v : 0, credito: v < 0 ? -v : 0 };
    });
    return { filas, fuente: r.fuente, debitos: filas.reduce((s, x) => s + x.debito, 0), creditos: filas.reduce((s, x) => s + x.credito, 0) };
  }
  app.post('/api/firmas/taller/<int:xid>/clave/vista', async (c) => {
    await A.instructor(c);
    const xid = Number(c.params.xid);
    await taller(xid);
    let form: FormData;
    try {
      form = await c.form();
    } catch {
      form = new FormData();
    }
    const f = form.get('archivo');
    if (!f || typeof f === 'string' || !/\.(xlsx|xlsm)$/.test((f.name || '').toLowerCase())) return err('Suba un archivo de Excel (.xlsx)');
    let puntos: Row;
    try {
      puntos = leerClaveExcel(new Uint8Array(await f.arrayBuffer()));
    } catch {
      return err('No se pudo leer ese Excel. Ábralo, guárdelo de nuevo como .xlsx e inténtelo otra vez.');
    }
    if (!puntos || !Object.keys(puntos).length) return err('El Excel no tiene filas de clave. Descargue la plantilla y llénela (Cuenta, código, nombre, débito, crédito).');
    await db.run(`INSERT INTO firmas_clave_vista(xid, datos, fuente, creado) VALUES(?,?,?,?) ON CONFLICT(xid) DO UPDATE SET datos=excluded.datos,
      fuente=excluded.fuente, creado=excluded.creado`, xid, pyDumps(puntos), f.name.split('/').pop(), ahora());
    return json({ ok: true, ...(await vistaClave(xid)) });
  }, 'clave_vista');

  app.get('/api/firmas/taller/<int:xid>/clave/vista', async (c) => {
    await A.instructor(c);
    return json(await vistaClave(Number(c.params.xid)));
  }, 'clave_vista_ver');

  app.post('/api/firmas/taller/<int:xid>/clave/confirmar', async (c) => {
    await A.instructor(c);
    const xid = Number(c.params.xid);
    await taller(xid);
    const r = await db.get('SELECT * FROM firmas_clave_vista WHERE xid=?', xid);
    if (!r) return err('Primero suba el Excel de la clave');
    await db.run('UPDATE ejercicios SET clave_json=?, clave_id=NULL WHERE id=?', pyDumps({ puntos: JSON.parse(r.datos), fuente: r.fuente, fecha: ahora() }), xid);
    await db.run('DELETE FROM firmas_clave_vista WHERE xid=?', xid);
    return { ok: true };
  }, 'clave_confirmar');

  app.delete('/api/firmas/taller/<int:xid>/clave/vista', async (c) => {
    await A.instructor(c);
    await db.run('DELETE FROM firmas_clave_vista WHERE xid=?', Number(c.params.xid));
    return { ok: true };
  }, 'clave_vista_cancelar');

  /** La clave es lo que el instructor registró en SU copia de la empresa de taller. */
  app.post('/api/firmas/taller/<int:xid>/clave/mi_solucion', async (c) => {
    const u = await A.instructor(c);
    const xid = Number(c.params.xid);
    const x = await taller(xid);
    const lid = x.firma_id ? await A.libroDe(x.firma_id, u.id, false, xid) : null;
    if (!lid) return err('Primero entre a su copia de la empresa de taller y registre la solución.');
    await db.run('UPDATE ejercicios SET clave_id=?, clave_json=NULL WHERE id=?', lid, xid);
    return { ok: true };
  }, 'clave_mi_solucion');

  app.delete('/api/firmas/taller/<int:xid>/clave', async (c) => {
    await A.instructor(c);
    await db.run('UPDATE ejercicios SET clave_id=NULL, clave_json=NULL WHERE id=?', Number(c.params.xid));
    return { ok: true };
  }, 'clave_quitar');

  // ------------------------------------------------------------------ 5) por revisar · revisar entrega
  const estVivo = (e: Row | null) => (e && ['devuelta', 'aprobada'].includes(e.estado) ? e.estado : 'en_curso');

  /** Lo que cada aprendiz va haciendo en las prácticas abiertas, sin esperar a que envíe nada. */
  app.get('/api/firmas/en_vivo', async (c) => {
    await A.instructor(c);
    const solo = argInt(c.args.get('firma'));
    const fs = (await db.all('SELECT id, nombre FROM empresas WHERE grupo_id IS NULL AND ficha_id=? ORDER BY id', await A.fichaActual(c))).map((r) => ({ ...r }));
    const out: Row[] = [], sin: Row[] = [];
    for (const f of fs) {
      if (solo && f.id !== solo) continue;
      const aps = await aprendices(f.id);
      for (const x0 of await A.ejerciciosDe(c, f.id, true)) {
        const x = await taller(x0.id);
        for (const a of aps) {
          if (!(await leToca(x, a.id))) continue;
          const lid = await A.libroDe(f.id, a.id, false, x.id);
          if (!lid) {
            sin.push({ aprendiz: nombre(a), firma: f.nombre, taller: x.titulo });
            continue;
          }
          const d = (await cuentaDocs(lid))!;
          const r = await comparar(c, x, lid);
          const e = await entrega(x.id, a.id);
          out.push({ xid: x.id, uid: a.id, aprendiz: nombre(a), firma: f.nombre, firma_id: f.id, taller: x.titulo, documentos: Number(d.n), ultimo: d.u,
            correctas: r.correctas ?? null, total: r.total ?? null, sin_clave: !!r.sin_clave, cuadro: !!r.cuadro, estado: estVivo(e), revisado: (e || {}).revisado ?? null });
        }
      }
    }
    const clave = (z: Row): [number, number] => [z.estado === 'aprobada' ? 1 : 0, -(parseInt(String(z.ultimo || '').replace(/\D/g, ''), 10) || 0)];
    out.sort((p, q) => {
      const [a1, a2] = clave(p), [b1, b2] = clave(q);
      return a1 - b1 || (a2 < b2 ? -1 : a2 > b2 ? 1 : 0);
    });
    return json({ lista: out, sin_empezar: sin, firmas: fs });
  }, 'en_vivo');

  /** Cuadro: cada aprendiz (por firma) × cada empresa (la principal + las de práctica). */
  app.get('/api/firmas/avance', async (c) => {
    await A.instructor(c);
    const solo = argInt(c.args.get('firma'));
    const fs = (await db.all('SELECT id, nombre FROM empresas WHERE grupo_id IS NULL AND ficha_id=? ORDER BY nombre, id', await A.fichaActual(c))).map((r) => ({ ...r }));
    const out: Row[] = [];
    for (const f of fs) {
      if (solo && f.id !== solo) continue;
      const xs: Row[] = [];
      for (const x of await A.ejerciciosDe(c, f.id, true)) xs.push(await taller(x.id));
      const emps = [{ xid: 0, titulo: 'Empresa principal' }, ...xs.map((x) => ({ xid: x.id, titulo: x.titulo, abierta: !!x.practica_activa }))];
      const filas: Row[] = [];
      for (const a of await aprendices(f.id)) {
        const celdas: Row[] = [];
        const lid0 = await A.libroDe(f.id, a.id, false);
        const n0 = lid0 ? await cuentaDocs(lid0) : null;
        celdas.push({ xid: 0, libro: lid0, documentos: n0 ? Number(n0.n) : 0, ultimo: n0 ? n0.u : null });
        for (const x of xs) {
          if (!(await leToca(x, a.id))) {
            celdas.push({ xid: x.id, no_asignada: true });
            continue;
          }
          const lid = await A.libroDe(f.id, a.id, false, x.id);
          if (!lid) {
            celdas.push({ xid: x.id, libro: null });
            continue;
          }
          const d = (await db.get("SELECT COUNT(*) n, MAX(COALESCE(creado, fecha)) u, (SELECT nombre FROM empresas WHERE id=?) nom FROM documentos WHERE empresa_id=? AND estado='activo'", lid, lid))!;
          const r = await intentar(() => comparar(c, x, lid), {} as Row);
          const e = await entrega(x.id, a.id);
          celdas.push({ xid: x.id, libro: lid, nombre: d.nom, documentos: Number(d.n), ultimo: d.u, correctas: r.correctas ?? null, total: r.total ?? null,
            sin_clave: !!r.sin_clave, cuadro: !!r.cuadro, estado: estVivo(e) });
        }
        filas.push({ uid: a.id, aprendiz: nombre(a), celdas });
      }
      out.push({ id: f.id, nombre: f.nombre, empresas: emps, aprendices: filas });
    }
    return json({ firmas: out, todas: fs });
  }, 'avance_aprendices');

  app.get('/api/firmas/por_revisar', async (c) => {
    await A.instructor(c);
    const out: Row[] = [];
    for (const r of await db.all(`SELECT fe.xid, fe.uid, fe.enviado, fe.correctas, fe.total, x.titulo, u.nombre, u.username,
      (SELECT COUNT(*) FROM firmas_entregas o WHERE o.xid=fe.xid AND o.uid=fe.uid) n
      FROM firmas_entregas fe JOIN ejercicios x ON x.id=fe.xid JOIN users u ON u.id=fe.uid
      WHERE fe.estado='enviada' ORDER BY fe.enviado NULLS FIRST, fe.xid, u.nombre NULLS FIRST, fe.uid`)) {
      const x = await taller(r.xid);
      const fid = await firmaPara(x, r.uid);
      const f = fid ? await db.get('SELECT nombre FROM empresas WHERE id=?', fid) : null;
      const veces = (((await entrega(r.xid, r.uid)) || {}).historial || []).filter((h: Row) => h.que === 'enviada').length;
      out.push({ xid: r.xid, uid: r.uid, aprendiz: nombre(r), taller: r.titulo, firma: f ? f.nombre : '', enviado: r.enviado, correctas: r.correctas, total: r.total, veces });
    }
    return json({ lista: out });
  }, 'por_revisar');

  app.get('/api/firmas/entrega/<int:xid>/<int:uid>', async (c) => {
    await A.instructor(c);
    const xid = Number(c.params.xid), uid = Number(c.params.uid);
    const x = await taller(xid);
    const u = await db.get('SELECT id, nombre, username FROM users WHERE id=?', uid);
    const fid = await firmaPara(x, uid);
    if (!u || !fid) abort(404);
    const lid = await A.libroDe(fid, uid, false, xid);
    const r = lid ? await comparar(c, x, lid, true) : { correctas: 0, total: 0, items: [], sin_clave: !tieneClave(x) };
    const ndocs = lid ? Number((await db.get("SELECT COUNT(*) n FROM documentos WHERE empresa_id=? AND estado='activo'", lid))!.n) : 0;
    const [est, e] = await estadoDe(x, uid);
    const f = await firma(fid);
    const lista = lid ? (await db.all("SELECT id, tipo, numero, fecha, total, creado FROM documentos WHERE empresa_id=? AND estado='activo' ORDER BY COALESCE(creado, fecha) DESC NULLS LAST, id DESC LIMIT 200", lid)).map((z) => ({ ...z })) : [];
    const emp = lid ? await db.get('SELECT nombre FROM empresas WHERE id=?', lid) : null;
    return json({ taller: { id: xid, titulo: x.titulo, hasta: x.hasta }, firma: f.nombre, aprendiz: { id: uid, nombre: nombre(u) }, estado: est, entrega: e, libro: lid,
      documentos: ndocs, lista_docs: lista, empresa: emp ? emp.nombre : x.titulo, resultado: r, clave: tieneClave(x) });
  }, 'entrega_ver');

  /** El instructor mira el trabajo del aprendiz dentro del sistema contable (su libro de esa empresa de taller). */
  app.post('/api/firmas/entrega/<int:xid>/<int:uid>/abrir', async (c) => {
    await A.instructor(c);
    const xid = Number(c.params.xid), uid = Number(c.params.uid);
    const x = await taller(xid);
    const fid = await firmaPara(x, uid);
    if (!fid || !(await db.get("SELECT 1 FROM users WHERE id=? AND empresa_id=? AND role='aprendiz'", uid, fid))) return err('Ese aprendiz ya no está en la firma');
    if (!(await A.libroDe(fid, uid, false, xid))) return err('Este aprendiz todavía no ha abierto la empresa de taller');
    c.sesion.empresa_id = fid;
    c.sesion.practica = xid;
    c.sesion.practica_ver = uid;
    return { ok: true };
  }, 'entrega_abrir');

  async function decidir(c: Ctx, estado: string) {
    const u = await A.instructor(c);
    const xid = Number(c.params.xid), uid = Number(c.params.uid);
    const x = await taller(xid);
    if (!(await A.libroDe((await firmaPara(x, uid)) || 0, uid, false, xid))) return err('Este aprendiz todavía no ha empezado esta práctica.');
    const obs = String((await c.json<Row>()).observacion || '').trim();
    if (estado === 'devuelta' && Array.from(obs).length < 5) return err('Escriba qué debe corregir el aprendiz.');
    await guardarEntrega(xid, uid, estado, obs, u.id);
    if (estado === 'devuelta') {
      const lid = await A.libroDe((await firmaPara(x, uid))!, uid, false, xid);
      await intentar(() => db.run("UPDATE borradores SET estado='borrador', reabierto=? WHERE libro_id=? AND estado='enviado'", ahora(), lid), undefined);
    }
    return json({ ok: true });
  }
  app.post('/api/firmas/entrega/<int:xid>/<int:uid>/aprobar', (c) => decidir(c, 'aprobada'), 'entrega_aprobar');
  app.post('/api/firmas/entrega/<int:xid>/<int:uid>/devolver', (c) => decidir(c, 'devuelta'), 'entrega_devolver');

  // ------------------------------------------------------------------ 6) el aprendiz: mis talleres, enviar
  async function mis(c: Ctx, uid: number, gid: number) {
    const out: Row[] = [];
    for (const x0 of await A.ejerciciosDe(c, gid, true)) {
      if (!(await leToca(x0, uid))) continue;
      const x = await taller(x0.id);
      const [est, e] = await estadoDe(x, uid);
      let nom = x.titulo;
      await intentar(async () => { // nombre de la empresa: el que el aprendiz le haya puesto; si sigue igual al de la firma, el título
        const lid = await A.libroDe(gid, uid, false, x.id);
        if (lid) {
          const r = await db.get('SELECT nombre FROM empresas WHERE id=?', lid);
          const f = await db.get('SELECT nombre FROM empresas WHERE id=?', gid);
          if (r && r.nombre && (!f || String(r.nombre).trim() !== String(f.nombre || '').trim())) nom = r.nombre;
        }
      }, undefined);
      out.push({ id: x.id, titulo: x.titulo, empresa: nom, abierta: !!x.practica_activa, hasta: x.hasta, descripcion: x.descripcion, docs: await docs(x.id),
        estado: est, observacion: (e || {}).observacion || '', enviado: (e || {}).enviado ?? null,
        historial: ((e || {}).historial || []).filter((h: Row) => ['devuelta', 'aprobada', 'enviada'].includes(h.que)) });
    }
    return out;
  }

  app.get('/api/firmas/mis_talleres', async (c) => {
    const u = await A.login(c);
    if (u.role === 'instructor' && !A.corrigiendo(c)) return err('Esta página es la del aprendiz');
    const gid = u.empresa_id;
    if (!gid) return json({ firma: null, talleres: [] });
    const f = await db.get('SELECT id, nombre FROM empresas WHERE id=?', gid);
    return json({ firma: f ? { ...f } : null, talleres: await mis(c, u.id, gid), practica: c.sesion.practica ?? null });
  }, 'mis_talleres');

  app.post('/api/firmas/taller/<int:xid>/abrir', async (c) => {
    const u = await A.login(c);
    const x = await taller(Number(c.params.xid));
    if (u.role !== 'instructor' && !(await leToca(x, u.id))) abort(404);
    return llamar(app.vista('api_entrar_practica')!, c);
  }, 'aprendiz_abrir');

  app.post('/api/firmas/taller/<int:xid>/enviar', async (c) => {
    const u = await A.login(c);
    const xid = Number(c.params.xid);
    const x = await taller(xid);
    const uid = u.id;
    if (u.role === 'instructor' || !(await visiblePara(c, x, uid, u.empresa_id))) abort(404);
    const [est] = await estadoDe(x, uid);
    if (est === 'enviada' || est === 'aprobada') return err('Este taller ya está enviado.');
    const lid = await A.libroDe(u.empresa_id, uid, false, xid);
    if (!lid || !(await db.get("SELECT 1 FROM documentos WHERE empresa_id=? AND estado='activo' AND usuario_id=? LIMIT 1", lid, uid))) {
      return err('Todavía no ha registrado nada en esta empresa de taller.');
    }
    const r = await comparar(c, x, lid);
    const d = await c.json<Row>();
    await guardarEntrega(xid, uid, 'enviada', d.nota ?? null, uid, { correctas: r.correctas ?? null, total: r.total ?? null });
    await intentar(() => db.run("UPDATE borradores SET estado='enviado', enviado=?, veces=COALESCE(veces,0)+1 WHERE libro_id=? AND estado='borrador'", ahora(), lid), undefined);
    return { ok: true };
  }, 'aprendiz_enviar');

  /** Estado del taller en el que está el aprendiz ahora (para la banda de arriba). */
  app.get('/api/firmas/mi_entrega', async (c) => {
    const u = await A.login(c);
    const xid = c.sesion.practica as number;
    if (!xid || u.role === 'instructor') return json({ xid: null });
    const x = await taller(xid);
    const [est, e] = await estadoDe(x, u.id);
    return json({ xid, estado: est, observacion: (e || {}).observacion || '' });
  }, 'mi_entrega');

  // ------------------------------------------------------------------ protecciones
  app.beforeRequest(async (c) => {
    const p = c.ruta;
    if (!p.startsWith('/api/')) return;
    const uid = c.sesion.uid as number;
    if (!uid || c.sesion.corrige_uid) return;
    const u = await db.get('SELECT role, empresa_id FROM users WHERE id=?', uid);
    if (!u || u.role === 'instructor') return;
    // entrar a una empresa de taller que no le asignaron
    if (p === '/api/practica/entrar' && c.req.method === 'POST') {
      const xid = intONull((await c.json<Row>()).ejercicio_id || 0) ?? 0;
      if (xid && !(await leToca(xid, uid))) return err('Esa empresa de taller no le fue asignada.', 404);
    }
  });

  // ------------------------------------------------------------------ cada empresa de práctica con SUS propios datos (nombre, NIT, logo, facturas)
  const gidOrig = A.gid;
  const llave = (e: Row) => (e.ejercicio_id ? e.id : gidOrig(e));
  const ajuste = async (k: string, e: Row) => ((await db.get('SELECT v FROM settings WHERE k=?', `${k}_${llave(e)}`)) ?? null)?.v ?? null;
  A.logoV = (e: Row) => ajuste('logo_v', e);
  A.docdatosDe = async (e: Row) => {
    let x: Row = {};
    try {
      const v = JSON.parse((await ajuste('docdatos', e)) || '{}');
      x = esDict(v) ? v : {};
    } catch {
      x = {};
    }
    return Object.fromEntries(DOCDATOS.map((k) => [k, x[k] || '']));
  };
  A.impresionDe = async (e: Row) => {
    const out: Row = { ...IMPRESION_DEF };
    await intentar(async () => {
      const v = JSON.parse((await ajuste('impresion', e)) || '{}');
      if (!esDict(v)) throw new Error('no es dict');
      for (const [k, val] of Object.entries(v)) if (k in IMPRESION_DEF && (TAMANOS_IMP as readonly string[]).includes(val as string)) out[k] = val;
    }, undefined);
    return out;
  };
  const poner = (k: string, v: string) => db.run('INSERT INTO settings(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v', k, v);

  /** Cambiar los datos de la empresa principal (firma) NO toca las empresas de práctica: se guardan antes y se devuelven después. */
  async function sinTocarPracticas(firmaId: number, c: Ctx, vista: (c: Ctx) => Promise<Response>) {
    const antes = await db.all(`SELECT id,${CAMPOS_PROPIOS.join(',')} FROM empresas WHERE grupo_id=? AND ejercicio_id IS NOT NULL ORDER BY id`, firmaId);
    const r = await vista(c);
    await intentar(async () => {
      for (const x of antes) await db.run('UPDATE empresas SET ' + CAMPOS_PROPIOS.map((k) => `${k}=?`).join(',') + ' WHERE id=?', ...CAMPOS_PROPIOS.map((k) => x[k]), x.id);
    }, undefined);
    return r;
  }
  app.reemplazar('api_editar_empresa', (orig) => async (c) => {
    await A.instructor(c);
    return sinTocarPracticas(Number(c.params.eid), c, (cc) => llamar(orig, cc));
  });
  app.reemplazar('api_editar_mi_empresa', (orig) => async (c) => {
    await A.login(c);
    const e = await A.empresaActual(c);
    if (!e.ejercicio_id) return sinTocarPracticas(gidOrig(e), c, (cc) => llamar(orig, cc)); // taller general: como siempre
    const d = await c.json<Row>();
    const sets = CAMPOS_EMPRESA.filter((k) => k in d).map((k) => [k, String(d[k] || '').trim()] as [string, string]);
    if (sets.some(([k, v]) => k === 'nombre' && !v)) return err('Escriba el nombre de la empresa');
    const L = e.id;
    if ('logo' in d) {
      const lg = String(d.logo || '');
      if (lg && (!LOGO_TIPOS.some((t) => lg.startsWith(t)) || lg.length > 600000)) return err('El logo debe ser una imagen PNG o JPG de menos de 400 KB');
      if (lg) {
        await poner(`logo_${L}`, lg);
        await poner(`logo_v_${L}`, randomBytes(4).toString('hex'));
      } else await db.run('DELETE FROM settings WHERE k IN (?,?)', `logo_${L}`, `logo_v_${L}`);
    }
    if (esDict(d.docdatos)) {
      const x = await A.docdatosDe(e);
      for (const [k, v] of Object.entries(d.docdatos)) if ((DOCDATOS as readonly string[]).includes(k)) x[k] = String(v || '').trim().slice(0, 600);
      await poner(`docdatos_${L}`, pyDumpsAscii(x));
    }
    if (esDict(d.impresion)) {
      const imp = await A.impresionDe(e);
      for (const [k, v] of Object.entries(d.impresion)) if (k in IMPRESION_DEF && (TAMANOS_IMP as readonly string[]).includes(v as string)) imp[k] = v;
      await poner(`impresion_${L}`, pyDumpsAscii(imp));
    }
    if (sets.length) await db.run('UPDATE empresas SET ' + sets.map(([k]) => `${k}=?`).join(',') + ' WHERE id=?', ...sets.map(([, v]) => v), L);
    return json({ ok: true });
  });
  app.reemplazar('api_logo_empresa', (orig) => async (c) => {
    await A.login(c);
    const e = await A.empresaActual(c);
    if (!e.ejercicio_id) return orig(c);
    const v = await ajuste('logo', e);
    if (!v) abort(404);
    const [tipo, datos] = String(v).slice(5).split(';base64,', 2);
    return new Response(new Uint8Array(Buffer.from(datos || '', 'base64')), { headers: { 'Content-Type': tipo, 'Cache-Control': 'private, max-age=31536000' } });
  });

  // el aprendiz solo ve en «Ejercicios y prácticas» las empresas de taller que le asignaron
  app.reemplazar('api_ejercicios', (orig) => async (c) => {
    const r = await llamar(orig, c);
    if (r.status !== 200) return r;
    const u = c.cache.get('u') as Row | undefined;
    if (!u || u.role === 'instructor' || A.corrigiendo(c)) return r;
    const d = await cuerpo(r);
    if (!esDict(d)) return r;
    const lista: Row[] = [];
    for (const e of (d.ejercicios || []) as Row[]) if (await leToca(e.id, u.id)) lista.push(e);
    d.ejercicios = lista;
    return json(d);
  });

  // ------------------------------------------------------------------ la pantalla (firmas.js está en public/<taller>/firmas/)
  app.reemplazar('index', (orig) => async (c) => {
    const r = await llamar(orig, c);
    const html = await r.text();
    return new Response(html.replace('</body>', `<script src="firmas/firmas.js?v=${A.VERSION}"></script>\n</body>`), { status: r.status, headers: r.headers });
  });
  void jl;
}

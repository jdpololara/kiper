/**
 * devoluciones.py: el instructor devuelve al aprendiz un documento o todo un libro con una observación; el aprendiz
 * lo corrige (puede editar, rehacer o eliminar ESE documento) y avisa «Ya lo corregí». Tabla devoluciones.
 */
import { db, intentar, type Row } from '@/lib/server/db';
import { pyDumps } from '@/lib/server/py';
import { abort, error, json, type Ctx } from '@/lib/server/taller-app';
import { ahora, json as jl, type Activos } from './base';
import { NOMBRE_DOC } from './constantes';
import { cuerpo, intONull, llamar } from './util';

const RUTAS_DOC = /^\/api\/documentos\/(\d+)(\/rehacer)?\/?$/;
// v1.57: lo devuelto en una práctica CERRADA no le aparece al aprendiz hasta que el instructor la vuelva a abrir
const NO_CERRADA = ` AND NOT EXISTS (SELECT 1 FROM empresas pe JOIN ejercicios px ON px.id=pe.ejercicio_id WHERE pe.id=d.libro_id
  AND NOT (px.publicado=1 AND COALESCE(px.practica_activa,0)=1))`;

export function rutasDevolucionesMod(A: Activos) {
  const { app } = A;
  const err = (msg: string, code = 400) => error(msg, code);
  const NOM = NOMBRE_DOC as Record<string, string>;

  async function usuario(c: Ctx) {
    const uid = c.sesion.uid;
    if (!uid) return null;
    const r = await db.get('SELECT * FROM users WHERE id=?', uid);
    return r ? { ...r } : null;
  }
  const esInstructor = (c: Ctx, u: Row | null) => !!u && (u.role === 'instructor' || A.corrigiendo(c));
  const instructorId = (c: Ctx, u: Row) => (c.sesion.corrige_uid as number) || u.id;
  const nombreDoc = (tipo: string) => NOM[tipo] || tipo;
  async function nombreLibro(lid: number) {
    const e = await db.get('SELECT * FROM empresas WHERE id=?', lid);
    if (!e) return 'Libro';
    if (e.ejercicio_id) {
      const x = await db.get('SELECT titulo FROM ejercicios WHERE id=?', e.ejercicio_id);
      return `Práctica «${x ? x.titulo : 'Práctica'}»`;
    }
    return 'Taller general';
  }
  function hist(d: Row, quien: string, accion: string, texto: unknown) {
    let h = jl(d.historial || '[]', []) as Row[];
    if (!Array.isArray(h)) h = [];
    h.push({ fecha: ahora(), quien, accion, texto: String(texto || '').slice(0, 2000) });
    return pyDumps(h);
  }
  async function abiertaDoc(uid: number, did: number, lid: number, estados = ['por_corregir']) {
    return db.get(`SELECT * FROM devoluciones WHERE usuario_id=? AND estado IN (${estados.map(() => '?').join(',')}) AND libro_id=?
      AND (documento_id=? OR documento_id IS NULL) ORDER BY documento_id IS NULL, id DESC LIMIT 1`, uid, ...estados, lid, did);
  }
  const fila = (d: Row) => ({ ...d, historial: jl(d.historial || '[]', []) });

  // ------------------------------------------------------------ permiso del aprendiz sobre lo que le devolvieron
  const pc0 = A.puedeCorregir;
  A.puedeCorregir = (c: Ctx) => pc0(c) || !!c.cache.get('dev_permiso');
  const mc0 = A.marcaCorreccion;
  A.marcaCorreccion = async (c: Ctx, accion: string) => {
    if (c.cache.get('dev_permiso')) {
      const u = A.yo(c);
      return ` [${accion} por el aprendiz ${u.nombre || u.username} el ${ahora()} (devuelto por el instructor)]`;
    }
    return mc0(c, accion);
  };

  app.beforeRequest(async (c) => {
    const met = c.req.method;
    if (!['PUT', 'DELETE', 'POST'].includes(met)) return;
    const m = RUTAS_DOC.exec(c.ruta);
    if (!m || (met === 'POST' && !m[2]) || (met !== 'POST' && m[2])) return;
    const u = await usuario(c);
    if (!u || esInstructor(c, u)) return;
    const did = parseInt(m[1], 10);
    const d = await db.get('SELECT empresa_id FROM documentos WHERE id=?', did);
    if (d && (await abiertaDoc(u.id, did, d.empresa_id))) c.cache.set('dev_permiso', did);
  });
  app.beforeRequest(async (c) => {
    // número del documento antes de eliminarlo (para el historial)
    if (c.req.method === 'DELETE' && c.cache.get('dev_permiso')) {
      const r = await db.get('SELECT numero FROM documentos WHERE id=?', c.cache.get('dev_permiso'));
      c.cache.set('dev_num', r ? r.numero : null);
    }
  });
  app.afterRequest(async (c, resp) => {
    const did = c.cache.get('dev_permiso') as number | undefined;
    if (!did || resp.status >= 400) return;
    await intentar(async () => {
      const u = A.yo(c);
      const accion = ({ PUT: 'editó el asiento de', DELETE: 'eliminó' } as Record<string, string>)[c.req.method] ?? 'rehízo productos y valores de';
      const r = await db.get('SELECT numero FROM documentos WHERE id=?', did);
      const num = r ? r.numero : (c.cache.get('dev_num') as string) || `documento ${did}`;
      const dv = await db.get(`SELECT * FROM devoluciones WHERE usuario_id=? AND estado='por_corregir' AND (documento_id=? OR documento_id IS NULL)
        ORDER BY documento_id IS NULL, id DESC LIMIT 1`, u.id, did);
      if (dv) await db.run('UPDATE devoluciones SET historial=?, actualizada=? WHERE id=?', hist(dv, u.nombre || u.username, 'cambio', `El aprendiz ${accion} ${num}`), ahora(), dv.id);
    }, undefined);
  });

  // ------------------------------------------------------------ práctica cerrada: el aprendiz entra si tiene algo por corregir en ella
  const es0 = A.eidSesion;
  A.eidSesion = async (c: Ctx, u: Row) => {
    const xp = c.sesion.practica;
    if (xp && u.role !== 'instructor' && !A.corrigiendo(c)) {
      const r = await db.get(`SELECT d.libro_id FROM devoluciones d JOIN empresas e ON e.id=d.libro_id
        JOIN ejercicios x ON x.id=e.ejercicio_id AND x.publicado=1 AND COALESCE(x.practica_activa,0)=1
        WHERE d.usuario_id=? AND e.ejercicio_id=? AND e.dueno_id=? AND d.estado='por_corregir' LIMIT 1`, u.id, xp, u.id);
      if (r) return r.libro_id;
    }
    return es0(c, u);
  };

  // ------------------------------------------------------------ estado: contador para el menú
  app.reemplazar('api_estado', (v0) => async (c) => {
    const resp = await llamar(v0, c);
    if (resp.status !== 200) return resp;
    const out = await cuerpo(resp);
    const extra = await intentar(async () => {
      const u = await usuario(c);
      if (!(u && out && typeof out === 'object' && !Array.isArray(out) && out.usuario)) return null;
      if (u.role === 'instructor') return { dev_revisar: Number((await db.get("SELECT COUNT(*) n FROM devoluciones WHERE estado='corregido'"))!.n) };
      return { por_corregir: Number((await db.get("SELECT COUNT(*) n FROM devoluciones d WHERE d.usuario_id=? AND d.estado='por_corregir'" + (A.corrigiendo(c) ? '' : NO_CERRADA), u.id))!.n) };
    }, null);
    return extra ? json({ ...out, ...extra }) : resp;
  });

  // el documento dice si está devuelto, y al instructor de quién es el libro
  app.reemplazar('api_documento', (v0) => async (c) => {
    const did = Number(c.params.did);
    const resp = await llamar(v0, c);
    if (resp.status !== 200) return resp;
    const d = await cuerpo(resp);
    const nuevo = await intentar(async () => {
      if (!d || typeof d !== 'object') return null;
      const u = await usuario(c);
      const lid = (d.empresa || {}).id || d.empresa_id;
      const e = await db.get('SELECT e.dueno_id, us.nombre, us.username, us.role FROM empresas e LEFT JOIN users us ON us.id=e.dueno_id WHERE e.id=?', lid ?? null);
      const dueno = e && e.role === 'aprendiz' ? e.dueno_id : null;
      if (dueno) {
        let dv: Row | undefined;
        if (esInstructor(c, u)) {
          d.dev_dueno = { id: dueno, nombre: e!.nombre || e!.username };
          dv = await abiertaDoc(dueno, did, lid, ['por_corregir', 'corregido']);
        } else dv = u!.id === dueno ? await abiertaDoc(u!.id, did, lid, ['por_corregir', 'corregido']) : undefined;
        if (dv) {
          d.devolucion = fila(dv);
          d.dev_puede = dv.estado === 'por_corregir' && !esInstructor(c, u);
        }
      }
      return d;
    }, null);
    return nuevo ? json(nuevo) : resp;
  });

  // ------------------------------------------------------------ instructor: devolver
  async function exigeInstructor(c: Ctx) {
    const u = await usuario(c);
    if (!esInstructor(c, u)) abort(403, 'Solo el instructor');
    c.cache.set('u', u);
    return u!;
  }

  app.post('/api/devoluciones', async (c) => {
    await A.login(c);
    const u = await exigeInstructor(c);
    const b = await c.json<Row>();
    const obs = String(b.observacion || '').trim();
    if (obs.length < 3) return err('Escriba qué debe corregir el aprendiz');
    const did = intONull(b.documento_id || 0) || null;
    let lid: number | null, titulo: string;
    if (did) {
      const doc = await db.get('SELECT * FROM documentos WHERE id=?', did);
      if (!doc) return err('Documento no encontrado', 404);
      lid = doc.empresa_id;
      titulo = `${doc.numero} · ${nombreDoc(doc.tipo)}`;
    } else {
      lid = intONull(b.libro_id || 0) || null;
      if (!lid && b.usuario_id) {
        const ap = await db.get('SELECT * FROM users WHERE id=?', intONull(b.usuario_id));
        if (ap && ap.empresa_id) {
          const r = await db.get('SELECT id FROM empresas WHERE grupo_id=? AND dueno_id=? AND COALESCE(ejercicio_id,0)=0 ORDER BY id', ap.empresa_id, ap.id);
          lid = r ? r.id : null;
        }
      }
      if (!lid) return err('Ese aprendiz todavía no tiene libro');
      titulo = 'Todo el libro: ' + (await nombreLibro(lid));
    }
    const e = await db.get('SELECT e.dueno_id, us.role FROM empresas e LEFT JOIN users us ON us.id=e.dueno_id WHERE e.id=?', lid);
    if (!e || e.role !== 'aprendiz') return err('Ese documento no está en el libro de un aprendiz (es de la plantilla o del instructor)');
    const uid = e.dueno_id;
    let quien = 'Instructor';
    const r = await db.get('SELECT nombre, username FROM users WHERE id=?', instructorId(c, u));
    if (r) quien = r.nombre || r.username;
    const previa = await db.get("SELECT * FROM devoluciones WHERE usuario_id=? AND libro_id=? AND COALESCE(documento_id,0)=? AND estado IN ('por_corregir','corregido') ORDER BY id",
      uid, lid, did || 0);
    let nid: number;
    if (previa) {
      await db.run("UPDATE devoluciones SET observacion=?, estado='por_corregir', historial=?, actualizada=?, instructor_id=? WHERE id=?",
        obs, hist(previa, quien, 'devuelto', obs), ahora(), instructorId(c, u), previa.id);
      nid = previa.id;
    } else {
      nid = (await db.run(`INSERT INTO devoluciones(usuario_id, libro_id, documento_id, titulo, observacion, estado, historial, instructor_id, creada, actualizada)
        VALUES(?,?,?,?,?,'por_corregir',?,?,?,?) RETURNING id`, uid, lid, did, titulo, obs, hist({}, quien, 'devuelto', obs), instructorId(c, u), ahora(), ahora())).id;
    }
    const ap = (await db.get('SELECT nombre, username FROM users WHERE id=?', uid))!;
    return { ok: true, id: nid, aprendiz: ap.nombre || ap.username };
  }, 'dev_crear');

  async function lista(where: string, args: unknown[]) {
    const L = await db.all(`SELECT d.*, us.nombre aprendiz, us.username, e.nombre empresa, e.grupo_id, doc.numero doc_numero, doc.tipo doc_tipo, doc.estado doc_estado,
      doc.total doc_total, doc.fecha doc_fecha FROM devoluciones d JOIN users us ON us.id=d.usuario_id JOIN empresas e ON e.id=d.libro_id
      LEFT JOIN documentos doc ON doc.id=d.documento_id WHERE ${where}
      ORDER BY CASE d.estado WHEN 'corregido' THEN 0 WHEN 'por_corregir' THEN 1 ELSE 2 END, d.actualizada DESC, d.id`, ...args);
    const nombres = new Map<number, string>();
    for (const d of L) {
      d.historial = jl(d.historial || '[]', []);
      if (!nombres.has(d.libro_id)) nombres.set(d.libro_id, await nombreLibro(d.libro_id));
      d.libro = nombres.get(d.libro_id);
      d.aprendiz = d.aprendiz || d.username;
      d.doc_borrado = !!d.documento_id && !d.doc_numero;
    }
    if (L.length) {
      const fichas = new Map((await db.all('SELECT id, nombre FROM fichas')).map((r) => [r.id, r.nombre]));
      if (fichas.size > 1) {
        const pf = new Map((await db.all('SELECT id, ficha_id FROM empresas WHERE grupo_id IS NULL')).map((r) => [r.id, r.ficha_id]));
        for (const d of L) d.ficha = fichas.get(pf.get(d.grupo_id)) ?? null;
      }
    }
    return L;
  }
  const entero = (v: string) => {
    const n = intONull(v);
    if (n === null) throw new Error(`invalid literal for int(): ${v}`);
    return n;
  };

  app.get('/api/instructor/devoluciones', async (c) => {
    await A.login(c);
    await exigeInstructor(c);
    let where = '1=1';
    const args: unknown[] = [];
    if (c.args.get('usuario_id')) {
      where += ' AND d.usuario_id=?';
      args.push(entero(c.args.get('usuario_id')!));
    }
    if (c.args.get('documento_id')) {
      where += ' AND d.documento_id=?';
      args.push(entero(c.args.get('documento_id')!));
    }
    return json(await lista(where, args));
  }, 'dev_lista_instr');

  app.get('/api/instructor/devoluciones/libros/<int:uid>', async (c) => {
    await A.login(c);
    await exigeInstructor(c);
    const L = await db.all(`SELECT e.id, (SELECT COUNT(*) FROM documentos x WHERE x.empresa_id=e.id) docs FROM empresas e
      JOIN users us ON us.id=e.dueno_id WHERE e.dueno_id=? AND e.grupo_id=us.empresa_id ORDER BY COALESCE(e.ejercicio_id,0), e.id`, Number(c.params.uid));
    for (const x of L) {
      x.docs = Number(x.docs);
      x.nombre = await nombreLibro(x.id);
    }
    return json(L);
  }, 'dev_libros');

  app.post('/api/instructor/devoluciones/<int:vid>', async (c) => {
    await A.login(c);
    const u = await exigeInstructor(c);
    const vid = Number(c.params.vid);
    const b = await c.json<Row>();
    const d0 = await db.get('SELECT * FROM devoluciones WHERE id=?', vid);
    if (!d0) return err('No encontrada', 404);
    const d = { ...d0 };
    const r = await db.get('SELECT nombre, username FROM users WHERE id=?', instructorId(c, u));
    const quien = r ? r.nombre || r.username : 'Instructor';
    const acc = b.accion;
    if (acc === 'aceptar') {
      await db.run("UPDATE devoluciones SET estado='aceptada', historial=?, actualizada=? WHERE id=?", hist(d, quien, 'aceptado', b.observacion || 'Quedó bien'), ahora(), vid);
    } else if (acc === 'devolver') {
      const obs = String(b.observacion || '').trim();
      if (obs.length < 3) return err('Escriba qué le falta corregir');
      await db.run("UPDATE devoluciones SET estado='por_corregir', observacion=?, historial=?, actualizada=? WHERE id=?", obs, hist(d, quien, 'devuelto', obs), ahora(), vid);
    } else if (acc === 'borrar') {
      await db.run('DELETE FROM devoluciones WHERE id=?', vid);
    } else return err('Acción no válida');
    return { ok: true };
  }, 'dev_accion_instr');

  // ------------------------------------------------------------ aprendiz
  async function mia(c: Ctx, vid: number) {
    const d = await db.get('SELECT * FROM devoluciones WHERE id=? AND usuario_id=?', vid, A.yo(c).id);
    if (!d) abort(404, 'No encontrada');
    return { ...d };
  }
  app.get('/api/devoluciones', async (c) => {
    const u = await A.login(c);
    return json(await lista('d.usuario_id=?' + (A.corrigiendo(c) ? '' : NO_CERRADA), [u.id]));
  }, 'dev_mias');
  app.post('/api/devoluciones/<int:vid>/listo', async (c) => {
    const u = await A.login(c);
    const vid = Number(c.params.vid);
    const d = await mia(c, vid);
    if (d.estado !== 'por_corregir') return err('Esto ya no está por corregir');
    const txt = String((await c.json<Row>()).respuesta || '').trim();
    await db.run("UPDATE devoluciones SET estado='corregido', respuesta=?, historial=?, actualizada=? WHERE id=?",
      txt.slice(0, 2000), hist(d, u.nombre || u.username, 'corregido', txt || 'Ya lo corregí'), ahora(), vid);
    return { ok: true };
  }, 'dev_listo');
  app.post('/api/devoluciones/<int:vid>/seguir', async (c) => {
    const u = await A.login(c);
    const vid = Number(c.params.vid);
    const d = await mia(c, vid);
    if (d.estado !== 'corregido') return err('Esto no está esperando revisión');
    await db.run("UPDATE devoluciones SET estado='por_corregir', historial=?, actualizada=? WHERE id=?", hist(d, u.nombre || u.username, 'sigue', 'Siguió corrigiendo'), ahora(), vid);
    return { ok: true };
  }, 'dev_seguir');
  app.post('/api/devoluciones/<int:vid>/abrir', async (c) => {
    const u = await A.login(c);
    const d = await mia(c, Number(c.params.vid));
    if (!A.corrigiendo(c) && (await A.practicaOculta(d.libro_id))) abort(404, 'No encontrada');
    const e = await db.get('SELECT * FROM empresas WHERE id=?', d.libro_id);
    if (!e || e.dueno_id !== u.id) return err('Ese libro ya no está disponible');
    if ((e.grupo_id ?? null) !== (u.empresa_id ?? null)) return err('Eso quedó en otra empresa: pídale al instructor que lo revise');
    if (e.ejercicio_id) c.sesion.practica = e.ejercicio_id;
    else delete c.sesion.practica;
    let ir = '#/';
    if (d.documento_id && (await db.get('SELECT 1 FROM documentos WHERE id=? AND empresa_id=?', d.documento_id, e.id))) ir = `#/doc/${d.documento_id}`;
    return { ok: true, ir };
  }, 'dev_abrir');

  return {};
}

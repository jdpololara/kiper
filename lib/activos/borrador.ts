/**
 * borrador.py (2026-11-26): lo que registra el aprendiz queda en BORRADOR (lo edita, rehace o elimina sin gastar
 * ediciones), lo revisa en «Mis borradores» y lo envía; el instructor da un código de corrección (o reabre sin
 * código) para volverlo a borrador. Las ventas POS y el ajuste AC no quedan en borrador. Tablas borradores y
 * codigos_correccion.
 */
import { randomInt } from 'node:crypto';
import { db, intentar, type Row } from '@/lib/server/db';
import { abort, error, json, type Ctx } from '@/lib/server/taller-app';
import { ahora, type Activos } from './base';
import { NOMBRE_DOC } from './constantes';
import { cuerpo, intONull, llamar } from './util';

const NO_BORRADOR = new Set(['POS', 'AC']);
const RUTAS_DOC = /^\/api\/documentos\/(\d+)(\/rehacer|\/anular)?\/?$/;
const LETRAS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function rutasBorrador(A: Activos) {
  const { app } = A;
  const err = (msg: string, code = 400) => error(msg, code);
  const NOM = NOMBRE_DOC as Record<string, string>;

  const activo = async () => {
    const r = await db.get("SELECT v FROM settings WHERE k='borrador_aprendiz'");
    return (r ? r.v : '1') === '1';
  };
  async function usuario(c: Ctx) {
    const uid = c.sesion.uid;
    if (!uid) return null;
    const r = await db.get('SELECT * FROM users WHERE id=? AND activo=1', uid);
    return r ? { ...r } : null;
  }
  const esAprendiz = (c: Ctx, u: Row | null | undefined) => !!u && u.role !== 'instructor' && !A.corrigiendo(c);
  const esInstructor = (c: Ctx, u: Row | null | undefined) => !!u && (u.role === 'instructor' || A.corrigiendo(c));
  const estadoDoc = async (did: number) => {
    const r = await db.get('SELECT * FROM borradores WHERE documento_id=?', did);
    return r ? { ...r } : null;
  };
  const enBorrador = async (did: number, uid: number | null = null) => {
    const r = await estadoDoc(did);
    return !!r && r.estado === 'borrador' && (uid === null || r.usuario_id === uid);
  };
  const duenoLibro = async (lid: number) => {
    const r = await db.get('SELECT dueno_id FROM empresas WHERE id=?', lid);
    return r ? r.dueno_id : null;
  };

  // ------------------------------------------------------------ lo nuevo del aprendiz queda en borrador
  app.afterRequest(async (c, resp) => {
    const docs = c.cache.get('docs_nuevos') as number[] | undefined;
    const u = c.cache.get('u') as Row | undefined;
    if (!docs || !docs.length || !u || resp.status >= 400 || !esAprendiz(c, u) || !(await activo())) return;
    const nuevo = await intentar(async () => {
      let n = 0;
      for (const did of docs) {
        const d = await db.get('SELECT id, tipo, empresa_id, referencia FROM documentos WHERE id=?', did);
        if (!d || NO_BORRADOR.has(d.tipo)) continue;
        await db.run('INSERT INTO borradores(documento_id, usuario_id, libro_id, estado, creado) VALUES(?,?,?,?,?) ON CONFLICT DO NOTHING', did, u.id, d.empresa_id, 'borrador', ahora());
        n += 1;
      }
      if (!n) return null;
      const data = await cuerpo(resp);
      return data && typeof data === 'object' && !Array.isArray(data) ? json({ ...data, borrador: true }, resp.status) : null;
    }, null);
    return nuevo || undefined;
  });

  // ------------------------------------------------------------ permiso: el aprendiz corrige libremente SUS borradores
  app.beforeRequest(async (c) => {
    const met = c.req.method;
    if (!['PUT', 'DELETE', 'POST'].includes(met)) return;
    const m = RUTAS_DOC.exec(c.ruta);
    if (!m) return;
    const sufijo = m[2];
    if ((met === 'POST' && !sufijo) || (met !== 'POST' && sufijo)) return;
    const u = await usuario(c);
    if (!esAprendiz(c, u)) return;
    const did = parseInt(m[1], 10);
    if (await enBorrador(did, u!.id)) {
      c.cache.set('borr_permiso', did);
      if (sufijo !== '/anular') c.cache.set('dev_permiso', did);
    }
  });
  const pc0 = A.puedeCorregir;
  A.puedeCorregir = (c: Ctx) => !!c.cache.get('borr_permiso') || pc0(c);
  const mc0 = A.marcaCorreccion;
  A.marcaCorreccion = async (c: Ctx, accion: string) => (c.cache.get('borr_permiso') ? '' : mc0(c, accion));
  app.afterRequest(async (c, resp) => {
    const did = c.cache.get('borr_permiso');
    if (did && c.req.method === 'DELETE' && resp.status < 400) await intentar(() => db.run('DELETE FROM borradores WHERE documento_id=?', did), undefined);
  });

  // ------------------------------------------------------------ revisión antes de enviar
  async function revisar(lid: number, uid: number, soloIds: Set<number> | null = null): Promise<[Row[], Row[]]> {
    let ids: number[] = (await db.all(`SELECT b.documento_id FROM borradores b JOIN documentos d ON d.id=b.documento_id
      WHERE b.usuario_id=? AND b.libro_id=? AND b.estado='borrador' ORDER BY b.documento_id`, uid, lid)).map((r) => r.documento_id);
    if (soloIds && soloIds.size) ids = ids.filter((i) => soloIds.has(i));
    const An = await intentar<Row | null>(() => A.corrAnalizar(lid), null);
    const docs: Row[] = [], generales: Row[] = [];
    if (An) {
      const porId = new Map((An.documentos as Row[]).map((d) => [d.id, d]));
      for (const did of ids) {
        const d = porId.get(did);
        if (!d) continue;
        docs.push({ id: d.id, tipo: d.tipo, nombre_tipo: d.nombre_tipo, numero: d.numero, fecha: d.fecha, tercero: d.tercero, total: d.total, estado: d.estado,
          pendiente: d.pendiente, problemas: d.problemas, asiento: (d.asiento as Row[]).map((l) => ({ cuenta: l.cuenta, cuenta_nombre: l.cuenta_nombre ?? null, debito: l.debito, credito: l.credito })) });
      }
      for (const p of An.problemas as Row[]) if (['dinero', 'inventario', 'contrarios', 'turnos'].includes(p.seccion)) generales.push({ nivel: p.nivel, texto: p.texto, doc: p.doc ?? null });
    } else {
      for (const did of ids) {
        const d = await db.get('SELECT id, tipo, numero, fecha, total, estado FROM documentos WHERE id=?', did);
        if (d) docs.push({ ...d, nombre_tipo: NOM[d.tipo] ?? d.tipo, problemas: [], asiento: [], pendiente: false, tercero: null });
      }
    }
    const rango = (d: Row) => ((d.problemas as Row[]).some((p) => p.nivel === 'mal') ? 0 : d.problemas.length ? 1 : 2);
    docs.sort((a, b) => rango(a) - rango(b) || (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : 0) || a.id - b.id);
    return [docs, generales];
  }
  async function libroAprendiz(c: Ctx): Promise<[Row, Row]> {
    const u = await usuario(c);
    if (!u) abort(401, 'Inicie sesión');
    c.cache.set('u', u);
    return [u, await A.empresaActual(c)];
  }

  app.get('/api/borradores', async (c) => {
    await A.login(c);
    const [u, e] = await libroAprendiz(c);
    const [docs, generales] = await revisar(e.id, u.id);
    const env = Number((await db.get("SELECT COUNT(*) n FROM borradores WHERE usuario_id=? AND libro_id=? AND estado='enviado'", u.id, e.id))!.n);
    const mal = docs.filter((d) => (d.problemas as Row[]).some((p) => p.nivel === 'mal')).length + generales.filter((p) => p.nivel === 'mal').length;
    return json({ activo: await activo(), documentos: docs, generales, enviados: env, mal });
  }, 'borr_lista');

  app.post('/api/borradores/enviar', async (c) => {
    await A.login(c);
    const [u, e] = await libroAprendiz(c);
    if (!esAprendiz(c, u)) return err('Solo el aprendiz envía sus borradores');
    const d = await c.json<Row>();
    const ids = ((d.ids || []) as unknown[]).filter((x) => /^\d+$/.test(String(x))).map((x) => parseInt(String(x), 10));
    const todos: number[] = (await db.all("SELECT documento_id FROM borradores WHERE usuario_id=? AND libro_id=? AND estado='borrador' ORDER BY documento_id", u.id, e.id)).map((r) => r.documento_id);
    const sel = d.todos ? todos : ids.filter((i) => todos.includes(i));
    if (!sel.length) return err('No hay borradores para enviar');
    await db.run(`UPDATE borradores SET estado='enviado', enviado=?, veces=COALESCE(veces,0)+1 WHERE documento_id IN (${sel.map(() => '?').join(',')})`, ahora(), ...sel);
    return { ok: true, enviados: sel.length, quedan: todos.length - sel.length };
  }, 'borr_enviar');

  app.get('/api/borradores/doc/<int:did>', async (c) => {
    const u = await A.login(c);
    const did = Number(c.params.did);
    const e = await A.empresaActual(c);
    const d = await db.get('SELECT id, tipo, numero, estado, usuario_id, empresa_id FROM documentos WHERE id=? AND empresa_id=?', did, e.id);
    if (!d) abort(404);
    const b = await estadoDoc(did);
    const sinB = NO_BORRADOR.has(d.tipo);
    const out: Row = { activo: await activo(), estado: (b || {}).estado || (sinB ? '' : 'enviado'), enviado: (b || {}).enviado ?? null,
      aprendiz: esAprendiz(c, u), instructor: esInstructor(c, u), propio: (b || {}).usuario_id === u.id || (await duenoLibro(e.id)) === u.id, tipo: d.tipo, sin_borrador: sinB };
    if (!b) out.estado = sinB ? '' : 'sin_registro';
    if (out.estado === 'borrador' && esAprendiz(c, u)) {
      const [docs] = await revisar(e.id, u.id, new Set([did]));
      out.problemas = docs.length ? docs[0].problemas : [];
    }
    if (d.tipo === 'AF') {
      const a = await db.get('SELECT id FROM activos WHERE documento_id=? ORDER BY id', did);
      out.activo_id = a ? a.id : null;
    }
    const dueno = await duenoLibro(e.id);
    if (esInstructor(c, u) && dueno) {
      const r = await db.get('SELECT id, nombre, username, role FROM users WHERE id=?', dueno);
      if (r && r.role !== 'instructor') out.dueno = { id: r.id, nombre: r.nombre || r.username, libro: e.id };
    }
    return json(out);
  }, 'borr_doc');

  // ------------------------------------------------------------ código de corrección
  const vigente = (x: Row) => !x.usado && (!x.vence || x.vence >= ahora());
  /** Pone otra vez en borrador lo que el aprendiz ya había enviado (un documento o todo el libro). */
  async function reabrir(uid: number, lid: number | null, did: number | null, motivo: string) {
    const docs = did
      ? await db.all('SELECT id, tipo, empresa_id FROM documentos WHERE id=?', did)
      : await db.all('SELECT id, tipo, empresa_id FROM documentos WHERE empresa_id=? AND usuario_id=? ORDER BY id', lid, uid);
    let n = 0;
    for (const d of docs) {
      if (NO_BORRADOR.has(d.tipo)) continue;
      const ref = (await db.get('SELECT referencia FROM documentos WHERE id=?', d.id))!.referencia || '';
      if (!did && ['SALDO INICIAL', 'INV. INICIAL'].includes(ref)) continue;
      await db.run(`INSERT INTO borradores(documento_id, usuario_id, libro_id, estado, creado, reabierto) VALUES(?,?,?,?,?,?)
        ON CONFLICT(documento_id) DO UPDATE SET estado='borrador', reabierto=?, usuario_id=?`, d.id, uid, d.empresa_id, 'borrador', ahora(), motivo, motivo, uid);
      n += 1;
    }
    return n;
  }
  const aleatorio = (n: number) => Array.from({ length: n }, () => LETRAS[randomInt(LETRAS.length)]).join('');
  async function codigoNuevo() {
    for (let i = 0; i < 50; i++) {
      const x = aleatorio(6);
      if (!(await db.get('SELECT 1 FROM codigos_correccion WHERE codigo=? AND usado IS NULL', x))) return x;
    }
    return aleatorio(8);
  }
  async function instr(c: Ctx) {
    const u = await usuario(c);
    if (!esInstructor(c, u)) abort(403, 'Solo el instructor');
    c.cache.set('u', u);
    return u!;
  }
  async function librosAprendiz(uid: number): Promise<[Row, Row[]]> {
    const r = await db.get("SELECT id, nombre, username, empresa_id FROM users WHERE id=? AND role!='instructor'", uid);
    if (!r) abort(404, 'Aprendiz no encontrado');
    const out: Row[] = [];
    for (const e of await db.all('SELECT e.id, e.nombre, e.ejercicio_id FROM empresas e WHERE e.dueno_id=? ORDER BY e.id', uid)) {
      let nombre = 'Taller general';
      if (e.ejercicio_id) {
        const x = await db.get('SELECT titulo FROM ejercicios WHERE id=?', e.ejercicio_id);
        nombre = `Práctica «${x ? x.titulo : e.ejercicio_id}»`;
      }
      const n = Number((await db.get('SELECT COUNT(*) n FROM documentos WHERE empresa_id=?', e.id))!.n);
      const b = Number((await db.get("SELECT COUNT(*) n FROM borradores WHERE libro_id=? AND estado='borrador'", e.id))!.n);
      out.push({ id: e.id, nombre, docs: n, borradores: b });
    }
    return [{ ...r }, out];
  }

  app.get('/api/instructor/borradores/<int:uid>', async (c) => {
    await instr(c);
    const uid = Number(c.params.uid);
    const [a, libros] = await librosAprendiz(uid);
    const cods = await db.all('SELECT * FROM codigos_correccion WHERE usuario_id=? ORDER BY id DESC LIMIT 20', uid);
    for (const x of cods) {
      x.vigente = vigente(x);
      if (x.documento_id) {
        const d = await db.get('SELECT numero FROM documentos WHERE id=?', x.documento_id);
        x.doc_numero = d ? d.numero : '(eliminado)';
      }
    }
    const bor = Object.fromEntries((await db.all('SELECT documento_id, estado FROM borradores WHERE usuario_id=? ORDER BY documento_id', uid)).map((r) => [String(r.documento_id), r.estado]));
    return json({ aprendiz: { id: a.id, nombre: a.nombre || a.username }, libros, codigos: cods, estados: bor });
  }, 'borr_instr_info');

  app.post('/api/instructor/codigos_correccion', async (c) => {
    const u = await instr(c);
    const d = await c.json<Row>();
    let uid = intONull(d.usuario_id || 0) ?? 0;
    const did = intONull(d.documento_id || 0) || null;
    let lid = intONull(d.libro_id || 0) || null;
    if (did) {
      const r = await db.get('SELECT empresa_id FROM documentos WHERE id=?', did);
      if (!r) abort(404, 'Documento no encontrado');
      lid = r.empresa_id;
      uid = uid || (await duenoLibro(lid!));
    }
    if (!uid) return err('Falta el aprendiz');
    const [a, libros] = await librosAprendiz(uid);
    if (lid && !libros.some((x) => x.id === lid)) return err('Ese libro no es de este aprendiz');
    if (!lid) lid = libros.length ? libros[0].id : null;
    if (!lid) return err('Este aprendiz todavía no tiene libros');
    const dias = Math.max(1, Math.min(30, intONull(d.dias || 3) ?? 3));
    const t = ahora().slice(0, 19);
    const venceD = new Date(Date.parse(t.replace(' ', 'T') + 'Z') + dias * 86400000);
    const vence = venceD.toISOString().slice(0, 19).replace('T', ' ');
    const codigo = await codigoNuevo();
    await db.run('INSERT INTO codigos_correccion(codigo, usuario_id, libro_id, documento_id, nota, instructor_id, creado, vence) VALUES(?,?,?,?,?,?,?,?)',
      codigo, uid, lid, did, String(d.nota || '').trim().slice(0, 500), c.sesion.corrige_uid || u.id, ahora(), vence);
    let reab = 0;
    if (d.ya) { // reabrir de una vez, sin que el aprendiz escriba el código
      reab = await reabrir(uid, lid, did, `Reabierto por el instructor el ${ahora()}`);
      await db.run('UPDATE codigos_correccion SET usado=?, docs=? WHERE codigo=? AND usuario_id=?', ahora() + ' (reabierto por el instructor)', reab, codigo, uid);
    }
    return { ok: true, codigo, vence, aprendiz: a.nombre || a.username, reabiertos: reab };
  }, 'borr_codigo_crear');

  app.delete('/api/instructor/codigos_correccion/<int:cid>', async (c) => {
    await instr(c);
    await db.run('DELETE FROM codigos_correccion WHERE id=? AND usado IS NULL', Number(c.params.cid));
    return { ok: true };
  }, 'borr_codigo_borrar');

  app.post('/api/borradores/codigo', async (c) => {
    const u = await A.login(c);
    if (!esAprendiz(c, u)) return err('El código lo escribe el aprendiz en su cuenta');
    const cod = String((await c.json<Row>()).codigo ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    const x = await db.get('SELECT * FROM codigos_correccion WHERE codigo=? AND usuario_id=? ORDER BY id DESC LIMIT 1', cod, u.id);
    if (!x) return err('Ese código no es válido para usted. Revise que esté bien escrito o pídale otro al instructor.');
    if (x.usado) return err('Ese código ya se usó. Pídale otro al instructor.');
    if (x.vence && x.vence < ahora()) return err('Ese código ya venció. Pídale otro al instructor.');
    const n = await reabrir(u.id, x.libro_id, x.documento_id, `Código ${cod} del ${ahora()}`);
    await db.run('UPDATE codigos_correccion SET usado=?, docs=? WHERE id=?', ahora(), n, x.id);
    const lib = x.libro_id ? await db.get('SELECT ejercicio_id FROM empresas WHERE id=?', x.libro_id) : null;
    let msg = n ? `Listo: ${n} documento(s) volvieron a borrador. Corrija lo que necesite y vuelva a enviarlos.` : 'El código es válido, pero no había documentos para reabrir.';
    const otro = await intentar(async () => !!x.libro_id && (await A.empresaActual(c)).id !== x.libro_id, false);
    if (otro) msg += ' Ojo: esos documentos están en otro libro' + (lib && lib.ejercicio_id ? ' (una práctica)' : '') + '; entre a ese libro para verlos.';
    return { ok: true, reabiertos: n, mensaje: msg, documento_id: x.documento_id };
  }, 'borr_usar_codigo');

  // ------------------------------------------------------------ ajuste del instructor: encender o apagar el borrador
  app.get('/api/instructor/borrador_aprendiz', async (c) => {
    await A.instructor(c);
    return { activo: await activo() };
  }, 'borr_modo_ver');
  app.put('/api/instructor/borrador_aprendiz', async (c) => {
    await A.instructor(c);
    const v = (await c.json<Row>()).activo ? '1' : '0';
    await db.run("INSERT INTO settings(k, v) VALUES('borrador_aprendiz', ?) ON CONFLICT(k) DO UPDATE SET v=?", v, v);
    return { activo: v === '1' };
  }, 'borr_modo');

  // ------------------------------------------------------------ estado (contador del menú) y errores del instructor
  app.reemplazar('api_estado', (v0) => async (c) => {
    const resp = await llamar(v0, c);
    if (resp.status !== 200) return resp;
    const out = await cuerpo(resp);
    const nuevo = await intentar(async () => {
      const u = await usuario(c);
      if (!(u && out && typeof out === 'object' && !Array.isArray(out) && out.usuario)) return null;
      const extra: Row = { borrador_activo: await activo() };
      if (esAprendiz(c, u)) {
        extra.borradores = Number((await db.get("SELECT COUNT(*) n FROM borradores b JOIN documentos d ON d.id=b.documento_id WHERE b.usuario_id=? AND b.estado='borrador'", u.id))!.n);
      }
      return { ...out, ...extra };
    }, null);
    return nuevo ? json(nuevo) : resp;
  });
  app.reemplazar('corr_errores', (v0) => async (c) => {
    const resp = await llamar(v0, c);
    if (resp.status !== 200) return resp;
    const out = await cuerpo(resp);
    if (!(out && typeof out === 'object' && !Array.isArray(out) && out.libro)) return resp;
    const borr = (await db.all("SELECT documento_id FROM borradores WHERE libro_id=? AND estado='borrador' ORDER BY documento_id", out.libro)).map((r) => r.documento_id);
    const env = Object.fromEntries((await db.all("SELECT documento_id, enviado FROM borradores WHERE libro_id=? AND estado='enviado' ORDER BY documento_id", out.libro)).map((r) => [String(r.documento_id), r.enviado]));
    return json({ ...out, borradores: borr, enviados: env });
  });
}

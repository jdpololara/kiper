/**
 * arqueos.py: arqueo de caja con supervisor y repositorio de actas (v1.52; v1.61 corrección del acta y visto bueno).
 * Tablas pos_arqueos y pos_conteos. Durante un arqueo la caja queda suspendida; cuando el cajero cierra solo su
 * turno también queda un acta «Cierre de turno».
 */
import { createHash } from 'node:crypto';
import { hashClave } from '@/lib/server/claves';
import { db, intentar, type Row } from '@/lib/server/db';
import { pyDumps, pyDumpsAscii, pyDumpsOrdenado, pyFloatRepr, pyStr } from '@/lib/server/py';
import { abort, error, json, type Ctx } from '@/lib/server/taller-app';
import { ahora, json as jl, miles, pesos, type Activos } from './base';
import { DENOMINACIONES, limpiaDen, sumaDen } from './pos';
import { cuerpo, intONull } from './util';

const ACTIVOS = ['en_curso', 'conciliacion', 'por_firmar']; // la caja está suspendida
const ABIERTOS = ['asignado', ...ACTIVOS];
const TIPOS: Record<string, string> = { sorpresa: 'Arqueo sorpresa', cierre: 'Arqueo de cierre de turno', autocierre: 'Cierre de turno (sin supervisor)' };
const ESTADOS: Record<string, string> = {
  asignado: 'Designado, sin empezar', en_curso: 'Conteo en curso', conciliacion: 'Confrontación con el sistema',
  por_firmar: 'Esperando la firma del cajero', cerrado: 'Acta firmada', anulado: 'Anulado',
};
const qs = (xs: unknown[]) => xs.map(() => '?').join(',');
const puntos = (x: number) => miles(x).replace(/,/g, '.');
/** {k: int(v)} de la planilla: solo denominaciones válidas con cifras (y > 0, o >= 0 si se permite el cero). */
function planilla(x: unknown, cero: boolean, menos: boolean): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries((x && typeof x === 'object' ? x : {}) as Row)) {
    if (!DENOMINACIONES.includes(k)) continue;
    let s = pyStr(v).trim();
    if (menos) s = s.replace(/^-+/, '');
    if (!/^\d+$/.test(s)) continue;
    const n = intONull(v);
    if (n === null || (cero ? n < 0 : n <= 0)) continue;
    out[k] = n;
  }
  return out;
}
/** Igualdad de dos dict de Python (sin importar el orden de las llaves). */
const mismo = (a: unknown, b: unknown) => pyDumpsOrdenado(JSON.stringify(a ?? null)) === pyDumpsOrdenado(JSON.stringify(b ?? null));
const fl = (x: unknown) => (x === null || x === undefined ? 'null' : pyFloatRepr(Number(x)));

export function rutasArqueos(A: Activos) {
  const { app } = A;
  const J = (x: unknown, d: unknown = null) => {
    const v = x ? jl(x as string, null) : null;
    return v === null ? d : v;
  };
  const esInstr = (c: Ctx) => A.yo(c).role === 'instructor';
  /** v1.57: el arqueo de una práctica cerrada no le aparece al aprendiz. */
  const oculto = async (c: Ctx, a: Row) => (esInstr(c) || A.corrigiendo(c) ? false : !!(await A.practicaOculta(a.libro_id)));
  async function nombreU(uid: unknown) {
    if (!uid) return '';
    const u = await db.get('SELECT nombre, username FROM users WHERE id=?', uid);
    return u ? u.nombre || u.username : '?';
  }
  async function infoUsuario(uid: unknown) {
    const u0 = await db.get(`SELECT u.id, u.nombre, u.username, u.role, u.cargo, e.nombre empresa, f.nombre ficha FROM users u
      LEFT JOIN empresas e ON e.id=u.empresa_id LEFT JOIN fichas f ON f.id=e.ficha_id WHERE u.id=?`, uid);
    if (!u0) return { id: uid, nombre: '?' };
    const u: Row = { ...u0, nombre: u0.nombre || u0.username };
    u.rol = u.role === 'instructor' ? 'Instructor' : !u.empresa ? (u.cargo === 'supervisor' ? 'Supervisor invitado' : 'Sin empresa') : 'Aprendiz';
    return u;
  }
  async function libroInfo(lid: number) {
    const e = await db.get('SELECT * FROM empresas WHERE id=?', lid);
    if (!e) return { empresa: '?', nit: '', practica: null, grupo_id: null };
    const gp = (await db.get('SELECT * FROM empresas WHERE id=?', e.grupo_id || e.id)) || e;
    let prac: string | null = null;
    if (e.ejercicio_id) {
      const x = await db.get('SELECT titulo FROM ejercicios WHERE id=?', e.ejercicio_id);
      prac = x ? x.titulo : 'Práctica';
    }
    const f = await db.get('SELECT nombre FROM fichas WHERE id=?', gp.ficha_id ?? null);
    return { empresa: gp.nombre, nit: gp.nit || '', ciudad: gp.ciudad || '', direccion: gp.direccion || '', practica: prac, grupo_id: gp.id, ficha: f ? f.nombre : '', ficha_id: gp.ficha_id ?? null };
  }
  async function arqueo(aid: number) {
    const a = await db.get('SELECT * FROM pos_arqueos WHERE id=?', aid);
    if (!a) abort(404, 'Arqueo no encontrado');
    return { ...a } as Row;
  }
  function rolEn(c: Ctx, a: Row) {
    const u = A.yo(c);
    if (u.id === a.supervisor_id) return 'supervisor';
    if (u.id === a.cajero_id) return 'cajero';
    if (esInstr(c)) return 'instructor';
    abort(403, 'Este arqueo no es suyo');
  }
  async function turno(tid: number) {
    const t = await db.get('SELECT * FROM pos_turnos WHERE id=?', tid);
    if (!t) abort(404, 'Turno no encontrado');
    return { ...t } as Row;
  }
  async function nota(a: Row, quienId: number, rol: string, texto: string, auto = false) {
    const n = J(a.notas, []) as Row[];
    n.push({ hora: ahora(), quien: await nombreU(quienId), rol, texto: texto.slice(0, 600), auto });
    a.notas = pyDumps(n);
    await db.run('UPDATE pos_arqueos SET notas=? WHERE id=?', a.notas, a.id);
  }
  async function arqueoActivoTurno(tid: number) {
    const r = await db.get(`SELECT * FROM pos_arqueos WHERE turno_id=? AND estado IN (${qs(ACTIVOS)}) ORDER BY id DESC LIMIT 1`, tid, ...ACTIVOS);
    return r ? { ...r } : null;
  }
  async function numeroActa() {
    let n = 0;
    for (const r of await db.all('SELECT acta_numero FROM pos_arqueos WHERE acta_numero IS NOT NULL')) {
      const m = /(\d+)$/.exec(r.acta_numero || '');
      if (m) n = Math.max(n, parseInt(m[1], 10));
    }
    return `ARQ-${String(n + 1).padStart(4, '0')}`;
  }
  function comparar(c1: Row, c2: Row) {
    const out: Row = {};
    for (const k of DENOMINACIONES) if (c1[k] || c2[k]) out[k] = [c1[k] ?? 0, c2[k] ?? 0];
    return out;
  }

  // ------------------------------------------------------------ la caja queda suspendida durante un arqueo
  app.beforeRequest(async (c) => {
    const p = c.ruta;
    if (!['POST', 'PUT', 'DELETE'].includes(c.req.method)) return;
    if (!(['/api/documentos/POS', '/api/documentos/pos', '/api/documentos/NCV', '/api/documentos/ncv', '/api/pos/turno/cerrar'].includes(p) || p.startsWith('/api/pos/turno/movimiento'))) return;
    const u = await A.usuario(c);
    if (!u) return;
    const eid = await intentar(() => A.eidSesion(c, u), undefined);
    if (eid === undefined) return;
    const t = eid ? await A.turnoAbierto(eid, u.id) : null;
    const a = t ? await arqueoActivoTurno(t.id) : null;
    if (a) {
      return error(`Su caja está en arqueo con ${await nombreU(a.supervisor_id)}. Mientras dura el arqueo no se puede vender, ` +
        'registrar ingresos o retiros ni cerrar el turno. Termine el arqueo (Aula Contable › Arqueos de caja).', 400);
    }
  });

  // ------------------------------------------------------------ acta automática cuando el cajero cierra solo su turno
  app.afterRequest(async (c, resp) => {
    if (!(c.ruta === '/api/pos/turno/cerrar' && c.req.method === 'POST' && resp.status === 200 && !c.cache.get('arq_cierre'))) return;
    await intentar(async () => {
      const tid = ((await cuerpo(resp)) || {}).id;
      if (!tid) return;
      const t = await turno(tid);
      const li = await libroInfo(t.empresa_id);
      const res = J(t.resumen, {}) as Row;
      const conteo = J(t.conteo, {});
      const aid = (await db.run(`INSERT INTO pos_arqueos(turno_id,libro_id,grupo_id,ficha_id,cajero_id,supervisor_id,tipo,estado,creado,iniciado,confrontado,cerrado,
        conteo_cajero,cajero_entrego,esperado,contado,diferencia,resumen,cajon,hallazgos,firma_cajero,conforme,ajuste) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) RETURNING id`,
      tid, t.empresa_id, li.grupo_id, li.ficha_id ?? null, t.usuario_id, null, 'autocierre', 'cerrado', ahora(), t.abierto, t.cerrado, t.cerrado,
      pyDumpsAscii(conteo), t.cerrado, t.esperado, t.real, t.diferencia, pyDumps(res), pyDumpsAscii(Object.keys(res).length ? await A.cajonTurno(t, res) : {}),
      t.obs_cierre || '', t.cerrado, 1, res.ajuste ? pyDumps(res.ajuste) : null)).id;
      const a = await arqueo(aid);
      a.acta_numero = await numeroActa();
      await db.run('UPDATE pos_arqueos SET acta_numero=? WHERE id=?', a.acta_numero, aid);
      await db.run('UPDATE pos_arqueos SET acta=? WHERE id=?', pyDumps(await armarActa(a)), aid);
      await db.run('DELETE FROM pos_conteos WHERE turno_id=?', tid);
    }, undefined);
  });

  // ------------------------------------------------------------ planilla de conteo del cajero (borrador por turno)
  app.get('/api/pos/conteo', async (c) => {
    const u = await A.login(c);
    const eid = await A.eidSesion(c, u);
    const t = eid ? await A.turnoAbierto(eid, u.id) : null;
    if (!t) return json({ turno: null });
    const r = await db.get('SELECT conteo, actualizado FROM pos_conteos WHERE turno_id=? AND usuario_id=?', t.id, u.id);
    const a = await arqueoActivoTurno(t.id);
    return json({ turno: t.id, conteo: r ? J(r.conteo, {}) : {}, actualizado: r ? r.actualizado : null,
      arqueo: a ? { id: a.id, supervisor: await nombreU(a.supervisor_id), estado: a.estado } : null });
  }, 'api_pos_conteo');
  app.put('/api/pos/conteo', async (c) => {
    const u = await A.login(c);
    const eid = await A.eidSesion(c, u);
    const t = eid ? await A.turnoAbierto(eid, u.id) : null;
    if (!t) abort(400, 'No tiene un turno abierto');
    const d = await c.json<Row>();
    const cc = planilla(d.conteo, true, true);
    await db.run(`INSERT INTO pos_conteos(turno_id,usuario_id,conteo,actualizado) VALUES(?,?,?,?)
      ON CONFLICT(turno_id,usuario_id) DO UPDATE SET conteo=excluded.conteo, actualizado=excluded.actualizado`, t.id, u.id, pyDumpsAscii(cc), ahora());
    return { ok: true };
  }, 'api_pos_conteo_guardar');

  // ------------------------------------------------------------ avisos (para el menú y la franja de arriba)
  app.get('/api/arqueos/avisos', async (c) => {
    const u = await A.login(c);
    const sup0 = await db.all(`SELECT id, estado, cajero_id FROM pos_arqueos WHERE supervisor_id=? AND estado IN (${qs(ABIERTOS)}) ORDER BY id`, u.id, ...ABIERTOS);
    const caj0 = await db.all(`SELECT id, estado, supervisor_id FROM pos_arqueos WHERE cajero_id=? AND estado IN (${qs(ABIERTOS)}) ORDER BY id`, u.id, ...ABIERTOS);
    const sup: Row[] = [], caj: Row[] = [];
    for (const a of sup0) if (!(await oculto(c, await arqueo(a.id)))) sup.push({ id: a.id, estado: a.estado, cajero: await nombreU(a.cajero_id) });
    for (const a of caj0) if (!(await oculto(c, await arqueo(a.id)))) caj.push({ id: a.id, estado: a.estado, supervisor: await nombreU(a.supervisor_id) });
    const out: Row = { supervisor: sup, cajero: caj };
    if (esInstr(c)) out.en_curso = Number((await db.get(`SELECT COUNT(*) n FROM pos_arqueos WHERE estado IN (${qs(ABIERTOS)})`, ...ABIERTOS))!.n);
    return json(out);
  }, 'api_arq_avisos');

  // ------------------------------------------------------------ lista de arqueos
  async function vobo(a: Row) {
    if (!a.vobo) return null;
    return { fecha: a.vobo, por: await nombreU(a.vobo_por), obs: a.vobo_obs || '' };
  }
  async function fila(a: Row) {
    const li = await libroInfo(a.libro_id);
    return {
      id: a.id, turno_id: a.turno_id, tipo: a.tipo, tipo_txt: TIPOS[a.tipo] ?? a.tipo, estado: a.estado, estado_txt: ESTADOS[a.estado] ?? a.estado,
      creado: a.creado, cerrado: a.cerrado, cajero: await nombreU(a.cajero_id), cajero_id: a.cajero_id, supervisor: (await nombreU(a.supervisor_id)) || '—',
      supervisor_id: a.supervisor_id, empresa: li.empresa, practica: li.practica, ficha: (li as Row).ficha, acta_numero: a.acta_numero, esperado: a.esperado,
      contado: a.contado, diferencia: a.diferencia, conforme: a.conforme, cajero_entrego: !!a.cajero_entrego, sup_entrego: !!a.sup_entrego,
      vobo: await vobo(a), editada: (J(a.ediciones, []) as Row[]).length,
    } as Row;
  }

  app.get('/api/arqueos', async (c) => {
    const u = await A.login(c);
    const abiertos = esInstr(c)
      ? await db.all(`SELECT * FROM pos_arqueos WHERE estado IN (${qs(ABIERTOS)}) ORDER BY id DESC`, ...ABIERTOS)
      : await db.all(`SELECT * FROM pos_arqueos WHERE estado IN (${qs(ABIERTOS)}) AND (supervisor_id=? OR cajero_id=?) ORDER BY id DESC`, ...ABIERTOS, u.id, u.id);
    const lista: Row[] = [];
    for (const a of abiertos) if (!(await oculto(c, a))) lista.push(await fila(a));
    const out: Row = { arqueos: lista, yo: u.id };
    if (esInstr(c)) {
      const L = await A.librosFicha(c) as Map<number, [Row, string | null]>;
      const ts: Row[] = [];
      if (L.size) {
        for (const t0 of await db.all(`SELECT * FROM pos_turnos WHERE estado='abierto' AND empresa_id IN (${qs([...L.keys()])}) ORDER BY id`, ...L.keys())) {
          const t = { ...t0 };
          const [gp, prac] = L.get(t.empresa_id)!;
          const res = await A.resumenTurno(t);
          const act = await db.get(`SELECT id, estado, supervisor_id FROM pos_arqueos WHERE turno_id=? AND estado IN (${qs(ABIERTOS)}) ORDER BY id DESC LIMIT 1`, t.id, ...ABIERTOS);
          ts.push({ id: t.id, empresa: gp.nombre, practica: prac, cajero: await nombreU(t.usuario_id), cajero_id: t.usuario_id, abierto: t.abierto, fecha: t.fecha,
            base: t.base, n_ventas: res.n_ventas, total_ventas: res.total_ventas,
            arqueo: act ? { id: act.id, estado: act.estado, supervisor: await nombreU(act.supervisor_id) } : null });
        }
      }
      const k = (x: Row) => [String(x.empresa).toLowerCase(), String(x.cajero).toLowerCase()];
      ts.sort((p, q) => {
        const [a1, a2] = k(p), [b1, b2] = k(q);
        return a1 < b1 ? -1 : a1 > b1 ? 1 : a2 < b2 ? -1 : a2 > b2 ? 1 : 0;
      });
      out.turnos = ts;
    }
    return json(out);
  }, 'api_arq_lista');

  app.get('/api/arqueos/candidatos', async (c) => {
    await A.instructor(c);
    const us = await db.all(`SELECT u.id, u.nombre, u.username, u.role, u.cargo, e.nombre empresa, f.id ficha_id, f.nombre ficha FROM users u
      LEFT JOIN empresas e ON e.id=u.empresa_id LEFT JOIN fichas f ON f.id=e.ficha_id WHERE u.activo=1
      ORDER BY u.role='instructor' DESC, f.id IS NULL, f.id, e.nombre NULLS FIRST, u.nombre NULLS FIRST, u.id`);
    for (const u of us) {
      u.nombre = u.nombre || u.username;
      u.grupo = u.role === 'instructor' ? 'Instructor' : u.empresa ? `${u.ficha} · ${u.empresa}` : u.cargo === 'supervisor' ? 'Supervisores invitados' : 'Sin empresa';
    }
    return json(us);
  }, 'api_arq_candidatos');

  app.post('/api/arqueos', async (c) => {
    const yo = await A.instructor(c);
    const d = await c.json<Row>();
    const t = await turno(intONull(d.turno_id || 0) ?? 0);
    if (t.estado !== 'abierto') abort(400, 'Ese turno ya está cerrado');
    if (await db.get(`SELECT 1 FROM pos_arqueos WHERE turno_id=? AND estado IN (${qs(ABIERTOS)})`, t.id, ...ABIERTOS)) abort(400, 'Esa caja ya tiene un arqueo designado. Termínelo o anúlelo primero.');
    const nuevo = d.nuevo || null;
    let sid: number;
    if (nuevo) {
      const us = String(nuevo.username || '').trim().toLowerCase().replace(/\s+/g, '');
      const pw = nuevo.password || '';
      const nom = String(nuevo.nombre || '').trim();
      if (nom.length < 3) abort(400, 'Escriba el nombre completo del supervisor');
      if (us.length < 3) abort(400, 'El usuario debe tener 3 caracteres o más, sin espacios');
      if (pw.length < 4) abort(400, 'La clave debe tener 4 caracteres o más');
      if (await db.get('SELECT 1 FROM users WHERE username=?', us)) abort(400, `El usuario «${us}» ya existe. Escójalo en la lista o use otro.`);
      sid = (await db.run('INSERT INTO users(username,nombre,pw,role,empresa_id,cargo,creado) VALUES(?,?,?,?,?,?,?) RETURNING id', us, nom, hashClave(pw), 'aprendiz', null, 'supervisor', ahora())).id;
    } else {
      sid = intONull(d.supervisor_id || 0) ?? 0;
      if (!(await db.get('SELECT 1 FROM users WHERE id=? AND activo=1', sid))) abort(400, 'Escoja quién hace el arqueo');
    }
    if (sid === t.usuario_id) abort(400, 'El cajero no puede arquear su propia caja. Escoja otra persona.');
    const tipo = ['sorpresa', 'cierre'].includes(d.tipo) ? d.tipo : 'sorpresa';
    const li = await libroInfo(t.empresa_id);
    const aid = (await db.run(`INSERT INTO pos_arqueos(turno_id,libro_id,grupo_id,ficha_id,cajero_id,supervisor_id,asignado_por,tipo,estado,creado,notas,instrucciones)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?) RETURNING id`, t.id, t.empresa_id, li.grupo_id, li.ficha_id ?? null, t.usuario_id, sid, yo.id, tipo, 'asignado', ahora(), '[]',
    String(d.instrucciones || '').trim().slice(0, 600))).id;
    const a = await arqueo(aid);
    await nota(a, yo.id, 'instructor', `Designa a ${await nombreU(sid)} como supervisor para el ${TIPOS[tipo].toLowerCase()} de la caja de ${await nombreU(t.usuario_id)}.`, true);
    return { ok: true, id: aid, supervisor_id: sid };
  }, 'api_arq_crear');

  // ------------------------------------------------------------ detalle del arqueo (lo que ve cada uno)
  const SISTEMA = ['medios', 'total_ventas', 'efectivo', 'redondeo', 'ingresos', 'retiros', 'dev_efectivo', 'devoluciones', 'esperado', 'n_ventas', 'sin_detalle'];
  async function vista(a: Row, rol: string) {
    const t = await turno(a.turno_id);
    const li = await libroInfo(a.libro_id);
    const verTodo = rol === 'instructor' || ['conciliacion', 'por_firmar', 'cerrado', 'anulado'].includes(a.estado);
    const ambos = !!(a.cajero_entrego && a.sup_entrego);
    const cc = J(a.conteo_cajero, {}) as Row, cs = J(a.conteo_sup, {}) as Row;
    const out = await fila(a);
    Object.assign(out, {
      rol, instrucciones: a.instrucciones, notas: J(a.notas, []), rondas: a.rondas, iniciado: a.iniciado, confrontado: a.confrontado,
      turno: { id: t.id, fecha: t.fecha, abierto: t.abierto, cerrado: t.cerrado, estado: t.estado, base: t.base },
      cajero_info: await infoUsuario(a.cajero_id), supervisor_info: a.supervisor_id ? await infoUsuario(a.supervisor_id) : null,
      asignado_por: await nombreU(a.asignado_por), libro: li, hallazgos: a.hallazgos, recomendaciones: a.recomendaciones, responde: a.responde,
      descargos: a.descargos, salvedad: a.salvedad, firma_sup: a.firma_sup, firma_cajero: a.firma_cajero, motivo_anula: a.motivo_anula,
    });
    out.mi_conteo = rol === 'supervisor' ? cs : rol === 'cajero' ? cc : null;
    out.conteo_cajero = ['cajero', 'instructor'].includes(rol) || ambos || verTodo ? cc : null;
    out.conteo_sup = ['supervisor', 'instructor'].includes(rol) || ambos || verTodo ? cs : null;
    out.comparacion = ambos || rol === 'instructor' ? comparar(cc, cs) : null;
    if (['en_curso', 'conciliacion', 'por_firmar'].includes(a.estado) || (a.estado === 'asignado' && rol === 'instructor')) {
      if (t.estado === 'abierto') out.cajon = await A.cajonTurno(t);
    } else if (a.cajon) out.cajon = J(a.cajon, {});
    if (verTodo) {
      let res: Row;
      if (['conciliacion', 'por_firmar', 'cerrado'].includes(a.estado) && a.resumen) res = J(a.resumen, {}) as Row;
      else res = t.estado === 'abierto' ? await A.resumenTurno(t) : (J(t.resumen, {}) as Row);
      out.sistema = Object.fromEntries(SISTEMA.map((k) => [k, res[k] ?? null]));
      out.sistema.base = t.base;
      out.esperado = a.esperado !== null && a.esperado !== undefined ? a.esperado : res.esperado ?? null;
    }
    if (a.estado === 'cerrado' && a.acta) out.acta = J(a.acta, {});
    return out;
  }

  app.get('/api/arqueos/<int:aid>', async (c) => {
    await A.login(c);
    const a = await arqueo(Number(c.params.aid));
    if (await oculto(c, a)) abort(404, 'Arqueo no encontrado');
    return json(await vista(a, rolEn(c, a)!));
  }, 'api_arq_ver');

  function exigeEstado(a: Row, ...estados: string[]) {
    if (!estados.includes(a.estado)) abort(400, 'El arqueo ya no está en ese paso (' + (ESTADOS[a.estado] ?? a.estado) + '). Actualice la página.');
  }

  app.post('/api/arqueos/<int:aid>/iniciar', async (c) => {
    const u = await A.login(c);
    const aid = Number(c.params.aid);
    const a = await arqueo(aid);
    const rol = rolEn(c, a)!;
    if (rol === 'cajero') abort(403, 'El arqueo lo inicia el supervisor');
    exigeEstado(a, 'asignado');
    const t = await turno(a.turno_id);
    if (t.estado !== 'abierto') abort(400, 'El cajero ya cerró ese turno. El instructor puede anular este arqueo.');
    await db.run("UPDATE pos_arqueos SET estado='en_curso', iniciado=? WHERE id=?", ahora(), aid);
    await nota(a, u.id, rol, 'Inicia el arqueo. La caja queda suspendida: no se registran ventas ni movimientos hasta firmar el acta.', true);
    return { ok: true };
  }, 'api_arq_iniciar');

  app.put('/api/arqueos/<int:aid>/conteo', async (c) => {
    await A.login(c);
    const aid = Number(c.params.aid);
    const a = await arqueo(aid);
    const rol = rolEn(c, a)!;
    exigeEstado(a, 'en_curso');
    if (!['cajero', 'supervisor'].includes(rol)) abort(403, 'Solo cuentan el cajero y el supervisor');
    if (a[rol === 'cajero' ? 'cajero_entrego' : 'sup_entrego']) abort(400, 'Usted ya entregó su conteo');
    const d = await c.json<Row>();
    const cc = planilla(d.conteo, false, false);
    await db.run(`UPDATE pos_arqueos SET ${rol === 'cajero' ? 'conteo_cajero' : 'conteo_sup'}=? WHERE id=?`, pyDumpsAscii(cc), aid);
    return { ok: true };
  }, 'api_arq_conteo');

  app.post('/api/arqueos/<int:aid>/entregar', async (c) => {
    const u = await A.login(c);
    const aid = Number(c.params.aid);
    const a = await arqueo(aid);
    const rol = rolEn(c, a)!;
    exigeEstado(a, 'en_curso');
    if (!['cajero', 'supervisor'].includes(rol)) abort(403, 'Solo entregan conteo el cajero y el supervisor');
    const d = await c.json<Row>();
    const cc = planilla(d.conteo, false, false);
    const [col, ent] = rol === 'cajero' ? ['conteo_cajero', 'cajero_entrego'] : ['conteo_sup', 'sup_entrego'];
    if (a[ent]) abort(400, 'Usted ya entregó su conteo');
    await db.run(`UPDATE pos_arqueos SET ${col}=?, ${ent}=? WHERE id=?`, pyDumpsAscii(cc), ahora(), aid);
    await nota(a, u.id, rol, `Entrega su conteo${a.rondas > 1 ? ' (ronda ' + a.rondas + ')' : ''}: $ ${puntos(sumaDen(cc))}.`, true);
    return { ok: true };
  }, 'api_arq_entregar');

  app.post('/api/arqueos/<int:aid>/nota', async (c) => {
    const u = await A.login(c);
    const a = await arqueo(Number(c.params.aid));
    const rol = rolEn(c, a)!;
    if (['cerrado', 'anulado'].includes(a.estado)) abort(400, 'El acta ya está cerrada');
    const texto = String((await c.json<Row>()).texto || '').trim();
    if (!texto) abort(400, 'Escriba la anotación');
    await nota(a, u.id, rol, texto);
    return { ok: true };
  }, 'api_arq_nota');

  app.post('/api/arqueos/<int:aid>/reconteo', async (c) => {
    const u = await A.login(c);
    const aid = Number(c.params.aid);
    const a = await arqueo(aid);
    const rol = rolEn(c, a)!;
    if (rol === 'cajero') abort(403, 'El reconteo lo pide el supervisor');
    exigeEstado(a, 'en_curso', 'conciliacion');
    const motivo = String((await c.json<Row>()).motivo || '').trim();
    await db.run(`UPDATE pos_arqueos SET estado='en_curso', cajero_entrego=NULL, sup_entrego=NULL, rondas=rondas+1, esperado=NULL, contado=NULL,
      diferencia=NULL, resumen=NULL, confrontado=NULL WHERE id=?`, aid);
    await nota(a, u.id, rol, `Pide reconteo (ronda ${a.rondas + 1})${motivo ? ': ' + motivo : ''}. Los dos vuelven a contar.`, true);
    return { ok: true };
  }, 'api_arq_reconteo');

  app.post('/api/arqueos/<int:aid>/confrontar', async (c) => {
    const u = await A.login(c);
    const aid = Number(c.params.aid);
    const a = await arqueo(aid);
    const rol = rolEn(c, a)!;
    if (rol === 'cajero') abort(403, 'La confrontación la hace el supervisor');
    exigeEstado(a, 'en_curso');
    if (!a.sup_entrego) abort(400, 'Primero entregue su conteo');
    const d = await c.json<Row>();
    if (!a.cajero_entrego && !d.sin_cajero) abort(400, 'El cajero todavía no entrega su conteo');
    const t = await turno(a.turno_id);
    if (t.estado !== 'abierto') abort(400, 'El turno ya está cerrado');
    const res = await A.resumenTurno(t);
    const contado = sumaDen(J(a.conteo_sup, {}) as Record<string, number>);
    const dif = contado - res.esperado;
    await db.run("UPDATE pos_arqueos SET estado='conciliacion', confrontado=?, esperado=?, contado=?, diferencia=?, resumen=?, cajon=? WHERE id=?",
      ahora(), res.esperado, contado, dif, pyDumps(res), pyDumpsAscii(await A.cajonTurno(t, res)), aid);
    const txt = Math.abs(dif) < 1 ? 'cuadra' : dif > 0 ? `sobrante de $ ${puntos(Math.abs(dif))}` : `faltante de $ ${puntos(Math.abs(dif))}`;
    await nota(a, u.id, rol, 'Confronta el conteo con el sistema' + (!a.cajero_entrego ? ' sin el conteo del cajero' : '') + `: la caja ${txt}.`, true);
    return { ok: true, esperado: res.esperado, contado, diferencia: dif };
  }, 'api_arq_confrontar');

  app.post('/api/arqueos/<int:aid>/firmar_supervisor', async (c) => {
    const u = await A.login(c);
    const aid = Number(c.params.aid);
    const a = await arqueo(aid);
    const rol = rolEn(c, a)!;
    if (rol === 'cajero') abort(403, 'Esta firma es del supervisor');
    exigeEstado(a, 'conciliacion');
    const d = await c.json<Row>();
    const hall = String(d.hallazgos || '').trim();
    if (hall.length < 10) abort(400, 'Escriba los hallazgos del arqueo (qué encontró y cómo estaba la caja)');
    const responde = ['cajero', 'empresa'].includes(d.responde) ? d.responde : 'cajero';
    await db.run("UPDATE pos_arqueos SET estado='por_firmar', hallazgos=?, recomendaciones=?, responde=?, firma_sup=? WHERE id=?",
      hall.slice(0, 2000), String(d.recomendaciones || '').trim().slice(0, 2000), responde, ahora(), aid);
    await nota(a, u.id, rol, 'Firma el acta como supervisor y la pasa al cajero para sus descargos y firma.', true);
    return { ok: true };
  }, 'api_arq_firma_sup');

  app.post('/api/arqueos/<int:aid>/devolver', async (c) => {
    const u = await A.login(c);
    const aid = Number(c.params.aid);
    const a = await arqueo(aid);
    const rol = rolEn(c, a)!;
    if (rol === 'cajero') abort(403, 'Solo el supervisor');
    exigeEstado(a, 'por_firmar');
    await db.run("UPDATE pos_arqueos SET estado='conciliacion', firma_sup=NULL WHERE id=?", aid);
    await nota(a, u.id, rol, 'Retira su firma para corregir el acta.', true);
    return { ok: true };
  }, 'api_arq_devolver_sup');

  /** Foto completa del acta al momento de cerrarla. */
  async function armarActa(a: Row) {
    const t = await turno(a.turno_id);
    const res = J(a.resumen, {}) as Row;
    const cc = J(a.conteo_cajero, {}) as Row, cs = J(a.conteo_sup, {}) as Row;
    const base: Row = {
      numero: a.acta_numero, tipo: a.tipo, tipo_txt: TIPOS[a.tipo] ?? a.tipo, libro: await libroInfo(a.libro_id),
      cajero: await infoUsuario(a.cajero_id), supervisor: a.supervisor_id ? await infoUsuario(a.supervisor_id) : null,
      designado_por: await nombreU(a.asignado_por), instrucciones: a.instrucciones ?? null,
      turno: { id: t.id, fecha: t.fecha, abierto: t.abierto, base: t.base }, iniciado: a.iniciado, confrontado: a.confrontado,
      cerrado: a.cerrado, rondas: a.rondas || 1, conteo_cajero: cc, conteo_sup: cs, cajon: J(a.cajon, {}),
      sistema: Object.fromEntries([...SISTEMA, 'base_billetes'].map((k) => [k, res[k] ?? null])),
      esperado: a.esperado, contado: a.contado, diferencia: a.diferencia, notas: J(a.notas, []), hallazgos: a.hallazgos ?? null,
      recomendaciones: a.recomendaciones ?? null, responde: a.responde ?? null, descargos: a.descargos ?? null, conforme: a.conforme ?? null,
      salvedad: a.salvedad ?? null, firma_sup: a.firma_sup ?? null, firma_cajero: a.firma_cajero ?? null, ajuste: J(a.ajuste, null),
    };
    base.sistema.base = t.base;
    const txt = `[${a.id}, ${pyDumpsAscii(a.acta_numero ?? null)}, ${fl(a.contado)}, ${fl(a.esperado)}, ${pyDumpsOrdenado(JSON.stringify(cc))}, ${pyDumpsOrdenado(JSON.stringify(cs))}, ${pyDumpsAscii(a.cerrado ?? null)}]`;
    base.verificacion = createHash('sha1').update(txt).digest('hex').slice(0, 12).toUpperCase();
    return base;
  }

  app.post('/api/arqueos/<int:aid>/firmar_cajero', async (c) => {
    const u = await A.login(c);
    const aid = Number(c.params.aid);
    let a = await arqueo(aid);
    const rol = rolEn(c, a)!;
    if (rol === 'supervisor') abort(403, 'Esta firma es del cajero');
    exigeEstado(a, 'por_firmar');
    const d = await c.json<Row>();
    const sinFirma = rol === 'instructor';
    const conforme = ('conforme' in d ? d.conforme : true) ? 1 : 0;
    const salvedad = String(d.salvedad || '').trim().slice(0, 1500);
    if (!conforme && salvedad.length < 5 && !sinFirma) abort(400, 'Si firma con salvedad, escriba en qué no está de acuerdo');
    a.descargos = String(d.descargos || '').trim().slice(0, 2000);
    a.conforme = sinFirma ? null : conforme;
    a.salvedad = salvedad;
    a.firma_cajero = sinFirma ? null : ahora();
    a.cerrado = ahora();
    const t = await turno(a.turno_id);
    if (a.tipo === 'cierre' && t.estado === 'abierto') {
      // el turno se cierra con el conteo del supervisor; si hay diferencia se hace el ajuste AC (como en el cierre normal)
      const res = await A.resumenTurno(t);
      const dif = (a.contado || 0) - res.esperado;
      a.esperado = res.esperado;
      a.diferencia = dif;
      if (Math.abs(dif) >= 1) {
        res.ajuste = await A.ajusteArqueo(c, t.empresa_id, t, dif, a.responde);
        a.ajuste = pyDumps(res.ajuste);
      }
      const obs = `Cerrado por arqueo con supervisor (${await nombreU(a.supervisor_id)}).`;
      await db.run('UPDATE pos_turnos SET estado=\'cerrado\', cerrado=?, esperado=?, "real"=?, diferencia=?, conteo=?, obs_cierre=?, resumen=?, cerrado_por=? WHERE id=?',
        ahora(), res.esperado, a.contado, dif, a.conteo_sup || '{}', obs, pyDumps(res), u.id, t.id);
      a.resumen = pyDumps(res);
      await db.run('DELETE FROM pos_conteos WHERE turno_id=?', t.id);
    }
    a.estado = 'cerrado';
    a.acta_numero = await numeroActa();
    if (sinFirma) await nota(a, u.id, 'instructor', 'Cierra el acta sin la firma del cajero.' + (salvedad ? ' Motivo: ' + salvedad : ''), true);
    else await nota(a, u.id, 'cajero', 'Firma el acta ' + (conforme ? 'de conformidad.' : 'con salvedad.'), true);
    await db.run(`UPDATE pos_arqueos SET estado='cerrado', descargos=?, conforme=?, salvedad=?, firma_cajero=?, cerrado=?, acta_numero=?, esperado=?,
      diferencia=?, resumen=?, ajuste=? WHERE id=?`, a.descargos, a.conforme, a.salvedad, a.firma_cajero, a.cerrado, a.acta_numero, a.esperado, a.diferencia,
    a.resumen, a.ajuste ?? null, aid);
    a = await arqueo(aid);
    await db.run('UPDATE pos_arqueos SET acta=? WHERE id=?', pyDumps(await armarActa(a)), aid);
    return { ok: true, acta: a.acta_numero };
  }, 'api_arq_firma_cajero');

  app.post('/api/arqueos/<int:aid>/anular', async (c) => {
    const u = await A.instructor(c);
    const aid = Number(c.params.aid);
    const a = await arqueo(aid);
    exigeEstado(a, ...ABIERTOS);
    const motivo = String((await c.json<Row>()).motivo || '').trim().slice(0, 500);
    await db.run("UPDATE pos_arqueos SET estado='anulado', motivo_anula=?, cerrado=? WHERE id=?", motivo, ahora(), aid);
    await nota(a, u.id, 'instructor', 'Anula el arqueo' + (motivo ? ': ' + motivo : '') + '. La caja vuelve a operar.', true);
    return { ok: true };
  }, 'api_arq_anular');

  // ------------------------------------------------------------ repositorio de actas
  app.get('/api/actas', async (c) => {
    const u = await A.login(c);
    let L: Row[];
    if (esInstr(c)) {
      const f = c.args.get('ficha');
      if (f === 'todas') L = await db.all("SELECT * FROM pos_arqueos WHERE estado='cerrado' ORDER BY cerrado DESC, id DESC");
      else {
        const fid = f && /^\d+$/.test(f) ? parseInt(f, 10) : await A.fichaActual(c);
        L = await db.all("SELECT * FROM pos_arqueos WHERE estado='cerrado' AND ficha_id=? ORDER BY cerrado DESC, id DESC", fid);
      }
    } else L = await db.all("SELECT * FROM pos_arqueos WHERE estado='cerrado' AND (cajero_id=? OR supervisor_id=?) ORDER BY cerrado DESC, id DESC", u.id, u.id);
    const anul: Row[] = [];
    if (esInstr(c)) for (const a of await db.all("SELECT * FROM pos_arqueos WHERE estado='anulado' ORDER BY id DESC LIMIT 50")) anul.push(await fila(a));
    const actas: Row[] = [];
    for (const a of L) if (!(await oculto(c, a))) actas.push(await fila(a));
    return json({ actas, anulados: anul, ficha: esInstr(c) ? await A.fichaActual(c) : null });
  }, 'api_actas');

  app.get('/api/actas/<int:aid>', async (c) => {
    await A.login(c);
    const a = await arqueo(Number(c.params.aid));
    rolEn(c, a);
    if (await oculto(c, a)) abort(404, 'Arqueo no encontrado');
    if (a.estado !== 'cerrado') abort(400, 'Esa acta todavía no está firmada');
    const j = J(a.acta, null) as Row | null;
    const acta: Row = j && Object.keys(j).length ? j : await armarActa(a);
    acta.id = a.id;
    acta.vobo = await vobo(a);
    acta.ediciones = J(a.ediciones, []);
    acta.estado = a.estado;
    if (esInstr(c)) {
      const t = await db.get('SELECT estado FROM pos_turnos WHERE id=?', a.turno_id);
      acta.turno_estado = t ? t.estado : null;
    }
    return json(acta);
  }, 'api_acta_ver');

  app.delete('/api/actas/<int:aid>', async (c) => {
    await A.instructor(c);
    const aid = Number(c.params.aid);
    const a = await arqueo(aid);
    if (!['cerrado', 'anulado'].includes(a.estado)) abort(400, 'Primero anule el arqueo');
    await db.run('DELETE FROM pos_arqueos WHERE id=?', aid);
    return { ok: true };
  }, 'api_acta_borrar');

  // ------------------------------------------------------------ v1.61: el instructor corrige el acta y le da el visto bueno
  const ajusteId = (t: Row) => (((J(t.resumen, {}) as Row) || {}).ajuste || {}).id ?? null;
  async function sincronizarTurno(c: Ctx, a: Row, contado: number, conteo: Row, responde: unknown, obs: string | null) {
    const t = await turno(a.turno_id);
    if (t.estado !== 'cerrado') return null;
    const viejo = ajusteId(t);
    if (viejo && (await db.get('SELECT 1 FROM documentos WHERE id=? AND empresa_id=?', viejo, t.empresa_id))) {
      await db.run('DELETE FROM asientos WHERE documento_id=?', viejo);
      await db.run('DELETE FROM documentos WHERE id=?', viejo);
    }
    const res = await A.resumenTurno(t);
    const dif = contado - res.esperado;
    if (Math.abs(dif) >= 1) {
      res.ajuste = await A.ajusteArqueo(c, t.empresa_id, t, dif, responde);
      await db.run('UPDATE documentos SET usuario_id=? WHERE id=?', t.usuario_id, res.ajuste.id);
    }
    await db.run('UPDATE pos_turnos SET esperado=?, "real"=?, diferencia=?, conteo=?, obs_cierre=?, resumen=? WHERE id=?',
      res.esperado, contado, dif, pyDumpsAscii(conteo || {}), obs === null ? t.obs_cierre : obs, pyDumps(res), t.id);
    return res;
  }

  app.put('/api/actas/<int:aid>', async (c) => {
    const u = await A.instructor(c);
    const aid = Number(c.params.aid);
    let a = await arqueo(aid);
    if (!['conciliacion', 'por_firmar', 'cerrado'].includes(a.estado)) abort(400, 'Solo se corrige un arqueo que ya pasó la confrontación (o un acta firmada)');
    const d = await c.json<Row>();
    const motivo = String(d.motivo || '').trim();
    if (motivo.length < 4) abort(400, 'Escriba qué corrigió y por qué (queda en el acta)');
    const auto = a.tipo === 'autocierre';
    const antes = { contado: a.contado, esperado: a.esperado, diferencia: a.diferencia };
    const cambios: string[] = [];
    if ('conteo_cajero' in d) {
      const cc = limpiaDen(d.conteo_cajero) || {};
      if (!mismo(cc, J(a.conteo_cajero, {}))) {
        a.conteo_cajero = pyDumpsAscii(cc);
        cambios.push('conteo del cajero');
      }
    }
    if ('conteo_sup' in d && !auto) {
      const cc = limpiaDen(d.conteo_sup) || {};
      if (!mismo(cc, J(a.conteo_sup, {}))) {
        a.conteo_sup = pyDumpsAscii(cc);
        cambios.push('conteo del supervisor');
      }
    }
    const oficial = J(auto ? a.conteo_cajero : a.conteo_sup, {}) as Record<string, number>;
    let contado: number;
    if (Object.keys(oficial).length) contado = sumaDen(oficial);
    else if (pyStr('contado' in d ? d.contado : '').trim() !== '') contado = pesos(d.contado);
    else contado = a.contado || 0;
    if (contado !== (a.contado || 0)) cambios.push('efectivo contado');
    let esperado = a.esperado || 0;
    if (a.tipo === 'sorpresa' && pyStr('esperado' in d ? d.esperado : '').trim() !== '') {
      const nuevo = pesos(d.esperado);
      if (nuevo !== esperado) {
        esperado = nuevo;
        cambios.push('saldo según el sistema');
      }
    }
    const textos: [string, string, number][] = [['hallazgos', auto ? 'observaciones' : 'hallazgos', 2000], ['recomendaciones', 'recomendaciones', 2000],
      ['descargos', 'descargos del cajero', 2000], ['salvedad', 'salvedad', 1500]];
    for (const [k, nom, mx] of textos) {
      if (k in d) {
        const v = String(d[k] || '').trim().slice(0, mx);
        if (v !== (a[k] || '')) {
          a[k] = v;
          cambios.push(nom);
        }
      }
    }
    if (['cajero', 'empresa'].includes(d.responde) && d.responde !== (a.responde || 'cajero')) {
      a.responde = d.responde;
      cambios.push('quién responde por el faltante');
    }
    if ('conforme' in d && a.estado === 'cerrado' && a.firma_cajero && !auto) {
      const v = d.conforme ? 1 : 0;
      if (v !== a.conforme) {
        a.conforme = v;
        cambios.push('firma del cajero (conforme / con salvedad)');
      }
    }
    a.contado = contado;
    a.esperado = esperado;
    a.diferencia = contado - esperado;
    if (a.estado === 'cerrado' && ['cierre', 'autocierre'].includes(a.tipo) && ('sincronizar' in d ? d.sincronizar : true)) {
      const resNuevo = await sincronizarTurno(c, a, contado, oficial, a.responde ?? null, auto && 'hallazgos' in d ? a.hallazgos : null);
      if (resNuevo !== null) {
        if (resNuevo.esperado !== antes.esperado) cambios.push('saldo según el sistema (recalculado con el turno)');
        a.esperado = resNuevo.esperado;
        a.diferencia = contado - resNuevo.esperado;
        a.resumen = pyDumps(resNuevo);
        a.ajuste = resNuevo.ajuste ? pyDumps(resNuevo.ajuste) : null;
      }
    }
    if (!cambios.length) abort(400, 'No cambió nada');
    const ed = J(a.ediciones, []) as Row[];
    ed.push({ hora: ahora(), quien: await nombreU(u.id), motivo: motivo.slice(0, 600), cambios, antes,
      despues: { contado: a.contado, esperado: a.esperado, diferencia: a.diferencia } });
    a.ediciones = pyDumps(ed);
    await db.run(`UPDATE pos_arqueos SET conteo_cajero=?, conteo_sup=?, contado=?, esperado=?, diferencia=?, hallazgos=?, recomendaciones=?,
      descargos=?, salvedad=?, responde=?, conforme=?, resumen=?, ajuste=?, ediciones=? WHERE id=?`,
    a.conteo_cajero, a.conteo_sup, a.contado, a.esperado, a.diferencia, a.hallazgos ?? null, a.recomendaciones ?? null,
    a.descargos ?? null, a.salvedad ?? null, a.responde ?? null, a.conforme ?? null, a.resumen ?? null, a.ajuste ?? null, a.ediciones, aid);
    await nota(a, u.id, 'instructor', 'Corrige el acta (' + cambios.join(', ') + '): ' + motivo.slice(0, 400), true);
    if (a.estado === 'cerrado') {
      a = await arqueo(aid);
      await db.run('UPDATE pos_arqueos SET acta=? WHERE id=?', pyDumps(await armarActa(a)), aid);
    }
    a = await arqueo(aid);
    return { ok: true, cambios, contado: a.contado, esperado: a.esperado, diferencia: a.diferencia, ajuste: J(a.ajuste, null) };
  }, 'api_acta_editar');

  async function darVobo(c: Ctx, aid: number, obs: unknown) {
    const a = await arqueo(aid);
    if (a.estado !== 'cerrado') abort(400, 'El visto bueno se da a un acta ya firmada');
    await db.run('UPDATE pos_arqueos SET vobo=?, vobo_por=?, vobo_obs=? WHERE id=?', ahora(), A.yo(c).id, String(obs || '').trim().slice(0, 600), aid);
  }
  app.post('/api/actas/<int:aid>/vobo', async (c) => {
    await A.instructor(c);
    await darVobo(c, Number(c.params.aid), (await c.json<Row>()).obs);
    return { ok: true };
  }, 'api_acta_vobo');
  app.delete('/api/actas/<int:aid>/vobo', async (c) => {
    await A.instructor(c);
    const aid = Number(c.params.aid);
    await arqueo(aid);
    await db.run('UPDATE pos_arqueos SET vobo=NULL, vobo_por=NULL, vobo_obs=NULL WHERE id=?', aid);
    return { ok: true };
  }, 'api_acta_vobo_quitar');
  app.post('/api/actas/vobo', async (c) => {
    await A.instructor(c);
    const d = await c.json<Row>();
    let n = 0;
    for (const x of (d.ids || []) as unknown[]) {
      const id = intONull(x);
      if (id === null) throw new Error('invalid literal for int()');
      const a = await db.get('SELECT estado, vobo FROM pos_arqueos WHERE id=?', id);
      if (a && a.estado === 'cerrado' && !a.vobo) {
        await darVobo(c, id, d.obs);
        n += 1;
      }
    }
    return { ok: true, n };
  }, 'api_actas_vobo_varias');

  Object.assign(A, { arqArmarActa: armarActa, arqNumeroActa: numeroActa, arqNota: nota, arqueo, arqLibroInfo: libroInfo });
  return {};
}

/**
 * correccion.py: corrección total del instructor.
 * - ?libro=<id> en las rutas que usan empresa_actual() cuando quien llama es el instructor (sin «entrar»).
 * - Turnos de caja: corregir el cierre, reabrir, recalcular, eliminar; ingresos y retiros de cualquier turno.
 * - Al anular, editar o eliminar una venta de un turno cerrado, el cierre se recalcula solo.
 * - Rehacer una venta o compra con otras líneas, conservando id, número, turno y abonos.
 * - Pantalla de errores por aprendiz (analizar), que también usa borrador.
 */
import { db, intentar, type Row } from '@/lib/server/db';
import { pyDumps, pyDumpsAscii, pyFloat, pyG, pyRound, pyStr } from '@/lib/server/py';
import { abort, error, json, type Ctx } from '@/lib/server/taller-app';
import { fechaOk, hoy, json as jl, miles, pesos, ahora, type Activos } from './base';
import { NOMBRE_DOC } from './constantes';
import { limpiaDen, sumaDen } from './pos';
import { cuerpo, intONull, llamar } from './util';

const CAJA = ['1105'], BANCO = ['1110', '1120'];
const empieza = (s: string, ps: string[]) => ps.some((p) => s.startsWith(p));
const m0 = (x: unknown) => miles(Number(x || 0)).replace(/,/g, '.');

export function rutasCorreccion(A: Activos) {
  const { app } = A;
  const err = (msg: string, code = 400) => error(msg, code);
  const NOM = NOMBRE_DOC as Record<string, string>;

  // ------------------------------------------------------------ el instructor trabaja sobre un libro sin entrar a él
  const empOrig = A.empresaActual;
  A.empresaActual = async (c: Ctx) => {
    const lid = intONull(c.args.get('libro'));
    const u = c.cache.get('u') as Row | undefined;
    if (lid && u && u.role === 'instructor' && !A.corrigiendo(c)) {
      const e = await db.get('SELECT * FROM empresas WHERE id=?', lid);
      if (!e) abort(404, 'Libro no encontrado');
      c.cache.set('emp', { ...e });
      return { ...e };
    }
    return empOrig(c);
  };

  // ------------------------------------------------------------ turnos de caja
  async function turno(c: Ctx, tid: number): Promise<[Row, Row]> {
    const e = await A.empresaActual(c);
    if (!A.puedeCorregir(c)) abort(403, 'Solo el instructor puede corregir turnos de caja');
    const t = await db.get('SELECT * FROM pos_turnos WHERE id=? AND empresa_id=?', tid, e.id);
    if (!t) abort(404, 'Turno no encontrado');
    return [e, { ...t }];
  }
  const ajustePrevio = (t: Row) => {
    const r = jl(t.resumen || '{}', null) as Row | null;
    return ((r || {}).ajuste || {}).id ?? null;
  };
  async function borrarDocSimple(eid: number, did: unknown) {
    if (did && (await db.get('SELECT 1 FROM documentos WHERE id=? AND empresa_id=?', did, eid))) {
      await db.run('DELETE FROM asientos WHERE documento_id=?', did);
      await db.run('DELETE FROM documentos WHERE id=?', did);
    }
  }
  const respondeDe = (t: Row) => {
    const aj = ((jl(t.resumen || '{}', null) as Row | null) || {}).ajuste || {};
    return aj && aj.cuenta === '519595' ? 'empresa' : 'cajero';
  };

  /** Vuelve a calcular el cierre de un turno cerrado (con lo que hoy tiene) y rehace su ajuste AC. */
  async function recalcularCierre(c: Ctx, eid: number, tid: number, real0: number | null = null, conteo0: Row | null = null, obs: string | null = null, responde0: unknown = null) {
    const t: Row = { ...(await db.get('SELECT * FROM pos_turnos WHERE id=?', tid))! };
    if (t.estado !== 'cerrado') return null;
    const real = real0 === null ? t.real || 0 : real0;
    const conteo = conteo0 === null ? (jl(t.conteo || '{}', {}) || {}) : conteo0;
    const responde = responde0 || respondeDe(t);
    await borrarDocSimple(eid, ajustePrevio(t));
    const res = await A.resumenTurno(t);
    const dif = real - res.esperado;
    if (Math.abs(dif) >= 1) {
      res.ajuste = await A.ajusteArqueo(c, eid, t, dif, responde);
      await db.run('UPDATE documentos SET usuario_id=? WHERE id=?', t.usuario_id, res.ajuste.id);
    }
    await db.run('UPDATE pos_turnos SET esperado=?, "real"=?, diferencia=?, conteo=?, obs_cierre=?, resumen=? WHERE id=?',
      res.esperado, real, dif, pyDumpsAscii(conteo), obs === null ? t.obs_cierre : obs, pyDumps(res), tid);
    return { esperado: res.esperado, real, diferencia: dif, ajuste: res.ajuste ?? null };
  }

  app.post('/api/pos/turnos/<int:tid>/corregir', async (c) => {
    await A.login(c);
    const tid = Number(c.params.tid);
    const [e, t] = await turno(c, tid);
    const d = await c.json<Row>();
    let base = t.base, fecha = t.fecha;
    if ('base' in d && pyStr(d.base).trim() !== '') {
      base = pesos(d.base);
      if (base < 0) return err('La base no puede ser negativa');
    }
    if (d.fecha) fecha = fechaOk(d.fecha);
    const obsAp = String(('obs_apertura' in d ? d.obs_apertura : t.obs_apertura) || '');
    let bb = t.base_billetes;
    if (base !== t.base) bb = '{}'; // la base cambió a mano: ya no corresponde al detalle de billetes
    await db.run('UPDATE pos_turnos SET base=?, fecha=?, obs_apertura=?, base_billetes=? WHERE id=?', base, fecha, obsAp.trim().slice(0, 500), bb, tid);
    if (fecha !== t.fecha && ('mover_ventas' in d ? d.mover_ventas : true)) {
      const ids: unknown[] = (await db.all('SELECT id FROM documentos WHERE turno_id=? AND empresa_id=? ORDER BY id', tid, e.id)).map((r) => r.id);
      const aj = ajustePrevio(t);
      if (aj) ids.push(aj);
      for (const did of ids) {
        await db.run('UPDATE documentos SET fecha=? WHERE id=?', fecha, did);
        await db.run('UPDATE asientos SET fecha=? WHERE documento_id=?', fecha, did);
      }
    }
    let out: Row = { ok: true };
    if (t.estado === 'cerrado') {
      let conteo: Row | null = d.conteo ? limpiaDen(d.conteo) : null;
      let real: number | null;
      if (conteo && Object.keys(conteo).length) real = sumaDen(conteo as Record<string, number>);
      else if (pyStr('real' in d ? d.real : '').trim() !== '') {
        real = pesos(d.real);
        conteo = pesos(d.real) !== (t.real || 0) ? {} : null;
      } else real = null;
      let obs: string | null = 'obs_cierre' in d ? d.obs_cierre : null;
      if (obs !== null && obs !== undefined) obs = String(obs).trim().slice(0, 800);
      else obs = null;
      out = { ...out, ...((await recalcularCierre(c, e.id, tid, real, conteo, obs, d.responde)) || {}) };
    }
    return out;
  }, 'corr_turno_corregir');

  app.post('/api/pos/turnos/<int:tid>/recalcular', async (c) => {
    await A.login(c);
    const tid = Number(c.params.tid);
    const [e, t] = await turno(c, tid);
    if (t.estado !== 'cerrado') return err('El turno está abierto: no hay cierre que recalcular');
    const r = await recalcularCierre(c, e.id, tid);
    return { ...r, ok: true };
  }, 'corr_turno_recalcular');

  app.post('/api/pos/turnos/<int:tid>/reabrir', async (c) => {
    await A.login(c);
    const tid = Number(c.params.tid);
    const [e, t] = await turno(c, tid);
    if (t.estado !== 'cerrado') return err('Este turno ya está abierto');
    const otro = await db.get("SELECT id FROM pos_turnos WHERE empresa_id=? AND usuario_id=? AND estado='abierto' AND id<>? ORDER BY id", e.id, t.usuario_id, tid);
    if (otro) return err(`Ese cajero ya tiene abierto el turno ${otro.id}. Ciérrelo o elimínelo antes de reabrir este.`);
    await borrarDocSimple(e.id, ajustePrevio(t));
    await db.run(`UPDATE pos_turnos SET estado='abierto', cerrado=NULL, esperado=NULL, "real"=NULL, diferencia=NULL, conteo=NULL,
      obs_cierre=NULL, resumen=NULL, cerrado_por=NULL WHERE id=?`, tid);
    return { ok: true };
  }, 'corr_turno_reabrir');

  app.delete('/api/pos/turnos/<int:tid>', async (c) => {
    await A.login(c);
    const tid = Number(c.params.tid);
    const [e] = await turno(c, tid);
    const ventas: number[] = (await db.all('SELECT id FROM documentos WHERE turno_id=? AND empresa_id=? ORDER BY id', tid, e.id)).map((r) => r.id);
    let borradas = 0;
    if (c.args.get('ventas') === '1') {
      const elim = app.vista('api_eliminar_doc')!;
      for (const did of [...ventas].reverse()) {
        const r = await llamar(elim, { ...c, params: { did: String(did) } });
        if (r.status >= 400) return err(`No se pudo eliminar una venta del turno: ${((await cuerpo(r)) || {}).error ?? ''}`);
        borradas += 1;
      }
    }
    const t = { ...(await db.get('SELECT * FROM pos_turnos WHERE id=?', tid))! }; // el cierre pudo recalcularse al borrar ventas
    await borrarDocSimple(e.id, ajustePrevio(t));
    await db.run('UPDATE documentos SET turno_id=NULL WHERE turno_id=? AND empresa_id=?', tid, e.id);
    for (const tb of ['pos_movimientos', 'pos_arqueos_instr', 'pos_cajon_ajustes', 'pos_trampas']) await db.run(`DELETE FROM ${tb} WHERE turno_id=?`, tid);
    await db.run('DELETE FROM pos_turnos WHERE id=?', tid);
    return { ok: true, ventas_borradas: borradas, ventas_sueltas: borradas ? 0 : ventas.length };
  }, 'corr_turno_borrar');

  async function mov(c: Ctx, mid: number): Promise<[Row, Row]> {
    const e = await A.empresaActual(c);
    if (!A.puedeCorregir(c)) abort(403, 'Solo el instructor puede corregir movimientos de caja');
    const m = await db.get('SELECT m.*, t.estado FROM pos_movimientos m JOIN pos_turnos t ON t.id=m.turno_id WHERE m.id=? AND t.empresa_id=?', mid, e.id);
    if (!m) abort(404, 'Movimiento no encontrado');
    return [e, { ...m }];
  }
  app.put('/api/pos/movimientos/<int:mid>', async (c) => {
    await A.login(c);
    const mid = Number(c.params.mid);
    const [e, m] = await mov(c, mid);
    const d = await c.json<Row>();
    const tipo = ('tipo' in d ? d.tipo : m.tipo) === 'retiro' ? 'retiro' : 'ingreso';
    const valor = pesos('valor' in d ? d.valor : m.valor);
    const concepto = String(('concepto' in d ? d.concepto : m.concepto) || '').trim().slice(0, 200);
    if (valor <= 0) return err('Escriba el valor');
    await db.run('UPDATE pos_movimientos SET tipo=?, valor=?, concepto=? WHERE id=?', tipo, valor, concepto, mid);
    const r = m.estado === 'cerrado' ? await recalcularCierre(c, e.id, m.turno_id) : null;
    return { ok: true, cierre: r };
  }, 'corr_mov_editar');
  app.delete('/api/pos/movimientos/<int:mid>', async (c) => {
    await A.login(c);
    const mid = Number(c.params.mid);
    const [e, m] = await mov(c, mid);
    await db.run('DELETE FROM pos_movimientos WHERE id=?', mid);
    const r = m.estado === 'cerrado' ? await recalcularCierre(c, e.id, m.turno_id) : null;
    return { ok: true, cierre: r };
  }, 'corr_mov_borrar');
  app.post('/api/pos/turnos/<int:tid>/movimiento', async (c) => {
    await A.login(c);
    const tid = Number(c.params.tid);
    const [e, t] = await turno(c, tid);
    const d = await c.json<Row>();
    const tipo = d.tipo === 'retiro' ? 'retiro' : 'ingreso';
    const valor = pesos(d.valor);
    const concepto = String(d.concepto || '').trim().slice(0, 200);
    if (valor <= 0) return err('Escriba el valor');
    if (!concepto) return err('Escriba el motivo');
    await db.run('INSERT INTO pos_movimientos(turno_id,empresa_id,usuario_id,tipo,valor,concepto,creado) VALUES(?,?,?,?,?,?,?)', tid, e.id, t.usuario_id, tipo, valor, concepto, ahora());
    const r = t.estado === 'cerrado' ? await recalcularCierre(c, e.id, tid) : null;
    return { ok: true, cierre: r };
  }, 'corr_mov_nuevo');

  // ------------------------------------------------------------ al tocar una venta de un turno cerrado, su cierre se recalcula
  for (const ep of ['api_anular', 'api_editar_doc', 'api_eliminar_doc']) {
    app.reemplazar(ep, (orig) => async (c) => {
      const did = Number(c.params.did);
      const info = await intentar(async () => {
        const u = await A.usuario(c);
        if (u && (u.role === 'instructor' || A.corrigiendo(c))) {
          c.cache.set('u', u);
          const e = await A.empresaActual(c);
          const r = await db.get('SELECT turno_id FROM documentos WHERE id=? AND empresa_id=?', did, e.id);
          if (r && r.turno_id) return [e.id, r.turno_id] as [number, number];
        }
        return null;
      }, null);
      const resp = await llamar(orig, c);
      if (info && resp.status < 400) {
        await intentar(async () => {
          const t = await db.get('SELECT estado FROM pos_turnos WHERE id=?', info[1]);
          if (t && t.estado === 'cerrado') await recalcularCierre(c, info[0], info[1]);
        }, undefined);
      }
      return resp;
    });
  }

  // ------------------------------------------------------------ rehacer una venta o compra con otras líneas
  const MEDIOS_POS = ['efectivo', 'tarjeta_debito', 'tarjeta_credito', 'transferencia'];
  app.post('/api/documentos/<int:did>/rehacer', async (c) => {
    await A.login(c);
    const did = Number(c.params.did);
    const e = await A.empresaActual(c);
    if (!A.puedeCorregir(c)) abort(403, 'Solo el instructor puede editar los productos de un documento');
    const doc0 = await db.get('SELECT * FROM documentos WHERE id=? AND empresa_id=?', did, e.id);
    if (!doc0) abort(404, 'Documento no encontrado');
    const doc: Row = { ...doc0 };
    if (!['FV', 'POS', 'FC'].includes(doc.tipo)) return err('Solo se pueden rehacer facturas de venta, ventas POS y facturas de compra');
    if (doc.estado !== 'activo') return err('El documento está anulado');
    const d: Row = { ...(await c.json<Row>()) };
    const eid = e.id;
    // 1) reversar el documento viejo (programa único: _revertir_inventario)
    await A.revertirInventario(doc);
    await db.run('DELETE FROM asientos WHERE documento_id=?', did);
    await db.run('DELETE FROM documentos WHERE id=?', did);
    // 2) registrarlo de nuevo con los datos corregidos
    const uid = doc.usuario_id || A.yo(c).id;
    let nuevo: number;
    if (doc.tipo === 'FV' || doc.tipo === 'POS') {
      if (doc.tipo === 'POS' && d.forma !== 'credito') {
        const medio = MEDIOS_POS.includes(d.medio) ? d.medio : 'efectivo';
        const [, sub, iva] = await A.itemsVenta(eid, d.items);
        let ret = 0;
        if (d.retencion_pct) {
          const p = pyFloat(d.retencion_pct || 0);
          if (Number.isNaN(p)) throw new Error('could not convert string to float');
          ret = pesos((sub * p) / 100);
        }
        d.pagos = [{ medio, valor: sub + iva - ret, banco_id: d.banco_id ?? null }];
      }
      [nuevo] = await A.registrarVenta(c, eid, doc.tipo, d, uid);
    } else [nuevo] = await A.registrarCompra(c, eid, d, uid);
    // 3) el documento nuevo toma el lugar del viejo
    const obs = String(d.observaciones || '').trim().replace(/\s*\[(Corregido|Anulado) por [^\]]*\]/g, '') + (await A.marcaCorreccion(c, 'Productos corregidos'));
    await db.run('UPDATE documentos SET id=?, numero=?, usuario_id=?, creado=?, aplica_a=?, observaciones=?, turno_id=? WHERE id=?',
      did, doc.numero, doc.usuario_id, doc.creado, doc.aplica_a, obs, doc.turno_id ?? null, nuevo);
    await db.run('UPDATE asientos SET documento_id=? WHERE documento_id=?', did, nuevo);
    await db.run('UPDATE kardex SET documento_id=? WHERE documento_id=?', did, nuevo);
    const lst = c.cache.get('docs_nuevos') as number[] | undefined;
    if (lst && lst.includes(nuevo)) lst[lst.indexOf(nuevo)] = did;
    const pagado = Number((await db.get("SELECT COALESCE(SUM(total),0) s FROM documentos WHERE aplica_a=? AND estado='activo'", did))!.s);
    const nd = (await db.get('SELECT total, forma FROM documentos WHERE id=?', did))!;
    if (pagado && (nd.forma !== 'credito' || pagado - nd.total > 1)) {
      return err(`Esta factura ya tiene abonos por ${m0(pagado)}: debe seguir a crédito y valer al menos eso. Corrija o elimine primero los abonos.`);
    }
    if (doc.turno_id) {
      const t = await db.get('SELECT estado FROM pos_turnos WHERE id=?', doc.turno_id);
      if (t && t.estado === 'cerrado') await recalcularCierre(c, eid, doc.turno_id);
    }
    return { ok: true, id: did, numero: doc.numero };
  }, 'corr_rehacer');

  // ------------------------------------------------------------ lista liviana de empresas y aprendices (selector de arriba)
  app.get('/api/instructor/empresas_lista', async (c) => {
    await A.instructor(c);
    const out: Row[] = [];
    for (const e of await db.all('SELECT id, nombre FROM empresas WHERE grupo_id IS NULL AND ficha_id=? ORDER BY nombre, id', await A.fichaActual(c))) {
      const aps = await db.all("SELECT id, nombre, username FROM users WHERE empresa_id=? AND role='aprendiz' AND activo=1 ORDER BY nombre, id", e.id);
      out.push({ ...e, aprendices: aps.map((u) => ({ id: u.id, nombre: u.nombre || u.username })) });
    }
    return json(out);
  }, 'corr_empresas_lista');

  // ------------------------------------------------------------ pantalla de errores de un aprendiz
  async function librosDe(uid: number, grupo: number) {
    const out: Row[] = [];
    const lid = await A.libroDe(grupo, uid, false);
    if (lid) out.push({ id: lid, nombre: 'Taller general' });
    for (const r of await db.all(`SELECT e.id, x.titulo FROM empresas e JOIN ejercicios x ON x.id=e.ejercicio_id WHERE e.grupo_id=? AND e.dueno_id=?
      AND e.ejercicio_id IS NOT NULL ORDER BY x.id`, grupo, uid)) out.push({ id: r.id, nombre: `Práctica «${r.titulo}»` });
    return out;
  }
  const libroCerrado = async (lid: number) => (A.libroCerrado ? !!(await A.libroCerrado(lid)) : false);

  app.get('/api/instructor/errores/<int:uid>', async (c) => {
    await A.instructor(c);
    const uid = Number(c.params.uid);
    const u = await db.get("SELECT id, nombre, username, empresa_id FROM users WHERE id=? AND role='aprendiz'", uid);
    if (!u || !u.empresa_id) abort(404, 'Aprendiz no encontrado o sin empresa');
    const grupo = u.empresa_id;
    const emp = await db.get('SELECT nombre FROM empresas WHERE id=?', grupo);
    const libros = await librosDe(uid, grupo);
    const base: Row = { aprendiz: { id: uid, nombre: u.nombre || u.username }, empresa: { id: grupo, nombre: emp ? emp.nombre : '' }, libros };
    if (!libros.length) return json({ ...base, libro: null });
    for (const x of libros) {
      const r = (await db.get('SELECT COUNT(*) n, MAX(creado) ult FROM documentos WHERE empresa_id=? AND usuario_id=?', x.id, uid))!;
      x.docs = Number(r.n);
      x.ultimo = r.ult || '';
      x.cerrada = await libroCerrado(x.id);
      if (x.cerrada) x.nombre += ' 🔒 cerrada';
    }
    const pedido = intONull(c.args.get('ver'));
    const abiertos = libros.filter((x) => !x.cerrada).length ? libros.filter((x) => !x.cerrada) : libros;
    let mejor = abiertos[0];
    for (const x of abiertos.slice(1)) if (x.ultimo > mejor.ultimo || (x.ultimo === mejor.ultimo && -x.id > -mejor.id)) mejor = x;
    const lid = pedido !== null && libros.some((x) => x.id === pedido) ? pedido : mejor.id;
    const out: Row = { ...base, libro: lid, ...(await analizar(lid)) };
    out.clave = await contraClave(c, grupo, lid);
    if (await libroCerrado(lid)) {
      out.problemas = [];
      out.clave = [];
      out.practica_cerrada = true;
    }
    return json(out);
  }, 'corr_errores');

  /** Ejercicios que se revisan con ESE libro (programa único: la práctica del libro, empresas.ejercicio_id). */
  async function contraClave(c: Ctx, grupo: number, lid: number) {
    return intentar(async () => {
      const fila = await db.get('SELECT ejercicio_id FROM empresas WHERE id=?', lid);
      const practicas = !!fila;
      const xid = fila ? fila.ejercicio_id : null;
      const out: Row[] = [];
      for (const ej of await A.ejerciciosDe(c, grupo, false)) {
        if (practicas && ej.id !== xid) continue;
        if (A.ejCerrado && A.ejCerrado(ej)) continue; // práctica cerrada: sus errores no salen (errores_aprendiz)
        const r = await A.comparar(c, ej, lid, true);
        if (r.sin_clave) continue;
        const extras = await A.extrasCaja(ej, ej.clave_id ?? null, lid);
        const mal = (r.items as Row[]).filter((i) => !i.ok);
        if (A.explicarPunto) {
          for (const i of mal) {
            const ex = await intentar(() => A.explicarPunto(c, ej, i, lid), null);
            if (ex) Object.assign(i, ex);
          }
        }
        out.push({ id: ej.id, titulo: ej.titulo, correctas: r.correctas, total: r.total, cuadro: r.cuadro ?? false, mal, extras, publicado: !!('publicado' in ej ? ej.publicado : 1) });
      }
      return out;
    }, [] as Row[]);
  }

  /** Documentos con su detalle y asiento, caja y bancos con saldo corrido, inventario negativo, turnos y problemas. */
  async function analizar(lid: number) {
    const cuentas = new Map((await db.all('SELECT codigo, nombre, naturaleza FROM cuentas WHERE empresa_id=?', lid)).map((r) => [r.codigo as string, { nombre: r.nombre, naturaleza: r.naturaleza }]));
    const terceros = await db.all('SELECT id, nombre, doc, tipo FROM terceros WHERE empresa_id=? ORDER BY nombre', lid);
    const tnom = new Map(terceros.map((t) => [t.id, t.nombre]));
    const bancos = await db.all('SELECT id, nombre, numero, cuenta FROM bancos WHERE empresa_id=? ORDER BY id', lid);
    const bnom = new Map(bancos.map((b) => [b.id, `${b.nombre} ${b.numero || ''}`.trim()]));
    const prods = new Map((await db.all('SELECT * FROM productos WHERE empresa_id=? ORDER BY id', lid)).map((r) => [r.id, { ...r }]));
    const usuarios = new Map((await db.all('SELECT id, nombre, username FROM users')).map((r) => [r.id, r.nombre || r.username]));
    const docs = await db.all('SELECT * FROM documentos WHERE empresa_id=? ORDER BY fecha, id', lid);
    const asis = new Map<number, Row[]>();
    for (const a of await db.all('SELECT * FROM asientos WHERE empresa_id=? ORDER BY id', lid)) {
      if (!asis.has(a.documento_id)) asis.set(a.documento_id, []);
      asis.get(a.documento_id)!.push({ ...a });
    }
    const problemas: Row[] = [];
    const dprob = new Map<number, Row[]>();
    const marca = (did: number, nivel: string, texto: string) => {
      if (!dprob.has(did)) dprob.set(did, []);
      dprob.get(did)!.push({ nivel, texto });
    };
    const outDocs: Row[] = [];
    const firmas = new Map<string, number[]>();
    const hoy_ = hoy();
    let tope = hoy_; // «fecha futura» = después de la fecha de trabajo que fija el instructor (o del corte del ejercicio)
    if (A.fechaLimite) {
      tope = await intentar(async () => {
        const f = (await A.fechaLimite(lid)) || hoy_;
        return f > hoy_ ? f : hoy_;
      }, hoy_);
    }
    const nombreCta = (cta: unknown) => cuentas.get(cta as string)?.nombre ?? '';
    for (const d of docs) {
      let det: unknown = jl(d.detalle || '[]', undefined);
      if (det === undefined) det = [];
      const esD = !!det && typeof det === 'object' && !Array.isArray(det);
      const items = esD ? ((det as Row).items ?? []) : Array.isArray(det) ? det : [];
      const its: Row[] = [];
      for (const it of items as Row[]) {
        if (!it || typeof it !== 'object' || Array.isArray(it)) continue;
        const p = it.producto_id ? prods.get(it.producto_id) : undefined;
        const cant = it.cantidad || 0;
        const precio = ('precio' in it ? it.precio : 'costo' in it ? it.costo : 'valor' in it ? it.valor : 0) || 0;
        its.push({ producto: p ? p.nombre : it.nombre || it.descripcion || it.concepto || '', cantidad: cant, precio, descuento: it.descuento || it.desc || 0,
          iva: it.iva ?? null, subtotal: 'subtotal' in it ? it.subtotal : 'total' in it ? it.total : (cant || 0) * (precio || 0) });
      }
      const lin = asis.get(d.id) ?? [];
      for (const l of lin) {
        l.cuenta_nombre = nombreCta(l.cuenta);
        l.banco = bnom.get(l.banco_id) ?? null;
        l.tercero = tnom.get(l.tercero_id) ?? null;
      }
      const pend = d.asiento_estado === 'pendiente';
      let clave: Row[] = [];
      if (pend) {
        const cl = jl(d.asiento_clave || '[]', undefined);
        clave = Array.isArray(cl) ? (cl as Row[]) : [];
        for (const l of clave) {
          l.cuenta_nombre = nombreCta(l.cuenta);
          l.banco = bnom.get(l.banco_id) ?? null;
        }
      }
      const activo = d.estado === 'activo';
      const td = lin.reduce((s, l) => s + (l.debito || 0), 0), tc = lin.reduce((s, l) => s + (l.credito || 0), 0);
      if (activo) {
        if (lin.length && pyRound(td) !== pyRound(tc)) marca(d.id, 'mal', `El asiento no cuadra: débitos ${m0(td)} y créditos ${m0(tc)}`);
        if (!lin.length && !pend && (d.total || 0) > 0) marca(d.id, 'mal', 'No tiene asiento contable: no aparece en los libros');
        if (pend) marca(d.id, 'aviso', 'El aprendiz no ha elaborado el asiento: este documento todavía no cuenta en los libros');
        for (const l of lin) {
          if (!cuentas.has(l.cuenta)) marca(d.id, 'aviso', `Usa la cuenta ${l.cuenta}, que no está en el plan de cuentas del libro`);
          if (empieza(l.cuenta, BANCO) && !l.banco_id && bancos.length) marca(d.id, 'aviso', `La línea de la cuenta ${l.cuenta} no dice de qué banco es (no sale en la conciliación)`);
        }
        if (d.fecha > tope) marca(d.id, 'aviso', `Tiene fecha futura (${d.fecha})` + (tope !== hoy_ ? `: es posterior a la fecha de trabajo (${tope})` : ''));
        if (d.forma === 'credito' && !d.tercero_id) marca(d.id, 'mal', 'Es a crédito y no tiene cliente o proveedor');
        if (d.forma === 'credito') {
          const pagado = Number((await db.get("SELECT COALESCE(SUM(total),0) s FROM documentos WHERE aplica_a=? AND estado='activo'", d.id))!.s);
          if (pagado - (d.total || 0) > 1) marca(d.id, 'mal', `Le abonaron más de lo que vale: abonos ${m0(pagado)} y la factura es de ${m0(d.total)}`);
        }
        const f = JSON.stringify([d.tipo, d.tercero_id ?? null, pyRound(d.total || 0), d.fecha]);
        if (!['SALDO INICIAL', 'INV. INICIAL'].includes(d.referencia || '') && (d.total || 0) > 0) {
          if (!firmas.has(f)) firmas.set(f, []);
          firmas.get(f)!.push(d.id);
        }
      }
      outDocs.push({ id: d.id, tipo: d.tipo, nombre_tipo: NOM[d.tipo] ?? d.tipo, numero: d.numero, fecha: d.fecha, tercero: tnom.get(d.tercero_id) ?? null, tercero_id: d.tercero_id,
        forma: d.forma, medio: d.medio, banco: bnom.get(d.banco_id) ?? null, referencia: d.referencia, observaciones: d.observaciones, total: d.total,
        subtotal: d.subtotal, iva: d.iva, estado: d.estado, creado: d.creado, usuario: usuarios.get(d.usuario_id) ?? null, turno_id: d.turno_id,
        aplica_a: d.aplica_a, items: its, asiento: lin, pendiente: pend, asiento_clave: clave, pagos: esD ? ((det as Row).pagos ?? null) : null });
    }
    for (const ids of firmas.values()) {
      if (ids.length > 1) {
        const nums = outDocs.filter((x) => ids.includes(x.id)).map((x) => x.numero);
        for (const did of ids) marca(did, 'aviso', 'Posible documento repetido: ' + nums.join(', ') + ' tienen el mismo tipo, tercero, valor y fecha');
      }
    }

    // ---- movimiento de caja y bancos con saldo corrido
    async function corrido(filtro: string, args: unknown[], etiqueta: string) {
      const lineas = await db.all(`SELECT a.*, d.numero, d.tipo, d.tercero_id, d.estado FROM asientos a JOIN documentos d ON d.id=a.documento_id
        WHERE a.empresa_id=? AND d.estado='activo' AND ${filtro} ORDER BY a.fecha, d.id, a.id`, lid, ...args);
      let s = 0, primero: number | null = null, minimo = 0;
      const dias = new Map<string, number>();
      for (const l of lineas) {
        s += (l.debito || 0) - (l.credito || 0);
        l.saldo = s;
        l.tercero = tnom.get(l.tercero_id) ?? null;
        l.cuenta_nombre = nombreCta(l.cuenta);
        dias.set(l.fecha, s);
        if (s < -0.5 && primero === null) primero = l.id;
        minimo = Math.min(minimo, s);
      }
      const negDias = [...dias.entries()].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)).filter(([, v]) => v < -0.5).map(([f]) => f);
      return { nombre: etiqueta, lineas, saldo: s, primero_negativo: primero, minimo, dias_negativos: negDias } as Row;
    }
    const cajas: Row[] = [];
    const ctasCaja = new Set([...cuentas.keys()].filter((x) => empieza(x, CAJA)));
    for (const r of await db.all("SELECT DISTINCT a.cuenta FROM asientos a WHERE a.empresa_id=? AND a.cuenta LIKE '1105%'", lid)) ctasCaja.add(r.cuenta);
    for (const cta of [...ctasCaja].sort()) {
      const cx = await corrido('a.cuenta=?', [cta], `${cta} ${cuentas.get(cta)?.nombre ?? 'Caja'}`);
      if (cx.lineas.length) {
        cx.cuenta = cta;
        cajas.push(cx);
      }
    }
    const bancosOut: Row[] = [];
    for (const b of bancos) {
      const cx = await corrido('a.banco_id=?', [b.id], `${b.nombre} ${b.numero || ''}`.trim());
      cx.cuenta = b.cuenta;
      bancosOut.push(cx);
    }
    const sinBanco = await corrido("(a.cuenta LIKE '1110%' OR a.cuenta LIKE '1120%') AND a.banco_id IS NULL", [], 'Bancos sin cuenta bancaria escogida');
    if (sinBanco.lineas.length) bancosOut.push(sinBanco);
    const siDoc = await db.get(`SELECT id, numero, fecha FROM documentos WHERE empresa_id=? AND estado='activo' AND tipo='CC' AND UPPER(COALESCE(referencia,''))='SALDO INICIAL'
      ORDER BY fecha, id LIMIT 1`, lid);
    for (const cx of [...cajas, ...bancosOut]) {
      if (!cx.primero_negativo) continue;
      const l = (cx.lineas as Row[]).find((x) => x.id === cx.primero_negativo)!;
      if (siDoc && l.fecha < siDoc.fecha) {
        if (problemas.some((p) => p.si_tarde)) continue;
        problemas.push({ si_tarde: true, nivel: 'mal', doc: siDoc.id, seccion: 'dinero',
          texto: `La caja o el banco queda en negativo desde ${l.numero} del ${l.fecha} porque los saldos iniciales (${siDoc.numero}) ` +
            `tienen fecha ${siDoc.fecha}, posterior. Corrija la fecha de ${siDoc.numero} (un solo cambio) y se arregla.` });
        continue;
      }
      const dn = cx.dias_negativos as string[];
      problemas.push({ nivel: 'mal', doc: l.documento_id, seccion: 'dinero',
        texto: `${cx.nombre}: el saldo queda en negativo con ${l.numero} del ${l.fecha} (${miles(l.saldo)}).`.replace(/,/g, '.') +
          (dn.length ? ` Días que terminan en negativo: ${dn.slice(0, 6).join(', ')}${dn.length > 6 ? '…' : ''}.` : ' Al final del día se recupera (revise el orden o las fechas).') });
      marca(l.documento_id, 'mal', `Con este documento ${cx.nombre} queda en negativo (${miles(l.saldo)})`.replace(/,/g, '.'));
    }

    // ---- inventario negativo
    const inv: Row[] = [];
    for (const p of prods.values()) {
      if ((p.stock || 0) < -0.0001) {
        inv.push({ id: p.id, nombre: p.nombre, stock: p.stock });
        problemas.push({ nivel: 'mal', seccion: 'inventario', texto: `El producto «${p.nombre}» tiene existencias negativas (${pyG(p.stock)}): vendió más de lo que compró o le falta una compra.` });
      }
    }

    // ---- saldos con naturaleza contraria
    const contrarios: Row[] = [];
    for (const r of await db.all("SELECT a.cuenta, SUM(a.debito) d, SUM(a.credito) c FROM asientos a JOIN documentos x ON x.id=a.documento_id WHERE a.empresa_id=? AND x.estado='activo' GROUP BY a.cuenta ORDER BY a.cuenta", lid)) {
      const info = cuentas.get(r.cuenta);
      const nat = info?.naturaleza || ('1567'.includes(String(r.cuenta).slice(0, 1)) ? 'D' : 'C');
      const s = (r.d || 0) - (r.c || 0);
      if (empieza(r.cuenta, CAJA) || empieza(r.cuenta, BANCO)) continue;
      if ((nat === 'D' && s < -1) || (nat === 'C' && s > 1)) contrarios.push({ cuenta: r.cuenta, nombre: info?.nombre ?? '', saldo: s, naturaleza: nat });
    }
    for (const cx of contrarios) {
      problemas.push({ nivel: 'aviso', seccion: 'contrarios', cuenta: cx.cuenta,
        texto: `La cuenta ${cx.cuenta} ${cx.nombre} quedó con saldo ${cx.saldo < 0 ? 'crédito' : 'débito'} de ${miles(Math.abs(cx.saldo))}, contrario a su naturaleza.`.replace(/,/g, '.') });
    }

    // ---- turnos de caja
    const turnos: Row[] = [];
    for (const t0 of await db.all('SELECT * FROM pos_turnos WHERE empresa_id=? ORDER BY id', lid)) {
      const t: Row = { ...t0 };
      const movs = await db.all('SELECT * FROM pos_movimientos WHERE turno_id=? ORDER BY id', t.id);
      let res: Row | null = null;
      if (t.estado === 'abierto') res = await intentar(() => A.resumenTurno(t), null);
      else {
        res = (jl(t.resumen || '{}', {}) as Row) ?? {};
        await intentar(async () => {
          const hoyRes = await A.resumenTurno(t);
          if (Math.abs((hoyRes.esperado || 0) - (t.esperado || 0)) >= 1) t.desactualizado = hoyRes.esperado;
        }, undefined);
      }
      const nVentas = Number((await db.get("SELECT COUNT(*) n FROM documentos WHERE turno_id=? AND estado='activo'", t.id))!.n);
      const rr = (res || {}) as Row;
      turnos.push({ id: t.id, cajero: usuarios.get(t.usuario_id) ?? null, fecha: t.fecha, abierto: t.abierto, cerrado: t.cerrado, estado: t.estado, base: t.base,
        esperado: t.estado === 'cerrado' ? t.esperado : rr.esperado ?? null, real: t.real, diferencia: t.diferencia, obs_apertura: t.obs_apertura,
        obs_cierre: t.obs_cierre, movimientos: movs, n_ventas: nVentas, ajuste: rr.ajuste ?? null, desactualizado: t.desactualizado ?? null, total_ventas: rr.total_ventas ?? 0 });
      if (t.estado === 'cerrado' && Math.abs(t.diferencia || 0) >= 1) {
        problemas.push({ nivel: 'aviso', seccion: 'turnos', turno: t.id,
          texto: `Turno ${t.id} (${t.fecha}): ${t.diferencia > 0 ? 'sobrante' : 'faltante'} de ${miles(Math.abs(t.diferencia))} al cerrar.`.replace(/,/g, '.') });
      }
      if (t.desactualizado !== undefined && t.desactualizado !== null) {
        problemas.push({ nivel: 'aviso', seccion: 'turnos', turno: t.id,
          texto: `Turno ${t.id}: después de cerrarlo cambiaron sus ventas o movimientos; el cierre dice esperado ${miles(t.esperado || 0)} y hoy daría ${miles(t.desactualizado)}. Use «Recalcular».`.replace(/,/g, '.') });
      }
      if (t.estado === 'abierto' && t.fecha < hoy_) problemas.push({ nivel: 'aviso', seccion: 'turnos', turno: t.id, texto: `Turno ${t.id} del ${t.fecha} sigue abierto.` });
    }

    // ---- problemas de documentos al final de la lista general
    for (const d of outDocs) {
      d.problemas = dprob.get(d.id) ?? [];
      for (const p of d.problemas as Row[]) {
        if (p.nivel === 'mal' && p.texto.includes('queda en negativo')) continue;
        problemas.push({ nivel: p.nivel, doc: d.id, seccion: 'docs', texto: `${d.numero}: ${p.texto}` });
      }
    }
    const orden: Record<string, number> = { mal: 0, aviso: 1 };
    problemas.sort((a, b) => (orden[a.nivel] ?? 2) - (orden[b.nivel] ?? 2));
    const activos = outDocs.filter((d) => d.estado === 'activo');
    const totD = activos.reduce((s, d) => s + (d.asiento as Row[]).reduce((x, l) => x + (l.debito || 0), 0), 0);
    const totC = activos.reduce((s, d) => s + (d.asiento as Row[]).reduce((x, l) => x + (l.credito || 0), 0), 0);
    return {
      problemas, documentos: outDocs, cajas, bancos: bancosOut, inventario: inv, contrarios, turnos, sumas: { debitos: totD, creditos: totC },
      cuentas: [...cuentas.entries()].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)).map(([k, v]) => ({ codigo: k, nombre: v.nombre })),
      terceros: terceros.map((t) => ({ id: t.id, nombre: t.nombre, doc: t.doc })),
      lista_bancos: bancos.map((b) => ({ id: b.id, nombre: bnom.get(b.id), cuenta: b.cuenta })),
      productos: [...prods.values()].sort((a, b) => ((a.nombre || '') < (b.nombre || '') ? -1 : (a.nombre || '') > (b.nombre || '') ? 1 : 0))
        .map((p) => ({ id: p.id, nombre: p.nombre, codigo: p.codigo ?? null, precio: p.precio ?? null, iva: p.iva ?? null, stock: p.stock ?? null })),
    } as Row;
  }

  Object.assign(A, { corrAnalizar: analizar, corrRecalcularCierre: recalcularCierre });
  return {};
}

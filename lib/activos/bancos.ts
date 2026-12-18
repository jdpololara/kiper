/**
 * activos_app.py líneas 3803-4307: bancos, extractos y conciliación por pasos (punteo, clasificar, estado, asiento,
 * verificar). Cada integrante hace todos los pasos en su propio libro; el extracto lo publica el instructor una vez
 * para todo el grupo (en la cuenta bancaria de la plantilla).
 */
import { randomBytes } from 'node:crypto';
import { calcular } from '@/lib/comun/conciliacion-logica';
import { db, type Row } from '@/lib/server/db';
import { pyDumps, pyDumpsAscii, pyRound } from '@/lib/server/py';
import { abort, error, json, type Ctx } from '@/lib/server/taller-app';
import { ahora, json as jl, num, pesos, type Activos } from './base';
import { finDeMes } from './documentos';

export const PASOS_CONC = ['punteo', 'clasificar', 'estado', 'asiento', 'verificar'];
/** Casillas del estado de conciliación (error_empresa le agrega una). Es la misma lista que usa conciliacion_rev. */
export const CAMPOS_ESTADO = ['saldo_extracto', 'transito', 'pendientes', 'errores', 'ajustado_extracto', 'saldo_libros', 'notas_credito', 'notas_debito', 'ajustado_libros'];
const vacio = (v: unknown) => v === null || v === undefined || v === '';

export function periodoOk(p: unknown) {
  const s = String(p ?? '');
  if (!/^\d{4}-\d{2}$/.test(s)) abort(400, 'Periodo inválido (AAAA-MM)');
  return s;
}
export function periodoAnterior(p: string) {
  const y = Number(p.slice(0, 4)), m = Number(p.slice(5, 7));
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
}
export const finPeriodo = (p: string) => p + '-31';
const esErrorExt = (f: Row) => !!f.error || /error/i.test(f.desc || '');
const ordinal = (f: string) => Math.floor(Date.parse(f.slice(0, 10) + 'T00:00:00Z') / 86400000);
const dictDe = (s: string | null) => {
  const d = jl(s || '{}', {});
  return d && typeof d === 'object' && !Array.isArray(d) ? (d as Row) : {};
};

/** Trabajo de un integrante dentro de la conciliación de la empresa. */
export function datosDe(datos: Row, uid: number): Row {
  if (!datos.u || typeof datos.u !== 'object') datos.u = {};
  if (!datos.u[String(uid)]) datos.u[String(uid)] = {};
  return datos.u[String(uid)];
}

export function rutasBancos(A: Activos) {
  const { app } = A;

  async function saldoInicialExtracto(bid0: number, periodo: string) {
    const bid = await A.bancoExt(bid0);
    const prev = await db.get('SELECT * FROM extractos WHERE banco_id=? AND periodo<? ORDER BY periodo DESC LIMIT 1', bid, periodo);
    if (prev) {
      const filas = (jl(prev.filas || '[]', []) || []) as Row[];
      return pyRound(prev.saldo_inicial + filas.reduce((s, f) => s + num(f.cred) - num(f.deb), 0));
    }
    const b = await db.get('SELECT saldo_inicial FROM bancos WHERE id=?', bid);
    return b ? b.saldo_inicial : 0;
  }

  async function extracto(bid0: number, periodo: string, crear = false): Promise<Row | null> {
    const bid = await A.bancoExt(bid0);
    const x = await db.get('SELECT * FROM extractos WHERE banco_id=? AND periodo=?', bid, periodo);
    if (x) return { ...x, filas: jl(x.filas || '[]', []) };
    if (!crear) return null;
    return { id: null, banco_id: bid, periodo, saldo_inicial: await saldoInicialExtracto(bid, periodo), filas: [], publicado: 0 };
  }

  async function marcadosAnteriores(bid: number, periodo: string) {
    const ok = new Set<number>();
    for (const c of await db.all('SELECT datos FROM conciliaciones WHERE banco_id=? AND periodo<? ORDER BY id', bid, periodo)) {
      const d = dictDe(c.datos);
      for (const x of d.ok_libro_ref ?? d.ok_libro ?? []) ok.add(x);
    }
    return ok;
  }

  /** Movimientos del libro para el periodo y partidas anteriores sin puntear. */
  async function libroBanco(bid: number, periodo: string) {
    const ini = periodo + '-01';
    const ya = await marcadosAnteriores(bid, periodo);
    const filas = [];
    for (const a of await db.all(`SELECT a.*, d.numero, d.tipo, d.referencia, t.nombre tercero FROM asientos a JOIN documentos d ON d.id=a.documento_id
      LEFT JOIN terceros t ON t.id=a.tercero_id WHERE a.banco_id=? AND d.estado='activo' AND a.fecha<=? ORDER BY a.fecha, a.id`, bid, finPeriodo(periodo))) {
      const prev = a.fecha < ini;
      if ((a.referencia || '') === 'SALDO INICIAL' || (prev && ya.has(a.id))) continue;
      let doc = a.numero;
      if (a.referencia) doc = a.referencia.toUpperCase().startsWith('CH') ? `${a.referencia} · ${a.numero}` : `${a.numero} · ${a.referencia}`;
      filas.push({
        id: a.id, fecha: a.fecha, doc, det: (a.concepto || '') + (a.tercero && !(a.concepto || '').includes(a.tercero) ? ` (${a.tercero})` : ''),
        deb: a.debito, cred: a.credito, prev, ext_ref: a.ext_ref, documento_id: a.documento_id,
      });
    }
    return filas;
  }

  async function conciliacionDatos(bid: number, periodo: string): Promise<[Row, Row | null]> {
    const c = await db.get('SELECT * FROM conciliaciones WHERE banco_id=? AND periodo=?', bid, periodo);
    return [c ? dictDe(c.datos) : {}, c ? { ...c } : null];
  }

  /** Libro y extracto del periodo, sin marcas. */
  async function baseConciliacion(bid: number, periodo: string) {
    const x = await A.extracto(bid, periodo);
    const [datos, fila] = await conciliacionDatos(bid, periodo);
    const nb = new Set(datos.nb_docs || []);
    const libro = (await libroBanco(bid, periodo)).filter((r) => !nb.has(r.documento_id));
    const ext = ((x ? x.filas : []) as Row[]).map((f) => ({ id: f.id, fecha: f.fecha ?? null, desc: f.desc ?? null, deb: num(f.deb), cred: num(f.cred), error: esErrorExt(f) }));
    const apertura = Number((await db.get(`SELECT COALESCE(SUM(a.debito)-SUM(a.credito),0) n FROM asientos a JOIN documentos d ON d.id=a.documento_id
      WHERE a.banco_id=? AND d.estado='activo' AND d.referencia='SALDO INICIAL' AND a.fecha BETWEEN ? AND ?`, bid, periodo + '-01', finPeriodo(periodo)))!.n) || 0;
    const libroIni = (await A.saldoBanco(bid, periodo + '-01')) + apertura;
    return { x, datos, fila, libro, ext, libroIni };
  }

  /** Respuesta correcta: punteo por valor y sentido (el más cercano en fecha) y la conciliación que resulta. */
  function solucion(libro: Row[], ext: Row[], libroIni: number, extIni: number) {
    const usados = new Set<string>();
    const par = new Map<number, string>();
    for (const l of [...libro].sort((a, b) => (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : 0))) {
      const cands = ext.filter((e) => !usados.has(e.id) && !e.error && ((l.deb && pyRound(e.cred) === pyRound(l.deb)) || (l.cred && pyRound(e.deb) === pyRound(l.cred))));
      if (cands.length) {
        let mejor = cands[0], dist = Math.abs(ordinal(cands[0].fecha || l.fecha) - ordinal(l.fecha));
        for (const e of cands.slice(1)) {
          const dd = Math.abs(ordinal(e.fecha || l.fecha) - ordinal(l.fecha));
          if (dd < dist) [mejor, dist] = [e, dd];
        }
        usados.add(mejor.id);
        par.set(l.id, mejor.id);
      }
    }
    const tl = libro.map((r): Row => ({ ...r, ok: par.has(r.id) }));
    const te = ext.map((r): Row => ({ ...r, ok: usados.has(r.id), cta: r.error ? 'error' : 'x' }));
    const calc = calcular({ libroIni, extIni, libro: tl, ext: te });
    const clase: Row = {};
    for (const r of tl) if (!r.ok) clase[`l${r.id}`] = r.deb > 0 ? 'transito' : 'pendiente';
    for (const r of te) if (!r.ok) clase[`e${r.id}`] = r.error ? 'error' : r.deb > 0 ? 'nd' : 'nc';
    const sum = (xs: Row[], f: (r: Row) => number) => xs.reduce((s, r) => s + f(r), 0);
    const nd = sum(calc.notas, (r) => r.deb), nc = sum(calc.notas, (r) => r.cred);
    const estado = {
      saldo_extracto: calc.saldo_extracto, transito: sum(calc.transito, (r) => r.deb), pendientes: sum(calc.pendientes, (r) => r.cred),
      errores: sum(calc.errores_banco, (r) => r.deb - r.cred), ajustado_extracto: calc.ajustado_extracto, saldo_libros: calc.saldo_libros,
      notas_credito: nc, notas_debito: nd, ajustado_libros: calc.ajustado_libros,
    } as Row;
    return { ok_libro: new Set(par.keys()), ok_ext: usados, clase, estado, nd, nc, notas: calc.notas, cuadra: calc.cuadra, diferencia: calc.diferencia };
  }
  type Solucion = ReturnType<typeof solucion>;

  /** [ok, detalle] sin revelar la respuesta. */
  function revisarPaso(paso: string, datos: Row, sol: Solucion, banco: Row, libroIds: Set<number>): [boolean, Row] {
    const igualesSet = <T>(a: Set<T>, b: Set<T>) => [...a].filter((x) => !b.has(x)).length + [...b].filter((x) => !a.has(x)).length;
    if (paso === 'punteo') {
      const ml = new Set((datos.ok_libro || []).filter((x: number) => libroIds.has(x))) as Set<number>;
      const me = new Set(datos.ok_ext || []) as Set<string>;
      const malos = igualesSet(ml, sol.ok_libro) + igualesSet(me, sol.ok_ext);
      return [malos === 0, { malos }];
    }
    if (paso === 'clasificar') {
      const cl = datos.clase || {};
      const malos = Object.entries(sol.clase).filter(([k, v]) => cl[k] !== v).length;
      return [malos === 0, { malos }];
    }
    if (paso === 'estado') {
      const val = datos.estado_val || {};
      const campos = Object.fromEntries(CAMPOS_ESTADO.map((k) => [k, k in val && !vacio(val[k]) && pyRound(num(val[k])) === pyRound(sol.estado[k])]));
      return [Object.values(campos).every(Boolean), { campos }];
    }
    if (paso === 'asiento') {
      const lineas = ((datos.asiento || []) as Row[]).filter((l) => num(l.debito) || num(l.credito));
      const msgs: string[] = [];
      const td = lineas.reduce((s, l) => s + num(l.debito), 0), tc = lineas.reduce((s, l) => s + num(l.credito), 0);
      if (!sol.notas.length) return [!lineas.length, { msgs: !lineas.length ? [] : ['Este mes no hay notas del banco por registrar: el asiento debe quedar vacío.'], sin_notas: true }];
      if (!lineas.length) msgs.push('Escriban las líneas del asiento.');
      if (pyRound(td) !== pyRound(tc)) msgs.push('Las sumas no son iguales (débitos y créditos).');
      const bco = lineas.filter((l) => String(l.cuenta) === `banco:${banco.id}`);
      if (pyRound(bco.reduce((s, l) => s + num(l.debito), 0)) !== pyRound(sol.nc)) msgs.push('Lo que se debita al banco no corresponde a las notas crédito.');
      if (pyRound(bco.reduce((s, l) => s + num(l.credito), 0)) !== pyRound(sol.nd)) msgs.push('Lo que se acredita al banco no corresponde a las notas débito.');
      if (lineas.some((l) => !String(l.cuenta ?? ''))) msgs.push('Hay líneas sin cuenta.');
      return [!msgs.length, { msgs }];
    }
    if (paso === 'verificar') {
      const v = datos.verif_val;
      return [!vacio(v) && pyRound(num(v)) === pyRound(sol.estado.ajustado_libros), {}];
    }
    return [false, {}];
  }

  /** Como en el taller de costos: cada integrante hace todos los pasos, cada uno en su propio libro. */
  async function avanceGrupo(_c: Ctx | null, grupo: number, pbid: number, periodo: string) {
    const out = [];
    const ini = periodo + '-01', fin = finPeriodo(periodo);
    for (const a of await A.aprendicesEmpresa(grupo)) {
      const lid = await A.libroDe(grupo, a.id, false);
      const bl = lid ? await A.bancoEnLibro(lid, pbid) : null;
      const datos = bl ? (await conciliacionDatos(bl, periodo))[0] : {};
      const u = (datos.u || {})[String(a.id)] || {};
      const pasos = u.pasos || {};
      const docs = lid ? Number((await db.get("SELECT COUNT(*) n FROM documentos WHERE empresa_id=? AND usuario_id=? AND estado='activo' AND fecha BETWEEN ? AND ?", lid, a.id, ini, fin))!.n) : 0;
      out.push({
        id: a.id, nombre: a.nombre || a.username, cargo: a.cargo,
        pasos: Object.fromEntries(PASOS_CONC.map((k) => [k, { ok: !!(pasos[k] || {}).ok, intentos: Math.trunc(Number((pasos[k] || {}).intentos || 0)) }])),
        hechos: PASOS_CONC.filter((k) => (pasos[k] || {}).ok).length, documentos: docs, libro_id: lid, nb: datos.nb_numero ?? null,
      });
    }
    const completos = out.filter((x) => x.hechos === PASOS_CONC.length).length;
    return { integrantes: out, completos, total: out.length, completa: out.length > 0 && completos === out.length };
  }

  async function vistaConciliacion(c: Ctx, e: Row, bid: number, periodo: string, usuario: Row) {
    const instructor = usuario.role === 'instructor';
    const { x, datos, fila, libro, ext, libroIni } = await baseConciliacion(bid, periodo);
    const nbLista: number[] = datos.nb_docs || [];
    const nb = new Set(nbLista);
    const mio = datosDe(datos, A.trabajador(c, e));
    const okL = new Set(mio.ok_libro || []), okE = new Set(mio.ok_ext || []);
    const todoLibro = await libroBanco(bid, periodo);
    const filasL = todoLibro.map((r) => ({ ...r, ok: okL.has(r.id) || nb.has(r.documento_id), ajuste: nb.has(r.documento_id) }));
    const filasE: Row[] = ext.map((r) => ({ ...r, ok: okE.has(r.id) }));
    if (!instructor) for (const r of filasE) delete r.error;
    const saldoLibrosHoy = libroIni + todoLibro.filter((r) => !r.prev).reduce((s, r) => s + r.deb - r.cred, 0);
    const saldoExt = (x ? x.saldo_inicial : 0) + ext.reduce((s, r) => s + r.cred - r.deb, 0);
    let nbPor = null;
    if (nbLista.length) {
      const r = await db.get('SELECT u.nombre FROM documentos d LEFT JOIN users u ON u.id=d.usuario_id WHERE d.id=?', nbLista[0]);
      nbPor = r ? r.nombre : null;
    }
    const out: Row = {
      libro: filasL, ext: filasE, libro_ini: libroIni, ext_ini: x ? x.saldo_inicial : 0, saldo_libros: saldoLibrosHoy, saldo_extracto: saldoExt,
      extracto_publicado: !!(x && x.publicado), hay_extracto: !!x, estado: fila ? fila.estado : 'abierta', actualizado: fila ? fila.actualizado : null,
      pasos: mio.pasos || {}, clase: mio.clase || {}, estado_val: mio.estado_val || {}, asiento: mio.asiento || [], verif_val: mio.verif_val ?? null,
      nb_numero: datos.nb_numero ?? null, nb_doc: nbLista.length ? nbLista[0] : null, nb_por: nbPor,
      equipo: await avanceGrupo(c, A.gid(e), await A.bancoExt(bid), periodo), tipo_libro: (await A.infoLibro(c, e)).tipo,
    };
    if (instructor && x) {
      const sol = await A.solucion(libro, ext, libroIni, x.saldo_inicial);
      out.solucion = {
        ok_libro: [...sol.ok_libro].sort((a, b) => a - b), ok_ext: [...sol.ok_ext].sort(), clase: sol.clase, estado: sol.estado,
        notas: sol.notas.map((n: Row) => ({ desc: n.desc, deb: n.deb, cred: n.cred })),
      };
    }
    return out;
  }

  app.get('/api/extractos', async (c) => {
    const u = await A.login(c);
    const e = await A.empresaActual(c);
    let q = 'SELECT x.id,x.banco_id,x.periodo,x.saldo_inicial,x.publicado,x.actualizado,b.nombre banco FROM extractos x JOIN bancos b ON b.id=x.banco_id WHERE x.empresa_id=?';
    if (u.role !== 'instructor') q += ' AND x.publicado=1';
    const out = [];
    for (const x0 of await db.all(q + ' ORDER BY x.periodo DESC, x.id', A.gid(e))) {
      const x = { ...x0, banco_id: await A.bancoEnLibro(e.id, x0.banco_id) };
      if (x.banco_id) out.push(x);
    }
    return json(out);
  }, 'api_extractos');

  app.get('/api/extracto', async (c) => {
    const u = await A.login(c);
    const e = await A.empresaActual(c);
    const bid = parseInt(c.args.get('banco_id') || '0', 10) || 0;
    await A.bancoDe(e.id, bid);
    const p = periodoOk(c.args.get('periodo'));
    const x = await A.extracto(bid, p, u.role === 'instructor');
    if (!x || (u.role !== 'instructor' && !x.publicado)) return json(null);
    return json(x);
  }, 'api_extracto');

  app.put('/api/extracto', async (c) => {
    await A.instructor(c);
    const e = await A.empresaActual(c);
    const d = await c.json<Row>();
    let bid = Math.trunc(Number(d.banco_id || 0)) || 0;
    await A.bancoDe(e.id, bid);
    const p = periodoOk(d.periodo);
    const filas: Row[] = [];
    for (const f of Array.isArray(d.filas) ? d.filas : []) {
      const deb = pesos(f.deb), cred = pesos(f.cred);
      if (!deb && !cred) continue;
      let fid = String(f.id || '');
      if (!/^x[0-9a-z]+$/.test(fid)) fid = 'x' + randomBytes(4).toString('hex');
      filas.push({ id: fid, fecha: String(f.fecha || '').slice(0, 10), desc: String(f.desc || '').trim(), deb, cred, error: !!f.error });
    }
    filas.sort((a, b) => (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : 0));
    bid = await A.bancoExt(bid);
    const eidX = (await db.get('SELECT empresa_id FROM bancos WHERE id=?', bid))!.empresa_id;
    await db.run(`INSERT INTO extractos(empresa_id,banco_id,periodo,saldo_inicial,filas,publicado,actualizado) VALUES(?,?,?,?,?,?,?)
      ON CONFLICT(banco_id,periodo) DO UPDATE SET saldo_inicial=excluded.saldo_inicial, filas=excluded.filas, publicado=excluded.publicado, actualizado=excluded.actualizado`,
    eidX, bid, p, pesos(d.saldo_inicial), pyDumps(filas), d.publicado ? 1 : 0, ahora());
    return { ok: true };
  }, 'api_guardar_extracto');

  app.delete('/api/extracto', async (c) => {
    await A.instructor(c);
    const e = await A.empresaActual(c);
    const bid = parseInt(c.args.get('banco_id') || '0', 10) || 0;
    await A.bancoDe(e.id, bid);
    await db.run('DELETE FROM extractos WHERE banco_id=? AND periodo=?', await A.bancoExt(bid), periodoOk(c.args.get('periodo')));
    return { ok: true };
  }, 'api_borrar_extracto');

  app.get('/api/extracto/sugerir', async (c) => {
    await A.instructor(c);
    const e = await A.empresaActual(c);
    const bid = parseInt(c.args.get('banco_id') || '0', 10) || 0;
    await A.bancoDe(e.id, bid);
    const p = periodoOk(c.args.get('periodo'));
    const filas = [];
    for (const r of await libroBanco(bid, p)) {
      if (r.ext_ref) continue; // ajustes de conciliación: el banco ya los tiene
      const doc: string = r.doc;
      let desc: string;
      if (r.cred > 0 && doc.toUpperCase().startsWith('CH')) desc = `Cheque pagado No. ${doc.split('·')[0].replace(/[^0-9]/g, '') || doc}`;
      else if (r.cred > 0) desc = `Transferencia enviada - ${r.det}`;
      else if (doc.includes('CONS')) desc = 'Consignación en efectivo';
      else desc = `Abono recibido - ${r.det}`;
      filas.push({ id: 'x' + randomBytes(4).toString('hex'), fecha: !r.prev ? r.fecha : p + '-02', desc: desc.slice(0, 80), deb: r.cred, cred: r.deb });
    }
    return { filas, saldo_inicial: await saldoInicialExtracto(bid, p) };
  }, 'api_sugerir_extracto');

  app.get('/api/conciliacion', async (c) => {
    const u = await A.login(c);
    const e = await A.empresaActual(c);
    const bid = parseInt(c.args.get('banco_id') || '0', 10) || 0;
    const b = await A.bancoDe(e.id, bid);
    const p = periodoOk(c.args.get('periodo'));
    const res = await vistaConciliacion(c, e, bid, p, u);
    if (u.role !== 'instructor' && !res.extracto_publicado) {
      res.ext = [];
      res.ext_ini = res.saldo_extracto = 0;
    }
    res.banco = b;
    return json(res);
  }, 'api_conciliacion');

  async function guardarDatos(c: Ctx, eid: number, bid: number, p: string, datos: Row, estado: string | null = null) {
    await db.run(`INSERT INTO conciliaciones(empresa_id,banco_id,periodo,datos,estado,usuario_id,actualizado) VALUES(?,?,?,?,COALESCE(?,'abierta'),?,?)
      ON CONFLICT(banco_id,periodo) DO UPDATE SET datos=excluded.datos, estado=COALESCE(?, conciliaciones.estado), usuario_id=excluded.usuario_id, actualizado=excluded.actualizado`,
    eid, bid, p, pyDumpsAscii(datos), estado, A.yo(c).id, ahora(), estado);
  }

  async function abrir(c: Ctx, d: Row) {
    const e = await A.empresaActual(c);
    A.exige(c, 'conciliacion');
    const bid = Math.trunc(Number(d.banco_id || 0)) || 0;
    const b = await A.bancoDe(e.id, bid);
    const p = periodoOk(d.periodo);
    const x = await A.extracto(bid, p);
    const u = A.yo(c);
    if (!x || (u.role !== 'instructor' && !x.publicado)) abort(400, 'El extracto de este mes todavía no está publicado');
    const [datos, fila] = await conciliacionDatos(bid, p);
    if (fila && fila.estado === 'cerrada' && u.role !== 'instructor' && !A.corrigiendo(c)) abort(400, 'Esta conciliación ya está cerrada');
    return { e, b, bid, p, datos };
  }

  app.put('/api/conciliacion', async (c) => {
    const u = await A.login(c);
    const d = await c.json<Row>();
    const { e, bid, p, datos } = await abrir(c, d);
    const mio = datosDe(datos, A.trabajador(c, e));
    if ('ok_libro' in d) {
      mio.ok_libro = (d.ok_libro || []).map((i: unknown) => Math.trunc(Number(i)));
      mio.ok_ext = (d.ok_ext || []).map((i: unknown) => String(i));
    }
    if ('clase' in d) mio.clase = Object.fromEntries(Object.entries(d.clase || {}).filter(([, v]) => v).map(([k, v]) => [String(k), String(v).slice(0, 20)]));
    if ('estado_val' in d) mio.estado_val = Object.fromEntries(Object.entries(d.estado_val || {}).filter(([k]) => CAMPOS_ESTADO.includes(k)).map(([k, v]) => [k, !vacio(v) ? pesos(v) : '']));
    if ('asiento' in d) {
      mio.asiento = ((d.asiento || []) as Row[]).map((l) => ({ cuenta: String(l.cuenta || '').slice(0, 20), concepto: String(l.concepto || '').slice(0, 80), debito: pesos(l.debito), credito: pesos(l.credito) })).slice(0, 30);
    }
    if ('verif_val' in d) mio.verif_val = !vacio(d.verif_val) ? pesos(d.verif_val) : '';
    const estado = ['abierta', 'cerrada'].includes(d.estado) ? d.estado : null;
    if (estado === 'cerrada' && u.role !== 'instructor' && !PASOS_CONC.every((k) => ((mio.pasos || {})[k] || {}).ok)) return error('Para cerrar, termine primero los 5 pasos');
    await guardarDatos(c, e.id, bid, p, datos, estado);
    return { ok: true };
  }, 'api_guardar_conciliacion');

  app.post('/api/conciliacion/revisar', async (c) => {
    await A.login(c);
    const d = await c.json<Row>();
    const paso = d.paso;
    if (!PASOS_CONC.includes(paso)) abort(400, 'Paso desconocido');
    const { e, b, bid, p } = await abrir(c, d);
    const { x, datos, libro, ext, libroIni } = await baseConciliacion(bid, p);
    const sol = await A.solucion(libro, ext, libroIni, x!.saldo_inicial);
    const ids = new Set(libro.map((r) => r.id as number));
    const mio = datosDe(datos, A.trabajador(c, e));
    if (!mio.pasos) mio.pasos = {};
    const pasos = mio.pasos;
    // los pasos anteriores deben seguir bien
    for (const prev of PASOS_CONC.slice(0, PASOS_CONC.indexOf(paso))) {
      if (prev === 'verificar') continue;
      if (!A.revisarPaso(prev, mio, sol, b, ids)[0]) {
        if (!pasos[prev]) pasos[prev] = {};
        pasos[prev].ok = false;
        await guardarDatos(c, e.id, bid, p, datos);
        return { ok: false, paso_pendiente: prev, detalle: {} };
      }
    }
    if (paso === 'verificar' && !(datos.nb_docs && datos.nb_docs.length) && sol.notas.length) return error('Primero registren el asiento de ajuste en los libros');
    const [ok, det] = A.revisarPaso(paso, mio, sol, b, ids);
    if (ok && paso === 'punteo') datos.ok_libro_ref = [...sol.ok_libro].sort((a, z) => a - z);
    if (!pasos[paso]) pasos[paso] = {};
    const st = pasos[paso];
    st.intentos = Math.trunc(Number(st.intentos || 0)) + 1;
    st.ok = ok;
    if (ok && paso === 'asiento' && det.sin_notas && !pasos.verificar) pasos.verificar = {};
    await guardarDatos(c, e.id, bid, p, datos);
    return { ok, detalle: det, intentos: st.intentos };
  }, 'api_revisar_conciliacion');

  app.post('/api/conciliacion/registrar', async (c) => {
    const u = await A.login(c);
    const d = await c.json<Row>();
    const { e, b, bid, p, datos } = await abrir(c, d);
    if (datos.nb_docs && datos.nb_docs.length) return error(`El asiento de ajuste de este mes ya está registrado en su libro (${datos.nb_numero ?? 'None'})`);
    const mio = datosDe(datos, A.trabajador(c, e));
    if (!(((mio.pasos || {}).asiento || {}).ok)) return error('Primero revisen el asiento y corríjanlo hasta que esté bien');
    const lineas: Row[] = [];
    for (const l of mio.asiento || []) {
      let cta = l.cuenta, bancoId: number | null = null;
      if (cta.startsWith('banco:')) [cta, bancoId] = [b.cuenta, bid];
      else if (!(await A.asegurarCuenta(e.id, cta))) return error(`La cuenta ${cta} no está en el plan de cuentas`);
      lineas.push({ cuenta: cta, banco_id: bancoId, concepto: l.concepto || 'Ajuste de conciliación', debito: l.debito, credito: l.credito });
    }
    const [did, numero] = await A.crearDocumento(c, e.id, 'NB', finDeMes(p), lineas, u.id, { banco_id: bid, total: lineas.reduce((s, l) => s + l.debito, 0) },
      `Ajustes de la conciliación de ${b.nombre} · ${p}`, `Conciliación ${p}`);
    datos.nb_docs = [did];
    datos.nb_numero = numero;
    const nuevos = (await db.all('SELECT id FROM asientos WHERE documento_id=? AND banco_id=? ORDER BY id', did, bid)).map((r) => r.id as number);
    datos.ok_libro_ref = [...new Set([...(datos.ok_libro_ref || []), ...nuevos])].sort((a, z) => a - z);
    await guardarDatos(c, e.id, bid, p, datos);
    return { ok: true, numero };
  }, 'api_registrar_asiento');

  app.post('/api/conciliacion/reiniciar', async (c) => {
    await A.instructor(c);
    let e = await A.empresaActual(c);
    const d = await c.json<Row>();
    let bid: number | null = Math.trunc(Number(d.banco_id || 0)) || 0;
    await A.bancoDe(e.id, bid);
    const p = periodoOk(d.periodo);
    if (d.usuario_id) { // el trabajo de ese integrante en SU libro (y la nota bancaria que haya registrado)
      const lid = await A.libroDe(A.gid(e), Math.trunc(Number(d.usuario_id)), false);
      if (lid) [e, bid] = [{ id: lid }, await A.bancoEnLibro(lid, await A.bancoExt(bid!))];
      if (!lid || !bid) return { ok: true };
    }
    const [datos] = await conciliacionDatos(bid!, p);
    for (const did of datos.nb_docs || []) await db.run("UPDATE documentos SET estado='anulado' WHERE id=? AND empresa_id=?", did, e.id);
    await db.run('DELETE FROM conciliaciones WHERE banco_id=? AND periodo=?', bid, p);
    return { ok: true };
  }, 'api_reiniciar_conciliacion');

  Object.assign(A, {
    saldoInicialExtracto, extracto, marcadosAnteriores, libroBanco, conciliacionDatos, baseConciliacion, solucion, revisarPaso, avanceGrupo,
    vistaConciliacion, guardarDatos, abrir, periodoOk, periodoAnterior, finPeriodo, datosDe,
  });
}

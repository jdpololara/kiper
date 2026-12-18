/**
 * conciliacion_rev.py (v1.62): el instructor revisa y corrige las conciliaciones de los aprendices (lista de la ficha,
 * errores paso por paso, acciones), el aprendiz ve la observación del instructor, y «¿por qué hay diferencia en el
 * arqueo?». No crea tablas: guarda en el JSON de conciliaciones.datos.
 */
import { db, intentar, type Row } from '@/lib/server/db';
import { pyDumps, pyRound } from '@/lib/server/py';
import { abort, error, json, type Ctx } from '@/lib/server/taller-app';
import { ahora, json as jl, miles, num, type Activos } from './base';
import { asegurarCuenta } from './documentos';
import { DENOMINACIONES } from './pos';
import { PASOS_CONC as PASOS, datosDe, periodoOk } from './bancos';
import { cuerpo, intONull, llamar } from './util';

const CAMPOS = ['saldo_extracto', 'transito', 'pendientes', 'errores', 'ajustado_extracto', 'saldo_libros', 'notas_credito', 'notas_debito', 'ajustado_libros'];
const EXPLICA_CLASE: Record<string, string> = {
  transito: 'Consignación en tránsito: la empresa ya la registró (entra en el libro) pero el banco todavía no la muestra. Se SUMA al saldo del extracto.',
  pendiente: 'Cheque o pago pendiente de cobro: la empresa ya lo registró como salida pero el banco todavía no lo ha pagado. Se RESTA del saldo del extracto.',
  nd: 'Nota débito: el banco cobró algo (comisión, cuota de manejo, GMF 4x1000, chequera…) que la empresa no ha registrado. Se RESTA del saldo de libros y se registra con un asiento (crédito al banco).',
  nc: 'Nota crédito: el banco abonó algo (intereses, una transferencia o consignación directa de un cliente) que la empresa no ha registrado. Se SUMA al saldo de libros y se registra con un asiento (débito al banco).',
  error: 'Error del banco: el banco se equivocó (por ejemplo cobró un cheque que no es de la empresa). No se registra en libros: se le pide al banco que lo corrija.',
};
const NOMBRE_CLASE: Record<string, string> = { transito: 'Consignación en tránsito', pendiente: 'Cheque o pago pendiente de cobro', nd: 'Nota débito no registrada',
  nc: 'Nota crédito no registrada', error: 'Error del banco', '': '(sin clasificar)' };
const EXPLICA_CAMPO: Record<string, [string, string]> = {
  saldo_extracto: ['Saldo según extracto', 'Saldo final del extracto: saldo anterior + créditos − débitos del banco.'],
  transito: ['(+) Consignaciones en tránsito', 'Suma de las consignaciones que están en el libro y no en el extracto.'],
  pendientes: ['(−) Cheques y pagos pendientes', 'Suma de los cheques o pagos que están en el libro y el banco no ha pagado.'],
  errores: ['(±) Errores del banco', 'Suma de los errores del banco. Si el banco cobró de más se escribe positivo (se devuelve al saldo); si abonó de más, negativo.'],
  ajustado_extracto: ['= Saldo ajustado (extracto)', 'Saldo extracto + tránsito − pendientes ± errores.'],
  saldo_libros: ['Saldo según libros', 'Saldo del libro de bancos al final del mes, ANTES de registrar los ajustes.'],
  notas_credito: ['(+) Notas crédito no registradas', 'Suma de los abonos del banco que la empresa no había registrado.'],
  notas_debito: ['(−) Notas débito no registradas', 'Suma de los cobros del banco que la empresa no había registrado.'],
  ajustado_libros: ['= Saldo ajustado (libros)', 'Saldo libros + notas crédito − notas débito. Debe dar igual al ajustado del extracto.'],
};
const NOMBRE_PASO: Record<string, string> = { punteo: '1. Punteo', clasificar: '2. Partidas conciliatorias', estado: '3. Estado de conciliación',
  asiento: '4. Asiento de ajuste', verificar: '5. Verificación' };
const ordinal = (f: string) => Math.floor(Date.parse(String(f).slice(0, 10) + 'T00:00:00Z') / 86400000);
const vacio = (v: unknown) => v === null || v === undefined || v === '';

export function rutasConciliacionRev(A: Activos) {
  const { app } = A;
  const err = (msg: string, code = 400) => error(msg, code);
  const J = (s: unknown, d: unknown) => (s ? jl(s as string, d) : d);
  async function nombreU(uid: unknown) {
    const r = uid ? await db.get('SELECT nombre, username FROM users WHERE id=?', uid) : null;
    return r ? r.nombre || r.username : '?';
  }
  async function libro(lid: number) {
    const e = await db.get('SELECT * FROM empresas WHERE id=?', lid);
    if (!e) abort(404, 'Libro no encontrado');
    return { ...e } as Row;
  }
  async function bancoLibro(lid: number, bid: number) {
    const b = await db.get('SELECT * FROM bancos WHERE id=? AND empresa_id=?', bid, lid);
    if (!b) abort(404, 'Esa cuenta bancaria no está en ese libro');
    return { ...b } as Row;
  }
  async function nombreLibro(e: Row) {
    if (e.ejercicio_id) {
      const x = await db.get('SELECT titulo FROM ejercicios WHERE id=?', e.ejercicio_id);
      return 'Práctica «' + (x ? x.titulo : '?') + '»';
    }
    return 'Taller general';
  }
  /** Mismo punteo que la solución, pero recordando qué línea va con cuál. */
  function pares(libroF: Row[], ext: Row[]) {
    const usados = new Set<string>(), par = new Map<number, string>();
    for (const l of [...libroF].sort((a, b) => (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : 0))) {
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
    return par;
  }
  /** Todo lo de una conciliación de un libro: datos guardados, trabajo del dueño y la solución. */
  async function cargar(lid: number, bid: number, periodo0: unknown) {
    const e = await libro(lid);
    const b = await bancoLibro(lid, bid);
    const periodo = periodoOk(periodo0);
    const base = await A.baseConciliacion(bid, periodo);
    if (!base.x) abort(400, 'No hay extracto de ese mes para esa cuenta');
    const sol = A.solucion(base.libro, base.ext, base.libroIni, base.x.saldo_inicial);
    const uid = e.dueno_id ?? null;
    const mio = uid ? ((base.datos.u || {})[String(uid)] || {}) : {};
    return { e, b, periodo, x: base.x, datos: base.datos as Row, fila: base.fila as Row | null, libroF: base.libro as Row[], ext: base.ext as Row[], libroIni: base.libroIni as number, sol, uid, mio: mio as Row };
  }
  function malosPorPaso(mio: Row, sol: Row, b: Row, libroF: Row[]) {
    const ids = new Set(libroF.map((r) => r.id));
    const out: Row = {};
    for (const k of PASOS) {
      let ok = false, det: Row = {};
      try {
        [ok, det] = A.revisarPaso(k, mio, sol, b, ids);
      } catch {
        ok = false;
        det = {};
      }
      let n = det.malos ?? null;
      if (n === null && k === 'estado') n = Object.values(det.campos || {}).filter((v) => !v).length;
      if (n === null && k === 'asiento') n = (det.msgs || []).length;
      if (n === null) n = ok ? 0 : 1;
      out[k] = { ok_ahora: !!ok, malos: Math.trunc(Number(n)) };
    }
    return out;
  }
  const estadoPasos = (pasos: Row, conMalos: Row | null) => Object.fromEntries(PASOS.map((k) => [k, {
    ok: !!(pasos[k] || {}).ok, intentos: Math.trunc(Number((pasos[k] || {}).intentos || 0)), por_instr: !!(pasos[k] || {}).por_instr,
    ...(conMalos ? { malos: conMalos[k].malos } : {}),
  }]));

  // ------------------------------------------------------------ lista de toda la ficha
  app.get('/api/instructor/conc_rev', async (c) => {
    await A.instructor(c);
    const fid = intONull(c.args.get('ficha')) || (await A.fichaActual(c));
    const out: Row[] = [];
    for (const gp of await db.all('SELECT id, nombre FROM empresas WHERE grupo_id IS NULL AND ficha_id=? ORDER BY nombre, id', fid)) {
      const libros = await db.all(`SELECT e.id, e.dueno_id, e.ejercicio_id, u.nombre, u.username, x.titulo FROM empresas e JOIN users u ON u.id=e.dueno_id
        LEFT JOIN ejercicios x ON x.id=e.ejercicio_id WHERE e.grupo_id=? AND u.role='aprendiz' ORDER BY u.nombre, e.id`, gp.id);
      for (const L of libros) {
        for (const b of await db.all('SELECT * FROM bancos WHERE empresa_id=? ORDER BY id', L.id)) {
          const pb = await A.bancoExt(b.id);
          for (const xt of await db.all('SELECT periodo FROM extractos WHERE banco_id=? AND publicado=1 ORDER BY periodo', pb)) {
            const r = await intentar(async () => {
              const k = await cargar(L.id, b.id, xt.periodo);
              return { ...k, mal: malosPorPaso(k.mio, k.sol, k.b, k.libroF) };
            }, null);
            if (!r) continue;
            const pasos = r.mio.pasos || {};
            const obs = r.datos.obs_instr || {};
            out.push({
              grupo: gp.nombre, grupo_id: gp.id, libro_id: L.id, libro: L.ejercicio_id ? 'Práctica «' + (L.titulo || '?') + '»' : 'Taller general',
              ejercicio_id: L.ejercicio_id, aprendiz: L.nombre || L.username, usuario_id: L.dueno_id, banco_id: b.id, banco: b.nombre, periodo: xt.periodo,
              estado: r.fila ? r.fila.estado : !Object.keys(r.mio).length ? 'sin_empezar' : 'abierta',
              empezo: !!Object.keys(r.mio).length, nb_numero: r.datos.nb_numero ?? null, obs: obs.texto ?? null,
              pasos: Object.fromEntries(PASOS.map((k) => [k, { ok: !!(pasos[k] || {}).ok, intentos: Math.trunc(Number((pasos[k] || {}).intentos || 0)),
                por_instr: !!(pasos[k] || {}).por_instr, malos: r.mal[k].malos }])),
              hechos: PASOS.filter((k) => (pasos[k] || {}).ok).length,
            });
          }
        }
      }
    }
    const fichas = await db.all('SELECT id, nombre FROM fichas ORDER BY id');
    return json({ filas: out, ficha: fid, fichas, pasos: PASOS.map((k) => [k, NOMBRE_PASO[k]]) });
  }, 'conc_rev_lista');

  // ------------------------------------------------------------ errores paso por paso
  app.get('/api/instructor/conc_rev/detalle', async (c) => {
    await A.instructor(c);
    const lid = intONull(c.args.get('libro'))!, bid = intONull(c.args.get('banco_id'))!;
    const { e, b, periodo: per, datos, fila, libroF, ext, libroIni, sol, uid, mio } = await cargar(lid, bid, c.args.get('periodo'));
    const par = pares(libroF, ext);
    const inv = new Map([...par].map(([k, v]) => [v, k]));
    const L = new Map(libroF.map((r) => [r.id, r]));
    const E = new Map(ext.map((r) => [r.id, r]));
    const ml = new Set(((mio.ok_libro || []) as number[]).filter((x) => L.has(x)));
    const me = new Set((mio.ok_ext || []) as string[]);
    const pasos = mio.pasos || {};
    const txtL = (r: Row) => `${r.fecha.slice(5)} · ${r.doc} · ${r.det}`;
    const txtE = (r: Row) => `${(r.fecha || '').slice(5)} · ${r.desc}`;
    // 1. punteo
    const punteo: Row[] = [];
    for (const r of libroF) {
      const debe = sol.ok_libro.has(r.id), marco = ml.has(r.id);
      if (debe === marco) continue;
      let exp: string;
      if (debe) {
        const o = E.get(par.get(r.id)!);
        exp = 'Debía marcarse: aparece en el extracto como «' + (o ? txtE(o) : '?') + '» por el mismo valor.';
      } else {
        exp = 'Lo marcó, pero en el extracto no hay un movimiento por ese valor en sentido contrario (o ya se usó con otra línea). ' +
          'Queda sin marcar: es ' + (r.deb ? 'una consignación en tránsito' : 'un cheque o pago pendiente de cobro') +
          '. Si el banco sí lo muestra pero por otro valor, el documento quedó mal registrado: corríjalo.';
      }
      punteo.push({ lado: 'Libro', fecha: r.fecha, detalle: `${r.doc} · ${r.det}`, valor: r.deb || r.cred, sentido: r.deb ? 'entra' : 'sale', 'marcó': marco, 'debía': debe, explica: exp });
    }
    for (const r of ext) {
      const debe = sol.ok_ext.has(r.id), marco = me.has(r.id);
      if (debe === marco) continue;
      let exp: string;
      if (debe) {
        const o = L.get(inv.get(r.id)!);
        exp = 'Debía marcarse: está en el libro como «' + (o ? txtL(o) : '?') + '» por el mismo valor.';
      } else if (r.error) exp = 'Lo marcó, pero es un ERROR del banco: no tiene pareja en el libro. Queda sin marcar y se clasifica como error del banco.';
      else {
        exp = 'Lo marcó, pero no está en el libro de la empresa. Queda sin marcar: es una ' +
          (r.deb ? 'nota débito (el banco cobró y la empresa no lo registró).' : 'nota crédito (el banco abonó y la empresa no lo registró).');
      }
      punteo.push({ lado: 'Extracto', fecha: r.fecha, detalle: r.desc, valor: r.deb || r.cred, sentido: r.deb ? 'débito' : 'crédito', 'marcó': marco, 'debía': debe, explica: exp });
    }
    // 2. clasificar
    const cl = mio.clase || {};
    const clasif: Row[] = [];
    for (const [k, v] of Object.entries(sol.clase as Row)) {
      const r = k[0] === 'l' && /^\d+$/.test(k.slice(1)) ? L.get(parseInt(k.slice(1), 10)) : E.get(k.slice(1));
      if (!r) continue;
      const puso = cl[k] ?? '';
      clasif.push({ lado: k[0] === 'l' ? 'Libro' : 'Extracto', fecha: r.fecha ?? null, detalle: k[0] === 'l' ? `${r.doc} · ${r.det}` : r.desc, valor: r.deb || r.cred,
        puso: NOMBRE_CLASE[puso] ?? puso, correcta: NOMBRE_CLASE[v] ?? v, bien: puso === v, explica: EXPLICA_CLASE[v] ?? '' });
    }
    // 3. estado
    const val = mio.estado_val || {};
    const estado = CAMPOS.map((k) => {
      const puso = val[k] ?? null;
      return { campo: k, nombre: EXPLICA_CAMPO[k][0], puso, correcto: sol.estado[k], bien: !vacio(puso) && pyRound(num(puso)) === pyRound(sol.estado[k]), explica: EXPLICA_CAMPO[k][1] };
    });
    // 4. asiento
    const [okA, detA] = A.revisarPaso('asiento', mio, sol, b, new Set(L.keys()));
    const lineas: Row[] = [];
    for (const l of (mio.asiento || []) as Row[]) {
      if (!(num(l.debito) || num(l.credito))) continue;
      const ct = String(l.cuenta || '');
      let nom = ct.startsWith('banco:') ? `${b.cuenta} ${b.nombre}` : ct;
      if (ct && !ct.startsWith('banco:')) {
        const r = await db.get('SELECT nombre FROM cuentas WHERE empresa_id=? AND codigo=?', lid, ct);
        if (r) nom = `${ct} ${r.nombre}`;
      }
      lineas.push({ cuenta: nom, concepto: l.concepto ?? null, debito: num(l.debito), credito: num(l.credito) });
    }
    // 5. verificar
    const todo = await A.libroBanco(bid, per);
    const saldoHoy = libroIni + (todo as Row[]).filter((r) => !r.prev).reduce((s, r) => s + r.deb - r.cred, 0);
    const nb = (datos.nb_docs || [null])[0];
    return json({
      libro_id: lid, libro: await nombreLibro(e), empresa: e.nombre, grupo_id: e.grupo_id || e.id, ejercicio_id: e.ejercicio_id ?? null,
      aprendiz: await nombreU(uid), usuario_id: uid, banco_id: bid, banco: b.nombre, periodo: per,
      estado: fila ? fila.estado : 'abierta', empezo: !!Object.keys(mio).length, actualizado: fila ? fila.actualizado : null,
      pasos: estadoPasos(pasos, null), nombres_pasos: PASOS.map((k) => [k, NOMBRE_PASO[k]]),
      punteo, clasificar: clasif, estado_c: estado,
      asiento: { lineas, bien: okA, msgs: detA.msgs || [], sin_notas: !!detA.sin_notas, notas: (sol.notas as Row[]).map((n) => ({ desc: n.desc, deb: n.deb, cred: n.cred })),
        propuesta: propuestaAsiento(sol, b), nd: sol.nd, nc: sol.nc },
      verificar: { puso: mio.verif_val ?? null, correcto: sol.estado.ajustado_libros, saldo_hoy: saldoHoy,
        bien: !vacio(mio.verif_val) && pyRound(num(mio.verif_val)) === pyRound(sol.estado.ajustado_libros) },
      nb_numero: datos.nb_numero ?? null, nb_doc: nb, obs: datos.obs_instr ?? null, historial: datos.hist_instr || [],
    });
  }, 'conc_rev_detalle');

  /** Asiento sugerido para las notas del banco. */
  function propuestaAsiento(sol: Row, b: Row) {
    const out: Row[] = [];
    for (const n of sol.notas as Row[]) {
      const d = String(n.desc || '').toLowerCase();
      if (n.cuenta_contra) { // corrección de un error de la empresa (error_empresa.py)
        const bco = { cuenta: `banco:${b.id}`, concepto: n.desc, debito: pyRound(n.cred), credito: pyRound(n.deb) };
        const otra = { cuenta: n.cuenta_contra, concepto: n.desc, debito: pyRound(n.deb), credito: pyRound(n.cred) };
        out.push(...(n.deb ? [otra, bco] : [bco, otra]));
      } else if (n.deb) {
        const cta = /gmf|4 ?x ?1[.,]?000|gravamen/.test(d) ? '511595' : /comisi/.test(d) ? '530515' : '530505';
        out.push({ cuenta: cta, concepto: n.desc, debito: pyRound(n.deb), credito: 0 }, { cuenta: `banco:${b.id}`, concepto: n.desc, debito: 0, credito: pyRound(n.deb) });
      } else {
        const cta = /inter/.test(d) ? '421005' : /transfer|abono|consign|recib/.test(d) ? '130505' : '425050';
        out.push({ cuenta: `banco:${b.id}`, concepto: n.desc, debito: pyRound(n.cred), credito: 0 }, { cuenta: cta, concepto: n.desc, debito: 0, credito: pyRound(n.cred) });
      }
    }
    return out;
  }

  // ------------------------------------------------------------ acciones del instructor
  async function hist(c: Ctx, datos: Row, texto: string) {
    if (!Array.isArray(datos.hist_instr)) datos.hist_instr = [];
    const h = datos.hist_instr as Row[];
    h.push({ fecha: ahora(), por: await nombreU(A.yo(c).id), texto });
    if (h.length > 40) h.splice(0, h.length - 40);
  }
  /** Deja la conciliación en «Por corregir» del aprendiz (misma tabla que las demás devoluciones). */
  async function devolver(c: Ctx, lid: number, uid: number, titulo: string, obs: string) {
    const quien = await nombreU(A.yo(c).id);
    const h = pyDumps([{ fecha: ahora(), quien, accion: 'devuelto', texto: obs }]);
    const previa = await db.get(`SELECT id, historial FROM devoluciones WHERE usuario_id=? AND libro_id=? AND documento_id IS NULL AND titulo=?
      AND estado IN ('por_corregir','corregido') ORDER BY id`, uid, lid, titulo);
    if (previa) {
      const hh = J(previa.historial, []) as Row[];
      hh.push({ fecha: ahora(), quien, accion: 'devuelto', texto: obs });
      await db.run("UPDATE devoluciones SET observacion=?, estado='por_corregir', historial=?, actualizada=? WHERE id=?", obs, pyDumps(hh), ahora(), previa.id);
    } else {
      await db.run(`INSERT INTO devoluciones(usuario_id, libro_id, documento_id, titulo, observacion, estado, historial, instructor_id, creada, actualizada)
        VALUES(?,?,NULL,?,?,'por_corregir',?,?,?,?)`, uid, lid, titulo, obs, h, A.yo(c).id, ahora(), ahora());
    }
  }
  async function borrarNb(lid: number, datos: Row) {
    for (const did of datos.nb_docs || []) {
      const ids = (await db.all('SELECT id FROM asientos WHERE documento_id=? ORDER BY id', did)).map((r) => r.id);
      await db.run('DELETE FROM asientos WHERE documento_id=?', did);
      await db.run('DELETE FROM documentos WHERE id=? AND empresa_id=?', did, lid);
      datos.ok_libro_ref = ((datos.ok_libro_ref || []) as number[]).filter((i) => !ids.includes(i));
    }
    delete datos.nb_docs;
    delete datos.nb_numero;
  }
  const ordenNum = (xs: Iterable<number>) => [...new Set(xs)].sort((a, b) => a - b);
  const ordenTxt = (xs: Iterable<string>) => [...new Set(xs)].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

  app.post('/api/instructor/conc_rev/accion', async (c) => {
    await A.instructor(c);
    const d = await c.json<Row>();
    const lid = intONull(d.libro || 0) ?? 0, bid = intONull(d.banco_id || 0) ?? 0;
    const acc = d.accion, paso = d.paso ?? null;
    const obs = String(d.obs || '').trim().slice(0, 1500);
    const { b, periodo: per, datos, libroF, sol, uid } = await cargar(lid, bid, d.periodo);
    if (!uid) return err('Ese libro no tiene dueño');
    const mio = datosDe(datos, uid);
    if (!mio.pasos || typeof mio.pasos !== 'object') mio.pasos = {};
    const pasos = mio.pasos as Row;
    let estado: string | null = null;
    if (paso !== null && !PASOS.includes(paso)) return err('Paso desconocido');
    const titulo = `Conciliación ${b.nombre} · ${per}`;
    const st = (p: string) => {
      if (!pasos[p] || typeof pasos[p] !== 'object') pasos[p] = {};
      return pasos[p] as Row;
    };
    const ids = () => new Set(libroF.map((r) => r.id));
    if (acc === 'reabrir') {
      estado = 'abierta';
      if (obs) {
        datos.obs_instr = { texto: obs, fecha: ahora(), por: await nombreU(A.yo(c).id) };
        await devolver(c, lid, uid, titulo, obs);
      }
      await hist(c, datos, 'Reabrió la conciliación' + (obs ? ': ' + obs : ''));
    } else if (acc === 'cerrar') {
      estado = 'cerrada';
      await hist(c, datos, 'Cerró la conciliación');
    } else if (acc === 'observacion') {
      if (obs.length < 3) return err('Escriba la observación para el aprendiz');
      datos.obs_instr = { texto: obs, fecha: ahora(), por: await nombreU(A.yo(c).id) };
      if ('devolver' in d ? d.devolver : true) {
        await devolver(c, lid, uid, titulo, obs);
        estado = 'abierta';
      }
      await hist(c, datos, 'Observación al aprendiz: ' + obs);
    } else if (acc === 'quitar_obs') {
      delete datos.obs_instr;
      await hist(c, datos, 'Quitó la observación');
    } else if (acc === 'aprobar' || acc === 'desaprobar') {
      if (!paso) return err('Falta el paso');
      const s = st(paso);
      s.ok = acc === 'aprobar';
      s.por_instr = acc === 'aprobar';
      if (acc === 'aprobar' && paso === 'punteo') datos.ok_libro_ref = ordenNum([...(datos.ok_libro_ref || []), ...sol.ok_libro]);
      await hist(c, datos, (acc === 'aprobar' ? 'Dio por bueno' : 'Quitó el visto bueno de') + ' el paso ' + NOMBRE_PASO[paso]);
    } else if (acc === 'respuesta') {
      if (!paso) return err('Falta el paso');
      if (paso === 'punteo') {
        mio.ok_libro = ordenNum(sol.ok_libro);
        mio.ok_ext = ordenTxt(sol.ok_ext);
        datos.ok_libro_ref = ordenNum([...(datos.ok_libro_ref || []), ...sol.ok_libro]);
      } else if (paso === 'clasificar') mio.clase = { ...sol.clase };
      else if (paso === 'estado') mio.estado_val = Object.fromEntries(CAMPOS.map((k) => [k, pyRound(sol.estado[k])]));
      else if (paso === 'asiento') mio.asiento = propuestaAsiento(sol, b);
      else if (paso === 'verificar') mio.verif_val = pyRound(sol.estado.ajustado_libros);
      const [ok] = A.revisarPaso(paso, mio, sol, b, ids());
      const s = st(paso);
      s.ok = !!ok || (paso === 'asiento' && !sol.notas.length);
      s.por_instr = true;
      await hist(c, datos, 'Puso la respuesta correcta en el paso ' + NOMBRE_PASO[paso]);
    } else if (acc === 'quitar_nb') {
      if (!datos.nb_docs || !datos.nb_docs.length) return err('No hay asiento de ajuste registrado');
      const n = datos.nb_numero;
      await borrarNb(lid, datos);
      st('verificar').ok = false;
      estado = 'abierta';
      await hist(c, datos, `Eliminó el asiento de ajuste ${n} para que se registre de nuevo`);
    } else if (acc === 'registrar_nb') {
      if (datos.nb_docs && datos.nb_docs.length) return err(`Ya está registrado (${datos.nb_numero})`);
      const [ok, det] = A.revisarPaso('asiento', mio, sol, b, ids());
      if (!ok) return err('El asiento del paso 4 no está bien: ' + (det.msgs || []).join(' '));
      if (!sol.notas.length) return err('Este mes no hay notas del banco por registrar');
      const lineas: Row[] = [];
      for (const l of (mio.asiento || []) as Row[]) {
        if (!(num(l.debito) || num(l.credito))) continue;
        let cta = l.cuenta, bancoId: number | null = null;
        if (String(cta).startsWith('banco:')) [cta, bancoId] = [b.cuenta, bid];
        else if (!(await asegurarCuenta(lid, cta))) return err(`La cuenta ${cta} no está en el plan de cuentas`);
        lineas.push({ cuenta: cta, banco_id: bancoId, concepto: l.concepto || 'Ajuste de conciliación', debito: num(l.debito), credito: num(l.credito) });
      }
      const y = parseInt(per.slice(0, 4), 10), m = parseInt(per.slice(5, 7), 10);
      const fecha = `${per}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`;
      const [did, numero] = await A.crearDocumento(c, lid, 'NB', fecha, lineas, uid, { banco_id: bid, total: lineas.reduce((s, l) => s + l.debito, 0) },
        `Ajustes de la conciliación de ${b.nombre} · ${per}`, `Conciliación ${per}`);
      datos.nb_docs = [did];
      datos.nb_numero = numero;
      const nuevos = (await db.all('SELECT id FROM asientos WHERE documento_id=? AND banco_id=? ORDER BY id', did, bid)).map((r) => r.id);
      datos.ok_libro_ref = ordenNum([...(datos.ok_libro_ref || []), ...nuevos]);
      st('asiento').ok = true;
      await hist(c, datos, `Registró el asiento de ajuste ${numero}`);
    } else if (acc === 'reiniciar') {
      await borrarNb(lid, datos);
      await db.run('DELETE FROM conciliaciones WHERE banco_id=? AND periodo=?', bid, per);
      return { ok: true };
    } else return err('Acción desconocida');
    await A.guardarDatos(c, lid, bid, per, datos, estado);
    return { ok: true };
  }, 'conc_rev_accion');

  app.post('/api/instructor/conc_rev/abrir', async (c) => {
    const u = await A.instructor(c);
    const e = await libro(intONull((await c.json<Row>()).libro || 0) ?? 0);
    const grupo = e.grupo_id || e.id;
    delete c.sesion.practica;
    delete c.sesion.practica_ver;
    if (e.ejercicio_id) {
      c.sesion.empresa_id = grupo;
      c.sesion.practica = e.ejercicio_id;
      if (e.dueno_id && e.dueno_id !== u.id) c.sesion.practica_ver = e.dueno_id;
    } else c.sesion.empresa_id = e.id;
    const r = await db.get('SELECT ficha_id FROM empresas WHERE id=?', grupo);
    if (r && r.ficha_id) c.sesion.ficha_id = r.ficha_id;
    return { ok: true };
  }, 'conc_rev_abrir');

  // ------------------------------------------------------------ el aprendiz ve la observación del instructor
  app.reemplazar('api_conciliacion', (vf) => async (c) => {
    const resp = await llamar(vf, c);
    if (resp.status !== 200) return resp;
    const d = await cuerpo(resp);
    if (!d || typeof d !== 'object') return resp;
    const nuevo = await intentar(async () => {
      const bid = intONull(c.args.get('banco_id'));
      const [datos] = await A.conciliacionDatos(bid, c.args.get('periodo'));
      const emp = c.cache.get('emp') as Row | undefined;
      return { ...d, obs_instr: datos.obs_instr ?? null, libro_id: emp ? emp.id ?? null : null };
    }, null);
    return nuevo ? json(nuevo, resp.status) : resp;
  });

  // ------------------------------------------------------------ arqueos: ¿por qué hay diferencia?
  app.get('/api/instructor/arqueo_explica/<int:aid>', async (c) => {
    await A.instructor(c);
    const aid = Number(c.params.aid);
    const a0 = await db.get('SELECT * FROM pos_arqueos WHERE id=?', aid);
    if (!a0) abort(404, 'Arqueo no encontrado');
    const a: Row = { ...a0 };
    const acta = (J(a.acta, null) as Row | null) || {};
    const sis = (acta.sistema && Object.keys(acta.sistema).length ? acta.sistema : J(a.resumen, {})) || {};
    const t0 = await db.get('SELECT * FROM pos_turnos WHERE id=?', a.turno_id);
    const t: Row = t0 ? { ...t0 } : {};
    const esperado = num(a.esperado !== null && a.esperado !== undefined ? a.esperado : acta.esperado ?? null);
    const contado = num(a.contado !== null && a.contado !== undefined ? a.contado : acta.contado ?? null);
    const dif = contado - esperado;
    const base = num(sis.base !== null && sis.base !== undefined ? sis.base : t.base ?? null);
    const calc = ([
      ['Base (dinero con que abrió la caja)', base], ['(+) Ventas en efectivo', num(sis.efectivo)], ['(+) Redondeo', num(sis.redondeo)],
      ['(+) Ingresos de efectivo', num(sis.ingresos)], ['(−) Retiros de efectivo', -num(sis.retiros)], ['(−) Devoluciones en efectivo', -num(sis.dev_efectivo)],
    ] as [string, number][]).filter((x) => x[1] || x[0].startsWith('Base'));
    const denDe = (c0: unknown) => {
      let cc = (c0 || {}) as Row;
      if (cc && typeof cc === 'object' && 'den' in cc && cc.den && typeof cc.den === 'object' && !Array.isArray(cc.den)) cc = cc.den;
      const out: Record<string, number> = {};
      for (const [k, v] of Object.entries(cc || {})) if (DENOMINACIONES.includes(k) && num(v)) out[k] = Math.trunc(num(v));
      return out;
    };
    const o = (x: unknown) => (x && typeof x === 'object' && Object.keys(x).length ? x : null);
    const cc = denDe(o(acta.conteo_cajero) || J(a.conteo_cajero, {})), cs = denDe(o(acta.conteo_sup) || J(a.conteo_sup, {})), caj = denDe(o(acta.cajon) || J(a.cajon, {}));
    const hay = (m: Row) => Object.keys(m).length > 0;
    const filasDen: Row[] = [];
    for (const k of DENOMINACIONES) {
      const v = [cc[k] ?? 0, cs[k] ?? 0, caj[k] ?? 0];
      if (v.some(Boolean)) filasDen.push({ den: k, valor: parseInt(k.slice(1), 10), cajero: v[0], supervisor: v[1], caja: v[2], dif_cajero: v[0] !== v[2] && hay(caj), dif_sup: v[1] !== v[2] && hay(caj) && hay(cs) });
    }
    const suma = (m: Record<string, number>) => Object.entries(m).reduce((s, [k, n]) => s + parseInt(k.slice(1), 10) * n, 0);
    const trampas = await db.all('SELECT tipo, descripcion, creado FROM pos_trampas WHERE turno_id=? ORDER BY id', a.turno_id);
    const secretos = await db.all('SELECT den, n, nota, creado FROM pos_cajon_ajustes WHERE turno_id=? ORDER BY id', a.turno_id);
    const pistas: string[] = [];
    const ad = Math.abs(pyRound(dif));
    if (ad < 1) pistas.push('No hay diferencia: lo contado es igual a lo que debía haber.');
    else {
      pistas.push((dif < 0 ? 'FALTANTE' : 'SOBRANTE') + ` de $${miles(ad)}`.replace(/,/g, '.') + ': se contó ' + (dif < 0 ? 'menos' : 'más') + ' de lo que el sistema dice que debía haber.');
      if (hay(cc) && hay(caj) && suma(cc) !== suma(caj)) pistas.push('El conteo del cajero no coincide con la caja: puede ser un error al contar (revise la tabla de billetes y monedas).');
      if (hay(cs) && hay(caj) && suma(cs) === suma(caj) && suma(cc) !== suma(caj)) pistas.push('El supervisor contó igual que la caja: el error es del conteo del cajero.');
      if (hay(caj) && Math.abs(suma(caj) - esperado) >= 1) {
        pistas.push('La caja misma no tiene lo que debía haber: el dinero realmente falta o sobra (vueltas mal dadas, una venta mal registrada o una trampa del instructor).');
      }
      if (base && Math.abs(ad - base) < 1) pistas.push('La diferencia es igual a la BASE de apertura: puede que el cajero no haya contado la base, o la haya sacado de la caja.');
      if (ad % 9 === 0) pistas.push('La diferencia se divide exacto entre 9: puede ser de DÍGITOS INVERTIDOS al escribir un valor (por ejemplo 54.000 en vez de 45.000).');
      if (DENOMINACIONES.map((k) => parseInt(k.slice(1), 10)).includes(ad)) pistas.push('La diferencia es igual a un billete o moneda: puede ser un billete que no se contó, uno de más o un billete falso.');
      if (t.empresa_id) {
        const ventas = await db.all("SELECT numero, total, medio FROM documentos WHERE empresa_id=? AND turno_id=? AND estado='activo' AND tipo='POS' ORDER BY id", t.empresa_id, t.id);
        const igual = ventas.filter((v) => Math.abs(pyRound(num(v.total)) - ad) < 1);
        if (igual.length) pistas.push('La diferencia es igual a la venta ' + igual.map((v) => v.numero).join(', ') + ': revise si se registró dos veces, si el medio de pago está mal (efectivo/tarjeta) o si no se cobró.');
      }
    }
    for (const tr of trampas) pistas.push('Trampa del instructor en este turno: ' + (tr.descripcion || tr.tipo || ''));
    if (secretos.length) pistas.push(`Usted alteró la caja en secreto ${secretos.length} vez(ces) en este turno.`);
    return json({ id: aid, numero: a.acta_numero ?? null, tipo: a.tipo ?? null, estado: a.estado ?? null, calculo: calc, esperado, contado, diferencia: dif,
      conteo_cajero: hay(cc) ? suma(cc) : null, conteo_sup: hay(cs) ? suma(cs) : null, caja: hay(caj) ? suma(caj) : null,
      denominaciones: filasDen, trampas, secretos, pistas, cajero_id: a.cajero_id ?? null, libro_id: a.libro_id ?? null, turno_id: a.turno_id ?? null, turno_estado: t.estado ?? null });
  }, 'arqueo_explica');
}

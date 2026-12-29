/**
 * activos_app.py líneas 2520-3042: arqueo sorpresa del instructor, caja virtual (cajón de billetes del turno),
 * trampas del instructor (errores a propósito en el turno de un aprendiz), lista de turnos y categorías del POS.
 */
import { db, type Row } from '@/lib/server/db';
import { pyDumps, pyDumpsAscii, pyRound } from '@/lib/server/py';
import { abort, json, type Ctx } from '@/lib/server/taller-app';
import { ahora, hoy, json as jl, miles, num, pesos, type Activos } from './base';
import { cambioEnDen, DENOMINACIONES, limpiaDen, pagosDoc, sumaDen } from './pos';

const DEN_CAMBIO = DENOMINACIONES.filter((k) => k !== 'b1000');
const TRAMPAS: Record<string, string> = {
  duplicada: 'Venta digitada dos veces',
  tarjeta: 'Venta en efectivo registrada como tarjeta',
  digitos: 'Dígitos invertidos',
  falso: 'Billete falso en la caja',
};
const puntos = (x: number) => miles(x).replace(/,/g, '.');
const den = (k: string) => parseInt(k.slice(1), 10);

/** Saca un valor del cajón con lo que haya (de mayor a menor; si no alcanza exacto, cambia uno más grande). */
function quitarDeCajon(caj: Record<string, number>, valor: number) {
  let resto = pyRound(valor);
  for (const k of DENOMINACIONES) {
    const v = den(k);
    while (resto >= v && (caj[k] || 0) > 0) {
      caj[k]--;
      resto -= v;
    }
  }
  if (resto > 0) { // partir un billete más grande y devolver el cambio al cajón
    for (const k of [...DENOMINACIONES].reverse()) {
      const v = den(k);
      if ((caj[k] || 0) > 0 && v > resto) {
        caj[k]--;
        for (const [kk, nn] of Object.entries(cambioEnDen(v - resto)[0])) caj[kk] = (caj[kk] || 0) + nn;
        resto = 0;
        break;
      }
    }
  }
  return resto;
}
/** Si se dieron vueltas con monedas o billetes que no había, se «cambia» uno más grande (el total no cambia). */
function normalizarCajon(caj: Record<string, number>) {
  if ((caj.b1000 || 0) < 0) {
    caj.m1000 = (caj.m1000 || 0) + caj.b1000;
    caj.b1000 = 0;
  }
  for (let i = 0; i < 300; i++) {
    const neg = [...DEN_CAMBIO].reverse().filter((k) => (caj[k] || 0) < 0);
    if (!neg.length) break;
    const k = neg[0], v = den(k);
    const mayor = [...DENOMINACIONES].reverse().find((x) => den(x) > v && (caj[x] || 0) > 0);
    if (!mayor) break;
    caj[mayor]--;
    const resto = den(mayor);
    const n = Math.min(Math.floor(resto / v), 10);
    caj[k] = (caj[k] || 0) + n;
    for (const [kk, nn] of Object.entries(cambioEnDen(resto - n * v)[0])) caj[kk] = (caj[kk] || 0) + nn;
  }
  return caj;
}
/** 54.000 → 45.000: cambia de lugar las dos primeras cifras distintas. */
function invertir(v: number): number | null {
  const s = String(pyRound(v));
  if (s.length < 2) return null;
  for (let i = 0; i < s.length - 1; i++) {
    if (s[i] !== s[i + 1]) {
      const n = parseInt(s.slice(0, i) + s[i + 1] + s[i] + s.slice(i + 2), 10);
      return n !== v && n > 0 ? n : null;
    }
  }
  return null;
}

export function rutasCaja(A: Activos) {
  const { app } = A;

  const aprendicesEmpresa = async (eid: number) =>
    (await db.all("SELECT id, nombre, username, cargo FROM users WHERE empresa_id=? AND role='aprendiz' AND activo=1 ORDER BY nombre NULLS FIRST", eid)).map((r) => ({ ...r }));

  /** {libro_id: [plantilla, nombre de la práctica o null]} de todas las empresas de la ficha actual. */
  async function librosFicha(c: Ctx) {
    const out = new Map<number, [Row, string | null]>();
    for (const gp of await db.all('SELECT id, nombre FROM empresas WHERE grupo_id IS NULL AND ficha_id=? ORDER BY id', await A.fichaActual(c))) {
      out.set(gp.id, [{ ...gp }, null]);
      for (const l of await db.all('SELECT e.id, e.ejercicio_id, x.titulo FROM empresas e LEFT JOIN ejercicios x ON x.id=e.ejercicio_id WHERE e.grupo_id=? ORDER BY e.id', gp.id)) {
        out.set(l.id, [{ ...gp }, l.ejercicio_id ? l.titulo : null]);
      }
    }
    return out;
  }
  async function turnoInstr(c: Ctx, tid: number): Promise<[Row, [Row, string | null]]> {
    const t = await db.get('SELECT * FROM pos_turnos WHERE id=?', tid);
    if (!t) abort(404, 'Turno no encontrado');
    const L = await librosFicha(c);
    if (!L.has(t.empresa_id)) abort(404, 'Ese turno no es de esta ficha');
    return [{ ...t }, L.get(t.empresa_id)!];
  }
  async function nombreU(uid: number): Promise<[string, string]> {
    const u = await db.get('SELECT nombre, username, role FROM users WHERE id=?', uid);
    return [u ? u.nombre || u.username : '?', u ? u.role : ''];
  }

  /** Suma de lo que las trampas de un turno deben compensar en la caja virtual. */
  async function efectoTrampas(tid: number) {
    const out = { den: {} as Record<string, number>, sin_detalle: 0, retiros: 0, ingresos: 0, base: 0 };
    for (const r of await db.all('SELECT efecto FROM pos_trampas WHERE turno_id=? ORDER BY id', tid)) {
      const ef = (jl(r.efecto || '{}', {}) || {}) as Row;
      for (const [k, n] of Object.entries(ef.den || {})) out.den[k] = (out.den[k] || 0) + (n as number);
      for (const k of ['sin_detalle', 'retiros', 'ingresos', 'base'] as const) out[k] += ef[k] || 0;
    }
    return out;
  }

  async function cajonTurno(t: Row, res0: Row | null = null, conAjustes = true) {
    const res = res0 || (await A.resumenTurno(t));
    const ef = await efectoTrampas(t.id);
    const caj: Record<string, number> = Object.fromEntries(DENOMINACIONES.map((k) => [k, 0]));
    const baseBill = res.base_billetes || {};
    if (Object.keys(baseBill).length) for (const [k, n] of Object.entries(baseBill)) caj[k] = (caj[k] || 0) + Math.trunc(Number(n));
    else for (const [k, n] of Object.entries(cambioEnDen((t.base || 0) + ef.base)[0])) caj[k] += n;
    for (const [k, n] of Object.entries(res.entra)) caj[k] = (caj[k] || 0) + (n as number);
    for (const [k, n] of Object.entries(res.sale)) caj[k] = (caj[k] || 0) - (n as number);
    for (const [k, n] of Object.entries(cambioEnDen(Math.max(0, res.sin_detalle + ef.sin_detalle + res.ingresos + ef.ingresos))[0])) caj[k] += n;
    for (const [k, n] of Object.entries(ef.den)) caj[k] = (caj[k] || 0) + n;
    normalizarCajon(caj);
    quitarDeCajon(caj, res.retiros + ef.retiros + res.dev_efectivo);
    if (conAjustes) for (const a of await db.all('SELECT den, n FROM pos_cajon_ajustes WHERE turno_id=? ORDER BY id', t.id)) caj[a.den] = (caj[a.den] || 0) + a.n;
    normalizarCajon(caj);
    return Object.fromEntries(Object.entries(caj).map(([k, n]) => [k, Math.max(0, n)]));
  }

  // ================================================================ arqueo sorpresa del instructor
  app.get('/api/instructor/arqueo_caja', async (c) => {
    await A.instructor(c);
    const L = await librosFicha(c);
    const nArq = new Map((await db.all('SELECT turno_id, COUNT(*) n FROM pos_arqueos_instr GROUP BY turno_id')).map((r) => [r.turno_id, Number(r.n)]));
    const turnos = new Map<string, Row[]>();
    if (L.size) {
      const ids = [...L.keys()];
      for (const t0 of await db.all(`SELECT * FROM pos_turnos WHERE estado='abierto' AND empresa_id IN (${ids.map(() => '?').join(',')}) ORDER BY id`, ...ids)) {
        const t = { ...t0 };
        const res = await A.resumenTurno(t);
        const [gp, prac] = L.get(t.empresa_id)!;
        const k = `${gp.id}/${t.usuario_id}`;
        if (!turnos.has(k)) turnos.set(k, []);
        turnos.get(k)!.push({ id: t.id, fecha: t.fecha, abierto: t.abierto, base: t.base, practica: prac, n_ventas: res.n_ventas, total_ventas: res.total_ventas, arqueos: nArq.get(t.id) ?? 0 });
      }
    }
    const out = [];
    for (const [gid, [gp, prac]] of L) {
      if (prac !== null || gp.id !== gid) continue;
      const aps = [];
      for (const u of await aprendicesEmpresa(gp.id)) {
        const k = `${gp.id}/${u.id}`;
        aps.push({ id: u.id, nombre: u.nombre || u.username, turnos: turnos.get(k) || [] });
        turnos.delete(k);
      }
      const otros = [];
      for (const [k, ts] of [...turnos]) {
        const [g, uid] = k.split('/').map(Number);
        if (g !== gp.id) continue;
        const [nom, rol] = await nombreU(uid);
        otros.push({ id: uid, nombre: nom + (rol === 'instructor' ? ' (instructor)' : ''), turnos: ts });
      }
      out.push({ id: gp.id, nombre: gp.nombre, aprendices: [...aps, ...otros] });
    }
    out.sort((a, b) => (a.nombre.toLowerCase() < b.nombre.toLowerCase() ? -1 : a.nombre.toLowerCase() > b.nombre.toLowerCase() ? 1 : 0));
    return { empresas: out };
  }, 'api_arq_instr_lista');

  const pick = (o: Row, ks: string[]) => Object.fromEntries(ks.map((k) => [k, o[k] ?? null]));
  const RES = ['medios', 'total_ventas', 'efectivo', 'redondeo', 'ingresos', 'retiros', 'dev_efectivo', 'esperado', 'n_ventas'];

  app.get('/api/instructor/arqueo_caja/turno/<int:tid>', async (c) => {
    await A.instructor(c);
    const tid = Number(c.params.tid);
    const [t, [gp, prac]] = await turnoInstr(c, tid);
    const res = await A.resumenTurno(t);
    const arqs = await db.all('SELECT id, creado, esperado, "real", diferencia, observacion FROM pos_arqueos_instr WHERE turno_id=? ORDER BY id', tid);
    const aj = await db.all('SELECT den, SUM(n) n FROM pos_cajon_ajustes WHERE turno_id=? GROUP BY den HAVING SUM(n)<>0 ORDER BY den', tid);
    const tr = await db.all('SELECT id, tipo, descripcion, creado FROM pos_trampas WHERE turno_id=? ORDER BY id', tid);
    return json({
      cajon: await cajonTurno(t, res), cajon_ajustes: Object.fromEntries(aj.map((a) => [a.den, Number(a.n)])), trampas: tr,
      ventas: res.ventas.map((v: Row) => pick(v, ['id', 'numero', 'total', 'medio', 'tercero'])),
      turno: pick(t, ['id', 'fecha', 'abierto', 'cerrado', 'estado', 'base']), empresa: gp.nombre, practica: prac,
      aprendiz: (await nombreU(t.usuario_id))[0], resumen: pick(res, [...RES, 'sin_detalle']), base_billetes: res.base_billetes, arqueos: arqs,
    });
  }, 'api_arq_instr_turno');

  app.post('/api/instructor/arqueo_caja', async (c) => {
    const u = await A.instructor(c);
    const d = await c.json<Row>();
    const [t] = await turnoInstr(c, Math.trunc(Number(d.turno_id || 0)) || 0);
    if (t.estado !== 'abierto') abort(400, 'Ese turno ya se cerró; el arqueo sorpresa se hace con el turno abierto');
    const conteo = limpiaDen(d.conteo);
    let real: number;
    if (Object.keys(conteo).length) real = sumaDen(conteo);
    else if (String(d.real ?? '').trim() !== '') real = pesos(d.real);
    else abort(400, 'Cuente los billetes y monedas o escriba el total contado');
    const res = await A.resumenTurno(t);
    const dif = real - res.esperado;
    const aid = (await db.run(`INSERT INTO pos_arqueos_instr(turno_id,empresa_id,usuario_id,instructor_id,ficha_id,creado,esperado,"real",diferencia,conteo,resumen,observacion)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?) RETURNING id`, t.id, t.empresa_id, t.usuario_id, u.id, await A.fichaActual(c), ahora(), res.esperado, real, dif,
    pyDumpsAscii(conteo), pyDumps(pick(res, RES)), String(d.observacion || '').trim().slice(0, 800))).id;
    return { ok: true, id: aid, esperado: res.esperado, real, diferencia: dif };
  }, 'api_arq_instr_guardar');

  // ================================================================ caja virtual
  app.get('/api/pos/cajon', async (c) => {
    const u = await A.login(c);
    const e = await A.empresaActual(c);
    A.exige(c, 'pos');
    const t = await A.turnoAbierto(e.id, u.id);
    if (!t) return { turno: null };
    const caj = await cajonTurno(t);
    return { turno: { id: t.id, fecha: t.fecha, abierto: t.abierto }, cajon: caj, total: sumaDen(caj) };
  }, 'api_pos_cajon');

  app.post('/api/instructor/arqueo_caja/cajon', async (c) => {
    const u = await A.instructor(c);
    const d = await c.json<Row>();
    const [t] = await turnoInstr(c, Math.trunc(Number(d.turno_id || 0)) || 0);
    if (t.estado !== 'abierto') abort(400, 'Ese turno ya se cerró');
    const actual = await cajonTurno(t);
    let nCambios = 0;
    for (const [k, n0] of Object.entries(d.cambios || {})) {
      let n = Math.trunc(num(n0));
      if (!DENOMINACIONES.includes(k) || !n) continue;
      if ((actual[k] || 0) + n < 0) n = -(actual[k] || 0);
      if (n) {
        await db.run('INSERT INTO pos_cajon_ajustes(turno_id,den,n,instructor_id,creado,nota) VALUES(?,?,?,?,?,?)', t.id, k, n, u.id, ahora(), String(d.nota || '').trim().slice(0, 300));
        nCambios++;
      }
    }
    return { ok: true, cambios: nCambios, cajon: await cajonTurno(t) };
  }, 'api_arq_instr_cajon');

  app.delete('/api/instructor/arqueo_caja/cajon/<int:tid>', async (c) => {
    await A.instructor(c);
    const [t] = await turnoInstr(c, Number(c.params.tid));
    await db.run('DELETE FROM pos_cajon_ajustes WHERE turno_id=?', t.id);
    return { ok: true };
  }, 'api_arq_instr_cajon_deshacer');

  // ================================================================ trampas del instructor
  async function ventaTrampa(t: Row, docId: unknown, soloEfectivo: boolean) {
    let q = "SELECT * FROM documentos WHERE empresa_id=? AND turno_id=? AND tipo='POS' AND estado='activo'";
    const p: unknown[] = [t.empresa_id, t.id];
    if (docId) {
      q += ' AND id=?';
      p.push(docId);
    }
    const usados = new Set((await db.all('SELECT doc_id FROM pos_trampas WHERE turno_id=? AND doc_id IS NOT NULL', t.id)).map((r) => r.doc_id));
    for (const d of await db.all(q + ' ORDER BY id DESC', ...p)) {
      if (usados.has(d.id)) continue;
      if (soloEfectivo && !(d.forma === 'contado' && (d.medio || 'efectivo') === 'efectivo')) continue;
      return { ...d };
    }
    abort(400, 'No hay una venta que sirva para esta trampa' + (soloEfectivo ? ' (debe ser de contado en efectivo)' : '') + '. Pida al aprendiz que haga más ventas.');
  }
  const SIN_DINERO = ['billetes', 'cambio_billetes', 'redondeo', 'recibido', 'cambio'];

  app.post('/api/instructor/trampas', async (c) => {
    const u = await A.instructor(c);
    const d = await c.json<Row>();
    const [t] = await turnoInstr(c, Math.trunc(Number(d.turno_id || 0)) || 0);
    if (t.estado !== 'abierto') abort(400, 'Las trampas se ponen con el turno abierto');
    const tipo = d.tipo;
    if (!(tipo in TRAMPAS)) abort(400, 'Trampa no válida');
    const eid = t.empresa_id;
    let original: Row = {}, efecto: Row = {}, docId: number | null = null, desc: string;
    if (tipo === 'duplicada') {
      const v = await ventaTrampa(t, d.doc_id, false);
      const det = (jl(v.detalle || '{}', {}) || {}) as Row;
      const cash = pagosDoc(v, det).filter(([m]) => m === 'efectivo').reduce((s, [, x]) => s + x, 0);
      for (const k of SIN_DINERO) delete det[k]; // la copia no trae dinero a la caja
      const v2: Row = { ...v, numero: await A.siguienteNumero(eid, 'POS', c), creado: ahora(), detalle: pyDumps(det) };
      const cols = Object.keys(v).filter((k) => k !== 'id');
      const nid = (await db.run(`INSERT INTO documentos(${cols.join(',')}) VALUES(${cols.map(() => '?').join(',')}) RETURNING id`, ...cols.map((k) => v2[k]))).id;
      for (const a0 of await db.all('SELECT * FROM asientos WHERE documento_id=? ORDER BY id', v.id)) {
        const a: Row = { ...a0 };
        delete a.id;
        a.documento_id = nid;
        const ks = Object.keys(a);
        await db.run(`INSERT INTO asientos(${ks.join(',')}) VALUES(${ks.map(() => '?').join(',')})`, ...ks.map((k) => a[k]));
      }
      for (const it of det.items || []) await A.kxSalida(eid, it.producto_id, nid, v2.fecha, 'Venta', `${v2.numero} (copia)`, it.cantidad);
      docId = nid;
      original = { copia_de: v.id, items: det.items || [] };
      efecto = { sin_detalle: -cash };
      desc = `${v2.numero} es copia de ${v.numero} (${puntos(pesos(v.total))})`;
    } else if (tipo === 'tarjeta') {
      const v = await ventaTrampa(t, d.doc_id, true);
      const b = await db.get('SELECT * FROM bancos WHERE empresa_id=? ORDER BY id LIMIT 1', eid);
      if (!b) abort(400, 'Ese libro no tiene cuenta bancaria para la tarjeta');
      const det = (jl(v.detalle || '{}', {}) || {}) as Row;
      const lineas = await db.all('SELECT id, cuenta, banco_id FROM asientos WHERE documento_id=? ORDER BY id', v.id);
      original = { medio: v.medio, banco_id: v.banco_id, detalle: v.detalle, referencia: v.referencia, asiento_clave: v.asiento_clave, asientos: lineas };
      if (det.billetes && Object.keys(det.billetes).length) {
        const dd: Record<string, number> = {};
        for (const [k, n] of Object.entries(det.billetes)) dd[k] = (dd[k] || 0) + (n as number);
        for (const [k, n] of Object.entries(det.cambio_billetes || {})) dd[k] = (dd[k] || 0) - (n as number);
        efecto = { den: dd };
      } else efecto = { sin_detalle: v.total };
      for (const k of SIN_DINERO) delete det[k];
      await db.run("UPDATE documentos SET medio='tarjeta_debito', banco_id=?, detalle=?, referencia=? WHERE id=?",
        b.id, pyDumps(det), String(v.referencia || '').replace(/Efectivo/g, 'Tarjeta débito') || null, v.id);
      await db.run("UPDATE asientos SET cuenta=?, banco_id=? WHERE documento_id=? AND cuenta='110505' AND debito>0", b.cuenta, b.id, v.id);
      if (v.asiento_clave) {
        const cl = (jl(v.asiento_clave, []) || []) as Row[];
        for (const l of cl) if (l.cuenta === '110505' && (l.debito || 0) > 0) [l.cuenta, l.banco_id] = [b.cuenta, b.id];
        await db.run('UPDATE documentos SET asiento_clave=? WHERE id=?', pyDumps(cl), v.id);
      }
      docId = v.id;
      desc = `${v.numero} (${puntos(pesos(v.total))}) pasó de efectivo a tarjeta débito`;
    } else if (tipo === 'digitos') {
      const m = await db.get('SELECT * FROM pos_movimientos WHERE turno_id=? ORDER BY id DESC LIMIT 1', t.id);
      const usados = new Set((await db.all("SELECT original FROM pos_trampas WHERE turno_id=? AND tipo='digitos'", t.id)).map((r) => ((jl(r.original || '{}', {}) || {}) as Row).mov_id));
      if (m && !usados.has(m.id) && invertir(m.valor)) {
        const nuevo = invertir(m.valor)!;
        await db.run('UPDATE pos_movimientos SET valor=? WHERE id=?', nuevo, m.id);
        original = { mov_id: m.id, valor: m.valor };
        efecto = { [m.tipo === 'retiro' ? 'retiros' : 'ingresos']: m.valor - nuevo };
        desc = `${m.tipo === 'retiro' ? 'Retiro' : 'Ingreso'} de ${puntos(pesos(m.valor))} quedó por ${puntos(nuevo)}`;
      } else {
        if (usados.has('base')) abort(400, 'Ya invirtió los dígitos de la base de este turno');
        const nuevo = invertir(t.base || 0);
        if (!nuevo) abort(400, 'No hay un valor al que se le puedan invertir los dígitos (haga que registre un retiro o ingreso de efectivo)');
        await db.run('UPDATE pos_turnos SET base=? WHERE id=?', nuevo, t.id);
        original = { mov_id: 'base', valor: t.base };
        efecto = { base: (t.base || 0) - nuevo };
        desc = `Base inicial de ${puntos(pesos(t.base))} quedó por ${puntos(nuevo)}`;
      }
    } else { // billete falso: un billete grande de la caja no vale nada
      const caj = await cajonTurno(t);
      const k = ['b50000', 'b20000', 'b100000', 'b10000'].find((x) => caj[x]);
      if (!k) abort(400, 'La caja no tiene billetes grandes');
      efecto = { den: { [k]: -1 } };
      desc = `Billete falso de ${puntos(den(k))}: no cuenta`;
    }
    const id = (await db.run('INSERT INTO pos_trampas(turno_id,empresa_id,usuario_id,tipo,descripcion,doc_id,original,efecto,instructor_id,creado) VALUES(?,?,?,?,?,?,?,?,?,?) RETURNING id',
      t.id, eid, t.usuario_id, tipo, desc, docId, pyDumps(original), pyDumpsAscii(efecto), u.id, ahora())).id;
    return { ok: true, id, descripcion: desc };
  }, 'api_trampa_poner');

  app.post('/api/instructor/trampas/<int:xid>/deshacer', async (c) => {
    await A.instructor(c);
    const xid = Number(c.params.xid);
    const tr = await db.get('SELECT * FROM pos_trampas WHERE id=?', xid);
    if (!tr) abort(404, 'Trampa no encontrada');
    await turnoInstr(c, tr.turno_id); // que sea de esta ficha
    const o = (jl(tr.original || '{}', {}) || {}) as Row;
    if (tr.tipo === 'duplicada' && tr.doc_id) {
      const dd = await db.get('SELECT empresa_id FROM documentos WHERE id=?', tr.doc_id);
      if (dd) await A.kxRevertirDoc(dd.empresa_id, tr.doc_id, hoy(), 'Trampa deshecha');
      await db.run('DELETE FROM asientos WHERE documento_id=?', tr.doc_id);
      await db.run('DELETE FROM documentos WHERE id=?', tr.doc_id);
    } else if (tr.tipo === 'tarjeta' && tr.doc_id) {
      await db.run('UPDATE documentos SET medio=?, banco_id=?, detalle=?, referencia=?, asiento_clave=? WHERE id=?',
        o.medio ?? null, o.banco_id ?? null, o.detalle ?? null, o.referencia ?? null, o.asiento_clave ?? null, tr.doc_id);
      for (const l of o.asientos || []) await db.run('UPDATE asientos SET cuenta=?, banco_id=? WHERE id=?', l.cuenta, l.banco_id, l.id);
    } else if (tr.tipo === 'digitos') {
      if (o.mov_id === 'base') await db.run('UPDATE pos_turnos SET base=? WHERE id=?', o.valor, tr.turno_id);
      else if (o.mov_id) await db.run('UPDATE pos_movimientos SET valor=? WHERE id=?', o.valor, o.mov_id);
    }
    await db.run('DELETE FROM pos_trampas WHERE id=?', xid);
    return { ok: true };
  }, 'api_trampa_deshacer');

  app.get('/api/instructor/trampas', async (c) => {
    await A.instructor(c);
    const L = await librosFicha(c);
    const out = [];
    for (const r0 of await db.all('SELECT x.*, t.estado t_estado, t.diferencia t_diferencia FROM pos_trampas x LEFT JOIN pos_turnos t ON t.id=x.turno_id ORDER BY x.id DESC')) {
      if (!L.has(r0.empresa_id)) continue;
      const [gp, prac] = L.get(r0.empresa_id)!;
      const r: Row = { ...r0, empresa: gp.nombre, practica: prac, aprendiz: (await nombreU(r0.usuario_id))[0], nombre: TRAMPAS[r0.tipo] ?? r0.tipo };
      delete r.original;
      delete r.efecto;
      out.push(r);
    }
    return { trampas: out };
  }, 'api_trampas_lista');

  app.get('/api/instructor/arqueo_caja/hechos', async (c) => {
    await A.instructor(c);
    const L = await librosFicha(c);
    const out = [];
    for (const a0 of await db.all(`SELECT a.*, t.estado t_estado, t.fecha t_fecha, t.cerrado t_cerrado, t.esperado t_esperado, t."real" t_real, t.diferencia t_diferencia
      FROM pos_arqueos_instr a LEFT JOIN pos_turnos t ON t.id=a.turno_id ORDER BY a.id DESC LIMIT 500`)) {
      if (!L.has(a0.empresa_id)) continue;
      const [gp, prac] = L.get(a0.empresa_id)!;
      const a: Row = { ...a0, empresa: gp.nombre, practica: prac, aprendiz: (await nombreU(a0.usuario_id))[0], conteo: jl(a0.conteo || '{}', {}) };
      delete a.resumen;
      out.push(a);
    }
    return { arqueos: out };
  }, 'api_arq_instr_hechos');

  app.delete('/api/instructor/arqueo_caja/<int:aid>', async (c) => {
    await A.instructor(c);
    await db.run('DELETE FROM pos_arqueos_instr WHERE id=?', Number(c.params.aid));
    return { ok: true };
  }, 'api_arq_instr_borrar');

  app.get('/api/pos/turnos', async (c) => {
    await A.login(c);
    const e = await A.empresaActual(c);
    A.exige(c, 'pos');
    const out = [];
    for (const t0 of await db.all('SELECT * FROM pos_turnos WHERE empresa_id=? ORDER BY id DESC LIMIT 300', e.id)) {
      const t = { ...t0 };
      const j = await A.turnoJson(t, t.estado === 'abierto');
      const r = j.resumen || {};
      j.total_ventas = r.total_ventas ?? 0;
      j.n_ventas = r.n_ventas ?? 0;
      if (t.estado === 'abierto') j.esperado = r.esperado ?? null;
      delete j.resumen;
      out.push(j);
    }
    return json(out);
  }, 'api_pos_turnos');

  app.get('/api/pos/turnos/<int:tid>', async (c) => {
    await A.login(c);
    const e = await A.empresaActual(c);
    A.exige(c, 'pos');
    const t = await db.get('SELECT * FROM pos_turnos WHERE id=? AND empresa_id=?', Number(c.params.tid), e.id);
    if (!t) abort(404, 'Turno no encontrado');
    return json(await A.turnoJson({ ...t }));
  }, 'api_pos_turno_ver');

  app.get('/api/pos/categorias', async (c) => {
    await A.login(c);
    const e = await A.empresaActual(c);
    return json((await db.all("SELECT DISTINCT categoria FROM productos WHERE empresa_id=? AND COALESCE(categoria,'')<>'' ORDER BY categoria", e.id)).map((r) => r.categoria));
  }, 'api_pos_categorias');

  app.put('/api/productos/<int:pid>/categoria', async (c) => {
    await A.login(c);
    const e = await A.empresaActual(c);
    A.exige(c, 'maestros');
    const d = await c.json<Row>();
    await db.run('UPDATE productos SET categoria=? WHERE id=? AND empresa_id=?', String(d.categoria || '').trim().slice(0, 40) || null, Number(c.params.pid), e.id);
    return { ok: true };
  }, 'api_producto_categoria');

  Object.assign(A, { aprendicesEmpresa, librosFicha, turnoInstr, nombreU, efectoTrampas, cajonTurno });
}

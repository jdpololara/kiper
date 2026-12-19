/**
 * bancos_edit.py (2026-11-27): ver, editar (nombre, número, tipo, cuenta PUC, saldo inicial y fecha) y eliminar
 * cuentas bancarias; si la cuenta tiene movimientos, el instructor la borra anulando primero esos documentos.
 */
import { db, type Row } from '@/lib/server/db';
import { pyRound } from '@/lib/server/py';
import { abort, error, json, type Ctx } from '@/lib/server/taller-app';
import { fechaOk, hoy, pesos, type Activos } from './base';
import { cuerpo, llamar } from './util';
import { HttpError } from '@/lib/server/taller-app';

const REF = 'SALDO INICIAL';

export function rutasBancosEdit(A: Activos) {
  const { app } = A;
  const err = (msg: string) => error(msg, 400);
  const esInstr = (c: Ctx) => A.yo(c).role === 'instructor' || A.corrigiendo(c);
  async function bancoDe(eid: number, bid: number) {
    const b = await db.get('SELECT * FROM bancos WHERE id=? AND empresa_id=?', bid, eid);
    if (!b) abort(404, 'Cuenta bancaria no encontrada');
    return { ...b } as Row;
  }
  const contar = async (t: string, bid: number) => Number((await db.get(`SELECT COUNT(*) n FROM ${t} WHERE banco_id=?`, bid))!.n);
  const saldoIni = async (bid: number) => Number((await db.get(`SELECT COALESCE(SUM(a.debito)-SUM(a.credito),0) n FROM asientos a JOIN documentos d ON d.id=a.documento_id
    WHERE a.banco_id=? AND d.estado='activo' AND d.referencia=?`, bid, REF))!.n) || 0;
  const saldoTotal = async (bid: number) => Number((await db.get(`SELECT COALESCE(SUM(a.debito)-SUM(a.credito),0) n FROM asientos a JOIN documentos d ON d.id=a.documento_id
    WHERE a.banco_id=? AND d.estado='activo'`, bid))!.n) || 0;

  /** Documentos activos (sin contar el saldo inicial) que mueven la cuenta, más los que se aplican a ellos. */
  async function docsQueMueven(eid: number, bid: number) {
    const ids: number[] = (await db.all(`SELECT DISTINCT d.id FROM asientos a JOIN documentos d ON d.id=a.documento_id WHERE a.banco_id=? AND d.empresa_id=?
      AND d.estado='activo' AND COALESCE(d.referencia,'')!=?`, bid, eid, REF)).map((r) => r.id);
    const vistos = new Set(ids), pila = [...ids];
    while (pila.length) {
      const x = pila.pop()!;
      const hijos: number[] = (await db.all("SELECT id FROM documentos WHERE aplica_a=? AND estado='activo'", x)).map((r) => r.id);
      hijos.push(...(await db.all(`SELECT dp.documento_id FROM depreciaciones dp JOIN activos a ON a.id=dp.activo_id JOIN documentos z ON z.id=dp.documento_id
        WHERE a.documento_id=? AND z.estado='activo' UNION SELECT n.documento_id FROM novedades n JOIN activos a ON a.id=n.activo_id
        JOIN documentos z ON z.id=n.documento_id WHERE a.documento_id=? AND z.estado='activo' AND n.tipo!='alta' AND n.documento_id!=?`, x, x, x)).map((r) => r.documento_id));
      for (const h of hijos) {
        if (h && !vistos.has(h)) {
          vistos.add(h);
          pila.push(h);
        }
      }
    }
    const directos = new Set(ids);
    const out: Row[] = [];
    if (!vistos.size) return out;
    for (const d of await db.all(`SELECT id, tipo, numero, fecha, total, aplica_a FROM documentos WHERE id IN (${[...vistos].map(() => '?').join(',')}) ORDER BY id DESC`, ...vistos)) {
      const x: Row = { ...d, directo: directos.has(d.id) };
      x.valor_banco = Number((await db.get('SELECT COALESCE(SUM(debito)-SUM(credito),0) n FROM asientos WHERE documento_id=? AND banco_id=?', x.id, bid))!.n) || 0;
      x.otros_bancos = (await db.all(`SELECT b.nombre FROM asientos a JOIN bancos b ON b.id=a.banco_id WHERE a.documento_id=? AND a.banco_id!=?
        GROUP BY b.nombre ORDER BY MIN(a.id)`, x.id, bid)).map((r) => r.nombre);
      out.push(x);
    }
    return out;
  }
  /** Si e es la plantilla del grupo: la misma cuenta en los libros de los aprendices. */
  async function copiasEnLibros(e: Row, b: Row) {
    if (e.grupo_id) return [];
    return (await db.all('SELECT b.*, x.dueno_id FROM bancos b JOIN empresas x ON x.id=b.empresa_id WHERE x.grupo_id=? AND b.origen_id=? ORDER BY b.id', e.id, b.id)).map((r) => ({ ...r }));
  }
  /** Saca la cuenta de los comprobantes de saldo inicial y ajusta el aporte de los socios (310505). */
  async function quitarSaldoInicial(eid: number, bid: number) {
    for (const { id: did } of await db.all(`SELECT DISTINCT d.id FROM documentos d JOIN asientos a ON a.documento_id=d.id WHERE d.empresa_id=? AND a.banco_id=?
      AND d.referencia=? ORDER BY d.id`, eid, bid, REF)) {
      const neto = Number((await db.get('SELECT COALESCE(SUM(debito)-SUM(credito),0) n FROM asientos WHERE documento_id=? AND banco_id=?', did, bid))!.n) || 0;
      await db.run('DELETE FROM asientos WHERE documento_id=? AND banco_id=?', did, bid);
      if (neto) {
        const cap = await db.get("SELECT * FROM asientos WHERE documento_id=? AND cuenta='310505' AND banco_id IS NULL ORDER BY id LIMIT 1", did);
        if (cap) {
          const v = (cap.credito || 0) - (cap.debito || 0) - neto;
          await db.run('UPDATE asientos SET credito=?, debito=? WHERE id=?', Math.max(v, 0), Math.max(-v, 0), cap.id);
        }
      }
      await db.run('DELETE FROM asientos WHERE documento_id=? AND COALESCE(debito,0)=0 AND COALESCE(credito,0)=0', did);
      const tot = Number((await db.get('SELECT COALESCE(SUM(debito),0) n FROM asientos WHERE documento_id=?', did))!.n) || 0;
      if (!tot) {
        await db.run('DELETE FROM asientos WHERE documento_id=?', did);
        await db.run('DELETE FROM documentos WHERE id=?', did);
      } else await db.run('UPDATE documentos SET total=? WHERE id=?', tot, did);
    }
  }
  /** Deja el saldo inicial de la cuenta en `valor` a `fecha`, contra 310505 (aporte de los socios). */
  async function ponerSaldoInicial(c: Ctx, eid: number, b: Row, valor: number, fecha: string) {
    await quitarSaldoInicial(eid, b.id);
    if (valor) {
      const concepto = `Saldo inicial ${b.nombre} ${b.numero || ''}`.trim();
      const lb = { cuenta: b.cuenta, banco_id: b.id, concepto, debito: Math.max(valor, 0), credito: Math.max(-valor, 0) };
      const lc = { cuenta: '310505', concepto: 'Aporte de los socios', debito: Math.max(-valor, 0), credito: Math.max(valor, 0) };
      const doc = await db.get("SELECT * FROM documentos WHERE empresa_id=? AND referencia=? AND estado='activo' AND fecha=? ORDER BY id LIMIT 1", eid, REF, fecha);
      if (doc) { // se agrega al comprobante de apertura que ya existe en esa fecha
        const did = doc.id;
        await db.run('INSERT INTO asientos(documento_id,empresa_id,fecha,cuenta,banco_id,concepto,debito,credito) VALUES(?,?,?,?,?,?,?,?)', did, eid, fecha, lb.cuenta, b.id, concepto, lb.debito, lb.credito);
        const cap = await db.get("SELECT * FROM asientos WHERE documento_id=? AND cuenta='310505' AND banco_id IS NULL ORDER BY id LIMIT 1", did);
        if (cap) {
          const v = (cap.credito || 0) - (cap.debito || 0) + valor;
          await db.run('UPDATE asientos SET credito=?, debito=? WHERE id=?', Math.max(v, 0), Math.max(-v, 0), cap.id);
        } else {
          await db.run('INSERT INTO asientos(documento_id,empresa_id,fecha,cuenta,concepto,debito,credito) VALUES(?,?,?,?,?,?,?)', did, eid, fecha, '310505', lc.concepto, lc.debito, lc.credito);
        }
        await db.run('DELETE FROM asientos WHERE documento_id=? AND COALESCE(debito,0)=0 AND COALESCE(credito,0)=0', did);
        const tot = Number((await db.get('SELECT COALESCE(SUM(debito),0) n FROM asientos WHERE documento_id=?', did))!.n) || 0;
        await db.run('UPDATE documentos SET total=? WHERE id=?', tot, did);
      } else {
        await A.crearDocumento(c, eid, 'CC', fecha, [lb, lc], A.yo(c).id, { total: Math.abs(valor) }, `Saldo inicial ${b.nombre}`, REF);
      }
    }
    await db.run('UPDATE bancos SET saldo_inicial=?, fecha_inicial=? WHERE id=?', valor, fecha, b.id);
  }
  async function borrarCuenta(bid: number) {
    for (const t of ['extractos', 'conciliaciones']) await db.run(`DELETE FROM ${t} WHERE banco_id=?`, bid);
    await db.run('DELETE FROM bancos WHERE id=?', bid);
  }

  app.get('/api/bancos_edit/<int:bid>', async (c) => {
    await A.login(c);
    const bid = Number(c.params.bid);
    const e = await A.empresaActual(c);
    const b = await bancoDe(e.id, bid);
    const docs = await docsQueMueven(e.id, bid);
    const si = (await db.get(`SELECT MIN(d.fecha) f FROM asientos a JOIN documentos d ON d.id=a.documento_id WHERE a.banco_id=? AND d.estado='activo' AND d.referencia=?`, bid, REF))!.f;
    const ctas = await db.all("SELECT codigo, nombre FROM cuentas WHERE empresa_id=? AND (codigo LIKE '1110%' OR codigo LIKE '1120%' OR codigo=?) ORDER BY codigo", e.id, b.cuenta);
    const copias = await copiasEnLibros(e, b);
    return json({
      banco: b, saldo_inicial: await saldoIni(bid), fecha_inicial: si || b.fecha_inicial || e.fecha_inicio || hoy(), saldo_actual: await saldoTotal(bid), documentos: docs,
      extractos: await contar('extractos', bid), conciliaciones: await contar('conciliaciones', bid), cuentas: ctas, es_plantilla: !e.grupo_id, copias: copias.length, instructor: esInstr(c),
    });
  }, 'api_bancos_edit_ver');

  app.put('/api/bancos_edit/<int:bid>', async (c) => {
    await A.login(c);
    const bid = Number(c.params.bid);
    const e = await A.empresaActual(c);
    A.exige(c, 'contab');
    const b = await bancoDe(e.id, bid);
    const d = await c.json<Row>();
    const nombre = String(d.nombre || '').trim();
    if (!nombre) return err('Escriba el nombre del banco');
    const numero = String(d.numero || '').trim();
    const tipo = d.tipo || b.tipo || 'Cuenta corriente';
    const cuenta = String(d.cuenta || b.cuenta).trim();
    if (!(await db.get('SELECT 1 FROM cuentas WHERE empresa_id=? AND codigo=?', e.id, cuenta))) return err(`La cuenta ${cuenta} no está en el plan de cuentas`);
    if (!cuenta.startsWith('11')) return err('La cuenta PUC de un banco debe ser del grupo 11 (disponible)');
    const cambiaSaldo = 'saldo_inicial' in d && d.saldo_inicial !== null && d.saldo_inicial !== '';
    const valor = cambiaSaldo ? pesos(d.saldo_inicial) : null;
    const fecha = fechaOk(d.fecha_inicial || b.fecha_inicial || hoy());
    const copias = d.a_libros ? await copiasEnLibros(e, b) : [];
    const aplicar = async (eid: number, bb: Row) => {
      await db.run('UPDATE bancos SET nombre=?, numero=?, tipo=?, cuenta=? WHERE id=?', nombre, numero, tipo, cuenta, bb.id);
      if (cuenta !== bb.cuenta) {
        if (!(await db.get('SELECT 1 FROM cuentas WHERE empresa_id=? AND codigo=?', eid, cuenta))) {
          const c0 = (await db.get('SELECT nombre, naturaleza FROM cuentas WHERE empresa_id=? AND codigo=?', e.id, cuenta))!;
          await db.run('INSERT INTO cuentas(empresa_id,codigo,nombre,naturaleza) VALUES(?,?,?,?)', eid, cuenta, c0.nombre, c0.naturaleza);
        }
        // todo lo registrado en esa cuenta bancaria pasa a la cuenta PUC nueva
        await db.run('UPDATE asientos SET cuenta=? WHERE banco_id=? AND cuenta=?', cuenta, bb.id, bb.cuenta);
      }
      const nb = { ...bb, nombre, numero, tipo, cuenta };
      if (cambiaSaldo && (pyRound(valor!) !== pyRound(await saldoIni(bb.id)) || fecha !== (bb.fecha_inicial || fecha))) await ponerSaldoInicial(c, eid, nb, valor!, fecha);
      await db.run('UPDATE asientos SET concepto=? WHERE banco_id=? AND documento_id IN (SELECT id FROM documentos WHERE referencia=?)', `Saldo inicial ${nombre} ${numero}`.trim(), bb.id, REF);
    };
    await aplicar(e.id, b);
    for (const x of copias) await aplicar(x.empresa_id, x);
    if (!e.grupo_id && !d.a_libros) {
      // sin propagar el saldo, igual reciben el nombre, número y tipo (como antes)
      for (const x of await copiasEnLibros(e, { ...b })) await db.run('UPDATE bancos SET nombre=?, numero=?, tipo=? WHERE id=?', nombre, numero, tipo, x.id);
    }
    return { ok: true, saldo_inicial: await saldoIni(bid), saldo_actual: await saldoTotal(bid), libros: copias.length };
  }, 'api_bancos_edit_guardar');

  app.delete('/api/bancos_edit/<int:bid>', async (c) => {
    await A.login(c);
    const bid = Number(c.params.bid);
    const e = await A.empresaActual(c);
    A.exige(c, 'contab');
    const b = await bancoDe(e.id, bid);
    const docs = await docsQueMueven(e.id, bid);
    const anulados: string[] = [];
    if (docs.length) {
      if (c.args.get('anular') !== '1') return err(`La cuenta tiene ${docs.length} documento(s). Confirme que quiere anularlos.`);
      if (!esInstr(c)) return err('La cuenta tiene documentos registrados. Solo el instructor puede borrarla anulando esos documentos.');
      const anular = app.vista('api_anular')!;
      for (const x of docs) { // del más reciente al más antiguo: primero los que se aplican a otros
        if ((await db.get('SELECT estado FROM documentos WHERE id=?', x.id))!.estado !== 'activo') continue;
        let r: Response;
        try {
          r = await llamar(anular, { ...c, params: { did: String(x.id) } });
        } catch (ex) {
          if (!(ex instanceof HttpError)) throw ex;
          r = error(ex.mensaje ?? String(ex.status), 400);
        }
        if (r.status >= 400) {
          const msg = ((await cuerpo(r)) || {}).error ?? 'no se pudo anular';
          return err(`Se anularon ${anulados.length} documento(s), pero ${x.numero} no se pudo anular: ${msg}. La cuenta no se borró; corrija eso y vuelva a intentar.`);
        }
        anulados.push(x.numero);
      }
    }
    await quitarSaldoInicial(e.id, bid);
    await borrarCuenta(bid);
    const quedan: number[] = [];
    for (const x of await copiasEnLibros(e, b)) { // plantilla: también sale de los libros de aprendices que no la han usado
      if ((await docsQueMueven(x.empresa_id, x.id)).length) {
        quedan.push(x.dueno_id);
        continue;
      }
      await quitarSaldoInicial(x.empresa_id, x.id);
      await borrarCuenta(x.id);
    }
    return { ok: true, anulados, libros_con_movimientos: quedan.length };
  }, 'api_bancos_edit_borrar');
}

/**
 * corrige_todo.py (2026-12-04, Activos I y II, después de borrador):
 * 1. Sin borradores: todo lo que registra el aprendiz se guarda de una vez. Al arrancar, borrador_aprendiz queda en 0 y,
 *    una sola vez (settings k='sin_borradores'), los borradores que había quedan como enviados.
 * 2. El instructor corrige todo sin anular: puede CAMBIAR EL TIPO de un documento (FV/POS/FC entre sí; RC/CE/CONS/CC/NB
 *    entre sí o hacia FV/POS/FC). El documento conserva su id, quién lo hizo y cuándo.
 * 3. Claves de saldos con los signos al revés (Capital en positivo): se voltean las cuentas de naturaleza crédito.
 * 2a. Documentos de antes del kárdex: al anularlos se devuelve su inventario con un renglón de corrección.
 */
import { db, intentar, type Row } from '@/lib/server/db';
import { pyDumps } from '@/lib/server/py';
import { abort, error, HttpError, json, type Ctx } from '@/lib/server/taller-app';
import { ahora, hoy, json as jl, miles, pesos, type Activos } from './base';
import { NOMBRE_DOC } from './constantes';

/** Mutables: sencillo.py les suma DS y las notas débito. */
export const COMERCIALES = ['FV', 'POS', 'FC'];
export const SIMPLES = ['RC', 'CE', 'CONS', 'CC', 'NB'];
const MEDIOS_POS = ['efectivo', 'tarjeta_debito', 'tarjeta_credito', 'transferencia'];
const NATURALEZA_CREDITO = ['2', '3', '4', '1592', '1399', '1698', '1597', '1299', '1499'];
const MARCAS = /\s*\[(Corregido|Anulado|Tipo cambiado|Productos corregidos)[^\]]*\]/g;
const esDict = (v: unknown): v is Row => !!v && typeof v === 'object' && !Array.isArray(v);

export function rutasCorrigeTodo(A: Activos) {
  const { app } = A;
  const NOM = NOMBRE_DOC as Record<string, string>;
  const nom = (t: string) => NOM[t] ?? t;

  // ------------------------------------------------------------ 1) sin borradores (lo que Flask hacía al arrancar)
  const listo = new Set<string>();
  app.beforeRequest(async () => {
    if (listo.has(A.taller)) return;
    await db.run("INSERT INTO settings(k, v) VALUES('borrador_aprendiz', '0') ON CONFLICT(k) DO UPDATE SET v='0'");
    if (!(await db.get("SELECT 1 FROM settings WHERE k='sin_borradores'"))) {
      const n = (await db.all("UPDATE borradores SET estado='enviado', enviado=COALESCE(enviado, ?) WHERE estado='borrador' RETURNING 1", ahora())).length;
      await db.run("INSERT INTO settings(k, v) VALUES('sin_borradores', ?)", `${ahora()} · ${n} borradores quedaron enviados`);
    }
    listo.add(A.taller);
  });
  const err = (msg: string, code = 400) => error(msg, code);
  // el ajuste ya no se puede volver a encender (si alguien llama la ruta, queda apagado)
  app.reemplazar('borr_modo', () => async () => json({ activo: false, aviso: 'Los borradores se quitaron: todo se guarda directo.' }));
  for (const ep of ['borr_enviar', 'borr_usar_codigo']) app.reemplazar(ep, () => async () => err('Ya no hay borradores: todo lo que registra queda guardado de una vez.'));

  // ------------------------------------------------------------ 3) claves de saldos con los signos al revés
  const cp0 = A.clavePuntos;
  A.clavePuntos = async (c: Ctx | null, ej: Row) => {
    const pts = await cp0(c, ej);
    if (!pts || !Object.keys(pts).length || !ej.clave_json) return pts;
    const capital = Object.entries(pts).filter(([k, p]) => k.startsWith('c31') && esDict(p)).map(([, p]) => (p as Row).valor || 0);
    if (!capital.length || !capital.every((v) => v > 0)) return pts;
    const out: Record<string, Row> = {};
    for (const [k, p0] of Object.entries(pts)) {
      let p = p0 as Row;
      if (k.startsWith('c') && esDict(p) && NATURALEZA_CREDITO.some((n) => k.slice(1).startsWith(n))) {
        p = { ...p, valor: -(p.valor || 0) };
        if (p.otros && (!Array.isArray(p.otros) || p.otros.length)) p.otros = (p.otros as unknown[]).map((o) => -(Number(o) || 0));
      }
      out[k] = p;
    }
    return out;
  };

  // ------------------------------------------------------------ 2a) documentos de antes del kárdex
  const ae0 = A.anularEfectos;
  A.anularEfectos = async (eid: number, did: number, d0: Row) => {
    const d: Row = { ...d0 };
    const corte = await intentar(async () => {
      try {
        if (COMERCIALES.includes(d.tipo) && (d.estado ?? 'activo') === 'activo' && !(await db.get('SELECT 1 FROM kardex WHERE documento_id=? LIMIT 1', did))) {
          const det = jl(d.detalle || '[]', []) as unknown;
          const its = (esDict(det) ? det.items || [] : Array.isArray(det) ? det : []) as unknown[];
          const motivo = `Corrección de ${d.numero} (registrado antes del kárdex)`;
          for (const it of its) {
            if (!esDict(it) || !it.producto_id) continue;
            const p = await db.get('SELECT * FROM productos WHERE id=? AND empresa_id=?', it.producto_id, eid);
            const cant = Number(it.cantidad || 0);
            if (!p || !(cant > 0)) continue;
            if (d.tipo === 'FV' || d.tipo === 'POS') {
              let costo = it.costo;
              if (costo === null || costo === undefined || costo === '') costo = cant * Number(p.costo || 0);
              await A.kxEntrada(eid, p.id, null, hoy(), 'ANUL', motivo, cant, Number(costo));
            } else if ((it.clase || 'mercancia') === 'mercancia') {
              const base = Number(it.base || cant * Number(it.precio || 0));
              await A.kxSalida(eid, p.id, null, hoy(), 'ANUL', motivo, cant, base / cant);
            }
          }
        }
        return null;
      } catch (ex) {
        if (ex instanceof HttpError) return ex; // se vuelve a lanzar fuera del SAVEPOINT
        throw ex;
      }
    }, null);
    if (corte) throw corte;
    return ae0(eid, did, d);
  };

  // ------------------------------------------------------------ 2) cambiar el tipo de un documento
  async function doc(c: Ctx, did: number): Promise<[Row, Row]> {
    const e = await A.empresaActual(c);
    const u = c.cache.get('u') as Row | undefined;
    if (!u || !(u.role === 'instructor' || A.corrigiendo(c))) abort(403, 'Solo el instructor puede cambiar el tipo de un documento');
    const d = await db.get('SELECT * FROM documentos WHERE id=? AND empresa_id=?', did, e.id);
    if (!d) abort(404, 'Documento no encontrado');
    return [e, { ...d }];
  }
  const familia = (t: string) => (t === 'FV' || t === 'POS' ? 'venta' : t === 'FC' ? 'compra' : t);
  const tieneProductos = async (did: number) => !!(await db.get('SELECT 1 FROM kardex WHERE documento_id=? LIMIT 1', did));

  async function posibles(d: Row): Promise<[string[], string | null]> {
    const t = d.tipo;
    if (d.estado !== 'activo') return [[], 'El documento está anulado.'];
    if (COMERCIALES.includes(t)) {
      const out = COMERCIALES.filter((x) => x !== t);
      if (!(await tieneProductos(d.id))) out.push(...SIMPLES);
      return [out, null];
    }
    if (SIMPLES.includes(t)) return [[...SIMPLES.filter((x) => x !== t), ...COMERCIALES], null];
    return [[], `Un documento de tipo «${nom(t)}» no se cambia de tipo: corríjalo con «✏️ Asiento»` + (t === 'AF' || t === 'DEP' ? ' o «🏗 Editar todo el activo».' : '.')];
  }

  app.get('/api/documentos/<int:did>/tipos', async (c) => {
    await A.login(c);
    const did = Number(c.params.did);
    const [, d] = await doc(c, did);
    const [lst, motivo] = await posibles(d);
    const hijos = (await db.all("SELECT numero FROM documentos WHERE aplica_a=? AND estado='activo' ORDER BY id", did)).map((r) => r.numero);
    let aviso: string | null = null;
    if (d.turno_id) {
      const t = await db.get('SELECT estado FROM pos_turnos WHERE id=?', d.turno_id);
      if (t && t.estado === 'cerrado') {
        aviso = `${d.numero} es una venta del turno de caja ${d.turno_id}, que ya está cerrado. Si la pasa a otro tipo sale del turno y `
          + 'el cierre se vuelve a calcular (puede quedar un sobrante o faltante distinto).';
      }
    }
    return json({ aviso, tipo: d.tipo, numero: d.numero, nombre: nom(d.tipo), motivo, hijos,
      tipos: lst.map((x) => ({ tipo: x, nombre: nom(x), modo: COMERCIALES.includes(x) ? 'productos' : 'asiento' })) });
  }, 'ct_tipos');

  async function marca(c: Ctx, antes: string, tipoAntes: string) {
    return intentar(() => A.marcaCorreccion(c, `Tipo cambiado (antes era ${antes}, ${nom(tipoAntes)})`), ` [Tipo cambiado por el instructor el ${ahora()} (antes era ${antes})]`);
  }
  const textoError = (ex: HttpError) => ex.mensaje ?? String(ex.status);

  app.post('/api/documentos/<int:did>/cambiar_tipo', async (c) => {
    const u = await A.login(c);
    const did = Number(c.params.did);
    const [e, dc] = await doc(c, did);
    const d: Row = { ...((await c.json<Row>()) || {}) };
    const nuevoT = String(d.tipo || '').toUpperCase();
    const [lst, motivo] = await posibles(dc);
    if (motivo) return err(motivo);
    if (!lst.includes(nuevoT)) return err(`${dc.numero} no se puede pasar a «${nom(nuevoT)}».`);
    const hijos = (await db.all("SELECT * FROM documentos WHERE aplica_a=? AND estado='activo' ORDER BY fecha, id", did)).map((r) => ({ ...r }));
    let cambiaHijos = false;
    if (hijos.length) {
      const raros = hijos.filter((h) => h.tipo !== 'RC' && h.tipo !== 'CE').map((h) => h.numero);
      if (!COMERCIALES.includes(nuevoT) || raros.length) {
        return err(`${dc.numero} tiene documentos que se le aplican (${(raros.length ? raros : hijos.map((h) => h.numero)).join(', ')}). Corrija o anule primero esos y luego este.`);
      }
      // una venta registrada como compra con su «pago» (CE): el pago pasa a ser el cobro (RC) de la venta, y al revés
      cambiaHijos = familia(dc.tipo) !== familia(nuevoT);
    }
    const eid = e.id;
    const turnoViejo = dc.turno_id ?? null;
    const antes = dc.numero;
    const cambiados: string[] = [];
    let numero: string;
    if (COMERCIALES.includes(nuevoT)) {
      // 1) devolver lo que movió el documento viejo (inventario / kárdex, activos) y quitarlo
      try {
        await A.revertirInventario(dc);
      } catch (ex) {
        if (!(ex instanceof HttpError)) throw ex;
        return err(`No se puede quitar ${antes} como está: ${textoError(ex)}. `
          + 'Lo que esa compra metió al inventario ya se vendió después; corrija primero esas ventas (o cambie aquí las cantidades).');
      }
      for (const r of await db.all('SELECT producto_id, MIN(id) primero FROM kardex WHERE documento_id=? GROUP BY producto_id', did)) {
        if (!(await db.get('SELECT 1 FROM kardex WHERE producto_id=? AND id>? AND COALESCE(documento_id,0)!=?', r.producto_id, r.primero, did))) {
          await db.run('DELETE FROM kardex WHERE producto_id=? AND documento_id=?', r.producto_id, did);
        }
      }
      await db.run('DELETE FROM asientos WHERE documento_id=?', did);
      await db.run('DELETE FROM documentos WHERE id=?', did);
      // 2) registrarlo como el tipo correcto
      if (!('fecha' in d)) d.fecha = dc.fecha;
      if (!('tercero_id' in d)) d.tercero_id = dc.tercero_id;
      const uid = dc.usuario_id || u.id;
      let nuevo: number;
      if (nuevoT === 'FV' || nuevoT === 'POS') {
        if (nuevoT === 'POS' && d.forma !== 'credito') {
          const medio = MEDIOS_POS.includes(d.medio) ? d.medio : 'efectivo';
          const [, sub, iva] = await A.itemsVenta(eid, d.items);
          const ret = d.retencion_pct ? pesos((sub * Number(d.retencion_pct || 0)) / 100) : 0;
          d.pagos = [{ medio, valor: sub + iva - ret, banco_id: d.banco_id ?? null }];
        }
        try {
          [nuevo, numero] = await A.registrarVenta(c, eid, nuevoT, d, uid);
        } catch (ex) {
          if (!(ex instanceof HttpError)) throw ex;
          return err(`No se pudo registrar como ${nom(nuevoT)}: ${textoError(ex)}. No se cambió nada.`);
        }
      } else {
        [nuevo, numero] = await A.registrarCompra(c, eid, d, uid);
      }
      // 3) el documento nuevo toma el lugar del viejo (mismo id, quién y cuándo)
      const obs = String(d.observaciones || '').trim().replace(MARCAS, '') + (await marca(c, antes, dc.tipo));
      await db.run('UPDATE documentos SET id=?, usuario_id=?, creado=?, aplica_a=NULL, observaciones=?, turno_id=? WHERE id=?',
        did, dc.usuario_id, dc.creado, obs, nuevoT === 'POS' && dc.tipo === 'POS' ? turnoViejo : null, nuevo);
      await db.run('UPDATE asientos SET documento_id=? WHERE documento_id=?', did, nuevo);
      await db.run('UPDATE kardex SET documento_id=? WHERE documento_id=?', did, nuevo);
      if (cambiaHijos) {
        for (const h of hijos) {
          const ht = h.tipo === 'CE' ? 'RC' : 'CE';
          const hn = await A.siguienteNumero(eid, ht, c);
          await db.run('UPDATE documentos SET tipo=?, numero=?, observaciones=? WHERE id=?', ht, hn, String(h.observaciones || '').trim() + (await marca(c, h.numero, h.tipo)), h.id);
          await db.run('UPDATE asientos SET debito=credito, credito=debito WHERE documento_id=?', h.id);
          await db.run("UPDATE asientos SET cuenta=CASE cuenta WHEN '220505' THEN '130505' WHEN '130505' THEN '220505' ELSE cuenta END WHERE documento_id=?", h.id);
          cambiados.push(`${h.numero} → ${hn}`);
        }
      }
      if (hijos.length) {
        const pagado = Number((await db.get("SELECT COALESCE(SUM(total),0) n FROM documentos WHERE aplica_a=? AND estado='activo'", did))!.n);
        const nd = (await db.get('SELECT total, forma FROM documentos WHERE id=?', did))!;
        if (pagado - nd.total > 1 || nd.forma !== 'credito') return err(`${dc.numero} tiene abonos por ${miles(pagado)}: debe quedar a crédito y valer al menos eso.`.replace(/,/g, '.'));
      }
      const lstN = c.cache.get('docs_nuevos') as number[] | undefined;
      if (lstN && lstN.includes(nuevo)) lstN.splice(lstN.indexOf(nuevo), 1);
    } else {
      // documentos sin productos: se cambia el tipo y se conserva el asiento (o se voltea)
      if (COMERCIALES.includes(dc.tipo)) {
        const r = await A.anularEfectos(eid, did, dc);
        if (r) return r;
      }
      numero = await A.siguienteNumero(eid, nuevoT, c);
      let obs = String(dc.observaciones || '').trim();
      if (d.observaciones !== null && d.observaciones !== undefined) obs = String(d.observaciones).trim().replace(MARCAS, '');
      const sets = ['tipo=?', 'numero=?', 'observaciones=?'];
      const vals: unknown[] = [nuevoT, numero, obs + (await marca(c, antes, dc.tipo))];
      const ap = dc.aplica_a ? await db.get('SELECT tipo FROM documentos WHERE id=?', dc.aplica_a) : null;
      if (!ap || !((nuevoT === 'RC' && ['FV', 'POS', 'NDV', 'VA'].includes(ap.tipo)) || (nuevoT === 'CE' && ['FC', 'DS', 'NDC', 'AF'].includes(ap.tipo)))) {
        sets.push('aplica_a=NULL'); // un recibo sigue aplicado a su factura de venta; un egreso, a su compra
      }
      sets.push('turno_id=NULL');
      if (['CC', 'NB', 'CONS'].includes(nuevoT)) sets.push('forma=NULL');
      await db.run(`UPDATE documentos SET ${sets.join(', ')} WHERE id=?`, ...vals, did);
      if (d.voltear) {
        await db.run('UPDATE asientos SET debito=credito, credito=debito WHERE documento_id=?', did);
        if (dc.asiento_clave) {
          await intentar(async () => {
            const cl = JSON.parse(dc.asiento_clave || '[]') as Row[];
            for (const l of cl) [l.debito, l.credito] = [l.credito || 0, l.debito || 0];
            await db.run('UPDATE documentos SET asiento_clave=? WHERE id=?', pyDumps(cl), did);
          }, undefined);
        }
      }
    }
    // el cierre del turno de caja donde estaba la venta POS se vuelve a calcular
    if (turnoViejo) {
      const t = await db.get('SELECT estado FROM pos_turnos WHERE id=?', turnoViejo);
      if (t && t.estado === 'cerrado') await A.corrRecalcularCierre(c, eid, turnoViejo);
    }
    return json({ ok: true, id: did, numero, antes, tipo: nuevoT, nombre: nom(nuevoT), aplicados: cambiados });
  }, 'ct_cambiar');
}

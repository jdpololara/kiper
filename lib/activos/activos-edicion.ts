/**
 * activos_app.py líneas 6141-6445: editar TODO de un activo ya registrado (v2.41: se rehace el asiento de la compra con el
 * mismo número y se recalculan sus depreciaciones) y la clave del taller «compra y depreciación de activos fijos» (v2.44).
 */
import { db, intentar, type Row } from '@/lib/server/db';
import { pyDumps, pyG, pyRound } from '@/lib/server/py';
import { abort, error, json, type Ctx } from '@/lib/server/taller-app';
import { fechaOk, json as jl, num, pesos, type Activos } from './base';
import { CLASES, METODOS } from './constantes';
import { cop } from './documentos';

type Clase = { nombre: string; activo: string; acum: string | null; adm: string | null; ven: string | null };
const CL = CLASES as unknown as Record<string, Clase>;
const MET = METODOS as unknown as Record<string, string>;
const codNorm = (k: unknown) => String(k ?? '').replace(/[\s\-_.]+/g, '').toUpperCase();
const AF_PALABRAS: Record<string, string[]> = {
  'PPE-001': ['portátil', 'portatil', 'computador'], 'PPE-002': ['servidor', 'ups'], 'PPE-003': ['estacion', 'estación', 'escritorio'],
  'PPE-004': ['camioneta', 'klm'], 'PPE-005': ['planta', 'kva'],
};

export function rutasActivosEdicion(A: Activos) {
  const { app } = A;

  async function reescribirLineas(did: number, eid: number, fecha: string, lineas0: Row[], terceroId: number | null = null) {
    const lineas = lineas0.filter((l) => pesos(l.debito) || pesos(l.credito));
    const td = lineas.reduce((s, l) => s + pesos(l.debito), 0), tc = lineas.reduce((s, l) => s + pesos(l.credito), 0);
    if (pyRound(td) !== pyRound(tc)) abort(400, `El asiento no cuadra: débitos ${cop(td)} y créditos ${cop(tc)}`);
    const doc = (await db.get('SELECT * FROM documentos WHERE id=?', did))!;
    const lin = lineas.map((l) => ({
      cuenta: l.cuenta, banco_id: l.banco_id ?? null, tercero_id: 'tercero_id' in l ? l.tercero_id : terceroId, concepto: l.concepto || '',
      debito: pesos(l.debito), credito: pesos(l.credito), ext_ref: l.ext_ref ?? null,
    }));
    if (doc.asiento_estado === 'pendiente') {
      await db.run('UPDATE documentos SET asiento_clave=? WHERE id=?', pyDumps(lin), did);
      return;
    }
    if (doc.asiento_clave) await db.run('UPDATE documentos SET asiento_clave=? WHERE id=?', pyDumps(lin), did);
    await db.run('DELETE FROM asientos WHERE documento_id=?', did);
    for (const l of lin) {
      await db.run('INSERT INTO asientos(documento_id,empresa_id,fecha,cuenta,banco_id,tercero_id,concepto,debito,credito,ext_ref) VALUES(?,?,?,?,?,?,?,?,?,?)',
        did, eid, fecha, l.cuenta, l.banco_id, l.tercero_id, l.concepto, l.debito, l.credito, l.ext_ref);
    }
  }

  /** Rehace el asiento de un documento DEP a partir de las cuotas guardadas en la tabla depreciaciones. */
  async function rehacerDep(did: number, eid: number) {
    const doc = (await db.get('SELECT * FROM documentos WHERE id=?', did))!;
    const filas = await db.all(`SELECT dp.*, a.codigo, a.nombre, a.clase, a.area, a.metodo FROM depreciaciones dp JOIN activos a ON a.id=dp.activo_id
      WHERE dp.documento_id=? ORDER BY a.codigo NULLS FIRST, dp.id`, did);
    const p = doc.referencia || doc.fecha.slice(0, 7);
    if (!filas.length) {
      await db.run('DELETE FROM asientos WHERE documento_id=?', did);
      await db.run("UPDATE documentos SET estado='anulado', total=0, observaciones=COALESCE(observaciones,'') || ? WHERE id=?", ' [Anulado: al editar el activo ya no le quedó ninguna cuota]', did);
      return;
    }
    const gasto = new Map<string, number>(), acum = new Map<string, number>();
    for (const f of filas) {
      const cl = CL[f.clase];
      const cg = (f.area === 'ventas' ? cl.ven : cl.adm)!;
      gasto.set(cg, (gasto.get(cg) || 0) + f.valor);
      acum.set(cl.acum!, (acum.get(cl.acum!) || 0) + f.valor);
    }
    let nm = p;
    try {
      nm = A.nombMes(p);
    } catch { /* queda el periodo */ }
    if (nm.startsWith('undefined')) nm = p;
    const lineas: Row[] = [...gasto].map(([k, v]) => ({ cuenta: k, concepto: `${k.startsWith('5165') || k.startsWith('5265') ? 'Amortización' : 'Depreciación'} de ${nm}`, debito: v }));
    lineas.push(...[...acum].map(([k, v]) => ({ cuenta: k, concepto: `Acumulada ${nm}`, credito: v })));
    const viejo = new Map(((jl(doc.detalle || '[]', []) || []) as Row[]).filter((x) => x && typeof x === 'object' && !Array.isArray(x)).map((x) => [x.codigo, x]));
    const det = filas.map((f) => ({ ...(viejo.get(f.codigo) || {}), codigo: f.codigo, nombre: f.nombre, metodo: MET[f.metodo] ?? f.metodo, cuota: f.valor, unidades: f.unidades, mes_n: f.mes_n }));
    await db.run('UPDATE documentos SET total=?, detalle=? WHERE id=?', filas.reduce((s, f) => s + f.valor, 0), pyDumps(det), did);
    await reescribirLineas(did, eid, doc.fecha, lineas);
  }

  /** Datos de la factura del activo para llenar el formulario de edición. */
  async function inferirCompra(a: Row, doc: Row | null) {
    const out: Row = { modo: 'compra' };
    const det = doc ? jl(doc.detalle || '[]', []) : [];
    if (det && typeof det === 'object' && !Array.isArray(det) && (det as Row).modo === 'inicial') {
      return { modo: 'inicial', costo: a.costo, acum_inicial: a.acum_inicial || 0, observaciones: doc ? doc.observaciones : '' };
    }
    if (!doc) return out;
    const lin = doc.asiento_estado === 'pendiente' && doc.asiento_clave ? (jl(doc.asiento_clave, []) as Row[]) : await db.all('SELECT cuenta, debito, credito FROM asientos WHERE documento_id=? ORDER BY id', doc.id);
    const cuentas = new Set(lin.map((l) => l.cuenta));
    const items = Array.isArray(det) ? (det as Row[]) : [];
    const precio = items.length ? items[0].precio : 0;
    const iva0 = items.length ? items[0].iva ?? 0 : 0;
    Object.assign(out, {
      tercero_id: doc.tercero_id, referencia: doc.referencia, precio, iva_pct: precio ? pyRound((iva0 * 100) / precio) : 19,
      iva_trat: cuentas.has('135595') ? '135595' : cuentas.has(A.CT.iva_desc) ? 'descontable' : 'costo',
      retencion_pct: precio && doc.retencion ? pyRound(((doc.retencion || 0) * 100) / precio, 2) : 0,
      adicionales: items.slice(1).map((x) => ({ descripcion: x.descripcion ?? null, valor: x.precio ?? null, iva_pct: x.precio ? pyRound(((x.iva ?? 0) * 100) / x.precio) : 0 })),
      forma: doc.forma || 'contado', medio: doc.medio, banco_id: doc.banco_id, observaciones: doc.observaciones || '',
    });
    return out;
  }

  app.reemplazar('api_activo', (base) => async (c: Ctx) => {
    const out = await base(c);
    const r = await intentar(async () => {
      const data = out instanceof Response ? await out.clone().json() : out;
      const a = await db.get('SELECT * FROM activos WHERE id=?', Number(c.params.aid));
      const doc = a && a.documento_id ? await db.get('SELECT * FROM documentos WHERE id=?', a.documento_id) : null;
      data.compra = await inferirCompra({ ...a }, doc ? { ...doc } : null);
      return json(data);
    }, null);
    return r ?? out;
  });

  app.post('/api/activos/<int:aid>/editar_todo', async (c) => {
    const u = await A.login(c);
    const e = await A.empresaActual(c);
    A.exige(c, 'activos');
    const eid = e.id, aid = Number(c.params.aid);
    const a0 = await db.get('SELECT * FROM activos WHERE id=? AND empresa_id=?', aid, eid);
    if (!a0) abort(404);
    const a: Row = { ...a0 };
    if (a.estado !== 'activo') return error('Este activo está vendido o dado de baja: primero reverse la venta o baja y después edítelo');
    const nov = [
      ...(await db.all("SELECT n.tipo, d.numero FROM novedades n JOIN documentos d ON d.id=n.documento_id WHERE n.activo_id=? AND d.estado='activo' AND n.tipo IN ('mejora','estimacion') ORDER BY n.id", aid)),
      ...(await db.all("SELECT n.tipo, NULL numero FROM novedades n WHERE n.activo_id=? AND n.documento_id IS NULL AND n.tipo IN ('mejora','estimacion') ORDER BY n.id", aid)),
    ];
    if (nov.length || a.re_desde) {
      const nums = nov.filter((x) => x.numero).map((x) => x.numero);
      return error('Este activo tiene una mejora o un cambio de estimación registrado' + (nums.length ? ` (${nums.join(', ')})` : '') + ': anúlelo primero, edite el activo y vuelva a registrarlo');
    }
    const d = await c.json<Row>();
    const nombre = String(d.nombre || '').trim();
    if (!nombre) abort(400, 'Escriba el nombre del activo');
    const [clase, met, vida, area] = A.validarActivo(d);
    const cl = CL[clase];
    const fecha = fechaOk(d.fecha || a.fecha_compra);
    const fechaUso = fechaOk(d.fecha_uso || fecha);
    const residual = pesos(d.residual);
    const modo = d.modo || 'compra';
    const codigo = String(d.codigo || '').trim() || a.codigo;
    const doc = a.documento_id ? await db.get('SELECT * FROM documentos WHERE id=?', a.documento_id) : null;
    if (!doc || doc.estado !== 'activo') return error('No se encontró el documento de la compra de este activo');
    const abonado = Number((await db.get("SELECT COALESCE(SUM(total),0) n FROM documentos WHERE aplica_a=? AND estado='activo'", doc.id))!.n) || 0;
    let costo: number, acum: number, lineas: Row[], cab: Row;
    if (modo === 'inicial') {
      costo = pesos(d.costo);
      acum = pesos(d.acum_inicial);
      if (costo <= 0) abort(400, 'Escriba el costo');
      lineas = [{ cuenta: cl.activo, concepto: `Saldo inicial ${nombre}`, debito: costo }];
      if (acum && cl.acum) lineas.push({ cuenta: cl.acum, concepto: `Depreciación acumulada inicial ${nombre}`, credito: acum });
      lineas.push({ cuenta: '310505', concepto: 'Aporte de los socios', credito: costo - acum });
      cab = { tercero_id: null, forma: null, medio: null, banco_id: null, subtotal: 0, iva: 0, retencion: 0, total: costo, detalle: { modo: 'inicial' } };
      if (abonado) return error('La compra tiene pagos aplicados: anúlelos antes de pasarla a saldo inicial');
    } else {
      const t = (await A.terceroOk(eid, d.tercero_id))!;
      const precio = pesos(d.precio);
      if (precio <= 0) abort(400, 'Escriba el precio de compra (sin IVA)');
      const ivaPct = num(d.iva_pct, 19);
      const trat = d.iva_trat || 'costo';
      const adic: Row[] = [];
      for (const x of Array.isArray(d.adicionales) ? d.adicionales : []) {
        const v = pesos(x.valor);
        if (v > 0) adic.push({ descripcion: String(x.descripcion || 'Costo adicional').trim(), valor: v, iva_pct: num(x.iva_pct) });
      }
      const iva = pesos((precio * ivaPct) / 100) + adic.reduce((s, x) => s + pesos((x.valor * x.iva_pct) / 100), 0);
      const base = precio + adic.reduce((s, x) => s + x.valor, 0);
      costo = base + (trat === 'costo' ? iva : 0);
      const retPct = num(d.retencion_pct);
      const ret = retPct ? pesos((precio * retPct) / 100) : 0;
      lineas = [{ cuenta: cl.activo, concepto: nombre + (trat === 'costo' && iva ? ' (incluye IVA, política: IVA al costo)' : ''), debito: costo }];
      if (iva && trat !== 'costo') lineas.push({ cuenta: trat === '135595' ? '135595' : A.CT.iva_desc, concepto: trat === '135595' ? 'IVA activo fijo real productivo (art. 258-1 ET)' : 'IVA descontable', debito: iva });
      if (ret) lineas.push({ cuenta: '236540', concepto: `Retención en la fuente ${pyG(retPct)}%`, credito: ret });
      const [lp, forma, medio, bid] = await A.lineasPago(eid, d, base + iva - ret, t, 'Compra de activo');
      lineas.push(lp);
      if (abonado && forma !== 'credito') return error('La compra tiene pagos aplicados: no se puede pasar a contado. Anule primero esos pagos');
      if (abonado && base + iva - ret < abonado - 0.5) return error(`Ya se le pagaron ${cop(abonado)} al proveedor por esta compra: el nuevo valor a pagar no puede ser menor. Anule o ajuste primero esos pagos`);
      if (abonado && t.id !== doc.tercero_id) return error('La compra tiene pagos aplicados a ese proveedor: anúlelos antes de cambiar el proveedor');
      acum = 0;
      cab = {
        tercero_id: t.id, forma, medio, banco_id: bid, subtotal: base, iva, retencion: ret, total: base + iva,
        detalle: [{ descripcion: nombre, cantidad: 1, precio, base: precio, iva: pesos((precio * ivaPct) / 100), cuenta: cl.activo },
          ...adic.map((x) => ({ descripcion: x.descripcion, cantidad: 1, precio: x.valor, base: x.valor, iva: pesos((x.valor * x.iva_pct) / 100), cuenta: cl.activo }))],
      };
    }
    if (residual >= costo && clase !== 'terrenos') abort(400, 'El valor residual debe ser menor que el costo');
    // 1) documento de la compra: mismo número, asiento nuevo
    await db.run('UPDATE documentos SET fecha=?, tercero_id=?, forma=?, medio=?, banco_id=?, referencia=?, subtotal=?, iva=?, retencion=?, total=?, detalle=?, observaciones=? WHERE id=?',
      fecha, cab.tercero_id, cab.forma, cab.medio, cab.banco_id, String(d.referencia || '').trim() || (modo !== 'inicial' ? doc.referencia : codigo) || codigo,
      cab.subtotal, cab.iva, cab.retencion, cab.total, pyDumps(cab.detalle), String(d.observaciones || '').trim() || doc.observaciones, doc.id);
    await reescribirLineas(doc.id, eid, fecha, lineas, cab.tercero_id);
    // 2) hoja de vida
    await db.run(`UPDATE activos SET codigo=?, nombre=?, clase=?, area=?, fecha_compra=?, fecha_uso=?, costo=?, residual=?, vida_meses=?, metodo=?, unidades_total=?,
      acum_inicial=?, ubicacion=?, responsable=? WHERE id=?`, codigo, nombre, clase, area, fecha, fechaUso, costo, residual, vida, met, num(d.unidades_total), acum,
    String(d.ubicacion || '').trim(), String(d.responsable || '').trim(), aid);
    await db.run("UPDATE novedades SET fecha=?, valor=? WHERE activo_id=? AND tipo='alta'", fecha, costo, aid);
    // 3) depreciaciones ya registradas: se recalculan mes por mes con los datos nuevos
    const viejas = await db.all("SELECT dp.* FROM depreciaciones dp JOIN documentos x ON x.id=dp.documento_id WHERE dp.activo_id=? AND x.estado='activo' ORDER BY dp.periodo, dp.id", aid);
    const docsDep = [...new Set(viejas.map((v) => v.documento_id as number))].sort((x, y) => x - y);
    if (docsDep.length) await db.run(`DELETE FROM depreciaciones WHERE activo_id=? AND documento_id IN (${docsDep.map(() => '?').join(',')})`, aid, ...docsDep);
    const cambios = [];
    for (const v of viejas) {
      const an = { ...(await db.get('SELECT * FROM activos WHERE id=?', aid))! };
      let uu = v.unidades;
      if (an.metodo === 'unidades' && uu === null) uu = 0;
      const [cuota, n] = await A.cuotaMes(an, v.periodo, uu);
      if (cuota > 0) await db.run('INSERT INTO depreciaciones(empresa_id,activo_id,periodo,mes_n,unidades,valor,documento_id) VALUES(?,?,?,?,?,?,?)', eid, aid, v.periodo, n, v.unidades, cuota, v.documento_id);
      cambios.push({ periodo: v.periodo, antes: v.valor, ahora: cuota });
    }
    for (const did of docsDep) await rehacerDep(did, eid);
    void u;
    return { ok: true, numero: doc.numero, depreciaciones: cambios };
  }, 'api_editar_todo_activo');

  // ---------------------------------------------------------------- v2.44: clave «compra y depreciación de activos fijos»
  async function afBuscar(libroId: number, codigo: string, desde: string): Promise<[Row | null, number]> {
    const acts = await db.all("SELECT * FROM activos WHERE empresa_id=? AND estado!='anulado' AND fecha_compra>=? ORDER BY id", libroId, desde);
    const pal = AF_PALABRAS[codigo] || [];
    const porNombre = acts.filter((a) => pal.some((p) => String(a.nombre || '').toLowerCase().includes(p)));
    if (porNombre.length) return [porNombre[porNombre.length - 1], porNombre.length];
    const porCod = acts.filter((a) => codNorm(a.codigo) === codNorm(codigo));
    return porCod.length ? [porCod[porCod.length - 1], porCod.length] : [null, 0];
  }

  const compararBase = A.comparar;
  A.comparar = async (c: Ctx | null, ej: Row, libroId: number | null, conClave = false) => {
    const cj = (jl(ej.clave_json || 'null', null) || {}) as Row;
    if (!cj || typeof cj !== 'object' || !cj.activos_fijos) return compararBase(c, ej, libroId, conClave);
    const desde = cj.desde || '2026-11-01';
    const items: Row[] = [];
    const cache = new Map<string, [Row | null, number]>();
    for (const [k, cc] of Object.entries(cj.puntos || {}) as [string, Row][]) {
      const tipo = k[0], resto = k.slice(1);
      const i = resto.indexOf('|');
      const cod = i < 0 ? resto : resto.slice(0, i), per = i < 0 ? '' : resto.slice(i + 1);
      if (!cache.has(cod)) cache.set(cod, libroId ? await afBuscar(libroId, cod, desde) : [null, 0]);
      const [a, n] = cache.get(cod)!;
      let mio: number | null = null;
      if (a) {
        if (tipo === 'a') mio = a.costo;
        else if (tipo === 'm') {
          const r = await db.get("SELECT dp.valor FROM depreciaciones dp JOIN documentos x ON x.id=dp.documento_id WHERE dp.activo_id=? AND dp.periodo=? AND x.estado='activo'", a.id, per);
          mio = r ? r.valor : null;
        } else if (tipo === 'p' && a.documento_id) {
          mio = Number((await db.get("SELECT COALESCE(SUM(total),0) n FROM documentos WHERE aplica_a=? AND estado='activo'", a.documento_id))!.n) || null;
        }
      }
      const ok = mio !== null && Math.abs(mio - cc.valor) <= 1;
      const et = cc.etiqueta + (a ? '' : ' (no encontró el activo)') + (n > 1 ? ` (registrado ${n} veces)` : '');
      const it: Row = { clave: k, etiqueta: et, ok, parte: 'Activos fijos', mio: mio || 0, mio_cant: null };
      if (conClave) [it.correcto, it.correcto_cant] = [cc.valor, null];
      items.push(it);
    }
    const ok = items.filter((x) => x.ok).length;
    return { correctas: ok, total: items.length, items, cuadro: items.length > 0 && ok === items.length };
  };

  // ---------------------------------------------------------------- v1.69: un punto de la clave puede traer "otros" valores aceptados
  const compararV244 = A.comparar;
  A.comparar = async (c: Ctx | null, ej: Row, libroId: number | null, conClave = false) => {
    const r = await compararV244(c, ej, libroId, conClave);
    const cj = jl(ej.clave_json || 'null', null) as Row | null;
    const pts: Row = (cj && typeof cj === 'object' && cj.puntos) || {};
    if (!Object.values(pts).some((p) => p && typeof p === 'object' && Array.isArray(p.otros) && p.otros.length)) return r;
    const items: Row[] = r.items || [];
    for (const it of items) {
      const p = pts[it.clave];
      if (p && !it.ok && it.mio && (p.otros || []).some((o: unknown) => Math.abs(Number(o) - Number(it.mio)) <= 1)) {
        it.ok = true;
        it.otro_valor = true;
      }
    }
    const ok = items.filter((i) => i.ok).length;
    r.correctas = ok;
    r.cuadro = items.length > 0 && ok === items.length;
    return r;
  };

  Object.assign(A, { reescribirLineas, rehacerDep, inferirCompra, afBuscar });
}

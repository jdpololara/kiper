/**
 * inventario.py (2026-11-29): inventario como en un sistema contable real (estilo Alegra): ítems con su kárdex,
 * valor de inventario a una fecha y por bodega, ajustes de varias líneas, bodegas y traslados, categorías con sus
 * cuentas, importar y exportar ítems con Excel. Usa el kárdex del taller; cada movimiento queda en una bodega.
 */
import { db, intentar, type Row } from '@/lib/server/db';
import { escribirExcel, Flotante, type Celda, type Hoja } from '@/lib/server/excel';
import { pyDumps, pyG, pyRound } from '@/lib/server/py';
import { leerExcelSimple } from '@/lib/server/xlsx';
import { abort, ctxActual, error, json, type Ctx } from '@/lib/server/taller-app';
import { ahora, fechaOk, hoy, json as jl, miles, num, pesos, type Activos } from './base';
import { r0 } from './documentos';
import { intONull } from './util';

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
/** Un valor REAL de SQLite: en Python era float (formato #,##0.00 en el Excel). */
const F = (v: unknown): Celda => (v === null || v === undefined ? null : typeof v === 'number' ? new Flotante(v) : (v as Celda));
const r2 = (v: number) => new Flotante(pyRound(v, 2));

export function rutasInventarioMod(A: Activos) {
  const { app } = A;
  const err = (msg: string) => error(msg, 400);
  A.TABLAS_LIBRO.push('bodegas', 'prod_bodega', 'traslados_bod', 'categorias_inv');

  // ------------------------------------------------------------ bodegas: la principal se crea sola
  async function bodegaPrincipal(eid: number) {
    const r = await db.get('SELECT id FROM bodegas WHERE empresa_id=? AND principal=1 ORDER BY id', eid);
    if (r) return r.id as number;
    return (await db.run("INSERT INTO bodegas(empresa_id,nombre,principal,activa,creado) VALUES(?,?,1,1,?) RETURNING id", eid, 'Principal', ahora())).id;
  }
  async function bodegasDe(eid: number) {
    await bodegaPrincipal(eid);
    return db.all('SELECT * FROM bodegas WHERE empresa_id=? ORDER BY principal DESC, nombre', eid);
  }
  // cada movimiento del kárdex queda en una bodega (la que se escogió en el ajuste; si no, la principal)
  const movBase = A.mov;
  A.mov = async (eid: number, pid: number, did: number | null, ...resto: unknown[]) => {
    const kid = await movBase(eid, pid, did, ...resto);
    let bid = (ctxActual()?.cache.get('bodega_id') as number | undefined) ?? null;
    if (!bid && did) {
      const r = await db.get('SELECT bodega_id FROM kardex WHERE documento_id=? AND producto_id=? AND bodega_id IS NOT NULL AND id<>? ORDER BY id LIMIT 1', did, pid, kid);
      bid = r ? r.bodega_id : null;
    }
    if (bid) await db.run('UPDATE kardex SET bodega_id=? WHERE id=?', bid, kid);
    return kid;
  };

  /** {producto_id: {bodega_id: cantidad}} a una fecha (incluye traslados entre bodegas). */
  async function existencias(eid: number, hasta: string | null = null) {
    const bp = await bodegaPrincipal(eid);
    const validas = new Set((await bodegasDe(eid)).map((b) => b.id));
    const out = new Map<number, Map<number, number>>();
    const suma = (p: number, b: number, n: number) => {
      if (!out.has(p)) out.set(p, new Map());
      const d = out.get(p)!;
      d.set(b, (d.get(b) ?? 0) + n);
    };
    for (const r of await db.all(`SELECT producto_id, bodega_id, SUM(ent_cant)-SUM(sal_cant) n FROM kardex WHERE empresa_id=?${hasta ? ' AND fecha<=?' : ''}
      GROUP BY producto_id, bodega_id ORDER BY producto_id, bodega_id NULLS FIRST`, eid, ...(hasta ? [hasta] : []))) {
      suma(r.producto_id, validas.has(r.bodega_id) ? r.bodega_id : bp, Number(r.n) || 0);
    }
    for (const t of await db.all(`SELECT origen, destino, items FROM traslados_bod WHERE empresa_id=? AND estado='activo'${hasta ? ' AND fecha<=?' : ''} ORDER BY id`, eid, ...(hasta ? [hasta] : []))) {
      for (const it of JSON.parse(t.items || '[]') as Row[]) {
        suma(it.producto_id, t.origen, -it.cantidad);
        suma(it.producto_id, t.destino, it.cantidad);
      }
    }
    return out;
  }
  const exObj = (m: Map<number, number> | undefined) => Object.fromEntries([...(m ?? new Map())].map(([k, v]) => [String(k), v]));
  async function saldoA(pid: number, hasta: string): Promise<[number, number]> {
    const r = await db.get('SELECT saldo_cant, saldo_total FROM kardex WHERE producto_id=? AND fecha<=? ORDER BY id DESC LIMIT 1', pid, hasta);
    return r ? [r.saldo_cant, r.saldo_total] : [0, 0];
  }
  const cuentaA = async (eid: number, cuenta: string, hasta: string) => Number((await db.get(`SELECT COALESCE(SUM(a.debito)-SUM(a.credito),0) n FROM asientos a JOIN documentos d ON d.id=a.documento_id
    WHERE a.empresa_id=? AND d.estado='activo' AND a.cuenta=? AND a.fecha<=?`, eid, cuenta, hasta))!.n) || 0;
  const cuentasItem = (p: Row, cats: Map<string, Row>) => {
    const c = cats.get(p.categoria || '') || {};
    return { inventario: c.cuenta_inv || '143505', ventas: c.cuenta_ventas || A.CT.ventas, costo: c.cuenta_costo || A.CT.costo_venta, devoluciones: c.cuenta_dev || '417505' };
  };
  const categorias = async (eid: number) => new Map((await db.all('SELECT * FROM categorias_inv WHERE empresa_id=? ORDER BY id', eid)).map((c) => [c.nombre as string, { ...c }]));
  const excel = (nombre: string, hojas: Hoja[]) => new Response(new Uint8Array(escribirExcel(hojas)), { headers: { 'Content-Type': XLSX, 'Content-Disposition': `attachment; filename="${nombre}.xlsx"` } });

  // ------------------------------------------------------------ Ítems de venta
  app.get('/api/inv/items', async (c) => {
    await A.login(c);
    const eid = (await A.empresaActual(c)).id;
    const ex = await existencias(eid);
    const mins = new Map((await db.all('SELECT producto_id, SUM(minimo) mi, SUM(maximo) ma FROM prod_bodega WHERE empresa_id=? GROUP BY producto_id', eid)).map((r) => [r.producto_id, [r.mi, r.ma]]));
    const prods = A.sinImagen(await db.all('SELECT * FROM productos WHERE empresa_id=? ORDER BY nombre', eid)) as Row[];
    for (const p of prods) {
      p.costo_prom = p.stock ? p.valor / p.stock : p.costo || 0;
      [p.minimo, p.maximo] = mins.get(p.id) ?? [null, null];
      p.bajo_minimo = p.minimo !== null && p.minimo !== undefined && (p.stock || 0) < p.minimo;
      p.por_bodega = exObj(ex.get(p.id));
    }
    const cats = [...new Set([...prods.filter((p) => p.categoria).map((p) => p.categoria as string), ...(await categorias(eid)).keys()])].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    return json({ items: prods, metodo: await A.metodoInv(eid), bodegas: await bodegasDe(eid), categorias: cats });
  }, 'inv_items');

  app.get('/api/inv/items/<int:pid>', async (c) => {
    await A.login(c);
    const pid = Number(c.params.pid);
    const eid = (await A.empresaActual(c)).id;
    const p: Row = { ...(await A.productoDe(eid, pid)) };
    delete p.imagen;
    const ex = (await existencias(eid)).get(pid) ?? new Map<number, number>();
    const cfg = new Map((await db.all('SELECT * FROM prod_bodega WHERE producto_id=? ORDER BY id', pid)).map((r) => [r.bodega_id, r]));
    const bods: Row[] = [];
    for (const b of await bodegasDe(eid)) {
      const k = cfg.get(b.id) || {};
      const ini = b.principal ? Number((await db.get("SELECT COALESCE(SUM(ent_cant),0) n FROM kardex WHERE producto_id=? AND tipo='SI'", pid))!.n) : 0;
      bods.push({ id: b.id, nombre: b.nombre, principal: b.principal, inicial: ini, actual: ex.get(b.id) ?? 0, minimo: k.minimo ?? null, maximo: k.maximo ?? null });
    }
    const movs = await db.all('SELECT k.*, d.numero, d.tipo doc_tipo, d.estado FROM kardex k LEFT JOIN documentos d ON d.id=k.documento_id WHERE k.producto_id=? ORDER BY k.id', pid);
    for (const m of movs) m.capas = JSON.parse(m.capas || '[]');
    const docs = await db.all(`SELECT DISTINCT d.id, d.tipo, d.numero, d.fecha, d.total, d.estado, t.nombre tercero FROM kardex k
      JOIN documentos d ON d.id=k.documento_id LEFT JOIN terceros t ON t.id=d.tercero_id WHERE k.producto_id=? ORDER BY d.fecha, d.id`, pid);
    const tot = { compras: 0, ventas: 0, devoluciones: 0, ajustes: 0 };
    for (const m of movs) {
      if (m.anulado) continue;
      const t = m.tipo || '';
      if (t === 'Compra' || t === 'Flete') tot.compras += m.ent_cant;
      else if (t === 'Venta') tot.ventas += m.sal_cant;
      else if (t.startsWith('Dev')) tot.devoluciones += m.ent_cant - m.sal_cant;
      else if (['Ajuste +', 'Ajuste -', 'Faltante', 'Sobrante'].includes(t)) tot.ajustes += m.ent_cant - m.sal_cant;
    }
    p.costo_prom = p.stock ? p.valor / p.stock : p.costo || 0;
    return json({ item: p, metodo: await A.metodoInv(eid), bodegas: bods, movimientos: movs, documentos: docs, cuentas: cuentasItem(p, await categorias(eid)), totales: tot });
  }, 'inv_item');

  app.put('/api/inv/items/<int:pid>', async (c) => {
    await A.login(c);
    const pid = Number(c.params.pid);
    const eid = (await A.empresaActual(c)).id;
    A.exige(c, 'maestros');
    await A.productoDe(eid, pid);
    const d = await c.json<Row>();
    const sets: [string, unknown][] = [];
    for (const k of ['descripcion', 'categoria', 'unidad']) if (k in d) sets.push([k, String(d[k] || '').trim() || null]);
    if ('activo' in d) sets.push(['activo', d.activo ? 1 : 0]);
    if (sets.length) await db.run('UPDATE productos SET ' + sets.map(([k]) => `${k}=?`).join(',') + ' WHERE id=? AND empresa_id=?', ...sets.map(([, v]) => v), pid, eid);
    for (const b of (d.bodegas || []) as Row[]) {
      const mi = b.minimo === null || b.minimo === undefined || b.minimo === '' ? null : num(b.minimo);
      const ma = b.maximo === null || b.maximo === undefined || b.maximo === '' ? null : num(b.maximo);
      await db.run(`INSERT INTO prod_bodega(empresa_id,producto_id,bodega_id,minimo,maximo) VALUES(?,?,?,?,?)
        ON CONFLICT(producto_id,bodega_id) DO UPDATE SET minimo=excluded.minimo, maximo=excluded.maximo`, eid, pid, intONull(b.id), mi, ma);
    }
    return { ok: true };
  }, 'inv_item_editar');

  async function kardexFilas(pid: number) {
    const filas: Celda[][] = [['#Fecha', 'Documento', 'Detalle', 'Entrada cant.', 'Entrada c/u', 'Entrada total', 'Salida cant.', 'Salida c/u', 'Salida total',
      'Saldo cant.', 'Saldo costo unitario', 'Saldo total']];
    for (const m of await db.all('SELECT k.*, d.numero FROM kardex k LEFT JOIN documentos d ON d.id=k.documento_id WHERE k.producto_id=? ORDER BY k.id', pid)) {
      filas.push([m.fecha, m.numero || '', `${m.tipo} ${m.detalle || ''}` + (m.anulado ? ' (anulado)' : ''),
        m.ent_cant ? F(m.ent_cant) : null, m.ent_cant ? r2(m.ent_cu) : null, m.ent_total ? F(m.ent_total) : null,
        m.sal_cant ? F(m.sal_cant) : null, m.sal_cant ? r2(m.sal_cu) : null, m.sal_total ? F(m.sal_total) : null,
        F(m.saldo_cant), m.saldo_cant ? r2(m.saldo_total / m.saldo_cant) : 0, F(m.saldo_total)]);
    }
    return filas;
  }
  app.get('/api/inv/items/<int:pid>/kardex.xlsx', async (c) => {
    await A.login(c);
    const pid = Number(c.params.pid);
    const e = await A.empresaActual(c);
    const p = await A.productoDe(e.id, pid);
    const met = (await A.metodoInv(e.id)) === 'peps' ? 'PEPS' : 'Promedio ponderado';
    const filas: Celda[][] = [['#' + e.nombre], [`#Kárdex ${p.codigo || ''} ${p.nombre}`], [`Método: ${met} · Unidad: ${p.unidad || 'unidad'} · Valores sin IVA`], [], ...(await kardexFilas(pid))];
    return excel(`Kardex_${String(p.codigo || p.nombre).slice(0, 20)}`, [['Kárdex', filas, [11, 12, 34, 10, 12, 14, 10, 12, 14, 10, 14, 14]]]);
  }, 'inv_kardex_excel');

  // ------------------------------------------------------------ Valor de inventario (a una fecha, por bodega)
  async function valor(eid: number, hasta: string, bodega: number | null) {
    const ex = await existencias(eid, hasta);
    const out: Row[] = [];
    for (const p of await db.all('SELECT id, codigo, nombre, unidad, categoria, deterioro, activo FROM productos WHERE empresa_id=? ORDER BY nombre', eid)) {
      let [cant, tot] = await saldoA(p.id, hasta);
      const cu = cant ? tot / cant : 0;
      let cantInt = false; // .get(bodega, 0) de Python: el 0 por defecto es entero (en el Excel sale sin decimales)
      if (bodega) {
        const x = ex.get(p.id)?.get(bodega);
        cantInt = x === undefined;
        cant = x ?? 0;
        tot = r0(cant * cu);
      }
      out.push({ ...p, cantidad: cant, costo_prom: cu, total: tot, _cant_int: cantInt });
    }
    return out;
  }
  app.get('/api/inv/valor', async (c) => {
    await A.login(c);
    const eid = (await A.empresaActual(c)).id;
    const hasta = fechaOk(c.args.get('hasta') || hoy());
    const bodega = intONull(c.args.get('bodega'));
    const filas = await valor(eid, hasta, bodega);
    for (const f of filas) delete f._cant_int;
    return json({ filas, hasta, bodega, bodegas: await bodegasDe(eid), metodo: await A.metodoInv(eid), total: filas.reduce((s, f) => s + f.total, 0),
      cuenta_1435: await cuentaA(eid, '143505', hasta), deterioro: -(await cuentaA(eid, '149905', hasta)) });
  }, 'inv_valor');
  app.get('/api/inv/valor.xlsx', async (c) => {
    await A.login(c);
    const e = await A.empresaActual(c);
    const hasta = fechaOk(c.args.get('hasta') || hoy());
    const bodega = intONull(c.args.get('bodega'));
    const bn = (await bodegasDe(e.id)).find((b) => b.id === bodega)?.nombre ?? 'Todas';
    const filas: Celda[][] = [['#' + e.nombre], ['#Valor de inventario'], [`Con corte a ${hasta} · Bodega: ${bn} · Método: ${(await A.metodoInv(e.id)) === 'peps' ? 'PEPS' : 'Promedio ponderado'}`], [],
      ['#Código', 'Ítem', 'Categoría', 'Cantidad', 'Unidad', 'Estado', 'Costo unitario', 'Total']];
    let tot = 0;
    for (const f of await valor(e.id, hasta, bodega)) {
      filas.push([f.codigo || '', f.nombre, f.categoria || '', f._cant_int ? 0 : F(f.cantidad), f.unidad || 'unidad', f.activo ? 'Activo' : 'Inactivo', r2(f.costo_prom), F(f.total)]);
      tot += f.total;
    }
    filas.push(['#Total', null, null, null, null, null, null, new Flotante(tot)]);
    return excel(`Valor_inventario_${hasta}`, [['Valor de inventario', filas, [10, 36, 16, 10, 10, 10, 14, 16]]]);
  }, 'inv_valor_excel');

  // ------------------------------------------------------------ Ajustes de inventario (varias líneas, + o −)
  app.post('/api/inv/ajustes', async (c) => {
    const u = await A.login(c);
    const eid = (await A.empresaActual(c)).id;
    A.exige(c, 'inventario');
    const d = await c.json<Row>();
    const fecha = fechaOk(d.fecha || hoy());
    const bodega = intONull(d.bodega_id || (await bodegaPrincipal(eid)))!;
    if (!(await db.get('SELECT 1 FROM bodegas WHERE id=? AND empresa_id=?', bodega, eid))) return err('Escoja la bodega');
    const lineasIn = ((d.items || []) as Row[]).filter((x) => num(x.cantidad) > 0 && x.producto_id);
    if (!lineasIn.length) return err('Agregue al menos un ítem con cantidad');
    const ex = await existencias(eid);
    c.cache.set('bodega_id', bodega);
    const [did, numero] = await A.crearDocumento(c, eid, 'AJ', fecha, [{ cuenta: '143505', concepto: 'temporal', debito: 1 }, { cuenta: '143505', concepto: 'temporal', credito: 1 }],
      u.id, { total: 0 }, String(d.observaciones || '').trim() || null, 'Ajuste de inventario');
    await db.run('DELETE FROM asientos WHERE documento_id=?', did);
    const items: Row[] = [];
    let totalAj = 0;
    for (const x of lineasIn) {
      const p = await A.productoDe(eid, x.producto_id);
      const cant = num(x.cantidad);
      const sube = x.tipo !== '-';
      const antes = ex.get(p.id)?.get(bodega) ?? 0;
      let v: number, lin: [string, number, number, string][];
      if (sube) {
        const cu = num(x.costo) || (p.stock ? p.valor / p.stock : p.costo || 0);
        if (cu <= 0) abort(400, `Escriba el costo unitario de ${p.nombre}`);
        v = await A.kxEntrada(eid, p.id, did, fecha, 'Ajuste +', `${numero} aumento`, cant, r0(cant * cu));
        lin = [['143505', v, 0, `Ajuste: aumento de ${pyG(cant)} ${p.nombre}`], ['425035', 0, v, `Sobrante de inventario ${p.nombre}`]];
      } else {
        if (cant > antes + 1e-9) abort(400, `En la bodega escogida hay ${pyG(antes)} de ${p.nombre}: no se pueden sacar ${pyG(cant)}`);
        [v] = await A.kxSalida(eid, p.id, did, fecha, 'Ajuste -', `${numero} disminución`, cant);
        lin = [['529595', v, 0, `Faltante de inventario ${p.nombre}`], ['143505', 0, v, `Ajuste: disminución de ${pyG(cant)} ${p.nombre}`]];
      }
      for (const [cta, deb, cre, txt] of lin) await db.run('INSERT INTO asientos(documento_id,empresa_id,fecha,cuenta,concepto,debito,credito) VALUES(?,?,?,?,?,?,?)', did, eid, fecha, cta, txt, deb, cre);
      items.push({ producto_id: p.id, codigo: p.codigo, nombre: p.nombre, tipo: sube ? '+' : '-', cantidad: cant, cantidad_antes: antes,
        cantidad_final: antes + (sube ? cant : -cant), precio: v / cant, base: v, iva: 0, iva_pct: 0 });
      totalAj += sube ? v : -v;
    }
    const bn = (await db.get('SELECT nombre FROM bodegas WHERE id=?', bodega))!.nombre;
    await db.run('UPDATE documentos SET detalle=?, total=? WHERE id=?', pyDumps({ clase: 'ajuste', bodega_id: bodega, bodega: bn, items }), items.reduce((s, i) => s + i.base, 0), did);
    return { ok: true, id: did, numero, total_ajustado: totalAj };
  }, 'inv_ajuste');

  // ------------------------------------------------------------ Bodegas y traslados
  app.get('/api/inv/bodegas', async (c) => {
    await A.login(c);
    const eid = (await A.empresaActual(c)).id;
    const ex = await existencias(eid);
    const bods = await bodegasDe(eid);
    const vals = new Map((await db.all('SELECT id, valor, stock FROM productos WHERE empresa_id=?', eid)).map((p) => [p.id, p.stock ? p.valor / p.stock : 0]));
    for (const b of bods) {
      b.items = [...ex.values()].filter((d) => Math.abs(d.get(b.id) ?? 0) > 1e-9).length;
      b.valor = r0([...ex].reduce((s, [pid, d]) => s + (d.get(b.id) ?? 0) * (vals.get(pid) ?? 0), 0));
    }
    const tras = await db.all('SELECT * FROM traslados_bod WHERE empresa_id=? ORDER BY id DESC', eid);
    const nb = new Map(bods.map((b) => [b.id, b.nombre]));
    for (const t of tras) {
      t.items = JSON.parse(t.items || '[]');
      t.origen_nombre = nb.get(t.origen) ?? '?';
      t.destino_nombre = nb.get(t.destino) ?? '?';
    }
    return json({ bodegas: bods, traslados: tras });
  }, 'inv_bodegas');
  const guardarBodega = async (c: Ctx) => {
    await A.login(c);
    let bid = c.params.bid ? Number(c.params.bid) : null;
    const e = await A.empresaActual(c);
    A.exige(c, 'inventario');
    const d = await c.json<Row>();
    const nombre = String(d.nombre || '').trim();
    if (!nombre) return err('Escriba el nombre de la bodega');
    await bodegaPrincipal(e.id);
    if (bid) {
      await db.run('UPDATE bodegas SET nombre=?, direccion=?, observaciones=?, activa=? WHERE id=? AND empresa_id=?', nombre, d.direccion ?? null, d.observaciones ?? null, d.activa === false ? 0 : 1, bid, e.id);
    } else {
      bid = (await db.run('INSERT INTO bodegas(empresa_id,nombre,direccion,observaciones,principal,activa,creado) VALUES(?,?,?,?,0,1,?) RETURNING id', e.id, nombre, d.direccion ?? null, d.observaciones ?? null, ahora())).id;
    }
    return { ok: true, id: bid };
  };
  app.post('/api/inv/bodegas', guardarBodega, 'inv_bodega_nueva');
  app.put('/api/inv/bodegas/<int:bid>', guardarBodega, 'inv_bodega_editar');

  app.post('/api/inv/traslados', async (c) => {
    const u = await A.login(c);
    const eid = (await A.empresaActual(c)).id;
    A.exige(c, 'inventario');
    const d = await c.json<Row>();
    const o = intONull(d.origen || 0) ?? 0, de = intONull(d.destino || 0) ?? 0;
    const validas = new Map((await bodegasDe(eid)).map((b) => [b.id, b.nombre]));
    if (!validas.has(o) || !validas.has(de) || o === de) return err('Escoja una bodega de origen y otra de destino');
    const ex = await existencias(eid);
    const items: Row[] = [];
    for (const x of (d.items || []) as Row[]) {
      const cant = num(x.cantidad);
      if (cant <= 0 || !x.producto_id) continue;
      const p = await A.productoDe(eid, x.producto_id);
      const hay = ex.get(p.id)?.get(o) ?? 0;
      if (cant > hay + 1e-9) return err(`En ${validas.get(o)} hay ${pyG(hay)} de ${p.nombre}: no se pueden trasladar ${pyG(cant)}`);
      items.push({ producto_id: p.id, codigo: p.codigo, nombre: p.nombre, cantidad: cant });
    }
    if (!items.length) return err('Agregue al menos un ítem con cantidad');
    const n = Number((await db.get('SELECT COUNT(*) n FROM traslados_bod WHERE empresa_id=?', eid))!.n) + 1;
    const numero = `TB-${String(n).padStart(4, '0')}`;
    const tid = (await db.run('INSERT INTO traslados_bod(empresa_id,numero,fecha,origen,destino,items,observaciones,usuario_id,creado) VALUES(?,?,?,?,?,?,?,?,?) RETURNING id',
      eid, numero, fechaOk(d.fecha || hoy()), o, de, pyDumps(items), String(d.observaciones || '').trim() || null, u.id, ahora())).id;
    return { ok: true, id: tid, numero };
  }, 'inv_traslado');
  app.post('/api/inv/traslados/<int:tid>/anular', async (c) => {
    await A.login(c);
    const e = await A.empresaActual(c);
    A.exige(c, 'inventario');
    await db.run("UPDATE traslados_bod SET estado='anulado' WHERE id=? AND empresa_id=?", Number(c.params.tid), e.id);
    return { ok: true };
  }, 'inv_traslado_anular');

  // ------------------------------------------------------------ Categorías (con sus cuentas)
  app.get('/api/inv/categorias', async (c) => {
    await A.login(c);
    const eid = (await A.empresaActual(c)).id;
    const cats = await categorias(eid);
    const cuenta = new Map<string, number>();
    for (const r of await db.all('SELECT categoria FROM productos WHERE empresa_id=? AND categoria IS NOT NULL', eid)) cuenta.set(r.categoria, (cuenta.get(r.categoria) ?? 0) + 1);
    const out = [...new Set([...cats.keys(), ...cuenta.keys()])].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
      .map((nom) => ({ ...(cats.get(nom) || { id: null, nombre: nom }), items: cuenta.get(nom) ?? 0 }));
    return json({ categorias: out, defecto: { inventario: '143505', ventas: A.CT.ventas, costo: A.CT.costo_venta, devoluciones: '417505' } });
  }, 'inv_categorias');
  const guardarCategoria = async (c: Ctx) => {
    await A.login(c);
    let cid = c.params.cid ? Number(c.params.cid) : null;
    const eid = (await A.empresaActual(c)).id;
    A.exige(c, 'maestros');
    const d = await c.json<Row>();
    const nombre = String(d.nombre || '').trim().slice(0, 40);
    if (!nombre) return err('Escriba el nombre de la categoría');
    const vals = [nombre, String(d.descripcion || '').trim() || null, d.cuenta_inv || null, d.cuenta_ventas || null, d.cuenta_costo || null, d.cuenta_dev || null];
    if (cid) {
      const viejo = await db.get('SELECT nombre FROM categorias_inv WHERE id=? AND empresa_id=?', cid, eid);
      if (!viejo) abort(404);
      await db.run('UPDATE categorias_inv SET nombre=?, descripcion=?, cuenta_inv=?, cuenta_ventas=?, cuenta_costo=?, cuenta_dev=? WHERE id=?', ...vals, cid);
      await db.run('UPDATE productos SET categoria=? WHERE empresa_id=? AND categoria=?', nombre, eid, viejo.nombre);
    } else {
      cid = (await db.run('INSERT INTO categorias_inv(nombre,descripcion,cuenta_inv,cuenta_ventas,cuenta_costo,cuenta_dev,empresa_id,creado) VALUES(?,?,?,?,?,?,?,?) RETURNING id', ...vals, eid, ahora())).id;
    }
    for (const pid of (d.productos || []) as unknown[]) await db.run('UPDATE productos SET categoria=? WHERE id=? AND empresa_id=?', nombre, intONull(pid), eid);
    return { ok: true, id: cid };
  };
  app.post('/api/inv/categorias', guardarCategoria, 'inv_categoria_nueva');
  app.put('/api/inv/categorias/<int:cid>', guardarCategoria, 'inv_categoria_editar');
  app.delete('/api/inv/categorias/<int:cid>', async (c) => {
    await A.login(c);
    const cid = Number(c.params.cid);
    const e = await A.empresaActual(c);
    A.exige(c, 'maestros');
    const r = await db.get('SELECT nombre FROM categorias_inv WHERE id=? AND empresa_id=?', cid, e.id);
    if (r) {
      await db.run('UPDATE productos SET categoria=NULL WHERE empresa_id=? AND categoria=?', e.id, r.nombre);
      await db.run('DELETE FROM categorias_inv WHERE id=?', cid);
    }
    return { ok: true };
  }, 'inv_categoria_borrar');

  // ------------------------------------------------------------ Gestión de ítems: plantilla, importar y exportar con Excel
  const COLS = ['Código', 'Nombre', 'Precio de venta', 'IVA %', 'Unidad', 'Categoría', 'Cantidad inicial', 'Costo unitario'];
  app.get('/api/inv/plantilla.xlsx', async (c) => {
    await A.login(c);
    const filas: Celda[][] = [['#Ítems para importar'], ['Una fila por ítem. Si escribe cantidad inicial y costo unitario se registra el inventario inicial (143505 contra 310505) y se abre su kárdex.'], [],
      ['#' + COLS[0], ...COLS.slice(1)], ['T-01', 'Termo de acero 500 ml', 35000, 19, 'unidad', 'Hogar', 20, 18000], ['T-02', 'Termo infantil 350 ml', 28000, 19, 'unidad', 'Hogar', null, null]];
    return excel('Plantilla_items', [['Ítems', filas, [10, 34, 14, 8, 10, 14, 14, 14]]]);
  }, 'inv_plantilla');
  app.get('/api/inv/items.xlsx', async (c) => {
    await A.login(c);
    const e = await A.empresaActual(c);
    const filas: Celda[][] = [['#' + e.nombre], ['#Ítems de venta'], [`Generado el ${ahora()}`], [],
      ['#Código', 'Nombre', 'Precio de venta', 'IVA %', 'Unidad', 'Categoría', 'Existencias', 'Costo unitario', 'Valor', 'Estado']];
    for (const p of await db.all('SELECT * FROM productos WHERE empresa_id=? ORDER BY nombre', e.id)) {
      filas.push([p.codigo || '', p.nombre, F(p.precio), F(p.iva), p.unidad || 'unidad', p.categoria || '', F(p.stock), p.stock ? r2(p.valor / p.stock) : null, F(p.valor), p.activo ? 'Activo' : 'Inactivo']);
    }
    return excel('Items_de_venta', [['Ítems', filas, [10, 34, 14, 8, 10, 14, 12, 14, 14, 10]]]);
  }, 'inv_items_excel');

  app.post('/api/inv/importar', async (c) => {
    const u = await A.login(c);
    const e = await A.empresaActual(c);
    A.exige(c, 'maestros');
    const eid = e.id;
    let form: FormData;
    try {
      form = await c.form();
    } catch {
      form = new FormData(); // sin multipart: request.files queda vacío
    }
    const f = form.get('archivo');
    if (!f || typeof f === 'string') return err('Escoja el archivo de Excel');
    let hojas: ReturnType<typeof leerExcelSimple>;
    try {
      hojas = leerExcelSimple(new Uint8Array(await f.arrayBuffer()));
    } catch {
      return err('No se pudo leer el archivo. Use la plantilla en Excel (.xlsx).');
    }
    const filas = hojas.length ? hojas[0][1] : [];
    const txt = (c0: unknown) => (c0 === null || c0 === undefined || c0 === '' ? '' : typeof c0 === 'number' && Number.isInteger(c0) ? String(c0) : String(c0));
    const enc = filas.findIndex((r) => r.some((c0) => txt(c0).trim().toLowerCase() === 'nombre'));
    if (enc < 0) return err('No encontré la fila de títulos (debe tener una columna «Nombre»). Use la plantilla.');
    const tit = filas[enc].map((c0) => txt(c0).trim().toLowerCase());
    const col = (...nombres: string[]) => {
      const i = tit.findIndex((t) => nombres.some((n) => t.startsWith(n)));
      return i < 0 ? null : i;
    };
    const [ic, inom, ipre, iiva, iun, icat, ican, icos] = [col('código', 'codigo'), col('nombre'), col('precio'), col('iva'), col('unidad'), col('categor'), col('cantidad'), col('costo')];
    const fecha = fechaOk(form.get('fecha') || e.fecha_inicio || hoy());
    const creados: string[] = [], saltados: string[] = [], errores: string[] = [];
    const existentes = new Set((await db.all('SELECT codigo FROM productos WHERE empresa_id=?', eid)).filter((r) => r.codigo).map((r) => String(r.codigo).trim().toUpperCase()));
    const v = (r: unknown[], i: number | null) => (i !== null && i < r.length ? r[i] : null);
    for (let k = enc + 1; k < filas.length; k++) {
      const r = filas[k], n = k + 1;
      const nombre = txt(v(r, inom)).trim();
      if (!nombre) continue;
      const cod = txt(v(r, ic)).trim();
      if (cod && existentes.has(cod.toUpperCase())) {
        saltados.push(`Fila ${n}: ${cod} ya existe`);
        continue;
      }
      // cada fila en su propio SAVEPOINT: si una falla, las demás siguen (en Python el error de una fila no tumbaba las otras)
      let msg = '';
      const hecho = await intentar(async () => {
        try {
          const cant = num(v(r, ican)), costo = num(v(r, icos));
          const pid = (await db.run('INSERT INTO productos(codigo,nombre,precio,iva,unidad,categoria,empresa_id) VALUES(?,?,?,?,?,?,?) RETURNING id',
            cod, nombre, pesos(v(r, ipre)), num(v(r, iiva), 19), txt(v(r, iun) || 'unidad').trim() || 'unidad', txt(v(r, icat)).trim() || null, eid)).id;
          if (cant > 0 && costo > 0) {
            const val = pesos(cant * costo);
            const [did] = await A.crearDocumento(c, eid, 'CC', fecha, [{ cuenta: '143505', concepto: `Inventario inicial ${nombre}`, debito: val },
              { cuenta: '310505', concepto: `Aporte en mercancías ${nombre}`, credito: val }], u.id, { total: val }, `Inventario inicial: ${pyG(cant)} un. de ${nombre} a ${miles(costo)}`, 'INV. INICIAL');
            await A.kxEntrada(eid, pid, did, fecha, 'SI', 'Saldo inicial', cant, val);
          }
          return true;
        } catch (ex) {
          msg = (ex as { mensaje?: string }).mensaje ?? (ex as Error).message;
          throw ex;
        }
      }, false);
      if (!hecho) {
        errores.push(`Fila ${n}: ${msg}`);
        continue;
      }
      creados.push(nombre);
      if (cod) existentes.add(cod.toUpperCase());
    }
    return { ok: true, creados, saltados, errores };
  }, 'inv_importar');

  // ------------------------------------------------------------ capa educativa: el kárdex del ítem frente a la clave
  app.get('/api/inv/items/<int:pid>/clave', async (c) => {
    const u = await A.login(c);
    const pid = Number(c.params.pid);
    const e = await A.empresaActual(c);
    const p = await A.productoDe(e.id, pid);
    const instr = u.role === 'instructor';
    const norm = (k: unknown) => String(k ?? '').replace(/[\s\-_.]+/g, '').toUpperCase(); // _cod_norm
    const xs = e.ejercicio_id ? await db.all('SELECT * FROM ejercicios WHERE id=?', e.ejercicio_id) : await A.ejerciciosDe(c, A.gid(e), !instr);
    const mios = new Set([norm(p.codigo || ''), norm(p.nombre)]);
    const out: Row[] = [];
    for (const ej of xs as Row[]) {
      const pts = ((await A.clavePuntos(c, ej)) || {}) as Row;
      const k = Object.keys(pts).find((k0) => k0.slice(0, 1) === 'k' && mios.has(norm(k0.slice(1))));
      if (!k) continue;
      const cv = pts[k];
      const [cant, tot] = await saldoA(pid, ej.hasta);
      const cantOk = cv.cant === null || cv.cant === undefined || Math.abs((cv.cant || 0) - cant) < 1e-6;
      const it: Row = { ejercicio: ej.titulo, hasta: ej.hasta, ok: Math.abs((cv.valor || 0) - tot) <= 1 && cantOk, mio_cant: cant, mio_valor: tot, cant_ok: cantOk };
      if (instr) Object.assign(it, { clave_cant: cv.cant ?? null, clave_valor: cv.valor ?? null });
      out.push(it);
    }
    return json({ comparaciones: out, instructor: instr });
  }, 'inv_item_clave');

  Object.assign(A, { invExistencias: existencias, bodegaPrincipal });
  void jl;
}

/** activos_app.py líneas 5317-5477: devoluciones en ventas y compras (con kárdex) y ajustes de inventario (toma física y deterioro). */
import { db, type Row } from '@/lib/server/db';
import { pyDumps, pyG, pyRound } from '@/lib/server/py';
import { abort, type Ctx } from '@/lib/server/taller-app';
import { fechaOk, hoy, json as jl, num, pesos, type Activos } from './base';
import { r0 } from './documentos';

export function rutasDevoluciones(A: Activos) {
  async function yaDevuelto(fid: number, pid: number) {
    let tot = 0;
    for (const r of await db.all("SELECT detalle FROM documentos WHERE aplica_a=? AND tipo IN ('NCV','NCC') AND estado='activo' ORDER BY id", fid)) {
      for (const it of (jl(r.detalle || '[]', []) || []) as Row[]) if (it.producto_id === pid) tot += it.cantidad;
    }
    return tot;
  }

  /** NCV: el cliente nos devuelve mercancía. NCC: devolvemos mercancía al proveedor. */
  async function registrarDevolucion(c: Ctx, eid: number, tipo: string, d: Row, uid: number): Promise<[number, string]> {
    const fecha = fechaOk(d.fecha || hoy());
    const f = await db.get("SELECT * FROM documentos WHERE id=? AND empresa_id=? AND estado='activo'", d.aplica_a ?? null, eid);
    if (!f || (tipo === 'NCV' && !['FV', 'POS'].includes(f.tipo)) || (tipo === 'NCC' && !['FC', 'DS'].includes(f.tipo))) abort(400, 'Escoja la factura de la que se devuelve la mercancía');
    const det = jl(f.detalle || '[]', []) as Row;
    const fitems: Row[] = det && !Array.isArray(det) && typeof det === 'object' ? det.items || [] : (det as unknown as Row[]) || [];
    const t = (await A.terceroOk(eid, f.tercero_id))!;
    const items: Row[] = [];
    let baseT = 0, ivaT = 0, retT = 0;
    for (const it of Array.isArray(d.items) ? d.items : []) {
      const cant = num(it.cantidad);
      if (cant <= 0) continue;
      const pid = Math.trunc(Number(it.producto_id || 0)) || 0;
      const fi = fitems.find((x) => x.producto_id === pid && (x.clase ?? 'mercancia') === 'mercancia');
      if (!fi) abort(400, 'Ese producto no está en la factura');
      const quedan = fi.cantidad - (await yaDevuelto(f.id, fi.producto_id));
      if (cant > quedan + 1e-9) abort(400, `No puede devolver más de lo facturado de ${fi.nombre} (quedan ${pyG(quedan)})`);
      const base = pesos((fi.base * cant) / fi.cantidad);
      const vIva = pesos((base * fi.iva_pct) / 100);
      const retPct = f.subtotal ? ((f.retencion || 0) / f.subtotal) * 100 : 0;
      const ret = pesos((base * retPct) / 100);
      items.push({
        producto_id: fi.producto_id, nombre: fi.nombre, cantidad: cant, precio: fi.precio ?? null, base, iva: vIva, iva_pct: fi.iva_pct, retencion: ret,
        costo_unit: tipo === 'NCV' ? fi.costo_unit ?? null : base / cant, consumo: fi.consumo ?? null,
      });
      baseT += base;
      ivaT += vIva;
      retT += ret;
    }
    if (!items.length) abort(400, 'Escriba la cantidad que se devuelve');
    const neto = baseT + ivaT - retT;
    let medio: string | null = null, bancoId: number | null = null, contra: Row;
    if (f.forma === 'credito') contra = { cuenta: tipo === 'NCV' ? '130505' : '220505' };
    else {
      medio = d.medio || 'banco';
      const [cta, b] = await A.cuentaMedio(eid, medio!, d.banco_id);
      bancoId = b;
      contra = { cuenta: cta, banco_id: bancoId };
    }
    let lineas: Row[];
    if (tipo === 'NCV') {
      lineas = [{ cuenta: '417505', concepto: `Devolución de ${f.numero}`, debito: baseT }];
      if (ivaT) lineas.push({ cuenta: A.CT.iva_gen, concepto: 'IVA de la devolución', debito: ivaT });
      if (retT) lineas.push({ cuenta: '135515', concepto: 'Reverso retención que nos practicaron', credito: retT });
      lineas.push({ ...contra, concepto: `Devolución ${t.nombre}`, credito: neto });
    } else {
      lineas = [{ ...contra, concepto: `Devolución a ${t.nombre}`, debito: neto }];
      if (retT) lineas.push({ cuenta: '236540', concepto: 'Reverso de la retención', debito: retT });
      lineas.push({ cuenta: '143505', concepto: `Devolución de mercancía ${f.numero}`, credito: baseT });
      if (ivaT) lineas.push({ cuenta: A.CT.iva_desc, concepto: 'Reverso IVA descontable', credito: ivaT });
    }
    const cab = { tercero_id: t.id, forma: f.forma, medio, banco_id: bancoId, subtotal: baseT, iva: ivaT, retencion: 0, total: neto, aplica_a: f.forma === 'credito' ? f.id : null, detalle: items };
    const obs = String(d.observaciones || '').trim() || `Devolución de la factura ${f.numero} ${f.referencia || ''}`.trim();
    const [did, numero] = await A.crearDocumento(c, eid, tipo, fecha, lineas, uid, cab, obs, f.numero);
    if (f.forma !== 'credito') await db.run('UPDATE documentos SET aplica_a=? WHERE id=?', f.id, did);
    let costoT = 0;
    for (const it of items) {
      if (tipo === 'NCV') {
        const cu = it.costo_unit || 0;
        let consumo: number[][] | null = null, total: number;
        if ((await A.metodoInv(eid)) === 'peps' && it.consumo && it.consumo.length) {
          // vuelven las unidades de las primeras capas que salieron, hasta completar la cantidad
          let falta = it.cantidad;
          consumo = [];
          for (const [cc, v] of it.consumo as number[][]) {
            if (falta <= 0) break;
            const tt = Math.min(falta, cc);
            consumo.push([tt, tt === cc ? v : r0((v * tt) / cc)]);
            falta -= tt;
          }
          total = consumo.reduce((s, [, v]) => s + v, 0);
        } else total = r0(it.cantidad * cu);
        await A.kxEntrada(eid, it.producto_id, did, fecha, 'Dev. venta', `${numero} ${t.nombre}`, it.cantidad, total, consumo);
        it.costo = total;
        costoT += total;
      } else await A.kxSalida(eid, it.producto_id, did, fecha, 'Dev. compra', `${numero} ${t.nombre}`, it.cantidad, it.costo_unit);
    }
    if (tipo === 'NCV' && costoT) {
      for (const [cta, deb, cre, txt] of [['143505', costoT, 0, 'Vuelve la mercancía al inventario al costo'], [A.CT.costo_venta, 0, costoT, 'Menor costo de ventas']] as [string, number, number, string][]) {
        await db.run('INSERT INTO asientos(documento_id,empresa_id,fecha,cuenta,tercero_id,concepto,debito,credito) VALUES(?,?,?,?,?,?,?,?)', did, eid, fecha, cta, t.id, txt, deb, cre);
      }
    }
    await db.run('UPDATE documentos SET detalle=? WHERE id=?', pyDumps(items), did);
    return [did, numero];
  }

  // ================================================================ ajustes de inventario: toma física y deterioro
  async function registrarAjuste(c: Ctx, eid: number, d: Row, uid: number): Promise<[number, string]> {
    const fecha = fechaOk(d.fecha || hoy());
    const p = await A.productoDe(eid, d.producto_id);
    const clase = d.clase;
    if (clase === 'toma') {
      const contado = num(d.contado, -1);
      if (contado < 0) abort(400, 'Escriba la cantidad contada en la toma física');
      const dif = pyRound(contado - (p.stock || 0), 6);
      if (dif === 0) abort(400, 'No hay diferencia entre el kárdex y la toma física');
      const [did, numero] = await A.crearDocumento(c, eid, 'AJ', fecha, [{ cuenta: '143505', concepto: 'temporal', debito: 1 }, { cuenta: '143505', concepto: 'temporal', credito: 1 }],
        uid, { total: 0 }, d.observaciones ?? null, 'Toma física');
      await db.run('DELETE FROM asientos WHERE documento_id=?', did);
      let v: number, lineas: [string, number, number, string][];
      if (dif < 0) {
        [v] = await A.kxSalida(eid, p.id, did, fecha, 'Faltante', `${numero} toma física`, -dif);
        lineas = [['529595', v, 0, `Faltante de ${pyG(-dif)} ${p.nombre}`], ['143505', 0, v, 'Salida por faltante']];
      } else {
        let cu = p.stock ? p.valor / p.stock : p.costo || 0;
        if ((await A.metodoInv(eid)) === 'peps') {
          const capas = (jl(p.capas || '[]', []) || []) as number[][];
          if (capas.length) cu = capas[capas.length - 1][1] / capas[capas.length - 1][0];
        }
        v = await A.kxEntrada(eid, p.id, did, fecha, 'Sobrante', `${numero} toma física`, dif, r0(dif * cu));
        lineas = [['143505', v, 0, `Sobrante de ${pyG(dif)} ${p.nombre}`], ['425035', 0, v, 'Sobrante de inventario']];
      }
      for (const [cta, deb, cre, txt] of lineas) {
        await db.run('INSERT INTO asientos(documento_id,empresa_id,fecha,cuenta,concepto,debito,credito) VALUES(?,?,?,?,?,?,?)', did, eid, fecha, cta, txt, deb, cre);
      }
      const det = { clase: 'toma', producto_id: p.id, nombre: p.nombre, kardex: p.stock, contado, diferencia: dif, valor: v };
      await db.run('UPDATE documentos SET detalle=?, total=? WHERE id=?', pyDumps(det), v, did);
      return [did, numero];
    }
    if (clase === 'vnr') {
      const precio = num(d.precio_estimado), gastos = num(d.costos_venta);
      if (precio <= 0) abort(400, 'Escriba el precio de venta estimado');
      const vnr = precio - gastos;
      const stock = p.stock || 0, valor = p.valor || 0;
      const necesario = Math.max(0, r0(valor - stock * vnr));
      const ajuste = necesario - (p.deterioro || 0);
      if (Math.abs(ajuste) < 0.5) abort(400, `No hay ajuste: el deterioro necesario (${A.cop(necesario)}) ya está registrado`);
      const lineas = ajuste > 0
        ? [{ cuenta: '529915', concepto: `Deterioro ${p.nombre}: costo mayor que el VNR`, debito: ajuste }, { cuenta: '149905', concepto: `Deterioro ${p.nombre}`, credito: ajuste }]
        : [{ cuenta: '149905', concepto: `Reversión del deterioro ${p.nombre}`, debito: -ajuste }, { cuenta: '425095', concepto: 'Recuperación de deterioro de inventarios', credito: -ajuste }];
      const det = {
        clase: 'vnr', producto_id: p.id, nombre: p.nombre, cantidad: stock, costo_total: valor, costo_unit: stock ? valor / stock : 0,
        precio_estimado: precio, costos_venta: gastos, vnr, necesario, anterior: p.deterioro || 0, ajuste,
      };
      const r = await A.crearDocumento(c, eid, 'AJ', fecha, lineas, uid, { total: Math.abs(ajuste), detalle: det }, d.observaciones ?? null, 'Valor neto realizable');
      await db.run('UPDATE productos SET deterioro=? WHERE id=?', necesario, p.id);
      return r;
    }
    abort(400, 'Tipo de ajuste inválido');
  }

  Object.assign(A, { yaDevuelto, registrarDevolucion, registrarAjuste });
}

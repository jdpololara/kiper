/**
 * activos_app.py líneas 3042-3631: imagen de cada producto, registro de ventas, compras, cobros, pagos, traslados y
 * comprobantes (POST /api/documentos/<tipo>), consulta y anulación de documentos, y el modo corrección del instructor
 * (entrar como aprendiz, editar y eliminar documentos).
 */
import { createHash } from 'node:crypto';
import { db, type Row } from '@/lib/server/db';
import { pyDumps, pyDumpsAscii, pyFloatRepr, pyG, pyRound, pyStr } from '@/lib/server/py';
import { abort, error, HttpError, json, type Ctx } from '@/lib/server/taller-app';
import { ahora, fechaOk, hoy, json as jl, miles, num, pesos, type Activos } from './base';

const PERMISO_DOC: Record<string, string> = {
  FV: 'ventas', POS: 'pos', FC: 'compras', RC: 'cobros', CE: 'pagos', CONS: 'traslados', CC: 'contab', NCV: 'ventas', NCC: 'compras', AJ: 'inventario',
};
const puntos = (x: number) => miles(x).replace(/,/g, '.');
const vacio = (v: unknown) => v === null || v === undefined || v === '';

export function rutasOperaciones(A: Activos) {
  const { app } = A;

  // ================================================================ imagen de cada producto (se ve en las tarjetas del POS)
  app.get('/api/productos/<int:pid>/imagen', async (c) => {
    await A.login(c);
    const e = await A.empresaActual(c);
    const r = await db.get('SELECT imagen FROM productos WHERE id=? AND empresa_id=?', Number(c.params.pid), e.id);
    if (!r || !r.imagen) abort(404, 'Sin imagen');
    const m = /^data:(image\/(?:png|jpeg|webp|gif));base64,([\s\S]+)$/.exec(r.imagen);
    if (!m) abort(404, 'Sin imagen');
    return new Response(new Uint8Array(Buffer.from(m[2], 'base64')), { headers: { 'Content-Type': m[1], 'Cache-Control': 'private, max-age=31536000' } });
  }, 'api_producto_imagen');

  app.put('/api/productos/<int:pid>/imagen', async (c) => {
    await A.login(c);
    const e = await A.empresaActual(c);
    A.exige(c, 'maestros');
    const pid = Number(c.params.pid);
    const im = String((await c.json<Row>()).imagen || '').trim();
    if (im && !/^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=\s]+$/.test(im)) abort(400, 'La imagen debe ser PNG, JPG o WEBP');
    if (im.length > 600000) abort(400, 'La imagen es muy pesada. Use una más pequeña.');
    if (!(await db.get('SELECT 1 FROM productos WHERE id=? AND empresa_id=?', pid, e.id))) abort(404, 'Producto no encontrado');
    await db.run('UPDATE productos SET imagen=? WHERE id=? AND empresa_id=?', im || null, pid, e.id);
    return { ok: true, img: A.sinImagen([{ imagen: im || null }])[0].img };
  }, 'api_producto_imagen_poner');

  // ================================================================ registro de documentos
  async function registrarVenta(c: Ctx, eid: number, tipo: string, d: Row, uid: number): Promise<[number, string]> {
    const fecha = fechaOk(d.fecha || hoy());
    if (tipo === 'POS' && !d.tercero_id) {
      const t0 = await db.get("SELECT id FROM terceros WHERE empresa_id=? AND doc='222222222222' ORDER BY id LIMIT 1", eid);
      d.tercero_id = t0 ? t0.id : null;
    }
    const t = (await A.terceroOk(eid, d.tercero_id))!;
    const [items, subtotal, iva] = await A.itemsVenta(eid, d.items);
    const forma = ['FV', 'POS'].includes(tipo) && d.forma === 'credito' ? 'credito' : 'contado';
    if (tipo === 'POS' && forma === 'credito' && (t.doc || '') === '222222222222') abort(400, 'A consumidor final no se le vende a crédito. Escoja o cree el cliente con su documento.');
    const retPct = num(d.retencion_pct);
    const ret = retPct ? pesos((subtotal * retPct) / 100) : 0;
    const total = subtotal + iva;
    let bancoId: number | null = null, medio: string = d.medio || 'efectivo';
    const lineas: Row[] = [];
    if (forma === 'credito') lineas.push({ cuenta: '130505', concepto: `Venta a crédito ${t.nombre}`, debito: total - ret });
    else if (tipo === 'POS' && Array.isArray(d.pagos) && d.pagos.length) {
      const [pl, m, b] = await A.posLineasPagos(eid, d, total - ret, t.nombre);
      [medio, bancoId] = [m, b];
      lineas.push(...pl);
    } else {
      const [cta, b] = await A.cuentaMedio(eid, medio, d.banco_id);
      bancoId = b;
      lineas.push({ cuenta: cta, banco_id: bancoId, concepto: `Venta de contado ${t.nombre}`, debito: total - ret });
    }
    if (ret) lineas.push({ cuenta: '135515', concepto: `Retención en la fuente ${pyG(retPct)}% que nos practicaron`, debito: ret });
    lineas.push({ cuenta: A.CT.ventas, concepto: 'Venta de mercancías', credito: subtotal });
    if (iva) lineas.push({ cuenta: A.CT.iva_gen, concepto: 'IVA generado', credito: iva });
    const cab = { tercero_id: t.id, forma, medio: forma === 'contado' ? medio : null, banco_id: bancoId, subtotal, iva, retencion: ret, total, detalle: items };
    // el documento se crea primero (sin costo) para que el kárdex lo referencie; luego se agrega el costo
    const [did, numero] = await A.crearDocumento(c, eid, tipo, fecha, [...lineas], uid, cab, d.observaciones ?? null, d.referencia ?? null);
    for (const it of items) {
      const [cst, consumo] = await A.kxSalida(eid, it.producto_id, did, fecha, 'Venta', `${numero} ${t.nombre}`, it.cantidad);
      Object.assign(it, { costo: cst, costo_unit: cst / it.cantidad, consumo });
      await db.run('INSERT INTO asientos(documento_id,empresa_id,fecha,cuenta,tercero_id,concepto,debito,credito) VALUES(?,?,?,?,?,?,?,?)',
        did, eid, fecha, A.CT.costo_venta, t.id, `Costo de ${it.nombre}`, cst, 0);
      await db.run('INSERT INTO asientos(documento_id,empresa_id,fecha,cuenta,tercero_id,concepto,debito,credito) VALUES(?,?,?,?,?,?,?,?)',
        did, eid, fecha, '143505', t.id, `Salida de ${it.nombre}`, 0, cst);
    }
    const det = tipo === 'FV' ? items : await A.posDetalle(d, items, total, forma, medio);
    await db.run('UPDATE documentos SET detalle=? WHERE id=?', pyDumps(det), did);
    return [did, numero];
  }

  async function registrarCompra(c: Ctx, eid: number, d: Row, uid: number): Promise<[number, string]> {
    const fecha = fechaOk(d.fecha || hoy());
    const t = (await A.terceroOk(eid, d.tercero_id))!;
    const items: Row[] = [], lineas: Row[] = [], kx: [number, string, number, number, string][] = [];
    let subtotal = 0, iva = 0;
    for (const it of Array.isArray(d.items) ? d.items : []) {
      let cant = num(it.cantidad, 1);
      const precio = pesos(it.precio);
      if (precio <= 0) continue;
      const clase = it.clase || (it.producto_id ? 'mercancia' : 'cuenta');
      const bruto = pesos((clase !== 'flete' ? cant : 1) * precio);
      const descPct = num(it.descuento);
      const desc = descPct ? pesos((bruto * descPct) / 100) : 0;
      const base = bruto - desc;
      const piva = num(it.iva, 0);
      const vIva = pesos((base * piva) / 100);
      let cta: string, descT: string;
      if (clase === 'mercancia' || clase === 'flete') {
        const p = await A.productoDe(eid, it.producto_id);
        if (clase === 'mercancia') {
          if (cant <= 0) abort(400, 'Cantidad inválida');
          descT = `Compra de ${p.nombre}`;
        } else {
          descT = `Flete / costo adicional de ${p.nombre}`;
          cant = 0;
        }
        cta = '143505';
        items.push({ producto_id: p.id, nombre: clase === 'flete' ? descT : p.nombre, clase, cantidad: cant, precio, bruto, descuento_pct: descPct, descuento: desc, iva_pct: piva, base, iva: vIva, cuenta: cta });
        kx.push([p.id, clase, cant, base, p.nombre]);
      } else {
        cta = String(it.cuenta || '').replace(/\D/g, '');
        if (!(await A.asegurarCuenta(eid, cta))) abort(400, 'Escoja la cuenta del gasto');
        descT = String(it.descripcion || 'Compra').trim();
        items.push({ descripcion: descT, clase: 'cuenta', cantidad: cant, precio, bruto, descuento_pct: descPct, descuento: desc, iva_pct: piva, base, iva: vIva, cuenta: cta });
      }
      lineas.push({ cuenta: cta, concepto: descT + (desc ? ` (descuento ${pyG(descPct)}%)` : ''), debito: base });
      subtotal += base;
      iva += vIva;
    }
    if (!items.length) abort(400, 'Agregue al menos una línea con valor');
    if (iva) lineas.push({ cuenta: A.CT.iva_desc, concepto: 'IVA descontable', debito: iva });
    const retPct = num(d.retencion_pct);
    const ret = retPct ? pesos((subtotal * retPct) / 100) : 0;
    const total = subtotal + iva;
    const forma = d.forma === 'credito' ? 'credito' : 'contado';
    let bancoId: number | null = null;
    const medio = d.medio || 'banco';
    if (ret) lineas.push({ cuenta: '236540', concepto: `Retención en la fuente ${pyG(retPct)}%`, credito: ret });
    if (forma === 'credito') lineas.push({ cuenta: '220505', concepto: `Compra a crédito ${t.nombre}`, credito: total - ret });
    else {
      const [cta, b] = await A.cuentaMedio(eid, medio, d.banco_id);
      bancoId = b;
      lineas.push({ cuenta: cta, banco_id: bancoId, concepto: `Pago de contado a ${t.nombre}`, credito: total - ret });
    }
    for (const it of items) it.retencion_pct = retPct;
    const cab = { tercero_id: t.id, forma, medio: forma === 'contado' ? medio : null, banco_id: bancoId, subtotal, iva, retencion: ret, total, detalle: items };
    const [did, numero] = await A.crearDocumento(c, eid, 'FC', fecha, lineas, uid, cab, d.observaciones ?? null, String(d.referencia || '').trim());
    for (const [pid, clase, cant, base] of kx) await A.kxEntrada(eid, pid, did, fecha, clase === 'mercancia' ? 'Compra' : 'Flete', `${numero} ${t.nombre}`, cant, base);
    return [did, numero];
  }

  /** RC: cobro a cliente. CE: pago a proveedor o gasto directo. */
  async function registrarCobroPago(c: Ctx, eid: number, tipo: string, d: Row, uid: number) {
    const fecha = fechaOk(d.fecha || hoy());
    const t = (await A.terceroOk(eid, d.tercero_id))!;
    const valor = pesos(d.valor);
    if (valor <= 0) abort(400, 'Escriba el valor');
    const medio = d.medio || 'banco';
    const [ctaMedio, bancoId] = await A.cuentaMedio(eid, medio, d.banco_id);
    const aplica = d.aplica_a || null;
    let ref = String(d.referencia || '').trim();
    if (tipo === 'CE' && medio === 'banco' && d.cheque) ref = ref.toUpperCase().startsWith('CH') ? ref : ref ? `CH-${ref}` : 'CH';
    let contra: string, concepto: string;
    if (aplica) {
      const f = await db.get('SELECT * FROM documentos WHERE id=? AND empresa_id=?', aplica, eid);
      const esperado = tipo === 'RC' ? ['FV', 'POS', 'NDV', 'VA'] : ['FC', 'DS', 'NDC', 'AF'];
      if (!f || !esperado.includes(f.tipo)) abort(400, 'Factura no encontrada');
      const pend = await A.saldoPendiente(f.id);
      if (valor > pend + 0.5) abort(400, `El valor supera el saldo pendiente de ${f.numero} (${A.cop(pend)})`);
      contra = tipo === 'RC' ? '130505' : '220505';
      concepto = `${valor < pend ? 'Abono' : 'Pago'} ${f.numero}`;
    } else {
      contra = String(d.cuenta || '').replace(/\D/g, '');
      if (!(await A.asegurarCuenta(eid, contra))) abort(400, 'Escoja la factura o la cuenta contable');
      concepto = String(d.concepto || '').trim() || (tipo === 'RC' ? 'Ingreso' : 'Pago');
    }
    const lineas = tipo === 'RC'
      ? [{ cuenta: ctaMedio, banco_id: bancoId, concepto: `${concepto} - ${t.nombre}`, debito: valor }, { cuenta: contra, concepto, credito: valor }]
      : [{ cuenta: contra, concepto, debito: valor }, { cuenta: ctaMedio, banco_id: bancoId, concepto: `${concepto} - ${t.nombre}`, credito: valor }];
    return A.crearDocumento(c, eid, tipo, fecha, lineas, uid, { tercero_id: t.id, medio, banco_id: bancoId, total: valor, aplica_a: aplica }, d.observaciones ?? null, ref);
  }

  async function registrarTraslado(c: Ctx, eid: number, d: Row, uid: number) {
    const fecha = fechaOk(d.fecha || hoy());
    const valor = pesos(d.valor);
    if (valor <= 0) abort(400, 'Escriba el valor');
    const [oCta, oB] = await A.cuentaMedio(eid, d.origen || 'efectivo', d.origen_banco);
    const [dCta, dB] = await A.cuentaMedio(eid, d.destino || 'banco', d.destino_banco);
    if (oCta === dCta && oB === dB) abort(400, 'El origen y el destino son iguales');
    const desc = String(d.concepto || '').trim() || 'Consignación del efectivo de caja';
    const lineas = [{ cuenta: dCta, banco_id: dB, concepto: desc, debito: valor }, { cuenta: oCta, banco_id: oB, concepto: desc, credito: valor }];
    return A.crearDocumento(c, eid, 'CONS', fecha, lineas, uid, { total: valor, banco_id: dB || oB, medio: d.origen ?? null }, d.observaciones ?? null, String(d.referencia || '').trim());
  }

  async function registrarComprobante(c: Ctx, eid: number, d: Row, uid: number) {
    const fecha = fechaOk(d.fecha || hoy());
    const lineas: Row[] = [];
    for (const l of Array.isArray(d.lineas) ? d.lineas : []) {
      let cta = String(l.cuenta || '').trim();
      let bancoId: number | null = null;
      if (cta.startsWith('banco:')) {
        const b = await db.get('SELECT * FROM bancos WHERE id=? AND empresa_id=?', parseInt(cta.slice(6), 10), eid);
        if (!b) abort(400, 'Banco no encontrado');
        [cta, bancoId] = [b.cuenta, b.id];
      }
      if (!cta) continue;
      if (!(await A.asegurarCuenta(eid, cta))) abort(400, `La cuenta ${cta} no está en el plan de cuentas`);
      lineas.push({ cuenta: cta, banco_id: bancoId, concepto: l.concepto || d.concepto || '', debito: pesos(l.debito), credito: pesos(l.credito), tercero_id: l.tercero_id || null });
    }
    const tot = lineas.reduce((s, l) => s + l.debito, 0);
    return A.crearDocumento(c, eid, 'CC', fecha, lineas, uid, { total: tot }, d.observaciones || d.concepto || null, String(d.referencia || '').trim());
  }

  app.post('/api/documentos/<tipo>', async (c) => {
    const u = await A.login(c);
    const tipo = c.params.tipo.toUpperCase();
    if (!(tipo in PERMISO_DOC)) abort(404);
    const e = await A.empresaActual(c);
    A.exige(c, PERMISO_DOC[tipo]);
    const d = await c.json<Row>();
    const turno = ['POS', 'NCV'].includes(tipo) ? await A.turnoAbierto(e.id, u.id) : null;
    if (tipo === 'POS') {
      if (!turno) abort(400, 'Abra el turno de caja antes de vender en el POS');
      d.fecha = turno.fecha;
    }
    let r: [number, string];
    if (tipo === 'FV' || tipo === 'POS') r = await registrarVenta(c, e.id, tipo, d, u.id);
    else if (tipo === 'FC') r = await registrarCompra(c, e.id, d, u.id);
    else if (tipo === 'RC' || tipo === 'CE') r = await registrarCobroPago(c, e.id, tipo, d, u.id);
    else if (tipo === 'CONS') r = await registrarTraslado(c, e.id, d, u.id);
    else if (tipo === 'NCV' || tipo === 'NCC') r = await A.registrarDevolucion(c, e.id, tipo, d, u.id);
    else if (tipo === 'AJ') r = await A.registrarAjuste(c, e.id, d, u.id);
    else r = await registrarComprobante(c, e.id, d, u.id);
    const [did, numero] = r;
    if (turno && (tipo === 'POS' || (tipo === 'NCV' && ('en_turno' in d ? d.en_turno : true)))) await db.run('UPDATE documentos SET turno_id=? WHERE id=?', turno.id, did);
    return { ok: true, id: did, numero };
  }, 'api_crear_doc');

  app.get('/api/documentos', async (c) => {
    await A.login(c);
    const e = await A.empresaActual(c);
    const tipos = (c.args.get('tipo') || '').split(',').map((t) => t.trim().toUpperCase()).filter(Boolean);
    let q = `SELECT d.*, t.nombre tercero, t.doc tercero_doc, u.nombre usuario, b.nombre banco FROM documentos d
      LEFT JOIN terceros t ON t.id=d.tercero_id LEFT JOIN users u ON u.id=d.usuario_id LEFT JOIN bancos b ON b.id=d.banco_id WHERE d.empresa_id=?`;
    const args: unknown[] = [e.id];
    if (tipos.length) {
      q += ` AND d.tipo IN (${tipos.map(() => '?').join(',')})`;
      args.push(...tipos);
    }
    const out = [];
    for (const d0 of await db.all(q + ' ORDER BY d.fecha DESC, d.id DESC LIMIT 500', ...args)) {
      const d: Row = { ...d0, detalle: jl(d0.detalle || '[]', []) };
      delete d.asiento_clave;
      delete d.asiento_aprendiz;
      if (d.forma === 'credito') d.pendiente = await A.saldoPendiente(d.id);
      out.push(d);
    }
    return json(out);
  }, 'api_documentos');

  app.get('/api/documentos/<int:did>', async (c) => {
    await A.login(c);
    const e = await A.empresaActual(c);
    const did = Number(c.params.did);
    const d0 = await db.get(`SELECT d.*, t.nombre tercero, t.doc tercero_doc, t.direccion tercero_dir, t.telefono tercero_tel, t.correo tercero_correo, u.nombre usuario,
      b.nombre banco, b.numero banco_numero FROM documentos d LEFT JOIN terceros t ON t.id=d.tercero_id LEFT JOIN users u ON u.id=d.usuario_id
      LEFT JOIN bancos b ON b.id=d.banco_id WHERE d.id=? AND d.empresa_id=?`, did, e.id);
    if (!d0) abort(404);
    const d: Row = { ...d0, detalle: jl(d0.detalle || '[]', []) };
    d.asientos = await db.all(`SELECT a.*, c.nombre cuenta_nombre, b.nombre banco FROM asientos a LEFT JOIN cuentas c ON c.empresa_id=a.empresa_id AND c.codigo=a.cuenta
      LEFT JOIN bancos b ON b.id=a.banco_id WHERE documento_id=? ORDER BY a.id`, did);
    if (d.aplica_a) {
      const f = await db.get('SELECT numero FROM documentos WHERE id=?', d.aplica_a);
      d.aplica_numero = f ? f.numero : null;
    }
    if (d.forma === 'credito') {
      d.pendiente = await A.saldoPendiente(did);
      d.abonos = await db.all("SELECT id,numero,fecha,total FROM documentos WHERE aplica_a=? AND estado='activo' ORDER BY id", did);
    }
    d.asiento_aprendiz = jl(d.asiento_aprendiz || 'null', null);
    const clave = (jl(d.asiento_clave || '[]', []) || []) as Row[];
    delete d.asiento_clave;
    if (d.asiento_estado === 'pendiente') {
      d.asiento_pendiente = true;
      if (A.puedeCorregir(c)) {
        const nombres = Object.fromEntries((await db.all('SELECT codigo, nombre FROM cuentas WHERE empresa_id=?', e.id)).map((r) => [r.codigo, r.nombre]));
        const bn = new Map((await db.all('SELECT id, nombre FROM bancos WHERE empresa_id=?', e.id)).map((r) => [r.id, r.nombre]));
        d.asiento_clave = clave.map((l) => ({ ...l, cuenta_nombre: nombres[l.cuenta] ?? '', banco: bn.get(l.banco_id) ?? null }));
      }
    }
    if (d.tipo === 'FV' || d.tipo === 'POS') { // código único simulado (taller de práctica)
      const s = [d.numero, d.fecha, pyFloatRepr(d.total), e.nit ?? null, d.tercero_doc ?? null, d.id, d.creado ?? null].map(pyStr).join('|');
      d.cufe = createHash('sha384').update(s, 'utf8').digest('hex');
    }
    d.empresa = e;
    return json(d);
  }, 'api_documento');

  /** Reversa kárdex, deterioro y activos fijos de un documento. Devuelve una respuesta de error o null. */
  async function anularEfectos(eid: number, did: number, d: Row): Promise<Response | null> {
    const det = jl(d.detalle || '[]', []) as Row;
    const esDict = det && typeof det === 'object' && !Array.isArray(det);
    await A.kxRevertirDoc(eid, did, hoy(), `Anulación ${d.numero}`);
    if (d.tipo === 'AJ' && esDict && det.clase === 'vnr') await db.run('UPDATE productos SET deterioro=? WHERE id=?', det.anterior, det.producto_id);
    if (d.tipo === 'AF') {
      const a = await db.get('SELECT * FROM activos WHERE documento_id=?', did);
      if (a) {
        const dep = Number((await db.get("SELECT COUNT(*) n FROM depreciaciones dp JOIN documentos x ON x.id=dp.documento_id WHERE dp.activo_id=? AND x.estado='activo'", a.id))!.n);
        const nov = Number((await db.get("SELECT COUNT(*) n FROM novedades n JOIN documentos x ON x.id=n.documento_id WHERE n.activo_id=? AND x.estado='activo' AND n.tipo!='alta'", a.id))!.n);
        if (dep || nov) return error('Este activo ya tiene depreciaciones o novedades: anúlelas primero');
        await db.run("UPDATE activos SET estado='anulado' WHERE id=?", a.id);
      }
    }
    if (d.tipo === 'DEP') await db.run('DELETE FROM depreciaciones WHERE documento_id=?', did);
    if (d.tipo === 'NOV' && esDict && det.activo_id) {
      const a = await db.get('SELECT * FROM activos WHERE id=?', det.activo_id);
      const posteriores = Number((await db.get("SELECT COUNT(*) n FROM depreciaciones dp JOIN documentos x ON x.id=dp.documento_id WHERE dp.activo_id=? AND x.estado='activo' AND x.id>?", det.activo_id, did))!.n);
      if (posteriores && ['mejora', 'estimacion'].includes(det.tipo)) return error('Después de esta novedad ya se registró depreciación: anule primero esas depreciaciones');
      const pv = det.previo || {};
      if (a && Object.keys(pv).length) await db.run('UPDATE activos SET costo=?, re_desde=?, re_base=?, re_residual=?, re_vida=? WHERE id=?', pv.costo, pv.re_desde, pv.re_base, pv.re_residual, pv.re_vida, a.id);
    }
    if (d.tipo === 'VA' && esDict && det.activo_id) await db.run("UPDATE activos SET estado='activo' WHERE id=?", det.activo_id);
    return null;
  }
  /** Programa único: reversa el kárdex (y activos fijos) del documento; si no se puede, corta la petición. */
  async function revertirInventario(d: Row) {
    const r = await A.anularEfectos(d.empresa_id, d.id, d);
    if (r) throw new HttpError(r.status, ((await r.json()) as Row).error);
  }

  async function marcaCorreccion(c: Ctx, accion: string) {
    const u = A.yo(c);
    const quien = (await A.correctorNombre(c)) || u.nombre || u.username;
    return ` [${accion} por el instructor ${quien} el ${ahora()}]`;
  }

  app.post('/api/documentos/<int:did>/anular', async (c) => {
    const u = await A.login(c);
    const e = await A.empresaActual(c);
    const did = Number(c.params.did);
    const p = A.permisos(u);
    if (!p.has('contab') && !p.has('instructor')) abort(403, 'Solo el contador, el administrador o el instructor pueden anular');
    const d = await db.get('SELECT * FROM documentos WHERE id=? AND empresa_id=?', did, e.id);
    if (!d || d.estado !== 'activo') abort(404);
    if (Number((await db.get("SELECT COUNT(*) n FROM documentos WHERE aplica_a=? AND estado='activo'", did))!.n)) return error('Primero anule los recibos, egresos o devoluciones que se aplican a esta factura');
    const r = await A.anularEfectos(e.id, did, d);
    if (r) return r;
    await db.run("UPDATE documentos SET estado='anulado', observaciones=COALESCE(observaciones,'') || ? WHERE id=?",
      A.corrigiendo(c) ? await A.marcaCorreccion(c, 'Anulado') : ` [Anulado por ${pyStr(u.nombre)} el ${ahora()}]`, did);
    return { ok: true };
  }, 'api_anular');

  // ================================================================ modo corrección del instructor
  app.post('/api/instructor/entrar_como/<int:uid>', async (c) => {
    const u = await A.instructor(c);
    const a = await db.get("SELECT * FROM users WHERE id=? AND role!='instructor'", Number(c.params.uid));
    if (!a) abort(404, 'Aprendiz no encontrado');
    if (!a.activo) return error('Este aprendiz está desactivado. Actívelo primero en Usuarios.');
    if (!a.empresa_id) return error('Este aprendiz todavía no tiene empresa. Asígnele una primero.');
    const previo = Object.fromEntries(['empresa_id', 'practica', 'ficha_id'].map((k) => [k, c.sesion[k] ?? null]));
    c.limpiarSesion();
    Object.assign(c.sesion, { uid: a.id, corrige_uid: u.id, corrige_prev: previo });
    return { ok: true, nombre: a.nombre || a.username };
  }, 'api_entrar_como');

  app.post('/api/corregir/salir', async (c) => {
    const yo = c.sesion.corrige_uid;
    if (!yo) return { ok: true };
    const previo = (c.sesion.corrige_prev || {}) as Row;
    const aprendiz = c.sesion.uid ?? null;
    c.limpiarSesion();
    if (await db.get("SELECT id FROM users WHERE id=? AND role='instructor' AND activo=1", yo)) {
      c.sesion.uid = yo;
      for (const [k, v] of Object.entries(previo)) if (v) c.sesion[k] = v;
    }
    return { ok: true, aprendiz };
  }, 'api_corregir_salir');

  async function docParaCorregir(c: Ctx, did: number): Promise<[Row, Row]> {
    const e = await A.empresaActual(c);
    if (!A.puedeCorregir(c)) abort(403, 'Solo el instructor puede editar o eliminar documentos');
    const d = await db.get('SELECT * FROM documentos WHERE id=? AND empresa_id=?', did, e.id);
    if (!d) abort(404, 'Documento no encontrado');
    return [e, { ...d }];
  }

  app.put('/api/documentos/<int:did>', async (c) => {
    await A.login(c);
    const did = Number(c.params.did);
    const [e, doc] = await docParaCorregir(c, did);
    const d = await c.json<Row>();
    const fecha = fechaOk(d.fecha || doc.fecha);
    const tid = d.tercero_id || null;
    if (tid && !(await db.get('SELECT 1 FROM terceros WHERE id=? AND empresa_id=?', tid, e.id))) return error('Tercero no encontrado');
    const bancos = new Map<string, number>();
    for (const b of await db.all('SELECT id, cuenta FROM bancos WHERE empresa_id=? ORDER BY id', e.id)) if (!bancos.has(b.cuenta)) bancos.set(b.cuenta, b.id);
    const idsBancos = new Set((await db.all('SELECT id FROM bancos WHERE empresa_id=?', e.id)).map((r) => r.id as number));
    const lineas: [string, number | null, unknown, string, number, number, unknown][] = [];
    for (const l of Array.isArray(d.lineas) ? d.lineas : []) {
      const cta = String(l.cuenta ?? '').trim();
      const deb = pesos(l.debito), cre = pesos(l.credito);
      if (!cta && !deb && !cre) continue;
      if (!(await A.asegurarCuenta(e.id, cta))) return error(`La cuenta ${cta || '(vacía)'} no está en el plan de cuentas`);
      if (!deb && !cre) continue;
      const b0 = l.banco_id || null;
      const bid = b0 && idsBancos.has(Number(b0)) ? Number(b0) : bancos.get(cta) ?? null;
      lineas.push([cta, bid, l.tercero_id || null, String(l.concepto || '').slice(0, 200), deb, cre, l.ext_ref ?? null]);
    }
    if (!lineas.length) return error('El asiento no tiene valores');
    const td = lineas.reduce((s, x) => s + x[4], 0), tc = lineas.reduce((s, x) => s + x[5], 0);
    if (pyRound(td) !== pyRound(tc)) return error(`El asiento no cuadra: débitos ${puntos(td)} y créditos ${puntos(tc)}`);
    const total = !vacio(d.total) ? pesos(d.total) : doc.total;
    const obs = String(('observaciones' in d ? d.observaciones : doc.observaciones) || '');
    await db.run('UPDATE documentos SET fecha=?, tercero_id=?, referencia=?, observaciones=?, total=? WHERE id=?',
      fecha, tid, 'referencia' in d ? d.referencia : doc.referencia, obs.trim() + (await A.marcaCorreccion(c, 'Corregido')), total, did);
    await db.run('DELETE FROM asientos WHERE documento_id=?', did);
    await db.run("UPDATE documentos SET asiento_estado='instructor' WHERE id=? AND asiento_estado='pendiente'", did);
    for (const [cta, bid, lt, conc, deb, cre, ref] of lineas) {
      await db.run('INSERT INTO asientos(documento_id,empresa_id,fecha,cuenta,banco_id,tercero_id,concepto,debito,credito,ext_ref) VALUES(?,?,?,?,?,?,?,?,?,?)',
        did, e.id, fecha, cta, bid, lt || tid, conc, deb, cre, ref);
    }
    return { ok: true };
  }, 'api_editar_doc');

  app.delete('/api/documentos/<int:did>', async (c) => {
    await A.login(c);
    const did = Number(c.params.did);
    const [e, doc] = await docParaCorregir(c, did);
    const hijos = (await db.all("SELECT numero FROM documentos WHERE aplica_a=? AND estado='activo' ORDER BY id", did)).map((r) => r.numero);
    if (hijos.length) return error('Primero elimine o anule los documentos que se aplican a este: ' + hijos.join(', '));
    if (doc.estado === 'activo') {
      const r = await A.anularEfectos(e.id, did, doc);
      if (r) return r;
    }
    // kárdex: si después no hubo otros movimientos del producto, se borran del todo el movimiento y su reverso
    for (const k of await db.all('SELECT producto_id, MIN(id) primero FROM kardex WHERE documento_id=? GROUP BY producto_id ORDER BY producto_id', did)) {
      if (!(await db.get('SELECT 1 FROM kardex WHERE producto_id=? AND id>? AND COALESCE(documento_id,0)!=?', k.producto_id, k.primero, did))) {
        await db.run('DELETE FROM kardex WHERE producto_id=? AND documento_id=?', k.producto_id, did);
      }
    }
    await db.run('UPDATE documentos SET aplica_a=NULL WHERE aplica_a=?', did);
    // si era el asiento de ajuste de una conciliación, la conciliación vuelve a permitir registrarlo
    for (const cc of await db.all('SELECT id, datos FROM conciliaciones WHERE empresa_id=? ORDER BY id', e.id)) {
      const dt = jl(cc.datos || '{}', null) as Row | null;
      if (!dt || typeof dt !== 'object') continue;
      if ((dt.nb_docs || []).includes(did)) {
        delete dt.nb_docs;
        delete dt.nb_numero;
        await db.run('UPDATE conciliaciones SET datos=? WHERE id=?', pyDumpsAscii(dt), cc.id);
      }
    }
    await db.run('DELETE FROM asientos WHERE documento_id=?', did);
    await db.run('DELETE FROM documentos WHERE id=?', did);
    return { ok: true, numero: doc.numero };
  }, 'api_eliminar_doc');

  Object.assign(A, { registrarVenta, registrarCompra, registrarCobroPago, registrarTraslado, registrarComprobante, anularEfectos, revertirInventario, marcaCorreccion, docParaCorregir, PERMISO_DOC });
}

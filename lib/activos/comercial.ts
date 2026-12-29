/**
 * comercial.py: listas de precio, numeraciones propias, cotizaciones / remisiones / órdenes de compra (no mueven
 * contabilidad), y los documentos nuevos NDV, NDC y DS más las facturas recurrentes (instalar_docs).
 * Envuelve siguiente_numero, crear_documento, clonar_libro, /api/maestros y /api/documentos/<tipo>.
 * Las devoluciones «solo Activos I» del archivo no se instalan: los dos talleres ya tienen registrar_devolucion.
 */
import { db, intentar, type Row } from '@/lib/server/db';
import { pyDumps, pyDumpsAscii } from '@/lib/server/py';
import { abort, error, json, type Ctx } from '@/lib/server/taller-app';
import { ahora, fechaOk, hoy, json as jl, num, pesos, type Activos } from './base';
import { NOMBRE_DOC, PREFIJO } from './constantes';
import { asegurarCuenta } from './documentos';
import { cuerpo, intONull, llamar } from './util';

const TIPOS_COM: Record<string, string> = { COT: 'Cotización', REM: 'Remisión', OC: 'Orden de compra' };
const TIPOS_NUM: Record<string, string> = { FV: 'Factura de venta', POS: 'Documento POS', COT: 'Cotización', REM: 'Remisión', OC: 'Orden de compra' };
const PERMISO_COM: Record<string, string> = { COT: 'ventas', REM: 'ventas', OC: 'compras' };
const NOMBRES_NUEVOS: Record<string, string> = {
  NDV: 'Nota débito en venta', NDC: 'Nota débito en compra', DS: 'Documento soporte',
  NCV: 'Devolución en venta (nota crédito)', NCC: 'Devolución en compra (nota crédito)',
};
const escRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function sumarMeses(f: string, n: number, dia: number) {
  let y = parseInt(f.slice(0, 4), 10), m = parseInt(f.slice(5, 7), 10) + n;
  y += Math.floor((m - 1) / 12);
  m = (((m - 1) % 12) + 12) % 12 + 1;
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(Math.min(dia, 28)).padStart(2, '0')}`;
}
/** Fechas en que la factura recurrente debía salir y todavía no se ha generado. */
export function fechasPendientes(r: Row, hasta: string, maximo = 12) {
  const dia = Math.trunc(Number(r.dia || 1)), cada = Math.max(1, Math.trunc(Number(r.cada || 1)));
  const ini = r.inicio || hasta;
  let f = sumarMeses(ini, 0, dia);
  if (f < ini) f = sumarMeses(ini, 1, dia);
  const out: string[] = [];
  const tope = r.fin ? (hasta < r.fin ? hasta : r.fin) : hasta;
  while (f <= tope && out.length < maximo) {
    if (!r.ultima || f > r.ultima) out.push(f);
    f = sumarMeses(f, cada, dia);
  }
  return out;
}

export function rutasComercial(A: Activos) {
  const { app } = A;
  const PRE = PREFIJO as Record<string, string>, NOM = NOMBRE_DOC as Record<string, string>;
  const propios: Record<string, (c: Ctx, d: Row) => Promise<Response>> = {};
  const err = (msg: string, code = 400) => error(msg, code);

  // ------------------------------------------------------------ numeración de documentos (con numeraciones propias)
  async function numeracion(eid: number, nid: unknown, tipo: string) {
    if (!nid) return null;
    const r = await db.get('SELECT * FROM numeraciones WHERE id=? AND empresa_id=? AND tipo=? AND activa=1', nid, eid, tipo);
    return r ? { ...r } : null;
  }
  async function proximo(eid: number, tabla: string, tipo: string, pref: string, inicio: unknown, fin: unknown, etiqueta: string) {
    const pat = new RegExp('^' + escRe(pref) + '-(\\d+)$');
    let n = Math.trunc(Number(inicio || 1)) - 1;
    for (const r of await db.all(`SELECT numero FROM ${tabla} WHERE empresa_id=? AND tipo=?`, eid, tipo)) {
      const m = pat.exec(r.numero || '');
      if (m) n = Math.max(n, parseInt(m[1], 10));
    }
    n += 1;
    if (fin && n > Math.trunc(Number(fin))) abort(400, `La numeración «${etiqueta}» llegó a su número final (${fin}). Cree otra numeración o amplíe el rango.`);
    return `${pref}-${String(n).padStart(4, '0')}`;
  }
  A.siguienteNumero = async (eid: number, tipo: string, c?: Ctx) => {
    const nid = c ? c.cache.get('numeracion_id') : null;
    const nu = ['FV', 'POS'].includes(tipo) ? await numeracion(eid, nid, tipo) : null;
    if (nu) return proximo(eid, 'documentos', tipo, nu.prefijo, nu.inicio, nu.fin, nu.nombre);
    return proximo(eid, 'documentos', tipo, PRE[tipo], 1, null, tipo);
  };
  async function numeroCom(eid: number, tipo: string, nid: unknown) {
    const nu = await numeracion(eid, nid, tipo);
    if (nu) return proximo(eid, 'docs_comerciales', tipo, nu.prefijo, nu.inicio, nu.fin, nu.nombre);
    return proximo(eid, 'docs_comerciales', tipo, tipo, 1, null, tipo);
  }

  // ------------------------------------------------------------ los libros de cada aprendiz también los copian
  A.TABLAS_LIBRO.push('docs_comerciales', 'listas_precio', 'numeraciones');
  const clonarBase = A.clonarLibro;
  A.clonarLibro = async (src: number, dst: number, soloInicio = false) => {
    await clonarBase(src, dst, soloInicio);
    await intentar(() => copiarComercial(src, dst, !soloInicio), undefined);
  };
  async function copiarComercial(src: number, dst: number, completo: boolean) {
    const clave = (r: Row) => JSON.stringify([String(r.codigo || '').trim().toLowerCase(), String(r.nombre || '').trim().toLowerCase()]);
    const pd = new Map((await db.all('SELECT id, codigo, nombre FROM productos WHERE empresa_id=?', dst)).map((r) => [clave(r), r.id]));
    const pmap = new Map((await db.all('SELECT id, codigo, nombre FROM productos WHERE empresa_id=?', src)).map((r) => [r.id, pd.get(clave(r))]));
    const lmap = new Map<number, number>();
    for (const r of await db.all('SELECT * FROM listas_precio WHERE empresa_id=? ORDER BY id', src)) {
      let pr: Row = {};
      try {
        const o = JSON.parse(r.precios || '{}') as Row;
        for (const [k2, v] of Object.entries(o)) {
          const ki = intONull(k2);
          if (ki === null) throw new Error('int');
          pr[String(pmap.get(ki) || k2)] = v;
        }
      } catch {
        pr = {};
      }
      lmap.set(r.id, (await db.run('INSERT INTO listas_precio(empresa_id,nombre,tipo,porcentaje,precios,descripcion,activa,creado) VALUES(?,?,?,?,?,?,?,?) RETURNING id',
        dst, r.nombre, r.tipo, r.porcentaje, pyDumpsAscii(pr), r.descripcion, r.activa, r.creado)).id);
    }
    for (const r of await db.all('SELECT * FROM numeraciones WHERE empresa_id=? ORDER BY id', src)) {
      await db.run('INSERT INTO numeraciones(empresa_id,tipo,nombre,prefijo,inicio,fin,resolucion,vence,preferida,activa,creado) VALUES(?,?,?,?,?,?,?,?,?,?,?)',
        dst, r.tipo, r.nombre, r.prefijo, r.inicio, r.fin, r.resolucion, r.vence, r.preferida, r.activa, r.creado);
    }
    if (!completo) return;
    const tk = (r: Row) => JSON.stringify([String(r.doc || '').trim(), String(r.nombre || '').trim().toLowerCase()]);
    const td = new Map((await db.all('SELECT id, doc, nombre FROM terceros WHERE empresa_id=?', dst)).map((r) => [tk(r), r.id]));
    const tmap = new Map((await db.all('SELECT id, doc, nombre FROM terceros WHERE empresa_id=?', src)).map((r) => [r.id, td.get(tk(r))]));
    const fd = new Map((await db.all('SELECT id, tipo, numero FROM documentos WHERE empresa_id=?', dst)).map((r) => [`${r.tipo}|${r.numero}`, r.id]));
    const fs = new Map((await db.all('SELECT id, tipo, numero FROM documentos WHERE empresa_id=?', src)).map((r) => [r.id, `${r.tipo}|${r.numero}`]));
    for (const r of await db.all('SELECT * FROM docs_comerciales WHERE empresa_id=? ORDER BY id', src)) {
      let det: Row[] = [];
      try {
        det = JSON.parse(r.detalle || '[]');
        for (const it of det) if (it.producto_id) it.producto_id = pmap.get(it.producto_id) || it.producto_id;
      } catch {
        det = [];
      }
      const fk = fs.get(r.factura_id);
      await db.run(`INSERT INTO docs_comerciales(empresa_id,tipo,numero,fecha,vence,tercero_id,lista_id,subtotal,iva,total,detalle,observaciones,estado,factura_id,factura_numero,usuario_id,creado)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, dst, r.tipo, r.numero, r.fecha, r.vence, tmap.get(r.tercero_id) ?? null, lmap.get(r.lista_id) ?? null, r.subtotal, r.iva, r.total,
      pyDumps(det), r.observaciones, r.estado, fk ? fd.get(fk) ?? null : null, r.factura_numero, r.usuario_id, r.creado);
    }
  }

  // ------------------------------------------------------------ datos para la interfaz
  async function configDe(eid: number) {
    const listas = (await db.all('SELECT * FROM listas_precio WHERE empresa_id=? ORDER BY nombre', eid)).map((x) => ({ ...x, precios: jl(x.precios || '{}', {}) }));
    const nums: Row[] = [];
    for (const x of await db.all('SELECT * FROM numeraciones WHERE empresa_id=? ORDER BY tipo, preferida DESC, nombre', eid)) {
      nums.push({ ...x, proximo: await proximo(eid, x.tipo in TIPOS_COM ? 'docs_comerciales' : 'documentos', x.tipo, x.prefijo, x.inicio, null, x.nombre) });
    }
    return [listas, nums];
  }
  app.reemplazar('api_maestros', (anterior) => async (c) => {
    const resp = await llamar(anterior, c);
    const data = await cuerpo(resp);
    const extra = await intentar(async () => {
      const [l, n] = await configDe((await A.empresaActual(c)).id);
      return { listas_precio: l, numeraciones: n, tipos_num: TIPOS_NUM };
    }, null);
    if (!extra || !data || typeof data !== 'object') return resp;
    return json({ ...data, ...extra }, resp.status);
  });

  app.reemplazar('api_crear_doc', (vCrear) => async (c) => {
    await A.login(c);
    const d = await c.json<Row>();
    c.cache.set('numeracion_id', intONull(d.numeracion_id || 0) || null);
    const tipo = String(c.params.tipo || '').toUpperCase();
    const propio = propios[tipo];
    const resp = propio ? await propio(c, d) : await llamar(vCrear, c);
    const origen = d.origen_id;
    if (origen && resp.status < 400) {
      await intentar(async () => {
        const r = await cuerpo(resp);
        const e = await A.empresaActual(c);
        const o = intONull(origen);
        if (o === null) throw new Error('int');
        await db.run("UPDATE docs_comerciales SET estado='facturada', factura_id=?, factura_numero=? WHERE id=? AND empresa_id=? AND estado='abierta'", r.id, r.numero, o, e.id);
      }, undefined);
    }
    return resp;
  });

  // ------------------------------------------------------------ listas de precio
  const guardarLista = async (c: Ctx) => {
    const lid0 = c.params.lid ? Number(c.params.lid) : null;
    await A.login(c);
    const e = await A.empresaActual(c);
    A.exige(c, 'maestros');
    const d = await c.json<Row>();
    const nombre = String(d.nombre || '').trim();
    if (!nombre) return err('Escriba el nombre de la lista');
    if (nombre.toLowerCase() === 'general') return err('«General» es la lista de siempre (el precio de cada producto). Use otro nombre.');
    const tipo = d.tipo === 'valor' ? 'valor' : 'porcentaje';
    const pct = num(d.porcentaje);
    if (tipo === 'porcentaje' && !pct) return err('Escriba el porcentaje (por ejemplo -10 para un descuento del 10 %, o 15 para subir el 15 %)');
    if (pct <= -100) return err('El descuento no puede ser del 100 % o más');
    const precios: Row = {};
    for (const [k2, v0] of Object.entries((d.precios || {}) as Row)) {
      const v = pesos(v0);
      if (v > 0) {
        const k = intONull(k2);
        if (k === null) throw new Error(`invalid literal for int(): ${k2}`);
        precios[String(k)] = v;
      }
    }
    if (await db.get('SELECT 1 FROM listas_precio WHERE empresa_id=? AND lower(nombre)=lower(?) AND id<>?', e.id, nombre, lid0 || 0)) return err('Ya hay una lista con ese nombre');
    const vals = [nombre, tipo, pct, pyDumpsAscii(precios), String(d.descripcion || '').trim(), ('activa' in d ? d.activa : true) ? 1 : 0];
    let lid = lid0;
    if (lid) {
      if (!(await db.get('SELECT 1 FROM listas_precio WHERE id=? AND empresa_id=?', lid, e.id))) abort(404, 'Lista no encontrada');
      await db.run('UPDATE listas_precio SET nombre=?, tipo=?, porcentaje=?, precios=?, descripcion=?, activa=? WHERE id=?', ...vals, lid);
    } else {
      lid = (await db.run('INSERT INTO listas_precio(nombre,tipo,porcentaje,precios,descripcion,activa,empresa_id,creado) VALUES(?,?,?,?,?,?,?,?) RETURNING id', ...vals, e.id, ahora())).id;
    }
    return { ok: true, id: lid };
  };
  app.post('/api/com/listas', guardarLista, 'com_lista_nueva');
  app.put('/api/com/listas/<int:lid>', guardarLista, 'com_lista_editar');
  app.delete('/api/com/listas/<int:lid>', async (c) => {
    await A.login(c);
    const e = await A.empresaActual(c);
    A.exige(c, 'maestros');
    await db.run('DELETE FROM listas_precio WHERE id=? AND empresa_id=?', Number(c.params.lid), e.id);
    return { ok: true };
  }, 'com_lista_borrar');

  // ------------------------------------------------------------ numeraciones
  const guardarNumeracion = async (c: Ctx) => {
    const nid0 = c.params.nid ? Number(c.params.nid) : null;
    await A.login(c);
    const e = await A.empresaActual(c);
    A.exige(c, 'maestros');
    const d = await c.json<Row>();
    const tipo = String(d.tipo || '').toUpperCase();
    if (!(tipo in TIPOS_NUM)) return err('Escoja el tipo de documento');
    const nombre = String(d.nombre || '').trim() || TIPOS_NUM[tipo];
    const prefijo = String(d.prefijo || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
    if (!prefijo) return err('Escriba el prefijo (letras o números, por ejemplo FE, SETP, POS2)');
    const inicio = Math.trunc(num(d.inicio, 1) || 1);
    const fin = Math.trunc(num(d.fin)) || null;
    if (inicio < 1) return err('El número inicial debe ser 1 o más');
    if (fin && fin < inicio) return err('El número final debe ser mayor que el inicial');
    if (await db.get('SELECT 1 FROM numeraciones WHERE empresa_id=? AND tipo=? AND prefijo=? AND id<>?', e.id, tipo, prefijo, nid0 || 0)) {
      return err(`Ya hay una numeración de ${TIPOS_NUM[tipo].toLowerCase()} con el prefijo ${prefijo}`);
    }
    const pref = d.preferida ? 1 : 0;
    const vals = [tipo, nombre, prefijo, inicio, fin, String(d.resolucion || '').trim(), String(d.vence || '').trim() || null, pref, ('activa' in d ? d.activa : true) ? 1 : 0];
    let nid = nid0;
    if (nid) {
      if (!(await db.get('SELECT 1 FROM numeraciones WHERE id=? AND empresa_id=?', nid, e.id))) abort(404, 'Numeración no encontrada');
      await db.run('UPDATE numeraciones SET tipo=?, nombre=?, prefijo=?, inicio=?, fin=?, resolucion=?, vence=?, preferida=?, activa=? WHERE id=?', ...vals, nid);
    } else {
      nid = (await db.run('INSERT INTO numeraciones(tipo,nombre,prefijo,inicio,fin,resolucion,vence,preferida,activa,empresa_id,creado) VALUES(?,?,?,?,?,?,?,?,?,?,?) RETURNING id',
        ...vals, e.id, ahora())).id;
    }
    if (pref) await db.run('UPDATE numeraciones SET preferida=0 WHERE empresa_id=? AND tipo=? AND id<>?', e.id, tipo, nid);
    return { ok: true, id: nid };
  };
  app.post('/api/com/numeraciones', guardarNumeracion, 'com_num_nueva');
  app.put('/api/com/numeraciones/<int:nid>', guardarNumeracion, 'com_num_editar');
  app.delete('/api/com/numeraciones/<int:nid>', async (c) => {
    await A.login(c);
    const e = await A.empresaActual(c);
    A.exige(c, 'maestros');
    const nid = Number(c.params.nid);
    const r = await db.get('SELECT * FROM numeraciones WHERE id=? AND empresa_id=?', nid, e.id);
    if (!r) abort(404, 'Numeración no encontrada');
    const tabla = r.tipo in TIPOS_COM ? 'docs_comerciales' : 'documentos';
    if (await db.get(`SELECT 1 FROM ${tabla} WHERE empresa_id=? AND tipo=? AND numero LIKE ?`, e.id, r.tipo, r.prefijo + '-%')) {
      await db.run('UPDATE numeraciones SET activa=0, preferida=0 WHERE id=?', nid);
      return { ok: true, desactivada: true };
    }
    await db.run('DELETE FROM numeraciones WHERE id=?', nid);
    return { ok: true };
  }, 'com_num_borrar');

  // ------------------------------------------------------------ cotizaciones, remisiones y órdenes de compra
  async function itemsCom(eid: number, items: unknown): Promise<[Row[], number, number]> {
    const out: Row[] = [];
    let sub = 0, iva = 0;
    for (const it of ((items || []) as Row[])) {
      const cant = num(it.cantidad);
      if (cant <= 0) continue;
      const pid = it.producto_id;
      const p = pid ? await db.get('SELECT * FROM productos WHERE id=? AND empresa_id=?', pid, eid) : undefined;
      if (pid && !p) abort(400, 'Producto no encontrado');
      const desc = String(it.descripcion || (p ? p.nombre : '')).trim();
      if (!desc) continue;
      const vacio = (v: unknown) => v === null || v === undefined || v === '';
      const precio = pesos(!vacio(it.precio) ? it.precio : p ? p.precio : 0);
      const piva = num(!vacio(it.iva) ? it.iva : p ? p.iva : 0);
      const descPct = Math.max(0, Math.min(100, num(it.descuento)));
      const bruto = pesos(cant * precio);
      const base = bruto - pesos((bruto * descPct) / 100);
      const vIva = pesos((base * piva) / 100);
      out.push({ producto_id: p ? p.id : null, codigo: p ? p.codigo : '', nombre: desc, cantidad: cant, precio, descuento: descPct, iva_pct: piva, base, iva: vIva });
      sub += base;
      iva += vIva;
    }
    if (!out.length) abort(400, 'Agregue al menos un producto con cantidad');
    return [out, sub, iva];
  }
  async function docCom(eid: number, did: number) {
    const r = await db.get(`SELECT d.*, t.nombre tercero, t.doc tercero_doc, t.direccion tercero_dir, t.telefono tercero_tel, t.correo tercero_correo,
      u.nombre usuario, l.nombre lista FROM docs_comerciales d LEFT JOIN terceros t ON t.id=d.tercero_id
      LEFT JOIN users u ON u.id=d.usuario_id LEFT JOIN listas_precio l ON l.id=d.lista_id WHERE d.id=? AND d.empresa_id=?`, did, eid);
    if (!r) abort(404, 'Documento no encontrado');
    return { ...r, detalle: jl(r.detalle || '[]', []) } as Row;
  }
  app.get('/api/com/docs', async (c) => {
    await A.login(c);
    const e = await A.empresaActual(c);
    const tipo = (c.args.get('tipo') || 'COT').toUpperCase();
    return json(await db.all(`SELECT d.id, d.tipo, d.numero, d.fecha, d.vence, d.total, d.estado, d.factura_id, d.factura_numero, d.observaciones,
      t.nombre tercero FROM docs_comerciales d LEFT JOIN terceros t ON t.id=d.tercero_id
      WHERE d.empresa_id=? AND d.tipo=? ORDER BY d.fecha DESC, d.id DESC LIMIT 500`, e.id, tipo));
  }, 'com_docs');
  app.get('/api/com/docs/<int:did>', async (c) => {
    await A.login(c);
    const e = await A.empresaActual(c);
    return json(await docCom(e.id, Number(c.params.did)));
  }, 'com_doc');
  const guardarDocCom = async (c: Ctx) => {
    await A.login(c);
    const e = await A.empresaActual(c);
    let did = c.params.did ? Number(c.params.did) : null;
    const previo = did ? await docCom(e.id, did) : null;
    const tipo = previo ? previo.tipo : String(c.params.tipo || '').toUpperCase();
    if (!(tipo in TIPOS_COM)) abort(404);
    A.exige(c, PERMISO_COM[tipo]);
    if (previo && previo.estado !== 'abierta') return err('Este documento ya está ' + previo.estado + '; no se puede modificar');
    const d = await c.json<Row>();
    const t = await db.get('SELECT * FROM terceros WHERE id=? AND empresa_id=?', d.tercero_id ?? null, e.id);
    if (!t) return err('Escoja el ' + (tipo === 'OC' ? 'proveedor' : 'cliente'));
    const fecha = fechaOk(d.fecha || hoy());
    let vence: string | null = String(d.vence || '').trim() || null;
    if (vence) {
      vence = fechaOk(vence);
      if (vence < fecha) return err('La fecha de vencimiento no puede ser anterior a la fecha del documento');
    }
    const [items, sub, iva] = await itemsCom(e.id, d.items);
    const lista = Math.trunc(num(d.lista_id)) || null;
    const vals = [fecha, vence, t.id, lista, sub, iva, sub + iva, pyDumps(items), String(d.observaciones || '').trim()];
    let numero: string;
    if (previo) {
      await db.run('UPDATE docs_comerciales SET fecha=?, vence=?, tercero_id=?, lista_id=?, subtotal=?, iva=?, total=?, detalle=?, observaciones=? WHERE id=?', ...vals, did);
      numero = previo.numero;
    } else {
      numero = await numeroCom(e.id, tipo, Math.trunc(num(d.numeracion_id)) || null);
      did = (await db.run(`INSERT INTO docs_comerciales(fecha,vence,tercero_id,lista_id,subtotal,iva,total,detalle,observaciones,empresa_id,tipo,numero,usuario_id,creado)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?) RETURNING id`, ...vals, e.id, tipo, numero, A.yo(c).id, ahora())).id;
    }
    return { ok: true, id: did, numero };
  };
  app.post('/api/com/docs/<tipo>', guardarDocCom, 'com_doc_nuevo');
  app.put('/api/com/docs/<int:did>', guardarDocCom, 'com_doc_editar');
  app.post('/api/com/docs/<int:did>/estado', async (c) => {
    await A.login(c);
    const e = await A.empresaActual(c);
    const did = Number(c.params.did);
    const x = await docCom(e.id, did);
    A.exige(c, PERMISO_COM[x.tipo]);
    const nuevo = (await c.json<Row>()).estado;
    if (!['anulada', 'abierta'].includes(nuevo)) return err('Estado no válido');
    if (x.estado === 'facturada') return err(`Ya se facturó (${x.factura_numero}). Si hay que reversar, anule esa factura.`);
    await db.run('UPDATE docs_comerciales SET estado=? WHERE id=?', nuevo, did);
    return { ok: true };
  }, 'com_doc_estado');
  app.delete('/api/com/docs/<int:did>', async (c) => {
    await A.login(c);
    const e = await A.empresaActual(c);
    const did = Number(c.params.did);
    const x = await docCom(e.id, did);
    A.exige(c, PERMISO_COM[x.tipo]);
    if (x.estado === 'facturada') return err('Ya se facturó: no se puede borrar');
    await db.run('DELETE FROM docs_comerciales WHERE id=?', did);
    return { ok: true };
  }, 'com_doc_borrar');

  // ====================================================================== instalar_docs: NDV, NDC, DS y recurrentes
  A.TABLAS_LIBRO.push('recurrentes');
  for (const [k, v] of Object.entries(NOMBRES_NUEVOS)) {
    if (!(k in PRE)) PRE[k] = k;
    if (!(k in NOM)) NOM[k] = v;
  }
  // el registro de la compra sirve también para el documento soporte: solo cambia el tipo y el consecutivo
  const cdBase = A.crearDocumento;
  A.crearDocumento = (c: Ctx, eid: number, tipo: string, ...resto: unknown[]) => {
    const ft = c.cache.get('forzar_tipo') as string | undefined;
    return cdBase(c, eid, ft && tipo === 'FC' ? ft : tipo, ...resto);
  };
  const respuesta = (did: number, numero: string) => json({ ok: true, id: did, numero });

  propios.DS = async (c, d) => {
    const e = await A.empresaActual(c);
    A.exige(c, 'compras');
    c.cache.set('forzar_tipo', 'DS');
    try {
      const [did, numero] = await A.registrarCompra(c, e.id, d, A.yo(c).id);
      return respuesta(did, numero);
    } finally {
      c.cache.delete('forzar_tipo');
    }
  };

  const crearNd = (tipo: 'NDV' | 'NDC') => async (c: Ctx, d: Row) => {
    const e = await A.empresaActual(c);
    const eid = e.id;
    const venta = tipo === 'NDV';
    A.exige(c, venta ? 'ventas' : 'compras');
    const fecha = fechaOk(d.fecha || hoy());
    const t = await A.terceroOk(eid, d.tercero_id);
    let ref = '';
    if (d.factura_id) {
      const fx = await db.get('SELECT numero, referencia, tipo FROM documentos WHERE id=? AND empresa_id=? AND tercero_id=?', d.factura_id, eid, t.id);
      if (!fx) abort(400, 'La factura escogida no es de ese tercero');
      ref = fx.numero + (fx.referencia && !venta ? ` (${fx.referencia})` : '');
    }
    const items: Row[] = [], lineas: Row[] = [];
    let sub = 0, iva = 0;
    for (const it of (d.items || []) as Row[]) {
      const base = pesos(it.valor);
      if (base <= 0) continue;
      const cta = String(it.cuenta || '').replace(/\D/g, '');
      if (!(await asegurarCuenta(eid, cta))) abort(400, 'Escoja la cuenta de cada concepto');
      const piva = num(it.iva);
      const vIva = pesos((base * piva) / 100);
      const desc = String(it.descripcion || '').trim() || (venta ? 'Mayor valor' : 'Cargo del proveedor');
      items.push({ descripcion: desc, nombre: desc, cantidad: 1, precio: base, base, iva: vIva, iva_pct: piva, cuenta: cta });
      lineas.push({ cuenta: cta, concepto: desc, ...(venta ? { credito: base } : { debito: base }) });
      sub += base;
      iva += vIva;
    }
    if (!items.length) abort(400, 'Escriba al menos un concepto con valor');
    if (iva) lineas.push({ cuenta: venta ? A.CT.iva_gen || '240801' : A.CT.iva_desc || '240802', concepto: 'IVA de la nota débito', ...(venta ? { credito: iva } : { debito: iva }) });
    const total = sub + iva;
    const forma = d.forma === 'credito' ? 'credito' : 'contado';
    let bancoId: number | null = null;
    const medio = d.medio || 'banco';
    let cta: string;
    if (forma === 'credito') cta = venta ? '130505' : '220505';
    else [cta, bancoId] = await A.cuentaMedio(eid, medio, d.banco_id);
    lineas.push({ cuenta: cta, banco_id: bancoId, concepto: `Nota débito ${ref || ''} ${t.nombre}`.replace(/ {2}/g, ' '), ...(venta ? { debito: total } : { credito: total }) });
    const cab = { tercero_id: t.id, forma, medio: forma === 'contado' ? medio : null, banco_id: bancoId, subtotal: sub, iva, retencion: 0, total, detalle: items };
    const [did, numero] = await A.crearDocumento(c, eid, tipo, fecha, lineas, A.yo(c).id, cab, String(d.observaciones || '').trim() || null, ref || null);
    return respuesta(did, numero);
  };
  propios.NDV = crearNd('NDV');
  propios.NDC = crearNd('NDC');

  // ------------------------------------------------------------ facturas recurrentes
  async function recDe(eid: number, rid: number) {
    const r = await db.get('SELECT * FROM recurrentes WHERE id=? AND empresa_id=?', rid, eid);
    if (!r) abort(404, 'Factura recurrente no encontrada');
    return { ...r };
  }
  app.get('/api/com/recurrentes', async (c) => {
    await A.login(c);
    const e = await A.empresaActual(c);
    const out = await db.all('SELECT r.*, t.nombre tercero FROM recurrentes r LEFT JOIN terceros t ON t.id=r.tercero_id WHERE r.empresa_id=? ORDER BY r.id DESC', e.id);
    const h = hoy();
    for (const r of out) {
      r.items = jl(r.items || '[]', []);
      r.total = (r.items as Row[]).reduce((s, i) => s + pesos(num(i.cantidad) * num(i.precio) * (1 + num(i.iva) / 100)), 0);
      r.pendientes = r.activa ? fechasPendientes(r, h) : [];
      r.proxima = r.activa ? (fechasPendientes({ ...r, ultima: (r.ultima || '') > h ? r.ultima : h }, '9999-12-31', 1)[0] ?? null) : null;
      r.facturas = await db.all("SELECT id, numero, fecha, total FROM documentos WHERE empresa_id=? AND tipo='FV' AND observaciones LIKE ? ORDER BY fecha DESC, id DESC LIMIT 24",
        e.id, `%[REC-${r.id}]%`);
    }
    return json(out);
  }, 'com_rec_lista');
  const guardarRec = async (c: Ctx) => {
    let rid = c.params.rid ? Number(c.params.rid) : null;
    await A.login(c);
    const e = await A.empresaActual(c);
    A.exige(c, 'ventas');
    const d = await c.json<Row>();
    const t = await A.terceroOk(e.id, d.tercero_id);
    const items: Row[] = [];
    for (const it of (d.items || []) as Row[]) {
      if (it.producto_id && num(it.cantidad) > 0) {
        if (!(await db.get('SELECT 1 FROM productos WHERE id=? AND empresa_id=?', it.producto_id, e.id))) abort(400, 'Producto no encontrado');
        items.push({ producto_id: intONull(it.producto_id), cantidad: num(it.cantidad), precio: pesos(it.precio), iva: num(it.iva) });
      }
    }
    if (!items.length) return err('Agregue al menos un producto');
    const dia = Math.trunc(num(d.dia, 1) || 1);
    if (!(dia >= 1 && dia <= 28)) return err('El día del mes debe estar entre 1 y 28');
    const inicio = fechaOk(d.inicio || hoy());
    const fin = d.fin ? fechaOk(d.fin) : null;
    const forma = d.forma === 'contado' ? 'contado' : 'credito';
    const vals = [String(d.nombre || '').trim() || `Factura mensual a ${t.nombre}`, t.id, dia, Math.max(1, Math.trunc(num(d.cada, 1) || 1)), inicio, fin,
      pyDumpsAscii(items), forma, forma === 'contado' ? d.medio ?? null : null, Math.trunc(num(d.banco_id)) || null,
      String(d.observaciones || '').trim(), Math.trunc(num(d.numeracion_id)) || null, ('activa' in d ? d.activa : true) ? 1 : 0];
    if (rid) {
      await recDe(e.id, rid);
      await db.run('UPDATE recurrentes SET nombre=?, tercero_id=?, dia=?, cada=?, inicio=?, fin=?, items=?, forma=?, medio=?, banco_id=?, observaciones=?, numeracion_id=?, activa=? WHERE id=?', ...vals, rid);
    } else {
      rid = (await db.run(`INSERT INTO recurrentes(nombre,tercero_id,dia,cada,inicio,fin,items,forma,medio,banco_id,observaciones,numeracion_id,activa,empresa_id,creado)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) RETURNING id`, ...vals, e.id, ahora())).id;
    }
    return { ok: true, id: rid };
  };
  app.post('/api/com/recurrentes', guardarRec, 'com_rec_nueva');
  app.put('/api/com/recurrentes/<int:rid>', guardarRec, 'com_rec_editar');
  app.delete('/api/com/recurrentes/<int:rid>', async (c) => {
    await A.login(c);
    const e = await A.empresaActual(c);
    A.exige(c, 'ventas');
    await db.run('DELETE FROM recurrentes WHERE id=? AND empresa_id=?', Number(c.params.rid), e.id);
    return { ok: true };
  }, 'com_rec_borrar');
  app.post('/api/com/recurrentes/<int:rid>/generar', async (c) => {
    await A.login(c);
    const e = await A.empresaActual(c);
    A.exige(c, 'ventas');
    const rid = Number(c.params.rid);
    const r = await recDe(e.id, rid);
    if (!r.activa) return err('La factura recurrente está pausada');
    const fechas = fechasPendientes(r, hoy());
    if (!fechas.length) return err('No hay facturas pendientes por generar todavía');
    const items = jl(r.items || '[]', []) as Row[];
    const hechas: Row[] = [];
    c.cache.set('numeracion_id', r.numeracion_id);
    for (const f of fechas) {
      const d = { tercero_id: r.tercero_id, fecha: f, forma: r.forma, medio: r.medio || 'transferencia', banco_id: r.banco_id,
        items: items.map((i) => ({ ...i })), observaciones: `${r.nombre} · periodo ${f.slice(0, 7)} [REC-${r.id}]` + (r.observaciones ? ` · ${r.observaciones}` : '') };
      const [did, numero] = await A.registrarVenta(c, e.id, 'FV', d, A.yo(c).id);
      hechas.push({ id: did, numero, fecha: f });
      await db.run('UPDATE recurrentes SET ultima=?, generadas=COALESCE(generadas,0)+1 WHERE id=?', f, rid);
    }
    return { ok: true, facturas: hechas };
  }, 'com_rec_generar');

  // los libros de los aprendices también reciben las facturas recurrentes de la plantilla
  const clonarPrev = A.clonarLibro;
  A.clonarLibro = async (src: number, dst: number, soloInicio = false) => {
    await clonarPrev(src, dst, soloInicio);
    await intentar(async () => {
      const tk = (r: Row) => JSON.stringify([String(r.doc || '').trim(), String(r.nombre || '').trim().toLowerCase()]);
      const td = new Map((await db.all('SELECT id, doc, nombre FROM terceros WHERE empresa_id=?', dst)).map((r) => [tk(r), r.id]));
      const tmap = new Map((await db.all('SELECT id, doc, nombre FROM terceros WHERE empresa_id=?', src)).map((r) => [r.id, td.get(tk(r))]));
      const pk = (r: Row) => JSON.stringify([String(r.codigo || '').trim().toLowerCase(), String(r.nombre || '').trim().toLowerCase()]);
      const pd = new Map((await db.all('SELECT id, codigo, nombre FROM productos WHERE empresa_id=?', dst)).map((r) => [pk(r), r.id]));
      const pmap = new Map((await db.all('SELECT id, codigo, nombre FROM productos WHERE empresa_id=?', src)).map((r) => [r.id, pd.get(pk(r))]));
      const bk = (r: Row) => JSON.stringify([String(r.nombre || '').trim().toLowerCase(), String(r.numero || '').trim()]);
      const bd = new Map((await db.all('SELECT id, nombre, numero FROM bancos WHERE empresa_id=?', dst)).map((r) => [bk(r), r.id]));
      const bmap = new Map((await db.all('SELECT id, nombre, numero FROM bancos WHERE empresa_id=?', src)).map((r) => [r.id, bd.get(bk(r))]));
      const completo = !soloInicio;
      for (const r of await db.all('SELECT * FROM recurrentes WHERE empresa_id=? ORDER BY id', src)) {
        const its = (JSON.parse(r.items || '[]') as Row[]).map((i) => ({ ...i, producto_id: pmap.get(i.producto_id) || i.producto_id }));
        await db.run(`INSERT INTO recurrentes(empresa_id,nombre,tercero_id,dia,cada,inicio,fin,items,forma,medio,banco_id,observaciones,numeracion_id,activa,ultima,generadas,creado)
          VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, dst, r.nombre, tmap.get(r.tercero_id) ?? null, r.dia, r.cada, r.inicio, r.fin, pyDumpsAscii(its), r.forma, r.medio,
        bmap.get(r.banco_id) ?? null, r.observaciones, null, r.activa, completo ? r.ultima : null, completo ? r.generadas : 0, r.creado);
      }
    }, undefined);
  };

  return { TIPOS_COM, numeroCom, configDe };
}

/**
 * archivo_docs.py (2026-12-07): archivo de documentos. Un «drive» por empresa (Grupo Colaborativo + empresa de taller)
 * donde los aprendices guardan en carpetas los soportes que les llegan a la Bandeja de entrada (o que suben), marcados
 * «Pendiente» o «Contabilizado». Borrar manda a la Papelera; una carpeta solo se borra vacía. Tablas ad_carpeta y
 * ad_doc; los archivos van al almacenamiento (bucket del taller, carpeta archivo/).
 */
import { randomBytes } from 'node:crypto';
import { disposicion } from '@/lib/comun/aula';
import { borrarArchivo, guardarArchivo, leerArchivo } from '@/lib/server/archivos';
import { archivoGrande } from '@/lib/server/subidas';
import { db, type Row } from '@/lib/server/db';
import { abort, error, HttpError, json, type Ctx } from '@/lib/server/taller-app';
import { ahora, type Activos } from './base';
import { intONull, llamar } from './util';

const MAX_ARCH = 10 * 1024 * 1024;
const CARPETAS_INICIALES = ['Facturas de compra', 'Facturas de venta', 'Recibos de caja', 'Comprobantes de egreso', 'Consignaciones y transferencias',
  'Extractos bancarios', 'Cotizaciones, órdenes y remisiones', 'Arqueos y caja menor', 'Otros documentos'];
const MIME: Record<string, string> = {
  pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', txt: 'text/plain; charset=utf-8',
  csv: 'text/csv; charset=utf-8', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', xls: 'application/vnd.ms-excel',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', doc: 'application/msword', zip: 'application/zip', xml: 'application/xml',
};
const mime = (n: string) => MIME[n.split('.').pop()?.toLowerCase() ?? ''] ?? 'application/octet-stream';
const pslice = (s: string, n: number) => Array.from(s).slice(0, n).join('');
const limpio = (s: unknown, n = 150) => pslice(String(s || '').replace(/[/\\]/g, '-').split(/\s+/).filter(Boolean).join(' '), n);
/** os.path.splitext(nom)[1].lower()[:10] */
function extDe(nom: string) {
  const base = String(nom || '').split('/').pop() || '';
  let j = 0;
  while (base[j] === '.') j++;
  const i = base.lastIndexOf('.');
  return i >= j && i > -1 && j < base.length ? pslice(base.slice(i).toLowerCase(), 10) : '';
}
/** Nombre que escribe el aprendiz; si no le pone la extensión, se le agrega la del archivo. */
function nombreFinal(nombre: unknown, archivo: string) {
  let n = limpio(nombre) || limpio(archivo) || 'documento';
  const e = extDe(archivo);
  if (e && !n.toLowerCase().endsWith(e)) n += e;
  return n;
}
const nombreU = (u: Row) => String(u.nombre || u.username || '?').trim();

export function rutasArchivoDocs(A: Activos) {
  const { app } = A;
  const BUCKET = A.taller;
  const err = (msg: string, code = 400) => error(msg, code);

  app.reemplazar('index', (orig) => async (c) => {
    const r = await llamar(orig, c);
    const html = await r.text();
    return new Response(html.replace('</body>', `<script src="static/archivo_docs.js?v=${A.VERSION}"></script>\n</body>`), { status: r.status, headers: r.headers });
  });

  /** [gid, xid, empresa] de donde se está trabajando: el Grupo Colaborativo y la empresa de taller. */
  async function contexto(c: Ctx): Promise<[number, number, Row]> {
    let e: Row;
    try {
      e = await A.empresaActual(c);
    } catch {
      abort(400, 'Entre primero a una empresa');
    }
    return [e.grupo_id || e.id, e.ejercicio_id || 0, e];
  }
  async function asegurarCarpetas(gid: number, xid: number) {
    if (await db.get('SELECT 1 FROM ad_carpeta WHERE gid=? AND xid=? LIMIT 1', gid, xid)) return;
    for (const [i, n] of CARPETAS_INICIALES.entries()) await db.run('INSERT INTO ad_carpeta(gid, xid, padre_id, nombre, orden, creado) VALUES(?,?,?,?,?,?)', gid, xid, null, n, i + 1, ahora());
  }
  async function carpeta(gid: number, xid: number, cid: number) {
    const r = await db.get('SELECT * FROM ad_carpeta WHERE id=? AND gid=? AND xid=?', cid, gid, xid);
    if (!r) abort(404, 'Carpeta no encontrada');
    return { ...r } as Row;
  }
  async function doc(gid: number, xid: number, did: number) {
    const r = await db.get('SELECT * FROM ad_doc WHERE id=? AND gid=? AND xid=?', did, gid, xid);
    if (!r) abort(404, 'Documento no encontrado');
    return { ...r } as Row;
  }
  const vistaDoc = (d: Row) => ({ id: d.id, carpeta_id: d.carpeta_id, nombre: d.nombre, archivo: d.archivo, tam: d.tam || 0, correo_id: d.correo_id, correo_asunto: d.correo_asunto,
    estado: d.estado || 'pendiente', nota: d.nota || '', por: d.por_nombre || '', creado: d.creado, cambiado: d.cambiado, borrado: d.borrado });

  async function guardar(c: Ctx, gid: number, xid: number, cid: number, nombre: unknown, archivo: string, datos: Uint8Array, correo: Row | null = null) {
    await carpeta(gid, xid, cid);
    const ruta = `${gid}_${xid}_${randomBytes(5).toString('hex')}${extDe(archivo)}`;
    await guardarArchivo(BUCKET, `archivo/${ruta}`, datos);
    const u = c.cache.get('u') as Row;
    return (await db.run(`INSERT INTO ad_doc(gid, xid, carpeta_id, nombre, archivo, ruta, tam, correo_id, correo_arch_id, correo_asunto, estado, por_uid, por_nombre, creado)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?) RETURNING id`, gid, xid, cid, nombreFinal(nombre, archivo), archivo, ruta, datos.length,
    correo?.id ?? null, correo?.arch_id ?? null, correo?.asunto ?? null, 'pendiente', u.id, nombreU(u), ahora())).id as number;
  }
  async function titulo(gid: number, xid: number) {
    const r = await db.get('SELECT nombre FROM empresas WHERE id=?', gid);
    let t = r ? r.nombre : '';
    if (xid) {
      const x = await db.get('SELECT titulo FROM ejercicios WHERE id=?', xid);
      if (x) t += ' · ' + x.titulo;
    }
    return t;
  }

  // ------------------------------------------------------------------ consultar
  app.get('/api/archivo', async (c) => {
    await A.login(c);
    const [gid, xid, e] = await contexto(c);
    await asegurarCarpetas(gid, xid);
    const cs: Row[] = (await db.all('SELECT id, padre_id, nombre, orden FROM ad_carpeta WHERE gid=? AND xid=? ORDER BY orden, nombre, id', gid, xid)).map((r) => ({ ...r }));
    const cuenta = new Map((await db.all(`SELECT carpeta_id, COUNT(*) n, SUM(CASE WHEN COALESCE(estado,'pendiente')='pendiente' THEN 1 ELSE 0 END) p
      FROM ad_doc WHERE gid=? AND xid=? AND borrado IS NULL GROUP BY carpeta_id`, gid, xid)).map((r) => [r.carpeta_id, [Number(r.n), Number(r.p)]]));
    for (const x of cs) [x.n, x.pendientes] = cuenta.get(x.id) ?? [0, 0];
    const ds = await db.all('SELECT * FROM ad_doc WHERE gid=? AND xid=? ORDER BY COALESCE(cambiado, creado) DESC NULLS LAST, id DESC', gid, xid);
    let emp: string;
    try {
      emp = await titulo(gid, xid);
    } catch {
      emp = e.nombre || '';
    }
    return json({ empresa: emp, carpetas: cs, docs: ds.filter((d) => !d.borrado).map(vistaDoc), papelera: ds.filter((d) => d.borrado).map(vistaDoc) });
  }, 'ad_lista');

  app.get('/api/archivo/doc/<int:did>/ver', async (c) => {
    await A.login(c);
    const [gid, xid] = await contexto(c);
    const d = await doc(gid, xid, Number(c.params.did));
    const datos = d.ruta ? await leerArchivo(BUCKET, `archivo/${d.ruta}`) : null;
    if (!datos) abort(404);
    const grande = await archivoGrande(BUCKET, `archivo/${d.ruta}`, datos.length, c.args.get('bajar') === '1' ? d.nombre || 'archivo' : undefined);
    if (grande) return grande;
    return new Response(datos as BodyInit, { headers: { 'Content-Type': mime(d.nombre || ''), 'Content-Disposition': disposicion(d.nombre || 'archivo', c.args.get('bajar') === '1'),
      'Cache-Control': 'no-cache' } });
  }, 'ad_ver');

  /** Adjuntos de un correo que ya están en el archivo de esta empresa (para marcarlos en la Bandeja). */
  app.get('/api/archivo/correo/<int:corr>', async (c) => {
    await A.login(c);
    const [gid, xid] = await contexto(c);
    return json((await db.all(`SELECT d.id, d.correo_arch_id, d.nombre, c.nombre carpeta FROM ad_doc d LEFT JOIN ad_carpeta c ON c.id=d.carpeta_id
      WHERE d.gid=? AND d.xid=? AND d.correo_id=? AND d.borrado IS NULL ORDER BY d.id`, gid, xid, Number(c.params.corr))).map((r) => ({ ...r })));
  }, 'ad_de_correo');

  // ------------------------------------------------------------------ guardar
  app.post('/api/archivo/desde_correo', async (c) => {
    await A.login(c);
    const [gid, xid] = await contexto(c);
    const f = (await c.json<Row>()) || {};
    const aid = intONull(f.arch_id || 0) ?? abort(500);
    const a = await db.get('SELECT * FROM sc_correo_arch WHERE id=?', aid);
    if (!a) return err('No se encontró el adjunto', 404);
    // el mismo permiso de la Bandeja: si no puede abrir el adjunto, no lo puede guardar
    const ver = app.vista('sc_correo_arch');
    if (!ver) return err('La Bandeja de entrada no está disponible', 500);
    const params = c.params;
    let ok = false;
    try {
      c.params = { ...params, aid: String(aid) };
      const r = await llamar(ver, c);
      ok = r.status < 400;
    } catch (ex) {
      if (!(ex instanceof HttpError) && !(ex instanceof Error)) throw ex;
    } finally {
      c.params = params;
    }
    if (!ok) return err('No tiene acceso a ese correo', 403);
    const m = await db.get('SELECT id, asunto FROM sc_correo WHERE id=?', a.correo_id);
    const datos = await leerArchivo(BUCKET, `correo/${a.ruta}`);
    if (!datos) return err('El archivo del correo ya no existe', 404);
    const did = await guardar(c, gid, xid, intONull(f.carpeta_id || 0) ?? abort(500), f.nombre || a.nombre, a.nombre, datos,
      { id: a.correo_id, arch_id: aid, asunto: m ? m.asunto : null });
    return json({ ok: true, id: did });
  }, 'ad_desde_correo');

  app.post('/api/archivo/subir', async (c) => {
    await A.login(c);
    const [gid, xid] = await contexto(c);
    let form: FormData;
    try {
      form = await c.form();
    } catch {
      form = new FormData();
    }
    const a = form.get('archivo');
    if (!a || typeof a === 'string' || !a.name) return err('Elija el archivo');
    if (a.size > MAX_ARCH) return err('El archivo pasa de 10 MB');
    const cid = intONull(form.get('carpeta_id') || 0) ?? abort(500);
    const did = await guardar(c, gid, xid, cid, form.get('nombre') || a.name, a.name, new Uint8Array(await a.arrayBuffer()));
    return json({ ok: true, id: did });
  }, 'ad_subir');

  // ------------------------------------------------------------------ ordenar
  app.post('/api/archivo/carpeta', async (c) => {
    await A.login(c);
    const [gid, xid] = await contexto(c);
    const f = (await c.json<Row>()) || {};
    const n = limpio(f.nombre, 80);
    if (!n) return err('Escriba el nombre de la carpeta');
    const padre = (intONull(f.padre_id || 0) ?? abort(500)) || null;
    if (padre) {
      const p = await carpeta(gid, xid, padre);
      if (p.padre_id) return err('Se pueden hacer subcarpetas de un solo nivel (por ejemplo: Facturas de compra › Noviembre)');
    }
    if (await db.get('SELECT 1 FROM ad_carpeta WHERE gid=? AND xid=? AND COALESCE(padre_id,0)=? AND lower(nombre COLLATE "C")=lower(CAST(? AS text) COLLATE "C")', gid, xid, padre || 0, n)) {
      return err('Ya hay una carpeta con ese nombre');
    }
    const o = Number((await db.get('SELECT MAX(orden) m FROM ad_carpeta WHERE gid=? AND xid=?', gid, xid))!.m || 0) + 1;
    const cid = (await db.run('INSERT INTO ad_carpeta(gid, xid, padre_id, nombre, orden, creado) VALUES(?,?,?,?,?,?) RETURNING id', gid, xid, padre, n, o, ahora())).id;
    return json({ ok: true, id: cid });
  }, 'ad_carpeta_nueva');

  app.put('/api/archivo/carpeta/<int:cid>', async (c) => {
    await A.login(c);
    const [gid, xid] = await contexto(c);
    const cid = Number(c.params.cid);
    await carpeta(gid, xid, cid);
    const n = limpio(((await c.json<Row>()) || {}).nombre, 80);
    if (!n) return err('Escriba el nombre de la carpeta');
    await db.run('UPDATE ad_carpeta SET nombre=? WHERE id=?', n, cid);
    return json({ ok: true });
  }, 'ad_carpeta_cambiar');

  app.delete('/api/archivo/carpeta/<int:cid>', async (c) => {
    await A.login(c);
    const [gid, xid] = await contexto(c);
    const cid = Number(c.params.cid);
    await carpeta(gid, xid, cid);
    if (await db.get('SELECT 1 FROM ad_carpeta WHERE padre_id=?', cid)) return err('La carpeta tiene subcarpetas. Bórrelas primero.');
    if (await db.get('SELECT 1 FROM ad_doc WHERE carpeta_id=? AND borrado IS NULL', cid)) return err('La carpeta tiene documentos. Muévalos o bórrelos primero.');
    // lo que esté en la papelera de esa carpeta queda sin carpeta (se recupera en «Otros documentos»)
    await db.run('UPDATE ad_doc SET carpeta_id=NULL WHERE carpeta_id=?', cid);
    await db.run('DELETE FROM ad_carpeta WHERE id=?', cid);
    return json({ ok: true });
  }, 'ad_carpeta_borrar');

  app.put('/api/archivo/doc/<int:did>', async (c) => {
    await A.login(c);
    const [gid, xid] = await contexto(c);
    const did = Number(c.params.did);
    const d = await doc(gid, xid, did);
    const f = (await c.json<Row>()) || {};
    const sets: string[] = [], vals: unknown[] = [];
    if ('nombre' in f) {
      sets.push('nombre=?');
      vals.push(nombreFinal(f.nombre, d.archivo));
    }
    if ('carpeta_id' in f) {
      const cid = intONull(f.carpeta_id || 0) ?? abort(500);
      await carpeta(gid, xid, cid);
      sets.push('carpeta_id=?');
      vals.push(cid);
    }
    if ('estado' in f) {
      sets.push('estado=?');
      vals.push(f.estado === 'contabilizado' ? 'contabilizado' : 'pendiente');
    }
    if ('nota' in f) {
      sets.push('nota=?');
      vals.push(pslice(String(f.nota || ''), 300));
    }
    if (f.recuperar) {
      const cid = d.carpeta_id;
      if (!cid || !(await db.get('SELECT 1 FROM ad_carpeta WHERE id=?', cid))) {
        await asegurarCarpetas(gid, xid);
        const r = (await db.get("SELECT id FROM ad_carpeta WHERE gid=? AND xid=? ORDER BY (nombre='Otros documentos') DESC, orden DESC LIMIT 1", gid, xid))!;
        sets.push('carpeta_id=?');
        vals.push(r.id);
      }
      sets.push('borrado=NULL');
    }
    if (!sets.length) return json({ ok: true });
    sets.push('cambiado=?');
    vals.push(ahora());
    await db.run(`UPDATE ad_doc SET ${sets.join(', ')} WHERE id=?`, ...vals, did);
    return json({ ok: true });
  }, 'ad_doc_cambiar');

  /** Primero a la Papelera; si ya está en la Papelera, se borra del todo. */
  app.delete('/api/archivo/doc/<int:did>', async (c) => {
    await A.login(c);
    const [gid, xid] = await contexto(c);
    const did = Number(c.params.did);
    const d = await doc(gid, xid, did);
    if (!d.borrado) {
      await db.run('UPDATE ad_doc SET borrado=? WHERE id=?', ahora(), did);
      return json({ ok: true, papelera: true });
    }
    await db.run('DELETE FROM ad_doc WHERE id=?', did);
    if (d.ruta) await borrarArchivo(BUCKET, `archivo/${d.ruta}`);
    return json({ ok: true, papelera: false });
  }, 'ad_doc_borrar');
}

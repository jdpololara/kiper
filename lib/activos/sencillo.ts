/**
 * sencillo.py (2026-12-06): Aula Contable más sencilla, estilo Alegra.
 *  - static/sencillo.js en la página después de firmas.js.
 *  - Cambiar CUALQUIER documento a otro tipo (se suma a corrige_todo): DS con ventas y compras, notas débito con los
 *    de solo asiento, devoluciones/ajustes → comprobante contable, ventas/compras → cotización, remisión u orden.
 *  - Correo interno «Bandeja de entrada» y «Correos del taller» programados por empresa de taller.
 *  - Talleres desactivados (aula.practica_estado) fuera de todo, salvo en la gestión del instructor.
 *  - Buscar cualquier cosa (barra de arriba).
 * Los adjuntos del correo van al almacenamiento de archivos (bucket del taller, carpeta correo/).
 */
import { randomBytes } from 'node:crypto';
import { disposicion } from '@/lib/comun/aula';
import { borrarArchivo, guardarArchivo, leerArchivo } from '@/lib/server/archivos';
import { archivoGrande } from '@/lib/server/subidas';
import { db, intentar, type Row } from '@/lib/server/db';
import { pyDumps, pyG } from '@/lib/server/py';
import { abort, ctxActual, error, HttpError, json, type Ctx } from '@/lib/server/taller-app';
import { ahora, miles, type Activos } from './base';
import { NOMBRE_DOC } from './constantes';
import { COMERCIALES, SIMPLES } from './corrige-todo';
import { cuerpo, intONull, llamar } from './util';

const COM_SIN_CONTA: Record<string, string> = { COT: 'Cotización', REM: 'Remisión', OC: 'Orden de compra' };
const RUTA_COM: Record<string, string> = { COT: 'cotizaciones', REM: 'remisiones', OC: 'ordenes' };
const A_CC = ['NCV', 'NCC', 'AJ', 'AC'];
const MAX_ADJ = 10 * 1024 * 1024;
const MARCAS = /\s*\[(Corregido|Anulado|Tipo cambiado|Productos corregidos)[^\]]*\]/g;
const MIME: Record<string, string> = {
  pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', txt: 'text/plain; charset=utf-8',
  csv: 'text/csv; charset=utf-8', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', xls: 'application/vnd.ms-excel',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', doc: 'application/msword', zip: 'application/zip', xml: 'application/xml',
};
const mime = (n: string) => MIME[n.split('.').pop()?.toLowerCase() ?? ''] ?? 'application/octet-stream';
const esDict = (v: unknown): v is Row => !!v && typeof v === 'object' && !Array.isArray(v);
const argInt = (v: FormDataEntryValue | string | null | undefined) => (typeof v === 'string' && /^\s*[+-]?\d+\s*$/.test(v) ? parseInt(v, 10) : null);
const campo = (f: FormData, k: string) => {
  const v = f.get(k);
  return typeof v === 'string' ? v : null;
};
const pslice = (s: string, n: number) => Array.from(s).slice(0, n).join('');
/** werkzeug.utils.secure_filename */
function secureFilename(nombre: string) {
  const s = nombre.normalize('NFKD').replace(/[^\x00-\x7f]/g, '').replace(/\//g, ' ');
  return s.split(/\s+/).filter(Boolean).join('_').replace(/[^A-Za-z0-9_.-]/g, '').replace(/^[._]+|[._]+$/g, '');
}
const hex8 = () => randomBytes(4).toString('hex');

// fechas «YYYY-MM-DD HH:MM:SS» como en datetime de Python (sin zona: se hace la cuenta en UTC)
function fecha(x: unknown): number | null {
  const s = String(x || '').trim().replace(/T/g, ' ');
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?: (\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?$/.exec(s);
  if (!m) return null;
  const [y, mo, d, h, mi, se] = [+m[1], +m[2], +m[3], +(m[4] ?? 0), +(m[5] ?? 0), +(m[6] ?? 0)];
  const t = Date.UTC(y, mo - 1, d, h, mi, se);
  const D = new Date(t);
  if (D.getUTCFullYear() !== y || D.getUTCMonth() !== mo - 1 || D.getUTCDate() !== d || h > 23 || mi > 59 || se > 59) return null;
  return t;
}
const fstr = (t: number) => new Date(t).toISOString().slice(0, 19).replace('T', ' ');
const DIA = 86400000;
const correr = (x: string, dias: number) => {
  const d = fecha(x);
  return d !== null ? fstr(d + dias * DIA) : x;
};

export function rutasSencillo(A: Activos) {
  const { app } = A;
  const BUCKET = A.taller;
  const NOM = NOMBRE_DOC as Record<string, string>;
  const err = (msg: string, code = 400) => error(msg, code);

  app.reemplazar('index', (orig) => async (c) => {
    const r = await llamar(orig, c);
    const html = await r.text();
    return new Response(html.replace('</body>', `<script src="static/sencillo.js?v=${A.VERSION}"></script>\n</body>`), { status: r.status, headers: r.headers });
  });

  // ============================================================ talleres desactivados = fuera de todo
  async function desactivadasIds(): Promise<Set<number>> {
    const c = ctxActual();
    const ya = c?.cache.get('_sc_desact') as Set<number> | undefined;
    if (ya) return ya;
    const ids = new Set<number>();
    await intentar(async () => {
      for (const r of await db.all('SELECT ref FROM aula.practica_estado WHERE taller=? AND activa=0', A.taller)) {
        const ref = String(r.ref);
        if (ref.startsWith('ej') && /^\d+$/.test(ref.slice(2))) ids.add(parseInt(ref.slice(2), 10));
      }
    }, undefined);
    c?.cache.set('_sc_desact', ids);
    return ids;
  }

  // ============================================================ cambiar CUALQUIER documento a otro tipo
  if (!COMERCIALES.includes('DS')) COMERCIALES.push('DS');
  for (const t of ['NDV', 'NDC']) if (!SIMPLES.includes(t)) SIMPLES.push(t);
  const nom = (t: string) => COM_SIN_CONTA[t] || (NOM[t] ?? t);

  async function doc(c: Ctx, did: number): Promise<[Row, Row]> {
    const e = await A.empresaActual(c);
    const u = c.cache.get('u') as Row | undefined;
    if (!u || !(u.role === 'instructor' || A.corrigiendo(c))) abort(403, 'Solo el instructor puede cambiar el tipo de un documento');
    const d = await db.get('SELECT * FROM documentos WHERE id=? AND empresa_id=?', did, e.id);
    if (!d) abort(404, 'Documento no encontrado');
    return [e, { ...d }];
  }
  const hijos = async (did: number) => (await db.all("SELECT numero FROM documentos WHERE aplica_a=? AND estado='activo' ORDER BY id", did)).map((r) => r.numero);
  /** Tipos que se suman a los de corrige_todo para este documento. */
  async function extras(d: Row): Promise<[string, string][]> {
    const t = d.tipo, out: [string, string][] = [];
    if (d.estado !== 'activo') return out;
    if (t === 'FC') out.push(['DS', 'productos']);
    if (t === 'DS') out.push(['FC', 'productos']);
    if (A_CC.includes(t)) out.push(['CC', 'asiento']);
    if (['FV', 'POS', 'FC', 'DS'].includes(t) && !(await hijos(d.id)).length) for (const x of t === 'FV' || t === 'POS' ? ['COT', 'REM'] : ['OC']) out.push([x, 'comercial']);
    return out;
  }
  const marca = (c: Ctx, antes: string, tipoAntes: string) =>
    intentar(() => A.marcaCorreccion(c, `Tipo cambiado (antes era ${antes}, ${nom(tipoAntes)})`), ` [Tipo cambiado por el instructor el ${ahora()} (antes era ${antes})]`);
  const limpiar = (obs: unknown) => String(obs || '').trim().replace(MARCAS, '');

  app.reemplazar('ct_tipos', (vTipos) => async (c) => {
    await A.login(c);
    const [, d] = await doc(c, Number(c.params.did));
    const r = await llamar(vTipos, c);
    const x = await cuerpo(r);
    if (!esDict(x)) return r;
    const ya = new Set(((x.tipos || []) as Row[]).map((t) => t.tipo));
    for (const [t, modo] of await extras(d)) if (!ya.has(t)) (x.tipos ??= []).push({ tipo: t, nombre: nom(t), modo });
    if (x.tipos && x.tipos.length) x.motivo = null;
    for (const t of (x.tipos || []) as Row[]) t.nombre = nom(t.tipo);
    return json(x);
  });

  app.reemplazar('ct_cambiar', (vCamb) => async (c) => {
    await A.login(c);
    const did = Number(c.params.did);
    const [e, dc] = await doc(c, did);
    const dd: Row = { ...((await c.json<Row>()) || {}) };
    const nuevo = String(dd.tipo || '').toUpperCase();
    const t0 = dc.tipo, eid = e.id, antes = dc.numero;
    if (dc.estado !== 'activo') return err('El documento está anulado.');
    // ---- FC ↔ DS: la misma compra con otro nombre (mismo asiento, mismo kárdex)
    if (((t0 === 'FC' && nuevo === 'DS') || (t0 === 'DS' && nuevo === 'FC')) && !(dd.items && (!Array.isArray(dd.items) || dd.items.length))) {
      const numero = await A.siguienteNumero(eid, nuevo, c);
      await db.run('UPDATE documentos SET tipo=?, numero=?, observaciones=? WHERE id=?', nuevo, numero, String(dc.observaciones || '').trim() + (await marca(c, antes, t0)), did);
      return json({ ok: true, id: did, numero, antes, tipo: nuevo, nombre: nom(nuevo), aplicados: [] });
    }
    // ---- devoluciones y ajustes → comprobante contable (se devuelve el inventario, queda el asiento)
    if (A_CC.includes(t0) && nuevo === 'CC') {
      const r = await A.anularEfectos(eid, did, dc);
      if (r) return r;
      const numero = await A.siguienteNumero(eid, 'CC', c);
      await db.run("UPDATE documentos SET tipo='CC', numero=?, observaciones=?, aplica_a=NULL, turno_id=NULL WHERE id=?", numero, String(dc.observaciones || '').trim() + (await marca(c, antes, t0)), did);
      if (dd.voltear) await db.run('UPDATE asientos SET debito=credito, credito=debito WHERE documento_id=?', did);
      return json({ ok: true, id: did, numero, antes, tipo: 'CC', nombre: nom('CC'), aplicados: [] });
    }
    // ---- venta / compra → cotización, remisión u orden de compra (sin contabilidad ni inventario)
    if (nuevo in COM_SIN_CONTA) {
      if (!(await extras(dc)).some(([t, m]) => t === nuevo && m === 'comercial')) return err(`${antes} no se puede pasar a «${nom(nuevo)}».`);
      let det: unknown;
      try {
        det = JSON.parse(dc.detalle || '[]');
      } catch {
        det = [];
      }
      const its = (esDict(det) ? det.items || [] : Array.isArray(det) ? det : []) as unknown[];
      const items: Row[] = [];
      let sub = 0, iva = 0;
      for (const it of its) {
        if (!esDict(it)) continue;
        const cant = Number(it.cantidad || 0);
        if (!(cant > 0)) continue;
        const base = Number(it.base || 0) || cant * Number(it.precio || 0);
        const vIva = Number(it.iva || 0);
        items.push({ producto_id: it.producto_id ?? null, codigo: it.codigo || '', nombre: it.nombre || it.descripcion || '', cantidad: cant,
          precio: Number(it.precio || (cant ? base / cant : 0)), descuento: Number(it.descuento_pct || it.descuento || 0), iva_pct: Number(it.iva_pct || 0), base, iva: vIva });
        sub += base;
        iva += vIva;
      }
      if (!items.length) return err(`${antes} no tiene productos: no se puede pasar a «${nom(nuevo)}».`);
      try {
        await A.revertirInventario(dc);
      } catch (ex) {
        if (!(ex instanceof HttpError) && !(ex instanceof Error)) throw ex;
        const desc = ex instanceof HttpError ? (ex.mensaje ?? String(ex.status)) : (ex as Error).message;
        return err(`No se puede quitar ${antes} como está: ${desc}. Lo que movió en el inventario ya se usó después; corrija primero esos documentos.`);
      }
      for (const r of await db.all('SELECT producto_id, MIN(id) primero FROM kardex WHERE documento_id=? GROUP BY producto_id', did)) {
        if (!(await db.get('SELECT 1 FROM kardex WHERE producto_id=? AND id>? AND COALESCE(documento_id,0)!=?', r.producto_id, r.primero, did))) {
          await db.run('DELETE FROM kardex WHERE producto_id=? AND documento_id=?', r.producto_id, did);
        }
      }
      await db.run('UPDATE kardex SET documento_id=NULL WHERE documento_id=?', did);
      await db.run('DELETE FROM asientos WHERE documento_id=?', did);
      await db.run('DELETE FROM documentos WHERE id=?', did);
      const numero = await siguienteComercial(eid, nuevo);
      const obs = limpiar(dc.observaciones) + (await marca(c, antes, t0));
      const nid = (await db.run(`INSERT INTO docs_comerciales(empresa_id,tipo,numero,fecha,tercero_id,subtotal,iva,total,detalle,observaciones,estado,usuario_id,creado)
        VALUES(?,?,?,?,?,?,?,?,?,?,'abierta',?,?) RETURNING id`, eid, nuevo, numero, dc.fecha, dc.tercero_id, sub, iva, sub + iva, pyDumps(items), obs, dc.usuario_id, dc.creado)).id;
      const tv = dc.turno_id;
      if (tv) {
        const t = await db.get('SELECT estado FROM pos_turnos WHERE id=?', tv);
        if (t && t.estado === 'cerrado') await A.corrRecalcularCierre(c, eid, tv);
      }
      return json({ ok: true, id: nid, numero, antes, tipo: nuevo, nombre: nom(nuevo), aplicados: [], ruta: `#/${RUTA_COM[nuevo]}/${nid}` });
    }
    // ---- lo demás lo hace corrige_todo (FV/POS/FC/DS con productos, recibos, egresos, notas…)
    if (nuevo === 'DS' && t0 !== 'FC') {
      c.cache.set('forzar_tipo', 'DS');
      try {
        return await llamar(vCamb, c);
      } finally {
        c.cache.delete('forzar_tipo');
      }
    }
    return llamar(vCamb, c);
  });

  async function siguienteComercial(eid: number, tipo: string) {
    const pat = new RegExp('^' + tipo + '-(\\d+)$');
    let n = 0;
    for (const r of await db.all('SELECT numero FROM docs_comerciales WHERE empresa_id=? AND tipo=?', eid, tipo)) {
      const m = pat.exec(r.numero || '');
      if (m) n = Math.max(n, parseInt(m[1], 10));
    }
    return `${tipo}-${String(n + 1).padStart(4, '0')}`;
  }

  // ---- cotización ↔ remisión ↔ orden de compra (mientras esté abierta)
  app.post('/api/sencillo/com/<int:cid>/tipo', async (c) => {
    const u = await A.login(c);
    const cid = Number(c.params.cid);
    const e = await A.empresaActual(c);
    if (!u || !(u.role === 'instructor' || A.corrigiendo(c))) abort(403, 'Solo el instructor puede cambiar el tipo de un documento');
    const x0 = await db.get('SELECT * FROM docs_comerciales WHERE id=? AND empresa_id=?', cid, e.id);
    if (!x0) abort(404, 'Documento no encontrado');
    const x: Row = { ...x0 };
    const nuevo = String(((await c.json<Row>()) || {}).tipo || '').toUpperCase();
    if (!(nuevo in COM_SIN_CONTA) || nuevo === x.tipo) return err('Escoja otro tipo');
    if (x.estado !== 'abierta') return err(`${x.numero} ya está ${x.estado}: solo se cambia el tipo mientras está abierta.`);
    const numero = await siguienteComercial(e.id, nuevo);
    const obs = String(x.observaciones || '').trim() + ` [Tipo cambiado por el instructor (antes era ${x.numero})]`;
    await db.run('UPDATE docs_comerciales SET tipo=?, numero=?, observaciones=? WHERE id=?', nuevo, numero, obs.trim(), cid);
    return { ok: true, id: cid, numero, antes: x.numero, ruta: `#/${RUTA_COM[nuevo]}/${cid}` };
  }, 'sc_com_tipo');

  // ============================================================ talleres desactivados: ejercicios_de y api_ejercicios
  const ed0 = A.ejerciciosDe;
  const gestion = (c: Ctx | null) => {
    if (!c) return true;
    const u = c.cache.get('u') as Row | undefined;
    const p = c.ruta;
    return !!u && u.role === 'instructor' && (p.startsWith('/api/ejercicios') || p.startsWith('/api/instructor/ejercicios') || p.startsWith('/api/aula'));
  };
  A.ejerciciosDe = async (c: Ctx | null, grupo: number | null, soloPublicados: boolean) => {
    const out = await ed0(c, grupo, soloPublicados);
    if (gestion(c ?? ctxActual() ?? null)) return out;
    const fuera = await desactivadasIds();
    return fuera.size ? out.filter((x: Row) => !fuera.has(x.id)) : out;
  };
  app.reemplazar('api_ejercicios', (v) => async (c) => {
    const r = await llamar(v, c);
    const d = await cuerpo(r);
    const fuera = await desactivadasIds();
    const lst = esDict(d) ? d.ejercicios : d;
    if (!Array.isArray(lst) || !fuera.size) return r;
    const act = lst.filter((x: Row) => !fuera.has(x?.id));
    const des = lst.filter((x: Row) => fuera.has(x?.id)).map((x: Row) => ({ ...x, desactivada: true, titulo: (x.titulo || '') + ' (desactivada)' }));
    if (esDict(d)) {
      d.ejercicios = [...act, ...des];
      return json(d);
    }
    return json([...act, ...des]);
  });

  // ============================================================ correo interno «Bandeja de entrada»
  const esInstr = (c: Ctx) => (c.cache.get('u') as Row).role === 'instructor' && !A.corrigiendo(c);
  const nombreU = (u: Row) => String(u.nombre || u.username || '?').trim();
  const fichaDe = (firma: number | null) => intentar(() => A.fichaDeEmpresa(firma as number), null);

  /** [firma, xid, libro] de donde está trabajando el aprendiz; para el instructor, de la empresa que tiene abierta. */
  async function contexto(c: Ctx): Promise<[number | null, number, number | null]> {
    const e = await intentar(() => A.empresaActual(c), null);
    if (!e) {
      if (esInstr(c)) return [null, 0, null];
      return [(c.cache.get('u') as Row).empresa_id ?? null, 0, null];
    }
    return [e.grupo_id || e.id, e.ejercicio_id || 0, e.id];
  }
  async function tituloXid(xid: number) {
    if (!xid) return 'Empresa principal';
    const r = await db.get('SELECT titulo FROM ejercicios WHERE id=?', xid);
    return r ? r.titulo : `Empresa ${xid}`;
  }
  async function nombreFirma(fid: number | null) {
    if (!fid) return 'Todos los Grupos Colaborativos';
    const r = await db.get('SELECT nombre FROM empresas WHERE id=?', fid);
    return r ? r.nombre : '?';
  }
  /** ¿El usuario puede ver este correo? */
  async function visible(c: Ctx, m: Row) {
    const u = c.cache.get('u') as Row;
    if (esInstr(c)) return true;
    if (m.de_uid === u.id) return true;
    if ((m.llega || '') > ahora()) return false;
    if (m.para === 'aprendiz') return m.para_uid === u.id;
    if (m.para !== 'empresa') return false;
    const gid = u.empresa_id;
    if (m.para_uid && m.para_uid !== u.id) return false;
    if (m.firma_id) return m.firma_id === gid;
    return m.ficha_id === (await fichaDe(gid));
  }
  async function recibidosAprendiz(c: Ctx, gid: number, xid: number) {
    const u = c.cache.get('u') as Row;
    return (await db.all(`SELECT * FROM sc_correo WHERE de_uid!=? AND ((para='aprendiz' AND para_uid=?) OR (para='empresa' AND xid=? AND
      (firma_id=? OR (firma_id IS NULL AND ficha_id=?)) AND (para_uid IS NULL OR para_uid=?))) AND COALESCE(llega,'')<=?
      ORDER BY COALESCE(llega, creado) DESC, id DESC LIMIT 300`, u.id, u.id, xid, gid, await fichaDe(gid), u.id, ahora())).map((r) => ({ ...r }));
  }
  async function resumen(c: Ctx, m: Row, uid: number) {
    const v = await db.get('SELECT leido, registrado FROM sc_correo_visto WHERE correo_id=? AND uid=?', m.id, uid);
    const n = Number((await db.get('SELECT COUNT(*) n FROM sc_correo_arch WHERE correo_id=?', m.id))!.n);
    let para = m.para === 'instructor' ? 'Instructor' : m.para === 'empresa' ? (await nombreFirma(m.firma_id)) + ' · ' + (await tituloXid(m.xid)) : '';
    if (m.para_uid) {
      const r = await db.get('SELECT nombre, username FROM users WHERE id=?', m.para_uid);
      if (r) para = (para ? para + ' · ' : '') + nombreU(r);
    }
    if (m.para_correo) para = m.para_correo + (esInstr(c) ? ' (le llega a usted)' : '');
    let de = m.de_nombre || '?';
    if (m.de_firma) de += ' · ' + (await nombreFirma(m.de_firma)) + (m.de_xid === null || m.de_xid === undefined ? '' : ' · ' + (await tituloXid(m.de_xid)));
    if (m.rem_id) {
      const r = await db.get('SELECT nombre, correo FROM sc_remitente WHERE id=?', m.rem_id);
      if (r) de = (r.nombre || de) + (r.correo ? ` <${r.correo}>` : '');
      if (!esInstr(c)) {
        const e = await intentar(() => A.empresaActual(c), null);
        if (e) para = e.nombre || para;
      }
    }
    return { id: m.id, asunto: m.asunto || '(sin asunto)', de, para, creado: m.llega || m.creado, leido: !!(v && v.leido), registrado: v ? v.registrado : null,
      adjuntos: n, con_doc: !!m.doc, vista: pslice(m.cuerpo || '', 90) };
  }
  async function sinDesact(ms: Row[]) {
    const fuera = await desactivadasIds();
    if (!fuera.size) return ms;
    return ms.filter((m) => !(fuera.has(m.xid || 0) || fuera.has(m.de_xid || 0)));
  }
  async function buscarCorreo(c: Ctx, q: string) {
    const u = c.cache.get('u') as Row;
    const lk = `%${q}%`;
    let ms: Row[];
    if (esInstr(c)) {
      ms = (await db.all('SELECT * FROM sc_correo WHERE (de_uid=? OR para=\'instructor\') AND (asunto ILIKE ? OR cuerpo ILIKE ? OR de_nombre ILIKE ?) ORDER BY id DESC LIMIT 30', u.id, lk, lk, lk)).map((r) => ({ ...r }));
    } else {
      const [gid, xid] = await contexto(c);
      const mios = (await db.all('SELECT * FROM sc_correo WHERE de_uid=? ORDER BY id DESC LIMIT 300', u.id)).map((r) => ({ ...r }));
      const ql = q.toLowerCase();
      ms = [...(gid ? await recibidosAprendiz(c, gid, xid) : []), ...mios].filter((m) => `${m.asunto || ''} ${m.cuerpo || ''} ${m.de_nombre || ''}`.toLowerCase().includes(ql));
    }
    return (await sinDesact(ms)).map((m) => ({ t: m.asunto || '(sin asunto)', s: `${m.de_nombre || ''} · ${String(m.creado || '').slice(0, 10)}`, h: `#/correo/${m.id}` }));
  }

  app.get('/api/correo', async (c) => {
    const u = await A.login(c);
    const caja = c.args.get('caja') || 'recibidos';
    if (esInstr(c)) {
      const f = await A.fichaActual(c);
      const ms = caja === 'enviados'
        ? await db.all('SELECT * FROM sc_correo WHERE de_uid=? AND plan_id IS NULL ORDER BY id DESC LIMIT 300', u.id)
        : await db.all("SELECT * FROM sc_correo WHERE para='instructor' AND (ficha_id IS NULL OR ficha_id=?) ORDER BY id DESC LIMIT 300", f);
      const out = [];
      for (const m of await sinDesact(ms.map((r) => ({ ...r })))) out.push(await resumen(c, m, u.id));
      return json({ instructor: true, caja, correos: out });
    }
    const [gid, xid] = await contexto(c);
    if (!gid) return json({ caja, correos: [], empresa: null });
    const ms = caja === 'enviados' ? (await db.all('SELECT * FROM sc_correo WHERE de_uid=? ORDER BY id DESC LIMIT 300', u.id)).map((r) => ({ ...r })) : await recibidosAprendiz(c, gid, xid);
    const out = [];
    for (const m of await sinDesact(ms)) out.push(await resumen(c, m, u.id));
    return json({ caja, correos: out, empresa: (await nombreFirma(gid)) + ' · ' + (await tituloXid(xid)) });
  }, 'sc_correo_lista');

  app.get('/api/correo/sin_leer', async (c) => {
    const u = await A.login(c);
    let ms: Row[];
    if (esInstr(c)) ms = await sinDesact((await db.all("SELECT id, xid, de_xid FROM sc_correo WHERE para='instructor' AND (ficha_id IS NULL OR ficha_id=?)", await A.fichaActual(c))).map((r) => ({ ...r })));
    else {
      const [gid, xid] = await contexto(c);
      ms = gid ? await recibidosAprendiz(c, gid, xid) : [];
    }
    if (!ms.length) return json({ n: 0 });
    const ids = ms.map((m) => m.id);
    const leidos = new Set((await db.all(`SELECT correo_id FROM sc_correo_visto WHERE uid=? AND leido IS NOT NULL AND correo_id IN (${ids.map(() => '?').join(',')})`, u.id, ...ids)).map((r) => r.correo_id));
    return json({ n: ids.filter((i) => !leidos.has(i)).length });
  }, 'sc_correo_sin_leer');

  async function uno(c: Ctx, cid: number) {
    const m = await db.get('SELECT * FROM sc_correo WHERE id=?', cid);
    if (!m || !(await visible(c, { ...m }))) abort(404, 'Correo no encontrado');
    return { ...m } as Row;
  }
  /** Aprendices que deben recibir un correo a una empresa (para «Leído por»). */
  async function destinatarios(m: Row) {
    let ids: number[];
    if (m.para === 'aprendiz') ids = [m.para_uid];
    else if (m.para === 'empresa') {
      if (m.para_uid) ids = [m.para_uid];
      else if (m.firma_id) ids = (await db.all("SELECT id FROM users WHERE empresa_id=? AND role='aprendiz' AND activo=1 ORDER BY id", m.firma_id)).map((r) => r.id);
      else ids = (await db.all(`SELECT u.id FROM users u JOIN empresas e ON e.id=u.empresa_id WHERE u.role='aprendiz' AND u.activo=1
        AND e.grupo_id IS NULL AND COALESCE(e.ficha_id,1)=? ORDER BY u.id`, m.ficha_id || 1)).map((r) => r.id);
    } else return [];
    const out: Row[] = [];
    for (const uid of ids) {
      const r = await db.get('SELECT u.nombre, u.username, v.leido, v.registrado FROM users u LEFT JOIN sc_correo_visto v ON v.uid=u.id AND v.correo_id=? WHERE u.id=?', m.id, uid);
      if (r) out.push({ uid, nombre: nombreU(r), leido: r.leido, registrado: r.registrado });
    }
    return out.sort((a, b) => (a.nombre.toLowerCase() < b.nombre.toLowerCase() ? -1 : a.nombre.toLowerCase() > b.nombre.toLowerCase() ? 1 : 0));
  }

  app.get('/api/correo/<int:cid>', async (c) => {
    const u = await A.login(c);
    const cid = Number(c.params.cid);
    const m = await uno(c, cid);
    if (m.de_uid !== u.id) {
      await db.run('INSERT INTO sc_correo_visto(correo_id, uid, leido) VALUES(?,?,?) ON CONFLICT(correo_id, uid) DO UPDATE SET leido=COALESCE(sc_correo_visto.leido, excluded.leido)', cid, u.id, ahora());
    }
    const x: Row = await resumen(c, m, u.id);
    Object.assign(x, { cuerpo: m.cuerpo || '', doc: m.doc ? JSON.parse(m.doc) : null, mio: m.de_uid === u.id, puede_responder: true,
      archivos: (await db.all('SELECT id, nombre, tam FROM sc_correo_arch WHERE correo_id=? ORDER BY id', cid)).map((r) => ({ ...r })) });
    if (esInstr(c) && m.de_uid === u.id) x.destinatarios = await destinatarios(m);
    return json(x);
  }, 'sc_correo_ver');

  app.post('/api/correo/<int:cid>/registrado', async (c) => {
    const u = await A.login(c);
    const cid = Number(c.params.cid);
    await uno(c, cid);
    const como = pslice(String(((await c.json<Row>()) || {}).como || 'registrado'), 80);
    await db.run('INSERT INTO sc_correo_visto(correo_id, uid, leido, registrado) VALUES(?,?,?,?) ON CONFLICT(correo_id, uid) DO UPDATE SET registrado=excluded.registrado',
      cid, u.id, ahora(), `${como} · ${ahora()}`);
    return { ok: true };
  }, 'sc_correo_registrado');

  app.get('/api/correo/arch/<int:aid>', async (c) => {
    await A.login(c);
    const a = await db.get('SELECT * FROM sc_correo_arch WHERE id=?', Number(c.params.aid));
    if (!a) abort(404);
    await uno(c, a.correo_id);
    const datos = await leerArchivo(BUCKET, `correo/${a.ruta}`);
    if (!datos) abort(404);
    const grande = await archivoGrande(BUCKET, `correo/${a.ruta}`, datos.length, c.args.get('bajar') === '1' ? a.nombre || 'archivo' : undefined);
    if (grande) return grande;
    return new Response(datos as BodyInit, { headers: { 'Content-Type': mime(a.nombre || ''), 'Content-Disposition': disposicion(a.nombre || 'archivo', c.args.get('bajar') === '1'),
      'Cache-Control': 'no-cache' } });
  }, 'sc_correo_arch');

  app.get('/api/correo/destinos', async (c) => {
    await A.login(c);
    if (esInstr(c)) {
      const f = await A.fichaActual(c);
      const fs = (await db.all('SELECT id, nombre FROM empresas WHERE grupo_id IS NULL AND COALESCE(ficha_id,1)=? ORDER BY nombre, id', f)).map((r) => ({ ...r }));
      for (const x of fs) {
        x.empresas = [{ xid: 0, titulo: 'Empresa principal' }, ...(await A.ejerciciosDe(c, x.id, false)).map((e: Row) => ({ xid: e.id, titulo: e.titulo }))];
        x.aprendices = (await db.all("SELECT id, nombre, username FROM users WHERE empresa_id=? AND role='aprendiz' AND activo=1 ORDER BY nombre, username, id", x.id))
          .map((a) => ({ uid: a.id, nombre: nombreU(a) }));
      }
      return json({ instructor: true, firmas: fs });
    }
    const [gid, xid] = await contexto(c);
    if (!gid) return json({ firmas: [] });
    const f = await fichaDe(gid);
    const otras = (await db.all('SELECT id, nombre FROM empresas WHERE grupo_id IS NULL AND COALESCE(ficha_id,1)=? AND id!=? ORDER BY nombre, id', f || 1, gid)).map((r) => ({ ...r }));
    const sug = xid ? (await db.all('SELECT nombre, correo, tipo FROM sc_remitente WHERE xid=? ORDER BY nombre, id', xid)).map((r) => ({ ...r })) : [];
    return json({ firmas: otras, xid, empresa: await tituloXid(xid), sugeridos: sug });
  }, 'sc_correo_destinos');

  app.get('/api/correo/mis_docs', async (c) => {
    await A.login(c);
    const e = await intentar(() => A.empresaActual(c), null);
    if (!e) return json([]);
    const ds: Row[] = (await db.all(`SELECT d.id, d.tipo, d.numero, d.fecha, d.total, t.nombre tercero FROM documentos d LEFT JOIN terceros t ON t.id=d.tercero_id
      WHERE d.empresa_id=? AND d.estado='activo' ORDER BY d.fecha DESC, d.id DESC LIMIT 300`, e.id)).map((r) => ({ ...r, nombre: NOM[r.tipo] ?? r.tipo }));
    for (const d of await db.all(`SELECT c.id, c.tipo, c.numero, c.fecha, c.total, t.nombre tercero FROM docs_comerciales c LEFT JOIN terceros t ON t.id=c.tercero_id
      WHERE c.empresa_id=? AND c.estado!='anulada' ORDER BY c.fecha DESC, c.id DESC LIMIT 100`, e.id)) {
      ds.push({ ...d, nombre: COM_SIN_CONTA[d.tipo] ?? d.tipo, id: 'c' + d.id });
    }
    return json(ds);
  }, 'sc_correo_mis_docs');

  /** Copia del documento del sistema (como quedó al enviarlo), para que el otro lo vea aunque no tenga ese libro. */
  async function fotoDoc(c: Ctx, ref: string) {
    const e = await A.empresaActual(c);
    const emp = { nombre: e.nombre ?? null, nit: e.nit ?? null, direccion: e.direccion ?? null };
    if (ref.startsWith('c')) {
      const id = intONull(ref.slice(1));
      if (id === null) abort(500);
      const r = await db.get('SELECT c.*, t.nombre tercero, t.doc tercero_doc FROM docs_comerciales c LEFT JOIN terceros t ON t.id=c.tercero_id WHERE c.id=? AND c.empresa_id=?', id, e.id);
      if (!r) abort(404, 'Documento no encontrado');
      const its = JSON.parse(r.detalle || '[]') as Row[];
      return { tipo: r.tipo, nombre: COM_SIN_CONTA[r.tipo] ?? r.tipo, numero: r.numero, fecha: r.fecha, empresa: emp, tercero: r.tercero, tercero_doc: r.tercero_doc,
        subtotal: r.subtotal, iva: r.iva, total: r.total,
        items: its.map((i) => ({ nombre: i.nombre ?? null, cantidad: i.cantidad ?? null, precio: i.precio ?? null, iva: i.iva ?? null, total: (i.base || 0) + (i.iva || 0) })),
        asiento: [], observaciones: r.observaciones };
    }
    const id = intONull(ref);
    if (id === null) abort(500);
    const r0 = await db.get('SELECT d.*, t.nombre tercero, t.doc tercero_doc FROM documentos d LEFT JOIN terceros t ON t.id=d.tercero_id WHERE d.id=? AND d.empresa_id=?', id, e.id);
    if (!r0) abort(404, 'Documento no encontrado');
    const r: Row = { ...r0 };
    let det: unknown;
    try {
      det = JSON.parse(r.detalle || '[]');
    } catch {
      det = [];
    }
    const its = (esDict(det) ? det.items || [] : Array.isArray(det) ? det : []) as unknown[];
    const items = its.filter(esDict).map((i) => ({ nombre: i.nombre || i.descripcion || null, cantidad: i.cantidad ?? null, precio: i.precio ?? null, iva: i.iva ?? null,
      total: (i.base || 0) + (i.iva || 0) }));
    const asi = (await db.all('SELECT cuenta, debito, credito FROM asientos WHERE documento_id=? ORDER BY id', r.id)).map((x) => ({ cuenta: x.cuenta, debito: x.debito, credito: x.credito }));
    return { tipo: r.tipo, nombre: NOM[r.tipo] ?? r.tipo, numero: r.numero, fecha: r.fecha, empresa: emp, tercero: r.tercero ?? null, tercero_doc: r.tercero_doc ?? null,
      subtotal: r.subtotal ?? null, iva: r.iva ?? null, total: r.total ?? null, items, asiento: asi, observaciones: r.observaciones ?? null };
  }

  const archivosDe = (f: FormData, k: string) => f.getAll(k).filter((a): a is File => typeof a !== 'string' && !!a && !!a.name);
  async function formDe(c: Ctx) {
    try {
      return await c.form();
    } catch {
      return new FormData();
    }
  }
  async function guardarArch(prefijo: string | number, archivos: File[]) {
    const out: [string, string, number][] = [];
    for (const a of archivos) {
      const nom = pslice(String(a.name || 'archivo').trim(), 150);
      const ruta = `${prefijo}_${hex8()}_${secureFilename(nom) || 'archivo'}`;
      const datos = new Uint8Array(await a.arrayBuffer());
      await guardarArchivo(BUCKET, `correo/${ruta}`, datos);
      out.push([nom, ruta, datos.length]);
    }
    return out;
  }
  const tamOk = (archivos: File[]) => archivos.reduce((s, a) => s + a.size, 0) <= MAX_ADJ;

  app.post('/api/correo', async (c) => {
    const u = await A.login(c);
    const f = await formDe(c);
    const asunto = pslice(String(campo(f, 'asunto') || '').trim(), 200);
    const cuerpoT = pslice(String(campo(f, 'cuerpo') || '').trim(), 20000);
    let para = campo(f, 'para') || '';
    const respA = argInt(campo(f, 'resp_a'));
    const archivos = archivosDe(f, 'archivos');
    if (!asunto && !cuerpoT && !archivos.length && !campo(f, 'doc')) return err('Escriba el asunto o el mensaje');
    let firmaId: number | null = argInt(campo(f, 'firma_id')) || null;
    let xid = argInt(campo(f, 'xid')) || 0;
    let paraUid: number | null = argInt(campo(f, 'para_uid')) || null;
    let paraCorreo: string | null = null;
    let deFirma: number | null, deXid: number | null, ficha: unknown;
    if (esInstr(c)) {
      [deFirma, deXid, ficha] = [null, null, await A.fichaActual(c)];
      if (respA) {
        const o = await uno(c, respA);
        if (o.de_uid === u.id) return err('Ese correo es suyo');
        [para, firmaId, xid, paraUid] = ['aprendiz', o.de_firma, o.de_xid || 0, o.de_uid];
      } else if (para !== 'empresa') return err('Escoja a qué empresa lo manda');
      if (firmaId && !(await db.get('SELECT 1 FROM empresas WHERE id=? AND grupo_id IS NULL', firmaId))) return err('Ese Grupo Colaborativo no existe');
    } else {
      const [gid, cx] = await contexto(c);
      if (!gid) return err('Primero entre a su empresa');
      [deFirma, deXid, ficha] = [gid, cx, await fichaDe(gid)];
      // el aprendiz escribe a quién lo manda (cualquier correo); como es didáctico, le llega al instructor
      paraCorreo = pslice(String(campo(f, 'para_correo') || '').trim(), 200) || null;
      if (paraCorreo) {
        if (respA) await uno(c, respA);
        [para, firmaId, xid, paraUid] = ['instructor', null, 0, null];
      } else if (respA) {
        const o = await uno(c, respA);
        if (o.de_firma && o.de_firma !== gid) [para, firmaId, xid, paraUid] = ['empresa', o.de_firma, o.de_xid || 0, null];
        else [para, firmaId, xid, paraUid] = ['instructor', null, 0, null];
      } else if (para === 'instructor') [firmaId, xid, paraUid] = [null, 0, null];
      else if (para === 'empresa') {
        if (!firmaId || firmaId === gid) return err('Escoja la otra empresa');
        if ((await fichaDe(firmaId)) !== ficha) return err('Esa empresa no es de su grupo');
        [xid, paraUid] = [cx, null];
      } else return err('Escoja a quién se lo manda');
    }
    if (!tamOk(archivos)) return err('Los archivos pasan de 10 MB. Mande menos o más livianos.');
    const docRef = campo(f, 'doc');
    const doc = docRef ? pyDumps(await fotoDoc(c, docRef)) : null;
    const cid = (await db.run(`INSERT INTO sc_correo(ficha_id, de_uid, de_nombre, de_firma, de_xid, para, firma_id, xid, para_uid, asunto, cuerpo, doc, resp_a, creado, para_correo)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) RETURNING id`, ficha ?? null, u.id, nombreU(u) + (esInstr(c) ? ' (instructor)' : ''), deFirma, deXid, para, firmaId, xid, paraUid,
    asunto || '(sin asunto)', cuerpoT, doc, respA, ahora(), paraCorreo)).id;
    for (const [n, ruta, tam] of await guardarArch(cid, archivos)) await db.run('INSERT INTO sc_correo_arch(correo_id, nombre, ruta, tam) VALUES(?,?,?,?)', cid, n, ruta, tam);
    return { ok: true, id: cid };
  }, 'sc_correo_enviar');

  // ------------------------------------------------ «Correos del taller» (simulación por empresa de taller)
  const soloInstr = (c: Ctx) => {
    if (!esInstr(c)) abort(403);
  };
  async function ejer(xid: number) {
    const r = await db.get('SELECT * FROM ejercicios WHERE id=?', xid);
    if (!r) abort(404, 'Empresa de taller no encontrada');
    return { ...r } as Row;
  }
  async function firmasDe(ej: Row) {
    const gs = JSON.parse(ej.grupos || '[]') as number[];
    const fs = (await db.all('SELECT id, nombre FROM empresas WHERE grupo_id IS NULL AND COALESCE(ficha_id,1)=? ORDER BY nombre, id', ej.ficha_id || 1)).map((r) => ({ ...r }));
    return fs.filter((f) => !gs.length || gs.includes(f.id));
  }
  /** Crea o actualiza la copia del correo programado para un Grupo Colaborativo. */
  async function entregar(c: Ctx, plan: Row, firma: number, llega: string) {
    const rem = await db.get('SELECT nombre FROM sc_remitente WHERE id=?', plan.rem_id);
    const ex = await db.get('SELECT id FROM sc_correo WHERE plan_id=? AND firma_id=? ORDER BY id', plan.id, firma);
    let cid: number;
    if (ex) {
      await db.run('UPDATE sc_correo SET llega=?, asunto=?, cuerpo=?, rem_id=?, de_nombre=? WHERE id=?', llega, plan.asunto, plan.cuerpo, plan.rem_id, rem ? rem.nombre : '?', ex.id);
      cid = ex.id;
    } else {
      cid = (await db.run(`INSERT INTO sc_correo(ficha_id, de_uid, de_nombre, de_firma, de_xid, para, firma_id, xid, para_uid, asunto, cuerpo, doc, resp_a, creado, llega, rem_id, plan_id)
        VALUES(?,?,?,NULL,NULL,'empresa',?,?,NULL,?,?,NULL,NULL,?,?,?,?) RETURNING id`, await fichaDe(firma), (c.cache.get('u') as Row).id, rem ? rem.nombre : '?', firma, plan.xid,
      plan.asunto, plan.cuerpo, ahora(), llega, plan.rem_id, plan.id)).id;
    }
    const ya = new Set((await db.all('SELECT ruta FROM sc_correo_arch WHERE correo_id=?', cid)).map((r) => r.ruta));
    for (const a of await db.all('SELECT nombre, ruta, tam FROM sc_plan_arch WHERE plan_id=? ORDER BY id', plan.id)) {
      if (!ya.has(a.ruta)) await db.run('INSERT INTO sc_correo_arch(correo_id, nombre, ruta, tam) VALUES(?,?,?,?)', cid, a.nombre, a.ruta, a.tam);
    }
    return cid;
  }
  async function quitarArchivo(ruta: string) {
    if ((await db.get('SELECT 1 FROM sc_correo_arch WHERE ruta=?', ruta)) || (await db.get('SELECT 1 FROM sc_plan_arch WHERE ruta=?', ruta))) return;
    await borrarArchivo(BUCKET, `correo/${ruta}`);
  }
  async function borrarCopia(cid: number) {
    const rutas = (await db.all('SELECT ruta FROM sc_correo_arch WHERE correo_id=?', cid)).map((r) => r.ruta);
    await db.run('DELETE FROM sc_correo_arch WHERE correo_id=?', cid);
    await db.run('DELETE FROM sc_correo_visto WHERE correo_id=?', cid);
    await db.run('DELETE FROM sc_correo WHERE id=?', cid);
    for (const r of rutas) await quitarArchivo(r);
  }

  app.get('/api/sencillo/taller/<int:xid>/correos', async (c) => {
    await A.login(c);
    soloInstr(c);
    const xid = Number(c.params.xid);
    const ej = await ejer(xid);
    const fs = await firmasDe(ej);
    const ya = ahora();
    const rems = (await db.all('SELECT * FROM sc_remitente WHERE xid=? ORDER BY tipo, nombre, id', xid)).map((r) => ({ ...r }));
    const planes: Row[] = (await db.all('SELECT * FROM sc_plan WHERE xid=? ORDER BY llega, id', xid)).map((r) => ({ ...r }));
    for (const p of planes) {
      p.archivos = (await db.all('SELECT id, nombre, tam FROM sc_plan_arch WHERE plan_id=? ORDER BY id', p.id)).map((r) => ({ ...r }));
      const envs: Row[] = [];
      for (const m of await db.all('SELECT id, firma_id, llega FROM sc_correo WHERE plan_id=? ORDER BY llega, id', p.id)) {
        const dest = await destinatarios({ ...m, para: 'empresa', para_uid: null, ficha_id: null });
        envs.push({ correo_id: m.id, firma_id: m.firma_id, firma: await nombreFirma(m.firma_id), llega: m.llega, entregado: (m.llega || '') <= ya, total: dest.length,
          leidos: dest.filter((d) => d.leido).length, registrados: dest.filter((d) => d.registrado).length });
      }
      p.envios = envs;
    }
    return json({ xid, titulo: ej.titulo, ahora: ya, remitentes: rems, planes, firmas: fs });
  }, 'sc_taller_correos');

  app.post('/api/sencillo/taller/<int:xid>/remitentes', async (c) => {
    await A.login(c);
    soloInstr(c);
    const xid = Number(c.params.xid);
    await ejer(xid);
    const d = (await c.json<Row>()) || {};
    const nombre = pslice(String(d.nombre || '').trim(), 150);
    if (!nombre) return err('Escriba el nombre de la empresa que envía');
    const vals = [nombre, pslice(String(d.nit || '').trim(), 40), pslice(String(d.correo || '').trim(), 150), pslice(String(d.tipo || 'Proveedor').trim(), 30)];
    let rid: number;
    if (d.id) {
      rid = intONull(d.id) ?? abort(500);
      await db.run('UPDATE sc_remitente SET nombre=?, nit=?, correo=?, tipo=? WHERE id=? AND xid=?', ...vals, rid, xid);
      await db.run('UPDATE sc_correo SET de_nombre=? WHERE rem_id=?', nombre, rid);
    } else rid = (await db.run('INSERT INTO sc_remitente(xid, nombre, nit, correo, tipo, creado) VALUES(?,?,?,?,?,?) RETURNING id', xid, ...vals, ahora())).id;
    return { ok: true, id: rid };
  }, 'sc_taller_rem');

  app.delete('/api/sencillo/remitente/<int:rid>', async (c) => {
    await A.login(c);
    soloInstr(c);
    const rid = Number(c.params.rid);
    if (await db.get('SELECT 1 FROM sc_plan WHERE rem_id=?', rid)) return err('Ese remitente tiene correos. Bórrelos primero o cámbieles el remitente.');
    await db.run('DELETE FROM sc_remitente WHERE id=?', rid);
    return { ok: true };
  }, 'sc_rem_borrar');

  app.post('/api/sencillo/taller/<int:xid>/planes', async (c) => {
    await A.login(c);
    soloInstr(c);
    const xid = Number(c.params.xid);
    await ejer(xid);
    const f = await formDe(c);
    const remId = argInt(campo(f, 'rem_id'));
    if (!remId || !(await db.get('SELECT 1 FROM sc_remitente WHERE id=? AND xid=?', remId, xid))) return err('Escoja quién lo envía (remitente)');
    const asunto = pslice(String(campo(f, 'asunto') || '').trim(), 200);
    const cuerpoT = pslice(String(campo(f, 'cuerpo') || '').trim(), 20000);
    if (!asunto) return err('Escriba el asunto');
    const d = fecha(campo(f, 'llega'));
    if (d === null) return err('Escriba la fecha y la hora en que llega');
    const llega = fstr(d);
    const archivos = archivosDe(f, 'archivos');
    if (!tamOk(archivos)) return err('Los archivos pasan de 10 MB. Mande menos o más livianos.');
    let pid = argInt(campo(f, 'id'));
    let corr = 0;
    if (pid) {
      const viejo = await db.get('SELECT * FROM sc_plan WHERE id=? AND xid=?', pid, xid);
      if (!viejo) return err('Correo no encontrado', 404);
      await db.run('UPDATE sc_plan SET rem_id=?, asunto=?, cuerpo=?, llega=? WHERE id=?', remId, asunto, cuerpoT, llega, pid);
      const fv = fecha(viejo.llega);
      corr = fv !== null ? d - fv : 0;
    } else {
      pid = (await db.run('INSERT INTO sc_plan(xid, rem_id, asunto, cuerpo, llega, creado) VALUES(?,?,?,?,?,?) RETURNING id', xid, remId, asunto, cuerpoT, llega, ahora())).id as number;
    }
    for (const [n, ruta, tam] of await guardarArch(`p${pid}`, archivos)) await db.run('INSERT INTO sc_plan_arch(plan_id, nombre, ruta, tam) VALUES(?,?,?,?)', pid, n, ruta, tam);
    for (const aid0 of f.getAll('quitar_arch')) {
      const aid = intONull(aid0) ?? abort(500);
      const a = await db.get('SELECT ruta FROM sc_plan_arch WHERE id=? AND plan_id=?', aid, pid);
      if (a) {
        await db.run('DELETE FROM sc_plan_arch WHERE id=?', aid);
        const ids = (await db.all('SELECT id FROM sc_correo WHERE plan_id=?', pid)).map((r) => r.id);
        if (ids.length) await db.run(`DELETE FROM sc_correo_arch WHERE ruta=? AND correo_id IN (${ids.map(() => '?').join(',')})`, a.ruta, ...ids);
        await quitarArchivo(a.ruta);
      }
    }
    const plan = { ...(await db.get('SELECT * FROM sc_plan WHERE id=?', pid))! };
    for (const m of await db.all('SELECT id, firma_id, llega FROM sc_correo WHERE plan_id=? ORDER BY id', pid)) {
      const fm = fecha(m.llega);
      await entregar(c, plan, m.firma_id, fm !== null ? fstr(fm + corr) : llega);
    }
    return { ok: true, id: pid };
  }, 'sc_taller_plan');

  /** Borra el correo programado y sus copias que todavía no han llegado. Los que ya llegaron se quedan en las bandejas. */
  app.delete('/api/sencillo/plan/<int:pid>', async (c) => {
    await A.login(c);
    soloInstr(c);
    const pid = Number(c.params.pid);
    for (const m of await db.all("SELECT id FROM sc_correo WHERE plan_id=? AND COALESCE(llega,'')>? ORDER BY id", pid, ahora())) await borrarCopia(m.id);
    const rutas = (await db.all('SELECT ruta FROM sc_plan_arch WHERE plan_id=?', pid)).map((r) => r.ruta);
    await db.run('DELETE FROM sc_plan_arch WHERE plan_id=?', pid);
    await db.run('UPDATE sc_correo SET plan_id=NULL WHERE plan_id=?', pid);
    await db.run('DELETE FROM sc_plan WHERE id=?', pid);
    for (const r of rutas) await quitarArchivo(r);
    return { ok: true };
  }, 'sc_plan_borrar');

  /** Manda los correos programados a los Grupos Colaborativos. dias = {firma_id: n} corre la llegada n días para ese grupo. */
  app.post('/api/sencillo/taller/<int:xid>/enviar', async (c) => {
    await A.login(c);
    soloInstr(c);
    const xid = Number(c.params.xid);
    const ej = await ejer(xid);
    const d = (await c.json<Row>()) || {};
    const validas = new Set((await firmasDe(ej)).map((f) => f.id as number));
    const firmas: number[] = [];
    for (const x of (d.firmas && (!Array.isArray(d.firmas) || d.firmas.length) ? d.firmas : [...validas]) as unknown[]) {
      const n = intONull(x);
      if (n === null) abort(500);
      if (validas.has(n)) firmas.push(n);
    }
    if (!firmas.length) return err('Escoja a qué Grupos Colaborativos se los manda');
    let planes = (await db.all('SELECT * FROM sc_plan WHERE xid=? ORDER BY id', xid)).map((r) => ({ ...r }));
    if (d.planes && (!Array.isArray(d.planes) || d.planes.length)) {
      const sel = new Set((d.planes as unknown[]).map((x) => intONull(x) ?? abort(500)));
      planes = planes.filter((p) => sel.has(p.id));
    }
    if (!planes.length) return err('No hay correos para mandar');
    const dias = d.dias || {};
    let n = 0;
    for (const p of planes) {
      for (const fid of firmas) {
        const k0 = esDict(dias) ? (dias[String(fid)] ?? 0) : dias;
        const k = intONull(k0 || 0) ?? 0;
        await entregar(c, p, fid, correr(p.llega, k));
        n++;
      }
    }
    return { ok: true, n };
  }, 'sc_taller_enviar');

  /** Corre N días todas las fechas de los correos de este taller que todavía no han llegado. */
  app.post('/api/sencillo/taller/<int:xid>/mover', async (c) => {
    await A.login(c);
    soloInstr(c);
    const xid = Number(c.params.xid);
    await ejer(xid);
    const dias = intONull(((await c.json<Row>()) || {}).dias || 0) ?? 0;
    if (!dias) return err('Escriba cuántos días (por ejemplo 7 o -2)');
    const ya = ahora();
    for (const p of await db.all("SELECT id, llega FROM sc_plan WHERE xid=? AND COALESCE(llega,'')>? ORDER BY id", xid, ya)) {
      await db.run('UPDATE sc_plan SET llega=? WHERE id=?', correr(p.llega, dias), p.id);
    }
    let n = 0;
    for (const m of await db.all("SELECT id, llega FROM sc_correo WHERE xid=? AND plan_id IS NOT NULL AND COALESCE(llega,'')>? ORDER BY id", xid, ya)) {
      await db.run('UPDATE sc_correo SET llega=? WHERE id=?', correr(m.llega, dias), m.id);
      n++;
    }
    return { ok: true, n };
  }, 'sc_taller_mover');

  // ============================================================ buscar cualquier cosa (barra de arriba)
  app.get('/api/sencillo/buscar', async (c) => {
    const u = await A.login(c);
    const q = String(c.args.get('q') || '').trim();
    if (Array.from(q).length < 2) return json({ grupos: [] });
    const lk = `%${q}%`;
    const instr = u.role === 'instructor' && !A.corrigiendo(c);
    const out: Row[] = [];
    const grupo = (titulo: string, items: Row[]) => {
      if (items.length) out.push({ titulo, items: items.slice(0, 8) });
    };
    const e = await intentar(() => A.empresaActual(c), null);
    if (e) {
      const eid = e.id;
      grupo('Documentos', (await db.all(`SELECT d.id, d.tipo, d.numero, d.fecha, d.total, t.nombre tercero FROM documentos d LEFT JOIN terceros t ON t.id=d.tercero_id
        WHERE d.empresa_id=? AND (d.numero ILIKE ? OR t.nombre ILIKE ? OR d.observaciones ILIKE ? OR d.referencia ILIKE ?) ORDER BY d.fecha DESC, d.id DESC LIMIT 8`, eid, lk, lk, lk, lk))
        .map((d) => ({ t: `${d.numero} · ${NOM[d.tipo] ?? d.tipo}`, s: `${d.fecha} · ${d.tercero || ''} · $ ${miles(d.total || 0)}`.replace(/,/g, '.'), h: `#/doc/${d.id}` })));
      grupo('Cotizaciones, remisiones y órdenes', (await db.all(`SELECT c.id, c.tipo, c.numero, c.fecha, t.nombre tercero FROM docs_comerciales c LEFT JOIN terceros t ON t.id=c.tercero_id
        WHERE c.empresa_id=? AND (c.numero ILIKE ? OR t.nombre ILIKE ?) ORDER BY c.id DESC LIMIT 8`, eid, lk, lk))
        .map((d) => ({ t: d.numero, s: `${d.fecha} · ${d.tercero || ''}`, h: `#/${RUTA_COM[d.tipo] ?? 'cotizaciones'}/${d.id}` })));
      grupo('Contactos', (await db.all('SELECT id, nombre, doc, tipo FROM terceros WHERE empresa_id=? AND (nombre ILIKE ? OR doc ILIKE ? OR correo ILIKE ?) ORDER BY nombre, id LIMIT 8', eid, lk, lk, lk))
        .map((t) => ({ t: t.nombre, s: `${t.tipo || ''} · ${t.doc || ''}`, h: '#/terceros', tercero: t.id })));
      grupo('Productos', (await db.all('SELECT id, nombre, codigo, stock FROM productos WHERE empresa_id=? AND (nombre ILIKE ? OR codigo ILIKE ?) ORDER BY nombre, id LIMIT 8', eid, lk, lk))
        .map((p) => ({ t: p.nombre, s: `${p.codigo || ''} · existencias ${pyG(p.stock || 0)}`, h: `#/items/${p.id}` })));
      grupo('Bancos y cajas', (await db.all('SELECT id, nombre, numero FROM bancos WHERE empresa_id=? AND (nombre ILIKE ? OR numero ILIKE ?) ORDER BY id LIMIT 5', eid, lk, lk))
        .map((b) => ({ t: b.nombre, s: b.numero || '', h: '#/bancos' })));
      grupo('Cuentas (PUC)', (await db.all('SELECT codigo, nombre FROM cuentas WHERE empresa_id=? AND (codigo ILIKE ? OR nombre ILIKE ?) ORDER BY codigo LIMIT 8', eid, q + '%', lk))
        .map((x) => ({ t: `${x.codigo} ${x.nombre}`, s: 'Catálogo de cuentas', h: `#/reporte/auxiliar_cuenta/tipo=inicio&cuenta=${x.codigo}` })));
    }
    if (instr) {
      const ficha = await A.fichaActual(c);
      const fuera = await desactivadasIds();
      grupo('Aprendices', (await db.all(`SELECT u.nombre, u.username, u.empresa_id, e.nombre firma FROM users u LEFT JOIN empresas e ON e.id=u.empresa_id
        WHERE u.role='aprendiz' AND (u.nombre ILIKE ? OR u.username ILIKE ?) AND (e.id IS NULL OR COALESCE(e.ficha_id,1)=?) ORDER BY u.nombre NULLS FIRST, u.id LIMIT 10`, lk, lk, ficha))
        .map((a) => ({ t: a.nombre || a.username, s: `${a.username} · ${a.firma || 'sin Grupo Colaborativo'}`, h: `#/empresas/aprendices/${a.empresa_id || ''}`.replace(/\/+$/, '') })));
      grupo('Grupos Colaborativos', (await db.all('SELECT id, nombre FROM empresas WHERE grupo_id IS NULL AND COALESCE(ficha_id,1)=? AND nombre ILIKE ? ORDER BY nombre, id LIMIT 8', ficha, lk))
        .map((f) => ({ t: f.nombre, s: 'Entrar a la empresa', entrar: f.id })));
      grupo('Empresas de taller', (await db.all('SELECT id, titulo FROM ejercicios WHERE COALESCE(ficha_id,1)=? AND titulo ILIKE ? ORDER BY id DESC LIMIT 12', ficha, lk))
        .filter((x) => !fuera.has(x.id)).map((x) => ({ t: x.titulo, s: 'Taller', h: `#/ejercicios/${x.id}` })));
    }
    const correos = await intentar(() => buscarCorreo(c, q), [] as Row[]);
    grupo('Bandeja de entrada', correos);
    return json({ grupos: out });
  }, 'sc_buscar');
}

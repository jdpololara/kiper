/**
 * Taller Activos I y II: un solo código (activos_app.py) para los dos talleres. Cada taller es una instancia con su
 * schema, cookie y base. Aquí va lo de las líneas 1-900 de activos2_app.py: constantes, horas de Colombia, números,
 * sesión y permisos, y los libros de cada integrante (copias de la plantilla del Grupo Colaborativo).
 *
 * `g.u` y `g.emp` de Flask viven en c.cache ('u', 'emp'). Las funciones de otras partes del archivo se agregan al
 * mismo objeto A desde sus módulos (A.saldoBanco, A.comparar, …); por eso A es extensible.
 */
import { db, intentar, type Row } from '@/lib/server/db';
import { ahora as ahoraBogota } from '@/lib/server/http';
import { pyDumps, pyFloat, pyLoads, pyRound } from '@/lib/server/py';
import { abort, TallerApp, type Ctx } from '@/lib/server/taller-app';
import { PUC, TABLAS_LIBRO, DOCS_DE_INICIO } from './constantes';

export type TallerActivos = 'activos1' | 'activos2';

/** "%Y-%m-%d %H:%M:%S" en hora de Colombia (el proceso de Flask corría con TZ=<-05>5). */
export const ahora = () => ahoraBogota(true);
export const hoy = () => ahora().slice(0, 10);

/** num() de activos_app.py: "1.234,5" → 1234.5; "$ 1,234" → 1234; si no se puede, d. */
export function num(x: unknown, d = 0.0): number {
  if (x === null || x === undefined) return d;
  if (typeof x === 'boolean') return +x;
  if (typeof x === 'number') return x;
  if (typeof x !== 'string') return d;
  let s = x.replace(/ /g, '').replace(/\$/g, '');
  if (s.includes(',') && s.includes('.')) s = s.replace(/\./g, '').replace(/,/g, '.');
  else if ((s.match(/,/g) || []).length === 1 && s.split(',')[1].length <= 2) s = s.replace(',', '.');
  else s = s.replace(/,/g, '');
  const v = pyFloat(s);
  return Number.isNaN(v) && !/^[+-]?nan$/i.test(s.trim()) ? d : v;
}
/** float(round(num(x))): pesos enteros, redondeo al par como Python. */
export const pesos = (x: unknown) => pyRound(num(x));

/** '{:,.0f}'.format(x) de Python: 1234567.6 → "1,234,568" */
export function miles(x: number, dec = 0): string {
  const n = pyRound(x, dec);
  const [e, f] = Math.abs(n).toFixed(dec).split('.');
  return (n < 0 ? '-' : '') + e.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (f ? '.' + f : '');
}

export function fechaOk(s: unknown): string {
  const t = String(s ?? '').trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(t)) abort(400, 'Fecha inválida (use AAAA-MM-DD)');
  return t;
}

export const json = (v: string | null | undefined, porDefecto: unknown = null) => pyLoads(v ?? '', porDefecto);

/** Qué puede hacer cada cargo dentro de la empresa. */
const TODO = ['ventas', 'pos', 'compras', 'cobros', 'pagos', 'traslados', 'maestros', 'contab', 'conciliacion', 'activos', 'inventario'];
export const CARGOS: Record<string, string[]> = {
  administrador: [...TODO, 'usuarios'],
  contador: [...TODO],
  auxiliar: [...TODO],
  almacenista: ['inventario', 'compras', 'maestros'],
  cajero: ['pos', 'cobros', 'traslados'],
  vendedor: ['ventas', 'pos', 'maestros'],
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Activos = ReturnType<typeof crearBase> & Record<string, any>;

export function crearBase(taller: TallerActivos) {
  const ES_A2 = taller === 'activos2';
  const BASE = ES_A2 ? '/activos2/' : '/activos/';
  // S: el objeto del taller (el mismo que se devuelve). Las llamadas internas pasan por S para que los módulos puedan
  // reemplazar funciones, como en Python reemplazaban la global del módulo (ns["clonar_libro"] = ...).
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let S: any = null;
  const app = new TallerApp({ schema: taller, cookie: ES_A2 ? 'a2_sesion' : 'activos1_sesion', base: BASE, mensajes: {
    400: 'The browser (or proxy) sent a request that this server could not understand.',
    401: "The server could not verify that you are authorized to access the URL requested. You either supplied the wrong credentials (e.g. a bad password), or your browser doesn't understand how to supply the credentials required.",
    403: "You don't have the permission to access the requested resource. It is either read-protected or not readable by the server.",
    404: 'The requested URL was not found on the server. If you entered the URL manually please check your spelling and try again.',
  } });
  // Cuentas que cada taller usó desde el comienzo (las claves de los ejercicios ya hechos dependen de ellas)
  const CT = ES_A2
    ? { ventas: '413595', iva_gen: '240805', iva_desc: '240810', costo_venta: '613595' }
    : { ventas: '413505', iva_gen: '240801', iva_desc: '240802', costo_venta: '613535' };

  // ---------------------------------------------------------------- sesión y permisos
  async function usuario(c: Ctx): Promise<Row | null> {
    const uid = c.sesion.uid;
    if (!uid) return null;
    const u = await db.get('SELECT * FROM users WHERE id=? AND activo=1', uid);
    return u ? { ...u } : null;
  }
  /** g.u */
  const yo = (c: Ctx) => c.cache.get('u') as Row;

  async function login(c: Ctx): Promise<Row> {
    const u = await usuario(c);
    if (!u) abort(401, 'Inicie sesión');
    c.cache.set('u', u);
    return u;
  }
  async function instructor(c: Ctx): Promise<Row> {
    const u = await usuario(c);
    if (!u) abort(401, 'Inicie sesión');
    if (u.role !== 'instructor') abort(403, 'Solo el instructor');
    c.cache.set('u', u);
    return u;
  }

  const corrigiendo = (c: Ctx) => !!c.sesion.corrige_uid;
  async function correctorNombre(c: Ctx) {
    if (!corrigiendo(c)) return null;
    const r = await db.get("SELECT nombre, username FROM users WHERE id=? AND role='instructor'", c.sesion.corrige_uid);
    return r ? r.nombre || r.username : null;
  }
  const puedeCorregir = (c: Ctx) => yo(c).role === 'instructor' || corrigiendo(c);

  function permisos(u: Row): Set<string> {
    if (u.role === 'instructor') return new Set([...CARGOS.administrador, 'instructor']);
    // cada aprendiz lleva sus propios libros: todos registran todo; el cargo solo da «crear usuarios» al administrador
    return new Set([...CARGOS.auxiliar, ...(u.cargo === 'administrador' ? ['usuarios'] : [])]);
  }
  function exige(c: Ctx, permiso: string) {
    if (!permisos(yo(c)).has(permiso)) abort(403, 'Su cargo en la empresa no permite esta acción');
  }

  // ---------------------------------------------------------------- fichas y libros de cada integrante
  const gid = (e: Row) => e.grupo_id || e.id;

  /** Ficha que el instructor está viendo (si está dentro de una empresa, la de esa empresa). */
  async function fichaActual(c: Ctx): Promise<number> {
    const eid = c.sesion.empresa_id;
    if (eid) {
      const r = await db.get('SELECT p.ficha_id FROM empresas e JOIN empresas p ON p.id=COALESCE(e.grupo_id, e.id) WHERE e.id=?', eid);
      if (r && r.ficha_id) c.sesion.ficha_id = r.ficha_id;
    }
    const f = c.sesion.ficha_id;
    if (f && (await db.get('SELECT 1 FROM fichas WHERE id=?', f))) return f as number;
    const r = await db.get('SELECT id FROM fichas ORDER BY id LIMIT 1');
    c.sesion.ficha_id = r ? r.id : 1;
    return c.sesion.ficha_id as number;
  }
  async function fichaDeEmpresa(eid: number) {
    const r = await db.get('SELECT p.ficha_id FROM empresas e JOIN empresas p ON p.id=COALESCE(e.grupo_id, e.id) WHERE e.id=?', eid);
    return (r ? r.ficha_id : null) || 1;
  }

  async function vaciarLibro(eid: number) {
    for (const t of S.TABLAS_LIBRO) await db.run(`DELETE FROM ${t} WHERE empresa_id=?`, eid);
  }

  /** Copia cuentas, terceros, bancos, productos, documentos y asientos de una empresa en otra (ids nuevos).
   *  soloInicio: la configuración y los saldos/inventario iniciales, sin los movimientos. */
  async function clonarLibro(src: number, dst: number, soloInicio = false) {
    await db.run('INSERT INTO cuentas(empresa_id,codigo,nombre,naturaleza) SELECT ?,codigo,nombre,naturaleza FROM cuentas WHERE empresa_id=? ORDER BY id', dst, src);
    const M: Record<string, Map<number, number>> = {};
    const copiar = async (tabla: string, remap: Record<string, string>, extra?: (r: Row, viejo: number) => void, filtro?: (r: Row) => boolean) => {
      const m = new Map<number, number>();
      for (const r0 of await db.all(`SELECT * FROM ${tabla} WHERE empresa_id=? ORDER BY id`, src)) {
        const r: Row = { ...r0 };
        if (filtro && !filtro(r)) continue;
        const viejo = r.id;
        delete r.id;
        r.empresa_id = dst;
        for (const [col, mapa] of Object.entries(remap)) if (r[col] !== null && r[col] !== undefined) r[col] = M[mapa].get(r[col]) ?? r[col];
        if (extra) extra(r, viejo);
        const cols = Object.keys(r);
        m.set(viejo, (await db.run(`INSERT INTO ${tabla}(${cols.join(',')}) VALUES(${cols.map(() => '?').join(',')}) RETURNING id`, ...cols.map((k) => r[k]))).id);
      }
      M[tabla] = m;
    };
    await copiar('terceros', {});
    await copiar('bancos', {}, (r, viejo) => { r.origen_id = r.origen_id || viejo; });
    await copiar('productos', {});
    if (soloInicio) {
      await copiar('documentos', { tercero_id: 'terceros', banco_id: 'bancos' }, undefined, (r) => r.estado === 'activo' && (DOCS_DE_INICIO as readonly string[]).includes(r.referencia));
      await copiar('asientos', { documento_id: 'documentos', banco_id: 'bancos', tercero_id: 'terceros' }, undefined, (r) => M.documentos.has(r.documento_id));
      const huboMov = await db.get("SELECT 1 FROM documentos WHERE empresa_id=? AND COALESCE(referencia,'') NOT IN (?,?) LIMIT 1", src, ...DOCS_DE_INICIO);
      if (huboMov) { // las existencias quedan como al principio (lo que dice el inventario inicial)
        const ini = new Map<string, [number, number]>();
        for (const d of await db.all("SELECT observaciones FROM documentos WHERE empresa_id=? AND referencia='INV. INICIAL' AND estado='activo' ORDER BY id", src)) {
          const mt = /^Inventario inicial: ([\d.]+) un\. de (.+) a ([\d,]+)$/.exec(d.observaciones || '');
          if (mt) ini.set(mt[2], [parseFloat(mt[1]), parseFloat(mt[3].replace(/,/g, ''))]);
        }
        for (const pr of await db.all('SELECT id, nombre FROM productos WHERE empresa_id=? ORDER BY id', dst)) {
          const [st, co] = ini.get(pr.nombre) ?? [0, null];
          await db.run('UPDATE productos SET stock=?, costo=COALESCE(?, costo) WHERE id=?', st, co, pr.id);
        }
      }
    } else {
      await copiar('documentos', { tercero_id: 'terceros', banco_id: 'bancos' });
      await copiar('asientos', { documento_id: 'documentos', banco_id: 'bancos', tercero_id: 'terceros' });
    }
    // kárdex y activos fijos: en «solo inicio» solo lo de los documentos de inicio
    const solo = soloInicio ? (r: Row) => r.documento_id === null || M.documentos.has(r.documento_id) : undefined;
    await copiar('kardex', { producto_id: 'productos', documento_id: 'documentos' }, undefined, solo);
    await copiar('activos', { documento_id: 'documentos' }, undefined, solo);
    await copiar('depreciaciones', { activo_id: 'activos', documento_id: 'documentos' }, undefined, solo);
    await copiar('novedades', { activo_id: 'activos', documento_id: 'documentos' }, undefined, solo);
    if (soloInicio) { // existencias y valor = último renglón copiado del kárdex
      for (const pr of await db.all('SELECT id FROM productos WHERE empresa_id=? ORDER BY id', dst)) {
        const k = await db.get('SELECT saldo_cant, saldo_total, capas FROM kardex WHERE producto_id=? AND anulado=0 ORDER BY id DESC LIMIT 1', pr.id);
        if (k) {
          await db.run('UPDATE productos SET stock=?, valor=?, capas=?, costo=CASE WHEN ?<>0 THEN ?/? ELSE costo END WHERE id=?',
            k.saldo_cant, k.saldo_total, k.capas || '[]', k.saldo_cant, k.saldo_total, k.saldo_cant, pr.id);
        } else if (await db.get('SELECT 1 FROM kardex WHERE empresa_id=? LIMIT 1', src)) {
          await db.run("UPDATE productos SET stock=0, valor=0, capas='[]' WHERE id=?", pr.id);
        }
      }
    }
    const rj = (x: unknown): unknown => {
      if (Array.isArray(x)) return x.map(rj);
      if (x && typeof x === 'object') {
        const o: Row = Object.fromEntries(Object.entries(x).map(([k, v]) => [k, rj(v)]));
        if (Number.isInteger(o.producto_id)) o.producto_id = M.productos.get(o.producto_id) ?? o.producto_id;
        if (Number.isInteger(o.activo_id)) o.activo_id = M.activos.get(o.activo_id) ?? o.activo_id;
        return o;
      }
      return x;
    };
    for (const nuevo of M.documentos.values()) {
      const d = (await db.get('SELECT aplica_a, detalle FROM documentos WHERE id=?', nuevo))!;
      let det = d.detalle;
      try {
        det = pyDumps(rj(JSON.parse(d.detalle || '[]')));
      } catch { /* queda como estaba */ }
      await db.run('UPDATE documentos SET aplica_a=?, detalle=? WHERE id=?', M.documentos.get(d.aplica_a) ?? d.aplica_a, det, nuevo);
    }
  }

  /** Libro del usuario dentro del Grupo Colaborativo; la primera vez se crea copiando la plantilla.
   *  Con xid es el libro de PRÁCTICA de ese ejercicio: otra empresa aparte que no toca el taller general. */
  async function libroDe(grupo: number, uid: number, crear = true, xid: number | null = null): Promise<number | null> {
    const r = await db.get('SELECT id FROM empresas WHERE grupo_id=? AND dueno_id=? AND COALESCE(ejercicio_id,0)=? ORDER BY id LIMIT 1', grupo, uid, xid || 0);
    if (r) return r.id;
    if (!crear) return null;
    const gp = await db.get('SELECT * FROM empresas WHERE id=? AND grupo_id IS NULL', grupo);
    if (!gp) return null;
    const lid = (await db.run(`INSERT INTO empresas(nombre,nit,direccion,ciudad,telefono,actividad,responsable_iva,fecha_inicio,activa,creado,grupo_id,dueno_id,tocado,ejercicio_id)
      VALUES(?,?,?,?,?,?,?,?,1,?,?,?,0,?) RETURNING id`, gp.nombre, gp.nit, gp.direccion, gp.ciudad, gp.telefono, gp.actividad, gp.responsable_iva,
    gp.fecha_inicio, ahora(), grupo, uid, xid)).id;
    if (xid) await S.llenarPractica(lid, xid, uid);
    else await S.clonarLibro(grupo, lid);
    return lid;
  }

  /** Práctica del instructor para ese ejercicio (punto de partida de los aprendices) o null si no ha preparado nada. */
  async function basePractica(xid: number): Promise<number | null> {
    const r = await db.get(`SELECT e.id,
      (SELECT COUNT(*) FROM terceros t WHERE t.empresa_id=e.id) + (SELECT COUNT(*) FROM bancos b WHERE b.empresa_id=e.id)*5
      + (SELECT COUNT(*) FROM productos p WHERE p.empresa_id=e.id)*5 + (SELECT COUNT(*) FROM documentos d WHERE d.empresa_id=e.id) n
      FROM empresas e JOIN users u ON u.id=e.dueno_id WHERE e.ejercicio_id=? AND u.role='instructor' ORDER BY n DESC, e.id DESC LIMIT 1`, xid);
    return r && Number(r.n) > 1 ? r.id : null;
  }

  /** Prácticas en las que el aprendiz crea él mismo productos y terceros (v1.56, setting practicas_sin_datos). */
  async function xidsPracticaSinDatos(): Promise<Set<number>> {
    const r = await db.get("SELECT v FROM settings WHERE k='practicas_sin_datos'");
    const v = r ? json(r.v, []) : [];
    return new Set(Array.isArray(v) ? (v as number[]) : []);
  }

  async function llenarPractica(lid: number, xid: number, uid: number) {
    const base = await basePractica(xid);
    const u = await db.get('SELECT role FROM users WHERE id=?', uid);
    if (base && base !== lid && !(u && u.role === 'instructor')) await S.clonarLibro(base, lid, true);
    else await libroEnBlanco(lid);
    if ((await xidsPracticaSinDatos()).has(xid) && !(u && u.role === 'instructor')) {
      await db.run('DELETE FROM productos WHERE empresa_id=?', lid);
      await db.run("DELETE FROM terceros WHERE empresa_id=? AND COALESCE(doc,'')!='222222222222'", lid);
    }
  }

  async function resincronizarPracticas(xid: number, todas = false) {
    let n = 0;
    for (const r of await db.all(`SELECT e.id, e.dueno_id FROM empresas e JOIN users u ON u.id=e.dueno_id
      WHERE e.ejercicio_id=? AND u.role!='instructor'` + (todas ? '' : ' AND COALESCE(e.tocado,0)=0') + ' ORDER BY e.id', xid)) {
      await S.vaciarLibro(r.id);
      await S.llenarPractica(r.id, xid, r.dueno_id);
      await db.run('UPDATE empresas SET tocado=0 WHERE id=?', r.id);
      n++;
    }
    return n;
  }

  async function libroEnBlanco(lid: number) {
    for (const [cod, nom, nat] of PUC[taller]) await db.run('INSERT INTO cuentas(empresa_id,codigo,nombre,naturaleza) VALUES(?,?,?,?)', lid, cod, nom, nat);
    await db.run('INSERT INTO terceros(empresa_id,tipo,doc,nombre) VALUES(?,?,?,?)', lid, 'cliente', '222222222222', 'Consumidor final');
  }

  /** Los libros que su dueño todavía no ha tocado se vuelven a copiar de la plantilla (así reciben los cambios del instructor). */
  async function resincronizarLibros(grupo: number) {
    for (const r of await db.all('SELECT id FROM empresas WHERE grupo_id=? AND COALESCE(tocado,0)=0 AND ejercicio_id IS NULL ORDER BY id', grupo)) {
      await S.vaciarLibro(r.id);
      await S.clonarLibro(grupo, r.id);
    }
  }

  async function infoLibro(c: Ctx, e: Row) {
    const u0 = yo(c);
    const grupo = gid(e);
    let out: Row;
    if (!e.grupo_id) out = { tipo: 'plantilla', nombre: 'Plantilla del grupo' };
    else {
      const u = await db.get('SELECT nombre, username, role FROM users WHERE id=?', e.dueno_id);
      out = { tipo: u && u.role === 'instructor' ? 'clave' : 'aprendiz', nombre: u ? u.nombre || u.username : '?' };
    }
    out.grupo_id = grupo;
    out.actual = e.id;
    const xp = e.ejercicio_id;
    const aps = () => db.all("SELECT id, nombre, username FROM users WHERE empresa_id=? AND role='aprendiz' ORDER BY nombre", grupo);
    if (u0.role === 'instructor' && xp) {
      const lst = [{ clave: 'clave', nombre: 'Mi práctica (punto de partida de los aprendices)', id: await S.libroDe(grupo, u0.id, false, xp) }];
      for (const u of await aps()) lst.push({ clave: String(u.id), nombre: `Práctica de ${u.nombre || u.username}`, id: await S.libroDe(grupo, u.id, false, xp) });
      out.libros = lst;
    } else if (u0.role === 'instructor') {
      const lst = [{ clave: 'plantilla', nombre: 'Plantilla del grupo (lo que reciben los aprendices)', id: grupo },
        { clave: 'clave', nombre: 'Mi libro (para hacer el ejercicio)', id: await S.libroDe(grupo, u0.id, false) }];
      for (const u of await aps()) lst.push({ clave: String(u.id), nombre: `Libro de ${u.nombre || u.username}`, id: await S.libroDe(grupo, u.id, false) });
      out.libros = lst;
    }
    return out;
  }

  /** El primer aprendiz de la empresa (el más antiguo) queda como administrador si el grupo no tiene ninguno. */
  async function asegurarAdmin(grupo: number | null) {
    if (!grupo) return;
    if (await db.get("SELECT 1 FROM users WHERE empresa_id=? AND role='aprendiz' AND cargo='administrador' AND activo=1", grupo)) return;
    const r = await db.get("SELECT id FROM users WHERE empresa_id=? AND role='aprendiz' AND activo=1 ORDER BY id LIMIT 1", grupo);
    if (r) await db.run("UPDATE users SET cargo='administrador' WHERE id=?", r.id);
  }

  /** Cuenta bancaria de la plantilla a la que pertenece el extracto (el banco lo publica una vez para todo el grupo). */
  async function bancoExt(bid: number) {
    const r = await db.get('SELECT origen_id FROM bancos WHERE id=?', bid);
    return r && r.origen_id ? r.origen_id : bid;
  }
  async function bancoEnLibro(lid: number, pbid: number) {
    const r = await db.get('SELECT id FROM bancos WHERE empresa_id=? AND (origen_id=? OR id=?) ORDER BY id LIMIT 1', lid, pbid, pbid);
    return r ? r.id : null;
  }
  /** De quién es el trabajo que se ve: el dueño del libro (o quien esté en la plantilla). */
  const trabajador = (c: Ctx, e: Row) => e.dueno_id || yo(c).id;

  /** Ejercicios de la ficha del grupo (para el aprendiz, solo los publicados con la práctica abierta). */
  async function ejerciciosDe(c: Ctx | null, grupo: number | null, soloPublicados: boolean): Promise<Row[]> {
    const ficha = grupo ? await fichaDeEmpresa(grupo) : await fichaActual(c!);
    const q = 'SELECT * FROM ejercicios WHERE COALESCE(ficha_id,1)=?' + (soloPublicados ? ' AND publicado=1 AND COALESCE(practica_activa,0)=1' : '') + ' ORDER BY orden, hasta, id';
    const out = [];
    for (const ej of await db.all(q, ficha)) {
      const gs = json(ej.grupos || '[]', []) as number[];
      if (grupo === null || !gs.length || gs.includes(grupo)) out.push({ ...ej });
    }
    return out;
  }

  /** Libro en el que trabaja el usuario: el del taller general o, si entró a una práctica, el de esa práctica. */
  async function eidSesion(c: Ctx, u: Row): Promise<number | null> {
    let eid: number | null, grupo: number | null;
    if (u.role === 'instructor') {
      eid = (c.sesion.empresa_id as number) || null;
      const r = eid ? await db.get('SELECT COALESCE(grupo_id, id) gr FROM empresas WHERE id=?', eid) : null;
      grupo = r ? r.gr : null;
    } else {
      grupo = u.empresa_id;
      eid = grupo ? await S.libroDe(grupo, u.id) : null;
    }
    const xp = c.sesion.practica as number | undefined;
    if (xp && grupo) {
      const ejs: Row[] = await S.ejerciciosDe(c, grupo, u.role !== 'instructor' && !corrigiendo(c));
      if (ejs.some((x) => x.id === xp && (u.role === 'instructor' || x.practica_activa || corrigiendo(c)))) {
        const ver = u.role === 'instructor' ? c.sesion.practica_ver : null;
        if (ver && (await db.get("SELECT 1 FROM users WHERE id=? AND empresa_id=? AND role='aprendiz'", ver, grupo))) return S.libroDe(grupo, ver as number, true, xp);
        delete c.sesion.practica_ver;
        return S.libroDe(grupo, u.id, true, xp);
      }
      delete c.sesion.practica;
    }
    return eid;
  }

  /** Empresa sobre la que se trabaja (g.emp). El instructor la elige; el aprendiz tiene la suya. */
  async function empresaActual(c: Ctx): Promise<Row> {
    const eid = await S.eidSesion(c, yo(c));
    if (!eid) abort(400, 'Elija una empresa');
    const e = await db.get('SELECT * FROM empresas WHERE id=?', eid);
    if (!e) abort(404, 'Empresa no encontrada');
    c.cache.set('emp', { ...e });
    return { ...e };
  }

  // Después de cada escritura: la plantilla del instructor se copia a los libros sin tocar, y el libro del dueño queda «tocado».
  app.afterRequest(async (c, resp) => {
    await intentar(async () => {
      const e = c.cache.get('emp') as Row | undefined, u = c.cache.get('u') as Row | undefined;
      if (!e || !u || !['POST', 'PUT', 'DELETE'].includes(c.req.method) || resp.status >= 400) return;
      const p = c.ruta;
      if (e.grupo_id && e.dueno_id === u.id && e.ejercicio_id && u.role === 'instructor' && !p.startsWith('/api/practica') && !p.startsWith('/api/logout')) {
        await resincronizarPracticas(e.ejercicio_id);
      }
      if (e.grupo_id && e.dueno_id === u.id && !e.tocado) await db.run('UPDATE empresas SET tocado=1 WHERE id=?', e.id);
      else if (!e.grupo_id && u.role === 'instructor' && !['/api/extracto', '/api/conciliacion', '/api/instructor/libro', '/api/instructor/reiniciar', '/api/mi_clave', '/api/logout'].some((x) => p.startsWith(x))) {
        await resincronizarLibros(e.id);
      }
    }, undefined);
  });

  const base = {
    taller, ES_A2, BASE, TABLAS_LIBRO: [...TABLAS_LIBRO] as string[], NOMBRE_TALLER: ES_A2 ? 'Activos II' : 'Activos I', VERSION: '3.6', app, CT, PUC: PUC[taller],
    usuario, yo, login, instructor, corrigiendo, correctorNombre, puedeCorregir, permisos, exige,
    gid, fichaActual, fichaDeEmpresa, vaciarLibro, clonarLibro, libroDe, basePractica, llenarPractica, resincronizarPracticas,
    libroEnBlanco, resincronizarLibros, infoLibro, asegurarAdmin, bancoExt, bancoEnLibro, trabajador, ejerciciosDe, eidSesion, empresaActual,
  };
  S = base;
  return base;
}

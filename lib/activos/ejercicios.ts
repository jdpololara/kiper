/**
 * activos_app.py líneas 4656-5141 (+ comparar de v2.38, línea 6072): ejercicios con clave y revisión aprendiz por
 * aprendiz. Cada ejercicio compara, a una fecha de corte, los saldos de las cuentas (y el kárdex) del libro de práctica
 * de cada integrante contra la clave (el libro del instructor o un Excel).
 */
import { db, intentar, type Row } from '@/lib/server/db';
import { escribirExcel, Flotante, type Celda } from '@/lib/server/excel';
import { pyDumps, pyRound } from '@/lib/server/py';
import { abort, error, json, type Ctx } from '@/lib/server/taller-app';
import { leerExcelSimple } from '@/lib/server/xlsx';
import { ahora, fechaOk, json as jl, num, type Activos } from './base';
import { DOCS_DE_INICIO, NOMBRE_DOC } from './constantes';
import { PASOS_CONC } from './bancos';

const PARTES: [string, string][] = [['11', 'Efectivo: caja y bancos'], ['13', 'Cuentas por cobrar'], ['14', 'Inventarios (cuentas)'], ['15', 'Propiedad, planta y equipo'],
  ['16', 'Intangibles'], ['17', 'Diferidos'], ['1', 'Otros activos'], ['22', 'Proveedores'], ['23', 'Cuentas por pagar'], ['24', 'Impuestos (IVA y otros)'],
  ['2', 'Otros pasivos'], ['3', 'Patrimonio'], ['4', 'Ingresos'], ['5', 'Gastos'], ['6', 'Costo de ventas'], ['7', 'Costos de producción']];

/** Parte del taller a la que pertenece un punto que se revisa. */
export function parteDe(k: string) {
  if (k.startsWith('k')) return 'Kárdex de inventarios';
  const cta = k.slice(1);
  for (const [pre, nom] of PARTES) if (cta.startsWith(pre)) return nom;
  return 'Otras cuentas';
}
const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
/** sorted(…, key=lambda x: (x[0] != "c", x)) */
const ordenPuntos = (a: string, b: string) => (a[0] !== 'c' ? 1 : 0) - (b[0] !== 'c' ? 1 : 0) || cmp(a, b);
const codNorm = (k: unknown) => String(k ?? '').replace(/[\s\-_.]+/g, '').toUpperCase();
const sinTildes = (x: unknown) => String(x ?? '').normalize('NFD').toLowerCase().replace(/\p{Mn}/gu, '').trim();
const esNum = (x: unknown): x is number => typeof x === 'number';

/** Faltantes en nombres cortos: los saldos que NO cuadran. */
export function faltanCortas(r: Row) {
  const out = [];
  for (const i of r.items || []) {
    if (i.ok) continue;
    const et = String(i.etiqueta || '').replace(/^Cuenta\s+\d+\s*/, '').replace(' (no debería tener saldo)', '').trim() || i.etiqueta || '';
    out.push(et + (String(i.etiqueta || '').includes('(no debería tener saldo)') ? ' (le sobra)' : ''));
  }
  return out;
}

/** Filas «Cuenta | código | nombre | saldo débito | saldo crédito» (o código y saldo directamente). */
export function leerClaveExcel(buf: Uint8Array) {
  let puntos: Record<string, Row> = {};
  for (const [, filas] of leerExcelSimple(buf)) {
    for (const f0 of filas) {
      const f = [...f0, null, null, null, null, null, null];
      if (sinTildes(f[0]) === 'cuenta') {
        let cod = String(f[1] ?? '').trim();
        if (cod.endsWith('.0')) cod = cod.slice(0, -2);
        if (cod) puntos['c' + cod] = { etiqueta: `Cuenta ${cod} ${f[2] || ''}`.trim(), valor: num(f[3]) - num(f[4]), cant: null };
      } else if (/^\d{4,10}(\.0)?$/.test(String(f[0] ?? '').trim())) {
        const cod = String(f[0]).trim().replace('.0', '');
        const nombre = f.slice(1, 3).find((x) => typeof x === 'string') ?? '';
        const nums = f.slice(1, 9).filter(esNum);
        if (nums.length) { // balance con movimientos y saldos: las dos últimas columnas (saldo débito y saldo crédito)
          const v = nums.length >= 4 ? nums[nums.length - 2] - nums[nums.length - 1] : nums.length >= 2 ? nums[0] - nums[1] : nums[0];
          puntos['c' + cod] = { etiqueta: `Cuenta ${cod} ${nombre}`.trim(), valor: v, cant: null };
        }
      }
    }
  }
  // si vienen subtotales (clase, grupo, cuenta) junto con las subcuentas, se quedan solo las subcuentas
  const cods = Object.keys(puntos).map((k) => k.slice(1));
  puntos = Object.fromEntries(Object.entries(puntos).filter(([k]) => !cods.some((o) => o !== k.slice(1) && o.startsWith(k.slice(1)))));
  return Object.fromEntries(Object.entries(puntos).filter(([, v]) => Math.abs(v.valor || 0) > 0.5));
}

export function rutasEjercicios(A: Activos) {
  const { app } = A;

  async function puntosLibro(eid: number, hasta: string) {
    const out: Record<string, Row> = {};
    const nombres = Object.fromEntries((await db.all('SELECT codigo,nombre FROM cuentas WHERE empresa_id=?', eid)).map((r) => [r.codigo, r.nombre]));
    for (const r of await db.all(`SELECT a.cuenta, SUM(a.debito)-SUM(a.credito) s FROM asientos a JOIN documentos d ON d.id=a.documento_id
      WHERE a.empresa_id=? AND d.estado='activo' AND a.fecha<=? GROUP BY a.cuenta ORDER BY a.cuenta`, eid, hasta)) {
      if (Math.abs(r.s || 0) > 0.5) out['c' + r.cuenta] = { etiqueta: `Cuenta ${r.cuenta} ${nombres[r.cuenta] ?? ''}`, valor: r.s, cant: null };
    }
    for (const p of await db.all('SELECT id, codigo, nombre FROM productos WHERE empresa_id=? ORDER BY id', eid)) {
      const k = await db.get('SELECT saldo_cant, saldo_total FROM kardex WHERE producto_id=? AND fecha<=? ORDER BY id DESC LIMIT 1', p.id, hasta);
      if (k && (Math.abs(k.saldo_cant) > 1e-9 || Math.abs(k.saldo_total) > 0.5)) {
        out['k' + (p.codigo || p.nombre)] = { etiqueta: `Kárdex ${p.codigo || ''} ${p.nombre}`, valor: k.saldo_total, cant: k.saldo_cant };
      }
    }
    return out;
  }

  async function clavePuntos(c: Ctx | null, ej: Row): Promise<Record<string, Row> | null> {
    if (ej.clave_json) {
      const x = jl(ej.clave_json, null) as Row | null;
      return (x && typeof x === 'object' && x.puntos) || {};
    }
    const cache = (c?.cache.get('_claves') as Map<string, Record<string, Row> | null>) ?? new Map();
    c?.cache.set('_claves', cache);
    const k = `${ej.clave_id}/${ej.hasta}`;
    if (!cache.has(k)) cache.set(k, ej.clave_id ? await puntosLibro(ej.clave_id, ej.hasta) : null);
    return cache.get(k)!;
  }

  const coincide = (c: Row, m: Row | undefined) => !!(m && Math.abs(c.valor - m.valor) <= 1 && (c.cant === null || c.cant === undefined || Math.abs((c.cant || 0) - (m.cant || 0)) < 1e-6));

  async function comparar(c: Ctx | null, ej: Row, libroId: number | null, conClave = false): Promise<Row> {
    const cj = (jl(ej.clave_json || 'null', null) || {}) as Row;
    if (cj && typeof cj === 'object' && cj.solo_clave) { // v2.38: solo se revisan los puntos de la clave
      const clave: Record<string, Row> = cj.puntos || {};
      const mio = libroId ? await puntosLibro(libroId, ej.hasta) : {};
      const mioN = new Map(Object.entries(mio).map(([k, v]) => [`${k[0]}\u0000${codNorm(k.slice(1))}`, v]));
      const items = Object.keys(clave).sort(ordenPuntos).map((k) => {
        const cc = clave[k];
        const m = mio[k] || mioN.get(`${k[0]}\u0000${codNorm(k.slice(1))}`);
        const it: Row = { clave: k, etiqueta: cc.etiqueta, ok: coincide(cc, m), parte: parteDe(k), mio: m ? m.valor : 0, mio_cant: m ? m.cant : null };
        if (conClave) [it.correcto, it.correcto_cant] = [cc.valor, cc.cant];
        return it;
      });
      const ok = items.filter((i) => i.ok).length;
      return { correctas: ok, total: items.length, items, cuadro: items.length > 0 && ok === items.length };
    }
    const clave = await A.clavePuntos(c, ej);
    if (clave === null) return { correctas: 0, total: 0, items: [], sin_clave: true };
    let mio = libroId ? await puntosLibro(libroId, ej.hasta) : {};
    if (!Object.keys(clave).some((k) => k[0] === 'k')) mio = Object.fromEntries(Object.entries(mio).filter(([k]) => k[0] !== 'k')); // claves viejas sin kárdex
    const items = [...new Set([...Object.keys(clave), ...Object.keys(mio)])].sort(ordenPuntos).map((k) => {
      const cc = clave[k], m = mio[k];
      const it: Row = {
        clave: k, etiqueta: (cc || m).etiqueta + (cc ? '' : ' (no debería tener saldo)'), ok: !!cc && coincide(cc, m), parte: parteDe(k),
        mio: m ? m.valor : 0, mio_cant: m ? m.cant : null,
      };
      if (conClave) [it.correcto, it.correcto_cant] = [cc ? cc.valor : 0, cc ? cc.cant : null];
      return it;
    });
    const ok = items.filter((i) => i.ok).length;
    return { correctas: ok, total: items.length, items, cuadro: items.length > 0 && ok === items.length };
  }

  /** Otras cosas que pide un ejercicio de caja: cerrar el turno del POS y, si el título habla de arqueo, el acta firmada. */
  async function extrasCaja(ej: Row, claveLibro: number | null, libro: number | null) {
    const out: Row[] = [];
    await intentar(async () => {
      if (!claveLibro || !(await db.get('SELECT 1 FROM pos_turnos WHERE empresa_id=? LIMIT 1', claveLibro))) return;
      let ab = 0, cer = 0;
      if (libro) {
        ab = Number((await db.get("SELECT COUNT(*) n FROM pos_turnos WHERE empresa_id=? AND estado='abierto'", libro))!.n);
        cer = Number((await db.get("SELECT COUNT(*) n FROM pos_turnos WHERE empresa_id=? AND estado='cerrado'", libro))!.n);
      }
      out.push({ ok: !!cer && !ab, txt: 'Abrir y cerrar el turno de caja del POS', det: cer || ab ? `${cer} turno(s) cerrado(s)` + (ab ? `, ${ab} todavía abierto(s)` : '') : 'no ha abierto ningún turno' });
      if (String(ej.titulo || '').toLowerCase().includes('arqueo')) {
        await intentar(async () => {
          const n = libro ? Number((await db.get("SELECT COUNT(*) n FROM pos_arqueos WHERE libro_id=? AND estado='cerrado' AND acta_numero IS NOT NULL", libro))!.n) : 0;
          const curso = libro ? Number((await db.get("SELECT COUNT(*) n FROM pos_arqueos WHERE libro_id=? AND estado NOT IN ('cerrado','anulado')", libro))!.n) : 0;
          out.push({ ok: !!n, txt: 'Arqueo de caja con acta firmada', det: n ? `${n} acta(s) firmada(s)` : curso ? 'hay un arqueo sin terminar (falta firmar el acta)' : 'no tiene acta de arqueo' });
        }, undefined);
      }
    }, undefined);
    return out;
  }

  /** True si ese libro es la práctica de un ejercicio cerrado (o no publicado): el aprendiz no la ve en ninguna parte. */
  async function practicaOculta(libroId: number | null) {
    if (!libroId) return false;
    const r = await db.get('SELECT x.publicado, COALESCE(x.practica_activa,0) act FROM empresas e JOIN ejercicios x ON x.id=e.ejercicio_id WHERE e.id=?', libroId);
    return !!r && !(r.publicado && r.act);
  }

  async function avanceEjercicio(c: Ctx | null, ej: Row, grupo: number) {
    const ints = [];
    for (const u of await A.aprendicesEmpresa(grupo)) {
      const r = await A.comparar(c, ej, await A.libroDe(grupo, u.id, false, ej.id));
      ints.push({ id: u.id, nombre: u.nombre || u.username, correctas: r.correctas, total: r.total, cuadro: r.cuadro ?? false, faltan: faltanCortas(r) });
    }
    return { integrantes: ints, cuadraron: ints.filter((x) => x.cuadro).length, completo: ints.length > 0 && ints.every((x) => x.cuadro), sin_clave: !(ej.clave_id || ej.clave_json) };
  }

  app.get('/api/ejercicios', async (c) => {
    const u = await A.login(c);
    const ins = u.role === 'instructor';
    let grupo: number | null = null;
    if (!ins || c.sesion.empresa_id) grupo = A.gid(await A.empresaActual(c));
    const out = [];
    for (const ej of await A.ejerciciosDe(c, grupo, !ins)) {
      const x: Row = Object.fromEntries(['id', 'titulo', 'hasta', 'publicado', 'clave_id', 'orden', 'practica_activa'].map((k) => [k, ej[k]]));
      x.grupos = jl(ej.grupos || '[]', []);
      if (grupo) {
        x.avance = await avanceEjercicio(c, ej, grupo);
        if (!ins) {
          const r = await A.comparar(c, ej, await A.libroDe(grupo, u.id, false, ej.id));
          x.mio = { correctas: r.correctas, total: r.total, cuadro: r.cuadro ?? false };
        }
      }
      if (ins) {
        const b = await A.basePractica(ej.id);
        x.base = b ? Object.fromEntries(Object.entries((await db.get(`SELECT (SELECT COUNT(*) FROM bancos WHERE empresa_id=?) bancos,
          (SELECT COUNT(*) FROM terceros WHERE empresa_id=?) terceros, (SELECT COUNT(*) FROM productos WHERE empresa_id=?) productos,
          (SELECT COUNT(*) FROM documentos WHERE empresa_id=? AND referencia IN (?,?) AND estado='activo') iniciales`, b, b, b, b, ...DOCS_DE_INICIO))!).map(([k, v]) => [k, Number(v)])) : null;
        x.clave_excel = !!ej.clave_json;
        const cc = ej.clave_id ? await db.get('SELECT e.nombre, u.nombre un FROM empresas e LEFT JOIN users u ON u.id=e.dueno_id WHERE e.id=?', ej.clave_id) : null;
        x.clave_nombre = cc ? `${cc.un || 'Instructor'} · ${cc.nombre}` : null;
        if (ej.clave_json) x.clave_nombre = 'Excel · ' + (((jl(ej.clave_json, {}) || {}) as Row).fuente || 'archivo');
      }
      out.push(x);
    }
    return { ejercicios: out, grupo };
  }, 'api_ejercicios');

  app.get('/api/ejercicios/<int:xid>', async (c) => {
    const u = await A.login(c);
    const ej0 = await db.get('SELECT * FROM ejercicios WHERE id=?', Number(c.params.xid));
    if (!ej0) abort(404);
    const ej = { ...ej0 };
    const ins = u.role === 'instructor';
    const e = await A.empresaActual(c);
    let grupo = A.gid(e);
    if (!ins && !A.corrigiendo(c) && !(ej.publicado && ej.practica_activa)) abort(404);
    let uid: number | null, libro: number | null;
    if (ins) {
      const q = c.args.get('usuario_id');
      uid = q && /^-?\d+$/.test(q) ? parseInt(q, 10) : null;
      if (uid) { // el aprendiz se revisa con SU empresa, no con la que el instructor tenga abierta
        const ua = await db.get("SELECT empresa_id FROM users WHERE id=? AND role='aprendiz'", uid);
        if (ua && ua.empresa_id) grupo = ua.empresa_id;
      }
      libro = uid ? await A.libroDe(grupo, uid, false, ej.id) : (await A.libroDe(grupo, u.id, false, ej.id)) || e.id;
    } else [uid, libro] = [u.id, await A.libroDe(grupo, u.id, false, ej.id)];
    const r = await A.comparar(c, ej, libro, ins);
    return { id: ej.id, titulo: ej.titulo, hasta: ej.hasta, usuario_id: uid, resultado: r, avance: await avanceEjercicio(c, ej, grupo) };
  }, 'api_ejercicio');

  async function datosEjercicio(d: Row): Promise<unknown[]> {
    const titulo = String(d.titulo || '').trim();
    if (!titulo) abort(400, 'Escriba el nombre del ejercicio (por ejemplo: Sesión 2 · Ventas y compras de noviembre)');
    const hasta = fechaOk(d.hasta);
    const clave = d.clave_id || null;
    if (clave && !(await db.get('SELECT 1 FROM empresas WHERE id=?', clave))) abort(400, 'Libro clave no encontrado');
    const grupos = (Array.isArray(d.grupos) ? d.grupos : []).filter((x: unknown) => /^\d+$/.test(String(x))).map(Number);
    return [titulo, hasta, clave ? Math.trunc(Number(clave)) : null, pyDumps(grupos), ('publicado' in d ? d.publicado : true) ? 1 : 0, Math.trunc(num(d.orden))];
  }

  app.post('/api/instructor/ejercicios', async (c) => {
    await A.instructor(c);
    const t = await datosEjercicio(await c.json<Row>());
    const id = (await db.run('INSERT INTO ejercicios(titulo,hasta,clave_id,grupos,publicado,orden,creado,ficha_id) VALUES(?,?,?,?,?,?,?,?) RETURNING id', ...t, ahora(), await A.fichaActual(c))).id;
    return { ok: true, id };
  }, 'api_crear_ejercicio');

  app.put('/api/instructor/ejercicios/<int:xid>', async (c) => {
    await A.instructor(c);
    const t = await datosEjercicio(await c.json<Row>());
    await db.run('UPDATE ejercicios SET titulo=?, hasta=?, clave_id=?, grupos=?, publicado=?, orden=? WHERE id=?', ...t, Number(c.params.xid));
    return { ok: true };
  }, 'api_editar_ejercicio');

  app.delete('/api/instructor/ejercicios/<int:xid>', async (c) => {
    await A.instructor(c);
    const xid = Number(c.params.xid);
    for (const r of await db.all('SELECT id FROM empresas WHERE ejercicio_id=? ORDER BY id', xid)) {
      await A.vaciarLibro(r.id);
      await db.run('DELETE FROM empresas WHERE id=?', r.id);
    }
    await db.run('DELETE FROM ejercicios WHERE id=?', xid);
    return { ok: true };
  }, 'api_borrar_ejercicio');

  /** Libros que pueden servir de clave: «Mi libro» del instructor en cada empresa. */
  app.get('/api/instructor/claves', async (c) => {
    await A.instructor(c);
    const f = await A.fichaActual(c);
    const claves = await db.all(`SELECT e.id, e.nombre || COALESCE(' (práctica «' || x.titulo || '»)', '') nombre, e.grupo_id FROM empresas e
      JOIN users u ON u.id=e.dueno_id JOIN empresas p ON p.id=e.grupo_id LEFT JOIN ejercicios x ON x.id=e.ejercicio_id
      WHERE u.role='instructor' AND p.ficha_id=? ORDER BY e.nombre, e.ejercicio_id NULLS FIRST`, f);
    const grupos = await db.all('SELECT id, nombre FROM empresas WHERE grupo_id IS NULL AND ficha_id=? ORDER BY id', f);
    return { claves, grupos };
  }, 'api_claves');

  const xlsx = (datos: Buffer, nombre: string) => new Response(new Uint8Array(datos), {
    headers: { 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': `attachment; filename="${nombre}"` },
  });

  /** Excel en blanco para escribir la solución: una fila por cuenta del plan de cuentas. */
  app.get('/api/instructor/plantilla_clave.xlsx', async (c) => {
    await A.instructor(c);
    const filas: Celda[][] = [['#Solución del ejercicio'],
      ['#Escriba el saldo final de cada cuenta en la columna de débito o de crédito. Deje en blanco las que quedan en cero. Puede agregar filas con otras cuentas.'], [],
      ['#Tipo', 'Código', 'Nombre', 'Saldo débito', 'Saldo crédito']];
    for (const [cod, nombre] of A.PUC) filas.push(['Cuenta', cod, nombre, null, null]);
    return xlsx(escribirExcel([['Clave', filas, [10, 12, 44, 16, 16]]]), 'Plantilla_solucion_ejercicio.xlsx');
  }, 'api_plantilla_clave');

  app.post('/api/instructor/ejercicios/<int:xid>/clave_excel', async (c) => {
    await A.instructor(c);
    const xid = Number(c.params.xid);
    if (!(await db.get('SELECT 1 FROM ejercicios WHERE id=?', xid))) abort(404);
    const f = (await c.form()).get('archivo');
    if (!(f instanceof File) || !/\.(xlsx|xlsm)$/i.test(f.name || '')) return error('Suba un archivo de Excel (.xlsx)');
    let puntos: Record<string, Row>;
    try {
      puntos = leerClaveExcel(new Uint8Array(await f.arrayBuffer()));
    } catch {
      return error('No se pudo leer ese Excel. Ábralo, guárdelo de nuevo como .xlsx e inténtelo otra vez.');
    }
    if (!Object.keys(puntos).length) return error('El Excel no tiene filas de clave. Descargue la plantilla y llénela (Cuenta, código, nombre, débito, crédito).');
    await db.run('UPDATE ejercicios SET clave_json=? WHERE id=?', pyDumps({ puntos, fuente: f.name, fecha: ahora() }), xid);
    return { ok: true, puntos: Object.keys(puntos).length };
  }, 'api_clave_excel');

  app.delete('/api/instructor/ejercicios/<int:xid>/clave_excel', async (c) => {
    await A.instructor(c);
    await db.run('UPDATE ejercicios SET clave_json=NULL WHERE id=?', Number(c.params.xid));
    return { ok: true };
  }, 'api_quitar_clave_excel');

  /** «Eliminar la clave»: el ejercicio queda sin clave (ni libro ni Excel) y se puede cargar después. */
  app.delete('/api/instructor/ejercicios/<int:xid>/clave', async (c) => {
    await A.instructor(c);
    await db.run('UPDATE ejercicios SET clave_id=NULL, clave_json=NULL WHERE id=?', Number(c.params.xid));
    return { ok: true };
  }, 'api_eliminar_clave');

  app.get('/api/instructor/ejercicios/<int:xid>/clave.xlsx', async (c) => {
    await A.instructor(c);
    const ej = await db.get('SELECT * FROM ejercicios WHERE id=?', Number(c.params.xid));
    if (!ej) abort(404);
    const puntos = (await A.clavePuntos(c, { ...ej })) || {};
    const filas: Celda[][] = [[`#Clave · ${ej.titulo}`], [`Saldos con corte al ${ej.hasta}. Puede cambiar los valores o agregar filas y volver a subir el archivo como clave.`], [],
      ['#Tipo', 'Código', 'Nombre', 'Saldo débito', 'Saldo crédito']];
    for (const k of Object.keys(puntos).sort(cmp)) {
      const p = puntos[k];
      const v = pyRound(p.valor, 2);
      filas.push(['Cuenta', k.slice(1), String(p.etiqueta).replace(/^Cuenta\s+\S+\s*/, ''), v > 0 ? new Flotante(v) : null, v < 0 ? new Flotante(-v) : null]);
    }
    const nombre = ('Clave_' + ej.titulo).replace(/[^A-Za-z0-9_-]+/g, '_').slice(0, 60) + '.xlsx';
    return xlsx(escribirExcel([['Clave', filas, [10, 12, 40, 16, 16]]]), nombre);
  }, 'api_bajar_clave');

  /** Estado de los 5 pasos de cada conciliación publicada para un aprendiz. */
  async function conciliacionesDe(grupo: number, uid: number) {
    const out = [];
    for (const x of await db.all('SELECT x.banco_id, x.periodo, b.nombre FROM extractos x JOIN bancos b ON b.id=x.banco_id WHERE x.empresa_id=? AND x.publicado=1 ORDER BY x.periodo, b.nombre', grupo)) {
      const av = await intentar<Row | null>(() => A.avanceGrupo(null, grupo, x.banco_id, x.periodo), null);
      if (!av) continue;
      const m = av.integrantes.find((i: Row) => i.id === uid);
      if (m) {
        out.push({ banco: x.nombre, periodo: x.periodo, hechos: m.hechos, total: PASOS_CONC.length,
          pasos: PASOS_CONC.map((k) => ({ paso: k, ok: m.pasos[k].ok, intentos: m.pasos[k].intentos })) });
      }
    }
    return out;
  }
  const docsPorTipo = async (eid: number, hasta: string) => Object.fromEntries((await db.all(
    "SELECT tipo, COUNT(*) n FROM documentos WHERE empresa_id=? AND estado='activo' AND fecha<=? GROUP BY tipo", eid, hasta)).map((r) => [r.tipo, Number(r.n)]));

  /** Entra al libro de práctica del ejercicio: otra empresa aparte, copia de la plantilla. El taller general no se toca. */
  app.post('/api/practica/entrar', async (c) => {
    const u = await A.login(c);
    const xid = Math.trunc(Number((await c.json<Row>()).ejercicio_id || 0)) || 0;
    delete c.sesion.practica;
    delete c.sesion.practica_ver;
    const e = await A.empresaActual(c);
    const grupo = A.gid(e);
    const ej = (await A.ejerciciosDe(c, grupo, u.role !== 'instructor' && !A.corrigiendo(c))).find((x) => x.id === xid);
    if (!ej) abort(404, 'Ese ejercicio no está disponible para esta empresa');
    if (u.role !== 'instructor' && !ej.practica_activa && !A.corrigiendo(c)) return error('La práctica de este ejercicio todavía está cerrada. El instructor la abre cuando vayan a hacerla.');
    c.sesion.practica = xid;
    await A.libroDe(grupo, u.id, true, xid);
    return { ok: true };
  }, 'api_entrar_practica');

  /** Abre o cierra la práctica para los aprendices. */
  app.post('/api/instructor/ejercicios/<int:xid>/practica', async (c) => {
    await A.instructor(c);
    await db.run('UPDATE ejercicios SET practica_activa=? WHERE id=?', (await c.json<Row>()).activa ? 1 : 0, Number(c.params.xid));
    return { ok: true };
  }, 'api_activar_practica');

  app.post('/api/instructor/ejercicios/<int:xid>/reiniciar_practicas', async (c) => {
    await A.instructor(c);
    return { ok: true, n: await A.resincronizarPracticas(Number(c.params.xid), true) };
  }, 'api_reiniciar_practicas');

  app.post('/api/practica/salir', async (c) => {
    await A.login(c);
    delete c.sesion.practica;
    return { ok: true };
  }, 'api_salir_practica');

  app.post('/api/practica/reiniciar', async (c) => {
    const u = await A.login(c);
    const e = await A.empresaActual(c);
    if (!e.ejercicio_id || e.dueno_id !== u.id) return error('Primero entre a la práctica');
    await A.vaciarLibro(e.id);
    await A.llenarPractica(e.id, e.ejercicio_id, u.id);
    await db.run('UPDATE empresas SET tocado=0 WHERE id=?', e.id);
    c.cache.delete('emp');
    return { ok: true };
  }, 'api_reiniciar_practica');

  app.get('/api/instructor/revision', async (c) => {
    await A.instructor(c);
    const out = [];
    for (const e of await db.all('SELECT id, nombre FROM empresas WHERE grupo_id IS NULL AND ficha_id=? ORDER BY nombre, id', await A.fichaActual(c))) {
      const exs = await A.ejerciciosDe(c, e.id, false);
      const aps = [];
      for (const u of await A.aprendicesEmpresa(e.id)) {
        const res: Row = {};
        let libro = false;
        for (const ej of exs) {
          const lp = await A.libroDe(e.id, u.id, false, ej.id);
          libro = libro || !!lp;
          const r = await A.comparar(c, ej, lp);
          res[ej.id] = { correctas: r.correctas, total: r.total, cuadro: r.cuadro ?? false, sin_clave: r.sin_clave ?? false, faltan: faltanCortas(r), empezo: !!lp };
        }
        const conc = await conciliacionesDe(e.id, u.id);
        aps.push({
          id: u.id, nombre: u.nombre || u.username, tiene_libro: libro, ej: res, asientos: await A.resumenAsientos(u.id, e.id),
          conc: conc.length ? { hechos: conc.reduce((s, x) => s + x.hechos, 0), total: conc.reduce((s, x) => s + x.total, 0) } : null,
        });
      }
      out.push({ id: e.id, nombre: e.nombre, aprendices: aps, ejercicios: exs.map((x) => ({ id: x.id, titulo: x.titulo, hasta: x.hasta, sin_clave: !(x.clave_id || x.clave_json) })) });
    }
    return { empresas: out };
  }, 'api_revision');

  app.get('/api/instructor/revision/<int:uid>', async (c) => {
    await A.instructor(c);
    const uid = Number(c.params.uid);
    const u = await db.get("SELECT id, nombre, username, empresa_id FROM users WHERE id=? AND role='aprendiz'", uid);
    if (!u || !u.empresa_id) abort(404, 'Aprendiz no encontrado o sin empresa');
    const grupo = u.empresa_id;
    const emp = await db.get('SELECT nombre FROM empresas WHERE id=?', grupo);
    const libro = await A.libroDe(grupo, uid, false);
    const exs = [];
    for (const ej of await A.ejerciciosDe(c, grupo, false)) {
      const lp = await A.libroDe(grupo, uid, false, ej.id);
      const r = await A.comparar(c, ej, lp, true);
      r.empezo = !!lp;
      let docs = null;
      if (ej.clave_id && !ej.clave_json) {
        const dk = await docsPorTipo(ej.clave_id, ej.hasta), dm = lp ? await docsPorTipo(lp, ej.hasta) : {};
        docs = [...new Set([...Object.keys(dk), ...Object.keys(dm)])].sort(cmp).map((t) => ({ tipo: t, nombre: (NOMBRE_DOC as Record<string, string>)[t] ?? t, clave: dk[t] ?? 0, mio: dm[t] ?? 0 }));
      }
      exs.push({ id: ej.id, titulo: ej.titulo, hasta: ej.hasta, publicado: ej.publicado, resultado: r, documentos: docs, extras: await extrasCaja(ej, ej.clave_id, lp) });
    }
    return json({
      aprendiz: { id: u.id, nombre: u.nombre || u.username }, empresa: { id: grupo, nombre: emp ? emp.nombre : '' }, tiene_libro: !!libro,
      companeros: (await A.aprendicesEmpresa(grupo) as Row[]).map((x: Row) => ({ id: x.id, nombre: x.nombre || x.username })), ejercicios: exs,
      conciliaciones: await conciliacionesDe(grupo, uid), asientos: await A.resumenAsientos(uid, grupo), asientos_docs: await A.detalleAsientos(uid, grupo),
    });
  }, 'api_revision_aprendiz');

  Object.assign(A, { puntosLibro, clavePuntos, comparar, extrasCaja, practicaOculta, avanceEjercicio, faltanCortas, conciliacionesDe, docsPorTipo, parteDe });
}

/**
 * errores_aprendiz.py (2026-11-28): «Mis errores» con cómo corregir cada uno, por libro (taller general o práctica):
 * lo que encuentra corr_analizar, la comparación documento por documento (paso a paso) y los saldos que no cuadran
 * con su origen. El instructor ve lo mismo por aprendiz, un resumen de todos, la fecha de trabajo y la configuración
 * (correccion_config). Programa único: las prácticas cerradas son las que tienen practica_activa = 0.
 */
import { db, intentar, type Row } from '@/lib/server/db';
import { pyDumps, pyG, pyRound } from '@/lib/server/py';
import { abort, error, json, type Ctx } from '@/lib/server/taller-app';
import { ahora, hoy, json as jl, miles, type Activos } from './base';
import { intONull } from './util';

const LIMITE_DEFECTO = 3;
const COMO: Record<string, string> = {
  tercero: 'Abra {doc} › «✏️ Editar» y cambie el {quien}.',
  forma: 'Abra {doc} › «🧾 Productos y valores» y cambie la forma de pago (contado o crédito).',
  medio: 'Abra {doc} › «🧾 Productos y valores» y cambie el medio de pago (efectivo, banco…).',
  pago: 'Abra {doc} › «🧾 Productos y valores» y corrija cuánto se pagó por cada medio.',
  producto: 'Abra {doc} › «🧾 Productos y valores» y corrija los productos.',
  cantidad: 'Abra {doc} › «🧾 Productos y valores» y corrija la cantidad.',
  precio: 'Abra {doc} › «🧾 Productos y valores» y corrija el precio.',
  iva_pct: 'Abra {doc} › «🧾 Productos y valores» y corrija el IVA del producto.',
  subtotal: 'Abra {doc} › «🧾 Productos y valores»: el subtotal sale de las cantidades y los precios.',
  iva: 'Abra {doc} › «🧾 Productos y valores»: el IVA sale de los productos y su porcentaje.',
  total: 'Abra {doc} › «🧾 Productos y valores» y revise cantidades, precios e IVA.',
  cuenta: 'Abra {doc} › «✏️ Editar» el asiento y cambie la cuenta.',
  asiento: 'Abra {doc} › «✏️ Editar» el asiento (débitos y créditos).',
  fecha: 'Abra {doc} › «✏️ Editar» y corrija la fecha.',
};
const OCULTO: Record<string, string> = {
  tercero: 'El {quien} no es el correcto.', forma: 'La forma de pago (contado o crédito) no es la correcta.', medio: 'El medio de pago no es el correcto.',
  pago: 'Lo pagado por cada medio no coincide.', producto: 'Los productos no coinciden (sobra o falta uno).', cantidad: 'Una cantidad no coincide.',
  precio: 'Un precio no coincide.', iva_pct: 'El IVA de un producto no coincide.', subtotal: 'El subtotal no coincide.', iva: 'El IVA no coincide.',
  total: 'El total no coincide.', fecha: 'La fecha no coincide.',
};
const fmt = (t: string, v: Record<string, string>) => t.replace(/\{(\w+)\}/g, (_, k) => v[k] ?? '');
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const mes = (per: string) => {
  const m = parseInt(per.slice(5, 7), 10);
  return m >= 1 && m <= 12 && /^\d+$/.test(per.slice(5, 7)) ? `${MESES[m - 1]} de ${per.slice(0, 4)}` : per;
};
const pts = (n: number) => miles(n).replace(/,/g, '.');
const pz = (v: unknown) => '$ ' + pts(pyRound(Math.abs(Number(v || 0))));
const M = (v: unknown) => '$ ' + pts(pyRound(Number(v || 0)));
const SM = (v: number) => (v > 0 ? '+' : '−') + M(Math.abs(v));
const SIN_CERRADAS = new Set(['api_revision', 'api_revision_aprendiz', 'corr_errores', 'miserrores', 'miserrores_resumen', 'paso_a_paso']);
const cmpTxt = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export function rutasErroresAprendiz(A: Activos) {
  const { app } = A;

  // ------------------------------------------------------------ configuración (límite y ver valores)
  async function filasConfig() {
    return new Map((await db.all('SELECT * FROM correccion_config ORDER BY company_id, user_id')).map((r) => [`${r.company_id}|${r.user_id}`, { ...r }]));
  }
  async function config(grupo: number | null, uid: number, todas0: Map<string, Row> | null = null) {
    const todas = todas0 ?? (await filasConfig());
    let ver: unknown = 0;
    for (const clave of [`0|0`, `${grupo || 0}|0`, `${grupo || 0}|${uid}`]) {
      const f = todas.get(clave);
      if (!f) continue;
      if (f.ver_correcto !== null && f.ver_correcto !== undefined) ver = f.ver_correcto;
    }
    // 2026-12-06: sin límite (el aprendiz corrige las veces que necesite)
    return { limite: null as number | null, ver_correcto: !!ver, origen: 'sin límite (2026-12-06: el aprendiz corrige las veces que necesite)',
      propio: todas.get(`${grupo || 0}|${uid}`) || {}, grupo: todas.get(`${grupo || 0}|0`) || {}, global: todas.get('0|0') || {} };
  }
  async function limiteDe(uid: number) {
    const u = await db.get('SELECT empresa_id FROM users WHERE id=?', uid);
    return (await config(u ? u.empresa_id : 0, uid)).limite;
  }
  A.limiteEdicionesDe = limiteDe;

  // ------------------------------------------------------------ fecha de trabajo (fin del periodo) que fija el instructor
  const get = async <T>(k: string, defecto: T): Promise<T> => intentar(async () => {
    const r = await db.get('SELECT v FROM settings WHERE k=?', k);
    return r && r.v ? (JSON.parse(r.v) as T) : defecto;
  }, defecto);
  const fechaTrabajo = async () => {
    const v = await get<unknown>('fecha_trabajo', null);
    return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null;
  };
  async function fechaLimite(lid: number, c: Ctx | null = null) {
    let cands: (string | null)[] = [await fechaTrabajo()];
    await intentar(async () => {
      const e = await db.get('SELECT * FROM empresas WHERE id=?', lid);
      if (!e) return;
      if (e.ejercicio_id) {
        const r = await db.get('SELECT hasta FROM ejercicios WHERE id=?', e.ejercicio_id);
        cands.push(r ? r.hasta : null);
      } else {
        const grupo = e.grupo_id || e.id;
        cands.push(...(await A.ejerciciosDe(c, grupo, false)).map((x: Row) => x.hasta));
      }
    }, undefined);
    cands = cands.filter((x) => x && x !== '9999-12-31');
    return cands.length ? (cands as string[]).reduce((a, b) => (b > a ? b : a)) : null;
  }
  A.fechaLimite = fechaLimite;

  // ------------------------------------------------------------ prácticas cerradas: sus errores no salen en ninguna parte
  const ejCerrado = (ej: Row) => !ej.practica_activa;
  async function libroCerrado(lid: number) {
    return intentar(async () => {
      const r = await db.get('SELECT x.practica_activa FROM empresas e JOIN ejercicios x ON x.id=e.ejercicio_id WHERE e.id=?', lid);
      return !!r && !r.practica_activa;
    }, false);
  }
  A.ejCerrado = ejCerrado;
  A.libroCerrado = libroCerrado;
  const ejBase = A.ejerciciosDe;
  A.ejerciciosDe = async (c: Ctx | null, grupo: number | null, soloPublicados: boolean) => {
    const out = await ejBase(c, grupo, soloPublicados);
    return c && c.cache.get('_sin_cerradas') ? out.filter((x: Row) => !ejCerrado(x)) : out;
  };
  app.beforeRequest(async (c) => {
    if (c.endpoint && SIN_CERRADAS.has(c.endpoint)) c.cache.set('_sin_cerradas', true);
  });

  // ------------------------------------------------------------ explicar un punto de la clave de saldos
  async function explicarPunto(c: Ctx | null, ej: Row, it: Row, lid: number) {
    const k = String(it.clave || '');
    const tipo = k.slice(0, 1), resto = k.slice(1);
    const mio = it.mio || 0, ok = it.correcto ?? null;
    let porque = '', como = '', ir: Row[] = [];
    await intentar(async () => {
      if (['a', 'm', 'p'].includes(tipo)) {
        const i = resto.indexOf('|');
        const cod = i >= 0 ? resto.slice(0, i) : resto, per = i >= 0 ? resto.slice(i + 1) : '';
        const cj = jl(ej.clave_json || '{}', null) as Row | null;
        const desde = (cj && typeof cj === 'object' ? cj.desde : null) || '2026-11-01';
        const [a, n] = await A.afBuscar(lid, cod, desde);
        if (!a) {
          porque = `No se encontró en su libro el activo ${cod} (comprado desde el ${desde}): no lo ha registrado o lo registró con otro nombre.`;
          como = 'Registre la compra del activo con los datos del enunciado (Activos fijos › Nuevo activo).';
          ir = [{ txt: 'Ir a Activos fijos', hash: '#/activos' }];
        } else if (n > 1) {
          porque = `El activo ${cod} está registrado ${n} veces.`;
          como = 'Deje uno solo: anule la compra repetida (y su depreciación, si la registró).';
          ir = [{ txt: 'Ir a Activos fijos', hash: '#/activos' }];
        } else if (tipo === 'a') {
          porque = `El costo del activo en su libro es ${pz(mio)} y debe ser ${pz(ok)}.` + (ok && mio && ok > mio ? ' (Al costo se le suman el transporte, la instalación y los impuestos no descontables.)' : '');
          como = `Abra el activo ${a.codigo} › «Editar» y corrija el costo (o anule la compra y regístrela de nuevo).`;
          ir = [{ txt: `Abrir ${a.codigo}`, hash: `#/activos/${a.id}` }];
        } else if (tipo === 'p') {
          porque = `De la factura de ${a.codigo} lleva pagado ${pz(mio)} y debe quedar pagado ${pz(ok)}.`;
          como = 'Registre (o corrija) el pago al proveedor en Pagos y egresos, aplicado a la factura de ese activo.';
          ir = [{ txt: 'Ir a Pagos y egresos', hash: '#/pagos' }];
        } else { // depreciación del mes
          const calc = await A.calcularCierre(lid, per, {}, true);
          const f = (calc.filas as Row[]).find((x) => x.id === a.id) ?? null;
          if (!mio) {
            porque = `No tiene registrada la depreciación de ${mes(per)} de ${a.codigo} ${a.nombre}.`;
            if (f && f.pide_unidades) {
              porque += ' Este activo se deprecia por unidades de producción: cuando registró ese mes no escribió las unidades, y por eso el sistema lo dejó por fuera.';
              como = `Vaya a Depreciación del mes › ${mes(per)}, escriba las unidades (km, horas…) de ${a.codigo} que dice el enunciado y oprima «Registrar». Solo se registra lo que falta.`;
            } else if ((a.fecha_uso || '') > `${per}-31`) {
              porque += ` El activo dice que empezó a usarse el ${a.fecha_uso}, después de ese mes.`;
              como = `Si se usó desde ${mes(per)}, abra ${a.codigo} › «Editar» y corrija la fecha de uso; luego registre la depreciación del mes.`;
            } else como = `Vaya a Depreciación del mes › ${mes(per)} y oprima «Registrar» (solo se registra lo que falta).`;
            ir = [{ txt: `Depreciación de ${mes(per)}`, hash: `#/depreciacion/${per}` }, { txt: `Ver ${a.codigo}`, hash: `#/activos/${a.id}` }];
          } else {
            porque = `La depreciación de ${mes(per)} de ${a.codigo} es ${pz(mio)} y debe ser ${pz(ok)}: revise el costo, el valor residual, la vida útil, el método y la fecha de uso del activo` +
              (f && f.pide_unidades !== null && f.pide_unidades !== undefined && a.metodo === 'unidades' ? ' (y las unidades del mes).' : '.');
            como = `Corrija los datos del activo (${a.codigo} › «Editar»), anule el comprobante de depreciación de ${mes(per)} y vuelva a registrarlo.`;
            ir = [{ txt: `Ver ${a.codigo}`, hash: `#/activos/${a.id}` }, { txt: `Depreciación de ${mes(per)}`, hash: `#/depreciacion/${per}` }];
          }
        }
      } else if (tipo === 'k') {
        const limpio = (s: unknown) => String(s ?? '').replace(/[\s\-_.]+/g, '').toUpperCase();
        let p: Row | null = null;
        for (const r of await db.all('SELECT id, codigo, nombre FROM productos WHERE empresa_id=? ORDER BY id', lid)) {
          if (limpio(r.codigo || r.nombre || '') === limpio(resto)) {
            p = r;
            break;
          }
        }
        if (!p) {
          porque = `En su libro no existe el producto ${resto}: no lo ha creado, o lo creó con otro código, y por eso su kárdex no tiene saldo.`;
          como = `Cree el producto con el código ${resto} en Productos y registre sus compras y ventas con los datos del enunciado.`;
          ir = [{ txt: 'Ir a Productos', hash: '#/productos' }, { txt: 'Ir a Inventario', hash: '#/inventario' }];
        } else {
          const cq = it.mio_cant ?? null, oq = it.correcto_cant ?? null;
          porque = `El kárdex de ${p.codigo} termina con ${pz(mio)}` + (cq !== null ? ` (${pyG(cq)} u)` : '') + ` y debe terminar con ${pz(ok)}` + (oq !== null ? ` (${pyG(oq)} u)` : '') + '.';
          como = 'Abra el kárdex y compare movimiento por movimiento con el enunciado: le falta o le sobra una compra o venta, o una cantidad o un costo está mal.';
          ir = [{ txt: `Abrir kárdex ${p.codigo}`, hash: `#/inventario/${p.id}` }];
        }
      } else if (tipo === 'c') {
        const cta = resto;
        const hasta = ej.hasta || '9999-12-31';
        const docs = await db.all(`SELECT d.id, d.numero, d.fecha, SUM(a.debito-a.credito) v FROM asientos a JOIN documentos d ON d.id=a.documento_id
          WHERE a.empresa_id=? AND d.estado='activo' AND a.fecha<=? AND a.cuenta=? GROUP BY d.id ORDER BY d.fecha, d.id`, lid, hasta, cta);
        if (!docs.length) {
          porque = `Ningún documento de su libro mueve la cuenta ${cta}: le falta registrar ese movimiento, o lo registró en otra cuenta.`;
          como = 'Busque en el enunciado qué operación usa esta cuenta y regístrela (o corrija el asiento donde usó otra cuenta).';
        } else {
          porque = `Su saldo es ${pz(mio)} y debe ser ${pz(ok || 0)}. Estos documentos mueven la cuenta: ` +
            docs.slice(0, 8).map((d) => `${d.numero} (${d.fecha}) ${d.v >= 0 ? '+' : '−'}${pz(d.v)}`).join(', ') + (docs.length > 8 ? '…' : '') + '.';
          como = 'Revise esos documentos contra el enunciado (valores, medio de pago y cuentas del asiento): le sobra o le falta uno, o un valor está mal.';
          ir = docs.slice(0, 4).map((d) => ({ txt: `Abrir ${d.numero}`, hash: `#/doc/${d.id}` }));
        }
      }
    }, undefined);
    void c;
    return { porque, como, ir };
  }
  A.explicarPunto = explicarPunto;

  app.get('/api/instructor/fecha_trabajo', async (c) => {
    await A.instructor(c);
    return { fecha: await fechaTrabajo(), hoy: hoy() };
  }, 'fecha_trabajo_ver');
  app.put('/api/instructor/fecha_trabajo', async (c) => {
    await A.instructor(c);
    const v = String((await c.json<Row>()).fecha || '').trim().slice(0, 10);
    if (v && !/^\d{4}-\d{2}-\d{2}$/.test(v)) return error('Fecha inválida (use AAAA-MM-DD).', 400);
    await db.run("INSERT INTO settings(k, v) VALUES('fecha_trabajo', ?) ON CONFLICT(k) DO UPDATE SET v=excluded.v", pyDumps(v || null));
    return { ok: true, fecha: v || null };
  }, 'fecha_trabajo_poner');

  const usadas = async (did: number) => intentar(async () => {
    const r = await db.get('SELECT n FROM ediciones_aprendiz WHERE documento_id=?', did);
    return (r ? r.n : 0) || 0;
  }, 0);

  // ------------------------------------------------------------ libros del aprendiz
  async function librosDe(c: Ctx, uid: number, grupo: number, paraAprendiz: boolean) {
    const out: Row[] = [];
    const lid = await A.libroDe(grupo, uid, false);
    if (lid) out.push({ id: lid, nombre: 'Taller general' });
    for (const r of await db.all(`SELECT e.id, x.titulo FROM empresas e JOIN ejercicios x ON x.id=e.ejercicio_id WHERE e.grupo_id=? AND e.dueno_id=?
      AND e.ejercicio_id IS NOT NULL ORDER BY x.id`, grupo, uid)) {
      if (paraAprendiz && (await A.practicaOculta(r.id))) continue;
      if (await libroCerrado(r.id)) continue;
      out.push({ id: r.id, nombre: `Práctica «${r.titulo}»` });
    }
    for (const x of out) {
      const r = (await db.get('SELECT COUNT(*) n, MAX(creado) ult FROM documentos WHERE empresa_id=? AND usuario_id=?', x.id, uid))!;
      x.docs = Number(r.n);
      x.ultimo = r.ult || '';
    }
    void c;
    return out;
  }

  // ------------------------------------------------------------ clave con la que se compara ese libro
  async function clavePara(c: Ctx, grupo: number, lid: number): Promise<[number | Row | null, string | null, string | null, string | null]> {
    const e0 = await db.get('SELECT * FROM empresas WHERE id=?', lid);
    if (!e0) return [null, null, null, null];
    const e: Row = { ...e0 };
    const todos = await intentar<Row[]>(() => A.ejerciciosDe(c, grupo, false), []);
    const xid = e.ejercicio_id;
    const ejs = xid ? todos.filter((x) => x.id === xid) : [];
    const ficha = await intentar(() => A.fichaDeEmpresa(grupo), 1);
    const ctx = xid ? `ej${xid}` : `gen${ficha}`;
    const guardada = ((await get<Row>('paso_ref', {})) || {})[ctx];
    const propia = ejs.find((x) => x.clave_id) ?? null;
    let aviso: string | null = null;
    let valor: string;
    try {
      [valor, aviso] = await A.pasoElegir(c, e, grupo, lid, ejs, '', guardada, propia);
    } catch {
      valor = guardada || (propia ? String(propia.clave_id) : 'none');
    }
    const ejHasta = (ejs.length ? ejs[0].hasta : null) || '9999-12-31';
    if (!valor || valor === 'none') return [null, null, null, null];
    if (String(valor).startsWith('x')) {
      const x = ((await get<Row[]>('claves_paso', [])) || []).find((k) => k.id === valor);
      return x ? [x, `Excel: ${x.nombre}`, '9999-12-31', null] : [null, null, null, null];
    }
    if (!/^\s*[+-]?\d+\s*$/.test(String(valor))) return [null, null, null, null];
    const cid = parseInt(String(valor), 10);
    if (cid === lid || !(await db.get('SELECT 1 FROM empresas WHERE id=?', cid))) return [null, null, null, null];
    const ej = todos.find((x) => x.clave_id === cid);
    if (ej) return [cid, `Clave del ejercicio «${ej.titulo}»`, ej.hasta || '9999-12-31', aviso];
    return [cid, `Libro de ${await A.pasoNombreLibro(cid)}`, ejHasta, aviso];
  }

  // ------------------------------------------------------------ convertir hallazgos en «error + cómo corregir»
  function comoProblema(p: Row, docnum: string | null) {
    const t = p.texto || '';
    const d = docnum || 'el documento';
    if (t.includes('no cuadra')) return `Abra ${d} › «✏️ Editar» el asiento: la suma de los débitos debe ser igual a la de los créditos.`;
    if (t.includes('No tiene asiento')) return `Abra ${d} y elabore el asiento (o pídale al instructor que lo revise).`;
    if (t.includes('no ha elaborado el asiento')) return `Abra ${d} y oprima «✍️ Elaborar el asiento».`;
    if (t.includes('repetido')) return 'Si es el mismo movimiento registrado dos veces, anule uno de los dos.';
    if (t.includes('negativo') && p.seccion === 'dinero') return 'No puede salir más dinero del que hay. Revise las fechas (el saldo inicial debe ir primero), los pagos que eran por banco y no en efectivo, y si le falta registrar un ingreso.';
    if (t.includes('existencias negativas')) return 'Vendió más de lo que tenía: le falta registrar una compra o una cantidad vendida está mal.';
    if (t.includes('contrario a su naturaleza')) return 'Revise los asientos de esa cuenta: puede que esté al revés (débito por crédito) o que haya usado esa cuenta en lugar de otra.';
    if (t.includes('sigue abierto')) return 'Entre al POS y cierre el turno con el conteo de la caja.';
    if (t.includes('Recalcular')) return 'Pídale al instructor que recalcule el cierre del turno.';
    if (t.includes('sobrante') || t.includes('faltante')) return 'Revise el conteo de billetes y monedas del cierre y las ventas en efectivo del turno.';
    if (t.includes('fecha futura')) return `Abra ${d} › «✏️ Editar» y corrija la fecha.`;
    if (t.includes('crédito y no tiene')) return `Abra ${d} › «✏️ Editar» y escoja el cliente o proveedor.`;
    if (t.includes('no dice de qué banco')) return `Abra ${d} › «✏️ Editar» el asiento y escoja la cuenta bancaria en esa línea.`;
    if (t.includes('no está en el plan de cuentas')) return 'Cree esa cuenta en el plan de cuentas o cambie el asiento a una cuenta que exista.';
    if (t.includes('abonaron más')) return 'Revise los recibos o egresos que aplicó a esa factura: alguno sobra o tiene un valor de más.';
    return '';
  }
  function ocultar(dif: Row, quien: string) {
    const c = dif.campo;
    if (c === 'asiento' || c === 'cuenta') {
      if (dif.txt.includes('No ha elaborado')) return dif.txt;
      const ctas = [...String(dif.txt).matchAll(/cuenta (\d{4,})/g)].map((m) => m[1]);
      if (c === 'cuenta' && ctas.length) return `Asiento: la cuenta ${ctas[0]} no es la que corresponde a ese valor.`;
      if (dif.txt.includes('al revés') && ctas.length) return `Asiento: la cuenta ${ctas[0]} está al revés (débito por crédito).`;
      if (dif.txt.includes('le falta la cuenta')) return 'Asiento: le falta una cuenta.';
      if (dif.txt.includes('le sobra la cuenta') && ctas.length) return `Asiento: la cuenta ${ctas[0]} no va en este asiento.`;
      return ctas.length ? `Asiento: revise el valor de la cuenta ${ctas[0]}.` : 'Asiento: revise las cuentas y los valores.';
    }
    if (c === 'fecha' && dif.txt.includes('ANTES de sus saldos iniciales')) return dif.txt;
    if (c === 'producto') {
      const m = /le (falta|sobra) «([^»]+)»/.exec(dif.txt);
      if (m) return `Producto: le ${m[1]} «${m[2]}».`;
    }
    if (['cantidad', 'precio', 'iva_pct'].includes(c)) {
      const m = /«([^»]+)»/.exec(dif.txt);
      const nom = ({ cantidad: 'La cantidad', precio: 'El precio', iva_pct: 'El IVA' } as Record<string, string>)[c];
      if (m) return `${nom} de «${m[1]}» no es la correcta.`;
    }
    return fmt(OCULTO[c] ?? 'Este dato no coincide con la clave.', { quien });
  }

  async function saldosConOrigen(c: Ctx, lid: number, P: Row | null, ver: boolean, esExcel: boolean) {
    const out: Row[] = [];
    const dif = new Map<string, [string, number, number]>();
    const e = await db.get('SELECT * FROM empresas WHERE id=?', lid);
    const xid = e ? e.ejercicio_id : null;
    if (xid) {
      const r = await db.get('SELECT * FROM ejercicios WHERE id=?', xid);
      if (r && (r.clave_json || r.clave_id)) {
        await intentar(async () => {
          const cmp = await A.comparar(c, { ...r }, lid, true);
          for (const it of (cmp.items || []) as Row[]) if (!it.ok) dif.set(String(it.clave).slice(1), [String(it.etiqueta).replace(/^Cuenta\s+/, ''), it.mio, it.correcto || 0]);
        }, undefined);
      }
    }
    if (!dif.size && P && !esExcel) { // sin clave de saldos: los saldos que salen de la referencia
      const sk = new Map<string, number>(), sm = new Map<string, number>(), nom = new Map<string, string>();
      for (const f of P.filas as Row[]) {
        for (const [lado, acc] of [['k', sk], ['m', sm]] as [string, Map<string, number>][]) {
          for (const l of ((f[lado] || {}).asiento || []) as Row[]) {
            acc.set(l.cuenta, (acc.get(l.cuenta) ?? 0) + (l.debito || 0) - (l.credito || 0));
            if (!nom.has(l.cuenta)) nom.set(l.cuenta, l.nombre || '');
          }
        }
      }
      for (const cta of new Set([...sk.keys(), ...sm.keys()])) {
        if (Math.abs((sk.get(cta) ?? 0) - (sm.get(cta) ?? 0)) > 1) dif.set(cta, [`${cta} ${nom.get(cta) ?? ''}`.trim(), sm.get(cta) ?? 0, sk.get(cta) ?? 0]);
      }
    }
    for (const cta of [...dif.keys()].sort(cmpTxt)) {
      const [et, mio, ok] = dif.get(cta)!;
      const origen: string[] = [];
      if (P && !esExcel) {
        for (const f of P.filas as Row[]) {
          const mueve = (d: Row | null) => (((d || {}).asiento || []) as Row[]).filter((l) => l.cuenta === cta).reduce((s, l) => s + (l.debito || 0) - (l.credito || 0), 0);
          const ek = mueve(f.k), em = mueve(f.m);
          if (Math.abs(ek - em) <= 1) continue;
          const d = f.m || f.k;
          const quien = d.tercero ? ' ' + String(d.tercero).split(/\s+/).filter(Boolean).join(' ') : '';
          let txt: string;
          if (f.estado === 'falta') txt = `Le falta ${d.nombre_tipo}${quien} del ${d.fecha}` + (ver ? `: movía esta cuenta ${SM(ek)}.` : '.');
          else if (f.estado === 'sobra') txt = `${d.numero}${quien}: no está en la clave` + (ver ? ` y mueve esta cuenta ${SM(em)}.` : '.');
          else {
            const det = (f.dif as Row[]).filter((x) => x.nivel !== 'info' && ['medio', 'forma', 'pago', 'total', 'cuenta', 'asiento', 'cantidad', 'precio', 'iva_pct', 'producto'].includes(x.campo)).map((x) => x.txt).join('; ');
            txt = (ver ? `${d.numero}${quien}: aquí esta cuenta debía moverse ${Math.abs(ek) > 0.5 ? SM(ek) : '$ 0'} y usted la movió ${Math.abs(em) > 0.5 ? SM(em) : '$ 0'}.`
              : `${d.numero}${quien}: aquí esta cuenta se mueve distinto que en la clave.`) + (det && ver ? ` (${det})` : '');
          }
          origen.push(txt);
        }
      }
      const texto = ver ? `Saldo de la cuenta ${et}: usted tiene ${M(mio)} y debe quedar ${M(ok)} (diferencia ${M(mio - ok)}).` : `El saldo de la cuenta ${et} no cuadra con la clave.`;
      const como = origen.length ? 'Corrija estos documentos y el saldo cuadra solo (de aquí viene la diferencia):'
        : 'Revise los documentos que mueven esta cuenta (fechas, medio de pago, valores y asiento) contra el enunciado.';
      out.push({ fuente: 'saldo', nivel: 'mal', doc: null, numero: null, fecha: null, texto, como, origen, ediciones: null });
    }
    return out;
  }

  async function erroresDeLibro(c: Ctx, uid: number, grupo: number, lid: number, ver: boolean) {
    const An = await A.corrAnalizar(lid);
    const cfgLim = (await config(grupo, uid)).limite;
    const docs = new Map((An.documentos as Row[]).map((d) => [d.id, d]));
    let items: Row[] = [];
    const ed = async (did: number | null | undefined) => {
      if (!did) return null;
      const n = await usadas(did);
      return { usadas: n, limite: cfgLim, quedan: cfgLim === null ? null : Math.max(0, cfgLim - n) };
    };
    let cp: [number | Row | null, string | null, string | null, string | null] | null = null;
    const clave = async () => (cp ??= await clavePara(c, grupo, lid));
    // 1) lo que el sistema encuentra en el libro
    for (const p of An.problemas as Row[]) {
      if (p.si_tarde && (await clave())[0] !== null) continue; // ya sale una vez, frente a la clave
      const d = p.doc ? docs.get(p.doc) : undefined;
      items.push({ fuente: 'libro', nivel: p.nivel, doc: d ? d.id : null, numero: d ? d.numero : null, fecha: d ? d.fecha : null, texto: p.texto,
        como: comoProblema(p, d ? d.numero : null), ediciones: d ? await ed(d.id) : null });
    }
    // 2) comparación con la clave, documento por documento
    const [cl, claveNombre0, hasta, avisoRef] = await clave();
    let claveNombre = claveNombre0;
    let resumen: Row | null = null, negativo: Row | null = null, P: Row | null = null;
    if (cl !== null) P = await intentar<Row | null>(() => A.pasoAPasoComparar(cl, lid, hasta), null);
    let corte = hasta;
    if (!corte || corte === '9999-12-31') {
      const e0 = await db.get('SELECT ejercicio_id FROM empresas WHERE id=?', lid);
      const x0 = e0 && e0.ejercicio_id ? await db.get('SELECT hasta FROM ejercicios WHERE id=?', e0.ejercicio_id) : null;
      corte = x0 ? x0.hasta : null;
    }
    if (corte && corte !== '9999-12-31') {
      const tarde = await db.all("SELECT id, numero, fecha FROM documentos WHERE empresa_id=? AND estado='activo' AND fecha>? ORDER BY fecha, id", lid, corte);
      if (tarde.length) {
        const nums = tarde.slice(0, 12).map((d) => `${d.numero} (${d.fecha})`).join(', ') + (tarde.length > 12 ? '…' : '');
        items.push({ fuente: 'saldo', tarde: true, nivel: 'mal', doc: tarde[0].id, numero: tarde[0].numero, fecha: null,
          texto: `${tarde.length} documento(s) con fecha posterior al ${corte}, que es la fecha de corte del ejercicio: no cuentan en la revisión ni en los saldos. ${nums}.`,
          como: `Abra cada uno › «✏️ Editar» y ponga la fecha del enunciado (${corte} o antes). Si la fecha está bien, el instructor puede correr la fecha de corte del ejercicio.`,
          ediciones: await ed(tarde[0].id) });
      }
    }
    items.push(...(await saldosConOrigen(c, lid, P, ver, !!cl && typeof cl === 'object')));
    if (P) {
      resumen = P.resumen;
      for (const f of P.filas as Row[]) {
        const k = f.k, m = f.m;
        const pesosTxt = (v: unknown) => pts(pyRound(Number(v || 0)));
        if (f.estado === 'falta') {
          const txt = `Le falta registrar: ${k.nombre_tipo} del ${k.fecha}` + (ver && k.tercero ? ` a ${k.tercero} por ${pesosTxt(k.total)} pesos` : ver ? ` por ${pesosTxt(k.total)} pesos` : '') + '.';
          items.push({ fuente: 'clave', nivel: 'mal', doc: null, numero: ver ? k.numero : null, fecha: k.fecha, texto: txt, como: 'Regístrelo con los datos del enunciado (' + (k.nombre_tipo || 'documento') + ').', ediciones: null });
        } else if (f.estado === 'sobra') {
          items.push({ fuente: 'clave', nivel: 'mal', doc: m.id, numero: m.numero, fecha: m.fecha, texto: `${m.numero}: ${f.nota}`,
            como: 'Si no iba o está repetido, anúlelo. Si cree que sí va, revise sus datos con el enunciado.', ediciones: await ed(m.id) });
        } else if (f.estado === 'dif') {
          const quien = ['FC', 'CE'].includes(k.tipo) ? 'proveedor' : ['FV', 'POS', 'RC'].includes(k.tipo) ? 'cliente' : 'tercero';
          const difs = (f.dif as Row[]).filter((x) => x.nivel !== 'info');
          if (!difs.length) continue;
          const lista: string[] = [], comos: string[] = [];
          for (const x of difs) {
            const t = ver ? x.txt : ocultar(x, quien);
            if (!lista.includes(t)) lista.push(t);
            const cm = fmt(String(x.txt).includes('No ha elaborado') ? 'Abra {doc} y oprima «✍️ Elaborar el asiento».' : COMO[x.campo] ?? 'Abra {doc} y revíselo.', { doc: m.numero, quien });
            if (!comos.includes(cm)) comos.push(cm);
          }
          const dt = `${m.nombre_tipo} del ${m.fecha}` + (m.tercero ? `, ${String(m.tercero || '').split(/\s+/).filter(Boolean).join(' ')}` : '') + (m.total ? ', por ' + pesosTxt(m.total) + ' pesos' : '');
          let texto: string, origen: string[];
          if (lista.length === 1) {
            texto = `${m.numero} (${dt}): ${lista[0]}`;
            origen = [];
          } else {
            texto = `${m.numero} (${dt}): tiene ${lista.length} cosas distintas a la clave.`;
            origen = lista;
          }
          items.push({ fuente: 'clave', nivel: 'mal', doc: m.id, numero: m.numero, fecha: m.fecha, campo: difs[0].campo, campos: difs.map((x) => x.campo), texto,
            como: comos.slice(0, 3).join(' '), origen, ediciones: await ed(m.id) });
        }
      }
      if (P.si_tarde) {
        const st = P.si_tarde;
        const ant = st.antes as string[];
        items.push({ fuente: 'clave', nivel: 'mal', doc: st.doc ?? null, numero: st.numero ?? null, fecha: st.fecha,
          texto: `${st.numero || 'Saldos iniciales'}: los saldos iniciales tienen fecha ${st.fecha}, pero hay ${ant.length} documento(s) con fecha anterior ` +
            `(${ant.slice(0, 6).join(', ')}${ant.length > 6 ? '…' : ''}). Así la caja y el banco quedan en negativo esos días.`,
          como: `Abra ${st.numero || 'el comprobante de saldos iniciales'} › «✏️ Editar» y póngale la fecha del primer día del ejercicio (antes de todos los documentos). Es UN solo cambio.`,
          origen: [], ediciones: await ed(st.doc) });
      }
      if (P.negativo) negativo = { numero: P.negativo.numero, fecha: P.negativo.fecha, razones: ver ? P.negativo.razones : [] };
    }
    // los saldos que no cuadran son CONSECUENCIA de los documentos de arriba: no se cuentan como errores aparte
    const hayDocs = items.some((i) => i.fuente === 'clave');
    const nDocs = Number((await db.get("SELECT COUNT(*) n FROM documentos WHERE empresa_id=? AND estado='activo'", lid))!.n);
    if (!nDocs && hayDocs) {
      const faltan = items.filter((i) => i.fuente === 'clave').length;
      items = items.filter((i) => !['clave', 'saldo'].includes(i.fuente));
      items.unshift({ fuente: 'clave', nivel: 'mal', doc: null, numero: null, fecha: null, texto: `Todavía no ha registrado nada en este libro (la clave tiene ${faltan} documento(s)).`,
        como: 'Entre a la práctica y registre los documentos del enunciado.', origen: [], ediciones: null });
    }
    for (const it of items) {
      if (it.fuente === 'saldo' && !it.tarde && hayDocs) {
        it.nivel = 'aviso';
        it.consecuencia = true;
        it.como = 'Se arregla solo al corregir estos documentos (están en la lista de arriba):';
      }
    }
    const vistos = new Set<string>(), unicos: Row[] = [];
    for (const it of items) {
      const kk = JSON.stringify([it.doc, it.texto]);
      if (vistos.has(kk)) continue;
      vistos.add(kk);
      unicos.push(it);
    }
    const orden: Record<string, number> = { mal: 0, aviso: 1 };
    const fu: Record<string, number> = { clave: 1, libro: 2, saldo: 3 };
    const llave = (i: Row) => [i.tarde ? 0 : fu[i.fuente] ?? 3, orden[i.nivel] ?? 2, i.fecha || '9999', i.numero || ''];
    unicos.sort((a, b) => {
      const x = llave(a), y = llave(b);
      for (let i = 0; i < 4; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1;
      return 0;
    });
    if (claveNombre && !ver && claveNombre.startsWith('Libro de')) claveNombre = 'un libro que cuadra con la clave del ejercicio';
    return { items: unicos, clave_nombre: claveNombre, resumen_clave: resumen, negativo, aviso_clave: ver ? avisoRef : null,
      mal: unicos.filter((i) => i.nivel === 'mal').length, avisos: unicos.filter((i) => i.nivel !== 'mal').length } as Row;
  }

  // ------------------------------------------------------------ aprendiz (o instructor con ?uid=)
  app.get('/api/miserrores', async (c) => {
    const u = await A.login(c);
    const instr = u.role === 'instructor' && !A.corrigiendo(c);
    let a: Row;
    if (instr) {
      const a0 = await db.get("SELECT * FROM users WHERE id=? AND role='aprendiz'", intONull(c.args.get('uid')));
      if (!a0) abort(404, 'Aprendiz no encontrado');
      a = { ...a0 };
    } else a = u;
    const grupo = a.empresa_id;
    if (!grupo) return json({ sin_empresa: true });
    const libros = await librosDe(c, a.id, grupo, !instr);
    if (!libros.length) return json({ sin_libro: true, aprendiz: { id: a.id, nombre: a.nombre || a.username } });
    const pedido = intONull(c.args.get('libro'));
    const ids = libros.map((x) => x.id);
    let actual: number | null = null;
    if (!instr) actual = await intentar(async () => (await A.empresaActual(c)).id, null);
    let mejor = libros[0];
    for (const x of libros.slice(1)) if (x.ultimo > mejor.ultimo || (x.ultimo === mejor.ultimo && -x.id > -mejor.id)) mejor = x;
    const lid = pedido !== null && ids.includes(pedido) ? pedido : actual !== null && ids.includes(actual) ? actual : mejor.id;
    const cfg = await config(grupo, a.id);
    const ver = instr || cfg.ver_correcto;
    const emp = await db.get('SELECT nombre FROM empresas WHERE id=?', grupo);
    const out: Row = { aprendiz: { id: a.id, nombre: a.nombre || a.username }, empresa: { id: grupo, nombre: emp ? emp.nombre : '' }, libros, libro: lid,
      libro_actual: actual, config: cfg, ver, instr };
    Object.assign(out, await erroresDeLibro(c, a.id, grupo, lid, ver));
    for (const x of libros) {
      if (x.id === lid) {
        x.mal = out.mal;
        continue;
      }
      x.mal = await intentar(async () => (await erroresDeLibro(c, a.id, grupo, x.id, false)).mal, null);
    }
    if (instr) {
      out.compas = (await db.all("SELECT id, nombre, username FROM users WHERE empresa_id=? AND role='aprendiz' AND activo=1 ORDER BY nombre", grupo))
        .map((r) => ({ id: r.id, nombre: r.nombre || r.username }));
    }
    return json(out);
  }, 'miserrores');

  // ------------------------------------------------------------ resumen de todos (instructor)
  app.get('/api/instructor/miserrores_resumen', async (c) => {
    await A.instructor(c);
    const todas = await filasConfig();
    const grupos: Row[] = [];
    let totMal = 0;
    for (const e of await db.all('SELECT id, nombre FROM empresas WHERE grupo_id IS NULL AND COALESCE(ficha_id,1)=? ORDER BY nombre', await A.fichaActual(c))) {
      const aps: Row[] = [];
      for (const a of await db.all("SELECT id, nombre, username FROM users WHERE empresa_id=? AND role='aprendiz' AND activo=1 ORDER BY nombre", e.id)) {
        const libros = await librosDe(c, a.id, e.id, false);
        const cfg = await config(e.id, a.id, todas);
        const fila: Row = { id: a.id, nombre: a.nombre || a.username, limite: cfg.limite, origen: cfg.origen, propio: cfg.propio, libros: [] };
        for (const lb of libros) {
          if (!lb.docs && lb.nombre !== 'Taller general') continue;
          const r = await intentar<Row | null>(() => erroresDeLibro(c, a.id, e.id, lb.id, true), null);
          if (!r) continue;
          const primero = (r.items as Row[]).find((i) => i.nivel === 'mal');
          fila.libros.push({ id: lb.id, nombre: lb.nombre, docs: lb.docs, mal: r.mal, avisos: r.avisos, con_clave: !!r.clave_nombre, primero: primero ? primero.texto : '' });
          totMal += r.mal;
        }
        aps.push(fila);
      }
      grupos.push({ id: e.id, nombre: e.nombre, config: todas.get(`${e.id}|0`) || {}, aprendices: aps });
    }
    return json({ grupos, global: todas.get('0|0') || {}, total_mal: totMal, defecto: LIMITE_DEFECTO, fecha_trabajo: await fechaTrabajo() });
  }, 'miserrores_resumen');

  app.put('/api/instructor/miserrores_config', async (c) => {
    await A.instructor(c);
    const d = await c.json<Row>();
    const cid = intONull(d.company_id || 0) ?? 0, uid = intONull(d.user_id || 0) ?? 0;
    const f = await db.get('SELECT limite, ver_correcto FROM correccion_config WHERE company_id=? AND user_id=?', cid, uid);
    let lim = f ? f.limite : null, ver = f ? f.ver_correcto : null;
    if ('limite' in d) {
      const v = d.limite === null || d.limite === undefined ? '' : String(d.limite).trim().toLowerCase();
      if (['', 'heredar'].includes(v)) lim = null;
      else if (['sin', 'sin limite', 'sin límite'].includes(v)) lim = -1;
      else {
        const n = intONull(v);
        if (n === null) return error('Escriba un número entero (0, 1, 2…), «sin» para sin límite, o déjelo vacío.', 400);
        lim = Math.max(0, n);
      }
    }
    if ('ver_correcto' in d) {
      const v = d.ver_correcto;
      ver = v === null || v === undefined || v === '' || v === 'heredar' ? null : [1, true, '1', 'si'].includes(v) ? 1 : 0;
    }
    await db.run(`INSERT INTO correccion_config(company_id, user_id, limite, ver_correcto, actualizado) VALUES(?,?,?,?,?)
      ON CONFLICT(company_id, user_id) DO UPDATE SET limite=excluded.limite, ver_correcto=excluded.ver_correcto, actualizado=excluded.actualizado`, cid, uid, lim, ver, ahora());
    return { ok: true };
  }, 'miserrores_config');

  app.post('/api/miserrores/abrir', async (c) => {
    const u = await A.login(c);
    const d = await c.json<Row>();
    const lid = intONull(d.libro || 0) ?? 0, did = intONull(d.doc || 0) ?? 0;
    const e = await db.get('SELECT * FROM empresas WHERE id=?', lid);
    if (!e || e.dueno_id !== u.id || (e.grupo_id ?? null) !== (u.empresa_id ?? null)) return error('Ese libro no es suyo.', 400);
    if (e.ejercicio_id) {
      if ((await A.practicaOculta(lid)) && !A.corrigiendo(c)) return error('Esa práctica está cerrada.', 400);
      c.sesion.practica = e.ejercicio_id;
    } else delete c.sesion.practica;
    let ir = '#/';
    if (did && (await db.get('SELECT 1 FROM documentos WHERE id=? AND empresa_id=?', did, lid))) ir = `#/doc/${did}`;
    return { ok: true, ir };
  }, 'miserrores_abrir');

  app.post('/api/instructor/miserrores_reiniciar', async (c) => {
    await A.instructor(c);
    const d = await c.json<Row>();
    await intentar(async () => {
      if (d.documento_id) await db.run('DELETE FROM ediciones_aprendiz WHERE documento_id=?', intONull(d.documento_id));
      else if (d.user_id) await db.run('DELETE FROM ediciones_aprendiz WHERE documento_id IN (SELECT id FROM documentos WHERE usuario_id=?)', intONull(d.user_id));
    }, undefined);
    return { ok: true };
  }, 'miserrores_reiniciar');
}

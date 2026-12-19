/**
 * activos_app.py líneas 1612-2131: documentos y asientos, asientos hechos por el aprendiz, marca de agua, utilidades
 * (cop, r0, periodos) y kárdex (promedio ponderado o PEPS). También asegurar_cuenta (de reportes.py), saldo_banco,
 * banco_de y sin_imagen, que usan casi todas las rutas.
 */
import { db, intentar, type Row } from '@/lib/server/db';
import { pyDumps, pyDumpsAscii, pyG, pyRound } from '@/lib/server/py';
import { abort, error, json, type Ctx } from '@/lib/server/taller-app';
import { crc32 } from '@/lib/server/zip';
import { ahora, json as jl, miles, num, pesos, type Activos } from './base';
import { MARCA_DEF, MARCA_OPC, PREFIJO } from './constantes';
import PUC_LISTA from './puc_completo.json';

// ---------------------------------------------------------------- catálogo PUC (reportes.py)
const CAT = new Map((PUC_LISTA as [string, string, string][]).map(([c, n]) => [c, n]));
const NAT = new Map((PUC_LISTA as [string, string, string][]).map(([c, , t]) => [c, t]));
export { CAT, NAT, PUC_LISTA };
/** Nombre con que entra una subcuenta del catálogo al libro: «Cuenta - Subcuenta». */
export function nombreLibro(cta: string) {
  if (cta.length === 6 && CAT.has(cta.slice(0, 4)) && CAT.has(cta)) {
    const s = CAT.get(cta)!;
    return `${CAT.get(cta.slice(0, 4))} - ${s.slice(0, 1).toLowerCase() + s.slice(1)}`;
  }
  return CAT.get(cta) ?? cta;
}
/** True si la cuenta está en el libro; si no está pero es una subcuenta del PUC, la agrega y devuelve True. */
export async function asegurarCuenta(eid: number, cta0: unknown) {
  const cta = String(cta0 ?? '');
  if (await db.get('SELECT 1 FROM cuentas WHERE empresa_id=? AND codigo=?', eid, cta)) return true;
  if (cta.length === 6 && CAT.has(cta)) {
    await db.run('INSERT INTO cuentas(empresa_id,codigo,nombre,naturaleza) VALUES(?,?,?,?) ON CONFLICT DO NOTHING', eid, cta, nombreLibro(cta), NAT.get(cta));
    return true;
  }
  return false;
}

// ---------------------------------------------------------------- utilidades
/** Número en formato colombiano: 1.234.567,89 */
export const cop = (v: number, dec = 0) => miles(v, dec).replace(/,/g, 'X').replace(/\./g, ',').replace(/X/g, '.');
/** Redondeo al peso, mitad hacia arriba (como Excel). */
export function r0(x: unknown) {
  const v = Number(x || 0);
  return v >= 0 ? Math.floor(v + 0.5) : -Math.floor(-v + 0.5);
}
export const periodoDe = (fecha: string | null) => (fecha || '').slice(0, 7);
export function mesesEntre(p1: string, p2: string) {
  return (Number(p2.slice(0, 4)) - Number(p1.slice(0, 4))) * 12 + (Number(p2.slice(5, 7)) - Number(p1.slice(5, 7))) + 1;
}
export function finDeMes(p: string) {
  const y = Number(p.slice(0, 4)), m = Number(p.slice(5, 7));
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}
export function periodoValido(p: unknown) {
  const s = String(p ?? '');
  if (!/^\d{4}-\d{2}$/.test(s) || !(Number(s.slice(5, 7)) >= 1 && Number(s.slice(5, 7)) <= 12)) abort(400, 'Periodo inválido (use AAAA-MM)');
  return s;
}

export function rutasDocumentos(A: Activos) {
  const { app } = A;

  // ---------------------------------------------------------------- bancos y productos (usados en todas partes)
  async function saldoBanco(bid: number, antesDe: string | null = null) {
    let q = "SELECT COALESCE(SUM(a.debito)-SUM(a.credito),0) n FROM asientos a JOIN documentos d ON d.id=a.documento_id WHERE a.banco_id=? AND d.estado='activo'";
    const args: unknown[] = [bid];
    if (antesDe) {
      q += ' AND a.fecha < ?';
      args.push(antesDe);
    }
    return Number((await db.get(q, ...args))!.n) || 0;
  }
  async function bancoDe(eid: number, bid: number) {
    const b = await db.get('SELECT * FROM bancos WHERE id=? AND empresa_id=?', bid, eid);
    if (!b) abort(404, 'Banco no encontrado');
    return { ...b };
  }
  function sinImagen(lista: Row[]) {
    return lista.map((p0) => {
      const p: Row = { ...p0 };
      const im = p.imagen;
      delete p.imagen;
      p.img = im ? crc32(Buffer.from(im, 'utf8')).toString(16) : '';
      return p;
    });
  }

  // ---------------------------------------------------------------- kárdex (promedio ponderado o PEPS)
  async function metodoInv(eid: number) {
    const r = await db.get('SELECT metodo_inv FROM empresas WHERE id=?', eid);
    return (r && r.metodo_inv) || 'promedio';
  }
  async function productoDe(eid: number, pid: unknown) {
    const p = await db.get('SELECT * FROM productos WHERE id=? AND empresa_id=?', pid ?? null, eid);
    if (!p) abort(400, 'Producto no encontrado');
    return { ...p };
  }
  async function guardarProd(pid: number, cant0: number, tot0: number, capas: number[][]) {
    const cant = pyRound(cant0, 6);
    const tot = Math.abs(tot0) > 0.001 ? r0(tot0) : 0.0;
    const costo = cant ? tot / cant : 0;
    await db.run('UPDATE productos SET stock=?, valor=?, costo=?, capas=? WHERE id=?', cant, tot, pyRound(costo, 6), pyDumpsAscii(capas), pid);
  }
  async function mov(eid: number, pid: number, did: number | null, fecha: string, tipo: string, detalle: string, cant: number, tot: number, capas: number[][],
    ent?: [number, number] | null, sal?: [number, number] | null, consumo?: number[][] | null) {
    const [ec, et] = ent || [0, 0];
    const [sc, st] = sal || [0, 0];
    return (await db.run(`INSERT INTO kardex(empresa_id,producto_id,documento_id,fecha,tipo,detalle,ent_cant,ent_cu,ent_total,sal_cant,sal_cu,sal_total,
      saldo_cant,saldo_total,promedio,capas,consumo) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) RETURNING id`,
    eid, pid, did, fecha, tipo, detalle, ec, ec ? et / ec : 0, et, sc, sc ? st / sc : 0, st, cant, r0(tot), cant ? tot / cant : 0,
    pyDumpsAscii(capas), consumo && consumo.length ? pyDumpsAscii(consumo) : null)).id as number;
  }
  /** Entrada al kárdex. cant puede ser 0 (flete o costo adicional: solo suma valor). */
  async function kxEntrada(eid: number, pid: number, did: number | null, fecha: string, tipo: string, detalle: string, cant: number, total0: number, capasVolver?: number[][] | null) {
    const p = await productoDe(eid, pid);
    const met = await metodoInv(eid);
    let capas: number[][] = met === 'peps' ? (jl(p.capas || '[]', []) as number[][]) : [];
    const total = r0(total0);
    if (met === 'peps') {
      if (capasVolver && capasVolver.length) capas = [...capasVolver.map((c) => [...c]), ...capas];
      else if (cant > 0) capas.push([cant, total]);
      else if (capas.length) capas[capas.length - 1][1] += total;
      else abort(400, `No hay existencias de ${p.nombre} a las cuales sumarles el costo adicional`);
    }
    const nc = (p.stock || 0) + cant, nt = (p.valor || 0) + total;
    await guardarProd(pid, nc, nt, capas);
    await A.mov(eid, pid, did, fecha, tipo, detalle, nc, nt, capas, [cant, total]);
    return total;
  }
  /** Salida del kárdex: [costo total, capas consumidas]. cuFijo: sale a un costo dado (devolución en compra). */
  async function kxSalida(eid: number, pid: number, did: number | null, fecha: string, tipo: string, detalle: string, cant: number, cuFijo: number | null = null): Promise<[number, number[][]]> {
    const p = await productoDe(eid, pid);
    const met = await metodoInv(eid);
    const stock = p.stock || 0, valor = p.valor || 0;
    if (cant <= 0) abort(400, 'Cantidad inválida');
    if (cant > stock + 1e-9) abort(400, `No hay suficientes existencias de ${p.nombre}: hay ${pyG(stock)} y se quieren sacar ${pyG(cant)}`);
    let capas: number[][] = met === 'peps' ? (jl(p.capas || '[]', []) as number[][]) : [];
    const consumo: number[][] = [];
    let tot = 0;
    if (met === 'peps') {
      let falta = cant;
      const orden = capas.map((_, i) => i);
      if (cuFijo !== null) orden.sort((a, b) => (Math.abs(capas[a][1] / capas[a][0] - cuFijo) < 0.01 ? 0 : 1) - (Math.abs(capas[b][1] / capas[b][0] - cuFijo) < 0.01 ? 0 : 1));
      for (const i of orden) {
        if (falta <= 1e-9) break;
        const [c, v] = capas[i];
        const t = Math.min(falta, c);
        const vt = t === c ? v : r0((v * t) / c);
        capas[i] = [c - t, v - vt];
        consumo.push([t, vt]);
        tot += vt;
        falta -= t;
      }
      capas = capas.filter((c) => c[0] > 1e-9);
      if (cuFijo !== null) tot = r0(cant * cuFijo);
    } else if (cuFijo !== null) tot = r0(cant * cuFijo);
    else if (Math.abs(cant - stock) < 1e-9) tot = valor; // sale todo: deja el saldo en cero exacto
    else tot = r0((cant * valor) / stock);
    const nc = stock - cant, nt = valor - tot;
    await guardarProd(pid, nc, nt, capas);
    await A.mov(eid, pid, did, fecha, tipo, detalle, nc, nt, capas, null, [cant, tot], consumo.length ? consumo : null);
    return [tot, consumo];
  }
  /** Anula los movimientos de kárdex de un documento con movimientos contrarios. */
  async function kxRevertirDoc(eid: number, did: number, fecha: string, motivo: string) {
    for (const m of await db.all('SELECT * FROM kardex WHERE documento_id=? AND anulado=0 ORDER BY id DESC', did)) {
      if (m.ent_cant || m.ent_total) {
        if (m.ent_cant) await kxSalida(eid, m.producto_id, did, fecha, 'ANUL', motivo, m.ent_cant, m.ent_total / m.ent_cant);
        else {
          const p = await productoDe(eid, m.producto_id);
          const capas = jl(p.capas || '[]', []) as number[][];
          if (capas.length) capas[capas.length - 1][1] -= m.ent_total;
          await guardarProd(p.id, p.stock, (p.valor || 0) - m.ent_total, capas);
          await A.mov(eid, p.id, did, fecha, 'ANUL', motivo, p.stock, (p.valor || 0) - m.ent_total, capas, null, [0, m.ent_total]);
        }
      } else {
        const consumo = m.consumo ? (jl(m.consumo, null) as number[][]) : null;
        await kxEntrada(eid, m.producto_id, did, fecha, 'ANUL', motivo, m.sal_cant, m.sal_total, consumo);
      }
    }
    await db.run('UPDATE kardex SET anulado=1 WHERE documento_id=?', did);
  }
  async function itemsVenta(eid: number, items: unknown): Promise<[Row[], number, number]> {
    const out: Row[] = [];
    let subtotal = 0, iva = 0;
    for (const it of Array.isArray(items) ? items : []) {
      const cant = num(it.cantidad);
      if (cant <= 0) continue;
      const p = await productoDe(eid, it.producto_id);
      const precio = pesos(it.precio !== null && it.precio !== undefined && it.precio !== '' ? it.precio : p.precio);
      const base = pesos(cant * precio);
      const piva = num(it.iva !== null && it.iva !== undefined && it.iva !== '' ? it.iva : p.iva);
      const vIva = pesos((base * piva) / 100);
      out.push({ producto_id: p.id, codigo: p.codigo, nombre: p.nombre, cantidad: cant, precio, iva_pct: piva, base, iva: vIva });
      subtotal += base;
      iva += vIva;
    }
    if (!out.length) abort(400, 'Agregue al menos un producto con cantidad');
    return [out, subtotal, iva];
  }

  // ---------------------------------------------------------------- documentos y asientos
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  async function siguienteNumero(eid: number, tipo: keyof typeof PREFIJO, _c?: Ctx) {
    let n = 0;
    for (const r of await db.all('SELECT numero FROM documentos WHERE empresa_id=? AND tipo=?', eid, tipo)) {
      const m = /(\d+)$/.exec(r.numero || '');
      if (m) n = Math.max(n, parseInt(m[1], 10));
    }
    return `${PREFIJO[tipo]}-${String(n + 1).padStart(4, '0')}`;
  }

  async function crearDocumento(c: Ctx, eid: number, tipo: string, fecha: string, lineas0: Row[], uid: number, cabecera: Row | null = null,
    observaciones: string | null = null, referencia: string | null = null, vacio = false): Promise<[number, string]> {
    const lineas = lineas0.filter((l) => pesos(l.debito) || pesos(l.credito));
    const td = lineas.reduce((s, l) => s + pesos(l.debito), 0);
    const tc = lineas.reduce((s, l) => s + pesos(l.credito), 0);
    if (pyRound(td) !== pyRound(tc)) abort(400, `El asiento no cuadra: débitos ${cop(td)} y créditos ${cop(tc)}`);
    if (!lineas.length && !vacio) abort(400, 'El documento no tiene valores');
    const cab: Row = { ...(cabecera || {}) };
    const g = (k: string, d: unknown = null) => (k in cab ? cab[k] : d);
    const numero = await A.siguienteNumero(eid, tipo as keyof typeof PREFIJO, c);
    const did = (await db.run(`INSERT INTO documentos(empresa_id,tipo,numero,fecha,tercero_id,forma,medio,banco_id,referencia,subtotal,iva,retencion,total,aplica_a,detalle,observaciones,usuario_id,creado)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) RETURNING id`,
    eid, tipo, numero, fecha, g('tercero_id'), g('forma'), g('medio'), g('banco_id'), referencia, g('subtotal', 0), g('iva', 0), g('retencion', 0),
    g('total', td), g('aplica_a'), pyDumps(cab.detalle || []), observaciones, uid, ahora())).id;
    for (const l of lineas) {
      await db.run('INSERT INTO asientos(documento_id,empresa_id,fecha,cuenta,banco_id,tercero_id,concepto,debito,credito,ext_ref) VALUES(?,?,?,?,?,?,?,?,?,?)',
        did, eid, fecha, l.cuenta, l.banco_id ?? null, 'tercero_id' in l ? l.tercero_id : g('tercero_id'), l.concepto || '', pesos(l.debito), pesos(l.credito), l.ext_ref ?? null);
    }
    // _anotar_doc_nuevo: el after_request de «asientos del aprendiz» los revisa
    const lst = (c.cache.get('docs_nuevos') as number[]) || [];
    lst.push(did);
    c.cache.set('docs_nuevos', lst);
    return [did, numero];
  }

  // ---------------------------------------------------------------- asientos hechos por el aprendiz
  const NO_LO_HACE_EL_APRENDIZ = new Set(['CC', 'NB']);
  const DOCS_INICIALES_APR = ['SALDO INICIAL', 'INV. INICIAL'];
  const asientosPorAprendiz = async () => ((await A.setting('asientos_aprendiz')) ?? '0') === '1';
  const pendientesDe = async (eid: number) => Number((await db.get("SELECT COUNT(*) n FROM documentos WHERE empresa_id=? AND estado='activo' AND asiento_estado='pendiente'", eid))!.n);

  app.afterRequest(async (c, resp) => {
    const docs = c.cache.get('docs_nuevos') as number[] | undefined;
    const u = c.cache.get('u') as Row | undefined;
    if (!docs || !docs.length || !u || resp.status >= 400 || u.role === 'instructor' || A.corrigiendo(c) || !(await asientosPorAprendiz())) return;
    return intentar(async () => {
      const pend: number[] = [];
      for (const did of docs) {
        const d = await db.get('SELECT * FROM documentos WHERE id=?', did);
        if (!d || NO_LO_HACE_EL_APRENDIZ.has(d.tipo) || DOCS_INICIALES_APR.includes(d.referencia || '')) continue;
        if ((d.detalle || '').includes('"modo": "inicial"')) continue; // saldo inicial de un activo fijo
        const lin = await db.all('SELECT cuenta, banco_id, tercero_id, concepto, debito, credito, ext_ref FROM asientos WHERE documento_id=? ORDER BY id', did);
        if (!lin.length) continue;
        await db.run("UPDATE documentos SET asiento_clave=?, asiento_estado='pendiente', asiento_intentos=0, asiento_aprendiz=NULL WHERE id=?", pyDumps(lin), did);
        await db.run('DELETE FROM asientos WHERE documento_id=?', did);
        pend.push(did);
      }
      if (!pend.length || !(resp.headers.get('content-type') || '').includes('json')) return undefined;
      const data = await resp.clone().json().catch(() => null);
      if (!data || typeof data !== 'object' || Array.isArray(data)) return undefined;
      data.asiento_pendiente = true;
      data.pendientes_ids = pend;
      return json(data, resp.status);
    }, undefined);
  });

  /** {(cuenta, banco): valor neto (débito positivo, crédito negativo)} */
  function netoPorCuenta(lineas: Row[]) {
    const m = new Map<string, [string, number | null, number]>();
    for (const l of lineas) {
      const cta = String(l.cuenta), b = l.banco_id || null;
      const k = `${cta}\u0000${b ?? ''}`;
      const x = m.get(k) || [cta, b, 0];
      x[2] += pesos(l.debito) - pesos(l.credito);
      m.set(k, x);
    }
    return new Map([...m].filter(([, x]) => Math.abs(x[2]) >= 0.5));
  }

  /** Compara el asiento del aprendiz con el del sistema: [correcto, mensajes]. */
  function revisarAsiento(clave: Row[], lineas: Row[], intentos: number, nombres: Record<string, string>): [boolean, Row[]] {
    const nom = (c: string) => `${c} ${nombres[c] ?? ''}`.trim();
    const lado = (v: number) => (v > 0 ? 'débito' : 'crédito');
    const K = netoPorCuenta(clave);
    // si el aprendiz escribió la cuenta del banco sin escoger cuál, se toma la del documento
    const bancosClave = new Map<string, Set<number>>();
    for (const [c, b] of K.values()) if (b) bancosClave.set(c, (bancosClave.get(c) || new Set()).add(b));
    const norm = lineas.map((l0) => {
      const l = { ...l0 };
      if (!l.banco_id && (bancosClave.get(l.cuenta)?.size ?? 0) === 1) l.banco_id = [...bancosClave.get(l.cuenta)!][0];
      return l;
    });
    const Am = netoPorCuenta(norm);
    const msgs: Row[] = [];
    const td = lineas.reduce((s, l) => s + pesos(l.debito), 0), tc = lineas.reduce((s, l) => s + pesos(l.credito), 0);
    const cuadra = Math.abs(td - tc) < 1;
    if (!cuadra) msgs.push({ ok: false, txt: `El asiento no cuadra: los débitos suman ${miles(td).replace(/,/g, '.')} y los créditos ${miles(tc).replace(/,/g, '.')}. En todo asiento las dos columnas deben sumar lo mismo.` });
    const usadas = new Set<string>();
    for (const [k, [c, , v]] of Am) {
      if (K.has(k)) {
        usadas.add(k);
        const kv = K.get(k)![2];
        if (kv > 0 !== v > 0) msgs.push({ ok: false, txt: `${nom(c)}: la cuenta sí va, pero en el otro lado. Piense si aumenta o disminuye y cuál es su naturaleza.` });
        else if (Math.abs(kv - v) > 1) msgs.push({ ok: false, txt: `${nom(c)}: la cuenta y el lado (${lado(v)}) están bien, pero el valor no. Revise el cálculo (base, IVA, retención, costo…).` });
        else msgs.push({ ok: true, txt: `${nom(c)} al ${lado(v)}: correcto.` });
      } else if ([...K.values()].some(([kc]) => kc === c)) {
        const otro = [...K.keys()].find((x) => K.get(x)![0] === c && !Am.has(x));
        if (otro) usadas.add(otro);
        msgs.push({ ok: false, txt: `${nom(c)}: la cuenta va, pero es otra cuenta bancaria. Revise en qué banco entró o salió el dinero.` });
      } else if ([...K.keys()].some((x) => !Am.has(x) && K.get(x)![0].slice(0, 4) === c.slice(0, 4))) {
        msgs.push({ ok: false, txt: `${nom(c)} no es la cuenta correcta, pero va bien encaminado: la que va es otra subcuenta del mismo grupo (${c.slice(0, 4)}).` });
      } else msgs.push({ ok: false, txt: `${nom(c)} no va en este asiento.` });
    }
    const faltan = [...K.keys()].filter((k) => !Am.has(k) && !usadas.has(k));
    if (faltan.length) {
      const pl = faltan.length > 1;
      let txt = `Le falta${pl ? 'n' : ''} ${faltan.length} cuenta${pl ? 's' : ''} en el asiento.`;
      if (intentos >= 3) txt += ' Pista: ' + faltan.map((k) => `${nom(K.get(k)![0])} (al ${lado(K.get(k)![2])})`).join('; ') + '.';
      else txt += ' Revise todo lo que pasó con la operación: dinero, cuentas por cobrar o pagar, impuestos, inventario y costo.';
      msgs.push({ ok: false, txt });
    }
    const mismas = Am.size === K.size && [...Am.keys()].every((k) => K.has(k));
    return [cuadra && msgs.every((m) => m.ok) && !faltan.length && mismas, msgs];
  }

  async function lineasDelAprendiz(eid: number, crudas: unknown) {
    const out: Row[] = [];
    for (const l of Array.isArray(crudas) ? crudas : []) {
      let cta = String(l.cuenta ?? '').trim();
      const deb = pesos(l.debito), cre = pesos(l.credito);
      if (!cta && !deb && !cre) continue;
      let bancoId: number | null = null;
      if (cta.startsWith('banco:')) {
        const b = await db.get('SELECT * FROM bancos WHERE id=? AND empresa_id=?', parseInt(cta.slice(6) || '0', 10) || 0, eid);
        if (!b) abort(400, 'Banco no encontrado');
        [cta, bancoId] = [b.cuenta, b.id];
      }
      if (!cta) abort(400, 'Hay una línea con valor pero sin cuenta');
      if (!(await asegurarCuenta(eid, cta))) abort(400, `La cuenta ${cta} no está en el plan de cuentas`);
      if (deb && cre) abort(400, `La línea de la cuenta ${cta} tiene débito y crédito a la vez: use una línea para cada lado`);
      if (deb < 0 || cre < 0) abort(400, 'Los valores van en positivo');
      if (!deb && !cre) continue;
      out.push({ cuenta: cta, banco_id: bancoId, concepto: String(l.concepto || '').slice(0, 200), debito: deb, credito: cre });
    }
    return out;
  }

  async function postearClave(d: Row, eid: number) {
    for (const l of jl(d.asiento_clave || '[]', []) as Row[]) {
      await db.run('INSERT INTO asientos(documento_id,empresa_id,fecha,cuenta,banco_id,tercero_id,concepto,debito,credito,ext_ref) VALUES(?,?,?,?,?,?,?,?,?,?)',
        d.id, eid, d.fecha, l.cuenta, l.banco_id ?? null, l.tercero_id || d.tercero_id, l.concepto || '', pesos(l.debito), pesos(l.credito), l.ext_ref ?? null);
    }
  }

  app.post('/api/documentos/<int:did>/asiento', async (c) => {
    await A.login(c);
    const e = await A.empresaActual(c);
    const did = Number(c.params.did);
    const d = await db.get('SELECT * FROM documentos WHERE id=? AND empresa_id=?', did, e.id);
    if (!d) abort(404, 'Documento no encontrado');
    if (d.asiento_estado !== 'pendiente') return error('Este documento ya tiene su asiento registrado');
    if (d.estado !== 'activo') return error('El documento está anulado: ya no necesita asiento');
    const b = await c.json<Row>();
    if (b.sistema) { // el instructor registra el asiento del sistema (desde su cuenta o en modo corrección)
      if (!A.puedeCorregir(c)) abort(403, 'Solo el instructor puede registrar el asiento del sistema');
      await postearClave(d, e.id);
      await db.run("UPDATE documentos SET asiento_estado='sistema' WHERE id=?", did);
      return { ok: true, correcto: true, mensajes: [{ ok: true, txt: 'Se registró el asiento del sistema.' }] };
    }
    const lineas = await lineasDelAprendiz(e.id, b.lineas);
    if (!lineas.length) return error('Escriba las cuentas del asiento con su débito o crédito');
    const intentos = (d.asiento_intentos || 0) + 1;
    const nombres = Object.fromEntries((await db.all('SELECT codigo, nombre FROM cuentas WHERE empresa_id=?', e.id)).map((r) => [r.codigo, r.nombre]));
    const [correcto, msgs] = revisarAsiento(jl(d.asiento_clave || '[]', []) as Row[], lineas, intentos, nombres);
    const guardado = pyDumps({ lineas, mensajes: msgs, correcto, fecha: ahora() });
    if (correcto) {
      await postearClave(d, e.id);
      await db.run("UPDATE documentos SET asiento_estado='ok', asiento_intentos=?, asiento_aprendiz=? WHERE id=?", intentos, guardado, did);
      msgs.push({ ok: true, txt: '¡Asiento correcto! Ya quedó registrado en sus libros.' });
    } else await db.run('UPDATE documentos SET asiento_intentos=?, asiento_aprendiz=? WHERE id=?', intentos, guardado, did);
    return { ok: true, correcto, mensajes: msgs, intentos };
  }, 'api_asiento_aprendiz');

  app.get('/api/asientos_pendientes', async (c) => {
    await A.login(c);
    const e = await A.empresaActual(c);
    return json(await db.all(`SELECT d.id, d.tipo, d.numero, d.fecha, d.total, d.asiento_intentos, t.nombre tercero FROM documentos d LEFT JOIN terceros t ON t.id=d.tercero_id
      WHERE d.empresa_id=? AND d.estado='activo' AND d.asiento_estado='pendiente' ORDER BY d.fecha, d.id`, e.id));
  }, 'api_asientos_pendientes');

  /** Cómo le va a un aprendiz con sus asientos (en todos sus libros del grupo). */
  async function resumenAsientos(uid: number, grupo: number) {
    const r = (await db.get(`SELECT SUM((d.asiento_estado='ok')::int) ok, SUM((d.asiento_estado='pendiente')::int) pend, SUM((d.asiento_estado='sistema')::int) sis,
      SUM((d.asiento_estado='ok' AND d.asiento_intentos=1)::int) primera, SUM(COALESCE(d.asiento_intentos,0)) intentos
      FROM documentos d JOIN empresas e ON e.id=d.empresa_id WHERE e.grupo_id=? AND e.dueno_id=? AND d.estado='activo' AND d.asiento_estado IS NOT NULL`, grupo, uid))!;
    const n = (x: unknown) => Number(x || 0);
    const tot = n(r.ok) + n(r.pend) + n(r.sis);
    if (!tot) return null;
    return { ok: n(r.ok), pendientes: n(r.pend), sistema: n(r.sis), primera: n(r.primera), intentos: n(r.intentos), total: tot };
  }
  const detalleAsientos = (uid: number, grupo: number) => db.all(`SELECT d.id, d.tipo, d.numero, d.fecha, d.total, d.asiento_estado, d.asiento_intentos,
    (e.id <> (SELECT MIN(x.id) FROM empresas x WHERE x.grupo_id=e.grupo_id AND x.dueno_id=e.dueno_id))::int practica FROM documentos d JOIN empresas e ON e.id=d.empresa_id
    WHERE e.grupo_id=? AND e.dueno_id=? AND d.estado='activo' AND d.asiento_estado IS NOT NULL ORDER BY d.fecha, d.id`, grupo, uid);

  // ---------------------------------------------------------------- marca de agua «DIDÁCTICO»
  async function marcaAgua() {
    const out: Row = { ...MARCA_DEF };
    const v = await A.setting('marca_agua');
    const x = v ? jl(v, null) : {};
    if (x && typeof x === 'object' && !Array.isArray(x)) {
      out.activa = 'activa' in x ? !!(x as Row).activa : true;
      for (const [k, ops] of Object.entries(MARCA_OPC)) if ((ops as readonly string[]).includes((x as Row)[k])) out[k] = (x as Row)[k];
      if (String((x as Row).texto ?? '').trim()) out.texto = String((x as Row).texto).trim().slice(0, 40);
    }
    return out;
  }

  app.put('/api/instructor/marca_agua', async (c) => {
    await A.instructor(c);
    const d = await c.json<Row>();
    const x = await marcaAgua();
    if ('activa' in d) x.activa = !!d.activa;
    for (const [k, ops] of Object.entries(MARCA_OPC)) if ((ops as readonly string[]).includes(d[k])) x[k] = d[k];
    if ('texto' in d) x.texto = String(d.texto ?? '').trim().slice(0, 40) || MARCA_DEF.texto;
    await db.run("INSERT INTO settings(k,v) VALUES('marca_agua',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v", pyDumpsAscii(x));
    return { ok: true, marca_agua: x };
  }, 'api_marca_agua');

  app.get('/api/instructor/asientos_aprendiz', async (c) => {
    await A.instructor(c);
    return { activo: await asientosPorAprendiz() };
  }, 'api_ver_modo_asientos');

  app.put('/api/instructor/asientos_aprendiz', async (c) => {
    await A.instructor(c);
    const v = (await c.json<Row>()).activo ? '1' : '0';
    await db.run("INSERT INTO settings(k,v) VALUES('asientos_aprendiz',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v", v);
    return { ok: true, activo: v === '1' };
  }, 'api_modo_asientos');

  /** [cuenta, banco_id] del medio de pago. */
  async function cuentaMedio(eid: number, medio: string, bancoId: unknown): Promise<[string, number | null]> {
    if (medio === 'efectivo') return ['110505', null];
    if (medio === 'caja_menor') return ['110510', null];
    const b = await db.get('SELECT * FROM bancos WHERE id=? AND empresa_id=?', bancoId ?? null, eid);
    if (!b) abort(400, 'Escoja la cuenta bancaria');
    return [b.cuenta, b.id];
  }
  async function terceroOk(eid: number, tid: unknown, obligatorio = true) {
    if (!tid) {
      if (obligatorio) abort(400, 'Escoja el tercero');
      return null;
    }
    const t = await db.get('SELECT * FROM terceros WHERE id=? AND empresa_id=?', tid, eid);
    if (!t) abort(400, 'Tercero no encontrado');
    return { ...t };
  }
  /** Saldo por cobrar o por pagar de una factura a crédito. */
  async function saldoPendiente(docId: number) {
    const d = await db.get('SELECT * FROM documentos WHERE id=?', docId);
    if (!d || d.forma !== 'credito' || d.estado !== 'activo') return 0;
    const neto = d.total - (d.retencion || 0);
    const abon = Number((await db.get("SELECT COALESCE(SUM(total),0) n FROM documentos WHERE aplica_a=? AND estado='activo'", docId))!.n);
    return pyRound(neto - abon);
  }

  Object.assign(A, {
    saldoBanco, bancoDe, sinImagen, metodoInv, productoDe, guardarProd, mov, kxEntrada, kxSalida, kxRevertirDoc, itemsVenta,
    siguienteNumero, crearDocumento, asientosPorAprendiz, pendientesDe, netoPorCuenta, revisarAsiento, lineasDelAprendiz, postearClave,
    resumenAsientos, detalleAsientos, marcaAgua, cuentaMedio, terceroOk, saldoPendiente, asegurarCuenta, cop, r0,
  });
}

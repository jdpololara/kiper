/**
 * error_empresa.py (2026-12-02): conciliación como en la vida real, ERROR DE LA EMPRESA. Si la empresa registró un
 * movimiento por otro valor (la consignación de 1.530.000 que el banco muestra por 1.350.000), no se anula: la línea
 * del libro y la del extracto que quedaron sin pareja, en el mismo sentido, y que son el mismo movimiento (mismo número
 * de cheque, o fechas a 5 días o menos, valores parecidos y diferencia divisible por 9) se clasifican «Error de la
 * empresa»; la diferencia va en «(±) Errores de la empresa» del lado de los libros y en el asiento de ajuste.
 */
import { db, intentar, type Row } from '@/lib/server/db';
import { pyRound } from '@/lib/server/py';
import type { Ctx } from '@/lib/server/taller-app';
import { miles, type Activos } from './base';
import { CAMPOS_ESTADO } from './bancos';
import { EXPLICA_CAMPO, EXPLICA_CLASE, NOMBRE_CLASE } from './conciliacion-rev';

const CLASE = 'empresa';
const CAMPO = 'errores_empresa';

function ordinal(s: unknown): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || '').slice(0, 10));
  if (!m) return null;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3] ? d.getTime() / 86400000 : null;
}
function dias(a: unknown, b: unknown) {
  const x = ordinal(a), y = ordinal(b);
  return x === null || y === null ? 99 : Math.abs(x - y);
}
function chequeLibro(r: Row): string | null {
  const m = /CH-?\s*0*(\d{3,})/i.exec(r.doc || '');
  return m ? m[1] : null;
}
function mismoCheque(l: Row, e: Row) {
  const n = chequeLibro(l);
  return !!n && new RegExp('(?<!\\d)0*' + n + '(?!\\d)').test(e.desc || '');
}

/** Parejas [línea del libro, línea del extracto] que son el mismo movimiento registrado con otro valor por la empresa. */
export function paresErrorEmpresa(libro: Row[], ext: Row[], okLibro: Set<unknown>, okExt: Set<unknown>): [Row, Row][] {
  const libresL = libro.filter((r) => !okLibro.has(r.id) && !r.prev);
  const libresE = ext.filter((e) => !okExt.has(e.id) && !e.error);
  const usados = new Set<unknown>();
  const pares: [Row, Row][] = [];
  for (const l of [...libresL].sort((a, b) => (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : 0))) {
    const vl = pyRound(l.deb || l.cred);
    const cands: [number, number, number, Row][] = [];
    for (const e of libresE) {
      if (usados.has(e.id)) continue;
      if ((l.deb && !e.cred) || (l.cred && !e.deb)) continue; // sentido contrario (espejo)
      const ve = pyRound(l.deb ? e.cred : e.deb);
      if (!ve || ve === vl) continue;
      let cheque: boolean, regla9: boolean;
      if (l.cred && chequeLibro(l)) [cheque, regla9] = [mismoCheque(l, e), false]; // un cheque solo se empareja con su mismo número
      else {
        cheque = false;
        regla9 = Math.abs(vl - ve) % 9 === 0 && Math.min(vl, ve) / Math.max(vl, ve) >= 0.5 && dias(l.fecha, e.fecha) <= 5;
      }
      if (cheque || regla9) cands.push([cheque ? 0 : 1, dias(l.fecha, e.fecha), Math.abs(vl - ve), e]);
    }
    if (cands.length) {
      let m = cands[0];
      for (const k of cands.slice(1)) if (k[0] < m[0] || (k[0] === m[0] && (k[1] < m[1] || (k[1] === m[1] && k[2] < m[2])))) m = k;
      usados.add(m[3].id);
      pares.push([l, m[3]]);
    }
  }
  return pares;
}

export function rutasErrorEmpresa(A: Activos) {
  const { app } = A;
  const sol0 = A.solucion;
  const rev0 = A.revisarPaso;
  if (!CAMPOS_ESTADO.includes(CAMPO)) CAMPOS_ESTADO.splice(CAMPOS_ESTADO.indexOf('ajustado_libros'), 0, CAMPO);
  // nombres y explicaciones para la revisión del instructor
  NOMBRE_CLASE[CLASE] = 'Error de la empresa (en libros)';
  EXPLICA_CLASE[CLASE] = 'Error de la empresa: el movimiento está en los dos lados, pero la empresa lo registró por otro valor '
    + '(regla del 9 o mismo número de cheque). Las dos líneas quedan sin marcar en el punteo, la diferencia '
    + 'va en «Errores de la empresa» del lado de los libros y se corrige en el asiento de ajuste.';
  EXPLICA_CAMPO[CAMPO] = ['(±) Errores de la empresa', 'Valor del banco − valor que registró la empresa. Si la empresa registró de más '
    + 'una consignación (o de menos un cheque), es negativo: resta del saldo de libros.'];
  EXPLICA_CAMPO.ajustado_libros = ['= Saldo ajustado (libros)', 'Saldo libros + notas crédito − notas débito ± errores de la empresa. '
    + 'Debe dar igual al ajustado del extracto.'];

  async function solucion(libro: Row[], ext: Row[], libroIni: number, extIni: number) {
    const sol: Row = await sol0(libro, ext, libroIni, extIni);
    const pares = paresErrorEmpresa(libro, ext, sol.ok_libro, sol.ok_ext);
    const st = sol.estado;
    st[CAMPO] = 0;
    sol.pares_empresa = [];
    if (!pares.length) return sol;
    const quitar = new Set(pares.map(([, e]) => e.id));
    let corrD = 0, corrC = 0;
    const notas = (sol.notas as Row[]).filter((n) => !quitar.has(n.id));
    for (const [l, e] of pares) {
      sol.clase[`l${l.id}`] = CLASE;
      sol.clase[`e${e.id}`] = CLASE;
      st.transito -= l.deb;
      st.pendientes -= l.cred;
      st.notas_credito -= e.cred;
      st.notas_debito -= e.deb;
      const corr = (e.cred - e.deb) - (l.deb - l.cred); // lo que hay que sumar al banco en libros
      st[CAMPO] += corr;
      if (corr > 0) corrD += corr;
      else corrC += -corr;
      const vL = l.deb || l.cred, vE = e.cred || e.deb;
      const pz = (v: number) => miles(v).replace(/,/g, '.');
      // la cuenta contraria del documento mal registrado (p. ej. 413505 Ventas): ahí va la corrección
      const contra = await intentar(async () => {
        const r = await db.get('SELECT cuenta FROM asientos WHERE documento_id=? AND banco_id IS NULL ORDER BY id LIMIT 1', l.documento_id ?? null);
        return r ? r.cuenta : null;
      }, null);
      notas.push({ id: 'ee_' + l.id, fecha: e.fecha ?? null, error: false, empresa: true, cuenta_contra: contra,
        desc: `Corrección error de la empresa: ${l.doc} registrado por ${pz(vL)}; el banco muestra ${pz(vE)}`,
        deb: corr < 0 ? -corr : 0, cred: corr > 0 ? corr : 0, cta: 'x' });
      sol.pares_empresa.push({ libro: l.id, ext: e.id, correccion: corr });
    }
    st.ajustado_extracto = pyRound(st.saldo_extracto + st.transito - st.pendientes + st.errores, 2);
    st.ajustado_libros = pyRound(st.saldo_libros + st.notas_credito - st.notas_debito + st[CAMPO], 2);
    sol.notas = notas;
    sol.nc = st.notas_credito + corrD;
    sol.nd = st.notas_debito + corrC;
    sol.diferencia = pyRound(st.ajustado_extracto - st.ajustado_libros, 2);
    sol.cuadra = pyRound(st.ajustado_extracto) === pyRound(st.ajustado_libros);
    return sol;
  }

  function revisarPaso(paso: string, datos0: Row, sol: Row, banco: Row, libroIds: Set<number>): [boolean, Row] {
    let datos = datos0;
    if (paso === 'estado') {
      const val: Row = { ...(datos.estado_val || {}) };
      if ((val[CAMPO] === undefined || val[CAMPO] === null || val[CAMPO] === '') && pyRound(sol.estado[CAMPO] || 0) === 0) val[CAMPO] = 0; // meses sin error de la empresa
      datos = { ...datos, estado_val: val };
    }
    const [ok, det] = rev0(paso, datos, sol, banco, libroIds);
    if (paso === 'asiento' && sol.pares_empresa?.length && det.msgs?.length) {
      det.msgs = (det.msgs as string[]).map((m) => m.replace('a las notas crédito.', 'a las notas crédito más las correcciones de errores de la empresa.')
        .replace('a las notas débito.', 'a las notas débito más las correcciones de errores de la empresa.'));
    }
    return [ok, det];
  }

  A.solucion = solucion;
  A.revisarPaso = revisarPaso;

  // Al quedar bien el punteo, las líneas del libro con error de la empresa quedan como «ya conciliadas»: el mes siguiente
  // no aparecen como pendientes (la corrección quedó en el asiento de ajuste).
  app.afterRequest(async (c: Ctx, resp: Response) => {
    if (c.ruta !== '/api/conciliacion/revisar' || c.req.method !== 'POST' || resp.status >= 400) return;
    await intentar(async () => {
      const d: Row = (await intentar(() => c.json<Row>(), null)) || {};
      const r: Row = (await intentar(() => resp.clone().json(), null)) || {};
      if (d.paso !== 'punteo' || !r.ok) return;
      const e = await A.empresaActual(c);
      const bid = Math.trunc(Number(d.banco_id || 0)) || 0, p = d.periodo;
      const B = await A.baseConciliacion(bid, p);
      if (!B.x) return;
      const sol = await solucion(B.libro, B.ext, B.libroIni, B.x.saldo_inicial);
      const ids = ((sol.pares_empresa || []) as Row[]).map((pp) => pp.libro);
      if (ids.length) {
        B.datos.ok_libro_ref = [...new Set([...(B.datos.ok_libro_ref || []), ...ids])].sort((a, b) => a - b);
        await A.guardarDatos(c, e.id, bid, p, B.datos);
      }
    }, undefined);
  });
}

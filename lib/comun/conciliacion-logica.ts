/** Lógica de la conciliación bancaria (conciliacion_logica.py de Costos = a1_conciliacion.py de Activos). */
import { type Row } from '@/lib/server/db';
import { pyRound } from '@/lib/server/py';

const CUENTA_BANCOS = '111005 Bancos';

export const v = (x: unknown) => {
  const n = typeof x === 'number' ? x : x === null || x === undefined || x === '' || x === false ? 0 : Number(x);
  return Number.isFinite(n) ? n : 0;
};
const esErrorBanco = (f: Row) => /error/i.test(f.cta || '');
const suma = (xs: number[]) => xs.reduce((s, x) => s + x, 0);

function asientosAjuste(notas: Row[]) {
  const lineas: Row[] = [];
  let debBancos = 0, credBancos = 0, faltan = 0;
  for (const r of notas) {
    let cta = String(r.cta || '').trim();
    if (!cta) {
      faltan++;
      cta = '(falta la cuenta)';
    }
    if (v(r.deb) > 0) {
      lineas.push({ cuenta: cta, concepto: r.desc ?? '', debito: v(r.deb), credito: 0 });
      credBancos += v(r.deb);
    }
    if (v(r.cred) > 0) {
      lineas.push({ cuenta: cta, concepto: r.desc ?? '', debito: 0, credito: v(r.cred) });
      debBancos += v(r.cred);
    }
  }
  if (debBancos) lineas.unshift({ cuenta: CUENTA_BANCOS, concepto: 'Notas crédito del extracto', debito: debBancos, credito: 0 });
  if (credBancos) lineas.push({ cuenta: CUENTA_BANCOS, concepto: 'Notas débito del extracto', debito: 0, credito: credBancos });
  const totD = suma(lineas.map((l) => l.debito)), totC = suma(lineas.map((l) => l.credito));
  return { lineas, total_debito: totD, total_credito: totC, sumas_iguales: pyRound(totD) === pyRound(totC), faltan_cuentas: faltan };
}

export function calcular(t: Row) {
  const libro: Row[] = t.libro || [], ext: Row[] = t.ext || [];
  const saldoLibros = v(t.libroIni) + suma(libro.filter((r) => !r.prev).map((r) => v(r.deb) - v(r.cred)));
  const saldoExtracto = v(t.extIni) + suma(ext.map((r) => v(r.cred) - v(r.deb)));
  const transito = libro.filter((r) => !r.ok && v(r.deb) > 0);
  const pendientes = libro.filter((r) => !r.ok && v(r.cred) > 0);
  const extSin = ext.filter((r) => !r.ok && (v(r.deb) > 0 || v(r.cred) > 0));
  const errores = extSin.filter(esErrorBanco), notas = extSin.filter((r) => !esErrorBanco(r));
  const ajExt = saldoExtracto + suma(transito.map((r) => v(r.deb))) - suma(pendientes.map((r) => v(r.cred))) + suma(errores.map((r) => v(r.deb) - v(r.cred)));
  const ajLib = saldoLibros + suma(notas.map((r) => v(r.cred) - v(r.deb)));
  const punteo: Row = {
    entradas_libro: suma(libro.filter((r) => r.ok).map((r) => v(r.deb))),
    entradas_extracto: suma(ext.filter((r) => r.ok).map((r) => v(r.cred))),
    salidas_libro: suma(libro.filter((r) => r.ok).map((r) => v(r.cred))),
    salidas_extracto: suma(ext.filter((r) => r.ok).map((r) => v(r.deb))),
  };
  punteo.cuadra = pyRound(punteo.entradas_libro) === pyRound(punteo.entradas_extracto) && pyRound(punteo.salidas_libro) === pyRound(punteo.salidas_extracto);
  return {
    marcados: libro.filter((r) => r.ok).length + ext.filter((r) => r.ok).length,
    saldo_libros: pyRound(saldoLibros, 2), saldo_extracto: pyRound(saldoExtracto, 2),
    transito, pendientes, errores_banco: errores, notas,
    ajustado_extracto: pyRound(ajExt, 2), ajustado_libros: pyRound(ajLib, 2), diferencia: pyRound(ajExt - ajLib, 2),
    cuadra: pyRound(ajExt) === pyRound(ajLib), punteo, asientos: asientosAjuste(notas),
  };
}


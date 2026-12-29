/**
 * peps_practica.py (solo Activos II, 2026-12-07): si el nombre de la empresa de taller (ejercicio) dice «PEPS», cada
 * libro de esa práctica nace con la fórmula PEPS. Las demás prácticas siguen con promedio ponderado.
 */
import { db, intentar } from '@/lib/server/db';
import { pyDumps } from '@/lib/server/py';
import type { Activos } from './base';

export function instalarPepsPractica(A: Activos) {
  async function ponerPeps(lid: number, xid: number) {
    const x = await db.get('SELECT titulo FROM ejercicios WHERE id=?', xid);
    if (!x || !String(x.titulo || '').toUpperCase().includes('PEPS')) return;
    if (await db.get("SELECT 1 FROM kardex WHERE empresa_id=? AND tipo NOT IN ('SI') LIMIT 1", lid)) return; // ya tiene movimientos
    await db.run("UPDATE empresas SET metodo_inv='peps' WHERE id=?", lid);
    // saldos iniciales sin capas: una sola capa con lo que haya
    for (const p of await db.all('SELECT id, stock, valor, capas FROM productos WHERE empresa_id=? ORDER BY id', lid)) {
      if ((p.stock || 0) > 0 && ['[]', '', null].includes(p.capas ?? '[]')) await db.run('UPDATE productos SET capas=? WHERE id=?', pyDumps([[p.stock, p.valor || 0]]), p.id);
    }
  }
  const base = A.llenarPractica;
  A.llenarPractica = async (lid: number, xid: number, uid: number) => {
    await base(lid, xid, uid);
    if (xid) await intentar(() => ponerPeps(lid, xid), undefined);
  };
  A.ponerPepsPractica = ponerPeps;
}

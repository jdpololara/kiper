/**
 * aula_comun.instalar(globals(), TALLER) para Activos I y II: el Aula Contable común (lib/comun/aula.ts) con el
 * adaptador de Activos. En Activos I el ámbito es la ficha y cada práctica tiene su libro; en Activos II el ámbito
 * es 0 y se califica el libro del aprendiz.
 */
import { claveRes, instalarAula, type Actividad, type UsuarioAula } from '@/lib/comun/aula';
import { db, intentar, type Row } from '@/lib/server/db';
import { ctxActual } from '@/lib/server/taller-app';
import type { Activos } from './base';

export function rutasAula(A: Activos) {
  const A1 = A.taller === 'activos1';
  async function empezo(lid: number) {
    return intentar(async () => {
      if (A1) {
        const r = await db.get('SELECT COALESCE(tocado,0) t FROM empresas WHERE id=?', lid);
        return !!(r && r.t);
      }
      const r = await db.get("SELECT COUNT(*) n FROM documentos WHERE empresa_id=? AND estado='activo'", lid);
      return !!(r && Number(r.n));
    }, true);
  }
  const grupos = async (amb: number) => (A1
    ? await db.all('SELECT id, nombre FROM empresas WHERE grupo_id IS NULL AND ficha_id=? ORDER BY nombre, id', amb)
    : await db.all('SELECT id, nombre FROM empresas WHERE grupo_id IS NULL ORDER BY nombre, id')).map((r) => ({ ...r }));

  const r = instalarAula(A.app, {
    taller: A.taller,
    async usuario(c) {
      const u = await intentar(() => A.usuario(c), null);
      if (u) c.cache.set('u', u);
      return u as UsuarioAula | null;
    },
    esInstr: async (c, u) => !!u && u.role === 'instructor' && !A.corrigiendo(c),
    async ambito(c, u) {
      if (!A1) return 0;
      if (u.role === 'instructor' && !A.corrigiendo(c)) return Math.trunc(Number((await A.fichaActual(c)) || 1));
      const gr = u.empresa_id;
      return Math.trunc(Number(gr ? await A.fichaDeEmpresa(gr) : 1));
    },
    gruposDelAmbito: grupos,
    aprendicesDe: async (gr) => (await db.all("SELECT id, username, nombre FROM users WHERE empresa_id=? AND role='aprendiz' AND COALESCE(activo,1)=1 ORDER BY nombre, id", gr)).map((x) => ({ ...x })),
    async resultadosGrupo(gr, aps, acts, res) {
      const c = ctxActual() ?? null;
      const exs = await A.ejerciciosDe(c, gr.id, false);
      for (const ej of exs as Row[]) {
        const ref = `ej${ej.id}`;
        const cerr = !!ej.cerrada || (A1 && !ej.practica_activa);
        if (!acts.has(ref)) {
          acts.set(ref, { ref, titulo: ej.titulo, fecha: ej.hasta || '', publicado: Math.trunc(Number(ej.publicado || 0)), cerrada: +cerr,
            orden: (ej.orden || 0) * 100000 + ej.id, sin_clave: !(ej.clave_id || ej.clave_json) } as Actividad);
        }
      }
      const libroBase = new Map<number, number | null>();
      for (const a of aps) {
        for (const ej of exs as Row[]) {
          await intentar(async () => {
            let lp: number | null;
            if (A1) lp = await A.libroDe(gr.id, a.id, false, ej.id);
            else {
              if (!libroBase.has(a.id)) libroBase.set(a.id, await A.libroDe(gr.id, a.id, false));
              lp = libroBase.get(a.id)!;
            }
            if (!lp) return;
            const x = await A.comparar(c, ej, lp);
            if (x.total && !x.correctas && !(await empezo(lp))) return; // entró pero no ha hecho nada: sin nota (no un cero)
            if (x.total) res.set(claveRes(a.username, `ej${ej.id}`), [x.correctas, x.total, true]);
          }, undefined);
        }
      }
    },
    async ejerciciosParaTalleres(c, _u, instr, des, amb) {
      if (!instr) return [];
      return intentar(async () => {
        const ejs: Row[] = [];
        const vistos = new Set<number>();
        const gs = await grupos(amb);
        for (const gr of gs.length ? gs : [{ id: null }]) {
          for (const ej of await A.ejerciciosDe(c, gr.id, false)) {
            if (!vistos.has(ej.id)) {
              vistos.add(ej.id);
              ejs.push({ ref: `ej${ej.id}`, titulo: ej.titulo, desactivada: des.has(`ej${ej.id}`) });
            }
          }
        }
        return ejs;
      }, [] as Row[]);
    },
  });
  Object.assign(A, { aulaDesactivadas: r.desactivadas });
}

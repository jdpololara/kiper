/**
 * edicion_aprendiz.py: el aprendiz edita sus propios documentos (asiento y datos, o productos y valores) hasta un
 * máximo de veces por documento (3, o lo que fije el instructor en errores_aprendiz). Usa las mismas rutas del
 * instructor con un permiso que dura solo esa petición.
 */
import { db, intentar, type Row } from '@/lib/server/db';
import { abort, error, json, type Ctx } from '@/lib/server/taller-app';
import { ahora, type Activos } from './base';
import { llamar } from './util';

const MAX = 3;

export function rutasEdicionAprendiz(A: Activos) {
  const { app } = A;
  const origPuede = A.puedeCorregir;
  const origMarca = A.marcaCorreccion;

  /** El instructor fija el límite (errores_aprendiz); null = sin límite. Sin configurar: MAX. */
  const maxDe = async (uid: number): Promise<number | null> => (A.limiteEdicionesDe ? intentar(() => A.limiteEdicionesDe(uid), MAX) : MAX);
  async function usadas(did: number) {
    const r = await db.get('SELECT n FROM ediciones_aprendiz WHERE documento_id=?', did);
    return (r ? r.n : 0) || 0;
  }
  A.puedeCorregir = (c: Ctx) => !!c.cache.get('edit_apr') || origPuede(c);
  A.marcaCorreccion = async (c: Ctx, accion: string) => {
    const n = c.cache.get('edit_apr');
    if (n) {
      const u = A.yo(c);
      const acc = accion.startsWith('Corregido') ? 'Editado' : accion;
      const mx = await maxDe(u.id);
      return ` [${acc} por el aprendiz ${u.nombre || u.username} el ${ahora()} · edición ${n}${mx === null ? '' : ' de ' + mx}]`;
    }
    return origMarca(c, accion);
  };
  const esAprendiz = (c: Ctx, u: Row | null) => !!u && u.role !== 'instructor' && !A.corrigiendo(c);

  async function motivo(c: Ctx, d: Row, asiento: boolean) {
    if (d.estado !== 'activo') return 'El documento está anulado';
    const u = c.cache.get('u') as Row | undefined;
    const mx = u ? await maxDe(u.id) : MAX;
    if (mx !== null && (await usadas(d.id)) >= mx) {
      return mx
        ? `Ya usó ${mx === 1 ? 'la edición' : 'las ' + mx + ' ediciones'} de ${d.numero}. Si necesita otro cambio, pídaselo al instructor.`
        : `El instructor no permite editar documentos. Si ${d.numero} tiene un error, pídale que se lo corrija o se lo devuelva.`;
    }
    if (asiento && d.asiento_estado === 'pendiente') return 'Primero elabore el asiento de este documento (está pendiente).';
    return null;
  }

  for (const [ep, asiento] of [['api_editar_doc', true], ['corr_rehacer', false]] as [string, boolean][]) {
    app.reemplazar(ep, (orig) => async (c) => {
      const did = Number(c.params.did);
      const u = await A.usuario(c);
      if (!esAprendiz(c, u)) return orig(c);
      c.cache.set('u', u);
      // documento devuelto por el instructor «por corregir»: no cuenta como edición
      if (await intentar(async () => origPuede(c), false)) return orig(c);
      const e = await A.empresaActual(c);
      const d = await db.get('SELECT * FROM documentos WHERE id=? AND empresa_id=?', did, e.id);
      if (!d) abort(404, 'Documento no encontrado');
      const m = await motivo(c, d, asiento);
      if (m) return error(m, 403);
      const n = (await usadas(did)) + 1;
      c.cache.set('edit_apr', n);
      let resp: Response;
      try {
        resp = await llamar(orig, c);
      } finally {
        c.cache.delete('edit_apr');
      }
      if (resp.status < 400) await db.run('INSERT INTO ediciones_aprendiz(documento_id, n) VALUES(?, ?) ON CONFLICT(documento_id) DO UPDATE SET n=?', did, n, n);
      return resp;
    });
  }

  app.get('/api/documentos/<int:did>/ediciones', async (c) => {
    const u = await A.login(c);
    const did = Number(c.params.did);
    const e = await A.empresaActual(c);
    const d = await db.get('SELECT * FROM documentos WHERE id=? AND empresa_id=?', did, e.id);
    if (!d) abort(404);
    const n = await usadas(did);
    const mx = u.role !== 'instructor' ? await maxDe(u.id) : MAX;
    return json({ max: mx !== null ? mx : 999, sin_limite: mx === null, usadas: n, quedan: mx === null ? 999 : Math.max(0, mx - n), activo: d.estado === 'activo',
      asiento_pendiente: d.asiento_estado === 'pendiente', aprendiz: esAprendiz(c, u) });
  }, 'ediciones_aprendiz');
}

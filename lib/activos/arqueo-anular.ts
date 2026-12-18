/**
 * arqueo_anular.py (v1.67): el instructor anula un arqueo en cualquier estado (también un acta firmada o el acta
 * automática del cierre); si el turno quedó cerrado se devuelve el cierre (turno abierto, sin ajuste AC ni planilla)
 * y, si se pide, se crea un arqueo nuevo con el mismo cajero, supervisor, tipo e instrucciones. Al reabrir un turno
 * desde la corrección de caja, el acta automática de ese cierre se anula.
 */
import { db, intentar, type Row } from '@/lib/server/db';
import { pyDumps } from '@/lib/server/py';
import { abort, json, type Ctx } from '@/lib/server/taller-app';
import { ahora, json as jl, type Activos } from './base';
import { llamar } from './util';

/** str.capitalize() de Python: primera letra en mayúscula y el resto en minúscula. */
const capitalizar = (s: string) => (s ? s[0].toUpperCase() + s.slice(1).toLowerCase() : s);

export function rutasArqueoAnular(A: Activos) {
  const { app } = A;
  async function arqueo(aid: number) {
    const r = await db.get('SELECT * FROM pos_arqueos WHERE id=?', aid);
    if (!r) abort(404, 'Arqueo no encontrado');
    return { ...r } as Row;
  }
  const turno = async (tid: number) => {
    const r = await db.get('SELECT * FROM pos_turnos WHERE id=?', tid);
    return r ? ({ ...r } as Row) : null;
  };
  async function nota(c: Ctx, aid: number, texto: string) {
    const r = await db.get('SELECT notas FROM pos_arqueos WHERE id=?', aid);
    let L = r ? (jl(r.notas || '[]', []) as Row[]) : [];
    if (!Array.isArray(L)) L = [];
    const u = A.yo(c);
    L.push({ hora: ahora(), quien: u.nombre || u.username, rol: 'instructor', texto: texto.slice(0, 600), auto: true });
    await db.run('UPDATE pos_arqueos SET notas=? WHERE id=?', pyDumps(L), aid);
  }
  const ajusteId = (t: Row) => (((jl(t.resumen || '{}', null) as Row | null) || {}).ajuste || {}).id ?? null;
  async function info(a: Row) {
    const t = await turno(a.turno_id);
    let otro: number | null = null;
    if (t && t.estado === 'cerrado') {
      const o = await db.get("SELECT id FROM pos_turnos WHERE empresa_id=? AND usuario_id=? AND estado='abierto' AND id<>? ORDER BY id", t.empresa_id, t.usuario_id, t.id);
      otro = o ? o.id : null;
    }
    return { id: a.id, estado: a.estado, tipo: a.tipo, acta: a.acta_numero ?? null,
      turno: t && { id: t.id, estado: t.estado, cerrado: t.cerrado ?? null, real: t.real ?? null, diferencia: t.diferencia ?? null, ajuste: ajusteId(t) },
      otro_turno_abierto: otro, puede_reiniciar: a.tipo !== 'autocierre' && !!a.supervisor_id };
  }
  /** Turno cerrado → abierto otra vez; borra ajuste AC, planilla y anula las actas de cierre de ese turno. */
  async function devolverCierre(c: Ctx, t: Row, motivo: string, salvo: number | null = null) {
    const did = ajusteId(t);
    if (did && (await db.get('SELECT 1 FROM documentos WHERE id=? AND empresa_id=?', did, t.empresa_id))) {
      await db.run('DELETE FROM asientos WHERE documento_id=?', did);
      await db.run('DELETE FROM documentos WHERE id=?', did);
    }
    await db.run(`UPDATE pos_turnos SET estado='abierto', cerrado=NULL, esperado=NULL, "real"=NULL, diferencia=NULL, conteo=NULL,
      obs_cierre=NULL, resumen=NULL, cerrado_por=NULL WHERE id=?`, t.id);
    await db.run('DELETE FROM pos_conteos WHERE turno_id=?', t.id);
    for (const o of await db.all("SELECT id FROM pos_arqueos WHERE turno_id=? AND estado='cerrado' AND tipo IN ('cierre','autocierre') AND id<>? ORDER BY id", t.id, salvo || 0)) {
      await db.run("UPDATE pos_arqueos SET estado='anulado', motivo_anula=? WHERE id=?", motivo, o.id);
      await nota(c, o.id, 'Acta anulada: ' + motivo);
    }
    return did;
  }

  app.get('/api/arqueos/<int:aid>/anular_info', async (c) => {
    await A.instructor(c);
    return json(await info(await arqueo(Number(c.params.aid))));
  }, 'arq_anular_info');

  // reemplaza la vista original (solo dejaba anular arqueos sin firmar y no tocaba el turno)
  app.reemplazar('api_arq_anular', () => async (c) => {
    const u = await A.instructor(c);
    const aid = Number(c.params.aid);
    const a = await arqueo(aid);
    if (a.estado === 'anulado') abort(400, 'Este arqueo ya está anulado');
    const d = await c.json<Row>();
    const motivo = String(d.motivo || '').trim().slice(0, 500);
    const devolver = 'devolver_cierre' in d ? d.devolver_cierre : true;
    const reiniciar = ('reiniciar' in d ? d.reiniciar : true) && a.tipo !== 'autocierre' && !!a.supervisor_id;
    const t = await turno(a.turno_id);
    const hecho: string[] = [];
    if (devolver && t && t.estado === 'cerrado') {
      const otro = await db.get("SELECT id FROM pos_turnos WHERE empresa_id=? AND usuario_id=? AND estado='abierto' AND id<>? ORDER BY id", t.empresa_id, t.usuario_id, t.id);
      if (otro) abort(400, `El cajero ya abrió otro turno (N.° ${otro.id}). Ciérrelo o elimínelo antes de devolver este cierre, o quite la marca «Devolver también el cierre de caja».`);
      const did = await devolverCierre(c, t, 'se devolvió el cierre del turno al anular el arqueo ' + (a.acta_numero || 'N.° ' + aid), aid);
      hecho.push('el turno ' + t.id + ' volvió a quedar abierto' + (did ? ' y se borró el ajuste de caja' : ''));
    }
    await db.run("UPDATE pos_arqueos SET estado='anulado', motivo_anula=?, cerrado=COALESCE(cerrado, ?) WHERE id=?", motivo, ahora(), aid);
    await nota(c, aid, 'Anula el arqueo' + (motivo ? ': ' + motivo : '') + '. ' + (hecho.length ? capitalizar(hecho.join('; ')) + '. ' : '') + 'La caja vuelve a operar.');
    let nuevo: number | null = null;
    if (reiniciar) {
      nuevo = (await db.run(`INSERT INTO pos_arqueos(turno_id,libro_id,grupo_id,ficha_id,cajero_id,supervisor_id,asignado_por,tipo,estado,creado,instrucciones,notas)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?) RETURNING id`, a.turno_id, a.libro_id, a.grupo_id ?? null, a.ficha_id ?? null, a.cajero_id, a.supervisor_id, u.id, a.tipo, 'asignado', ahora(),
      a.instrucciones ?? null, '[]')).id;
      await nota(c, nuevo!, `Arqueo nuevo: el instructor anuló el arqueo N.° ${aid}` + (motivo ? ': ' + motivo : '') + '. Se empieza de nuevo.');
      hecho.push(`quedó designado un arqueo nuevo (N.° ${nuevo}) con el mismo supervisor`);
    }
    return { ok: true, nuevo, hecho };
  });

  // reabrir un turno desde la corrección de caja: anular también el acta automática de ese cierre
  app.reemplazar('corr_turno_reabrir', (orig) => async (c) => {
    const tid = Number(c.params.tid);
    const resp = await llamar(orig, c);
    if (resp.status === 200) {
      await intentar(async () => {
        const t = await turno(tid);
        if (t && t.estado === 'abierto') {
          for (const o of await db.all("SELECT id FROM pos_arqueos WHERE turno_id=? AND estado='cerrado' AND tipo IN ('cierre','autocierre') ORDER BY id", tid)) {
            await db.run("UPDATE pos_arqueos SET estado='anulado', motivo_anula=? WHERE id=?", 'el instructor reabrió el turno', o.id);
            await nota(c, o.id, 'Acta anulada: el instructor reabrió el turno.');
          }
        }
      }, undefined);
    }
    return resp;
  });
}

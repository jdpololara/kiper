/**
 * maestra.py (2026-12-07): empresa maestra del instructor. Por cada empresa de taller el instructor tiene UNA empresa
 * maestra aislada (su libro de esa práctica): entra siempre, desde cualquier Grupo Colaborativo; lo que deja ahí de
 * terceros, bancos, productos e inventario inicial es con lo que empiezan los aprendices, y sus movimientos son la
 * solución si la empresa de taller no tiene otra clave. (Las copias de una sola vez con maestra_copias.json ya se
 * aplicaron en producción: no se portan.)
 */
import { db, type Row } from '@/lib/server/db';
import { error, json, type Ctx } from '@/lib/server/taller-app';
import type { Activos } from './base';
import { llamar } from './util';

export function rutasMaestra(A: Activos) {
  const { app } = A;
  const err = (msg: string, code = 400) => error(msg, code);

  const libroMaestro = (xid: number, uid: number) => db.get(`SELECT e.id, e.grupo_id, (SELECT COUNT(*) FROM documentos d WHERE d.empresa_id=e.id) n
    FROM empresas e WHERE e.ejercicio_id=? AND e.dueno_id=? ORDER BY n DESC, e.id LIMIT 1`, xid, uid);

  async function grupoPara(c: Ctx, x: Row): Promise<number | null> {
    let gs: number[] = [];
    try {
      gs = (JSON.parse(x.grupos || '[]') as unknown[]).map((v) => {
        const n = typeof v === 'number' ? Math.trunc(v) : /^\s*[+-]?\d+\s*$/.test(String(v)) ? parseInt(String(v), 10) : NaN;
        if (Number.isNaN(n)) throw new Error('no es entero');
        return n;
      });
    } catch {
      gs = [];
    }
    for (const gid of gs) if (await db.get('SELECT 1 FROM empresas WHERE id=? AND grupo_id IS NULL', gid)) return gid;
    const eid = c.sesion.empresa_id;
    if (eid) {
      const r = await db.get('SELECT COALESCE(grupo_id, id) g FROM empresas WHERE id=?', eid);
      if (r) return r.g;
    }
    const r = (await db.get('SELECT id FROM empresas WHERE grupo_id IS NULL AND (ficha_id=? OR CAST(? AS integer) IS NULL) ORDER BY id LIMIT 1', x.ficha_id, x.ficha_id))
      || (await db.get('SELECT id FROM empresas WHERE grupo_id IS NULL ORDER BY id LIMIT 1'));
    return r ? r.id : null;
  }

  app.get('/api/maestras', async (c) => {
    const u = await A.instructor(c);
    const fichas = new Map((await db.all('SELECT id, nombre FROM fichas')).map((r) => [r.id, r.nombre]));
    const out: Row[] = [];
    for (const x of await db.all('SELECT * FROM ejercicios ORDER BY COALESCE(ficha_id,0), COALESCE(orden,0), id')) {
      const lb = await libroMaestro(x.id, u.id);
      const prods = lb ? Number((await db.get('SELECT COUNT(*) n FROM productos WHERE empresa_id=?', lb.id))!.n) : 0;
      const ter = lb ? Number((await db.get("SELECT COUNT(*) n FROM terceros WHERE empresa_id=? AND COALESCE(doc,'')!='222222222222'", lb.id))!.n) : 0;
      out.push({ id: x.id, titulo: x.titulo, ficha: fichas.get(x.ficha_id) ?? '', activa: !!x.publicado, hasta: x.hasta, abierta: !!x.practica_activa, tiene: !!lb,
        documentos: lb ? Number(lb.n) : 0, productos: prods, terceros: ter, es_clave: !!lb && x.clave_id === lb.id,
        otra_clave: !!x.clave_json || !!(x.clave_id && (!lb || x.clave_id !== lb.id)) });
    }
    return json({ maestras: out });
  }, 'maestras');

  app.post('/api/maestras/<int:xid>/entrar', async (c) => {
    const u = await A.instructor(c);
    const xid = Number(c.params.xid);
    const x = await db.get('SELECT * FROM ejercicios WHERE id=?', xid);
    if (!x) return err('Esa empresa de taller no existe', 404);
    const lb = await libroMaestro(xid, u.id);
    let grupo: number | null, lid: number;
    if (lb) [grupo, lid] = [lb.grupo_id, lb.id];
    else {
      grupo = await grupoPara(c, x);
      if (!grupo) return err('Primero cree un Grupo Colaborativo (empresa principal).');
      lid = (await A.libroDe(grupo, u.id, true, xid))!;
      await db.run('UPDATE empresas SET nombre=? WHERE id=?', x.titulo, lid);
    }
    delete c.sesion.practica_ver;
    delete c.sesion.corrige_uid;
    c.sesion.empresa_id = grupo;
    c.sesion.practica = xid;
    // si la empresa de taller no tiene otra clave, la maestra es la solución
    if (!x.clave_id && !x.clave_json) await db.run('UPDATE ejercicios SET clave_id=? WHERE id=?', lid, xid);
    return json({ ok: true, libro: lid });
  }, 'maestra_entrar');

  app.post('/api/maestras/<int:xid>/clave', async (c) => {
    const u = await A.instructor(c);
    const xid = Number(c.params.xid);
    const lb = await libroMaestro(xid, u.id);
    if (!lb) return err('Primero entre a la empresa maestra y registre la solución.');
    await db.run('UPDATE ejercicios SET clave_id=?, clave_json=NULL WHERE id=?', lb.id, xid);
    return json({ ok: true });
  }, 'maestra_clave');

  app.reemplazar('index', (orig) => async (c) => {
    const r = await llamar(orig, c);
    const html = await r.text();
    return new Response(html.replace('</body>', `<script src="maestra/maestra.js?v=${A.VERSION}"></script>\n</body>`), { status: r.status, headers: r.headers });
  });
}

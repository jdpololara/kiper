/**
 * Aula Contable común a los 3 talleres (aula_comun.py): notas automáticas por ejercicio, talleres y guías,
 * entregas de los aprendices y vocabulario (SENA u otra institución). Todo vive en el schema `aula` y los
 * archivos en el bucket `aula`. Lo que cambia entre talleres (quiénes son los grupos, cómo se califica un
 * ejercicio) lo pone cada taller con un Adaptador; Costos lo instala en lib/costos/aula.ts.
 */
import { archivoGrande } from '@/lib/server/subidas';
import { randomBytes } from 'node:crypto';
import { guardarArchivo, leerArchivo } from '@/lib/server/archivos';
import { db, type Row } from '@/lib/server/db';
import { escribirExcel, Flotante, type Celda } from '@/lib/server/excel';
import { ahora as ahoraMin } from '@/lib/server/http';
import { pyBool, pyDumpsAscii, pyFloat, pyG, pyLoads, pyRound, pyStr } from '@/lib/server/py';
import { error, json, type Ctx, type TallerApp } from '@/lib/server/taller-app';
import { escribirZip } from '@/lib/server/zip';

export const MAX_ARCHIVO = 10 * 1024 * 1024;
const BUCKET = 'aula';
const EXT_OK = new Set(['pdf', 'doc', 'docx', 'xls', 'xlsx', 'xlsm', 'ppt', 'pptx', 'csv', 'txt', 'png', 'jpg', 'jpeg', 'gif', 'webp', 'zip', 'odt', 'ods', 'odp']);
const TIPOS: Record<string, string> = {
  pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
  txt: 'text/plain; charset=utf-8', csv: 'text/csv; charset=utf-8',
};
export const NOMBRES_TALLER: Record<string, string> = { costos: 'Costos II', activos1: 'Activos I', activos2: 'Activos II' };

const VOCAB_SENA: Record<string, string> = {
  instructor: 'instructor', instructores: 'instructores', aprendiz: 'aprendiz', aprendices: 'aprendices',
  ficha: 'ficha', fichas: 'fichas', ambiente: 'ambiente de formación', competencia: 'competencia',
  grupo_colab: 'Grupo Colaborativo', grupos_colab: 'Grupos Colaborativos', institucion: 'SENA',
};
const VOCAB_OTRA: Record<string, string> = {
  instructor: 'docente', instructores: 'docentes', aprendiz: 'estudiante', aprendices: 'estudiantes',
  ficha: 'grupo', fichas: 'grupos', ambiente: 'aula', competencia: 'asignatura',
  grupo_colab: 'equipo de trabajo', grupos_colab: 'equipos de trabajo', institucion: '',
};

/** Hora de Colombia con segundos: "2026-12-13 20:49:05". */
export const ahora = () => ahoraMin(true);

export type UsuarioAula = Row & { id: number; username: string; nombre: string; role: string };
export type Actividad = Row & { ref: string; titulo: string; fecha: string; publicado: number; cerrada: number; orden: number };
/** (username, ref) → [correctas, total, empezó] */
export type Resultados = Map<string, [number, number, boolean]>;
export const claveRes = (us: string, ref: string) => `${us}\u0000${ref}`;

export interface Adaptador {
  taller: 'costos' | 'activos1' | 'activos2';
  usuario(c: Ctx): Promise<UsuarioAula | null>;
  esInstr(c: Ctx, u: UsuarioAula | null): Promise<boolean>;
  ambito(c: Ctx, u: UsuarioAula): Promise<number>;
  gruposDelAmbito(amb: number): Promise<Row[]>;
  aprendicesDe(grupoId: number): Promise<Row[]>;
  /** Actividades automáticas (ejercicios) de un grupo y lo que cuadró cada aprendiz. */
  resultadosGrupo(gr: Row, aps: Row[], acts: Map<string, Actividad>, res: Resultados): Promise<void>;
  /** Lista de ejercicios para asociar un taller a una práctica (pantalla «Talleres»). */
  ejerciciosParaTalleres(c: Ctx, u: UsuarioAula, instr: boolean, des: Map<string, string>, amb: number): Promise<Row[]>;
}

/** Content-Disposition como send_file(download_name=…) de Flask (nombre en UTF-8 si hace falta). */
export function disposicion(nombre: string, adjunto: boolean) {
  const tipo = adjunto ? 'attachment' : 'inline';
  if (/^[\x20-\x7e]*$/.test(nombre)) return `${tipo}; filename="${nombre.replace(/["\\]/g, '')}"`;
  const ascii = nombre.normalize('NFKD').replace(/[^\x20-\x7e]/g, '').replace(/["\\]/g, '');
  return `${tipo}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(nombre)}`;
}

export function instalarAula(app: TallerApp, A: Adaptador) {
  const taller = A.taller;

  // ------------------------------------------------------------------ configuración y actividades
  async function cfg(amb: number): Promise<Row> {
    const d: Row = { escala: 5.0, aprobado_desde: 3.5, ver: 'ambos', modo: 'promedio', decimales: 1, peso_conceptos: 30 };
    for (const r of await db.all('SELECT clave, valor FROM aula.config WHERE taller=? AND ambito=?', taller, amb)) {
      try {
        d[r.clave] = JSON.parse(r.valor);
      } catch {
        d[r.clave] = r.valor;
      }
    }
    return d;
  }

  /** Prácticas que el instructor desactivó (no salen en Notas, ni en el Excel, ni en lo pendiente del aprendiz). */
  async function desactivadas(amb: number) {
    return new Map((await db.all('SELECT ref, titulo FROM aula.practica_estado WHERE taller=? AND ambito=? AND activa=0 ORDER BY ref', taller, amb))
      .map((r) => [r.ref as string, (r.titulo || r.ref) as string]));
  }

  async function vocab() {
    const r = await db.get("SELECT valor FROM aula.config WHERE taller='*' AND ambito=0 AND clave='vocabulario'");
    const v: Row = r ? pyLoads<Row>(r.valor, {}) || {} : {};
    const base = { ...VOCAB_SENA };
    for (const [k, x] of Object.entries(v.terminos || {})) if (typeof x === 'string' && x.trim()) base[k] = x;
    return { preset: v.preset || 'sena', terminos: base };
  }

  async function ejerciciosYResultados(amb: number, soloUser?: string) {
    const acts = new Map<string, Actividad>();
    const res: Resultados = new Map();
    const grupos: [Row, Row[]][] = [];
    for (const gr of await A.gruposDelAmbito(amb)) {
      let aps = await A.aprendicesDe(gr.id);
      if (soloUser) {
        aps = aps.filter((a) => a.username === soloUser);
        if (!aps.length) continue;
      }
      grupos.push([gr, aps]);
      await A.resultadosGrupo(gr, aps, acts, res);
    }
    const lista = [...acts.values()].sort((a, b) => {
      const fa = a.fecha || '9999', fb = b.fecha || '9999';
      return fa < fb ? -1 : fa > fb ? 1 : a.orden - b.orden;
    });
    return { grupos, acts: lista, res };
  }

  async function calcular(amb: number, soloUser?: string) {
    const C = await cfg(amb);
    const { grupos, acts: todas, res } = await ejerciciosYResultados(amb, soloUser);
    const des = await desactivadas(amb);
    const fuera = todas.filter((a) => des.has(a.ref)).map((a) => ({ ref: a.ref, titulo: a.titulo }));
    let acts: Row[] = todas.filter((a) => !des.has(a.ref));
    // talleres con entregas = actividades calificadas a mano; si el taller es de una práctica, sus conceptos
    // se mezclan dentro de la nota de esa práctica (2026-12-06)
    const pos = new Map(acts.map((a, i) => [a.ref, i]));
    const extra: [number, Row][] = [];
    for (const t of await db.all('SELECT * FROM aula.talleres WHERE taller=? AND ambito=? AND recibe_entregas=1 AND borrado=0 ORDER BY id', taller, amb)) {
      if (des.has(t.ejercicio_ref) || des.has(`t${t.id}`)) continue;
      const x = { ref: `t${t.id}`, titulo: t.titulo, fecha: (t.fecha_limite || '').slice(0, 10), publicado: t.publicado, cerrada: 0, orden: 10 ** 9 + t.id, entrega: true };
      const pr = t.ejercicio_ref;
      if (pr && pos.has(pr)) {
        const p = acts[pos.get(pr)!];
        p.con_conceptos = true;
        p.conceptos_ref = x.ref;
        p.conceptos_taller = t.id;
      } else extra.push([10 ** 6 + t.id, x]);
    }
    acts = [...acts.map((a, i) => [i, a] as [number, Row]), ...extra].sort((a, b) => a[0] - b[0]).map((z) => z[1]);
    const man = new Map((await db.all('SELECT * FROM aula.notas_manual WHERE taller=? AND ambito=?', taller, amb)).map((r) => [claveRes(r.username, r.ref), { ...r }]));
    const acfg = new Map((await db.all('SELECT * FROM aula.actividad_cfg WHERE taller=? AND ambito=?', taller, amb)).map((r) => [r.ref as string, r]));
    const entregados = new Set((await db.all(
      'SELECT DISTINCT e.taller_id, e.username FROM aula.entregas e JOIN aula.talleres t ON t.id=e.taller_id WHERE t.taller=? AND t.ambito=? AND e.borrado=0', taller, amb,
    )).map((r) => `${r.taller_id}\u0000${r.username}`));
    const esc = pyFloat(C.escala || 5), desde = pyFloat(C.aprobado_desde || 0);
    for (const a of acts) {
      const k = acfg.get(a.ref) || {};
      a.peso = k.peso !== null && k.peso !== undefined ? Number(k.peso) : 1.0;
      a.incluir = k.incluir !== null && k.incluir !== undefined ? Number(k.incluir) : 1;
    }
    const filas = [];
    for (const [gr, aps] of grupos) {
      for (const ap of aps) {
        const notas: Row = {};
        let suma = 0, pesos = 0;
        for (const a of acts) {
          const ref = a.ref;
          const m = man.get(claveRes(ap.username, ref));
          const r = res.get(claveRes(ap.username, ref));
          const auto = r && r[1] ? pyRound((r[0] / r[1]) * esc, 2) : null;
          let n = m && m.nota !== null ? m.nota : auto;
          const x: Row = { nota: n, auto, manual: !!(m && m.nota !== null), comentario: (m || {}).comentario || '', puntos: r ? `${r[0]}/${r[1]}` : '' };
          if (a.entrega) x.entregado = entregados.has(`${ref.slice(1)}\u0000${ap.username}`);
          if (a.conceptos_ref) {
            const mc = man.get(claveRes(ap.username, a.conceptos_ref));
            const nc = mc && mc.nota !== null ? mc.nota : null;
            x.sistema = n;
            x.conceptos = nc;
            x.conceptos_entregado = entregados.has(`${a.conceptos_taller}\u0000${ap.username}`);
            if (nc !== null) {
              const w = Math.min(Math.max(pyFloat(C.peso_conceptos ?? 30) || 0, 0), 100) / 100;
              n = n === null ? nc : pyRound(n * (1 - w) + nc * w, 2);
              x.nota = n;
            }
          }
          notas[ref] = x;
          if (n !== null && a.incluir && a.publicado) {
            const p = C.modo === 'pesos' ? a.peso : 1.0;
            suma += n * p;
            pesos += p;
          }
        }
        const fin = pesos ? pyRound(suma / pesos, 2) : null;
        filas.push({
          username: ap.username, nombre: ap.nombre || ap.username, uid: ap.id, grupo: gr.nombre, grupo_id: gr.id, notas, final: fin,
          aprobado: fin === null ? null : fin >= desde - 1e-9,
        });
      }
    }
    return { config: C, actividades: acts, filas, taller, nombre_taller: NOMBRES_TALLER[taller], ambito: amb, desactivadas: fuera };
  }

  const instr = async (c: Ctx) => {
    const u = await A.usuario(c);
    return (await A.esInstr(c, u)) ? u : null;
  };

  // ------------------------------------------------------------------ estado y notas
  app.get('/api/aula/estado', async (c) => {
    const u = await A.usuario(c);
    if (!u) return { usuario: null };
    const amb = await A.ambito(c, u);
    const esI = await A.esInstr(c, u);
    const out: Row = { taller, nombre_taller: NOMBRES_TALLER[taller], instructor: esI, vocabulario: await vocab(), config: await cfg(amb), ambito: amb };
    let ts = await db.all(`SELECT t.id, t.titulo, t.ejercicio_ref, t.mostrar_al_entrar, t.recibe_entregas, t.fecha_limite, t.archivo_id,
      (SELECT 1 FROM aula.vistos v WHERE v.taller_id=t.id AND v.username=?) visto FROM aula.talleres t
      WHERE t.taller=? AND t.ambito=? AND t.publicado=1 AND t.borrado=0 ORDER BY t.orden, t.id`, u.username, taller, amb);
    const des = await desactivadas(amb);
    ts = ts.filter((t) => !des.has(t.ejercicio_ref) && !des.has(`t${t.id}`));
    out.desactivadas = [...des.keys()].sort();
    if (esI) {
      out.talleres = ts.length;
      out.entregas_nuevas = Number((await db.get(`SELECT COUNT(DISTINCT e.taller_id::text || '/' || e.username) n FROM aula.entregas e JOIN aula.talleres t ON t.id=e.taller_id
        LEFT JOIN aula.notas_manual n ON n.taller=t.taller AND n.ambito=t.ambito AND n.ref='t'||t.id::text AND n.username=e.username
        WHERE t.taller=? AND t.ambito=? AND e.borrado=0 AND t.borrado=0 AND n.nota IS NULL`, taller, amb))!.n);
    } else {
      const ent = new Set((await db.all('SELECT DISTINCT taller_id FROM aula.entregas WHERE username=? AND borrado=0', u.username)).map((r) => r.taller_id));
      out.por_ver = ts.filter((t) => t.mostrar_al_entrar && !t.visto).map((t) => ({ id: t.id, titulo: t.titulo, ejercicio_ref: t.ejercicio_ref }));
      out.por_entregar = ts.filter((t) => t.recibe_entregas && !ent.has(t.id)).length;
      out.practica_talleres = Object.fromEntries(ts.filter((t) => t.ejercicio_ref).map((t) => [t.ejercicio_ref, t.id]));
    }
    return out;
  }, 'aula_estado');

  app.get('/api/aula/notas', async (c) => {
    const u = await A.usuario(c);
    if (!u) return error('Inicie sesión', 401);
    const amb = await A.ambito(c, u);
    if (await A.esInstr(c, u)) return json(await calcular(amb));
    const r = await calcular(amb, u.username);
    const C = r.config;
    const acts = r.actividades.filter((a) => a.publicado);
    const fila: Row | null = r.filas[0] ?? null;
    if (fila && C.ver === 'resultado') {
      for (const x of Object.values(fila.notas) as Row[]) {
        x.nota = x.nota === null ? null : x.nota >= pyFloat(C.aprobado_desde) - 1e-9 ? 1 : 0;
        x.solo_resultado = true;
      }
      fila.final = fila.final === null ? null : fila.aprobado ? 1 : 0;
    }
    return { config: C, actividades: acts, fila, nombre_taller: r.nombre_taller };
  }, 'aula_notas');

  const guardarConfig = (amb: number, k: string, v: unknown) => db.run(
    'INSERT INTO aula.config VALUES(?,?,?,?) ON CONFLICT (taller, ambito, clave) DO UPDATE SET valor=excluded.valor', taller, amb, k, pyDumpsAscii(v));

  app.post('/api/aula/notas/config', async (c) => {
    const u = await instr(c);
    if (!u) return error('Solo el instructor', 403);
    const d = await c.json<Row>();
    const amb = await A.ambito(c, u);
    for (const k of ['escala', 'aprobado_desde', 'ver', 'modo', 'peso_conceptos']) {
      if (!(k in d)) continue;
      let v = d[k];
      if (k === 'escala' || k === 'aprobado_desde' || k === 'peso_conceptos') {
        v = pyFloat(pyStr(v).replace(/,/g, '.'));
        if (Number.isNaN(v)) return error('Escriba un número');
      }
      await guardarConfig(amb, k, v);
    }
    const C = await cfg(amb);
    if (!(0 < pyFloat(C.aprobado_desde) && pyFloat(C.aprobado_desde) <= pyFloat(C.escala))) return error('La nota para aprobar debe estar entre 0 y la escala');
    return { ok: true };
  }, 'aula_notas_config');

  app.post('/api/aula/notas/actividad', async (c) => {
    const u = await instr(c);
    if (!u) return error('Solo el instructor', 403);
    const d = await c.json<Row>();
    const amb = await A.ambito(c, u), ref = pyStr(d.ref || '');
    const r = await db.get('SELECT * FROM aula.actividad_cfg WHERE taller=? AND ambito=? AND ref=?', taller, amb, ref);
    const pesoTxt = pyStr('peso' in d ? d.peso : r ? r.peso : 1).replace(/,/g, '.');
    const peso = pesoTxt ? pyFloat(pesoTxt) : 1;
    const inc = pyBool('incluir' in d ? d.incluir : r ? r.incluir : 1) ? 1 : 0;
    await db.run('INSERT INTO aula.actividad_cfg VALUES(?,?,?,?,?) ON CONFLICT (taller, ambito, ref) DO UPDATE SET peso=excluded.peso, incluir=excluded.incluir',
      taller, amb, ref, peso, inc);
    return { ok: true };
  }, 'aula_notas_actividad');

  app.post('/api/aula/practicas/estado', async (c) => {
    const u = await instr(c);
    if (!u) return error('Solo el instructor', 403);
    const d = await c.json<Row>();
    const ref = pyStr(d.ref || '').trim().slice(0, 60);
    if (!/^(ej\d+|t\d+|c_[\p{L}\p{N}_-]+)$/u.test(ref)) return error('Práctica no válida');
    const activa = d.activa ? 1 : 0;
    await db.run('INSERT INTO aula.practica_estado VALUES(?,?,?,?,?,?,?) ON CONFLICT (taller, ambito, ref) DO UPDATE SET ' +
      'activa=excluded.activa, titulo=excluded.titulo, por=excluded.por, fecha=excluded.fecha',
      taller, await A.ambito(c, u), ref, activa, pyStr(d.titulo || '').slice(0, 200), u.username, ahora());
    return { ok: true, activa };
  }, 'aula_practica_estado');

  app.post('/api/aula/notas/manual', async (c) => {
    const u = await instr(c);
    if (!u) return error('Solo el instructor', 403);
    const d = await c.json<Row>();
    const amb = await A.ambito(c, u), ref = pyStr(d.ref || ''), us = pyStr(d.username || '').toLowerCase();
    if (!ref || !us) return error('Falta la actividad o el aprendiz');
    const C = await cfg(amb);
    let nota: number | null = null;
    if (d.nota !== '' && d.nota !== null && d.nota !== undefined) {
      nota = pyFloat(pyStr(d.nota).replace(/,/g, '.'));
      if (Number.isNaN(nota)) return error('Escriba un número');
      if (!(nota >= 0 && nota <= pyFloat(C.escala))) return error(`La nota va de 0 a ${pyG(pyFloat(C.escala))}`);
    }
    const com = pyStr(d.comentario || '').trim().slice(0, 1000);
    if (nota === null && !com) {
      await db.run('DELETE FROM aula.notas_manual WHERE taller=? AND ambito=? AND ref=? AND username=?', taller, amb, ref, us);
    } else {
      await db.run('INSERT INTO aula.notas_manual VALUES(?,?,?,?,?,?,?,?) ON CONFLICT (taller, ambito, ref, username) DO UPDATE SET ' +
        'nota=excluded.nota, comentario=excluded.comentario, por=excluded.por, fecha=excluded.fecha', taller, amb, ref, us, nota, com, u.username, ahora());
    }
    return { ok: true };
  }, 'aula_notas_manual');

  app.get('/api/aula/notas.xlsx', async (c) => {
    const u = await instr(c);
    if (!u) return error('Solo el instructor', 403);
    const r = await calcular(await A.ambito(c, u));
    const C = r.config, acts = r.actividades.filter((a) => a.publicado);
    const num = (v: number | null) => (v === null || v === undefined ? null : new Flotante(v));
    const filas: Celda[][] = [['#Aprendiz', 'Usuario', 'Grupo Colaborativo', ...acts.map((a) => a.titulo), 'Nota del taller', 'Resultado']];
    for (const f of r.filas) {
      filas.push([f.nombre, f.username, f.grupo, ...acts.map((a) => num(f.notas[a.ref].nota)), num(f.final),
        f.aprobado === null ? '' : f.aprobado ? 'Aprobado' : 'No aprobado']);
    }
    filas.push([], [`Escala 0 a ${pyG(pyFloat(C.escala))}. Aprobado desde ${pyG(pyFloat(C.aprobado_desde))}.`]);
    const datos = escribirExcel([['Notas', filas, [28, 14, 22, ...Array(acts.length).fill(16), 14, 14]]]);
    return new Response(new Uint8Array(datos), {
      headers: { 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': `attachment; filename=Notas_${taller}.xlsx` },
    });
  }, 'aula_notas_xlsx');

  // ------------------------------------------------------------------ archivos
  class ErrorArchivo extends Error {}

  async function guardarArchivoAula(f: File, u: UsuarioAula) {
    const nombre = (f.name || 'archivo').split(/[\\/]/).pop()!.trim() || 'archivo';
    const ext = nombre.includes('.') ? nombre.split('.').pop()!.toLowerCase() : '';
    if (!EXT_OK.has(ext)) throw new ErrorArchivo(`Ese tipo de archivo (.${ext || '?'}) no se puede subir. Use PDF, Word, Excel, PowerPoint, imagen o ZIP.`);
    if (f.size > MAX_ARCHIVO) throw new ErrorArchivo('El archivo pesa más de 10 MB. Redúzcalo o divídalo.');
    const data = new Uint8Array(await f.arrayBuffer());
    if (!data.length) throw new ErrorArchivo('El archivo está vacío');
    const tok = randomBytes(12).toString('hex');
    const ruta = `${tok}.${ext}`;
    await guardarArchivo(BUCKET, ruta, data);
    const r = await db.run('INSERT INTO aula.archivos(token,nombre,ruta,ext,tamano,subido_por,fecha) VALUES(?,?,?,?,?,?,?) RETURNING id',
      tok, nombre.slice(0, 180), ruta, ext, data.length, u.username, ahora());
    return r.id;
  }

  async function puedeVerArchivo(c: Ctx, u: UsuarioAula, aid: number) {
    if (await A.esInstr(c, u)) return true;
    return !!((await db.get('SELECT 1 FROM aula.talleres WHERE archivo_id=? AND publicado=1 AND borrado=0 AND taller=?', aid, taller)) ||
      (await db.get('SELECT 1 FROM aula.entregas WHERE archivo_id=? AND username=?', aid, u.username)));
  }

  app.get('/api/aula/archivo/<int:aid>', async (c) => {
    const u = await A.usuario(c);
    if (!u) return error('Inicie sesión', 401);
    const aid = Number(c.params.aid);
    if (!(await puedeVerArchivo(c, u, aid))) return error('No puede ver ese archivo', 403);
    const a = await db.get('SELECT * FROM aula.archivos WHERE id=?', aid);
    const datos = a ? await leerArchivo(BUCKET, a.ruta) : null;
    if (!a || !datos) return error('El archivo ya no existe', 404);
    const ver = c.args.get('ver') === '1' && a.ext in TIPOS;
    const grande = await archivoGrande(BUCKET, a.ruta, datos.length, ver ? undefined : a.nombre);
    if (grande) return grande;
    return new Response(datos as BodyInit, {
      headers: { 'Content-Type': TIPOS[a.ext] || 'application/octet-stream', 'Content-Disposition': disposicion(a.nombre, !ver), 'Cache-Control': 'no-cache' },
    });
  }, 'aula_archivo');

  // ------------------------------------------------------------------ talleres y guías
  async function tallerJson(t: Row, u: UsuarioAula, esI: boolean) {
    const a = t.archivo_id ? await db.get('SELECT id, nombre, ext, tamano FROM aula.archivos WHERE id=?', t.archivo_id) : null;
    const x: Row = Object.fromEntries(['id', 'titulo', 'descripcion', 'ejercicio_ref', 'recibe_entregas', 'fecha_limite', 'mostrar_al_entrar', 'publicado', 'creado'].map((k) => [k, t[k]]));
    x.archivo = a ? { ...a } : null;
    x.vencido = !!(t.fecha_limite && t.fecha_limite < ahora().slice(0, 16).replace(' ', 'T'));
    if (esI) {
      x.vistos = Number((await db.get('SELECT COUNT(*) n FROM aula.vistos WHERE taller_id=?', t.id))!.n);
      x.entregas = Number((await db.get('SELECT COUNT(DISTINCT username) n FROM aula.entregas WHERE taller_id=? AND borrado=0', t.id))!.n);
    } else {
      x.visto = !!(await db.get('SELECT 1 FROM aula.vistos WHERE taller_id=? AND username=?', t.id, u.username));
      x.mis_archivos = await db.all(`SELECT e.id, e.fecha, a.id archivo_id, a.nombre, a.tamano FROM aula.entregas e JOIN aula.archivos a ON a.id=e.archivo_id
        WHERE e.taller_id=? AND e.username=? AND e.borrado=0 ORDER BY e.id`, t.id, u.username);
      const n = await db.get('SELECT nota, comentario FROM aula.notas_manual WHERE taller=? AND ambito=? AND ref=? AND username=?', taller, t.ambito, `t${t.id}`, u.username);
      const en = await db.get('SELECT * FROM aula.entrega_nota WHERE taller_id=? AND username=?', t.id, u.username);
      x.calificado = n ? { ...n } : null;
      x.comentario_ap = en ? en.comentario_ap : '';
    }
    return x;
  }

  app.get('/api/aula/talleres', async (c) => {
    const u = await A.usuario(c);
    if (!u) return error('Inicie sesión', 401);
    const esI = await A.esInstr(c, u), amb = await A.ambito(c, u);
    const des = await desactivadas(amb);
    const filas = await db.all('SELECT * FROM aula.talleres WHERE taller=? AND ambito=? AND borrado=0' + (esI ? '' : ' AND publicado=1') + ' ORDER BY orden, id DESC', taller, amb);
    const out = [];
    for (const t of filas) if (esI || (!des.has(t.ejercicio_ref) && !des.has(`t${t.id}`))) out.push(await tallerJson(t, u, esI));
    for (const x of out) x.desactivada = des.has(x.ejercicio_ref);
    const ejs = await A.ejerciciosParaTalleres(c, u, esI, des, amb);
    return { talleres: out, ejercicios: ejs, instructor: esI };
  }, 'aula_talleres');

  const siNo = (v: FormDataEntryValue | null) => (v === '1' || v === 'true' || v === 'on' ? 1 : 0);
  const campo = (f: FormData, k: string) => {
    const v = f.get(k);
    return typeof v === 'string' ? v : '';
  };

  app.post('/api/aula/talleres', async (c) => {
    const u = await instr(c);
    if (!u) return error('Solo el instructor', 403);
    const f = await c.form();
    const titulo = campo(f, 'titulo').trim();
    if (!titulo) return error('Escriba el nombre del taller');
    const amb = await A.ambito(c, u);
    let aid: number | null = null;
    const arch = f.get('archivo');
    if (arch instanceof File && arch.name) {
      try {
        aid = await guardarArchivoAula(arch, u);
      } catch (e) {
        if (e instanceof ErrorArchivo) return error(e.message);
        throw e;
      }
    }
    let tid = Number(campo(f, 'id') || 0) || 0;
    const vals: Row = {
      titulo: titulo.slice(0, 200), descripcion: campo(f, 'descripcion').trim().slice(0, 5000), ejercicio_ref: campo(f, 'ejercicio_ref').trim() || null,
      recibe_entregas: siNo(f.get('recibe_entregas')), fecha_limite: campo(f, 'fecha_limite').trim() || null,
      mostrar_al_entrar: siNo(f.get('mostrar_al_entrar')), publicado: siNo(f.get('publicado')),
    };
    if (tid) {
      if (!(await db.get('SELECT 1 FROM aula.talleres WHERE id=? AND taller=?', tid, taller))) return error('Taller no encontrado', 404);
      if (aid) vals.archivo_id = aid;
      if (campo(f, 'quitar_archivo') === '1' && !aid) vals.archivo_id = null;
      await db.run('UPDATE aula.talleres SET ' + Object.keys(vals).map((k) => `${k}=?`).join(',') + ' WHERE id=?', ...Object.values(vals), tid);
      if (campo(f, 'volver_a_mostrar') === '1') await db.run('DELETE FROM aula.vistos WHERE taller_id=?', tid);
    } else if (vals.ejercicio_ref && (await db.get('SELECT 1 FROM aula.talleres WHERE taller=? AND ambito=? AND ejercicio_ref=? AND borrado=0', taller, amb, vals.ejercicio_ref))) {
      return error('Esa práctica ya tiene su taller: use «Cambiar el taller»');
    } else {
      tid = (await db.run(`INSERT INTO aula.talleres(taller,ambito,titulo,descripcion,archivo_id,ejercicio_ref,recibe_entregas,fecha_limite,mostrar_al_entrar,publicado,creado)
        VALUES(?,?,?,?,?,?,?,?,?,?,?) RETURNING id`, taller, amb, vals.titulo, vals.descripcion, aid, vals.ejercicio_ref, vals.recibe_entregas,
      vals.fecha_limite, vals.mostrar_al_entrar, vals.publicado, ahora())).id;
    }
    return { ok: true, id: tid };
  }, 'aula_taller_guardar');

  app.post('/api/aula/talleres/<int:tid>/borrar', async (c) => {
    if (!(await instr(c))) return error('Solo el instructor', 403);
    await db.run('UPDATE aula.talleres SET borrado=1, publicado=0 WHERE id=? AND taller=?', Number(c.params.tid), taller);
    return { ok: true };
  }, 'aula_taller_borrar');

  app.post('/api/aula/talleres/<int:tid>/visto', async (c) => {
    const u = await A.usuario(c);
    if (!u) return error('Inicie sesión', 401);
    await db.run('INSERT INTO aula.vistos VALUES(?,?,?) ON CONFLICT DO NOTHING', Number(c.params.tid), u.username, ahora());
    return { ok: true };
  }, 'aula_taller_visto');

  // ------------------------------------------------------------------ entregas
  async function tallerAbierto(c: Ctx, tid: number, u: UsuarioAula): Promise<[Row | null, string | null]> {
    const t = await db.get('SELECT * FROM aula.talleres WHERE id=? AND taller=? AND borrado=0 AND publicado=1', tid, taller);
    if (!t || !t.recibe_entregas || t.ambito !== (await A.ambito(c, u))) return [null, 'Este taller no recibe entregas'];
    const n = await db.get('SELECT nota FROM aula.notas_manual WHERE taller=? AND ambito=? AND ref=? AND username=?', taller, t.ambito, `t${tid}`, u.username);
    const en = await db.get('SELECT devuelto FROM aula.entrega_nota WHERE taller_id=? AND username=?', tid, u.username);
    if (n && n.nota !== null && !(en && en.devuelto)) return [null, 'El instructor ya calificó su entrega. Si necesita cambiarla, pídale que se la devuelva.'];
    return [t, null];
  }

  app.post('/api/aula/entregas/<int:tid>', async (c) => {
    const u = await A.usuario(c);
    if (!u || (await A.esInstr(c, u))) return error('Solo el aprendiz entrega', 403);
    const tid = Number(c.params.tid);
    const [t, m] = await tallerAbierto(c, tid, u);
    if (!t) return error(m!);
    const form = await c.form();
    const fs = form.getAll('archivo').filter((f): f is File => f instanceof File && !!f.name);
    const com = campo(form, 'comentario').trim().slice(0, 2000);
    if (!fs.length && !com) return error('Escoja el archivo que va a entregar');
    const ids: number[] = [];
    try {
      for (const f of fs) ids.push(await guardarArchivoAula(f, u));
    } catch (e) {
      if (e instanceof ErrorArchivo) return error(e.message);
      throw e;
    }
    for (const aid of ids) {
      await db.run('INSERT INTO aula.entregas(taller_id,username,nombre,archivo_id,fecha) VALUES(?,?,?,?,?)', tid, u.username, u.nombre || u.username, aid, ahora());
    }
    await db.run(`INSERT INTO aula.entrega_nota(taller_id,username,comentario_ap,enviado) VALUES(?,?,?,?) ON CONFLICT (taller_id,username) DO UPDATE SET
      comentario_ap=COALESCE(NULLIF(excluded.comentario_ap,''),entrega_nota.comentario_ap), enviado=excluded.enviado, devuelto=NULL`, tid, u.username, com, ahora());
    return { ok: true, subidos: ids.length };
  }, 'aula_entregar');

  app.post('/api/aula/entregas/archivo/<int:eid>/quitar', async (c) => {
    const u = await A.usuario(c);
    if (!u) return error('Inicie sesión', 401);
    const eid = Number(c.params.eid);
    const esI = await A.esInstr(c, u);
    const e = await db.get('SELECT * FROM aula.entregas WHERE id=?', eid);
    if (!e || (e.username !== u.username && !esI)) return error('No encontrado', 404);
    if (!esI) {
      const [t, m] = await tallerAbierto(c, e.taller_id, u);
      if (!t) return error(m!);
    }
    await db.run('UPDATE aula.entregas SET borrado=1 WHERE id=?', eid);
    return { ok: true };
  }, 'aula_entrega_quitar');

  app.get('/api/aula/entregas/<int:tid>', async (c) => {
    const u = await instr(c);
    if (!u) return error('Solo el instructor', 403);
    const tid = Number(c.params.tid);
    const amb = await A.ambito(c, u);
    const t = await db.get('SELECT * FROM aula.talleres WHERE id=? AND taller=?', tid, taller);
    if (!t) return error('No encontrado', 404);
    const arch = new Map<string, Row[]>();
    for (const r of await db.all(`SELECT e.id, e.username, e.fecha, a.id archivo_id, a.nombre, a.tamano, a.ext FROM aula.entregas e JOIN aula.archivos a ON a.id=e.archivo_id
      WHERE e.taller_id=? AND e.borrado=0 ORDER BY e.id`, tid)) {
      if (!arch.has(r.username)) arch.set(r.username, []);
      arch.get(r.username)!.push({ ...r });
    }
    const notas = new Map((await db.all('SELECT username, nota, comentario FROM aula.notas_manual WHERE taller=? AND ambito=? AND ref=?', taller, amb, `t${tid}`)).map((r) => [r.username as string, r]));
    const en = new Map((await db.all('SELECT * FROM aula.entrega_nota WHERE taller_id=?', tid)).map((r) => [r.username as string, r]));
    const C = await cfg(amb);
    const tj = await tallerJson(t, u, true);
    const filas = [];
    for (const gr of await A.gruposDelAmbito(amb)) {
      for (const ap of await A.aprendicesDe(gr.id)) {
        const fs = arch.get(ap.username) || [];
        const e = en.get(ap.username) || {};
        const ult = fs.reduce((m, x) => (x.fecha > m ? x.fecha : m), '');
        const nt = notas.get(ap.username) || {};
        filas.push({
          username: ap.username, nombre: ap.nombre || ap.username, grupo: gr.nombre, archivos: fs, ultima: ult,
          tarde: !!(ult && t.fecha_limite && ult.slice(0, 16) > t.fecha_limite.replace('T', ' ').slice(0, 16)),
          comentario_ap: e.comentario_ap || '', devuelto: e.devuelto ?? null, nota: nt.nota ?? null, obs: nt.comentario || '',
        });
      }
    }
    return { taller: tj, filas, config: C };
  }, 'aula_entregas_ver');

  app.post('/api/aula/entregas/<int:tid>/devolver', async (c) => {
    const u = await instr(c);
    if (!u) return error('Solo el instructor', 403);
    const tid = Number(c.params.tid);
    const d = await c.json<Row>();
    const us = pyStr(d.username || '').toLowerCase();
    await db.run('INSERT INTO aula.entrega_nota(taller_id,username,devuelto) VALUES(?,?,?) ON CONFLICT (taller_id,username) DO UPDATE SET devuelto=excluded.devuelto', tid, us, ahora());
    const obs = pyStr(d.comentario || '').trim();
    if (obs) {
      await db.run(`INSERT INTO aula.notas_manual VALUES(?,?,?,?,NULL,?,?,?) ON CONFLICT (taller,ambito,ref,username) DO UPDATE SET comentario=excluded.comentario, nota=NULL`,
        taller, await A.ambito(c, u), `t${tid}`, us, obs, u.username, ahora());
    }
    return { ok: true };
  }, 'aula_entrega_devolver');

  app.get('/api/aula/entregas/<int:tid>/todo.zip', async (c) => {
    if (!(await instr(c))) return error('Solo el instructor', 403);
    const tid = Number(c.params.tid);
    const t = await db.get('SELECT titulo FROM aula.talleres WHERE id=? AND taller=?', tid, taller);
    const rs = await db.all(`SELECT e.username, e.nombre ap, a.nombre, a.ruta FROM aula.entregas e JOIN aula.archivos a ON a.id=e.archivo_id
      WHERE e.taller_id=? AND e.borrado=0 ORDER BY e.username, e.id`, tid);
    if (!t) return error('No encontrado', 404);
    const archivos: [string, Uint8Array][] = [];
    const usados = new Set<string>();
    for (const r of rs) {
      const datos = await leerArchivo(BUCKET, r.ruta);
      if (!datos) continue;
      const carpeta = (r.ap || r.username).replace(/[^\p{L}\p{N}_\- ]/gu, '').trim() || r.username;
      let n = `${carpeta}/${r.nombre}`;
      for (let i = 2; usados.has(n); i++) n = `${carpeta}/${i}_${r.nombre}`;
      usados.add(n);
      archivos.push([n, datos]);
    }
    const nombre = t.titulo.replace(/[^\p{L}\p{N}_-]+/gu, '_').slice(0, 60) || 'entregas';
    return new Response(new Uint8Array(escribirZip(archivos)), {
      headers: { 'Content-Type': 'application/zip', 'Content-Disposition': disposicion(`Entregas_${nombre}.zip`, true) },
    });
  }, 'aula_entregas_zip');

  // ------------------------------------------------------------------ vocabulario / institución
  app.post('/api/aula/vocabulario', async (c) => {
    if (!(await instr(c))) return error('Solo el instructor', 403);
    const d = await c.json<Row>();
    const preset = ['sena', 'otra', 'propio'].includes(d.preset) ? d.preset : 'sena';
    const ter = { ...(preset === 'sena' ? VOCAB_SENA : VOCAB_OTRA) };
    if (preset !== 'sena') {
      for (const [k, v] of Object.entries(d.terminos || {})) if (k in ter && typeof v === 'string' && v.trim()) ter[k] = v.trim().slice(0, 60);
    }
    await db.run("INSERT INTO aula.config VALUES('*',0,'vocabulario',?) ON CONFLICT (taller, ambito, clave) DO UPDATE SET valor=excluded.valor",
      pyDumpsAscii({ preset, terminos: ter }));
    return { ok: true };
  }, 'aula_vocabulario');

  /** Espacio usado: en Storage no se recorre la carpeta; se suma lo que dice la tabla de archivos. */
  app.get('/api/aula/espacio', async (c) => {
    if (!(await instr(c))) return error('Solo el instructor', 403);
    const r = await db.get('SELECT COALESCE(SUM(tamano),0) n FROM aula.archivos');
    return { bytes: Number(r!.n) };
  }, 'aula_espacio');

  return { desactivadas, instr };
}

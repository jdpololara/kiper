/**
 * Datos personales de cada aprendiz y consolidado del instructor con notas de actividades (perfiles.py).
 * Es el mismo módulo en los tres talleres; guarda en el schema `perfiles` y el usuario (username) es la llave,
 * así el aprendiz llena sus datos una vez y se ven en Costos, Activos I y Activos II.
 */
import { db, type Row } from '@/lib/server/db';
import { escribirExcel, Flotante, type Celda } from '@/lib/server/excel';
import { ahora } from '@/lib/server/http';
import { pyDumps, pyFloat, pyLoads, pyRound } from '@/lib/server/py';
import { error, json, type Ctx, type TallerApp } from '@/lib/server/taller-app';

export const NOMBRE_TALLER: Record<string, string> = { costos: 'Costos II', activos1: 'Activos I', activos2: 'Activos II' };

/** [clave, etiqueta, obligatorio] */
export const CAMPOS: [string, string, boolean][] = [
  ['nombres', 'Nombres', true], ['apellidos', 'Apellidos', true],
  ['tipo_doc', 'Tipo de documento', true], ['documento', 'Número de documento', true],
  ['fecha_nac', 'Fecha de nacimiento', false], ['genero', 'Género', false],
  ['correo', 'Correo personal', true], ['correo_sena', 'Correo SENA (misena)', false],
  ['celular', 'Celular', true], ['telefono', 'Otro teléfono', false],
  ['direccion', 'Dirección', false], ['barrio', 'Barrio', false],
  ['municipio', 'Municipio', false], ['departamento', 'Departamento', false],
  ['eps', 'EPS', false], ['rh', 'Tipo de sangre (RH)', false],
  ['ficha', 'Número de ficha', true], ['programa', 'Programa de formación', false],
  ['jornada', 'Jornada', false], ['grupo', 'Grupo Colaborativo', true],
  ['emerg_nombre', 'Contacto de emergencia', false], ['emerg_parentesco', 'Parentesco', false],
  ['emerg_tel', 'Teléfono de emergencia', false], ['observaciones', 'Observaciones', false],
];
const CLAVES = CAMPOS.map((c) => c[0]);
const OBLIGATORIOS = CAMPOS.filter((c) => c[2]).map((c) => c[0]);
const camposJson = () => CAMPOS.map(([k, t, o]) => ({ k, t, o }));
const texto = (v: unknown) => (v === null || v === undefined ? '' : String(v));

async function datosDe(username: string): Promise<Record<string, string>> {
  const r = await db.get('SELECT datos FROM perfiles.perfiles WHERE username=?', username);
  const d = r ? pyLoads<Row>(r.datos, {}) || {} : {};
  return Object.fromEntries(CLAVES.map((k) => [k, k in d ? d[k] : '']));
}

const faltan = (d: Row) => OBLIGATORIOS.filter((k) => !texto(d[k]).trim());

function limpiar(d: Row) {
  const out: Record<string, string> = {};
  for (const k of CLAVES) {
    const v = texto(d[k]).trim();
    out[k] = v.slice(0, k === 'observaciones' ? 1000 : 200);
  }
  if (out.documento) out.documento = out.documento.replace(/[\s.]/g, '');
  if (out.correo) out.correo = out.correo.toLowerCase();
  if (out.correo_sena) out.correo_sena = out.correo_sena.toLowerCase();
  return out;
}

type Persona = { username: string; nombre: string; talleres: Record<string, Row>; instructor: boolean };

/** {username: {nombre, talleres:{taller:{empresa, ficha, ultimo}}, instructor}} de los tres talleres. */
async function personas(): Promise<Map<string, Persona>> {
  const P = new Map<string, Persona>();
  const poner = (us0: string | null, nombre: string | null, taller: string, info: Row, esInstr: boolean) => {
    const us = (us0 || '').trim().toLowerCase();
    if (!us) return;
    let p = P.get(us);
    if (!p) P.set(us, (p = { username: us, nombre: '', talleres: {}, instructor: false }));
    if (nombre && !p.nombre) p.nombre = nombre;
    p.instructor = p.instructor || esInstr;
    p.talleres[taller] = info;
  };
  for (const r of await db.all('SELECT u.username, u.nombre, u.role, c.nombre emp, c.grupo FROM costos.users u LEFT JOIN costos.companies c ON c.id=u.company_id ORDER BY u.id')) {
    let emp = r.emp || '';
    if (emp && r.grupo) emp += ` (${r.grupo})`;
    poner(r.username, r.nombre, 'costos', { empresa: emp }, r.role === 'instructor');
  }
  for (const t of ['activos1', 'activos2']) {
    const fichas = t === 'activos1'
      ? new Map((await db.all('SELECT e.id, f.nombre FROM activos1.empresas e JOIN activos1.empresas p ON p.id=COALESCE(e.grupo_id, e.id) LEFT JOIN activos1.fichas f ON f.id=p.ficha_id')).map((r) => [r.id, r.nombre || '']))
      : null;
    const filas = await db.all(`SELECT u.username, u.nombre, u.role, u.activo, u.ultimo, u.empresa_id, COALESCE(p.nombre, e.nombre) emp
      FROM ${t}.users u LEFT JOIN ${t}.empresas e ON e.id=u.empresa_id LEFT JOIN ${t}.empresas p ON p.id=e.grupo_id ORDER BY u.id`);
    for (const r of filas) {
      const info: Row = { empresa: r.emp || '', ultimo: r.ultimo || '', activo: r.activo };
      if (fichas && r.empresa_id) info.ficha = fichas.get(r.empresa_id) || '';
      poner(r.username, r.nombre, t, info, r.role === 'instructor');
    }
  }
  return P;
}

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export async function consolidado() {
  const P = await personas();
  const perf = new Map((await db.all('SELECT * FROM perfiles.perfiles ORDER BY username')).map((r) => [r.username as string, r]));
  for (const us of perf.keys()) if (!P.has(us)) P.set(us, { username: us, nombre: '', talleres: {}, instructor: false });
  const acts = (await db.all("SELECT * FROM perfiles.actividades ORDER BY COALESCE(NULLIF(fecha,''),'9999'), id")).map((r) => ({ ...r }));
  const notas = new Map<string, Record<string, string>>();
  for (const r of await db.all('SELECT * FROM perfiles.notas')) {
    if (!notas.has(r.username)) notas.set(r.username, {});
    notas.get(r.username)![String(r.actividad_id)] = r.nota || '';
  }
  const filas = [];
  for (const [us, p] of P) {
    if (p.instructor) continue;
    const d = await datosDe(us);
    const pr = perf.get(us);
    const ficha = d.ficha || (p.talleres.activos1 || {}).ficha || '';
    const nombre = [d.nombres, d.apellidos].filter(Boolean).join(' ') || p.nombre || us;
    filas.push({
      username: us, nombre, nombre_taller: p.nombre, datos: d, ficha, talleres: p.talleres, faltan: faltan(d),
      oculto: !!(pr && pr.oculto), actualizado: pr ? pr.actualizado : '', notas: notas.get(us) || {},
    });
  }
  filas.sort((a, b) => cmp((a.datos.apellidos || a.nombre).toLowerCase(), (b.datos.apellidos || b.nombre).toLowerCase()) || cmp(a.nombre.toLowerCase(), b.nombre.toLowerCase()));
  const fichas = [...new Set([...filas.map((f) => f.ficha), ...acts.map((a) => a.ficha)].filter(Boolean))].sort(cmp);
  return { filas, actividades: acts, fichas, campos: camposJson(), talleres: NOMBRE_TALLER };
}

const num = (v: unknown) => {
  const x = pyFloat(texto(v || '').trim().replace(/,/g, '.'));
  return Number.isNaN(x) ? null : x;
};

async function excel(ficha: string, taller: string, verOcultos: boolean) {
  const C = await consolidado();
  const filas = C.filas.filter((f) => (verOcultos || !f.oculto) && (!ficha || f.ficha === ficha) && (!taller || taller in f.talleres));
  const acts = C.actividades.filter((a) => !ficha || !a.ficha || a.ficha === ficha);
  const etiqueta = Object.fromEntries(CAMPOS.map(([k, t]) => [k, t]));
  const cab: Celda[] = ['#N°', 'Apellidos', 'Nombres', ...CAMPOS.filter(([k]) => k !== 'nombres' && k !== 'apellidos').map(([, t]) => t),
    'Usuario', 'Empresa Costos II', 'Empresa Activos I', 'Ficha en Activos I', 'Empresa Activos II', 'Datos completos',
    ...acts.map((a) => a.nombre), ...(acts.length ? ['Promedio'] : [])];
  const out: Celda[][] = [cab];
  filas.forEach((f, i) => {
    const d = f.datos, t = f.talleres;
    const fila: Celda[] = [i + 1, d.apellidos || '', d.nombres || (!d.apellidos ? f.nombre : '')];
    for (const [k] of CAMPOS) if (k !== 'nombres' && k !== 'apellidos') fila.push(k === 'ficha' ? f.ficha : d[k]);
    fila.push(f.username, (t.costos || {}).empresa || '', (t.activos1 || {}).empresa || '', (t.activos1 || {}).ficha || '', (t.activos2 || {}).empresa || '',
      !f.faltan.length ? 'Sí' : 'Faltan: ' + f.faltan.map((k) => etiqueta[k]).join(', '));
    const vals: number[] = [];
    for (const a of acts) {
      const v = f.notas[String(a.id)] ?? '';
      const n = num(v);
      fila.push(n !== null ? new Flotante(n) : v);
      if (n !== null) vals.push(n);
    }
    if (acts.length) fila.push(vals.length ? new Flotante(pyRound(vals.reduce((s, x) => s + x, 0) / vals.length, 2)) : '');
    out.push(fila);
  });
  const anchos = [5, 20, 20, ...Array(CAMPOS.length - 2).fill(14), 14, 24, 24, 14, 24, 18, ...Array(acts.length).fill(12), 10];
  const hoja2: Celda[][] = [['#Actividad', 'Ficha', 'Fecha', 'Descripción'], ...acts.map((a) => [a.nombre, a.ficha || 'Todas', a.fecha, a.descripcion])];
  return escribirExcel([['Aprendices', out, anchos], ['Actividades', hoja2, [30, 14, 12, 60]]]);
}

export type UsuarioPerfil = { username: string; nombre: string; role: string } | null;

/** perfiles.instalar(app, usuario_actual, taller) */
export function instalarPerfiles(app: TallerApp, yo: (c: Ctx) => Promise<UsuarioPerfil>, taller: string) {
  const instr = async (c: Ctx) => {
    const u = await yo(c);
    return u && u.role === 'instructor' ? u : null;
  };
  const correoOk = (s: string) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s);

  app.get('/api/perfil', async (c) => {
    const u = await yo(c);
    if (!u) return error('Inicie sesión', 401);
    let us = u.username.toLowerCase();
    const otro = (c.args.get('u') || '').trim().toLowerCase();
    if (otro && otro !== us) {
      if (u.role !== 'instructor') return error('Solo el instructor', 403);
      us = otro;
    }
    const d: Row = await datosDe(us);
    const r = await db.get('SELECT actualizado, actualizado_por FROM perfiles.perfiles WHERE username=?', us);
    if (!d.nombres && !d.apellidos && us === u.username.toLowerCase() && u.nombre) {
      const partes = u.nombre.split(/\s+/).filter(Boolean);
      const n = partes.length >= 4 ? 2 : 1;
      d._sugerido = { nombres: partes.slice(0, n).join(' '), apellidos: partes.slice(n).join(' ') };
    }
    return {
      username: us, yo: { username: u.username, nombre: u.nombre ?? null, role: u.role ?? null }, datos: d, faltan: faltan(d),
      actualizado: r ? r.actualizado : '', actualizado_por: r ? r.actualizado_por : '', taller, campos: camposJson(),
    };
  }, 'perfil_ver');

  app.post('/api/perfil', async (c) => {
    const u = await yo(c);
    if (!u) return error('Inicie sesión', 401);
    const b = await c.json<Row>();
    let us = u.username.toLowerCase();
    const otro = texto(b.u || '').trim().toLowerCase();
    if (otro && otro !== us) {
      if (u.role !== 'instructor') return error('Solo el instructor', 403);
      us = otro;
    }
    const d = limpiar(b.datos || {});
    if (d.correo && !correoOk(d.correo)) return error('El correo personal no parece válido');
    if (d.correo_sena && !correoOk(d.correo_sena)) return error('El correo SENA no parece válido');
    if (d.documento && !/^[0-9A-Za-z-]{4,20}$/.test(d.documento)) return error('El número de documento solo lleva números (sin puntos ni espacios)');
    await db.run('INSERT INTO perfiles.perfiles(username, datos, actualizado, actualizado_por) VALUES(?,?,?,?) ' +
      'ON CONFLICT (username) DO UPDATE SET datos=excluded.datos, actualizado=excluded.actualizado, actualizado_por=excluded.actualizado_por',
      us, pyDumps(d), ahora(), `${u.username} (${NOMBRE_TALLER[taller] || taller})`);
    return { ok: true, faltan: faltan(d) };
  }, 'perfil_guardar');

  app.get('/api/perfiles/consolidado', async (c) => {
    if (!(await instr(c))) return error('Solo el instructor', 403);
    return json(await consolidado());
  }, 'perfiles_consolidado');

  app.get('/api/perfiles/excel', async (c) => {
    if (!(await instr(c))) return error('Solo el instructor', 403);
    const ficha = c.args.get('ficha') || '';
    const datos = await excel(ficha, c.args.get('taller') || '', c.args.get('ocultos') === '1');
    const nom = 'Consolidado_aprendices' + (ficha ? '_' + ficha.replace(/[^0-9A-Za-z]+/g, '_') : '') + '.xlsx';
    return new Response(new Uint8Array(datos), {
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="${nom}"`, 'Cache-Control': 'no-store',
      },
    });
  }, 'perfiles_excel');

  app.post('/api/perfiles/actividades', async (c) => {
    if (!(await instr(c))) return error('Solo el instructor', 403);
    const b = await c.json<Row>();
    const nombre = texto(b.nombre || '').trim().slice(0, 80);
    if (!nombre) return error('Escriba el nombre de la actividad');
    const r = await db.run('INSERT INTO perfiles.actividades(nombre, ficha, fecha, descripcion, creado) VALUES(?,?,?,?,?) RETURNING id',
      nombre, texto(b.ficha || '').trim().slice(0, 60), texto(b.fecha || '').trim().slice(0, 10), texto(b.descripcion || '').trim().slice(0, 500), ahora());
    return { ok: true, id: r.id };
  }, 'perfiles_act_nueva');

  app.post('/api/perfiles/actividades/<int:aid>', async (c) => {
    if (!(await instr(c))) return error('Solo el instructor', 403);
    const aid = Number(c.params.aid);
    const b = await c.json<Row>();
    if (b.borrar) {
      await db.run('DELETE FROM perfiles.notas WHERE actividad_id=?', aid);
      await db.run('DELETE FROM perfiles.actividades WHERE id=?', aid);
    } else {
      const nombre = texto(b.nombre || '').trim().slice(0, 80);
      if (!nombre) return error('Escriba el nombre de la actividad');
      await db.run('UPDATE perfiles.actividades SET nombre=?, ficha=?, fecha=?, descripcion=? WHERE id=?',
        nombre, texto(b.ficha || '').trim().slice(0, 60), texto(b.fecha || '').trim().slice(0, 10), texto(b.descripcion || '').trim().slice(0, 500), aid);
    }
    return { ok: true };
  }, 'perfiles_act_editar');

  app.post('/api/perfiles/nota', async (c) => {
    if (!(await instr(c))) return error('Solo el instructor', 403);
    const b = await c.json<Row>();
    const us = texto(b.username || '').trim().toLowerCase();
    const nota = texto(b.nota || '').trim().slice(0, 15);
    if (!us) return error('Falta el aprendiz');
    const aid = b.actividad_id;
    if (typeof aid !== 'number' && !/^\d+$/.test(texto(aid))) return error('Esa actividad ya no existe');
    if (!(await db.get('SELECT 1 FROM perfiles.actividades WHERE id=?', Number(aid)))) return error('Esa actividad ya no existe');
    if (nota) {
      await db.run('INSERT INTO perfiles.notas(actividad_id, username, nota, actualizado) VALUES(?,?,?,?) ' +
        'ON CONFLICT (actividad_id, username) DO UPDATE SET nota=excluded.nota, actualizado=excluded.actualizado', Number(aid), us, nota, ahora());
    } else await db.run('DELETE FROM perfiles.notas WHERE actividad_id=? AND username=?', Number(aid), us);
    return { ok: true };
  }, 'perfiles_nota');

  app.post('/api/perfiles/ocultar', async (c) => {
    if (!(await instr(c))) return error('Solo el instructor', 403);
    const b = await c.json<Row>();
    const us = texto(b.username || '').trim().toLowerCase();
    await db.run('INSERT INTO perfiles.perfiles(username, oculto) VALUES(?,?) ON CONFLICT (username) DO UPDATE SET oculto=excluded.oculto', us, b.oculto ? 1 : 0);
    return { ok: true };
  }, 'perfiles_ocultar');
}

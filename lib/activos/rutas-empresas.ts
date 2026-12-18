/**
 * activos_app.py líneas 900-1612 (+ registro con código, impresión, logo y datos de facturas, de 4307-4480):
 * estado y autenticación, fichas, empresas del instructor, usuarios, maestros, saldos iniciales y borrar maestros.
 */
import { randomInt } from 'node:crypto';
import { hashClave, verificarClave } from '@/lib/server/claves';
import { db, intentar, type Row } from '@/lib/server/db';
import { pyG } from '@/lib/server/py';
import { abort, error, json, type Ctx } from '@/lib/server/taller-app';
import { CARGOS, fechaOk, hoy, ahora, miles, num, pesos, json as jl, type Activos } from './base';
import { DOCDATOS, IMPRESION_DEF, NOMBRE_DOC, TAMANOS_IMP } from './constantes';

export function rutasEmpresas(A: Activos) {
  const { app } = A;

  // ---------------------------------------------------------------- códigos de empresa y Taller de Costos
  async function nuevoCodigo() {
    const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    for (;;) {
      const c = Array.from({ length: 6 }, () => abc[randomInt(abc.length)]).join('');
      if (!(await db.get('SELECT 1 FROM empresas WHERE codigo=? AND grupo_id IS NULL', c))) return c;
    }
  }
  async function asegurarCodigos() {
    for (const r of await db.all("SELECT id FROM empresas WHERE grupo_id IS NULL AND (codigo IS NULL OR codigo='') ORDER BY id")) {
      await db.run('UPDATE empresas SET codigo=? WHERE id=?', await nuevoCodigo(), r.id);
    }
  }
  /** Aprendiz del Taller de Costos con clave correcta → su hash (entra a Activos con la misma clave). */
  async function hashCostosAprendiz(username: string, pw: string) {
    const r = await db.get("SELECT password FROM costos.users WHERE username=? AND role!='instructor'", username);
    return r && verificarClave(r.password, pw) ? (r.password as string) : null;
  }
  async function nombreCostos(username: string) {
    const r = await db.get('SELECT nombre FROM costos.users WHERE username=?', username);
    return r && r.nombre ? r.nombre : username;
  }
  const esInstructorCostos = async (us: string) => !!(await db.get("SELECT 1 FROM costos.users WHERE username=? AND role='instructor'", us));
  /** El instructor también puede entrar con la clave que usa en el taller de costos. */
  async function claveCostosOk(username: string, pw: string) {
    if (!pw) return false;
    const r = await db.get("SELECT password FROM costos.users WHERE username=? AND role='instructor'", username);
    return !!(r && verificarClave(r.password, pw));
  }
  async function empresaPorCodigo(codigo0: unknown) {
    const codigo = String(codigo0 ?? '').replace(/\s+/g, '').toUpperCase();
    await asegurarCodigos();
    const e = codigo ? await db.get('SELECT * FROM empresas WHERE codigo=? AND grupo_id IS NULL', codigo) : null;
    if (!e) abort(400, 'No hay ninguna empresa con ese código. Pídaselo al instructor.');
    if (!e.activa) abort(403, 'Esa empresa está cerrada. Hable con el instructor.');
    return e;
  }

  // ---------------------------------------------------------------- impresión, logo y datos de facturas (por empresa del grupo)
  const setting = async (k: string) => (await db.get('SELECT v FROM settings WHERE k=?', k))?.v as string | undefined;
  async function impresionDe(e: Row) {
    const out: Row = { ...IMPRESION_DEF };
    const v = await setting(`impresion_${A.gid(e)}`);
    if (v) {
      const x = jl(v, null);
      if (x && typeof x === 'object') for (const [k, val] of Object.entries(x)) if (k in IMPRESION_DEF && (TAMANOS_IMP as readonly string[]).includes(val as string)) out[k] = val;
    }
    return out;
  }
  const logoV = async (e: Row) => (await setting(`logo_v_${A.gid(e)}`)) ?? null;
  async function docdatosDe(e: Row) {
    const v = await setting(`docdatos_${A.gid(e)}`);
    const x = (v ? jl(v, {}) : {}) as Row;
    return Object.fromEntries(DOCDATOS.map((k) => [k, (x && x[k]) || '']));
  }
  /** Taller guiado de conciliación: activo para el instructor o con permiso en modulo_permiso. */
  async function guiadoActivo(u: Row | null) {
    if (!u) return false;
    if (u.role === 'instructor') return true;
    return intentar(async () => {
      const f = await db.get("SELECT activo FROM modulo_permiso WHERE usuario_id = ? AND modulo = 'conciliacion'", u.id);
      return !!(f && f.activo);
    }, false);
  }
  Object.assign(A, { nuevoCodigo, asegurarCodigos, hashCostosAprendiz, nombreCostos, esInstructorCostos, claveCostosOk, empresaPorCodigo, impresionDe, logoV, docdatosDe, guiadoActivo, setting });

  // ---------------------------------------------------------------- páginas y autenticación
  app.get('/api/estado', async (c) => {
    const hay = Number((await db.get("SELECT COUNT(*) n FROM users WHERE role='instructor'"))!.n);
    let u = await A.usuario(c);
    const out: Row = { necesita_instructor: hay === 0, usuario: null, version: A.VERSION, taller: A.taller, nombre_taller: A.NOMBRE_TALLER };
    if (u) {
      if (u.role === 'aprendiz' && u.empresa_id && u.cargo !== 'administrador') {
        await A.asegurarAdmin(u.empresa_id);
        u = (await A.usuario(c))!;
      }
      c.cache.set('u', u);
      out.usuario = Object.fromEntries(['id', 'username', 'nombre', 'role', 'empresa_id', 'cargo'].map((k) => [k, u![k]]));
      const p = A.permisos(u);
      if (u.role === 'instructor' || A.corrigiendo(c)) p.add('corregir');
      out.permisos = [...p].sort();
      if (A.corrigiendo(c)) out.corrige = { instructor: await A.correctorNombre(c), aprendiz: u.nombre || u.username };
      out.taller_guiado = await guiadoActivo(u);
      if (u.role === 'instructor') {
        const f = await db.get('SELECT id, nombre FROM fichas WHERE id=?', await A.fichaActual(c));
        out.ficha = f ? { ...f } : null;
        out.fichas = await db.all('SELECT id, nombre FROM fichas ORDER BY id');
      }
      const eid = await A.eidSesion(c, u);
      if (eid) {
        let e: Row | null = (await db.get('SELECT * FROM empresas WHERE id=?', eid)) ?? null;
        if (e) {
          e = { ...e };
          let gp = await db.get('SELECT codigo FROM empresas WHERE id=?', A.gid(e));
          if (gp && !gp.codigo) {
            await asegurarCodigos();
            gp = await db.get('SELECT codigo FROM empresas WHERE id=?', A.gid(e));
          }
          e.codigo = gp ? gp.codigo : null;
          out.libro = await A.infoLibro(c, e);
          if (e.ejercicio_id) {
            const x = await db.get('SELECT id, titulo, hasta FROM ejercicios WHERE id=?', e.ejercicio_id);
            out.practica = x ? { ...x } : { id: e.ejercicio_id, titulo: 'Práctica' };
            out.practica.con_base = !!(await A.basePractica(e.ejercicio_id));
            out.practica.es_base = u.role === 'instructor' && e.dueno_id === u.id;
            if (u.role === 'instructor' && e.dueno_id !== u.id) out.practica.viendo = out.libro.nombre;
          }
        }
        out.empresa = e;
        if (e) {
          e.impresion = await A.impresionDe(e);
          e.logo = await A.logoV(e);
          e.docdatos = await A.docdatosDe(e);
          out.pendientes = await A.pendientesDe(e.id);
        }
      }
      out.asientos_aprendiz = await A.asientosPorAprendiz();
      out.marca_agua = await A.marcaAgua();
    }
    return json(out);
  }, 'api_estado');

  app.post('/api/instalar', async (c) => {
    const d = await c.json<Row>();
    if (Number((await db.get("SELECT COUNT(*) n FROM users WHERE role='instructor'"))!.n)) return error('Ya hay un instructor');
    const us = String(d.username || '').trim().toLowerCase(), pw = String(d.password || '');
    if (us.length < 3 || pw.length < 6) return error('Usuario de 3 letras o más y clave de 6 o más');
    const id = (await db.run('INSERT INTO users(username,nombre,pw,role,creado) VALUES(?,?,?,?,?) RETURNING id', us, d.nombre || us, hashClave(pw), 'instructor', ahora())).id;
    c.limpiarSesion();
    c.sesion.uid = id;
    return { ok: true };
  }, 'api_instalar');

  app.post('/api/login', async (c) => {
    const d = await c.json<Row>();
    const us = String(d.username || '').trim().toLowerCase();
    let r = await db.get('SELECT * FROM users WHERE username=?', us);
    const pw = String(d.password || '');
    if (!r && pw) {
      const hc = await hashCostosAprendiz(us, pw);
      if (hc) { // aprendiz del Taller de Costos: entra con su misma clave y luego escribe el código de su empresa
        const id = (await db.run('INSERT INTO users(username,nombre,pw,role,empresa_id,cargo,creado) VALUES(?,?,?,?,?,?,?) RETURNING id',
          us, await nombreCostos(us), hc, 'aprendiz', null, 'auxiliar', ahora())).id;
        r = await db.get('SELECT * FROM users WHERE id=?', id);
      }
    }
    if (!r || !(verificarClave(r.pw, pw) || (r.role === 'instructor' && (await claveCostosOk(us, pw))))) return error('Usuario o clave incorrectos', 401);
    if (!r.activo) return error('Este usuario está desactivado. Hable con el instructor.', 403);
    if (r.role !== 'instructor' && r.empresa_id) {
      const e = await db.get('SELECT activa FROM empresas WHERE id=?', r.empresa_id);
      if (e && !e.activa) return error('La empresa de este usuario está cerrada. Hable con el instructor.', 403);
    }
    c.limpiarSesion();
    c.sesion.uid = r.id;
    await db.run('UPDATE users SET ultimo=? WHERE id=?', ahora(), r.id);
    return { ok: true };
  }, 'api_login');

  app.post('/api/logout', (c) => {
    c.limpiarSesion();
    return { ok: true };
  }, 'api_logout');

  app.post('/api/mi_clave', async (c) => {
    const u = await A.login(c);
    const d = await c.json<Row>();
    const r = (await db.get('SELECT pw FROM users WHERE id=?', u.id))!;
    if (!verificarClave(r.pw, String(d.actual || ''))) return error('La clave actual no es correcta');
    if (String(d.nueva || '').length < 6) return error('La clave nueva debe tener 6 caracteres o más');
    await db.run('UPDATE users SET pw=? WHERE id=?', hashClave(d.nueva), u.id);
    return { ok: true };
  }, 'api_mi_clave');

  app.post('/api/registro', async (c) => {
    const d = await c.json<Row>();
    const e = await empresaPorCodigo(d.codigo);
    const nombre = String(d.nombre || '').trim();
    const us = String(d.username || '').trim().toLowerCase().replace(/\s+/g, '');
    const pw = String(d.password || '');
    if (nombre.length < 3) return error('Escriba su nombre completo');
    if (us.length < 3) return error('El usuario debe tener 3 caracteres o más, sin espacios');
    if (pw.length < 4) return error('La clave debe tener 4 caracteres o más');
    if (d.password2 !== null && d.password2 !== undefined && pw !== d.password2) return error('Las dos claves no coinciden');
    if ((await esInstructorCostos(us)) || (await db.get('SELECT 1 FROM users WHERE username=?', us))) return error(`El usuario «${us}» ya existe. Escoja otro.`);
    const id = (await db.run('INSERT INTO users(username,nombre,pw,role,empresa_id,cargo,creado,ultimo) VALUES(?,?,?,?,?,?,?,?) RETURNING id',
      us, nombre, hashClave(pw), 'aprendiz', e.id, 'auxiliar', ahora(), ahora())).id;
    await A.asegurarAdmin(e.id);
    c.limpiarSesion();
    c.sesion.uid = id;
    return { ok: true, empresa: e.nombre };
  }, 'api_registro');

  app.post('/api/unirme', async (c) => {
    const u = await A.login(c);
    if (u.role === 'instructor') return error('El instructor entra a las empresas desde «Empresas»');
    const e = await empresaPorCodigo((await c.json<Row>()).codigo);
    if (e.id !== u.empresa_id) {
      await db.run("UPDATE users SET empresa_id=?, cargo='auxiliar' WHERE id=?", e.id, u.id);
      await A.asegurarAdmin(u.empresa_id);
    }
    await A.asegurarAdmin(e.id);
    return { ok: true, empresa: e.nombre };
  }, 'api_unirme');

  // ---------------------------------------------------------------- fichas
  app.get('/api/instructor/fichas', async (c) => {
    await A.instructor(c);
    const out = [];
    for (const f of await db.all('SELECT * FROM fichas ORDER BY id')) {
      out.push({
        ...f,
        empresas: Number((await db.get('SELECT COUNT(*) n FROM empresas WHERE ficha_id=? AND grupo_id IS NULL', f.id))!.n),
        aprendices: Number((await db.get("SELECT COUNT(*) n FROM users u JOIN empresas e ON e.id=u.empresa_id WHERE e.ficha_id=? AND u.role='aprendiz'", f.id))!.n),
      });
    }
    return { fichas: out, actual: await A.fichaActual(c) };
  }, 'api_fichas');

  app.post('/api/instructor/fichas', async (c) => {
    await A.instructor(c);
    const nombre = String((await c.json<Row>()).nombre || '').trim();
    if (!nombre) return error('Escriba el nombre o número de la ficha');
    const fid = (await db.run('INSERT INTO fichas(nombre, creado) VALUES(?,?) RETURNING id', nombre, ahora())).id;
    delete c.sesion.empresa_id;
    c.sesion.ficha_id = fid;
    return { ok: true, id: fid };
  }, 'api_crear_ficha');

  app.put('/api/instructor/fichas/<int:fid>', async (c) => {
    await A.instructor(c);
    const nombre = String((await c.json<Row>()).nombre || '').trim();
    if (!nombre) return error('Escriba el nombre de la ficha');
    await db.run('UPDATE fichas SET nombre=? WHERE id=?', nombre, Number(c.params.fid));
    return { ok: true };
  }, 'api_renombrar_ficha');

  app.delete('/api/instructor/fichas/<int:fid>', async (c) => {
    await A.instructor(c);
    const fid = Number(c.params.fid);
    if (await db.get('SELECT 1 FROM empresas WHERE ficha_id=? AND grupo_id IS NULL', fid)) return error('Esta ficha todavía tiene empresas. Bórrelas primero.');
    if (Number((await db.get('SELECT COUNT(*) n FROM fichas'))!.n) <= 1) return error('Debe quedar al menos una ficha');
    await db.run('DELETE FROM fichas WHERE id=?', fid);
    await db.run('DELETE FROM ejercicios WHERE ficha_id=?', fid);
    delete c.sesion.ficha_id;
    return { ok: true };
  }, 'api_borrar_ficha');

  app.post('/api/instructor/fichas/<int:fid>/entrar', async (c) => {
    await A.instructor(c);
    const fid = Number(c.params.fid);
    if (!(await db.get('SELECT 1 FROM fichas WHERE id=?', fid))) abort(404, 'Ficha no encontrada');
    delete c.sesion.empresa_id;
    c.sesion.ficha_id = fid;
    return { ok: true };
  }, 'api_entrar_ficha');

  // ---------------------------------------------------------------- instructor: empresas
  async function saldosEmpresa(eid: number) {
    const s: Row = {};
    for (const r of await db.all("SELECT cuenta, SUM(a.debito)-SUM(a.credito) s FROM asientos a JOIN documentos d ON d.id=a.documento_id WHERE a.empresa_id=? AND d.estado='activo' GROUP BY cuenta ORDER BY cuenta", eid)) {
      s[r.cuenta] = r.s || 0;
    }
    return s;
  }
  A.saldosEmpresa = saldosEmpresa;

  app.get('/api/instructor/empresas', async (c) => {
    await A.instructor(c);
    await asegurarCodigos();
    const out = [];
    for (const e0 of await db.all('SELECT * FROM empresas WHERE grupo_id IS NULL AND ficha_id=? ORDER BY id', await A.fichaActual(c))) {
      const e: Row = { ...e0 };
      const eid = e.id;
      e.usuarios = Number((await db.get('SELECT COUNT(*) n FROM users WHERE empresa_id=?', eid))!.n);
      e.documentos = Number((await db.get(`SELECT COUNT(*) n FROM documentos d JOIN empresas l ON l.id=d.empresa_id WHERE l.grupo_id=? AND l.ejercicio_id IS NULL
        AND d.usuario_id=l.dueno_id AND d.estado='activo'`, eid))!.n);
      e.bancos = [];
      for (const b of await db.all('SELECT * FROM bancos WHERE empresa_id=? ORDER BY id', eid)) e.bancos.push({ ...b, saldo: await A.saldoBanco(b.id) });
      e.conciliaciones = [];
      for (const x0 of await db.all('SELECT x.banco_id, x.periodo, b.nombre banco FROM extractos x JOIN bancos b ON b.id=x.banco_id WHERE x.empresa_id=? AND x.publicado=1 ORDER BY x.periodo', eid)) {
        const x: Row = { ...x0 };
        const eq = await intentar<Row | null>(() => A.avanceGrupo(c, eid, x.banco_id, x.periodo), null);
        if (eq) {
          x.estado = eq.completa ? 'cerrada' : 'abierta';
          x.diferencia = `${eq.completos} de ${eq.total} terminaron`;
        } else [x.estado, x.diferencia] = ['abierta', '?'];
        e.conciliaciones.push(x);
      }
      out.push(e);
    }
    return json(out);
  }, 'api_empresas');

  app.post('/api/instructor/empresas', async (c) => {
    const u = await A.instructor(c);
    const d = await c.json<Row>();
    const nombre = String(d.nombre || '').trim();
    if (!nombre) return error('Escriba el nombre de la empresa');
    const fi = fechaOk(d.fecha_inicio || hoy());
    const eid = (await db.run('INSERT INTO empresas(nombre,nit,direccion,ciudad,telefono,actividad,responsable_iva,fecha_inicio,creado) VALUES(?,?,?,?,?,?,?,?,?) RETURNING id',
      nombre, d.nit ?? null, d.direccion ?? null, d.ciudad ?? null, d.telefono ?? null, d.actividad ?? null, ('responsable_iva' in d ? d.responsable_iva : true) ? 1 : 0, fi, ahora())).id;
    await db.run('UPDATE empresas SET codigo=? WHERE id=?', await nuevoCodigo(), eid);
    for (const [cod, nom, nat] of A.PUC) await db.run('INSERT INTO cuentas(empresa_id,codigo,nombre,naturaleza) VALUES(?,?,?,?)', eid, cod, nom, nat);
    await db.run('UPDATE empresas SET metodo_inv=? WHERE id=?', d.metodo_inv === 'peps' ? 'peps' : 'promedio', eid);
    await db.run('INSERT INTO terceros(empresa_id,tipo,doc,nombre) VALUES(?,?,?,?)', eid, 'cliente', '222222222222', 'Consumidor final');
    const caja = pesos(d.saldo_caja);
    const lineas: Row[] = [];
    if (caja) lineas.push({ cuenta: '110505', concepto: 'Saldo inicial de caja', debito: caja });
    const bnombre = String(d.banco_nombre || '').trim();
    if (bnombre) {
      const bsaldo = pesos(d.banco_saldo);
      const bid = (await db.run('INSERT INTO bancos(empresa_id,nombre,numero,tipo,cuenta,saldo_inicial,fecha_inicial) VALUES(?,?,?,?,?,?,?) RETURNING id',
        eid, bnombre, d.banco_numero ?? null, d.banco_tipo || 'Cuenta corriente', '111005', bsaldo, fi)).id;
      if (bsaldo) lineas.push({ cuenta: '111005', banco_id: bid, concepto: `Saldo inicial ${bnombre}`, debito: bsaldo });
    }
    const tot = lineas.reduce((s, l) => s + l.debito, 0);
    if (tot) {
      lineas.push({ cuenta: '310505', concepto: 'Aporte de los socios', credito: tot });
      await A.crearDocumento(c, eid, 'CC', fi, lineas, u.id, { total: tot }, 'Saldos iniciales', 'SALDO INICIAL');
    }
    await db.run('UPDATE empresas SET ficha_id=? WHERE id=?', await A.fichaActual(c), eid);
    if (d.cargar_caso) await A.cargarCaso(c, eid, u.id, fi);
    c.sesion.empresa_id = eid;
    return { ok: true, id: eid };
  }, 'api_crear_empresa');

  app.put('/api/instructor/empresas/<int:eid>', async (c) => {
    await A.instructor(c);
    const eid = Number(c.params.eid);
    const d = await c.json<Row>();
    const campos = ['nombre', 'nit', 'direccion', 'ciudad', 'telefono', 'actividad', 'responsable_iva', 'activa', 'metodo_inv'];
    if (![undefined, null, 'promedio', 'peps'].includes(d.metodo_inv)) return error('Método de inventario inválido');
    const conMov = async (id: number) => !!(await db.get("SELECT 1 FROM kardex WHERE empresa_id=? AND tipo NOT IN ('SI') LIMIT 1", id));
    if ('metodo_inv' in d && (await conMov(eid))) {
      const e0 = await db.get('SELECT metodo_inv FROM empresas WHERE id=?', eid);
      if (e0 && e0.metodo_inv !== d.metodo_inv) return error('La empresa ya tiene movimientos de inventario: el método no se puede cambiar (uniformidad, NIIF 10.7)');
    }
    const valor = (v: unknown) => (typeof v === 'boolean' ? +v : v);
    const sets = campos.filter((k) => k in d).map((k) => [k, valor(d[k])] as [string, unknown]);
    if (sets.length) {
      await db.run('UPDATE empresas SET ' + sets.map(([k]) => `${k}=?`).join(',') + ' WHERE id=?', ...sets.map(([, v]) => v), eid);
      // los libros de los integrantes llevan los mismos datos de la empresa (el método solo si no tienen movimientos)
      for (const l of await db.all('SELECT id FROM empresas WHERE grupo_id=? ORDER BY id', eid)) {
        const ls = [];
        for (const s of sets) if (s[0] !== 'metodo_inv' || !(await conMov(l.id))) ls.push(s);
        if (ls.length) await db.run('UPDATE empresas SET ' + ls.map(([k]) => `${k}=?`).join(',') + ' WHERE id=?', ...ls.map(([, v]) => v), l.id);
      }
    }
    return { ok: true };
  }, 'api_editar_empresa');

  app.delete('/api/instructor/empresas/<int:eid>', async (c) => {
    await A.instructor(c);
    const eid = Number(c.params.eid);
    const d = await c.json<Row>();
    const e = await db.get('SELECT nombre FROM empresas WHERE id=?', eid);
    if (!e) abort(404);
    if (String(d.confirmar || '').trim().toLowerCase() !== e.nombre.trim().toLowerCase()) return error('Para borrar escriba el nombre exacto de la empresa');
    for (const l of await db.all('SELECT id FROM empresas WHERE grupo_id=? ORDER BY id', eid)) {
      await A.vaciarLibro(l.id);
      await db.run('DELETE FROM empresas WHERE id=?', l.id);
    }
    await A.vaciarLibro(eid);
    await db.run("UPDATE users SET empresa_id=NULL WHERE empresa_id=? AND role='aprendiz'", eid);
    await db.run('DELETE FROM empresas WHERE id=?', eid);
    delete c.sesion.empresa_id;
    return { ok: true };
  }, 'api_borrar_empresa');

  app.post('/api/instructor/entrar/<int:eid>', async (c) => {
    await A.instructor(c);
    delete c.sesion.practica;
    const eid = Number(c.params.eid);
    if (!(await db.get('SELECT 1 FROM empresas WHERE id=? AND grupo_id IS NULL', eid))) abort(404);
    c.sesion.empresa_id = eid;
    return { ok: true };
  }, 'api_entrar');

  app.post('/api/instructor/salir', async (c) => {
    await A.instructor(c);
    for (const k of ['empresa_id', 'practica', 'practica_ver']) delete c.sesion[k];
    return { ok: true };
  }, 'api_salir_empresa');

  app.post('/api/instructor/ejemplo', async (c) => {
    const u = await A.instructor(c);
    const fid = await A.fichaActual(c);
    const eid = await A.crearEmpresaEjemplo(c, u.id);
    await db.run('UPDATE empresas SET ficha_id=? WHERE id=?', fid, eid);
    c.sesion.empresa_id = eid;
    return { ok: true, id: eid };
  }, 'api_ejemplo');

  /** En Flask descargaba la copia .db; aquí descarga un JSON con las tablas del taller. */
  app.get('/api/instructor/respaldo', async (c) => {
    await A.instructor(c);
    const tablas = (await db.all('SELECT table_name t FROM information_schema.tables WHERE table_schema=? ORDER BY table_name', A.taller)).map((r) => r.t as string);
    const out: Row = {};
    for (const t of tablas) out[t] = await db.all(`SELECT * FROM "${t}"`);
    const nombre = `activos_respaldo_${ahora().replace(/[-:]/g, '').replace(' ', '_').slice(0, 13)}.json`;
    return new Response(JSON.stringify(out), { headers: { 'Content-Type': 'application/json', 'Content-Disposition': `attachment; filename=${nombre}` } });
  }, 'api_respaldo');

  // ---------------------------------------------------------------- usuarios de la empresa
  const puedeUsuarios = (c: Ctx, eid: number) => {
    const u = A.yo(c);
    return u.role === 'instructor' || (u.empresa_id === eid && A.permisos(u).has('usuarios'));
  };

  app.get('/api/usuarios', async (c) => {
    await A.login(c);
    const e = await A.empresaActual(c);
    const us = [];
    for (const u0 of await db.all('SELECT id,username,nombre,cargo,activo,ultimo,creado FROM users WHERE empresa_id=? ORDER BY nombre NULLS FIRST', A.gid(e))) {
      const u: Row = { ...u0 };
      const lid = await A.libroDe(A.gid(e), u.id, false);
      u.libro_id = lid;
      u.documentos = lid ? Number((await db.get("SELECT COUNT(*) n FROM documentos WHERE empresa_id=? AND usuario_id=? AND estado='activo'", lid, u.id))!.n) : 0;
      us.push(u);
    }
    return json(us);
  }, 'api_usuarios');

  app.post('/api/usuarios', async (c) => {
    await A.login(c);
    const e = await A.empresaActual(c);
    if (!puedeUsuarios(c, A.gid(e))) abort(403, 'Solo el instructor o el administrador de la empresa');
    const d = await c.json<Row>();
    const us = String(d.username || '').trim().toLowerCase().replace(/\s+/g, '');
    const pw = String(d.password || '');
    if (us.length < 3) return error('El usuario debe tener 3 caracteres o más, sin espacios');
    if (pw.length < 4) return error('La clave debe tener 4 caracteres o más');
    const cargo = d.cargo in CARGOS ? d.cargo : 'auxiliar';
    if (await db.get('SELECT 1 FROM users WHERE username=?', us)) return error(`El usuario «${us}» ya existe. Escoja otro.`);
    await db.run('INSERT INTO users(username,nombre,pw,role,empresa_id,cargo,creado) VALUES(?,?,?,?,?,?,?)',
      us, String(d.nombre || us).trim(), hashClave(pw), 'aprendiz', A.gid(e), cargo, ahora());
    return { ok: true };
  }, 'api_crear_usuario');

  app.put('/api/usuarios/<int:uid>', async (c) => {
    await A.login(c);
    const e = await A.empresaActual(c);
    if (!puedeUsuarios(c, A.gid(e))) abort(403);
    const uid = Number(c.params.uid);
    if (!(await db.get('SELECT 1 FROM users WHERE id=? AND empresa_id=?', uid, A.gid(e)))) abort(404);
    const d = await c.json<Row>();
    if ('nombre' in d) await db.run('UPDATE users SET nombre=? WHERE id=?', d.nombre, uid);
    if (d.cargo in CARGOS) await db.run('UPDATE users SET cargo=? WHERE id=?', d.cargo, uid);
    if ('activo' in d) await db.run('UPDATE users SET activo=? WHERE id=?', d.activo ? 1 : 0, uid);
    if (d.password) {
      if (String(d.password).length < 4) return error('La clave debe tener 4 caracteres o más');
      await db.run('UPDATE users SET pw=? WHERE id=?', hashClave(String(d.password)), uid);
    }
    return { ok: true };
  }, 'api_editar_usuario');

  app.delete('/api/usuarios/<int:uid>', async (c) => {
    const u = await A.login(c);
    const e = await A.empresaActual(c);
    if (!puedeUsuarios(c, A.gid(e))) abort(403);
    const uid = Number(c.params.uid);
    if (uid === u.id) return error('No puede borrarse a sí mismo');
    if (!(await db.get('SELECT 1 FROM users WHERE id=? AND empresa_id=?', uid, A.gid(e)))) abort(404);
    for (const lb of await db.all('SELECT id FROM empresas WHERE dueno_id=? AND grupo_id IS NOT NULL ORDER BY id', uid)) {
      await A.vaciarLibro(lb.id);
      await db.run('DELETE FROM empresas WHERE id=?', lb.id);
    }
    if (c.sesion.empresa_id && !(await db.get('SELECT 1 FROM empresas WHERE id=?', c.sesion.empresa_id))) c.sesion.empresa_id = A.gid(e);
    await db.run('DELETE FROM users WHERE id=? AND empresa_id=?', uid, A.gid(e));
    return { ok: true };
  }, 'api_borrar_usuario');

  // ---------------------------------------------------------------- maestros
  app.get('/api/maestros', async (c) => {
    await A.login(c);
    const e = await A.empresaActual(c);
    const bancos = [];
    for (const b of await db.all('SELECT * FROM bancos WHERE empresa_id=? ORDER BY id', e.id)) bancos.push({ ...b, saldo: await A.saldoBanco(b.id) });
    return json({
      empresa: e,
      cuentas: await db.all('SELECT codigo,nombre,naturaleza FROM cuentas WHERE empresa_id=? ORDER BY codigo', e.id),
      bancos,
      terceros: await db.all('SELECT * FROM terceros WHERE empresa_id=? ORDER BY nombre, id', e.id),
      productos: A.sinImagen(await db.all('SELECT * FROM productos WHERE empresa_id=? ORDER BY nombre, id', e.id)),
      cargos: Object.keys(CARGOS),
      nombres_doc: NOMBRE_DOC,
    });
  }, 'api_maestros');

  const tercero = async (c: Ctx) => {
    const u = await A.login(c);
    const e = await A.empresaActual(c);
    if (u.role !== 'instructor' && !['ventas', 'compras', 'pos'].some((p) => A.permisos(u).has(p))) A.exige(c, 'maestros');
    const d = await c.json<Row>();
    const nombre = String(d.nombre || '').trim();
    if (!nombre) return error('Escriba el nombre');
    const vals = [d.tipo || 'cliente', String(d.doc || '').trim(), nombre, d.telefono ?? null, d.correo ?? null, d.direccion ?? null];
    let tid: number | null = c.params.tid ? Number(c.params.tid) : null;
    if (tid) await db.run('UPDATE terceros SET tipo=?,doc=?,nombre=?,telefono=?,correo=?,direccion=? WHERE id=? AND empresa_id=?', ...vals, tid, e.id);
    else tid = (await db.run('INSERT INTO terceros(tipo,doc,nombre,telefono,correo,direccion,empresa_id) VALUES(?,?,?,?,?,?,?) RETURNING id', ...vals, e.id)).id;
    return { ok: true, id: tid };
  };
  app.post('/api/terceros', tercero, 'api_tercero');
  app.put('/api/terceros/<int:tid>', tercero, 'api_tercero');

  const producto = async (c: Ctx) => {
    const u = await A.login(c);
    const e = await A.empresaActual(c);
    A.exige(c, 'maestros');
    const d = await c.json<Row>();
    const nombre = String(d.nombre || '').trim();
    if (!nombre) return error('Escriba el nombre del producto');
    const vals = [String(d.codigo || '').trim(), nombre, pesos(d.precio), num(d.iva, 19), String(d.unidad || 'unidad').trim()];
    let pid: number | null = c.params.pid ? Number(c.params.pid) : null;
    if (pid) await db.run('UPDATE productos SET codigo=?,nombre=?,precio=?,iva=?,unidad=? WHERE id=? AND empresa_id=?', ...vals, pid, e.id);
    else {
      const stock = num(d.stock), costo = num(d.costo);
      pid = (await db.run('INSERT INTO productos(codigo,nombre,precio,iva,unidad,empresa_id) VALUES(?,?,?,?,?,?) RETURNING id', ...vals, e.id)).id;
      if (stock > 0 && costo > 0) {
        const v = pesos(stock * costo);
        const fecha = fechaOk(d.fecha || e.fecha_inicio || hoy());
        const [did] = await A.crearDocumento(c, e.id, 'CC', fecha, [
          { cuenta: '143505', concepto: `Inventario inicial ${nombre}`, debito: v },
          { cuenta: '310505', concepto: `Aporte en mercancías ${nombre}`, credito: v }],
        u.id, { total: v }, `Inventario inicial: ${pyG(num(stock))} un. de ${nombre} a ${miles(costo)}`, 'INV. INICIAL');
        await A.kxEntrada(e.id, pid, did, fecha, 'SI', 'Saldo inicial', stock, v);
      }
    }
    return { ok: true, id: pid };
  };
  app.post('/api/productos', producto, 'api_producto');
  app.put('/api/productos/<int:pid>', producto, 'api_producto');

  const banco = async (c: Ctx) => {
    const u = await A.login(c);
    const e = await A.empresaActual(c);
    A.exige(c, 'contab');
    const d = await c.json<Row>();
    const nombre = String(d.nombre || '').trim();
    if (!nombre) return error('Escriba el nombre del banco');
    const cuenta = String(d.cuenta || '111005').trim();
    let bid: number | null = c.params.bid ? Number(c.params.bid) : null;
    const saldoIni = async (empresa: number, banco: number, saldo: number, fi: string) => {
      if (saldo) {
        await A.crearDocumento(c, empresa, 'CC', fi, [
          { cuenta, banco_id: banco, concepto: `Saldo inicial ${nombre}`, debito: saldo },
          { cuenta: '310505', concepto: 'Aporte de los socios', credito: saldo }], u.id, { total: saldo }, `Saldo inicial ${nombre}`, 'SALDO INICIAL');
      }
    };
    if (bid) {
      await db.run('UPDATE bancos SET nombre=?,numero=?,tipo=? WHERE id=? AND empresa_id=?', nombre, d.numero ?? null, d.tipo ?? null, bid, e.id);
      if (!e.grupo_id) await db.run('UPDATE bancos SET nombre=?,numero=?,tipo=? WHERE origen_id=?', nombre, d.numero ?? null, d.tipo ?? null, bid);
    } else {
      const saldo = pesos(d.saldo_inicial);
      const fi = fechaOk(d.fecha_inicial || hoy());
      bid = (await db.run('INSERT INTO bancos(empresa_id,nombre,numero,tipo,cuenta,saldo_inicial,fecha_inicial) VALUES(?,?,?,?,?,?,?) RETURNING id',
        e.id, nombre, d.numero ?? null, d.tipo || 'Cuenta corriente', cuenta, saldo, fi)).id;
      await saldoIni(e.id, bid!, saldo, fi);
      if (!e.grupo_id) { // la plantilla gana una cuenta: también la reciben los libros que ya se están trabajando
        for (const lb of await db.all('SELECT id FROM empresas WHERE grupo_id=? AND tocado=1 AND ejercicio_id IS NULL ORDER BY id', e.id)) {
          const nb = (await db.run('INSERT INTO bancos(empresa_id,nombre,numero,tipo,cuenta,saldo_inicial,fecha_inicial,origen_id) VALUES(?,?,?,?,?,?,?,?) RETURNING id',
            lb.id, nombre, d.numero ?? null, d.tipo || 'Cuenta corriente', cuenta, saldo, fi, bid)).id;
          await saldoIni(lb.id, nb, saldo, fi);
        }
      }
    }
    return { ok: true, id: bid };
  };
  app.post('/api/bancos', banco, 'api_banco');
  app.put('/api/bancos/<int:bid>', banco, 'api_banco');

  /** Saca el saldo inicial de un banco de los comprobantes de apertura y ajusta el aporte de los socios. */
  async function quitarDeSaldosIniciales(eid: number, bid: number) {
    for (const d of await db.all("SELECT DISTINCT d.id FROM documentos d JOIN asientos a ON a.documento_id=d.id WHERE d.empresa_id=? AND a.banco_id=? AND d.referencia='SALDO INICIAL' ORDER BY d.id", eid, bid)) {
      const did = d.id;
      const neto = Number((await db.get('SELECT COALESCE(SUM(debito)-SUM(credito),0) n FROM asientos WHERE documento_id=? AND banco_id=?', did, bid))!.n) || 0;
      await db.run('DELETE FROM asientos WHERE documento_id=? AND banco_id=?', did, bid);
      const cap = await db.get("SELECT * FROM asientos WHERE documento_id=? AND cuenta='310505' ORDER BY id LIMIT 1", did);
      if (cap && neto) {
        const v = (cap.credito || 0) - (cap.debito || 0) - neto;
        await db.run('UPDATE asientos SET credito=?, debito=? WHERE id=?', Math.max(v, 0), Math.max(-v, 0), cap.id);
      }
      await db.run('DELETE FROM asientos WHERE documento_id=? AND debito=0 AND credito=0', did);
      const tot = Number((await db.get('SELECT COALESCE(SUM(debito),0) n FROM asientos WHERE documento_id=?', did))!.n) || 0;
      if (!tot) {
        await db.run('DELETE FROM asientos WHERE documento_id=?', did);
        await db.run('DELETE FROM documentos WHERE id=?', did);
      } else await db.run('UPDATE documentos SET total=? WHERE id=?', tot, did);
    }
  }
  A.quitarDeSaldosIniciales = quitarDeSaldosIniciales;

  app.delete('/api/bancos/<int:bid>', async (c) => {
    await A.login(c);
    const e = await A.empresaActual(c);
    A.exige(c, 'contab');
    const bid = Number(c.params.bid);
    const b = await A.bancoDe(e.id, bid);
    const n = Number((await db.get(`SELECT COUNT(DISTINCT d.id) n FROM asientos a JOIN documentos d ON d.id=a.documento_id WHERE a.banco_id=? AND d.estado='activo'
      AND COALESCE(d.referencia,'')!='SALDO INICIAL'`, bid))!.n);
    if (n) return error(`La cuenta ${b.nombre} ${b.numero || ''} ya tiene ${n} documento(s) registrados. Anúlelos primero si de verdad quiere borrarla.`);
    await quitarDeSaldosIniciales(e.id, bid);
    await db.run('DELETE FROM extractos WHERE banco_id=?', bid);
    await db.run('DELETE FROM conciliaciones WHERE banco_id=?', bid);
    await db.run('DELETE FROM bancos WHERE id=?', bid);
    return { ok: true };
  }, 'api_borrar_banco');

  // ---------------------------------------------------------------- saldos iniciales de las cuentas
  app.get('/api/saldos_iniciales', async (c) => {
    await A.login(c);
    const e = await A.empresaActual(c);
    const lineas = new Map<string, Row>();
    let fecha: string | null = null;
    for (const a of await db.all(`SELECT a.*, d.fecha dfecha FROM asientos a JOIN documentos d ON d.id=a.documento_id WHERE d.empresa_id=? AND d.estado='activo'
      AND d.referencia='SALDO INICIAL' ORDER BY d.fecha, a.id`, e.id)) {
      fecha = fecha || a.dfecha;
      if (a.cuenta === '310505' && !a.banco_id) continue;
      const k = a.banco_id ? `banco:${a.banco_id}` : a.cuenta;
      if (!lineas.has(k)) lineas.set(k, { clave: k, debito: 0, credito: 0 });
      const x = lineas.get(k)!;
      x.debito += a.debito || 0;
      x.credito += a.credito || 0;
    }
    for (const x of lineas.values()) {
      const neto = x.debito - x.credito;
      [x.debito, x.credito] = [Math.max(neto, 0), Math.max(-neto, 0)];
    }
    const inv = Number((await db.get(`SELECT COALESCE(SUM(a.debito)-SUM(a.credito),0) n FROM asientos a JOIN documentos d ON d.id=a.documento_id WHERE d.empresa_id=?
      AND d.estado='activo' AND d.referencia='INV. INICIAL' AND a.cuenta='143505'`, e.id))!.n) || 0;
    return { fecha: fecha || e.fecha_inicio || hoy(), lineas: [...lineas.values()].filter((x) => x.debito || x.credito), inventario_productos: inv };
  }, 'api_saldos_iniciales');

  app.put('/api/saldos_iniciales', async (c) => {
    const u = await A.login(c);
    const e = await A.empresaActual(c);
    A.exige(c, 'contab');
    const d = await c.json<Row>();
    const fecha = fechaOk(d.fecha || e.fecha_inicio || hoy());
    const bancos = new Map((await db.all('SELECT * FROM bancos WHERE empresa_id=? ORDER BY id', e.id)).map((b) => [b.id as number, b]));
    const ctas = new Set((await db.all('SELECT codigo FROM cuentas WHERE empresa_id=?', e.id)).map((x) => x.codigo as string));
    const lineas: Row[] = [];
    const saldoBancoIni = new Map<number, number>();
    for (const l of Array.isArray(d.lineas) ? d.lineas : []) {
      const deb = pesos(l.debito), cred = pesos(l.credito);
      if (!deb && !cred) continue;
      const k = String(l.clave || '');
      if (k.startsWith('banco:')) {
        const bid = parseInt(k.slice(6) || '0', 10);
        if (!bancos.has(bid)) return error('Cuenta bancaria no encontrada');
        const b = bancos.get(bid)!;
        lineas.push({ cuenta: b.cuenta, banco_id: bid, concepto: `Saldo inicial ${b.nombre} ${b.numero || ''}`.trim(), debito: deb, credito: cred });
        saldoBancoIni.set(bid, deb - cred);
      } else {
        if (!ctas.has(k) || k === '310505') return error(`La cuenta ${k} no está en el plan de cuentas`);
        lineas.push({ cuenta: k, concepto: 'Saldo inicial', debito: deb, credito: cred });
      }
    }
    const dif = lineas.reduce((s, l) => s + l.debito - l.credito, 0);
    if (dif) lineas.push({ cuenta: '310505', concepto: 'Aporte de los socios (saldos iniciales)', debito: Math.max(-dif, 0), credito: Math.max(dif, 0) });
    for (const r of await db.all("SELECT id FROM documentos WHERE empresa_id=? AND referencia='SALDO INICIAL' ORDER BY id", e.id)) {
      await db.run('DELETE FROM asientos WHERE documento_id=?', r.id);
      await db.run('DELETE FROM documentos WHERE id=?', r.id);
    }
    if (lineas.length) await A.crearDocumento(c, e.id, 'CC', fecha, lineas, u.id, { total: lineas.reduce((s, l) => s + l.debito, 0) }, 'Saldos iniciales', 'SALDO INICIAL');
    for (const bid of bancos.keys()) await db.run('UPDATE bancos SET saldo_inicial=?, fecha_inicial=? WHERE id=?', saldoBancoIni.get(bid) ?? 0, fecha, bid);
    await db.run('UPDATE empresas SET fecha_inicio=? WHERE id=?', fecha, e.id);
    return { ok: true };
  }, 'api_guardar_saldos_iniciales');

  app.post('/api/cuentas', async (c) => {
    await A.login(c);
    const e = await A.empresaActual(c);
    A.exige(c, 'contab');
    const d = await c.json<Row>();
    const cod = String(d.codigo || '').replace(/\D/g, '');
    if (cod.length < 4 || !String(d.nombre || '').trim()) return error('Código de 4 a 10 dígitos y nombre');
    const nat = '15679'.includes(cod[0]) ? 'D' : 'C';
    await db.run('INSERT INTO cuentas(empresa_id,codigo,nombre,naturaleza) VALUES(?,?,?,?) ON CONFLICT(empresa_id,codigo) DO UPDATE SET nombre=excluded.nombre',
      e.id, cod, String(d.nombre).trim(), nat);
    return { ok: true };
  }, 'api_cuenta');

  // ---------------------------------------------------------------- borrar registros maestros (si no tienen movimientos)
  const CUENTAS_DEL_SISTEMA = new Set(['110505', '110510', '111005', '112005', '130505', '135515', '135517', '143505', '220505', '236525', '236540', '310505', ...Object.values(A.CT)]);

  app.delete('/api/terceros/<int:tid>', async (c) => {
    await A.login(c);
    const e = await A.empresaActual(c);
    A.exige(c, 'maestros');
    const tid = Number(c.params.tid);
    const t = await db.get('SELECT * FROM terceros WHERE id=? AND empresa_id=?', tid, e.id);
    if (!t) abort(404);
    const n = Number((await db.get(`SELECT COUNT(DISTINCT d.id) n FROM documentos d LEFT JOIN asientos a ON a.documento_id=d.id WHERE d.empresa_id=? AND d.estado='activo'
      AND (d.tercero_id=? OR a.tercero_id=?)`, e.id, tid, tid))!.n);
    if (n) return error(`${t.nombre} tiene ${n} documento(s) registrados. Anúlelos primero si de verdad quiere borrarlo.`);
    await db.run('DELETE FROM terceros WHERE id=?', tid);
    return { ok: true };
  }, 'api_borrar_tercero');

  app.delete('/api/productos/<int:pid>', async (c) => {
    await A.login(c);
    const e = await A.empresaActual(c);
    A.exige(c, 'maestros');
    const pid = Number(c.params.pid);
    const pr = await db.get('SELECT * FROM productos WHERE id=? AND empresa_id=?', pid, e.id);
    if (!pr) abort(404);
    const re = new RegExp(`"producto_id":\\s*${pid}\\b`);
    const n = (await db.all("SELECT detalle FROM documentos WHERE empresa_id=? AND estado='activo' AND tipo IN ('FV','POS','FC')", e.id)).filter((d) => re.test(d.detalle || '')).length;
    if (n) return error(`${pr.nombre} aparece en ${n} factura(s). Anúlelas primero si de verdad quiere borrarlo.`);
    for (const d of await db.all("SELECT id FROM documentos WHERE empresa_id=? AND referencia='INV. INICIAL' AND observaciones LIKE ? ORDER BY id", e.id, `Inventario inicial: % de ${pr.nombre} a %`)) {
      await db.run('DELETE FROM asientos WHERE documento_id=?', d.id);
      await db.run('DELETE FROM documentos WHERE id=?', d.id);
    }
    await db.run('DELETE FROM productos WHERE id=?', pid);
    return { ok: true };
  }, 'api_borrar_producto');

  app.delete('/api/cuentas/<codigo>', async (c) => {
    await A.login(c);
    const e = await A.empresaActual(c);
    A.exige(c, 'contab');
    const codigo = c.params.codigo;
    if (CUENTAS_DEL_SISTEMA.has(codigo)) return error(`La cuenta ${codigo} la usa el sistema para registrar ventas, compras, bancos o saldos iniciales. Se puede renombrar, pero no borrar.`);
    if (await db.get('SELECT 1 FROM bancos WHERE empresa_id=? AND cuenta=?', e.id, codigo)) return error(`La cuenta ${codigo} la usa una cuenta bancaria`);
    const n = Number((await db.get("SELECT COUNT(*) n FROM asientos a JOIN documentos d ON d.id=a.documento_id WHERE a.empresa_id=? AND a.cuenta=? AND d.estado='activo'", e.id, codigo))!.n);
    if (n) return error(`La cuenta ${codigo} tiene ${n} movimiento(s). No se puede borrar.`);
    await db.run('DELETE FROM cuentas WHERE empresa_id=? AND codigo=?', e.id, codigo);
    return { ok: true };
  }, 'api_borrar_cuenta');
}

/**
 * activos_app.py líneas 4414-4656: logo, datos de la empresa que editan los integrantes, código nuevo, aprendices de la
 * ficha, mover aprendiz de empresa, ver el libro de otro integrante, reiniciar libros y la empresa de ejemplo.
 */
import { randomBytes } from 'node:crypto';
import { db, type Row } from '@/lib/server/db';
import { pyDumpsAscii, pyDumps, pyRound } from '@/lib/server/py';
import { abort, error, json, type Ctx } from '@/lib/server/taller-app';
import { ahora, hoy, type Activos } from './base';
import { CAMPOS_EMPRESA, DOCDATOS, IMPRESION_DEF, TAMANOS_IMP } from './constantes';

const LOGO_TIPOS = ['data:image/png;base64,', 'data:image/jpeg;base64,', 'data:image/webp;base64,'];
const hex = (n: number) => randomBytes(n).toString('hex');

export function rutasEmpresa(A: Activos) {
  const { app } = A;
  const ponerSetting = (k: string, v: string) => db.run('INSERT INTO settings(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v', k, v);

  app.get('/api/empresa/logo', async (c) => {
    await A.login(c);
    const e = await A.empresaActual(c);
    const v = await A.setting(`logo_${A.gid(e)}`);
    if (!v) abort(404);
    const [tipo, datos] = v.slice(5).split(';base64,', 2);
    return new Response(new Uint8Array(Buffer.from(datos, 'base64')), { headers: { 'Content-Type': tipo, 'Cache-Control': 'private, max-age=31536000' } });
  }, 'api_logo_empresa');

  /** Cualquier integrante puede poner los datos reales de su empresa (el instructor deja un nombre genérico). */
  app.put('/api/empresa', async (c) => {
    await A.login(c);
    const e = await A.empresaActual(c);
    const d = await c.json<Row>();
    const sets = CAMPOS_EMPRESA.filter((k) => k in d).map((k) => [k, String(d[k] || '').trim()] as [string, string]);
    if (sets.some(([k, v]) => k === 'nombre' && !v)) return error('Escriba el nombre de la empresa');
    const g = A.gid(e);
    if ('logo' in d) {
      const lg = String(d.logo || '');
      if (lg && (!LOGO_TIPOS.some((t) => lg.startsWith(t)) || lg.length > 600000)) return error('El logo debe ser una imagen PNG o JPG de menos de 400 KB');
      if (lg) {
        await ponerSetting(`logo_${g}`, lg);
        await ponerSetting(`logo_v_${g}`, hex(4));
      } else await db.run('DELETE FROM settings WHERE k IN (?,?)', `logo_${g}`, `logo_v_${g}`);
    }
    if (d.docdatos && typeof d.docdatos === 'object' && !Array.isArray(d.docdatos)) {
      const x = await A.docdatosDe(e);
      for (const [k, v] of Object.entries(d.docdatos)) if ((DOCDATOS as readonly string[]).includes(k)) x[k] = String(v || '').trim().slice(0, 600);
      await ponerSetting(`docdatos_${g}`, pyDumpsAscii(x));
    }
    if (d.impresion && typeof d.impresion === 'object' && !Array.isArray(d.impresion)) {
      const imp = await A.impresionDe(e);
      for (const [k, v] of Object.entries(d.impresion)) if (k in IMPRESION_DEF && (TAMANOS_IMP as readonly string[]).includes(v as string)) imp[k] = v;
      await ponerSetting(`impresion_${g}`, pyDumpsAscii(imp));
    }
    if (sets.length) await db.run('UPDATE empresas SET ' + sets.map(([k]) => `${k}=?`).join(',') + ' WHERE id=? OR grupo_id=?', ...sets.map(([, v]) => v), g, g);
    return { ok: true };
  }, 'api_editar_mi_empresa');

  app.post('/api/instructor/empresas/<int:eid>/codigo', async (c) => {
    await A.instructor(c);
    await db.run('UPDATE empresas SET codigo=? WHERE id=?', await A.nuevoCodigo(), Number(c.params.eid));
    return { ok: true };
  }, 'api_nuevo_codigo');

  app.get('/api/instructor/usuarios', async (c) => {
    await A.instructor(c);
    return json(await db.all(`SELECT u.id, u.username, u.nombre, u.empresa_id, u.activo, u.ultimo, e.nombre empresa FROM users u LEFT JOIN empresas e ON e.id=u.empresa_id
      WHERE u.role='aprendiz' AND (u.empresa_id IS NULL OR e.ficha_id=?) ORDER BY (e.nombre IS NOT NULL), e.nombre, u.nombre NULLS FIRST, u.id`, await A.fichaActual(c)));
  }, 'api_todos_usuarios');

  /** Pone a un aprendiz en otra empresa (o lo deja sin empresa). Lo que registró antes se queda en su empresa anterior. */
  app.post('/api/instructor/usuarios/<int:uid>/empresa', async (c) => {
    await A.instructor(c);
    const uid = Number(c.params.uid);
    const destino = (await c.json<Row>()).empresa_id;
    if (destino && !(await db.get('SELECT 1 FROM empresas WHERE id=? AND grupo_id IS NULL', destino))) abort(404, 'Empresa no encontrada');
    if (!(await db.get("SELECT 1 FROM users WHERE id=? AND role='aprendiz'", uid))) abort(404, 'Aprendiz no encontrado');
    const antes = (await db.get('SELECT empresa_id FROM users WHERE id=?', uid))!.empresa_id;
    const nuevo = destino ? Math.trunc(Number(destino)) : null;
    if (nuevo !== antes) {
      await db.run("UPDATE users SET empresa_id=?, cargo='auxiliar' WHERE id=?", nuevo, uid);
      await A.asegurarAdmin(antes);
    }
    await A.asegurarAdmin(nuevo);
    return { ok: true };
  }, 'api_mover_usuario');

  app.post('/api/instructor/libro', async (c) => {
    const u = await A.instructor(c);
    const e = await A.empresaActual(c);
    const grupo = A.gid(e);
    const k = String((await c.json<Row>()).libro || 'plantilla');
    const integrante = async (soloAprendiz: boolean) => {
      const r = await db.get('SELECT id FROM users WHERE id=? AND empresa_id=?' + (soloAprendiz ? " AND role='aprendiz'" : ''), parseInt(k, 10), grupo);
      if (!r) abort(404, 'Integrante no encontrado');
      return r.id as number;
    };
    if (c.sesion.practica && e.ejercicio_id) { // dentro de la práctica: cambia de aprendiz sin salir de la práctica
      if (k === 'clave' || k === 'plantilla') delete c.sesion.practica_ver;
      else c.sesion.practica_ver = await integrante(true);
      return { ok: true };
    }
    delete c.sesion.practica;
    delete c.sesion.practica_ver;
    if (k === 'plantilla') c.sesion.empresa_id = grupo;
    else if (k === 'clave') c.sesion.empresa_id = await A.libroDe(grupo, u.id);
    else c.sesion.empresa_id = await A.libroDe(grupo, await integrante(false));
    return { ok: true };
  }, 'api_ver_libro');

  /** Vuelve a copiar la plantilla en el libro de un integrante. Se pierde lo que había registrado. */
  app.post('/api/instructor/reiniciar', async (c) => {
    await A.instructor(c);
    const e = await A.empresaActual(c);
    const grupo = A.gid(e);
    const lid = await A.libroDe(grupo, Math.trunc(Number((await c.json<Row>()).usuario_id || 0)) || 0, false);
    if (lid) {
      await A.vaciarLibro(lid);
      await A.clonarLibro(grupo, lid);
      await db.run('UPDATE empresas SET tocado=0 WHERE id=?', lid);
    }
    return { ok: true };
  }, 'api_reiniciar_libros');

  // ---------------------------------------------------------------- empresa de ejemplo
  /** Comercializadora con un mes de movimientos y su extracto, para practicar o mostrar en clase. */
  async function crearEmpresaEjemplo(c: Ctx, uid: number) {
    const n = Number((await db.get("SELECT COUNT(*) n FROM empresas WHERE nombre LIKE 'Papelería El Cuaderno%'"))!.n);
    const nombre = 'Papelería El Cuaderno SAS' + (n ? ` (${n + 1})` : '');
    const y = Number(hoy().slice(0, 4)), m = Number(hoy().slice(5, 7));
    const pm = m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`; // mes anterior completo
    const F = (d: number) => `${pm}-${String(d).padStart(2, '0')}`;
    const eid = (await db.run('INSERT INTO empresas(nombre,nit,direccion,ciudad,telefono,actividad,responsable_iva,fecha_inicio,creado) VALUES(?,?,?,?,?,?,?,?,?) RETURNING id',
      nombre, '901.456.789-3', 'Calle 10 # 5-21', 'Valledupar', '605 5801234', 'Comercio de papelería y útiles escolares', 1, F(1), ahora())).id;
    await db.run('UPDATE empresas SET codigo=? WHERE id=?', await A.nuevoCodigo(), eid);
    for (const [cod, nom, nat] of A.PUC) await db.run('INSERT INTO cuentas(empresa_id,codigo,nombre,naturaleza) VALUES(?,?,?,?)', eid, cod, nom, nat);
    const T: Record<string, number> = {};
    for (const [tipo, doc, nom] of [['cliente', '222222222222', 'Consumidor final'], ['cliente', '900.111.222-1', 'Colegio San José'],
      ['cliente', '1.065.432.100', 'Diana Molina'], ['cliente', '900.333.444-5', 'Colegio Santa Fe SAS'],
      ['proveedor', '800.555.666-7', 'Distribuidora La Economía SAS'], ['proveedor', '830.777.888-9', 'Papeles del Caribe SAS'],
      ['proveedor', '900.999.000-1', 'Inmobiliaria Centro SAS']]) {
      T[nom] = (await db.run('INSERT INTO terceros(empresa_id,tipo,doc,nombre) VALUES(?,?,?,?) RETURNING id', eid, tipo, doc, nom)).id;
    }
    const P: Record<string, number> = {};
    for (const [cod, nom, precio, costo] of [['CU100', 'Cuaderno 100 hojas', 6500, 3800], ['LAP12', 'Caja de lápices x12', 9800, 5600],
      ['RES500', 'Resma papel carta', 24000, 17500], ['MAR', 'Marcador borrable', 4200, 2300]] as [string, string, number, number][]) {
      P[cod] = (await db.run('INSERT INTO productos(empresa_id,codigo,nombre,precio,costo,iva,stock) VALUES(?,?,?,?,?,?,?) RETURNING id', eid, cod, nom, precio, costo, 19, 0)).id;
    }
    const bid = (await db.run('INSERT INTO bancos(empresa_id,nombre,numero,tipo,cuenta,saldo_inicial,fecha_inicial) VALUES(?,?,?,?,?,?,?) RETURNING id',
      eid, 'Bancolombia', '123-456789-01', 'Cuenta corriente', '111005', 35000000, F(1))).id;
    const inv = 200 * 3800 + 80 * 5600 + 60 * 17500 + 150 * 2300;
    const [didSi] = await A.crearDocumento(c, eid, 'CC', F(1), [
      { cuenta: '110505', concepto: 'Saldo inicial de caja', debito: 2500000 },
      { cuenta: '111005', banco_id: bid, concepto: 'Saldo inicial Bancolombia', debito: 35000000 },
      { cuenta: '143505', concepto: 'Inventario inicial de mercancías', debito: inv },
      { cuenta: '310505', concepto: 'Aporte de los socios', credito: 37500000 + inv }], uid, { total: 37500000 + inv }, 'Saldos iniciales', 'SALDO INICIAL');
    for (const [cod, st, cu] of [['CU100', 200, 3800], ['LAP12', 80, 5600], ['RES500', 60, 17500], ['MAR', 150, 2300]] as [string, number, number][]) {
      await A.kxEntrada(eid, P[cod], didSi, F(1), 'SI', 'Saldo inicial', st, st * cu);
    }
    const it = (cod: string, n: number) => ({ producto_id: P[cod], cantidad: n });
    await A.registrarVenta(c, eid, 'POS', { fecha: F(3), items: [it('CU100', 10), it('MAR', 6)], medio: 'efectivo', recibido: 120000 }, uid);
    await A.registrarVenta(c, eid, 'POS', { fecha: F(4), items: [it('LAP12', 3), it('CU100', 4)], medio: 'tarjeta', banco_id: bid }, uid);
    const [fv1] = await A.registrarVenta(c, eid, 'FV', { fecha: F(5), tercero_id: T['Colegio San José'], forma: 'credito', items: [it('CU100', 60), it('RES500', 10)] }, uid);
    await A.registrarTraslado(c, eid, { fecha: F(6), valor: 1800000, origen: 'efectivo', destino: 'banco', destino_banco: bid, concepto: 'Consignación del efectivo de caja' }, uid);
    const [fc1] = await A.registrarCompra(c, eid, { fecha: F(8), tercero_id: T['Papeles del Caribe SAS'], forma: 'credito', referencia: 'FE-2250',
      items: [{ producto_id: P.RES500, cantidad: 40, precio: 17500, iva: 19 }], retencion_pct: 2.5 }, uid);
    await A.registrarCompra(c, eid, { fecha: F(9), tercero_id: T['Inmobiliaria Centro SAS'], forma: 'contado', medio: 'banco', banco_id: bid,
      referencia: 'FE-8812', items: [{ cuenta: '512010', descripcion: 'Arriendo del local', cantidad: 1, precio: 1500000, iva: 0 }] }, uid);
    await A.registrarCobroPago(c, eid, 'RC', { fecha: F(12), tercero_id: T['Colegio San José'], valor: 500000, medio: 'banco', banco_id: bid, aplica_a: fv1, referencia: 'Transferencia' }, uid);
    await A.registrarVenta(c, eid, 'FV', { fecha: F(15), tercero_id: T['Diana Molina'], forma: 'contado', medio: 'transferencia', banco_id: bid, items: [it('LAP12', 10), it('MAR', 20)] }, uid);
    await A.registrarCobroPago(c, eid, 'CE', { fecha: F(20), tercero_id: T['Papeles del Caribe SAS'], valor: 600000, medio: 'banco', banco_id: bid, aplica_a: fc1, referencia: '0001', cheque: true }, uid);
    await A.registrarVenta(c, eid, 'FV', { fecha: F(27), tercero_id: T['Colegio Santa Fe SAS'], forma: 'contado', medio: 'transferencia', banco_id: bid, items: [it('RES500', 15)] }, uid);
    await A.registrarTraslado(c, eid, { fecha: F(28), valor: 700000, origen: 'efectivo', destino: 'banco', destino_banco: bid, concepto: 'Consignación del efectivo de caja' }, uid);
    // extracto: queda en tránsito la consignación del día 28 y el cheque del día 20 sin cobrar
    const filas: Row[] = [];
    for (const r of await A.libroBanco(bid, pm)) {
      if (r.ext_ref || (r.deb && r.fecha === F(28)) || r.doc.toUpperCase().startsWith('CH')) continue;
      const desc = r.doc.includes('CONS') ? 'Consignación en efectivo' : (r.cred ? 'Transferencia enviada' : 'Abono recibido') + ` - ${r.det}`;
      filas.push({ id: 'x' + hex(4), fecha: r.fecha, desc: desc.slice(0, 80), deb: r.cred, cred: r.deb });
    }
    const salidas = filas.reduce((s, f) => s + f.deb, 0);
    filas.push({ id: 'x' + hex(4), fecha: F(28), desc: 'GMF 4 x 1.000', deb: pyRound(salidas * 0.004), cred: 0 },
      { id: 'x' + hex(4), fecha: F(28), desc: 'Cuota de manejo', deb: 18000, cred: 0 },
      { id: 'x' + hex(4), fecha: F(28), desc: 'IVA cuota de manejo', deb: 3420, cred: 0 },
      { id: 'x' + hex(4), fecha: F(28), desc: 'Intereses cuenta', deb: 0, cred: 12000 },
      { id: 'x' + hex(4), fecha: F(28), desc: 'Consignación de otro cliente', deb: 0, cred: 250000, error: true });
    filas.sort((a, b) => (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : 0));
    await db.run('INSERT INTO extractos(empresa_id,banco_id,periodo,saldo_inicial,filas,publicado,actualizado) VALUES(?,?,?,?,?,?,?)', eid, bid, pm, 35000000, pyDumps(filas), 1, ahora());
    return eid;
  }

  Object.assign(A, { crearEmpresaEjemplo });
}

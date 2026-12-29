/** activos_app.py líneas 5972-6072: kárdex e inventario, estados financieros y el caso «Asesorías Contables El Progreso S.A.S.». */
import { db, type Row } from '@/lib/server/db';
import { pyRound } from '@/lib/server/py';
import { abort, json, type Ctx } from '@/lib/server/taller-app';
import { hoy, json as jl, type Activos } from './base';
import { cop } from './documentos';

const CASO_TERCEROS: [string, string, string][] = [
  ['proveedor', '800.111.222-1', 'Autos del Sur S.A.'], ['proveedor', '900.222.333-2', 'Tecnología Total S.A.S.'],
  ['proveedor', '900.333.444-3', 'Muebles y Oficinas S.A.S.'], ['proveedor', '900.444.555-4', 'POS Tecnología S.A.S.'],
  ['proveedor', '900.555.666-5', 'Papeles del Valle S.A.S.'], ['proveedor', '900.666.777-6', 'Transportes Rápidos del Centro'],
  ['proveedor', '830.777.888-7', 'Insumos Láser Ltda.'], ['proveedor', '900.888.999-8', 'Distribuidora Periféricos S.A.S.'],
  ['proveedor', '901.999.000-9', 'Carrocerías Frío S.A.S.'], ['proveedor', '79.456.123', 'Taller Automotriz El Piñón'],
  ['proveedor', '901.123.456-0', 'Nube Contable S.A.S. (licencias)'], ['proveedor', '899.999.061-9', 'Organismo de Tránsito'],
  ['proveedor', '860.002.400-2', 'Aseguradora Previsora'],
  ['cliente', '1.098.765.432', 'Juan Carlos Pérez Rojas'], ['cliente', '900.765.432-1', 'Constructora Horizonte S.A.S.'],
  ['cliente', '890.123.987-6', 'Supermercado La Economía S.A.S.'],
];
const CASO_PRODUCTOS: [string, string, number, number, number, string][] = [
  ['P01', 'Papel térmico 80 x 70 mm (paquete x 10 rollos)', 42_000, 120, 28_500, 'paquete'],
  ['P02', 'Tóner genérico para impresora láser', 68_000, 40, 45_000, 'unidad'],
  ['P03', 'Combo teclado y mouse inalámbrico', 35_000, 150, 22_000, 'unidad'],
  ['P04', 'Impresora térmica POS 80 mm', 390_000, 8, 250_000, 'unidad'],
];
const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export function rutasInventario(A: Activos) {
  const { app } = A;

  app.get('/api/kardex', async (c) => {
    await A.login(c);
    const e = await A.empresaActual(c);
    const q = c.args.get('producto_id');
    const pid = q && /^-?\d+$/.test(q) ? parseInt(q, 10) : null;
    const p = await A.productoDe(e.id, pid);
    const movs = (await db.all('SELECT k.*, d.numero, d.estado FROM kardex k LEFT JOIN documentos d ON d.id=k.documento_id WHERE k.producto_id=? ORDER BY k.id', pid))
      .map((m) => ({ ...m, capas: jl(m.capas || '[]', []) }));
    return json({ producto: A.sinImagen([p])[0], movimientos: movs, metodo: await A.metodoInv(e.id) });
  }, 'api_kardex');

  app.get('/api/inventario', async (c) => {
    await A.login(c);
    const e = await A.empresaActual(c);
    const prods = A.sinImagen(await db.all('SELECT * FROM productos WHERE empresa_id=? ORDER BY codigo NULLS FIRST, nombre, id', e.id));
    const s = await A.saldosEmpresa(e.id);
    return json({
      productos: prods, metodo: await A.metodoInv(e.id), cuenta_143505: s['143505'] ?? 0, deterioro_149905: -(s['149905'] ?? 0),
      suma_kardex: prods.reduce((t: number, p: Row) => t + (p.valor || 0), 0),
    });
  }, 'api_inventario');

  /** Estado de situación financiera y estado de resultados resumidos a una fecha. */
  app.get('/api/estados', async (c) => {
    await A.login(c);
    const e = await A.empresaActual(c);
    const hasta = c.args.get('hasta') || '9999-12-31';
    const desde = c.args.get('desde') || '0000-01-01';
    const nombres = Object.fromEntries((await db.all('SELECT codigo,nombre FROM cuentas WHERE empresa_id=?', e.id)).map((r) => [r.codigo, r.nombre]));
    const base = (extra: string) => `SELECT a.cuenta, SUM(a.debito)-SUM(a.credito) s FROM asientos a JOIN documentos d ON d.id=a.documento_id
      WHERE a.empresa_id=? AND d.estado='activo' AND a.fecha<=? ${extra} GROUP BY a.cuenta`;
    const saldos = async (q: string, ...args: unknown[]) => new Map((await db.all(q, ...args)).map((r) => [r.cuenta as string, (r.s as number) || 0]));
    const bal = await saldos(base(''), e.id, hasta);
    const res = await saldos(base('AND a.fecha>=?'), e.id, hasta, desde);
    const item = (cta: string, v: number) => ({ cuenta: cta, nombre: nombres[cta] ?? cta, valor: v });
    const orden = (m: Map<string, number>) => [...m].sort((a, b) => cmp(a[0], b[0]));
    const de = (m: Map<string, number>, f: (cta: string) => boolean, signo = 1) => orden(m).filter(([cta, v]) => f(cta) && Math.abs(v) > 0.5).map(([cta, v]) => item(cta, signo * v));
    const grupos = {
      corriente: de(bal, (x) => ['11', '12', '13', '14'].includes(x.slice(0, 2))),
      no_corriente: de(bal, (x) => ['15', '16', '17', '18', '19'].includes(x.slice(0, 2))),
      pasivo: de(bal, (x) => x[0] === '2', -1),
      patrimonio: de(bal, (x) => x[0] === '3', -1),
      ingresos: de(res, (x) => x[0] === '4', -1),
      costos: de(res, (x) => x[0] === '6' || x[0] === '7'),
      gastos: de(res, (x) => x[0] === '5'),
    };
    const suma = (m: Map<string, number>, f: (cta: string) => boolean) => [...m].filter(([cta]) => f(cta)).reduce((s, [, v]) => s + v, 0);
    const utilEjercicio = -suma(bal, (x) => '4567'.includes(x[0]));
    const ventasNetas = -suma(res, (x) => x.startsWith('41'));
    const costo = suma(res, (x) => '67'.includes(x[0]));
    const ub = ventasNetas - costo;
    return json({
      grupos, utilidad_ejercicio: utilEjercicio, ventas_netas: ventasNetas, costo_ventas: costo, utilidad_bruta: ub,
      margen_bruto: ventasNetas ? pyRound((ub / ventasNetas) * 100, 2) : null, utilidad_periodo: -suma(res, (x) => '4567'.includes(x[0])), desde, hasta,
    });
  }, 'api_estados');

  async function cargarCaso(c: Ctx, eid: number, uid: number, fecha: string) {
    for (const [tipo, doc, nom] of CASO_TERCEROS) {
      if (!(await db.get('SELECT 1 FROM terceros WHERE empresa_id=? AND nombre=?', eid, nom))) await db.run('INSERT INTO terceros(empresa_id,tipo,doc,nombre) VALUES(?,?,?,?)', eid, tipo, doc, nom);
    }
    for (const [cod, nom, precio, cant, cu, unidad] of CASO_PRODUCTOS) {
      if (await db.get('SELECT 1 FROM productos WHERE empresa_id=? AND codigo=?', eid, cod)) continue;
      const pid = (await db.run('INSERT INTO productos(empresa_id,codigo,nombre,precio,iva,unidad) VALUES(?,?,?,?,?,?) RETURNING id', eid, cod, nom, precio, 19, unidad)).id;
      const v = cant * cu;
      const [did] = await A.crearDocumento(c, eid, 'CC', fecha, [{ cuenta: '143505', concepto: `Inventario inicial ${nom}`, debito: v },
        { cuenta: '310505', concepto: `Aporte en mercancías ${nom}`, credito: v }], uid, { total: v }, `Inventario inicial: ${cant} ${unidad} de ${nom} a ${cop(cu)}`, 'INV. INICIAL');
      await A.kxEntrada(eid, pid, did, fecha, 'SI', 'Saldo inicial', cant, v);
    }
  }

  app.post('/api/instructor/caso/<int:eid>', async (c) => {
    const u = await A.instructor(c);
    const eid = Number(c.params.eid);
    const e = await db.get('SELECT * FROM empresas WHERE id=?', eid);
    if (!e) abort(404);
    await cargarCaso(c, eid, u.id, e.fecha_inicio || hoy());
    return { ok: true };
  }, 'api_cargar_caso');

  Object.assign(A, { cargarCaso });
}

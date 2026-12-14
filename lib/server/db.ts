import pg from 'pg';
import { AsyncLocalStorage } from 'node:async_hooks';
import { attachDatabasePool } from '@vercel/functions';

// Postgres devuelve BIGINT (COUNT, SUM de enteros) y NUMERIC como texto: los convertimos a número de JS.
pg.types.setTypeParser(20, (v) => Number(v));
pg.types.setTypeParser(1700, (v) => parseFloat(v));

export type Param = string | number | boolean | null | undefined | Date | Array<string | number>;
// Las filas vienen de SQL escrito a mano: el tipo exacto lo da cada consulta con db.get<T>().
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Row = Record<string, any>;

let pool: pg.Pool | null = null;

/** Pool de conexiones creado en el primer uso (así `next build` no necesita la base de datos). */
export function getPool(): pg.Pool {
  if (pool) return pool;
  const raw = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (!raw) throw new Error('Falta la variable DATABASE_URL (cadena de conexión de Postgres / Supabase)');
  // Supabase firma con su propia CA: TLS sin verificar la cadena (salvo en local).
  // Se quita sslmode de la URL porque en node-postgres sobrescribe la opción ssl.
  const url = new URL(raw);
  url.searchParams.delete('sslmode');
  const local = ['localhost', '127.0.0.1', '::1'].includes(url.hostname) || url.searchParams.has('host');
  pool = new pg.Pool({
    connectionString: url.toString(),
    ssl: process.env.DATABASE_SSL === 'disable' || local ? false : { rejectUnauthorized: false },
    max: Number(process.env.DATABASE_POOL_MAX || 5),
    idleTimeoutMillis: 5000,
    connectionTimeoutMillis: 10000,
  });
  // En Vercel (Fluid compute) cierra las conexiones inactivas antes de suspender la función.
  if (process.env.VERCEL) attachDatabasePool(pool);
  return pool;
}

const als = new AsyncLocalStorage<pg.PoolClient>();

// undefined -> NULL y booleanos -> 1/0 (las banderas son integer). '' se guarda tal cual, como en SQLite.
const norm = (v: unknown) => (v === undefined ? null : typeof v === 'boolean' ? +v : v);

/** Convierte placeholders `?` (posicionales) o `@nombre` (con un objeto) al formato $n de Postgres. */
function compile(sql: string, params: unknown[]) {
  const first = params[0];
  if (params.length === 1 && first && typeof first === 'object' && !Array.isArray(first) && !(first instanceof Date)) {
    const obj = first as Record<string, unknown>;
    const names: string[] = [];
    const text = sql.replace(/@(\w+)/g, (_, k: string) => {
      let i = names.indexOf(k);
      if (i < 0) i = names.push(k) - 1;
      return '$' + (i + 1);
    });
    return { text, values: names.map((k) => norm(obj[k])) };
  }
  let n = 0;
  return { text: sql.replace(/\?/g, () => '$' + ++n), values: params.map(norm) };
}

function query<T extends Row>(sql: string, params: unknown[]) {
  const client = als.getStore() ?? getPool();
  return client.query<T>(compile(sql, params));
}

export const db = {
  /** Primera fila o undefined. */
  async get<T extends Row = Row>(sql: string, ...params: unknown[]): Promise<T | undefined> {
    return (await query<T>(sql, params)).rows[0];
  },
  /** Todas las filas. */
  async all<T extends Row = Row>(sql: string, ...params: unknown[]): Promise<T[]> {
    return (await query<T>(sql, params)).rows;
  },
  /** Ejecuta; con RETURNING id devuelve ese id. */
  async run(sql: string, ...params: unknown[]): Promise<{ changes: number; id: number }> {
    const r = await query<{ id: number }>(sql, params);
    return { changes: r.rowCount ?? 0, id: r.rows[0]?.id };
  },
};

/**
 * Ejecuta fn en una transacción: todas las consultas con `db` dentro de fn usan la misma conexión.
 * Con lockId (id de empresa) toma un candado por empresa durante la transacción, para que los consecutivos
 * (facturas, comprobantes, pagos) y el costo promedio no se crucen entre peticiones simultáneas.
 */
export async function tx<T>(fn: () => Promise<T>, lockId?: number): Promise<T> {
  if (als.getStore()) return fn();
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    if (lockId) await client.query('SELECT pg_advisory_xact_lock(7231, $1)', [Number(lockId)]);
    const out = await als.run(client, fn);
    await client.query('COMMIT');
    return out;
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

export const round2 = (n: number | string) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

/** Schemas de Postgres: uno por base SQLite de la app anterior (ver docs/adr/0002). */
export type Taller = 'costos' | 'activos1' | 'activos2' | 'portal' | 'aula' | 'perfiles' | `t_${string}`;

/**
 * Ejecuta fn dentro de una transacción con `search_path` apuntando al schema del taller,
 * así las consultas portadas desde SQLite usan los nombres de tabla sin prefijo.
 * Las lecturas entre talleres se escriben con prefijo: `SELECT ... FROM costos.users`.
 */
export async function enTaller<T>(taller: Taller, fn: () => Promise<T>, lockId?: number): Promise<T> {
  if (!/^[a-z][a-z0-9_]{0,62}$/.test(taller)) throw new Error(`Schema no válido: ${taller}`);
  return tx(async () => {
    await db.run(`SET LOCAL search_path TO ${taller}, public`);
    return fn();
  }, lockId);
}

let nSavepoint = 0;
/**
 * `try: … except Exception: pass` de Python para consultas: si fn falla, deshace solo lo de fn (SAVEPOINT) y devuelve
 * `porDefecto`. En Postgres un error deja la transacción abortada; sin esto, una consulta que Flask ignoraba tumbaría
 * toda la petición.
 */
export async function intentar<T>(fn: () => Promise<T>, porDefecto: T): Promise<T> {
  if (!als.getStore()) {
    try {
      return await fn();
    } catch {
      return porDefecto;
    }
  }
  const sp = `sp_${++nSavepoint}`;
  await db.run(`SAVEPOINT ${sp}`);
  try {
    const out = await fn();
    await db.run(`RELEASE SAVEPOINT ${sp}`);
    return out;
  } catch {
    await db.run(`ROLLBACK TO SAVEPOINT ${sp}`);
    return porDefecto;
  }
}

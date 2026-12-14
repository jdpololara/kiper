/**
 * Carga las bases SQLite de la app Flask en Postgres (un schema por base, ADR-0002).
 *
 *   DATABASE_URL=<cadena de kiper-dev> node scripts/cargar-sqlite.ts <carpeta-con-las-.db> [--reemplazar]
 *
 * - Necesita Node 22.18 o superior (usa node:sqlite y ejecuta TypeScript sin compilar).
 * - Las tablas ya deben existir (supabase/migrations). Si una tabla tiene filas, se detiene;
 *   con --reemplazar la vacía antes (TRUNCATE ... RESTART IDENTITY).
 * - No corre contra kiper-prod salvo con --produccion (solo el día del corte).
 * - Las .db son datos personales: nunca las copies dentro del repo.
 */
import { DatabaseSync } from 'node:sqlite';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import pg from 'pg';

const BASES: Record<string, string> = {
  'taller_costos__taller.db': 'costos',
  'activos1__activos.db': 'activos1',
  'activos2__taller_a2.db': 'activos2',
  'portal__portal.db': 'portal',
  'aula__aula.db': 'aula',
  'perfiles__perfiles.db': 'perfiles',
};
const PROD_REF = 'kmyyjfarsfxdooiznvmj';

const args = process.argv.slice(2);
const carpeta = args.find((a) => !a.startsWith('--'));
const reemplazar = args.includes('--reemplazar');
const url = process.env.DATABASE_URL;
if (!carpeta || !url) {
  console.error('Uso: DATABASE_URL=... node scripts/cargar-sqlite.ts <carpeta-con-las-.db> [--reemplazar]');
  process.exit(1);
}
if (url.includes(PROD_REF) && !args.includes('--produccion')) {
  console.error('DATABASE_URL apunta a kiper-prod. Esto solo se hace el día del corte, con --produccion.');
  process.exit(1);
}

const q = (s: string) => '"' + s.replace(/"/g, '""') + '"';
const local = /@(localhost|127\.0\.0\.1)[:/]|host=\/tmp/.test(url);
const cliente = new pg.Client({ connectionString: url.replace(/[?&]sslmode=[^&]*/, ''), ssl: local ? false : { rejectUnauthorized: false } });
await cliente.connect();

let errores = 0;
for (const [archivo, schema] of Object.entries(BASES)) {
  const ruta = join(carpeta, archivo);
  if (!existsSync(ruta)) { console.error(`Falta ${ruta}`); errores++; continue; }
  const lite = new DatabaseSync(ruta, { readOnly: true });
  const tablas = (lite.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all() as { name: string }[]).map((r) => r.name);
  await cliente.query('BEGIN');
  try {
    for (const t of tablas) {
      const destino = `${schema}.${q(t)}`;
      const ya = Number((await cliente.query(`SELECT count(*) FROM ${destino}`)).rows[0].count);
      if (ya > 0) {
        if (!reemplazar) throw new Error(`${destino} ya tiene ${ya} filas (usa --reemplazar para vaciarla)`);
        await cliente.query(`TRUNCATE ${destino} RESTART IDENTITY`);
      }
      const cols = (lite.prepare(`PRAGMA table_info(${q(t)})`).all() as { name: string; pk: number; type: string }[]);
      const nombres = cols.map((c) => c.name);
      const filas = lite.prepare(`SELECT ${nombres.map(q).join(', ')} FROM ${q(t)}`).all() as Record<string, unknown>[];
      const porLote = Math.max(1, Math.floor(60000 / nombres.length));
      for (let i = 0; i < filas.length; i += porLote) {
        const lote = filas.slice(i, i + porLote);
        const valores: unknown[] = [];
        const tuplas = lote.map((f) => '(' + nombres.map((n) => { valores.push(f[n] instanceof Uint8Array ? Buffer.from(f[n] as Uint8Array) : f[n]); return '$' + valores.length; }).join(', ') + ')');
        await cliente.query(`INSERT INTO ${destino} (${nombres.map(q).join(', ')}) OVERRIDING SYSTEM VALUE VALUES ${tuplas.join(', ')}`, valores);
      }
      // Las columnas identity siguen después del id más alto cargado.
      // AUTOINCREMENT de SQLite nunca reutiliza ids: se respeta sqlite_sequence si es mayor que el máximo cargado.
      const pks = cols.filter((c) => c.pk);
      if (pks.length === 1 && /INT/i.test(pks[0].type)) {
        let seq = 0;
        try {
          seq = Number((lite.prepare('SELECT seq FROM sqlite_sequence WHERE name = ?').get(t) as { seq?: number } | undefined)?.seq ?? 0);
        } catch { /* la base no tiene tablas AUTOINCREMENT */ }
        await cliente.query(
          `SELECT setval(pg_get_serial_sequence($1, $2), greatest(coalesce(max(${q(pks[0].name)}), 0), $3::bigint, 1), greatest(coalesce(max(${q(pks[0].name)}), 0), $3::bigint) > 0) FROM ${destino}`,
          [destino, pks[0].name, seq]);
      }
      const n = Number((await cliente.query(`SELECT count(*) FROM ${destino}`)).rows[0].count);
      if (n !== filas.length) throw new Error(`${destino}: se cargaron ${n} de ${filas.length} filas`);
      if (filas.length) console.log(`${destino}: ${n} filas`);
    }
    await cliente.query('COMMIT');
    console.log(`== ${schema} listo (${tablas.length} tablas)`);
  } catch (e) {
    await cliente.query('ROLLBACK');
    console.error(`== ${schema} NO se cargó: ${(e as Error).message}`);
    errores++;
  } finally {
    lite.close();
  }
}
await cliente.end();
process.exit(errores ? 1 : 0);

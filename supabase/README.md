# Base de datos

Un schema de Postgres por cada base SQLite de la app Flask (ver `docs/adr/0002-un-schema-por-taller.md`).

## Migraciones
- `migrations/20261208*_schema_*.sql` salen de `scripts/sqlite_a_postgres.py`, que lee el esquema real de las `.db`.
- Se aplican primero en `kiper-dev` y, el día del corte, en `kiper-prod`.

## Cargar los datos de PythonAnywhere (solo kiper-dev hasta el corte)
1. En la consola Bash de PythonAnywhere, sacar una copia consistente de las siete bases a `kiper_datos.zip`
   (con `sqlite3 <db> ".backup ..."`). Descomprimirla **fuera** del repo.
2. Con Node 22.18 o superior y `npm install` hecho:
   ```bash
   DATABASE_URL='<cadena de kiper-dev, Session pooler o directa>' node scripts/cargar-sqlite.ts ~/kiper_datos
   ```
   Si las tablas ya tienen datos, agregar `--reemplazar`. El script se niega a correr contra `kiper-prod` sin `--produccion`.
3. El script compara el número de filas de cada tabla con la `.db` y deshace el schema completo si algo no cuadra.

Las `.db` y la carpeta `data/` son datos personales de aprendices: nunca van al repo.

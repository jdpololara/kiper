# Pruebas

- `node --test tests/*.test.ts`: pruebas unitarias (claves compatibles con werkzeug; necesita `python3` con `werkzeug` para los casos cruzados).
- `tests/contrato/*.py`: comparan la API nueva con la de Flask, petición por petición, sobre copias de los mismos datos.
  Es la prueba de que el frontend actual sigue funcionando: cada ruta portada debe dar el mismo código HTTP y el mismo JSON.
  Necesitan `pip install flask werkzeug`, un Postgres con las migraciones y la carga de `scripts/cargar-sqlite.ts`,
  y la app corriendo con `next start`. Las `.db` son datos personales: se preparan fuera del repo (por ejemplo en /tmp).

## Correr las pruebas de contrato
```bash
python3 tests/contrato/preparar.py <carpeta-con-las-.db> /tmp/cmp       # copias + usuarios de prueba
DATABASE_URL=<postgres local> node scripts/cargar-sqlite.ts /tmp/cmp/datos_pg --reemplazar
npm run build && DATABASE_URL=... SESSION_SECRET=... ARCHIVOS_DIR=/tmp/cmp/archivos_next npx next start -p 3100
python3 tests/contrato/portal.py ; python3 tests/contrato/costos.py
```
Diferencias conocidas y aceptadas:
- Ids con huecos: cuando una petición falla y se deshace, Postgres no devuelve los ids que ya usó (SQLite sí).
- `abort(403)` responde JSON `{"error": ...}` en vez de la página HTML de Flask.
- El respaldo del instructor descarga un JSON con las tablas en vez de la copia `.db`.

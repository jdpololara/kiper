# Pruebas

- `node --test tests/*.test.ts`: pruebas unitarias (claves compatibles con werkzeug; necesita `python3` con `werkzeug` para los casos cruzados).
- `tests/contrato/*.py`: comparan la API nueva con la de Flask, petición por petición, sobre copias de los mismos datos.
  Es la prueba de que el frontend actual sigue funcionando: cada ruta portada debe dar el mismo código HTTP y el mismo JSON.
  Necesitan `pip install flask werkzeug`, un Postgres con las migraciones y la carga de `scripts/cargar-sqlite.ts`,
  y la app corriendo con `next start`. Las `.db` son datos personales: se preparan fuera del repo (por ejemplo en /tmp).

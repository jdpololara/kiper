# ADR-0002: Un schema de Postgres por cada base SQLite

Estado: aceptada (8 dic 2026).

## Decisión
Cada base SQLite de la app anterior pasa a un schema: `costos` (taller.db), `activos1` (activos.db),
`activos2` (taller_a2.db), `portal` (portal.db), `aula` (aula.db), `perfiles` (perfiles.db).
Los talleres copia del portal usan `t_<slug>`. El código fija `search_path` con `enTaller()`.

## Consecuencias
- El SQL portado conserva los nombres de tabla sin prefijo.
- Las lecturas entre talleres (portal, perfiles, SSO) se escriben con prefijo de schema.
- Los schemas no se exponen en la Data API de Supabase: el navegador nunca consulta la base directamente.

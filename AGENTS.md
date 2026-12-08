<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Kiper · reglas para agentes

Kiper es el portal de talleres de práctica contable de Jose David Polo Lara (instructor SENA, docente TdeA).
Lo usan aprendices reales todos los días. Este repo reemplaza a la app Flask de PythonAnywhere
(`kiper.pythonanywhere.com`), que sigue siendo producción hasta el corte.

## Mapa
| Ruta en kiper.in | Qué es | Código nuevo | Código anterior (referencia) | Schema Postgres |
|---|---|---|---|---|
| `/` | Portal: entrada única, tarjetas de talleres | `app/page.tsx` | `legacy/portal/` | `portal` |
| `/costos/` | Taller de Costos II | `app/costos/` | `legacy/taller_costos/` | `costos` |
| `/activos/` | Taller Activos I | `app/activos/` | `legacy/activos1/` | `activos1` |
| `/activos2/` | Taller Activos II (mismo programa que Activos I) | `app/activos2/` | `legacy/activos2/` | `activos2` |
| compartido | Aula (entregas, notas) y perfiles | `lib/` | `aula_comun.py`, `perfiles.py` | `aula`, `perfiles` |

- `legacy/` es el código Flask tal como corría el 8 dic 2026, sin datos. Es de **solo lectura**: se usa para portar, no se edita.
- La API nueva vive en `app/**/api/**/route.ts` y debe responder el **mismo JSON** que la ruta Flask equivalente,
  para que el frontend actual (JS sin framework, `legacy/*/static/`) funcione mientras se pasa a React.
- Base de datos: `lib/server/db.ts`. Usa `enTaller('activos1', async () => …)` y SQL con placeholders `?`.

## Reglas
1. Nunca push directo a `main`. Rama `cambio/<tema>` + pull request. Vercel publica una preview por rama.
2. Cambios de tablas solo con archivos nuevos en `supabase/migrations/`, aplicados primero en `kiper-dev`.
3. Nunca usar credenciales de `kiper-prod` desde una sesión de agente. Producción cambia solo con el merge a `main`.
4. Nunca subir datos reales (`*.db`, `data/`, PDFs de aprendices) al repo: son datos personales.
5. Al terminar un cambio, dar a Jose David el enlace de la preview y una lista corta de qué probar.
6. Decisiones de arquitectura: `docs/adr/`. Términos del dominio: `GLOSSARY.md`.

## Entornos
| Vercel | Rama | Supabase |
|---|---|---|
| Production | `main` → kiper.in | `kiper-prod` (sa-east-1) |
| Preview | cualquier otra rama | `kiper-dev` (sa-east-1) |
| Development | `npm run dev` | `kiper-dev` |

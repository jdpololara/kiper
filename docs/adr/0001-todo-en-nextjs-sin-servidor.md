# ADR-0001: Todo en Next.js sobre Vercel, sin servidor Python

Estado: aceptada (8 dic 2026).

## Contexto
Kiper corría como un solo proceso Flask en PythonAnywhere, con bases SQLite y archivos en disco.
Se evaluó mantener Flask como función Python en Vercel detrás de un frontend Next.js.

## Decisión
Se porta todo a Next.js (TypeScript): la API pasa a Route Handlers y el frontend pasa a React.
No queda código Python en producción. El estado vive en Supabase (Postgres y Storage).

## Consecuencias
- Hay que reescribir la lógica de los talleres (~35.000 líneas de Python en `legacy/`).
- Para avanzar sin romper a los aprendices, cada ruta nueva responde el mismo JSON que la ruta Flask,
  y el frontend actual se sirve tal cual hasta que cada pantalla pase a React.
- PythonAnywhere sigue siendo producción hasta que los cuatro módulos (portal, Costos, Activos I y II) estén portados.

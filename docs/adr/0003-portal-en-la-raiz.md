# ADR-0003: El portal en la raíz de kiper.in

Estado: aceptada (8 dic 2026), por decisión de Jose David.

## Decisión
Todo queda en `kiper.in`. El portal es la entrada principal (`/`). Los talleres se abren desde el portal:
`/costos/`, `/activos/`, `/activos2/` y `/t/<slug>/`. Polo y Kiper Educativo dejan de usarse.

## Consecuencias
- Costos pasa de `/` a `/costos/`; las rutas viejas de Costos redirigen durante un tiempo.
- `kiper.in`, `www.kiper.in` se pasan del proyecto Vercel `polo` a `kiper` el día del corte; `educativo.kiper.in` se quita.

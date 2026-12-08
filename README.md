# Kiper · Talleres contables

Portal de talleres de práctica contable (Costos II, Activos I, Activos II) para aprendices del SENA y estudiantes del TdeA.
Next.js 16 en Vercel, datos en Supabase (Postgres + Storage). Reemplaza a la app Flask de PythonAnywhere.

- Reglas y mapa del código: [AGENTS.md](AGENTS.md)
- Decisiones: [docs/adr/](docs/adr/)
- Código anterior, solo como referencia para portar: [legacy/](legacy/)

## Desarrollo
```bash
npm install
cp .env.example .env.local   # valores de kiper-dev
npm run dev                  # http://localhost:3000
```

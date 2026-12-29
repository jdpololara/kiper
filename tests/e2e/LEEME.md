# Pruebas en el navegador (Chrome automático)

Corren contra `next start` en `localhost:3100` con la copia local de los datos que deja `tests/contrato/preparar.py`
(usuario de prueba `zz_instr`). Necesitan Playwright para Python y Google Chrome.

- `humo.py`: entra a Activos II y recorre los menús de los módulos; falla si la página lanza errores o hay respuestas 5xx.
- `storage_falso.py`: imita las rutas de Supabase Storage en `127.0.0.1:54321`. Para las pruebas de subidas grandes,
  arranque Next con `NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321 SUPABASE_SECRET_KEY=falsa`.
- `subida_grande.py`: sube un PDF de 6 MB por documentos de taller (pasa por `public/comun/subidas.js`) y lo vuelve a bajar.
- `subida_casos.py`: un archivo chico sigue el camino de siempre y una referencia falsificada se rechaza.

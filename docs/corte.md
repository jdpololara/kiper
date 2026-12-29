# Corte: de PythonAnywhere a Vercel + Supabase

Guía para pasar kiper de `kiper.pythonanywhere.com` (Flask + SQLite) a Vercel + Supabase en `kiper.in`.
PythonAnywhere queda intacto hasta el final: si algo sale mal, se vuelve a él.

## Qué se mueve

| Qué | En PythonAnywhere (`/home/kiper/`) | Destino |
|---|---|---|
| Costos | `taller_costos/data/taller.db`, `data/imagenes/` | schema `costos`, bucket `costos/imagenes/` |
| Activos I | `activos1/data/activos.db`, `data/firmas_docs/`, `data/correo/`, `data/archivo/` | schema `activos1`, bucket `activos1/…` |
| Activos II | `activos2/data/taller_a2.db` y las mismas tres carpetas | schema `activos2`, bucket `activos2/…` |
| Portal | `portal/data/portal.db` | schema `portal` |
| Aula común | `aula/aula.db`, `aula/archivos/` | schema `aula`, bucket `aula` |
| Perfiles | `perfiles/perfiles.db` | schema `perfiles` |

La lista exacta está en `scripts/corte/mapa.py`.

## Herramientas

- **Acción de GitHub «Cargar desde PythonAnywhere»** (`.github/workflows/cargar-desde-pythonanywhere.yml`), en este orden:
  1. Con destino `prod`, puede desactivar la app de PythonAnywhere.
  2. Baja las bases y los archivos con la API de PythonAnywhere.
  3. Si se marca, crea las tablas (`supabase/migrations/`).
  4. Carga las bases (`scripts/cargar-sqlite.ts`).
  5. Sube los archivos a Storage.
  6. Verifica tabla por tabla y archivo por archivo, y falla si algo no coincide.
- Las claves son secretos del repo (**Settings → Secrets and variables → Actions**):

| Secreto | Qué es | Cuándo |
|---|---|---|
| `PA_API_TOKEN` | PythonAnywhere → Account → API Token | ya, para el ensayo |
| `PA_USERNAME` | usuario de PythonAnywhere (`kiper`) | ya |
| `PA_HOST` | `www.pythonanywhere.com` (o `eu.pythonanywhere.com`) | ya |
| `DEV_DATABASE_URL`, `DEV_SUPABASE_SECRET_KEY` | cadena de conexión y clave secreta de kiper-dev (las mismas de Vercel para Preview) | ya, para el ensayo |
| `PROD_DATABASE_URL`, `PROD_SUPABASE_SECRET_KEY` | las de kiper-prod (las de Vercel para Production) | antes del corte |

  Opcional: la variable `PA_DOMINIO` si la app web de PythonAnywhere no se llama `kiper.pythonanywhere.com`.

## Ensayo (se puede repetir cuantas veces haga falta)

1. Actions → **Cargar desde PythonAnywhere** → Run workflow: destino `dev`, sin migraciones.
2. Si termina en verde, kiper-dev tiene una copia fresca de los datos reales y las previews la muestran.
3. Anotar cuánto tardó cada paso: así se calcula la ventana del corte.

Ensayo local del 29 de diciembre de 2026, con las copias del 8 de diciembre:
- Las 11 migraciones crearon desde cero las 139 tablas.
- La carga dejó las 33.919 filas iguales a SQLite, con los contadores de id al día.
- Las pruebas de contrato y de navegador pasaron sobre esa base (`tests/contrato`, `tests/e2e`).
- En local tarda segundos. Contra Supabase dependerá de la red: el ensayo en `dev` dará el tiempo real.

## El día del corte

Elegir un momento sin aprendices trabajando. Calcular unos 30 minutos más lo que tardó el ensayo.

1. **Avisar** que el sistema estará fuera de servicio un rato.
2. **Revisar** que kiper-prod esté activo (panel de Supabase) y que `https://kiper-alpha.vercel.app/api/health` responda `"db":"ok"`.
3. **Correr la acción** con:
   - destino `prod`;
   - **Crear las tablas** marcado (kiper-prod está vacío);
   - **Desactivar PythonAnywhere** marcado;
   - confirmar `CORTE`.

   Desde ese momento nadie escribe en la base vieja.
4. Si la acción termina en verde, **probar en `https://kiper-alpha.vercel.app`**:
   - entrar al portal, a Costos, a Activos I y a Activos II con un instructor y con un aprendiz;
   - abrir un documento con archivo adjunto;
   - registrar algo de prueba y anularlo.
5. **Apuntar kiper.in a Vercel:**
   - En Vercel, agregar `kiper.in` y `www.kiper.in` al proyecto: muestra los registros DNS exactos.
   - En Spaceship (kiper.in → DNS), crear esos dos registros. Normalmente son un `A` de `@` a la IP de Vercel y un `CNAME` de `www` a `cname.vercel-dns.com`.
   - Esperar a que Vercel marque el dominio como válido. El certificado HTTPS sale solo.
6. **Dirección vieja:** en PythonAnywhere se puede reactivar la app con un aviso y el enlace a `kiper.in`, o dejarla desactivada.
7. **Revisar los días siguientes:** los errores en Vercel y que el cron diario mantenga activo kiper-prod (`/api/health` con `"api":"ok"`).

## Si algo sale mal

- **Antes de cambiar el DNS:**
  1. Reactivar la app en PythonAnywhere (Web → **Enable**, o la API `.../webapps/<dominio>/enable/`).
  2. Todo sigue como antes: no se perdió nada, porque PythonAnywhere no se modificó.
  3. Corregir y repetir. Correr la acción otra vez reemplaza los datos de kiper-prod.
- **Después de cambiar el DNS:**
  1. Quitar los registros de Vercel en Spaceship (o volverlos a como estaban).
  2. Reactivar PythonAnywhere.
  3. Lo que se haya escrito en Vercel mientras tanto queda solo en kiper-prod: hay que mirarlo antes de repetir el corte.

## Después del corte

- PythonAnywhere se puede dar de baja cuando pasen unas semanas sin problemas. Antes, guardar un respaldo de las `.db` y las carpetas fuera del repo: son datos personales.
- Fase 6: pasar las pantallas a React, por partes.

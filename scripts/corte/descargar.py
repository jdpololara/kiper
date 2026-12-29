"""Baja de PythonAnywhere, con su API, las bases SQLite y las carpetas de archivos de kiper.

  PA_API_TOKEN=… PA_USERNAME=kiper [PA_HOST=www.pythonanywhere.com] python3 scripts/corte/descargar.py <carpeta-salida>

Deja <salida>/bases/<nombre>.db (los nombres que espera scripts/cargar-sqlite.ts) y <salida>/archivos/<bucket>/<ruta>.
Una carpeta que no existe en PythonAnywhere se salta (no todas las apps tienen todas). Las .db son datos personales:
la salida nunca va dentro del repo.
"""
import json, os, sys, time, urllib.error, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor
sys.path.insert(0, os.path.dirname(__file__))
from mapa import BASES, CARPETAS

TOKEN, USUARIO = os.environ['PA_API_TOKEN'], os.environ['PA_USERNAME']
HOST = os.environ.get('PA_HOST') or 'www.pythonanywhere.com'
API = os.environ.get('PA_API') or f'https://{HOST}/api/v0/user/{USUARIO}/files/path'
RAIZ = f'/home/{USUARIO}'
salida = sys.argv[1]

def pedir(ruta, intentos=4):
    url = API + urllib.parse.quote(ruta)
    for i in range(intentos):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={'Authorization': f'Token {TOKEN}'}), timeout=120) as r:
                return r.read(), r.headers.get('Content-Type', '')
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return None, ''
            if e.code < 500 and e.code != 429:
                raise SystemExit(f'PythonAnywhere respondió {e.code} para {ruta}: revise PA_API_TOKEN, PA_USERNAME y PA_HOST')
        except urllib.error.URLError:
            pass
        time.sleep(2 * (i + 1))
    raise SystemExit(f'No se pudo bajar {ruta} después de {intentos} intentos')

def listar(carpeta):
    """Archivos de una carpeta y sus subcarpetas: la API devuelve un JSON {nombre: {type, url}} para cada carpeta."""
    datos, tipo = pedir(carpeta.rstrip('/') + '/')
    if datos is None:
        return []
    contenido = json.loads(datos)
    out = []
    for nombre, info in sorted(contenido.items()):
        ruta = f"{carpeta.rstrip('/')}/{nombre}"
        if info.get('type') == 'directory':
            out += listar(ruta)
        else:
            out.append(ruta)
    return out

def guardar(ruta_pa, destino):
    datos, _ = pedir(ruta_pa)
    if datos is None:
        return 0
    os.makedirs(os.path.dirname(destino), exist_ok=True)
    with open(destino, 'wb') as f:
        f.write(datos)
    return len(datos)

t0 = time.time()
faltan = []
for rel, nombre in BASES.items():
    n = guardar(f'{RAIZ}/{rel}', os.path.join(salida, 'bases', nombre))
    print(f'base {rel}: {n:,} bytes' if n else f'FALTA la base {rel}')
    if not n:
        faltan.append(rel)
trabajos = []
for rel, (bucket, prefijo) in CARPETAS.items():
    archivos = listar(f'{RAIZ}/{rel}')
    print(f'carpeta {rel}: {len(archivos)} archivos')
    for a in archivos:
        clave = a[len(f'{RAIZ}/{rel}/'):]
        trabajos.append((a, os.path.join(salida, 'archivos', bucket, prefijo, clave)))
with ThreadPoolExecutor(8) as ex:
    total = sum(ex.map(lambda t: guardar(*t), trabajos))
print(f'{len(trabajos)} archivos, {total:,} bytes, en {time.time() - t0:.0f} s')
if faltan:
    raise SystemExit('Faltan bases: ' + ', '.join(faltan))

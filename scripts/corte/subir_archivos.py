"""Sube a Supabase Storage los archivos que bajó descargar.py (<carpeta>/archivos/<bucket>/<ruta>), reemplazando.

  SUPABASE_URL=https://<ref>.supabase.co SUPABASE_SECRET_KEY=… python3 scripts/corte/subir_archivos.py <carpeta>
"""
import mimetypes, os, sys, time, urllib.error, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor

URL = os.environ['SUPABASE_URL'].rstrip('/')
CLAVE = os.environ['SUPABASE_SECRET_KEY']
base = os.path.join(sys.argv[1], 'archivos')

def subir(local):
    rel = os.path.relpath(local, base).replace(os.sep, '/')
    bucket, clave = rel.split('/', 1)
    url = f'{URL}/storage/v1/object/{urllib.parse.quote(bucket)}/{urllib.parse.quote(clave)}'
    with open(local, 'rb') as f:
        datos = f.read()
    tipo = mimetypes.guess_type(clave)[0] or 'application/octet-stream'
    for i in range(4):
        try:
            req = urllib.request.Request(url, data=datos, method='POST', headers={
                'apikey': CLAVE, 'Authorization': f'Bearer {CLAVE}', 'Content-Type': tipo, 'x-upsert': 'true'})
            urllib.request.urlopen(req, timeout=120).read()
            return rel, None
        except urllib.error.HTTPError as e:
            if e.code < 500 and e.code != 429:
                return rel, f'{e.code} {e.read()[:200]!r}'
        except urllib.error.URLError as e:
            err = str(e)
        time.sleep(2 * (i + 1))
    return rel, 'no respondió'

archivos = [os.path.join(r, f) for r, _, fs in os.walk(base) for f in fs] if os.path.isdir(base) else []
t0 = time.time()
with ThreadPoolExecutor(8) as ex:
    malos = [(r, e) for r, e in ex.map(subir, archivos) if e]
for r, e in malos:
    print('FALLÓ', r, e)
print(f'{len(archivos) - len(malos)} de {len(archivos)} archivos subidos en {time.time() - t0:.0f} s')
if malos:
    raise SystemExit(1)

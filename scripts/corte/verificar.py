"""Compara, tabla por tabla, las filas de cada SQLite con las de Postgres, y cuenta los archivos en Storage.

  DATABASE_URL=… [SUPABASE_URL=… SUPABASE_SECRET_KEY=…] python3 scripts/corte/verificar.py <carpeta>
Sale con error si alguna tabla no coincide o falta algún archivo.
"""
import json, os, sqlite3, subprocess, sys, urllib.request
sys.path.insert(0, os.path.dirname(__file__))
from mapa import SCHEMAS

carpeta = sys.argv[1]
URL_DB = os.environ['DATABASE_URL']

def psql(sql):
    r = subprocess.run(['psql', URL_DB, '-At', '-v', 'ON_ERROR_STOP=1', '-c', sql], capture_output=True, text=True)
    if r.returncode:
        raise SystemExit(f'psql: {r.stderr.strip()}')
    return r.stdout.strip()

malas, tablas, filas = 0, 0, 0
for nombre, schema in SCHEMAS.items():
    lite = sqlite3.connect(os.path.join(carpeta, 'bases', nombre))
    for (t,) in lite.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name"):
        n = lite.execute(f'SELECT count(*) FROM "{t}"').fetchone()[0]
        m = psql(f'SELECT count(*) FROM {schema}."{t}"')
        tablas += 1; filas += n
        if str(n) != m:
            malas += 1
            print(f'NO COINCIDE {schema}.{t}: SQLite {n}, Postgres {m}')
print(f'bases: {tablas} tablas, {filas:,} filas, {malas} tablas que no coinciden')

faltan = 0
URL, CLAVE = os.environ.get('SUPABASE_URL', '').rstrip('/'), os.environ.get('SUPABASE_SECRET_KEY')
base = os.path.join(carpeta, 'archivos')
if URL and CLAVE and os.path.isdir(base):
    def listar(bucket, prefijo):
        req = urllib.request.Request(f'{URL}/storage/v1/object/list/{bucket}', method='POST',
                                     data=json.dumps({'prefix': prefijo, 'limit': 100000}).encode(),
                                     headers={'apikey': CLAVE, 'Authorization': f'Bearer {CLAVE}', 'Content-Type': 'application/json'})
        return {x['name'] for x in json.load(urllib.request.urlopen(req, timeout=60)) if x.get('id')}
    vistos = {}
    for r, _, fs in os.walk(base):
        for f in fs:
            rel = os.path.relpath(os.path.join(r, f), base).replace(os.sep, '/')
            bucket, clave = rel.split('/', 1)
            prefijo, _, nom = clave.rpartition('/')
            k = (bucket, prefijo + '/' if prefijo else '')
            if k not in vistos:
                vistos[k] = listar(*k)
            if nom not in vistos[k]:
                faltan += 1
                print('FALTA en Storage', rel)
    print(f'archivos: {sum(len(fs) for _, _, fs in os.walk(base))} locales, {faltan} que faltan en Storage')
if malas or faltan:
    raise SystemExit(1)

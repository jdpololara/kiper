# Compara el Taller de Costos Flask (legacy/taller_costos, con todos sus módulos) con /costos/ de Next.js.
# Preparación: igual que tests/contrato/portal.py (CMP_DIR con el código y las copias .db; usuarios zz_instr / zz_ap
# con clave prueba-123; Postgres cargado desde esas mismas copias; `next start` en NEXT_URL con ARCHIVOS_DIR).
import io, json, os, re, sqlite3, sys, urllib.request, http.cookiejar, uuid

AQUI = os.path.dirname(os.path.abspath(__file__))
CMP = os.environ.get('CMP_DIR', '/tmp/cmp')
NEXT = os.environ.get('NEXT_URL', 'http://localhost:3100')
sys.path.insert(0, CMP + '/taller_costos'); os.chdir(CMP + '/taller_costos')
import app as costos  # noqa: E402

TS = re.compile(r'^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\+00:00$|^\d{4}-\d\d-\d\d \d\d:\d\d(:\d\d)?$')

def norm(x, k=None):
    if isinstance(x, dict):
        return {kk: norm(v, kk) for kk, v in x.items()}
    if isinstance(x, list):
        return [norm(v) for v in x]
    if isinstance(x, str):
        if TS.match(x): return '<ts>'
        if k == 'codigo' and re.fullmatch(r'[A-Z0-9]{6}', x): return '<cod>'
        if k == 'logo_v' and x: return '<logo>'
        x = re.sub(r'\(\d{4}-\d\d-\d\d \d\d:\d\d UTC\)', '(<ts> UTC)', x)
    if isinstance(x, float) and x.is_integer(): return int(x)
    return x

class Lado:
    def __init__(s, nombre): s.nombre = nombre
class Flask(Lado):
    def __init__(s):
        super().__init__('flask'); s.c = costos.app.test_client()
    def req(s, m, ruta, datos=None, files=None):
        if files: r = s.c.open(ruta, method=m, data={**(datos or {}), **{k: (io.BytesIO(v[1]), v[0]) for k, v in files.items()}}, content_type='multipart/form-data')
        else: r = s.c.open(ruta, method=m, json=datos) if datos is not None else s.c.open(ruta, method=m)
        return r.status_code, r.get_json(silent=True), r.headers.get('Content-Type', ''), r.data
class Next(Lado):
    def __init__(s):
        super().__init__('next'); s.jar = http.cookiejar.CookieJar()
        class NoRedir(urllib.request.HTTPRedirectHandler):
            def redirect_request(self, *a, **k): return None
        s.op = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(s.jar), NoRedir)
    def req(s, m, ruta, datos=None, files=None):
        headers = {}
        if files:
            b = uuid.uuid4().hex; partes = []
            for k, v in (datos or {}).items(): partes.append(f'--{b}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode())
            for k, (fn, cont) in files.items(): partes.append(f'--{b}\r\nContent-Disposition: form-data; name="{k}"; filename="{fn}"\r\nContent-Type: application/octet-stream\r\n\r\n'.encode() + cont + b'\r\n')
            cuerpo = b''.join(partes) + f'--{b}--\r\n'.encode(); headers['Content-Type'] = f'multipart/form-data; boundary={b}'
        elif datos is not None:
            cuerpo = json.dumps(datos).encode(); headers['Content-Type'] = 'application/json'
        else: cuerpo = None
        r = urllib.request.Request(NEXT + '/costos' + ruta, method=m, data=cuerpo, headers=headers)
        try: resp = s.op.open(r)
        except urllib.error.HTTPError as e: resp = e
        data = resp.read()
        try: j = json.loads(data)
        except Exception: j = None
        return resp.status, j, resp.headers.get('Content-Type', ''), data

F, N = Flask(), Next()
fallas, total = 0, 0
def contenido_zip(data):
    """Archivos de un .zip/.xlsx sin fechas internas; en el XML de Excel 4.0 y 4 son el mismo número."""
    import zipfile
    try: z = zipfile.ZipFile(io.BytesIO(data))
    except Exception: return data
    return {n: re.sub(rb'<v>(-?\d+)\.0</v>', rb'<v>\1</v>', z.read(n)) for n in sorted(z.namelist())}

def texto_html(data):
    return re.sub(r'\s+', ' ', re.sub(r'<[^>]+>', ' ', data.decode('utf-8', 'replace'))).strip()

def comparar(nombre, m, ruta, datos=None, files=None, solo_estado=False, binario=False, zip_=False, html=False, ruta_next=None):
    global fallas, total
    a, b = F.req(m, ruta, datos, files), N.req(m, ruta_next or ruta, datos, files)
    total += 1
    if zip_: ok = a[0] == b[0] and contenido_zip(a[3]) == contenido_zip(b[3])
    elif html: ok = a[0] == b[0] and texto_html(a[3]) == texto_html(b[3])
    elif binario: ok = a[0] == b[0] and a[3] == b[3]
    elif solo_estado or (a[0] >= 400 and (a[1] is None)): ok = a[0] == b[0]
    else: ok = a[0] == b[0] and norm(a[1]) == norm(b[1])
    if not ok and (zip_ or html):
        fallas += 1
        ta, tb = (texto_html(a[3]), texto_html(b[3])) if html else (repr(contenido_zip(a[3]))[:4000], repr(contenido_zip(b[3]))[:4000])
        i = next((k for k in range(min(len(ta), len(tb))) if ta[k] != tb[k]), min(len(ta), len(tb)))
        print(f'DIFF {nombre}: {m} {ruta}  flask={a[0]} next={b[0]}\n   flask …{ta[max(0,i-200):i+200]}\n   next  …{tb[max(0,i-200):i+200]}')
    elif not ok:
        fallas += 1
        da, db_ = json.dumps(norm(a[1]), ensure_ascii=False, sort_keys=True), json.dumps(norm(b[1]), ensure_ascii=False, sort_keys=True)
        i = next((k for k in range(min(len(da), len(db_))) if da[k] != db_[k]), min(len(da), len(db_)))
        print(f'DIFF {nombre}: {m} {ruta}  flask={a[0]} next={b[0]}\n   flask …{da[max(0,i-150):i+150]}\n   next  …{db_[max(0,i-150):i+150]}')
    return a, b

lite = sqlite3.connect(CMP + '/taller_costos/data/taller.db'); lite.row_factory = sqlite3.Row
cid = lite.execute("select company_id from users where username='zz_ap'").fetchone()[0]
ej = lite.execute("select id from exercises where company_id=? order by id limit 1", (cid,)).fetchone()
eid = ej[0] if ej else None
otra = lite.execute("select id from companies where id<>? order by id limit 1", (cid,)).fetchone()[0]
hid = lite.execute("select id from history where company_id=? and snapshot is not null order by id desc limit 1", (cid,)).fetchone()
print(f'empresa {cid}, ejercicio {eid}, otra empresa {otra}')

# ---- sin sesión
comparar('estado anónimo', 'GET', '/api/estado')
comparar('empresas sin sesión', 'GET', '/api/empresas')
comparar('login malo', 'POST', '/api/login', {'username': 'zz_instr', 'password': 'x'})
# ---- instructor
comparar('login instructor', 'POST', '/api/login', {'username': 'ZZ_INSTR', 'password': 'prueba-123'})
for r in ['/api/estado', '/api/empresas', f'/api/empresas/{cid}', f'/api/empresas/{otra}', '/api/tablero', '/api/evaluacion',
          f'/api/empresas/{cid}/historial', f'/api/empresas/{cid}/claves', '/api/admin/usuarios', '/api/admin/ajustes',
          '/api/admin/actividad', '/api/devoluciones', '/api/empresas/999999', '/api/clave_temporal', '/api/claves_ver', '/api/no-existe']:
    comparar('instr GET', 'GET', r)
if eid:
    comparar('instr ejercicio', 'GET', f'/api/ejercicios/{eid}')
    comparar('instr historial ej', 'GET', f'/api/empresas/{cid}/historial?ejercicio={eid}')
if hid: comparar('instr versión', 'GET', f'/api/historial/{hid[0]}')
# escrituras del instructor
comparar('ajustes', 'PUT', '/api/admin/ajustes', {'modo': 'cerrado', 'resultados': 'despues', 'sesion': '3'})
comparar('ajustes leer', 'GET', '/api/admin/ajustes')
comparar('crear empresa corta', 'POST', '/api/empresas', {'nombre': 'x'})
comparar('crear empresa', 'POST', '/api/empresas', {'nombre': 'Empresa Contrato', 'grupo': 'G9', 'producto': 'Pan'})
nueva = lite.execute("select max(id) from companies").fetchone()[0]
comparar('editar empresa', 'PUT', f'/api/empresas/{nueva}', {'nombre': 'Empresa Contrato 2', 'galeria': True, 'ficha': {'nit': 900123, 'ciudad': 'Medellín', 'x': None}})
comparar('ver empresa nueva', 'GET', f'/api/empresas/{nueva}')
comparar('crear ejercicio tipo malo', 'POST', f'/api/empresas/{nueva}/ejercicios', {'tipo': 'nada'})
comparar('crear ejercicio', 'POST', f'/api/empresas/{nueva}/ejercicios', {'tipo': 'procesos', 'titulo': 'Procesos A', 'data': {'curso_ref': 'evaluacion', 'unidades': 10, 'tasa': 1.5}})
nej = lite.execute("select max(id) from exercises").fetchone()[0]
comparar('evaluacion tras crear', 'GET', '/api/evaluacion')
comparar('guardar ejercicio', 'PUT', f'/api/ejercicios/{nej}', {'version': 1, 'data': {'unidades': 12, 'tasa': 1.5, 'curso_ref': 'evaluacion'}, 'seccion': 'Datos'})
comparar('guardar conflicto', 'PUT', f'/api/ejercicios/{nej}', {'version': 1, 'data': {'unidades': 13}})
comparar('guardar fusión', 'PUT', f'/api/ejercicios/{nej}', {'version': 1, 'base': {'unidades': 10, 'tasa': 1.5, 'curso_ref': 'evaluacion'}, 'data': {'unidades': 10, 'tasa': 2, 'curso_ref': 'evaluacion'}, 'seccion': 'Tasa'})
comparar('ver ejercicio', 'GET', f'/api/ejercicios/{nej}')
comparar('claves guardar', 'PUT', f'/api/empresas/{nueva}/claves', {'claves': {'procesos': {'data': {'unidades': 12, 'manual': 1}, 'fuente': 'Excel'}, 'otra': None}})
comparar('claves ver', 'GET', f'/api/empresas/{nueva}/claves')
comparar('liberar', 'PUT', f'/api/empresas/{nueva}/liberar', {'liberado': True})
comparar('banco agregar', 'POST', '/api/evaluacion/banco', {'tipo': 'abc', 'titulo': 'ABC banco', 'data': {'x': 1, 'notas': 2}})
bid = lite.execute("select max(id) from banco").fetchone()[0]
comparar('banco ver', 'GET', f'/api/evaluacion/banco/{bid}')
comparar('asignar evaluación', 'POST', '/api/evaluacion/asignar', {'tipo': 'abc', 'titulo': 'ABC banco', 'banco': bid, 'data': {'x': 1}, 'empresas': [nueva, 999999]})
comparar('crear usuario', 'POST', '/api/admin/usuarios', {'username': 'zz_nuevo', 'nombre': 'Nuevo Contrato', 'password': 'abcd', 'company_id': nueva})
uid_nuevo = lite.execute("select id from users where username='zz_nuevo'").fetchone()[0]
comparar('editar usuario clave corta', 'PUT', f'/api/admin/usuarios/{uid_nuevo}', {'company_id': cid, 'password': 'ab'})
comparar('editar usuario', 'PUT', f'/api/admin/usuarios/{uid_nuevo}', {'nombre': 'Nuevo Contrato B', 'password': 'efgh'})
comparar('usuarios', 'GET', '/api/admin/usuarios')
comparar('devolución', 'POST', '/api/devoluciones', {'user_id': uid_nuevo, 'exercise_id': nej, 'paso': 'p1', 'observacion': 'Revise el paso 1'})
comparar('devoluciones', 'GET', f'/api/devoluciones?user_id={uid_nuevo}')
comparar('png logo', 'POST', f'/api/empresas/{nueva}/logo', files={'archivo': ('logo.png', b'\x89PNG\r\n\x1a\n' + b'0' * 100)})
comparar('logo malo', 'POST', f'/api/empresas/{nueva}/logo', files={'archivo': ('logo.txt', b'hola')})
comparar('ver logo', 'GET', f'/api/empresas/{nueva}/logo', binario=True)
comparar('imagen', 'POST', f'/api/empresas/{nueva}/imagenes', {'titulo': 'Foto 1', 'ejercicio': str(nej)}, files={'archivo': ('a.jpg', b'\xff\xd8\xff' + b'1' * 50)})
iid = lite.execute("select max(id) from images").fetchone()[0]
comparar('ver imagen', 'GET', f'/api/imagenes/{iid}', binario=True)
comparar('excel no xlsx', 'POST', f'/api/empresas/{nueva}/leer_excel', files={'archivo': ('a.xls', b'x')})
comparar('excel dañado', 'POST', f'/api/empresas/{nueva}/leer_excel', files={'archivo': ('a.xlsx', b'PK\x03\x04basura')})
xl = os.environ.get('XLSX_PRUEBA')
if xl: comparar('excel real', 'POST', f'/api/empresas/{nueva}/leer_excel', files={'archivo': ('Sesion.xlsx', open(xl, 'rb').read())})
comparar('empresa con todo', 'GET', f'/api/empresas/{nueva}')
comparar('tablero tras cambios', 'GET', '/api/tablero')
comparar('actividad tras cambios', 'GET', '/api/admin/actividad')
comparar('entrar como (sin empresa no)', 'POST', '/api/admin/entrar_como/999999')
comparar('entrar como', 'POST', f'/api/admin/entrar_como/{uid_nuevo}')
comparar('estado corrigiendo', 'GET', '/api/estado')
comparar('respuestas', 'PUT', f'/api/ejercicios/{nej}/respuestas', {'data': {'a': 1, 'b': '', 'c': 'x'}, 'correctas': 2, 'total': 2})
comparar('salir corrección', 'POST', '/api/corregir/salir')
comparar('borrar imagen', 'DELETE', f'/api/imagenes/{iid}')
comparar('quitar logo', 'DELETE', f'/api/empresas/{nueva}/logo')
comparar('borrar ejercicio', 'DELETE', f'/api/ejercicios/{nej}')
comparar('vaciar empresa', 'POST', f'/api/empresas/{nueva}/vaciar')
comparar('borrar banco', 'DELETE', f'/api/evaluacion/banco/{bid}')
comparar('logout', 'POST', '/api/logout')
# ---- aprendiz
comparar('login aprendiz', 'POST', '/api/login', {'username': 'zz_ap', 'password': 'prueba-123'})
for r in ['/api/estado', '/api/empresas', f'/api/empresas/{cid}', f'/api/empresas/{otra}', '/api/tablero', '/api/evaluacion', '/api/devoluciones',
          '/api/admin/usuarios', f'/api/empresas/{cid}/claves', '/api/clave_temporal']:
    comparar('aprendiz GET', 'GET', r)
comparar('aprendiz crea otra empresa', 'POST', '/api/empresas', {'nombre': 'No debería'})
comparar('aprendiz edita ajena', 'PUT', f'/api/empresas/{otra}', {'nombre': 'x'})
comparar('aprendiz unirse', 'POST', '/api/empresas/unirse', {'codigo': 'ZZZZZZ'})
comparar('cambiar clave mala', 'POST', '/api/clave', {'actual': 'mal', 'nueva': 'nueva-1'})
comparar('logout 2', 'POST', '/api/logout')
comparar('login usuario nuevo', 'POST', '/api/login', {'username': 'zz_nuevo', 'password': 'efgh'})
comparar('clave temporal nuevo', 'GET', '/api/clave_temporal')
comparar('cambiar temporal', 'POST', '/api/clave_temporal', {'nueva': 'otra-1'})
comparar('clave temporal después', 'GET', '/api/clave_temporal')
comparar('devoluciones del nuevo', 'GET', '/api/devoluciones')
exec(open(os.path.join(AQUI, 'costos_modulos.py'), encoding='utf-8').read())
print(f'COMPARACIONES {total}  FALLAS {fallas}')

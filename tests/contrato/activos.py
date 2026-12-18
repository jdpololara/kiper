# Compara el núcleo de Activos (activos_app.py sin sus módulos) de Flask con /activos/ o /activos2/ de Next.js.
#   TALLER=activos1|activos2 python3 tests/contrato/activos.py
# Preparación: la de tests/README.md (CMP_DIR con el código y las copias .db; zz_instr / zz_ap con clave prueba-123; Postgres
# cargado desde esas copias; `next start` en NEXT_URL). Los módulos de Flask se reemplazan por módulos vacíos (MODULOS=1 los deja).
import io, json, os, re, sqlite3, sys, types, urllib.request, http.cookiejar, uuid

AQUI = os.path.dirname(os.path.abspath(__file__))
CMP = os.environ.get('CMP_DIR', '/tmp/cmp')
NEXT = os.environ.get('NEXT_URL', 'http://localhost:3100')
TALLER = os.environ.get('TALLER', 'activos2')
CARPETA = os.path.join(CMP, TALLER)
BASE_NEXT = '/activos' if TALLER == 'activos1' else '/activos2'
sys.path.insert(0, CARPETA); os.chdir(CARPETA)

MODULOS = ['archivo_docs', 'arqueo_anular', 'arqueos', 'aula_comun', 'bancos_edit', 'borrador', 'borrar_practicas', 'cartera', 'clave_visible',
           'comercial', 'conciliacion_rev', 'correccion', 'corrige_todo', 'devoluciones', 'edicion_aprendiz', 'error_empresa', 'errores_aprendiz',
           'extracto_archivo', 'firmas_taller', 'inventario', 'maestra', 'medio_pago_doc', 'paso_a_paso', 'peps_practica', 'perfiles', 'portal_sso',
           'practicas_cartera', 'practicas_cierre', 'sencillo']
# Módulos que ya están portados a Next.js (lib/activos/index.ts): esos se cargan de verdad en Flask; los demás quedan vacíos.
PORTADOS = ['reportes', 'comercial', 'correccion', 'devoluciones', 'arqueos', 'perfiles', 'portal_sso', 'clave_visible', 'paso_a_paso',
            'edicion_aprendiz', 'conciliacion_rev', 'borrador', 'bancos_edit', 'errores_aprendiz', 'arqueo_anular', 'inventario',
            'aula_comun', 'cartera', 'extracto_archivo', 'peps_practica',
            'error_empresa', 'corrige_todo', 'medio_pago_doc', 'firmas_taller', 'sencillo']
for m in MODULOS:
    if m in PORTADOS:
        continue
    mod = types.ModuleType(m)
    mod.instalar = lambda *a, **k: None
    mod.crear = lambda *a, **k: None
    mod.aplicar = lambda *a, **k: None
    sys.modules[m] = mod
import importlib.util  # noqa: E402
_spec = importlib.util.spec_from_file_location('activos_app', os.path.join(CARPETA, 'activos2_app.py' if TALLER == 'activos2' else 'activos_app.py'))
flaskapp = importlib.util.module_from_spec(_spec); sys.modules['activos_app'] = flaskapp; _spec.loader.exec_module(flaskapp)

TS = re.compile(r'^\d{4}-\d\d-\d\d[ T]\d\d:\d\d(:\d\d)?$')

ES_ID = re.compile(r'^(id|.*_id|doc|documento|actual|aplica_a|nb_doc|turno|uid)$')

def norm(x, k=None):
    if isinstance(x, float) and x.is_integer(): x = int(x)  # JSON de Next no distingue 1.0 de 1
    if k and ES_ID.match(k) and isinstance(x, int) and not isinstance(x, bool): return '<id>'
    if k in ('pendientes_ids', 'ok_ext', 'ok_libro', 'ok_libro_ref', 'grupos') and isinstance(x, list): return '<ids>'
    if isinstance(x, dict) and x and all(re.fullmatch(r'(ex[0-9a-f]{8}|l\d+|x[0-9a-f]{8})', str(kk)) for kk in x):
        return sorted(json.dumps(norm(v), sort_keys=True) for v in x.values())  # llaves con ids al azar
    if isinstance(x, dict):
        return {kk: norm(v, kk) for kk, v in x.items()}
    if isinstance(x, list):
        return [norm(v) for v in x]
    if isinstance(x, str):
        if k in ('creado', 'ultimo', 'actualizado', 'abierto', 'cerrado', 'generado') and TS.match(x): return '<ts>'
        if k == 'verificacion': return '<v>'
        x = re.sub(r'doc/\d+', 'doc/<id>', x)
        x = re.sub(r'(?i)\b(turno) \d+', r'\1 <id>', x)  # los ids de turno no coinciden (SQLite reutiliza el id borrado)
        if k == 'codigo' and re.fullmatch(r'[A-Z2-9]{6}', x): return '<cod>'
        if k == 'cufe': return '<cufe>'
        if k == 'ruta' and re.fullmatch(r'#/\w+/\d+', x): return re.sub(r'\d+$', '<id>', x)
        if k == 'id' and re.fullmatch(r'c\d+', x): return 'c<id>'
        if k == 'temporal' and re.fullmatch(r'aula\d{4}', x): return '<temporal>'
        if k == 'id' and re.fullmatch(r'x[0-9a-f]{8}', x): return '<xid>'
        if k in ('logo',) and x: return '<logo>'
        x = re.sub(r'\d{4}-\d\d-\d\d \d\d:\d\d:\d\d', '<ts>', x)
    if isinstance(x, float) and x.is_integer(): return int(x)
    return x

class Flask:
    nombre = 'flask'
    def __init__(s): s.c = flaskapp.app.test_client()
    def req(s, m, ruta, datos=None, files=None):
        if files: r = s.c.open(ruta, method=m, data={**(datos or {}), **{k: (io.BytesIO(v[1]), v[0]) for k, v in files.items()}}, content_type='multipart/form-data')
        else: r = s.c.open(ruta, method=m, json=datos) if datos is not None else s.c.open(ruta, method=m)
        return r.status_code, r.get_json(silent=True), r.headers.get('Content-Type', ''), r.data
class Next:
    nombre = 'next'
    def __init__(s):
        s.jar = http.cookiejar.CookieJar()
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
        r = urllib.request.Request(NEXT + BASE_NEXT + ruta, method=m, data=cuerpo, headers=headers)
        try: resp = s.op.open(r)
        except urllib.error.HTTPError as e: resp = e
        data = resp.read()
        try: j = json.loads(data)
        except Exception: j = None
        return resp.status, j, resp.headers.get('Content-Type', ''), data

def contenido_zip(data):
    import zipfile
    try: z = zipfile.ZipFile(io.BytesIO(data))
    except Exception: return data
    return {n: re.sub(rb'<v>(-?\d+)\.0</v>', rb'<v>\1</v>', z.read(n)) for n in sorted(z.namelist())}

F, N = Flask(), Next()
fallas, total = 0, 0
def comparar(nombre, m, ruta, datos=None, files=None, solo_estado=False, binario=False, zip_=False):
    """ruta y datos pueden ser funciones del lado (0 = Flask, 1 = Next) cuando llevan ids, que no coinciden en los dos."""
    global fallas, total
    r_ = lambda l: ruta(l) if callable(ruta) else ruta
    d_ = lambda l: datos(l) if callable(datos) else datos
    a, b = F.req(m, r_(0), d_(0), files), N.req(m, r_(1), d_(1), files)
    total += 1
    if os.environ.get('VER') and re.search(os.environ['VER'], nombre): print('VER', nombre, a[0], json.dumps(a[1], ensure_ascii=False)[:300], '|', b[0], json.dumps(b[1], ensure_ascii=False)[:300])
    if zip_: ok = a[0] == b[0] and contenido_zip(a[3]) == contenido_zip(b[3])
    elif binario: ok = a[0] == b[0] and a[3] == b[3]
    elif solo_estado or (a[0] >= 400 and a[1] is None): ok = a[0] == b[0]
    else: ok = a[0] == b[0] and norm(a[1]) == norm(b[1])
    if not ok and zip_:
        za, zb = contenido_zip(a[3]), contenido_zip(b[3])
        if not (isinstance(za, dict) and isinstance(zb, dict)): print('   zip: no es zip', type(za), type(zb), a[3][:200], b[3][:200])
        for n in sorted(set(za) | set(zb)) if isinstance(za, dict) and isinstance(zb, dict) else []:
            x, y = za.get(n, b''), zb.get(n, b'')
            if x != y:
                i = next((k for k in range(min(len(x), len(y))) if x[k] != y[k]), min(len(x), len(y)))
                print(f'   zip {n}: flask …{x[max(0, i - 150):i + 150]!r}\n   zip {n}: next  …{y[max(0, i - 150):i + 150]!r}')
    if not ok:
        fallas += 1
        da, db_ = json.dumps(norm(a[1]), ensure_ascii=False, sort_keys=True), json.dumps(norm(b[1]), ensure_ascii=False, sort_keys=True)
        i = next((k for k in range(min(len(da), len(db_))) if da[k] != db_[k]), min(len(da), len(db_)))
        print(f'DIFF {nombre}: {m} {r_(0)}  flask={a[0]} next={b[0]}\n   flask …{da[max(0, i - 200):i + 200]}\n   next  …{db_[max(0, i - 200):i + 200]}')
    return a, b

lite = sqlite3.connect(flaskapp.DB); lite.row_factory = sqlite3.Row
import subprocess  # noqa: E402
def uno(q, *a):
    """(valor en Flask, valor en Next): cada lado con sus propios ids."""
    r = lite.execute(q, [v[0] if isinstance(v, Par) else v for v in a]).fetchone()
    f = r[0] if r else None
    qq = q
    for v in a:
        v = v[1] if isinstance(v, Par) else v
        qq = qq.replace('?', str(int(v)) if isinstance(v, int) else "'" + str(v).replace("'", "''") + "'", 1)
    out = subprocess.run(['psql', '-h', '/tmp', '-p', '55432', '-U', 'postgres', '-At', '-c', f'SET search_path TO {TALLER}; ' + qq.replace('?', 'NULL')],
                         capture_output=True, text=True).stdout.strip().splitlines()
    n = out[-1] if out else ''
    n = int(n) if re.fullmatch(r'-?\d+', n or '') else (n or None)
    return Par(f, n)
class Par(tuple):
    """Un id en los dos lados: p[0] Flask, p[1] Next. En una f-string usa el de Flask (para mensajes)."""
    def __new__(cls, f, n): return super().__new__(cls, (f, n))
    def __int__(self): return int(self[0])
    def __str__(self): return str(self[0])
    def __bool__(self): return self[0] is not None
ap = uno("select id from users where username='zz_ap'")
grupo = uno("select empresa_id from users where username='zz_ap'")
ficha = uno("select ficha_id from empresas where id=?", grupo)
print(f'taller {TALLER}: aprendiz {ap}, empresa {grupo}, ficha {ficha}')

exec(open(os.path.join(AQUI, 'activos_casos.py'), encoding='utf-8').read())
exec(open(os.path.join(AQUI, 'activos_modulos.py'), encoding='utf-8').read())
print(f'COMPARACIONES {total}  FALLAS {fallas}')

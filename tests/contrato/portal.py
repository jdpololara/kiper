# Compara el portal Flask (legacy/portal) con el portal Next.js, petición por petición.
# Preparación (ver tests/README.md): CMP_DIR con legacy/portal y copias .db en la estructura de PythonAnywhere,
# usuarios de prueba zz_instr / zz_ap con clave prueba-123 en ambas bases, y `next start` en NEXT_URL.

import json, sys, urllib.request, http.cookiejar, os
CMP = os.environ.get('CMP_DIR', '/tmp/cmp'); sys.path.insert(0, CMP + '/portal'); os.chdir(CMP + '/portal')
import portal_app
F = portal_app.app.test_client()

class Next:
    def __init__(s):
        s.jar = http.cookiejar.CookieJar()
        class NoRedir(urllib.request.HTTPRedirectHandler):
            def redirect_request(self, *a, **k): return None
        s.op = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(s.jar), NoRedir)
    def req(s, metodo, ruta, datos=None):
        r = urllib.request.Request(os.environ.get('NEXT_URL', 'http://localhost:3100') + ruta, method=metodo,
                                   data=json.dumps(datos).encode() if datos is not None else None,
                                   headers={'Content-Type': 'application/json'})
        try:
            resp = s.op.open(r)
        except urllib.error.HTTPError as e:
            resp = e
        cuerpo = resp.read()
        try: j = json.loads(cuerpo)
        except Exception: j = None
        return resp.status, j, resp.headers.get('Location')

def flask(metodo, ruta, datos=None):
    r = F.open(ruta, method=metodo, json=datos)
    return r.status_code, r.get_json(silent=True), r.headers.get('Location')

N = Next()
fallas = 0
def igual(nombre, a, b, ignorar_loc=False):
    global fallas
    norm = lambda x: json.loads(json.dumps(x).replace('"ruta": "/costos/"', '"ruta": "/"'))
    a2, b2 = (a[0], norm(a[1])), (b[0], norm(b[1]))
    ok = a2 == b2
    print(('OK   ' if ok else 'DIFF ') + nombre, '' if ok else f'\n  flask={a}\n  next ={b}')
    fallas += not ok

for us in ['zz_instr', 'zz_ap']:
    igual(f'{us} login clave mala', flask('POST','/api/login',{'username':us,'password':'x'}), N.req('POST','/api/login',{'username':us,'password':'x'}))
    igual(f'{us} login', flask('POST','/api/login',{'username':us.upper()+' ','password':'prueba-123'}), N.req('POST','/api/login',{'username':us.upper()+' ','password':'prueba-123'}))
    igual(f'{us} estado', flask('GET','/api/estado'), N.req('GET','/api/estado'))
    for tid in ['costos','activos1','activos2','no-existe']:
        a, b = flask('GET', f'/ir/{tid}'), N.req('GET', f'/ir/{tid}')
        la, lb = (a[2] or '').split('?')[0], (b[2] or '').split('?')[0]
        print(f'     ir/{tid}: flask→{la}  next→{lb.replace("http://localhost:3100","")}')
    if us == 'zz_instr':
        igual('tarjeta enlace nuevo sin https', flask('POST','/api/tarjeta',{'nombre':'Guía','url':'ftp://x'}), N.req('POST','/api/tarjeta',{'nombre':'Guía','url':'ftp://x'}))
        igual('tarjeta editar taller', flask('POST','/api/tarjeta',{'id':'activos1','nombre':'Activos I (prueba)','desc':'d','visible':True}), N.req('POST','/api/tarjeta',{'id':'activos1','nombre':'Activos I (prueba)','desc':'d','visible':True}))
        igual('orden', flask('POST','/api/orden',{'ids':['activos2','activos1','costos']}), N.req('POST','/api/orden',{'ids':['activos2','activos1','costos']}))
        igual('borrar taller (no se puede)', flask('POST','/api/tarjeta/costos/borrar'), N.req('POST','/api/tarjeta/costos/borrar'))
        igual('estado tras cambios', flask('GET','/api/estado'), N.req('GET','/api/estado'))
        a, b = flask('GET','/api/entradas'), N.req('GET','/api/entradas')
        print('     entradas: flask', len(a[1]), 'filas, primeras', [x['taller'] for x in a[1][:3]], '| next', len(b[1]), [x['taller'] for x in b[1][:3]])
    igual(f'{us} salir', flask('POST','/api/salir'), N.req('POST','/api/salir'))
    igual(f'{us} estado sin sesión', flask('GET','/api/estado'), N.req('GET','/api/estado'))
igual('aprendiz no puede editar', (lambda: (flask('POST','/api/login',{'username':'zz_ap','password':'prueba-123'}), flask('POST','/api/orden',{'ids':[]}))[1])(),
      (lambda: (N.req('POST','/api/login',{'username':'zz_ap','password':'prueba-123'}), N.req('POST','/api/orden',{'ids':[]}))[1])())
print('FALLAS', fallas)

# Imita las rutas de Supabase Storage que usa kiper (lib/server/archivos.ts y subidas.ts), con CORS.
import json, re, sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, unquote, parse_qs
OBJ = {}  # "bucket/ruta" -> bytes
LOG = []
class H(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def cors(self):
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS')
        self.send_header('Access-Control-Allow-Headers', 'authorization,apikey,content-type,x-upsert')
    def responder(self, code, body=b'', tipo='application/json', extra=None):
        if isinstance(body, (dict, list)): body = json.dumps(body).encode()
        self.send_response(code); self.cors(); self.send_header('Content-Type', tipo)
        for k, v in (extra or {}).items(): self.send_header(k, v)
        self.send_header('Content-Length', str(len(body))); self.end_headers(); self.wfile.write(body)
    def cuerpo(self):
        n = int(self.headers.get('Content-Length') or 0); return self.rfile.read(n) if n else b''
    def do_OPTIONS(self): self.responder(204)
    def do_GET(self):
        u = urlparse(self.path); p = unquote(u.path); LOG.append(('GET', p))
        if p == '/storage/v1/bucket': return self.responder(200, [{'id': 'subidas'}])
        m = re.match(r'/storage/v1/object/(authenticated|sign)/(.+)$', p)
        if m:
            if m[1] == 'sign' and parse_qs(u.query).get('token') != ['s']: return self.responder(400, {'error': 'token'})
            d = OBJ.get(m[2])
            if d is None: return self.responder(404, {'error': 'not found'})
            extra = {}
            dl = parse_qs(u.query).get('download')
            if dl: extra['Content-Disposition'] = f'attachment; filename="{dl[0]}"'
            return self.responder(200, d, 'application/octet-stream', extra)
        if p == '/__log': return self.responder(200, LOG)
        self.responder(404, {'error': p})
    def do_POST(self):
        u = urlparse(self.path); p = unquote(u.path); b = self.cuerpo(); LOG.append(('POST', p))
        m = re.match(r'/storage/v1/object/upload/sign/(.+)$', p)
        if m: return self.responder(200, {'url': f'/object/upload/sign/{m[1]}?token=t'})
        m = re.match(r'/storage/v1/object/sign/(.+)$', p)
        if m: return self.responder(200 if m[1] in OBJ else 400, {'signedURL': f'/object/sign/{m[1]}?token=s'} if m[1] in OBJ else {'error': 'Object not found'})
        m = re.match(r'/storage/v1/object/list/(.+)$', p)
        if m: return self.responder(200, [])
        m = re.match(r'/storage/v1/object/(.+)$', p)
        if m: OBJ[m[1]] = b; return self.responder(200, {'Key': m[1]})
        self.responder(404, {'error': p})
    def do_PUT(self):
        u = urlparse(self.path); p = unquote(u.path); b = self.cuerpo(); LOG.append(('PUT', p, len(b), self.headers.get('Content-Type')))
        m = re.match(r'/storage/v1/object/upload/sign/(.+)$', p)
        if m and parse_qs(u.query).get('token') == ['t']: OBJ[m[1]] = b; return self.responder(200, {'Key': m[1]})
        self.responder(400, {'error': 'mal'})
    def do_DELETE(self):
        p = unquote(urlparse(self.path).path); b = json.loads(self.cuerpo() or b'{}'); LOG.append(('DELETE', p, b))
        m = re.match(r'/storage/v1/object/([^/]+)$', p)
        for pre in b.get('prefixes', []): OBJ.pop(f'{m[1]}/{pre}', None)
        self.responder(200, [])
ThreadingHTTPServer(('127.0.0.1', 54321), H).serve_forever()

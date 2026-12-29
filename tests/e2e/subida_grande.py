# Sube un PDF de 6 MB a documentos de taller desde el navegador (pasa por public/comun/subidas.js) y lo vuelve a bajar.
import json, urllib.request
from playwright.sync_api import sync_playwright
XID = 9
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    pg = b.new_page()
    pg.goto('http://localhost:3100/activos2/')
    pg.fill('input[name=username]', 'zz_instr'); pg.fill('input[name=password]', 'prueba-123'); pg.click('#bentrar')
    pg.wait_for_load_state('networkidle')
    r = pg.evaluate("""async (xid) => {
      const tam = 6 * 1024 * 1024, bytes = new Uint8Array(tam);
      for (let i = 0; i < tam; i++) bytes[i] = (i * 31 + 7) % 251;
      const f = new File([bytes], 'Guía grande.pdf', { type: 'application/pdf' });
      const fd = new FormData(); fd.append('archivo', f);
      const s = await fetch(`api/firmas/taller/${xid}/docs`, { method: 'POST', body: fd });
      const d = await s.json();
      const bj = await fetch(`api/firmas/doc/${d.id}?bajar=1`);
      const buf = new Uint8Array(await bj.arrayBuffer());
      let igual = buf.length === tam; for (let i = 0; igual && i < tam; i += 4099) igual = buf[i] === bytes[i];
      const lista = await (await fetch(`api/firmas/taller/${xid}`)).json();
      return { subida: s.status, resp: d, bajada: bj.status, redirigida: bj.redirected, url_final: bj.url.slice(0, 60), tam_bajado: buf.length, igual,
               en_lista: (lista.docs || []).find(x => x.id === d.id) };
    }""", XID)
    print(json.dumps(r, ensure_ascii=False))
    # sin sesión no hay permiso para subir
    pg2 = b.new_page(); pg2.goto('http://localhost:3100/activos2/')
    print('sin sesión:', pg2.evaluate("async () => { const r = await fetch('api/subida', {method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({nombre:'x', tam: 10})}); return r.status }"))
    b.close()
log = json.load(urllib.request.urlopen('http://127.0.0.1:54321/__log'))
for x in log:
    if x[0] in ('PUT', 'DELETE') or 'sign' in x[1]: print('storage:', x)

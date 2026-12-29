import json
from playwright.sync_api import sync_playwright
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    pg = b.new_page(); pg.goto('http://localhost:3100/activos2/')
    pg.fill('input[name=username]', 'zz_instr'); pg.fill('input[name=password]', 'prueba-123'); pg.click('#bentrar'); pg.wait_for_load_state('networkidle')
    print(json.dumps(pg.evaluate("""async () => {
      const chico = new FormData(); chico.append('archivo', new File(['hola'], 'chico.txt', { type: 'text/plain' }));
      const a = await fetch('api/firmas/taller/9/docs', { method: 'POST', body: chico });
      const falso = new FormData(); falso.append('archivo', '__subida__:' + JSON.stringify({ ref: '2026-12-29/x/otro.pdf|firmafalsa', nombre: 'x.pdf' }));
      const f = await fetch('api/firmas/taller/9/docs', { method: 'POST', body: falso });
      return { chico: [a.status, await a.json()], falso: [f.status, await f.json()] };
    }"""), ensure_ascii=False))
    b.close()

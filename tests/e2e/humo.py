# Prueba de humo de Activos II en el navegador: entra como el instructor de prueba (zz_instr, creado por
# tests/contrato/preparar.py en la copia local) y recorre menús de los módulos nuevos.
import sys
from playwright.sync_api import sync_playwright
BASE = 'http://localhost:3100/activos2/'
errores = []
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    pg = b.new_page(viewport={'width': 1280, 'height': 900})
    pg.on('pageerror', lambda e: errores.append(str(e)))
    pg.on('response', lambda r: errores.append(f'{r.status} {r.url}') if r.status >= 500 else None)
    pg.goto(BASE)
    pg.fill('input[name=username]', 'zz_instr')
    pg.fill('input[name=password]', 'prueba-123')
    pg.click('#bentrar')
    pg.wait_for_load_state('networkidle')
    pg.screenshot(path='/tmp/e2e/1_inicio.png')
    print('tras entrar:', pg.title(), '|', pg.locator('body').inner_text()[:200].replace('\n', ' · '))
    for h in ['#/firmas', '#/correo', '#/archivo', '#/items', '#/maestras', '#/cartera']:
        pg.goto(BASE + h)
        pg.wait_for_load_state('networkidle')
        pg.wait_for_timeout(400)
        pg.screenshot(path=f'/tmp/e2e/{h[2:]}.png')
        print(h, '→', pg.locator('main, body').first.inner_text()[:140].replace('\n', ' · '))
    b.close()
print('ERRORES:', errores or 'ninguno')

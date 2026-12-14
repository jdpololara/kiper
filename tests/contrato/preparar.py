"""Prepara las copias de prueba para tests/contrato/*.py (fuera del repo: son datos personales).

    python3 tests/contrato/preparar.py <carpeta-con-las-.db-de-PythonAnywhere> [/tmp/cmp]

Arma la estructura de carpetas de PythonAnywhere en CMP_DIR con el código de legacy/ y copias de las bases,
agrega los usuarios de prueba zz_instr (instructor) y zz_ap (aprendiz) con clave «prueba-123» y deja en
CMP_DIR/datos_pg los enlaces con los nombres que espera scripts/cargar-sqlite.ts.
"""
import os, shutil, sqlite3, sys
from werkzeug.security import generate_password_hash

origen, cmp = sys.argv[1], (sys.argv[2] if len(sys.argv) > 2 else '/tmp/cmp')
repo = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
shutil.rmtree(cmp, ignore_errors=True)
BASES = {'taller_costos__taller.db': 'taller_costos/data/taller.db', 'activos1__activos.db': 'activos1/data/activos.db',
         'activos2__taller_a2.db': 'activos2/data/taller_a2.db', 'portal__portal.db': 'portal/data/portal.db',
         'aula__aula.db': 'aula/aula.db', 'perfiles__perfiles.db': 'perfiles/perfiles.db'}
for carpeta in ('taller_costos', 'activos1', 'activos2', 'portal'):
    shutil.copytree(os.path.join(repo, 'legacy', carpeta), os.path.join(cmp, carpeta),
                    ignore=shutil.ignore_patterns('data', '__pycache__', 'static'))
    # el frontend no hace falta para la API, salvo index.html que algunas rutas leen
    os.makedirs(os.path.join(cmp, carpeta, 'static'), exist_ok=True)
    idx = os.path.join(repo, 'legacy', carpeta, 'static', 'index.html')
    if os.path.exists(idx): shutil.copy(idx, os.path.join(cmp, carpeta, 'static', 'index.html'))
os.makedirs(os.path.join(cmp, 'datos_pg'))
for nombre, destino in BASES.items():
    os.makedirs(os.path.dirname(os.path.join(cmp, destino)), exist_ok=True)
    shutil.copy(os.path.join(origen, nombre), os.path.join(cmp, destino))
    os.symlink(os.path.join(cmp, destino), os.path.join(cmp, 'datos_pg', nombre))
with open(os.path.join(cmp, 'portal', 'data', 'copias.json'), 'w') as f:
    f.write('{}')

H = generate_password_hash('prueba-123')
c = sqlite3.connect(os.path.join(cmp, BASES['taller_costos__taller.db']))
comp = c.execute('select id from companies order by id limit 1').fetchone()[0]
c.execute("insert into users(username,nombre,password,role,company_id,created_at) values('zz_instr','Instructor Prueba',?,'instructor',NULL,'2026-12-08')", (H,))
c.execute("insert into users(username,nombre,password,role,company_id,created_at) values('zz_ap','Aprendiz Prueba',?,'aprendiz',?,'2026-12-08')", (H, comp))
c.commit()
for b in ('activos1__activos.db', 'activos2__taller_a2.db'):
    c = sqlite3.connect(os.path.join(cmp, BASES[b]))
    emp = c.execute('select id from empresas where grupo_id is null and activa=1 order by id limit 1').fetchone()
    c.execute("insert into users(username,nombre,pw,role,empresa_id,activo,creado) values('zz_instr','Instructor Prueba',?,'instructor',NULL,1,'2026-12-08')", (H,))
    if emp: c.execute("insert into users(username,nombre,pw,role,empresa_id,activo,creado) values('zz_ap','Aprendiz Prueba',?,'aprendiz',?,1,'2026-12-08')", (H, emp[0]))
    c.commit()
print('listo en', cmp, '· empresa de zz_ap en Costos:', comp)

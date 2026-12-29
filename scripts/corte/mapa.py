"""Qué se trae de PythonAnywhere y a dónde va (lo usan descargar.py, subir_archivos.py y verificar.py)."""
# bases: ruta en PythonAnywhere (relativa a /home/<usuario>) -> nombre que espera scripts/cargar-sqlite.ts
BASES = {
    'taller_costos/data/taller.db': 'taller_costos__taller.db',
    'activos1/data/activos.db': 'activos1__activos.db',
    'activos2/data/taller_a2.db': 'activos2__taller_a2.db',
    'portal/data/portal.db': 'portal__portal.db',
    'aula/aula.db': 'aula__aula.db',
    'perfiles/perfiles.db': 'perfiles__perfiles.db',
}
# schema de Postgres de cada base
SCHEMAS = {
    'taller_costos__taller.db': 'costos', 'activos1__activos.db': 'activos1', 'activos2__taller_a2.db': 'activos2',
    'portal__portal.db': 'portal', 'aula__aula.db': 'aula', 'perfiles__perfiles.db': 'perfiles',
}
# carpetas de archivos: ruta en PythonAnywhere -> (bucket, prefijo dentro del bucket)
CARPETAS = {
    'taller_costos/data/imagenes': ('costos', 'imagenes'),
    'aula/archivos': ('aula', ''),
    'activos1/data/firmas_docs': ('activos1', 'firmas_docs'),
    'activos1/data/correo': ('activos1', 'correo'),
    'activos1/data/archivo': ('activos1', 'archivo'),
    'activos2/data/firmas_docs': ('activos2', 'firmas_docs'),
    'activos2/data/correo': ('activos2', 'correo'),
    'activos2/data/archivo': ('activos2', 'archivo'),
}

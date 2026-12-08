# Módulo de conciliación bancaria · instalación en Taller de Costos

Estas instrucciones son para la conversación de Claude que administra `taller_costos` en PythonAnywhere.
El sistema usa Flask, tiene todo el servidor en `taller_costos/app.py` y guarda los datos en SQLite
(`data/taller.db`) con `sqlite3`, sin ORM. Los usuarios están en la tabla `users`, y el rol está en `role`.

El módulo **no modifica nada existente**. Lee la tabla `users` y crea dos tablas propias:
- `modulo_permiso`: qué aprendiz tiene el módulo activo.
- `trabajo_conciliacion`: el trabajo de cada aprendiz, guardado en JSON.

## 1. Copiar los archivos
Descomprime `modulo_conciliacion.zip` y deja la carpeta así, junto a `app.py`:
```
taller_costos/
  app.py
  data/taller.db
  conciliacion/            <- la carpeta "modulo" del zip, renombrada
    __init__.py
    conciliacion_flask.py
    conciliacion_logica.py
    test_conciliacion_logica.py
    plantilla/conciliacion.html
```

## 2. Revisar cómo se guarda el usuario en la sesión
Busca en `app.py` el login. Por defecto el módulo lee `session["user_id"]`.
- Si el login hace `session["user_id"] = ...`, no hay que hacer nada.
- Si usa otra clave (por ejemplo `session["uid"]`), pásala en el paso 3 con `clave_sesion="uid"`.
- Si usa Flask-Login u otra cosa, pasa `usuario_actual=` con una función que devuelva una fila de `users`
  (con `id` y `role`) o `None`.

## 3. Conectar el módulo en app.py
Después de crear `app` (y de tener `app.secret_key`), agrega:
```python
from conciliacion.conciliacion_flask import init_conciliacion
init_conciliacion(app, RUTA_DB)   # la misma ruta absoluta que usa app.py para data/taller.db
```
Si `app.py` usa una ruta relativa como `"data/taller.db"`, cámbiala aquí por la absoluta:
`os.path.join(os.path.dirname(os.path.abspath(__file__)), "data", "taller.db")`.
En PythonAnywhere el directorio de trabajo no es la carpeta del proyecto.

## 4. Agregar los enlaces al menú
El módulo pone dos variables en todas las plantillas:
```html
{% if conciliacion_es_instructor %}
  <a href="/conciliacion/instructor">Conciliación bancaria · aprendices</a>
{% elif conciliacion_activa %}
  <a href="/conciliacion/">Conciliación bancaria</a>
{% endif %}
```
Si el menú está en un `render_template_string` dentro de `app.py`, funciona igual.

## 5. Recargar y probar
1. PythonAnywhere, pestaña **Web**, botón **Reload**.
2. En una consola Bash: `cd ~/taller_costos/conciliacion && python3 -m unittest test_conciliacion_logica` (4 pruebas OK).
3. Entra como instructor a `/conciliacion/instructor`: aparecen los aprendices, todos **Inactivos**.
4. Entra como un aprendiz a `/conciliacion/`: debe decir que el módulo no está activo.
5. Como instructor, activa a ese aprendiz. Vuelve a entrar como el aprendiz, carga el caso de octubre y
   escribe algo: arriba debe decir «Guardado en el sistema».

## Rutas
| Ruta | Quién | Qué hace |
|---|---|---|
| `/conciliacion/` | Aprendiz activo | Página de trabajo; si no está activo, muestra un aviso |
| `/conciliacion/api/trabajo` | Aprendiz activo | GET/PUT del trabajo en JSON |
| `/conciliacion/instructor` | Instructor | Aprendices por grupo (`company_id`), Activo/Inactivo, ¿cuadra?, diferencia |
| `/conciliacion/instructor/permiso` | Instructor | POST: activar o desactivar uno o todos |
| `/conciliacion/instructor/ver/<id>` | Instructor | Conciliación y asientos de un aprendiz |

## Notas
- SQLite debe ser 3.24 o superior por `ON CONFLICT ... DO UPDATE`. PythonAnywhere ya lo trae.
- Si la app tiene CSRF (Flask-WTF), el módulo ya envía el token. Si no tiene, no pasa nada.
- Para quitar el módulo: borra las dos líneas del paso 3 y los enlaces del paso 4. Las tablas pueden quedarse.

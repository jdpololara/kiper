"""Monta los talleres creados desde el portal en kiper.pythonanywhere.com/t/<nombre>/.

Cada taller nuevo vive en /home/kiper/t_<nombre>/: su carpeta data/ es propia (base de datos
nueva y vacía) y todo lo demás son enlaces al código del taller original, así que recibe las
mismas mejoras que el original sin copiar nada. Se carga la primera vez que alguien entra; no
hace falta recargar la aplicación web al crear uno.
"""
import importlib.util
import json
import os
import sys
import threading

from werkzeug.exceptions import NotFound
from werkzeug.middleware.dispatcher import DispatcherMiddleware
from werkzeug.utils import redirect

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))  # /home/kiper
REGISTRO = os.path.join(RAIZ, "portal", "data", "copias.json")
TIPOS = {
    "costos": ("taller_costos", "app.py"),
    "activos1": ("activos1", "activos_app.py"),
    "activos2": ("activos2", "activos2_app.py"),
}
NO_ENLAZAR = ("data", "__pycache__")


def carpeta_de(slug):
    return os.path.join(RAIZ, "t_" + slug)


def enlazable(nombre, es_dir):
    if nombre in NO_ENLAZAR or nombre.startswith(("respaldo", "v1_", "v2_", ".")):
        return False
    if es_dir:
        return True
    return nombre.endswith(".py") or nombre == "puc_completo.json"


def sincronizar(slug, tipo):
    """Crea (o completa) la carpeta del taller nuevo con enlaces al código del original."""
    base = os.path.join(RAIZ, TIPOS[tipo][0])
    dest = carpeta_de(slug)
    os.makedirs(os.path.join(dest, "data"), exist_ok=True)
    for n in os.listdir(base):
        origen = os.path.join(base, n)
        if not enlazable(n, os.path.isdir(origen)):
            continue
        d = os.path.join(dest, n)
        if not os.path.lexists(d):
            try:
                os.symlink(origen, d)
            except OSError:  # si el servidor no permite enlaces, se copia
                import shutil
                (shutil.copytree if os.path.isdir(origen) else shutil.copy2)(origen, d)


def leer_registro():
    try:
        with open(REGISTRO, encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return {}


class Montador:
    def __init__(self, principal, montajes):
        self.disp = DispatcherMiddleware(principal, montajes)
        self.apps = {}
        self.lock = threading.Lock()
        self.reg = {}
        self.mt = None

    def registro(self):
        try:
            mt = os.path.getmtime(REGISTRO)
        except OSError:
            mt = 0
        if mt != self.mt:
            self.reg, self.mt = leer_registro(), mt
        return self.reg

    def app_de(self, slug):
        info = self.registro().get(slug)
        if not info or not info.get("activo", True) or info.get("tipo") not in TIPOS:
            return None
        if slug in self.apps:
            return self.apps[slug]
        with self.lock:
            if slug in self.apps:
                return self.apps[slug]
            sincronizar(slug, info["tipo"])
            nombre_mod = "taller_t_" + slug
            spec = importlib.util.spec_from_file_location(nombre_mod, os.path.join(carpeta_de(slug), TIPOS[info["tipo"]][1]))
            mod = importlib.util.module_from_spec(spec)
            sys.modules[nombre_mod] = mod
            spec.loader.exec_module(mod)
            app = mod.app
            app.config.update(SESSION_COOKIE_NAME="t_" + slug, SESSION_COOKIE_PATH="/t/" + slug + "/")
            self.apps[slug] = app
            return app

    def __call__(self, environ, start_response):
        path = environ.get("PATH_INFO", "") or ""
        if path.startswith("/t/"):
            slug = path[3:].split("/", 1)[0]
            prefijo = "/t/" + slug
            try:
                app = self.app_de(slug)
            except Exception as e:  # noqa
                print("No cargó el taller", slug, e)
                app = None
            if app is None:
                return NotFound("Este taller no existe o fue archivado.")(environ, start_response)
            if path == prefijo:
                return redirect(environ.get("SCRIPT_NAME", "") + prefijo + "/")(environ, start_response)
            environ = dict(environ)
            environ["SCRIPT_NAME"] = environ.get("SCRIPT_NAME", "") + prefijo
            environ["PATH_INFO"] = path[len(prefijo):]
            return app(environ, start_response)
        return self.disp(environ, start_response)

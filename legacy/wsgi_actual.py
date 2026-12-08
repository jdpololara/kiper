import sys
import importlib.util

# Taller de Costos II (sitio principal)
sys.path.insert(0, '/home/kiper/taller_costos')
from app import app as costos_app

# Taller Activos I (kiper.pythonanywhere.com/activos), con su propia base de datos
sys.path.insert(0, '/home/kiper/activos1')
_spec = importlib.util.spec_from_file_location('activos_app', '/home/kiper/activos1/activos_app.py')
_activos = importlib.util.module_from_spec(_spec)
sys.modules['activos_app'] = _activos
_spec.loader.exec_module(_activos)

montajes = {'/activos': _activos.app}

# Taller Activos II (kiper.pythonanywhere.com/activos2), aparte y con su propia base de datos.
# Si fallara al cargar, los otros dos talleres siguen funcionando.
try:
    _spec2 = importlib.util.spec_from_file_location('activos2_app', '/home/kiper/activos2/activos2_app.py')
    _activos2 = importlib.util.module_from_spec(_spec2)
    sys.modules['activos2_app'] = _activos2
    _spec2.loader.exec_module(_activos2)
    montajes['/activos2'] = _activos2.app
except Exception as _e:  # noqa
    print('Activos II no cargó:', _e)

# Portal de talleres (kiper.pythonanywhere.com/portal): una sola entrada para escoger taller.
# Si fallara al cargar, los talleres siguen funcionando igual.
try:
    _spec3 = importlib.util.spec_from_file_location('portal_app', '/home/kiper/portal/portal_app.py')
    _portal = importlib.util.module_from_spec(_spec3)
    sys.modules['portal_app'] = _portal
    _spec3.loader.exec_module(_portal)
    montajes['/portal'] = _portal.app
except Exception as _e:  # noqa
    print('Portal no cargó:', _e)

from werkzeug.middleware.dispatcher import DispatcherMiddleware

# Talleres creados desde el portal (kiper.pythonanywhere.com/t/<nombre>/). Si fallara, todo sigue como antes.
try:
    _spec4 = importlib.util.spec_from_file_location('montador', '/home/kiper/portal/montador.py')
    _montador = importlib.util.module_from_spec(_spec4)
    sys.modules['montador'] = _montador
    _spec4.loader.exec_module(_montador)
    application = _montador.Montador(costos_app, montajes)
except Exception as _e:  # noqa
    print('Montador no cargó:', _e)
    application = DispatcherMiddleware(costos_app, montajes)

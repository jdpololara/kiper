/**
 * Activos I y Activos II: el mismo programa (activos_app.py) con dos instancias, cada una con su schema, cookie y base.
 * Las rutas se registran en el orden de activos2_app.py (ver docs/progreso-activos.md).
 */
import { crearBase, type Activos, type TallerActivos } from './base';
import { rutasDocumentos } from './documentos';
import { INDEX_HTML } from './pagina';
import { rutasEmpresas } from './rutas-empresas';
import { rutasPos } from './pos';
import { rutasCaja } from './caja';
import { rutasOperaciones } from './operaciones';
import { rutasInformes } from './informes';
import { rutasBancos } from './bancos';
import { rutasEmpresa } from './empresa';
import { rutasEjercicios } from './ejercicios';
import { rutasDevoluciones } from './devoluciones';
import { rutasActivosFijos } from './activos-fijos';
import { rutasInventario } from './inventario';
import { rutasActivosEdicion } from './activos-edicion';
import { rutasReportes } from './reportes';
import { rutasComercial } from './comercial';
import { rutasCorreccion } from './correccion';
import { rutasDevolucionesMod } from './devoluciones-mod';
import { rutasArqueos } from './arqueos';
import { rutasPortal } from './portal';
import { rutasPasoAPaso } from './paso-a-paso';
import { rutasEdicionAprendiz } from './edicion-aprendiz';
import { rutasConciliacionRev } from './conciliacion-rev';
import { rutasBorrador } from './borrador';
import { rutasBancosEdit } from './bancos-edit';
import { rutasErroresAprendiz } from './errores-aprendiz';
import { rutasArqueoAnular } from './arqueo-anular';
import { rutasInventarioMod } from './inventario-mod';
import { rutasAula } from './aula';
import { rutasCartera } from './cartera';
import { rutasExtractoArchivo } from './extracto-archivo';
import { instalarPepsPractica } from './peps-practica';
import { rutasErrorEmpresa } from './error-empresa';
import { rutasCorrigeTodo } from './corrige-todo';
import { rutasMedioPagoDoc } from './medio-pago-doc';
import { rutasFirmas } from './firmas';
import { rutasSencillo } from './sencillo';
import { rutasArchivoDocs } from './archivo-docs';
import { rutasMaestra } from './maestra';
import { rutasConciliacionGuiada } from './conciliacion-guiada';

function crearActivos(taller: TallerActivos): Activos {
  const A = crearBase(taller) as Activos;
  A.app.get('/', () => new Response(
    INDEX_HTML.replace('</head>', '<script src="/comun/subidas.js?v=1"></script>\n</head>').replaceAll('__BASE__', A.BASE).replaceAll('__V__', A.VERSION).replaceAll('Taller Activos I<', `Taller ${A.NOMBRE_TALLER}<`)
      .replaceAll('%3EA1%3C', A.ES_A2 ? '%3EA2%3C' : '%3EA1%3C').replace('<head>', `<head><script>window.TALLER="${A.taller}";</script>`),
    { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } },
  ), 'index');
  rutasDocumentos(A);
  rutasEmpresas(A);
  rutasPos(A);
  rutasCaja(A);
  rutasOperaciones(A);
  rutasInformes(A);
  rutasBancos(A);
  rutasEmpresa(A);
  rutasEjercicios(A);
  rutasDevoluciones(A);
  rutasActivosFijos(A);
  rutasInventario(A);
  rutasActivosEdicion(A);
  rutasConciliacionGuiada(A); // init_conciliacion(app, DB, url_prefix="/conciliacion")
  // ---- módulos, en el orden en que activos2_app.py los instala
  Object.assign(A, rutasReportes(A));
  Object.assign(A, rutasComercial(A));
  rutasCorreccion(A);
  rutasDevolucionesMod(A);
  rutasArqueos(A);
  rutasPortal(A); // perfiles, portal_sso y clave_visible
  rutasPasoAPaso(A);
  rutasEdicionAprendiz(A);
  rutasConciliacionRev(A);
  rutasBorrador(A);
  rutasBancosEdit(A);
  rutasErroresAprendiz(A);
  rutasArqueoAnular(A);
  rutasInventarioMod(A);
  rutasAula(A);
  rutasCartera(A);
  rutasExtractoArchivo(A);
  rutasErrorEmpresa(A);
  rutasCorrigeTodo(A);
  rutasMedioPagoDoc(A);
  rutasFirmas(A);
  rutasSencillo(A);
  if (A.ES_A2) instalarPepsPractica(A); // solo activos2_app.py lo instala
  rutasArchivoDocs(A);
  rutasMaestra(A);
  return A;
}

export const activos1 = crearActivos('activos1');
export const activos2 = crearActivos('activos2');

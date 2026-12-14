# Port de Activos I y II (fase 4)

Fuente: `legacy/activos2/activos2_app.py` (= `legacy/activos1/activos_app.py` + prácticas de cierre, PEPS y archivo de
documentos) y sus módulos. Un solo código en `lib/activos/` para los dos talleres; cada taller es una instancia
(`crearActivos('activos1' | 'activos2')`) con su schema, cookie (`activos1_sesion` / `a2_sesion`) y base (`/activos/`, `/activos2/`).

Cómo se porta (igual que Costos):
- Cada ruta con el nombre de su función de Python (`api_maestros`, `api_crear_doc`…), porque los módulos reemplazan
  vistas por nombre (`app.reemplazar`).
- `g.u` / `g.emp` de Flask → `c.cache` ('u', 'emp').
- `try: … except: pass` alrededor de SQL → `db.intentar()` (SAVEPOINT), porque en Postgres un error aborta la transacción.
- Las horas son de Colombia (`os.environ["TZ"] = "<-05>5"`): `ahora()` = `"%Y-%m-%d %H:%M:%S"` en Bogotá.
- `rows(...)` sin ORDER BY: agregar el orden que daba SQLite (rowid / índice) cuando la respuesta es una lista.

## Entregas
1. PR A: todo `activos2_app.py` + adaptador de Aula y Perfiles para Activos; contrato contra Flask.
2. PR B: módulos (comercial, inventario, cartera, arqueos, paso_a_paso, correccion, errores_aprendiz, borrador,
   devoluciones, firmas_taller, maestra, sencillo, archivo_docs, extracto_archivo, a2_curso, conciliacion_guiada…).

## Avance de activos2_app.py (líneas)
- [x] 1-900 base: constantes, sesión, permisos, libros de cada integrante, prácticas → `lib/activos/base.ts`, `constantes.ts`
- [x] 900-1060 autenticación, estado → `rutas-empresas.ts` (falta el taller guiado de conciliación: módulo, PR B)
- [x] 1060-1612 empresas, usuarios, maestros, saldos iniciales, borrar maestros → `rutas-empresas.ts` (+ registro con código, impresión, logo y datos de facturas como funciones)
- [x] 1612-2131 documentos y asientos, asientos del aprendiz, marca de agua, utilidades y kárdex → `documentos.ts` (+ asegurar_cuenta de reportes.py)
- [x] 1958-3631 kárdex, POS, turnos, arqueos, caja virtual, trampas, imágenes, registro de documentos, modo corrección → `pos.ts`, `caja.ts`, `operaciones.ts`
- [x] 3631-4656 informes, bancos/extractos/conciliación, registro, impresión, logo, datos de facturas, ejemplo → `informes.ts`, `bancos.ts`, `empresa.ts` (registro/unirme en `rutas-empresas.ts`)
- [x] 4656-5317 ejercicios con clave y revisión → `ejercicios.ts` (5141-5317 son cargas únicas por archivo JSON al arrancar: no aplican en Vercel)
- [x] 5317-6445 devoluciones, ajustes, activos fijos, kárdex, estados, caso, editar activo, clave AF → `devoluciones.ts`, `activos-fijos.ts`, `inventario.ts`, `activos-edicion.ts`
- [ ] 6445 reportes.py (módulo instalado dentro del archivo principal)
- [ ] 6503-7044 caja del día, evaluación, instalación de módulos

## No se portan (cargas únicas por archivo al arrancar)
- recuperar_clave.json, imagenes_productos.json, practica_clase.json, cargar_ejercicio.json, practica_kardex.json, practica_af.json,
  borrar_practicas.json, _migrar_hora_colombia, _respaldo_antes_v3: corrieron una vez en PythonAnywhere; sus datos ya están en la base.

## Pendientes que ya se ven
- Funciones usadas que aún no existen en A: avanceGrupo, cargarCaso, crearEmpresaEjemplo, registrarDevolucion, registrarAjuste (y las de secciones siguientes).
- Página `/`: `lib/activos/pagina.ts` (generada de index.html); los módulos firmas, maestra, sencillo y archivo_docs le agregan cosas.
- Frontend estático copiado a public/activos/static y public/activos2/static.
- Quitar la redirección temporal /activos/sso en next.config.ts cuando esté portal_sso.

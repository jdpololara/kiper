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
- [ ] 1-900 base: constantes, sesión, permisos, libros de cada integrante, prácticas
- [ ] 900-1060 autenticación, estado
- [ ] 1060-1612 empresas, usuarios, maestros, saldos iniciales, borrar maestros
- [ ] 1612-1960 documentos y asientos, asientos del aprendiz, marca de agua
- [ ] 1958-3631 kárdex, POS, turnos, arqueos, caja virtual, trampas, imágenes, modo corrección
- [ ] 3631-4656 informes, bancos/extractos/conciliación, registro, impresión, logo, datos de facturas, ejemplo
- [ ] 4656-5317 ejercicios con clave, práctica arqueo y conciliación
- [ ] 5317-6503 devoluciones, ajustes de inventario, activos fijos, kárdex, caso, clave AF, reportes, listas
- [ ] 6503-7044 caja del día, evaluación, instalación de módulos

# Taller de Costos II · Plataforma web

Plataforma para que cada Grupo Colaborativo trabaje en **su empresa** y desarrolle los cuatro sistemas de costeo paso a paso:

- **Costos por procesos** (promedio ponderado): informe de cantidades, producción equivalente, costo unitario, distribución del costo y estado de costos de producción y ventas.
- **Costos por pedidos (órdenes de producción)**: tasa predeterminada de CIF, hojas de costos, CIF sub o sobreaplicados y estado de costos.
- **Costo estándar**: presupuesto de producción, hoja de costo estándar y variaciones de MP (precio y cantidad), MOD (tarifa y eficiencia) y CIF (presupuesto, capacidad y eficiencia).
- **Costeo ABC**: recursos, actividades, inductores, costo y precio por servicio y comparación con el costeo tradicional.

En cada paso los aprendices **escriben sus propios cálculos** y el sistema los compara con el resultado correcto (✔ Correcto / ✘ Revisa). El sistema entrega los cuadros, el estado de costos y las gráficas, y arma un **Informe final** que se imprime o se guarda en PDF.

Los ejemplos que trae cada módulo son los de clase: JARA S.A. (procesos), el archivo de COSTO ESTÁNDAR, A&H Asesorías (ABC) y un ejemplo de muebles por pedido.

---

## 1. Cómo funciona en clase

1. **El instructor entra primero.** La primera cuenta que se crea queda como *instructor*.
2. **Cada grupo crea su empresa.** Un aprendiz se registra, elige "Crear la empresa de mi grupo" y recibe un **código de 6 letras**. Los compañeros escriben ese código al registrarse y quedan en la misma empresa. (El instructor también puede crear las empresas y las cuentas desde el *Panel del instructor*.)
3. **Crear ejercicios.** En la empresa: "+ Nuevo ejercicio de costeo", se elige el sistema y si empieza en blanco (datos de la empresa) o con el ejemplo de clase.
4. **Trabajar paso a paso.** Cada paso tiene: explicación con fórmulas, datos, la tabla *Tus cálculos* (lo que el grupo calcula a mano) y los resultados del sistema. Abajo hay un espacio de *Explicación del grupo* que sale en el informe.
5. **Imágenes.** En la pestaña *Imágenes* o con el botón "📎 Adjuntar imagen" dentro del ejercicio (fotos del producto, la planta, cálculos hechos en el cuaderno…). Se reducen solas para no ocupar espacio.
6. **Historial.** Todo queda registrado con nombre y hora: quién creó, editó (y qué pasos), subió o borró. Desde el historial se puede **restaurar** una versión anterior de un ejercicio.
7. **Entregable.** El paso *Informe final* reúne datos, cálculos del grupo frente al sistema, explicaciones, cuadros, gráficas e imágenes. Botón "🖨 Imprimir / PDF".
8. **Galería.** Si el grupo marca "Publicar en la galería", los demás pueden ver su trabajo en modo lectura (útil para la socialización final).

Los cambios se guardan solos. Si dos compañeros editan el mismo ejercicio a la vez, el sistema avisa y pide recargar para no borrar el trabajo del otro.

### Panel del instructor
- **Usuarios:** crear cuentas, cambiar la empresa de un aprendiz, poner nueva contraseña, borrar.
- **Actividad reciente:** lo último que hizo cada grupo.
- **Ajustes:**
  - *Registro abierto o cerrado.*
  - *Resultados del sistema:* "Mostrar siempre" (modo práctica) o "Solo después de que el aprendiz escriba su cálculo" (modo evaluación: los resultados, cuadros y gráficas aparecen con candado 🔒 hasta que el grupo escriba sus cálculos).
- **Respaldo:** descarga una copia de la base de datos. Recomendado al final de cada sesión.

### Convenciones al escribir números
- Se puede escribir `1.234.567` o `1234567`, y decimales con coma: `159,79`.
- Porcentajes como número: `50` = 50 %.
- En costo estándar y en la variación de CIF de pedidos, la variación **desfavorable se escribe positiva y la favorable negativa**.
- El sistema acepta como correcta una diferencia de redondeo pequeña (hasta $1 o 0,5 %).

---

## 2. Publicarla en internet gratis (PythonAnywhere)

PythonAnywhere tiene un plan gratuito que guarda los datos de forma permanente (512 MB, alcanza para varios grupos con imágenes). La dirección queda como `https://TUUSUARIO.pythonanywhere.com`.

1. Crear una cuenta gratuita (*Beginner*) en https://www.pythonanywhere.com.
2. Ir a **Files** y subir el archivo `taller_costos.zip`.
3. Abrir **Consoles → Bash** y escribir:
   ```
   unzip taller_costos.zip
   ```
   Queda la carpeta `/home/TUUSUARIO/taller_costos`.
4. Ir a **Web → Add a new web app → Next → Manual configuration → Python** (la versión más reciente que ofrezca).
5. En esa misma página, en **Code → WSGI configuration file**, abrir el archivo, borrar todo y pegar (cambiando `TUUSUARIO`):
   ```python
   import sys
   sys.path.insert(0, '/home/TUUSUARIO/taller_costos')
   from app import app as application
   ```
   Guardar.
6. (Opcional, más rápido) En **Static files** agregar: URL `/static/` → Directory `/home/TUUSUARIO/taller_costos/static`.
7. Presionar el botón verde **Reload**.
8. Abrir `https://TUUSUARIO.pythonanywhere.com` y **crear de inmediato la cuenta del instructor** (la primera cuenta es la de administrador). Después compartir el enlace con los aprendices.

Notas del plan gratuito: cada 3 meses hay que entrar a la pestaña *Web* y presionar "Run until 3 months from today" para que siga activa. Flask ya viene instalado.

Para actualizar la aplicación más adelante, se reemplazan los archivos (sin tocar la carpeta `data`, que tiene la base de datos y las imágenes) y se presiona **Reload**.

---

## 2b. Actualizar la página ya publicada (sin perder datos)

1. En PythonAnywhere abre **Files**, entra a tu carpeta de inicio (`/home/jdpololara1/`) y sube `actualizacion_taller.zip` con **Upload a file**.
2. Abre **Consoles → Bash** y escribe: `unzip -o actualizacion_taller.zip`
3. Ve a **Web** y pulsa el botón verde **Reload**.
4. Pide a los aprendices recargar con **Ctrl + F5**.

El zip solo trae `app.py`, `static/` y esta guía. La carpeta `data/` (usuarios, empresas, ejercicios e imágenes) no se toca.

### Novedades
- **v11.4:** módulo **Conciliación bancaria** (carpeta `conciliacion/`). El instructor lo ve en el menú y activa a cada aprendiz (o a todos) en **Conciliación bancaria · aprendices**. El aprendiz solo ve el enlace cuando está activo. Su trabajo se guarda en dos tablas nuevas propias (`modulo_permiso`, `trabajo_conciliacion`).
- **v11.3:** **Inicio** es ahora un tablero. Para el instructor muestra: sesión de hoy, cuántos Grupos Colaborativos van al día, una tabla de avance por grupo (Mi Fábrica, procesos mes 1 y 2, estándar, ABC), los aprendices que necesitan ayuda, el avance de cada aprendiz y la actividad reciente. Para el aprendiz muestra: su avance, la tarea de hoy, lo que le falta y cómo va su grupo. La lista está en el menú **Empresas**.
- **v11.2:** en toda la plataforma se dice **Grupo Colaborativo** en lugar de GAES.
- **v11.1:** se quitó la carga de las 10 empresas del curso: cada Grupo Colaborativo crea su empresa y sube su Excel con **📥 Cargar avances desde Excel**.
- **v11:** (1) En la página de cada empresa el instructor tiene **🧹 Dejar en blanco** (borra ejercicios, cálculos, imágenes, ficha e historial; conserva nombre, código e integrantes) y **🗑 Eliminar empresa**. (2) Los aprendices pueden **📥 Cargar avances desde Excel**: suben su archivo SesionN_MiFabrica, escogen la hoja de su empresa y la plataforma llena Mi Fábrica (tarjeta, Avances 2 y 3) y Costos por procesos mes 1 (grados de avance, Avances 4, 5, 6 y 9) con los cálculos que escribieron. (3) Nuevo menú **Evaluación**: el jurado escoge (o sortea) un ejercicio, el instructor lo asigna a las empresas y ve el avance de cada integrante. Para sumar ejercicios al banco: dentro de cualquier ejercicio, **➕ Agregar al banco de evaluación**. Los aprendices también pueden crear prácticas.
- **v10.3:** dentro de cada ejercicio del plan aparece la barra **Sesión N de 15** con botones **← Sesión anterior** y **Sesión siguiente →** (si el ejercicio de esa sesión no existe, se crea solo). El instructor tiene además **Hacer esta la sesión de hoy**. En el Taller integrador cada sesión tiene su botón para ir a ella.
- **v10.2:** corregida la pérdida de la panadería en «Sesión 1 · Elementos del costo» (faltaban las ventas: 12.000 panes × $1.800 = $21.600.000). Al entrar, la empresa de ejemplo ya creada se completa sola sin borrar nada.
- **v10.1:** menú **Taller integrador**: las 15 sesiones con el ejercicio de clase, el avance de cada Grupo Colaborativo, dónde se hace en la plataforma y la evidencia; botones para descargar el taller en Word y la lámina para proyectar.
- **v10:** desplegable **📘 ¿Qué debo hacer en este paso?** en cada paso (qué hacer, fórmulas y ejemplo de la panadería); botón **🎓 Ver como aprendiz** para el instructor; **🧮 Calculadora** emergente (abajo a la derecha) que escribe el resultado en la casilla; **📗 Tutorial del instructor** en el Panel del instructor (también en Word: `Tutorial_instructor_Taller_Costos.docx`).
- **v9.1:** la empresa de ejemplo se crea sola la primera vez que el instructor entra y aparece arriba en **Inicio → Mi empresa de ejemplo**.
- **v9:** **empresa de ejemplo del docente** (Panadería El Buen Trigo, la de las presentaciones) con todos los pasos resueltos: *Panel del instructor → Curso y sesiones → Crear o completar la empresa de ejemplo*. En costo estándar se puede elegir el método de variaciones de CIF **presupuesto flexible (sesión 12)**.
- **v8.2:** solo se oculta la **comprobación**: el resultado del sistema al lado de cada cálculo del aprendiz. Los datos, totales automáticos y cuadros se ven normal (los cuadros de cada paso aparecen cuando el aprendiz escribió todos sus cálculos de ese paso).
- **v8.1:** al instalar la actualización los resultados quedan **ocultos** para todas las empresas (ya no hay que activarlo); también se ocultan los subtotales de las requisiciones en órdenes de trabajo. Para ver la versión instalada abra `/api/estado` (dice `"version": "11.4"`).
- **v8:** modo **Ocultos** en Ajustes: el aprendiz solo ve si su cálculo cuadra (✔/✘), nunca el valor correcto. En cada empresa, el botón **👁 Mostrar resultados a esta empresa** los libera (y **🔒 Volver a ocultar** los esconde otra vez). Cada integrante escribe *sus propios* cálculos con su cuenta, y el ejercicio solo sale **✔ Completo** cuando todos los integrantes cuadraron; en el ejercicio, en la lista de ejercicios y en el plan se ve quién falta (✔ Ana · ○ Beto).
- **v7:** ficha de la empresa (NIT, sector, dirección, misión, visión, valores y más) y logo, que se reduce solo a 512 px.
- **v6:** nuevo diseño con menú lateral, tarjetas de resumen y colores verde azulado (funciona igual en celular con el botón ☰).
- **v5:** Mi Fábrica, Plan de clases de 15 sesiones, carga de las 10 empresas del curso y asientos contables en costos por procesos.
- **Ruta del taller** en cada empresa: los cinco temas en el orden de clase, con botón "Nuevo ejercicio de este tema".
- Nuevo tema **Elementos y estado de costos** (clasificar erogaciones, materiales usados, estado de costos y estado de resultados en el formato del libro; ejemplo Manufacturas Tecsa).
- Página **Aprende** con la ruta del curso, los elementos del costo, órdenes vs. procesos, el formato del estado de costos, estándar, ABC y un glosario.
- En cada paso, **📘 Ver este paso resuelto con el ejemplo de clase** (se oculta en modo evaluación).
- Estados de costos y de resultados de procesos y órdenes con el mismo formato del libro.

## 2c. Cargar las 10 empresas del curso y avanzar sesión por sesión

Después de instalar la actualización (pasos de la sección 2b):

1. Entre como instructor → **Panel del instructor → Curso y sesiones**.
2. En **Cargar las 10 empresas del curso**, revise la columna “¿Dónde la cargo?”:
   - Si el Grupo Colaborativo ya creó su empresa en la plataforma, elija **Agregar a: (esa empresa)**.
   - Si no, deje **Crear empresa nueva**.
   - Puede escribir el Grupo Colaborativo de cada una.
3. Pulse **Cargar empresas**. Cada empresa queda con **Mi Fábrica** lleno con los avances de las sesiones 1 a 3 (tarjeta de datos, costos por departamento e informe de cantidades), igual al Excel. La tabla final muestra el **código para unirse** de cada empresa: entréguelo a los aprendices.
4. Al empezar cada clase cambie **Sesión actual**. En la pestaña de cada empresa, el **Plan de clases** muestra la sesión de hoy con el botón **Empezar** o **Abrir**; las siguientes quedan con candado.

Desde la sesión 4 el botón **Empezar** crea el siguiente ejercicio con los datos que la empresa ya tiene en Mi Fábrica:

| Sesiones | Ejercicio |
| --- | --- |
| 4 a 6, 8 y 9 | Costos por procesos (mes 1): producción equivalente, informe de costos, asientos contables y estado de costos |
| 7 | Mes 2 con inventario inicial |
| 10 a 12 | Costo estándar |
| 13 y 14 | ABC del servicio |
| 15 | Galería para la muestra final |

La carga no borra nada y se puede repetir sin duplicar: si una empresa ya tiene Mi Fábrica, no se toca.

## 3. Usarla en el computador del salón (sin internet)

Sirve si todos están en la misma red WiFi.

1. Instalar Python 3 (https://www.python.org, marcar "Add Python to PATH").
2. En Windows: doble clic en `iniciar_windows.bat`. En otro sistema: `pip install flask` y luego `python app.py`.
3. En ese computador abrir http://localhost:5000.
4. Los aprendices entran desde su celular o equipo con la IP del computador, por ejemplo `http://192.168.1.10:5000` (la IP se ve con el comando `ipconfig`). Si Windows pregunta por el firewall, permitir el acceso en redes privadas.

Los datos quedan en la carpeta `data/` (base de datos `taller.db` e imágenes). Para respaldar, copiar esa carpeta.

---

## 4. Archivos

| Archivo | Qué es |
|---|---|
| `app.py` | Servidor (Flask + SQLite): cuentas, empresas, ejercicios, imágenes, historial |
| `static/calc.js` | Todas las fórmulas de los cuatro sistemas de costeo |
| `static/modulos.js` | Los pasos, cuadros y gráficas de cada sistema |
| `static/app.js`, `index.html`, `styles.css` | La interfaz |
| `data/` | Se crea sola: base de datos e imágenes |

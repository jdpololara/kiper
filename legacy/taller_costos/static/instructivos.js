/* Instructivos de cada paso ("¿Qué debo hacer en este paso?") y tutorial del instructor por sesión.
   Los ejemplos usan la Panadería El Buen Trigo, la empresa de las presentaciones de clase. */
'use strict';

const INSTRUCTIVOS = {
  /* ------------------------------------------------------------ MI FÁBRICA (sesiones 1 a 3) */
  fabrica: {
    ficha: {
      hacer: [
        'Escriban el nombre de la empresa, el producto, la unidad (pan, bolsa, par…), la producción del mes y el precio de venta.',
        'Escriban los dos departamentos del proceso, en orden (Depto 1 → Depto 2).',
        'Llenen la tabla de materias primas: nombre, unidad de medida, cantidad que lleva UNA unidad de producto y precio por unidad de medida.',
        'Escriban los operarios, el salario mensual y el factor prestacional (MOD).',
        'Llenen la tabla de CIF del mes: arriendo, energía, depreciación, supervisor, aseo…',
        'En "Tus cálculos" escriban, hechos por ustedes, la MOD del mes, el total de MP, el total de CIF, el costo de producción y el costo de una unidad.',
      ],
      formulas: ['MP del mes = Σ (cantidad por unidad × precio) × producción', 'MOD del mes = operarios × salario × (1 + factor prestacional)', 'Costo de producción = MP + MOD + CIF', 'Costo unitario = Costo de producción ÷ unidades producidas'],
      ejemplo: 'Panadería: MP $3.160.000 + MOD $5.500.000 + CIF $5.500.000 = $14.160.000. Entre 12.000 panes: <b>$1.180 por pan</b>.',
      ojo: 'El salario de la vendedora, la publicidad o el contador son <b>gastos</b>, no costo: no van en esta tarjeta.',
    },
    deptos: {
      hacer: [
        'En cada materia prima elijan en qué departamento entra (normalmente toda la MP entra en el Depto 1).',
        'Escriban cuántos operarios trabajan en el Depto 1; los demás quedan en el Depto 2.',
        'En cada CIF escriban cuánto le toca al Depto 1 (lo que no pongan va al Depto 2). Pista: si es de una máquina, va al depto donde está la máquina; si es de toda la planta, repártanlo.',
        'En "Tus cálculos" escriban el costo de cada departamento y lo que cada uno le agrega a una unidad.',
      ],
      formulas: ['Costo del departamento = MP + MOD + CIF del departamento', 'Costo que agrega a cada unidad = Costo del departamento ÷ unidades producidas'],
      ejemplo: 'Panadería: Mezcla y amasado $8.400.000 (<b>$700 por pan</b>) y Horneado y empaque $5.760.000 (<b>$480 por pan</b>). 700 + 480 = $1.180, igual que en la sesión 1.',
      ojo: 'La suma de los dos departamentos debe dar el mismo costo total de la sesión 1. Si no da, falta repartir algún CIF.',
    },
    cantidades: {
      hacer: [
        'Escriban las unidades que se empezaron en el Depto 1 y las que quedaron sin terminar (en proceso) al final del mes en cada departamento.',
        'En "Tus cálculos" completen el informe de cantidades: lo que había por distribuir y cómo se distribuyó.',
      ],
      formulas: ['Terminadas = Total por distribuir − En proceso al final − Perdidas', 'Recibidas en el Depto 2 = Terminadas del Depto 1', 'Total por distribuir = Total distribuido (debe cuadrar)'],
      ejemplo: 'Panadería: se empezaron 12.500; quedaron 500 en Mezcla, así que pasaron <b>12.000</b> a Horneado; allá quedaron 400 en el horno y llegaron <b>11.600</b> a la bodega.',
      ojo: 'En el Depto 2 NO se escriben unidades iniciadas: se reciben solas del Depto 1.',
    },
  },

  /* ------------------------------------------------------------ COSTOS POR PROCESOS */
  procesos: {
    datos: {
      hacer: [
        'Escriban el producto, el período y el enunciado.',
        'Agreguen los departamentos en orden. En el primero escriban las unidades iniciadas.',
        'En cada departamento escriban la MP, la MOD y los CIF del período.',
        'Si quedaron unidades sin terminar del mes anterior, marquen "Sí, hay inventario inicial en proceso" y escriban esas unidades y sus costos (mes 2).',
      ],
      ejemplo: 'Panadería, abril: Mezcla y amasado empieza 12.500 panes, MP $3.250.000, MOD $2.745.000, CIF $2.440.000. Horneado y empaque: MP (bolsas) $580.000, MOD $2.950.000, CIF $2.360.000.',
      ojo: 'Este paso es solo de datos: todavía no hay cálculos que revisar.',
    },
    cantidades: {
      hacer: [
        'Escriban las unidades en proceso al final y las perdidas de cada departamento.',
        'Calculen a mano el informe de cantidades y escríbanlo en "Tus cálculos".',
      ],
      formulas: ['Total por distribuir = Inventario inicial + Iniciadas (o recibidas)', 'Terminadas y transferidas = Total por distribuir − En proceso al final − Perdidas'],
      ejemplo: 'Mezcla: 12.500 − 500 = <b>12.000</b> transferidas. Horneado recibe 12.000: 12.000 − 400 = <b>11.600</b> a la bodega.',
      ojo: 'Lo que recibe un departamento es exactamente lo que terminó el anterior.',
    },
    equivalente: {
      hacer: [
        'Escriban el grado de avance de las unidades en proceso al final, para cada elemento (MP, MOD, CIF), en porcentaje.',
        'Calculen las unidades equivalentes de cada elemento y escríbanlas en "Tus cálculos".',
      ],
      formulas: ['Unidades equivalentes = Terminadas + (En proceso al final × % de avance)', 'Costo del depto anterior: las unidades en proceso siempre lo tienen al 100 %'],
      ejemplo: 'Mezcla: MP 12.000 + 500 × 100 % = <b>12.500</b>; conversión 12.000 + 500 × 40 % = <b>12.200</b>. Horneado (la bolsa se pone al final, 0 %): MP <b>11.600</b>; conversión 11.600 + 400 × 50 % = <b>11.800</b>.',
      ojo: 'Si la MP entra al inicio, las unidades en proceso tienen 100 % de MP. Si entra al final (la bolsa), tienen 0 %.',
    },
    costos: {
      hacer: [
        'Revisen los costos de cada elemento (los del mes, más el inventario inicial si hay).',
        'Dividan cada costo entre sus unidades equivalentes y escriban los costos unitarios.',
        'Sumen para obtener el costo unitario acumulado.',
      ],
      formulas: ['Costo unitario de cada elemento = Costo del elemento ÷ Unidades equivalentes', 'Costo unitario acumulado = Del depto anterior + MP + MOD + CIF'],
      ejemplo: 'Mezcla: MP 3.250.000 ÷ 12.500 = $260; MOD 2.745.000 ÷ 12.200 = $225; CIF 2.440.000 ÷ 12.200 = $200 → <b>$685</b>. Horneado: recibido $685 + MP $50 + MOD $250 + CIF $200 = <b>$1.185</b>.',
      ojo: 'Con inventario inicial (promedio ponderado) se suma el costo del inventario inicial al del mes ANTES de dividir.',
    },
    distribucion: {
      hacer: [
        'Calculen el costo de lo que se transfirió (terminadas × costo unitario acumulado).',
        'Calculen el costo del inventario final en proceso, elemento por elemento, con su grado de avance.',
        'Revisen que lo transferido + lo que queda en proceso dé el total de costos del departamento.',
      ],
      formulas: ['Costo transferido = Terminadas × Costo unitario acumulado', 'Inventario final = En proceso × (% MP × cu MP + % MOD × cu MOD + % CIF × cu CIF) + costo del depto anterior', 'Transferido + Inventario final = Total de costos (cuadre)'],
      ejemplo: 'Mezcla: 12.000 × $685 = <b>$8.220.000</b>; en proceso 500 × $260 + 200 × $425 = <b>$215.000</b>; total $8.435.000 ✔. Horneado: 11.600 × $1.185 = <b>$13.746.000</b>; en proceso $364.000.',
    },
    estado: {
      hacer: [
        'Escriban los inventarios de materias primas (inicial y final), las compras, el inventario inicial de productos terminados, las unidades vendidas, el precio y los gastos.',
        'Armen el estado de costos de producción y ventas y escriban cada resultado en "Tus cálculos".',
      ],
      formulas: ['MP utilizada = Inventario inicial MP + Compras − Inventario final MP', 'Costo de producción = MP utilizada + MOD + CIF', 'Costo de terminados = Costo de producción + Inv. inicial en proceso − Inv. final en proceso', 'Costo de ventas = Inv. inicial terminados + Costo de terminados − Inv. final terminados', 'Utilidad bruta = Ventas − Costo de ventas; Utilidad operacional = Utilidad bruta − Gastos'],
      ejemplo: 'Panadería, abril: MP utilizada $3.830.000; costo de producción $14.325.000; terminados $13.746.000; costo de ventas $13.983.000; ventas 11.800 × $1.800 = $21.240.000; utilidad bruta $7.257.000; utilidad operacional <b>$4.257.000</b>.',
    },
    asientos: {
      hacer: [
        'Lean los asientos que arma el sistema con los costos de cada departamento.',
        'Escriban en "Tus cálculos" los valores que piden (por ejemplo, el débito a costo de ventas y lo transferido entre departamentos).',
      ],
      formulas: ['Producción en proceso Depto 1 (débito) contra Materiales, Nómina y CIF (crédito)', 'Producción en proceso Depto 2 (débito) contra Producción en proceso Depto 1 (crédito) por lo transferido', 'Inventario de productos terminados (débito) contra Producción en proceso del último depto'],
      ejemplo: 'Panadería: Mezcla transfiere $8.220.000 a Horneado; Horneado envía $13.746.000 a la bodega.',
      ojo: 'Las unidades perdidas normales no llevan asiento propio: su costo queda dentro de las unidades buenas.',
    },
  },

  /* ------------------------------------------------------------ ÓRDENES DE TRABAJO */
  pedidos: {
    tasa: {
      hacer: ['Elijan la base para aplicar los CIF (horas de MOD, costo de MOD, horas máquina…).', 'Escriban los CIF presupuestados y la base presupuestada.', 'Calculen la tasa y escríbanla en "Tus cálculos".'],
      formulas: ['Tasa presupuestada = CIF presupuestados ÷ Base presupuestada'],
      ojo: 'La tasa se calcula ANTES del período, con el presupuesto, no con los CIF reales.',
    },
    ordenes: {
      hacer: ['Agreguen cada orden de trabajo (cliente o pedido).', 'En cada orden escriban las requisiciones de materiales (cantidad × valor) y el tiempo de mano de obra (horas × tarifa).', 'Indiquen la base real usada por cada orden y su estado al cierre (en proceso, terminada o vendida).'],
      ojo: 'Solo la materia prima y la mano de obra DIRECTA de cada orden van aquí; lo indirecto entra por la tasa de CIF.',
    },
    hojas: {
      hacer: ['Para cada orden sumen MP, MOD y CIF aplicados (base real × tasa).', 'Escriban el costo total y el costo unitario de cada orden.'],
      formulas: ['CIF aplicados = Base real de la orden × Tasa', 'Costo de la orden = MP + MOD + CIF aplicados', 'Costo unitario = Costo de la orden ÷ unidades'],
    },
    estado: {
      hacer: ['Escriban los CIF reales del período.', 'Calculen la variación de CIF (reales − aplicados) y digan si es subaplicada o sobreaplicada.', 'Completen el estado de costos y la utilidad.'],
      formulas: ['Variación = CIF reales − CIF aplicados', 'Positiva = subaplicados (se suman al costo de ventas); negativa = sobreaplicados (se restan)'],
    },
  },

  /* ------------------------------------------------------------ COSTO ESTÁNDAR (sesiones 10 a 12) */
  estandar: {
    hoja: {
      hacer: [
        'Escriban cada materia prima con su cantidad estándar por unidad y su precio estándar.',
        'Escriban las horas de MOD por unidad y la tarifa por hora (con prestaciones).',
        'Escriban la producción presupuestada y los CIF presupuestados (fijos y variables).',
        'Calculen la hoja de costo estándar y escríbanla en "Tus cálculos".',
      ],
      formulas: ['MP estándar = Σ cantidad estándar × precio estándar', 'MOD estándar = horas por unidad × tarifa', 'Tasa CIF = CIF presupuestados ÷ horas presupuestadas', 'CIF estándar = horas por unidad × tasa', 'Costo estándar = MP + MOD + CIF'],
      ejemplo: 'Pan: harina 0,12 × 2.500 = 300; queso 0,01 × 12.000 = 120; mantequilla 0,005 × 9.000 = 45; bolsa 20 → MP $485. MOD 0,02 h × 15.000 = $300. Tasa 4.800.000 ÷ 240 h = $20.000 → CIF $400. <b>Costo estándar $1.185</b>.',
    },
    real: {
      hacer: ['Escriban las unidades que realmente se produjeron y los CIF reales.', 'Escriban la cantidad real usada y el precio real de cada material, y las horas y la tarifa reales.', 'Calculen lo que se debió usar (estándar permitido) para esa producción real.'],
      formulas: ['Cantidad estándar permitida = cantidad estándar por unidad × unidades reales', 'Horas estándar permitidas = horas por unidad × unidades reales'],
      ejemplo: 'Mayo, 10.000 panes: harina permitida 0,12 × 10.000 = <b>1.200 kg</b> (se usaron 1.150); horas permitidas 0,02 × 10.000 = <b>200 h</b> (se trabajaron 210).',
    },
    var_mp: {
      hacer: ['Calculen la variación de precio y la de cantidad de cada material.', 'Calculen la variación de tarifa y la de eficiencia de la mano de obra.', 'Escriban el signo: positivo si es desfavorable (D), negativo si es favorable (F).'],
      formulas: ['Precio = (PR − PE) × QR', 'Cantidad = (QR − QE) × PE', 'Tarifa = (TR − TE) × HR', 'Eficiencia = (HR − HE) × TE'],
      ejemplo: 'Harina: precio (2.600 − 2.500) × 1.150 = <b>115.000 D</b>; cantidad (1.150 − 1.200) × 2.500 = <b>−125.000 F</b>. MOD: tarifa (14.500 − 15.000) × 210 = <b>−105.000 F</b>; eficiencia (210 − 200) × 15.000 = <b>150.000 D</b>.',
      ojo: 'Desfavorable = costó más de lo previsto. Una variación favorable no siempre es buena: revisen la calidad.',
    },
    var_cif: {
      hacer: ['Elijan el método: en la sesión 12 se usa el <b>presupuesto flexible</b> (tasa fija + variable).', 'Calculen el presupuesto de CIF fijos y el presupuesto ajustado a las horas reales.', 'Calculen las tres variaciones y la total.'],
      formulas: ['Presupuesto ajustado = CIF fijos + tasa variable × horas reales', 'Presupuesto = CIF reales − presupuesto ajustado', 'Capacidad = presupuesto ajustado − tasa total × horas reales', 'Eficiencia = (horas reales − horas estándar) × tasa total', 'Total = CIF reales − CIF aplicados (horas estándar × tasa)'],
      ejemplo: 'Fijos 8.000 × 240 h = $1.920.000; ajustado 1.920.000 + 12.000 × 210 = $4.440.000. Presupuesto 4.300.000 − 4.440.000 = <b>−140.000 F</b>; capacidad 4.440.000 − 20.000 × 210 = <b>240.000 D</b>; eficiencia (210 − 200) × 20.000 = <b>200.000 D</b>; total <b>300.000 D</b>.',
    },
  },

  /* ------------------------------------------------------------ ABC (sesiones 13 y 14) */
  abc: {
    recursos: {
      hacer: ['Escriban los recursos del servicio (salarios, arriendo, transporte…) con su valor del mes.', 'Escriban las actividades (lo que se hace: recibir pedidos, preparar, entregar…).', 'Para cada recurso escriban qué porcentaje consume cada actividad. Cada fila debe sumar 100 %.'],
      ejemplo: 'Desayunos: salarios $4.000.000 → 25 % recibir pedidos, 50 % preparar, 25 % entregar. Arriendo $1.200.000 → $200.000 a recibir (16,67 %) y el resto a preparar. Moto $800.000 → 100 % entregar.',
      ojo: 'Si una fila no suma 100 %, una parte del recurso queda sin asignar.',
    },
    actividades: {
      hacer: ['Calculen cuánto cuesta cada actividad sumando lo que le toca de cada recurso.'],
      formulas: ['Costo de la actividad = Σ (valor del recurso × % que consume)'],
      ejemplo: 'Recibir pedidos $1.200.000; preparar y empacar $3.000.000; entregar $1.800.000. Total $6.000.000.',
    },
    inductores: {
      hacer: ['Escriban el direccionador (inductor) de cada actividad: pedidos, desayunos, entregas…', 'Escriban los objetos de costo (los servicios o productos) y cuánto consume cada uno de cada direccionador.', 'Calculen la tasa de cada actividad.'],
      formulas: ['Tasa = Costo de la actividad ÷ Total del direccionador'],
      ejemplo: '1.200.000 ÷ 400 pedidos = <b>$3.000</b>; 3.000.000 ÷ 1.500 desayunos = <b>$2.000</b>; 1.800.000 ÷ 300 entregas = <b>$6.000</b>.',
    },
    resultados: {
      hacer: ['Calculen el costo ABC de cada objeto (lo que consume × tasa) y su costo por unidad.', 'Compárenlo con el costeo tradicional (todo repartido por unidades).', 'Escriban el precio de venta con el margen.'],
      formulas: ['Costo ABC = Σ (consumo del objeto × tasa de la actividad)', 'Tradicional = Total de costos × (unidades del objeto ÷ unidades totales)'],
      ejemplo: 'Empresariales: 100 × 3.000 + 1.000 × 2.000 + 100 × 6.000 = $2.900.000 → <b>$2.900</b> por desayuno. Sorpresa: <b>$6.200</b>. Tradicional: 6.000.000 ÷ 1.500 = <b>$4.000</b> para todos.',
      ojo: 'El costeo tradicional subsidia al desayuno sorpresa: el ABC muestra que cuesta más porque pide más pedidos y entregas.',
    },
  },

  /* ------------------------------------------------------------ ELEMENTOS Y ESTADO DE COSTOS */
  estado: {
    clasificar: {
      hacer: ['Escriban cada erogación del período con su valor.', 'Clasifiquen cada una: materia prima directa (MD), mano de obra directa (MOD), CIF, gasto de administración o gasto de ventas.', 'Escriban los totales de cada grupo en "Tus cálculos".'],
      formulas: ['Costo = lo que se necesita para PRODUCIR (MD, MOD, CIF)', 'Gasto = administrar o VENDER (no va al costo del producto)'],
      ejemplo: 'Panadería: harina → MD; salario del panadero → MOD; gas del horno → CIF; supervisor → CIF (no transforma el pan); vendedora → gasto de ventas; contador → gasto de administración.',
      ojo: 'Levadura, sal y esencias son CIF (material indirecto): se usan poco y es difícil medirlos por pan.',
    },
    materiales: {
      hacer: ['Escriban el inventario inicial de materiales, las compras, las devoluciones y el inventario final.', 'Calculen los materiales disponibles y los materiales directos usados.'],
      formulas: ['Disponibles = Inventario inicial + Compras netas', 'Usados = Disponibles − Inventario final'],
    },
    estado: {
      hacer: ['Escriban los inventarios de productos en proceso y terminados.', 'Armen el estado de costos de producción y de ventas en el formato del libro.'],
      formulas: ['Costo de producción = MD usados + MOD + CIF', 'Costo de terminados = Costo de producción + Inv. inicial en proceso − Inv. final en proceso', 'Costo de ventas = Inv. inicial terminados + Costo de terminados − Inv. final terminados'],
    },
    resultados: {
      hacer: ['Escriban las ventas y las devoluciones.', 'Armen el estado de resultados hasta la utilidad operacional.'],
      formulas: ['Utilidad bruta = Ventas netas − Costo de ventas', 'Utilidad operacional = Utilidad bruta − Gastos de administración − Gastos de ventas'],
    },
  },
};

/* Tutorial del instructor, sesión por sesión (mismo orden de PLAN_CURSO) */
const TUTORIAL_SESIONES = {
  1: { proyecte: 'Panadería → Sesión 1 · Elementos del costo, y luego Mi Fábrica → Avance 1', aprendices: 'Crean su cuenta, se unen a su empresa con el código y llenan el Avance 1 (ficha y tarjeta de datos) de su fábrica.', claves: 'Diferencia entre costo y gasto. Costo unitario = costo de producción ÷ unidades.' },
  2: { proyecte: 'Panadería → Mi Fábrica → Avance 2 · Costos por departamento', aprendices: 'Reparten la MP, los operarios y los CIF de su fábrica entre los dos departamentos.', claves: 'La suma de los dos departamentos debe dar el mismo costo de la sesión 1 ($700 + $480 = $1.180).' },
  3: { proyecte: 'Panadería → Mi Fábrica → Avance 3 · Informe de cantidades', aprendices: 'Escriben unidades iniciadas y en proceso de su fábrica y arman su informe de cantidades.', claves: 'Por distribuir = distribuido. El Depto 2 recibe lo que terminó el Depto 1.' },
  4: { proyecte: 'Panadería → Costos por procesos (mes 1) → paso Producción equivalente', aprendices: 'Abren "Mi Fábrica · costos por procesos (mes 1)" desde el Plan de clases y escriben el grado de avance de sus unidades en proceso.', claves: 'UE = terminadas + en proceso × % de avance (12.500 y 12.200 en Mezcla).' },
  5: { proyecte: 'Panadería → Costos por procesos (mes 1) → paso Costos y costo unitario (Depto 1)', aprendices: 'Calculen el costo unitario de cada elemento del Depto 1 de su fábrica.', claves: 'Costo ÷ UE. Mezcla: 260 + 225 + 200 = $685.' },
  6: { proyecte: 'Panadería → Costos por procesos (mes 1) → pasos Costos y Distribución del costo (Depto 2)', aprendices: 'Completan el Depto 2: costo recibido, costos propios, transferido a bodega e inventario final.', claves: 'Costo acumulado del pan $1.185; terminados $13.746.000.' },
  7: { proyecte: 'Panadería → Mi Fábrica · mes 2 con inventario inicial', aprendices: 'Abren el mes 2 de su fábrica: el inventario inicial ya viene cargado; escriben lo nuevo del mes.', claves: 'Promedio ponderado: se suma el costo del inventario inicial antes de dividir ($710 en mayo).' },
  8: { proyecte: 'Panadería → Sesión 8 · Junio: unidades perdidas, y luego el paso Asientos contables del mes 1', aprendices: 'Escriben sus unidades perdidas normales y los asientos del mes 1 de su fábrica.', claves: 'Las perdidas normales no entran en las UE: su costo lo absorben las buenas.' },
  9: { proyecte: 'Panadería → Costos por procesos (mes 1) → paso Estado de costos', aprendices: 'Arman el estado de costos de producción y ventas de su fábrica (parte 1 del entregable).', claves: 'MP utilizada, costo de producción, de terminados y de ventas; utilidad operacional $4.257.000.' },
  10: { proyecte: 'Panadería → Mi Fábrica · costo estándar → paso Hoja de costo estándar', aprendices: 'Arman la hoja de costo estándar de su producto.', claves: 'Estándar del pan $1.185 = MP 485 + MOD 300 + CIF 400.' },
  11: { proyecte: 'Panadería → costo estándar → pasos Producción real y Variaciones de MP y MOD', aprendices: 'Escriben lo que realmente pasó en su fábrica y calculan las variaciones de MP y MOD.', claves: 'Signo positivo = desfavorable. Harina: precio 115.000 D, cantidad 125.000 F.' },
  12: { proyecte: 'Panadería → costo estándar → paso Variaciones de CIF (presupuesto flexible)', aprendices: 'Calculan las tres variaciones de CIF y escriben recomendaciones.', claves: 'Presupuesto −140.000 F, capacidad 240.000 D, eficiencia 200.000 D, total 300.000 D.' },
  13: { proyecte: 'Panadería → Mi Fábrica · ABC del servicio → pasos Recursos, Costo de las actividades y Direccionadores', aprendices: 'Arman el mapa de actividades del servicio de su empresa.', claves: 'Tasas: $3.000 por pedido, $2.000 por desayuno, $6.000 por entrega.' },
  14: { proyecte: 'Panadería → ABC del servicio → paso Costo y precio por objeto', aprendices: 'Comparan el ABC con el costeo tradicional (parte 2 del entregable).', claves: 'Empresarial $2.900, sorpresa $6.200 frente a $4.000 tradicional.' },
  15: { proyecte: 'El Informe final de cada ejercicio (botón Imprimir / PDF)', aprendices: 'Imprimen o guardan en PDF sus informes finales para la muestra y la entrevista.', claves: 'Revise en cada empresa que todos los integrantes hayan cuadrado (✔ Completo).' },
};

function htmlInstructivo(tipo, pasoId, abierto) {
  const g = (INSTRUCTIVOS[tipo] || {})[pasoId];
  if (!g) return '';
  return `<details class="instructivo no-imprimir"${abierto ? ' open' : ''}>
    <summary>📘 ¿Qué debo hacer en este paso?</summary>
    <div class="instructivo-cuerpo">
      <ol>${g.hacer.map((x) => `<li>${x}</li>`).join('')}</ol>
      ${g.formulas ? `<p><b>Fórmulas</b></p>${g.formulas.map((f) => `<p class="formula">${f}</p>`).join(' ')}` : ''}
      ${g.ejemplo ? `<p class="instructivo-ej"><b>🍞 Así se hizo con la panadería:</b> ${g.ejemplo}</p>` : ''}
      ${g.ojo ? `<p class="instructivo-ojo"><b>⚠ Ojo:</b> ${g.ojo}</p>` : ''}
    </div></details>`;
}

if (typeof module !== 'undefined') module.exports = { INSTRUCTIVOS, TUTORIAL_SESIONES };

/* Inventario como en un sistema contable real (estilo Alegra), igual en Activos I y Activos II · 2026-11-29
   #/items             Ítems de venta (lista con buscador y filtros)
   #/items/<id>[/tab]  Ficha del ítem: General · Kárdex · Bodegas · Documentos · Cuentas contables
   #/inventario        Valor de inventario (fecha de corte, bodega, Excel, cuadre con la cuenta 1435)
   #/ajustes_inv[/nuevo]  Ajustes de inventario con varias líneas (aumentar o disminuir) y el asiento que genera
   #/gestion_items     Importar y exportar ítems con Excel
   #/bodegas           Bodegas y traslados entre bodegas
   #/categorias        Categorías con sus cuentas contables
   Siempre con una nota «¿Qué está pasando?» para que el aprendiz entienda la contabilidad detrás de cada pantalla. */
(function () {
  const css = `
.iv-cab{display:flex;flex-wrap:wrap;gap:12px;align-items:flex-start;justify-content:space-between;margin-bottom:6px}
.iv-cab h1{margin:0 0 4px}.iv-cab .sub{margin:0;max-width:720px}
.iv-bots{display:flex;flex-wrap:wrap;gap:8px;align-items:center;position:relative}
.iv-mas{position:relative}.iv-mas>div{position:absolute;right:0;top:calc(100% + 4px);background:#fff;border:1px solid var(--borde);border-radius:10px;box-shadow:0 10px 28px rgba(0,0,0,.14);min-width:240px;z-index:50;padding:6px;display:none}
.iv-mas.abierto>div{display:block}.iv-mas a{display:block;padding:8px 10px;border-radius:8px;color:var(--texto);text-decoration:none;font-size:14px}.iv-mas a:hover{background:var(--verde-c)}
.iv-filtros{display:flex;flex-wrap:wrap;gap:10px;align-items:end;background:#fff;border:1px solid var(--borde);border-radius:12px;padding:10px 12px;margin:12px 0}
.iv-filtros .campo{margin:0;min-width:150px}.iv-filtros input,.iv-filtros select{min-width:150px}
.iv-est{display:inline-block;border-radius:20px;padding:2px 10px;font-size:12.5px;font-weight:700}
.iv-est.on{background:#e3f4ee;color:#11795f}.iv-est.off{background:#eef0f2;color:#6b7280}.iv-est.bajo{background:#fdecea;color:#b3261e}
.iv-nota{border:1px dashed var(--verde);background:var(--verde-c);border-radius:12px;padding:10px 14px;margin:10px 0;font-size:14px}
.iv-nota summary{cursor:pointer;font-weight:700;color:var(--verde-o)}.iv-nota p{margin:6px 0}
.iv-tabs{display:flex;flex-wrap:wrap;gap:4px;border-bottom:2px solid var(--borde);margin:14px 0 12px}
.iv-tabs a{padding:8px 14px;border-radius:10px 10px 0 0;text-decoration:none;color:var(--suave);font-weight:600;margin-bottom:-2px;border-bottom:2px solid transparent}
.iv-tabs a.act{color:var(--verde-o);border-bottom-color:var(--verde)}
.iv-chips{display:flex;flex-wrap:wrap;gap:6px;margin:4px 0 0}.iv-chip{background:#eef0f2;border-radius:20px;padding:2px 10px;font-size:12.5px}
.iv-asiento td,.iv-asiento th{font-size:13.5px}
.iv-lin select,.iv-lin input{min-width:0}.iv-lin select[data-k=producto_id]{min-width:210px}.iv-lin select[data-k=tipo]{min-width:130px}
.kx td:first-child{white-space:nowrap}
.iv-res{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:10px;margin:10px 0}
@media print{.iv-filtros,.iv-bots,.iv-tabs,.iv-nota{display:none!important}}
`;
  const st = document.createElement("style"); st.textContent = css; document.head.appendChild(st);

  const nota = (tit, html, abierta) => `<details class="iv-nota" ${abierta ? "open" : ""}><summary>📘 ${tit}</summary>${html}</details>`;
  const est = (p) => p.activo === 0 ? '<span class="iv-est off">Inactivo</span>' : p.bajo_minimo ? '<span class="iv-est bajo">Bajo el mínimo</span>' : '<span class="iv-est on">Activo</span>';
  const metodoTxt = (m) => m === "peps" ? "PEPS (primeras en entrar, primeras en salir)" : "Promedio ponderado";
  const masAcciones = (items) => `<div class="iv-mas"><button class="btn gris" type="button" onclick="this.parentNode.classList.toggle('abierto')">Más acciones ▾</button><div>${items.filter(Boolean).join("")}</div></div>`;
  document.addEventListener("click", (ev) => { $$(".iv-mas.abierto").forEach((m) => { if (!m.contains(ev.target)) m.classList.remove("abierto"); }); });
  const LS = (k, v) => { try { if (v === undefined) return JSON.parse(localStorage.getItem("iv_" + k) || "null"); localStorage.setItem("iv_" + k, JSON.stringify(v)); } catch (e) { return null; } };

  // ------------------------------------------------------------ Ítems de venta
  RUTAS.items = async (p) => {
    if (p[0] === "nuevo") return nuevoItem();
    if (p[0]) return fichaItem(+p[0], p[1] || LS("tab") || "general");
    await recargarMaestros();
    const r = await api("inv/items");
    const f = LS("filtro") || { q: "", cat: "", est: "activos", bajo: false };
    marco("Ítems de venta", `<div class="iv-cab"><div><h1>Ítems de venta</h1><p class="sub">Cree, edite y administre los productos que vende. Cada producto inventariable lleva su kárdex con la fórmula <b>${metodoTxt(r.metodo)}</b>.</p></div>
      <div class="iv-bots">${puede("maestros") ? '<a class="btn" href="#/items/nuevo">+ Nuevo ítem</a>' : ""}${masAcciones([
        puede("maestros") && '<a href="#/gestion_items">⬆️ Importar ítems desde Excel</a>', '<a href="api/inv/items.xlsx">⬇️ Exportar ítems a Excel</a>',
        '<a href="#/inventario">📦 Valor de inventario</a>', puede("inventario") && '<a href="#/ajustes_inv/nuevo">⚖️ Nuevo ajuste de inventario</a>', '<a href="#/categorias">🏷️ Categorías</a>', '<a href="#/bodegas">🏬 Bodegas</a>'])}</div></div>
      <div class="iv-filtros"><div class="campo"><label>Buscar</label><input id="ivq" placeholder="Nombre o código" value="${esc(f.q)}"></div>
        <div class="campo"><label>Categoría</label><select id="ivc"><option value="">Todas</option>${r.categorias.map((c) => `<option ${c === f.cat ? "selected" : ""}>${esc(c)}</option>`).join("")}</select></div>
        <div class="campo"><label>Estado</label><select id="ive">${[["activos", "Activos"], ["inactivos", "Inactivos"], ["todos", "Todos"]].map(([v, t]) => `<option value="${v}" ${v === f.est ? "selected" : ""}>${t}</option>`).join("")}</select></div>
        <label style="display:flex;gap:6px;align-items:center;margin-bottom:8px"><input type="checkbox" id="ivb" style="width:auto" ${f.bajo ? "checked" : ""}> Solo los que están bajo el mínimo</label></div>
      <div class="tabla-env"><table id="ivt"></table></div>
      ${nota("¿De dónde sale la cantidad disponible y el costo?", `<p>La <b>cantidad disponible</b> es el saldo del kárdex: lo que entró (saldo inicial, compras, devoluciones de clientes, sobrantes) menos lo que salió (ventas, devoluciones a proveedores, faltantes).</p>
        <p>El <b>costo promedio</b> es el valor del kárdex dividido entre la cantidad. Con promedio ponderado cambia en cada compra; con PEPS sale primero lo más antiguo. Toque un ítem para ver su kárdex.</p>`)}`);
    const pinta = () => {
      const q = $("#ivq").value.trim().toLowerCase(), cat = $("#ivc").value, e = $("#ive").value, bajo = $("#ivb").checked;
      LS("filtro", { q, cat, est: e, bajo });
      const L = r.items.filter((x) => (!q || (x.nombre + " " + (x.codigo || "")).toLowerCase().includes(q)) && (!cat || x.categoria === cat)
        && (e === "todos" || (e === "activos" ? x.activo !== 0 : x.activo === 0)) && (!bajo || x.bajo_minimo));
      $("#ivt").innerHTML = `<tr><th>Nombre</th><th>Código</th><th>Categoría</th><th class="n">Precio de venta</th><th class="n">Cantidad disponible</th><th class="n">Costo promedio</th><th class="n">Valor</th><th>Estado</th></tr>
        ${L.map((x) => `<tr class="clic" onclick="location.hash='#/items/${x.id}'"><td><b>${esc(x.nombre)}</b>${x.descripcion ? `<div class="ayuda">${esc(x.descripcion)}</div>` : ""}</td><td>${esc(x.codigo || "")}</td><td>${esc(x.categoria || "")}</td>
          <td class="n">${$m(x.precio)}</td><td class="n">${cnt(x.stock)} ${esc(x.unidad || "")}</td><td class="n">${$d(x.costo_prom)}</td><td class="n">${$m(x.valor)}</td><td>${est(x)}</td></tr>`).join("")
        || '<tr><td colspan="8" class="ayuda">No hay ítems con esos filtros.</td></tr>'}
        ${L.length ? `<tr class="total"><td colspan="6">${L.length} ítem(s)</td><td class="n">${$m(L.reduce((s, x) => s + (x.valor || 0), 0))}</td><td></td></tr>` : ""}`;
    };
    ["#ivq", "#ivc", "#ive", "#ivb"].forEach((s) => { $(s).oninput = pinta; $(s).onchange = pinta; });
    pinta();
  };

  async function nuevoItem() {
    await recargarMaestros();
    const cats = (await api("inv/categorias")).categorias;
    marco("Nuevo ítem", `<a class="btn gris" href="#/items">← Ítems de venta</a><h1 style="margin-top:12px">Nuevo ítem de venta</h1>
      <div class="tarjeta" id="fni"><div class="campos">
        <div class="campo"><label>Tipo</label><select name="tipo_item"><option value="producto">Producto (inventariable, lleva kárdex)</option><option value="servicio">Servicio (no lleva inventario)</option></select></div>
        <div class="campo"><label>Nombre</label><input name="nombre" required></div><div class="campo"><label>Código (referencia)</label><input name="codigo"></div>
        <div class="campo"><label>Unidad de medida</label><input name="unidad" value="unidad"></div>
        <div class="campo"><label>Categoría</label><input name="categoria" list="ivcats"><datalist id="ivcats">${cats.map((c) => `<option value="${esc(c.nombre)}">`).join("")}</datalist></div>
        <div class="campo"><label>Descripción</label><input name="descripcion"></div></div>
        <h3>Precio</h3><div class="campos"><div class="campo"><label>Precio de venta (sin IVA)</label><input name="precio" inputmode="numeric" id="nip"></div>
          <div class="campo"><label>Impuesto (IVA %)</label><select name="iva" id="niv">${[19, 5, 0].map((x) => `<option>${x}</option>`).join("")}</select></div>
          <div class="campo"><label>Precio total (con IVA)</label><input id="nit" disabled></div></div>
        <div id="niinv"><h3>Inventario inicial <span class="ayuda">(opcional)</span></h3><div class="campos"><div class="campo"><label>Cantidad inicial</label><input name="stock" inputmode="decimal"></div>
          <div class="campo"><label>Costo por unidad</label><input name="costo" inputmode="numeric"></div><div class="campo"><label>Fecha</label><input type="date" name="fecha" value="${S.estado.empresa.fecha_inicio || hoy()}"></div></div>
          <p class="ayuda">Si escribe cantidad y costo, se registra el inventario inicial con un comprobante: débito 143505 Mercancías no fabricadas por la empresa y crédito 310505 Aporte de los socios. Ese es el primer renglón del kárdex.</p></div>
        <div class="acciones"><button class="btn" id="bgni">Guardar ítem</button><a class="btn gris" href="#/items">Cancelar</a></div></div>`);
    const tot = () => $("#nit").value = $m(Math.round(nm($("#nip").value) * (1 + nm($("#niv").value) / 100)));
    $("#nip").oninput = tot; $("#niv").onchange = tot;
    $("[name=tipo_item]").onchange = (ev) => $("#niinv").classList.toggle("oculto", ev.target.value === "servicio");
    $("#bgni").onclick = () => intenta(async () => {
      const d = form("#fni"); if (d.tipo_item === "servicio") { d.stock = 0; d.costo = 0; }
      d.precio = nm(d.precio); d.stock = nm(d.stock); d.costo = nm(d.costo);
      const r = await api("productos", { body: d });
      await api("inv/items/" + r.id, { method: "PUT", body: { descripcion: d.descripcion, categoria: d.categoria, unidad: d.unidad } });
      toast("Ítem creado"); location.hash = "#/items/" + r.id;
    });
  }

  // ------------------------------------------------------------ Ficha del ítem
  async function fichaItem(pid, tab) {
    await recargarMaestros();
    const r = await api("inv/items/" + pid), it = r.item, peps = r.metodo === "peps";
    LS("tab", tab);
    const T = [["general", "General"], ["kardex", "Kárdex"], ["bodegas", "Bodegas"], ["documentos", "Documentos"], ["cuentas", "Cuentas contables"]];
    let cuerpo = "";
    if (tab === "general") {
      cuerpo = `<div class="rejilla"><div class="tarjeta"><h3 style="margin-top:0">Datos del ítem</h3>
          <div class="renglon"><span>Tipo</span><span>${it.tipo_item === "servicio" ? "Servicio" : "Producto inventariable"}</span></div>
          <div class="renglon"><span>Código</span><span>${esc(it.codigo || "—")}</span></div><div class="renglon"><span>Unidad</span><span>${esc(it.unidad || "unidad")}</span></div>
          <div class="renglon"><span>Categoría</span><span>${esc(it.categoria || "—")}</span></div><div class="renglon"><span>Descripción</span><span>${esc(it.descripcion || "—")}</span></div>
          <div class="renglon"><span>Precio de venta</span><span>${$m(it.precio)} + IVA ${it.iva}% = ${$m(Math.round(it.precio * (1 + it.iva / 100)))}</span></div>
          <div class="renglon"><span>Venta en negativo</span><span>No permitida (no se puede vender lo que no hay en el kárdex)</span></div></div>
        <div class="tarjeta"><h3 style="margin-top:0">Movimientos (unidades)</h3>
          <div class="renglon"><span>Comprado</span><span>${cnt(r.totales.compras)}</span></div><div class="renglon"><span>Vendido</span><span>${cnt(r.totales.ventas)}</span></div>
          <div class="renglon"><span>Devoluciones (neto)</span><span>${cnt(r.totales.devoluciones)}</span></div><div class="renglon"><span>Ajustes y toma física (neto)</span><span>${cnt(r.totales.ajustes)}</span></div>
          <div class="renglon fuerte"><span>Cantidad disponible</span><span>${cnt(it.stock)} ${esc(it.unidad || "")}</span></div></div></div>
        ${puede("maestros") ? `<div class="tarjeta" id="fei"><h3 style="margin-top:0">Editar</h3><div class="campos"><div class="campo"><label>Categoría</label><input name="categoria" value="${esc(it.categoria || "")}"></div>
          <div class="campo"><label>Unidad</label><input name="unidad" value="${esc(it.unidad || "unidad")}"></div><div class="campo"><label>Descripción</label><input name="descripcion" value="${esc(it.descripcion || "")}"></div>
          <div class="campo"><label>Estado</label><select name="activo"><option value="1">Activo</option><option value="0" ${it.activo === 0 ? "selected" : ""}>Inactivo (no aparece para vender)</option></select></div></div>
          <p class="ayuda">El nombre, el código, el precio y el IVA se cambian en <a href="#/productos">Productos y servicios</a>.</p><button class="btn" id="bgei">Guardar</button></div>` : ""}`;
    } else if (tab === "kardex") {
      const capas = (c) => (c || []).map(([q, v]) => `${cnt(q)} × ${$d(q ? v / q : 0)}`).join("<br>");
      cuerpo = `<div class="iv-bots" style="margin-bottom:8px"><button class="btn sec" onclick="print()">Imprimir</button><a class="btn gris" href="api/inv/items/${pid}/kardex.xlsx">Descargar Excel</a></div>
        <div class="tabla-env"><table class="kx"><tr><th rowspan="2">Fecha</th><th rowspan="2">Documento</th><th rowspan="2">Detalle</th><th colspan="3" style="text-align:center">Entradas</th><th colspan="3" style="text-align:center">Salidas</th><th colspan="3" style="text-align:center">Saldo</th></tr>
        <tr><th class="n">Cant.</th><th class="n">C/u</th><th class="n">Total</th><th class="n">Cant.</th><th class="n">C/u</th><th class="n">Total</th><th class="n">Cant.</th><th class="n">${peps ? "Capas" : "Promedio"}</th><th class="n">Total</th></tr>
        ${r.movimientos.map((m) => `<tr class="${m.anulado ? "anulado" : ""}"><td>${esc(m.fecha)}</td><td>${m.documento_id ? `<a href="#/doc/${m.documento_id}">${esc(m.numero || "")}</a>` : ""}</td><td class="ayuda">${esc(m.tipo)} ${esc(m.detalle || "")}${m.anulado ? " · anulado" : ""}</td>
          <td class="n">${m.ent_cant ? cnt(m.ent_cant) : ""}</td><td class="n">${m.ent_cant ? $d(m.ent_cu) : ""}</td><td class="n">${m.ent_total ? $m(m.ent_total) : ""}</td>
          <td class="n">${m.sal_cant ? cnt(m.sal_cant) : ""}</td><td class="n">${m.sal_cant ? $d(m.sal_cu) : ""}</td><td class="n">${m.sal_total ? $m(m.sal_total) : ""}</td>
          <td class="n"><b>${cnt(m.saldo_cant)}</b></td><td class="n">${peps ? capas(m.capas) : $d(m.promedio)}</td><td class="n"><b>${$m(m.saldo_total)}</b></td></tr>`).join("")
          || '<tr><td colspan="12" class="ayuda">Este ítem todavía no tiene movimientos.</td></tr>'}</table></div>
        ${nota(peps ? "Cómo se lee este kárdex (PEPS)" : "Cómo se lee este kárdex (promedio ponderado)", peps
          ? "<p>Cada saldo muestra sus <b>capas</b>: cuántas unidades quedan a cada costo. Cuando se vende, sale primero la capa más antigua. Una devolución de un cliente vuelve con el costo con que salió.</p>"
          : "<p>En cada <b>entrada</b> se suma la cantidad y el valor y se calcula el nuevo promedio: saldo total ÷ saldo en cantidad. Las <b>salidas</b> salen a ese promedio. Un flete solo suma valor (no unidades) y por eso sube el promedio.</p>")}`;
    } else if (tab === "bodegas") {
      cuerpo = `<div class="tabla-env"><table id="ivbod"><tr><th>Bodega</th><th class="n">Cantidad inicial</th><th class="n">Cantidad actual</th><th class="n">Cantidad mínima</th><th class="n">Cantidad máxima</th></tr>
        ${r.bodegas.map((b) => `<tr><td>${esc(b.nombre)}${b.principal ? ' <span class="iv-chip">Principal</span>' : ""}</td><td class="n">${cnt(b.inicial)}</td><td class="n"><b>${cnt(b.actual)}</b>${b.minimo != null && b.actual < b.minimo ? ' <span class="iv-est bajo">bajo</span>' : ""}</td>
          <td class="n"><input data-mi="${b.id}" value="${b.minimo ?? ""}" inputmode="decimal" style="max-width:110px;text-align:right" ${puede("maestros") ? "" : "disabled"}></td>
          <td class="n"><input data-ma="${b.id}" value="${b.maximo ?? ""}" inputmode="decimal" style="max-width:110px;text-align:right" ${puede("maestros") ? "" : "disabled"}></td></tr>`).join("")}</table></div>
        ${puede("maestros") ? '<div class="acciones"><button class="btn" id="bgbod">Guardar mínimos y máximos</button><a class="btn gris" href="#/bodegas">Bodegas y traslados</a></div>' : ""}
        ${nota("¿Para qué sirven la mínima y la máxima?", "<p>La <b>cantidad mínima</b> avisa cuándo hay que volver a comprar (el ítem sale «Bajo el mínimo» en la lista). La <b>máxima</b> evita comprar de más y tener plata quieta en la bodega.</p>")}`;
    } else if (tab === "documentos") {
      cuerpo = `<div class="tabla-env"><table><tr><th>Fecha</th><th>Documento</th><th>Tercero</th><th class="n">Total</th><th>Estado</th></tr>
        ${r.documentos.map((d) => `<tr class="clic" onclick="location.hash='#/doc/${d.id}'"><td>${esc(d.fecha)}</td><td><b>${esc(d.numero)}</b> <span class="ayuda">${esc((S.m.nombres_doc || {})[d.tipo] || d.tipo)}</span></td><td>${esc(d.tercero || "")}</td><td class="n">${$m(d.total)}</td><td>${d.estado === "activo" ? '<span class="iv-est on">Activo</span>' : '<span class="iv-est off">Anulado</span>'}</td></tr>`).join("")
        || '<tr><td colspan="5" class="ayuda">No hay documentos con este ítem.</td></tr>'}</table></div>`;
    } else {
      const C = r.cuentas, nom = (c) => (S.m.cuentas.find((x) => x.codigo === c) || {}).nombre || "";
      cuerpo = `<div class="tabla-env"><table><tr><th>Cuenta</th><th>Código</th><th>Cuándo se mueve</th></tr>
        <tr><td><b>Inventario</b></td><td>${C.inventario} ${esc(nom(C.inventario))}</td><td>Débito cuando entra mercancía (compra, devolución de un cliente, sobrante). Crédito cuando sale (venta al costo, devolución al proveedor, faltante).</td></tr>
        <tr><td><b>Ventas</b></td><td>${C.ventas} ${esc(nom(C.ventas))}</td><td>Crédito por el precio de venta sin IVA en cada factura o venta POS.</td></tr>
        <tr><td><b>Costo de ventas</b></td><td>${C.costo} ${esc(nom(C.costo))}</td><td>Débito por el costo del kárdex de lo que se vendió (contra el inventario).</td></tr>
        <tr><td><b>Devoluciones en ventas</b></td><td>${C.devoluciones} ${esc(nom(C.devoluciones))}</td><td>Débito cuando un cliente devuelve mercancía (nota crédito).</td></tr></table></div>
        ${nota("La venta mueve dos asientos", `<p>Al vender se hacen <b>dos registros</b>: el ingreso (cliente o caja contra ${C.ventas} y el IVA) y el costo (${C.costo} contra ${C.inventario}) por lo que dice el kárdex. Así el inventario de la contabilidad siempre es igual a la suma de los kárdex.</p>`, true)}`;
    }
    let frente = "";
    if (tab === "kardex" || tab === "general") {
      try { const cl = await api(`inv/items/${pid}/clave`);
        if (cl.comparaciones.length) frente = `<div class="tarjeta"><h3 style="margin-top:0">🎯 Su kárdex frente a la clave</h3>${cl.comparaciones.map((c) => `<div class="renglon"><span><b>${esc(c.ejercicio)}</b> · saldo al ${esc(c.hasta)}: ${cnt(c.mio_cant)} unidades por ${$m(c.mio_valor)}
          ${cl.instructor ? `<br><span class="ayuda">Clave: ${c.clave_cant != null ? cnt(c.clave_cant) + " unidades por " : ""}${$m(c.clave_valor)}</span>` : ""}</span><span>${c.ok ? '<span class="iv-est on">✔ Cuadra</span>' : `<span class="iv-est bajo">✗ No cuadra${c.cant_ok ? " (revise los valores)" : " (revise las cantidades)"}</span>`}</span></div>`).join("")}
          <p class="ayuda" style="margin-bottom:0">${cl.instructor ? "Usted ve los valores de la clave; el aprendiz solo ve si cuadra." : "Si no cuadra, compare renglón por renglón: fechas, cantidades y costos de cada compra y venta. El instructor ve la solución."}</p></div>`;
      } catch (e) { /* sin práctica */ }
    }
    if (frente) cuerpo = frente + cuerpo;
    marco(it.nombre, `<a class="btn gris no-imp" href="#/items">← Ítems de venta</a>
      <div class="iv-cab" style="margin-top:12px"><div><h1>${esc(it.nombre)}</h1><div class="iv-chips"><span class="iv-chip">${esc(it.codigo || "sin código")}</span><span class="iv-chip">${it.tipo_item === "servicio" ? "Servicio" : "Inventariable"}</span><span class="iv-chip">${peps ? "PEPS" : "Promedio ponderado"}</span><span class="iv-chip">${esc(it.unidad || "unidad")}</span>${est(it)}</div></div>
        <div class="iv-bots">${puede("inventario") ? `<a class="btn sec" href="#/ajustes_inv/nuevo/${pid}">Nuevo ajuste</a>` : ""}${masAcciones(['<a href="api/inv/items/' + pid + '/kardex.xlsx">⬇️ Kárdex en Excel</a>', '<a href="#/inventario">📦 Valor de inventario</a>', puede("compras") && '<a href="#/compras/nueva">🛒 Registrar compra</a>'])}</div></div>
      <div class="cuadros"><div class="cuadro"><div class="et">Precio de venta</div><div class="val">${$m(it.precio)}</div></div><div class="cuadro"><div class="et">Costo promedio</div><div class="val">${$d(it.costo_prom)}</div></div>
        <div class="cuadro"><div class="et">Cantidad disponible</div><div class="val">${cnt(it.stock)} <small>${esc(it.unidad || "")}</small></div></div><div class="cuadro"><div class="et">Valor en inventario</div><div class="val">${$m(it.valor)}</div></div></div>
      <div class="iv-tabs">${T.map(([k, t]) => `<a href="#/items/${pid}/${k}" class="${k === tab ? "act" : ""}">${t}</a>`).join("")}</div>${cuerpo}`);
    if ($("#bgei")) $("#bgei").onclick = () => intenta(async () => { const d = form("#fei"); d.activo = d.activo === "1"; await api("inv/items/" + pid, { method: "PUT", body: d }); toast("Ítem guardado"); fichaItem(pid, "general"); });
    if ($("#bgbod")) $("#bgbod").onclick = () => intenta(async () => {
      const bod = r.bodegas.map((b) => ({ id: b.id, minimo: $(`[data-mi="${b.id}"]`).value, maximo: $(`[data-ma="${b.id}"]`).value }));
      await api("inv/items/" + pid, { method: "PUT", body: { bodegas: bod } }); toast("Guardado"); fichaItem(pid, "bodegas"); });
  }

  // ------------------------------------------------------------ Valor de inventario
  const inventarioBase = RUTAS.inventario;
  RUTAS.inventario = async (p) => {
    if (p[0]) return inventarioBase(p);
    const f = LS("valor") || {};
    const hasta = f.hasta || hoy(), bod = f.bodega || "";
    const r = await api(`inv/valor?hasta=${hasta}${bod ? "&bodega=" + bod : ""}`);
    const cuadra = Math.abs(r.total - r.cuenta_1435) < 1;
    marco("Valor de inventario", `<div class="iv-cab"><div><h1>Valor de inventario</h1><p class="sub">Cantidad, costo promedio y valor total de los ítems a la fecha de corte. Fórmula de costo: <b>${metodoTxt(r.metodo)}</b>.</p></div>
      <div class="iv-bots"><a class="btn sec" id="ivxl" href="api/inv/valor.xlsx?hasta=${hasta}${bod ? "&bodega=" + bod : ""}">Descargar Excel</a><button class="btn gris" onclick="print()">Imprimir</button></div></div>
      <div class="iv-filtros"><div class="campo"><label>Hasta</label><input type="date" id="vhas" value="${hasta}"></div>
        <div class="campo"><label>Bodega</label><select id="vbod"><option value="">Todas</option>${r.bodegas.map((b) => `<option value="${b.id}" ${b.id == bod ? "selected" : ""}>${esc(b.nombre)}</option>`).join("")}</select></div>
        <div class="campo"><label>Buscar</label><input id="vq" placeholder="Nombre o código"></div></div>
      <div class="cuadros"><div class="cuadro"><div class="et">Valor del inventario${bod ? " (bodega)" : ""}</div><div class="val">${$m(r.total)}</div></div>
        <div class="cuadro"><div class="et">Cuenta 143505 a la fecha</div><div class="val">${$m(r.cuenta_1435)}</div></div>
        <div class="cuadro"><div class="et">Deterioro 149905</div><div class="val">${$m(r.deterioro)}</div></div>
        <div class="cuadro"><div class="et">Kárdex frente a la contabilidad</div><div class="val">${bod ? '<span class="ayuda">Escoja «Todas» para comparar</span>' : cuadra ? '<span class="iv-est on">Cuadra</span>' : `<span class="iv-est bajo">Diferencia ${$m(r.cuenta_1435 - r.total)}</span>`}</div></div></div>
      <div class="tabla-env"><table id="vtab"></table></div>
      ${nota("¿Por qué deben ser iguales?", `<p>La cuenta <b>143505</b> y la suma de los kárdex registran lo mismo: lo que vale la mercancía que hay en la bodega. Si no cuadran, hay un movimiento de inventario que se registró solo en la contabilidad (por ejemplo un comprobante contable a la 1435) o solo en el kárdex.</p>
        ${r.metodo === "peps" ? "" : "<p>Por bodega, el valor se calcula con el costo promedio del ítem a esa fecha.</p>"}`, !cuadra && !bod)}`);
    const pinta = () => {
      const q = $("#vq").value.trim().toLowerCase();
      const L = r.filas.filter((x) => (Math.abs(x.cantidad) > 1e-9 || Math.abs(x.total) > 0.5) && (!q || (x.nombre + " " + (x.codigo || "")).toLowerCase().includes(q)));
      $("#vtab").innerHTML = `<tr><th>Ítem</th><th>Código</th><th>Categoría</th><th class="n">Cantidad</th><th>Unidad</th><th>Estado</th><th class="n">Costo promedio</th><th class="n">Total</th></tr>
        ${L.map((x) => `<tr class="clic" onclick="location.hash='#/items/${x.id}/kardex'"><td>${esc(x.nombre)}</td><td>${esc(x.codigo || "")}</td><td>${esc(x.categoria || "")}</td><td class="n">${cnt(x.cantidad)}</td><td>${esc(x.unidad || "unidad")}</td><td>${est(x)}</td><td class="n">${$d(x.costo_prom)}</td><td class="n">${$m(x.total)}</td></tr>`).join("")
        || '<tr><td colspan="8" class="ayuda">No hay existencias a esa fecha.</td></tr>'}
        <tr class="total"><td colspan="7">Total</td><td class="n">${$m(L.reduce((s, x) => s + x.total, 0))}</td></tr>`;
    };
    const cambia = () => { LS("valor", { hasta: $("#vhas").value, bodega: $("#vbod").value }); RUTAS.inventario([]); };
    $("#vhas").onchange = cambia; $("#vbod").onchange = cambia; $("#vq").oninput = pinta; pinta();
  };

  // ------------------------------------------------------------ Ajustes de inventario
  RUTAS.ajustes_inv = async (p) => {
    if (p[0] === "nuevo") return nuevoAjuste(+p[1] || null);
    const docs = (await api("documentos?tipo=AJ"));
    const fila = (d) => { let det = {}; try { det = typeof d.detalle === "string" ? JSON.parse(d.detalle) : (d.detalle || {}); } catch (e) { /* */ }
      const cl = det.clase === "toma" ? "Toma física" : det.clase === "vnr" ? "Deterioro (VNR)" : "Ajuste";
      return `<tr class="clic" onclick="location.hash='#/doc/${d.id}'"><td><b>${esc(d.numero)}</b></td><td>${esc(d.fecha)}</td><td>${cl}</td><td>${esc(det.bodega || "Principal")}</td><td>${esc(d.observaciones || "")}</td><td class="n">${$m(d.total)}</td><td>${d.estado === "activo" ? '<span class="iv-est on">Activo</span>' : '<span class="iv-est off">Anulado</span>'}</td></tr>`; };
    marco("Ajustes de inventario", `<div class="iv-cab"><div><h1>Ajustes de inventario</h1><p class="sub">Aumente o disminuya la cantidad de sus ítems cuando lo que hay en la bodega no coincide con el kárdex (pérdidas, daños, mercancía encontrada).</p></div>
      <div class="iv-bots">${puede("inventario") ? '<a class="btn" href="#/ajustes_inv/nuevo">+ Nuevo ajuste</a>' : ""}<a class="btn gris" href="#/ajustes">Toma física y deterioro</a></div></div>
      <div class="tabla-env"><table><tr><th>Número</th><th>Fecha</th><th>Clase</th><th>Bodega</th><th>Observaciones</th><th class="n">Total</th><th>Estado</th></tr>${docs.map(fila).join("") || '<tr><td colspan="7" class="ayuda">Todavía no hay ajustes.</td></tr>'}</table></div>
      ${nota("¿Qué asiento hace un ajuste?", `<p><b>Aumento</b> (apareció mercancía): débito 143505 Inventario, crédito 425035 Sobrantes de inventario.</p><p><b>Disminución</b> (se perdió o se dañó): débito 529595 Faltantes de inventario, crédito 143505 Inventario, al costo del kárdex.</p>`)}`);
  };

  async function nuevoAjuste(pid0) {
    await recargarMaestros();
    const [I, Bd, AJ] = await Promise.all([api("inv/items"), api("inv/bodegas"), api("documentos?tipo=AJ")]);
    const items = I.items.filter((x) => x.tipo_item !== "servicio");
    const optI = '<option value="">Escoja…</option>' + items.map((x) => `<option value="${x.id}">${esc(x.codigo || "")} ${esc(x.nombre)}</option>`).join("");
    marco("Nuevo ajuste", `<a class="btn gris" href="#/ajustes_inv">← Ajustes de inventario</a><div class="iv-cab" style="margin-top:12px"><div><h1>Nuevo ajuste de inventario</h1><p class="sub">Registre las entradas y salidas de sus ítems que ocurren fuera de las ventas y las compras.</p></div><div style="text-align:right"><div class="ayuda">Número</div><b style="font-size:20px">AJ-${String(AJ.length + 1).padStart(4, "0")}</b></div></div>
      <div class="tarjeta" id="faj"><div class="campos"><div class="campo"><label>Fecha</label><input type="date" name="fecha" value="${hoy()}"></div>
        <div class="campo"><label>Bodega</label><select name="bodega_id" id="ajb">${Bd.bodegas.map((b) => `<option value="${b.id}">${esc(b.nombre)}</option>`).join("")}</select></div>
        <div class="campo" style="flex:2"><label>Observaciones</label><input name="observaciones" placeholder="Por qué se hace el ajuste"></div></div>
        <div class="tabla-env"><table id="ajl" class="iv-lin"><tr><th>Ítem</th><th style="width:150px">Tipo de ajuste</th><th class="n" style="width:100px">Cantidad</th><th class="n">Cantidad actual</th><th class="n">Cantidad final</th><th class="n" style="width:130px">Costo unitario</th><th class="n">Total ajustado</th><th></th></tr></table></div>
        <div class="acciones"><button class="btn gris peq" id="ajadd">+ Agregar línea</button></div>
        <h3>Asiento que se va a registrar</h3><div class="tabla-env"><table class="iv-asiento" id="ajas"></table></div>
        <div class="acciones" style="justify-content:space-between;align-items:center;border-top:1px solid var(--borde);padding-top:12px"><span>Total del ajuste <b id="ajtt" style="font-size:18px">$ 0</b></span><span style="display:flex;gap:8px"><a class="btn gris" href="#/ajustes_inv">Cancelar</a><button class="btn" id="bgaj">Guardar ajuste</button></span></div></div>
      ${nota("Antes de ajustar", "<p>Cuente primero. Si la diferencia sale de una <b>toma física</b> completa, use <a href='#/ajustes'>Toma física y deterioro</a>, que compara solo contra el kárdex. Aquí puede ajustar varios ítems a la vez y en cualquier bodega.</p>")}`);
    const t = $("#ajl");
    const P = (id) => items.find((x) => x.id == id);
    const enBod = (x) => x ? (x.por_bodega[$("#ajb").value] || 0) : 0;
    const calc = () => {
      const deb = {}, cre = {}; let n = 0, tt = 0;
      $$("tr", t).slice(1).forEach((tr) => {
        const x = P($("[data-k=producto_id]", tr).value), tipo = $("[data-k=tipo]", tr).value, c = nm($("[data-k=cantidad]", tr).value);
        const prom = x ? x.costo_prom : 0, cuI = $("[data-k=costo]", tr);
        if (tipo === "-") { cuI.value = x ? Math.round(prom * 100) / 100 : ""; cuI.disabled = true; } else cuI.disabled = false;
        const cu = tipo === "-" ? prom : nm(cuI.value), v = Math.round(c * cu), act = enBod(x);
        $(".ajact", tr).textContent = x ? cnt(act) : ""; $(".ajfin", tr).textContent = x ? cnt(act + (tipo === "-" ? -c : c)) : "";
        $(".ajtot", tr).textContent = x && c ? (tipo === "-" ? "-" : "") + $m(v) : "";
        if (x && c) { n++; tt += tipo === "-" ? -v : v; if (tipo === "-") { deb["529595 Faltantes de inventario"] = (deb["529595 Faltantes de inventario"] || 0) + v; cre["143505 Inventario"] = (cre["143505 Inventario"] || 0) + v; }
          else { deb["143505 Inventario"] = (deb["143505 Inventario"] || 0) + v; cre["425035 Sobrantes de inventario"] = (cre["425035 Sobrantes de inventario"] || 0) + v; } }
      });
      const filas = [...Object.entries(deb).map(([k, v]) => `<tr><td>${k}</td><td class="n">${$m(v)}</td><td></td></tr>`), ...Object.entries(cre).map(([k, v]) => `<tr><td style="padding-left:24px">${k}</td><td></td><td class="n">${$m(v)}</td></tr>`)];
      $("#ajtt").textContent = $m(tt);
      $("#ajas").innerHTML = `<tr><th>Cuenta</th><th class="n">Débito</th><th class="n">Crédito</th></tr>${filas.join("") || '<tr><td colspan="3" class="ayuda">Agregue ítems y cantidades.</td></tr>'}`;
    };
    const add = (pid) => {
      const tr = document.createElement("tr");
      tr.innerHTML = `<td><select data-k="producto_id">${optI}</select></td><td><select data-k="tipo"><option value="+">＋ Aumento</option><option value="-">− Disminución</option></select></td>
        <td><input data-k="cantidad" inputmode="decimal"></td><td class="n ajact"></td><td class="n ajfin"></td><td><input data-k="costo" inputmode="numeric"></td><td class="n ajtot"></td><td><button class="x" title="Quitar">×</button></td>`;
      t.appendChild(tr);
      const sp = $("[data-k=producto_id]", tr);
      if (pid) sp.value = pid;
      sp.onchange = () => { const x = P(sp.value); $("[data-k=costo]", tr).value = x ? Math.round(x.costo_prom * 100) / 100 : ""; calc(); };
      $$("input,select", tr).forEach((i) => i.oninput = calc); $("[data-k=tipo]", tr).onchange = calc;
      $(".x", tr).onclick = () => { tr.remove(); calc(); };
      if (pid) sp.onchange();
    };
    $("#ajadd").onclick = () => add(); $("#ajb").onchange = calc;
    add(pid0); calc();
    $("#bgaj").onclick = () => intenta(async () => {
      const d = form("#faj");
      d.items = $$("tr", t).slice(1).map((tr) => ({ producto_id: +$("[data-k=producto_id]", tr).value, tipo: $("[data-k=tipo]", tr).value, cantidad: nm($("[data-k=cantidad]", tr).value), costo: nm($("[data-k=costo]", tr).value) })).filter((x) => x.producto_id && x.cantidad > 0);
      const r = await api("inv/ajustes", { body: d }); toast(`${r.numero} registrado`); location.hash = "#/doc/" + r.id;
    });
  }

  // ------------------------------------------------------------ Gestión de ítems (Excel)
  RUTAS.gestion_items = async () => {
    marco("Gestión de ítems", `<div class="iv-cab"><div><h1>Gestión de ítems</h1><p class="sub">Cree muchos ítems a la vez desde un archivo de Excel o descargue todos sus ítems.</p></div></div>
      <div class="rejilla"><div class="tarjeta"><h3 style="margin-top:0">⬆️ Importar ítems</h3><ol class="ayuda" style="padding-left:18px"><li>Descargue la plantilla.</li><li>Llénela: una fila por ítem. Si pone cantidad inicial y costo unitario, se registra su inventario inicial.</li><li>Súbala aquí.</li></ol>
        <p><a class="btn gris" href="api/inv/plantilla.xlsx">Descargar plantilla</a></p>
        ${puede("maestros") ? `<div class="campos"><div class="campo"><label>Archivo de Excel (.xlsx)</label><input type="file" id="gxa" accept=".xlsx"></div><div class="campo"><label>Fecha del inventario inicial</label><input type="date" id="gxf" value="${S.estado.empresa.fecha_inicio || hoy()}"></div></div>
        <button class="btn" id="bgx">Importar</button><div id="gxr"></div>` : '<p class="ayuda">Solo quien maneja los datos maestros puede importar.</p>'}</div>
      <div class="tarjeta"><h3 style="margin-top:0">⬇️ Exportar ítems</h3><p class="ayuda">Un Excel con código, nombre, precio, IVA, unidad, categoría, existencias, costo y valor de cada ítem.</p><a class="btn sec" href="api/inv/items.xlsx">Descargar ítems</a>
        <h3>📦 Valor de inventario</h3><p class="ayuda">El mismo listado a una fecha de corte y por bodega.</p><a class="btn gris" href="#/inventario">Ver valor de inventario</a></div></div>
      ${nota("Lo que hace el sistema al importar", "<p>Por cada ítem con cantidad y costo registra un comprobante <b>INV. INICIAL</b>: débito 143505 y crédito 310505 Aporte de los socios. Ese comprobante abre el kárdex del ítem. Los códigos que ya existen no se repiten.</p>")}`);
    if ($("#bgx")) $("#bgx").onclick = () => intenta(async () => {
      const f = $("#gxa").files[0]; if (!f) throw new Error("Escoja el archivo de Excel");
      const fd = new FormData(); fd.append("archivo", f); fd.append("fecha", $("#gxf").value);
      const rr = await fetch("api/inv/importar", { method: "POST", body: fd }); const r = await rr.json(); if (!rr.ok) throw new Error(r.error || "Error");
      $("#gxr").innerHTML = `<div class="aviso" style="margin-top:10px"><b>${r.creados.length} ítem(s) creados.</b>${r.saltados.length ? `<br>No se crearon (ya existían): ${esc(r.saltados.join("; "))}` : ""}${r.errores.length ? `<br>Con error: ${esc(r.errores.join("; "))}` : ""} <a href="#/items">Ver ítems</a></div>`;
      toast("Importación terminada");
    });
  };

  // ------------------------------------------------------------ Bodegas y traslados
  RUTAS.bodegas = async () => {
    await recargarMaestros();
    const [r, I] = await Promise.all([api("inv/bodegas"), api("inv/items")]);
    marco("Bodegas", `<div class="iv-cab"><div><h1>Bodegas</h1><p class="sub">Los lugares donde guarda la mercancía. Las compras y las ventas usan la bodega principal; con un traslado pasa mercancía de una bodega a otra.</p></div>
      <div class="iv-bots">${puede("inventario") ? '<button class="btn" id="bnb">+ Nueva bodega</button><button class="btn sec" id="bnt">Trasladar mercancía</button>' : ""}</div></div>
      <div class="tabla-env"><table><tr><th>Nombre</th><th>Dirección</th><th class="n">Ítems con existencias</th><th class="n">Valor</th><th>Estado</th><th></th></tr>
        ${r.bodegas.map((b) => `<tr><td><b>${esc(b.nombre)}</b>${b.principal ? ' <span class="iv-chip">Principal</span>' : ""}${b.observaciones ? `<div class="ayuda">${esc(b.observaciones)}</div>` : ""}</td><td>${esc(b.direccion || "")}</td><td class="n">${b.items}</td><td class="n">${$m(b.valor)}</td><td>${b.activa ? '<span class="iv-est on">Activa</span>' : '<span class="iv-est off">Inactiva</span>'}</td>
          <td>${puede("inventario") ? `<button class="btn gris peq" data-eb="${b.id}">Editar</button>` : ""}</td></tr>`).join("")}</table></div>
      <h2>Traslados entre bodegas</h2><div class="tabla-env"><table><tr><th>Número</th><th>Fecha</th><th>De</th><th>A</th><th>Ítems</th><th>Estado</th><th></th></tr>
        ${r.traslados.map((t) => `<tr><td><b>${esc(t.numero)}</b></td><td>${esc(t.fecha)}</td><td>${esc(t.origen_nombre)}</td><td>${esc(t.destino_nombre)}</td><td>${t.items.map((i) => `${cnt(i.cantidad)} ${esc(i.nombre)}`).join("<br>")}</td>
          <td>${t.estado === "activo" ? '<span class="iv-est on">Activo</span>' : '<span class="iv-est off">Anulado</span>'}</td><td>${t.estado === "activo" && puede("inventario") ? `<button class="btn gris peq" data-at="${t.id}">Anular</button>` : ""}</td></tr>`).join("") || '<tr><td colspan="7" class="ayuda">Todavía no hay traslados.</td></tr>'}</table></div>
      ${nota("¿El traslado hace asiento?", "<p>No. La mercancía sigue siendo de la misma empresa y vale lo mismo: solo cambia de lugar. Por eso el valor total del inventario y la cuenta 143505 no cambian; cambia la cantidad de cada bodega.</p>")}`);
    const formB = (b) => { modal(`<h2 style="margin-top:0">${b ? "Editar bodega" : "Nueva bodega"}</h2><div id="fbd"><div class="campo"><label>Nombre</label><input name="nombre" value="${esc(b?.nombre || "")}"></div>
        <div class="campo"><label>Dirección</label><input name="direccion" value="${esc(b?.direccion || "")}"></div><div class="campo"><label>Observaciones</label><input name="observaciones" value="${esc(b?.observaciones || "")}"></div>
        ${b && !b.principal ? `<label style="display:flex;gap:6px;align-items:center"><input type="checkbox" name="activa" style="width:auto" ${b.activa ? "checked" : ""}> Activa</label>` : ""}<div class="acciones"><button class="btn" id="bgbd">Guardar</button></div></div>`);
      $("#bgbd").onclick = () => intenta(async () => { const d = form("#fbd"); await api("inv/bodegas" + (b ? "/" + b.id : ""), { method: b ? "PUT" : "POST", body: d }); cerrarModal(); toast("Bodega guardada"); RUTAS.bodegas(); }); };
    if ($("#bnb")) $("#bnb").onclick = () => formB(null);
    $$("[data-eb]").forEach((x) => x.onclick = () => formB(r.bodegas.find((b) => b.id == x.dataset.eb)));
    $$("[data-at]").forEach((x) => x.onclick = () => { if (confirm("¿Anular este traslado? La mercancía vuelve a la bodega de origen.")) intenta(async () => { await api(`inv/traslados/${x.dataset.at}/anular`, { body: {} }); toast("Traslado anulado"); RUTAS.bodegas(); }); });
    if ($("#bnt")) $("#bnt").onclick = () => {
      const opB = r.bodegas.filter((b) => b.activa).map((b) => `<option value="${b.id}">${esc(b.nombre)}</option>`).join("");
      const items = I.items.filter((x) => x.tipo_item !== "servicio");
      modal(`<h2 style="margin-top:0">Trasladar mercancía</h2><div id="ftb"><div class="campos"><div class="campo"><label>De la bodega</label><select name="origen" id="tbo">${opB}</select></div><div class="campo"><label>A la bodega</label><select name="destino">${opB}</select></div>
        <div class="campo"><label>Fecha</label><input type="date" name="fecha" value="${hoy()}"></div></div>
        <div class="tabla-env"><table id="tbl"><tr><th>Ítem</th><th class="n">Hay en origen</th><th class="n" style="width:110px">Cantidad</th></tr>${items.map((x) => `<tr><td>${esc(x.nombre)}</td><td class="n tbh" data-p="${x.id}"></td><td><input data-tq="${x.id}" inputmode="decimal" placeholder="0"></td></tr>`).join("")}</table></div>
        <div class="campo"><label>Observaciones</label><input name="observaciones"></div><div class="acciones"><button class="btn" id="bgtb">Trasladar</button></div></div>`);
      const hay = () => $$(".tbh").forEach((td) => { const x = items.find((y) => y.id == td.dataset.p); td.textContent = cnt(x.por_bodega[$("#tbo").value] || 0); });
      $("#tbo").onchange = hay; hay();
      $("#bgtb").onclick = () => intenta(async () => { const d = form("#ftb"); d.items = $$("[data-tq]").map((i) => ({ producto_id: +i.dataset.tq, cantidad: nm(i.value) })).filter((x) => x.cantidad > 0);
        const rr = await api("inv/traslados", { body: d }); cerrarModal(); toast(`${rr.numero} registrado`); RUTAS.bodegas(); });
    };
  };

  // ------------------------------------------------------------ Categorías
  RUTAS.categorias = async () => {
    await recargarMaestros();
    const [r, I] = await Promise.all([api("inv/categorias"), api("inv/items")]);
    const D = r.defecto, nom = (c) => c ? `${c} ${esc((S.m.cuentas.find((x) => x.codigo === c) || {}).nombre || "")}` : "";
    marco("Categorías", `<div class="iv-cab"><div><h1>Categorías</h1><p class="sub">Agrupe sus ítems (por ejemplo «Bebidas» o «Papelería») para buscarlos y analizarlos. Cada categoría muestra las cuentas contables de sus ítems.</p></div>
      <div class="iv-bots">${puede("maestros") ? '<button class="btn" id="bnc">+ Nueva categoría</button>' : ""}</div></div>
      <div class="tabla-env"><table><tr><th>Nombre</th><th>Descripción</th><th class="n">Ítems</th><th>Cuenta de inventario</th><th>Cuenta de ventas</th><th>Cuenta de costo</th><th></th></tr>
        ${r.categorias.map((c, i) => `<tr><td><b>${esc(c.nombre)}</b></td><td>${esc(c.descripcion || "")}</td><td class="n">${c.items}</td><td>${nom(c.cuenta_inv || D.inventario)}</td><td>${nom(c.cuenta_ventas || D.ventas)}</td><td>${nom(c.cuenta_costo || D.costo)}</td>
          <td style="white-space:nowrap">${puede("maestros") ? `<button class="btn gris peq" data-ec="${i}">Editar</button>${c.id ? ` <button class="x" data-bc="${c.id}" title="Borrar">×</button>` : ""}` : ""}</td></tr>`).join("") || '<tr><td colspan="7" class="ayuda">Todavía no hay categorías.</td></tr>'}</table></div>
      ${nota("¿Por qué una categoría tiene cuentas?", `<p>En un sistema contable real cada categoría puede llevar sus propias cuentas: por ejemplo, las bebidas a una subcuenta de ventas y la papelería a otra. Así el estado de resultados muestra cuánto vende cada línea.</p><p>En este taller las ventas y el costo usan las cuentas del taller (${D.ventas} y ${D.costo}), para que la revisión contra la clave funcione igual para todos.</p>`)}`);
    const formC = (c) => {
      const optC = (re, sel) => `<option value="">Por defecto</option>` + S.m.cuentas.filter((x) => re.test(x.codigo)).map((x) => `<option value="${x.codigo}" ${x.codigo === sel ? "selected" : ""}>${x.codigo} ${esc(x.nombre)}</option>`).join("");
      modal(`<h2 style="margin-top:0">${c ? "Editar categoría" : "Nueva categoría"}</h2><div id="fct"><div class="campo"><label>Nombre</label><input name="nombre" value="${esc(c?.nombre || "")}"></div>
        <div class="campo"><label>Descripción</label><input name="descripcion" value="${esc(c?.descripcion || "")}"></div>
        <div class="campos"><div class="campo"><label>Cuenta de inventario</label><select name="cuenta_inv">${optC(/^14/, c?.cuenta_inv)}</select></div><div class="campo"><label>Cuenta de ventas</label><select name="cuenta_ventas">${optC(/^41/, c?.cuenta_ventas)}</select></div>
          <div class="campo"><label>Cuenta de costo</label><select name="cuenta_costo">${optC(/^61/, c?.cuenta_costo)}</select></div></div>
        <h3>Ítems de esta categoría</h3><div style="max-height:220px;overflow:auto;border:1px solid var(--borde);border-radius:10px;padding:8px">${I.items.map((x) => `<label style="display:flex;gap:6px;align-items:center"><input type="checkbox" data-ci="${x.id}" style="width:auto" ${c && x.categoria === c.nombre ? "checked" : ""}> ${esc(x.nombre)}${x.categoria && (!c || x.categoria !== c.nombre) ? ` <span class="ayuda">(ahora en ${esc(x.categoria)})</span>` : ""}</label>`).join("")}</div>
        <div class="acciones"><button class="btn" id="bgct">Guardar</button></div></div>`);
      $("#bgct").onclick = () => intenta(async () => { const d = form("#fct"); d.productos = $$("[data-ci]").filter((i) => i.checked).map((i) => +i.dataset.ci);
        const quitar = c ? I.items.filter((x) => x.categoria === c.nombre && !d.productos.includes(x.id)) : [];
        for (const x of quitar) await api(`productos/${x.id}/categoria`, { method: "PUT", body: { categoria: "" } });
        await api("inv/categorias" + (c && c.id ? "/" + c.id : ""), { method: c && c.id ? "PUT" : "POST", body: d }); cerrarModal(); toast("Categoría guardada"); RUTAS.categorias(); });
    };
    if ($("#bnc")) $("#bnc").onclick = () => formC(null);
    $$("[data-ec]").forEach((x) => x.onclick = () => formC(r.categorias[+x.dataset.ec]));
    $$("[data-bc]").forEach((x) => x.onclick = () => { if (confirm("¿Borrar esta categoría? Sus ítems quedan sin categoría.")) intenta(async () => { await api("inv/categorias/" + x.dataset.bc, { method: "DELETE" }); toast("Categoría borrada"); RUTAS.categorias(); }); });
  };
})();

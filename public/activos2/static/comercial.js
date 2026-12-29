/* Módulo comercial (igual en Activos I y Activos II): listas de precio, numeraciones,
   cotizaciones, remisiones y órdenes de compra. Se carga después de a1.js / a2.js y pos.js. */
"use strict";
const COM = {
  COT: { ruta: "cotizaciones", t: "Cotización", tt: "Cotizaciones", ter: "cliente", ver: "ventas",
    ayuda: "Propuesta de precios que se le envía al cliente antes de vender. <b>No mueve inventario ni contabilidad.</b> Si el cliente acepta, se convierte en factura de venta con un clic." },
  REM: { ruta: "remisiones", t: "Remisión", tt: "Remisiones", ter: "cliente", ver: "ventas",
    ayuda: "Documento que acompaña la mercancía que se le entrega al cliente antes de facturarla. En el taller <b>no mueve contabilidad ni inventario</b>: las existencias y el costo salen cuando la remisión se convierte en factura de venta." },
  OC: { ruta: "ordenes", t: "Orden de compra", tt: "Órdenes de compra", ter: "proveedor", ver: "compras",
    ayuda: "Pedido formal que la empresa le hace al proveedor. <b>No mueve contabilidad ni inventario</b> hasta que llega la factura del proveedor: entonces se convierte en factura de compra con un clic." },
};
const EST_COM = { abierta: '<span class="etq a">Abierta</span>', facturada: '<span class="etq v">Facturada</span>', anulada: '<span class="etq r">Anulada</span>' };

// ------------------------------------------------------------------ listas de precio: el precio de un producto según la lista
function listaDe(id) { return id ? ((S.m && S.m.listas_precio) || []).find((l) => l.id == id) || null : null; }
function precioLista(p, lid) {
  const L = listaDe(lid);
  if (!L) return +p.precio || 0;
  if (L.tipo === "valor") { const v = (L.precios || {})[String(p.id)]; return v ? +v : (+p.precio || 0); }
  return Math.round((+p.precio || 0) * (1 + (+L.porcentaje || 0) / 100));
}
const optListas = (sel) => `<option value="">General</option>` + ((S.m && S.m.listas_precio) || []).filter((l) => l.activa || l.id == sel).map((l) => `<option value="${l.id}" ${l.id == sel ? "selected" : ""}>${esc(l.nombre)}</option>`).join("");
function numsDe(tipo) { return ((S.m && S.m.numeraciones) || []).filter((n) => n.tipo === tipo && n.activa); }
function numPreferida(tipo) { const n = numsDe(tipo).find((x) => x.preferida); return n ? n.id : ""; }
const optNums = (tipo, sel) => { if (sel === undefined) sel = numPreferida(tipo);
  return `<option value="" ${sel ? "" : "selected"}>Principal · ${tipo}</option>` + numsDe(tipo).map((n) => `<option value="${n.id}" ${n.id == sel ? "selected" : ""}>${esc(n.nombre)} · ${esc(n.prefijo)}</option>`).join(""); };

// ------------------------------------------------------------------ menú: las opciones dejan de ser «Pronto»
const menuSinCom = menu;
menu = function () {
  let h = menuSinCom();
  const sub = (r, t) => `<a href="#/${r}" data-h="${r}" class="nsub-a"><span class="nt">${t}</span></a>`;
  const rep = { cotizaciones: sub("cotizaciones", "Cotizaciones"), remisiones: sub("remisiones", "Remisiones"), ordenes_compra: sub("ordenes", "Órdenes de compra") };
  h = h.replace(/<a href="#\/pronto\/(cotizaciones|remisiones|ordenes_compra)"[^>]*>[\s\S]*?<\/a>/g, (m, k) => rep[k]);
  if (puede("maestros")) h = h.replace(/(<a href="#\/(?:datos|empresa)\/impresion"[^>]*>[\s\S]*?<\/a>)/, `$1${sub("listas", "Listas de precio")}${sub("numeraciones", "Numeraciones")}`);
  return h;
};

// ------------------------------------------------------------------ listas de precio
RUTAS.listas = async (p) => {
  await recargarMaestros();
  if (p[0]) return editarLista(p[0] === "nueva" ? null : listaDe(p[0]));
  const L = S.m.listas_precio || [];
  marco("Listas de precio", `<div class="entre"><div><h1>Listas de precio</h1><p class="sub">Precios distintos para un mismo producto: mayoristas, clientes especiales, temporada…</p></div>
    ${puede("maestros") ? '<div class="acciones"><a class="btn" href="#/listas/nueva">+ Nueva lista de precio</a></div>' : ""}</div>
    <div class="aviso">La lista <b>General</b> es el precio de cada producto (el que está en Inventario). Las demás se crean aquí de dos formas:
      <b>por porcentaje</b> (por ejemplo −10 % para mayoristas) o <b>por valor</b> (un precio fijo escrito para cada producto). Después se escogen en el POS, en la factura de venta y en cotizaciones y remisiones.</div>
    <div class="tabla-env"><table><tr><th>Nombre</th><th>Tipo</th><th>Cómo cambia el precio</th><th>Estado</th><th></th></tr>
      <tr><td><b>General</b></td><td>Base</td><td class="ayuda">El precio de venta de cada producto</td><td><span class="etq v">Activa</span></td><td></td></tr>
      ${L.map((l) => `<tr><td><b>${esc(l.nombre)}</b>${l.descripcion ? `<div class="ayuda">${esc(l.descripcion)}</div>` : ""}</td><td>${l.tipo === "valor" ? "Valor" : "Porcentaje"}</td>
        <td>${l.tipo === "valor" ? `${Object.keys(l.precios || {}).length} producto(s) con precio propio; los demás, precio general` : `${l.porcentaje > 0 ? "+" : ""}${(+l.porcentaje).toLocaleString("es-CO")} % sobre el precio general`}</td>
        <td>${l.activa ? '<span class="etq v">Activa</span>' : '<span class="etq">Inactiva</span>'}</td>
        <td>${puede("maestros") ? `<a class="btn gris peq" href="#/listas/${l.id}">Editar</a> <button class="x" data-bl="${l.id}" title="Borrar">×</button>` : ""}</td></tr>`).join("")}</table></div>`);
  $$("[data-bl]").forEach((b) => b.onclick = () => { if (confirm("¿Borrar esta lista de precio? Los documentos ya hechos no cambian.")) intenta(async () => { await api("com/listas/" + b.dataset.bl, { method: "DELETE" }); toast("Lista borrada"); RUTAS.listas([]); }); });
};
function editarLista(L) {
  const prods = S.m.productos.filter((x) => x.activo);
  const pr = (L && L.precios) || {};
  marco(L ? "Editar lista de precio" : "Nueva lista de precio", `<h1>${L ? "Editar lista «" + esc(L.nombre) + "»" : "Nueva lista de precio"}</h1>
    <div class="tarjeta" id="flp"><div class="campos">
      <div class="campo"><label>Nombre</label><input name="nombre" value="${esc(L ? L.nombre : "")}" placeholder="Ej. Mayoristas"></div>
      <div class="campo"><label>Tipo</label><select name="tipo" id="lptipo"><option value="porcentaje" ${L && L.tipo === "valor" ? "" : "selected"}>Porcentaje sobre el precio general</option><option value="valor" ${L && L.tipo === "valor" ? "selected" : ""}>Valor (precio fijo por producto)</option></select></div>
      <div class="campo" id="lppct_c"><label>Porcentaje (negativo = descuento)</label><input name="porcentaje" id="lppct" value="${L ? L.porcentaje : ""}" placeholder="Ej. -10" inputmode="decimal"></div>
      <div class="campo"><label>Descripción (opcional)</label><input name="descripcion" value="${esc(L ? L.descripcion || "" : "")}"></div>
      <div class="campo"><label style="display:flex;gap:8px;align-items:center;color:var(--texto)"><input type="checkbox" name="activa" ${!L || L.activa ? "checked" : ""} style="width:auto"> Activa</label></div></div>
      <h3>Precios por producto <small class="ayuda">(antes de IVA)</small></h3>
      <div class="tabla-env"><table id="lpt"><tr><th>Producto</th><th class="n">Precio general</th><th class="n">Precio en esta lista</th></tr>
        ${prods.map((p) => `<tr><td>${esc(p.codigo || "")} ${esc(p.nombre)}</td><td class="n">${$m(p.precio)}</td><td class="n"><input data-lp="${p.id}" value="${pr[p.id] || ""}" inputmode="numeric" style="max-width:150px"><span class="lpcalc ayuda"></span></td></tr>`).join("")}</table></div>
      <div class="acciones"><button class="btn" id="bglp">Guardar lista</button><a class="btn gris" href="#/listas">Cancelar</a></div></div>`);
  const upd = () => { const val = $("#lptipo").value === "valor", pct = nm($("#lppct").value);
    $("#lppct_c").classList.toggle("oculto", val);
    $$("#lpt [data-lp]").forEach((i) => { i.classList.toggle("oculto", !val); const p = prods.find((x) => x.id == i.dataset.lp); i.nextElementSibling.textContent = val ? "" : $m(Math.round(p.precio * (1 + pct / 100))); }); };
  $("#lptipo").onchange = upd; $("#lppct").oninput = upd; upd();
  $("#bglp").onclick = () => intenta(async () => { const d = form("#flp"); d.porcentaje = nm(d.porcentaje); d.precios = {};
    $$("#lpt [data-lp]").forEach((i) => { if (nm(i.value) > 0) d.precios[i.dataset.lp] = nm(i.value); });
    if (d.tipo === "valor" && !Object.keys(d.precios).length) throw new Error("Escriba el precio de al menos un producto");
    await api("com/listas" + (L ? "/" + L.id : ""), { method: L ? "PUT" : "POST", body: d }); toast("Lista guardada"); location.hash = "#/listas"; });
}

// ------------------------------------------------------------------ numeraciones
RUTAS.numeraciones = async (p) => {
  await recargarMaestros();
  if (p[0]) return editarNumeracion(p[0] === "nueva" ? null : (S.m.numeraciones || []).find((n) => n.id == p[0]), p[1]);
  const N = S.m.numeraciones || [], T = S.m.tipos_num || {};
  marco("Numeraciones", `<div class="entre"><div><h1>Numeraciones</h1><p class="sub">Prefijo y consecutivo de cada tipo de documento (como la resolución de facturación de la DIAN).</p></div>
    ${puede("maestros") ? '<div class="acciones"><a class="btn" href="#/numeraciones/nueva">+ Nueva numeración</a></div>' : ""}</div>
    <div class="aviso">Cada tipo de documento tiene su numeración <b>Principal</b> (FV-0001, POS-0001…). Si crea otra, por ejemplo <b>FE</b> del 1 al 5.000 con su resolución, la puede escoger al facturar; la marcada como <b>preferida</b> sale escogida sola. Es didáctico: las resoluciones no son reales.</div>
    <div class="tabla-env"><table><tr><th>Documento</th><th>Nombre</th><th>Prefijo</th><th class="n">Rango</th><th>Siguiente</th><th>Resolución</th><th>Estado</th><th></th></tr>
      ${Object.entries(T).map(([k, t]) => `<tr><td>${esc(t)}</td><td>Principal</td><td>${k}</td><td class="n">1 en adelante</td><td class="ayuda">automático</td><td class="ayuda">—</td><td>${numPreferida(k) ? '<span class="etq">Activa</span>' : '<span class="etq v">Preferida</span>'}</td><td></td></tr>
        ${N.filter((n) => n.tipo === k).map((n) => `<tr><td>${esc(t)}</td><td><b>${esc(n.nombre)}</b></td><td>${esc(n.prefijo)}</td><td class="n">${n.inicio}${n.fin ? " a " + n.fin : " en adelante"}</td><td><b>${esc(n.proximo)}</b></td>
          <td class="ayuda">${esc(n.resolucion || "—")}${n.vence ? "<br>Vence " + esc(n.vence) : ""}</td><td>${!n.activa ? '<span class="etq">Inactiva</span>' : n.preferida ? '<span class="etq v">Preferida</span>' : '<span class="etq">Activa</span>'}</td>
          <td>${puede("maestros") ? `<a class="btn gris peq" href="#/numeraciones/${n.id}">Editar</a> <button class="x" data-bn="${n.id}" title="Borrar">×</button>` : ""}</td></tr>`).join("")}`).join("")}</table></div>`);
  $$("[data-bn]").forEach((b) => b.onclick = () => { if (confirm("¿Borrar esta numeración? Si ya tiene documentos, solo se desactiva.")) intenta(async () => { const r = await api("com/numeraciones/" + b.dataset.bn, { method: "DELETE" }); toast(r.desactivada ? "Tiene documentos: quedó inactiva" : "Numeración borrada"); RUTAS.numeraciones([]); }); });
};
function editarNumeracion(N, tipoIni) {
  const T = S.m.tipos_num || {};
  const tsel = N ? N.tipo : (tipoIni || "FV").toUpperCase();
  marco(N ? "Editar numeración" : "Nueva numeración", `<h1>${N ? "Editar numeración" : "Nueva numeración"}</h1>
    <div class="tarjeta" id="fnu"><div class="campos">
      <div class="campo"><label>Tipo de documento</label><select name="tipo">${Object.entries(T).map(([k, t]) => `<option value="${k}" ${k === tsel ? "selected" : ""}>${esc(t)}</option>`).join("")}</select></div>
      <div class="campo"><label>Nombre</label><input name="nombre" value="${esc(N ? N.nombre : "")}" placeholder="Ej. Facturación electrónica"></div>
      <div class="campo"><label>Prefijo</label><input name="prefijo" value="${esc(N ? N.prefijo : "")}" placeholder="Ej. FE" style="text-transform:uppercase" maxlength="8"></div>
      <div class="campo"><label>Número inicial</label><input name="inicio" value="${N ? N.inicio : 1}" inputmode="numeric"></div>
      <div class="campo"><label>Número final (opcional)</label><input name="fin" value="${N && N.fin ? N.fin : ""}" inputmode="numeric" placeholder="Ej. 5000"></div>
      <div class="campo"><label>Resolución (opcional)</label><input name="resolucion" value="${esc(N ? N.resolucion || "" : "")}" placeholder="Ej. Res. DIAN 18764000001 (didáctica)"></div>
      <div class="campo"><label>Vence (opcional)</label><input type="date" name="vence" value="${esc(N ? N.vence || "" : "")}"></div>
      <div class="campo"><label style="display:flex;gap:8px;align-items:center;color:var(--texto)"><input type="checkbox" name="preferida" ${N && N.preferida ? "checked" : ""} style="width:auto"> Preferida (sale escogida sola)</label>
        <label style="display:flex;gap:8px;align-items:center;color:var(--texto)"><input type="checkbox" name="activa" ${!N || N.activa ? "checked" : ""} style="width:auto"> Activa</label></div></div>
      <div class="acciones"><button class="btn" id="bgnu">Guardar numeración</button><a class="btn gris" href="#/numeraciones">Cancelar</a></div></div>`);
  $("#bgnu").onclick = () => intenta(async () => { const d = form("#fnu"); await api("com/numeraciones" + (N ? "/" + N.id : ""), { method: N ? "PUT" : "POST", body: d }); toast("Numeración guardada"); location.hash = "#/numeraciones"; });
}

// ------------------------------------------------------------------ cotizaciones, remisiones y órdenes de compra
function rutaCom(tipo) {
  const C = COM[tipo];
  return async (p) => {
    await recargarMaestros();
    if (p[0] === "nueva") return formCom(tipo, null);
    if (p[0] && p[1] === "editar") return formCom(tipo, await api("com/docs/" + p[0]));
    if (p[0]) return verCom(tipo, await api("com/docs/" + p[0]));
    const docs = await api("com/docs?tipo=" + tipo);
    marco(C.tt, `<div class="entre"><div><h1>${C.tt}</h1><p class="sub">${C.ayuda}</p></div>
      ${puede(C.ver) ? `<div class="acciones"><a class="btn" href="#/${C.ruta}/nueva">+ Nueva ${C.t.toLowerCase()}</a></div>` : ""}</div>
      ${docs.length ? `<div class="tabla-env"><table><tr><th>Número</th><th>Fecha</th><th>${C.ter === "cliente" ? "Cliente" : "Proveedor"}</th><th>Observaciones</th><th class="n">Total</th><th>Estado</th></tr>
        ${docs.map((d) => `<tr class="clic ${d.estado === "anulada" ? "anulado" : ""}" onclick="location.hash='#/${C.ruta}/${d.id}'"><td><b>${esc(d.numero)}</b></td><td>${esc(d.fecha)}${d.vence ? `<div class="ayuda">Vence ${esc(d.vence)}</div>` : ""}</td><td>${esc(d.tercero || "")}</td>
          <td class="ayuda">${esc(d.observaciones || "")}</td><td class="n">${$m(d.total)}</td><td>${EST_COM[d.estado] || esc(d.estado)}${d.factura_numero ? `<div class="ayuda">${esc(d.factura_numero)}</div>` : ""}</td></tr>`).join("")}</table></div>`
      : `<div class="tarjeta ayuda">Todavía no hay ${C.tt.toLowerCase()}.</div>`}`);
  };
}
RUTAS.cotizaciones = rutaCom("COT");
RUTAS.remisiones = rutaCom("REM");
RUTAS.ordenes = rutaCom("OC");

function formCom(tipo, D) {
  const C = COM[tipo], venta = tipo !== "OC";
  const prods = S.m.productos.filter((x) => x.activo || (D && D.detalle.some((i) => i.producto_id === x.id)));
  const optP = '<option value="">Escoja…</option>' + prods.map((p) => `<option value="${p.id}">${esc(p.codigo || "")} ${esc(p.nombre)}${venta ? ` (${(+p.stock).toLocaleString("es-CO")})` : ""}</option>`).join("");
  const tit = D ? `Editar ${C.t.toLowerCase()} ${D.numero}` : `Nueva ${C.t.toLowerCase()}`;
  marco(tit, `<h1>${tit}</h1><div class="tarjeta" id="fcom"><div class="campos">
    <div class="campo"><label>${venta ? "Cliente" : "Proveedor"}</label><select name="tercero_id">${optTerceros(C.ter, D && D.tercero_id)}</select></div>
    <div class="campo"><label>Fecha</label><input type="date" name="fecha" value="${D ? D.fecha : hoy()}"></div>
    <div class="campo"><label>${tipo === "COT" ? "Válida hasta" : tipo === "OC" ? "Fecha de entrega" : "Vence"} (opcional)</label><input type="date" name="vence" value="${D && D.vence ? D.vence : ""}"></div>
    ${venta ? `<div class="campo"><label>Lista de precio</label><select name="lista_id" id="comlista">${optListas(D && D.lista_id)}</select></div>` : ""}
    ${D ? "" : `<div class="campo"><label>Numeración</label><select name="numeracion_id">${optNums(tipo)}</select></div>`}</div>
    <p class="ayuda" style="margin-top:-6px">¿No está el ${venta ? "cliente" : "proveedor"}? <a href="#/terceros">Créelo en Contactos</a>.</p>
    <div class="tabla-env"><table id="lcom"><tr><th>Producto</th><th class="n" style="width:90px">Cantidad</th><th class="n" style="width:130px">${venta ? "Precio unitario" : "Costo unitario"}</th><th class="n" style="width:80px">Desc. %</th><th class="n" style="width:80px">IVA %</th><th class="n">Total</th><th></th></tr></table></div>
    <div class="acciones"><button class="btn gris peq" id="addcom">+ Agregar línea</button></div><div id="lcom_tot"></div>
    <div class="campo"><label>Observaciones${tipo === "COT" ? " (condiciones, tiempo de entrega…)" : ""}</label><input name="observaciones" value="${esc(D ? D.observaciones || "" : "")}"></div>
    <div class="acciones"><button class="btn" id="bgcom">Guardar ${C.t.toLowerCase()}</button><a class="btn gris" href="#/${C.ruta}${D ? "/" + D.id : ""}">Cancelar</a></div></div>`);
  const t = $("#lcom");
  const lista = () => venta ? $("#comlista").value : "";
  const precioDe = (p) => venta ? precioLista(p, lista()) : Math.round(p.costo || 0);
  const calc = () => { let s = 0, iv = 0; $$("tr", t).slice(1).forEach((tr) => { const b = Math.round(nm($("[data-k=cantidad]", tr).value) * nm($("[data-k=precio]", tr).value)); const base = b - Math.round(b * nm($("[data-k=descuento]", tr).value) / 100); const v = Math.round(base * nm($("[data-k=iva]", tr).value) / 100); s += base; iv += v; $("[data-k=tot]", tr).textContent = $m(base + v); });
    $("#lcom_tot").innerHTML = `<div style="max-width:340px;margin-left:auto"><div class="renglon"><span>Subtotal</span><span>${$m(s)}</span></div><div class="renglon"><span>IVA</span><span>${$m(iv)}</span></div><div class="renglon fuerte"><span>Total</span><span>${$m(s + iv)}</span></div></div>`; };
  const add = (it) => { const tr = document.createElement("tr");
    tr.innerHTML = `<td><select data-k="producto_id">${optP}</select></td><td><input data-k="cantidad" value="1" inputmode="decimal"></td><td><input data-k="precio" inputmode="numeric"></td><td><input data-k="descuento" placeholder="0" inputmode="decimal"></td><td><input data-k="iva" inputmode="decimal"></td><td class="n" data-k="tot"></td><td><button class="x">×</button></td>`;
    t.appendChild(tr);
    const sp = $("[data-k=producto_id]", tr);
    sp.onchange = () => { const p = S.m.productos.find((x) => x.id == sp.value); if (p) { $("[data-k=precio]", tr).value = precioDe(p); $("[data-k=iva]", tr).value = p.iva; } calc(); };
    if (it) { sp.value = it.producto_id || ""; $("[data-k=cantidad]", tr).value = it.cantidad; $("[data-k=precio]", tr).value = it.precio; $("[data-k=descuento]", tr).value = it.descuento || ""; $("[data-k=iva]", tr).value = it.iva_pct; }
    $$("input", tr).forEach((i) => i.oninput = calc); $(".x", tr).onclick = () => { tr.remove(); calc(); }; calc(); };
  $("#addcom").onclick = () => add();
  if (D) D.detalle.forEach(add); else add();
  if (venta) $("#comlista").onchange = () => { $$("tr", t).slice(1).forEach((tr) => { const p = S.m.productos.find((x) => x.id == $("[data-k=producto_id]", tr).value); if (p) $("[data-k=precio]", tr).value = precioDe(p); }); calc(); };
  calc();
  $("#bgcom").onclick = () => intenta(async () => { const d = form("#fcom");
    d.items = $$("tr", t).slice(1).map((tr) => ({ producto_id: $("[data-k=producto_id]", tr).value, cantidad: nm($("[data-k=cantidad]", tr).value), precio: nm($("[data-k=precio]", tr).value), descuento: nm($("[data-k=descuento]", tr).value), iva: $("[data-k=iva]", tr).value })).filter((l) => l.producto_id);
    if (!d.items.length) throw new Error("Agregue al menos un producto");
    const r = await api(D ? "com/docs/" + D.id : "com/docs/" + tipo, { method: D ? "PUT" : "POST", body: d }); toast(`${C.t} ${r.numero} guardada`); location.hash = `#/${C.ruta}/${r.id}`; });
}

function verCom(tipo, d) {
  const C = COM[tipo], e = S.m.empresa || S.estado.empresa || {};
  const logo = typeof logoDoc === "function" ? logoDoc() : "";
  const abierta = d.estado === "abierta", destino = tipo === "OC" ? "factura de compra" : "factura de venta";
  marco(`${C.t} ${d.numero}`, `<div class="acciones no-imp"><a class="btn gris" href="#/${C.ruta}">← Volver</a><button class="btn sec" id="bcimp">🖨 Imprimir</button>
      ${abierta && puede(C.ver) ? `<button class="btn" id="bcfac">Convertir en ${destino}</button><a class="btn sec" href="#/${C.ruta}/${d.id}/editar">✏️ Editar</a><span style="margin-left:auto"></span><button class="btn rojo" id="bcanu">Anular</button>` : ""}
      ${d.estado === "anulada" && puede(C.ver) ? '<button class="btn sec" id="bcreab">Reabrir</button><button class="btn rojo" id="bcdel">🗑 Borrar</button>' : ""}
      ${d.factura_id ? `<a class="btn sec" href="#/doc/${d.factura_id}">Ver ${esc(d.factura_numero || "factura")}</a>` : ""}</div>
    <div class="doc-imp"><div class="cab"><div>${logo}<b style="font-size:17px">${esc(e.nombre || "")}</b><div class="ayuda">NIT ${esc(e.nit || "")}<br>${esc(e.direccion || "")} ${esc(e.ciudad || "")}<br>${esc(e.telefono || "")}</div></div>
      <div style="text-align:right"><div class="ayuda">${C.t}</div><div class="num">${esc(d.numero)}</div><div>${esc(d.fecha)}</div>${d.vence ? `<div class="ayuda">${tipo === "COT" ? "Válida hasta" : tipo === "OC" ? "Entrega" : "Vence"} ${esc(d.vence)}</div>` : ""}<div class="no-imp">${EST_COM[d.estado] || ""}</div></div></div>
    <div class="campos"><div><label>${tipo === "OC" ? "Proveedor" : "Cliente"}</label>${esc(d.tercero || "—")}<div class="ayuda">${esc(d.tercero_doc || "")} ${esc(d.tercero_dir || "")} ${esc(d.tercero_tel || "")}</div></div>
      ${d.lista ? `<div><label>Lista de precio</label>${esc(d.lista)}</div>` : ""}<div class="interno"><label>Elaboró</label>${esc(d.usuario || "")}</div></div>
    <div class="tabla-env"><table><tr><th>Descripción</th><th class="n">Cant.</th><th class="n">Valor unit.</th><th class="n">Desc.</th><th class="n">IVA</th><th class="n">Total</th></tr>
      ${d.detalle.map((i) => `<tr><td>${esc(i.nombre)}</td><td class="n">${(+i.cantidad).toLocaleString("es-CO")}</td><td class="n">${$m(i.precio)}</td><td class="n">${i.descuento ? i.descuento + " %" : ""}</td><td class="n">${$m(i.iva)}</td><td class="n">${$m(i.base + i.iva)}</td></tr>`).join("")}</table></div>
    <div class="totales" style="max-width:320px;margin:10px 0 0 auto"><div class="renglon"><span>Subtotal</span><span>${$m(d.subtotal)}</span></div><div class="renglon"><span>IVA</span><span>${$m(d.iva)}</span></div><div class="renglon fuerte"><span>Total</span><span>${$m(d.total)}</span></div></div>
    ${d.observaciones ? `<p class="ayuda">${esc(d.observaciones)}</p>` : ""}
    <p class="ayuda">${tipo === "COT" ? "Esta cotización no es una factura ni mueve contabilidad." : tipo === "REM" ? "Remisión de entrega: no es factura de venta." : "Orden de compra: no es factura ni mueve contabilidad."}</p></div>`);
  $("#bcimp").onclick = () => window.print();
  if ($("#bcfac")) $("#bcfac").onclick = () => { S.desdeCom = { id: d.id, tipo, numero: d.numero, tercero_id: d.tercero_id, lista_id: d.lista_id, detalle: d.detalle, observaciones: `${C.t} ${d.numero}${d.observaciones ? " · " + d.observaciones : ""}` };
    location.hash = tipo === "OC" ? "#/compras/nueva" : "#/ventas/nueva"; };
  const est = (estado, msg) => intenta(async () => { await api(`com/docs/${d.id}/estado`, { body: { estado } }); toast(msg); RUTAS[C.ruta]([String(d.id)]); });
  if ($("#bcanu")) $("#bcanu").onclick = () => { if (confirm(`¿Anular ${d.numero}?`)) est("anulada", "Documento anulado"); };
  if ($("#bcreab")) $("#bcreab").onclick = () => est("abierta", "Documento abierto otra vez");
  if ($("#bcdel")) $("#bcdel").onclick = () => { if (confirm(`¿Borrar ${d.numero} definitivamente?`)) intenta(async () => { await api("com/docs/" + d.id, { method: "DELETE" }); toast("Borrado"); location.hash = "#/" + C.ruta; }); };
}

// ------------------------------------------------------------------ factura de venta: lista de precio, numeración y «viene de una cotización»
const nuevaVentaSinCom = nuevaVenta;
nuevaVenta = async function () {
  await nuevaVentaSinCom();
  const f = $("#fv"); if (!f) return;
  const O = S.desdeCom && S.desdeCom.tipo !== "OC" ? S.desdeCom : null; S.desdeCom = null;
  const campos = f.querySelector(".campos");
  campos.insertAdjacentHTML("beforeend", `<div class="campo"><label>Lista de precio</label><select name="lista_id" id="fvlista">${optListas(O && O.lista_id)}</select></div>
    <div class="campo"><label>Numeración</label><select name="numeracion_id">${optNums("FV")}</select></div>${O ? `<input type="hidden" name="origen_id" value="${O.id}">` : ""}`);
  if (O) f.insertAdjacentHTML("afterbegin", `<div class="aviso">Factura a partir de la ${esc(COM[O.tipo].t.toLowerCase())} <b>${esc(O.numero)}</b>. Revise y guarde: la ${esc(COM[O.tipo].t.toLowerCase())} quedará como facturada.</div>`);
  const t = $("#lv");
  const reprecio = (tr) => { const p = S.m.productos.find((x) => x.id == $("[data-k=producto_id]", tr).value); if (p) { $("[data-k=precio]", tr).value = precioLista(p, $("#fvlista").value); $("[data-k=precio]", tr).dispatchEvent(new Event("input")); } };
  t.addEventListener("change", (ev) => { if (ev.target.dataset.k === "producto_id") reprecio(ev.target.closest("tr")); });
  $("#fvlista").onchange = () => $$("tr", t).slice(1).forEach(reprecio);
  if (O) llenarFilas(t, "[data-agregar=lv]", O.detalle, f, O);
};
const nuevaCompraSinCom = nuevaCompra;
nuevaCompra = async function () {
  await nuevaCompraSinCom();
  const f = $("#fc"); if (!f) return;
  const O = S.desdeCom && S.desdeCom.tipo === "OC" ? S.desdeCom : null; S.desdeCom = null;
  if (!O) return;
  f.insertAdjacentHTML("beforeend", `<input type="hidden" name="origen_id" value="${O.id}">`);
  f.insertAdjacentHTML("afterbegin", `<div class="aviso">Compra a partir de la orden de compra <b>${esc(O.numero)}</b>. Escriba el número de la factura del proveedor, revise los valores y guarde: la orden quedará como facturada.</div>`);
  llenarFilas($("#lc"), "#addc", O.detalle, f, O);
};
function llenarFilas(t, btnAdd, detalle, f, O) {
  const sel = f.querySelector("[name=tercero_id]"); if (sel && O.tercero_id) sel.value = O.tercero_id;
  const obs = f.querySelector("[name=observaciones]"); if (obs) obs.value = O.observaciones || "";
  $$("tr", t).slice(1).forEach((tr) => tr.remove());
  detalle.forEach((it) => {
    $(btnAdd).click();
    const tr = $$("tr", t).pop();
    const cl = $("[data-k=clase]", tr); if (cl) { cl.value = "mercancia"; cl.dispatchEvent(new Event("change")); }
    const sp = $("[data-k=producto_id]", tr); sp.value = it.producto_id || ""; sp.dispatchEvent(new Event("change", { bubbles: true }));
    const set = (k, v) => { const x = $(`[data-k=${k}]`, tr); if (x) { x.value = v; x.dispatchEvent(new Event("input")); } };
    set("cantidad", it.cantidad);
    set("precio", it.descuento && !$("[data-k=descuento]", tr) ? Math.round(it.precio * (1 - it.descuento / 100)) : it.precio);
    set("descuento", it.descuento || "");
    set("iva", it.iva_pct);
  });
}

// ====================================================================== notas débito, documento soporte, devoluciones y facturas recurrentes
const menuSinDocs = menu;
menu = function () {
  let h = menuSinDocs();
  const sub = (r, t) => `<a href="#/${r}" data-h="${r}" class="nsub-a"><span class="nt">${t}</span></a>`;
  const rep = { recurrentes: sub("recurrentes", "Facturas recurrentes"), notas_debito: sub("notasdebito/ventas", "Notas débito"), notas_debito_c: sub("notasdebito/compras", "Notas débito"),
    doc_soporte: sub("soporte", "Documento soporte"), dev_ventas: sub("devoluciones/ventas", "Devoluciones en ventas"), dev_compras: sub("devoluciones/compras", "Devoluciones en compras") };
  return h.replace(/<a href="#\/pronto\/(recurrentes|notas_debito_c|notas_debito|doc_soporte|dev_ventas|dev_compras)"[^>]*>[\s\S]*?<\/a>/g, (m, k) => rep[k]);
};
const cntC = (v) => (+v).toLocaleString("es-CO", { maximumFractionDigits: 2 });

// ------------------------------------------------------------------ notas débito
RUTAS.notasdebito = async (p) => {
  await recargarMaestros();
  const venta = p[0] !== "compras", T = venta ? "NDV" : "NDC";
  const [docs, facts] = await Promise.all([api("documentos?tipo=" + T), api("documentos?tipo=" + (venta ? "FV,POS" : "FC,DS"))]);
  const fx = facts.filter((f) => f.estado === "activo");
  marco("Notas débito", `<h1>Notas débito ${venta ? "en ventas" : "en compras"}</h1>
    <p class="sub">${venta ? "Le cobramos al cliente un mayor valor de una venta ya facturada: intereses de mora, fletes cobrados después, un error a favor de la empresa. Aumenta la cuenta por cobrar (o entra el dinero) y el ingreso." : "El proveedor nos cobra un mayor valor de una compra ya facturada: intereses, fletes, un ajuste de precio. Aumenta la cuenta por pagar (o sale el dinero) y el gasto o el costo."}</p>
    <div class="tarjeta" id="fnd"><div class="campos">
      <div class="campo"><label>${venta ? "Cliente" : "Proveedor"}</label><select name="tercero_id" id="ndter">${optTerceros(venta ? "cliente" : "proveedor")}</select></div>
      <div class="campo"><label>Factura a la que se refiere</label><select name="factura_id" id="ndfac"></select></div>
      <div class="campo"><label>Fecha</label><input type="date" name="fecha" value="${hoy()}"></div></div>
      ${selectorMedio("n", true, "banco")}
      <div class="tabla-env"><table id="lnd"><tr><th>Concepto</th><th>Cuenta ${venta ? "del ingreso" : "del gasto o costo"}</th><th class="n" style="width:140px">Valor (antes de IVA)</th><th class="n" style="width:80px">IVA %</th><th class="n">Total</th><th></th></tr></table></div>
      <div class="acciones"><button class="btn gris peq" id="addnd">+ Agregar concepto</button></div><div id="lnd_tot"></div>
      <div class="campo"><label>Observaciones</label><input name="observaciones"></div>
      <div class="acciones"><button class="btn" id="bgnd">Guardar nota débito</button></div></div>
    <h2>Notas débito registradas</h2>${tablaDocs(docs, true)}`);
  ligarMedio("n");
  $("#nforma").value = "credito"; $("#nforma").dispatchEvent(new Event("change"));
  const llenar = () => { const tid = $("#ndter").value; $("#ndfac").innerHTML = '<option value="">— Ninguna en especial —</option>' + fx.filter((f) => f.tercero_id == tid).map((f) => `<option value="${f.id}">${esc(f.numero)} ${esc(f.referencia || "")} · ${esc(f.fecha)} · ${$m(f.total)}</option>`).join(""); };
  $("#ndter").onchange = llenar; llenar();
  const t = $("#lnd"), optC = optCuentas(venta ? /^(41|42)/ : /^(5|6|14|15)/, venta ? "421005" : "530520");
  const calc = () => { let s = 0, iv = 0; $$("tr", t).slice(1).forEach((tr) => { const b = nm($("[data-k=valor]", tr).value), v = Math.round(b * nm($("[data-k=iva]", tr).value) / 100); s += b; iv += v; $("[data-k=tot]", tr).textContent = $m(b + v); });
    $("#lnd_tot").innerHTML = `<div style="max-width:340px;margin-left:auto"><div class="renglon"><span>Subtotal</span><span>${$m(s)}</span></div><div class="renglon"><span>IVA</span><span>${$m(iv)}</span></div><div class="renglon fuerte"><span>Total de la nota</span><span>${$m(s + iv)}</span></div></div>`; };
  const add = () => { const tr = document.createElement("tr");
    tr.innerHTML = `<td><input data-k="descripcion" placeholder="${venta ? "Ej. Intereses de mora" : "Ej. Flete cobrado después"}"></td><td><select data-k="cuenta">${optC}</select></td><td><input data-k="valor" inputmode="numeric"></td><td><input data-k="iva" value="0" inputmode="decimal"></td><td class="n" data-k="tot"></td><td><button class="x">×</button></td>`;
    t.appendChild(tr); $$("input", tr).forEach((i) => i.oninput = calc); $(".x", tr).onclick = () => { tr.remove(); calc(); }; calc(); };
  $("#addnd").onclick = add; add();
  $("#bgnd").onclick = () => intenta(async () => { const d = form("#fnd"); if (d.medio === "banco") d.medio = "transferencia";
    d.items = $$("tr", t).slice(1).map((tr) => ({ descripcion: $("[data-k=descripcion]", tr).value, cuenta: $("[data-k=cuenta]", tr).value, valor: nm($("[data-k=valor]", tr).value), iva: nm($("[data-k=iva]", tr).value) })).filter((x) => x.valor > 0);
    if (!d.items.length) throw new Error("Escriba el valor de al menos un concepto");
    const r = await api("documentos/" + T, { body: d }); toast(`Nota débito ${r.numero} guardada`); location.hash = "#/doc/" + r.id; });
};

// ------------------------------------------------------------------ documento soporte (usa la misma pantalla de la compra)
const apiSinDS = api;
api = function (url, opt) {
  if (url === "documentos/FC" && location.hash.startsWith("#/soporte")) url = "documentos/DS";
  return apiSinDS(url, opt);
};
RUTAS.soporte = async (p) => {
  await recargarMaestros();
  const ayuda = "Soporte de una compra a una persona que <b>no está obligada a facturar</b> (por ejemplo, un campesino, un reciclador o un trabajador independiente no responsable de IVA). La empresa elabora el documento con su propia numeración. Se contabiliza igual que una compra; normalmente sin IVA.";
  if (p[0] === "nuevo") {
    await nuevaCompraSinCom();
    const h = $("#app h1"); if (h) h.textContent = "Nuevo documento soporte";
    const f = $("#fc"); if (!f) return;
    f.insertAdjacentHTML("afterbegin", `<div class="aviso">${ayuda}</div>`);
    const ref = f.querySelector("[name=referencia]"); if (ref) { ref.placeholder = "Opcional (cuenta de cobro, recibo…)"; const l = ref.closest(".campo")?.querySelector("label"); if (l) l.textContent = "Soporte del vendedor (opcional)"; }
    $$("#lc [data-k=iva]").forEach((i) => { i.value = 0; i.dispatchEvent(new Event("input")); });
    $("#addc")?.addEventListener("click", () => { const i = $$("#lc [data-k=iva]").pop(); if (i) { i.value = 0; i.dispatchEvent(new Event("input")); } });
    const b = $("#bgc"); if (b) b.textContent = "Guardar documento soporte";
    return;
  }
  const docs = await api("documentos?tipo=DS");
  marco("Documento soporte", `<div class="entre"><div><h1>Documento soporte</h1><p class="sub">${ayuda}</p></div>${puede("compras") ? '<div class="acciones"><a class="btn" href="#/soporte/nuevo">+ Nuevo documento soporte</a></div>' : ""}</div>${tablaDocs(docs, true)}`);
};

// ------------------------------------------------------------------ devoluciones (Activos I; Activos II ya las tiene)
if (!RUTAS.devoluciones) RUTAS.devoluciones = async (p) => {
  await recargarMaestros();
  const [docs, fv, fc] = await Promise.all([api("documentos?tipo=NCV,NCC"), api("documentos?tipo=FV,POS"), api("documentos?tipo=FC,DS")]);
  const act = (l) => l.filter((d) => d.estado === "activo");
  const ini = p[0] === "compras" ? "NCC" : "NCV";
  marco("Devoluciones", `<h1>Devoluciones en ventas y en compras</h1><p class="sub">Nota crédito de venta: el cliente nos devuelve mercancía (vuelve al inventario al costo con que salió y se reversa el ingreso y el IVA). Nota crédito de compra: devolvemos mercancía al proveedor (sale del inventario al costo de compra y se reversa el IVA descontable).</p>
    <div class="tarjeta" id="fdv"><div class="campos"><div class="campo"><label>Tipo</label><select name="tipo" id="dvt">${puede("ventas") ? `<option value="NCV" ${ini === "NCV" ? "selected" : ""}>Devolución en venta (nos devuelve un cliente)</option>` : ""}${puede("compras") ? `<option value="NCC" ${ini === "NCC" ? "selected" : ""}>Devolución en compra (devolvemos al proveedor)</option>` : ""}</select></div>
      <div class="campo"><label>Factura</label><select name="aplica_a" id="dvf"></select></div><div class="campo"><label>Fecha</label><input type="date" name="fecha" value="${hoy()}"></div>
      <div class="campo"><label>Motivo</label><input name="observaciones"></div></div>
      <div id="dvit"></div><div id="dvmed" class="oculto">${selectorMedio("d", false, "efectivo")}<p class="ayuda">La factura fue de contado: escoja por dónde se devuelve o recibe el dinero. Si fue a crédito, la devolución disminuye lo que se debe.</p></div>
      <div class="acciones"><button class="btn" id="bgdv">Registrar devolución</button></div></div>
    <h2>Devoluciones registradas</h2>${tablaDocs(docs)}`);
  ligarMedio("d");
  const llenar = () => { const l = act($("#dvt").value === "NCV" ? fv : fc); $("#dvf").innerHTML = '<option value="">Escoja…</option>' + l.map((d) => `<option value="${d.id}">${esc(d.numero)} ${esc(d.referencia || "")} · ${esc(d.tercero || "")} · ${$m(d.total)}</option>`).join(""); $("#dvit").innerHTML = ""; $("#dvmed").classList.add("oculto"); };
  $("#dvt").onchange = llenar;
  $("#dvf").onchange = () => intenta(async () => {
    if (!$("#dvf").value) { $("#dvit").innerHTML = ""; return; }
    const d = await api("documentos/" + $("#dvf").value);
    const items = (Array.isArray(d.detalle) ? d.detalle : d.detalle.items || []).filter((i) => i.producto_id);
    $("#dvmed").classList.toggle("oculto", d.forma === "credito");
    $("#dvit").innerHTML = items.length ? `<div class="tabla-env"><table><tr><th>Producto</th><th class="n">Cantidad facturada</th><th class="n">Valor unitario (antes de IVA)</th><th class="n" style="width:130px">Cantidad que se devuelve</th></tr>
      ${items.map((i) => `<tr><td>${esc(i.nombre)}</td><td class="n">${cntC(i.cantidad)}</td><td class="n">${$m(i.base / i.cantidad)}</td><td><input data-dv="${i.producto_id}" inputmode="decimal" placeholder="0"></td></tr>`).join("")}</table></div>`
      : '<div class="aviso">Esta factura no tiene productos de inventario para devolver.</div>';
  });
  llenar();
  $("#bgdv").onclick = () => intenta(async () => { const d = form("#fdv"); const tipo = d.tipo; d.items = $$("[data-dv]").map((i) => ({ producto_id: +i.dataset.dv, cantidad: nm(i.value) })).filter((x) => x.cantidad > 0);
    if (!d.items.length) throw new Error("Escriba la cantidad que se devuelve");
    if (d.medio === "banco") d.medio = "transferencia";
    const r = await api("documentos/" + tipo, { body: d }); toast(`${r.numero} registrada`); location.hash = "#/doc/" + r.id; });
};

// ------------------------------------------------------------------ facturas recurrentes
RUTAS.recurrentes = async (p) => {
  await recargarMaestros();
  const L = await api("com/recurrentes");
  if (p[0]) return formRecurrente(p[0] === "nueva" ? null : L.find((r) => r.id == p[0]));
  const cada = (n) => n == 1 ? "cada mes" : `cada ${n} meses`;
  marco("Facturas recurrentes", `<div class="entre"><div><h1>Facturas recurrentes</h1><p class="sub">Facturas que se repiten al mismo cliente (arriendos, mensualidades, servicios). Se programan una vez y, cuando llega la fecha, se generan con el botón «Generar».</p></div>
    ${puede("ventas") ? '<div class="acciones"><a class="btn" href="#/recurrentes/nueva">+ Nueva factura recurrente</a></div>' : ""}</div>
    <div class="aviso">El sistema no genera las facturas a escondidas: cuando haya facturas pendientes aparece el botón <b>Generar</b>. Cada factura generada es una factura de venta normal (mueve inventario, ingresos, IVA y cartera) con la fecha que le tocaba.</div>
    ${L.length ? `<div class="tabla-env"><table><tr><th>Nombre</th><th>Cliente</th><th>Frecuencia</th><th class="n">Valor</th><th>Próxima</th><th>Generadas</th><th></th></tr>
      ${L.map((r) => `<tr><td><b>${esc(r.nombre)}</b>${r.activa ? "" : ' <span class="etq">Pausada</span>'}</td><td>${esc(r.tercero || "")}</td><td>Día ${r.dia}, ${cada(r.cada)}<div class="ayuda">Desde ${esc(r.inicio)}${r.fin ? " hasta " + esc(r.fin) : ""} · ${r.forma === "credito" ? "a crédito" : "de contado"}</div></td>
        <td class="n">${$m(r.total)}</td><td>${r.pendientes.length ? `<span class="etq a">${r.pendientes.length} pendiente${r.pendientes.length > 1 ? "s" : ""}</span>` : esc(r.proxima || "—")}</td>
        <td>${r.facturas.length ? r.facturas.slice(0, 4).map((f) => `<a href="#/doc/${f.id}">${esc(f.numero)}</a>`).join(", ") + (r.facturas.length > 4 ? "…" : "") : '<span class="ayuda">Ninguna</span>'}</td>
        <td style="white-space:nowrap">${puede("ventas") ? `${r.pendientes.length ? `<button class="btn peq" data-gen="${r.id}">Generar ${r.pendientes.length}</button> ` : ""}<a class="btn gris peq" href="#/recurrentes/${r.id}">Editar</a> <button class="x" data-brec="${r.id}" title="Borrar">×</button>` : ""}</td></tr>`).join("")}</table></div>`
      : '<div class="tarjeta ayuda">Todavía no hay facturas recurrentes.</div>'}`);
  $$("[data-gen]").forEach((b) => b.onclick = () => { const r = L.find((x) => x.id == b.dataset.gen);
    if (confirm(`Se van a generar ${r.pendientes.length} factura(s) de venta para ${r.tercero}: ${r.pendientes.join(", ")}. ¿Continuar?`)) intenta(async () => { const x = await api(`com/recurrentes/${r.id}/generar`, { body: {} }); toast(`Generadas: ${x.facturas.map((f) => f.numero).join(", ")}`); RUTAS.recurrentes([]); }); });
  $$("[data-brec]").forEach((b) => b.onclick = () => { if (confirm("¿Borrar esta factura recurrente? Las facturas ya generadas no se tocan.")) intenta(async () => { await api("com/recurrentes/" + b.dataset.brec, { method: "DELETE" }); toast("Borrada"); RUTAS.recurrentes([]); }); });
};
function formRecurrente(R) {
  const prods = S.m.productos.filter((x) => x.activo);
  const optP = '<option value="">Escoja…</option>' + prods.map((p) => `<option value="${p.id}">${esc(p.codigo || "")} ${esc(p.nombre)}</option>`).join("");
  marco(R ? "Editar factura recurrente" : "Nueva factura recurrente", `<h1>${R ? "Editar factura recurrente" : "Nueva factura recurrente"}</h1><div class="tarjeta" id="frec"><div class="campos">
    <div class="campo"><label>Nombre</label><input name="nombre" value="${esc(R ? R.nombre : "")}" placeholder="Ej. Arriendo local 2"></div>
    <div class="campo"><label>Cliente</label><select name="tercero_id">${optTerceros("cliente", R && R.tercero_id)}</select></div>
    <div class="campo"><label>Día del mes (1 a 28)</label><input name="dia" value="${R ? R.dia : 1}" inputmode="numeric"></div>
    <div class="campo"><label>Frecuencia</label><select name="cada">${[[1, "Cada mes"], [2, "Cada 2 meses"], [3, "Cada 3 meses (trimestral)"], [6, "Cada 6 meses"], [12, "Cada año"]].map(([v, t]) => `<option value="${v}" ${R && R.cada == v ? "selected" : ""}>${t}</option>`).join("")}</select></div>
    <div class="campo"><label>Desde</label><input type="date" name="inicio" value="${R ? R.inicio : hoy()}"></div>
    <div class="campo"><label>Hasta (opcional)</label><input type="date" name="fin" value="${R && R.fin ? R.fin : ""}"></div>
    <div class="campo"><label>Numeración</label><select name="numeracion_id">${optNums("FV", R ? R.numeracion_id || "" : undefined)}</select></div>
    <div class="campo"><label style="display:flex;gap:8px;align-items:center;color:var(--texto)"><input type="checkbox" name="activa" ${!R || R.activa ? "checked" : ""} style="width:auto"> Activa</label></div></div>
    ${selectorMedio("r", true, "banco")}
    <div class="tabla-env"><table id="lrec"><tr><th>Producto o servicio</th><th class="n" style="width:90px">Cantidad</th><th class="n" style="width:130px">Precio unitario</th><th class="n" style="width:80px">IVA %</th><th class="n">Total</th><th></th></tr></table></div>
    <div class="acciones"><button class="btn gris peq" id="addrec">+ Agregar línea</button></div><div id="lrec_tot"></div>
    <div class="campo"><label>Observaciones (salen en cada factura)</label><input name="observaciones" value="${esc(R ? R.observaciones || "" : "")}"></div>
    <div class="acciones"><button class="btn" id="bgrec">Guardar</button><a class="btn gris" href="#/recurrentes">Cancelar</a></div></div>`);
  ligarMedio("r");
  $("#rforma").value = R ? R.forma : "credito"; if (R && R.medio) $("#rmedio").value = ["efectivo", "caja_menor"].includes(R.medio) ? R.medio : "banco";
  if (R && R.banco_id) { const b = $("#frec [name=banco_id]"); if (b) b.value = R.banco_id; }
  $("#rforma").dispatchEvent(new Event("change")); $("#rmedio").dispatchEvent(new Event("change"));
  const t = $("#lrec");
  const calc = () => { let s = 0, iv = 0; $$("tr", t).slice(1).forEach((tr) => { const b = Math.round(nm($("[data-k=cantidad]", tr).value) * nm($("[data-k=precio]", tr).value)), v = Math.round(b * nm($("[data-k=iva]", tr).value) / 100); s += b; iv += v; $("[data-k=tot]", tr).textContent = $m(b + v); });
    $("#lrec_tot").innerHTML = `<div style="max-width:340px;margin-left:auto"><div class="renglon"><span>Subtotal</span><span>${$m(s)}</span></div><div class="renglon"><span>IVA</span><span>${$m(iv)}</span></div><div class="renglon fuerte"><span>Total de cada factura</span><span>${$m(s + iv)}</span></div></div>`; };
  const add = (it) => { const tr = document.createElement("tr");
    tr.innerHTML = `<td><select data-k="producto_id">${optP}</select></td><td><input data-k="cantidad" value="1" inputmode="decimal"></td><td><input data-k="precio" inputmode="numeric"></td><td><input data-k="iva" inputmode="decimal"></td><td class="n" data-k="tot"></td><td><button class="x">×</button></td>`;
    t.appendChild(tr); const sp = $("[data-k=producto_id]", tr);
    sp.onchange = () => { const p = S.m.productos.find((x) => x.id == sp.value); if (p) { $("[data-k=precio]", tr).value = p.precio; $("[data-k=iva]", tr).value = p.iva; } calc(); };
    if (it) { sp.value = it.producto_id; $("[data-k=cantidad]", tr).value = it.cantidad; $("[data-k=precio]", tr).value = it.precio; $("[data-k=iva]", tr).value = it.iva; }
    $$("input", tr).forEach((i) => i.oninput = calc); $(".x", tr).onclick = () => { tr.remove(); calc(); }; calc(); };
  $("#addrec").onclick = () => add();
  if (R) R.items.forEach(add); else add();
  $("#bgrec").onclick = () => intenta(async () => { const d = form("#frec"); if (d.medio === "banco") d.medio = "transferencia";
    d.items = $$("tr", t).slice(1).map((tr) => ({ producto_id: $("[data-k=producto_id]", tr).value, cantidad: nm($("[data-k=cantidad]", tr).value), precio: nm($("[data-k=precio]", tr).value), iva: nm($("[data-k=iva]", tr).value) })).filter((x) => x.producto_id);
    await api("com/recurrentes" + (R ? "/" + R.id : ""), { method: R ? "PUT" : "POST", body: d }); toast("Factura recurrente guardada"); location.hash = "#/recurrentes"; });
}

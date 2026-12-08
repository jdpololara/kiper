/* POS con turnos de caja: apertura, venta con varias pestañas, ventana de pago por método y cierre de turno con arqueo.
   Se carga después de a1.js / a2.js y usa sus utilidades (api, marco, modal, DENOM, cambioDen...). */
"use strict";
const PV = { turno: null, vendedores: [], cats: [], ventas: null, act: 0, cat: "", q: "" };
const MEDIO_NOM = { efectivo: "Efectivo", tarjeta_debito: "Tarjeta débito", tarjeta_credito: "Tarjeta crédito", transferencia: "Transferencia", credito: "A crédito", combinado: "Combinado" };
const medioN = (m) => MEDIO_NOM[m] || medioTxt(m);
const PICON = {
  facturar: '<path d="M3 11l9-8 9 8v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  ingresos: '<path d="M6 2h9l5 5v15H6z"/><path d="M14 2v6h6M9 13h8M9 17h8"/>',
  pagos: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6M9 12h6M9 16h3"/>',
  turnos: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4M12 14v3l2 1"/>',
  devol: '<path d="M9 14L4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/>',
  contactos: '<circle cx="9" cy="8" r="3.5"/><path d="M2 20c0-3.5 3-6 7-6s7 2.5 7 6M17 11a3 3 0 1 0 0-6M22 20c0-3-2-5-5-5.5"/>',
  inventario: '<path d="M21 8l-9-5-9 5 9 5 9-5z"/><path d="M3 8v8l9 5 9-5V8"/>',
  compras: '<path d="M6 6h15l-2 9H7L5 3H2"/><circle cx="9" cy="20" r="1.5"/><circle cx="18" cy="20" r="1.5"/>',
  config: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1"/>',
  volver: '<path d="M15 18l-6-6 6-6"/>',
  tag: '<path d="M20.6 13.4l-7.2 7.2a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8z"/><circle cx="7.5" cy="7.5" r="1.5"/>',
  cesta: '<path d="M5 9h14l-1.5 10a2 2 0 0 1-2 1.7h-7a2 2 0 0 1-2-1.7z"/><path d="M9 9l3-5 3 5"/><circle cx="12" cy="14" r="1.5"/>',
  persona: '<circle cx="10" cy="8" r="4"/><path d="M2 21c0-4 3.5-7 8-7M19 14v6M16 17h6"/>',
  efectivo: '<rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="12" cy="12" r="3"/><path d="M6 10v4M18 10v4"/>',
  tarjeta: '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20M6 15h4"/>',
  banco: '<path d="M3 10l9-6 9 6M5 10v8M9 10v8M15 10v8M19 10v8M3 20h18"/>',
  combinado: '<circle cx="8" cy="9" r="5"/><path d="M13.5 6.5A5 5 0 1 1 11 18"/><path d="M8 7v4M6 9h4"/>',
  credito: '<path d="M4 4h16v16H4z"/><path d="M8 9h8M8 13h5"/><circle cx="17" cy="17" r="4" fill="#fff"/><path d="M17 15.5V17l1 1"/>',
};
const pic = (k) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${PICON[k] || ""}</svg>`;
const horaTxt = (s) => { if (!s) return ""; const [h, m] = s.slice(11, 16).split(":").map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "a. m." : "p. m."}`; };
const fechaTxt = (s) => { if (!s) return ""; const [y, m, d] = s.slice(0, 10).split("-").map(Number); return `${d} de ${MESES[m - 1]} de ${y}`; };
// precio según la lista de precio de la venta (comercial.js); sin lista = precio general
const listaPV = () => (PV.ventas && PV.ventas[PV.act] && PV.ventas[PV.act].lista) || "";
const precioL = (p, L) => (typeof precioLista === "function" ? precioLista(p, L === undefined ? listaPV() : L) : p.precio);
const precioIva = (p, L) => Math.round(precioL(p, L) * (1 + p.iva / 100));

function modalPOS(html, ancho) { modal(html); const c = $("#modal .modal-caja"); if (c) { c.style.maxWidth = ancho || ""; c.classList.add("caja-pos"); } }

// ------------------------------------------------------------------ marco propio del POS (menú lateral del POS)
function menuPOS(act) {
  const A2 = (window.TALLER === "activos2");
  const it = [
    ["pos", "facturar", "Facturar", ""],
    ["pos/ventas", "ingresos", "Ventas del turno", ""],
    ["cobros", "pagos", "Registro de pagos", "cobros"],
    ["pos/turnos", "turnos", "Turnos", ""],
    ["devoluciones/ventas", "devol", "Devoluciones", "ventas"],
    ["terceros", "contactos", "Contactos", ""],
    ["productos", "inventario", "Inventario", ""],
    ["compras", "compras", "Compras", "compras"],
    ["pos/config", "config", "Configuraciones", ""],
    ...(A2 ? [] : [["pos/cajon", "efectivo", "Caja", ""]]),
  ].filter((x) => !x[3] || puede(x[3]));
  return it.map(([h, k, t]) => `<a href="#/${h}" class="${h === act ? "act" : ""}" title="${t}">${pic(k)}<span class="nt">${t}</span></a>`).join("")
    + `<div class="nsep"></div><a href="#/" title="Volver al sistema contable">${pic("volver")}<span class="nt">Volver al sistema contable</span></a>`;
}
// Contactos, Inventario, Compras, Registro de pagos y Devoluciones se abren DENTRO del POS: son las mismas pantallas
// y los mismos datos del sistema contable (nada se duplica); solo cambia el marco. Al entrar al POS queda «modo POS»
// en esta pestaña; se sale con «Volver al sistema contable» o yendo a cualquier otra sección.
const POS_DENTRO = ["pos", "cobros", "devoluciones", "pronto", "terceros", "productos", "compras", "inventario", "doc"];
const posModo = (v) => { try { if (v === undefined) return sessionStorage.getItem("pos_modo") === "1"; if (v) sessionStorage.setItem("pos_modo", "1"); else sessionStorage.removeItem("pos_modo"); } catch (e) {} return !!v; };
const marcoBase = marco;
marco = function (titulo, html) {
  const h = location.hash.replace(/^#\/?/, ""), r = h.split("/")[0];
  if (r === "pos") posModo(true); else if (!POS_DENTRO.includes(r)) posModo(false);
  marcoBase(titulo, html);
  if (r !== "pos" && posModo()) {
    const act = [...menuPOS("").matchAll(/href="#\/([^"]*)"/g)].map((m) => m[1]).filter((x) => x && (h === x || h.startsWith(x + "/"))).sort((a, b) => b.length - a.length)[0] || "";
    decorarPOS(act);
  }
};
function marcoPOS(titulo, html, act) {
  posModo(true);
  marcoBase(titulo, html);
  decorarPOS(act);
}
function decorarPOS(act) {
  const sh = $(".shell");
  if (!sh) return;
  sh.classList.add("modo-pos");
  $("#lat .nav").innerHTML = menuPOS(act);
  $("#lat .marca").innerHTML = `<div class="logo">POS</div><div>Punto de venta<small>${esc(S.estado.empresa?.nombre || "")}${S.estado.practica ? " · 🧪 práctica" : ""}</small></div>`;
  $$("#lat .nav a").forEach((x) => x.addEventListener("click", () => $("#lat").classList.remove("abierto")));
}

async function cargarTurno() {
  const r = await api("pos/turno");
  PV.turno = r.turno; PV.vendedores = r.vendedores; PV.ultimo = r.ultimo; PV.hoy = r.hoy;
  return r;
}

// ------------------------------------------------------------------ rutas del POS
RUTAS.pos = async (p) => {
  const sub = p[0] || "";
  if (sub === "turnos") return posTurnos();
  if (sub === "turno") return posTurnoVer(p[1]);
  if (sub === "cierre") return posCierre();
  if (sub === "ventas") return posVentasTurno();
  if (sub === "cajon") return posCajon();
  if (sub === "config") return posConfig();
  return posFacturar();
};

// ------------------------------------------------------------------ apertura de turno
function pantallaApertura() {
  const u = S.estado.usuario, A = { bill: {}, contar: false };
  marcoPOS("Punto de venta · Abrir turno", `<div class="pv-abrir"><div class="tarjeta">
    <div class="pv-abrir-ic">${pic("turnos")}</div>
    <h1 style="text-align:center">Abrir turno de caja</h1>
    <p class="sub" style="text-align:center">Antes de vender, cuente el dinero con que empieza la caja (la <b>base inicial</b>). Al final del turno se hace el cierre: el sistema compara lo que debe haber con lo que usted cuenta.</p>
    <div class="campos"><div class="campo"><label>Cajero</label><input value="${esc(u.nombre || u.username)}" disabled></div>
      <div class="campo"><label>Fecha del turno (fecha de las ventas)</label><input type="date" id="abfecha" value="${PV.hoy || hoy()}"></div></div>
    <div class="campo"><label>Base inicial en efectivo *</label><input id="abbase" inputmode="numeric" placeholder="0" style="font-size:20px;font-weight:700"></div>
    <div class="acciones" style="margin:6px 0"><button class="btn gris peq" id="abcontar">🪙 Contar por billetes y monedas</button><span class="ayuda">Así el cierre podrá comparar billete por billete.</span></div>
    <div id="abden" class="oculto"><div class="dinero">${DENOM.map(([k, v, t]) => `<button class="${t === "Billete" ? "billete" : "moneda"} d${v}${k === "b1000" ? " viejo" : ""}" data-k="${k}" title="${t} de $ ${v.toLocaleString("es-CO")}">
        <span class="val">$ ${v.toLocaleString("es-CO")}</span><span class="tipo">${t}</span><span class="cnt oculto"></span><span class="menos" data-r="${k}">−</span></button>`).join("")}</div>
      <div class="acciones"><button class="btn gris peq" id="ablimpia">Borrar conteo</button></div></div>
    <div class="campo"><label>Observaciones (opcional)</label><input id="abobs" placeholder="Ej. base entregada por el administrador"></div>
    <button class="btn" id="babrir" style="width:100%;justify-content:center;margin-top:14px;font-size:16px">Abrir turno</button>
    ${PV.ultimo ? `<p class="ayuda" style="text-align:center;margin-bottom:0">Último turno cerrado: ${fechaTxt(PV.ultimo.fecha)}, ${horaTxt(PV.ultimo.cerrado)} · <a href="#/pos/turno/${PV.ultimo.id}">ver el cierre</a></p>` : ""}
  </div></div>`, "pos");
  const pinta = () => {
    $$("#abden .dinero button").forEach((b) => { const n = A.bill[b.dataset.k] || 0; const c = b.querySelector(".cnt"); c.textContent = "× " + n; c.classList.toggle("oculto", !n); b.classList.toggle("con", !!n); });
    if (A.contar) $("#abbase").value = sumaDen(A.bill).toLocaleString("es-CO");
  };
  $("#abcontar").onclick = () => { A.contar = !A.contar; $("#abden").classList.toggle("oculto", !A.contar); $("#abbase").disabled = A.contar; if (!A.contar) A.bill = {}; pinta(); };
  $("#ablimpia").onclick = () => { A.bill = {}; pinta(); };
  $$("#abden .dinero button").forEach((b) => b.onclick = (ev) => { const k = b.dataset.k;
    if (ev.target.dataset.r) { if (A.bill[k]) A.bill[k]--; if (!A.bill[k]) delete A.bill[k]; } else A.bill[k] = (A.bill[k] || 0) + 1; pinta(); });
  $("#babrir").onclick = () => intenta(async () => {
    const base = A.contar ? sumaDen(A.bill) : nm($("#abbase").value);
    if ($("#abbase").value.trim() === "" && !A.contar) throw new Error("Escriba la base inicial (puede ser 0)");
    await api("pos/turno/abrir", { body: { fecha: $("#abfecha").value, base, billetes: A.contar ? A.bill : undefined, observaciones: $("#abobs").value } });
    toast("Turno abierto. ¡Buenas ventas!");
    posFacturar();
  });
}

// ------------------------------------------------------------------ pantalla de venta
const PV_K = () => `pv_${S.estado.empresa?.id}_${S.estado.usuario?.id}`;
function ventasPV() {
  if (!PV.ventas) { try { PV.ventas = JSON.parse(sessionStorage.getItem(PV_K()) || "null"); } catch (e) { PV.ventas = null; } }
  if (!Array.isArray(PV.ventas) || !PV.ventas.length) PV.ventas = [nuevaVentaPV()];
  if (PV.act >= PV.ventas.length) PV.act = 0;
  return PV.ventas;
}
function guardarPV() { try { sessionStorage.setItem(PV_K(), JSON.stringify(PV.ventas)); } catch (e) {} }
function nuevaVentaPV() {
  const cf = S.m.terceros.find((t) => t.doc === "222222222222");
  return { lineas: [], cli: cf ? cf.id : "", fact: "pos" };
}

async function posFacturar() {
  await Promise.all([recargarMaestros(), cargarTurno(), api("pos/categorias").then((c) => PV.cats = c).catch(() => PV.cats = [])]);
  if (!PV.turno) return pantallaApertura();
  ventasPV();
  const T = PV.turno, prods = S.m.productos.filter((p) => p.activo);
  marcoPOS("Punto de venta", `<div class="posv">
    <section class="pv-izq">
      <div class="pv-turno">Turno abierto desde ${horaTxt(T.abierto)} · ventas con fecha <b>${esc(T.fecha)}</b> · ${(window.TALLER === "activos2") ? "" : '<a href="#/pos/cajon">🗄️ Caja</a> · '}<a href="#/pos/cierre">Cerrar turno</a> · <a href="#" id="pvmov">Ingreso o retiro de efectivo</a></div>
      <div class="pv-busca"><div class="pv-in">${pic("tag")}<input id="pvq" placeholder="Buscar productos por nombre o código" value="${esc(PV.q)}" autocomplete="off"></div>
        ${puede("maestros") ? '<button class="btn sec" id="pvnp">Nuevo producto</button>' : ""}</div>
      <div class="pv-chips"><button data-c="" class="${PV.cat ? "" : "sel"}">Todos</button>${PV.cats.map((c) => `<button data-c="${esc(c)}" class="${PV.cat === c ? "sel" : ""}">${esc(c)}</button>`).join("")}</div>
      ${prods.length ? `<div class="pv-grid" id="pvgrid">${prods.map((p) => `<button class="pv-card" data-p="${p.id}" data-t="${esc((p.nombre + " " + (p.codigo || "")).toLowerCase())}" data-c="${esc(p.categoria || "")}">
          <span class="pv-n oculto"></span>${imgProd(p)}
          <span class="pv-inv ${p.stock <= 0 ? "agotado" : ""}">Inv. ${(+p.stock).toLocaleString("es-CO")}</span>
          <span class="pv-nom">${esc(p.nombre)}</span><span class="pv-pr">${$m(precioIva(p))}</span></button>`).join("")}</div>`
        : `<div class="aviso">No hay productos. ${puede("maestros") ? "Créelos con «Nuevo producto»." : "Pídale al administrador que los cree."}</div>`}
    </section>
    <aside class="pv-der">
      <div class="pv-dcab"><select id="pvfact" class="pv-doc"><option value="pos">Documento POS (equivalente)</option><option value="electronica">Factura electrónica de venta</option></select></div>
      <div class="pv-dsel"><div><label>Lista de precio</label><select id="pvlista">${typeof optListas === "function" ? optListas("") : '<option value="">General</option>'}${puede("maestros") ? '<option value="__nueva">+ Crear o editar listas…</option>' : ""}</select></div><div><label>Numeración</label><select id="pvnum">${typeof optNums === "function" ? optNums("POS", "") : '<option value="">Principal · POS</option>'}${puede("maestros") ? '<option value="__nueva">+ Crear o editar numeraciones…</option>' : ""}</select></div></div>
      <div class="pv-cli"><label>Cliente</label><div class="pv-cli-f"><select id="pvcli">${optTerceros("cliente")}</select><button class="btn sec" id="pvnc" title="Nuevo cliente">${pic("persona")}</button></div></div>
      <div class="pv-items" id="pvitems"></div>
      <div class="pv-pie" id="pvpie"></div>
    </aside>
    <div class="pv-tabs" id="pvtabs"></div>
  </div>`, "pos");
  const filtra = () => { const q = PV.q.toLowerCase(); $$(".pv-card").forEach((b) => b.classList.toggle("oculto", !b.dataset.t.includes(q) || (PV.cat && b.dataset.c !== PV.cat))); };
  $("#pvq").oninput = (e) => { PV.q = e.target.value; filtra(); };
  $("#pvq").onkeydown = (e) => { if (e.key === "Enter") { const v = $$(".pv-card:not(.oculto)"); if (v.length === 1) v[0].click(); } };
  $$(".pv-chips button").forEach((b) => b.onclick = () => { PV.cat = b.dataset.c; $$(".pv-chips button").forEach((x) => x.classList.toggle("sel", x === b)); filtra(); });
  filtra();
  $$(".pv-card").forEach((b) => b.onclick = () => { const V = ventasPV()[PV.act], id = +b.dataset.p; const l = V.lineas.find((x) => x.id === id); if (l) l.c++; else V.lineas.push({ id, c: 1 }); dibujaPV(); });
  $("#pvfact").onchange = (e) => { ventasPV()[PV.act].fact = e.target.value; guardarPV(); };
  $("#pvcli").onchange = (e) => { ventasPV()[PV.act].cli = e.target.value; guardarPV(); };
  $("#pvlista").onchange = (e) => { if (e.target.value === "__nueva") { location.hash = "#/listas"; return; } ventasPV()[PV.act].lista = e.target.value; dibujaPV(); };
  $("#pvnum").onchange = (e) => { if (e.target.value === "__nueva") { location.hash = "#/numeraciones"; return; } const V = ventasPV()[PV.act]; V.num = e.target.value; V.numElegida = true; guardarPV(); };
  $("#pvmov").onclick = (ev) => { ev.preventDefault(); ventanaMovimiento(); };
  if ($("#pvnp")) $("#pvnp").onclick = () => nuevoProductoPV();
  $("#pvnc").onclick = () => nuevoClientePV();
  dibujaPV();
}

function totalesPV(V) {
  let sub = 0; const ivas = {};
  V.lineas.forEach((l) => { const p = S.m.productos.find((x) => x.id === l.id); if (!p) return; const b = Math.round(precioL(p, V.lista || "") * l.c); sub += b; if (p.iva) ivas[p.iva] = (ivas[p.iva] || 0) + Math.round(b * p.iva / 100); });
  const iva = Object.values(ivas).reduce((s, v) => s + v, 0);
  return { sub, ivas, iva, total: sub + iva, n: V.lineas.reduce((s, l) => s + l.c, 0) };
}
function dibujaPV() {
  const VS = ventasPV(), V = VS[PV.act];
  V.lineas = V.lineas.filter((l) => l.c > 0 && S.m.productos.some((p) => p.id === l.id));
  guardarPV();
  $("#pvfact").value = V.fact || "pos";
  if (V.cli) $("#pvcli").value = V.cli; else V.cli = $("#pvcli").value;
  if ($("#pvlista")) { if (V.lista && !$(`#pvlista option[value="${V.lista}"]`)) V.lista = ""; $("#pvlista").value = V.lista || ""; }
  if ($("#pvnum")) { if (!V.numElegida) V.num = typeof numPreferida === "function" ? String(numPreferida("POS") || "") : ""; if (V.num && !$(`#pvnum option[value="${V.num}"]`)) V.num = ""; $("#pvnum").value = V.num || ""; }
  $$(".pv-card").forEach((b) => { const p = S.m.productos.find((x) => x.id === +b.dataset.p); const e = b.querySelector(".pv-pr"); if (p && e) e.textContent = $m(precioIva(p, V.lista || "")); });
  const t = totalesPV(V);
  $("#pvitems").innerHTML = V.lineas.length ? V.lineas.map((l, i) => { const p = S.m.productos.find((x) => x.id === l.id);
    return `<div class="pv-it"><div class="pv-it-n"><b>${esc(p.nombre)}</b><small>${$m(precioIva(p, V.lista || ""))}${p.iva ? ` · IVA ${p.iva}%` : ""}</small></div>
      <div class="pv-qty"><button data-m="${i}" title="Quitar uno">−</button><input data-q="${i}" value="${l.c}" inputmode="decimal"><button data-s="${i}" title="Agregar uno">+</button></div>
      <div class="pv-it-v">${$m(precioIva(p, V.lista || "") * l.c)}<button class="x" data-x="${i}" title="Quitar">×</button></div></div>`; }).join("")
    : `<div class="pv-vacio">${pic("cesta")}<p>Aquí verá los productos que elija en su próxima venta</p></div>`;
  $("#pvpie").innerHTML = `${V.lineas.length ? `<div class="pv-tot"><div class="renglon"><span>Subtotal</span><span>${$m(t.sub)}</span></div>
      ${Object.entries(t.ivas).map(([k, v]) => `<div class="renglon"><span>IVA (${k}%)</span><span>${$m(v)}</span></div>`).join("")}</div>` : ""}
    <button class="pv-vender" id="pvvender" ${V.lineas.length ? "" : "disabled"}><span>Vender</span><span>${$m(t.total)}</span></button>
    <div class="pv-resumen"><b>${t.n.toLocaleString("es-CO")} producto${t.n === 1 ? "" : "s"}</b><a href="#" id="pvcancel">Cancelar</a></div>`;
  $$(".pv-card").forEach((b) => { const l = V.lineas.find((x) => x.id === +b.dataset.p), n = b.querySelector(".pv-n"); n.textContent = l ? l.c : ""; n.classList.toggle("oculto", !l); b.classList.toggle("en", !!l); });
  $$("#pvitems [data-m]").forEach((b) => b.onclick = () => { V.lineas[b.dataset.m].c--; dibujaPV(); });
  $$("#pvitems [data-s]").forEach((b) => b.onclick = () => { V.lineas[b.dataset.s].c++; dibujaPV(); });
  $$("#pvitems [data-x]").forEach((b) => b.onclick = () => { V.lineas.splice(b.dataset.x, 1); dibujaPV(); });
  $$("#pvitems [data-q]").forEach((x) => x.onchange = () => { V.lineas[x.dataset.q].c = Math.max(0, nm(x.value)); dibujaPV(); });
  $("#pvcancel").onclick = (ev) => { ev.preventDefault(); if (V.lineas.length && !confirm("¿Vaciar esta venta?")) return; VS[PV.act] = nuevaVentaPV(); dibujaPV(); };
  $("#pvvender").onclick = () => intenta(async () => { if (!V.lineas.length) throw new Error("Agregue productos"); ventanaPagoPV(V, t); });
  // pestañas de ventas abiertas
  $("#pvtabs").innerHTML = VS.map((v, i) => `<button class="pv-tab ${i === PV.act ? "sel" : ""}" data-t="${i}">${pic("cesta")}<span>${i === 0 ? "Venta principal" : "Venta " + (i + 1)}</span>${v.lineas.length ? `<small>${$m(totalesPV(v).total)}</small>` : ""}${VS.length > 1 ? `<span class="pv-tx" data-tx="${i}" title="Cerrar esta venta">×</span>` : ""}</button>`).join("")
    + `<button class="pv-tab mas" id="pvtnew" title="Abrir otra venta (otro cliente mientras tanto)">+</button>`;
  $$("#pvtabs [data-t]").forEach((b) => b.onclick = (ev) => {
    if (ev.target.dataset.tx !== undefined) { const i = +ev.target.dataset.tx; if (VS[i].lineas.length && !confirm("Esta venta tiene productos. ¿Cerrarla?")) return; VS.splice(i, 1); if (PV.act >= VS.length || PV.act > i) PV.act = Math.max(0, PV.act - 1); dibujaPV(); return; }
    PV.act = +b.dataset.t; dibujaPV(); });
  $("#pvtnew").onclick = () => { if (VS.length >= 8) return toast("Máximo 8 ventas abiertas", true); VS.push(nuevaVentaPV()); PV.act = VS.length - 1; dibujaPV(); };
}

function nuevoProductoPV() {
  modalPOS(`<h2 style="margin-top:0">Nuevo producto</h2><div id="fnp"><div class="campos">
    <div class="campo"><label>Código</label><input name="codigo"></div><div class="campo"><label>Nombre *</label><input name="nombre"></div>
    <div class="campo"><label>Precio de venta (antes de IVA)</label><input name="precio" inputmode="numeric"></div><div class="campo"><label>IVA %</label><select name="iva"><option>19</option><option>5</option><option>0</option></select></div>
    <div class="campo"><label>Categoría</label><input name="categoria" list="pvcatl" placeholder="Ej. Bebidas"><datalist id="pvcatl">${PV.cats.map((c) => `<option value="${esc(c)}">`).join("")}</datalist></div></div>
    ${campoImagen(null)}
    <p class="ayuda">Las existencias entran con las compras. ${(window.TALLER === "activos2") ? "" : "Para cargar inventario inicial use «Inventario»."}</p>
    <div class="acciones"><button class="btn" id="bgnp">Guardar</button><button class="btn gris" onclick="cerrarModal()">Cancelar</button></div></div>`, "560px");
  S.imgNueva = null; ligarCampoImagen(null);
  $("#bgnp").onclick = () => intenta(async () => { const d = form("#fnp"); const r = await api("productos", { body: d }); await subirImagenNueva(r.id);
    if (d.categoria) await api(`productos/${r.id}/categoria`, { method: "PUT", body: { categoria: d.categoria } });
    cerrarModal(); toast("Producto creado"); posFacturar(); });
}
function nuevoClientePV() {
  modalPOS(`<h2 style="margin-top:0">Nuevo cliente</h2><div id="fnc"><div class="campos">
    <div class="campo"><label>Nombre o razón social *</label><input name="nombre"></div><div class="campo"><label>Cédula o NIT *</label><input name="doc" inputmode="numeric"></div>
    <div class="campo"><label>Teléfono</label><input name="telefono"></div><div class="campo"><label>Correo</label><input name="correo"></div></div><input type="hidden" name="tipo" value="cliente">
    <div class="acciones"><button class="btn" id="bgnc">Guardar</button><button class="btn gris" onclick="cerrarModal()">Cancelar</button></div></div>`, "560px");
  $("#bgnc").onclick = () => intenta(async () => { const d = form("#fnc"); if (!d.doc.trim()) throw new Error("Escriba la cédula o NIT"); const r = await api("terceros", { body: d });
    await recargarMaestros(); ventasPV()[PV.act].cli = r.id; guardarPV(); cerrarModal(); toast("Cliente creado"); posFacturar(); });
}

// ------------------------------------------------------------------ ventana de pago
function opcionesRapidas(total) {
  const out = [total];
  [1000, 5000, 10000, 20000, 50000, 100000].forEach((m) => { const v = Math.ceil(total / m) * m; if (v > total && !out.includes(v)) out.push(v); });
  return out.slice(0, 4);
}
function ventanaPagoPV(V, t) {
  const cli = S.m.terceros.find((x) => x.id == V.cli), cf = esCF(V.cli);
  const P = { medio: null, bill: {}, filas: [{ medio: "efectivo", valor: "" }, { medio: "tarjeta_debito", valor: "" }], vend: S.estado.usuario.id, obs: "" };
  const docNom = V.fact === "electronica" ? "factura electrónica de venta" : "documento POS";
  const banSel = (id, sel) => `<select ${id}>${optBancos(sel)}</select>`;
  const pieVend = () => `<div class="pg-vend"><label>Vendedor</label><select id="pgvend">${PV.vendedores.map((u) => `<option value="${u.id}" ${u.id == P.vend ? "selected" : ""}>${esc(u.nombre)}</option>`).join("")}</select>
      <label style="margin-top:10px">Observaciones</label><textarea id="pgobs" rows="3" placeholder="Escriba su observación">${esc(P.obs)}</textarea></div>`;
  const guardaPie = () => { if ($("#pgvend")) P.vend = $("#pgvend").value; if ($("#pgobs")) P.obs = $("#pgobs").value; };
  const elegir = () => {
    P.medio = null;
    modalPOS(`<div class="pg"><h2>Pagar ${esc(docNom)}</h2><div class="pg-tot"><small>TOTAL</small>${$m(t.total)}</div>
      <div class="pg-met">${[["efectivo", "efectivo", "Efectivo"], ["tarjeta_credito", "tarjeta", "Tarjeta de crédito"], ["transferencia", "banco", "Transferencia"]].map(([m, k, n]) => `<button data-m="${m}">${pic(k)}<span>${n}</span></button>`).join("")}</div>
      <div class="pg-sep"><span>Otros métodos</span></div>
      <div class="pg-met">${[["tarjeta_debito", "tarjeta", "Tarjeta débito"], ["combinado", "combinado", "Combinado"], ["credito", "credito", "A crédito (cliente)"]].map(([m, k, n]) => `<button data-m="${m}" ${m === "credito" && cf ? 'disabled title="A consumidor final no se le vende a crédito"' : ""}>${pic(k)}<span>${n}</span></button>`).join("")}</div>
      ${cf ? '<p class="ayuda" style="text-align:center">Para vender a crédito, escoja un cliente identificado (no consumidor final).</p>' : ""}
      <div class="pg-acc"><button class="btn gris" onclick="cerrarModal()">Cancelar</button></div></div>`, "620px");
    $$(".pg-met button").forEach((b) => b.onclick = () => { if (!b.disabled) detalle(b.dataset.m); });
  };
  const detalle = (m) => {
    guardaPie(); P.medio = m;
    const cab = `<div class="pg-cab"><h2>Pagar ${esc(docNom)}</h2><a href="#" id="pgcambia">⇅ Cambiar método</a></div>
      <div class="pg-tot"><small>TOTAL · ${esc(medioN(m))}</small>${$m(t.total)}<div class="pg-por" id="pgpor"></div></div>`;
    let cuerpo = "";
    if (m === "efectivo") cuerpo = `<div class="pg-2"><div><label>Valor del pago en efectivo *</label><input id="pgval" inputmode="numeric" placeholder="0" autocomplete="off">
        <div class="pg-sep"><span>Opciones rápidas</span></div><div class="pg-rap">${opcionesRapidas(t.total).map((v) => `<button data-v="${v}">${$m(v)}</button>`).join("")}</div>
        <a href="#" id="pgverden" class="ayuda">🪙 Ver o tocar los billetes y monedas que le entregan</a></div>${pieVend()}</div>
      <div id="pgden" class="oculto"><div class="dinero">${DENOM.map(([k, v, tt]) => `<button class="${tt === "Billete" ? "billete" : "moneda"} d${v}${k === "b1000" ? " viejo" : ""}" data-k="${k}" title="${tt} de $ ${v.toLocaleString("es-CO")}">
        <span class="val">$ ${v.toLocaleString("es-CO")}</span><span class="tipo">${tt}</span><span class="cnt oculto"></span><span class="menos" data-r="${k}">−</span></button>`).join("")}</div></div>
      <div class="pago-res" id="pgres"></div>`;
    else if (m === "combinado") cuerpo = `<div class="pg-comb"><div class="pg-comb-h"><span>Método de pago *</span><span>Valor del pago *</span><span>Banco o caja *</span><span></span></div><div id="pgfilas"></div>
        <button class="btn sec peq" id="pgadd">+ Agregar método</button></div>${pieVend()}`;
    else if (m === "credito") cuerpo = `<div class="pg-2"><div><div class="aviso">La venta queda en cartera (cuenta 130505 Clientes) a nombre de <b>${esc(cli?.nombre || "")}</b>. Se cobra luego en «Registro de pagos» (recibo de caja).</div>
        <label>Plazo (días)</label><input id="pgplazo" value="30" inputmode="numeric" style="max-width:140px"></div>${pieVend()}</div>`;
    else cuerpo = `<div class="pg-2"><div><label>Valor del pago</label><input value="${$m(t.total)}" disabled>
        <label style="margin-top:10px">Llega a la cuenta *</label>${S.m.bancos.length ? banSel('id="pgbid"') : '<div class="aviso mal">La empresa no tiene cuenta bancaria. Créela en Bancos.</div>'}
        <label style="margin-top:10px">${m === "transferencia" ? "Referencia de la transferencia" : "Número de aprobación (voucher)"} (opcional)</label><input id="pgref"></div>${pieVend()}</div>`;
    modalPOS(`<div class="pg">${cab}${cuerpo}<div class="pg-acc"><button class="btn gris" onclick="cerrarModal()">Cancelar</button><button class="btn" id="pgok">Emitir</button></div></div>`, m === "efectivo" ? "860px" : "760px");
    $("#pgcambia").onclick = (ev) => { ev.preventDefault(); guardaPie(); elegir(); };
    if (m === "efectivo") ligarEfectivo();
    else if (m === "combinado") ligarCombinado();
    else { $("#pgpor").innerHTML = ""; }
    $("#pgok").onclick = () => intenta(emitir);
  };
  const ligarEfectivo = () => {
    const pinta = (desdeBill) => {
      const rec = sumaDen(P.bill);
      if (desdeBill) $("#pgval").value = rec ? rec.toLocaleString("es-CO") : "";
      $$("#pgden .dinero button").forEach((b) => { const n = P.bill[b.dataset.k] || 0; const c = b.querySelector(".cnt"); c.textContent = "× " + n; c.classList.toggle("oculto", !n); b.classList.toggle("con", !!n); });
      const dif = rec - t.total;
      $("#pgpor").innerHTML = `Total recibido ${$m(rec)} · ${dif >= 0 ? `<b style="color:var(--verde-o)">Cambio: ${$m(dif)}</b>` : `Por cobrar: <b style="color:var(--rojo)">${$m(-dif)}</b>`}`;
      if (dif > 0) { const [cd, r] = cambioDen(dif); $("#pgres").innerHTML = `<b>Entregue de cambio ${$m(dif)}:</b><br>${listaDen(cd)}${r ? `<br>Quedan $ ${r} sin moneda para devolver (redondeo a favor).` : ""}`; $("#pgres").classList.remove("oculto"); }
      else $("#pgres").classList.add("oculto");
      $("#pgok").disabled = rec < t.total;
    };
    const ponValor = (v) => { const [cd, r] = cambioDen(v); P.bill = cd; if (r) P.bill.m50 = (P.bill.m50 || 0) + 1; };
    $("#pgval").oninput = () => { ponValor(nm($("#pgval").value)); pinta(false); };
    $$(".pg-rap button").forEach((b) => b.onclick = () => { ponValor(+b.dataset.v); pinta(true); });
    $("#pgverden").onclick = (ev) => { ev.preventDefault(); $("#pgden").classList.toggle("oculto"); };
    $$("#pgden .dinero button").forEach((b) => b.onclick = (ev) => { const k = b.dataset.k;
      if (ev.target.dataset.r) { if (P.bill[k]) P.bill[k]--; if (!P.bill[k]) delete P.bill[k]; } else P.bill[k] = (P.bill[k] || 0) + 1; pinta(true); });
    pinta(true); setTimeout(() => $("#pgval").focus(), 50);
  };
  const ligarCombinado = () => {
    const opts = (sel) => [["efectivo", "Efectivo"], ["tarjeta_debito", "Débito"], ["tarjeta_credito", "Crédito (tarjeta)"], ["transferencia", "Transferencia"]].map(([k, n]) => `<option value="${k}" ${k === sel ? "selected" : ""}>${n}</option>`).join("");
    const filas = () => {
      $("#pgfilas").innerHTML = P.filas.map((f, i) => `<div class="pg-fila"><select data-fm="${i}">${opts(f.medio)}</select><input data-fv="${i}" inputmode="numeric" placeholder="0" value="${f.valor ? (+f.valor).toLocaleString("es-CO") : ""}">
        ${f.medio === "efectivo" ? '<select disabled><option>Caja general (efectivo)</option></select>' : S.m.bancos.length ? `<select data-fb="${i}">${optBancos(f.banco)}</select>` : '<span class="ayuda" style="color:var(--rojo)">Sin bancos</span>'}
        <button class="x" data-fx="${i}" title="Quitar" ${P.filas.length <= 2 ? "disabled" : ""}>×</button></div>`).join("");
      $$("[data-fm]").forEach((x) => x.onchange = () => { P.filas[x.dataset.fm].medio = x.value; filas(); });
      $$("[data-fv]").forEach((x) => x.oninput = () => { P.filas[x.dataset.fv].valor = Math.max(0, nm(x.value.replace("-", ""))); suma(); });
      $$("[data-fb]").forEach((x) => { P.filas[x.dataset.fb].banco = x.value; x.onchange = () => { P.filas[x.dataset.fb].banco = x.value; }; });
      $$("[data-fx]").forEach((x) => x.onclick = () => { P.filas.splice(x.dataset.fx, 1); filas(); });
      suma();
    };
    const suma = () => { const rec = P.filas.reduce((s, f) => s + (nm(f.valor) || 0), 0), dif = t.total - rec;
      $("#pgpor").innerHTML = `Total recibido ${$m(rec)} · ${dif === 0 ? '<b style="color:var(--verde-o)">Completo</b>' : dif > 0 ? `Por cobrar: <b style="color:var(--rojo)">${$m(dif)}</b>` : `<b style="color:var(--rojo)">Sobran ${$m(-dif)}</b>`}`;
      $("#pgok").disabled = dif !== 0; };
    $("#pgadd").onclick = () => { if (P.filas.length < 5) { P.filas.push({ medio: "transferencia", valor: "" }); filas(); } };
    filas();
  };
  const emitir = async () => {
    guardaPie();
    const m = P.medio, body = { tercero_id: V.cli, factura: V.fact, items: V.lineas.map((l) => { const p = S.m.productos.find((x) => x.id === l.id); return { producto_id: l.id, cantidad: l.c, precio: p ? precioL(p, V.lista || "") : undefined }; }), vendedor: P.vend, observaciones: P.obs, lista_id: V.lista || "", numeracion_id: V.num || "" };
    const factTxt = V.fact === "electronica" ? "Factura electrónica" : "Factura POS";
    let ref = `${factTxt} · ${medioN(m)}`;
    if (m === "efectivo") {
      const rec = sumaDen(P.bill); if (rec < t.total) throw new Error("El dinero recibido no alcanza");
      Object.assign(body, { forma: "contado", medio: "efectivo", billetes: P.bill, recibido: rec });
    } else if (m === "combinado") {
      const pagos = P.filas.filter((f) => nm(f.valor) > 0).map((f) => ({ medio: f.medio, valor: nm(f.valor), banco_id: f.medio === "efectivo" ? null : (f.banco || (S.m.bancos[0] || {}).id) }));
      if (pagos.length < 1) throw new Error("Escriba el valor de cada método");
      const cash = pagos.filter((p) => p.medio === "efectivo").reduce((s, p) => s + p.valor, 0);
      const [cd, r] = cambioDen(cash); if (r) cd.m50 = (cd.m50 || 0) + 1;
      Object.assign(body, { forma: "contado", pagos, billetes: cash ? cd : undefined, recibido: cash ? sumaDen(cd) : undefined });
      ref = `${factTxt} · Combinado (${pagos.map((p) => medioN(p.medio)).join(" + ")})`;
    } else if (m === "credito") Object.assign(body, { forma: "credito", plazo: nm($("#pgplazo").value) || 30 });
    else {
      if (!S.m.bancos.length) throw new Error("La empresa no tiene cuenta bancaria");
      Object.assign(body, { forma: "contado", medio: m, banco_id: $("#pgbid").value });
      if ($("#pgref").value.trim()) ref += " " + $("#pgref").value.trim();
    }
    body.referencia = ref;
    $("#pgok").disabled = true;
    let r;
    try { r = await api("documentos/POS", { body }); } finally { if ($("#pgok")) $("#pgok").disabled = false; }
    const dif = m === "efectivo" ? sumaDen(P.bill) - t.total : 0, [cd, rr] = cambioDen(Math.max(0, dif));
    const VS = ventasPV(); VS[PV.act] = nuevaVentaPV(); if (VS.length > 1) { VS.splice(PV.act, 1); PV.act = Math.max(0, PV.act - 1); } guardarPV();
    toast(`Venta ${r.numero} registrada`);
    modalPOS(`<div class="pg pg-ok"><div class="pg-check">✔</div><h2>Venta ${esc(r.numero)} registrada</h2><p>${esc(factTxt)} · ${esc(medioN(m))} · Total <b>${$m(t.total)}</b></p>
      ${dif > 0 ? `<div class="aviso"><b>Cambio: ${$m(dif)}</b><br>${listaDen(cd)}${rr ? `<br>Redondeo a favor: $ ${rr}` : ""}</div>` : ""}
      ${m === "credito" ? `<div class="aviso">Quedó a crédito a ${esc(cli?.nombre || "")}. Cóbrela en «Registro de pagos».</div>` : ""}
      <div class="acciones" style="justify-content:center"><button class="btn" id="pgnueva">Nueva venta</button><a class="btn sec" href="#/doc/${r.id}/imprimir" onclick="cerrarModal()">🖨 Imprimir tirilla</a><a class="btn gris" href="#/doc/${r.id}" onclick="cerrarModal()">Ver el documento</a>${r.asiento_pendiente ? `<a class="btn sec" href="#/doc/${r.id}" onclick="cerrarModal()">✍️ Elaborar el asiento</a>` : ""}</div>
      ${r.asiento_pendiente ? '<p class="ayuda">El asiento de esta venta queda pendiente: hágalo ahora o después en «Asientos pendientes».</p>' : ""}</div>`, "560px");
    $("#pgnueva").onclick = () => { cerrarModal(); posFacturar(); };
    posFacturarSilencioso();
  };
  elegir();
}
async function posFacturarSilencioso() { try { await recargarMaestros(); if ($("#pvitems")) { $$(".pv-card").forEach((b) => { const p = S.m.productos.find((x) => x.id === +b.dataset.p); if (p) { const i = b.querySelector(".pv-inv"); i.textContent = "Inv. " + (+p.stock).toLocaleString("es-CO"); i.classList.toggle("agotado", p.stock <= 0); } }); dibujaPV(); } } catch (e) {} }

// ------------------------------------------------------------------ ingresos y retiros de efectivo
function ventanaMovimiento(volver) {
  const T = PV.turno, movs = (T.resumen && T.resumen.movimientos) || [];
  modalPOS(`<h2 style="margin-top:0">Ingreso o retiro de efectivo</h2>
    <p class="ayuda">Dinero que entra o sale de la caja durante el turno y que no es una venta: por ejemplo, el administrador trae más monedas (ingreso) o se saca plata para pagar un domicilio o llevar al banco (retiro). No hace asiento contable: solo cambia lo que debe haber en la caja.${(window.TALLER === "activos2") ? "" : ""}</p>
    <div id="fmov"><div class="medios" style="grid-template-columns:1fr 1fr"><button data-t="ingreso" class="sel">⬇ Ingreso de efectivo</button><button data-t="retiro">⬆ Retiro de efectivo</button></div>
    <div class="campos"><div class="campo"><label>Valor *</label><input id="mvval" inputmode="numeric"></div><div class="campo"><label>Motivo *</label><input id="mvcon" placeholder="Ej. monedas para cambio"></div></div>
    <div class="acciones"><button class="btn" id="bmov">Guardar movimiento</button><button class="btn gris" onclick="cerrarModal()">Cerrar</button></div></div>
    ${movs.length ? `<h3>Movimientos de este turno</h3><div class="tabla-env"><table><tr><th>Hora</th><th>Tipo</th><th>Motivo</th><th class="n">Valor</th><th></th></tr>
      ${movs.map((x) => `<tr><td>${horaTxt(x.creado)}</td><td>${x.tipo === "ingreso" ? "Ingreso" : "Retiro"}</td><td>${esc(x.concepto)}</td><td class="n">${$m(x.tipo === "ingreso" ? x.valor : -x.valor)}</td><td><button class="x" data-bm="${x.id}" title="Borrar">×</button></td></tr>`).join("")}</table></div>` : ""}`, "620px");
  let tipo = "ingreso";
  $$("#fmov .medios button").forEach((b) => b.onclick = () => { tipo = b.dataset.t; $$("#fmov .medios button").forEach((x) => x.classList.toggle("sel", x === b)); });
  const fin = async (msg) => { await cargarTurno(); toast(msg); if (volver) volver(); else ventanaMovimiento(); };
  $("#bmov").onclick = () => intenta(async () => { await api("pos/turno/movimiento", { body: { tipo, valor: nm($("#mvval").value), concepto: $("#mvcon").value } }); await fin(tipo === "ingreso" ? "Ingreso registrado" : "Retiro registrado"); });
  $$("[data-bm]").forEach((b) => b.onclick = () => intenta(async () => { if (!confirm("¿Borrar este movimiento?")) return; await api("pos/turno/movimiento/" + b.dataset.bm, { method: "DELETE" }); await fin("Movimiento borrado"); }));
}

// ------------------------------------------------------------------ cierre de turno (con arqueo por billetes y monedas)
function filasResumen(R, base) {
  const f = (t, v, cls = "") => `<tr class="${cls}"><td>${t}</td><td class="n">${$m(v)}</td></tr>`;
  return `<table class="pv-res">${f("Base inicial", base)}${f("Ventas en efectivo", R.medios.efectivo || 0)}${f("Ventas por tarjeta de débito", R.medios.tarjeta_debito || 0)}
    ${f("Ventas por tarjeta de crédito", R.medios.tarjeta_credito || 0)}${f("Ventas por transferencias", R.medios.transferencia || 0)}
    ${R.ingresos ? f("Ingresos de efectivo", R.ingresos) : ""}${R.retiros ? f("Retiros de efectivo", -R.retiros, "rojo") : ""}
    ${f("Devolución de dinero", -(R.devoluciones || 0), "rojo")}${f("Total de movimientos", R.total_movimientos, "fuerte")}</table>
    ${R.medios.credito ? `<p class="ayuda">Además se vendieron ${$m(R.medios.credito)} a crédito (quedan en cartera, no entran a la caja).</p>` : ""}`;
}
function desgloseEsperado(R, base) {
  const f = (t, v) => v ? `<div class="renglon ind"><span>${t}</span><span>${$m(v)}</span></div>` : "";
  return `${f("Base inicial", base) || '<div class="renglon ind"><span>Base inicial</span><span>$ 0</span></div>'}${f("(+) Ventas en efectivo", R.efectivo)}${f("(+) Redondeo a favor (centavos que no se devolvieron)", R.redondeo)}
    ${f("(+) Ingresos de efectivo", R.ingresos)}${f("(−) Retiros de efectivo", -R.retiros)}${f("(−) Devoluciones pagadas en efectivo", -R.dev_efectivo)}`;
}
function tablaArqueo(R, conteo, editable) {
  const base = R.base_billetes || {}, hayConteo = Object.keys(conteo || {}).length > 0;
  return `<div class="tabla-env"><table class="arqueo"><tr><th>Denominación</th><th class="n">Base inicial</th><th class="n">Recibidos</th><th class="n">Dados de cambio</th><th class="n">Deben haber</th><th class="n">Contados</th><th class="n">Diferencia</th><th class="n">Valor contado</th></tr>
    ${DENOM.map(([k, v, t]) => { const e = (base[k] || 0) + (R.entra[k] || 0) - (R.sale[k] || 0), c = !editable && hayConteo ? ((conteo[k] || 0) || (e ? 0 : undefined)) : conteo[k];
      return `<tr data-k="${k}" data-v="${v}" data-e="${e}"><td>${t} de <b>$ ${v.toLocaleString("es-CO")}</b></td><td class="n">${base[k] || ""}</td><td class="n">${R.entra[k] || ""}</td><td class="n">${R.sale[k] || ""}</td><td class="n">${e || ""}</td>
      <td class="n">${editable ? `<input class="aqc" inputmode="numeric" placeholder="0" value="${c ?? ""}">` : (c ?? "")}</td><td class="n aqd"></td><td class="n aqv">${!editable && c ? $m(c * v) : ""}</td></tr>`; }).join("")}
    <tr class="total"><td>Total</td><td class="n">${$m(sumaDen(base))}</td><td class="n">${$m(sumaDen(R.entra))}</td><td class="n">${$m(sumaDen(R.sale))}</td><td class="n">${$m(sumaDen(base) + sumaDen(R.entra) - sumaDen(R.sale))}</td><td></td><td></td><td class="n" id="aqtc">${!editable ? $m(sumaDen(conteo)) : ""}</td></tr></table></div>`;
}
function pintaDifArqueo() {
  $$("table.arqueo tr[data-k]").forEach((tr) => { const i = tr.querySelector(".aqc"), raw = i ? i.value : null; if (raw === null) { const c = tr.children[5].textContent.trim(); if (c === "") return; const d = nm(c) - +tr.dataset.e; tr.querySelector(".aqd").innerHTML = d === 0 ? '<span style="color:var(--verde-o)">✔</span>' : `<b style="color:var(--rojo)">${d > 0 ? "+" : ""}${d}</b>`; return; }
    const c = nm(raw), d = c - +tr.dataset.e;
    tr.querySelector(".aqd").innerHTML = raw === "" ? "" : d === 0 ? '<span style="color:var(--verde-o)">✔</span>' : `<b style="color:var(--rojo)">${d > 0 ? "+" : ""}${d}</b>`;
    tr.querySelector(".aqv").textContent = raw === "" ? "" : $m(c * +tr.dataset.v); });
}

async function posCierre() {
  await cargarTurno();
  if (!PV.turno) { toast("No tiene un turno abierto", true); location.hash = "#/pos"; return; }
  const T = PV.turno, R = T.resumen, C = { modo: "total", conteo: {} };
  marcoPOS("Cerrar turno", `<div class="pv-cierre"><div class="entre"><div><h1>Cerrar turno</h1><p class="sub">Turno de ${esc(T.cajero)} · abierto el ${fechaTxt(T.abierto)} a las ${horaTxt(T.abierto)} · ventas con fecha ${esc(T.fecha)}</p></div>
      <div class="acciones"><a class="btn gris" href="#/pos">← Volver a facturar</a></div></div>
    <div class="pv-c2"><div class="tarjeta">
      <div class="pv-totv"><span>Total de ventas <span class="ayuda">(${R.n_ventas} venta${R.n_ventas === 1 ? "" : "s"})</span></span><b>${$m(R.total_ventas)}</b></div>
      ${filasResumen(R, T.base)}
      <div class="pv-esp"><span>Dinero esperado en caja</span><b>${$m(R.esperado)}</b></div>
      <details class="ayuda"><summary>¿Cómo se calcula?</summary>${desgloseEsperado(R, T.base)}<p>Solo el efectivo queda en la caja: las tarjetas y transferencias llegan al banco.</p></details>
      ${R.sin_detalle ? `<p class="ayuda">Hay ${$m(R.sin_detalle)} de ventas en efectivo sin detalle de billetes: cuentan en el total pero no en la tabla por denominación.</p>` : ""}
      <div class="acciones" style="justify-content:center"><button class="btn" id="cexp">⬇ Exportar</button><button class="btn" id="cmov">Nuevo movimiento</button></div>
    </div>
    <div class="tarjeta"><h3 style="margin-top:0">Dinero real en caja *</h3>
      <p class="ayuda">Cuente el efectivo que hay en la caja. Si es diferente de lo esperado, puede registrar un ingreso o retiro válido antes de cerrar y explicar la diferencia en observaciones.</p>
      <div class="medios" style="grid-template-columns:1fr 1fr"><button data-cm="total" class="sel">Escribir el total</button><button data-cm="den">Contar billetes y monedas (arqueo)</button></div>
      <div class="acciones ${(window.TALLER === "activos2") ? "oculto" : ""}" style="margin:4px 0 8px"><button class="btn" id="cvercaja" style="width:100%;justify-content:center">🗄️ Abrir mi caja para contar (billetes y monedas)</button></div>
      <input id="creal" inputmode="numeric" placeholder="0" style="font-size:22px;font-weight:700">
      <div class="pv-dif" id="cdif"></div>
      <div id="cresp" class="oculto" style="margin-top:8px"><label>¿Quién responde por el faltante?</label><select id="cresv"><option value="cajero">El cajero: se le cobra (cuenta por cobrar a trabajadores 136595)</option><option value="empresa">La empresa lo asume como gasto (519595)</option></select></div>
      <p id="csob" class="ayuda oculto" style="margin-top:8px">El sobrante se registra como ingreso diverso (sobrantes de caja 429581) mientras se aclara.</p>
      <p id="cajn" class="ayuda oculto">Al cerrar, el sistema crea el documento <b>AC (ajuste de arqueo)</b> con el asiento de la diferencia${S.estado.asientos_aprendiz === false ? "" : " (si su instructor activó los asientos del aprendiz, usted lo elabora)"}.</p>
      <label style="margin-top:10px">Observaciones</label><textarea id="cobs" rows="3" placeholder="Ej. faltan $ 2.000 porque se dio mal un cambio"></textarea>
      <div class="acciones" style="justify-content:flex-end"><a class="btn gris" href="#/pos">Cancelar</a><button class="btn" id="cguardar">Guardar y cerrar el turno</button></div>
    </div></div>
    <div id="cden" class="oculto"><h3>Arqueo: conteo de billetes y monedas</h3><p class="ayuda">«Deben haber» = base inicial + recibidos de los clientes − dados de cambio. Escriba cuántos de cada uno cuenta.${R.ingresos || R.retiros || R.dev_efectivo ? " Los ingresos, retiros y devoluciones no traen detalle de billetes: cuentan en el total esperado pero no en esta tabla." : ""}</p>
      ${tablaArqueo(R, {}, true)}</div>
    ${R.movimientos.length ? `<h3>Ingresos y retiros de efectivo</h3><div class="tabla-env"><table><tr><th>Hora</th><th>Tipo</th><th>Motivo</th><th class="n">Valor</th></tr>${R.movimientos.map((x) => `<tr><td>${horaTxt(x.creado)}</td><td>${x.tipo === "ingreso" ? "Ingreso" : "Retiro"}</td><td>${esc(x.concepto)}</td><td class="n">${$m(x.tipo === "ingreso" ? x.valor : -x.valor)}</td></tr>`).join("")}</table></div>` : ""}
    ${tablaVentasTurno(R)}</div>`, "pos/turnos");
  const calc = () => {
    let real = null;
    if (C.modo === "den") { C.conteo = {}; let alguno = false; $$("#cden .aqc").forEach((i) => { const k = i.closest("tr").dataset.k; if (i.value !== "") { alguno = true; const n = nm(i.value); if (n > 0) C.conteo[k] = n; } });
      real = alguno ? sumaDen(C.conteo) : null; $("#creal").value = real === null ? "" : real.toLocaleString("es-CO"); $("#aqtc").textContent = real === null ? "" : $m(real); pintaDifArqueo(); }
    else real = $("#creal").value.trim() === "" ? null : nm($("#creal").value);
    const d = real === null ? null : real - R.esperado;
    if ($("#cresp")) { $("#cresp").classList.toggle("oculto", !(d < 0)); $("#csob").classList.toggle("oculto", !(d > 0)); $("#cajn").classList.toggle("oculto", !d); }
    $("#cdif").innerHTML = d === null ? "" : d === 0 ? '<span class="ok">✔ La caja cuadra</span>' : `<span class="mal">${d > 0 ? "Sobrante" : "Faltante"}: ${$m(Math.abs(d))}</span>`;
    return real;
  };
  $$("[data-cm]").forEach((b) => b.onclick = () => { C.modo = b.dataset.cm; $$("[data-cm]").forEach((x) => x.classList.toggle("sel", x === b)); $("#cden").classList.toggle("oculto", C.modo !== "den"); $("#creal").disabled = C.modo === "den"; calc(); if (C.modo === "den") $("#cden").scrollIntoView({ behavior: "smooth", block: "start" }); });
  $("#creal").oninput = calc;
  $$("#cden .aqc").forEach((i) => i.oninput = calc);
  $("#cmov").onclick = () => ventanaMovimiento(() => { cerrarModal(); posCierre(); });
  const verCaja = () => intenta(async () => { const c = await api("pos/cajon"); modalPOS(`<h2 style="margin-top:0">🗄️ Mi caja</h2>${htmlCajon(c.cajon)}
    <p class="ayuda">Cuente cada billete y moneda y escríbalos en el cierre (o escriba el total). Puede abrir la caja las veces que quiera.</p>
    <div class="acciones" style="justify-content:flex-end"><button class="btn" onclick="cerrarModal()">Listo, ya conté</button></div>`, "780px"); });
  if ((window.TALLER !== "activos2")) { $("#cvercaja").onclick = verCaja; $$("[data-cm=den]").forEach((b) => b.addEventListener("click", verCaja)); }
  $("#cexp").onclick = () => exportarTurno(T, R);
  $("#cguardar").onclick = () => intenta(async () => {
    const real = calc();
    if (real === null) throw new Error("Escriba el dinero real que hay en la caja (o cuente los billetes y monedas)");
    const d = real - R.esperado;
    if (!confirm(`¿Cerrar el turno?\n\nEsperado: ${$m(R.esperado)}\nReal: ${$m(real)}\n${d === 0 ? "La caja cuadra." : (d > 0 ? "Sobrante: " : "Faltante: ") + $m(Math.abs(d))}\n\nDespués de cerrar ya no se pueden agregar ventas a este turno.`)) return;
    const r = await api("pos/turno/cerrar", { body: { real, conteo: C.modo === "den" ? C.conteo : undefined, observaciones: $("#cobs").value, responde: $("#cresv") ? $("#cresv").value : "cajero" } });
    PV.ventas = null; try { sessionStorage.removeItem(PV_K()); } catch (e) {}
    toast(r.ajuste ? `Turno cerrado. Se creó ${r.ajuste.numero} por el ${r.ajuste.tipo} de ${$m(r.ajuste.valor)}` : "Turno cerrado"); location.hash = "#/pos/turno/" + r.id;
  });
  calc();
}
function tablaVentasTurno(R) {
  if (!R.ventas.length && !R.devol.length) return "";
  return `<h3>Ventas del turno</h3><div class="tabla-env"><table><tr><th>Hora</th><th>Número</th><th>Cliente</th><th>Documento</th><th>Método</th><th>Vendedor</th><th class="n">Total</th></tr>
    ${R.ventas.map((s) => `<tr class="clic" onclick="location.hash='#/doc/${s.id}'"><td>${horaTxt(s.creado)}</td><td><b>${esc(s.numero)}</b></td><td>${esc(s.tercero || "")}</td><td>${s.factura === "electronica" ? "Electrónica" : "POS"}</td>
      <td>${s.pagos.length > 1 ? "Combinado: " + s.pagos.map(([m, v]) => `${esc(medioN(m))} ${$m(v)}`).join(" + ") : esc(medioN(s.medio))}</td><td>${esc(s.vendedor || "")}</td><td class="n">${$m(s.total)}</td></tr>`).join("")}
    ${R.devol.map((s) => `<tr class="clic" onclick="location.hash='#/doc/${s.id}'"><td>${horaTxt(s.creado)}</td><td><b>${esc(s.numero)}</b></td><td>${esc(s.tercero || "")}</td><td>Devolución</td><td>${esc(medioN(s.medio))}</td><td></td><td class="n" style="color:var(--rojo)">${$m(-s.total)}</td></tr>`).join("")}</table></div>`;
}
function exportarTurno(T, R) {
  const q = (x) => `"${String(x ?? "").replace(/"/g, '""')}"`, L = [];
  const fila = (...a) => L.push(a.map(q).join(";"));
  fila("Cierre de turno", S.estado.empresa?.nombre || ""); fila("Cajero", T.cajero); fila("Fecha de las ventas", T.fecha); fila("Abierto", T.abierto); fila("Cerrado", T.cerrado || "(abierto)");
  fila(""); fila("Concepto", "Valor");
  fila("Total de ventas", R.total_ventas); fila("Base inicial", T.base);
  [["efectivo", "Ventas en efectivo"], ["tarjeta_debito", "Ventas por tarjeta de débito"], ["tarjeta_credito", "Ventas por tarjeta de crédito"], ["transferencia", "Ventas por transferencias"], ["credito", "Ventas a crédito"]].forEach(([k, t]) => fila(t, R.medios[k] || 0));
  fila("Ingresos de efectivo", R.ingresos); fila("Retiros de efectivo", -R.retiros); fila("Devolución de dinero", -R.devoluciones); fila("Total de movimientos", R.total_movimientos);
  fila("Dinero esperado en caja", R.esperado);
  if (T.real !== null && T.real !== undefined) { fila("Dinero real en caja", T.real); fila("Diferencia", T.diferencia); }
  fila(""); fila("Hora", "Número", "Cliente", "Documento", "Método", "Vendedor", "Total");
  R.ventas.forEach((s) => fila(s.creado, s.numero, s.tercero, s.factura === "electronica" ? "Electrónica" : "POS", s.pagos.map(([m, v]) => medioN(m) + " " + v).join(" + "), s.vendedor || "", s.total));
  R.devol.forEach((s) => fila(s.creado, s.numero, s.tercero, "Devolución", medioN(s.medio), "", -s.total));
  if (R.movimientos.length) { fila(""); fila("Hora", "Movimiento", "Motivo", "Valor"); R.movimientos.forEach((x) => fila(x.creado, x.tipo, x.concepto, x.tipo === "ingreso" ? x.valor : -x.valor)); }
  const blob = new Blob(["﻿" + L.join("\r\n")], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `turno_${T.id}_${T.fecha}.csv`; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
}

// ------------------------------------------------------------------ informe de un turno (cerrado o abierto)
async function posTurnoVer(id) {
  const T = await api("pos/turnos/" + id), R = T.resumen, cerrado = T.estado === "cerrado";
  const d = T.diferencia;
  marcoPOS(`Turno ${T.id}`, `<div class="entre no-imp"><div><h1>${cerrado ? "Cierre de turno" : "Turno abierto"} N.° ${T.id}</h1><p class="sub">${esc(T.cajero)} · ventas con fecha ${esc(T.fecha)}</p></div>
      <div class="acciones"><a class="btn gris" href="#/pos/turnos">← Turnos</a>${cerrado ? "" : '<a class="btn" href="#/pos/cierre">Cerrar este turno</a>'}${selTam("ttam", tamDe("ARQ"))}<button class="btn sec" onclick="imprimir($('#ttam').value)">🖨 Imprimir</button><button class="btn sec" id="texp">⬇ Exportar</button></div></div>
    <div class="doc-imp pv-inf">${logoDoc()}<h3 style="margin-top:0">${esc(S.estado.empresa?.nombre || "")} · ${cerrado ? "Cierre de turno" : "Turno abierto"} N.° ${T.id}</h3>
      <div class="pv-meta"><div><label>Cajero</label>${esc(T.cajero)}</div><div><label>Fecha de las ventas</label>${esc(T.fecha)}</div><div><label>Apertura</label>${fechaTxt(T.abierto)} · ${horaTxt(T.abierto)}</div><div><label>Cierre</label>${cerrado ? `${fechaTxt(T.cerrado)} · ${horaTxt(T.cerrado)}` : "—"}</div></div>
      <div class="pv-c2"><div><div class="pv-totv"><span>Total de ventas <span class="ayuda">(${R.n_ventas})</span></span><b>${$m(R.total_ventas)}</b></div>${filasResumen(R, T.base)}</div>
        <div><div class="pv-esp"><span>Dinero esperado en caja</span><b>${$m(R.esperado)}</b></div>${desgloseEsperado(R, T.base)}
        ${cerrado ? `<div class="pv-esp" style="margin-top:10px"><span>Dinero real en caja</span><b>${$m(T.real)}</b></div>
          <div class="pv-dif">${d === 0 ? '<span class="ok">✔ La caja cuadró</span>' : `<span class="mal">${d > 0 ? "Sobrante" : "Faltante"}: ${$m(Math.abs(d))}</span>`}</div>
          ${R.ajuste ? `<p class="no-imp" style="margin:6px 0"><a class="btn sec peq" href="#/doc/${R.ajuste.id}">✍️ Ver el ajuste ${esc(R.ajuste.numero)} y su asiento</a></p><p class="ayuda">Ajuste contable: ${esc(R.ajuste.numero)} · ${R.ajuste.tipo} de ${$m(R.ajuste.valor)} · cuenta ${esc(R.ajuste.cuenta)} contra caja general 110505.</p>` : ""}` : ""}
        ${T.obs_apertura ? `<p class="ayuda"><b>Al abrir:</b> ${esc(T.obs_apertura)}</p>` : ""}${T.obs_cierre ? `<p class="ayuda"><b>Al cerrar:</b> ${esc(T.obs_cierre)}</p>` : ""}</div></div>
      ${Object.keys(T.conteo || {}).length || sumaDen(R.base_billetes) || sumaDen(R.entra) ? `<h3>Arqueo por billetes y monedas</h3>${tablaArqueo(R, T.conteo || {}, false)}` : ""}
      ${R.movimientos.length ? `<h3>Ingresos y retiros de efectivo</h3><div class="tabla-env"><table><tr><th>Hora</th><th>Tipo</th><th>Motivo</th><th class="n">Valor</th></tr>${R.movimientos.map((x) => `<tr><td>${horaTxt(x.creado)}</td><td>${x.tipo === "ingreso" ? "Ingreso" : "Retiro"}</td><td>${esc(x.concepto)}</td><td class="n">${$m(x.tipo === "ingreso" ? x.valor : -x.valor)}</td></tr>`).join("")}</table></div>` : ""}
      ${tablaVentasTurno(R)}
      ${cerrado ? '<div class="firmas"><div>Entrega (cajero)</div><div>Recibe (administrador)</div></div>' : ""}</div>`, "pos/turnos");
  pintaDifArqueo();
  $("#texp").onclick = () => exportarTurno(T, R);
}

async function posTurnos() {
  const [L] = await Promise.all([api("pos/turnos"), cargarTurno()]);
  marcoPOS("Turnos de caja", `<div class="entre"><div><h1>Turnos</h1><p class="sub">Apertura y cierre de caja de cada cajero. Toque un turno para ver su cierre, imprimirlo o exportarlo.</p></div>
      <div class="acciones">${PV.turno ? '<a class="btn" href="#/pos/cierre">Cerrar mi turno</a><a class="btn sec" href="#/pos">Ir a facturar</a>' : '<a class="btn" href="#/pos">Abrir turno</a>'}</div></div>
    ${L.length ? `<div class="tabla-env"><table><tr><th>N.°</th><th>Cajero</th><th>Fecha ventas</th><th>Apertura</th><th>Cierre</th><th class="n">Ventas</th><th class="n">Base</th><th class="n">Esperado</th><th class="n">Real</th><th class="n">Diferencia</th><th>Estado</th></tr>
      ${L.map((t) => `<tr class="clic" onclick="location.hash='#/pos/turno/${t.id}'"><td><b>${t.id}</b></td><td>${esc(t.cajero)}</td><td>${esc(t.fecha)}</td><td>${esc(t.abierto.slice(0, 10))} ${horaTxt(t.abierto)}</td><td>${t.cerrado ? esc(t.cerrado.slice(0, 10)) + " " + horaTxt(t.cerrado) : ""}</td>
        <td class="n">${$m(t.total_ventas)} <small class="ayuda">(${t.n_ventas})</small></td><td class="n">${$m(t.base)}</td><td class="n">${t.esperado != null ? $m(t.esperado) : ""}</td><td class="n">${t.real != null ? $m(t.real) : ""}</td>
        <td class="n">${t.estado === "cerrado" ? (t.diferencia === 0 ? '<span style="color:var(--verde-o)">✔ cuadra</span>' : `<b style="color:var(--rojo)">${t.diferencia > 0 ? "+" : ""}${$m(t.diferencia)}</b>`) : ""}</td>
        <td>${t.estado === "abierto" ? '<span class="etq v">Abierto</span>' : '<span class="etq">Cerrado</span>'}</td></tr>`).join("")}</table></div>`
      : '<div class="aviso">Todavía no hay turnos. Abra el primero desde «Facturar».</div>'}`, "pos/turnos");
}

async function posVentasTurno() {
  await cargarTurno();
  if (!PV.turno) return marcoPOS("Ventas del turno", '<h1>Ventas del turno</h1><div class="aviso">No tiene un turno abierto. <a href="#/pos">Abrir turno</a> · <a href="#/pos/turnos">Ver turnos anteriores</a></div>', "pos/ventas");
  const T = PV.turno, R = T.resumen;
  marcoPOS("Ventas del turno", `<div class="entre"><div><h1>Ventas del turno</h1><p class="sub">Turno abierto desde ${horaTxt(T.abierto)} · ${R.n_ventas} venta${R.n_ventas === 1 ? "" : "s"} por ${$m(R.total_ventas)}</p></div>
      <div class="acciones"><a class="btn sec" href="#/pos">Facturar</a><a class="btn" href="#/pos/cierre">Cerrar turno</a></div></div>
    <div class="cuadros">${[["efectivo", "Efectivo"], ["tarjeta_debito", "Tarjeta débito"], ["tarjeta_credito", "Tarjeta crédito"], ["transferencia", "Transferencias"], ["credito", "A crédito"]].map(([k, t]) => `<div class="cuadro"><div class="et">${t}</div><div class="val">${$m(R.medios[k] || 0)}</div></div>`).join("")}</div>
    ${tablaVentasTurno(R) || '<div class="aviso">Todavía no hay ventas en este turno.</div>'}`, "pos/ventas");
}

async function posConfig() {
  await Promise.all([recargarMaestros(), api("pos/categorias").then((c) => PV.cats = c)]);
  const rD = RUTAS.datos ? "datos" : "empresa", prods = S.m.productos.filter((p) => p.activo);
  marcoPOS("Configuraciones del POS", `<h1>Configuraciones del POS</h1>
    <div class="rejilla"><a class="tarjeta pv-cfg" href="#/${rD}/impresion"><b>🖨 Impresión y logo</b><span class="ayuda">Tamaño de la tirilla (80 mm, carta, media carta), logo y resolución del POS.</span></a>
      <a class="tarjeta pv-cfg" href="#/${rD}"><b>🏢 Datos de la empresa</b><span class="ayuda">Nombre, NIT, dirección: salen en la tirilla.</span></a>
      <a class="tarjeta pv-cfg" href="#/bancos"><b>🏦 Cuentas bancarias</b><span class="ayuda">A dónde llegan las tarjetas y transferencias.</span></a></div>
    <h2>Imágenes y categorías de los productos</h2><p class="ayuda">La imagen sale en la tarjeta del producto y las categorías salen como botones arriba de los productos en «Facturar» para encontrarlos rápido.</p>
    ${prods.length ? `<div class="tabla-env"><table><tr><th>Imagen</th><th>Código</th><th>Producto</th><th class="n">Precio con IVA</th><th>Categoría</th></tr>
      ${prods.map((p) => `<tr><td><span class="cfg-img">${imgProd(p, "inv-img")}${puede("maestros") ? `<label class="btn gris peq">${p.img ? "Cambiar" : "Subir"}<input type="file" accept="image/*" class="oculto" data-img="${p.id}"></label>${p.img ? `<button class="x" data-qimg="${p.id}" title="Quitar imagen">×</button>` : ""}` : ""}</span></td><td>${esc(p.codigo || "")}</td><td>${esc(p.nombre)}</td><td class="n">${$m(precioIva(p, ""))}</td><td>${puede("maestros") ? `<input data-cat="${p.id}" list="pvcatl2" value="${esc(p.categoria || "")}" placeholder="Sin categoría" style="max-width:220px">` : esc(p.categoria || "")}</td></tr>`).join("")}</table></div>
      <datalist id="pvcatl2">${PV.cats.map((c) => `<option value="${esc(c)}">`).join("")}</datalist>` : '<div class="aviso">No hay productos.</div>'}`, "pos/config");
  $$("[data-img]").forEach((i) => i.onchange = () => intenta(async () => { if (!i.files[0]) return; await subirImagen(i.dataset.img, i.files[0]); toast("Imagen guardada"); posConfig(); }));
  $$("[data-qimg]").forEach((b) => b.onclick = () => intenta(async () => { await quitarImagen(b.dataset.qimg); toast("Imagen quitada"); posConfig(); }));
  $$("[data-cat]").forEach((i) => i.onchange = () => intenta(async () => { await api(`productos/${i.dataset.cat}/categoria`, { method: "PUT", body: { categoria: i.value } }); toast("Categoría guardada"); }));
}

// ------------------------------------------------------------------ imágenes de los productos
const urlImg = (p) => p && p.img ? `api/productos/${p.id}/imagen?v=${p.img}` : "";
function imgProd(p, cls = "pv-img") {
  return p.img ? `<span class="${cls} con-foto"><img src="${urlImg(p)}" alt="" loading="lazy"></span>`
    : `<span class="${cls}" style="--h:${(p.id * 47) % 360}">${esc((p.nombre || "?").trim().slice(0, 1).toUpperCase())}</span>`;
}
// Achica la foto en el navegador (máx. 400 px, JPG) para que pese poco
function leerImagen(file) {
  return new Promise((ok, mal) => {
    if (!file) return mal(new Error("Escoja una imagen"));
    if (!/^image\//.test(file.type)) return mal(new Error("El archivo debe ser una imagen (JPG o PNG)"));
    const fr = new FileReader();
    fr.onerror = () => mal(new Error("No se pudo leer la imagen"));
    fr.onload = () => { const im = new Image(); im.onerror = () => mal(new Error("No se pudo abrir la imagen"));
      im.onload = () => { const k = Math.min(1, 400 / Math.max(im.width, im.height)); const c = document.createElement("canvas");
        c.width = Math.max(1, Math.round(im.width * k)); c.height = Math.max(1, Math.round(im.height * k));
        const x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height); x.drawImage(im, 0, 0, c.width, c.height);
        ok(c.toDataURL("image/jpeg", 0.82)); };
      im.src = fr.result; };
    fr.readAsDataURL(file);
  });
}
async function subirImagen(pid, file) { const d = await leerImagen(file); return api(`productos/${pid}/imagen`, { method: "PUT", body: { imagen: d } }); }
async function quitarImagen(pid) { return api(`productos/${pid}/imagen`, { method: "PUT", body: { imagen: "" } }); }
function campoImagen(p) {
  return `<div class="campo-img"><label>Imagen del producto</label><div class="ci-fila">${p && p.id ? imgProd(p, "ci-prev") : '<span class="ci-prev vacia">Sin imagen</span>'}
    <div><input type="file" accept="image/*" id="ciarch" class="oculto"><button type="button" class="btn sec peq" id="cisub">${p && p.img ? "Cambiar imagen" : "Subir imagen"}</button>
    ${p && p.img ? '<button type="button" class="btn gris peq" id="ciqui">Quitar</button>' : ""}<div class="ayuda">JPG o PNG. Sale en las tarjetas del POS.</div></div></div></div>`;
}
// Liga el campo: si el producto ya existe sube de una vez; si es nuevo, guarda la foto para subirla después de crear el producto
function ligarCampoImagen(p, alCambiar) {
  const a = $("#ciarch"); if (!a) return;
  $("#cisub").onclick = () => a.click();
  a.onchange = () => intenta(async () => {
    const f = a.files[0]; if (!f) return;
    if (p && p.id) { await subirImagen(p.id, f); toast("Imagen guardada"); if (alCambiar) alCambiar(); }
    else { S.imgNueva = await leerImagen(f); $(".ci-prev").outerHTML = `<span class="ci-prev con-foto"><img src="${S.imgNueva}" alt=""></span>`; $("#cisub").textContent = "Cambiar imagen"; }
  });
  if ($("#ciqui")) $("#ciqui").onclick = () => intenta(async () => { await quitarImagen(p.id); toast("Imagen quitada"); if (alCambiar) alCambiar(); });
}
async function subirImagenNueva(pid) { if (!S.imgNueva || !pid) return; const d = S.imgNueva; S.imgNueva = null; await api(`productos/${pid}/imagen`, { method: "PUT", body: { imagen: d } }); }

// Inventario › Productos: miniatura en la tabla y campo de imagen al crear o editar
(function () {
  const orig = RUTAS.productos;
  if (!orig) return;
  RUTAS.productos = async (p) => {
    const antes = new Set((S.m?.productos || []).map((x) => x.id)), pend = S.imgNueva;
    await orig(p);
    if (pend && S.m) { const n = S.m.productos.filter((x) => !antes.has(x.id)).sort((a, b) => b.id - a.id)[0]; if (n) { await intenta(() => subirImagenNueva(n.id)); return RUTAS.productos(p); } S.imgNueva = null; }
    const filas = $$("#vista table tr").slice(1);
    filas.forEach((tr, i) => { const pr = S.m.productos[i]; if (!pr || !tr.children[1]) return; tr.children[1].innerHTML = `<span class="inv-prod">${imgProd(pr, "inv-img")}<span>${esc(pr.nombre)}${pr.categoria ? `<small class="ayuda"> · ${esc(pr.categoria)}</small>` : ""}</span></span>`; });
    const inyecta = (pr) => setTimeout(() => { const g = $("#fp #bgp"); if (!g || $("#fp .campo-img")) return; S.imgNueva = null; g.insertAdjacentHTML("beforebegin", campoImagen(pr)); ligarCampoImagen(pr, () => { cerrarModal(); RUTAS.productos(); }); }, 0);
    if ($("#bnp")) $("#bnp").addEventListener("click", () => inyecta(null));
    $$("#vista [data-p]").forEach((b) => b.addEventListener("click", () => inyecta(S.m.productos.find((x) => x.id == b.dataset.p))));
  };
})();


// ------------------------------------------------------------------ caja virtual: los billetes y monedas que hay en el cajón
// (base de apertura + lo que pagan los clientes − las vueltas). Sirve para contar al cerrar el turno o en un arqueo.
function htmlCajon(caj) {
  caj = caj || {};
  const tot = sumaDen(caj);
  return `<p class="ayuda">Estos son los billetes y monedas que hay ahora en su caja. Cuéntelos como si fueran de verdad.</p>
    <div class="dinero pv-cajon">${DENOM.map(([k, v, t]) => `<button type="button" tabindex="-1" class="${t === "Billete" ? "billete" : "moneda"} d${v}${k === "b1000" ? " viejo" : ""}${caj[k] ? " con" : ""}" style="cursor:default;pointer-events:none${caj[k] ? "" : ";opacity:.35"}">
      <span class="val">$ ${v.toLocaleString("es-CO")}</span><span class="tipo">${t}</span><span class="cnt${caj[k] ? "" : " oculto"}">× ${caj[k] || 0}</span></button>`).join("")}</div>
    <div class="tabla-env" style="margin-top:10px"><table><tr><th>Billete o moneda</th><th class="n">Cantidad</th><th class="n">Valor</th></tr>
    ${DENOM.filter(([k]) => caj[k]).map(([k, v, t]) => `<tr><td>${t} de $ ${v.toLocaleString("es-CO")}</td><td class="n">${caj[k]}</td><td class="n">${$m(v * caj[k])}</td></tr>`).join("") || '<tr><td colspan="3" class="ayuda">La caja está vacía.</td></tr>'}
    <tr><td><b>Total en la caja</b></td><td></td><td class="n"><b>${$m(tot)}</b></td></tr></table></div>`;
}
async function posCajon() {
  const c = await api("pos/cajon");
  if (!c.turno) { toast("Primero abra el turno de caja", true); location.hash = "#/pos"; return; }
  marcoPOS("Caja", `<div class="entre"><div><h1>🗄️ Caja</h1><p class="sub">Turno del ${esc(c.turno.fecha)}, abierto a las ${horaTxt(c.turno.abierto)}. Como no hay dinero físico, aquí está el cajón: la base con que abrió, más los billetes que le dieron los clientes, menos las vueltas que entregó.</p></div>
    <div class="acciones"><button class="btn gris" id="cjact">↻ Actualizar</button><a class="btn" href="#/pos/cierre">Cerrar turno</a></div></div>
    <div class="tarjeta">${htmlCajon(c.cajon)}</div>`, "pos/cajon");
  $("#cjact").onclick = () => posCajon();
}

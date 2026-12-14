/* Taller Activos I · interfaz (JS sin dependencias) */
"use strict";

const S = { estado: null, m: null };   // m = maestros de la empresa actual

const $ = (s, r = document) => r.querySelector(s);

const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));

const esc = (x) => String(x ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const $m = (v) => { const n = Math.round(Number(v) || 0); return (n < 0 ? "-$ " : "$ ") + Math.abs(n).toLocaleString("es-CO"); };

const nm = (v) => { if (typeof v === "number") return v; let s = String(v || "").replace(/[$\s]/g, ""); if (s.includes(",") && s.includes(".")) s = s.replace(/\./g, "").replace(",", "."); else if (/,\d{1,2}$/.test(s)) s = s.replace(",", "."); else s = s.replace(/[.,](?=\d{3}(\D|$))/g, ""); return Number(s) || 0; };

const hoy = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };

const mesActual = () => hoy().slice(0, 7);

const mesAnterior = () => { const [y, m] = mesActual().split("-").map(Number); return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`; };

const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

const nomMes = (p) => p ? `${MESES[+p.slice(5, 7) - 1]} de ${p.slice(0, 4)}` : "";

const puede = (p) => (S.estado?.permisos || []).includes(p);

const esInstr = () => S.estado?.usuario?.role === "instructor";

async function api(url, opt = {}) {
  const o = { method: opt.method || (opt.body !== undefined ? "POST" : "GET"), headers: {} };
  if (opt.body !== undefined) { o.headers["Content-Type"] = "application/json"; o.body = JSON.stringify(opt.body); }
  const r = await fetch("api/" + url, o);
  let d = null;
  try { d = await r.json(); } catch (e) { /* vacío */ }
  if (r.status === 401 && !url.startsWith("login")) { S.estado = null; await iniciar(); throw new Error("Inicie sesión"); }
  if (!r.ok) throw new Error((d && d.error) || "Error " + r.status);
  if (d && d.asiento_pendiente && S.estado) {
    S.estado.pendientes = (S.estado.pendientes || 0) + (d.pendientes_ids || [1]).length;
    if (!url.startsWith("documentos/POS")) S.irAsiento = (d.pendientes_ids || [])[0] || null;
    setTimeout(() => toast("Documento guardado. Ahora elabore su asiento contable."), 700);
  }
  return d;
}

function toast(msg, mal) { const t = $("#toast"); t.textContent = msg; t.className = "toast" + (mal ? " mal" : ""); clearTimeout(t._t); t._t = setTimeout(() => t.classList.add("oculto"), mal ? 5000 : 2600); }

function modal(html) { $("#modal-cuerpo").innerHTML = html; const c = $("#modal .modal-caja"); if (c) { c.style.maxWidth = ""; c.classList.remove("caja-pos"); } $("#modal").classList.remove("oculto"); }

function cerrarModal() { $("#modal").classList.add("oculto"); }

async function intenta(fn) { try { return await fn(); } catch (e) { toast(e.message, true); } }

function form(sel) { const o = {}; $$(`${sel} [name]`).forEach((i) => { o[i.name] = i.type === "checkbox" ? i.checked : i.value; }); return o; }

const ICON = {
  inicio: '<path d="M3 11l9-8 9 8v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  pos: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M7 20h10M12 16v4"/>',
  ventas: '<path d="M4 4h16v16H4z"/><path d="M8 9h8M8 13h8M8 17h5"/>',
  compras: '<path d="M6 6h15l-2 9H7L5 3H2"/><circle cx="9" cy="20" r="1.5"/><circle cx="18" cy="20" r="1.5"/>',
  cobros: '<path d="M12 3v18M17 7H9.5a3 3 0 0 0 0 6h5a3 3 0 0 1 0 6H6"/>',
  pagos: '<rect x="2" y="6" width="20" height="13" rx="2"/><path d="M2 10h20M6 15h4"/>',
  traslados: '<path d="M4 8h14l-4-4M20 16H6l4 4"/>',
  terceros: '<circle cx="9" cy="8" r="3.5"/><path d="M2 20c0-3.5 3-6 7-6s7 2.5 7 6M17 11a3 3 0 1 0 0-6M22 20c0-3-2-5-5-5.5"/>',
  productos: '<path d="M21 8l-9-5-9 5 9 5 9-5z"/><path d="M3 8v8l9 5 9-5V8"/>',
  bancos: '<path d="M3 10l9-6 9 6M5 10v8M9 10v8M15 10v8M19 10v8M3 20h18"/>',
  extracto: '<path d="M6 2h9l5 5v15H6z"/><path d="M14 2v6h6M9 13h8M9 17h8"/>',
  conc: '<path d="M9 11l3 3 8-8"/><path d="M20 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9"/>',
  activo: '<rect x="2" y="9" width="13" height="8" rx="1"/><path d="M15 12h4l3 3v2h-7M6 20a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM18 20a2 2 0 1 0 0-4 2 2 0 0 0 0 4z"/>',
  dep: '<path d="M3 3v18h18"/><path d="M7 7l4 4 3-3 6 6"/>',
  kardex: '<path d="M4 4h16v16H4zM4 9h16M9 9v11M15 9v11"/>',
  devol: '<path d="M9 14L4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/>',
  ajuste: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>',
  estados: '<path d="M3 3v18h18"/><rect x="7" y="12" width="3" height="6"/><rect x="12" y="8" width="3" height="10"/><rect x="17" y="5" width="3" height="13"/>',
  contab: '<path d="M4 19V5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2zm0 0a2 2 0 0 0 2 2h13"/>',
  usuarios: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.5-7 8-7s8 3 8 7"/>',
  empresa: '<path d="M3 21h18M5 21V7l7-4 7 4v14M9 9h1M14 9h1M9 13h1M14 13h1M9 17h1M14 17h1"/>',
  salir: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>',
  config: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  llave: '<circle cx="7.5" cy="15.5" r="4.5"/><path d="M10.7 12.3L21 2M16 7l3 3M18 5l2 2"/>',
};

const ic = (k) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICON[k] || ""}</svg>`;

// ------------------------------------------------------------------ arranque
async function iniciar() {
  S.estado = await (await fetch("api/estado")).json();
  if (!S.estado.usuario) return pantallaLogin();
  if (S.estado.empresa) { try { S.m = await api("maestros"); } catch (e) { S.m = null; } } else S.m = null;
  ruta();
}

window.addEventListener("hashchange", async () => { cerrarModal(); if (!S.estado?.usuario) return; if (esInstr() && S.estado.empresa) { try { const n = await (await fetch("api/estado")).json(); if (n.usuario) S.estado = n; } catch (e) {} } ruta(); });

$("#modal").addEventListener("click", (e) => { if (e.target.id === "modal") cerrarModal(); });

function pantallaLogin() {
  const nuevo = S.estado.necesita_instructor;
  $("#app").innerHTML = `<div class="login"><div class="marca"><div class="logo">${S.estado?.taller === "activos2" ? "A2" : "A1"}</div><div>Taller ${esc(S.estado?.nombre_taller || "Activos I")}<small>Sistema contable de práctica</small></div></div>
  <div class="tarjeta" id="flogin">
    ${nuevo ? `<h3 style="margin-top:0">Crear la cuenta del instructor</h3><p class="ayuda">Es la primera vez que se abre el taller. Esta cuenta podrá crear empresas y usuarios.</p>
      <div class="campo"><label>Nombre</label><input name="nombre" autocomplete="name"></div><br>` : ""}
    <div class="campo"><label>Usuario</label><input name="username" autocomplete="username" autocapitalize="none"></div><br>
    <div class="campo"><label>Clave</label><input name="password" type="password" autocomplete="${nuevo ? "new-password" : "current-password"}"></div><br>
    <button class="btn" style="width:100%;justify-content:center" id="bentrar">${nuevo ? "Crear y entrar" : "Entrar"}</button>
    <p class="ayuda" style="text-align:center;margin-bottom:0">${nuevo ? "" : "Si ya tiene usuario (también el del Taller de Costos), entre con su misma clave. ¿Olvidó la clave? El instructor puede ponerle una nueva."}</p>
  </div>
  ${nuevo ? "" : `<div class="tarjeta" style="text-align:center"><b>¿Es aprendiz y entra por primera vez?</b><p class="ayuda">Necesita el código de 6 letras de la empresa de su Grupo Colaborativo. Se lo da el instructor.</p>
    <button class="btn sec" style="width:100%;justify-content:center" id="bcrear">Crear mi usuario</button></div>`}</div>`;
  const ir = () => intenta(async () => { await api(nuevo ? "instalar" : "login", { body: form("#flogin") }); await iniciar(); });
  $("#bentrar").onclick = ir;
  $$("#flogin input").forEach((i) => i.addEventListener("keydown", (e) => e.key === "Enter" && ir()));
  if (!nuevo) $("#bcrear").onclick = pantallaRegistro;
}

function pantallaRegistro() {
  $("#app").innerHTML = `<div class="login"><div class="marca"><div class="logo">${S.estado?.taller === "activos2" ? "A2" : "A1"}</div><div>Taller ${esc(S.estado?.nombre_taller || "Activos I")}<small>Crear mi usuario</small></div></div>
  <div class="tarjeta" id="freg">
    <div class="campo"><label>Código de la empresa (6 letras)</label><input name="codigo" autocapitalize="characters" maxlength="8" placeholder="Ej. K7PQ2M" style="text-transform:uppercase;letter-spacing:2px"></div><br>
    <div class="campo"><label>Nombre completo</label><input name="nombre" autocomplete="name"></div><br>
    <div class="campo"><label>Usuario (para entrar, sin espacios)</label><input name="username" autocomplete="username" autocapitalize="none" placeholder="ej. ana.perez"></div><br>
    <div class="campo"><label>Clave (4 caracteres o más)</label><input name="password" type="password" autocomplete="new-password"></div><br>
    <div class="campo"><label>Repita la clave</label><input name="password2" type="password" autocomplete="new-password"></div><br>
    <button class="btn" style="width:100%;justify-content:center" id="breg">Crear usuario y entrar</button>
    <p class="ayuda" style="text-align:center;margin-bottom:0"><a href="#" id="bvolver">← Ya tengo usuario</a></p>
  </div></div>`;
  const ir = () => intenta(async () => { const r = await api("registro", { body: form("#freg") }); location.hash = "#/"; await iniciar(); toast(`Bienvenido a ${r.empresa}`); });
  $("#breg").onclick = ir;
  $$("#freg input").forEach((i) => i.addEventListener("keydown", (e) => e.key === "Enter" && ir()));
  $("#bvolver").onclick = (ev) => { ev.preventDefault(); pantallaLogin(); };
}

// ------------------------------------------------------------------ menú lateral (estilo sistema contable, con desplegables)
const PRONTO = {
  recurrentes: ["Facturas recurrentes", "Facturas que se repiten cada mes al mismo cliente (arriendos, mensualidades). El sistema las genera solas en la fecha indicada."],
  notas_debito: ["Notas débito", "Aumentan el valor de una factura ya emitida (intereses de mora, fletes cobrados después, errores a favor de la empresa)."],
  cotizaciones: ["Cotizaciones", "Propuesta de precios que se le envía al cliente antes de vender. No mueve inventario ni contabilidad; si el cliente acepta, se convierte en factura."],
  remisiones: ["Remisiones", "Documento que acompaña la mercancía entregada al cliente antes de facturarla. Saca la mercancía del inventario pero todavía no es venta."],
  dev_ventas: ["Devoluciones en ventas", "Nota crédito: el cliente devuelve mercancía o se le hace un descuento después de facturar."],
  ordenes_compra: ["Órdenes de compra", "Pedido formal que la empresa le hace al proveedor. No mueve contabilidad hasta que llega la factura de compra."],
  notas_debito_c: ["Notas débito", "El proveedor aumenta el valor de una factura que ya nos había cobrado."],
  dev_compras: ["Devoluciones en compras", "Nota crédito de compra: devolvemos mercancía al proveedor."],
  doc_soporte: ["Documento soporte", "Soporte de compras a personas no obligadas a facturar (por ejemplo, un campesino o un trabajador independiente)."],
  estados: ["Estados financieros", "Estado de situación financiera y estado de resultados con los saldos de la contabilidad."],
};

const NAV_K = "nav_" + location.pathname.replace(/[^a-z0-9]/gi, "");

function navAbiertos() {
  if (!S.navAb) { try { S.navAb = JSON.parse(localStorage.getItem(NAV_K) || "{}") || {}; } catch (e) { S.navAb = {}; } }
  return S.navAb;
}

function menu() {
  const e = S.estado.empresa, it = [], A2 = !!RUTAS.activos, rDatos = RUTAS.datos ? "datos" : "empresa";
  const ab = navAbiertos();
  const a = (h, k, t, x = "") => `<a href="#/${h}" data-h="${h}">${k ? ic(k) : ""}<span class="nt">${t}</span>${x}</a>`;
  const sub = (h, t) => `<a href="#/${h}" data-h="${h}" class="nsub-a"><span class="nt">${t}</span></a>`;
  const pronto = (k) => `<a href="#/pronto/${k}" data-h="pronto/${k}" class="nsub-a pronto" title="Todavía no está en el taller"><span class="nt">${PRONTO[k][0]}</span><span class="etq-pronto">Pronto</span></a>`;
  const grupo = (id, k, t, items) => { items = items.filter(Boolean); if (!items.length) return "";
    return `<div class="ngrp" data-g="${id}"><button type="button" class="ncab">${ic(k)}<span class="nt">${t}</span><svg class="chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 9l6 6 6-6"/></svg></button><div class="nsub">${items.join("")}</div></div>`; };
  if (e) {
    it.push(`<div class="nemp" title="Empresa">${esc(e.nombre)}</div>`);
    it.push(a("", "inicio", "Inicio"));
    if (puede("pos")) it.push(a("pos", "pos", "Punto de venta (POS)"));
    it.push(`<div class="nsep"></div>`);
    it.push(grupo("ingresos", "ventas", "Ingresos", [
      puede("ventas") && sub("ventas", "Facturas de venta"),
      puede("ventas") && pronto("recurrentes"),
      puede("cobros") && sub("cobros", "Pagos recibidos"),
      puede("ventas") && (A2 ? sub("devoluciones/ventas", "Devoluciones en ventas") : pronto("dev_ventas")),
      puede("ventas") && pronto("notas_debito"),
      puede("ventas") && pronto("cotizaciones"),
      puede("ventas") && pronto("remisiones"),
    ]));
    it.push(grupo("gastos", "compras", "Gastos", [
      puede("pagos") && sub("pagos", "Pagos realizados"),
      puede("compras") && sub("compras", "Facturas de compra"),
      puede("compras") && (A2 ? sub("devoluciones/compras", "Devoluciones en compras") : pronto("dev_compras")),
      puede("compras") && pronto("notas_debito_c"),
      puede("compras") && pronto("doc_soporte"),
      puede("compras") && pronto("ordenes_compra"),
    ]));
    it.push(a("terceros", "terceros", "Contactos"));
    it.push(grupo("inventario", "productos", "Inventario", [
      sub("items", "Ítems de venta"),
      sub("inventario", "Valor de inventario"),
      puede("inventario") && sub("ajustes_inv", "Ajustes de inventario"),
      puede("inventario") && sub("ajustes", "Toma física y deterioro"),
      sub("gestion_items", "Gestión de ítems"),
      sub("listas", "Listas de precios"),
      sub("bodegas", "Bodegas"),
      sub("categorias", "Categorías"),
    ]));
    if (A2) it.push(grupo("activos", "activo", "Activos fijos", [
      sub("activos", "Activos e intangibles"),
      sub("depreciacion", "Depreciación del mes"),
    ]));
    it.push(grupo("bancos", "bancos", "Bancos", [
      sub("bancos", "Cuentas bancarias"),
      puede("traslados") && sub("traslados", "Consignaciones y traslados"),
      RUTAS.extractos && sub("extractos", "Extractos bancarios"),
      RUTAS.conciliacion && puede("conciliacion") && sub("conciliacion", "Conciliación bancaria"),
    ]));
    it.push(grupo("contabilidad", "contab", "Contabilidad", [
      sub("contabilidad/comprobante", "Comprobantes contables"),
      RUTAS.datos && sub("contabilidad/saldos", "Saldos iniciales"),
      sub("contabilidad/puc", "Catálogo de cuentas (PUC)"),
    ]));
    it.push(grupo("reportes", "estados", "Reportes", [
      sub("reportes", "Todos los reportes"),
      sub("reportes/c/ventas", "Ventas"),
      sub("reportes/c/administrativos", "Administrativos"),
      sub("reportes/c/financieros", "Financieros"),
      sub("reportes/c/contables", "Contables"),
      sub("reportes/c/fiscales", "Fiscales"),
      sub("reportes/c/trabajar", "Para trabajar"),
      sub("reportes/c/favoritos", "★ Favoritos"),
      A2 && sub("estados", "Estados financieros (resumen)"),
    ]));
    it.push(grupo("config", "config", "Configuración", [
      sub(rDatos, "Datos de la empresa"),
      sub(rDatos + "/impresion", "Impresión y logo"),
      puede("usuarios") && sub("usuarios", "Usuarios de la empresa"),
    ]));
  }
  // ---- Aula Contable: todo lo de aprender y practicar
  const aula = [];
  if (verPend()) aula.push(a("pendientes", "contab", "Asientos pendientes", badgePend()));
  if (e || esInstr()) aula.push(a("ejercicios", "conc", e ? "Ejercicios y prácticas" : "Ejercicios"));
  if (e && puede("pos")) aula.push(a("arqueo", "cobros", "Arqueo de caja"));
  if (e && !esInstr() && S.estado.taller_guiado) { aula.push(`<a href="conciliacion/taller">${ic("conc")}<span class="nt">Taller guiado de conciliación</span></a>`); aula.push(`<a href="conciliacion/">${ic("extracto")}<span class="nt">Conciliación libre</span></a>`); }
  if (esInstr()) aula.push(grupo("instructor", "usuarios", "Instructor" + (S.estado.ficha ? ` <small>· ${esc(S.estado.ficha.nombre)}</small>` : ""), [
    sub("empresas", "Empresas, fichas y ajustes"),
    sub("revision", "Revisión de aprendices (toda la ficha)"),
    sub("arqueo_instr", "🪙 Arqueo sorpresa de caja"),
    RUTAS.conciliacion && `<a href="conciliacion/instructor" class="nsub-a"><span class="nt">Taller guiado · aprendices</span></a>`,
  ]));
  if (aula.length) it.push(`<div class="naula ngrp" data-g="aula"><button type="button" class="ncab naula-t"><span class="nt">🎓 Aula Contable</span>${badgePend()}<svg class="chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 9l6 6 6-6"/></svg></button><div class="nsub">${aula.join("")}</div></div>`);
  // ---- la cuenta (clave, cambiar de empresa, salir) está en el menú de perfil, arriba a la derecha
  if (!e && !esInstr()) it.push(a("unirme", "traslados", "Entrar a mi empresa"));
  return it.join("");
}

function navActivo() {
  const h = location.hash.replace(/^#\/?/, "");
  let mejor = null, largo = -1;
  $$(".nav a[data-h]").forEach((x) => { const d = x.dataset.h; const ok = d === "" ? h === "" : h === d || h.startsWith(d + "/");
    if (ok && d.length > largo) { mejor = x; largo = d.length; } });
  $$(".nav a.act").forEach((x) => x.classList.toggle("act", false));
  if (mejor) { mejor.classList.add("act"); let g = mejor.closest(".ngrp"); while (g) { g.classList.add("abierto", "tiene-act"); g = g.parentElement.closest(".ngrp"); } }
  $$(".nav .ncab").forEach((b) => b.onclick = () => { const g = b.parentElement, id = g.dataset.g, ab = navAbiertos();
    const abrir = !g.classList.contains("abierto");
    if (abrir) $$(".nav .ngrp.abierto").forEach((o) => { if (!o.contains(g) && !g.contains(o)) o.classList.toggle("abierto", false); });
    g.classList.toggle("abierto", abrir); });
}

// ------------------------------------------------------------------ barra superior: ficha (salón) y menú de perfil
function fichaSel() {
  const F = S.estado.fichas;
  if (!esInstr() || !F || !F.length) return "";
  const act = S.estado.ficha?.id;
  return `<label class="fichatop" title="Cambiar de ficha (salón)"><span>Ficha</span><select id="selfichatop">${F.map((f) => `<option value="${f.id}" ${f.id === act ? "selected" : ""}>${esc(f.nombre)}</option>`).join("")}</select></label>`;
}

function perfilBtn() {
  const u = S.estado.usuario, e = S.estado.empresa, nom = u.nombre || u.username;
  const ini = nom.split(/\s+/).filter(Boolean).slice(0, 2).map((x) => x[0].toUpperCase()).join("");
  const rol = u.role === "instructor" ? "Instructor" : (u.cargo || "aprendiz");
  const it = [];
  if (esInstr()) it.push(`<a href="#/empresas">${ic("empresa")}Empresas, fichas y ajustes</a>`);
  else it.push(`<a href="#/unirme">${ic("traslados")}${e ? "Cambiar de empresa" : "Entrar a mi empresa"}</a>`);
  if (e && RUTAS.datos) it.push(`<a href="#/datos">${ic("config")}Datos de la empresa</a>`);
  if (e && !RUTAS.datos) it.push(`<a href="#/empresa">${ic("config")}Datos de la empresa</a>`);
  it.push(`<a href="#/clave">${ic("llave")}Cambiar mi clave</a>`);
  it.push(`<a href="#" id="bsalir" class="salir">${ic("salir")}Salir</a>`);
  return `<button type="button" class="perfil-btn" id="bperfil" title="Mi perfil"><span class="avatar">${esc(ini || "?")}</span><span class="pnom">${esc(nom)}<small>${esc(rol)}</small></span><svg class="chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 9l6 6 6-6"/></svg></button>
    <div class="perfil-panel" id="pperfil"><div class="pcab"><span class="avatar grande">${esc(ini || "?")}</span><div><b>${esc(nom)}</b><small>@${esc(u.username)} · ${esc(rol)}</small>${e ? `<small>${esc(e.nombre)}</small>` : ""}${esInstr() && S.estado.ficha ? `<small>${esc(S.estado.ficha.nombre)}</small>` : ""}</div></div>${it.join("")}</div>`;
}

function ligarPerfil() {
  const b = $("#bperfil"), p = $("#pperfil");
  if (!b) return;
  b.onclick = (ev) => { ev.stopPropagation(); p.classList.toggle("abierto"); };
  $$("#pperfil a").forEach((x) => x.addEventListener("click", () => p.classList.remove("abierto")));
}

document.addEventListener("click", (ev) => { const p = $("#pperfil"); if (p && !p.contains(ev.target)) p.classList.remove("abierto"); });

document.addEventListener("change", (ev) => {
  if (ev.target.id === "selfichatop") intenta(async () => { await api(`instructor/fichas/${ev.target.value}/entrar`, { body: {} }); location.hash = "#/empresas"; await iniciar(); toast("Ahora está en: " + ev.target.selectedOptions[0].text); });
});


function marco(titulo, html) {
  aplicarMarca();
  if (!S.estado?.usuario) return;
  if (S.irAsiento && !location.hash.startsWith("#/doc/")) { const id = S.irAsiento; S.irAsiento = null; setTimeout(() => { location.hash = "#/doc/" + id; }, 0); }
  html = avisoPendientes() + html;
  const u = S.estado.usuario, e = S.estado.empresa;
  $("#app").innerHTML = `<div class="shell"><aside class="lateral" id="lat"><div class="marca"><div class="logo">${S.estado?.taller === "activos2" ? "A2" : "A1"}</div><div>${esc(S.estado?.nombre_taller || "Activos I")}<small>Sistema contable de práctica</small></div></div>
    <nav class="nav">${menu()}</nav></aside>
    <div class="principal"><div class="barra"><button class="menu-btn" onclick="$('#lat').classList.toggle('abierto')" aria-label="Menú">☰</button>
    <div class="titulo">${esc(titulo)}</div>${e ? `<span class="chip">${esc(e.nombre)}</span>` : ""}${libroSel()}
    ${fichaSel()}${perfilBtn()}</div>
    ${bandaCorreccion()}<main class="contenido" id="vista">${S.estado.practica ? `<div class="aviso" style="border-color:var(--ambar);display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between">
      <span>🧪 Está en la <b>práctica «${esc(S.estado.practica.titulo)}»</b>${S.estado.practica.viendo ? `, viendo la práctica de <b>${esc(S.estado.practica.viendo)}</b> (escoja otro aprendiz arriba)` : ""}. ${S.estado.practica.viendo ? "" : S.estado.practica.es_base ? "Lo que usted deje aquí de <b>bancos, clientes, proveedores, productos y saldos iniciales</b> es el punto de partida de la práctica de cada aprendiz (los movimientos no se copian)." : S.estado.practica.con_base ? "Ya trae los datos del ejercicio (bancos, clientes, proveedores, productos y saldos iniciales): registre los movimientos como en el sistema real." : "Cree aquí sus cuentas bancarias, clientes, productos y saldos iniciales y registre los movimientos."} No cambia nada de su taller principal.</span>
      <span style="display:flex;gap:6px"><a class="btn sec peq" href="#/ejercicios/${S.estado.practica.id}">Revisar mi avance</a>${S.estado.practica.viendo ? "" : '<button class="btn gris peq" id="bprei">Empezar de nuevo</button>'}<button class="btn peq" id="bpsal">Salir de la práctica</button></span></div>` : ""}${html}</main></div></div>`;
  if (S.estado.practica) {
    $("#bpsal").onclick = () => intenta(async () => { await api("practica/salir", { body: {} }); location.hash = "#/ejercicios"; await iniciar(); toast("Volvió al taller general"); });
    if ($("#bprei")) $("#bprei").onclick = () => { if (confirm("¿Borrar todo lo que registró en esta práctica y empezar otra vez desde el principio? Su taller principal no se toca.")) intenta(async () => { await api("practica/reiniciar", { body: {} }); location.hash = "#/"; await iniciar(); toast("Práctica reiniciada"); }); };
  }
  const r = (location.hash.replace(/^#\/?/, "").split("/")[0]) || "";
  navActivo(); ligarPerfil();
  $("#bsalir").onclick = (ev) => { ev.preventDefault(); intenta(async () => { await api("logout", { body: {} }); S.estado = null; history.replaceState(null, "", location.pathname); await iniciar(); }); };
  $$(".nav a").forEach((x) => x.addEventListener("click", () => $("#lat").classList.remove("abierto")));
}

function libroSel() {
  const L = S.estado.libro;
  if (!L) return "";
  if (S.estado.practica && !L.libros) return `<span class="chip" style="background:var(--ambar-c);color:#7a5410" title="Está en la práctica. Para volver al taller general use «Salir de la práctica».">🧪 Práctica «${esc(S.estado.practica.titulo)}»</span>`;
  if (S.estado.practica) return `<select id="sellibro" class="chip" style="width:auto;max-width:320px;background:var(--ambar-c);color:#7a5410" title="Práctica «${esc(S.estado.practica.titulo)}»: escoja de quién ver la práctica (no se sale de la práctica)">${L.libros.map((x) => `<option value="${x.clave}" ${x.id && x.id === L.actual ? "selected" : ""}>🧪 ${esc(x.nombre)}${x.id ? "" : " (no ha entrado)"}</option>`).join("")}</select>`;
  if (!L.libros) return `<span class="chip" title="Cada integrante trabaja en sus propios libros de la empresa">${S.estado.practica ? "🧪 Práctica" : "Mis libros"}</span>`;
  return `<select id="sellibro" class="chip" style="width:auto;max-width:300px" title="Qué libros está viendo">${L.libros.map((x) => `<option value="${x.clave}" ${x.id && x.id === L.actual ? "selected" : ""}>${esc(x.nombre)}${x.id || x.clave === "plantilla" ? "" : " (sin abrir)"}</option>`).join("")}</select>`;
}

document.addEventListener("change", (ev) => {
  if (ev.target.id === "sellibro") intenta(async () => { await api("instructor/libro", { body: { libro: ev.target.value } }); await iniciar(); toast("Ahora ve: " + ev.target.selectedOptions[0].text); });
});

const RUTAS = {};

async function ruta() {
  const partes = location.hash.replace(/^#\/?/, "").split("/");
  let r = partes[0] || "";
  if (!S.estado.empresa && esInstr() && !["empresas", "clave", "ejercicios", "revision", "arqueo_instr"].includes(r)) r = "empresas";
  if (!S.estado.empresa && !esInstr() && !["unirme", "clave"].includes(r)) r = "unirme";
  const fn = RUTAS[r] || RUTAS[""];
  try { await fn(partes.slice(1)); } catch (e) { marco("Error", `<div class="aviso mal">${esc(e.message)}</div>`); }
  window.scrollTo(0, 0);
  if (partes[1] === "impresion" && $("#fimp")) $("#fimp").scrollIntoView({ block: "start" });
}

async function recargarMaestros() { S.m = await api("maestros"); }

// ------------------------------------------------------------------ utilidades de formulario
const optTerceros = (tipo, sel) => S.m.terceros.filter((t) => !tipo || t.tipo === tipo || t.tipo === "ambos").map((t) => `<option value="${t.id}" ${t.id == sel ? "selected" : ""}>${esc(t.nombre)}${t.doc ? " · " + esc(t.doc) : ""}</option>`).join("");

const optBancos = (sel) => S.m.bancos.map((b) => `<option value="${b.id}" ${b.id == sel ? "selected" : ""}>${esc(b.nombre)} ${esc(b.numero || "")}</option>`).join("");

const optCuentas = (filtro, sel) => S.m.cuentas.filter((c) => !filtro || filtro.test(c.codigo)).map((c) => `<option value="${c.codigo}" ${c.codigo === sel ? "selected" : ""}>${c.codigo} ${esc(c.nombre)}</option>`).join("") + (typeof optPuc === "function" ? optPuc(filtro, sel) : "");

const nomCuenta = (c) => (S.m.cuentas.find((x) => x.codigo === c) || {}).nombre || (typeof nomPucLibro === "function" ? nomPucLibro(c) : "");

function selectorMedio(prefijo, conCredito, medioDef = "efectivo") {
  return `<div class="campos">
    ${conCredito ? `<div class="campo"><label>Forma de pago</label><select name="forma" id="${prefijo}forma"><option value="contado">De contado</option><option value="credito">A crédito</option></select></div>` : ""}
    <div class="campo" id="${prefijo}medio_c"><label>Medio</label><select name="medio" id="${prefijo}medio">
      <option value="efectivo" ${medioDef === "efectivo" ? "selected" : ""}>Efectivo (caja general)</option>
      <option value="banco" ${medioDef === "banco" ? "selected" : ""}>Banco (transferencia o consignación)</option>
      <option value="caja_menor">Caja menor</option></select></div>
    <div class="campo" id="${prefijo}banco_c"><label>Cuenta bancaria</label><select name="banco_id">${optBancos()}</select></div></div>`;
}

function ligarMedio(prefijo) {
  const f = $(`#${prefijo}forma`), m = $(`#${prefijo}medio`);
  const upd = () => { const cred = f && f.value === "credito"; $(`#${prefijo}medio_c`).classList.toggle("oculto", cred); $(`#${prefijo}banco_c`).classList.toggle("oculto", cred || m.value !== "banco"); };
  if (f) f.onchange = upd; m.onchange = upd; upd();
}

const etqDoc = (d) => d.estado === "anulado" ? '<span class="etq r">Anulado</span>' : d.forma === "credito" ? (d.pendiente > 0 ? `<span class="etq a">Debe ${$m(d.pendiente)}</span>` : '<span class="etq v">Pagada</span>') : '<span class="etq">Contado</span>';

// ------------------------------------------------------------------ instructor: empresas
RUTAS.empresas = async () => {
  const F = await api("instructor/fichas");
  const lista = await api("instructor/empresas");
  const fa = F.fichas.find((f) => f.id === F.actual) || F.fichas[0];
  marco("Empresas del taller", `<div class="tarjeta" style="display:flex;flex-wrap:wrap;gap:10px;align-items:center">
      <b>Ficha:</b><select id="selficha" style="width:auto;min-width:200px">${F.fichas.map((f) => `<option value="${f.id}" ${f.id === F.actual ? "selected" : ""}>${esc(f.nombre)} (${f.empresas} empresa${f.empresas === 1 ? "" : "s"}, ${f.aprendices} aprendi${f.aprendices === 1 ? "z" : "ces"})</option>`).join("")}</select>
      <button class="btn gris peq" id="bfren">Cambiar nombre</button><button class="btn sec peq" id="bfnueva">+ Nueva ficha</button>${F.fichas.length > 1 && !fa.empresas ? '<button class="btn rojo peq" id="bfbor">Borrar esta ficha</button>' : ""}
      <span class="ayuda" style="flex-basis:100%">Cada ficha tiene sus propias empresas, aprendices y ejercicios; no se mezclan. Los aprendices llegan a su ficha con el código de su empresa.</span></div>
    ${tarjetaModoAsientos()}${tarjetaMarcaAgua()}<div class="entre"><div><h1>Empresas</h1><p class="sub">Cree una empresa por cada Grupo Colaborativo. Lo que usted deja en ella (bancos, saldos iniciales, terceros, productos) es la plantilla: cada aprendiz recibe su propia copia y registra todo en sus propios libros, sin duplicar los de sus compañeros.</p></div>
    <div class="acciones"><button class="btn" id="bnueva">+ Nueva empresa</button><button class="btn sec" id="bej">Crear empresa de ejemplo</button>
    <a class="btn gris" href="api/instructor/respaldo">Descargar respaldo</a></div></div>
    ${lista.length ? `<div class="rejilla">${lista.map((e) => `<div class="tarjeta">
      <div class="entre"><h3 style="margin:0">${esc(e.nombre)}</h3>${e.activa ? '<span class="etq v">Activa</span>' : '<span class="etq r">Cerrada</span>'}</div>
      <p class="ayuda">NIT ${esc(e.nit || "—")} · ${e.usuarios} usuario(s) · ${e.documentos} documento(s)</p>
      <div class="renglon"><span>Código para los aprendices</span><span><b class="num" style="letter-spacing:2px">${esc(e.codigo || "—")}</b> <button class="btn gris peq" data-cod="${e.id}" title="Cambia el código; el anterior deja de servir">Nuevo código</button></span></div>
      ${e.bancos.map((b) => `<div class="renglon"><span>${esc(b.nombre)}</span><span>${$m(b.saldo)}</span></div>`).join("")}
      ${e.conciliaciones.length ? `<p class="ayuda" style="margin-bottom:4px">Conciliaciones:</p>${e.conciliaciones.map((c) => `<div class="renglon"><span>${esc(c.banco)} · ${nomMes(c.periodo)}</span><span>${c.estado === "cerrada" ? '<span class="etq v">Cerrada</span>' : `<span class="etq a">${esc(c.diferencia)}</span>`}</span></div>`).join("")}` : '<p class="ayuda">Sin conciliaciones todavía.</p>'}
      <div class="acciones"><button class="btn peq" data-entrar="${e.id}">Entrar</button><button class="btn gris peq" data-editar="${e.id}">Editar</button></div></div>`).join("")}</div>`
    : '<div class="tarjeta"><p>Todavía no hay empresas. Cree la primera o pruebe con la empresa de ejemplo, que trae un mes de movimientos y su extracto listo para conciliar.</p></div>'}
    <div class="tarjeta"><h3 style="margin-top:0">Aprendices y su empresa</h3><p class="ayuda">Cada aprendiz crea su usuario con «Crear mi usuario» y el código de su empresa. Aquí puede asignarlo o pasarlo a otra empresa. Lo que registró antes se queda en la empresa anterior.</p><div id="tapr">Cargando…</div></div>`);
  $("#bnueva").onclick = formEmpresa;
  $("#selficha").onchange = (ev) => intenta(async () => { await api(`instructor/fichas/${ev.target.value}/entrar`, { body: {} }); location.hash = "#/empresas"; await iniciar(); });
  $("#bfnueva").onclick = () => { const n = prompt("Nombre o número de la nueva ficha (por ejemplo: Ficha 2873456 · Contabilidad):"); if (n) intenta(async () => { await api("instructor/fichas", { body: { nombre: n } }); toast("Ficha creada"); location.hash = "#/empresas"; await iniciar(); }); };
  $("#bfren").onclick = () => { const n = prompt("Nuevo nombre de la ficha:", fa.nombre); if (n) intenta(async () => { await api("instructor/fichas/" + fa.id, { method: "PUT", body: { nombre: n } }); location.hash = "#/empresas"; await iniciar(); }); };
  if ($("#bfbor")) $("#bfbor").onclick = () => { if (confirm(`¿Borrar la ficha ${fa.nombre}? No tiene empresas.`)) intenta(async () => { await api("instructor/fichas/" + fa.id, { method: "DELETE" }); location.hash = "#/empresas"; await iniciar(); }); };
  $$("[data-cod]").forEach((b) => b.onclick = () => { if (confirm("¿Cambiar el código? El código anterior deja de servir para crear usuarios.")) intenta(async () => { await api(`instructor/empresas/${b.dataset.cod}/codigo`, { body: {} }); toast("Código nuevo"); RUTAS.empresas(); }); });
  const apr = await api("instructor/usuarios");
  const opE = (sel) => `<option value="">— Sin empresa —</option>` + lista.map((e) => `<option value="${e.id}" ${e.id == sel ? "selected" : ""}>${esc(e.nombre)}</option>`).join("");
  $("#tapr").innerHTML = apr.length ? `<div class="tabla-env"><table><tr><th>Aprendiz</th><th>Usuario</th><th>Último ingreso</th><th>Empresa</th><th></th></tr>
    ${apr.map((u) => `<tr><td>${esc(u.nombre)}${u.activo ? "" : ' <span class="etq r">Inactivo</span>'}</td><td><code>${esc(u.username)}</code></td><td class="ayuda">${esc(u.ultimo || "nunca")}</td>
    <td><select data-mover="${u.id}" style="width:auto">${opE(u.empresa_id)}</select></td><td>${u.empresa_id && u.activo ? `<button class="btn peq" data-como="${u.id}">✏️ Entrar como este aprendiz</button>` : ""}</td></tr>`).join("")}</table></div>` : '<p class="ayuda">Todavía no hay aprendices.</p>';
  $$("[data-mover]").forEach((sl) => sl.onchange = () => intenta(async () => { await api(`instructor/usuarios/${sl.dataset.mover}/empresa`, { body: { empresa_id: sl.value ? +sl.value : null } }); toast("Aprendiz actualizado"); RUTAS.empresas(); }));
  $("#bej").onclick = () => intenta(async () => { await api("instructor/ejemplo", { body: {} }); toast("Empresa de ejemplo creada"); location.hash = "#/"; await iniciar(); });
  $$("[data-entrar]").forEach((b) => b.onclick = () => intenta(async () => { await api("instructor/entrar/" + b.dataset.entrar, { body: {} }); location.hash = "#/"; await iniciar(); }));
  $$("[data-editar]").forEach((b) => b.onclick = () => formEmpresa(lista.find((e) => e.id == b.dataset.editar)));
};

function formEmpresa(e) {
  const ed = e && e.id;
  modal(`<h2 style="margin-top:0">${ed ? "Editar empresa" : "Nueva empresa"}</h2><div id="femp">
    <div class="campos"><div class="campo"><label>Nombre o razón social</label><input name="nombre" value="${esc(e?.nombre)}"></div>
    <div class="campo"><label>NIT</label><input name="nit" value="${esc(e?.nit)}"></div>
    <div class="campo"><label>Ciudad</label><input name="ciudad" value="${esc(e?.ciudad)}"></div>
    <div class="campo"><label>Dirección</label><input name="direccion" value="${esc(e?.direccion)}"></div>
    <div class="campo"><label>Teléfono</label><input name="telefono" value="${esc(e?.telefono)}"></div>
    <div class="campo"><label>Actividad</label><input name="actividad" value="${esc(e?.actividad)}" placeholder="Comercio de…"></div>
    <div class="campo"><label>Fórmula de costo del inventario</label><select name="metodo_inv"><option value="promedio">Promedio ponderado</option><option value="peps" ${e?.metodo_inv === "peps" ? "selected" : ""}>PEPS (primeras en entrar, primeras en salir)</option></select></div></div>
    <p class="ayuda" style="margin-top:-4px">La fórmula de costo se aplica igual todo el tiempo (uniformidad, 10.7): cuando ya hay movimientos de inventario no se puede cambiar.</p>
    ${ed ? `<label style="display:flex;gap:8px;align-items:center;color:var(--texto)"><input type="checkbox" name="activa" style="width:auto" ${e.activa ? "checked" : ""}> Empresa activa (si la cierra, sus aprendices no pueden entrar)</label>`
    : `<h3>Saldos iniciales</h3><div class="campos"><div class="campo"><label>Fecha de inicio</label><input type="date" name="fecha_inicio" value="${mesActual()}-01"></div>
      <div class="campo"><label>Efectivo en caja</label><input name="saldo_caja" inputmode="numeric" placeholder="0"></div>
      <div class="campo"><label>Banco</label><input name="banco_nombre" value="Bancolombia"></div>
      <div class="campo"><label>Número de cuenta</label><input name="banco_numero" placeholder="000-000000-00"></div>
      <div class="campo"><label>Saldo en el banco</label><input name="banco_saldo" inputmode="numeric" placeholder="0"></div></div>
      <p class="ayuda">Los saldos iniciales quedan como aporte de los socios (310505). El inventario inicial se registra al crear cada producto.</p>
      <label style="display:flex;gap:8px;align-items:center;color:var(--texto)"><input type="checkbox" name="cargar_caso" style="width:auto" checked> Cargar los terceros y los productos del caso El Progreso (con su inventario inicial)</label>`}
    <div class="acciones"><button class="btn" id="bgem">Guardar</button>${ed ? '<button class="btn rojo" id="bborrar" style="margin-left:auto">Borrar empresa</button>' : ""}</div></div>`);
  $("#bgem").onclick = () => intenta(async () => {
    const d = form("#femp");
    if (ed) { d.activa = d.activa ? 1 : 0; await api("instructor/empresas/" + e.id, { method: "PUT", body: d }); }
    else { ["saldo_caja", "banco_saldo"].forEach((k) => d[k] = nm(d[k])); await api("instructor/empresas", { body: d }); }
    cerrarModal(); toast("Empresa guardada");
    if (ed) RUTAS.empresas(); else { location.hash = "#/usuarios"; await iniciar(); }
  });
  if (ed) $("#bborrar").onclick = () => {
    const c = prompt(`Esto borra la empresa y todos sus movimientos y usuarios. Para confirmar escriba el nombre: ${e.nombre}`);
    if (c) intenta(async () => { await api("instructor/empresas/" + e.id, { method: "DELETE", body: { confirmar: c } }); cerrarModal(); toast("Empresa borrada"); await iniciar(); });
  };
}

// ------------------------------------------------------------------ inicio de la empresa
// ------------------------------------------------------------------ Inicio: resumen del negocio
const RN_COL = ["#2a78d6", "#eb6834", "#1baf7a", "#eda100", "#e87ba4"];

const RN_PER = [["mes", "Mes actual"], ["mes_ant", "Mes anterior"], ["30d", "Últimos 30 días"], ["trim", "Este trimestre"], ["anio", "Este año"], ["otro", "Otro periodo…"]];

const RN_GRAF = [["flujo", "Flujo de transacciones"], ["productos", "Productos más vendidos"], ["clientes", "Mejores clientes"]];

const rnLS = (k, v) => { try { if (v === undefined) return JSON.parse(localStorage.getItem("rn_" + k) || "null"); localStorage.setItem("rn_" + k, JSON.stringify(v)); } catch (e) { return null; } };

function rnRango(p) {
  const h = hoy(), y = +h.slice(0, 4), m = +h.slice(5, 7), f = (yy, mm, dd) => `${yy}-${String(mm).padStart(2, "0")}-${String(dd).padStart(2, "0")}`;
  const ult = (yy, mm) => new Date(yy, mm, 0).getDate();
  if (p === "mes_ant") { const yy = m === 1 ? y - 1 : y, mm = m === 1 ? 12 : m - 1; return [f(yy, mm, 1), f(yy, mm, ult(yy, mm))]; }
  if (p === "30d") { const d = new Date(h + "T12:00:00"); d.setDate(d.getDate() - 29); return [d.toISOString().slice(0, 10), h]; }
  if (p === "trim") return [f(y, Math.floor((m - 1) / 3) * 3 + 1, 1), h];
  if (p === "anio") return [f(y, 1, 1), h];
  if (p === "otro" && S.rnOtro) return S.rnOtro;
  return [f(y, m, 1), h];
}

const rnCorto = (v) => { const a = Math.abs(v); return a >= 1e6 ? "$" + (v / 1e6).toLocaleString("es-CO", { maximumFractionDigits: 1 }) + " M" : a >= 1e3 ? "$" + Math.round(v / 1e3).toLocaleString("es-CO") + " K" : "$" + Math.round(v).toLocaleString("es-CO"); };

const rnFecha = (s) => { const [y, m, d] = s.split("-"); return d ? `${+d} ${MESES[+m - 1].slice(0, 3).toLowerCase()}` : `${MESES[+m - 1].slice(0, 3)} ${y}`; };

function rnEjeDias(desde, hasta) {
  const out = [], d = new Date(desde + "T12:00:00"), fin = new Date(hasta + "T12:00:00");
  const porMes = (fin - d) / 864e5 > 62;
  while (d <= fin) { const k = d.toISOString().slice(0, porMes ? 7 : 10); if (out[out.length - 1] !== k) out.push(k); d.setDate(d.getDate() + 1); }
  return out;
}

const rnSumaPor = (obj, k) => Object.entries(obj || {}).reduce((s, [f, v]) => s + (f.startsWith(k) ? v : 0), 0);
// gráfica de líneas o barras en SVG, con línea guía y globo al pasar el mouse
function rnGrafica(cont, etiquetas, series, tipo = "linea") {
  const W = Math.max(300, cont.clientWidth), H = 260, ml = 58, mr = 30, mt = 12, mb = 30, iw = W - ml - mr, ih = H - mt - mb;
  const max = Math.max(0, ...series.flatMap((s) => s.v)) || 100000, paso = Math.pow(10, Math.floor(Math.log10(max))), tope = Math.ceil(max / paso) * paso;
  const n = etiquetas.length, x = (i) => ml + (n === 1 ? iw / 2 : tipo === "barras" ? (i + 0.5) * iw / n : i * iw / (n - 1)), y = (v) => mt + ih - v / tope * ih;
  let g = "";
  for (let k = 0; k <= 4; k++) { const v = tope * k / 4; g += `<line x1="${ml}" x2="${W - mr}" y1="${y(v)}" y2="${y(v)}" stroke="#e7e5e0" stroke-width="1"/><text x="${ml - 8}" y="${y(v) + 4}" text-anchor="end" font-size="11" fill="#6b6a65">${rnCorto(v)}</text>`; }
  const cada = Math.ceil(n / Math.max(2, Math.floor(iw / 62)));
  etiquetas.forEach((e, i) => { if (i % cada === 0 || (i === n - 1 && (n - 1) % cada >= cada / 2)) g += `<text x="${x(i)}" y="${H - 8}" text-anchor="middle" font-size="11" fill="#6b6a65">${rnFecha(e)}</text>`; });
  series.forEach((s, si) => {
    if (tipo === "barras") { const bw = Math.max(2, Math.min(18, iw / n / series.length - 2)); s.v.forEach((v, i) => { if (!v) return; const bx = x(i) - series.length * (bw + 2) / 2 + si * (bw + 2), by = y(v); g += `<path d="M${bx},${y(0)}V${by + 3}q0,-3 3,-3h${bw - 6}q3,0 3,3V${y(0)}z" fill="${s.c}"/>`; }); }
    else { g += `<polyline points="${s.v.map((v, i) => `${x(i)},${y(v)}`).join(" ")}" fill="none" stroke="${s.c}" stroke-width="2" ${s.dash ? 'stroke-dasharray="5 4"' : ""} stroke-linejoin="round" stroke-linecap="round"/>`; if (n <= 40) s.v.forEach((v, i) => { g += `<circle cx="${x(i)}" cy="${y(v)}" r="2.5" fill="${s.c}"/>`; }); }
  });
  cont.innerHTML = `<div class="rn-graf"><svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img">${g}<line class="rn-guia" x1="0" x2="0" y1="${mt}" y2="${mt + ih}" stroke="#9a9893" stroke-width="1" style="display:none"/><rect x="${ml}" y="${mt}" width="${iw}" height="${ih}" fill="transparent"/></svg><div class="rn-globo"></div></div>
    <div class="rn-ley">${series.map((s) => `<span><i style="background:${s.c}${s.dash ? ";opacity:.75" : ""}"></i>${esc(s.n)}</span>`).join("")}</div>`;
  const svg = $("svg", cont), guia = $(".rn-guia", cont), globo = $(".rn-globo", cont);
  svg.addEventListener("mousemove", (ev) => { const r = svg.getBoundingClientRect(), px = ev.clientX - r.left;
    let i = tipo === "barras" ? Math.floor((px - ml) / (iw / n)) : Math.round((px - ml) / (n === 1 ? 1 : iw / (n - 1))); i = Math.max(0, Math.min(n - 1, i));
    guia.setAttribute("x1", x(i)); guia.setAttribute("x2", x(i)); guia.style.display = "";
    globo.innerHTML = `<b>${rnFecha(etiquetas[i])}</b>${series.map((s) => `<div><i style="background:${s.c}"></i>${esc(s.n)}: <b>${$m(s.v[i])}</b></div>`).join("")}`;
    globo.style.display = "block"; globo.style.left = Math.min(x(i) + 12, W - 230) + "px"; globo.style.top = "10px"; });
  svg.addEventListener("mouseleave", () => { guia.style.display = "none"; globo.style.display = "none"; });
}

function rnBarrasH(lista, nombre, valor, extra) {
  if (!lista.length) return '<p class="ayuda">No hay ventas en este periodo.</p>';
  const max = Math.max(...lista.map(valor));
  return `<div class="tabla-env"><table><tr><th>${nombre}</th><th style="width:40%"></th><th class="n">Valor</th>${extra ? `<th class="n">${extra[0]}</th>` : ""}</tr>
    ${lista.map((x) => `<tr><td>${esc(x.nombre)}</td><td><div class="rn-barra"><span style="width:${Math.max(2, valor(x) / max * 100)}%"></span></div></td><td class="n">${$m(valor(x))}</td>${extra ? `<td class="n">${extra[1](x)}</td>` : ""}</tr>`).join("")}</table></div>`;
}

RUTAS[""] = async () => {
  if (!S.estado.empresa) { location.hash = "#/unirme"; return; }
  const per = S.rnPer || rnLS("periodo") || "mes", [desde, hasta] = rnRango(per);
  const [r, b] = await Promise.all([api(`resumen_negocio?desde=${desde}&hasta=${hasta}`), api("resumen")]);
  const e = S.estado.empresa, A2 = !!RUTAS.activos, graf = (rnLS("graficas") || []).filter((k) => RN_GRAF.some((g) => g[0] === k));
  const cart = (t, c, ruta) => { const tot = c.vigentes + c.vencidas || 1;
    return `<div class="rn-card rn-cart"><a class="rn-tit" href="#/${ruta}">${t}</a><div class="rn-big">${$m(c.total)}</div>
      <div class="rn-bar"><span style="width:${c.vigentes / tot * 100}%;background:#1baf7a"></span><span style="width:${c.vencidas / tot * 100}%;background:#d03b3b"></span></div>
      <div class="rn-dos"><div style="border-color:#1baf7a"><small>Vigentes</small><b>${$m(c.vigentes)}</b><small>${c.n_vigentes} documento${c.n_vigentes === 1 ? "" : "s"}</small></div>
      <div style="border-color:#d03b3b"><small>Vencidas</small><b>${$m(c.vencidas)}</b><small>${c.n_vencidas} documento${c.n_vencidas === 1 ? "" : "s"}</small></div></div></div>`; };
  const mini = (t, v, sub, ruta) => `<div class="rn-card rn-mini">${ruta ? `<a class="rn-tit" href="#/${ruta}">${t}</a>` : `<div class="rn-tit">${t}</div>`}${sub ? `<small class="ayuda">${sub}</small>` : ""}<div class="rn-val">${v}</div></div>`;
  const varp = r.ventas_total_ant ? Math.round((r.ventas_total - r.ventas_total_ant) / r.ventas_total_ant * 100) : null;
  const totG = r.gastos.reduce((s, x) => s + x.valor, 0), top = r.gastos.slice(0, 5);
  if (r.gastos.length > 5) top.push({ cuenta: "", nombre: "Otros gastos", valor: r.gastos.slice(5).reduce((s, x) => s + x.valor, 0) });
  let ang = 0;
  const dona = totG ? top.map((x, i) => { const a0 = ang, a1 = ang + x.valor / totG * 360; ang = a1; return `${i < 5 ? RN_COL[i] : "#a3a29d"} ${a0}deg ${a1}deg`; }).join(",") : "#ecebe7 0deg 360deg";
  marco("Inicio", `<div class="entre rn-cab"><div><h1 style="margin-bottom:2px">Resumen del negocio</h1><p class="sub" style="margin:0">${esc(e.nombre)} · del ${rnFecha(desde)} de ${desde.slice(0, 4)} al ${rnFecha(hasta)} de ${hasta.slice(0, 4)}</p></div>
    <div class="acciones" style="margin:0">${esInstr() ? '<button class="btn gris" id="bsalemp">← Volver a empresas</button>' : ""}
      <select id="rnper" class="rn-sel">${RN_PER.map(([k, t]) => `<option value="${k}" ${k === per ? "selected" : ""}>${t}</option>`).join("")}</select>
      <div class="rn-menu"><button class="btn" id="rnadd">Agregar gráfica ▾</button><div class="rn-pop" id="rnpop">${RN_GRAF.map(([k, t]) => `<button data-g="${k}" ${graf.includes(k) ? "disabled" : ""}>${t}${graf.includes(k) ? " ✓" : ""}</button>`).join("")}</div></div></div></div>
    ${per === "otro" ? `<div class="acciones"><label style="margin:0">Desde</label><input type="date" id="rnd" value="${desde}" style="width:auto"><label style="margin:0">Hasta</label><input type="date" id="rnh" value="${hasta}" style="width:auto"><button class="btn sec peq" id="rnok">Ver</button></div>` : ""}
    <div class="rn-grid">
      ${cart("Cuentas por cobrar", r.cxc, "ventas")}${cart("Cuentas por pagar", r.cxp, "compras")}
      <div class="rn-col">${mini("Impuestos en venta", $m(r.impuestos_venta), "IVA generado en el periodo")}${A2 ? mini("Devoluciones de clientes", $m(r.devoluciones), "Incluye impuestos", "devoluciones/ventas") : mini("Ventas del periodo", $m(r.ventas_total), "Incluye impuestos", "ventas")}</div>
      <div class="rn-col">${mini("Productos vendidos", (+r.productos_vendidos).toLocaleString("es-CO"), "Unidades", "productos")}${mini("Clientes con ventas", r.clientes_con_ventas, "", "terceros")}</div>
    </div>
    <div class="tarjeta rn-sec"><div class="entre"><div><a class="rn-tit" href="#/reporte/ventas_generales/tipo=rango&desde=${desde}&hasta=${hasta}" title="Ver el reporte de ventas generales">Total de ventas</a><p class="ayuda" style="margin:2px 0 0">La gráfica muestra el valor de sus ventas con impuestos incluidos (facturas y POS).</p></div>
      <div class="rn-big" style="text-align:right">${$m(r.ventas_total)}${varp !== null ? ` <small class="${varp >= 0 ? "rn-sube" : "rn-baja"}">${varp >= 0 ? "↑" : "↓"} ${Math.abs(varp)}%</small>` : ""}</div></div><div id="rnventas"></div></div>
    <div class="tarjeta rn-sec"><b class="rn-tit">Distribución de gastos</b><p class="ayuda" style="margin:2px 0 12px">Los 5 gastos (cuentas clase 5) más grandes del periodo, según los asientos registrados.</p>
      <div class="rn-gastos"><div class="rn-dona" style="background:conic-gradient(${dona})"><div><small>Total</small><b>${$m(totG)}</b></div></div>
      <div class="tabla-env" style="flex:1"><table><tr><th>Concepto</th><th class="n">Valor</th><th class="n">Participación</th></tr>
      ${top.length ? top.map((x, i) => `<tr><td><i class="rn-pt" style="background:${i < 5 ? RN_COL[i] : "#a3a29d"}"></i>${x.cuenta ? esc(x.cuenta) + " " : ""}${esc(x.nombre || "")}</td><td class="n">${$m(x.valor)}</td><td class="n">${Math.round(x.valor / totG * 100)}%</td></tr>`).join("") : '<tr><td colspan="3" class="ayuda">No hay gastos registrados en este periodo.</td></tr>'}</table></div></div>
      ${r.asientos_pendientes ? `<p class="ayuda" style="margin-bottom:0">⚠️ Hay ${r.asientos_pendientes} documento(s) con el asiento pendiente: sus gastos no aparecen aquí hasta que el asiento quede bien hecho.</p>` : ""}</div>
    ${graf.map((k) => `<div class="tarjeta rn-sec" id="rng_${k}"><div class="entre"><b class="rn-tit">${RN_GRAF.find((g) => g[0] === k)[1]}</b><button class="x" data-quita="${k}" title="Quitar esta gráfica">×</button></div><div class="rn-cuerpo"></div></div>`).join("")}
    <div class="cuadros" style="margin-top:6px">
      <div class="cuadro"><div class="et">Caja</div><div class="val">${$m(b.caja)}</div></div>
      ${b.bancos.map((x) => `<div class="cuadro"><div class="et">${esc(x.nombre)}</div><div class="val">${$m(x.saldo)}</div></div>`).join("")}
      <div class="cuadro"><div class="et">Inventario</div><div class="val">${$m(b.inventario)}</div></div>${b.ppye !== undefined ? `<div class="cuadro"><div class="et">PPYE e intangibles (neto)</div><div class="val">${$m(b.ppye)}</div></div>` : ""}</div>
    <h2>Últimos documentos</h2>${tablaDocs(b.ultimos)}`);
  const ej = rnEjeDias(desde, hasta), ejA = rnEjeDias(r.ant_desde, r.ant_hasta);
  rnGrafica($("#rnventas"), ej, [
    { n: `${rnFecha(desde)} ${desde.slice(0, 4)} - ${rnFecha(hasta)} ${hasta.slice(0, 4)}`, c: RN_COL[0], v: ej.map((k) => rnSumaPor(r.ventas_dia, k)) },
    { n: `${rnFecha(r.ant_desde)} ${r.ant_desde.slice(0, 4)} - ${rnFecha(r.ant_hasta)} ${r.ant_hasta.slice(0, 4)}`, c: RN_COL[2], dash: true, v: ej.map((k, i) => rnSumaPor(r.ventas_dia_ant, ejA[i] || "x")) }]);
  if (graf.includes("flujo")) { const ent = {}, sal = {}; r.flujo.forEach((f) => { ent[f.fecha] = f.entra; sal[f.fecha] = f.sale; });
    const c = $("#rng_flujo .rn-cuerpo"); c.innerHTML = '<p class="ayuda" style="margin:2px 0 8px">Dinero que entró y salió de caja y bancos cada día (según los asientos).</p><div></div>';
    rnGrafica($("div", c), ej, [{ n: "Entradas", c: RN_COL[2], v: ej.map((k) => rnSumaPor(ent, k)) }, { n: "Salidas", c: RN_COL[1], v: ej.map((k) => rnSumaPor(sal, k)) }], "barras"); }
  if (graf.includes("productos")) $("#rng_productos .rn-cuerpo").innerHTML = rnBarrasH(r.top_productos, "Producto", (x) => x.valor, ["Unidades", (x) => (+x.cantidad).toLocaleString("es-CO")]);
  if (graf.includes("clientes")) $("#rng_clientes .rn-cuerpo").innerHTML = rnBarrasH(r.top_clientes, "Cliente", (x) => x.valor, ["Documentos", (x) => x.docs]);
  $("#rnper").onchange = (ev) => { S.rnPer = ev.target.value; rnLS("periodo", S.rnPer === "otro" ? "mes" : S.rnPer); if (S.rnPer === "otro" && !S.rnOtro) S.rnOtro = [desde, hasta]; RUTAS[""](); };
  if ($("#rnok")) $("#rnok").onclick = () => { S.rnOtro = [$("#rnd").value, $("#rnh").value]; RUTAS[""](); };
  $("#rnadd").onclick = (ev) => { ev.stopPropagation(); $("#rnpop").classList.toggle("abierto"); };
  $$("#rnpop [data-g]").forEach((x) => x.onclick = () => { rnLS("graficas", [...graf, x.dataset.g]); RUTAS[""](); });
  $$("[data-quita]").forEach((x) => x.onclick = () => { rnLS("graficas", graf.filter((k) => k !== x.dataset.quita)); RUTAS[""](); });
  document.addEventListener("click", () => $("#rnpop")?.classList.toggle("abierto", false), { once: true });
  if ($("#bsalemp")) $("#bsalemp").onclick = () => intenta(async () => { await api("instructor/salir", { body: {} }); location.hash = "#/empresas"; await iniciar(); });
};

function tablaDocs(docs, conSaldo) {
  if (!docs.length) return '<div class="tarjeta ayuda">No hay documentos todavía.</div>';
  return `<div class="tabla-env"><table><tr><th>Número</th><th>Fecha</th><th>Tercero</th><th>Detalle</th><th class="n">Total</th>${conSaldo ? "<th>Estado</th>" : ""}</tr>
    ${docs.map((d) => `<tr class="clic ${d.estado === "anulado" ? "anulado" : ""}" onclick="location.hash='#/doc/${d.id}'"><td><b>${esc(d.numero)}</b>${d.asiento_estado === "pendiente" && d.estado === "activo" ? ' <span class="etq a">asiento pendiente</span>' : ""}</td><td>${esc(d.fecha)}</td><td>${esc(d.tercero || "")}</td>
    <td class="ayuda">${esc(d.referencia || d.observaciones || "")}${d.banco ? " · " + esc(d.banco) : d.medio === "efectivo" ? " · Efectivo" : ""}</td><td class="n">${$m(d.total)}</td>${conSaldo ? `<td>${etqDoc(d)}</td>` : ""}</tr>`).join("")}</table></div>`;
}

// ------------------------------------------------------------------ POS
// Billetes y monedas colombianos vigentes (b = billete, m = moneda)
const DENOM = [["b100000", 100000, "Billete"], ["b50000", 50000, "Billete"], ["b20000", 20000, "Billete"], ["b10000", 10000, "Billete"], ["b5000", 5000, "Billete"], ["b2000", 2000, "Billete"], ["b1000", 1000, "Billete"],
  ["m1000", 1000, "Moneda"], ["m500", 500, "Moneda"], ["m200", 200, "Moneda"], ["m100", 100, "Moneda"], ["m50", 50, "Moneda"]];

const DEN_CAMBIO = DENOM.filter(([k]) => k !== "b1000");

const denTxt = (k) => { const d = DENOM.find((x) => x[0] === k); return d ? `${d[2]} de $ ${d[1].toLocaleString("es-CO")}` : k; };

const denCorto = (v) => v >= 1000 ? (v / 1000).toLocaleString("es-CO") + " mil" : String(v);

const sumaDen = (o) => Object.entries(o || {}).reduce((s, [k, n]) => s + (+k.slice(1)) * n, 0);

const cambioDen = (valor) => { const out = {}; let r = Math.round(valor); DEN_CAMBIO.forEach(([k, v]) => { if (r >= v) { out[k] = Math.floor(r / v); r %= v; } }); return [out, r]; };

const listaDen = (o) => DENOM.filter(([k]) => (o || {})[k]).map(([k, v, t]) => `${o[k]} × ${t.toLowerCase()} de $ ${v.toLocaleString("es-CO")}`).join("<br>") || "—";

const MEDIOS_POS = [["efectivo", "Efectivo"], ["tarjeta_debito", "Tarjeta débito"], ["tarjeta_credito", "Tarjeta crédito"], ["transferencia", "Transferencia / Nequi / Daviplata"], ["credito", "A crédito (cliente)"]];

const medioTxt = (m) => (MEDIOS_POS.find((x) => x[0] === m) || [m, (m || "").replace("_", " ")])[1];

const esCF = (tid) => (S.m.terceros.find((t) => t.id == tid) || {}).doc === "222222222222";

RUTAS.pos = async () => {
  await recargarMaestros();
  const prods = S.m.productos.filter((p) => p.activo);
  const T = { lineas: [] };
  marco("Punto de venta (POS)", `<div class="pos"><div><div class="entre"><h1>Punto de venta</h1><div class="acciones"><input id="buscar" placeholder="Buscar producto…" style="max-width:220px"><a class="btn gris" href="#/arqueo">Arqueo de caja</a></div></div><br>
    ${prods.length ? `<div class="prods" id="prods">${prods.map((p) => `<button class="prod" data-p="${p.id}" data-t="${esc((p.nombre + " " + (p.codigo || "")).toLowerCase())}"><b>${esc(p.nombre)}</b><span class="pr">${$m(p.precio * (1 + p.iva / 100))}</span><div class="st">${esc(p.codigo || "")} · ${(+p.stock).toLocaleString("es-CO")} en bodega</div></button>`).join("")}</div>`
    : '<div class="aviso">No hay productos. Créelos en «Productos».</div>'}</div>
    <div class="ticket"><div class="entre"><b>Venta</b><input type="date" id="tfecha" value="${hoy()}" style="width:150px"></div>
      <div style="margin-top:8px"><label>Documento</label><select id="tfact"><option value="pos">Factura POS (documento equivalente)</option><option value="electronica">Factura electrónica de venta</option></select></div>
      <div style="margin-top:8px"><label>Cliente</label><select id="tcli">${optTerceros("cliente", S.m.terceros.find((t) => t.doc === "222222222222")?.id)}</select><div class="ayuda" id="tclinota"></div></div>
      <div id="tlin" style="margin-top:8px"></div><div id="ttot"></div>
      <button class="btn" id="tcobrar" style="width:100%;justify-content:center;margin-top:10px;font-size:16px">Cobrar</button></div></div>`);
  const notaCli = () => { $("#tclinota").textContent = esCF($("#tcli").value) ? "Consumidor final: solo de contado." : "Cliente identificado: puede pagar de contado o a crédito."; };
  $("#tcli").onchange = notaCli; notaCli();
  const dibuja = () => {
    let sub = 0, iva = 0;
    $("#tlin").innerHTML = T.lineas.map((l, i) => { const p = prods.find((x) => x.id === l.id); const b = p.precio * l.c; sub += b; iva += Math.round(b * p.iva / 100);
      return `<div class="lin"><span class="nom">${esc(p.nombre)}</span><input type="number" min="0" step="1" value="${l.c}" data-i="${i}"><span>${$m(b * (1 + p.iva / 100))}</span><button class="x" data-q="${i}">×</button></div>`; }).join("") || '<p class="ayuda">Toque los productos para agregarlos.</p>';
    T.sub = sub; T.iva = iva; T.total = sub + iva;
    $("#ttot").innerHTML = T.lineas.length ? `<div class="renglon ind"><span>Subtotal</span><span>${$m(sub)}</span></div><div class="renglon ind"><span>IVA</span><span>${$m(iva)}</span></div><div class="tot">${$m(T.total)}</div>` : "";
    $$("#tlin input").forEach((x) => x.onchange = () => { T.lineas[x.dataset.i].c = Math.max(0, nm(x.value)); dibuja(); });
    $$("#tlin [data-q]").forEach((x) => x.onclick = () => { T.lineas.splice(x.dataset.q, 1); dibuja(); });
  };
  $$(".prod").forEach((b) => b.onclick = () => { const id = +b.dataset.p; const l = T.lineas.find((x) => x.id === id); if (l) l.c++; else T.lineas.push({ id, c: 1 }); dibuja(); });
  if ($("#buscar")) $("#buscar").oninput = (e) => { const q = e.target.value.toLowerCase(); $$(".prod").forEach((b) => b.classList.toggle("oculto", !b.dataset.t.includes(q))); };
  $("#tcobrar").onclick = () => intenta(async () => {
    if (!T.lineas.some((l) => l.c > 0)) throw new Error("Agregue productos");
    ventanaPago(T);
  });
  dibuja();
};

// Ventana emergente de pago: total, forma de pago y billetes/monedas recibidos
function ventanaPago(T) {
  const tid = $("#tcli").value, cf = esCF(tid), cli = S.m.terceros.find((t) => t.id == tid);
  const fact = $("#tfact").value;
  const P = { medio: "efectivo", bill: {} };
  modal(`<div class="pago"><div class="entre"><div><div class="ayuda">${fact === "electronica" ? "Factura electrónica de venta" : "Factura POS (documento equivalente)"} · ${esc(cli?.nombre || "")}</div>
      <div class="pago-total"><small>Valor a pagar</small>${$m(T.total)}</div></div>
      <div class="ayuda" style="text-align:right">Subtotal ${$m(T.sub)}<br>IVA ${$m(T.iva)}</div></div>
    <label>Forma de pago</label>
    <div class="medios m5">${MEDIOS_POS.map(([k, t]) => `<button data-m="${k}" ${k === "credito" && cf ? 'disabled title="A consumidor final no se le vende a crédito"' : ""} class="${k === "efectivo" ? "sel" : ""}">${t}</button>`).join("")}</div>
    ${cf ? '<p class="ayuda" style="margin-top:0">Para vender a crédito, cierre esta ventana y escoja un cliente diferente de consumidor final.</p>' : ""}
    <div id="pgefe">
      <div class="entre"><label style="margin:0">Toque los billetes y monedas que le entregan</label><span class="acciones"><button class="btn gris chico" id="pgexacto">Pago exacto</button><button class="btn gris chico" id="pglimpia">Borrar</button></span></div>
      <div class="dinero">${DENOM.map(([k, v, t]) => `<button class="${t === "Billete" ? "billete" : "moneda"} d${v}${k === "b1000" ? " viejo" : ""}" data-k="${k}" title="${t} de $ ${v.toLocaleString("es-CO")}">
        <span class="val">$ ${v.toLocaleString("es-CO")}</span><span class="tipo">${t}</span><span class="cnt oculto"></span><span class="menos" data-r="${k}">−</span></button>`).join("")}</div>
      <div class="pago-res"><div class="renglon"><span>Recibido</span><b id="pgrec">$ 0</b></div><div class="renglon"><span id="pgcl">Falta</span><b id="pgcam">${$m(T.total)}</b></div>
        <div id="pgcamd" class="ayuda"></div></div></div>
    <div id="pgban" class="oculto"><label>Llega a la cuenta</label><select id="pgbid">${optBancos()}</select>
      <label>Referencia o número de aprobación (opcional)</label><input id="pgref"></div>
    <div id="pgcre" class="oculto"><div class="aviso">La venta queda en cartera (cuenta 130505 Clientes) a nombre de <b>${esc(cli?.nombre || "")}</b>. Se cobra luego con un recibo de caja.</div>
      <label>Plazo (días)</label><input id="pgplazo" value="30" inputmode="numeric" style="max-width:120px"></div>
    <div class="acciones" style="margin-top:14px"><button class="btn" id="pgok" style="flex:1;justify-content:center;font-size:16px">Registrar venta</button><button class="btn gris" onclick="cerrarModal()">Volver</button></div></div>`);
  const pinta = () => {
    $$(".dinero button").forEach((b) => { const n = P.bill[b.dataset.k] || 0; const c = b.querySelector(".cnt"); c.textContent = "× " + n; c.classList.toggle("oculto", !n); b.classList.toggle("con", !!n); });
    const rec = sumaDen(P.bill), dif = rec - T.total;
    $("#pgrec").textContent = $m(rec);
    $("#pgcl").textContent = dif >= 0 ? "Cambio" : "Falta";
    $("#pgcam").textContent = $m(Math.abs(dif));
    $("#pgcam").style.color = dif >= 0 ? "var(--verde-o)" : "var(--rojo)";
    if (dif > 0) { const [cd, r] = cambioDen(dif); $("#pgcamd").innerHTML = "Entregue de cambio:<br>" + listaDen(cd) + (r ? `<br>Quedan $ ${r} sin moneda para devolver (redondeo).` : ""); }
    else $("#pgcamd").innerHTML = "";
  };
  $$(".dinero button").forEach((b) => b.onclick = (ev) => {
    const k = b.dataset.k;
    if (ev.target.dataset.r) { if (P.bill[k]) P.bill[k]--; if (!P.bill[k]) delete P.bill[k]; } else P.bill[k] = (P.bill[k] || 0) + 1;
    pinta();
  });
  $("#pgexacto").onclick = () => { const [cd, r] = cambioDen(T.total); P.bill = cd; if (r) P.bill.m50 = (P.bill.m50 || 0) + 1; pinta(); };
  $("#pglimpia").onclick = () => { P.bill = {}; pinta(); };
  $$(".pago .medios button").forEach((b) => b.onclick = () => {
    if (b.disabled) return;
    P.medio = b.dataset.m; $$(".pago .medios button").forEach((x) => x.classList.toggle("sel", x === b));
    $("#pgefe").classList.toggle("oculto", P.medio !== "efectivo");
    $("#pgcre").classList.toggle("oculto", P.medio !== "credito");
    $("#pgban").classList.toggle("oculto", ["efectivo", "credito"].includes(P.medio));
  });
  pinta();
  $("#pgok").onclick = () => intenta(async () => {
    const efe = P.medio === "efectivo", cre = P.medio === "credito";
    if (efe && !sumaDen(P.bill)) throw new Error("Toque los billetes y monedas que le entregaron (o «Pago exacto»)");
    if (efe && sumaDen(P.bill) < T.total) throw new Error("El dinero recibido no alcanza");
    if (!efe && !cre && !S.m.bancos.length) throw new Error("La empresa no tiene cuenta bancaria");
    const factTxt = fact === "electronica" ? "Factura electrónica" : "Factura POS";
    const ref = `${factTxt} · ${medioTxt(P.medio)}${!efe && !cre && $("#pgref").value.trim() ? " " + $("#pgref").value.trim() : ""}`;
    const body = { fecha: $("#tfecha").value, tercero_id: tid, factura: fact, items: T.lineas.map((l) => ({ producto_id: l.id, cantidad: l.c })), referencia: ref };
    if (cre) Object.assign(body, { forma: "credito", plazo: nm($("#pgplazo").value) || 30 });
    else Object.assign(body, { forma: "contado", medio: efe ? "efectivo" : P.medio, banco_id: $("#pgbid").value, billetes: efe ? P.bill : undefined, recibido: efe ? sumaDen(P.bill) : T.total });
    const r = await api("documentos/POS", { body });
    toast(`Venta ${r.numero} registrada`);
    const dif = sumaDen(P.bill) - T.total, [cd, rr] = cambioDen(Math.max(0, dif));
    modal(`<h2 style="margin-top:0">Venta ${esc(r.numero)} registrada</h2><p>${esc(factTxt)} · ${esc(medioTxt(P.medio))} · Total ${$m(T.total)}</p>
      ${efe && dif > 0 ? `<div class="aviso"><b>Cambio: ${$m(dif)}</b><br>${listaDen(cd)}${rr ? `<br>Redondeo: $ ${rr}` : ""}</div>` : ""}
      ${cre ? `<div class="aviso">Quedó a crédito a ${esc(cli?.nombre || "")}. Cóbrela en «Recibos de caja».</div>` : ""}
      <div class="acciones"><button class="btn" onclick="cerrarModal();RUTAS.pos()">Nueva venta</button><a class="btn sec" href="#/doc/${r.id}/imprimir" onclick="cerrarModal()">🖨 Imprimir tirilla</a><a class="btn gris" href="#/doc/${r.id}" onclick="cerrarModal()">Ver la tirilla</a>${r.asiento_pendiente ? `<a class="btn sec" href="#/doc/${r.id}" onclick="cerrarModal()">✍️ Elaborar el asiento</a>` : ""}</div>
      ${r.asiento_pendiente ? '<p class="ayuda">El asiento de esta venta queda pendiente: hágalo ahora o después en «Asientos pendientes».</p>' : ""}`);
  });
}

// ------------------------------------------------------------------ arqueo de caja
RUTAS.arqueo = async (p) => {
  const fecha = p[0] || hoy(), usu = p[1] || "";
  const A = await api(`arqueo?fecha=${fecha}&usuario=${usu}`);
  const esp = (k) => (A.entra[k] || 0) - (A.sale[k] || 0);
  const totMed = Object.values(A.medios).reduce((s, v) => s + v, 0);
  marco("Arqueo de caja", `<div class="entre no-imp"><div><h1>Arqueo de caja</h1><p class="sub">Cuántos billetes y monedas deben estar en la caja según las ventas del POS en efectivo.</p></div>
      <div class="acciones"><a class="btn gris" href="#/pos">← POS</a>${selTam("aqtam", tamDe("ARQ"))}<button class="btn sec" onclick="imprimir($('#aqtam').value)">🖨 Imprimir</button></div></div>
    <div class="tarjeta no-imp"><div class="campos"><div class="campo"><label>Día</label><input type="date" id="aqf" value="${A.fecha}"></div>
      <div class="campo"><label>Cajero</label><select id="aqu"><option value="">Todos</option>${A.usuarios.map((u) => `<option value="${u.id}" ${String(u.id) === usu ? "selected" : ""}>${esc(u.nombre)}</option>`).join("")}</select></div></div></div>
    <div class="doc-imp">${logoDoc()}<h3 style="margin-top:0">Arqueo del ${esc(A.fecha)}${usu ? " · " + esc((A.usuarios.find((u) => String(u.id) === usu) || {}).nombre || "") : ""}</h3>
    <div class="estado-c"><div class="tarjeta" style="margin:0"><h3 style="margin-top:0">Ventas del POS por forma de pago</h3>
      ${MEDIOS_POS.map(([k, t]) => A.medios[k] ? `<div class="renglon"><span>${t}</span><span>${$m(A.medios[k])}</span></div>` : "").join("") || '<p class="ayuda">No hay ventas POS ese día.</p>'}
      ${Object.keys(A.medios).filter((k) => !MEDIOS_POS.some((m) => m[0] === k)).map((k) => `<div class="renglon"><span>${esc(medioTxt(k))}</span><span>${$m(A.medios[k])}</span></div>`).join("")}
      <div class="renglon fuerte"><span>Total vendido</span><span>${$m(totMed)}</span></div></div>
      <div class="tarjeta" style="margin:0"><h3 style="margin-top:0">Por tipo de documento</h3>
      <div class="renglon"><span>Factura POS</span><span>${$m(A.facturas.pos || 0)}</span></div><div class="renglon"><span>Factura electrónica</span><span>${$m(A.facturas.electronica || 0)}</span></div></div></div>
    <h3>Conteo de billetes y monedas</h3>
    <p class="ayuda no-imp">Escriba la base con que abrió la caja y lo que cuenta al cerrar. El sistema compara con lo que debería haber.</p>
    <div class="tabla-env"><table class="arqueo"><tr><th>Denominación</th><th class="n">Base inicial</th><th class="n">Recibidos</th><th class="n">Dados de cambio</th><th class="n">Deben haber</th><th class="n">Contados</th><th class="n">Diferencia</th><th class="n">Valor contado</th></tr>
      ${DENOM.map(([k, v, t]) => `<tr data-k="${k}" data-v="${v}"><td>${t} de <b>$ ${v.toLocaleString("es-CO")}</b></td><td class="n"><input class="aqb" inputmode="numeric" placeholder="0"></td><td class="n">${A.entra[k] || ""}</td><td class="n">${A.sale[k] || ""}</td>
        <td class="n aqe"></td><td class="n"><input class="aqc" inputmode="numeric" placeholder="0"></td><td class="n aqd"></td><td class="n aqv"></td></tr>`).join("")}
      <tr class="total"><td>Total</td><td class="n" id="aqtb"></td><td class="n">${$m(DENOM.reduce((s, [k, v]) => s + (A.entra[k] || 0) * v, 0))}</td><td class="n">${$m(DENOM.reduce((s, [k, v]) => s + (A.sale[k] || 0) * v, 0))}</td><td class="n" id="aqte"></td><td></td><td></td><td class="n" id="aqtc"></td></tr></table></div>
    <div style="max-width:460px;margin:12px 0 0 auto">
      <div class="renglon"><span>Base inicial</span><span id="aqr1"></span></div>
      <div class="renglon"><span>(+) Ventas POS en efectivo</span><span>${$m(A.efectivo)}</span></div>
      ${A.redondeo ? `<div class="renglon ind"><span>(+) Redondeo a favor (centavos no devueltos)</span><span>${$m(A.redondeo)}</span></div>` : ""}
      ${A.otros_caja ? `<div class="renglon"><span>(±) Otros movimientos de caja general (recibos, egresos, consignaciones)</span><span>${$m(A.otros_caja)}</span></div>` : ""}
      <div class="renglon fuerte"><span>Debe haber en caja</span><span id="aqr2"></span></div>
      <div class="renglon"><span>Efectivo contado</span><span id="aqr3"></span></div>
      <div class="renglon fuerte"><span id="aqr4l">Diferencia</span><span id="aqr4"></span></div>
      ${A.sin_detalle ? `<p class="ayuda">Hay ${$m(A.sin_detalle)} en ventas en efectivo registradas antes de este cambio, sin detalle de billetes.</p>` : ""}
      ${A.otros_caja ? '<p class="ayuda">Los otros movimientos de caja no traen detalle de billetes: por eso cuentan en el total pero no en la tabla.</p>' : ""}</div>
    ${A.ventas.length ? `<h3>Ventas del día</h3><div class="tabla-env"><table><tr><th>Número</th><th>Cliente</th><th>Documento</th><th>Forma de pago</th><th class="n">Total</th><th class="n">Recibido</th><th class="n">Cambio</th></tr>
      ${A.ventas.map((s) => `<tr class="clic" onclick="location.hash='#/doc/${s.id}'"><td><b>${esc(s.numero)}</b></td><td>${esc(s.tercero || "")}</td><td>${s.factura === "electronica" ? "Electrónica" : "POS"}</td><td>${esc(medioTxt(s.medio))}</td><td class="n">${$m(s.total)}</td><td class="n">${s.medio === "efectivo" && s.recibido ? $m(s.recibido) : ""}</td><td class="n">${s.medio === "efectivo" && s.cambio ? $m(s.cambio) : ""}</td></tr>`).join("")}</table></div>` : ""}</div>`);
  const ir = () => { location.hash = `#/arqueo/${$("#aqf").value}/${$("#aqu").value}`; };
  $("#aqf").onchange = ir; $("#aqu").onchange = ir;
  const calc = () => {
    let tb = 0, te = 0, tc = 0, alguno = false;
    $$("table.arqueo tr[data-k]").forEach((tr) => {
      const k = tr.dataset.k, v = +tr.dataset.v, b = nm(tr.querySelector(".aqb").value), cIn = tr.querySelector(".aqc").value, c = nm(cIn);
      const e = b + esp(k); tb += b * v; te += e * v; tc += c * v; if (cIn !== "") alguno = true;
      tr.querySelector(".aqe").textContent = e || "";
      const d = c - e; tr.querySelector(".aqd").innerHTML = cIn === "" ? "" : d === 0 ? '<span style="color:var(--verde-o)">✔</span>' : `<b style="color:var(--rojo)">${d > 0 ? "+" : ""}${d}</b>`;
      tr.querySelector(".aqv").textContent = cIn === "" ? "" : $m(c * v);
    });
    $("#aqtb").textContent = $m(tb); $("#aqte").textContent = $m(te); $("#aqtc").textContent = alguno ? $m(tc) : "";
    const debe = tb + A.efectivo + (A.redondeo || 0) + (A.otros_caja || 0);
    $("#aqr1").textContent = $m(tb); $("#aqr2").textContent = $m(debe); $("#aqr3").textContent = alguno ? $m(tc) : "—";
    const d = tc - debe;
    $("#aqr4l").textContent = !alguno ? "Diferencia" : d === 0 ? "La caja cuadra" : d > 0 ? "Sobrante" : "Faltante";
    $("#aqr4").innerHTML = alguno ? `<span style="color:${d === 0 ? "var(--verde-o)" : "var(--rojo)"}">${$m(Math.abs(d))}</span>` : "—";
  };
  $$("table.arqueo input").forEach((i) => i.oninput = calc);
  calc();
};

// ------------------------------------------------------------------ ventas
RUTAS.ventas = async (p) => {
  if (p[0] === "nueva") return nuevaVenta();
  const docs = await api("documentos?tipo=FV,POS");
  marco("Facturas de venta", `<div class="entre"><div><h1>Ventas</h1><p class="sub">Facturas de venta y ventas del POS.</p></div><div class="acciones"><a class="btn" href="#/ventas/nueva">+ Nueva factura</a><a class="btn sec" href="#/pos">POS</a></div></div>${tablaDocs(docs, true)}`);
};

function lineasProductos(id) {
  return `<div class="tabla-env"><table id="${id}"><tr><th>Producto</th><th class="n" style="width:90px">Cantidad</th><th class="n" style="width:130px">Precio unitario</th><th class="n" style="width:80px">IVA %</th><th class="n">Total</th><th></th></tr></table></div>
    <div class="acciones"><button class="btn gris peq" data-agregar="${id}">+ Agregar línea</button></div><div id="${id}_tot"></div>`;
}

function ligarLineasVenta(id) {
  const t = $("#" + id);
  const opt = '<option value="">Escoja…</option>' + S.m.productos.filter((p) => p.activo).map((p) => `<option value="${p.id}">${esc(p.nombre)} (${(+p.stock).toLocaleString("es-CO")})</option>`).join("");
  const add = () => { const tr = document.createElement("tr"); tr.innerHTML = `<td><select data-k="producto_id">${opt}</select></td><td><input data-k="cantidad" value="1" inputmode="decimal"></td><td><input data-k="precio" inputmode="numeric"></td><td><input data-k="iva" inputmode="decimal"></td><td class="n" data-k="tot"></td><td><button class="x">×</button></td>`;
    t.appendChild(tr);
    $("select", tr).onchange = (e) => { const p = S.m.productos.find((x) => x.id == e.target.value); if (p) { $("[data-k=precio]", tr).value = p.precio; $("[data-k=iva]", tr).value = p.iva; } calc(); };
    $$("input", tr).forEach((i) => i.oninput = calc); $(".x", tr).onclick = () => { tr.remove(); calc(); }; };
  const calc = () => { let s = 0, iv = 0; $$("tr", t).slice(1).forEach((tr) => { const b = Math.round(nm($("[data-k=cantidad]", tr).value) * nm($("[data-k=precio]", tr).value)); const v = Math.round(b * nm($("[data-k=iva]", tr).value) / 100); s += b; iv += v; $("[data-k=tot]", tr).textContent = $m(b + v); });
    const ret = Math.round(s * nm($("#ret_pct")?.value) / 100);
    $(`#${id}_tot`).innerHTML = `<div style="max-width:340px;margin-left:auto"><div class="renglon"><span>Subtotal</span><span>${$m(s)}</span></div><div class="renglon"><span>IVA</span><span>${$m(iv)}</span></div>
    ${ret ? `<div class="renglon"><span>Retención en la fuente</span><span>-${$m(ret)}</span></div>` : ""}<div class="renglon fuerte"><span>Total a ${ret ? "recibir/pagar" : "pagar"}</span><span>${$m(s + iv - ret)}</span></div></div>`; };
  $(`[data-agregar=${id}]`).onclick = add; add(); calc();
  if ($("#ret_pct")) $("#ret_pct").oninput = calc;
  return () => $$("tr", t).slice(1).map((tr) => ({ producto_id: $("[data-k=producto_id]", tr).value, cantidad: nm($("[data-k=cantidad]", tr).value), precio: nm($("[data-k=precio]", tr).value), iva: $("[data-k=iva]", tr).value })).filter((l) => l.producto_id);
}

async function nuevaVenta() {
  await recargarMaestros();
  marco("Nueva factura de venta", `<h1>Nueva factura de venta</h1><div class="tarjeta" id="fv"><div class="campos">
    <div class="campo"><label>Cliente</label><select name="tercero_id">${optTerceros("cliente")}</select></div>
    <div class="campo"><label>Fecha</label><input type="date" name="fecha" value="${hoy()}"></div>
    <div class="campo"><label>Retención que nos practican (%)</label><input name="retencion_pct" id="ret_pct" placeholder="0" inputmode="decimal"></div></div>
    <p class="ayuda" style="margin-top:-6px">¿No está el cliente? <a href="#/terceros">Créelo en Clientes y proveedores</a>.</p>
    ${selectorMedio("v", true, "banco")}${lineasProductos("lv")}
    <div class="campo"><label>Observaciones</label><input name="observaciones"></div>
    <div class="acciones"><button class="btn" id="bgv">Guardar factura</button><a class="btn gris" href="#/ventas">Cancelar</a></div></div>`);
  ligarMedio("v");
  const items = ligarLineasVenta("lv");
  $("#bgv").onclick = () => intenta(async () => { const d = form("#fv"); d.items = items(); d.retencion_pct = nm(d.retencion_pct); if (d.medio === "banco") d.medio = "transferencia";
    const r = await api("documentos/FV", { body: d }); toast(`Factura ${r.numero} guardada`); location.hash = "#/doc/" + r.id; });
}

// ------------------------------------------------------------------ compras
RUTAS.compras = async (p) => {
  if (p[0] === "nueva") return nuevaCompra();
  const docs = await api("documentos?tipo=FC");
  marco("Compras", `<div class="entre"><div><h1>Compras</h1><p class="sub">Facturas de proveedores: mercancía, gastos y activos.</p></div><div class="acciones"><a class="btn" href="#/compras/nueva">+ Registrar compra</a></div></div>${tablaDocs(docs, true)}`);
};

async function nuevaCompra() {
  await recargarMaestros();
  const optP = '<option value="">Escoja el producto…</option>' + S.m.productos.map((p) => `<option value="${p.id}">${esc(p.codigo || "")} ${esc(p.nombre)}</option>`).join("");
  const optC = optCuentas(/^(14|17|51|52|53|61)/);
  marco("Registrar compra", `<h1>Registrar compra</h1><div class="aviso">Los activos fijos (vehículos, computadores, muebles, licencias) no se registran aquí: se registran en <a href="#/activos/nuevo">Activos fijos → Nuevo activo</a>, para que queden con su hoja de vida.</div>
    <div class="tarjeta" id="fc"><div class="campos">
    <div class="campo"><label>Proveedor</label><select name="tercero_id">${optTerceros("proveedor")}</select></div>
    <div class="campo"><label>N.º de la factura del proveedor</label><input name="referencia" placeholder="FE-0000"></div>
    <div class="campo"><label>Fecha</label><input type="date" name="fecha" value="${hoy()}"></div>
    <div class="campo"><label>Retención en la fuente que practicamos (%)</label><input name="retencion_pct" id="ret_pct" placeholder="0 (compras 2,5 · servicios 4)" inputmode="decimal"></div></div>
    ${selectorMedio("c", true, "banco")}
    <div class="tabla-env"><table id="lc"><tr><th>Qué se compra</th><th>Producto o cuenta</th><th class="n" style="width:80px">Cant.</th><th class="n" style="width:120px">Valor unitario</th><th class="n" style="width:80px">Desc. %</th><th class="n" style="width:70px">IVA %</th><th class="n">Total</th><th></th></tr></table></div>
    <div class="acciones"><button class="btn gris peq" id="addc">+ Agregar línea</button></div>
    <p class="ayuda">El descuento comercial de la factura se resta del costo. El flete de la mercancía se suma al costo del producto (no cambia las unidades); si el flete lo cobra otra empresa, registre otra compra a esa empresa con la línea «Flete».</p><div id="lc_tot"></div>
    <div class="campo"><label>Observaciones</label><input name="observaciones"></div>
    <div class="acciones"><button class="btn" id="bgc">Guardar compra</button><a class="btn gris" href="#/compras">Cancelar</a></div></div>`);
  ligarMedio("c");
  const t = $("#lc");
  const bruto = (tr) => Math.round(($("[data-k=clase]", tr).value === "flete" ? 1 : nm($("[data-k=cantidad]", tr).value)) * nm($("[data-k=precio]", tr).value));
  const calc = () => { let s = 0, iv = 0, ds = 0; $$("tr", t).slice(1).forEach((tr) => { const b = bruto(tr), dc = Math.round(b * nm($("[data-k=descuento]", tr).value) / 100), base = b - dc, v = Math.round(base * nm($("[data-k=iva]", tr).value) / 100); s += base; iv += v; ds += dc; $("[data-k=tot]", tr).textContent = $m(base + v); });
    const ret = Math.round(s * nm($("#ret_pct").value) / 100);
    $("#lc_tot").innerHTML = `<div style="max-width:340px;margin-left:auto">${ds ? `<div class="renglon"><span>Descuento comercial</span><span>-${$m(ds)}</span></div>` : ""}<div class="renglon"><span>Subtotal (base)</span><span>${$m(s)}</span></div><div class="renglon"><span>IVA descontable</span><span>${$m(iv)}</span></div>${ret ? `<div class="renglon"><span>Retención en la fuente</span><span>-${$m(ret)}</span></div>` : ""}<div class="renglon fuerte"><span>Valor a pagar</span><span>${$m(s + iv - ret)}</span></div></div>`; };
  const add = () => { const tr = document.createElement("tr");
    tr.innerHTML = `<td><select data-k="clase"><option value="mercancia">Mercancía</option><option value="flete">Flete de mercancía</option><option value="cuenta">Gasto u otra cuenta</option></select></td>
      <td><select data-k="producto_id">${optP}</select><select data-k="cuenta" class="oculto">${optC}</select><input data-k="descripcion" class="oculto" placeholder="Descripción" style="margin-top:4px"></td>
      <td><input data-k="cantidad" value="1"></td><td><input data-k="precio" inputmode="numeric"></td><td><input data-k="descuento" placeholder="0"></td><td><input data-k="iva" value="19"></td><td class="n" data-k="tot"></td><td><button class="x">×</button></td>`;
    t.appendChild(tr);
    const sc = $("[data-k=clase]", tr), sp = $("[data-k=producto_id]", tr);
    const modo = () => { const c = sc.value; sp.classList.toggle("oculto", c === "cuenta"); $("[data-k=cuenta]", tr).classList.toggle("oculto", c !== "cuenta"); $("[data-k=descripcion]", tr).classList.toggle("oculto", c !== "cuenta");
      $("[data-k=cantidad]", tr).classList.toggle("oculto", c === "flete"); if (c === "flete") $("[data-k=iva]", tr).value = 0; calc(); };
    sc.onchange = modo;
    sp.onchange = () => { const p = S.m.productos.find((x) => x.id == sp.value); if (p && sc.value === "mercancia") { $("[data-k=precio]", tr).value = Math.round(p.stock ? p.valor / p.stock : p.costo) || ""; $("[data-k=iva]", tr).value = p.iva; } calc(); };
    $$("input", tr).forEach((i) => i.oninput = calc); $(".x", tr).onclick = () => { tr.remove(); calc(); }; };
  $("#addc").onclick = add; $("#ret_pct").oninput = calc; add(); calc();
  $("#bgc").onclick = () => intenta(async () => { const d = form("#fc"); d.retencion_pct = nm(d.retencion_pct);
    d.items = $$("tr", t).slice(1).map((tr) => { const o = {}; $$("[data-k]", tr).forEach((x) => { if (x.tagName !== "TD") o[x.dataset.k] = x.value; }); o.cantidad = nm(o.cantidad); o.precio = nm(o.precio); o.iva = nm(o.iva); o.descuento = nm(o.descuento);
      if (o.clase === "cuenta") delete o.producto_id; else delete o.cuenta; return o; }).filter((o) => o.precio > 0);
    if (d.items.some((o) => o.clase !== "cuenta" && !o.producto_id)) throw new Error("Escoja el producto de cada línea de mercancía o flete");
    const r = await api("documentos/FC", { body: d }); toast(`Compra ${r.numero} guardada`); location.hash = "#/doc/" + r.id; });
}

// ------------------------------------------------------------------ recibos de caja y egresos
function vistaCobroPago(tipo) {
  return async () => {
    await recargarMaestros();
    const rc = tipo === "RC";
    const [docs, facturas] = await Promise.all([api("documentos?tipo=" + tipo), api("documentos?tipo=" + (rc ? "FV,POS,NDV,VA" : "FC,DS,NDC,AF"))]);
    const pend = facturas.filter((f) => f.forma === "credito" && f.estado === "activo" && f.pendiente > 0);
    marco(rc ? "Recibos de caja" : "Pagos y egresos", `<h1>${rc ? "Recibos de caja" : "Pagos y comprobantes de egreso"}</h1>
      <p class="sub">${rc ? "Cobros a clientes: abonos a facturas a crédito u otros ingresos." : "Pagos a proveedores con cheque o transferencia, y gastos pagados directamente."}</p>
      <div class="tarjeta" id="fcp"><h3 style="margin-top:0">${rc ? "Nuevo recibo de caja" : "Nuevo comprobante de egreso"}</h3><div class="campos">
        <div class="campo"><label>${rc ? "Cliente" : "Proveedor o beneficiario"}</label><select name="tercero_id" id="cpter">${optTerceros(null)}</select></div>
        <div class="campo"><label>Fecha</label><input type="date" name="fecha" value="${hoy()}"></div>
        <div class="campo"><label>${rc ? "Factura que paga" : "Factura que se paga"}</label><select name="aplica_a" id="cpfac"><option value="">— Ninguna (${rc ? "otro ingreso" : "gasto directo"}) —</option></select></div>
        <div class="campo" id="cpcta_c"><label>Cuenta contable</label><select name="cuenta">${optCuentas(rc ? /^(4|13|28|31|21)/ : /^(5|6|15|23|24|22|13)/)}</select></div>
        <div class="campo"><label>Valor</label><input name="valor" id="cpval" inputmode="numeric"></div>
        <div class="campo"><label>Concepto</label><input name="concepto"></div></div>
        ${selectorMedio("p", false, "banco")}
        ${rc ? "" : '<div class="campos"><div class="campo"><label style="display:flex;gap:8px;align-items:center;color:var(--texto)"><input type="checkbox" name="cheque" id="cpch" style="width:auto"> Se paga con cheque</label></div></div>'}
        <div class="campos"><div class="campo"><label id="cpreflab">${rc ? "Referencia (transferencia, consignación)" : "N.º de cheque o referencia"}</label><input name="referencia"></div></div>
        <div class="acciones"><button class="btn" id="bgcp">Guardar</button></div></div>
      <h2>${rc ? "Recibos registrados" : "Egresos registrados"}</h2>${tablaDocs(docs)}`);
    ligarMedio("p");
    const llenar = () => { const tid = $("#cpter").value; $("#cpfac").innerHTML = `<option value="">— Ninguna (${rc ? "otro ingreso" : "gasto directo"}) —</option>` + pend.filter((f) => f.tercero_id == tid).map((f) => `<option value="${f.id}" data-p="${f.pendiente}">${esc(f.numero)} ${esc(f.referencia || "")} · debe ${$m(f.pendiente)}</option>`).join(""); if ($("#cpfac").options.length > 1) $("#cpfac").selectedIndex = 1; cta(); };
    const cta = () => { const o = $("#cpfac").selectedOptions[0]; $("#cpch") && ($("#cpch").closest(".campos").classList.toggle("oculto", $("#pmedio").value !== "banco")); $("#cpcta_c").classList.toggle("oculto", !!$("#cpfac").value); if (o && o.dataset.p) $("#cpval").value = o.dataset.p; };
    $("#cpter").onchange = llenar; $("#cpfac").onchange = cta;
    const conPend = S.m.terceros.find((t) => pend.some((f) => f.tercero_id === t.id)); if (conPend) $("#cpter").value = conPend.id;
    llenar();
    $("#bgcp").onclick = () => intenta(async () => { const d = form("#fcp"); d.valor = nm(d.valor); const r = await api("documentos/" + tipo, { body: d }); toast(`${r.numero} guardado`); location.hash = "#/doc/" + r.id; });
  };
}

RUTAS.cobros = vistaCobroPago("RC");

RUTAS.pagos = vistaCobroPago("CE");

// ------------------------------------------------------------------ consignaciones / traslados
RUTAS.traslados = async () => {
  await recargarMaestros();
  const docs = await api("documentos?tipo=CONS");
  const optM = (n) => `<option value="efectivo">Caja general</option><option value="caja_menor">Caja menor</option>${S.m.bancos.map((b) => `<option value="b${b.id}" ${n ? "selected" : ""}>${esc(b.nombre)} ${esc(b.numero || "")}</option>`).join("")}`;
  marco("Consignaciones", `<h1>Consignaciones y traslados</h1><p class="sub">Llevar el efectivo de la caja al banco, fondear la caja menor o pasar dinero entre cuentas.</p>
    <div class="tarjeta" id="ftr"><div class="campos">
      <div class="campo"><label>Sale de</label><select id="tor">${optM(false)}</select></div>
      <div class="campo"><label>Entra a</label><select id="tde">${optM(true)}</select></div>
      <div class="campo"><label>Fecha</label><input type="date" name="fecha" value="${hoy()}"></div>
      <div class="campo"><label>Valor</label><input name="valor" inputmode="numeric"></div>
      <div class="campo"><label>Concepto</label><input name="concepto" value="Consignación del efectivo de caja"></div>
      <div class="campo"><label>Referencia (n.º del volante)</label><input name="referencia"></div></div>
      <div class="acciones"><button class="btn" id="bgtr">Guardar</button></div></div>
    <h2>Registradas</h2>${tablaDocs(docs)}`);
  const lado = (v) => v.startsWith("b") ? { m: "banco", b: v.slice(1) } : { m: v, b: null };
  $("#bgtr").onclick = () => intenta(async () => { const d = form("#ftr"); const o = lado($("#tor").value), de = lado($("#tde").value);
    Object.assign(d, { valor: nm(d.valor), origen: o.m, origen_banco: o.b, destino: de.m, destino_banco: de.b });
    const r = await api("documentos/CONS", { body: d }); toast(`${r.numero} guardada`); if (r.asiento_pendiente) { location.hash = "#/doc/" + r.id; return; } RUTAS.traslados(); });
};

// ------------------------------------------------------------------ ver documento
RUTAS.doc = async (p) => {
  const d = await api("documentos/" + p[0]);
  const e = d.empresa, nom = d.tipo === "POS" && d.detalle && d.detalle.factura ? (d.detalle.factura === "electronica" ? "Factura electrónica de venta (POS)" : "Factura POS (documento equivalente)") : (S.m.nombres_doc[d.tipo] || d.tipo);
  const items = d.tipo === "DEP" ? [] : Array.isArray(d.detalle) ? d.detalle : (d.detalle.items || []);
  const lista = { FV: "ventas", POS: "ventas", FC: "compras", RC: "cobros", CE: "pagos", CONS: "traslados", NCV: "devoluciones", NCC: "devoluciones", AJ: "ajustes", DEP: "depreciacion", AF: "activos", NOV: "activos", VA: "activos" }[d.tipo] || "contabilidad";
  const det = d.detalle || {};
  let extra = "";
  if (d.tipo === "DEP") extra = `<div class="tabla-env"><table><tr><th>Activo</th><th>Método</th><th class="n">Mes n.º</th><th class="n">Cuota</th><th>Cálculo</th></tr>${det.map((f) => `<tr><td>${esc(f.codigo)} ${esc(f.nombre)}</td><td class="ayuda">${esc(f.metodo)}</td><td class="n">${f.mes_n || ""}</td><td class="n">${$m(f.cuota)}</td><td class="ayuda">${esc(f.nota || "")}</td></tr>`).join("")}</table></div>`;
  if (d.tipo === "AJ" && det.clase === "toma") extra = `<div class="tarjeta"><div class="renglon"><span>${esc(det.nombre)} · según kárdex</span><span>${cnt(det.kardex)}</span></div><div class="renglon"><span>Contado en la toma física</span><span>${cnt(det.contado)}</span></div><div class="renglon fuerte"><span>${det.diferencia < 0 ? "Faltante" : "Sobrante"}</span><span>${cnt(Math.abs(det.diferencia))} · ${$m(det.valor)}</span></div></div>`;
  if (d.tipo === "AJ" && det.clase === "vnr") extra = `<div class="tarjeta"><div class="renglon"><span>${esc(det.nombre)} · ${cnt(det.cantidad)} unidades al costo</span><span>${$m(det.costo_total)} (${$d(det.costo_unit)} c/u)</span></div><div class="renglon"><span>VNR = precio estimado ${$m(det.precio_estimado)} − costos para vender ${$m(det.costos_venta)}</span><span>${$m(det.vnr)} c/u</span></div>
    <div class="renglon"><span>Deterioro necesario</span><span>${$m(det.necesario)}</span></div><div class="renglon"><span>Ya registrado antes</span><span>${$m(det.anterior)}</span></div><div class="renglon fuerte"><span>${det.ajuste >= 0 ? "Deterioro del periodo" : "Reversión"}</span><span>${$m(Math.abs(det.ajuste))}</span></div></div>`;
  marco(`${nom} ${d.numero}`, `<div class="acciones no-imp"><a class="btn gris" href="#/${lista}">← Volver</a>${selTam("dtam", tamDe(d.tipo))}<button class="btn sec" id="bimp">🖨 Imprimir</button>
    ${puede("corregir") ? '<span style="margin-left:auto"></span><button class="btn sec" id="bdoced">✏️ Editar</button><button class="btn rojo" id="bdocdel">🗑 Eliminar</button>' : ""}${d.estado === "activo" && (puede("contab")) ? `<button class="btn rojo" id="banular" ${puede("corregir") ? "" : 'style="margin-left:auto"'}>Anular</button>` : ""}</div>
    <div class="doc-imp"><div class="cab"><div>${logoDoc()}<b style="font-size:17px">${esc(e.nombre)}</b><div class="ayuda">NIT ${esc(e.nit || "")}<br>${esc(e.direccion || "")} ${esc(e.ciudad || "")}<br>${esc(e.telefono || "")}</div></div>
      <div style="text-align:right"><div class="ayuda">${esc(nom)}</div><div class="num">${esc(d.numero)}</div><div>${esc(d.fecha)}</div>${d.estado === "anulado" ? '<span class="etq r">ANULADO</span>' : ""}</div></div>
    <div class="campos"><div><label>Tercero</label>${esc(d.tercero || "—")}<div class="ayuda">${esc(d.tercero_doc || "")}</div></div>
      ${d.referencia ? `<div><label>Referencia</label>${esc(d.referencia)}</div>` : ""}
      ${d.forma ? `<div><label>Forma de pago</label>${d.forma === "credito" ? "Crédito" : "Contado"} ${d.medio ? "· " + esc(d.medio.replace("_", " ")) : ""} ${d.banco ? "· " + esc(d.banco) : ""}</div>` : d.medio && ["RC", "CE"].includes(d.tipo) ? `<div><label>Medio de pago</label>${esc(({ efectivo: "Efectivo (caja general)", caja_menor: "Caja menor", banco: "Banco" })[d.medio] || d.medio.replace("_", " "))}${d.banco ? " · " + esc(d.banco) : ""}</div>` : d.banco ? `<div><label>Banco</label>${esc(d.banco)}</div>` : ""}
      ${d.aplica_numero ? `<div><label>${["NCV", "NCC"].includes(d.tipo) ? "Devolución de la factura" : "Paga la factura"}</label>${esc(d.aplica_numero)}</div>` : ""}
      <div class="interno"><label>Elaboró</label>${esc(d.usuario || "")}</div></div>
    ${items.length ? `<div class="tabla-env"><table><tr><th>Descripción</th><th class="n">Cant.</th><th class="n">Valor unit.</th><th class="n c-iva">IVA</th><th class="n">Total</th></tr>
      ${items.map((i) => `<tr><td>${esc(i.nombre || i.descripcion)}${i.descuento ? ` <span class="ayuda">(descuento ${i.descuento_pct}%: −${$m(i.descuento)})</span>` : ""}${i.costo != null && i.producto_id ? ` <span class="ayuda interno">· costo ${$m(i.costo)}</span>` : ""}${i.cuenta && !i.producto_id ? ` <span class="ayuda interno">(${i.cuenta})</span>` : ""}</td><td class="n">${i.clase === "flete" ? "" : (+i.cantidad).toLocaleString("es-CO")}</td><td class="n">${$m(i.precio)}</td><td class="n c-iva">${$m(i.iva)}</td><td class="n">${$m(i.base + i.iva)}</td></tr>`).join("")}</table></div>
      <div class="totales" style="max-width:320px;margin:10px 0 0 auto"><div class="renglon"><span>Subtotal</span><span>${$m(d.subtotal)}</span></div><div class="renglon"><span>IVA</span><span>${$m(d.iva)}</span></div>
      ${d.retencion ? `<div class="renglon"><span>Retención en la fuente</span><span>-${$m(d.retencion)}</span></div>` : ""}<div class="renglon fuerte"><span>Total</span><span>${$m(d.total - (d.retencion || 0))}</span></div>
      ${d.detalle && d.detalle.recibido && (d.medio === "efectivo" || d.detalle.efectivo) ? `<div class="renglon ind"><span>Recibido</span><span>${$m(d.detalle.recibido)}</span></div><div class="renglon ind"><span>Cambio</span><span>${$m(d.detalle.cambio)}</span></div>` : ""}
      ${d.detalle && d.detalle.billetes ? `<div class="ayuda interno" style="margin-top:6px"><b>Recibió:</b><br>${listaDen(d.detalle.billetes)}${Object.keys(d.detalle.cambio_billetes || {}).length ? `<br><b>Entregó de cambio:</b><br>${listaDen(d.detalle.cambio_billetes)}` : ""}</div>` : ""}
      ${d.forma === "credito" ? `<div class="renglon"><span>Saldo pendiente</span><span>${$m(d.pendiente)}</span></div>` : ""}</div>`
    : `<div class="renglon fuerte" style="max-width:320px;margin-left:auto"><span>Valor</span><span>${$m(d.total)}</span></div>`}
    ${extra}${d.observaciones ? `<p class="ayuda">${esc(d.observaciones)}</p>` : ""}
    ${["FV", "POS"].includes(d.tipo) ? '<p class="solo-imp gracias">¡Gracias por su compra!</p>' : ""}
    <div class="interno">${bloqueAsiento(d)}</div>
    ${d.abonos && d.abonos.length ? `<h3 class="interno">Abonos</h3>${d.abonos.map((a) => `<div class="renglon interno"><a href="#/doc/${a.id}">${esc(a.numero)}</a><span>${esc(a.fecha)} · ${$m(a.total)}</span></div>`).join("")}` : ""}</div>`);
  S.irAsiento = null;
  ligarAsiento(d, p);
  S.docImp = ["FV", "POS"].includes(d.tipo) ? d : null;
  $("#bimp").onclick = () => imprimir($("#dtam").value);
  if (p[1] === "imprimir") setTimeout(() => imprimir(tamDe(d.tipo)), 350);
  if ($("#bdoced")) $("#bdoced").onclick = () => editarDoc(d, p);
  if ($("#bdocdel")) $("#bdocdel").onclick = () => eliminarDoc(d, lista);
  if ($("#banular")) $("#banular").onclick = () => { if (confirm(`¿Anular ${d.numero}? Su asiento deja de contar en los libros.`)) intenta(async () => { await api(`documentos/${d.id}/anular`, { body: {} }); toast("Documento anulado"); RUTAS.doc(p); }); };
};

// ------------------------------------------------------------------ terceros y productos
RUTAS.terceros = async () => {
  await recargarMaestros();
  marco("Clientes y proveedores", `<div class="entre"><div><h1>Clientes y proveedores</h1><p class="sub">Terceros con los que la empresa hace negocios.</p></div><button class="btn" id="bnt">+ Nuevo tercero</button></div>
    <div class="tabla-env"><table><tr><th>Nombre</th><th>NIT / CC</th><th>Tipo</th><th>Teléfono</th><th></th></tr>
    ${S.m.terceros.map((t) => `<tr><td>${esc(t.nombre)}</td><td>${esc(t.doc)}</td><td><span class="etq">${esc(t.tipo)}</span></td><td>${esc(t.telefono || "")}</td><td style="white-space:nowrap"><button class="btn gris peq" data-t="${t.id}">Editar</button> <button class="x" data-tb="${t.id}" title="Borrar">×</button></td></tr>`).join("")}</table></div>`);
  const f = (t = {}) => { modal(`<h2 style="margin-top:0">${t.id ? "Editar" : "Nuevo"} tercero</h2><div id="ft"><div class="campos">
    <div class="campo"><label>Nombre o razón social</label><input name="nombre" value="${esc(t.nombre)}"></div><div class="campo"><label>NIT o cédula</label><input name="doc" value="${esc(t.doc)}"></div>
    <div class="campo"><label>Tipo</label><select name="tipo">${["cliente", "proveedor", "ambos"].map((x) => `<option ${x === t.tipo ? "selected" : ""}>${x}</option>`).join("")}</select></div>
    <div class="campo"><label>Teléfono</label><input name="telefono" value="${esc(t.telefono)}"></div><div class="campo"><label>Correo</label><input name="correo" value="${esc(t.correo)}"></div>
    <div class="campo"><label>Dirección</label><input name="direccion" value="${esc(t.direccion)}"></div></div><button class="btn" id="bgt">Guardar</button></div>`);
    $("#bgt").onclick = () => intenta(async () => { await api("terceros" + (t.id ? "/" + t.id : ""), { method: t.id ? "PUT" : "POST", body: form("#ft") }); cerrarModal(); toast("Guardado"); RUTAS.terceros(); }); };
  $("#bnt").onclick = () => f();
  $$("[data-t]").forEach((b) => b.onclick = () => f(S.m.terceros.find((t) => t.id == b.dataset.t)));
  $$("[data-tb]").forEach((b) => b.onclick = () => { const t = S.m.terceros.find((x) => x.id == b.dataset.tb); if (confirm(`¿Borrar a ${t.nombre}?`)) intenta(async () => { await api("terceros/" + t.id, { method: "DELETE" }); toast("Borrado"); RUTAS.terceros(); }); });
};

RUTAS.productos = async () => {
  await recargarMaestros();
  marco("Productos", `<div class="entre"><div><h1>Productos</h1><p class="sub">Mercancía que la empresa compra y vende. El costo lo lleva el kárdex (${S.m.empresa.metodo_inv === "peps" ? "PEPS" : "promedio ponderado"}). Toque «Kárdex» para verlo.</p></div>${puede("maestros") ? '<button class="btn" id="bnp">+ Nuevo producto</button>' : ""}</div>
    <div class="tabla-env"><table><tr><th>Código</th><th>Producto</th><th class="n">Precio de venta</th><th class="n">IVA</th><th class="n">Costo unitario</th><th class="n">Existencias</th><th class="n">Valor inventario</th><th></th></tr>
    ${S.m.productos.map((p) => `<tr><td>${esc(p.codigo)}</td><td>${esc(p.nombre)}</td><td class="n">${$m(p.precio)}</td><td class="n">${p.iva}%</td><td class="n">${p.stock ? $d(p.valor / p.stock) : ""}</td><td class="n">${cnt(p.stock)} ${esc(p.unidad || "")}</td><td class="n">${$m(p.valor)}</td><td style="white-space:nowrap"><a class="btn gris peq" href="#/inventario/${p.id}">Kárdex</a> ${puede("maestros") ? `<button class="btn gris peq" data-p="${p.id}">Editar</button>` : ""}</td></tr>`).join("")}</table></div>`);
  const f = (p = {}) => { modal(`<h2 style="margin-top:0">${p.id ? "Editar" : "Nuevo"} producto</h2><div id="fp"><div class="campos">
    <div class="campo"><label>Código</label><input name="codigo" value="${esc(p.codigo)}"></div><div class="campo"><label>Nombre</label><input name="nombre" value="${esc(p.nombre)}"></div>
    <div class="campo"><label>Precio de venta (sin IVA)</label><input name="precio" value="${p.precio ?? ""}" inputmode="numeric"></div>
    <div class="campo"><label>IVA %</label><select name="iva">${[19, 5, 0].map((x) => `<option ${x == (p.iva ?? 19) ? "selected" : ""}>${x}</option>`).join("")}</select></div>
    <div class="campo"><label>Unidad de medida</label><input name="unidad" value="${esc(p.unidad || "unidad")}"></div></div>
    ${p.id ? "" : `<h3>Inventario inicial (opcional)</h3><div class="campos"><div class="campo"><label>Unidades</label><input name="stock" inputmode="decimal"></div><div class="campo"><label>Costo unitario</label><input name="costo" inputmode="numeric"></div>
    <div class="campo"><label>Fecha</label><input type="date" name="fecha" value="${S.estado.empresa.fecha_inicio || hoy()}"></div></div><p class="ayuda">Si escribe unidades y costo, se registra el inventario inicial (143505 contra 310505) y abre el kárdex.</p>`}
    <button class="btn" id="bgp">Guardar</button></div>`);
    $("#bgp").onclick = () => intenta(async () => { const d = form("#fp"); d.precio = nm(d.precio); if (d.costo) d.costo = nm(d.costo); if (d.stock) d.stock = nm(d.stock);
      await api("productos" + (p.id ? "/" + p.id : ""), { method: p.id ? "PUT" : "POST", body: d }); cerrarModal(); toast("Producto guardado"); RUTAS.productos(); }); };
  if ($("#bnp")) $("#bnp").onclick = () => f();
  $$("[data-p]").forEach((b) => b.onclick = () => f(S.m.productos.find((p) => p.id == b.dataset.p)));
  if (puede("maestros")) $$("[data-p]").forEach((b) => { const x = document.createElement("button"); x.className = "x"; x.title = "Borrar"; x.textContent = "×"; x.style.marginLeft = "6px"; b.after(x);
    x.onclick = () => { const p = S.m.productos.find((y) => y.id == b.dataset.p); if (confirm(`¿Borrar el producto ${p.nombre}? Si tiene inventario inicial, también se quita.`)) intenta(async () => { await api("productos/" + p.id, { method: "DELETE" }); toast("Producto borrado"); RUTAS.productos(); }); }; });
};

// ------------------------------------------------------------------ bancos
RUTAS.bancos = async (p) => {
  await recargarMaestros();
  const bid = p[0] || S.m.bancos[0]?.id;
  const mov = bid ? await api("auxiliar?banco_id=" + bid) : [];
  let s = 0;
  marco("Bancos", `<div class="entre"><div><h1>Cuentas bancarias</h1><p class="sub">El libro de bancos es lo que la empresa registró. Es lo que se compara contra el extracto.</p></div>${puede("contab") ? '<button class="btn" id="bnb">+ Nueva cuenta bancaria</button>' : ""}</div>
    <div class="cuadros">${S.m.bancos.map((b) => `<div class="cuadro" style="${b.id == bid ? "border-color:var(--verde)" : ""}"><a style="text-decoration:none;color:inherit;display:block" href="#/bancos/${b.id}"><div class="et">${esc(b.nombre)} · ${esc(b.tipo || "")}</div><div class="ayuda">${esc(b.numero || "sin número")} · cuenta ${esc(b.cuenta)}</div><div class="val">${$m(b.saldo)}</div></a>
      ${puede("contab") ? `<div class="acciones" style="margin:8px 0 0"><button class="btn gris peq" data-beb="${b.id}">Editar</button><button class="btn gris peq" data-bbb="${b.id}">Borrar</button></div>` : ""}</div>`).join("")}</div>
    ${puede("contab") ? `<p class="ayuda">Para cambiar el saldo inicial de una cuenta vaya a <a href="#/contabilidad/saldos">Contabilidad › Saldos iniciales</a>. Una cuenta repetida se puede borrar si no tiene documentos registrados.</p>` : ""}
    ${bid ? `<h2>Libro auxiliar de bancos</h2><div class="tabla-env"><table><tr><th>Fecha</th><th>Documento</th><th>Detalle</th><th class="n">Entradas (débito)</th><th class="n">Salidas (crédito)</th><th class="n">Saldo</th></tr>
      ${mov.map((m) => { s += m.debito - m.credito; return `<tr class="clic" onclick="location.hash='#/doc/${m.documento_id}'"><td>${esc(m.fecha)}</td><td>${esc(m.numero)}${m.referencia ? ` <span class="ayuda">${esc(m.referencia)}</span>` : ""}</td><td>${esc(m.concepto)}</td><td class="n">${m.debito ? $m(m.debito) : ""}</td><td class="n">${m.credito ? $m(m.credito) : ""}</td><td class="n">${$m(s)}</td></tr>`; }).join("")}
      <tr class="total"><td colspan="3">Saldo en libros</td><td class="n">${$m(mov.reduce((a, m) => a + m.debito, 0))}</td><td class="n">${$m(mov.reduce((a, m) => a + m.credito, 0))}</td><td class="n">${$m(s)}</td></tr></table></div>` : '<div class="aviso">La empresa no tiene cuentas bancarias.</div>'}`);
  if ($("#bnb")) $("#bnb").onclick = () => { modal(`<h2 style="margin-top:0">Nueva cuenta bancaria</h2><div id="fb"><div class="campos">
    <div class="campo"><label>Banco</label><input name="nombre"></div><div class="campo"><label>Número</label><input name="numero"></div>
    <div class="campo"><label>Tipo</label><select name="tipo" id="btipo"><option>Cuenta corriente</option><option>Cuenta de ahorros</option></select></div>
    <div class="campo"><label>Cuenta PUC</label><select name="cuenta" id="bcta"><option value="111005">111005 Bancos</option><option value="112005">112005 Cuentas de ahorro</option></select></div>
    <div class="campo"><label>Saldo inicial</label><input name="saldo_inicial" inputmode="numeric"></div><div class="campo"><label>Fecha del saldo</label><input type="date" name="fecha_inicial" value="${hoy()}"></div></div>
    <button class="btn" id="bgb">Guardar</button></div>`);
    $("#btipo").onchange = (e) => $("#bcta").value = e.target.value.includes("ahorro") ? "112005" : "111005";
    $("#bgb").onclick = () => intenta(async () => { const d = form("#fb"); d.saldo_inicial = nm(d.saldo_inicial); await api("bancos", { body: d }); cerrarModal(); toast("Cuenta creada"); RUTAS.bancos([]); }); };
  $$("[data-beb]").forEach((x) => x.onclick = () => { const b = S.m.bancos.find((y) => y.id == x.dataset.beb);
    modal(`<h2 style="margin-top:0">Editar cuenta bancaria</h2><div id="feb"><div class="campos"><div class="campo"><label>Banco</label><input name="nombre" value="${esc(b.nombre)}"></div><div class="campo"><label>Número</label><input name="numero" value="${esc(b.numero || "")}"></div>
      <div class="campo"><label>Tipo</label><select name="tipo">${["Cuenta corriente", "Cuenta de ahorros"].map((t) => `<option ${t === b.tipo ? "selected" : ""}>${t}</option>`).join("")}</select></div></div>
      <p class="ayuda">El saldo inicial se cambia en Contabilidad › Saldos iniciales.</p><button class="btn" id="bgeb">Guardar</button></div>`);
    $("#bgeb").onclick = () => intenta(async () => { await api("bancos/" + b.id, { method: "PUT", body: form("#feb") }); cerrarModal(); toast("Cuenta guardada"); RUTAS.bancos([b.id]); }); });
  $$("[data-bbb]").forEach((x) => x.onclick = () => { const b = S.m.bancos.find((y) => y.id == x.dataset.bbb);
    if (confirm(`¿Borrar la cuenta ${b.nombre} ${b.numero || ""}? También se quita su saldo inicial.`)) intenta(async () => { await api("bancos/" + b.id, { method: "DELETE" }); toast("Cuenta borrada"); RUTAS.bancos([]); }); });
};

// ------------------------------------------------------------------ extractos
RUTAS.extractos = async (p) => {
  await recargarMaestros();
  if (p[0]) return editarExtracto(+p[0], p[1]);
  const lista = await api("extractos");
  marco("Extractos", `<div class="entre"><div><h1>Extractos bancarios</h1><p class="sub">${esInstr() ? "Usted arma el extracto del banco de cada mes y lo publica cuando los aprendices deban conciliar." : "Lo que el banco reporta cada mes. Lo publica el instructor."}</p></div></div>
    ${esInstr() ? `<div class="tarjeta" id="fnx"><h3 style="margin-top:0">Armar un extracto</h3><div class="campos"><div class="campo"><label>Cuenta</label><select id="xb">${optBancos()}</select></div>
      <div class="campo"><label>Mes</label><input type="month" id="xp" value="${mesActual()}"></div></div><button class="btn" id="bxa">Abrir</button></div>` : ""}
    ${lista.length ? `<div class="tabla-env"><table><tr><th>Mes</th><th>Cuenta</th><th class="n">Saldo inicial</th><th>Estado</th><th></th></tr>${lista.map((x) => `<tr><td>${nomMes(x.periodo)}</td><td>${esc(x.banco)}</td><td class="n">${$m(x.saldo_inicial)}</td><td>${x.publicado ? '<span class="etq v">Publicado</span>' : '<span class="etq a">Borrador</span>'}</td>
      <td><a class="btn gris peq" href="#/extractos/${x.banco_id}/${x.periodo}">${esInstr() ? "Editar" : "Ver"}</a> ${puede("conciliacion") ? `<a class="btn sec peq" href="#/conciliacion/${x.banco_id}/${x.periodo}">Conciliar</a>` : ""}</td></tr>`).join("")}</table></div>`
    : `<div class="tarjeta ayuda">${esInstr() ? "Todavía no hay extractos." : "El instructor todavía no ha publicado extractos."}</div>`}`);
  if ($("#bxa")) $("#bxa").onclick = () => location.hash = `#/extractos/${$("#xb").value}/${$("#xp").value}`;
};

async function editarExtracto(bid, per) {
  const b = S.m.bancos.find((x) => x.id === bid);
  const x = await api(`extracto?banco_id=${bid}&periodo=${per}`);
  if (!esInstr()) {
    if (!x) { marco("Extracto", '<div class="aviso">Este extracto no está publicado.</div>'); return; }
    let s = x.saldo_inicial;
    marco("Extracto", `<a class="btn gris" href="#/extractos">← Volver</a><div class="doc-imp" style="margin-top:12px"><div class="cab"><div><b>${esc(b.nombre)}</b><div class="ayuda">${esc(b.tipo || "")} N.º ${esc(b.numero || "")}<br>Titular: ${esc(S.estado.empresa.nombre)}</div></div><div style="text-align:right"><div class="ayuda">Extracto</div><div class="num">${nomMes(per)}</div></div></div>
      <div class="tabla-env"><table><tr><th>Fecha</th><th>Descripción</th><th class="n">Débitos (−)</th><th class="n">Créditos (+)</th><th class="n">Saldo</th></tr><tr><td></td><td>Saldo anterior</td><td></td><td></td><td class="n">${$m(s)}</td></tr>
      ${x.filas.map((f) => { s += f.cred - f.deb; return `<tr><td>${esc(f.fecha)}</td><td>${esc(f.desc)}</td><td class="n">${f.deb ? $m(f.deb) : ""}</td><td class="n">${f.cred ? $m(f.cred) : ""}</td><td class="n">${$m(s)}</td></tr>`; }).join("")}
      <tr class="total"><td colspan="4">Saldo final</td><td class="n">${$m(s)}</td></tr></table></div></div>`);
    return;
  }
  const X = x; X.filas = X.filas || [];
  const pinta = () => {
    let s = nm($("#xsi")?.value ?? X.saldo_inicial);
    $("#xfil").innerHTML = `<tr><th style="width:150px">Fecha</th><th>Descripción</th><th class="n" style="width:140px">Débito (el banco resta)</th><th class="n" style="width:140px">Crédito (el banco suma)</th><th title="Marque si esta fila es un error del banco">¿Error del banco?</th><th class="n">Saldo</th><th></th></tr>` +
      X.filas.map((f, i) => { s += nm(f.cred) - nm(f.deb); return `<tr><td><input type="date" data-i="${i}" data-k="fecha" value="${esc(f.fecha)}"></td><td><input data-i="${i}" data-k="desc" value="${esc(f.desc)}"></td><td><input data-i="${i}" data-k="deb" value="${f.deb || ""}" inputmode="numeric"></td><td><input data-i="${i}" data-k="cred" value="${f.cred || ""}" inputmode="numeric"></td><td style="text-align:center"><input type="checkbox" data-i="${i}" data-k="error" ${f.error ? "checked" : ""} style="width:auto"></td><td class="n">${$m(s)}</td><td><button class="x" data-q="${i}" title="Quitar">×</button></td></tr>`; }).join("") +
      `<tr class="total"><td colspan="5">Saldo final del extracto</td><td class="n">${$m(s)}</td><td></td></tr>`;
    $$("#xfil input").forEach((i) => i.onchange = () => { const f = X.filas[i.dataset.i]; f[i.dataset.k] = i.dataset.k === "error" ? i.checked : ["deb", "cred"].includes(i.dataset.k) ? nm(i.value) : i.value; pinta(); });
    $$("#xfil [data-q]").forEach((q) => q.onclick = () => { X.filas.splice(q.dataset.q, 1); pinta(); });
  };
  marco("Extracto", `<a class="btn gris" href="#/extractos">← Volver</a><h1 style="margin-top:12px">Extracto de ${esc(b.nombre)} · ${nomMes(per)}</h1>
    <p class="sub">Arme lo que reporta el banco. Consejo: traiga los movimientos del libro y luego quite los que el banco aún no ha registrado (consignaciones en tránsito, cheques sin cobrar) y agregue las notas del banco (GMF, cuota de manejo, intereses…). Si incluye un error del banco, márquelo en la columna «¿Error del banco?» (los aprendices no ven esa marca).</p>
    <div class="tarjeta"><div class="campos"><div class="campo"><label>Saldo anterior del extracto</label><input id="xsi" value="${X.saldo_inicial}" inputmode="numeric"></div>
      <div class="campo"><label style="display:flex;gap:8px;align-items:center;color:var(--texto);margin-top:26px"><input type="checkbox" id="xpub" style="width:auto" ${X.publicado ? "checked" : ""}> Publicado (los aprendices lo ven)</label></div></div>
      <div class="acciones"><button class="btn sec" id="xtraer">Traer movimientos del libro</button><button class="btn sec" id="xcargos">Agregar cargos típicos</button><button class="btn gris" id="xadd">+ Fila</button><button class="btn gris" id="xpegar">Pegar desde Excel</button></div>
      <div class="tabla-env"><table id="xfil"></table></div>
      <div class="acciones"><button class="btn" id="xgua">Guardar extracto</button>${X.id ? '<button class="btn rojo" id="xbor" style="margin-left:auto">Borrar</button>' : ""}</div></div>`);
  $("#xsi").onchange = pinta;
  $("#xadd").onclick = () => { X.filas.push({ fecha: per + "-28", desc: "", deb: 0, cred: 0 }); pinta(); };
  $("#xtraer").onclick = () => intenta(async () => { const r = await api(`extracto/sugerir?banco_id=${bid}&periodo=${per}`); X.filas = X.filas.concat(r.filas); if (!X.id) $("#xsi").value = r.saldo_inicial; pinta(); toast(`${r.filas.length} movimientos traídos. Quite los que estén en tránsito.`); });
  $("#xcargos").onclick = () => { const sal = X.filas.reduce((a, f) => a + nm(f.deb), 0); const ult = per + "-" + String(new Date(+per.slice(0, 4), +per.slice(5, 7), 0).getDate()).padStart(2, "0");
    X.filas.push({ fecha: ult, desc: "GMF 4 x 1.000", deb: Math.round(sal * 0.004), cred: 0 }, { fecha: ult, desc: "Cuota de manejo", deb: 18000, cred: 0 }, { fecha: ult, desc: "IVA cuota de manejo", deb: 3420, cred: 0 }); pinta(); };
  $("#xpegar").onclick = () => { modal(`<h2 style="margin-top:0">Pegar desde Excel</h2><p class="ayuda">Copie desde Excel 4 columnas: Fecha (AAAA-MM-DD), Descripción, Débito, Crédito.</p><textarea id="xtx" rows="10"></textarea><div class="acciones"><button class="btn" id="xok">Agregar</button></div>`);
    $("#xok").onclick = () => { $("#xtx").value.split(/\r?\n/).forEach((l) => { const c = l.split("\t"); if (c.length >= 3 && (nm(c[2]) || nm(c[3]))) { let f = c[0].trim(); const m = f.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/); if (m) f = `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`; X.filas.push({ fecha: f, desc: c[1], deb: nm(c[2]), cred: nm(c[3]) }); } }); cerrarModal(); pinta(); }; };
  $("#xgua").onclick = () => intenta(async () => { await api("extracto", { method: "PUT", body: { banco_id: bid, periodo: per, saldo_inicial: nm($("#xsi").value), publicado: $("#xpub").checked, filas: X.filas } }); toast("Extracto guardado"); editarExtracto(bid, per); });
  if ($("#xbor")) $("#xbor").onclick = () => { if (confirm("¿Borrar este extracto?")) intenta(async () => { await api(`extracto?banco_id=${bid}&periodo=${per}`, { method: "DELETE" }); location.hash = "#/extractos"; }); };
  pinta();
}

// ------------------------------------------------------------------ conciliación (manual, por pasos)
const PASOS_C = [["punteo", "1. Punteo"], ["clasificar", "2. Partidas conciliatorias"], ["estado", "3. Estado de conciliación"], ["asiento", "4. Asientos de ajuste"], ["verificar", "5. Verificación"]];

const CLASES = [["", "¿Qué partida es?…"], ["transito", "Consignación en tránsito"], ["pendiente", "Cheque o pago pendiente de cobro"], ["nd", "Nota débito no registrada en libros"], ["nc", "Nota crédito no registrada en libros"], ["error", "Error del banco"], ["empresa", "Error de la empresa (en libros)"]];

const CAMPOS_E = [
  ["extracto", [["saldo_extracto", "Saldo según extracto"], ["transito", "(+) Consignaciones en tránsito"], ["pendientes", "(−) Cheques y pagos pendientes de cobro"], ["errores", "(±) Errores del banco (escriba con signo − si resta)"], ["ajustado_extracto", "= Saldo ajustado"]]],
  ["libros", [["saldo_libros", "Saldo según libros"], ["notas_credito", "(+) Notas crédito no registradas"], ["notas_debito", "(−) Notas débito no registradas"], ["errores_empresa", "(±) Errores de la empresa (escriba con signo − si resta)"], ["ajustado_libros", "= Saldo ajustado"]]]];

RUTAS.conciliacion = async (p) => {
  await recargarMaestros();
  if (!S.m.bancos.length) { marco("Conciliación bancaria", '<div class="aviso">La empresa no tiene cuentas bancarias.</div>'); return; }
  const lista = await api("extractos");
  const bid = +(p[0] || lista[0]?.banco_id || S.m.bancos[0].id), per = p[1] || lista.find((x) => x.banco_id === bid)?.periodo || mesAnterior();
  const R = await api(`conciliacion?banco_id=${bid}&periodo=${per}`);
  const ins = esInstr(), cerrada = R.estado === "cerrada";
  const C = { ok_libro: new Set(R.libro.filter((r) => r.ok).map((r) => r.id)), ok_ext: new Set(R.ext.filter((r) => r.ok).map((r) => r.id)),
    clase: { ...R.clase }, estado_val: { ...R.estado_val }, asiento: R.asiento.length ? R.asiento.map((l) => ({ ...l })) : [{}, {}], verif_val: R.verif_val ?? "" };
  const P = R.pasos || {};
  const okP = (k) => (P[k] || {}).ok;
  const abierto = (k) => ins || PASOS_C.findIndex(([x]) => x === k) === 0 || okP(PASOS_C[PASOS_C.findIndex(([x]) => x === k) - 1][0]) || (k === "verificar" && okP("asiento"));
  marco("Conciliación bancaria", `<div class="entre"><div><h1>Conciliación bancaria</h1><p class="sub">Ustedes hacen el procedimiento. El sistema solo les dice si cada paso está bien o mal, sin darles la respuesta.</p></div>
    <div class="acciones"><select id="cb" style="width:auto">${optBancos(bid)}</select><input type="month" id="cp" value="${per}" style="width:auto"></div></div>
    ${!R.extracto_publicado ? `<div class="aviso">${ins ? `No hay extracto publicado de ${nomMes(per)}. <a href="#/extractos/${bid}/${per}">Ármelo aquí</a>.` : `El instructor todavía no ha publicado el extracto de ${nomMes(per)}.`}</div>` : ""}
    ${cerrada ? '<div class="aviso ok">Esta conciliación está cerrada. ¡Buen trabajo!</div>' : ""}
    ${ins && R.hay_extracto ? `<div class="tarjeta" style="border-color:var(--ambar)"><div class="entre"><b>Vista del instructor</b><div class="acciones" style="margin:0"><button class="btn gris peq" id="csol">Ver / ocultar la solución</button><button class="btn rojo peq" id="crei">Reiniciar el trabajo del grupo</button></div></div>
      <p class="ayuda" style="margin:6px 0 0">${R.tipo_libro === "aprendiz" ? "Está viendo los libros de un aprendiz: lo que haga aquí cambia el trabajo de ese aprendiz." : "Usted también puede hacer los pasos para probar; su avance no cuenta para el grupo."}</p><div id="solbox" class="oculto"></div></div>` : ""}
    <div class="acciones">${PASOS_C.map(([k, t]) => `<span class="etq ${okP(k) ? "v" : abierto(k) ? "a" : ""}">${okP(k) ? "✔ " : ""}${t}</span>`).join("")}<span class="ayuda" id="cgu"></span></div>
    ${equipoHtml(R.equipo, ins)}
    <div id="pasos"></div>`);
  $("#cb").onchange = $("#cp").onchange = () => location.hash = `#/conciliacion/${$("#cb").value}/${$("#cp").value}`;
  if (!R.extracto_publicado && !ins) return;
  let t = null;
  const borrador = (campos) => { $("#cgu").textContent = "Guardando…"; clearTimeout(t); t = setTimeout(() => intenta(async () => {
    const body = { banco_id: bid, periodo: per };
    campos.forEach((k) => body[k] = k.startsWith("ok_") ? [...C[k]] : C[k]);
    await api("conciliacion", { method: "PUT", body }); $("#cgu").textContent = "Borrador guardado"; }), 500); };
  const revisar = (paso) => intenta(async () => {
    clearTimeout(t);
    await api("conciliacion", { method: "PUT", body: { banco_id: bid, periodo: per, ok_libro: [...C.ok_libro], ok_ext: [...C.ok_ext], clase: C.clase, estado_val: C.estado_val, asiento: C.asiento, verif_val: C.verif_val } });
    const r = await api("conciliacion/revisar", { body: { banco_id: bid, periodo: per, paso } });
    if (r.paso_pendiente) { toast("Cambiaron algo de un paso anterior y ya no está bien. Revísenlo de nuevo.", true); return RUTAS.conciliacion([bid, per]); }
    const box = $("#res_" + paso);
    if (paso === "estado") {
      Object.entries(r.detalle.campos).forEach(([k, ok]) => { const i = $(`[data-ev="${k}"]`); if (i) { i.style.borderColor = ok ? "var(--verde)" : "var(--rojo)"; i.nextElementSibling.textContent = ok ? "✔" : "✘"; } });
    }
    const msg = r.ok ? "✔ ¡Correcto! Sigan con el siguiente paso." : paso === "punteo" ? `Todavía hay ${r.detalle.malos} partida(s) mal marcadas o sin marcar. Revisen fecha, valor y si entra o sale.`
      : paso === "clasificar" ? `Hay ${r.detalle.malos} partida(s) sin clasificar o mal clasificadas.` : paso === "estado" ? "Los valores en rojo no están bien. Revisen las partidas y los cálculos."
      : paso === "asiento" ? (r.detalle.msgs || []).join(" ") : "Ese no es el saldo. Miren el libro de bancos después de registrar el ajuste.";
    box.className = "aviso " + (r.ok ? "ok" : "mal"); box.textContent = msg + ` (intento ${r.intentos})`;
    if (r.ok) setTimeout(() => RUTAS.conciliacion([bid, per]), 1100);
  });

  const libroTabla = () => `<tr><th></th><th>Fecha</th><th>Documento</th><th class="n">Entra</th><th class="n">Sale</th></tr>` + R.libro.map((r) => `<tr class="${C.ok_libro.has(r.id) ? "ok" : ""} ${r.prev ? "prev" : ""}">
    <td class="chk"><input type="checkbox" data-l="${r.id}" ${C.ok_libro.has(r.id) ? "checked" : ""} ${cerrada || r.ajuste ? "disabled" : ""}></td><td>${esc(r.fecha.slice(5))}</td><td>${esc(r.doc)}${r.ajuste ? ' <span class="etq v">ajuste</span>' : ""}<div class="ayuda">${esc(r.det)}${r.prev ? " · <b>mes anterior</b>" : ""}</div></td><td class="n">${r.deb ? $m(r.deb) : ""}</td><td class="n">${r.cred ? $m(r.cred) : ""}</td></tr>`).join("") +
    `<tr class="total"><td colspan="3">Saldo en libros</td><td class="n" colspan="2">${$m(R.saldo_libros)}</td></tr>`;
  const extTabla = () => `<tr><th></th><th>Fecha</th><th>Descripción</th><th class="n">Débito</th><th class="n">Crédito</th></tr><tr><td></td><td></td><td class="ayuda">Saldo anterior</td><td></td><td class="n ayuda">${$m(R.ext_ini)}</td></tr>` + R.ext.map((r) => `<tr class="${C.ok_ext.has(r.id) ? "ok" : ""}">
    <td class="chk"><input type="checkbox" data-e="${r.id}" ${C.ok_ext.has(r.id) ? "checked" : ""} ${cerrada ? "disabled" : ""}></td><td>${esc((r.fecha || "").slice(5))}</td><td>${esc(r.desc)}${ins && r.error ? ' <span class="etq r">error del banco</span>' : ""}</td><td class="n">${r.deb ? $m(r.deb) : ""}</td><td class="n">${r.cred ? $m(r.cred) : ""}</td></tr>`).join("") +
    `<tr class="total"><td colspan="3">Saldo según extracto</td><td class="n" colspan="2">${$m(R.saldo_extracto)}</td></tr>`;
  const sinMarcar = () => [...R.libro.filter((r) => !r.ajuste && !C.ok_libro.has(r.id)).map((r) => ({ k: "l" + r.id, lado: "Libro", f: r.fecha, d: `${r.doc} · ${r.det}`, v: r.deb || r.cred, s: r.deb ? "entra" : "sale" })),
    ...R.ext.filter((r) => !C.ok_ext.has(r.id)).map((r) => ({ k: "e" + r.id, lado: "Extracto", f: r.fecha, d: r.desc, v: r.deb || r.cred, s: r.deb ? "débito" : "crédito" }))];
  const bloque = (k, titulo, cuerpo, ayuda) => `<div class="tarjeta" id="p_${k}" ${abierto(k) ? "" : 'style="opacity:.55"'}><div class="entre"><h3 style="margin:0">${okP(k) ? "✔ " : ""}${titulo}</h3>${okP(k) ? '<span class="etq v">Correcto</span>' : ""}</div>
    ${abierto(k) ? `<p class="ayuda">${ayuda}</p>${cuerpo}${cerrada ? "" : `<div class="acciones"><button class="btn" data-rev="${k}">Revisar este paso</button></div>`}<div id="res_${k}"></div>` : '<p class="ayuda">Se abre cuando el paso anterior esté correcto.</p>'}</div>`;
  const optsCta = '<option value="">Cuenta…</option>' + `<option value="banco:${bid}">${esc(S.m.bancos.find((b) => b.id === bid).cuenta)} Bancos · ${esc(S.m.bancos.find((b) => b.id === bid).nombre)}</option>` + S.m.cuentas.filter((c) => !/^1110|^1120/.test(c.codigo)).map((c) => `<option value="${c.codigo}">${c.codigo} ${esc(c.nombre)}</option>`).join("") + (typeof optPuc === "function" ? optPuc(/^(?!1110|1120)/) : "");

  const pinta = () => {
    const sm = sinMarcar();
    $("#pasos").innerHTML =
      bloque("punteo", "Paso 1 · Punteo", `<div class="conc"><div><h3>Libro de bancos (la empresa)</h3><div class="tabla-env"><table id="cl">${libroTabla()}</table></div></div><div><h3>Extracto (el banco)</h3><div class="tabla-env"><table id="ce">${extTabla()}</table></div></div></div>`,
        "Comparen uno por uno: marquen en los dos lados cada movimiento que aparece tanto en el libro como en el extracto. Lo que entra en libros (débito) aparece como crédito en el extracto, y lo que sale en libros aparece como débito en el extracto. Lo que quede sin marcar son las partidas conciliatorias. Si un movimiento está en los dos lados pero con distinto valor (por ejemplo una consignación mal digitada), NO lo marquen: es un error y se clasifica en el paso 2.") +
      bloque("clasificar", "Paso 2 · Partidas conciliatorias", sm.length ? `<div class="tabla-env"><table><tr><th>Dónde</th><th>Fecha</th><th>Detalle</th><th class="n">Valor</th><th>¿Qué partida es?</th></tr>${sm.map((r) => `<tr><td>${r.lado}</td><td>${esc((r.f || "").slice(5))}</td><td>${esc(r.d)}</td><td class="n">${$m(r.v)} <span class="ayuda">${r.s}</span></td>
        <td><select data-cl="${r.k}" ${cerrada ? "disabled" : ""}>${CLASES.map(([v, tx]) => `<option value="${v}" ${C.clase[r.k] === v ? "selected" : ""}>${tx}</option>`).join("")}</select></td></tr>`).join("")}</table></div>` : '<p>No quedaron partidas sin puntear.</p>',
        "Estas son las partidas que dejaron sin marcar. Digan qué es cada una: ¿algo que la empresa registró y el banco todavía no, algo que el banco registró y la empresa no, un error del banco o un error de la empresa? Si es un error de la empresa, clasifiquen las dos líneas (la del libro y la del extracto) como «Error de la empresa».") +
      bloque("estado", "Paso 3 · Estado de conciliación", `<div class="estado-c">${CAMPOS_E.map(([lado, cs]) => `<div class="tarjeta" style="margin:0"><h3 style="margin-top:0">Partiendo ${lado === "extracto" ? "del extracto" : "de los libros"}</h3>
        ${cs.map(([k, tx]) => `<div class="renglon ${k.startsWith("ajustado") ? "fuerte" : ""}" style="align-items:center"><span>${tx}</span><span style="display:flex;gap:6px;align-items:center"><input data-ev="${k}" value="${C.estado_val[k] ?? ""}" inputmode="numeric" style="width:150px;text-align:right" ${cerrada ? "disabled" : ""}><b style="width:14px"></b></span></div>`).join("")}</div>`).join("")}</div>`,
        "Armen el estado de conciliación con sus propios cálculos. Escriban los valores en pesos, sin puntos ni signo $ (por ejemplo 700000). Si una casilla no aplica, escriban 0. Los dos saldos ajustados deben dar igual.") +
      bloque("asiento", "Paso 4 · Asientos de ajuste", (R.nb_numero ? `<div class="aviso ok">El asiento ya quedó registrado en sus libros con <a href="#/doc/${R.nb_doc}">${esc(R.nb_numero)}</a>.</div>` : "") +
        `<div class="tabla-env"><table id="casi"><tr><th>Cuenta</th><th>Detalle</th><th class="n" style="width:140px">Débito</th><th class="n" style="width:140px">Crédito</th><th></th></tr>${C.asiento.map((l, i) => `<tr><td><select data-a="${i}" data-k="cuenta">${optsCta.replace(`value="${l.cuenta || "@@"}"`, `value="${l.cuenta}" selected`)}</select></td>
          <td><input data-a="${i}" data-k="concepto" value="${esc(l.concepto || "")}"></td><td><input data-a="${i}" data-k="debito" value="${l.debito || ""}" inputmode="numeric"></td><td><input data-a="${i}" data-k="credito" value="${l.credito || ""}" inputmode="numeric"></td><td><button class="x" data-aq="${i}">×</button></td></tr>`).join("")}
          <tr class="total"><td colspan="2">Sumas</td><td class="n" id="asd"></td><td class="n" id="asc"></td><td></td></tr></table></div><div class="acciones"><button class="btn gris peq" id="aadd">+ Línea</button></div>
          ${okP("asiento") && !cerrada && !R.nb_numero ? '<div class="aviso ok">El asiento está bien. Ahora regístrelo en sus libros.</div><button class="btn sec" id="areg">Registrar el asiento en libros</button>' : ""}`,
        "Escriban el asiento que la empresa debe hacer por lo que el banco registró y ella no (gastos bancarios, GMF, intereses…). Escojan la cuenta de cada línea; la cuenta del banco es la primera de la lista. Los errores de la empresa SÍ se corrigen aquí, por la diferencia (no se anula el documento). Los errores del banco no se registran: se le piden al banco. Si no hay nada que ajustar, dejen el asiento vacío y revisen.") +
      bloque("verificar", "Paso 5 · Verificación", `<div class="renglon" style="align-items:center"><span>¿Cuál es ahora el saldo del banco en los libros de la empresa? (Míralo en <a href="#/bancos/${bid}">el libro de bancos</a>)</span><input id="cver" value="${C.verif_val ?? ""}" inputmode="numeric" style="width:170px;text-align:right" ${cerrada ? "disabled" : ""}></div>
        ${okP("verificar") && !cerrada ? ('<div class="acciones"><button class="btn sec" id="ccer">Cerrar mi conciliación</button></div>' + (R.equipo.completa || ins ? ""
          : `<div class="aviso ok">Usted ya terminó. La del grupo queda completa cuando todos los integrantes terminen en sus libros. Faltan: ${esc(R.equipo.integrantes.filter((m) => m.hechos < 5).map((m) => m.nombre).join(", "))}.</div>`)) : ""}`,
        "Después de registrar los ajustes, el saldo de libros debe ser igual al saldo ajustado del paso 3.");
    $$("[data-l]").forEach((c) => c.onchange = () => { c.checked ? C.ok_libro.add(+c.dataset.l) : C.ok_libro.delete(+c.dataset.l); c.closest("tr").classList.toggle("ok", c.checked); borrador(["ok_libro", "ok_ext"]); });
    $$("[data-e]").forEach((c) => c.onchange = () => { c.checked ? C.ok_ext.add(c.dataset.e) : C.ok_ext.delete(c.dataset.e); c.closest("tr").classList.toggle("ok", c.checked); borrador(["ok_libro", "ok_ext"]); });
    $$("[data-cl]").forEach((s) => s.onchange = () => { C.clase[s.dataset.cl] = s.value; borrador(["clase"]); });
    $$("[data-ev]").forEach((i) => i.oninput = () => { C.estado_val[i.dataset.ev] = i.value === "" ? "" : (/^-/.test(i.value.trim()) ? -nm(i.value.replace("-", "")) : nm(i.value)); borrador(["estado_val"]); });
    const sumas = () => { if (!$("#asd")) return; $("#asd").textContent = $m(C.asiento.reduce((s, l) => s + nm(l.debito), 0)); $("#asc").textContent = $m(C.asiento.reduce((s, l) => s + nm(l.credito), 0)); };
    $$("[data-a]").forEach((i) => (i.tagName === "SELECT" ? i.onchange = null : 0, i[i.tagName === "SELECT" ? "onchange" : "oninput"] = () => { const v = i.dataset.k === "debito" || i.dataset.k === "credito" ? nm(i.value) : i.value; C.asiento[i.dataset.a][i.dataset.k] = v; sumas(); borrador(["asiento"]); }));
    $$("[data-aq]").forEach((b) => b.onclick = () => { C.asiento.splice(b.dataset.aq, 1); pinta(); borrador(["asiento"]); });
    if ($("#aadd")) $("#aadd").onclick = () => { C.asiento.push({}); pinta(); };
    sumas();
    if ($("#cver")) $("#cver").oninput = (e) => { C.verif_val = nm(e.target.value); borrador(["verif_val"]); };
    $$("[data-rev]").forEach((b) => b.onclick = () => revisar(b.dataset.rev));
    if ($("#areg")) $("#areg").onclick = () => { if (confirm("¿Registrar este asiento en los libros? Después ya no se puede cambiar.")) intenta(async () => { const r = await api("conciliacion/registrar", { body: { banco_id: bid, periodo: per } }); toast(`Asiento registrado en ${r.numero}`); RUTAS.conciliacion([bid, per]); }); };
    if ($("#ccer")) $("#ccer").onclick = () => intenta(async () => { await api("conciliacion", { method: "PUT", body: { banco_id: bid, periodo: per, estado: "cerrada" } }); toast("Conciliación cerrada"); RUTAS.conciliacion([bid, per]); });
  };
  pinta();
  if ($("#crei")) $("#crei").onclick = () => { if (confirm("¿Borrar todo el trabajo del grupo en esta conciliación? Si registraron el asiento de ajuste, se anula.")) intenta(async () => { await api("conciliacion/reiniciar", { body: { banco_id: bid, periodo: per } }); toast("Conciliación reiniciada"); RUTAS.conciliacion([bid, per]); }); };
  if ($("#csol")) $("#csol").onclick = () => {
    const box = $("#solbox"); box.classList.toggle("oculto"); const s = R.solucion; if (!s) { box.innerHTML = '<p class="ayuda">Sin extracto.</p>'; return; }
    const nomCl = Object.fromEntries(CLASES);
    box.innerHTML = `<h3>Solución</h3><p class="ayuda">Punteo correcto: ${s.ok_libro.length} partidas del libro con ${s.ok_ext.length} del extracto.</p>
      <div class="tabla-env"><table><tr><th>Partida conciliatoria</th><th>Clase</th></tr>${Object.entries(s.clase).map(([k, v]) => { const r = k[0] === "l" ? R.libro.find((x) => "l" + x.id === k) : R.ext.find((x) => "e" + x.id === k); return `<tr><td>${esc(r ? (r.doc || r.desc) + " · " + $m(r.deb || r.cred) : k)}</td><td>${nomCl[v]}</td></tr>`; }).join("")}</table></div>
      <div class="estado-c" style="margin-top:10px">${CAMPOS_E.map(([lado, cs]) => `<div>${cs.map(([k, tx]) => `<div class="renglon"><span>${tx}</span><span>${$m(s.estado[k])}</span></div>`).join("")}</div>`).join("")}</div>
      <p class="ayuda">Notas a registrar: ${s.notas.map((n) => `${esc(n.desc)} ${$m(n.deb || n.cred)} (${n.deb ? "débito" : "crédito"})`).join(" · ") || "ninguna"}</p>`;
  };
  if (ins) $$(".tarjeta[id^=p_]").forEach((x) => x.style.opacity = 1);
  $$("[data-reiu]").forEach((b) => b.onclick = () => { if (confirm(`¿Borrar el trabajo de ${b.dataset.n} en esta conciliación?`)) intenta(async () => { await api("conciliacion/reiniciar", { body: { banco_id: bid, periodo: per, usuario_id: +b.dataset.reiu } }); toast("Trabajo reiniciado"); RUTAS.conciliacion([bid, per]); }); });
};

const NOM_PASO = { punteo: "Punteo", clasificar: "Partidas", estado: "Estado", asiento: "Asiento", verificar: "Verificación" };

function equipoHtml(eq, ins) {
  if (!eq || !eq.total) return ins ? '<div class="aviso">Esta empresa todavía no tiene aprendices. Cree sus usuarios en «Usuarios de la empresa».</div>' : "";
  return `<div class="tarjeta"><div class="entre"><h3 style="margin:0">Avance del equipo</h3><span class="etq ${eq.completa ? "v" : "a"}">${eq.completos} de ${eq.total} terminaron</span></div>
    <p class="ayuda">Cada integrante registra los documentos y hace los 5 pasos en sus propios libros. La conciliación del grupo queda completa solo cuando todos terminan.</p>
    <div class="tabla-env"><table><tr><th>Integrante</th>${PASOS_C.map(([k]) => `<th style="text-align:center">${NOM_PASO[k]}</th>`).join("")}<th class="n" title="Documentos que registró este integrante en el mes">Documentos del mes</th>${ins ? "<th></th>" : ""}</tr>
    ${eq.integrantes.map((m) => `<tr><td>${esc(m.nombre)} <span class="ayuda">${esc(m.cargo || "")}</span></td>${PASOS_C.map(([k]) => { const x = m.pasos[k]; return `<td style="text-align:center">${x.ok ? '<span class="etq v">✔</span>' : x.intentos ? '<span class="etq a">en curso</span>' : "—"}${x.intentos ? `<div class="ayuda">${x.intentos} int.</div>` : ""}</td>`; }).join("")}
      <td class="n">${m.documentos}</td>${ins ? `<td><button class="btn gris peq" data-reiu="${m.id}" data-n="${esc(m.nombre)}">Reiniciar</button></td>` : ""}</tr>`).join("")}</table></div></div>`;
}

// ------------------------------------------------------------------ saldos iniciales
async function saldosIniciales(tabs) {
  const r = await api("saldos_iniciales");
  const val = Object.fromEntries(r.lineas.map((l) => [l.clave, l]));
  const filas = [...S.m.bancos.map((b) => ({ clave: "banco:" + b.id, cod: b.cuenta, nom: `${b.nombre} ${b.numero || ""} (cuenta bancaria)`, nat: "D" })),
    ...S.m.cuentas.filter((c) => !["111005", "112005", "310505"].includes(c.codigo) || (val[c.codigo] && c.codigo !== "310505")).map((c) => ({ clave: c.codigo, cod: c.codigo, nom: c.nombre, nat: c.naturaleza }))];
  const ed = puede("contab");
  const inp = (f, k) => `<input data-si="${f.clave}" data-k="${k}" value="${val[f.clave]?.[k] || ""}" inputmode="numeric" style="text-align:right" ${ed ? "" : "disabled"}>`;
  marco("Contabilidad", `<h1>Contabilidad</h1><div class="acciones">${tabs.map(([k, t]) => `<a class="btn ${k === "saldos" ? "" : "gris"} peq" href="#/contabilidad/${k}">${t}</a>`).join("")}</div>
    <div class="tarjeta" id="fsi"><p class="ayuda" style="margin-top:0">Escriba con qué saldo empieza cada cuenta. Las de naturaleza débito (activos, gastos) van en Débito; las de naturaleza crédito (pasivos, patrimonio) en Crédito.
      La diferencia queda en 310505 Capital (aporte de los socios). Al guardar se reemplaza el comprobante de saldos iniciales.</p>
      <div class="campos"><div class="campo"><label>Fecha de los saldos iniciales</label><input type="date" name="fecha" value="${esc(r.fecha)}" ${ed ? "" : "disabled"}></div><div class="campo"><label>Buscar cuenta</label><input id="sibus" placeholder="código o nombre"></div>${ed ? '<div class="campo" style="align-self:end"><button class="btn sec" id="bsib">+ Agregar cuenta bancaria</button></div>' : ""}</div>
      ${S.m.bancos.length ? "" : '<div class="aviso">Todavía no hay cuentas bancarias. Créela con «+ Agregar cuenta bancaria» y luego escriba aquí su saldo inicial.</div>'}
      ${r.inventario_productos ? `<div class="aviso">El inventario inicial de los productos (${$m(r.inventario_productos)}) ya está registrado aparte, al crear cada producto. No lo repita en 143505.</div>` : ""}
      <div class="tabla-env" style="max-height:60vh;overflow:auto"><table id="tsi"><tr><th>Cuenta</th><th>Nombre</th><th class="n" style="width:150px">Débito</th><th class="n" style="width:150px">Crédito</th></tr>
      ${filas.map((f) => `<tr data-busca="${esc((f.cod + " " + f.nom).toLowerCase())}"><td>${esc(f.cod)}</td><td>${esc(f.nom)}</td><td>${inp(f, "debito")}</td><td>${inp(f, "credito")}</td></tr>`).join("")}</table></div>
      <div class="renglon"><span>Total débitos</span><b id="sid"></b></div><div class="renglon"><span>Total créditos</span><b id="sic"></b></div><div class="renglon fuerte"><span>310505 Capital (la diferencia)</span><b id="sik"></b></div>
      ${ed ? '<div class="acciones"><button class="btn" id="bsi">Guardar saldos iniciales</button></div>' : ""}</div>`);
  const sum = () => { let d = 0, c = 0; $$("[data-si]").forEach((i) => { if (i.dataset.k === "debito") d += nm(i.value); else c += nm(i.value); }); $("#sid").textContent = $m(d); $("#sic").textContent = $m(c); $("#sik").textContent = d >= c ? `${$m(d - c)} crédito` : `${$m(c - d)} débito`; };
  $$("[data-si]").forEach((i) => i.oninput = sum); sum();
  if ($("#bsib")) $("#bsib").onclick = () => { modal(`<h2 style="margin-top:0">Nueva cuenta bancaria</h2><div id="fb"><div class="campos">
    <div class="campo"><label>Banco</label><input name="nombre"></div><div class="campo"><label>Número</label><input name="numero"></div>
    <div class="campo"><label>Tipo</label><select name="tipo" id="btipo"><option>Cuenta corriente</option><option>Cuenta de ahorros</option></select></div>
    <div class="campo"><label>Cuenta PUC</label><select name="cuenta" id="bcta"><option value="111005">111005 Bancos</option><option value="112005">112005 Cuentas de ahorro</option></select></div></div>
    <p class="ayuda">El saldo inicial de la cuenta lo escribe después en la tabla de saldos iniciales.</p>
    <button class="btn" id="bgb">Crear cuenta</button></div>`);
    $("#btipo").onchange = (e) => $("#bcta").value = e.target.value.includes("ahorro") ? "112005" : "111005";
    $("#bgb").onclick = () => intenta(async () => { const d = form("#fb"); d.saldo_inicial = 0; await api("bancos", { body: d }); cerrarModal(); toast("Cuenta bancaria creada: escriba su saldo"); await recargarMaestros(); saldosIniciales(tabs); }); };
  $("#sibus").oninput = (ev) => { const q = ev.target.value.toLowerCase().trim(); $$("#tsi tr[data-busca]").forEach((tr) => tr.style.display = !q || tr.dataset.busca.includes(q) ? "" : "none"); };
  if ($("#bsi")) $("#bsi").onclick = () => intenta(async () => {
    const L = {}; $$("[data-si]").forEach((i) => { (L[i.dataset.si] ||= { clave: i.dataset.si })[i.dataset.k] = nm(i.value); });
    await api("saldos_iniciales", { method: "PUT", body: { fecha: $("#fsi [name=fecha]").value, lineas: Object.values(L).filter((l) => l.debito || l.credito) } });
    toast("Saldos iniciales guardados"); await recargarMaestros(); saldosIniciales(tabs);
  });
}

// ------------------------------------------------------------------ contabilidad
RUTAS.contabilidad = async (p) => {
  await recargarMaestros();
  const tab = p[0] || "diario";
  const tabs = [["diario", "Libro diario"], ["balance", "Balance de prueba"], ["saldos", "Saldos iniciales"], ["comprobante", "Comprobante contable"], ["puc", "Plan de cuentas"]];
  if (tab === "saldos") return saldosIniciales(tabs);
  let html = "";
  if (tab === "diario") {
    const desde = p[1] || mesAnterior() + "-01", hasta = p[2] || hoy();
    const r = await api(`libro_diario?desde=${desde}&hasta=${hasta}`);
    let ult = null;
    html = `<div class="acciones"><label style="margin:0">Desde</label><input type="date" id="dd" value="${desde}" style="width:auto"><label style="margin:0">Hasta</label><input type="date" id="dh" value="${hasta}" style="width:auto"></div>
      <div class="tabla-env"><table><tr><th>Fecha</th><th>Doc.</th><th>Cuenta</th><th>Detalle</th><th class="n">Débito</th><th class="n">Crédito</th></tr>
      ${r.map((a) => { const nuevo = a.documento_id !== ult; ult = a.documento_id; return `<tr ${nuevo ? 'style="border-top:2px solid var(--borde)"' : ""}><td>${nuevo ? esc(a.fecha) : ""}</td><td>${nuevo ? `<a href="#/doc/${a.documento_id}">${esc(a.numero)}</a>` : ""}</td><td>${esc(a.cuenta)} <span class="ayuda">${esc(a.cuenta_nombre || "")}${a.banco ? " · " + esc(a.banco) : ""}</span></td><td class="ayuda">${esc(a.concepto)}</td><td class="n">${a.debito ? $m(a.debito) : ""}</td><td class="n">${a.credito ? $m(a.credito) : ""}</td></tr>`; }).join("")}
      <tr class="total"><td colspan="4">Totales</td><td class="n">${$m(r.reduce((s, a) => s + a.debito, 0))}</td><td class="n">${$m(r.reduce((s, a) => s + a.credito, 0))}</td></tr></table></div>`;
  } else if (tab === "balance") {
    const r = await api("balance");
    const td = r.reduce((s, a) => s + a.debitos, 0), tc = r.reduce((s, a) => s + a.creditos, 0);
    html = `<div class="tabla-env"><table><tr><th>Cuenta</th><th>Nombre</th><th class="n">Débitos</th><th class="n">Créditos</th><th class="n">Saldo débito</th><th class="n">Saldo crédito</th></tr>
      ${r.map((a) => { const s = a.debitos - a.creditos; return `<tr><td>${esc(a.cuenta)}</td><td>${esc(a.nombre || "")}</td><td class="n">${$m(a.debitos)}</td><td class="n">${$m(a.creditos)}</td><td class="n">${s > 0 ? $m(s) : ""}</td><td class="n">${s < 0 ? $m(-s) : ""}</td></tr>`; }).join("")}
      <tr class="total"><td colspan="2">Sumas iguales</td><td class="n">${$m(td)}</td><td class="n">${$m(tc)}</td><td class="n">${$m(r.reduce((s, a) => s + Math.max(0, a.debitos - a.creditos), 0))}</td><td class="n">${$m(r.reduce((s, a) => s + Math.max(0, a.creditos - a.debitos), 0))}</td></tr></table></div>`;
  } else if (tab === "comprobante") {
    if (!puede("contab")) html = '<div class="aviso">Su cargo no permite registrar comprobantes.</div>';
    else html = `<div class="tarjeta" id="fcc"><p class="ayuda" style="margin-top:0">Para registros que no son ventas, compras, cobros ni pagos: depreciaciones, nómina, ajustes, correcciones.</p><div class="campos">
      <div class="campo"><label>Fecha</label><input type="date" name="fecha" value="${hoy()}"></div><div class="campo"><label>Concepto general</label><input name="concepto"></div><div class="campo"><label>Referencia</label><input name="referencia"></div></div>
      <div class="tabla-env"><table id="ccl"><tr><th>Cuenta</th><th>Detalle</th><th class="n" style="width:140px">Débito</th><th class="n" style="width:140px">Crédito</th><th></th></tr></table></div>
      <div class="acciones"><button class="btn gris peq" id="ccadd">+ Línea</button><span id="ccsum" class="ayuda"></span></div><button class="btn" id="ccg">Guardar comprobante</button></div>`;
  } else {
    html = `${puede("contab") ? `<div class="tarjeta" id="fpuc"><div class="campos"><div class="campo"><label>Código</label><input name="codigo" inputmode="numeric"></div><div class="campo"><label>Nombre</label><input name="nombre"></div></div><button class="btn" id="bpuc">Agregar o renombrar cuenta</button></div>` : ""}
      <div class="tabla-env"><table><tr><th>Código</th><th>Nombre</th><th>Naturaleza</th>${puede("contab") ? "<th></th>" : ""}</tr>${S.m.cuentas.map((c) => `<tr><td>${c.codigo}</td><td>${esc(c.nombre)}</td><td>${c.naturaleza === "D" ? "Débito" : "Crédito"}</td>${puede("contab") ? `<td><button class="x" data-cb="${c.codigo}" title="Borrar">×</button></td>` : ""}</tr>`).join("")}</table></div>`;
  }
  marco("Contabilidad", `<h1>Contabilidad</h1><div class="acciones">${tabs.map(([k, t]) => `<a class="btn ${k === tab ? "" : "gris"} peq" href="#/contabilidad/${k}">${t}</a>`).join("")}</div>${html}`);
  if (tab === "diario") { const ir = () => location.hash = `#/contabilidad/diario/${$("#dd").value}/${$("#dh").value}`; $("#dd").onchange = ir; $("#dh").onchange = ir; }
  if (tab === "puc") $$("[data-cb]").forEach((b) => b.onclick = () => { if (confirm(`¿Borrar la cuenta ${b.dataset.cb}?`)) intenta(async () => { await api("cuentas/" + b.dataset.cb, { method: "DELETE" }); toast("Cuenta borrada"); RUTAS.contabilidad(["puc"]); }); });
  if (tab === "puc" && $("#bpuc")) $("#bpuc").onclick = () => intenta(async () => { await api("cuentas", { body: form("#fpuc") }); toast("Cuenta guardada"); RUTAS.contabilidad(["puc"]); });
  if (tab === "comprobante" && $("#ccg")) {
    const opts = '<option value="">Cuenta…</option>' + S.m.bancos.map((b) => `<option value="banco:${b.id}">${b.cuenta} ${esc(b.nombre)} ${esc(b.numero || "")}</option>`).join("") + S.m.cuentas.map((c) => `<option value="${c.codigo}">${c.codigo} ${esc(c.nombre)}</option>`).join("") + (typeof optPuc === "function" ? optPuc() : "");
    const sum = () => { let d = 0, c = 0; $$("#ccl tr").slice(1).forEach((tr) => { d += nm($("[data-k=debito]", tr).value); c += nm($("[data-k=credito]", tr).value); }); $("#ccsum").innerHTML = `Débitos ${$m(d)} · Créditos ${$m(c)} ${Math.round(d) === Math.round(c) && d ? '<span class="etq v">Cuadra</span>' : '<span class="etq a">No cuadra</span>'}`; };
    const add = () => { const tr = document.createElement("tr"); tr.innerHTML = `<td><select data-k="cuenta">${opts}</select></td><td><input data-k="concepto"></td><td><input data-k="debito" inputmode="numeric"></td><td><input data-k="credito" inputmode="numeric"></td><td><button class="x">×</button></td>`; $("#ccl").appendChild(tr); $$("input", tr).forEach((i) => i.oninput = sum); $(".x", tr).onclick = () => { tr.remove(); sum(); }; };
    $("#ccadd").onclick = add; add(); add(); sum();
    $("#ccg").onclick = () => intenta(async () => { const d = form("#fcc"); d.lineas = $$("#ccl tr").slice(1).map((tr) => ({ cuenta: $("[data-k=cuenta]", tr).value, concepto: $("[data-k=concepto]", tr).value, debito: nm($("[data-k=debito]", tr).value), credito: nm($("[data-k=credito]", tr).value) }));
      const r = await api("documentos/CC", { body: d }); toast(`${r.numero} guardado`); location.hash = "#/doc/" + r.id; });
  }
};

// ------------------------------------------------------------------ usuarios
// clave visible (solo instructor): celda con la clave actual del aprendiz, oculta hasta oprimir 👁
const celdaClaveVer = (cv, id, cls) => cv[id] ? `<td style="white-space:nowrap"><code data-cv="${esc(cv[id])}">••••••</code> <button class="${cls}" data-ojo title="Ver u ocultar la clave">👁</button></td>`
  : `<td class="ayuda muted" title="Las claves de antes están cifradas. Se verá apenas el aprendiz vuelva a entrar o cuando usted le ponga una clave nueva.">Se verá cuando vuelva a entrar</td>`;

function activarOjos() {
  const ver = (c, si) => { c.textContent = si ? c.dataset.cv : "••••••"; c.dataset.vis = si ? "1" : ""; };
  document.querySelectorAll("[data-ojo]").forEach((b) => b.onclick = () => { const c = b.parentElement.querySelector("[data-cv]"); ver(c, !c.dataset.vis); });
  document.querySelectorAll("[data-ojotodos]").forEach((b) => b.onclick = () => { const cs = [...document.querySelectorAll("[data-cv]")]; const si = cs.some((c) => !c.dataset.vis); cs.forEach((c) => ver(c, si)); });
}

RUTAS.usuarios = async () => {
  const us = await api("usuarios");
  const cv = null; // Etapa 2: ya no se ven las contraseñas
  const cargos = S.m.cargos;
  const DESC = { administrador: "todo, y crea usuarios", contador: "todo menos usuarios", auxiliar: "todo menos usuarios", cajero: "POS, recibos y consignaciones", vendedor: "ventas, POS y datos" };
  marco("Usuarios de la empresa", `<h1>Usuarios de ${esc(S.estado.empresa.nombre)}</h1><p class="sub">Cada aprendiz del Grupo Colaborativo entra con su propio usuario y trabaja en sus propios libros de la empresa, que empiezan como copia de la plantilla. Todos pueden registrar todo; el administrador además crea usuarios.</p>
    <div class="tarjeta" id="fu"><h3 style="margin-top:0">Nuevo usuario</h3><div class="campos"><div class="campo"><label>Nombre del aprendiz</label><input name="nombre"></div>
      <div class="campo"><label>Usuario (para entrar)</label><input name="username" autocapitalize="none" placeholder="ej. ana.perez"></div>
      <div class="campo"><label>Clave inicial</label><input name="password" value="${Math.random().toString(36).slice(2, 8)}"></div>
      <div class="campo"><label>Cargo</label><select name="cargo">${cargos.map((c) => `<option value="${c}" ${c === "contador" ? "selected" : ""}>${c} (${DESC[c] || ""})</option>`).join("")}</select></div></div>
      <button class="btn" id="bgu">Crear usuario</button></div>
    ${us.length ? `<div class="tabla-env"><table><tr><th>Nombre</th><th>Usuario</th>${cv ? '<th style="white-space:nowrap">Clave actual <button class="btn gris peq" data-ojotodos title="Ver u ocultar todas">👁 todas</button></th>' : ""}<th>Cargo</th><th>Estado</th><th>Último ingreso</th><th class="n" title="Documentos que registró en sus libros">Documentos</th><th></th></tr>
      ${us.map((u) => `<tr><td>${esc(u.nombre)}</td><td><code>${esc(u.username)}</code></td>${cv ? celdaClaveVer(cv, u.id, "btn gris peq") : ""}<td><select data-cargo="${u.id}" style="width:auto">${cargos.map((c) => `<option ${c === u.cargo ? "selected" : ""}>${c}</option>`).join("")}</select></td>
      <td>${u.activo ? '<span class="etq v">Activo</span>' : '<span class="etq r">Inactivo</span>'}</td><td class="ayuda">${esc(u.ultimo || "nunca")}</td><td class="n">${u.documentos || 0}</td>
      <td style="white-space:nowrap">${esInstr() ? `<button class="btn gris peq" data-verl="${u.id}">Ver sus libros</button> <button class="btn peq" data-como="${u.id}">✏️ Entrar como este aprendiz</button> ${u.libro_id ? `<button class="btn gris peq" data-reil="${u.id}" data-n="${esc(u.nombre)}">Reiniciar libros</button> ` : ""}` : ""}<button class="btn gris peq" data-clave="${u.id}" data-n="${esc(u.nombre)}">Restablecer clave</button> <button class="btn gris peq" data-act="${u.id}" data-v="${u.activo ? 0 : 1}">${u.activo ? "Desactivar" : "Activar"}</button> <button class="x" data-bor="${u.id}" title="Borrar">×</button></td></tr>`).join("")}</table></div>`
    : '<div class="tarjeta ayuda">Esta empresa todavía no tiene usuarios.</div>'}
    <p class="ayuda">Los aprendices entran en esta misma dirección: <b>${esc(location.origin + location.pathname)}</b></p>`);
  $("#fu").insertAdjacentHTML("beforebegin", `<div class="aviso ok">Los aprendices también pueden crear su propio usuario: en la pantalla de entrada oprimen «Crear mi usuario» y escriben el código <b class="num" style="letter-spacing:2px">${esc(S.estado.empresa.codigo || "")}</b>. Aquí puede ponerle una clave nueva a quien la olvide.</div>`);
  $("#bgu").onclick = () => intenta(async () => { const d = form("#fu"); await api("usuarios", { body: d }); modal(`<h2 style="margin-top:0">Usuario creado</h2><p>Entréguele estos datos al aprendiz:</p><div class="tarjeta"><div class="renglon"><span>Dirección</span><b>${esc(location.origin + location.pathname)}</b></div><div class="renglon"><span>Usuario</span><b>${esc(d.username.toLowerCase().replace(/\s+/g, ""))}</b></div><div class="renglon"><span>Clave</span><b>${esc(d.password)}</b></div></div>`); RUTAS.usuarios(); });
  $$("[data-verl]").forEach((b) => b.onclick = () => intenta(async () => { await api("instructor/libro", { body: { libro: b.dataset.verl } }); location.hash = "#/"; await iniciar(); }));
  $$("[data-reil]").forEach((b) => b.onclick = () => { if (confirm(`¿Reiniciar los libros de ${b.dataset.n}? Se borra todo lo que registró y vuelve a empezar desde la plantilla.`)) intenta(async () => { await api("instructor/reiniciar", { body: { usuario_id: +b.dataset.reil } }); toast("Libros reiniciados"); RUTAS.usuarios(); }); });
  $$("[data-cargo]").forEach((s) => s.onchange = () => intenta(async () => { await api("usuarios/" + s.dataset.cargo, { method: "PUT", body: { cargo: s.value } }); toast("Cargo actualizado"); }));
  $$("[data-act]").forEach((b) => b.onclick = () => intenta(async () => { await api("usuarios/" + b.dataset.act, { method: "PUT", body: { activo: +b.dataset.v } }); RUTAS.usuarios(); }));
  $$("[data-clave]").forEach((b) => b.onclick = () => restablecerClave("api/usuarios/" + b.dataset.clave, b.dataset.n, () => RUTAS.usuarios()));
  activarOjos();
  $$("[data-bor]").forEach((b) => b.onclick = () => { if (confirm("¿Borrar este usuario? Sus documentos se conservan.")) intenta(async () => { await api("usuarios/" + b.dataset.bor, { method: "DELETE" }); RUTAS.usuarios(); }); });
};

RUTAS.unirme = async () => {
  const e = S.estado.empresa;
  marco(e ? "Cambiar de empresa" : "Entrar a mi empresa", `<h1>${e ? "Cambiar de empresa" : "Entrar a mi empresa"}</h1>
    <p class="sub">${e ? `Hoy está en <b>${esc(e.nombre)}</b>. Escriba el código de la otra empresa. Lo que ya registró se queda en ${esc(e.nombre)}.` : "Su usuario todavía no está en ninguna empresa. Escriba el código de 6 letras de la empresa de su Grupo Colaborativo (se lo da el instructor)."}</p>
    <div class="tarjeta" id="fun" style="max-width:420px"><div class="campo"><label>Código de la empresa</label><input name="codigo" maxlength="8" autocapitalize="characters" style="text-transform:uppercase;letter-spacing:2px"></div><br>
    <button class="btn" id="bun">${e ? "Cambiarme" : "Entrar"}</button></div>`);
  $("#bun").onclick = () => intenta(async () => { const r = await api("unirme", { body: form("#fun") }); location.hash = "#/"; await iniciar(); toast(`Ahora está en ${r.empresa}`); });
};

RUTAS.datos = async () => {
  const e = S.estado.empresa;
  const C = [["nombre", "Nombre o razón social"], ["nit", "NIT"], ["ciudad", "Ciudad"], ["direccion", "Dirección"], ["telefono", "Teléfono"], ["actividad", "Actividad económica"]];
  marco("Datos de la empresa", `<h1>Datos de la empresa</h1><p class="sub">Pongan aquí los datos reales de la empresa de su Grupo Colaborativo. Aparecen en las facturas y documentos.</p>
    <div class="tarjeta" id="fde" style="max-width:720px"><div class="campos">${C.map(([k, t]) => `<div class="campo"><label>${t}</label><input name="${k}" value="${esc(e[k] || "")}"></div>`).join("")}</div>
    <div class="acciones"><button class="btn" id="bde">Guardar</button></div></div>
    ${e.codigo ? `<p class="ayuda">Código de la empresa para que sus compañeros creen su usuario: <b class="num" style="letter-spacing:2px">${esc(e.codigo)}</b></p>` : ""}
    <div class="tarjeta" style="max-width:720px"><h3 style="margin-top:0">🖼 Logo de la empresa</h3>
      <p class="ayuda">Sale arriba en todos los documentos: tirilla del POS, facturas, compras, recibos, egresos y arqueo. Use una imagen PNG o JPG (mejor con fondo blanco o transparente).</p>
      <div style="display:flex;gap:14px;align-items:center;flex-wrap:wrap"><div class="logo-prev">${e.logo ? `<img src="api/empresa/logo?v=${e.logo}" alt="Logo">` : '<span class="ayuda">Sin logo</span>'}</div>
      <label class="btn sec" style="margin:0;cursor:pointer;color:inherit">📁 ${e.logo ? "Cambiar logo" : "Subir logo"}<input type="file" id="flogo" accept="image/png,image/jpeg,image/webp" style="display:none"></label>
      ${e.logo ? '<button class="btn gris" id="blogox">Quitar logo</button>' : ""}</div></div>
    <div class="tarjeta" id="fdx" style="max-width:720px"><h3 style="margin-top:0">🧾 Más datos para las facturas</h3>
      <p class="ayuda">Salen en la factura electrónica y en la tirilla del POS, como en una factura real.</p>
      <div class="campos"><div class="campo"><label>Correo de la empresa</label><input name="correo" value="${esc((e.docdatos || {}).correo || "")}"></div>
      <div class="campo"><label>Página web</label><input name="web" value="${esc((e.docdatos || {}).web || "")}"></div></div>
      <div class="campo"><label>Resolución de facturación electrónica (facturas de venta)</label><textarea name="res_fv" rows="2" placeholder="Autorización de numeración de facturación N° 18760000000000 de 2026-01-01. Desde FV-0001 hasta FV-5000, vigencia 24 meses">${esc((e.docdatos || {}).res_fv || "")}</textarea></div><br>
      <div class="campo"><label>Resolución del POS (documento equivalente)</label><textarea name="res_pos" rows="2" placeholder="Autorización de numeración N° 18760000000001 de 2026-01-01. Desde POS-0001 hasta POS-5000, vigencia 24 meses">${esc((e.docdatos || {}).res_pos || "")}</textarea></div>
      <div class="acciones"><button class="btn" id="bdxg">Guardar</button></div></div>
    <div class="tarjeta" id="fimp" style="max-width:720px"><h3 style="margin-top:0">🖨 Tamaño de impresión de los documentos</h3>
      <p class="ayuda">Escojan en qué papel sale cada documento al oprimir «Imprimir»: tirilla de 80 mm (impresora de caja), carta o media carta. Al imprimir solo sale lo que ve el cliente (sin menús, botones ni asientos). En cada documento también se puede cambiar antes de imprimir.</p>
      <div class="campos">${GRUPO_IMP.map(([k, t]) => `<div class="campo"><label>${t}</label>${selTam("imp_" + k, (e.impresion || {})[k] || (k === "otros" ? "carta" : "80mm")).replace("<select ", `<select name="${k}" `)}</div>`).join("")}</div>
      <div class="acciones"><button class="btn" id="bimpg">Guardar tamaños</button></div></div>`);
  $("#flogo").onchange = (ev) => intenta(async () => { const f = ev.target.files[0]; if (!f) return; const logo = await achicarLogo(f); await api("empresa", { method: "PUT", body: { logo } }); toast("Logo guardado"); await iniciar(); });
  if ($("#blogox")) $("#blogox").onclick = () => { if (confirm("¿Quitar el logo de la empresa?")) intenta(async () => { await api("empresa", { method: "PUT", body: { logo: "" } }); toast("Logo quitado"); await iniciar(); }); };
  $("#bdxg").onclick = () => intenta(async () => { await api("empresa", { method: "PUT", body: { docdatos: form("#fdx") } }); toast("Datos de las facturas guardados"); await iniciar(); });
  $("#bimpg").onclick = () => intenta(async () => { await api("empresa", { method: "PUT", body: { impresion: form("#fimp") } }); toast("Tamaños de impresión guardados"); await iniciar(); });
  $("#bde").onclick = () => intenta(async () => { await api("empresa", { method: "PUT", body: form("#fde") }); toast("Datos guardados"); await iniciar(); });
};

RUTAS.clave = async () => {
  marco("Cambiar mi clave", `<h1>Cambiar mi clave</h1><div class="tarjeta" id="fk" style="max-width:420px"><div class="campo"><label>Clave actual</label><input type="password" name="actual"></div><br>
    <div class="campo"><label>Clave nueva</label><input type="password" name="nueva"></div><br><button class="btn" id="bk">Cambiar</button></div>`);
  $("#bk").onclick = () => intenta(async () => { await api("mi_clave", { body: form("#fk") }); toast("Clave cambiada"); location.hash = "#/"; });
};

/* ------------------------------------------------------------------ v1.8 ejercicios con clave y revisión por aprendiz */
const cnt = (v) => (+v || 0).toLocaleString("es-CO", { maximumFractionDigits: 4 });

const NOMBRE_PASO = { punteo: "Punteo", clasificar: "Clasificar partidas", estado: "Estado de conciliación", asiento: "Asiento de ajuste", verificar: "Verificar saldo" };

const marcaAv = (x) => x.sin_clave ? '<span class="etq">sin clave</span>' : x.cuadro ? `<span class="etq v">✔ ${x.correctas}/${x.total}</span>` : `<span class="etq ${x.correctas ? "a" : ""}">${x.correctas}/${x.total}</span>`;

RUTAS.ejercicios = async (p) => {
  if (p[0]) return verEjercicio(+p[0], p[1] ? +p[1] : null);
  const r = await api("ejercicios");
  const ins = esInstr(), enGrupo = !!r.grupo;
  marco("Ejercicios y avance", `<div class="entre"><div><h1>Ejercicios y avance</h1><p class="sub">${ins ? "Cada ejercicio es una práctica aparte: cada integrante entra con «Hacer la práctica» a una empresa aparte que ya trae los <b>datos iniciales</b> que usted deje en su propia práctica (bancos, clientes, proveedores, productos y saldos iniciales; los movimientos no se copian), registra los movimientos y puede empezar otra vez cuando quiera; no toca el taller principal. Se comparan, a la fecha de corte, los saldos de su práctica contra la clave (un Excel, o su propia práctica: entre a ella, registre la solución y escójala como clave). Queda completo cuando <b>todos</b> los integrantes cuadran." : "Cada ejercicio es una <b>práctica aparte</b>: oprima «Hacer la práctica» y trabaja en una empresa aparte que ya trae los datos del ejercicio; registra los movimientos y puede empezar otra vez las veces que quiera, sin tocar su taller principal. Cuando termine oprima «Salir de la práctica» y sigue con el taller. Para que un ejercicio quede completo, <b>todos</b> los integrantes deben cuadrar con la clave del instructor."}</p></div>
    ${ins ? '<div class="acciones"><button class="btn" id="bnex">+ Nuevo ejercicio</button><a class="btn gris" href="api/instructor/plantilla_clave.xlsx">⬇ Plantilla de Excel para la solución</a></div>' : ""}</div>
    ${ins ? `<div class="aviso"><b>Para comparar con un Excel resuelto:</b> 1) Oprima «+ Nuevo ejercicio», póngale nombre y fecha de corte. 2) En «¿Dónde está la solución?» escoja «En un archivo de Excel» y escoja el archivo. 3) Guarde. El Excel debe tener por fila el código de la cuenta y su saldo (débito y crédito), como un balance de prueba; si no lo tiene así, descargue la plantilla y llénela. Para un ejercicio que ya existe, use el botón «⬆ Subir Excel con la solución». El avance de cada aprendiz se ve aquí mismo y en «Revisión por aprendiz».</div>` : ""}
    ${r.ejercicios.length ? r.ejercicios.map((x) => `<div class="tarjeta"><div class="entre"><div><h3 style="margin:0">${esc(x.titulo)}</h3><div class="ayuda">Saldos con corte al ${esc(x.hasta)}${ins ? ` · clave: ${esc(x.clave_nombre || "sin escoger")}${x.publicado ? (x.practica_activa ? " · <b style=\"color:var(--verde,#1a7f37)\">los aprendices la ven</b>" : " · <b>práctica cerrada: los aprendices no la ven</b>") : " · <b>oculto a los aprendices</b>"}${x.grupos.length ? ` · solo ${x.grupos.length} empresa(s)` : " · todas las empresas"}` : ""}</div></div>
      <div class="acciones" style="margin:0">${x.avance ? (x.avance.completo ? '<span class="etq v">✔ Completo: todos cuadraron</span>' : `<span class="etq a">${x.avance.cuadraron} de ${x.avance.integrantes.length} integrantes</span>`) : ""}
        ${x.mio ? marcaAv(x.mio) : ""}${enGrupo ? (S.estado.practica?.id === x.id ? '<span class="etq v">Usted está en esta práctica</span>' : ins || x.practica_activa ? `<button class="btn peq" data-prac="${x.id}">🧪 ${ins ? "Entrar a la práctica" : "Hacer la práctica"}</button>` : '<span class="etq" title="El instructor la abre cuando vayan a hacerla">🔒 Práctica cerrada</span>') : ""}${enGrupo ? `<a class="btn sec peq" href="#/ejercicios/${x.id}">${ins ? "Ver detalle" : "Revisar mis saldos"}</a>` : ""}${ins ? `<div style="flex-basis:100%" class="${x.base ? "ayuda" : "aviso"}">${x.base ? `✔ Datos iniciales de la práctica: ${x.base.bancos} banco(s), ${x.base.terceros} cliente(s)/proveedor(es), ${x.base.productos} producto(s), ${x.base.iniciales} comprobante(s) de saldo inicial. Vienen de su práctica; si los cambia, las prácticas que los aprendices no han empezado se actualizan solas.` : "⚠ Su práctica de este ejercicio está vacía, así que los aprendices empezarían en blanco. Oprima «Entrar a la práctica» y registre los bancos, clientes, proveedores, productos y saldos iniciales del ejercicio: eso les llega a todos."}</div>${x.base ? `<button class="btn gris peq" data-rprac="${x.id}" title="Borra lo que los aprendices registraron en esta práctica y les pone de nuevo los datos iniciales">↺ Reiniciar las prácticas de los aprendices</button>` : ""}<button class="btn ${x.practica_activa ? "gris" : "sec"} peq" data-actp="${x.id}" data-v="${x.practica_activa ? 0 : 1}" title="${x.practica_activa ? "Los aprendices la ven y pueden entrar. Oprima para cerrarla: desaparece para ellos (lo que hicieron se guarda)." : "Cerrada: los aprendices no la ven en ninguna parte. Oprima para abrirla."}">${x.practica_activa ? "🔓 Práctica abierta · cerrar" : "🔒 Abrir la práctica a los aprendices"}</button><label class="btn peq" style="margin:0" title="Suba el Excel con el ejercicio resuelto">⬆ ${x.clave_excel ? "Cambiar el Excel" : "Subir Excel con la solución"}<input type="file" data-subx="${x.id}" accept=".xlsx,.xlsm" style="display:none"></label>${x.clave_id || x.clave_excel ? `<button class="btn gris peq" data-elcl="${x.id}" title="El ejercicio queda sin clave; la puede cargar después">🗑 Eliminar la clave</button>` : ""}<button class="btn gris peq" data-edx="${x.id}">Editar</button>` : ""}</div></div>
      ${x.avance ? `<div class="acciones">${x.avance.integrantes.map((m) => ins ? `<a class="chip gris" style="text-decoration:none;color:inherit" href="#/revision/${m.id}">${esc(m.nombre)} ${marcaAv(m)}${!m.cuadro && m.faltan && m.faltan.length && typeof faltaCorta === "function" ? `<span class="chip-falta">${faltaCorta(m.faltan, 2)}</span>` : ""}</a>` : `<span class="chip gris">${esc(m.nombre)} ${marcaAv(m)}</span>`).join("") || '<span class="ayuda">El grupo no tiene integrantes.</span>'}</div>` : ""}</div>`).join("")
    : `<div class="tarjeta ayuda">${ins ? "Todavía no hay ejercicios. Primero haga la solución en «Mi libro (para hacer el ejercicio)» de una empresa (o suba la clave en Excel) y luego cree el ejercicio con su fecha de corte." : "Por ahora no hay prácticas abiertas. El instructor las abre cuando vayan a hacerlas."}</div>`}`);
  $$("[data-prac]").forEach((b) => b.onclick = () => intenta(async () => { await api("practica/entrar", { body: { ejercicio_id: +b.dataset.prac } }); location.hash = "#/"; await iniciar(); toast("Entró a la práctica"); }));
  $$("[data-rprac]").forEach((b) => b.onclick = () => { if (confirm("¿Borrar lo que los aprendices registraron en esta práctica y ponerles de nuevo los datos iniciales? Su taller principal no se toca.")) intenta(async () => { const r = await api(`instructor/ejercicios/${b.dataset.rprac}/reiniciar_practicas`, { body: {} }); toast(`${r.n} práctica(s) reiniciada(s) con los datos iniciales`); RUTAS.ejercicios([]); }); });
  $$("[data-actp]").forEach((b) => b.onclick = () => intenta(async () => { await api(`instructor/ejercicios/${b.dataset.actp}/practica`, { body: { activa: +b.dataset.v } }); toast(+b.dataset.v ? "Práctica abierta para los aprendices" : "Práctica cerrada"); RUTAS.ejercicios([]); }));
  if (ins) { $("#bnex").onclick = () => formEjercicio(); $$("[data-edx]").forEach((b) => b.onclick = () => formEjercicio(r.ejercicios.find((x) => x.id == b.dataset.edx)));
    $$("[data-subx]").forEach((i) => i.onchange = () => intenta(async () => { const n = await subirClaveExcel(+i.dataset.subx, i.files[0]); toast(`Excel cargado: ${n} saldos para comparar`); RUTAS.ejercicios([]); }));
    $$("[data-elcl]").forEach((b) => b.onclick = () => { if (confirm("¿Eliminar la clave de este ejercicio? Los libros de los aprendices no se tocan; la revisión mostrará «sin clave» hasta que cargue otra.")) intenta(async () => { await api(`instructor/ejercicios/${b.dataset.elcl}/clave`, { method: "DELETE" }); toast("Clave eliminada. Puede cargar otra cuando quiera."); RUTAS.ejercicios([]); }); }); }
};

async function subirClaveExcel(id, archivo) {
  const fd = new FormData(); fd.append("archivo", archivo);
  const r = await fetch(`api/instructor/ejercicios/${id}/clave_excel`, { method: "POST", body: fd }); const d = await r.json();
  if (!r.ok) throw new Error(d.error || "No se pudo subir el Excel");
  return d.puntos;
}

async function formEjercicio(x = {}) {
  const c = await api("instructor/claves");
  const sug = S.estado.libro?.tipo === "clave" ? S.estado.empresa?.id : null;
  modal(`<h2 style="margin-top:0">${x.id ? "Editar" : "Nuevo"} ejercicio</h2><div id="fex"><div class="campos">
    <div class="campo"><label>Nombre</label><input name="titulo" value="${esc(x.titulo)}" placeholder="Sesión 3 · Ventas y compras del mes"></div>
    <div class="campo"><label>Fecha de corte</label><input type="date" name="hasta" value="${esc(x.hasta || hoy())}"></div>
    <div class="campo"><label>¿Dónde está la solución?</label><select id="exfuente"><option value="ninguna" ${!x.clave_excel && !x.clave_id && !sug ? "selected" : ""}>Todavía no: la cargo después</option><option value="excel" ${x.clave_excel ? "selected" : ""}>En un archivo de Excel</option><option value="libro" ${!x.clave_excel && (x.clave_id || sug) ? "selected" : ""}>En «Mi libro» de una empresa</option></select></div>
    <div class="campo" id="exlibro"><label>Libro clave (su solución)</label><select name="clave_id"><option value="">Escoja…</option>${c.claves.map((k) => `<option value="${k.id}" ${k.id == (x.clave_id || sug) ? "selected" : ""}>Mi libro en ${esc(k.nombre)}</option>`).join("")}</select></div>
    <div class="campo" id="exexcel"><label>Archivo de Excel con la solución${x.clave_excel ? " (ya cargado; escoja otro solo si lo quiere cambiar)" : ""}</label><input type="file" id="fexx" accept=".xlsx,.xlsm"></div>
    <div class="campo"><label>Orden</label><input name="orden" value="${x.orden ?? ""}" inputmode="numeric" placeholder="1"></div></div>
    <p class="ayuda">Se comparan los saldos de todas las cuentas a la fecha de corte, con tolerancia de 1 peso. Si su libro no aparece, entre a una empresa y escoja arriba «Mi libro (para hacer el ejercicio)»: registre ahí la solución.</p>
    ${x.id ? `<div class="tarjeta" style="margin:8px 0"><b>Clave en Excel</b> ${x.clave_excel ? '<span class="etq v">cargada: se usa en lugar del libro</span>' : '<span class="etq">no cargada</span>'}
      <p class="ayuda" style="margin:4px 0">Descargue la clave (sale con los saldos de la clave actual), corrija o complete los valores en Excel y súbala. Filas: Cuenta, código, nombre, saldo débito, saldo crédito.</p>
      <div class="acciones"><a class="btn sec peq" href="api/instructor/ejercicios/${x.id}/clave.xlsx">⬇ Descargar la clave en Excel</a>
      <label class="btn peq" style="margin:0">⬆ Subir clave en Excel<input type="file" id="fclx" accept=".xlsx,.xlsm" style="display:none"></label>
      ${x.clave_excel ? '<button class="btn gris peq" id="bqclx">Quitar el Excel (usar el libro)</button>' : ""}${x.clave_id || x.clave_excel ? '<button class="btn rojo peq" id="belcl">🗑 Eliminar la clave</button>' : ""}</div></div>` : ""}
    <label>Empresas a las que aplica</label><div class="acciones" style="margin-top:4px">${c.grupos.map((g) => `<label style="display:flex;gap:6px;align-items:center;margin:0;color:var(--texto)"><input type="checkbox" data-gr="${g.id}" style="width:auto" ${!x.grupos || !x.grupos.length || x.grupos.includes(g.id) ? "checked" : ""}> ${esc(g.nombre)}</label>`).join("")}</div>
    <label style="display:flex;gap:8px;align-items:center;color:var(--texto)"><input type="checkbox" name="publicado" style="width:auto" ${x.id && !x.publicado ? "" : "checked"}> Visible para los aprendices</label>
    <div class="acciones"><button class="btn" id="bgex">Guardar</button>${x.id ? '<button class="btn rojo" id="bbex" style="margin-left:auto">Borrar</button>' : ""}</div></div>`);
  const verFuente = () => { const f = $("#exfuente").value; $("#exlibro").classList.toggle("oculto", f !== "libro"); $("#exexcel").classList.toggle("oculto", f !== "excel"); };
  $("#exfuente").onchange = verFuente; verFuente();
  $("#bgex").onclick = () => intenta(async () => { const d = form("#fex"); const gs = $$("[data-gr]"); d.grupos = gs.every((i) => i.checked) ? [] : gs.filter((i) => i.checked).map((i) => +i.dataset.gr);
    const fte = $("#exfuente").value, ex = fte === "excel", sin = fte === "ninguna", arch = $("#fexx").files[0];
    if (sin) d.clave_id = "";
    else if (ex) { d.clave_id = ""; if (!arch && !x.clave_excel) throw new Error("Escoja el archivo de Excel con la solución, o escoja «Todavía no: la cargo después»"); }
    else if (!d.clave_id) throw new Error("Escoja el libro clave, o escoja «Todavía no: la cargo después»");
    const r = await api("instructor/ejercicios" + (x.id ? "/" + x.id : ""), { method: x.id ? "PUT" : "POST", body: d });
    const id = x.id || r.id;
    let msg = "Ejercicio guardado";
    if (ex && arch) msg = `Ejercicio guardado con el Excel: ${await subirClaveExcel(id, arch)} saldos para comparar`;
    else if (!ex && x.clave_excel) await api(`instructor/ejercicios/${id}/clave_excel`, { method: "DELETE" });
    cerrarModal(); toast(msg); RUTAS.ejercicios([]); });
  if ($("#fclx")) $("#fclx").onchange = (ev) => intenta(async () => {
    const fd = new FormData(); fd.append("archivo", ev.target.files[0]);
    const r = await fetch(`api/instructor/ejercicios/${x.id}/clave_excel`, { method: "POST", body: fd }); const d = await r.json();
    if (!r.ok) throw new Error(d.error || "No se pudo subir"); cerrarModal(); toast(`Clave cargada: ${d.puntos} saldos a revisar`); RUTAS.ejercicios([]); });
  if ($("#bqclx")) $("#bqclx").onclick = () => intenta(async () => { await api(`instructor/ejercicios/${x.id}/clave_excel`, { method: "DELETE" }); cerrarModal(); toast("Se volverá a usar el libro clave"); RUTAS.ejercicios([]); });
  if ($("#belcl")) $("#belcl").onclick = () => { if (confirm("¿Eliminar la clave de este ejercicio? Los libros de los aprendices no se tocan; la revisión mostrará «sin clave» hasta que cargue otra.")) intenta(async () => { await api(`instructor/ejercicios/${x.id}/clave`, { method: "DELETE" }); cerrarModal(); toast("Clave eliminada. Puede cargar otra cuando quiera."); RUTAS.ejercicios([]); }); };
  if ($("#bbex")) $("#bbex").onclick = () => { if (confirm("¿Borrar este ejercicio? Los libros de los aprendices no se tocan.")) intenta(async () => { await api("instructor/ejercicios/" + x.id, { method: "DELETE" }); cerrarModal(); RUTAS.ejercicios([]); }); };
}

async function verEjercicio(id, uid) {
  const ins = esInstr();
  const r = await api(`ejercicios/${id}${ins && uid ? "?usuario_id=" + uid : ""}`);
  const R = r.resultado, av = r.avance;
  const val = (v, c) => c != null ? `${cnt(c)} u · ${$m(v)}` : v < 0 ? `${$m(-v)} <span class="ayuda">crédito</span>` : v > 0 ? `${$m(v)} <span class="ayuda">débito</span>` : $m(0);
  marco("Ejercicio", `<a class="btn gris" href="#/ejercicios">← Ejercicios</a><h1 style="margin-top:12px">${esc(r.titulo)}</h1><p class="sub">Saldos con corte al ${esc(r.hasta)}. ${ins ? "" : "El sistema solo dice si cada saldo está bien o mal; revisen sus registros hasta que todo quede en ✔."}</p>
    <div class="tarjeta"><div class="entre"><b>Avance del grupo</b>${av.completo ? '<span class="etq v">✔ Completo: todos cuadraron</span>' : `<span class="etq a">${av.cuadraron} de ${av.integrantes.length} integrantes cuadraron</span>`}</div>
      <div class="acciones">${av.integrantes.map((m) => ins ? `<a class="chip ${m.id === uid ? "" : "gris"}" href="#/ejercicios/${id}/${m.id}" style="text-decoration:none">${esc(m.nombre)} ${marcaAv(m)}</a>` : `<span class="chip gris">${esc(m.nombre)} ${marcaAv(m)}</span>`).join("")}</div>
      ${ins && !uid ? '<p class="ayuda" style="margin:0">Abajo se compara el libro que usted está viendo ahora. Toque un integrante para ver el suyo.</p>' : ""}</div>
    ${R.sin_clave ? '<div class="aviso">Este ejercicio no tiene libro clave.</div>' : `<div class="entre"><h2>${ins ? (uid ? "Libro de " + esc((av.integrantes.find((m) => m.id === uid) || {}).nombre || "") : "Libro actual") : "Mis saldos"}</h2>${marcaAv({ ...R, cuadro: R.cuadro })}</div>
    <div class="tabla-env"><table><tr><th></th><th>Qué se revisa</th><th class="n">${ins ? "En el libro" : "Mi saldo"}</th>${ins ? '<th class="n">Clave</th>' : ""}</tr>
      ${porPartes(R.items).map(([p, its]) => `<tr><td colspan="${ins ? 4 : 3}" style="background:var(--fondo);font-weight:700">${esc(p)} · ${its.every((i) => i.ok) ? '<span style="color:var(--verde)">✔ bien</span>' : `${its.filter((i) => i.ok).length} de ${its.length}`}</td></tr>` + its.map((i) => `<tr class="${i.ok ? "ok" : ""}"><td style="font-size:18px;color:${i.ok ? "var(--verde)" : "var(--rojo)"}">${i.ok ? "✔" : "✘"}</td><td>${esc(i.etiqueta)}</td><td class="n">${val(i.mio, i.mio_cant)}</td>${ins ? `<td class="n">${val(i.correcto, i.correcto_cant)}</td>` : ""}</tr>`).join("")).join("")}</table></div>`}`);
}

/* ------------------------------------------------------------------ v2.2 revisión aprendiz por aprendiz */
function porPartes(items) {
  const m = new Map();
  items.forEach((i) => { const p = i.parte || "Saldos"; if (!m.has(p)) m.set(p, []); m.get(p).push(i); });
  return [...m.entries()];
}

const valRv = (v, c) => c != null ? `${cnt(c)} u · ${$m(v)}` : v < 0 ? `${$m(-v)} <span class="ayuda">crédito</span>` : v > 0 ? `${$m(v)} <span class="ayuda">débito</span>` : $m(0);

const celdaRv = (x) => !x ? '<span class="ayuda">—</span>' : x.sin_clave ? '<span class="etq">sin clave</span>' : x.cuadro ? `<span class="etq v">✔ ${x.correctas}/${x.total}</span>` : `<span class="etq ${x.correctas ? "a" : ""}">${x.correctas}/${x.total}</span>` + (x.empezo === false ? '<span class="chip-falta">no ha empezado</span>' : x.faltan && x.faltan.length && typeof faltaCorta === "function" ? `<span class="chip-falta">${faltaCorta(x.faltan)}</span>` : ""); // v-pendientes

RUTAS.revision = async (p) => {
  if (p[0]) return revisionAprendiz(+p[0]);
  const r = await api("instructor/revision");
  let nAp = 0, nOk = 0;
  const bloques = r.empresas.map((e) => {
    const exs = e.ejercicios;
    const filas = e.aprendices.map((a) => {
      nAp++;
      const tot = exs.reduce((s, x) => s + ((a.ej[x.id] || {}).total || 0), 0), ok = exs.reduce((s, x) => s + ((a.ej[x.id] || {}).correctas || 0), 0);
      if (tot && ok === tot) nOk++;
      return `<tr><td><a href="#/revision/${a.id}"><b>${esc(a.nombre)}</b></a> <button class="btn gris peq" data-como="${a.id}" title="Entrar a su cuenta para corregir">✏️ Corregir</button>${a.tiene_libro ? "" : ' <span class="ayuda">(no ha entrado)</span>'}</td>${exs.map((x) => `<td class="n">${celdaRv(a.ej[x.id])}</td>`).join("")}<td class="n">${celdaRv(tot ? { correctas: ok, total: tot, cuadro: ok === tot } : null)}</td><td class="n">${a.conc ? celdaRv({ correctas: a.conc.hechos, total: a.conc.total, cuadro: a.conc.hechos === a.conc.total }) : '<span class="ayuda">—</span>'}</td><td class="n">${celdaAsientos(a.asientos)}</td></tr>`;
    }).join("");
    return `<div class="tarjeta"><h3 style="margin:0 0 8px">${esc(e.nombre)}</h3>${!e.aprendices.length ? '<p class="ayuda">Sin aprendices todavía.</p>' : !exs.length ? '<p class="ayuda">No hay ejercicios que apliquen a esta empresa.</p>'
      : `<div class="tabla-env"><table><tr><th>Aprendiz</th>${exs.map((x) => `<th class="n">${esc(x.titulo)}<br><span class="ayuda">corte ${esc(x.hasta)}</span></th>`).join("")}<th class="n">Total</th><th class="n">Conciliación<br><span class="ayuda">pasos</span></th><th class="n">Asientos<br><span class="ayuda">bien hechos</span></th></tr>${filas}</table></div>`}</div>`;
  }).join("");
  marco("Revisión por aprendiz", `<h1>Revisión por aprendiz</h1><p class="sub">Cada casilla compara el libro del aprendiz contra la clave del ejercicio (su libro clave o el Excel que usted subió): cuántos saldos de cuentas coinciden. La columna Conciliación muestra los pasos que lleva en las conciliaciones bancarias publicadas. Toque el nombre de un aprendiz para ver, parte por parte, qué logró y qué le falta. Para cargar la clave vaya a <a href="#/ejercicios">Ejercicios y avance</a> › «Subir Excel con la solución».</p>
    <div class="acciones"><span class="chip">${nAp} aprendices</span><span class="chip">${nOk} con todo correcto</span></div>${bloques || '<div class="tarjeta ayuda">No hay empresas.</div>'}`);
};

async function revisionAprendiz(uid) {
  const r = await api("instructor/revision/" + uid);
  const i = r.companeros.findIndex((c) => c.id === uid), ant = r.companeros[i - 1], sig = r.companeros[i + 1];
  let OK = 0, TOT = 0;
  const FALTA = [];
  const bloques = r.ejercicios.map((x) => {
    const R = x.resultado;
    if (R.sin_clave) return `<div class="tarjeta"><h3 style="margin:0">${esc(x.titulo)}</h3><p class="ayuda">Este ejercicio todavía no tiene clave.</p></div>`;
    OK += R.correctas; TOT += R.total;
    const partes = porPartes(R.items);
    if (!R.cuadro || (x.extras || []).some((e) => !e.ok)) FALTA.push({ t: x.titulo, n: (R.items || []).filter((i) => !i.ok).length + (x.extras || []).filter((e) => !e.ok).length });
    return `<div class="tarjeta"><div class="entre"><div><h3 style="margin:0">${esc(x.titulo)}</h3><div class="ayuda">Saldos con corte al ${esc(x.hasta)}${x.publicado ? "" : " · oculto a los aprendices"}</div></div>${celdaRv({ ...R, faltan: null })}</div>
      ${typeof cajaFalta === "function" ? (R.empezo === false ? '<div class="falta"><h4>✘ No ha empezado esta práctica</h4></div>' : cajaFalta(R, x.documentos, x.extras)) : ""}
      ${typeof pasoSlot === "function" && R.empezo !== false ? pasoSlot({ uid, ej: x.id, abierto: !R.cuadro || (x.extras || []).some((e) => !e.ok) }) : ""}
      <div class="acciones">${partes.map(([p, its]) => { const o = its.filter((i) => i.ok).length; return `<span class="etq ${o === its.length ? "v" : o ? "a" : ""}">${o === its.length ? "✔" : "✘"} ${esc(p)} ${o}/${its.length}</span>`; }).join("")}</div>
      ${x.documentos && x.documentos.length ? `<p class="ayuda" style="margin:6px 0 2px"><b>Documentos registrados hasta el corte</b> (solo informativo):</p><div class="acciones">${x.documentos.map((d) => `<span class="chip ${d.mio === d.clave ? "" : "gris"}">${esc(d.nombre)}: ${d.mio} de ${d.clave}</span>`).join("")}</div>` : ""}
      <details><summary>Ver saldo por saldo (todos, también los que están bien)</summary><div class="tabla-env"><table><tr><th></th><th>Qué se revisa</th><th class="n">En su libro</th><th class="n">Clave</th></tr>
      ${partes.map(([p, its]) => `<tr><td colspan="4" style="background:var(--fondo);font-weight:700">${esc(p)}</td></tr>` + its.map((i) => `<tr><td style="font-size:18px;color:${i.ok ? "var(--verde)" : "var(--rojo)"}">${i.ok ? "✔" : "✘"}</td><td>${esc(i.etiqueta)}</td><td class="n">${valRv(i.mio, i.mio_cant)}</td><td class="n">${valRv(i.correcto, i.correcto_cant)}</td></tr>`).join("")).join("")}</table></div></details></div>`;
  }).join("");
  marco("Revisión por aprendiz", `<div class="acciones"><a class="btn gris" href="#/revision">← Todos los aprendices</a>${ant ? `<a class="btn sec peq" href="#/revision/${ant.id}">← ${esc(ant.nombre)}</a>` : ""}${sig ? `<a class="btn sec peq" href="#/revision/${sig.id}">${esc(sig.nombre)} →</a>` : ""}<button class="btn gris peq" onclick="window.print()">Imprimir</button><button class="btn peq" data-como="${uid}">✏️ Entrar como este aprendiz para corregir</button></div>
    <h1 style="margin-top:10px">${esc(r.aprendiz.nombre)}</h1><p class="sub">${esc(r.empresa.nombre)}${r.tiene_libro ? "" : " · todavía no ha entrado a sus libros"}</p>
    <div class="acciones"><span class="chip">${OK} de ${TOT} saldos correctos</span>${TOT && OK === TOT && !FALTA.length ? '<span class="etq v">✔ Logró todo lo que se necesitaba</span>' : ""}${FALTA.map((f) => `<span class="etq r">✘ ${esc(f.t)}: le falta${f.n === 1 ? "" : "n"} ${f.n}</span>`).join("")}${r.asientos && r.asientos.pendientes ? `<span class="etq a">${r.asientos.pendientes} asiento(s) pendiente(s)</span>` : ""}</div>
    ${bloques || '<div class="tarjeta ayuda">No hay ejercicios para su empresa.</div>'}${tarjetaAsientosAprendiz(r)}
    ${r.conciliaciones.map((c) => `<div class="tarjeta"><div class="entre"><h3 style="margin:0">Conciliación bancaria · ${esc(c.banco)} · ${esc(nomMes(c.periodo))}</h3>${celdaRv({ correctas: c.hechos, total: c.total, cuadro: c.hechos === c.total })}</div>
      <div class="acciones">${c.pasos.map((p) => `<span class="etq ${p.ok ? "v" : ""}">${p.ok ? "✔" : "○"} ${esc(NOMBRE_PASO[p.paso] || p.paso)}${p.intentos ? ` · ${p.intentos} intento(s)` : ""}</span>`).join("")}</div></div>`).join("")}`);
}

// ================================================================== modo corrección del instructor
function bandaCorreccion() {
  const c = S.estado && S.estado.corrige;
  if (!c) return "";
  return `<div class="banda-corr no-imp"><span>✏️ <b>Modo corrección.</b> Está dentro de la cuenta de <b>${esc(c.aprendiz)}</b> y ve lo mismo que ve el aprendiz. Lo que registre, edite o elimine queda en sus libros. En cada documento tiene «Editar» y «Eliminar».</span>
    <button class="btn peq" onclick="volverDeCorreccion()">← Volver a mi cuenta de instructor</button></div>`;
}

async function entrarComo(uid) {
  await intenta(async () => {
    const r = await api(`instructor/entrar_como/${uid}`, { body: {} });
    location.hash = "#/";
    await iniciar();
    toast(`Ahora está en la cuenta de ${r.nombre}`);
  });
}

async function volverDeCorreccion() {
  await intenta(async () => {
    const r = await api("corregir/salir", { body: {} });
    location.hash = r.aprendiz ? `#/revision/${r.aprendiz}` : "#/";
    await iniciar();
    toast("Volvió a su cuenta de instructor");
  });
}

document.addEventListener("click", (ev) => {
  const b = ev.target.closest("[data-como]");
  if (!b) return;
  ev.preventDefault();
  entrarComo(b.dataset.como);
});

function eliminarDoc(d, lista) {
  if (!confirm(`¿Eliminar del todo ${d.numero}? Se borra el documento con su asiento${d.estado === "activo" ? " y se reversa lo que movió (inventario, saldos)" : ""}. No se puede deshacer.`)) return;
  intenta(async () => { await api(`documentos/${d.id}`, { method: "DELETE" }); toast(`${d.numero} eliminado`); location.hash = `#/${lista}`; });
}

async function editarDoc(d, p) {
  if (!S.m) await recargarMaestros();
  const fila = (a = {}) => `<tr><td><select data-k="cuenta" style="min-width:210px"><option value="">— Cuenta —</option>${optCuentas(null, a.cuenta)}</select></td>
    <td><input data-k="concepto" value="${esc(a.concepto || "")}"></td>
    <td><input data-k="debito" inputmode="numeric" class="n" value="${a.debito ? Math.round(a.debito) : ""}" style="width:120px"></td>
    <td><input data-k="credito" inputmode="numeric" class="n" value="${a.credito ? Math.round(a.credito) : ""}" style="width:120px"></td>
    <td><button class="x" data-quitar title="Quitar línea">×</button><input type="hidden" data-k="banco_id" value="${a.banco_id || ""}"><input type="hidden" data-k="tercero_id" value="${a.tercero_id || ""}"><input type="hidden" data-k="ext_ref" value="${esc(a.ext_ref || "")}"></td></tr>`;
  const conItems = Array.isArray(d.detalle) ? d.detalle.length : (d.detalle && (d.detalle.items || []).length);
  modal(`<h2 style="margin-top:0">Editar ${esc(d.numero)}</h2>
    <p class="ayuda">Corrija lo que haga falta. El asiento debe quedar cuadrado (débitos = créditos). Aquí cambian los datos de arriba, el <b>medio de pago</b> (efectivo o banco) y el asiento${conItems ? "; las cantidades de productos y el inventario no cambian" : ""}. Si el error está en cantidades, kárdex o activos fijos, elimine el documento y regístrelo otra vez.</p>
    <div id="fed"><div class="campos">
      <div class="campo"><label>Fecha</label><input type="date" name="fecha" value="${esc(d.fecha)}"></div>
      <div class="campo"><label>Tercero</label><select name="tercero_id"><option value="">— Ninguno —</option>${optTerceros(null, d.tercero_id)}</select></div>
      <div class="campo"><label>Referencia</label><input name="referencia" value="${esc(d.referencia || "")}"></div>
      <div class="campo"><label>Valor del documento</label><input name="total" inputmode="numeric" value="${Math.round(d.total || 0)}"></div></div>
      <div class="campo"><label>Observaciones</label><input name="observaciones" value="${esc((d.observaciones || "").replace(/\s*\[(Corregido|Anulado) por [^\]]*\]/g, ""))}"></div></div>
    <div id="mpbox"></div>
    <div class="tabla-env" style="margin-top:10px"><table id="ted"><tr><th>Cuenta</th><th>Detalle</th><th class="n">Débito</th><th class="n">Crédito</th><th></th></tr>
      ${d.asientos.map(fila).join("")}</table></div>
    <div class="acciones"><button class="btn gris peq" id="bedmas">+ Agregar línea</button><span class="spacer" style="flex:1"></span><span id="edsum" class="chip"></span></div>
    <div class="acciones"><button class="btn" id="bedok">Guardar corrección</button><button class="btn gris" onclick="cerrarModal()">Cancelar</button></div>`);
  const lineas = () => $$("#ted tr").slice(1).map((tr) => { const o = {}; $$("[data-k]", tr).forEach((i) => { o[i.dataset.k] = i.value; }); return o; });
  const suma = () => { const L = lineas(), td = L.reduce((s, l) => s + nm(l.debito), 0), tc = L.reduce((s, l) => s + nm(l.credito), 0);
    $("#edsum").innerHTML = `Débitos ${$m(td)} · Créditos ${$m(tc)} ${Math.round(td) === Math.round(tc) ? '<span class="etq v">✔ cuadra</span>' : `<span class="etq r">diferencia ${$m(td - tc)}</span>`}`; };
  const ligar = () => { $$("#ted input, #ted select").forEach((i) => i.oninput = suma); $$("#ted [data-quitar]").forEach((b) => b.onclick = () => { b.closest("tr").remove(); suma(); }); };
  $("#bedmas").onclick = () => { $("#ted").insertAdjacentHTML("beforeend", fila()); ligar(); suma(); };
  ligar(); suma();
  if (window.MedioEd) MedioEd.montar(d, { box: "#mpbox", tabla: "#ted", bancos: S.m.bancos, alCambiar: suma });
  $("#bedok").onclick = () => intenta(async () => {
    const b = form("#fed");
    b.total = nm(b.total);
    if (window.MedioEd) b.pago = MedioEd.valor();
    b.lineas = lineas().map((l) => ({ ...l, debito: nm(l.debito), credito: nm(l.credito) }));
    await api(`documentos/${d.id}`, { method: "PUT", body: b });
    cerrarModal(); toast(`${d.numero} corregido`); RUTAS.doc(p);
  });
}

// ================================================================== asientos hechos por el aprendiz
const verPend = () => !!S.estado?.empresa && ((S.estado.pendientes || 0) > 0 || (S.estado.asientos_aprendiz && !esInstr()));

const badgePend = () => (S.estado?.pendientes || 0) > 0 ? ` <span class="etq a" style="margin-left:auto">${S.estado.pendientes}</span>` : "";

function avisoPendientes() {
  const n = S.estado?.pendientes || 0, r = location.hash.replace(/^#\/?/, "").split("/")[0] || "";
  if (!n || !S.estado.empresa || !["", "contabilidad", "bancos", "conciliacion", "estados", "ejercicios", "arqueo", "inventario", "activos"].includes(r)) return "";
  return `<div class="aviso" style="border-color:var(--ambar)">✍️ Hay <b>${n}</b> documento${n === 1 ? "" : "s"} con el asiento contable pendiente. Esos movimientos <b>no aparecen en los libros, saldos ni balances</b> hasta que el asiento quede bien hecho. <a href="#/pendientes">Hacer los asientos pendientes</a></div>`;
}

async function refrescarEstado() { try { const n = await (await fetch("api/estado")).json(); if (n.usuario) S.estado = n; } catch (e) { /* sin red */ } }

function tablaAsiento(L) {
  return `<div class="tabla-env"><table><tr><th>Cuenta</th><th>Nombre</th><th>Detalle</th><th class="n">Débito</th><th class="n">Crédito</th></tr>
      ${L.map((a) => `<tr><td>${esc(a.cuenta)}</td><td>${esc(a.cuenta_nombre || "")}${a.banco ? ` · ${esc(a.banco)}` : ""}</td><td class="ayuda">${esc(a.concepto)}</td><td class="n">${a.debito ? $m(a.debito) : ""}</td><td class="n">${a.credito ? $m(a.credito) : ""}</td></tr>`).join("")}
      <tr class="total"><td colspan="3">Sumas iguales</td><td class="n">${$m(L.reduce((s, a) => s + (+a.debito || 0), 0))}</td><td class="n">${$m(L.reduce((s, a) => s + (+a.credito || 0), 0))}</td></tr></table></div>`;
}

const mensajesAsiento = (M) => `<ul style="list-style:none;padding:0;margin:8px 0">${M.map((m) => `<li style="padding:5px 0;border-bottom:1px solid var(--borde)"><b style="color:${m.ok ? "var(--verde)" : "var(--rojo)"}">${m.ok ? "✔" : "✘"}</b> ${esc(m.txt)}</li>`).join("")}</ul>`;

function bloqueAsiento(d) {
  if (!d.asiento_pendiente) {
    const marca = d.asiento_estado === "ok" ? `<span class="etq v">✔ Lo elaboró el aprendiz${d.asiento_intentos ? ` · ${d.asiento_intentos} intento${d.asiento_intentos === 1 ? "" : "s"}` : ""}</span>`
      : d.asiento_estado === "sistema" ? '<span class="etq a">El instructor registró el asiento del sistema</span>' : d.asiento_estado === "instructor" ? '<span class="etq a">Lo registró el instructor</span>' : "";
    const sig = d.asiento_estado === "ok" && (S.estado.pendientes || 0) > 0 && !esInstr() ? `<div class="acciones no-imp"><a class="btn" href="#/pendientes">Siguiente asiento pendiente (${S.estado.pendientes}) →</a></div>` : "";
    return `<h3>Asiento contable ${marca}</h3>${tablaAsiento(d.asientos)}${sig}`;
  }
  if (d.estado !== "activo") return '<h3>Asiento contable</h3><p class="ayuda">El documento está anulado: ya no necesita asiento.</p>';
  const U = d.asiento_aprendiz || {};
  const its = Array.isArray(d.detalle) ? d.detalle : ((d.detalle && d.detalle.items) || []);
  const costo = ["FV", "POS"].includes(d.tipo) ? its.reduce((s, i) => s + (+i.costo || 0), 0) : 0;
  return `<div class="tarjeta no-imp" id="asap" style="border:2px solid var(--ambar);margin-top:14px"><div class="entre"><h3 style="margin:0">✍️ Elabore el asiento contable de ${esc(d.numero)}</h3><span class="chip" id="asint">${d.asiento_intentos ? `${d.asiento_intentos} intento${d.asiento_intentos === 1 ? "" : "s"}` : "Sin intentos"}</span></div>
    <p class="ayuda">El documento ya quedó guardado, pero su asiento <b>todavía no está en los libros</b>. Escriba cada cuenta con su valor en el débito o en el crédito y oprima «Revisar mi asiento». El sistema le dice qué está bien y qué debe revisar; cuando todo esté bien, el asiento queda registrado.${costo ? ` <br>Dato para el asiento: el <b>costo de la mercancía vendida</b> (según el inventario) es <b>${$m(costo)}</b>.` : ""}</p>
    <div class="tabla-env"><table id="asl"><tr><th>Cuenta</th><th>Detalle (opcional)</th><th class="n" style="width:140px">Débito</th><th class="n" style="width:140px">Crédito</th><th></th></tr></table></div>
    <div class="acciones"><button class="btn gris peq" id="asmas">+ Línea</button><span id="assum" class="ayuda"></span></div>
    <div class="acciones"><button class="btn" id="asrev">Revisar mi asiento</button><a class="btn gris peq" href="#/contabilidad/puc" target="_blank">Ver el plan de cuentas</a></div>
    <div id="asres">${U.mensajes && !U.correcto ? `<p class="ayuda" style="margin:10px 0 0"><b>Resultado de su último intento:</b></p>${mensajesAsiento(U.mensajes)}` : ""}</div>
    ${d.asiento_clave ? `<details style="margin-top:10px"><summary><b>Asiento del sistema</b> (solo lo ve el instructor)</summary>${tablaAsiento(d.asiento_clave)}
      <div class="acciones"><button class="btn sec peq" id="assis">Registrar el asiento del sistema</button><span class="ayuda">Úselo si el aprendiz no logra hacerlo: queda marcado como registrado por el instructor.</span></div></details>` : ""}</div>`;
}

function ligarAsiento(d, p) {
  if (!$("#asap")) return;
  const opts = (sel) => '<option value="">Cuenta…</option>' + S.m.bancos.map((b) => `<option value="banco:${b.id}" ${sel === "banco:" + b.id ? "selected" : ""}>${b.cuenta} ${esc(b.nombre)} ${esc(b.numero || "")}</option>`).join("")
    + S.m.cuentas.map((c) => `<option value="${c.codigo}" ${sel === c.codigo ? "selected" : ""}>${c.codigo} ${esc(c.nombre)}</option>`).join("") + (typeof optPuc === "function" ? optPuc(null, sel) : "");
  const sum = () => { let a = 0, c = 0; $$("#asl tr").slice(1).forEach((tr) => { a += nm($("[data-k=debito]", tr).value); c += nm($("[data-k=credito]", tr).value); });
    $("#assum").innerHTML = `Débitos ${$m(a)} · Créditos ${$m(c)} ${Math.round(a) === Math.round(c) && a ? '<span class="etq v">Cuadra</span>' : '<span class="etq a">No cuadra</span>'}`; };
  const add = (l = {}) => { const tr = document.createElement("tr"); const sel = l.banco_id ? "banco:" + l.banco_id : (l.cuenta || "");
    tr.innerHTML = `<td><select data-k="cuenta" style="min-width:220px">${opts(sel)}</select></td><td><input data-k="concepto" value="${esc(l.concepto || "")}"></td><td><input data-k="debito" inputmode="numeric" class="n" value="${l.debito ? Math.round(l.debito) : ""}"></td><td><input data-k="credito" inputmode="numeric" class="n" value="${l.credito ? Math.round(l.credito) : ""}"></td><td><button class="x" title="Quitar">×</button></td>`;
    $("#asl").appendChild(tr); $$("input", tr).forEach((i) => i.oninput = sum); $(".x", tr).onclick = () => { tr.remove(); sum(); }; };
  const prev = (d.asiento_aprendiz && d.asiento_aprendiz.lineas) || [];
  if (prev.length) prev.forEach(add); else { add(); add(); add(); }
  sum();
  $("#asmas").onclick = () => { add(); sum(); };
  $("#asrev").onclick = () => intenta(async () => {
    const lineas = $$("#asl tr").slice(1).map((tr) => ({ cuenta: $("[data-k=cuenta]", tr).value, concepto: $("[data-k=concepto]", tr).value, debito: nm($("[data-k=debito]", tr).value), credito: nm($("[data-k=credito]", tr).value) }));
    const r = await api(`documentos/${d.id}/asiento`, { body: { lineas } });
    if (r.correcto) { await refrescarEstado(); toast("¡Asiento correcto! Quedó registrado en los libros."); return RUTAS.doc(p); }
    $("#asint").textContent = `${r.intentos} intento${r.intentos === 1 ? "" : "s"}`;
    $("#asres").innerHTML = `<div class="aviso mal" style="margin-top:10px">Todavía no está bien. Revise lo marcado con ✘ y vuelva a intentarlo.</div>${mensajesAsiento(r.mensajes)}`;
    $("#asres").scrollIntoView({ behavior: "smooth", block: "nearest" });
  });
  if ($("#assis")) $("#assis").onclick = () => { if (confirm("¿Registrar el asiento del sistema en este documento?")) intenta(async () => { await api(`documentos/${d.id}/asiento`, { body: { sistema: true } }); await refrescarEstado(); toast("Asiento del sistema registrado"); RUTAS.doc(p); }); };
}

RUTAS.pendientes = async () => {
  const L = await api("asientos_pendientes");
  marco("Asientos pendientes", `<h1>Asientos pendientes</h1><p class="sub">Estos documentos ya están guardados, pero falta su asiento contable. Ábralos uno por uno, elabore el asiento y el sistema le dirá si está bien. Mientras tanto, esos movimientos no aparecen en los libros.</p>
    ${L.length ? `<div class="tabla-env"><table><tr><th>Documento</th><th>Fecha</th><th>Tercero</th><th class="n">Valor</th><th class="n">Intentos</th><th></th></tr>
      ${L.map((d) => `<tr class="clic" onclick="location.hash='#/doc/${d.id}'"><td><b>${esc(d.numero)}</b> <span class="ayuda">${esc((S.m && S.m.nombres_doc && S.m.nombres_doc[d.tipo]) || d.tipo)}</span></td><td>${esc(d.fecha)}</td><td>${esc(d.tercero || "")}</td><td class="n">${$m(d.total)}</td><td class="n">${d.asiento_intentos || 0}</td><td><a class="btn peq" href="#/doc/${d.id}">Hacer el asiento</a></td></tr>`).join("")}</table></div>`
      : '<div class="tarjeta"><span class="etq v">✔ No tiene asientos pendientes</span></div>'}`);
};

function tarjetaModoAsientos() {
  return `<div class="tarjeta" style="border-color:var(--ambar)"><label style="display:flex;gap:10px;align-items:center;cursor:pointer;margin:0"><input type="checkbox" id="chkasap" ${S.estado.asientos_aprendiz ? "checked" : ""} style="width:auto;transform:scale(1.3)"> <b>Los aprendices elaboran los asientos contables</b></label>
    <p class="ayuda" style="margin:6px 0 0">Marcado: cuando un aprendiz registra una venta, compra, recibo, pago, consignación u otro documento, el documento se guarda pero el asiento queda <b>pendiente</b> hasta que el aprendiz lo escriba bien; el sistema le dice qué está bien y qué debe revisar (sin darle la respuesta). Desmarcado: el sistema hace los asientos solo, como antes. Aplica a todas las empresas. Lo que usted registra (también en modo corrección) siempre lleva asiento automático, y los comprobantes contables y saldos iniciales no cambian.</p></div>`;
}

document.addEventListener("change", (ev) => {
  if (ev.target.id !== "chkasap") return;
  intenta(async () => { const r = await api("instructor/asientos_aprendiz", { method: "PUT", body: { activo: ev.target.checked } }); S.estado.asientos_aprendiz = r.activo; toast(r.activo ? "Ahora los aprendices hacen los asientos" : "Los asientos vuelven a ser automáticos"); });
});

const celdaAsientos = (x) => !x ? '<span class="ayuda">—</span>' : `<span class="etq ${x.pendientes ? "a" : "v"}" title="${x.primera} bien al primer intento · ${x.intentos} intentos en total${x.sistema ? ` · ${x.sistema} los registró usted` : ""}">${x.ok}/${x.total}${x.pendientes ? ` · ${x.pendientes} pend.` : ""}</span>`;

function tarjetaAsientosAprendiz(r) {
  const x = r.asientos;
  if (!x) return "";
  const EST = { ok: '<span class="etq v">✔ bien</span>', pendiente: '<span class="etq a">pendiente</span>', sistema: '<span class="etq">lo registró usted</span>', instructor: '<span class="etq">corregido por usted</span>' };
  return `<div class="tarjeta"><div class="entre"><h3 style="margin:0">Asientos contables elaborados</h3>${celdaAsientos(x)}</div>
    <p class="ayuda">${x.ok} bien hechos de ${x.total} · ${x.primera} bien al primer intento · ${x.intentos} intentos en total · ${x.pendientes} pendiente(s).</p>
    <details><summary>Ver documento por documento</summary><div class="tabla-env"><table><tr><th>Documento</th><th>Fecha</th><th class="n">Valor</th><th>Asiento</th><th class="n">Intentos</th></tr>
    ${r.asientos_docs.map((d) => `<tr><td>${esc(d.numero)}${d.practica ? ' <span class="ayuda">(práctica)</span>' : ""}</td><td>${esc(d.fecha)}</td><td class="n">${$m(d.total)}</td><td>${EST[d.asiento_estado] || esc(d.asiento_estado)}</td><td class="n">${d.asiento_intentos || 0}</td></tr>`).join("")}</table></div></details></div>`;
}

// Arranca cuando TODOS los archivos de la página terminaron de cargar (pos.js, reportes.js, comercial.js…).
// Antes arrancaba aquí mismo: si la red estaba lenta, la página se dibujaba sin esos archivos y salían errores que se quitaban al refrescar.
function arrancar() {
  iniciar().catch((e) => { $("#app").innerHTML = `<div class="login"><div class="aviso mal">No se pudo cargar: ${esc(e.message)}</div><p style="text-align:center"><button class="btn" onclick="location.reload()">Volver a intentar</button></p></div>`; });
}

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", arrancar); else arrancar();


/* ------------------------------------------------------------------ impresión de documentos: tirilla 80 mm, carta, media carta */
const TAM_IMP = { "80mm": "Tirilla 80 mm", carta: "Carta", media: "Media carta (horizontal)" };

const GRUPO_IMP = [["pos", "Factura POS (tirilla de caja)"], ["fv", "Facturas de venta"], ["otros", "Demás documentos (compras, recibos, egresos, notas, arqueo…)"]];

function tamDe(tipo) {
  const c = (S.estado.empresa && S.estado.empresa.impresion) || {};
  const k = tipo === "POS" ? "pos" : tipo === "FV" ? "fv" : "otros";
  return TAM_IMP[c[k]] ? c[k] : (k === "otros" ? "carta" : "80mm");
}

function selTam(id, tam) {
  return `<select id="${id}" class="sel-tam" title="Tamaño del papel">${Object.entries(TAM_IMP).map(([k, t]) => `<option value="${k}" ${k === tam ? "selected" : ""}>${t}</option>`).join("")}</select>`;
}

function finImprimir() { const b = document.body; b.classList.remove("imprimiendo", "imp-zona"); delete b.dataset.imp; const z = document.getElementById("zona-imp"); if (z) z.innerHTML = ""; }

window.addEventListener("afterprint", finImprimir);

window.addEventListener("hashchange", finImprimir);

async function imprimir(tam) {
  tam = TAM_IMP[tam] ? tam : "carta";
  const b = document.body;
  let z = document.getElementById("zona-imp");
  if (!z) { z = document.createElement("div"); z.id = "zona-imp"; b.appendChild(z); }
  const D = S.docImp && location.hash.startsWith("#/doc/" + S.docImp.id) ? S.docImp : null;
  b.classList.add("imprimiendo"); b.dataset.imp = tam;
  if (D) { z.innerHTML = tam === "80mm" ? htmlTirilla(D) : htmlFactura(D); b.classList.add("imp-zona"); }
  else { z.innerHTML = ""; b.classList.remove("imp-zona"); }
  await Promise.all([...document.querySelectorAll("#zona-imp img, #vista .doc-imp img")].map((i) => (i.complete ? Promise.resolve() : i.decode()).catch(() => {})));
  let st = document.getElementById("estilo-pagina");
  if (!st) { st = document.createElement("style"); st.id = "estilo-pagina"; document.head.appendChild(st); }
  if (tam === "80mm") {
    // una sola tira continua: la hoja mide lo que mide el documento (más un margen de seguridad), sin cortes de página
    const el = D ? z.firstElementChild : document.querySelector("#vista .doc-imp");
    const alto = el ? Math.ceil(el.getBoundingClientRect().height * 25.4 / 96) + 20 : 200;
    st.textContent = `@page{size:80mm ${Math.max(alto, 60)}mm;margin:3mm 4mm}`;
  } else st.textContent = tam === "media" ? "@page{size:8.5in 5.5in;margin:7mm}" : "@page{size:letter;margin:10mm}";
  setTimeout(() => window.print(), 80);
}

/* ------------------------------------------------------------------ formato de factura electrónica y tirilla POS (como una factura real) */
const fF = (f) => (f ? `${f.slice(8, 10)}/${f.slice(5, 7)}/${f.slice(0, 4)}` : "");

const fH = (f) => (f ? `${fF(f.slice(0, 10))} ${f.slice(11, 16)}` : "");

function sumaDias(f, n) { const x = new Date(f + "T12:00:00"); x.setDate(x.getDate() + n); return x.toISOString().slice(0, 10); }

function datosFac(d) {
  const e = d.empresa || {}, x = (S.estado.empresa && S.estado.empresa.docdatos) || {};
  const det = Array.isArray(d.detalle) ? {} : (d.detalle || {});
  const items = Array.isArray(d.detalle) ? d.detalle : (det.items || []);
  const elect = d.tipo === "FV" || det.factura === "electronica";
  const ivas = {}; items.forEach((i) => { if (+i.iva) ivas[i.iva_pct || 0] = (ivas[i.iva_pct || 0] || 0) + (+i.iva); });
  const desc = items.reduce((s, i) => s + (+i.descuento || 0), 0);
  const medio = d.forma === "credito" ? "Crédito" : d.medio === "banco" ? `Transferencia${d.banco ? " · " + d.banco : ""}` : det.pagos && det.pagos.length > 1 ? "Combinado: " + det.pagos.map((p) => `${medioTxt(p.medio)} ${$m(p.valor)}`).join(" + ") : medioTxt(d.medio || "efectivo");
  return { e, x, det, items, elect, ivas, desc, medio,
    titulo: elect ? "FACTURA ELECTRÓNICA DE VENTA" : "DOCUMENTO EQUIVALENTE ELECTRÓNICO TIQUETE DE MÁQUINA REGISTRADORA CON SISTEMA P.O.S.",
    codigo: elect ? "CUFE" : "CUDE",
    vence: d.forma === "credito" ? sumaDias(d.fecha, +det.plazo || 30) : d.fecha,
    resp: e.responsable_iva === 0 ? "No responsable de IVA" : "Responsable de IVA",
    cant: items.reduce((s, i) => s + (+i.cantidad || 0), 0),
    res: elect ? x.res_fv : x.res_pos,
    rep: elect ? "Representación gráfica de factura de venta electrónica" : "Representación gráfica del documento equivalente electrónico tiquete de máquina registradora con sistema P.O.S.",
    legal: "Este documento se asimila en todos sus efectos a una letra de cambio de conformidad con el Art. 774 del Código de Comercio. Autorizo que en caso de incumplimiento de esta obligación sea reportado a las centrales de riesgo; se cobrarán intereses por mora.",
    total: d.total - (d.retencion || 0) };
}

const pU = (i) => ((+i.base || 0) + (+i.iva || 0)) / ((+i.cantidad) || 1);

function htmlTirilla(d) {
  const F = datosFac(d), e = F.e, r = (a, b, c = "") => `<div class="t-r ${c}"><span>${a}</span><span>${b}</span></div>`;
  return `<div class="tir">${logoDoc()}
    <div class="t-c t-b t-g">${esc(e.nombre)}</div>
    <div class="t-c">NIT ${esc(e.nit || "")} · ${F.resp}</div>
    ${e.direccion || e.ciudad ? `<div class="t-c">${esc([e.direccion, e.ciudad].filter(Boolean).join(", "))}</div>` : ""}
    ${e.telefono || F.x.correo ? `<div class="t-c">${esc([e.telefono, F.x.correo].filter(Boolean).join(" · "))}</div>` : ""}
    ${F.x.web ? `<div class="t-c">${esc(F.x.web)}</div>` : ""}
    <hr><div class="t-c t-b">Cliente</div>${r("Nombre:", esc(d.tercero || "Consumidor final"))}${r("NIT / CC:", esc(d.tercero_doc || ""))}${d.tercero_dir ? r("Dirección:", esc(d.tercero_dir)) : ""}${d.tercero_tel ? r("Teléfono:", esc(d.tercero_tel)) : ""}
    <hr><div class="t-c t-b">${F.titulo}</div><div class="t-c">N° ${esc(d.numero)}</div>${d.estado === "anulado" ? '<div class="t-c t-b">*** ANULADO ***</div>' : ""}
    <hr>${r("Fecha:", fH(d.creado) && d.creado.slice(0, 10) === d.fecha ? fH(d.creado) : fF(d.fecha))}${r("Vencimiento:", fF(F.vence))}${r("Forma de pago:", d.forma === "credito" ? "Crédito" : "Contado")}${r("Método:", esc(F.medio))}
    <table class="t-it"><tr><th>#</th><th>Ítem</th><th class="n">Cant</th><th class="n">P.Unit</th><th class="n">Total</th></tr>
      ${F.items.map((i, k) => `<tr><td>${k + 1}.</td><td>${esc(i.nombre || i.descripcion)}${i.descuento ? `<br><small>Desc. ${i.descuento_pct}%: −${$m(i.descuento)}</small>` : ""}</td><td class="n">${(+i.cantidad).toLocaleString("es-CO")}</td><td class="n">${Math.round(pU(i)).toLocaleString("es-CO")}</td><td class="n">${Math.round((+i.base || 0) + (+i.iva || 0)).toLocaleString("es-CO")}</td></tr>`).join("")}</table>
    <hr>${r("Subtotal:", $m(d.subtotal))}${F.desc ? r("Descuentos:", "−" + $m(F.desc)) : ""}${Object.entries(F.ivas).map(([p, v]) => r(`IVA (${+p}%):`, $m(v))).join("") || r("IVA:", $m(d.iva))}${d.retencion ? r("Retención:", "−" + $m(d.retencion)) : ""}
    ${r("TOTAL", $m(F.total), "t-tot")}
    <hr>${d.detalle && d.detalle.recibido && (d.medio === "efectivo" || d.detalle.efectivo) ? r("Total recibido:", $m(d.detalle.recibido)) + r("Cambio:", $m(d.detalle.cambio)) : ""}${d.forma === "credito" ? r("Saldo pendiente:", $m(d.pendiente ?? F.total)) : ""}
    ${r("Líneas: " + F.items.length, "Productos: " + F.cant.toLocaleString("es-CO"), "t-p")}
    <hr>${qrDoc(d, F, "t-qr")}<div class="t-c t-b">${F.codigo}:</div><div class="t-c t-cufe">${esc(d.cufe || "")}</div>
    <div class="t-c"><b>Generado:</b> ${fH(d.creado)}</div>
    <hr><div class="t-c t-p">${F.legal}</div>
    ${F.res ? `<div class="t-c t-p">${esc(F.res)}</div>` : ""}
    <div class="t-c t-p t-b">${F.rep}</div>
    <div class="t-c t-b" style="margin-top:6px">¡Gracias por su compra!</div></div>`;
}

function htmlFactura(d) {
  const F = datosFac(d), e = F.e;
  return `<div class="fac">
    <div class="f-cab"><div class="f-logo">${logoDoc()}</div>
      <div class="f-emp"><b>${esc(e.nombre)}</b><br>NIT ${esc(e.nit || "")}<br>${esc([e.direccion, e.ciudad].filter(Boolean).join(", "))}${F.x.correo || F.x.web ? `<br>${esc([F.x.correo, F.x.web].filter(Boolean).join("  "))}` : ""}${e.telefono ? `<br>Tel: ${esc(e.telefono)}` : ""}${e.actividad ? `<br><small>${esc(e.actividad)}</small>` : ""}</div>
      <div class="f-num">${F.elect ? "FACTURA ELECTRÓNICA DE VENTA" : "DOCUMENTO EQUIVALENTE ELECTRÓNICO P.O.S."}<div class="f-no">No. ${esc(d.numero)}</div>${F.resp}${d.estado === "anulado" ? '<div class="f-anu">ANULADO</div>' : ""}</div></div>
    <table class="f-cli"><tr><th>SEÑOR(ES)</th><td colspan="3">${esc(d.tercero || "Consumidor final")}</td><th class="f-fe">FECHA DE EXPEDICIÓN</th></tr>
      <tr><th>DIRECCIÓN</th><td colspan="3">${esc(d.tercero_dir || "")}</td><td class="f-fe">${fF(d.fecha)}</td></tr>
      <tr><th>TELÉFONO</th><td>${esc(d.tercero_tel || "")}</td><th>NIT / CC</th><td>${esc(d.tercero_doc || "")}</td><th class="f-fe">FECHA DE VENCIMIENTO</th></tr>
      <tr><th>CORREO</th><td colspan="3">${esc(d.tercero_correo || "")}</td><td class="f-fe">${fF(F.vence)}</td></tr></table>
    <table class="f-it"><tr><th>ID</th><th>Ítem</th><th>Unidad</th><th class="n">Precio</th><th class="n">Cantidad</th><th class="n">Descuento</th><th class="n">IVA</th><th class="n">Subtotal</th></tr>
      ${F.items.map((i, k) => `<tr><td>${k + 1}</td><td>${esc(i.nombre || i.descripcion)}</td><td>Unidad</td><td class="n">${$m(i.precio)}</td><td class="n">${(+i.cantidad).toLocaleString("es-CO")}</td><td class="n">${i.descuento ? $m(i.descuento) : ""}</td><td class="n">${+i.iva_pct ? (+i.iva_pct) + "%" : ""}</td><td class="n">${$m(i.base)}</td></tr>`).join("")}
      <tr class="f-relleno"><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td></tr></table>
    <div class="f-pie"><div class="f-info">${qrDoc(d, F, "f-qr")}Moneda: COP<br>Generado: ${fH(d.creado)}<br>Forma de pago: ${d.forma === "credito" ? "Crédito" : "Contado"}<br>Medio de pago: ${esc(F.medio)}<br>Tipo de factura: ${F.elect ? "Factura electrónica de venta" : "Documento equivalente P.O.S."}<br>Tipo de operación: Estándar
        ${d.detalle && d.detalle.recibido && (d.medio === "efectivo" || d.detalle.efectivo) ? `<br>Recibido: ${$m(d.detalle.recibido)} · Cambio: ${$m(d.detalle.cambio)}` : ""}${d.forma === "credito" ? `<br>Saldo pendiente: ${$m(d.pendiente ?? F.total)}` : ""}
        <div class="f-cufe"><b>${F.codigo}:</b> ${esc(d.cufe || "")}</div></div>
      <div class="f-tot"><div class="f-r"><span>Subtotal</span><span>${$m(d.subtotal)}</span></div>${F.desc ? `<div class="f-r"><span>Descuentos</span><span>−${$m(F.desc)}</span></div>` : ""}
        ${Object.entries(F.ivas).map(([p, v]) => `<div class="f-r"><span>IVA (${+p}%)</span><span>${$m(v)}</span></div>`).join("") || `<div class="f-r"><span>IVA</span><span>${$m(d.iva)}</span></div>`}
        ${d.retencion ? `<div class="f-r"><span>Retención en la fuente</span><span>−${$m(d.retencion)}</span></div>` : ""}
        <div class="f-r f-total"><span>Total</span><span>${$m(F.total)}</span></div>
        <div class="f-r f-peq"><span></span><span>Total de líneas: ${F.items.length}</span></div><div class="f-r f-peq"><span></span><span>Cantidad total: ${F.cant.toLocaleString("es-CO")}</span></div></div></div>
    <div class="f-legal">${F.legal}</div>
    <div class="f-firmas"><div>ELABORADO POR</div><div>ACEPTADA, FIRMA Y/O SELLO Y FECHA</div></div>
    <div class="f-res">${F.res ? esc(F.res) + "<br>" : ""}<b>${F.rep}</b></div></div>`;
}


/* ------------------------------------------------------------------ logo de la empresa en los documentos */
function logoDoc() { const l = S.estado.empresa && S.estado.empresa.logo; return l ? `<img class="logo-doc" src="api/empresa/logo?v=${l}" alt="">` : ""; }

function achicarLogo(file) {
  return new Promise((ok, mal) => {
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) return mal(new Error("El logo debe ser una imagen PNG o JPG"));
    const img = new Image(), url = URL.createObjectURL(file);
    img.onload = () => {
      const k = Math.min(1, 480 / img.width, 240 / img.height), c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k));
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
      let d = c.toDataURL("image/png"); if (d.length > 500000) d = c.toDataURL("image/jpeg", 0.85);
      ok(d);
    };
    img.onerror = () => mal(new Error("No se pudo leer la imagen"));
    img.src = url;
  });
}


/* ------------------------------------------------------------------ código QR de práctica (no apunta a la DIAN ni a ningún sitio) */
function qrDoc(d, F, cls) {
  if (typeof qrcode !== "function") return "";
  const sinTilde = (t) => String(t || "").normalize("NFD").replace(/[̀-ͯ]/g, "");
  const txt = ["DOCUMENTO DIDACTICO - SIN VALIDEZ FISCAL", "Taller de formacion SENA",
    `${F.elect ? "Factura electronica de venta" : "Documento equivalente POS"} ${d.numero}`,
    `Emisor: ${sinTilde(F.e.nombre)} NIT ${F.e.nit || ""}`, `Fecha: ${d.fecha}`, `Cliente: ${d.tercero_doc || ""}`,
    `Total: ${Math.round(F.total)}`, `${F.codigo}: ${(d.cufe || "").slice(0, 32)}`].map(sinTilde).join("\n");
  try {
    const q = qrcode(0, "M"); q.addData(txt); q.make();
    return `<div class="${cls}">${q.createSvgTag({ cellSize: 2, margin: 0, scalable: true })}</div>`;
  } catch (e) { return ""; }
}


/* ------------------------------------------------------------------ marca de agua «DIDÁCTICO» (la configura el instructor) */
const MARCA_MODOS = [["mosaico", "Mosaico inclinado"], ["mosaico_vertical", "Mosaico vertical"], ["horizontal", "Mosaico horizontal"], ["diagonal", "Una grande en diagonal"], ["centro", "Una en el centro"], ["vertical", "Una vertical"]];

const MARCA_TAM = [["pequena", "Pequeña"], ["mediana", "Mediana"], ["grande", "Grande"]];

const MARCA_OPAC = [["suave", "Suave"], ["media", "Media"], ["fuerte", "Fuerte"]];

function svgMarca(M) {
  const op = { suave: 0.06, media: 0.1, fuerte: 0.16 }[M.opac] || 0.06;
  const k = { pequena: 0.7, mediana: 1, grande: 1.4 }[M.tam] || 1;
  const frase = String(M.texto || "DIDÁCTICO").slice(0, 40).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const n = Math.max(String(M.texto || "DIDÁCTICO").slice(0, 40).length, 9), L = (fs) => n * fs * 0.72 + fs;
  const T = (x, y, fs, rot, cx, cy) => `<text x="${x}" y="${y}" text-anchor="middle" dominant-baseline="middle" font-family="Arial,Helvetica,sans-serif" font-weight="700" font-size="${fs}" letter-spacing="${Math.round(fs / 10)}" fill="#000" fill-opacity="${op}"${rot ? ` transform="rotate(${rot} ${cx} ${cy})"` : ""}>${frase}</text>`;
  let w, h, txt, rep = true;
  const fz = 30 * k, l = L(fz);
  if (M.modo === "mosaico") { w = l * 0.92 + 30; h = l * 0.55 + 40; txt = T(w / 2, h / 2, fz, -30, w / 2, h / 2); }
  else if (M.modo === "mosaico_vertical") { w = 90 * k; h = l + 30; txt = T(w / 2, h / 2, fz, -90, w / 2, h / 2); }
  else if (M.modo === "horizontal") { w = l + 30; h = 90 * k; txt = T(w / 2, h / 2, fz, 0); }
  else {
    rep = false;
    const fs = { pequena: 80, mediana: 115, grande: 150 }[M.tam] || 115;
    const lg = Math.max(1000, L(fs) + 60);
    if (M.modo === "diagonal") { w = Math.max(1000, L(fs * 1.25) * 0.8); h = w; txt = T(w / 2, h / 2, fs * 1.25, -38, w / 2, h / 2); }
    else if (M.modo === "vertical") { w = 300; h = lg; txt = T(150, lg / 2, fs, -90, 150, lg / 2); }
    else { w = lg; h = 300; txt = T(lg / 2, 150, fs, 0); }
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.round(w)}" height="${Math.round(h)}" viewBox="0 0 ${Math.round(w)} ${Math.round(h)}">${txt}</svg>`;
  return { url: "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg), rep };
}

function cssMarca(M, sel) {
  if (!M || !M.activa) return "";
  const { url, rep } = svgMarca(M);
  return `${sel}{content:"";position:absolute;inset:0;pointer-events:none;z-index:2;background:url("${url}") ${rep ? "repeat" : "no-repeat center / contain"};-webkit-print-color-adjust:exact;print-color-adjust:exact}`;
}

document.addEventListener("input", (ev) => { if (ev.target.id === "martxt") aplicarMarca({ ...(S.estado.marca_agua || {}), activa: $("#maract").checked, modo: $("#marmod").value, tam: $("#martam").value, opac: $("#marop").value, texto: ev.target.value.trim() || "DIDÁCTICO" }); });

function aplicarMarca(M) {
  M = M || (S.estado && S.estado.marca_agua) || { activa: true, modo: "mosaico", tam: "mediana", opac: "suave" };
  let st = document.getElementById("estilo-marca");
  if (!st) { st = document.createElement("style"); st.id = "estilo-marca"; document.head.appendChild(st); }
  const t = cssMarca(M, ".doc-imp::before,#zona-imp .tir::before,#zona-imp .fac::before");
  if (st.textContent !== t) st.textContent = t;
}

function tarjetaMarcaAgua() {
  const M = S.estado.marca_agua || { activa: true, modo: "mosaico", tam: "mediana", opac: "suave" };
  const sel = (id, L, v) => `<select id="${id}" style="width:auto">${L.map(([k, t]) => `<option value="${k}" ${k === v ? "selected" : ""}>${t}</option>`).join("")}</select>`;
  return `<details class="tarjeta" id="tmarca"><summary style="cursor:pointer"><b>🖨 Marca de agua en los documentos</b> <span class="ayuda" id="martit">«${esc(M.texto || "DIDÁCTICO")}»</span> <span class="etq ${M.activa ? "v" : ""}" id="marest">${M.activa ? "Puesta · " + (MARCA_MODOS.find((m) => m[0] === M.modo) || [, ""])[1] : "Quitada"}</span></summary>
    <p class="ayuda">Escriba la frase que quiere (hasta 40 letras; si la deja vacía vuelve a «DIDÁCTICO») y oprima Enter. Sale en todos los documentos de todas las empresas (tirillas, facturas, compras, recibos, egresos, arqueo), en pantalla y al imprimir. Aunque la quite, cada documento conserva la leyenda pequeña «Documento didáctico… sin validez fiscal» y el QR sigue diciendo que es didáctico.</p>
    <div class="acciones" style="align-items:center;flex-wrap:wrap"><label style="display:flex;gap:8px;align-items:center;margin:0;color:var(--texto);cursor:pointer"><input type="checkbox" id="maract" ${M.activa ? "checked" : ""} style="width:auto;transform:scale(1.3)"> Poner la marca de agua</label>
      <label style="margin:0">Frase</label><input id="martxt" maxlength="40" value="${esc(M.texto || "DIDÁCTICO")}" style="width:220px" placeholder="DIDÁCTICO">
      <label style="margin:0">Forma</label>${sel("marmod", MARCA_MODOS, M.modo)}<label style="margin:0">Tamaño</label>${sel("martam", MARCA_TAM, M.tam)}<label style="margin:0">Intensidad</label>${sel("marop", MARCA_OPAC, M.opac)}</div>
    <div class="doc-imp marca-prev" id="marprev"><div class="cab" style="margin-bottom:6px"><b>Vista previa</b><span class="num" style="font-size:15px">FV-0001</span></div>
      <div class="renglon"><span>Producto de ejemplo</span><span>$ 100.000</span></div><div class="renglon"><span>IVA (19%)</span><span>$ 19.000</span></div><div class="renglon fuerte"><span>Total</span><span>$ 119.000</span></div></div></details>`;
}

document.addEventListener("change", (ev) => {
  if (!["maract", "martxt", "marmod", "martam", "marop"].includes(ev.target.id)) return;
  const body = { texto: $("#martxt").value.trim() || "DIDÁCTICO", activa: $("#maract").checked, modo: $("#marmod").value, tam: $("#martam").value, opac: $("#marop").value };
  aplicarMarca(body);
  intenta(async () => {
    const r = await api("instructor/marca_agua", { method: "PUT", body });
    S.estado.marca_agua = r.marca_agua; aplicarMarca();
    $("#marest").textContent = r.marca_agua.activa ? "Puesta · " + (MARCA_MODOS.find((m) => m[0] === r.marca_agua.modo) || [, ""])[1] : "Quitada";
    $("#martit").textContent = "«" + (r.marca_agua.texto || "DIDÁCTICO") + "»";
    $("#marest").className = "etq " + (r.marca_agua.activa ? "v" : "");
    toast(r.marca_agua.activa ? "Marca de agua guardada" : "Marca de agua quitada");
  });
});

// ------------------------------------------------------------------ opciones que aún no existen
RUTAS.pronto = async (p) => {
  const x = PRONTO[p[0]] || ["Próximamente", ""];
  marco(x[0], `<h1>${x[0]}</h1><p class="sub">${x[1]}</p><div class="aviso">🛠️ Esta opción es propia de un sistema contable, pero <b>todavía no está habilitada en el taller</b>. Por ahora pregúntele al instructor cómo registrar este caso.</div>`);
};

/* ===== Programa único (2026-11-29): lo que traía Activos II, ahora en los dos talleres ===== */
const $d = (v) => (v == null || v === "") ? "" : "$ " + Number(v).toLocaleString("es-CO", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const AREAS = { admin: "Administración (gasto 51)", ventas: "Ventas (gasto 52)" };
const TRAT_IVA = [["costo", "IVA como mayor valor del activo (se suma al costo)"], ["135595", "Anticipo de impuestos 135595 (activo fijo real productivo)"], ["descontable", "IVA descontable 240810"]];
RUTAS.activos = async (p) => {
  await recargarMaestros();
  if (p[0] === "nuevo") return nuevoActivo();
  if (p[0] && p[1] === "editar") return nuevoActivo(+p[0]);
  if (p[0]) return fichaActivo(+p[0]);
  const r = await api("activos");
  const vig = r.activos.filter((a) => a.estado === "activo"), ret = r.activos.filter((a) => a.estado !== "activo");
  const tot = (k) => vig.reduce((s, a) => s + (a[k] || 0), 0);
  const fila = (a) => `<tr class="clic" onclick="location.hash='#/activos/${a.id}'"><td><b>${esc(a.codigo)}</b></td><td>${esc(a.nombre)}<div class="ayuda">${esc(a.clase_nombre)} · cuenta ${esc(a.cuenta)}</div></td>
    <td class="ayuda">${esc(a.metodo_nombre)}${a.clase !== "terrenos" ? ` · ${a.vida_meses} meses` : ""}</td><td class="n">${$m(a.costo)}</td><td class="n">${$m(a.acumulada)}</td><td class="n"><b>${$m(a.valor_libros)}</b></td>
    <td>${a.estado === "activo" ? `<span class="etq v">${a.meses_depreciados} mes(es)</span>` : `<span class="etq r">${esc(a.estado)}</span>`}</td></tr>`;
  marco("Activos fijos", `<div class="entre"><div><h1>Activos fijos e intangibles</h1><p class="sub">Propiedades, planta y equipo (Sección 17) y licencias (Sección 18). Cada activo tiene su hoja de vida.</p></div>
    <div class="acciones">${puede("activos") ? '<a class="btn" href="#/activos/nuevo">+ Nuevo activo</a><a class="btn sec" href="#/depreciacion">Depreciación del mes</a>' : ""}</div></div>
    <div class="cuadros"><div class="cuadro"><div class="et">Activos en uso</div><div class="val">${vig.length}</div></div><div class="cuadro"><div class="et">Costo</div><div class="val">${$m(tot("costo"))}</div></div>
      <div class="cuadro"><div class="et">Depreciación y amortización acumulada</div><div class="val">${$m(tot("acumulada"))}</div></div><div class="cuadro"><div class="et">Valor en libros</div><div class="val">${$m(tot("valor_libros"))}</div></div></div>
    ${vig.length ? `<div class="tabla-env"><table><tr><th>Código</th><th>Activo</th><th>Método</th><th class="n">Costo</th><th class="n">Acumulada</th><th class="n">Valor en libros</th><th>Depreciado</th></tr>${vig.map(fila).join("")}
      <tr class="total"><td colspan="3">Totales</td><td class="n">${$m(tot("costo"))}</td><td class="n">${$m(tot("acumulada"))}</td><td class="n">${$m(tot("valor_libros"))}</td><td></td></tr></table></div>`
    : '<div class="tarjeta ayuda">Todavía no hay activos. Regístrelos con «+ Nuevo activo» (compra o saldo inicial).</div>'}
    ${ret.length ? `<h2>Vendidos o dados de baja</h2><div class="tabla-env"><table><tr><th>Código</th><th>Activo</th><th>Método</th><th class="n">Costo</th><th class="n">Acumulada</th><th class="n">Valor en libros</th><th>Estado</th></tr>${ret.map(fila).join("")}</table></div>` : ""}`);
};
function camposTecnicos(a = {}) {
  return `<h3>Depreciación o amortización</h3><div class="campos">
    <div class="campo"><label>Método</label><select name="metodo" id="am">${Object.entries(S.metodos || {}).map(([k, v]) => `<option value="${k}" ${k === (a.metodo || "linea_recta") ? "selected" : ""}>${v}</option>`).join("")}</select></div>
    <div class="campo"><label>Vida útil (meses)</label><input name="vida_meses" value="${a.vida_meses ?? ""}" inputmode="numeric" placeholder="ej. 60 = 5 años"></div>
    <div class="campo"><label>Valor residual</label><input name="residual" value="${a.residual ?? ""}" inputmode="numeric" placeholder="0"></div>
    <div class="campo" id="aunid"><label>Unidades totales esperadas (km, horas…)</label><input name="unidades_total" value="${a.unidades_total || ""}" inputmode="numeric"></div>
    <div class="campo"><label>Fecha en que empieza a usarse</label><input type="date" name="fecha_uso" value="${a.fecha_uso || ""}"></div></div>
    <p class="ayuda" style="margin-top:-4px">La depreciación empieza el mes en que el activo está disponible para usarse (17.20). Saldos decrecientes necesita valor residual; si no hay residual use doble saldo decreciente. Los terrenos no se deprecian.</p>`;
}
function ligarTecnicos() { const m = $("#am"); const u = () => $("#aunid").classList.toggle("oculto", m.value !== "unidades"); m.onchange = u; u(); }
async function nuevoActivo(editId) {
  if (!S.metodos) { const r = await api("activos"); S.metodos = r.metodos; S.clases = r.clases; }
  const A = editId ? await api("activos/" + editId) : null;
  const optClase = Object.entries(S.clases).map(([k, c]) => `<option value="${k}">${esc(c.nombre)} (${c.activo})</option>`).join("");
  marco(A ? `Editar ${A.codigo}` : "Nuevo activo", `<a class="btn gris" href="${A ? "#/activos/" + A.id : "#/activos"}">← Volver</a><h1 style="margin-top:12px">${A ? `Editar ${esc(A.codigo)} · ${esc(A.nombre)}` : "Nuevo activo fijo o intangible"}</h1>
    ${A ? `<div class="aviso">Puede cambiar todo: datos, valores, IVA, proveedor, forma de pago, método, vida útil, residual y fechas. Al guardar se rehace el asiento de <b>${esc(A.documento_numero || "la compra")}</b> (mismo número)${A.depreciaciones.length ? ` y se recalculan las <b>${A.depreciaciones.length}</b> depreciaciones ya registradas de este activo` : ""}.</div>` : ""}
    <div class="tarjeta" id="fa"><div class="acciones" style="margin-top:0"><label style="display:flex;gap:6px;align-items:center;margin:0"><input type="radio" name="modo" value="compra" checked style="width:auto"> Compra (factura del proveedor)</label>
      <label style="display:flex;gap:6px;align-items:center;margin:0"><input type="radio" name="modo" value="inicial" style="width:auto"> Saldo inicial (la empresa ya lo tenía)</label></div>
    <div class="campos"><div class="campo"><label>Nombre del activo</label><input name="nombre" placeholder="ej. Furgoneta TRX-915"></div>
      <div class="campo"><label>Código (opcional)</label><input name="codigo" placeholder="PPE-001"></div>
      <div class="campo"><label>Clase</label><select name="clase" id="acl">${optClase}</select></div>
      <div class="campo"><label>Lo usa el área de</label><select name="area">${Object.entries(AREAS).map(([k, v]) => `<option value="${k}">${v}</option>`).join("")}</select></div>
      <div class="campo"><label>Fecha de compra</label><input type="date" name="fecha" id="afe" value="${hoy()}"></div>
      <div class="campo"><label>Ubicación</label><input name="ubicacion"></div><div class="campo"><label>Responsable</label><input name="responsable"></div></div>
    <div id="acompra"><h3>Factura de compra</h3><div class="campos">
      <div class="campo"><label>Proveedor</label><select name="tercero_id">${A && A.compra && A.compra.tercero_id && !S.m.terceros.some((t) => t.id == A.compra.tercero_id && (t.tipo === "proveedor" || t.tipo === "ambos")) ? optTerceros(null) : optTerceros("proveedor")}</select></div>
      <div class="campo"><label>N.º de la factura</label><input name="referencia" placeholder="FV-0000"></div>
      <div class="campo"><label>Precio del activo sin IVA</label><input name="precio" inputmode="numeric" class="acal"></div>
      <div class="campo"><label>IVA %</label><select name="iva_pct" class="acal"><option>19</option><option>5</option><option>0</option></select></div>
      <div class="campo"><label>Tratamiento del IVA</label><select name="iva_trat" class="acal">${TRAT_IVA.map(([k, v]) => `<option value="${k}">${v}</option>`).join("")}</select></div>
      <div class="campo"><label>Retención en la fuente (%) sobre el precio</label><input name="retencion_pct" inputmode="decimal" placeholder="0 (compras 2,5 · vehículos 1)" class="acal"></div></div>
      <h3 style="margin-bottom:4px">Costos para dejarlo listo para usar <span class="ayuda" style="font-weight:400">(instalación, transporte, matrícula…)</span></h3>
      <div class="tabla-env"><table id="aad"><tr><th>Descripción</th><th class="n" style="width:150px">Valor sin IVA</th><th class="n" style="width:90px">IVA %</th><th></th></tr></table></div>
      <div class="acciones"><button class="btn gris peq" id="aaddb">+ Costo adicional</button></div>
      ${selectorMedio("a", true, "banco")}<div id="aprev"></div></div>
    <div id="ainicial" class="oculto"><h3>Saldo inicial</h3><div class="campos"><div class="campo"><label>Costo histórico</label><input name="costo" inputmode="numeric"></div>
      <div class="campo"><label>Depreciación acumulada a la fecha</label><input name="acum_inicial" inputmode="numeric" placeholder="0"></div></div>
      <p class="ayuda">Queda contra aporte de los socios (310505). Si ya tenía depreciación, la vida útil que escriba abajo debe contar desde la fecha en que empezó a usarse.</p></div>
    ${camposTecnicos({ fecha_uso: hoy() })}
    <div class="campo"><label>Observaciones</label><input name="observaciones"></div>
    <div class="acciones"><button class="btn" id="bga">${A ? "Guardar cambios" : "Guardar activo"}</button><a class="btn gris" href="${A ? "#/activos/" + A.id : "#/activos"}">Cancelar</a></div></div>`);
  ligarMedio("a"); ligarTecnicos();
  const modo = () => $("[name=modo]:checked").value;
  $$("[name=modo]").forEach((r) => r.onchange = () => { $("#acompra").classList.toggle("oculto", modo() !== "compra"); $("#ainicial").classList.toggle("oculto", modo() === "compra"); });
  $("#afe").onchange = () => { $("[name=fecha_uso]").value = $("#afe").value; };
  const adic = () => $$("#aad tr").slice(1).map((tr) => ({ descripcion: $("[data-k=descripcion]", tr).value, valor: nm($("[data-k=valor]", tr).value), iva_pct: nm($("[data-k=iva_pct]", tr).value) })).filter((x) => x.valor > 0);
  const prev = () => { const d = form("#fa"); const pr = nm(d.precio), ad = adic(); const iva = Math.round(pr * nm(d.iva_pct) / 100) + ad.reduce((s, x) => s + Math.round(x.valor * x.iva_pct / 100), 0);
    const base = pr + ad.reduce((s, x) => s + x.valor, 0), costo = base + (d.iva_trat === "costo" ? iva : 0), ret = Math.round(pr * nm(d.retencion_pct) / 100);
    $("#aprev").innerHTML = pr ? `<div style="max-width:380px;margin-left:auto"><div class="renglon"><span>Precio + costos adicionales</span><span>${$m(base)}</span></div><div class="renglon"><span>IVA</span><span>${$m(iva)}</span></div>
      ${ret ? `<div class="renglon"><span>Retención en la fuente</span><span>-${$m(ret)}</span></div>` : ""}<div class="renglon"><span>Valor a pagar al proveedor</span><span>${$m(base + iva - ret)}</span></div>
      <div class="renglon fuerte"><span>Costo del activo</span><span>${$m(costo)}</span></div></div>` : ""; };
  $("#aaddb").onclick = () => { const tr = document.createElement("tr"); tr.innerHTML = `<td><input data-k="descripcion" placeholder="ej. Instalación"></td><td><input data-k="valor" inputmode="numeric"></td><td><input data-k="iva_pct" value="0"></td><td><button class="x">×</button></td>`;
    $("#aad").appendChild(tr); $$("input", tr).forEach((i) => i.oninput = prev); $(".x", tr).onclick = () => { tr.remove(); prev(); }; };
  $$(".acal").forEach((i) => { i.oninput = prev; i.onchange = prev; });
  $("#acl").onchange = () => { if ($("#acl").value === "licencias") $("#am").value = "linea_recta"; ligarTecnicos(); };
  $("#bga").onclick = () => intenta(async () => {
    const d = form("#fa"); d.modo = modo(); d.adicionales = adic();
    ["precio", "costo", "acum_inicial", "residual", "vida_meses", "unidades_total", "retencion_pct"].forEach((k) => d[k] = nm(d[k]));
    if (A) { const r = await api(`activos/${A.id}/editar_todo`, { body: d }); const ch = (r.depreciaciones || []).filter((x) => x.antes !== x.ahora).length;
      toast(`${r.numero} actualizado${r.depreciaciones && r.depreciaciones.length ? ` · ${ch} depreciación(es) recalculada(s)` : ""}`); location.hash = "#/activos/" + A.id; return; }
    const r = await api("activos", { body: d }); toast(`Activo registrado con ${r.numero}`); location.hash = "#/activos/" + r.id;
  });
  if (A) {
    const C = A.compra || {}, F = $("#fa");
    const pon = (n, v) => { const i = $(`[name=${n}]`, F); if (i && v !== undefined && v !== null) i.value = v; };
    if (C.modo === "inicial") { $("[name=modo][value=inicial]").checked = true; $("[name=modo][value=inicial]").onchange(); }
    pon("nombre", A.nombre); pon("codigo", A.codigo); pon("clase", A.clase); pon("area", A.area); pon("fecha", A.fecha_compra); pon("ubicacion", A.ubicacion || ""); pon("responsable", A.responsable || "");
    pon("metodo", A.metodo); pon("vida_meses", A.vida_meses); pon("residual", A.residual || 0); pon("unidades_total", A.unidades_total || ""); pon("fecha_uso", A.fecha_uso);
    pon("observaciones", C.observaciones || "");
    if (C.modo === "inicial") { pon("costo", C.costo); pon("acum_inicial", C.acum_inicial || 0); }
    else {
      pon("tercero_id", C.tercero_id); pon("referencia", C.referencia || ""); pon("precio", C.precio); pon("iva_pct", C.iva_pct); pon("iva_trat", C.iva_trat); pon("retencion_pct", C.retencion_pct || "");
      if ($("#aforma")) $("#aforma").value = C.forma === "credito" ? "credito" : "contado";
      if (C.medio) $("#amedio").value = C.medio;
      if (C.banco_id) pon("banco_id", C.banco_id);
      (C.adicionales || []).forEach((x) => { $("#aaddb").onclick(); const tr = $$("#aad tr").pop(); $("[data-k=descripcion]", tr).value = x.descripcion || ""; $("[data-k=valor]", tr).value = x.valor || 0; $("[data-k=iva_pct]", tr).value = x.iva_pct || 0; });
    }
    ligarMedio("a"); ligarTecnicos(); prev();
  }
}
async function fichaActivo(id) {
  const [a, cat] = await Promise.all([api("activos/" + id), S.metodos ? null : api("activos")]);
  if (cat) { S.metodos = cat.metodos; S.clases = cat.clases; }
  const vivo = a.estado === "activo", ed = puede("activos") && vivo;
  const NOV = { alta: "Alta", mantenimiento: "Mantenimiento (gasto)", mejora: "Mejora (mayor valor)", estimacion: "Cambio de estimación", venta: "Venta", baja: "Baja" };
  const dato = (t, v) => `<div><label>${t}</label>${v}</div>`;
  marco(`Hoja de vida ${a.codigo}`, `<div class="acciones no-imp"><a class="btn gris" href="#/activos">← Volver</a><button class="btn sec" onclick="print()">Imprimir</button></div>
    <div class="entre"><div><h1>${esc(a.codigo)} · ${esc(a.nombre)}</h1><p class="sub">${esc(a.clase_nombre)} · cuenta ${esc(a.cuenta)} · ${esc(AREAS[a.area] || a.area)}</p></div>
      ${vivo ? "" : `<span class="etq r">${esc(a.estado)}</span>`}</div>
    ${(() => { if (!puede("contab")) return ""; const ret = !vivo && [...a.novedades].reverse().find((n) => (n.tipo === "venta" || n.tipo === "baja") && n.documento_id);
      if (ret) return `<div class="aviso no-imp entre"><span>Este activo está <b>${esc(a.estado)}</b> con ${esc(ret.numero || "")}. Si se registró por error, puede reversarlo: se anula el asiento y el activo vuelve a quedar activo.</span><button class="btn rojo peq" id="brevret" data-doc="${ret.documento_id}" data-num="${esc(ret.numero || "")}">↩ Reversar la ${ret.tipo === "venta" ? "venta" : "baja"}</button></div>`;
      if (vivo && a.documento_id) return `<div class="acciones no-imp" style="margin-top:0"><button class="btn gris peq" id="belact" style="margin-left:auto" data-doc="${a.documento_id}" data-num="${esc(a.documento_numero || "")}">🗑 Eliminar este activo (anular ${esc(a.documento_numero || "la compra")})</button></div>`;
      return ""; })()}
    <div class="cuadros"><div class="cuadro"><div class="et">Costo</div><div class="val">${$m(a.costo)}</div></div><div class="cuadro"><div class="et">${a.intangible ? "Amortización" : "Depreciación"} acumulada</div><div class="val">${$m(a.acumulada)}</div></div>
      <div class="cuadro"><div class="et">Valor en libros</div><div class="val">${$m(a.valor_libros)}</div></div><div class="cuadro"><div class="et">Meses ${a.intangible ? "amortizados" : "depreciados"}</div><div class="val">${a.meses_depreciados}${a.clase !== "terrenos" ? ` / ${a.re_desde ? a.re_desde - 1 + a.re_vida : a.vida_meses}` : ""}</div></div></div>
    <div class="tarjeta"><h3 style="margin-top:0">Ficha del activo</h3><div class="campos">
      ${dato("Fecha de compra", esc(a.fecha_compra))}${dato("Empieza a usarse", esc(a.fecha_uso))}${dato("Soporte", a.documento_id ? `<a href="#/doc/${a.documento_id}">${esc(a.documento_numero || a.soporte)}</a>` : esc(a.soporte || ""))}
      ${dato("Método", esc(a.metodo_nombre) + (a.tasa ? ` · tasa ${String(a.tasa).replace(".", ",")} % anual` : ""))}${dato("Vida útil", a.clase === "terrenos" ? "No se deprecia" : `${a.vida_meses} meses (${cnt(a.vida_meses / 12)} años)`)}
      ${dato("Valor residual", $m(a.residual))}${a.metodo === "unidades" ? dato("Unidades totales", cnt(a.unidades_total)) : ""}${a.acum_inicial ? dato("Acumulada al iniciar", $m(a.acum_inicial)) : ""}
      ${dato("Ubicación", esc(a.ubicacion || "—"))}${dato("Responsable", esc(a.responsable || "—"))}</div>
      ${a.re_desde ? `<div class="aviso">Cambio de estimación desde el mes ${a.re_desde}: base ${$m(a.re_base)}, residual ${$m(a.re_residual)}, vida restante ${a.re_vida} meses → cuota ${$m(Math.round((a.re_base - a.re_residual) / a.re_vida))} al mes.</div>` : ""}
      ${ed ? `<div class="acciones no-imp"><button class="btn gris peq" data-nov="mantenimiento">Mantenimiento</button><button class="btn gris peq" data-nov="mejora">Mejora</button><button class="btn gris peq" data-nov="estimacion">Cambio de estimación</button>
        <button class="btn sec peq" id="bedit">✏️ Editar todo</button><button class="btn rojo peq" id="bret" style="margin-left:auto">Vender o dar de baja</button></div>` : ""}</div>
    ${a.tabla.length ? `<h2>Tabla de ${a.intangible ? "amortización" : "depreciación"} por años (método original${a.re_desde ? ", antes de mejoras o cambios de estimación" : ""})</h2>
      ${a.metodo === "unidades" ? `<p class="ayuda">Con unidades de producción la cuota de cada mes depende de lo que se trabaje: tarifa ${$d((a.costo - a.residual) / (a.unidades_total || 1))} por unidad.</p>`
      : `<div class="tabla-env"><table><tr><th>Año</th><th class="n">Valor en libros inicial</th><th class="n">${a.intangible ? "Amortización" : "Depreciación"} del año</th><th class="n">Acumulada</th><th class="n">Valor en libros final</th></tr>
      ${a.tabla.map(([k, vi, dp, ac, vf]) => `<tr><td>${k}</td><td class="n">${$m(vi)}</td><td class="n">${$m(dp)}</td><td class="n">${$m(ac)}</td><td class="n">${$m(vf)}</td></tr>`).join("")}</table></div>
      <p class="ayuda">Cada mes se registra la cuota anual ÷ 12; el último mes del año ajusta los pesos para cerrar el año exacto.</p>`}` : ""}
    <h2>${a.intangible ? "Amortizaciones" : "Depreciaciones"} registradas</h2>
    ${a.depreciaciones.length ? `<div class="tabla-env"><table><tr><th>Mes</th><th class="n">N.º de mes</th>${a.metodo === "unidades" ? '<th class="n">Unidades</th>' : ""}<th class="n">Valor</th><th>Documento</th></tr>
      ${(() => { let s = a.acum_inicial || 0; return a.depreciaciones.map((d) => { s += d.valor; return `<tr><td>${nomMes(d.periodo)}</td><td class="n">${d.mes_n}</td>${a.metodo === "unidades" ? `<td class="n">${d.unidades != null ? cnt(d.unidades) : ""}</td>` : ""}<td class="n">${$m(d.valor)}</td><td><a href="#/doc/${d.doc}">${esc(d.numero)}</a> <span class="ayuda">acumulada ${$m(s)}</span></td></tr>`; }).join(""); })()}</table></div>`
    : `<div class="tarjeta ayuda">Todavía no se ha registrado. Se hace cada mes en <a href="#/depreciacion">Depreciación del mes</a>.</div>`}
    <h2>Novedades</h2><div class="tabla-env"><table><tr><th>Fecha</th><th>Novedad</th><th>Detalle</th><th class="n">Valor</th><th>Documento</th></tr>
      ${a.novedades.map((n) => `<tr><td>${esc(n.fecha)}</td><td>${esc(NOV[n.tipo] || n.tipo)}</td><td class="ayuda">${esc(n.descripcion || "")}</td><td class="n">${n.valor ? $m(n.valor) : ""}</td><td>${n.documento_id ? `<a href="#/doc/${n.documento_id}">${esc(n.numero || "ver")}</a>` : ""}</td></tr>`).join("")}</table></div>`);
  $$("[data-nov]").forEach((b) => b.onclick = () => formNovedad(a, b.dataset.nov));
  if ($("#bret")) $("#bret").onclick = () => formRetiro(a);
  if ($("#brevret")) $("#brevret").onclick = () => { const b = $("#brevret"); if (confirm(`¿Reversar ${b.dataset.num}? Se anula su asiento (y la cuenta por cobrar si fue a crédito) y ${a.codigo} vuelve a quedar activo.`)) intenta(async () => { await api(`documentos/${b.dataset.doc}/anular`, { body: {} }); toast("Venta o baja reversada: el activo volvió"); fichaActivo(a.id); }); };
  if ($("#belact")) $("#belact").onclick = () => { const b = $("#belact"); if (confirm(`¿Eliminar ${a.codigo} ${a.nombre}? Se anula ${b.dataset.num} con su asiento y el activo sale de la lista. Si ya tiene depreciaciones, pagos o novedades, primero hay que anular esos documentos.`)) intenta(async () => { await api(`documentos/${b.dataset.doc}/anular`, { body: {} }); toast("Activo eliminado (compra anulada)"); location.hash = "#/activos"; }); };
  if ($("#bedit")) $("#bedit").onclick = () => { location.hash = "#/activos/" + a.id + "/editar"; };
  if (false) $("#bedit").onclick = () => {
    const tec = !a.meses_depreciados;
    modal(`<h2 style="margin-top:0">Editar datos de ${esc(a.codigo)}</h2><div id="fea"><div class="campos"><div class="campo"><label>Nombre</label><input name="nombre" value="${esc(a.nombre)}"></div>
      <div class="campo"><label>Código</label><input name="codigo" value="${esc(a.codigo)}"></div><div class="campo"><label>Área</label><select name="area">${Object.entries(AREAS).map(([k, v]) => `<option value="${k}" ${k === a.area ? "selected" : ""}>${v}</option>`).join("")}</select></div>
      <div class="campo"><label>Ubicación</label><input name="ubicacion" value="${esc(a.ubicacion)}"></div><div class="campo"><label>Responsable</label><input name="responsable" value="${esc(a.responsable)}"></div></div>
      ${tec ? camposTecnicos(a) : '<p class="ayuda">Ya tiene depreciación registrada: la vida útil y el residual solo se cambian con «Cambio de estimación».</p>'}
      <button class="btn" id="bgea">Guardar</button></div>`);
    if (tec) ligarTecnicos();
    $("#bgea").onclick = () => intenta(async () => { const d = form("#fea"); if (tec) ["residual", "vida_meses", "unidades_total"].forEach((k) => d[k] = nm(d[k]));
      await api("activos/" + a.id, { method: "PUT", body: d }); cerrarModal(); toast("Datos guardados"); fichaActivo(a.id); });
  };
}
function formNovedad(a, tipo) {
  const est = tipo === "estimacion", mej = tipo === "mejora";
  const tit = { mantenimiento: "Mantenimiento o reparación", mejora: "Mejora o adición", estimacion: "Cambio de estimación" }[tipo];
  const ayuda = { mantenimiento: "Conserva el activo pero no aumenta su capacidad ni su vida útil: va al gasto (5145 o 5245).", mejora: "Aumenta la capacidad o la vida útil: se suma al costo del activo y se recalcula la cuota hacia adelante (17.19).",
    estimacion: "Cambia la vida útil o el residual hacia adelante, sin tocar lo ya depreciado (17.19 y Sección 10). No genera asiento: cambia la cuota desde el próximo mes." }[tipo];
  modal(`<h2 style="margin-top:0">${tit} · ${esc(a.codigo)}</h2><p class="ayuda">${ayuda}</p><div id="fnv"><div class="campos">
    <div class="campo"><label>Fecha</label><input type="date" name="fecha" value="${hoy()}"></div><div class="campo"><label>Descripción</label><input name="descripcion"></div>
    ${est ? "" : `<div class="campo"><label>Proveedor</label><select name="tercero_id">${optTerceros("proveedor")}</select></div><div class="campo"><label>N.º de factura</label><input name="referencia"></div>
      <div class="campo"><label>Valor sin IVA</label><input name="valor" inputmode="numeric"></div><div class="campo"><label>IVA %</label><select name="iva_pct"><option>19</option><option>5</option><option>0</option></select></div>
      ${mej ? `<div class="campo"><label>Tratamiento del IVA</label><select name="iva_trat">${TRAT_IVA.map(([k, v]) => `<option value="${k}">${v}</option>`).join("")}</select></div>` : ""}
      <div class="campo"><label>Retención en la fuente (%)</label><input name="retencion_pct" inputmode="decimal" placeholder="0"></div>`}</div>
    ${est ? "" : selectorMedio("n", true, "banco")}
    ${est || mej ? `<h3>Nueva estimación</h3><p class="ayuda">Valor en libros hoy: <b>${$m(a.valor_libros)}</b> · ya lleva ${a.meses_depreciados} mes(es) ${a.intangible ? "amortizados" : "depreciados"}.</p><div class="campos">
      <div class="campo"><label>Vida útil restante (meses, desde el próximo mes)</label><input name="nueva_vida" inputmode="numeric"></div>
      <div class="campo"><label>Nuevo valor residual</label><input name="nuevo_residual" inputmode="numeric" value="${a.re_desde ? a.re_residual : a.residual}"></div></div>` : ""}
    <button class="btn" id="bgnv">Registrar</button></div>`);
  if (!est) ligarMedio("n");
  $("#bgnv").onclick = () => intenta(async () => { const d = form("#fnv"); d.tipo = tipo; ["valor", "retencion_pct", "nueva_vida", "nuevo_residual"].forEach((k) => { if (k in d) d[k] = nm(d[k]); });
    const r = await api(`activos/${a.id}/novedad`, { body: d }); cerrarModal(); toast(r.numero ? `Registrado en ${r.numero}` : "Novedad registrada"); fichaActivo(a.id); });
}
function formRetiro(a) {
  modal(`<h2 style="margin-top:0">Vender o dar de baja ${esc(a.codigo)}</h2><p class="ayuda">Antes de retirarlo registre la ${a.intangible ? "amortización" : "depreciación"} hasta el mes del retiro. Hoy: costo ${$m(a.costo)} − acumulada ${$m(a.acumulada)} = valor en libros <b>${$m(a.valor_libros)}</b>.</p>
    <div id="frt"><div class="campos"><div class="campo"><label>¿Qué pasa con el activo?</label><select name="tipo" id="rtt"><option value="venta">Se vende</option><option value="baja">Se da de baja (daño, pérdida, obsolescencia)</option></select></div>
      <div class="campo"><label>Fecha</label><input type="date" name="fecha" value="${hoy()}"></div><div class="campo"><label>Motivo o detalle</label><input name="descripcion"></div></div>
      <div id="rtv"><div class="campos"><div class="campo"><label>Comprador</label><select name="tercero_id">${optTerceros("cliente")}</select></div>
        <div class="campo"><label>Precio de venta sin IVA</label><input name="precio" inputmode="numeric" id="rtp"></div><div class="campo"><label>IVA %</label><select name="iva_pct"><option>19</option><option>0</option></select></div></div>
        ${selectorMedio("r", true, "banco")}</div><div id="rtres" class="aviso"></div>
      <button class="btn rojo" id="bgrt">Registrar el retiro</button></div>`);
  ligarMedio("r");
  const upd = () => { const v = $("#rtt").value === "venta"; $("#rtv").classList.toggle("oculto", !v); const r = (v ? nm($("#rtp").value) : 0) - a.valor_libros; $("#rtres").textContent = r >= 0 ? `Utilidad en ${v ? "venta" : "baja"}: ${$m(r)} (4245)` : `Pérdida en ${v ? "venta" : "baja"}: ${$m(-r)} (5310)`; };
  $("#rtt").onchange = upd; $("#rtp").oninput = upd; upd();
  $("#bgrt").onclick = () => { if (confirm("¿Registrar el retiro? El activo sale de los libros.")) intenta(async () => { const d = form("#frt"); d.precio = nm(d.precio); const r = await api(`activos/${a.id}/retiro`, { body: d }); cerrarModal(); toast(`Registrado en ${r.numero}`); fichaActivo(a.id); }); };
}
RUTAS.depreciacion = async (p) => {
  const per = p[0] || mesActual();
  const U = S.unid && S.unid.per === per ? S.unid.u : {};
  const [r, docs] = await Promise.all([api(`depreciacion?periodo=${per}&unidades=${encodeURIComponent(JSON.stringify(U))}`), api("documentos?tipo=DEP")]);
  const pendiente = r.filas.some((f) => f.cuota === null);
  marco("Depreciación del mes", `<div class="entre"><div><h1>Depreciación y amortización del mes</h1><p class="sub">Escojan el mes, revisen la cuota de cada activo y registren el comprobante. Un mes ya registrado no se vuelve a cobrar.</p></div>
    <div class="acciones"><input type="month" id="dper" value="${per}" style="width:auto"></div></div>
    ${r.filas.length ? `<div class="tabla-env"><table><tr><th>Activo</th><th>Método</th><th class="n">Mes n.º</th><th class="n">Unidades del mes</th><th class="n">Cuota</th><th>Cálculo</th></tr>
      ${r.filas.map((f) => `<tr><td><a href="#/activos/${f.id}">${esc(f.codigo)}</a> ${esc(f.nombre)}<div class="ayuda">${esc(AREAS[f.area] || "")}</div></td><td class="ayuda">${esc(f.metodo)}</td><td class="n">${f.mes_n || ""}</td>
        <td class="n">${f.pide_unidades && !f.ya ? `<input data-u="${f.id}" value="${U[f.id] ?? ""}" inputmode="numeric" style="width:110px;text-align:right">` : ""}</td>
        <td class="n"><b>${f.cuota === null ? "—" : $m(f.cuota)}</b></td><td class="ayuda">${f.ya ? `<span class="etq v">${esc(f.nota)}</span>` : esc(f.nota || "")}</td></tr>`).join("")}
      <tr class="total"><td colspan="4">Total de ${nomMes(per)}</td><td class="n">${$m(r.total)}</td><td></td></tr></table></div>
      ${puede("activos") ? `<div class="acciones"><button class="btn" id="bdep" ${!r.total || pendiente ? "disabled" : ""}>Registrar la depreciación de ${nomMes(per)}</button>${pendiente ? '<span class="ayuda">Escriba las unidades del mes de los activos por unidades de producción.</span>' : ""}</div>` : ""}`
    : '<div class="tarjeta ayuda">No hay activos en uso.</div>'}
    <h2>Comprobantes de depreciación</h2>${tablaDocs(docs)}`);
  $("#dper").onchange = () => location.hash = "#/depreciacion/" + $("#dper").value;
  $$("[data-u]").forEach((i) => i.onchange = () => { S.unid = { per, u: { ...U, [i.dataset.u]: i.value === "" ? "" : nm(i.value) } }; RUTAS.depreciacion([per]); });
  if ($("#bdep")) $("#bdep").onclick = () => intenta(async () => { const x = await api("depreciacion", { body: { periodo: per, unidades: U } }); toast(`Registrada en ${x.numero}`); location.hash = "#/doc/" + x.id; });
};
RUTAS.inventario = async (p) => {
  await recargarMaestros();
  if (p[0]) return verKardex(+p[0]);
  const r = await api("inventario");
  const cuadra = Math.round(r.suma_kardex) === Math.round(r.cuenta_143505);
  marco("Inventario", `<div class="entre"><div><h1>Inventario de mercancías</h1><p class="sub">Fórmula de costo de la empresa: <b>${r.metodo === "peps" ? "PEPS (primeras en entrar, primeras en salir)" : "Promedio ponderado"}</b>. Toque un producto para ver su kárdex.</p></div>
    <div class="acciones">${puede("inventario") ? '<a class="btn sec" href="#/ajustes">Toma física y deterioro</a>' : ""}<a class="btn gris" href="#/devoluciones">Devoluciones</a></div></div>
    <div class="cuadros"><div class="cuadro"><div class="et">Suma de los kárdex</div><div class="val">${$m(r.suma_kardex)}</div></div><div class="cuadro"><div class="et">Saldo cuenta 143505</div><div class="val">${$m(r.cuenta_143505)}</div></div>
      <div class="cuadro"><div class="et">Deterioro 149905</div><div class="val">${$m(r.deterioro_149905)}</div></div><div class="cuadro"><div class="et">Cuadre kárdex vs. contabilidad</div><div class="val">${cuadra ? '<span class="etq v">Cuadra</span>' : `<span class="etq r">Diferencia ${$m(r.cuenta_143505 - r.suma_kardex)}</span>`}</div></div></div>
    <div class="tabla-env"><table><tr><th>Código</th><th>Producto</th><th class="n">Existencias</th><th class="n">Costo unitario</th><th class="n">Valor al costo</th><th class="n">Deterioro</th><th class="n">Valor neto</th></tr>
    ${r.productos.map((x) => `<tr class="clic" onclick="location.hash='#/inventario/${x.id}'"><td>${esc(x.codigo)}</td><td>${esc(x.nombre)}</td><td class="n">${cnt(x.stock)} ${esc(x.unidad || "")}</td><td class="n">${x.stock ? $d(x.valor / x.stock) : ""}</td>
      <td class="n">${$m(x.valor)}</td><td class="n">${x.deterioro ? $m(x.deterioro) : ""}</td><td class="n">${$m(x.valor - (x.deterioro || 0))}</td></tr>`).join("")}
    <tr class="total"><td colspan="4">Totales</td><td class="n">${$m(r.suma_kardex)}</td><td class="n">${$m(r.deterioro_149905)}</td><td class="n">${$m(r.suma_kardex - r.deterioro_149905)}</td></tr></table></div>`);
};
async function verKardex(pid) {
  const r = await api("kardex?producto_id=" + pid);
  const peps = r.metodo === "peps", pr = r.producto;
  const capas = (c) => (c || []).map(([q, v]) => `${cnt(q)} × ${$d(q ? v / q : 0)}`).join("<br>");
  marco("Kárdex", `<div class="acciones no-imp"><a class="btn gris" href="#/inventario">← Inventario</a><select id="kprod" style="width:auto">${S.m.productos.map((x) => `<option value="${x.id}" ${x.id === pid ? "selected" : ""}>${esc(x.codigo)} ${esc(x.nombre)}</option>`).join("")}</select><button class="btn sec" onclick="print()">Imprimir</button></div>
    <h1>Kárdex ${esc(pr.codigo)} · ${esc(pr.nombre)}</h1><p class="sub">Método: <b>${peps ? "PEPS" : "Promedio ponderado"}</b> · Unidad: ${esc(pr.unidad || "unidad")} · Valores sin IVA.${peps ? " En PEPS cada saldo muestra sus capas (cantidad × costo)." : ""}</p>
    <div class="tabla-env"><table class="kx"><tr><th rowspan="2">Fecha</th><th rowspan="2">Documento</th><th rowspan="2">Detalle</th><th colspan="3" style="text-align:center">Entradas</th><th colspan="3" style="text-align:center">Salidas</th><th colspan="${peps ? 3 : 3}" style="text-align:center">Saldo</th></tr>
      <tr><th class="n">Cant.</th><th class="n">C/u</th><th class="n">Total</th><th class="n">Cant.</th><th class="n">C/u</th><th class="n">Total</th><th class="n">Cant.</th><th class="n">${peps ? "Capas" : "Promedio"}</th><th class="n">Total</th></tr>
      ${r.movimientos.map((m) => `<tr class="${m.anulado ? "anulado" : ""}"><td>${esc(m.fecha)}</td><td>${m.documento_id ? `<a href="#/doc/${m.documento_id}">${esc(m.numero || "")}</a>` : ""}</td><td class="ayuda">${esc(m.tipo)} ${esc(m.detalle || "")}${m.anulado ? " · anulado" : ""}</td>
        <td class="n">${m.ent_cant ? cnt(m.ent_cant) : ""}</td><td class="n">${m.ent_cant ? $d(m.ent_cu) : ""}</td><td class="n">${m.ent_total ? $m(m.ent_total) : ""}</td>
        <td class="n">${m.sal_cant ? cnt(m.sal_cant) : ""}</td><td class="n">${m.sal_cant ? $d(m.sal_cu) : ""}</td><td class="n">${m.sal_total ? $m(m.sal_total) : ""}</td>
        <td class="n"><b>${cnt(m.saldo_cant)}</b></td><td class="n">${peps ? capas(m.capas) : $d(m.promedio)}</td><td class="n"><b>${$m(m.saldo_total)}</b></td></tr>`).join("")}</table></div>
    ${pr.deterioro ? `<div class="aviso">Deterioro registrado (149905): ${$m(pr.deterioro)}. El kárdex sigue al costo; el valor neto es ${$m(pr.valor - pr.deterioro)}.</div>` : ""}`);
  $("#kprod").onchange = () => location.hash = "#/inventario/" + $("#kprod").value;
}
RUTAS.devoluciones = async () => {
  await recargarMaestros();
  const [docs, fv, fc] = await Promise.all([api("documentos?tipo=NCV,NCC"), api("documentos?tipo=FV,POS"), api("documentos?tipo=FC,DS")]);
  const act = (l) => l.filter((d) => d.estado === "activo");
  marco("Devoluciones", `<h1>Devoluciones en ventas y en compras</h1><p class="sub">Nota crédito de venta: el cliente nos devuelve mercancía (vuelve al inventario al costo con que salió). Nota crédito de compra: devolvemos mercancía al proveedor (sale al costo de compra).</p>
    <div class="tarjeta" id="fdv"><div class="campos"><div class="campo"><label>Tipo</label><select name="tipo" id="dvt">${puede("ventas") ? '<option value="NCV">Devolución en venta (nos devuelve un cliente)</option>' : ""}${puede("compras") ? '<option value="NCC">Devolución en compra (devolvemos al proveedor)</option>' : ""}</select></div>
      <div class="campo"><label>Factura</label><select name="aplica_a" id="dvf"></select></div><div class="campo"><label>Fecha</label><input type="date" name="fecha" value="${hoy()}"></div>
      <div class="campo"><label>Motivo</label><input name="observaciones"></div></div>
      <div id="dvit"></div><div id="dvmed" class="oculto">${selectorMedio("d", false, "banco")}<p class="ayuda">La factura fue de contado: escoja por dónde se devuelve o recibe el dinero.</p></div>
      <div class="acciones"><button class="btn" id="bgdv">Registrar devolución</button></div></div>
    <h2>Devoluciones registradas</h2>${tablaDocs(docs)}`);
  ligarMedio("d");
  const llenar = () => { const l = act($("#dvt").value === "NCV" ? fv : fc); $("#dvf").innerHTML = '<option value="">Escoja…</option>' + l.map((d) => `<option value="${d.id}">${esc(d.numero)} ${esc(d.referencia || "")} · ${esc(d.tercero || "")} · ${$m(d.total)}</option>`).join(""); $("#dvit").innerHTML = ""; };
  $("#dvt").onchange = llenar;
  $("#dvf").onchange = () => intenta(async () => {
    if (!$("#dvf").value) { $("#dvit").innerHTML = ""; return; }
    const d = await api("documentos/" + $("#dvf").value);
    const items = (Array.isArray(d.detalle) ? d.detalle : d.detalle.items || []).filter((i) => i.producto_id && (i.clase || "mercancia") === "mercancia");
    $("#dvmed").classList.toggle("oculto", d.forma === "credito");
    $("#dvit").innerHTML = `<div class="tabla-env"><table><tr><th>Producto</th><th class="n">Cantidad facturada</th><th class="n">Valor unitario${$("#dvt").value === "NCC" ? " neto" : ""}</th><th class="n" style="width:130px">Cantidad que se devuelve</th></tr>
      ${items.map((i) => `<tr><td>${esc(i.nombre)}</td><td class="n">${cnt(i.cantidad)}</td><td class="n">${$d(i.base / i.cantidad)}</td><td><input data-dv="${i.producto_id}" inputmode="decimal" placeholder="0"></td></tr>`).join("")}</table></div>`;
  });
  llenar();
  $("#bgdv").onclick = () => intenta(async () => { const d = form("#fdv"); const tipo = d.tipo; d.items = $$("[data-dv]").map((i) => ({ producto_id: +i.dataset.dv, cantidad: nm(i.value) })).filter((x) => x.cantidad > 0);
    const r = await api("documentos/" + tipo, { body: d }); toast(`${r.numero} registrada`); location.hash = "#/doc/" + r.id; });
};
RUTAS.ajustes = async () => {
  await recargarMaestros();
  const docs = await api("documentos?tipo=AJ");
  const optP = S.m.productos.map((x) => `<option value="${x.id}">${esc(x.codigo)} ${esc(x.nombre)}</option>`).join("");
  marco("Toma física y deterioro", `<h1>Control del inventario</h1><p class="sub">Toma física: comparen lo contado con el kárdex y registren el faltante (5295) o el sobrante (4250). Valor neto realizable: si el costo es mayor que el VNR se registra el deterioro (5299 contra 149905), sin tocar el kárdex (13.19).</p>
    <div class="rejilla"><div class="tarjeta" id="ftf"><h3 style="margin-top:0">Toma física</h3><div class="campo"><label>Producto</label><select name="producto_id" id="tfp">${optP}</select></div><p class="ayuda" id="tfk"></p>
      <div class="campos"><div class="campo"><label>Cantidad contada</label><input name="contado" inputmode="decimal"></div><div class="campo"><label>Fecha</label><input type="date" name="fecha" value="${hoy()}"></div></div>
      <div class="campo"><label>Observaciones</label><input name="observaciones"></div><div class="acciones"><button class="btn" id="bgtf">Registrar la toma</button></div></div>
    <div class="tarjeta" id="fvn"><h3 style="margin-top:0">Valor neto realizable (VNR)</h3><div class="campo"><label>Producto</label><select name="producto_id" id="vnp">${optP}</select></div><p class="ayuda" id="vnk"></p>
      <div class="campos"><div class="campo"><label>Precio de venta estimado (por unidad)</label><input name="precio_estimado" inputmode="numeric" class="vnc"></div><div class="campo"><label>Costos para vender (por unidad)</label><input name="costos_venta" inputmode="numeric" class="vnc" placeholder="comisiones, transporte"></div>
        <div class="campo"><label>Fecha</label><input type="date" name="fecha" value="${hoy()}"></div></div><div id="vnres"></div>
      <div class="acciones"><button class="btn" id="bgvn">Registrar el ajuste</button></div></div></div>
    <h2>Ajustes registrados</h2>${tablaDocs(docs)}`);
  const P = (id) => S.m.productos.find((x) => x.id == id);
  const inf = (x) => x ? `Kárdex: ${cnt(x.stock)} ${esc(x.unidad || "")} por ${$m(x.valor)} · costo unitario ${x.stock ? $d(x.valor / x.stock) : "—"}${x.deterioro ? ` · deterioro ya registrado ${$m(x.deterioro)}` : ""}` : "";
  const u1 = () => $("#tfk").innerHTML = inf(P($("#tfp").value));
  const u2 = () => { const x = P($("#vnp").value); $("#vnk").innerHTML = inf(x); };
  $("#tfp").onchange = u1; $("#vnp").onchange = u2; u1(); u2();
  $("#bgtf").onclick = () => intenta(async () => { const d = form("#ftf"); d.clase = "toma"; d.contado = nm(d.contado); const r = await api("documentos/AJ", { body: d }); toast(`${r.numero} registrado`); location.hash = "#/doc/" + r.id; });
  $("#bgvn").onclick = () => intenta(async () => { const d = form("#fvn"); d.clase = "vnr"; d.precio_estimado = nm(d.precio_estimado); d.costos_venta = nm(d.costos_venta); const r = await api("documentos/AJ", { body: d }); toast(`${r.numero} registrado`); location.hash = "#/doc/" + r.id; });
};
RUTAS.estados = async (p) => {
  const ini = S.estado.empresa?.fecha_inicio || hoy().slice(0, 4) + "-01-01";
  const desde = p[0] || ini, hasta = p[1] || hoy();
  const r = await api(`estados?desde=${desde}&hasta=${hasta}`);
  const G = r.grupos, sum = (l) => l.reduce((s, x) => s + x.valor, 0);
  const lista = (l, neg) => l.map((x) => `<div class="renglon ind"><span>${esc(x.cuenta)} ${esc(x.nombre)}</span><span>${$m(x.valor)}</span></div>`).join("") || '<div class="renglon ind ayuda"><span>—</span><span></span></div>';
  const tA = sum(G.corriente) + sum(G.no_corriente), tP = sum(G.pasivo), tPat = sum(G.patrimonio) + r.utilidad_ejercicio;
  marco("Estados financieros", `<div class="entre"><div><h1>Estados financieros</h1><p class="sub">Se arman solos con los asientos de la empresa. Revisen que el inventario y la PPYE aparezcan netos de deterioro y depreciación.</p></div>
    <div class="acciones no-imp"><label style="margin:0">Desde</label><input type="date" id="ed" value="${desde}" style="width:auto"><label style="margin:0">Hasta</label><input type="date" id="eh" value="${hasta}" style="width:auto"><button class="btn sec" onclick="print()">Imprimir</button></div></div>
    <div class="rejilla"><div class="tarjeta"><h3 style="margin-top:0">Estado de situación financiera al ${esc(hasta)}</h3>
      <b>Activo corriente</b>${lista(G.corriente)}<div class="renglon"><span>Total activo corriente</span><span>${$m(sum(G.corriente))}</span></div>
      <b>Activo no corriente</b>${lista(G.no_corriente)}<div class="renglon"><span>Total activo no corriente</span><span>${$m(sum(G.no_corriente))}</span></div>
      <div class="renglon fuerte"><span>TOTAL ACTIVO</span><span>${$m(tA)}</span></div><br>
      <b>Pasivo</b>${lista(G.pasivo)}<div class="renglon fuerte"><span>TOTAL PASIVO</span><span>${$m(tP)}</span></div><br>
      <b>Patrimonio</b>${lista(G.patrimonio)}<div class="renglon ind"><span>Utilidad del ejercicio</span><span>${$m(r.utilidad_ejercicio)}</span></div><div class="renglon fuerte"><span>TOTAL PATRIMONIO</span><span>${$m(tPat)}</span></div>
      <div class="renglon fuerte"><span>PASIVO + PATRIMONIO</span><span>${$m(tP + tPat)}</span></div>${Math.round(tA) === Math.round(tP + tPat) ? '<span class="etq v">Cuadra</span>' : '<span class="etq r">No cuadra</span>'}</div>
    <div class="tarjeta"><h3 style="margin-top:0">Estado de resultados del ${esc(desde)} al ${esc(hasta)}</h3>
      <b>Ingresos</b>${lista(G.ingresos)}<div class="renglon"><span>Ventas netas (41)</span><span>${$m(r.ventas_netas)}</span></div>
      <b>Costo de ventas</b>${lista(G.costos)}<div class="renglon fuerte"><span>UTILIDAD BRUTA</span><span>${$m(r.utilidad_bruta)}</span></div>
      ${r.margen_bruto != null ? `<div class="renglon ind"><span>Margen bruto</span><span>${String(r.margen_bruto).replace(".", ",")} %</span></div>` : ""}
      <b>Gastos</b>${lista(G.gastos)}<div class="renglon fuerte"><span>UTILIDAD DEL PERIODO</span><span>${$m(r.utilidad_periodo)}</span></div></div></div>`);
  const ir = () => location.hash = `#/estados/${$("#ed").value}/${$("#eh").value}`; $("#ed").onchange = ir; $("#eh").onchange = ir;
};

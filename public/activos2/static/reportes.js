/* Catálogo PUC completo y sección «Reportes» (igual en Activos I y Activos II; se carga después de a1.js/a2.js y pos.js) */
"use strict";

// ------------------------------------------------------------------ catálogo PUC completo (decreto 2650)
async function cargarPuc() {
  if (S.puc || S.pucCargando) return S.pucCargando;
  S.pucCargando = api("puc").then((L) => { S.puc = L; S.pucMap = Object.fromEntries(L.map((x) => [x[0], x])); }).catch(() => {}).finally(() => { S.pucCargando = null; });
  return S.pucCargando;
}
const _recargarMaestrosRep = recargarMaestros;
recargarMaestros = async function () { await Promise.all([_recargarMaestrosRep(), cargarPuc()]); };
function nomPucLibro(c) {
  const M = S.pucMap || {};
  if (c.length === 6 && M[c.slice(0, 4)] && M[c]) return `${M[c.slice(0, 4)][1]} - ${M[c][1].charAt(0).toLowerCase()}${M[c][1].slice(1)}`;
  return (M[c] || [])[1] || "";
}
/* Opciones extra para los selectores de cuenta: las subcuentas del PUC que el libro todavía no tiene.
   Se agregan solas al libro la primera vez que se usan (el servidor las crea). */
function optPuc(filtro, sel) {
  if (!S.puc || !S.m) return "";
  const ya = new Set(S.m.cuentas.map((c) => c.codigo));
  const L = S.puc.filter((x) => x[0].length === 6 && !ya.has(x[0]) && (!filtro || filtro.test(x[0])));
  if (!L.length) return "";
  return `<optgroup label="Más cuentas del PUC (se agregan al libro al usarlas)">${L.map((x) => `<option value="${x[0]}" ${x[0] === sel ? "selected" : ""}>${x[0]} ${esc(nomPucLibro(x[0]))}</option>`).join("")}</optgroup>`;
}

// Catálogo de cuentas (Contabilidad › Catálogo de cuentas): todo el PUC, con lo que usa la empresa
const _contabRep = RUTAS.contabilidad;
RUTAS.contabilidad = async (p) => {
  if ((p[0] || "") !== "puc") return _contabRep(p);
  await recargarMaestros();
  const tabs = [["diario", "Libro diario"], ["balance", "Balance de prueba"]].concat(RUTAS.datos ? [["saldos", "Saldos iniciales"]] : []).concat([["comprobante", "Comprobante contable"], ["puc", "Plan de cuentas"]]);
  const mias = Object.fromEntries(S.m.cuentas.map((c) => [c.codigo, c]));
  const ed = puede("contab"), borr = ed && (window.TALLER !== "activos2");  // Activos II no borra cuentas
  const q = (S.pucQ || "").toLowerCase(), nivel = S.pucNivel || "4", uso = S.pucUso || "";
  const codes = [...new Set([...(S.puc || []).map((x) => x[0]), ...Object.keys(mias)])].sort((a, b) => (a.padEnd(10, "0") + a.length).localeCompare(b.padEnd(10, "0") + b.length));
  const nivelDe = (c) => ({ 1: 1, 2: 2, 4: 3, 6: 4 }[c.length] || 5);
  const NIV = { 1: "Clase", 2: "Grupo", 3: "Cuenta", 4: "Subcuenta", 5: "Auxiliar" };
  let filas = codes.filter((c) => {
    const nv = nivelDe(c);
    if (!q && nv > +nivel && !mias[c]) return false;
    if (uso && !(mias[c] || Object.keys(mias).some((m) => m.startsWith(c)))) return false;
    if (q) { const n = ((mias[c] || {}).nombre || ((S.pucMap || {})[c] || [])[1] || "").toLowerCase(); return c.startsWith(q) || n.includes(q); }
    return true;
  });
  const total = filas.length;
  if (filas.length > 900) filas = filas.slice(0, 900);
  const html = `<h1>Contabilidad</h1><div class="acciones">${tabs.map(([k, t]) => `<a class="btn ${k === "puc" ? "" : "gris"} peq" href="#/contabilidad/${k}">${t}</a>`).join("")}</div>
    <div class="aviso">📚 <b>Plan Único de Cuentas completo</b> (decreto 2650 de 1993): ${(S.puc || []).length.toLocaleString("es-CO")} cuentas entre clases, grupos, cuentas y subcuentas.
      Las que dicen <span class="etq v">En el libro</span> son las que ya usa la empresa. Cualquier otra subcuenta aparece en los selectores de cuenta como «Más cuentas del PUC» y entra sola al libro la primera vez que se usa.</div>
    ${ed ? `<div class="tarjeta" id="fpuc"><div class="campos"><div class="campo"><label>Código</label><input name="codigo" inputmode="numeric" placeholder="Ej. 51359501"></div><div class="campo"><label>Nombre</label><input name="nombre"></div></div><button class="btn" id="bpuc">Agregar o renombrar cuenta</button> <span class="ayuda">Para crear una cuenta auxiliar use 8 o más dígitos (ej. 11050501 Caja principal).</span></div>` : ""}
    <div class="acciones rep-filtros"><input id="pucq" placeholder="Buscar por código o nombre…" value="${esc(S.pucQ || "")}" style="max-width:320px">
      <label style="margin:0">Mostrar hasta</label><select id="pucn" style="width:auto">${[["1", "Clases"], ["2", "Grupos"], ["4", "Cuentas"], ["6", "Subcuentas"]].map(([v, t]) => `<option value="${v === "6" ? 4 : v === "4" ? 3 : v}" ${String(nivel) === String(v === "6" ? 4 : v === "4" ? 3 : v) ? "selected" : ""}>${t}</option>`).join("")}</select>
      <label style="margin:0;display:flex;gap:6px;align-items:center"><input type="checkbox" id="pucu" ${uso ? "checked" : ""} style="width:auto"> Solo las del libro</label>
      <a class="btn sec peq" href="#/reporte/catalogo_puc">🖨 Imprimir / ⬇ Excel</a></div>
    <div class="ayuda" style="margin:-4px 0 8px">${total.toLocaleString("es-CO")} cuentas${total > filas.length ? ` (se muestran las primeras ${filas.length}; busque para ver el resto)` : ""}.</div>
    <div class="tabla-env"><table class="rep-tabla"><tr><th>Código</th><th>Nombre</th><th>Nivel</th><th>Naturaleza</th><th>Estado</th>${borr ? "<th></th>" : ""}</tr>
    ${filas.map((c) => { const m = mias[c], P = (S.pucMap || {})[c], nv = nivelDe(c), nat = m ? m.naturaleza : P ? P[2] : "";
      return `<tr class="${nv <= 2 ? "rep-b" : ""}"><td>${c}</td><td style="padding-left:${8 + (nv - 1) * 14}px">${esc(m ? m.nombre : P ? P[1] : "")}</td><td class="ayuda">${NIV[nv]}</td><td class="ayuda">${nat === "D" ? "Débito" : nat === "C" ? "Crédito" : ""}</td>
      <td>${m ? '<span class="etq v">En el libro</span>' : c.length >= 6 && ed ? `<button class="btn gris peq" data-padd="${c}">+ Agregar al libro</button>` : ""}</td>${borr ? `<td>${m ? `<button class="x" data-cb="${c}" title="Quitar del libro (solo si no tiene movimientos)">×</button>` : ""}</td>` : ""}</tr>`; }).join("")}</table></div>`;
  marco("Contabilidad", html);
  const re = () => RUTAS.contabilidad(["puc"]);
  let t = null;
  $("#pucq").oninput = (ev) => { clearTimeout(t); t = setTimeout(() => { S.pucQ = ev.target.value.trim(); re().then(() => { const i = $("#pucq"); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }); }, 250); };
  $("#pucn").onchange = (ev) => { S.pucNivel = ev.target.value; re(); };
  $("#pucu").onchange = (ev) => { S.pucUso = ev.target.checked ? "1" : ""; re(); };
  $$("[data-padd]").forEach((b) => b.onclick = () => intenta(async () => { await api("cuentas", { body: { codigo: b.dataset.padd, nombre: nomPucLibro(b.dataset.padd) } }); toast("Cuenta agregada al libro"); re(); }));
  $$("[data-cb]").forEach((b) => b.onclick = () => { if (confirm(`¿Quitar la cuenta ${b.dataset.cb} del libro? Solo se puede si no tiene movimientos.`)) intenta(async () => { await api("cuentas/" + b.dataset.cb, { method: "DELETE" }); toast("Cuenta quitada del libro"); re(); }); });
  if ($("#bpuc")) $("#bpuc").onclick = () => intenta(async () => { await api("cuentas", { body: form("#fpuc") }); toast("Cuenta guardada"); re(); });
};

// ------------------------------------------------------------------ Reportes (como un sistema contable: categorías, periodos, imprimir y Excel)
const REP_CAT = {
  ventas: ["Ventas", "#16a34a", '<circle cx="12" cy="12" r="9"/><path d="M15 9.5c-.5-1-1.6-1.5-3-1.5-1.7 0-3 .8-3 2s1.3 1.7 3 2 3 .8 3 2-1.3 2-3 2c-1.4 0-2.6-.6-3-1.6M12 6.5v11"/>'],
  administrativos: ["Administrativos", "#0ea5a4", '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>'],
  financieros: ["Financieros", "#ef4444", '<rect x="3" y="6" width="18" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/><path d="M6 9v.01M18 15v.01"/>'],
  contables: ["Contables", "#f59e0b", '<path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5M9 13h7M9 17h5"/>'],
  fiscales: ["Fiscales", "#e11d48", '<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V2h6v2M12 9v6M10 10.5c0-.8.9-1.5 2-1.5s2 .7 2 1.5-1 1.2-2 1.5-2 .7-2 1.5.9 1.5 2 1.5 2-.7 2-1.5"/>'],
  trabajar: ["Para trabajar", "#4f46e5", '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2M3 13h18"/>'],
  favoritos: ["Favoritos", "#64748b", '<path d="M12 3l2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9z"/>'],
};
const repIcon = (cat, tam = 22) => `<svg viewBox="0 0 24 24" width="${tam}" height="${tam}" fill="none" stroke="${REP_CAT[cat][1]}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${REP_CAT[cat][2]}</svg>`;
const repK = (k) => `rep_${k}_${location.pathname.replace(/[^a-z0-9]/gi, "")}_${(S.estado && S.estado.usuario && S.estado.usuario.id) || 0}`;
function repLS(k, def) { try { return JSON.parse(localStorage.getItem(repK(k)) || "null") || def; } catch (e) { return def; } }
function repGuardar(k, v) { try { localStorage.setItem(repK(k), JSON.stringify(v)); } catch (e) { /* sin almacenamiento */ } }
const repFavs = () => repLS("fav", []);
function repFavToggle(c) { const f = repFavs(); const i = f.indexOf(c); if (i >= 0) f.splice(i, 1); else f.push(c); repGuardar("fav", f); return i < 0; }
async function repLista() { if (!S.repLista || S.repListaEmp !== (S.estado.empresa || {}).id) { S.repLista = await api("reportes"); S.repListaEmp = (S.estado.empresa || {}).id; } return S.repLista; }

function repTarjeta(r, favs) {
  return `<a class="rep-card" href="#/reporte/${r.clave}"><div class="rep-card-top"><span class="rep-ico" style="background:${REP_CAT[r.cat][1]}1a">${repIcon(r.cat, 18)}</span>
    <button class="rep-star ${favs.includes(r.clave) ? "on" : ""}" data-star="${r.clave}" title="Agregar o quitar de Favoritos">★</button></div>
    <div class="rep-card-t">${esc(r.titulo)}</div><div class="rep-card-d">${esc(r.desc)}</div></a>`;
}
function repLigarEstrellas(re) {
  $$("[data-star]").forEach((b) => b.onclick = (ev) => { ev.preventDefault(); ev.stopPropagation(); const on = repFavToggle(b.dataset.star); toast(on ? "Agregado a Favoritos" : "Quitado de Favoritos"); re(); });
}

RUTAS.reportes = async (p) => {
  const L = await repLista();
  const favs = repFavs(), rec = repLS("rec", []);
  const cat = p[0] === "c" ? p[1] : null;
  const q = (S.repQ || "").toLowerCase();
  const re = () => RUTAS.reportes(p);
  let html = `<div class="rep-cab"><div><h1>Reportes</h1><p class="ayuda" style="margin:0">Obtenga una visión completa de la información contable, administrativa y fiscal de la empresa. Cada reporte se puede filtrar por periodo, imprimir y exportar a Excel.</p></div>
    <input id="repq" class="rep-buscar" placeholder="🔍 Buscar reporte" value="${esc(S.repQ || "")}"></div>`;
  if (q) {
    const R = L.reportes.filter((r) => (r.titulo + " " + r.desc).toLowerCase().includes(q));
    html += `<h2 class="rep-h2">Resultados de la búsqueda</h2>${R.length ? `<div class="rep-grid">${R.map((r) => repTarjeta(r, favs)).join("")}</div>` : '<p class="ayuda">No hay reportes con ese nombre.</p>'}`;
  } else if (cat) {
    const R = cat === "favoritos" ? favs.map((c) => L.reportes.find((r) => r.clave === c)).filter(Boolean) : L.reportes.filter((r) => r.cat === cat);
    html += `<div class="acciones"><a class="btn gris peq" href="#/reportes">← Todas las categorías</a></div>
      <h2 class="rep-h2" style="display:flex;gap:8px;align-items:center">${repIcon(cat)} ${REP_CAT[cat][0]} <span class="ayuda">· ${R.length} reporte${R.length === 1 ? "" : "s"}</span></h2>
      ${R.length ? `<div class="rep-grid">${R.map((r) => repTarjeta(r, favs)).join("")}</div>` : '<div class="aviso">Todavía no tiene favoritos. Marque la estrella ★ de un reporte para tenerlo aquí a la mano.</div>'}`;
  } else {
    const n = (c) => c === "favoritos" ? favs.length : L.reportes.filter((r) => r.cat === c).length;
    html += `<h2 class="rep-h2">Clasificación por categoría</h2><div class="rep-grid">${Object.keys(REP_CAT).map((c) => `<a class="rep-catc" href="#/reportes/c/${c}">${repIcon(c, 26)}<div class="rep-cat-t">${REP_CAT[c][0]}</div><div class="ayuda">${n(c)} reporte${n(c) === 1 ? "" : "s"}</div></a>`).join("")}</div>`;
    const R = rec.map((c) => L.reportes.find((r) => r.clave === c)).filter(Boolean).slice(0, 4);
    if (R.length) html += `<h2 class="rep-h2">Recientes</h2><div class="rep-grid">${R.map((r) => repTarjeta(r, favs)).join("")}</div>`;
  }
  marco("Reportes", html);
  let t = null;
  $("#repq").oninput = (ev) => { clearTimeout(t); t = setTimeout(() => { S.repQ = ev.target.value.trim(); re().then(() => { const i = $("#repq"); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }); }, 250); };
  repLigarEstrellas(re);
};

// ---- periodos
const fin = (y, m) => new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
function repRango(tipo, v) {
  const h = hoy(), y = +h.slice(0, 4), m = +h.slice(5, 7);
  if (tipo === "hoy") return [h, h];
  if (tipo === "mes") return [h.slice(0, 8) + "01", fin(y, m)];
  if (tipo === "mes_ant") { const [a, b] = m === 1 ? [y - 1, 12] : [y, m - 1]; return [`${a}-${String(b).padStart(2, "0")}-01`, fin(a, b)]; }
  if (tipo === "un_mes" && v.mes) { const [a, b] = v.mes.split("-").map(Number); return [`${v.mes}-01`, fin(a, b)]; }
  if (tipo === "trimestre" && v.tri) { const [a, t] = v.tri.split("-T").map(Number); return [`${a}-${String(t * 3 - 2).padStart(2, "0")}-01`, fin(a, t * 3)]; }
  if (tipo === "anio") return [`${y}-01-01`, `${y}-12-31`];
  if (tipo === "un_anio" && v.anio) return [`${v.anio}-01-01`, `${v.anio}-12-31`];
  if (tipo === "inicio") return ["2000-01-01", h];
  return [v.desde || h.slice(0, 8) + "01", v.hasta || h];
}
const NIVEL_REP = { balance_prueba: "subcuenta", libro_mayor: "cuenta", estado_situacion: "cuenta", estado_resultados: "cuenta", catalogo_puc: "subcuenta" };

RUTAS.reporte = async (p) => {
  const clave = p[0];
  const L = await repLista();
  const R = L.reportes.find((r) => r.clave === clave);
  if (!R) { location.hash = "#/reportes"; return; }
  const rec = repLS("rec", []).filter((c) => c !== clave); rec.unshift(clave); repGuardar("rec", rec.slice(0, 8));
  const pr = new URLSearchParams(p.slice(1).join("/"));
  const guard = repLS("per", {});
  const v = { tipo: pr.get("tipo") || guard.tipo || "mes", mes: pr.get("mes") || guard.mes || mesActual(), tri: pr.get("tri") || guard.tri || `${hoy().slice(0, 4)}-T${Math.ceil(+hoy().slice(5, 7) / 3)}`,
    anio: pr.get("anio") || guard.anio || hoy().slice(0, 4), desde: pr.get("desde") || guard.desde || "", hasta: pr.get("hasta") || guard.hasta || "",
    nivel: pr.get("nivel") || NIVEL_REP[clave] || "", cuenta: pr.get("cuenta") || "", tercero: pr.get("tercero") || "", uso: pr.get("uso") || "" };
  let desde, hasta;
  if (R.modo === "periodo") [desde, hasta] = repRango(v.tipo, v);
  else { hasta = pr.get("corte") || guard.corte || hoy(); desde = ""; }
  const qs = new URLSearchParams({ desde, hasta, nivel: v.nivel, cuenta: v.cuenta, tercero: v.tercero, uso: v.uso }).toString();
  const r = await api(`reportes/${clave}?${qs}`);
  S.repActual = { clave, qs, r };
  const favs = repFavs();
  const anios = []; for (let a = +hoy().slice(0, 4) + 1; a >= +hoy().slice(0, 4) - 4; a--) anios.push(a);
  const tris = []; anios.slice(1, 3).forEach((a) => { for (let t = 4; t >= 1; t--) tris.push(`${a}-T${t}`); });
  const perHtml = R.modo === "periodo" ? `<div class="campo"><label>Periodo</label><select id="rp-tipo">${[["hoy", "Hoy"], ["mes", "Este mes"], ["mes_ant", "Mes anterior"], ["un_mes", "Un mes…"], ["trimestre", "Un trimestre…"], ["anio", "Este año"], ["un_anio", "Un año…"], ["rango", "Rango de fechas…"], ["inicio", "Desde el inicio"]].map(([k, t]) => `<option value="${k}" ${v.tipo === k ? "selected" : ""}>${t}</option>`).join("")}</select></div>
      ${v.tipo === "un_mes" ? `<div class="campo"><label>Mes</label><input type="month" id="rp-mes" value="${v.mes}"></div>` : ""}
      ${v.tipo === "trimestre" ? `<div class="campo"><label>Trimestre</label><select id="rp-tri">${tris.map((t) => `<option ${t === v.tri ? "selected" : ""}>${t}</option>`).join("")}</select></div>` : ""}
      ${v.tipo === "un_anio" ? `<div class="campo"><label>Año</label><select id="rp-anio">${anios.map((a) => `<option ${String(a) === String(v.anio) ? "selected" : ""}>${a}</option>`).join("")}</select></div>` : ""}
      ${v.tipo === "rango" ? `<div class="campo"><label>Desde</label><input type="date" id="rp-desde" value="${desde}"></div><div class="campo"><label>Hasta</label><input type="date" id="rp-hasta" value="${hasta}"></div>` : ""}`
    : R.modo === "corte" ? `<div class="campo"><label>Fecha de corte</label><input type="date" id="rp-corte" value="${hasta}"></div><div class="campo"><label>&nbsp;</label><span style="display:flex;gap:6px"><button class="btn gris peq" data-corte="${hoy()}">Hoy</button><button class="btn gris peq" data-corte="${repRango("mes_ant", {})[1]}">Fin del mes anterior</button></span></div>` : "";
  const extra = (r.niveles || NIVEL_REP[clave] ? `<div class="campo"><label>Nivel de detalle</label><select id="rp-nivel">${[["clase", "Clase"], ["grupo", "Grupo"], ["cuenta", "Cuenta"], ["subcuenta", "Subcuenta"]].concat(clave === "balance_prueba" ? [["auxiliar", "Auxiliar"]] : []).map(([k, t]) => `<option value="${k}" ${v.nivel === k ? "selected" : ""}>${t}</option>`).join("")}</select></div>` : "")
    + (clave === "auxiliar_cuenta" ? `<div class="campo"><label>Cuenta (opcional)</label><input id="rp-cuenta" inputmode="numeric" placeholder="Ej. 1105 o 130505" value="${esc(v.cuenta)}"></div>` : "")
    + (["auxiliar_tercero", "estado_cuenta"].includes(clave) ? `<div class="campo"><label>Tercero${clave === "estado_cuenta" ? "" : " (opcional)"}</label><select id="rp-tercero"><option value="">${clave === "estado_cuenta" ? "Escoja…" : "Todos"}</option>${L.terceros.map((t) => `<option value="${t.id}" ${String(t.id) === v.tercero ? "selected" : ""}>${esc(t.nombre)}${t.doc ? " · " + esc(t.doc) : ""}</option>`).join("")}</select></div>` : "")
    + (clave === "catalogo_puc" ? `<div class="campo"><label>Cuentas</label><select id="rp-uso"><option value="">Todo el PUC</option><option value="si" ${v.uso ? "selected" : ""}>Solo las que usa la empresa</option></select></div>` : "");
  const cols = r.columnas, ancho = cols.length >= 7;
  const fmt = (x, tipo) => {
    if (x === null || x === undefined || x === "") return "";
    if (tipo === "dinero") return $m(x);
    if (tipo === "pct") return typeof x === "number" ? x.toLocaleString("es-CO", { maximumFractionDigits: 1 }) + " %" : esc(x);
    if (tipo === "numero") return typeof x === "number" ? x.toLocaleString("es-CO", { maximumFractionDigits: 2 }) : esc(x);
    if (tipo === "fecha" && /^\d{4}-\d{2}-\d{2}$/.test(x)) return `${x.slice(8, 10)}/${x.slice(5, 7)}/${x.slice(0, 4)}`;
    return esc(x);
  };
  const per = R.modo === "periodo" ? `Del ${fmt(r.desde, "fecha")} al ${fmt(r.hasta, "fecha")}` : R.modo === "corte" ? `Con corte a ${fmt(r.hasta, "fecha")}` : `Saldo a ${fmt(r.generado.slice(0, 10), "fecha")}`;
  const cuerpo = r.filas.map((f) => {
    const cl = [f.b ? "rep-b" : "", f.s ? "rep-sec" : "", f.t ? "rep-tot" : "", f.sep ? "rep-sep" : ""].filter(Boolean).join(" ");
    const sang = f.n ? `padding-left:${8 + f.n * 16}px` : "";
    return `<tr class="${cl}">${cols.map((c, i) => { const x = f.c[i]; let t = fmt(x, c.tipo);
      if (f.h && t && ["Número", "Documento", "Factura", "Nota crédito"].includes(c.t)) t = `<a href="#/${f.h}">${t}</a>`;
      const st = (c.tipo === "texto" && (i === 1 || (i === 0 && cols[0].tipo === "texto")) && sang) ? sang : "";
      const neg = c.tipo === "dinero" && typeof x === "number" && x < -0.5 ? " neg" : "";
      return `<td class="${["dinero", "numero", "pct"].includes(c.tipo) ? "n" : ""}${neg}" ${st ? `style="${st}"` : ""}>${t}</td>`; }).join("")}</tr>`;
  }).join("");
  const tot = r.total ? `<tr class="total">${cols.map((c, i) => `<td class="${["dinero", "numero", "pct"].includes(c.tipo) ? "n" : ""}">${fmt(r.total[i], c.tipo)}</td>`).join("")}</tr>` : "";
  const grafica = r.grafica && r.filas.length > 1 ? repGrafica(r.filas.map((f) => [f.c[0], f.c[f.c.length - 1]])) : "";
  const logo = (S.estado.empresa && S.estado.empresa.logo) ? `<img src="api/empresa/logo?v=${S.estado.empresa.logo}" alt="" class="rep-logo">` : "";
  marco("Reportes", `<div class="acciones no-imp"><a class="btn gris peq" href="#/reportes/c/${R.cat}">← ${REP_CAT[R.cat][0]}</a><a class="btn gris peq" href="#/reportes">Todos los reportes</a></div>
    <div class="rep-cab no-imp"><div><h1 style="display:flex;gap:8px;align-items:center">${repIcon(R.cat)} ${esc(R.titulo)} <button class="rep-star ${favs.includes(clave) ? "on" : ""}" data-star="${clave}" title="Favorito">★</button></h1><p class="ayuda" style="margin:0">${esc(R.desc)}</p></div></div>
    <div class="tarjeta no-imp rep-barra"><div class="campos">${perHtml}${extra}</div>
      <div class="rep-botones"><button class="btn" id="rp-imp">🖨 Imprimir</button><a class="btn sec" id="rp-xls" href="api/reportes/${clave}/excel?${qs}">⬇ Exportar a Excel</a>
      <select id="rp-ori" style="width:auto" title="Orientación de la hoja al imprimir"><option value="v">Hoja vertical</option><option value="h" ${ancho ? "selected" : ""}>Hoja horizontal</option></select></div></div>
    <div class="doc-imp rep-hoja"><div class="rep-hcab">${logo}<div><div class="rep-emp">${esc(r.empresa.nombre)}</div>${r.empresa.nit ? `<div class="ayuda">NIT ${esc(r.empresa.nit)}</div>` : ""}</div>
      <div class="rep-htit"><div class="rep-tit">${esc(r.titulo)}</div><div>${per}</div>${r.subtitulo ? `<div class="ayuda">${esc(r.subtitulo)}</div>` : ""}<div class="ayuda">Generado: ${esc(r.generado)}${S.estado.practica ? " · 🧪 práctica" : ""}</div></div></div>
      ${grafica}
      ${r.filas.length ? `<div class="tabla-env"><table class="rep-tabla"><thead><tr>${cols.map((c) => `<th class="${["dinero", "numero", "pct"].includes(c.tipo) ? "n" : ""}">${esc(c.t)}</th>`).join("")}</tr></thead><tbody>${cuerpo}${tot}</tbody></table></div>`
        : '<div class="aviso">No hay movimientos en este periodo. Pruebe con otro periodo (por ejemplo «Desde el inicio» o «Mes anterior»).</div>'}
      ${(r.notas || []).map((n) => `<p class="ayuda rep-nota">${esc(n)}</p>`).join("")}</div>`);
  const ir = (cambios) => {
    const n = Object.assign({}, v, cambios);
    const per2 = R.modo === "periodo" ? { tipo: n.tipo, mes: n.mes, tri: n.tri, anio: n.anio, desde: n.desde, hasta: n.hasta } : { corte: n.corte };
    repGuardar("per", Object.assign(repLS("per", {}), per2));
    const sp = new URLSearchParams(Object.assign({}, per2, { nivel: n.nivel, cuenta: n.cuenta, tercero: n.tercero, uso: n.uso }));
    [...sp.keys()].forEach((k) => { if (!sp.get(k)) sp.delete(k); });
    location.hash = `#/reporte/${clave}/${sp.toString()}`;
  };
  const on = (id, f) => { const el = $(id); if (el) el.onchange = f; };
  on("#rp-tipo", (ev) => { const t = ev.target.value; ir(t === "rango" ? { tipo: t, desde, hasta } : { tipo: t }); });
  on("#rp-mes", (ev) => ir({ mes: ev.target.value }));
  on("#rp-tri", (ev) => ir({ tri: ev.target.value }));
  on("#rp-anio", (ev) => ir({ anio: ev.target.value }));
  on("#rp-desde", (ev) => ir({ desde: ev.target.value, hasta: $("#rp-hasta").value }));
  on("#rp-hasta", (ev) => ir({ desde: $("#rp-desde").value, hasta: ev.target.value }));
  on("#rp-corte", (ev) => ir({ corte: ev.target.value }));
  on("#rp-nivel", (ev) => ir({ nivel: ev.target.value }));
  on("#rp-tercero", (ev) => ir({ tercero: ev.target.value }));
  on("#rp-uso", (ev) => ir({ uso: ev.target.value }));
  on("#rp-cuenta", (ev) => ir({ cuenta: ev.target.value.replace(/\D/g, "") }));
  $$("[data-corte]").forEach((b) => b.onclick = () => ir({ corte: b.dataset.corte }));
  repLigarEstrellas(() => RUTAS.reporte(p));
  $("#rp-imp").onclick = async () => {
    await imprimir("carta");
    const st = document.getElementById("estilo-pagina");
    if (st) st.textContent = $("#rp-ori").value === "h" ? "@page{size:letter landscape;margin:10mm}" : "@page{size:letter;margin:10mm}";
  };
};

function repGrafica(datos) {
  const max = Math.max(...datos.map((d) => Math.abs(+d[1] || 0)), 1);
  const w = 100 / datos.length;
  return `<div class="rep-graf" role="img" aria-label="Gráfica">${datos.map((d) => `<div class="rep-barra-g" style="width:${w}%" title="${esc(d[0])}: ${$m(d[1])}"><div class="rep-col" style="height:${Math.max(2, Math.abs(+d[1] || 0) / max * 100)}%"></div><span>${esc(String(d[0]).length === 10 ? d[0].slice(8, 10) : String(d[0]).slice(2))}</span></div>`).join("")}</div>`;
}

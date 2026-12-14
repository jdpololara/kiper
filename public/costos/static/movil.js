/* ================================================================== Vista en celulares (v1, 2026-11-26)
   Archivo IGUAL en los tres talleres (Costos, Activos I y Activos II). Se carga de último en index.html.
   Todo lo de aquí solo actúa en pantallas de 760 px o menos: en el computador NO cambia nada.
   - Tablas con casillas para escribir (líneas de factura, asientos, cálculos): en el celular se ven como tarjetas,
     una por renglón, con el nombre de cada columna encima de cada casilla.
   - Tablas de solo lectura más anchas que la pantalla: se deslizan de lado dentro de su cuadro (la página no se corre).
   - Barra de arriba más limpia, menús de revisión que no se salen de la pantalla, botones y casillas más fáciles de tocar,
     letras de 16 px en las casillas (el iPhone ya no hace zoom al escribir), POS con productos más pequeños y botón «Ver la venta».
   Para volver atrás: quitar la línea de movil.js del index.html. */
(function () {
  if (window.__movilV1) return;
  window.__movilV1 = true;
  const MQ = window.matchMedia("(max-width: 760px)");
  const esMovil = () => MQ.matches;

  const css = document.createElement("style");
  css.id = "css-movil";
  css.textContent = `
@media screen and (max-width:760px){
  html{-webkit-text-size-adjust:100%}
  body{overflow-x:hidden}
  input,select,textarea{font-size:16px!important}
  input[type=checkbox],input[type=radio]{width:auto}
  /* ---- Activos I y II: barra de arriba */
  .barra{gap:6px!important;padding:8px 10px!important;flex-wrap:nowrap}
  .barra .titulo{display:none}
  .barra .chip{font-size:12px;padding:3px 8px;max-width:38vw!important;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .barra select,.barra .fichatop select{max-width:34vw;font-size:14px!important;padding:5px 6px}
  .barra>*{flex-shrink:1;min-width:0}
  .barra .menu-btn,.barra #bperfil{flex-shrink:0}
  #bvgen{padding:4px 8px;font-size:12px;white-space:nowrap}
  .contenido{padding:12px 12px 90px!important}
  .contenido h1{font-size:22px;line-height:1.2}
  .tarjeta{padding:12px!important}
  .acciones{gap:6px}
  .etq{white-space:normal;max-width:100%}
  .btn{min-height:38px;white-space:normal;max-width:100%;text-align:center;height:auto}
  .pv-tabs{margin:14px -12px -12px!important;padding:0 12px!important}
  .btn.peq{min-height:32px}
  .entre{flex-wrap:wrap;gap:8px}
  .campos{grid-template-columns:1fr!important}
  /* menús de revisión y de errores (lista a la izquierda + detalle): una sola columna y lista corta */
  .prv,.cr{grid-template-columns:minmax(0,1fr)!important}
  .prv-izq,.cr-izq{position:static!important;max-height:260px!important;overflow:auto}
  .prv-der,.cr-der{min-width:0}
  /* ventanas: casi de pantalla completa */
  .modal{padding:8px 6px!important}
  .modal-caja{padding:16px 12px!important;border-radius:10px}
  .modal-x{top:4px!important;right:6px!important}
  /* POS: productos más pequeños para ver más a la vez */
  .pv-grid{grid-template-columns:repeat(3,minmax(0,1fr))!important;gap:8px!important}
  .pv-card{min-height:0!important;padding:8px 4px!important;font-size:12px}
  .pv-img{width:42px!important;height:42px!important;font-size:19px!important;border-radius:10px!important;margin:2px 0!important}
  .pv-img.con-foto{width:60px!important;height:50px!important}
  .pv-ir{position:fixed;right:12px;bottom:58px;z-index:30;border:0;border-radius:24px;background:var(--verde,#178a80);color:#fff;font-weight:700;padding:11px 16px;box-shadow:0 6px 18px rgba(0,0,0,.25);font-size:15px}
  /* recordatorio de datos personales: abajo, angosto */
  .pf-rec{left:6px!important;right:6px!important;bottom:6px!important;padding:8px 10px!important;font-size:.82rem!important}
  /* ---- Costos: pasos del ejercicio en una sola fila que se desliza */
  .pasos{flex-wrap:nowrap!important;overflow-x:auto;padding-bottom:6px;margin:8px -12px 14px!important;padding-left:12px;padding-right:12px;-webkit-overflow-scrolling:touch}
  .pasos button{white-space:nowrap;flex:none}
  main{padding-left:12px!important;padding-right:12px!important}
  .row{flex-wrap:wrap}
  .modal-box{max-width:none!important;width:calc(100vw - 12px)!important;padding:16px 12px!important}
  /* ---- tablas */
  .mv-desliza{overflow-x:auto;-webkit-overflow-scrolling:touch;max-width:100%}
  table.mv-cards{display:block!important;width:100%!important;min-width:0!important;border:0!important;background:none!important;box-shadow:none!important}
  table.mv-cards>thead,table.mv-cards tr.mv-cab{display:none!important}
  table.mv-cards>tbody,table.mv-cards>tfoot{display:block!important}
  table.mv-cards tr{display:grid!important;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:6px 10px;border:1px solid var(--borde,#dde3e8);border-radius:10px;padding:10px;margin:0 0 10px;background:#fff;position:relative}
  table.mv-cards td,table.mv-cards th{display:block!important;border:0!important;padding:0!important;min-width:0!important;width:auto!important;text-align:left!important;background:none!important;overflow-wrap:anywhere}
  table.mv-cards td[data-l]::before{content:attr(data-l);display:block;font-size:10.5px;overflow-wrap:normal;word-break:normal;font-weight:600;color:#6b7a88;text-transform:uppercase;letter-spacing:.02em;margin-bottom:2px}
  table.mv-cards td.mv-ancho,table.mv-cards th.mv-ancho{grid-column:1/-1}
  table.mv-cards td.mv-quitar{position:absolute;top:4px;right:6px}
  table.mv-cards tr.mv-con-quitar{padding-right:34px}
  table.mv-cards td.mv-vacia{display:none!important}
  table.mv-cards input,table.mv-cards select,table.mv-cards textarea{width:100%!important;min-width:0!important;max-width:none!important;box-sizing:border-box}
  table.mv-cards input[type=checkbox],table.mv-cards input[type=radio]{width:auto!important}
  table.mv-cards tr.total,table.mv-cards tr.mv-sola{background:var(--fondo,#f4f7f8)}
}`;
  document.head.appendChild(css);

  // ------------------------------------------------------------------ tablas
  function encabezados(tabla) {
    let fila = tabla.tHead && tabla.tHead.rows[0];
    if (!fila) fila = [...tabla.rows].find((r) => r.cells.length && [...r.cells].every((c) => c.tagName === "TH"));
    if (!fila) return { fila: null, nombres: [] };
    const nombres = [];
    for (const c of fila.cells) {
      const t = (c.textContent || "").replace(/\s+/g, " ").trim();
      for (let i = 0; i < (c.colSpan || 1); i++) nombres.push(t);
    }
    return { fila, nombres };
  }
  const conCasillas = (tabla) => !!tabla.querySelector("tbody input:not([type=hidden]), tbody select, tbody textarea, tr input:not([type=hidden]), tr select");
  const yaDesliza = (el) => {
    for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) {
      const ox = getComputedStyle(a).overflowX;
      if (ox === "auto" || ox === "scroll") return true;
    }
    return false;
  };

  function enTarjetas(tabla) {
    const { fila, nombres } = encabezados(tabla);
    tabla.classList.add("mv-cards");
    if (fila) fila.classList.add("mv-cab");
    for (const tr of tabla.rows) {
      if (tr === fila) continue;
      let col = 0;
      const celdas = [...tr.cells];
      const sola = celdas.length === 1;
      tr.classList.toggle("mv-sola", sola);
      celdas.forEach((c, i) => {
        const nom = nombres[col] || "";
        col += c.colSpan || 1;
        const txt = (c.textContent || "").trim();
        const casilla = c.querySelector("input:not([type=hidden]),select,textarea");
        const soloBoton = !casilla && c.querySelector("button") && txt.length <= 2;
        if (soloBoton) { c.classList.add("mv-quitar"); tr.classList.add("mv-con-quitar"); return; }
        if (!txt && !casilla && !c.querySelector("img,svg,button,a")) { c.classList.add("mv-vacia"); return; }
        if (nom && !sola && c.colSpan < 2 && c.tagName === "TD") c.setAttribute("data-l", nom);
        // a lo ancho: celdas con lista desplegable, la primera de texto largo, y las que ocupan varias columnas
        if (sola || c.colSpan > 1 || c.querySelector("select,textarea") || (i === 0 && !casilla && txt.length > 14)) c.classList.add("mv-ancho");
      });
    }
  }
  function quitarTarjetas() {
    document.querySelectorAll("table.mv-cards").forEach((t) => {
      t.classList.remove("mv-cards");
      t.querySelectorAll(".mv-cab,.mv-ancho,.mv-quitar,.mv-vacia,.mv-sola,.mv-con-quitar").forEach((x) => x.classList.remove("mv-cab", "mv-ancho", "mv-quitar", "mv-vacia", "mv-sola", "mv-con-quitar"));
      t.querySelectorAll("td[data-l]").forEach((x) => x.removeAttribute("data-l"));
    });
  }

  function arreglarTablas() {
    if (!esMovil()) { quitarTarjetas(); return; }
    const W = document.documentElement.clientWidth;
    document.querySelectorAll("table").forEach((t) => {
      if (t.closest(".solo-imp,.doc-imp .solo-imp,.pf-hoja,.calc,.dinero") || t.offsetParent === null) return;
      if (t.classList.contains("mv-cards")) { enTarjetas(t); return; } // renglones nuevos («+ Agregar línea»)
      const caja = t.parentElement;
      const ancho = t.scrollWidth, disp = caja ? caja.clientWidth : W;
      if (ancho <= disp + 2 && t.getBoundingClientRect().right <= W + 2) return;
      // con casillas para escribir, o de pocas columnas: en tarjetas; las demás (libros, informes anchos) se deslizan de lado
      if (t.rows.length <= 160 && (conCasillas(t) || encabezados(t).nombres.length <= 5)) { enTarjetas(t); return; }
      if (!yaDesliza(t)) {
        const env = document.createElement("div");
        env.className = "mv-desliza";
        t.parentNode.insertBefore(env, t);
        env.appendChild(t);
      }
    });
  }

  // ------------------------------------------------------------------ POS: botón flotante «Ver la venta»
  function botonVenta() {
    const der = document.querySelector(".posv .pv-der");
    let b = document.getElementById("mv-pv-ir");
    if (!esMovil() || !der) { if (b) b.remove(); return; }
    const v = document.getElementById("pvvender");
    const total = v ? (v.textContent || "").replace(/^\s*Vender/, "").trim() : "";
    const n = der.querySelectorAll(".pv-it").length;
    if (!b) {
      b = document.createElement("button");
      b.id = "mv-pv-ir"; b.className = "pv-ir"; b.type = "button";
      b.onclick = () => der.scrollIntoView({ behavior: "smooth", block: "start" });
      document.body.appendChild(b);
    }
    const r = der.getBoundingClientRect();
    b.style.display = r.top < window.innerHeight * 0.6 ? "none" : "";
    b.textContent = `🧾 Ver la venta${n ? ` (${n})` : ""}${total ? " · " + total : ""}`;
  }

  // ------------------------------------------------------------------ correr después de cada cambio en pantalla
  let pend = null;
  const correr = () => { pend = null; try { arreglarTablas(); botonVenta(); } catch (e) { /* nunca romper la página */ } };
  const pedir = () => { if (!pend) pend = setTimeout(correr, 120); };
  new MutationObserver((muts) => {
    for (const m of muts) {
      if (m.target && m.target.id === "mv-pv-ir") continue;
      pedir(); return;
    }
  }).observe(document.body, { childList: true, subtree: true });
  window.addEventListener("resize", pedir);
  window.addEventListener("scroll", () => { if (document.getElementById("mv-pv-ir")) botonVenta(); }, { passive: true });
  if (MQ.addEventListener) MQ.addEventListener("change", pedir);
  pedir();
})();

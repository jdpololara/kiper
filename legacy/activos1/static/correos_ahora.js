/* Correos: «Enviar ahora» y abrir un correo aparte — Taller Activos I (2026-12-07).
   1) Correos del taller (#/correostaller/N): casillas para marcar uno o varios correos, botón «⚡ Enviar ahora (N)»
      y un botón «⚡ Ahora» en cada fila. Pone la llegada de esos correos en este momento y los manda a los
      Grupos Colaborativos que se marquen (usa api/sencillo/taller/N/planes y api/sencillo/taller/N/enviar).
   2) Bandeja de entrada: en cada correo, botones para verlo en una ventana emergente, en otra pestaña
      o en una ventana aparte (que se puede llevar a otra pantalla). También dentro del correo abierto.
   No cambia el servidor. Se carga desde index.html; actúa cuando aparece cada pantalla. */
"use strict";
(function () {
  if (typeof RUTAS === "undefined") return;
  const base = () => location.origin + location.pathname;
  const urlCorreo = (id) => base() + "#/correo/" + id;
  const pad = (n) => String(n).padStart(2, "0");
  const ahora = () => { const d = new Date(Date.now() - 2 * 60000); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`; };
  const ventana = (id) => window.open(urlCorreo(id), "correo" + id, "popup=yes,width=920,height=860,left=80,top=40") || window.open(urlCorreo(id), "_blank");
  const pestana = (id) => window.open(urlCorreo(id), "_blank", "noopener");

  const css = document.createElement("style");
  css.textContent = `.cx-ic{border:1px solid var(--borde,#dde3e8);background:#fff;border-radius:7px;width:30px;height:28px;cursor:pointer;font-size:14px;line-height:1;padding:0;margin-left:4px;color:#33475b}
  .cx-ic:hover{background:#eef6f4}.cx-ics{display:inline-flex;flex:0 0 auto;margin-left:8px;opacity:.55}.sc-mail:hover .cx-ics{opacity:1}
  .cx-pop .cuerpo{white-space:pre-wrap;margin:12px 0;line-height:1.5}.cx-pop .meta{color:#5b6875;font-size:13.5px;line-height:1.6}
  .cx-pop iframe{width:100%;height:58vh;border:1px solid #dde3e8;border-radius:8px;margin-top:8px;background:#f7f8f9}
  .cx-sel{width:auto!important;margin:0}.cx-ahora{white-space:nowrap}`;
  document.head.appendChild(css);

  // ------------------------------------------------------------------ Bandeja: ventana emergente
  async function emergente(id) {
    const m = await api("correo/" + id);
    modal(`<div class="cx-pop"><div class="entre" style="gap:8px;align-items:flex-start"><h2 style="margin:0">${esc(m.asunto)}</h2>
      <div style="white-space:nowrap"><button class="cx-ic" id="cxv" title="Abrir en una ventana aparte (la puede llevar a otra pantalla)">🗗</button><button class="cx-ic" id="cxp" title="Abrir en otra pestaña">↗</button><button class="cx-ic" onclick="cerrarModal()" title="Cerrar">✕</button></div></div>
      <div class="meta"><b>De:</b> ${esc(m.de)}<br><b>Para:</b> ${esc(m.para || "")}<br>${esc(m.creado || "")}</div>
      <div class="cuerpo">${esc(m.cuerpo || "")}</div>
      ${m.archivos && m.archivos.length ? `<div>${m.archivos.map((a, i) => `<a class="sc-adj" href="api/correo/arch/${a.id}" target="_blank" rel="noopener">📄 ${esc(a.nombre)}</a> <button class="btn gris peq" data-cxver="${a.id}">Ver aquí</button>`).join("<br>")}</div><div id="cxvisor"></div>` : ""}
      <div class="acciones" style="margin-top:12px"><a class="btn" href="#/correo/${m.id}" onclick="cerrarModal()">Abrir completo (responder o registrar)</a></div></div>`);
    const c = document.querySelector("#modal .modal-caja"); if (c) c.style.maxWidth = "860px";
    document.getElementById("cxv").onclick = () => { cerrarModal(); ventana(m.id); };
    document.getElementById("cxp").onclick = () => { cerrarModal(); pestana(m.id); };
    document.querySelectorAll("[data-cxver]").forEach((b) => b.onclick = () => { document.getElementById("cxvisor").innerHTML = `<iframe src="api/correo/arch/${b.dataset.cxver}#view=FitH" title="Adjunto"></iframe>`; });
  }

  function mejorarBandeja() {
    document.querySelectorAll(".sc-mail[data-id]:not([data-cx])").forEach((r) => {
      r.dataset.cx = "1";
      const id = r.dataset.id, s = document.createElement("span"); s.className = "cx-ics";
      s.innerHTML = `<button class="cx-ic" data-a="e" title="Ver en ventana emergente">👁</button><button class="cx-ic" data-a="p" title="Abrir en otra pestaña">↗</button><button class="cx-ic" data-a="v" title="Abrir en una ventana aparte (la puede llevar a otra pantalla)">🗗</button>`;
      s.addEventListener("click", (ev) => { const b = ev.target.closest("button"); if (!b) return; ev.stopPropagation(); ev.preventDefault();
        if (b.dataset.a === "e") intenta(() => emergente(id)); else if (b.dataset.a === "p") pestana(id); else ventana(id); }, true);
      r.appendChild(s);
    });
    const leer = document.querySelector(".sc-leer:not([data-cx])"), m = location.hash.match(/^#\/correo\/(\d+)/);
    if (leer && m) {
      leer.dataset.cx = "1";
      const bar = leer.querySelector(".sc-bar") || leer;
      const w = document.createElement("span"); w.className = "no-imp"; w.style.marginLeft = "auto";
      w.innerHTML = `<button class="btn gris peq" id="cxlv">🗗 Ventana aparte</button> <button class="btn gris peq" id="cxlp">↗ Otra pestaña</button>`;
      bar.appendChild(w);
      document.getElementById("cxlv").onclick = () => ventana(m[1]);
      document.getElementById("cxlp").onclick = () => pestana(m[1]);
    }
  }

  // ------------------------------------------------------------------ Correos del taller: enviar ahora
  let ocupado = false;
  async function mejorarTaller() {
    const m = location.hash.match(/^#\/correostaller\/(\d+)/); if (!m || ocupado) return;
    const tabla = [...document.querySelectorAll("table")].find((t) => /^\s*Llega el/.test(t.rows[0]?.cells[0]?.textContent || ""));
    if (!tabla || tabla.dataset.cx) return;
    ocupado = true; tabla.dataset.cx = "1";
    try {
      const xid = +m[1], D = await api(`sencillo/taller/${xid}/correos`);
      const filas = [...tabla.rows].slice(1);
      if (filas.length !== D.planes.length) return;
      const th = document.createElement("th"); th.innerHTML = '<input type="checkbox" class="cx-sel" id="cxtodos" title="Marcar todos">'; tabla.rows[0].insertBefore(th, tabla.rows[0].cells[0]);
      filas.forEach((tr, i) => {
        const p = D.planes[i], td = document.createElement("td");
        td.innerHTML = `<input type="checkbox" class="cx-sel" data-cxp="${p.id}">`; tr.insertBefore(td, tr.cells[0]);
        const last = tr.cells[tr.cells.length - 1], b = document.createElement("button");
        b.className = "btn sec peq cx-ahora"; b.textContent = "⚡ Ahora"; b.title = "Enviar este correo ya"; b.style.marginRight = "6px";
        b.onclick = (ev) => { ev.stopPropagation(); enviarAhora(xid, D, [p.id]); };
        last.insertBefore(b, last.firstChild);
      });
      const env = document.getElementById("sctenv") || document.getElementById("sctnue");
      const bt = document.createElement("button"); bt.className = "btn"; bt.id = "cxenv"; bt.disabled = true; bt.textContent = "⚡ Enviar ahora";
      bt.title = "Marque uno o varios correos de la lista"; if (env) env.after(bt);
      const marcados = () => [...tabla.querySelectorAll("[data-cxp]")].filter((x) => x.checked).map((x) => +x.dataset.cxp);
      const pintar = () => { const n = marcados().length; bt.disabled = !n; bt.textContent = n ? `⚡ Enviar ahora (${n})` : "⚡ Enviar ahora"; };
      tabla.addEventListener("change", (ev) => { if (ev.target.id === "cxtodos") tabla.querySelectorAll("[data-cxp]").forEach((x) => { x.checked = ev.target.checked; }); pintar(); });
      bt.onclick = () => enviarAhora(xid, D, marcados());
    } finally { ocupado = false; }
  }

  function enviarAhora(xid, D, ids) {
    if (!ids.length) return toast("Marque al menos un correo", true);
    if (!D.firmas || !D.firmas.length) return toast("Este taller no tiene Grupos Colaborativos", true);
    const P = D.planes.filter((p) => ids.includes(p.id)), sinAdj = P.filter((p) => !(p.archivos || []).length);
    modal(`<h2 style="margin-top:0">⚡ Enviar ahora</h2>
      <p>${P.length === 1 ? `El correo «${esc(P[0].asunto)}» llega` : `Los ${P.length} correos marcados llegan`} <b>ya mismo</b> a la Bandeja de «${esc(D.titulo)}» de los grupos que marque. Su fecha de llegada queda en este momento.</p>
      ${sinAdj.length ? `<div class="aviso">${sinAdj.length === P.length && P.length === 1 ? "Este correo no tiene" : `${sinAdj.length} de estos correos no tienen`} adjuntos: ${sinAdj.slice(0, 5).map((p) => "«" + esc(p.asunto) + "»").join(", ")}${sinAdj.length > 5 ? "…" : ""}.</div>` : ""}
      <div class="tabla-env"><table><tr><th><input type="checkbox" id="cxft" checked class="cx-sel"></th><th>Grupo Colaborativo</th></tr>
      ${D.firmas.map((f) => `<tr><td><input type="checkbox" class="cx-sel" data-cxf="${f.id}" checked></td><td>${esc(f.nombre)}</td></tr>`).join("")}</table></div>
      <div class="acciones"><button class="btn gris" onclick="cerrarModal()">Cancelar</button><button class="btn" id="cxok">Enviar ahora</button></div>`);
    const t = document.getElementById("cxft"); t.onchange = () => document.querySelectorAll("[data-cxf]").forEach((x) => { x.checked = t.checked; });
    document.getElementById("cxok").onclick = () => intenta(async () => {
      const firmas = [...document.querySelectorAll("[data-cxf]")].filter((x) => x.checked).map((x) => +x.dataset.cxf);
      if (!firmas.length) throw new Error("Marque al menos un Grupo Colaborativo");
      const b = document.getElementById("cxok"); b.disabled = true; b.textContent = "Enviando…";
      const ya = ahora();
      for (const p of P) {
        const fd = new FormData(); fd.append("id", p.id); fd.append("rem_id", p.rem_id); fd.append("llega", ya); fd.append("asunto", p.asunto); fd.append("cuerpo", p.cuerpo || "");
        const r = await fetch(`api/sencillo/taller/${xid}/planes`, { method: "POST", body: fd, credentials: "same-origin" });
        if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error(`«${p.asunto}»: ${j.error || "no se pudo poner la hora"}`); }
      }
      const dias = Object.fromEntries(firmas.map((f) => [f, 0]));
      const r = await api(`sencillo/taller/${xid}/enviar`, { body: { firmas, dias, planes: P.map((p) => p.id) } });
      cerrarModal(); toast(`Listo: ${r && r.n != null ? r.n : P.length} correo(s) ya están en las bandejas`);
      if (RUTAS.correostaller) RUTAS.correostaller([String(xid)]);
    });
  }

  // ------------------------------------------------------------------ vigilar las pantallas
  let t = null;
  const revisar = () => { clearTimeout(t); t = setTimeout(() => { try { mejorarBandeja(); mejorarTaller(); } catch (e) { /* nada */ } }, 60); };
  new MutationObserver(revisar).observe(document.documentElement, { childList: true, subtree: true });
  window.addEventListener("hashchange", revisar);
  window.CORREOS_AHORA = { ventana, pestana, emergente };
})();

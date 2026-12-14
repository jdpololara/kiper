/* Subir el extracto del banco (Excel, CSV o PDF) DENTRO de Conciliación bancaria — Activos I y II, 2026-11-30 (v3.3).
   El aprendiz (o el instructor) escoge su cuenta y el mes; si no hay extracto, lo sube ahí mismo y el sistema lo arma.
   Ya no hay menú aparte «Extractos bancarios». Se carga de último en index.html. */
"use strict";
(function () {
  if (typeof RUTAS === "undefined") return;

  // ------------------------------------------------------------ menú: sin «Extractos bancarios» (todo está en Conciliación bancaria)
  const menuAntes = menu;
  menu = function () {
    let h = menuAntes();
    try { h = h.replace(/<a href="#\/extractos"[^>]*>[\s\S]*?<\/a>/g, ""); } catch (e) { /* igual */ }
    return h;
  };

  // ------------------------------------------------------------ leer el archivo en el navegador
  const cargado = {};
  const script = (src) => cargado[src] || (cargado[src] = new Promise((ok, mal) => {
    const s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = () => mal(new Error("No se pudo cargar el lector de archivos")); document.head.appendChild(s);
  }));

  async function renglonesPDF(buf) {
    await script("static/lib/pdf.min.js?v=3.11.174");
    const lib = window.pdfjsLib;
    lib.GlobalWorkerOptions.workerSrc = "static/lib/pdf.worker.min.js?v=3.11.174";
    const pdf = await lib.getDocument({ data: buf }).promise;
    const out = [];
    for (let n = 1; n <= pdf.numPages; n++) {
      const pg = await pdf.getPage(n);
      const tc = await pg.getTextContent();
      const items = tc.items.filter((it) => it.str && it.str.trim()).map((it) => ({ t: it.str, x: it.transform[4], y: it.transform[5], w: it.width }));
      items.sort((a, b) => b.y - a.y || a.x - b.x);
      const lineas = [];
      for (const it of items) {
        const l = lineas.find((L) => Math.abs(L.y - it.y) < 3);
        if (l) l.it.push(it); else lineas.push({ y: it.y, it: [it] });
      }
      lineas.sort((a, b) => b.y - a.y);
      for (const L of lineas) {
        L.it.sort((a, b) => a.x - b.x);
        const celdas = []; let fin = null;
        for (const it of L.it) {
          if (fin !== null && it.x - fin < 6) celdas[celdas.length - 1] += (it.x - fin > 1 ? " " : "") + it.t.trim();
          else celdas.push(it.t.trim());
          fin = it.x + it.w;
        }
        out.push(celdas);
      }
    }
    return out;
  }

  async function renglonesExcel(buf) {
    await script("static/lib/xlsx.full.min.js?v=0.18.5");
    const wb = XLSX.read(buf, { type: "array" });
    let mejor = [];
    for (const n of wb.SheetNames) {
      const r = XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: true, defval: null, blankrows: false });
      if (r.length > mejor.length) mejor = r;
    }
    return mejor.map((f) => f.map((c) => (c instanceof Date ? c.toISOString().slice(0, 10) : c)));
  }

  function renglonesCSV(txt) {
    const lineas = txt.replace(/^﻿/, "").split(/\r?\n/).filter((l) => l.trim());
    const prueba = lineas.slice(0, 30).join("\n");
    const sep = [";", "\t", ",", "|"].map((s) => [s, prueba.split(s).length]).sort((a, b) => b[1] - a[1])[0][0];
    return lineas.map((l) => {
      const c = []; let v = "", q = false;
      for (let i = 0; i < l.length; i++) {
        const ch = l[i];
        if (q) { if (ch === '"' && l[i + 1] === '"') { v += '"'; i++; } else if (ch === '"') q = false; else v += ch; }
        else if (ch === '"') q = true; else if (ch === sep) { c.push(v.trim()); v = ""; } else v += ch;
      }
      c.push(v.trim());
      return c;
    });
  }

  async function leerArchivo(f) {
    const nombre = f.name || "";
    const ext = (nombre.split(".").pop() || "").toLowerCase();
    const buf = await f.arrayBuffer();
    let renglones, pdf = false;
    if (ext === "pdf") { renglones = await renglonesPDF(buf); pdf = true; if (!renglones.length) throw new Error("Este PDF no tiene texto (parece una foto o un escaneo). Use el Excel o CSV que da el banco."); }
    else if (["xlsx", "xls", "xlsm", "ods"].includes(ext)) renglones = await renglonesExcel(buf);
    else if (["csv", "txt", "tsv", "prn"].includes(ext)) {
      let t = new TextDecoder("utf-8").decode(buf);
      if (t.includes("�")) t = new TextDecoder("windows-1252").decode(buf);
      renglones = renglonesCSV(t);
    } else throw new Error("Use un archivo Excel (.xlsx, .xls), CSV o PDF.");
    return api("extracto_subir/leer", { body: { renglones: renglones.slice(0, 5000), nombre, pdf } });
  }

  const tablaSubidos = (lst) => lst.length ? `<div class="tabla-env" style="margin-top:12px"><table><tr><th>Mes</th><th>Banco y cuenta</th><th>Para quién</th><th class="n">Saldo final</th><th>Aprendices</th><th>Estado</th><th></th></tr>
            ${lst.map((x) => `<tr><td>${nomMes(x.periodo)}</td><td>${esc(x.banco)} ${x.numero ? `<span class="ayuda">N.º ${esc(x.numero)}</span>` : ""}</td><td>${esc(x.destino)}</td><td class="n">${$m(x.saldo_final)}</td>
              <td>${x.lo_tienen} lo tienen${x.sin_cuenta.length ? `<br><span class="ayuda">${x.sin_cuenta.length} sin la cuenta todavía</span>` : ""}</td>
              <td>${x.publicado ? '<span class="etq v">Publicado</span>' : '<span class="etq a">Sin publicar</span>'}</td>
              <td><a class="btn gris peq" href="#/extractos_subir/${x.id}">Ver</a></td></tr>`).join("")}</table></div>` : "";


  // ------------------------------------------------------------ Conciliación bancaria: subir el extracto ahí mismo
  const concAntes = RUTAS.conciliacion;
  if (concAntes) RUTAS.conciliacion = async (p) => {
    await concAntes(p);
    try {
      const cb = $("#cb"), cp = $("#cp");
      if (!cb || !cp) return;
      const bid = +cb.value, per = cp.value;
      const st = await api(`extracto_subir?banco_id=${bid}&periodo=${per}`);
      const cab = $(".principal h1")?.closest(".entre");
      if (!cab) return;
      const boton = (txt, cls) => `<label class="btn ${cls || ""}" style="display:inline-block;cursor:pointer">${txt}<input type="file" class="es-arch" accept=".xlsx,.xls,.xlsm,.ods,.csv,.txt,.tsv,.pdf" style="display:none"></label>`;
      if (!st.hay) {
        $$(".principal .aviso").forEach((a) => { if (/extracto/i.test(a.textContent) && !/cerrada/.test(a.textContent)) a.remove(); });
        cab.insertAdjacentHTML("afterend", `<div class="tarjeta" style="border-color:var(--verde,#178a80)"><h3 style="margin-top:0">Subir el extracto del banco</h3>
          <p class="ayuda" style="margin-top:0">Esta cuenta todavía no tiene el extracto de ${nomMes(per)}. Suba el archivo del banco (Excel, CSV o PDF con texto) y el sistema lo arma: saldo anterior, movimientos y saldo final. Luego sigue con los 5 pasos de la conciliación.</p>
          ${boton("Subir extracto del banco")}</div>`);
      } else if (st.propio && st.puede_cambiar) {
        cab.insertAdjacentHTML("afterend", `<p class="ayuda">Extracto subido${st.archivo ? ` desde «${esc(st.archivo)}»` : ""}. ${boton("Cambiar el extracto", "gris peq")}</p>`);
      }
      $$(".es-arch").forEach((inp) => inp.onchange = () => { const f = inp.files[0]; if (f) intenta(async () => { toast("Leyendo el archivo…"); revisar(await leerArchivo(f), f.name, bid, per); }); });
    } catch (e) { console.error("extracto en conciliación", e); }
  };

  function revisar(L, archivo, bid, per) {
    const ins = esInstr();
    const pinta = () => {
      let s = nm(L.saldo_inicial);
      const fin = Math.round(s + L.filas.reduce((a, f) => a + nm(f.cred) - nm(f.deb), 0));
      const leido = L.saldo_final_leido;
      const cuadra = leido === null || leido === undefined ? null : Math.abs(fin - leido) < 1;
      modal(`<h2 style="margin-top:0">Extracto de ${nomMes(L.periodo || per)}</h2>
        ${L.banco || L.numero ? `<p class="ayuda" style="margin-top:0">${esc(L.banco || "")} ${L.numero ? "N.º " + esc(L.numero) : ""} · ${esc(archivo)}</p>` : ""}
        ${(L.avisos || []).map((a) => `<div class="aviso">${esc(a)}</div>`).join("")}
        ${L.periodo && L.periodo !== per ? `<div class="aviso">El archivo es de ${nomMes(L.periodo)}: se guarda para ese mes.</div>` : ""}
        <div class="campos"><div class="campo"><label>Saldo anterior</label><input id="es_si" value="${Math.round(nm(L.saldo_inicial))}" inputmode="numeric"></div>
          <div class="campo" style="align-self:end">${cuadra === null ? "" : cuadra ? `<span class="etq v">✓ Cuadra con el saldo final del banco (${$m(leido)})</span>` : `<span class="etq" style="background:#fde2e1;color:#a4282a">✗ No cuadra: el banco dice ${$m(leido)} y aquí da ${$m(fin)}</span>`}</div></div>
        <div class="tabla-env" style="max-height:50vh;overflow:auto"><table><tr><th>Fecha</th><th>Descripción</th><th class="n">Cargo (resta)</th><th class="n">Abono (suma)</th>${ins ? "<th>¿Error del banco?</th>" : ""}<th class="n">Saldo</th></tr>
          ${L.filas.map((f, i) => { s += nm(f.cred) - nm(f.deb); return `<tr><td>${esc(f.fecha)}</td><td>${esc(f.desc)}</td><td class="n">${f.deb ? $m(f.deb) : ""}</td><td class="n">${f.cred ? $m(f.cred) : ""}</td>
            ${ins ? `<td style="text-align:center"><input type="checkbox" class="es_err" data-i="${i}" ${f.error ? "checked" : ""} style="width:auto"></td>` : ""}<td class="n">${$m(s)}</td></tr>`; }).join("")}
          <tr class="total"><td colspan="${ins ? 5 : 4}">Saldo final (${L.filas.length} movimientos)</td><td class="n">${$m(fin)}</td></tr></table></div>
        <div class="acciones"><button class="btn" id="es_ok">Usar este extracto</button><button class="btn gris" onclick="cerrarModal()">Cancelar</button></div>`);
      const c = $("#modal .modal-caja"); if (c) c.style.maxWidth = "900px";
      $("#es_si").onchange = () => { L.saldo_inicial = nm($("#es_si").value); pinta(); };
      $$(".es_err").forEach((x) => x.onchange = () => { L.filas[x.dataset.i].error = x.checked; });
      $("#es_ok").onclick = () => intenta(async () => {
        const mes = L.periodo || per;
        await api("extracto_subir", { method: "PUT", body: { banco_id: bid, periodo: mes, saldo_inicial: nm($("#es_si").value), filas: L.filas, archivo } });
        cerrarModal(); toast("Extracto guardado. Ya puede conciliar.");
        const h = `#/conciliacion/${bid}/${mes}`;
        if (location.hash === h) RUTAS.conciliacion([String(bid), mes]); else location.hash = h;
      });
    };
    if (!L.filas.length) { toast("No se encontraron movimientos en el archivo", true); return; }
    pinta();
  }
})();

/* Comparación PASO A PASO contra la clave (igual en Activos I y Activos II). Solo lectura.
   Cada documento de la clave (saldo inicial, compras, ventas POS, facturas, recibos, egresos, consignaciones…) se pone al lado
   del documento que el aprendiz registró para ese paso y se dice qué campo cambia. Debajo de cada paso va el saldo de caja y
   bancos (clave contra aprendiz), se marca dónde empieza la diferencia y se explica por qué la caja queda en negativo.
   Sale en «Revisión de aprendices» (en cada ejercicio) y en «Errores y documentos por aprendiz». */
(function () {
  if (!document.getElementById("css-paso")) {
    const st = document.createElement("style");
    st.id = "css-paso";
    st.textContent = `
details.pp{border:2px solid #b9cde6;background:#f7faff}
details.pp>summary{cursor:pointer;font-weight:700;font-size:15px;color:#1d4f86;list-style:none}
details.pp>summary::-webkit-details-marker{display:none}
details.pp>summary:before{content:"▸ ";}details.pp[open]>summary:before{content:"▾ ";}
.pp-cab{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:8px 0}
.pp-cab select{width:auto;max-width:100%;min-width:220px}
.pp-res{display:flex;flex-wrap:wrap;gap:6px;margin:6px 0}
.pp-res span{border-radius:20px;padding:3px 10px;font-size:13px;background:#eef1f5}
.pp-res .v{background:#e3f5ec;color:#11683f}.pp-res .r{background:#fde8e8;color:#a12a2a}.pp-res .a{background:#fff3d6;color:#7a5600}
.pp-neg{border:2px solid #e8b4b4;background:#fff6f6;border-radius:10px;padding:10px 12px;margin:8px 0}
.pp-neg h4{margin:0 0 6px;color:#a12a2a;font-size:15px}.pp-neg li{margin:4px 0}
.pp-paso{border:1px solid #dfe5ec;border-left:6px solid #9aa7b5;border-radius:8px;background:#fff;padding:8px 10px;margin:8px 0}
.pp-paso.ok{border-left-color:#2e9d6a}.pp-paso.dif{border-left-color:#d08a00}.pp-paso.falta{border-left-color:#c0392b}.pp-paso.sobra{border-left-color:#8e44ad}
.pp-paso.inicio{box-shadow:0 0 0 3px #f3c3c3}
.pp-t{display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;align-items:center}
.pp-t b{font-size:14px}
.pp-e{font-size:12px;font-weight:700;border-radius:12px;padding:2px 9px;white-space:nowrap}
.pp-e.ok{background:#e3f5ec;color:#11683f}.pp-e.dif{background:#fff3d6;color:#7a5600}.pp-e.falta{background:#fde8e8;color:#a12a2a}.pp-e.sobra{background:#f3e6f8;color:#6c2f86}
.pp-2{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:6px 0}
.pp-2>div{background:#f6f8fa;border-radius:6px;padding:6px 8px;font-size:13px;line-height:1.35;min-width:0}
.pp-2 .lbl{font-size:11px;text-transform:uppercase;letter-spacing:.04em;color:#6b7785;font-weight:700}
.pp-2 .no{color:#a12a2a;font-weight:700}
.pp-dif{margin:4px 0 2px;padding-left:20px;font-size:13.5px}.pp-dif li{margin:2px 0}
.pp-dif li.mal{color:#8a1f1f}.pp-dif li.info{color:#7b8794;font-size:12px}
.pp-nota{font-size:13px;color:#5b4a00;background:#fff8e1;border-radius:6px;padding:4px 8px;margin:4px 0}
.pp-din{display:flex;flex-wrap:wrap;gap:4px 14px;font-size:12.5px;color:#4a5662;margin-top:4px}
.pp-din .mal{color:#a12a2a;font-weight:700}.pp-din .bien{color:#11683f}
.pp-flag{display:inline-block;background:#c0392b;color:#fff;border-radius:4px;padding:1px 7px;font-size:12px;font-weight:700;margin:3px 0}
.pp-flag.neg{background:#7d1f1f}
.pp-det table{font-size:12.5px}.pp-det td,.pp-det th{padding:3px 6px}
.pp-filtro .sel{background:#1d4f86;color:#fff}
@media (max-width:760px){.pp-2{grid-template-columns:1fr}}
@media print{details.pp{border:0}.pp-cab select,.pp-filtro{display:none}}`;
    document.head.appendChild(st);
  }

  const MED = { efectivo: "efectivo", banco: "banco", transferencia: "transferencia", tarjeta: "tarjeta", tarjeta_debito: "tarjeta débito", tarjeta_credito: "tarjeta crédito", credito: "a crédito", cheque: "cheque" };
  const FAM = (d) => ({ FV: "Factura de venta", POS: "Venta POS", FC: "Compra", RC: "Recibo de caja", CE: "Egreso", CONS: "Consignación / traslado", AC: "Ajuste de arqueo", NB: "Nota bancaria", CC: d && d.referencia === "SALDO INICIAL" ? "Saldos iniciales" : d && d.referencia === "INV. INICIAL" ? "Inventario inicial" : "Comprobante contable" }[d && d.tipo] || (d && d.nombre_tipo) || "");
  const sg = (v) => { v = Math.round(+v || 0); return v ? (v > 0 ? "+" : "−") + $m(Math.abs(v)).replace("$ ", "$ ") : "$ 0"; };
  const cant = (v) => String(+v || 0).replace(".", ",");
  const ESTADO = { ok: "✔ Igual a la clave", dif: "✘ Tiene diferencias", falta: "✘ Le falta", sobra: "✘ Le sobra" };
  const FILTRO = { mal: true };

  window.pasoSlot = function (o) {
    const a = `data-pp-uid="${o.uid || ""}" data-pp-ej="${o.ej || ""}" data-pp-libro="${o.libro || ""}"`;
    return `<details class="tarjeta pp no-imp-cerrado" ${a} ${o.abierto ? "open data-pp-auto" : ""}>
      <summary>🔍 Comparar paso a paso con la clave <span class="ayuda" style="font-weight:400">— documento por documento: qué registró y qué dice la clave, con el saldo de caja en cada paso</span></summary>
      <div class="pp-cuerpo"><p class="ayuda">Cargando…</p></div></details>`;
  };

  function lineaDoc(d) {
    if (!d) return '<span class="no">— No está —</span>';
    const forma = d.forma === "credito" ? "a crédito" : d.pagos && d.pagos.length ? d.pagos.map((p) => `${MED[p.medio] || p.medio}${d.pagos.length > 1 ? " " + $m(p.valor) : ""}`).join(" + ") : (MED[d.medio] || d.medio || "");
    return `<b>${esc(d.numero)}</b> · ${esc(d.fecha)}${d.tercero ? ` · ${esc(d.tercero)}` : ""}${forma ? ` · ${esc(forma)}` : ""} · <b>${$m(d.total)}</b>${d.pendiente ? ' <span class="no">· asiento pendiente</span>' : ""}`;
  }
  function tablaItems(d) {
    if (!d || !d.items || !d.items.length) return '<p class="ayuda" style="margin:2px 0">Sin productos.</p>';
    return `<table><tr><th>Producto</th><th class="n">Cant.</th><th class="n">Precio</th><th class="n">IVA</th></tr>${d.items.map((i) => `<tr><td>${esc(i.nombre)}</td><td class="n">${cant(i.cantidad)}</td><td class="n">${$m(i.precio)}</td><td class="n">${i.iva_pct == null ? "" : (+i.iva_pct) + " %"}</td></tr>`).join("")}</table>`;
  }
  function tablaAsiento(d) {
    if (!d) return "";
    if (d.pendiente) return '<p class="ayuda" style="margin:2px 0;color:#a12a2a">El asiento está pendiente (todavía no lo ha elaborado).</p>';
    if (!d.asiento || !d.asiento.length) return '<p class="ayuda" style="margin:2px 0">Sin asiento.</p>';
    return `<table><tr><th>Cuenta</th><th class="n">Débito</th><th class="n">Crédito</th></tr>${d.asiento.map((l) => `<tr><td>${esc(l.cuenta)} ${esc(l.nombre || "")}</td><td class="n">${l.debito ? $m(l.debito) : ""}</td><td class="n">${l.credito ? $m(l.credito) : ""}</td></tr>`).join("")}</table>`;
  }
  function din(nom, x, extraLibro) {
    if (!x) return "";
    const cls = x.ok ? "bien" : "mal";
    return `<span>${nom}: clave ${x.mueve ? sg(x.ek) + " → " : ""}<b>${$m(x.k)}</b> · su libro ${x.mueve ? sg(x.em) + " → " : ""}<b class="${cls}">${$m(x.m)}</b> ${x.ok ? '<span class="bien">✔</span>' : `<span class="mal">(dif. ${$m(x.m - x.k)})</span>`}</span>${extraLibro || ""}`;
  }

  function pinta(box, D, o) {
    const R = D.resumen || {};
    const ops = D.opciones || [];
    const grupo = (t, nom) => { const xs = ops.filter((x) => x.tipo === t); return xs.length ? `<optgroup label="${nom}">${xs.map((x) => `<option value="${esc(x.id)}" ${x.id === D.valor ? "selected" : ""}>${esc(x.nombre)}${x.id === D.propia ? " (la del ejercicio)" : ""}${x.tipo === "libro" && x.mismo_grupo ? " · mismo grupo" : ""}</option>`).join("")}</optgroup>` : ""; };
    const sel = `<label class="ayuda" style="margin:0">Comparar con:</label><select data-pp-clave>
      <option value="none" ${D.valor === "none" ? "selected" : ""}>— Sin clave (no comparar) —</option>
      ${grupo("ejercicio", "Claves de los ejercicios")}${grupo("excel", "Claves cargadas desde Excel")}${grupo("libro", "Libros del mismo taller o práctica")}</select>
      <span class="acciones" style="margin:0">
        <label class="btn sec peq" style="cursor:pointer;margin:0">⬆ Cargar clave desde Excel<input type="file" accept=".xlsx,.xlsm" data-pp-subir hidden></label>
        <a class="btn gris peq" href="api/instructor/paso_a_paso/plantilla">⬇ Plantilla de Excel</a>
        ${D.valor && D.valor !== "none" && !D.sin_clave ? `<a class="btn gris peq" href="api/instructor/paso_a_paso/descargar?clave=${encodeURIComponent(D.valor)}${D.hasta ? "&hasta=" + D.hasta : ""}" title="Bajar esta clave a Excel para corregirla y volver a cargarla">⬇ Esta clave en Excel</a>` : ""}
        ${D.es_excel ? `<button class="btn gris peq" data-pp-borrar="${esc(D.valor)}">🗑 Quitar esta clave de Excel</button>` : ""}</span>`;
    if (D.sin_libro) { box.innerHTML = '<p class="ayuda">Todavía no tiene libro para comparar.</p>'; return; }
    if (D.sin_clave) {
      box.innerHTML = `<div class="pp-cab">${sel}</div>
        ${D.error ? `<div class="aviso mal">${esc(D.error)}</div>` : ""}${D.aviso ? `<div class="aviso">${esc(D.aviso)}</div>` : ""}
        <p class="ayuda"><b>Sin clave: no se compara nada.</b> ${D.solo_excel && D.solo_excel.length ? `(La clave de «${esc(D.solo_excel.join("», «"))}» solo tiene saldos, no documentos.) ` : ""}
        Si quiere comparar, escoja arriba la clave de un ejercicio, una clave de Excel o el libro de alguien, o cargue un Excel con los documentos que deben quedar (descargue la plantilla). Lo que escoja queda guardado para este ejercicio y se puede cambiar o quitar cuando quiera.</p>`;
      return;
    }
    const filas = D.filas || [];
    let nPaso = 0;
    const html = filas.map((f, idx) => {
      if (f.k) nPaso++;
      const mostrar = !FILTRO.mal || f.estado !== "ok" || f.inicio_dif_caja || f.inicio_dif_banco || f.queda_negativo;
      const d0 = f.k || f.m;
      const mal = f.dif.filter((x) => x.nivel !== "info"), info = f.dif.filter((x) => x.nivel === "info");
      return `<div class="pp-paso ${f.estado} ${f.inicio_dif_caja ? "inicio" : ""}" id="pp-${o.n}-${idx}" ${mostrar ? "" : 'style="display:none"'} data-pp-estado="${f.estado}">
        <div class="pp-t"><b>${f.k ? `Paso ${nPaso}` : "Extra"} · ${esc(FAM(d0))}</b><span class="pp-e ${f.estado}">${ESTADO[f.estado]}</span></div>
        ${f.inicio_dif_caja ? '<div class="pp-flag">◀ Aquí empieza la diferencia en CAJA</div> ' : ""}${f.inicio_dif_banco && !f.inicio_dif_caja ? '<div class="pp-flag" style="background:#1d4f86">◀ Aquí empieza la diferencia en BANCOS</div> ' : ""}
        ${f.queda_negativo ? `<div class="pp-flag neg">En su libro, ordenado por fecha, con este documento la caja queda en ${$m(f.libro_caja)}</div>` : ""}
        <div class="pp-2"><div><div class="lbl">Clave</div>${lineaDoc(f.k)}</div><div><div class="lbl">Su libro</div>${lineaDoc(f.m)}</div></div>
        ${mal.length ? `<ul class="pp-dif">${mal.map((x) => `<li class="mal">${esc(x.txt)}</li>`).join("")}</ul>` : ""}
        ${info.length ? `<ul class="pp-dif">${info.map((x) => `<li class="info">${esc(x.txt)}</li>`).join("")}</ul>` : ""}
        ${f.nota ? `<div class="pp-nota">${esc(f.nota)}</div>` : ""}
        <div class="pp-din">${din("Caja después", f.caja)}${f.bancos && (f.bancos.mueve || !f.bancos.ok) ? din("Bancos después", f.bancos) : ""}</div>
        ${(f.k && (f.k.items.length || f.k.asiento.length)) || (f.m && (f.m.items.length || f.m.asiento.length)) ? `<details class="pp-det"><summary class="ayuda" style="cursor:pointer">Ver productos y asiento lado a lado</summary>
          <div class="pp-2"><div><div class="lbl">Clave</div>${f.k ? tablaItems(f.k) + tablaAsiento(f.k) : '<span class="no">No está</span>'}</div><div><div class="lbl">Su libro</div>${f.m ? tablaItems(f.m) + tablaAsiento(f.m) : '<span class="no">No está</span>'}</div></div></details>` : ""}
      </div>`;
    }).join("");
    const pdc = R.primera_dif_caja, neg = D.negativo;
    const turnos = (D.turnos || []).map((t) => `<div class="pp-paso ${t.ok ? "ok" : "dif"}"><div class="pp-t"><b>Turno de caja del POS (apertura y cierre)</b><span class="pp-e ${t.ok ? "ok" : "dif"}">${t.ok ? "✔ Igual a la clave" : "✘ Tiene diferencias"}</span></div>
        <div class="pp-2"><div><div class="lbl">Clave</div>Base ${$m(t.clave.base)} · ${t.clave.ventas} ventas por ${$m(t.clave.total_ventas)} · ${t.clave.estado === "cerrado" ? `esperado ${$m(t.clave.esperado)}, contado ${$m(t.clave.real)}, diferencia ${$m(t.clave.diferencia)}` : "abierto"}</div>
        <div><div class="lbl">Su libro</div>${t.mio ? `Turno ${t.mio.id} · base ${$m(t.mio.base)} · ${t.mio.ventas} ventas por ${$m(t.mio.total_ventas)} · ${t.mio.estado === "cerrado" ? `esperado ${$m(t.mio.esperado)}, contado ${$m(t.mio.real)}, diferencia ${$m(t.mio.diferencia)}` : "<span class='no'>sigue abierto</span>"}` : '<span class="no">No abrió turno</span>'}</div></div>
        ${t.dif.length ? `<ul class="pp-dif">${t.dif.map((x) => `<li class="mal">${esc(x)}</li>`).join("")}</ul>` : ""}</div>`).join("");
    const tareas = (D.tareas || []).filter((x) => !/turno/i.test(x.txt)).map((x) => `<div class="pp-paso ${x.ok ? "ok" : "falta"}"><div class="pp-t"><b>${esc(x.txt)}</b><span class="pp-e ${x.ok ? "ok" : "falta"}">${x.ok ? "✔ Hecho" : "✘ Le falta"}</span></div><div class="ayuda">${esc(x.det || "")}</div></div>`).join("");
    box.innerHTML = `<div class="pp-cab">${sel}${D.hasta ? `<span class="ayuda">documentos hasta el ${esc(D.hasta)}</span>` : ""}</div>${D.aviso ? `<div class="aviso">${esc(D.aviso)}</div>` : ""}
      ${D.es_excel ? '<p class="ayuda" style="margin:2px 0">Clave de Excel: se comparan documentos, productos, valores, medios de pago y el movimiento de caja y bancos (no el asiento).</p>' : ""}
      <div class="pp-res"><span>${R.pasos} pasos en la clave</span><span class="v">✔ ${R.ok} iguales</span>${R.dif ? `<span class="a">✘ ${R.dif} con diferencias</span>` : ""}${R.falta ? `<span class="r">✘ le faltan ${R.falta}</span>` : ""}${R.sobra ? `<span class="r">✘ le sobran ${R.sobra}</span>` : ""}
        <span class="${Math.abs(R.caja_final.m - R.caja_final.k) <= 1 ? "v" : "r"}">Caja al final: clave ${$m(R.caja_final.k)} · suya ${$m(R.caja_final.m)}</span>
        <span class="${Math.abs(R.bancos_final.m - R.bancos_final.k) <= 1 ? "v" : "r"}">Bancos al final: clave ${$m(R.bancos_final.k)} · suyo ${$m(R.bancos_final.m)}</span></div>
      ${pdc != null ? `<p style="margin:4px 0"><b style="color:#a12a2a">La diferencia de caja empieza en:</b> <a href="#" data-pp-ir="pp-${o.n}-${pdc}">${esc((filas[pdc].k || filas[pdc].m).numero)} (${esc(FAM(filas[pdc].k || filas[pdc].m))})</a>. Todo lo que está antes coincide con la clave.</p>` + (R.primera_dif_banco != null && R.primera_dif_banco !== pdc ? `<p style="margin:4px 0"><b style="color:#1d4f86">La diferencia de bancos empieza en:</b> <a href="#" data-pp-ir="pp-${o.n}-${R.primera_dif_banco}">${esc((filas[R.primera_dif_banco].k || filas[R.primera_dif_banco].m).numero)} (${esc(FAM(filas[R.primera_dif_banco].k || filas[R.primera_dif_banco].m))})</a>.</p>` : "") : (R.caja_final && Math.abs(R.caja_final.m - R.caja_final.k) <= 1 ? `<p style="margin:4px 0;color:#11683f"><b>✔ Lo que entra y sale de caja coincide con la clave en todos los pasos.</b>${neg ? " El negativo de abajo es solo por las fechas." : ""}</p>` : "")}
      ${neg ? `<div class="pp-neg"><h4>¿Por qué su caja queda en negativo? Con ${esc(neg.numero)} del ${esc(neg.fecha)} queda en ${$m(neg.saldo)}</h4><ol>${neg.razones.map((x) => `<li>${esc(x)}</li>`).join("")}</ol></div>` : ""}
      <div class="acciones pp-filtro" style="margin:6px 0"><button class="btn gris peq ${FILTRO.mal ? "sel" : ""}" data-pp-f="mal">Solo lo que está mal</button><button class="btn gris peq ${FILTRO.mal ? "" : "sel"}" data-pp-f="todo">Todos los pasos</button></div>
      ${html || '<p class="ayuda">La clave no tiene documentos.</p>'}
      ${FILTRO.mal && !filas.some((f) => f.estado !== "ok") ? '<p style="color:#11683f"><b>✔ Todos los documentos son iguales a la clave.</b></p>' : ""}
      ${turnos}${tareas}
      ${D.anulados && D.anulados.length ? `<details><summary class="ayuda" style="cursor:pointer">Documentos anulados (${D.anulados.length}, no cuentan)</summary><ul class="pp-dif">${D.anulados.map((d) => `<li class="info">${esc(d.numero)} · ${esc(d.fecha)} · ${esc(d.tercero || "")} · ${$m(d.total)}</li>`).join("")}</ul></details>` : ""}
      <p class="ayuda" style="margin-top:8px">Solo lectura: aquí no se cambia nada. Para corregir use «Errores y documentos» o «Entrar a su cuenta».</p>`;
  }

  let N = 0;
  async function cargar(det, clave) {
    const box = det.querySelector(".pp-cuerpo");
    const o = { uid: det.dataset.ppUid, ej: det.dataset.ppEj, libro: det.dataset.ppLibro, n: det._ppn || (det._ppn = ++N) };
    const q = new URLSearchParams();
    if (o.uid) q.set("uid", o.uid);
    if (o.ej) q.set("ej", o.ej);
    if (o.libro) q.set("libro", o.libro);
    if (clave) q.set("clave", clave);
    box.innerHTML = '<p class="ayuda">Cargando…</p>';
    try {
      const D = await api("instructor/paso_a_paso?" + q.toString());
      det._ppD = D;
      det._ppO = o;
      pinta(box, D, o);
    } catch (e) {
      box.innerHTML = `<div class="aviso mal">${esc(e.message)}</div>`;
    }
  }
  document.addEventListener("toggle", (ev) => {
    const det = ev.target;
    if (det && det.matches && det.matches("details.pp") && det.open && !det.dataset.ppCargado) { det.dataset.ppCargado = "1"; cargar(det); }
  }, true);
  const auto = () => $$("details.pp[data-pp-auto]:not([data-pp-cargado])").forEach((det) => { det.dataset.ppCargado = "1"; cargar(det); });
  new MutationObserver(() => auto()).observe(document.body, { childList: true, subtree: true });
  document.addEventListener("change", (ev) => {
    const s = ev.target.closest && ev.target.closest("select[data-pp-clave]");
    if (!s) return;
    const det = s.closest("details.pp");
    const D = det._ppD || {};
    intenta(async () => {
      await api("instructor/paso_a_paso/ref", { body: { ctx: D.ctx, valor: s.value === D.propia ? "auto" : s.value } });
      await cargar(det, s.value);
    });
  });
  // cargar una clave paso a paso desde Excel
  document.addEventListener("change", (ev) => {
    const inp = ev.target.closest && ev.target.closest("input[data-pp-subir]");
    if (!inp || !inp.files || !inp.files[0]) return;
    const det = inp.closest("details.pp");
    const D = det._ppD || {};
    const f = inp.files[0];
    const nombre = f.name.replace(/\.xls[xm]$/i, "");
    const fd = new FormData();
    fd.append("archivo", f);
    fd.append("nombre", nombre);
    fd.append("ctx", D.ctx || "");
    intenta(async () => {
      const r = await fetch("api/instructor/paso_a_paso/excel", { method: "POST", body: fd });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || "No se pudo cargar el Excel");
      toast(`Clave cargada: ${d.pasos} pasos`);
      await cargar(det, d.id);
    });
  });
  document.addEventListener("click", (ev) => {
    const bb = ev.target.closest && ev.target.closest("[data-pp-borrar]");
    if (bb) {
      ev.preventDefault();
      const det = bb.closest("details.pp");
      if (!confirm("¿Quitar esta clave de Excel? Ya no aparecerá en la lista (puede volver a cargar el archivo).")) return;
      intenta(async () => { await api("instructor/paso_a_paso/excel/" + encodeURIComponent(bb.dataset.ppBorrar), { method: "DELETE" }); toast("Clave quitada"); await cargar(det); });
      return;
    }
    const f = ev.target.closest && ev.target.closest("[data-pp-f]");
    if (f) {
      ev.preventDefault();
      FILTRO.mal = f.dataset.ppF === "mal";
      const det = f.closest("details.pp");
      if (det && det._ppD) pinta(det.querySelector(".pp-cuerpo"), det._ppD, det._ppO);
      return;
    }
    const a = ev.target.closest && ev.target.closest("[data-pp-ir]");
    if (a) {
      ev.preventDefault();
      const el = document.getElementById(a.dataset.ppIr);
      if (el) { el.style.display = ""; el.scrollIntoView({ behavior: "smooth", block: "center" }); }
    }
  });
})();

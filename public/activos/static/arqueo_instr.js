/* ================================================================== Arqueo sorpresa del instructor (Activos I)
   Solo lo ve el instructor. Pensado para usarlo en un iPad pasando puesto por puesto:
   #/arqueo_instr            turnos de caja abiertos de cada aprendiz de la ficha
   #/arqueo_instr/t/<id>     contar el efectivo de ese turno y guardar el arqueo
   #/arqueo_instr/hechos     arqueos hechos, comparados con el cierre que luego hace el aprendiz
*/
(function () {
  if (!document.getElementById("css-arq-instr")) {
    const st = document.createElement("style");
    st.id = "css-arq-instr";
    st.textContent = `
.aqi-tabs{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:14px}
.aqi-tabs a{padding:10px 16px;border-radius:10px;background:var(--blanco,#fff);border:1px solid var(--borde,#dde3ea);text-decoration:none;color:inherit;font-weight:600}
.aqi-tabs a.act{background:var(--primario,#178a80);border-color:var(--primario,#178a80);color:#fff}
.aqi-emp{margin-bottom:12px}
.aqi-ap{display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between;padding:10px 0;border-top:1px solid var(--borde,#e5e9ee)}
.aqi-ap:first-of-type{border-top:0}
.aqi-ap .nom{font-weight:700;font-size:16px}
.aqi-turno{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.aqi-turno .btn{font-size:16px;padding:10px 18px}
.aqi-res{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin:10px 0}
.aqi-res div{background:var(--fondo,#f4f6f8);border-radius:12px;padding:14px;text-align:center}
.aqi-res b{display:block;font-size:24px;margin-top:4px}
.aqi-res .ok{background:#e3f4ea;color:#1d7a46}.aqi-res .mal{background:#fdecec;color:#b42318}.aqi-res .sob{background:#fff4e0;color:#8a5a00}
.aqi-total{font-size:30px;font-weight:800;text-align:center;margin:8px 0}
.aqi-den .dinero button{min-height:64px}
.aqi-hoja table td,.aqi-hoja table th{font-size:17px}
.aqi-hoja h1{font-size:30px}
@media (max-width:700px){.aqi-res{grid-template-columns:1fr}}
@media print{.aqi-tabs,.no-imp{display:none!important}}`;
    document.head.appendChild(st);
  }
  const tabs = (act) => `<div class="aqi-tabs no-imp">${[["", "🧾 Turnos abiertos"], ["hechos", "📋 Arqueos hechos"], ["trampas", "🎭 Trampas puestas"]]
    .map(([h, t]) => `<a href="#/arqueo_instr${h ? "/" + h : ""}" class="${h === act ? "act" : ""}">${t}</a>`).join("")}</div>`;
  const hora = (s) => (typeof horaTxt === "function" ? horaTxt(s) : (s || "").slice(11, 16));
  const MEDIO = { efectivo: "Efectivo", tarjeta_debito: "Tarjeta débito", tarjeta_credito: "Tarjeta crédito", transferencia: "Transferencia", credito: "A crédito" };
  const difTxt = (d) => Math.abs(d) < 1 ? "Cuadra" : d > 0 ? "Sobrante" : "Faltante";
  const difCls = (d) => Math.abs(d) < 1 ? "ok" : d > 0 ? "sob" : "mal";
  const difEtq = (d) => `<span class="etq ${Math.abs(d) < 1 ? "v" : d > 0 ? "a" : ""}" style="${d <= -1 ? "background:#fdecec;color:#b42318" : ""}">${difTxt(d)}${Math.abs(d) < 1 ? "" : " " + $m(Math.abs(d))}</span>`;

  RUTAS.arqueo_instr = async (p) => {
    if (!esInstr()) { location.hash = "#/"; return; }
    if (p[0] === "t") return pantallaArqueo(+p[1]);
    if (p[0] === "hechos") return arqueosHechos();
    if (p[0] === "trampas") return trampasPuestas();
    return turnosAbiertos();
  };

  // ---------------------------------------------------------------- turnos abiertos de la ficha
  async function turnosAbiertos() {
    const r = await api("instructor/arqueo_caja");
    let nT = 0;
    const html = r.empresas.map((e) => {
      const aps = e.aprendices.map((a) => {
        nT += a.turnos.length;
        const ts = a.turnos.map((t) => `<div class="aqi-turno"><span class="chip ${t.practica ? "" : "gris"}">${t.practica ? "🧪 " + esc(t.practica) : "Taller"}</span>
          <span class="ayuda">abrió ${hora(t.abierto)} · base ${$m(t.base)} · ${t.n_ventas} venta(s) por ${$m(t.total_ventas)}${t.arqueos ? ` · <b>${t.arqueos} arqueo(s) hechos</b>` : ""}</span>
          <a class="btn" href="#/arqueo_instr/t/${t.id}">🪙 Hacer arqueo</a></div>`).join("");
        return `<div class="aqi-ap"><span class="nom">${esc(a.nombre)}</span>${ts || '<span class="ayuda">Sin turno de caja abierto</span>'}</div>`;
      }).join("");
      return `<div class="tarjeta aqi-emp"><h3 style="margin:0 0 4px">${esc(e.nombre)}</h3>${aps || '<p class="ayuda">Sin aprendices.</p>'}</div>`;
    }).join("");
    marco("Arqueo sorpresa de caja", `${tabs("")}<div class="entre"><div><h1>Arqueo sorpresa de caja</h1><p class="sub">Escoja el puesto del aprendiz y cuente el dinero de su caja. El arqueo queda guardado solo para usted: el aprendiz no lo ve y no se le cambia nada. Después compare con el cierre de turno que él haga.</p></div>
      <button class="btn gris" id="aqiact">↻ Actualizar</button></div>
      <div class="acciones"><span class="chip">${nT} turno(s) abierto(s)</span></div>${html || '<div class="tarjeta ayuda">No hay empresas en esta ficha.</div>'}`);
    $("#aqiact").onclick = () => turnosAbiertos();
  }

  // ---------------------------------------------------------------- contar la caja de un turno
  async function pantallaArqueo(tid) {
    const r = await api("instructor/arqueo_caja/turno/" + tid);
    const R = r.resumen, A = { bill: {}, contar: true };
    const fila = (t, v, neg) => v ? `<div class="renglon"><span>${t}</span><span>${neg ? "− " : ""}${$m(v)}</span></div>` : "";
    marco("Arqueo sorpresa de caja", `${tabs("x")}<a class="btn gris no-imp" href="#/arqueo_instr">← Todos los puestos</a>
      <h1 style="margin:12px 0 2px">${esc(r.aprendiz)}</h1><p class="sub">${esc(r.empresa)} · ${r.practica ? "🧪 práctica «" + esc(r.practica) + "»" : "taller"} · turno del ${esc(r.turno.fecha)}, abierto a las ${hora(r.turno.abierto)}${r.turno.estado !== "abierto" ? " · <b>ya cerrado</b>" : ""}</p>
      ${r.arqueos.length ? `<div class="aviso">Ya le hizo ${r.arqueos.length} arqueo(s) a este turno: ${r.arqueos.map((a) => `${hora(a.creado)} → ${difEtq(a.diferencia)}`).join(" · ")}</div>` : ""}
      <div class="tarjeta aqi-den"><div class="entre"><h3 style="margin:0">1. Cuente el dinero de la caja</h3><button class="btn gris peq" id="aqimodo">✍️ Escribir el total</button></div>
        <div id="aqiden"><p class="ayuda">Toque cada billete o moneda las veces que lo cuente. La rayita (−) quita uno.</p>
        <div class="dinero">${DENOM.map(([k, v, t]) => `<button class="${t === "Billete" ? "billete" : "moneda"} d${v}${k === "b1000" ? " viejo" : ""}" data-k="${k}">
          <span class="val">$ ${v.toLocaleString("es-CO")}</span><span class="tipo">${t}</span><span class="cnt oculto"></span><span class="menos" data-r="${k}">−</span></button>`).join("")}</div>
        <div class="acciones"><button class="btn gris peq" id="aqilimpia">Borrar conteo</button></div></div>
        <div id="aqiman" class="oculto campo"><label>Total contado</label><input id="aqireal" inputmode="numeric" placeholder="0" style="font-size:24px;font-weight:700"></div>
        <div class="aqi-total">Contado: <span id="aqitot">$ 0</span></div></div>
      <div class="tarjeta"><div class="campo"><label>2. Observación (opcional, solo la ve usted)</label><input id="aqiobs" placeholder="Ej. tenía billetes sueltos fuera de la caja; no separó la base"></div>
        <button class="btn" id="aqiguardar" style="width:100%;justify-content:center;font-size:18px;padding:14px" ${r.turno.estado !== "abierto" ? "disabled" : ""}>Guardar arqueo y ver la diferencia</button></div>
      <div id="aqires"></div>
      <div class="tarjeta"><h3 style="margin:0 0 4px">🎭 Trampas del instructor</h3>
        <p class="ayuda" style="margin:0 0 8px">Meten un error típico en el turno de este aprendiz. Él no ve que hay trampa: le aparece un faltante o sobrante en el arqueo y el cierre, y tiene que encontrar la causa. Su caja de billetes no cambia (salvo el billete falso). Se deshacen cuando quiera.</p>
        ${r.turno.estado === "abierto" ? `<div class="campo"><label>Venta para la trampa (duplicar o pasar a tarjeta)</label><select id="trv"><option value="">La última que sirva</option>${r.ventas.slice().reverse().map((v) => `<option value="${v.id}">${esc(v.numero)} · ${esc(v.tercero || "")} · ${$m(v.total)} · ${esc(MEDIO[v.medio] || v.medio || "")}</option>`).join("")}</select></div>
        <div class="acciones">${[["duplicada", "📄📄 Venta digitada dos veces"], ["tarjeta", "💳 Efectivo registrado como tarjeta"], ["digitos", "🔢 Dígitos invertidos"], ["falso", "🚫 Billete falso"]].map(([k, t]) => `<button class="btn sec" data-trampa="${k}" style="font-size:15px;padding:10px 14px">${t}</button>`).join("")}</div>
        <p class="ayuda" style="margin:4px 0 0">Dígitos invertidos: cambia el último retiro o ingreso de efectivo (54.000 → 45.000); si no hay, la base inicial.</p>` : '<p class="ayuda">El turno ya está cerrado.</p>'}
        ${r.trampas.length ? `<div class="tabla-env" style="margin-top:8px"><table>${r.trampas.map((x) => `<tr><td>${hora(x.creado)}</td><td>${esc(x.descripcion)}</td><td class="n"><button class="btn gris peq" data-trdes="${x.id}">↩ Deshacer</button></td></tr>`).join("")}</table></div>` : ""}</div>
      <div class="tarjeta"><h3 style="margin:0 0 4px">🗄️ Caja virtual del aprendiz</h3><p class="ayuda" style="margin:0 0 8px">Es lo que el aprendiz ve en «Mi caja». Total ahora: <b>${$m(sumaDen(r.cajon))}</b>${Object.keys(r.cajon_ajustes || {}).length ? ` · <span style="color:#b42318">alterada por usted: ${Object.entries(r.cajon_ajustes).map(([k, n]) => `${n > 0 ? "+" : ""}${n} de $ ${(+k.slice(1)).toLocaleString("es-CO")}`).join(", ")}</span>` : ""}</p>
        <div class="acciones" style="margin:0">${DENOM.filter(([k]) => r.cajon[k]).map(([k, v, t]) => `<span class="chip gris">${r.cajon[k]} × ${t.toLowerCase()} de $ ${v.toLocaleString("es-CO")}</span>`).join("") || '<span class="ayuda">Vacía.</span>'}</div>
        <details style="margin-top:10px"><summary><b>🤫 Alterar la caja en secreto</b> <span class="ayuda">(para que al cerrar le aparezca un faltante o sobrante; el aprendiz no se entera)</span></summary>
          <p class="ayuda">Toque «−» para sacar o «+» para meter billetes o monedas. Luego oprima «Aplicar».</p>
          <div class="tabla-env"><table>${DENOM.map(([k, v, t]) => `<tr data-alt="${k}"><td>${t} de $ ${v.toLocaleString("es-CO")} <span class="ayuda">(hay ${r.cajon[k] || 0})</span></td>
            <td class="n" style="white-space:nowrap"><button class="btn gris" data-am="-1">−</button> <b class="altn" style="display:inline-block;min-width:44px;text-align:center">0</b> <button class="btn gris" data-am="1">+</button></td></tr>`).join("")}</table></div>
          <div class="aqi-total" id="altot" style="font-size:20px"></div>
          <div class="acciones"><button class="btn" id="altap" ${r.turno.estado !== "abierto" ? "disabled" : ""}>Aplicar en secreto</button>${Object.keys(r.cajon_ajustes || {}).length ? '<button class="btn gris" id="altdes">Deshacer mis alteraciones</button>' : ""}</div></details></div>
      <details class="tarjeta"><summary><b>Lo que dice el sistema</b> <span class="ayuda">(ábralo después de contar, para no dejarse influir)</span></summary>
        <div style="margin-top:8px">${fila("Base inicial", R ? r.turno.base : 0) || '<div class="renglon"><span>Base inicial</span><span>$ 0</span></div>'}${fila("(+) Ventas en efectivo", R.efectivo)}${fila("(+) Redondeo a favor", R.redondeo)}${fila("(+) Ingresos de efectivo", R.ingresos)}${fila("(−) Retiros de efectivo", R.retiros, 1)}${fila("(−) Devoluciones en efectivo", R.dev_efectivo, 1)}
        <div class="renglon" style="font-weight:800;border-top:2px solid var(--borde);margin-top:4px;padding-top:6px"><span>Efectivo que debe haber</span><span>${$m(R.esperado)}</span></div>
        <p class="ayuda" style="margin:10px 0 4px">${R.n_ventas} venta(s) por ${$m(R.total_ventas)}. Por medio de pago:</p>
        ${Object.entries(R.medios).filter(([, v]) => v).map(([k, v]) => `<div class="renglon"><span>${MEDIO[k] || k}</span><span>${$m(v)}</span></div>`).join("") || '<p class="ayuda">Todavía no hay ventas.</p>'}
        ${R.sin_detalle ? `<p class="ayuda">${$m(R.sin_detalle)} en efectivo se registraron sin contar billetes.</p>` : ""}</div></details>`);
    const total = () => A.contar ? sumaDen(A.bill) : nm($("#aqireal").value);
    const pinta = () => {
      $$("#aqiden .dinero button").forEach((b) => { const n = A.bill[b.dataset.k] || 0; const c = b.querySelector(".cnt"); c.textContent = "× " + n; c.classList.toggle("oculto", !n); b.classList.toggle("con", !!n); });
      $("#aqitot").textContent = $m(total());
    };
    $$("#aqiden .dinero button").forEach((b) => b.onclick = (ev) => { const k = b.dataset.k;
      if (ev.target.dataset.r) { if (A.bill[k]) A.bill[k]--; if (!A.bill[k]) delete A.bill[k]; } else A.bill[k] = (A.bill[k] || 0) + 1; pinta(); });
    $("#aqilimpia").onclick = () => { A.bill = {}; pinta(); };
    $("#aqimodo").onclick = () => { A.contar = !A.contar; $("#aqiden").classList.toggle("oculto", !A.contar); $("#aqiman").classList.toggle("oculto", A.contar);
      $("#aqimodo").textContent = A.contar ? "✍️ Escribir el total" : "🪙 Contar billetes y monedas"; pinta(); };
    $("#aqireal").oninput = pinta;
    $("#aqiguardar").onclick = () => intenta(async () => {
      if (!A.contar && $("#aqireal").value.trim() === "") throw new Error("Escriba el total contado (puede ser 0)");
      if (A.contar && !Object.keys(A.bill).length && !confirm("No contó ningún billete ni moneda. ¿Guardar el arqueo con la caja en $ 0?")) return;
      const x = await api("instructor/arqueo_caja", { body: { turno_id: tid, conteo: A.contar ? A.bill : undefined, real: A.contar ? undefined : nm($("#aqireal").value), observacion: $("#aqiobs").value } });
      $("#aqires").innerHTML = `<div class="tarjeta"><h3 style="margin:0">Resultado del arqueo</h3><div class="aqi-res"><div>Debe haber<b>${$m(x.esperado)}</b></div><div>Contado<b>${$m(x.real)}</b></div>
        <div class="${difCls(x.diferencia)}">${difTxt(x.diferencia)}<b>${$m(Math.abs(x.diferencia))}</b></div></div>
        <div class="acciones"><a class="btn" href="#/arqueo_instr">Siguiente puesto →</a><a class="btn gris" href="#/arqueo_instr/hechos">Ver todos los arqueos</a></div></div>`;
      $("#aqiguardar").disabled = true;
      $("#aqires").scrollIntoView({ behavior: "smooth", block: "center" });
      toast("Arqueo guardado");
    });
    $$("[data-trampa]").forEach((b) => b.onclick = () => intenta(async () => {
      const x = await api("instructor/trampas", { body: { turno_id: tid, tipo: b.dataset.trampa, doc_id: $("#trv").value ? +$("#trv").value : null } });
      toast("Trampa puesta: " + x.descripcion); pantallaArqueo(tid); }));
    $$("[data-trdes]").forEach((b) => b.onclick = () => intenta(async () => { await api(`instructor/trampas/${b.dataset.trdes}/deshacer`, { body: {} }); toast("Trampa deshecha"); pantallaArqueo(tid); }));
    const ALT = {};
    const pintaAlt = () => { let v = 0; $$("[data-alt]").forEach((tr) => { const n = ALT[tr.dataset.alt] || 0; tr.querySelector(".altn").textContent = (n > 0 ? "+" : "") + n; v += n * +tr.dataset.alt.slice(1); });
      $("#altot").innerHTML = v ? `Cambio: <span style="color:${v < 0 ? "#b42318" : "#8a5a00"}">${v < 0 ? "le saca" : "le mete"} ${$m(Math.abs(v))}</span>` : ""; };
    $$("[data-alt] [data-am]").forEach((b) => b.onclick = () => { const k = b.closest("tr").dataset.alt, n = (ALT[k] || 0) + +b.dataset.am;
      if (n < -(r.cajon[k] || 0)) return toast("No hay más de esos en la caja", true); ALT[k] = n; pintaAlt(); });
    $("#altap").onclick = () => intenta(async () => {
      if (!Object.values(ALT).some((n) => n)) throw new Error("Toque − o + en algún billete o moneda");
      await api("instructor/arqueo_caja/cajon", { body: { turno_id: tid, cambios: ALT } }); toast("Caja alterada en secreto"); pantallaArqueo(tid); });
    if ($("#altdes")) $("#altdes").onclick = () => intenta(async () => { await api("instructor/arqueo_caja/cajon/" + tid, { method: "DELETE" }); toast("Alteraciones deshechas"); pantallaArqueo(tid); });
    pinta();
  }

  // ---------------------------------------------------------------- trampas puestas en toda la ficha
  async function trampasPuestas() {
    const r = await api("instructor/trampas");
    marco("Trampas puestas", `${tabs("trampas")}<h1>Trampas puestas</h1><p class="sub">Solo usted las ve. Deshágalas cuando el aprendiz encuentre el error (o al final de la clase).</p>
      ${r.trampas.length ? `<div class="tabla-env"><table><tr><th>Hora</th><th>Empresa · aprendiz</th><th>Trampa</th><th>Turno</th><th></th></tr>
      ${r.trampas.map((x) => `<tr><td style="white-space:nowrap">${esc(x.creado.slice(0, 10))}<br><b>${hora(x.creado)}</b></td><td><b>${esc(x.aprendiz)}</b><br><span class="ayuda">${esc(x.empresa)}${x.practica ? " · 🧪 " + esc(x.practica) : ""}</span></td>
        <td><b>${esc(x.nombre)}</b><br><span class="ayuda">${esc(x.descripcion)}</span></td><td>${x.t_estado === "cerrado" ? `Cerrado ${difEtq(x.t_diferencia || 0)}` : `<a href="#/arqueo_instr/t/${x.turno_id}">Abierto</a>`}</td>
        <td class="n"><button class="btn gris peq" data-trdes="${x.id}">↩ Deshacer</button></td></tr>`).join("")}</table></div>` : '<div class="tarjeta ayuda">No hay trampas puestas. Se ponen en «Turnos abiertos» › «Hacer arqueo».</div>'}`);
    $$("[data-trdes]").forEach((b) => b.onclick = () => intenta(async () => { await api(`instructor/trampas/${b.dataset.trdes}/deshacer`, { body: {} }); toast("Trampa deshecha"); trampasPuestas(); }));
  }

  // ---------------------------------------------------------------- arqueos hechos vs. cierre del aprendiz
  async function arqueosHechos() {
    const r = await api("instructor/arqueo_caja/hechos");
    const A = r.arqueos;
    marco("Arqueos hechos", `${tabs("hechos")}<div class="entre"><div><h1>Arqueos hechos</h1><p class="sub">Lo que usted contó en cada puesto, y al lado lo que el aprendiz declaró al cerrar su turno. Así se ve si el faltante o sobrante que usted encontró se mantuvo, se corrigió o apareció después.</p></div>
      <div class="acciones no-imp"><button class="btn gris" onclick="window.print()">Imprimir</button><button class="btn gris" id="aqicsv">⬇ Descargar (Excel CSV)</button></div></div>
      ${A.length ? `<div class="tabla-env"><table><tr><th>Hora</th><th>Empresa · aprendiz</th><th class="n">Debía haber</th><th class="n">Usted contó</th><th>Su arqueo</th><th>Cierre del aprendiz</th><th>Observación</th><th class="no-imp"></th></tr>
      ${A.map((a) => `<tr><td style="white-space:nowrap">${esc(a.creado.slice(0, 10))}<br><b>${hora(a.creado)}</b></td><td><b>${esc(a.aprendiz)}</b><br><span class="ayuda">${esc(a.empresa)}${a.practica ? " · 🧪 " + esc(a.practica) : ""}</span></td>
        <td class="n">${$m(a.esperado)}</td><td class="n">${$m(a.real)}</td><td>${difEtq(a.diferencia)}</td>
        <td>${a.t_estado === "cerrado" ? `${difEtq(a.t_diferencia)}<br><span class="ayuda">debía ${$m(a.t_esperado)} · declaró ${$m(a.t_real)} · ${hora(a.t_cerrado)}</span>` : '<span class="ayuda">Turno todavía abierto</span>'}</td>
        <td>${esc(a.observacion || "")}</td><td class="no-imp"><button class="x" data-aqib="${a.id}" title="Borrar este arqueo">×</button></td></tr>`).join("")}</table></div>`
        : '<div class="tarjeta ayuda">Todavía no ha hecho arqueos. Vaya a «Turnos abiertos» y escoja un puesto.</div>'}`);
    $$("[data-aqib]").forEach((b) => b.onclick = () => { if (confirm("¿Borrar este arqueo?")) intenta(async () => { await api("instructor/arqueo_caja/" + b.dataset.aqib, { method: "DELETE" }); arqueosHechos(); }); });
    $("#aqicsv").onclick = () => {
      const q = (x) => `"${String(x ?? "").replace(/"/g, '""')}"`;
      const filas = [["Fecha", "Hora", "Empresa", "Aprendiz", "Practica", "Debia haber", "Contado", "Diferencia", "Cierre: debia", "Cierre: declaro", "Cierre: diferencia", "Observacion"]]
        .concat(A.map((a) => [a.creado.slice(0, 10), a.creado.slice(11, 16), a.empresa, a.aprendiz, a.practica || "", a.esperado, a.real, a.diferencia,
          a.t_estado === "cerrado" ? a.t_esperado : "", a.t_estado === "cerrado" ? a.t_real : "", a.t_estado === "cerrado" ? a.t_diferencia : "", a.observacion || ""]));
      const blob = new Blob(["﻿" + filas.map((f) => f.map(q).join(";")).join("\r\n")], { type: "text/csv;charset=utf-8" });
      const l = document.createElement("a"); l.href = URL.createObjectURL(blob); l.download = "arqueos_sorpresa.csv"; l.click();
    };
  }

})();

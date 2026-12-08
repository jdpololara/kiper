// 2026-11-27: editar cuentas bancarias (datos, cuenta PUC, saldo inicial con su asiento) y eliminarlas aunque tengan movimientos.
// Mismo archivo en Activos I y Activos II. Envuelve RUTAS.bancos.
(function () {
  if (typeof RUTAS === "undefined" || !RUTAS.bancos) return;
  const orig = RUTAS.bancos;

  RUTAS.bancos = async (p) => {
    await orig(p);
    if (!puede("contab")) return;
    // ayuda
    const ay = [...document.querySelectorAll("p.ayuda")].find((x) => /Saldos iniciales|cuenta repetida/.test(x.textContent));
    const texto = "Con <b>✏️ Editar</b> cambia el nombre, el número, el tipo, la cuenta PUC y el <b>saldo inicial</b> (su asiento contra 310505 se rehace solo). Con <b>🗑 Eliminar</b> la cuenta se borra; si tiene movimientos, el instructor puede anularlos al mismo tiempo.";
    if (ay) ay.innerHTML = texto;
    else { const c = document.querySelector(".cuadros"); if (c) c.insertAdjacentHTML("afterend", `<p class="ayuda">${texto}</p>`); }
    // botones en cada cuenta
    document.querySelectorAll('.cuadros [href^="#/bancos/"]').forEach((a) => {
      const id = +a.getAttribute("href").split("/")[2];
      const card = a.closest(".cuadro") || a;
      card.querySelectorAll("[data-beb],[data-bbb]").forEach((x) => x.closest(".acciones")?.remove());
      if (card.querySelector(".be-acc")) return;
      const div = document.createElement("div");
      div.className = "acciones be-acc"; div.style.margin = "8px 0 0";
      div.innerHTML = `<button class="btn gris peq" data-be-ed="${id}">✏️ Editar</button><button class="btn gris peq" data-be-del="${id}">🗑 Eliminar</button>`;
      card.appendChild(div);
      div.querySelectorAll("button").forEach((b) => b.addEventListener("click", (ev) => {
        ev.preventDefault(); ev.stopPropagation();
        if (b.dataset.beEd) editarCuenta(id); else eliminarCuenta(id);
      }));
    });
  };

  const irBancos = () => { if (location.hash === "#/bancos") RUTAS.bancos([]); else location.hash = "#/bancos"; };

  const opcCuentas = (cs, sel) => {
    const base = [["111005", "Bancos - moneda nacional"], ["112005", "Cuentas de ahorro - bancos"]];
    const todas = new Map(base); (cs || []).forEach((c) => todas.set(c.codigo, c.nombre));
    if (!todas.has(sel)) todas.set(sel, "");
    return [...todas].sort().map(([c, n]) => `<option value="${esc(c)}" ${c === sel ? "selected" : ""}>${esc(c)} ${esc(n)}</option>`).join("");
  };

  async function editarCuenta(id) {
    const r = await api("bancos_edit/" + id);
    const b = r.banco, mov = r.saldo_actual - r.saldo_inicial;
    modal(`<h2 style="margin-top:0">Editar cuenta bancaria</h2><div id="fbe"><div class="campos">
      <div class="campo"><label>Banco</label><input name="nombre" value="${esc(b.nombre)}"></div>
      <div class="campo"><label>Número</label><input name="numero" value="${esc(b.numero || "")}"></div>
      <div class="campo"><label>Tipo</label><select name="tipo" id="be-tipo">${["Cuenta corriente", "Cuenta de ahorros"].map((t) => `<option ${t === b.tipo ? "selected" : ""}>${t}</option>`).join("")}</select></div>
      <div class="campo"><label>Cuenta PUC</label><select name="cuenta" id="be-cta">${opcCuentas(r.cuentas, b.cuenta)}</select></div></div>
      <h3>Saldo</h3><div class="campos">
      <div class="campo"><label>Saldo inicial</label><input id="be-si" value="${Math.round(r.saldo_inicial)}" inputmode="numeric"></div>
      <div class="campo"><label>Fecha del saldo inicial</label><input type="date" id="be-fi" value="${esc(r.fecha_inicial)}"></div>
      <div class="campo"><label>…o diga cuánto debe quedar hoy</label><input id="be-obj" value="${Math.round(r.saldo_actual)}" inputmode="numeric"></div></div>
      <div class="tarjeta" style="margin:8px 0"><div class="ayuda">Movimientos registrados (sin el saldo inicial): <b>${$m(mov)}</b> en ${r.documentos.filter((d) => d.directo).length} documento(s)</div>
        <div>Saldo actual: <b>${$m(r.saldo_actual)}</b> → con el cambio queda: <b id="be-nuevo">${$m(r.saldo_actual)}</b></div></div>
      <p class="ayuda">El saldo inicial se registra en el comprobante «SALDO INICIAL» contra 310505 (aporte de los socios). Si cambia la cuenta PUC, también pasan a la nueva cuenta todos los movimientos de este banco.${r.extractos ? " Los extractos del banco no cambian: si también estaban mal, corríjalos en Extractos." : ""}</p>
      ${r.es_plantilla && r.copias ? `<label style="display:flex;gap:8px;align-items:center;margin:6px 0"><input type="checkbox" id="be-libros" style="width:auto"> Aplicar también en los ${r.copias} libro(s) de aprendices que tienen esta cuenta</label>` : ""}
      <button class="btn" id="be-g">Guardar</button></div>`);
    const si = $("#be-si"), obj = $("#be-obj"), nuevo = $("#be-nuevo");
    si.oninput = () => { const v = nm(si.value) + mov; obj.value = Math.round(v); nuevo.textContent = $m(v); };
    obj.oninput = () => { const v = nm(obj.value); si.value = Math.round(v - mov); nuevo.textContent = $m(v); };
    $("#be-tipo").onchange = (e) => { const c = $("#be-cta"); if (["111005", "112005"].includes(c.value)) c.value = e.target.value.includes("ahorro") ? "112005" : "111005"; };
    $("#be-g").onclick = () => intenta(async () => {
      const d = form("#fbe"); d.saldo_inicial = nm(si.value); d.fecha_inicial = $("#be-fi").value; d.a_libros = !!$("#be-libros")?.checked;
      const x = await api("bancos_edit/" + id, { method: "PUT", body: d });
      cerrarModal(); toast("Cuenta guardada · saldo " + $m(x.saldo_actual) + (x.libros ? ` · también en ${x.libros} libro(s)` : "")); RUTAS.bancos([id]);
    });
  }

  async function eliminarCuenta(id) {
    const r = await api("bancos_edit/" + id);
    const b = r.banco, docs = r.documentos;
    const nom = `${esc(b.nombre)} ${esc(b.numero || "")}`;
    if (!docs.length) {
      modal(`<h2 style="margin-top:0">Eliminar ${nom}</h2><p>La cuenta no tiene movimientos${r.saldo_inicial ? `, solo su saldo inicial de <b>${$m(r.saldo_inicial)}</b>, que también se quita (y se ajusta el 310505)` : ""}.</p>
        ${r.extractos ? `<p class="ayuda">También se borran ${r.extractos} extracto(s) y ${r.conciliaciones} conciliación(es) de esta cuenta.</p>` : ""}
        <button class="btn rojo" id="be-x">Eliminar la cuenta</button> <button class="btn gris" onclick="cerrarModal()">Cancelar</button>`);
      $("#be-x").onclick = () => intenta(async () => { await api("bancos_edit/" + id, { method: "DELETE" }); cerrarModal(); toast("Cuenta eliminada"); irBancos(); });
      return;
    }
    const filas = docs.map((d) => `<tr><td>${esc(d.numero)}</td><td>${esc(d.fecha)}</td><td class="n">${d.valor_banco ? $m(d.valor_banco) : ""}</td><td>${d.directo ? "" : "depende de otro documento de la lista (abono, devolución o depreciación)"}${d.otros_bancos.length ? ` también mueve ${d.otros_bancos.map(esc).join(", ")}` : ""}</td></tr>`).join("");
    modal(`<h2 style="margin-top:0">Eliminar ${nom}</h2>
      <div class="aviso">Esta cuenta tiene <b>${docs.length} documento(s)</b> activos. Para eliminarla se <b>anulan</b> todos (con sus asientos, inventario y abonos), igual que si los anulara uno por uno. Quedan en el sistema como «anulados».</div>
      <div class="tabla-env" style="max-height:260px;overflow:auto"><table><tr><th>Documento</th><th>Fecha</th><th class="n">Valor en este banco</th><th></th></tr>${filas}</table></div>
      ${r.saldo_inicial ? `<p>También se quita su saldo inicial de <b>${$m(r.saldo_inicial)}</b> (se ajusta el 310505).</p>` : ""}
      ${r.extractos ? `<p class="ayuda">Se borran ${r.extractos} extracto(s) y ${r.conciliaciones} conciliación(es) de esta cuenta.</p>` : ""}
      ${r.instructor ? `<div class="campo"><label>Para confirmar escriba BORRAR</label><input id="be-conf" autocomplete="off"></div>
        <button class="btn rojo" id="be-x">Anular los ${docs.length} documento(s) y eliminar la cuenta</button> <button class="btn gris" onclick="cerrarModal()">Cancelar</button>`
        : `<p class="aviso">Solo el instructor puede eliminar una cuenta con movimientos. Si la cuenta está repetida, anule primero sus documentos o pídale ayuda al instructor.</p>`}`);
    if ($("#be-x")) $("#be-x").onclick = () => intenta(async () => {
      if (($("#be-conf").value || "").trim().toUpperCase() !== "BORRAR") throw new Error("Escriba BORRAR para confirmar");
      const x = await api("bancos_edit/" + id + "?anular=1", { method: "DELETE" });
      cerrarModal(); toast(`Cuenta eliminada · ${x.anulados.length} documento(s) anulados`); irBancos();
    });
  }
})();

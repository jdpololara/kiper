/* Cartera de clientes: deterioro por edades, castigo, anticipos y descuento por pronto pago.
   Igual en Activos I y II. Se carga después de comercial.js. La cartera por edades y el estado de cuenta ya están en Reportes → «Para trabajar». */
"use strict";
(function () {
  const menuSinCartera = menu;
  menu = function () {
    let h = menuSinCartera();
    const sub = (r, t) => `<a href="#/${r}" data-h="${r}" class="nsub-a"><span class="nt">${t}</span></a>`;
    h = h.replace(/(<a href="#\/cobros"[^>]*>[\s\S]*?<\/a>)/, `$1${sub("cartera", "Cartera: anticipos y descuentos")}${sub("deterioro", "Deterioro de cartera")}`);
    return h;
  };
  const fechaCorte = () => ($("#cr_corte") && $("#cr_corte").value) || hoy();
  const dias = (d) => (d > 0 ? `${d} días de mora` : "Sin vencer");

  // ------------------------------------------------------------------ deterioro
  RUTAS.deterioro = async () => {
    const corte = (window._crCorte) || hoy();
    const c = await api("cartera/deterioro?corte=" + corte);
    window._crCorte = corte;
    const edita = puede("contab");
    marco("Deterioro de cartera", `<div class="entre"><div><h1>Deterioro de cartera</h1>
      <p class="sub">Cuánto de lo que los clientes nos deben probablemente no se va a cobrar. Se calcula por edades de mora.</p></div>
      <div class="acciones"><a class="btn gris" href="#/reporte/cartera_edades">Ver cartera por edades</a> <a class="btn gris" href="#/cartera">Anticipos y descuentos</a></div></div>
    <div class="aviso">La <b>mora</b> se cuenta desde el <b>vencimiento</b> de cada factura (fecha + plazo), no desde la fecha de la factura. A cada tramo se le asigna un porcentaje (la política de la empresa).
      El deterioro es un <b>gasto</b> (519910) y una cuenta que <b>resta</b> de la cartera (139905); la factura sigue existiendo hasta que se castigue.</div>
    <div class="tarjeta"><div class="campos"><div class="campo"><label>Fecha de corte</label><input type="date" id="cr_corte" value="${corte}"></div>
      <div class="campo" style="align-self:end"><button class="btn sec" id="cr_ver">Calcular</button></div></div></div>
    <div class="tabla-env"><table><tr><th>Tramo de mora</th><th class="der">Saldo de cartera</th><th class="der">Porcentaje</th><th class="der">Deterioro</th></tr>
      ${c.tramos.map((t, i) => `<tr><td>${esc(t.tramo)}</td><td class="der">${$m(t.saldo)}</td>
        <td class="der">${edita ? `<input type="number" step="0.1" min="0" max="100" class="cr_pct" data-i="${i}" value="${t.pct}" style="width:80px;text-align:right"> %` : t.pct + " %"}</td><td class="der">${$m(t.deterioro)}</td></tr>`).join("")}
      <tr class="tot"><td><b>Total</b></td><td class="der"><b>${$m(c.total_cartera)}</b></td><td></td><td class="der"><b>${$m(c.necesario)}</b></td></tr></table></div>
    ${edita ? '<div class="acciones" style="margin:8px 0"><button class="btn gris peq" id="cr_gpol">Guardar porcentajes</button></div>' : ""}
    <div class="tarjeta" style="max-width:460px"><div class="renglon"><span>Deterioro necesario</span><span>${$m(c.necesario)}</span></div>
      <div class="renglon"><span>Ya registrado (139905)</span><span>${$m(c.previo)}</span></div>
      <div class="renglon fuerte"><span>${c.ajuste >= 0 ? "Ajuste del periodo (gasto)" : "Reversión"}</span><span>${$m(Math.abs(c.ajuste))}</span></div>
      ${edita ? `<button class="btn" id="cr_reg" ${c.ajuste === 0 ? "disabled" : ""} style="margin-top:8px">${c.ajuste > 0 ? "Registrar el deterioro (519910 / 139905)" : c.ajuste < 0 ? "Registrar la reversión" : "Ya está registrado"}</button>` : ""}</div>
    <h2>Facturas con saldo</h2>
    <div class="tabla-env"><table><tr><th>Factura</th><th>Cliente</th><th>Vence</th><th>Mora</th><th class="der">Saldo</th><th class="der">%</th><th class="der">Deterioro</th><th></th></tr>
      ${c.facturas.map((f) => `<tr><td><a href="#/doc/${f.id}">${esc(f.numero)}</a></td><td>${esc(f.cliente)}</td><td>${esc(f.vence)}</td><td>${dias(f.dias)}</td>
        <td class="der">${$m(f.saldo)}</td><td class="der">${f.pct} %</td><td class="der">${$m(f.deterioro)}</td>
        <td>${edita && f.dias > 0 ? `<button class="btn gris peq cr_cast" data-id="${f.id}" data-n="${esc(f.numero)}" data-s="${f.saldo}">Castigar</button>` : ""}</td></tr>`).join("") || '<tr><td colspan="8" class="ayuda">No hay facturas a crédito con saldo a esta fecha.</td></tr>'}</table></div>
    <p class="ayuda"><b>Castigar</b> una factura es sacarla de la cartera porque se considera incobrable: se usa el deterioro que ya tenía esa factura (débito 139905) y lo que falte se lleva al gasto (519910); se acredita 130505 por todo el saldo.</p>`);
    $("#cr_ver").onclick = () => { window._crCorte = $("#cr_corte").value || hoy(); location.hash = "#/deterioro"; RUTAS.deterioro(); };
    if ($("#cr_gpol")) $("#cr_gpol").onclick = () => intenta(async () => { await api("cartera/politica", { method: "PUT", body: { pct: $$(".cr_pct").map((x) => +x.value || 0) } }); toast("Porcentajes guardados"); RUTAS.deterioro(); });
    if ($("#cr_reg")) $("#cr_reg").onclick = () => { if (confirm("¿Registrar el comprobante de deterioro por " + $m(Math.abs(c.ajuste)) + "?")) intenta(async () => { const r = await api("cartera/deterioro", { body: { corte: fechaCorte() } }); toast("Registrado " + r.numero); RUTAS.deterioro(); }); };
    $$(".cr_cast").forEach((b) => b.onclick = () => { if (confirm("¿Castigar la factura " + b.dataset.n + " por " + $m(b.dataset.s) + "? Quedará en cero.")) intenta(async () => { const r = await api("cartera/castigo", { body: { factura_id: +b.dataset.id, fecha: fechaCorte() } }); toast("Castigo registrado " + r.numero); RUTAS.deterioro(); }); });
  };

  // ------------------------------------------------------------------ anticipos y descuentos
  RUTAS.cartera = async () => {
    await recargarMaestros();
    const corte = hoy();
    const d = await api("cartera/anticipos?corte=" + corte);
    const bancos = (S.m.bancos || []);
    const optBancos = bancos.map((b) => `<option value="${b.id}">${esc(b.nombre)} ${esc(b.numero || "")}</option>`).join("");
    const optFact = (sel) => d.facturas.map((f) => `<option value="${f.id}" data-t="${f.tercero_id}" data-s="${f.saldo}">${esc(f.numero)} · ${esc(f.cliente)} · saldo ${$m(f.saldo)}</option>`).join("");
    marco("Anticipos y descuentos de clientes", `<div class="entre"><div><h1>Anticipos y descuentos de clientes</h1>
      <p class="sub">Dos casos que cambian el saldo de una cuenta por cobrar sin ser un abono normal.</p></div>
      <div class="acciones"><a class="btn gris" href="#/deterioro">Deterioro de cartera</a></div></div>
    <div class="tarjeta"><h2 style="margin-top:0">1. Recibir un anticipo de un cliente</h2>
      <p class="ayuda">El cliente paga <b>antes</b> de que le facturemos. No es un ingreso todavía: es una deuda nuestra con él (cuenta 280505 «Anticipos de clientes»).</p>
      <div class="campos"><div class="campo"><label>Cliente</label><select id="an_t">${optTerceros("cliente")}</select></div>
        <div class="campo"><label>Fecha</label><input type="date" id="an_f" value="${corte}"></div>
        <div class="campo"><label>Valor</label><input type="number" id="an_v" min="0"></div>
        <div class="campo"><label>Banco</label><select id="an_b">${optBancos}</select></div></div>
      <button class="btn" id="an_ok">Registrar el anticipo (111005 / 280505)</button></div>
    <div class="tarjeta"><h2 style="margin-top:0">Anticipos disponibles</h2>
      ${d.anticipos.length ? `<div class="tabla-env"><table><tr><th>Cliente</th><th class="der">Disponible</th></tr>${d.anticipos.map((a) => `<tr><td>${esc(a.cliente)}</td><td class="der">${$m(a.disponible)}</td></tr>`).join("")}</table></div>` : '<p class="ayuda">No hay anticipos sin aplicar.</p>'}</div>
    <div class="tarjeta"><h2 style="margin-top:0">2. Aplicar un anticipo o un descuento a una factura</h2>
      <p class="ayuda"><b>Anticipo:</b> se debita 280505 y se acredita 130505 (baja la deuda del cliente). <b>Descuento por pronto pago:</b> se debita 530535 y se acredita 130505 por lo que se le perdona (el cliente ya pagó el resto con un recibo de caja).</p>
      <div class="campos"><div class="campo"><label>Qué se aplica</label><select id="ap_tipo"><option value="anticipo">Anticipo del cliente</option><option value="descuento">Descuento por pronto pago</option></select></div>
        <div class="campo"><label>Factura</label><select id="ap_f">${optFact()}</select></div>
        <div class="campo"><label>Fecha</label><input type="date" id="ap_fe" value="${corte}"></div>
        <div class="campo"><label>Valor</label><input type="number" id="ap_v" min="0"></div></div>
      <button class="btn" id="ap_ok" ${d.facturas.length ? "" : "disabled"}>Aplicar</button></div>`);
    $("#an_ok").onclick = () => intenta(async () => {
      const r = await api("cartera/anticipo", { body: { tercero_id: +$("#an_t").value, fecha: $("#an_f").value, valor: +$("#an_v").value, medio: "banco", banco_id: +$("#an_b").value || null } });
      toast("Anticipo registrado " + r.numero); RUTAS.cartera();
    });
    $("#ap_ok").onclick = () => intenta(async () => {
      const r = await api("cartera/aplicar", { body: { tipo: $("#ap_tipo").value, factura_id: +$("#ap_f").value, fecha: $("#ap_fe").value, valor: +$("#ap_v").value } });
      toast("Aplicado " + r.numero); RUTAS.cartera();
    });
  };
})();

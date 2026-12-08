/* ================================================================== Corrección total del instructor (Activos I y II)
   - Turnos de caja: corregir el cierre, reabrir, recalcular, eliminar; editar o borrar ingresos y retiros de efectivo.
   - «Errores y documentos por aprendiz» (#/errores/<aprendiz>): todo lo del aprendiz en una sola pantalla, con la caja
     y los bancos con saldo corrido, problemas encontrados y botones para editar, anular o eliminar sin abrir documento por documento.
   - Arriba, al lado del aprendiz que se revisa, el nombre de la empresa es un selector para cambiar de empresa.
   Se carga de último en index.html. */
(function () {
  if (!document.getElementById("css-corr")) {
    const st = document.createElement("style");
    st.id = "css-corr";
    st.textContent = `
.cr{display:grid;grid-template-columns:260px minmax(0,1fr);gap:16px;align-items:start}
.cr-izq{position:sticky;top:12px;max-height:calc(100vh - 110px);overflow:auto;padding:10px}
.cr-izq input{margin-bottom:8px}
.cr-emp{margin:10px 0 4px;font-weight:700;font-size:13px}
.cr-ap{display:block;padding:6px 8px;border-radius:8px;text-decoration:none;color:inherit;font-size:14px}
.cr-ap:hover{background:var(--fondo)} .cr-ap.act{background:var(--verde-c);font-weight:700}
.cr-prob{margin:0;padding:0;list-style:none}
.cr-prob li{padding:6px 8px;border-radius:8px;margin:3px 0;display:flex;gap:8px;align-items:flex-start;font-size:14px}
.cr-prob li.mal{background:var(--rojo-c)} .cr-prob li.aviso{background:var(--ambar-c)}
.cr-prob li a{margin-left:auto;white-space:nowrap;font-size:13px}
.cr-doc{border:1px solid var(--borde,#dde3e8);border-radius:10px;padding:10px 12px;margin:8px 0;background:var(--blanco,#fff)}
.cr-doc.tiene-mal{border-color:var(--rojo);box-shadow:0 0 0 1px var(--rojo) inset}
.cr-doc.tiene-aviso{border-color:var(--ambar)}
.cr-doc.anulado{opacity:.6}
.cr-doc.resalta{animation:crres 2s}
@keyframes crres{0%{background:#fff3c4}100%{background:inherit}}
.cr-doc .cab{display:flex;flex-wrap:wrap;gap:6px 12px;align-items:center}
.cr-doc .cab b{font-size:15px}
.cr-doc .acc{margin-left:auto;display:flex;gap:6px;flex-wrap:wrap}
.cr-doc table{font-size:13px;margin-top:6px}
.cr-doc .pr{margin:6px 0 0;padding:0;list-style:none;font-size:13px}
.cr-doc .pr li{padding:2px 0}
.cr-2{display:grid;grid-template-columns:1fr;gap:6px}
.cr-2 table td:first-child{min-width:240px}
table.cr-caja tr.neg td{background:var(--rojo-c)}
table.cr-caja tr.primero td{background:#f8c9c3;font-weight:700}
table.cr-caja tr.clic{cursor:pointer}
.cr-filtros{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin:6px 0}
.cr-filtros button.sel{background:var(--verde-o);color:#fff}
.cr-sec{scroll-margin-top:70px}
.cr-empsel{width:auto;max-width:260px;font-weight:600}
.cr-turno-card{border-left:4px solid var(--ambar)}
@media (max-width:900px){.cr{grid-template-columns:1fr}.cr-izq{position:static;max-height:260px}.cr-2 table td:first-child{min-width:0}}
@media print{.cr{display:block}.cr-izq,.cr-doc .acc,.cr-filtros{display:none}}`;
    document.head.appendChild(st);
  }

  const MEDIO = { efectivo: "Efectivo", banco: "Banco", caja_menor: "Caja menor", tarjeta_debito: "Tarjeta débito", tarjeta_credito: "Tarjeta crédito", transferencia: "Transferencia", combinado: "Combinado", credito: "Crédito" };
  const q = (lid) => (lid ? `?libro=${lid}` : "");
  const confirma = (t) => confirm(t);

  // ------------------------------------------------------------------ turnos: ventanas de corrección
  async function corregirTurno(T, lid, listo) {
    const cerr = T.estado === "cerrado";
    modal(`<h2 style="margin-top:0">✏️ Corregir el turno ${T.id}</h2>
      <p class="ayuda">Turno de <b>${esc(T.cajero || "")}</b>. ${cerr ? "Al guardar, el sistema vuelve a calcular el dinero esperado con las ventas y movimientos que hoy tiene el turno y rehace el ajuste de sobrante o faltante (AC)." : "El turno sigue abierto: puede corregir la base, la fecha y las observaciones."}</p>
      <div id="fct"><div class="campos">
        <div class="campo"><label>Fecha de las ventas</label><input type="date" name="fecha" value="${esc(T.fecha)}"></div>
        <div class="campo"><label>Base inicial</label><input name="base" inputmode="numeric" value="${Math.round(T.base || 0)}"></div>
        ${cerr ? `<div class="campo"><label>Dinero real contado</label><input name="real" inputmode="numeric" value="${T.real == null ? "" : Math.round(T.real)}"></div>
        <div class="campo"><label>Si hay faltante, ¿quién responde?</label><select name="responde"><option value="cajero">El cajero (136595)</option><option value="empresa" ${T.ajuste && T.ajuste.cuenta === "519595" ? "selected" : ""}>La empresa (gasto 519595)</option></select></div>` : ""}
      </div>
      <label style="display:flex;gap:6px;align-items:center;margin:6px 0"><input type="checkbox" name="mover_ventas" checked style="width:auto"> Si cambia la fecha, cambiar también la fecha de las ventas del turno y sus asientos</label>
      <div class="campo"><label>Observaciones de apertura</label><input name="obs_apertura" value="${esc(T.obs_apertura || "")}"></div>
      ${cerr ? `<div class="campo"><label>Observaciones de cierre</label><input name="obs_cierre" value="${esc(T.obs_cierre || "")}"></div>` : ""}</div>
      ${cerr ? '<p class="ayuda">Si cambia el dinero real, el conteo por billetes que había hecho el aprendiz deja de valer (queda solo el total).</p>' : ""}
      <div class="acciones"><button class="btn" id="bctok">Guardar corrección</button><button class="btn gris" onclick="cerrarModal()">Cancelar</button></div>`);
    $("#bctok").onclick = () => intenta(async () => {
      const b = form("#fct");
      b.base = nm(b.base);
      if (cerr) { if (b.real === "") delete b.real; else b.real = nm(b.real); }
      const r = await api(`pos/turnos/${T.id}/corregir${q(lid)}`, { body: b });
      cerrarModal();
      toast(r.diferencia === undefined ? "Turno corregido" : r.diferencia === 0 || Math.abs(r.diferencia) < 1 ? "Turno corregido: la caja cuadra" : `Turno corregido: ${r.diferencia > 0 ? "sobrante" : "faltante"} de ${$m(Math.abs(r.diferencia))}`);
      listo();
    });
  }
  async function reabrirTurno(T, lid, listo) {
    if (!confirma(`¿Reabrir el turno ${T.id}?\n\nSe borra su cierre y el ajuste de sobrante/faltante (si lo tiene). El aprendiz podrá seguir vendiendo en ese turno y cerrarlo otra vez.`)) return;
    await intenta(async () => { await api(`pos/turnos/${T.id}/reabrir${q(lid)}`, { body: {} }); toast(`Turno ${T.id} reabierto`); listo(); });
  }
  async function recalcularTurno(T, lid, listo) {
    await intenta(async () => { const r = await api(`pos/turnos/${T.id}/recalcular${q(lid)}`, { body: {} }); toast(`Cierre recalculado: esperado ${$m(r.esperado)}, ${Math.abs(r.diferencia) < 1 ? "cuadra" : (r.diferencia > 0 ? "sobrante " : "faltante ") + $m(Math.abs(r.diferencia))}`); listo(); });
  }
  function eliminarTurno(T, lid, listo, alBorrar) {
    modal(`<h2 style="margin-top:0">🗑 Eliminar el turno ${T.id}</h2>
      <p>Se borra el turno, su cierre, sus ingresos y retiros de efectivo y su ajuste de sobrante/faltante. No se puede deshacer.</p>
      ${T.n_ventas ? `<label style="display:flex;gap:6px;align-items:center"><input type="checkbox" id="ctven" style="width:auto"> Eliminar también sus ${T.n_ventas} venta(s) (se devuelve el inventario y se borran sus asientos)</label>
      <p class="ayuda">Si no la marca, las ventas se quedan en los libros como ventas sueltas (sin turno).</p>` : ""}
      <div class="acciones"><button class="btn rojo" id="bctdel">Eliminar el turno</button><button class="btn gris" onclick="cerrarModal()">Cancelar</button></div>`);
    $("#bctdel").onclick = () => intenta(async () => {
      const v = $("#ctven") && $("#ctven").checked ? "1" : "0";
      const r = await api(`pos/turnos/${T.id}${q(lid)}${lid ? "&" : "?"}ventas=${v}`, { method: "DELETE" });
      cerrarModal(); toast(`Turno ${T.id} eliminado${r.ventas_borradas ? ` con ${r.ventas_borradas} venta(s)` : ""}`); (alBorrar || listo)();
    });
  }
  function editarMov(m, lid, listo, tid) {
    const nuevo = !m;
    m = m || { tipo: "ingreso", valor: "", concepto: "" };
    modal(`<h2 style="margin-top:0">${nuevo ? "Agregar ingreso o retiro de efectivo" : "Corregir movimiento de efectivo"}</h2>
      <div id="fcm" class="campos"><div class="campo"><label>Tipo</label><select name="tipo"><option value="ingreso">Ingreso (entra a la caja)</option><option value="retiro" ${m.tipo === "retiro" ? "selected" : ""}>Retiro (sale de la caja)</option></select></div>
      <div class="campo"><label>Valor</label><input name="valor" inputmode="numeric" value="${m.valor ? Math.round(m.valor) : ""}"></div>
      <div class="campo" style="grid-column:1/-1"><label>Motivo</label><input name="concepto" value="${esc(m.concepto || "")}"></div></div>
      <div class="acciones"><button class="btn" id="bcmok">Guardar</button><button class="btn gris" onclick="cerrarModal()">Cancelar</button></div>`);
    $("#bcmok").onclick = () => intenta(async () => {
      const b = form("#fcm"); b.valor = nm(b.valor);
      if (nuevo) await api(`pos/turnos/${tid}/movimiento${q(lid)}`, { body: b });
      else await api(`pos/movimientos/${m.id}${q(lid)}`, { method: "PUT", body: b });
      cerrarModal(); toast("Movimiento guardado"); listo();
    });
  }
  async function borrarMov(m, lid, listo) {
    if (!confirma(`¿Borrar el ${m.tipo} de ${$m(m.valor)} («${m.concepto || ""}»)?`)) return;
    await intenta(async () => { await api(`pos/movimientos/${m.id}${q(lid)}`, { method: "DELETE" }); toast("Movimiento borrado"); listo(); });
  }
  window.CORR = { corregirTurno, reabrirTurno, recalcularTurno, eliminarTurno, editarMov, borrarMov };

  // ------------------------------------------------------------------ rehacer una venta o compra: productos, cantidades, precios, IVA
  // ctx = { productos, terceros, bancos:[{id,nombre}], cuentas:[{codigo,nombre}], lid }
  async function rehacerDoc(id, ctx, listo) {
    const d = await api(`documentos/${id}${q(ctx.lid)}`);
    const tipoN = ctx.tipo || d.tipo;   // 2026-12-04: ctx.tipo = cambiar el documento a otro tipo (venta ↔ compra ↔ POS)
    const A2 = (window.TALLER === "activos2"), venta = !["FC", "DS"].includes(tipoN), pos = tipoN === "POS";
    const NOMT = { FV: "Factura de venta", POS: "Venta POS", FC: "Factura de compra", DS: "Documento soporte" };
    const its = Array.isArray(d.detalle) ? d.detalle : ((d.detalle && d.detalle.items) || []);
    const retPct = d.subtotal ? Math.round((d.retencion || 0) / d.subtotal * 10000) / 100 : 0;
    const optP = (sel) => `<option value="">— Producto —</option>` + ctx.productos.map((x) => `<option value="${x.id}" ${x.id == sel ? "selected" : ""}>${esc(x.nombre)}${x.stock != null ? ` (exist. ${(+x.stock).toLocaleString("es-CO")})` : ""}</option>`).join("");
    const optB = (sel) => ctx.bancos.map((b) => `<option value="${b.id}" ${b.id == sel ? "selected" : ""}>${esc(b.nombre)}</option>`).join("");
    const dl = `<datalist id="rhcuentas">${ctx.cuentas.map((c) => `<option value="${esc(c.codigo)}">${esc(c.nombre)}</option>`).join("")}</datalist>`;
    const clases = A2 ? [["mercancia", "Producto"], ["flete", "Flete del producto"], ["cuenta", "Gasto / otra cuenta"]] : [["mercancia", "Producto"], ["cuenta", "Gasto / otra cuenta"]];
    const fila = (it = {}) => {
      const cl = it.clase || (it.producto_id ? "mercancia" : (venta ? "mercancia" : "cuenta"));
      return `<tr>${venta ? "" : `<td><select data-k="clase" style="width:auto">${clases.map(([k, t]) => `<option value="${k}" ${k === cl ? "selected" : ""}>${t}</option>`).join("")}</select></td>`}
        <td><select data-k="producto_id" class="${cl === "cuenta" ? "oculto" : ""}" style="min-width:200px">${optP(it.producto_id)}</select>
            ${venta ? "" : `<span class="rh-cta ${cl === "cuenta" ? "" : "oculto"}"><input data-k="cuenta" list="rhcuentas" placeholder="Cuenta" value="${esc(it.cuenta && cl === "cuenta" ? it.cuenta : "")}" style="width:100px"> <input data-k="descripcion" placeholder="Descripción" value="${esc(it.descripcion || "")}" style="width:160px"></span>`}</td>
        <td><input data-k="cantidad" inputmode="decimal" class="n" value="${it.cantidad ?? 1}" style="width:80px"></td>
        <td><input data-k="precio" inputmode="numeric" class="n" value="${it.precio != null ? Math.round(it.precio) : ""}" style="width:120px"></td>
        ${A2 && !venta ? `<td><input data-k="descuento" inputmode="decimal" class="n" value="${it.descuento_pct || ""}" style="width:60px"></td>` : ""}
        <td><input data-k="iva" inputmode="decimal" class="n" value="${it.iva_pct ?? (it.iva_pct === 0 ? 0 : 19)}" style="width:60px"></td>
        <td class="n" data-sub></td><td><button class="x" data-quitar title="Quitar línea">×</button></td></tr>`;
    };
    const medios = pos ? [["efectivo", "Efectivo"], ["tarjeta_debito", "Tarjeta débito"], ["tarjeta_credito", "Tarjeta crédito"], ["transferencia", "Transferencia"]] : [["efectivo", "Efectivo (caja general)"], ["banco", "Banco"], ["caja_menor", "Caja menor"]];
    let medio = d.medio || (venta ? "efectivo" : "banco");
    if (pos && d.detalle && d.detalle.pagos && d.detalle.pagos.length) medio = d.detalle.pagos[0].medio;
    if (!medios.some(([k]) => k === medio)) medio = pos ? ({ banco: "transferencia" }[medio] || "efectivo") : (["transferencia", "tarjeta_debito", "tarjeta_credito"].includes(medio) ? "banco" : "efectivo");
    modal(`<h2 style="margin-top:0">${ctx.tipo ? `🔁 Pasar ${esc(d.numero)} a ${NOMT[tipoN] || tipoN}` : `🧾 Editar productos y valores de ${esc(d.numero)}`}</h2>${dl}
      ${ctx.tipo ? `<div class="aviso">Se devuelve lo que movió ${esc(d.numero)} (${A2 ? "kárdex" : "inventario"} y asiento) y queda registrado como <b>${NOMT[tipoN] || tipoN}</b> con la misma fecha, el mismo ${venta ? "cliente" : "proveedor"} y los mismos productos y valores. Revise los datos abajo antes de guardar. Toma el número que sigue en ${NOMT[tipoN] || tipoN}; en las observaciones queda «antes era ${esc(d.numero)}».</div>` : ""}
      <p class="ayuda ${ctx.tipo ? "oculto" : ""}">Cambie productos, cantidades, precios, IVA o la forma de pago. Al guardar, el sistema devuelve lo que movió el documento (${A2 ? "kárdex" : "inventario"} y asiento) y lo vuelve a registrar con estos datos, con el mismo número.${pos && d.medio === "combinado" ? " <b>Este pago era combinado:</b> quedará con un solo medio de pago." : ""}${A2 ? " Si después de este documento ya hubo otras ventas o compras de esos productos, el costo de esas no se recalcula." : ""}</p>
      <div id="frh"><div class="campos">
        <div class="campo"><label>Fecha</label><input type="date" name="fecha" value="${esc(d.fecha)}"></div>
        <div class="campo"><label>${venta ? "Cliente" : "Proveedor"}</label><select name="tercero_id">${ctx.terceros.map((t) => `<option value="${t.id}" ${t.id === d.tercero_id ? "selected" : ""}>${esc(t.nombre)}${t.doc ? " · " + esc(t.doc) : ""}</option>`).join("")}</select></div>
        <div class="campo"><label>Forma de pago</label><select name="forma" id="rhforma"><option value="contado">De contado</option><option value="credito" ${d.forma === "credito" ? "selected" : ""}>A crédito</option></select></div>
        <div class="campo" id="rhmedio_c"><label>Medio</label><select name="medio" id="rhmedio">${medios.map(([k, t]) => `<option value="${k}" ${k === medio ? "selected" : ""}>${t}</option>`).join("")}</select></div>
        <div class="campo" id="rhbanco_c"><label>Cuenta bancaria</label><select name="banco_id">${optB(d.banco_id || (d.detalle && d.detalle.pagos && d.detalle.pagos[0] && d.detalle.pagos[0].banco_id))}</select></div>
        <div class="campo"><label>Retención en la fuente %</label><input name="retencion_pct" inputmode="decimal" value="${retPct || ""}"></div>
        <div class="campo"><label>Referencia</label><input name="referencia" value="${esc(d.referencia || "")}"></div></div>
        <div class="campo"><label>Observaciones</label><input name="observaciones" value="${esc((d.observaciones || "").replace(/\s*\[(Corregido|Anulado|Productos corregidos) por [^\]]*\]/g, ""))}"></div></div>
      <div class="tabla-env" style="margin-top:10px"><table id="trh"><tr>${venta ? "" : "<th>Tipo</th>"}<th>${venta ? "Producto" : "Producto o cuenta"}</th><th class="n">Cantidad</th><th class="n">${venta ? "Precio unit." : "Valor unit."}</th>${A2 && !venta ? '<th class="n">Desc. %</th>' : ""}<th class="n">IVA %</th><th class="n">Subtotal</th><th></th></tr>${its.map(fila).join("")}</table></div>
      <div class="acciones"><button class="btn gris peq" id="brhmas">+ Agregar línea</button><span style="flex:1"></span><span id="rhsum" class="chip"></span></div>
      <div class="acciones"><button class="btn" id="brhok">Guardar y volver a registrar</button><button class="btn gris" onclick="cerrarModal()">Cancelar</button></div>`);
    const c = $("#modal .modal-caja"); if (c) c.style.maxWidth = "1100px";
    const upd = () => { const cred = $("#rhforma").value === "credito", m = $("#rhmedio").value; $("#rhmedio_c").classList.toggle("oculto", cred); $("#rhbanco_c").classList.toggle("oculto", cred || ["efectivo", "caja_menor"].includes(m)); };
    $("#rhforma").onchange = upd; $("#rhmedio").onchange = upd; upd();
    const lineas = () => $$("#trh tr").slice(1).map((tr) => { const o = {}; $$("[data-k]", tr).forEach((i) => { o[i.dataset.k] = i.value; }); return o; });
    const suma = () => {
      let sub = 0, iva = 0;
      $$("#trh tr").slice(1).forEach((tr) => {
        const g = (k) => { const i = tr.querySelector(`[data-k=${k}]`); return i ? i.value : ""; };
        const cl = g("clase") || "mercancia";
        if (!venta) { tr.querySelector("[data-k=producto_id]").classList.toggle("oculto", cl === "cuenta"); tr.querySelector(".rh-cta").classList.toggle("oculto", cl !== "cuenta"); }
        const bruto = Math.round((cl === "flete" ? 1 : nm(g("cantidad"))) * nm(g("precio"))), base = bruto - Math.round(bruto * nm(g("descuento")) / 100);
        sub += base; iva += Math.round(base * nm(g("iva")) / 100);
        tr.querySelector("[data-sub]").textContent = $m(base);
      });
      const ret = Math.round(sub * nm($("[name=retencion_pct]").value) / 100);
      $("#rhsum").innerHTML = `Subtotal ${$m(sub)} · IVA ${$m(iva)}${ret ? ` · Retención ${$m(-ret)}` : ""} · <b>Total ${$m(sub + iva)}</b> <span class="ayuda">(antes ${$m(d.total)})</span>`;
    };
    const ligar = () => {
      $$("#trh input, #trh select, [name=retencion_pct]").forEach((i) => i.oninput = i.onchange = suma);
      $$("#trh [data-k=producto_id]").forEach((s) => s.addEventListener("change", () => { const p = ctx.productos.find((x) => x.id == s.value), tr = s.closest("tr"); if (p && venta) { tr.querySelector("[data-k=precio]").value = Math.round(p.precio || 0); tr.querySelector("[data-k=iva]").value = p.iva ?? 19; } suma(); }));
      $$("#trh [data-quitar]").forEach((b) => b.onclick = () => { b.closest("tr").remove(); suma(); });
    };
    $("#brhmas").onclick = () => { $("#trh").insertAdjacentHTML("beforeend", fila()); ligar(); suma(); };
    ligar(); suma();
    $("#brhok").onclick = () => intenta(async () => {
      const b = form("#frh");
      b.tercero_id = +b.tercero_id || null; b.banco_id = +b.banco_id || null; b.retencion_pct = nm(b.retencion_pct);
      b.items = lineas().map((l) => {
        const cl = l.clase || "mercancia", o = { cantidad: nm(l.cantidad), precio: nm(l.precio), iva: nm(l.iva) };
        if (!venta) { o.clase = cl; if (A2) o.descuento = nm(l.descuento); }
        if (cl === "cuenta") { o.cuenta = l.cuenta; o.descripcion = l.descripcion; } else o.producto_id = +l.producto_id || null;
        return o;
      }).filter((o) => o.precio > 0 && (o.producto_id || o.cuenta));
      if (!b.items.length) throw new Error("Agregue al menos una línea con producto (o cuenta) y valor");
      if (ctx.tipo) {
        if (!confirm(`¿Pasar ${d.numero} a ${NOMT[tipoN] || tipoN}? Se vuelve a registrar con estos datos.`)) return;
        b.tipo = tipoN;
        const r = await api(`documentos/${d.id}/cambiar_tipo${q(ctx.lid)}`, { body: b });
        cerrarModal(); toast(`${r.antes} ahora es ${r.numero} (${r.nombre})${r.aplicados && r.aplicados.length ? " · " + r.aplicados.join(", ") : ""}`); listo(r); return;
      }
      if (!confirm(`¿Guardar ${d.numero} con estos datos? El documento se vuelve a registrar con el mismo número.`)) return;
      await api(`documentos/${d.id}/rehacer${q(ctx.lid)}`, { body: b });
      cerrarModal(); toast(`${d.numero} corregido con sus productos`); listo();
    });
  }
  window.CORR.rehacerDoc = rehacerDoc;

  // botón en la vista del documento
  const doc0 = RUTAS.doc;
  if (doc0) RUTAS.doc = async (p) => {
    await doc0(p);
    if (!puede("corregir") || !$("#bdoced")) return;
    const d = await api("documentos/" + p[0]);
    if (!["FV", "POS", "FC"].includes(d.tipo) || d.estado !== "activo") return;
    $("#bdoced").insertAdjacentHTML("beforebegin", '<button class="btn sec" id="bdocrh">🧾 Editar productos y valores</button>');
    $("#bdocrh").onclick = () => intenta(async () => {
      if (!S.m) await recargarMaestros();
      await rehacerDoc(d.id, { productos: S.m.productos, terceros: S.m.terceros, bancos: S.m.bancos.map((b) => ({ id: b.id, nombre: `${b.nombre} ${b.numero || ""}`.trim() })), cuentas: S.m.cuentas, lid: null },
        async () => { await recargarMaestros(); RUTAS.doc(p); });
    });
  };

  // ------------------------------------------------------------------ el aprendiz edita sus documentos (hasta 2 veces cada uno), 2026-11-26
  const doc1 = RUTAS.doc;
  if (doc1) RUTAS.doc = async (p) => {
    await doc1(p);
    if (puede("corregir") || !$("#bimp")) return;
    let ed;
    try { ed = await api(`documentos/${p[0]}/ediciones`); } catch (e) { return; }
    if (!ed || !ed.aprendiz || !ed.activo || $("#bdoced2")) return;
    const caja = $("#bimp").parentElement;
    if (!ed.quedan) { caja.insertAdjacentHTML("beforeend", `<span class="etq" style="margin-left:auto" id="bdoced2">Ya usó sus ${ed.max} ediciones de este documento</span>`); return; }
    const d = await api("documentos/" + p[0]);
    const prod = ["FV", "POS", "FC"].includes(d.tipo);
    caja.insertAdjacentHTML("beforeend", `<span class="ayuda" style="margin-left:auto;align-self:center">Le ${ed.quedan === 1 ? "queda 1 edición" : `quedan ${ed.quedan} ediciones`}</span>${prod ? '<button class="btn sec" id="bdocrh2">🧾 Editar productos y valores</button>' : ""}<button class="btn sec" id="bdoced2">✏️ Editar asiento y datos</button>`);
    $("#bdoced2").onclick = () => { if (ed.asiento_pendiente) { toast("Primero elabore el asiento de este documento (está pendiente)"); return; } if (!confirm(`Le ${ed.quedan === 1 ? "queda 1 edición" : `quedan ${ed.quedan} ediciones`} de ${d.numero}. ¿Editar ahora?`)) return; intenta(() => editarDoc(d, p)); };
    if ($("#bdocrh2")) $("#bdocrh2").onclick = () => intenta(async () => {
      if (!S.m) await recargarMaestros();
      await rehacerDoc(d.id, { productos: S.m.productos, terceros: S.m.terceros, bancos: S.m.bancos.map((b) => ({ id: b.id, nombre: `${b.nombre} ${b.numero || ""}`.trim() })), cuentas: S.m.cuentas, lid: null },
        async () => { await recargarMaestros(); RUTAS.doc(p); });
    });
  };

  // ------------------------------------------------------------------ Contabilidad: editar, anular y eliminar desde el libro diario y los comprobantes
  const TIPO_DE = (n) => (String(n || "").match(/^([A-Z]+)-/) || [])[1] || "";
  function botonesDoc(id, numero, anulado) {
    const t = TIPO_DE(numero);
    return `<span class="no-imp cb-acc" style="display:inline-flex;gap:4px;flex-wrap:wrap;margin-top:3px">${!anulado && ["FV", "POS", "FC"].includes(t) ? `<button class="btn sec peq" data-cbx="rh" data-id="${id}" title="Productos, cantidades, precios, IVA y forma de pago">🧾 Productos</button>` : ""}<button class="btn sec peq" data-cbx="ed" data-id="${id}" title="Cuentas, valores, fecha y tercero">✏️ Asiento</button>${anulado ? "" : `<button class="btn gris peq" data-cbx="an" data-id="${id}">Anular</button>`}<button class="btn rojo peq" data-cbx="el" data-id="${id}" title="Eliminar">🗑</button></span>`;
  }
  const cont0 = RUTAS.contabilidad;
  if (cont0) RUTAS.contabilidad = async (p) => {
    await cont0(p);
    const corr = puede("corregir");  // 2026-11-26: la lista de comprobantes la ven todos; los botones de corregir solo el instructor
    const tab = p[0] || "diario";
    if (corr && tab === "diario") {
      $$('#vista table a[href^="#/doc/"]').forEach((a) => { if (!a.parentElement.querySelector(".cb-acc")) a.insertAdjacentHTML("afterend", "<br>" + botonesDoc(+a.getAttribute("href").split("/").pop(), a.textContent, false)); });
      const v = $("#vista .tabla-env");
      if (v && !$("#cbav")) v.insertAdjacentHTML("beforebegin", '<p class="ayuda no-imp" id="cbav">Como instructor puede corregir cada documento desde aquí: <b>🧾 Productos</b> (ventas y compras: productos, cantidades, precios, IVA, forma de pago), <b>✏️ Asiento</b> (cuentas y valores), <b>Anular</b> o <b>🗑 Eliminar</b>. El libro diario solo muestra documentos activos.</p>');
    }
    if (tab === "comprobante") {
      const L = await api("documentos?tipo=CC,NB,AC");
      const caja = $("#vista");
      if (!caja) return;
      caja.insertAdjacentHTML("beforeend", `<div class="tarjeta" id="cblist"><h3 style="margin-top:0">Comprobantes registrados</h3>${L.length ? `<div class="tabla-env"><table><tr><th>Fecha</th><th>Número</th><th>Referencia / observaciones</th><th class="n">Valor</th><th>Estado</th><th></th></tr>
        ${L.map((d) => `<tr><td>${esc(d.fecha)}</td><td><a href="#/doc/${d.id}"><b>${esc(d.numero)}</b></a></td><td class="ayuda">${esc([d.referencia, d.observaciones].filter(Boolean).join(" · ").slice(0, 140))}</td><td class="n">${$m(d.total)}</td><td>${d.estado === "activo" ? '<span class="etq v">Activo</span>' : '<span class="etq r">Anulado</span>'}</td><td class="n" style="white-space:nowrap">${corr ? botonesDoc(d.id, d.numero, d.estado !== "activo") : `<a class="btn sec peq" href="#/doc/${d.id}">Ver</a>`}</td></tr>`).join("")}</table></div>` : '<p class="ayuda">Todavía no hay comprobantes.</p>'}</div>`);
    }
  };
  document.addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-cbx]");
    if (!b) return;
    ev.preventDefault();
    const id = +b.dataset.id, h = location.hash.replace(/^#\/?/, "").split("/"), volver = () => RUTAS.contabilidad(h.slice(1));
    intenta(async () => {
      if (!S.m) await recargarMaestros();
      const r = await api("documentos/" + id);
      const k = b.dataset.cbx;
      if (k === "ed") return editarAsiento(docParaEditor(r), ctxMaestros(), async () => { await recargarMaestros(); volver(); });
      if (k === "rh") return rehacerDoc(id, ctxMaestros(), async () => { await recargarMaestros(); volver(); });
      if (k === "an") { if (confirm(`¿Anular ${r.numero}? Su asiento deja de contar en los libros.`)) { await api(`documentos/${id}/anular`, { body: {} }); toast(`${r.numero} anulado`); volver(); } return; }
      if (k === "el") { if (confirm(`¿Eliminar del todo ${r.numero}? Se borra con su asiento${r.estado === "activo" ? " y se reversa lo que movió (inventario, saldos)" : ""}. No se puede deshacer.`)) { await api(`documentos/${id}`, { method: "DELETE" }); toast(`${r.numero} eliminado`); volver(); } }
    });
  });

  // ------------------------------------------------------------------ informe del turno (POS): tarjeta de corrección del instructor
  if (typeof posTurnoVer === "function") {
    const ptv0 = posTurnoVer;
    posTurnoVer = async function (id) {
      await ptv0(id);
      if (!puede("corregir")) return;
      const T = await api("pos/turnos/" + id), R = T.resumen || {};
      const listo = () => posTurnoVer(id);
      const movs = R.movimientos || [];
      const el = $(".contenido .entre.no-imp") || $(".contenido .entre");
      if (!el) return;
      el.insertAdjacentHTML("afterend", `<div class="tarjeta no-imp cr-turno-card"><div class="entre"><b>✏️ Corrección del instructor</b>
        <div class="acciones" style="margin:0"><button class="btn sec peq" id="ctcor">Corregir ${T.estado === "cerrado" ? "cierre" : "turno"}</button>
        ${T.estado === "cerrado" ? '<button class="btn sec peq" id="ctrec">🔄 Recalcular cierre</button><button class="btn sec peq" id="ctrea">↩ Reabrir turno</button>' : ""}
        <button class="btn sec peq" id="ctmov">+ Ingreso o retiro</button><button class="btn rojo peq" id="ctdel">🗑 Eliminar turno</button></div></div>
        ${movs.length ? `<div class="tabla-env"><table><tr><th>Hora</th><th>Tipo</th><th>Motivo</th><th class="n">Valor</th><th></th></tr>${movs.map((x, i) => `<tr><td>${horaTxt(x.creado)}</td><td>${x.tipo === "ingreso" ? "Ingreso" : "Retiro"}</td><td>${esc(x.concepto)}</td><td class="n">${$m(x.tipo === "ingreso" ? x.valor : -x.valor)}</td>
          <td class="n"><button class="btn gris peq" data-ctme="${i}">✏️</button> <button class="btn rojo peq" data-ctmb="${i}">🗑</button></td></tr>`).join("")}</table></div>` : '<p class="ayuda" style="margin:6px 0 0">Este turno no tiene ingresos ni retiros de efectivo.</p>'}
        <p class="ayuda" style="margin:6px 0 0">Para corregir una venta del turno, tóquela abajo y use Editar, Anular o Eliminar: el cierre se vuelve a calcular solo.</p></div>`);
      const Tc = Object.assign({}, T, { ajuste: R.ajuste });
      $("#ctcor").onclick = () => corregirTurno(Tc, null, listo);
      if ($("#ctrec")) $("#ctrec").onclick = () => recalcularTurno(T, null, listo);
      if ($("#ctrea")) $("#ctrea").onclick = () => reabrirTurno(T, null, listo);
      $("#ctmov").onclick = () => editarMov(null, null, listo, T.id);
      $("#ctdel").onclick = () => eliminarTurno(Object.assign({}, T, { n_ventas: (R.ventas || []).length }), null, listo, () => { location.hash = "#/pos/turnos"; });
      $$("[data-ctme]").forEach((b) => b.onclick = () => editarMov(movs[+b.dataset.ctme], null, listo));
      $$("[data-ctmb]").forEach((b) => b.onclick = () => borrarMov(movs[+b.dataset.ctmb], null, listo));
    };
  }

  // ------------------------------------------------------------------ pantalla de errores y documentos por aprendiz
  let EMPS = null, FIL = "", VISTA = { tipo: "todos", buscar: "" };
  let EMPS_K = null;
  // la lista depende de la ficha: se vuelve a pedir cada vez que cambia la ficha
  const fichaK = () => String((S.estado && S.estado.ficha && S.estado.ficha.id) || "");
  async function empresas(forzar) { const k = fichaK(); if (!EMPS || forzar || EMPS_K !== k) { EMPS = await api("instructor/empresas_lista"); EMPS_K = k; } return EMPS; }

  function listaIzq(uid) {
    const f = FIL.trim().toLowerCase();
    return EMPS.map((e) => {
      const aps = e.aprendices.filter((a) => !f || a.nombre.toLowerCase().includes(f) || e.nombre.toLowerCase().includes(f));
      if (!aps.length && f) return "";
      return `<div class="cr-emp">${esc(e.nombre)}</div>${aps.map((a) => `<a class="cr-ap ${a.id === uid ? "act" : ""}" href="#/errores/${a.id}">${esc(a.nombre)}</a>`).join("") || '<p class="ayuda" style="margin:2px 8px">Sin aprendices.</p>'}`;
    }).join("") || '<p class="ayuda">No hay empresas.</p>';
  }

  const filaAsiento = (l) => `<tr><td>${esc(l.cuenta)} <span class="ayuda">${esc(l.cuenta_nombre || "")}</span>${l.banco ? ` <span class="etq">${esc(l.banco)}</span>` : ""}</td><td>${esc(l.concepto || "")}</td><td class="n">${l.debito ? $m(l.debito) : ""}</td><td class="n">${l.credito ? $m(l.credito) : ""}</td></tr>`;
  function tarjetaDoc(d) {
    const mal = d.problemas.some((p) => p.nivel === "mal"), av = d.problemas.length && !mal;
    const td = d.asiento.reduce((s, l) => s + (l.debito || 0), 0), tc = d.asiento.reduce((s, l) => s + (l.credito || 0), 0);
    const pagos = d.pagos && d.pagos.length > 1 ? " · " + d.pagos.map((p) => `${MEDIO[p.medio] || p.medio} ${$m(p.valor)}`).join(" + ") : "";
    return `<div class="cr-doc ${mal ? "tiene-mal" : av ? "tiene-aviso" : ""} ${d.estado !== "activo" ? "anulado" : ""}" id="crd-${d.id}">
      <div class="cab"><b>${esc(d.numero)}</b><span class="ayuda">${esc(d.nombre_tipo)}</span><span>${esc(d.fecha)}</span>${d.tercero ? `<span>${esc(d.tercero)}</span>` : ""}
        <span>${d.forma === "credito" ? "A crédito" : esc(MEDIO[d.medio] || d.medio || "")}${d.banco ? " · " + esc(d.banco) : ""}${pagos}</span><b>${$m(d.total)}</b>
        ${d.estado !== "activo" ? '<span class="etq r">Anulado</span>' : ""}${d.pendiente ? '<span class="etq a">Asiento pendiente</span>' : ""}${d.turno_id ? `<span class="etq">Turno ${d.turno_id}</span>` : ""}
        <span class="acc">${d.estado === "activo" && ["FV", "POS", "FC"].includes(d.tipo) ? `<button class="btn sec peq" data-crx="rh" data-id="${d.id}">🧾 Productos y valores</button>` : ""}<button class="btn sec peq" data-crx="ed" data-id="${d.id}">✏️ Asiento</button>${d.estado === "activo" ? `<button class="btn gris peq" data-crx="an" data-id="${d.id}">Anular</button>` : ""}<button class="btn rojo peq" data-crx="el" data-id="${d.id}">🗑 Eliminar</button></span></div>
      ${d.problemas.length ? `<ul class="pr">${d.problemas.map((p) => `<li>${p.nivel === "mal" ? "❌" : "⚠️"} ${esc(p.texto)}</li>`).join("")}</ul>` : ""}
      <div class="cr-2">${d.items.length ? `<div class="tabla-env"><table><tr><th>Producto / concepto</th><th class="n">Cant.</th><th class="n">Valor unit.</th><th class="n">Subtotal</th></tr>${d.items.map((i) => `<tr><td>${esc(i.producto)}</td><td class="n">${(+i.cantidad || 0).toLocaleString("es-CO")}</td><td class="n">${$m(i.precio)}</td><td class="n">${$m(i.subtotal)}</td></tr>`).join("")}</table></div>` : `<div class="ayuda">${esc(d.referencia || "")}${d.observaciones ? (d.referencia ? " · " : "") + esc(d.observaciones) : ""}${d.usuario ? `<br>Registró: ${esc(d.usuario)}` : ""}</div>`}
        <div class="tabla-env"><table><tr><th>Cuenta</th><th>Detalle</th><th class="n">Débito</th><th class="n">Crédito</th></tr>
          ${d.asiento.length ? d.asiento.map(filaAsiento).join("") + `<tr class="total"><td colspan="2">Sumas ${Math.round(td) === Math.round(tc) ? "✔" : "❌ no cuadra"}</td><td class="n">${$m(td)}</td><td class="n">${$m(tc)}</td></tr>`
            : d.pendiente ? `<tr><td colspan="4" class="ayuda">El aprendiz aún no elabora el asiento. El sistema lo tiene así:</td></tr>${d.asiento_clave.map(filaAsiento).join("")}` : '<tr><td colspan="4" class="ayuda">Sin asiento</td></tr>'}</table></div></div>
      ${d.items.length && (d.observaciones || d.usuario) ? `<div class="ayuda" style="margin-top:4px">${d.observaciones ? esc(d.observaciones) : ""}${d.usuario ? `${d.observaciones ? " · " : ""}Registró: ${esc(d.usuario)}` : ""}</div>` : ""}</div>`;
  }

  function tablaCorrido(c, id) {
    const neg = c.primero_negativo;
    return `<details class="tarjeta cr-sec" id="${id}" ${neg ? "open" : ""}><summary><b>${esc(c.nombre)}</b> · saldo final <b style="color:${c.saldo < -0.5 ? "var(--rojo)" : "inherit"}">${$m(c.saldo)}</b>${neg ? ` <span class="etq r">llegó a ${$m(c.minimo)}</span>` : ' <span class="etq v">nunca queda en negativo</span>'} <span class="ayuda">(${c.lineas.length} movimientos)</span></summary>
      ${neg ? '<p class="ayuda">La fila más oscura es el documento con el que el saldo queda por primera vez en negativo. Revise ese documento y los anteriores: casi siempre falta un saldo inicial o un ingreso, una salida quedó repetida o se escogió «efectivo» cuando era banco.</p>' : ""}
      <div class="tabla-env"><table class="cr-caja"><tr><th>Fecha</th><th>Documento</th><th>Tercero / detalle</th><th class="n">Entra</th><th class="n">Sale</th><th class="n">Saldo</th></tr>
      ${c.lineas.map((l) => `<tr class="clic ${l.id === neg ? "primero" : l.saldo < -0.5 ? "neg" : ""}" data-irdoc="${l.documento_id}"><td>${esc(l.fecha)}</td><td><b>${esc(l.numero)}</b></td><td>${esc(l.tercero || l.concepto || "")}</td><td class="n">${l.debito ? $m(l.debito) : ""}</td><td class="n">${l.credito ? $m(l.credito) : ""}</td><td class="n">${$m(l.saldo)}</td></tr>`).join("")}</table></div></details>`;
  }

  function tablaTurnos(D) {
    if (!D.turnos.length) return "";
    return `<details class="tarjeta cr-sec" id="cr-turnos" ${D.turnos.some((t) => (t.estado === "cerrado" && Math.abs(t.diferencia || 0) >= 1) || t.desactualizado != null) ? "open" : ""}><summary><b>Turnos de caja (POS)</b> <span class="ayuda">(${D.turnos.length})</span></summary>
      <div class="tabla-env"><table><tr><th>N.°</th><th>Cajero</th><th>Fecha</th><th class="n">Ventas</th><th class="n">Base</th><th class="n">Esperado</th><th class="n">Real</th><th class="n">Diferencia</th><th>Estado</th><th></th></tr>
      ${D.turnos.map((t, i) => `<tr><td><b>${t.id}</b></td><td>${esc(t.cajero || "")}</td><td>${esc(t.fecha)}</td><td class="n">${$m(t.total_ventas)} <small class="ayuda">(${t.n_ventas})</small></td><td class="n">${$m(t.base)}</td><td class="n">${t.esperado != null ? $m(t.esperado) : ""}${t.desactualizado != null ? `<br><small style="color:var(--rojo)">hoy daría ${$m(t.desactualizado)}</small>` : ""}</td>
        <td class="n">${t.real != null ? $m(t.real) : ""}</td><td class="n">${t.estado === "cerrado" ? (Math.abs(t.diferencia || 0) < 1 ? '<span style="color:var(--verde-o)">✔ cuadra</span>' : `<b style="color:var(--rojo)">${t.diferencia > 0 ? "+" : ""}${$m(t.diferencia)}</b>`) : ""}</td>
        <td>${t.estado === "abierto" ? '<span class="etq v">Abierto</span>' : '<span class="etq">Cerrado</span>'}${t.ajuste ? ` <a href="#" data-irdoc="${t.ajuste.id}">${esc(t.ajuste.numero)}</a>` : ""}</td>
        <td class="n" style="white-space:nowrap"><button class="btn sec peq" data-crt="cor" data-i="${i}">✏️ Corregir</button>${t.estado === "cerrado" ? ` <button class="btn gris peq" data-crt="rec" data-i="${i}" title="Volver a calcular el cierre con lo que hoy tiene el turno">🔄</button> <button class="btn gris peq" data-crt="rea" data-i="${i}">↩ Reabrir</button>` : ""} <button class="btn gris peq" data-crt="mov" data-i="${i}">+ Ingreso/retiro</button> <button class="btn rojo peq" data-crt="del" data-i="${i}">🗑</button></td></tr>
        ${t.movimientos.map((m, j) => `<tr><td></td><td colspan="5" class="ayuda">${m.tipo === "ingreso" ? "Ingreso" : "Retiro"} de efectivo: ${esc(m.concepto || "")}</td><td class="n">${$m(m.tipo === "ingreso" ? m.valor : -m.valor)}</td><td colspan="3" class="n"><button class="btn gris peq" data-crm="ed" data-i="${i}" data-j="${j}">✏️</button> <button class="btn rojo peq" data-crm="del" data-i="${i}" data-j="${j}">🗑</button></td></tr>`).join("")}`).join("")}</table></div></details>`;
  }

  function filtrarDocs(D) {
    const b = VISTA.buscar.trim().toLowerCase();
    return D.documentos.filter((d) => {
      if (VISTA.tipo === "problemas" && !d.problemas.length) return false;
      if (VISTA.tipo === "caja" && !d.asiento.some((l) => String(l.cuenta).startsWith("1105"))) return false;
      if (VISTA.tipo === "bancos" && !d.asiento.some((l) => /^11(10|20)/.test(l.cuenta))) return false;
      if (VISTA.tipo === "anulados" && d.estado === "activo") return false;
      if (VISTA.tipo.startsWith("t:") && d.tipo !== VISTA.tipo.slice(2)) return false;
      if (b && !`${d.numero} ${d.tercero || ""} ${d.nombre_tipo} ${d.observaciones || ""} ${d.referencia || ""} ${Math.round(d.total)}`.toLowerCase().includes(b)) return false;
      return true;
    });
  }

  let D = null, UID = null, VER = null;
  async function cargar(uid, ver) {
    D = await api(`instructor/errores/${uid}${ver ? "?ver=" + ver : ""}`);
    UID = uid; VER = D.libro;
  }

  function pintarDocs() {
    const L = filtrarDocs(D);
    $("#crdocs").innerHTML = L.length ? L.map(tarjetaDoc).join("") : '<div class="aviso">No hay documentos con este filtro.</div>';
    $("#crn").textContent = `${L.length} de ${D.documentos.length}`;
  }

  RUTAS.errores = async (p) => {
    if (!esInstr()) { location.hash = "#/"; return; }
    await empresas();
    const uid = p[0] ? +p[0] : null, ver = p[1] ? +p[1] : null;
    let der = "";
    if (!uid) {
      der = `<div class="tarjeta"><h2 style="margin-top:0">Errores y documentos por aprendiz</h2><p>Escoja un aprendiz a la izquierda. Verá en una sola pantalla:</p>
        <ul><li>los <b>problemas</b> que encontró el sistema (caja o bancos en negativo, asientos que no cuadran, documentos repetidos, inventario negativo, turnos con faltante…),</li>
        <li>el <b>movimiento de la caja y de cada banco con su saldo</b> documento por documento, marcando dónde queda en negativo,</li>
        <li>los <b>turnos de caja</b> con su cierre, y</li><li><b>todos sus documentos</b> abiertos, con sus productos y su asiento.</li></ul>
        <p>Desde ahí mismo puede <b>editar, anular o eliminar</b> cualquier documento y corregir, reabrir o eliminar cierres de caja, sin entrar a la cuenta del aprendiz.</p></div>`;
    } else {
      await cargar(uid, ver);
      const todos = EMPS.flatMap((e) => e.aprendices.map((a) => ({ id: a.id, nombre: a.nombre })));
      const i = todos.findIndex((x) => x.id === uid), ant = todos[i - 1], sig = todos[i + 1];
      if (!D.libro) der = `<div class="aviso">${esc(D.aprendiz.nombre)} todavía no ha entrado a sus libros: no hay nada que revisar.</div>`;
      else {
        const malC = (D.clave || []).filter((x) => x.publicado !== false).reduce((s, x) => s + (x.mal || []).length + (x.extras || []).filter((e) => !e.ok).length, 0);
        const malU = (D.clave || []).filter((x) => x.publicado === false).reduce((s, x) => s + (x.mal || []).length, 0);
        const mal = D.problemas.filter((x) => x.nivel === "mal").length + malC, av = D.problemas.length - (mal - malC) + malU;
        const tipos = [...new Set(D.documentos.map((d) => d.tipo))].sort();
        der = `<div class="entre"><div><h2 style="margin:0">${esc(D.aprendiz.nombre)}</h2><p class="sub" style="margin:0">${esc(D.empresa.nombre)} · ${D.documentos.length} documentos · ${mal ? `<b style="color:var(--rojo)">${mal} error(es)</b>` : malU ? "" : "sin errores graves"}${malU ? `${mal ? " · " : ""}<b style="color:#a86b00">${malU} contra la clave de ejercicios sin publicar</b>` : ""}${av - malU ? ` · ${av - malU} aviso(s)` : ""}</p></div>
          <div class="acciones" style="margin:0">${ant ? `<a class="btn sec peq" href="#/errores/${ant.id}">← ${esc(ant.nombre)}</a>` : ""}${sig ? `<a class="btn sec peq" href="#/errores/${sig.id}">${esc(sig.nombre)} →</a>` : ""}
            <button class="btn gris peq" onclick="window.print()">Imprimir</button><button class="btn peq" data-como="${uid}">Entrar a su cuenta</button></div></div>
          ${D.libros.length > 1 ? `<div class="cr-filtros"><b>Libro:</b>${D.libros.map((l) => `<a class="btn ${l.id === D.libro ? "" : "sec"} peq" href="#/errores/${uid}/${l.id}">${esc(l.nombre)} <small>(${l.docs})</small></a>`).join("")}</div>` : ""}
          ${typeof cajaFaltaErrores === "function" ? cajaFaltaErrores(D.clave) : ""}<!-- v-pendientes -->${typeof pasoSlot === "function" ? pasoSlot({ uid, libro: D.libro, abierto: true }) : ""}
          <div class="tarjeta"><h3 style="margin-top:0">Problemas encontrados</h3>${D.problemas.length ? `<ul class="cr-prob">${D.problemas.map((x, k) => `<li class="${x.nivel}"><span>${x.nivel === "mal" ? "❌" : "⚠️"}</span><span>${esc(x.texto)}</span>${x.doc ? `<a href="#" data-irdoc="${x.doc}">ver documento</a>` : x.seccion === "turnos" ? '<a href="#" data-irsec="cr-turnos">ver turnos</a>' : x.seccion === "contrarios" ? '<a href="#" data-irsec="cr-contr">ver cuentas</a>' : ""}</li>`).join("")}</ul>`
            : '<p style="margin:0">✔ No se encontraron problemas automáticos. Igual revise los documentos contra la clave.</p>'}
            <p class="ayuda" style="margin:8px 0 0">Sumas de todo el libro: débitos ${$m(D.sumas.debitos)} · créditos ${$m(D.sumas.creditos)} ${Math.round(D.sumas.debitos) === Math.round(D.sumas.creditos) ? "✔" : "❌"}</p></div>
          ${D.cajas.map((c, k) => tablaCorrido(c, "cr-caja" + k)).join("") || '<div class="tarjeta ayuda">No hay movimientos de caja.</div>'}
          ${D.bancos.map((c, k) => c.lineas.length ? tablaCorrido(c, "cr-banco" + k) : "").join("")}
          ${D.inventario.length ? `<div class="tarjeta"><b>Inventario negativo</b><div class="tabla-env"><table><tr><th>Producto</th><th class="n">Existencias</th></tr>${D.inventario.map((x) => `<tr><td>${esc(x.nombre)}</td><td class="n" style="color:var(--rojo)">${x.stock}</td></tr>`).join("")}</table></div></div>` : ""}
          ${D.contrarios.length ? `<details class="tarjeta cr-sec" id="cr-contr"><summary><b>Cuentas con saldo contrario a su naturaleza</b> (${D.contrarios.length})</summary><div class="tabla-env"><table><tr><th>Cuenta</th><th class="n">Saldo</th></tr>${D.contrarios.map((x) => `<tr><td>${esc(x.cuenta)} ${esc(x.nombre)}</td><td class="n">${x.saldo < 0 ? "Crédito " : "Débito "}${$m(Math.abs(x.saldo))}</td></tr>`).join("")}</table></div></details>` : ""}
          ${tablaTurnos(D)}
          <div class="tarjeta cr-sec" id="cr-docs"><div class="entre"><h3 style="margin:0">Todos los documentos <span class="ayuda" id="crn"></span></h3><input id="crbus" placeholder="Buscar número, tercero, valor…" value="${esc(VISTA.buscar)}" style="max-width:260px"></div>
            <div class="cr-filtros">${[["todos", "Todos"], ["problemas", "Con problemas"], ["caja", "Mueven caja"], ["bancos", "Mueven bancos"], ["anulados", "Anulados"]].map(([k, t]) => `<button class="btn gris peq ${VISTA.tipo === k ? "sel" : ""}" data-crf="${k}">${t}</button>`).join("")}
              <select id="crtipo" style="width:auto"><option value="">Por tipo…</option>${tipos.map((t) => `<option value="t:${t}" ${VISTA.tipo === "t:" + t ? "selected" : ""}>${esc(t)}</option>`).join("")}</select></div>
            <div id="crdocs"></div></div>`;
      }
    }
    marco("Errores y documentos por aprendiz", `<div class="cr"><div class="tarjeta cr-izq"><input id="crbusap" placeholder="Buscar aprendiz o empresa…" value="${esc(FIL)}"><div id="crlista">${listaIzq(uid)}</div></div><div class="cr-der">${der}</div></div>`);
    $$(".barra .chip, .barra .cr-empsel, #sellibro").forEach((x) => x.remove());
    $("#crbusap").oninput = (ev) => { FIL = ev.target.value; $("#crlista").innerHTML = listaIzq(uid); };
    const act = $(".cr-ap.act"); if (act) act.scrollIntoView({ block: "nearest" });
    if (!uid || !D || !D.libro) return;
    pintarDocs();
    $("#crbus").oninput = (ev) => { VISTA.buscar = ev.target.value; pintarDocs(); };
    $$("[data-crf]").forEach((b) => b.onclick = () => { VISTA.tipo = b.dataset.crf; $$("[data-crf]").forEach((x) => x.classList.toggle("sel", x === b)); $("#crtipo").value = ""; pintarDocs(); });
    $("#crtipo").onchange = (ev) => { VISTA.tipo = ev.target.value || "todos"; $$("[data-crf]").forEach((x) => x.classList.toggle("sel", x.dataset.crf === VISTA.tipo)); pintarDocs(); };
  };

  async function recargar(irA) {
    const y = window.scrollY;
    await RUTAS.errores([String(UID), String(VER)]);
    window.scrollTo(0, y);
    if (irA) irDoc(irA);
  }
  window.CORR.ctxErrores = () => (D ? { productos: D.productos, terceros: D.terceros, bancos: D.lista_bancos, cuentas: D.cuentas, lid: VER, recargar } : null);
  function irDoc(id) {
    let el = $("#crd-" + id);
    if (!el && D) { VISTA.tipo = "todos"; VISTA.buscar = ""; if ($("#crbus")) $("#crbus").value = ""; $$("[data-crf]").forEach((x) => x.classList.toggle("sel", x.dataset.crf === "todos")); pintarDocs(); el = $("#crd-" + id); }
    if (el) { el.scrollIntoView({ behavior: "smooth", block: "center" }); el.classList.remove("resalta"); void el.offsetWidth; el.classList.add("resalta"); }
  }

  function editarAsiento(d, X, listo) {  // X = { cuentas, terceros, bancos, lid, quien }
    const dl = `<datalist id="crcuentas">${X.cuentas.map((c) => `<option value="${esc(c.codigo)}">${esc(c.nombre)}</option>`).join("")}</datalist>`;
    const optB = (sel) => `<option value="">—</option>` + X.bancos.map((b) => `<option value="${b.id}" ${b.id == sel ? "selected" : ""}>${esc(b.nombre)}</option>`).join("");
    const fila = (a = {}) => `<tr><td><input data-k="cuenta" list="crcuentas" value="${esc(a.cuenta || "")}" style="width:110px" placeholder="Código"></td><td class="ayuda" data-nom>${esc(a.cuenta_nombre || "")}</td>
      <td><input data-k="concepto" value="${esc(a.concepto || "")}"></td><td><select data-k="banco_id" style="width:auto;max-width:150px">${optB(a.banco_id)}</select></td>
      <td><input data-k="debito" inputmode="numeric" class="n" value="${a.debito ? Math.round(a.debito) : ""}" style="width:110px"></td>
      <td><input data-k="credito" inputmode="numeric" class="n" value="${a.credito ? Math.round(a.credito) : ""}" style="width:110px"></td>
      <td><button class="x" data-quitar title="Quitar línea">×</button><input type="hidden" data-k="tercero_id" value="${a.tercero_id || ""}"><input type="hidden" data-k="ext_ref" value="${esc(a.ext_ref || "")}"></td></tr>`;
    const lin = d.asiento.length ? d.asiento : d.asiento_clave;
    modal(`<h2 style="margin-top:0">Editar ${esc(d.numero)} ${X.quien ? `<span class="ayuda">de ${esc(X.quien)}</span>` : ""}</h2>${dl}
      <p class="ayuda">El asiento debe quedar cuadrado. Aquí cambian los datos de arriba, el medio de pago y el asiento${d.items.length ? "; para cambiar productos, cantidades o precios use «🧾 Productos y valores»" : ""}.${d.pendiente ? " <b>Este documento tiene el asiento pendiente del aprendiz:</b> al guardar queda hecho por el instructor." : ""}</p>
      <div id="fcd"><div class="campos">
        <div class="campo"><label>Fecha</label><input type="date" name="fecha" value="${esc(d.fecha)}"></div>
        <div class="campo"><label>Tercero</label><select name="tercero_id"><option value="">— Ninguno —</option>${X.terceros.map((t) => `<option value="${t.id}" ${t.id === d.tercero_id ? "selected" : ""}>${esc(t.nombre)}${t.doc ? " · " + esc(t.doc) : ""}</option>`).join("")}</select></div>
        <div class="campo"><label>Referencia</label><input name="referencia" value="${esc(d.referencia || "")}"></div>
        <div class="campo"><label>Valor del documento</label><input name="total" inputmode="numeric" value="${Math.round(d.total || 0)}"></div></div>
        <div class="campo"><label>Observaciones</label><input name="observaciones" value="${esc((d.observaciones || "").replace(/\s*\[(Corregido|Anulado) por [^\]]*\]/g, ""))}"></div></div>
      <div id="mpbox"></div><div class="tabla-env" style="margin-top:10px"><table id="tcd"><tr><th>Cuenta</th><th>Nombre</th><th>Detalle</th><th>Banco</th><th class="n">Débito</th><th class="n">Crédito</th><th></th></tr>${lin.map(fila).join("")}</table></div>
      <div class="acciones"><button class="btn gris peq" id="bcdmas">+ Agregar línea</button><span style="flex:1"></span><span id="cdsum" class="chip"></span></div>
      <div class="acciones"><button class="btn" id="bcdok">Guardar corrección</button><button class="btn gris" onclick="cerrarModal()">Cancelar</button></div>`);
    const c = $("#modal .modal-caja"); if (c) c.style.maxWidth = "1000px";
    const lineas = () => $$("#tcd tr").slice(1).map((tr) => { const o = {}; $$("[data-k]", tr).forEach((i) => { o[i.dataset.k] = i.value; }); return o; });
    const suma = () => { const L = lineas(), td = L.reduce((s, l) => s + nm(l.debito), 0), tc = L.reduce((s, l) => s + nm(l.credito), 0);
      $("#cdsum").innerHTML = `Débitos ${$m(td)} · Créditos ${$m(tc)} ${Math.round(td) === Math.round(tc) ? '<span class="etq v">✔ cuadra</span>' : `<span class="etq r">diferencia ${$m(td - tc)}</span>`}`;
      $$("#tcd tr").slice(1).forEach((tr) => { const k = tr.querySelector("[data-k=cuenta]").value.trim(), x = X.cuentas.find((y) => y.codigo === k); tr.querySelector("[data-nom]").textContent = x ? x.nombre : (k ? "(cuenta nueva del PUC)" : ""); }); };
    const ligar = () => { $$("#tcd input, #tcd select").forEach((i) => i.oninput = suma); $$("#tcd [data-quitar]").forEach((b) => b.onclick = () => { b.closest("tr").remove(); suma(); }); };
    $("#bcdmas").onclick = () => { $("#tcd").insertAdjacentHTML("beforeend", fila()); ligar(); suma(); };
    ligar(); suma();
    if (window.MedioEd) MedioEd.montar(d, { box: "#mpbox", tabla: "#tcd", bancos: X.bancos, alCambiar: suma });
    $("#bcdok").onclick = () => intenta(async () => {
      const b = form("#fcd"); b.total = nm(b.total);
      if (window.MedioEd) b.pago = MedioEd.valor();
      b.lineas = lineas().map((l) => ({ ...l, debito: nm(l.debito), credito: nm(l.credito) }));
      await api(`documentos/${d.id}${q(X.lid)}`, { method: "PUT", body: b });
      cerrarModal(); toast(`${d.numero} corregido`); await listo();
    });
  }  function editarDocLibro(d) { editarAsiento(d, { cuentas: D.cuentas, terceros: D.terceros, bancos: D.lista_bancos, lid: VER, quien: D.aprendiz.nombre }, () => recargar(d.id)); }
  // el documento como lo devuelve /api/documentos/<id>, en la forma que usa el editor
  function docParaEditor(r) {
    const its = Array.isArray(r.detalle) ? r.detalle : ((r.detalle && r.detalle.items) || []);
    return Object.assign({}, r, { asiento: r.asientos || [], asiento_clave: r.asiento_clave || [], pendiente: !!r.asiento_pendiente, items: its });
  }
  function ctxMaestros() {
    return { cuentas: S.m.cuentas, terceros: S.m.terceros, bancos: S.m.bancos.map((b) => ({ id: b.id, nombre: `${b.nombre} ${b.numero || ""}`.trim(), cuenta: b.cuenta })), productos: S.m.productos, lid: null };
  }


  document.addEventListener("click", (ev) => {
    const ir = ev.target.closest("[data-irdoc]");
    if (ir && location.hash.startsWith("#/errores")) { ev.preventDefault(); const det = $("#crd-" + ir.dataset.irdoc); irDoc(+ir.dataset.irdoc); if (!det && !$("#crd-" + ir.dataset.irdoc)) toast("Ese documento no está en la lista", true); return; }
    const sec = ev.target.closest("[data-irsec]");
    if (sec) { ev.preventDefault(); const s = $("#" + sec.dataset.irsec); if (s) { if (s.tagName === "DETAILS") s.open = true; s.scrollIntoView({ behavior: "smooth" }); } return; }
    const b = ev.target.closest("[data-crx]");
    if (b && D) {
      const d = D.documentos.find((x) => x.id === +b.dataset.id); if (!d) return;
      if (b.dataset.crx === "ed") return editarDocLibro(d);
      if (b.dataset.crx === "rh") return intenta(() => rehacerDoc(d.id, { productos: D.productos, terceros: D.terceros, bancos: D.lista_bancos, cuentas: D.cuentas, lid: VER }, () => recargar(d.id)));
      if (b.dataset.crx === "an") { if (confirma(`¿Anular ${d.numero} de ${D.aprendiz.nombre}? Su asiento deja de contar en los libros.`)) intenta(async () => { await api(`documentos/${d.id}/anular${q(VER)}`, { body: {} }); toast(`${d.numero} anulado`); await recargar(d.id); }); return; }
      if (b.dataset.crx === "el") { if (confirma(`¿Eliminar del todo ${d.numero} de ${D.aprendiz.nombre}? Se borra con su asiento${d.estado === "activo" ? " y se reversa lo que movió (inventario, saldos)" : ""}. No se puede deshacer.`)) intenta(async () => { await api(`documentos/${d.id}${q(VER)}`, { method: "DELETE" }); toast(`${d.numero} eliminado`); await recargar(); }); return; }
    }
    const t = ev.target.closest("[data-crt]");
    if (t && D) {
      const T = D.turnos[+t.dataset.i], listo = () => recargar();
      const k = t.dataset.crt;
      if (k === "cor") corregirTurno(T, VER, listo);
      else if (k === "rec") recalcularTurno(T, VER, listo);
      else if (k === "rea") reabrirTurno(T, VER, listo);
      else if (k === "mov") editarMov(null, VER, listo, T.id);
      else if (k === "del") eliminarTurno(T, VER, listo);
      return;
    }
    const m = ev.target.closest("[data-crm]");
    if (m && D) {
      const mv = D.turnos[+m.dataset.i].movimientos[+m.dataset.j], listo = () => recargar();
      if (m.dataset.crm === "ed") editarMov(mv, VER, listo); else borrarMov(mv, VER, listo);
    }
  });

  // cambiar de ficha estando en la pantalla de errores: se queda en esta pantalla con los aprendices de la otra ficha
  document.addEventListener("change", (ev) => {
    if (ev.target.id !== "selfichatop" || !location.hash.startsWith("#/errores")) return;
    ev.stopImmediatePropagation();
    intenta(async () => {
      await api(`instructor/fichas/${ev.target.value}/entrar`, { body: {} });
      S.estado = await (await fetch("api/estado")).json();
      EMPS = null; D = null;
      if (location.hash === "#/errores") await RUTAS.errores([]); else location.hash = "#/errores";
      toast("Ahora está en: " + ev.target.selectedOptions[0].text);
    });
  }, true);

  // la pantalla de errores es de la vista general: no necesita estar dentro de una empresa
  const ruta0 = ruta;
  ruta = async function () {
    const r = location.hash.replace(/^#\/?/, "").split("/")[0];
    if (r === "errores" && S.estado && esInstr()) {
      try { await RUTAS.errores(location.hash.replace(/^#\/?/, "").split("/").slice(1)); } catch (e) { marco("Error", `<div class="aviso mal">${esc(e.message)}</div>`); }
      window.scrollTo(0, 0);
      return;
    }
    return ruta0();
  };

  // menú: Aula Contable › Instructor › Errores y documentos por aprendiz
  const menu0 = menu;
  menu = function () {
    let h = menu0();
    if (esInstr() && !h.includes('data-h="errores"')) {
      const m = h.match(/<a href="#\/revision"[^>]*>[\s\S]*?<\/a>/);
      const link = `<a href="#/errores" data-h="errores" class="nsub-a"><span class="nt">Errores y documentos por aprendiz</span></a>`;
      if (m) h = h.replace(m[0], m[0] + link);
    }
    return h;
  };

  // revisión de aprendices: botón a la pantalla de errores
  const rev0 = RUTAS.revision;
  if (rev0) RUTAS.revision = async (p) => {
    await rev0(p);
    if (p[0]) { const a = $(".prv-der .tarjeta .acciones"); if (a && !$("#bcrerr")) a.insertAdjacentHTML("beforeend", `<a class="btn sec peq" id="bcrerr" href="#/errores/${+p[0]}">🔎 Errores y documentos</a>`); }
  };

  // ------------------------------------------------------------------ cambiar de empresa desde el nombre de la empresa (arriba)
  const marco0 = marco;
  marco = function (titulo, html) {
    marco0(titulo, html);
    if (!esInstr() || !S.estado.empresa || location.hash.startsWith("#/revision") || location.hash.startsWith("#/errores")) return;
    const ch = $(".barra .titulo") && $(".barra .titulo").nextElementSibling;
    if (!ch || !ch.classList.contains("chip") || ch.tagName === "SELECT") return;
    const pon = () => {
      if (!EMPS || !ch.isConnected || EMPS_K !== fichaK()) return;
      const gid = S.estado.libro ? S.estado.libro.grupo_id || S.estado.empresa.grupo_id || S.estado.empresa.id : (S.estado.empresa.grupo_id || S.estado.empresa.id);
      if (EMPS.length < 2) return;
      ch.outerHTML = `<select class="chip cr-empsel" id="crempsel" title="Cambiar de empresa (sigue viendo la misma pantalla)">${EMPS.map((e) => `<option value="${e.id}" ${e.id === gid ? "selected" : ""}>🏢 ${esc(e.nombre)}</option>`).join("")}</select>`;
    };
    if (EMPS && EMPS_K === fichaK()) pon(); else empresas().then(pon).catch(() => {});
  };
  document.addEventListener("change", (ev) => {
    if (ev.target.id !== "crempsel") return;
    const nueva = +ev.target.value, E = (EMPS || []).find((e) => e.id === nueva);
    const L = S.estado.libro || {}, prac = S.estado.practica;
    intenta(async () => {
      await api("instructor/entrar/" + nueva, { body: {} });
      // si estaba viendo el libro (o la práctica) de un aprendiz, abre el del primer aprendiz de la otra empresa
      // abre el primer aprendiz de la otra empresa (salvo que estuviera en «Mi libro»), para no caer en la plantilla vacía
      const verAp = L.tipo !== "clave" || (prac && prac.viendo);
      if (prac) { try { await api("practica/entrar", { body: { ejercicio_id: prac.id } }); } catch (e) { /* ese ejercicio no aplica a la otra empresa */ } }
      if (verAp && E && E.aprendices.length) await api("instructor/libro", { body: { libro: String(E.aprendices[0].id) } });
      else if (L.tipo === "clave" && !prac) await api("instructor/libro", { body: { libro: "clave" } });
      await iniciar();
      toast(`Ahora está en ${E ? E.nombre : "otra empresa"}${verAp && E && E.aprendices.length ? ` · ${E.aprendices[0].nombre}` : ""}`);
    });
  });
})();

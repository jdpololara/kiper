/* Sin borradores + el instructor corrige todo, también el tipo de documento (Activos I y II, 2026-12-04).
   - Ya no hay «Mis borradores», sello BORRADOR ni «Enviar»: todo se guarda de una vez (borrador.js ya no se carga).
   - En cada documento el instructor tiene «🔁 Cambiar tipo» (venta ↔ compra ↔ POS, recibo ↔ egreso ↔ comprobante…),
     «🏗 Editar todo el activo» en las compras de activo fijo y «❓ Cómo corregir».
   - En «Errores y documentos por aprendiz» cada documento trae el mismo «🔁 Tipo». */
(function () {
  const st = document.createElement("style");
  st.textContent = `.ct-op{display:flex!important;flex-direction:row!important;justify-content:flex-start!important;gap:10px;align-items:flex-start;padding:8px 12px;border:1px solid var(--borde,#ddd);border-radius:8px;margin:6px 0;cursor:pointer;text-align:left}
.ct-op:hover{background:#f5f9ff}.ct-op input{width:auto!important;flex:0 0 auto;margin:3px 0 0!important}.ct-op span{flex:1;text-align:left}.ct-op small{display:block;color:#666;font-weight:400}
#ctvol{display:flex;gap:8px;align-items:center;justify-content:flex-start}#ctvol input{width:auto!important;flex:0 0 auto}#ctvol.oculto{display:none!important}`;
  document.head.appendChild(st);

  const esInstr = () => !!(S.estado && S.estado.usuario && (S.estado.usuario.role === "instructor" || S.estado.corrige));
  const qs = (lid) => (lid ? `?libro=${lid}` : "");
  const COMERCIALES = ["FV", "POS", "FC", "DS"];

  async function ctxDoc() {
    if (!S.m) await recargarMaestros();
    return { productos: S.m.productos, terceros: S.m.terceros, bancos: S.m.bancos.map((b) => ({ id: b.id, nombre: `${b.nombre} ${b.numero || ""}`.trim() })), cuentas: S.m.cuentas, lid: null };
  }

  // ------------------------------------------------------------------ cambiar el tipo de un documento
  async function cambiarTipo(id, ctx, listo) {
    const T = await api(`documentos/${id}/tipos${qs(ctx.lid)}`);
    if (T.motivo) { toast(T.motivo, true); return; }
    const op = (t) => `<label class="ct-op"><input type="radio" name="ctt" value="${t.tipo}"><span><b>${esc(t.nombre)}</b>
      <small>${t.modo === "comercial" ? "Deja de mover contabilidad e inventario (se devuelve lo que movió) y queda abierto, para convertirlo después en factura." : ({FC: 1, DS: 1}[T.tipo] && {FC: 1, DS: 1}[t.tipo]) ? "Es la misma compra con otro nombre: se conservan el asiento y el inventario." : t.modo === "productos" ? "Se devuelve el inventario y el asiento y se registra otra vez como este tipo (usted revisa productos y valores)." : "Se conserva el asiento; puede voltear débitos y créditos."}</small></span></label>`;
    modal(`<h2 style="margin-top:0">🔁 Cambiar el tipo de ${esc(T.numero)}</h2>
      <p class="ayuda">Hoy es <b>${esc(T.nombre)}</b>. Escoja el tipo correcto. No se anula ni se elimina: el documento sigue siendo el mismo (misma fecha, tercero y valores), toma el número que sigue en el tipo nuevo y en sus observaciones queda «antes era ${esc(T.numero)}».</p>
      ${T.aviso ? `<div class="aviso">${esc(T.aviso)}</div>` : ""}
      ${T.hijos && T.hijos.length ? `<div class="aviso">Tiene aplicados ${esc(T.hijos.join(", "))}. Si lo pasa de compra a venta (o al revés), esos pagos pasan a ser cobros (o al revés) automáticamente.</div>` : ""}
      <div id="ctops">${T.tipos.map(op).join("")}</div>
      <label id="ctvol" class="oculto" style="margin:8px 0"><input type="checkbox" id="ctvolc"> Voltear débitos y créditos del asiento (p. ej. registró un recibo y era un pago)</label>
      <div class="acciones"><button class="btn" id="ctok">Seguir</button><button class="btn gris" onclick="cerrarModal()">Cancelar</button></div>`);
    const elegido = () => (($("#ctops input:checked") || {}).value || "");
    $$("#ctops input").forEach((i) => i.onchange = () => {
      const t = elegido(), simple = t && ((T.tipos.find((x) => x.tipo === t) || {}).modo === "asiento");
      $("#ctvol").classList.toggle("oculto", !simple);
      $("#ctvolc").checked = simple && ((T.tipo === "RC" && t === "CE") || (T.tipo === "CE" && t === "RC"));
    });
    $("#ctok").onclick = () => intenta(async () => {
      const t = elegido();
      if (!t) throw new Error("Escoja el tipo correcto");
      const modo = (T.tipos.find((x) => x.tipo === t) || {}).modo;
      const nom0 = (T.tipos.find((x) => x.tipo === t) || {}).nombre || t;
      if (modo === "comercial" || (["FC", "DS"].includes(T.tipo) && ["FC", "DS"].includes(t))) {
        if (!confirm(`¿Pasar ${T.numero} a ${nom0}?`)) return;
        const r = await api(`documentos/${id}/cambiar_tipo${qs(ctx.lid)}`, { body: { tipo: t } });
        cerrarModal(); toast(`${r.antes} ahora es ${r.numero} (${r.nombre}).`);
        if (r.ruta) { location.hash = r.ruta; return; }
        listo(r); return;
      }
      if (COMERCIALES.includes(t)) {
        cerrarModal();
        if (!window.CORR || !window.CORR.rehacerDoc) throw new Error("Falta el editor de productos");
        await window.CORR.rehacerDoc(id, Object.assign({}, ctx, { tipo: t }), listo);
        return;
      }
      const nom = (T.tipos.find((x) => x.tipo === t) || {}).nombre || t;
      if (!confirm(`¿Pasar ${T.numero} a ${nom}?${$("#ctvolc").checked ? " Se voltean los débitos y créditos." : ""}`)) return;
      const r = await api(`documentos/${id}/cambiar_tipo${qs(ctx.lid)}`, { body: { tipo: t, voltear: $("#ctvolc").checked } });
      cerrarModal(); toast(`${r.antes} ahora es ${r.numero} (${r.nombre}). Si hace falta, corrija las cuentas con ✏️.`); listo(r);
    });
  }
  window.CORR = window.CORR || {};
  window.CORR.cambiarTipo = cambiarTipo;

  // ------------------------------------------------------------------ ayuda para el instructor
  function comoCorregir() {
    const A2 = (window.TALLER === "activos2");
    modal(`<div><h2 style="margin-top:0">❓ Cómo corregir lo de un aprendiz</h2>
      <p>Usted corrige <b>todo</b> de cualquier aprendiz, sin anular ni eliminar, desde el documento o desde «Errores y documentos por aprendiz». También puede <b>devolvérselo</b> (↩ Devolver) con una observación para que él lo corrija.</p>
      <ul>
        <li><b>✏️ Editar / ✏️ Asiento</b>: fecha, tercero, referencia, observaciones y las <b>cuentas</b> y valores del asiento.</li>
        <li><b>🧾 Productos y valores</b> (ventas, POS y compras): productos, cantidades, precios, IVA y forma de pago. Rehace inventario, kárdex y asiento con el mismo número.</li>
        <li><b>🔁 Cambiar tipo</b>: si registró una venta como compra (o al revés), un POS como factura, un recibo que era un egreso… El documento pasa al tipo correcto con sus mismos datos; el sistema rehace inventario y asiento.</li>
        ${A2 ? '<li><b>🏗 Editar todo el activo</b> (compra de activo fijo): costo, vida útil, residual, método, fechas. Rehace el asiento y recalcula las depreciaciones.</li>' : ""}
        <li><b>Cierre de caja</b> con faltante o sobrante mal: en el turno use «Corregir el turno», «Recalcular» o «Reabrir».</li>
        <li><b>Anular</b> y <b>🗑 Eliminar</b> siguen ahí por si de verdad sobra un documento (por ejemplo, uno repetido).</li>
      </ul>
      <h3>Errores frecuentes</h3>
      <ul><li><b>Caja o banco en negativo desde el comienzo</b>: casi siempre los saldos iniciales tienen una fecha posterior a los primeros documentos. Corrija la fecha del comprobante de saldos iniciales (un solo cambio).</li>
        <li><b>Valor con ceros de más</b>: en ventas y compras 🧾; en lo demás ✏️.</li>
        <li><b>Cuenta equivocada</b>: ✏️ y cambie la cuenta (el asiento debe cuadrar).</li></ul>
      <p class="ayuda">Ya no hay borradores: todo lo que registra el aprendiz queda guardado de una vez.</p>
      <div class="acciones"><button class="btn" onclick="cerrarModal()">Entendido</button></div></div>`);
  }
  window.BORR = { comoCorregir };

  // ------------------------------------------------------------------ en la vista del documento
  const doc0 = RUTAS.doc;
  if (doc0) RUTAS.doc = async (p) => {
    await doc0(p);
    if (!esInstr() || $("#ctdoc")) return;
    const ac = $("#vista .acciones");
    if (!ac) return;
    let d;
    try { d = await api("documentos/" + p[0]); } catch (e) { return; }
    let aid = null;
    if (d.tipo === "AF") { try { aid = (await api(`borradores/doc/${p[0]}`)).activo_id; } catch (e) { /* sin activo */ } }
    ac.insertAdjacentHTML("beforeend", `<span id="ctdoc" style="display:contents">${d.estado === "activo" ? '<button class="btn sec" id="ctcambiar" title="Venta ↔ compra ↔ POS, recibo ↔ egreso…">🔁 Cambiar tipo</button>' : ""}${aid ? `<a class="btn sec" href="#/activos/${aid}/editar" title="Costo, vida útil, residual, método, fechas">🏗 Editar todo el activo</a>` : ""}<button class="btn gris" id="ctcomo">❓ Cómo corregir</button></span>`);
    $("#ctcomo").onclick = comoCorregir;
    if ($("#ctcambiar")) $("#ctcambiar").onclick = () => intenta(async () => cambiarTipo(d.id, await ctxDoc(), async () => { await recargarMaestros(); RUTAS.doc(p); }));
  };

  // ------------------------------------------------------------------ en «Errores y documentos por aprendiz»
  const err0 = RUTAS.errores;
  if (err0) RUTAS.errores = async (p) => {
    await err0(p);
    $$(".cr-doc:not(.anulado)").forEach((c) => {
      const id = +(c.id || "").replace("crd-", "");
      const acc = c.querySelector(".cab .acc");
      if (!id || !acc || acc.querySelector("[data-ctt]")) return;
      acc.insertAdjacentHTML("afterbegin", `<button class="btn sec peq" data-ctt="${id}" title="Venta ↔ compra ↔ POS, recibo ↔ egreso…">🔁 Tipo</button>`);
    });
    const como = $("#vista .acciones");
    if (como && !$("#ctcomoerr")) como.insertAdjacentHTML("beforeend", '<button class="btn gris peq" id="ctcomoerr">❓ Cómo corregir</button>');
    if ($("#ctcomoerr")) $("#ctcomoerr").onclick = comoCorregir;
  };
  document.addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-ctt]");
    if (!b) return;
    ev.preventDefault();
    const ctx = window.CORR.ctxErrores && window.CORR.ctxErrores();
    if (!ctx) return;
    const id = +b.dataset.ctt;
    intenta(() => cambiarTipo(id, ctx, () => ctx.recargar(id)));
  });
})();

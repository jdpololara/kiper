/* ================================================================== Borrador, revisión antes de enviar y código de corrección
   Compartido por Activos I y II (2026-11-26).
   Aprendiz: lo que registra queda en BORRADOR (lo puede editar o eliminar las veces que quiera). En «📝 Mis borradores»
   el sistema le muestra los posibles errores y él oprime «Enviar». Ya enviado, solo tiene sus 2 ediciones, salvo que el
   instructor le dé un código de corrección, que vuelve a poner sus documentos en borrador.
   Instructor: «🔓 Código para corregir» (documento o libro), «❓ Cómo corregir», interruptor en Empresas y marca de
   borrador en «Errores y documentos por aprendiz». */
(function () {
  if (!document.getElementById("css-borr")) {
    const st = document.createElement("style");
    st.id = "css-borr";
    st.textContent = `
.bo-caja{border:2px dashed var(--ambar,#d99a00);background:var(--ambar-c,#fff6dc);border-radius:12px;padding:12px 14px;margin:0 0 12px}
.bo-caja.env{border-style:solid;border-color:var(--borde,#dde3e8);background:var(--fondo,#f5f7f8)}
.bo-caja h3{margin:0 0 4px;font-size:16px}
.bo-caja ul{margin:6px 0;padding-left:20px}
.bo-sello{position:absolute;top:-13px;left:50%;transform:translateX(-50%) rotate(-3deg)!important;background:#fffdf3;font-weight:800;letter-spacing:2px;color:#d99a00;border:2px solid #d99a00;border-radius:6px;padding:2px 8px;transform:rotate(-6deg);opacity:.85;font-size:13px}
.bo-doc{border:1px solid var(--borde,#dde3e8);border-radius:10px;padding:10px 12px;margin:8px 0;background:var(--blanco,#fff)}
.bo-doc.mal{border-color:var(--rojo);box-shadow:0 0 0 1px var(--rojo) inset}
.bo-doc.aviso{border-color:var(--ambar)}
.bo-doc .cab{display:flex;flex-wrap:wrap;gap:6px 12px;align-items:center}
.bo-doc .cab .acc{margin-left:auto;display:flex;gap:6px;flex-wrap:wrap}
.bo-doc ul{margin:6px 0 0;padding-left:20px;font-size:14px}
.bo-cod{font-size:34px;font-weight:800;letter-spacing:6px;text-align:center;padding:12px;border:2px dashed var(--verde,#178a80);border-radius:12px;margin:10px 0;font-family:monospace}
.bo-ayuda h3{margin:14px 0 4px;font-size:15px}
.bo-ayuda p,.bo-ayuda li{font-size:14px}
.etq.bo{background:#fff1c2;color:#7a5600;border:1px dashed #d99a00}
.cr-doc.bo-es{border-style:dashed}
@media print{.bo-caja,.bo-sello{display:none}}`;
    document.head.appendChild(st);
  }

  const esAprendiz = () => S.estado && S.estado.usuario && !esInstr();
  const LISTA_DE = { FV: "ventas", POS: "ventas", FC: "compras", RC: "cobros", CE: "pagos", CONS: "traslados", NCV: "devoluciones", NCC: "devoluciones", AJ: "ajustes", DEP: "depreciacion", AF: "activos", NOV: "activos", VA: "activos" };
  async function refrescar() { try { const n = await (await fetch("api/estado")).json(); if (n.usuario) S.estado = n; } catch (e) { /* sin red */ } }
  const lis = (P) => P && P.length ? `<ul>${P.map((p) => `<li>${p.nivel === "mal" ? "❌" : "⚠️"} ${esc(p.texto)}</li>`).join("")}</ul>` : "";

  // ------------------------------------------------------------------ ayuda: cómo corregir (instructor)
  function comoCorregir() {
    const A2 = (window.TALLER === "activos2");
    modal(`<div class="bo-ayuda"><h2 style="margin-top:0">❓ Cómo corregir lo de un aprendiz</h2>
      <p>Usted puede corregir <b>todo</b> de cualquier aprendiz. Hay tres caminos:</p>
      <ol><li><b>Corregirlo usted</b>, desde el documento o desde «Errores y documentos por aprendiz» (sin entrar a su cuenta).</li>
      <li><b>Devolvérselo</b> (↩ Devolver) con una observación, para que él mismo lo corrija.</li>
      <li><b>Darle un código</b> (🔓 Código para corregir): sus documentos vuelven a borrador y él los corrige todos y los vuelve a enviar.</li></ol>
      <h3>¿Qué botón uso?</h3>
      <ul>
        <li><b>✏️ Editar / ✏️ Asiento</b>: cambia la fecha, el tercero, la referencia, las observaciones y las cuentas y valores del asiento. No mueve inventario.</li>
        <li><b>🧾 Productos y valores</b> (facturas de venta, POS y compras): cambia productos, cantidades, precios, descuentos, IVA y forma de pago. El sistema rehace el inventario, el kárdex y el asiento con el mismo número.</li>
        ${A2 ? `<li><b>🏗 Editar todo el activo</b> (compra de activo fijo AF): cambia costo, vida útil, residual, método, fechas o nombre. El sistema rehace el asiento y <b>recalcula las depreciaciones</b> ya registradas.</li>
        <li><b>Depreciación (DEP) mal calculada</b>: casi siempre el error está en la hoja de vida del activo; corrija el activo con «Editar todo el activo». Si la depreciación sobra, elimínela y vuelva a depreciar el mes.</li>` : ""}
        <li><b>Anular</b>: el documento queda con su número pero marcado ANULADO y sin efecto (como en la vida real).</li>
        <li><b>🗑 Eliminar</b>: lo borra del todo y reversa inventario y saldos. Si tiene recibos o pagos aplicados, elimine primero esos.</li>
        <li><b>Nombres</b> de clientes, proveedores o productos: escoja arriba el libro del aprendiz y vaya a Contactos o Inventario; el cambio sale en todos sus documentos.</li>
        <li><b>Cierre de caja</b> con faltante o sobrante mal: en el turno use «Corregir el turno», «Recalcular» o «Reabrir».</li>
      </ul>
      <h3>Errores frecuentes</h3>
      <ul>
        <li><b>Caja o banco en negativo</b>: revise la fecha del documento que lo deja en negativo; muchas veces registraron un pago antes del ingreso. Corrija la fecha con ✏️.</li>
        <li><b>Documento repetido</b>: elimine uno de los dos.</li>
        <li><b>Valor con ceros de más</b>: en ventas y compras use 🧾; en lo demás ✏️.</li>
        <li><b>Cuenta equivocada</b>: ✏️ y cambie la cuenta (el asiento debe cuadrar para guardar).</li>
      </ul>
      <h3>Borrador y envío</h3>
      <p>Lo que registra el aprendiz queda en <b>borrador</b>: él lo puede cambiar o borrar las veces que quiera y el sistema le muestra los posibles errores antes de <b>Enviar</b>. Ya enviado, solo tiene las ediciones por documento que usted fije en «🔎 Errores de aprendices» (3 si no fija otra cantidad). Si necesita corregir más, déle un <b>código</b>. Lo enviado y lo que está en borrador se ve en «Errores y documentos por aprendiz».</p>
      <div class="acciones"><button class="btn" onclick="cerrarModal()">Entendido</button></div></div>`);
  }
  window.BORR = { comoCorregir };

  // ------------------------------------------------------------------ código de corrección (instructor)
  async function darCodigo(o, listo) {   // o = { usuario_id, documento_id, numero, libro_id, nombre }
    const I = await api("instructor/borradores/" + o.usuario_id);
    const libros = I.libros || [];
    modal(`<h2 style="margin-top:0">🔓 Código para corregir</h2>
      <p>Para <b>${esc(I.aprendiz.nombre)}</b>. Con el código, lo que ya envió vuelve a <b>borrador</b> y lo puede corregir todo (editar, cambiar productos y valores, eliminar) hasta que lo envíe otra vez.</p>
      <div class="campo"><label>¿Qué puede corregir?</label><select id="bocual">
        ${o.documento_id ? `<option value="doc">Solo el documento ${esc(o.numero || "")}</option>` : ""}
        ${libros.map((l) => `<option value="l${l.id}" ${l.id === o.libro_id && !o.documento_id ? "selected" : ""}>Todo el libro: ${esc(l.nombre)} (${l.docs} documentos)</option>`).join("")}</select></div>
      <div class="campos"><div class="campo"><label>Vale por</label><select id="bodias"><option value="1">1 día</option><option value="3" selected>3 días</option><option value="7">7 días</option><option value="15">15 días</option></select></div></div>
      <div class="campo"><label>Nota para usted (opcional)</label><input id="bonota" placeholder="Ej.: corregir la compra de los computadores"></div>
      <div class="acciones"><button class="btn" id="bocok">🔓 Generar código</button><button class="btn sec" id="boya" title="No necesita código: sus documentos vuelven a borrador ya mismo">Reabrir ya, sin código</button><button class="btn gris" onclick="cerrarModal()">Cancelar</button></div>
      ${I.codigos && I.codigos.length ? `<details style="margin-top:8px"><summary class="ayuda">Códigos que le ha dado (${I.codigos.length})</summary><div class="tabla-env"><table><tr><th>Código</th><th>Para</th><th>Creado</th><th>Estado</th><th></th></tr>
        ${I.codigos.map((c) => `<tr><td><b style="font-family:monospace">${esc(c.codigo)}</b></td><td>${c.documento_id ? esc(c.doc_numero || "") : "Todo el libro"}${c.nota ? `<div class="ayuda">${esc(c.nota)}</div>` : ""}</td><td class="ayuda">${esc((c.creado || "").slice(0, 16))}</td>
          <td>${c.usado ? `<span class="etq v">Usado ${esc(c.usado.slice(0, 16))}${c.docs != null ? ` · ${c.docs} doc.` : ""}</span>` : c.vigente ? '<span class="etq a">Sin usar</span>' : '<span class="etq">Venció</span>'}</td>
          <td>${c.usado ? "" : `<button class="btn gris peq" data-bocdel="${c.id}">Quitar</button>`}</td></tr>`).join("")}</table></div></details>` : ""}`);
    const cuerpo = () => {
      const v = $("#bocual").value, b = { usuario_id: o.usuario_id, dias: +$("#bodias").value, nota: $("#bonota").value };
      if (v === "doc") b.documento_id = o.documento_id; else b.libro_id = +v.slice(1);
      return b;
    };
    $("#bocok").onclick = () => intenta(async () => {
      const r = await api("instructor/codigos_correccion", { body: cuerpo() });
      modal(`<h2 style="margin-top:0">🔓 Código para ${esc(r.aprendiz)}</h2><div class="bo-cod">${esc(r.codigo)}</div>
        <p>Dígaselo al aprendiz. Él lo escribe en <b>📝 Mis borradores</b> (o en el documento) y sus documentos vuelven a borrador. Sirve una sola vez, hasta el ${esc(r.vence.slice(0, 16))}.</p>
        <div class="acciones"><button class="btn" onclick="cerrarModal()">Listo</button></div>`);
      if (listo) listo();
    });
    $("#boya").onclick = () => intenta(async () => {
      const b = cuerpo(); b.ya = true;
      const r = await api("instructor/codigos_correccion", { body: b });
      cerrarModal(); toast(`${r.reabiertos} documento(s) de ${r.aprendiz} volvieron a borrador`);
      if (listo) listo();
    });
    $$("[data-bocdel]").forEach((x) => x.onclick = () => intenta(async () => { await api("instructor/codigos_correccion/" + x.dataset.bocdel, { method: "DELETE" }); cerrarModal(); darCodigo(o, listo); }));
  }
  window.BORR.darCodigo = darCodigo;

  // ------------------------------------------------------------------ el aprendiz escribe el código
  function pedirCodigo(listo) {
    modal(`<h2 style="margin-top:0">🔓 Tengo un código del instructor</h2>
      <p>Si el instructor le dio un código para corregir, escríbalo aquí. Lo que ya había enviado vuelve a borrador y lo puede corregir.</p>
      <input id="bocodap" maxlength="10" placeholder="Ej.: K7M2QX" style="font-size:22px;letter-spacing:4px;text-transform:uppercase;font-family:monospace">
      <div class="acciones"><button class="btn" id="bocodok">Usar el código</button><button class="btn gris" onclick="cerrarModal()">Cancelar</button></div>`);
    $("#bocodap").focus();
    $("#bocodap").onkeydown = (ev) => { if (ev.key === "Enter") $("#bocodok").click(); };
    $("#bocodok").onclick = () => intenta(async () => {
      const r = await api("borradores/codigo", { body: { codigo: $("#bocodap").value } });
      cerrarModal(); toast(r.mensaje); await refrescar();
      if (listo) listo(r);
    });
  }

  // ------------------------------------------------------------------ enviar
  async function enviar(ids, todos, listo) {
    const R = await api("borradores");
    const sel = todos ? R.documentos : R.documentos.filter((d) => ids.includes(d.id));
    const malos = sel.filter((d) => d.problemas.some((p) => p.nivel === "mal"));
    const gen = R.generales.filter((p) => p.nivel === "mal");
    modal(`<h2 style="margin-top:0">📤 Enviar ${sel.length === 1 ? sel[0].numero : sel.length + " documentos"}</h2>
      ${malos.length || gen.length ? `<div class="aviso mal"><b>Antes de enviar, revise:</b>${lis(malos.flatMap((d) => d.problemas.filter((p) => p.nivel === "mal").map((p) => ({ nivel: "mal", texto: d.numero + ": " + p.texto }))).concat(gen))}</div>`
        : '<div class="aviso">✔ El sistema no encontró errores graves. Igual revise que los valores sean los del enunciado.</div>'}
      <p>Después de enviar, <b>ya no podrá cambiarlos libremente</b>: solo tendrá las ediciones por documento que permita el instructor, o tendrá que pedirle al instructor un código para corregir.</p>
      <div class="acciones"><button class="btn ${malos.length || gen.length ? "rojo" : ""}" id="boenv">${malos.length || gen.length ? "Enviar de todas formas" : "📤 Sí, enviar"}</button><button class="btn gris" onclick="cerrarModal()">Seguir revisando</button></div>`);
    $("#boenv").onclick = () => intenta(async () => {
      const r = await api("borradores/enviar", todos ? { body: { todos: true } } : { body: { ids } });
      cerrarModal(); toast(`Enviado${r.enviados === 1 ? "" : "s"} ${r.enviados} documento(s) al instructor`); await refrescar(); menuRef();
      if (listo) listo();
    });
  }
  function menuRef() { try { const n = $("aside .nav") || $(".nav"); if (n && typeof menu === "function") n.innerHTML = menu(); } catch (e) { /* el menú se repinta en la próxima pantalla */ } }

  // ------------------------------------------------------------------ pantalla: Mis borradores (aprendiz)
  RUTAS.borradores = async () => {
    if (!esAprendiz()) { location.hash = "#/"; return; }
    const R = await api("borradores");
    const D = R.documentos;
    const nmal = D.filter((d) => d.problemas.some((p) => p.nivel === "mal")).length;
    marco("Mis borradores", `<h1>📝 Mis borradores</h1>
      <p class="sub">Lo que usted registra queda primero en <b>borrador</b>: ya está guardado y se ve en sus libros, pero lo puede <b>corregir o eliminar las veces que quiera</b>. Cuando esté seguro, oprima <b>«Enviar»</b>. Ya enviado, solo tendrá las ediciones por documento que permita el instructor.</p>
      ${R.activo ? "" : '<div class="aviso">El instructor apagó el borrador: lo nuevo que registre se envía de una vez.</div>'}
      <div class="acciones no-imp"><button class="btn" id="boenvtodo" ${D.length ? "" : "disabled"}>📤 Enviar todo (${D.length})</button><button class="btn sec" id="boenvsel" ${D.length ? "" : "disabled"}>Enviar los marcados</button><button class="btn gris" id="bocodigo">🔓 Tengo un código del instructor</button></div>
      ${R.generales.length ? `<div class="tarjeta"><h3 style="margin-top:0">Revisión general de su libro</h3><ul class="cr-prob" style="list-style:none;padding:0">${R.generales.map((p) => `<li class="${p.nivel}" style="padding:6px 8px;border-radius:8px;margin:3px 0;background:var(${p.nivel === "mal" ? "--rojo-c" : "--ambar-c"})">${p.nivel === "mal" ? "❌" : "⚠️"} ${esc(p.texto)}${p.doc ? ` <a href="#/doc/${p.doc}">ver</a>` : ""}</li>`).join("")}</ul></div>` : ""}
      <div class="tarjeta"><h3 style="margin-top:0">${D.length ? `${D.length} documento(s) en borrador${nmal ? ` · <span style="color:var(--rojo)">${nmal} con errores</span>` : " · ✔ sin errores graves"}` : "No tiene borradores"}</h3>
      ${D.length ? D.map((d) => { const mal = d.problemas.some((p) => p.nivel === "mal");
        return `<div class="bo-doc ${mal ? "mal" : d.problemas.length ? "aviso" : ""}"><div class="cab"><input type="checkbox" class="bochk" value="${d.id}" style="width:auto" ${mal ? "" : "checked"}><b>${esc(d.numero)}</b><span class="ayuda">${esc(d.nombre_tipo)}</span><span>${esc(d.fecha)}</span>${d.tercero ? `<span>${esc(d.tercero)}</span>` : ""}<b>${$m(d.total)}</b>${d.pendiente ? '<span class="etq a">Asiento pendiente</span>' : ""}
          <span class="acc"><a class="btn sec peq" href="#/doc/${d.id}">Abrir y corregir</a><button class="btn peq" data-boenv="${d.id}">📤 Enviar</button></span></div>
          ${d.problemas.length ? lis(d.problemas) : '<div class="ayuda" style="margin-top:4px">✔ Sin errores automáticos</div>'}</div>`; }).join("")
        : `<p class="ayuda">${R.enviados ? `Ya envió ${R.enviados} documento(s). ` : ""}Cuando registre algo nuevo, aparecerá aquí para revisarlo antes de enviarlo.</p>`}</div>`);
    const volver = () => RUTAS.borradores();
    $("#boenvtodo").onclick = () => intenta(() => enviar([], true, volver));
    $("#boenvsel").onclick = () => { const ids = $$(".bochk").filter((x) => x.checked).map((x) => +x.value); if (!ids.length) return toast("Marque al menos un documento", true); intenta(() => enviar(ids, false, volver)); };
    $("#bocodigo").onclick = () => pedirCodigo(volver);
    $$("[data-boenv]").forEach((b) => b.onclick = () => intenta(() => enviar([+b.dataset.boenv], false, volver)));
  };

  // ------------------------------------------------------------------ vista del documento
  const doc0 = RUTAS.doc;
  if (doc0) RUTAS.doc = async (p) => {
    await doc0(p);
    let B;
    try { B = await api(`borradores/doc/${p[0]}`); } catch (e) { return; }
    const vista = $("#vista .doc-imp");
    if (!vista || $("#bocaja")) return;
    const d = await api("documentos/" + p[0]);
    const recargar = () => RUTAS.doc(p);
    if (B.aprendiz) {
      if (B.estado === "borrador") {
        // quita los botones de «ediciones» (en borrador no gasta ediciones)
        ["#bdoced2", "#bdocrh2"].forEach((s) => { const x = $(s); if (x) x.remove(); });
        $$("#vista .acciones .ayuda").forEach((x) => { if (/edici[oó]n/.test(x.textContent)) x.remove(); });
        const prod = ["FV", "FC"].includes(d.tipo) && d.estado === "activo" && window.CORR && window.CORR.rehacerDoc;
        vista.style.position = "relative";
        vista.insertAdjacentHTML("afterbegin", '<span class="bo-sello">BORRADOR</span>');
        vista.insertAdjacentHTML("beforebegin", `<div class="bo-caja no-imp" id="bocaja"><h3>📝 Este documento está en borrador</h3>
          <p style="margin:2px 0">Ya está guardado. Revíselo y corrija lo que necesite (las veces que quiera). Cuando esté seguro, envíelo.</p>
          ${B.problemas && B.problemas.length ? `<div><b>El sistema encontró:</b>${lis(B.problemas)}</div>` : '<div class="ayuda">✔ El sistema no encontró errores automáticos en este documento.</div>'}
          <div class="acciones" style="margin:8px 0 0">${d.asiento_pendiente ? "" : '<button class="btn sec peq" data-bo="asiento">✏️ Corregir asiento y datos</button>'}${prod ? '<button class="btn sec peq" data-bo="productos">🧾 Corregir productos y valores</button>' : ""}${B.activo_id ? `<a class="btn sec peq" href="#/activos/${B.activo_id}/editar">🏗 Corregir los datos del activo</a>` : ""}<button class="btn rojo peq" data-bo="eliminar">🗑 Eliminar y registrarlo otra vez</button><button class="btn peq" data-bo="enviar">📤 Enviar este documento</button><a class="btn gris peq" href="#/borradores">Ver todos mis borradores</a></div></div>`);
      } else if (B.estado === "enviado" || B.estado === "sin_registro") {
        if (!B.propio) return;
        vista.insertAdjacentHTML("beforebegin", `<div class="bo-caja env no-imp" id="bocaja"><b>📤 ${B.enviado ? `Enviado el ${esc(B.enviado.slice(0, 16))}` : "Enviado"}.</b> <span class="ayuda">Si necesita corregir más de lo que le permiten sus ediciones, pídale al instructor un código.</span> <button class="btn gris peq" data-bo="codigo">🔓 Tengo un código</button></div>`);
      }
      $$("[data-bo]").forEach((b) => b.onclick = () => {
        const k = b.dataset.bo;
        if (k === "asiento") return intenta(() => editarDoc(d, p));
        if (k === "productos") return intenta(async () => {
          if (!S.m) await recargarMaestros();
          await window.CORR.rehacerDoc(d.id, { productos: S.m.productos, terceros: S.m.terceros, bancos: S.m.bancos.map((x) => ({ id: x.id, nombre: `${x.nombre} ${x.numero || ""}`.trim() })), cuentas: S.m.cuentas, lid: null },
            async () => { await recargarMaestros(); recargar(); });
        });
        if (k === "eliminar") {
          if (!confirm(`¿Eliminar ${d.numero}? Se borra con su asiento y se reversa lo que movió (inventario, saldos). Después regístrelo otra vez bien.`)) return;
          return intenta(async () => { await api(`documentos/${d.id}`, { method: "DELETE" }); toast(`${d.numero} eliminado. Regístrelo otra vez bien.`); await refrescar(); location.hash = "#/" + (LISTA_DE[d.tipo] || "borradores"); });
        }
        if (k === "enviar") return intenta(() => enviar([d.id], false, recargar));
        if (k === "codigo") return pedirCodigo(recargar);
      });
      return;
    }
    if (B.instructor) {
      const ac = $("#vista .acciones");
      if (!ac) return;
      const etq = B.dueno ? (B.estado === "borrador" ? '<span class="etq bo" title="El aprendiz todavía lo puede cambiar">📝 Borrador del aprendiz</span>' : B.estado === "enviado" ? `<span class="etq v" title="${esc(B.enviado || "")}">📤 Enviado</span>` : "") : "";
      ac.insertAdjacentHTML("beforeend", `<span id="bocaja" style="display:contents">${etq}${B.activo_id ? `<a class="btn sec" href="#/activos/${B.activo_id}/editar" title="Costo, vida útil, residual, método, fechas: rehace el asiento y recalcula las depreciaciones">🏗 Editar todo el activo</a>` : ""}${B.dueno ? '<button class="btn sec" id="bocodd">🔓 Código para corregir</button>' : ""}<button class="btn gris" id="bocomo" title="Qué botón usar para cada error">❓ Cómo corregir</button></span>`);
      $("#bocomo").onclick = comoCorregir;
      if ($("#bocodd")) $("#bocodd").onclick = () => intenta(() => darCodigo({ usuario_id: B.dueno.id, documento_id: d.id, numero: d.numero, libro_id: B.dueno.libro }, recargar));
    }
  };

  // ------------------------------------------------------------------ Errores y documentos por aprendiz: borradores, código y ayuda
  const err0 = RUTAS.errores;
  if (err0) RUTAS.errores = async (p) => {
    await err0(p);
    const uid = p[0] ? +p[0] : null;
    if (!uid || !esInstr()) return;
    const como = $(`.cr-der [data-como="${uid}"]`);
    if (como && !$("#bocoderr")) como.insertAdjacentHTML("afterend", '<button class="btn sec peq" id="bocoderr">🔓 Código para corregir</button><button class="btn gris peq" id="bocomoerr">❓ Cómo corregir</button>');
    if ($("#bocomoerr")) $("#bocomoerr").onclick = comoCorregir;
    let I;
    try { I = await api("instructor/borradores/" + uid); } catch (e) { return; }
    const libroAct = (() => { const a = $$(".cr-filtros a.btn:not(.sec)").find((x) => /#\/errores\/\d+\/\d+/.test(x.getAttribute("href") || "")); return a ? +a.getAttribute("href").split("/").pop() : (p[1] ? +p[1] : null); })();
    if ($("#bocoderr")) $("#bocoderr").onclick = () => intenta(() => darCodigo({ usuario_id: uid, libro_id: libroAct || (I.libros[0] || {}).id }, () => RUTAS.errores(p)));
    const est = I.estados || {};
    const nb = Object.values(est).filter((x) => x === "borrador").length;
    const sub = $(".cr-der .entre .sub");
    if (sub && nb && !$("#bonb")) sub.insertAdjacentHTML("beforeend", ` · <span class="etq bo" id="bonb">📝 ${nb} en borrador</span>`);
    const marcar = () => $$("#crdocs .cr-doc").forEach((c) => {
      const id = c.id.replace("crd-", "");
      if (est[id] === "borrador" && !c.querySelector(".etq.bo")) { c.classList.add("bo-es"); const cab = c.querySelector(".cab b"); if (cab) cab.insertAdjacentHTML("afterend", '<span class="etq bo" title="El aprendiz todavía no lo envía: lo puede cambiar">📝 Borrador</span>'); }
      if (est[id] === "enviado" && !c.querySelector(".etq.boe")) { const cab = c.querySelector(".cab b"); if (cab) cab.insertAdjacentHTML("afterend", '<span class="etq v boe">📤 Enviado</span>'); }
    });
    marcar();
    const cont = $("#crdocs");
    if (cont) new MutationObserver(marcar).observe(cont, { childList: true });
  };

  // ------------------------------------------------------------------ menú del aprendiz: «📝 Mis borradores»
  const ruta0 = ruta;
  ruta = async function () {
    const r = location.hash.replace(/^#\/?/, "").split("/")[0];
    if (r === "borradores" && S.estado && S.estado.usuario && S.estado.empresa && esAprendiz()) {
      try { await RUTAS.borradores([]); } catch (e) { marco("Error", `<div class="aviso mal">${esc(e.message)}</div>`); }
      window.scrollTo(0, 0);
      return;
    }
    return ruta0();
  };
  const menu0 = menu;
  menu = function () {
    let h = menu0();
    if (!esAprendiz() || !S.estado.empresa || h.includes('data-h="borradores"')) return h;
    const n = S.estado.borradores || 0;
    const link = `<a href="#/borradores" data-h="borradores">${typeof ic === "function" ? ic("contab") : ""}<span class="nt">📝 Mis borradores</span>${n ? ` <span class="etq a" style="margin-left:auto">${n}</span>` : ""}</a>`;
    const ini = h.match(/<a href="#\/" data-h="">[\s\S]*?<\/a>/);
    if (ini) h = h.replace(ini[0], ini[0] + link); else h += link;
    return h;
  };

  // aviso en las listas: tiene borradores sin enviar
  const marco0 = marco;
  marco = function (titulo, html) {
    marco0(titulo, html);
    if (esInstr() && $("#chkasap") && !$("#chkborr")) {   // Empresas: interruptor del borrador
      const t = $("#chkasap").closest(".tarjeta");
      t.insertAdjacentHTML("afterend", `<div class="tarjeta" style="border-color:var(--ambar)"><label style="display:flex;gap:10px;align-items:center;cursor:pointer;margin:0"><input type="checkbox" id="chkborr" ${S.estado.borrador_activo !== false ? "checked" : ""} style="width:auto;transform:scale(1.3)"> <b>Lo que registran los aprendices queda primero en borrador</b></label>
        <p class="ayuda" style="margin:6px 0 0">Marcado: el aprendiz puede corregir o eliminar sus documentos las veces que quiera, el sistema le muestra los posibles errores y él oprime <b>Enviar</b>. Ya enviado, solo tiene 2 ediciones; para más, usted le da un <b>🔓 código para corregir</b> (en el documento o en «Errores y documentos por aprendiz»). Desmarcado: lo nuevo se envía de una vez, como antes. Las ventas POS nunca quedan en borrador (la caja se corrige con devolución o la corrige usted).</p></div>`);
      $("#chkborr").onchange = (ev) => intenta(async () => { const r = await api("instructor/borrador_aprendiz", { method: "PUT", body: { activo: ev.target.checked } }); S.estado.borrador_activo = r.activo; toast(r.activo ? "Ahora lo de los aprendices queda en borrador hasta que lo envíen" : "Borrador apagado: lo nuevo se envía de una vez"); });
    }
    if (!esAprendiz()) return;
    const n = S.estado.borradores || 0, r = location.hash.replace(/^#\/?/, "").split("/")[0] || "";
    if (!n || !["", "ventas", "compras", "cobros", "pagos", "contabilidad", "traslados", "activos", "depreciacion", "inventario", "ajustes", "devoluciones", "ejercicios"].includes(r) || $("#boaviso")) return;
    const v = $("#vista");
    if (v) v.insertAdjacentHTML("afterbegin", `<div class="aviso no-imp" id="boaviso" style="display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between;border-color:var(--ambar)"><span>📝 Tiene <b>${n} documento${n === 1 ? "" : "s"} en borrador</b>. Revíselos y envíelos cuando estén bien.</span><a class="btn peq" href="#/borradores">Revisar y enviar</a></div>`);
  };

  // después de guardar algo nuevo, el contador del menú se actualiza
  const api0 = api;
  api = async function (url, opt = {}) {
    const r = await api0(url, opt);
    try {
      if (r && r.borrador && esAprendiz()) { S.estado.borradores = (S.estado.borradores || 0) + 1; menuRef(); }
    } catch (e) { /* nada */ }
    return r;
  };
})();

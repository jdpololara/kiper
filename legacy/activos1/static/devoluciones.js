/* ================================================================== Devolver al aprendiz para que él mismo corrija
   Compartido por Activos I y II (se carga de último en index.html).
   Instructor: «↩ Devolver a …» en cada documento de un aprendiz, en «Errores y documentos por aprendiz» y en
   «Revisión de aprendices» (un documento o todo un libro), con una observación. Pantalla «Devueltos a aprendices».
   Aprendiz: «Por corregir» en el Aula Contable, aviso en el inicio y en el documento; puede editar, rehacer o eliminar
   lo devuelto y luego oprime «Ya lo corregí». */
(function () {
  if (!document.getElementById("css-dev")) {
    const st = document.createElement("style");
    st.id = "css-dev";
    st.textContent = `
.dev-caja{border:2px solid var(--rojo,#c0392b);background:#fff5f4;border-radius:12px;padding:12px 14px;margin:0 0 14px}
.dev-caja.esperando{border-color:var(--ambar,#d99a1e);background:#fff9ec}
.dev-caja.ok{border-color:var(--verde,#178a80);background:#eef8f6}
.dev-caja h3{margin:0 0 6px;font-size:16px}
.dev-obs{white-space:pre-wrap;font-size:15px;background:#fff;border-radius:8px;padding:8px 10px;border:1px solid rgba(0,0,0,.08);margin:6px 0}
.dev-hist{margin:6px 0 0;padding-left:18px;font-size:12.5px;color:var(--suave,#667)}
.dev-hist li{margin:2px 0}
.dev-frases{display:flex;flex-wrap:wrap;gap:6px;margin:6px 0}
.dev-frases button{font-size:12px;padding:3px 9px}
.dev-tarj{border:1px solid var(--borde,#dde);border-radius:12px;padding:12px 14px;margin:0 0 10px;background:var(--blanco,#fff)}
.dev-tarj .cab{display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between}
.dev-filtros{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin:8px 0 12px}
.dev-filtros .sel{outline:2px solid var(--verde,#178a80)}
.etq.dev-r{background:#fde4e1;color:#a3261a}.etq.dev-a{background:#fff1cf;color:#7a5410}.etq.dev-v{background:#dff3ee;color:#0f6b5f}
.cr-doc.dev-marca{box-shadow:inset 4px 0 0 var(--rojo,#c0392b)}
@media print{.dev-caja .acciones,.dev-frases{display:none}}`;
    document.head.appendChild(st);
  }

  const ESTADO = { por_corregir: ["Por corregir", "dev-r"], corregido: ["Corregido · esperando revisión", "dev-a"], aceptada: ["Quedó bien", "dev-v"] };
  const etqEstado = (e) => `<span class="etq ${(ESTADO[e] || ["", ""])[1]}">${(ESTADO[e] || [e])[0]}</span>`;
  const FRASES = ["Revise las cuentas del asiento", "El valor no coincide con el enunciado", "Revise el IVA", "Revise la fecha", "El tercero no es el correcto",
    "La forma de pago no es la correcta (efectivo, banco o crédito)", "Está repetido: elimínelo", "Faltan productos o cantidades", "Revise los saldos iniciales"];
  const ACC = { devuelto: "↩ Devuelto", corregido: "✅ Dijo que corrigió", aceptado: "👍 Quedó bien", sigue: "✏️ Siguió corrigiendo", cambio: "📝" };
  const hist = (H) => H && H.length ? `<ul class="dev-hist">${H.map((h) => `<li><b>${esc(h.fecha.slice(0, 16))}</b> · ${esc(h.quien)} · ${ACC[h.accion] || esc(h.accion)}${h.texto ? ": " + esc(h.texto) : ""}</li>`).join("")}</ul>` : "";
  const esAprendiz = () => S.estado && S.estado.usuario && !esInstr();

  async function refrescar() { try { const n = await (await fetch("api/estado")).json(); if (n.usuario) S.estado = n; } catch (e) { /* sin red */ } }

  // ------------------------------------------------------------------ ventana para devolver
  // o = { documento_id | libro_id | usuario_id, titulo, aprendiz, libros (opcional: [{id,nombre,docs}]), previa }
  function devolver(o, listo) {
    modal(`<h2 style="margin-top:0">↩ Devolver para corregir</h2>
      <p>Se le devuelve a <b>${esc(o.aprendiz || "el aprendiz")}</b>: <b>${esc(o.titulo || "")}</b></p>
      ${o.libros && o.libros.length ? `<div class="campo"><label>¿Qué libro?</label><select id="devlib">${o.libros.map((l) => `<option value="${l.id}">${esc(l.nombre)} (${l.docs} documentos)</option>`).join("")}</select></div>` : ""}
      <div class="campo"><label>¿Qué debe corregir? (el aprendiz lo lee tal cual)</label><textarea id="devobs" rows="4" style="width:100%" placeholder="Ej.: La compra fue a crédito, no en efectivo. Corrija la forma de pago y el asiento.">${esc(o.previa || "")}</textarea></div>
      <div class="dev-frases">${FRASES.map((f) => `<button class="btn gris peq" data-frase="${esc(f)}">${esc(f)}</button>`).join("")}</div>
      <p class="ayuda">Mientras esté «por corregir», el aprendiz podrá ${o.documento_id ? "editar, rehacer o eliminar <b>este documento</b>" : "editar, rehacer o eliminar <b>los documentos de ese libro</b>"}. Cuando termine, le aparecerá a usted en «Devueltos a aprendices» para revisarlo.</p>
      <div class="acciones"><button class="btn" id="devok">↩ Devolver</button><button class="btn gris" onclick="cerrarModal()">Cancelar</button></div>`);
    $$("[data-frase]").forEach((b) => b.onclick = () => { const t = $("#devobs"); t.value = (t.value.trim() ? t.value.trim() + "\n" : "") + b.dataset.frase + "."; t.focus(); });
    $("#devobs").focus();
    $("#devok").onclick = () => intenta(async () => {
      const body = { observacion: $("#devobs").value };
      if (o.documento_id) body.documento_id = o.documento_id;
      else if ($("#devlib")) body.libro_id = +$("#devlib").value;
      else if (o.libro_id) body.libro_id = o.libro_id;
      else body.usuario_id = o.usuario_id;
      const r = await api("devoluciones", { body });
      cerrarModal(); toast(`Devuelto a ${r.aprendiz}. Lo verá en «Por corregir».`);
      if (listo) await listo();
    });
  }
  function accionInstr(id, accion, listo, previa) {
    if (accion === "devolver") {
      modal(`<h2 style="margin-top:0">↩ Devolver otra vez</h2><div class="campo"><label>¿Qué le falta corregir?</label><textarea id="devobs2" rows="4" style="width:100%">${esc(previa || "")}</textarea></div>
        <div class="dev-frases">${FRASES.map((f) => `<button class="btn gris peq" data-frase="${esc(f)}">${esc(f)}</button>`).join("")}</div>
        <div class="acciones"><button class="btn" id="devok2">↩ Devolver</button><button class="btn gris" onclick="cerrarModal()">Cancelar</button></div>`);
      $$("[data-frase]").forEach((b) => b.onclick = () => { const t = $("#devobs2"); t.value = (t.value.trim() ? t.value.trim() + "\n" : "") + b.dataset.frase + "."; });
      $("#devok2").onclick = () => intenta(async () => { await api(`instructor/devoluciones/${id}`, { body: { accion, observacion: $("#devobs2").value } }); cerrarModal(); toast("Devuelto otra vez"); await refrescar(); if (listo) await listo(); });
      return;
    }
    if (accion === "borrar" && !confirm("¿Quitar esta devolución? El aprendiz deja de verla (lo que ya corrigió se queda).")) return;
    intenta(async () => { await api(`instructor/devoluciones/${id}`, { body: { accion } }); toast(accion === "aceptar" ? "Marcado como bien corregido" : "Devolución quitada"); await refrescar(); if (listo) await listo(); });
  }
  function yaCorregi(id, listo) {
    modal(`<h2 style="margin-top:0">✅ Ya lo corregí</h2><p>El instructor lo revisará. Si quiere, cuéntele qué cambió.</p>
      <textarea id="devres" rows="3" style="width:100%" placeholder="Ej.: Cambié la forma de pago a crédito y corregí el asiento."></textarea>
      <div class="acciones"><button class="btn" id="devlisto">Enviar al instructor</button><button class="btn gris" onclick="cerrarModal()">Cancelar</button></div>`);
    $("#devlisto").onclick = () => intenta(async () => { await api(`devoluciones/${id}/listo`, { body: { respuesta: $("#devres").value } }); cerrarModal(); toast("Listo. El instructor lo revisará."); await refrescar(); if (listo) await listo(); });
  }
  window.DEV = { devolver, accionInstr, yaCorregi };

  // ------------------------------------------------------------------ vista del documento
  const LISTA_DE = { FV: "ventas", POS: "ventas", FC: "compras", RC: "cobros", CE: "pagos", CONS: "traslados" };
  const doc0 = RUTAS.doc;
  if (doc0) RUTAS.doc = async (p) => {
    await doc0(p);
    const d = await api("documentos/" + p[0]);
    const vista = $("#vista .doc-imp");
    if (!vista) return;
    const V = d.devolucion, recargar = () => RUTAS.doc(p);
    // instructor: botón para devolver
    if (d.dev_dueno && !$("#bdevol")) {
      const ac = $("#vista .acciones");
      const mismo = V && V.documento_id === d.id;
      if (ac) ac.insertAdjacentHTML("beforeend", `<button class="btn ${mismo ? "gris" : "sec"}" id="bdevol" title="El aprendiz lo corrige él mismo">↩ ${mismo ? "Devolver otra vez" : "Devolver a " + esc(d.dev_dueno.nombre.split(" ")[0])}</button>`);
      $("#bdevol").onclick = () => devolver({ documento_id: d.id, titulo: `${d.numero}`, aprendiz: d.dev_dueno.nombre, previa: V && V.documento_id === d.id ? V.observacion : "" }, recargar);
    }
    if (!V) return;
    const todoLibro = !V.documento_id;
    let html = "";
    if (d.dev_dueno) {  // instructor
      html = `<div class="dev-caja ${V.estado === "corregido" ? "esperando" : ""} no-imp"><h3>↩ ${todoLibro ? "Devolvió todo este libro" : "Devolvió este documento"} a ${esc(d.dev_dueno.nombre)} ${etqEstado(V.estado)}</h3>
        <div class="dev-obs">${esc(V.observacion)}</div>${V.respuesta && V.estado === "corregido" ? `<p><b>El aprendiz dice:</b> ${esc(V.respuesta)}</p>` : ""}
        <div class="acciones" style="margin:6px 0 0">${V.estado === "corregido" ? `<button class="btn peq" data-devi="aceptar">👍 Quedó bien</button>` : ""}<button class="btn sec peq" data-devi="devolver">↩ Devolver otra vez</button><button class="btn gris peq" data-devi="borrar">Quitar la devolución</button></div>
        <details><summary class="ayuda">Historial</summary>${hist(V.historial)}</details></div>`;
    } else {  // aprendiz
      const puedeProd = d.dev_puede && ["FV", "POS", "FC"].includes(d.tipo) && d.estado === "activo" && window.CORR && window.CORR.rehacerDoc;
      html = `<div class="dev-caja ${V.estado === "corregido" ? "esperando" : ""} no-imp"><h3>↩ El instructor le devolvió ${todoLibro ? "este libro" : "este documento"} para que lo corrija ${etqEstado(V.estado)}</h3>
        <div class="dev-obs">${esc(V.observacion)}</div>
        ${V.estado === "por_corregir" ? `<p class="ayuda" style="margin:4px 0">Corrija lo que le indicó el instructor. Puede cambiar el asiento, ${puedeProd ? "los productos y valores, " : ""}o eliminar el documento y registrarlo otra vez bien. Al terminar oprima <b>«Ya lo corregí»</b>.</p>
          <div class="acciones" style="margin:6px 0 0">${d.asiento_pendiente ? "" : '<button class="btn sec peq" data-deva="asiento">✏️ Corregir el asiento y los datos</button>'}${puedeProd ? '<button class="btn sec peq" data-deva="productos">🧾 Corregir productos y valores</button>' : ""}<button class="btn rojo peq" data-deva="eliminar">🗑 Eliminar para registrarlo otra vez</button><button class="btn peq" data-deva="listo">✅ Ya lo corregí</button></div>`
        : `<p style="margin:4px 0">Usted ya dijo que lo corrigió. El instructor lo está revisando.</p><div class="acciones" style="margin:6px 0 0"><button class="btn gris peq" data-deva="seguir">✏️ Seguir corrigiendo</button></div>`}
        <details><summary class="ayuda">Historial</summary>${hist(V.historial)}</details></div>`;
    }
    vista.insertAdjacentHTML("beforebegin", html);
    $$("[data-devi]").forEach((b) => b.onclick = () => accionInstr(V.id, b.dataset.devi, recargar, V.observacion));
    $$("[data-deva]").forEach((b) => b.onclick = () => {
      const k = b.dataset.deva;
      if (k === "asiento") return editarDoc(d, p);
      if (k === "productos") return intenta(async () => {
        if (!S.m) await recargarMaestros();
        await window.CORR.rehacerDoc(d.id, { productos: S.m.productos, terceros: S.m.terceros, bancos: S.m.bancos.map((x) => ({ id: x.id, nombre: `${x.nombre} ${x.numero || ""}`.trim() })), cuentas: S.m.cuentas, lid: null },
          async () => { await recargarMaestros(); RUTAS.doc(p); });
      });
      if (k === "eliminar") {
        if (!confirm(`¿Eliminar ${d.numero}? Se borra con su asiento${d.estado === "activo" ? " y se reversa lo que movió (inventario, saldos)" : ""}. Después regístrelo otra vez bien.`)) return;
        return intenta(async () => { await api(`documentos/${d.id}`, { method: "DELETE" }); toast(`${d.numero} eliminado. Ahora regístrelo otra vez bien.`); location.hash = "#/" + (LISTA_DE[d.tipo] || "porcorregir"); });
      }
      if (k === "listo") return yaCorregi(V.id, async () => { RUTAS.doc(p); });
      if (k === "seguir") return intenta(async () => { await api(`devoluciones/${V.id}/seguir`, { body: {} }); await refrescar(); RUTAS.doc(p); });
    });
  };

  // ------------------------------------------------------------------ pantalla: Por corregir (aprendiz) / Devueltos a aprendices (instructor)
  let FIL = "abiertas", BUS = "";
  function tarjeta(v, instr) {
    const que = v.documento_id ? (v.doc_borrado ? `${esc(v.titulo)} <span class="etq">eliminado</span>` : `<b>${esc(v.doc_numero)}</b> <span class="ayuda">${esc(v.titulo.split(" · ")[1] || "")}</span>${v.doc_estado === "anulado" ? ' <span class="etq r">anulado</span>' : ""}`) : `<b>${esc(v.titulo)}</b>`;
    const ir = !v.documento_id || !v.doc_borrado;
    return `<div class="dev-tarj"><div class="cab"><div>${instr ? `<b>${esc(v.aprendiz)}</b> <span class="ayuda">· ${esc(v.empresa)}${v.ficha ? " · " + esc(v.ficha) : ""}</span><br>` : ""}${que} <span class="ayuda">· ${esc(v.libro)}${v.doc_fecha ? " · " + esc(v.doc_fecha) : ""}${v.doc_total ? " · " + $m(v.doc_total) : ""}</span></div><div>${etqEstado(v.estado)}</div></div>
      <div class="dev-obs">${esc(v.observacion)}</div>
      ${v.respuesta && v.estado !== "por_corregir" ? `<p style="margin:4px 0"><b>${instr ? "El aprendiz dice" : "Usted escribió"}:</b> ${esc(v.respuesta)}</p>` : ""}
      <div class="acciones" style="margin:6px 0 0">${instr
        ? `${v.estado === "corregido" ? `<button class="btn peq" data-dvi="aceptar" data-id="${v.id}">👍 Quedó bien</button>` : ""}${v.estado !== "aceptada" ? `<button class="btn sec peq" data-dvi="devolver" data-id="${v.id}">↩ Devolver otra vez</button>` : `<button class="btn gris peq" data-dvi="devolver" data-id="${v.id}">↩ Volver a devolver</button>`}
           <a class="btn gris peq" href="#/errores/${v.usuario_id}/${v.libro_id}">🔎 Ver sus documentos</a><button class="btn gris peq" data-dvi="borrar" data-id="${v.id}">Quitar</button>`
        : `${ir && v.estado !== "aceptada" ? `<button class="btn sec peq" data-dva="abrir" data-id="${v.id}">${v.documento_id ? "📄 Abrir el documento" : "📒 Ir a ese libro"}</button>` : ""}${v.estado === "por_corregir" ? `<button class="btn peq" data-dva="listo" data-id="${v.id}">✅ Ya lo corregí</button>` : ""}${v.estado === "corregido" ? `<button class="btn gris peq" data-dva="seguir" data-id="${v.id}">✏️ Seguir corrigiendo</button>` : ""}`}</div>
      <details><summary class="ayuda">Historial</summary>${hist(v.historial)}</details></div>`;
  }

  RUTAS.porcorregir = async () => {
    const instr = esInstr();
    const L = await api(instr ? "instructor/devoluciones" : "devoluciones");
    const filtrar = () => L.filter((v) => (FIL === "abiertas" ? v.estado !== "aceptada" : FIL === "todas" ? true : v.estado === FIL)
      && (!BUS || `${v.aprendiz} ${v.empresa} ${v.titulo} ${v.observacion} ${v.doc_numero || ""}`.toLowerCase().includes(BUS.toLowerCase())));
    const n = (e) => L.filter((v) => v.estado === e).length;
    const pintar = () => { const F = filtrar(); $("#devlista").innerHTML = F.length ? F.map((v) => tarjeta(v, instr)).join("") : `<div class="aviso">${instr ? "No hay nada con este filtro." : "🎉 No tiene nada por corregir."}</div>`; };
    const titulo = instr ? "Devueltos a aprendices" : "Por corregir";
    marco(titulo, `<h1>${titulo}</h1><p class="sub">${instr
      ? "Lo que usted les devolvió a los aprendices para que ellos mismos lo corrijan. Arriba salen los que ya dicen que corrigieron: ábralos, revíselos y márquelos «Quedó bien» o devuélvalos otra vez. Para devolver algo nuevo, abra el documento del aprendiz (o «Errores y documentos por aprendiz», o «Revisión de aprendices») y oprima «↩ Devolver»."
      : "El instructor revisó su trabajo y le devolvió esto para que usted lo corrija. Abra cada uno, corríjalo y oprima «Ya lo corregí»."}</p>
      <div class="dev-filtros">${[["abiertas", `Pendientes (${n("por_corregir") + n("corregido")})`], ["corregido", `${instr ? "Para revisar" : "Esperando revisión"} (${n("corregido")})`], ["por_corregir", `Por corregir (${n("por_corregir")})`], ["aceptada", `Quedaron bien (${n("aceptada")})`], ["todas", "Todas"]]
        .map(([k, t]) => `<button class="btn gris peq ${FIL === k ? "sel" : ""}" data-devf="${k}">${t}</button>`).join("")}${instr ? `<input id="devbus" placeholder="Buscar aprendiz, documento…" value="${esc(BUS)}" style="max-width:240px">` : ""}</div>
      <div id="devlista"></div>`);
    if (instr) $$(".barra .chip, #sellibro").forEach((x) => x.remove());
    pintar();
    $$("[data-devf]").forEach((b) => b.onclick = () => { FIL = b.dataset.devf; $$("[data-devf]").forEach((x) => x.classList.toggle("sel", x === b)); pintar(); });
    if ($("#devbus")) $("#devbus").oninput = (ev) => { BUS = ev.target.value; pintar(); };
  };
  document.addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-dvi],[data-dva]");
    if (!b) return;
    ev.preventDefault();
    const id = +b.dataset.id, volver = () => RUTAS.porcorregir();
    if (b.dataset.dvi) {
      const prev = b.closest(".dev-tarj") && b.closest(".dev-tarj").querySelector(".dev-obs");
      return accionInstr(id, b.dataset.dvi, volver, prev ? prev.textContent : "");
    }
    const k = b.dataset.dva;
    if (k === "listo") return yaCorregi(id, volver);
    if (k === "seguir") return intenta(async () => { await api(`devoluciones/${id}/seguir`, { body: {} }); await refrescar(); volver(); });
    if (k === "abrir") return intenta(async () => {
      const r = await api(`devoluciones/${id}/abrir`, { body: {} });
      S.estado = await (await fetch("api/estado")).json();
      try { S.m = await api("maestros"); } catch (e) { /* sigue */ }
      if (location.hash === r.ir) ruta(); else location.hash = r.ir;
      if (r.ir === "#/") toast("Ya está en ese libro. Abra los documentos que deba corregir.");
    });
  });

  // el instructor ve su pantalla desde la vista general (sin estar dentro de una empresa)
  const ruta0 = ruta;
  ruta = async function () {
    const r = location.hash.replace(/^#\/?/, "").split("/")[0];
    if (r === "porcorregir" && S.estado && S.estado.usuario && (esInstr() || S.estado.empresa)) {
      try { await RUTAS.porcorregir([]); } catch (e) { marco("Error", `<div class="aviso mal">${esc(e.message)}</div>`); }
      window.scrollTo(0, 0);
      return;
    }
    return ruta0();
  };

  // ------------------------------------------------------------------ menú
  const menu0 = menu;
  menu = function () {
    let h = menu0();
    if (!S.estado || !S.estado.usuario) return h;
    if (esInstr()) {
      const n = S.estado.dev_revisar || 0;
      const link = `<a href="#/porcorregir" data-h="porcorregir" class="nsub-a"><span class="nt">↩ Devueltos a aprendices</span>${n ? ` <span class="etq a" style="margin-left:auto">${n}</span>` : ""}</a>`;
      const m = h.match(/<a href="#\/revision"[^>]*>[\s\S]*?<\/a>/);
      if (m && !h.includes('data-h="porcorregir"')) h = h.replace(m[0], m[0] + link);
    } else if (S.estado.empresa) {
      const n = S.estado.por_corregir || 0;
      const link = `<a href="#/porcorregir" data-h="porcorregir">${typeof ic === "function" ? ic("contab") : ""}<span class="nt">↩ Por corregir</span>${n ? ` <span class="etq r" style="margin-left:auto">${n}</span>` : ""}</a>`;
      const ini = h.match(/<a href="#\/" data-h="">[\s\S]*?<\/a>/);
      if (n && ini) h = h.replace(ini[0], ini[0] + link);  // con algo por corregir: a la vista, debajo de Inicio
      else if (h.includes('data-g="aula"')) h = h.replace(/(<div class="naula ngrp" data-g="aula">[\s\S]*?<div class="nsub">)/, "$1" + link);
      else h += link;
    }
    return h;
  };

  // ------------------------------------------------------------------ aviso al aprendiz (inicio, ejercicios y lista de documentos)
  const marco0 = marco;
  marco = function (titulo, html) {
    marco0(titulo, html);
    if (!esAprendiz()) return;
    const n = S.estado.por_corregir || 0, r = location.hash.replace(/^#\/?/, "").split("/")[0] || "";
    if (!n || !["", "ejercicios", "ventas", "compras", "cobros", "pagos", "contabilidad", "pendientes"].includes(r) || $("#devaviso")) return;
    const v = $("#vista");
    if (v) v.insertAdjacentHTML("afterbegin", `<div class="aviso mal no-imp" id="devaviso" style="display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between"><span>↩ El instructor le devolvió <b>${n} ${n === 1 ? "cosa" : "cosas"}</b> para que usted ${n === 1 ? "la corrija" : "las corrija"}.</span><a class="btn peq" href="#/porcorregir">Ver qué debo corregir</a></div>`);
  };

  // ------------------------------------------------------------------ Revisión de aprendices: devolver y ver lo devuelto
  const rev0 = RUTAS.revision;
  if (rev0) RUTAS.revision = async (p) => {
    await rev0(p);
    const uid = p[0] ? +p[0] : null;
    if (!uid || !esInstr()) return;
    const fila = $(".prv-der .tarjeta .acciones");
    const nombre = ($(".prv-ap.act span") || {}).textContent || "el aprendiz";
    if (fila && !$("#bdevrev")) fila.insertAdjacentHTML("beforeend", `<button class="btn sec peq" id="bdevrev">↩ Devolver para corregir</button>`);
    if ($("#bdevrev")) $("#bdevrev").onclick = () => intenta(async () => {
      const libros = await api("instructor/devoluciones/libros/" + uid);
      if (!libros.length) throw new Error("Este aprendiz todavía no ha entrado a sus libros");
      devolver({ usuario_id: uid, titulo: "todo un libro (taller general o práctica)", aprendiz: nombre.trim(), libros }, () => RUTAS.revision(p));
    });
    const L = await api("instructor/devoluciones?usuario_id=" + uid);
    const ab = L.filter((v) => v.estado !== "aceptada");
    const der = $(".prv-der");
    if (der && L.length && !$("#devrev")) {
      const t = der.querySelector(".tarjeta");
      const html = `<details class="tarjeta" id="devrev" ${ab.length ? "open" : ""}><summary><b>↩ Devuelto para corregir</b> · ${ab.length} pendiente(s) de ${L.length}</summary>${L.map((v) => tarjeta(v, true)).join("")}</details>`;
      if (t) t.insertAdjacentHTML("afterend", html); else der.insertAdjacentHTML("afterbegin", html);
    }
  };

  // ------------------------------------------------------------------ Errores y documentos por aprendiz: «↩ Devolver» en cada documento
  let ERR_DEV = {}, ERR_UID = null;
  function marcarErrores() {
    $$("#crdocs .cr-doc").forEach((c) => {
      const id = +c.id.replace("crd-", "");
      const acc = c.querySelector(".acc");
      const v = ERR_DEV[id];
      c.classList.toggle("dev-marca", !!v);
      if (acc && !acc.querySelector("[data-devd]")) acc.insertAdjacentHTML("afterbegin", `${v ? etqEstado(v.estado) + " " : ""}<button class="btn sec peq" data-devd="${id}" title="Que el aprendiz lo corrija él mismo">↩ ${v ? "Devolver otra vez" : "Devolver"}</button>`);
    });
  }
  const err0 = RUTAS.errores;
  if (err0) {
    RUTAS.errores = async (p) => {
      await err0(p);
      const uid = p[0] ? +p[0] : null;
      if (!uid) return;
      ERR_UID = uid; ERR_DEV = {};
      const L = await api("instructor/devoluciones?usuario_id=" + uid);
      L.filter((v) => v.estado !== "aceptada").forEach((v) => { if (v.documento_id) ERR_DEV[v.documento_id] = v; });
      const cab = $(".cr-der .entre .acciones");
      const lib = L.filter((v) => !v.documento_id && v.estado !== "aceptada");
      if (cab && !$("#bdeverr")) cab.insertAdjacentHTML("beforeend", `<button class="btn sec peq" id="bdeverr">↩ Devolver todo el libro</button>`);
      if ($("#bdeverr")) $("#bdeverr").onclick = () => intenta(async () => {
        const libros = await api("instructor/devoluciones/libros/" + uid);
        const nombre = ($(".cr-der h2") || {}).textContent || "";
        devolver({ usuario_id: uid, titulo: "todo un libro", aprendiz: nombre, libros }, () => RUTAS.errores(p));
      });
      const docs = $("#crdocs");
      if (docs) {
        marcarErrores();
        new MutationObserver(() => marcarErrores()).observe(docs, { childList: true });
        if (lib.length || Object.keys(ERR_DEV).length) docs.closest(".tarjeta").insertAdjacentHTML("beforebegin", `<div class="aviso no-imp">↩ Tiene ${Object.keys(ERR_DEV).length} documento(s)${lib.length ? ` y ${lib.length} libro(s)` : ""} devuelto(s) a este aprendiz sin cerrar. <a href="#/porcorregir">Ver «Devueltos a aprendices»</a></div>`);
      }
    };
  }
  document.addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-devd]");
    if (!b) return;
    ev.preventDefault(); ev.stopPropagation();
    const id = +b.dataset.devd, c = b.closest(".cr-doc"), v = ERR_DEV[id];
    const num = c ? (c.querySelector(".cab b") || {}).textContent : "";
    devolver({ documento_id: id, titulo: num, aprendiz: ($(".cr-der h2") || {}).textContent || "", previa: v ? v.observacion : "" }, async () => {
      const y = window.scrollY; await RUTAS.errores(location.hash.replace(/^#\/?/, "").split("/").slice(1)); window.scrollTo(0, y);
    });
  }, true);
})();

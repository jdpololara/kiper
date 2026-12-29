// v1.62 · El instructor revisa y corrige las conciliaciones de los aprendices y ve por qué un arqueo tiene diferencia.
// Pantallas: #/conc_rev (todas las conciliaciones de la ficha) y #/conc_rev/<libro>/<banco>/<periodo> (errores paso por paso).
(function () {
  const PN = { punteo: "Punteo", clasificar: "Partidas", estado: "Estado", asiento: "Asiento", verificar: "Verificación" };
  const PASOS = ["punteo", "clasificar", "estado", "asiento", "verificar"];
  const fhr = (s) => (s ? String(s).replace("T", " ").slice(0, 16) : "");
  const mes = (p) => (typeof nomMes === "function" ? nomMes(p) : p);

  // ------------------------------------------------------------------ abrir el libro del aprendiz y su conciliación
  async function abrirEnSuLibro(lid, bid, per) {
    await api("instructor/conc_rev/abrir", { body: { libro: lid } });
    location.hash = `#/conciliacion/${bid}/${per}`;
    await iniciar();
  }
  async function accion(R, acc, extra) {
    await api("instructor/conc_rev/accion", { body: Object.assign({ libro: R.libro_id, banco_id: R.banco_id, periodo: R.periodo, accion: acc }, extra || {}) });
  }
  function ventanaObs(R, titulo, listo, conReabrir) {
    modal(`<h3 style="margin-top:0">${esc(titulo)}</h3>
      <p class="ayuda">Escriba qué debe corregir ${esc(R.aprendiz)}. Le aparece arriba de su conciliación y en «Por corregir». La conciliación queda abierta para que la arregle.</p>
      <textarea id="crobstx" rows="5" style="width:100%" placeholder="Ejemplo: En el punteo marcó la comisión del datáfono; esa es una nota débito, no se marca.">${esc((R.obs && R.obs.texto) || "")}</textarea>
      <div class="acciones"><button class="btn" id="crobsok">${conReabrir ? "Reabrir y devolver" : "Enviar al aprendiz"}</button><button class="btn gris" onclick="cerrarModal()">Cancelar</button></div>`);
    $("#crobsok").onclick = () => intenta(async () => {
      const obs = $("#crobstx").value.trim();
      if (obs.length < 3 && !conReabrir) return toast("Escriba la observación", true);
      await accion(R, conReabrir ? "reabrir" : "observacion", { obs });
      cerrarModal(); toast(conReabrir ? "Conciliación reabierta" : "Observación enviada"); listo();
    });
  }

  // ------------------------------------------------------------------ lista de toda la ficha
  async function lista() {
    const D = await api("instructor/conc_rev" + (S._crFicha ? "?ficha=" + S._crFicha : ""));
    const F = D.filas;
    const grupos = {};
    F.forEach((f) => { const k = `${f.grupo} · ${f.libro} · ${f.banco} · ${mes(f.periodo)}`; (grupos[k] = grupos[k] || []).push(f); });
    const celda = (p) => p.ok ? `<span class="etq v" title="${p.por_instr ? "Dado por bueno por el instructor" : "Lo hizo bien"}">✔${p.por_instr ? " 👤" : ""}</span>`
      : p.intentos ? `<span class="etq r">${p.malos ? p.malos + " mal" : "en curso"}</span><div class="ayuda">${p.intentos} int.</div>` : "—";
    marco("Conciliaciones de aprendices", `<div class="entre"><div><h1>Conciliaciones de los aprendices</h1>
      <p class="sub">Todas las conciliaciones bancarias de la ficha, aprendiz por aprendiz (taller y prácticas). Entre a «Revisar» para ver <b>qué tiene mal y por qué</b>, y corregirlo.</p></div>
      <div class="acciones"><select id="crfi" style="width:auto">${D.fichas.map((f) => `<option value="${f.id}" ${f.id === D.ficha ? "selected" : ""}>${esc(f.nombre)}</option>`).join("")}</select>
      <a class="btn gris" href="#/guia_conc">📘 Guía: cómo corregir</a></div></div>
      <div class="acciones"><input id="crbus" placeholder="Buscar aprendiz…" style="width:220px"><label class="ayuda" style="display:inline-flex;align-items:center;gap:6px;width:auto"><input type="checkbox" id="crsolo" style="width:auto;margin:0"> Solo las que tienen algo mal o sin terminar</label></div>
      ${F.length ? Object.entries(grupos).map(([k, L]) => `<div class="tarjeta crg"><h3 style="margin-top:0">${esc(k)}</h3><div class="tabla-env"><table>
        <tr><th>Aprendiz</th>${PASOS.map((p) => `<th style="text-align:center">${PN[p]}</th>`).join("")}<th>Estado</th><th>Ajuste</th><th></th></tr>
        ${L.map((f) => `<tr class="crf" data-n="${esc(f.aprendiz.toLowerCase())}" data-mal="${f.hechos < 5 ? 1 : 0}"><td><b>${esc(f.aprendiz)}</b>${f.obs ? ' <span class="etq a" title="Tiene una observación suya">✉</span>' : ""}</td>
          ${PASOS.map((p) => `<td style="text-align:center">${celda(f.pasos[p])}</td>`).join("")}
          <td>${f.estado === "cerrada" ? '<span class="etq v">cerrada</span>' : f.empezo ? '<span class="etq a">abierta</span>' : '<span class="ayuda">sin empezar</span>'}</td>
          <td>${f.nb_numero ? esc(f.nb_numero) : "—"}</td>
          <td style="white-space:nowrap"><a class="btn peq" href="#/conc_rev/${f.libro_id}/${f.banco_id}/${f.periodo}">🔎 Revisar</a></td></tr>`).join("")}</table></div></div>`).join("")
        : '<div class="tarjeta"><p>Todavía no hay extractos publicados en los libros de los aprendices de esta ficha. Publique el extracto en «Extractos bancarios» (de la empresa o de la práctica).</p></div>'}`);
    $("#crfi").onchange = () => { S._crFicha = +$("#crfi").value; lista(); };
    const filtra = () => { const q = $("#crbus").value.toLowerCase(), solo = $("#crsolo").checked;
      $$(".crf").forEach((tr) => tr.style.display = (!q || tr.dataset.n.includes(q)) && (!solo || tr.dataset.mal === "1") ? "" : "none");
      $$(".crg").forEach((g) => g.style.display = [...g.querySelectorAll(".crf")].some((tr) => tr.style.display !== "none") ? "" : "none"); };
    $("#crbus").oninput = filtra; $("#crsolo").onchange = filtra;
  }

  // ------------------------------------------------------------------ detalle: errores paso por paso
  async function detalle(lid, bid, per) {
    const R = await api(`instructor/conc_rev/detalle?libro=${lid}&banco_id=${bid}&periodo=${per}`);
    const re = () => detalle(lid, bid, per);
    const P = R.pasos;
    const okb = (b) => b ? '<span class="etq v">✔ bien</span>' : '<span class="etq r">✘ mal</span>';
    const botones = (k) => `<div class="acciones no-imp" style="margin:8px 0 0">
      ${P[k].ok ? `<button class="btn gris peq" data-cr="desaprobar" data-p="${k}">Quitar el visto bueno</button>` : `<button class="btn sec peq" data-cr="aprobar" data-p="${k}" title="Lo deja como correcto aunque tenga errores">👍 Dar por bueno</button>`}
      <button class="btn gris peq" data-cr="respuesta" data-p="${k}" title="Escribe la respuesta correcta en el trabajo del aprendiz">✍ Poner la respuesta correcta</button></div>`;
    const cab = (k, titulo, nmal) => `<div class="entre"><h3 style="margin:0">${titulo}</h3><span>${P[k].ok ? `<span class="etq v">✔ ${P[k].por_instr ? "dado por bueno por usted" : "aprobado"}</span>` : P[k].intentos ? `<span class="etq r">${nmal ? nmal + " error(es)" : "no aprobado"}</span>` : '<span class="ayuda">no lo ha revisado</span>'} <span class="ayuda">${P[k].intentos} intento(s)</span></span></div>`;
    const p1 = R.punteo, p2 = R.clasificar.filter((x) => !x.bien), p3 = R.estado_c.filter((x) => !x.bien);
    marco("Revisar conciliación", `<div class="acciones no-imp"><a class="btn gris" href="#/conc_rev">← Todas las conciliaciones</a></div>
      <div class="entre"><div><h1>${esc(R.aprendiz)} · conciliación ${esc(R.banco)} · ${esc(mes(R.periodo))}</h1>
      <p class="sub">${esc(R.empresa)} · ${esc(R.libro)} · ${R.estado === "cerrada" ? '<span class="etq v">cerrada</span>' : '<span class="etq a">abierta</span>'}${R.actualizado ? " · último cambio " + esc(fhr(R.actualizado)) : ""}</p></div>
      <div class="acciones no-imp"><button class="btn" id="crabr">✏️ Corregir en su pantalla</button>
        ${R.estado === "cerrada" ? '<button class="btn sec" id="crreab">🔓 Reabrir y devolver</button>' : '<button class="btn sec" id="crcer">🔒 Cerrar la conciliación</button>'}
        <button class="btn gris" id="crobs">✉ Observación al aprendiz</button><button class="btn gris" onclick="imprimir('carta')">🖨 Imprimir</button><button class="btn rojo" id="crrei">Reiniciar</button></div></div>
      ${R.obs ? `<div class="aviso">✉ <b>Su observación</b> (${esc(fhr(R.obs.fecha))}): ${esc(R.obs.texto)} <button class="btn gris peq no-imp" id="crobsq">Quitar</button></div>` : ""}
      ${!R.empezo ? '<div class="aviso">Este aprendiz todavía no ha empezado esta conciliación.</div>' : ""}
      <div class="aviso ok no-imp">Cada paso compara lo que hizo el aprendiz con la respuesta correcta. Para cada error le dice <b>qué hizo, qué debía hacer y por qué</b>. Puede corregir usted mismo en <b>«Corregir en su pantalla»</b> (ve lo mismo que el aprendiz y puede cambiarlo todo), o con los botones de cada paso.</div>

      <div class="tarjeta">${cab("punteo", "Paso 1 · Punteo", p1.length)}
        ${p1.length ? `<div class="tabla-env"><table><tr><th>Dónde</th><th>Fecha</th><th>Movimiento</th><th class="n">Valor</th><th>Qué hizo</th><th>Por qué está mal</th></tr>${p1.map((x) => `<tr><td>${x.lado}</td><td>${esc((x.fecha || "").slice(5))}</td><td>${esc(x.detalle)}</td><td class="n">${$m(x.valor)} <span class="ayuda">${x.sentido}</span></td>
          <td>${x.marcó ? '<span class="etq r">lo marcó</span>' : '<span class="etq r">no lo marcó</span>'}</td><td class="ayuda" style="color:inherit">${esc(x.explica)}</td></tr>`).join("")}</table></div>` : '<p>✔ El punteo está bien: marcó todo lo que aparece en los dos lados.</p>'}
        ${botones("punteo")}</div>

      <div class="tarjeta">${cab("clasificar", "Paso 2 · Partidas conciliatorias", p2.length)}
        <div class="tabla-env"><table><tr><th>Partida</th><th class="n">Valor</th><th>El aprendiz dijo</th><th>Es</th><th></th></tr>${R.clasificar.map((x) => `<tr><td>${x.lado} · ${esc((x.fecha || "").slice(5))} · ${esc(x.detalle)}</td><td class="n">${$m(x.valor)}</td><td>${esc(x.puso)}</td><td><b>${esc(x.correcta)}</b></td><td>${okb(x.bien)}</td></tr>
          ${x.bien ? "" : `<tr><td colspan="5" class="ayuda" style="color:inherit;padding-top:0">↳ ${esc(x.explica)}</td></tr>`}`).join("") || '<tr><td colspan="5">No hay partidas conciliatorias.</td></tr>'}</table></div>
        ${p1.length ? '<p class="ayuda">Ojo: si el punteo está mal, las partidas que ve el aprendiz no son las mismas de esta tabla. Corrija primero el punteo.</p>' : ""}
        ${botones("clasificar")}</div>

      <div class="tarjeta">${cab("estado", "Paso 3 · Estado de conciliación", p3.length)}
        <div class="tabla-env"><table><tr><th>Renglón</th><th class="n">El aprendiz escribió</th><th class="n">Correcto</th><th></th><th>Cómo se calcula</th></tr>${R.estado_c.map((x) => `<tr><td>${esc(x.nombre)}</td><td class="n">${x.puso === "" || x.puso == null ? "—" : $m(x.puso)}</td><td class="n"><b>${$m(x.correcto)}</b></td><td>${okb(x.bien)}</td><td class="ayuda" style="color:inherit">${esc(x.explica)}</td></tr>`).join("")}</table></div>
        ${botones("estado")}</div>

      <div class="tarjeta">${cab("asiento", "Paso 4 · Asiento de ajuste", R.asiento.msgs.length)}
        ${R.asiento.msgs.length ? `<div class="aviso mal">${R.asiento.msgs.map(esc).join("<br>")}</div>` : ""}
        <div class="estado-c"><div><h3>Lo que escribió el aprendiz</h3><div class="tabla-env"><table><tr><th>Cuenta</th><th>Detalle</th><th class="n">Débito</th><th class="n">Crédito</th></tr>${R.asiento.lineas.map((l) => `<tr><td>${esc(l.cuenta)}</td><td>${esc(l.concepto || "")}</td><td class="n">${l.debito ? $m(l.debito) : ""}</td><td class="n">${l.credito ? $m(l.credito) : ""}</td></tr>`).join("") || '<tr><td colspan="4" class="ayuda">(vacío)</td></tr>'}</table></div></div>
        <div><h3>Lo que debe registrarse</h3><p class="ayuda" style="margin-top:0">Notas del banco: ${R.asiento.notas.map((n) => `${esc(n.desc)} ${$m(n.deb || n.cred)} (${n.deb ? "nota débito: sale del banco" : "nota crédito: entra al banco"})`).join(" · ") || "ninguna (el asiento queda vacío)"}.</p>
          <div class="tabla-env"><table><tr><th>Cuenta sugerida</th><th>Detalle</th><th class="n">Débito</th><th class="n">Crédito</th></tr>${R.asiento.propuesta.map((l) => `<tr><td>${esc(l.cuenta.startsWith("banco:") ? "Banco " + R.banco : l.cuenta)}</td><td>${esc(l.concepto)}</td><td class="n">${l.debito ? $m(l.debito) : ""}</td><td class="n">${l.credito ? $m(l.credito) : ""}</td></tr>`).join("")}</table></div>
          <p class="ayuda">El sistema revisa que al banco se le debite ${$m(R.asiento.nc)} (notas crédito) y se le acredite ${$m(R.asiento.nd)} (notas débito). Las cuentas de contrapartida son sugeridas: puede cambiarlas en «Corregir en su pantalla».</p></div></div>
        ${R.nb_numero ? `<div class="aviso ok">Asiento registrado en sus libros: <a href="#/doc/${R.nb_doc}" data-crdoc="1">${esc(R.nb_numero)}</a>. <button class="btn rojo peq no-imp" data-cr="quitar_nb">🗑 Eliminar este asiento para que lo haga de nuevo</button></div>`
          : P.asiento.ok && R.asiento.notas.length ? '<div class="aviso">El asiento está aprobado pero no se ha registrado en libros. <button class="btn sec peq no-imp" data-cr="registrar_nb">Registrarlo por el aprendiz</button></div>' : ""}
        ${botones("asiento")}</div>

      <div class="tarjeta">${cab("verificar", "Paso 5 · Verificación", R.verificar.bien ? 0 : 1)}
        <div class="renglon"><span>El aprendiz escribió</span><b>${R.verificar.puso === "" || R.verificar.puso == null ? "—" : $m(R.verificar.puso)}</b></div>
        <div class="renglon"><span>Saldo ajustado correcto (paso 3)</span><b>${$m(R.verificar.correcto)}</b></div>
        <div class="renglon"><span>Saldo del banco HOY en sus libros</span><b>${$m(R.verificar.saldo_hoy)}</b></div>
        ${Math.round(R.verificar.saldo_hoy) !== Math.round(R.verificar.correcto) ? `<p class="ayuda" style="color:inherit">⚠ El saldo de sus libros no es igual al ajustado: ${R.nb_numero ? "el asiento registrado no corresponde a todas las notas, o hay documentos del mes mal registrados." : "falta registrar el asiento de ajuste."}</p>` : '<p class="ayuda">✔ Sus libros ya quedaron con el saldo ajustado.</p>'}
        ${botones("verificar")}</div>

      ${(R.historial || []).length ? `<details class="tarjeta"><summary><b>Lo que usted ha corregido aquí (${R.historial.length})</b></summary><div class="tabla-env"><table>${R.historial.slice().reverse().map((h) => `<tr><td>${esc(fhr(h.fecha))}</td><td>${esc(h.por)}</td><td>${esc(h.texto)}</td></tr>`).join("")}</table></div></details>` : ""}`);

    $("#crabr").onclick = () => intenta(() => abrirEnSuLibro(lid, bid, per));
    if ($("#crreab")) $("#crreab").onclick = () => ventanaObs(R, "Reabrir la conciliación", re, true);
    if ($("#crcer")) $("#crcer").onclick = () => intenta(async () => { await accion(R, "cerrar"); toast("Conciliación cerrada"); re(); });
    $("#crobs").onclick = () => ventanaObs(R, "Observación para " + R.aprendiz, re, false);
    if ($("#crobsq")) $("#crobsq").onclick = () => intenta(async () => { await accion(R, "quitar_obs"); re(); });
    $("#crrei").onclick = () => { if (confirm(`¿Borrar TODO el trabajo de ${R.aprendiz} en esta conciliación? Si registró el asiento de ajuste, también se borra.`)) intenta(async () => { await accion(R, "reiniciar"); toast("Conciliación reiniciada"); re(); }); };
    $$("[data-cr]").forEach((b) => b.onclick = () => {
      const a = b.dataset.cr, p = b.dataset.p;
      const preg = { respuesta: `¿Escribir la respuesta correcta del paso «${PN[p]}» en el trabajo de ${R.aprendiz}? Lo que tenía en ese paso se reemplaza.`,
        quitar_nb: `¿Eliminar el asiento ${R.nb_numero}? El aprendiz (o usted) lo vuelve a registrar desde el paso 4.`,
        registrar_nb: "¿Registrar en sus libros el asiento que está escrito en el paso 4?" }[a];
      if (preg && !confirm(preg)) return;
      intenta(async () => { await accion(R, a, { paso: p }); toast("Listo"); re(); });
    });
    $$("[data-crdoc]").forEach((x) => x.onclick = (ev) => { ev.preventDefault(); intenta(async () => { await api("instructor/conc_rev/abrir", { body: { libro: lid } }); location.hash = `#/doc/${R.nb_doc}`; await iniciar(); }); });
  }

  // ------------------------------------------------------------------ guía corta dentro del sistema
  function guia() {
    marco("Guía: corregir conciliaciones y arqueos", `<div class="acciones no-imp"><a class="btn gris" href="#/conc_rev">← Conciliaciones de aprendices</a><button class="btn gris" onclick="imprimir('carta')">🖨 Imprimir</button></div>
      <h1>Cómo corregir conciliaciones y arqueos</h1>
      <div class="tarjeta"><h3 style="margin-top:0">Conciliación bancaria</h3><ol>
        <li>Menú <b>Aula Contable › Instructor › Conciliaciones de aprendices</b>. Ve a todos los aprendices de la ficha con sus 5 pasos: ✔ bien, «3 mal» = tiene 3 errores en ese paso.</li>
        <li>Oprima <b>🔎 Revisar</b>. Cada paso muestra qué hizo el aprendiz, qué debía hacer y <b>por qué</b> está mal. Puede imprimirlo.</li>
        <li>Para que <b>el aprendiz corrija</b>: <b>✉ Observación al aprendiz</b> (o <b>🔓 Reabrir y devolver</b> si ya la cerró). Le llega a «Por corregir» y arriba de su conciliación.</li>
        <li>Para <b>corregir usted</b>: <b>✏️ Corregir en su pantalla</b> abre la conciliación en el libro del aprendiz; marque, cambie valores o el asiento como si fuera él. O use en cada paso <b>✍ Poner la respuesta correcta</b> o <b>👍 Dar por bueno</b>.</li>
        <li>Si el asiento de ajuste quedó mal registrado: <b>🗑 Eliminar este asiento</b> (paso 4) y se vuelve a registrar. También puede abrir el documento NB y editarlo.</li>
        <li><b>Reiniciar</b> borra todo el trabajo de ese aprendiz en esa conciliación (y su asiento).</li>
        <li>Si el error viene de un documento mal registrado (por ejemplo un pago por el valor equivocado), corríjalo en <b>Errores y documentos por aprendiz</b> y la conciliación se recalcula sola.</li></ol>
        <p class="ayuda">Errores típicos: marcar la comisión o el GMF en el punteo (son notas débito, no se marcan) · marcar el error del banco · confundir consignación en tránsito con nota crédito · en el estado, poner el saldo de libros DESPUÉS del ajuste · olvidar registrar el asiento antes de la verificación.</p></div>
      <div class="tarjeta"><h3 style="margin-top:0">Arqueo de caja</h3><ol>
        <li><b>Herramientas › Repositorio de actas</b> y abra el acta.</li>
        <li>La caja <b>🔎 ¿Por qué hay diferencia?</b> (solo usted la ve) muestra cómo se calcula lo que debía haber, el conteo del cajero contra el del supervisor y contra la caja, las trampas que usted puso y pistas (dígitos invertidos, un billete, una venta igual a la diferencia).</li>
        <li><b>✏️ Corregir el acta</b>: cambia conteos, textos y firmas; si el turno ya cerró, rehace el cierre y su ajuste AC.</li>
        <li><b>✅ Dar visto bueno</b> cuando esté bien. <b>Borrar acta</b> la quita del repositorio.</li>
        <li>Un arqueo en curso se puede <b>anular</b> desde la sala del arqueo (Herramientas › Arqueos con supervisor).</li>
        <li>Para corregir el turno de caja (base, ventas, retiros, reabrir o borrar el turno): <b>🧾 Ver turnos y documentos del cajero</b> en la misma caja, o Aula Contable › Instructor › Errores y documentos por aprendiz.</li></ol></div>`);
  }

  // ------------------------------------------------------------------ rutas (funcionan sin estar dentro de una empresa)
  RUTAS.conc_rev = (p) => (p[0] ? detalle(+p[0], +p[1], p[2]) : lista());
  RUTAS.guia_conc = () => guia();
  const ruta0 = ruta;
  ruta = async function () {
    const partes = location.hash.replace(/^#\/?/, "").split("/");
    if (["conc_rev", "guia_conc"].includes(partes[0]) && S.estado && S.estado.usuario && esInstr()) {
      try { await RUTAS[partes[0]](partes.slice(1)); } catch (e) { marco("Error", `<div class="aviso mal">${esc(e.message)}</div>`); }
      window.scrollTo(0, 0);
      return;
    }
    return ruta0();
  };

  // menú: Aula Contable › Instructor › Conciliaciones de aprendices
  const menu0 = menu;
  menu = function () {
    let h = menu0();
    if (!S.estado || !S.estado.usuario || !esInstr() || h.includes('data-h="conc_rev"')) return h;
    const link = '<a href="#/conc_rev" data-h="conc_rev" class="nsub-a"><span class="nt">🏦 Conciliaciones de aprendices</span></a>';
    const m = h.match(/<a href="#\/revision"[^>]*>[\s\S]*?<\/a>/);
    return m ? h.replace(m[0], m[0] + link) : h;
  };

  // ------------------------------------------------------------------ en la conciliación misma
  const conc0 = RUTAS.conciliacion;
  RUTAS.conciliacion = async (p) => {
    await conc0(p);
    const v = $("#vista") || $("#app");
    const R = window._crUltima;
    if (!R) return;
    if (!esInstr() && R.obs_instr && R.obs_instr.texto && R.estado !== "cerrada") {
      const h1 = document.querySelector("h1");
      const box = `<div class="aviso mal" id="crobsap">↩ <b>El instructor le pide corregir</b> (${esc(fhr(R.obs_instr.fecha))}): ${esc(R.obs_instr.texto)}<br><span class="ayuda">Corrija los pasos, revíselos otra vez y vuelva a cerrar su conciliación.</span></div>`;
      const ent = h1 && h1.closest(".entre");
      if (ent && !$("#crobsap")) ent.insertAdjacentHTML("afterend", box);
    }
    if (esInstr() && R.libro_id && R.tipo_libro === "aprendiz") {
      const card = $("#solbox") && $("#solbox").parentElement;
      if (card && !$("#crbar")) {
        const per = R._per, bid = R._bid;
        card.insertAdjacentHTML("beforeend", `<div class="acciones" id="crbar" style="margin:8px 0 0">
          <a class="btn sec peq" href="#/conc_rev/${R.libro_id}/${bid}/${per}">🔎 Ver sus errores paso a paso</a>
          ${R.estado === "cerrada" ? '<button class="btn peq" id="crreab2">🔓 Reabrir para corregir</button>' : '<button class="btn gris peq" id="crcer2">🔒 Cerrar</button>'}</div>
          ${R.estado === "cerrada" ? '<p class="ayuda" style="margin:4px 0 0">Está cerrada: para cambiar marcas, valores o el asiento, primero ábrala.</p>' : ""}`);
        const A = (acc, extra) => api("instructor/conc_rev/accion", { body: Object.assign({ libro: R.libro_id, banco_id: bid, periodo: per, accion: acc }, extra || {}) });
        if ($("#crreab2")) $("#crreab2").onclick = () => intenta(async () => { await A("reabrir"); toast("Conciliación abierta"); RUTAS.conciliacion([bid, per]); });
        if ($("#crcer2")) $("#crcer2").onclick = () => intenta(async () => { await A("cerrar"); toast("Conciliación cerrada"); RUTAS.conciliacion([bid, per]); });
      }
    }
  };
  // guardamos la última respuesta de la conciliación (para la observación y los botones de arriba)
  const api0 = api;
  api = async function (url, opt) {
    const d = await api0(url, opt);
    if (typeof url === "string" && /^conciliacion\?banco_id=/.test(url) && d) {
      const q = new URLSearchParams(url.split("?")[1]);
      window._crUltima = Object.assign({}, d, { _bid: +q.get("banco_id"), _per: q.get("periodo") });
    }
    return d;
  };

  // ------------------------------------------------------------------ actas de arqueo: ¿por qué hay diferencia?
  const actas0 = RUTAS.actas;
  if (actas0) RUTAS.actas = async (p) => {
    await actas0(p);
    if (!p || !p[0] || !esInstr()) return;
    let X;
    try { X = await api("instructor/arqueo_explica/" + (+p[0])); } catch (e) { return; }
    const dest = document.querySelector(".aviso.no-imp") || document.querySelector("h1");
    if (!dest || $("#arqexp")) return;
    const dif = Math.round(X.diferencia);
    dest.insertAdjacentHTML("afterend", `<details class="tarjeta no-imp" id="arqexp" ${Math.abs(dif) >= 1 ? "open" : ""} style="border-color:var(--ambar)"><summary><b>🔎 ¿Por qué hay diferencia?</b> <span class="ayuda">(solo la ve usted)</span> ${Math.abs(dif) < 1 ? '<span class="etq v">sin diferencia</span>' : `<span class="etq r">${dif < 0 ? "faltante" : "sobrante"} ${$m(Math.abs(dif))}</span>`}</summary>
      <div class="estado-c" style="margin-top:8px"><div><h3 style="margin-top:0">Lo que debía haber en la caja</h3>
        ${X.calculo.map(([t, v]) => `<div class="renglon"><span>${esc(t)}</span><span>${$m(v)}</span></div>`).join("")}
        <div class="renglon fuerte"><span>= Debía haber</span><b>${$m(X.esperado)}</b></div>
        <div class="renglon fuerte"><span>Se contó</span><b>${$m(X.contado)}</b></div>
        <div class="renglon fuerte"><span>Diferencia (contado − debía haber)</span><b style="color:${dif < 0 ? "var(--rojo)" : dif > 0 ? "var(--ambar)" : "var(--verde)"}">${$m(dif)}</b></div></div>
      <div><h3 style="margin-top:0">Pistas</h3><ul>${X.pistas.map((t) => `<li>${esc(t)}</li>`).join("")}</ul></div></div>
      ${X.denominaciones.length ? `<h3>Billetes y monedas</h3><div class="tabla-env"><table><tr><th>Denominación</th><th class="n">Cajero</th><th class="n">Supervisor</th><th class="n">En la caja</th></tr>${X.denominaciones.map((d) => `<tr><td>${$m(d.valor)}</td><td class="n" style="${d.dif_cajero ? "color:var(--rojo);font-weight:700" : ""}">${d.cajero}</td><td class="n" style="${d.dif_sup ? "color:var(--rojo);font-weight:700" : ""}">${d.supervisor}</td><td class="n">${d.caja}</td></tr>`).join("")}
        <tr class="total"><td>Total</td><td class="n">${X.conteo_cajero != null ? $m(X.conteo_cajero) : "—"}</td><td class="n">${X.conteo_sup != null ? $m(X.conteo_sup) : "—"}</td><td class="n">${X.caja != null ? $m(X.caja) : "—"}</td></tr></table></div><p class="ayuda">En rojo: donde el conteo no coincide con lo que había en la caja.</p>` : ""}
      <div class="acciones">${X.cajero_id && X.libro_id ? `<a class="btn gris peq" href="#/errores/${X.cajero_id}/${X.libro_id}">🧾 Ver turnos y documentos del cajero</a>` : ""}<a class="btn gris peq" href="#/guia_conc">📘 Guía: cómo corregir</a></div></details>`);
  };
})();

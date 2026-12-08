/* Mis errores (Activos I y II, 2026-11-28). Igual en los dos talleres.
   Aprendiz: menú «🔎 Mis errores» (#/miserrores): cada error de su libro y, si hay clave, de cada documento, con
   «Cómo corregirlo» y el botón para abrir el documento.
   Instructor: «🔎 Errores de aprendices» (#/erroresap): todos los aprendices con cuántos errores tiene cada uno y el
   primero; límite de ediciones por documento (todos / grupo / aprendiz) y si el aprendiz ve los valores de la clave.
   #/miserrores/<uid>: lo mismo que ve ese aprendiz. */
"use strict";
(function () {
  const st = document.createElement("style");
  st.textContent = `
.me-res{display:flex;flex-wrap:wrap;gap:8px;margin:8px 0}.me-res span{border-radius:999px;padding:3px 11px;font-weight:700;font-size:13px}
.me-res .m{background:var(--rojo-c);color:var(--rojo)}.me-res .a{background:var(--ambar-c);color:#7a5410}.me-res .v{background:var(--verde-c);color:var(--verde-o)}
.me-it{border:1px solid var(--borde);border-left:4px solid var(--rojo);border-radius:8px;padding:9px 12px;margin:8px 0;background:#fff}
.me-it.aviso2{border-left-color:#d99a1e}.me-it .t{font-weight:600}.me-it .c{margin-top:4px;font-size:14px;color:var(--verde-o)}
.me-it .c b{color:var(--verde-o)}.me-it .e{font-size:12px;color:var(--suave);margin-top:3px}.me-it .acc{margin-top:6px;display:flex;gap:6px;flex-wrap:wrap}
.me-cfg{display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin-top:6px}.me-cfg label{display:inline-flex;gap:6px;align-items:center;font-size:13px;margin:0;white-space:nowrap}
.me-cfg input{width:70px!important;min-width:0}.me-cfg select{width:auto!important}.me-lim{border:1px solid var(--borde);border-radius:8px;padding:8px 12px;margin:8px 0;background:#f7fbfa}
.me-sec{margin:14px 0 4px;font-weight:700}.me-tab td{vertical-align:middle}.me-tab input{width:62px}.me-prim{font-size:12px;color:var(--rojo);max-width:380px}`;
  document.head.appendChild(st);

  const instr = () => esInstr();
  const limTxt = (l) => (l === null || l === undefined ? "sin límite" : l === 0 ? "ninguna (solo el instructor corrige)" : `${l} por documento`);
  const limVal = (f) => (f && f.limite !== null && f.limite !== undefined ? (f.limite < 0 ? "sin" : String(f.limite)) : "");
  const verSel = (id, f, heredar) => `<select id="${id}"><option value="">${heredar}</option><option value="0" ${f && f.ver_correcto === 0 ? "selected" : ""}>No: solo qué está mal</option><option value="1" ${f && f.ver_correcto === 1 ? "selected" : ""}>Sí: también los valores de la clave</option></select>`;
  const intenta = async (fn) => { try { await fn(); } catch (e) { toast(e.message, true); } };

  /* ---------------------------------------------------------- «por dónde»: botón que lleva al sitio donde se corrige */
  // aprendiz: va directo; instructor: entra a la cuenta del aprendiz (modo corrección) y lo lleva allá
  function irBtn(uid, x) {
    return uid ? `<button class="btn sec peq" data-meir="${uid}" data-h="${esc(x.hash)}">✏️ ${esc(x.txt)}</button>` : `<a class="btn sec peq" href="${esc(x.hash)}">➜ ${esc(x.txt)}</a>`;
  }
  document.addEventListener("click", async (ev) => {
    const b = ev.target.closest("[data-meir]");
    if (!b) return;
    ev.preventDefault();
    try {
      await api(`instructor/entrar_como/${b.dataset.meir}`, { body: {} });
      location.hash = b.dataset.h;
      if (typeof iniciar === "function") await iniciar();
      toast("Está en la cuenta del aprendiz para corregir");
    } catch (e) { toast(e.message, true); }
  });
  // «Errores y documentos»: contra la clave, cada saldo con por qué, cómo y botón para ir a corregir
  const cajaOriginal = window.cajaFaltaErrores;
  window.cajaFaltaErrores = function (lista) {
    if (!lista || !lista.length) return "";
    if (typeof faltaTexto !== "function") return cajaOriginal ? cajaOriginal(lista) : "";
    const uid = +((location.hash.match(/#\/errores\/(\d+)/) || [])[1] || 0);
    return lista.map((x) => {
      const fExt = (x.extras || []).filter((e) => !e.ok);
      const n = (x.mal || []).length + fExt.length;
      const sinPub = x.publicado === false ? ' <span class="etq a">sin publicar: el aprendiz no lo ve</span>' : "";
      const cuerpo = !n ? `<div class="falta ok"><h4>✔ No le falta nada: ${x.total} de ${x.total} saldos correctos</h4></div>`
        : `<div class="falta"><h4>✘ Le falta${n === 1 ? "" : "n"} ${n} cosa${n === 1 ? "" : "s"} · ${x.correctas} de ${x.total} saldos bien</h4><ol>
          ${(x.mal || []).map((i) => `<li>${faltaTexto(i)}${i.porque ? `<div class="por" style="margin-top:3px"><b>Por qué:</b> ${esc(i.porque)}</div>` : ""}${i.como ? `<div class="por"><b>Cómo corregirlo:</b> ${esc(i.como)}</div>` : ""}
            ${(i.ir || []).length ? `<div class="acciones" style="margin:4px 0 0">${i.ir.map((h) => (uid ? irBtn(uid, h) : `<a class="btn sec peq" href="${esc(h.hash)}">➜ ${esc(h.txt)}</a>`)).join(" ")}</div>` : ""}</li>`).join("")}
          ${fExt.map((e) => `<li><span class="que">${esc(e.txt)}</span> <span class="por">— ${esc(e.det || "no lo ha hecho")}</span></li>`).join("")}</ol></div>`;
      return `<div class="tarjeta"><h3 style="margin:0 0 4px">Contra la clave: ${esc(x.titulo)} <span class="etq ${x.cuadro ? "v" : x.correctas ? "a" : ""}">${x.cuadro ? "✔ " : ""}${x.correctas}/${x.total}</span>${sinPub}</h3>${cuerpo}</div>`;
    }).join("");
  };

  /* ---------------------------------------------------------- Activos II: cerrar y abrir prácticas en «Ejercicios» */
  if (typeof RUTAS !== "undefined" && RUTAS.ejercicios && !document.querySelector('script[src*="a1.js"]')) {
    const ejBase = RUTAS.ejercicios;
    RUTAS.ejercicios = async (p) => {
      await ejBase(p);
      if ((p && p[0]) || !instr()) return;
      let C = {};
      try { C = await api("instructor/ejercicios_cerrados"); } catch (e) { return; }
      $$("[data-edx]").forEach((b) => {
        const id = b.dataset.edx, c = !!C[id];
        const x = document.createElement("button");
        x.className = "btn " + (c ? "sec" : "gris") + " peq";
        x.textContent = c ? "🔒 Práctica cerrada · abrir" : "🔓 Práctica abierta · cerrar";
        x.title = c ? "Cerrada: los aprendices no la ven y sus errores no salen en ninguna parte. Oprima para abrirla." : "Oprima para cerrarla: desaparece para los aprendices y sus errores ya no salen (lo que hicieron se guarda).";
        x.onclick = () => intenta(async () => { await api(`instructor/ejercicios/${id}/cerrar`, { body: { cerrada: c ? 0 : 1 } }); toast(c ? "Práctica abierta" : "Práctica cerrada: sus errores ya no salen"); RUTAS.ejercicios([]); });
        b.parentNode.insertBefore(x, b);
        if (c) { const h = b.closest(".tarjeta") && b.closest(".tarjeta").querySelector(".ayuda"); if (h) h.insertAdjacentHTML("beforeend", " · <b>práctica cerrada: no se ve ni cuenta en errores</b>"); }
      });
    };
  }

  /* ---------------------------------------------------------- errores de un aprendiz */
  function itemHTML(D, it) {
    const ed = it.ediciones;
    let edTxt = "";
    if (ed) edTxt = ed.limite === null ? "" : ed.quedan > 0 ? `Le ${ed.quedan === 1 ? "queda 1 edición" : `quedan ${ed.quedan} ediciones`} de este documento.` : "Ya no le quedan ediciones de este documento: pídale al instructor que se lo corrija o se lo devuelva.";
    const abrir = it.doc ? (D.instr ? `<a class="btn sec peq" href="#/errores/${D.aprendiz.id}/${D.libro}">Corregirlo en «Errores y documentos»</a>`
      : `<button class="btn sec peq" data-meabrir="${it.doc}">Abrir ${esc(it.numero || "el documento")}</button>`) : "";
    return `<div class="me-it ${it.nivel === "mal" ? "" : "aviso2"}"><div class="t">${it.nivel === "mal" ? "✘" : "⚠"} ${esc(it.texto)}</div>
      ${it.como ? `<div class="c"><b>Cómo corregirlo:</b> ${esc(it.como)}${it.origen && it.origen.length ? `<ul style="margin:4px 0 0 18px;padding:0">${it.origen.map((o) => `<li>${esc(o)}</li>`).join("")}</ul>` : ""}</div>` : ""}${edTxt ? `<div class="e">${esc(edTxt)}</div>` : ""}
      ${abrir || (it.ir && it.ir.length) ? `<div class="acc">${abrir}${(it.ir || []).map((x) => irBtn(D.instr ? D.aprendiz.id : 0, x)).join(" ")}</div>` : ""}</div>`;
  }
  async function pagina(uid, libro) {
    const D = await api("miserrores?" + (uid ? "uid=" + uid + "&" : "") + (libro ? "libro=" + libro : ""));
    const titulo = D.instr ? "Errores de " + ((D.aprendiz || {}).nombre || "") : "Mis errores";
    if (D.sin_empresa || D.sin_libro) { marco(titulo, `<div class="tarjeta"><p class="ayuda">${D.sin_empresa ? "Todavía no está en una empresa." : "Todavía no ha registrado nada."}</p></div>`); return; }
    const lib = D.libros.find((l) => l.id === D.libro) || {};
    const clave = D.items.filter((i) => i.fuente === "clave"), saldos = D.items.filter((i) => i.fuente === "saldo"), libroIts = D.items.filter((i) => i.fuente === "libro");
    const cfg = D.config;
    const cab = `<div class="tarjeta">
      ${D.instr ? `<div class="acciones"><a class="btn gris peq" href="#/erroresap">← Todos los aprendices</a>
        <select id="me-otro" style="width:auto">${(D.compas || []).map((a) => `<option value="${a.id}" ${a.id === D.aprendiz.id ? "selected" : ""}>${esc(a.nombre)}</option>`).join("")}</select>
        <a class="btn sec peq" href="#/errores/${D.aprendiz.id}/${D.libro}">Errores y documentos (corregir)</a></div>` : ""}
      <p class="ayuda" style="margin:6px 0">${esc(D.empresa.nombre)} · ${D.instr ? "Así lo ve el aprendiz, con los valores de la clave." : "Aquí están los errores que encontró el sistema y cómo corregir cada uno. Empiece por el primero."}</p>
      ${D.libros.length > 1 ? `<div class="acciones">${D.libros.map((l) => `<a class="btn ${l.id === D.libro ? "" : "sec"} peq" href="#/miserrores/${D.instr ? D.aprendiz.id + "/" : ""}${l.id}">${esc(l.nombre)} <small>${l.mal ? `✘ ${l.mal}` : l.mal === 0 ? "✔" : ""}</small></a>`).join("")}</div>` : ""}
      <div class="me-res"><span class="${D.mal ? "m" : "v"}">${D.mal ? `✘ ${D.mal} por corregir` : "✔ Sin errores"}</span>${D.avisos ? `<span class="a">⚠ ${D.avisos} para revisar</span>` : ""}
        <span class="v">${D.clave_nombre ? "Comparado con: " + esc(D.clave_nombre) : "Sin clave del instructor: solo se revisa el libro"}</span></div>
      <div class="me-lim">${D.instr ? `<b>Ediciones por documento de este aprendiz:</b> ${limTxt(cfg.limite)} <span class="ayuda">(viene de: ${esc(cfg.origen)})</span>
        <div class="me-cfg"><label>Solo para él/ella <input id="me-lu" value="${esc(limVal(cfg.propio))}" placeholder="grupo"></label>
        <label>Su grupo <input id="me-lg" value="${esc(limVal(cfg.grupo))}" placeholder="todos"></label>
        <label>Ve los valores de la clave ${verSel("me-vu", cfg.propio, "Como el grupo")}</label>
        <button class="btn peq" id="me-lok">Guardar</button><button class="btn gris peq" id="me-lrei">Devolverle sus ediciones</button></div>
        <p class="ayuda" style="margin:4px 0 0">Número = ediciones por documento · «sin» = sin límite · vacío = como el grupo (y el grupo, como todos). Si no fija nada son 3.</p>`
        : `Puede editar cada documento: <b>${limTxt(cfg.limite)}</b>.`}</div>
      ${!D.instr && D.libro_actual && D.libro !== D.libro_actual ? `<div class="aviso">Estos errores son de «${esc(lib.nombre)}», que no es el libro donde está ahora. El botón «Abrir» lo lleva allá.</div>` : ""}
    </div>`;
    const neg = D.negativo ? `<div class="aviso mal"><b>Su caja queda en negativo</b> con ${esc(D.negativo.numero)} del ${esc(D.negativo.fecha)}.${D.negativo.razones.length ? `<ul>${D.negativo.razones.map((r) => `<li>${esc(r)}</li>`).join("")}</ul>` : " Revise las fechas y los pagos en efectivo antes de ese documento."}</div>` : "";
    const sec = (t, its) => (its.length ? `<div class="tarjeta"><div class="me-sec">${t}</div>${its.map((i) => itemHTML(D, i)).join("")}</div>` : "");
    const avc = D.aviso_clave ? `<div class="aviso">${esc(D.aviso_clave)}</div>` : "";
    const sMal = saldos.filter((i) => i.nivel === "mal"), sCons = saldos.filter((i) => i.nivel !== "mal");
    marco(titulo, cab + avc + neg + sec("Saldos que no cuadran", sMal) + sec("Documentos con errores (frente a la clave, en orden de fecha)", clave) + sec("Lo que el sistema encuentra en el libro", libroIts)
      + (sCons.length ? `<details class="tarjeta"><summary class="me-sec" style="cursor:pointer">Saldos que todavía no cuadran (${sCons.length}): son consecuencia de los documentos de arriba y se arreglan solos</summary>${sCons.map((i) => itemHTML(D, i)).join("")}</details>` : "")
      + (!D.items.length ? '<div class="tarjeta"><p>✔ No se encontraron errores en este libro.</p></div>' : ""));
    if (D.instr) {
      $$(".barra .chip, #sellibro").forEach((x) => x.remove());
      $("#me-otro").onchange = (ev) => { location.hash = "#/miserrores/" + ev.target.value; };
      $("#me-lok").onclick = () => intenta(async () => {
        await api("instructor/miserrores_config", { method: "PUT", body: { company_id: D.empresa.id, user_id: D.aprendiz.id, limite: $("#me-lu").value, ver_correcto: $("#me-vu").value } });
        await api("instructor/miserrores_config", { method: "PUT", body: { company_id: D.empresa.id, user_id: 0, limite: $("#me-lg").value } });
        toast("Guardado"); pagina(uid, libro);
      });
      $("#me-lrei").onclick = () => intenta(async () => { if (!confirm("¿Devolverle todas sus ediciones (vuelven a cero las usadas)?")) return; await api("instructor/miserrores_reiniciar", { body: { user_id: D.aprendiz.id } }); toast("Listo"); pagina(uid, libro); });
    }
    $$("[data-meabrir]").forEach((b) => b.onclick = () => intenta(async () => {
      const r = await api("miserrores/abrir", { body: { libro: D.libro, doc: +b.dataset.meabrir } });
      S.estado = await (await fetch("api/estado")).json();
      try { S.m = await api("maestros"); } catch (e) { /* sigue */ }
      if (location.hash === r.ir) ruta(); else location.hash = r.ir;
    }));
  }

  /* ---------------------------------------------------------- todos los aprendices (instructor) */
  async function resumen() {
    marco("Errores de aprendices", '<div class="tarjeta"><p class="ayuda">Revisando los libros de todos los aprendices…</p></div>');
    const R = await api("instructor/miserrores_resumen");
    const filas = (g) => g.aprendices.map((a) => {
      const libs = a.libros.length ? a.libros.map((l) => `<div><small>${esc(l.nombre)}:</small> ${l.mal ? `<span class="etq r">✘ ${l.mal}</span>` : '<span class="etq v">✔ 0</span>'}${l.avisos ? ` <span class="etq a">⚠ ${l.avisos}</span>` : ""}${l.con_clave ? "" : ' <small class="ayuda">sin clave</small>'}</div>`).join("") : '<span class="ayuda">sin libro</span>';
      const prim = (a.libros.find((l) => l.primero) || {}).primero || "";
      return `<tr><td><a href="#/miserrores/${a.id}"><b>${esc(a.nombre)}</b></a></td><td>${libs}</td><td class="me-prim">${esc(prim)}</td>
        <td><input data-lu="${a.id}" data-cid="${g.id}" value="${esc(limVal(a.propio))}" placeholder="grupo" title="Ediciones por documento solo para este aprendiz"></td>
        <td style="white-space:nowrap"><a class="btn peq" href="#/miserrores/${a.id}">🔎 Cómo corregir</a> <a class="btn sec peq" href="#/errores/${a.id}">Documentos</a></td></tr>`;
    }).join("");
    const grupos = R.grupos.filter((g) => g.aprendices.length).map((g) => `<div class="tarjeta"><div class="me-cfg" style="justify-content:space-between"><h3 style="margin:0">${esc(g.nombre)}</h3>
        <span class="me-cfg"><label>Ediciones del grupo <input data-lg="${g.id}" value="${esc(limVal(g.config))}" placeholder="todos"></label>
        <label>Ven la clave ${verSel("me-vg-" + g.id, g.config, "Como todos")}</label></span></div>
      <div class="tabla-env" style="margin-top:8px"><table class="me-tab"><tr><th>Aprendiz</th><th>Errores por libro</th><th>Primer error</th><th>Ediciones propias</th><th></th></tr>${filas(g)}</table></div></div>`).join("");
    marco("Errores de aprendices", `<div class="tarjeta"><p class="ayuda" style="margin-top:0">Cada aprendiz con sus errores (frente a la clave, si hay, y lo que el sistema encuentra en su libro). «Cómo corregir» muestra lo mismo que ve el aprendiz en «Mis errores».</p>
      <div class="me-res"><span class="${R.total_mal ? "m" : "v"}">✘ ${R.total_mal} errores en total</span></div>
      <div class="me-lim"><b>Ediciones por documento</b> que tiene el aprendiz para corregir lo que registró.
        <div class="me-cfg"><label>Para todos <input id="me-lall" value="${esc(limVal(R.global))}" placeholder="${R.defecto}"></label>
        <label>Ven los valores de la clave ${verSel("me-vall", R.global, "No (por defecto)")}</label><button class="btn peq" id="me-gall">💾 Guardar todo</button></div>
        <p class="ayuda" style="margin:4px 0 0">Número = ediciones por documento (0 = ninguna) · «sin» = sin límite · vacío = hereda (aprendiz ← grupo ← todos ← ${R.defecto}).</p></div>
      <div class="me-lim"><b>📅 Fecha de trabajo (fin del periodo)</b>: los documentos con fecha hasta este día no salen como «fecha futura», aunque hoy sea antes.
        <div class="me-cfg"><label>Estamos trabajando hasta el <input type="date" id="me-ft" value="${esc(R.fecha_trabajo || "")}"></label><button class="btn peq" id="me-ftok">💾 Guardar fecha</button>
        ${R.fecha_trabajo ? '<button class="btn gris peq" id="me-ftno">Quitar</button>' : ""}</div>
        <p class="ayuda" style="margin:4px 0 0">Vacía = vale la fecha de hoy. En cada práctica también vale su fecha de corte («hasta» del ejercicio).</p></div></div>${grupos || '<div class="tarjeta">No hay aprendices.</div>'}`);
    $$(".barra .chip, #sellibro").forEach((x) => x.remove());
    const ftPut = (f) => intenta(async () => { await api("instructor/fecha_trabajo", { method: "PUT", body: { fecha: f } }); toast(f ? "Fecha de trabajo: " + f : "Fecha de trabajo quitada"); resumen(); });
    $("#me-ftok").onclick = () => ftPut($("#me-ft").value);
    if ($("#me-ftno")) $("#me-ftno").onclick = () => ftPut("");
    $("#me-gall").onclick = () => intenta(async () => {
      await api("instructor/miserrores_config", { method: "PUT", body: { company_id: 0, user_id: 0, limite: $("#me-lall").value, ver_correcto: $("#me-vall").value } });
      for (const i of $$("[data-lg]")) await api("instructor/miserrores_config", { method: "PUT", body: { company_id: +i.dataset.lg, user_id: 0, limite: i.value, ver_correcto: $("#me-vg-" + i.dataset.lg).value } });
      for (const i of $$("[data-lu]")) await api("instructor/miserrores_config", { method: "PUT", body: { company_id: +i.dataset.cid, user_id: +i.dataset.lu, limite: i.value } });
      toast("Guardado"); resumen();
    });
  }

  RUTAS.miserrores = async (p) => {
    if (instr()) { if (!+p[0]) return resumen(); return pagina(+p[0], +p[1] || 0); }
    return pagina(0, +p[0] || 0);
  };
  RUTAS.erroresap = async () => (instr() ? resumen() : pagina(0, 0));

  // el instructor entra sin estar dentro de una empresa
  const ruta0 = ruta;
  ruta = async function () {
    const r = location.hash.replace(/^#\/?/, "").split("/")[0];
    if ((r === "miserrores" || r === "erroresap") && S.estado && S.estado.usuario && (instr() || S.estado.empresa)) {
      try { await RUTAS[r](location.hash.replace(/^#\/?/, "").split("/").slice(1)); } catch (e) { marco("Error", `<div class="aviso mal">${esc(e.message)}</div>`); }
      window.scrollTo(0, 0);
      return;
    }
    return ruta0();
  };

  // menú
  const menu0 = menu;
  menu = function () {
    let h = menu0();
    if (!S.estado || !S.estado.usuario || h.includes('data-h="miserrores"') || h.includes('data-h="erroresap"')) return h;
    if (instr()) {
      const link = `<a href="#/erroresap" data-h="erroresap" class="nsub-a"><span class="nt">🔎 Errores de aprendices (cómo corregir)</span></a>`;
      const m = h.match(/<a href="#\/revision"[^>]*>[\s\S]*?<\/a>/);
      if (m) h = h.replace(m[0], m[0] + link); else h += link;
    } else if (S.estado.empresa) {
      const link = `<a href="#/miserrores" data-h="miserrores">${typeof ic === "function" ? ic("contab") : ""}<span class="nt">🔎 Mis errores</span></a>`;
      const ini = h.match(/<a href="#\/" data-h="">[\s\S]*?<\/a>/);
      if (ini) h = h.replace(ini[0], ini[0] + link); else h += link;
    }
    return h;
  };

  // en «Errores y documentos» del instructor: botón a la vista con «cómo corregir»
  const err0 = RUTAS.errores;
  if (err0) RUTAS.errores = async (p) => {
    await err0(p);
    if (p[0] && !$("#me-ir")) {
      const a = $("#vista .acciones") || $("#vista");
      if (a) a.insertAdjacentHTML(a.id === "vista" ? "afterbegin" : "beforeend", `<a class="btn peq" id="me-ir" href="#/miserrores/${+p[0]}${p[1] ? "/" + +p[1] : ""}">🔎 Lo que ve el aprendiz y cómo corregir</a>`);
    }
  };
})();

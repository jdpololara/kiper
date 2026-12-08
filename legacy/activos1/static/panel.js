/* ================================================================== Revisión del instructor: vista limpia de toda la ficha
   Compartido por Activos I y II (se carga después de a1.js / a2.js). A la izquierda todas las empresas de la ficha con sus
   aprendices; a la derecha la revisión del aprendiz escogido, con los datos de SU propia empresa (no la que esté abierta).
   Desde ahí se puede entrar a sus libros, a su práctica o a su cuenta para corregir. */
(function () {
  const A2 = (window.TALLER === "activos2");
  const viejaLista = RUTAS.revision; // tablas por empresa (se muestran a la derecha cuando no hay aprendiz escogido)
  const viejoDetalle = revisionAprendiz;
  let LISTA = null, FILTRO = "";

  if (!document.getElementById("css-panel-rev")) {
    const st = document.createElement("style");
    st.id = "css-panel-rev";
    st.textContent = `
.prv{display:grid;grid-template-columns:300px minmax(0,1fr);gap:16px;align-items:start}
.prv-izq{position:sticky;top:12px;max-height:calc(100vh - 110px);overflow:auto;padding:10px}
.prv-izq input{margin-bottom:8px}
.prv-emp{margin:10px 0 4px;font-weight:700;font-size:13px;display:flex;justify-content:space-between;gap:6px;align-items:center;color:var(--texto)}
.prv-emp button{font-size:11px;padding:2px 8px}
.prv-ap{display:flex;justify-content:space-between;align-items:center;gap:6px;padding:6px 8px;border-radius:8px;text-decoration:none;color:inherit;font-size:14px}
.prv-ap:hover{background:var(--fondo)}
.prv-ap.act{background:var(--verde-c,#e3f4f1);font-weight:700}
.prv-ap .etq{font-size:11px;white-space:nowrap}
.prv-der>.acciones:first-child{margin-top:0}
.prv-cab{display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between;margin-bottom:6px}
@media (max-width:900px){.prv{grid-template-columns:1fr}.prv-izq{position:static;max-height:none}}
@media print{.prv{display:block}.prv-izq{display:none}}`;
    document.head.appendChild(st);
  }

  // Lo que una pantalla vieja pinta con marco(), sin pintarlo (para ponerlo a la derecha del panel)
  async function capturar(fn) {
    const m = marco, a = api;
    let html = "";
    marco = (t, h) => { html = h; };
    api = (u, o) => (u === "instructor/revision" && LISTA ? Promise.resolve(LISTA) : a(u, o)); // no volver a calcular la lista
    try { await fn(); } finally { marco = m; api = a; }
    return html;
  }

  // vista limpia: sin la empresa abierta, ni su selector de libros, ni el aviso de práctica
  function limpiar() {
    $$(".barra .chip, #sellibro").forEach((x) => x.remove());
    const av = $("#bpsal"); if (av) av.closest(".aviso").remove();
    const t = $(".barra .titulo");
    if (t && S.estado.ficha) t.insertAdjacentHTML("afterend", `<span class="chip">Toda la ${esc(S.estado.ficha.nombre)}</span>`);
  }

  const totalAp = (a, exs) => {
    const tot = exs.reduce((s, x) => s + ((a.ej[x.id] || {}).total || 0), 0), ok = exs.reduce((s, x) => s + ((a.ej[x.id] || {}).correctas || 0), 0);
    return tot ? { correctas: ok, total: tot, cuadro: ok === tot } : null;
  };

  function listaIzq(uid) {
    const f = FILTRO.trim().toLowerCase();
    return LISTA.empresas.map((e) => {
      const aps = e.aprendices.filter((a) => !f || a.nombre.toLowerCase().includes(f) || e.nombre.toLowerCase().includes(f));
      if (f && !aps.length) return "";
      return `<div class="prv-emp"><span>${esc(e.nombre)}</span><button class="btn gris peq" data-prv-emp="${e.id}" title="Entrar a esta empresa (plantilla del grupo)">Entrar</button></div>
        ${aps.map((a) => `<a class="prv-ap ${a.id === uid ? "act" : ""}" href="#/revision/${a.id}"><span>${esc(a.nombre)}${a.tiene_libro ? "" : ' <span class="ayuda">(no ha entrado)</span>'}${faltaIzq(a, e.ejercicios)}</span>${totalAp(a, e.ejercicios) ? celdaRv({ ...totalAp(a, e.ejercicios), faltan: null, empezo: undefined }) : '<span class="ayuda">—</span>' /* v-pendientes */}</a>`).join("") || '<p class="ayuda" style="margin:2px 8px">Sin aprendices.</p>'}`;
    }).join("") || '<p class="ayuda">No hay empresas en esta ficha.</p>';
  }

  // v-pendientes: debajo del nombre, en rojo, lo que le falta (nombres cortos de los saldos que no cuadran)
  function faltaIzq(a, exs) {
    if (typeof faltaCorta !== "function") return "";
    const f = [], sinEmpezar = [];
    exs.forEach((x) => { const r = a.ej[x.id]; if (!r || r.sin_clave || r.cuadro) return; if (r.empezo === false) sinEmpezar.push(x.titulo); else (r.faltan || []).forEach((n) => { if (!f.includes(n)) f.push(n); }); });
    const t = [faltaCorta(f, 3), sinEmpezar.length ? `No ha empezado: ${sinEmpezar.map(esc).join(", ")}` : ""].filter(Boolean).join(" · ");
    return t ? `<span class="prv-falta">${t}</span>` : "";
  }
  function ubicar(uid) {
    for (const e of LISTA.empresas) { const a = e.aprendices.find((x) => x.id === uid); if (a) return { e, a }; }
    return null;
  }

  RUTAS.revision = async (p) => {
    const uid = p[0] ? +p[0] : null;
    if (!LISTA || !uid) LISTA = await api("instructor/revision");
    const todos = LISTA.empresas.flatMap((e) => e.aprendices.map((a) => ({ id: a.id, nombre: a.nombre, emp: e.nombre })));
    let der;
    if (uid) {
      const u = ubicar(uid);
      der = await capturar(() => viejoDetalle(uid));
      // quitar los botones viejos de navegación (están en el panel) y dejar los de este panel
      der = der.replace(/^<div class="acciones">[\s\S]*?<\/div>/, "");
      const i = todos.findIndex((x) => x.id === uid), ant = todos[i - 1], sig = todos[i + 1];
      const exs = u ? u.e.ejercicios : [];
      der = `<div class="prv-cab"><div class="acciones" style="margin:0">${ant ? `<a class="btn sec peq" href="#/revision/${ant.id}" title="${esc(ant.emp)}">← ${esc(ant.nombre)}</a>` : ""}${sig ? `<a class="btn sec peq" href="#/revision/${sig.id}" title="${esc(sig.emp)}">${esc(sig.nombre)} →</a>` : ""}<span class="ayuda">${i + 1} de ${todos.length}</span></div>
        <div class="acciones" style="margin:0"><button class="btn gris peq" onclick="window.print()">Imprimir</button></div></div>
        <div class="tarjeta" style="padding:10px 14px"><div class="acciones" style="margin:0;align-items:center"><b style="margin-right:4px">Ir a:</b>
          <button class="btn sec peq" data-prv-libro="${uid}">📒 Sus libros (taller general)</button>
          ${!A2 ? exs.map((x) => `<button class="btn sec peq" data-prv-prac="${uid}" data-x="${x.id}">🧪 Su práctica «${esc(x.titulo)}»</button>`).join("") : ""}
          <button class="btn peq" data-como="${uid}">✏️ Entrar a su cuenta para corregir</button></div>
          <p class="ayuda" style="margin:6px 0 0">Aquí abajo todo se revisa con los datos de su empresa${u ? ` (<b>${esc(u.e.nombre)}</b>)` : ""}, sin importar en qué empresa esté usted.</p></div>${der}`;
    } else {
      der = await capturar(() => viejaLista([]));
    }
    marco("Revisión de aprendices", `<div class="prv"><div class="tarjeta prv-izq"><input id="prvbus" placeholder="Buscar aprendiz o empresa…" value="${esc(FILTRO)}"><div id="prvlista">${listaIzq(uid)}</div></div><div class="prv-der">${der}</div></div>`);
    limpiar();
    $("#prvbus").oninput = (ev) => { FILTRO = ev.target.value; $("#prvlista").innerHTML = listaIzq(uid); };
    const act = $(".prv-ap.act"); if (act) act.scrollIntoView({ block: "nearest" });
  };

  // Entrar a la empresa del aprendiz y, si se pide, a sus libros o a su práctica (sin escribir nada en ellos)
  async function irA(eid, libro, practica) {
    await api("instructor/entrar/" + eid, { body: {} });
    if (practica) await api("practica/entrar", { body: { ejercicio_id: practica } });
    if (libro) await api("instructor/libro", { body: { libro: String(libro) } });
    location.hash = "#/";
    await iniciar();
  }
  document.addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-prv-emp],[data-prv-libro],[data-prv-prac]");
    if (!b) return;
    ev.preventDefault();
    intenta(async () => {
      if (b.dataset.prvEmp) { await irA(+b.dataset.prvEmp); toast("Entró a la empresa"); return; }
      const uid = +(b.dataset.prvLibro || b.dataset.prvPrac), u = ubicar(uid);
      if (!u) throw new Error("Aprendiz no encontrado");
      await irA(u.e.id, uid, b.dataset.x ? +b.dataset.x : null);
      toast(b.dataset.x ? `Viendo la práctica de ${u.a.nombre}` : `Viendo los libros de ${u.a.nombre}`);
    });
  });
})();

/* ================================================================== Vista general del instructor (fuera de toda empresa)
   «Empresas, fichas y ajustes» y «Revisión de aprendices» son la vista general: al abrirlas el instructor sale de la empresa,
   del libro del aprendiz y de la práctica en que estuviera. Solo vuelve a quedar dentro de una empresa cuando oprime «Entrar».
   Mientras está dentro de una empresa, arriba tiene «🏠 Vista general» para volver. */
(function () {
  const GENERAL = ["empresas", "revision", "arqueo_instr"];
  for (const r of GENERAL) {
    const orig = RUTAS[r];
    if (!orig) continue;
    RUTAS[r] = async (p) => {
      if (esInstr() && (S.estado.empresa || S.estado.practica)) {
        await api("instructor/salir", { body: {} });
        S.estado = await (await fetch("api/estado")).json();
        S.m = null;
      }
      return orig(p);
    };
  }
  const m0 = marco;
  marco = function (titulo, html) {
    m0(titulo, html);
    const b = $(".barra");
    if (b && esInstr() && S.estado.empresa && !$("#bvgen")) {
      const ref = $(".barra .fichatop") || $("#bperfil");
      if (ref) ref.insertAdjacentHTML("beforebegin", '<a class="btn gris peq no-imp" id="bvgen" href="#/empresas" title="Salir de esta empresa y ver todas las empresas y aprendices">🏠 Vista general</a>');
    }
  };
})();

/* ================================================================== v-pendientes (2026-11-26): qué le falta a cada aprendiz, por nombre
   En la revisión y en «Errores y documentos» sale primero, en rojo, la lista de lo que está mal o falta, explicado en palabras
   (ej. «Caja general: tiene $ 500.000 débito y debe dar $ 416.700 débito; le sobran $ 83.300»), sin tener que buscar en la tabla. */
(function () {
  if (!document.getElementById("css-falta")) {
    const st = document.createElement("style");
    st.id = "css-falta";
    st.textContent = `
.falta{border:2px solid #e8b4b4;background:#fff6f6;border-radius:10px;padding:10px 12px;margin:10px 0}
.falta.ok{border-color:#a9d8c6;background:#f2fbf7}
.falta h4{margin:0 0 6px;font-size:15px;color:#a12a2a}.falta.ok h4{color:var(--verde,#178a80)}
.falta ol{margin:0;padding-left:22px}.falta li{margin:4px 0;line-height:1.35}
.falta .que{font-weight:700}.falta .por{color:#5b6773;font-size:13px}
.falta .otros{margin-top:8px;padding-top:6px;border-top:1px dashed #e2c2c2}
.prv-falta{display:block;font-size:11.5px;color:#a12a2a;line-height:1.25;margin-top:1px;font-weight:400}
.prv-ap>span:first-child{min-width:0}
.chip-falta{display:block;font-size:11px;color:#a12a2a;font-weight:400;white-space:normal}`;
    document.head.appendChild(st);
  }
  const nat = (v) => (v < 0 ? "crédito" : "débito");
  const pesosN = (v) => $m(Math.abs(v || 0)) + (v ? " " + nat(v) : "");
  const corto = (et) => String(et || "").replace(/^Cuenta\s+/, "").replace(" (no debería tener saldo)", "");
  window.faltaTexto = function (i) {
    const m = +i.mio || 0, c = +i.correcto || 0, nom = esc(corto(i.etiqueta));
    let por;
    if (i.correcto === undefined) por = "no cuadra con la clave";
    else if (!c && m) por = `le sobra: tiene ${pesosN(m)} y esta cuenta no debería tener saldo (registró algo que no iba, o en la cuenta equivocada)`;
    else if (!m && c) por = `le falta: no tiene saldo y debe dar ${pesosN(c)} (no registró ese movimiento, o lo puso en otra cuenta)`;
    else if (m * c < 0) por = `está al revés: tiene ${pesosN(m)} y debe ser ${pesosN(c)} (débito y crédito cambiados)`;
    else if (Math.abs(m - c) > 1) { const d = Math.abs(m) - Math.abs(c); por = `tiene ${pesosN(m)} y debe dar ${pesosN(c)}: le ${d > 0 ? "sobran" : "faltan"} ${$m(Math.abs(d))}`; }
    else if (i.correcto_cant != null) por = `el valor está bien pero la cantidad no: tiene ${cnt(i.mio_cant)} u y debe tener ${cnt(i.correcto_cant)} u`;
    else por = "no cuadra con la clave";
    return `<span class="que">${nom}</span> <span class="por">— ${por}</span>`;
  };
  // caja roja con lo que falta en UN ejercicio (resultado R de comparar, documentos y otras tareas)
  window.cajaFalta = function (R, docs, extras) {
    if (!R || R.sin_clave) return "";
    const mal = (R.items || []).filter((i) => !i.ok);
    const fDocs = (docs || []).filter((d) => d.mio < d.clave);
    const fExt = (extras || []).filter((x) => !x.ok);
    if (!mal.length && !fDocs.length && !fExt.length)
      return `<div class="falta ok"><h4>✔ No le falta nada: ${R.total} de ${R.total} saldos correctos${(extras || []).length ? " y las tareas de caja hechas" : ""}</h4></div>`;
    const n = mal.length + fExt.length;
    return `<div class="falta"><h4>✘ Le falta${n === 1 ? "" : "n"} ${n} cosa${n === 1 ? "" : "s"}${mal.length ? ` · ${R.correctas} de ${R.total} saldos bien` : ""}</h4>
      ${mal.length ? `<ol>${mal.map((i) => `<li>${faltaTexto(i)}</li>`).join("")}</ol>` : ""}
      ${fExt.length ? `<div class="${mal.length ? "otros" : ""}"><ol${mal.length ? ` start="${mal.length + 1}"` : ""}>${fExt.map((x) => `<li><span class="que">${esc(x.txt)}</span> <span class="por">— ${esc(x.det || "no lo ha hecho")}</span></li>`).join("")}</ol></div>` : ""}
      ${fDocs.length ? `<div class="otros por">Documentos que todavía no aparecen (comparado con la clave): ${fDocs.map((d) => `<b>${esc(d.nombre)}</b>: le falta${d.clave - d.mio === 1 ? "" : "n"} ${d.clave - d.mio} (tiene ${d.mio} de ${d.clave})`).join(" · ")}</div>` : ""}</div>`;
  };
  // en «Errores y documentos»: lo que le falta frente a la clave de los ejercicios de ese libro
  window.cajaFaltaErrores = function (lista) {
    if (!lista || !lista.length) return "";
    return lista.map((x) => `<div class="tarjeta"><h3 style="margin:0 0 4px">Contra la clave: ${esc(x.titulo)} <span class="etq ${x.cuadro ? "v" : x.correctas ? "a" : ""}">${x.cuadro ? "✔ " : ""}${x.correctas}/${x.total}</span></h3>
      ${cajaFalta({ correctas: x.correctas, total: x.total, items: x.mal }, null, x.extras)}</div>`).join("");
  };
  // texto corto para listas: «Falta: Caja general, Clientes nacionales y 3 más»
  window.faltaCorta = function (faltan, max) {
    if (!faltan || !faltan.length) return "";
    max = max || 3;
    const v = faltan.slice(0, max).map((x) => esc(x)).join(", ");
    return `Falta: ${v}${faltan.length > max ? ` y ${faltan.length - max} más` : ""}`;
  };
})();

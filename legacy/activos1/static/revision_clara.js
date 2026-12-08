/* ================================================================== Revisión con la clave, en un solo flujo claro (2026-11-29)
   Activos I y II (se carga después de espacio.js). Solo cambia cómo se ve; usa las mismas rutas y los mismos botones de antes.
   1) #/revision: escoger qué se revisa (todo, una práctica, conciliación o asientos) → un aprendiz por línea con su estado.
   2) #/revision/<id>: el aprendiz con lo que tiene mal, botón Corregir, y cada práctica en su pestaña. Lo demás en «Más acciones».
   Para volver a la pantalla anterior: quitar esta línea del index.html. */
(function () {
  if (typeof RUTAS === "undefined" || !RUTAS.revision) return;
  const A2 = (window.TALLER === "activos2");
  const previa = RUTAS.revision; // cadena vieja: panel.js + correccion.js + devoluciones.js
  const q = (s, r) => (r || document).querySelector(s), qq = (s, r) => [...(r || document).querySelectorAll(s)];
  const LS = { get(k, d) { try { const v = localStorage.getItem("rc_" + k); return v == null ? d : v; } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem("rc_" + k, v); } catch (e) {} } };
  let LISTA = null, LISTA_F = null;

  const st = document.createElement("style");
  st.textContent = `
.rc-pasos{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:10px;align-items:end;margin:6px 0 4px}
.rc-pasos label{font-size:12.5px;font-weight:700;color:var(--suave);display:block;margin-bottom:4px}
.rc-pasos select,.rc-pasos input{margin:0;width:100%}
.rc-num{display:inline-flex;align-items:center;justify-content:center;width:20px;height:20px;border-radius:50%;background:var(--verde);color:#fff;font-size:12px;margin-right:4px}
.rc-res{display:flex;flex-wrap:wrap;gap:8px;margin:12px 0 6px}
.rc-res button{border:1px solid var(--borde);background:#fff;border-radius:20px;padding:6px 14px;font:inherit;font-size:14px;cursor:pointer;color:var(--texto)}
.rc-res button.on{border-color:var(--verde);background:var(--verde-c,#e3f4f1);font-weight:700}
.rc-tab{width:100%;border-collapse:collapse}
.rc-tab th{text-align:left;font-size:12.5px;color:var(--suave);font-weight:700;padding:8px 10px;border-bottom:2px solid var(--borde)}
.rc-tab td{padding:9px 10px;border-bottom:1px solid var(--borde);vertical-align:middle}
.rc-tab tr:hover td{background:#fafbfc}
.rc-tab .rc-nom a{font-weight:700;color:var(--texto);text-decoration:none}.rc-tab .rc-nom a:hover{text-decoration:underline}
.rc-tab .rc-emp{color:var(--suave);font-size:13.5px}
.rc-tab .rc-acc{text-align:right;white-space:nowrap}.rc-tab .rc-acc .btn{margin-left:6px}
.rc-est{display:inline-block;border-radius:20px;padding:3px 11px;font-size:13px;font-weight:700;white-space:nowrap}
.rc-est.ok{background:#e3f5ec;color:#11683f}.rc-est.mal{background:#fde8e8;color:#a12a2a}.rc-est.no{background:#eef1f5;color:#5b6773}.rc-est.sin{background:#fff3d6;color:#7a5600}
.rc-cab{display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between}
.rc-cab .izq,.rc-cab .der{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.rc-cab select{width:auto;min-width:260px;max-width:100%;margin:0}
.rc-quien{display:flex;flex-wrap:wrap;gap:14px;align-items:center;justify-content:space-between;margin-top:12px}
.rc-quien h1{margin:0;font-size:24px}.rc-quien .sub{margin:2px 0 0}
.rc-botones{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.rc-botones .btn{margin:0}
.rc-botones .ei-menu{min-width:300px}
.rc-contra{display:block;font-size:11px;font-weight:400;color:var(--suave);max-width:240px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rc-contra-l{margin:8px 0 0;line-height:1.6}
.rc-unacol .prv{display:block}.rc-unacol .prv-izq{display:none}
.rc-unacol .prv-cab,.rc-viejo{display:none!important}
.rc-falta-txt{font-size:14px;margin:8px 0 0;color:var(--suave)}
.rc-prac{display:flex;gap:8px;flex-wrap:wrap;margin:0 0 8px}
@media (max-width:700px){.rc-tab .rc-emp{display:none}.rc-tab .rc-acc .btn.gris{display:none}}
@media print{.rc-pasos,.rc-res,.rc-acc,.rc-cab,.rc-botones{display:none!important}}`;
  document.head.appendChild(st);

  // ---------------------------------------------------------------- datos
  async function lista(forzar) {
    if (!LISTA || forzar || LISTA_F !== (S.estado.ficha || {}).id) { LISTA = await api("instructor/revision"); LISTA_F = (S.estado.ficha || {}).id; }
    return LISTA;
  }
  function ejerciciosDe(L) {
    const m = new Map();
    L.empresas.forEach((e) => e.ejercicios.forEach((x) => { if (!m.has(x.id)) m.set(x.id, x); }));
    return [...m.values()];
  }
  // estado de un aprendiz para lo escogido: {k: ok|mal|no|sin|nada, txt, falta:[...]}
  function estado(a, e, sel) {
    if (sel === "conc") {
      if (!a.conc) return { k: "nada", txt: "—" };
      return a.conc.hechos === a.conc.total ? { k: "ok", txt: `✔ Terminada ${a.conc.hechos}/${a.conc.total} pasos` } : a.conc.hechos ? { k: "mal", txt: `✘ Lleva ${a.conc.hechos} de ${a.conc.total} pasos` } : { k: "no", txt: "○ No ha empezado" };
    }
    if (sel === "asi") {
      const x = a.asientos;
      if (!x || !x.total) return { k: "nada", txt: "—" };
      return x.pendientes ? { k: "mal", txt: `✘ ${x.ok}/${x.total} bien · ${x.pendientes} pendiente${x.pendientes === 1 ? "" : "s"}` } : { k: "ok", txt: `✔ ${x.ok}/${x.total} bien hechos` };
    }
    const exs = sel === "todo" ? e.ejercicios : e.ejercicios.filter((x) => String(x.id) === String(sel));
    if (!exs.length) return { k: "nada", txt: sel === "todo" ? "Sin prácticas" : "No aplica a su empresa" };
    const rs = exs.map((x) => a.ej[x.id]).filter(Boolean);
    if (!rs.length || rs.every((r) => r.sin_clave)) return { k: "sin", txt: "Sin clave todavía" };
    const con = rs.filter((r) => !r.sin_clave);
    if (con.every((r) => r.empezo === false)) return { k: "no", txt: "○ No ha empezado" };
    const ok = con.reduce((s, r) => s + (r.correctas || 0), 0), tot = con.reduce((s, r) => s + (r.total || 0), 0);
    const falta = []; con.forEach((r) => (r.faltan || []).forEach((n) => { if (!falta.includes(n)) falta.push(n); }));
    if (tot && ok === tot) return { k: "ok", txt: `✔ Al día ${ok}/${tot}` };
    const sinEmp = con.filter((r) => r.empezo === false).length;
    return { k: "mal", txt: `✘ ${ok}/${tot} saldos bien${sinEmp ? ` · ${sinEmp} sin empezar` : ""}`, falta };
  }

  // ---------------------------------------------------------------- 1) lista
  async function pintarLista() {
    if (S.estado.empresa || S.estado.practica) { // igual que antes: la revisión es vista general, fuera de toda empresa
      await api("instructor/salir", { body: {} });
      S.estado = await (await fetch("api/estado")).json();
      S.m = null;
    }
    const L = await lista(true);
    const exs = ejerciciosDe(L);
    let sel = LS.get("sel", "todo");
    const opciones = [["todo", "Todo junto (todas las prácticas)"], ...exs.map((x) => [String(x.id), `Práctica «${x.titulo}»${x.sin_clave ? " (sin clave)" : ""}`]),
      ...(L.empresas.some((e) => e.aprendices.some((a) => a.conc)) ? [["conc", "Conciliación bancaria"]] : []),
      ...(L.empresas.some((e) => e.aprendices.some((a) => a.asientos && a.asientos.total)) ? [["asi", "Asientos que elaboran los aprendices"]] : [])];
    if (!opciones.find((o) => o[0] === sel)) sel = "todo";
    let emp = LS.get("emp", "");
    if (emp && !L.empresas.find((e) => String(e.id) === emp)) emp = "";
    let ver = LS.get("ver", "todos"), busca = "";
    const total = L.empresas.reduce((s, e) => s + e.aprendices.length, 0);

    marco("Revisión con la clave", `<h1>Revisión con la clave</h1>
      <p class="sub">Escoja qué quiere revisar. Abajo sale cada aprendiz en una sola línea. Toque <b>Revisar</b> para ver qué tiene mal, y <b>Corregir</b> para entrar a su cuenta.</p>
      <div class="tarjeta"><div class="rc-pasos">
        <div><label><span class="rc-num">1</span>¿Qué quiere revisar?</label><select id="rcsel">${opciones.map(([k, t]) => `<option value="${k}" ${k === sel ? "selected" : ""}>${esc(t)}</option>`).join("")}</select></div>
        <div><label><span class="rc-num">2</span>¿De qué empresa?</label><select id="rcemp"><option value="">Todas las empresas (${total} aprendices)</option>${L.empresas.map((e) => `<option value="${e.id}" ${String(e.id) === emp ? "selected" : ""}>${esc(e.nombre)} (${e.aprendices.length})</option>`).join("")}</select></div>
        <div><label>Buscar</label><input id="rcbus" placeholder="Nombre del aprendiz…"></div>
        <div id="rcentrar"></div></div>
        <div class="ayuda rc-contra-l" id="rccontra"></div>
        <div class="rc-res" id="rcres"></div>
        <div class="tabla-env"><table class="rc-tab" id="rctab"></table></div></div>`);
    const pinta = () => {
      const filas = [];
      L.empresas.forEach((e) => { if (emp && String(e.id) !== emp) return; e.aprendices.forEach((a) => filas.push({ a, e, s: estado(a, e, sel) })); });
      const f = busca.trim().toLowerCase();
      const vis0 = filas.filter((x) => !f || x.a.nombre.toLowerCase().includes(f));
      const n = { todos: vis0.length, mal: vis0.filter((x) => x.s.k === "mal").length, no: vis0.filter((x) => x.s.k === "no").length, ok: vis0.filter((x) => x.s.k === "ok").length };
      q("#rcres").innerHTML = [["todos", `Todos (${n.todos})`], ["mal", `✘ Les falta algo (${n.mal})`], ["no", `○ No han empezado (${n.no})`], ["ok", `✔ Al día (${n.ok})`]]
        .map(([k, t]) => `<button data-rcver="${k}" class="${ver === k ? "on" : ""}">${t}</button>`).join("");
      const vis = vis0.filter((x) => ver === "todos" || x.s.k === ver);
      q("#rctab").innerHTML = `<tr><th>Aprendiz</th>${emp ? "" : "<th>Empresa</th>"}<th>Estado</th><th></th></tr>` + (vis.map(({ a, e, s }) => `<tr>
        <td class="rc-nom"><a href="#/revision/${a.id}">${esc(a.nombre)}</a>${a.tiene_libro ? "" : ' <span class="ayuda">· no ha entrado</span>'}</td>
        ${emp ? "" : `<td class="rc-emp">${esc(e.nombre)}</td>`}
        <td><span class="rc-est ${s.k === "nada" ? "no" : s.k}" ${s.falta && s.falta.length ? `title="Le falta: ${esc(s.falta.join(", "))}"` : ""}>${esc(s.txt)}</span></td>
        <td class="rc-acc"><a class="btn sec peq" href="#/revision/${a.id}">Revisar →</a><button class="btn gris peq" data-como="${a.id}" title="Entrar a su cuenta para corregir">✏️ Corregir</button></td></tr>`).join("")
        || `<tr><td colspan="4" class="ayuda" style="padding:16px">No hay aprendices con ese filtro.</td></tr>`);
      const xs = sel === "todo" ? exs : exs.filter((x) => String(x.id) === String(sel));
      q("#rccontra").innerHTML = sel === "conc" || sel === "asi" ? "" : `<b>Contra qué se compara:</b> ${xs.length ? xs.map((x) => `«${esc(x.titulo)}» → ${x.sin_clave ? '<span style="color:#a12a2a">todavía sin clave</span>' : "su clave"}`).join(" · ") : "—"}. Para cambiarla (otra clave, una clave en Excel, el libro de un aprendiz o «Mi solución»), toque <b>Revisar</b> en un aprendiz y use «Comparar con» en la pestaña de la práctica o del taller general, o vaya a <a href="#/ejercicios">Ejercicios y avance</a>. <button class="btn gris peq" id="rcvieja" style="margin-left:6px">Ver la tabla de antes (todas las prácticas en columnas)</button>`;
      const bv = q("#rcvieja"); if (bv) bv.onclick = () => { LS.set("vieja", "1"); RUTAS.revision([]); };
      const E = emp && L.empresas.find((e) => String(e.id) === emp);
      q("#rcentrar").innerHTML = E ? `<button class="btn gris" data-prv-emp="${E.id}" title="Entrar a la empresa (datos de arranque del grupo)">🏢 Entrar a ${esc(E.nombre)}</button>` : "";
      qq("[data-rcver]").forEach((b) => b.onclick = () => { ver = b.dataset.rcver; LS.set("ver", ver); pinta(); });
    };
    q("#rcsel").onchange = (ev) => { sel = ev.target.value; LS.set("sel", sel); pinta(); };
    q("#rcemp").onchange = (ev) => { emp = ev.target.value; LS.set("emp", emp); pinta(); };
    q("#rcbus").oninput = (ev) => { busca = ev.target.value; pinta(); };
    pinta();
    const t = $(".barra .titulo"); if (t && S.estado.ficha && !$(".barra .chip")) t.insertAdjacentHTML("afterend", `<span class="chip">Toda la ${esc(S.estado.ficha.nombre)}</span>`);
  }

  // ---------------------------------------------------------------- 2) un aprendiz
  async function pintarAprendiz(p) {
    await previa(p); // pinta lo de siempre (con «Devolver», «Errores y documentos», devueltos…) y aquí se ordena
    const uid = +p[0], der = q(".prv-der");
    if (!der) return;
    q("#app") && document.body.classList.add("rc-unacol");
    const cab = q(".prv-cab", der), irA = qq(":scope > .tarjeta", der).find((t) => t.querySelector("[data-prv-libro],[data-como]"));
    const h1 = q(":scope > h1", der), sub = h1 && h1.nextElementSibling && h1.nextElementSibling.matches("p.sub") ? h1.nextElementSibling : null;
    const chips = sub && sub.nextElementSibling && sub.nextElementSibling.matches(".acciones") ? sub.nextElementSibling : null;
    const dev = q("#devrev", der);
    // tarjetas de cada práctica, asientos y conciliación (lo que queda debajo del nombre)
    const resto = qq(":scope > .tarjeta, :scope > details.tarjeta", der).filter((t) => t !== irA && t !== dev);
    const asientos = resto.filter((t) => /^\s*Asientos contables elaborados/.test((q("h3", t) || {}).textContent || ""));
    const concs = resto.filter((t) => /^\s*Conciliación bancaria/.test((q("h3", t) || {}).textContent || ""));
    const pracs = resto.filter((t) => !asientos.includes(t) && !concs.includes(t) && q("h3", t));

    // botones de antes, a su nuevo sitio
    const bLibro = irA && q("[data-prv-libro]", irA), bComo = irA && q("[data-como]", irA), bDev = irA && q("#bdevrev", irA), bErr = irA && q("#bcrerr", irA);
    const bPracs = irA ? qq("[data-prv-prac]", irA) : [];
    const ant = cab && qq("a.btn", cab).find((a) => a.textContent.trim().startsWith("←")), sig = cab && qq("a.btn", cab).find((a) => a.textContent.trim().endsWith("→"));
    const pos = cab && q(".ayuda", cab);
    const L = LISTA; // si viene de la lista, ya está; si no, se llena el desplegable después
    const opcAp = (LL) => LL.empresas.map((e) => `<optgroup label="${esc(e.nombre)}">${e.aprendices.map((a) => `<option value="${a.id}" ${a.id === uid ? "selected" : ""}>${esc(a.nombre)}</option>`).join("")}</optgroup>`).join("");

    const top = document.createElement("div");
    top.className = "tarjeta rc-top";
    top.innerHTML = `<div class="rc-cab"><div class="izq"><a class="btn gris peq" href="#/revision">← Lista de aprendices</a>
        <select id="rcap" title="Pasar a otro aprendiz">${L ? opcAp(L) : `<option>${esc(h1 ? h1.textContent : "")}</option>`}</select>
        <span class="rc-nav"></span>${pos ? `<span class="ayuda">${esc(pos.textContent)}</span>` : ""}</div></div>
      <div class="rc-quien"><div class="rc-nombre"></div><div class="rc-botones"></div></div>
      <div class="rc-chips"></div>`;
    der.insertBefore(top, der.firstChild);
    if (ant) { ant.classList.add("gris"); q(".rc-nav", top).appendChild(ant); }
    if (sig) { sig.classList.add("gris"); q(".rc-nav", top).appendChild(sig); }
    if (h1) q(".rc-nombre", top).appendChild(h1);
    if (sub) q(".rc-nombre", top).appendChild(sub);
    if (chips) { chips.style.margin = "8px 0 0"; q(".rc-chips", top).appendChild(chips); }
    const bot = q(".rc-botones", top);
    if (bComo) { bComo.className = "btn"; bComo.textContent = "✏️ Corregir en su cuenta"; bot.appendChild(bComo); }
    if (bDev) { bDev.className = "btn sec"; bot.appendChild(bDev); }
    // Más acciones
    const mas = document.createElement("div");
    mas.className = "ei-fil ei-mas";
    mas.innerHTML = `<button type="button" class="ei-bt">Más acciones ▾</button><div class="ei-menu der"></div>`;
    const menu = q(".ei-menu", mas);
    const meter = (el, txt) => { if (!el) return; el.className = "ei-mi"; if (txt) el.textContent = txt; menu.appendChild(el); };
    meter(bErr, "🔎 Errores y documentos (cómo corregir)");
    meter(bLibro, "📒 Ver sus libros (taller general)");
    bPracs.forEach((b) => meter(b, `🧪 Ver su práctica «${(b.textContent.match(/«(.*)»/) || [, ""])[1]}»`));
    const imp = document.createElement("button"); imp.type = "button"; imp.onclick = () => window.print(); meter(imp, "🖨 Imprimir esta revisión");
    const vv = document.createElement("button"); vv.type = "button"; vv.onclick = () => { LS.set("vieja", "1"); RUTAS.revision([String(uid)]); }; meter(vv, "↩ Ver esta revisión como antes");
    if (sub && irA) {
      const eid = (LISTA && (LISTA.empresas.find((e) => e.aprendices.some((a) => a.id === uid)) || {}).id) || null;
      if (eid) { const be = document.createElement("button"); be.type = "button"; be.dataset.prvEmp = eid; meter(be, "🏢 Entrar a su empresa"); }
    }
    q(".ei-bt", mas).onclick = (ev) => { ev.stopPropagation(); const ab = menu.classList.contains("abre"); qq(".ei-menu.abre").forEach((x) => x.classList.remove("abre")); menu.classList.toggle("abre", !ab); };
    bot.appendChild(mas);
    const tt = q(".barra .titulo"); if (tt) tt.textContent = "Revisión con la clave";
    if (irA) irA.classList.add("rc-viejo");
    if (cab) cab.classList.add("rc-viejo");

    // pestañas: una por práctica + asientos + conciliación + devueltos
    const grupos = [];
    pracs.forEach((t, i) => {
      const tit = ((q("h3", t) || {}).textContent || `Práctica ${i + 1}`).trim();
      const etq = q(".entre .etq", t), bien = etq && etq.classList.contains("v"), sinClave = /todavía no tiene clave/.test(t.textContent);
      const pp = q("details.pp", t);
      if (pp) { pp.setAttribute("open", ""); const ent0 = q(".entre", t); if (ent0) ent0.after(pp); } // «Comparar con» siempre a la vista
      else if (!sinClave && !q(".rc-sinpp", t)) { const ent0 = q(".entre", t); if (ent0) ent0.insertAdjacentHTML("afterend", '<p class="ayuda rc-sinpp" style="margin:6px 0">Se compara contra <b>la clave de esta práctica</b>. Cuando el aprendiz empiece, aquí mismo sale «Comparar con» para escoger otra clave, una clave de Excel o el libro de otro aprendiz.</p>'); }
      const bp = bPracs.find((b) => (b.textContent || "").includes(tit));
      grupos.push({ id: "p" + i, t: tit, n: sinClave ? "sin clave" : etq ? (bien ? "✔" : "✘ " + etq.textContent.trim()) : "", els: [t] });
      if (!A2 && !sinClave && !q(".rc-prac", t)) {
        const ent = q(".entre", t);
        if (ent) ent.insertAdjacentHTML("afterend", `<div class="rc-prac no-imp"><button class="btn sec peq" data-como="${uid}">✏️ Corregir en su cuenta</button>${bp ? `<button class="btn gris peq" data-prv-prac="${uid}" data-x="${bp.dataset.x}">🧪 Ver su práctica</button>` : ""}</div>`);
      }
    });
    if (typeof pasoSlot === "function") {
      const tg = document.createElement("div");
      tg.className = "tarjeta rc-tg";
      tg.innerHTML = `<h3 style="margin:0 0 4px">${A2 ? "📒 Sus libros" : "📒 Taller general (sus libros)"}</h3>
        <p class="ayuda" style="margin:0 0 8px">Aquí escoge <b>contra qué se compara</b> el libro de este aprendiz: la clave de un ejercicio, una clave cargada desde Excel o el libro de otro aprendiz o el suyo («Mi solución»). Lo que escoja queda guardado para toda la ficha y se puede cambiar cuando quiera.</p>
        ${pasoSlot({ uid, abierto: true })}`;
      der.appendChild(tg);
      grupos.push({ id: "tg", t: A2 ? "📒 Sus libros" : "📒 Taller general", n: "", els: [tg] });
    }
    if (asientos.length) grupos.push({ id: "asi", t: "Asientos", n: (q(".etq", asientos[0]) || {}).textContent || "", els: asientos });
    if (concs.length) grupos.push({ id: "conc", t: "Conciliación bancaria", n: concs.length > 1 ? String(concs.length) : "", els: concs });
    if (dev) { dev.open = true; grupos.push({ id: "dev", t: "↩ Devuelto para corregir", n: (dev.textContent.match(/(\d+) pendiente/) || [, ""])[1] ? "✘ " + dev.textContent.match(/(\d+) pendiente/)[1] : "", els: [dev] }); }
    if (grupos.length) {
      const elegido = LS.get("sel", "todo");
      let act = LS.get("tab", "");
      const porSel = pracs.findIndex((t) => { const x = (LISTA ? ejerciciosDe(LISTA) : []).find((e) => String(e.id) === elegido); return x && ((q("h3", t) || {}).textContent || "").trim() === x.titulo; });
      if (porSel >= 0) act = "p" + porSel; else if (elegido === "conc" && concs.length) act = "conc"; else if (elegido === "asi" && asientos.length) act = "asi";
      if (!grupos.find((g) => g.id === act)) act = (grupos.find((g) => /^✘/.test(g.n)) || grupos[0]).id;
      const barra = document.createElement("div");
      barra.className = "ei-tabs no-imp";
      const pon = () => {
        barra.innerHTML = grupos.map((g) => `<button type="button" data-rctab="${g.id}" class="${g.id === act ? "act" : ""}">${esc(g.t)}${g.n ? ` <span class="${/^✘/.test(g.n) ? "n" : ""}">${esc(g.n)}</span>` : ""}</button>`).join("");
        grupos.forEach((g) => g.els.forEach((el) => el.classList.toggle("ei-oculto", g.id !== act)));
        qq("[data-rctab]", barra).forEach((b) => b.onclick = () => { act = b.dataset.rctab; LS.set("tab", act); pon(); });
        if (barra._mira) barra._mira();
      };
      top.after(barra);
      // el contenido de las pestañas, en orden, justo debajo de la barra
      let ref = barra;
      grupos.forEach((g) => g.els.forEach((el) => { ref.after(el); ref = el; }));
      if (grupos.length > 1) pon(); else barra.remove();
      contraQue(grupos, barra);
    }

    // desplegable de aprendices (si no venía de la lista, se llena aquí)
    const sel = q("#rcap");
    sel.onchange = () => { location.hash = "#/revision/" + sel.value; };
    if (!L) lista().then((LL) => { if (sel.isConnected) { sel.innerHTML = opcAp(LL); } }).catch(() => {});
  }

  // en cada pestaña, debajo del nombre, «contra: …» (lo que está escogido en su «Comparar con»)
  function contraQue(grupos, barra) {
    const mira = () => grupos.forEach((g) => {
      const s = g.els.map((el) => q("select[data-pp-clave]", el)).find(Boolean);
      const b = q(`[data-rctab="${g.id}"]`, barra);
      if (!s || !b) return;
      const o = s.options[s.selectedIndex];
      const txt = !o || s.value === "none" ? "sin clave" : o.textContent.replace(/^[✔✘][^·]*·\s*/, "").replace(/\s*\(la del ejercicio\)/, "");
      let c = q(".rc-contra", b);
      if (!c) { b.insertAdjacentHTML("beforeend", '<small class="rc-contra"></small>'); c = q(".rc-contra", b); }
      c.textContent = "contra: " + txt;
    });
    barra._mira = mira;
    const ob = new MutationObserver(mira);
    grupos.forEach((g) => g.els.forEach((el) => ob.observe(el, { childList: true, subtree: true })));
    document.addEventListener("change", (ev) => { if (ev.target.matches && ev.target.matches("select[data-pp-clave]")) setTimeout(mira, 50); });
    mira();
  }

  // «Vista de antes»: la tabla con todas las prácticas en columnas y el panel con la lista a la izquierda
  const VIEJA = () => LS.get("vieja", "0") === "1";
  function botonNueva() {
    const h = q("#app h1") || q(".prv-der");
    if (!h || q("#rcnueva")) return;
    h.insertAdjacentHTML("beforebegin", '<div class="acciones no-imp" id="rcnueva" style="margin:0 0 8px"><button class="btn sec peq">✨ Volver a la vista nueva de la revisión</button></div>');
    q("#rcnueva button").onclick = () => { LS.set("vieja", "0"); RUTAS.revision(location.hash.replace(/^#\/revision\/?/, "").split("/").filter(Boolean)); };
  }

  RUTAS.revision = async (p) => {
    document.body.classList.remove("rc-unacol");
    if (!esInstr()) return previa(p);
    if (VIEJA()) { await previa(p); botonNueva(); return; }
    if (p[0] && p[1]) p = [p[1]]; // #/revision/<empresa>/<aprendiz> (enlace del Aula)
    return p[0] ? pintarAprendiz(p) : pintarLista();
  };
  // al salir de la revisión, quitar la vista de una columna
  window.addEventListener("hashchange", () => { if (!location.hash.startsWith("#/revision/")) document.body.classList.remove("rc-unacol"); });
})();

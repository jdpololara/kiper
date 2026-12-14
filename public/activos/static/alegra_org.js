/* ================================================================== Organización tipo Alegra (2026-11-29) · Activos I y II
   Se carga después de espacio.js y revision_clara.js. Solo pantalla: usa las rutas y los datos que ya existían.
   1) Menú del instructor: «Tablero de tareas» y «Herramientas» (página de tarjetas: calculadora, arqueo sorpresa, arqueos, actas).
   2) Tablero de tareas: columnas Por hacer / En corrección / Hecho (entregas de talleres y documentos devueltos).
   3) Dentro de una empresa: primer renglón del menú «← Volver a mi inicio».
   4) Aprendiz: «Pasos de su práctica» (N de M) al empezar su Inicio.
   5) Configuración en tarjetas por tema.
   Para volver atrás: quitar esta línea del index.html. */
(function () {
  if (typeof RUTAS === "undefined") return;
  const A1 = (window.TALLER !== "activos2");
  const q = (s, r) => (r || document).querySelector(s), qq = (s, r) => [...(r || document).querySelectorAll(s)];
  const yo = () => esInstr() && !(typeof corrigiendo === "function" && corrigiendo());
  const sub = () => location.hash.replace(/^#\/?/, "").split("/");
  const LS = { get(k, d) { try { const v = localStorage.getItem("ao_" + k); return v == null ? d : v; } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem("ao_" + k, v); } catch (e) {} } };
  const svg = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
  const IC = {
    tablero: svg('<rect x="3" y="4" width="5" height="16" rx="1.5"/><rect x="10" y="4" width="5" height="10" rx="1.5"/><rect x="17" y="4" width="4" height="13" rx="1.5"/>'),
    herr: svg('<path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.4-.6-.6-2.4z"/>'),
    volver: svg('<path d="M15 18l-6-6 6-6"/>'),
    calc: svg('<rect x="5" y="2" width="14" height="20" rx="2"/><path d="M8 6h8M8 11h.01M12 11h.01M16 11h.01M8 15h.01M12 15h.01M16 15h.01M8 19h.01M12 19h4"/>'),
    caja: svg('<rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/><path d="M6 12h.01M18 12h.01"/>'),
    acta: svg('<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6M8 13h8M8 17h5"/>'),
    lupa: svg('<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/>'),
    ojo: svg('<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>'),
  };

  const st = document.createElement("style");
  st.textContent = `
.nav a.ao-volver{color:var(--verde-o,#0f6b62);font-weight:600;margin-bottom:6px}
#bvgen{display:none!important}
.ao-cab{display:flex;flex-wrap:wrap;gap:12px;align-items:flex-end;justify-content:space-between;margin-bottom:14px}
.ao-cab h1{margin:0}.ao-cab .sub{margin:4px 0 0}
.ao-tarjetas{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:14px}
.ao-t{background:#fff;border:1px solid var(--borde);border-radius:12px;padding:16px;display:flex;flex-direction:column;gap:8px;text-decoration:none;color:var(--texto);cursor:pointer;text-align:left;font:inherit;transition:box-shadow .15s,border-color .15s}
.ao-t:hover{border-color:var(--verde);box-shadow:0 6px 18px rgba(0,0,0,.07)}
.ao-t .ic{width:38px;height:38px;border-radius:10px;background:var(--verde-c,#e3f4f1);color:var(--verde-o,#0f6b62);display:flex;align-items:center;justify-content:center}
.ao-t .ic svg{width:20px;height:20px}
.ao-t b{font-size:15.5px}.ao-t span{font-size:13.5px;color:var(--suave);line-height:1.4}
.ao-t small{margin-top:auto;font-size:12px;color:var(--ambar,#7a5600)}
.ao-sec{font-size:15px;margin:22px 0 10px;color:var(--texto)}
.ao-kan{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px;align-items:start}
.ao-col{background:#eef1f4;border-radius:12px;padding:10px}
.ao-col h3{margin:2px 4px 10px;font-size:14.5px;display:flex;justify-content:space-between;align-items:center}
.ao-col h3 span{background:#fff;border-radius:20px;padding:1px 9px;font-size:12px;color:var(--suave)}
.ao-c{display:block;background:#fff;border-radius:10px;padding:10px 12px;margin-bottom:8px;text-decoration:none;color:var(--texto);border:1px solid transparent;box-shadow:0 1px 2px rgba(0,0,0,.05)}
.ao-c:hover{border-color:var(--verde)}
.ao-c b{display:block;font-size:14px}.ao-c .d{font-size:12.5px;color:var(--suave);margin-top:3px;line-height:1.35}
.ao-c .tg{display:inline-block;font-size:11px;font-weight:700;border-radius:20px;padding:1px 8px;margin-top:6px}
.ao-c .tg.r{background:#fde8e8;color:#a12a2a}.ao-c .tg.a{background:#fff3d6;color:#7a5600}.ao-c .tg.v{background:#e3f5ec;color:#11683f}.ao-c .tg.g{background:#eef1f5;color:#5b6773}
.ao-vacio{font-size:13px;color:var(--suave);text-align:center;padding:16px 6px}
.ao-mas{font-size:12.5px;color:var(--suave);text-align:center;padding:4px}
@media (max-width:900px){.ao-kan{grid-template-columns:1fr}}
.ao-pasos{display:grid;grid-template-columns:260px minmax(0,1fr);gap:0;background:#fff;border:1px solid var(--borde);border-radius:12px;overflow:hidden;margin:0 0 16px}
.ao-pasos .lis{background:#f7f9fa;padding:12px;border-right:1px solid var(--borde)}
.ao-pasos .lis button{display:flex;gap:8px;align-items:flex-start;width:100%;text-align:left;background:none;border:0;border-radius:8px;padding:8px;font:inherit;font-size:13.5px;cursor:pointer;color:var(--texto)}
.ao-pasos .lis button.act{background:#fff;box-shadow:0 1px 3px rgba(0,0,0,.08);font-weight:700}
.ao-pasos .lis button.ok{color:var(--suave);text-decoration:line-through}
.ao-pasos .lis i{flex:none;width:18px;height:18px;border-radius:50%;border:2px dashed #b6c0ca;display:inline-block;margin-top:1px}
.ao-pasos .lis button.ok i{border:0;background:#2e9d6a;color:#fff;font-style:normal;font-size:11px;text-align:center;line-height:18px}
.ao-pasos .lis button.ok i:after{content:"✓"}
.ao-pasos .pie{font-size:12px;color:var(--suave);padding:8px}
.ao-pasos .bar{height:6px;background:#e3e8ec;border-radius:6px;margin:4px 8px 0;overflow:hidden}.ao-pasos .bar>div{height:100%;background:var(--verde)}
.ao-pasos .det{padding:22px;display:flex;flex-direction:column;justify-content:center;gap:10px;position:relative}
.ao-pasos .det h3{margin:0;font-size:19px}.ao-pasos .det p{margin:0;color:var(--suave)}
.ao-pasos .det .btn{align-self:flex-start}
.ao-pasos .ocu{position:absolute;top:10px;right:14px;font-size:12px;color:var(--suave);background:none;border:0;cursor:pointer;text-decoration:underline}
.ao-pasos-ver{font-size:12.5px;margin:0 0 10px}
@media (max-width:760px){.ao-pasos{grid-template-columns:1fr}.ao-pasos .lis{border-right:0;border-bottom:1px solid var(--borde)}}
.ao-conf{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px;align-items:start}
.ao-conf>section{background:#fff;border:1px solid var(--borde);border-radius:12px;padding:16px}
.ao-conf>section>h3{margin:0 0 2px;font-size:16px;color:var(--verde-o,#0f6b62)}
.ao-conf>section>p.sub{margin:0 0 10px;font-size:13.5px}
.ao-conf .tarjeta{box-shadow:none;margin:8px 0 0}
.ao-conf .ao-full{grid-column:1/-1}
@media (max-width:900px){.ao-conf{grid-template-columns:1fr}}
@media print{.ao-pasos{display:none}}`;
  document.head.appendChild(st);

  // ---------------------------------------------------------------- 1) menú
  const menu0 = menu;
  menu = function () {
    let h = menu0();
    try {
      if (!S.estado || !S.estado.usuario || !yo()) return h;
      if (S.estado.empresa) {
        // dentro de una empresa: como Alegra, el primer renglón lleva de vuelta al inicio del instructor
        if (!h.includes("ao-volver")) h = `<a href="#/empresas" class="ao-volver" title="Salir de esta empresa y volver a su inicio">${IC.volver}<span class="nt">Volver a mi inicio</span></a>` + h;
        return h;
      }
      // fuera de empresa (menú de espacio.js): Tareas → Tablero; Arqueo sorpresa y Calculadora → Herramientas
      h = h.replace(/<a href="#\/aula" data-h="aula">[\s\S]*?<span class="nt">Tareas del instructor<\/span>/, `<a href="#/empresas/tablero" data-h="empresas/tablero">${IC.tablero}<span class="nt">Tablero de tareas</span>`);
      h = h.replace(/<a href="#\/arqueo_instr" data-h="arqueo_instr">[\s\S]*?<\/a>/, "");
      h = h.replace(/<a href="#" data-calc="1">[\s\S]*?<\/a>/, `<a href="#/empresas/herramientas" data-h="empresas/herramientas">${IC.herr}<span class="nt">Herramientas</span></a>`);
    } catch (e) { console.error("alegra_org menú", e); }
    return h;
  };

  // ---------------------------------------------------------------- rutas nuevas dentro de #/empresas/…
  const emp0 = RUTAS.empresas;
  RUTAS.empresas = async (p) => {
    const s = sub();
    if (yo() && s[1] === "herramientas") { await salir(); return herramientas(); }
    if (yo() && s[1] === "tablero") { await salir(); return tablero(); }
    const r = await emp0(p);
    if (yo() && s[1] === "configurar") configTarjetas();
    return r;
  };
  async function salir() {
    if (S.estado.empresa || S.estado.practica) {
      await api("instructor/salir", { body: {} });
      S.estado = await (await fetch("api/estado")).json();
      S.m = null;
    }
  }
  const repintarMenu = () => { const n = q(".nav"); if (n) { n.innerHTML = menu(); if (typeof navActivo === "function") navActivo(); } };

  // ---------------------------------------------------------------- 2) Herramientas en tarjetas
  function herramientas() {
    const t = (href, ic, tit, txt, extra = "") => `<a class="ao-t" href="${href}" ${extra}><div class="ic">${ic}</div><b>${tit}</b><span>${txt}</span></a>`;
    marco("Herramientas", `<div class="ao-cab"><div><h1>Herramientas</h1><p class="sub">Herramientas de apoyo para la clase. No mueven la contabilidad de ninguna empresa.</p></div></div>
      <h3 class="ao-sec">Cálculos</h3><div class="ao-tarjetas">
        ${t("#", IC.calc, "Calculadora", "Para sumar, restar y sacar porcentajes sin salir del sistema.", 'data-calc="1"')}</div>
      <h3 class="ao-sec">Caja y arqueos</h3><div class="ao-tarjetas">
        ${A1 && RUTAS.arqueo_instr ? t("#/arqueo_instr", IC.caja, "Arqueo sorpresa de caja", "Llegue a la caja de un Grupo Colaborativo y cuente el efectivo con ellos (sirve con el iPad).") : ""}
        ${RUTAS.arqueos ? t("#/arqueos", IC.lupa, "Arqueos con supervisor", "Los arqueos que hacen los aprendices entre empresas, paso a paso.") : ""}
        ${RUTAS.actas ? t("#/actas", IC.acta, "Repositorio de actas", "Todas las actas firmadas de arqueos y cierres de turno, con su visto bueno.") : ""}
        ${A1 ? `<div class="ao-t" style="cursor:default"><div class="ic">${IC.caja}</div><b>Caja de billetes y monedas</b><span>Está dentro de cada empresa, en el POS. Entre a una empresa y búsquela en el menú «Herramientas».</span></div>` : ""}</div>`);
    repintarMenu();
  }

  // ---------------------------------------------------------------- 3) Tablero de tareas
  async function tablero() {
    marco("Tablero de tareas", `<div class="ao-cab"><div><h1>Tablero de tareas</h1><p class="sub">Lo que tiene pendiente con sus aprendices, ordenado como en Alegra: por hacer, en corrección y hecho.</p></div>
      <a class="btn sec" href="#/aula">Ver el panel completo de tareas</a></div><div class="ao-kan" id="aokan"><div class="ao-col"><div class="ao-vacio">Cargando…</div></div></div>`);
    repintarMenu();
    const [devs, tal] = await Promise.all([
      api("instructor/devoluciones").catch(() => []),
      fetch("api/aula/talleres", { credentials: "same-origin" }).then((r) => r.json()).catch(() => ({ talleres: [] })),
    ]);
    const conE = (tal.talleres || []).filter((t) => t.recibe_entregas && !t.borrado);
    const ents = await Promise.all(conE.map((t) => fetch("api/aula/entregas/" + t.id, { credentials: "same-origin" }).then((r) => r.json()).then((d) => ({ t, filas: d.filas || [] })).catch(() => ({ t, filas: [] }))));
    const hacer = [], prog = [], hecho = [];
    const card = (href, tit, det, tag, cls) => `<a class="ao-c" href="${href}"><b>${esc(tit)}</b><div class="d">${det}</div>${tag ? `<span class="tg ${cls}">${esc(tag)}</span>` : ""}</a>`;
    ents.forEach(({ t, filas }) => {
      let cal = 0;
      filas.forEach((f) => {
        const tiene = (f.archivos || []).length;
        if (f.nota != null) { cal++; return; }
        if (!tiene) return;
        if (f.devuelto && (!f.ultima || f.ultima <= f.devuelto)) prog.push(card(`#/entregas/${t.id}`, f.nombre, `Taller «${esc(t.titulo)}» · ${esc(f.grupo || "")}`, "Devuelto: esperando que lo vuelva a subir", "a"));
        else hacer.push(card(`#/entregas/${t.id}`, f.nombre, `Entregó el taller «${esc(t.titulo)}» · ${esc(f.grupo || "")}`, f.tarde ? "Por calificar · llegó tarde" : "Por calificar", "r"));
      });
      if (cal) hecho.push(card(`#/entregas/${t.id}`, `Taller «${t.titulo}»`, `${cal} entrega${cal === 1 ? "" : "s"} calificada${cal === 1 ? "" : "s"}`, "Calificado", "v"));
    });
    (devs || []).forEach((v) => {
      const que = v.doc_numero ? `${esc(v.doc_numero)} · ${esc(v.libro || v.empresa || "")}` : esc(v.titulo || v.libro || "Libro");
      const obs = v.observacion ? ` — «${esc(String(v.observacion).slice(0, 80))}${String(v.observacion).length > 80 ? "…" : ""}»` : "";
      if (v.estado === "corregido") hacer.push(card("#/porcorregir", v.aprendiz, `Dice que ya corrigió: ${que}${obs}`, "Revisar la corrección", "r"));
      else if (v.estado === "por_corregir") prog.push(card("#/porcorregir", v.aprendiz, `Le devolvió: ${que}${obs}`, "Esperando al aprendiz", "a"));
      else if (v.estado === "aceptada") hecho.push(card("#/porcorregir", v.aprendiz, `Quedó bien: ${que}`, "Corrección aceptada", "v"));
    });
    const MAX = 25;
    const col = (ico, tit, L, vacio) => `<div class="ao-col"><h3>${ico} ${tit} <span>${L.length}</span></h3>${L.length ? L.slice(0, MAX).join("") + (L.length > MAX ? `<div class="ao-mas">y ${L.length - MAX} más…</div>` : "") : `<div class="ao-vacio">${vacio}</div>`}</div>`;
    const k = q("#aokan");
    if (!k) return;
    k.innerHTML = col("📌", "Por hacer", hacer, "¡Está al día! No tiene nada por calificar ni por revisar.")
      + col("⏳", "En corrección", prog, "No hay nada devuelto esperando al aprendiz.")
      + col("✅", "Hecho", hecho, "Aquí aparecen las entregas calificadas y las correcciones aceptadas.");
  }

  // ---------------------------------------------------------------- 5) Configuración en tarjetas
  function configTarjetas() {
    const v = q("#vista");
    if (!v || q(".ao-conf", v)) return;
    const cab = q(".ei-cab", v);
    const ficha = qq(".tarjeta", v).find((x) => /Ficha:/.test(x.textContent) && q("select", x));
    const chk = qq(".tarjeta, label, div", v).filter((x) => x.parentElement === v && q('input[type="checkbox"]', x));
    const asi = chk.find((x) => /elaboran los asientos/.test(x.textContent)), bor = chk.find((x) => /borrador/.test(x.textContent));
    const marca = qq(":scope > details, :scope > .tarjeta", v).find((x) => /Marca de agua/.test(x.textContent));
    const empH = qq(".entre", v).find((x) => /Empresas/.test((q("h1", x) || {}).textContent || ""));
    const empAcc = empH ? empH.nextElementSibling : null;
    const usados = new Set([cab, ficha, asi, bor, marca, empH, empAcc].filter(Boolean));
    const otros = [...v.children].filter((x) => !usados.has(x));
    const sec = (tit, txt, els, full) => { const s = document.createElement("section"); if (full) s.className = "ao-full"; s.innerHTML = `<h3>${tit}</h3><p class="sub">${txt}</p>`; els.filter(Boolean).forEach((e) => s.appendChild(e)); return s; };
    const g = document.createElement("div");
    g.className = "ao-conf";
    if (ficha) g.appendChild(sec("Fichas", "Cada ficha tiene sus propias empresas, aprendices y ejercicios.", [ficha]));
    if (empH || empAcc) {
      if (empH) { const h = q("h1", empH); if (h) h.remove(); const sb = q(".sub", empH); if (sb) sb.remove(); }
      g.appendChild(sec("Empresas y respaldo", "Crear la empresa de ejemplo del instructor o descargar el respaldo de todo el taller.", [empH, empAcc]));
    }
    if (asi || bor) g.appendChild(sec("Cómo trabajan los aprendices", "Si elaboran los asientos y si lo que registran queda primero en borrador.", [asi, bor], true));
    if (marca) g.appendChild(sec("Documentos impresos", "Marca de agua de los documentos que imprimen los aprendices.", [marca], true));
    if (otros.length) g.appendChild(sec("Otros ajustes", "", otros, true));
    if (cab) cab.after(g); else v.prepend(g);
    if (cab) { const p = q(".sub", cab); if (p) p.textContent = "Ajuste el taller por temas, como en la configuración de Alegra."; }
  }

  // ---------------------------------------------------------------- 4) Pasos de la práctica (aprendiz)
  const marco0 = marco;
  marco = function (titulo, html) {
    marco0(titulo, html);
    try {
      const h = location.hash.replace(/^#\/?/, "");
      if (h === "" && S.estado && S.estado.usuario && !esInstr() && S.estado.empresa && LS.get("ocultar_pasos", "") !== "1") pasos();
    } catch (e) { console.error("alegra_org pasos", e); }
  };
  let PASO_ACT = null;
  async function pasos() {
    const v = q("#vista");
    if (!v || q(".ao-pasos", v)) return;
    const [ej, au] = await Promise.all([api("ejercicios").catch(() => ({ ejercicios: [] })), fetch("api/aula/estado", { credentials: "same-origin" }).then((r) => r.json()).catch(() => ({}))]);
    if (!q("#vista") || q(".ao-pasos") || location.hash.replace(/^#\/?/, "") !== "") return;
    const exs = (ej.ejercicios || []);
    const P = (S.estado.practica && exs.find((x) => x.id === S.estado.practica.id)) || exs.find((x) => x.mio && !x.mio.cuadro) || exs[0];
    if (!P) return;
    const m = P.mio || { correctas: 0, total: 0, cuadro: false };
    const tid = (au.practica_talleres || {})["ej" + P.id];
    const porVer = (au.por_ver || []).some((t) => t.id === tid);
    const L = [];
    if (tid) L.push({ t: "Leer el taller de la práctica", ok: !porVer, d: "Lea el enunciado del taller antes de empezar: ahí dice qué debe registrar.", b: "Abrir el taller", href: "#/ejercicios" });
    L.push({ t: "Registrar los documentos", ok: m.correctas > 0, d: "Entre a la práctica y registre las compras, ventas, pagos y demás documentos del taller.", b: "Ir a la práctica", entrar: P.id });
    L.push({ t: `Cuadrar con la clave (${m.correctas} de ${m.total})`, ok: !!m.cuadro, d: m.cuadro ? "Todos sus saldos coinciden con la clave del instructor." : `Lleva ${m.correctas} de ${m.total} saldos bien. Revise qué le falta y corríjalo.`, b: "Ver qué me falta", href: "#/ejercicios/" + P.id });
    if (S.estado.asientos_aprendiz) L.push({ t: "Asientos al día", ok: !(S.estado.pendientes > 0), d: S.estado.pendientes > 0 ? `Tiene ${S.estado.pendientes} asiento(s) pendiente(s) por elaborar.` : "No tiene asientos pendientes.", b: "Ver asientos pendientes", href: "#/pendientes" });
    L.push({ t: "Corregir lo que devolvió el instructor", ok: !(S.estado.por_corregir > 0), d: S.estado.por_corregir > 0 ? `El instructor le devolvió ${S.estado.por_corregir} cosa(s) para corregir.` : "No tiene nada devuelto.", b: "Ver qué debo corregir", href: "#/porcorregir" });
    if (tid && (au.por_entregar || 0) >= 0) L.push({ t: "Entregar el trabajo", ok: !(au.por_entregar > 0), d: au.por_entregar > 0 ? "Suba su archivo con los conceptos o el taller resuelto." : "Ya entregó lo que se pide.", b: "Entregar mi trabajo", href: "#/ejercicios" });
    const hechos = L.filter((x) => x.ok).length;
    if (PASO_ACT == null || PASO_ACT >= L.length) PASO_ACT = Math.max(0, L.findIndex((x) => !x.ok));
    const box = document.createElement("div");
    box.className = "ao-pasos";
    const pinta = () => {
      const x = L[PASO_ACT];
      box.innerHTML = `<div class="lis"><div style="font-weight:700;font-size:14px;padding:4px 8px 8px">Pasos de su práctica<div class="ayuda" style="font-weight:400">«${esc(P.titulo)}»</div></div>
        ${L.map((s, i) => `<button type="button" data-aop="${i}" class="${s.ok ? "ok" : ""} ${i === PASO_ACT ? "act" : ""}"><i></i><span>${esc(s.t)}</span></button>`).join("")}
        <div class="bar"><div style="width:${Math.round((hechos / L.length) * 100)}%"></div></div><div class="pie">${hechos} de ${L.length} pasos completados</div></div>
        <div class="det"><button class="ocu" type="button" data-aoocu>Ocultar</button><h3>${x.ok ? "✔ " : ""}${esc(x.t)}</h3><p>${esc(x.d)}</p>
        ${x.entrar ? `<button class="btn" data-aoentrar="${x.entrar}">${esc(x.b)}</button>` : `<a class="btn${x.ok ? " sec" : ""}" href="${x.href}">${esc(x.b)}</a>`}</div>`;
      qq("[data-aop]", box).forEach((b) => b.onclick = () => { PASO_ACT = +b.dataset.aop; pinta(); });
      q("[data-aoocu]", box).onclick = () => { LS.set("ocultar_pasos", "1"); box.remove(); };
      const be = q("[data-aoentrar]", box);
      if (be) be.onclick = () => intenta(async () => { await api("practica/entrar", { body: { ejercicio_id: +be.dataset.aoentrar } }); location.hash = "#/"; await iniciar(); });
    };
    pinta();
    v.prepend(box);
  }
})();

/* ================================================================== Arqueo de caja con supervisor y repositorio de actas (Activos I)
   #/pos/cajon          el cajero ve su caja (billetes y monedas sueltos, sin cantidades) y debajo llena la planilla de conteo
   #/pos/cierre         el cierre usa la misma caja y la misma planilla
   #/arqueos            instructor: designar supervisor a una caja · todos: mis arqueos (como supervisor o como cajero)
   #/arqueos/a/<id>     sala del arqueo: los dos cuentan en paralelo, anotaciones, confrontación, firmas
   #/actas              repositorio de actas de arqueo · #/actas/<id> el acta (imprimible)
   Se carga después de pos.js y devoluciones.js. */
"use strict";
(function () {
  if (!document.getElementById("css-arqueos")) {
    const st = document.createElement("style");
    st.id = "css-arqueos";
    st.textContent = `
.cj-cajon{background:linear-gradient(#3b4552,#2b333d);border-radius:14px;padding:12px;box-shadow:inset 0 2px 8px rgba(0,0,0,.45),0 2px 0 #1b2128;color:#fff}
.cj-fila{display:grid;gap:8px;margin-bottom:8px}
.cj-fila.billetes{grid-template-columns:repeat(7,minmax(0,1fr))}
.cj-fila.monedas{grid-template-columns:repeat(5,minmax(0,1fr));margin-bottom:0}
.cj-comp{background:#1e252d;border-radius:9px;padding:6px;min-height:118px;display:flex;flex-direction:column;box-shadow:inset 0 2px 6px rgba(0,0,0,.6)}
.cj-fila.monedas .cj-comp{min-height:96px;border-radius:40px 40px 12px 12px}
.cj-eti{font-size:11px;font-weight:700;text-align:center;color:#c9d3dd;margin-bottom:5px;letter-spacing:.3px}
.cj-pila{display:flex;flex-wrap:wrap;gap:3px;align-content:flex-start;justify-content:center;flex:1}
.cj-b{display:block;width:36px;height:19px;border-radius:2px;cursor:pointer;box-shadow:inset 0 0 0 2px rgba(255,255,255,.35),0 1px 1px rgba(0,0,0,.5);position:relative;transition:transform .08s}
.cj-m{display:block;width:21px;height:21px;border-radius:50%;cursor:pointer;box-shadow:inset 0 0 0 2px rgba(255,255,255,.35),0 1px 1px rgba(0,0,0,.6);position:relative;transition:transform .08s}
.cj-b:hover,.cj-m:hover{transform:scale(1.15);z-index:2}
.cj-b.ok,.cj-m.ok{opacity:.28;transform:scale(.85)}
.cj-b.ok::after,.cj-m.ok::after{content:"✓";position:absolute;inset:0;display:grid;place-items:center;font-size:11px;font-weight:900;color:#fff;opacity:1}
.cj-fajo{display:block;width:30px;height:22px;border-radius:3px;cursor:pointer;box-shadow:0 2px 0 rgba(255,255,255,.35),0 4px 0 rgba(0,0,0,.35);font-size:9px;font-weight:800;text-align:center;line-height:22px;color:#fff;position:relative}
.cj-fajo::before{content:"";position:absolute;left:12px;top:0;bottom:0;width:6px;background:#f3e7c9}
.cj-fajo.ok{opacity:.3}
.cj-vacio{font-size:10px;color:#6f7d8b;text-align:center;margin-top:20px}
.cj-b.d100000,.cj-fajo.d100000{background:linear-gradient(135deg,#7b3f8f,#b46fc4)}.cj-b.d50000,.cj-fajo.d50000{background:linear-gradient(135deg,#a8326e,#d86a9f)}
.cj-b.d20000,.cj-fajo.d20000{background:linear-gradient(135deg,#c56a12,#eaa24a)}.cj-b.d10000,.cj-fajo.d10000{background:linear-gradient(135deg,#b3262b,#e2585c)}
.cj-b.d5000,.cj-fajo.d5000{background:linear-gradient(135deg,#6e4b2a,#a77b4f)}.cj-b.d2000,.cj-fajo.d2000{background:linear-gradient(135deg,#1f6f9e,#4fa5d6)}
.cj-b.d1000,.cj-fajo.d1000{background:linear-gradient(135deg,#4f6b3a,#86a56a)}
.cj-m.d1000{background:radial-gradient(circle,#d9b54a 45%,#a9a9a9 48%)}.cj-m.d500{background:radial-gradient(circle,#b9b9b9 45%,#d4a93c 48%)}
.cj-m.d200,.cj-m.d100{background:radial-gradient(circle,#d6c27a,#a88d3a)}.cj-m.d50{background:radial-gradient(circle,#cfcfcf,#8d8d8d)}
.cj-pie{display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-top:8px;font-size:12px;color:#c9d3dd}
.cj-pie button{background:#46525f;color:#fff;border:0;border-radius:6px;padding:5px 10px;cursor:pointer;font-size:12px}
@media (max-width:760px){.cj-fila.billetes{grid-template-columns:repeat(4,minmax(0,1fr))}.cj-fila.monedas{grid-template-columns:repeat(3,minmax(0,1fr))}}
table.plc{width:100%}
table.plc td,table.plc th{padding:6px 10px}
table.plc input{width:96px;text-align:right;font-size:17px;font-weight:700;padding:6px 8px}
table.plc .sw{display:inline-block;width:26px;height:14px;border-radius:2px;vertical-align:middle;margin-right:8px}
table.plc .sw.m{width:15px;height:15px;border-radius:50%}
table.plc tr.tot td{font-weight:800;font-size:17px;background:#f4f6f8}
table.plc tr.sep td{background:#fafbfc;font-size:12px;color:var(--suave);font-weight:700;text-transform:uppercase;letter-spacing:.5px;padding:4px 10px}
.arq-band{background:linear-gradient(90deg,#14324a,#1d4e6e);color:#fff;border-radius:12px;padding:16px 18px;margin-bottom:14px;display:flex;flex-wrap:wrap;gap:12px;align-items:center;justify-content:space-between}
.arq-band h1{margin:0;font-size:22px;color:#fff}
.arq-band small{display:block;opacity:.85;font-size:13px;margin-top:3px}
.arq-band .chip{background:rgba(255,255,255,.15);color:#fff}
.arq-pasos{display:flex;gap:0;margin:0 0 14px;flex-wrap:wrap}
.arq-pasos div{flex:1;min-width:110px;text-align:center;font-size:12px;font-weight:600;color:var(--suave);padding:8px 4px;border-bottom:3px solid var(--borde);position:relative}
.arq-pasos div.hecho{color:var(--verde-o);border-color:var(--verde)}
.arq-pasos div.act{color:#14324a;border-color:#14324a;background:#eef3f8}
.arq-pasos b{display:block;font-size:18px}
.arq-g2{display:grid;grid-template-columns:minmax(0,1.25fr) minmax(0,1fr);gap:14px}
@media (max-width:980px){.arq-g2{grid-template-columns:1fr}}
.arq-part{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:10px}
.arq-part div{background:var(--fondo);border-radius:9px;padding:10px 12px}
.arq-part label{display:block;font-size:11px;text-transform:uppercase;letter-spacing:.5px;color:var(--suave);font-weight:700}
.arq-part b{display:block;font-size:15px}
.arq-part small{color:var(--suave)}
.arq-estado{display:flex;gap:10px;flex-wrap:wrap;margin:8px 0}
.arq-estado span{padding:6px 12px;border-radius:20px;font-size:13px;font-weight:600;background:var(--fondo);color:var(--suave)}
.arq-estado span.ok{background:var(--verde-c);color:var(--verde-o)}
.arq-notas{max-height:340px;overflow:auto;border:1px solid var(--borde);border-radius:9px;background:#fff}
.arq-nota{padding:8px 12px;border-bottom:1px solid var(--borde);font-size:14px}
.arq-nota:last-child{border-bottom:0}
.arq-nota .q{font-weight:700}.arq-nota .h{color:var(--suave);font-size:12px;margin-left:6px}
.arq-nota.auto{background:#f8fafc;color:#44525f;font-size:13px}
.arq-nota .rol{font-size:11px;padding:1px 7px;border-radius:9px;background:#eef3f8;color:#14324a;margin-left:6px}
.arq-chips{display:flex;flex-wrap:wrap;gap:6px;margin:6px 0}
.arq-chips button{border:1px solid var(--borde);background:#fff;border-radius:16px;padding:4px 10px;font-size:12px;cursor:pointer}
.arq-chips button:hover{border-color:#14324a}
.arq-res{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin:10px 0}
.arq-res div{background:var(--fondo);border-radius:10px;padding:12px;text-align:center}
.arq-res label{font-size:12px;color:var(--suave);font-weight:600}
.arq-res b{display:block;font-size:22px;margin-top:3px}
.arq-res .ok{background:#e3f4ea;color:#1d7a46}.arq-res .mal{background:#fdecec;color:#b42318}.arq-res .sob{background:#fff4e0;color:#8a5a00}
@media (max-width:640px){.arq-res{grid-template-columns:1fr}}
.arq-banner{display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between;background:#14324a;color:#fff;border-radius:10px;padding:10px 14px;margin:0 0 12px}
.arq-banner .btn{background:#fff;color:#14324a}
.arq-turno{display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between;padding:12px 0;border-top:1px solid var(--borde)}
.arq-turno:first-child{border-top:0}
.arq-turno .nom{font-weight:700;font-size:15px}
.acta{font-family:Georgia,"Times New Roman",serif;color:#1a1a1a;max-width:900px;line-height:1.45}
.acta .acab{display:grid;grid-template-columns:auto 1fr auto;gap:16px;align-items:center;border-bottom:3px double #14324a;padding-bottom:12px;margin-bottom:10px}
.acta .mono{width:58px;height:58px;border-radius:10px;background:#14324a;color:#fff;display:grid;place-items:center;font:700 20px system-ui,Arial,sans-serif}
.acta .emp b{display:block;font-size:17px;font-family:system-ui,Arial,sans-serif}
.acta .emp small{display:block;color:#555;font-size:12px;font-family:system-ui,Arial,sans-serif}
.acta .caja-num{border:2px solid #14324a;border-radius:6px;padding:6px 12px;text-align:center;font-family:system-ui,Arial,sans-serif;min-width:150px}
.acta .caja-num small{display:block;font-size:10px;text-transform:uppercase;letter-spacing:.6px;color:#555}
.acta .caja-num b{display:block;font-size:18px;color:#14324a}
.acta h2.tit{text-align:center;font-size:20px;letter-spacing:2px;margin:6px 0 2px;color:#14324a}
.acta .stit{text-align:center;font-size:13px;color:#555;margin:0 0 12px;font-family:system-ui,Arial,sans-serif}
.acta h4{font-family:system-ui,Arial,sans-serif;font-size:13px;text-transform:uppercase;letter-spacing:.6px;color:#14324a;border-bottom:1px solid #c9d3dd;padding-bottom:3px;margin:16px 0 6px}
.acta table{width:100%;border-collapse:collapse;font-family:system-ui,Arial,sans-serif;font-size:13px}
.acta th,.acta td{border:1px solid #d5dbe1;padding:5px 8px}
.acta th{background:#eef3f8;text-align:left}
.acta td.n,.acta th.n{text-align:right}
.acta tr.tot td{font-weight:800;background:#f6f8fa}
.acta .resul{border:2px solid;border-radius:8px;padding:10px 14px;margin:8px 0;font-family:system-ui,Arial,sans-serif;font-size:16px;font-weight:800;text-align:center}
.acta .resul.ok{border-color:#1d7a46;color:#1d7a46;background:#eef8f2}.acta .resul.mal{border-color:#b42318;color:#b42318;background:#fdf1f0}.acta .resul.sob{border-color:#8a5a00;color:#8a5a00;background:#fff8ea}
.acta .txt{white-space:pre-wrap;border:1px solid #d5dbe1;border-radius:6px;padding:8px 10px;min-height:34px;font-size:14px;background:#fcfcfd}
.acta .firmas{display:grid;grid-template-columns:repeat(3,1fr);gap:18px;margin-top:26px;font-family:system-ui,Arial,sans-serif;font-size:12px}
.acta .firma{border-top:1.5px solid #222;padding-top:6px;text-align:center;min-height:70px}
.acta .firma .sello{display:inline-block;border:1.5px solid #1d7a46;color:#1d7a46;border-radius:6px;padding:2px 8px;font-weight:700;font-size:11px;margin-bottom:4px;transform:rotate(-2deg)}
.acta .firma .sello.sal{border-color:#8a5a00;color:#8a5a00}.acta .firma .sello.pend{border-color:#999;color:#999}
.acta .pie{margin-top:18px;border-top:1px solid #c9d3dd;padding-top:6px;font:11px system-ui,Arial,sans-serif;color:#666;display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap}
.acta .borrador{border:2px dashed #b7791f;color:#7a5410;background:#fff6e0;text-align:center;font:700 13px system-ui,Arial,sans-serif;padding:6px;border-radius:6px;margin-bottom:10px}
@media (max-width:700px){.acta .acab{grid-template-columns:1fr}.acta .firmas{grid-template-columns:1fr}}
@media print{.arq-banner{display:none!important}}
body.imprimiendo .acta{max-width:none}`;
    document.head.appendChild(st);
  }

  const fmt = (v) => "$ " + (+v || 0).toLocaleString("es-CO");
  const hora = (s) => (typeof horaTxt === "function" ? horaTxt(s) : (s || "").slice(11, 16));
  const fechaL = (s) => (typeof fechaTxt === "function" ? fechaTxt(s) : (s || "").slice(0, 10));
  const fh = (s) => (s ? `${fechaL(s)}, ${hora(s)}` : "—");
  const ROL = { cajero: "Cajero", supervisor: "Supervisor", instructor: "Instructor" };
  const difTxt = (d) => (Math.abs(d) < 1 ? "La caja cuadra" : d > 0 ? `Sobrante de ${fmt(Math.abs(d))}` : `Faltante de ${fmt(Math.abs(d))}`);
  const difCls = (d) => (Math.abs(d) < 1 ? "ok" : d > 0 ? "sob" : "mal");
  const difEtq = (d) => d === null || d === undefined ? "" : `<span class="etq ${Math.abs(d) < 1 ? "v" : d > 0 ? "a" : "r"}">${Math.abs(d) < 1 ? "Cuadra" : (d > 0 ? "Sobrante " : "Faltante ") + fmt(Math.abs(d))}</span>`;
  const difTxtCorto = (x) => (x ? `contado ${fmt(x.contado)}<br><small>${x.diferencia === null || x.diferencia === undefined ? "" : Math.abs(x.diferencia) < 1 ? "cuadra" : (x.diferencia > 0 ? "sobrante " : "faltante ") + fmt(Math.abs(x.diferencia))}</small>` : "");
  const BILL = () => DENOM.filter(([, , t]) => t === "Billete"), MON = () => DENOM.filter(([, , t]) => t !== "Billete");

  // ---------------------------------------------------------------- el cajón (billetes y monedas sueltos, para contarlos)
  const MARCAS = {};
  function cajonVisual(caj, id) {
    caj = caj || {};
    const pieza = (k, v, t, i) => t === "Billete" ? `<i class="cj-b d${v}" data-c="${k}:${i}" title="Billete de ${fmt(v)}"></i>` : `<i class="cj-m d${v}" data-c="${k}:${i}" title="Moneda de ${fmt(v)}"></i>`;
    const comp = ([k, v, t]) => {
      const n = +caj[k] || 0, fajos = t === "Billete" && n > 100 ? Math.floor(n / 100) : 0, sueltos = n - fajos * 100;
      let h = "";
      for (let f = 0; f < fajos; f++) h += `<i class="cj-fajo d${v}" data-c="${k}:f${f}" title="Fajo de 100 billetes de ${fmt(v)}">100</i>`;
      for (let i = 0; i < sueltos; i++) h += pieza(k, v, t, i);
      return `<div class="cj-comp"><div class="cj-eti">${t === "Billete" ? "" : "🪙 "}${fmt(v)}${k === "b1000" ? " (billete)" : ""}</div><div class="cj-pila">${h || '<div class="cj-vacio">vacío</div>'}</div></div>`;
    };
    return `<div class="cj-cajon" id="${id}"><div class="cj-fila billetes">${BILL().map(comp).join("")}</div><div class="cj-fila monedas">${MON().map(comp).join("")}</div>
      <div class="cj-pie"><span>Toque cada billete o moneda cuando lo cuente: queda marcado ✓ y así no lo cuenta dos veces. Los billetes de a 100 vienen en fajos.</span><button type="button" data-cjq>Quitar marcas</button></div></div>`;
  }
  function ligarCajon(id, clave) {
    const el = document.getElementById(id);
    if (!el) return;
    const M = (MARCAS[clave] = MARCAS[clave] || new Set());
    el.querySelectorAll("[data-c]").forEach((x) => x.classList.toggle("ok", M.has(x.dataset.c)));
    el.onclick = (ev) => {
      const x = ev.target.closest("[data-c]");
      if (x) { const c = x.dataset.c; if (M.has(c)) M.delete(c); else M.add(c); x.classList.toggle("ok", M.has(c)); return; }
      if (ev.target.closest("[data-cjq]")) { M.clear(); el.querySelectorAll("[data-c]").forEach((y) => y.classList.remove("ok")); }
    };
  }
  window.htmlCajon = (caj) => cajonVisual(caj, "cj-modal");

  // ---------------------------------------------------------------- planilla de conteo (debajo de la caja)
  function planilla(id, conteo, editable) {
    conteo = conteo || {};
    const sw = (k, v, t) => `<span class="sw ${t === "Billete" ? "" : "m"} " style="background:${t === "Billete" ? "" : ""}"></span>`;
    const fila = ([k, v, t]) => `<tr data-k="${k}" data-v="${v}"><td><i class="${t === "Billete" ? "cj-b" : "cj-m"} d${v}" style="display:inline-block;vertical-align:middle;margin-right:8px;cursor:default"></i>${t} de <b>${fmt(v)}</b></td>
      <td class="n">${editable ? `<input class="plq" inputmode="numeric" placeholder="0" value="${conteo[k] || ""}" data-keep="${id}-${k}">` : (conteo[k] || "")}</td><td class="n plv">${conteo[k] ? fmt(conteo[k] * v) : ""}</td></tr>`;
    void sw;
    return `<div class="tabla-env"><table class="plc" id="${id}"><tr><th>Denominación</th><th class="n">Cantidad contada</th><th class="n">Valor</th></tr>
      <tr class="sep"><td colspan="3">Billetes</td></tr>${BILL().map(fila).join("")}<tr class="sep"><td colspan="3">Monedas</td></tr>${MON().map(fila).join("")}
      <tr class="tot"><td>Total contado</td><td class="n plnum"></td><td class="n pltot">${fmt(sumaDen(conteo))}</td></tr></table></div>`;
  }
  function leerPlanilla(id) {
    const c = {};
    $$(`#${id} tr[data-k]`).forEach((tr) => { const i = tr.querySelector(".plq"); const n = i ? Math.max(0, Math.floor(nm(i.value))) : 0; if (n > 0) c[tr.dataset.k] = n; });
    return c;
  }
  function ligarPlanilla(id, alCambiar) {
    const pinta = () => {
      let tot = 0, piezas = 0;
      $$(`#${id} tr[data-k]`).forEach((tr) => { const i = tr.querySelector(".plq"); if (!i) return; const n = Math.max(0, Math.floor(nm(i.value))); tot += n * +tr.dataset.v; piezas += n;
        tr.querySelector(".plv").textContent = i.value.trim() === "" ? "" : fmt(n * +tr.dataset.v); });
      const t = $(`#${id} .pltot`); if (t) t.textContent = fmt(tot);
      const p = $(`#${id} .plnum`); if (p) p.textContent = piezas ? piezas + " piezas" : "";
      return tot;
    };
    $$(`#${id} .plq`).forEach((i) => { i.oninput = () => { pinta(); if (alCambiar) alCambiar(); };
      i.onkeydown = (ev) => { if (ev.key === "Enter" || ev.key === "ArrowDown") { ev.preventDefault(); const L = $$(`#${id} .plq`), j = L.indexOf(i); if (L[j + 1]) L[j + 1].focus(); } else if (ev.key === "ArrowUp") { ev.preventDefault(); const L = $$(`#${id} .plq`), j = L.indexOf(i); if (L[j - 1]) L[j - 1].focus(); } }; });
    pinta();
    return pinta;
  }
  const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

  // ---------------------------------------------------------------- avisos (franja arriba y número en el menú)
  const AV = { d: null, t: 0 };
  async function cargarAvisos(forzar) {
    if (!S.estado?.usuario) return null;
    if (!forzar && AV.d && Date.now() - AV.t < 15000) return AV.d;
    try { AV.d = await api("arqueos/avisos"); AV.t = Date.now(); } catch (e) { /* sin red */ }
    return AV.d;
  }
  function htmlBanner() {
    const d = AV.d;
    if (!d || location.hash.startsWith("#/arqueos/a/")) return "";
    const s = d.supervisor || [], c = (d.cajero || []).filter((x) => x.estado !== "asignado");
    if (c.length) return `<div class="arq-banner"><span>🔒 <b>Su caja está en arqueo</b> con ${esc(c[0].supervisor)}. No se puede vender hasta terminar y firmar el acta.</span><a class="btn peq" href="#/arqueos/a/${c[0].id}">Ir al arqueo</a></div>`;
    if (s.length) return `<div class="arq-banner"><span>🧾 Tiene ${s.length === 1 ? "un arqueo de caja" : s.length + " arqueos de caja"} por hacer como <b>supervisor</b> (caja de ${esc(s[0].cajero)}).</span><a class="btn peq" href="#/arqueos/a/${s[0].id}">Ir al arqueo</a></div>`;
    return "";
  }
  function pintarAvisos() {
    const v = $("#vista");
    if (!v) return;
    const old = v.querySelector(":scope > .arq-banner");
    if (old) old.remove();
    const h = htmlBanner();
    if (h) v.insertAdjacentHTML("afterbegin", h);
    const n = AV.d ? (AV.d.supervisor || []).length + (AV.d.cajero || []).filter((x) => x.estado !== "asignado").length : 0;
    $$(".nav a[data-h=arqueos] .etq").forEach((x) => x.remove());
    if (n) $$(".nav a[data-h=arqueos]").forEach((x) => x.insertAdjacentHTML("beforeend", `<span class="etq r" style="margin-left:auto">${n}</span>`));
  }
  const refrescarAvisos = async (forzar) => { await cargarAvisos(forzar); pintarAvisos(); };
  setInterval(() => { if (S.estado?.usuario && !document.hidden) refrescarAvisos(true); }, 30000);

  // menú: «Arqueos de caja» y «Actas de arqueo» en el Aula Contable (para todos: también supervisores de otra ficha o invitados)
  const menuOrig = menu;
  menu = function () {
    let h = menuOrig();
    const links = `<a href="#/arqueos" data-h="arqueos">${ic("cobros")}<span class="nt">${esInstr() ? "Arqueos con supervisor" : "Arqueos de caja (supervisor)"}</span></a><a href="#/actas" data-h="actas">${ic("extracto")}<span class="nt">Repositorio de actas</span></a>`;
    if (h.includes('data-g="aula"')) h = h.replace(/(data-g="aula"><button[\s\S]*?<\/button><div class="nsub">)/, "$1" + links);
    else h += `<div class="naula ngrp abierto" data-g="aula"><button type="button" class="ncab naula-t"><span class="nt">🎓 Aula Contable</span><svg class="chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 9l6 6 6-6"/></svg></button><div class="nsub">${links}</div></div>`;
    return h;
  };
  const marcoOrig = marco;
  marco = function (t, h) { marcoOrig(t, h); pintarAvisos(); refrescarAvisos(false); };
  const marcoPOSOrig = marcoPOS;
  marcoPOS = function (t, h, act) { marcoPOSOrig(t, h, act); pintarAvisos(); refrescarAvisos(false); };
  const menuPOSOrig = menuPOS;
  menuPOS = function (act) {
    return menuPOSOrig(act).replace('<div class="nsep"></div>', `<a href="#/actas" title="Actas de arqueo">${pic("turnos")}<span class="nt">Actas de arqueo</span></a><div class="nsep"></div>`);
  };
  // rutas que funcionan también sin empresa (supervisor de otra ficha o invitado)
  const rutaOrig = ruta;
  ruta = async function () {
    const p = location.hash.replace(/^#\/?/, "").split("/");
    let r = p[0] || "";
    if (S.estado?.usuario && !S.estado.empresa && !esInstr() && S.estado.usuario.cargo === "supervisor" && (r === "" || r === "unirme")) { r = "arqueos"; p.length = 1; }
    if (S.estado?.usuario && (r === "arqueos" || r === "actas")) {
      try { await RUTAS[r](p.slice(1)); } catch (e) { marco("Error", `<div class="aviso mal">${esc(e.message)}</div>`); }
      window.scrollTo(0, 0);
      return;
    }
    return rutaOrig();
  };

  // ---------------------------------------------------------------- POS › Caja: la caja y la planilla debajo
  posCajon = async function () {
    const c = await api("pos/cajon");
    if (!c.turno) { toast("Primero abra el turno de caja", true); location.hash = "#/pos"; return; }
    const b = await api("pos/conteo");
    marcoPOS("Caja", `<div class="entre"><div><h1>🗄️ Mi caja</h1><p class="sub">Turno del ${esc(c.turno.fecha)}, abierto a las ${hora(c.turno.abierto)}. Este es el cajón con el dinero del turno: la base con que abrió, más lo que le pagaron los clientes, menos las vueltas que entregó.</p></div>
      <div class="acciones"><button class="btn gris" id="cjact">↻ Actualizar</button><a class="btn" href="#/pos/cierre">Cerrar turno</a></div></div>
      ${b.arqueo ? `<div class="aviso" style="display:flex;gap:10px;align-items:center;justify-content:space-between;flex-wrap:wrap"><span>🔒 Su caja está en arqueo con <b>${esc(b.arqueo.supervisor)}</b>. El conteo del arqueo se hace en la sala del arqueo.</span><a class="btn peq" href="#/arqueos/a/${b.arqueo.id}">Ir al arqueo</a></div>` : ""}
      <div class="tarjeta"><h3 style="margin-top:0">1. Cuente el dinero del cajón</h3>${cajonVisual(c.cajon, "cjmi")}</div>
      <div class="tarjeta"><div class="entre"><h3 style="margin:0">2. Planilla de conteo</h3><span class="ayuda" id="plest">${b.actualizado ? "Guardada " + hora(b.actualizado) : ""}</span></div>
        <p class="ayuda">Escriba cuántos billetes y monedas contó de cada valor. La planilla se guarda sola y la usa el cierre del turno. Si no le cuadra, vuelva a contar.</p>
        ${planilla("plmi", b.conteo, true)}
        <div class="acciones" style="margin-top:10px;justify-content:space-between"><button class="btn gris" id="plbor">Borrar la planilla</button><a class="btn" href="#/pos/cierre">Usar este conteo para cerrar el turno →</a></div></div>`, "pos/cajon");
    ligarCajon("cjmi", "t" + c.turno.id);
    const guardar = debounce(() => intenta(async () => { await api("pos/conteo", { method: "PUT", body: { conteo: leerPlanilla("plmi") } }); const e = $("#plest"); if (e) e.textContent = "Guardada ✓"; }), 600);
    ligarPlanilla("plmi", () => { const e = $("#plest"); if (e) e.textContent = "Guardando…"; guardar(); });
    $("#cjact").onclick = () => posCajon();
    $("#plbor").onclick = () => { if (!confirm("¿Borrar todo lo que escribió en la planilla?")) return; $$("#plmi .plq").forEach((i) => (i.value = "")); ligarPlanilla("plmi"); guardar(); };
  };

  // ---------------------------------------------------------------- cierre de turno: la misma caja y la misma planilla
  posCierre = async function () {
    await cargarTurno();
    if (!PV.turno) { toast("No tiene un turno abierto", true); location.hash = "#/pos"; return; }
    const [cj, b] = await Promise.all([api("pos/cajon"), api("pos/conteo")]);
    const T = PV.turno, R = T.resumen, C = { modo: Object.keys(b.conteo || {}).length ? "den" : "total" };
    marcoPOS("Cerrar turno", `<div class="pv-cierre"><div class="entre"><div><h1>Cerrar turno</h1><p class="sub">Turno de ${esc(T.cajero)} · abierto el ${fechaTxt(T.abierto)} a las ${horaTxt(T.abierto)} · ventas con fecha ${esc(T.fecha)}</p></div>
        <div class="acciones"><a class="btn gris" href="#/pos">← Volver a facturar</a><a class="btn gris" href="#/actas">Actas de arqueo</a></div></div>
      ${b.arqueo ? `<div class="aviso mal" style="display:flex;gap:10px;align-items:center;justify-content:space-between;flex-wrap:wrap"><span>🔒 Su caja está en arqueo con <b>${esc(b.arqueo.supervisor)}</b>. No puede cerrar el turno hasta que termine el arqueo.</span><a class="btn peq" href="#/arqueos/a/${b.arqueo.id}">Ir al arqueo</a></div>` : ""}
      <div class="pv-c2"><div class="tarjeta">
        <div class="pv-totv"><span>Total de ventas <span class="ayuda">(${R.n_ventas} venta${R.n_ventas === 1 ? "" : "s"})</span></span><b>${$m(R.total_ventas)}</b></div>
        ${filasResumen(R, T.base)}
        <div class="pv-esp"><span>Dinero esperado en caja</span><b>${$m(R.esperado)}</b></div>
        <details class="ayuda"><summary>¿Cómo se calcula?</summary>${desgloseEsperado(R, T.base)}<p>Solo el efectivo queda en la caja: las tarjetas y transferencias llegan al banco.</p></details>
        <div class="acciones" style="justify-content:center"><button class="btn" id="cexp">⬇ Exportar</button><button class="btn" id="cmov">Nuevo movimiento</button></div>
      </div>
      <div class="tarjeta"><h3 style="margin-top:0">Dinero real en caja *</h3>
        <p class="ayuda">Cuente el efectivo que hay en la caja. Lo mejor es contar billete por billete: abajo está su caja y la planilla de conteo.</p>
        <div class="medios" style="grid-template-columns:1fr 1fr"><button data-cm="den">🪙 Contar billetes y monedas</button><button data-cm="total">Escribir el total</button></div>
        <input id="creal" inputmode="numeric" placeholder="0" style="font-size:22px;font-weight:700">
        <div class="pv-dif" id="cdif"></div>
        <div id="cresp" class="oculto" style="margin-top:8px"><label>¿Quién responde por el faltante?</label><select id="cresv"><option value="cajero">El cajero: se le cobra (cuenta por cobrar a trabajadores 136595)</option><option value="empresa">La empresa lo asume como gasto (519595)</option></select></div>
        <p id="csob" class="ayuda oculto" style="margin-top:8px">El sobrante se registra como ingreso diverso (sobrantes de caja 429581) mientras se aclara.</p>
        <p id="cajn" class="ayuda oculto">Al cerrar, el sistema crea el documento <b>AC (ajuste de arqueo)</b> con el asiento de la diferencia${S.estado.asientos_aprendiz === false ? "" : " (si su instructor activó los asientos del aprendiz, usted lo elabora)"}.</p>
        <label style="margin-top:10px">Observaciones</label><textarea id="cobs" rows="3" placeholder="Ej. faltan $ 2.000 porque se dio mal un cambio"></textarea>
        <p class="ayuda">Al cerrar queda un <b>acta de cierre de caja</b> en el repositorio de actas.</p>
        <div class="acciones" style="justify-content:flex-end"><a class="btn gris" href="#/pos">Cancelar</a><button class="btn" id="cguardar" ${b.arqueo ? "disabled" : ""}>Guardar y cerrar el turno</button></div>
      </div></div>
      <div id="cden" class="oculto"><div class="tarjeta"><h3 style="margin-top:0">1. Su caja</h3>${cajonVisual(cj.cajon, "cjcie")}</div>
        <div class="tarjeta"><div class="entre"><h3 style="margin:0">2. Planilla de conteo</h3><span class="ayuda" id="plest"></span></div>
        <p class="ayuda">Escriba cuántos contó de cada valor. El total pasa solo a «Dinero real en caja».${R.sin_detalle ? ` Hay ${$m(R.sin_detalle)} de ventas en efectivo que se registraron sin detalle de billetes: igual están en la caja.` : ""}</p>
        ${planilla("plcie", b.conteo, true)}</div></div>
      ${R.movimientos.length ? `<h3>Ingresos y retiros de efectivo</h3><div class="tabla-env"><table><tr><th>Hora</th><th>Tipo</th><th>Motivo</th><th class="n">Valor</th></tr>${R.movimientos.map((x) => `<tr><td>${horaTxt(x.creado)}</td><td>${x.tipo === "ingreso" ? "Ingreso" : "Retiro"}</td><td>${esc(x.concepto)}</td><td class="n">${$m(x.tipo === "ingreso" ? x.valor : -x.valor)}</td></tr>`).join("")}</table></div>` : ""}
      ${tablaVentasTurno(R)}</div>`, "pos/turnos");
    ligarCajon("cjcie", "t" + T.id);
    const guardarPl = debounce(() => intenta(async () => { await api("pos/conteo", { method: "PUT", body: { conteo: leerPlanilla("plcie") } }); const e = $("#plest"); if (e) e.textContent = "Guardada ✓"; }), 700);
    const calc = () => {
      let real = null;
      if (C.modo === "den") { const c = leerPlanilla("plcie"), alguno = $$("#plcie .plq").some((i) => i.value.trim() !== ""); real = alguno ? sumaDen(c) : null; $("#creal").value = real === null ? "" : real.toLocaleString("es-CO"); }
      else real = $("#creal").value.trim() === "" ? null : nm($("#creal").value);
      const d = real === null ? null : real - R.esperado;
      $("#cresp").classList.toggle("oculto", !(d < 0)); $("#csob").classList.toggle("oculto", !(d > 0)); $("#cajn").classList.toggle("oculto", !d);
      $("#cdif").innerHTML = d === null ? "" : d === 0 ? '<span class="ok">✔ La caja cuadra</span>' : `<span class="mal">${d > 0 ? "Sobrante" : "Faltante"}: ${$m(Math.abs(d))}</span>`;
      return real;
    };
    const modo = (m) => { C.modo = m; $$("[data-cm]").forEach((x) => x.classList.toggle("sel", x.dataset.cm === m)); $("#cden").classList.toggle("oculto", m !== "den"); $("#creal").disabled = m === "den"; calc(); };
    $$("[data-cm]").forEach((x) => x.onclick = () => { modo(x.dataset.cm); if (C.modo === "den") $("#cden").scrollIntoView({ behavior: "smooth", block: "start" }); });
    $("#creal").oninput = calc;
    ligarPlanilla("plcie", () => { calc(); const e = $("#plest"); if (e) e.textContent = "Guardando…"; guardarPl(); });
    $("#cmov").onclick = () => ventanaMovimiento(() => { cerrarModal(); posCierre(); });
    $("#cexp").onclick = () => exportarTurno(T, R);
    $("#cguardar").onclick = () => intenta(async () => {
      const real = calc();
      if (real === null) throw new Error("Escriba el dinero real que hay en la caja (o cuente los billetes y monedas)");
      const d = real - R.esperado;
      if (!confirm(`¿Cerrar el turno?\n\nEsperado: ${$m(R.esperado)}\nReal: ${$m(real)}\n${d === 0 ? "La caja cuadra." : (d > 0 ? "Sobrante: " : "Faltante: ") + $m(Math.abs(d))}\n\nDespués de cerrar ya no se pueden agregar ventas a este turno.`)) return;
      const r = await api("pos/turno/cerrar", { body: { real, conteo: C.modo === "den" ? leerPlanilla("plcie") : undefined, observaciones: $("#cobs").value, responde: $("#cresv").value } });
      PV.ventas = null; try { sessionStorage.removeItem(PV_K()); } catch (e) {}
      toast((r.ajuste ? `Turno cerrado. Se creó ${r.ajuste.numero} por el ${r.ajuste.tipo} de ${$m(r.ajuste.valor)}.` : "Turno cerrado.") + " El acta quedó en el repositorio."); location.hash = "#/pos/turno/" + r.id;
    });
    modo(C.modo);
  };

  // ---------------------------------------------------------------- #/arqueos
  RUTAS.arqueos = async (p) => {
    if (p[0] === "a" && p[1]) return salaArqueo(+p[1]);
    return listaArqueos();
  };
  const filaArq = (a) => `<tr class="clic" onclick="location.hash='#/arqueos/a/${a.id}'"><td><b>${a.id}</b></td><td>${esc(a.empresa)}${a.practica ? ` <span class="etq a">🧪 ${esc(a.practica)}</span>` : ""}<br><small class="ayuda">${esc(a.ficha || "")}</small></td>
    <td>${esc(a.cajero)}</td><td>${esc(a.supervisor)}</td><td>${esc(a.tipo_txt)}</td><td><span class="etq ${a.estado === "asignado" ? "" : "a"}">${esc(a.estado_txt)}</span></td><td>${fh(a.creado)}</td></tr>`;
  const cabArq = '<tr><th>N.°</th><th>Empresa</th><th>Cajero</th><th>Supervisor</th><th>Tipo</th><th>Estado</th><th>Designado</th></tr>';

  async function listaArqueos() {
    const r = await api("arqueos");
    if (!esInstr()) {
      const sup = r.arqueos.filter((a) => a.supervisor_id === r.yo), caj = r.arqueos.filter((a) => a.cajero_id === r.yo);
      marco("Arqueos de caja", `<div class="entre"><div><h1>🧾 Arqueos de caja</h1><p class="sub">Aquí aparecen los arqueos en los que usted es <b>supervisor</b> (el instructor lo designó para contar la caja de otra persona) o en los que <b>arquean su caja</b>.</p></div>
        <div class="acciones"><a class="btn sec" href="#/actas">📁 Repositorio de actas</a>${!S.estado.empresa ? `<a class="btn gris" href="#/unirme">Entrar a una empresa</a>` : ""}</div></div>
        <div class="tarjeta"><h3 style="margin-top:0">Arqueos que debo hacer como supervisor</h3>${sup.length ? `<div class="tabla-env"><table>${cabArq}${sup.map(filaArq).join("")}</table></div>` : '<p class="ayuda">No tiene arqueos pendientes. Cuando el instructor lo designe, aparecerán aquí.</p>'}</div>
        <div class="tarjeta"><h3 style="margin-top:0">Arqueos de mi caja</h3>${caj.length ? `<div class="tabla-env"><table>${cabArq}${caj.map(filaArq).join("")}</table></div>` : '<p class="ayuda">Nadie está arqueando su caja en este momento.</p>'}</div>
        <div class="tarjeta"><h3 style="margin-top:0">¿Cómo es un arqueo con supervisor?</h3><ol class="ayuda" style="margin:0;padding-left:18px;line-height:1.7">
          <li>El instructor designa al supervisor. El supervisor llega al puesto e <b>inicia el arqueo</b>: la caja queda suspendida.</li>
          <li>Cajero y supervisor <b>cuentan a la vez</b>, cada uno en su planilla y sin ver la del otro. Pueden dejar anotaciones.</li>
          <li>Cuando los dos entregan, se comparan los conteos. Si no coinciden, el supervisor pide <b>reconteo</b>.</li>
          <li>El supervisor <b>confronta</b> su conteo con el saldo del sistema, escribe hallazgos y recomendaciones y firma.</li>
          <li>El cajero escribe sus <b>descargos</b> y firma (conforme o con salvedad). El acta queda numerada en el <b>repositorio</b>.</li></ol></div>`);
      return;
    }
    const enCurso = r.arqueos;
    const turnos = r.turnos || [];
    const porEmp = {};
    turnos.forEach((t) => (porEmp[t.empresa] = porEmp[t.empresa] || []).push(t));
    marco("Arqueos con supervisor", `<div class="entre"><div><h1>🧾 Arqueos con supervisor</h1><p class="sub">Designe quién arquea la caja de cada cajero: un aprendiz de otra empresa (de esta ficha o de otra) o una persona nueva. El supervisor lo hace desde su propio usuario. ${S.estado.ficha ? `Cajas abiertas de <b>${esc(S.estado.ficha.nombre)}</b>.` : ""}</p></div>
      <div class="acciones"><a class="btn sec" href="#/actas">📁 Repositorio de actas</a><button class="btn gris" id="arqact">↻ Actualizar</button></div></div>
      ${enCurso.length ? `<div class="tarjeta"><h3 style="margin-top:0">Arqueos sin terminar (todas las fichas)</h3><div class="tabla-env"><table>${cabArq}${enCurso.map(filaArq).join("")}</table></div></div>` : ""}
      <div class="tarjeta"><h3 style="margin-top:0">Cajas abiertas (turnos POS)</h3>
        ${Object.keys(porEmp).length ? Object.entries(porEmp).map(([emp, ts]) => `<div style="margin-bottom:10px"><h4 style="margin:10px 0 2px">${esc(emp)}</h4>${ts.map((t) => `<div class="arq-turno">
          <div><span class="nom">${esc(t.cajero)}</span> ${t.practica ? `<span class="etq a">🧪 ${esc(t.practica)}</span>` : '<span class="etq">Taller</span>'}<br><span class="ayuda">Turno ${t.id} · abrió ${hora(t.abierto)} · base ${fmt(t.base)} · ${t.n_ventas} venta(s) por ${fmt(t.total_ventas)}</span></div>
          <div class="acciones" style="margin:0">${t.arqueo ? `<span class="etq a">${esc(t.arqueo.supervisor)} · ${esc({ asignado: "designado", en_curso: "contando", conciliacion: "confrontando", por_firmar: "por firmar" }[t.arqueo.estado] || t.arqueo.estado)}</span><a class="btn sec" href="#/arqueos/a/${t.arqueo.id}">Ver el arqueo</a>`
            : `<button class="btn" data-des="${t.id}">👤 Designar supervisor</button>`}</div></div>`).join("")}</div>`).join("")
          : '<p class="ayuda">No hay turnos de caja abiertos en esta ficha. Los cajeros abren el turno en el POS; cuando lo hagan aparecen aquí. (Para otra ficha, cámbiela arriba a la derecha.)</p>'}</div>`);
    $("#arqact").onclick = () => listaArqueos();
    $$("[data-des]").forEach((b) => (b.onclick = () => designar(turnos.find((t) => t.id === +b.dataset.des))));
  }

  async function designar(t) {
    const C = await api("arqueos/candidatos");
    const grupos = {};
    C.filter((u) => u.id !== t.cajero_id).forEach((u) => (grupos[u.grupo] = grupos[u.grupo] || []).push(u));
    modal(`<h2 style="margin-top:0">Designar supervisor del arqueo</h2>
      <p class="ayuda">Caja de <b>${esc(t.cajero)}</b> · ${esc(t.empresa)}${t.practica ? " · práctica «" + esc(t.practica) + "»" : ""} · turno ${t.id}</p>
      <label>Tipo de arqueo</label>
      <div class="medios" style="grid-template-columns:1fr 1fr" id="dtipo"><button data-t="sorpresa" class="sel">🕵️ Arqueo sorpresa<br><small>El turno sigue abierto después</small></button><button data-t="cierre">🔐 Arqueo de cierre<br><small>Al firmar el acta el turno queda cerrado</small></button></div>
      <label style="margin-top:10px">¿Quién hace el arqueo?</label>
      <div class="medios" style="grid-template-columns:1fr 1fr" id="dquien"><button data-q="lista" class="sel">Una persona que ya tiene usuario</button><button data-q="nuevo">Crear un usuario nuevo</button></div>
      <div id="dlista" style="margin-top:8px"><select id="dsup"><option value="">— Escoja —</option>${Object.entries(grupos).map(([gname, us]) => `<optgroup label="${esc(gname)}">${us.map((u) => `<option value="${u.id}">${esc(u.nombre)} (@${esc(u.username)})</option>`).join("")}</optgroup>`).join("")}</select>
        <p class="ayuda">Puede ser un aprendiz de otra empresa de esta ficha o de otra ficha. Lo ideal es que no sea de la misma empresa del cajero.</p></div>
      <div id="dnuevo" class="oculto" style="margin-top:8px"><div class="campos"><div class="campo"><label>Nombre completo *</label><input id="dnom" placeholder="Ej. Laura Gómez (auditora)"></div>
        <div class="campo"><label>Usuario *</label><input id="dus" autocapitalize="none" placeholder="ej. laura.auditora"></div><div class="campo"><label>Clave *</label><input id="dpw" placeholder="4 caracteres o más"></div></div>
        <p class="ayuda">Queda como <b>supervisor invitado</b>: entra con ese usuario y clave, sin empresa, y solo ve sus arqueos y sus actas.</p></div>
      <label style="margin-top:10px">Instrucciones para el supervisor (opcional)</label><textarea id="dins" rows="2" placeholder="Ej. Verifique los soportes de los retiros y cuente las monedas por separado"></textarea>
      <div class="acciones" style="justify-content:flex-end;margin-top:12px"><button class="btn gris" onclick="cerrarModal()">Cancelar</button><button class="btn" id="dok">Designar</button></div>`);
    let tipo = "sorpresa", quien = "lista";
    $$("#dtipo button").forEach((b) => (b.onclick = () => { tipo = b.dataset.t; $$("#dtipo button").forEach((x) => x.classList.toggle("sel", x === b)); }));
    $$("#dquien button").forEach((b) => (b.onclick = () => { quien = b.dataset.q; $$("#dquien button").forEach((x) => x.classList.toggle("sel", x === b)); $("#dlista").classList.toggle("oculto", quien !== "lista"); $("#dnuevo").classList.toggle("oculto", quien !== "nuevo"); }));
    $("#dok").onclick = () => intenta(async () => {
      const body = { turno_id: t.id, tipo, instrucciones: $("#dins").value };
      if (quien === "nuevo") body.nuevo = { nombre: $("#dnom").value, username: $("#dus").value, password: $("#dpw").value };
      else { body.supervisor_id = +$("#dsup").value; if (!body.supervisor_id) throw new Error("Escoja quién hace el arqueo"); }
      const r = await api("arqueos", { body });
      cerrarModal();
      if (quien === "nuevo") alert(`Supervisor creado.\n\nUsuario: ${body.nuevo.username.trim().toLowerCase().replace(/\s+/g, "")}\nClave: ${body.nuevo.password}\n\nEntra a esta misma página (Taller Activos I) con ese usuario y ve el arqueo apenas entra.`);
      toast("Supervisor designado");
      location.hash = "#/arqueos/a/" + r.id;
    });
  }

  // ---------------------------------------------------------------- sala del arqueo
  const SALA = { id: null, firma: "", timer: null, keep: {} };
  function guardarCampos() { $$("[data-keep]").forEach((i) => { SALA.keep[i.dataset.keep] = i.type === "radio" || i.type === "checkbox" ? i.checked : i.value; }); }
  function restaurarCampos() { $$("[data-keep]").forEach((i) => { const v = SALA.keep[i.dataset.keep]; if (v === undefined) return; if (i.type === "radio" || i.type === "checkbox") i.checked = v; else i.value = v; }); }
  const firmaDe = (A) => JSON.stringify([A.estado, A.cajero_entrego, A.sup_entrego, A.rondas, (A.notas || []).length, A.firma_sup, A.firma_cajero, A.rol === "instructor" ? [A.conteo_cajero, A.conteo_sup] : 0]);

  async function salaArqueo(id) {
    if (SALA.id !== id) { SALA.keep = {}; }
    SALA.id = id;
    clearInterval(SALA.timer);
    const A = await api("arqueos/" + id);
    if (A.estado === "cerrado") { location.hash = "#/actas/" + id; return; }
    pintarSala(A);
    SALA.firma = firmaDe(A);
    SALA.timer = setInterval(async () => {
      if (location.hash !== "#/arqueos/a/" + id) { clearInterval(SALA.timer); return; }
      if (document.hidden || $("#modal:not(.oculto)")) return;
      try {
        const B = await api("arqueos/" + id);
        if (firmaDe(B) !== SALA.firma) {
          if (B.estado === "cerrado") { clearInterval(SALA.timer); toast("El acta quedó firmada"); location.hash = "#/actas/" + id; return; }
          guardarCampos(); SALA.firma = firmaDe(B); const y = window.scrollY; pintarSala(B); window.scrollTo(0, y);
        }
      } catch (e) { /* sin red */ }
    }, 4000);
  }
  const PASOS = [["asignado", "Designado"], ["en_curso", "Conteo"], ["conciliacion", "Confrontación"], ["por_firmar", "Firmas"], ["cerrado", "Acta"]];

  function pintarSala(A) {
    const yo = A.rol, idx = PASOS.findIndex(([k]) => k === A.estado);
    const pasos = `<div class="arq-pasos">${PASOS.map(([k, t], i) => `<div class="${i < idx ? "hecho" : i === idx ? "act" : ""}"><b>${i < idx ? "✓" : i + 1}</b>${t}</div>`).join("")}</div>`;
    const P = (lab, u, extra = "") => `<div><label>${lab}</label><b>${esc(u ? u.nombre : "—")}</b><small>${u ? `@${esc(u.username || "")} · ${esc(u.rol || "")}${u.empresa ? " · " + esc(u.empresa) : ""}${u.ficha ? " · " + esc(u.ficha) : ""}` : ""}</small>${extra}</div>`;
    const part = `<div class="arq-part">${P("Cajero responsable", A.cajero_info)}${P("Supervisor (arqueador)", A.supervisor_info)}
      <div><label>Caja</label><b>${esc(A.libro.empresa)}</b><small>Turno ${A.turno.id} · abierto ${fh(A.turno.abierto)} · base ${fmt(A.turno.base)}${A.libro.practica ? " · 🧪 " + esc(A.libro.practica) : ""}</small></div>
      <div><label>Designado por</label><b>${esc(A.asignado_por || "—")}</b><small>${fh(A.creado)}${A.iniciado ? " · inició " + hora(A.iniciado) : ""}</small></div></div>
      ${A.instrucciones ? `<div class="aviso" style="margin-bottom:0"><b>Instrucciones del instructor:</b> ${esc(A.instrucciones)}</div>` : ""}`;
    let cuerpo = "";
    if (A.estado === "anulado") cuerpo = `<div class="aviso mal">Este arqueo fue anulado${A.motivo_anula ? ": " + esc(A.motivo_anula) : ""}.</div>`;
    else if (A.estado === "asignado") cuerpo = pasoAsignado(A);
    else if (A.estado === "en_curso") cuerpo = pasoConteo(A);
    else if (A.estado === "conciliacion") cuerpo = pasoConfrontacion(A);
    else if (A.estado === "por_firmar") cuerpo = pasoFirmas(A);
    marco("Arqueo de caja", `<div class="arq-band"><div><h1>🧾 Arqueo de caja N.° provisional ${A.id}</h1><small>${esc(A.libro.empresa)}${A.libro.nit ? " · NIT " + esc(A.libro.nit) : ""} · ${esc(A.tipo_txt)} · usted participa como <b>${ROL[yo]}</b></small></div>
        <div class="acciones" style="margin:0"><span class="chip">${esc(A.estado_txt)}</span>${yo === "instructor" && A.estado !== "anulado" ? '<button class="btn gris peq" id="aanu">Anular</button>' : ""}<a class="btn gris peq" href="#/arqueos">← Arqueos</a></div></div>
      ${pasos}<div class="tarjeta">${part}</div>${cuerpo}${A.estado !== "anulado" ? bitacora(A) : ""}`);
    restaurarCampos();
    ligarSala(A);
  }

  function pasoAsignado(A) {
    if (A.rol === "cajero") return `<div class="tarjeta"><h3 style="margin-top:0">El instructor designó a ${esc(A.supervisor)} para arquear su caja</h3><p>Cuando el supervisor inicie el arqueo, su caja quedará <b>suspendida</b> (no podrá vender) y los dos contarán el dinero a la vez. Tenga su caja en orden.</p></div>`;
    return `<div class="tarjeta"><h3 style="margin-top:0">Protocolo del arqueo</h3>
      <ol style="line-height:1.7;margin-top:0"><li>Preséntese al cajero (<b>${esc(A.cajero)}</b>) e infórmele que va a practicar un ${esc(A.tipo_txt.toLowerCase())}.</li>
      <li>Al iniciar, la caja queda <b>suspendida</b>: no se registran ventas, ingresos ni retiros hasta firmar el acta.</li>
      <li>Los dos cuentan el efectivo <b>a la vez y por separado</b>: cada uno llena su planilla sin ver la del otro.</li>
      <li>Deje anotaciones de todo lo que observe (orden de la caja, billetes en mal estado, soportes de retiros…).</li>
      <li>Al final confronta con el sistema, escribe hallazgos y firma; luego firma el cajero.</li></ol>
      ${A.rol === "supervisor" || A.rol === "instructor" ? '<button class="btn" id="ainic" style="font-size:16px;padding:12px 22px">▶ Iniciar el arqueo</button>' : ""}${A.rol === "instructor" ? ' <span class="ayuda">(Lo normal es que lo inicie el supervisor desde su usuario.)</span>' : ""}</div>`;
  }

  function pasoConteo(A) {
    const yo = A.rol, mio = yo === "cajero" ? A.cajero_entrego : yo === "supervisor" ? A.sup_entrego : null;
    const estado = `<div class="arq-estado"><span class="${A.cajero_entrego ? "ok" : ""}">${A.cajero_entrego ? "✓" : "⏳"} Cajero: ${A.cajero_entrego ? "entregó su conteo" : "contando…"}</span><span class="${A.sup_entrego ? "ok" : ""}">${A.sup_entrego ? "✓" : "⏳"} Supervisor: ${A.sup_entrego ? "entregó su conteo" : "contando…"}</span>${A.rondas > 1 ? `<span>Ronda ${A.rondas}</span>` : ""}</div>`;
    let mi = "";
    if (yo === "instructor") {
      mi = `<div class="tarjeta"><h3 style="margin-top:0">Lo que va escribiendo cada uno (solo lo ve usted)</h3>${tablaComparacion(A, true)}</div>`;
    } else if (!mio) {
      mi = `<div class="tarjeta"><div class="entre"><h3 style="margin:0">Mi planilla de conteo (${ROL[yo].toLowerCase()})</h3><span class="ayuda" id="plest"></span></div>
        <p class="ayuda">Escriba cuántos billetes y monedas contó de cada valor. ${yo === "cajero" ? "El supervisor" : "El cajero"} no ve su planilla hasta que los dos entreguen.</p>
        ${planilla("plarq", A.mi_conteo, true)}
        <div class="acciones" style="justify-content:flex-end;margin-top:10px"><button class="btn" id="aent" style="font-size:15px">✔ Entregar mi conteo</button></div></div>`;
    } else {
      mi = `<div class="tarjeta"><h3 style="margin-top:0">Su conteo ya fue entregado: ${fmt(sumaDen(A.mi_conteo || {}))}</h3>${A.cajero_entrego && A.sup_entrego ? "" : `<p class="ayuda">Espere a que ${yo === "cajero" ? "el supervisor" : "el cajero"} entregue el suyo. La página se actualiza sola.</p>`}</div>`;
    }
    let comp = "";
    if (A.cajero_entrego && A.sup_entrego && yo !== "instructor") comp = `<div class="tarjeta"><h3 style="margin-top:0">Comparación de los dos conteos</h3>${tablaComparacion(A, false)}</div>`;
    let acc = "";
    if (yo === "supervisor" || yo === "instructor") {
      if (A.sup_entrego) acc = `<div class="tarjeta"><h3 style="margin-top:0">Siguiente paso</h3>
        ${A.cajero_entrego ? "" : '<p class="ayuda">El cajero todavía no entrega su conteo. Si se niega o no puede contar, puede seguir sin él (quedará anotado en el acta).</p>'}
        <div class="acciones"><button class="btn gris" id="arec">↺ Pedir reconteo</button><button class="btn" id="aconf">Confrontar con el sistema →</button></div></div>`;
    }
    return `${estado}<div class="arq-g2"><div class="tarjeta"><h3 style="margin-top:0">La caja de ${esc(A.cajero)}</h3>${A.cajon ? cajonVisual(A.cajon, "cjarq") : '<p class="ayuda">La caja no está disponible.</p>'}</div><div>${mi}${comp}${acc}</div></div>`;
  }

  function tablaComparacion(A, enVivo) {
    const cc = A.conteo_cajero || {}, cs = A.conteo_sup || {}, caj = A.cajon || {};
    const instr = A.rol === "instructor";
    const filas = DENOM.filter(([k]) => cc[k] || cs[k] || (instr && caj[k])).map(([k, v, t]) => {
      const a = cc[k] || 0, b = cs[k] || 0, ok = a === b;
      return `<tr><td>${t} de ${fmt(v)}</td><td class="n">${a || ""}</td><td class="n">${b || ""}</td><td class="n">${ok ? '<span style="color:var(--verde-o)">✔</span>' : `<b style="color:var(--rojo)">${b - a > 0 ? "+" : ""}${b - a}</b>`}</td>${instr ? `<td class="n" style="background:#f8fafc">${caj[k] || ""}</td>` : ""}</tr>`;
    }).join("");
    const tc = sumaDen(cc), ts = sumaDen(cs), coinc = DENOM.every(([k]) => (cc[k] || 0) === (cs[k] || 0));
    return `<div class="tabla-env"><table><tr><th>Denominación</th><th class="n">Cajero</th><th class="n">Supervisor</th><th class="n">¿Coinciden?</th>${instr ? '<th class="n">Hay en la caja</th>' : ""}</tr>
      ${filas || `<tr><td colspan="${instr ? 5 : 4}" class="ayuda">${enVivo ? "Todavía no han escrito nada." : "Sin conteo."}</td></tr>`}
      <tr class="total"><td><b>Total</b></td><td class="n"><b>${fmt(tc)}</b></td><td class="n"><b>${fmt(ts)}</b></td><td class="n">${coinc ? "✔" : `<b style="color:var(--rojo)">${fmt(ts - tc)}</b>`}</td>${instr ? `<td class="n"><b>${fmt(sumaDen(caj))}</b></td>` : ""}</tr></table></div>
      ${!enVivo ? (coinc ? '<p class="aviso ok" style="margin-bottom:0">✔ Los dos conteos coinciden.</p>' : '<p class="aviso" style="margin-bottom:0">Los conteos no coinciden. El supervisor puede pedir un reconteo; si sigue la diferencia, vale el conteo del supervisor y se explica en el acta.</p>') : ""}`;
  }

  function confrontacion(A) {
    const s = A.sistema || {}, f = (t, v, cls = "") => `<tr class="${cls}"><td>${t}</td><td class="n">${fmt(v)}</td></tr>`;
    const d = A.diferencia;
    return `<div class="tabla-env"><table>
      ${f("Base inicial del turno", s.base)}${f("(+) Ventas en efectivo", s.efectivo)}${s.redondeo ? f("(+) Redondeo a favor", s.redondeo) : ""}${s.ingresos ? f("(+) Ingresos de efectivo", s.ingresos) : ""}
      ${s.retiros ? f("(−) Retiros de efectivo", -s.retiros) : ""}${s.dev_efectivo ? f("(−) Devoluciones pagadas en efectivo", -s.dev_efectivo) : ""}
      ${f("<b>Saldo de efectivo según el sistema</b>", A.esperado, "total")}${f("<b>Efectivo contado por el supervisor</b>", A.contado, "total")}</table></div>
      <div class="arq-res"><div><label>Debe haber</label><b>${fmt(A.esperado)}</b></div><div><label>Se contó</label><b>${fmt(A.contado)}</b></div><div class="${difCls(d)}"><label>Resultado</label><b>${Math.abs(d) < 1 ? "Cuadra" : (d > 0 ? "Sobrante " : "Faltante ") + fmt(Math.abs(d))}</b></div></div>
      <p class="ayuda">Otros medios del turno (no están en la caja): tarjeta débito ${fmt(s.medios?.tarjeta_debito)}, tarjeta crédito ${fmt(s.medios?.tarjeta_credito)}, transferencias ${fmt(s.medios?.transferencia)}, a crédito ${fmt(s.medios?.credito)}. Ventas del turno: ${s.n_ventas || 0} por ${fmt(s.total_ventas)}.</p>`;
  }

  function pasoConfrontacion(A) {
    const yo = A.rol, d = A.diferencia;
    let form = "";
    if (yo === "supervisor" || yo === "instructor") form = `<div class="tarjeta"><h3 style="margin-top:0">Informe del supervisor</h3>
      <label>Hallazgos * <span class="ayuda">(qué encontró: estado de la caja, diferencias, soportes, billetes dudosos…)</span></label><textarea id="ahall" rows="4" data-keep="hall" placeholder="Ej. La caja estaba ordenada por denominación. Se contaron ${fmt(A.contado)} y el sistema muestra ${fmt(A.esperado)}…"></textarea>
      <label style="margin-top:8px">Recomendaciones y compromisos</label><textarea id="arecm" rows="3" data-keep="recm" placeholder="Ej. Contar las vueltas dos veces antes de entregarlas; guardar el soporte de cada retiro"></textarea>
      ${d <= -1 ? `<label style="margin-top:8px">¿Quién responde por el faltante?</label><select id="aresp" data-keep="resp"><option value="cajero">El cajero (cuenta por cobrar a trabajadores 136595)</option><option value="empresa">La empresa lo asume como gasto (519595)</option></select>` : ""}
      ${A.tipo === "cierre" && Math.abs(d) >= 1 ? '<p class="ayuda">Es un arqueo de cierre: al firmar el cajero, el turno se cierra con este conteo y se crea el ajuste AC de la diferencia.</p>' : A.tipo === "sorpresa" && Math.abs(d) >= 1 ? '<p class="ayuda">Es un arqueo sorpresa: la diferencia queda en el acta; el turno sigue y el ajuste contable se hace en el cierre del turno.</p>' : ""}
      <div class="acciones" style="justify-content:flex-end;margin-top:10px">${yo === "instructor" ? '<button class="btn gris" id="aedi">✏️ Corregir conteos</button>' : ""}<button class="btn gris" id="arec">↺ Volver a contar</button><button class="btn" id="afsup">✍ Firmar y pasar al cajero</button></div></div>`;
    else form = `<div class="tarjeta"><p class="ayuda" style="margin:0">El supervisor está redactando los hallazgos del acta. Después usted podrá escribir sus descargos y firmar.</p></div>`;
    return `<div class="arq-g2"><div class="tarjeta"><h3 style="margin-top:0">Confrontación con el sistema</h3>${confrontacion(A)}<h4 style="margin:14px 0 6px">Conteos</h4>${tablaComparacion(A, false)}</div><div>${form}</div></div>`;
  }

  function pasoFirmas(A) {
    const yo = A.rol;
    let form = "";
    if (yo === "cajero") form = `<div class="tarjeta"><h3 style="margin-top:0">Sus descargos y su firma</h3>
      <p class="ayuda">Lea el acta. Escriba su explicación (descargos) y firme. Si no está de acuerdo con algo, firme con salvedad y diga en qué.</p>
      <label>Descargos del cajero</label><textarea id="ades" rows="3" data-keep="des" placeholder="Ej. El faltante se debe a un cambio mal entregado a las 10:30 a. m."></textarea>
      <div class="medios" style="grid-template-columns:1fr 1fr;margin-top:8px" id="aconfm"><button data-c="1" class="sel">✔ Firmo de conformidad</button><button data-c="0">⚠ Firmo con salvedad</button></div>
      <div id="asalw" class="oculto"><label>¿En qué no está de acuerdo? *</label><textarea id="asal" rows="2" data-keep="sal"></textarea></div>
      <div class="acciones" style="justify-content:flex-end;margin-top:10px"><button class="btn" id="afcaj" style="font-size:15px">✍ Firmar el acta</button></div></div>`;
    else if (yo === "supervisor") form = `<div class="tarjeta"><p style="margin-top:0">Usted ya firmó. Falta la firma del cajero; la página se actualiza sola.</p><button class="btn gris" id="adev">Retirar mi firma para corregir</button></div>`;
    else form = `<div class="tarjeta"><p style="margin-top:0">Falta la firma del cajero.</p><p><button class="btn gris" id="aedi">✏️ Corregir conteos o textos</button></p><label>Si el cajero no puede firmar, cierre el acta sin su firma (motivo):</label><input id="asal" data-keep="sal" placeholder="Ej. El aprendiz se retiró de la clase"><div class="acciones" style="margin-top:8px"><button class="btn gris" id="afcaj">Cerrar el acta sin firma del cajero</button></div></div>`;
    return `<div class="arq-g2"><div>${actaHTML(mapearVista(A), true)}</div><div>${form}</div></div>`;
  }

  function bitacora(A) {
    const notas = (A.notas || []).slice().reverse();
    const puede = A.estado !== "cerrado" && A.estado !== "anulado";
    const chipsS = ["La caja estaba cerrada y en orden", "Billetes ordenados por denominación", "Se revisaron los soportes de los retiros", "Billete en mal estado", "Billete de dudosa autenticidad", "El cajero se ausentó del puesto", "Se encontró dinero fuera de la caja"];
    const chipsC = ["Entregué la caja completa", "Hubo un cambio mal entregado", "Un cliente pagó con billete grande", "Hice un retiro autorizado"];
    const chips = A.rol === "cajero" ? chipsC : chipsS;
    return `<div class="tarjeta"><h3 style="margin-top:0">📝 Anotaciones del arqueo</h3>
      ${puede ? `<div class="arq-chips">${chips.map((c) => `<button type="button" data-chip="${esc(c)}">${esc(c)}</button>`).join("")}</div>
      <div style="display:flex;gap:8px"><input id="anota" data-keep="nota" placeholder="Escriba una anotación (queda con su nombre y la hora)"><button class="btn" id="anotab">Anotar</button></div>` : ""}
      <div class="arq-notas" style="margin-top:8px">${notas.map((n) => `<div class="arq-nota ${n.auto ? "auto" : ""}"><span class="q">${esc(n.quien)}</span><span class="rol">${esc(ROL[n.rol] || n.rol)}</span><span class="h">${hora(n.hora)}</span><div>${esc(n.texto)}</div></div>`).join("") || '<div class="arq-nota ayuda">Sin anotaciones.</div>'}</div></div>`;
  }

  function ligarSala(A) {
    const id = A.id, recargar = async (msg) => { if (msg) toast(msg); guardarCampos(); AV.t = 0; const B = await api("arqueos/" + id); SALA.firma = firmaDe(B); if (B.estado === "cerrado") { location.hash = "#/actas/" + id; return; } pintarSala(B); };
    if ($("#cjarq")) ligarCajon("cjarq", "a" + id + A.rol);
    if ($("#aedi")) $("#aedi").onclick = () => editarActa(Object.assign(mapearVista(A), { id: A.id, estado: A.estado, conforme: A.conforme, salvedad: A.salvedad }), () => recargar());
    if ($("#aanu")) $("#aanu").onclick = () => { const m = prompt("¿Anular este arqueo? La caja vuelve a operar.\n\nMotivo:"); if (m === null) return; intenta(async () => { await api(`arqueos/${id}/anular`, { body: { motivo: m } }); toast("Arqueo anulado"); location.hash = "#/arqueos"; }); };
    if ($("#ainic")) $("#ainic").onclick = () => intenta(async () => { await api(`arqueos/${id}/iniciar`, { body: {} }); await recargar("Arqueo iniciado: la caja quedó suspendida"); });
    if ($("#plarq")) {
      const guardar = debounce(() => intenta(async () => { await api(`arqueos/${id}/conteo`, { method: "PUT", body: { conteo: leerPlanilla("plarq") } }); const e = $("#plest"); if (e) e.textContent = "Guardada ✓"; }), 700);
      ligarPlanilla("plarq", () => { const e = $("#plest"); if (e) e.textContent = "Guardando…"; guardar(); });
    }
    if ($("#aent")) $("#aent").onclick = () => intenta(async () => {
      const c = leerPlanilla("plarq");
      if (!confirm(`¿Entregar su conteo?\n\nTotal contado: ${fmt(sumaDen(c))}\n\nDespués de entregarlo ya no lo puede cambiar (salvo que el supervisor pida reconteo).`)) return;
      await api(`arqueos/${id}/entregar`, { body: { conteo: c } }); $$("#plarq .plq").forEach((i) => (i.value = "")); await recargar("Conteo entregado"); Object.keys(SALA.keep).filter((k) => k.startsWith("plarq")).forEach((k) => delete SALA.keep[k]);
    });
    if ($("#arec")) $("#arec").onclick = () => { const m = prompt("Reconteo: los dos vuelven a contar desde cero.\n\nMotivo (opcional):", ""); if (m === null) return; intenta(async () => { await api(`arqueos/${id}/reconteo`, { body: { motivo: m } }); SALA.keep = {}; $$("[data-keep]").forEach((i) => (i.value = "")); await recargar("Reconteo pedido"); }); };
    if ($("#aconf")) $("#aconf").onclick = () => intenta(async () => {
      let sin = false;
      if (!A.cajero_entrego) { if (!confirm("El cajero no ha entregado su conteo. ¿Seguir sin él? Quedará anotado en el acta.")) return; sin = true; }
      await api(`arqueos/${id}/confrontar`, { body: { sin_cajero: sin } }); await recargar();
    });
    if ($("#afsup")) $("#afsup").onclick = () => intenta(async () => {
      await api(`arqueos/${id}/firmar_supervisor`, { body: { hallazgos: $("#ahall").value, recomendaciones: $("#arecm").value, responde: $("#aresp") ? $("#aresp").value : "cajero" } });
      await recargar("Acta firmada por el supervisor. Ahora firma el cajero.");
    });
    if ($("#adev")) $("#adev").onclick = () => intenta(async () => { await api(`arqueos/${id}/devolver`, { body: {} }); await recargar("Firma retirada"); });
    let conforme = true;
    $$("#aconfm button").forEach((b) => (b.onclick = () => { conforme = b.dataset.c === "1"; $$("#aconfm button").forEach((x) => x.classList.toggle("sel", x === b)); $("#asalw").classList.toggle("oculto", conforme); }));
    if ($("#afcaj")) $("#afcaj").onclick = () => intenta(async () => {
      const msg = A.rol === "instructor" ? "¿Cerrar el acta sin la firma del cajero?" : `¿Firmar el acta ${conforme ? "de conformidad" : "con salvedad"}?${A.tipo === "cierre" ? "\n\nEs un arqueo de cierre: su turno quedará cerrado." : ""}`;
      if (!confirm(msg)) return;
      const r = await api(`arqueos/${id}/firmar_cajero`, { body: { descargos: $("#ades") ? $("#ades").value : "", conforme, salvedad: $("#asal") ? $("#asal").value : "" } });
      clearInterval(SALA.timer); SALA.keep = {}; AV.t = 0; AV.d = null; toast(`Acta ${r.acta} firmada y guardada en el repositorio`); location.hash = "#/actas/" + id;
    });
    $$("[data-chip]").forEach((b) => (b.onclick = () => { const i = $("#anota"); i.value = i.value ? i.value + ". " + b.dataset.chip : b.dataset.chip; i.focus(); }));
    const anotar = () => intenta(async () => { const t = $("#anota").value.trim(); if (!t) return; if ($("#plarq")) await api(`arqueos/${id}/conteo`, { method: "PUT", body: { conteo: leerPlanilla("plarq") } });
      await api(`arqueos/${id}/nota`, { body: { texto: t } }); $("#anota").value = ""; await recargar(); delete SALA.keep.nota; if ($("#anota")) $("#anota").value = ""; });
    if ($("#anotab")) { $("#anotab").onclick = anotar; $("#anota").onkeydown = (e) => { if (e.key === "Enter") anotar(); }; }
  }

  // ---------------------------------------------------------------- el acta (documento)
  function mapearVista(A) {
    return { numero: null, tipo: A.tipo, tipo_txt: A.tipo_txt, libro: A.libro, cajero: A.cajero_info, supervisor: A.supervisor_info, designado_por: A.asignado_por,
      instrucciones: A.instrucciones, turno: A.turno, iniciado: A.iniciado, confrontado: A.confrontado, cerrado: null, rondas: A.rondas,
      conteo_cajero: A.conteo_cajero || {}, conteo_sup: A.conteo_sup || {}, cajon: null, sistema: A.sistema || {}, esperado: A.esperado, contado: A.contado,
      diferencia: A.diferencia, notas: A.notas, hallazgos: A.hallazgos, recomendaciones: A.recomendaciones, responde: A.responde, descargos: A.descargos,
      conforme: null, salvedad: null, firma_sup: A.firma_sup, firma_cajero: null, ajuste: null };
  }
  const iniciales = (s) => String(s || "?").split(/\s+/).filter((x) => x && /[A-Za-zÁÉÍÓÚÑáéíóúñ0-9]/.test(x[0])).slice(0, 2).map((x) => x[0].toUpperCase()).join("") || "?";

  function actaHTML(X, borrador) {
    const L = X.libro || {}, s = X.sistema || {}, d = X.diferencia ?? 0, auto = X.tipo === "autocierre";
    const cc = X.conteo_cajero || {}, cs = X.conteo_sup || {}, caj = X.cajon || {};
    const oficial = auto ? cc : cs;
    const fecha = X.cerrado || X.confrontado || X.iniciado || X.turno?.abierto;
    const filas = DENOM.filter(([k]) => cc[k] || cs[k]).map(([k, v, t]) => `<tr><td>${t} de ${fmt(v)}</td>${auto ? "" : `<td class="n">${cc[k] || ""}</td>`}<td class="n">${(auto ? cc : cs)[k] || ""}</td>${auto ? "" : `<td class="n">${(cc[k] || 0) === (cs[k] || 0) ? "✔" : (cs[k] || 0) - (cc[k] || 0)}</td>`}<td class="n">${fmt((oficial[k] || 0) * v)}</td></tr>`).join("");
    const pers = (rol, u) => u ? `<tr><td><b>${rol}</b></td><td>${esc(u.nombre)}</td><td>@${esc(u.username || "")}</td><td>${esc(u.rol || "")}${u.empresa ? " · " + esc(u.empresa) : ""}${u.ficha ? " · " + esc(u.ficha) : ""}</td></tr>` : "";
    const res = Math.abs(d) < 1 ? ["ok", "CAJA CUADRADA: el efectivo contado es igual al saldo del sistema"] : d > 0 ? ["sob", `SOBRANTE DE ${fmt(Math.abs(d))}`] : ["mal", `FALTANTE DE ${fmt(Math.abs(d))}`];
    const ver = (c) => { if (!Object.keys(caj).length) return ""; const df = sumaDen(c) - sumaDen(caj), ex = DENOM.every(([k]) => (c[k] || 0) === (caj[k] || 0)); return ex ? "✔ exacto" : `✘ ${df === 0 ? "mismo total, pero confundió denominaciones" : (df > 0 ? "contó " + fmt(df) + " de más" : "contó " + fmt(-df) + " de menos")}`; };
    let contable;
    if (X.ajuste) contable = `Se registró el documento <b>${esc(X.ajuste.numero)}</b> (ajuste de arqueo) por el ${esc(X.ajuste.tipo)} de ${fmt(X.ajuste.valor)}: cuenta ${esc(X.ajuste.cuenta)} contra 110505 Caja general.`;
    else if (Math.abs(d) < 1) contable = "No hay diferencia: no se requiere ajuste contable.";
    else if (X.tipo === "sorpresa") contable = `Arqueo sorpresa: la diferencia se informa a la administración y al instructor. El ajuste contable se registra en el cierre del turno${X.responde ? ` (responde: ${X.responde === "empresa" ? "la empresa, como gasto 519595" : "el cajero, cuenta por cobrar 136595"})` : ""}.`;
    else contable = "El ajuste contable se registra al firmar el acta.";
    const intro = auto
      ? `El día ${fechaL(fecha)}, a las ${hora(fecha)}, el cajero <b>${esc(X.cajero?.nombre)}</b> realizó el cierre de su turno de caja N.° ${X.turno?.id} en el punto de venta de <b>${esc(L.empresa)}</b>, contando el efectivo y confrontándolo con el saldo del sistema, como consta a continuación.`
      : `El día ${fechaL(X.iniciado || fecha)}, a las ${hora(X.iniciado || fecha)}, en el punto de venta de <b>${esc(L.empresa)}</b>${L.ciudad ? " (" + esc(L.ciudad) + ")" : ""}, se reunieron <b>${esc(X.supervisor?.nombre || "—")}</b>, en calidad de supervisor designado por ${esc(X.designado_por || "el instructor")}, y <b>${esc(X.cajero?.nombre)}</b>, cajero responsable, con el fin de practicar el <b>${esc((X.tipo_txt || "").toLowerCase())}</b> de la caja del turno N.° ${X.turno?.id}, abierto el ${fechaL(X.turno?.abierto)} a las ${hora(X.turno?.abierto)} con una base inicial de ${fmt(X.turno?.base)}. Durante el arqueo la caja permaneció suspendida.`;
    const sello = (txt, cls) => `<div class="sello ${cls || ""}">${txt}</div>`;
    return `<div class="doc-imp acta">${borrador ? '<div class="borrador">BORRADOR · el acta se numera cuando firme el cajero</div>' : ""}
      <div class="acab"><div class="mono">${esc(iniciales(L.empresa))}</div><div class="emp"><b>${esc(L.empresa)}</b><small>${L.nit ? "NIT " + esc(L.nit) : ""}${L.direccion ? " · " + esc(L.direccion) : ""}${L.ciudad ? " · " + esc(L.ciudad) : ""}</small><small>Punto de venta · Caja POS${L.practica ? " · Práctica «" + esc(L.practica) + "»" : ""}</small></div>
        <div class="caja-num"><small>Acta N.°</small><b>${X.numero ? esc(X.numero) : "—"}</b><small>${fechaL(fecha)}</small></div></div>
      <h2 class="tit">ACTA DE ${auto ? "CIERRE Y ARQUEO" : "ARQUEO"} DE CAJA</h2><p class="stit">${esc(X.tipo_txt || "")}${L.ficha ? " · " + esc(L.ficha) : ""}${X.rondas > 1 ? ` · ${X.rondas} rondas de conteo` : ""}</p>
      <p>${intro}</p>
      <h4>1. Participantes</h4><table><tr><th>Rol</th><th>Nombre</th><th>Usuario</th><th>Calidad</th></tr>${pers("Cajero responsable", X.cajero)}${pers("Supervisor (arqueador)", X.supervisor)}${X.designado_por && !auto ? `<tr><td><b>Designó</b></td><td>${esc(X.designado_por)}</td><td></td><td>Instructor</td></tr>` : ""}</table>
      <h4>2. Datos del turno</h4><table><tr><th>Turno</th><th>Fecha de las ventas</th><th>Apertura</th><th class="n">Base inicial</th><th class="n">Ventas</th><th class="n">Total vendido</th></tr>
        <tr><td>${X.turno?.id}</td><td>${esc(X.turno?.fecha || "")}</td><td>${fh(X.turno?.abierto)}</td><td class="n">${fmt(X.turno?.base)}</td><td class="n">${s.n_ventas || 0}</td><td class="n">${fmt(s.total_ventas)}</td></tr></table>
        ${!auto ? `<p class="ayuda" style="margin:4px 0 0">Arqueo: inició ${fh(X.iniciado)} · confrontación ${fh(X.confrontado)}${X.cerrado ? " · cierre del acta " + fh(X.cerrado) : ""}</p>` : ""}
      <h4>3. Conteo del efectivo por denominación</h4>
      ${filas ? `<table><tr><th>Denominación</th>${auto ? "" : '<th class="n">Cantidad (cajero)</th>'}<th class="n">Cantidad ${auto ? "contada" : "(supervisor)"}</th>${auto ? "" : '<th class="n">Diferencia</th>'}<th class="n">Valor</th></tr>${filas}
        <tr class="tot"><td>Total</td>${auto ? "" : `<td class="n">${fmt(sumaDen(cc))}</td>`}<td class="n">${fmt(sumaDen(oficial))}</td>${auto ? "" : "<td></td>"}<td class="n">${fmt(sumaDen(oficial))}</td></tr></table>
        ${!auto ? '<p class="ayuda" style="margin:4px 0 0">El valor oficial del arqueo es el conteo del supervisor.</p>' : ""}`
        : `<p>${auto ? `El cajero escribió el total contado (${fmt(X.contado)}) sin detallar billetes y monedas.` : "Sin conteo por denominación."}</p>`}
      <h4>4. Confrontación con el sistema</h4><table>
        <tr><td>Base inicial del turno</td><td class="n">${fmt(s.base)}</td></tr><tr><td>(+) Ventas en efectivo</td><td class="n">${fmt(s.efectivo)}</td></tr>
        ${s.redondeo ? `<tr><td>(+) Redondeo a favor</td><td class="n">${fmt(s.redondeo)}</td></tr>` : ""}${s.ingresos ? `<tr><td>(+) Ingresos de efectivo</td><td class="n">${fmt(s.ingresos)}</td></tr>` : ""}
        ${s.retiros ? `<tr><td>(−) Retiros de efectivo</td><td class="n">${fmt(-s.retiros)}</td></tr>` : ""}${s.dev_efectivo ? `<tr><td>(−) Devoluciones pagadas en efectivo</td><td class="n">${fmt(-s.dev_efectivo)}</td></tr>` : ""}
        <tr class="tot"><td>Saldo de efectivo según el sistema</td><td class="n">${fmt(X.esperado)}</td></tr><tr class="tot"><td>Efectivo contado en el arqueo</td><td class="n">${fmt(X.contado)}</td></tr></table>
      <div class="resul ${res[0]}">${res[1]}</div>
      <p class="ayuda" style="margin:0">Otros medios del turno (no están en la caja): tarjeta débito ${fmt(s.medios?.tarjeta_debito)} · tarjeta crédito ${fmt(s.medios?.tarjeta_credito)} · transferencias ${fmt(s.medios?.transferencia)} · ventas a crédito ${fmt(s.medios?.credito)}.</p>
      ${(X.notas || []).filter((n) => !n.auto || !borrador).length ? `<h4>5. Bitácora del arqueo</h4><table><tr><th>Hora</th><th>Quién</th><th>Anotación</th></tr>${(X.notas || []).map((n) => `<tr><td>${hora(n.hora)}</td><td>${esc(n.quien)} <small>(${esc(ROL[n.rol] || n.rol)})</small></td><td>${esc(n.texto)}</td></tr>`).join("")}</table>` : ""}
      <h4>6. ${auto ? "Observaciones del cajero" : "Hallazgos del supervisor"}</h4><div class="txt">${esc(X.hallazgos || "")}</div>
      ${!auto ? `<h4>7. Recomendaciones y compromisos</h4><div class="txt">${esc(X.recomendaciones || "")}</div>
      <h4>8. Descargos del cajero</h4><div class="txt">${esc(X.descargos || "")}${X.conforme === 0 && X.salvedad ? `\n\nSALVEDAD: ${esc(X.salvedad)}` : ""}</div>` : ""}
      <h4>${auto ? "7" : "9"}. Tratamiento contable</h4><p style="margin:0">${contable}</p>
      ${!borrador && Object.keys(caj).length && (Object.keys(cc).length || Object.keys(cs).length) ? `<h4>Control del conteo (Aula Contable)</h4><p class="ayuda" style="margin:0">Comparado con el dinero que realmente había en la caja virtual: ${Object.keys(cc).length ? `conteo del cajero ${ver(cc)}` : ""}${Object.keys(cs).length ? ` · conteo del supervisor ${ver(cs)}` : ""}.</p>` : ""}
      <div class="firmas">
        ${auto ? `<div class="firma">${sello("Cerró el turno " + hora(X.firma_cajero || fecha))}<br><b>${esc(X.cajero?.nombre)}</b><br>Cajero responsable</div><div class="firma">${sello("Pendiente", "pend")}<br><b>&nbsp;</b><br>Recibe (administrador)</div>`
          : `<div class="firma">${X.firma_sup ? sello("Firmado " + hora(X.firma_sup)) : sello("Pendiente", "pend")}<br><b>${esc(X.supervisor?.nombre || "")}</b><br>Supervisor (arqueador)</div>
        <div class="firma">${X.firma_cajero ? sello((X.conforme ? "Conforme " : "Con salvedad ") + hora(X.firma_cajero), X.conforme ? "" : "sal") : X.cerrado ? sello("No firmó", "sal") : sello("Pendiente", "pend")}<br><b>${esc(X.cajero?.nombre || "")}</b><br>Cajero responsable</div>`}
        <div class="firma">${X.vobo ? sello("Vo. Bo. ✔ " + fechaL(X.vobo.fecha) + " " + hora(X.vobo.fecha)) : sello("Vo. Bo. pendiente", "pend")}<br><b>${esc(X.vobo ? X.vobo.por : X.designado_por || "")}</b><br>Instructor${X.vobo && X.vobo.obs ? `<br><small>${esc(X.vobo.obs)}</small>` : ""}</div></div>
      ${(X.ediciones || []).length ? `<h4>Correcciones del instructor</h4><table><tr><th>Fecha</th><th>Quién</th><th>Qué corrigió</th><th>Motivo</th><th class="n">Antes</th><th class="n">Después</th></tr>${X.ediciones.map((e) => `<tr><td>${fh(e.hora)}</td><td>${esc(e.quien)}</td><td>${esc((e.cambios || []).join(", "))}</td><td>${esc(e.motivo)}</td><td class="n">${difTxtCorto(e.antes)}</td><td class="n">${difTxtCorto(e.despues)}</td></tr>`).join("")}</table>` : ""}
      <div class="pie"><span>Aula Contable · Taller Activos I · documento académico</span><span>${X.verificacion ? "Código de verificación: " + esc(X.verificacion) : "Borrador sin código"}</span></div></div>`;
  }

  // ---------------------------------------------------------------- v1.61: visto bueno y corrección del acta (instructor)
  function ventanaVobo(ids, listo) {
    modal(`<h2 style="margin-top:0">✅ Dar visto bueno${ids.length > 1 ? ` a ${ids.length} actas` : " al acta"}</h2>
      <p class="ayuda">El visto bueno (Vo. Bo.) dice que usted revisó el acta y está bien. Sale en la firma del instructor del acta y en el repositorio. Lo puede quitar después.</p>
      <label>Observación (opcional)</label><input id="vbobs" placeholder="Ej. Buen arqueo, conteo exacto">
      <div class="acciones" style="justify-content:flex-end;margin-top:12px"><button class="btn gris" onclick="cerrarModal()">Cancelar</button><button class="btn" id="vbok">✅ Dar visto bueno</button></div>`);
    $("#vbobs").focus();
    $("#vbok").onclick = () => intenta(async () => {
      const obs = $("#vbobs").value;
      if (ids.length === 1) await api(`actas/${ids[0]}/vobo`, { body: { obs } });
      else { const r = await api("actas/vobo", { body: { ids, obs } }); toast(`Visto bueno a ${r.n} acta(s)`); }
      cerrarModal(); if (ids.length === 1) toast("Visto bueno dado"); listo && listo();
    });
  }
  window.editarActaArqueo = (X, listo) => editarActa(X, listo);

  function editarActa(X, listo) {
    const auto = X.tipo === "autocierre", cerrada = X.estado === "cerrado" || !!X.numero;
    const cc = X.conteo_cajero || {}, cs = X.conteo_sup || {};
    const sinDetalle = auto && !Object.keys(cc).length;
    const sinc = cerrada && (X.tipo === "cierre" || auto) && X.turno_estado === "cerrado";
    modal(`<h2 style="margin-top:0">✏️ Corregir ${X.numero ? "el acta " + esc(X.numero) : "el arqueo"}</h2>
      <p class="ayuda">${esc(X.tipo_txt || "")} · caja de <b>${esc(X.cajero?.nombre || "")}</b>${X.supervisor ? " · supervisor " + esc(X.supervisor.nombre) : ""}. Cambie lo que esté mal. La corrección queda escrita en el acta con su nombre, la hora y el motivo.</p>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(250px,1fr));gap:12px">
        <div><h4 style="margin:6px 0">${auto ? "Conteo del cajero (cierre)" : "Conteo del cajero"}</h4>${planilla("edcc", cc, true)}</div>
        ${auto ? "" : `<div><h4 style="margin:6px 0">Conteo del supervisor <small class="ayuda">(es el oficial)</small></h4>${planilla("edcs", cs, true)}</div>`}
      </div>
      ${sinDetalle ? `<label style="margin-top:8px">Total contado <span class="ayuda">(el cajero escribió el total sin billetes; si llena la planilla, vale la planilla)</span></label><input id="edtot" inputmode="numeric" value="${(+X.contado || 0).toLocaleString("es-CO")}">` : ""}
      ${X.tipo === "sorpresa" ? `<label style="margin-top:8px">Saldo de efectivo según el sistema <span class="ayuda">(el del momento del arqueo)</span></label><input id="edesp" inputmode="numeric" value="${(+X.esperado || 0).toLocaleString("es-CO")}">` : ""}
      <div class="arq-res" id="edres"></div>
      <label>${auto ? "Observaciones del cajero" : "Hallazgos del supervisor"}</label><textarea id="edhal" rows="3">${esc(X.hallazgos || "")}</textarea>
      ${auto ? "" : `<label style="margin-top:6px">Recomendaciones y compromisos</label><textarea id="edrec" rows="2">${esc(X.recomendaciones || "")}</textarea>
        <label style="margin-top:6px">Descargos del cajero</label><textarea id="eddes" rows="2">${esc(X.descargos || "")}</textarea>
        ${X.firma_cajero ? `<label style="margin-top:6px">Firma del cajero</label><select id="edcon"><option value="1" ${X.conforme ? "selected" : ""}>Conforme</option><option value="0" ${X.conforme === 0 ? "selected" : ""}>Con salvedad</option></select>` : ""}
        <label style="margin-top:6px">Salvedad</label><textarea id="edsal" rows="2">${esc(X.salvedad || "")}</textarea>`}
      <label style="margin-top:6px">Si hay faltante, ¿quién responde?</label><select id="edrsp"><option value="cajero" ${X.responde !== "empresa" ? "selected" : ""}>El cajero (cuenta por cobrar 136595)</option><option value="empresa" ${X.responde === "empresa" ? "selected" : ""}>La empresa lo asume como gasto (519595)</option></select>
      ${sinc ? `<label class="chk" style="margin-top:8px;display:flex;gap:8px;align-items:flex-start"><input type="checkbox" id="edsinc" checked style="width:auto;margin-top:3px"><span>Corregir también el <b>cierre del turno ${X.turno?.id}</b> y rehacer el <b>ajuste AC</b> (sobrante o faltante) con el nuevo conteo. El saldo del sistema se vuelve a calcular con las ventas que hoy tiene el turno.</span></label>` : ""}
      <label style="margin-top:8px">¿Qué corrigió y por qué? *</label><input id="edmot" placeholder="Ej. El supervisor anotó 3 billetes de $ 20.000 y eran 2">
      <div class="acciones" style="justify-content:flex-end;margin-top:12px"><button class="btn gris" onclick="cerrarModal()">Cancelar</button><button class="btn" id="edok">Guardar la corrección</button></div>`);
    const c = $("#modal .modal-caja"); if (c) c.style.maxWidth = "860px";
    const esp = () => ($("#edesp") ? nm($("#edesp").value) : +X.esperado || 0);
    const cont = () => { const o = leerPlanilla(auto ? "edcc" : "edcs"); return Object.keys(o).length ? sumaDen(o) : $("#edtot") ? nm($("#edtot").value) : +X.contado || 0; };
    const calc = () => { const e = esp(), k = cont(), d = k - e; $("#edres").innerHTML = `<div><label>Debe haber</label><b>${fmt(e)}</b></div><div><label>Se contó</label><b>${fmt(k)}</b></div><div class="${difCls(d)}"><label>Resultado</label><b>${Math.abs(d) < 1 ? "Cuadra" : (d > 0 ? "Sobrante " : "Faltante ") + fmt(Math.abs(d))}</b></div>`; };
    ligarPlanilla("edcc", calc); if (!auto) ligarPlanilla("edcs", calc);
    ["edtot", "edesp"].forEach((i) => { if ($("#" + i)) $("#" + i).oninput = calc; });
    calc();
    $("#edok").onclick = () => intenta(async () => {
      const body = { motivo: $("#edmot").value, conteo_cajero: leerPlanilla("edcc"), hallazgos: $("#edhal").value, responde: $("#edrsp").value };
      if (!auto) Object.assign(body, { conteo_sup: leerPlanilla("edcs"), recomendaciones: $("#edrec").value, descargos: $("#eddes").value, salvedad: $("#edsal").value });
      if ($("#edcon")) body.conforme = $("#edcon").value === "1";
      if ($("#edtot")) body.contado = nm($("#edtot").value);
      if ($("#edesp")) body.esperado = esp();
      if ($("#edsinc")) body.sincronizar = $("#edsinc").checked; else body.sincronizar = false;
      if (!body.motivo.trim()) throw new Error("Escriba qué corrigió y por qué");
      const r = await api(`actas/${X.id}`, { method: "PUT", body });
      cerrarModal();
      toast("Corrección guardada: " + r.cambios.join(", ") + (r.ajuste ? ` · ajuste ${r.ajuste.numero} por ${fmt(r.ajuste.valor)}` : ""));
      listo && listo();
    });
  }

  // ---------------------------------------------------------------- repositorio de actas
  RUTAS.actas = async (p) => {
    if (p[0]) return verActa(+p[0]);
    return repositorio();
  };
  const RES = (d) => (d === null || d === undefined ? "" : Math.abs(d) < 1 ? "cuadra" : d > 0 ? "sobrante" : "faltante");
  async function repositorio() {
    const F = { q: "", tipo: "", res: "", vb: "", ficha: S.actasFicha || "" };
    const r = await api("actas" + (esInstr() && F.ficha ? "?ficha=" + F.ficha : ""));
    const L = r.actas;
    marco("Repositorio de actas", `<div class="entre"><div><h1>📁 Repositorio de actas de arqueo</h1><p class="sub">${esInstr() ? "Todas las actas firmadas: arqueos con supervisor y cierres de turno." : "Las actas en las que usted participó como cajero o como supervisor."}</p></div>
      <div class="acciones">${esInstr() ? `<select id="rfic" style="width:auto"><option value="">Ficha actual</option><option value="todas" ${F.ficha === "todas" ? "selected" : ""}>Todas las fichas</option>${(S.estado.fichas || []).map((f) => `<option value="${f.id}" ${String(F.ficha) === String(f.id) ? "selected" : ""}>${esc(f.nombre)}</option>`).join("")}</select>` : ""}<a class="btn sec" href="#/arqueos">🧾 Arqueos</a><button class="btn gris" id="rcsv">⬇ Exportar</button></div></div>
      <div class="arq-res" style="grid-template-columns:repeat(auto-fit,minmax(130px,1fr))"><div><label>Actas</label><b>${L.length}</b></div><div><label>Sin visto bueno</label><b>${L.filter((a) => !a.vobo).length}</b></div><div class="ok"><label>Cuadradas</label><b>${L.filter((a) => RES(a.diferencia) === "cuadra").length}</b></div><div class="mal"><label>Con faltante</label><b>${L.filter((a) => RES(a.diferencia) === "faltante").length}</b></div><div class="sob"><label>Con sobrante</label><b>${L.filter((a) => RES(a.diferencia) === "sobrante").length}</b></div></div>
      <div class="tarjeta"><div class="campos"><div class="campo"><label>Buscar</label><input id="rq" placeholder="Número, empresa, cajero o supervisor"></div>
        <div class="campo"><label>Tipo</label><select id="rt"><option value="">Todos</option><option value="sorpresa">Arqueo sorpresa</option><option value="cierre">Arqueo de cierre</option><option value="autocierre">Cierre de turno (sin supervisor)</option></select></div>
        <div class="campo"><label>Resultado</label><select id="rr"><option value="">Todos</option><option value="cuadra">Cuadra</option><option value="faltante">Faltante</option><option value="sobrante">Sobrante</option></select></div>
        <div class="campo"><label>Visto bueno</label><select id="rv"><option value="">Todas</option><option value="no">Sin visto bueno</option><option value="si">Con visto bueno</option></select></div></div>
        ${esInstr() ? '<div class="acciones" style="margin-top:8px"><button class="btn" id="rvbtodas">✅ Dar visto bueno a las que se ven (sin visto bueno)</button><span class="ayuda">Use los filtros (por ejemplo «Cuadra») y dé el visto bueno a todas de una vez. Cada acta también tiene su botón.</span></div>' : ""}
      <div class="tabla-env" style="margin-top:10px"><table><thead><tr><th>Acta</th><th>Fecha</th><th>Empresa</th><th>Cajero</th><th>Supervisor</th><th>Tipo</th><th class="n">Sistema</th><th class="n">Contado</th><th>Resultado</th><th>Firma cajero</th><th>Vo. Bo.</th></tr></thead><tbody id="rtb"></tbody></table></div></div>
      ${r.anulados && r.anulados.length ? `<details class="tarjeta"><summary><b>Arqueos anulados (${r.anulados.length})</b></summary><div class="tabla-env" style="margin-top:8px"><table>${cabArq}${r.anulados.map(filaArq).join("")}</table></div></details>` : ""}`);
    const pinta = () => {
      const q = F.q.toLowerCase();
      const V = L.filter((a) => (!F.tipo || a.tipo === F.tipo) && (!F.res || RES(a.diferencia) === F.res) && (!F.vb || (F.vb === "si") === !!a.vobo) && (!q || [a.acta_numero, a.empresa, a.cajero, a.supervisor, a.practica].join(" ").toLowerCase().includes(q)));
      $("#rtb").innerHTML = V.map((a) => `<tr class="clic" onclick="location.hash='#/actas/${a.id}'"><td><b>${esc(a.acta_numero || "")}</b></td><td>${fh(a.cerrado)}</td><td>${esc(a.empresa)}${a.practica ? ` <span class="etq a">🧪 ${esc(a.practica)}</span>` : ""}</td>
        <td>${esc(a.cajero)}</td><td>${esc(a.supervisor)}</td><td>${esc(a.tipo_txt)}</td><td class="n">${fmt(a.esperado)}</td><td class="n">${fmt(a.contado)}</td><td>${difEtq(a.diferencia)}</td>
        <td>${a.tipo === "autocierre" ? '<span class="etq">—</span>' : a.conforme === 1 ? '<span class="etq v">Conforme</span>' : a.conforme === 0 ? '<span class="etq a">Con salvedad</span>' : '<span class="etq r">No firmó</span>'}</td>
        <td>${a.vobo ? `<span class="etq v" title="${esc(a.vobo.por + " · " + fh(a.vobo.fecha))}">✅ Vo. Bo.</span>` : esInstr() ? `<button class="btn peq" data-vb="${a.id}">✅ Dar</button>` : '<span class="etq">Pendiente</span>'}${a.editada ? ' <span class="etq a" title="Corregida por el instructor">✏️</span>' : ""}</td></tr>`).join("")
        || '<tr><td colspan="11" class="ayuda">No hay actas con esos filtros. Las actas aparecen cuando se firma un arqueo o cuando un cajero cierra su turno.</td></tr>';
      $$("#rtb [data-vb]").forEach((b) => (b.onclick = (ev) => { ev.stopPropagation(); ventanaVobo([+b.dataset.vb], () => repositorio()); }));
      return V;
    };
    $("#rq").oninput = (e) => { F.q = e.target.value; pinta(); };
    $("#rt").onchange = (e) => { F.tipo = e.target.value; pinta(); };
    $("#rr").onchange = (e) => { F.res = e.target.value; pinta(); };
    $("#rv").onchange = (e) => { F.vb = e.target.value; pinta(); };
    if ($("#rvbtodas")) $("#rvbtodas").onclick = () => { const ids = pinta().filter((a) => !a.vobo).map((a) => a.id); if (!ids.length) { toast("No hay actas sin visto bueno con esos filtros", true); return; } ventanaVobo(ids, () => repositorio()); };
    if ($("#rfic")) $("#rfic").onchange = (e) => { S.actasFicha = e.target.value; repositorio(); };
    $("#rcsv").onclick = () => {
      const q = (x) => `"${String(x ?? "").replace(/"/g, '""')}"`;
      const out = [["Acta", "Fecha", "Empresa", "Práctica", "Ficha", "Cajero", "Supervisor", "Tipo", "Saldo sistema", "Contado", "Diferencia", "Resultado", "Firma cajero", "Visto bueno"].map(q).join(";")];
      pinta().forEach((a) => out.push([a.acta_numero, a.cerrado, a.empresa, a.practica || "", a.ficha || "", a.cajero, a.supervisor, a.tipo_txt, a.esperado, a.contado, a.diferencia, RES(a.diferencia),
        a.tipo === "autocierre" ? "" : a.conforme === 1 ? "Conforme" : a.conforme === 0 ? "Con salvedad" : "No firmó", a.vobo ? "Sí, " + a.vobo.por + " " + (a.vobo.fecha || "") : "Pendiente"].map(q).join(";")));
      const blob = new Blob(["﻿" + out.join("\r\n")], { type: "text/csv;charset=utf-8" });
      const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "actas_de_arqueo.csv"; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
    };
    pinta();
  }

  async function verActa(id) {
    const X = await api("actas/" + id);
    const I = esInstr();
    const banda = X.vobo
      ? `<div class="aviso ok no-imp" style="display:flex;gap:10px;align-items:center;justify-content:space-between;flex-wrap:wrap"><span>✅ <b>Acta con visto bueno</b> de ${esc(X.vobo.por)} · ${fh(X.vobo.fecha)}${X.vobo.obs ? " · " + esc(X.vobo.obs) : ""}</span>${I ? '<button class="btn gris peq" id="avq">Quitar el visto bueno</button>' : ""}</div>`
      : I ? `<div class="aviso no-imp" style="display:flex;gap:10px;align-items:center;justify-content:space-between;flex-wrap:wrap"><span>Revise el acta. Si encuentra un error, <b>corríjala</b>; cuando esté bien, <b>dele el visto bueno</b>.</span><span class="acciones" style="margin:0"><button class="btn gris" id="aedi">✏️ Corregir el acta</button><button class="btn" id="avb" style="background:var(--verde,#1d7a46)">✅ Dar visto bueno</button></span></div>`
      : '<div class="aviso no-imp">El acta todavía no tiene el visto bueno del instructor.</div>';
    marco("Acta " + (X.numero || ""), `<div class="entre no-imp"><div><h1>Acta ${esc(X.numero || "")}</h1><p class="sub">${esc(X.tipo_txt || "")} · ${esc(X.libro?.empresa || "")}${(X.ediciones || []).length ? ` · <span class="etq a">✏️ corregida ${X.ediciones.length} ${X.ediciones.length === 1 ? "vez" : "veces"}</span>` : ""}</p></div>
      <div class="acciones"><a class="btn gris" href="#/actas">← Repositorio</a>${I && X.vobo ? '<button class="btn gris" id="aedi">✏️ Corregir el acta</button>' : ""}<button class="btn" onclick="imprimir('carta')">🖨 Imprimir o guardar PDF</button>${I ? '<button class="btn gris" id="abor">Borrar acta</button>' : ""}</div></div>
      ${banda}${actaHTML(X, false)}`);
    if ($("#aedi")) $("#aedi").onclick = () => editarActa(X, () => verActa(id));
    if ($("#avb")) $("#avb").onclick = () => ventanaVobo([id], () => verActa(id));
    if ($("#avq")) $("#avq").onclick = () => { if (!confirm("¿Quitar el visto bueno de esta acta?")) return; intenta(async () => { await api(`actas/${id}/vobo`, { method: "DELETE" }); toast("Visto bueno quitado"); verActa(id); }); };
    if ($("#abor")) $("#abor").onclick = () => { if (!confirm(`¿Borrar el acta ${X.numero} del repositorio? No se puede deshacer.`)) return; intenta(async () => { await api("actas/" + id, { method: "DELETE" }); toast("Acta borrada"); location.hash = "#/actas"; }); };
  }
})();

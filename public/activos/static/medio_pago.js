// medio_pago.js (2026-12-04) — al corregir un documento también se cambia el MEDIO DE PAGO y la CUENTA BANCARIA.
// Lo usan los dos editores de documentos: «Editar» del documento (a1.js, aprendiz e instructor) y el del instructor
// en «Errores y documentos» / Libro diario (correccion.js). El medio y el asiento quedan diciendo lo mismo:
//  · si cambia el medio, la línea de caja/bancos del asiento cambia sola (110505, 110510 o la cuenta del banco);
//  · si cambia esa cuenta en el asiento, el medio cambia solo.
// El servidor (medio_pago_doc.py) vuelve a revisarlo y deja el documento, el libro del banco y la conciliación al día.
(function () {
  "use strict";
  const PAGO = /^(1105|1110|1120)/;
  const LADO = { RC: "debito", FV: "debito", POS: "debito", CE: "credito", FC: "credito" };
  const BANCARIOS = ["banco", "transferencia", "tarjeta", "tarjeta_debito", "tarjeta_credito", "cheque"];
  const OPC = {
    POS: [["efectivo", "Efectivo"], ["tarjeta_debito", "Tarjeta débito"], ["tarjeta_credito", "Tarjeta crédito"], ["transferencia", "Transferencia / Nequi / Daviplata"]],
    FV: [["efectivo", "Efectivo (caja general)"], ["caja_menor", "Caja menor"], ["transferencia", "Banco: transferencia o consignación"], ["tarjeta_debito", "Banco: tarjeta débito"], ["tarjeta_credito", "Banco: tarjeta crédito"]],
    otro: [["efectivo", "Efectivo (caja general)"], ["caja_menor", "Caja menor"], ["banco", "Banco (transferencia, consignación o cheque)"]],
  };
  const num = (v) => { const n = parseFloat(String(v || "").replace(/\./g, "").replace(",", ".")); return isFinite(n) ? n : 0; };
  const e = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  let E = null; // editor abierto

  const lado = (o) => (num(o.debito) ? "debito" : num(o.credito) ? "credito" : null);
  const filas = () => (E ? Array.from(document.querySelectorAll(E.tabla + " tr")).slice(1) : []);
  const campo = (tr, k) => tr.querySelector(`[data-k=${k}]`);
  const datos = (tr) => ({ cuenta: (campo(tr, "cuenta").value || "").trim(), debito: campo(tr, "debito").value, credito: campo(tr, "credito").value, banco_id: campo(tr, "banco_id") ? campo(tr, "banco_id").value : "" });
  const cuentaDe = (m, bid) => (m === "efectivo" ? "110505" : m === "caja_menor" ? "110510" : ((E.bancos.find((b) => String(b.id) === String(bid)) || {}).cuenta || ""));
  const medioDeCuenta = (c, previo, tipo) => (/^110510/.test(c) ? "caja_menor" : /^1105/.test(c) ? "efectivo" : BANCARIOS.includes(previo) ? previo : tipo === "FV" || tipo === "POS" ? "transferencia" : "banco");
  const nomBanco = (b) => `${b.nombre || ""} ${b.numero || ""}`.trim() + (b.cuenta ? ` · ${b.cuenta}` : "");

  function opciones(tipo, actual) {
    const L = (OPC[tipo] || OPC.otro).slice();
    if (actual && !L.some(([k]) => k === actual)) L.push([actual, actual === "tarjeta" ? "Tarjeta" : actual.replace("_", " ")]);
    // en recibos y egresos «banco» cubre transferencia, tarjeta y cheque
    return L;
  }

  function ponerCuenta(tr, c) {
    const sel = campo(tr, "cuenta");
    if (sel.tagName === "SELECT" && !Array.from(sel.options).some((o) => o.value === c)) {
      const n = typeof nomCuenta === "function" ? nomCuenta(c) : "";
      sel.insertAdjacentHTML("beforeend", `<option value="${e(c)}">${e(c)} ${e(n)}</option>`);
    }
    sel.value = c;
  }
  function ponerBanco(tr, bid) {
    const b = campo(tr, "banco_id");
    if (!b) return;
    if (b.tagName === "SELECT" && bid && !Array.from(b.options).some((o) => o.value === String(bid))) b.insertAdjacentHTML("beforeend", `<option value="${bid}">${bid}</option>`);
    b.value = bid ? String(bid) : "";
  }

  // ---- el medio cambió → las líneas de caja/bancos de ese lado cambian
  function aplicarMedio(s) {
    const m = s.medio.value, bid = BANCARIOS.includes(m) ? s.banco.value : "";
    s.bc.classList.toggle("oculto", !BANCARIOS.includes(m));
    const c = cuentaDe(m, bid);
    if (!c) return;
    let n = 0;
    filas().forEach((tr) => { const o = datos(tr); if (lado(o) === s.lado && PAGO.test(o.cuenta)) { ponerCuenta(tr, c); ponerBanco(tr, bid); n++; } });
    pintarEstado();
    if (E.alCambiar) E.alCambiar();
    if (!n) pintarEstado(`No hay en el asiento una línea de caja o bancos en el ${s.lado}. Agregue la línea con la cuenta ${c}.`);
  }

  // ---- el asiento cambió → el medio cambia (y el banco de cada línea queda de acuerdo con su cuenta)
  function leerAsiento() {
    if (!E) return;
    filas().forEach((tr) => {
      const o = datos(tr), b = campo(tr, "banco_id");
      if (!b) return;
      const actual = E.bancos.find((x) => String(x.id) === String(o.banco_id));
      if (actual && actual.cuenta === o.cuenta) return;
      const otro = E.bancos.find((x) => x.cuenta === o.cuenta);
      ponerBanco(tr, otro ? otro.id : "");
    });
    E.slots.forEach((s) => {
      const L = filas().map(datos).filter((o) => lado(o) === s.lado && PAGO.test(o.cuenta));
      const dist = [...new Set(L.map((o) => o.cuenta + "|" + (o.banco_id || "")))];
      if (dist.length !== 1) return;
      const [c, bid] = dist[0].split("|");
      const m = medioDeCuenta(c, s.medio.value, E.tipo);
      if (!Array.from(s.medio.options).some((o) => o.value === m)) s.medio.insertAdjacentHTML("beforeend", `<option value="${m}">${m}</option>`);
      s.medio.value = m;
      if (bid) s.banco.value = bid;
      s.bc.classList.toggle("oculto", !BANCARIOS.includes(m));
    });
    pintarEstado();
  }

  function pintarEstado(aviso) {
    const el = document.querySelector("#mpestado");
    if (!el || !E) return;
    if (aviso) { el.innerHTML = `<span class="etq r">${e(aviso)}</span>`; return; }
    const txt = E.slots.map((s) => {
      const m = s.medio.value, bid = BANCARIOS.includes(m) ? s.banco.value : "", c = cuentaDe(m, bid);
      const L = filas().map(datos).filter((o) => lado(o) === s.lado && PAGO.test(o.cuenta));
      const ok = L.length && L.every((o) => o.cuenta === c && (!bid || String(o.banco_id) === String(bid)));
      return ok ? `<span class="etq v">✔ ${e(s.titulo)}: cuenta ${e(c)} en el asiento</span>` : `<span class="etq r">✘ ${e(s.titulo)} y el asiento no dicen lo mismo: el asiento debe usar la cuenta ${e(c || "del banco")}</span>`;
    });
    el.innerHTML = txt.join(" ");
  }

  function montar(d, opt) {
    E = null;
    const box = document.querySelector(opt.box);
    if (!box || !d) return;
    const tipo = d.tipo, lin = (d.asientos || d.asiento || []).length ? (d.asientos || d.asiento) : (d.asiento_clave || []);
    const bancos = opt.bancos || [];
    let lados = tipo === "CONS" ? [["credito", "Sale de"], ["debito", "Entra a"]] : LADO[tipo] ? [[LADO[tipo], tipo === "RC" || tipo === "FV" || tipo === "POS" ? "Medio de pago (entra el dinero a)" : "Medio de pago (sale el dinero de)"]] : [];
    if (!lados.length) { box.innerHTML = ""; return; }
    const notas = [];
    const slots = [];
    lados.forEach(([ld, titulo]) => {
      const L = lin.filter((a) => lado(a) === ld && PAGO.test(String(a.cuenta || "")));
      const dist = [...new Set(L.map((a) => a.cuenta + "|" + (a.banco_id || "")))];
      if (d.forma === "credito" && LADO[tipo]) { notas.push(`${d.numero} es <b>a crédito</b>: no tiene medio de pago. Para pasarla a contado use «🧾 Productos y valores».`); return; }
      if (dist.length > 1) { notas.push("El pago es <b>combinado</b> (varios medios): cambie cada cuenta en el asiento; el documento toma los medios que queden."); return; }
      const [c, bid] = (dist[0] || (tipo === "CONS" ? "" : `${d.banco_id ? cuentaBanco(bancos, d.banco_id) : "110505"}|${d.banco_id || ""}`)).split("|");
      let m = c ? medioDeCuenta(c, d.medio, tipo) : (d.medio || "efectivo");
      if (tipo === "CONS" && BANCARIOS.includes(m)) m = "banco";
      const b0 = bid || d.banco_id || (bancos[0] && bancos[0].id) || "";
      slots.push({ lado: ld, titulo, m, b0 });
    });
    const op = (tipo === "CONS" ? OPC.otro : null);
    box.innerHTML = `<div class="tarjeta" style="margin:10px 0;padding:10px 12px;background:#f6fbfa;border-color:#b7dcd6">
      <div class="campos">${slots.map((s, i) => `<div class="campo"><label>${e(s.titulo)}</label><select data-cb-no data-mp="${i}">${(op || opciones(tipo, s.m)).map(([k, t]) => `<option value="${k}" ${k === s.m ? "selected" : ""}>${e(t)}</option>`).join("")}</select></div>
        <div class="campo" data-mpbc="${i}"><label>Cuenta bancaria</label><select data-cb-no data-mpb="${i}">${bancos.length ? bancos.map((b) => `<option value="${b.id}" ${String(b.id) === String(s.b0) ? "selected" : ""}>${e(nomBanco(b))}</option>`).join("") : '<option value="">(no hay cuentas bancarias)</option>'}</select></div>`).join("")}</div>
      ${notas.map((n) => `<p class="ayuda" style="margin:4px 0">${n}</p>`).join("")}
      ${slots.length ? '<p class="ayuda" style="margin:4px 0 0">Al cambiar el medio de pago, la línea de caja o bancos del asiento cambia sola (y al revés). Así el documento, el libro del banco y la conciliación quedan iguales al asiento.</p><div id="mpestado" style="margin-top:6px"></div>' : ""}</div>`;
    E = { tipo, tabla: opt.tabla, bancos, alCambiar: opt.alCambiar, slots: [] };
    slots.forEach((s, i) => {
      const o = { lado: s.lado, titulo: s.titulo, medio: box.querySelector(`[data-mp="${i}"]`), banco: box.querySelector(`[data-mpb="${i}"]`), bc: box.querySelector(`[data-mpbc="${i}"]`) };
      o.bc.classList.toggle("oculto", !BANCARIOS.includes(s.m));
      o.medio.onchange = () => aplicarMedio(o);
      o.banco.onchange = () => aplicarMedio(o);
      E.slots.push(o);
    });
    const t = document.querySelector(opt.tabla);
    if (t && !t._mpLigada) {
      t._mpLigada = true;
      t.addEventListener("change", () => setTimeout(leerAsiento, 0));
      t.addEventListener("input", (ev) => { if (ev.target.matches("[data-k=debito],[data-k=credito]")) setTimeout(pintarEstado, 0); });
    }
    leerAsiento();
  }

  function cuentaBanco(bancos, bid) { return (bancos.find((b) => String(b.id) === String(bid)) || {}).cuenta || ""; }

  function valor() {
    if (!E) return [];
    leerAsiento();
    return E.slots.map((s) => ({ lado: s.lado, medio: s.medio.value, banco_id: BANCARIOS.includes(s.medio.value) ? s.banco.value : null }));
  }

  window.MedioEd = { montar, valor, cerrar: () => { E = null; } };
})();

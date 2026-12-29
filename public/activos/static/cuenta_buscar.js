// cuenta_buscar.js — escribir el código o el nombre de la cuenta en vez de buscarla en la lista.
// Solo afecta las listas de CUENTAS (opciones del tipo «1105 Caja»). La lista original sigue
// existiendo (oculta) y es la que se guarda: este archivo solo la llena al escoger.
(function () {
  "use strict";
  const MAX = 80;
  const sinTilde = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  const protoValor = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value");
  const protoIndice = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "selectedIndex");

  // ¿Es una lista de cuentas? La mayoría de opciones: valor = código y el texto empieza por ese código
  function esDeCuentas(sel) {
    if (sel.multiple || sel.dataset.cbNo !== undefined) return false;
    const ops = Array.from(sel.options).filter((o) => o.value !== "");
    if (ops.length < 3) return false;
    let si = 0;
    for (const o of ops) {
      const t = o.text.trim(), cod = (t.match(/^(\d{1,10})\s/) || [])[1];
      if (cod && (o.value === cod || /^banco:\d+$/.test(o.value))) si++;
    }
    return si / ops.length >= 0.7;
  }

  let lista = null, actual = null, marcada = 0, hallados = [];

  function cajaLista() {
    if (lista) return lista;
    lista = document.createElement("div");
    lista.id = "cb-lista";
    lista.style.cssText = "position:fixed;z-index:100000;background:#fff;color:#222;border:1px solid #9aa;border-radius:6px;box-shadow:0 6px 18px rgba(0,0,0,.18);max-height:260px;overflow-y:auto;display:none;font-size:14px;-webkit-overflow-scrolling:touch";
    lista.addEventListener("mousedown", (e) => e.preventDefault());
    lista.addEventListener("click", (e) => {
      const it = e.target.closest("[data-i]");
      if (it && actual) escoger(actual, hallados[+it.dataset.i]);
    });
    document.body.appendChild(lista);
    return lista;
  }

  function texto(sel) {
    const o = sel.options[protoIndice.get.call(sel)];
    return o && o.value !== "" ? o.text.trim() : "";
  }
  function primerTexto(sel) {
    const o = sel.options[0];
    return o && o.value === "" ? o.text.trim() : "Cuenta…";
  }

  function buscar(sel, q) {
    q = sinTilde(q).trim();
    const ops = Array.from(sel.options).filter((o) => o.value !== "" && !o.disabled);
    if (!q) return ops.slice(0, MAX);
    if (/^\d+$/.test(q)) {
      return ops.filter((o) => o.text.trim().startsWith(q))
        .sort((a, b) => a.text.trim().split(/\s/)[0].length - b.text.trim().split(/\s/)[0].length)
        .slice(0, MAX);
    }
    const pal = q.split(/\s+/);
    const r = ops.filter((o) => { const t = sinTilde(o.text); return pal.every((p) => t.includes(p)); });
    // primero las que empiezan por la palabra buscada en el nombre
    r.sort((a, b) => {
      const na = sinTilde(a.text).replace(/^\S+\s+/, ""), nb = sinTilde(b.text).replace(/^\S+\s+/, "");
      return (nb.startsWith(pal[0]) ? 1 : 0) - (na.startsWith(pal[0]) ? 1 : 0);
    });
    return r.slice(0, MAX);
  }

  function mostrar(sel, q) {
    const L = cajaLista();
    actual = sel;
    hallados = buscar(sel, q);
    marcada = 0;
    if (!hallados.length) {
      L.innerHTML = '<div style="padding:8px 10px;color:#888">No hay cuentas con «' + q.replace(/[<>&]/g, "") + '»</div>';
    } else {
      L.innerHTML = hallados.map((o, i) =>
        '<div data-i="' + i + '" style="padding:7px 10px;cursor:pointer;border-bottom:1px solid #eee;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' +
        o.text.trim().replace(/[<>&]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;" }[c])) + "</div>").join("") +
        (hallados.length === MAX ? '<div style="padding:6px 10px;color:#888;font-size:12px">Siga escribiendo para ver más…</div>' : "");
    }
    pintarMarca();
    ubicar(sel._cbInput);
    L.style.display = "block";
  }

  function ubicar(inp) {
    if (!lista || !inp) return;
    const r = inp.getBoundingClientRect();
    const abajo = window.innerHeight - r.bottom, alto = Math.min(260, lista.scrollHeight || 260);
    lista.style.left = Math.max(4, Math.min(r.left, window.innerWidth - Math.max(r.width, 280) - 4)) + "px";
    lista.style.width = Math.max(r.width, 280) + "px";
    if (abajo < alto + 8 && r.top > abajo) { lista.style.top = ""; lista.style.bottom = (window.innerHeight - r.top + 2) + "px"; }
    else { lista.style.bottom = ""; lista.style.top = (r.bottom + 2) + "px"; }
  }

  function pintarMarca() {
    if (!lista) return;
    Array.from(lista.querySelectorAll("[data-i]")).forEach((d, i) => {
      d.style.background = i === marcada ? "#dbeafe" : "";
      if (i === marcada) d.scrollIntoView({ block: "nearest" });
    });
  }

  function cerrar() {
    if (lista) lista.style.display = "none";
    actual = null;
  }

  function escoger(sel, op) {
    const inp = sel._cbInput;
    if (op) {
      const antes = protoValor.get.call(sel);
      protoValor.set.call(sel, op.value);
      if (antes !== op.value) {
        sel.dispatchEvent(new Event("input", { bubbles: true }));
        sel.dispatchEvent(new Event("change", { bubbles: true }));
      }
    }
    if (inp) { inp.value = texto(sel); inp._cbEscrito = false; }
    cerrar();
  }

  function mejorar(sel) {
    if (sel._cbInput || !sel.isConnected) return;
    const inp = document.createElement("input");
    inp.type = "text";
    inp.autocomplete = "off";
    inp.setAttribute("autocorrect", "off");
    inp.setAttribute("autocapitalize", "off");
    inp.spellcheck = false;
    inp.className = sel.className;
    inp.style.cssText = sel.style.cssText;
    inp.classList.add("cb-cuenta");
    inp.placeholder = primerTexto(sel) + " (escriba código o nombre)";
    inp.title = "Escriba el código (ej. 1105) o el nombre de la cuenta y pulse Enter";
    inp.disabled = sel.disabled;
    inp.value = texto(sel);
    sel._cbInput = inp;
    sel.style.display = "none";
    sel.parentNode.insertBefore(inp, sel);

    // si el programa cambia la cuenta por código, la casilla lo muestra
    Object.defineProperty(sel, "value", {
      configurable: true,
      get() { return protoValor.get.call(this); },
      set(v) { protoValor.set.call(this, v); if (this._cbInput) this._cbInput.value = texto(this); },
    });
    Object.defineProperty(sel, "selectedIndex", {
      configurable: true,
      get() { return protoIndice.get.call(this); },
      set(v) { protoIndice.set.call(this, v); if (this._cbInput) this._cbInput.value = texto(this); },
    });
    sel.focus = () => inp.focus();
    sel.addEventListener("change", () => { if (document.activeElement !== inp) inp.value = texto(sel); });

    inp.addEventListener("focus", () => { inp._cbEscrito = false; try { inp.select(); } catch (e) {} setTimeout(() => { if (!inp._cbEscrito) try { inp.select(); } catch (e) {} }, 0); mostrar(sel, ""); });
    inp.addEventListener("input", (e) => { e.stopPropagation(); inp._cbEscrito = true; mostrar(sel, inp.value); });
    inp.addEventListener("change", (e) => e.stopPropagation());
    inp.addEventListener("keydown", (e) => {
      const abierta = lista && lista.style.display !== "none" && actual === sel;
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        if (!abierta) { mostrar(sel, inp._cbEscrito ? inp.value : ""); return; }
        marcada = Math.max(0, Math.min(hallados.length - 1, marcada + (e.key === "ArrowDown" ? 1 : -1)));
        pintarMarca();
      } else if (e.key === "Enter") {
        e.preventDefault();
        if (abierta && hallados[marcada]) escoger(sel, hallados[marcada]); else escoger(sel, null);
      } else if (e.key === "Tab") {
        if (abierta && inp._cbEscrito && hallados[marcada]) escoger(sel, hallados[marcada]); else escoger(sel, null);
      } else if (e.key === "Escape") {
        if (abierta) { e.preventDefault(); e.stopPropagation(); }
        escoger(sel, null);
      }
    });
    inp.addEventListener("blur", () => {
      setTimeout(() => {
        if (document.activeElement === inp) return;
        if (inp._cbEscrito) {
          // si escribió un código exacto, se toma; si no, vuelve a la cuenta que estaba
          const q = inp.value.trim();
          const ex = Array.from(sel.options).find((o) => o.value !== "" && o.text.trim().split(/\s/)[0] === q);
          if (ex) { escoger(sel, ex); return; }
          if (q === "") { /* dejó vacío: se mantiene la cuenta anterior */ }
        }
        inp.value = texto(sel); inp._cbEscrito = false;
        if (actual === sel) cerrar();
      }, 180);
    });
  }

  function revisar() {
    document.querySelectorAll("select:not([data-cb-visto])").forEach((sel) => {
      if (Array.from(sel.options).filter((o) => o.value !== "").length < 3) return; // aún sin opciones
      sel.setAttribute("data-cb-visto", "");
      if (esDeCuentas(sel)) mejorar(sel);
    });
    // listas ya mejoradas: si cambiaron sus opciones o se deshabilitaron, actualizar la casilla
    document.querySelectorAll("input.cb-cuenta").forEach((inp) => {
      const sel = inp.nextElementSibling;
      if (!sel || !sel._cbInput) return;
      inp.disabled = sel.disabled;
      if (document.activeElement !== inp) inp.value = texto(sel);
    });
  }

  let pendiente = false;
  const programar = () => { if (pendiente) return; pendiente = true; requestAnimationFrame(() => { pendiente = false; revisar(); }); };

  function iniciar() {
    revisar();
    new MutationObserver(programar).observe(document.body, { childList: true, subtree: true });
    window.addEventListener("scroll", () => { if (actual) ubicar(actual._cbInput); }, true);
    window.addEventListener("resize", () => { if (actual) ubicar(actual._cbInput); });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", iniciar); else iniciar();
})();

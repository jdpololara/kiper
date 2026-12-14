/* Conciliación bancaria · «¿Quién la corrige?» y freno a los intentos (Activos I y II, 2026-12-02).
   Pedido de JOSE DAVID: que los aprendices no pasen los pasos adivinando.
   1) Paso 2 (Partidas conciliatorias): al lado de «¿Qué partida es?» aparece «¿Quién la corrige?»
      (la empresa con asiento / el banco / nadie, se cruza sola). Antes de gastar un intento, el sistema
      comprueba que las dos respuestas concuerden. No dice cuál es la partida correcta: solo frena
      la combinación incoherente (por ejemplo «Consignación en tránsito» + «la empresa con asiento»).
   2) En cualquier paso, cada 3 intentos fallidos el botón «Revisar este paso» se bloquea con el aviso
      «Vuelvan al papel»: el equipo debe marcar que revisó en papel y escribir quién lo auditó.
      El instructor no tiene bloqueos.
   Solo cambia el navegador: usa las mismas rutas y botones de antes. Se carga DE ÚLTIMO en index.html.
   Para quitarlo: borrar esa línea del index.html. */
"use strict";
(function () {
  if (typeof RUTAS === "undefined" || !RUTAS.conciliacion) return;
  const esI = () => (typeof esInstr === "function" ? esInstr() : false);
  const QUIEN = [["", "¿Quién la corrige?…"], ["empresa", "La empresa, con asiento"], ["banco", "El banco (se le reclama)"],
    ["nadie", "Nadie: se cruza sola el mes siguiente"]];
  const DEBE = { transito: "nadie", pendiente: "nadie", error: "banco", nd: "empresa", nc: "empresa", empresa: "empresa" };
  const LIMITE = 3;
  const NOMBRE = { punteo: "Punteo", clasificar: "Partidas conciliatorias", estado: "Estado de conciliación", asiento: "Asiento de ajuste", verificar: "Verificación" };

  const st = document.createElement("style");
  st.textContent = `
.cq-sel{min-width:190px}
.cq-alto{border:2px solid var(--rojo,#a3361f);border-radius:10px;padding:12px 14px;margin-top:10px;background:var(--fondo-mal,#fbe3dc)}
.cq-alto h4{margin:0 0 6px}
.cq-alto label{display:flex;gap:8px;align-items:flex-start;margin:4px 0}
.cq-alto input[type=text]{max-width:280px}
.cq-msg{margin-top:8px}`;
  document.head.appendChild(st);

  const ruta = () => (location.hash.match(/^#\/conciliacion\/([^/]+)\/([^/?]+)/) || []).slice(1).join("/") || "actual";
  const leer = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k) || "null"); return v == null ? d : v; } catch (e) { return d; } };
  const guardar = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* sin almacenamiento */ } };
  const kQ = () => "cq-quien-" + ruta();
  const kF = (paso) => "cq-fallos-" + ruta() + "-" + paso;

  // ---------------------------------------------------------------- paso 2: columna «¿Quién la corrige?»
  function columnaQuien() {
    const sels = document.querySelectorAll("select[data-cl]");
    if (!sels.length) return;
    const tabla = sels[0].closest("table");
    const enc = tabla && tabla.querySelector("tr");
    if (enc && !enc.querySelector(".cq-th")) {
      const th = document.createElement("th");
      th.className = "cq-th";
      th.textContent = "¿Quién la corrige?";
      enc.appendChild(th);
    }
    const mem = leer(kQ(), {});
    sels.forEach((s) => {
      const tr = s.closest("tr");
      if (!tr || tr.querySelector("select[data-cq]")) return;
      const td = document.createElement("td");
      const q = document.createElement("select");
      q.className = "cq-sel";
      q.dataset.cq = s.dataset.cl;
      q.disabled = s.disabled;
      q.innerHTML = QUIEN.map(([v, t]) => `<option value="${v}">${t}</option>`).join("");
      q.value = mem[s.dataset.cl] || "";
      q.onchange = () => { const m = leer(kQ(), {}); m[q.dataset.cq] = q.value; guardar(kQ(), m); };
      td.appendChild(q);
      tr.appendChild(td);
    });
  }

  function revisarQuien() {
    const sels = [...document.querySelectorAll("select[data-cl]")];
    let faltan = 0, choques = 0;
    sels.forEach((s) => {
      const q = document.querySelector(`select[data-cq="${s.dataset.cl}"]`);
      const qv = q ? q.value : "";
      if (!s.value || !qv) { faltan++; return; }
      if (DEBE[s.value] && DEBE[s.value] !== qv) { choques++; q.style.outline = "2px solid var(--rojo,#a3361f)"; }
      else if (q) q.style.outline = "";
    });
    if (faltan) return `Falta escoger el tipo o «¿Quién la corrige?» en ${faltan} partida(s). Complétenlo antes de revisar.`;
    if (choques) return `En ${choques} partida(s) el tipo y «¿Quién la corrige?» no concuerdan (marcadas en rojo). ` +
      "Piensen: ¿la registró la empresa y el banco no, la registró el banco y la empresa no, o es un error? No se gastó ningún intento.";
    return "";
  }

  // ---------------------------------------------------------------- freno: cada 3 fallos, volver al papel
  function bloqueado(paso) {
    const f = leer(kF(paso), { fallos: 0, libre: 0 });
    return f.fallos - f.libre >= LIMITE;
  }
  function pintarFreno(paso) {
    const btn = document.querySelector(`[data-rev="${paso}"]`);
    if (!btn) return;
    const caja = btn.closest(".tarjeta") || btn.parentElement;
    let alto = caja.querySelector(".cq-alto");
    if (!bloqueado(paso)) { if (alto) alto.remove(); btn.disabled = false; return; }
    btn.disabled = true;
    if (alto) return;
    alto = document.createElement("div");
    alto.className = "cq-alto";
    alto.innerHTML = `<h4>Alto: vuelvan al papel</h4>
      <p class="ayuda">Llevan ${LIMITE} intentos fallidos en «${NOMBRE[paso] || paso}». Antes de volver a revisar:</p>
      <label><input type="checkbox" class="cq-c"> Hicimos este paso completo en la hoja de trabajo, partida por partida.</label>
      <label><input type="checkbox" class="cq-c"> Cada integrante explicó en voz alta al menos una partida.</label>
      <label style="display:grid;gap:4px">Quién auditó (nombre completo)<input type="text" class="cq-aud" placeholder="Nombre del auditor"></label>
      <button class="btn sec peq cq-ok">Ya lo revisamos: desbloquear</button>`;
    caja.appendChild(alto);
    alto.querySelector(".cq-ok").onclick = () => {
      const cs = [...alto.querySelectorAll(".cq-c")].every((c) => c.checked);
      const aud = alto.querySelector(".cq-aud").value.trim();
      if (!cs || aud.split(/\s+/).length < 2) { if (typeof toast === "function") toast("Marquen las dos casillas y escriban el nombre completo de quien auditó.", true); return; }
      const f = leer(kF(paso), { fallos: 0, libre: 0 });
      f.libre = f.fallos;
      (f.auditores = f.auditores || []).push(aud + " · " + new Date().toLocaleString("es-CO"));
      guardar(kF(paso), f);
      alto.remove();
      btn.disabled = false;
    };
  }

  // contar los fallos leyendo la respuesta del sistema en #res_<paso>
  function vigilarResultados() {
    document.querySelectorAll('[id^="res_"]').forEach((box) => {
      if (box.dataset.cqObs) return;
      box.dataset.cqObs = "1";
      new MutationObserver(() => {
        const paso = box.id.slice(4);
        const txt = box.textContent || "";
        const m = txt.match(/\(intento (\d+)\)/);
        if (!m || box.dataset.cqUlt === m[1]) return;
        box.dataset.cqUlt = m[1];
        if (/\bmal\b/.test(box.className) && !esI()) {
          const f = leer(kF(paso), { fallos: 0, libre: 0 });
          f.fallos += 1;
          guardar(kF(paso), f);
          pintarFreno(paso);
        }
      }).observe(box, { childList: true, characterData: true, subtree: true, attributes: true });
    });
  }

  // interceptar «Revisar este paso» antes que el sistema
  document.addEventListener("click", (ev) => {
    const b = ev.target.closest && ev.target.closest("[data-rev]");
    if (!b || esI() || !/^#\/conciliacion/.test(location.hash)) return;
    const paso = b.dataset.rev;
    let msg = "";
    if (bloqueado(paso)) msg = "Este paso está en pausa: vuelvan al papel y desbloquéenlo abajo.";
    else if (paso === "clasificar") msg = revisarQuien();
    if (!msg) return;
    ev.preventDefault();
    ev.stopImmediatePropagation();
    const box = document.getElementById("res_" + paso);
    if (box) { box.className = "aviso mal cq-msg"; box.textContent = msg; }
    pintarFreno(paso);
  }, true);

  function mejorar() {
    if (!/^#\/conciliacion/.test(location.hash) || esI()) return;
    columnaQuien();
    vigilarResultados();
    document.querySelectorAll("[data-rev]").forEach((b) => pintarFreno(b.dataset.rev));
  }
  let t = null;
  new MutationObserver(() => { clearTimeout(t); t = setTimeout(mejorar, 60); })
    .observe(document.body, { childList: true, subtree: true });
  window.addEventListener("hashchange", () => setTimeout(mejorar, 300));
})();

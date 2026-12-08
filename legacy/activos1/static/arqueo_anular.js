/* Activos I v1.67 · Anular un arqueo y volver a empezar (se carga después de arqueos.js).
   - En la sala del arqueo, el botón «Anular» abre una ventana: motivo, «devolver también el cierre de caja del cajero»
     y «volver a empezar con el mismo supervisor».
   - En el acta firmada (#/actas/<id>) el instructor tiene «↩ Anular y devolver». */
"use strict";
(function () {
  if (typeof RUTAS === "undefined") return;

  async function ventanaAnular(id, alTerminar) {
    let I;
    try { I = await api(`arqueos/${id}/anular_info`); } catch (e) { toast(e.message, true); return; }
    const t = I.turno || {};
    const cerrado = t.estado === "cerrado";
    const tipoTxt = I.tipo === "autocierre" ? "el cierre que hizo el cajero" : "este arqueo";
    modal(`<h2>↩ Anular ${tipoTxt}${I.acta ? " (" + esc(I.acta) + ")" : ""}</h2>
      <p class="sub">Todo vuelve atrás para empezar de nuevo. El arqueo anulado queda guardado en «Arqueos anulados».</p>
      <div class="campo"><label>Motivo</label><textarea id="anm" rows="2" placeholder="Ej.: el supervisor contó mal los billetes de 50.000"></textarea></div>
      ${cerrado ? `<label class="chk" style="display:flex;gap:8px;align-items:flex-start;margin:10px 0"><input type="checkbox" id="anc" ${I.otro_turno_abierto ? "" : "checked"} style="width:auto;flex:0 0 auto;margin-top:3px">
        <span><b>Devolver también el cierre de caja</b> (turno ${t.id}): el turno vuelve a quedar <b>abierto</b>, se borra el ajuste de faltante/sobrante${t.ajuste ? "" : " (este cierre no tenía ajuste)"} y la planilla de conteo. El cajero vuelve a contar y a cerrar.</span></label>
        ${I.otro_turno_abierto ? `<div class="aviso mal">El cajero ya abrió otro turno (N.° ${I.otro_turno_abierto}). Para devolver este cierre, primero cierre o elimine ese turno.</div>` : ""}`
        : `<div class="aviso">El turno ${t.id || ""} sigue abierto: la caja vuelve a operar apenas anule.</div>`}
      ${I.puede_reiniciar ? `<label class="chk" style="display:flex;gap:8px;align-items:flex-start;margin:10px 0"><input type="checkbox" id="anr" checked style="width:auto;flex:0 0 auto;margin-top:3px">
        <span><b>Volver a empezar con el mismo supervisor</b>: queda designado un arqueo nuevo, sin conteos, para iniciar otra vez.</span></label>` : ""}
      <div class="acciones"><button class="btn rojo" id="anok">Anular y devolver</button><button class="btn gris" id="ancan">Cancelar</button></div>`);
    $("#ancan").onclick = () => $("#modal").classList.add("oculto");
    $("#anok").onclick = () => intenta(async () => {
      const r = await api(`arqueos/${id}/anular`, { body: { motivo: $("#anm").value, devolver_cierre: $("#anc") ? $("#anc").checked : false, reiniciar: $("#anr") ? $("#anr").checked : false } });
      $("#modal").classList.add("oculto");
      toast("Arqueo anulado" + (r.hecho && r.hecho.length ? ": " + r.hecho.join("; ") : ""));
      if (alTerminar) alTerminar(r);
    });
  }
  window.ventanaAnularArqueo = ventanaAnular;

  // sala del arqueo: reemplaza el «Anular» con prompt por la ventana nueva
  window.addEventListener("click", (ev) => {
    const b = ev.target.closest && ev.target.closest("#aanu");
    if (!b) return;
    const m = location.hash.match(/^#\/arqueos\/a\/(\d+)/);
    if (!m) return;
    ev.stopImmediatePropagation(); ev.preventDefault();
    ventanaAnular(+m[1], (r) => { location.hash = r.nuevo ? "#/arqueos/a/" + r.nuevo : "#/arqueos"; });
  }, true);

  // acta firmada: botón «Anular y devolver»
  const actasOrig = RUTAS.actas;
  RUTAS.actas = async (p) => {
    await actasOrig(p);
    if (!p[0] || !esInstr()) return;
    const cont = document.querySelector(".entre .acciones");
    if (!cont || $("#aanu2")) return;
    const b = document.createElement("button");
    b.className = "btn gris"; b.id = "aanu2"; b.textContent = "↩ Anular y devolver";
    b.title = "Anula el acta, devuelve el cierre de caja del cajero y deja el arqueo listo para empezar de nuevo";
    cont.insertBefore(b, cont.querySelector("#abor"));
    b.onclick = () => ventanaAnular(+p[0], (r) => { location.hash = r.nuevo ? "#/arqueos/a/" + r.nuevo : "#/actas"; });
  };
})();

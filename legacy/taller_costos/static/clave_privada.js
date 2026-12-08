/* Etapa 2 (2026-12-01) · La clave se queda en el servidor.
   Solo en el navegador del INSTRUCTOR: calcula los resultados correctos de cada clave (exactos y con redondeo
   a 0 y 2 decimales, como rvRevisar / Costos.aceptado) y los guarda en el servidor. Con eso el servidor revisa
   a cada aprendiz sin mandarle la clave. Corre solo al abrir el taller y cada minuto mientras esté abierto. */
'use strict';
(function () {
  const fin = (x) => (typeof x === 'number' && isFinite(x) ? x : null);
  function resolver(p) {
    const mod = MODULOS[p.tipo];
    if (!mod || !mod.pasos) return [];
    const dk = rvPrep(p.data);
    const Rk = rvCalc(mod, dk);
    const R0 = Costos.conRedondeo(0, () => mod.calc(dk));
    const R2 = Costos.conRedondeo(2, () => mod.calc(dk));
    const pasos = [];
    mod.pasos.forEach((ps, i) => {
      if (!ps.claves) return;
      let ks = [];
      try { ks = ps.claves(dk, Rk) || []; } catch (e) { ks = []; }
      const items = ks.filter((c) => !c.grupo).map((c) => ({ key: c.key, label: c.label, kind: c.kind || 'money', v: fin(Rk[c.key]), v0: fin(R0[c.key]), v2: fin(R2[c.key]) }));
      if (items.length) pasos.push({ n: i + 1, titulo: ps.titulo, items });
    });
    return pasos;
  }
  window.clavePrivadaResolver = resolver;
  let ocupado = false, ultimo = 0;
  async function preparar(forzar) {
    if (ocupado || !S.user || S.user.role !== 'instructor') return;
    if (!forzar && Date.now() - ultimo < 60000) return;
    ocupado = true; ultimo = Date.now();
    try {
      for (let vuelta = 0; vuelta < 10; vuelta++) {
        const P = await api('GET', 'api/claves_res/pendientes');
        if (!P.pendientes || !P.pendientes.length) break;
        const lista = P.pendientes.map((p) => ({ cid: p.cid, ref: p.ref, tipo: p.tipo, hash: p.hash, pasos: resolver(p) }));
        await api('PUT', 'api/claves_res', { lista });
        if (P.total <= P.pendientes.length) break;
      }
    } catch (e) { /* sin red o sin sesión: se intenta después */ }
    ocupado = false;
  }
  window.clavePrivadaPreparar = preparar;
  // al guardar una clave nueva, prepararla enseguida
  const api0 = api;
  api = async function (method, url, ...rest) {
    const r = await api0(method, url, ...rest);
    if (method === 'PUT' && /\/claves$/.test(url)) setTimeout(() => preparar(true), 300);
    return r;
  };
  window.addEventListener('hashchange', () => preparar(false));
  setInterval(() => preparar(false), 60000);
  setTimeout(() => preparar(true), 1500);
}());

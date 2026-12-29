/* Subidas grandes (lib/server/subidas.ts). Vercel no acepta peticiones de más de 4,5 MB: si un fetch con FormData
   pasa de 3,5 MB, cada archivo grande se sube directo a Supabase Storage con un permiso firmado que da
   <taller>/api/subida, y al servidor le llega solo la referencia. En local (sin Supabase) todo sigue igual. */
(function () {
  if (window.__subidasKiper) return;
  window.__subidasKiper = true;
  var LIMITE = 3.5 * 1024 * 1024;
  var PEQUENO = 256 * 1024;
  var fetchOriginal = window.fetch.bind(window);

  function tamano(fd) {
    var total = 0;
    fd.forEach(function (v) { total += (typeof v === 'string') ? v.length : v.size; });
    return total;
  }
  function error(msg) {
    return new Response(JSON.stringify({ error: msg }), { status: 400, headers: { 'Content-Type': 'application/json' } });
  }

  window.fetch = async function (input, init) {
    if (!init || !(init.body instanceof FormData) || tamano(init.body) <= LIMITE) return fetchOriginal(input, init);
    var nuevo = new FormData();
    var entradas = [];
    init.body.forEach(function (v, k) { entradas.push([k, v]); });
    for (var i = 0; i < entradas.length; i++) {
      var k = entradas[i][0], v = entradas[i][1];
      if (typeof v === 'string' || v.size <= PEQUENO) {
        if (typeof v === 'string') nuevo.append(k, v); else nuevo.append(k, v, v.name);
        continue;
      }
      var p = await fetchOriginal('api/subida', {
        method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nombre: v.name, tam: v.size })
      });
      var d = await p.json().catch(function () { return {}; });
      if (!p.ok) return error(d.error || 'No se pudo preparar la subida de ' + v.name);
      if (!d.url) { nuevo.append(k, v, v.name); continue; } // sin Supabase: se manda como siempre
      var s = await fetchOriginal(d.url, { method: 'PUT', headers: { 'Content-Type': v.type || 'application/octet-stream', 'x-upsert': 'true' }, body: v });
      if (!s.ok) return error('No se pudo subir ' + v.name + '. Revise la conexión e inténtelo otra vez.');
      nuevo.append(k, '__subida__:' + JSON.stringify({ ref: d.ref, nombre: v.name, tipo: v.type || '' }));
    }
    return fetchOriginal(input, Object.assign({}, init, { body: nuevo }));
  };
})();

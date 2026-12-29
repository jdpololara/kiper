/* Etapa 2 (2026-12-01) · Contraseñas: se restablecen, no se consultan. Mismo archivo en los 3 talleres.
   1) Si la persona entró con una clave TEMPORAL (se la puso el instructor), le pide escoger una nueva antes de seguir.
   2) restablecerClave(): el instructor le da a un aprendiz una clave temporal; se muestra una sola vez. */
'use strict';
(function () {
  const css = document.createElement('style');
  css.textContent = `.cs-fondo{position:fixed;inset:0;background:rgba(10,20,30,.55);z-index:99999;display:grid;place-items:center;padding:16px}
.cs-caja{background:#fff;color:#14202b;border-radius:14px;max-width:420px;width:100%;padding:22px;box-shadow:0 12px 40px rgba(0,0,0,.3);font:16px/1.45 system-ui,sans-serif}
.cs-caja h2{margin:0 0 6px;font-size:1.3rem}.cs-caja p{margin:6px 0 12px;color:#44505c}
.cs-caja label{display:block;font-weight:600;margin:10px 0 4px}.cs-caja input{width:100%;box-sizing:border-box;font:16px system-ui;padding:9px 11px;border:1px solid #b9c4cc;border-radius:8px}
.cs-caja .cs-err{color:#b3261e;font-weight:600;min-height:1.2em;margin-top:8px}
.cs-caja button{margin-top:12px;background:#178a80;color:#fff;border:0;border-radius:9px;padding:11px 16px;font:600 16px system-ui;cursor:pointer;width:100%}
.cs-caja button.cs-sec{background:#eef2f4;color:#14202b}
.cs-clave{font:700 1.9rem ui-monospace,monospace;letter-spacing:3px;text-align:center;background:#eef7f5;border-radius:10px;padding:12px;margin:8px 0;user-select:all}`;
  document.head.appendChild(css);

  const fondo = (html) => { const f = document.createElement('div'); f.className = 'cs-fondo'; f.innerHTML = `<div class="cs-caja">${html}</div>`; document.body.appendChild(f); return f; };
  const enviar = async (url, metodo, cuerpo) => {
    const r = await fetch(url, { method: metodo, credentials: 'same-origin', headers: cuerpo ? { 'Content-Type': 'application/json' } : {}, body: cuerpo ? JSON.stringify(cuerpo) : undefined });
    let d = {}; try { d = await r.json(); } catch (e) { /* vacío */ }
    if (!r.ok) throw new Error(d.error || d.mensaje || 'Error ' + r.status);
    return d;
  };

  /* ---------------------------------------------------------- 1) clave temporal: escoger una nueva */
  let abierta = false, ultimo = 0;
  async function revisar() {
    if (abierta || Date.now() - ultimo < 8000) return;
    ultimo = Date.now();
    let d;
    try { d = await enviar('api/clave_temporal', 'GET'); } catch (e) { return; }
    if (!d.temporal || abierta) return;
    abierta = true;
    const f = fondo(`<h2>Escoja su contraseña</h2><p>Entró con una contraseña temporal que le dio el instructor. Escriba una nueva que solo usted conozca.</p>
      <label for="cs-n1">Contraseña nueva</label><input id="cs-n1" type="password" autocomplete="new-password">
      <label for="cs-n2">Repítala</label><input id="cs-n2" type="password" autocomplete="new-password">
      <div class="cs-err" id="cs-err"></div><button id="cs-ok">Guardar mi contraseña</button>`);
    const err = f.querySelector('#cs-err');
    f.querySelector('#cs-ok').onclick = async () => {
      const a = f.querySelector('#cs-n1').value, b = f.querySelector('#cs-n2').value;
      if (a.length < 4) { err.textContent = 'Debe tener 4 caracteres o más.'; return; }
      if (a !== b) { err.textContent = 'Las dos no son iguales.'; return; }
      try { await enviar('api/clave_temporal', 'POST', { nueva: a }); f.remove(); abierta = false; }
      catch (e) { err.textContent = e.message; }
    };
    setTimeout(() => f.querySelector('#cs-n1').focus(), 50);
  }
  window.addEventListener('hashchange', revisar);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) revisar(); });
  setTimeout(revisar, 1200);

  /* ---------------------------------------------------------- 2) restablecer la clave de otra persona */
  function temporal() {
    const n = new Uint32Array(1); (window.crypto || window.msCrypto).getRandomValues(n);
    return 'aula' + String(1000 + (n[0] % 9000));
  }
  /* url: dirección para ponerle clave (Costos: api/admin/usuarios/ID · Activos: api/usuarios/ID) */
  window.restablecerClave = function (url, nombre, alTerminar) {
    const f = fondo(`<h2>Restablecer contraseña</h2><p>${nombre ? '<b>' + String(nombre).replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';') + '</b> recibirá' : 'Recibirá'} una contraseña temporal. Al entrar con ella, el sistema le pedirá escoger una nueva. Su trabajo no se toca.</p>
      <div class="cs-err" id="cs-err"></div><button id="cs-si">Restablecer</button><button class="cs-sec" id="cs-no">Cancelar</button>`);
    f.querySelector('#cs-no').onclick = () => f.remove();
    f.querySelector('#cs-si').onclick = async () => {
      const t = temporal();
      try { await enviar(url, 'PUT', { password: t }); }
      catch (e) { f.querySelector('#cs-err').textContent = e.message; return; }
      f.querySelector('.cs-caja').innerHTML = `<h2>Contraseña temporal</h2><p>Désela al aprendiz. Solo se muestra esta vez; si se pierde, restablézcala de nuevo.</p>
        <div class="cs-clave">${t}</div><button id="cs-listo">Listo</button>`;
      f.querySelector('#cs-listo').onclick = () => { f.remove(); if (alTerminar) alTerminar(); };
    };
  };
}());

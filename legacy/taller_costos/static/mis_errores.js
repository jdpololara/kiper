/* Taller de Costos II · v12.11 «Mis errores».
   Aprendiz: menú «🔎 Mis errores» (#/miserrores[/eid]): cada cálculo que no coincide, con una pista de qué revisar y una
   casilla para corregirlo ahí mismo; se guarda al momento (o con «Guardar corrección» si el instructor puso límite).
   Instructor: «🔎 Errores por aprendiz» (#/errores) con todos los grupos, el límite de correcciones (todos / grupo /
   aprendiz), si el aprendiz ve el valor correcto, y la ficha de cada aprendiz (#/errores/uid[/eid]).
   Usa rvRevisar / refDe de revision.js y avChequeos de avance.js. */
'use strict';
(function () {
  const st = document.createElement('style');
  st.textContent = `
.me-res{display:flex;flex-wrap:wrap;gap:8px;margin:8px 0}.me-res span{border-radius:999px;padding:3px 11px;font-weight:700;font-size:.88rem}
.me-res .m{background:var(--mal-fondo,#fde4e1);color:var(--mal,#a3261a)}.me-res .v{background:#fff4d6;color:#7a5410}.me-res .b{background:var(--ok-fondo,#dff3ee);color:var(--ok,#0f6b5f)}
.me-ej{margin-bottom:14px}.me-ej h3{margin:0 0 4px}.me-paso{margin:12px 0 4px;font-weight:700}.me-paso .prim{font-size:.75rem;background:#c0392b;color:#fff;border-radius:999px;padding:1px 8px;margin-left:6px}
table.me td{vertical-align:top}table.me td.n{white-space:nowrap;text-align:right}table.me input{width:120px}
.me-pista{font-size:.86rem;color:#4a4f57;line-height:1.35;max-width:430px}.me-pista b{color:#a12a2a}
.me-ok{color:var(--ok,#0f6b5f);font-weight:700}.me-mal{color:var(--mal,#a3261a);font-weight:700}.me-vac{color:#7a6a2a}
.me-corr{color:var(--ok,#0f6b5f);font-size:.86rem}.me-lim{border:1px solid var(--borde,#dde);border-radius:10px;padding:8px 12px;margin:8px 0;background:#f7fbfa}
.me-lim input{width:70px}.me-aviso{border:2px solid #c0392b;background:#fff6f5;border-radius:10px;padding:10px 12px;margin:0 0 12px}
.me-barra{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-top:10px}
#nav .me-badge{margin-left:auto;background:#c0392b;color:#fff;border-radius:999px;font-size:.72rem;padding:1px 7px;font-weight:700}
table.me-lista td{vertical-align:middle}#me-otro{width:auto;max-width:320px}table.me-lista input{width:64px}

.me-cfg{display:flex;flex-wrap:wrap;gap:10px;align-items:center}.me-cfg label{display:inline-flex;gap:6px;align-items:center;margin:0;font-size:.88rem;white-space:nowrap}.me-cfg input{width:72px!important;min-width:0}.me-cfg select{width:auto!important}
details.me-vacios summary{cursor:pointer;color:#7a6a2a;font-weight:600;margin-top:8px}`;
  document.head.appendChild(st);

  const esInstr = () => S.user && S.user.role === 'instructor';
  const num = (v) => Costos.parseNum(v);
  const cerca = (a, b) => isFinite(a) && isFinite(b) && Math.abs(a - b) <= 0.51 + Math.abs(b) * 0.0002;
  const fmt = (v, kind) => (F[kind] || (kind === 'money' ? F.money : F.num))(v);
  const ORDEN = ['fabrica', 'mes1', 'mes2', 'estandar', 'abc'];

  /* ---------------------------------------------------------- análisis de un ejercicio */
  function analizar(ex, clave, man, vered) {
    // Etapa 2: si el servidor ya revisó con la clave (aprendiz), se usa ese resultado; la clave no llega aquí.
    if (vered && vered.pendiente) return null;
    const r = vered && vered.pasos ? JSON.parse(JSON.stringify(vered)) : rvRevisar(ex, clave, man);
    if (!r || !r.tot) return null;
    const vistos = new Set();
    r.pasos.forEach((p) => {
      p.items = p.items.filter((it) => { if (vistos.has(it.key)) return false; vistos.add(it.key); return true; });
    });
    const mal = [], vac = [];
    r.pasos.forEach((p) => p.items.forEach((it) => { it.paso = p; if (it.st === 'mal') mal.push(it); else if (it.st === 'vacio') vac.push(it); }));
    return { r, mal, vac };
  }
  function contarDe(D) {
    let m = 0, v = 0;
    D.ejercicios.forEach((e) => {
      if (!MODULOS[e.tipo]) return;
      const a = analizar(e, claveDe(D, e), ((D.respuestas[e.id] || {}).data) || {}, veredDe(D, e));
      if (a) { m += a.mal.length; v += a.vac.length; }
    });
    return { m, v };
  }

  const claveDe = (D, e) => (D.claves ? D.claves[refDe(e)] : null);
  const veredDe = (D, e) => (D.veredictos ? D.veredictos[e.id] : undefined);

  /* ---------------------------------------------------------- pistas */
  function formulasPaso(ex, paso) {
    const p = MODULOS[ex.tipo].pasos[paso.n - 1];
    const tmp = document.createElement('div');
    tmp.innerHTML = (p && p.intro) || '';
    return $$('.formula', tmp).map((x) => x.textContent.trim()).join(' · ');
  }
  function nomDep(d, i) { const p = (d.deptos || [])[i]; return (p && p.nombre ? String(p.nombre).trim() : 'Depto ' + (i + 1)); }
  function pista(ex, it, R, man, conNum) {
    const d = ex.data || {};
    const m = num(it.mio);
    const U = (v) => F.unid(v), M = (v) => F.money(v);
    const N = (txt) => (conNum ? txt : '');
    if (ex.tipo === 'procesos') {
      const mm = /^d(\d+)\.(\w+)$/.exec(it.key);
      if (mm) {
        const i = +mm[1], c = mm[2], k = (s) => R['d' + i + '.' + s];
        const ELEM = { mp: 'materia prima', mod: 'mano de obra', cif: 'CIF' };
        const pctTxt = (e) => { const p = R['d' + i + '.p' + e]; return isFinite(p) ? Math.round(p * 100) + ' %' : 'el % de avance'; };
        if (c === 'recibidas') return `Son las unidades <b>terminadas y transferidas por ${esc(nomDep(d, i - 1))}</b>.${N(` (${U(k('recibidas'))})`)}`;
        if (c === 'total') return `Total por distribuir = inventario inicial en proceso + unidades ${i ? 'recibidas' : 'iniciadas'}.`;
        if (c === 'terminadas') {
          if (cerca(m, k('total'))) return '<b>No restaste las unidades que quedaron en proceso al final.</b> Terminadas = total por distribuir − en proceso al final − perdidas.';
          return 'Terminadas y transferidas = total por distribuir − unidades en proceso al final − unidades perdidas.';
        }
        const eu = /^eu_(mp|mod|cif)$/.exec(c);
        if (eu) {
          const e = eu[1];
          if (cerca(m, k('terminadas'))) return `<b>Te faltó sumar el equivalente de las unidades en proceso.</b> Producción equivalente de ${ELEM[e]} = terminadas + (en proceso al final × ${pctTxt(e)}).`;
          if (cerca(m, k('terminadas') + k('if'))) return `<b>Sumaste las unidades en proceso completas.</b> Multiplícalas por su grado de avance en ${ELEM[e]} (${pctTxt(e)}).`;
          return `Producción equivalente de ${ELEM[e]} = terminadas + (en proceso al final × ${pctTxt(e)}). Revisa primero tus unidades terminadas (paso 2).`;
        }
        if (c === 'eu_ant') return 'El costo del departamento anterior va al 100 %: terminadas + todas las unidades en proceso al final.';
        const cu = /^cu_(mp|mod|cif)$/.exec(c);
        if (cu) {
          const e = cu[1], costo = k('c_' + e);
          if (isFinite(costo) && costo > 0) {
            if (cerca(m, costo / k('terminadas'))) return `<b>Dividiste el costo de ${ELEM[e]} entre las unidades terminadas.</b> Debes dividirlo entre la <b>producción equivalente</b> de ${ELEM[e]}${N(` (${U(k('eu_' + e))})`)}.`;
            if (cerca(m, costo / k('total'))) return `<b>Dividiste entre el total de unidades por distribuir.</b> Divide entre la producción equivalente de ${ELEM[e]}${N(` (${U(k('eu_' + e))})`)}.`;
            const suyo = num(man['d' + i + '.eu_' + e]);
            if (isFinite(suyo) && suyo > 0 && cerca(m, costo / suyo)) return `La división está bien hecha, pero <b>tu producción equivalente de ${ELEM[e]} (paso 3) está mal</b>: corrígela primero.`;
          }
          return `Costo unitario de ${ELEM[e]} = costo de ${ELEM[e]} del departamento${(d.general || {}).con_ii ? ' (inventario inicial + período)' : ''} ÷ producción equivalente de ${ELEM[e]}${N(`: ${M(costo)} ÷ ${U(k('eu_' + e))}`)}.`;
        }
        if (c === 'cu_ant') return `Costo recibido de ${esc(nomDep(d, i - 1))} ÷ producción equivalente del costo anterior (terminadas + en proceso, al 100 %).`;
        if (c === 'cu_total') {
          const partes = ['cu_ant', 'cu_mp', 'cu_mod', 'cu_cif'].filter((x) => i || x !== 'cu_ant').map((x) => num(man['d' + i + '.' + x]));
          if (partes.every(isFinite) && cerca(m, partes.reduce((s, x) => s + x, 0))) return 'La suma está bien hecha, pero <b>alguno de tus costos unitarios de este departamento está mal</b>: corrígelos primero.';
          return `Costo unitario acumulado = ${i ? 'costo unitario del departamento anterior + ' : ''}MP + MOD + CIF (los costos unitarios de este departamento).`;
        }
        if (c === 'transferido') {
          const cuT = k('cu_total'), q = m / cuT;
          const cand = [[k('eu_mp'), 'la producción equivalente de materia prima'], [k('eu_mod'), 'la producción equivalente de mano de obra'],
            [k('total'), 'el total de unidades por distribuir'], [num((d.estado || {}).vendidas), 'las unidades vendidas']];
          (d.deptos || []).forEach((x, j) => { if (j !== i) cand.push([R['d' + j + '.terminadas'], 'las terminadas de ' + esc(nomDep(d, j))]); });
          const hit = cand.find(([v]) => isFinite(v) && v > 0 && Math.abs(q - v) <= Math.max(1, v * 0.0005) && !cerca(v, k('terminadas')));
          if (hit) return `<b>Multiplicaste el costo unitario por ${hit[1]}</b>${N(` (${U(hit[0])})`)}. Debe ser por las <b>terminadas y transferidas de este departamento</b>${N(` (${U(k('terminadas'))})`)}.`;
          const suyo = num(man['d' + i + '.cu_total']);
          if (isFinite(suyo) && cerca(m, suyo * k('terminadas'))) return 'La multiplicación está bien, pero <b>tu costo unitario acumulado (paso 4) está mal</b>: corrígelo primero.';
          return `Costo transferido = unidades terminadas y transferidas × costo unitario acumulado${N(`: ${U(k('terminadas'))} × ${M(cuT)}`)}.`;
        }
        if (c === 'if_costo') {
          if (cerca(m, k('if') * k('cu_total'))) return '<b>Multiplicaste las unidades en proceso por el costo unitario total.</b> Se calcula elemento por elemento: en proceso × % de avance × costo unitario de MP, de MOD y de CIF' + (i ? ', más en proceso × costo unitario anterior (al 100 %).' : '.');
          return 'Inventario final en proceso = Σ (en proceso × % de avance × costo unitario de cada elemento)' + (i ? ' + en proceso × costo unitario del departamento anterior.' : '.') + ' También: costo total del departamento − costo transferido.';
        }
      }
      const E = {
        'e.mp_usada': 'Materia prima utilizada = inventario inicial de MP + compras − inventario final de MP. Si el grupo no tiene ese detalle, es la suma de la MP cargada a los departamentos.',
        'e.costo_prod': 'Costo de producción del período = materia prima utilizada + mano de obra + CIF de todos los departamentos.',
        'e.costo_terminados': 'Costo de los productos terminados = costo de producción + inventario inicial en proceso − inventario final en proceso. Es igual al costo transferido del último departamento.',
        'e.inv_fin_pt': 'Inventario final de terminados = unidades terminadas que no se vendieron × costo unitario (promedio).',
        'e.costo_ventas': 'Costo de los productos vendidos = inventario inicial de terminados + costo de los terminados − inventario final de terminados.',
        'e.utilidad_bruta': 'Utilidad bruta = ventas (unidades vendidas × precio) − costo de los productos vendidos.',
        'e.utilidad_op': 'Utilidad operacional = utilidad bruta − gastos de administración − gastos de ventas.',
      };
      if (E[it.key]) return E[it.key];
    }
    const f = formulasPaso(ex, it.paso);
    return f ? 'Revisa la fórmula: ' + esc(f) : 'Revisa este cálculo con los datos del grupo.';
  }

  /* ---------------------------------------------------------- página de un aprendiz */
  let ME = null;
  function paraUno(D, e) {
    const man = { ...(((D.respuestas[e.id] || {}).data) || {}) };
    return { e, clave: claveDe(D, e), ver: veredDe(D, e), man, orig: { ...man }, nuevos: {} };
  }
  async function pageErroresAprendiz(app, uid, eidFiltro) {
    rvEstilos();
    const D = await api('GET', 'api/miserrores' + (uid ? '?uid=' + uid : ''));
    const instr = esInstr();
    const ver = instr || D.config.ver_correcto;
    const exs = D.ejercicios.filter((e) => MODULOS[e.tipo] && MODULOS[e.tipo].pasos.some((p) => p.claves))
      .sort((a, b) => ((ORDEN.indexOf(refDe(a)) + 1) || 9) - ((ORDEN.indexOf(refDe(b)) + 1) || 9));
    ME = { D, uid, instr, ver, items: {} };
    exs.forEach((e) => { ME.items[e.id] = paraUno(D, e); });
    setTitulo(instr ? 'Errores de ' + D.aprendiz.nombre : 'Mis errores');
    const tot = contarDe(D);
    const lim = D.config.limite;
    const limTxt = lim === null ? 'Sin límite de correcciones.' : `Tiene <b>${lim}</b> corrección${lim === 1 ? '' : 'es'} por ejercicio (cada vez que oprime «Guardar corrección»). Lo que escribe por primera vez no gasta.`;
    let datosGrupo = '';
    if (instr && typeof avChequeos === 'function') {
      const ch = avChequeos({ ejercicios: D.ejercicios });
      if (ch.length) datosGrupo = `<div class="me-aviso"><b>⚠ Datos del Grupo Colaborativo por revisar</b> (si están mal, el aprendiz corrige contra datos malos):<ul class="av-datos">${ch.map((c) => `<li class="${c.grave ? 'grave' : ''}">${c.t}</li>`).join('')}</ul></div>`;
    }
    app.innerHTML = `
      <div class="card">
        <div class="row"><h2 style="margin:0">🔎 ${instr ? 'Errores de ' + esc(D.aprendiz.nombre) : 'Mis errores'}</h2><span class="spacer"></span>
          ${instr ? `<select id="me-otro">${(D.compas || []).map((a) => `<option value="${a.id}" ${a.id === D.aprendiz.id ? 'selected' : ''}>${esc(a.nombre)}</option>`).join('')}</select>
          <a class="btn mini" href="#/errores">← Todos los aprendices</a>` : ''}</div>
        <p class="muted" style="margin:4px 0">${esc(D.empresa.nombre)}${D.empresa.grupo ? ' · ' + esc(D.empresa.grupo) : ''}</p>
        <div class="me-res"><span class="m">✘ ${tot.m} por corregir</span><span class="v">○ ${tot.v} sin escribir</span></div>
        <div class="me-lim">${instr ? limitesAprendizHTML(D) : limTxt}</div>
        <p class="muted" style="margin:6px 0 0">${instr ? 'Aquí ve cada cálculo que no coincide, la pista que ve el aprendiz y el valor correcto. Puede escribir el valor por él o «Poner el correcto».'
          : `Escriba el valor corregido en la casilla. Le dice al momento si quedó ✔ o ✘. ${lim === null ? 'Se guarda solo.' : 'Cuando termine, oprima «Guardar corrección».'} Empiece por el primer paso con error: los demás dependen de él.`}</p>
      </div>
      ${datosGrupo}
      <div id="me-ejs"></div>`;
    if ($('#me-otro')) $('#me-otro').onchange = (ev) => { location.hash = '#/errores/' + ev.target.value; };
    if (instr) bindLimitesAprendiz(D);
    const cont = $('#me-ejs');
    const lista = eidFiltro ? exs.filter((e) => e.id === eidFiltro) : exs;
    if (!lista.length) cont.innerHTML = '<div class="card muted">No hay ejercicios con cálculos para revisar.</div>';
    lista.forEach((e) => { cont.insertAdjacentHTML('beforeend', `<div class="card me-ej" id="me-ej-${e.id}"></div>`); pintarEj(e.id); });
    if (eidFiltro && exs.length > 1) cont.insertAdjacentHTML('beforeend', `<p><a href="#/${instr ? 'errores/' + D.aprendiz.id : 'miserrores'}">Ver todos los ejercicios</a></p>`);
  }

  function filaItem(x, it, R, primero) {
    const ex = x.e, instr = ME.instr;
    const val = x.nuevos[it.key] !== undefined ? x.nuevos[it.key] : '';
    const p = pista(ex, it, R, x.man, ME.ver);
    const dep = /^d(\d+)\./.exec(it.key);
    const lbl = (dep && (ex.data.deptos || []).length > 1 ? `<small class="muted">${esc(nomDep(ex.data, +dep[1]))}</small><br>` : '') + it.label;
    return `<tr data-k="${esc(it.key)}"><td>${lbl}</td>
      <td class="n">${it.st === 'vacio' ? '<span class="me-vac">sin escribir</span>' : `<span class="me-mal">✘ ${esc(it.mio)}</span>`}</td>
      <td><input class="num corto" data-me="${esc(it.key)}" data-kind="${esc(it.kind)}" value="${esc(val)}" placeholder="${it.st === 'vacio' ? 'escribe' : 'corrige'}" inputmode="decimal"> <span class="me-st" data-st="${esc(it.key)}"></span></td>
      ${ME.ver ? `<td class="n"><b>${fmt(it.correcto, it.kind)}</b>${instr ? ` <button class="mini" data-pon="${esc(it.key)}" title="Poner el valor correcto">⤵</button>` : ''}</td>` : ''}
      <td class="me-pista">${it.st === 'vacio' ? 'Todavía no lo ha escrito.' : p}</td></tr>`;
  }
  function pintarEj(eid) {
    const x = ME.items[eid], ex = x.e, cont = $('#me-ej-' + eid);
    if (!cont) return;
    const a = analizar(ex, x.clave, x.orig, x.ver);
    if (!a && x.ver && x.ver.pendiente) { cont.innerHTML = `<h3>${esc(ex.titulo)}</h3><p class="muted">La revisión con la clave de este ejercicio se está preparando. Vuelva a mirar en unos minutos.</p>`; return; }
    if (!a) { cont.innerHTML = `<h3>${esc(ex.titulo)}</h3><p class="muted">Sin cálculos para revisar.</p>`; return; }
    const R = (() => { try { return MODULOS[ex.tipo].calc(rvPrep(x.clave ? x.clave.data : ex.data)); } catch (e) { return {}; } })();
    const us = ME.D.uso[eid] || { usadas: 0, extra: 0 };
    const lim = ME.D.config.limite;
    const quedan = lim === null ? null : Math.max(0, lim + us.extra - us.usadas);
    const pasosMal = a.r.pasos.filter((p) => p.items.some((i) => i.st === 'mal'));
    const primerMal = pasosMal.length ? pasosMal[0].n : 0;
    const nada = a.vac.length === a.r.tot;
    const cab = `<div class="row"><h3>${esc(ex.titulo)}</h3><span class="spacer"></span>${rvCelda(a.r)}
      <a class="btn mini" href="#/ejercicio/${ex.id}">Abrir el ejercicio</a></div>
      <p class="muted" style="margin:2px 0 6px">${a.mal.length ? `✘ ${a.mal.length} por corregir · ` : ''}${a.vac.length ? `○ ${a.vac.length} sin escribir · ` : ''}${lim === null ? `${us.usadas} correcciones hechas` : `correcciones: usó ${us.usadas} de ${lim + us.extra} · le quedan <b>${quedan}</b>`}</p>`;
    if (!a.mal.length && !a.vac.length) { cont.innerHTML = cab + '<p class="me-ok">✔ Todo bien en este ejercicio.</p>'; return; }
    const colC = ME.ver ? '<th class="n">Correcto</th>' : '';
    let html = cab;
    if (a.mal.length) {
      html += pasosMal.map((p) => `<div class="me-paso">Paso ${p.n}. ${esc(p.titulo)}${p.n === primerMal && pasosMal.length > 1 ? '<span class="prim">empiece por aquí</span>' : ''}</div>
        <div class="tabla-scroll"><table class="me"><thead><tr><th>Cálculo</th><th class="n">Escribió</th><th>Corrección</th>${colC}<th>Pista: qué revisar</th></tr></thead><tbody>
        ${p.items.filter((i) => i.st === 'mal').map((it) => filaItem(x, it, R)).join('')}</tbody></table></div>`).join('');
    }
    if (a.vac.length) {
      const pv = a.r.pasos.filter((p) => p.items.some((i) => i.st === 'vacio'));
      html += `<details class="me-vacios" ${a.mal.length || nada ? '' : 'open'}><summary>○ ${nada ? 'No ha empezado este ejercicio' : 'Le falta escribir'}: ${a.vac.length} cálculo${a.vac.length === 1 ? '' : 's'} (puede escribirlos aquí o en el paso)</summary>
        ${pv.map((p) => `<div class="me-paso">Paso ${p.n}. ${esc(p.titulo)}</div><div class="tabla-scroll"><table class="me"><tbody>${p.items.filter((i) => i.st === 'vacio').map((it) => filaItem(x, it, R)).join('')}</tbody></table></div>`).join('')}</details>`;
    }
    const sinLim = lim === null || ME.instr;
    html += `<div class="me-barra">${sinLim ? '' : `<button class="primario" data-guardar="${eid}">💾 Guardar corrección</button>`}
      ${ME.instr ? `<button class="primario" data-guardar="${eid}">💾 Guardar por el aprendiz</button><button class="mini" data-todos="${eid}">⤵ Poner el correcto en todas las ✘</button>
        ${lim !== null ? `<button class="mini" data-extra="${eid}">+1 corrección en este ejercicio</button><button class="mini" data-reini="${eid}">Reiniciar sus correcciones</button>` : ''}` : ''}
      <span class="muted" data-msg="${eid}">${!sinLim && quedan <= 0 ? '⚠ Ya usó todas sus correcciones de este ejercicio: solo puede escribir lo que tiene vacío. Para cambiar un valor, pídale al instructor otra oportunidad.' : (sinLim && !ME.instr ? 'Lo que escriba se guarda solo.' : '')}</span></div>`;
    cont.innerHTML = html;
    bindEj(eid, R, sinLim && !ME.instr);
  }
  function bindEj(eid, R, auto) {
    const x = ME.items[eid], cont = $('#me-ej-' + eid), ex = x.e;
    const dk = rvPrep(x.clave ? x.clave.data : ex.data);
    const enServidor = !!(x.ver && x.ver.pasos);
    const preguntar = () => {
      clearTimeout(x.tc);
      x.tc = setTimeout(async () => {
        const valores = { ...x.nuevos };
        if (!Object.keys(valores).length) return;
        try {
          const r = await api('POST', `api/miserrores/${eid}/comprobar`, { valores });
          Object.keys(valores).forEach((k) => {
            const s = cont.querySelector(`[data-st="${CSS.escape(k)}"]`);
            if (s && x.nuevos[k] === valores[k]) s.innerHTML = r.resultado && r.resultado[k] ? '<span class="me-ok">✔</span>' : '<span class="me-mal">✘</span>';
          });
        } catch (e) { /* sin red: se verá al guardar */ }
      }, 350);
    };
    const chk = (inp) => {
      const k = inp.dataset.me, v = inp.value.trim(), s = cont.querySelector(`[data-st="${CSS.escape(k)}"]`);
      if (!v) { s.innerHTML = ''; delete x.nuevos[k]; return; }
      x.nuevos[k] = v;
      if (enServidor) { s.innerHTML = '<span class="muted">…</span>'; preguntar(); return; }
      const ok = rvIgual(v, k, R, inp.dataset.kind || 'money', () => MODULOS[ex.tipo].calc(dk));
      s.innerHTML = ok ? '<span class="me-ok">✔</span>' : '<span class="me-mal">✘</span>';
    };
    $$('[data-me]', cont).forEach((inp) => {
      if (inp.value) chk(inp);
      inp.oninput = () => { chk(inp); if (auto) { clearTimeout(x.t); x.t = setTimeout(() => guardar(eid, true), 900); } };
    });
    $$('[data-pon]', cont).forEach((b) => { b.onclick = () => { const k = b.dataset.pon, inp = cont.querySelector(`[data-me="${CSS.escape(k)}"]`); inp.value = valorCorrecto(R[k]); chk(inp); }; });
    const bt = cont.querySelector('[data-todos]');
    if (bt) bt.onclick = () => { $$('[data-me]', cont).forEach((inp) => { if (cont.querySelector(`[data-pon="${CSS.escape(inp.dataset.me)}"]`) && inp.placeholder === 'corrige') { inp.value = valorCorrecto(R[inp.dataset.me]); chk(inp); } }); };
    $$('[data-guardar]', cont).forEach((b) => { b.onclick = () => guardar(eid, false); });
    const be = cont.querySelector('[data-extra]');
    if (be) be.onclick = async () => { await api('POST', 'api/instructor/correcciones/extra', { user_id: ME.D.aprendiz.id, exercise_id: eid, n: 1 }); toast('Le dio 1 corrección más.'); recargar(); };
    const br = cont.querySelector('[data-reini]');
    if (br) br.onclick = async () => { await api('POST', 'api/instructor/correcciones/extra', { user_id: ME.D.aprendiz.id, exercise_id: eid, reiniciar: true }); toast('Correcciones reiniciadas.'); recargar(); };
  }
  function valorCorrecto(v) {
    if (!isFinite(v)) return '';
    const r = Math.abs(v - Math.round(v)) < 0.005 ? Math.round(v) : Math.round(v * 100) / 100;
    return String(r).replace('.', ',');
  }
  async function guardar(eid, silencio) {
    const x = ME.items[eid];
    const cambios = { ...x.nuevos };
    if (!Object.keys(cambios).length) { if (!silencio) toast('No ha escrito ninguna corrección.'); return; }
    const man = { ...x.orig, ...cambios };
    const r0 = rvRevisar(x.e, null, man) || { ok: 0, tot: 0 };
    const etiquetas = {};
    Object.keys(cambios).forEach((k) => { const a = analizar(x.e, x.clave, x.orig, x.ver); const it = a && [...a.mal, ...a.vac].find((i) => i.key === k); if (it) etiquetas[k] = it.label.replace(/<[^>]+>/g, ''); });
    const msg = $(`[data-msg="${eid}"]`);
    try {
      const res = await api('PUT', 'api/miserrores/' + eid, { cambios, correctas: r0.ok, total: r0.tot, etiquetas, uid: ME.instr ? ME.D.aprendiz.id : undefined });
      x.orig = man; x.man = { ...man }; x.nuevos = {};
      if (res.veredicto !== undefined) { x.ver = res.veredicto; if (ME.D.veredictos) ME.D.veredictos[eid] = res.veredicto; }
      if (res.uso) ME.D.uso[eid] = res.uso;
      if (ME.D.respuestas[eid]) ME.D.respuestas[eid].data = man; else ME.D.respuestas[eid] = { data: man };
      if (silencio) {
        // guardado automático: no repinta mientras escribe, solo avisa
        if (msg) msg.textContent = 'Guardado ✓ ' + new Date().toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit' });
        clearTimeout(x.tr); x.tr = setTimeout(() => { if (!document.activeElement || !document.activeElement.dataset || !document.activeElement.dataset.me) pintarEj(eid); }, 2500);
      } else { toast('Corrección guardada ✓'); pintarEj(eid); }
      contarMenu(true);
    } catch (e) { if (msg) msg.textContent = '⚠ ' + e.message; toast(e.message, 4500); }
  }
  async function recargar() {
    const y = window.scrollY;
    const m = /^#\/(?:errores|miserrores)(?:\/(\d+))?(?:\/(\d+))?/.exec(location.hash);
    await pageErroresAprendiz($('#app'), ME.instr ? +m[1] : 0, ME.instr ? +m[2] || 0 : +m[1] || 0);
    window.scrollTo(0, y);
  }

  /* ---------------------------------------------------------- límites (instructor) */
  const limVal = (f) => (f && f.limite !== null && f.limite !== undefined ? (f.limite < 0 ? 'sin' : String(f.limite)) : '');
  const verSel = (id, f, heredar) => `<select id="${id}"><option value="">${heredar}</option><option value="0" ${f && f.ver_correcto === 0 ? 'selected' : ''}>No: solo la pista</option><option value="1" ${f && f.ver_correcto === 1 ? 'selected' : ''}>Sí: también el valor correcto</option></select>`;
  function limitesAprendizHTML(D) {
    const c = D.config;
    return `<b>Correcciones de este aprendiz:</b> ${c.limite === null ? 'sin límite' : c.limite + ' por ejercicio'} <span class="muted">(viene de: ${esc(c.origen)})</span>
      <div class="me-cfg" style="margin-top:6px">
        <label>Límite solo para él/ella <input id="me-lim-u" value="${esc(limVal(c.propio))}" placeholder="como el grupo"></label>
        <label>Grupo <input id="me-lim-g" value="${esc(limVal(c.grupo))}" placeholder="como todos"></label>
        <label>Ve el valor correcto ${verSel('me-ver-u', c.propio, 'Como el grupo')}</label>
        <button class="mini primario" id="me-lim-ok">Guardar límites</button>
        <span class="muted">Escriba un número (0, 1, 2…), «sin» para sin límite, o déjelo vacío para heredar.</span></div>`;
  }
  function bindLimitesAprendiz(D) {
    const b = $('#me-lim-ok');
    if (!b) return;
    b.onclick = async () => {
      try {
        await api('PUT', 'api/instructor/correcciones/config', { company_id: D.empresa.id, user_id: D.aprendiz.id, limite: $('#me-lim-u').value.trim(), ver_correcto: $('#me-ver-u').value });
        await api('PUT', 'api/instructor/correcciones/config', { company_id: D.empresa.id, user_id: 0, limite: $('#me-lim-g').value.trim() });
        toast('Límites guardados ✓'); recargar();
      } catch (e) { toast(e.message, 4500); }
    };
  }

  /* ---------------------------------------------------------- lista de todos (instructor) */
  async function pageErroresTodos(app) {
    rvEstilos();
    setTitulo('Errores por aprendiz');
    const [D, C] = await Promise.all([api('GET', 'api/revision'), api('GET', 'api/instructor/correcciones')]);
    const cfgG = {}; C.grupos.forEach((g) => { cfgG[g.id] = g; });
    const emps = D.empresas.filter((e) => e.aprendices.length);
    let totM = 0, totV = 0;
    const bloques = emps.map((emp) => {
      const resp = rvRespuestas(emp), g = cfgG[emp.id] || { config: {}, aprendices: [] };
      const filas = emp.aprendices.map((a) => {
        let m = 0, v = 0, pasoMal = '';
        emp.ejercicios.forEach((e) => {
          if (!MODULOS[e.tipo]) return;
          const an = analizar(e, emp.claves[refDe(e)], ((resp[e.id] || {})[a.id] || {}).data || {});
          if (!an) return;
          m += an.mal.length; v += an.vac.length;
          if (!pasoMal && an.mal.length) pasoMal = `${NOMBRE_REF[refDe(e)] || e.titulo} · paso ${an.mal[0].paso.n}`;
        });
        totM += m; totV += v;
        const ga = g.aprendices.find((x) => x.id === a.id) || { uso: { usadas: 0 }, propio: {}, limite: null };
        return `<tr><td><a href="#/errores/${a.id}"><b>${esc(a.nombre)}</b></a></td>
          <td class="n">${m ? `<span class="me-mal">✘ ${m}</span>` : '<span class="me-ok">0</span>'}</td><td class="n">${v ? `<span class="me-vac">${v}</span>` : '0'}</td>
          <td>${pasoMal ? esc(pasoMal) : '<span class="muted">—</span>'}</td>
          <td class="n">${ga.uso.usadas}${ga.limite !== null ? ` <small class="muted">límite ${ga.limite}/ejercicio</small>` : ''}</td>
          <td><input data-limu="${a.id}" data-cid="${emp.id}" value="${esc(limVal(ga.propio))}" placeholder="grupo"></td>
          <td><a class="btn mini primario" href="#/errores/${a.id}">🔎 Ver y corregir</a></td></tr>`;
      }).join('');
      return `<div class="card"><div class="row me-cfg"><h3 style="margin:0">${esc(emp.nombre)}</h3><span class="muted">${esc(emp.grupo || '')}</span><span class="spacer"></span>
          <label>Límite del grupo <input data-limg="${emp.id}" value="${esc(limVal(g.config))}" placeholder="todos"></label>
          <label>Ve el correcto ${verSel('ver-g-' + emp.id, g.config, 'Como todos')}</label></div>
        <div class="tabla-scroll"><table class="me-lista"><thead><tr><th>Aprendiz</th><th class="n">Por corregir</th><th class="n">Sin escribir</th><th>Primer error</th><th class="n">Correcciones usadas</th><th>Límite propio</th><th></th></tr></thead><tbody>${filas}</tbody></table></div></div>`;
    }).join('');
    const G = C.global_ || {};
    let P = { practicas: [] };
    try { P = await api('GET', 'api/instructor/practicas_cerradas'); } catch (e) { /* sin permiso o sin red */ }
    const pract = P.practicas.length ? `<div class="card"><h3 style="margin:0 0 4px">🔒 Prácticas abiertas y cerradas</h3>
        <p class="muted" style="margin:0 0 6px">Cierre un ejercicio cuando ya lo terminaron: sus errores dejan de salir aquí, en «Mis errores», en la Revisión con clave y en el Avance, en todos los Grupos Colaborativos. Nada se borra: al abrirlo vuelve a aparecer.</p>
        <div class="tabla-scroll"><table class="me-lista"><tbody>${P.practicas.map((p, i) => `<tr><td>${esc(p.titulo)} <small class="muted">(${p.grupos} grupo${p.grupos === 1 ? '' : 's'})</small></td>
          <td>${p.cerrada ? '<b>🔒 Cerrada</b>' : '<span class="me-ok">🔓 Abierta</span>'}</td>
          <td><button class="btn mini ${p.cerrada ? 'primario' : ''}" data-pcerr="${i}">${p.cerrada ? 'Abrir' : 'Cerrar'}</button></td></tr>`).join('')}</tbody></table></div></div>` : '';
    app.innerHTML = `<div class="card"><h2 style="margin:0 0 6px">🔎 Errores por aprendiz</h2>
        <div class="me-res"><span class="m">✘ ${totM} cálculos por corregir</span><span class="v">○ ${totV} sin escribir</span></div>
        <div class="me-lim"><b>Límite de correcciones</b> (por ejercicio; cada «Guardar corrección» del aprendiz gasta una; lo que escribe por primera vez no gasta).
          <div class="me-cfg" style="margin-top:6px"><label>Para todos los grupos <input id="lim-all" value="${esc(limVal(G))}" placeholder="3"></label>
          <label>Ven el valor correcto ${verSel('ver-all', G, 'No (por defecto)')}</label>
          <button class="primario" id="lim-guardar">💾 Guardar límites</button></div>
          <p class="muted" style="margin:6px 0 0">Número = correcciones por ejercicio · «sin» = sin límite · vacío = hereda (aprendiz ← grupo ← todos ← 3). Con límite, el aprendiz no puede cambiar en el paso un valor que escribió hace más de ${C.gracia_min} minutos: lo cambia desde «Mis errores».</p></div></div>
      ${pract}${bloques || '<div class="card muted">No hay aprendices.</div>'}`;
    $$('[data-pcerr]').forEach((b) => b.onclick = async () => {
      const p = P.practicas[+b.dataset.pcerr];
      try { await api('PUT', 'api/instructor/practicas_cerradas', { titulo: p.titulo, cerrada: !p.cerrada }); toast(p.cerrada ? 'Práctica abierta' : 'Práctica cerrada: sus errores ya no salen ✓'); pageErroresTodos(app); } catch (e) { toast(e.message, 4500); }
    });
    $('#lim-guardar').onclick = async () => {
      try {
        await api('PUT', 'api/instructor/correcciones/config', { company_id: 0, user_id: 0, limite: $('#lim-all').value.trim(), ver_correcto: $('#ver-all').value });
        for (const inp of $$('[data-limg]')) await api('PUT', 'api/instructor/correcciones/config', { company_id: +inp.dataset.limg, user_id: 0, limite: inp.value.trim(), ver_correcto: $('#ver-g-' + inp.dataset.limg).value });
        for (const inp of $$('[data-limu]')) await api('PUT', 'api/instructor/correcciones/config', { company_id: +inp.dataset.cid, user_id: +inp.dataset.limu, limite: inp.value.trim() });
        toast('Límites guardados ✓'); pageErroresTodos(app);
      } catch (e) { toast(e.message, 4500); }
    };
  }

  /* ---------------------------------------------------------- menú, rutas y botones en otras páginas */
  S.me = S.me || { n: 0, t: 0 };
  async function contarMenu(forzar) {
    if (!S.user || esInstr()) return;
    if (!forzar && Date.now() - S.me.t < 20000) return;
    S.me.t = Date.now();
    try { const D = await api('GET', 'api/miserrores'); const n = contarDe(D).m; if (n !== S.me.n) { S.me.n = n; pintarMenu(); } } catch (e) { /* sin grupo o sin red */ }
  }
  function pintarMenu() {
    const nav = $('#nav');
    if (!nav || !S.user) return;
    $$('.me-nav', nav).forEach((x) => x.remove());
    const h = location.hash.replace(/^#/, '') || '/';
    const act = /^\/(miserrores|errores)/.test(h);
    const html = esInstr()
      ? `<a href="#/errores" class="me-nav ${act ? 'activo' : ''}">${ico('panel')}<span>🔎 Errores por aprendiz</span></a>`
      : `<a href="#/miserrores" class="me-nav ${act ? 'activo' : ''}">${ico('panel')}<span>🔎 Mis errores</span>${S.me.n ? `<span class="me-badge">${S.me.n}</span>` : ''}</a>`;
    const ref = esInstr() ? nav.querySelector('a[href="#/avance"]') : nav.querySelector('a[href="#/"]');
    if (ref) ref.insertAdjacentHTML('afterend', html); else nav.insertAdjacentHTML('afterbegin', html);
    if (act) $$('#nav a.activo:not(.me-nav)').forEach((x) => x.classList.remove('activo'));
  }
  const rn0 = renderNav;
  renderNav = function () { rn0(); if (S.user) { pintarMenu(); contarMenu(); } };

  const pi0 = pageInicio;
  pageInicio = async function (app) {
    const m = /^#\/(miserrores|errores)(?:\/(\d+))?(?:\/(\d+))?/.exec(location.hash);
    if (m && S.user) {
      if (m[1] === 'errores' && esInstr()) return m[2] ? pageErroresAprendiz(app, +m[2], +m[3] || 0) : pageErroresTodos(app);
      if (m[1] === 'miserrores' && !esInstr()) return pageErroresAprendiz(app, 0, +m[2] || 0);
    }
    return pi0(app);
  };

  // aviso en el inicio del aprendiz
  const ta0 = tableroAprendiz;
  tableroAprendiz = async function (app) {
    await ta0(app);
    await contarMenu(true);
    if (S.me.n && !$('#me-aviso-ini')) app.insertAdjacentHTML('afterbegin', `<div class="me-aviso" id="me-aviso-ini"><div class="row"><span>🔎 Tiene <b>${S.me.n} cálculo${S.me.n === 1 ? '' : 's'}</b> que no coincide${S.me.n === 1 ? '' : 'n'}. Mire la pista y corríjalo${S.me.n === 1 ? '' : 's'}.</span><span class="spacer"></span><a class="btn mini primario" href="#/miserrores">Ver mis errores</a></div></div>`);
  };

  // botón dentro del ejercicio (aprendiz)
  const pe0 = pageEjercicio;
  pageEjercicio = async function (app, id) {
    await pe0(app, id);
    if (S.user && !esInstr() && EX && EX.id === id && !$('#me-btn-ej')) {
      app.insertAdjacentHTML('afterbegin', `<div class="row" id="me-btn-ej" style="justify-content:flex-end;margin-bottom:6px"><a class="btn mini" href="#/miserrores/${id}">🔎 Mis errores en este ejercicio</a></div>`);
    }
  };

  // en el paso (v12.16): lo que el aprendiz escribe se guarda tal cual. Los guardados van en fila (uno detrás de otro)
  // para que una respuesta vieja nunca llegue después de una nueva. Si el instructor puso límite de correcciones,
  // las casillas con candado se ven bloqueadas ANTES de escribir (ya no se deja escribir y luego se devuelve el valor).
  guardarRespuestas = async function (silencio) {
    const ex = EX;
    if (!ex || !ex.editable) return;
    clearTimeout(ex.tr);
    if (ex.respSaving) { ex.respDirty = true; ex.respOtra = true; return ex.respSaving; }
    ex.respDirty = false;
    const envio = { ...ex.manual };
    const [ok, tot] = conteoClaves(envio, ex.mod.calc(ex.data));
    ex.respSaving = (async () => {
      try {
        const r = await api('PUT', `api/ejercicios/${ex.id}/respuestas`, { data: envio, correctas: ok, total: tot });
        ex.avance = r.avance;
        if (r.bloqueadas) {
          Object.entries(r.bloqueadas).forEach(([k, v]) => { (ex.candados = ex.candados || new Set()).add(k); if (ex.manual[k] === envio[k]) ex.manual[k] = v; });
          if (EX === ex) { pintarCandados(true); refrescar(); }
          toast(`Ese valor ya lo había escrito antes y su instructor puso límite de correcciones: cámbielo en «🔎 Mis errores»${r.quedan !== null && r.quedan !== undefined ? ` (le quedan ${r.quedan})` : ''}.`, 7000);
        }
        if (EX === ex) {
          pintarAvance();
          if (!silencio) $('#estado').textContent = 'Tus cálculos se guardaron ✓ ' + new Date().toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit' });
        }
      } catch (e) {
        ex.respDirty = true;
        if (EX === ex && !silencio) $('#estado').textContent = '⚠ No se pudieron guardar tus cálculos: ' + e.message + ' (se vuelve a intentar)';
        clearTimeout(ex.tr); ex.tr = setTimeout(() => guardarRespuestas(), 5000);
      }
    })();
    try { await ex.respSaving; } finally {
      ex.respSaving = null;
      if (ex.respOtra) { ex.respOtra = false; if (ex.respDirty) await guardarRespuestas(silencio); }
    }
  };

  function pintarCandados(conValor) {
    if (!EX || !EX.candados || !EX.candados.size) return;
    $$('#paso [data-manual]').forEach((el) => {
      const k = el.dataset.manual;
      if (!EX.candados.has(k)) return;
      if (conValor) el.value = EX.manual[k] || '';
      if (el.readOnly) return;
      el.readOnly = true; el.classList.add('me-candado');
      el.title = 'Ya lo había escrito. Para cambiarlo use «🔎 Mis errores» (su instructor puso límite de correcciones).';
      el.insertAdjacentHTML('afterend', ` <a class="mini" href="#/miserrores/${EX.id}" title="${esc(el.title)}">🔒 corregir</a>`);
    });
  }
  async function cargarCandados(ex) {
    try {
      const r = await api('GET', `api/ejercicios/${ex.id}/candados`);
      ex.candados = new Set(r.keys || []);
      if (EX === ex) pintarCandados();
    } catch (e) { /* sin candados */ }
  }
  const rp0 = renderPaso;
  renderPaso = function () { rp0(); pintarCandados(); };
  const pe1 = pageEjercicio;
  pageEjercicio = async function (app, id) {
    await pe1(app, id);
    if (S.user && !esInstr() && EX && EX.id === id && EX.editable) cargarCandados(EX);
  };

  // botón 🔎 junto a cada aprendiz en «Avance de aprendices» y en «Revisión con clave»
  function botonesEnLinks(app) {
    $$('a[href^="#/revision/"]', app).forEach((a) => {
      const m = /^#\/revision\/(\d+)\/(\d+)$/.exec(a.getAttribute('href'));
      if (!m || !a.querySelector('b') || a.nextElementSibling && a.nextElementSibling.classList.contains('me-lnk')) return;
      a.insertAdjacentHTML('afterend', ` <a class="btn mini me-lnk" href="#/errores/${m[2]}" title="Errores y correcciones de este aprendiz">🔎 Errores</a>`);
    });
  }
  if (typeof pageAvance === 'function') {
    const pa0 = pageAvance;
    pageAvance = async function (app) {
      await pa0(app); botonesEnLinks(app);
      const mo = new MutationObserver(() => botonesEnLinks(app));
      mo.observe(app, { childList: true, subtree: true });
      window.addEventListener('hashchange', () => mo.disconnect(), { once: true });
    };
  }
  if (typeof pageRevision === 'function') {
    const pr0 = pageRevision;
    pageRevision = async function (app, cid, uid) {
      await pr0(app, cid, uid);
      if (uid && !$('#me-rev-btn')) app.insertAdjacentHTML('afterbegin', `<div class="row" id="me-rev-btn" style="justify-content:flex-end;margin-bottom:6px"><a class="btn mini primario" href="#/errores/${uid}">🔎 Ver sus errores con pistas y corregir</a></div>`);
      else botonesEnLinks(app);
    };
  }
  if (S.user) renderNav();
}());

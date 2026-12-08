/* v12.2 · Avance de aprendices (solo instructor).
   Un solo tablero con cada aprendiz: cómo va en cada ejercicio del curso, paso por paso, y qué le falta.
   Además revisa los DATOS de cada Grupo Colaborativo (unidades en proceso en cero, costos en cero, grados de avance vacíos…).
   Usa rvRevisar/refDe de revision.js. */
'use strict';

const AV_ETAPAS = [
  { ref: 'fabrica', nom: 'Mi Fábrica' },
  { ref: 'mes1', nom: 'Procesos mes 1' },
  { ref: 'mes2', nom: 'Procesos mes 2' },
  { ref: 'estandar', nom: 'Costo estándar' },
  { ref: 'abc', nom: 'ABC del servicio' },
];
function avLeer(k, def) { try { return localStorage.getItem('av.' + k) || def; } catch (e) { return def; } }
function avGuardar(k, v) { try { localStorage.setItem('av.' + k, v); } catch (e) { /* sin almacenamiento */ } }

function avEstilos() {
  if ($('#av-css')) return;
  const st = document.createElement('style');
  st.id = 'av-css';
  st.textContent = `.av-pasos{display:flex;gap:3px;justify-content:center;margin-top:3px}.av-pasos i{width:11px;height:11px;border-radius:3px;background:var(--borde);display:inline-block}
  .av-pasos i.ok{background:var(--ok)}.av-pasos i.medio{background:#e3a008}.av-pasos i.mal{background:var(--mal)}
  .av-gris{color:var(--tinta-3);font-size:.8rem}.av-falta{margin:0;padding-left:16px;font-size:.84rem}.av-falta li{margin:1px 0}
  .av-datos{margin:6px 0 0;padding-left:18px;font-size:.86rem}.av-datos li{margin:2px 0}.av-datos li.grave{color:var(--mal)}
  .av-ok{color:var(--ok);font-weight:600}.av-hoy{display:inline-block;font-size:.72rem;padding:0 6px;border-radius:999px;background:var(--ok-fondo);color:var(--ok);margin-left:4px}
  table.av td{vertical-align:top}table.av td.n{text-align:center}table.av th.n{text-align:center}
  .av-filtros{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:8px 0}`;
  document.head.appendChild(st);
}

/* ------------------------------------------------------------ revisión de los datos del grupo */
function avNum(v) { return Costos.n(v); }
function avChequeos(emp) {
  const out = [];
  const fab = emp.ejercicios.find((e) => e.tipo === 'fabrica');
  let RF = null;
  if (fab) {
    try { RF = Costos.calc.fabrica(fab.data || {}); } catch (e) { RF = null; }
    if (RF && RF['q.negativo']) out.push({ grave: 1, t: 'Mi Fábrica: quedaron en proceso más unidades de las que se iniciaron (Avance 3).' });
    if (RF && !(RF['q.d1.iniciadas'] > 0)) out.push({ grave: 1, t: 'Mi Fábrica: falta la producción del mes (unidades iniciadas).' });
    if (RF && RF['q.d1.iniciadas'] > 0 && !(RF['q.en_proceso'] > 0)) out.push({ grave: 1, t: 'Mi Fábrica (Avance 3): las unidades en proceso al final de los dos departamentos están en cero.' });
    if (RF && !(RF['f.mp'] > 0)) out.push({ grave: 1, t: 'Mi Fábrica: la materia prima del mes está en cero.' });
  } else {
    out.push({ grave: 1, t: 'El grupo todavía no ha creado «Mi Fábrica».' });
  }
  const valido = RF && !RF['q.negativo'] && RF['q.d1.iniciadas'] > 0;
  emp.ejercicios.filter((e) => e.tipo === 'procesos' && e.curso_ref === 'mes1').forEach((e) => {
    const d = e.data || {}, deps = d.deptos || [];
    const pre = deps.length > 1 ? (i) => `Procesos mes 1 · ${esc(deps[i].nombre || 'Depto ' + (i + 1))}: ` : () => 'Procesos mes 1: ';
    let rec = 0;
    deps.forEach((p, i) => {
      const k = 'd' + (i + 1);
      const disp = i === 0 ? avNum(p.iniciadas) : rec;
      if (i === 0 && !(disp > 0)) out.push({ grave: 1, t: pre(i) + 'faltan las unidades iniciadas' + (valido ? ` (Mi Fábrica: ${F.unid(RF['q.d1.iniciadas'])}).` : '.') });
      else if (i === 0 && valido && Math.abs(disp - RF['q.d1.iniciadas']) > 0.5) out.push({ t: pre(i) + `unidades iniciadas ${F.unid(disp)}, pero Mi Fábrica dice ${F.unid(RF['q.d1.iniciadas'])}.` });
      const IF = avNum(p.if_unid), esperado = valido ? RF[`q.${k}.if`] : undefined;
      if (!(IF > 0)) {
        out.push({ grave: 1, t: pre(i) + 'las unidades en proceso al final están en cero' + (esperado > 0 ? ` (Mi Fábrica: ${F.unid(esperado)}). Sin ellas no hay unidades equivalentes que calcular.` : '. Sin ellas no hay unidades equivalentes que calcular.') });
      } else {
        if (esperado !== undefined && Math.abs(IF - esperado) > 0.5) out.push({ t: pre(i) + `en proceso al final ${F.unid(IF)}, pero Mi Fábrica dice ${F.unid(esperado)}.` });
        if (disp > 0 && IF + avNum(p.perdidas) >= disp) out.push({ grave: 1, t: pre(i) + `quedaron en proceso ${F.unid(IF)} de ${F.unid(disp)} unidades: no termina ninguna.` });
        const faltan = [['if_pct_mp', 'MP'], ['if_pct_mod', 'MOD'], ['if_pct_cif', 'CIF']].filter(([c]) => vacio(p[c])).map((x) => x[1]);
        const fuera = [['if_pct_mp', 'MP'], ['if_pct_mod', 'MOD'], ['if_pct_cif', 'CIF']].filter(([c]) => !vacio(p[c]) && (avNum(p[c]) < 0 || avNum(p[c]) > 100)).map((x) => x[1]);
        if (faltan.length && !(faltan.length === 1 && faltan[0] === 'CIF' && !vacio(p.if_pct_mod))) out.push({ grave: 1, t: pre(i) + `falta el grado de avance de ${faltan.join(', ')} (el sistema lo toma como ${faltan.includes('MP') ? '100 %' : '0 %'}).` });
        if (fuera.length) out.push({ grave: 1, t: pre(i) + `el grado de avance de ${fuera.join(', ')} debe estar entre 0 y 100 %.` });
        if (!vacio(p.if_pct_mod) && avNum(p.if_pct_mod) === 0) out.push({ t: pre(i) + 'el grado de avance de MOD está en 0 %: las unidades en proceso no tendrían nada de mano de obra.' });
      }
      [['mp', 'materia prima'], ['mod', 'mano de obra'], ['cif', 'CIF']].forEach(([c, nom]) => {
        const v = avNum(p[c]), esp = valido ? RF[`${k}.${c}`] : undefined;
        if (esp !== undefined && isFinite(esp)) {
          if (Math.abs(v - esp) > 1) out.push({ grave: !(v > 0) ? 1 : 0, t: pre(i) + `${nom} ${v > 0 ? F.money(v) : 'en cero'}, pero Mi Fábrica (Avance 2) dice ${F.money(esp)}.` });
        } else if (!(v > 0) && !(c === 'mp' && i > 0)) out.push({ grave: 1, t: pre(i) + `${nom} en cero.` });
      });
      rec = Math.max(0, disp - IF - avNum(p.perdidas));
    });
    if (!(avNum((d.estado || {}).precio) > 0)) out.push({ t: 'Procesos mes 1: falta el precio de venta (lo necesita el estado de costos).' });
  });
  return out;
}

/* ------------------------------------------------------------ avance de un aprendiz */
function avAprendiz(emp, a, resp, hasta) {
  const celdas = [], falta = [];
  let ult = '', alDia = true;
  emp.ejercicios.forEach((e) => { const rr = (resp[e.id] || {})[a.id]; if (rr && rr.updated_at > ult) ult = rr.updated_at; });
  AV_ETAPAS.forEach((et, idx) => {
    const cuenta = idx <= hasta;
    const e = emp.ejercicios.find((x) => refDe(x) === et.ref && MODULOS[x.tipo]);
    if (!e) {
      celdas.push(`<td class="n"><span class="av-gris">${cuenta ? 'el grupo no lo ha creado' : '—'}</span></td>`);
      if (cuenta) { alDia = false; falta.push(`<b>${et.nom}</b>: el Grupo Colaborativo no lo ha creado.`); }
      return;
    }
    const rr = (resp[e.id] || {})[a.id];
    const r = rvRevisar(e, emp.claves[refDe(e)], (rr || {}).data);
    if (!r || !r.tot) { celdas.push('<td class="n"><span class="av-gris">sin cálculos</span></td>'); return; }
    const pasos = r.pasos.map((p) => {
      const mal = p.items.filter((x) => x.st === 'mal').length, vac = p.items.filter((x) => x.st === 'vacio').length;
      const cls = p.ok === p.tot ? 'ok' : (mal ? 'mal' : (p.ok ? 'medio' : ''));
      return { p, mal, vac, cls };
    });
    const nada = r.vacios === r.tot;
    celdas.push(`<td class="n"><a href="#/revision/${emp.id}/${a.id}" title="Ver cálculo por cálculo">${nada ? '<span class="av-gris">sin empezar</span>' : rvCelda(r)}</a>
      <div class="av-pasos">${pasos.map((x) => `<i class="${x.cls}" title="Paso ${x.p.n}. ${esc(x.p.titulo)}: ${x.p.ok} de ${x.p.tot} bien${x.mal ? ', ' + x.mal + ' mal' : ''}${x.vac ? ', ' + x.vac + ' sin hacer' : ''}"></i>`).join('')}</div></td>`);
    if (!cuenta || r.ok === r.tot) return;
    alDia = false;
    if (nada) { falta.push(`<b>${et.nom}</b>: no ha empezado (${r.tot} cálculos).`); return; }
    const pend = pasos.filter((x) => x.p.ok < x.p.tot);
    pend.slice(0, 3).forEach((x) => {
      const det = [x.mal ? `<span class="rv-st mal">${x.mal} mal</span>` : '', x.vac ? `${x.vac} sin hacer` : ''].filter(Boolean).join(', ');
      falta.push(`<b>${et.nom}</b> · Paso ${x.p.n} ${esc(x.p.titulo)}: ${det}`);
    });
    if (pend.length > 3) falta.push(`<b>${et.nom}</b>: y ${pend.length - 3} paso(s) más.`);
  });
  return { celdas, falta, ult, alDia };
}

/* ------------------------------------------------------------ página */
async function pageAvance(app) {
  rvEstilos(); avEstilos();
  const D = await api('GET', 'api/revision');
  const hasta = Math.max(0, Math.min(AV_ETAPAS.length - 1, +avLeer('hasta', '1')));
  const soloFalta = avLeer('solo', '0') === '1';
  const filtro = avLeer('q', '');
  const auto = avLeer('auto', '1') === '1';
  const hoy = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Bogota' });
  const esHoy = (iso) => iso && new Date(iso).toLocaleDateString('en-CA', { timeZone: 'America/Bogota' }) === hoy;
  const emps = D.empresas.filter((e) => e.aprendices.length);
  let nAp = 0, nDia = 0, nHoy = 0, nGruposMal = 0, nSin = 0;
  const q = rvSinTildes(filtro);
  const bloques = emps.map((emp) => {
    const resp = rvRespuestas(emp);
    const chq = avChequeos(emp);
    if (chq.some((c) => c.grave)) nGruposMal++;
    const filas = emp.aprendices.map((a) => {
      const x = avAprendiz(emp, a, resp, hasta);
      nAp++; if (x.alDia) nDia++; if (esHoy(x.ult)) nHoy++; if (!x.ult) nSin++;
      if (soloFalta && x.alDia) return '';
      if (q && !rvSinTildes(a.nombre + ' ' + emp.nombre + ' ' + (emp.grupo || '')).includes(q)) return '';
      return `<tr><td><a href="#/revision/${emp.id}/${a.id}"><b>${esc(a.nombre)}</b></a>${esHoy(x.ult) ? '<span class="av-hoy">trabajó hoy</span>' : ''}
          <br><small class="muted">${x.ult ? 'Último cálculo: ' + F.fecha(x.ult) : 'No ha escrito cálculos'}</small>
          <br><button class="mini no-imprimir" data-como="${a.id}" title="Entrar a su cuenta para corregir">✏️ Corregir</button></td>
        ${x.celdas.join('')}
        <td>${x.alDia ? '<span class="av-ok">✔ Al día</span>' : `<ul class="av-falta">${x.falta.slice(0, 5).map((f) => `<li>${f}</li>`).join('')}${x.falta.length > 5 ? `<li class="muted">y ${x.falta.length - 5} más…</li>` : ''}</ul>`}</td></tr>`;
    }).join('');
    if (!filas && (soloFalta || q)) return '';
    return `<div class="card"><div class="row"><h3 style="margin:0">${esc(emp.nombre)}</h3>${emp.grupo ? `<span class="chip verde">${esc(emp.grupo)}</span>` : ''}<span class="spacer"></span>
        <a class="btn mini no-imprimir" href="#/empresa/${emp.id}">Abrir la empresa</a></div>
      ${chq.length ? `<details class="aviso" ${chq.some((c) => c.grave) ? 'open' : ''} style="margin-top:8px"><summary><b>Datos del Grupo Colaborativo:</b> ${chq.length} cosa(s) por revisar</summary>
        <ul class="av-datos">${chq.map((c) => `<li class="${c.grave ? 'grave' : ''}">${c.grave ? '✘ ' : '⚠ '}${c.t}</li>`).join('')}</ul></details>`
        : '<div class="info" style="margin-top:8px">✔ Los datos del Grupo Colaborativo están completos y cuadran con Mi Fábrica.</div>'}
      <div class="tabla-scroll" style="margin-top:8px"><table class="av"><thead><tr><th>Aprendiz</th>${AV_ETAPAS.map((et, i) => `<th class="n" style="${i > hasta ? 'opacity:.55' : ''}">${et.nom}</th>`).join('')}<th>Qué le falta</th></tr></thead>
      <tbody>${filas || `<tr><td colspan="${AV_ETAPAS.length + 2}" class="muted">Nadie coincide con el filtro.</td></tr>`}</tbody></table></div></div>`;
  }).join('');
  app.innerHTML = `<div class="row"><h1 style="margin:0">Avance de aprendices</h1><span class="spacer"></span>
      <button class="mini no-imprimir" id="av-recargar">↻ Actualizar</button><button class="mini no-imprimir" onclick="window.print()">🖨 Imprimir</button></div>
    <p class="muted">Cómo va cada aprendiz en cada ejercicio y qué le falta. Los cuadritos son los pasos del ejercicio: <b style="color:var(--ok)">verde</b> lo logró, <b style="color:#e3a008">amarillo</b> va a medias, <b style="color:var(--mal)">rojo</b> tiene cálculos mal, gris sin hacer. Haga clic en un nombre o en una casilla para ver cálculo por cálculo. Arriba de cada empresa se revisan los <b>datos del Grupo Colaborativo</b>: si están mal, los cálculos del aprendiz pueden «cuadrar» con datos equivocados.</p>
    <div class="av-filtros no-imprimir">
      <label>Revisar hasta <select id="av-hasta">${AV_ETAPAS.map((et, i) => `<option value="${i}" ${i === hasta ? 'selected' : ''}>${et.nom}</option>`).join('')}</select></label>
      <label><input type="checkbox" id="av-solo" ${soloFalta ? 'checked' : ''}> Solo los que les falta algo</label>
      <label><input type="checkbox" id="av-auto" ${auto ? 'checked' : ''}> Actualizar solo cada minuto</label>
      <input type="search" id="av-q" placeholder="Buscar aprendiz o empresa" value="${esc(filtro)}" style="max-width:240px">
    </div>
    ${resumenCards([
      { titulo: 'Aprendices', valor: nAp, nota: `${emps.length} Grupo(s) Colaborativo(s)` },
      { titulo: `Al día hasta ${AV_ETAPAS[hasta].nom}`, valor: `${nDia} <small>de ${nAp}</small>`, barra: nAp ? nDia / nAp * 100 : 0, nota: 'Todo bien en lo que se revisa' },
      { titulo: 'Trabajaron hoy', valor: `${nHoy} <small>de ${nAp}</small>`, barra: nAp ? nHoy / nAp * 100 : 0, nota: nSin ? `${nSin} no han escrito ningún cálculo` : 'Todos han escrito cálculos' },
      { titulo: 'Grupos con datos por corregir', valor: `${nGruposMal} <small>de ${emps.length}</small>`, nota: 'Unidades o costos en cero, grados vacíos…' },
    ])}
    ${bloques || '<div class="info">Nadie coincide con el filtro, o todavía no hay aprendices.</div>'}`;
  const recargar = () => { const y = window.scrollY; pageAvance(app).then(() => window.scrollTo(0, y)); };
  $('#av-recargar').onclick = recargar;
  $('#av-hasta').onchange = (ev) => { avGuardar('hasta', ev.target.value); recargar(); };
  $('#av-solo').onchange = (ev) => { avGuardar('solo', ev.target.checked ? '1' : '0'); recargar(); };
  $('#av-auto').onchange = (ev) => { avGuardar('auto', ev.target.checked ? '1' : '0'); recargar(); };
  let tq = null;
  $('#av-q').oninput = (ev) => { clearTimeout(tq); tq = setTimeout(() => { avGuardar('q', ev.target.value); recargar(); }, 400); };
  if (POLL) { clearInterval(POLL); POLL = null; }
  if (auto) {
    POLL = setInterval(() => {
      if (!/^#\/avance/.test(location.hash)) { clearInterval(POLL); POLL = null; return; }
      if (document.activeElement && document.activeElement.id === 'av-q') return;
      recargar();
    }, 60000);
  }
}

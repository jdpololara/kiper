/* v12 · Clave del taller y revisión aprendiz por aprendiz (solo instructor).
   La clave de un ejercicio son los DATOS CORRECTOS: con ellos se calculan los resultados correctos de cada paso
   y se comparan con los cálculos que escribió cada aprendiz en su cuenta. */
'use strict';

const refDe = (e) => (e.tipo === 'fabrica' ? 'fabrica' : (e.curso_ref || 'ex' + e.id));
const NOMBRE_REF = { fabrica: 'Mi Fábrica (avances 1 a 3)', mes1: 'Procesos mes 1', mes2: 'Procesos mes 2', estandar: 'Costo estándar', abc: 'ABC del servicio' };

function rvCalc(mod, d) { try { return mod.calc(d) || {}; } catch (e) { return {}; } }
function rvIgual(escrito, key, R, kind, recalc) { return !vacio(escrito) && Costos.aceptado(escrito, key, R, kind, recalc); } // v12.4: exacto o redondeado
function rvPrep(d) { const x = JSON.parse(JSON.stringify(d || {})); x.manual = {}; x.notas = x.notas || {}; return x; }

/* Revisa los cálculos (man) de un aprendiz en un ejercicio. Con clave compara contra los resultados de la clave;
   sin clave, contra los resultados que da el sistema con los datos del grupo. */
function rvRevisar(ex, clave, man) {
  const mod = MODULOS[ex.tipo];
  if (!mod) return null;
  man = man || {};
  const dk = rvPrep(clave ? clave.data : ex.data);
  const Rk = rvCalc(mod, dk);
  const Rg = clave ? rvCalc(mod, rvPrep(ex.data)) : Rk;
  let ok = 0, tot = 0, vacios = 0;
  const pasos = [];
  mod.pasos.forEach((p, i) => {
    if (!p.claves) return;
    let ks = [];
    try { ks = p.claves(dk, Rk) || []; } catch (e) { ks = []; }
    const items = ks.filter((c) => !c.grupo).map((c) => {
      const m = man[c.key], a = Costos.parseNum(m), b = Rk[c.key];
      const kd = c.kind || 'money';
      const st = vacio(m) ? 'vacio' : (rvIgual(m, c.key, Rk, kd, () => mod.calc(dk)) ? 'ok' : 'mal');
      const propio = !!clave && st === 'mal' && rvIgual(m, c.key, Rg, kd, () => mod.calc(rvPrep(ex.data)));
      return { key: c.key, label: c.label, kind: c.kind || 'money', mio: m, correcto: b, st, propio };
    });
    if (!items.length) return;
    const o = items.filter((x) => x.st === 'ok').length;
    ok += o; tot += items.length; vacios += items.filter((x) => x.st === 'vacio').length;
    pasos.push({ n: i + 1, titulo: p.titulo, items, ok: o, tot: items.length });
  });
  return { pasos, ok, tot, vacios, conClave: !!clave };
}

/* Datos del grupo que no coinciden con los datos de la clave */
const RV_NOMBRES = { mp: 'materia prima', mod: 'mano de obra', cif: 'CIF', if_unid: 'unidades en proceso al final', if_pct_mp: '% de avance MP', if_pct_mod: '% de avance MOD',
  if_pct_cif: '% de avance CIF', iniciadas: 'unidades iniciadas', cant: 'cantidad', precio: 'precio', valor: 'valor', d1: 'valor al Depto 1', depto: 'departamento',
  op_d1: 'operarios del Depto 1', produccion: 'producción mensual', operarios: 'operarios', salario: 'salario', factor: 'factor prestacional', if_d1: 'en proceso Depto 1',
  if_d2: 'en proceso Depto 2', cantidades: 'cantidades', general: 'datos generales', deptos: 'departamento', estado: 'estado de costos', ii_unid: 'inventario inicial (unidades)',
  inv_ini_mp: 'inventario inicial de MP', inv_fin_mp: 'inventario final de MP', compras_mp: 'compras de MP', vendidas: 'unidades vendidas', gastos_admin: 'gastos de administración' };
function rvAplanar(o, pre, etq, out) {
  if (Array.isArray(o)) { o.forEach((v, i) => rvAplanar(v, pre + i + '.', etq + ' › ' + ((v && v.nombre) || '#' + (i + 1)), out)); return out; }
  if (o && typeof o === 'object') {
    Object.keys(o).forEach((k) => {
      if (!pre && ['manual', 'notas', 'curso_ref'].includes(k)) return;
      const v = o[k], nom = RV_NOMBRES[k] || k;
      if (v && typeof v === 'object') rvAplanar(v, pre + k + '.', Array.isArray(v) ? etq : (etq ? etq + ' › ' : '') + nom, out);
      else out[pre + k] = { v, etq: (etq ? etq + ' › ' : '') + nom };
    });
  }
  return out;
}
function rvDiferencias(datos, clave) {
  if (!clave) return null;
  const A = rvAplanar(datos || {}, '', '', {}), B = rvAplanar(clave.data || {}, '', '', {});
  const out = [];
  let iguales = 0;
  Object.keys(B).forEach((k) => {
    const b = B[k].v, a = A[k] ? A[k].v : undefined;
    const nb = Costos.parseNum(b);
    if (vacio(b) || typeof b === 'boolean' || !isFinite(nb)) return; // solo se comparan los datos numéricos
    const na = Costos.parseNum(a);
    if (!vacio(a) && isFinite(na) && Costos.igual(a, nb)) iguales++;
    else out.push({ etq: B[k].etq.replace(/^ › /, ''), grupo: a, clave: b });
  });
  return { iguales, distintos: out };
}


/* v-pendientes (2026-11-26): lo que le falta a un aprendiz, por nombre, sin buscar en las tablas */
function rvFaltaCaja(r) {
  if (!r || !r.tot) return '';
  const pend = r.pasos.filter((p) => p.ok < p.tot);
  if (!pend.length) return `<div class="rv-falta ok"><b>✔ No le falta nada:</b> ${r.ok} de ${r.tot} cálculos correctos.</div>`;
  const n = r.tot - r.ok;
  return `<div class="rv-falta"><b class="rv-falta-t">✘ Le falta${n === 1 ? '' : 'n'} ${n} cálculo${n === 1 ? '' : 's'} (${r.ok} de ${r.tot} bien)</b><ol>${pend.map((p) => {
    const mal = p.items.filter((x) => x.st === 'mal'), vac = p.items.filter((x) => x.st === 'vacio');
    const lst = (arr, max) => arr.slice(0, max).map((x) => x.label).join(', ') + (arr.length > max ? ` y ${arr.length - max} más` : '');
    return `<li><b>Paso ${p.n}. ${esc(p.titulo)}</b>${mal.length ? `<br><span class="rv-mal">✘ No coinciden (${mal.length}):</span> ${lst(mal, 6)}` : ''}${vac.length ? `<br><span class="rv-vac">○ Sin escribir (${vac.length}):</span> ${lst(vac, 6)}` : ''}</li>`;
  }).join('')}</ol></div>`;
}
function rvFaltaCorta(r) {
  if (!r || !r.tot || r.ok === r.tot) return '';
  const pend = r.pasos.filter((p) => p.ok < p.tot);
  return pend.slice(0, 3).map((p) => `paso ${p.n} ${esc(p.titulo)} (${p.tot - p.ok})`).join(', ') + (pend.length > 3 ? ` y ${pend.length - 3} paso(s) más` : '');
}
(function () {
  if (document.getElementById('css-rv-falta')) return;
  const st = document.createElement('style'); st.id = 'css-rv-falta';
  st.textContent = `.rv-falta{border:2px solid #e8b4b4;background:#fff6f6;border-radius:10px;padding:10px 12px;margin:8px 0 12px}.rv-falta.ok{border-color:#a9d8c6;background:#f2fbf7}
.rv-falta-t{color:#a12a2a}.rv-falta ol{margin:6px 0 0;padding-left:22px}.rv-falta li{margin:5px 0;line-height:1.35}.rv-mal{color:#a12a2a;font-weight:600}.rv-vac{color:#7a6a2a;font-weight:600}
.rv-falta-c{font-size:.82rem;color:#a12a2a;line-height:1.3}.rv-falta-c li{margin:2px 0}`;
  document.head.appendChild(st);
})();

function rvCelda(r) {
  if (!r || !r.tot) return '<span class="muted">—</span>';
  const pct = Math.round(r.ok / r.tot * 100);
  const cls = r.ok === r.tot ? 'ok' : (r.ok === 0 ? 'mal' : 'medio');
  return `<span class="rv-celda ${cls}" title="${r.ok} de ${r.tot} cálculos correctos${r.vacios ? ' · ' + r.vacios + ' sin escribir' : ''}">${r.ok === r.tot ? '✔ ' : ''}${r.ok}/${r.tot}<small>${pct}%</small></span>`;
}
function rvEstilos() {
  if ($('#rv-css')) return;
  const st = document.createElement('style');
  st.id = 'rv-css';
  st.textContent = `.rv-celda{display:inline-flex;gap:4px;align-items:baseline;padding:2px 8px;border-radius:999px;font-weight:600;font-size:.85rem;white-space:nowrap}
  .rv-celda small{font-weight:400;opacity:.75}.rv-celda.ok{background:var(--ok-fondo);color:var(--ok)}.rv-celda.mal{background:var(--mal-fondo);color:var(--mal)}
  .rv-celda.medio{background:var(--aviso-fondo);color:var(--aviso)}table.rv td,table.rv th{vertical-align:middle}table.rv th.ej{font-size:.78rem;font-weight:600;max-width:150px}
  .rv-paso{margin:10px 0 4px;font-weight:700}.rv-st.ok{color:var(--ok);font-weight:600}.rv-st.mal{color:var(--mal);font-weight:600}.rv-st.vacio{color:var(--tinta-3)}
  .rv-barra{height:8px;background:var(--borde);border-radius:9px;overflow:hidden;margin-top:4px}.rv-barra span{display:block;height:100%;background:var(--verde)}
  .rv-clave{display:inline-block;font-size:.75rem;padding:1px 7px;border-radius:999px;background:#fff4d6;color:#8a5a00;margin-left:4px}
  .rv-clave.si{background:var(--ok-fondo);color:var(--ok)}@media print{.sidebar,.topbar,.no-imprimir{display:none!important}}`;
  document.head.appendChild(st);
}

let RV = null; // datos de /api/revision en la página actual
function rvRespuestas(emp) {
  const m = {};
  emp.respuestas.forEach((r) => { (m[r.exercise_id] = m[r.exercise_id] || {})[r.user_id] = r; });
  return m;
}
function rvEjerciciosRevisables(emp) { return emp.ejercicios.filter((e) => MODULOS[e.tipo] && MODULOS[e.tipo].pasos.some((p) => p.claves)); }

/* ------------------------------------------------------------------ página principal */
async function pageRevision(app, cid, uid) {
  rvEstilos();
  RV = await api('GET', 'api/revision');
  if (cid && uid) return rvAprendiz(app, cid, uid);
  if (cid) return rvEmpresa(app, cid);
  const emps = RV.empresas;
  let nAp = 0, nCuadro = 0, nClaves = 0, nEj = 0;
  const bloques = emps.map((emp) => {
    const exs = rvEjerciciosRevisables(emp), resp = rvRespuestas(emp);
    nEj += exs.length;
    nClaves += exs.filter((e) => emp.claves[refDe(e)]).length;
    nAp += emp.aprendices.length;
    if (!exs.length || !emp.aprendices.length) {
      return `<div class="card"><div class="row"><h3 style="margin:0">${esc(emp.nombre)}</h3>${emp.grupo ? `<span class="chip verde">${esc(emp.grupo)}</span>` : ''}<span class="spacer"></span><a class="btn mini" href="#/revision/${emp.id}">Abrir</a></div>
        <p class="muted" style="margin:6px 0 0">${!emp.aprendices.length ? 'Todavía no tiene aprendices.' : 'Todavía no tiene ejercicios con cálculos.'}</p></div>`;
    }
    const filas = emp.aprendices.map((a) => {
      let ok = 0, tot = 0;
      const celdas = exs.map((e) => {
        const r = rvRevisar(e, emp.claves[refDe(e)], ((resp[e.id] || {})[a.id] || {}).data);
        if (r) { ok += r.ok; tot += r.tot; }
        return `<td class="n">${rvCelda(r)}</td>`;
      }).join('');
      if (tot && ok === tot) nCuadro++;
      return `<tr><td><a href="#/revision/${emp.id}/${a.id}"><b>${esc(a.nombre)}</b></a> <button class="mini no-imprimir" data-como="${a.id}" title="Entrar a su cuenta para corregir">✏️ Corregir</button></td>${celdas}<td class="n">${rvCelda({ ok, tot })}</td></tr>`;
    }).join('');
    return `<div class="card"><div class="row"><h3 style="margin:0">${esc(emp.nombre)}</h3>${emp.grupo ? `<span class="chip verde">${esc(emp.grupo)}</span>` : ''}<span class="spacer"></span>
      <a class="btn mini" href="#/revision/${emp.id}">Ver empresa y claves</a></div>
      <div class="tabla-scroll" style="margin-top:8px"><table class="rv"><thead><tr><th>Aprendiz</th>${exs.map((e) => `<th class="n ej">${esc(e.titulo)}<br>${emp.claves[refDe(e)] ? '<span class="rv-clave si">🔑 con clave</span>' : '<span class="rv-clave">sin clave</span>'}</th>`).join('')}<th class="n">Total</th></tr></thead>
      <tbody>${filas}</tbody></table></div></div>`;
  }).join('');
  app.innerHTML = `<h1>Revisión con clave</h1>
    <p class="muted">Aquí revisa, aprendiz por aprendiz, qué cálculos logró en cada ejercicio. Si el ejercicio tiene <b>clave</b> (los datos correctos que usted cargó), los cálculos se comparan contra la clave; si no, contra lo que da el sistema con los datos que escribió el Grupo Colaborativo. Haga clic en el nombre de un aprendiz para ver el detalle paso por paso.</p>
    ${resumenCards([
      { titulo: 'Aprendices', valor: nAp, nota: `${emps.length} empresa(s)` },
      { titulo: 'Con todo correcto', valor: `${nCuadro} <small>de ${nAp}</small>`, barra: nAp ? nCuadro / nAp * 100 : 0, nota: 'Todos sus cálculos coinciden' },
      { titulo: 'Ejercicios con clave', valor: `${nClaves} <small>de ${nEj}</small>`, barra: nEj ? nClaves / nEj * 100 : 0, nota: 'Cárguela desde «Ver empresa y claves»' },
    ])}
    ${emps.length ? bloques : '<div class="info">Todavía no hay empresas.</div>'}`;
}

/* ------------------------------------------------------------------ una empresa */
function rvEmpresa(app, cid) {
  const emp = RV.empresas.find((x) => x.id === cid);
  if (!emp) { app.innerHTML = '<div class="error">Empresa no encontrada</div>'; return; }
  const exs = rvEjerciciosRevisables(emp), resp = rvRespuestas(emp);
  app.innerHTML = `<div class="no-imprimir"><a href="#/revision">← Revisión con clave</a></div>
    <div class="row"><h1 style="margin:6px 0">${esc(emp.nombre)}</h1>${emp.grupo ? `<span class="chip verde">${esc(emp.grupo)}</span>` : ''}<span class="spacer"></span>
    <button class="primario no-imprimir" id="rv-claves">🔑 Cargar o cambiar la clave</button><a class="btn no-imprimir" href="#/empresa/${emp.id}">Ir a la empresa</a></div>
    <div class="card"><h3>Claves de los ejercicios</h3>
      ${exs.length ? `<table><thead><tr><th>Ejercicio</th><th>Clave</th><th class="n">Aprendices con todo correcto</th></tr></thead><tbody>${exs.map((e) => {
        const cl = emp.claves[refDe(e)];
        const n = emp.aprendices.filter((a) => { const r = rvRevisar(e, cl, ((resp[e.id] || {})[a.id] || {}).data); return r && r.tot && r.ok === r.tot; }).length;
        return `<tr><td><a href="#/ejercicio/${e.id}">${esc(e.titulo)}</a></td><td>${cl ? `<span class="rv-clave si">🔑 ${esc(cl.fuente || 'cargada')}</span> <small class="muted">${F.fecha(cl.updated_at)}</small>` : '<span class="rv-clave">sin clave: se compara con los datos del grupo</span>'}</td><td class="n">${n} de ${emp.aprendices.length}</td></tr>`;
      }).join('')}</tbody></table>` : '<p class="muted">Esta empresa todavía no tiene ejercicios con cálculos.</p>'}</div>
    <div class="card"><h3>Aprendices</h3>
      ${emp.aprendices.length && exs.length ? `<div class="tabla-scroll"><table class="rv"><thead><tr><th>Aprendiz</th>${exs.map((e) => `<th class="n ej">${esc(e.titulo)}</th>`).join('')}<th class="n">Total</th><th>Qué le falta</th><th>Último cambio</th></tr></thead><tbody>
      ${emp.aprendices.map((a) => {
        let ok = 0, tot = 0, ult = '';
        const falta = [];
        const cel = exs.map((e) => {
          const rr = (resp[e.id] || {})[a.id];
          if (rr && rr.updated_at > ult) ult = rr.updated_at;
          const r = rvRevisar(e, emp.claves[refDe(e)], (rr || {}).data);
          if (r) { ok += r.ok; tot += r.tot; const f = rvFaltaCorta(r); if (f) falta.push(`<li><b>${esc(e.titulo)}:</b> ${f}</li>`); }
          return `<td class="n">${rvCelda(r)}</td>`;
        }).join('');
        return `<tr><td><a href="#/revision/${emp.id}/${a.id}"><b>${esc(a.nombre)}</b></a> <button class="mini no-imprimir" data-como="${a.id}" title="Entrar a su cuenta para corregir">✏️ Corregir</button></td>${cel}<td class="n">${rvCelda({ ok, tot })}</td><td style="min-width:240px">${falta.length ? `<ul class="rv-falta-c" style="margin:0;padding-left:16px">${falta.join('')}</ul>` : tot ? '<span class="rv-st ok">✔ Nada</span>' : ''}</td><td><small class="muted">${ult ? F.fecha(ult) : 'no ha escrito cálculos'}</small></td></tr>`;
      }).join('')}</tbody></table></div>` : `<p class="muted">${emp.aprendices.length ? 'Sin ejercicios todavía.' : 'Todavía no hay aprendices en esta empresa.'}</p>`}</div>`;
  $('#rv-claves').onclick = () => abrirClaves({ id: emp.id, nombre: emp.nombre, lista_ejercicios: emp.ejercicios }, () => router());
}

/* ------------------------------------------------------------------ un aprendiz */
function rvAprendiz(app, cid, uid) {
  const emp = RV.empresas.find((x) => x.id === cid);
  const a = emp && emp.aprendices.find((x) => x.id === uid);
  if (!a) { app.innerHTML = '<div class="error">Aprendiz no encontrado</div><a href="#/revision">Volver</a>'; return; }
  const exs = rvEjerciciosRevisables(emp), resp = rvRespuestas(emp);
  const i = emp.aprendices.indexOf(a), ant = emp.aprendices[i - 1], sig = emp.aprendices[i + 1];
  let OK = 0, TOT = 0;
  const bloques = exs.map((e) => {
    const cl = emp.claves[refDe(e)], rr = (resp[e.id] || {})[a.id];
    const r = rvRevisar(e, cl, (rr || {}).data);
    if (!r || !r.tot) return '';
    OK += r.ok; TOT += r.tot;
    const dif = rvDiferencias(e.data, cl);
    const pasos = r.pasos.map((p) => `<div class="rv-paso">Paso ${p.n}. ${esc(p.titulo)} · ${p.ok === p.tot ? '<span class="rv-st ok">✔ lo logró</span>' : `<span class="rv-st ${p.ok ? 'vacio' : 'mal'}">${p.ok} de ${p.tot}</span>`}</div>
      <div class="tabla-scroll"><table><thead><tr><th>Cálculo</th><th class="n">Lo que escribió</th><th class="n">${r.conClave ? 'Correcto (clave)' : 'Correcto (sistema)'}</th><th>Revisión</th></tr></thead><tbody>
      ${p.items.map((x) => `<tr><td>${x.label}</td><td class="n">${vacio(x.mio) ? '<span class="muted">—</span>' : esc(x.mio)}</td><td class="n">${F.any(x.correcto, x.kind)}</td>
        <td>${x.st === 'ok' ? '<span class="rv-st ok">✔ Correcto</span>' : x.st === 'mal' ? `<span class="rv-st mal">✘ No coincide</span>${x.propio ? '<br><small class="muted">coincide con los datos del grupo, pero esos datos no son los de la clave</small>' : ''}` : '<span class="rv-st vacio">No lo hizo</span>'}</td></tr>`).join('')}
      </tbody></table></div>`).join('');
    return `<div class="card"><div class="row"><h3 style="margin:0">${esc(e.titulo)}</h3>${cl ? '<span class="rv-clave si">🔑 con clave</span>' : '<span class="rv-clave">sin clave</span>'}<span class="spacer"></span>${rvCelda(r)}</div>
      <p class="muted" style="margin:4px 0">${rr ? 'Último cambio: ' + F.fecha(rr.updated_at) : 'No ha escrito cálculos en este ejercicio.'}${r.vacios ? ` · ${r.vacios} cálculo(s) sin escribir` : ''}</p>
      ${dif ? (dif.distintos.length ? `<details class="aviso"><summary><b>Datos del Grupo Colaborativo:</b> ${dif.distintos.length} dato(s) no coinciden con la clave (${dif.iguales} sí coinciden)</summary>
        <table style="margin-top:6px"><thead><tr><th>Dato</th><th class="n">Lo que tiene el grupo</th><th class="n">Clave</th></tr></thead><tbody>
        ${dif.distintos.slice(0, 40).map((d) => `<tr><td>${esc(d.etq)}</td><td class="n">${vacio(d.grupo) ? '—' : esc(F.input(d.grupo))}</td><td class="n">${esc(F.input(d.clave))}</td></tr>`).join('')}</tbody></table></details>`
        : `<div class="info" style="margin:4px 0">✔ Los datos del Grupo Colaborativo coinciden con la clave (${dif.iguales} datos).</div>`) : ''}
      ${rvFaltaCaja(r)}<details open><summary>Ver cálculo por cálculo (todos)</summary>${pasos}</details></div>`;
  }).join('');
  app.innerHTML = `<div class="row no-imprimir"><a href="#/revision/${emp.id}">← ${esc(emp.nombre)}</a><span class="spacer"></span><button class="mini primario" data-como="${a.id}">✏️ Entrar como este aprendiz para corregir</button>
      ${ant ? `<a class="btn mini" href="#/revision/${emp.id}/${ant.id}">← ${esc(ant.nombre)}</a>` : ''}${sig ? `<a class="btn mini" href="#/revision/${emp.id}/${sig.id}">${esc(sig.nombre)} →</a>` : ''}
      <button class="mini" onclick="window.print()">🖨 Imprimir</button></div>
    <h1 style="margin:8px 0 2px">${esc(a.nombre)}</h1><p class="muted" style="margin-top:0">${esc(emp.nombre)}${emp.grupo ? ' · ' + esc(emp.grupo) : ''}</p>
    ${resumenCards([
      { titulo: 'Cálculos correctos', valor: `${OK} <small>de ${TOT}</small>`, barra: TOT ? OK / TOT * 100 : 0, nota: TOT && OK === TOT ? '✔ Logró todo lo que se necesitaba' : 'Revise abajo lo que le falta' },
      { titulo: 'Ejercicios completos', valor: `${exs.filter((e) => { const r = rvRevisar(e, emp.claves[refDe(e)], ((resp[e.id] || {})[a.id] || {}).data); return r && r.tot && r.ok === r.tot; }).length} <small>de ${exs.length}</small>` },
    ])}
    ${bloques || '<div class="info">Esta empresa todavía no tiene ejercicios con cálculos.</div>'}`;
}

/* ------------------------------------------------------------------ cargar la clave */
function semillaMes1Pura(Fd) {
  const G = Fd.general || {}, RF = Costos.calc.fabrica(Fd), n = Costos.n;
  return {
    curso_ref: 'mes1', general: { producto: `${G.producto || ''}${G.empresa ? ' · ' + G.empresa : ''}`, periodo: 'Mes 1' },
    deptos: [
      { nombre: G.depto1 || 'Departamento 1', iniciadas: RF['q.d1.iniciadas'], if_unid: n((Fd.cantidades || {}).if_d1), if_pct_mp: 100, mp: RF['d1.mp'], mod: RF['d1.mod'], cif: RF['d1.cif'] },
      { nombre: G.depto2 || 'Departamento 2', if_unid: n((Fd.cantidades || {}).if_d2), if_pct_mp: 0, mp: RF['d2.mp'], mod: RF['d2.mod'], cif: RF['d2.cif'] },
    ],
    estado: { precio: n(G.precio) || '' },
  };
}
function clavesDesdeHoja(x, fuente) {
  const blanco = Costos.plantillas.fabrica.blanco();
  const fab = { ...blanco, ...x.fab, general: { ...blanco.general, ...x.fab.general } };
  if (!fab.mp.length) fab.mp = [{ depto: 1 }];
  if (!fab.cif.length) fab.cif = [{}];
  const out = { fabrica: { data: fab, fuente } };
  if (x.grados) {
    const d = semillaMes1Pura(fab);
    d.deptos.forEach((p, i) => {
      const g = x.grados[i];
      if (!g) return;
      if (g.mp !== undefined) p.if_pct_mp = g.mp;
      if (g.conv !== undefined) { p.if_pct_mod = g.conv; p.if_pct_cif = g.conv; }
    });
    if (x.estado) d.estado = { ...d.estado, ...x.estado };
    out.mes1 = { data: d, fuente };
  }
  return out;
}
const rvSinTildes = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

async function abrirClaves(c, alTerminar) {
  rvEstilos();
  const [claves, todo] = await Promise.all([api('GET', `api/empresas/${c.id}/claves`), api('GET', 'api/revision')]);
  const emp = todo.empresas.find((x) => x.id === c.id) || { ejercicios: [] };
  const exs = rvEjerciciosRevisables(emp);
  const otros = [];
  todo.empresas.forEach((o) => o.ejercicios.forEach((e) => otros.push({ ...e, empresa: o.nombre, cid: o.id })));
  const fin = () => { cerrarModal(); toast('Clave guardada'); if (alTerminar) alTerminar(); else router(); };
  const filas = exs.map((e) => {
    const ref = refDe(e), cl = claves[ref];
    const fuentes = otros.filter((o) => o.tipo === e.tipo && o.id !== e.id);
    return `<tr data-ex="${e.id}"><td><b>${esc(e.titulo)}</b><br>${cl ? `<span class="rv-clave si">🔑 ${esc(cl.fuente || 'cargada')}</span>` : '<span class="rv-clave">sin clave</span>'}</td>
      <td><div class="row" style="gap:6px">
        <button class="mini" data-actual="${e.id}" title="Use esto después de revisar y corregir usted mismo los datos del ejercicio">Usar los datos actuales</button>
        ${fuentes.length ? `<select data-src="${e.id}" style="max-width:230px"><option value="">Copiar de otro ejercicio…</option>${fuentes.map((o) => `<option value="${o.id}">${esc(o.empresa)} · ${esc(o.titulo)}</option>`).join('')}</select>` : ''}
        ${cl ? `<button class="mini peligro" data-quitar="${ref}">Quitar</button>` : ''}</div></td></tr>`;
  }).join('');
  const b = modal(`<div class="row"><h2 style="margin:0">🔑 Clave del taller · ${esc(c.nombre)}</h2><span class="spacer"></span><button class="mini" onclick="cerrarModal()">Cerrar</button></div>
    <p class="muted">La clave son <b>los datos como debería quedar el taller</b>. Con ellos el sistema calcula las respuestas correctas y revisa, aprendiz por aprendiz, cada cálculo. Los aprendices no ven la clave.</p>
    <div id="err"></div>
    <div class="card"><h3>1. Desde el Excel del instructor</h3>
      <p class="muted" style="margin-top:0">Suba el archivo <i>SesionN_MiFabrica_Instructor.xlsx</i> (o cualquier Excel «Mi Fábrica» resuelto). Se toma la hoja de esta empresa y queda como clave de <b>Mi Fábrica</b> y de <b>Procesos mes 1</b> (desde el Avance 4).</p>
      <div class="row"><input type="file" id="rv-xls" accept=".xlsx,.xlsm"><select id="rv-hoja" hidden></select><button class="primario" id="rv-usar" hidden>Guardar como clave</button></div>
      <div id="rv-prev" class="muted"></div></div>
    <div class="card"><h3>2. Por ejercicio</h3>
      ${exs.length ? `<p class="muted" style="margin-top:0">Si usted resolvió el ejercicio en otra empresa (por ejemplo una empresa «CLAVE» suya), cópielo de allí.</p><div class="tabla-scroll"><table><tbody>${filas}</tbody></table></div>` : '<p class="muted">La empresa todavía no tiene ejercicios. La clave del Excel igual se guarda y se usa cuando el grupo cree sus ejercicios.</p>'}</div>`, { ancho: true });
  const guardar = async (obj) => { await api('PUT', `api/empresas/${c.id}/claves`, { claves: obj }); };
  const err = (m) => { $('#err', b).innerHTML = `<div class="error">${esc(m)}</div>`; };
  let hojas = [];
  $('#rv-xls', b).onchange = async (ev) => {
    const f = ev.target.files[0];
    if (!f) return;
    $('#rv-prev', b).textContent = 'Leyendo el Excel…';
    try {
      const fd = new FormData(); fd.append('archivo', f);
      hojas = (await api('POST', `api/empresas/${c.id}/leer_excel`, fd, true)).hojas;
      const objetivo = rvSinTildes(c.nombre);
      let mejor = 0;
      hojas.forEach((h, i) => { const t = rvSinTildes(h.titulo.replace(/^Mi Fábrica\s*·\s*/, '')); if (t && (objetivo.includes(t) || t.includes(objetivo))) mejor = i; });
      const sel = $('#rv-hoja', b);
      sel.innerHTML = hojas.map((h, i) => `<option value="${i}" ${i === mejor ? 'selected' : ''}>${esc(h.hoja)} · ${esc(h.titulo.replace(/^Mi Fábrica\s*·\s*/, ''))}</option>`).join('');
      sel.hidden = false; $('#rv-usar', b).hidden = false;
      const prev = () => {
        const x = leerHojaMiFabrica(hojas[+sel.value].celdas);
        $('#rv-prev', b).innerHTML = `Hoja leída: avances ${x.avances.join(', ')} · ${x.fab.mp.length} materias primas, ${x.fab.cif.length} CIF${x.grados ? ' · grados de avance del Avance 4' : ''}. ${x.grados ? '' : 'Esta hoja no llega al Avance 4: solo se guarda la clave de Mi Fábrica.'}`;
      };
      sel.onchange = prev; prev();
    } catch (e) { $('#rv-prev', b).textContent = ''; err(e.message); }
  };
  $('#rv-usar', b).onclick = async () => {
    try {
      const h = hojas[+$('#rv-hoja', b).value];
      const x = leerHojaMiFabrica(h.celdas);
      await guardar(clavesDesdeHoja(x, `Excel · ${h.hoja}`));
      fin();
    } catch (e) { err(e.message); }
  };
  $$('[data-actual]', b).forEach((bt) => { bt.onclick = async () => {
    try { const e = exs.find((x) => x.id === +bt.dataset.actual); await guardar({ [refDe(e)]: { data: e.data, fuente: 'Datos revisados por el instructor' } }); fin(); } catch (er) { err(er.message); }
  }; });
  $$('[data-src]', b).forEach((sl) => { sl.onchange = async () => {
    if (!sl.value) return;
    try {
      const e = exs.find((x) => x.id === +sl.dataset.src), o = otros.find((x) => x.id === +sl.value);
      await guardar({ [refDe(e)]: { data: o.data, fuente: `Copia de ${o.empresa} · ${o.titulo}` } }); fin();
    } catch (er) { err(er.message); }
  }; });
  $$('[data-quitar]', b).forEach((bt) => { bt.onclick = async () => {
    if (!confirmar('¿Quitar la clave de este ejercicio? Los cálculos se volverán a comparar con los datos del grupo.')) return;
    try { await guardar({ [bt.dataset.quitar]: null }); fin(); } catch (er) { err(er.message); }
  }; });
}

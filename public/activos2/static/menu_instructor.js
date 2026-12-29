/* Menú del instructor ordenado por tareas (Activos I y II, 2026-11-28, Etapa 0 de la propuesta «Aula Contable»).
   Para el instructor, lo que estaba repartido entre «Aula Contable», «Instructor» y «Herramientas» queda en cinco grupos:
   Preparar la clase · Seguir la clase · Corregir · Calificar · Configurar. El aprendiz ve el menú igual que antes.
   Se carga DE ÚLTIMO en index.html. Para volver atrás basta quitar esa línea. */
'use strict';
(function () {
  if (typeof menu !== 'function') return;
  const chev = '<svg class="chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 9l6 6 6-6"/></svg>';

  // [grupo, título, [[cómo encontrar el enlace, texto nuevo, copiar en vez de mover]]]
  const GRUPOS = [
    ['i_preparar', '📝 Preparar la clase', [
      ['[data-h="ejercicios"]', 'Ejercicios, prácticas y claves'],
      ['a[href="conciliacion/instructor"]', 'Taller guiado de conciliación'],
      ['[data-h="extractos"]', 'Extractos bancarios (publicar)', true],
    ]],
    ['i_seguir', '👀 Seguir la clase', [
      ['[data-h="revision"]', 'Revisión de aprendices (toda la ficha)'],
      ['[data-h="conc_rev"]', 'Conciliaciones de aprendices'],
      ['[data-h="arqueos"]', 'Arqueos con supervisor'],
      ['[data-h="arqueo_instr"]', 'Arqueo sorpresa de caja'],
    ]],
    ['i_corregir', '✏️ Corregir', [
      ['[data-h="erroresap"]', 'Errores de aprendices (cómo corregir)'],
      ['[data-h="errores"]', 'Errores y documentos por aprendiz'],
      ['[data-h="porcorregir"]', 'Devueltos a aprendices'],
      ['[data-h="asientos"]', null],
      ['[data-h="borradores"]', null],
    ]],
    ['i_calificar', '🏅 Calificar', [
      ['[data-perfil="consolidado"]', 'Consolidado de aprendices y notas'],
      ['[data-h="actas"]', 'Actas de arqueo y visto bueno'],
    ]],
    ['i_config', '⚙️ Configurar', [
      ['[data-h="empresas"]', 'Empresas, fichas y ajustes'],
      ['[data-h="usuarios"]', 'Usuarios de la empresa', true],
    ]],
  ];

  const menuSinInstr = menu;
  menu = function () {
    const h = menuSinInstr();
    try {
      if (!S.estado || !S.estado.usuario || S.estado.usuario.role !== 'instructor' || (typeof corrigiendo === 'function' && corrigiendo())) return h;
      if (S.estado.corrige || S.estado.corrigiendo) return h;
      const tpl = document.createElement('template');
      tpl.innerHTML = h;
      const raiz = tpl.content;
      const grupos = [];
      for (const [id, tit, items] of GRUPOS) {
        const enl = [];
        for (const [sel, txt, copiar] of items) {
          const a = raiz.querySelector(sel);
          if (!a) continue;
          const x = copiar ? a.cloneNode(true) : a;
          if (!copiar) a.remove();
          x.querySelectorAll('svg').forEach((s) => s.remove());
          x.className = 'nsub-a';
          if (txt) { let sp = x.querySelector('span'); if (!sp) { sp = document.createElement('span'); x.appendChild(sp); } sp.className = 'nt'; sp.textContent = txt; }
          enl.push(x.outerHTML);
        }
        if (enl.length) grupos.push(`<div class="ngrp ninstr" data-g="${id}"><button type="button" class="ncab"><span class="nt">${tit}</span>${chev}</button><div class="nsub">${enl.join('')}</div></div>`);
      }
      if (!grupos.length) return h;
      // quitar los grupos que quedaron vacíos (Instructor dentro del Aula, y el Aula si ya no tiene nada)
      raiz.querySelectorAll('.ngrp').forEach((g) => { const s = g.querySelector(':scope > .nsub'); if (s && !s.querySelector('a')) g.remove(); });
      raiz.querySelectorAll('.ngrp').forEach((g) => { const s = g.querySelector(':scope > .nsub'); if (s && !s.querySelector('a')) g.remove(); });
      const ficha = S.estado.ficha && S.estado.ficha.nombre ? ` · ${esc(S.estado.ficha.nombre)}` : '';
      const bloque = document.createElement('div');
      bloque.className = 'ninstr-blq';
      bloque.innerHTML = `<div class="ninstr-tit">Instructor${ficha}</div>${grupos.join('')}`;
      const aula = raiz.querySelector('.naula');
      if (aula) aula.after(bloque); else raiz.appendChild(bloque);
      const div = document.createElement('div');
      div.appendChild(raiz);
      return div.innerHTML;
    } catch (e) {
      console.error('menu_instructor', e);
      return h;
    }
  };

  const css = document.createElement('style');
  css.textContent = `.ninstr-blq{margin-top:10px;padding-top:8px;border-top:1px solid rgba(255,255,255,.14)}
.ninstr-tit{font-size:11px;font-weight:700;letter-spacing:.6px;text-transform:uppercase;opacity:.65;padding:4px 14px 6px}
.ninstr > .ncab .nt{font-weight:600}`;
  document.head.appendChild(css);
})();

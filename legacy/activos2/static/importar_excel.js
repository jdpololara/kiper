/* Importar datos maestros desde Excel — Taller Activos I (2026-12-07).
   Agrega la pantalla #/importar_excel y un botón «⬆️ Importar desde Excel» en Clientes y proveedores, Productos y Bancos.
   Lee el archivo en el navegador (static/lib/xlsx.full.min.js, el mismo lector del extracto) y usa las rutas que el
   sistema ya tiene: POST api/terceros, api/productos, api/bancos y PUT api/saldos_iniciales. No cambia el servidor.
   Se carga de último en index.html. */
"use strict";
(function () {
  if (typeof RUTAS === "undefined") return;

  // ---------------------------------------------------------------- utilidades
  let libXLSX = null;
  const cargarXLSX = () => libXLSX || (libXLSX = new Promise((ok, mal) => {
    if (window.XLSX) return ok();
    const s = document.createElement("script"); s.src = "static/lib/xlsx.full.min.js?v=0.18.5";
    s.onload = ok; s.onerror = () => mal(new Error("No se pudo cargar el lector de Excel")); document.head.appendChild(s);
  }));
  const norm = (x) => String(x ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
  const txt = (x) => (x === null || x === undefined) ? "" : String(x instanceof Date ? x.toISOString().slice(0, 10) : x).trim();
  const digitos = (x) => String(x ?? "").split("-")[0].replace(/\D/g, "");
  const fecha = (x) => {
    if (x instanceof Date) return x.toISOString().slice(0, 10);
    if (typeof x === "number" && x > 20000 && x < 80000) return new Date(Math.round((x - 25569) * 864e5)).toISOString().slice(0, 10);
    const s = txt(x); let m;
    if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
    if ((m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/))) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
    return "";
  };

  // Qué columna es cuál: se reconocen por palabras del encabezado (sirve la plantilla y archivos parecidos).
  const HOJAS = {
    terceros: { nombres: ["tercero", "contacto", "cliente", "proveedor"], cols: {
      nombre: ["nombre", "razon social"], tipoid: ["tipo de identificacion", "tipo de documento", "tipo id"], doc: ["nit o cedula", "nit", "cedula", "numero", "documento", "identificacion"],
      dv: ["dv", "digito"], tipo: ["tipo (cliente", "tipo", "clase", "rol"], telefono: ["telefono", "celular", "tel"], correo: ["correo", "email", "e-mail"], direccion: ["direccion"] } },
    productos: { nombres: ["producto", "item", "articulo", "mercancia"], cols: {
      codigo: ["codigo", "referencia", "ref"], nombre: ["nombre", "descripcion", "producto"], precio: ["precio"], iva: ["iva"],
      stock: ["unidades iniciales", "existencia", "cantidad", "unidades", "stock"], unidad: ["unidad de medida", "unidad", "u.m"], costo: ["costo"], fecha: ["fecha"] } },
    bancos: { nombres: ["banco", "cuenta bancaria"], cols: {
      nombre: ["banco", "entidad"], numero: ["numero", "n.o", "no. cuenta", "cuenta n"], tipo: ["tipo"], cuenta: ["cuenta puc", "puc"], saldo: ["saldo"] } },
    saldos: { nombres: ["saldo", "apertura"], cols: {
      cuenta: ["cuenta puc", "cuenta", "codigo", "puc"], nombre: ["nombre"], debito: ["debito", "debe"], credito: ["credito", "haber"] } },
  };
  const ORDEN = ["bancos", "terceros", "productos", "saldos"];
  const TITULO = { terceros: "Clientes y proveedores", productos: "Productos", bancos: "Cuentas bancarias", saldos: "Saldos iniciales" };

  function mapear(enc, cols) {
    const e = enc.map(norm), m = {}, usadas = new Set();
    for (const [k, claves] of Object.entries(cols)) {
      for (const c of claves) {
        const i = e.findIndex((h, j) => !usadas.has(j) && h && (h === c || h.startsWith(c + " ") || h.startsWith(c + "(") || h.startsWith(c)));
        if (i >= 0) { m[k] = i; usadas.add(i); break; }
      }
    }
    return m;
  }
  // Busca en las primeras filas la que parece encabezado (la que más columnas reconoce).
  function leerHoja(ws, def) {
    const filas = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null, blankrows: false });
    let mejor = { n: 0 };
    for (let i = 0; i < Math.min(filas.length, 10); i++) {
      const m = mapear(filas[i] || [], def.cols), n = Object.keys(m).length;
      if (n > mejor.n) mejor = { n, i, m };
    }
    if (mejor.n < 2) return null;
    return filas.slice(mejor.i + 1).filter((f) => f.some((c) => txt(c))).map((f) => {
      const o = {}; for (const [k, i] of Object.entries(mejor.m)) o[k] = f[i]; return o;
    });
  }
  function tipoHoja(nombre) {
    const n = norm(nombre);
    for (const k of ["saldos", "bancos", "productos", "terceros"]) if (HOJAS[k].nombres.some((p) => n.includes(p))) return k;
    return null;
  }

  // ---------------------------------------------------------------- revisar cada fila contra lo que ya existe
  function revisar(datos) {
    const M = S.m, R = {};
    const docs = new Set((M.terceros || []).map((t) => digitos(t.doc)).filter(Boolean));
    const cods = new Set((M.productos || []).map((p) => norm(p.codigo)));
    const nums = new Set((M.bancos || []).map((b) => digitos(b.numero)).filter(Boolean));
    const cuentas = new Map((M.cuentas || []).map((c) => [String(c.codigo), c]));
    const enArchivo = new Set();

    R.terceros = (datos.terceros || []).map((r) => {
      const nombre = txt(r.nombre), raw = txt(r.doc), doc = digitos(raw);
      const dv = (raw.includes("-") ? raw.split("-")[1] : txt(r.dv)).replace(/\D/g, "");
      const tn = norm(r.tipo);
      const tipo = /ambos|cliente y proveedor|proveedor y cliente/.test(tn) ? "ambos" : tn.startsWith("prov") ? "proveedor" : tn.startsWith("clie") ? "cliente" : "";
      const body = { nombre, doc: doc + (dv ? "-" + dv : ""), tipo: tipo || "ambos",
        telefono: txt(r.telefono), correo: txt(r.correo), direccion: txt(r.direccion) };
      if (!nombre) return { body, estado: "error", nota: "Falta el nombre" };
      if (!doc) return { body, estado: "error", nota: "Falta el NIT o la cédula" };
      if (docs.has(doc)) return { body, estado: "omitir", nota: "Ya existe un tercero con ese documento" };
      if (enArchivo.has("t" + doc)) return { body, estado: "omitir", nota: "Repetido en el archivo" };
      enArchivo.add("t" + doc);
      return { body, estado: "nuevo", nota: tipo ? "" : "Sin tipo: queda como «ambos»" };
    });

    R.productos = (datos.productos || []).map((r) => {
      const codigo = txt(r.codigo), nombre = txt(r.nombre), iva = parseInt(String(r.iva ?? 19).replace(/[^\d]/g, "") || "19", 10);
      const stock = nm(r.stock), costo = nm(r.costo);
      const body = { codigo, nombre, precio: nm(r.precio), iva: [19, 5, 0].includes(iva) ? String(iva) : "19", unidad: txt(r.unidad) || "unidad" };
      if (stock && costo) { body.stock = stock; body.costo = costo; body.fecha = fecha(r.fecha) || datos.fecha; }
      if (!codigo || !nombre) return { body, estado: "error", nota: "Falta el código o el nombre" };
      if (![19, 5, 0].includes(iva)) return { body, estado: "error", nota: "El IVA debe ser 19, 5 o 0" };
      if (stock && !costo) return { body, estado: "error", nota: "Tiene unidades pero no costo unitario" };
      if (cods.has(norm(codigo))) return { body, estado: "omitir", nota: "Ya existe un producto con ese código" };
      if (enArchivo.has("p" + norm(codigo))) return { body, estado: "omitir", nota: "Repetido en el archivo" };
      enArchivo.add("p" + norm(codigo));
      return { body, estado: "nuevo", nota: body.stock ? `Inventario inicial ${body.stock} × ${$m(costo)} (143505 contra 310505)` : "" };
    });

    R.bancos = (datos.bancos || []).map((r) => {
      const nombre = txt(r.nombre), numero = txt(r.numero), ahorro = /ahorro/.test(norm(r.tipo)) || String(r.cuenta || "").startsWith("1120");
      const body = { nombre, numero, tipo: ahorro ? "Cuenta de ahorros" : "Cuenta corriente", cuenta: txt(r.cuenta) || (ahorro ? "112005" : "111005"), saldo_inicial: 0, fecha_inicial: datos.fecha };
      const saldo = nm(r.saldo);
      if (!nombre) return { body, saldo, estado: "error", nota: "Falta el nombre del banco" };
      if (!["111005", "112005"].includes(body.cuenta)) return { body, saldo, estado: "error", nota: "La cuenta PUC debe ser 111005 o 112005" };
      if (digitos(numero) && nums.has(digitos(numero))) return { body, saldo, estado: "omitir", nota: "Ya existe esa cuenta" + (saldo ? ". Su saldo se pasa a saldos iniciales" : "") };
      return { body, saldo, estado: "nuevo", nota: saldo ? `Saldo inicial ${$m(saldo)} (va en saldos iniciales)` : "" };
    });

    const invProductos = R.productos.some((x) => x.estado === "nuevo" && x.body.stock) || (M.productos || []).some((p) => p.stock);
    const bancosPUC = (puc) => [...(M.bancos || []).filter((b) => b.cuenta === puc), ...R.bancos.filter((x) => x.estado === "nuevo" && x.body.cuenta === puc)];
    R.saldos = (datos.saldos || []).map((r) => {
      const cod = txt(r.cuenta).replace(/\D/g, ""), d = nm(r.debito), c = nm(r.credito);
      const item = { cod, nombre: txt(r.nombre), debito: d, credito: c };
      if (!cod && (!d && !c || /suma|total/.test(norm(r.nombre)))) return null;
      if (!cod) return { ...item, estado: "error", nota: "Falta la cuenta" };
      if (cod === "310505") return { ...item, estado: "omitir", nota: "El capital lo calcula el sistema (la diferencia)" };
      if (cod === "143505" && invProductos) return { ...item, estado: "omitir", nota: "El inventario ya entra con los productos" };
      if (["111005", "112005"].includes(cod)) {
        const b = bancosPUC(cod);
        if (b.length !== 1) return { ...item, estado: "error", nota: b.length ? "Hay varias cuentas bancarias con ese PUC: ponga el saldo en la hoja Bancos" : "Primero cree la cuenta bancaria (hoja Bancos)" };
        return { ...item, banco: b[0], estado: "nuevo", nota: "Saldo de " + (b[0].nombre || b[0].body?.nombre) };
      }
      if (!cuentas.has(cod)) return { ...item, estado: "error", nota: "La cuenta no está en el plan de cuentas de la empresa" };
      return { ...item, nombre: item.nombre || cuentas.get(cod).nombre, estado: "nuevo", nota: "" };
    }).filter(Boolean);
    // Saldos de la hoja Bancos (si no vinieron también en la hoja de saldos)
    for (const x of R.bancos) if (x.saldo && x.estado !== "error" && !R.saldos.some((s) => s.banco && (s.banco === x || digitos(s.banco.numero) === digitos(x.body.numero))))
      R.saldos.push({ cod: x.body.cuenta, nombre: x.body.nombre + " " + x.body.numero, debito: x.saldo, credito: 0, banco: x.estado === "nuevo" ? x : (M.bancos || []).find((b) => digitos(b.numero) === digitos(x.body.numero)), estado: "nuevo", nota: "Desde la hoja Bancos" });
    return R;
  }

  // ---------------------------------------------------------------- plantilla
  async function plantilla() {
    await cargarXLSX();
    const wb = XLSX.utils.book_new();
    const hoja = (nombre, filas, anchos) => { const ws = XLSX.utils.aoa_to_sheet(filas); ws["!cols"] = anchos.map((w) => ({ wch: w })); XLSX.utils.book_append_sheet(wb, ws, nombre); };
    hoja("Terceros", [["Nombre o razón social", "NIT o cédula", "DV", "Tipo (cliente, proveedor o ambos)", "Teléfono", "Correo", "Dirección"],
      ["Papelería El Ejemplo SAS", "900123456", 7, "proveedor", "608 662 0000", "ventas@ejemplo.com", "Calle 1 # 2-3"],
      ["Juan Pérez", "1121000000", "", "cliente", "310 000 0000", "", ""]], [34, 16, 5, 30, 16, 26, 30]);
    hoja("Productos", [["Código", "Nombre", "Precio de venta sin IVA", "IVA %", "Unidad de medida", "Unidades iniciales", "Costo unitario", "Fecha del inventario inicial"],
      ["P01", "Resma papel carta", 20000, 19, "unidad", 40, 14000, S.estado?.empresa?.fecha_inicio || hoy()]], [9, 32, 20, 7, 16, 16, 14, 24]);
    hoja("Bancos", [["Banco", "Número de cuenta", "Tipo (Cuenta corriente o Cuenta de ahorros)", "Cuenta PUC", "Saldo inicial"],
      ["Bancolombia", "245-000000-00", "Cuenta corriente", "111005", 10000000]], [18, 18, 38, 12, 14]);
    hoja("Saldos iniciales", [["Cuenta PUC", "Nombre (opcional)", "Débito", "Crédito"], ["110505", "Caja general", 300000, 0], ["220505", "Proveedores nacionales", 0, 500000]], [12, 30, 14, 14]);
    hoja("Instrucciones", [["Cómo llenar esta plantilla"], ["Borre las filas de ejemplo y escriba sus datos desde la fila 2. Puede dejar vacía cualquier hoja que no necesite."],
      ["Terceros: el documento puede ir con o sin puntos. Si ya existe un tercero con ese documento, se omite."], ["Productos: si escribe unidades y costo, el sistema registra el inventario inicial (143505 contra 310505). Los códigos repetidos se omiten."],
      ["Bancos: el saldo inicial de cada cuenta se pasa a los saldos iniciales."], ["Saldos iniciales: no escriba 310505 Capital (el sistema lo calcula) ni 143505 si el inventario entra por la hoja Productos."],
      ["Al importar, los saldos que trae el archivo reemplazan los de esas mismas cuentas; las demás cuentas conservan su saldo."]], [110]);
    XLSX.writeFile(wb, "Plantilla_importar_datos.xlsx");
  }

  // ---------------------------------------------------------------- pantalla
  const puedeHoja = (k) => (k === "terceros" || k === "productos") ? puede("maestros") : puede("contab");
  let LEIDO = null;

  RUTAS.importar_excel = async () => {
    await recargarMaestros();
    const fi = S.estado?.empresa?.fecha_inicio || hoy();
    marco("Importar desde Excel", `<div class="entre"><div><h1>Importar desde Excel</h1><p class="sub">Cargue de una vez clientes y proveedores, productos, cuentas bancarias y saldos iniciales.</p></div>
      <button class="btn gris" id="ixpl">⬇️ Descargar plantilla</button></div>
      <div class="tarjeta"><div class="campos"><div class="campo"><label>Archivo de Excel (.xlsx)</label><input type="file" id="ixa" accept=".xlsx,.xls,.ods"></div>
        <div class="campo"><label>Fecha de los saldos e inventario inicial</label><input type="date" id="ixf" value="${esc(fi)}"></div></div>
        <p class="ayuda">El archivo puede tener una o varias hojas: <b>Terceros</b>, <b>Productos</b>, <b>Bancos</b> y <b>Saldos iniciales</b>. El sistema reconoce cada hoja por su nombre y cada columna por su encabezado. Nada se guarda hasta que toque «Importar».</p></div>
      <div id="ixr"></div>`);
    $("#ixpl").onclick = () => intenta(plantilla);
    $("#ixa").onchange = () => intenta(leer);
    $("#ixf").onchange = () => { if ($("#ixa").files[0]) intenta(leer); };
  };

  async function leer() {
    const f = $("#ixa").files[0]; if (!f) return;
    await cargarXLSX();
    const wb = XLSX.read(await f.arrayBuffer(), { type: "array", cellDates: true });
    const datos = { fecha: $("#ixf").value || hoy() };
    for (const n of wb.SheetNames) {
      const k = tipoHoja(n); if (!k || datos[k]) continue;
      const filas = leerHoja(wb.Sheets[n], HOJAS[k]); if (filas) datos[k] = filas;
    }
    if (!ORDEN.some((k) => datos[k])) throw new Error("No encontré hojas de Terceros, Productos, Bancos ni Saldos iniciales. Use la plantilla.");
    LEIDO = revisar(datos); LEIDO.fecha = datos.fecha;
    pintar();
  }

  const ETQ = { nuevo: '<span class="etq v">Se crea</span>', omitir: '<span class="etq a">Se omite</span>', error: '<span class="etq r" style="background:#fde2e2;color:#a40000">Error</span>', ok: '<span class="etq v">✓ Creado</span>', fallo: '<span class="etq r" style="background:#fde2e2;color:#a40000">No se pudo</span>' };
  function pintar() {
    const R = LEIDO; let h = "";
    for (const k of ORDEN) {
      const L = R[k]; if (!L || !L.length) continue;
      const n = L.filter((x) => x.estado === "nuevo").length;
      const cab = { terceros: ["Nombre", "Documento", "Tipo", "Teléfono"], productos: ["Código", "Nombre", "Precio", "IVA"], bancos: ["Banco", "Número", "Tipo", "PUC"], saldos: ["Cuenta", "Nombre", "Débito", "Crédito"] }[k];
      const cel = (x) => k === "terceros" ? [x.body.nombre, x.body.doc, x.body.tipo, x.body.telefono] : k === "productos" ? [x.body.codigo, x.body.nombre, $m(x.body.precio), x.body.iva + "%"]
        : k === "bancos" ? [x.body.nombre, x.body.numero, x.body.tipo, x.body.cuenta] : [x.cod, x.nombre, x.debito ? $m(x.debito) : "", x.credito ? $m(x.credito) : ""];
      h += `<h2>${TITULO[k]} <span class="ayuda">${n} para crear de ${L.length}</span></h2>
        ${puedeHoja(k) ? "" : '<div class="aviso">Su usuario no tiene permiso para importar esta hoja: se omite.</div>'}
        <div class="tabla-env"><table><tr>${cab.map((c) => `<th>${c}</th>`).join("")}<th>Estado</th><th>Nota</th></tr>
        ${L.map((x) => `<tr>${cel(x).map((v) => `<td>${esc(v)}</td>`).join("")}<td>${ETQ[x.estado]}</td><td class="ayuda">${esc(x.nota || "")}</td></tr>`).join("")}</table></div>`;
    }
    const total = ORDEN.reduce((a, k) => a + (puedeHoja(k) ? (R[k] || []).filter((x) => x.estado === "nuevo").length : 0), 0);
    const errores = ORDEN.reduce((a, k) => a + (R[k] || []).filter((x) => x.estado === "error").length, 0);
    h += `${errores ? `<div class="aviso">Hay ${errores} fila(s) con error: no se importan. Corrija el archivo y vuelva a cargarlo, o importe las demás.</div>` : ""}
      ${(R.saldos || []).some((x) => x.estado === "nuevo") ? '<div class="aviso">Los saldos del archivo reemplazan los saldos iniciales de esas mismas cuentas. Las demás cuentas no cambian. La diferencia queda en 310505 Capital.</div>' : ""}
      <div class="acciones"><button class="btn" id="ixok" ${total ? "" : "disabled"}>Importar ${total} registro(s)</button></div>`;
    $("#ixr").innerHTML = h;
    if ($("#ixok")) $("#ixok").onclick = () => intenta(importar);
  }

  async function importar() {
    const R = LEIDO; const b = $("#ixok"); b.disabled = true; b.textContent = "Importando…";
    const hacer = async (k, fn) => {
      if (!R[k] || !puedeHoja(k)) return;
      for (const x of R[k]) { if (x.estado !== "nuevo") continue; try { await fn(x); x.estado = "ok"; x.nota = ""; } catch (e) { x.estado = "fallo"; x.nota = e.message; } }
    };
    await hacer("bancos", async (x) => { const r = await api("bancos", { body: x.body }); x.id = r && r.id; });
    await recargarMaestros();
    await hacer("terceros", (x) => api("terceros", { body: x.body }));
    await hacer("productos", (x) => api("productos", { body: x.body }));
    if (R.saldos && puedeHoja("saldos") && R.saldos.some((x) => x.estado === "nuevo")) {
      try {
        const actual = await api("saldos_iniciales");
        const L = Object.fromEntries((actual.lineas || []).map((l) => [l.clave, { clave: l.clave, debito: l.debito || 0, credito: l.credito || 0 }]));
        const nuevos = {};
        for (const x of R.saldos) {
          if (x.estado !== "nuevo") continue;
          let clave = x.cod;
          if (x.banco) {
            const num = digitos(x.banco.numero ?? x.banco.body?.numero);
            const bb = x.banco.id ? x.banco : (S.m.bancos || []).find((y) => digitos(y.numero) === num && (!x.banco.body || y.nombre === x.banco.body.nombre)) || (S.m.bancos || []).find((y) => digitos(y.numero) === num);
            if (!bb || !bb.id) { x.estado = "fallo"; x.nota = "No encontré la cuenta bancaria creada"; continue; }
            clave = "banco:" + bb.id;
          }
          const n = nuevos[clave] || (nuevos[clave] = { clave, debito: 0, credito: 0 });
          n.debito += x.debito; n.credito += x.credito; x._ok = true;
        }
        Object.assign(L, nuevos);
        await api("saldos_iniciales", { method: "PUT", body: { fecha: R.fecha || actual.fecha, lineas: Object.values(L).filter((l) => l.debito || l.credito) } });
        for (const x of R.saldos) if (x._ok) { x.estado = "ok"; x.nota = ""; }
      } catch (e) { for (const x of R.saldos) if (x.estado === "nuevo") { x.estado = "fallo"; x.nota = e.message; } }
    }
    await recargarMaestros();
    pintar();
    const ok = ORDEN.reduce((a, k) => a + (R[k] || []).filter((x) => x.estado === "ok").length, 0);
    const mal = ORDEN.reduce((a, k) => a + (R[k] || []).filter((x) => x.estado === "fallo").length, 0);
    $("#ixok").remove();
    toast(mal ? `${ok} creados, ${mal} no se pudieron (vea la nota)` : `${ok} registros importados`, !!mal);
  }

  // ---------------------------------------------------------------- botón en las pantallas de siempre
  const boton = () => {
    const h1 = document.querySelector("main h1, #contenido h1, h1"); if (!h1 || document.getElementById("ixbtn")) return;
    const a = document.createElement("a"); a.id = "ixbtn"; a.className = "btn gris"; a.href = "#/importar_excel"; a.textContent = "⬆️ Importar desde Excel"; a.style.marginLeft = "8px";
    const nuevo = document.querySelector("#bnt, #bnp, #bnb");
    if (nuevo) nuevo.after(a); else h1.after(a);
  };
  for (const r of ["terceros", "productos", "bancos"]) {
    const antes = RUTAS[r]; if (!antes) continue;
    RUTAS[r] = async (...a) => { const x = await antes(...a); if ((r === "bancos" ? puede("contab") : puede("maestros"))) boton(); return x; };
  }
  window.IMPORTAR_EXCEL = { revisar, mapear, leerHoja, tipoHoja };   // para pruebas
})();

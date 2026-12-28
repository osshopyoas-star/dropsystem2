// =============================================
// 💰 MOTOR DE FINANZAS (Dropi + pauta)
// Funciones puras: convierten el Excel de Dropi en pedidos
// y calculan Control Diario, Reporte Financiero y Logística.
// Las usa el navegador; se prueban en Node sin navegador.
// =============================================

const num = (v) => {
  if (v === null || v === undefined || v === "") return 0;
  if (typeof v === "number") return Number.isFinite(v) ? v : 0;
  const n = Number(String(v).replace(/[^\d.,-]/g, "").replace(/\.(?=\d{3}\b)/g, "").replace(",", "."));
  return Number.isFinite(n) ? n : 0;
};
const txt = (v) => (v === null || v === undefined ? "" : String(v).trim());
const sinTildes = (s) => txt(s).normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase();

// "30-09-2026" o "30/09/2026 16:51" → "2026-09-30" (y la hora aparte)
export function fechaISO(v) {
  if (v === null || v === undefined || v === "") return "";
  if (typeof v === "number") {   // fecha guardada como número de Excel
    const d = new Date(Math.round((v - 25569) * 864e5));
    return d.toISOString().slice(0, 10);
  }
  const m = txt(v).match(/(\d{1,4})[-/](\d{1,2})[-/](\d{1,4})/);
  if (!m) return "";
  const [a, b, c] = [m[1], m[2], m[3]];
  const [y, mo, d] = a.length === 4 ? [a, b, c] : [c, b, a];
  return `${y.padStart(4, "20")}-${mo.padStart(2, "0")}-${d.padStart(2, "0")}`;
}
const horaDe = (v) => txt(v).match(/(\d{1,2}):(\d{2})/)?.[0]?.padStart(5, "0") || "";

// ---------- Columnas del Excel de Dropi ----------
const COLUMNAS = {
  ordenId: ["ID"],
  fecha: ["FECHA"],
  hora: ["HORA"],
  guia: ["NUMERO GUIA"],
  estatus: ["ESTATUS"],
  tipoEnvio: ["TIPO DE ENVIO"],
  departamento: ["DEPARTAMENTO DESTINO"],
  ciudad: ["CIUDAD DESTINO"],
  transportadora: ["TRANSPORTADORA"],
  total: ["TOTAL DE LA ORDEN", "VALOR DE COMPRA EN PRODUCTOS"],
  ganancia: ["GANANCIA"],
  flete: ["PRECIO FLETE"],
  costoDevolucion: ["COSTO DEVOLUCION FLETE"],
  comision: ["COMISION"],
  proveedor: ["PRECIO PROVEEDOR X CANTIDAD", "TOTAL EN PRECIOS DE PROVEEDOR"],
  productoId: ["PRODUCTO ID"],
  sku: ["SKU"],
  variacionId: ["VARIACION ID"],
  producto: ["PRODUCTO"],
  variacion: ["VARIACION"],
  cantidad: ["CANTIDAD"],
  categoria: ["CATEGORIAS"],
  novedad: ["NOVEDAD"],
  novedadSolucionada: ["FUE SOLUCIONADA LA NOVEDAD"],
  fechaNovedad: ["FECHA DE NOVEDAD"],
  horaNovedad: ["HORA DE NOVEDAD"],
  fechaSolucion: ["FECHA DE SOLUCION"],
  horaSolucion: ["HORA DE SOLUCION"],
  ultimoMovimiento: ["ULTIMO MOVIMIENTO"],
  conceptoMovimiento: ["CONCEPTO ULTIMO MOVIMIENTO"],
  fechaUltMov: ["FECHA DE ULTIMO MOVIMIENTO"],
  horaUltMov: ["HORA DE ULTIMO MOVIMIENTO"],
  tags: ["TAGS"],
  fechaGuia: ["FECHA GUIA GENERADA", "FECHA GENERACION DE GUIA"],
  fechaCancelacion: ["FECHA DE CANCELACION"]
};
// Columnas con datos del cliente: NUNCA se leen ni se guardan
// (nombre, teléfono, email, identificación, dirección, notas, facturación)

/** Convierte las filas del Excel en pedidos (una línea por producto). */
export function leerReporteDropi(filas) {
  if (!Array.isArray(filas) || filas.length < 2) throw new Error("El Excel está vacío");
  const enc = filas[0].map(sinTildes);
  const idx = {};
  for (const [campo, nombres] of Object.entries(COLUMNAS)) {
    idx[campo] = nombres.map(n => enc.indexOf(sinTildes(n))).find(i => i >= 0) ?? -1;
  }
  if (idx.ordenId < 0 || idx.estatus < 0 || idx.fecha < 0) {
    throw new Error("Este Excel no parece un reporte de órdenes de Dropi (faltan ID, FECHA o ESTATUS)");
  }
  const conProductos = idx.producto >= 0;
  const leer = (f, campo) => (idx[campo] >= 0 ? f[idx[campo]] : null);

  const lineas = [];
  for (const f of filas.slice(1)) {
    const ordenId = txt(leer(f, "ordenId"));
    if (!ordenId) continue;
    const fecha = fechaISO(leer(f, "fecha"));
    if (!fecha) continue;
    lineas.push({
      ordenId,
      fecha,
      hora: horaDe(leer(f, "hora")),
      guia: txt(leer(f, "guia")).slice(0, 60),
      estatus: txt(leer(f, "estatus")).toUpperCase().slice(0, 60),
      tipoEnvio: txt(leer(f, "tipoEnvio")).toUpperCase(),
      departamento: txt(leer(f, "departamento")).toUpperCase().slice(0, 60),
      ciudad: txt(leer(f, "ciudad")).toUpperCase().slice(0, 80),
      transportadora: txt(leer(f, "transportadora")).toUpperCase().slice(0, 60),
      total: num(leer(f, "total")),
      ganancia: leer(f, "ganancia") === null || leer(f, "ganancia") === "" ? null : num(leer(f, "ganancia")),
      flete: num(leer(f, "flete")),
      costoDevolucion: num(leer(f, "costoDevolucion")),
      comision: num(leer(f, "comision")),
      proveedor: num(leer(f, "proveedor")),
      productoId: txt(leer(f, "productoId")) || (conProductos ? "" : "sin-producto"),
      sku: txt(leer(f, "sku")).slice(0, 60),
      variacionId: txt(leer(f, "variacionId")),
      producto: (txt(leer(f, "producto")) || (conProductos ? "Sin nombre" : "Pedido (Excel sin productos)")).slice(0, 200),
      variacion: txt(leer(f, "variacion")).slice(0, 100),
      cantidad: Math.max(1, num(leer(f, "cantidad")) || 1),
      categoria: txt(leer(f, "categoria")).slice(0, 80),
      novedad: txt(leer(f, "novedad")).slice(0, 200),
      novedadSolucionada: sinTildes(leer(f, "novedadSolucionada")) === "SI",
      fechaNovedad: fechaISO(leer(f, "fechaNovedad")),
      horaNovedad: horaDe(leer(f, "horaNovedad")),
      fechaSolucion: fechaISO(leer(f, "fechaSolucion")),
      horaSolucion: horaDe(leer(f, "horaSolucion")),
      ultimoMovimiento: txt(leer(f, "ultimoMovimiento") || leer(f, "conceptoMovimiento")).slice(0, 120),
      fechaUltMov: fechaISO(leer(f, "fechaUltMov")),
      horaUltMov: horaDe(leer(f, "horaUltMov")),
      tags: txt(leer(f, "tags")).replace(/^,/, "").slice(0, 120),
      fechaGuia: fechaISO(leer(f, "fechaGuia")),
      fechaCancelacion: fechaISO(leer(f, "fechaCancelacion"))
    });
  }
  return { lineas, conProductos, ordenes: new Set(lineas.map(l => l.ordenId)).size };
}

// ---------- Estados ----------
// entregado · devolucion · cancelado · novedad · transito · pendiente · (reemplazada: no cuenta)
export function grupoEstado(linea) {
  const s = sinTildes(linea.estatus);
  if (s.includes("REEMPLAZ")) return "reemplazada";
  if (s.includes("CANCELAD")) return "cancelado";
  if (s.includes("ENTREGAD")) return "entregado";
  if (s.includes("DEVOLUCI") || s.includes("DEVUELT") || s.includes("RECHAZAD")) return "devolucion";
  if (s.includes("PENDIENTE")) return "pendiente";
  if (s.includes("NOVEDAD") && !s.includes("SOLUCIONADA")) return "novedad";
  if (s.includes("GUIA_GENERADA") || s.includes("GUIA GENERADA") || s.includes("PREPARADO")) return "transito";
  return "transito";
}
const novedadActiva = (l, g = grupoEstado(l)) => g === "novedad" || (g === "transito" && !!l.novedad && !l.novedadSolucionada);

export const NOMBRE_GRUPO = {
  entregado: "Entregados", devolucion: "Devoluciones", cancelado: "Cancelados",
  novedad: "Novedades", transito: "En tránsito", pendiente: "Pendiente confirmación"
};

// Agrupa las líneas por pedido (una orden puede traer varios productos)
export function porOrden(lineas) {
  const m = new Map();
  for (const l of lineas) {
    if (grupoEstado(l) === "reemplazada") continue;
    let o = m.get(l.ordenId);
    if (!o) {
      o = { ...l, lineas: [], total: 0, ganancia: 0, gananciaNula: true, flete: 0, costoDevolucion: 0, proveedor: 0, cantidad: 0 };
      m.set(l.ordenId, o);
    }
    o.lineas.push(l);
    o.total += l.total; o.flete += l.flete; o.costoDevolucion += l.costoDevolucion; o.proveedor += l.proveedor; o.cantidad += l.cantidad;
    if (l.ganancia !== null) { o.ganancia += l.ganancia; o.gananciaNula = false; }
  }
  return [...m.values()].map(o => ({ ...o, grupo: grupoEstado(o) }));
}

// ---------- Productos y grupos ----------
// grupos: [{ id, nombre, ids: [productoId...] }] → los productos del grupo cuentan juntos
export function claveProducto(productoId, grupos = []) {
  const g = grupos.find(x => (x.ids || []).map(String).includes(String(productoId)));
  return g ? `g:${g.id}` : `p:${productoId}`;
}

export function nombresProductos(lineas, grupos = []) {
  const m = new Map();
  for (const l of lineas) {
    const k = claveProducto(l.productoId, grupos);
    if (!m.has(k)) {
      const g = grupos.find(x => `g:${x.id}` === k);
      m.set(k, { clave: k, nombre: g ? g.nombre : l.producto, productoIds: new Set(), pedidos: 0 });
    }
    m.get(k).productoIds.add(String(l.productoId));
  }
  return m;
}

const prom = (arr) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0);

// =============================================
// CONTROL DIARIO (como la hoja de Master Escala)
// efectivas = (pedidos − cancelados) × (1 − %dev)
// flete c/dev = flete ÷ (1 − %dev)
// CPA de equilibrio = precio − proveedor − flete c/dev
// CPA = gasto ÷ efectivas · util x prod = equilibrio − CPA · utilidad = util x prod × efectivas
// =============================================
export function filaControl({ pedidos, cancelados, devPct, precio, proveedor, fleteBase, meta = 0, tiktok = 0 }) {
  const dev = Math.min(95, Math.max(0, Number(devPct) || 0)) / 100;
  const efectivas = Math.max(0, (pedidos - cancelados) * (1 - dev));
  const fleteDev = fleteBase / (1 - dev);
  const equilibrio = precio - proveedor - fleteDev;
  const gasto = (Number(meta) || 0) + (Number(tiktok) || 0);
  const cpa = efectivas > 0 ? gasto / efectivas : null;
  const utilProd = cpa === null ? equilibrio : equilibrio - cpa;
  const utilidad = efectivas > 0 ? utilProd * efectivas : -gasto;
  return {
    efectivas, fleteDev, equilibrio, gasto, cpa, utilProd, utilidad,
    roi: gasto > 0 ? utilidad / gasto : null,
    pctCanc: pedidos > 0 ? cancelados / pedidos * 100 : 0
  };
}

/**
 * lineas: pedidos de Dropi · pauta: { "AAAA-MM-DD|clave": { meta, tiktok, devPct, tipo } }
 * Devuelve filas por día y producto.
 */
export function controlDiario(lineas, { desde, hasta, grupos = [], pauta = {}, devPct = 25, historial = null, cancDefecto = null, fleteDefecto = null, cancTodos = null } = {}) {
  const filas = new Map();
  const nombres = nombresProductos(lineas, grupos);
  // Precio, costo y flete de cada producto en sus pedidos (para los días en que escribes las unidades a mano sin pedidos)
  let promedios = null;
  const promedioDe = (clave) => {
    if (!promedios) {
      promedios = new Map();
      for (const l of historial || lineas) {
        if (grupoEstado(l) === "reemplazada") continue;
        const k = claveProducto(l.productoId, grupos);
        const a = promedios.get(k) || { precios: [], prov: [], fletes: [] };
        const c = Math.max(1, Number(l.cantidad) || 1);
        if (l.total > 0) a.precios.push(l.total / c);
        if (l.proveedor > 0) a.prov.push(l.proveedor / c);
        if (l.flete > 0) a.fletes.push(l.flete);
        promedios.set(k, a);
      }
    }
    return promedios.get(clave) || null;
  };
  // Último valor que escribiste a mano para un producto antes de una fecha (costo por unidad o precio de venta)
  const anterior = (campo, clave, fecha) => {
    let mejor = null;
    for (const [k, p] of Object.entries(pauta)) {
      const [fe, cl] = k.split("|");
      if (cl !== clave || fe >= fecha || p[campo] === undefined || p[campo] === null || p[campo] === "") continue;
      if (!mejor || fe > mejor.fe) mejor = { fe, v: Math.max(0, Number(p[campo]) || 0) };
    }
    return mejor ? mejor.v : null;
  };
  const costoAnterior = (clave, fecha) => anterior("provUnit", clave, fecha);
  for (const l of lineas) {
    const g = grupoEstado(l);
    if (g === "reemplazada") continue;
    if ((desde && l.fecha < desde) || (hasta && l.fecha > hasta)) continue;
    const clave = claveProducto(l.productoId, grupos);
    const k = `${l.fecha}|${clave}`;
    if (!filas.has(k)) filas.set(k, { fecha: l.fecha, clave, nombre: nombres.get(clave)?.nombre || l.producto, ordenes: new Set(), canceladas: new Set(), sinConfirmar: new Set(), uds: 0, precios: [], proveedores: [], fletes: [], soloShopify: true });
    const f = filas.get(k);
    if (l.fuente !== "shopify") f.soloShopify = false;
    f.ordenes.add(l.ordenId);
    f.uds += l.cantidad;
    if (g === "cancelado") f.canceladas.add(l.ordenId);
    if (g === "pendiente") f.sinConfirmar.add(l.ordenId);
    if (l.total > 0) f.precios.push(l.total);
    if (l.proveedor > 0) f.proveedores.push(l.proveedor);
    if (l.flete > 0) f.fletes.push(l.flete);
  }
  // Días con pauta pero sin pedidos (testeo fallido)
  for (const [k, p] of Object.entries(pauta)) {
    const [fecha, clave] = k.split("|");
    if ((desde && fecha < desde) || (hasta && fecha > hasta) || filas.has(k)) continue;
    if (!(Number(p.meta) > 0 || Number(p.tiktok) > 0 || p.fallido || Number(p.uds) > 0)) continue;
    filas.set(k, { fecha, clave, nombre: p.nombre || nombres.get(clave)?.nombre || "Producto", ordenes: new Set(), canceladas: new Set(), sinConfirmar: new Set(), uds: 0, precios: [], proveedores: [], fletes: [], fallido: true });
  }

  return [...filas.values()].map(f => {
    const p = pauta[`${f.fecha}|${f.clave}`] || {};
    const d = p.devPct !== undefined && p.devPct !== null && p.devPct !== "" ? Number(p.devPct) : devPct;
    // Lo que escribiste a mano en el Control Diario: unidades y % de cancelados
    const tiene = (v) => v !== undefined && v !== null && v !== "";
    const udsAj = tiene(p.uds) ? Math.max(0, Number(p.uds) || 0) : null;
    const cancAj = tiene(p.cancPct) ? Math.min(100, Math.max(0, Number(p.cancPct) || 0)) : null;
    // Sin pedidos pero escribiste unidades: cada unidad cuenta como un pedido, con el precio, costo y flete promedio del producto
    const manual = f.ordenes.size === 0 && udsAj > 0;
    const h = manual ? promedioDe(f.clave) : null;
    const pedidos = manual ? udsAj : f.ordenes.size;
    // Si cambias las unidades, el costo del proveedor cambia en la misma proporción
    const factorUds = !manual && udsAj !== null && f.uds > 0 ? udsAj / f.uds : 1;
    const udsFinal = udsAj !== null ? udsAj : f.uds;
    let proveedor = manual ? prom(h?.prov || []) : prom(f.proveedores) * factorUds;
    // Costo del proveedor por unidad escrito a mano: el de este día o, si Dropi no trae costo, el último que escribiste para este producto
    let provUnit = tiene(p.provUnit) ? Math.max(0, Number(p.provUnit) || 0) : null, provHeredado = false;
    if (provUnit === null && !(proveedor > 0)) {
      const previo = costoAnterior(f.clave, f.fecha);
      if (previo !== null) { provUnit = previo; provHeredado = true; }
    }
    if (provUnit !== null && pedidos > 0) proveedor = provUnit * Math.max(udsFinal, pedidos) / pedidos;
    // Precio de venta por pedido escrito a mano (ventas por WhatsApp u otros que no pasan por Shopify)
    let precio = manual ? prom(h?.precios || []) : prom(f.precios);
    let precioAj = tiene(p.precioVenta) ? Math.max(0, Number(p.precioVenta) || 0) : null, precioHeredado = false;
    if (precioAj === null && !(precio > 0)) {
      const previo = anterior("precioVenta", f.clave, f.fecha);
      if (previo !== null) { precioAj = previo; precioHeredado = true; }
    }
    if (precioAj !== null) precio = precioAj;
    // Pedidos sin datos de Dropi (Shopify, WhatsApp a mano): usan el % de cancelados y el flete promedio de tu tienda
    const sinDropi = manual || (f.soloShopify && f.ordenes.size > 0);
    // El % de cancelados de tu tienda (si lo pusiste) va en todos los productos; si no, solo en los pedidos sin datos de Dropi
    const pctTienda = tiene(cancTodos) ? cancTodos : sinDropi ? cancDefecto : null;
    const cancUsar = cancAj !== null ? cancAj : tiene(pctTienda) ? Math.min(100, Math.max(0, Number(pctTienda) || 0)) : null;
    let fleteBase = manual ? prom(h?.fletes || []) : prom(f.fletes);
    const fleteTienda = !(fleteBase > 0) && Number(fleteDefecto) > 0;
    if (fleteTienda) fleteBase = Number(fleteDefecto);
    const base = {
      pedidos, cancelados: cancUsar !== null ? Math.round(pedidos * cancUsar / 10) / 10 : f.canceladas.size, devPct: d,
      precio,
      proveedor,
      fleteBase,
      meta: Number(p.meta) || 0, tiktok: Number(p.tiktok) || 0
    };
    return {
      fecha: f.fecha, clave: f.clave, nombre: f.nombre, tipo: p.tipo || "testeo", fallido: !!f.fallido && !manual, manual, sinPrecio: manual && !(h?.precios || []).length && !tiene(p.precioVenta),
      sinConfirmar: f.sinConfirmar.size, uds: udsFinal, udsEditado: udsAj !== null, cancEditado: cancAj !== null,
      provEditado: provUnit !== null && !provHeredado, provHeredado, precioEditado: precioAj !== null && !precioHeredado, precioHeredado, cancTienda: cancAj === null && cancUsar !== null, fleteTienda, provUnidad: pedidos > 0 && udsFinal > 0 ? proveedor * pedidos / Math.max(udsFinal, pedidos) : (provUnit || 0), ...base, ...filaControl(base),
      ...(cancUsar !== null ? { pctCanc: cancUsar } : {})
    };
  }).sort((a, b) => a.fecha.localeCompare(b.fecha) || b.pedidos - a.pedidos || a.nombre.localeCompare(b.nombre));
}

export function totalesControl(filas) {
  const t = { pedidos: 0, uds: 0, cancelados: 0, efectivas: 0, meta: 0, tiktok: 0, gasto: 0, utilidad: 0 };
  for (const f of filas) for (const k of Object.keys(t)) t[k] += Number(f[k]) || 0;
  t.roi = t.gasto > 0 ? t.utilidad / t.gasto : null;
  t.cpa = t.efectivas > 0 ? t.gasto / t.efectivas : null;
  t.pctCanc = t.pedidos ? t.cancelados / t.pedidos * 100 : 0;
  return t;
}

// =============================================
// REPORTE FINANCIERO (lo que entra a la wallet)
// =============================================
// =============================================
// COSTOS OPERATIVOS (Shopify, Releasit, IA, edición, salarios...) por mes
// costos: [{ mes: "2026-09", desc, valor, moneda }]. Cada mes se reparte por días:
// si miras solo una parte del mes, cuenta la parte de esos días (completos = meses enteros).
// convertir(valor, moneda) pasa cada valor a la moneda del país.
// =============================================
const diasDelMes = (mes) => new Date(Date.UTC(+mes.slice(0, 4), +mes.slice(5, 7), 0)).getUTCDate();
export function mesesEntre(desde, hasta) {
  if (!desde || !hasta || desde > hasta) return [];
  const out = [];
  let [y, m] = [+desde.slice(0, 4), +desde.slice(5, 7)];
  const fin = hasta.slice(0, 7);
  while (out.length < 36) {
    const mes = `${y}-${String(m).padStart(2, "0")}`;
    out.push(mes);
    if (mes >= fin) break;
    if (++m > 12) { m = 1; y++; }
  }
  return out;
}
export function costosPeriodo(costos = [], { desde, hasta, completos = false, convertir = (v) => v } = {}) {
  const meses = mesesEntre(desde, hasta).map(mes => {
    const dm = diasDelMes(mes);
    const ini = desde > `${mes}-01` ? +desde.slice(8, 10) : 1;
    const fin = hasta < `${mes}-${dm}` ? +hasta.slice(8, 10) : dm;
    const dias = completos ? dm : Math.max(0, fin - ini + 1);
    const delMes = costos.filter(c => c.mes === mes).reduce((a, c) => a + (Number(convertir(Number(c.valor) || 0, c.moneda)) || 0), 0);
    return { mes, dias, diasMes: dm, delMes, cuenta: delMes * dias / dm };
  });
  return { total: meses.reduce((a, x) => a + x.cuenta, 0), meses };
}

// cancManual: pedidos que cancelaste antes de pasarlos a Dropi (suman a pedidos y a cancelados; no salieron, así que no cambian la tasa de entrega)
export function reporteFinanciero(lineas, { desde, hasta, clave = "", grupos = [], gastoMeta = 0, gastoTiktok = 0, costosOperativos = 0, referenciaEntrega = 70, cancManual = 0 } = {}) {
  const extraCanc = Math.max(0, Math.round(Number(cancManual) || 0));
  const sel = lineas.filter(l => (!desde || l.fecha >= desde) && (!hasta || l.fecha <= hasta) && (!clave || claveProducto(l.productoId, grupos) === clave));
  const ordenes = porOrden(sel);
  const cuenta = (g) => ordenes.filter(o => o.grupo === g);
  const entregados = cuenta("entregado"), devoluciones = cuenta("devolucion"), cancelados = cuenta("cancelado"),
    pendientes = cuenta("pendiente"), novedades = ordenes.filter(o => novedadActiva(o, o.grupo)),
    transito = ordenes.filter(o => (o.grupo === "transito" || o.grupo === "novedad") && !novedadActiva(o, o.grupo));
  const despachados = ordenes.filter(o => !["cancelado", "pendiente"].includes(o.grupo));
  const suma = (arr, k) => arr.reduce((a, o) => a + (Number(o[k]) || 0), 0);

  const ingreso = suma(entregados, "total");
  const costoProductos = suma(entregados, "proveedor");
  const fletesEntregados = suma(entregados, "flete");
  const costoDevoluciones = suma(devoluciones, "costoDevolucion");
  const valorEntregado = entregados.reduce((a, o) => a + (o.gananciaNula ? o.total - o.proveedor - o.flete - o.comision : o.ganancia), 0);
  const gananciaBruta = valorEntregado - costoDevoluciones;
  const publicidad = (Number(gastoMeta) || 0) + (Number(gastoTiktok) || 0);
  const operativos = Math.max(0, Number(costosOperativos) || 0);
  const gananciaNeta = gananciaBruta - publicidad - operativos;

  // Proyección: si de los que siguen rodando se entrega el X%
  const rodando = [...transito, ...novedades];
  const p = Math.min(100, Math.max(0, Number(referenciaEntrega) || 0)) / 100;
  // Lo que deja cada pedido rodando si se entrega, y lo que cuesta si se devuelve
  // (el costo real de devolución que ya te cobró Dropi en el periodo; si aún no hay, el flete de ida)
  const devPromReal = prom(devoluciones.map(o => o.costoDevolucion).filter(x => x > 0));
  const G = rodando.reduce((a, o) => a + (o.total - o.proveedor - o.flete), 0);
  const F = rodando.reduce((a, o) => a + (devPromReal || o.flete), 0);
  const ventaRodando = rodando.reduce((a, o) => a + o.total, 0);
  const ganaRodando = G * p;
  const pierdeRodando = F * (1 - p);
  const cerrados = entregados.length + devoluciones.length;
  const tasaCerrada = cerrados ? entregados.length / cerrados * 100 : null;
  const escenario = (pp) => {
    const gana = G * pp, pierde = F * (1 - pp), neta = gananciaNetaBase(pp);
    const venta = ingreso + ventaRodando * pp;
    return { pct: Math.round(pp * 1000) / 10, seEntregan: Math.round(rodando.length * pp), seDevuelven: rodando.length - Math.round(rodando.length * pp), gana, pierde, neta, margen: venta > 0 ? neta / venta * 100 : 0 };
  };

  function gananciaNetaBase(pp) { return gananciaNeta + G * pp - F * (1 - pp); }
  const pActual = (tasaCerrada ?? (Number(referenciaEntrega) || 0)) / 100;
  // Lo que se lleva cada peso que entra por lo entregado
  const otros = Math.max(0, ingreso - costoProductos - fletesEntregados - valorEntregado);   // comisiones y descuentos de Dropi

  const fletes = despachados.map(o => o.flete).filter(x => x > 0).sort((a, b) => a - b);
  const porDia = {};
  for (const o of ordenes) porDia[o.fecha] = (porDia[o.fecha] || 0) + 1;

  const cobro = (recaudo) => {
    const os = ordenes.filter(o => (o.tipoEnvio || "CON RECAUDO").includes("SIN") !== recaudo);
    const g = (x) => os.filter(o => o.grupo === x).length;
    const ent = os.filter(o => o.grupo === "entregado");
    return {
      pedidos: os.length, entregados: g("entregado"), devoluciones: g("devolucion"), cancelados: g("cancelado"),
      transito: os.filter(o => (o.grupo === "transito" || o.grupo === "novedad") && !novedadActiva(o, o.grupo)).length, novedades: os.filter(o => novedadActiva(o, o.grupo)).length,
      facturado: suma(os.filter(o => !["cancelado", "pendiente"].includes(o.grupo)), "total"),
      ganancia: ent.reduce((a, o) => a + (o.gananciaNula ? o.total - o.proveedor - o.flete : o.ganancia), 0)
    };
  };

  return {
    pedidos: ordenes.length + extraCanc, despachados: despachados.length, cancManual: extraCanc, canceladosDropi: cancelados.length,
    entregados: entregados.length, devoluciones: devoluciones.length, cancelados: cancelados.length + extraCanc,
    pendientes: pendientes.length, transito: transito.length, novedades: novedades.length,
    tasaEntrega: despachados.length ? entregados.length / despachados.length * 100 : 0,
    facturado: suma(despachados, "total"),
    ingreso, costoProductos, fletesEntregados, costoDevoluciones, valorEntregado, gananciaBruta,
    gastoMeta: Number(gastoMeta) || 0, gastoTiktok: Number(gastoTiktok) || 0, publicidad, operativos, gananciaNeta,
    margenNeto: ingreso > 0 ? gananciaNeta / ingreso * 100 : 0,
    margenBruto: ingreso > 0 ? gananciaBruta / ingreso * 100 : 0,
    proyeccion: {
      rodando: rodando.length, referencia: p * 100,
      seEntregan: Math.round(rodando.length * p), seDevuelven: rodando.length - Math.round(rodando.length * p),
      gana: ganaRodando, pierde: pierdeRodando, netaFinal: gananciaNeta + ganaRodando - pierdeRodando
    },
    // Tres escenarios de lo que sigue rodando: se entrega todo · tu tasa real (entregados ÷ cerrados) · se devuelve todo
    escenarios: rodando.length ? {
      tasaCerrada, rodando: rodando.length, ventaRodando,
      optimista: escenario(1), actual: escenario(pActual), pesimista: escenario(0)
    } : null,
    desglose: { ingreso, producto: costoProductos, flete: fletesEntregados, otros, devoluciones: costoDevoluciones, publicidad, operativos, neta: gananciaNeta },
    fletes: {
      envios: fletes.length, promedio: prom(fletes), min: fletes[0] || 0, max: fletes[fletes.length - 1] || 0,
      mediana: fletes.length ? fletes[Math.floor(fletes.length / 2)] : 0,
      devolucionPromedio: prom(devoluciones.map(o => o.costoDevolucion).filter(x => x > 0))
    },
    porDia: Object.entries(porDia).sort(([a], [b]) => a.localeCompare(b)),
    cobro: { contraEntrega: cobro(true), prepagado: cobro(false) }
  };
}

// =============================================
// RENTABILIDAD POR PRODUCTO: venta, costos, pauta, utilidad, margen, ticket, CPA y ROAS
// pauta: lista de { fecha, clave, meta, tiktok } (lo del Control Diario)
// =============================================
// nombreDe(clave): nombre de los productos que no tienen pedidos en el periodo (creados a mano, de Shopify o uniones)
export function rentabilidadProductos(lineas, { desde, hasta, grupos = [], pauta = [], nombreDe = null } = {}) {
  const sel = lineas.filter(l => (!desde || l.fecha >= desde) && (!hasta || l.fecha <= hasta));
  const nombres = nombresProductos(sel, grupos);
  let todos = null;
  // Producto con pauta pero sin pedidos en el periodo: su nombre sale de los pedidos de otras fechas, de la pauta o de la lista de productos
  const nombreSinPedidos = (x) => {
    todos ||= nombresProductos(lineas, grupos);
    const n = todos.get(x.clave)?.nombre || String(x.nombre || "").trim() || (nombreDe ? nombreDe(x.clave) : "");
    return n && n !== "Producto" ? n : `Producto sin pedidos (${String(x.clave).slice(0, 24)})`;
  };
  const m = new Map();
  const fila = (k, nombre) => {
    if (!m.has(k)) m.set(k, { clave: k, nombre, ordenes: new Set(), ent: new Set(), dev: new Set(), can: new Set(), rod: new Set(), venta: 0, producto: 0, flete: 0, otros: 0, devoluciones: 0, bruta: 0, pauta: 0 });
    return m.get(k);
  };
  for (const l of sel) {
    const g = grupoEstado(l);
    if (g === "reemplazada") continue;
    const k = claveProducto(l.productoId, grupos);
    const f = fila(k, nombres.get(k)?.nombre || l.producto);
    f.ordenes.add(l.ordenId);
    if (g === "entregado") {
      f.ent.add(l.ordenId);
      const gan = l.ganancia ?? (l.total - l.proveedor - l.flete);
      f.venta += l.total; f.producto += l.proveedor; f.flete += l.flete;
      f.otros += Math.max(0, l.total - l.proveedor - l.flete - gan);
      f.bruta += gan;
    } else if (g === "devolucion") { f.dev.add(l.ordenId); f.devoluciones += l.costoDevolucion; f.bruta -= l.costoDevolucion; }
    else if (g === "cancelado") f.can.add(l.ordenId);
    else if (g !== "pendiente") f.rod.add(l.ordenId);
  }
  for (const x of pauta || []) {
    if ((desde && x.fecha < desde) || (hasta && x.fecha > hasta) || !x.clave) continue;
    const g = (Number(x.meta) || 0) + (Number(x.tiktok) || 0);
    if (!g) continue;
    const f = m.get(x.clave) || fila(x.clave, nombres.get(x.clave)?.nombre || nombreSinPedidos(x));
    f.pauta += g;
  }
  const calc = (f) => {
    const pedidos = f.ordenes.size, entregados = f.ent.size, neta = f.bruta - f.pauta;
    return {
      clave: f.clave, nombre: f.nombre, pedidos, entregados, devueltos: f.dev.size, cancelados: f.can.size, rodando: f.rod.size,
      venta: f.venta, producto: f.producto, flete: f.flete, otros: f.otros, devoluciones: f.devoluciones, pauta: f.pauta,
      bruta: f.bruta, neta,
      margen: f.venta > 0 ? neta / f.venta * 100 : null,
      ticket: entregados ? f.venta / entregados : null,
      cpa: f.pauta && pedidos ? f.pauta / pedidos : null,                 // lo que te cuesta cada pedido en pauta
      cpaReal: f.pauta && entregados ? f.pauta / entregados : null,       // lo que te cuesta cada pedido ENTREGADO
      roas: f.pauta ? f.venta / f.pauta : null                            // ventas entregadas por cada peso de pauta
    };
  };
  const filas = [...m.values()].map(calc).filter(r => r.pedidos || r.pauta).sort((a, b) => b.neta - a.neta);
  const t = filas.reduce((a, r) => {
    for (const k of ["pedidos", "entregados", "devueltos", "cancelados", "rodando", "venta", "producto", "flete", "otros", "devoluciones", "pauta", "bruta", "neta"]) a[k] = (a[k] || 0) + r[k];
    return a;
  }, {});
  const total = {
    ...t, nombre: "Total",
    margen: t.venta > 0 ? t.neta / t.venta * 100 : null, ticket: t.entregados ? t.venta / t.entregados : null,
    cpa: t.pauta && t.pedidos ? t.pauta / t.pedidos : null, cpaReal: t.pauta && t.entregados ? t.pauta / t.entregados : null,
    roas: t.pauta ? t.venta / t.pauta : null
  };
  return { filas, total };
}

// =============================================
// PRUEBA SOCIAL CON NÚMEROS REALES (para la landing): pedidos entregados y ciudades, de tus Excel de Dropi
// dropiId: el producto del proyecto (con su grupo, si lo agrupaste en Finanzas). Nada de datos de clientes.
// =============================================
export function numerosReales(lineas, { dropiId = "", grupos = [] } = {}) {
  const cuenta = (sel) => {
    const ent = porOrden(sel).filter(o => o.grupo === "entregado");
    const fechas = ent.map(o => o.fecha).filter(Boolean).sort();
    return {
      entregados: ent.length,
      ciudades: new Set(ent.map(o => sinTildes(o.ciudad)).filter(Boolean)).size,
      departamentos: new Set(ent.map(o => sinTildes(o.departamento)).filter(Boolean)).size,
      desde: fechas[0] || null, hasta: fechas[fechas.length - 1] || null
    };
  };
  const id = String(dropiId || "").trim();
  let producto = null;
  if (id) {
    const clave = claveProducto(id, grupos);
    const sel = lineas.filter(l => claveProducto(l.productoId, grupos) === clave);
    producto = sel.length ? cuenta(sel) : null;
  }
  return { tienda: cuenta(lineas), producto };
}
// Tus % reales para la Calculadora: cancelados sobre pedidos, devoluciones sobre los que ya cerraron (entregados + devueltos) y el flete promedio
export function tasasReales(lineas, { dropiId = "", grupos = [] } = {}) {
  const calc = (sel) => {
    const os = porOrden(sel);
    const n = (g) => os.filter(o => o.grupo === g).length;
    const ent = n("entregado"), dev = n("devolucion"), can = n("cancelado"), cerrados = ent + dev;
    const fletes = os.filter(o => !["cancelado", "pendiente"].includes(o.grupo)).map(o => o.flete).filter(x => x > 0);
    // Unidades por pedido (sin cancelados): cuántos ya llevan 2 o más, y si se entregan igual de bien
    const validos = os.filter(o => o.grupo !== "cancelado");
    const uds = (o) => Math.max(1, Number(o.cantidad) || 1);
    const entrega = (arr) => { const e = arr.filter(o => o.grupo === "entregado").length, d = arr.filter(o => o.grupo === "devolucion").length; return e + d >= 5 ? e / (e + d) * 100 : null; };
    const uno = validos.filter(o => uds(o) === 1), dos = validos.filter(o => uds(o) === 2), tres = validos.filter(o => uds(o) >= 3);
    return {
      pedidos: os.length, cancelados: can, entregados: ent, devoluciones: dev, cerrados,
      canceladosPct: os.length ? can / os.length * 100 : null,
      devolucionesPct: cerrados ? dev / cerrados * 100 : null,
      flete: fletes.length ? fletes.reduce((a, b) => a + b, 0) / fletes.length : null,
      unidades: {
        pedidos: validos.length, uno: uno.length, dos: dos.length, tresMas: tres.length,
        variosPct: validos.length ? (dos.length + tres.length) / validos.length * 100 : null,
        entregaUno: entrega(uno), entregaVarios: entrega([...dos, ...tres]),
        promedio: validos.length ? validos.reduce((a, o) => a + uds(o), 0) / validos.length : null
      }
    };
  };
  const id = String(dropiId || "").trim();
  const clave = id ? claveProducto(id, grupos) : "";
  const delProducto = id ? lineas.filter(l => claveProducto(l.productoId, grupos) === clave) : [];
  return { tienda: calc(lineas), producto: delProducto.length ? calc(delProducto) : null };
}

// "+5.500": redondeado hacia ABAJO para que siempre sea verdad
export function cifraPrueba(n) {
  const v = Math.floor(Number(n) || 0);
  if (v < 100) return v;
  const paso = v >= 10000 ? 1000 : v >= 1000 ? 100 : 10;
  return Math.floor(v / paso) * paso;
}

// =============================================
// EDITAR UN REPORTE GUARDADO: cambiar la publicidad por producto y los costos operativos
// sin volver a leer los pedidos. datos = { r, op, rent, costos, pautaProd }.
// pautaProd: { clave: { meta, tiktok } } · otros: { meta, tiktok } (pauta que no es de un producto)
// costos: los del periodo; cada mes cuenta los mismos días que cuando se guardó (op.meses).
// =============================================
const rentDerivados = (f) => ({
  ...f, neta: f.bruta - f.pauta,
  margen: f.venta > 0 ? (f.bruta - f.pauta) / f.venta * 100 : null,
  ticket: f.entregados ? f.venta / f.entregados : null,
  cpa: f.pauta && f.pedidos ? f.pauta / f.pedidos : null,
  cpaReal: f.pauta && f.entregados ? f.pauta / f.entregados : null,
  roas: f.pauta ? f.venta / f.pauta : null
});
export function editarReporte(datos, { pautaProd = {}, otros = { meta: 0, tiktok: 0 }, costos = [], convertir = (v) => v } = {}) {
  const r = { ...datos.r };
  const n = (v) => Math.max(0, Number(v) || 0);
  // Publicidad
  let meta = n(otros.meta), tiktok = n(otros.tiktok);
  for (const v of Object.values(pautaProd)) { meta += n(v?.meta); tiktok += n(v?.tiktok); }
  // Costos operativos con los mismos días por mes del reporte
  const meses = (datos.op?.meses || []).map(m => {
    const delMes = costos.filter(c => c.mes === m.mes).reduce((a, c) => a + (Number(convertir(n(c.valor), c.moneda)) || 0), 0);
    return { ...m, delMes, cuenta: m.diasMes ? delMes * m.dias / m.diasMes : 0 };
  });
  const operativos = meses.reduce((a, m) => a + m.cuenta, 0);
  const delta = (meta + tiktok + operativos) - ((Number(r.publicidad) || 0) + (Number(r.operativos) || 0));

  Object.assign(r, { gastoMeta: meta, gastoTiktok: tiktok, publicidad: meta + tiktok, operativos, gananciaNeta: r.gananciaNeta - delta });
  r.margenNeto = r.ingreso > 0 ? r.gananciaNeta / r.ingreso * 100 : 0;
  if (r.desglose) r.desglose = { ...r.desglose, publicidad: meta + tiktok, operativos, neta: r.gananciaNeta };
  if (r.proyeccion) r.proyeccion = { ...r.proyeccion, netaFinal: r.proyeccion.netaFinal - delta };
  if (r.escenarios) {
    const e = { ...r.escenarios };
    for (const k of ["optimista", "actual", "pesimista"]) {
      const neta = e[k].neta - delta, venta = r.ingreso + e.ventaRodando * e[k].pct / 100;
      e[k] = { ...e[k], neta, margen: venta > 0 ? neta / venta * 100 : 0 };
    }
    r.escenarios = e;
  }
  // Rentabilidad por producto
  let rent = datos.rent || null;
  if (rent?.filas) {
    const filas = rent.filas.map(f => (pautaProd[f.clave] ? rentDerivados({ ...f, pauta: n(pautaProd[f.clave].meta) + n(pautaProd[f.clave].tiktok) }) : f)).sort((a, b) => b.neta - a.neta);
    const t = {};
    for (const f of filas) for (const k of ["pedidos", "entregados", "devueltos", "cancelados", "rodando", "venta", "producto", "flete", "otros", "devoluciones", "pauta", "bruta"]) t[k] = (t[k] || 0) + (Number(f[k]) || 0);
    rent = { filas, total: rentDerivados({ ...t, nombre: "Total" }) };
  }
  return { ...datos, r, rent, costos, pautaProd, otros: { meta: n(otros.meta), tiktok: n(otros.tiktok) }, op: { total: operativos, meses } };
}

// =============================================
// LOGÍSTICA
// =============================================
export function logistica(lineas, { desde, hasta, grupos = [], ahora = new Date(), metaEntrega = 70 } = {}) {
  const sel = lineas.filter(l => (!desde || l.fecha >= desde) && (!hasta || l.fecha <= hasta));
  const ordenes = porOrden(sel);
  const despachados = ordenes.filter(o => !["cancelado", "pendiente"].includes(o.grupo));
  const activos = ordenes.filter(o => o.grupo === "transito" || o.grupo === "novedad");
  const horas = (o) => {
    if (!o.fechaUltMov) return null;
    const t = new Date(`${o.fechaUltMov}T${o.horaUltMov || "00:00"}:00-05:00`);
    return (ahora - t) / 36e5;
  };
  const sinMovimiento = activos.filter(o => (horas(o) ?? 0) > 24);
  const novedadesActivas = ordenes.filter(o => novedadActiva(o, o.grupo));
  const cuentaPor = (arr, k) => Object.entries(arr.reduce((a, o) => { const v = o[k] || "Sin dato"; a[v] = (a[v] || 0) + 1; return a; }, {})).sort((a, b) => b[1] - a[1]);

  const estados = {};
  for (const g of Object.keys(NOMBRE_GRUPO)) estados[g] = 0;
  for (const o of ordenes) {
    if (novedadActiva(o, o.grupo)) estados.novedad++;
    else if (o.grupo === "novedad") estados.transito++;
    else estados[o.grupo] = (estados[o.grupo] || 0) + 1;
  }

  // Novedades registradas (todas las que tuvieron una, aunque ya cerraron)
  const conNovedad = ordenes.filter(o => o.novedad);
  const solucionadas = conNovedad.filter(o => o.novedadSolucionada);
  const dias = solucionadas.map(o => o.fechaNovedad && o.fechaSolucion ? (new Date(o.fechaSolucion) - new Date(o.fechaNovedad)) / 864e5 : null).filter(x => x !== null && x >= 0);

  const tabla = (k, filtro = null) => {
    const m = new Map();
    for (const o of despachados.concat(ordenes.filter(x => x.grupo === "cancelado"))) {
      if (filtro && !filtro(o)) continue;
      const v = o[k] || "Sin dato";
      if (!m.has(v)) m.set(v, { nombre: v, total: 0, despachados: 0, entregados: 0, transito: 0, novedades: 0, cancelados: 0, devoluciones: 0 });
      const r = m.get(v);
      r.total++;
      if (o.grupo === "cancelado") { r.cancelados++; continue; }
      r.despachados++;
      if (o.grupo === "entregado") r.entregados++;
      else if (o.grupo === "devolucion") r.devoluciones++;
      else if (novedadActiva(o, o.grupo)) r.novedades++;
      else r.transito++;
    }
    return [...m.values()].map(r => ({ ...r, tasa: r.despachados ? r.entregados / r.despachados * 100 : 0 })).sort((a, b) => b.total - a.total);
  };

  // Productos (con su ganancia)
  const nombres = nombresProductos(sel, grupos);
  const prods = new Map();
  for (const l of sel) {
    const g = grupoEstado(l);
    if (g === "reemplazada") continue;
    const k = claveProducto(l.productoId, grupos);
    if (!prods.has(k)) prods.set(k, { clave: k, nombre: nombres.get(k)?.nombre || l.producto, ordenes: new Set(), ent: new Set(), tra: new Set(), nov: new Set(), can: new Set(), dev: new Set(), conGuia: new Set(), bruta: 0 });
    const p = prods.get(k);
    p.ordenes.add(l.ordenId);
    if (g !== "cancelado" && g !== "pendiente") p.conGuia.add(l.ordenId);
    if (g === "entregado") { p.ent.add(l.ordenId); p.bruta += l.ganancia ?? (l.total - l.proveedor - l.flete); }
    else if (g === "devolucion") { p.dev.add(l.ordenId); p.bruta -= l.costoDevolucion; }
    else if (g === "cancelado") p.can.add(l.ordenId);
    else if (novedadActiva(l, g)) p.nov.add(l.ordenId);
    else if (g !== "pendiente") p.tra.add(l.ordenId);
  }
  const pct = (a, b) => (b ? a / b * 100 : 0);
  const productos = [...prods.values()].map(p => ({
    clave: p.clave, nombre: p.nombre, pedidos: p.ordenes.size,
    entrega: pct(p.ent.size, p.conGuia.size), transito: pct(p.tra.size, p.conGuia.size), novedad: pct(p.nov.size, p.conGuia.size),
    cancelado: pct(p.can.size, p.ordenes.size), devolucion: pct(p.dev.size, p.conGuia.size), gananciaBruta: p.bruta
  })).sort((a, b) => b.gananciaBruta - a.gananciaBruta);

  return {
    pedidos: ordenes.length, despachados: despachados.length, estados,
    tasaEntrega: pct(estados.entregado, despachados.length), metaEntrega,
    sinMovimiento: { total: sinMovimiento.length, porTransportadora: cuentaPor(sinMovimiento, "transportadora") },
    pendientes: estados.pendiente,
    novedadesActivas: { total: novedadesActivas.length, porTipo: cuentaPor(novedadesActivas, "novedad") },
    devolucionesPorTransportadora: tabla("transportadora").map(r => ({ nombre: r.nombre, pct: pct(r.devoluciones, r.despachados), devoluciones: r.devoluciones, despachados: r.despachados })).sort((a, b) => b.pct - a.pct),
    novedades: {
      total: conNovedad.length, solucionadas: solucionadas.length, noSolucionadas: conNovedad.length - solucionadas.length,
      diasResolucion: prom(dias),
      resultado: {
        entregadas: conNovedad.filter(o => o.grupo === "entregado").length,
        devueltas: conNovedad.filter(o => o.grupo === "devolucion").length,
        otras: conNovedad.filter(o => !["entregado", "devolucion"].includes(o.grupo)).length
      }
    },
    transportadoras: tabla("transportadora"),
    ciudades: tabla("ciudad"),
    // Ciudades de cada transportadora (para ver dónde entrega bien cada una)
    ciudadesPorTransportadora: Object.fromEntries(tabla("transportadora").map(t => [t.nombre, tabla("ciudad", o => (o.transportadora || "Sin dato") === t.nombre)])),
    // Mes a mes: tasa de entrega de cada transportadora (sobre pedidos ya cerrados: entregados ÷ entregados + devueltos)
    transportadorasMes: (() => {
      const meses = [...new Set(despachados.map(o => o.fecha.slice(0, 7)))].sort();
      const filas = tabla("transportadora").map(t => ({
        nombre: t.nombre,
        meses: meses.map(mes => {
          const os = despachados.filter(o => (o.transportadora || "Sin dato") === t.nombre && o.fecha.startsWith(mes));
          const ent = os.filter(o => o.grupo === "entregado").length, dev = os.filter(o => o.grupo === "devolucion").length;
          return { mes, despachados: os.length, entregados: ent, devueltos: dev, tasa: ent + dev ? ent / (ent + dev) * 100 : null };
        })
      }));
      return { meses, filas };
    })(),
    productos,
    seguimiento: activos.concat(ordenes.filter(o => o.grupo === "pendiente")).map(o => ({
      ordenId: o.ordenId, fecha: o.fecha, producto: o.lineas.map(l => l.producto).join(" + "), ciudad: o.ciudad,
      estatus: o.estatus, novedad: novedadActiva(o, o.grupo) ? o.novedad : "", guia: o.guia, transportadora: o.transportadora,
      ultimoMovimiento: o.ultimoMovimiento, fechaUltMov: o.fechaUltMov, horasSinMovimiento: horas(o),
      grupo: novedadActiva(o, o.grupo) ? "novedad" : o.grupo
    })).sort((a, b) => (b.horasSinMovimiento ?? 0) - (a.horasSinMovimiento ?? 0))
  };
}

// =============================================
// ¿DÓNDE SE TE DEVUELVEN? Ciudades y transportadoras que te quitan plata
// Solo pedidos ya cerrados (entregados + devueltos). Plata de una ciudad = ganancia de lo entregado
// − lo que Dropi te cobró por las devoluciones − la pauta de sus pedidos (CPA promedio del periodo × pedidos).
// =============================================
export function fugasDevolucion(lineas, { desde, hasta, grupos = [], clave = "", cpaPromedio = 0, minimo = 8, minTransp = 5 } = {}) {
  const sel = lineas.filter(l => (!desde || l.fecha >= desde) && (!hasta || l.fecha <= hasta) && (!clave || claveProducto(l.productoId, grupos) === clave));
  const ordenes = porOrden(sel).filter(o => !["cancelado", "pendiente"].includes(o.grupo));
  const cerrados = ordenes.filter(o => o.grupo === "entregado" || o.grupo === "devolucion");
  const costoDev = (o) => (o.costoDevolucion > 0 ? o.costoDevolucion : o.flete || 0);
  const ganancia = (o) => (o.gananciaNula ? o.total - o.proveedor - o.flete - (o.comision || 0) : o.ganancia);
  const nuevo = (nombre, extra = {}) => ({ nombre, ...extra, pedidos: 0, cerrados: 0, entregados: 0, devueltos: 0, costoDevoluciones: 0, gananciaEntregados: 0, transp: new Map() });
  const sumar = (r, o) => {
    r.pedidos++;
    if (o.grupo === "entregado") { r.cerrados++; r.entregados++; r.gananciaEntregados += ganancia(o); }
    else if (o.grupo === "devolucion") { r.cerrados++; r.devueltos++; r.costoDevoluciones += costoDev(o); }
    else return;
    const t = o.transportadora || "Sin dato";
    if (!r.transp.has(t)) r.transp.set(t, { nombre: t, cerrados: 0, entregados: 0 });
    const x = r.transp.get(t); x.cerrados++; if (o.grupo === "entregado") x.entregados++;
  };
  const cierra = (r) => {
    const pauta = cpaPromedio * r.pedidos;
    const transportadoras = [...r.transp.values()].map(t => ({ ...t, entrega: t.cerrados ? t.entregados / t.cerrados * 100 : null })).sort((a, b) => b.cerrados - a.cerrados);
    const comparables = transportadoras.filter(t => t.cerrados >= minTransp);
    let cambio = null;
    if (comparables.length >= 2) {
      const mejor = comparables.reduce((a, b) => (b.entrega > a.entrega ? b : a)), principal = comparables[0];
      if (mejor !== principal && mejor.entrega - principal.entrega >= 15) cambio = { de: principal.nombre, a: mejor.nombre, entregaDe: principal.entrega, entregaA: mejor.entrega };
    }
    const { transp, ...resto } = r;
    return {
      ...resto, transportadoras, cambio, pauta,
      tasaDevolucion: r.cerrados ? r.devueltos / r.cerrados * 100 : null,
      neta: r.gananciaEntregados - r.costoDevoluciones - pauta
    };
  };
  const agrupar = (clv, extra) => {
    const m = new Map();
    for (const o of ordenes) {
      const k = clv(o);
      if (!m.has(k)) m.set(k, nuevo(k, extra(o)));
      sumar(m.get(k), o);
    }
    return [...m.values()].map(cierra);
  };
  const tienda = cierra(ordenes.reduce((r, o) => (sumar(r, o), r), nuevo("Toda la tienda")));
  const umbral = Math.max(50, (tienda.tasaDevolucion ?? 0) + 15);
  const ciudades = agrupar(o => `${sinTildes(o.ciudad) || "SIN DATO"}|${sinTildes(o.departamento)}`, o => ({ ciudad: txt(o.ciudad) || "Sin dato", departamento: txt(o.departamento) }));
  const departamentos = agrupar(o => sinTildes(o.departamento) || "SIN DATO", o => ({ departamento: txt(o.departamento) || "Sin dato" }));
  // Críticas: suficientes pedidos cerrados y, o te quitan plata, o devuelven muy por encima de tu promedio
  const critica = (r) => r.cerrados >= minimo && (r.neta < 0 || r.tasaDevolucion >= umbral);
  return {
    tienda, umbral, minimo,
    ciudades: ciudades.sort((a, b) => a.neta - b.neta),
    criticas: ciudades.filter(critica).sort((a, b) => a.neta - b.neta),
    departamentosCriticos: departamentos.filter(critica).sort((a, b) => a.neta - b.neta),
    cambios: ciudades.filter(r => r.cambio && r.cerrados >= minimo).sort((a, b) => b.cerrados - a.cerrados),
    transportadoras: agrupar(o => o.transportadora || "Sin dato", () => ({})).filter(t => t.cerrados > 0).sort((a, b) => b.cerrados - a.cerrados)
  };
}

// =============================================
// TESTEOS: cómo le va a un producto en un rango (pedidos de Dropi + pauta)
// =============================================
const normal = (s) => sinTildes(s).replace(/[^A-Z0-9]+/g, " ").trim();

/** Busca la clave (p:ID o g:grupo) de un producto de la Base en los pedidos de Dropi */
export function claveDeProducto(prod, lineas, grupos = []) {
  if (!prod) return null;
  const id = txt(prod.dropiId);
  if (id && lineas.some(l => String(l.productoId) === id)) return claveProducto(id, grupos);
  const n = normal(prod.nombre);
  if (n.length < 4) return id ? claveProducto(id, grupos) : null;
  const l = lineas.find(x => normal(x.producto) === n) || lineas.find(x => { const m = normal(x.producto); return m.includes(n) || n.includes(m); });
  return l ? claveProducto(l.productoId, grupos) : (id ? claveProducto(id, grupos) : null);
}

/** Métricas de un producto entre dos fechas */
export function metricasProducto(lineas, { clave, desde, hasta, pauta = {}, grupos = [], devPct = 25 }) {
  if (!clave) return null;
  const filas = controlDiario(lineas, { desde, hasta, grupos, pauta, devPct }).filter(f => f.clave === clave);
  const t = totalesControl(filas);
  const eq = t.efectivas > 0 ? filas.reduce((s, f) => s + f.equilibrio * f.efectivas, 0) / t.efectivas
    : (filas.filter(f => f.pedidos).length ? prom(filas.filter(f => f.pedidos).map(f => f.equilibrio)) : null);
  const sel = lineas.filter(l => claveProducto(l.productoId, grupos) === clave && (!desde || l.fecha >= desde) && (!hasta || l.fecha <= hasta));
  const ords = porOrden(sel);
  const desp = ords.filter(o => !["cancelado", "pendiente"].includes(o.grupo));
  const ent = ords.filter(o => o.grupo === "entregado").length;
  const dev = ords.filter(o => o.grupo === "devolucion").length;
  return {
    dias: new Set(filas.map(f => f.fecha)).size,
    pedidos: t.pedidos, efectivas: t.efectivas, gasto: t.gasto, cpa: t.cpa, equilibrio: eq, utilidad: t.utilidad, roi: t.roi,
    entregados: ent, devoluciones: dev, despachados: desp.length, tasaEntrega: desp.length ? ent / desp.length * 100 : null,
    cerrados: ent + dev
  };
}

/**
 * Sugerencia de resultado (no decide sola: tú confirmas)
 * equilibrioRef: CPA de equilibrio del costeo si no hay pedidos todavía
 */
export function sugerirResultado(m, equilibrioRef = null) {
  if (!m) return { resultado: null, motivo: "No encontramos pedidos de este producto en tus Excel de Dropi." };
  const eq = m.equilibrio || equilibrioRef;
  if (!m.gasto && !m.pedidos) return { resultado: null, motivo: "Sin pedidos ni pauta registrada todavía." };
  if (!m.gasto) return { resultado: null, motivo: "Tiene pedidos pero falta registrar la pauta en el Control Diario." };
  if (m.efectivas >= 3 && m.utilidad > 0) {
    return { resultado: "winner", motivo: `Gana: CPA ${m.cpa ? Math.round(m.cpa).toLocaleString("es-CO") : "—"} por debajo del equilibrio${eq ? ` (${Math.round(eq).toLocaleString("es-CO")})` : ""} con ${m.pedidos} pedidos.` };
  }
  if (eq && m.gasto >= 2 * eq && m.utilidad < 0) {
    return { resultado: "perdedor", motivo: `Gastó ${(m.gasto / eq).toFixed(1)} veces el CPA de equilibrio y va perdiendo.` };
  }
  if (eq) {
    const falta = Math.max(0, 2 * eq - m.gasto);
    return { resultado: "testeando", motivo: m.utilidad >= 0 ? `Va bien, pero aún son pocos pedidos para decidir.` : `Aún no hay suficiente gasto para decidir${falta ? `: dale hasta ${Math.round(falta).toLocaleString("es-CO")} más` : ""}.` };
  }
  return { resultado: "inconcluso", motivo: "Sin costeo ni pedidos para saber su CPA de equilibrio. Cuéstalo en la calculadora." };
}

// =============================================
// DECISIÓN DEL TESTEO: ESCALAR · AGUANTAR · APAGAR
// Compara lo que te cuesta cada pedido entregado (CPA real = pauta ÷ entregas estimadas)
// con lo máximo que puedes pagar sin perder (CPA máximo):
//   · con pedidos: el equilibrio real de Dropi (precio − proveedor − flete con devoluciones)
//   · sin pedidos todavía: el del costeo, sumando lo que dejan los complementos
// Reglas (no decide sola: tú confirmas con "Aplicar"):
//   APAGAR  → gastó 1 CPA máximo sin una venta, o 2 CPA máximos y va perdiendo
//   ESCALAR → 3+ entregas estimadas y CPA ≤ 70% del máximo (y los últimos 3 días no se dañaron)
//   AGUANTAR→ todo lo demás: te dice cuánto más gastar antes de decidir y qué probar
// =============================================
export const ACCIONES_TESTEO = {
  escalar: { nombre: "ESCALAR", resultado: "winner" },
  aguantar: { nombre: "AGUANTAR", resultado: "testeando" },
  apagar: { nombre: "APAGAR", resultado: "perdedor" },
  falta: { nombre: "FALTAN DATOS", resultado: null }
};

export function decidirTesteo(m, { cpaMaximoRef = null, ultimos = null, fmt = (v) => Math.round(v).toLocaleString("es-CO") } = {}) {
  const r = (accion, motivo, pasos = [], extra = {}) => ({ accion, resultado: ACCIONES_TESTEO[accion].resultado, nombre: ACCIONES_TESTEO[accion].nombre, motivo, pasos, ...extra });
  if (!m || (!m.gasto && !m.pedidos)) return r("falta", "Sin pedidos ni pauta todavía.", ["Revisa la pauta de Meta en el Control Diario («Actualizar Pauta») o escríbela a mano."]);
  if (!m.gasto) return r("falta", "Tiene pedidos pero no tiene pauta registrada.", ["Abre el Control Diario y pulsa «Actualizar Pauta» para traer el gasto de Meta."]);

  const max = m.efectivas > 0 && m.equilibrio ? m.equilibrio : (cpaMaximoRef || m.equilibrio || null);
  if (!max || max <= 0) return r("falta", "No sé tu CPA máximo: cuesta el producto en la Calculadora.", ["Abre la Calculadora, pon el costo del proveedor y guarda el costeo."]);

  const veces = m.gasto / max;
  const cpa = m.cpa;
  const ratio = cpa !== null && cpa !== undefined ? cpa / max : null;
  const entregaMala = m.cerrados >= 10 && m.tasaEntrega !== null && m.tasaEntrega < 60;
  const ultimosMal = ultimos && ultimos.gasto > 0 && (ultimos.cpa === null ? ultimos.gasto >= max : ultimos.cpa > max);
  const datos = { cpaMaximo: max, veces, ratio, entregaMala, ultimosMal };
  const avisoEntrega = entregaMala ? `Ojo: solo se entrega el ${Math.round(m.tasaEntrega)}% de lo despachado; confirma mejor los pedidos y revisa transportadora y ciudades.` : null;

  // APAGAR
  if (!m.pedidos && veces >= 1) return r("apagar", `Gastó ${fmt(m.gasto)} (${veces.toFixed(1)} veces tu CPA máximo de ${fmt(max)}) y no tiene ni un pedido.`,
    ["Apaga las campañas de este producto.", "Si crees en el producto, prueba UN cambio grande antes de volver: otro ángulo (la causa real), otro avatar u otro precio."], datos);
  if (veces >= 2 && m.utilidad < 0) return r("apagar", `Gastó ${veces.toFixed(1)} veces su CPA máximo y va perdiendo ${fmt(-m.utilidad)}. Cada pedido entregado te cuesta ${cpa ? fmt(cpa) : "—"} y lo máximo es ${fmt(max)}.`,
    ["Apaga las campañas.", "Antes de descartarlo: ¿la landing repite las palabras del anuncio? ¿Probaste la oferta con complementos? Si no, eso es lo único que vale la pena probar.", avisoEntrega].filter(Boolean), datos);

  // ESCALAR
  if (m.efectivas >= 3 && ratio !== null && ratio <= 0.7 && m.utilidad > 0) {
    if (ultimosMal) return r("aguantar", `Venía muy bien (CPA ${fmt(cpa)}, máximo ${fmt(max)}), pero los últimos 3 días se dañó (CPA ${ultimos.cpa ? fmt(ultimos.cpa) : "sin entregas"}).`,
      ["No escales todavía: mantén el presupuesto 2 o 3 días.", "Mira si se cansó el creativo (frecuencia alta) y sube uno nuevo con otro gancho.", avisoEntrega].filter(Boolean), datos);
    return r("escalar", `Gana: cada pedido entregado te cuesta ${fmt(cpa)} y puedes pagar hasta ${fmt(max)} (usa el ${Math.round(ratio * 100)}% de tu máximo). Lleva ${m.pedidos} pedidos y ${fmt(m.utilidad)} de utilidad.`,
      ["Sube el presupuesto de 20% a 30% cada 2 o 3 días mientras el CPA se mantenga por debajo de " + fmt(max * 0.8) + ".", "Duplica el conjunto o campaña que mejor va y prueba el otro avatar.", "Activa los complementos y la oferta post-compra para subir lo que te deja cada cliente.", avisoEntrega].filter(Boolean), datos);
  }

  // AGUANTAR
  const tope = m.pedidos ? 2 : 1;   // sin ventas se decide con 1 CPA máximo; con ventas, con 2
  const falta = Math.max(0, tope * max - m.gasto);
  if (ratio !== null && ratio <= 1 && m.utilidad >= 0) return r("aguantar", `Rentable pero justo: CPA ${fmt(cpa)} de un máximo de ${fmt(max)} (${Math.round(ratio * 100)}%).${m.efectivas < 3 ? " Aún son pocas entregas para escalar." : ""}`,
    ["Mantén el presupuesto, no lo subas todavía.", "Prueba 2 creativos nuevos con el gancho de la causa real para bajar el CPA.", "Sube el ticket con complementos: así tu CPA máximo crece.", avisoEntrega].filter(Boolean), datos);
  return r("aguantar", `Todavía no hay datos suficientes: gastó ${fmt(m.gasto)} (${veces.toFixed(1)} de ${tope} CPA máximo${tope > 1 ? "s" : ""}${m.pedidos ? "" : " sin ventas"})${cpa ? ` y cada entrega le cuesta ${fmt(cpa)} (máximo ${fmt(max)})` : ""}.`,
    [falta > 0 ? `Dale hasta ${fmt(falta)} más de pauta antes de decidir.` : "Decide hoy con lo que ves.", "Si mañana sigue por encima del máximo, cambia el creativo o el avatar antes de seguir gastando.", avisoEntrega].filter(Boolean), { ...datos, falta });
}

// =============================================
// META → PRODUCTO: qué producto es cada campaña, por su nombre
// "TRAPEADOR CO 23/10" → el producto de Dropi "TRAPEADOR PULVERIZADOR SPRAY 360"
// Cuenta las palabras del producto (de 4+ letras, sin las de relleno) que aparecen en la campaña.
// Si dos productos empatan arriba, no adivina (la eliges tú).
// =============================================
const RELLENO = new Set(("para con los las del una uno unos unas por que sin mas muy tipo kit set pack combo unidad unidades und uds " +
  "color colores negro blanco azul rojo rosado gris verde mujer hombre nino nina ninos unisex premium original nuevo nueva " +
  "producto productos promo oferta gratis envio talla tallas grande pequeno mediano mini super pro max plus").split(" "));
export const normalizarNombre = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
const palabrasClave = (s) => [...new Set(normalizarNombre(s).split(" ").filter(w => w.length >= 4 && !RELLENO.has(w) && !/^\d+$/.test(w)))];

export function emparejarCampana(nombreCampana, productos) {
  const enCampana = normalizarNombre(nombreCampana).split(" ").filter(Boolean);
  const tiene = (w) => enCampana.some(c => c === w || (w.length >= 5 && c.length >= 5 && (c.startsWith(w.slice(0, 5)) && w.startsWith(c.slice(0, 5)))));
  let mejor = null, empate = false;
  for (const p of productos || []) {
    const claves = palabrasClave(p.nombre);
    if (!claves.length) continue;
    const aciertos = claves.filter(tiene).length;
    if (!aciertos) continue;
    const puntos = aciertos * 10 + (aciertos === claves.length ? 5 : 0);   // más palabras gana; empate = no adivina
    if (!mejor || puntos > mejor.puntos) { mejor = { clave: p.clave, puntos }; empate = false; }
    else if (puntos === mejor.puntos && p.clave !== mejor.clave) empate = true;
  }
  return mejor && !empate ? mejor.clave : null;
}

// =============================================
// COMPARAR DOS REPORTES GUARDADOS (por ejemplo septiembre vs octubre)
// a = el de antes, b = el de después. mejor: "mas" (más es mejor) · "menos" (menos es mejor) · null (solo informa)
// =============================================
export const INDICADORES_COMPARAR = [
  { k: "pedidos", nombre: "Pedidos", tipo: "n", mejor: "mas" },
  { k: "tasaEntrega", nombre: "Tasa de entrega", tipo: "%", mejor: "mas" },
  { k: "devolucionPct", nombre: "Devoluciones", tipo: "%", mejor: "menos" },
  { k: "facturado", nombre: "Total facturado", tipo: "$", mejor: "mas" },
  { k: "ingreso", nombre: "Ingreso por entregados", tipo: "$", mejor: "mas" },
  { k: "ticket", nombre: "Ticket promedio entregado", tipo: "$", mejor: "mas" },
  { k: "costoDevoluciones", nombre: "Costo de devoluciones", tipo: "$", mejor: "menos" },
  { k: "gananciaBruta", nombre: "Ganancia bruta", tipo: "$", mejor: "mas" },
  { k: "publicidad", nombre: "Publicidad (Meta + TikTok)", tipo: "$", mejor: null },
  { k: "cpa", nombre: "Publicidad por pedido (CPA)", tipo: "$", mejor: "menos" },
  { k: "operativos", nombre: "Costos operativos", tipo: "$", mejor: "menos" },
  { k: "gananciaNeta", nombre: "Ganancia neta", tipo: "$", mejor: "mas" },
  { k: "margenNeto", nombre: "Margen neto", tipo: "%", mejor: "mas" }
];
const indicadores = (r = {}) => ({
  ...r,
  devolucionPct: r.devoluciones + r.entregados ? r.devoluciones / (r.devoluciones + r.entregados) * 100 : null,
  ticket: r.entregados ? r.ingreso / r.entregados : null,
  cpa: r.pedidos ? (r.publicidad || 0) / r.pedidos : null,
  operativos: r.operativos || 0
});
export function compararReportes(ra, rb) {
  const a = indicadores(ra), b = indicadores(rb);
  const filas = INDICADORES_COMPARAR.map(x => {
    const va = Number.isFinite(a[x.k]) ? a[x.k] : null, vb = Number.isFinite(b[x.k]) ? b[x.k] : null;
    const dif = va === null || vb === null ? null : vb - va;
    const pct = dif === null || !va ? null : dif / Math.abs(va) * 100;
    // Lo que cambió poco (menos de 3% o de 1 punto en porcentajes) no cuenta como mejora ni empeora
    const quieto = dif === null || (x.tipo === "%" ? Math.abs(dif) < 1 : pct !== null && Math.abs(pct) < 3);
    const estado = !x.mejor || quieto ? "igual" : (dif > 0) === (x.mejor === "mas") ? "mejor" : "peor";
    return { ...x, a: va, b: vb, dif, pct, estado };
  });
  // La ganancia neta va siempre primero: es lo que de verdad te queda
  const peso = (f) => (f.k === "gananciaNeta" ? 1e6 : 0) + (f.tipo === "%" ? Math.abs(f.dif) * 3 : Math.abs(f.pct || 0));
  return {
    filas,
    mejoro: filas.filter(f => f.estado === "mejor").sort((x, y) => peso(y) - peso(x)).slice(0, 3),
    empeoro: filas.filter(f => f.estado === "peor").sort((x, y) => peso(y) - peso(x)).slice(0, 3)
  };
}

// =============================================
// FLUJO DE CAJA DE LOS PRÓXIMOS DÍAS
// Entra: la ganancia de los pedidos rodando que se entreguen (con tu tasa real), el día en que suelen entregarse
// (fecha del pedido + tus días reales de entrega). Sale: tu pauta diaria, tus costos operativos y las devoluciones.
// saldo: la plata que tienes hoy (wallet + cuenta). Es una estimación para no quedarte sin plata para la pauta.
// =============================================
export function flujoCaja(lineas, { hoy, dias = 7, gastoDiario = 0, operativosDiario = 0, saldo = 0, grupos = [] } = {}) {
  const sumar = (iso, n) => { const d = new Date(iso + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const desde = sumar(hoy, -60);
  const ordenes = porOrden(lineas.filter(l => l.fecha >= desde && l.fecha <= hoy));
  const entregados = ordenes.filter(o => o.grupo === "entregado"), devueltos = ordenes.filter(o => o.grupo === "devolucion");
  const cerrados = entregados.length + devueltos.length;
  const tasa = cerrados >= 10 ? entregados.length / cerrados : 0.6;
  // Días reales del pedido a la entrega (último movimiento de los entregados)
  const tiempos = entregados.map(o => o.fechaUltMov ? (new Date(o.fechaUltMov) - new Date(o.fecha)) / 864e5 : null).filter(x => x !== null && x >= 0 && x <= 30).sort((a, b) => a - b);
  const diasEntrega = tiempos.length ? Math.round(tiempos[Math.floor(tiempos.length / 2)]) : 4;
  const devProm = prom(devueltos.map(o => o.costoDevolucion).filter(x => x > 0)) || 0;
  const ganancia = (o) => (o.gananciaNula ? o.total - o.proveedor - o.flete - (o.comision || 0) : o.ganancia);
  const rodando = ordenes.filter(o => o.grupo === "transito" || o.grupo === "novedad");
  const plan = Array.from({ length: dias }, (_, i) => ({ fecha: sumar(hoy, i + 1), entra: 0, devoluciones: 0, pauta: gastoDiario, operativos: operativosDiario, pedidos: 0 }));
  for (const o of rodando) {
    // Si ya pasó el día en que debía llegar, se cuenta en los próximos 2 días
    let i = Math.round((new Date(sumar(o.fecha, diasEntrega)) - new Date(sumar(hoy, 1))) / 864e5);
    if (i < 0) i = Math.min(1, dias - 1);
    if (i >= dias) continue;
    plan[i].entra += ganancia(o) * tasa;
    plan[i].devoluciones += (devProm || o.flete) * (1 - tasa);
    plan[i].pedidos++;
  }
  // Pedidos nuevos (si sigues pautando igual): los de los próximos días también se entregan después de tus días de entrega
  const semana = ordenes.filter(o => o.fecha > sumar(hoy, -7) && o.grupo !== "cancelado").length;
  const pedidosDia = semana / 7;
  const ganProm = prom(entregados.map(ganancia));
  plan.forEach((d, i) => {
    if (i + 1 <= diasEntrega || !pedidosDia || !ganProm) return;
    d.nuevos = pedidosDia * ganProm * tasa;
    d.entra += d.nuevos;
    d.devoluciones += pedidosDia * (devProm || 0) * (1 - tasa);
  });
  let acumulado = Number(saldo) || 0;
  for (const d of plan) { d.neto = d.entra - d.devoluciones - d.pauta - d.operativos; acumulado += d.neto; d.saldo = acumulado; }
  return {
    dias: plan, tasa: tasa * 100, diasEntrega, rodando: rodando.length, pedidosDia,
    entra: plan.reduce((a, d) => a + d.entra, 0), sale: plan.reduce((a, d) => a + d.devoluciones + d.pauta + d.operativos, 0),
    primerCorto: plan.find(d => d.saldo < 0) || null
  };
}

// Pedidos de Dropi de un producto en un rango de fechas (para la conversión real de la landing: pedidos ÷ visitas).
// Cuenta pedidos distintos; los cancelados van aparte porque igual salieron de la landing.
export function pedidosDeProducto(lineas, { dropiId = "", grupos = [], desde = "", hasta = "" } = {}) {
  const id = String(dropiId || "").trim();
  if (!id) return null;
  const clave = claveProducto(id, grupos);
  const sel = lineas.filter(l => claveProducto(l.productoId, grupos) === clave && (!desde || l.fecha >= desde) && (!hasta || l.fecha <= hasta));
  const os = porOrden(sel);
  const cancelados = os.filter(o => o.grupo === "cancelado").length;
  const fechas = lineas.filter(l => claveProducto(l.productoId, grupos) === clave).map(l => l.fecha).filter(Boolean).sort();
  return { pedidos: os.length, cancelados, validos: os.length - cancelados, ultimoDato: fechas[fechas.length - 1] || null };
}

// =============================================
// PEDIDOS DE SHOPIFY → líneas como las del Excel de Dropi (para el Control Diario en vivo)
// pedidos: los de Shopify (sin datos del cliente) · enlaces: { idProductoShopify: idProductoDropi }
// Si el producto está enlazado usa el id de Dropi (cae en la misma fila y con la misma pauta);
// si no, queda como "shp:<id>" con el nombre de Shopify.
// =============================================
const fechaCol = (iso) => new Date(new Date(iso).getTime() - 5 * 36e5).toISOString();
export function lineasDeShopify(pedidos = [], enlaces = {}) {
  const out = [];
  for (const o of pedidos) {
    const items = (o.lineItems?.nodes || []).filter(i => (i.quantity || 0) > 0);
    if (!items.length) continue;
    const totalOrden = Number(o.totalPriceSet?.shopMoney?.amount) || 0;
    const sumaItems = items.reduce((a, i) => a + (Number(i.discountedTotalSet?.shopMoney?.amount) || 0), 0);
    const f = fechaCol(o.createdAt);
    for (const i of items) {
      const sid = String(i.product?.id || "").split("/").pop();
      const valor = Number(i.discountedTotalSet?.shopMoney?.amount) || 0;
      out.push({
        ordenId: `shp-${String(o.id).split("/").pop()}`, pedido: o.name || "",
        productoId: enlaces[sid] ? String(enlaces[sid]) : `shp:${sid || "x"}`, shopifyId: sid,
        enlazado: !!enlaces[sid], producto: i.title || "Producto", variacion: i.variantTitle || "",
        cantidad: Number(i.quantity) || 1,
        total: sumaItems > 0 ? Math.round(totalOrden * valor / sumaItems * 100) / 100 : totalOrden / items.length,
        fecha: f.slice(0, 10), hora: f.slice(11, 16),
        estatus: o.cancelledAt ? "CANCELADO" : "PENDIENTE",
        proveedor: 0, flete: 0, costoDevolucion: 0, comision: 0, ganancia: null, tienda: o.tienda || "", fuente: "shopify"
      });
    }
  }
  return out;
}

// Les pone a las líneas de Shopify el costo del proveedor y el flete promedio de ese producto en Dropi
// (de sus pedidos de los últimos 60 días), para que la utilidad del Control Diario salga igual que con Dropi.
export function costearConDropi(lineasShopify, lineasDropi, grupos = [], hastaIso = "") {
  const desde = hastaIso ? new Date(new Date(hastaIso + "T12:00:00Z").getTime() - 60 * 864e5).toISOString().slice(0, 10) : "";
  const acum = new Map();
  for (const l of lineasDropi) {
    if (desde && l.fecha < desde) continue;
    const k = claveProducto(l.productoId, grupos);
    const a = acum.get(k) || { prov: [], flete: [], nombre: l.producto };
    if (l.proveedor > 0 && l.cantidad > 0) a.prov.push(l.proveedor / l.cantidad);
    if (l.flete > 0) a.flete.push(l.flete);
    acum.set(k, a);
  }
  const media = (xs) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);
  return lineasShopify.map(l => {
    const a = acum.get(claveProducto(l.productoId, grupos));
    if (!a) return { ...l, sinCosto: true };
    return { ...l, producto: a.nombre || l.producto, proveedor: Math.round(media(a.prov) * (l.cantidad || 1)), flete: Math.round(media(a.flete)), sinCosto: !a.prov.length };
  });
}

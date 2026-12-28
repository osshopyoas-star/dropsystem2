// =============================================
// 💰 FINANZAS — Control Diario, Reporte Financiero y Logística
// Datos: Excel de Dropi (luego API) + pauta por día (a mano; luego Meta)
// Cálculos en core/finanzas.js
// =============================================
import { registrarRuta } from "./navegacion.js";
import { escapeHTML } from "../core/utils.js";
import { formatear } from "../core/costeo.js";
import { leerExcel } from "../core/excel.js";
import {
  leerReporteDropi, controlDiario, totalesControl, reporteFinanciero, logistica, rentabilidadProductos, fugasDevolucion,
  nombresProductos, claveProducto, NOMBRE_GRUPO, costosPeriodo, mesesEntre, editarReporte, compararReportes, costearConDropi
} from "../core/finanzas.js";

const $ = (id) => document.getElementById(id);
const esc = (v) => escapeHTML(v ?? "");
const iconos = () => { if (window.lucide) lucide.createIcons(); };
const PAIS_NOMBRE = { CO: "Colombia", EC: "Ecuador" };
const MONEDA_PAIS = { CO: "COP", EC: "USD" };

// ---------- Estado ----------
const st = {
  pais: (() => { try { return localStorage.getItem("fz_pais") || "CO"; } catch { return "CO"; } })(),
  // Origen elegido en el selector (vacío = aún no lo eliges)
  origen: (() => { try { return localStorage.getItem("fz_origen") || ""; } catch { return ""; } })(),
  meta: { estado: null, sync: null, cargando: false, error: "", abierto: false, rango: null },
  lineas: [], config: null, pauta: {}, cargadoPais: null,
  dia: null,
  rango: { modo: "7d", desde: "", hasta: "", clave: "", porProducto: true, resultado: "", orden: null },   // orden: { k, dir: 1 | -1 }
  rep: { periodo: "todo", desde: "", hasta: "", clave: "", referencia: 70, rentOrden: "neta", mesCostos: "", guardado: null },
  log: { periodo: "todo", desde: "", hasta: "", filtro: "activos", estatus: "", buscar: "", pagina: 1, porPagina: 25, ciudadesN: 5, ciudadesPag: 1, ciudadOrden: "total", priorizar: true, prodBuscar: "", prodOrden: null, ciudadTransp: "" },
  pagina: null,
  // Control Diario: de dónde salen los pedidos del día (Excel de Dropi o Shopify en vivo)
  fuente: (() => { try { return localStorage.getItem("fz_fuente") || "dropi"; } catch { return "dropi"; } })(),
  shop: { pais: null, desde: "", hasta: "", lineas: [], cargando: false, error: "", motivo: "", sinTienda: false, tiendas: [], actualizado: null }
};

async function api(metodo, url, body) {
  const res = await fetch(url, {
    method: metodo,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Error ${res.status}`);
  return data;
}

function avisar(texto, tipo = "ok") {
  let el = $("estToast");
  if (!el) { el = document.createElement("div"); el.id = "estToast"; document.body.appendChild(el); }
  el.textContent = texto;
  el.className = `est-toast show ${tipo}`;
  clearTimeout(el._t);
  el._t = setTimeout(() => el.classList.remove("show"), tipo === "error" ? 5000 : 1600);
}

// ---------- Formatos ----------
const $$ = (v) => (v === null || v === undefined || !Number.isFinite(Number(v)) ? "—" : formatear(Number(v), st.pais));
const $$s = (v) => (Number(v) < 0 ? "-" + $$(-v) : $$(v));
const pct = (v, d = 1) => (v === null || v === undefined || !Number.isFinite(Number(v)) ? "—" : `${Number(v).toFixed(d)}%`);
const n1 = (v) => (Number(v) || 0).toLocaleString("es-CO", { maximumFractionDigits: 1 });
const fechaCorta = (iso) => { if (!iso) return ""; const [y, m, d] = iso.split("-"); return `${d}/${m}/${y}`; };
const hoyISO = () => new Date(Date.now() - 5 * 36e5).toISOString().slice(0, 10);
const sumarDias = (iso, n) => { const d = new Date(iso + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const nombreDia = (iso) => {
  const hoy = hoyISO();
  if (iso === hoy) return "Hoy";
  if (iso === sumarDias(hoy, -1)) return "Ayer";
  return new Date(iso + "T12:00:00Z").toLocaleDateString("es-CO", { weekday: "long", timeZone: "UTC" }).replace(/^\w/, c => c.toUpperCase());
};
const hace = (fecha) => {
  if (!fecha) return "";
  const m = Math.round((Date.now() - new Date(fecha)) / 6e4);
  if (m < 1) return "hace un momento";
  if (m < 60) return `hace ${m} min`;
  if (m < 1440) return `hace ${Math.round(m / 60)} h`;
  return `hace ${Math.round(m / 1440)} días`;
};

// ---------- Carga de datos ----------
window.fzDropiActualizar = async () => {
  const b = $("fzDropiAct");
  if (b) { b.disabled = true; b.innerHTML = `<span class="est-spin"></span> Trayendo pedidos...`; }
  try {
    const r = await api("POST", `/api/dropi/${st.pais}/actualizar`);
    avisar(`Listo: ${r.resultado}`);
    await cargar(true);
    PAGINAS[st.pagina]($("view"));
  } catch (e) { avisar(e.message, "error"); if (b) { b.disabled = false; b.innerHTML = `<i data-lucide="refresh-cw"></i> Actualizar desde Dropi`; iconos(); } }
};

async function cargar(forzar = false) {
  if (!forzar && st.cargadoPais === st.pais && st.config) return;
  const [config, lineas, pauta, notas] = await Promise.all([
    api("GET", `/api/finanzas/config?pais=${st.pais}`),
    api("GET", `/api/finanzas/lineas?pais=${st.pais}`),
    api("GET", `/api/finanzas/pauta?pais=${st.pais}`),
    api("GET", `/api/finanzas/notas?pais=${st.pais}`).catch(() => ({}))
  ]);
  st.notas = notas || {};
  if (!st.dropi) st.dropi = await api("GET", "/api/dropi").catch(() => ({}));
  st.config = config;
  st.lineas = lineas;
  st.meta.sync = null; st.meta.rango = null; st.meta.error = "";
  if (!st.meta.estado) st.meta.estado = await api("GET", "/api/meta/estado").catch(() => ({ conectado: false }));
  st.pauta = Object.fromEntries(pauta.map(p => [`${p.fecha}|${p.clave}`, p]));
  st.cargadoPais = st.pais;
  // Al entrar, el día que sale es siempre ayer (el día anterior a hoy), haya o no Excel de ese día
  if (!st.dia) st.dia = sumarDias(hoyISO(), -1);
}

const grupos = () => st.config?.grupos || [];
// Lo que usa el Control Diario: pauta, % de devolución y, para los pedidos sin datos de Dropi, el % de cancelados y el flete de tu tienda
const opcionesControl = () => ({
  grupos: grupos(), pauta: st.pauta, devPct: st.config?.devPct ?? 25, historial: historialPrecios(),
  cancDefecto: st.config?.cancPct ?? cancelacion30(), fleteDefecto: st.config?.fletePromedio ?? null, cancTodos: st.config?.cancPct ?? null
});
// Pedidos de Dropi + los de Shopify ya traídos: de aquí sale el precio, costo y flete promedio de cada producto
const historialPrecios = () => (st.shop?.lineas?.length && st.shop.pais === st.pais ? [...st.lineas, ...st.shop.lineas] : st.lineas);
const productos = () => [...nombresProductos(st.lineas, grupos()).values()].sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
const nombreDe = (clave) => productos().find(p => p.clave === clave)?.nombre || "Producto";

// Suma de pauta de un rango (y producto)
function gastoRango(desde, hasta, clave = "") {
  let meta = 0, tiktok = 0;
  for (const p of Object.values(st.pauta)) {
    if ((desde && p.fecha < desde) || (hasta && p.fecha > hasta)) continue;
    if (clave && p.clave !== clave) continue;
    meta += Number(p.meta) || 0; tiktok += Number(p.tiktok) || 0;
  }
  return { meta, tiktok };
}

// ---------- Cabecera común: origen de los datos (Dropi) + cuentas publicitarias (Meta) ----------
function selectorCuentas() {
  const m = st.meta.estado;
  if (!m) return `<div class="fz-cta-caja cargando"><span class="fz-cta-ico"><i data-lucide="loader"></i></span><span class="fz-cta-txt">Cargando…</span></div>`;
  if (!m.conectado) return `<a class="fz-cta-caja" href="#/integraciones" onclick="goTo('integraciones');return false"><span class="fz-cta-ico">∞</span><span class="fz-cta-txt">Conecta Meta en Integraciones</span><i data-lucide="chevron-right"></i></a>`;
  const elegidas = new Set(st.config?.metaCuentas || []);
  const cuentas = [...(m.cuentas || [])].sort((x, y) => (elegidas.has(y.account_id) - elegidas.has(x.account_id)) || (y.activa - x.activa) || x.name.localeCompare(y.name, "es"));
  const sel = cuentas.filter(c => elegidas.has(c.account_id));
  const texto = !sel.length ? `<span class="fz-placeholder">Elige cuenta(s)...</span>`
    : `<span class="fz-chips-cta">${sel.slice(0, 3).map(c => `<span class="fz-chip-cta">${esc(c.name)} <small>${esc(c.currency)}</small></span>`).join("")}${sel.length > 3 ? `<span class="fz-chip-cta mas">+${sel.length - 3}</span>` : ""}</span>`;
  return `
    <div class="fz-cta ${st.meta.abierto ? "abierto" : ""}">
      <button type="button" class="fz-cta-caja" onclick="fzCuentasAbrir()"><span class="fz-cta-ico">∞</span><span class="fz-cta-txt">${texto}</span><i data-lucide="chevron-down"></i></button>
      ${st.meta.abierto ? `
      <div class="fz-cta-lista">
        ${cuentas.map(c => `
          <label class="${c.activa ? "" : "inactiva"}">
            <input type="checkbox" value="${esc(c.account_id)}" ${elegidas.has(c.account_id) ? "checked" : ""} onchange="fzCuenta(this.value, this.checked)">
            <span><b>${esc(c.name)}</b><small>${esc(c.account_id)}${c.activa ? "" : ` · ${esc(c.status)}`}</small></span>
            <em class="${c.currency && c.currency !== MONEDA_PAIS[st.pais] ? "otra" : ""}" title="${c.currency !== MONEDA_PAIS[st.pais] ? "Se convierte con la TRM" : ""}">${esc(c.currency)}</em>
          </label>`).join("") || `<p class="fz-sin">No hay cuentas. Dale "Actualizar cuentas" en Integraciones.</p>`}
        <button type="button" class="fz-btn chico" onclick="fzCuentasAbrir(false)">Listo</button>
      </div>` : ""}
    </div>`;
}

function estadoMeta() {
  const elegidas = st.config?.metaCuentas || [];
  if (!st.meta.estado?.conectado) return `<small class="fz-cta-ayuda">Sin Meta conectado la pauta la llenas a mano.</small>`;
  if (!elegidas.length) return `<small class="fz-cta-ayuda">Elige al menos una; el gasto se suma.</small>`;
  const s = st.meta.sync;
  const cuentas = st.meta.estado.cuentas || [];
  const otra = cuentas.some(c => elegidas.includes(c.account_id) && c.currency && c.currency !== MONEDA_PAIS[st.pais]);
  const errores = (s?.cuentas || []).filter(c => c.error);
  return `<small class="fz-cta-ayuda">
      ${st.meta.cargando ? `<i data-lucide="loader" class="gira"></i> Trayendo el gasto de Meta…` : st.meta.error ? `<span class="rojo">${esc(st.meta.error)}</span>` : s ? `<span class="fz-ok">●</span> Gasto de Meta al día · ${hace(s.actualizado)} <button type="button" class="fz-link" onclick="fzMetaSync(true)">Actualizar</button>` : "Elige al menos una; el gasto se suma."}
      ${errores.length ? `<br><span class="rojo">No se pudo leer: ${errores.map(e => esc(e.name)).join(", ")}</span>` : ""}
    </small>
    ${otra ? `<label class="fz-trm">1 USD = <input type="number" min="100" step="0.5" value="${st.config?.trm || ""}" placeholder="${s?.trm || "TRM"}" onchange="fzTrm(this.value)"> COP <small>${st.config?.trm ? "tu TRM · borra para usar la del día" : s?.trmFuente ? `TRM ${esc(s.trmFuente)}` : "TRM del día"}</small></label>` : ""}`;
}

function cabecera(titulo, desc, icono) {
  const c = st.config || {};
  const origen = st.origen;
  return `
  <header class="fz-head">
    <div>
      <h1><i data-lucide="${icono}"></i> ${titulo}</h1>
      <p>${desc}</p>
    </div>
  </header>
  <section class="fz-card fz-fuente">
    <p class="fz-fuente-intro">Conecta <b>Dropi</b> y <b>Meta</b> en <a href="#/integraciones" onclick="goTo('integraciones');return false">Integraciones</a>, elige tu cuenta de Dropi y de Meta a continuación para que los datos se llenen automáticamente.</p>
    <div class="fz-fuente-grid">
      <div class="fz-fuente-col">
        <span class="fz-fuente-tit">ORIGEN DE LOS DATOS</span>
        <label class="fz-sel-caja">
          <span class="fz-sel-ico"><i data-lucide="database"></i></span>
          <select onchange="fzOrigen(this.value)">
            <option value="" ${origen ? "" : "selected"} disabled>Elige un origen...</option>
            <option value="CO" ${origen === "CO" ? "selected" : ""}>🇨🇴 Reporte Dropi (Excel) · Colombia${origen === "CO" && c.cuenta ? ` · ${esc(c.cuenta)}` : ""}</option>
            <option value="EC" ${origen === "EC" ? "selected" : ""}>🇪🇨 Reporte Dropi (Excel) · Ecuador${origen === "EC" && c.cuenta ? ` · ${esc(c.cuenta)}` : ""}</option>
          </select>
          <i data-lucide="chevron-down"></i>
        </label>
        ${origen ? `
        <div class="fz-origen-fila">
          <div class="fz-origen-info">
            ${c.desde
              ? `<span class="fz-ok">● ${st.lineas.length ? new Set(st.lineas.map(l => l.ordenId)).size : 0} pedidos del ${fechaCorta(c.desde)} al ${fechaCorta(c.hasta)}</span><small>Última carga ${hace(c.ultimaImportacion)}</small>`
              : `<span class="fz-vacio-txt">Aún no hay pedidos de ${PAIS_NOMBRE[st.pais]}. Sube el Excel de Dropi.</span>`}
          </div>
          <label class="fz-btn ${c.desde ? "claro" : ""} chico">
            <i data-lucide="upload"></i> ${c.desde ? "Actualizar Excel" : "Subir Excel de Dropi"}
            <input type="file" accept=".xlsx" hidden onchange="fzSubirExcel(this)">
          </label>
          ${st.dropi?.[st.pais] ? `<button class="fz-btn chico fz-dropi-btn" id="fzDropiAct" onclick="fzDropiActualizar()"><i data-lucide="refresh-cw"></i> Actualizar desde Dropi</button>` : ""}
        </div>
        ${(() => { const n = new Set(st.lineas.filter(l => l.estimado).map(l => l.ordenId)).size; return n ? `<small class="fz-cta-ayuda">${n} pedido${n === 1 ? "" : "s"} traído${n === 1 ? "" : "s"} de Dropi conectado con costos <b>estimados</b> (proveedor y flete de tu último Excel del producto). Sube el Excel para dejar los reales.</small>` : ""; })()}` : ""}
      </div>
      <div class="fz-fuente-col">
        <span class="fz-fuente-tit"><span class="fz-meta-logo">∞</span> CUENTAS PUBLICITARIAS <small>de aquí sale el gasto de Meta</small></span>
        ${origen ? selectorCuentas() : `<div class="fz-cta-caja apagada"><span class="fz-cta-ico">∞</span><span class="fz-cta-txt fz-placeholder">Elige cuenta(s)...</span><i data-lucide="chevron-down"></i></div>`}
        ${origen ? estadoMeta() : `<small class="fz-cta-ayuda">Elige al menos una; el gasto se suma.</small>`}
      </div>
    </div>
    ${origen ? `
    <details class="fz-ayuda">
      <summary>¿Qué Excel subo?</summary>
      <p>En Dropi → <b>Mis pedidos</b> → descarga el reporte <b>"órdenes con productos"</b> del rango que quieras (por ejemplo el mes). Puedes subirlo las veces que quieras: los pedidos se <b>actualizan</b> (cambian de estado), no se duplican.
      Los datos de tus clientes (nombre, teléfono, documento, dirección) <b>no se suben</b>: el Excel se lee aquí en tu navegador y solo se envían las columnas de pedidos.
      Si conectas Dropi en <b>Integraciones</b>, los pedidos nuevos y sus estados llegan solos (con costos estimados) y el Excel solo hace falta para dejar los costos reales.</p>
    </details>` : `
    <div class="fz-elige">
      <b>ELIGE UN ORIGEN ARRIBA PARA CONTINUAR</b>
      <p>Reporte mensual Dropi (tu Excel) o una cuenta Dropi.<br>Elige una cuenta publicitaria para llenar su gasto automáticamente, de lo contrario llena la pauta manualmente.</p>
    </div>`}
  </section>`;
}

window.fzOrigen = async (v) => {
  if (v !== "CO" && v !== "EC") return;
  st.origen = v;
  try { localStorage.setItem("fz_origen", v); } catch {}
  await window.fzPais(v);
};

window.fzCuentasAbrir = (abrir) => {
  st.meta.abierto = abrir === undefined ? !st.meta.abierto : !!abrir;
  rePintar();
  if (!st.meta.abierto && st.meta.pendiente) { st.meta.pendiente = false; fzMetaSync(true); }
};

window.fzCuenta = async (id, marcada) => {
  const set = new Set(st.config?.metaCuentas || []);
  if (marcada) set.add(id); else set.delete(id);
  try {
    const r = await api("PUT", "/api/finanzas/config", { pais: st.pais, metaCuentas: [...set] });
    st.config.metaCuentas = r.metaCuentas;
    st.meta.sync = null;
    st.meta.pendiente = true;   // se trae el gasto al cerrar la lista
    rePintar();
  } catch (err) { avisar(err.message, "error"); }
};

window.fzTrm = async (v) => {
  try {
    const r = await api("PUT", "/api/finanzas/config", { pais: st.pais, trm: Number(v) });
    st.config.trm = r.trm;
    await fzMetaSync(false);
  } catch (err) { avisar(err.message, "error"); }
};

// Rango a traer de Meta: lo que se está viendo (día elegido + vista por rango), hasta hoy
function rangoMeta() {
  const hoy = hoyISO();
  const fechas = [sumarDias(hoy, -30), st.dia || hoy, rangoFechas()[0]].filter(Boolean).sort();
  return { desde: fechas[0], hasta: hoy };
}

async function metaSync(forzar = false) {
  if (!st.origen || !st.meta.estado?.conectado || !(st.config?.metaCuentas || []).length) { st.meta.sync = null; return; }
  const { desde, hasta } = rangoMeta();
  const pais = st.pais;
  st.meta.cargando = true; st.meta.error = "";
  rePintar();
  try {
    const r = await api("POST", "/api/finanzas/meta/sincronizar", { pais: st.pais, desde, hasta, forzar });
    if (pais !== st.pais) return;
    // La pauta de ese rango se reemplaza por la que quedó guardada
    for (const k of Object.keys(st.pauta)) { const f = k.slice(0, 10); if (f >= r.desde && f <= r.hasta) delete st.pauta[k]; }
    for (const p of r.pauta || []) st.pauta[`${p.fecha}|${p.clave}`] = p;
    st.meta.sync = r; st.meta.rango = { desde: r.desde, hasta: r.hasta };
  } catch (err) {
    st.meta.error = err.message;
  } finally {
    st.meta.cargando = false;
    rePintar();
  }
}
window.fzMetaSync = (forzar) => metaSync(!!forzar);

// Si te vas a un día más viejo de lo que ya se trajo, se trae
function metaAlDia() {
  const r = st.meta.rango;
  if (!st.meta.cargando && st.meta.sync && r && st.dia && st.dia < r.desde) metaSync(false);
}

function sinOrigen(view, titulo, icono) {
  view.innerHTML = `<div class="fz-page">${cabecera(titulo, "Elige de dónde salen tus pedidos y tu gasto en publicidad.", icono)}</div>`;
  iconos();
}

function rePintar() {
  const view = $("view");
  if (!view || !st.pagina) return;
  const y = window.scrollY;
  PAGINAS[st.pagina](view);
  window.scrollTo(0, y);
}

window.fzPais = async (p) => {
  st.pais = p === "EC" ? "EC" : "CO";
  st.rep.guardado = null;
  try { localStorage.setItem("fz_pais", st.pais); } catch {}
  st.dia = null;
  await refrescar(true);
};

window.fzSubirExcel = async (input) => {
  const file = input.files?.[0];
  input.value = "";
  if (!file) return;
  if (!/\.xlsx$/i.test(file.name)) return avisar("Sube el archivo .xlsx que descargas de Dropi", "error");
  avisar("Leyendo el Excel...");
  try {
    const filas = await leerExcel(await file.arrayBuffer());
    const { lineas, conProductos, ordenes } = leerReporteDropi(filas);
    if (!lineas.length) throw new Error("No encontramos pedidos en el Excel");
    if (!conProductos && !confirm("Este Excel no trae el nombre del producto. Para el Control Diario necesitas el reporte \"órdenes con productos\". ¿Subirlo igual?")) return;
    const r = await api("POST", "/api/finanzas/importar", { pais: st.pais, cuenta: st.config?.cuenta || `${PAIS_NOMBRE[st.pais]} Dropi`, lineas });
    avisar(`${ordenes} pedidos cargados (${r.nuevas} nuevos, ${r.actualizadas} actualizados) ✓`);
    st.dia = null;
    await refrescar(true);
  } catch (err) {
    avisar(err.message, "error");
  }
};

async function refrescar(forzar = false) {
  const view = $("view");
  if (!view || !st.pagina) return;
  try {
    if (st.origen && st.pais !== st.origen) st.pais = st.origen;
    await cargar(forzar);
    PAGINAS[st.pagina](view);
    if (st.origen && !st.meta.sync && !st.meta.cargando) metaSync(false);
  } catch (err) {
    view.innerHTML = `<div class="fz-page"><p class="est-error">${esc(err.message)}</p></div>`;
  }
}

const vacio = () => `<section class="fz-card fz-vacio">
  <i data-lucide="file-spreadsheet"></i>
  <h3>Sube tu primer Excel de Dropi</h3>
  <p>Con el reporte de "órdenes con productos" armamos tu control diario, tu reporte financiero y tu logística.</p>
</section>`;

// =============================================
// CONTROL DIARIO
// =============================================
// Pedidos de Shopify con el costo del proveedor y el flete que tiene ese producto en Dropi
function lineasShopify() {
  return costearConDropi(st.shop.lineas || [], st.lineas || [], grupos(), st.dia);
}
// Días que hay que traer de Shopify: los 14 alrededor del día elegido + los de la Vista por rango (máximo 62)
function ventanaShopify() {
  const hoy = hoyISO();
  const dh = sumarDias(st.dia, 6) > hoy ? hoy : sumarDias(st.dia, 6);
  const dd = sumarDias(dh, -13);
  const [rd, rh0] = rangoFechas();
  const rh = rh0 > hoy ? hoy : rh0;
  const hasta = rh > dh ? rh : dh;
  let desde = rd && rd < dd ? rd : dd;
  if (desde < sumarDias(hasta, -62)) desde = sumarDias(hasta, -62);
  return [desde, hasta];
}
function faltaShopify() {
  const s = st.shop, [desde, hasta] = ventanaShopify();
  return s.pais !== st.pais || desde < s.desde || hasta > s.hasta;
}
// Pedidos para la Vista por rango: con Shopify elegido, los días que trajo Shopify salen de Shopify
// y los anteriores, del Excel de Dropi (así no se cuentan dos veces)
function lineasRango() {
  const s = st.shop;
  if (st.fuente !== "shopify" || s.pais !== st.pais || !s.desde) return st.lineas;
  return [...st.lineas.filter(l => l.fecha < s.desde), ...lineasShopify()];
}
// Trae de Shopify los pedidos que faltan (si no los tiene ya)
async function cargarShopify(forzar = false) {
  const s = st.shop;
  if (!forzar && !faltaShopify()) return;
  if (s.cargando) return;
  const [desde, hasta] = ventanaShopify();
  s.cargando = true; s.error = ""; s.motivo = "";
  if (window.enPantalla("control-diario")) renderControl($("view"));
  try {
    const r = await api("GET", `/api/finanzas/shopify-pedidos?pais=${st.pais}&desde=${desde}&hasta=${hasta}${forzar ? "&forzar=1" : ""}`);
    Object.assign(s, { pais: st.pais, desde, hasta, lineas: r.lineas || [], error: r.error || "", motivo: r.motivo || "", sinTienda: !!r.sinTienda, tiendas: r.tiendas || [], actualizado: new Date() });
  } catch (e) { s.error = e.message; s.pais = null; }
  s.cargando = false;
  if (window.enPantalla("control-diario")) { const y = window.scrollY; renderControl($("view")); window.scrollTo(0, y); }
}
window.fzFuente = (f) => {
  st.fuente = f === "shopify" ? "shopify" : "dropi";
  try { localStorage.setItem("fz_fuente", st.fuente); } catch {}
  renderControl($("view"));
  if (st.fuente === "shopify") cargarShopify();
};
window.fzShopifyActualizar = () => cargarShopify(true);
window.fzEnlazarShopify = async (shopifyId, clave) => {
  const prod = productos().find(p => p.clave === clave);
  const dropiId = prod ? [...prod.productoIds][0] || "" : "";
  try {
    await api("PUT", "/api/finanzas/shopify-enlace", { pais: st.pais, shopifyId, dropiId });
    avisar(dropiId ? "Listo: enlazado con tu producto de Dropi" : "Enlace quitado");
    await cargarShopify(true);
  } catch (e) { avisar(e.message, "error"); }
};

// Aviso y estado de los pedidos de Shopify (arriba de la tabla)
function bloqueShopify() {
  const s = st.shop;
  if (s.cargando) return `<p class="fz-mini"><i data-lucide="loader"></i> Trayendo tus pedidos de Shopify…</p>`;
  if (s.sinTienda) return `<div class="fz-aviso-shop">No tienes una tienda de Shopify conectada para ${PAIS_NOMBRE[st.pais]}. Conéctala en <a href="#integraciones" onclick="goTo('integraciones');return false">Integraciones</a> y elígele el país.</div>`;
  if (s.error) return `<div class="fz-aviso-shop rojo"><b>No se pudieron traer los pedidos de Shopify:</b> ${esc(s.error)}${s.motivo === "permiso" ? `<br>En el Dev Dashboard de tu app de Shopify agrega el permiso <b>read_orders</b> (Versions → Access scopes), dale Release y aprueba la actualización en la tienda. Luego dale Actualizar aquí.` : ""}<br><button class="fz-btn claro chico" style="margin-top:8px" onclick="fzShopifyActualizar()"><i data-lucide="refresh-cw"></i> Actualizar</button></div>`;
  const delDia = lineasShopify().filter(l => l.fecha === st.dia);
  const pedidos = new Set(delDia.map(l => l.ordenId)).size;
  const sueltos = new Map();
  for (const l of delDia) if (!l.enlazado && l.shopifyId) sueltos.set(l.shopifyId, l.producto);
  const sinCosto = [...new Set(delDia.filter(l => l.enlazado && l.sinCosto).map(l => l.producto))];
  return `
    <p class="fz-mini">${pedidos} pedido(s) en Shopify el ${fechaCorta(st.dia)}${s.tiendas.length ? ` · ${esc(s.tiendas.join(", "))}` : ""}. Todos cuentan como <b>sin confirmar</b> hasta que llegue el Excel de Dropi; los cancelados en Shopify salen como cancelados. El costo del proveedor y el flete salen de tus pedidos de Dropi de ese producto. <button class="fz-link" onclick="fzShopifyActualizar()">Actualizar</button></p>
    ${sueltos.size ? `<div class="fz-aviso-shop"><b>Enlaza estos productos con su producto de Dropi</b> para que salga la utilidad (sin enlace no tienen costo ni flete):
      ${[...sueltos].map(([id, nombre]) => `<div class="fz-enlace"><span>${esc(nombre)}</span><select onchange="fzEnlazarShopify('${esc(id)}', this.value)"><option value="">Elige el producto de Dropi…</option>${productos().filter(p => !String(p.clave).includes("shp:")).map(p => `<option value="${esc(p.clave)}">${esc(p.nombre)}</option>`).join("")}</select></div>`).join("")}</div>` : ""}
    ${sinCosto.length ? `<p class="fz-mini rojo">Sin pedidos en Dropi para sacar el costo: ${esc(sinCosto.join(", "))}. La utilidad de esos sale sin costo de proveedor ni flete.</p>` : ""}`;
}

function filasDelDia() {
  if (st.fuente === "shopify") {
    return controlDiario(lineasShopify(), { desde: st.dia, hasta: st.dia, grupos: grupos(), ...opcionesControl() });
  }
  return controlDiario(st.lineas, { desde: st.dia, hasta: st.dia, grupos: grupos(), ...opcionesControl() });
}

function cancelacion30() {
  const hasta = st.config?.hasta; if (!hasta) return null;
  const desde = sumarDias(hasta, -29);
  const t = totalesControl(controlDiario(st.lineas, { desde, hasta, grupos: grupos(), devPct: 0 }));
  return t.pedidos ? t.pctCanc : null;
}

function renderControl(view) {
  if (!window.enPantalla("control-diario")) return;
  const c = st.config;
  const filas = c?.desde ? filasDelDia() : [];
  const t = totalesControl(filas);
  const canc = cancelacion30();

  if (!st.origen) return sinOrigen(view, "Control Diario", "calendar-check");
  view.innerHTML = `
  <div class="fz-page">
    ${cabecera("Control Diario", "Tu <b>utilidad real diaria</b> por producto: cruza tus pedidos, cancelaciones y devoluciones de Dropi con lo que gastaste en pauta.", "calendar-check")}
    ${guiaControl()}
    ${!c?.desde ? vacio() : `
    <section class="fz-card fz-dia">
      <small>ELIGE EL DÍA</small>
      <div class="fz-dia-nav">
        <button class="fz-flecha" onclick="fzDia(-1)" title="Día anterior con datos"><i data-lucide="chevron-left"></i></button>
        <label class="fz-dia-caja">
          <b>${nombreDia(st.dia)}</b><span>${fechaCorta(st.dia)}</span>
          <input type="date" value="${st.dia}" min="${c.desde}" max="${hoyISO()}" onchange="fzIrDia(this.value)">
        </label>
        <button class="fz-flecha" onclick="fzDia(1)" title="Día siguiente con datos"><i data-lucide="chevron-right"></i></button>
      </div>
      <div class="fz-pedidos-de">
        <span>Pedidos de:</span>
        <button class="${st.fuente === "dropi" ? "on" : ""}" onclick="fzFuente('dropi')"><i data-lucide="file-spreadsheet"></i> Dropi (Excel)</button>
        <button class="${st.fuente === "shopify" ? "on" : ""}" onclick="fzFuente('shopify')"><i data-lucide="shopping-bag"></i> Shopify (en vivo)</button>
      </div>
      ${st.fuente === "shopify" ? bloqueShopify() : ""}
      <p class="fz-mini">${st.fuente === "shopify" ? `Los pedidos se traen de Shopify. Cuando subas el Excel de Dropi, vuelve a "Dropi" para ver cancelados y confirmados reales.` : c.dias.includes(st.dia) ? `Pedidos de este día traídos del Excel de Dropi.` : `Este día no tiene pedidos en tus Excel.${st.dia > (c.hasta || "") ? ` <button class="fz-link" onclick="fzFuente('shopify')">Míralos en Shopify</button>` : ""}`} ${(c.metaCuentas || []).length && st.meta.estado?.conectado ? `El gasto de Meta se trae solo de tus cuentas publicitarias.` : `La pauta la escribes en la lista (o elige tus cuentas publicitarias arriba y se trae sola).`}</p>
    </section>

    <div class="fz-acciones">
      <h2>${nombreDia(st.dia)} <span>${fechaCorta(st.dia)}</span></h2>
      <div>
        ${(c.metaCuentas || []).length && st.meta.estado?.conectado ? `<span class="fz-tip" data-tip="Revisa el gasto de Meta del ${fechaCorta(st.dia)} antes de que entre a tus números"><button class="fz-btn claro fz-btn-meta" onclick="fzRevisar()" ${st.meta.cargando ? "disabled" : ""}><span class="fz-meta-logo">∞</span> Actualizar Pauta</button></span>` : ""}
        <button class="fz-btn claro" onclick="fzAbrirGrupos()"><i data-lucide="combine"></i> Agrupar productos ${grupos().length ? `<em>${grupos().length}</em>` : ""}</button>
        <button class="fz-btn claro" onclick="fzExportarDia()"><i data-lucide="download"></i> Exportar</button>
      </div>
    </div>

    <section class="fz-card fz-tienda">
      <b>TU TIENDA</b>
      <span>Cancelaciones <strong>${c.cancPct !== null && c.cancPct !== undefined ? pct(c.cancPct) : canc === null ? "—" : pct(canc)}</strong> <small>${c.cancPct !== null && c.cancPct !== undefined ? `lo pusiste tú · real ${canc === null ? "—" : pct(canc)}` : "últimos 30 días"} · se usa en pedidos sin datos de Dropi</small></span>
      <span>Devoluciones <strong>${pct(c.devPct, 0)}</strong> <small>se usa en los productos sin % propio</small></span>
      <span>Flete promedio <strong>${c.fletePromedio ? formatear(c.fletePromedio, st.pais) : "—"}</strong> <small>solo cuando Dropi no trae flete</small></span>
      <button class="fz-btn claro chico" onclick="fzEditarDev()"><i data-lucide="pencil"></i> Editar</button>
    </section>

    <section class="fz-card">
      <div class="fz-card-head"><h3><i data-lucide="shopping-bag"></i> Productos que vendiste el ${fechaCorta(st.dia)}</h3><small>edita aquí y la tabla de abajo se llena sola</small></div>
      <div class="fz-scroll">
        <table class="fz-tabla fz-edit">
          <thead><tr><th>Producto</th><th>Tipo</th><th class="n">Pedidos</th><th class="n">Uds</th><th class="n">% Canc</th><th class="n">% Dev</th><th class="n">Precio venta (pedido)</th><th class="n">Costo prov. (unidad)</th><th class="n">Meta</th><th class="n">TikTok</th><th></th></tr></thead>
          <tbody>
            ${filas.map((f, i) => `
              <tr>
                <td><b>${esc(f.nombre)}</b>${f.fallido ? ` <span class="fz-tag rojo">sin ventas</span>` : ""}${f.manual ? ` <span class="fz-tag" title="Escribiste las unidades a mano: cada una cuenta como un pedido">a mano</span>` : ""}${f.sinPrecio ? `<br><small class="rojo">No hay pedidos de este producto para sacar precio y costo</small>` : ""}</td>
                <td><select class="fz-tipo ${f.tipo}" onchange="fzPauta(${i}, 'tipo', this.value)"><option value="testeo" ${f.tipo === "testeo" ? "selected" : ""}>TESTEO</option><option value="escala" ${f.tipo === "escala" ? "selected" : ""}>ESCALA</option></select></td>
                <td class="n">${f.pedidos}</td>
                <td class="n"><span class="fz-input ${f.udsEditado ? "editado" : ""}" title="${f.udsEditado ? "Lo escribiste tú. Bórralo para volver a las del pedido" : "Unidades del pedido. Cámbialas si no cuadran"}"><input type="number" min="0" step="1" value="${f.uds}" onchange="fzPauta(${i}, 'uds', this.value)"></span></td>
                <td class="n"><span class="fz-input ${f.cancEditado ? "editado" : ""}" title="${f.cancEditado ? "Lo escribiste tú. Bórralo para volver al real" : "% real de cancelados de este día. Cámbialo si quieres"}"><input type="number" min="0" max="100" step="0.5" value="${Math.round(f.pctCanc * 10) / 10}" onchange="fzPauta(${i}, 'cancPct', this.value)">%</span></td>
                <td class="n"><span class="fz-input"><input type="number" min="0" max="95" step="0.5" value="${f.devPct}" onchange="fzPauta(${i}, 'devPct', this.value)">%</span></td>
                <td class="n"><span class="fz-input ${f.precioEditado ? "editado" : ""}" title="${f.precioEditado ? "Lo escribiste tú. Bórralo para volver al de los pedidos" : f.precioHeredado ? "El último precio que escribiste para este producto" : "Lo que paga el cliente por pedido. Escríbelo si vendiste por WhatsApp u otro lado"}">$<input type="number" min="0" step="any" value="${f.precio > 0 ? Math.round(f.precio * 100) / 100 : ""}" placeholder="0" onchange="fzPauta(${i}, 'precioVenta', this.value)"></span>${!(f.precio > 0) && f.pedidos > 0 ? `<br><small class="rojo">Falta el precio</small>` : ""}</td>
                <td class="n"><span class="fz-input ${f.provEditado ? "editado" : ""}" title="${f.provEditado ? "Lo escribiste tú. Bórralo para volver al de Dropi" : f.provHeredado ? "El último costo que escribiste para este producto" : "Costo del proveedor por unidad (de Dropi). Escríbelo si no viene"}">$<input type="number" min="0" step="any" value="${f.provUnidad > 0 ? Math.round(f.provUnidad * 100) / 100 : ""}" placeholder="0" onchange="fzPauta(${i}, 'provUnit', this.value)"></span>${!(f.provUnidad > 0) && f.pedidos > 0 ? `<br><small class="rojo">Falta el costo</small>` : ""}</td>
                <td class="n">${celdaMeta(f, i)}</td>
                <td class="n"><span class="fz-input">$<input type="number" min="0" step="any" value="${f.tiktok || ""}" placeholder="0" onchange="fzPauta(${i}, 'tiktok', this.value)"></span></td>
                <td>${f.fallido || f.manual ? `<button class="fz-icono peligro" title="Quitar" onclick="fzQuitarFallido(${i})"><i data-lucide="trash-2"></i></button>` : ""}</td>
              </tr>`).join("") || `<tr><td colspan="11" class="fz-sin">Sin pedidos este día.</td></tr>`}
          </tbody>
        </table>
      </div>
      <div class="fz-fallido">
        <select id="fzFallido"><option value="">+ Agregar testeo fallido (gastó pauta y no vendió)…</option>${productos().map(p => `<option value="${esc(p.clave)}">${esc(p.nombre)}</option>`).join("")}</select>
        <button class="fz-btn claro chico" onclick="fzAgregarFallido()">Agregar</button>
      </div>
    </section>

    ${avisoMetaDia()}

    ${filas.length ? `
    <section class="fz-utilidad ${t.utilidad < 0 ? "pierde" : ""}">
      <span><i data-lucide="wallet"></i> UTILIDAD DEL DÍA · ${nombreDia(st.dia).toUpperCase()} · ${fechaCorta(st.dia)}</span>
      <b>${$$s(t.utilidad)}</b>
    </section>
    <section class="fz-card sinpad">${tablaControl(filas, t, false)}</section>` : ""}

    ${rangoHTML()}
  `}
  </div>`;
  iconos();
  // Con Shopify elegido: traer los pedidos si faltan para este día o este país
  const sh = st.shop;
  if (st.fuente === "shopify" && !sh.cargando && !sh.error && faltaShopify()) cargarShopify();
}

// Celda Meta: si viene de Meta Ads se marca; si la escribiste tú, puedes volver a lo de Meta
function celdaMeta(f, i) {
  const p = st.pauta[`${st.dia}|${f.clave}`] || {};
  const conMeta = (st.config?.metaCuentas || []).length && st.meta.estado?.conectado;
  return `<span class="fz-input ${p.metaAuto ? "auto" : ""}" title="${p.metaAuto ? "Traído de Meta Ads. Si lo cambias, queda el tuyo." : ""}">$<input type="number" min="0" step="any" value="${f.meta || ""}" placeholder="0" onchange="fzPauta(${i}, 'meta', this.value)">${p.metaAuto ? `<em class="fz-meta-tag">∞</em>` : ""}</span>${conMeta && p.metaManual ? `<button class="fz-icono" title="Volver al gasto de Meta" onclick="fzVolverMeta(${i})"><i data-lucide="rotate-ccw"></i></button>` : ""}`;
}

window.fzVolverMeta = async (i) => {
  const fila = filasDelDia()[i];
  if (!fila) return;
  try {
    await guardarPauta(fila, { metaAuto: true });
    await metaSync(false);
  } catch (err) { avisar(err.message, "error"); }
};

// ---------- Guía ----------
function guiaControl() {
  let abierta = true;
  try { abierta = localStorage.getItem("fz_guia") !== "0"; } catch {}
  return `
  <details class="fz-card fz-guiacd" ${abierta ? "open" : ""} ontoggle="try{localStorage.setItem('fz_guia', this.open ? '1' : '0')}catch{}">
    <summary><i data-lucide="help-circle"></i> ¿Cómo llenar mi control diario? <span class="fz-guia-tag">guía rápida</span></summary>
    <ol class="fz-guia-pasos">
      <li><b>Elige de dónde salen tus pedidos</b>: tu reporte de Dropi en Excel (Colombia o Ecuador). Súbelo cuando quieras: los pedidos se actualizan, no se duplican.</li>
      <li><b>Elige tus cuentas publicitarias y pulsa «Actualizar Pauta»</b>: revisa campaña por campaña a qué producto va (CoDropX te sugiere por el nombre y el link del anuncio). Pulsa <b>«Guardar pauta»</b>: nada entra a tus números antes.</li>
      <li><b>Llena a mano el gasto de TikTok</b> en su casilla de la lista de productos. La tabla de control diario se llena sola.</li>
    </ol>
    <div class="fz-guia-tips">
      <p><i data-lucide="combine"></i><span>Si vendes el mismo producto de <b>varios proveedores</b>, Dropi lo guarda con nombres distintos. Únelos en <b>Agrupar productos</b> y cuentan como uno solo.</span></p>
      <p><i data-lucide="repeat"></i><span>Las campañas que asignas quedan guardadas: los <b>demás días se llenan solos</b> con esa misma asignación. Las nuevas te esperan en «Actualizar Pauta».</span></p>
    </div>
  </details>`;
}

// ---------- Aviso del día: lo de Meta que falta revisar ----------
function avisoMetaDia() {
  const s = st.meta.sync;
  if (!s?.campanas || st.dia < s.desde || st.dia > s.hasta) return "";
  const hoy = s.campanas.filter(c => (c.dias || {})[st.dia] > 0);
  if (!hoy.length) return "";
  const pendiente = hoy.filter(c => c.origen !== "manual" && c.origen !== "ignorada");
  const total = hoy.reduce((a, c) => a + c.dias[st.dia], 0);
  const falta = pendiente.reduce((a, c) => a + c.dias[st.dia], 0);
  if (!pendiente.length) return `<p class="fz-meta-ok"><span class="fz-meta-logo">∞</span> Pauta de Meta del ${fechaCorta(st.dia)} revisada: ${$$(total)} en ${hoy.length} campaña${hoy.length === 1 ? "" : "s"}. <button class="fz-link" onclick="fzRevisar()">Ver</button></p>`;
  return `<button class="fz-meta-pend" onclick="fzRevisar()"><span class="fz-meta-logo">∞</span> <span><b>${$$(falta)}</b> de Meta del ${fechaCorta(st.dia)} sin revisar (${pendiente.length} campaña${pendiente.length === 1 ? "" : "s"}) · aún no cuentan en tu utilidad</span> <b class="fz-meta-pend-cta">Actualizar Pauta →</b></button>`;
}

// =============================================
// VENTANA "REVISA EL GASTO DE META" (un día)
// Nada entra a tus números hasta "Guardar pauta"
// =============================================
const rev = { abierta: false };

window.fzRevisar = async () => {
  if (!st.meta.sync || st.dia < (st.meta.rango?.desde || "") || st.dia > (st.meta.rango?.hasta || "")) await metaSync(false);
  const s = st.meta.sync;
  if (!s) return avisar(st.meta.error || "No se pudo traer el gasto de Meta", "error");
  const cuentas = Object.fromEntries((st.meta.estado?.cuentas || []).map(c => [c.account_id, c.name]));
  rev.fecha = st.dia;
  rev.monedaPais = s.moneda; rev.ver = s.moneda; rev.trm = s.trm; rev.trmFuente = s.trmFuente;
  rev.filas = s.campanas.filter(c => (c.dias || {})[st.dia] > 0).map(c => {
    const clave = c.origen === "ignorada" ? "x" : (c.clave || "");
    return { id: c.id, nombre: c.nombre, cuenta: cuentas[c.account_id] || c.account_id, moneda: c.moneda, link: c.link || "", linkProducto: c.linkProducto,
      original: (c.diasOriginal || {})[st.dia] || 0, meta: c.dias[st.dia], gasto: c.dias[st.dia], editado: false,
      clave, claveInicial: clave, origen: c.origen };
  }).sort((a, b) => b.gasto - a.gasto);
  rev.productos = (s.productos || []).slice();
  // + los productos que vendieron ese día en Shopify (enlazados a Dropi o no)
  rev.shopDia = new Set();
  try {
    await cargarShopify();
    if (st.shop.pais === st.pais && !st.shop.error) {
      for (const l of lineasShopify().filter(l => l.fecha === rev.fecha)) {
        const clave = claveProducto(l.productoId, grupos());
        rev.shopDia.add(clave);
        if (!rev.productos.some(p => p.clave === clave)) rev.productos.push({ clave, nombre: l.enlazado ? nombreDe(clave) : l.producto, shopify: true });
      }
    }
  } catch {}
  rev.productos.sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
  rev.tab = rev.filas.some(f => !f.clave) ? "sin" : "asig";
  rev.buscar = ""; rev.sel = new Set(); rev.producto = "";
  rev.abierta = true;
  pintarRev(true);
};

const nombreProd = (clave) => rev.productos.find(p => p.clave === clave)?.nombre || nombreDe(clave);
const verMonto = (v) => rev.ver === rev.monedaPais ? v : rev.ver === "USD" ? v / rev.trm : v * rev.trm;
const deVer = (v) => rev.ver === rev.monedaPais ? v : rev.ver === "USD" ? v * rev.trm : v / rev.trm;
const fmtVer = (v) => rev.ver === "USD" ? `$${(Number(v) || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : `$${Math.round(Number(v) || 0).toLocaleString("es-CO")}`;
const tabDe = (f) => (!f.clave ? "sin" : f.clave === "x" ? "otras" : "asig");

function pintarRev(entero = false) {
  let el = $("fzRev");
  if (!rev.abierta) { el?.remove(); document.body.classList.remove("fz-sin-scroll"); return; }
  if (!el || entero) {
    el?.remove();
    el = document.createElement("div");
    el.id = "fzRev"; el.className = "fz-rev-fondo";
    el.onclick = (e) => { if (e.target === el) fzRevCerrar(); };
    el.innerHTML = `
    <div class="fz-rev" role="dialog" aria-modal="true" aria-label="Revisa el gasto de Meta">
      <header class="fz-rev-head">
        <div><h2>Revisa el gasto de Meta</h2><p>Cada campaña va a un producto. Nada entra a tus números hasta que guardes. <b>${fechaCorta(rev.fecha)}</b></p></div>
        <div class="fz-rev-moneda" id="fzRevMoneda"></div>
        <button class="fz-rev-x" onclick="fzRevCerrar()" title="Cerrar"><i data-lucide="x"></i></button>
      </header>
      <div class="fz-rev-kpis" id="fzRevKpis"></div>
      <div class="fz-rev-cuerpo">
        <section class="fz-rev-camp">
          <div class="fz-rev-camp-head"><b>CAMPAÑAS DE META</b><label class="fz-rev-buscar"><i data-lucide="search"></i><input type="search" placeholder="Buscar campaña..." oninput="fzRevBuscar(this.value)"></label></div>
          <div class="fz-rev-tabs" id="fzRevTabs"></div>
          <div class="fz-rev-masivo" id="fzRevMasivo"></div>
          <div class="fz-rev-lista" id="fzRevLista"></div>
        </section>
        <aside class="fz-rev-prod"><div class="fz-rev-prod-head"><b>TUS PRODUCTOS</b><small>pulsa uno para ver lo suyo · arrastra campañas aquí</small></div><div id="fzRevProd"></div></aside>
      </div>
      <footer class="fz-rev-pie">
        <button class="fz-btn claro fz-rev-volver" onclick="fzRevVolver()"><i data-lucide="rotate-ccw"></i> Volver a los datos de Meta</button>
        <span></span>
        <button class="fz-btn claro" onclick="fzRevCerrar()">Cancelar</button>
        <button class="fz-btn" id="fzRevGuardar" onclick="fzRevGuardar()"><i data-lucide="check"></i> Guardar pauta</button>
      </footer>
    </div>`;
    document.body.appendChild(el);
    document.body.classList.add("fz-sin-scroll");
  }
  // Moneda
  $("fzRevMoneda").innerHTML = rev.monedaPais === "COP" || rev.filas.some(f => f.moneda !== rev.monedaPais)
    ? `<div class="fz-seg">${["COP", "USD"].map(m => `<button class="${rev.ver === m ? "on" : ""}" onclick="fzRevMonedaVer('${m}')">${m}</button>`).join("")}</div><small>1 USD = ${Number(rev.trm).toLocaleString("es-CO", { maximumFractionDigits: 2 })} COP${rev.trmFuente ? ` · ${esc(rev.trmFuente)}` : ""}</small>` : "";
  // KPIs
  const suma = (arr) => arr.reduce((a, f) => a + f.gasto, 0);
  const asignada = suma(rev.filas.filter(f => tabDe(f) === "asig")), sinAsig = suma(rev.filas.filter(f => tabDe(f) === "sin"));
  $("fzRevKpis").innerHTML = `
    <div><small>CAMPAÑAS</small><b>${rev.filas.length}</b></div>
    <div><small>PAUTA TOTAL</small><b>${fmtVer(verMonto(suma(rev.filas)))}</b></div>
    <div class="verde"><small>ASIGNADA</small><b>${fmtVer(verMonto(asignada))}</b></div>
    <div class="${sinAsig > 0 ? "alerta" : ""}"><small>SIN ASIGNAR</small><b>${fmtVer(verMonto(sinAsig))}</b></div>`;
  // Pestañas
  const q = normalizar(rev.buscar);
  const visibles = rev.filas.filter(f => (!q || normalizar(f.nombre).includes(q)) && (!rev.producto || f.clave === rev.producto));
  const cuenta = (t) => visibles.filter(f => tabDe(f) === t).length;
  $("fzRevTabs").innerHTML = [["sin", "Sin asignar"], ["asig", "Ya asignadas"], ["otras", "Otras"]].map(([k, tx]) =>
    `<button class="${rev.tab === k ? "on" : ""} ${k}" onclick="fzRevTab('${k}')">${tx} <em>${cuenta(k)}</em></button>`).join("")
    + (rev.producto ? `<span class="fz-rev-filtro">${esc(nombreProd(rev.producto))} <button onclick="fzRevProducto('')" title="Quitar filtro">×</button></span>` : "");
  // Lista
  const filas = visibles.filter(f => tabDe(f) === rev.tab);
  const opciones = (f) => `<option value="" ${!f.clave ? "selected" : ""}>Sin asignar...</option><option value="__nuevo">+ Crear producto nuevo</option>${rev.productos.map(p => `<option value="${esc(p.clave)}" ${f.clave === p.clave ? "selected" : ""}>${esc(p.nombre)}</option>`).join("")}<option value="x" ${f.clave === "x" ? "selected" : ""}>Otras (no es de un producto)</option>`;
  $("fzRevLista").innerHTML = filas.map(f => {
    const i = rev.filas.indexOf(f);
    return `
    <div class="fz-rev-fila ${rev.sel.has(i) ? "sel" : ""}" draggable="true" ondragstart="fzRevArrastrar(event, ${i})">
      <input type="checkbox" ${rev.sel.has(i) ? "checked" : ""} onchange="fzRevSel(${i}, this.checked)" aria-label="Seleccionar">
      <span class="fz-rev-asa" title="Arrastra a un producto"><i data-lucide="grip-vertical"></i></span>
      <div class="fz-rev-nombre">
        <b>${esc(f.nombre)}</b>
        <span class="fz-rev-tags">
          ${f.linkProducto === false ? `<span class="fz-rtag rojo" title="${esc(f.link)}"><i data-lucide="ban"></i> Link sin producto</span>` : f.linkProducto ? `<span class="fz-rtag azul" title="${esc(f.link)}"><i data-lucide="link"></i> Link a producto</span>` : ""}
          ${f.clave && f.clave !== "x" && f.origen === "auto" && f.clave === f.claveInicial ? `<span class="fz-rtag sug">sugerida</span>` : ""}
          ${f.editado ? `<span class="fz-rtag edit">editado</span>` : ""}
          <small>${esc(f.cuenta)}${f.moneda !== rev.monedaPais ? ` · ${esc(f.moneda)} ${f.moneda === "USD" ? "$" + f.original.toFixed(2) : Math.round(f.original).toLocaleString("es-CO")}` : ""}</small>
        </span>
      </div>
      <label class="fz-rev-monto">$<input type="number" min="0" step="any" value="${rev.ver === "USD" ? verMonto(f.gasto).toFixed(2) : Math.round(verMonto(f.gasto))}" onchange="fzRevMonto(${i}, this.value)"></label>
      <select onchange="fzRevAsignar(${i}, this.value)">${opciones(f)}</select>
      ${f.clave === "x" ? `<button class="fz-rev-quitar" title="Volver a sin asignar" onclick="fzRevAsignar(${i}, '')"><i data-lucide="undo-2"></i></button>`
        : `<button class="fz-rev-quitar" title="Mandar a Otras" onclick="fzRevAsignar(${i}, 'x')"><i data-lucide="x"></i></button>`}
    </div>`;
  }).join("") || `<p class="fz-rev-vacio">${rev.tab === "sin" ? (rev.filas.length ? "¡Todo asignado! 🎉" : "Meta no tiene gasto este día en tus cuentas elegidas.") : rev.tab === "asig" ? "Aún no hay campañas asignadas." : "Aquí van las campañas que no son de un producto (marca, pruebas, etc.)."}</p>`;
  // Masivo
  $("fzRevMasivo").innerHTML = rev.sel.size ? `<b>${rev.sel.size} seleccionada${rev.sel.size === 1 ? "" : "s"}</b> → <select onchange="fzRevAsignarSel(this.value)"><option value="">Asignar a...</option><option value="__nuevo">+ Crear producto nuevo</option>${rev.productos.map(p => `<option value="${esc(p.clave)}">${esc(p.nombre)}</option>`).join("")}<option value="x">Otras</option></select> <button class="fz-link" onclick="fzRevSelTodo(false)">Quitar selección</button>`
    : filas.length > 1 ? `<button class="fz-link" onclick="fzRevSelTodo(true)">Seleccionar las ${filas.length}</button>` : "";
  // Productos: los que vendieron ese día + los que ya tienen campañas
  const delDia = new Set(controlDiario(st.lineas, { desde: rev.fecha, hasta: rev.fecha, grupos: grupos(), devPct: 0 }).filter(f => f.pedidos).map(f => f.clave));
  for (const k of rev.shopDia || []) delDia.add(k);
  rev.filas.forEach(f => { if (f.clave && f.clave !== "x") delDia.add(f.clave); });
  const prods = [...delDia].map(clave => ({ clave, nombre: nombreProd(clave), gasto: suma(rev.filas.filter(f => f.clave === clave)), n: rev.filas.filter(f => f.clave === clave).length }))
    .sort((a, b) => b.gasto - a.gasto || a.nombre.localeCompare(b.nombre, "es"));
  $("fzRevProd").innerHTML = prods.length ? prods.map(p => `
    <button class="fz-rev-p ${rev.producto === p.clave ? "on" : ""} ${p.n ? "" : "sin"}" onclick="fzRevProducto('${esc(p.clave)}')"
      ondragover="event.preventDefault(); this.classList.add('drop')" ondragleave="this.classList.remove('drop')" ondrop="fzRevSoltar(event, '${esc(p.clave)}')">
      <span><b>${esc(p.nombre)}</b><small>${p.n ? `${p.n} campaña${p.n === 1 ? "" : "s"}` : "sin campañas"}</small></span>
      <em>${p.n ? fmtVer(verMonto(p.gasto)) : "—"}</em>
    </button>`).join("") : `<p class="fz-rev-vacio">Este día no tiene productos todavía. Aparecerán al asignarles campañas.</p>`;
  iconos();
}

const normalizar = (t) => String(t || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
window.fzRevCerrar = () => { rev.abierta = false; pintarRev(); };
window.fzRevTab = (t) => { rev.tab = t; rev.sel.clear(); pintarRev(); };
window.fzRevBuscar = (v) => { rev.buscar = v; pintarRev(); };
window.fzRevMonedaVer = (m) => { rev.ver = m; pintarRev(); };
window.fzRevProducto = (clave) => { rev.producto = rev.producto === clave ? "" : clave; if (rev.producto) rev.tab = "asig"; pintarRev(); };
window.fzRevSel = (i, v) => { if (v) rev.sel.add(i); else rev.sel.delete(i); pintarRev(); };
window.fzRevSelTodo = (v) => {
  rev.sel.clear();
  if (v) { const q = normalizar(rev.buscar); rev.filas.forEach((f, i) => { if (tabDe(f) === rev.tab && (!q || normalizar(f.nombre).includes(q)) && (!rev.producto || f.clave === rev.producto)) rev.sel.add(i); }); }
  pintarRev();
};
// "+ Crear producto nuevo": pide el nombre, lo guarda y le asigna la(s) campaña(s)
async function crearProductoRev(sugerido = "") {
  const nombre = (prompt("Nombre del producto nuevo:", sugerido) || "").trim();
  if (!nombre) return null;
  try {
    const p = await api("POST", "/api/finanzas/productos", { pais: st.pais, nombre });
    if (!rev.productos.some(x => x.clave === p.clave)) rev.productos = [...rev.productos, p].sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
    if (st.meta.sync?.productos && !st.meta.sync.productos.some(x => x.clave === p.clave)) st.meta.sync.productos.push(p);
    avisar(`Producto "${p.nombre}" creado ✓`);
    return p.clave;
  } catch (err) { avisar(err.message, "error"); return null; }
}
// Nombre sugerido a partir de la campaña: sin fechas, "TESTEO" ni lo que va después del guion
const nombreDeCampana = (n) => String(n || "").replace(/\b\d{1,2}\/\d{1,2}\/\d{2,4}\b/g, "").replace(/\btesteo\b/gi, "").split(/\s[-–|]\s/)[0].replace(/\s+/g, " ").trim();
window.fzRevAsignar = async (i, clave) => {
  const f = rev.filas[i]; if (!f) return;
  if (clave === "__nuevo") { clave = await crearProductoRev(nombreDeCampana(f.nombre)); if (!clave) return pintarRev(); }
  f.clave = clave; rev.sel.delete(i); pintarRev();
};
window.fzRevAsignarSel = async (clave) => {
  if (!clave) return;
  if (clave === "__nuevo") { clave = await crearProductoRev(nombreDeCampana(rev.filas[[...rev.sel][0]]?.nombre)); if (!clave) return pintarRev(); }
  for (const i of rev.sel) rev.filas[i].clave = clave; rev.sel.clear(); pintarRev();
};
window.fzRevMonto = (i, v) => {
  const f = rev.filas[i]; if (!f) return;
  const n = Math.max(0, deVer(Number(v) || 0));
  f.gasto = n; f.editado = Math.abs(n - f.meta) > (rev.monedaPais === "USD" ? 0.005 : 0.5);
  pintarRev();
};
window.fzRevArrastrar = (e, i) => { e.dataTransfer.setData("text/plain", String(i)); e.dataTransfer.effectAllowed = "move"; };
window.fzRevSoltar = (e, clave) => {
  e.preventDefault(); e.currentTarget.classList.remove("drop");
  const i = Number(e.dataTransfer.getData("text/plain"));
  const lote = rev.sel.has(i) ? [...rev.sel] : [i];
  for (const k of lote) if (rev.filas[k]) rev.filas[k].clave = clave;
  rev.sel.clear(); pintarRev();
};
window.fzRevVolver = () => {
  for (const f of rev.filas) { f.gasto = f.meta; f.editado = false; f.clave = f.claveInicial; }
  rev.sel.clear(); pintarRev();
  avisar("Volviste a los datos de Meta (aún sin guardar)");
};
window.fzRevGuardar = async () => {
  const btn = $("fzRevGuardar"); if (btn) btn.disabled = true;
  try {
    const nombres = {};
    for (const f of rev.filas) if (f.clave && f.clave !== "x") nombres[f.clave] = nombreProd(f.clave);
    const r = await api("POST", "/api/finanzas/meta/guardar", {
      pais: st.pais, fecha: rev.fecha, nombres,
      asignaciones: rev.filas.map(f => ({ campanaId: f.id, clave: f.clave, gasto: Math.round(f.gasto * 100) / 100, editado: f.editado }))
    });
    for (const k of Object.keys(st.pauta)) if (k.startsWith(rev.fecha + "|")) { const p = st.pauta[k]; if (p.metaAuto || p.metaManual) delete st.pauta[k]; }
    for (const p of r.pauta || []) st.pauta[`${p.fecha}|${p.clave}`] = p;
    rev.abierta = false; pintarRev();
    avisar(`Pauta del ${fechaCorta(r.fecha)} guardada ✓`);
    await metaSync(false);
  } catch (err) {
    avisar(err.message, "error");
    if (btn) btn.disabled = false;
  }
};
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && rev.abierta) fzRevCerrar(); });

const COLS_CONTROL = [["pedidos", "Pedidos"], ["sinConfirmar", "S/confirmar"], ["uds", "Uds"], ["cancelados", "Cancelados"], ["pctCanc", "%Canc"], ["devPct", "%Dev"], ["efectivas", "Efectivas"],
  ["precio", "Precio"], ["proveedor", "Proveedor"], ["fleteBase", "Flete base"], ["fleteDev", "Flete c/dev"], ["meta", "Meta"], ["tiktok", "TikTok"], ["gasto", "Gasto"], ["cpa", "CPA"],
  ["equilibrio", "CPA equilibrio", "Lo máximo que puedes pagar de publicidad por pedido entregado sin perder"], ["utilProd", "Util x prod"], ["utilidad", "Utilidad"], ["roi", "ROI"]];
// orden: { k, dir } — si se pasa, los encabezados se pueden tocar para ordenar
function tablaControl(filas, t, conFecha, orden = null) {
  const th = (k, tx, cls = "", title = "") => orden
    ? `<th class="${cls} fz-ord ${orden.k === k ? "on" : ""}" ${title ? `title="${title}"` : ""} onclick="fzRangoOrden('${k}')">${tx}${orden.k === k ? (orden.dir > 0 ? " ▲" : " ▼") : ""}</th>`
    : `<th class="${cls}" ${title ? `title="${title}"` : ""}>${tx}</th>`;
  return `<div class="fz-scroll"><table class="fz-tabla">
    <thead><tr>
      ${conFecha ? th("fecha", "Fecha") : ""}${th("nombre", "Producto")}${th("tipo", "Tipo")}${COLS_CONTROL.map(([k, tx, ti]) => th(k, tx, "n", ti || "")).join("")}
    </tr></thead>
    <tbody>
      ${filas.map(f => `<tr>
        ${conFecha ? `<td>${/^\d{4}-/.test(f.fecha) ? fechaCorta(f.fecha) : esc(f.fecha)}</td>` : ""}<td><b>${esc(f.nombre)}</b></td><td><span class="fz-tag ${f.tipo}">${f.tipo.toUpperCase()}</span></td>
        <td class="n">${f.pedidos}</td><td class="n">${f.sinConfirmar || "—"}</td><td class="n">${f.uds}</td><td class="n">${Number.isInteger(f.cancelados) ? f.cancelados : n1(f.cancelados)}</td><td class="n">${pct(f.pctCanc)}</td><td class="n">${pct(f.devPct)}</td><td class="n">${n1(f.efectivas)}</td>
        <td class="n">${f.pedidos ? $$(f.precio) : "—"}</td><td class="n gris">${f.pedidos ? $$(f.proveedor) : "—"}</td><td class="n gris">${f.pedidos ? $$(f.fleteBase) : "—"}</td><td class="n">${f.pedidos ? $$(f.fleteDev) : "—"}</td>
        <td class="n">${$$(f.meta)}</td><td class="n">${$$(f.tiktok)}</td><td class="n">${$$(f.gasto)}</td><td class="n">${f.cpa === null ? "—" : $$(f.cpa)}</td>
        <td class="n"><b>${f.pedidos ? $$s(f.equilibrio) : "—"}</b></td><td class="n ${f.utilProd < 0 ? "rojo" : "verde"}">${f.pedidos ? $$s(f.utilProd) : "—"}</td>
        <td class="n"><span class="fz-pill ${f.utilidad < 0 ? "rojo" : "verde"}">${$$s(f.utilidad)}</span></td><td class="n">${f.roi === null ? "—" : pct(f.roi * 100, 0)}</td>
      </tr>`).join("")}
    </tbody>
    <tfoot><tr>
      ${conFecha ? `<td></td>` : ""}<td>TOTAL</td><td></td><td class="n">${t.pedidos}</td><td></td><td class="n">${t.uds}</td><td class="n">${n1(t.cancelados)}</td><td class="n">${pct(t.pctCanc)}</td><td></td><td class="n">${n1(t.efectivas)}</td>
      <td></td><td></td><td></td><td></td><td class="n">${$$(t.meta)}</td><td class="n">${$$(t.tiktok)}</td><td class="n">${$$(t.gasto)}</td><td class="n">${t.cpa === null ? "—" : $$(t.cpa)}</td><td></td><td></td>
      <td class="n"><span class="fz-pill ${t.utilidad < 0 ? "rojo" : "verde"}">${$$s(t.utilidad)}</span></td><td class="n">${t.roi === null ? "—" : pct(t.roi * 100, 0)}</td>
    </tr></tfoot>
  </table></div>`;
}

// ---------- Vista por rango ----------
function rangoFechas() {
  const r = st.rango, hasta = st.config?.hasta || hoyISO();
  const hoy = hoyISO();
  if (r.modo === "7d") return [sumarDias(hoy, -6), hoy];
  if (r.modo === "mes") return [hoy.slice(0, 8) + "01", hoy];
  if (r.modo === "mesPasado") { const ini = sumarDias(hoy.slice(0, 8) + "01", -1).slice(0, 8) + "01"; return [ini, sumarDias(hoy.slice(0, 8) + "01", -1)]; }
  return [r.desde || st.config?.desde || hasta, r.hasta || hasta];
}

function filasRango() {
  const r = st.rango;
  const [desde, hasta] = rangoFechas();
  let filas = controlDiario(lineasRango(), { desde, hasta, grupos: grupos(), ...opcionesControl() });
  // Uniones hechas aquí: productos que salen repetidos (de Shopify, de Dropi o creados a mano) cuentan como uno
  const uniones = grupos().filter(g => (g.ids || []).some(x => String(x).includes(":")));
  const unionDe = (clave) => uniones.find(g => g.ids.map(String).includes(clave));
  filas = filas.map(f => { const g = unionDe(f.clave); return g ? { ...f, clave: `u:${g.id}`, nombre: g.nombre } : f; });
  if (r.clave) { const u = unionDe(r.clave); filas = filas.filter(f => f.clave === r.clave || (u && f.clave === `u:${u.id}`)); }
  const dias = new Set(filas.map(f => f.fecha)).size;
  // Día por día: dos renglones del mismo producto el mismo día (ya unidos) se suman
  const sumar = (lista, llave) => {
    const m = new Map();
    for (const f of lista) {
      const k = llave(f);
      if (!m.has(k)) m.set(k, { ...f, _n: 0, pedidos: 0, cancelados: 0, uds: 0, sinConfirmar: 0, efectivas: 0, meta: 0, tiktok: 0, gasto: 0, utilidad: 0, _precio: 0, _prov: 0, _flete: 0, _fleteDev: 0, _eq: 0 });
      const a = m.get(k);
      a.pedidos += f.pedidos; a.cancelados += f.cancelados; a.uds += f.uds; a.sinConfirmar += f.sinConfirmar; a.efectivas += f.efectivas;
      a.meta += f.meta; a.tiktok += f.tiktok; a.gasto += f.gasto; a.utilidad += f.utilidad;
      a._precio += f.precio * f.pedidos; a._prov += f.proveedor * f.pedidos; a._flete += f.fleteBase * f.pedidos; a._fleteDev += f.fleteDev * f.pedidos; a._eq += f.equilibrio * f.pedidos;
    }
    return [...m.values()].map(a => {
      const d = a.pedidos || 1;
      return { ...a, precio: a._precio / d, proveedor: a._prov / d, fleteBase: a._flete / d, fleteDev: a._fleteDev / d, equilibrio: a._eq / d, cpa: a.efectivas > 0 ? a.gasto / a.efectivas : null,
        utilProd: a.efectivas > 0 ? a.utilidad / a.efectivas : a._eq / d, pctCanc: a.pedidos ? a.cancelados / a.pedidos * 100 : 0,
        devPct: a.pedidos ? (1 - a.efectivas / Math.max(1e-9, a.pedidos - a.cancelados)) * 100 : a.devPct, roi: a.gasto > 0 ? a.utilidad / a.gasto : null };
    });
  };
  if (!r.porProducto && uniones.length) filas = sumar(filas, f => `${f.fecha}|${f.clave}`).sort((x, y) => (x.fecha < y.fecha ? -1 : x.fecha > y.fecha ? 1 : y.utilidad - x.utilidad));
  if (r.porProducto) {
    const m = new Map();
    for (const f of filas) {
      if (!m.has(f.clave)) m.set(f.clave, { ...f, fecha: `${fechaCorta(desde)}–${fechaCorta(hasta)}`, _n: 0, pedidos: 0, cancelados: 0, uds: 0, sinConfirmar: 0, efectivas: 0, meta: 0, tiktok: 0, gasto: 0, utilidad: 0, _precio: 0, _prov: 0, _flete: 0, _fleteDev: 0, _eq: 0 });
      const a = m.get(f.clave);
      a.pedidos += f.pedidos; a.cancelados += f.cancelados; a.uds += f.uds; a.sinConfirmar += f.sinConfirmar; a.efectivas += f.efectivas;
      a.meta += f.meta; a.tiktok += f.tiktok; a.gasto += f.gasto; a.utilidad += f.utilidad;
      a._precio += f.precio * f.pedidos; a._prov += f.proveedor * f.pedidos; a._flete += f.fleteBase * f.pedidos; a._fleteDev += f.fleteDev * f.pedidos; a._eq += f.equilibrio * f.pedidos;
    }
    filas = [...m.values()].map(a => {
      const d = a.pedidos || 1;
      const cpa = a.efectivas > 0 ? a.gasto / a.efectivas : null;
      return { ...a, precio: a._precio / d, proveedor: a._prov / d, fleteBase: a._flete / d, fleteDev: a._fleteDev / d, equilibrio: a._eq / d, cpa,
        utilProd: a.efectivas > 0 ? a.utilidad / a.efectivas : a._eq / d, pctCanc: a.pedidos ? a.cancelados / a.pedidos * 100 : 0,
        devPct: a.pedidos ? (1 - a.efectivas / Math.max(1e-9, a.pedidos - a.cancelados)) * 100 : a.devPct, roi: a.gasto > 0 ? a.utilidad / a.gasto : null };
    }).sort((x, y) => y.utilidad - x.utilidad);
  }
  // Filtro por resultado
  if (r.resultado === "gana") filas = filas.filter(f => f.utilidad > 0);
  if (r.resultado === "pierde") filas = filas.filter(f => f.utilidad < 0);
  // Orden por la columna que tocaste (los vacíos al final)
  if (r.orden?.k) {
    const k = r.orden.k, dir = r.orden.dir;
    const val = (f) => (k === "nombre" || k === "tipo" || k === "fecha" ? String(f[k] ?? "") : f[k] === null || f[k] === undefined ? null : Number(f[k]));
    filas = filas.slice().sort((x, y) => {
      const a = val(x), b = val(y);
      if (a === null) return 1; if (b === null) return -1;
      return (typeof a === "string" ? a.localeCompare(b, "es") : a - b) * dir;
    });
  }
  return { filas, desde, hasta, dias };
}

function rangoHTML() {
  const r = st.rango;
  const { filas, desde, hasta, dias } = filasRango();
  const t = totalesControl(filas);
  const ventas = filas.reduce((s, f) => s + f.efectivas * (f.precio || 0), 0);
  const costoProd = filas.reduce((s, f) => s + f.efectivas * (f.proveedor || 0), 0);
  const fletes = filas.reduce((s, f) => s + f.efectivas * (f.fleteDev || 0), 0);
  const eqProm = t.efectivas ? filas.reduce((s, f) => s + f.efectivas * (f.equilibrio || 0), 0) / t.efectivas : 0;

  return `
  <section class="fz-card">
    <div class="fz-card-head"><h3><i data-lucide="calendar-range"></i> Vista por rango</h3><small>varios días juntos, como la hoja del control diario · solo para mirar</small></div>
    <div class="fz-chips">
      ${[["7d", "Últimos 7 días"], ["mes", "Este mes"], ["mesPasado", "Mes pasado"], ["rango", "Rango"]].map(([k, tx]) => `<button class="fz-chip ${r.modo === k ? "activo" : ""}" onclick="fzRango('${k}')">${tx}</button>`).join("")}
      ${r.modo === "rango" ? `<input type="date" value="${desde}" onchange="fzRangoFecha('desde', this.value)"> a <input type="date" value="${hasta}" onchange="fzRangoFecha('hasta', this.value)">` : ""}
      <select onchange="fzRangoProducto(this.value)"><option value="">Todos los productos</option>${productos().map(p => `<option value="${esc(p.clave)}" ${r.clave === p.clave ? "selected" : ""}>${esc(p.nombre)}</option>`).join("")}</select>
      <button class="fz-btn claro chico" onclick="fzAgruparRango()"><i data-lucide="combine"></i> Agrupar productos</button>
      <button class="fz-btn claro chico" onclick="fzExportarRango()"><i data-lucide="download"></i> Exportar</button>
    </div>
    <div class="fz-chips">
      <small>VER:</small>
      <button class="fz-chip ${r.porProducto ? "activo" : ""}" onclick="fzRangoTotal(true)">Un renglón por producto</button>
      <button class="fz-chip ${!r.porProducto ? "activo" : ""}" onclick="fzRangoTotal(false)">Día por día</button>
      <small style="margin-left:10px">RESULTADO:</small>
      ${[["", "Todos"], ["gana", "Con ganancia"], ["pierde", "Con pérdida"]].map(([k, tx]) => `<button class="fz-chip ${r.resultado === k ? "activo" : ""}" onclick="fzRangoResultado('${k}')">${tx}</button>`).join("")}
      ${r.orden?.k ? `<button class="fz-link" onclick="fzRangoOrden('')">Quitar orden</button>` : `<small class="fz-mini" style="margin:0">Toca el nombre de una columna para ordenar de mayor a menor</small>`}
    </div>
    ${filas.length ? tablaControl(filas, t, true, r.orden || { k: "" }) : `<p class="fz-sin">${r.resultado ? `No hay productos ${r.resultado === "gana" ? "con ganancia" : "con pérdida"} en ese rango.` : `No hay pedidos en ese rango (${fechaCorta(desde)} a ${fechaCorta(hasta)}).`}</p>`}
    ${filas.length ? `
    <div class="fz-resumen">
      <div><small>DÍAS</small><b>${dias}</b></div>
      <div><small>UNIDADES VENDIDAS</small><b>${t.uds}</b></div>
      <div><small>PEDIDOS</small><b>${t.pedidos}</b></div>
      <div><small>ENTREGADOS (estimados)</small><b>${n1(t.efectivas)}</b></div>
      <div><small>VENTAS (ENTREGADOS)</small><b>${$$(ventas)}</b></div>
      <div><small>COSTO DE PRODUCTO</small><b>${$$(costoProd)}</b></div>
      <div><small>FLETES</small><b>${$$(fletes)}</b></div>
      <div><small>PUBLICIDAD</small><b>${$$(t.gasto)}</b></div>
      <div><small>UTILIDAD</small><b class="${t.utilidad < 0 ? "rojo" : "verde"}">${$$s(t.utilidad)}</b></div>
      <div><small>ROI</small><b>${t.roi === null ? "—" : pct(t.roi * 100, 0)}</b></div>
    </div>
    <div class="fz-veredicto ${t.utilidad < 0 ? "pierde" : ""}">
      <b>${t.utilidad < 0 ? `Perdiste ${$$(-t.utilidad)}` : `Rentable: ganaste ${$$(t.utilidad)}`}.</b>
      Cada pedido entregado te costó ${t.cpa === null ? $$(0) : $$(t.cpa)} de publicidad; podías pagar hasta ${$$(eqProm)} sin perder.
    </div>` : ""}
  </section>`;
}

// ---------- Agrupar productos que salen repetidos en la Vista por rango ----------
window.fzAgruparRango = () => {
  const [desde, hasta] = rangoFechas();
  const todas = controlDiario(lineasRango(), { desde, hasta, grupos: grupos(), ...opcionesControl() });
  const uniones = grupos().filter(g => (g.ids || []).some(x => String(x).includes(":")));
  const enUnion = new Set(uniones.flatMap(g => g.ids.map(String)));
  const porClave = new Map();
  for (const f of todas) {
    const a = porClave.get(f.clave) || { clave: f.clave, nombre: f.nombre, pedidos: 0, gasto: 0 };
    a.pedidos += f.pedidos; a.gasto += f.gasto; porClave.set(f.clave, a);
  }
  const nombreDe = (clave) => porClave.get(clave)?.nombre || clave;
  const sueltos = [...porClave.values()].filter(x => !enUnion.has(x.clave)).sort((a, b) => a.nombre.localeCompare(b.nombre, "es") || b.pedidos - a.pedidos);
  const modal = document.createElement("div");
  modal.className = "modal-overlay fz-modal";
  modal.innerHTML = `
    <div class="modal-box fz-modal-box">
      <h3><i data-lucide="combine"></i> Agrupar productos</h3>
      <p class="fz-mini">Marca los renglones que son el mismo producto (por ejemplo, el que llega de Shopify y el de Dropi, o el que creaste a mano) y únelos: en la Vista por rango salen en un solo renglón con todo sumado.</p>
      <div class="fz-grupos-cols">
        <div>
          <h4>Productos de ${fechaCorta(desde)} a ${fechaCorta(hasta)}</h4>
          <div class="fz-lista-chk">
            ${sueltos.map(x => `<label><input type="checkbox" value="${esc(x.clave)}" class="fzChkUnion"> <span>${esc(x.nombre)}</span> <small>${x.pedidos} ped.${x.gasto ? ` · ${$$(x.gasto)} pauta` : ""}</small></label>`).join("") || `<p class="fz-mini">No hay productos sueltos.</p>`}
          </div>
          <input id="fzNombreUnion" placeholder="Nombre que se ve (ej: Pelador eléctrico)">
          <button class="fz-btn" onclick="fzCrearUnion()"><i data-lucide="plus"></i> Unir seleccionados</button>
        </div>
        <div>
          <h4>Unidos (${uniones.length})</h4>
          ${uniones.map(g => `
            <div class="fz-grupo">
              <b>${esc(g.nombre)}</b>
              ${g.ids.map(c => `<span>${esc(nombreDe(String(c)))}</span>`).join("")}
              <button class="fz-btn claro chico" onclick="fzSepararUnion('${esc(g.id)}')"><i data-lucide="undo-2"></i> Separar</button>
            </div>`).join("") || `<p class="fz-mini">Aún no has unido productos aquí.</p>`}
        </div>
      </div>
      <div class="fz-modal-pie"><button class="fz-btn claro" onclick="fzCerrarGrupos()">Cerrar</button></div>
    </div>`;
  modal.onclick = (e) => { if (e.target === modal) fzCerrarGrupos(); };
  document.body.appendChild(modal);
  iconos();
};
async function guardarUniones(nuevos) {
  const r = await api("PUT", "/api/finanzas/config", { pais: st.pais, grupos: nuevos });
  st.config.grupos = r.grupos;
  fzCerrarGrupos();
  renderControl($("view"));
  fzAgruparRango();
}
window.fzCrearUnion = async () => {
  const claves = [...document.querySelectorAll(".fzChkUnion:checked")].map(x => x.value);
  if (claves.length < 2) return avisar("Marca al menos 2 productos para unirlos", "error");
  const nombre = $("fzNombreUnion")?.value.trim() || document.querySelector(".fzChkUnion:checked + span")?.textContent || "Producto";
  try { await guardarUniones([...grupos(), { id: Math.random().toString(36).slice(2, 10), nombre, ids: claves }]); avisar("Productos unidos ✓"); }
  catch (err) { avisar(err.message, "error"); }
};
window.fzSepararUnion = async (id) => {
  try { await guardarUniones(grupos().filter(g => g.id !== id)); avisar("Separados"); }
  catch (err) { avisar(err.message, "error"); }
};

window.fzRango = (m) => { st.rango.modo = m; renderControl($("view")); metaRango(); };
window.fzRangoFecha = (k, v) => { st.rango[k] = v; renderControl($("view")); metaRango(); };
function metaRango() { const r = st.meta.rango; if (!st.meta.cargando && st.meta.sync && r && rangoFechas()[0] < r.desde) metaSync(false); }
window.fzRangoProducto = (v) => { st.rango.clave = v; renderControl($("view")); };
window.fzRangoTotal = (v) => { st.rango.porProducto = v; renderControl($("view")); };
window.fzRangoResultado = (v) => { st.rango.resultado = v; renderControl($("view")); };
// Primer toque: de mayor a menor; segundo: de menor a mayor; tercero: sin orden
window.fzRangoOrden = (k) => {
  const o = st.rango.orden;
  st.rango.orden = !k ? null : o?.k !== k ? { k, dir: -1 } : o.dir === -1 ? { k, dir: 1 } : null;
  renderControl($("view"));
};

// ---------- Día ----------
window.fzIrDia = (v) => { if (/^\d{4}-\d{2}-\d{2}$/.test(v)) { st.dia = v; renderControl($("view")); metaAlDia(); if (st.fuente === "shopify") cargarShopify(); } };
window.fzDia = (dir) => {
  const dias = st.config?.dias || [];
  const sig = dir > 0 ? dias.find(d => d > st.dia) : [...dias].reverse().find(d => d < st.dia);
  st.dia = st.fuente === "shopify" ? (sumarDias(st.dia, dir) > hoyISO() ? st.dia : sumarDias(st.dia, dir)) : (sig || sumarDias(st.dia, dir));
  renderControl($("view"));
  metaAlDia();
  if (st.fuente === "shopify") cargarShopify();
};

// ---------- Pauta ----------
async function guardarPauta(fila, cambios) {
  const r = await api("PUT", "/api/finanzas/pauta", { pais: st.pais, fecha: st.dia, clave: fila.clave, nombre: fila.nombre, ...cambios });
  st.pauta[`${st.dia}|${fila.clave}`] = r.pauta;
}

window.fzPauta = async (i, campo, valor) => {
  const fila = filasDelDia()[i];
  if (!fila) return;
  try {
    await guardarPauta(fila, { [campo]: valor });
    const y = window.scrollY; renderControl($("view")); window.scrollTo(0, y);
  } catch (err) { avisar(err.message, "error"); }
};

window.fzAgregarFallido = async () => {
  const clave = $("fzFallido")?.value;
  if (!clave) return avisar("Elige el producto que gastó pauta sin vender", "error");
  try {
    await guardarPauta({ clave, nombre: nombreDe(clave) }, { fallido: true });
    renderControl($("view"));
  } catch (err) { avisar(err.message, "error"); }
};

window.fzQuitarFallido = async (i) => {
  const fila = filasDelDia()[i];
  if (!fila || !confirm(`¿Quitar "${fila.nombre}" de este día?`)) return;
  try {
    await api("DELETE", `/api/finanzas/pauta?pais=${st.pais}&fecha=${st.dia}&clave=${encodeURIComponent(fila.clave)}`);
    delete st.pauta[`${st.dia}|${fila.clave}`];
    renderControl($("view"));
  } catch (err) { avisar(err.message, "error"); }
};

// Ajustes de tu tienda: % de cancelados, % de devoluciones y flete promedio
window.fzEditarDev = () => {
  const c = st.config || {}, real = cancelacion30();
  modalReporte(`
    <h3><i data-lucide="store"></i> Tu tienda · ${PAIS_NOMBRE[st.pais]}</h3>
    <label class="fz-campo"><span>% de cancelados</span><input id="fzTiCanc" type="number" min="0" max="100" step="0.5" value="${c.cancPct ?? ""}" placeholder="${real === null ? "" : `Real: ${Math.round(real * 10) / 10}`}">
      <small>Se usa en los pedidos que no tienen datos de Dropi (Shopify en vivo, ventas por WhatsApp). Déjalo vacío para usar tu % real de los últimos 30 días${real === null ? "" : ` (${pct(real)})`}.</small></label>
    <label class="fz-campo"><span>% de devoluciones</span><input id="fzTiDev" type="number" min="0" max="95" step="0.5" value="${c.devPct ?? 25}">
      <small>Para estimar los entregados de cada producto que no tenga su propio %.</small></label>
    <label class="fz-campo"><span>Flete promedio</span><input id="fzTiFlete" type="number" min="0" step="any" value="${c.fletePromedio ?? ""}" placeholder="0">
      <small>Solo se usa cuando el pedido no trae flete de Dropi. Si Dropi lo trae, manda el de Dropi.</small></label>
    <div class="fz-modal-pie"><button class="fz-btn claro" onclick="fzCerrarModalRep()">Cancelar</button><button class="fz-btn" onclick="fzGuardarTienda()">Guardar</button></div>`);
};
window.fzGuardarTienda = async () => {
  const num = (id) => String($(id)?.value ?? "").trim().replace(",", ".");
  const dev = Number(num("fzTiDev"));
  if (!(dev >= 0 && dev <= 95)) return avisar("Las devoluciones van entre 0 y 95", "error");
  const canc = num("fzTiCanc"), flete = num("fzTiFlete");
  if (canc !== "" && !(Number(canc) >= 0 && Number(canc) <= 100)) return avisar("Los cancelados van entre 0 y 100", "error");
  try {
    const r = await api("PUT", "/api/finanzas/config", { pais: st.pais, devPct: dev, cancPct: canc === "" ? null : Number(canc), fletePromedio: flete === "" ? null : Number(flete) });
    Object.assign(st.config, { devPct: r.devPct, cancPct: r.cancPct, fletePromedio: r.fletePromedio });
    fzCerrarModalRep();
    const y = window.scrollY; renderControl($("view")); window.scrollTo(0, y);
  } catch (err) { avisar(err.message, "error"); }
};

// ---------- Agrupar productos ----------
window.fzAbrirGrupos = () => {
  const lista = productos();
  const conteo = new Map();
  for (const l of st.lineas) conteo.set(String(l.productoId), (conteo.get(String(l.productoId)) || new Set()).add(l.ordenId));
  const sueltos = new Map();
  for (const l of st.lineas) if (!sueltos.has(String(l.productoId))) sueltos.set(String(l.productoId), l.producto);
  const enGrupo = new Set(grupos().flatMap(g => g.ids.map(String)));

  const modal = document.createElement("div");
  modal.className = "modal-overlay fz-modal";
  modal.innerHTML = `
    <div class="modal-box fz-modal-box">
      <h3><i data-lucide="combine"></i> Agrupar productos</h3>
      <p class="fz-mini">Si vendes el mismo producto con nombres distintos (dos proveedores, una variante, o un regalo que va con otro), únelos para que sus pedidos y su pauta cuenten juntos.</p>
      <div class="fz-grupos-cols">
        <div>
          <h4>Productos sueltos</h4>
          <div class="fz-lista-chk">
            ${[...sueltos.entries()].filter(([id]) => !enGrupo.has(id)).sort((a, b) => (conteo.get(b[0])?.size || 0) - (conteo.get(a[0])?.size || 0)).map(([id, nombre]) => `
              <label><input type="checkbox" value="${esc(id)}" class="fzChkGrupo"> <span>${esc(nombre)}</span> <small>${conteo.get(id)?.size || 0} ped.</small></label>`).join("") || `<p class="fz-mini">No hay productos sueltos.</p>`}
          </div>
          <input id="fzNombreGrupo" placeholder="Nombre del grupo (el que se ve)">
          <button class="fz-btn" onclick="fzCrearGrupo()"><i data-lucide="plus"></i> Unir seleccionados</button>
        </div>
        <div>
          <h4>Grupos (${grupos().filter(g => !g.ids.some(x => String(x).includes(":"))).length})</h4>
          ${grupos().filter(g => !g.ids.some(x => String(x).includes(":"))).map(g => `
            <div class="fz-grupo">
              <b>${esc(g.nombre)}</b>
              ${g.ids.map(id => `<span>${esc(sueltos.get(String(id)) || id)} <small>${conteo.get(String(id))?.size || 0} ped.</small></span>`).join("")}
              <button class="fz-btn claro chico" onclick="fzSepararGrupo('${esc(g.id)}')"><i data-lucide="undo-2"></i> Separar</button>
            </div>`).join("") || `<p class="fz-mini">Aún no tienes grupos.</p>`}
        </div>
      </div>
      <div class="fz-modal-pie"><button class="fz-btn claro" onclick="fzCerrarGrupos()">Cerrar</button></div>
    </div>`;
  modal.onclick = (e) => { if (e.target === modal) fzCerrarGrupos(); };
  document.body.appendChild(modal);
  iconos();
  void lista;
};

window.fzCerrarGrupos = () => document.querySelector(".fz-modal")?.remove();

async function guardarGrupos(nuevos) {
  const r = await api("PUT", "/api/finanzas/config", { pais: st.pais, grupos: nuevos });
  st.config.grupos = r.grupos;
  fzCerrarGrupos();
  fzAbrirGrupos();
  PAGINAS[st.pagina]($("view"));
}

window.fzCrearGrupo = async () => {
  const ids = [...document.querySelectorAll(".fzChkGrupo:checked")].map(x => x.value);
  if (ids.length < 2) return avisar("Marca al menos 2 productos para unirlos", "error");
  const nombre = $("fzNombreGrupo")?.value.trim() || st.lineas.find(l => String(l.productoId) === ids[0])?.producto || "Grupo";
  try { await guardarGrupos([...grupos(), { id: Math.random().toString(36).slice(2, 10), nombre, ids }]); avisar("Productos unidos ✓"); }
  catch (err) { avisar(err.message, "error"); }
};

window.fzSepararGrupo = async (id) => {
  try { await guardarGrupos(grupos().filter(g => g.id !== id)); avisar("Grupo separado"); }
  catch (err) { avisar(err.message, "error"); }
};

// ---------- Exportar (CSV para Excel) ----------
function descargarCSV(nombre, filas) {
  const csv = filas.map(f => f.map(v => {
    const s = v === null || v === undefined ? "" : typeof v === "number" ? String(Math.round(v * 100) / 100).replace(".", ",") : String(v);
    return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }).join(";")).join("\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" }));
  a.download = nombre;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
const ENC_CSV = ["Fecha", "Producto", "Tipo", "Pedidos", "Uds", "Cancelados", "%Dev", "Efectivas", "Precio", "Proveedor", "Flete base", "Flete c/dev", "Meta", "TikTok", "Gasto", "CPA", "CPA equilibrio", "Util x prod", "Utilidad"];
const filaCSV = (f) => [f.fecha, f.nombre, f.tipo, f.pedidos, f.uds, f.cancelados, f.devPct, f.efectivas, f.precio, f.proveedor, f.fleteBase, f.fleteDev, f.meta, f.tiktok, f.gasto, f.cpa, f.equilibrio, f.utilProd, f.utilidad];
window.fzExportarDia = () => descargarCSV(`control-diario-${st.pais}-${st.dia}.csv`, [ENC_CSV, ...filasDelDia().map(filaCSV)]);
window.fzExportarRango = () => {
  const { filas, desde, hasta } = filasRango();
  descargarCSV(`control-diario-${st.pais}-${desde}-a-${hasta}.csv`, [ENC_CSV, ...filas.map(filaCSV)]);
};

// =============================================
// REPORTE FINANCIERO
// =============================================
function periodo(p, desdeP, hastaP) {
  const hoy = hoyISO();
  if (p === "hoy") return [hoy, hoy];
  if (p === "ayer") { const a = sumarDias(hoy, -1); return [a, a]; }
  if (p === "7d") return [sumarDias(hoy, -6), hoy];
  if (p === "30d") return [sumarDias(hoy, -29), hoy];
  if (p === "mesAnterior") { const fin = sumarDias(hoy.slice(0, 8) + "01", -1); return [fin.slice(0, 8) + "01", fin]; }
  if (p === "custom") return [desdeP || st.config?.desde || hoy, hastaP || hoy];
  return [st.config?.desde || "", st.config?.hasta || ""];
}

const chipsPeriodo = (estado, fn) => `
  <div class="fz-chips">
    <small>PERIODO:</small>
    ${[["todo", "Todo"], ["hoy", "Hoy"], ["ayer", "Ayer"], ["7d", "7 días"], ["30d", "30 días"], ["mesAnterior", "Mes anterior"], ["custom", "Personalizado"]].map(([k, t]) => `<button class="fz-chip ${estado.periodo === k ? "activo" : ""}" onclick="${fn}('${k}')">${t}</button>`).join("")}
    ${estado.periodo === "custom" ? `<input type="date" value="${periodo("custom", estado.desde, estado.hasta)[0]}" onchange="${fn}('custom', this.value, null)"> a <input type="date" value="${periodo("custom", estado.desde, estado.hasta)[1]}" onchange="${fn}('custom', null, this.value)">` : ""}
  </div>`;

const barra = (valor, total, color) => `<span class="fz-barra"><i style="width:${total ? Math.min(100, valor / total * 100) : 0}%;background:${color}"></i></span>`;
const COLOR = { entregado: "#16a34a", transito: "#f59e0b", novedad: "#7c3aed", devolucion: "#dc2626", cancelado: "#94a3b8", pendiente: "#334155" };

function renderReporte(view) {
  if (!window.enPantalla("reporte-financiero")) return;
  const c = st.config;
  const R = st.rep;
  const G = R.guardado;   // viendo un reporte guardado: sus cifras no cambian
  const [desde, hasta] = G ? [G.desde, G.hasta] : periodo(R.periodo, R.desde, R.hasta);
  const clave = G ? G.clave : R.clave;
  const op = G ? G.datos.op : operativosPeriodo(desde, hasta);
  const r = G ? G.datos.r : c?.desde ? reporteActual(desde, hasta) : null;
  const salud = !r ? "" : r.margenNeto >= 30 ? ["ok", "MARGEN SALUDABLE"] : r.margenNeto >= 10 ? ["warn", "MARGEN AJUSTADO"] : ["mal", "MARGEN EN RIESGO"];
  const maxDia = r ? Math.max(1, ...r.porDia.map(([, v]) => v)) : 1;

  if (!st.origen) return sinOrigen(view, "Reporte Financiero", "bar-chart-3");
  view.innerHTML = `
  <div class="fz-page">
    ${cabecera(clave ? `Resumen: ${esc(G ? G.producto : nombreDe(clave))}` : "Reporte Financiero", "Lo que de verdad entra a tu wallet de Dropi por lo entregado, menos devoluciones y publicidad.", "bar-chart-3")}
    ${G ? `
    <section class="fz-guardado">
      <span><i data-lucide="folder-open"></i> Estás viendo el reporte guardado <b>${esc(G.nombre)}</b> · ${fechaCorta(G.desde)} a ${fechaCorta(G.hasta)} · guardado ${fechaLarga(G.creado)}${G.editado ? ` · editado ${fechaLarga(G.editado)}` : ""}</span>
      <span class="fz-rep-botones">
        <button class="fz-btn chico" onclick="fzEditarReporte()"><i data-lucide="pencil"></i> Editar reporte</button>
        <button class="fz-btn claro chico" onclick="fzVolverActual()"><i data-lucide="arrow-left"></i> Volver a mi reporte actual</button>
      </span>
    </section>` : ""}
    ${!r ? vacio() : `
    <section class="fz-card fz-filtros">
      ${G ? `<small class="fz-mini">Es una foto: los números quedaron como estaban ese día, aunque después subas otro Excel o cambies la publicidad.</small>` : `
      <label>Producto
        <select onchange="fzRepProducto(this.value)"><option value="">Resumen total de productos</option>${productos().map(p => `<option value="${esc(p.clave)}" ${R.clave === p.clave ? "selected" : ""}>${esc(p.nombre)}</option>`).join("")}</select>
      </label>
      ${chipsPeriodo(R, "fzRepPeriodo")}
      <small class="fz-mini">${fechaCorta(desde)} a ${fechaCorta(hasta)} · ${r.pedidos} pedidos</small>`}
      <div class="fz-rep-botones">
        <button class="fz-btn claro chico" onclick="fzExportarReporte()"><i data-lucide="download"></i> Exportar</button>
        ${G ? "" : `<button class="fz-btn chico" onclick="fzGuardarReporte()"><i data-lucide="save"></i> Guardar reporte</button>`}
        <button class="fz-btn claro chico" onclick="fzReportesGuardados()"><i data-lucide="folder-open"></i> Reportes guardados</button>
      </div>
    </section>

    <section class="fz-salud ${salud[0]}"><span><i data-lucide="trending-up"></i> ${salud[1]}</span><b>${pct(r.margenNeto)} <small>MARGEN NETO</small></b></section>

    <div class="fz-kpis">
      <div class="fz-kpi"><small>TOTAL DE PEDIDOS</small><b>${r.pedidos}</b><span>${r.transito} en tránsito · ${r.novedades} novedad${r.novedades === 1 ? "" : "es"} por gestionar${r.cancManual ? ` · incluye ${r.cancManual} cancelado${r.cancManual === 1 ? "" : "s"} antes de Dropi` : ""}</span></div>
      <div class="fz-kpi"><small>TASA DE ENTREGA</small><b class="${r.tasaEntrega < (c.metaEntrega || 70) ? "rojo" : "verde"}">${pct(r.tasaEntrega)}</b><span>${r.entregados} entregados de ${r.despachados} despachados</span></div>
      <div class="fz-kpi"><small>TOTAL FACTURADO</small><b>${$$(r.facturado)}</b><span>de los pedidos despachados (${pct(r.pedidos ? r.despachados / r.pedidos * 100 : 0)} de tus pedidos salieron)</span></div>
      <div class="fz-kpi"><small>VALOR ENTREGADO</small><b>${$$(r.valorEntregado)}</b><span>${r.entregados} entregados: lo que entra a la wallet</span></div>
      <div class="fz-kpi"><small>GANANCIA BRUTA</small><b>${$$s(r.gananciaBruta)}</b><span>wallet menos costo de devoluciones · margen ${pct(r.margenBruto)} sobre lo entregado</span></div>
    </div>
    ${G ? "" : tarjetaCancManual(desde, hasta)}

    <div class="fz-dos">
      <section class="fz-card">
        <h3>Estado de pedidos</h3><p class="fz-mini">${r.pedidos} pedidos · ${r.despachados} despachados</p><div class="fz-estado fz-estado-cab"><span></span><b></b><i></i><small>DEL TOTAL</small><small class="fz-desp">DE LOS DESPACHADOS</small></div>
        ${[["entregado", r.entregados], ["transito", r.transito], ["novedad", r.novedades], ["devolucion", r.devoluciones], ["cancelado", r.cancelados], ["pendiente", r.pendientes]].map(([k, v]) => `
          <div class="fz-estado"><span><i style="background:${COLOR[k]}"></i>${NOMBRE_GRUPO[k]}${k === "cancelado" && r.cancManual ? ` <em class="fz-tag">${r.cancManual} antes de Dropi</em>` : ""}${k === "devolucion" && r.despachados && v / r.despachados > 0.2 ? ` <em class="fz-tag rojo">ALTO</em>` : ""}</span><b>${v}</b>${barra(v, r.pedidos, COLOR[k])}<small>${pct(r.pedidos ? v / r.pedidos * 100 : 0)}</small><small class="fz-desp" title="Sobre los ${r.despachados} despachados">${["entregado", "transito", "novedad", "devolucion"].includes(k) ? pct(r.despachados ? v / r.despachados * 100 : 0) : "—"}</small></div>`).join("")}
      </section>
      <section class="fz-card">
        <h3>Pedidos por día</h3><p class="fz-mini">Volumen diario</p>
        <div class="fz-barras">
          ${r.porDia.map(([d, v]) => `<div title="${fechaCorta(d)}: ${v} pedidos"><i style="height:${v / maxDia * 100}%"></i><small>${d.slice(8)}</small></div>`).join("")}
        </div>
      </section>
    </div>

    <section class="fz-card">
      <h3>Forma de cobro</h3>
      <div class="fz-dos">
        ${[["contraEntrega", "Contra entrega", "El cliente paga al recibir. Dropi recauda y te abona a la wallet."], ["prepagado", "Prepagado (sin recaudo)", "Ya te pagaron por fuera. Dropi solo transporta."]].map(([k, t, d]) => {
          const x = r.cobro[k];
          return `<div class="fz-cobro">
            <b>${t}</b><p class="fz-mini">${d}</p>
            <strong>${x.pedidos} <small>${pct(r.pedidos ? x.pedidos / r.pedidos * 100 : 0)} de los pedidos</small></strong>
            <dl><dt>Entregados</dt><dd>${x.entregados}</dd><dt>Devoluciones</dt><dd>${x.devoluciones}</dd><dt>Cancelados</dt><dd>${x.cancelados}</dd><dt>En tránsito</dt><dd>${x.transito}</dd><dt>Novedades</dt><dd>${x.novedades}</dd><dt>Facturado</dt><dd>${$$(x.facturado)}</dd><dt>Ganancia</dt><dd>${$$s(x.ganancia)}</dd></dl>
          </div>`;
        }).join("")}
      </div>
    </section>

    <div class="fz-dos">
      <section class="fz-card">
        <h3>Estado financiero</h3><p class="fz-mini">Lo que entra a la wallet por lo entregado, menos el costo real de las devoluciones</p>
        <dl class="fz-pyg">
          <dt class="mas">Ingreso por entregados</dt><dd>+${$$(r.ingreso)}</dd>
          <dt class="menos">Costo productos entregados</dt><dd>${$$(r.costoProductos)}</dd>
          <dt class="menos">Fletes de entregados</dt><dd>${$$(r.fletesEntregados)}</dd>
          <dt class="menos">Costo devoluciones <small>ida y vuelta, lo que descuenta Dropi</small></dt><dd>${$$(r.costoDevoluciones)}</dd>
          <dt class="total">Ganancia bruta</dt><dd class="total">${$$s(r.gananciaBruta)}</dd>
        </dl>
        <h4>Tus fletes <small>${r.fletes.envios} envíos</small></h4>
        <div class="fz-dos chico">
          <div class="fz-mini-card"><small>ENVIAR UN PEDIDO</small><b>${$$(r.fletes.promedio)}</b><span>promedio</span>
            <dl><dt>El más barato</dt><dd>${$$(r.fletes.min)}</dd><dt>El más caro</dt><dd>${$$(r.fletes.max)}</dd><dt>La mitad paga menos de</dt><dd>${$$(r.fletes.mediana)}</dd></dl></div>
          <div class="fz-mini-card"><small>QUE TE LO DEVUELVAN</small>${r.fletes.devolucionPromedio ? `<b>${$$(r.fletes.devolucionPromedio)}</b><span>promedio por devolución cobrada</span>` : `<p class="fz-mini">Dropi todavía no ha cobrado devoluciones en este periodo.</p>`}</div>
        </div>
      </section>
      <section class="fz-card">
        <h3>Resultado neto</h3><p class="fz-mini">P&amp;G del periodo</p>
        <dl class="fz-pyg">
          <dt class="mas">Ganancia bruta</dt><dd>${$$s(r.gananciaBruta)}</dd>
          <dt>Inversión Meta Ads</dt><dd>${$$(r.gastoMeta)}</dd>
          <dt>Inversión TikTok Ads</dt><dd>${$$(r.gastoTiktok)}</dd>
          ${clave ? "" : `<dt>Costos operativos <small>${op.total ? "Shopify, apps, salarios… (abajo)" : "aún no registras ninguno (abajo)"}</small></dt><dd>${$$(r.operativos)}</dd>`}
          <dt class="total">Ganancia neta <small>margen ${pct(r.margenNeto)} · incluye publicidad${clave ? "" : " y costos operativos"}</small></dt><dd class="total ${r.gananciaNeta < 0 ? "rojo" : "verde"}">${$$s(r.gananciaNeta)}</dd>
        </dl>
        ${r.publicidad === 0 ? `<p class="fz-mini">La publicidad sale de lo que escribas en el Control Diario (o de Meta cuando esté conectado).</p>` : ""}
        ${r.escenarios ? `<p class="fz-mini">Ojo: ${r.escenarios.rodando} pedidos siguen rodando. Mira abajo en <b>Simulador de escenarios</b> cómo cerraría el periodo.</p>` : ""}
        </div>
      </section>
    </div>

    ${clave ? "" : G ? seccionCostosGuardados(G) : seccionCostosOp(desde, hasta, op)}
    ${seccionDesglose(r)}
    ${seccionEscenarios(r, R)}
    ${clave ? "" : seccionRentabilidad(desde, hasta, G?.datos.rent)}

    ${G ? "" : `<section class="fz-card">
      <h3><i data-lucide="sparkles"></i> Análisis con IA</h3>
      <p class="fz-mini">La IA lee las mismas cifras de arriba: el embudo de pedidos, la ganancia neta con tu publicidad y si el periodo sigue abierto. Te dice qué mirar y qué hacer.</p>
      <button id="fzBtnIA" class="fz-btn" onclick="fzAnalizarIA()"><i data-lucide="sparkles"></i> Analizar con IA</button>
      <div id="fzIA" class="fz-ia"></div>
    </section>`}
  `}
    <p class="fz-aviso">Estas cifras se calculan con los datos de tu Excel de Dropi y pueden diferir unos pesos de tu wallet. Sirven para orientarte, no reemplazan tu contabilidad.</p>
  </div>`;
  iconos();
}

// ---------- Costos operativos: Shopify, checkout, IA, edición, salarios... (por mes) ----------
const MONEDA_LOCAL = () => MONEDA_PAIS[st.pais];
const trmUso = () => Number(st.config?.trm || st.config?.trmDia || st.meta.sync?.trm) || 4000;
const aLocal = (v, moneda) => moneda === MONEDA_LOCAL() ? v : moneda === "USD" ? v * trmUso() : v / trmUso();
const costosOp = () => st.config?.costosOperativos || [];
// "Todo el reporte" cuenta los meses completos; en un rango más corto, la parte de esos días
function operativosPeriodo(desde, hasta) {
  return costosPeriodo(costosOp(), { desde, hasta, completos: st.rep.periodo === "todo", convertir: aLocal });
}
function reporteActual(desde, hasta) {
  const gasto = gastoRango(desde, hasta, st.rep.clave);
  return reporteFinanciero(st.lineas, { desde, hasta, clave: st.rep.clave, grupos: grupos(), gastoMeta: gasto.meta, gastoTiktok: gasto.tiktok, costosOperativos: st.rep.clave ? 0 : operativosPeriodo(desde, hasta).total, referenciaEntrega: st.rep.referencia, cancManual: cancManualEn(desde, hasta, st.rep.clave) });
}
const NOMBRE_MES = (mes) => new Date(mes + "-15T12:00:00Z").toLocaleDateString("es-CO", { month: "long", year: "numeric", timeZone: "UTC" }).replace(/^\w/, c => c.toUpperCase());

function seccionCostosOp(desde, hasta, op) {
  const meses = mesesEntre(desde, hasta);
  if (!meses.length) return "";
  const mes = meses.includes(st.rep.mesCostos) ? st.rep.mesCostos : meses[meses.length - 1];
  const filas = costosOp().filter(x => x.mes === mes);
  const info = op.meses.find(x => x.mes === mes);
  const otraMoneda = MONEDA_LOCAL() === "COP" ? "USD" : "COP";
  const hayOtra = filas.some(x => x.moneda !== MONEDA_LOCAL());
  return `
  <section class="fz-card" id="fzCostosOp" onfocusout="fzCostosSalir(event)">
    <h3><i data-lucide="building-2"></i> Costos operativos</h3>
    <p class="fz-mini">Lo que pagas para tener la tienda andando: suscripción de Shopify, checkout (Releasit u otro), apps, herramientas de IA, edición de videos, salarios… Se anotan por mes y se restan solos en el <b>Resultado neto</b>.</p>
    ${meses.length > 1 ? `<div class="fz-chips">${meses.map(m => `<button class="fz-chip ${m === mes ? "activo" : ""}" onclick="fzCostosMes('${m}')">${NOMBRE_MES(m)}</button>`).join("")}</div>` : ""}
    <div class="fz-scroll"><table class="fz-tabla fz-costos">
      <thead><tr><th>Descripción · ${NOMBRE_MES(mes)}</th><th class="n">Valor</th><th>Moneda</th><th></th></tr></thead>
      <tbody>
        ${filas.map(x => `<tr>
          <td><input type="text" maxlength="80" value="${esc(x.desc)}" placeholder="Ej: Shopify, Releasit, salario…" onchange="fzCostoCambio('${x.id}', 'desc', this.value)"></td>
          <td class="n"><input type="number" min="0" step="any" value="${x.valor || ""}" placeholder="0" onchange="fzCostoCambio('${x.id}', 'valor', this.value)"></td>
          <td><select onchange="fzCostoCambio('${x.id}', 'moneda', this.value)">${[MONEDA_LOCAL(), otraMoneda].map(m => `<option ${x.moneda === m ? "selected" : ""}>${m}</option>`).join("")}</select></td>
          <td><button class="fz-x" title="Quitar" onclick="fzCostoQuitar('${x.id}')">×</button></td>
        </tr>`).join("") || `<tr><td colspan="4" class="fz-sin">Aún no anotas costos de ${NOMBRE_MES(mes).toLowerCase()}.</td></tr>`}
      </tbody>
      <tfoot><tr class="fz-total"><td><b>Total del mes</b></td><td class="n"><b id="fzCostosTotal">${$$(info?.delMes || 0)}</b></td><td colspan="2"></td></tr></tfoot>
    </table></div>
    <div class="fz-costos-acc">
      <button class="fz-btn claro chico" onclick="fzCostoAgregar('${mes}')"><i data-lucide="plus"></i> Agregar costo</button>
      ${meses.length === 1 && filas.length === 0 && costosOp().length ? `<button class="fz-btn claro chico" onclick="fzCostosCopiar('${mes}')"><i data-lucide="copy"></i> Copiar los del mes anterior</button>` : ""}
    </div>
    <p class="fz-mini">
      En este reporte cuentan <b>${$$(op.total)}</b>${op.meses.some(x => x.dias < x.diasMes && x.delMes) ? ` (la parte de los días que estás mirando: ${op.meses.filter(x => x.delMes).map(x => `${x.dias} de ${x.diasMes} días de ${NOMBRE_MES(x.mes).toLowerCase()}`).join(", ")})` : ""}.
      ${hayOtra ? `Lo que está en ${otraMoneda} se pasa con 1 USD = ${trmUso().toLocaleString("es-CO", { maximumFractionDigits: 2 })} COP${st.config?.trm ? " (tu TRM)" : st.config?.trmDia ? " (TRM del día)" : " (aproximada)"}.` : ""}
    </p>
  </section>`;
}

// pintar = false mientras escribes en la tabla: se repinta al salir de ella (si no, se pierde el foco)
async function guardarCostosOp(lista, pintar = true) {
  const previa = st.config.costosOperativos;
  st.config.costosOperativos = lista;
  if (pintar) rePintar();
  try {
    await api("PUT", "/api/finanzas/config", { pais: st.pais, costosOperativos: lista.filter(x => x.desc || x.valor > 0) });
  } catch (err) {
    st.config.costosOperativos = previa;
    rePintar();
    avisar(err.message, "error");
  }
}
const idNuevo = () => Math.random().toString(36).slice(2, 10);
window.fzCostosMes = (m) => { st.rep.mesCostos = m; rePintar(); };
window.fzCostoAgregar = (mes) => {
  st.rep.mesCostos = mes;
  st.config.costosOperativos = [...costosOp(), { id: idNuevo(), mes, desc: "", valor: 0, moneda: MONEDA_LOCAL() }];
  rePintar();
  const inputs = document.querySelectorAll("#fzCostosOp tbody input[type=text]");
  inputs[inputs.length - 1]?.focus();
};
let costosSinPintar = false;
window.fzCostoCambio = (id, campo, v) => {
  const valor = campo === "valor" ? Math.max(0, Number(v) || 0) : campo === "moneda" ? (v === "USD" ? "USD" : "COP") : String(v).trim().slice(0, 80);
  const lista = costosOp().map(x => (x.id === id ? { ...x, [campo]: valor } : x));
  costosSinPintar = true;
  guardarCostosOp(lista, false);
  const mes = lista.find(x => x.id === id)?.mes;
  const tot = $("fzCostosTotal");
  if (tot && mes) tot.textContent = $$(lista.filter(x => x.mes === mes).reduce((a, x) => a + aLocal(x.valor, x.moneda), 0));
};
window.fzCostosSalir = (e) => {
  if (!costosSinPintar || e.currentTarget.contains(e.relatedTarget)) return;
  costosSinPintar = false;
  rePintar();
};
window.fzCostoQuitar = (id) => guardarCostosOp(costosOp().filter(x => x.id !== id));
// Los costos fijos casi siempre se repiten: trae los del último mes que tenga
window.fzCostosCopiar = (mes) => {
  const antes = [...new Set(costosOp().map(x => x.mes).filter(m => m < mes))].sort().pop();
  if (!antes) return avisar("No hay costos de meses anteriores para copiar", "error");
  guardarCostosOp([...costosOp(), ...costosOp().filter(x => x.mes === antes).map(x => ({ ...x, id: idNuevo(), mes }))]);
  avisar(`Copiamos los costos de ${NOMBRE_MES(antes).toLowerCase()} ✓`);
};

// ---------- Lo que se ve en pantalla (en vivo o del reporte guardado) ----------
// ---------- Cancelados antes de Dropi (los escribes tú) ----------
const cancManualLista = () => (Array.isArray(st.config?.cancManual) ? st.config.cancManual : []);
function cancManualEn(desde, hasta, clave = "") {
  return cancManualLista().filter(c => c.fecha >= desde && c.fecha <= hasta && (!clave || c.clave === clave)).reduce((a, c) => a + c.cantidad, 0);
}
function tarjetaCancManual(desde, hasta) {
  const lista = cancManualLista().filter(c => c.fecha >= desde && c.fecha <= hasta).sort((a, b) => (a.fecha < b.fecha ? 1 : -1));
  const total = lista.filter(c => !st.rep.clave || c.clave === st.rep.clave).reduce((a, c) => a + c.cantidad, 0);
  const ayer = sumarDias(hoyISO(), -1);
  return `<section class="fz-card fz-canc-manual">
    <div class="fz-card-head"><h3><i data-lucide="ban"></i> Cancelados antes de Dropi</h3><small>los que cancelas antes de pasarlos a Dropi: no salen en el Excel · en este periodo: <b>${total}</b></small></div>
    <div class="fz-canc-form">
      <label>Día<input type="date" id="fzCmFecha" value="${ayer >= desde && ayer <= hasta ? ayer : hasta}"></label>
      <label>Cantidad<input type="number" id="fzCmCant" min="1" step="1" placeholder="Ej: 5"></label>
      <label>Producto (opcional)<select id="fzCmProd"><option value="">Sin producto</option>${productos().map(p => `<option value="${esc(p.clave)}" ${st.rep.clave === p.clave ? "selected" : ""}>${esc(p.nombre)}</option>`).join("")}</select></label>
      <button class="fz-btn chico" onclick="fzCancAgregar()"><i data-lucide="plus"></i> Agregar</button>
    </div>
    ${lista.length ? `<div class="fz-canc-lista">${lista.map(c => `<span>${fechaCorta(c.fecha)} · <b>${c.cantidad}</b>${c.nombre ? ` · ${esc(c.nombre)}` : ""} <button class="fz-link" title="Quitar" onclick="fzCancQuitar('${esc(c.id)}')">✕</button></span>`).join("")}</div>` : ""}
  </section>`;
}
async function guardarCancManual(lista) {
  const r = await api("PUT", "/api/finanzas/config", { pais: st.pais, cancManual: lista });
  st.config.cancManual = r.cancManual || lista;
  PAGINAS[st.pagina]($("view"));
}
window.fzCancAgregar = async () => {
  const fecha = $("fzCmFecha")?.value, cantidad = Math.round(Number($("fzCmCant")?.value) || 0);
  const clave = $("fzCmProd")?.value || "";
  if (!fecha) return avisar("Elige el día", "error");
  if (!(cantidad > 0)) return avisar("Escribe cuántos pedidos cancelaste", "error");
  try { await guardarCancManual([...cancManualLista(), { id: Math.random().toString(36).slice(2, 10), fecha, cantidad, clave, nombre: clave ? nombreDe(clave) : "" }]); avisar("Cancelados agregados ✓"); }
  catch (e) { avisar(e.message, "error"); }
};
window.fzCancQuitar = async (id) => {
  try { await guardarCancManual(cancManualLista().filter(c => c.id !== id)); } catch (e) { avisar(e.message, "error"); }
};

function datosReporte() {
  const G = st.rep.guardado;
  if (G) return { nombre: G.nombre, desde: G.desde, hasta: G.hasta, clave: G.clave, producto: G.producto, ...G.datos };
  const [desde, hasta] = periodo(st.rep.periodo, st.rep.desde, st.rep.hasta);
  return datosEnVivo(desde, hasta, st.rep.clave);
}
// Las cifras de hoy (último Excel + pauta) de un periodo y producto
function datosEnVivo(desde, hasta, clave) {
  const op = operativosPeriodo(desde, hasta);
  const pautaProd = {};
  let otros = { meta: 0, tiktok: 0 };
  if (clave) pautaProd[clave] = gastoRango(desde, hasta, clave);
  else for (const p of Object.values(st.pauta)) {
    if (p.fecha < desde || p.fecha > hasta) continue;
    const x = p.clave ? (pautaProd[p.clave] ||= { meta: 0, tiktok: 0 }) : otros;
    x.meta += Number(p.meta) || 0; x.tiktok += Number(p.tiktok) || 0;
  }
  const gasto = gastoRango(desde, hasta, clave);
  return {
    desde, hasta, clave, producto: clave ? nombreDe(clave) : "",
    r: reporteFinanciero(st.lineas, { desde, hasta, clave, grupos: grupos(), gastoMeta: gasto.meta, gastoTiktok: gasto.tiktok, costosOperativos: clave ? 0 : op.total, referenciaEntrega: st.rep.referencia, cancManual: cancManualEn(desde, hasta, clave) }), op,
    costos: clave ? [] : costosOp().filter(x => op.meses.some(m => m.mes === x.mes)).map(({ desc, mes, valor, moneda }) => ({ desc, mes, valor, moneda })),
    rent: clave ? null : rentabilidadProductos(st.lineas, { desde, hasta, grupos: grupos(), pauta: Object.values(st.pauta), nombreDe }),
    pautaProd, otros, moneda: MONEDA_LOCAL(), trm: trmUso(), estadosDe: st.config?.ultimaImportacion || null
  };
}

// ---------- Exportar el reporte (CSV para Excel) ----------
window.fzExportarReporte = () => {
  const { desde, hasta, clave, producto, r, costos, rent, nombre } = datosReporte();
  const filas = [
    ["Reporte Financiero CoDropX", `${PAIS_NOMBRE[st.pais]} (${MONEDA_LOCAL()})`], ...(nombre ? [["Reporte guardado", nombre]] : []), ["Producto", clave ? producto : "Todos los productos"], ["Desde", desde], ["Hasta", hasta], [],
    ["Pedidos", r.pedidos], ["Despachados", r.despachados], ["Entregados", r.entregados], ["En tránsito", r.transito], ["Novedades", r.novedades],
    ["Devoluciones", r.devoluciones], ["Cancelados", r.cancelados], ["Tasa de entrega %", r.tasaEntrega.toFixed(1)], [],
    ["Total facturado", Math.round(r.facturado)], ["Ingreso por entregados", Math.round(r.ingreso)], ["Costo productos entregados", Math.round(r.costoProductos)],
    ["Fletes de entregados", Math.round(r.fletesEntregados)], ["Costo devoluciones", Math.round(r.costoDevoluciones)], ["Ganancia bruta", Math.round(r.gananciaBruta)], [],
    ["Inversión Meta Ads", Math.round(r.gastoMeta)], ["Inversión TikTok Ads", Math.round(r.gastoTiktok)], ["Costos operativos", Math.round(r.operativos || 0)],
    ["Ganancia neta", Math.round(r.gananciaNeta)], ["Margen neto %", r.margenNeto.toFixed(1)]
  ];
  if (costos?.length) filas.push([], ["Costos operativos (detalle)", "Mes", "Valor", "Moneda"], ...costos.map(x => [x.desc, x.mes, x.valor, x.moneda]));
  if (rent?.filas?.length) filas.push([], ["Producto", "Pedidos", "Entregados", "Venta entregada", "Pauta", "Utilidad neta", "Margen %"],
    ...rent.filas.map(x => [x.nombre, x.pedidos, x.entregados, Math.round(x.venta), Math.round(x.pauta), Math.round(x.neta), x.margen === null ? "" : x.margen.toFixed(1)]));
  descargarCSV(`reporte-financiero-${st.pais}-${desde}-a-${hasta}.csv`, filas);
};

// ---------- Guardar reporte / Reportes guardados ----------
const fechaLarga = (v) => { const d = new Date(v); return isNaN(d) ? "" : d.toLocaleDateString("es-CO", { day: "numeric", month: "short", year: "numeric" }); };
function nombreSugerido(desde, hasta, producto) {
  const mes = desde.slice(0, 7);
  const mesCompleto = mes === hasta.slice(0, 7) && desde.endsWith("-01") && Number(hasta.slice(8)) === new Date(Date.UTC(+mes.slice(0, 4), +mes.slice(5, 7), 0)).getUTCDate();
  const base = mesCompleto ? NOMBRE_MES(mes) : desde === hasta ? fechaCorta(desde) : `${fechaCorta(desde)} a ${fechaCorta(hasta)}`;
  return producto ? `${base} · ${producto}` : base;
}
function modalReporte(html) {
  document.querySelector(".fz-modal-rep")?.remove();
  const modal = document.createElement("div");
  modal.className = "modal-overlay fz-modal fz-modal-rep";
  modal.innerHTML = `<div class="modal-box fz-modal-box chico">${html}</div>`;
  modal.addEventListener("click", (e) => { if (e.target === modal) modal.remove(); });
  document.body.appendChild(modal);
  iconos();
  return modal;
}
window.fzCerrarModalRep = () => document.querySelector(".fz-modal-rep")?.remove();

window.fzGuardarReporte = () => {
  const d = datosReporte();
  modalReporte(`
    <h3><i data-lucide="save"></i> Guardar reporte</h3>
    <p class="fz-mini">Se guarda una foto de lo que ves ahora: ${d.r.pedidos} pedidos del ${fechaCorta(d.desde)} al ${fechaCorta(d.hasta)}, ganancia neta <b>${$$s(d.r.gananciaNeta)}</b> (margen ${pct(d.r.margenNeto)}). Aunque luego subas otro Excel, este reporte no cambia. Sirve para cerrar el mes y compararlo después.</p>
    <label class="fz-mini" for="fzRepNombre">Nombre del reporte</label>
    <input id="fzRepNombre" class="fz-rep-nombre" maxlength="80" value="${esc(nombreSugerido(d.desde, d.hasta, d.producto))}" onkeydown="if(event.key==='Enter')fzConfirmarGuardar()">
    ${d.r.escenarios ? `<p class="fz-mini">Ojo: todavía hay ${d.r.escenarios.rodando} pedidos rodando. Si quieres el cierre definitivo del mes, guárdalo cuando ya se hayan entregado o devuelto.</p>` : ""}
    <div class="fz-modal-pie">
      <button class="fz-btn claro" onclick="fzCerrarModalRep()">Cancelar</button>
      <button class="fz-btn" id="fzBtnGuardarRep" onclick="fzConfirmarGuardar()"><i data-lucide="save"></i> Guardar</button>
    </div>`);
  setTimeout(() => { const i = $("fzRepNombre"); i?.focus(); i?.select(); }, 50);
};
window.fzConfirmarGuardar = async () => {
  const b = $("fzBtnGuardarRep");
  if (b?.disabled) return;
  const nombre = $("fzRepNombre")?.value.trim();
  if (!nombre) return avisar("Ponle un nombre al reporte", "error");
  const { desde, hasta, clave, producto, ...datos } = datosReporte();
  if (b) { b.disabled = true; b.innerHTML = `<span class="est-spin"></span> Guardando...`; }
  try {
    await api("POST", "/api/finanzas/reportes", { pais: st.pais, nombre, desde, hasta, clave, producto, datos });
    fzCerrarModalRep();
    avisar(`Reporte "${nombre}" guardado ✓`);
  } catch (err) {
    avisar(err.message, "error");
    if (b && document.body.contains(b)) { b.disabled = false; b.innerHTML = `<i data-lucide="save"></i> Guardar`; iconos(); }
  }
};

window.fzReportesGuardados = async () => {
  const modal = modalReporte(`<h3><i data-lucide="folder-open"></i> Reportes guardados</h3><p class="est-muted">Cargando...</p>`);
  try {
    const lista = await api("GET", `/api/finanzas/reportes?pais=${st.pais}`);
    if (!document.body.contains(modal)) return;
    modal.querySelector(".fz-modal-box").innerHTML = `
      <h3><i data-lucide="folder-open"></i> Reportes guardados · ${PAIS_NOMBRE[st.pais]}</h3>
      <p class="fz-mini">Fotos de tus reportes: ábrelos para ver cómo cerró cada periodo.</p>
      <ul class="fz-reps">${lista.map(x => `
        <li class="${st.rep.guardado?.id === x.id ? "activo" : ""}">
          ${lista.length > 1 ? `<input type="checkbox" class="fz-rep-chk" value="${x.id}" title="Marcar para comparar" onchange="fzMarcarComparar()">` : ""}
          <button class="fz-rep-abrir" onclick="fzAbrirReporte('${x.id}')">
            <b>${esc(x.nombre)}</b>
            <small>${fechaCorta(x.desde)} a ${fechaCorta(x.hasta)}${x.producto ? ` · ${esc(x.producto)}` : ""} · guardado ${fechaLarga(x.creado)}</small>
            <span>${x.resumen?.pedidos ?? 0} pedidos · entrega ${pct(x.resumen?.tasaEntrega)} · neta <em class="${(x.resumen?.gananciaNeta || 0) < 0 ? "rojo" : "verde"}">${$$s(x.resumen?.gananciaNeta)}</em> · margen ${pct(x.resumen?.margenNeto)}</span>
          </button>
          <button class="fz-icono" title="Editar" onclick="fzEditarReporte('${x.id}')"><i data-lucide="pencil"></i></button>
          <button class="fz-icono peligro" title="Borrar" onclick="fzBorrarReporte('${x.id}')"><i data-lucide="trash-2"></i></button>
        </li>`).join("") || `<li class="vacia">Aún no guardas reportes. Dale <b>Guardar reporte</b> cuando cierres un mes.</li>`}</ul>
      <div class="fz-modal-pie">
        ${lista.length > 1 ? `<small class="fz-mini fz-rep-ayuda">Marca 2 para compararlos</small><button class="fz-btn" id="fzBtnComparar" onclick="fzComparar()" disabled><i data-lucide="git-compare"></i> Comparar</button>` : ""}
        <button class="fz-btn claro" onclick="fzCerrarModalRep()">Cerrar</button>
      </div>`;
    iconos();
  } catch (err) {
    fzCerrarModalRep();
    avisar(err.message, "error");
  }
};
// ---------- Comparar dos reportes guardados ----------
window.fzMarcarComparar = () => {
  const marcados = [...document.querySelectorAll(".fz-rep-chk:checked")];
  for (const c of document.querySelectorAll(".fz-rep-chk")) c.disabled = marcados.length >= 2 && !c.checked;
  const b = $("fzBtnComparar");
  if (b) b.disabled = marcados.length !== 2;
};
window.fzComparar = async () => {
  const ids = [...document.querySelectorAll(".fz-rep-chk:checked")].map(c => c.value);
  if (ids.length !== 2) return;
  try {
    const [x, y] = await Promise.all(ids.map(id => api("GET", `/api/finanzas/reportes/${encodeURIComponent(id)}`)));
    const [a, b] = [x, y].sort((p, q) => String(p.desde).localeCompare(String(q.desde)));   // antes · después
    const c = compararReportes(a.datos.r, b.datos.r);
    const val = (f, v) => (v === null ? "—" : f.tipo === "$" ? $$s(v) : f.tipo === "%" ? pct(v) : Math.round(v).toLocaleString("es-CO"));
    const cambio = (f) => f.dif === null ? "—" : f.tipo === "%" ? `${f.dif > 0 ? "+" : ""}${f.dif.toFixed(1)} pts` : `${f.dif > 0 ? "+" : ""}${f.tipo === "$" ? $$s(f.dif) : Math.round(f.dif)}${f.pct !== null ? ` (${f.pct > 0 ? "+" : ""}${f.pct.toFixed(0)}%)` : ""}`;
    const frase = (f) => `<b>${esc(f.nombre)}</b>: ${val(f, f.a)} → ${val(f, f.b)}`;
    modalReporte(`
      <h3><i data-lucide="git-compare"></i> ${esc(a.nombre)} vs ${esc(b.nombre)}</h3>
      <p class="fz-mini">${fechaCorta(a.desde)} a ${fechaCorta(a.hasta)} contra ${fechaCorta(b.desde)} a ${fechaCorta(b.hasta)}. Son las fotos de cuando los guardaste.</p>
      <div class="fz-comp-res">
        <div class="mejor"><b>👍 Mejoró</b>${c.mejoro.length ? `<ul>${c.mejoro.map(f => `<li>${frase(f)}</li>`).join("")}</ul>` : `<p>Nada importante.</p>`}</div>
        <div class="peor"><b>👎 Empeoró</b>${c.empeoro.length ? `<ul>${c.empeoro.map(f => `<li>${frase(f)}</li>`).join("")}</ul>` : `<p>Nada importante. 🙌</p>`}</div>
      </div>
      <div class="fz-scroll"><table class="fz-tabla fz-comp">
        <thead><tr><th></th><th class="n">${esc(a.nombre)}</th><th class="n">${esc(b.nombre)}</th><th class="n">Cambio</th></tr></thead>
        <tbody>${c.filas.map(f => `<tr class="${f.estado}"><td>${esc(f.nombre)}</td><td class="n">${val(f, f.a)}</td><td class="n">${val(f, f.b)}</td><td class="n"><b>${cambio(f)}</b></td></tr>`).join("")}</tbody>
      </table></div>
      <div class="fz-modal-pie"><button class="fz-btn claro" onclick="fzReportesGuardados()"><i data-lucide="arrow-left"></i> Volver a la lista</button><button class="fz-btn" onclick="fzCerrarModalRep()">Cerrar</button></div>`);
    document.querySelector(".fz-modal-rep .fz-modal-box")?.classList.remove("chico");
  } catch (err) { avisar(err.message, "error"); }
};

window.fzAbrirReporte = async (id) => {
  try {
    const x = await api("GET", `/api/finanzas/reportes/${encodeURIComponent(id)}`);
    if (!x?.datos?.r) throw new Error("Este reporte está vacío");
    st.rep.guardado = x;
    fzCerrarModalRep();
    renderReporte($("view"));
    window.scrollTo(0, 0);
  } catch (err) { avisar(err.message, "error"); }
};
window.fzBorrarReporte = async (id) => {
  if (!confirm("¿Borrar este reporte guardado? No se puede deshacer.")) return;
  try {
    await api("DELETE", `/api/finanzas/reportes/${encodeURIComponent(id)}`);
    if (st.rep.guardado?.id === id) { st.rep.guardado = null; rePintar(); }
    avisar("Reporte borrado ✓");
    fzReportesGuardados();
  } catch (err) { avisar(err.message, "error"); }
};

// ---------- Editar un reporte guardado (nombre, publicidad por producto, costos operativos, estados de hoy) ----------
let ed = null;   // borrador: { G, base, nombre, pautaProd, otros, costos, refrescado }
// Reportes guardados antes de que existiera la edición: la pauta por producto sale de la rentabilidad
function pautaDeGuardado(d, clave) {
  if (d.pautaProd) return { pautaProd: structuredClone(d.pautaProd), otros: { meta: 0, tiktok: 0, ...(d.otros || {}) } };
  const pautaProd = {};
  if (clave) pautaProd[clave] = { meta: d.r.gastoMeta || 0, tiktok: d.r.gastoTiktok || 0 };
  else for (const f of d.rent?.filas || []) if (f.pauta) pautaProd[f.clave] = { meta: f.pauta, tiktok: 0 };
  const suma = Object.values(pautaProd).reduce((a, x) => a + x.meta + x.tiktok, 0);
  return { pautaProd, otros: { meta: Math.max(0, (d.r.publicidad || 0) - suma), tiktok: 0 } };
}
window.fzEditarReporte = async (id) => {
  try {
    const G = id && st.rep.guardado?.id !== id ? await api("GET", `/api/finanzas/reportes/${encodeURIComponent(id)}`) : st.rep.guardado;
    if (!G?.datos?.r) throw new Error("Este reporte está vacío");
    ed = { G, base: G.datos, nombre: G.nombre, ...pautaDeGuardado(G.datos, G.clave), costos: (G.datos.costos || []).map(c => ({ ...c, id: idNuevo() })), refrescado: false };
    modalReporte("");
    pintarEditor();
  } catch (err) { avisar(err.message, "error"); }
};
const filasPauta = () => {
  const b = ed.base;
  if (ed.G.clave) return [{ clave: ed.G.clave, nombre: ed.G.producto || "Producto" }];
  const vistos = new Set();
  const out = [];
  for (const f of b.rent?.filas || []) { vistos.add(f.clave); out.push({ clave: f.clave, nombre: f.nombre }); }
  for (const k of Object.keys(ed.pautaProd)) if (!vistos.has(k)) out.push({ clave: k, nombre: nombreDe(k) });
  return out.sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
};
const datosEditados = () => editarReporte(ed.base, { pautaProd: ed.pautaProd, otros: ed.otros, costos: ed.costos.filter(c => c.desc || c.valor > 0).map(({ id, ...c }) => c), convertir: (v, m) => conTrm(v, m, ed.base.trm) });
const conTrm = (v, moneda, trm) => { const t = Number(trm) || trmUso(); return moneda === MONEDA_LOCAL() ? v : moneda === "USD" ? v * t : v / t; };

function pintarEditor() {
  const box = document.querySelector(".fz-modal-rep .fz-modal-box");
  if (!box || !ed) return;
  const b = ed.base, meses = (b.op?.meses || []).map(m => m.mes);
  const otraMoneda = MONEDA_LOCAL() === "COP" ? "USD" : "COP";
  const celda = (k, campo, v) => `<input type="number" min="0" step="any" value="${v ? Math.round(v * 100) / 100 : ""}" placeholder="0" oninput="fzEdPauta('${esc(k)}', '${campo}', this.value)">`;
  box.classList.remove("chico");
  box.innerHTML = `
    <h3><i data-lucide="pencil"></i> Editar reporte</h3>
    <p class="fz-mini">Cambia lo que quieras y dale <b>Guardar cambios</b>. Los pedidos no se tocan; solo se vuelven a hacer las cuentas.</p>
    <label class="fz-mini" for="fzEdNombre">Nombre del reporte</label>
    <input id="fzEdNombre" class="fz-rep-nombre" maxlength="80" value="${esc(ed.nombre)}" oninput="fzEdNombre(this.value)">

    <div class="fz-ed-bloque fz-ed-estados">
      <div><b>Traer los estados de hoy</b>
        <p class="fz-mini">Vuelve a mirar en qué va cada pedido del ${fechaCorta(ed.G.desde)} al ${fechaCorta(ed.G.hasta)} con tu último Excel de Dropi${st.config?.ultimaImportacion ? ` (subido ${hace(st.config.ultimaImportacion)})` : ""}. Tu publicidad y tus costos de aquí abajo se quedan como están.${ed.refrescado ? ` <b class="verde">Listo: estados de hoy. Dale Guardar cambios.</b>` : ""}</p></div>
      <button class="fz-btn claro chico" onclick="fzEdEstados()" ${st.pais === ed.G.pais || !ed.G.pais ? "" : "disabled"}><i data-lucide="refresh-cw"></i> Actualizar estados</button>
    </div>

    <h4><i data-lucide="megaphone"></i> Inversión en publicidad por producto</h4>
    <p class="fz-mini">Lo que invertiste en el periodo, en ${MONEDA_LOCAL()}.</p>
    <div class="fz-scroll"><table class="fz-tabla fz-costos">
      <thead><tr><th>Producto</th><th class="n">Meta Ads</th><th class="n">TikTok Ads</th><th class="n">Total</th></tr></thead>
      <tbody>
        ${filasPauta().map(f => { const v = ed.pautaProd[f.clave] || {}; return `<tr><td>${esc(f.nombre)}</td><td class="n">${celda(f.clave, "meta", v.meta)}</td><td class="n">${celda(f.clave, "tiktok", v.tiktok)}</td><td class="n" data-tot="${esc(f.clave)}">${$$((v.meta || 0) + (v.tiktok || 0))}</td></tr>`; }).join("")}
        ${ed.G.clave ? "" : `<tr><td>Otros <small class="gris">(calentamiento, interacción…)</small></td><td class="n">${celda("__otros", "meta", ed.otros.meta)}</td><td class="n">${celda("__otros", "tiktok", ed.otros.tiktok)}</td><td class="n" data-tot="__otros">${$$(ed.otros.meta + ed.otros.tiktok)}</td></tr>`}
      </tbody>
      <tfoot><tr class="fz-total"><td><b>Total</b></td><td class="n" id="fzEdTotMeta"></td><td class="n" id="fzEdTotTik"></td><td class="n"><b id="fzEdTotPub"></b></td></tr></tfoot>
    </table></div>

    ${ed.G.clave || !meses.length ? "" : `
    <h4><i data-lucide="building-2"></i> Costos operativos</h4>
    <p class="fz-mini">Shopify, checkout, apps, IA, edición, salarios… del periodo del reporte.</p>
    <div class="fz-scroll"><table class="fz-tabla fz-costos">
      <thead><tr><th>Descripción</th>${meses.length > 1 ? "<th>Mes</th>" : ""}<th class="n">Valor</th><th>Moneda</th><th></th></tr></thead>
      <tbody>${ed.costos.map(c => `<tr>
        <td><input type="text" maxlength="80" value="${esc(c.desc)}" placeholder="Ej: Shopify, Releasit, salario…" oninput="fzEdCosto('${c.id}', 'desc', this.value)"></td>
        ${meses.length > 1 ? `<td><select onchange="fzEdCosto('${c.id}', 'mes', this.value)">${meses.map(m => `<option value="${m}" ${c.mes === m ? "selected" : ""}>${NOMBRE_MES(m)}</option>`).join("")}</select></td>` : ""}
        <td class="n"><input type="number" min="0" step="any" value="${c.valor || ""}" placeholder="0" oninput="fzEdCosto('${c.id}', 'valor', this.value)"></td>
        <td><select onchange="fzEdCosto('${c.id}', 'moneda', this.value)">${[MONEDA_LOCAL(), otraMoneda].map(m => `<option ${c.moneda === m ? "selected" : ""}>${m}</option>`).join("")}</select></td>
        <td><button class="fz-x" title="Quitar" onclick="fzEdCostoQuitar('${c.id}')">×</button></td></tr>`).join("") || `<tr><td colspan="${meses.length > 1 ? 5 : 4}" class="fz-sin">Sin costos operativos.</td></tr>`}</tbody>
      <tfoot><tr class="fz-total"><td colspan="${meses.length > 1 ? 2 : 1}"><b>Cuentan en el reporte</b></td><td class="n"><b id="fzEdTotOp"></b></td><td colspan="2"></td></tr></tfoot>
    </table></div>
    <div class="fz-costos-acc"><button class="fz-btn claro chico" onclick="fzEdCostoAgregar()"><i data-lucide="plus"></i> Agregar costo</button></div>`}

    <div class="fz-ed-res" id="fzEdRes"></div>
    <div class="fz-modal-pie">
      <button class="fz-btn claro" onclick="fzCerrarModalRep()">Cancelar</button>
      <button class="fz-btn" id="fzBtnEdGuardar" onclick="fzEdGuardar()"><i data-lucide="check-circle"></i> Guardar cambios</button>
    </div>`;
  iconos();
  totalesEditor();
}
// Totales y resultado sin repintar (para no perder lo que estás escribiendo)
function totalesEditor() {
  if (!ed) return;
  const d = datosEditados(), r = d.r;
  const set = (id, v) => { const el = $(id); if (el) el.textContent = v; };
  set("fzEdTotMeta", $$(r.gastoMeta)); set("fzEdTotTik", $$(r.gastoTiktok)); set("fzEdTotPub", $$(r.publicidad)); set("fzEdTotOp", $$(r.operativos));
  for (const el of document.querySelectorAll(".fz-modal-rep [data-tot]")) {
    const v = el.dataset.tot === "__otros" ? ed.otros : ed.pautaProd[el.dataset.tot] || {};
    el.textContent = $$((Number(v.meta) || 0) + (Number(v.tiktok) || 0));
  }
  const antes = ed.G.datos.r.gananciaNeta;
  const res = $("fzEdRes");
  if (res) res.innerHTML = `Ganancia neta: <b class="${r.gananciaNeta < 0 ? "rojo" : "verde"}">${$$s(r.gananciaNeta)}</b> · margen ${pct(r.margenNeto)}${Math.round(r.gananciaNeta) !== Math.round(antes) ? ` <small class="gris">(antes ${$$s(antes)})</small>` : ""}`;
}
window.fzEdNombre = (v) => { ed.nombre = v; };
window.fzEdPauta = (k, campo, v) => {
  const x = k === "__otros" ? ed.otros : (ed.pautaProd[k] ||= { meta: 0, tiktok: 0 });
  x[campo] = Math.max(0, Number(v) || 0);
  totalesEditor();
};
window.fzEdCosto = (id, campo, v) => {
  const c = ed.costos.find(x => x.id === id);
  if (!c) return;
  c[campo] = campo === "valor" ? Math.max(0, Number(v) || 0) : campo === "moneda" ? (v === "USD" ? "USD" : "COP") : String(v).slice(0, 80);
  totalesEditor();
};
window.fzEdCostoAgregar = () => {
  const meses = (ed.base.op?.meses || []).map(m => m.mes);
  ed.costos.push({ id: idNuevo(), mes: meses[meses.length - 1], desc: "", valor: 0, moneda: MONEDA_LOCAL() });
  pintarEditor();
  const inputs = document.querySelectorAll(".fz-modal-rep tbody input[type=text]");
  inputs[inputs.length - 1]?.focus();
};
window.fzEdCostoQuitar = (id) => { ed.costos = ed.costos.filter(x => x.id !== id); pintarEditor(); };
// Estados de hoy: pedidos y fletes del último Excel; se quedan los días de cada mes del reporte
window.fzEdEstados = async () => {
  try {
    if (!st.lineas.length) throw new Error("Primero sube tu Excel de Dropi");
    const vivo = datosEnVivo(ed.G.desde, ed.G.hasta, ed.G.clave);
    ed.base = { ...vivo, op: { ...vivo.op, meses: ed.base.op?.meses || vivo.op.meses }, trm: ed.base.trm || vivo.trm };
    for (const k of Object.keys(vivo.pautaProd)) if (!ed.pautaProd[k]) ed.pautaProd[k] = vivo.pautaProd[k];
    ed.refrescado = true;
    pintarEditor();
    avisar(`Estados de hoy: ${vivo.r.entregados} entregados de ${vivo.r.despachados} despachados`);
  } catch (err) { avisar(err.message, "error"); }
};
window.fzEdGuardar = async () => {
  const b = $("fzBtnEdGuardar");
  if (b?.disabled) return;
  const nombre = ed.nombre.trim();
  if (!nombre) return avisar("Ponle un nombre al reporte", "error");
  const { desde, hasta, clave, producto, nombre: _n, ...datos } = { ...datosEditados() };
  if (b) { b.disabled = true; b.innerHTML = `<span class="est-spin"></span> Guardando...`; }
  try {
    const x = await api("PUT", `/api/finanzas/reportes/${encodeURIComponent(ed.G.id)}`, { nombre, datos });
    fzCerrarModalRep();
    ed = null;
    if (st.pagina === "reporte-financiero") { st.rep.guardado = x; renderReporte($("view")); window.scrollTo(0, 0); }
    avisar("Cambios guardados ✓");
  } catch (err) {
    avisar(err.message, "error");
    if (b && document.body.contains(b)) { b.disabled = false; b.innerHTML = `<i data-lucide="check-circle"></i> Guardar cambios`; iconos(); }
  }
};
window.fzVolverActual = () => { st.rep.guardado = null; renderReporte($("view")); window.scrollTo(0, 0); };

// Costos operativos tal como quedaron al guardar
function seccionCostosGuardados(G) {
  const lista = G.datos.costos || [];
  return `
  <section class="fz-card">
    <h3><i data-lucide="building-2"></i> Costos operativos</h3>
    ${lista.length ? `<div class="fz-scroll"><table class="fz-tabla">
      <thead><tr><th>Descripción</th><th>Mes</th><th class="n">Valor</th></tr></thead>
      <tbody>${lista.map(x => `<tr><td>${esc(x.desc)}</td><td>${NOMBRE_MES(x.mes)}</td><td class="n">${x.moneda === G.datos.moneda ? $$(x.valor) : `${Number(x.valor).toLocaleString("es-CO")} ${esc(x.moneda)}`}</td></tr>`).join("")}</tbody>
    </table></div>` : `<p class="fz-mini">Este reporte se guardó sin costos operativos.</p>`}
    <p class="fz-mini">En este reporte contaron <b>${$$(G.datos.op?.total || 0)}</b>${G.datos.trm ? ` (1 USD = ${Number(G.datos.trm).toLocaleString("es-CO", { maximumFractionDigits: 2 })} COP)` : ""}.</p>
  </section>`;
}

// ---------- ¿A dónde se va tu plata? ----------
const COLOR_COSTO = { producto: "#2563eb", flete: "#f59e0b", otros: "#94a3b8", devoluciones: "#dc2626", publicidad: "#7c3aed", operativos: "#0ea5e9", neta: "#16a34a" };
const NOMBRE_COSTO = { producto: "Producto (proveedor)", flete: "Fletes de entregados", otros: "Comisiones y otros de Dropi", devoluciones: "Devoluciones", publicidad: "Publicidad (Meta + TikTok)", operativos: "Costos operativos", neta: "Te queda (utilidad neta)" };
function seccionDesglose(r) {
  const d = r.desglose;
  if (!d || !d.ingreso) return "";
  const partes = ["producto", "flete", "otros", "devoluciones", "publicidad", "operativos"].map(k => [k, d[k]]).filter(([, v]) => v > 0);
  if (d.neta > 0) partes.push(["neta", d.neta]);
  const base = Math.max(d.ingreso, partes.reduce((a, [, v]) => a + v, 0));
  return `
  <section class="fz-card">
    <h3><i data-lucide="pie-chart"></i> ¿A dónde se va tu plata?</h3>
    <p class="fz-mini">De cada ${$$(100000)} que te pagan por lo entregado (${$$(d.ingreso)} en total en el periodo).${d.neta < 0 ? ` <b class="rojo">Los costos superan lo que entra: pierdes ${$$(-d.neta)}.</b>` : ""}</p>
    <div class="fz-desglose">${partes.map(([k, v]) => `<i style="flex:${v};background:${COLOR_COSTO[k]}" title="${NOMBRE_COSTO[k]}: ${$$(v)}"></i>`).join("")}</div>
    <ul class="fz-desglose-ley">${partes.map(([k, v]) => `
      <li><i style="background:${COLOR_COSTO[k]}"></i><span>${NOMBRE_COSTO[k]}</span><b>${$$(v)}</b><small>${pct(v / base * 100)}</small><em>${$$(v / d.ingreso * 100000)} de cada ${$$(100000)}</em></li>`).join("")}</ul>
  </section>`;
}

// ---------- Simulador de escenarios: lo que sigue rodando todavía no es plata tuya ----------
function seccionEscenarios(r, R) {
  const e = r.escenarios;
  if (!e) return `<section class="fz-card"><h3><i data-lucide="git-branch"></i> Simulador de escenarios</h3><p class="fz-mini">No tienes pedidos rodando en este periodo: la ganancia neta de arriba ya es la final.</p></section>`;
  const tarjeta = (k, titulo, sub, x) => `
    <div class="fz-esc ${k}">
      <small>${titulo}</small>
      <b class="${x.neta < 0 ? "rojo" : ""}">${$$s(x.neta)}</b>
      <span>margen ${pct(x.margen)}</span>
      <p>${sub}</p>
      <dl><dt>Se entregan</dt><dd>${x.seEntregan}</dd><dt>Se devuelven</dt><dd>${x.seDevuelven}</dd><dt>Ganas</dt><dd class="verde">+${$$(x.gana)}</dd><dt>Pierdes</dt><dd class="rojo">-${$$(x.pierde)}</dd></dl>
    </div>`;
  const min = e.pesimista.neta, max = e.optimista.neta, rango = Math.max(1, max - min);
  const pos = (v) => Math.min(100, Math.max(0, (v - min) / rango * 100));
  const ref = Math.min(100, Math.max(0, Number(R.referencia) || 0)) / 100;
  const libre = { neta: r.gananciaNeta + (e.optimista.gana) * ref - e.pesimista.pierde * (1 - ref), seEntregan: Math.round(e.rodando * ref) };
  return `
  <section class="fz-card">
    <h3><i data-lucide="git-branch"></i> Simulador de escenarios</h3>
    <p class="fz-mini">Tienes <b>${e.rodando} pedidos rodando</b> (en tránsito y con novedad) por ${$$(e.ventaRodando)}. Hasta que se entreguen esa plata no es tuya. Así cerraría tu ganancia neta del periodo:</p>
    <div class="fz-escs">
      ${tarjeta("pesimista", "PESIMISTA", "Se devuelve todo lo que está rodando.", e.pesimista)}
      ${tarjeta("actual", `ACTUAL · ${pct(e.actual.pct, 0)}`, e.tasaCerrada === null ? "Con tu referencia de entrega (aún no hay pedidos cerrados)." : `Con tu entrega real: ${pct(e.tasaCerrada, 0)} de los pedidos que ya cerraron se entregaron.`, e.actual)}
      ${tarjeta("optimista", "OPTIMISTA", "Se entrega todo lo que está rodando.", e.optimista)}
    </div>
    <div class="fz-esc-linea"><i style="left:0"></i><i class="act" style="left:${pos(e.actual.neta)}%"></i><i style="left:100%"></i>
      <span style="left:0">${$$s(min)}</span><span class="act" style="left:${pos(e.actual.neta)}%">${$$s(e.actual.neta)}</span><span style="left:100%">${$$s(max)}</span></div>
    <div class="fz-proy">
      <b>Prueba tu propio %: si de los ${e.rodando} rodando se entrega…</b>
      <div class="fz-slider"><strong>${R.referencia}%</strong><input type="range" min="0" max="100" step="5" value="${R.referencia}" oninput="fzRepReferencia(this.value)"></div>
      <p class="fz-mini">se entregan ${libre.seEntregan} y se devuelven ${e.rodando - libre.seEntregan} → ganancia neta <b class="${libre.neta < 0 ? "rojo" : "verde"}">${$$s(libre.neta)}</b></p>
    </div>
  </section>`;
}

// ---------- Rentabilidad por producto: margen, ticket, CPA y ROAS ----------
function seccionRentabilidad(desde, hasta, guardada = null) {
  const { filas, total } = guardada || rentabilidadProductos(st.lineas, { desde, hasta, grupos: grupos(), pauta: Object.values(st.pauta), nombreDe });
  if (!filas.length) return "";
  const orden = st.rep.rentOrden || "neta";
  const val = (x) => (x[orden] === null || x[orden] === undefined ? -Infinity : x[orden]);
  const lista = [...filas].sort((a, b) => val(b) - val(a));
  const th = (k, t, tip) => `<th class="n clic ${orden === k ? "activo" : ""}" title="${tip}" onclick="fzRentOrden('${k}')">${t}</th>`;
  const roas = (v) => (v === null ? "—" : `${v.toFixed(2)}x`);
  const fila = (x, tot = false) => `<tr class="${tot ? "fz-total" : ""}">
    <td>${tot ? "<b>Total</b>" : `<b>${esc(x.nombre)}</b>`}${x.rodando ? `<small class="gris"> · ${x.rodando} rodando</small>` : ""}</td>
    <td class="n">${x.pedidos}</td><td class="n">${x.entregados}</td><td class="n">${$$(x.venta)}</td><td class="n">${$$(x.ticket)}</td>
    <td class="n">${$$(x.pauta)}</td><td class="n">${$$(x.cpa)}</td><td class="n">${$$(x.cpaReal)}</td>
    <td class="n ${x.roas !== null && x.roas < 1.5 ? "rojo" : ""}">${roas(x.roas)}</td>
    <td class="n ${x.neta < 0 ? "rojo" : "verde"}"><b>${$$s(x.neta)}</b></td><td class="n ${x.margen !== null && x.margen < 10 ? "rojo" : ""}">${pct(x.margen)}</td></tr>`;
  return `
  <section class="fz-card">
    <h3><i data-lucide="table-2"></i> Rentabilidad por producto</h3>
    <p class="fz-mini">Venta y costos de lo <b>entregado</b>, menos devoluciones y la pauta del Control Diario. <b>CPA</b>: pauta ÷ pedidos. <b>CPA real</b>: pauta ÷ entregados. <b>ROAS</b>: venta entregada ÷ pauta. Toca un título para ordenar.</p>
    <div class="fz-scroll"><table class="fz-tabla">
      <thead><tr><th>Producto</th>${th("pedidos", "Pedidos", "Pedidos del periodo")}${th("entregados", "Entreg.", "Pedidos entregados")}${th("venta", "Venta entregada", "Lo que pagaron los clientes por lo entregado")}${th("ticket", "Ticket", "Venta ÷ entregados")}${th("pauta", "Pauta", "Meta + TikTok del Control Diario")}${th("cpa", "CPA", "Pauta ÷ pedidos")}${th("cpaReal", "CPA real", "Pauta ÷ entregados")}${th("roas", "ROAS", "Venta entregada ÷ pauta")}${th("neta", "Utilidad neta", "Ganancia de lo entregado − devoluciones − pauta")}${th("margen", "Margen", "Utilidad neta ÷ venta entregada")}</tr></thead>
      <tbody>${lista.map(x => fila(x)).join("")}${fila(total, true)}</tbody>
    </table></div>
  </section>`;
}
window.fzRentOrden = (k) => { st.rep.rentOrden = k; const y = window.scrollY; renderReporte($("view")); window.scrollTo(0, y); };

window.fzCiudadTransp = (v) => { st.log.ciudadTransp = v; st.log.ciudadesPag = 1; const y = window.scrollY; renderLogistica($("view")); window.scrollTo(0, y); };
window.fzRepProducto = (v) => { st.rep.clave = v; st.rep.guardado = null; renderReporte($("view")); };
window.fzRepPeriodo = (p, d, h) => { st.rep.periodo = p; if (d) st.rep.desde = d; if (h) st.rep.hasta = h; renderReporte($("view")); };
let tRef = null;
window.fzRepReferencia = (v) => { st.rep.referencia = Number(v); clearTimeout(tRef); tRef = setTimeout(() => { const y = window.scrollY; renderReporte($("view")); window.scrollTo(0, y); }, 120); };

window.fzAnalizarIA = async () => {
  const b = $("fzBtnIA"), out = $("fzIA");
  const [desde, hasta] = periodo(st.rep.periodo, st.rep.desde, st.rep.hasta);
  const r = reporteActual(desde, hasta);
  const lg = logistica(st.lineas, { desde, hasta, grupos: grupos(), ahora: new Date(st.config?.ultimaImportacion || Date.now()) });
  if (b) { b.disabled = true; b.innerHTML = `<span class="est-spin"></span> Analizando...`; }
  try {
    const { analisis } = await api("POST", "/api/finanzas/analisis", {
      pais: st.pais, producto: st.rep.clave ? nombreDe(st.rep.clave) : "Todos los productos", desde, hasta,
      cifras: {
        pedidos: r.pedidos, despachados: r.despachados, entregados: r.entregados, devoluciones: r.devoluciones, cancelados: r.cancelados,
        transito: r.transito, novedades: r.novedades, tasaEntrega: r.tasaEntrega, metaEntrega: st.config?.metaEntrega ?? 70,
        ingreso: r.ingreso, costoProductos: r.costoProductos, fletes: r.fletesEntregados, costoDevoluciones: r.costoDevoluciones,
        gananciaBruta: r.gananciaBruta, publicidadMeta: r.gastoMeta, publicidadTiktok: r.gastoTiktok, costosOperativos: r.operativos, gananciaNeta: r.gananciaNeta,
        margenNeto: r.margenNeto, proyeccion: r.proyeccion,
        transportadoras: lg.transportadoras.slice(0, 5).map(t => ({ nombre: t.nombre, despachados: t.despachados, tasaEntrega: Math.round(t.tasa) })),
        ciudadesPeores: lg.ciudades.filter(x => x.despachados >= 10).sort((a, b) => a.tasa - b.tasa).slice(0, 5).map(x => ({ ciudad: x.nombre, despachados: x.despachados, tasaEntrega: Math.round(x.tasa) })),
        novedadesTop: lg.novedadesActivas.porTipo.slice(0, 5),
        productos: lg.productos.slice(0, 8).map(p => ({ nombre: p.nombre, pedidos: p.pedidos, entrega: Math.round(p.entrega), devolucion: Math.round(p.devolucion), gananciaBruta: Math.round(p.gananciaBruta) }))
      }
    });
    if (out) out.innerHTML = esc(analisis).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/\n/g, "<br>");
  } catch (err) {
    avisar(err.message, "error");
  } finally {
    if (b && document.body.contains(b)) { b.disabled = false; b.innerHTML = `<i data-lucide="sparkles"></i> Volver a analizar`; iconos(); }
  }
};

// =============================================
// LOGÍSTICA
// =============================================
function renderLogistica(view) {
  if (!window.enPantalla("logistica")) return;
  const c = st.config;
  const L = st.log;
  const [desde, hasta] = periodo(L.periodo, L.desde, L.hasta);
  const ahora = new Date(c?.ultimaImportacion || Date.now());
  const r = c?.desde ? logistica(st.lineas, { desde, hasta, grupos: grupos(), ahora, metaEntrega: c.metaEntrega }) : null;

  if (!st.origen) return sinOrigen(view, "Logística", "truck");
  view.innerHTML = `
  <div class="fz-page">
    ${cabecera("Logística", "Cómo van tus envíos: entregas, novedades, devoluciones, transportadoras y ciudades.", "truck")}
    ${!r ? vacio() : `
    <section class="fz-card fz-filtros">${chipsPeriodo(L, "fzLogPeriodo")}<small class="fz-mini">${r.pedidos} pedidos · ${fechaCorta(desde)} a ${fechaCorta(hasta)} · estados al ${ahora.toLocaleString("es-CO", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}</small></section>

    <div class="fz-dos">
      <section class="fz-alerta amarillo"><b>${r.sinMovimiento.total}</b><div><strong>pedidos sin movimiento +24 h</strong><small>Revisar estado con la transportadora${r.sinMovimiento.porTransportadora.length ? ": " + r.sinMovimiento.porTransportadora.slice(0, 3).map(([t, n]) => `${esc(t)} ${n}`).join(" · ") : ""}</small></div><button class="fz-btn chico" onclick="fzLogFiltro('mov24')">Ver pedidos</button></section>
      <section class="fz-alerta morado"><b>${r.novedadesActivas.total}</b><div><strong>novedades sin resolver</strong><small>${r.novedadesActivas.porTipo.slice(0, 2).map(([t, n]) => `${esc(t)} (${n})`).join(" · ") || "Nada pendiente"}</small></div><button class="fz-btn chico" onclick="fzLogFiltro('novedades')">Ver pedidos</button></section>
    </div>

    ${seccionFugas(desde, hasta, r.pedidos)}

    <div class="fz-kpis seis">
      <div class="fz-kpi grande"><small>TOTAL DE PEDIDOS</small><b>${r.pedidos}</b>${barraApilada(r.estados, r.pedidos)}</div>
      ${["entregado", "devolucion", "cancelado", "pendiente", "transito", "novedad"].map(k => `<div class="fz-kpi"><small><i style="background:${COLOR[k]}"></i>${NOMBRE_GRUPO[k].toUpperCase()}</small><b style="color:${COLOR[k]}">${r.estados[k] || 0}</b><span>${pct(r.pedidos ? (r.estados[k] || 0) / r.pedidos * 100 : 0)} del total</span></div>`).join("")}
    </div>

    <section class="fz-card">
      <h3>Efectividad operativa</h3><p class="fz-mini">${r.pedidos} pedidos · ${r.despachados} despachados</p>
      <div class="fz-efect">
        <div>
          <b class="${r.tasaEntrega >= r.metaEntrega ? "verde" : "ambar"}">${pct(r.tasaEntrega)}</b> <span>tasa de entrega</span>
          ${barra(r.tasaEntrega, 100, r.tasaEntrega >= r.metaEntrega ? "#16a34a" : "#f59e0b")}
          <p class="fz-mini">${r.estados.entregado} entregados de ${r.despachados} despachados · Meta: ${r.metaEntrega}% · ${r.tasaEntrega >= r.metaEntrega ? "¡Cumplida!" : `Faltan ${(r.metaEntrega - r.tasaEntrega).toFixed(1)} puntos`}</p>
        </div>
        <ul>${["entregado", "devolucion", "cancelado", "pendiente", "transito", "novedad"].map(k => `<li><i style="background:${COLOR[k]}"></i>${NOMBRE_GRUPO[k]}<b>${r.estados[k] || 0}</b><small>${pct(r.pedidos ? (r.estados[k] || 0) / r.pedidos * 100 : 0)}</small></li>`).join("")}</ul>
      </div>
    </section>

    <section class="fz-card">
      <h3>Análisis de novedades</h3><p class="fz-mini">${r.novedades.total} pedidos tuvieron novedad · según la columna "Fue solucionada la novedad"</p>
      <div class="fz-nov">
        <div><small>TOTAL</small><b class="morado">${r.novedades.total}</b></div>
        <div><small>SOLUCIONADAS</small><b class="verde">${r.novedades.solucionadas}</b><span>${pct(r.novedades.total ? r.novedades.solucionadas / r.novedades.total * 100 : 0)}</span></div>
        <div><small>NO SOLUCIONADAS</small><b class="rojo">${r.novedades.noSolucionadas}</b><span>${pct(r.novedades.total ? r.novedades.noSolucionadas / r.novedades.total * 100 : 0)}</span></div>
        <div><small>DÍAS RESOLUCIÓN</small><b>${r.novedades.diasResolucion.toFixed(1)}d</b><span>promedio</span></div>
        <div><small>RESULTADO FINAL</small><span class="verde">${r.novedades.resultado.entregadas} entregadas</span><span class="rojo">${r.novedades.resultado.devueltas} devueltas</span><span>${r.novedades.resultado.otras} en otro estado</span></div>
      </div>
    </section>

    <section class="fz-card">
      <h3>Efectividad de transportadoras</h3><p class="fz-mini">${r.transportadoras.length} transportadoras · <span class="fz-ley"><i style="background:${COLOR.entregado}"></i>Entregados <i style="background:${COLOR.transito}"></i>En tránsito <i style="background:${COLOR.novedad}"></i>Novedades <i style="background:${COLOR.devolucion}"></i>Devoluciones</span></p>
      ${r.transportadoras.map(t => `
        <div class="fz-transp">
          <span>${esc(t.nombre)}</span>
          <div class="fz-apilada" style="width:${Math.max(4, t.despachados / Math.max(1, r.despachados) * 100)}%">
            ${[["entregados", "entregado"], ["transito", "transito"], ["novedades", "novedad"], ["devoluciones", "devolucion"]].map(([k, c2]) => t[k] ? `<i style="flex:${t[k]};background:${COLOR[c2]}" title="${NOMBRE_GRUPO[c2]}: ${t[k]}"></i>` : "").join("")}
          </div>
          <small>${t.despachados} · entrega ${pct(t.tasa)}${t.despachados < 10 ? " ⚠ pocos datos" : ""}</small>
        </div>`).join("")}
    </section>

    ${tablaTranspMes(r)}
    ${tablaCiudades(r)}
    ${tablaProductos(r)}
    ${tablaSeguimiento(r)}
  `}
    <p class="fz-aviso">Estados según el último Excel que subiste. Para verlos al día, vuelve a descargar el reporte de Dropi y súbelo.</p>
  </div>`;
  iconos();
}

// ---------- ¿Dónde se te devuelven? Ciudades y transportadoras que te quitan plata ----------
function datosFugas(desde, hasta, pedidos) {
  const g = gastoRango(desde, hasta);
  const cpaPromedio = pedidos ? (g.meta + g.tiktok) / pedidos : 0;
  return { cpaPromedio, ...fugasDevolucion(st.lineas, { desde, hasta, grupos: grupos(), cpaPromedio }) };
}
function seccionFugas(desde, hasta, pedidos) {
  const f = datosFugas(desde, hasta, pedidos);
  const t = f.tienda;
  if (!t.cerrados) return "";
  const pierden = f.criticas.reduce((a, c) => a + Math.min(0, c.neta), 0);
  const excluir = f.criticas.filter(c => !c.cambio);
  const lugar = (c) => `${esc(nombrePropio(c.ciudad))}${c.departamento ? ` <small>${esc(nombrePropio(c.departamento))}</small>` : ""}`;
  // Departamentos: solo si el problema va más allá de las ciudades que ya salen en la lista
  const deps = f.departamentosCriticos.filter(d => d.cerrados - f.criticas.filter(c => c.departamento.toUpperCase() === d.departamento.toUpperCase()).reduce((a, c) => a + c.cerrados, 0) >= f.minimo);
  return `
  <section class="fz-card fz-fugas">
    <h3><i data-lucide="map-pin-off"></i> ¿Dónde se te devuelven?</h3>
    <p class="fz-mini">Pedidos ya cerrados (entregados + devueltos) del periodo. La plata de cada ciudad = ganancia de lo entregado − lo que Dropi te cobró por las devoluciones − la pauta de sus pedidos (CPA promedio ${$$(f.cpaPromedio)}${f.cpaPromedio ? "" : ": registra tu pauta en el Control Diario para que cuente"}).</p>
    <div class="fz-fugas-res">
      <div><small>DEVOLUCIONES</small><b class="${t.tasaDevolucion >= 30 ? "rojo" : ""}">${pct(t.tasaDevolucion)}</b><span>${t.devueltos} de ${t.cerrados} cerrados</span></div>
      <div><small>TE COSTARON</small><b class="rojo">${$$(t.costoDevoluciones)}</b><span>lo que Dropi te cobró</span></div>
      <div><small>CIUDADES QUE TE QUITAN PLATA</small><b class="${f.criticas.length ? "rojo" : "verde"}">${f.criticas.length}</b><span>${f.criticas.length ? `perdiste ${$$(-pierden)} ahí` : "ninguna con " + f.minimo + "+ cerrados"}</span></div>
    </div>
    ${f.cambios.length ? `
    <h4><i data-lucide="repeat"></i> Cambia de transportadora aquí</h4>
    <ul class="fz-fugas-cambios">${f.cambios.slice(0, 8).map(c => `
      <li><span>${lugar(c)}</span><span>Con <b>${esc(c.cambio.de)}</b> se entrega el ${pct(c.cambio.entregaDe, 0)}; con <b class="verde">${esc(c.cambio.a)}</b>, el ${pct(c.cambio.entregaA, 0)}.</span></li>`).join("")}</ul>
    <p class="fz-mini">En Dropi, al despachar a esas ciudades, elige la transportadora que mejor entrega allá.</p>` : ""}
    ${f.criticas.length ? `
    <h4><i data-lucide="ban"></i> Ciudades que te quitan plata</h4>
    <div class="fz-scroll"><table class="fz-tabla">
      <thead><tr><th>Ciudad</th><th class="n">Cerrados</th><th class="n">Devolución</th><th class="n">Te cobraron</th><th class="n">Plata neta</th><th>Qué hacer</th></tr></thead>
      <tbody>${f.criticas.slice(0, 20).map(c => `<tr>
        <td>${lugar(c)}</td><td class="n">${c.cerrados}</td><td class="n rojo">${pct(c.tasaDevolucion, 0)}</td><td class="n">${$$(c.costoDevoluciones)}</td>
        <td class="n ${c.neta < 0 ? "rojo" : ""}"><b>${$$s(c.neta)}</b></td>
        <td>${c.cambio ? `Cambia a <b>${esc(c.cambio.a)}</b>` : "Exclúyela en Meta"}</td></tr>`).join("")}</tbody>
    </table></div>
    ${excluir.length ? `<div class="fz-fugas-acc"><button class="fz-btn chico" onclick="fzCopiarExcluir()"><i data-lucide="copy"></i> Copiar ${excluir.length} ciudad${excluir.length === 1 ? "" : "es"} para excluir en Meta</button>
      <small class="fz-mini">En Meta: conjunto de anuncios → Ubicaciones → Excluir → pega la lista. Revísala cada mes: con más pedidos puede cambiar.</small></div>` : ""}
    ${deps.length ? `<p class="fz-mini">Departamentos completos que te quitan plata (no solo esas ciudades): ${deps.slice(0, 6).map(d => `<b>${esc(nombrePropio(d.departamento))}</b> (${pct(d.tasaDevolucion, 0)} de devolución, ${$$s(d.neta)})`).join(" · ")}.</p>` : ""}`
    : `<p class="fz-mini verde">Ninguna ciudad con ${f.minimo} o más pedidos cerrados te está quitando plata en este periodo. 👌</p>`}
    <p class="fz-mini">Solo cuentan ciudades con ${f.minimo} o más pedidos cerrados (con menos, puede ser mala suerte). Una ciudad entra aquí si te quita plata o devuelve más del ${pct(f.umbral, 0)} (tu promedio + 15 puntos).</p>
  </section>`;
}
// "VALLE DEL CAUCA" → "Valle del Cauca"
const nombrePropio = (t) => String(t).toLowerCase().replace(/(^|[\s-])(\S)/g, (m, a, b) => a + b.toUpperCase()).replace(/\s(Del|De|La|Las|Los|Y)\s/g, (m) => m.toLowerCase());
window.fzCopiarExcluir = async () => {
  const [desde, hasta] = periodo(st.log.periodo, st.log.desde, st.log.hasta);
  const r = logistica(st.lineas, { desde, hasta, grupos: grupos() });
  const lista = datosFugas(desde, hasta, r.pedidos).criticas.filter(c => !c.cambio)
    .map(c => [c.ciudad, c.departamento, PAIS_NOMBRE[st.pais]].filter(Boolean).map(nombrePropio).join(", ")).join("\n");
  try { await navigator.clipboard.writeText(lista); avisar("Lista copiada ✓ Pégala en las exclusiones de ubicación de Meta"); }
  catch { prompt("Copia la lista:", lista); }
};

function barraApilada(estados, total) {
  return `<div class="fz-apilada full">${["entregado", "devolucion", "cancelado", "pendiente", "transito", "novedad"].map(k => estados[k] ? `<i style="flex:${estados[k]};background:${COLOR[k]}"></i>` : "").join("")}</div><span>${total ? "repartidos en las seis tarjetas" : ""}</span>`;
}

// Mes a mes: tasa de entrega de cada transportadora (sobre lo que ya cerró)
function tablaTranspMes(r) {
  const { meses, filas } = r.transportadorasMes || {};
  if (!meses || meses.length < 2 || !filas?.length) return "";
  const ult = meses.slice(-6);
  const nombreMes = (m) => new Date(m + "-15T12:00:00").toLocaleDateString("es-CO", { month: "short", year: "2-digit" });
  return `<section class="fz-card">
    <h3><i data-lucide="calendar-range"></i> Transportadoras mes a mes</h3>
    <p class="fz-mini">Tasa de entrega de cada mes sobre los pedidos que ya cerraron (entregados ÷ entregados + devueltos). La flecha compara con el mes anterior.</p>
    <div class="fz-scroll"><table class="fz-tabla">
      <thead><tr><th>Transportadora</th>${ult.map(m => `<th class="n">${nombreMes(m)}</th>`).join("")}</tr></thead>
      <tbody>${filas.map(t => {
        const ms = t.meses.filter(x => ult.includes(x.mes));
        return `<tr><td><b>${esc(t.nombre)}</b></td>${ms.map((x, i) => {
          const ant = i > 0 ? ms[i - 1].tasa : null;
          const flecha = x.tasa !== null && ant !== null ? (x.tasa - ant >= 3 ? `<em class="verde">▲</em>` : ant - x.tasa >= 3 ? `<em class="rojo">▼</em>` : "") : "";
          return `<td class="n">${x.tasa === null ? `<span class="gris">${x.despachados ? `${x.despachados} rodando` : "—"}</span>` : `<b class="${x.tasa >= 70 ? "verde" : x.tasa >= 55 ? "ambar" : "rojo"}">${pct(x.tasa, 0)}</b> ${flecha}<small class="gris"> ${x.entregados + x.devueltos}${x.entregados + x.devueltos < 10 ? " ⚠" : ""}</small>`}</td>`;
        }).join("")}</tr>`;
      }).join("")}</tbody>
    </table></div>
    <p class="fz-mini">El número pequeño son los pedidos cerrados de ese mes; con ⚠ hay menos de 10 y el porcentaje todavía no es confiable.</p>
  </section>`;
}

function tablaCiudades(r) {
  const L = st.log;
  const tr = L.ciudadTransp && r.ciudadesPorTransportadora?.[L.ciudadTransp] ? L.ciudadTransp : "";
  let lista = [...(tr ? r.ciudadesPorTransportadora[tr] : r.ciudades)];
  const orden = { total: (a, b) => b.total - a.total, tasa: (a, b) => b.tasa - a.tasa, tasaAsc: (a, b) => a.tasa - b.tasa, devoluciones: (a, b) => b.devoluciones - a.devoluciones };
  lista.sort(orden[L.ciudadOrden] || orden.total);
  if (L.priorizar && L.ciudadOrden.startsWith("tasa")) lista.sort((a, b) => (b.despachados >= 10) - (a.despachados >= 10));
  const paginas = Math.max(1, Math.ceil(lista.length / L.ciudadesN));
  if (L.ciudadesPag > paginas) L.ciudadesPag = paginas;
  const ini = (L.ciudadesPag - 1) * L.ciudadesN;
  const th = (k, t) => `<th class="n clic ${L.ciudadOrden === k ? "activo" : ""}" onclick="fzCiudadOrden('${k}')">${t}</th>`;
  return `<section class="fz-card">
    <div class="fz-card-row"><div><h3>Ciudades por volumen</h3><p class="fz-mini">${lista.length} ciudades · tasa de entrega por ciudad${tr ? ` con <b>${esc(tr)}</b>` : ""}</p></div>
      <label class="fz-mini">Transportadora <select onchange="fzCiudadTransp(this.value)"><option value="">Todas</option>${r.transportadoras.map(t => `<option value="${esc(t.nombre)}" ${tr === t.nombre ? "selected" : ""}>${esc(t.nombre)}</option>`).join("")}</select></label></div>
    <div class="fz-scroll"><table class="fz-tabla">
      <thead><tr><th>#</th><th>Ciudad</th>${th("total", "Total")}<th class="n">Entregados</th><th class="n">Tránsito</th><th class="n">Novedades</th><th class="n">Cancelados</th>${th("devoluciones", "Devolución")}<th></th>${th(L.ciudadOrden === "tasa" ? "tasaAsc" : "tasa", "Tasa " + (L.ciudadOrden === "tasaAsc" ? "↑" : "↓"))}</tr></thead>
      <tbody>${lista.slice(ini, ini + L.ciudadesN).map((x, i) => `<tr>
        <td class="gris">${ini + i + 1}</td><td><b>${esc(x.nombre)}</b></td><td class="n">${x.total}</td>
        <td class="n">${x.entregados} <small>(${pct(x.despachados ? x.entregados / x.despachados * 100 : 0, 0)})</small></td><td class="n">${x.transito}</td><td class="n morado">${x.novedades}</td>
        <td class="n">${x.cancelados}</td><td class="n rojo">${x.devoluciones} <small>(${pct(x.despachados ? x.devoluciones / x.despachados * 100 : 0, 0)})</small></td>
        <td><div class="fz-apilada mini">${[["entregados", "entregado"], ["transito", "transito"], ["novedades", "novedad"], ["devoluciones", "devolucion"]].map(([k, c2]) => x[k] ? `<i style="flex:${x[k]};background:${COLOR[c2]}"></i>` : "").join("")}</div></td>
        <td class="n ${x.tasa >= 60 ? "verde" : "rojo"}">${pct(x.tasa)}</td></tr>`).join("")}</tbody>
    </table></div>
    <div class="fz-pie-tabla">
      <label class="fz-check"><input type="checkbox" ${L.priorizar ? "checked" : ""} onchange="fzCiudadPriorizar(this.checked)"> Priorizar ciudades con datos suficientes (≥ 10 pedidos) al ordenar por tasa</label>
      <span>Mostrar ${[5, 10, 25].map(n => `<button class="fz-chip ${L.ciudadesN === n ? "activo" : ""}" onclick="fzCiudadN(${n})">${n}</button>`).join("")}</span>
      <span><button class="fz-chip" ${L.ciudadesPag <= 1 ? "disabled" : ""} onclick="fzCiudadPag(-1)">Anterior</button> ${L.ciudadesPag} / ${paginas} <button class="fz-chip" ${L.ciudadesPag >= paginas ? "disabled" : ""} onclick="fzCiudadPag(1)">Siguiente</button></span>
    </div>
  </section>`;
}

function tablaProductos(r) {
  const b = st.log.prodBuscar.trim().toLowerCase();
  let lista = r.productos.filter(p => !b || p.nombre.toLowerCase().includes(b));
  // Ordenar tocando el encabezado: 1er toque de mayor a menor, 2º de menor a mayor, 3º como venía
  const o = st.log.prodOrden;
  if (o?.k) lista = lista.slice().sort((x, y) => (o.k === "nombre" ? String(x.nombre).localeCompare(y.nombre, "es") : (Number(x[o.k]) || 0) - (Number(y[o.k]) || 0)) * o.dir);
  const th = (k, tx, cls = "") => `<th class="${cls} fz-ord ${o?.k === k ? "on" : ""}" onclick="fzLogProdOrden('${k}')">${tx}${o?.k === k ? (o.dir > 0 ? " ▲" : " ▼") : ""}</th>`;
  return `<section class="fz-card">
    <h3>Análisis de productos</h3><p class="fz-mini">${r.productos.length} productos · entrega, tránsito, novedad y devolución sobre pedidos con guía · cancelado sobre el total · toca una columna para ordenar de mayor a menor o de menor a mayor${o?.k ? ` · <button class="fz-link" onclick="fzLogProdOrden('')">Quitar orden</button>` : ""}</p>
    <input class="fz-buscar" placeholder="Buscar producto..." value="${esc(st.log.prodBuscar)}" oninput="fzLogProdBuscar(this.value)" id="fzProdBuscar">
    <div class="fz-scroll"><table class="fz-tabla">
      <thead><tr>${th("nombre", "Producto")}${th("pedidos", "Pedidos", "n")}${th("entrega", "Entrega", "n verde")}${th("transito", "Tránsito", "n ambar")}${th("novedad", "Novedad", "n morado")}${th("cancelado", "Cancelado", "n")}${th("devolucion", "Devolución", "n rojo")}${th("gananciaBruta", "Ganancia bruta", "n")}</tr></thead>
      <tbody>${lista.map((p, i) => `<tr>
        <td><small class="gris">#${i + 1}</small> <b>${esc(p.nombre)}</b>
          <div class="fz-apilada mini">${[["entrega", "entregado"], ["transito", "transito"], ["novedad", "novedad"], ["devolucion", "devolucion"]].map(([k, c2]) => p[k] ? `<i style="flex:${p[k]};background:${COLOR[c2]}"></i>` : "").join("")}</div></td>
        <td class="n">${p.pedidos}</td><td class="n">${pct(p.entrega)}</td><td class="n">${pct(p.transito)}</td><td class="n">${pct(p.novedad)}</td><td class="n">${pct(p.cancelado)}</td><td class="n">${pct(p.devolucion)}</td>
        <td class="n ${p.gananciaBruta < 0 ? "rojo" : "verde"}"><b>${$$s(p.gananciaBruta)}</b></td></tr>`).join("")}</tbody>
    </table></div>
  </section>`;
}

// Pedidos que esperan en la oficina de la transportadora a que el cliente los reclame (Dropi lo dice en el estatus, la novedad o el último movimiento)
const sinTildesTxt = (v) => String(v ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const enOficina = (o) => [o.estatus, o.novedad, o.ultimoMovimiento].some(v => /oficina|reclam/.test(sinTildesTxt(v)));

function tablaSeguimiento(r) {
  const L = st.log;
  const filtros = {
    activos: (o) => o.grupo !== "pendiente",
    mov24: (o) => (o.horasSinMovimiento ?? 0) > 24,
    novedades: (o) => o.grupo === "novedad",
    pendientes: (o) => o.grupo === "pendiente",
    conNotas: (o) => (st.notas?.[o.ordenId] || []).length > 0,
    oficina: enOficina
  };
  // Sin tildes ni mayúsculas: "oficina" encuentra "EN OFICINA", "reclamar" encuentra "RECLAMAR EN OFICINA"
  const b = sinTildesTxt(L.buscar.trim());
  // Estatus de Dropi (como el filtro de Excel): con uno elegido se ven todos los pedidos con ese estatus
  const estatusLista = Object.entries(r.seguimiento.reduce((a, o) => { const k = o.estatus || "SIN ESTATUS"; a[k] = (a[k] || 0) + 1; return a; }, {})).sort((x, y) => y[1] - x[1]);
  if (L.estatus && !estatusLista.some(([k]) => k === L.estatus)) L.estatus = "";
  let lista = (L.estatus ? r.seguimiento.filter(o => (o.estatus || "SIN ESTATUS") === L.estatus) : r.seguimiento.filter(filtros[L.filtro] || filtros.activos))
    .filter(o => !b || [o.producto, o.guia, o.ciudad, o.ordenId, o.transportadora, o.estatus, o.novedad, o.ultimoMovimiento, ...(st.notas?.[o.ordenId] || []).map(n => n.texto)].some(v => sinTildesTxt(v).includes(b)));
  const paginas = Math.max(1, Math.ceil(lista.length / L.porPagina));
  if (L.pagina > paginas) L.pagina = paginas;
  const ini = (L.pagina - 1) * L.porPagina;
  const cuenta = (f) => r.seguimiento.filter(filtros[f]).length;

  return `<section class="fz-card" id="fzSeguimiento">
    <h3>Seguimiento de pedidos</h3><p class="fz-mini">${cuenta("activos")} activos de ${r.pedidos} pedidos</p>
    <div class="fz-chips">
      <input class="fz-buscar" placeholder="Buscar guía, producto, ciudad, orden, estatus o novedad (ej. oficina)..." value="${esc(L.buscar)}" oninput="fzLogBuscar(this.value)" id="fzLogBuscar">
      ${[["activos", "Activos"], ["mov24", "+24h sin mov."], ["novedades", "Solo novedades"], ["oficina", "En oficina"], ["pendientes", "Pendiente confirmación"], ["conNotas", "Con notas"]].map(([k, t]) => `<button class="fz-chip ${!L.estatus && L.filtro === k ? "activo" : ""}" onclick="fzLogFiltro('${k}', true)">${t} (${cuenta(k)})</button>`).join("")}
      <select class="fz-estatus-sel ${L.estatus ? "activo" : ""}" onchange="fzLogEstatus(this.value)" title="Ver solo los pedidos con un estatus de Dropi">
        <option value="">Estatus: todos</option>
        ${estatusLista.map(([k, n]) => `<option value="${esc(k)}" ${L.estatus === k ? "selected" : ""}>${esc(k)} (${n})</option>`).join("")}
      </select>
      <button class="fz-btn claro chico" onclick="fzExportarSeguimiento()"><i data-lucide="download"></i> Exportar</button>
    </div>
    <div class="fz-scroll"><table class="fz-tabla">
      <thead><tr><th>Fecha</th><th>Orden</th><th>Producto</th><th>Ciudad</th><th>Estatus</th><th>Guía</th><th>Notas</th><th>Transportadora</th><th>Últ. movimiento</th></tr></thead>
      <tbody>${lista.slice(ini, ini + L.porPagina).map(o => `<tr>
        <td>${fechaCorta(o.fecha)}</td><td class="gris">${esc(o.ordenId)}</td><td><b>${esc(o.producto)}</b></td><td>${esc(o.ciudad)}</td>
        <td><span class="fz-tag ${o.grupo}">${o.grupo === "novedad" ? "NOVEDAD" : esc(o.estatus)}</span>${o.novedad ? `<small class="morado">${esc(o.novedad)}</small>` : ""}</td>
        <td>${o.guia ? `<button class="fz-guia" title="Copiar guía" onclick="fzCopiar('${esc(o.guia)}')">${esc(o.guia)} <i data-lucide="copy"></i></button>` : "—"}</td>
        <td>${celdaNotas(o)}</td>
        <td>${esc(o.transportadora)}</td>
        <td>${fechaCorta(o.fechaUltMov)}${o.horasSinMovimiento > 24 ? ` <small class="ambar">${Math.floor(o.horasSinMovimiento / 24)}d sin mov.</small>` : ""}<small>${esc(o.ultimoMovimiento)}</small></td>
      </tr>`).join("") || `<tr><td colspan="9" class="fz-sin">Nada por aquí.</td></tr>`}</tbody>
    </table></div>
    <div class="fz-pie-tabla">
      <span>Mostrando ${lista.length ? ini + 1 : 0}–${Math.min(lista.length, ini + L.porPagina)} de ${lista.length}</span>
      <span>Por página ${[25, 50, 100].map(n => `<button class="fz-chip ${L.porPagina === n ? "activo" : ""}" onclick="fzLogPorPagina(${n})">${n}</button>`).join("")}</span>
      <span><button class="fz-chip" ${L.pagina <= 1 ? "disabled" : ""} onclick="fzLogPagina(-1)">Anterior</button> ${L.pagina} / ${paginas} <button class="fz-chip" ${L.pagina >= paginas ? "disabled" : ""} onclick="fzLogPagina(1)">Siguiente</button></span>
    </div>
  </section>`;
}

const reLog = (foco) => {
  const y = window.scrollY;
  renderLogistica($("view"));
  window.scrollTo(0, y);
  if (foco) { const el = $(foco); if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); } }
};
window.fzLogPeriodo = (p, d, h) => { st.log.periodo = p; if (d) st.log.desde = d; if (h) st.log.hasta = h; st.log.pagina = 1; reLog(); };
window.fzLogEstatus = (v) => { st.log.estatus = v; st.log.pagina = 1; reLog(); };
window.fzLogFiltro = (f, quieto) => {
  st.log.filtro = f; st.log.estatus = ""; st.log.pagina = 1; reLog();
  if (!quieto) $("fzSeguimiento")?.scrollIntoView({ behavior: "smooth", block: "start" });
};
window.fzLogBuscar = (v) => { st.log.buscar = v; st.log.pagina = 1; reLog("fzLogBuscar"); };
window.fzLogProdBuscar = (v) => { st.log.prodBuscar = v; reLog("fzProdBuscar"); };
window.fzLogProdOrden = (k) => {
  const o = st.log.prodOrden;
  st.log.prodOrden = !k ? null : o?.k !== k ? { k, dir: k === "nombre" ? 1 : -1 } : o.dir === (k === "nombre" ? 1 : -1) ? { k, dir: -o.dir } : null;
  reLog();
};
window.fzLogPagina = (d) => { st.log.pagina += d; reLog(); };
window.fzLogPorPagina = (n) => { st.log.porPagina = n; st.log.pagina = 1; reLog(); };
window.fzCiudadOrden = (k) => { st.log.ciudadOrden = k; st.log.ciudadesPag = 1; reLog(); };
window.fzCiudadPriorizar = (v) => { st.log.priorizar = v; reLog(); };
window.fzCiudadN = (n) => { st.log.ciudadesN = n; st.log.ciudadesPag = 1; reLog(); };
window.fzCiudadPag = (d) => { st.log.ciudadesPag += d; reLog(); };
window.fzCopiar = async (t) => { try { await navigator.clipboard.writeText(t); avisar("Guía copiada ✓"); } catch { avisar(t); } };
// ---------- Notas por pedido (seguimiento) ----------
const NOTAS_RAPIDAS = ["Llamé al cliente", "No contesta", "Confirmó que recibe", "Reprogramada la entrega", "Cambio de dirección", "Escribí por WhatsApp", "Pidió devolución", "Reclamo a la transportadora"];
const fechaNota = (iso) => new Date(iso).toLocaleString("es-CO", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
function celdaNotas(o) {
  const ns = st.notas?.[o.ordenId] || [];
  const id = esc(o.ordenId);
  if (!ns.length) return `<button class="fz-nota-add" onclick="fzNotas('${id}')" title="Agregar una nota a este pedido"><i data-lucide="plus"></i> Nota</button>`;
  const u = ns[ns.length - 1];
  return `<button class="fz-nota-celda" onclick="fzNotas('${id}')" title="Ver, editar o borrar las notas">
    <span>${esc(u.texto)}</span>
    <small>${fechaNota(u.editada || u.fecha)}${ns.length > 1 ? ` · ${ns.length} notas` : ""}</small>
  </button>`;
}
const notaEdit = { orden: "", editando: null };
function pedidoDe(ordenId) {
  const ls = st.lineas.filter(l => l.ordenId === ordenId);
  return ls.length ? { ordenId, producto: ls.map(l => l.producto).join(" + "), guia: ls[0].guia, ciudad: ls[0].ciudad, transportadora: ls[0].transportadora, estatus: ls[0].estatus } : { ordenId };
}
function pintarModalNotas() {
  const m = document.querySelector(".fz-modal-notas");
  if (!m) return;
  const o = pedidoDe(notaEdit.orden);
  const ns = st.notas?.[notaEdit.orden] || [];
  m.querySelector(".fz-modal-box").innerHTML = `
    <h3><i data-lucide="sticky-note"></i> Notas del pedido ${esc(o.ordenId)}</h3>
    <p class="fz-mini">${esc(o.producto || "")}${o.ciudad ? ` · ${esc(o.ciudad)}` : ""}${o.guia ? ` · Guía ${esc(o.guia)}` : ""}${o.transportadora ? ` · ${esc(o.transportadora)}` : ""}${o.estatus ? ` · ${esc(o.estatus)}` : ""}</p>
    <ul class="fz-notas">${ns.map(n => `
      <li>
        ${notaEdit.editando === n.id ? `
          <textarea id="fzNotaEdit" rows="3" maxlength="500">${esc(n.texto)}</textarea>
          <div class="fz-notas-acc"><button class="fz-btn chico" onclick="fzNotaGuardarEdit('${n.id}')">Guardar</button><button class="fz-btn claro chico" onclick="fzNotaEditar(null)">Cancelar</button></div>` : `
          <p>${esc(n.texto).replace(/\n/g, "<br>")}</p>
          <small>${fechaNota(n.fecha)}${n.editada ? ` · editada ${fechaNota(n.editada)}` : ""}</small>
          <div class="fz-notas-acc">
            <button class="fz-icono" title="Editar" onclick="fzNotaEditar('${n.id}')"><i data-lucide="pencil"></i></button>
            <button class="fz-icono peligro" title="Borrar" onclick="fzNotaBorrar('${n.id}')"><i data-lucide="trash-2"></i></button>
          </div>`}
      </li>`).join("") || `<li class="vacia">Todavía no hay notas en este pedido.</li>`}</ul>
    <label class="fz-mini">Nueva nota</label>
    <div class="fz-notas-rapidas">${NOTAS_RAPIDAS.map((t, i) => `<button class="fz-chip" onclick="fzNotaRapida(${i})">${esc(t)}</button>`).join("")}</div>
    <textarea id="fzNotaNueva" rows="3" maxlength="500" placeholder="Ej: llamé a las 3 pm, dice que mañana está en casa"></textarea>
    <div class="fz-modal-pie">
      <button class="fz-btn claro" onclick="fzCerrarNotas()">Cerrar</button>
      <button class="fz-btn" onclick="fzNotaAgregar()"><i data-lucide="plus"></i> Agregar nota</button>
    </div>`;
  iconos();
}
async function guardarNotas(ordenId, notas) {
  const r = await api("PUT", "/api/finanzas/notas", { pais: st.pais, ordenId, notas });
  st.notas = { ...(st.notas || {}) };
  if (r.notas?.length) st.notas[ordenId] = r.notas; else delete st.notas[ordenId];
  pintarModalNotas();
  if (st.pagina === "logistica") reLog();
}
window.fzNotas = (ordenId) => {
  notaEdit.orden = ordenId; notaEdit.editando = null;
  document.querySelector(".fz-modal-notas")?.remove();
  const modal = document.createElement("div");
  modal.className = "modal-overlay fz-modal fz-modal-notas";
  modal.innerHTML = `<div class="modal-box fz-modal-box chico"></div>`;
  modal.addEventListener("click", (e) => { if (e.target === modal) modal.remove(); });
  document.body.appendChild(modal);
  pintarModalNotas();
  setTimeout(() => $("fzNotaNueva")?.focus(), 50);
};
window.fzCerrarNotas = () => document.querySelector(".fz-modal-notas")?.remove();
window.fzNotaRapida = (i) => {
  const t = $("fzNotaNueva"); if (!t) return;
  t.value = (t.value.trim() ? t.value.trim() + ". " : "") + NOTAS_RAPIDAS[i];
  t.focus();
};
window.fzNotaAgregar = async () => {
  const texto = $("fzNotaNueva")?.value.trim();
  if (!texto) return avisar("Escribe la nota", "error");
  try {
    await guardarNotas(notaEdit.orden, [...(st.notas?.[notaEdit.orden] || []), { id: Math.random().toString(36).slice(2, 10), texto, fecha: new Date().toISOString() }]);
    avisar("Nota guardada ✓");
  } catch (err) { avisar(err.message, "error"); }
};
window.fzNotaEditar = (id) => { notaEdit.editando = id; pintarModalNotas(); setTimeout(() => $("fzNotaEdit")?.focus(), 30); };
window.fzNotaGuardarEdit = async (id) => {
  const texto = $("fzNotaEdit")?.value.trim();
  if (!texto) return avisar("La nota no puede quedar vacía. Si no la quieres, bórrala.", "error");
  notaEdit.editando = null;
  try {
    await guardarNotas(notaEdit.orden, (st.notas?.[notaEdit.orden] || []).map(n => n.id === id ? { ...n, texto, editada: new Date().toISOString() } : n));
    avisar("Nota editada ✓");
  } catch (err) { avisar(err.message, "error"); }
};
window.fzNotaBorrar = async (id) => {
  if (!confirm("¿Borrar esta nota?")) return;
  try {
    await guardarNotas(notaEdit.orden, (st.notas?.[notaEdit.orden] || []).filter(n => n.id !== id));
    avisar("Nota borrada");
  } catch (err) { avisar(err.message, "error"); }
};

window.fzExportarSeguimiento = () => {
  const [desde, hasta] = periodo(st.log.periodo, st.log.desde, st.log.hasta);
  const r = logistica(st.lineas, { desde, hasta, grupos: grupos(), ahora: new Date(st.config?.ultimaImportacion || Date.now()) });
  descargarCSV(`seguimiento-${st.pais}-${hoyISO()}.csv`, [
    ["Fecha", "Orden", "Producto", "Ciudad", "Estatus", "Novedad", "Guía", "Transportadora", "Último movimiento", "Fecha últ. mov.", "Horas sin movimiento", "Notas"],
    ...r.seguimiento.map(o => [o.fecha, o.ordenId, o.producto, o.ciudad, o.estatus, o.novedad, o.guia, o.transportadora, o.ultimoMovimiento, o.fechaUltMov, o.horasSinMovimiento === null ? "" : Math.round(o.horasSinMovimiento),
      (st.notas?.[o.ordenId] || []).map(n => `${fechaNota(n.fecha)}: ${n.texto}`).join(" | ")])
  ]);
};

// ---------- Rutas ----------
const PAGINAS = { "control-diario": renderControl, "reporte-financiero": renderReporte, logistica: renderLogistica };

for (const [ruta, render] of Object.entries(PAGINAS)) {
  registrarRuta(ruta, async (view) => {
    st.pagina = ruta;
    st.dia = null;   // cada vez que entras, arranca en ayer
    window.marcarMenuActivo?.(ruta);
    abrirMenuFinanzas(true);
    view.innerHTML = `<div class="fz-page"><p class="est-muted">Cargando...</p></div>`;
    try {
      await cargar(true);
      if (st.pagina === ruta) render(view);
    } catch (err) {
      view.innerHTML = `<div class="fz-page"><p class="est-error">${esc(err.message)}</p></div>`;
    }
  });
}

// Submenú "Finanzas" del menú lateral
function abrirMenuFinanzas(abrir) {
  const menu = $("finanzas-submenu"), flecha = $("finanzas-arrow");
  if (!menu) return;
  const abierto = abrir ?? !menu.classList.contains("open");
  menu.classList.toggle("open", abierto);
  flecha?.setAttribute("data-lucide", abierto ? "chevron-down" : "chevron-right");
  iconos();
}
window.toggleFinanzasMenu = function () {
  const sidebar = document.querySelector("aside");
  if (sidebar?.classList.contains("collapsed")) { window.toggleSidebar?.(); setTimeout(() => abrirMenuFinanzas(true), 50); return; }
  abrirMenuFinanzas();
};

// Para pruebas
window.__fz = st;
void claveProducto;

// Cerrar la lista de cuentas al hacer clic afuera
document.addEventListener("click", (e) => {
  if (st.meta.abierto && !e.target.closest?.(".fz-cta")) window.fzCuentasAbrir(false);
});

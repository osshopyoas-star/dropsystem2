// =============================================
// 🧪 Estudio de landing (Desarrollo por pasos)
// Ficha → Avatares → Estilo → Landing → Anuncios → Publicar (vista previa, Shopify y notas)
// Los prompts viven en el servidor (prompts-landing.js)
// =============================================
import { state } from "../state.js";
import { registrarRuta } from "./navegacion.js";
import { escapeHTML } from "../core/utils.js";
import { SECCIONES, FORMATOS, tiposDe, varianteDe, elegirVariante, formatoImagen, claveDe, ETAPAS_AIDA, etapaDe } from "../core/plantilla.js";
import { ESTRUCTURAS_AD, FORMATOS_AD, ENFOQUES_COPY, MAX_ADS, largoTiktok, corchetes, RECETAS_AD, TAGS_AD, FECHAS_AD, mezclarAds, conPrecioAsignado, maxConPrecio, precioObligatorio, precioPosible, resenasConTexto } from "../core/anuncios.js";
import { dibujar } from "./plantilla.js";
import { construirLanding, numerarCapas } from "../core/landing-html.js";
import { VERSION_SECCION } from "../core/seccion-shopify.js";
import { limpiarFuentes } from "../core/fuentes.js";
import { cifraPrueba } from "../core/finanzas.js";
import { TIPOS_OFERTA, ofertaDe, paquetesDeTexto } from "../core/oferta.js";
import { avisosVariantes } from "../core/variantes.js";

const PASOS = [
  { n: 1, titulo: "Ficha", icono: "clipboard-list" },
  { n: 2, titulo: "Avatares", icono: "users" },
  { n: 3, titulo: "Estilo", icono: "palette" },
  { n: 4, titulo: "Landing", icono: "images" },
  { n: 5, titulo: "Anuncios", icono: "megaphone" },
  { n: 6, titulo: "Publicar", icono: "rocket" }
];

// Tipos de sección que se pueden usar en el formato del proyecto abierto
const formatoDe = (p) => (p?.formato === "normal" ? "normal" : "ban");
const claveProyecto = (p = proyecto) => claveDe(formatoDe(p), p?.tipo);
const tiposSeccion = () => Object.fromEntries(tiposDe(claveProyecto()).map(k => [k, SECCIONES[k].titulo]));
let cachePlantilla = null;   // Mi plantilla (para las secciones que agregas a mano)

const PAIS_NOMBRE = { CO: "Colombia", EC: "Ecuador" };

let proyecto = null;   // proyecto abierto
let imagenes = [];     // imágenes de Gemini subidas a las secciones (solo datos; la imagen se ve en /api/imagenes/:id)
let tiendasShopify = null;   // tiendas conectadas (se cargan al abrir el paso Publicar)
let tiendaElegida = null;
const temaTiendas = {};      // tiendaId → { plantillas, seccion, tema, sinPermiso, elegida } (o "cargando")
let estadoPub = (() => { try { return localStorage.getItem("est_estado_pub") === "borrador" ? "borrador" : "activo"; } catch { return "activo"; } })();
let destinoPub = (() => { try { return localStorage.getItem("est_destino_pub") || "tema"; } catch { return "tema"; } })();
let plantillaPub = null;     // sufijo elegido ("" = predeterminada)
let capaSel = null;          // GIF/botón que se mueve al tocar la vista previa
let gastoIA = null;          // { usd, limite, queda, imagenes, precioImagen, precioReferencia }
const generandoIA = new Set();
let tab = 1;           // paso que se está viendo
let av = null;         // avatar con el que se está trabajando (A o B)
let generandoTodo = false;
let generandoImgs = null;          // { hechas, total } mientras corre "Generar todas las imágenes"
const fallidasIA = new Map();      // idSeccion → error de la última vez que se intentó generar
let cacheProductos = [];
let cacheProyectos = [];

const ORIGEN = { dropi: "Dropi", importacion: "Importación", laboratorio: "Laboratorio" };
const ESTADO = { idea: "Idea", validando: "Validando", desarrollo: "Desarrollo", lanzado: "Lanzado" };

function proyectoDe(productoId) {
  return cacheProyectos.find(p => String(p.productoId) === String(productoId));
}

function fuenteTexto(prod) {
  if (!prod) return "";
  if (prod.origen === "dropi") return prod.dropiId ? `Dropi ID ${prod.dropiId}` : "Dropi (sin ID)";
  return ORIGEN[prod.origen] || "";
}

const $ = (id) => document.getElementById(id);
const esc = (v) => escapeHTML(v ?? "");
const iconos = () => { if (window.lucide) lucide.createIcons(); };

// ---------- API ----------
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

// ---------- Trabajo de cada avatar ("rama") ----------
const RAMA_VACIA = { paso: 3, estilosPropuestos: [], estilo: null, bloqueEstilo: "", secciones: [], guiones: [], notas: null, vendio: false };

function R() {
  return { ...RAMA_VACIA, ...((proyecto?.ramas || {})[av] || {}) };
}

function ponerRama(rama) {
  proyecto.ramas = { ...(proyecto.ramas || {}), [av]: rama };
  proyecto.pasosRamas = { ...(proyecto.pasosRamas || {}), [av]: rama.paso };
}

const urlRama = (sub = "") => `/api/proyectos/${proyecto._id}/rama/${av}${sub ? "/" + sub : ""}`;

async function guardarRama(cambios) {
  if (!proyecto || !av) return;
  try {
    const { rama } = await api("PUT", urlRama(), cambios);
    ponerRama(rama);
    avisar("Guardado", "ok");
  } catch (err) {
    avisar(err.message, "error");
  }
}

const avatarActual = () => (proyecto?.avatares || []).find(a => a.id === av) || null;
const resumenAvatar = (a) => String(a?.quien || "").split(/[,.]/)[0].slice(0, 40);

// Paso más avanzado de un proyecto (para la lista)
function pasoTexto(p) {
  const pr = p.pasosRamas || {};
  const ids = Object.keys(pr);
  if (!ids.length) return `Paso ${Math.min(p.paso || 1, 2)}/6`;
  return ids.sort().map(k => `${k}: paso ${pr[k]}/6`).join(" · ");
}
const pasoMax = (p) => Math.max(p.paso || 1, ...Object.values(p.pasosRamas || {}));

async function guardar(cambios) {
  if (!proyecto) return;
  try {
    proyecto = await api("PUT", `/api/proyectos/${proyecto._id}`, cambios);
    avisar("Guardado", "ok");
  } catch (err) {
    avisar(err.message, "error");
  }
}

function avisar(texto, tipo = "ok") {
  let el = $("estToast");
  if (!el) {
    el = document.createElement("div");
    el.id = "estToast";
    el.className = "est-toast";
    document.body.appendChild(el);
  }
  el.textContent = texto;
  el.className = `est-toast show ${tipo}`;
  clearTimeout(el._t);
  el._t = setTimeout(() => el.classList.remove("show"), tipo === "error" ? 4000 : 1400);
}

async function conCarga(boton, textoCargando, fn) {
  const b = typeof boton === "string" ? $(boton) : boton;
  const original = b?.innerHTML;
  if (b) { b.disabled = true; b.innerHTML = `<span class="est-spin"></span> ${textoCargando}`; }
  try { return await fn(); }
  catch (err) { avisar(err.message, "error"); }
  finally { if (b && document.body.contains(b)) { b.disabled = false; b.innerHTML = original; iconos(); } }
}

async function copiar(texto) {
  try {
    await navigator.clipboard.writeText(texto);
  } catch {
    const t = document.createElement("textarea");
    t.value = texto; document.body.appendChild(t); t.select();
    document.execCommand("copy"); t.remove();
  }
  avisar("Copiado ✓", "ok");
}

// Comprime una foto a máximo 1280 px en JPG
function comprimirFoto(file) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const max = 1280;
      const escala = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * escala);
      c.height = Math.round(img.height * escala);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL("image/jpeg", 0.85));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("No se pudo leer la imagen")); };
    img.src = url;
  });
}

function formatoPrecio(valor, pais) {
  const n = Number(valor);
  if (!Number.isFinite(n) || n <= 0) return "";
  return pais === "EC" ? "$" + n.toFixed(2).replace(".", ",") : "$" + Math.round(n).toLocaleString("es-CO").replace(/,/g, ".");
}

function fecha(iso) {
  if (!iso) return "";
  return new Date(iso).toLocaleDateString("es-CO", { day: "numeric", month: "short" });
}

// =============================================
// LISTA DE PROYECTOS
// =============================================
async function renderLista(view) {
  proyecto = null;
  view.innerHTML = `
    <div class="est-page">
      <header class="est-head">
        <div>
          <div class="est-badge"><i data-lucide="brain"></i> Desarrollo</div>
          <h1>Estudio de landing</h1>
          <p>Un proyecto por producto: ficha, avatares, estilo, prompts para Gemini y notas antes de publicar.</p>
        </div>
        <button class="est-btn claro" onclick="goTo('plantilla')"><i data-lucide="layout-template"></i> Mi plantilla</button>
      </header>

      <section class="est-card">
        <h3>Nuevo proyecto</h3>
        <div class="est-new">
          <select id="estNuevoPais" onchange="estFiltrarProductos()">
            <option value="CO">Colombia (COP)</option>
            <option value="EC">Ecuador (USD)</option>
          </select>
          <select id="estNuevoProducto" onchange="estInfoProducto()">
            <option value="">Cargando productos...</option>
          </select>
          <input id="estNuevoNombre" placeholder="…o escribe el nombre del producto">
          <select id="estNuevoTipo" title="Tipo de producto">
            <option value="producto">Producto</option>
            <option value="moda">Moda (ropa, calzado, accesorios)</option>
          </select>
          <select id="estNuevoFormato" title="Formato de la landing">
            <option value="ban">Ban page (todo en imágenes)</option>
            <option value="normal">Landing normal (Shopify + imágenes)</option>
          </select>
          <button id="estBtnCrear" class="est-btn primary" onclick="estCrearProyecto()">
            <i data-lucide="plus"></i> Crear
          </button>
        </div>
        <div id="estInfoProd" class="est-info-prod"></div>
      </section>

      <section>
        <h3 class="est-section-title">Tus proyectos</h3>
        <div id="estLista" class="est-grid"><p class="est-muted">Cargando...</p></div>
      </section>
    </div>
  `;
  iconos();

  try {
    const [productos, proyectos] = await Promise.all([
      api("GET", "/api/productos"),
      api("GET", "/api/proyectos")
    ]);

    cacheProductos = productos;
    cacheProyectos = proyectos;
    try {
      const ultimoPais = localStorage.getItem("est_pais");
      if (ultimoPais && $("estNuevoPais")) $("estNuevoPais").value = ultimoPais;
      const ultimoFormato = localStorage.getItem("est_formato");
      if (ultimoFormato && $("estNuevoFormato")) $("estNuevoFormato").value = ultimoFormato;
    } catch {}
    estFiltrarProductos();

    const lista = $("estLista");
    if (!lista) return;
    if (!proyectos.length) {
      lista.innerHTML = `<p class="est-muted">Aún no tienes proyectos. Crea el primero arriba.</p>`;
      return;
    }
    lista.innerHTML = proyectos.map(p => `
      <article class="est-proj" onclick="estAbrirProyecto('${esc(p._id)}')">
        <div class="est-proj-top">
          <span class="est-chip">${esc(p.pais)}</span>
          <span class="est-chip">${esc(FORMATOS[formatoDe(p)].corto)}</span>
          ${p.tipo === "moda" ? `<span class="est-chip">Moda</span>` : ""}
          ${p.vendio ? `<span class="est-chip ok">Vendió ✓</span>` : ""}
        </div>
        <strong>${esc(p.nombre)}</strong>
        <span class="est-muted">${pasoTexto(p)} · ${fecha(p.actualizado)}</span>
        <div class="est-progress"><span style="width:${(pasoMax(p) / 6) * 100}%"></span></div>
      </article>
    `).join("");
  } catch (err) {
    const lista = $("estLista");
    if (lista) lista.innerHTML = `<p class="est-error">${esc(err.message)}</p>`;
  }
}

// Lista de productos del país elegido: primero los que aún no tienen proyecto
window.estFiltrarProductos = () => {
  const pais = $("estNuevoPais")?.value || "CO";
  try { localStorage.setItem("est_pais", pais); } catch {}
  const sel = $("estNuevoProducto");
  if (!sel) return;

  const porNombre = (a, b) => String(a.nombre || "").localeCompare(String(b.nombre || ""), "es", { sensitivity: "base" });
  const delPais = cacheProductos.filter(p => (p.pais || "CO") === pais).sort(porNombre);
  const sinProyecto = delPais.filter(p => !proyectoDe(p._id));
  const conProyecto = delPais.filter(p => proyectoDe(p._id));

  const opcion = (p) => {
    const pr = proyectoDe(p._id);
    const fuente = fuenteTexto(p);
    const extra = pr ? ` — ${pasoTexto(pr)}` : "";
    return `<option value="${esc(p._id)}">${esc(p.nombre)}${fuente ? ` · ${esc(fuente)}` : ""}${extra}</option>`;
  };

  // Grupos en el orden en que normalmente trabajas
  const GRUPOS = [
    ["idea", "💡 Idea"],
    ["validando", "🔍 Validando"],
    ["desarrollo", "🛠️ En desarrollo (sin proyecto)"],
    ["lanzado", "🚀 Lanzados"]
  ];
  const estadoDe = (p) => ESTADO[p.estado] ? p.estado : "idea";

  let html = `<option value="">${delPais.length ? `Elegir producto de ${PAIS_NOMBRE[pais]} (${sinProyecto.length} sin proyecto)` : `No hay productos de ${PAIS_NOMBRE[pais]} en la Base`}</option>`;
  for (const [estado, titulo] of GRUPOS) {
    const items = sinProyecto.filter(p => estadoDe(p) === estado);
    if (items.length) html += `<optgroup label="${titulo} (${items.length})">${items.map(opcion).join("")}</optgroup>`;
  }
  if (conProyecto.length) {
    html += `<optgroup label="✓ Ya tienen proyecto (${conProyecto.length}) — se abre el existente">${conProyecto.map(opcion).join("")}</optgroup>`;
  }
  sel.innerHTML = html;
  estInfoProducto();
};

window.estInfoProducto = () => {
  const id = $("estNuevoProducto")?.value;
  const info = $("estInfoProd");
  const boton = $("estBtnCrear");
  const prod = cacheProductos.find(p => p._id === id);
  const pr = prod && proyectoDe(prod._id);
  if (boton) boton.innerHTML = pr ? `<i data-lucide="folder-open"></i> Abrir` : `<i data-lucide="plus"></i> Crear`;
  if (info) {
    info.innerHTML = prod ? `
      ${fuenteTexto(prod) ? `<span class="est-chip">${esc(fuenteTexto(prod))}</span>` : ""}
      <span class="est-chip">${ESTADO[prod.estado] || "Idea"}</span>
      ${pr ? `<span class="est-chip ok">Ya tiene proyecto · ${pasoTexto(pr)} — se abrirá ese</span>` : `<span class="est-muted">Al crear el proyecto, el producto pasa a "Desarrollo" en tu Base.</span>`}
    ` : "";
  }
  iconos();
};

window.estCrearProyecto = () => conCarga("estBtnCrear", "Creando...", async () => {
  const productoId = $("estNuevoProducto")?.value || null;
  const nombre = $("estNuevoNombre")?.value.trim() || "";
  const pais = $("estNuevoPais")?.value || "CO";
  const formato = $("estNuevoFormato")?.value === "normal" ? "normal" : "ban";
  const tipo = $("estNuevoTipo")?.value === "moda" ? "moda" : "producto";
  try { localStorage.setItem("est_formato", formato); } catch {}
  if (!productoId && !nombre) throw new Error("Elige un producto o escribe el nombre");
  const p = await api("POST", "/api/proyectos", productoId ? { productoId, pais, formato, tipo } : { nombre, pais, formato, tipo });
  if (p.existente) avisar("Ese producto ya tenía proyecto: lo abrimos", "ok");
  await abrir(p._id, p.existente ? null : 1);
});

window.estAbrirProyecto = (id) => abrir(id);
window.estAbrirProyectoEn = (id, paso) => abrir(id, paso);

window.estVolverLista = () => renderLista($("view"));

async function abrir(id, pasoInicial = null) {
  importado = null;
  plantillaPub = null;
  try {
    const [p, pl, imgs] = await Promise.all([
      api("GET", `/api/proyectos/${id}`),
      api("GET", "/api/plantilla").catch(() => null),
      api("GET", `/api/proyectos/${id}/imagenes`).catch(() => [])
    ]);
    proyecto = p;
    imagenes = Array.isArray(imgs) ? imgs : [];
    cachePlantilla = pl;
    const ids = (proyecto.avatares || []).map(a => a.id);
    let guardado = null;
    try { guardado = localStorage.getItem(`est_av_${id}`); localStorage.setItem("est_ultimo", id); } catch {}
    av = ids.includes(guardado) ? guardado : (ids.find(k => proyecto.ramas?.[k]) || null);
    const pasoRama = av ? (R().paso || 3) : 0;
    tab = pasoInicial || (av ? Math.min(Math.max(pasoRama, 3), PASOS.length) : Math.min(proyecto.paso || 1, 2));
    renderProyecto();
  } catch (err) {
    avisar(err.message, "error");
  }
}

// =============================================
// PROYECTO
// =============================================
function renderProyecto() {
  const view = $("view");
  if (!view || !window.enPantalla("desarrollo")) return;
  const p = proyecto;
  view.innerHTML = `
    <div class="est-page">
      <header class="est-head">
        <div>
          <button class="est-link" onclick="estVolverLista()"><i data-lucide="arrow-left"></i> Proyectos</button>
          <h1>${esc(p.nombre)}</h1>
          ${fuenteTexto(p) ? `<span class="est-chip est-chip-claro">${esc(fuenteTexto(p))}</span>` : ""}
          <div class="est-head-meta">
            <select onchange="estCambiarPais(this.value)">
              <option value="CO" ${p.pais === "CO" ? "selected" : ""}>Colombia (COP)</option>
              <option value="EC" ${p.pais === "EC" ? "selected" : ""}>Ecuador (USD)</option>
            </select>
            <select onchange="estCambiarAvatares(this.value)">
              <option value="2" ${p.numAvatares !== 1 ? "selected" : ""}>Testeo con 2 avatares (2 landings)</option>
              <option value="1" ${p.numAvatares === 1 ? "selected" : ""}>1 avatar (1 landing)</option>
            </select>
            <select onchange="estCambiarFormato(this.value)" title="Formato de la landing">
              <option value="ban" ${formatoDe(p) === "ban" ? "selected" : ""}>Ban page (todo en imágenes)</option>
              <option value="normal" ${formatoDe(p) === "normal" ? "selected" : ""}>Landing normal (Shopify + imágenes)</option>
            </select>
            <select onchange="estCambiarTipo(this.value)" title="Tipo de producto">
              <option value="producto" ${p.tipo !== "moda" ? "selected" : ""}>Producto</option>
              <option value="moda" ${p.tipo === "moda" ? "selected" : ""}>Moda (ropa, calzado)</option>
            </select>
            <button class="est-btn claro chico" onclick="goTo('plantilla')"><i data-lucide="layout-template"></i> Mi plantilla</button>
          </div>
        </div>
        <button class="est-btn ghost danger" onclick="estEliminarProyecto()"><i data-lucide="trash-2"></i> Eliminar</button>
      </header>

      <nav class="est-steps">
        ${PASOS.map(s => `
          <button class="est-step ${tab === s.n ? "active" : ""} ${(s.n <= 2 ? (p.paso || 1) >= s.n : av && R().paso >= s.n) ? "done" : ""}" onclick="estIrPaso(${s.n})">
            <span class="est-step-n">${s.n}</span>
            <span>${s.titulo}</span>
          </button>
        `).join("")}
      </nav>

      ${(p.avatares || []).length ? `
        <div class="est-avbar">
          <span class="est-avbar-label">Trabajando con:</span>
          ${p.avatares.map(a => `
            <button class="est-avbtn ${av === a.id ? "active" : ""}" onclick="estElegirAvatar('${esc(a.id)}')">
              <b>${esc(a.id)}</b>
              <span>${esc(resumenAvatar(a))}</span>
              <small>${p.ramas?.[a.id] ? `paso ${p.ramas[a.id].paso || 3}/6` : "sin empezar"}</small>
            </button>
          `).join("")}
          <span class="est-muted">Ficha y avatares son compartidos. Estilo, landing, guiones y notas se guardan aparte para cada avatar.</span>
        </div>
      ` : ""}

      <section id="estContenido"></section>
    </div>
  `;
  renderPaso();
}

function renderPaso() {
  const cont = $("estContenido");
  if (!cont) return;
  const render = { 1: pasoFicha, 2: pasoAvatares, 3: pasoEstilo, 4: pasoLanding, 5: pasoAnuncios, 6: pasoPublicar }[tab];
  if (tab >= 3 && !avatarActual()) {
    cont.innerHTML = `<div class="est-card"><div class="est-alert warn">${(proyecto.avatares || []).length
      ? "Elige con qué avatar vas a trabajar (arriba, en \"Trabajando con\")."
      : "Primero genera los avatares en el paso 2."}</div>${(proyecto.avatares || []).length ? "" : siguiente(2, "Ir a avatares")}</div>`;
    iconos();
    return;
  }
  cont.innerHTML = render();
  iconos();
}

window.estIrPaso = (n) => {
  tab = n;
  document.querySelectorAll(".est-step").forEach((b, i) => b.classList.toggle("active", i + 1 === n));
  renderPaso();
  $("estContenido")?.scrollIntoView({ behavior: "smooth", block: "start" });
};

window.estElegirAvatar = (id) => {
  av = id;
  try { localStorage.setItem(`est_av_${proyecto._id}`, id); } catch {}
  if (tab < 3) tab = Math.min(Math.max(R().paso || 3, 3), PASOS.length);
  renderProyecto();
  avisar(`Trabajando con el avatar ${id}`, "ok");
};

window.estCambiarPais = async (pais) => { await guardar({ pais }); renderPaso(); };
window.estCambiarFormato = async (formato) => {
  const conSecciones = Object.values(proyecto.ramas || {}).some(r => (r?.secciones || []).length);
  if (conSecciones && !confirm(`Pasar a ${FORMATOS[formato].nombre}: las secciones que ya armaste eran para el otro formato. Después vuelve a proponer secciones en el paso Landing. ¿Seguir?`)) {
    renderProyecto(); return;
  }
  await guardar({ formato });
  renderProyecto();
};

window.estCambiarTipo = async (tipo) => {
  const conSecciones = Object.values(proyecto.ramas || {}).some(r => (r?.secciones || []).length);
  if (conSecciones && !confirm("Cambiar el tipo de producto cambia las secciones disponibles. Después vuelve a proponer secciones en el paso Landing. ¿Seguir?")) {
    renderProyecto(); return;
  }
  await guardar({ tipo });
  renderProyecto();
};

window.estCambiarAvatares = async (n) => {
  if (proyecto.avatares?.length && !confirm("Cambiar la cantidad de avatares: tendrás que regenerar los avatares. ¿Seguir?")) {
    renderProyecto(); return;
  }
  await guardar({ numAvatares: Number(n) });
  renderProyecto();
};

window.estEliminarProyecto = async () => {
  if (!confirm(`¿Eliminar el proyecto "${proyecto.nombre}"? No se puede deshacer.`)) return;
  try {
    await api("DELETE", `/api/proyectos/${proyecto._id}`);
    renderLista($("view"));
  } catch (err) { avisar(err.message, "error"); }
};

const siguiente = (n, texto) => `
  <div class="est-next">
    <button class="est-btn primary" onclick="estIrPaso(${n})">${texto} <i data-lucide="arrow-right"></i></button>
  </div>`;

// =============================================
// PASO 1: FICHA
// =============================================
function pasoFicha() {
  const p = proyecto;
  const f = p.ficha || {};
  const pr = f.promesas || {};
  const r = p.revision || {};
  const tieneRevision = !!r.descripcionFisica;
  const fotos = p.fotos || [];
  const descuento = f.precioAntes > f.precio && f.precio > 0 ? Math.round((f.precioAntes - f.precio) / f.precioAntes * 100) : null;

  return `
  ${tarjetaImportar()}
  <div class="est-cols">
    <div class="est-card">
      <h3>Fotos reales del producto</h3>
      <p class="est-muted">Máximo 6. Toca la etiqueta de cada foto para marcarla: <b>Producto solo</b> (se manda primero a la IA), <b>Puesto en persona</b> (se manda, pero la IA solo copia el producto, no la pose ni la ropa) o <b>Referencia</b> (flyers con precios o textos: solo se usan si no hay otras).</p>
      <div class="est-fotos">
        ${fotos.map((src, i) => {
          const usoF = (f.usoFotos || [])[i] || (r.fotos || []).find(x => x.n === i + 1)?.tipo || "producto";
          const ref = usoF === "referencia";
          const aviso = (r.fotos || []).find(x => x.n === i + 1 && x.problema);
          return `
          <div class="est-foto ${ref ? "ref" : ""}">
            <img src="${src}" alt="Foto ${i + 1}">
            <button onclick="estQuitarFoto(${i})" title="Quitar">✕</button>
            <button class="recortar" onclick="estRecortarFoto(${i})" title="Recortar (deja solo el producto)">✂</button>
            ${aviso ? `<span class="est-foto-aviso" title="${esc(aviso.problema)}">⚠</span>` : ""}
            <button class="uso ${usoF === "persona" ? "persona" : ""}" onclick="estUsoFoto(${i})" title="Toca para cambiar">${ref ? "Referencia" : usoF === "persona" ? "Puesto en persona" : "Producto solo"}</button>
          </div>`;
        }).join("")}
        ${fotos.length < 6 ? `
          <label class="est-foto add">
            <input type="file" accept="image/png,image/jpeg,image/webp" multiple onchange="estSubirFotos(this)" hidden>
            <i data-lucide="image-plus"></i><span>Subir</span>
          </label>` : ""}
      </div>

      <h3 class="mt">Datos del producto</h3>
      <div class="est-form">
        <label>Descripción del proveedor</label>
        <textarea id="fDescripcion" rows="5" placeholder="Pega aquí la descripción del proveedor">${esc(f.descripcion)}</textarea>

        <div class="est-row">
          <div><label>Precio (${p.pais === "EC" ? "USD" : "COP"})</label><input id="fPrecio" type="number" step="any" min="0" value="${esc(f.precio)}" oninput="estVerDescuento()"></div>
          <div><label>Precio "antes"</label><input id="fPrecioAntes" type="number" step="any" min="0" value="${esc(f.precioAntes)}" oninput="estVerDescuento()"></div>
        </div>
        <button class="est-btn est-calc-btn" onclick="estAbrirCalculadora()"><i data-lucide="calculator"></i> ${f.costeoId ? "Ver costeo en la calculadora" : "Calcular precio y paquetes en la calculadora"}</button>
        <label>¿Dónde va el precio en la landing?</label>
        <select id="fPrecioEn" class="est-input">
          ${[["portada", "En la portada, paquetes y oferta de cierre (como siempre)"], ["releasit", "No en la portada: va en el formulario de Releasit, paquetes y cierre"], ["solo_releasit", "Solo en el formulario de Releasit: ninguna imagen lleva precio"]]
            .map(([k, t]) => `<option value="${k}" ${(f.precioEn || "portada") === k ? "selected" : ""}>${t}</option>`).join("")}
        </select>
        <p id="fDescuento" class="est-hint">${descuento ? `Se verá: ${formatoPrecio(f.precio, p.pais)} antes ${formatoPrecio(f.precioAntes, p.pais)} · ${descuento}% de descuento` : "Escribe el precio y el 'antes' para calcular el descuento."}</p>

        <label>¿Para quién es? <small class="est-hint">(quién lo USA; los avatares son quienes lo COMPRAN)</small></label>
        <select id="fParaQuien" class="est-input">
          ${[["adultos", "Adultos"], ["bebes", "Bebés (0 a 2 años)"], ["ninos", "Niños (3 a 12 años)"], ["adolescentes", "Adolescentes (13 a 17 años)"], ["familia", "Toda la familia"], ["mascotas", "Mascotas"], ["hogar", "Hogar, carro u objetos (sin persona)"]]
            .map(([k, t]) => `<option value="${k}" ${(f.paraQuien || "adultos") === k ? "selected" : ""}>${t}</option>`).join("")}
        </select>
        <label>Medidas reales</label>
        <input id="fMedidas" value="${esc(f.medidas)}" placeholder="Ej: 18 x 11 cm, 1.92 m de alto, 40 cm">
        <label>Lo que NO tiene (para que la IA no lo invente)</label>
        <input id="fNoTiene" value="${esc(f.noTiene)}" placeholder="Ej: no tiene cámara, no trae caja de marca">
        <div id="fVariantesCaja">${cajaVariantes()}</div>
        <div id="fOferta">${cajaOferta()}</div>
      </div>
    </div>

    <div class="est-card">
      <h3>Lo que SÍ es verdad</h3>
      <p class="est-muted">Solo esto aparecerá en las imágenes.</p>
      <div class="est-checks">
        <label><input type="checkbox" id="fEnvioGratis" ${pr.envioGratis ? "checked" : ""}> Envío gratis</label>
        <label><input type="checkbox" id="fOriginal" ${pr.original ? "checked" : ""}> Es original / licenciado</label>
      </div>
      <div class="est-form">
        <label>Garantía</label>
        <input id="fGarantia" value="${esc(pr.garantia)}" placeholder="Vacío = no hay garantía. Ej: 30 días">
        <label>Tiempo de entrega</label>
        <input id="fEntrega" value="${esc(pr.entrega)}" placeholder="Ej: 3 a 5 días hábiles">
        <label>Urgencia (venta por impulso: va en la portada, los paquetes y la oferta de cierre)</label>
        <select id="fUrgencia">
          ${[["", "Sin urgencia"], ["ultimas", "«Últimas unidades con este precio»"], ["precio_normal", "«😱 Después vuelve a precio normal»"], ["ambas", "Las dos"]].map(([v, t]) => `<option value="${v}" ${(pr.urgencia || "") === v ? "selected" : ""}>${t}</option>`).join("")}
        </select>
        <label>Transportadoras con las que envías</label>
        <input id="fTransportadoras" value="${esc(pr.transportadoras)}" placeholder="Ej: Servientrega, Interrapidísimo, Envía">
        <label>Estilo que prefieres (opcional)</label>
        <input id="fEstiloPref" value="${esc(f.estiloPreferido)}" placeholder="Ej: estilo gym, algo femenino y elegante...">
        <label>Notas para la IA (opcional)</label>
        <textarea id="fNotas" rows="3" placeholder="Cualquier cosa importante del producto o del cliente">${esc(f.notas)}</textarea>
        <span class="est-hint">Son contexto para escribir los prompts: las referencias, códigos o precios de mayorista que pongas aquí nunca salen en las imágenes.</span>
        <label>Textos que NO deben salir en la imagen (uno por línea)</label>
        <textarea id="fTextosProhibidos" rows="3" placeholder="Ej: Ref: WBG 05-28&#10;Caja x 100&#10;$24.000&#10;nombre del proveedor">${esc(f.textosProhibidos)}</textarea>
        <span class="est-hint">Van como prohibidos en todos los prompts y se borran si la IA los escribe. La Revisión de la IA te propone los que ve en tus fotos.</span>
      </div>

      <div class="est-resenas">
        <div class="est-card-row"><h4>Reseñas reales de clientes</h4><small class="est-muted">hasta 6</small></div>
        <p class="est-hint">Las fotos que te mandan los clientes y lo que te escriben o dicen (WhatsApp, nota de voz, al recibir el video). <b>Si solo tienes la foto, súbela sola</b>: la tarjeta sale con la foto, la ciudad y las estrellas, sin inventar texto ni nombre. Puedes corregir la ortografía, pero no le pongas palabras que el cliente no dijo. Si no las escribes aquí, el prompt de la sección de reseñas te deja un espacio al final para pegarlas, o adjuntas las capturas de WhatsApp en Gemini y él las pone en las tarjetas.</p>
        <div id="fResenas">${listaResenas()}</div>
      </div>

      <div class="est-resenas" id="fPrueba">${cajaPruebaSocial()}</div>

      <div class="est-actions">
        <button id="estBtnGuardarFicha" class="est-btn" onclick="estGuardarFicha()"><i data-lucide="save"></i> Guardar</button>
        <button id="estBtnRevisar" class="est-btn primary" onclick="estRevisarFicha()"><i data-lucide="scan-search"></i> ${tieneRevision ? "Volver a revisar" : "Revisar con IA"}</button>
      </div>

      ${tieneRevision ? `
        <div class="est-review">
          <h3>Revisión de la IA</h3>
          ${r.coincide === false ? `<div class="est-alert error">⚠️ Las fotos no parecen coincidir con la descripción. Revisa antes de seguir.</div>` : ""}
          ${(r.marcas || []).length ? `<div class="est-alert error"><strong>Marcas o logos de terceros:</strong> ${r.marcas.map(esc).join(", ")}. Riesgo en anuncios de Meta.</div>` : ""}
          ${(r.dudas || []).length ? `<div class="est-alert warn"><strong>Dudas:</strong><ul>${r.dudas.map(d => `<li>${esc(d)}</li>`).join("")}</ul></div>` : ""}
          ${(r.fotos || []).some(x => x.problema) ? `<div class="est-alert warn"><strong>Fotos que la IA puede copiar mal:</strong><ul>${r.fotos.filter(x => x.problema).map(x => `<li>Foto ${x.n}: ${esc(x.problema)} ${(f.usoFotos || [])[x.n - 1] === "referencia" ? "<b>(ya está como Referencia)</b>" : `<button class="est-link" onclick="estUsoFoto(${x.n - 1}, 'referencia')">Marcarla como Referencia</button> · <button class="est-link" onclick="estRecortarFoto(${x.n - 1})">Recortarla</button>`}</li>`).join("")}</ul></div>` : ""}
          ${(() => {
            const ya = String(f.textosProhibidos || "").toLowerCase();
            const nuevos = (r.textosEnFotos || []).filter(t => !ya.includes(t.toLowerCase()));
            return nuevos.length ? `<div class="est-alert warn"><strong>Textos que se ven en tus fotos:</strong> ${nuevos.map(t => `"${esc(t)}"`).join(", ")}. <button class="est-link" onclick="estAgregarProhibidos()">Agregarlos a "Textos que NO deben salir"</button></div>` : "";
          })()}
          <div class="est-form">
            <label>Descripción física (se usa en cada prompt, corrígela si algo está mal)</label>
            <textarea id="rDescripcion" rows="5">${esc(r.descripcionFisica)}</textarea>
            <label>Lo que NO tiene (una por línea)</label>
            <textarea id="rNoTiene" rows="3">${esc((r.noTiene || []).join("\n"))}</textarea>
            <label>Tamaño real estimado</label>
            <input id="rTamano" value="${esc(r.tamano)}">
          </div>
          <button class="est-btn" onclick="estGuardarRevision()"><i data-lucide="save"></i> Guardar correcciones</button>
        </div>
      ` : ""}
    </div>
  </div>
  ${tieneRevision ? siguiente(2, "Seguir con avatares") : ""}
  `;
}

// ---------- Importar ficha desde un link ----------
let importado = null;   // respuesta de /api/importar-url mientras el usuario decide qué usar

function tarjetaImportar() {
  const i = importado;
  const libres = 6 - (proyecto.fotos || []).length;
  return `
  <div class="est-card est-importar">
    <div class="est-card-row">
      <div>
        <h3>Importar desde un link</h3>
        <p class="est-muted">Pega el link del producto en tu tienda Shopify o en la página del proveedor: CoDropX trae la descripción, el precio, las variantes y las fotos. Usa solo fotos que tengas permiso de usar.</p>
      </div>
    </div>
    <div class="est-importar-fila">
      <input id="estUrlImportar" class="est-url" type="url" inputmode="url" placeholder="https://mitienda.com/products/..." value="${esc(i?.url || "")}" onkeydown="if(event.key==='Enter') estImportarUrl()">
      <button id="estBtnImportar" class="est-btn primary" onclick="estImportarUrl()"><i data-lucide="link"></i> Leer link</button>
    </div>
    ${i ? `
    <div class="est-importado">
      <p><b>${esc(i.nombre || "Producto sin nombre")}</b> · ${i.origen === "shopify" ? "Tienda Shopify" : "Página web"}</p>
      <div class="est-checks">
        ${i.descripcion ? `<label><input type="checkbox" id="impDesc" checked> Descripción (${i.descripcion.length} letras)</label>` : ""}
        ${i.variantes ? `<label><input type="checkbox" id="impVar" checked> Variantes: ${esc(i.variantes.slice(0, 80))}</label>` : ""}
        ${i.precio ? `<label><input type="checkbox" id="impPrecio" ${proyecto.ficha?.precio ? "" : "checked"}> Precio ${formatoPrecio(i.precio, proyecto.pais)}${i.precioAntes ? ` (antes ${formatoPrecio(i.precioAntes, proyecto.pais)})` : ""}${i.moneda ? ` ${esc(i.moneda)}` : ""}</label>` : ""}
        ${i.fotos.length ? `<label><input type="checkbox" id="impFotos" ${libres > 0 ? "checked" : "disabled"}> ${Math.min(i.fotos.length, Math.max(libres, 0))} de ${i.fotos.length} fotos${libres <= 0 ? " (ya tienes 6)" : ""}</label>` : `<span class="est-hint">No se pudieron traer fotos${i.fotosEncontradas ? ` (había ${i.fotosEncontradas})` : ""}.</span>`}
      </div>
      ${i.fotos.length ? `<div class="est-importado-fotos">${i.fotos.map(src => `<img src="${src}" alt="">`).join("")}</div>` : ""}
      <div class="est-sec-actions">
        <button id="estBtnAplicarImport" class="est-btn primary" onclick="estAplicarImportado()"><i data-lucide="check"></i> Usar en la ficha</button>
        <button class="est-btn ghost" onclick="estDescartarImportado()">Descartar</button>
      </div>
    </div>` : ""}
  </div>`;
}

window.estImportarUrl = () => conCarga("estBtnImportar", "Leyendo...", async () => {
  const url = $("estUrlImportar")?.value.trim();
  if (!url) { avisar("Pega el link del producto", "error"); return; }
  importado = await api("POST", "/api/importar-url", { url });
  renderPaso();
});
window.estDescartarImportado = () => { importado = null; renderPaso(); };

function dataUrlABlob(dataUrl) {
  const [cab, datos] = dataUrl.split(",");
  const tipo = (cab.match(/data:([^;]+)/) || [])[1] || "image/jpeg";
  const bin = atob(datos);
  const arr = new Uint8Array(bin.length);
  for (let k = 0; k < bin.length; k++) arr[k] = bin.charCodeAt(k);
  return new Blob([arr], { type: tipo });
}

window.estAplicarImportado = () => conCarga("estBtnAplicarImport", "Guardando...", async () => {
  const i = importado; if (!i) return;
  const ficha = leerFicha();
  if ($("impDesc")?.checked) {
    if (ficha.descripcion && ficha.descripcion !== i.descripcion && !confirm("Ya hay una descripción. ¿Reemplazarla por la del link?")) { /* deja la actual */ }
    else ficha.descripcion = i.descripcion;
  }
  if ($("impVar")?.checked) ficha.variantes = i.variantes;
  if ($("impPrecio")?.checked) { ficha.precio = i.precio; if (i.precioAntes) ficha.precioAntes = i.precioAntes; }
  let fotos = proyecto.fotos || [];
  if ($("impFotos")?.checked) {
    const nuevas = [];
    for (const src of i.fotos.slice(0, Math.max(0, 6 - fotos.length))) {
      try { nuevas.push(await comprimirFoto(dataUrlABlob(src))); } catch { /* foto que el navegador no lee */ }
    }
    fotos = [...fotos, ...nuevas];
  }
  await guardar({ ficha, fotos });
  importado = null;
  renderPaso();
  avisar("Ficha actualizada desde el link ✓");
});

// ---------- Prueba social con números reales (entregas de Dropi + tu app de reseñas) ----------
const pruebaSocial = () => (proyecto.ficha ||= {}, proyecto.ficha.pruebaSocial ||= { mostrar: "tienda", tienda: null, producto: null, actualizado: null, app: {} });
const milesCO = (n) => Math.round(n).toLocaleString("es-CO").replace(/,/g, ".");
const fechaCO = (iso) => (iso ? iso.split("-").reverse().join("/") : "");
function cajaPruebaSocial() {
  const ps = pruebaSocial(), a = ps.app || {};
  const pais = proyecto.pais === "EC" ? "TODO ECUADOR" : "TODA COLOMBIA";
  const linea = (n, titulo) => n?.entregados
    ? `<li><b>${titulo}:</b> ${milesCO(n.entregados)} pedidos entregados${n.ciudades ? ` en ${milesCO(n.ciudades)} ciudades` : ""} <small class="est-muted">(${fechaCO(n.desde)} a ${fechaCO(n.hasta)})</small></li>`
    : `<li><b>${titulo}:</b> <span class="est-muted">${titulo === "Este producto" && !proyecto.dropiId ? "el producto no tiene ID de Dropi" : "aún no hay entregas"}</span></li>`;
  const elegido = ps.mostrar === "producto" ? ps.producto : ps.mostrar === "tienda" ? ps.tienda : null;
  return `
    <div class="est-card-row"><h4>Tus números reales (prueba social)</h4>${ps.actualizado ? `<small class="est-muted">traídos el ${new Date(ps.actualizado).toLocaleDateString("es-CO")}</small>` : ""}</div>
    <p class="est-hint">La gente compra cuando ve que otros ya compraron. CoDropX saca estos números de tus Excel de Dropi (Finanzas): <b>solo pedidos entregados</b>, y los redondea hacia abajo (5.540 → +5.500) para que siempre sean verdad. Salen en la sección "Tus números reales" y en la barra de confianza.</p>
    ${ps.tienda || ps.producto ? `<ul class="est-prueba-lista">${linea(ps.tienda, "Toda la tienda")}${linea(ps.producto, "Este producto")}</ul>` : ""}
    <div class="est-prueba-fila">
      <button id="estBtnPrueba" class="est-btn chico" onclick="estTraerNumeros()"><i data-lucide="refresh-cw"></i> ${ps.actualizado ? "Actualizar" : "Traer"} mis números de Dropi</button>
      <select class="est-input" onchange="estPruebaMostrar(this.value)" title="Qué número sale en la landing">
        <option value="tienda" ${ps.mostrar === "tienda" ? "selected" : ""} ${ps.tienda?.entregados ? "" : "disabled"}>Mostrar las entregas de toda la tienda</option>
        <option value="producto" ${ps.mostrar === "producto" ? "selected" : ""} ${ps.producto?.entregados ? "" : "disabled"}>Mostrar las entregas de este producto</option>
        <option value="no" ${ps.mostrar === "no" ? "selected" : ""}>No mostrar números</option>
      </select>
    </div>
    ${elegido?.entregados ? `<p class="est-prueba-vista">Así sale: <b>+${milesCO(cifraPrueba(elegido.entregados))} ENTREGAS EXITOSAS EN ${pais}</b>${elegido.ciudades >= 5 ? ` · +${milesCO(cifraPrueba(elegido.ciudades))} ciudades` : ""} · PAGAS AL RECIBIR</p>` : ""}
    <label class="est-hint"><b>Calificación de tu app de reseñas</b> (opcional): cópiala tal cual de tu app de Shopify (Judge.me, Loox…). Si la dejas vacía, se calcula con las reseñas de arriba.</label>
    <div class="est-row est-prueba-app">
      <div><label>Total de reseñas</label><input id="fAppTotal" type="number" min="0" step="1" value="${a.total || ""}" placeholder="Ej: 85" onchange="estPruebaApp()"></div>
      <div><label>Promedio (1 a 5)</label><input id="fAppPromedio" type="number" min="1" max="5" step="0.1" value="${a.promedio || ""}" placeholder="Ej: 4.8" onchange="estPruebaApp()"></div>
      <div><label>% que recomienda</label><input id="fAppRecomienda" type="number" min="0" max="100" step="1" value="${a.recomiendan || ""}" placeholder="Ej: 97" onchange="estPruebaApp()"></div>
    </div>`;
}
const pintarPrueba = () => { const el = $("fPrueba"); if (el) { el.innerHTML = cajaPruebaSocial(); if (window.lucide) lucide.createIcons(); } };
window.estTraerNumeros = () => conCarga("estBtnPrueba", "Trayendo...", async () => {
  const n = await api("GET", `/api/finanzas/prueba-social?pais=${proyecto.pais === "EC" ? "EC" : "CO"}&dropiId=${encodeURIComponent(proyecto.dropiId || "")}`);
  const ps = pruebaSocial();
  Object.assign(ps, { tienda: n.tienda, producto: n.producto, actualizado: new Date().toISOString() });
  if (ps.mostrar === "producto" && !n.producto?.entregados) ps.mostrar = "tienda";
  if (ps.mostrar === "tienda" && !n.tienda?.entregados) ps.mostrar = "no";
  await guardar({ ficha: leerFicha() });
  pintarPrueba();
  avisar(n.tienda?.entregados ? `${milesCO(n.tienda.entregados)} entregas en la tienda${n.producto?.entregados ? ` · ${milesCO(n.producto.entregados)} de este producto` : ""} ✓` : "Aún no hay pedidos entregados. Sube tu Excel de Dropi en Finanzas.", n.tienda?.entregados ? "ok" : "error");
});
window.estPruebaMostrar = (v) => { pruebaSocial().mostrar = ["tienda", "producto", "no"].includes(v) ? v : "no"; pintarPrueba(); guardar({ ficha: leerFicha() }).catch(err => avisar(err.message, "error")); };
window.estPruebaApp = () => { guardar({ ficha: leerFicha() }).catch(err => avisar(err.message, "error")); };

// ---------- Reseñas reales (Ficha) ----------
const resenas = () => (proyecto.ficha ||= {}, proyecto.ficha.resenas ||= []);
function listaResenas() {
  const rs = resenas();
  return `${rs.map((r, i) => `
    <div class="est-resena">
      <label class="est-resena-foto" title="Foto que te mandó el cliente (opcional)">
        ${r.foto ? `<img src="${r.foto}" alt="Foto del cliente">` : `<i data-lucide="camera"></i><span>Foto</span>`}
        <input type="file" accept="image/png,image/jpeg,image/webp" hidden onchange="estResenaFoto(${i}, this.files); this.value=''">
      </label>
      <div class="est-resena-datos">
        <div class="est-resena-fila">
          <input placeholder="Nombre o iniciales (opcional)" value="${esc(r.nombre)}" maxlength="40" onchange="estResena(${i}, 'nombre', this.value)">
          <input placeholder="Ciudad" value="${esc(r.ciudad)}" maxlength="40" onchange="estResena(${i}, 'ciudad', this.value)">
          <select onchange="estResena(${i}, 'estrellas', this.value)" title="Las estrellas que te dio el cliente">
            <option value="0" ${!r.estrellas ? "selected" : ""}>Sin estrellas</option>
            ${[5, 4, 3, 2, 1].map(n => `<option value="${n}" ${Number(r.estrellas) === n ? "selected" : ""}>${"★".repeat(n)}</option>`).join("")}
          </select>
        </div>
        <textarea rows="2" maxlength="300" placeholder="Lo que te escribió o dijo, tal cual (opcional si solo tienes la foto)" onchange="estResena(${i}, 'texto', this.value)">${esc(r.texto)}</textarea>
      </div>
      <button class="est-link" title="Quitar" onclick="estQuitarResena(${i})">✕</button>
    </div>`).join("")}
    ${rs.length < 6 ? `<div class="est-sec-actions">
      <label class="est-btn chico primary" title="Elige varias fotos de clientes a la vez: cada una queda como reseña con su foto, sin escribir nada (las estrellas las pones tú si el cliente te las dio)">
        <i data-lucide="images"></i> Subir fotos de clientes (varias)
        <input type="file" accept="image/png,image/jpeg,image/webp" multiple hidden onchange="estResenasFotos(this.files); this.value=''">
      </label>
      <button class="est-btn chico" onclick="estAgregarResena()"><i data-lucide="plus"></i> Agregar reseña</button>
    </div>` : ""}
    ${rs.some(r => r.foto) ? `<p class="est-hint">Al hacer la imagen de reseñas en Gemini, adjunta primero la foto del producto y luego las fotos de los clientes en este mismo orden (el prompt te lo recuerda).</p>` : ""}`;
}
const pintarResenas = () => { const el = $("fResenas"); if (el) { el.innerHTML = listaResenas(); if (window.lucide) lucide.createIcons(); } };
let tGuardarResenas = null;
const guardarResenasLuego = () => { clearTimeout(tGuardarResenas); tGuardarResenas = setTimeout(() => guardar({ ficha: leerFicha() }).catch(err => avisar(err.message, "error")), 600); };
window.estAgregarResena = () => { resenas().push({ nombre: "", ciudad: "", estrellas: 5, texto: "", foto: "" }); pintarResenas(); };
window.estResena = (i, campo, v) => { const r = resenas()[i]; if (!r) return; r[campo] = campo === "estrellas" ? Number(v) : String(v); if (r.texto?.trim() || r.foto) guardarResenasLuego(); };
window.estQuitarResena = (i) => { resenas().splice(i, 1); pintarResenas(); guardarResenasLuego(); };
// Varias fotos de una: cada foto = una reseña (sin estrellas, nombre ni texto). Nada que escribir.
window.estResenasFotos = async (files) => {
  const lista = [...(files || [])].slice(0, 6 - resenas().length);
  if (!lista.length) return;
  try {
    for (const f of lista) {
      const { dataUrl } = await comprimirImagen(f, 600, 0.8);
      resenas().push({ nombre: "", ciudad: "", estrellas: 0, texto: "", foto: dataUrl });   // sin estrellas: solo las que dio el cliente
    }
    pintarResenas();
    guardarResenasLuego();
    avisar(`${lista.length} foto(s) de clientes agregadas ✓`);
  } catch (err) { avisar(err.message, "error"); }
};
window.estResenaFoto = async (i, files) => {
  const f = [...(files || [])][0]; const r = resenas()[i];
  if (!f || !r) return;
  try {
    const { dataUrl } = await comprimirImagen(f, 600, 0.8);
    r.foto = dataUrl;
    pintarResenas();
    guardarResenasLuego();
  } catch (err) { avisar(err.message, "error"); }
};

function leerFicha() {
  const val = (id) => $(id)?.value?.trim() ?? "";
  const num = (id) => { const n = Number($(id)?.value); return Number.isFinite(n) && n > 0 ? n : null; };
  const app = $("fAppTotal") ? { total: num("fAppTotal") || 0, promedio: num("fAppPromedio") || 0, recomiendan: num("fAppRecomienda") || 0 } : proyecto.ficha?.pruebaSocial?.app;
  return {
    ...proyecto.ficha,
    ...(proyecto.ficha?.pruebaSocial || app ? { pruebaSocial: { ...(proyecto.ficha?.pruebaSocial || { mostrar: "tienda" }), app: app || {} } } : {}),
    descripcion: val("fDescripcion"),
    precio: num("fPrecio"),
    precioAntes: num("fPrecioAntes"),
    medidas: val("fMedidas"),
    paraQuien: val("fParaQuien") || "adultos",
    precioEn: ["portada", "releasit", "solo_releasit"].includes(val("fPrecioEn")) ? val("fPrecioEn") : (proyecto.ficha?.precioEn || "portada"),
    noTiene: val("fNoTiene"),
    variantes: $("fVariantes") ? val("fVariantes") : (proyecto.ficha?.variantes || ""),
    variantesLista: leerVariantes(),
    muestraColores: $("fMuestraColores") ? (["circulos", "casillas", "ninguna"].includes(val("fMuestraColores")) ? val("fMuestraColores") : "") : (proyecto.ficha?.muestraColores || ""),
    regalo: $("fRegalo") ? val("fRegalo") : (proyecto.ficha?.regalo || ""),
    paquetes: $("fPaquetes") ? val("fPaquetes") : (proyecto.ficha?.paquetes || ""),
    oferta: leerOferta(),
    estiloPreferido: val("fEstiloPref"),
    notas: val("fNotas"),
    textosProhibidos: $("fTextosProhibidos") ? val("fTextosProhibidos").slice(0, 1500) : (proyecto.ficha?.textosProhibidos || ""),
    promesas: {
      envioGratis: !!$("fEnvioGratis")?.checked,
      original: !!$("fOriginal")?.checked,
      garantia: val("fGarantia"),
      entrega: val("fEntrega"),
      urgencia: $("fUrgencia") ? (["ultimas", "precio_normal", "ambas"].includes(val("fUrgencia")) ? val("fUrgencia") : "") : (proyecto.ficha?.promesas?.urgencia || ""),
      transportadoras: $("fTransportadoras") ? val("fTransportadoras").slice(0, 120) : (proyecto.ficha?.promesas?.transportadoras || "")
    }
  };
}

// Ir a la calculadora con este producto; al volver con "Pasar a Desarrollo" se llenan precio y paquetes
window.estAbrirCalculadora = async () => {
  await guardar({ ficha: leerFicha() });
  if (proyecto.productoId) return calAbrirConProducto(proyecto.productoId, proyecto.pais);
  goTo("calculadora");
  setTimeout(() => {
    const n = document.getElementById("calNombre");
    const sel = document.getElementById("calProducto");
    const pais = document.getElementById("calPais");
    if (pais) { pais.value = proyecto.pais; calCambiarPais(); }
    if (sel) sel.value = "";
    if (n) { n.value = proyecto.nombre; calCalcular(); }
  }, 400);
};

window.estVerDescuento = () => {
  const a = Number($("fPrecioAntes")?.value), b = Number($("fPrecio")?.value);
  const el = $("fDescuento");
  if (!el) return;
  el.textContent = a > b && b > 0
    ? `Se verá: ${formatoPrecio(b, proyecto.pais)} antes ${formatoPrecio(a, proyecto.pais)} · ${Math.round((a - b) / a * 100)}% de descuento`
    : "Escribe el precio y el 'antes' para calcular el descuento.";
};

window.estGuardarFicha = () => conCarga("estBtnGuardarFicha", "Guardando...", () => guardar({ ficha: leerFicha() }));

window.estRevisarFicha = () => conCarga("estBtnRevisar", "Revisando fotos...", async () => {
  await guardar({ ficha: leerFicha() });
  const { revision } = await api("POST", `/api/proyectos/${proyecto._id}/ia/revisar`);
  proyecto.revision = revision;
  renderPaso();
});

window.estGuardarRevision = async () => {
  const revision = {
    ...proyecto.revision,
    descripcionFisica: $("rDescripcion")?.value.trim() || "",
    noTiene: ($("rNoTiene")?.value || "").split("\n").map(x => x.trim()).filter(Boolean),
    tamano: $("rTamano")?.value.trim() || ""
  };
  await guardar({ revision, bloqueEstilo: "" });
};

window.estSubirFotos = async (input) => {
  const archivos = [...(input.files || [])].slice(0, 6 - (proyecto.fotos || []).length);
  if (!archivos.length) return;
  avisar("Subiendo fotos...", "ok");
  try {
    const nuevas = [];
    for (const f of archivos) nuevas.push(await comprimirFoto(f));
    await guardar({ ficha: leerFicha(), fotos: [...(proyecto.fotos || []), ...nuevas] });
    renderPaso();
  } catch (err) { avisar(err.message, "error"); }
};

// ---------- Variantes (colores y tallas): los nombres van tal cual a las imágenes ----------
function cajaVariantes() {
  const f = proyecto.ficha || {};
  const lista = Array.isArray(f.variantesLista) ? f.variantesLista : [];
  const avisos = avisosVariantes(f);
  return `<label>Colores y tallas</label>
    <div id="fVariantes2">${lista.map((v, i) => `<div class="est-oferta-fila" data-variante data-tipo="${v.tipo === "talla" ? "talla" : "color"}">
      ${v.tipo === "talla"
        ? `<span class="est-var-tag">Talla</span><input value="${esc(v.nombre || "")}" placeholder="Ej: M" maxlength="30" data-n style="max-width:90px"><input value="${esc(v.medidas || "")}" placeholder="Medidas (ej: pecho 96 cm, largo 70 cm)" maxlength="80" data-m style="flex:1">`
        : `${v.foto ? `<img src="${v.foto}" alt="" class="est-oferta-foto" title="Foto de este color">` : `<label class="est-oferta-foto vacia" title="Sube una foto del producto en este color">＋<input type="file" accept="image/png,image/jpeg,image/webp" hidden onchange="estVarianteFoto(${i}, this)"></label>`}
          <input type="color" value="${/^#[0-9a-f]{6}$/i.test(v.hex || "") ? v.hex : "#888888"}" data-h title="Muestra del color (si no hay foto)">
          <input value="${esc(v.nombre || "")}" placeholder="Nombre del color (ej: Camel)" maxlength="30" data-n style="flex:1">`}
      <button class="est-link" onclick="estVarianteQuitar(${i})">✕</button></div>`).join("")}</div>
    <div class="est-actions" style="margin-top:4px"><button class="est-btn chico" onclick="estVarianteAgregar('color')"><i data-lucide="palette"></i> Agregar color</button><button class="est-btn chico" onclick="estVarianteAgregar('talla')"><i data-lucide="ruler"></i> Agregar talla</button></div>
    ${avisos.length ? `<div class="est-alert warn">${avisos.map(esc).join("<br>")}</div>` : ""}
    <span class="est-hint">Cada color sale en la portada ("ELIGE TU COLOR") y se reparte entre las imágenes. Con foto, la IA copia ese color exacto.</span>
    ${lista.filter(v => v.tipo !== "talla").length > 1 || f.muestraColores ? `<label for="fMuestraColores" style="margin-top:8px">Muestra de colores en la portada</label>
    <select id="fMuestraColores">
      <option value="" ${!f.muestraColores ? "selected" : ""}>Como en Mi plantilla</option>
      <option value="circulos" ${f.muestraColores === "circulos" ? "selected" : ""}>Círculos grandes ("ELIGE TU COLOR")</option>
      <option value="casillas" ${f.muestraColores === "casillas" ? "selected" : ""}>Casillas pequeñas en la esquina</option>
      <option value="ninguna" ${f.muestraColores === "ninguna" ? "selected" : ""}>No mostrar en la portada</option>
    </select>
    <span class="est-hint">La IA solo recibe 3 fotos por imagen: si tienes más colores, los demás van con su muestra de color.</span>` : ""}
    ${lista.length ? `<details><summary class="est-hint">Texto libre (respaldo)</summary>` : ""}
    <input id="fVariantes" value="${esc(f.variantes)}" placeholder="Ej: tallas 35 a 40; colores negro y blanco">
    ${lista.length ? `</details>` : ""}`;
}
function leerVariantes() {
  const actual = Array.isArray(proyecto.ficha?.variantesLista) ? proyecto.ficha.variantesLista : [];
  if (!$("fVariantes2")) return actual;
  return [...document.querySelectorAll("#fVariantes2 [data-variante]")].map((el, i) => el.dataset.tipo === "talla"
    ? { tipo: "talla", nombre: el.querySelector("[data-n]").value.trim(), medidas: el.querySelector("[data-m]").value.trim() }
    : { tipo: "color", nombre: el.querySelector("[data-n]").value.trim(), hex: el.querySelector("[data-h]").value, foto: actual[i]?.foto || "" });
}
window.estVarianteAgregar = async (tipo) => {
  const ficha = leerFicha();
  if ((ficha.variantesLista || []).length >= 12) return avisar("Máximo 12 variantes", "error");
  await guardar({ ficha: { ...ficha, variantesLista: [...(ficha.variantesLista || []), tipo === "talla" ? { tipo, nombre: "", medidas: "" } : { tipo, nombre: "", hex: "#888888", foto: "" }] } });
  renderPaso();
};
window.estVarianteQuitar = async (i) => {
  const ficha = leerFicha();
  const lista = [...(ficha.variantesLista || [])]; lista.splice(i, 1);
  await guardar({ ficha: { ...ficha, variantesLista: lista } });
  renderPaso();
};
window.estVarianteFoto = async (i, input) => {
  const file = input.files?.[0]; if (!file) return;
  const ficha = leerFicha();
  const lista = [...(ficha.variantesLista || [])];
  lista[i] = { ...lista[i], foto: await comprimirFoto(file) };
  await guardar({ ficha: { ...ficha, variantesLista: lista } });
  renderPaso();
};

// ---------- Tipo de oferta (2x1, lleva X paga Y, paquetes, regalo): los textos de precio los arma CoDropX ----------
function cajaOferta() {
  const f = proyecto.ficha || {};
  const o = f.oferta || {};
  const tipo = o.tipo || "descuento";
  const filas = Array.isArray(o.paquetes) ? o.paquetes : [];
  const regalos = Array.isArray(o.regalos) ? o.regalos : [];
  const campos = tipo === "2x1" ? `<p class="est-hint">El <b>precio</b> de arriba es lo que paga por las 2 unidades; el <b>antes</b> es el precio normal de 1 unidad.</p>`
    : tipo === "xy" ? `<div class="est-oferta-fila">Lleva <input id="fOfX" type="number" min="2" max="10" value="${o.x || 3}" oninput="estOfertaVista()"> y paga <input id="fOfY" type="number" min="1" max="9" value="${o.y || 2}" oninput="estOfertaVista()"></div><p class="est-hint">El <b>precio</b> de arriba es el de 1 unidad.</p>`
    : tipo === "paquetes" ? `<div id="fOfPaquetes">${filas.map((x, i) => `<div class="est-oferta-fila" data-paquete>
        <input type="number" min="1" max="20" value="${x.unidades || ""}" placeholder="Unidades" data-u oninput="estOfertaVista()"> unidades por
        <input type="number" min="0" value="${x.precio || ""}" placeholder="Precio" data-p oninput="estOfertaVista()">
        <label class="est-check"><input type="radio" name="fOfMas" ${x.masVendido ? "checked" : ""} onchange="estOfertaVista()"> Más vendido</label>
        <button class="est-link" onclick="estOfertaQuitar('paquetes', ${i})">✕</button></div>`).join("")}</div>
        <button class="est-btn chico" onclick="estOfertaAgregar('paquetes')"><i data-lucide="plus"></i> Agregar paquete</button>`
    : tipo === "regalo" ? `<div id="fOfRegalos">${regalos.map((x, i) => `<div class="est-oferta-fila" data-regalo>
        ${x.foto ? `<img src="${x.foto}" alt="" class="est-oferta-foto">` : `<label class="est-oferta-foto vacia" title="Sube la foto real del regalo">＋<input type="file" accept="image/png,image/jpeg,image/webp" hidden onchange="estOfertaFotoRegalo(${i}, this)"></label>`}
        <input value="${esc(x.nombre || "")}" placeholder="Nombre del regalo (ej: llavero)" maxlength="40" data-n oninput="estOfertaVista()">
        <button class="est-link" onclick="estOfertaQuitar('regalos', ${i})">✕</button></div>`).join("")}</div>
        ${regalos.length < 4 ? `<button class="est-btn chico" onclick="estOfertaAgregar('regalos')"><i data-lucide="plus"></i> Agregar regalo</button>` : ""}
        <p class="est-hint">Sube la foto real de cada regalo: sale en un círculo con su nombre en la portada.</p>`
    : `<label>Regalo</label>
        <input id="fRegalo" value="${esc(f.regalo)}" placeholder="Ej: llavero de regalo">
        <label>Paquetes</label>
        <input id="fPaquetes" value="${esc(f.paquetes)}" placeholder="Ej: 1 unidad $199.990; 2 unidades $339.990; 3 unidades $449.990">`;
  return `<label>Tipo de oferta</label>
    <select id="fOfertaTipo" onchange="estOfertaTipo(this.value)">${TIPOS_OFERTA.map(([k, t]) => `<option value="${k}" ${tipo === k ? "selected" : ""}>${t}</option>`).join("")}</select>
    ${campos}
    <div id="fOfertaVista">${vistaOferta(f)}</div>`;
}
function vistaOferta(f) {
  const o = ofertaDe(f, proyecto.pais === "EC" ? "EC" : "CO");
  const t = o.textos;
  const lineas = o.tipo === "paquetes" ? o.paquetes.map(x => x.texto) : [t.promo, t.precio, t.cadaUno, t.antes, t.sello].filter(Boolean);
  return `${o.conflicto ? `<div class="est-alert error"><b>${esc(o.conflicto)}</b> Tienes paquetes escritos antes: "${esc(f.paquetes)}".
      <div class="est-actions"><button class="est-btn chico" onclick="estOfertaConflicto('oferta')">Usar la oferta (borro esos paquetes)</button><button class="est-btn chico" onclick="estOfertaConflicto('paquetes')">Usar los paquetes</button></div></div>` : ""}
    ${lineas.length ? `<p class="est-hint">Así saldrá en las imágenes: ${lineas.map(x => `<b>"${esc(x)}"</b>`).join(" · ")}</p>` : ""}`;
}
function leerOferta() {
  const actual = proyecto.ficha?.oferta || {};
  const tipo = $("fOfertaTipo")?.value || actual.tipo || "descuento";
  const o = { ...actual, tipo };
  if ($("fOfX")) { o.x = Number($("fOfX").value) || 3; o.y = Number($("fOfY").value) || 2; }
  if ($("fOfPaquetes")) o.paquetes = [...document.querySelectorAll("#fOfPaquetes [data-paquete]")].map(el => ({ unidades: Number(el.querySelector("[data-u]").value) || 0, precio: Number(el.querySelector("[data-p]").value) || 0, masVendido: !!el.querySelector("input[type=radio]")?.checked }));
  if ($("fOfRegalos")) o.regalos = [...document.querySelectorAll("#fOfRegalos [data-regalo]")].map((el, i) => ({ nombre: el.querySelector("[data-n]").value.trim(), foto: (actual.regalos || [])[i]?.foto || "" }));
  return o;
}
window.estOfertaVista = () => { const el = $("fOfertaVista"); if (el) el.innerHTML = vistaOferta(leerFicha()); };
window.estOfertaTipo = async (tipo) => {
  const ficha = leerFicha();
  const o = { ...ficha.oferta, tipo };
  // Al pasar a Paquetes, se llenan con los que tenías escritos (o 1 unidad al precio de la Ficha)
  if (tipo === "paquetes" && !(o.paquetes || []).length) o.paquetes = paquetesDeTexto(ficha.paquetes, proyecto.pais).length ? paquetesDeTexto(ficha.paquetes, proyecto.pais) : [{ unidades: 1, precio: ficha.precio || 0 }, { unidades: 2, precio: 0, masVendido: true }];
  if (tipo === "regalo" && !(o.regalos || []).length) o.regalos = [{ nombre: ficha.regalo || "", foto: "" }];
  await guardar({ ficha: { ...ficha, oferta: o } });
  renderPaso();
};
window.estOfertaAgregar = async (k) => {
  const ficha = leerFicha();
  const lista = [...(ficha.oferta[k] || []), k === "paquetes" ? { unidades: ((ficha.oferta.paquetes || []).at(-1)?.unidades || 0) + 1, precio: 0 } : { nombre: "", foto: "" }];
  await guardar({ ficha: { ...ficha, oferta: { ...ficha.oferta, [k]: lista } } });
  renderPaso();
};
window.estOfertaQuitar = async (k, i) => {
  const ficha = leerFicha();
  const lista = [...(ficha.oferta[k] || [])]; lista.splice(i, 1);
  await guardar({ ficha: { ...ficha, oferta: { ...ficha.oferta, [k]: lista } } });
  renderPaso();
};
window.estOfertaFotoRegalo = async (i, input) => {
  const file = input.files?.[0]; if (!file) return;
  const ficha = leerFicha();
  const regalos = [...(ficha.oferta.regalos || [])];
  regalos[i] = { ...regalos[i], foto: await comprimirFoto(file) };
  await guardar({ ficha: { ...ficha, oferta: { ...ficha.oferta, regalos } } });
  renderPaso();
};
// La oferta nueva choca con los paquetes que estaban escritos antes
window.estOfertaConflicto = async (cual) => {
  const ficha = leerFicha();
  if (cual === "oferta") await guardar({ ficha: { ...ficha, paquetes: "" } });
  else await guardar({ ficha: { ...ficha, paquetes: "", oferta: { ...ficha.oferta, tipo: "paquetes", paquetes: paquetesDeTexto(ficha.paquetes, proyecto.pais) } } });
  renderPaso();
};

window.estQuitarFoto = async (i) => {
  const fotos = [...(proyecto.fotos || [])];
  fotos.splice(i, 1);
  const ficha = leerFicha();
  const uso = [...(ficha.usoFotos || [])]; uso.splice(i, 1);
  await guardar({ ficha: { ...ficha, usoFotos: uso }, fotos });
  renderPaso();
};

// "Producto solo" (se manda a la IA de imágenes) o "Referencia" (no se manda)
// Producto solo → Puesto en persona → Referencia → Producto solo
window.estUsoFoto = async (i, valor = null) => {
  const ficha = leerFicha();
  const rev = proyecto.revision?.fotos || [];
  const uso = Array.from({ length: (proyecto.fotos || []).length }, (_, k) => {
    const v = (ficha.usoFotos || [])[k] || rev.find(x => x.n === k + 1)?.tipo;
    return ["referencia", "persona"].includes(v) ? v : "producto";
  });
  const sig = { producto: "persona", persona: "referencia", referencia: "producto" };
  uso[i] = valor || sig[uso[i]] || "producto";
  await guardar({ ficha: { ...ficha, usoFotos: uso } });
  renderPaso();
};

window.estAgregarProhibidos = async () => {
  const ficha = leerFicha();
  const ya = String(ficha.textosProhibidos || "").split("\n").map(x => x.trim()).filter(Boolean);
  const nuevos = (proyecto.revision?.textosEnFotos || []).filter(t => !ya.some(y => y.toLowerCase() === t.toLowerCase()));
  await guardar({ ficha: { ...ficha, textosProhibidos: [...ya, ...nuevos].join("\n") } });
  renderPaso();
};

// ---------- Recortar una foto de la Ficha (arrastrando las esquinas o la caja) ----------
let recorte = null;
window.estRecortarFoto = (i) => {
  const src = (proyecto.fotos || [])[i];
  if (!src) return;
  recorte = { i, x: 0.05, y: 0.05, w: 0.9, h: 0.9 };
  const fondo = document.createElement("div");
  fondo.className = "est-recorte-fondo"; fondo.id = "estRecorte";
  fondo.innerHTML = `<div class="est-recorte-caja">
    <h3>Recortar foto ${i + 1}</h3><p class="est-hint">Arrastra las esquinas para dejar solo el producto (sin precios, textos ni logos del proveedor).</p>
    <div class="est-recorte-zona" id="estRecZona"><img src="${src}" alt="" draggable="false"><div class="est-rec" id="estRec"><i data-h="nw"></i><i data-h="ne"></i><i data-h="sw"></i><i data-h="se"></i></div></div>
    <div class="est-actions"><button class="est-btn" onclick="estRecorteCerrar()">Cancelar</button><button class="est-btn primary" onclick="estRecorteGuardar()"><i data-lucide="crop"></i> Guardar recorte</button></div>
  </div>`;
  document.body.appendChild(fondo);
  pintarRec();
  if (window.lucide) lucide.createIcons();
};
const pintarRec = () => { const el = $("estRec"); if (el && recorte) el.style.cssText = `left:${recorte.x * 100}%;top:${recorte.y * 100}%;width:${recorte.w * 100}%;height:${recorte.h * 100}%`; };
window.estRecorteCerrar = () => { $("estRecorte")?.remove(); recorte = null; };
let arrastreRec = null;
document.addEventListener("pointerdown", (e) => {
  const caja = e.target.closest?.("#estRec");
  if (!caja || !recorte) return;
  e.preventDefault();
  arrastreRec = { h: e.target.dataset?.h || "mover", x0: e.clientX, y0: e.clientY, zona: $("estRecZona").getBoundingClientRect(), ini: { ...recorte } };
  caja.setPointerCapture?.(e.pointerId);
});
document.addEventListener("pointermove", (e) => {
  if (!arrastreRec || !recorte) return;
  const a = arrastreRec, i = a.ini, r = recorte;
  const dx = (e.clientX - a.x0) / a.zona.width, dy = (e.clientY - a.y0) / a.zona.height;
  const min = 0.08, lim = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  if (a.h === "mover") { r.x = lim(i.x + dx, 0, 1 - i.w); r.y = lim(i.y + dy, 0, 1 - i.h); }
  else {
    let x1 = i.x, y1 = i.y, x2 = i.x + i.w, y2 = i.y + i.h;
    if (a.h.includes("w")) x1 = lim(i.x + dx, 0, x2 - min);
    if (a.h.includes("e")) x2 = lim(i.x + i.w + dx, x1 + min, 1);
    if (a.h.includes("n")) y1 = lim(i.y + dy, 0, y2 - min);
    if (a.h.includes("s")) y2 = lim(i.y + i.h + dy, y1 + min, 1);
    r.x = x1; r.y = y1; r.w = x2 - x1; r.h = y2 - y1;
  }
  pintarRec();
});
document.addEventListener("pointerup", () => { arrastreRec = null; });
window.estRecorteGuardar = () => {
  const r = recorte; if (!r) return;
  const img = new Image();
  img.onload = async () => {
    const sx = Math.round(r.x * img.naturalWidth), sy = Math.round(r.y * img.naturalHeight);
    const sw = Math.max(10, Math.round(r.w * img.naturalWidth)), sh = Math.max(10, Math.round(r.h * img.naturalHeight));
    const cv = document.createElement("canvas"); cv.width = sw; cv.height = sh;
    cv.getContext("2d").drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);
    const fotos = [...(proyecto.fotos || [])];
    fotos[r.i] = cv.toDataURL("image/jpeg", 0.9);
    estRecorteCerrar();
    await guardar({ ficha: leerFicha(), fotos });
    renderPaso();
  };
  img.src = (proyecto.fotos || [])[r.i];
};

// =============================================
// PASO 2: AVATARES
// =============================================
const CAMPOS_AVATAR = [
  ["quien", "Quién es (edad, sexo, ocupación)"],
  ["problema", "Su problema o deseo principal"],
  ["probado", "Qué ha probado y por qué no le sirvió"],
  ["frase", "Frase que diría con sus palabras"],
  ["palabras", "Sus palabras exactas (cómo describe el problema)"],
  ["causa", "La causa real (lo que nadie le ha explicado)"],
  ["mecanismo", "Por qué este producto sí (mecanismo)"],
  ["angulo", "Ángulo de venta"],
  ["titular", "Titular de la imagen 1 (línea 1 / línea 2)"],
  ["escena", "Escena y modelo de las fotos"],
  ["tono", "Tono"]
];

function pasoAvatares() {
  const avs = proyecto.avatares || [];
  return `
  <div class="est-card">
    <div class="est-card-row">
      <div>
        <h3>${proyecto.numAvatares === 1 ? "Avatar" : "Avatares A y B"}</h3>
        <p class="est-muted">${proyecto.numAvatares === 1 ? "Un avatar, una landing." : "Dos avatares, cada uno con su propia landing, estilo y guiones. Elige con cuál trabajar; luego puedes hacer el otro."}</p>
      </div>
      <button id="estBtnAvatares" class="est-btn primary" onclick="estGenerarAvatares()">
        <i data-lucide="sparkles"></i> ${avs.length ? "Regenerar" : "Generar avatares"}
      </button>
    </div>
    ${!proyecto.revision?.descripcionFisica ? `<div class="est-alert warn">Consejo: primero revisa la ficha con IA (paso 1) para que los avatares partan del producto real.</div>` : ""}
  </div>

  ${avs.length ? `
    <div class="est-cols">
      ${avs.map((a, i) => `
        <div class="est-card est-avatar">
          <div class="est-avatar-id">${esc(a.id)}</div>
          <div class="est-form">
            ${CAMPOS_AVATAR.map(([k, label]) => `
              <label>${label}</label>
              <textarea class="${["palabras", "causa", "mecanismo"].includes(k) ? "est-av-clave" : ""}" rows="${["escena", "problema", "causa", "mecanismo"].includes(k) ? 3 : 2}" onchange="estEditarAvatar(${i}, '${k}', this.value)">${esc(a[k])}</textarea>
            `).join("")}
          </div>
          <button class="est-btn ${av === a.id ? "" : "primary"} est-avatar-go" onclick="estTrabajarCon('${esc(a.id)}')">
            ${av === a.id ? "✓ Trabajando con este avatar — continuar" : proyecto.ramas?.[a.id] ? `Continuar con el avatar ${esc(a.id)} (paso ${proyecto.ramas[a.id].paso || 3}/6)` : `Trabajar con el avatar ${esc(a.id)}`}
            <i data-lucide="arrow-right"></i>
          </button>
        </div>
      `).join("")}
    </div>
  ` : ""}
  `;
}

window.estTrabajarCon = (id) => {
  av = id;
  try { localStorage.setItem(`est_av_${proyecto._id}`, id); } catch {}
  tab = Math.min(Math.max(R().paso || 3, 3), PASOS.length);
  renderProyecto();
  $("estContenido")?.scrollIntoView({ behavior: "smooth", block: "start" });
};

window.estGenerarAvatares = () => conCarga("estBtnAvatares", "Creando avatares...", async () => {
  if (proyecto.avatares?.length && !confirm(Object.keys(proyecto.ramas || {}).length
    ? "¿Reemplazar los avatares? El trabajo ya hecho (estilo, landing, guiones) se conserva, pero quedará pensado para los avatares anteriores."
    : "¿Reemplazar los avatares actuales?")) return;
  const { avatares } = await api("POST", `/api/proyectos/${proyecto._id}/ia/avatares`);
  proyecto.avatares = avatares;
  proyecto.paso = Math.max(proyecto.paso || 1, 2);
  renderProyecto();
});

window.estEditarAvatar = (i, campo, valor) => {
  const avatares = proyecto.avatares.map((a, j) => j === i ? { ...a, [campo]: valor } : a);
  guardar({ avatares });
};

// =============================================
// PASO 3: ESTILO (del avatar elegido)
// =============================================
const colores = (e) => [e.fondo, e.color1, e.color2, e.acento]
  .map(v => String(v || "").match(/#[0-9a-f]{3,8}\b/i)?.[0])
  .filter(Boolean);

const avTag = () => `<span class="est-chip grupo">Avatar ${esc(av)}</span>`;

function pasoEstilo() {
  const r = R();
  const props = r.estilosPropuestos || [];
  const elegido = r.estilo;

  return `
  <div class="est-card">
    <div class="est-card-row">
      <div>
        <h3>Estilo de la landing ${avTag()}</h3>
        <p class="est-muted">Pensado para ${esc(resumenAvatar(avatarActual()))}. La IA evita los estilos que ya usaste y el del otro avatar.</p>
      </div>
      <button id="estBtnEstilos" class="est-btn primary" onclick="estProponerEstilos()">
        <i data-lucide="palette"></i> ${props.length ? "Otras 3 opciones" : "Proponer 3 estilos"}
      </button>
    </div>
  </div>

  ${props.length ? `
    <div class="est-grid three">
      ${props.map((e, i) => `
        <div class="est-card est-estilo ${elegido?.nombre === e.nombre ? "selected" : ""}">
          <div class="est-swatches">${colores(e).map(c => `<span style="background:${esc(c)}" title="${esc(c)}"></span>`).join("")}</div>
          <h3>${esc(e.nombre)}</h3>
          <p>${esc(e.idea)}</p>
          <ul class="est-mini">
            <li><b>Fondo:</b> ${esc(e.fondo)}</li>
            <li><b>Colores:</b> ${esc(e.color1)} / ${esc(e.color2)}</li>
            <li><b>Letra:</b> ${esc(e.tipografia)}</li>
            ${e.mundo ? `<li><b>Mundo:</b> ${esc(e.mundo)}</li>` : `<li><b>Foto:</b> ${esc(e.tipo_foto)}</li>`}
            ${e.recursos ? `<li><b>Recursos:</b> ${esc(e.recursos)}</li>` : ""}
            <li><b>Tono:</b> ${esc(e.tono)}</li>
          </ul>
          <p class="est-muted">${esc(e.por_que)}</p>
          <button class="est-btn ${elegido?.nombre === e.nombre ? "" : "primary"}" onclick="estElegirEstilo(${i}, this)">
            ${elegido?.nombre === e.nombre ? "Elegido ✓" : "Elegir este"}
          </button>
        </div>
      `).join("")}
    </div>
  ` : ""}

  ${elegido ? `
    <div class="est-card">
      <div class="est-card-row">
        <div>
          <h3>Bloque de estilo: ${esc(elegido.nombre)}</h3>
          <p class="est-muted">Va primero en cada imagen. Solo lleva lo que se repite en TODAS: la escena de cada imagen va en su prompt. Corrige cualquier campo y se guarda solo.</p>
        </div>
        <button class="est-btn" onclick="estCopiarBloque()"><i data-lucide="copy"></i> Copiar</button>
      </div>
      ${camposEstiloHTML(r, elegido)}
    </div>
    ${siguiente(4, "Seguir con la landing")}
  ` : ""}
  `;
}

window.estProponerEstilos = () => conCarga("estBtnEstilos", "Pensando estilos...", async () => {
  const { rama } = await api("POST", urlRama("ia/estilos"));
  ponerRama(rama);
  renderProyecto();
});

window.estElegirEstilo = (i, boton) => conCarga(boton, "Armando bloque...", async () => {
  const estilo = R().estilosPropuestos[i];
  const { rama } = await api("POST", urlRama("estilo"), { estilo });
  ponerRama(rama);
  renderProyecto();
});

// ---------- Bloque de estilo por etiquetas (TIPO DE IMAGEN, DISEÑO GRÁFICO, PRECIO…) ----------
const ETIQUETAS_ESTILO = [
  ["tipo", "TIPO DE IMAGEN"], ["diseno", "DISEÑO GRÁFICO"], ["precio", "PRECIO"], ["regla", "REGLA"],
  ["producto", "PRODUCTO"], ["tamano", "TAMAÑO REAL"], ["noAgregues", "NO agregues"], ["personas", "PERSONAS"], ["texto", "TEXTO"]
];
const ESTILO_AUTO = new Set(["producto", "tamano", "noAgregues"]);
const prefijoEtiqueta = (k, t) => (k === "noAgregues" ? "NO agregues " : k === "diseno" ? "DISEÑO GRÁFICO (encima de la foto): " : `${t}: `);
function camposDeBloque(texto) {
  const out = {};
  for (const linea of String(texto || "").split("\n")) {
    for (const [k, t] of ETIQUETAS_ESTILO) {
      const pre = prefijoEtiqueta(k, t);
      if (linea.startsWith(pre)) out[k] = linea.slice(pre.length).trim();
      else if (k === "diseno" && linea.startsWith("DISEÑO GRÁFICO: ")) out[k] = linea.slice(16).trim();
    }
  }
  return out;
}
function camposEstiloHTML(r, e) {
  const c = camposDeBloque(r.bloqueEstilo);
  const colores = [e.fondo, e.color1, e.color2, e.acento].map(v => String(v || "")).filter(Boolean)
    .map(v => ({ txt: v.replace(/#[0-9a-f]{6}\b/i, "").trim(), hex: (v.match(/#[0-9a-f]{6}\b/i) || [])[0] || "" }))
    .filter((x, i, a) => a.findIndex(y => y.txt === x.txt && y.hex === x.hex) === i);
  return `<div class="est-estilo-campos">
    ${ETIQUETAS_ESTILO.map(([k, t]) => `<div class="est-estilo-campo">
      <label><b>${t}</b>${ESTILO_AUTO.has(k) ? ` <span class="est-hint">· se llena solo desde la Ficha</span>` : ""}</label>
      ${k === "diseno" && colores.length ? `<div class="est-paleta">${colores.map(x => `<span title="${esc(x.txt)}"><i style="background:${x.hex || "transparent"}"></i>${esc(x.txt || x.hex)}</span>`).join("")}</div>` : ""}
      ${ESTILO_AUTO.has(k)
        ? `<div class="est-estilo-auto">${esc(c[k] || "")}</div>`
        : `<textarea class="est-code" rows="${k === "diseno" ? 6 : 2}" data-campo="${k}" onchange="estGuardarCampoEstilo()">${esc(c[k] || "")}</textarea>`}
    </div>`).join("")}
  </div>`;
}
window.estGuardarCampoEstilo = async () => {
  const campos = {};
  document.querySelectorAll(".est-estilo-campos textarea[data-campo]").forEach(t => { campos[t.dataset.campo] = t.value.trim(); });
  await guardarRama({ estiloCampos: campos });
};
window.estCopiarBloque = () => copiar(limpiarFuentes(R().bloqueEstilo || ""));

// =============================================
// PASO 4: LANDING (del avatar elegido)
// =============================================
function pasoLanding() {
  const r = R();
  if (!r.estilo) {
    return `<div class="est-card"><div class="est-alert warn">Primero elige el estilo del avatar ${esc(av)} en el paso 3.</div>${siguiente(3, "Ir al estilo")}</div>`;
  }
  const secs = r.secciones || [];
  const hechas = secs.filter(x => x.hecha).length;
  const conPrompt = secs.filter(x => x.prompt).length;
  const normal = formatoDe(proyecto) === "normal";
  const tipos = tiposSeccion();
  const fueraDeFormato = secs.filter(x => !tipos[x.tipo]).length;

  return `
  <div class="est-card">
    <div class="est-card-row">
      <div>
        <h3>Landing ${avTag()} <span class="est-chip">${esc(FORMATOS[formatoDe(proyecto)].nombre)}</span></h3>
        <p class="est-muted">${normal
          ? "Landing normal: imágenes cuadradas 1:1 + textos para pegar en Shopify. En Gemini: chat nuevo por imagen → adjunta la foto real → pega \"estilo + prompt\"."
          : "Ban page: imágenes 9:16. En Gemini: chat nuevo por imagen → adjunta la foto real → pega \"estilo + prompt\"."} ${secs.length ? `${conPrompt}/${secs.length} prompts · ${hechas} imágenes hechas` : ""}</p>
        <p class="est-hint">El orden y el diseño de cada sección salen de <a href="#" onclick="goTo('plantilla'); return false;">Mi plantilla</a>.</p>
        ${lineaGastoIA()}
      </div>
      <div class="est-actions">
        <button id="estBtnSecciones" class="est-btn" onclick="estProponerSecciones()"><i data-lucide="layout-list"></i> ${secs.length ? "Volver a proponer" : "Proponer secciones"}</button>
        ${secs.some(x => !SIN_TITULAR.has(x.tipo) && !(x.titulares || []).length) ? `<button id="estBtnTitulares" class="est-btn primary" onclick="estProponerTitulares()"><i data-lucide="type"></i> Proponer titulares</button>` : ""}
        ${secs.length ? `<button id="estBtnTodos" class="est-btn primary" onclick="estGenerarTodos()" ${generandoTodo ? "disabled" : ""}><i data-lucide="sparkles"></i> Generar prompts faltantes</button>` : ""}
        ${secs.length ? `<button id="estBtnImgsTodas" class="est-btn primary" onclick="estGenerarTodasImagenes()" ${generandoImgs ? "disabled" : ""}>${generandoImgs ? `<span class="est-spin"></span> Imagen ${generandoImgs.hechas + 1} de ${generandoImgs.total}...` : `<i data-lucide="images"></i> Generar todas las imágenes`}</button>` : ""}
        ${secs.some(x => imagenes.some(m => m.rama === av && m.seccion === x.id && !m.capa && !m.media)) ? `<button id="estBtnZip" class="est-btn" onclick="estDescargarZip()"><i data-lucide="download"></i> Descargar todas (ZIP)</button>` : ""}
      </div>
    </div>
  </div>

  ${fueraDeFormato ? `<div class="est-alert warn">Hay ${fueraDeFormato} sección(es) del otro formato. Dale a "Volver a proponer" para armar la landing en ${esc(FORMATOS[formatoDe(proyecto)].nombre)}.</div>` : ""}

  ${tarjetaTextos(r)}

  <div class="est-secciones">
    ${secs.map((x, i) => tarjetaSeccion(x, i, i + 1)).join("")}
  </div>

  ${secs.length ? `
    <div class="est-card est-add">
      <select id="estNuevaTipo">${Object.entries(tipos).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join("")}</select>
      <button class="est-btn" onclick="estAgregarSeccion()"><i data-lucide="plus"></i> Agregar sección</button>
    </div>
    ${siguiente(5, "Seguir con los anuncios")}
  ` : ""}
  `;
}

// ---------- Titulares: elige uno (o escribe el tuyo) antes de escribir el prompt ----------
const SIN_TITULAR = new Set(["galeria", "antes_despues", "foto_real"]);
// Secciones sin prompt: usan tu foto real de la Ficha
const SIN_PROMPT = new Set(["foto_real"]);
function bloqueFotoReal(x) {
  const uso = proyecto.ficha?.usoFotos || [];
  const fotos = (proyecto.fotos || []).map((f, i) => ({ f, i })).filter(o => uso[o.i] !== "referencia");
  return `<div class="est-foto-real">
    <p class="est-muted">Esta sección no se genera con IA: va tu <b>foto real</b> del producto, a todo lo ancho. Toca la que quieres usar${varianteDe(x.tipo, x.variante)?.id === "cinta" ? " (la cinta de texto se la pones en Canva)" : ""}.</p>
    ${fotos.length ? `<div class="est-foto-real-lista">${fotos.map(o => `<button title="Usar esta foto" onclick="estUsarFotoReal('${esc(x.id)}', ${o.i})"><img src="${o.f}" alt="Foto ${o.i + 1}"></button>`).join("")}</div>`
      : `<div class="est-alert warn">No tienes fotos marcadas "Producto solo" en la Ficha.</div>`}
  </div>`;
}
// Las fotos del proyecto llegan como URL (para ahorrar ancho de banda): para reenviarlas se vuelven data URL
async function aDataUrl(src) {
  if (!src || String(src).startsWith("data:")) return src;
  const blob = await (await fetch(src)).blob();
  return await new Promise((ok, mal) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = mal; r.readAsDataURL(blob); });
}
window.estUsarFotoReal = async (idSeccion, i) => {
  const dataUrl = await aDataUrl((proyecto.fotos || [])[i]).catch(() => null);
  if (!dataUrl) return;
  try {
    const { imagen, rama } = await api("POST", `/api/proyectos/${proyecto._id}/rama/${av}/imagenes`, { seccion: idSeccion, dataUrl });
    imagenes.push(imagen); ponerRama(rama);
    avisar("Foto real puesta ✓");
    renderPaso();
  } catch (e) { avisar(e.message, "error"); }
};
const mismoTitular = (a, b) => a && b && a.l1 === b.l1 && (a.l2 || "") === (b.l2 || "");
function bloqueTitular(x, i) {
  if (SIN_TITULAR.has(x.tipo)) return "";
  const ops = x.titulares || [];
  const t = x.titular;
  const usado = t || ops[0];
  return `<details class="est-titulares">
    <summary class="est-card-row"><b>Titular</b>${usado ? `<span class="est-tit-elegido">"${esc(usado.l1)}" / <span>"${esc(usado.l2 || "")}"</span></span>` : `<span class="est-hint">lo escribe la IA sola</span>`}<span class="est-hint">· cambiar</span></summary>
    ${ops.length ? `<div class="est-tit-opciones">${ops.map((o, k) => `<button class="est-tit ${mismoTitular(o, t) ? "on" : ""}" onclick="estElegirTitular(${i}, ${k})"><span>${esc(o.l1)}</span><span class="l2">${esc(o.l2 || "")}</span></button>`).join("")}</div>` : ""}
    <div class="est-tit-propio">
      <input id="tit1-${esc(x.id)}" placeholder="Línea 1 (ej: MANOS LIBRES)" maxlength="40" value="${esc(t?.l1 || "")}">
      <input id="tit2-${esc(x.id)}" placeholder="Línea 2 (ej: ESTILO TODO EL DÍA)" maxlength="40" value="${esc(t?.l2 || "")}">
      <button class="est-btn chico" onclick="estTitularPropio(${i})">Usar este</button>
      <button class="est-btn chico" id="titOtras-${esc(x.id)}" onclick="estOtrosTitulares('${esc(x.id)}')"><i data-lucide="sparkles"></i> ${ops.length ? "Dame otras opciones" : "Proponer titulares"}</button>
    </div>
  </details>`;
}
// Al cambiar el titular, el prompt se pone al día solo (el servidor lo pega en TEXTOS exactos)
async function recargarProyecto() {
  try { proyecto = await api("GET", `/api/proyectos/${proyecto._id}`); } catch {}
  renderPaso();
}
window.estElegirTitular = async (i, k) => {
  await cambiarSecciones(secs => secs.map((x, j) => (j === i ? { ...x, titular: x.titulares[k] } : x)));
  await recargarProyecto();
};
window.estTitularPropio = async (i) => {
  const x = R().secciones[i];
  const l1 = ($(`tit1-${x.id}`)?.value || "").trim().toUpperCase(), l2 = ($(`tit2-${x.id}`)?.value || "").trim().toUpperCase();
  if (!l1) return avisar("Escribe al menos la línea 1", "error");
  await cambiarSecciones(secs => secs.map((s, j) => (j === i ? { ...s, titular: { l1, l2 } } : s)));
  await recargarProyecto();
};
window.estOtrosTitulares = (id) => conCarga(`titOtras-${id}`, "Pensando...", async () => {
  const { rama } = await api("POST", urlRama("ia/titulares"), { seccion: id });
  ponerRama(rama);
  renderPaso();
});
window.estProponerTitulares = () => conCarga("estBtnTitulares", "Pensando titulares...", async () => {
  const { rama } = await api("POST", urlRama("ia/titulares"));
  ponerRama(rama);
  renderPaso();
});

const editandoPrompt = new Set();
window.estVerPrompt = (id, editar) => { if (editar) editandoPrompt.add(id); else editandoPrompt.delete(id); renderPaso(); };
// Etiquetas del prompt en negrita (FOTOGRAFÍA REAL, COMPOSICIÓN, TEXTOS (exactos), PRECIO…) y números de la composición resaltados
const ETIQUETAS_PROMPT = /^(Los únicos textos de esta imagen[^\n]*|FOTOGRAFÍA REAL|COMPOSICIÓN[^:\n]*:|TEXTOS \(exactos\):|TEXTOS:|IDEA:|ZONA LIBRE:|MARGEN ABAJO|PRECIO \(cópialo EXACTO[^)]*\):|PROHIBIDO EN ESTA IMAGEN:|TEXTOS QUE NO DEBEN SALIR[^:]*:|VARIANTES EN ESTA SECCIÓN[^:]*:|OFERTA EN ESTA SECCIÓN[^:]*:|TEXTO PARA SHOPIFY|FOTO \d+[^\n]*|IMAGEN (ANTES|DESPUÉS)|Titular:|No escribas ningún otro texto[^\n]*|Ningún texto tapa[^\n]*)/;
function promptFormateado(texto) {
  return String(texto || "").split("\n").map(l => {
    const e = esc(l);
    const m = l.match(ETIQUETAS_PROMPT);
    if (m) return `<div><b>${esc(m[0])}</b>${esc(l.slice(m[0].length))}</div>`;
    const n = l.match(/^(\d+\))\s/);
    if (n) return `<div class="num"><b>${esc(n[1])}</b>${esc(l.slice(n[1].length))}</div>`;
    return e ? `<div>${e}</div>` : `<div class="vacio"></div>`;
  }).join("");
}

function tarjetaSeccion(x, i, numero) {
  return `
  <article class="est-sec ${x.hecha ? "hecha" : ""}" id="sec-${esc(x.id)}">
    <div class="est-sec-head">
      <span class="est-sec-n">${numero}</span>
      <div class="est-sec-info">
        <strong>${esc(x.titulo)}</strong>${fallidasIA.has(x.id) ? ` <span class="est-chip est-chip-error" title="${esc(fallidasIA.get(x.id))}">⚠ No salió la imagen</span>` : ""}
        <div class="est-sec-tags">
          <span class="est-chip est-aida ${etapaDe(x.tipo)}" title="AIDA: ${esc(ETAPAS_AIDA[etapaDe(x.tipo)].meta)}">${ETAPAS_AIDA[etapaDe(x.tipo)].nombre}</span>
          <span class="est-chip">${esc(x.formato || "9:16")}</span>
          ${(SECCIONES[x.tipo]?.variantes || []).length ? `
            <select class="est-variante" title="Diseño de la sección" onchange="estCambiarVariante(${i}, this.value)">
              ${!varianteDe(x.tipo, x.variante) ? `<option value="">${esc(x.composicion || "Diseño libre")}</option>` : ""}
              ${SECCIONES[x.tipo].variantes.map(v => `<option value="${v.id}" ${v.id === x.variante ? "selected" : ""}>Diseño: ${esc(v.nombre)}</option>`).join("")}
            </select>` : (x.composicion ? `<span class="est-chip">${esc(x.composicion)}</span>` : "")}
        </div>
        ${x.proposito ? `<p class="est-muted">${esc(x.proposito)}</p>` : ""}
      </div>
      <div class="est-sec-move">
        <button title="Subir" onclick="estMoverSeccion(${i}, -1)">▲</button>
        <button title="Bajar" onclick="estMoverSeccion(${i}, 1)">▼</button>
      </div>
    </div>

    ${bloqueTitular(x, i)}
    ${SIN_PROMPT.has(x.tipo) ? bloqueFotoReal(x) : x.prompt ? (editandoPrompt.has(x.id) ? `
      <textarea class="est-code" rows="14" onchange="estEditarPrompt(${i}, this.value)">${esc(x.prompt)}</textarea>
      <button class="est-link" onclick="estVerPrompt('${esc(x.id)}', false)">Listo</button>
    ` : `
      <div class="est-prompt-vista">${promptFormateado(x.prompt)}</div>
      <button class="est-link" onclick="estVerPrompt('${esc(x.id)}', true)"><i data-lucide="pencil"></i> Editar</button>
    `) : `<div class="est-empty">Sin prompt todavía.</div>`}
    ${tiraImagenes(x)}

    <div class="est-sec-actions">
      ${SIN_PROMPT.has(x.tipo) ? "" : `<button class="est-btn ${x.prompt ? "" : "primary"}" id="btnSec-${esc(x.id)}" onclick="estGenerarSeccion('${esc(x.id)}')">
        <i data-lucide="sparkles"></i> ${x.prompt ? "Regenerar" : "Generar prompt"}
      </button>`}
      ${x.prompt ? `<button class="est-btn primary" onclick="estCopiarSeccion(${i})"><i data-lucide="copy"></i> Copiar estilo + prompt</button>` : ""}
      ${x.prompt ? `<label class="est-check"><input type="checkbox" ${x.hecha ? "checked" : ""} onchange="estMarcarHecha(${i}, this.checked)"> Imagen hecha</label>` : ""}
      <button class="est-btn ghost danger" title="Quitar sección" onclick="estQuitarSeccion(${i})"><i data-lucide="x"></i></button>
    </div>
  </article>`;
}

// ---------- Imágenes de cada sección (las que sacas de Gemini) ----------
const imgsDe = (idSeccion) => imagenes.filter(i => i.rama === av && i.seccion === idSeccion && !i.capa);
const MAX_IMGS_SECCION = 6;

function tiraImagenes(x) {
  const imgs = imgsDe(x.id);
  return `
  <div class="est-imgs" ondragover="event.preventDefault(); this.classList.add('soltar')" ondragleave="this.classList.remove('soltar')" ondrop="estSoltarImagen(event, '${esc(x.id)}')">
    ${imgs.map(im => `
      <div class="est-img ${im.revision && !im.revision.ok ? "mala" : ""}">
        <a href="/api/imagenes/${esc(im._id)}" target="_blank" rel="noopener" title="Ver en grande"><img src="/api/imagenes/${esc(im._id)}" alt="Imagen de ${esc(x.titulo)}" loading="lazy"></a>
        ${im.origen === "ia" ? `<span class="est-img-ia">IA</span>` : ""}
        <button title="Quitar imagen" onclick="estQuitarImagen('${esc(im._id)}')">✕</button>
        ${im.revision ? (im.revision.ok
          ? `<span class="est-img-rev ok" title="La revisión no encontró precios raros, textos prohibidos ni palabras sin sentido">✓ Textos OK</span>`
          : `<span class="est-img-rev mal" title="${esc(im.revision.problemas.map(p => p.texto).join("\n"))}">⚠ Revisar</span>`)
          : `<button class="est-img-rev nada" id="rev-${esc(im._id)}" onclick="estRevisarImagen('${esc(im._id)}')" title="La IA lee los textos de la imagen y los compara con la Ficha">🔍 Revisar</button>`}
      </div>`).join("")}
    ${(() => {
      const mala = [...imgs].reverse().find(im => im.revision && !im.revision.ok);
      return mala ? `<div class="est-alert warn est-rev-lista"><b>⚠ La revisión encontró:</b><ul>${mala.revision.problemas.map(p => `<li>${esc(p.texto)}</li>`).join("")}</ul>${x.prompt ? `<button class="est-btn chico" onclick="estGenerarImagenIA('${esc(x.id)}')"><i data-lucide="refresh-cw"></i> Regenerar</button>` : ""}</div>` : "";
    })()}
    ${imgs.length < MAX_IMGS_SECCION ? `
      <label class="est-img add" id="imgAdd-${esc(x.id)}">
        <input type="file" accept="image/png,image/jpeg,image/webp" multiple hidden onchange="estSubirImagen('${esc(x.id)}', this.files); this.value=''">
        <i data-lucide="upload"></i><span>${imgs.length ? "Agregar otra" : "Subir la imagen de Gemini"}</span>
      </label>
      ${x.prompt ? (generandoIA.has(x.id)
        ? `<div class="est-img add ia ocupado"><span class="est-spin"></span><span>Creando con IA... (hasta 1 min)</span></div>`
        : `<button class="est-img add ia" id="imgIA-${esc(x.id)}" title="Crea la imagen con Grok Imagine usando el estilo, este prompt y tus fotos reales" onclick="estGenerarImagenIA('${esc(x.id)}')">
            <i data-lucide="wand-sparkles"></i><span>Generar con IA</span><small>~$${costoIA().toFixed(2)} USD</small>
          </button>`) : ""}` : ""}
  </div>`;
}

// Comprime para la web: máximo 1920 px de lado, JPG de buena calidad
function comprimirImagen(file, max = 1920, calidad = 0.88) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const escala = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * escala);
      c.height = Math.round(img.height * escala);
      const ctx = c.getContext("2d");
      ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height);   // PNG transparente → fondo blanco
      ctx.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve({ dataUrl: c.toDataURL("image/jpeg", calidad), ancho: c.width, alto: c.height });
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("No se pudo leer la imagen")); };
    img.src = url;
  });
}

window.estSubirImagen = async (idSeccion, files) => {
  const libres = MAX_IMGS_SECCION - imgsDe(idSeccion).length;
  const archivos = [...(files || [])].filter(f => /^image\//.test(f.type)).slice(0, libres);
  if (!archivos.length) return;
  const avInicio = av;
  const etiqueta = $(`imgAdd-${idSeccion}`);
  if (etiqueta) etiqueta.innerHTML = `<span class="est-spin"></span><span>Subiendo...</span>`;
  let subidas = 0;
  for (const f of archivos) {
    try {
      const { dataUrl, ancho, alto } = await comprimirImagen(f);
      const { imagen, rama } = await api("POST", `/api/proyectos/${proyecto._id}/rama/${avInicio}/imagenes`, { seccion: idSeccion, dataUrl, ancho, alto });
      imagenes.push(imagen);
      if (av === avInicio) ponerRama(rama);
      subidas++;
    } catch (err) { avisar(err.message, "error"); break; }
  }
  if (subidas) avisar(subidas === 1 ? "Imagen guardada ✓" : `${subidas} imágenes guardadas ✓`);
  if (tab === 4) renderPaso();
};
// ---------- Generar con IA (Grok Imagine) ----------
// Fotos de la Ficha que la IA usa como referencia, recordadas por proyecto en este navegador.
// [] = ninguna elegida: la IA usa sola las 3 primeras que sirven. Más de 3: van 2 sueltas + una hoja con todas.
function refsIA() {
  const n = (proyecto?.fotos || []).length;
  let r = null;
  try { r = JSON.parse(localStorage.getItem(`est_refs_${proyecto._id}`) || "null"); } catch {}
  if (!Array.isArray(r)) return Array.from({ length: Math.min(3, n) }, (_, i) => i);
  return r.filter(i => Number.isInteger(i) && i >= 0 && i < n);
}
const guardarRefsIA = (r) => { try { localStorage.setItem(`est_refs_${proyecto._id}`, JSON.stringify(r)); } catch {} renderPaso(); };
window.estRefIA = (i) => {
  const r = refsIA();
  guardarRefsIA(r.includes(i) ? r.filter(x => x !== i) : [...r, i].sort((a, b) => a - b));
};
window.estRefsTodas = (todas) => guardarRefsIA(todas ? (proyecto.fotos || []).map((_, i) => i) : []);
// Hoja con todas las fotos elegidas (la IA solo recibe 3 imágenes: así ve todas)
const cargarImg = (src) => new Promise((ok, mal) => { const im = new Image(); im.onload = () => ok(im); im.onerror = mal; im.src = src; });
async function hojaRefsIA(r) {
  if (r.length <= 3) return null;
  try {
    const imgs = await Promise.all(r.map(i => cargarImg(proyecto.fotos[i])));
    const cols = Math.ceil(Math.sqrt(imgs.length)), filas = Math.ceil(imgs.length / cols), celda = 420, sep = 12;
    const cv = document.createElement("canvas");
    cv.width = cols * celda + (cols + 1) * sep; cv.height = filas * celda + (filas + 1) * sep;
    const ctx = cv.getContext("2d");
    ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, cv.width, cv.height);
    imgs.forEach((im, k) => {
      const x = sep + (k % cols) * (celda + sep), y = sep + Math.floor(k / cols) * (celda + sep);
      const e = Math.min(celda / im.naturalWidth, celda / im.naturalHeight);
      const w = im.naturalWidth * e, h = im.naturalHeight * e;
      ctx.drawImage(im, x + (celda - w) / 2, y + (celda - h) / 2, w, h);
    });
    return cv.toDataURL("image/jpeg", 0.85);
  } catch { return null; }
}
async function cuerpoRefsIA() {
  const refs = refsIA();
  return { refs, hoja: await hojaRefsIA(refs) };
}

const costoIA = () => {
  const g = gastoIA || { precioImagen: 0.04, precioReferencia: 0.01 };
  return g.precioImagen + g.precioReferencia * Math.min(3, refsIA().length || 3);
};

function lineaGastoIA() {
  if (gastoIA === null) {
    gastoIA = undefined;
    api("GET", "/api/ia/gasto").then(g => { gastoIA = g; if (tab === 4) renderPaso(); }).catch(() => { gastoIA = null; });
    return "";
  }
  if (!gastoIA) return "";
  const pct = gastoIA.limite > 0 ? Math.min(100, gastoIA.usd / gastoIA.limite * 100) : 100;
  return `
  <div class="est-gasto-ia">
    <i data-lucide="wand-sparkles"></i>
    <span>Imágenes con IA este mes: <b>$${gastoIA.usd.toFixed(2)}</b> de $${gastoIA.limite.toFixed(2)} USD · ${gastoIA.imagenes} imagen(es)</span>
    <span class="est-gasto-barra"><i style="width:${pct.toFixed(0)}%"></i></span>
    <button class="est-link" onclick="estLimiteIA()">Cambiar límite</button>
  </div>
  <label class="est-check est-hint" style="display:flex;gap:6px;align-items:center;margin-top:4px"><input type="checkbox" ${gastoIA.autoRegenerar ? "checked" : ""} onchange="estAutoRegenerar(this.checked)"> Cada imagen se revisa sola (precios, textos prohibidos y palabras raras). Rehacerla 1 vez si la revisión encuentra un error (cuesta otra imagen).</label>
  ${(proyecto.fotos || []).length ? `
  <div class="est-refs-ia">
    <span>Fotos que la IA copia (toca para elegir). Funcionan mejor las del producto solo, nítido y con fondo limpio.
      <button class="est-link" onclick="estRefsTodas(true)">Todas</button> · <button class="est-link" onclick="estRefsTodas(false)">Ninguna</button></span>
    <div>${proyecto.fotos.map((src, i) => `<button class="${refsIA().includes(i) ? "sel" : ""}" onclick="estRefIA(${i})" title="Foto ${i + 1}"><img src="${src}" alt="Foto ${i + 1}"></button>`).join("")}</div>
    <small class="est-hint">${(() => { const n = refsIA().length; return !n ? "Sin elegir: la IA usa sola las 3 primeras que sirven." : n <= 3 ? `${n} elegida${n === 1 ? "" : "s"}.` : `${n} elegidas: van las 2 primeras sueltas y una hoja con las ${n} juntas (la IA solo recibe 3 imágenes).`; })()}</small>
  </div>` : `<p class="est-hint">Para generar con IA sube primero fotos reales del producto en la Ficha.</p>`}`;
}

window.estLimiteIA = async () => {
  const v = prompt("Límite de gasto mensual para imágenes con IA (USD). 0 = apagado.", String(gastoIA?.limite ?? 5));
  if (v === null) return;
  try {
    gastoIA = await api("PUT", "/api/ia/gasto", { limite: Number(String(v).replace(",", ".")) });
    avisar("Límite guardado ✓");
    renderPaso();
  } catch (err) { avisar(err.message, "error"); }
};

window.estGenerarImagenIA = async (idSeccion) => {
  if (generandoIA.has(idSeccion)) return;
  if (!(proyecto.fotos || []).length) { avisar("Primero sube fotos reales del producto en la Ficha (paso 1). Sin fotos la IA inventa otro producto.", "error"); return; }
  const avInicio = av;
  generandoIA.add(idSeccion);
  renderPaso();
  try {
    const { imagen, rama, gasto, revision, rehecha } = await api("POST", `/api/proyectos/${proyecto._id}/rama/${avInicio}/ia/imagen/${idSeccion}`, await cuerpoRefsIA());
    imagenes.push(imagen);
    if (av === avInicio) ponerRama(rama);
    gastoIA = gasto;
    if (revision && !revision.ok) avisar(`Imagen creada${rehecha ? " (se rehízo 1 vez)" : ""}, pero la revisión encontró ${revision.problemas.length} problema(s): míralo debajo de la imagen.`, "error");
    else avisar(`Imagen creada ✓${revision ? " Textos revisados" : ""}${rehecha ? " (se rehízo 1 vez)" : ""}. Si no te gusta, quítala y genera otra.`);
  } catch (err) {
    avisar(err.message, "error");
    api("GET", "/api/ia/gasto").then(g => { gastoIA = g; }).catch(() => {});
  } finally {
    generandoIA.delete(idSeccion);
    if (tab === 4) renderPaso();
  }
};

window.estRevisarImagen = (id) => conCarga(`rev-${id}`, "Revisando...", async () => {
  const { imagen } = await api("POST", `/api/proyectos/${proyecto._id}/rama/${av}/imagenes/${id}/revisar`);
  imagenes = imagenes.map(i => (i._id === id ? imagen : i));
  avisar(imagen.revision?.ok ? "Textos OK ✓" : `La revisión encontró ${imagen.revision?.problemas?.length || 0} problema(s)`, imagen.revision?.ok ? "ok" : "error");
  renderPaso();
});
window.estAutoRegenerar = async (v) => {
  try { gastoIA = await api("PUT", "/api/ia/gasto", { autoRegenerar: v }); avisar(v ? "Se rehará 1 vez si la revisión encuentra un error" : "Ya no se rehace sola"); }
  catch (e) { avisar(e.message, "error"); }
};

window.estSoltarImagen = (e, idSeccion) => {
  e.preventDefault();
  e.currentTarget?.classList.remove("soltar");
  estSubirImagen(idSeccion, e.dataTransfer?.files);
};
window.estQuitarImagen = async (id) => {
  if (!confirm("¿Quitar esta imagen?")) return;
  try {
    await api("DELETE", `/api/imagenes/${id}`);
    imagenes = imagenes.filter(i => i._id !== id);
    renderPaso();
  } catch (err) { avisar(err.message, "error"); }
};

window.estProponerSecciones = () => conCarga("estBtnSecciones", "Armando estructura...", async () => {
  if (R().secciones?.length && !confirm("¿Reemplazar las secciones de este avatar y sus prompts?")) return;
  const { rama } = await api("POST", urlRama("ia/secciones"));
  ponerRama(rama);
  renderPaso();
});

async function generarSeccion(id) {
  const avDeLaPeticion = av;
  const { seccion } = await api("POST", urlRama(`ia/seccion/${id}`));
  if (av !== avDeLaPeticion) return;   // cambiaste de avatar mientras se generaba
  const r = R();
  const secciones = r.secciones.map(x => x.id === id ? seccion : x);
  ponerRama({ ...r, secciones });
}

window.estGenerarSeccion = (id) => conCarga(`btnSec-${id}`, "Escribiendo...", async () => {
  await generarSeccion(id);
  renderPaso();
  $(`sec-${id}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
});

// ---------- Generar todas las imágenes (una por una, sin historial: cada una es una petición nueva) ----------
const espera = (ms) => new Promise(r => setTimeout(r, ms));
window.estGenerarTodasImagenes = async () => {
  if (generandoImgs || generandoTodo) return;
  if (!(proyecto.fotos || []).length) return avisar("Primero sube fotos reales del producto en la Ficha (paso 1).", "error");
  const avInicio = av;
  const secs = (R().secciones || []).filter(x => !SIN_PROMPT.has(x.tipo));
  let lista = secs.filter(x => !x.hecha);
  if (!lista.length) {
    if (!confirm("Todas las secciones ya tienen imagen. ¿Rehacer todas?")) return;
    lista = [...secs];
  } else if (lista.length < secs.length && confirm(`${secs.length - lista.length} sección(es) ya tienen imagen y se saltan. ¿Prefieres rehacer TODAS?`)) lista = [...secs];
  try { gastoIA = await api("GET", "/api/ia/gasto"); } catch {}
  const g = gastoIA || { precioImagen: 0.04, precioReferencia: 0.01, queda: 0 };
  const costo = lista.length * (g.precioImagen + g.precioReferencia * Math.min(3, refsIA().length || Math.min(3, (proyecto.fotos || []).length)));
  if (g.queda !== undefined && costo > g.queda + 1e-9) return avisar(`No alcanza el límite del mes: ${lista.length} imágenes cuestan unos $${costo.toFixed(2)} USD y te quedan $${Number(g.queda).toFixed(2)}. Súbelo o genera menos.`, "error");
  if (!confirm(`Se van a crear ${lista.length} imágenes, unos $${costo.toFixed(2)} USD.\nTe quedan $${Number(g.queda ?? 0).toFixed(2)} de $${Number(g.limite ?? 0).toFixed(2)} este mes.\n\n¿Empezar?`)) return;
  generandoImgs = { hechas: 0, total: lista.length };
  let ok = 0, conAviso = 0;
  if (tab === 4) renderPaso();
  for (const sec of lista) {
    if (av !== avInicio) break;
    fallidasIA.delete(sec.id);
    try {
      if (!R().secciones.find(x => x.id === sec.id)?.prompt) await generarSeccion(sec.id);   // sin prompt: primero se escribe
      let ultimo = null;
      for (let intento = 0; intento < 3; intento++) {
        try {
          const { imagen, rama, gasto, revision } = await api("POST", `/api/proyectos/${proyecto._id}/rama/${avInicio}/ia/imagen/${sec.id}`, await cuerpoRefsIA());
          imagenes.push(imagen); if (av === avInicio) ponerRama(rama); gastoIA = gasto;
          if (revision && !revision.ok) conAviso++;
          ultimo = null; break;
        } catch (e) {
          ultimo = e;
          if (/límite|Ficha|Máximo|no coinciden|Referencia/i.test(e.message)) break;   // no se arregla reintentando
          await espera(intento === 0 ? 3000 : 8000);
        }
      }
      if (ultimo) throw ultimo;
      ok++;
    } catch (e) {
      fallidasIA.set(sec.id, e.message);
      if (/límite/i.test(e.message)) { avisar(e.message, "error"); break; }
    }
    generandoImgs.hechas++;
    if (tab === 4) renderPaso();
  }
  generandoImgs = null;
  if (tab === 4) renderPaso();
  const malas = lista.filter(x => fallidasIA.has(x.id)).length;
  const revisar = conAviso ? ` ${conAviso} quedaron con ⚠ en la revisión de textos: míralas y regenéralas.` : "";
  avisar(malas ? `${ok} imágenes listas; ${malas} no salieron (marcadas con ⚠). Dales "Generar con IA" otra vez.${revisar}` : `${ok} imágenes listas ✓${revisar || " Ya puedes descargarlas en ZIP."}`, malas || conAviso ? "error" : "ok");
};

// ---------- ZIP con las imágenes numeradas en el orden de la landing (sin librerías: ZIP "guardado", sin compresión) ----------
const TABLA_CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (b) => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = TABLA_CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
export function armarZip(archivos) {
  const enc = new TextEncoder(), partes = [], central = [];
  let pos = 0;
  for (const { nombre, datos } of archivos) {
    const n = enc.encode(nombre), crc = crc32(datos);
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(8, 0, true);
    h.setUint32(14, crc, true); h.setUint32(18, datos.length, true); h.setUint32(22, datos.length, true); h.setUint16(26, n.length, true);
    partes.push(new Uint8Array(h.buffer), n, datos);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true);
    c.setUint32(16, crc, true); c.setUint32(20, datos.length, true); c.setUint32(24, datos.length, true); c.setUint16(28, n.length, true); c.setUint32(42, pos, true);
    central.push(new Uint8Array(c.buffer), n);
    pos += 30 + n.length + datos.length;
  }
  const tamCentral = central.reduce((s, x) => s + x.length, 0);
  const fin = new DataView(new ArrayBuffer(22));
  fin.setUint32(0, 0x06054b50, true); fin.setUint16(8, archivos.length, true); fin.setUint16(10, archivos.length, true);
  fin.setUint32(12, tamCentral, true); fin.setUint32(16, pos, true);
  return new Blob([...partes, ...central, new Uint8Array(fin.buffer)], { type: "application/zip" });
}
const MEDIDAS = { "9:16": [1080, 1920], "1:1": [1080, 1080], "4:5": [1080, 1350], "16:9": [1920, 1080] };
// Lleva la imagen al tamaño exacto del formato sin deformarla (llena y recorta lo que sobra, centrado)
function aTamano(blob, ancho, alto) {
  return new Promise((ok, mal) => {
    const url = URL.createObjectURL(blob), img = new Image();
    img.onload = () => {
      const cv = document.createElement("canvas"); cv.width = ancho; cv.height = alto;
      const k = Math.max(ancho / img.width, alto / img.height);
      const w = img.width * k, h = img.height * k;
      cv.getContext("2d").drawImage(img, (ancho - w) / 2, (alto - h) / 2, w, h);
      URL.revokeObjectURL(url);
      cv.toBlob(b => (b ? ok(b) : mal(new Error("No se pudo preparar la imagen"))), "image/jpeg", 0.92);
    };
    img.onerror = () => { URL.revokeObjectURL(url); mal(new Error("No se pudo leer una imagen")); };
    img.src = url;
  });
}
const nombreArchivo = (s) => String(s || "seccion").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "seccion";
window.estDescargarZip = () => conCarga("estBtnZip", "Armando el ZIP...", async () => {
  const secs = R().secciones || [];
  const base = formatoDe(proyecto) === "normal" ? "1:1" : "9:16";
  const archivos = [];
  for (const [k, x] of secs.entries()) {
    const n = k + 1;   // el número es la posición en la landing (si falta una, se nota el hueco)
    const delaSec = imagenes.filter(m => m.rama === av && m.seccion === x.id && !m.capa && !m.media);
    const img = delaSec[delaSec.length - 1];   // la más reciente de la sección
    if (!img) continue;
    const res = await fetch(`/api/imagenes/${img._id}`, { credentials: "include" });
    if (!res.ok) throw new Error(`No se pudo bajar la imagen de "${x.titulo}"`);
    const [w, h] = MEDIDAS[x.formato || base] || MEDIDAS[base];
    const lista = await aTamano(await res.blob(), w, h);
    archivos.push({ nombre: `${String(n).padStart(2, "0")}-${nombreArchivo(x.titulo || x.tipo)}.jpg`, datos: new Uint8Array(await lista.arrayBuffer()) });
  }
  if (!archivos.length) return avisar("Todavía no hay imágenes en las secciones", "error");
  const enlace = document.createElement("a");
  enlace.href = URL.createObjectURL(armarZip(archivos));
  enlace.download = `${nombreArchivo(proyecto.nombre)}-avatar-${av}.zip`;
  document.body.appendChild(enlace); enlace.click(); document.body.removeChild(enlace);
  setTimeout(() => URL.revokeObjectURL(enlace.href), 5000);
  avisar(`ZIP con ${archivos.length} imágenes ✓`);
});

window.estGenerarTodos = async () => {
  if (generandoTodo) return;
  const avInicio = av;
  const faltan = R().secciones.filter(x => !x.prompt && !SIN_PROMPT.has(x.tipo)).map(x => x.id);
  if (!faltan.length) return avisar("Todas las secciones ya tienen prompt", "ok");
  generandoTodo = true;
  if (R().secciones.some(x => !SIN_TITULAR.has(x.tipo) && !(x.titulares || []).length)) {
    const b = $("estBtnTodos"); if (b) { b.disabled = true; b.innerHTML = `<span class="est-spin"></span> Pensando titulares...`; }
    try { const { rama } = await api("POST", urlRama("ia/titulares")); if (av === avInicio) ponerRama(rama); } catch (e) { avisar(e.message, "error"); }
  }
  let hechos = 0, errores = 0;
  const boton = () => $("estBtnTodos");
  for (const id of faltan) {
    if (av !== avInicio) break;
    if (boton()) { boton().disabled = true; boton().innerHTML = `<span class="est-spin"></span> Escribiendo ${hechos + 1} de ${faltan.length}...`; }
    try { await generarSeccion(id); hechos++; }
    catch (err) {
      errores++;
      avisar(err.message, "error");
      if (/límite/i.test(err.message)) break;
    }
  }
  generandoTodo = false;
  if (tab === 4) renderPaso();
  avisar(errores ? `Listo con ${errores} error(es). Puedes reintentar las que faltan.` : `${hechos} prompts listos ✓`, errores ? "error" : "ok");
};

// Bloques de estilo viejos pedían "tarjetas lisas" (vacías) en reseñas: ahora van llenas
const estiloAlDia = (b) => String(b || "").replace("(salvo las tarjetas lisas de la sección de reseñas o chats).", "Las tarjetas de reseñas y chats van blancas y LLENAS con el texto de cada cliente.");
window.estCopiarSeccion = (i) => {
  const r = R();
  copiar(limpiarFuentes(`${estiloAlDia(r.bloqueEstilo)}\n\n${r.secciones[i].prompt}`));
};

const cambiarSecciones = (fn) => guardarRama({ secciones: fn([...R().secciones]) });

window.estEditarPrompt = (i, v) => cambiarSecciones(secs => secs.map((x, j) => j === i ? { ...x, prompt: v } : x));

window.estMarcarHecha = async (i, v) => {
  await cambiarSecciones(secs => secs.map((x, j) => j === i ? { ...x, hecha: v } : x));
  renderPaso();
};

window.estMoverSeccion = async (i, dir) => {
  const j = i + dir;
  if (j < 0 || j >= R().secciones.length) return;
  await cambiarSecciones(secs => { [secs[i], secs[j]] = [secs[j], secs[i]]; return secs; });
  renderPaso();
};

window.estQuitarSeccion = async (i) => {
  if (!confirm(`¿Quitar "${R().secciones[i].titulo}"?`)) return;
  await cambiarSecciones(secs => secs.filter((_, j) => j !== i));
  renderPaso();
};

window.estCambiarVariante = async (i, id) => {
  const v = varianteDe(R().secciones[i]?.tipo, id);
  await cambiarSecciones(secs => secs.map((x, j) => j === i ? { ...x, variante: id, composicion: v?.nombre || x.composicion } : x));
  if (R().secciones[i]?.prompt) avisar("Diseño cambiado: dale a Regenerar para aplicarlo", "ok");
  renderPaso();
};

window.estAgregarSeccion = async () => {
  const tipo = $("estNuevaTipo")?.value;
  const formato = formatoDe(proyecto);
  const variante = elegirVariante(tipo, cachePlantilla?.[claveProyecto()]);
  const nueva = {
    id: Math.random().toString(36).slice(2, 10), tipo, titulo: SECCIONES[tipo]?.titulo || tipo, grupo: av,
    formato: formatoImagen(tipo, formato), variante, composicion: varianteDe(tipo, variante)?.nombre || "",
    proposito: "", prompt: "", hecha: false
  };
  await cambiarSecciones(secs => [...secs, nueva]);
  renderPaso();
};

// ---------- Landing normal: textos para Shopify ----------
function tarjetaTextos(r) {
  const t = r.textos;
  const fila = (campo, titulo, valor, multilinea = false) => `
    <div class="est-texto">
      <div class="est-texto-head"><b>${titulo}</b><button class="est-mini-btn" onclick="estCopiarTexto('${campo}')"><i data-lucide="copy"></i> Copiar</button></div>
      ${multilinea ? `<pre>${esc(valor)}</pre>` : `<p>${esc(valor)}</p>`}
    </div>`;
  return `
  <div class="est-card est-textos-card">
    <div class="est-card-row">
      <div>
        <h3>Textos para Shopify ${avTag()}</h3>
        <p class="est-muted">El nombre del producto en Shopify y lo que va en el bloque de compra y en las pestañas: título, frase de oferta, beneficios con ✔, descripción, envío y preguntas frecuentes.</p>
      </div>
      <button id="estBtnTextos" class="est-btn ${t ? "" : "primary"}" onclick="estGenerarTextos()"><i data-lucide="type"></i> ${t ? "Volver a escribir" : "Escribir textos"}</button>
    </div>
    ${t ? `
      <div class="est-textos">
        ${fila("titulo", "Título del producto", t.titulo)}
        ${fila("frase_oferta", "Frase encima del precio", t.frase_oferta)}
        ${fila("beneficios", "Beneficios (con ✔)", textoCampo(t, "beneficios"), true)}
        ${fila("descripcion", "Descripción", t.descripcion, true)}
        ${fila("especificaciones", "Detalles y especificaciones", textoCampo(t, "especificaciones"), true)}
        ${fila("envio", "Envío y devoluciones", t.envio, true)}
        ${fila("preguntas", "Preguntas frecuentes", textoCampo(t, "preguntas"), true)}
      </div>` : ""}
  </div>`;
}

function textoCampo(t, campo) {
  if (!t) return "";
  if (campo === "beneficios") return (t.beneficios || []).map(b => `✔ ${b}`).join("\n");
  if (campo === "especificaciones") return (t.especificaciones || []).map(b => `• ${b}`).join("\n");
  if (campo === "preguntas") return (t.preguntas || []).map(q => `${q.pregunta}\n${q.respuesta}`).join("\n\n");
  return String(t[campo] || "");
}

window.estCopiarTexto = (campo) => copiar(textoCampo(R().textos, campo));

window.estGenerarTextos = () => conCarga("estBtnTextos", "Escribiendo textos...", async () => {
  const { rama } = await api("POST", urlRama("ia/textos"));
  ponerRama(rama);
  renderPaso();
});

// =============================================
// PASO 5: ANUNCIOS (copys, ads estáticos y guiones)
// =============================================
let subAnuncio = (() => { try { return localStorage.getItem("est_sub_anuncio") || "copys"; } catch { return "copys"; } })();
let adSel = new Set();
let adFormato = "4:5";

function pasoAnuncios() {
  const r = R();
  const subs = [
    ["copys", "Copys", "type", r.copys?.meta?.length ? "✓" : ""],
    ["ads", "Ads estáticos", "image", (r.ads || []).length ? String((r.ads || []).length) : ""],
    ["guiones", "Guiones de video", "clapperboard", (r.guiones || []).filter(g => g.guion).length ? String((r.guiones || []).filter(g => g.guion).length) : ""]
  ];
  const cuerpo = subAnuncio === "ads" ? pasoAds() : subAnuncio === "guiones" ? pasoGuiones() : pasoCopys();
  return `
  <nav class="est-subtabs">
    ${subs.map(([k, t, i, n]) => `<button class="${subAnuncio === k ? "activa" : ""}" onclick="estSubAnuncio('${k}')"><i data-lucide="${i}"></i> ${t}${n ? ` <em>${n}</em>` : ""}</button>`).join("")}
  </nav>
  ${cuerpo}`;
}

window.estSubAnuncio = (k) => {
  subAnuncio = ["copys", "ads", "guiones"].includes(k) ? k : "copys";
  try { localStorage.setItem("est_sub_anuncio", subAnuncio); } catch {}
  renderPaso();
};

// ---------- Copys ----------
// Repinta los contadores y avisos sin moverte de donde estás
const repintarAqui = () => { const y = window.scrollY; renderPaso(); window.scrollTo(0, y); };
const avisoCorchetes = (t) => { const c = corchetes(t); return c.length ? `<p class="est-copy-aviso"><i data-lucide="alert-triangle"></i> Confirma o borra antes de publicar: ${c.map(x => `<b>${esc(x)}</b>`).join(" · ")}</p>` : ""; };
const contador = (n, max) => `<small class="${n > max ? "rojo" : ""}">${n}/${max}</small>`;
function pasoCopys() {
  const r = R();
  const c = r.copys;
  const op = c?.opciones || { contraEntrega: true, envio: !!proyecto.ficha?.promesas?.envioGratis, precio: false };
  const envioReal = !!proyecto.ficha?.promesas?.envioGratis;
  const a = c?.analisis, tk = c?.tiktokExtra || {};
  return `
  <div class="est-card">
    <div class="est-card-row">
      <div>
        <h3>Copys para Meta y TikTok ${avTag()}</h3>
        <p class="est-muted">Como un media buyer: primero analiza el producto (propuesta de valor, dolores, ángulos y riesgos de políticas) y luego escribe 4 copys con emojis para Meta (AIDA, PAS, beneficio directo y prueba social) y lo de TikTok (texto, caption, ganchos y textos en pantalla), hablándole a ${esc(resumenAvatar(avatarActual()))}. Respeta las políticas de Meta y TikTok, y la prueba social sale solo de tus reseñas y números reales.</p>
      </div>
      <button id="estBtnCopys" class="est-btn ${c ? "" : "primary"}" onclick="estGenerarCopys()"><i data-lucide="sparkles"></i> ${c ? "Escribir otros" : "Escribir copys"}</button>
    </div>
    <div class="est-checks inline">
      <label><input type="checkbox" id="cpContra" ${op.contraEntrega !== false ? "checked" : ""}> Mencionar pago contra entrega</label>
      <label title="${envioReal ? "" : "Marca 'Envío gratis' en la Ficha si es verdad"}"><input type="checkbox" id="cpEnvio" ${op.envio && envioReal ? "checked" : ""} ${envioReal ? "" : "disabled"}> Envío gratis${envioReal ? "" : " (no está en la ficha)"}</label>
      <label><input type="checkbox" id="cpPrecio" ${op.precio ? "checked" : ""}> Poner el precio</label>
    </div>
  </div>
  ${c ? `
    ${a ? `
    <details class="est-card est-analisis" open>
      <summary><h3><i data-lucide="search"></i> Análisis del producto</h3></summary>
      ${a.uvp ? `<p><b>Propuesta de valor:</b> ${esc(a.uvp)}</p>` : ""}
      <div class="est-analisis-cols">
        ${a.dolores.length ? `<div><b>Dolores y deseos</b><ul>${a.dolores.map(x => `<li>${esc(x)}</li>`).join("")}</ul></div>` : ""}
        ${a.angulos.length ? `<div><b>Ángulos</b><ul>${a.angulos.map(x => `<li>${esc(x)}</li>`).join("")}</ul></div>` : ""}
      </div>
      ${a.alertas.length ? `<div class="est-alert warn"><strong>Ojo con las políticas de Meta y TikTok:</strong><ul>${a.alertas.map(x => `<li>${esc(x)}</li>`).join("")}</ul></div>` : ""}
      ${c.testeo ? `<p><b>Cómo testearlos:</b> ${esc(c.testeo)}</p>` : ""}
    </details>` : ""}
    <div class="est-copys">
      ${c.meta.map((v, i) => `
        <article class="est-copy">
          <span class="est-chip">${esc(ENFOQUES_COPY[v.enfoque] || v.enfoque)}</span>
          <label class="est-label">Texto principal <button class="est-mini-btn" onclick="estCopiarCopy(${i}, 'texto_principal')"><i data-lucide="copy"></i> Copiar</button></label>
          <textarea class="est-code" rows="12" onchange="estEditarCopy(${i}, 'texto_principal', this.value)">${esc(v.texto_principal)}</textarea>
          ${avisoCorchetes(v.texto_principal + " " + v.titulo + " " + v.descripcion)}
          <label class="est-label">Título ${contador((v.titulo || "").length, 40)} <button class="est-mini-btn" onclick="estCopiarCopy(${i}, 'titulo')"><i data-lucide="copy"></i></button></label>
          <input class="est-input" value="${esc(v.titulo)}" maxlength="80" onchange="estEditarCopy(${i}, 'titulo', this.value)">
          <label class="est-label">Descripción ${contador((v.descripcion || "").length, 30)} <button class="est-mini-btn" onclick="estCopiarCopy(${i}, 'descripcion')"><i data-lucide="copy"></i></button></label>
          <input class="est-input" value="${esc(v.descripcion)}" maxlength="60" onchange="estEditarCopy(${i}, 'descripcion', this.value)">
        </article>`).join("")}
    </div>
    <div class="est-card est-tiktok">
      <h3><i data-lucide="music-2"></i> TikTok</h3>
      <label class="est-label">Texto del anuncio ${contador(largoTiktok(c.tiktok), 100)} <small class="est-muted">cada emoji cuenta 2</small> <button class="est-mini-btn" onclick="estCopiarTiktok('texto')"><i data-lucide="copy"></i> Copiar</button></label>
      <input class="est-input" value="${esc(c.tiktok)}" maxlength="200" onchange="estEditarTiktok('texto', this.value)">
      ${tk.caption !== undefined ? `
      <label class="est-label">Caption para Spark Ads ${contador(largoTiktok(tk.caption), 150)} <button class="est-mini-btn" onclick="estCopiarTiktok('caption')"><i data-lucide="copy"></i> Copiar</button></label>
      <input class="est-input" value="${esc(tk.caption)}" maxlength="300" onchange="estEditarTiktok('caption', this.value)">
      ${avisoCorchetes(c.tiktok + " " + tk.caption)}
      <div class="est-analisis-cols">
        ${(tk.ganchos || []).length ? `<div><b>Ganchos para los primeros 3 segundos</b><ol>${tk.ganchos.map(x => `<li>${esc(x)}</li>`).join("")}</ol></div>` : ""}
        ${(tk.pantalla || []).length ? `<div><b>Textos en pantalla</b><ol>${tk.pantalla.map(x => `<li>${esc(x)}</li>`).join("")}</ol></div>` : ""}
      </div>` : `<p class="est-hint">Dale <b>Escribir otros</b> para que también te escriba el caption de Spark Ads, los ganchos y los textos en pantalla.</p>`}
    </div>` : ""}
  <div class="est-next"><button class="est-btn primary" onclick="estSubAnuncio('ads')">Seguir con los ads estáticos <i data-lucide="arrow-right"></i></button></div>`;
}

window.estCopiarTiktok = (campo = "texto") => copiar(campo === "caption" ? R().copys?.tiktokExtra?.caption || "" : R().copys?.tiktok || "");
window.estGenerarCopys = () => conCarga("estBtnCopys", "Analizando y escribiendo...", async () => {
  const { rama } = await api("POST", urlRama("ia/copys"), {
    contraEntrega: !!$("cpContra")?.checked, envio: !!$("cpEnvio")?.checked, precio: !!$("cpPrecio")?.checked
  });
  ponerRama(rama);
  renderPaso();
});
window.estCopiarCopy = (i, campo) => copiar(R().copys?.meta?.[i]?.[campo] || "");
window.estEditarCopy = async (i, campo, v) => {
  const c = R().copys; if (!c) return;
  await guardarRama({ copys: { ...c, meta: c.meta.map((x, j) => j === i ? { ...x, [campo]: v } : x) } });
  repintarAqui();
};
window.estEditarTiktok = async (campo, v) => {
  const c = R().copys; if (!c) return;
  await guardarRama({ copys: campo === "caption" ? { ...c, tiktokExtra: { ...(c.tiktokExtra || {}), caption: v } } : { ...c, tiktok: v } });
  repintarAqui();
};

// ---------- Ads estáticos: 18 estructuras de anuncios ganadores, mezcla automática y titulares por anuncio ----------
let adCuantos = 5, adConPrecio = "1", adFecha = "", adPreciosMezcla = null;
function pasoAds() {
  const r = R();
  const ads = r.ads || [];
  const acento = r.estilo?.color2 && /^#[0-9a-f]{3,8}$/i.test(r.estilo.color2) ? r.estilo.color2 : "#3b82f6";
  const libres = Math.max(0, MAX_ADS - ads.length);
  const sel = [...adSel].filter(k => RECETAS_AD[k]);
  const plan = planPrecios(sel);
  const sinImg = ads.filter(a => !imgsAd(a.id).length);
  return `
  <div class="est-card">
    <h3>Ads estáticos ${avTag()}</h3>
    <p class="est-muted">18 estructuras sacadas de anuncios ganadores. Dale <b>Mezcla automática</b> (elige estructuras distintas: máximo 40% con precio, al menos 1 de cada 3 sin persona y una de dolor o comparación) o márcalas a mano. Después revisas el titular de cada uno y le das <b>Generar todos</b>.</p>
    ${!r.estilo ? `<div class="est-alert warn">Sin estilo elegido (paso 3) los anuncios no tendrán tus colores de marca.</div>` : ""}
    <div class="est-ad-ops">
      <span class="est-muted">¿Cuántos?</span>${[3, 5, 8, 10].map(n => `<button class="est-chip-btn ${adCuantos === n ? "activo" : ""}" onclick="estAdCuantos(${n})">${n}</button>`).join("")}
      <span class="est-muted">Con precio:</span>${[["0", "0"], ["1", "1"], ["2", "2"], ["mitad", "La mitad"]].map(([k, t]) => `<button class="est-chip-btn ${adConPrecio === k ? "activo" : ""}" onclick="estAdConPrecio('${k}')">${t}</button>`).join("")}
      <label class="est-muted">Fecha especial <select onchange="estAdFecha(this.value)">${Object.entries(FECHAS_AD).map(([k, t]) => `<option value="${k}" ${adFecha === k ? "selected" : ""}>${t}</option>`).join("")}</select></label>
      <button class="est-btn primary" onclick="estAdMezcla()"><i data-lucide="shuffle"></i> Mezcla automática</button>
    </div>
    <div class="est-ad-grid est-ad-grid-18">
      ${Object.entries(RECETAS_AD).map(([k, e]) => `
        <button class="est-ad-op ${adSel.has(k) ? "sel" : ""} ${(e.conFecha && !adFecha) || (k === "e10" && !adHayPaquetes()) || (e.resenas && !adHayResenas()) ? "apagado" : ""}" title="${esc(e.desc)}" onclick="estAdSel('${k}')">
          <span class="est-ad-mini-img"><img src="/api/anuncios/referencia/${k}" alt="" loading="lazy" onerror="this.replaceWith(document.createRange().createContextualFragment(this.dataset.dib))" data-dib="${esc(dibujar(e.dibujo, acento, "est-ad-dib"))}"></span>
          <span><b>${e.cod}</b> ${esc(e.nombre)}</span>
          <span class="est-ad-tags">${TAGS_AD(e).map(t => `<em>${t}</em>`).join("")}${adSel.has(k) && plan[k] ? `<em class="precio">$ en este</em>` : ""}</span>
        </button>`).join("")}
    </div>
    <div class="est-ad-ops">
      <span class="est-muted">Formato:</span>
      ${Object.entries(FORMATOS_AD).map(([k, f]) => `<button class="est-chip-btn ${adFormato === k ? "activo" : ""}" onclick="estAdFormato('${k}')"><b>${k}</b> ${f.uso}</button>`).join("")}
      <span class="est-muted">${sel.length} marcadas · ${Object.values(plan).filter(Boolean).length} con precio</span>
      <button id="estBtnAds" class="est-btn primary" onclick="estCrearAds()" ${sel.length && libres && !creandoAds ? "" : "disabled"}><i data-lucide="list-checks"></i> Preparar ${sel.length || ""} anuncio${sel.length === 1 ? "" : "s"}</button>
    </div>
    ${!libres ? `<p class="est-hint">Llegaste a ${MAX_ADS} anuncios: quita alguno para crear más.</p>` : ""}
  </div>

  ${ads.length ? `
    <div class="est-card-row" style="margin:4px 0">
      <p class="est-muted">${ads.length} anuncios · ${ads.filter(a => imgsAd(a.id).length).length} con imagen</p>
      ${sinImg.length ? `<button id="estBtnAdsFaltan" class="est-btn primary" onclick="estImagenesAdsFaltantes()" ${creandoAds ? "disabled" : ""}><i data-lucide="wand-sparkles"></i> Generar todos (${sinImg.length}, ~$${(sinImg.length * (costoIA() + 0.01)).toFixed(2)} USD)</button>` : ""}
    </div>
    <div class="est-ads">
      ${ads.map((a, i) => tarjetaAd(a, i, acento)).join("")}
    </div>` : ""}
  <div class="est-next"><button class="est-btn primary" onclick="estSubAnuncio('guiones')">Seguir con los guiones de video <i data-lucide="arrow-right"></i></button></div>`;
}
// Qué anuncios de la selección llevan precio
function planPrecios(sel) {
  if (adPreciosMezcla && sel.every(k => k in adPreciosMezcla)) return Object.fromEntries(sel.map(k => [k, adPreciosMezcla[k]]));
  return Object.fromEntries(conPrecioAsignado(sel, maxConPrecio(sel.length, adConPrecio), () => 0.5).map(x => [x.estructura, x.precio]));
}
function tarjetaAd(a, i, acento) {
  const e = ESTRUCTURAS_AD[a.estructura];
  const imgs = imgsAd(a.id);
  const mala = [...imgs].reverse().find(im => im.revision && !im.revision.ok);
  const t = a.titular;
  return `
  <article class="est-sec est-ad ${imgs.length ? "hecha" : ""}" id="ad-${esc(a.id)}">
    <div class="est-sec-head">
      ${dibujar(e?.dibujo, acento, "est-ad-mini")}
      <div class="est-sec-info">
        <select class="est-variante" title="Cambiar estructura" onchange="estAdEstructura(${i}, this.value)">
          ${e?.vieja ? `<option value="${esc(a.estructura)}" selected>${esc(e.nombre)} (de antes)</option>` : ""}
          ${Object.entries(RECETAS_AD).map(([k, r]) => `<option value="${k}" ${k === a.estructura ? "selected" : ""}>${r.cod} · ${esc(r.nombre)}</option>`).join("")}
        </select>
        <div class="est-sec-tags">
          <span class="est-chip">${esc(a.formato)} · ${esc(FORMATOS_AD[a.formato]?.uso || "")}</span>
          ${e ? `<span class="est-chip">${e.persona === "no" ? "Sin persona" : e.persona === "parcial" ? "Solo manos" : "Con persona"}</span>` : ""}
          <label class="est-check"><input type="checkbox" ${a.precio ? "checked" : ""} ${precioObligatorio(e) || !precioPosible(e) ? "disabled" : ""} onchange="estAdPrecioUno(${i}, this.checked)"> Con precio</label>
          ${a.estructura === "e12" ? `<span class="est-chip">${esc(FECHAS_AD[a.fecha] || "Sin fecha")}</span>` : ""}
        </div>
        <input class="est-input chico" value="${esc(a.nota)}" placeholder="Nota opcional (ej: usar la foto en la cocina)" onchange="estEditarAd(${i}, 'nota', this.value)">
      </div>
    </div>
    <div class="est-titulares">
      <div class="est-card-row"><b>Titular</b>${t ? `<span class="est-tit-elegido">"${esc(t.l1)}" / <span>"${esc(t.l2 || "")}"</span></span>` : `<span class="est-hint">sin titular todavía</span>`}</div>
      ${(a.titulares || []).length ? `<div class="est-tit-opciones">${a.titulares.map((o, k) => `<button class="est-tit ${t && o.l1 === t.l1 && o.l2 === t.l2 ? "on" : ""}" onclick="estAdTitular(${i}, ${k})"><span>${esc(o.l1)}</span><span class="l2">${esc(o.l2 || "")}</span></button>`).join("")}</div>` : ""}
      <button class="est-btn chico" id="adTit-${esc(a.id)}" onclick="estAdOtrosTitulares('${esc(a.id)}')"><i data-lucide="sparkles"></i> ${(a.titulares || []).length ? "Otros titulares" : "Proponer titulares"}</button>
    </div>
    <div class="est-imgs est-ad-imgs">
      ${[...imgs].reverse().map(im => `<div class="est-img ${im.revision && !im.revision.ok ? "mala" : ""}">
        <a href="/api/imagenes/${esc(im._id)}" target="_blank" rel="noopener" title="Ver en grande"><img src="/api/imagenes/${esc(im._id)}" alt="Anuncio" loading="lazy"></a>
        <a class="est-img-bajar" href="/api/imagenes/${esc(im._id)}" download="anuncio-${esc(a.estructura)}.jpg" title="Descargar">⬇</a>
        <button title="Quitar imagen" onclick="estQuitarImagen('${esc(im._id)}')">✕</button>
        ${im.revision ? (im.revision.ok ? `<span class="est-img-rev ok">✓ OK</span>` : `<span class="est-img-rev mal" title="${esc(im.revision.problemas.map(p => p.texto).join("\n"))}">⚠ Revisar</span>`) : ""}
      </div>`).join("")}
      ${adsCreando.has(a.id) ? `<div class="est-img add ia ocupado"><span class="est-spin"></span><span>Creando con IA... (hasta 1 min)</span></div>`
        : `<button class="est-img add ia" id="adIA-${esc(a.id)}" onclick="estImagenAd('${esc(a.id)}')"><i data-lucide="${imgs.length ? "refresh-cw" : "wand-sparkles"}"></i><span>${imgs.length ? "Regenerar" : "Crear imagen"}</span><small>~$${(costoIA() + 0.01).toFixed(2)} USD</small></button>`}
    </div>
    ${mala ? `<div class="est-alert warn est-rev-lista"><b>⚠ La revisión encontró:</b><ul>${mala.revision.problemas.map(p => `<li>${esc(p.texto)}</li>`).join("")}</ul></div>` : ""}
    ${a.prompt ? `<details class="est-ad-prompt"><summary class="est-hint">Ver o editar el prompt</summary><textarea class="est-code" rows="9" onchange="estEditarAd(${i}, 'prompt', this.value)">${esc(a.prompt)}</textarea></details>` : ""}
    <div class="est-sec-actions">
      <button class="est-btn" id="btnAd-${esc(a.id)}" onclick="estGenerarAd('${esc(a.id)}')"><i data-lucide="sparkles"></i> ${a.prompt ? "Reescribir prompt" : "Solo escribir prompt"}</button>
      ${a.prompt ? `<button class="est-btn" onclick="estCopiarAd(${i})"><i data-lucide="copy"></i> Copiar para Gemini</button>` : ""}
      <button class="est-btn ghost danger" title="Quitar anuncio" onclick="estQuitarAd(${i})"><i data-lucide="x"></i></button>
    </div>
  </article>`;
}

const adHayPaquetes = () => (proyecto?.ficha?.oferta?.tipo === "paquetes" && (proyecto.ficha.oferta.paquetes || []).length > 1) || /\d\s*unidades?/i.test(String(proyecto?.ficha?.paquetes || ""));
const adHayResenas = () => resenasConTexto(proyecto?.ficha).length > 0;
window.estAdSel = (k) => {
  const e = RECETAS_AD[k];
  if (e?.resenas && !adHayResenas() && !adSel.has(k)) return avisar("Para este anuncio necesitas reseñas reales con texto en la Ficha", "error");
  if (k === "e10" && !adHayPaquetes() && !adSel.has(k)) return avisar("La tabla de packs necesita paquetes de 1, 2 y 3 unidades en la Ficha (con 2x1 usa E9)", "error");
  if (e?.conFecha && !adFecha && !adSel.has(k)) return avisar("Elige primero una fecha especial (Black Friday, Navidad…)", "error");
  if (adSel.has(k)) adSel.delete(k);
  else if (adSel.size < 10) adSel.add(k);
  else avisar("Máximo 10 a la vez", "error");
  adPreciosMezcla = null;
  renderPaso();
};
window.estAdCuantos = (n) => { adCuantos = n; renderPaso(); };
window.estAdConPrecio = (k) => { adConPrecio = k; adPreciosMezcla = null; renderPaso(); };
window.estAdFecha = (v) => { adFecha = FECHAS_AD[v] !== undefined ? v : ""; if (!adFecha) adSel.delete("e12"); renderPaso(); };
window.estAdFormato = (f) => { adFormato = FORMATOS_AD[f] ? f : "4:5"; renderPaso(); };
window.estAdMezcla = () => {
  const mezcla = mezclarAds({ n: adCuantos, conPrecio: adConPrecio, fecha: adFecha, hayDolor: !!(avatarActual()?.problema || avatarActual()?.palabras), hayPaquetes: adHayPaquetes(), hayResenas: adHayResenas() });
  adSel = new Set(mezcla.map(x => x.estructura));
  adPreciosMezcla = Object.fromEntries(mezcla.map(x => [x.estructura, x.precio]));
  renderPaso();
};

async function generarAd(id) {
  const avDeLaPeticion = av;
  const { ad } = await api("POST", urlRama(`ia/ad/${id}`));
  if (av !== avDeLaPeticion) return;
  const r = R();
  ponerRama({ ...r, ads: (r.ads || []).map(a => a.id === id ? ad : a) });
}
async function titularesAds(ids, botonId) {
  const b = $(botonId); if (b) { b.disabled = true; b.innerHTML = `<span class="est-spin"></span> Pensando titulares...`; }
  try { const { rama } = await api("POST", urlRama("ia/ads-titulares"), { ids }); ponerRama(rama); }
  catch (e) { avisar(e.message, "error"); }
}

// ---------- Imagen del anuncio con IA (cada vez sale una versión nueva) ----------
const imgsAd = (id) => imagenes.filter(i => i.rama === av && i.seccion === `ad-${id}`);
const adsCreando = new Set();
let creandoAds = false;
async function imagenAd(id) {
  const avInicio = av;
  adsCreando.add(id);
  if (tab === 5 && subAnuncio === "ads") renderPaso();
  try {
    const { imagen, ad, gasto, revision } = await api("POST", urlRama(`ia/ad/${id}/imagen`));
    imagenes.push(imagen); gastoIA = gasto || gastoIA;
    if (av === avInicio) { const r = R(); ponerRama({ ...r, ads: (r.ads || []).map(a => (a.id === id ? ad : a)) }); }
    return revision;
  } finally {
    adsCreando.delete(id);
    if (tab === 5 && subAnuncio === "ads") renderPaso();
  }
}
async function imagenesAds(ids) {
  if (!ids.length) return;
  try { gastoIA = await api("GET", "/api/ia/gasto"); } catch {}
  const costo = ids.length * (costoIA() + 0.01);
  if (gastoIA?.queda !== undefined && costo > gastoIA.queda + 1e-9) return avisar(`No alcanza el límite del mes: ${ids.length} imágenes cuestan unos $${costo.toFixed(2)} USD y te quedan $${Number(gastoIA.queda).toFixed(2)}.`, "error");
  if (!confirm(`Se van a crear ${ids.length} imagen${ids.length === 1 ? "" : "es"} de anuncio, unos $${costo.toFixed(2)} USD. ¿Seguir?`)) return;
  creandoAds = true;
  let ok = 0, malas = 0;
  for (const id of ids) {
    try { const rev = await imagenAd(id); ok++; if (rev && !rev.ok) malas++; }
    catch (e) { avisar(e.message, "error"); if (/límite/i.test(e.message)) break; }
  }
  creandoAds = false;
  if (ok) avisar(`${ok} anuncio${ok === 1 ? "" : "s"} con imagen ✓${malas ? ` · ${malas} con ⚠ para revisar` : ""}`, malas ? "error" : "ok");
  if (tab === 5) renderPaso();
}
window.estImagenAd = async (id) => {
  if (adsCreando.has(id)) return;
  if (!confirm(`¿Crear ${imgsAd(id).length ? "otra versión de este anuncio" : "la imagen de este anuncio"}? Unos $${(costoIA() + 0.01).toFixed(2)} USD.`)) return;
  try { const rev = await imagenAd(id); if (rev && !rev.ok) avisar("La imagen salió con ⚠: mira lo que encontró la revisión", "error"); } catch (e) { avisar(e.message, "error"); }
};
window.estImagenesAdsFaltantes = () => imagenesAds((R().ads || []).filter(a => !imgsAd(a.id).length).map(a => a.id));
// Preparar: crea los anuncios y pide 3 titulares para cada uno (sin gastar en imágenes todavía)
window.estCrearAds = async () => {
  const r = R();
  const libres = MAX_ADS - (r.ads || []).length;
  const sel = [...adSel].filter(k => RECETAS_AD[k]).slice(0, libres);
  const plan = planPrecios(sel);
  const nuevos = sel.map(estructura => ({
    id: Math.random().toString(36).slice(2, 10), estructura, formato: adFormato, precio: !!plan[estructura],
    fecha: estructura === "e12" ? adFecha : "", nota: "", prompt: "", hecha: false, titular: null, titulares: []
  }));
  if (!nuevos.length) return;
  await guardarRama({ ads: [...(r.ads || []), ...nuevos] });
  adSel = new Set(); adPreciosMezcla = null;
  renderPaso();
  await titularesAds(nuevos.map(a => a.id), "estBtnAds");
  renderPaso();
  avisar("Revisa el titular de cada anuncio y dale «Generar todos»");
};
window.estAdTitular = async (i, k) => {
  const a = R().ads[i];
  await guardarRama({ ads: R().ads.map((x, j) => (j === i ? { ...x, titular: a.titulares[k], prompt: "" } : x)) });
  renderPaso();
};
window.estAdOtrosTitulares = async (id) => { await titularesAds([id], `adTit-${id}`); renderPaso(); };
window.estAdPrecioUno = async (i, v) => {
  await guardarRama({ ads: R().ads.map((x, j) => (j === i ? { ...x, precio: !!v, prompt: "" } : x)) });
  renderPaso();
};
window.estAdEstructura = async (i, k) => {
  const e = RECETAS_AD[k]; if (!e) return;
  const a = R().ads[i];
  await guardarRama({ ads: R().ads.map((x, j) => (j === i ? { ...x, estructura: k, precio: precioObligatorio(e) ? true : precioPosible(e) ? x.precio : false, fecha: k === "e12" ? (x.fecha || adFecha) : "", prompt: "", titular: null, titulares: [] } : x)) });
  renderPaso();
  await titularesAds([a.id], `adTit-${a.id}`);
  renderPaso();
};
window.estGenerarAd = (id) => conCarga(`btnAd-${id}`, "Escribiendo...", async () => { await generarAd(id); renderPaso(); });
window.estCopiarAd = (i) => { const r = R(); copiar(limpiarFuentes(`${r.bloqueEstilo || ""}\n\n${r.ads[i].prompt}`.trim())); };
window.estEditarAd = async (i, campo, v, repintar) => {
  await guardarRama({ ads: (R().ads || []).map((a, j) => j === i ? { ...a, [campo]: v } : a) });
  if (repintar) renderPaso();
};
window.estQuitarAd = async (i) => {
  const a = R().ads?.[i]; if (!a) return;
  if (!confirm(`¿Quitar el anuncio "${ESTRUCTURAS_AD[a.estructura]?.nombre || ""}"?`)) return;
  await guardarRama({ ads: R().ads.filter((_, j) => j !== i) });
  renderPaso();
};

// =============================================
// PASO 5c: GUIONES (3 del avatar elegido)
// =============================================
const POR_AVATAR = 3;

// Texto que se lee (sin lo que va entre corchetes)
const soloVoz = (t = "") => String(t).replace(/\[[^\]]*\]/g, " ").replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n").trim();
const contarPalabras = (t = "") => (soloVoz(t).match(/[\p{L}\p{N}]+/gu) || []).length;
const segundos = (palabras) => Math.round(palabras / 2.6);

function guionesActuales() {
  const actuales = R().guiones || [];
  const lista = [...actuales];
  while (lista.length < POR_AVATAR) {
    lista.push({ id: Math.random().toString(36).slice(2, 10), avatar: av, referencia: "", link: "", nota: "", guion: "", ganchos: [], historiaReal: false, verificar: [] });
  }
  return lista.slice(0, POR_AVATAR);
}

function pasoGuiones() {
  const guiones = guionesActuales();
  if ((R().guiones || []).length < POR_AVATAR) {
    ponerRama({ ...R(), guiones });
    guardarRama({ guiones });
  }
  const hechos = guiones.filter(g => g.guion).length;

  return `
  <div class="est-card">
    <h3>Guiones de voz en off ${avTag()}</h3>
    <p class="est-muted">${POR_AVATAR} guiones para ${esc(resumenAvatar(avatarActual()))}, cada uno basado en un video de referencia distinto. Pega el texto del video (en inglés, chino o español, sin traducir) y la IA lo reescribe para este avatar. ${hechos}/${POR_AVATAR} listos.</p>
    <p class="est-hint">Formato AIDA de 25 a 30 segundos: gancho con sus palabras (0-3 s) · la causa real (3-15 s) · por qué esto sí (15-24 s) · precio, contra entrega y llamado a la acción. [Lo que se ve] entre corchetes.</p>
  </div>

  <div class="est-guiones">
    ${guiones.map((g, i) => tarjetaGuion(g, i, i + 1)).join("")}
  </div>

  ${siguiente(6, "Seguir con las notas")}
  `;
}

function tarjetaGuion(g, i, n) {
  const palabras = contarPalabras(g.guion);
  const seg = segundos(palabras);
  const estado = !g.guion ? "" : seg < 18 ? "corto" : seg > 27 ? "largo" : "bien";
  return `
  <article class="est-guion" id="gui-${esc(g.id)}">
    <div class="est-card-row">
      <strong>Guion ${esc(av)}${n}</strong>
      ${g.guion ? `<span class="est-chip ${estado === "bien" ? "ok" : "warn"}">≈ ${seg} s · ${palabras} palabras${estado === "corto" ? " · corto" : estado === "largo" ? " · largo" : ""}</span>` : ""}
    </div>

    <div class="est-form">
      <label>Texto del video de referencia (opcional)</label>
      <textarea rows="4" placeholder="Pega aquí la transcripción del video de ScaleBoost o PiPiAds. Si lo dejas vacío, la IA escribe uno original desde el ángulo del avatar." onchange="estEditarGuion(${i}, 'referencia', this.value)">${esc(g.referencia)}</textarea>
      <div class="est-row">
        <div><label>Link del video</label><input value="${esc(g.link)}" placeholder="https://..." onchange="estEditarGuion(${i}, 'link', this.value)"></div>
        <div><label>Nota</label><input value="${esc(g.nota)}" placeholder="Ej: muestra antes y después" onchange="estEditarGuion(${i}, 'nota', this.value)"></div>
      </div>
    </div>

    <div class="est-sec-actions">
      <button id="btnGui-${esc(g.id)}" class="est-btn ${g.guion ? "" : "primary"}" onclick="estGenerarGuion('${esc(g.id)}')">
        <i data-lucide="sparkles"></i> ${g.guion ? "Reescribir de nuevo" : g.referencia ? "Reescribir para el avatar" : "Escribir guion"}
      </button>
      ${g.link ? `<a class="est-btn ghost" href="${esc(/^https?:\/\//.test(g.link) ? g.link : "#")}" target="_blank" rel="noopener"><i data-lucide="external-link"></i> Ver video</a>` : ""}
    </div>

    ${g.guion ? `
      <label class="est-label">Guion</label>
      <textarea class="est-code" rows="9" oninput="estContarGuion(this, '${esc(g.id)}')" onchange="estEditarGuion(${i}, 'guion', this.value)">${esc(g.guion)}</textarea>
      <div class="est-sec-actions">
        <button class="est-btn primary" onclick="estCopiarVoz(${i})"><i data-lucide="mic"></i> Copiar solo voz</button>
        <button class="est-btn" onclick="estCopiarGuion(${i})"><i data-lucide="copy"></i> Copiar con escenas</button>
      </div>
      ${(g.ganchos || []).length ? `
        <label class="est-label">Ganchos alternativos para testear</label>
        <ul class="est-ganchos">${g.ganchos.map((h, k) => `<li><span>${esc(h)}</span><button class="est-btn ghost" title="Usar este gancho" onclick="estUsarGancho(${i}, ${k})">Usar</button></li>`).join("")}</ul>
      ` : ""}
      ${g.historiaReal || (g.verificar || []).length ? `
        <div class="est-alert warn"><strong>Verifica antes de publicar:</strong><ul>${(g.verificar || []).map(v => `<li>${esc(v)}</li>`).join("") || "<li>Los datos de la historia real</li>"}</ul></div>
      ` : ""}
    ` : ""}
  </article>`;
}

const cambiarGuiones = (fn) => {
  const guiones = fn(guionesActuales());
  ponerRama({ ...R(), guiones });
  return guardarRama({ guiones });
};

window.estEditarGuion = (i, campo, valor) => cambiarGuiones(gs => gs.map((g, j) => j === i ? { ...g, [campo]: valor } : g));

window.estContarGuion = (ta, id) => {
  const chip = document.querySelector(`#gui-${id} .est-chip`);
  if (!chip) return;
  const p = contarPalabras(ta.value), s = segundos(p);
  chip.textContent = `≈ ${s} s · ${p} palabras${s < 18 ? " · corto" : s > 27 ? " · largo" : ""}`;
  chip.className = `est-chip ${s >= 18 && s <= 27 ? "ok" : "warn"}`;
};

window.estGenerarGuion = (id) => conCarga(`btnGui-${id}`, "Escribiendo guion...", async () => {
  document.querySelectorAll(`#gui-${id} textarea, #gui-${id} input`).forEach(el => el.blur());
  await guardarRama({ guiones: guionesActuales() });
  const avDeLaPeticion = av;
  const { guion } = await api("POST", urlRama(`ia/guion/${id}`));
  if (av !== avDeLaPeticion) return;
  const r = R();
  ponerRama({ ...r, guiones: r.guiones.map(g => g.id === id ? guion : g), paso: Math.max(r.paso || 3, 5) });
  renderProyecto();
  $(`gui-${id}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
});

window.estCopiarVoz = (i) => copiar(soloVoz(guionesActuales()[i].guion));
window.estCopiarGuion = (i) => copiar(guionesActuales()[i].guion);

window.estUsarGancho = async (i, k) => {
  await cambiarGuiones(gs => gs.map((g, j) => {
    if (j !== i) return g;
    const gancho = g.ganchos[k];
    const nuevo = g.guion.replace(/^((?:\s*\[[^\]]*\]\s*)*)([^.!?\n]*[.!?]?)/, (m, escenas) => `${escenas}${gancho}`);
    const ganchos = [...g.ganchos];
    ganchos[k] = soloVoz(g.guion).split(/(?<=[.!?])\s/)[0];
    return { ...g, guion: nuevo, ganchos };
  }));
  renderPaso();
};

// =============================================
// PASO 6: NOTAS (del avatar elegido)
// =============================================
// =============================================
// PASO 6: PUBLICAR (vista previa + Shopify + notas)
// =============================================
function landingActual() {
  const r = R();
  const mapa = {};
  for (const im of imagenes) if (im.rama === av && !im.capa && !im.media) (mapa[im.seccion] ||= []).push(`/api/imagenes/${im._id}`);
  const formato = formatoDe(proyecto);
  const capas = formato === "ban" ? numerarCapas(r.capas || [], r.secciones || [], mapa, formato).map(c => ({ ...c, src: c.imagenId ? `/api/imagenes/${c.imagenId}` : "" })) : null;
  return construirLanding({ formato, secciones: r.secciones || [], imagenes: mapa, textos: r.textos, nombre: r.textos?.titulo || proyecto.nombre, capas, capaSel });
}

function vistaPrevia(L) {
  const r = R();
  const f = proyecto.ficha || {};
  const normal = formatoDe(proyecto) === "normal";
  const cabecera = normal ? `
    <div class="est-pv-prod">
      ${L.galeria.length ? `<img src="${esc(L.galeria[0])}" alt="">` : `<div class="est-pv-vacio">Galería de fotos</div>`}
      ${L.galeria.length > 1 ? `<div class="est-pv-mini">${L.galeria.slice(1, 5).map(g => `<img src="${esc(g)}" alt="">`).join("")}</div>` : ""}
      <h4>${esc(r.textos?.titulo || proyecto.nombre)}</h4>
      <p class="est-pv-precio">${formatoPrecio(f.precio, proyecto.pais) || "Sin precio"} ${f.precioAntes > f.precio ? `<s>${formatoPrecio(f.precioAntes, proyecto.pais)}</s>` : ""}</p>
      <div class="est-pv-comprar">Comprar ahora</div>
    </div>` : "";
  const vacio = !L.totalImagenes;
  return `
  <div class="est-phone">
    <div class="est-phone-barra"><span></span></div>
    <div class="est-phone-pantalla" onclick="estTocarPreview(event)">
      ${cabecera}
      ${vacio && !normal ? `<div class="est-pv-vacio alto">Sube las imágenes de Gemini en el paso 4 para ver la ban page aquí.</div>` : L.html}
    </div>
  </div>`;
}

// =============================================
// FOTO DEL PRODUCTO para "Multimedia" de Shopify (catálogo, carrito, anuncios de catálogo)
// No va en la landing: la landing sigue en la plantilla
// =============================================
const fotosProducto = () => imagenes.filter(i => i.rama === av && i.media);

function tarjetaFotosProducto() {
  const fotos = fotosProducto();
  const ficha = proyecto.fotos || [];
  const normal = formatoDe(proyecto) === "normal";
  return `
  <div class="est-capas est-fotos-prod">
    <div class="est-card-row"><h4>Foto del producto (Multimedia)</h4><small class="est-muted">${fotos.length}/6</small></div>
    <p class="est-hint">La que sale en <b>Multimedia</b> de Shopify, el carrito y el catálogo. ${normal ? "Va antes de la galería." : "No es una imagen de la landing (esa sigue en la plantilla)."} ${fotos.length ? "" : `Si no eliges ninguna, se usa ${normal ? "solo la galería" : "la primera imagen de la landing"}.`}</p>
    ${fotos.length ? `<div class="est-fp-lista">${fotos.map((f, i) => `
      <div class="est-fp"><img src="/api/imagenes/${esc(f._id)}" alt="Foto ${i + 1}">${i === 0 ? `<span>Principal</span>` : ""}<button title="Quitar" onclick="estQuitarImagen('${esc(f._id)}')">✕</button></div>`).join("")}</div>` : ""}
    ${fotos.length < 6 ? `
    ${ficha.length ? `<p class="est-hint">Usar una foto de la Ficha:</p>
    <div class="est-fp-ficha">${ficha.map((src, i) => `<button title="Usar esta foto" onclick="estUsarFotoFicha(${i})"><img src="${src}" alt="Foto ${i + 1} de la Ficha"></button>`).join("")}</div>` : ""}
    <div class="est-capas-add">
      <label class="est-btn chico" id="estFpSubir"><input type="file" accept="image/png,image/jpeg,image/webp" hidden onchange="estSubirFotoProducto(this.files); this.value=''"><i data-lucide="upload"></i> Subir foto</label>
    </div>` : ""}
  </div>`;
}

async function guardarFotoProducto(dataUrl, ancho, alto) {
  const avInicio = av;
  const { imagen } = await api("POST", `/api/proyectos/${proyecto._id}/rama/${avInicio}/fotos-producto`, { dataUrl, ancho, alto });
  imagenes.push(imagen);
}

window.estSubirFotoProducto = async (files) => {
  const f = [...(files || [])].find(x => /^image\//.test(x.type));
  if (!f) return;
  const b = $("estFpSubir"); if (b) b.innerHTML = `<span class="est-spin"></span> Subiendo...`;
  try {
    const { dataUrl, ancho, alto } = await comprimirImagen(f);
    await guardarFotoProducto(dataUrl, ancho, alto);
    avisar("Foto del producto guardada ✓ Se sube al publicar");
  } catch (err) { avisar(err.message, "error"); }
  renderPaso();
};

window.estUsarFotoFicha = async (i) => {
  const src = (proyecto.fotos || [])[i];
  if (!src) return;
  try {
    await guardarFotoProducto(await aDataUrl(src));
    avisar("Foto agregada ✓ Se sube al publicar");
    renderPaso();
  } catch (err) { avisar(err.message, "error"); }
};

// =============================================
// GIF Y BOTONES ENCIMA (por producto): se guardan en el producto, no en la plantilla
// =============================================
const NOMBRE_CAPA = { gif: "GIF / imagen", boton: "Botón de Releasit", formulario: "Formulario de Releasit" };

function tarjetaCapas(L) {
  if (formatoDe(proyecto) !== "ban" || !L.totalImagenes) return "";
  const r = R();
  const capas = r.capas || [];
  const porSeccion = Object.fromEntries((r.secciones || []).map(s => [s.id, imgsDe(s.id)]));
  const n = Object.fromEntries(numerarCapas(capas, r.secciones || [], porSeccion, "ban").map(c => [c.id, c.n]));
  const rango = (c, campo, etiqueta, min, max, unidad, valor) => `<label>${etiqueta} <input type="range" min="${min}" max="${max}" value="${Math.round(valor)}" oninput="this.nextElementSibling.textContent=this.value+'${unidad}'" onchange="estCapa('${esc(c.id)}', '${campo}', this.value)"><em>${Math.round(valor)}${unidad}</em></label>`;
  return `
  <div class="est-capas">
    <div class="est-card-row"><h4>GIF y botones encima</h4><small class="est-muted">${capas.length}/12</small></div>
    <p class="est-hint">Se guardan <b>en este producto</b>: una sola plantilla (ej. "ban-page") sirve para todos tus productos. Elige uno y <b>toca en el celular</b> dónde va.</p>
    ${capas.map(c => `
      <div class="est-capa ${capaSel === c.id ? "sel" : ""}" onclick="estElegirCapa('${esc(c.id)}')">
        ${c.imagenId ? `<img src="/api/imagenes/${esc(c.imagenId)}" alt="">` : `<span class="est-capa-form">Form</span>`}
        <div class="est-capa-datos">
          <div class="est-capa-fila">
            ${c.tipo === "formulario" ? `<b>${NOMBRE_CAPA.formulario}</b>` : `
            <select onchange="estCapa('${esc(c.id)}', 'tipo', this.value)" onclick="event.stopPropagation()">
              <option value="gif" ${c.tipo === "gif" ? "selected" : ""}>${NOMBRE_CAPA.gif}</option>
              <option value="boton" ${c.tipo === "boton" ? "selected" : ""}>${NOMBRE_CAPA.boton} (abre el formulario)</option>
            </select>`}
            <span class="est-capa-n">${n[c.id] ? `Imagen ${n[c.id]}` : `<span class="rojo">sin imagen</span>`}</span>
            <button class="est-link" onclick="event.stopPropagation(); estQuitarCapa('${esc(c.id)}')">Quitar</button>
          </div>
          ${capaSel === c.id ? `
          <div class="est-capa-ctrl" onclick="event.stopPropagation()">
            ${rango(c, "ancho", "Tamaño", 5, 100, "%", c.ancho)}
            ${rango(c, "y", "Altura", 0, 100, "%", c.y)}
            <label class="est-capa-check"><input type="checkbox" ${c.centrar ? "checked" : ""} onchange="estCapa('${esc(c.id)}', 'centrar', this.checked)"> Centrado</label>
            ${c.centrar ? "" : rango(c, "x", "Lado", 0, 100, "%", c.x)}
            ${c.tipo !== "formulario" ? rango(c, "redondeo", "Esquinas", 0, 50, "px", c.redondeo) : ""}
          </div>` : ""}
        </div>
      </div>`).join("")}
    ${capas.length < 12 ? `
    <div class="est-capas-add">
      <label class="est-btn chico"><input type="file" accept="image/gif,image/png,image/jpeg,image/webp" hidden onchange="estAgregarCapa('gif', this.files); this.value=''"><i data-lucide="image-plus"></i> GIF o imagen</label>
      <label class="est-btn chico"><input type="file" accept="image/gif,image/png,image/jpeg,image/webp" hidden onchange="estAgregarCapa('boton', this.files); this.value=''"><i data-lucide="mouse-pointer-click"></i> Botón de Releasit</label>
      ${capas.some(c => c.tipo === "formulario") ? "" : `<button class="est-btn chico" onclick="estAgregarCapa('formulario')"><i data-lucide="clipboard-list"></i> Formulario de Releasit</button>`}
    </div>` : ""}
  </div>`;
}

// GIF tal cual (sin comprimir: perdería la animación); PNG/JPG grandes se achican manteniendo la transparencia
function leerArchivoCapa(f) {
  return new Promise((resolve, reject) => {
    if (f.type === "image/gif" && f.size > 6 * 1024 * 1024) return reject(new Error("El GIF pesa más de 6 MB. Achícalo (por ejemplo en ezgif.com) y vuelve a subirlo."));
    if (f.type !== "image/gif" && f.size > 1.5 * 1024 * 1024) {
      const img = new Image(); const url = URL.createObjectURL(f);
      img.onload = () => {
        const escala = Math.min(1, 1200 / Math.max(img.width, img.height));
        const c = document.createElement("canvas"); c.width = Math.round(img.width * escala); c.height = Math.round(img.height * escala);
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
        resolve({ dataUrl: c.toDataURL("image/png"), ancho: c.width, alto: c.height });
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("No se pudo leer la imagen")); };
      img.src = url;
      return;
    }
    const rd = new FileReader();
    rd.onload = () => {
      const im = new Image();
      im.onload = () => resolve({ dataUrl: rd.result, ancho: im.width, alto: im.height });
      im.onerror = () => resolve({ dataUrl: rd.result });
      im.src = rd.result;
    };
    rd.onerror = () => reject(new Error("No se pudo leer el archivo"));
    rd.readAsDataURL(f);
  });
}

// Sección de arranque: botón y formulario en la portada/oferta; GIF en la primera imagen
function seccionInicialCapa(tipo) {
  const secs = (R().secciones || []).filter(s => imgsDe(s.id).length);
  if (tipo === "boton" || tipo === "formulario") return (secs.find(s => s.tipo === "oferta") || secs[0])?.id;
  return secs[0]?.id;
}

window.estAgregarCapa = async (tipo, files) => {
  const avInicio = av;
  try {
    let body = { tipo, seccion: seccionInicialCapa(tipo) };
    if (tipo !== "formulario") {
      const f = [...(files || [])][0];
      if (!f) return;
      const { dataUrl, ancho, alto } = await leerArchivoCapa(f);
      body = { ...body, dataUrl, ancho, alto };
    }
    const { capa, imagen, rama } = await api("POST", `/api/proyectos/${proyecto._id}/rama/${avInicio}/capas`, body);
    if (imagen) imagenes.push(imagen);
    if (av === avInicio) { ponerRama(rama); capaSel = capa.id; }
    avisar("Listo ✓ Ahora toca en el celular dónde va");
    renderPaso();
  } catch (err) { avisar(err.message, "error"); }
};

// Se ve al instante; se guarda en orden (sin pisarse si tocas rápido)
let colaCapas = Promise.resolve();
function guardarCapa(id, cambios) {
  const avInicio = av;
  const r = R();
  ponerRama({ ...r, capas: (r.capas || []).map(c => c.id === id ? { ...c, ...cambios } : c) });
  renderPaso();
  colaCapas = colaCapas.then(async () => {
    try {
      await api("PUT", `/api/proyectos/${proyecto._id}/rama/${avInicio}/capas/${id}`, cambios);
    } catch (err) { avisar(err.message, "error"); }
  });
  return colaCapas;
}

window.estElegirCapa = (id) => { capaSel = capaSel === id ? null : id; renderPaso(); };
window.estCapa = (id, campo, valor) => guardarCapa(id, { [campo]: campo === "centrar" ? !!valor : campo === "tipo" ? valor : Number(valor) });
window.estQuitarCapa = async (id) => {
  if (!confirm("¿Quitar este GIF o botón?")) return;
  try {
    await colaCapas;
    const { rama } = await api("DELETE", `/api/proyectos/${proyecto._id}/rama/${av}/capas/${id}`);
    ponerRama(rama);
    imagenes = imagenes.filter(i => !(i.capa && !(rama.capas || []).some(c => c.imagenId === i._id)));
    if (capaSel === id) capaSel = null;
    renderPaso();
  } catch (err) { avisar(err.message, "error"); }
};

// Tocar la vista previa: el GIF/botón elegido queda centrado en ese punto de esa imagen
window.estTocarPreview = (e) => {
  const banner = e.target.closest?.(".cdx-banner");
  if (!banner) return;
  const tocada = e.target.closest?.(".cdx-capa");
  if (tocada?.dataset.capa && tocada.dataset.capa !== capaSel) { capaSel = tocada.dataset.capa; renderPaso(); return; }
  if (!capaSel) { avisar("Elige primero un GIF o botón de la lista (o súbelo) y luego toca dónde va"); return; }
  const r = R();
  const capa = (r.capas || []).find(c => c.id === capaSel);
  if (!capa) return;
  const n = Number(banner.dataset.n);
  let cuenta = 0, destino = null;
  for (const s of r.secciones || []) {
    const k = imgsDe(s.id).length;
    if (n <= cuenta + k) { destino = { seccion: s.id, imagenN: n - cuenta }; break; }
    cuenta += k;
  }
  if (!destino) return;
  const caja = banner.getBoundingClientRect();
  const px = (e.clientX - caja.left) / caja.width * 100;
  const py = (e.clientY - caja.top) / caja.height * 100;
  const im = imagenes.find(i => i._id === capa.imagenId);
  const altoPct = im?.ancho && im?.alto ? capa.ancho * (im.alto / im.ancho) * (caja.width / caja.height) : 6;
  const cambios = { ...destino, y: Math.max(0, Math.min(100, Math.round((py - altoPct / 2) * 10) / 10)) };
  if (!capa.centrar) cambios.x = Math.max(0, Math.min(100, Math.round((px - capa.ancho / 2) * 10) / 10));
  guardarCapa(capaSel, cambios);
};

function tarjetaPublicar(L) {
  const r = R();
  const pubs = Object.values(r.publicaciones || {});
  if (tiendasShopify === null) {
    api("GET", "/api/shopify/tiendas").then(d => { tiendasShopify = d.tiendas || []; if (tab === 6) renderPaso(); })
      .catch(() => { tiendasShopify = []; if (tab === 6) renderPaso(); });
    return `<div class="est-card"><h3>Publicar en Shopify</h3><p class="est-muted">Cargando tus tiendas...</p></div>`;
  }
  const tiendas = tiendasShopify.filter(t => t.conectada);
  if (!tiendas.find(t => t._id === tiendaElegida)) {
    tiendaElegida = (tiendas.find(t => t.pais === proyecto.pais) || tiendas[0])?._id || null;
  }
  const t = tiendas.find(x => x._id === tiendaElegida);
  const ya = t ? r.publicaciones?.[t._id] : null;
  const normal = formatoDe(proyecto) === "normal";
  return `
  <div class="est-card">
    <h3>Publicar en Shopify ${avTag()}</h3>
    ${!tiendas.length ? `
      <p class="est-muted">Conecta tu tienda una vez y desde aquí subes la landing con un clic: imágenes, precio${normal ? ", textos" : ""} y todo en orden.</p>
      <button class="est-btn primary" onclick="goTo('integraciones')"><i data-lucide="plug"></i> Conectar mi tienda Shopify</button>` : `
      <p class="est-muted">Se crea el producto ${estadoPub === "borrador" ? "en <b>borrador</b>" : "<b>activo en la Tienda online</b> (listo para el formulario contra entrega)"} con ${L.totalImagenes} imagen(es)${normal ? ", la galería, los textos" : ""} y el precio${proyecto.ficha?.precioAntes ? " con el \"antes\" tachado" : ""}. Los GIF y botones que pongas aquí al lado se publican con el producto.</p>
      <label class="est-label-claro">Tienda</label>
      <select id="estTienda" onchange="estElegirTienda(this.value)">
        ${tiendas.map(x => `<option value="${esc(x._id)}" ${x._id === tiendaElegida ? "selected" : ""}>${esc(x.nombre || x.shop)} · ${esc(x.moneda)}</option>`).join("")}
      </select>
      ${t ? opcionesTema(t) : ""}
      ${L.faltan.length ? `<div class="est-alert warn">Sin imagen: ${L.faltan.map(esc).join(", ")}. Esas secciones no se publican.</div>` : ""}
      ${t?.faltanPermisos?.length ? `<div class="est-alert warn">A esta tienda le faltan permisos (${t.faltanPermisos.map(esc).join(", ")}). Revísala en Integraciones.</div>` : ""}
      <div class="est-sec-actions">
        <button id="estBtnPublicar" class="est-btn primary" onclick="estPublicar()" ${L.totalImagenes ? "" : "disabled"}><i data-lucide="${ya ? "refresh-cw" : "upload-cloud"}"></i> ${ya ? "Actualizar en Shopify" : estadoPub === "borrador" ? "Publicar como borrador" : "Publicar en Shopify"}</button>
      </div>
      ${!L.totalImagenes ? `<p class="est-hint">Primero sube las imágenes en el paso 4 (Landing).</p>` : ""}`}
    ${pubs.length ? `
      <div class="est-pubs">
        ${pubs.map(pb => `
          <div class="est-pub">
            <i data-lucide="check-circle-2"></i>
            <div><b>${esc(pb.tienda)}</b><small>${pb.estado === "ACTIVE" ? (pb.canal === false && pb.canalMotivo ? "Activo (sin canal Tienda online)" : "Activo") : "Borrador"} · ${esc(fecha(pb.fecha))} · ${pb.imagenes} imágenes</small></div>
            <a class="est-btn chico" href="${esc(pb.adminUrl)}" target="_blank" rel="noopener noreferrer"><i data-lucide="external-link"></i> Abrir en Shopify</a>
          </div>`).join("")}
      </div>` : ""}
  </div>`;
}

// Al final de todo: "Pasar a testeo". Revisa los dos avatares y deja el producto LISTO en Mis testeos con la fecha.
function tarjetaPasarTesteo() {
  const ramas = Object.entries(proyecto.ramas || {}).filter(([k]) => /^[AB]$/.test(k)).sort(([a], [b]) => a.localeCompare(b));
  const filas = ramas.map(([av, r]) => {
    const pubs = Object.values(r.publicaciones || {});
    const copys = r.copys?.meta?.length || 0;
    const ads = (r.ads || []).length, guiones = (r.guiones || []).length;
    const item = (ok, txt) => `<span class="est-chk ${ok ? "ok" : "falta"}">${ok ? "✓" : "✗"} ${txt}</span>`;
    return `<div class="est-pt-fila"><b>Avatar ${av}</b>
      ${item(pubs.length, pubs.length ? `En Shopify (${pubs.map(x => esc(x.tienda)).join(", ")})` : "Sin publicar en Shopify")}
      ${item(copys, copys ? `${copys} copys de Meta` : "Sin copys de Meta")}
      ${item(ads || guiones, `${ads} creativo${ads === 1 ? "" : "s"} · ${guiones} guion${guiones === 1 ? "" : "es"}`)}
    </div>`;
  }).join("");
  const listo = proyecto.listo;
  return `
  <div class="est-card est-pasar">
    <div class="est-card-row"><h3><i data-lucide="flask-conical"></i> Pasar a testeo</h3>${listo ? `<span class="est-chip-ok">Listo · ${esc(fecha(listo))}</span>` : ""}</div>
    <p class="est-muted">Cuando termines los dos avatares (landing en Shopify, creativos y copys), dale aquí. Queda <b>LISTO PARA TESTEAR</b> en Mis testeos con la fecha, y ahí se ven los links de Shopify y los copys para montar la campaña.</p>
    ${filas || `<p class="est-hint">Todavía no hay avatares trabajados.</p>`}
    <div class="est-sec-actions">
      <button id="estBtnTesteo" class="est-btn primary" onclick="estPasarTesteo()"><i data-lucide="${listo ? "refresh-cw" : "flask-conical"}"></i> ${listo ? "Marcar listo otra vez (hoy)" : "Pasar a testeo"}</button>
      ${listo ? `<button class="est-btn" onclick="goTo('testeos')"><i data-lucide="arrow-right"></i> Ver en Mis testeos</button>` : ""}
    </div>
  </div>`;
}
window.estPasarTesteo = () => conCarga("estBtnTesteo", "Pasando a testeo...", async () => {
  const ramas = Object.entries(proyecto.ramas || {}).filter(([k]) => /^[AB]$/.test(k));
  const faltan = ramas.flatMap(([av, r]) => [
    !Object.keys(r.publicaciones || {}).length ? `Avatar ${av}: no está publicado en Shopify` : null,
    !r.copys?.meta?.length ? `Avatar ${av}: no tiene copys de Meta` : null
  ]).filter(Boolean);
  if (faltan.length && !confirm(`Te falta:\n- ${faltan.join("\n- ")}\n\n¿Pasarlo a testeo igual?`)) return;
  const r = await api("POST", `/api/proyectos/${proyecto._id}/listo`);
  proyecto.listo = new Date().toISOString();
  if (r.producto?._id) proyecto.productoId = r.producto._id;
  avisar(r.yaEnPauta ? "Ya estaba en pauta en Mis testeos; guardé la fecha de terminado ✓" : "Quedó LISTO PARA TESTEAR en Mis testeos ✓");
  if (tab === 6) renderPaso();
});

window.estElegirTienda = (id) => { tiendaElegida = id; plantillaPub = null; renderPaso(); };

// Dónde van las imágenes: en la sección "CoDropX landing" de una plantilla del tema, o en la descripción
function opcionesTema(t) {
  const info = temaTiendas[t._id];
  if (info === undefined) {
    temaTiendas[t._id] = "cargando";
    api("GET", `/api/shopify/tiendas/${t._id}/plantillas`)
      .then(d => { temaTiendas[t._id] = d; if (tab === 6) renderPaso(); })
      .catch(err => { temaTiendas[t._id] = { error: err.message, plantillas: [] }; if (tab === 6) renderPaso(); });
  }
  const d = info && info !== "cargando" ? info : null;
  const formato = formatoDe(proyecto);
  // Por defecto: la plantilla con la que ya se publicó ESTE proyecto en esta tienda; si no, la última que usaste
  if (plantillaPub === null && d) plantillaPub = R().publicaciones?.[t._id]?.plantilla ?? d.elegida?.[formato] ?? "";
  const lista = d?.plantillas || [];
  return `
    <label class="est-label-claro">Estado en Shopify</label>
    <select id="estEstado" onchange="estEstado(this.value)">
      <option value="activo" ${estadoPub === "activo" ? "selected" : ""}>Activo en la Tienda online (se puede comprar)</option>
      <option value="borrador" ${estadoPub === "borrador" ? "selected" : ""}>Borrador (solo para revisar, no se puede comprar)</option>
    </select>
    ${estadoPub === "borrador" ? `<p class="est-hint">En borrador el carrito y el formulario contra entrega (Releasit) dan error. Ponlo en Activo cuando vayas a pautar.</p>` : ""}
    <label class="est-label-claro">Dónde van las imágenes</label>
    <select id="estDestino" onchange="estDestino(this.value)">
      <option value="tema" ${destinoPub === "tema" ? "selected" : ""}>En mi plantilla del tema (sección CoDropX landing)</option>
      <option value="descripcion" ${destinoPub === "descripcion" ? "selected" : ""}>En la descripción del producto</option>
    </select>
    ${destinoPub === "tema" ? `
      <label class="est-label-claro">Plantilla de producto ${d?.tema ? `<small>(tema "${esc(d.tema)}")</small>` : ""}
        <button class="est-link" onclick="estRecargarPlantillas('${esc(t._id)}')" title="Si creaste una plantilla nueva en Shopify">↻ Recargar lista</button></label>
      ${!d ? `<p class="est-hint">Leyendo las plantillas de tu tema...</p>`
        : d.sinPermiso || d.error ? `
          <input id="estPlantilla" class="est-input" placeholder="Nombre de la plantilla (ej: ban-page). Vacío = predeterminada" value="${esc(plantillaPub || "")}" onchange="estPlantilla(this.value.trim())">
          <p class="est-hint">${d.sinPermiso ? "Para ver la lista de tus plantillas agrega el permiso read_themes a la app (Integraciones)." : esc(d.error)}</p>`
        : `<div class="est-pl-buscar">
            <div class="est-pl-fila">
              <input id="estPlantillaBuscar" class="est-input" placeholder="Busca tu plantilla (ej: ban)" autocomplete="off"
                value="${esc(plantillaPub ? plantillaPub : "")}" oninput="estBuscarPlantilla(this.value)" onfocus="estBuscarPlantilla(this.value, true)"
                onkeydown="if(event.key==='Enter'){event.preventDefault(); estPrimeraPlantilla();}">
              ${d.editorUrl ? `<a class="est-btn chico" href="${esc(d.editorUrl)}" target="_blank" rel="noopener" title="Abre el editor de tu tema en las plantillas de producto. Ahí: Crear plantilla → basada en banpage. Luego vuelve y dale Recargar lista."><i data-lucide="plus"></i> Crear plantilla</a>` : ""}
            </div>
            <input type="hidden" id="estPlantilla" value="${esc(plantillaPub || "")}">
            <p class="est-pl-elegida">Elegida: <b>${plantillaPub ? `product.${esc(plantillaPub)}` : "Predeterminada (product)"}</b>${plantillaPub && !lista.includes(plantillaPub) ? ` <span class="est-hint">(no está en el tema)</span>` : ""}</p>
            <div id="estPlantillaLista" class="est-pl-lista" hidden></div>
          </div>`}
      ${d && d.seccion && d.seccionVersion && d.seccionVersion < VERSION_SECCION ? `<div class="est-alert warn">La sección <b>CoDropX landing</b> de este tema es una versión vieja: los GIF y botones que pones en CoDropX no se van a ver. <a href="#" onclick="goTo('integraciones'); return false;">Copia la nueva en Integraciones</a> y pégala encima de la que tienes (una sola vez).</div>` : ""}
      ${d && d.seccion === false ? `<div class="est-alert warn">Tu tema todavía no tiene la sección <b>CoDropX landing</b>: instálala una vez desde <a href="#" onclick="goTo('integraciones'); return false;">Integraciones → Shopify</a> y agrégala a esa plantilla. Sin ella, las imágenes quedan guardadas en el producto pero no se ven.</div>` : ""}
    ` : `<p class="est-hint">Las imágenes van una debajo de otra dentro de la descripción.</p>`}`;
}
// Buscador de plantillas: filtra mientras escribes; si queda una sola (o coincide exacto) la elige
function plantillasActuales() {
  const d = temaTiendas[tiendaElegida];
  return d && d !== "cargando" ? (d.plantillas || []) : [];
}
function elegirPlantillaUI(sfx) {
  plantillaPub = String(sfx || "");
  const h = $("estPlantilla"); if (h) h.value = plantillaPub;
  const e = document.querySelector(".est-pl-elegida b"); if (e) e.textContent = plantillaPub ? `product.${plantillaPub}` : "Predeterminada (product)";
}
window.estBuscarPlantilla = (txt, alEntrar) => {
  const q = String(txt || "").trim().toLowerCase().replace(/^product\.?/, "");
  const lista = plantillasActuales();
  const hay = q ? lista.filter(s => (s || "predeterminada").toLowerCase().includes(q)) : lista;
  const caja = $("estPlantillaLista");
  if (!caja) return;
  caja.hidden = false;
  caja.innerHTML = hay.length
    ? hay.slice(0, 50).map(s => `<button type="button" class="${s === plantillaPub ? "sel" : ""}" onmousedown="event.preventDefault(); estClicPlantilla('${esc(s)}')">${s ? `product.${esc(s)}` : "Predeterminada (product)"}</button>`).join("")
    : `<p class="est-hint">No hay ninguna plantilla con "${esc(q)}". Créala con el botón y dale ↻ Recargar lista.</p>`;
  if (!alEntrar && q) {
    const exacta = hay.find(s => s.toLowerCase() === q);
    if (exacta !== undefined) elegirPlantillaUI(exacta);
    else if (hay.length === 1) elegirPlantillaUI(hay[0]);
  }
};
window.estClicPlantilla = (s) => {
  elegirPlantillaUI(s);
  const i = $("estPlantillaBuscar"); if (i) i.value = s;
  const caja = $("estPlantillaLista"); if (caja) caja.hidden = true;
};
window.estPrimeraPlantilla = () => {
  const b = document.querySelector("#estPlantillaLista button");
  if (b) b.dispatchEvent(new MouseEvent("mousedown"));
};
document.addEventListener("click", (e) => {
  if (!e.target.closest?.(".est-pl-buscar")) { const c = $("estPlantillaLista"); if (c) c.hidden = true; }
});

window.estRecargarPlantillas = (id) => { delete temaTiendas[id]; plantillaPub = null; renderPaso(); };
window.estDestino = (v) => { destinoPub = v === "descripcion" ? "descripcion" : "tema"; try { localStorage.setItem("est_destino_pub", destinoPub); } catch {} renderPaso(); };
window.estEstado = (v) => { estadoPub = v === "borrador" ? "borrador" : "activo"; try { localStorage.setItem("est_estado_pub", estadoPub); } catch {} renderPaso(); };
window.estPlantilla = (v) => { plantillaPub = String(v || ""); };
window.estPublicar = () => conCarga("estBtnPublicar", "Subiendo a Shopify...", async () => {
  const L = landingActual();
  if (L.faltan.length && !confirm(`${L.faltan.length} sección(es) no tienen imagen y no se van a publicar. ¿Seguir?`)) return;
  const avInicio = av;
  const cuerpo = { tiendaId: tiendaElegida, destino: destinoPub, estado: estadoPub };
  if (destinoPub === "tema") cuerpo.plantilla = $("estPlantilla")?.value?.trim() ?? plantillaPub ?? "";
  const { publicacion, nuevo, rama, listo } = await api("POST", urlRama("publicar"), cuerpo);
  if (av === avInicio) ponerRama(rama);
  const canalTxt = estadoPub === "borrador" ? ""
    : publicacion.canal ? " · Activo en la Tienda online"
    : publicacion.canalMotivo === "permiso" ? " · Falta el permiso write_publications: actívalo a mano en Shopify (Canales de venta → Tienda online)"
    : " · Revisa en Shopify que esté en el canal Tienda online";
  avisar((nuevo ? (estadoPub === "borrador" ? `Borrador creado en ${publicacion.tienda} ✓` : `Producto creado en ${publicacion.tienda} ✓`) : `Actualizado en ${publicacion.tienda} ✓`) + canalTxt + (listo ? " · Quedó en Mis testeos como LISTO para testear" : " · Cuando termines todo, dale \"Pasar a testeo\" abajo"));
  if (tab === 6) renderPaso();
});

function pasoPublicar() {
  const L = landingActual();
  return `
  <div class="est-publicar">
    <div class="est-card est-pv-card">
      <div class="est-card-row">
        <h3>Vista previa en el celular ${avTag()}</h3>
        <span class="est-muted">${L.totalImagenes} imagen(es)</span>
      </div>
      ${vistaPrevia(L)}
      ${tarjetaCapas(L)}
      ${tarjetaFotosProducto()}
    </div>
    <div class="est-publicar-lado">
      ${tarjetaPublicar(L)}
      ${tarjetaPasarTesteo()}
      ${pasoNotas()}
    </div>
  </div>`;
}

function pasoNotas() {
  const r = R();
  const n = r.notas;
  const bloque = (titulo, items, clase = "") => items?.length ? `
    <div class="est-card ${clase}">
      <h3>${titulo}</h3>
      <ul class="est-list">${items.map(x => `<li>${esc(x)}</li>`).join("")}</ul>
    </div>` : "";

  return `
  <div class="est-card">
    <div class="est-card-row">
      <div>
        <h3>Notas antes de publicar ${avTag()}</h3>
        <p class="est-muted">Dudas, riesgos y datos por confirmar de la landing y los guiones de este avatar.</p>
      </div>
      <button id="estBtnNotas" class="est-btn primary" onclick="estGenerarNotas()"><i data-lucide="list-checks"></i> ${n ? "Actualizar notas" : "Generar notas"}</button>
    </div>
  </div>
  ${n ? `
    <div class="est-cols">
      ${bloque("⚠️ Riesgos", n.riesgos, "warn")}
      ${bloque("❓ Dudas", n.dudas)}
      ${bloque("📋 Por confirmar", n.por_confirmar)}
      ${bloque("🔍 Revisar en las imágenes de Gemini", n.revisar_en_imagenes)}
    </div>
  ` : ""}
  <div class="est-card">
    <label class="est-check big">
      <input type="checkbox" ${r.vendio ? "checked" : ""} onchange="estMarcarVendio(this.checked)">
      La landing del avatar ${esc(av)} vendió bien ✓ <span class="est-muted">(la usaremos como base para clonar en próximos productos)</span>
    </label>
  </div>
  ${otroAvatarPendiente()}
  `;
}

// Al terminar un avatar, invitar a hacer el otro
function otroAvatarPendiente() {
  const otro = (proyecto.avatares || []).find(a => a.id !== av);
  if (!otro) return "";
  const pasoOtro = proyecto.ramas?.[otro.id]?.paso;
  return `
  <div class="est-card est-otro">
    <div class="est-card-row">
      <div>
        <h3>Avatar ${esc(otro.id)}: ${esc(resumenAvatar(otro))}</h3>
        <p class="est-muted">${pasoOtro ? `Va en el paso ${pasoOtro}/6.` : "Todavía no lo has empezado."}</p>
      </div>
      <button class="est-btn primary" onclick="estTrabajarCon('${esc(otro.id)}')">${pasoOtro ? "Continuar" : "Empezar"} con el avatar ${esc(otro.id)} <i data-lucide="arrow-right"></i></button>
    </div>
  </div>`;
}

window.estGenerarNotas = () => conCarga("estBtnNotas", "Revisando todo...", async () => {
  const { rama } = await api("POST", urlRama("ia/notas"));
  ponerRama(rama);
  renderProyecto();
});

window.estMarcarVendio = (v) => guardarRama({ vendio: v });

// =============================================
// Desde la Base de Productos (botón "Ir")
// =============================================
window.irDesarrollo = async function(index) {
  const producto = state.productos[index];
  if (!producto) return;
  goTo("desarrollo");
  try {
    // El servidor abre el proyecto existente o crea uno, y pasa el producto a "Desarrollo"
    const p = await api("POST", "/api/proyectos", { productoId: producto._id });
    producto.estado = producto.estado === "lanzado" ? "lanzado" : "desarrollo";
    abrir(p._id, p.existente ? null : 1);
  } catch (err) {
    avisar(err.message, "error");
  }
};

// Ruta: desarrollo
registrarRuta("desarrollo", (view) => {
  marcarMenuActivo("desarrollo");
  renderLista(view);
});

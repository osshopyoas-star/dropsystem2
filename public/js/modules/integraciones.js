// =============================================
// 🔌 INTEGRACIONES — Meta Ads (solo lectura), Shopify (publicar landings como borrador); Dropi después
// =============================================
import { registrarRuta } from "./navegacion.js";
import { escapeHTML } from "../core/utils.js";
import { SECCION_LIQUID, VERSION_SECCION } from "../core/seccion-shopify.js";

// Estado de la sección "CoDropX landing" en el tema de cada tienda (se lee del tema)
const temaSeccion = {};
function estadoSeccion(t) {
  if (!t.conectada || !(t.permisos || []).includes("read_themes")) return "";
  const e = temaSeccion[t._id];
  if (e === undefined) {
    temaSeccion[t._id] = "cargando";
    api("GET", `/api/shopify/tiendas/${t._id}/plantillas`).then(d => { temaSeccion[t._id] = d; render(); }).catch(() => { temaSeccion[t._id] = null; render(); });
    return `<p class="in-sec-estado">Revisando la sección del tema…</p>`;
  }
  if (!e || e === "cargando") return e === "cargando" ? `<p class="in-sec-estado">Revisando la sección del tema…</p>` : "";
  if (e.seccion === false) return `<p class="in-sec-estado mal">⚠ El tema "${esc(e.tema || "")}" no tiene la sección <b>CoDropX landing</b>. Instálala con la guía de abajo.</p>`;
  if (e.seccionVersion && e.seccionVersion < VERSION_SECCION) return `<p class="in-sec-estado mal">⚠ La sección del tema "${esc(e.tema || "")}" está <b>desactualizada</b>. Copia el código de abajo y pégalo encima del que tienes (Editar código → sections/codropx-landing.liquid).</p>`;
  if (e.seccion) return `<p class="in-sec-estado ok">✓ Sección CoDropX landing al día en el tema "${esc(e.tema || "")}"</p>`;
  return "";
}
window.inShRevisarSeccion = (id) => { delete temaSeccion[id]; render(); };

const $ = (id) => document.getElementById(id);
const esc = (v) => escapeHTML(v ?? "");
const iconos = () => { if (window.lucide) lucide.createIcons(); };

let meta = null;          // estado de la conexión
let elegidas = new Set(); // cuentas marcadas (sin guardar todavía)
let gasto = null;         // últimos días de gasto

const MENSAJES = {
  ok: ["Meta Ads conectado ✓", "ok"],
  cancelado: ["Cancelaste el permiso en Facebook. No se conectó nada.", "error"],
  invalido: ["La conexión venció o no era válida. Vuelve a darle a Conectar.", "error"],
  error: ["Meta no respondió bien. Intenta de nuevo en un momento.", "error"],
  "sin-configurar": ["Falta poner los datos de la app de Meta en Render.", "error"]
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
  el._t = setTimeout(() => el.classList.remove("show"), tipo === "error" ? 5000 : 1800);
}

async function conCarga(id, texto, fn) {
  const b = $(id); const orig = b?.innerHTML;
  if (b) { b.disabled = true; b.innerHTML = `<span class="est-spin oscuro"></span> ${texto}`; }
  try { await fn(); }
  catch (err) { avisar(err.message, "error"); }
  finally { if (b && document.body.contains(b)) { b.disabled = false; b.innerHTML = orig; iconos(); } }
}

const fechaCorta = (iso) => iso ? new Date(iso).toLocaleDateString("es-CO", { day: "numeric", month: "short", year: "numeric" }) : "";
const diasPara = (iso) => iso ? Math.ceil((new Date(iso) - Date.now()) / 864e5) : null;
const dinero = (v, moneda) => {
  const n = Number(v) || 0;
  return moneda === "COP" ? "$" + Math.round(n).toLocaleString("es-CO") : "$" + n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + (moneda && moneda !== "USD" ? ` ${moneda}` : "");
};

function render() {
  const view = $("view");
  if (!view || !window.enPantalla("integraciones")) return;
  view.innerHTML = `
  <div class="in-page">
    <header class="in-head">
      <h1>Integraciones</h1>
      <p>Conecta tus herramientas a CoDropX. Meta es de <b>solo lectura</b> (nunca cambia tus campañas). En Shopify, CoDropX solo crea productos en <b>borrador</b>: nada sale a tu tienda hasta que tú lo actives.</p>
    </header>
    ${tarjetaClaude()}
    ${tarjetaMeta()}
    ${tarjetaShopify()}
    ${tarjetaDropi()}

  </div>`;
  iconos();
}

// ---------- Dropi conectado (con la dirección del MCP de Dropi) ----------
let dropi = { CO: null, EC: null };
const BANDERA = { CO: "🇨🇴 Colombia", EC: "🇪🇨 Ecuador" };
function tarjetaDropi() {
  const fila = (p) => {
    const c = dropi[p];
    if (!c) return `<div class="in-dropi-fila">
      <b>${BANDERA[p]}</b>
      <div class="in-dropi-form"><button class="in-btn primary" id="inDropiCon-${p}" onclick="inDropiConectar('${p}')"><i data-lucide="log-in"></i> Iniciar sesión con Dropi</button>
      <span class="in-hint">Te lleva a Dropi: entras con tu usuario, le das permitir y vuelves aquí.</span></div>
    </div>`;
    return `<div class="in-dropi-fila">
      <b>${BANDERA[p]}</b> <span class="in-ok">● Conectado</span> <small class="in-hint">${c.sesion ? "con tu sesión de Dropi" : `${esc(c.host)} · termina en …${esc(c.final)}`}</small>
      ${c.error ? `<p class="in-error">${esc(c.error)}${/sesi[oó]n/i.test(c.error) ? ` <button class="in-link" onclick="inDropiConectar('${p}')">Iniciar sesión otra vez</button>` : ""}</p>` : c.resultado ? `<p class="in-hint">Última actualización ${fechaCorta(c.ultima)}: ${esc(c.resultado)}</p>` : ""}
      <div class="in-mcp-acc">
        <label class="in-hint"><input type="checkbox" ${c.auto ? "checked" : ""} onchange="inDropiAuto('${p}', this.checked)"> Actualizar solo cada mañana (6 a. m.)</label>
        <button class="in-btn" id="inDropiProbar-${p}" onclick="inDropiProbar('${p}')"><i data-lucide="activity"></i> Probar conexión</button>
        <button class="in-btn" id="inDropiAct-${p}" onclick="inDropiActualizar('${p}')"><i data-lucide="refresh-cw"></i> Actualizar ahora</button>
        <button class="in-link" onclick="inDropiQuitar('${p}')">Desconectar</button>
      </div>
    </div>`;
  };
  return `<section class="in-card">
    <div class="in-card-head">
      <span class="in-logo dropi">D</span>
      <div><small>DROPI</small><p>Trae solo tus pedidos nuevos y el estado de cada uno a Finanzas, sin subir el Excel cada día. Dropi no da costos por aquí: se estiman con tu último Excel del producto y se corrigen cuando subes el Excel (por ejemplo, una vez por semana).</p></div>
    </div>
    ${fila("CO")}${fila("EC")}
    <p class="in-hint">CoDropX solo lee tus pedidos (no crea ni cambia nada en Dropi). No se guardan nombres, teléfonos ni direcciones de tus clientes.</p>
  </section>`;
}
window.inDropiConectar = (p) => conCarga(`inDropiCon-${p}`, "Abriendo Dropi...", async () => {
  const { url } = await api("POST", `/api/dropi/${p}/iniciar`);
  location.href = url;
});
window.inDropiProbar = (p) => conCarga(`inDropiProbar-${p}`, "Probando...", async () => {
  await api("POST", `/api/dropi/${p}/probar`);
  avisar("La conexión con Dropi funciona ✓");
});
window.inDropiActualizar = (p) => conCarga(`inDropiAct-${p}`, "Trayendo pedidos...", async () => {
  try { const r = await api("POST", `/api/dropi/${p}/actualizar`); avisar(`Listo: ${r.resultado}`); }
  finally { dropi = await api("GET", "/api/dropi").catch(() => dropi); render(); }
});
window.inDropiAuto = async (p, v) => {
  try { dropi[p] = await api("PUT", `/api/dropi/${p}`, { auto: v }); } catch (e) { avisar(e.message, "error"); }
};
window.inDropiQuitar = async (p) => {
  if (!confirm("¿Desconectar Dropi? Los pedidos que ya trajo se quedan en Finanzas.")) return;
  try { await api("DELETE", `/api/dropi/${p}`); dropi[p] = null; render(); } catch (e) { avisar(e.message, "error"); }
};

// ---------- Conector para Claude (MCP) ----------
let clavesMCP = [];
let claveNueva = null;   // se muestra una sola vez
function tarjetaClaude() {
  const url = claveNueva ? `${location.origin}/mcp/${claveNueva.clave}` : "";
  return `<section class="in-card">
    <div class="in-card-head">
      <span class="in-logo claude">C</span>
      <div><small>CLAUDE · CONECTOR MCP</small><p>Conecta CoDropX a Claude para pedirle en el chat: crear landings, titulares, imágenes, textos de Shopify y anuncios (también anuncios rápidos), y publicar en Shopify como borrador.</p></div>
    </div>
    ${claveNueva ? `<div class="in-mcp-nueva">
      <b>Tu dirección del conector</b> (cópiala ya: por seguridad no se vuelve a mostrar):
      <div class="in-mcp-url"><code id="mcpUrl">${esc(url)}</code><button class="in-btn" onclick="inCopiarMCP()"><i data-lucide="copy"></i> Copiar</button></div>
      <ol>
        <li>En <b>claude.ai</b>: Configuración → <b>Conectores</b> → <b>Agregar conector personalizado</b>.</li>
        <li>Nombre: <b>CoDropX</b>. URL: pega la dirección de arriba. Dale <b>Agregar</b>.</li>
        <li>En un chat nuevo, activa CoDropX en el botón de herramientas y pídele, por ejemplo: <i>"Hazme 5 anuncios del proyecto morral"</i>.</li>
      </ol>
      <p class="in-hint">En Claude Code: <code>claude mcp add --transport http codropx ${esc(url)}</code></p>
    </div>` : ""}
    ${clavesMCP.length ? `<div class="in-mcp-lista">${clavesMCP.map(k => `<div class="in-mcp-clave"><span><b>${esc(k.nombre)}</b> · termina en …${esc(k.final)} · creada ${fechaCorta(k.creado)}${k.ultimoUso ? ` · usada ${fechaCorta(k.ultimoUso)}` : " · sin usar"}</span><button class="in-link" onclick="inBorrarMCP('${esc(k._id)}')">Borrar</button></div>`).join("")}</div>` : ""}
    <div class="in-mcp-acc"><button id="inBtnMCP" class="in-btn primary" onclick="inCrearMCP()"><i data-lucide="key-round"></i> ${clavesMCP.length ? "Crear otra dirección" : "Crear mi dirección del conector"}</button>
    <span class="in-hint">Quien tenga la dirección puede usar tu CoDropX y gastar tu saldo de IA: no la compartas. Si se filtra, bórrala aquí.</span></div>
  </section>`;
}
window.inCrearMCP = () => conCarga("inBtnMCP", "Creando...", async () => {
  claveNueva = await api("POST", "/api/mcp/claves", { nombre: "Claude" });
  clavesMCP = await api("GET", "/api/mcp/claves");
  render();
});
window.inBorrarMCP = async (id) => {
  if (!confirm("¿Borrar esta dirección? Claude dejará de poder usar CoDropX con ella.")) return;
  try { await api("DELETE", `/api/mcp/claves/${id}`); clavesMCP = clavesMCP.filter(k => k._id !== id); if (claveNueva?._id === id) claveNueva = null; render(); }
  catch (e) { avisar(e.message, "error"); }
};
window.inCopiarMCP = async () => {
  try { await navigator.clipboard.writeText($("mcpUrl").textContent); avisar("Dirección copiada ✓"); } catch { avisar("Selecciónala y cópiala a mano", "error"); }
};

function tarjetaMeta() {
  const m = meta || {};
  const cabeza = `
    <div class="in-card-head">
      <span class="in-logo meta">∞</span>
      <div><small>META ADS</small><p>Conecta tu cuenta para traer el gasto de tus anuncios automáticamente.</p></div>
      ${m.conectado ? `<span class="in-badge ok">${(m.cuentas || []).length} cuentas</span>` : ""}
    </div>`;

  if (!m.configurado) {
    return `<section class="in-card">${cabeza}
      <div class="in-alerta">Falta terminar la configuración: pon en Render las variables <code>META_APP_ID</code>, <code>META_APP_SECRET</code> y <code>META_CONFIG_ID</code> y vuelve a cargar la página.</div>
    </section>`;
  }

  if (!m.conectado) {
    return `<section class="in-card">${cabeza}
      <ul class="in-puntos">
        <li><i data-lucide="shield-check"></i> Entras en la página oficial de Facebook: tu contraseña nunca pasa por CoDropX.</li>
        <li><i data-lucide="eye"></i> Permiso de solo lectura (<code>ads_read</code>): ve gasto y resultados, no puede crear, cambiar ni pausar nada.</li>
        <li><i data-lucide="unplug"></i> Lo quitas cuando quieras con "Desconectar".</li>
      </ul>
      <a class="in-btn meta" href="/api/meta/conectar"><span>∞</span> Conectar con Facebook</a>
    </section>`;
  }

  const vence = diasPara(m.expira);
  return `<section class="in-card">${cabeza}
    <p class="in-sub">Conectado como <b>${esc(m.nombre)}</b> desde el ${esc(fechaCorta(m.conectadoEl))}.
      ${vence !== null ? (vence <= 7
        ? `<span class="in-aviso">La conexión vence en ${Math.max(vence, 0)} día(s): dale a "Volver a conectar".</span>`
        : `Vence el ${esc(fechaCorta(m.expira))} (Meta pide reconectar cada ~60 días).`) : ""}</p>

    <p class="in-sub">Cuentas de anuncios disponibles. Marca las que usarás en CoDropX:</p>
    <div class="in-cuentas">
      ${(m.cuentas || []).length ? m.cuentas.map(c => `
        <label class="in-cuenta ${c.activa ? "" : "inactiva"}">
          <input type="checkbox" ${elegidas.has(c.account_id) ? "checked" : ""} onchange="inMarcar('${esc(c.account_id)}', this.checked)">
          <span class="in-ini">${esc((c.name || "?").trim().charAt(0).toUpperCase())}</span>
          <span class="in-nombre"><b>${esc(c.name)}</b><small>${esc(c.business || "")}</small></span>
          <span class="in-mon">${esc(c.currency)}</span>
          <span class="in-id">${esc(c.account_id)}</span>
          <span class="in-estado ${c.activa ? "ok" : ""}">${esc(c.status)}</span>
        </label>`).join("") : `<p class="in-sub">No encontramos cuentas publicitarias en esta conexión. Revisa que al conectar hayas marcado tus cuentas.</p>`}
    </div>

    <div class="in-acciones">
      <button id="inBtnGuardar" class="in-btn" onclick="inGuardar()"><i data-lucide="save"></i> Guardar selección (${elegidas.size})</button>
      <button id="inBtnGasto" class="in-btn claro" onclick="inGasto()"><i data-lucide="bar-chart-3"></i> Ver gasto últimos 7 días</button>
      <button id="inBtnActualizar" class="in-btn claro" onclick="inActualizar()"><i data-lucide="refresh-cw"></i> Actualizar cuentas</button>
      <a class="in-btn claro" href="/api/meta/conectar"><i data-lucide="link"></i> Volver a conectar</a>
      <button id="inBtnDesconectar" class="in-btn peligro" onclick="inDesconectar()"><i data-lucide="unplug"></i> Desconectar</button>
    </div>
    ${tablaGasto()}
  </section>`;
}

// ---------- Shopify ----------
let shopify = null;        // { tiendas, permisos }
let shFormAbierto = false;

function tarjetaShopify() {
  const sh = shopify || { tiendas: [], permisos: ["write_products", "write_files"] };
  const tiendas = sh.tiendas || [];
  const cabeza = `
    <div class="in-card-head">
      <span class="in-logo shopify">S</span>
      <div><small>SHOPIFY</small><p>Publica tus landings en tus tiendas como borrador, con las imágenes, el precio y los textos.</p></div>
      ${tiendas.length ? `<span class="in-badge ok">${tiendas.length} tienda${tiendas.length === 1 ? "" : "s"}</span>` : ""}
    </div>`;
  const lista = tiendas.map(t => `
    <div class="in-tienda ${t.conectada ? "" : "mal"}">
      <span class="in-ini">${esc((t.nombre || t.shop).charAt(0).toUpperCase())}</span>
      <span class="in-nombre"><b>${esc(t.nombre || t.shop)}</b><small>${esc(t.dominio || t.shop + ".myshopify.com")}</small></span>
      <span class="in-mon">${esc(t.moneda)}</span>
      <select title="País de esta tienda" onchange="inShPais('${esc(t._id)}', this.value)">
        <option value="" ${!t.pais ? "selected" : ""}>País…</option>
        <option value="CO" ${t.pais === "CO" ? "selected" : ""}>Colombia</option>
        <option value="EC" ${t.pais === "EC" ? "selected" : ""}>Ecuador</option>
      </select>
      <span class="in-estado ${t.conectada && !t.faltanPermisos.length ? "ok" : ""}">${t.error ? "Con error" : t.faltanPermisos.length ? "Faltan permisos" : "Conectada"}</span>
      <button class="in-btn claro chico" id="inShProbar-${esc(t._id)}" onclick="inShProbar('${esc(t._id)}')"><i data-lucide="refresh-cw"></i> Probar</button>
      <button class="in-btn peligro chico" onclick="inShQuitar('${esc(t._id)}')"><i data-lucide="unplug"></i></button>
      ${estadoSeccion(t)}
      ${t.error ? `<p class="in-aviso">${esc(t.error)}</p>` : t.faltanPermisos.length ? `<p class="in-aviso">Faltan permisos: ${t.faltanPermisos.map(esc).join(", ")}. Agrégalos en la app del Dev Dashboard, publica una versión nueva (Release) y apruébala en la tienda; luego dale a Probar.</p>` : ""}
    </div>`).join("");

  const form = (shFormAbierto || !tiendas.length) ? `
    <details class="in-guia" ${tiendas.length ? "" : "open"}>
      <summary>Cómo crear la app en Shopify (5 minutos, una vez por tienda)</summary>
      <ol>
        <li>En tu tienda: <b>Configuración → Apps → Desarrollar apps</b> → <b>Crear apps en el Dev Dashboard</b>.</li>
        <li><b>Create app</b> → <b>Start from Dev Dashboard</b> → nombre: <code>CoDropX</code> → Create.</li>
        <li>En <b>Versions</b>: App URL <code>https://codropx.com</code>, "Embed app in Shopify admin" apagado. En <b>Access scopes</b> pega: <code>${[...sh.permisos, "read_themes", "write_publications", "read_reports"].map(esc).join(",")}</code></li>
        <li><b>Release</b> (publica la versión) y luego <b>Install app</b> → elige tu tienda → aprueba.</li>
        <li>En <b>Settings</b> de la app copia el <b>Client ID</b> y el <b>Client secret</b> y pégalos aquí abajo.</li>
      </ol>
      <p class="in-sub">El secreto se guarda cifrado y nunca se vuelve a mostrar. CoDropX solo puede crear y editar productos y subir imágenes; los productos quedan en <b>borrador</b>.</p>
    </details>
    <div class="in-form">
      <label>Tienda<input id="inShShop" placeholder="mitienda.myshopify.com" autocomplete="off"></label>
      <label>Client ID<input id="inShId" autocomplete="off" spellcheck="false"></label>
      <label>Client secret<input id="inShSecreto" type="password" autocomplete="new-password" spellcheck="false"></label>
      <button id="inShConectar" class="in-btn" onclick="inShConectar()"><i data-lucide="plug"></i> Conectar tienda</button>
    </div>` : `<div class="in-acciones"><button class="in-btn claro" onclick="inShNueva()"><i data-lucide="plus"></i> Conectar otra tienda</button></div>`;

  return `<section class="in-card">${cabeza}${lista ? `<div class="in-tiendas">${lista}</div>` : ""}${form}${tiendas.length ? guiaSeccion() : ""}</section>`;
}

// Sección "CoDropX landing" para el tema (se instala una vez por tienda/tema)
function guiaSeccion() {
  return `
  <details class="in-guia">
    <summary>Poner tus landings en la plantilla del tema (una sola vez por tienda)</summary>
    <ol>
      <li>Si ya conectaste la tienda antes, agrega los permisos <code>read_themes</code>, <code>write_publications</code> y <code>read_reports</code> (visitas y conversión de tus landings) a tu app en el Dev Dashboard (Versions → Access scopes), dale <b>Release</b> y aprueba la actualización en la tienda. Luego aquí dale <b>Probar</b>.</li>
      <li>En Shopify: <b>Tienda online → Temas → … → Editar código</b>. En la carpeta <b>Sections</b> dale <b>Agregar nueva sección</b>, ponle de nombre <code>codropx-landing</code> y reemplaza todo lo que trae por el código de abajo. Guarda. <b>Si ya la tenías</b>, abre <code>codropx-landing.liquid</code> y pega el código nuevo encima (versión ${VERSION_SECCION}).</li>
      <li>En <b>Personalizar</b>, abre (o crea) <b>una</b> plantilla de producto para tus ban pages (ej. <code>ban-page</code>) y agrégale la sección <b>CoDropX landing</b>. Guarda. Esa misma plantilla sirve para todos tus productos.</li>
      <li><b>¿Quieres otra sección del tema entre las imágenes</b> (texto, video, reseñas de una app…)? En la CoDropX landing pon <b>Hasta la imagen</b> 5 (por ejemplo), agrega tu sección debajo y luego agrega <b>otra</b> CoDropX landing con <b>Desde la imagen</b> 6. El número de cada imagen lo ves en CoDropX → Publicar (vista previa).</li>
      <li>Los <b>GIF, botones de Releasit y el formulario</b> de cada producto los pones en CoDropX → Desarrollo → <b>Publicar</b> (tocando en el celular dónde va cada uno). Se guardan en el producto, así que no tienes que crear una plantilla por producto.</li>
      <li>Si quieres un botón igual en todos tus productos, todavía puedes ponerlo como bloque dentro de la sección (<b>Botón o GIF encima</b> / <b>Formulario de Releasit</b>).</li>
    </ol>
    <div class="in-acciones">
      <button class="in-btn" onclick="inCopiarSeccion()"><i data-lucide="copy"></i> Copiar código de la sección</button>
      <button class="in-btn claro" onclick="inDescargarSeccion()"><i data-lucide="download"></i> Descargar codropx-landing.liquid</button>
    </div>
    <p class="in-sub">Las imágenes quedan guardadas en cada producto (metacampos <code>codropx</code>), así que puedes cambiar el diseño de la plantilla cuando quieras sin volver a publicar.</p>
  </details>`;
}

window.inCopiarSeccion = async () => {
  try { await navigator.clipboard.writeText(SECCION_LIQUID); avisar("Código copiado ✓"); }
  catch {
    const t = document.createElement("textarea"); t.value = SECCION_LIQUID; document.body.appendChild(t); t.select();
    document.execCommand("copy"); t.remove(); avisar("Código copiado ✓");
  }
};
window.inDescargarSeccion = () => {
  const url = URL.createObjectURL(new Blob([SECCION_LIQUID], { type: "text/plain" }));
  const a = document.createElement("a"); a.href = url; a.download = "codropx-landing.liquid"; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

window.inShNueva = () => { shFormAbierto = true; render(); $("inShShop")?.focus(); };
window.inShConectar = () => conCarga("inShConectar", "Conectando...", async () => {
  const datos = { shop: $("inShShop").value, clientId: $("inShId").value, clientSecret: $("inShSecreto").value };
  const { tienda } = await api("POST", "/api/shopify/tiendas", datos);
  shopify.tiendas = [...shopify.tiendas.filter(t => t._id !== tienda._id), tienda];
  shFormAbierto = false;
  avisar(`${tienda.nombre || tienda.shop} conectada ✓`);
  render();
});
window.inShProbar = (id) => conCarga(`inShProbar-${id}`, "Probando...", async () => {
  try {
    const { tienda } = await api("POST", `/api/shopify/tiendas/${id}/probar`);
    shopify.tiendas = shopify.tiendas.map(t => t._id === id ? tienda : t);
    avisar(tienda.faltanPermisos.length ? "Conecta, pero faltan permisos" : "Conexión correcta ✓", tienda.faltanPermisos.length ? "error" : "ok");
  } finally {
    shopify = await api("GET", "/api/shopify/tiendas").catch(() => shopify);
    render();
  }
});
window.inShPais = async (id, pais) => {
  try {
    const { tienda } = await api("PUT", `/api/shopify/tiendas/${id}`, { pais });
    shopify.tiendas = shopify.tiendas.map(t => t._id === id ? tienda : t);
    avisar("Guardado ✓");
  } catch (err) { avisar(err.message, "error"); }
};
window.inShQuitar = async (id) => {
  const t = shopify.tiendas.find(x => x._id === id);
  if (!confirm(`¿Quitar "${t?.nombre || t?.shop}" de CoDropX? Los productos ya publicados siguen en tu tienda. Para quitarle el acceso del todo, desinstala la app en Shopify.`)) return;
  try {
    await api("DELETE", `/api/shopify/tiendas/${id}`);
    shopify.tiendas = shopify.tiendas.filter(x => x._id !== id);
    render();
  } catch (err) { avisar(err.message, "error"); }
};

function tablaGasto() {
  if (!gasto) return "";
  if (!gasto.cuentas.length) return `<p class="in-sub">Marca y guarda al menos una cuenta para ver su gasto.</p>`;
  return `<div class="in-gasto">
    ${gasto.cuentas.map(c => {
      const total = c.dias.reduce((a, d) => a + d.gasto, 0);
      const compras = c.dias.reduce((a, d) => a + d.compras, 0);
      return `<div class="in-gasto-cta">
        <div class="in-gasto-head"><b>${esc(c.cuenta)}</b>
          ${c.error ? `<span class="in-aviso">${esc(c.error)}</span>` : `<span>${dinero(total, c.moneda)} · ${compras} compras${compras ? ` · ${dinero(total / compras, c.moneda)} por compra` : ""}</span>`}
        </div>
        ${c.dias.length ? `<table><thead><tr><th>Día</th><th>Gasto</th><th>Compras</th><th>Clics</th></tr></thead><tbody>
          ${c.dias.map(d => `<tr><td>${esc(d.fecha)}</td><td>${dinero(d.gasto, c.moneda)}</td><td>${d.compras}</td><td>${d.clics}</td></tr>`).join("")}
        </tbody></table>` : (c.error ? "" : `<p class="in-sub">Sin gasto en estos días.</p>`)}
      </div>`;
    }).join("")}
    <p class="in-nota">"Compras" es lo que reporta el píxel (pedidos), no entregas. Las entregas reales vendrán de Dropi.</p>
  </div>`;
}

async function cargar() {
  const [m, sh] = await Promise.all([
    api("GET", "/api/meta/estado"),
    api("GET", "/api/shopify/tiendas").catch(() => ({ tiendas: [], permisos: ["write_products", "write_files"] }))
  ]);
  meta = m;
  shopify = sh;
  try { clavesMCP = await api("GET", "/api/mcp/claves"); } catch { clavesMCP = []; }
  try { dropi = await api("GET", "/api/dropi"); } catch { dropi = { CO: null, EC: null }; }
  shFormAbierto = false;
  elegidas = new Set(meta.elegidas || []);
}

function avisoVueltaDropi() {
  const r = window.__dropiResultado;
  if (!r) return;
  window.__dropiResultado = null;
  if (r.startsWith("ok")) avisar("Dropi conectado ✓. Dale «Actualizar ahora» para traer tus pedidos.");
  else avisar(`Dropi: ${r.replace(/^error:/, "")}`, "error");
}

window.inMarcar = (id, v) => {
  if (v) elegidas.add(id); else elegidas.delete(id);
  const b = $("inBtnGuardar");
  if (b) b.innerHTML = `<i data-lucide="save"></i> Guardar selección (${elegidas.size})`;
  iconos();
};

window.inGuardar = () => conCarga("inBtnGuardar", "Guardando...", async () => {
  const r = await api("PUT", "/api/meta/cuentas", { elegidas: [...elegidas] });
  meta = { ...meta, ...r };
  elegidas = new Set(r.elegidas || []);
  gasto = null;
  avisar("Cuentas guardadas ✓");
  render();
});

window.inActualizar = () => conCarga("inBtnActualizar", "Leyendo cuentas...", async () => {
  const r = await api("POST", "/api/meta/actualizar");
  meta = { ...meta, ...r };
  elegidas = new Set(r.elegidas || []);
  avisar("Cuentas actualizadas ✓");
  render();
});

window.inGasto = () => conCarga("inBtnGasto", "Leyendo gasto...", async () => {
  gasto = await api("GET", "/api/meta/gasto?dias=7");
  render();
});

window.inDesconectar = async () => {
  if (!confirm("¿Desconectar Meta Ads? CoDropX deja de leer tus cuentas y se retira el permiso en Facebook.")) return;
  await conCarga("inBtnDesconectar", "Desconectando...", async () => {
    await api("DELETE", "/api/meta");
    gasto = null;
    await cargar();
    avisar("Meta Ads desconectado");
    render();
  });
};

registrarRuta("integraciones", async (view) => {
  window.marcarMenuActivo?.("integraciones");
  view.innerHTML = `<div class="in-page"><p class="est-muted">Cargando integraciones...</p></div>`;
  try {
    await cargar();
    gasto = null;
    render();
    avisoVueltaDropi();
    const r = window.__metaResultado;
    if (r) {
      window.__metaResultado = null;
      const [texto, tipo] = MENSAJES[r] || ["Listo", "ok"];
      avisar(texto, tipo);
    }
  } catch (err) {
    view.innerHTML = `<div class="in-page"><p class="est-error">${esc(err.message)}</p></div>`;
  }
});

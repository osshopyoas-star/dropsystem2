// =============================================
// 🔐 CONTRASEÑAS — bóveda cifrada en el navegador
// La clave maestra nunca sale de este navegador: con ella se deriva la llave (PBKDF2 → AES-GCM 256)
// y al servidor solo llega texto cifrado. Se vuelve a cerrar sola a los 10 minutos sin usarla.
// =============================================
import { registrarRuta } from "./navegacion.js";
import { escapeHTML } from "../core/utils.js";

const $ = (id) => document.getElementById(id);
const esc = (v) => escapeHTML(v ?? "");
const iconos = () => { if (window.lucide) lucide.createIcons(); };
const PRUEBA = "codropx-boveda-ok";
const CIERRE_MS = 10 * 60 * 1000;

let llave = null;          // CryptoKey (solo en memoria)
let config = null;
let items = [];            // { _id, servicio, usuario, clave, url, nota, actualizado }
let filtro = "";
let editando = null;       // null | "nuevo" | _id
let visibles = new Set();
let reloj = null;

async function api(metodo, url, body) {
  const res = await fetch(url, { method: metodo, headers: body ? { "Content-Type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Error ${res.status}`);
  return data;
}
function avisar(texto, tipo = "ok") {
  let el = $("estToast");
  if (!el) { el = document.createElement("div"); el.id = "estToast"; document.body.appendChild(el); }
  el.textContent = texto; el.className = `est-toast show ${tipo}`;
  clearTimeout(el._t); el._t = setTimeout(() => el.classList.remove("show"), tipo === "error" ? 4000 : 1500);
}

// ---------- Cifrado ----------
const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const deB64 = (s) => Uint8Array.from(atob(s), c => c.charCodeAt(0));
async function derivar(maestra, sal, iteraciones) {
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(maestra), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", salt: deB64(sal), iterations: iteraciones, hash: "SHA-256" }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}
async function cifrar(texto, k = llave) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, k, new TextEncoder().encode(texto));
  return `${b64(iv)}.${b64(ct)}`;
}
async function descifrar(paquete, k = llave) {
  const [iv, ct] = String(paquete).split(".");
  const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: deB64(iv) }, k, deB64(ct));
  return new TextDecoder().decode(pt);
}

// ---------- Cerrar sola ----------
function tocar() {
  clearTimeout(reloj);
  reloj = setTimeout(() => { cerrar(); avisar("La bóveda se cerró por seguridad"); }, CIERRE_MS);
}
function cerrar() {
  llave = null; items = []; visibles = new Set(); editando = null; clearTimeout(reloj);
  if (window.enPantalla?.("boveda")) render();
}
window.addEventListener("hashchange", () => { if (!location.hash.includes("boveda")) cerrar(); });

// ---------- Pantalla ----------
function render() {
  const view = $("view");
  if (!view || !window.enPantalla("boveda")) return;
  if (!window.crypto?.subtle) { view.innerHTML = `<div class="est-page"><p class="est-error">Este navegador no permite cifrar. Abre CoDropX con https.</p></div>`; return; }
  if (!llave) return renderCandado(view);
  const lista = items.filter(i => !filtro || `${i.servicio} ${i.usuario} ${i.url}`.toLowerCase().includes(filtro.toLowerCase()));
  view.innerHTML = `
  <div class="est-page bv-page">
    <header class="est-head bv-head"><div>
      <h1><i data-lucide="lock-keyhole"></i> Contraseñas</h1>
      <p class="est-muted">Cifradas en tu navegador con tu clave maestra: ni CoDropX puede leerlas. Se cierra sola a los 10 minutos.</p>
    </div><button class="est-btn" onclick="bvCerrar()"><i data-lucide="lock"></i> Cerrar bóveda</button></header>
    <div class="bv-barra">
      <input id="bvBuscar" class="est-input" placeholder="Buscar (Meta, Shopify, Dropi…)" value="${esc(filtro)}" oninput="bvBuscar(this.value)">
      <button class="est-btn primary" onclick="bvNueva()"><i data-lucide="plus"></i> Agregar contraseña</button>
    </div>
    ${editando === "nuevo" ? formulario({}) : ""}
    <div class="bv-lista">
      ${lista.map(i => editando === i._id ? formulario(i) : `
        <div class="bv-item">
          <div class="bv-info">
            <b>${esc(i.servicio)}</b>
            ${i.url ? `<a href="${esc(/^https?:\/\//.test(i.url) ? i.url : `https://${i.url}`)}" target="_blank" rel="noopener noreferrer">${esc(i.url)}</a>` : ""}
            <div class="bv-fila"><small>Usuario</small><code>${esc(i.usuario || "—")}</code>${i.usuario ? `<button class="bv-mini" title="Copiar usuario" onclick="bvCopiar('${i._id}', 'usuario')"><i data-lucide="copy"></i></button>` : ""}</div>
            <div class="bv-fila"><small>Contraseña</small><code>${visibles.has(i._id) ? esc(i.clave) : "••••••••••"}</code>
              <button class="bv-mini" title="${visibles.has(i._id) ? "Ocultar" : "Ver"}" onclick="bvVer('${i._id}')"><i data-lucide="${visibles.has(i._id) ? "eye-off" : "eye"}"></i></button>
              <button class="bv-mini" title="Copiar contraseña" onclick="bvCopiar('${i._id}', 'clave')"><i data-lucide="copy"></i></button></div>
            ${i.nota ? `<p class="est-muted bv-nota">${esc(i.nota)}</p>` : ""}
          </div>
          <div class="bv-acc"><button class="est-btn chico" onclick="bvEditar('${i._id}')"><i data-lucide="pencil"></i> Editar</button><button class="est-btn chico ghost danger" onclick="bvBorrar('${i._id}')"><i data-lucide="trash-2"></i></button></div>
        </div>`).join("") || `<p class="est-muted">${items.length ? "Nada coincide con la búsqueda." : "Aún no tienes contraseñas guardadas."}</p>`}
    </div>
  </div>`;
  iconos();
}
function renderCandado(view) {
  const nueva = !config;
  view.innerHTML = `
  <div class="est-page bv-page">
    <div class="est-card bv-candado">
      <h2><i data-lucide="lock-keyhole"></i> ${nueva ? "Crea tu clave maestra" : "Abre tu bóveda"}</h2>
      ${nueva ? `<p class="est-muted">Con esta clave se cifran todas tus contraseñas en este navegador. <b>CoDropX no la guarda y no la puede recuperar: si la olvidas, pierdes las contraseñas.</b> Usa una frase larga que no uses en otro lado y anótala en un lugar seguro.</p>` : `<p class="est-muted">Escribe tu clave maestra. No es la contraseña de CoDropX.</p>`}
      <div class="est-form">
        <label>Clave maestra</label><input id="bvMaestra" type="password" autocomplete="off" data-lpignore="true" data-1p-ignore onkeydown="if(event.key==='Enter')bvAbrir()">
        ${nueva ? `<label>Repítela</label><input id="bvMaestra2" type="password" autocomplete="off" data-lpignore="true" data-1p-ignore onkeydown="if(event.key==='Enter')bvAbrir()"><span class="est-hint">Mínimo 10 caracteres. Ejemplo de frase: "mi perro come arepa los martes".</span>` : ""}
      </div>
      <button id="bvBtn" class="est-btn primary" onclick="bvAbrir()"><i data-lucide="${nueva ? "key-round" : "unlock"}"></i> ${nueva ? "Crear bóveda" : "Abrir"}</button>
      ${nueva ? "" : `<details class="bv-reiniciar"><summary>¿Olvidaste la clave maestra? Empezar de nuevo</summary>
        <p class="est-muted">Se borran la clave maestra y <b>todas</b> las contraseñas guardadas. No se puede deshacer. Escribe la contraseña con la que entras a CoDropX:</p>
        <div class="est-form"><input id="bvLogin" type="password" autocomplete="current-password" placeholder="Contraseña de CoDropX"></div>
        <button class="est-btn ghost danger" onclick="bvReiniciar()"><i data-lucide="trash-2"></i> Borrar todo y empezar de nuevo</button>
      </details>`}
    </div>
  </div>`;
  iconos();
  setTimeout(() => $("bvMaestra")?.focus(), 50);
}
function formulario(i) {
  return `<div class="bv-item bv-form est-form">
    <div class="est-row">
      <div><label>Servicio</label><input id="bvServicio" placeholder="Ej: Meta Business, Shopify TuPaqueteCo" value="${esc(i.servicio || "")}" maxlength="120"></div>
      <div><label>Página (opcional)</label><input id="bvUrl" placeholder="Ej: business.facebook.com" value="${esc(i.url || "")}" maxlength="300"></div>
    </div>
    <div class="est-row">
      <div><label>Usuario o correo</label><input id="bvUsuario" value="${esc(i.usuario || "")}" maxlength="200" autocomplete="off" data-lpignore="true" data-1p-ignore></div>
      <div><label>Contraseña</label><div class="bv-clave"><input id="bvClave" type="text" value="${esc(i.clave || "")}" maxlength="500" autocomplete="off" data-lpignore="true" data-1p-ignore><button class="est-btn chico" onclick="bvGenerar()" title="Crear una segura"><i data-lucide="wand-sparkles"></i> Generar</button></div></div>
    </div>
    <label>Nota (opcional)</label><textarea id="bvNota" rows="2" maxlength="1000" placeholder="Ej: códigos de respaldo, quién la usa">${esc(i.nota || "")}</textarea>
    <div class="est-actions"><button class="est-btn primary" onclick="bvGuardar()"><i data-lucide="save"></i> Guardar</button><button class="est-btn ghost" onclick="bvCancelar()">Cancelar</button></div>
  </div>`;
}

// ---------- Acciones ----------
async function cargar() {
  const r = await api("GET", "/api/boveda");
  config = r.config;
  return r.items;
}
window.bvAbrir = async () => {
  const m = $("bvMaestra")?.value || "";
  const b = $("bvBtn");
  try {
    if (!config) {
      if (m.length < 10) return avisar("La clave maestra debe tener al menos 10 caracteres", "error");
      if (m !== ($("bvMaestra2")?.value || "")) return avisar("Las dos claves no son iguales", "error");
      if (b) { b.disabled = true; b.textContent = "Creando..."; }
      const sal = b64(crypto.getRandomValues(new Uint8Array(16)));
      const k = await derivar(m, sal, 310000);
      await api("POST", "/api/boveda/config", { sal, iteraciones: 310000, prueba: await cifrar(PRUEBA, k) });
      config = { sal, iteraciones: 310000 };
      llave = k; items = [];
    } else {
      if (b) { b.disabled = true; b.textContent = "Abriendo..."; }
      const crudos = await cargar();
      const k = await derivar(m, config.sal, config.iteraciones);
      try { if (await descifrar(config.prueba, k) !== PRUEBA) throw 0; }
      catch { if (b) { b.disabled = false; b.textContent = "Abrir"; } return avisar("Clave maestra incorrecta", "error"); }
      llave = k;
      items = await Promise.all(crudos.map(async c => ({ _id: c._id, servicio: await descifrar(c.servicio), ...JSON.parse(await descifrar(c.datos)), actualizado: c.actualizado })));
    }
    tocar(); render();
  } catch (e) { avisar(e.message, "error"); if (b) { b.disabled = false; b.textContent = config ? "Abrir" : "Crear bóveda"; } }
};
window.bvCerrar = () => cerrar();
window.bvReiniciar = async () => {
  const password = $("bvLogin")?.value || "";
  if (!password) return avisar("Escribe la contraseña de CoDropX", "error");
  if (!confirm("¿Borrar la clave maestra y TODAS las contraseñas guardadas? No se puede deshacer.")) return;
  try { await api("POST", "/api/boveda/reiniciar", { password }); config = null; items = []; llave = null; render(); avisar("Bóveda en blanco: crea tu clave maestra"); }
  catch (e) { avisar(e.message, "error"); }
};
window.bvBuscar = (v) => { filtro = v; tocar(); const pos = $("bvBuscar")?.selectionStart; render(); const el = $("bvBuscar"); if (el) { el.focus(); el.setSelectionRange(pos, pos); } };
window.bvNueva = () => { editando = "nuevo"; tocar(); render(); setTimeout(() => $("bvServicio")?.focus(), 30); };
window.bvEditar = (id) => { editando = id; tocar(); render(); };
window.bvCancelar = () => { editando = null; tocar(); render(); };
window.bvVer = (id) => { visibles.has(id) ? visibles.delete(id) : visibles.add(id); tocar(); render(); };
window.bvCopiar = async (id, campo) => {
  const i = items.find(x => x._id === id); if (!i) return;
  try { await navigator.clipboard.writeText(i[campo] || ""); avisar(campo === "clave" ? "Contraseña copiada ✓" : "Usuario copiado ✓"); } catch { avisar("No se pudo copiar", "error"); }
  tocar();
};
window.bvGenerar = () => {
  const letras = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%&*?";
  const r = crypto.getRandomValues(new Uint32Array(20));
  $("bvClave").value = [...r].map(n => letras[n % letras.length]).join("");
};
window.bvGuardar = async () => {
  const datos = { usuario: $("bvUsuario").value.trim(), clave: $("bvClave").value, url: $("bvUrl").value.trim(), nota: $("bvNota").value.trim() };
  const servicio = $("bvServicio").value.trim();
  if (!servicio) return avisar("Escribe de qué servicio es", "error");
  if (!datos.clave) return avisar("Escribe la contraseña", "error");
  try {
    const body = { servicio: await cifrar(servicio), datos: await cifrar(JSON.stringify(datos)) };
    const r = editando === "nuevo" ? await api("POST", "/api/boveda", body) : await api("PUT", `/api/boveda/${editando}`, body);
    const nuevo = { _id: r._id, servicio, ...datos, actualizado: r.actualizado };
    items = [nuevo, ...items.filter(x => x._id !== r._id)];
    editando = null; tocar(); render(); avisar("Guardada ✓");
  } catch (e) { avisar(e.message, "error"); }
};
window.bvBorrar = async (id) => {
  const i = items.find(x => x._id === id);
  if (!confirm(`¿Borrar la contraseña de "${i?.servicio || ""}"? No se puede deshacer.`)) return;
  try { await api("DELETE", `/api/boveda/${id}`); items = items.filter(x => x._id !== id); tocar(); render(); } catch (e) { avisar(e.message, "error"); }
};

registrarRuta("boveda", async (view) => {
  window.marcarMenuActivo?.("boveda");
  if (!llave) {
    view.innerHTML = `<div class="est-page"><p class="est-muted">Cargando...</p></div>`;
    try { await cargar(); } catch (e) { view.innerHTML = `<div class="est-page"><p class="est-error">${esc(e.message)}</p></div>`; return; }
  }
  render();
});

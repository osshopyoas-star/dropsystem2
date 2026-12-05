// =============================================
// 🔌 DROPI CONECTADO (por la dirección MCP de Dropi)
// Trae pedidos nuevos y actualiza el estado de los que ya están. Los costos (proveedor, flete,
// devolución, ganancia) NO los da Dropi por aquí: se estiman con los del último Excel del mismo
// producto y el Excel los reemplaza por los reales cuando lo subes.
// Nunca se guardan datos de clientes (nombre, teléfono, documento, dirección).
// =============================================
import mongoose from "mongoose";
import crypto from "crypto";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { SSEClientTransport } from "@modelcontextprotocol/sdk/client/sse.js";
import { DropiLinea, FinanzasConfig } from "./rutas-finanzas.js";

const PAISES = ["CO", "EC"];
const pais = (p) => (PAISES.includes(p) ? p : "CO");
const conexionSchema = new mongoose.Schema({
  owner: { type: mongoose.Schema.Types.ObjectId, ref: "Usuario", index: true },
  pais: { type: String, enum: PAISES, default: "CO" },
  url: { type: String, required: true },        // dirección del MCP de Dropi (si trae clave, nunca se devuelve completa)
  acceso: String, refresco: String, expira: Date, // sesión de Dropi (OAuth): nunca se devuelven
  pendiente: { type: mongoose.Schema.Types.Mixed, default: null },
  clientId: String,   // { estado, verificador, redirect, clientId, creado } mientras inicias sesión
  auto: { type: Boolean, default: true },        // actualizar solo cada mañana
  ultima: Date, resultado: String, error: String,
  creado: { type: Date, default: Date.now }
});
conexionSchema.index({ owner: 1, pais: 1 }, { unique: true });
export const DropiConexion = mongoose.model("DropiConexion", conexionSchema);
// CoDropX registrado como app en Dropi (uno por dirección de regreso)
const appSchema = new mongoose.Schema({ redirect: { type: String, unique: true }, clientId: String, creado: { type: Date, default: Date.now } });
const DropiApp = mongoose.model("DropiApp", appSchema);

// ---------- Iniciar sesión con Dropi (OAuth con PKCE, como lo hace Claude) ----------
export const DROPI_MCP = "https://mcp.dropi.co/mcp";
const DROPI_AUTH = "https://mcp.dropi.co";
const b64url = (buf) => Buffer.from(buf).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
async function clienteDropi(redirect) {
  const ya = await DropiApp.findOne({ redirect }).lean();
  if (ya?.clientId) return ya.clientId;
  const r = await fetch(`${DROPI_AUTH}/oauth/register`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ client_name: "CoDropX", redirect_uris: [redirect], grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], token_endpoint_auth_method: "none" })
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.client_id) throw new Error(`Dropi no dejó registrar a CoDropX (${r.status})`);
  await DropiApp.updateOne({ redirect }, { $set: { clientId: j.client_id } }, { upsert: true });
  return j.client_id;
}
async function pedirToken(params) {
  const r = await fetch(`${DROPI_AUTH}/oauth/token`, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" }, body: new URLSearchParams(params) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) throw Object.assign(new Error(`Dropi no dio acceso (${j.error_description || j.error || r.status})`), { sesion: true });
  return j;
}
const guardarTokens = (j, viejoRefresco) => ({ acceso: j.access_token, refresco: j.refresh_token || viejoRefresco || "", expira: new Date(Date.now() + (Number(j.expires_in) || 3600) * 1000) });
// Token vigente (lo renueva si está por vencer)
async function tokenVigente(con, forzar = false) {
  if (!con.refresco && !con.acceso) return null;
  if (!forzar && con.acceso && con.expira && new Date(con.expira).getTime() - Date.now() > 120e3) return con.acceso;
  if (!con.refresco) throw Object.assign(new Error("La sesión de Dropi se venció"), { sesion: true });
  const app = await DropiApp.findOne({}).sort({ creado: 1 }).lean();
  const j = await pedirToken({ grant_type: "refresh_token", refresh_token: con.refresco, client_id: con.clientId || app?.clientId || "" });
  const t = guardarTokens(j, con.refresco);
  await DropiConexion.updateOne({ _id: con._id }, { $set: t });
  Object.assign(con, t);
  return t.acceso;
}

const MAX_DETALLES = 250;      // pedidos nuevos por actualización (cada uno pide su detalle a Dropi)
const DIAS = 60;

// ---------- Leer las respuestas de Dropi (JSON o texto tipo "items[2]{a,b}:") ----------
function partirFila(linea) {
  const out = [];
  let cur = "", comillas = false, fueComilla = false;
  for (let i = 0; i < linea.length; i++) {
    const ch = linea[i];
    if (comillas) {
      if (ch === "\\" && i + 1 < linea.length) { cur += linea[++i]; continue; }
      if (ch === '"') { comillas = false; continue; }
      cur += ch;
    } else if (ch === '"') { comillas = true; fueComilla = true; }
    else if (ch === ",") { out.push(fueComilla ? cur : cur.trim()); cur = ""; fueComilla = false; }
    else cur += ch;
  }
  out.push(fueComilla ? cur : cur.trim());
  return out;
}
// Devuelve las filas de la tabla "nombre[N]{campos}:" del texto
export function leerTabla(texto, nombre = "items") {
  const lineas = String(texto || "").split(/\r?\n/);
  const re = new RegExp(`^(\\s*)${nombre}\\[(\\d+)\\]\\{([^}]*)\\}:\\s*$`);
  for (let i = 0; i < lineas.length; i++) {
    const m = lineas[i].match(re);
    if (!m) continue;
    const campos = partirFila(m[3]);
    const filas = [];
    for (let j = i + 1; j < lineas.length && filas.length < Number(m[2]); j++) {
      if (!lineas[j].trim()) continue;
      if (lineas[j].search(/\S/) <= m[1].length) break;
      const v = partirFila(lineas[j].trim());
      filas.push(Object.fromEntries(campos.map((c, k) => [c, v[k] ?? ""])));
    }
    return filas;
  }
  return [];
}
// Formato lista: "items[N]:" y debajo "- campo: valor" (un pedido por guion)
const valorDe = (v) => {
  v = String(v ?? "").trim();
  if (/^".*"$/.test(v)) { try { return JSON.parse(v); } catch { return v.slice(1, -1); } }
  return v;
};
export function leerLista(texto, nombre = "items") {
  const lineas = String(texto || "").split(/\r?\n/);
  const re = new RegExp(`^(\\s*)${nombre}\\[(\\d+)\\]:\\s*$`);
  for (let i = 0; i < lineas.length; i++) {
    const m = lineas[i].match(re);
    if (!m) continue;
    const base = m[1].length, out = [];
    let cur = null, nivel = -1;
    for (let j = i + 1; j < lineas.length; j++) {
      const l = lineas[j];
      if (!l.trim()) continue;
      const sangria = l.search(/\S/);
      if (sangria <= base) break;
      const g = l.match(/^(\s*)-\s+(.*)$/);
      let resto;
      if (g && (nivel < 0 || g[1].length <= nivel)) { cur = {}; out.push(cur); nivel = g[1].length; resto = g[2]; }
      else if (cur && sangria === nivel + 2) resto = l.trim();
      else continue;              // datos anidados (cliente, etc.): no se usan
      const kv = resto.match(/^([A-Za-z0-9_]+):\s*(.*)$/);
      if (kv && kv[2] !== "") cur[kv[1]] = valorDe(kv[2]);
    }
    return out;
  }
  return [];
}
const textoDe = (r) => (r?.content || []).filter(c => c.type === "text").map(c => c.text).join("\n");
function itemsDe(r, nombre = "items") {
  const s = r?.structuredContent;
  if (s && Array.isArray(s[nombre])) return s[nombre];
  const t = textoDe(r);
  try { const j = JSON.parse(t); if (Array.isArray(j?.[nombre])) return j[nombre]; } catch {}
  const tabla = leerTabla(t, nombre);
  return tabla.length ? tabla : leerLista(t, nombre);
}

// ---------- Conexión ----------
export function urlValida(u) {
  try { const x = new URL(String(u || "").trim()); return x.protocol === "https:" ? x.toString() : null; } catch { return null; }
}
async function conectar(url, token = null) {
  const intentar = async (Transporte) => {
    const c = new Client({ name: "codropx", version: "1.0.0" });
    const opciones = token ? { requestInit: { headers: { Authorization: `Bearer ${token}` } } } : undefined;
    await c.connect(new Transporte(new URL(url), opciones));
    return c;
  };
  try { return await intentar(StreamableHTTPClientTransport); }
  catch (e) {
    if (/401|403|unauthori|forbidden/i.test(String(e?.message))) throw e;
    return await intentar(SSEClientTransport);
  }
}
function errorAmable(e) {
  const m = String(e?.message || e || "");
  if (/401|403|unauthori|forbidden|invalid.?token/i.test(m)) return "Dropi no aceptó la dirección (pide iniciar sesión o la clave no sirve). Copia de nuevo la dirección del MCP de Dropi.";
  if (/ENOTFOUND|ECONNREFUSED|fetch failed|network/i.test(m)) return "No se pudo conectar con la dirección de Dropi. Revisa que esté bien copiada.";
  return `Dropi respondió con un error: ${m.slice(0, 160)}`;
}
const llamar = async (c, name, args) => {
  const r = await c.callTool({ name, arguments: args });
  if (r?.isError) throw new Error(textoDe(r).slice(0, 200) || `Error en ${name}`);
  return r;
};

// Conecta con la sesión de Dropi (y si Dropi dice que venció, la renueva una vez)
async function conectarCon(con) {
  const token = await tokenVigente(con);
  try { return await conectar(con.url, token); }
  catch (e) {
    if (token && /401|unauthori/i.test(String(e?.message))) return conectar(con.url, await tokenVigente(con, true));
    throw e;
  }
}
export async function probarConexion(url, con = null) {
  const c = con ? await conectarCon(con) : await conectar(url);
  try {
    const { tools } = await c.listTools();
    const nombres = (tools || []).map(t => t.name);
    if (!nombres.includes("list_orders") || !nombres.includes("get_order")) throw new Error("Esa dirección no es el MCP de Dropi (no trae list_orders)");
    return { ok: true, herramientas: nombres.length };
  } finally { await c.close().catch(() => {}); }
}

const hoy = () => new Date(Date.now() - 5 * 3600e3).toISOString().slice(0, 10);   // hora Colombia/Ecuador
const restar = (f, d) => new Date(new Date(`${f}T12:00:00Z`).getTime() - d * 86400e3).toISOString().slice(0, 10);
const num = (v) => { const n = Number(String(v ?? "").replace(/[^\d.-]/g, "")); return Number.isFinite(n) ? n : 0; };

// ---------- Actualizar ----------
export async function sincronizar(con, { dias = DIAS } = {}) {
  const owner = con.owner, p = con.pais;
  const c = await conectarCon(con);
  try {
    const hasta = hoy(), desde = restar(hasta, Math.min(88, dias));
    // 1) Pedidos del periodo (de a 100)
    const pedidos = [];
    for (let start = 0; start < 5000; start += 100) {
      const r = await llamar(c, "list_orders", { from: desde, until: hasta, start, result_number: 100 });
      const items = itemsDe(r);
      // Si Dropi no da nada, se guarda qué respondió (solo encabezados, sin datos de clientes) para saber por qué
      if (start === 0 && !items.length) {
        const sc = r?.structuredContent ? `datos: ${Object.keys(r.structuredContent).join(",")} · ` : "";
        const txt = textoDe(r).split(/\r?\n/).filter(l => l.trim() && !/^\s/.test(l)).join(" | ");
        console.log("Dropi list_orders vacío:", sc, txt.slice(0, 400));
        if (!/\[0\]|count:\s*0/.test(txt)) throw Object.assign(new Error(`Dropi respondió algo que CoDropX no entendió: ${sc}${txt.slice(0, 200) || "(vacío)"}`), { status: 502 });
        throw Object.assign(new Error(`Dropi dice que no hay pedidos del ${desde} al ${hasta} en la cuenta con la que iniciaste sesión. Si tienes varias cuentas de Dropi, desconecta e inicia sesión con la que tiene los pedidos. (Dropi: ${txt.slice(0, 160)})`), { status: 404 });
      }
      pedidos.push(...items);
      if (items.length < 100) break;
    }
    const porId = new Map();
    for (const o of pedidos) if (o?.order_id) porId.set(String(o.order_id), o);
    const ids = [...porId.keys()];
    const ya = new Set(ids.length ? await DropiLinea.distinct("ordenId", { owner, pais: p, ordenId: { $in: ids } }) : []);

    // 2) Los que ya están: solo estado, guía y transportadora (los costos del Excel no se tocan)
    const ops = [];
    for (const id of ids.filter(x => ya.has(x))) {
      const o = porId.get(id);
      const set = { estatus: String(o.status || "").slice(0, 80) };
      if (o.tracking_code) set.guia = String(o.tracking_code).slice(0, 60);
      if (o.shipping_company) set.transportadora = String(o.shipping_company).slice(0, 60);
      ops.push({ updateMany: { filter: { owner, pais: p, ordenId: id }, update: { $set: set } } });
    }
    let actualizados = 0;
    for (let i = 0; i < ops.length; i += 1000) actualizados += (await DropiLinea.bulkWrite(ops.slice(i, i + 1000), { ordered: false })).modifiedCount || 0;

    // 3) Los nuevos: se pide el detalle (productos) y los costos se estiman con el último Excel del producto
    const nuevos = ids.filter(x => !ya.has(x)).slice(0, MAX_DETALLES);
    const faltan = Math.max(0, ids.filter(x => !ya.has(x)).length - nuevos.length);
    const detalles = new Map();
    let k = 0;
    const trabajador = async () => {
      while (k < nuevos.length) {
        const id = nuevos[k++];
        try { detalles.set(id, itemsDe(await llamar(c, "get_order", { id }))); } catch { /* se intenta en la próxima */ }
      }
    };
    await Promise.all([trabajador(), trabajador(), trabajador(), trabajador()]);

    const prodIds = [...new Set([...detalles.values()].flat().map(it => String(it.product_id || "")).filter(Boolean))];
    const costos = new Map();
    if (prodIds.length) {
      const ultimas = await DropiLinea.aggregate([
        { $match: { owner: new mongoose.Types.ObjectId(String(owner)), pais: p, productoId: { $in: prodIds }, estimado: { $ne: true } } },
        { $sort: { fecha: -1 } },
        { $group: { _id: "$productoId", proveedor: { $first: "$proveedor" }, cantidad: { $first: "$cantidad" }, flete: { $first: "$flete" }, comision: { $first: "$comision" }, categoria: { $first: "$categoria" }, sku: { $first: "$sku" } } }
      ]);
      for (const u of ultimas) costos.set(String(u._id), u);
    }
    const fletesRecientes = (await DropiLinea.find({ owner, pais: p, flete: { $gt: 0 }, estimado: { $ne: true } }).sort({ fecha: -1 }).limit(60).select("flete").lean()).map(x => x.flete).sort((a, b) => a - b);
    const fleteTipico = fletesRecientes.length ? fletesRecientes[Math.floor(fletesRecientes.length / 2)] : 0;

    const ahora = new Date();
    const nuevas = [];
    let sinCosto = 0;
    for (const [id, items] of detalles) {
      const o = porId.get(id);
      const creado = String(o.created_at || "");
      if (!/^\d{4}-\d{2}-\d{2}/.test(creado)) continue;
      items.forEach((it, n) => {
        const cant = Math.max(1, Math.round(num(it.qty)) || 1);
        const u = costos.get(String(it.product_id || ""));
        if (!u) sinCosto++;
        nuevas.push({
          owner, pais: p, cuenta: "", ordenId: id, productoId: String(it.product_id || "").slice(0, 40), variacionId: "",
          fecha: creado.slice(0, 10), hora: creado.slice(11, 16), guia: String(o.tracking_code || "").slice(0, 60),
          estatus: String(o.status || "").slice(0, 80), tipoEnvio: String(o.rate_type || "").slice(0, 40),
          ciudad: String(o.city || "").slice(0, 80), transportadora: String(o.shipping_company || "").slice(0, 60), departamento: "",
          total: num(it.subtotal) || (n === 0 ? num(o.total) : 0), ganancia: null,
          proveedor: u ? Math.round((u.proveedor / Math.max(1, u.cantidad || 1)) * cant) : 0,
          flete: n === 0 ? (u?.flete || fleteTipico) : 0, comision: n === 0 ? (u?.comision || 0) : 0, costoDevolucion: 0,
          sku: u?.sku || "", categoria: u?.categoria || "",
          producto: String(it.product_name || "").slice(0, 200), variacion: "", cantidad: cant,
          estimado: true, importado: ahora
        });
      });
    }
    let agregados = 0;
    if (nuevas.length) {
      const r = await DropiLinea.bulkWrite(nuevas.map(l => ({ updateOne: { filter: { owner, pais: p, ordenId: l.ordenId, productoId: l.productoId, variacionId: "" }, update: { $setOnInsert: l }, upsert: true } })), { ordered: false });
      agregados = r.upsertedCount || 0;
    }
    await FinanzasConfig.findOneAndUpdate({ owner, pais: p }, { $set: { ultimaImportacion: ahora }, $setOnInsert: { owner, pais: p } }, { upsert: true });
    const pedidosNuevos = new Set(nuevas.map(l => l.ordenId)).size;
    return { desde, hasta, revisados: ids.length, actualizados, nuevos: pedidosNuevos, lineas: agregados, faltan, sinCosto };
  } finally { await c.close().catch(() => {}); }
}

const corriendo = new Set();
async function correr(con) {
  const clave = `${con.owner}:${con.pais}`;
  if (corriendo.has(clave)) throw Object.assign(new Error("Ya se está actualizando, espera un momento"), { status: 409 });
  corriendo.add(clave);
  try {
    const r = await sincronizar(con);
    const resultado = `${r.revisados} pedidos revisados · ${r.nuevos} nuevos · ${r.actualizados} con estado nuevo${r.faltan ? ` · faltan ${r.faltan} (dale otra vez)` : ""}`;
    await DropiConexion.updateOne({ _id: con._id }, { $set: { ultima: new Date(), resultado, error: "" } });
    return { ...r, resultado };
  } catch (e) {
    const error = e.status ? e.message : e.sesion ? "La sesión de Dropi se venció: dale «Iniciar sesión con Dropi» otra vez." : errorAmable(e);
    await DropiConexion.updateOne({ _id: con._id }, { $set: { error, ultima: new Date() } });
    throw Object.assign(new Error(error), { status: e.status || 502 });
  } finally { corriendo.delete(clave); }
}
const vista = (c) => (c && (c.acceso || c.refresco || !c.pendiente) ? { pais: c.pais, conectado: true, sesion: !!(c.acceso || c.refresco), final: c.url.replace(/\/+$/, "").slice(-4), host: (() => { try { return new URL(c.url).host; } catch { return ""; } })(), auto: c.auto, ultima: c.ultima || null, resultado: c.resultado || "", error: c.error || "" } : null);

export function registrarRutasDropi(app) {
  app.use("/api/dropi", (req, res, next) => (req.porClave ? res.status(403).json({ error: "Dropi solo se conecta desde CoDropX" }) : next()));

  app.get("/api/dropi", async (req, res) => {
    const lista = await DropiConexion.find({ owner: req.user.uid }).lean();
    res.json(Object.fromEntries(PAISES.map(p => [p, vista(lista.find(c => c.pais === p))])));
  });

  app.post("/api/dropi", async (req, res) => {
    const p = pais(req.body?.pais);
    const url = urlValida(req.body?.url);
    if (!url) return res.status(400).json({ error: "Pega la dirección completa del MCP de Dropi (empieza por https://)" });
    try { await probarConexion(url); }
    catch (e) { return res.status(400).json({ error: /no es el MCP/.test(e.message) ? e.message : errorAmable(e) }); }
    const c = await DropiConexion.findOneAndUpdate({ owner: req.user.uid, pais: p }, { $set: { url, error: "" }, $setOnInsert: { owner: req.user.uid, pais: p } }, { upsert: true, new: true }).lean();
    res.json(vista(c));
  });

  // 1) Te manda a la página de Dropi para que inicies sesión y le des permiso a CoDropX
  app.post("/api/dropi/:pais/iniciar", async (req, res) => {
    try {
      const p = pais(req.params.pais);
      const redirect = `${process.env.PUBLIC_URL || `https://${req.get("host")}`}`.replace(/\/+$/, "") + "/dropi/callback";
      const clientId = await clienteDropi(redirect);
      const verificador = b64url(crypto.randomBytes(32));
      const estado = b64url(crypto.randomBytes(24));
      const reto = b64url(crypto.createHash("sha256").update(verificador).digest());
      await DropiConexion.findOneAndUpdate({ owner: req.user.uid, pais: p },
        { $set: { pendiente: { estado, verificador, redirect, clientId, creado: new Date() } }, $setOnInsert: { owner: req.user.uid, pais: p, url: DROPI_MCP } }, { upsert: true });
      const u = new URL(`${DROPI_AUTH}/login/authorize`);
      Object.entries({ response_type: "code", client_id: clientId, redirect_uri: redirect, state: estado, code_challenge: reto, code_challenge_method: "S256", resource: DROPI_MCP }).forEach(([k, v]) => u.searchParams.set(k, v));
      res.json({ url: u.toString() });
    } catch (e) { console.error("Dropi iniciar:", e.message); res.status(502).json({ error: e.message || "No se pudo abrir Dropi" }); }
  });

  // 2) Dropi te devuelve aquí con el código: se cambia por la sesión y vuelves a Integraciones
  app.get("/dropi/callback", async (req, res) => {
    const volver = (r) => res.redirect(`/?dropi=${encodeURIComponent(r)}#integraciones`);
    try {
      const estado = String(req.query.state || "");
      if (req.query.error) return volver(`error:${String(req.query.error_description || req.query.error).slice(0, 120)}`);
      if (!estado || !req.query.code) return volver("error:Dropi no devolvió el permiso");
      const con = await DropiConexion.findOne({ "pendiente.estado": estado });
      if (!con || Date.now() - new Date(con.pendiente.creado).getTime() > 15 * 60e3) return volver("error:El permiso se venció, inténtalo otra vez");
      const { verificador, redirect, clientId } = con.pendiente;
      const j = await pedirToken({ grant_type: "authorization_code", code: String(req.query.code), redirect_uri: redirect, client_id: clientId, code_verifier: verificador });
      await DropiConexion.updateOne({ _id: con._id }, { $set: { ...guardarTokens(j), clientId, url: DROPI_MCP, pendiente: null, error: "" } });
      volver(`ok:${con.pais}`);
    } catch (e) { console.error("Dropi callback:", e.message); volver(`error:${e.message.slice(0, 120)}`); }
  });

  app.put("/api/dropi/:pais", async (req, res) => {
    const c = await DropiConexion.findOneAndUpdate({ owner: req.user.uid, pais: pais(req.params.pais) }, { $set: { auto: !!req.body?.auto } }, { new: true }).lean();
    if (!c) return res.status(404).json({ error: "Dropi no está conectado" });
    res.json(vista(c));
  });

  app.delete("/api/dropi/:pais", async (req, res) => {
    await DropiConexion.deleteOne({ owner: req.user.uid, pais: pais(req.params.pais) });
    res.json({ ok: true });
  });

  app.post("/api/dropi/:pais/probar", async (req, res) => {
    const c = await DropiConexion.findOne({ owner: req.user.uid, pais: pais(req.params.pais) }).lean();
    if (!c) return res.status(404).json({ error: "Dropi no está conectado" });
    try { res.json(await probarConexion(c.url, c)); }
    catch (e) { res.status(400).json({ error: /no es el MCP/.test(e.message) ? e.message : errorAmable(e) }); }
  });

  app.post("/api/dropi/:pais/actualizar", async (req, res) => {
    const c = await DropiConexion.findOne({ owner: req.user.uid, pais: pais(req.params.pais) }).lean();
    if (!c) return res.status(404).json({ error: "Conecta Dropi primero en Integraciones" });
    try { res.json(await correr(c)); }
    catch (e) { res.status(e.status || 500).json({ error: e.message }); }
  });

  // Cada mañana (6 a 7 a. m. hora Colombia) se actualizan solas las cuentas con "auto"
  let ultimoDia = "";
  setInterval(async () => {
    const h = new Date(Date.now() - 5 * 3600e3);
    if (h.getUTCHours() !== 6 || ultimoDia === hoy()) return;
    ultimoDia = hoy();
    const lista = await DropiConexion.find({ auto: true }).lean().catch(() => []);
    for (const c of lista) await correr(c).catch(e => console.error("Dropi automático:", e.message));
  }, 10 * 60 * 1000).unref?.();
}

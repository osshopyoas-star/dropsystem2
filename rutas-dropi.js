// =============================================
// 🔌 DROPI CONECTADO (por la dirección MCP de Dropi)
// Trae pedidos nuevos y actualiza el estado de los que ya están. Los costos (proveedor, flete,
// devolución, ganancia) NO los da Dropi por aquí: se estiman con los del último Excel del mismo
// producto y el Excel los reemplaza por los reales cuando lo subes.
// Nunca se guardan datos de clientes (nombre, teléfono, documento, dirección).
// =============================================
import mongoose from "mongoose";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { SSEClientTransport } from "@modelcontextprotocol/sdk/client/sse.js";
import { DropiLinea, FinanzasConfig } from "./rutas-finanzas.js";

const PAISES = ["CO", "EC"];
const pais = (p) => (PAISES.includes(p) ? p : "CO");
const conexionSchema = new mongoose.Schema({
  owner: { type: mongoose.Schema.Types.ObjectId, ref: "Usuario", index: true },
  pais: { type: String, enum: PAISES, default: "CO" },
  url: { type: String, required: true },        // trae la clave: nunca se devuelve completa
  auto: { type: Boolean, default: true },        // actualizar solo cada mañana
  ultima: Date, resultado: String, error: String,
  creado: { type: Date, default: Date.now }
});
conexionSchema.index({ owner: 1, pais: 1 }, { unique: true });
export const DropiConexion = mongoose.model("DropiConexion", conexionSchema);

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
const textoDe = (r) => (r?.content || []).filter(c => c.type === "text").map(c => c.text).join("\n");
function itemsDe(r, nombre = "items") {
  const s = r?.structuredContent;
  if (s && Array.isArray(s[nombre])) return s[nombre];
  const t = textoDe(r);
  try { const j = JSON.parse(t); if (Array.isArray(j?.[nombre])) return j[nombre]; } catch {}
  return leerTabla(t, nombre);
}

// ---------- Conexión ----------
export function urlValida(u) {
  try { const x = new URL(String(u || "").trim()); return x.protocol === "https:" ? x.toString() : null; } catch { return null; }
}
async function conectar(url) {
  const intentar = async (Transporte) => {
    const c = new Client({ name: "codropx", version: "1.0.0" });
    await c.connect(new Transporte(new URL(url)));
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

export async function probarConexion(url) {
  const c = await conectar(url);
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
export async function sincronizar(owner, p, url, { dias = DIAS } = {}) {
  const c = await conectar(url);
  try {
    const hasta = hoy(), desde = restar(hasta, Math.min(88, dias));
    // 1) Pedidos del periodo (de a 100)
    const pedidos = [];
    for (let start = 0; start < 5000; start += 100) {
      const r = await llamar(c, "list_orders", { from: desde, until: hasta, start, result_number: 100 });
      const items = itemsDe(r);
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
    const r = await sincronizar(con.owner, con.pais, con.url);
    const resultado = `${r.revisados} pedidos revisados · ${r.nuevos} nuevos · ${r.actualizados} con estado nuevo${r.faltan ? ` · faltan ${r.faltan} (dale otra vez)` : ""}`;
    await DropiConexion.updateOne({ _id: con._id }, { $set: { ultima: new Date(), resultado, error: "" } });
    return { ...r, resultado };
  } catch (e) {
    const error = e.status ? e.message : errorAmable(e);
    await DropiConexion.updateOne({ _id: con._id }, { $set: { error, ultima: new Date() } });
    throw Object.assign(new Error(error), { status: e.status || 502 });
  } finally { corriendo.delete(clave); }
}
const vista = (c) => (c ? { pais: c.pais, conectado: true, final: c.url.replace(/\/+$/, "").slice(-4), host: (() => { try { return new URL(c.url).host; } catch { return ""; } })(), auto: c.auto, ultima: c.ultima || null, resultado: c.resultado || "", error: c.error || "" } : null);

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
    try { res.json(await probarConexion(c.url)); }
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

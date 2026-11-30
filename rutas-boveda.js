// =============================================
// 🔐 BÓVEDA DE CONTRASEÑAS
// Todo se cifra EN EL NAVEGADOR con la clave maestra del usuario (AES-GCM, llave derivada con PBKDF2).
// El servidor solo guarda texto cifrado: ni CoDropX, ni Render, ni quien vea la base de datos puede leerlas.
// Si se olvida la clave maestra, no hay forma de recuperarlas.
// =============================================
import mongoose from "mongoose";
import { verifyPassword } from "./auth.js";

const configSchema = new mongoose.Schema({
  owner: { type: mongoose.Schema.Types.ObjectId, ref: "Usuario", unique: true, index: true },
  sal: { type: String, required: true },        // base64, para derivar la llave
  iteraciones: { type: Number, default: 310000 },
  prueba: { type: String, required: true },     // "iv.cifrado" de un texto conocido: sirve para saber si la clave maestra es la correcta
  creado: { type: Date, default: Date.now }
});
const itemSchema = new mongoose.Schema({
  owner: { type: mongoose.Schema.Types.ObjectId, ref: "Usuario", index: true },
  servicio: { type: String, required: true },   // "iv.cifrado" (también va cifrado)
  datos: { type: String, required: true },      // "iv.cifrado" de { usuario, clave, url, nota }
  creado: { type: Date, default: Date.now },
  actualizado: { type: Date, default: Date.now }
});
const BovedaConfig = mongoose.model("BovedaConfig", configSchema);
const BovedaItem = mongoose.model("BovedaItem", itemSchema);

const CIFRADO = /^[A-Za-z0-9+/=]{16,40}\.[A-Za-z0-9+/=]{20,20000}$/;
const valido = (v) => typeof v === "string" && CIFRADO.test(v);

export function registrarRutasBoveda(app) {
  // La bóveda solo se usa desde CoDropX con la sesión normal (nunca con la clave del conector de Claude)
  app.use("/api/boveda", (req, res, next) => (req.porClave ? res.status(403).json({ error: "La bóveda solo se abre desde CoDropX" }) : next()));

  app.get("/api/boveda", async (req, res) => {
    try {
      const [c, items] = await Promise.all([
        BovedaConfig.findOne({ owner: req.user.uid }).lean(),
        BovedaItem.find({ owner: req.user.uid }).sort({ actualizado: -1 }).lean()
      ]);
      res.json({ config: c ? { sal: c.sal, iteraciones: c.iteraciones, prueba: c.prueba } : null, items: items.map(i => ({ _id: String(i._id), servicio: i.servicio, datos: i.datos, actualizado: i.actualizado })) });
    } catch (e) { console.error("Bóveda:", e); res.status(500).json({ error: "No se pudo abrir la bóveda" }); }
  });

  app.post("/api/boveda/config", async (req, res) => {
    try {
      const { sal, prueba, iteraciones } = req.body || {};
      if (!/^[A-Za-z0-9+/=]{16,64}$/.test(String(sal || "")) || !valido(prueba)) return res.status(400).json({ error: "Datos no válidos" });
      if (await BovedaConfig.exists({ owner: req.user.uid })) return res.status(409).json({ error: "Ya tienes una clave maestra" });
      await BovedaConfig.create({ owner: req.user.uid, sal, prueba, iteraciones: Math.min(2000000, Math.max(100000, Number(iteraciones) || 310000)) });
      res.json({ ok: true });
    } catch (e) { console.error("Bóveda config:", e); res.status(500).json({ error: "No se pudo crear la bóveda" }); }
  });

  app.post("/api/boveda", async (req, res) => {
    try {
      const { servicio, datos } = req.body || {};
      if (!valido(servicio) || !valido(datos)) return res.status(400).json({ error: "Datos no válidos" });
      if (await BovedaItem.countDocuments({ owner: req.user.uid }) >= 500) return res.status(400).json({ error: "Máximo 500 contraseñas" });
      const i = await BovedaItem.create({ owner: req.user.uid, servicio, datos });
      res.json({ _id: String(i._id), servicio, datos, actualizado: i.actualizado });
    } catch (e) { console.error("Bóveda guardar:", e); res.status(500).json({ error: "No se pudo guardar" }); }
  });

  app.put("/api/boveda/:id", async (req, res) => {
    try {
      if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: "ID inválido" });
      const { servicio, datos } = req.body || {};
      if (!valido(servicio) || !valido(datos)) return res.status(400).json({ error: "Datos no válidos" });
      const i = await BovedaItem.findOneAndUpdate({ _id: req.params.id, owner: req.user.uid }, { $set: { servicio, datos, actualizado: new Date() } }, { new: true }).lean();
      if (!i) return res.status(404).json({ error: "No existe" });
      res.json({ _id: String(i._id), servicio, datos, actualizado: i.actualizado });
    } catch (e) { console.error("Bóveda editar:", e); res.status(500).json({ error: "No se pudo guardar" }); }
  });

  // Empezar de nuevo (si olvidaste la clave maestra): borra la clave y TODAS las contraseñas. Pide la contraseña de CoDropX
  app.post("/api/boveda/reiniciar", async (req, res) => {
    try {
      const u = await mongoose.model("Usuario").findById(req.user.uid).select("passwordHash").lean();
      if (!u || !verifyPassword(String(req.body?.password || ""), u.passwordHash)) return res.status(403).json({ error: "La contraseña de CoDropX no es correcta" });
      await Promise.all([BovedaItem.deleteMany({ owner: req.user.uid }), BovedaConfig.deleteOne({ owner: req.user.uid })]);
      res.json({ ok: true });
    } catch (e) { console.error("Bóveda reiniciar:", e); res.status(500).json({ error: "No se pudo reiniciar" }); }
  });

  app.delete("/api/boveda/:id", async (req, res) => {
    try {
      if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: "ID inválido" });
      await BovedaItem.deleteOne({ _id: req.params.id, owner: req.user.uid });
      res.json({ ok: true });
    } catch { res.status(500).json({ error: "No se pudo borrar" }); }
  });
}

// Reseñas públicas de la tienda.
// GET    /api/reviews            -> público: lista de reseñas
// POST   /api/reviews            -> público: crea o actualiza la reseña de este dispositivo
// DELETE /api/reviews?device=    -> privado (clave): borra una reseña (moderación desde el panel)
import { getStore } from "@netlify/blobs";

const PRODUCTOS = ["", "p9n", "p9a", "p9m", "p12n", "p12a", "p12m", "yg1", "ygs", "yg05"];
const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
const txt = (v, max) => String(v ?? "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, max);

function esAdmin(req) {
  const key = Netlify.env.get("ADMIN_KEY") || "";
  const got = req.headers.get("x-admin-key") || "";
  if (key.length < 8 || got.length !== key.length) return false;
  let diff = 0;
  for (let i = 0; i < key.length; i++) diff |= key.charCodeAt(i) ^ got.charCodeAt(i);
  return diff === 0;
}

export default async (req) => {
  const store = getStore({ name: "resenas", consistency: "strong" });

  if (req.method === "GET") {
    const { blobs } = await store.list();
    const list = (await Promise.all(blobs.map((b) => store.get(b.key, { type: "json" })))).filter(Boolean);
    list.sort((a, b) => b.at - a.at);
    // "mine" solo marca la reseña del dispositivo que pregunta; el id del dispositivo solo lo ve el panel con clave
    const me = txt(new URL(req.url).searchParams.get("device"), 40);
    const admin = esAdmin(req);
    return json(list.map((r) => ({ name: r.name, text: r.text, product: r.product, stars: r.stars, at: r.at, mine: !!me && r.device === me, ...(admin ? { device: r.device } : {}) })));
  }

  if (req.method === "POST") {
    let b;
    try { b = await req.json(); } catch { return json({ error: "Reseña inválida" }, 400); }
    const device = txt(b.device, 40);
    if (!/^d[a-z0-9]{6,39}$/.test(device)) return json({ error: "No se pudo identificar el dispositivo" }, 400);
    const stars = Math.floor(Number(b.stars));
    if (!(stars >= 1 && stars <= 5)) return json({ error: "Elige de 1 a 5 estrellas." }, 400);
    const name = txt(b.name, 40), text = txt(b.text, 400);
    if (!name || !text) return json({ error: "Escribe tu nombre y un comentario." }, 400);
    const product = PRODUCTOS.includes(b.product) ? b.product : "";
    await store.setJSON(device, { device, name, text, product, stars, at: Date.now() });
    return json({ ok: true }, 201);
  }

  if (req.method === "DELETE") {
    if (!esAdmin(req)) return json({ error: "Clave incorrecta" }, 401);
    const device = txt(new URL(req.url).searchParams.get("device"), 40);
    if (!device) return json({ error: "Falta la reseña" }, 400);
    await store.delete(device);
    return json({ ok: true });
  }

  return json({ error: "Método no permitido" }, 405);
};

export const config = { path: "/api/reviews" };

// Pedidos de la tienda: se guardan solos cuando el cliente envía el pedido por WhatsApp.
// POST /api/orders           -> público: crea un pedido (precios calculados aquí, no en el navegador)
// GET  /api/orders           -> privado (clave): lista de pedidos
// PATCH /api/orders          -> privado (clave): cambia el estado { code, status }
// DELETE /api/orders?code=   -> privado (clave): borra un pedido
import { getStore } from "@netlify/blobs";

const CATALOGO = {
  p9n: { name: "Parfait 9 oz natural", price: 8000 },
  p9a: { name: "Parfait 9 oz de arequipe", price: 8500 },
  p9m: { name: "Parfait 9 oz de mermelada", price: 8500 },
  p12n: { name: "Parfait 12 oz natural", price: 12000 },
  p12a: { name: "Parfait 12 oz de arequipe", price: 12500 },
  p12m: { name: "Parfait 12 oz de mermelada", price: 12500 },
  yg1: { name: "Yogurt griego 1 litro", price: 18000 },
  ygs: { name: "Yogurt griego salado 250 g", price: 5000 },
  yg05: { name: "Yogurt griego ½ litro", price: 9000 },
};
const ESTADOS = ["pendiente", "pagado", "preparando", "entregado", "cancelado"];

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

// Horario (hora de Colombia): martes a viernes 7:00 a.m. a 8:00 p.m.; sábado y domingo 10:00 a.m. a 6:00 p.m.; lunes cerrado.
const HORARIO = { Tue: [7, 20], Wed: [7, 20], Thu: [7, 20], Fri: [7, 20], Sat: [10, 18], Sun: [10, 18] };
function abierto() {
  const p = new Intl.DateTimeFormat("en-US", { timeZone: "America/Bogota", weekday: "short", hour: "numeric", hour12: false }).formatToParts(new Date());
  const r = HORARIO[p.find((x) => x.type === "weekday").value], hora = Number(p.find((x) => x.type === "hour").value) % 24;
  return !!r && hora >= r[0] && hora < r[1];
}

export default async (req) => {
  const store = getStore({ name: "pedidos", consistency: "strong" });

  if (req.method === "POST") {
    if (!abierto()) return json({ error: "Estamos cerrados. Martes a viernes de 7:00 a.m. a 8:00 p.m.; sábado y domingo de 10:00 a.m. a 6:00 p.m.; lunes cerrado." }, 403);
    let b;
    try { b = await req.json(); } catch { return json({ error: "Pedido inválido" }, 400); }
    const code = txt(b.code, 12).toUpperCase();
    if (!/^MRK-[A-Z0-9]{3,8}$/.test(code)) return json({ error: "Código inválido" }, 400);
    const items = [];
    for (const it of Array.isArray(b.items) ? b.items.slice(0, 20) : []) {
      const p = CATALOGO[it?.id];
      const qty = Math.min(50, Math.max(0, Math.floor(Number(it?.qty) || 0)));
      if (p && qty > 0) items.push({ id: it.id, name: p.name, qty, subtotal: p.price * qty });
    }
    if (!items.length) return json({ error: "El pedido no tiene productos" }, 400);
    const name = txt(b.name, 60), phone = txt(b.phone, 20);
    if (!name || !phone) return json({ error: "Faltan datos del cliente" }, 400);
    const delivery = b.delivery === "Recoger" ? "Recoger" : "Domicilio";
    const town = txt(b.town, 90);
    const fuera = delivery === "Domicilio" && town !== "Sahagún";
    const unidades = items.reduce((s, i) => s + i.qty, 0);
    if (fuera && unidades < 5) return json({ error: "Fuera de Sahagún el pedido mínimo es de 5 productos" }, 400);
    const order = {
      code, items, total: items.reduce((s, i) => s + i.subtotal, 0),
      name, phone, payer: txt(b.payer, 20), holder: txt(b.holder, 60),
      delivery, town, envioCliente: fuera, address: txt(b.address, 120), note: txt(b.note, 300),
      status: "pendiente", at: Date.now(), updated: Date.now(),
    };
    const { modified } = await store.setJSON(code, order, { onlyIfNew: true });
    if (!modified) return json({ error: "Ese pedido ya existe" }, 409);
    return json({ ok: true, code, total: order.total }, 201);
  }

  if (!esAdmin(req)) return json({ error: "Clave incorrecta" }, 401);

  if (req.method === "GET") {
    const { blobs } = await store.list();
    const orders = (await Promise.all(blobs.map((b) => store.get(b.key, { type: "json" })))).filter(Boolean);
    orders.sort((a, b) => b.at - a.at);
    return json(orders);
  }

  if (req.method === "PATCH") {
    let b;
    try { b = await req.json(); } catch { return json({ error: "Datos inválidos" }, 400); }
    const code = txt(b.code, 12).toUpperCase();
    if (!ESTADOS.includes(b.status)) return json({ error: "Estado inválido" }, 400);
    const cur = await store.get(code, { type: "json" });
    if (!cur) return json({ error: "No existe ese pedido" }, 404);
    await store.setJSON(code, { ...cur, status: b.status, updated: Date.now() });
    return json({ ok: true });
  }

  if (req.method === "DELETE") {
    const code = txt(new URL(req.url).searchParams.get("code"), 12).toUpperCase();
    if (!code) return json({ error: "Falta el código" }, 400);
    await store.delete(code);
    return json({ ok: true });
  }

  return json({ error: "Método no permitido" }, 405);
};

export const config = { path: "/api/orders" };

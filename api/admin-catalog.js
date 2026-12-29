const { resolveDb, setCors } = require("./_lib/firebaseAdmin");
const { requireAdmin } = require("./_lib/auth");
const { closeOrderInTx } = require("./_lib/stock");

const ALLOWED_COLS = new Set(["categories", "shops", "products", "orders", "coupons", "shopRequests", "tickets", "settings", "users"]);

module.exports = async (req, res) => {
  if (setCors(req, res)) return;
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });

  try {
    await requireAdmin(req);
    const db = await resolveDb();
    const { action, col, id, data, starter } = req.body || {};

    if (action === "fetch_all") {
      const cols = ["categories", "shops", "products", "shopRequests", "orders", "coupons", "tickets"];
      const snaps = await Promise.all(cols.map((c) => db.collection(c).get()));
      const result = {};
      cols.forEach((c, idx) => {
        result[c] = snaps[idx].docs.map((d) => (c === "coupons" ? { code: d.id, ...d.data() } : { id: d.id, ...d.data() }));
      });
      return res.status(200).json({ ok: true, data: result });
    }

    if (action === "publish_starter" && starter) {
      const batch = db.batch();
      (starter.categories || []).forEach((c) => batch.set(db.collection("categories").doc(String(c.id)), c, { merge: true }));
      (starter.shops || []).forEach((s) => batch.set(db.collection("shops").doc(String(s.id)), s, { merge: true }));
      (starter.products || []).forEach((p) => batch.set(db.collection("products").doc(String(p.id)), p, { merge: true }));
      (starter.coupons || []).forEach((c) => batch.set(db.collection("coupons").doc(String(c.code)), c, { merge: true }));
      await batch.commit();
      return res.status(200).json({ ok: true });
    }

    if (action === "save_doc") {
      if (!ALLOWED_COLS.has(col) || !id) return res.status(400).json({ error: "Invalid collection or id" });
      const ref = db.collection(col).doc(String(id));
      if (col === "orders" && ["Delivered", "Cancelled"].includes(data?.status)) {
        await closeOrderInTx(db, ref, data);
      } else {
        await ref.set(data || {}, { merge: true });
      }
      return res.status(200).json({ ok: true });
    }

    if (action === "delete_doc") {
      if (!ALLOWED_COLS.has(col) || !id) return res.status(400).json({ error: "Invalid collection or id" });
      await db.collection(col).doc(String(id)).delete();
      return res.status(200).json({ ok: true });
    }

    return res.status(400).json({ error: "Unknown action" });
  } catch (err) {
    const code = err.message === "UNAUTHORIZED" ? 401 : err.message === "FORBIDDEN" ? 403 : 500;
    return res.status(code).json({ error: err.message });
  }
};

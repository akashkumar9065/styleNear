const crypto = require("crypto");
const { db, setCors } = require("./_lib/firebaseAdmin");

const ALLOWED_COLS = new Set(["categories", "shops", "products", "orders", "coupons", "shopRequests", "tickets"]);

function verifyAdminSession(req) {
  const auth = req.headers.authorization || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  if (!token || !token.includes(".")) return false;
  const [expStr, sigHex] = token.split(".");
  const expiresAt = Number(expStr);
  if (!Number.isFinite(expiresAt) || Date.now() > expiresAt) return false;
  const secret = process.env.GMAIL_APP_PASSWORD || process.env.CASHFREE_SECRET_KEY || "stylenear_odp_secret";
  const expected = Buffer.from(crypto.createHmac("sha256", secret).update(`admin_session:${expiresAt}`).digest("hex"), "hex");
  const actual = Buffer.from(sigHex, "hex");
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

module.exports = async (req, res) => {
  if (setCors(req, res)) return;
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });

  try {
    if (!verifyAdminSession(req)) {
      return res.status(401).json({ error: "Admin ODP session expired or invalid" });
    }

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
      await db.collection(col).doc(String(id)).set(data || {}, { merge: true });
      return res.status(200).json({ ok: true });
    }

    if (action === "delete_doc") {
      if (!ALLOWED_COLS.has(col) || !id) return res.status(400).json({ error: "Invalid collection or id" });
      await db.collection(col).doc(String(id)).delete();
      return res.status(200).json({ ok: true });
    }

    return res.status(400).json({ error: "Unknown action" });
  } catch (err) {
    if (String(err.message || "").includes("NOT_FOUND")) {
      return res.status(500).json({ error: "Firestore (default) database not created yet in Firebase Console" });
    }
    return res.status(500).json({ error: err.message });
  }
};

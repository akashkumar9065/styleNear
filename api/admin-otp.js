const crypto = require("crypto");
const { db, setCors, sendEmail } = require("./_lib/firebaseAdmin");

const ADMIN_GMAIL = "akashkumar906552@gmail.com";
const ODP_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours (One-Day Password)

function hashCode(code) {
  const secret = process.env.CASHFREE_SECRET_KEY || process.env.GMAIL_APP_PASSWORD || "stylenear_odp";
  return crypto.createHmac("sha256", secret).update(String(code)).digest("hex");
}

module.exports = async (req, res) => {
  if (setCors(req, res)) return;
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });

  try {
    const { action, code = "" } = req.body || {};
    const docRef = db.collection("adminOtp").doc("current");

    if (action === "send") {
      const odp = String(Math.floor(100000 + Math.random() * 900000));
      const expiresAt = Date.now() + ODP_TTL_MS;
      await docRef.set({
        hash: hashCode(odp),
        expiresAt,
        createdAt: new Date().toISOString()
      });

      await sendEmail({
        to: ADMIN_GMAIL,
        subject: `StyleNear Admin One-Day Password (ODP): ${odp}`,
        html: `<div style="font-family:sans-serif;padding:20px;border:1px solid #e3d6fb;border-radius:12px">
                 <h2 style="color:#5a17d6">StyleNear Admin Login</h2>
                 <p>Your <b>One-Day Password (ODP)</b> valid for <b>24 hours</b> is:</p>
                 <div style="font-size:28px;font-weight:800;letter-spacing:6px;color:#1d0b52;margin:14px 0">${odp}</div>
                 <p style="color:#666;font-size:13px">Do not share this code with anyone.</p>
               </div>`
      });

      return res.status(200).json({ ok: true, message: "One-Day Password sent to Admin Gmail" });
    }

    if (action === "verify") {
      const clean = String(code).trim();
      if (!/^\d{6}$/.test(clean)) return res.status(400).json({ error: "Enter valid 6-digit ODP" });

      const snap = await docRef.get();
      if (!snap.exists) return res.status(400).json({ error: "No active ODP — please send a new one" });

      const data = snap.data();
      if (Date.now() > Number(data.expiresAt || 0)) {
        return res.status(400).json({ error: "ODP expired — please request a new one" });
      }

      const expected = Buffer.from(data.hash, "hex");
      const actual = Buffer.from(hashCode(clean), "hex");
      if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) {
        return res.status(401).json({ error: "Incorrect ODP code" });
      }

      return res.status(200).json({ ok: true, expiresAt: data.expiresAt });
    }

    return res.status(400).json({ error: "Invalid action" });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

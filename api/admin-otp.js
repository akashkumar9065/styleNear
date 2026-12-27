const crypto = require("crypto");
const { db, setCors, sendEmail } = require("./_lib/firebaseAdmin");

const ADMIN_GMAIL = "akashkumar906552@gmail.com";
const ODP_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

function signOtp(code, expiresAt) {
  const secret = process.env.GMAIL_APP_PASSWORD || process.env.CASHFREE_SECRET_KEY || "stylenear_odp_secret";
  return crypto.createHmac("sha256", secret).update(`${code}:${expiresAt}`).digest("hex");
}

function signSession(expiresAt) {
  const secret = process.env.GMAIL_APP_PASSWORD || process.env.CASHFREE_SECRET_KEY || "stylenear_odp_secret";
  return crypto.createHmac("sha256", secret).update(`admin_session:${expiresAt}`).digest("hex");
}

function verifySessionToken(token = "") {
  if (!token || !token.includes(".")) return false;
  const [expStr, sigHex] = token.split(".");
  const expiresAt = Number(expStr);
  if (!Number.isFinite(expiresAt) || Date.now() > expiresAt) return false;
  const expected = Buffer.from(signSession(expiresAt), "hex");
  const actual = Buffer.from(sigHex, "hex");
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

module.exports = async (req, res) => {
  if (setCors(req, res)) return;
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });

  try {
    const { action, code = "", odpToken = "" } = req.body || {};
    const docRef = db.collection("adminOtp").doc("current");

    if (action === "send") {
      const odp = String(Math.floor(100000 + Math.random() * 900000));
      const expiresAt = Date.now() + ODP_TTL_MS;
      const sig = signOtp(odp, expiresAt);
      const token = `${expiresAt}.${sig}`;

      // Send email first so user gets immediate feedback if Gmail credentials have an issue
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

      // Also persist in Firestore if (default) database is active (ignore NOT_FOUND if not created yet)
      try {
        await docRef.set({ hash: sig, expiresAt, createdAt: new Date().toISOString() });
      } catch {}

      return res.status(200).json({ ok: true, odpToken: token, message: "One-Day Password sent to Admin Gmail" });
    }

    if (action === "verify") {
      const clean = String(code).trim();
      if (!/^\d{6}$/.test(clean)) return res.status(400).json({ error: "Enter valid 6-digit ODP" });

      // 1. Verify via signed odpToken if provided
      if (odpToken && odpToken.includes(".")) {
        const [expStr, sigHex] = odpToken.split(".");
        const expiresAt = Number(expStr);
        if (Date.now() > expiresAt) return res.status(400).json({ error: "ODP expired — request a new one" });
        const expected = Buffer.from(signOtp(clean, expiresAt), "hex");
        const actual = Buffer.from(sigHex, "hex");
        if (expected.length === actual.length && crypto.timingSafeEqual(expected, actual)) {
          return res.status(200).json({ ok: true, expiresAt, adminSessionToken: `${expiresAt}.${signSession(expiresAt)}` });
        }
        return res.status(401).json({ error: "Incorrect ODP code" });
      }

      // 2. Fallback: verify from Firestore
      const snap = await docRef.get();
      if (!snap.exists) return res.status(400).json({ error: "No active ODP — please click Send ODP first" });
      const data = snap.data();
      if (Date.now() > Number(data.expiresAt || 0)) return res.status(400).json({ error: "ODP expired — request a new one" });
      const expected = Buffer.from(data.hash, "hex");
      const actual = Buffer.from(signOtp(clean, data.expiresAt), "hex");
      if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) {
        return res.status(401).json({ error: "Incorrect ODP code" });
      }
      return res.status(200).json({ ok: true, expiresAt: data.expiresAt, adminSessionToken: `${data.expiresAt}.${signSession(data.expiresAt)}` });
    }

    return res.status(400).json({ error: "Invalid action" });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

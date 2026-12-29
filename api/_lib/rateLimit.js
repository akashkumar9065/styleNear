// Lightweight Firestore-backed rate limiter (fails open on transient DB errors)
async function checkRateLimit(db, key, maxHits, windowMs) {
  try {
    const safeKey = String(key).replace(/[^a-zA-Z0-9_.-]/g, "_").slice(0, 120);
    const ref = db.collection("rateLimits").doc(safeKey);
    const now = Date.now();
    const blocked = await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const data = snap.exists ? snap.data() : null;
      if (!data || now > Number(data.resetAt || 0)) {
        tx.set(ref, { count: 1, resetAt: now + windowMs });
        return false;
      }
      const next = Number(data.count || 0) + 1;
      if (next > maxHits) return true;
      tx.update(ref, { count: next });
      return false;
    });
    return !blocked;
  } catch {
    return true;
  }
}

function getClientIp(req) {
  const fwd = req.headers["x-forwarded-for"];
  if (typeof fwd === "string" && fwd.trim()) return fwd.split(",")[0].trim();
  return req.socket?.remoteAddress || "unknown";
}

module.exports = { checkRateLimit, getClientIp };

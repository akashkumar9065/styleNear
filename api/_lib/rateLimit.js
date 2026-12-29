// Firestore-backed rate limiter with in-memory fallback (never fails open)
const memBuckets = new Map();

function checkMemoryLimit(key, maxHits, windowMs) {
  const now = Date.now();
  const entry = memBuckets.get(key);
  if (!entry || now > entry.resetAt) {
    memBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  entry.count += 1;
  return entry.count <= maxHits;
}

async function checkRateLimit(db, key, maxHits, windowMs) {
  const safeKey = String(key).replace(/[^a-zA-Z0-9_.-]/g, "_").slice(0, 120);
  try {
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
    return checkMemoryLimit(safeKey, maxHits, windowMs);
  }
}

function getClientIp(req) {
  const realIp = req.headers["x-real-ip"];
  if (typeof realIp === "string" && realIp.trim()) return realIp.trim();
  const fwd = req.headers["x-forwarded-for"];
  if (typeof fwd === "string" && fwd.trim()) {
    const parts = fwd.split(",").map((s) => s.trim()).filter(Boolean);
    if (parts.length) return parts[parts.length - 1];
  }
  return req.socket?.remoteAddress || "unknown";
}

module.exports = { checkRateLimit, getClientIp };

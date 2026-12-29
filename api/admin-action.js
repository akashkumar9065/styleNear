const { admin, resolveDb, setCors, sendEmail, escapeHtml } = require("./_lib/firebaseAdmin");
const { requireAdmin } = require("./_lib/auth");
const { closeOrderInTx } = require("./_lib/stock");

module.exports = async (req, res) => {
  if (setCors(req, res)) return;
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });

  try {
    await requireAdmin(req);
    const db = await resolveDb();
    const { action, targetId, payload = {} } = req.body || {};

    if (!targetId || typeof targetId !== "string") {
      return res.status(400).json({ error: "Invalid targetId" });
    }

    if (action === "approve_shop") {
      const reqRef = db.collection("shopRequests").doc(targetId);
      let approvedShop = null;
      let reqData = null;

      await db.runTransaction(async (tx) => {
        const reqSnap = await tx.get(reqRef);
        if (!reqSnap.exists) throw new Error("NOT_FOUND");
        const r = reqSnap.data();
        if (r.status !== "pending") throw new Error("ALREADY_PROCESSED");
        reqData = r;

        const shopName = String(r.shopName || "StyleNear Shop");
        const newShop = {
          name: shopName,
          owner: r.owner || "Partner",
          ownerUid: r.ownerUid || "",
          mono: shopName.slice(0, 2).toUpperCase(),
          color: r.type === "off" ? "orange" : "purple",
          type: r.type === "off" ? "off" : "on",
          rating: 4.5,
          reviews: "New",
          dist: r.type === "off" ? 1.5 : 0,
          delivery: r.type === "off" ? (r.area || "1.5 km away") : "Fast Delivery (2–5 days)",
          img: "images/pages/s1.jpg",
          cats: ["Men", "Women"],
          fullCats: Array.isArray(r.cats) && r.cats.length ? r.cats : ["Men's Fashion", "Women's Fashion"],
          area: r.area || "",
          gst: r.gst || "",
          active: true,
          sales: 0,
          orders: 0,
          createdAt: new Date().toISOString()
        };
        const shopRef = db.collection("shops").doc(`shop_${targetId}`);
        tx.set(shopRef, newShop);
        tx.update(reqRef, { status: "approved" });
        approvedShop = { id: shopRef.id, ...newShop };
      });

      if (reqData.ownerUid && reqData.ownerUid !== "guest") {
        await admin.auth().setCustomUserClaims(reqData.ownerUid, { role: "shop_owner" });
      }
      if (reqData.email) {
        await sendEmail({
          to: reqData.email,
          subject: "Your StyleNear Shop is Approved!",
          html: `<h2>Congratulations ${escapeHtml(reqData.owner || "Partner")}!</h2><p>Your shop <b>${escapeHtml(approvedShop.name)}</b> is now live on StyleNear.</p>`
        }).catch(() => {});
      }
      return res.status(200).json({ ok: true, shop: approvedShop });
    }

    if (action === "toggle_shop") {
      await db.collection("shops").doc(targetId).update({ active: Boolean(payload.active) });
      return res.status(200).json({ ok: true });
    }

    if (action === "moderate_cloth") {
      await db.collection("products").doc(targetId).update({ status: payload.status });
      return res.status(200).json({ ok: true });
    }

    if (action === "update_order") {
      const ref = db.collection("orders").doc(targetId);
      const patch = { status: payload.status, rider: payload.rider || "Unassigned" };
      if (["Delivered", "Cancelled"].includes(payload.status)) {
        await closeOrderInTx(db, ref, patch);
      } else {
        await ref.update(patch);
      }
      return res.status(200).json({ ok: true });
    }

    return res.status(400).json({ error: "Unknown admin action" });
  } catch (err) {
    if (err.message === "NOT_FOUND") return res.status(404).json({ error: "Request not found" });
    if (err.message === "ALREADY_PROCESSED") return res.status(409).json({ error: "Shop request already processed" });
    const code = err.message === "UNAUTHORIZED" ? 401 : err.message === "FORBIDDEN" ? 403 : 500;
    return res.status(code).json({ error: code === 500 ? "Admin action failed" : err.message });
  }
};

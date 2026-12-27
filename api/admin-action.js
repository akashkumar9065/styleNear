const { admin, db, setCors, verifyUser, sendEmail, escapeHtml } = require("./_lib/firebaseAdmin");

module.exports = async (req, res) => {
  if (setCors(req, res)) return;
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });

  try {
    const decoded = await verifyUser(req);
    const isSuperAdmin = decoded.role === "admin" || decoded.email === "akashkumar906552@gmail.com";
    if (!isSuperAdmin) {
      return res.status(403).json({ error: "Admin privileges required" });
    }

    const { action, targetId, payload = {} } = req.body || {};

    if (action === "approve_shop") {
      const reqRef = db.collection("shopRequests").doc(targetId);
      const reqSnap = await reqRef.get();
      if (!reqSnap.exists) return res.status(404).json({ error: "Request not found" });
      const r = reqSnap.data();

      await db.collection("shops").add({
        name: r.shopName,
        owner: r.owner,
        ownerUid: r.ownerUid,
        type: r.type,
        area: r.area,
        gst: r.gst,
        active: true,
        createdAt: new Date().toISOString()
      });
      await reqRef.update({ status: "approved" });
      if (r.ownerUid) {
        await admin.auth().setCustomUserClaims(r.ownerUid, { role: "shop_owner" });
      }
      if (r.email) {
        await sendEmail({
          to: r.email,
          subject: "Your StyleNear Shop is Approved!",
          html: `<h2>Congratulations ${escapeHtml(r.owner)}!</h2><p>Your shop <b>${escapeHtml(r.shopName)}</b> is now live on StyleNear.</p>`
        });
      }
      return res.status(200).json({ ok: true });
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
      await db.collection("orders").doc(targetId).update({
        status: payload.status,
        rider: payload.rider || "Unassigned"
      });
      return res.status(200).json({ ok: true });
    }

    return res.status(400).json({ error: "Unknown admin action" });
  } catch (err) {
    const code = err.message === "UNAUTHORIZED" ? 401 : 500;
    return res.status(code).json({ error: err.message });
  }
};

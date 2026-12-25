const crypto = require("crypto");
const { db, sendEmail, escapeHtml } = require("./_lib/firebaseAdmin");

module.exports = async (req, res) => {
  if (req.method !== "POST") return res.status(405).end();

  try {
    const signature = req.headers["x-webhook-signature"];
    const timestamp = req.headers["x-webhook-timestamp"];
    const rawBody = typeof req.body === "string" ? req.body : JSON.stringify(req.body);

    if (!signature || !timestamp || !process.env.CASHFREE_SECRET_KEY) {
      return res.status(401).json({ error: "Missing signature" });
    }

    // 1. Verify HMAC-SHA256 Cashfree Webhook Signature
    const expected = crypto
      .createHmac("sha256", process.env.CASHFREE_SECRET_KEY)
      .update(timestamp + rawBody)
      .digest("base64");

    const sigBuf = Buffer.from(signature);
    const expBuf = Buffer.from(expected);
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return res.status(401).json({ error: "Invalid webhook signature" });
    }

    const payload = typeof req.body === "string" ? JSON.parse(req.body) : req.body;
    const orderId = payload?.data?.order?.order_id;
    const paymentStatus = payload?.data?.payment?.payment_status;
    if (!orderId || paymentStatus !== "SUCCESS") {
      return res.status(200).json({ received: true });
    }

    const orderRef = db.collection("orders").doc(orderId);

    // 2. Idempotent Transaction: mark PAID and deduct stock atomically
    let orderData = null;
    await db.runTransaction(async (tx) => {
      const snap = await tx.get(orderRef);
      if (!snap.exists) return;
      const data = snap.data();
      if (data.paymentStatus === "PAID") return; // Idempotency guard

      for (const item of data.items || []) {
        const pRef = db.collection("products").doc(String(item.productId));
        const pSnap = await tx.get(pRef);
        if (pSnap.exists) {
          const nextStock = Math.max(0, (pSnap.data().stock || 0) - item.qty);
          tx.update(pRef, { stock: nextStock });
        }
      }

      tx.update(orderRef, {
        paymentStatus: "PAID",
        status: "Preparing",
        paidAt: new Date().toISOString()
      });
      orderData = data;
    });

    // 3. Free Gmail App Password Email Confirmation
    if (orderData?.email) {
      await sendEmail({
        to: orderData.email,
        subject: `StyleNear Order Confirmed (${escapeHtml(orderId)})`,
        html: `<h2>Thank you for shopping with StyleNear!</h2>
               <p>Your order <b>${escapeHtml(orderId)}</b> of <b>₹${Number(orderData.amount)}</b> is confirmed.</p>
               <p>Track your delivery anytime at StyleNear.</p>`
      });
    }

    return res.status(200).json({ ok: true });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

const crypto = require("crypto");
const { resolveDb, sendEmail, escapeHtml } = require("./_lib/firebaseAdmin");
const { deductStockInTx } = require("./_lib/stock");

async function readRawBody(req) {
  if (typeof req.rawBody === "string" || Buffer.isBuffer(req.rawBody)) return req.rawBody.toString("utf8");
  if (typeof req.body === "string") return req.body;
  if (Buffer.isBuffer(req.body)) return req.body.toString("utf8");
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).end();

  try {
    const signature = req.headers["x-webhook-signature"];
    const timestamp = req.headers["x-webhook-timestamp"];
    const rawBody = await readRawBody(req);

    if (!signature || !timestamp || !process.env.CASHFREE_SECRET_KEY) {
      return res.status(401).json({ error: "Missing signature" });
    }

    // 1. Verify Cashfree HMAC-SHA256 signature
    const expected = crypto
      .createHmac("sha256", process.env.CASHFREE_SECRET_KEY)
      .update(timestamp + rawBody)
      .digest("base64");

    const sigBuf = Buffer.from(signature);
    const expBuf = Buffer.from(expected);
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return res.status(401).json({ error: "Invalid webhook signature" });
    }

    const payload = typeof req.body === "object" && req.body !== null ? req.body : JSON.parse(rawBody);
    const orderId = payload?.data?.order?.order_id;
    const paidAmount = Number(payload?.data?.order?.order_amount || 0);
    const paymentStatus = payload?.data?.payment?.payment_status;

    if (!orderId) return res.status(200).json({ received: true });

    const db = await resolveDb();
    const orderRef = db.collection("orders").doc(orderId);

    if (paymentStatus !== "SUCCESS") {
      if (paymentStatus === "FAILED" || paymentStatus === "USER_DROPPED") {
        const snap = await orderRef.get();
        if (snap.exists && snap.data().paymentStatus === "PENDING") {
          await orderRef.update({ paymentStatus: "FAILED", payment: "Payment Failed", status: "Cancelled" });
        }
      }
      return res.status(200).json({ received: true });
    }
    let orderData = null;

    // 2. Transaction: read order + all products first, then update stock & mark PAID
    try {
      await db.runTransaction(async (tx) => {
        const snap = await tx.get(orderRef);
        if (!snap.exists) return;

        const data = snap.data();
        if (data.paymentStatus === "PAID" || data.paymentStatus === "PAID_NEEDS_REFUND") return;

        if (!Number.isFinite(paidAmount) || paidAmount <= 0 || Math.abs(paidAmount - Number(data.amount)) > 1) {
          throw new Error("AMOUNT_MISMATCH");
        }

        await deductStockInTx(db, tx, data.items || []);

        tx.update(orderRef, {
          paymentStatus: "PAID",
          payment: "Cashfree Paid",
          status: "Preparing",
          paidAt: new Date().toISOString()
        });
        orderData = data;
      });
    } catch (txErr) {
      if (txErr.message?.startsWith("OUT_OF_STOCK:")) {
        const snap = await orderRef.get();
        const data = snap.exists ? snap.data() : {};
        await orderRef.update({
          paymentStatus: "PAID_NEEDS_REFUND",
          payment: "Paid (Out of Stock — Refund Required)",
          status: "Cancelled",
          paidAt: new Date().toISOString()
        });
        if (data.email) {
          await sendEmail({
            to: data.email,
            subject: `StyleNear Order Refund Initiated (${escapeHtml(orderId)})`,
            html: `<p>Your payment for <b>${escapeHtml(orderId)}</b> was received, but an item just went out of stock. Our team is issuing a full refund of <b>₹${Number(data.amount || paidAmount)}</b>.</p>`
          }).catch(() => {});
        }
        if (process.env.GMAIL_USER) {
          await sendEmail({
            to: process.env.GMAIL_USER,
            subject: `URGENT REFUND NEEDED: ${escapeHtml(orderId)}`,
            html: `<p>Order <b>${escapeHtml(orderId)}</b> paid ₹${Number(data.amount || paidAmount)} but failed stock check (${escapeHtml(txErr.message)}). Process Cashfree refund.</p>`
          }).catch(() => {});
        }
        return res.status(200).json({ ok: true, refundNeeded: true });
      }
      throw txErr;
    }

    // 3. Send order confirmation email via Gmail App Password
    if (orderData?.email) {
      await sendEmail({
        to: orderData.email,
        subject: `StyleNear Order Confirmed (${escapeHtml(orderId)})`,
        html: `<h2>Thank you for shopping with StyleNear!</h2>
               <p>Your order <b>${escapeHtml(orderId)}</b> of <b>₹${Number(orderData.amount)}</b> is confirmed and being prepared.</p>`
      }).catch(() => {});
    }

    return res.status(200).json({ ok: true });
  } catch (err) {
    const code = err.message === "AMOUNT_MISMATCH" ? 400 : 500;
    return res.status(code).json({ error: code === 400 ? "Payment amount mismatch" : "Webhook processing failed" });
  }
}

handler.config = { api: { bodyParser: false } };
module.exports = handler;

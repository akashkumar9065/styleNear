const { db, setCors, verifyUser } = require("./_lib/firebaseAdmin");

module.exports = async (req, res) => {
  if (setCors(req, res)) return;
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });

  try {
    const user = await verifyUser(req);
    const { items = [], couponCode = "", address = "", paymentMethod = "CASHFREE" } = req.body || {};
    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: "Cart is empty" });
    }

    // 1. Server-side price & stock lookup from Firestore (never trust client price)
    let subtotal = 0;
    const verifiedItems = [];
    for (const item of items) {
      const snap = await db.collection("products").doc(String(item.productId)).get();
      if (!snap.exists) return res.status(404).json({ error: `Product ${item.productId} not found` });
      const prod = snap.data();
      const qty = Math.max(1, Math.min(10, Number(item.qty || 1)));
      if (prod.status !== "approved" || prod.stock < qty) {
        return res.status(400).json({ error: `${prod.name} is out of stock` });
      }
      subtotal += prod.price * qty;
      verifiedItems.push({ productId: snap.id, name: prod.name, price: prod.price, qty, size: String(item.size || "M"), shopId: prod.shopId });
    }

    // 2. Server-side coupon validation
    let discount = 0;
    if (couponCode) {
      const cSnap = await db.collection("coupons").doc(String(couponCode).trim().toUpperCase()).get();
      if (cSnap.exists && cSnap.data().active && subtotal >= (cSnap.data().minOrder || 0)) {
        const c = cSnap.data();
        discount = c.type === "pct" ? Math.round((subtotal * c.value) / 100) : Number(c.value || 0);
      }
    }

    const deliveryFee = 49;
    const totalAmount = Math.max(1, subtotal + deliveryFee - discount);
    const orderId = "SN_" + Date.now();

    // 3. Save pending order in Firestore
    await db.collection("orders").doc(orderId).set({
      orderId,
      uid: user.uid,
      email: user.email || "",
      items: verifiedItems,
      subtotal,
      deliveryFee,
      discount,
      amount: totalAmount,
      address: String(address).slice(0, 300),
      paymentMethod,
      paymentStatus: paymentMethod === "COD" ? "COD_PENDING" : "PENDING",
      status: "Placed",
      createdAt: new Date().toISOString()
    });

    if (paymentMethod === "COD") {
      return res.status(200).json({ orderId, totalAmount, paymentMethod: "COD" });
    }

    // 4. Create Cashfree PG v3 Order
    const baseUrl = process.env.CASHFREE_ENV === "production"
      ? "https://api.cashfree.com/pg/orders"
      : "https://sandbox.cashfree.com/pg/orders";

    const cfRes = await fetch(baseUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-version": "2023-08-01",
        "x-client-id": process.env.CASHFREE_APP_ID,
        "x-client-secret": process.env.CASHFREE_SECRET_KEY
      },
      body: JSON.stringify({
        order_id: orderId,
        order_amount: totalAmount,
        order_currency: "INR",
        customer_details: {
          customer_id: user.uid,
          customer_email: user.email || "customer@stylenear.com",
          customer_phone: user.phone_number || "9876543210"
        },
        order_meta: {
          return_url: `${process.env.ALLOWED_ORIGIN}/track.html?order_id=${orderId}`
        }
      })
    });

    const cfData = await cfRes.json();
    if (!cfRes.ok) return res.status(502).json({ error: cfData.message || "Cashfree error" });

    return res.status(200).json({
      orderId,
      totalAmount,
      paymentSessionId: cfData.payment_session_id,
      cashfreeMode: process.env.CASHFREE_ENV === "production" ? "production" : "sandbox"
    });
  } catch (err) {
    const code = err.message === "UNAUTHORIZED" ? 401 : 500;
    return res.status(code).json({ error: err.message });
  }
};

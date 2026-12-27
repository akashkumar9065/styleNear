const { db, setCors, verifyUser } = require("./_lib/firebaseAdmin");

const ALLOWED_SIZES = new Set(["S", "M", "L", "XL", "XXL", "6", "7", "8", "9", "10", "11"]);

module.exports = async (req, res) => {
  if (setCors(req, res)) return;
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });

  try {
    const user = await verifyUser(req);
    const { items = [], couponCode = "", address = "", paymentMethod = "CASHFREE", pickupMode = "delivery" } = req.body || {};
    if (!Array.isArray(items) || items.length === 0 || items.length > 25) {
      return res.status(400).json({ error: "Invalid cart items" });
    }
    const payMethod = paymentMethod === "COD" ? "COD" : "CASHFREE";
    const isPickup = pickupMode === "pickup";

    // 1. Server-side price, size, and stock lookup from Firestore (never trust client price)
    let subtotal = 0;
    const verifiedItems = [];
    for (const item of items) {
      const snap = await db.collection("products").doc(String(item.productId)).get();
      if (!snap.exists) return res.status(404).json({ error: `Product ${item.productId} not found` });
      const prod = snap.data();
      const qty = Math.floor(Number(item.qty || 1));
      if (!Number.isFinite(qty) || qty < 1 || qty > 10) {
        return res.status(400).json({ error: "Invalid item quantity (1-10)" });
      }
      if (prod.status !== "approved" || prod.stock < qty) {
        return res.status(400).json({ error: `${prod.name} is out of stock` });
      }
      const size = ALLOWED_SIZES.has(String(item.size)) ? String(item.size) : "M";
      subtotal += prod.price * qty;
      verifiedItems.push({ productId: snap.id, name: prod.name, price: prod.price, qty, size, shopId: prod.shopId });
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

    const deliveryFee = isPickup ? 0 : 49;
    const totalAmount = Math.max(1, subtotal + deliveryFee - discount);
    const orderId = "SN_" + Date.now() + "_" + Math.floor(100 + Math.random() * 900);

    const orderDoc = {
      orderId,
      uid: user.uid,
      email: user.email || "",
      items: verifiedItems,
      subtotal,
      deliveryFee,
      discount,
      amount: totalAmount,
      pickupMode: isPickup ? "pickup" : "delivery",
      address: String(address).slice(0, 300),
      paymentMethod: payMethod,
      paymentStatus: payMethod === "COD" ? "COD_PENDING" : "PENDING",
      status: payMethod === "COD" ? "Preparing" : "Placed",
      createdAt: new Date().toISOString()
    };

    // 3. For COD, atomically verify & deduct stock inside a Firestore transaction
    if (payMethod === "COD") {
      await db.runTransaction(async (tx) => {
        for (const item of verifiedItems) {
          const pRef = db.collection("products").doc(String(item.productId));
          const pSnap = await tx.get(pRef);
          if (!pSnap.exists || (pSnap.data().stock || 0) < item.qty) {
            throw new Error(`OUT_OF_STOCK:${item.name}`);
          }
          tx.update(pRef, { stock: pSnap.data().stock - item.qty });
        }
        tx.set(db.collection("orders").doc(orderId), orderDoc);
      });
      return res.status(200).json({ orderId, totalAmount, paymentMethod: "COD" });
    }

    await db.collection("orders").doc(orderId).set(orderDoc);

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
    if (err.message?.startsWith("OUT_OF_STOCK:")) {
      return res.status(400).json({ error: `${err.message.split(":")[1]} just went out of stock` });
    }
    const code = err.message === "UNAUTHORIZED" ? 401 : 500;
    return res.status(code).json({ error: err.message });
  }
};

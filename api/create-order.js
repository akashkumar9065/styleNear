const { resolveDb, setCors, verifyUser } = require("./_lib/firebaseAdmin");
const { deductStockInTx } = require("./_lib/stock");
const { checkRateLimit } = require("./_lib/rateLimit");

const ALLOWED_SIZES = new Set(["S", "M", "L", "XL", "XXL", "6", "7", "8", "9", "10", "11"]);

module.exports = async (req, res) => {
  if (setCors(req, res)) return;
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });

  try {
    const user = await verifyUser(req);
    const db = await resolveDb();
    const allowed = await checkRateLimit(db, `order_${user.uid}`, 10, 10 * 60 * 1000);
    if (!allowed) {
      return res.status(429).json({ error: "Too many order attempts. Please wait a few minutes." });
    }
    const { items = [], couponCode = "", address = "", phone = "", paymentMethod = "CASHFREE", pickupMode = "delivery" } = req.body || {};

    if (!Array.isArray(items) || items.length === 0 || items.length > 25) {
      return res.status(400).json({ error: "Invalid cart items" });
    }

    const payMethod = paymentMethod === "COD" ? "COD" : "CASHFREE";
    const isPickup = pickupMode === "pickup";

    const rawPhone = String(phone || user.phone_number || "").replace(/\D/g, "");
    const cleanPhone = rawPhone.length > 10 && rawPhone.startsWith("91") ? rawPhone.slice(-10) : rawPhone;
    if (!/^[6-9]\d{9}$/.test(cleanPhone)) {
      return res.status(400).json({ error: "Please enter a valid 10-digit mobile number" });
    }
    const cleanAddr = String(address || "").trim();
    if (!isPickup && cleanAddr.length < 8) {
      return res.status(400).json({ error: "Please enter a valid delivery address" });
    }

    // 1. Server-side price, size, and aggregated stock lookup (never trust client price)
    const prodRefs = items.map((i) => db.collection("products").doc(String(i.productId)));
    const prodSnaps = await db.getAll(...prodRefs);

    const aggNeed = new Map();
    for (const item of items) {
      const pid = String(item.productId);
      const q = Math.floor(Number(item.qty || 1));
      if (!Number.isFinite(q) || q < 1 || q > 10) {
        return res.status(400).json({ error: "Invalid item quantity (1-10)" });
      }
      aggNeed.set(pid, (aggNeed.get(pid) || 0) + q);
    }

    let subtotal = 0;
    const verifiedItems = [];
    for (let idx = 0; idx < items.length; idx++) {
      const item = items[idx];
      const snap = prodSnaps[idx];
      if (!snap.exists) return res.status(404).json({ error: `Product ${item.productId} not found` });

      const prod = snap.data();
      const qty = Math.floor(Number(item.qty || 1));
      const totalNeeded = aggNeed.get(snap.id) || qty;
      if (prod.status !== "approved" || Number(prod.stock || 0) < totalNeeded) {
        return res.status(400).json({ error: `${prod.name} is out of stock` });
      }
      const unitPrice = Number(prod.price);
      if (!Number.isFinite(unitPrice) || unitPrice <= 0) {
        return res.status(400).json({ error: `${prod.name} has an invalid price` });
      }

      const size = ALLOWED_SIZES.has(String(item.size)) ? String(item.size) : "M";
      subtotal += unitPrice * qty;
      verifiedItems.push({
        productId: snap.id,
        name: prod.name,
        price: unitPrice,
        qty,
        size,
        shopId: prod.shopId || "",
        img: prod.img || "images/p1.jpg"
      });
    }

    // 2. Server-side coupon validation
    let discount = 0;
    if (couponCode) {
      const cSnap = await db.collection("coupons").doc(String(couponCode).trim().toUpperCase()).get();
      if (cSnap.exists && cSnap.data().active && subtotal >= Number(cSnap.data().minOrder || 0)) {
        const c = cSnap.data();
        discount = c.type === "pct" ? Math.round((subtotal * c.value) / 100) : Number(c.value || 0);
      }
    }

    const deliveryFee = isPickup ? 0 : 49;
    const totalAmount = Math.max(1, subtotal + deliveryFee - discount);
    const orderId = "SN_" + Date.now() + "_" + Math.floor(100 + Math.random() * 900);

    // Collect unique shopOwnerUids so sellers can view their own orders
    const shopIds = [...new Set(verifiedItems.map((i) => i.shopId).filter(Boolean))];
    const shopOwnerUids = [];
    if (shopIds.length) {
      const sSnaps = await db.getAll(...shopIds.map((sid) => db.collection("shops").doc(String(sid))));
      sSnaps.forEach((ss) => { if (ss.exists && ss.data().ownerUid) shopOwnerUids.push(ss.data().ownerUid); });
    }

    const orderDoc = {
      orderId,
      id: orderId,
      uid: user.uid,
      shopOwnerUids: [...new Set(shopOwnerUids)],
      customer: user.name || user.email || "StyleNear Customer",
      email: user.email || "",
      items: verifiedItems,
      subtotal,
      deliveryFee,
      discount,
      amount: totalAmount,
      pickupMode: isPickup ? "pickup" : "delivery",
      rider: isPickup ? "Store Pickup (20 min)" : "Assigning Rider",
      phone: cleanPhone,
      address: (isPickup ? (cleanAddr || "Store Pickup (20 min)") : cleanAddr).slice(0, 300),
      paymentMethod: payMethod,
      payment: payMethod === "COD" ? "COD" : "Cashfree Pending",
      paymentStatus: payMethod === "COD" ? "COD_PENDING" : "PENDING",
      status: payMethod === "COD" ? "Preparing" : "Placed",
      createdAt: new Date().toISOString()
    };

    // 3. For COD: enforce COD abuse protections atomically inside transaction
    if (payMethod === "COD") {
      if (totalAmount > 10000) {
        return res.status(400).json({ error: "COD is available for orders up to ₹10,000. Please pay online." });
      }
      await db.runTransaction(async (tx) => {
        const userSnap = await tx.get(db.collection("users").doc(user.uid));
        if (userSnap.exists && (userSnap.data().codBlocked || userSnap.data().blocked)) {
          throw new Error("COD_BLOCKED");
        }
        const pendingCodSnap = await tx.get(
          db.collection("orders")
            .where("uid", "==", user.uid)
            .where("paymentStatus", "==", "COD_PENDING")
        );
        if (pendingCodSnap.size >= 2) {
          throw new Error("COD_LIMIT");
        }
        await deductStockInTx(db, tx, verifiedItems);
        tx.set(db.collection("orders").doc(orderId), orderDoc);
      });
      return res.status(200).json({ orderId, totalAmount, paymentMethod: "COD" });
    }

    await db.collection("orders").doc(orderId).set(orderDoc);

    // 4. Create Cashfree PG v3 Order
    const origin = (process.env.ALLOWED_ORIGIN && process.env.ALLOWED_ORIGIN !== "*")
      ? process.env.ALLOWED_ORIGIN
      : `https://${req.headers.host || "stylenear-gamma.vercel.app"}`;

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
          customer_phone: cleanPhone
        },
        order_meta: {
          return_url: `${origin}/track.html?order_id=${orderId}`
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
    if (err.message === "COD_BLOCKED") {
      return res.status(403).json({ error: "COD is disabled for your account. Please pay online." });
    }
    if (err.message === "COD_LIMIT") {
      return res.status(429).json({ error: "Maximum 2 active COD orders allowed. Please complete delivery or pay online." });
    }
    if (err.message?.startsWith("OUT_OF_STOCK:")) {
      return res.status(400).json({ error: `${err.message.split(":")[1]} is out of stock` });
    }
    const code = err.message === "UNAUTHORIZED" ? 401 : 500;
    return res.status(code).json({ error: code === 500 ? "Order could not be created" : err.message });
  }
};

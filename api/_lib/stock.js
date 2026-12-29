// Firestore transactions require ALL reads (tx.getAll) before ANY writes (tx.update / tx.set)
async function deductStockInTx(db, tx, items) {
  const needed = new Map();
  for (const item of items) {
    const id = String(item.productId);
    needed.set(id, (needed.get(id) || 0) + Number(item.qty || 1));
  }

  const refs = [...needed.keys()].map((id) => db.collection("products").doc(id));
  const snaps = refs.length ? await tx.getAll(...refs) : [];

  for (const snap of snaps) {
    const reqQty = needed.get(snap.id) || 0;
    const stock = Number(snap.data()?.stock || 0);
    if (!snap.exists || stock < reqQty) {
      throw new Error(`OUT_OF_STOCK:${snap.data()?.name || snap.id}`);
    }
  }

  for (const snap of snaps) {
    const reqQty = needed.get(snap.id) || 0;
    tx.update(snap.ref, { stock: snap.data().stock - reqQty });
  }
}

// Close COD order on Delivered/Cancelled; restore stock if Cancelled while COD_PENDING
async function closeOrderInTx(db, ref, data) {
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const order = snap.exists ? snap.data() : null;
    if (order?.paymentStatus !== "COD_PENDING") {
      tx.set(ref, data, { merge: true });
      return;
    }
    const cancelled = data.status === "Cancelled";
    const qty = new Map();
    if (cancelled) {
      for (const i of order.items || []) {
        const pid = String(i.productId);
        qty.set(pid, (qty.get(pid) || 0) + Number(i.qty || 1));
      }
    }
    const refs = [...qty.keys()].map((p) => db.collection("products").doc(p));
    const snaps = refs.length ? await tx.getAll(...refs) : [];
    for (const s of snaps) {
      if (s.exists) tx.update(s.ref, { stock: Number(s.data().stock || 0) + qty.get(s.id) });
    }
    tx.set(ref, { ...data, paymentStatus: cancelled ? "COD_CANCELLED" : "COD_PAID" }, { merge: true });
  });
}

module.exports = { deductStockInTx, closeOrderInTx };

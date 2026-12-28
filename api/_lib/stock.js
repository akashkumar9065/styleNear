const { db } = require("./firebaseAdmin");

// Firestore transactions require ALL reads (tx.getAll) before ANY writes (tx.update / tx.set)
async function deductStockInTx(tx, items) {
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

module.exports = { deductStockInTx };

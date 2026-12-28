import { initializeApp } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js";
import { getAnalytics } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-analytics.js";
import {
  getAuth,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  updateProfile,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  sendPasswordResetEmail,
  signOut,
  onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";
import {
  getFirestore,
  collection,
  doc,
  getDoc,
  setDoc,
  deleteDoc,
  getDocs,
  addDoc,
  query,
  where
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyBsTEzIOrW0LTqHheOMPnXiJxB9vP2Pjos",
  authDomain: "finalshopproject.firebaseapp.com",
  projectId: "finalshopproject",
  storageBucket: "finalshopproject.firebasestorage.app",
  messagingSenderId: "282135884847",
  appId: "1:282135884847:web:c859d69efd0e8dbfc4c2da",
  measurementId: "G-LEDML97343"
};

export const ADMIN_EMAIL = "akashkumar906552@gmail.com";

const app = initializeApp(firebaseConfig);
try { getAnalytics(app); } catch {}
const auth = getAuth(app);
const dbPrimary = getFirestore(app);
const dbNamed = getFirestore(app, "default");
let db = dbNamed;
const googleProvider = new GoogleAuthProvider();

let resolvedDbPromise = null;
async function resolveClientDb() {
  if (resolvedDbPromise) return resolvedDbPromise;
  resolvedDbPromise = (async () => {
    try {
      const testNamed = await getDocs(collection(dbNamed, "categories"));
      if (!testNamed.empty) { db = dbNamed; window.SN_FB.db = db; return db; }
      const testPrimary = await getDocs(collection(dbPrimary, "categories"));
      if (!testPrimary.empty) { db = dbPrimary; window.SN_FB.db = db; return db; }
    } catch {}
    db = dbNamed;
    window.SN_FB.db = db;
    return db;
  })();
  return resolvedDbPromise;
}

window.SN_FB = {
  app,
  auth,
  db,
  ADMIN_EMAIL,
  currentUser: null,
  role: null,

  isAdminUser(user = auth.currentUser, role = window.SN_FB.role) {
    if (!user) return false;
    return role === "admin" || (String(user.email || "").toLowerCase() === ADMIN_EMAIL && user.emailVerified === true);
  },

  async loginWithEmail(email, password) {
    const cred = await signInWithEmailAndPassword(auth, email, password);
    return cred.user;
  },

  async registerWithEmail(email, password, name, phone = "") {
    const cred = await createUserWithEmailAndPassword(auth, email, password);
    if (name) await updateProfile(cred.user, { displayName: name });
    try {
      const activeDb = await resolveClientDb();
      await setDoc(doc(activeDb, "users", cred.user.uid), {
        name: name || email.split("@")[0],
        email,
        phone,
        createdAt: new Date().toISOString()
      }, { merge: true });
    } catch {}
    return cred.user;
  },

  async loginWithGoogle() {
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      try {
        const activeDb = await resolveClientDb();
        await setDoc(doc(activeDb, "users", cred.user.uid), {
          name: cred.user.displayName || "StyleNear User",
          email: cred.user.email || "",
          photoURL: cred.user.photoURL || "",
          lastLoginAt: new Date().toISOString()
        }, { merge: true });
      } catch {}
      return cred.user;
    } catch (err) {
      if (err.code === "auth/popup-blocked" || err.code === "auth/cancelled-popup-request") {
        await signInWithRedirect(auth, googleProvider);
        return null;
      }
      throw err;
    }
  },

  async resetPassword(email) {
    return sendPasswordResetEmail(auth, email);
  },

  async logout() {
    await signOut(auth);
  },

  async getIdToken() {
    if (!auth.currentUser) return null;
    return auth.currentUser.getIdToken();
  },

  async fetchPublicCatalog() {
    try {
      const activeDb = await resolveClientDb();
      const [catsSnap, shopsSnap, prodsSnap, cpnsSnap] = await Promise.all([
        getDocs(collection(activeDb, "categories")),
        getDocs(query(collection(activeDb, "shops"), where("active", "==", true))),
        getDocs(query(collection(activeDb, "products"), where("status", "==", "approved"))),
        getDocs(collection(activeDb, "coupons"))
      ]);
      return {
        categories: catsSnap.docs.map((d) => ({ id: d.id, ...d.data() })),
        shops: shopsSnap.docs.map((d) => ({ id: d.id, ...d.data() })),
        products: prodsSnap.docs.map((d) => ({ id: d.id, ...d.data() })),
        coupons: cpnsSnap.docs.map((d) => ({ code: d.id, ...d.data() }))
      };
    } catch {
      return null;
    }
  },

  async fetchAdminWorkspace() {
    try {
      const activeDb = await resolveClientDb();
      const [cats, shops, prods, reqs, ords, cpns, tkts] = await Promise.all([
        getDocs(collection(activeDb, "categories")),
        getDocs(collection(activeDb, "shops")),
        getDocs(collection(activeDb, "products")),
        getDocs(collection(activeDb, "shopRequests")),
        getDocs(collection(activeDb, "orders")),
        getDocs(collection(activeDb, "coupons")),
        getDocs(collection(activeDb, "tickets"))
      ]);
      return {
        categories: cats.docs.map((d) => ({ id: d.id, ...d.data() })),
        shops: shops.docs.map((d) => ({ id: d.id, ...d.data() })),
        products: prods.docs.map((d) => ({ id: d.id, ...d.data() })),
        shopRequests: reqs.docs.map((d) => ({ id: d.id, ...d.data() })),
        orders: ords.docs.map((d) => ({ id: d.id, ...d.data() })),
        coupons: cpns.docs.map((d) => ({ code: d.id, ...d.data() })),
        tickets: tkts.docs.map((d) => ({ id: d.id, ...d.data() }))
      };
    } catch {
      return null;
    }
  },

  async saveDoc(col, id, data) {
    const activeDb = await resolveClientDb();
    return setDoc(doc(activeDb, col, String(id)), data, { merge: true });
  },

  async removeDoc(col, id) {
    const activeDb = await resolveClientDb();
    return deleteDoc(doc(activeDb, col, String(id)));
  },

  async fetchUserOrders(uid) {
    if (!uid) return [];
    try {
      const activeDb = await resolveClientDb();
      const snap = await getDocs(query(collection(activeDb, "orders"), where("uid", "==", uid)));
      return snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
    } catch {
      return [];
    }
  },

  async submitShopRequest(req) {
    const uid = auth.currentUser?.uid || "guest";
    const activeDb = await resolveClientDb();
    return addDoc(collection(activeDb, "shopRequests"), {
      ...req,
      ownerUid: uid,
      status: "pending",
      createdAt: new Date().toISOString()
    });
  },

  async submitContactTicket(ticket) {
    const activeDb = await resolveClientDb();
    return addDoc(collection(activeDb, "tickets"), {
      ...ticket,
      status: "Open",
      createdAt: new Date().toISOString()
    });
  },

  async submitPendingCloth(prod) {
    const uid = auth.currentUser?.uid || "guest";
    const activeDb = await resolveClientDb();
    return addDoc(collection(activeDb, "products"), {
      ...prod,
      ownerUid: uid,
      status: "pending",
      createdAt: new Date().toISOString()
    });
  },

  async loadUserCart(uid) {
    if (!uid) return null;
    try {
      const activeDb = await resolveClientDb();
      const snap = await getDoc(doc(activeDb, "carts", uid));
      return snap.exists() ? (snap.data().items || []) : [];
    } catch {
      return null;
    }
  },

  async saveUserCart(uid, items) {
    if (!uid) return;
    try {
      const activeDb = await resolveClientDb();
      await setDoc(doc(activeDb, "carts", uid), { items, updatedAt: new Date().toISOString() });
    } catch {}
  },

  async loadUserWishlist(uid) {
    if (!uid) return null;
    try {
      const activeDb = await resolveClientDb();
      const snap = await getDoc(doc(activeDb, "wishlists", uid));
      return snap.exists() ? (snap.data().ids || []) : [];
    } catch {
      return null;
    }
  },

  async saveUserWishlist(uid, ids) {
    if (!uid) return;
    try {
      const activeDb = await resolveClientDb();
      await setDoc(doc(activeDb, "wishlists", uid), { ids, updatedAt: new Date().toISOString() });
    } catch {}
  }
};

getRedirectResult(auth).catch(() => null);

window.SN_FB_READY = true;
document.dispatchEvent(new Event("sn:fbready"));

onAuthStateChanged(auth, async (user) => {
  window.SN_FB.currentUser = user;
  if (user) {
    const tokenRes = await user.getIdTokenResult().catch(() => null);
    const emailIsAdmin = String(user.email || "").toLowerCase() === ADMIN_EMAIL && user.emailVerified === true;
    window.SN_FB.role = emailIsAdmin ? "admin" : (tokenRes?.claims?.role || "user");
  } else {
    window.SN_FB.role = null;
  }
  document.dispatchEvent(new CustomEvent("sn:auth", { detail: { user, role: window.SN_FB.role } }));
});

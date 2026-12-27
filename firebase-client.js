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

const app = initializeApp(firebaseConfig);
try { getAnalytics(app); } catch {}
const auth = getAuth(app);
const db = getFirestore(app);
const googleProvider = new GoogleAuthProvider();

window.SN_FB = {
  app,
  auth,
  db,
  currentUser: null,

  async loginWithEmail(email, password) {
    const cred = await signInWithEmailAndPassword(auth, email, password);
    return cred.user;
  },

  async registerWithEmail(email, password, name, phone = "") {
    const cred = await createUserWithEmailAndPassword(auth, email, password);
    if (name) await updateProfile(cred.user, { displayName: name });
    try {
      await setDoc(doc(db, "users", cred.user.uid), {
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
        await setDoc(doc(db, "users", cred.user.uid), {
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
      const [shopsSnap, prodsSnap] = await Promise.all([
        getDocs(query(collection(db, "shops"), where("active", "==", true))),
        getDocs(query(collection(db, "products"), where("status", "==", "approved")))
      ]);
      const shops = shopsSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
      const products = prodsSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
      return { shops, products };
    } catch {
      return null;
    }
  },

  async submitShopRequest(req) {
    const uid = auth.currentUser?.uid || "guest";
    return addDoc(collection(db, "shopRequests"), {
      ...req,
      ownerUid: uid,
      status: "pending",
      createdAt: new Date().toISOString()
    });
  },

  async submitContactTicket(ticket) {
    return addDoc(collection(db, "tickets"), {
      ...ticket,
      status: "Open",
      createdAt: new Date().toISOString()
    });
  },

  async submitPendingCloth(prod) {
    const uid = auth.currentUser?.uid || "guest";
    return addDoc(collection(db, "products"), {
      ...prod,
      ownerUid: uid,
      status: "pending",
      createdAt: new Date().toISOString()
    });
  },

  async loadUserCart(uid) {
    if (!uid) return null;
    try {
      const snap = await getDoc(doc(db, "carts", uid));
      return snap.exists() ? (snap.data().items || []) : [];
    } catch {
      return null;
    }
  },

  async saveUserCart(uid, items) {
    if (!uid) return;
    try {
      await setDoc(doc(db, "carts", uid), { items, updatedAt: new Date().toISOString() });
    } catch {}
  },

  async loadUserWishlist(uid) {
    if (!uid) return null;
    try {
      const snap = await getDoc(doc(db, "wishlists", uid));
      return snap.exists() ? (snap.data().ids || []) : [];
    } catch {
      return null;
    }
  },

  async saveUserWishlist(uid, ids) {
    if (!uid) return;
    try {
      await setDoc(doc(db, "wishlists", uid), { ids, updatedAt: new Date().toISOString() });
    } catch {}
  }
};

getRedirectResult(auth).catch(() => null);

onAuthStateChanged(auth, async (user) => {
  window.SN_FB.currentUser = user;
  if (user) {
    const tokenRes = await user.getIdTokenResult().catch(() => null);
    window.SN_FB.role = tokenRes?.claims?.role || "user";
  } else {
    window.SN_FB.role = null;
  }
  document.dispatchEvent(new CustomEvent("sn:auth", { detail: { user, role: window.SN_FB.role } }));
});

const admin = require("firebase-admin");
const { getFirestore } = require("firebase-admin/firestore");
const nodemailer = require("nodemailer");

let projectId = "";
if (!admin.apps.length) {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (raw) {
    const sa = JSON.parse(raw);
    if (sa.private_key) sa.private_key = sa.private_key.replace(/\\n/g, "\n");
    projectId = sa.project_id || "";
    admin.initializeApp({ credential: admin.credential.cert(sa), projectId });
  } else {
    admin.initializeApp();
  }
}

const db = getFirestore();
let cachedDb = null;

// Automatically resolves "(default)" vs named "default" Firestore database
async function resolveDb() {
  if (cachedDb) return cachedDb;
  if (!process.env.FIREBASE_SERVICE_ACCOUNT) {
    throw new Error("FIREBASE_SERVICE_ACCOUNT is missing in Vercel Environment Variables");
  }
  try {
    await db.collection("categories").limit(1).get();
    cachedDb = db;
    return cachedDb;
  } catch (err) {
    if (String(err.message || "").includes("NOT_FOUND")) {
      const namedDb = getFirestore(admin.app(), "default");
      try {
        await namedDb.collection("categories").limit(1).get();
        cachedDb = namedDb;
        return cachedDb;
      } catch (err2) {
        if (String(err2.message || "").includes("NOT_FOUND")) {
          throw new Error(`Firestore database not found in project "${projectId}". Enable Firestore Native mode (default) in Firebase Console.`);
        }
        throw err2;
      }
    }
    throw err;
  }
}

function setCors(req, res) {
  const allowed = process.env.ALLOWED_ORIGIN || "*";
  res.setHeader("Access-Control-Allow-Origin", allowed);
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
  if (req.method === "OPTIONS") {
    res.status(204).end();
    return true;
  }
  return false;
}

async function verifyUser(req) {
  const authHeader = req.headers.authorization || "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : null;
  if (!token) throw new Error("UNAUTHORIZED");
  return admin.auth().verifyIdToken(token);
}

function escapeHtml(str = "") {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

async function sendEmail({ to, subject, html }) {
  if (!process.env.GMAIL_USER || !process.env.GMAIL_APP_PASSWORD) {
    throw new Error("GMAIL_USER or GMAIL_APP_PASSWORD missing in Vercel Environment Variables");
  }
  const transporter = nodemailer.createTransport({
    service: "gmail",
    auth: {
      user: process.env.GMAIL_USER,
      pass: process.env.GMAIL_APP_PASSWORD.replace(/\s+/g, "")
    }
  });
  await transporter.sendMail({
    from: `"StyleNear" <${process.env.GMAIL_USER}>`,
    to,
    subject,
    html
  });
}

module.exports = { admin, db, resolveDb, setCors, verifyUser, escapeHtml, sendEmail };

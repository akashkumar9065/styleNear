const { verifyUser } = require("./firebaseAdmin");

const ADMIN_EMAIL = "akashkumar906552@gmail.com";

// Verify Firebase ID token and ensure caller is a verified Admin
async function requireAdmin(req) {
  const user = await verifyUser(req);
  const isAdmin =
    user.role === "admin" ||
    (String(user.email || "").toLowerCase() === ADMIN_EMAIL && user.email_verified === true);

  if (!isAdmin) {
    throw new Error("FORBIDDEN");
  }
  return user;
}

module.exports = { requireAdmin, ADMIN_EMAIL };

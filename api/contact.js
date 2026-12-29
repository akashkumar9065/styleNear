const { resolveDb, setCors, sendEmail, escapeHtml } = require("./_lib/firebaseAdmin");
const { checkRateLimit, getClientIp } = require("./_lib/rateLimit");

module.exports = async (req, res) => {
  if (setCors(req, res)) return;
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });

  try {
    const db = await resolveDb();
    const allowed = await checkRateLimit(db, `contact_${getClientIp(req)}`, 5, 10 * 60 * 1000);
    if (!allowed) {
      return res.status(429).json({ error: "Too many messages. Please wait 10 minutes and try again." });
    }
    const { name = "", email = "", phone = "", message = "" } = req.body || {};
    if (!name.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) || !message.trim()) {
      return res.status(400).json({ error: "Valid name, email, and message are required" });
    }

    const ticket = {
      name: escapeHtml(name.slice(0, 80)),
      email: escapeHtml(email.slice(0, 120)),
      phone: escapeHtml(phone.slice(0, 20)),
      message: escapeHtml(message.slice(0, 1000)),
      status: "Open",
      createdAt: new Date().toISOString()
    };

    await db.collection("tickets").add(ticket);

    if (process.env.GMAIL_USER) {
      await sendEmail({
        to: process.env.GMAIL_USER,
        subject: `StyleNear Support Ticket from ${ticket.name}`,
        html: `<p><b>Name:</b> ${ticket.name}</p><p><b>Email:</b> ${ticket.email}</p><p><b>Phone:</b> ${ticket.phone}</p><p><b>Message:</b> ${ticket.message}</p>`
      });
    }

    return res.status(200).json({ ok: true });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

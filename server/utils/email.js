const nodemailer = require("nodemailer");

// Configure SMTP in .env (SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, MAIL_FROM).
// Without SMTP_HOST the email is printed to the server console instead, so development works out of the box.
let transporter = null;
function getTransporter() {
  if (!process.env.SMTP_HOST) return null;
  if (!transporter) {
    transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT) || 587,
      secure: process.env.SMTP_SECURE === "true",
      auth: process.env.SMTP_USER
        ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
        : undefined,
    });
  }
  return transporter;
}

// Escape user-provided text before putting it into email HTML
const esc = (value) =>
  String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// Never throws: a failed email must not break a booking. Resolves true if it was sent.
async function sendEmail({ to, subject, text, html, attachments }) {
  if (!to) return false;
  const t = getTransporter();
  if (!t) {
    console.log(`[email not sent - SMTP not configured] to=${to} subject="${subject}"\n${text}\n`);
    return false;
  }
  try {
    await t.sendMail({
      from: process.env.MAIL_FROM || "Chef's Chair <no-reply@chefschair.local>",
      to,
      subject,
      text,
      html,
      attachments,
    });
    return true;
  } catch (err) {
    console.error("Email failed:", err.message);
    return false;
  }
}

module.exports = { sendEmail, esc };

const { google } = require("googleapis");
const Restaurant = require("../models/Restaurant");
const User = require("../models/User");

const CURRENCY = "BDT ";

function getSenderEmail() {
  return process.env.GMAIL_SENDER_EMAIL || "";
}

function getGmailClient() {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  const refreshToken = process.env.GMAIL_REFRESH_TOKEN;
  if (!clientId || !clientSecret || !refreshToken) {
    return null;
  }
  const auth = new google.auth.OAuth2(clientId, clientSecret);
  auth.setCredentials({ refresh_token: refreshToken });
  return google.gmail({ version: "v1", auth });
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function extractQrBase64(qr) {
  const img = qr?.image || "";
  const match = /^data:image\/png;base64,(.+)$/i.exec(img);
  return match ? match[1] : null;
}

function buildMimeMessage({ to, from, subject, html, text, qr }) {
  const boundaryAlt = `alt_${Date.now()}_${Math.random().toString(16).slice(2)}`;
  const boundaryRel = `rel_${Date.now()}_${Math.random().toString(16).slice(2)}`;
  const qrBase64 = extractQrBase64(qr);
  const encodedSubject = `=?UTF-8?B?${Buffer.from(subject, "utf8").toString("base64")}?=`;

  const altPart = [
    `Content-Type: multipart/alternative; boundary="${boundaryAlt}"`,
    "",
    `--${boundaryAlt}`,
    `Content-Type: text/plain; charset="UTF-8"`,
    "Content-Transfer-Encoding: 7bit",
    "",
    text || subject,
    "",
    `--${boundaryAlt}`,
    `Content-Type: text/html; charset="UTF-8"`,
    "Content-Transfer-Encoding: 7bit",
    "",
    html,
    "",
    `--${boundaryAlt}--`,
  ].join("\r\n");

  const headers = [
    from ? `From: Chef's Chair <${from}>` : "From: Chef's Chair <me>",
    `To: ${to}`,
    `Subject: ${encodedSubject}`,
    "MIME-Version: 1.0",
  ];

  if (qrBase64) {
    return [
      ...headers,
      `Content-Type: multipart/related; boundary="${boundaryRel}"`,
      "",
      `--${boundaryRel}`,
      altPart,
      "",
      `--${boundaryRel}`,
      'Content-Type: image/png; name="qrcode.png"',
      "Content-Transfer-Encoding: base64",
      "Content-ID: <qrcode>",
      'Content-Disposition: inline; filename="qrcode.png"',
      "",
      qrBase64.replace(/(.{76})/g, "$1\r\n"),
      "",
      `--${boundaryRel}--`,
    ].join("\r\n");
  }

  return [...headers, altPart].join("\r\n");
}

async function sendEmail({ to, subject, html, text, qr = null }) {
  if (!to || !String(to).trim()) {
    return { sent: false, reason: "Missing recipient email" };
  }
  const recipient = String(to).trim().toLowerCase();

  try {
    const gmail = getGmailClient();
    if (!gmail) {
      console.warn(`[emailService] Gmail OAuth2 credentials unset; skipped "${subject}" -> ${recipient}`);
      return { sent: false, skipped: true };
    }

    const rawMime = buildMimeMessage({
      to: recipient,
      from: getSenderEmail(),
      subject,
      html,
      text,
      qr,
    });
    const raw = Buffer.from(rawMime, "utf8")
      .toString("base64")
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "");

    const res = await gmail.users.messages.send({
      userId: "me",
      requestBody: { raw },
    });
    return { sent: true, messageId: res.data?.id || null };
  } catch (err) {
    console.error(`[emailService] Failed "${subject}" -> ${recipient}:`, err.message);
    return { sent: false, error: err.message };
  }
}

function wrapCard(title, subtitle, bodyHtml, qr = null) {
  const qrBlock = extractQrBase64(qr)
    ? `
      <div style="margin-top:20px;padding:16px;border:1px solid #e7e5e4;border-radius:10px;background:#fafaf9;text-align:center;">
        <p style="margin:0 0 8px 0;font-size:13px;font-weight:600;color:#1c1917;">Your Check-in / Handover QR Code</p>
        <img src="cid:qrcode" alt="QR Code" style="width:180px;height:180px;display:inline-block;border-radius:8px;" />
        ${qr?.reference ? `<p style="margin:8px 0 0 0;font-family:monospace;font-size:12px;color:#57534e;">Ref: ${escapeHtml(qr.reference)}</p>` : ""}
      </div>`
    : qr?.reference
    ? `<p style="margin-top:12px;font-family:monospace;font-size:12px;color:#57534e;">QR Reference: ${escapeHtml(qr.reference)}</p>`
    : "";

  return `
    <div style="font-family:Segoe UI,Helvetica,Arial,sans-serif;max-width:600px;margin:0 auto;padding:24px;background:#f5f5f4;color:#1c1917;">
      <div style="background:#ffffff;border:1px solid #e7e5e4;border-radius:14px;overflow:hidden;">
        <div style="background:#1f4d3f;color:#ffffff;padding:20px 24px;">
          <p style="margin:0;font-size:12px;letter-spacing:1px;text-transform:uppercase;opacity:0.85;">Chef's Chair</p>
          <h1 style="margin:6px 0 0 0;font-size:22px;font-weight:700;">${escapeHtml(title)}</h1>
          ${subtitle ? `<p style="margin:4px 0 0 0;font-size:13px;opacity:0.9;">${escapeHtml(subtitle)}</p>` : ""}
        </div>
        <div style="padding:24px;">
          ${bodyHtml}
          ${qrBlock}
        </div>
      </div>
    </div>
  `;
}

async function getOwnerEmail(restaurant) {
  if (restaurant?.ownerEmail) return String(restaurant.ownerEmail).trim().toLowerCase();
  if (restaurant?.owner?.email) return String(restaurant.owner.email).trim().toLowerCase();

  const restaurantId = restaurant?._id || restaurant;
  if (restaurantId) {
    const rest =
      restaurant?.owner !== undefined && restaurant?.email !== undefined
        ? restaurant
        : await Restaurant.findById(restaurantId).populate("owner", "email").select("owner ownerEmail email").lean();
    if (rest?.ownerEmail) return String(rest.ownerEmail).trim().toLowerCase();
    if (rest?.owner?.email) return String(rest.owner.email).trim().toLowerCase();
    if (rest?.email) return String(rest.email).trim().toLowerCase();

    const matchedOwner = await User.findOne({ role: "owner", restaurantId }).select("email").lean();
    if (matchedOwner?.email) return matchedOwner.email.toLowerCase();
  }

  const fallbackOwner = await User.findOne({ role: "owner" }).sort({ createdAt: 1 }).select("email").lean();
  if (fallbackOwner?.email) return fallbackOwner.email.toLowerCase();

  const sender = getSenderEmail();
  return sender ? sender.toLowerCase() : "";
}

async function resolveOwnerEmails(restaurantId = null, restaurantDoc = null) {
  const recipients = new Set();
  const primary = await getOwnerEmail(restaurantDoc || restaurantId);
  if (primary) recipients.add(primary);

  if (restaurantId) {
    const [rest, owners] = await Promise.all([
      Restaurant.findById(restaurantId).populate("owner", "email").select("owner ownerEmail email").lean(),
      User.find({ role: "owner", restaurantId }).select("email").lean(),
    ]);
    if (rest?.ownerEmail) recipients.add(rest.ownerEmail.toLowerCase());
    if (rest?.owner?.email) recipients.add(rest.owner.email.toLowerCase());
    if (rest?.email) recipients.add(rest.email.toLowerCase());
    for (const o of owners) {
      if (o?.email) recipients.add(o.email.toLowerCase());
    }
  }
  return [...recipients];
}

// 1. Account Registration
async function sendWelcomeEmail(user) {
  if (!user?.email) return;
  const roleLabel = user.role === "owner" ? "Restaurant Owner" : "Customer";
  const html = wrapCard(
    `Welcome to Chef's Chair, ${user.name}!`,
    `${roleLabel} account created`,
    `
      <p style="margin:0 0 12px 0;font-size:15px;">Hi <strong>${escapeHtml(user.name)}</strong>,</p>
      <p style="margin:0 0 12px 0;font-size:14px;color:#44403c;">
        Your Chef's Chair <strong>${escapeHtml(roleLabel)}</strong> account (${escapeHtml(user.email)}) is active and ready to use.
      </p>
      <p style="margin:0;font-size:14px;color:#44403c;">
        ${user.role === "owner"
          ? "You can manage restaurant menus, incoming orders, and Chef's Chair table reservations directly from your Owner dashboard."
          : "You can now reserve tables at Chef's Chair, order from partner kitchens, and receive instant QR confirmations by email."}
      </p>
    `
  );
  return sendEmail({
    to: user.email,
    subject: "Welcome to Chef's Chair!",
    html,
    text: `Welcome to Chef's Chair, ${user.name}! Your ${roleLabel} account (${user.email}) is ready.`,
  });
}

function reservationDetailsTable(reservation) {
  return `
    <table style="width:100%;border-collapse:collapse;font-size:14px;margin:12px 0;">
      <tr><td style="padding:6px 0;color:#78716c;">Venue</td><td style="padding:6px 0;font-weight:600;text-align:right;">${escapeHtml(reservation.venueName || "Chef's Chair")}</td></tr>
      <tr><td style="padding:6px 0;color:#78716c;">Reservation ID</td><td style="padding:6px 0;font-family:monospace;text-align:right;">${escapeHtml(String(reservation._id))}</td></tr>
      <tr><td style="padding:6px 0;color:#78716c;">Guest</td><td style="padding:6px 0;text-align:right;">${escapeHtml(reservation.customerName)} (${reservation.partySize} guests)</td></tr>
      <tr><td style="padding:6px 0;color:#78716c;">Date &amp; Time</td><td style="padding:6px 0;font-weight:600;text-align:right;">${escapeHtml(reservation.date)} · ${escapeHtml(reservation.timeSlot)} – ${escapeHtml(reservation.endTime)}</td></tr>
      <tr><td style="padding:6px 0;color:#78716c;">Table &amp; Area</td><td style="padding:6px 0;text-align:right;">Table ${escapeHtml(reservation.tableNumber || reservation.tableLabel || "-")} (${escapeHtml(reservation.seatingArea || "-")})</td></tr>
      <tr><td style="padding:6px 0;color:#78716c;">Status</td><td style="padding:6px 0;font-weight:700;text-align:right;">${escapeHtml(reservation.status)}</td></tr>
    </table>
    ${reservation.specialRequests ? `<p style="margin:8px 0 0 0;font-size:13px;color:#57534e;"><strong>Special requests:</strong> ${escapeHtml(reservation.specialRequests)}</p>` : ""}
  `;
}

// 2 & 4. Reservation Confirmation & Status Updates
async function sendReservationEmail(reservation, { qr = null, headline = "Reservation Update", note = "" } = {}) {
  if (!reservation?.customerEmail) return;
  const html = wrapCard(
    headline,
    `${reservation.venueName || "Chef's Chair"} · ${reservation.date}`,
    `${note ? `<p style="margin:0 0 12px 0;font-size:14px;color:#44403c;">${escapeHtml(note)}</p>` : ""}${reservationDetailsTable(reservation)}`,
    qr
  );
  return sendEmail({
    to: reservation.customerEmail,
    subject: `${headline} · ${reservation.date} (${reservation.timeSlot})`,
    html,
    text: `${headline}: Table ${reservation.tableNumber} on ${reservation.date} at ${reservation.timeSlot}. Status: ${reservation.status}.`,
    qr,
  });
}

async function sendOwnerNewReservationAlert(reservation) {
  const owners = await resolveOwnerEmails(null);
  const html = wrapCard(
    "New Table Reservation Alert",
    `${reservation.customerName} · ${reservation.partySize} guests`,
    `
      <p style="margin:0 0 12px 0;font-size:14px;color:#44403c;">A customer booked a table at ${escapeHtml(reservation.venueName || "Chef's Chair")}:</p>
      ${reservationDetailsTable(reservation)}
    `
  );
  await Promise.all(
    owners.map((email) =>
      sendEmail({
        to: email,
        subject: `New Reservation: ${reservation.customerName} (${reservation.date} ${reservation.timeSlot})`,
        html,
        text: `New reservation from ${reservation.customerName} for ${reservation.partySize} guests on ${reservation.date} at ${reservation.timeSlot}.`,
      })
    )
  );
}

function orderDetailsTable(order, restaurantName) {
  const itemsHtml = (order.items || [])
    .map(
      (i) =>
        `<li>${i.quantity} &times; ${escapeHtml(i.name)} (${CURRENCY}${Math.round(i.price * i.quantity * 100) / 100})${
          i.specialInstructions ? ` — <em>${escapeHtml(i.specialInstructions)}</em>` : ""
        }</li>`
    )
    .join("");
  const whenText =
    order.deliveryType === "scheduled"
      ? `${order.scheduledDate || ""} (${order.scheduledTimeSlot || ""})`
      : "ASAP";

  return `
    <table style="width:100%;border-collapse:collapse;font-size:14px;margin:12px 0;">
      <tr><td style="padding:6px 0;color:#78716c;">Restaurant</td><td style="padding:6px 0;font-weight:600;text-align:right;">${escapeHtml(restaurantName || "Chef's Chair")}</td></tr>
      <tr><td style="padding:6px 0;color:#78716c;">Order ID</td><td style="padding:6px 0;font-family:monospace;text-align:right;">${escapeHtml(String(order._id))}</td></tr>
      <tr><td style="padding:6px 0;color:#78716c;">Customer</td><td style="padding:6px 0;text-align:right;">${escapeHtml(order.customerName)}</td></tr>
      <tr><td style="padding:6px 0;color:#78716c;">Fulfillment</td><td style="padding:6px 0;text-align:right;">${escapeHtml(order.fulfillment)} · ${escapeHtml(whenText)}</td></tr>
      ${order.deliveryAddress ? `<tr><td style="padding:6px 0;color:#78716c;">Delivery Address</td><td style="padding:6px 0;text-align:right;">${escapeHtml(order.deliveryAddress)}</td></tr>` : ""}
      <tr><td style="padding:6px 0;color:#78716c;">Status</td><td style="padding:6px 0;font-weight:700;text-align:right;">${escapeHtml(order.status)}</td></tr>
      <tr><td style="padding:6px 0;color:#78716c;">Total</td><td style="padding:6px 0;font-weight:700;text-align:right;">${CURRENCY}${order.total}</td></tr>
    </table>
    <p style="margin:10px 0 4px 0;font-size:13px;font-weight:600;color:#44403c;">Items:</p>
    <ul style="margin:0;padding-left:18px;font-size:13px;color:#44403c;">${itemsHtml}</ul>
    ${order.notes ? `<p style="margin:10px 0 0 0;font-size:13px;color:#57534e;"><strong>Notes:</strong> ${escapeHtml(order.notes)}</p>` : ""}
  `;
}

// 3 & 6. Order Confirmation & Order Status Changes
async function sendOrderEmail(order, { restaurantName = "", qr = null, headline = "Order Update", note = "" } = {}) {
  if (!order?.customerEmail) return;
  let name = restaurantName;
  if (!name && order.restaurant) {
    const rest = await Restaurant.findById(order.restaurant).select("name").lean();
    name = rest?.name || "Chef's Chair";
  }
  const html = wrapCard(
    headline,
    `${name} · Order #${String(order._id).slice(-6)}`,
    `${note ? `<p style="margin:0 0 12px 0;font-size:14px;color:#44403c;">${escapeHtml(note)}</p>` : ""}${orderDetailsTable(order, name)}`,
    qr
  );
  return sendEmail({
    to: order.customerEmail,
    subject: `${headline}: ${name} (#${String(order._id).slice(-6)})`,
    html,
    text: `${headline} from ${name}. Order #${String(order._id).slice(-6)}, Total: ${CURRENCY}${order.total}, Status: ${order.status}.`,
    qr,
  });
}

async function sendOwnerOrderAlert(order, { event = "new", restaurant = null, restaurantName = "" } = {}) {
  const restaurantId = order.restaurant?._id || order.restaurant || restaurant?._id;
  let restDoc = restaurant;
  if (!restDoc && restaurantId) {
    restDoc = await Restaurant.findById(restaurantId)
      .populate("owner", "email")
      .select("name owner ownerEmail email")
      .lean();
  }
  const name = restaurantName || restDoc?.name || "Your Restaurant";
  const owners = await resolveOwnerEmails(restaurantId, restDoc);
  if (owners.length === 0) {
    console.warn(`[EmailService] No owner email found for restaurant ${name} (${restaurantId})`);
    return;
  }

  const meta = {
    new: {
      headline: "New Order Received",
      intro: "A customer just placed a new order:",
      subject: `New Order (#${String(order._id).slice(-6)}) for ${name} — ${CURRENCY}${order.total}`,
    },
    updated: {
      headline: "Order Updated by Customer",
      intro: "A customer updated their pending order:",
      subject: `Order Updated (#${String(order._id).slice(-6)}) for ${name} — ${CURRENCY}${order.total}`,
    },
    cancelled: {
      headline: "Order Cancelled by Customer",
      intro: "A customer cancelled their order:",
      subject: `Order Cancelled (#${String(order._id).slice(-6)}) for ${name}`,
    },
  }[event] || {
    headline: "Order Alert",
    intro: "Order activity update:",
    subject: `Order Alert (#${String(order._id).slice(-6)}) for ${name}`,
  };

  const html = wrapCard(
    meta.headline,
    `${name} · ${order.customerName}`,
    `
      <p style="margin:0 0 12px 0;font-size:14px;color:#44403c;">${escapeHtml(meta.intro)}</p>
      ${orderDetailsTable(order, name)}
    `
  );

  await Promise.all(
    owners.map((email) => {
      console.log(`[EmailService] Sending owner order alert (${event}) to: ${email}`);
      return sendEmail({
        to: email,
        subject: meta.subject,
        html,
        text: `${meta.headline} (#${String(order._id).slice(-6)}) from ${order.customerName} (${CURRENCY}${order.total}).`,
      });
    })
  );
}

async function sendOwnerNewOrderAlert(order, restaurantName = "", restaurant = null) {
  return sendOwnerOrderAlert(order, { event: "new", restaurant, restaurantName });
}

// 5. Waitlist Spot Opening
async function sendWaitlistOfferEmail(entry, offerMinutes = 15) {
  if (!entry?.customerEmail) return;
  const html = wrapCard(
    "A Table Just Opened For You!",
    `Chef's Chair · ${entry.date} at ${entry.startTime}`,
    `
      <p style="margin:0 0 12px 0;font-size:14px;color:#44403c;">Hi <strong>${escapeHtml(entry.customerName)}</strong>,</p>
      <p style="margin:0 0 12px 0;font-size:14px;color:#44403c;">
        Great news! Table <strong>${escapeHtml(entry.offeredTableLabel)}</strong> on <strong>${escapeHtml(entry.date)}</strong> at
        <strong>${escapeHtml(entry.startTime)}</strong> (${entry.partySize} guests) is now being held for you.
      </p>
      <p style="margin:0;font-size:14px;color:#92400e;font-weight:600;">
        Please open My Reservations and confirm within ${offerMinutes} minutes before the hold moves to the next guest in line.
      </p>
    `
  );
  return sendEmail({
    to: entry.customerEmail,
    subject: `Waitlist Spot Opened: Table ${entry.offeredTableLabel} on ${entry.date} at ${entry.startTime}`,
    html,
    text: `A table opened for you at Chef's Chair! Table ${entry.offeredTableLabel} on ${entry.date} at ${entry.startTime} is held for ${offerMinutes} minutes.`,
  });
}

module.exports = {
  getOwnerEmail,
  sendEmail,
  sendWelcomeEmail,
  sendReservationEmail,
  sendOwnerNewReservationAlert,
  sendOrderEmail,
  sendOwnerOrderAlert,
  sendOwnerNewOrderAlert,
  sendWaitlistOfferEmail,
};

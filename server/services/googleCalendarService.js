const { google } = require("googleapis");
const CalendarConnection = require("../models/CalendarConnection");

const CALENDAR_SCOPE = "https://www.googleapis.com/auth/calendar.events";

function isOAuthConfigured() {
  return Boolean(
    process.env.GOOGLE_CLIENT_ID &&
      process.env.GOOGLE_CLIENT_SECRET &&
      process.env.GOOGLE_REDIRECT_URI
  );
}

function createOAuth2Client() {
  return new google.auth.OAuth2(
    process.env.GOOGLE_CLIENT_ID,
    process.env.GOOGLE_CLIENT_SECRET,
    process.env.GOOGLE_REDIRECT_URI
  );
}

function getLocalTimezoneOffsetString(dateObj) {
  const offsetMinutes = -dateObj.getTimezoneOffset();
  const sign = offsetMinutes >= 0 ? "+" : "-";
  const abs = Math.abs(offsetMinutes);
  const hh = String(Math.floor(abs / 60)).padStart(2, "0");
  const mm = String(abs % 60).padStart(2, "0");
  return `${sign}${hh}:${mm}`;
}

function toCompactUtcOrLocal(dateStr, hhmm) {
  // Format as YYYYMMDDTHHMMSS for Google Calendar TEMPLATE fallback link
  return `${dateStr.replace(/-/g, "")}T${hhmm.replace(":", "")}00`;
}

function buildOrderDescription(order) {
  const itemLines = (order.items || []).map(
    (i) => `- ${i.quantity}x ${i.name} (${i.price * i.quantity})`
  );
  const planId = order.recurringPlan?._id || order.recurringPlan;
  const lines = [
    `Order ID: ${order._id}`,
    `Delivery Address: ${order.deliveryAddress || "Chef's Chair"}`,
    planId ? `Recurring Delivery Plan: ${planId}` : null,
    "Items:",
    ...itemLines,
    `Total: ${order.total}`,
    order.notes ? `Notes: ${order.notes}` : null,
  ].filter(Boolean);
  return lines.join("\n");
}

function buildFallbackCalendarLink(order, restaurant) {
  const summary = `Chef's Chair Delivery: ${restaurant?.name || "Restaurant"}`;
  const start = toCompactUtcOrLocal(order.scheduledDate, order.slotStartTime);
  const end = toCompactUtcOrLocal(order.scheduledDate, order.slotEndTime);
  const details = buildOrderDescription(order);
  const location = order.deliveryAddress || "Chef's Chair";
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: summary,
    dates: `${start}/${end}`,
    details,
    location,
  });
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

function buildGoogleEventPayload(order, restaurant) {
  const localRef = new Date(`${order.scheduledDate}T${order.slotStartTime}:00`);
  const offset = getLocalTimezoneOffsetString(localRef);
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Dhaka";

  return {
    summary: `Chef's Chair Delivery: ${restaurant?.name || "Restaurant"}`,
    location: order.deliveryAddress || "Chef's Chair",
    description: buildOrderDescription(order),
    start: {
      dateTime: `${order.scheduledDate}T${order.slotStartTime}:00${offset}`,
      timeZone,
    },
    end: {
      dateTime: `${order.scheduledDate}T${order.slotEndTime}:00${offset}`,
      timeZone,
    },
  };
}

async function findConnectionForOrder(order) {
  let conn = await CalendarConnection.findOne({ userId: String(order.customerId) });
  if (!conn && order.customerEmail) {
    conn = await CalendarConnection.findOne({
      email: String(order.customerEmail).trim().toLowerCase(),
    });
  }
  if (!conn || (!conn.accessToken && !conn.refreshToken)) return null;
  return conn;
}

function buildAuthedCalendarClient(connection) {
  const auth = createOAuth2Client();
  auth.setCredentials({
    access_token: connection.accessToken || undefined,
    refresh_token: connection.refreshToken || undefined,
    expiry_date: connection.expiryDate || undefined,
  });
  auth.on("tokens", (tokens) => {
    const update = {};
    if (tokens.access_token) update.accessToken = tokens.access_token;
    if (tokens.refresh_token) update.refreshToken = tokens.refresh_token;
    if (tokens.expiry_date) update.expiryDate = tokens.expiry_date;
    if (Object.keys(update).length > 0) {
      CalendarConnection.updateOne({ _id: connection._id }, { $set: update }).catch(() => {});
    }
  });
  return google.calendar({ version: "v3", auth });
}

function getAuthUrl({ userId, email = "" }) {
  if (!isOAuthConfigured()) {
    return {
      configured: false,
      url: null,
      message:
        "Google Calendar OAuth credentials are not configured in server/.env. Orders still generate a fallback Add-to-Calendar link automatically.",
    };
  }
  const oauth2Client = createOAuth2Client();
  const state = Buffer.from(
    JSON.stringify({ userId: String(userId), email: String(email || "").trim().toLowerCase() })
  ).toString("base64url");

  const url = oauth2Client.generateAuthUrl({
    access_type: "offline",
    prompt: "consent",
    scope: [CALENDAR_SCOPE],
    state,
  });
  return { configured: true, url };
}

async function handleOAuthCallback({ code, state }) {
  if (!isOAuthConfigured()) {
    throw new Error("Google Calendar OAuth is not configured in server/.env");
  }
  let parsedState = { userId: "dev-customer", email: "" };
  if (state) {
    try {
      parsedState = {
        ...parsedState,
        ...JSON.parse(Buffer.from(String(state), "base64url").toString("utf8")),
      };
    } catch {
      // Fallback to default dev-customer if state could not be decoded
    }
  }

  const oauth2Client = createOAuth2Client();
  const { tokens } = await oauth2Client.getToken(code);
  oauth2Client.setCredentials(tokens);

  const updateFields = {
    userId: String(parsedState.userId),
    accessToken: tokens.access_token || "",
    ...(tokens.refresh_token ? { refreshToken: tokens.refresh_token } : {}),
    scope: tokens.scope || CALENDAR_SCOPE,
    tokenType: tokens.token_type || "Bearer",
    expiryDate: tokens.expiry_date || null,
  };
  if (parsedState.email) {
    updateFields.email = parsedState.email;
  }

  const saved = await CalendarConnection.findOneAndUpdate(
    { userId: String(parsedState.userId) },
    { $set: updateFields },
    { new: true, upsert: true }
  );

  return saved;
}

async function getConnectionStatus(userId) {
  const conn = await CalendarConnection.findOne({ userId: String(userId) }).lean();
  const connected = Boolean(conn && (conn.accessToken || conn.refreshToken));
  return {
    connected,
    email: conn?.email || "",
    oauthConfigured: isOAuthConfigured(),
  };
}

async function createDeliveryCalendarEvent(order, restaurant) {
  if (!order || order.deliveryType !== "scheduled" || !order.scheduledDate || !order.slotStartTime) {
    return {
      googleCalendarEventId: null,
      googleCalendarHtmlLink: null,
      calendarSyncStatus: "not_applicable",
    };
  }

  const fallbackLink = buildFallbackCalendarLink(order, restaurant);

  if (!isOAuthConfigured()) {
    console.info(
      `[Calendar Fallback] OAuth not configured; generated Add-to-Calendar template link for order ${order._id}`
    );
    return {
      googleCalendarEventId: null,
      googleCalendarHtmlLink: fallbackLink,
      calendarSyncStatus: "pending_oauth",
    };
  }

  const connection = await findConnectionForOrder(order);
  if (!connection) {
    return {
      googleCalendarEventId: null,
      googleCalendarHtmlLink: fallbackLink,
      calendarSyncStatus: "pending_oauth",
    };
  }

  try {
    const calendar = buildAuthedCalendarClient(connection);
    const res = await calendar.events.insert({
      calendarId: "primary",
      requestBody: buildGoogleEventPayload(order, restaurant),
    });
    return {
      googleCalendarEventId: res.data.id || null,
      googleCalendarHtmlLink: res.data.htmlLink || fallbackLink,
      calendarSyncStatus: "synced",
    };
  } catch (err) {
    console.error("Google Calendar insert failed:", err.message);
    return {
      googleCalendarEventId: null,
      googleCalendarHtmlLink: fallbackLink,
      calendarSyncStatus: "failed",
    };
  }
}

async function updateDeliveryCalendarEvent(order, restaurant) {
  if (!order || order.deliveryType !== "scheduled") {
    return {
      googleCalendarEventId: null,
      googleCalendarHtmlLink: null,
      calendarSyncStatus: "not_applicable",
    };
  }

  // If no Google Calendar event was created yet (e.g. user connected OAuth after confirmation), insert one now
  if (!order.googleCalendarEventId) {
    return createDeliveryCalendarEvent(order, restaurant);
  }

  const fallbackLink = buildFallbackCalendarLink(order, restaurant);

  if (!isOAuthConfigured()) {
    return {
      googleCalendarEventId: order.googleCalendarEventId,
      googleCalendarHtmlLink: fallbackLink,
      calendarSyncStatus: "failed",
    };
  }

  const connection = await findConnectionForOrder(order);
  if (!connection) {
    return {
      googleCalendarEventId: order.googleCalendarEventId,
      googleCalendarHtmlLink: fallbackLink,
      calendarSyncStatus: "pending_oauth",
    };
  }

  try {
    const calendar = buildAuthedCalendarClient(connection);
    const res = await calendar.events.patch({
      calendarId: "primary",
      eventId: order.googleCalendarEventId,
      requestBody: buildGoogleEventPayload(order, restaurant),
    });
    return {
      googleCalendarEventId: res.data.id || order.googleCalendarEventId,
      googleCalendarHtmlLink: res.data.htmlLink || fallbackLink,
      calendarSyncStatus: "synced",
    };
  } catch (err) {
    console.error("Google Calendar update failed:", err.message);
    return {
      googleCalendarEventId: order.googleCalendarEventId,
      googleCalendarHtmlLink: fallbackLink,
      calendarSyncStatus: "failed",
    };
  }
}

async function deleteDeliveryCalendarEvent(order) {
  if (!order) return;
  if (order.googleCalendarEventId && isOAuthConfigured()) {
    try {
      const connection = await findConnectionForOrder(order);
      if (connection) {
        const calendar = buildAuthedCalendarClient(connection);
        await calendar.events.delete({
          calendarId: "primary",
          eventId: order.googleCalendarEventId,
        });
      }
    } catch (err) {
      // 404/410 means already removed; log other errors without blocking cancellation
      if (err?.code !== 404 && err?.code !== 410) {
        console.error("Google Calendar delete failed:", err.message);
      }
    }
  }
}

module.exports = {
  CALENDAR_SCOPE,
  isOAuthConfigured,
  getAuthUrl,
  handleOAuthCallback,
  getConnectionStatus,
  createDeliveryCalendarEvent,
  updateDeliveryCalendarEvent,
  deleteDeliveryCalendarEvent,
  buildFallbackCalendarLink,
};

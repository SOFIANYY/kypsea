import http from "node:http";
import { createHash } from "node:crypto";
import path from "node:path";
import express from "express";
import cors from "cors";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { OAuth2Client } from "google-auth-library";
import { WebSocketServer } from "ws";
import countryToCurrency from "country-to-currency";
import multer from "multer";
import { conversations, messages, photos, pool, ratings, rentals, reviewPhotos, reviews, spotBlocks, spots, users } from "./db.js";
import { mailAccountExists, mailRentalAnswered, mailRentalRequested, mailVerifyEmail } from "./mail.js";
import { chargesEnabled, clientIp, connectOwner, euros, normalizeIban, openPaymentIntent, paymentMatches, paymentsConfigured, paymentsOpen, paymentsTestMode, publishableKey, quoteRental, refundPayment, releaseHeldPayment, retrievePaymentIntent, settlePayment, storedQuote, validIban, verifiedPayment, verifyStripeWebhook } from "./payments.js";
import { stripApiPrefix, websocketPath } from "./http-prefix.js";
import { chatFileExtension, compressPhoto, deletePhotoFile, extensionFor, photoUrl, saveAvatar, saveChatFile, savePhoto, UPLOAD_DIR, writePhoto } from "./storage.js";

const PORT = Number(process.env.PORT || 4000);
const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET) {
  throw new Error("JWT_SECRET is not set in server/.env.");
}

const USERNAME_PATTERN = /^[A-Za-z0-9_.]{3,30}$/;
function googleIds(...values) {
  return values
    .flatMap((value) => String(value || "").split(","))
    .map((id) => id.trim())
    .filter(Boolean);
}

const GOOGLE_WEB_CLIENT_ID = googleIds(process.env.GOOGLE_CLIENT_ID)[0] || null;
const GOOGLE_IOS_CLIENT_ID = String(process.env.GOOGLE_IOS_CLIENT_ID || "").trim() || null;
const GOOGLE_ANDROID_CLIENT_ID = String(process.env.GOOGLE_ANDROID_CLIENT_ID || "").trim() || null;
const GOOGLE_CLIENT_IDS = googleIds(process.env.GOOGLE_CLIENT_ID, GOOGLE_IOS_CLIENT_ID, GOOGLE_ANDROID_CLIENT_ID);
const googleClient = new OAuth2Client();
const APPLE_SERVICES_ID = String(process.env.APPLE_SERVICES_ID || "").trim() || null;
const APPLE_BUNDLE_ID = String(process.env.APPLE_BUNDLE_ID || "app.kypsea.mobile").trim() || null;
// Expo Go's shared audience. Set APPLE_ALLOW_EXPO_GO=true only on a local dev machine.
const APPLE_ALLOW_EXPO_GO = process.env.APPLE_ALLOW_EXPO_GO === "true";
const APPLE_AUDIENCES = [
  ...new Set([APPLE_SERVICES_ID, APPLE_BUNDLE_ID, APPLE_ALLOW_EXPO_GO ? "host.exp.Exponent" : null].filter(Boolean)),
];
const APPLE_JWKS = createRemoteJWKSet(new URL("https://appleid.apple.com/auth/keys"));
const APP_WEB_URL = String(process.env.APP_WEB_URL || "http://localhost:5173").replace(/\/$/, "");
const REVIEW_WINDOW_MS = 14 * 24 * 60 * 60 * 1000;
const PAYMENT_WINDOW_MS = 60 * 60 * 1000;
const RENTAL_START_TOLERANCE_MS = 60 * 60 * 1000;
const MAX_DISPLAY_NAME = 50;
const MAX_BIO = 300;
const MAX_COMMENT = 500;
const MAX_MESSAGE = 2000;
const MAX_PHOTOS = 10;
const MAX_REVIEW_PHOTOS = 3;
const MAX_CHAT_FILES = 5;
const MAX_PHOTO_BYTES = 8 * 1024 * 1024;
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_PHOTO_BYTES, files: MAX_PHOTOS },
  fileFilter: (_req, file, done) => {
    if (extensionFor(file.mimetype)) done(null, true);
    else done(new Error("PHOTO_INVALID"));
  },
});
const chatUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_PHOTO_BYTES, files: MAX_CHAT_FILES },
  fileFilter: (_req, file, done) => {
    if (chatFileExtension(file.mimetype)) done(null, true);
    else done(new Error("FILE_INVALID"));
  },
});
const SPOT_TYPES = ["garage", "underground", "driveway", "courtyard", "outdoor"];

function assertProductionConfig() {
  if (process.env.NODE_ENV !== "production") return;
  const problems = [];
  const trust = String(process.env.TRUST_PROXY || "").trim();
  if (!/^\d+$/.test(trust) || Number(trust) < 1) {
    problems.push("TRUST_PROXY=1, because Cloudflare sits in front of the API");
  }
  if (!String(process.env.APP_WEB_URL || "").startsWith("https://")) {
    problems.push("APP_WEB_URL=https://kypsea.com");
  }
  const publicApi = String(process.env.PUBLIC_API_URL || "").replace(/\/$/, "");
  if (!publicApi.startsWith("https://")) {
    problems.push("PUBLIC_API_URL=https://kypsea.com");
  } else if (publicApi.endsWith("/api")) {
    problems.push("PUBLIC_API_URL without /api — photos are served at /uploads");
  }
  const secret = String(process.env.JWT_SECRET || "");
  if (secret.length < 24 || secret.startsWith("replace-with")) {
    problems.push("JWT_SECRET set to a long random string");
  }
  if (problems.length === 0) return;
  console.error("Production configuration is incomplete:");
  for (const item of problems) console.error(`- ${item}`);
  process.exit(1);
}

assertProductionConfig();

const app = express();
app.use((req, _res, next) => {
  req.url = stripApiPrefix(req.url);
  next();
});
const trustProxy = String(process.env.TRUST_PROXY || "").trim();
if (/^\d+$/.test(trustProxy) && Number(trustProxy) > 0) {
  app.set("trust proxy", Number(trustProxy));
}
app.disable("x-powered-by");
app.use((_req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  if (process.env.NODE_ENV === "production") {
    res.setHeader("Strict-Transport-Security", "max-age=15552000; includeSubDomains");
  }
  next();
});
const allowedOrigins = new Set([APP_WEB_URL]);
if (process.env.NODE_ENV !== "production") {
  allowedOrigins.add("http://localhost:5173");
  allowedOrigins.add("http://127.0.0.1:5173");
}
try {
  const web = new URL(APP_WEB_URL);
  if (web.hostname === "localhost") allowedOrigins.add(`${web.protocol}//127.0.0.1${web.port ? `:${web.port}` : ""}`);
  if (web.hostname === "127.0.0.1") allowedOrigins.add(`${web.protocol}//localhost${web.port ? `:${web.port}` : ""}`);
} catch {
  // APP_WEB_URL stays in the set above.
}
app.use(cors({
  credentials: true,
  origin(origin, callback) {
    if (!origin || allowedOrigins.has(origin)) callback(null, true);
    else callback(null, false);
  },
}));
app.post("/stripe/webhook", express.raw({ type: "application/json" }), async (req, res) => {
  const secret = String(process.env.STRIPE_WEBHOOK_SECRET || "").trim();
  if (!secret) return fail(res, 503, "PAYMENT_UNAVAILABLE");
  const event = verifyStripeWebhook(req.body, req.get("stripe-signature"), secret);
  if (!event) return fail(res, 400, "PAYMENT_INVALID");
  if (event.type === "payment_intent.succeeded") {
    try {
      await confirmPaidIntent(event.data?.object);
    } catch (err) {
      console.error("stripe webhook", err.message);
      return fail(res, 500, "SERVER_ERROR");
    }
  }
  res.json({ received: true });
});
app.use(express.json({ limit: "1mb" }));
const DUMMY_PASSWORD_HASH = "$2b$10$9.bAMx52ciN24I91O9ZLDOtaR8U4MMRKwd2KGn9WzNAnoVQVSYWJq";
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

app.use("/uploads", (req, res, next) => {
  const rel = decodeURIComponent(req.path).replace(/^\/+/, "");
  if (rel.startsWith("chat/")) return fail(res, 401, "AUTH_REQUIRED");
  next();
});
app.use("/uploads", express.static(UPLOAD_DIR, { maxAge: "7d", fallthrough: true }));
app.use("/uploads", (req, res) => {
  const configured = String(process.env.PUBLIC_API_URL || process.env.APP_WEB_URL || "").replace(/\/$/, "");
  let target = null;
  try {
    if (configured.startsWith("https://")) target = new URL(configured);
  } catch {
    target = null;
  }
  const host = String(req.get("host") || "").split(":")[0].replace(/^\[|\]$/g, "");
  const rel = req.path.startsWith("/") ? req.path : `/${req.path}`;
  if (!target || !host || host === target.hostname || rel.includes("..")) {
    return fail(res, 404, "NOT_FOUND");
  }
  return res.redirect(302, `${target.origin}/uploads${rel}`);
});

function fail(res, status, code) {
  return res.status(status).json({ code });
}

function signToken(user) {
  return jwt.sign(
    { sub: user.id, email: user.email, ver: user.token_version ?? 0 },
    JWT_SECRET,
    { expiresIn: "7d" },
  );
}

function signEmailVerify(user) {
  return jwt.sign(
    { purpose: "email-verify", sub: user.id, email: user.email },
    JWT_SECRET,
    { expiresIn: "24h" },
  );
}

function sendVerification(user) {
  const token = signEmailVerify(user);
  const href = `${APP_WEB_URL}/verify-email?token=${encodeURIComponent(token)}`;
  void mailVerifyEmail({ to: user.email, href });
}

const SESSION_COOKIE = "kypsea_session";
const SESSION_MAX_AGE = 7 * 24 * 60 * 60;

function securityLog(event, req, fields = {}) {
  console.log(JSON.stringify({
    ts: new Date().toISOString(),
    kind: "security",
    event,
    ip: clientIp(req),
    ...fields,
  }));
}

function readCookie(req, name) {
  const header = req.headers?.cookie || "";
  for (const part of header.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return decodeURIComponent(rest.join("="));
  }
  return null;
}

function requestToken(req) {
  const header = req.headers.authorization || "";
  if (header.startsWith("Bearer ")) return header.slice(7);
  return readCookie(req, SESSION_COOKIE);
}

function cookieSecure() {
  return process.env.NODE_ENV === "production";
}

function setSessionCookie(res, token) {
  const parts = [
    `${SESSION_COOKIE}=${encodeURIComponent(token)}`,
    "HttpOnly",
    "SameSite=Lax",
    "Path=/",
    `Max-Age=${SESSION_MAX_AGE}`,
  ];
  if (cookieSecure()) parts.push("Secure");
  res.append("Set-Cookie", parts.join("; "));
}

function clearSessionCookie(res) {
  const parts = [`${SESSION_COOKIE}=`, "HttpOnly", "SameSite=Lax", "Path=/", "Max-Age=0"];
  if (cookieSecure()) parts.push("Secure");
  res.append("Set-Cookie", parts.join("; "));
}

function wantsWebSession(req) {
  return req.get("x-kypsea-client") === "web";
}

function rateLimit({ windowMs, max }) {
  const hits = new Map();
  return (req, res, next) => {
    const now = Date.now();
    const key = clientIp(req);
    const recent = (hits.get(key) ?? []).filter((at) => now - at < windowMs);
    if (recent.length >= max) {
      hits.set(key, recent);
      securityLog("auth.rate_limit", req, { path: req.path });
      return fail(res, 429, "TOO_MANY_ATTEMPTS");
    }
    recent.push(now);
    hits.set(key, recent);
    next();
  };
}

const authLimit = rateLimit({ windowMs: 15 * 60 * 1000, max: 20 });

async function userFromToken(token) {
  const payload = jwt.verify(token || "", JWT_SECRET);
  if (payload.purpose) throw new Error("not a session");
  const user = await users.findById(payload.sub);
  if (!user) return null;
  if ((payload.ver ?? 0) !== (user.token_version ?? 0)) throw new Error("revoked");
  return user;
}

async function optionalAuth(req, _res, next) {
  const token = requestToken(req);
  if (!token) return next();
  try {
    const user = await userFromToken(token);
    if (user?.email_verified_at) req.user = user;
  } catch {
    // A public listing stays available when the session cookie is stale.
  }
  next();
}

async function auth(req, res, next) {
  const token = requestToken(req);
  if (!token) {
    return fail(res, 401, "AUTH_REQUIRED");
  }
  let user;
  try {
    user = await userFromToken(token);
  } catch {
    return fail(res, 401, "SESSION_EXPIRED");
  }
  if (!user) {
    return fail(res, 401, "ACCOUNT_NOT_FOUND");
  }
  if (!user.email_verified_at) {
    return fail(res, 403, "EMAIL_NOT_VERIFIED");
  }
  req.user = user;
  next();
}

function publicAvatar(req, value) {
  if (!value) return null;
  if (value.startsWith("http://") || value.startsWith("https://")) return value;
  return photoUrl(req, value);
}

function storedFilename(value) {
  return value && !String(value).startsWith("http") ? value : null;
}

function publicUser(req, user) {
  return {
    id: user.id,
    email: user.email,
    username: user.username,
    displayName: user.display_name,
    bio: user.bio ?? "",
    avatarUrl: publicAvatar(req, user.avatar_url),
  };
}

function approximatePoint(id, lat, lng) {
  const hash = createHash("sha256").update(`kypsea-spot-${id}`).digest();
  const angle = (hash.readUInt16BE(0) / 65535) * 2 * Math.PI;
  const meters = 80 + (hash.readUInt16BE(2) / 65535) * 70;
  const latitude = Number(lat);
  const longitude = Number(lng);
  return {
    lat: latitude + (meters * Math.cos(angle)) / 111320,
    lng: longitude + (meters * Math.sin(angle)) / (111320 * (Math.cos((latitude * Math.PI) / 180) || 1e-6)),
  };
}

function publicSpot(req, spot, revealed = false) {
  const exact = req.user?.id === spot.owner_id || revealed;
  const point = exact ? { lat: spot.lat, lng: spot.lng } : approximatePoint(spot.id, spot.lat, spot.lng);
  return {
    id: spot.id,
    ownerId: spot.owner_id,
    ownerName: spot.owner_name,
    ownerRating: spot.owner_rating,
    ownerRatingCount: spot.owner_rating_count,
    title: spot.title,
    description: spot.description,
    address: exact ? spot.address : "",
    postalCode: exact ? spot.postal_code : "",
    city: spot.city,
    countryCode: spot.country_code,
    lat: point.lat,
    lng: point.lng,
    locationExact: exact,
    pricePerHour: spot.price_per_hour,
    pricePerDay: spot.price_per_day,
    currency: spot.currency,
    spotType: spot.spot_type,
    isCovered: spot.is_covered,
    hasEvCharging: spot.has_ev_charging,
    maxHeightM: spot.max_height_m,
    availability: spot.availability,
    available: spot.is_available,
    payoutsReady: Boolean(spot.owner_payouts_ready),
    photos: (spot.photos ?? []).map((photo) => ({ id: photo.id, url: photoUrl(req, photo.filename) })),
  };
}

function publicConversation(req, row) {
  return {
    id: row.id,
    otherId: row.other_id,
    otherName: row.other_name,
    otherAvatarUrl: publicAvatar(req, row.other_avatar_url),
    unread: row.unread,
    updatedAt: row.last_message_at ?? row.created_at,
    lastMessage: row.last_id
      ? {
          id: row.last_id,
          senderId: row.last_sender_id,
          kind: row.last_kind,
          body: row.last_body,
          rentalStatus: row.last_rental_status,
          spotTitle: row.last_spot_title,
          createdAt: row.last_created_at,
          attachments: publicAttachments(row.last_attachments, row.id),
        }
      : null,
  };
}

function reviewWindowEnd(rental) {
  return new Date(rental.ends_at).getTime() + REVIEW_WINDOW_MS;
}

function publicRental(row, userId) {
  const now = Date.now();
  const ended = new Date(row.ends_at).getTime() <= now;
  const isOwner = row.owner_id === userId;
  return {
    id: row.id,
    conversationId: row.conversation_id,
    spotId: row.spot_id,
    spotTitle: row.spot_title,
    spotAddress: isOwner || row.status === "confirmed"
      ? [row.spot_address, row.spot_postal_code, row.spot_city].filter(Boolean).join(", ")
      : (row.spot_city || ""),
    otherId: isOwner ? row.renter_id : row.owner_id,
    otherName: isOwner ? row.renter_name : row.owner_name,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    status: row.status,
    payBy: row.status === "awaiting_payment" && row.accepted_at
      ? new Date(new Date(row.accepted_at).getTime() + PAYMENT_WINDOW_MS).toISOString()
      : null,
    role: isOwner ? "owner" : "renter",
    reviewed: row.reviewed,
    canReview: row.status === "confirmed" && ended && now <= reviewWindowEnd(row) && !row.reviewed,
  };
}

function publicRating(rows, role) {
  const row = rows.find((item) => item.role === role);
  return row ? { average: row.average, count: row.count } : null;
}

function publicReview(req, row) {
  return {
    id: row.id,
    rating: row.rating,
    comment: row.comment,
    createdAt: row.created_at,
    revieweeRole: row.reviewee_role,
    reviewerId: row.reviewer_id,
    reviewerName: row.reviewer_name,
    photos: (row.photos ?? []).map((photo) => ({ id: photo.id, url: photoUrl(req, photo.filename) })),
  };
}

function publicProfile(req, user, ratingRows) {
  return {
    id: user.id,
    username: user.username,
    displayName: user.display_name,
    bio: user.bio,
    avatarUrl: publicAvatar(req, user.avatar_url),
    memberSince: user.created_at,
    spotCount: user.spot_count,
    ratings: { owner: publicRating(ratingRows, "owner"), renter: publicRating(ratingRows, "renter") },
  };
}

function publicAttachments(list, conversationId) {
  if (!Array.isArray(list)) return [];
  return list.map((item) => {
    const filename = String(item.filename || "");
    const url = filename.startsWith("chat/")
      ? `/conversations/${conversationId}/files/${item.id}`
      : `/uploads/${filename}`;
    return {
      id: item.id,
      url,
      name: item.original_name ?? item.name,
      mimeType: item.mime_type ?? item.mimeType,
      sizeBytes: Number(item.size_bytes ?? item.sizeBytes ?? 0),
    };
  });
}

function publicMessage(row) {
  return {
    id: row.id,
    conversationId: row.conversation_id,
    senderId: row.sender_id,
    kind: row.kind,
    body: row.body,
    spotId: row.spot_id,
    spotTitle: row.spot_title,
    rentalId: row.rental_id,
    rentalStatus: row.rental_status,
    createdAt: row.created_at,
    attachments: publicAttachments(row.attachments, row.conversation_id),
  };
}

function optionalPositive(value) {
  if (value === undefined || value === null || value === "") return null;
  const number = Number(value);
  return number > 0 ? number : NaN;
}

function parseSpotInput(body = {}) {
  const countryCode = String(body.countryCode || "").trim().toUpperCase();
  const spot = {
    countryCode,
    currency: countryToCurrency[countryCode],
    title: String(body.title || "").trim(),
    description: String(body.description || "").trim(),
    address: String(body.address || "").trim(),
    postalCode: String(body.postalCode || "").trim(),
    city: String(body.city || "").trim(),
    lat: Number(body.lat),
    lng: Number(body.lng),
    pricePerHour: optionalPositive(body.pricePerHour),
    pricePerDay: optionalPositive(body.pricePerDay),
    spotType: SPOT_TYPES.includes(body.spotType) ? body.spotType : "outdoor",
    isCovered: Boolean(body.isCovered),
    hasEvCharging: Boolean(body.hasEvCharging),
    maxHeightM: optionalPositive(body.maxHeightM),
    availability: String(body.availability || "").trim(),
  };

  if (!spot.title || !spot.address) return { error: "SPOT_TITLE_ADDRESS_REQUIRED" };
  if (!Number.isFinite(spot.lat) || !Number.isFinite(spot.lng)) return { error: "SPOT_LOCATION_REQUIRED" };
  if (!spot.currency) return { error: "SPOT_COUNTRY_INVALID" };
  if (Number.isNaN(spot.pricePerHour) || Number.isNaN(spot.pricePerDay)) return { error: "SPOT_PRICE_INVALID" };
  if (spot.pricePerHour === null && spot.pricePerDay === null) return { error: "SPOT_PRICE_REQUIRED" };
  if (Number.isNaN(spot.maxHeightM)) return { error: "SPOT_HEIGHT_INVALID" };
  return { spot };
}

app.get("/health", async (_req, res) => {
  await pool.query("SELECT 1");
  res.json({ ok: true, database: "postgres" });
});

app.post("/auth/register", authLimit, async (req, res) => {
  const email = String(req.body?.email || "").trim().toLowerCase();
  const password = String(req.body?.password || "");
  const username = String(req.body?.username || "").trim();
  const displayName = String(req.body?.displayName || "").trim() || username;

  if (!email || !password || !username) {
    return fail(res, 400, "REGISTER_FIELDS_REQUIRED");
  }
  if (!EMAIL_PATTERN.test(email)) {
    return fail(res, 400, "EMAIL_INVALID");
  }
  if (!USERNAME_PATTERN.test(username)) {
    return fail(res, 400, "USERNAME_INVALID");
  }
  if (password.length < 8) {
    return fail(res, 400, "PASSWORD_TOO_SHORT");
  }
  const passwordHash = await bcrypt.hash(password, 10);
  const existing = await users.findByEmail(email);
  if (existing) {
    if (existing.password_hash && !existing.email_verified_at) sendVerification(existing);
    else void mailAccountExists({ to: existing.email });
    securityLog("auth.register.existing", req, { userId: existing.id });
    return res.status(201).json({ needsVerification: true, email });
  }
  if (await users.findByUsername(username)) {
    return fail(res, 409, "USERNAME_TAKEN");
  }

  let user;
  try {
    user = await users.create(email, username, passwordHash, displayName);
  } catch (err) {
    if (err?.code === "23505" && err.constraint === "users_email_key") {
      return res.status(201).json({ needsVerification: true, email });
    }
    if (err?.code === "23505" && err.constraint === "users_username_key") {
      return fail(res, 409, "USERNAME_TAKEN");
    }
    throw err;
  }
  sendVerification(user);
  securityLog("auth.register.created", req, { userId: user.id });
  res.status(201).json({ needsVerification: true, email: user.email });
});

app.post("/auth/verify-email", authLimit, async (req, res) => {
  let payload;
  try {
    payload = jwt.verify(String(req.body?.token || ""), JWT_SECRET);
  } catch {
    securityLog("auth.verify.failure", req, {});
    return fail(res, 401, "VERIFY_EMAIL_INVALID");
  }
  if (payload.purpose !== "email-verify" || !payload.sub) {
    return fail(res, 401, "VERIFY_EMAIL_INVALID");
  }
  const user = await users.markEmailVerified(payload.sub);
  if (!user || user.email !== String(payload.email || "").toLowerCase()) {
    return fail(res, 401, "VERIFY_EMAIL_INVALID");
  }
  sendSession(req, res, user);
});

app.post("/auth/resend-verification", authLimit, async (req, res) => {
  const email = String(req.body?.email || "").trim().toLowerCase();
  const user = EMAIL_PATTERN.test(email) ? await users.findByEmail(email) : null;
  if (user?.password_hash && !user.email_verified_at) sendVerification(user);
  res.json({ ok: true });
});

app.post("/auth/login", authLimit, async (req, res) => {
  const identifier = String(req.body?.identifier ?? req.body?.email ?? "").trim();
  const password = String(req.body?.password || "");
  const user = identifier ? await users.findByLogin(identifier) : null;
  const matches = await bcrypt.compare(password, user?.password_hash || DUMMY_PASSWORD_HASH);
  if (!user?.password_hash || !matches) {
    securityLog("auth.login.failure", req, { userId: user?.id ?? null });
    return fail(res, 401, "INVALID_CREDENTIALS");
  }
  if (!user.email_verified_at) {
    securityLog("auth.login.unverified", req, { userId: user.id });
    return fail(res, 403, "EMAIL_NOT_VERIFIED");
  }
  securityLog("auth.login.success", req, { userId: user.id });
  sendSession(req, res, user);
});

app.post("/auth/logout", auth, async (req, res) => {
  await users.bumpTokenVersion(req.user.id);
  clearSessionCookie(res);
  securityLog("auth.logout", req, { userId: req.user.id });
  res.json({ ok: true });
});

function suggestUsername(email) {
  const local = String(email).split("@")[0] || "";
  let name = local.replace(/[^A-Za-z0-9_.]/g, "").slice(0, 30);
  if (name.length < 3) name = `${name}user`.slice(0, 30);
  return name;
}

function googlePicture(value) {
  return typeof value === "string" && value.startsWith("https://") && value.length <= 500 ? value : null;
}

async function verifyGoogleCredential(credential) {
  if (!GOOGLE_CLIENT_IDS.length) return { error: "GOOGLE_UNAVAILABLE" };
  if (!credential) return { error: "GOOGLE_TOKEN_INVALID" };
  try {
    const ticket = await googleClient.verifyIdToken({
      idToken: credential,
      audience: GOOGLE_CLIENT_IDS,
    });
    const payload = ticket.getPayload();
    const verified = payload?.email_verified === true || payload?.email_verified === "true";
    if (!payload?.sub || !payload.email) return { error: "GOOGLE_TOKEN_INVALID" };
    if (!verified) return { error: "GOOGLE_EMAIL_UNVERIFIED" };
    return {
      googleSub: payload.sub,
      email: String(payload.email).trim().toLowerCase(),
      name: String(payload.name || "").trim().slice(0, MAX_DISPLAY_NAME),
      picture: googlePicture(payload.picture),
    };
  } catch {
    return { error: "GOOGLE_TOKEN_INVALID" };
  }
}

function signGoogleSignup(identity) {
  return jwt.sign(
    {
      purpose: "google-signup",
      googleSub: identity.googleSub,
      email: identity.email,
      name: identity.name,
      picture: identity.picture,
    },
    JWT_SECRET,
    { expiresIn: "15m" }
  );
}

function readGoogleSignup(token) {
  try {
    const payload = jwt.verify(String(token || ""), JWT_SECRET);
    if (payload.purpose !== "google-signup" || !payload.googleSub || !payload.email) return null;
    return {
      googleSub: String(payload.googleSub),
      email: String(payload.email).trim().toLowerCase(),
      name: String(payload.name || "").trim().slice(0, MAX_DISPLAY_NAME),
      picture: googlePicture(payload.picture),
    };
  } catch {
    return null;
  }
}

function sendSession(req, res, user, status = 200) {
  const token = signToken(user);
  if (wantsWebSession(req)) {
    setSessionCookie(res, token);
    return res.status(status).json({ user: publicUser(req, user) });
  }
  return res.status(status).json({ token, user: publicUser(req, user) });
}

async function linkOrReject(req, res, account, identity) {
  if (account.google_sub && account.google_sub !== identity.googleSub) {
    fail(res, 409, "GOOGLE_ACCOUNT_MISMATCH");
    return true;
  }
  if (!account.google_sub && account.password_hash) {
    if (!account.email_verified_at) {
      const claimed = await users.claimUnverified(account.id, {
        googleSub: identity.googleSub,
        avatarUrl: identity.picture,
      });
      if (!claimed) {
        fail(res, 409, "GOOGLE_ACCOUNT_MISMATCH");
        return true;
      }
      sendSession(req, res, claimed);
      return true;
    }
    fail(res, 409, "GOOGLE_ACCOUNT_EXISTS");
    return true;
  }
  const linked = account.google_sub
    ? account
    : await users.linkGoogle(account.id, identity.googleSub, identity.picture);
  if (!linked) {
    fail(res, 409, "GOOGLE_ACCOUNT_MISMATCH");
    return true;
  }
  sendSession(req, res, linked);
  return true;
}

app.get("/auth/google/config", (_req, res) => {
  res.json({
    clientId: GOOGLE_WEB_CLIENT_ID,
    iosClientId: GOOGLE_IOS_CLIENT_ID,
    androidClientId: GOOGLE_ANDROID_CLIENT_ID,
  });
});

app.post("/auth/google", authLimit, async (req, res) => {
  const identity = await verifyGoogleCredential(String(req.body?.credential || ""));
  if (identity.error) return fail(res, identity.error === "GOOGLE_UNAVAILABLE" ? 503 : 401, identity.error);

  const known = await users.findByGoogleSub(identity.googleSub);
  if (known) return sendSession(req, res, known);

  const byEmail = await users.findByEmail(identity.email);
  if (byEmail) return linkOrReject(req, res, byEmail, identity);

  res.json({
    needsUsername: true,
    signupToken: signGoogleSignup(identity),
    email: identity.email,
    suggestedUsername: suggestUsername(identity.email),
  });
});

app.post("/auth/google/username", authLimit, async (req, res) => {
  const identity = readGoogleSignup(req.body?.signupToken);
  if (!identity) return fail(res, 401, "GOOGLE_SIGNUP_EXPIRED");

  const username = String(req.body?.username || "").trim();
  if (!USERNAME_PATTERN.test(username)) return fail(res, 400, "USERNAME_INVALID");

  const known = await users.findByGoogleSub(identity.googleSub);
  if (known) return sendSession(req, res, known);

  const byEmail = await users.findByEmail(identity.email);
  if (byEmail) return linkOrReject(req, res, byEmail, identity);

  if (await users.findByUsername(username)) return fail(res, 409, "USERNAME_TAKEN");

  try {
    const user = await users.createGoogle(
      identity.email,
      username,
      identity.name || username,
      identity.googleSub,
      identity.picture
    );
    return sendSession(req, res, user, 201);
  } catch (err) {
    if (err?.code !== "23505") throw err;
    if (err.constraint === "users_username_key") return fail(res, 409, "USERNAME_TAKEN");
    const raced = (await users.findByGoogleSub(identity.googleSub)) || (await users.findByEmail(identity.email));
    if (!raced) throw err;
    return linkOrReject(req, res, raced, identity);
  }
});

async function verifyAppleCredential(idToken, nonce) {
  if (!APPLE_AUDIENCES.length) return { error: "APPLE_UNAVAILABLE" };
  if (!idToken) return { error: "APPLE_TOKEN_INVALID" };
  try {
    const { payload } = await jwtVerify(String(idToken), APPLE_JWKS, {
      issuer: "https://appleid.apple.com",
      audience: APPLE_AUDIENCES,
    });
    if (!payload?.sub) return { error: "APPLE_TOKEN_INVALID" };
    if (nonce) {
      const expected = createHash("sha256").update(String(nonce)).digest("hex");
      if (payload.nonce !== expected) return { error: "APPLE_TOKEN_INVALID" };
    }
    const email = payload.email ? String(payload.email).trim().toLowerCase() : null;
    const verified = payload.email_verified === true || payload.email_verified === "true";
    if (email && !verified) return { error: "APPLE_EMAIL_UNVERIFIED" };
    return {
      appleSub: String(payload.sub),
      email,
      name: "",
    };
  } catch (err) {
    console.error("apple verify", err.code || err.message);
    return { error: "APPLE_TOKEN_INVALID" };
  }
}

function appleDisplayName(bodyName, email) {
  const first = String(bodyName?.firstName || "").trim();
  const last = String(bodyName?.lastName || "").trim();
  const full = `${first} ${last}`.trim().slice(0, MAX_DISPLAY_NAME);
  if (full) return full;
  if (email) return suggestUsername(email);
  return "user";
}

function signAppleSignup(identity) {
  return jwt.sign(
    {
      purpose: "apple-signup",
      appleSub: identity.appleSub,
      email: identity.email,
      name: identity.name,
    },
    JWT_SECRET,
    { expiresIn: "15m" }
  );
}

function readAppleSignup(token) {
  try {
    const payload = jwt.verify(String(token || ""), JWT_SECRET);
    if (payload.purpose !== "apple-signup" || !payload.appleSub || !payload.email) return null;
    return {
      appleSub: String(payload.appleSub),
      email: String(payload.email).trim().toLowerCase(),
      name: String(payload.name || "").trim().slice(0, MAX_DISPLAY_NAME),
    };
  } catch {
    return null;
  }
}

async function linkOrRejectApple(req, res, account, identity) {
  if (account.apple_sub && account.apple_sub !== identity.appleSub) {
    fail(res, 409, "APPLE_ACCOUNT_MISMATCH");
    return true;
  }
  if (!account.apple_sub && account.password_hash) {
    if (!account.email_verified_at) {
      const claimed = await users.claimUnverified(account.id, { appleSub: identity.appleSub });
      if (!claimed) {
        fail(res, 409, "APPLE_ACCOUNT_MISMATCH");
        return true;
      }
      sendSession(req, res, claimed);
      return true;
    }
    fail(res, 409, "APPLE_ACCOUNT_EXISTS");
    return true;
  }
  const linked = account.apple_sub ? account : await users.linkApple(account.id, identity.appleSub);
  if (!linked) {
    fail(res, 409, "APPLE_ACCOUNT_MISMATCH");
    return true;
  }
  sendSession(req, res, linked);
  return true;
}

app.get("/auth/apple/config", (_req, res) => {
  res.json({
    clientId: APPLE_SERVICES_ID,
    redirectUri: `${APP_WEB_URL}/login`,
  });
});

app.post("/auth/apple", authLimit, async (req, res) => {
  const identity = await verifyAppleCredential(String(req.body?.idToken || ""), req.body?.nonce);
  if (identity.error) return fail(res, identity.error === "APPLE_UNAVAILABLE" ? 503 : 401, identity.error);

  identity.name = appleDisplayName(req.body?.fullName, identity.email);

  const known = await users.findByAppleSub(identity.appleSub);
  if (known) return sendSession(req, res, known);

  if (!identity.email) return fail(res, 401, "APPLE_EMAIL_MISSING");

  const byEmail = await users.findByEmail(identity.email);
  if (byEmail) return linkOrRejectApple(req, res, byEmail, identity);

  res.json({
    needsUsername: true,
    signupToken: signAppleSignup(identity),
    email: identity.email,
    suggestedUsername: suggestUsername(identity.email),
  });
});

app.post("/auth/apple/username", authLimit, async (req, res) => {
  const identity = readAppleSignup(req.body?.signupToken);
  if (!identity) return fail(res, 401, "APPLE_SIGNUP_EXPIRED");

  const username = String(req.body?.username || "").trim();
  if (!USERNAME_PATTERN.test(username)) return fail(res, 400, "USERNAME_INVALID");

  const known = await users.findByAppleSub(identity.appleSub);
  if (known) return sendSession(req, res, known);

  const byEmail = await users.findByEmail(identity.email);
  if (byEmail) return linkOrRejectApple(req, res, byEmail, identity);

  if (await users.findByUsername(username)) return fail(res, 409, "USERNAME_TAKEN");

  try {
    const user = await users.createApple(identity.email, username, identity.name || username, identity.appleSub);
    return sendSession(req, res, user, 201);
  } catch (err) {
    if (err?.code !== "23505") throw err;
    if (err.constraint === "users_username_key") return fail(res, 409, "USERNAME_TAKEN");
    const raced = (await users.findByAppleSub(identity.appleSub)) || (await users.findByEmail(identity.email));
    if (!raced) throw err;
    return linkOrRejectApple(req, res, raced, identity);
  }
});

app.get("/me", auth, (req, res) => {
  res.json({ user: publicUser(req, req.user) });
});

async function ownerReadyToCharge(owner) {
  if (!owner?.stripe_account_id) return false;
  if (owner.payouts_ready) return true;
  if (!paymentsConfigured()) return false;
  const ready = await chargesEnabled(owner.stripe_account_id);
  if (ready) await users.setPayout(owner.id, owner.stripe_account_id, true);
  return ready;
}

function parseLivePayout(body, country) {
  if (paymentsTestMode()) return { termsAccepted: true };
  const phone = String(body?.phone || "").replace(/[\s-]/g, "");
  if (!/^\+[1-9]\d{7,14}$/.test(phone)) return { error: "PAYOUT_IDENTITY_REQUIRED" };
  const year = Number(body?.birthYear);
  const month = Number(body?.birthMonth);
  const day = Number(body?.birthDay);
  const dob = new Date(Date.UTC(year, month - 1, day));
  const realDate = dob.getUTCFullYear() === year && dob.getUTCMonth() === month - 1 && dob.getUTCDate() === day;
  const ageYears = (Date.now() - dob.getTime()) / (365.25 * 24 * 60 * 60 * 1000);
  if (!realDate || ageYears < 18 || ageYears > 120) return { error: "PAYOUT_IDENTITY_REQUIRED" };
  const line1 = String(body?.address || "").trim();
  const city = String(body?.city || "").trim();
  const postalCode = String(body?.postalCode || "").trim();
  if (!line1 || line1.length > 200 || !city || city.length > 80 || !postalCode || postalCode.length > 16) {
    return { error: "PAYOUT_IDENTITY_REQUIRED" };
  }
  if (body?.termsAccepted !== true) return { error: "PAYOUT_TERMS_REQUIRED" };
  return {
    phone,
    dateOfBirth: { day, month, year },
    address: { line1, city, postal_code: postalCode, country },
    termsAccepted: true,
  };
}

app.get("/me/payout", auth, async (req, res) => {
  const payout = await users.payout(req.user.id);
  res.json({ ready: await ownerReadyToCharge(payout), testMode: paymentsTestMode() });
});

app.post("/me/payout", auth, async (req, res) => {
  const firstName = String(req.body?.firstName || "").trim();
  const lastName = String(req.body?.lastName || "").trim();
  const iban = normalizeIban(req.body?.iban);
  if (!firstName || !lastName || firstName.length > 50 || lastName.length > 50) {
    return fail(res, 400, "PAYOUT_FIELDS_REQUIRED");
  }
  if (!validIban(iban)) {
    return fail(res, 400, "IBAN_INVALID");
  }
  const identity = parseLivePayout(req.body, iban.slice(0, 2));
  if (identity.error) return fail(res, 400, identity.error);
  const payout = await users.payout(req.user.id);
  try {
    const connected = await connectOwner(
      { ...payout, email: req.user.email },
      { firstName, lastName, iban, ...identity },
      clientIp(req),
    );
    await users.setPayout(req.user.id, connected.accountId, connected.ready);
    if (!connected.ready) {
      return fail(res, 422, "PAYOUT_INCOMPLETE");
    }
    res.json({ ready: true });
  } catch (err) {
    const message = String(err?.message || "");
    const known = typeof err?.code === "string" && err.code === err.code.toUpperCase() ? err.code : null;
    const code = message.includes("platform-profile") || message.includes("managing losses")
      ? "PAYOUT_PLATFORM_SETUP"
      : known || "PAYOUT_FAILED";
    if (code === "PAYOUT_FAILED" || code === "PAYOUT_PLATFORM_SETUP") console.error("stripe payout", message);
    return fail(res, code === "PAYMENT_UNAVAILABLE" ? 503 : 400, code);
  }
});

app.patch("/me", auth, async (req, res) => {
  const displayName = String(req.body?.displayName ?? req.user.display_name).trim();
  const bio = String(req.body?.bio ?? req.user.bio ?? "").trim();
  if (!displayName || displayName.length > MAX_DISPLAY_NAME || bio.length > MAX_BIO) {
    return fail(res, 400, "PROFILE_INVALID");
  }
  const user = await users.update(req.user.id, { displayName, bio });
  res.json({ user: publicUser(req, user) });
});

app.post("/me/avatar", auth, (req, res, next) => {
  upload.single("photo")(req, res, (err) => {
    if (err) {
      console.error("photo upload", err);
      return fail(res, 400, err.code === "LIMIT_FILE_SIZE" ? "PHOTO_TOO_LARGE" : "PHOTO_INVALID");
    }
    next();
  });
}, async (req, res) => {
  if (!req.file) {
    return fail(res, 400, "PHOTO_REQUIRED");
  }
  const filename = await saveAvatar(req.user.id, req.file.buffer);
  if (!filename) {
    return fail(res, 400, "PHOTO_INVALID");
  }
  const previous = storedFilename(req.user.avatar_url);
  const user = await users.setAvatar(req.user.id, filename);
  if (previous) await deletePhotoFile(previous);
  res.status(201).json({ user: publicUser(req, user) });
});

app.delete("/me/avatar", auth, async (req, res) => {
  const previous = storedFilename(req.user.avatar_url);
  const user = await users.setAvatar(req.user.id, null);
  if (previous) await deletePhotoFile(previous);
  res.json({ user: publicUser(req, user) });
});

app.get("/me/bookings", auth, async (req, res) => {
  const [ownedSpots, rows] = await Promise.all([spots.ownedBy(req.user.id), rentals.forUser(req.user.id)]);
  const all = rows.map((row) => publicRental(row, req.user.id));
  res.json({
    owned: ownedSpots.map((spot) => ({
      spot: publicSpot(req, spot),
      rentals: all.filter((rental) => rental.role === "owner" && rental.spotId === spot.id),
    })),
    rented: all.filter((rental) => rental.role === "renter"),
  });
});

app.get("/users/:id", async (req, res) => {
  const id = Number(req.params.id);
  const user = Number.isInteger(id) ? await users.profile(id) : null;
  if (!user) {
    return fail(res, 404, "USER_NOT_FOUND");
  }
  res.json({ profile: publicProfile(req, user, await ratings.forUser(id)) });
});

async function revealedSpotIds(req, spotIds) {
  if (!req.user || spotIds.length === 0) return new Set();
  const ids = await rentals.confirmedSpotIds(req.user.id, spotIds);
  return new Set(ids);
}

app.get("/users/:id/spots", optionalAuth, async (req, res) => {
  const id = Number(req.params.id);
  const user = Number.isInteger(id) ? await users.profile(id) : null;
  if (!user) {
    return fail(res, 404, "USER_NOT_FOUND");
  }
  const rows = (await spots.ownedBy(id)).filter((spot) => spot.is_available);
  const revealed = await revealedSpotIds(req, rows.map((spot) => spot.id));
  res.json({
    spots: rows.map((spot) => publicSpot(req, spot, revealed.has(spot.id))),
  });
});

app.get("/users/:id/reviews", async (req, res) => {
  const id = Number(req.params.id);
  const role = req.query.role;
  if (!Number.isInteger(id) || !["owner", "renter"].includes(role)) {
    return fail(res, 400, "REVIEWS_QUERY_INVALID");
  }
  const rows = await reviews.visibleFor(id, role);
  res.json({ reviews: rows.map((row) => publicReview(req, row)) });
});

const PHOTON_URL = "https://photon.komoot.io/api/";
const BAN_URL = "https://api-adresse.data.gouv.fr/search/";
const BE_URL = "https://geo.api.vlaanderen.be/geolocation/v4/Location";
const LU_URL = "https://apiv4.geoportail.lu/geocode/search";
const PHOTON_LANGUAGES = ["fr", "en", "de"];
const placeCache = new Map();
const PLACE_CACHE_SIZE = 300;

function frenchStreetQuery(query) {
  return /\d/.test(query) && /[a-zà-ÿ]/i.test(query);
}

function placeFromBan(feature) {
  const p = feature.properties ?? {};
  const [lng, lat] = feature.geometry?.coordinates ?? [];
  const street = [p.housenumber, p.street].filter(Boolean).join(" ");
  const label = p.name || street || p.city || p.label;
  const city = p.city || "";
  const locality = [p.postcode, city && city !== label ? city : null].filter(Boolean).join(" ");
  return {
    id: String(p.id || p.banId || label),
    label,
    sublabel: [locality, "France"].filter(Boolean).join(", "),
    latitude: lat,
    longitude: lng,
    address: street || p.name || label || "",
    postalCode: p.postcode || "",
    city,
    countryCode: "FR",
  };
}

async function searchFrenchAddresses(query, lat, lng) {
  const params = new URLSearchParams({ q: query, limit: "6" });
  if (Number.isFinite(lat) && Number.isFinite(lng)) {
    params.set("lat", lat.toFixed(2));
    params.set("lon", lng.toFixed(2));
  }
  const response = await fetch(`${BAN_URL}?${params}`, {
    headers: { "User-Agent": "Kypsea/1.0 (https://kypsea.com)" },
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw new Error(`BAN ${response.status}`);
  const data = await response.json();
  return (data.features ?? [])
    .filter((feature) => feature.properties?.type === "housenumber" && Number(feature.properties?.score) >= 0.5)
    .map(placeFromBan)
    .filter((place) => place.label && Number.isFinite(place.latitude) && Number.isFinite(place.longitude));
}

function placeTokens(value) {
  return String(value || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length > 2 || /^\d/.test(token));
}

function rankPlaces(query, places) {
  const tokens = new Set(placeTokens(query));
  const number = (query.match(/\d+[a-z]*/i) || [""])[0].toLowerCase();
  const named = {
    BE: /\b(belgique|belgium|belgie|bruxelles|brussel|liege|anvers|antwerpen|gand|gent|charleroi|namur|mons)\b/i.test(query),
    LU: /\b(luxembourg|letzebuerg|lëtzebuerg)\b/i.test(query) || /\bL-?\d{4}\b/i.test(query),
    FR: /\bfrance\b/i.test(query) || /\b\d{5}\b/.test(query),
  };
  return places
    .map((place) => {
      const text = new Set(placeTokens(`${place.label} ${place.address} ${place.city} ${place.postalCode} ${place.sublabel}`));
      let score = 0;
      for (const token of tokens) if (text.has(token)) score += 1;
      const house = String(place.address || place.label).toLowerCase();
      if (number && house.startsWith(number)) score += 4;
      if (placeTokens(place.city).some((token) => tokens.has(token))) score += 2;
      if (named[place.countryCode]) score += 3;
      return { place, score };
    })
    .sort((a, b) => b.score - a.score)
    .map((item) => item.place);
}

function dedupePlaces(places) {
  const seen = new Set();
  return places.filter((place) => {
    if (!place.label || !Number.isFinite(place.latitude) || !Number.isFinite(place.longitude)) return false;
    const key = `${place.label}|${Math.round(place.latitude * 10000)}|${Math.round(place.longitude * 10000)}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

async function searchBelgium(query) {
  const params = new URLSearchParams({ q: query, c: "6" });
  const response = await fetch(`${BE_URL}?${params}`, {
    headers: { "User-Agent": "Kypsea/1.0 (https://kypsea.com)" },
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw new Error(`Belgium ${response.status}`);
  const data = await response.json();
  return (data.LocationResult ?? []).map((row) => {
    const formatted = String(row.FormattedAddress || "");
    const street = [row.Housenumber, row.Thoroughfarename].filter(Boolean).join(" ");
    const label = formatted.split(",")[0].trim() || street;
    return {
      id: `be-${row.ID}`,
      label,
      sublabel: [row.Zipcode, row.Municipality, "Belgique"].filter(Boolean).join(", "),
      latitude: row.Location?.Lat_WGS84,
      longitude: row.Location?.Lon_WGS84,
      address: label,
      postalCode: String(row.Zipcode || ""),
      city: row.Municipality || "",
      countryCode: "BE",
    };
  });
}

async function searchLuxembourg(query) {
  if (!/\b(luxembourg|letzebuerg|lëtzebuerg)\b/i.test(query) && !/\bL-?\d{4}\b/i.test(query)) return [];
  const cleaned = query.replace(/\b(luxembourg|lëtzebuerg|letzebuerg)\b/gi, " ").replace(/\s+/g, " ").trim();
  const number = cleaned.match(/^(\d+[a-z]?)\b/i)?.[1] || "";
  const zip = query.match(/\bL-?(\d{4})\b/i)?.[1] || "";
  const street = cleaned.replace(/^\d+[a-z]?\b/i, "").replace(/\bL-?\d{4}\b/i, "").trim();
  if (!street) return [];
  const params = new URLSearchParams({ limit: "5" });
  if (number) params.set("num", number);
  if (street) params.set("street", street);
  if (zip) params.set("zip", zip);
  const response = await fetch(`${LU_URL}?${params}`, {
    headers: { "User-Agent": "Kypsea/1.0 (https://kypsea.com)" },
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw new Error(`Luxembourg ${response.status}`);
  const data = await response.json();
  return (data.results ?? [])
    .filter((row) => row.geomlonlat?.coordinates && Number(row.accuracy) >= 6)
    .map((row) => {
      const details = row.AddressDetails ?? {};
      const [lng, lat] = row.geomlonlat.coordinates;
      const label = [details.postnumber, details.street].filter(Boolean).join(" ");
      return {
        id: `lu-${details.id_caclr_building || label}`,
        label,
        sublabel: [details.zip, details.locality, "Luxembourg"].filter(Boolean).join(", "),
        latitude: lat,
        longitude: lng,
        address: label,
        postalCode: String(details.zip || ""),
        city: details.locality || "",
        countryCode: "LU",
      };
    });
}

function placeFromFeature(feature) {
  const p = feature.properties ?? {};
  const [lng, lat] = feature.geometry?.coordinates ?? [];
  const street = [p.housenumber, p.street].filter(Boolean).join(" ");
  const label = street || p.name || p.city;
  const city = p.city || p.town || p.village || p.municipality || "";
  const locality = [p.postcode, city && city !== label ? city : null].filter(Boolean).join(" ");
  const sublabel = [p.name && p.name !== label ? p.name : null, locality, p.country].filter(Boolean).join(", ");
  const countryCode = String(p.countrycode || "").trim().toUpperCase() || null;
  return {
    id: `${p.osm_type}${p.osm_id}`,
    label,
    sublabel,
    latitude: lat,
    longitude: lng,
    address: street || p.name || label || "",
    postalCode: p.postcode || "",
    city,
    countryCode,
  };
}

app.get("/places", async (req, res) => {
  const query = String(req.query.q || "").trim();
  if (query.length < 2) {
    return res.json({ places: [] });
  }
  const lang = PHOTON_LANGUAGES.includes(req.query.lang) ? req.query.lang : null;
  const lat = Number(req.query.lat);
  const lng = Number(req.query.lng);
  const params = new URLSearchParams({ q: query, limit: "6" });
  if (lang) params.set("lang", lang);
  if (Number.isFinite(lat) && Number.isFinite(lng)) {
    params.set("lat", lat.toFixed(2));
    params.set("lon", lng.toFixed(2));
  }
  const cacheKey = params.toString();
  if (placeCache.has(cacheKey)) {
    return res.json({ places: placeCache.get(cacheKey) });
  }

  const searches = [
    fetch(`${PHOTON_URL}?${params}`, {
      headers: { "User-Agent": "Kypsea/1.0 (https://kypsea.com)" },
      signal: AbortSignal.timeout(5000),
    }).then(async (response) => {
      if (!response.ok) throw new Error(`Photon ${response.status}`);
      const data = await response.json();
      return (data.features ?? []).map(placeFromFeature);
    }),
  ];
  if (frenchStreetQuery(query)) {
    searches.push(searchFrenchAddresses(query, lat, lng), searchBelgium(query), searchLuxembourg(query));
  }

  const settled = await Promise.allSettled(searches);
  const found = settled.flatMap((result) => (result.status === "fulfilled" ? result.value : []));
  if (!found.length && settled.every((result) => result.status === "rejected")) {
    for (const result of settled) console.error(result.reason);
    return fail(res, 502, "PLACES_UNAVAILABLE");
  }
  const places = rankPlaces(query, dedupePlaces(found)).slice(0, 6);

  if (placeCache.size >= PLACE_CACHE_SIZE) {
    placeCache.delete(placeCache.keys().next().value);
  }
  placeCache.set(cacheKey, places);
  res.json({ places });
});

function parsePeriod(from, to) {
  const start = new Date(from);
  const end = new Date(to);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) return null;
  return { from: start, to: end };
}

app.get("/spots", optionalAuth, async (req, res) => {
  const bounds = {
    minLat: Number(req.query.minLat ?? -90),
    maxLat: Number(req.query.maxLat ?? 90),
    minLng: Number(req.query.minLng ?? -180),
    maxLng: Number(req.query.maxLng ?? 180),
  };
  if (Object.values(bounds).some((value) => !Number.isFinite(value))) {
    return fail(res, 400, "INVALID_BOUNDS");
  }
  let period = null;
  if (req.query.from || req.query.to) {
    period = parsePeriod(req.query.from, req.query.to);
    if (!period) {
      return fail(res, 400, "SEARCH_DATES_INVALID");
    }
  }
  await releaseUnpaid();
  const rows = await spots.inBounds(bounds, period);
  const revealed = await revealedSpotIds(req, rows.map((row) => row.id));
  res.json({ spots: rows.map((row) => publicSpot(req, row, revealed.has(row.id))) });
});

app.post("/spots/:id/rentals", auth, async (req, res) => {
  const spot = await spots.byId(Number(req.params.id));
  if (!spot) {
    return fail(res, 404, "SPOT_NOT_FOUND");
  }
  if (spot.owner_id === req.user.id) {
    return fail(res, 400, "OWN_SPOT");
  }
  const period = parsePeriod(req.body?.startsAt, req.body?.endsAt);
  if (!period || period.from.getTime() < Date.now() - RENTAL_START_TOLERANCE_MS) {
    return fail(res, 400, "RENTAL_DATES_INVALID");
  }
  const unit = req.body?.unit === "day" ? "day" : "hour";
  const quote = quoteRental(spot, unit, period.from, period.to);
  if (!quote) return fail(res, 400, "QUOTE_INVALID");
  if (quote.code) return fail(res, 400, quote.code);
  await releaseUnpaid();
  if (await spots.isBooked(spot.id, period.from, period.to)) {
    return fail(res, 409, "RENTAL_UNAVAILABLE");
  }

  const conversationId = await conversations.open(req.user.id, spot.owner_id);
  const created = await rentals.create(spot.id, req.user.id, period.from, period.to, unit, quote);
  const rental = await rentals.byId(created.id, req.user.id);
  await postRentalEvent(rental, req.user.id, "requested");
  const owner = await users.payout(spot.owner_id);
  void mailRentalRequested({
    to: owner?.email,
    renterName: req.user.display_name || req.user.username,
    spotTitle: spot.title,
    startsAt: rental.starts_at,
    endsAt: rental.ends_at,
    conversationId,
  });
  res.status(201).json({ conversationId, rental: publicRental(rental, req.user.id) });
});

app.get("/spots/:id/availability", async (req, res) => {
  await releaseUnpaid();
  const spot = await spots.byId(Number(req.params.id));
  if (!spot) {
    return fail(res, 404, "SPOT_NOT_FOUND");
  }
  const period = parsePeriod(req.query.from, req.query.to);
  if (!period) {
    return fail(res, 400, "SEARCH_DATES_INVALID");
  }
  if (!spot.is_available) {
    return res.json({ available: false });
  }
  const booked = await spots.isBooked(spot.id, period.from, period.to);
  res.json({ available: !booked });
});

app.get("/spots/:id", optionalAuth, async (req, res) => {
  const spot = await spots.byId(Number(req.params.id));
  if (!spot) {
    return fail(res, 404, "SPOT_NOT_FOUND");
  }
  const revealed = await revealedSpotIds(req, [spot.id]);
  const exact = revealed.has(spot.id);
  if (!spot.is_available && req.user?.id !== spot.owner_id && !exact) {
    return fail(res, 404, "SPOT_NOT_FOUND");
  }
  res.json({ spot: publicSpot(req, spot, exact) });
});

app.post("/spots", auth, async (req, res) => {
  const { spot, error } = parseSpotInput(req.body);
  if (error) {
    return fail(res, 400, error);
  }
  const created = await spots.create(req.user.id, spot);
  res.status(201).json({ spot: publicSpot(req, await spots.byId(created.id)) });
});

async function ownedSpot(req, res) {
  const spot = await spots.byId(Number(req.params.id));
  if (!spot) {
    fail(res, 404, "SPOT_NOT_FOUND");
    return null;
  }
  if (spot.owner_id !== req.user.id) {
    fail(res, 403, "SPOT_FORBIDDEN");
    return null;
  }
  return spot;
}

app.get("/spots/:id/calendar", auth, async (req, res) => {
  const spot = await ownedSpot(req, res);
  if (!spot) return;
  const period = parsePeriod(req.query.from, req.query.to);
  if (!period) {
    return fail(res, 400, "SEARCH_DATES_INVALID");
  }
  const [blocks, bookings] = await Promise.all([
    spotBlocks.inRange(spot.id, period.from, period.to),
    rentals.forSpotInRange(spot.id, period.from, period.to),
  ]);
  res.json({
    blocks: blocks.map((row) => ({ id: row.id, startsAt: row.starts_at, endsAt: row.ends_at })),
    bookings: bookings.map((row) => ({ startsAt: row.starts_at, endsAt: row.ends_at, status: row.status })),
  });
});

app.put("/spots/:id/blocks", auth, async (req, res) => {
  const spot = await ownedSpot(req, res);
  if (!spot) return;
  const period = parsePeriod(req.body?.startsAt, req.body?.endsAt);
  if (!period) {
    return fail(res, 400, "SEARCH_DATES_INVALID");
  }
  const blocked = req.body?.blocked !== false;
  await spotBlocks.setRange(spot.id, period.from, period.to, blocked);
  res.json({ blocked });
});

app.patch("/spots/:id", auth, async (req, res) => {
  const existing = await ownedSpot(req, res);
  if (!existing) return;
  const { spot, error } = parseSpotInput(req.body);
  if (error) {
    return fail(res, 400, error);
  }
  await spots.update(existing.id, spot);
  res.json({ spot: publicSpot(req, await spots.byId(existing.id)) });
});

app.post("/spots/:id/photos", auth, (req, res, next) => {
  upload.single("photo")(req, res, (err) => {
    if (err) {
      console.error("photo upload", err);
      return fail(res, 400, err.code === "LIMIT_FILE_SIZE" ? "PHOTO_TOO_LARGE" : "PHOTO_INVALID");
    }
    next();
  });
}, async (req, res) => {
  const spot = await ownedSpot(req, res);
  if (!spot) return;
  if (!req.file) {
    return fail(res, 400, "PHOTO_REQUIRED");
  }
  if ((await photos.count(spot.id)) >= MAX_PHOTOS) {
    return fail(res, 400, "PHOTO_LIMIT");
  }
  const filename = await savePhoto("spots", spot.id, req.file.buffer);
  if (!filename) {
    return fail(res, 400, "PHOTO_INVALID");
  }
  const created = await photos.create(spot.id, filename, await photos.count(spot.id));
  res.status(201).json({ photo: { id: created.id, url: photoUrl(req, created.filename) } });
});

app.delete("/spots/:id/photos/:photoId", auth, async (req, res) => {
  const spot = await ownedSpot(req, res);
  if (!spot) return;
  const photo = await photos.byId(Number(req.params.photoId));
  if (!photo || photo.spot_id !== spot.id) {
    return fail(res, 404, "PHOTO_NOT_FOUND");
  }
  await photos.remove(photo.id);
  await deletePhotoFile(photo.filename);
  res.json({ ok: true });
});

app.patch("/spots/:id/photos", auth, async (req, res) => {
  const spot = await ownedSpot(req, res);
  if (!spot) return;
  const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(Number) : [];
  const current = (spot.photos ?? []).map((photo) => photo.id);
  if (ids.length !== current.length || ids.some((id) => !current.includes(id))) {
    return fail(res, 400, "PHOTO_ORDER_INVALID");
  }
  await photos.setOrder(spot.id, ids);
  res.json({ spot: publicSpot(req, await spots.byId(spot.id)) });
});

app.get("/me/unread", auth, async (req, res) => {
  res.json({ count: await conversations.unreadTotal(req.user.id) });
});

app.get("/conversations", auth, async (req, res) => {
  const rows = await conversations.forUser(req.user.id);
  res.json({ conversations: rows.map((row) => publicConversation(req, row)) });
});

app.post("/conversations", auth, async (req, res) => {
  const spot = await spots.byId(Number(req.body?.spotId));
  if (!spot) {
    return fail(res, 404, "SPOT_NOT_FOUND");
  }
  if (spot.owner_id === req.user.id) {
    return fail(res, 400, "OWN_SPOT");
  }
  res.json({ conversationId: await conversations.open(req.user.id, spot.owner_id) });
});

async function participantConversation(req, res) {
  const id = Number(req.params.id);
  const conversation = Number.isInteger(id) ? await conversations.forParticipant(id, req.user.id) : null;
  if (!conversation) {
    fail(res, 404, "CONVERSATION_NOT_FOUND");
    return null;
  }
  return conversation;
}

function conversationRentals(conversation, userId) {
  return rentals.between(userId, conversation.other_id).then((rows) => rows.map((row) => publicRental(row, userId)));
}

app.get("/conversations/:id", auth, async (req, res) => {
  const conversation = await participantConversation(req, res);
  if (!conversation) return;
  res.json({ conversation: publicConversation(req, conversation) });
});

app.get("/conversations/:id/messages", auth, async (req, res) => {
  const conversation = await participantConversation(req, res);
  if (!conversation) return;
  const [rows, rentalList] = await Promise.all([
    messages.forConversation(conversation.id),
    conversationRentals(conversation, req.user.id),
  ]);
  res.json({ messages: rows.map(publicMessage), rentals: rentalList });
});

app.get("/conversations/:id/files/:fileId", auth, async (req, res) => {
  const conversation = await participantConversation(req, res);
  if (!conversation) return;
  const file = await messages.attachmentFor(Number(req.params.fileId), conversation.id);
  const filename = String(file?.filename || "");
  if (!file || !filename.startsWith("chat/") || filename.includes("..") || filename.includes("\\")) {
    return fail(res, 404, "FILE_INVALID");
  }
  const downloadName = String(file.original_name || "file").replace(/[\r\n"]/g, "");
  const disposition = String(file.mime_type || "").startsWith("image/") ? "inline" : "attachment";
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Content-Type", file.mime_type || "application/octet-stream");
  res.setHeader("Content-Disposition", `${disposition}; filename="${downloadName}"`);
  res.sendFile(path.resolve(UPLOAD_DIR, filename));
});

app.get("/conversations/:id/rentals", auth, async (req, res) => {
  const conversation = await participantConversation(req, res);
  if (!conversation) return;
  res.json({ rentals: await conversationRentals(conversation, req.user.id) });
});

app.post("/conversations/:id/read", auth, async (req, res) => {
  const conversation = await participantConversation(req, res);
  if (!conversation) return;
  const messageId = Number(req.body?.messageId);
  if (Number.isInteger(messageId) && messageId > 0) {
    await conversations.markRead(conversation.id, req.user.id, messageId);
  }
  res.json({ unread: await conversations.unreadTotal(req.user.id) });
});

function chatUploadError(err) {
  if (err.code === "LIMIT_FILE_SIZE") return "FILE_TOO_LARGE";
  if (err.code === "LIMIT_FILE_COUNT") return "FILE_LIMIT";
  return "FILE_INVALID";
}

app.post("/conversations/:id/messages", auth, (req, res, next) => {
  chatUpload.array("files", MAX_CHAT_FILES)(req, res, (err) => {
    if (err) {
      return fail(res, 400, chatUploadError(err));
    }
    next();
  });
}, async (req, res) => {
  const conversation = await participantConversation(req, res);
  if (!conversation) return;
  const body = String(req.body?.body || "").trim().slice(0, MAX_MESSAGE);
  const files = req.files || [];
  if (!body && files.length === 0) {
    return fail(res, 400, "MESSAGE_EMPTY");
  }

  let spotId = null;
  const taggedSpot = Number(req.body?.spotId) ? await spots.byId(Number(req.body.spotId)) : null;
  if (taggedSpot && [req.user.id, conversation.other_id].includes(taggedSpot.owner_id)) {
    spotId = taggedSpot.id;
  }

  const stored = [];
  try {
    for (const file of files) {
      const savedFile = await saveChatFile(req.user.id, file);
      if (!savedFile) {
        throw Object.assign(new Error("FILE_INVALID"), { code: "FILE_INVALID" });
      }
      stored.push(savedFile);
    }
    const saved = await postMessage(conversation.id, req.user.id, conversation.other_id, { body, spotId }, stored);
    res.status(201).json({ message: publicMessage(saved) });
  } catch (err) {
    await Promise.all(stored.map((file) => deletePhotoFile(file.filename)));
    if (err.code === "FILE_INVALID") {
      return fail(res, 400, "FILE_INVALID");
    }
    throw err;
  }
});

async function postMessage(conversationId, senderId, recipientId, fields, files = []) {
  const saved = await messages.create(conversationId, senderId, fields, files);
  const payload = { type: "message", message: publicMessage(saved) };
  sendToUser(senderId, payload);
  sendToUser(recipientId, payload);
  return saved;
}

function notifyRentalChange(rental) {
  const payload = { type: "rental", conversationId: rental.conversation_id, rentalId: rental.id };
  sendToUser(rental.renter_id, payload);
  sendToUser(rental.owner_id, payload);
}

/** Records a booking step in the chat between owner and renter, then tells both apps to refresh it. */
async function postRentalEvent(rental, actorId, status) {
  const recipientId = actorId === rental.owner_id ? rental.renter_id : rental.owner_id;
  await postMessage(rental.conversation_id, actorId, recipientId, {
    kind: "rental",
    rentalId: rental.id,
    rentalStatus: status,
    spotId: rental.spot_id,
  });
  notifyRentalChange(rental);
}

async function participantRental(req, res) {
  const rental = await rentals.byId(Number(req.params.id), req.user.id);
  if (!rental) {
    fail(res, 404, "RENTAL_NOT_FOUND");
    return null;
  }
  if (rental.renter_id !== req.user.id && rental.owner_id !== req.user.id) {
    fail(res, 403, "RENTAL_FORBIDDEN");
    return null;
  }
  return rental;
}

function paymentWindowOpen(rental) {
  return Boolean(rental.accepted_at) && new Date(rental.accepted_at).getTime() + PAYMENT_WINDOW_MS > Date.now();
}

function canTransition(rental, userId, status) {
  const isOwner = rental.owner_id === userId;
  if (rental.status === "requested") {
    return isOwner ? ["confirmed", "declined"].includes(status) : status === "cancelled";
  }
  if (rental.status === "awaiting_payment") {
    return paymentWindowOpen(rental) && !isOwner && status === "cancelled";
  }
  if (rental.status === "confirmed") {
    return status === "cancelled" && new Date(rental.starts_at).getTime() > Date.now();
  }
  return false;
}

function quoteForRental(rental, spot) {
  return storedQuote(rental) ?? quoteRental(
    spot,
    rental.rate_unit === "day" ? "day" : "hour",
    new Date(rental.starts_at),
    new Date(rental.ends_at),
  );
}

async function confirmPaidIntent(intent) {
  if (!intent?.id) return "ignored";
  const rental = await rentals.byPaymentIntent(intent.id);
  if (!rental) return "ignored";
  const quote = storedQuote(rental);
  const accountId = rental.stripe_account_id;
  if (!paymentMatches(intent, quote, rental.id)) {
    if (accountId && intent.status === "succeeded") {
      await refundPayment(intent.id, accountId).catch((err) => console.error("stripe refund", err.message));
      return "refunded";
    }
    return "ignored";
  }
  if (rental.status === "confirmed") return "confirmed";
  const paid = rental.status === "awaiting_payment" ? await rentals.markPaid(rental.id) : null;
  if (!paid) {
    const current = await rentals.byId(rental.id, rental.renter_id);
    if (current?.status === "confirmed") return "confirmed";
    if (accountId) {
      await refundPayment(intent.id, accountId).catch((err) => console.error("stripe refund", err.message));
    }
    return "refunded";
  }
  const updated = await rentals.byId(rental.id, rental.renter_id);
  if (updated) notifyRentalChange(updated);
  return "confirmed";
}

async function releaseUnpaid() {
  const rows = await rentals.unpaidPastWindow();
  for (const row of rows) {
    let kept = false;
    if (row.payment_intent_id && row.stripe_account_id && paymentsConfigured()) {
      try {
        const intent = await retrievePaymentIntent(row.payment_intent_id, row.stripe_account_id);
        if (paymentMatches(intent, storedQuote(row), row.id)) {
          kept = (await confirmPaidIntent(intent)) === "confirmed";
        }
      } catch (err) {
        console.error("stripe confirm expired", err.message);
      }
    }
    if (kept) continue;
    if (row.payment_intent_id && row.stripe_account_id && paymentsConfigured()) {
      await releaseHeldPayment(row.payment_intent_id, row.stripe_account_id).catch((err) => {
        console.error("stripe release expired", err.message);
      });
    }
    const expired = await rentals.expire(row.id);
    if (!expired) continue;
    const rental = await rentals.byId(row.id, row.renter_id);
    if (rental?.conversation_id) {
      await postRentalEvent(rental, rental.owner_id, "expired");
    }
  }
}

app.post("/rentals/:id/status", auth, async (req, res) => {
  await releaseUnpaid();
  const rental = await participantRental(req, res);
  if (!rental) return;
  const status = String(req.body?.status || "");
  if (!canTransition(rental, req.user.id, status)) {
    return fail(res, 400, "RENTAL_TRANSITION_INVALID");
  }
  if (rental.status === "requested" && status === "confirmed") {
    if (await spots.isBooked(rental.spot_id, rental.starts_at, rental.ends_at, rental.id)) {
      return fail(res, 409, "RENTAL_UNAVAILABLE");
    }
    let accepted;
    try {
      accepted = await rentals.markAwaitingPayment(
        rental.id,
        rental.spot_id,
        paymentsOpen() ? "awaiting_payment" : "confirmed",
      );
    } catch (err) {
      if (err.code === "23P01") return fail(res, 409, "RENTAL_UNAVAILABLE");
      throw err;
    }
    if (accepted?.conflict) return fail(res, 409, "RENTAL_UNAVAILABLE");
    if (!accepted) return fail(res, 400, "RENTAL_TRANSITION_INVALID");
    const updated = await rentals.byId(rental.id, req.user.id);
    await postRentalEvent(updated, req.user.id, "confirmed");
    void mailRentalAnswered({
      to: updated.renter_email,
      accepted: true,
      ownerName: updated.owner_name,
      spotTitle: updated.spot_title,
      startsAt: updated.starts_at,
      endsAt: updated.ends_at,
      conversationId: updated.conversation_id,
    });
    return res.json({ rental: publicRental(updated, req.user.id) });
  }
  try {
    await settlePayment(rental, status);
  } catch (err) {
    console.error("stripe settle", err.message);
    const code = err.code === "PAYMENT_NOT_CAPTURABLE" ? "PAYMENT_NOT_CAPTURABLE" : "PAYMENT_INVALID";
    return fail(res, 402, code);
  }
  await rentals.setStatus(rental.id, status);
  const updated = await rentals.byId(rental.id, req.user.id);
  await postRentalEvent(updated, req.user.id, status);
  if (status === "declined") {
    void mailRentalAnswered({
      to: updated.renter_email,
      accepted: false,
      ownerName: updated.owner_name,
      spotTitle: updated.spot_title,
      startsAt: updated.starts_at,
      endsAt: updated.ends_at,
      conversationId: updated.conversation_id,
    });
  }
  res.json({ rental: publicRental(updated, req.user.id) });
});

app.post("/rentals/:id/checkout", auth, async (req, res) => {
  if (!paymentsOpen()) return fail(res, 503, "PAYMENT_UNAVAILABLE");
  await releaseUnpaid();
  const rental = await participantRental(req, res);
  if (!rental) return;
  if (rental.renter_id !== req.user.id || rental.status !== "awaiting_payment" || !paymentWindowOpen(rental)) {
    return fail(res, 409, "PAYMENT_WINDOW");
  }
  const key = publishableKey();
  if (!paymentsConfigured() || !key) return fail(res, 503, "PAYMENT_UNAVAILABLE");
  const owner = await users.payout(rental.owner_id);
  if (!(await ownerReadyToCharge(owner))) return fail(res, 409, "PAYMENT_UNAVAILABLE");
  const spot = await spots.byId(rental.spot_id);
  const quote = quoteForRental(rental, spot);
  if (!quote) return fail(res, 400, "QUOTE_INVALID");
  if (quote.code) return fail(res, 400, quote.code);
  try {
    const opened = await openPaymentIntent({
      existingId: rental.payment_intent_id,
      stripeAccountId: owner.stripe_account_id,
      quote,
      metadata: {
        rentalId: String(rental.id),
        spotId: String(rental.spot_id),
        renterId: String(req.user.id),
      },
    });
    if (opened.alreadyPaid) {
      const paid = await rentals.markPaid(rental.id);
      if (!paid) {
        const current = await rentals.byId(rental.id, req.user.id);
        if (current?.status === "confirmed") {
          return res.json({ alreadyPaid: true, conversationId: current.conversation_id });
        }
        await refundPayment(opened.intent.id, owner.stripe_account_id).catch((err) => console.error("stripe refund", err.message));
        return fail(res, 409, "PAYMENT_WINDOW");
      }
      const updated = await rentals.byId(rental.id, req.user.id);
      notifyRentalChange(updated);
      return res.json({ alreadyPaid: true, conversationId: updated.conversation_id });
    }
    await rentals.savePayment(rental.id, {
      ...quote,
      paymentIntentId: opened.intent.id,
      stripeAccountId: owner.stripe_account_id,
    });
    res.json({
      clientSecret: opened.intent.client_secret,
      stripeAccountId: owner.stripe_account_id,
      publishableKey: key,
      ownerAmount: euros(quote.ownerCents),
      feeAmount: euros(quote.feeCents),
      total: euros(quote.totalCents),
      currency: quote.currency.toUpperCase(),
    });
  } catch (err) {
    console.error("stripe rental checkout", err.message);
    return fail(res, 502, "PAYMENT_UNAVAILABLE");
  }
});

app.post("/rentals/:id/pay", auth, async (req, res) => {
  if (!paymentsOpen()) return fail(res, 503, "PAYMENT_UNAVAILABLE");
  const rental = await participantRental(req, res);
  if (!rental) return;
  if (rental.renter_id !== req.user.id) return fail(res, 403, "RENTAL_FORBIDDEN");
  const paymentIntentId = String(req.body?.paymentIntentId || "");
  if (!paymentIntentId || paymentIntentId !== rental.payment_intent_id || !rental.stripe_account_id) {
    return fail(res, 402, "PAYMENT_INVALID");
  }
  if (rental.status === "confirmed") {
    return res.json({ conversationId: rental.conversation_id, rental: publicRental(rental, req.user.id) });
  }
  const spot = await spots.byId(rental.spot_id);
  const quote = quoteForRental(rental, spot);
  if (!quote) return fail(res, 400, "QUOTE_INVALID");
  if (quote.code) return fail(res, 400, quote.code);
  const intent = await verifiedPayment({
    paymentIntentId,
    stripeAccountId: rental.stripe_account_id,
    rentalId: rental.id,
    quote,
  }).catch((err) => {
    console.error("stripe pay", err.message);
    return null;
  });
  if (!intent) return fail(res, 402, "PAYMENT_INVALID");
  const paid = await rentals.markPaid(rental.id);
  if (!paid) {
    const current = await rentals.byId(rental.id, req.user.id);
    if (current?.status === "confirmed") {
      return res.json({ conversationId: current.conversation_id, rental: publicRental(current, req.user.id) });
    }
    await refundPayment(paymentIntentId, rental.stripe_account_id).catch((err) => console.error("stripe refund", err.message));
    return fail(res, 409, "PAYMENT_WINDOW");
  }
  const updated = await rentals.byId(rental.id, req.user.id);
  notifyRentalChange(updated);
  res.json({ conversationId: updated.conversation_id, rental: publicRental(updated, req.user.id) });
});

app.post("/rentals/:id/reviews", auth, (req, res, next) => {
  upload.array("photos", MAX_REVIEW_PHOTOS)(req, res, (err) => {
    if (err) {
      console.error("photo upload", err);
      return fail(res, 400, err.code === "LIMIT_FILE_SIZE" ? "PHOTO_TOO_LARGE" : "PHOTO_INVALID");
    }
    next();
  });
}, async (req, res) => {
  const rental = await participantRental(req, res);
  if (!rental) return;
  const now = Date.now();
  if (rental.status !== "confirmed" || new Date(rental.ends_at).getTime() > now) {
    return fail(res, 400, "REVIEW_TOO_EARLY");
  }
  if (now > reviewWindowEnd(rental)) {
    return fail(res, 400, "REVIEW_CLOSED");
  }
  const rating = Number(req.body?.rating);
  const comment = String(req.body?.comment || "").trim();
  const files = req.files ?? [];
  if (!Number.isInteger(rating) || rating < 1 || rating > 5 || comment.length > MAX_COMMENT) {
    return fail(res, 400, "REVIEW_INVALID");
  }
  if (files.length > MAX_REVIEW_PHOTOS) {
    return fail(res, 400, "PHOTO_LIMIT");
  }
  const compressed = [];
  for (const file of files) {
    const data = await compressPhoto(file.buffer);
    if (!data) {
      return fail(res, 400, "PHOTO_INVALID");
    }
    compressed.push(data);
  }

  const isOwner = rental.owner_id === req.user.id;
  let review;
  try {
    review = await reviews.create({
      rentalId: rental.id,
      reviewerId: req.user.id,
      revieweeId: isOwner ? rental.renter_id : rental.owner_id,
      revieweeRole: isOwner ? "renter" : "owner",
      rating,
      comment,
    });
  } catch (err) {
    if (err.code === "23505") {
      return fail(res, 409, "REVIEW_EXISTS");
    }
    throw err;
  }
  for (const [index, data] of compressed.entries()) {
    await reviewPhotos.create(review.id, await writePhoto("reviews", review.id, data), index);
  }
  notifyRentalChange(rental);
  res.status(201).json({
    reviewId: review.id,
    rental: publicRental(await rentals.byId(rental.id, req.user.id), req.user.id),
  });
});

app.post("/reviews/:id/photos", auth, (req, res, next) => {
  upload.single("photo")(req, res, (err) => {
    if (err) {
      console.error("photo upload", err);
      return fail(res, 400, err.code === "LIMIT_FILE_SIZE" ? "PHOTO_TOO_LARGE" : "PHOTO_INVALID");
    }
    next();
  });
}, async (req, res) => {
  const review = await reviews.byId(Number(req.params.id));
  if (!review) {
    return fail(res, 404, "REVIEW_NOT_FOUND");
  }
  if (review.reviewer_id !== req.user.id) {
    return fail(res, 403, "REVIEW_FORBIDDEN");
  }
  if (!req.file) {
    return fail(res, 400, "PHOTO_REQUIRED");
  }
  if ((await reviewPhotos.count(review.id)) >= MAX_REVIEW_PHOTOS) {
    return fail(res, 400, "PHOTO_LIMIT");
  }
  const filename = await savePhoto("reviews", review.id, req.file.buffer);
  if (!filename) {
    return fail(res, 400, "PHOTO_INVALID");
  }
  const created = await reviewPhotos.create(review.id, filename, await reviewPhotos.count(review.id));
  res.status(201).json({ photo: { id: created.id, url: photoUrl(req, created.filename) } });
});

app.use((err, _req, res, next) => {
  if (res.headersSent) return next(err);
  if (err?.type === "entity.parse.failed") return fail(res, 400, "INVALID_JSON");
  if (err?.type === "entity.too.large") return fail(res, 413, "PAYLOAD_TOO_LARGE");
  console.error(err);
  fail(res, 500, "SERVER_ERROR");
});

const server = http.createServer(app);
const wss = new WebSocketServer({ noServer: true });
server.on("upgrade", (request, socket, head) => {
  if (!websocketPath(request.url)) {
    socket.destroy();
    return;
  }
  wss.handleUpgrade(request, socket, head, (ws) => {
    wss.emit("connection", ws, request);
  });
});
const socketsByUser = new Map();

function sendToUser(userId, payload) {
  const sockets = socketsByUser.get(userId);
  if (!sockets) return;
  const data = JSON.stringify(payload);
  for (const socket of sockets) {
    if (socket.readyState === 1) {
      socket.send(data);
    }
  }
}

async function handleSocketMessage(user, raw) {
  let data;
  try {
    data = JSON.parse(String(raw));
  } catch {
    return;
  }
  if (data.type !== "message") return;

  const conversationId = Number(data.conversationId);
  if (!Number.isInteger(conversationId)) return;
  const conversation = await conversations.forParticipant(conversationId, user.id);
  if (!conversation) return;

  const body = String(data.body || "").trim().slice(0, MAX_MESSAGE);
  if (!body) return;

  // The "about this spot" tag only makes sense for a spot owned by one of the two participants.
  let spotId = null;
  const taggedSpot = Number(data.spotId) ? await spots.byId(Number(data.spotId)) : null;
  if (taggedSpot && [user.id, conversation.other_id].includes(taggedSpot.owner_id)) {
    spotId = taggedSpot.id;
  }

  await postMessage(conversation.id, user.id, conversation.other_id, { body, spotId });
}

wss.on("connection", (socket, request) => {
  let userReady = null;
  const authTimer = setTimeout(() => {
    if (!userReady) socket.close();
  }, 5000);

  const cookieToken = readCookie(request, SESSION_COOKIE);
  if (cookieToken) {
    clearTimeout(authTimer);
    userReady = userFromToken(cookieToken).catch(() => null);
    userReady.then((user) => {
      if (!user) {
        socket.close();
        return;
      }
      if (!socketsByUser.has(user.id)) socketsByUser.set(user.id, new Set());
      socketsByUser.get(user.id).add(socket);
    });
  }

  socket.on("message", async (raw) => {
    let data;
    try {
      data = JSON.parse(String(raw));
    } catch {
      return;
    }
    if (!userReady) {
      if (data.type !== "auth") {
        socket.close();
        return;
      }
      clearTimeout(authTimer);
      userReady = userFromToken(data.token).catch(() => null);
      const user = await userReady;
      if (!user) {
        socket.close();
        return;
      }
      if (!socketsByUser.has(user.id)) socketsByUser.set(user.id, new Set());
      socketsByUser.get(user.id).add(socket);
      return;
    }
    const user = await userReady;
    if (!user || data.type === "auth") return;
    handleSocketMessage(user, raw).catch((err) => console.error(err));
  });

  socket.on("close", async () => {
    clearTimeout(authTimer);
    const user = userReady ? await userReady : null;
    if (!user) return;
    const sockets = socketsByUser.get(user.id);
    if (!sockets) return;
    sockets.delete(socket);
    if (sockets.size === 0) socketsByUser.delete(user.id);
  });
});

const paymentSchema = [
  "ALTER TABLE users ADD COLUMN IF NOT EXISTS stripe_account_id TEXT",
  "ALTER TABLE users ADD COLUMN IF NOT EXISTS payouts_ready BOOLEAN NOT NULL DEFAULT FALSE",
  "ALTER TABLE rentals ADD COLUMN IF NOT EXISTS currency CHAR(3)",
  "ALTER TABLE rentals ADD COLUMN IF NOT EXISTS owner_amount_cents INTEGER",
  "ALTER TABLE rentals ADD COLUMN IF NOT EXISTS fee_cents INTEGER",
  "ALTER TABLE rentals ADD COLUMN IF NOT EXISTS total_cents INTEGER",
  "ALTER TABLE rentals ADD COLUMN IF NOT EXISTS payment_intent_id TEXT",
  "ALTER TABLE rentals ADD COLUMN IF NOT EXISTS stripe_account_id TEXT",
  "CREATE UNIQUE INDEX IF NOT EXISTS rentals_payment_intent_key ON rentals (payment_intent_id) WHERE payment_intent_id IS NOT NULL",
  "ALTER TABLE rentals ADD COLUMN IF NOT EXISTS accepted_at TIMESTAMPTZ",
  "ALTER TABLE rentals ADD COLUMN IF NOT EXISTS rate_unit TEXT NOT NULL DEFAULT 'hour'",
  "ALTER TABLE rentals DROP CONSTRAINT IF EXISTS rentals_status_check",
  "ALTER TABLE rentals ADD CONSTRAINT rentals_status_check CHECK (status IN ('requested', 'awaiting_payment', 'confirmed', 'declined', 'cancelled', 'expired'))",
  "ALTER TABLE rentals DROP CONSTRAINT IF EXISTS rentals_rate_unit_check",
  "ALTER TABLE rentals ADD CONSTRAINT rentals_rate_unit_check CHECK (rate_unit IN ('hour', 'day'))",
  "ALTER TABLE messages DROP CONSTRAINT IF EXISTS messages_rental_status_check",
  "ALTER TABLE messages ADD CONSTRAINT messages_rental_status_check CHECK (rental_status IS NULL OR rental_status IN ('requested', 'confirmed', 'declined', 'cancelled', 'expired'))",
];
const overlapConstraint = `
DO $$
BEGIN
  CREATE EXTENSION IF NOT EXISTS btree_gist;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'rentals_no_overlap') THEN
    ALTER TABLE rentals ADD CONSTRAINT rentals_no_overlap
      EXCLUDE USING gist (
        spot_id WITH =,
        tstzrange(starts_at, ends_at, '[)') WITH &&
      ) WHERE (status IN ('confirmed', 'awaiting_payment'));
  END IF;
END $$;
`;

paymentSchema.reduce((chain, statement) => chain.then(() => pool.query(statement)), Promise.resolve()).then(async () => {
  await pool.query(overlapConstraint).catch((err) => {
    console.error("rentals overlap constraint skipped", err.message);
  });
  await pool.query("ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified_at TIMESTAMPTZ");
  await pool.query("ALTER TABLE users ADD COLUMN IF NOT EXISTS token_version INTEGER NOT NULL DEFAULT 0");
  await pool.query(`
    DO $$
    BEGIN
      IF EXISTS (SELECT 1 FROM users)
         AND NOT EXISTS (SELECT 1 FROM users WHERE email_verified_at IS NOT NULL) THEN
        UPDATE users SET email_verified_at = created_at;
      END IF;
    END $$;
  `);
  setInterval(() => {
    releaseUnpaid().catch((err) => console.error("expire unpaid", err));
  }, 30_000);
  server.listen(PORT, "0.0.0.0", () => {
    console.log(`Kypsea API listening on http://localhost:${PORT}`);
  });
}).catch((err) => {
  console.error("payment schema", err);
  process.exit(1);
});

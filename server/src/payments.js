import { createHmac, timingSafeEqual } from "node:crypto";

export const SERVICE_FEE_RATE = 0.1;
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const MIN_CHARGE_CENTS = 50;

export function paymentsConfigured() {
  return Boolean(process.env.STRIPE_SECRET_KEY && process.env.STRIPE_PUBLISHABLE_KEY);
}

/** Off until PAYMENTS_ENABLED=true. Accepting a request then confirms it, with no card. */
export function paymentsOpen() {
  return process.env.PAYMENTS_ENABLED === "true" && paymentsConfigured();
}

export function publishableKey() {
  return process.env.STRIPE_PUBLISHABLE_KEY || null;
}

function namedError(code) {
  const error = new Error(code);
  error.code = code;
  return error;
}

function encodeForm(value, prefix, pairs) {
  if (value == null) return;
  if (typeof value === "object") {
    for (const [key, child] of Object.entries(value)) {
      encodeForm(child, prefix ? `${prefix}[${key}]` : key, pairs);
    }
    return;
  }
  pairs.push([prefix, value === true ? "true" : value === false ? "false" : String(value)]);
}

function formBody(data) {
  const pairs = [];
  encodeForm(data, "", pairs);
  return new URLSearchParams(pairs);
}

async function stripeRequest(method, path, body, stripeAccount) {
  if (!process.env.STRIPE_SECRET_KEY) throw namedError("PAYMENT_UNAVAILABLE");
  const headers = { Authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}` };
  if (body) headers["Content-Type"] = "application/x-www-form-urlencoded";
  if (stripeAccount) headers["Stripe-Account"] = stripeAccount;
  const response = await fetch(`https://api.stripe.com/v1${path}`, {
    method,
    headers,
    body: body ? formBody(body) : undefined,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.error?.message || "Stripe request failed");
    error.code = data.error?.code || "stripe_error";
    throw error;
  }
  return data;
}

async function stripeJsonRequest(method, path, body) {
  if (!process.env.STRIPE_SECRET_KEY) throw namedError("PAYMENT_UNAVAILABLE");
  const headers = {
    Authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}`,
    "Stripe-Version": "2026-09-30.preview",
  };
  if (body) headers["Content-Type"] = "application/json";
  const response = await fetch(`https://api.stripe.com${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.error?.message || "Stripe request failed");
    error.code = data.error?.code || "stripe_error";
    throw error;
  }
  return data;
}

export function normalizeIban(value) {
  return String(value || "").replace(/\s+/g, "").toUpperCase();
}

export function validIban(iban) {
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(iban)) return false;
  const rearranged = iban.slice(4) + iban.slice(0, 4);
  const numeric = rearranged.replace(/[A-Z]/g, (char) => String(char.charCodeAt(0) - 55));
  let remainder = 0;
  for (const digit of numeric) {
    remainder = (remainder * 10 + Number(digit)) % 97;
  }
  return remainder === 1;
}

export function paymentsTestMode() {
  return String(process.env.STRIPE_SECRET_KEY || "").startsWith("sk_test");
}

/** Socket address, or the client behind TRUST_PROXY. Express ignores X-Forwarded-For until that is set. */
export function clientIp(req) {
  const raw = String(req.ip || req.socket?.remoteAddress || "127.0.0.1").split(",")[0].trim();
  const address = raw.replace(/^::ffff:/, "");
  return address === "::1" ? "127.0.0.1" : address;
}

export function storedQuote(rental) {
  const ownerCents = Number(rental?.owner_amount_cents);
  const feeCents = Number(rental?.fee_cents);
  const totalCents = Number(rental?.total_cents);
  const currency = String(rental?.currency || "").toLowerCase();
  if (!Number.isInteger(ownerCents) || !Number.isInteger(feeCents) || !Number.isInteger(totalCents)) return null;
  if (ownerCents <= 0 || feeCents < 0 || totalCents !== ownerCents + feeCents || !currency) return null;
  return { ownerCents, feeCents, totalCents, currency };
}

/** A captured PaymentIntent for this rental, for the amount agreed when it was requested. */
export function paymentMatches(intent, quote, rentalId) {
  if (!intent || !quote) return false;
  const meta = intent.metadata ?? {};
  return intent.status === "succeeded"
    && intent.amount === quote.totalCents
    && intent.currency === quote.currency
    && intent.application_fee_amount === quote.feeCents
    && meta.rentalId === String(rentalId);
}

export function retrievePaymentIntent(paymentIntentId, stripeAccountId) {
  return stripeRequest("GET", `/payment_intents/${paymentIntentId}`, null, stripeAccountId);
}

/** Stripe signs `timestamp.rawBody` with the webhook secret. Rejects a stale or altered body. */
export function verifyStripeWebhook(rawBody, signatureHeader, secret) {
  if (!secret || !signatureHeader || rawBody == null) return null;
  const header = String(signatureHeader);
  const timestamp = header.split(",").map((part) => part.split("=")).find(([key]) => key === "t")?.[1];
  if (!timestamp || !/^\d+$/.test(timestamp)) return null;
  if (Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) return null;
  const payload = Buffer.isBuffer(rawBody) ? rawBody.toString("utf8") : String(rawBody);
  const expected = createHmac("sha256", secret).update(`${timestamp}.${payload}`).digest();
  const signatures = header.split(",").filter((part) => part.startsWith("v1=")).map((part) => part.slice(3));
  const valid = signatures.some((signature) => {
    const given = Buffer.from(signature, "hex");
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
  if (!valid) return null;
  try {
    return JSON.parse(payload);
  } catch {
    return null;
  }
}

/** Owner price for the stay, plus the renter's 10% service fee, in cents. */
export function quoteRental(spot, unit, from, to) {
  const ms = to.getTime() - from.getTime();
  if (!(ms > 0)) return null;
  let ownerCents = null;
  if (unit === "day") {
    const daily = spot.price_per_day ?? (spot.price_per_hour != null ? Number(spot.price_per_hour) * 24 : null);
    if (daily == null) return null;
    ownerCents = Math.round(Number(daily) * Math.max(1, Math.ceil(ms / DAY_MS)) * 100);
  } else if (unit === "hour") {
    if (spot.price_per_hour == null) return null;
    ownerCents = Math.round(Number(spot.price_per_hour) * Math.max(1, Math.ceil(ms / HOUR_MS)) * 100);
  }
  if (!Number.isInteger(ownerCents) || ownerCents <= 0) return null;
  const feeCents = Math.round(ownerCents * SERVICE_FEE_RATE);
  const totalCents = ownerCents + feeCents;
  if (totalCents < MIN_CHARGE_CENTS) return { code: "PAYMENT_TOO_SMALL" };
  return {
    ownerCents,
    feeCents,
    totalCents,
    currency: String(spot.currency || "EUR").toLowerCase(),
  };
}

export function euros(cents) {
  return cents / 100;
}

/**
 * Opens a connected account in the owner's name. The renter pays that account
 * directly; the platform keeps the application fee. Card fees are billed to the platform.
 */
export async function connectOwner(user, { firstName, lastName, iban, phone, dateOfBirth, address, termsAccepted }, ip) {
  if (!paymentsConfigured()) throw namedError("PAYMENT_UNAVAILABLE");
  const country = iban.slice(0, 2);
  if (country !== "FR" && country !== "BE") throw namedError("IBAN_COUNTRY");
  if (!paymentsTestMode() && termsAccepted !== true) throw namedError("PAYOUT_TERMS_REQUIRED");

  // Stripe test mode only verifies these fixture values. Live mode sends what the owner typed.
  const person = paymentsTestMode()
    ? {
        given_name: firstName,
        surname: lastName,
        email: user.email,
        phone: "+33612345678",
        date_of_birth: { day: 1, month: 1, year: 1902 },
        address: country === "BE"
          ? { line1: "address_full_match", city: "Bruxelles", postal_code: "1000", country: "BE" }
          : { line1: "address_full_match", city: "Paris", postal_code: "75001", country: "FR" },
      }
    : {
        given_name: firstName,
        surname: lastName,
        email: user.email,
        phone,
        date_of_birth: dateOfBirth,
        address: { ...address, country },
      };
  const externalAccount = {
    object: "bank_account",
    country,
    currency: "eur",
    account_holder_name: `${firstName} ${lastName}`,
    account_holder_type: "individual",
    account_number: iban,
  };
  const token = await stripeJsonRequest("POST", "/v2/core/account_tokens", {
    contact_email: user.email,
    contact_phone: person.phone,
    display_name: `${firstName} ${lastName}`,
    identity: {
      entity_type: "individual",
      individual: person,
      attestations: {
        terms_of_service: { account: { shown_and_accepted: true } },
      },
    },
  });
  const accountBody = {
    account_token: token.id,
    dashboard: "none",
    identity: { country },
    configuration: {
      merchant: {
        mcc: "7523",
        capabilities: { card_payments: { requested: true } },
        support: { url: "https://kypsea.app" },
        statement_descriptor: { descriptor: "KYPSEA", prefix: "KYPSEA" },
      },
    },
    defaults: {
      currency: "eur",
      responsibilities: {
        fees_collector: "application",
        losses_collector: "application",
      },
      profile: {
        business_url: "https://kypsea.app",
        doing_business_as: "Kypsea",
        product_description: "Location de places de parking entre particuliers",
      },
    },
    include: ["configuration.merchant", "requirements"],
  };

  let accountId = user.stripe_account_id;
  if (accountId) {
    const current = await stripeRequest("GET", `/accounts/${accountId}`);
    if (current.charges_enabled) {
      await attachBankAccount(accountId, externalAccount);
      return { accountId, ready: true };
    }
    const existing = await stripeJsonRequest("GET", `/v2/core/accounts/${accountId}?include=identity`);
    const existingCountry = existing.identity?.country;
    if (existingCountry && existingCountry.toUpperCase() !== country) throw namedError("PAYOUT_COUNTRY_LOCKED");
    await stripeJsonRequest("POST", `/v2/core/accounts/${accountId}`, accountBody);
  } else {
    const created = await stripeJsonRequest("POST", "/v2/core/accounts", accountBody);
    accountId = created.id;
  }

  await attachBankAccount(accountId, externalAccount);

  let account = await stripeRequest("GET", `/accounts/${accountId}`);
  const attempts = process.env.STRIPE_SECRET_KEY?.startsWith("sk_test") ? 30 : 8;
  for (let attempt = 0; !account.charges_enabled && attempt < attempts; attempt += 1) {
    const requirements = account.requirements || {};
    const blocked = (requirements.currently_due?.length || 0)
      + (requirements.past_due?.length || 0)
      + (requirements.errors?.length || 0);
    if (blocked) break;
    await new Promise((resolve) => setTimeout(resolve, 1000));
    account = await stripeRequest("GET", `/accounts/${accountId}`);
  }
  if (!account.charges_enabled) {
    console.error("stripe payout requirements", {
      currently_due: account.requirements?.currently_due,
      pending_verification: account.requirements?.pending_verification,
      disabled_reason: account.requirements?.disabled_reason,
      capabilities: account.capabilities,
    });
  }
  return { accountId, ready: Boolean(account.charges_enabled) };
}

async function attachBankAccount(accountId, externalAccount) {
  await stripeRequest("POST", `/accounts/${accountId}/external_accounts`, { external_account: externalAccount }).catch((err) => {
    if (err?.code !== "bank_account_exists") throw err;
  });
}

/** Stripe can finish verification a few seconds after the save. */
export async function chargesEnabled(accountId) {
  const account = await stripeRequest("GET", `/accounts/${accountId}`);
  return Boolean(account.charges_enabled);
}

/** Hostname from APP_WEB_URL for Apple Pay / Google Pay (HTTPS only). */
export function paymentDomainFromEnv() {
  const raw = String(process.env.APP_WEB_URL || "").trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:") return null;
    return url.hostname || null;
  } catch {
    return null;
  }
}

/** Direct charges: register the web domain on the connected account so wallets appear. */
export async function ensurePaymentMethodDomain(stripeAccountId) {
  const domain = paymentDomainFromEnv();
  if (!domain || !stripeAccountId) return null;
  try {
    return await stripeRequest("POST", "/payment_method_domains", { domain_name: domain }, stripeAccountId);
  } catch (err) {
    if (err?.code === "resource_already_exists" || /already exists/i.test(err?.message || "")) {
      return { domain_name: domain, alreadyExists: true };
    }
    console.error("stripe payment_method_domain", err.message);
    return null;
  }
}

export function createPayment({ quote, metadata, stripeAccountId }) {
  return stripeRequest("POST", "/payment_intents", {
    amount: quote.totalCents,
    currency: quote.currency,
    application_fee_amount: quote.feeCents,
    automatic_payment_methods: { enabled: true },
    metadata,
  }, stripeAccountId);
}

export async function openPaymentIntent({ existingId, stripeAccountId, quote, metadata }) {
  await ensurePaymentMethodDomain(stripeAccountId);
  if (existingId) {
    const existing = await stripeRequest("GET", `/payment_intents/${existingId}`, null, stripeAccountId).catch(() => null);
    if (existing?.status === "succeeded") return { alreadyPaid: true, intent: existing };
    if (existing && existing.status !== "canceled") {
      await cancelAuthorization(existingId, stripeAccountId).catch(() => {});
    }
  }
  return { alreadyPaid: false, intent: await createPayment({ quote, metadata, stripeAccountId }) };
}

export async function verifiedPayment({ paymentIntentId, stripeAccountId, rentalId, quote }) {
  if (!paymentsConfigured()) return null;
  const intent = await retrievePaymentIntent(paymentIntentId, stripeAccountId);
  return paymentMatches(intent, quote, rentalId) ? intent : null;
}

export function refundPayment(paymentIntentId, stripeAccountId) {
  return stripeRequest("POST", "/refunds", {
    payment_intent: paymentIntentId,
    refund_application_fee: true,
  }, stripeAccountId);
}

export function createAuthorization({ quote, metadata, stripeAccountId }) {
  return stripeRequest("POST", "/payment_intents", {
    amount: quote.totalCents,
    currency: quote.currency,
    capture_method: "manual",
    application_fee_amount: quote.feeCents,
    automatic_payment_methods: { enabled: true },
    metadata,
  }, stripeAccountId);
}

export function cancelAuthorization(paymentIntentId, stripeAccountId) {
  return stripeRequest("POST", `/payment_intents/${paymentIntentId}/cancel`, {}, stripeAccountId);
}

/** Refund a captured payment, or cancel a hold that was never captured. */
export async function releaseHeldPayment(paymentIntentId, stripeAccountId) {
  const intent = await stripeRequest("GET", `/payment_intents/${paymentIntentId}`, null, stripeAccountId);
  if (intent.status === "succeeded") {
    await refundPayment(paymentIntentId, stripeAccountId);
    return "refunded";
  }
  if (intent.status !== "canceled") {
    await cancelAuthorization(paymentIntentId, stripeAccountId);
    return "canceled";
  }
  return "already-canceled";
}

export async function verifiedAuthorization({ paymentIntentId, stripeAccountId, renterId, spotId, from, to, unit, quote }) {
  if (!paymentsConfigured()) return null;
  const intent = await stripeRequest("GET", `/payment_intents/${paymentIntentId}`, null, stripeAccountId);
  const meta = intent.metadata ?? {};
  const matches = intent.status === "requires_capture"
    && intent.amount === quote.totalCents
    && intent.currency === quote.currency
    && intent.application_fee_amount === quote.feeCents
    && meta.spotId === String(spotId)
    && meta.renterId === String(renterId)
    && meta.startsAt === from.toISOString()
    && meta.endsAt === to.toISOString()
    && meta.unit === unit;
  return matches ? intent : null;
}

export async function settlePayment(rental, nextStatus) {
  if (!paymentsConfigured() || !rental.payment_intent_id || !rental.stripe_account_id) return;
  const accountId = rental.stripe_account_id;
  const intent = await stripeRequest("GET", `/payment_intents/${rental.payment_intent_id}`, null, accountId);
  if (nextStatus === "confirmed") {
    if (intent.status === "succeeded") return;
    if (intent.status !== "requires_capture") throw namedError("PAYMENT_NOT_CAPTURABLE");
    await stripeRequest("POST", `/payment_intents/${rental.payment_intent_id}/capture`, {}, accountId);
    return;
  }
  if (nextStatus !== "declined" && nextStatus !== "cancelled") return;
  if (rental.status === "confirmed" || intent.status === "succeeded") {
    await stripeRequest("POST", "/refunds", {
      payment_intent: rental.payment_intent_id,
      refund_application_fee: true,
    }, accountId);
    return;
  }
  if (intent.status !== "canceled") {
    await cancelAuthorization(rental.payment_intent_id, accountId);
  }
}

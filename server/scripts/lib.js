import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import bcrypt from "bcryptjs";
import countryToCurrency from "country-to-currency";
import { DEMO_PASSWORD, DEMO_RENTALS, DEMO_SPOTS, DEMO_USERS } from "../db/seed-data.js";

const dbDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "db");
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

export async function applySchema(client) {
  const sql = await fs.readFile(path.join(dbDir, "schema.sql"), "utf8");
  await client.query(sql);
  console.log("Schema applied.");
}

async function openConversation(client, userId, otherId, createdAt) {
  const result = await client.query(
    `INSERT INTO conversations (user_a_id, user_b_id, created_at)
     VALUES (LEAST($1::bigint, $2::bigint), GREATEST($1::bigint, $2::bigint), $3)
     ON CONFLICT (user_a_id, user_b_id) DO UPDATE SET user_a_id = EXCLUDED.user_a_id
     RETURNING id`,
    [userId, otherId, createdAt]
  );
  return result.rows[0].id;
}

/** Inserts messages oldest first so ids follow time, then marks everything read except `unread`. */
async function insertMessages(client, pending, unread) {
  pending.sort((a, b) => a.createdAt - b.createdAt);
  const firstUnread = new Map();
  for (const message of pending) {
    const result = await client.query(
      `INSERT INTO messages (conversation_id, sender_id, kind, body, spot_id, rental_id, rental_status, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING id`,
      [
        message.conversationId,
        message.senderId,
        message.kind ?? "text",
        message.body ?? "",
        message.spotId ?? null,
        message.rentalId ?? null,
        message.rentalStatus ?? null,
        message.createdAt,
      ]
    );
    const key = `${message.conversationId}:${message.readerId}`;
    if (unread.has(message) && !firstUnread.has(key)) {
      firstUnread.set(key, result.rows[0].id);
    }
  }

  await client.query(
    `UPDATE conversations SET last_message_at = latest.at, user_a_last_read = latest.id, user_b_last_read = latest.id
     FROM (SELECT conversation_id, MAX(created_at) AS at, MAX(id) AS id FROM messages GROUP BY conversation_id) AS latest
     WHERE latest.conversation_id = conversations.id`
  );
  for (const [key, messageId] of firstUnread) {
    const [conversationId, readerId] = key.split(":").map(Number);
    await client.query(
      `UPDATE conversations SET
         user_a_last_read = CASE WHEN user_a_id = $2 THEN $3 ELSE user_a_last_read END,
         user_b_last_read = CASE WHEN user_b_id = $2 THEN $3 ELSE user_b_last_read END
       WHERE id = $1`,
      [conversationId, readerId, messageId - 1]
    );
  }
}

async function seedRentals(client, userIds, spotIds) {
  const usernameToId = new Map(DEMO_USERS.map((user) => [user.username, userIds.get(user.email)]));
  const today = new Date();
  today.setHours(9, 0, 0, 0);
  const pending = [];
  const unread = new Set();

  for (const rental of DEMO_RENTALS) {
    const spot = DEMO_SPOTS[rental.spot];
    const spotId = spotIds[rental.spot];
    const ownerId = userIds.get(spot.owner);
    const renterId = usernameToId.get(rental.renter);
    const status = rental.status ?? "confirmed";
    const startsAt = new Date(today.getTime() + rental.startDays * DAY);
    const endsAt = new Date(startsAt.getTime() + rental.hours * HOUR);
    // Upcoming bookings were still asked for in the past.
    const askedAt = new Date(Math.min(startsAt.getTime() - 2 * DAY, Date.now() - 6 * HOUR));

    const conversationId = await openConversation(client, renterId, ownerId, askedAt);
    const created = await client.query(
      `INSERT INTO rentals (spot_id, renter_id, starts_at, ends_at, status, created_at)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id`,
      [spotId, renterId, startsAt, endsAt, status, askedAt]
    );
    const rentalId = created.rows[0].id;

    const fromRenter = { conversationId, senderId: renterId, readerId: ownerId };
    const fromOwner = { conversationId, senderId: ownerId, readerId: renterId };
    const at = (minutes) => new Date(askedAt.getTime() + minutes * 60 * 1000);
    const thread = [
      { ...fromRenter, body: "Bonjour, la place est-elle disponible ?", spotId, createdAt: at(0) },
      { ...fromRenter, kind: "rental", rentalId, rentalStatus: "requested", spotId, createdAt: at(1) },
    ];
    if (status !== "requested") {
      thread.push({ ...fromOwner, kind: "rental", rentalId, rentalStatus: status, spotId, createdAt: at(90) });
    }
    if (status === "confirmed") {
      thread.push({ ...fromOwner, body: "C'est confirmé, à bientôt !", createdAt: at(91) });
    }
    pending.push(...thread);
    if (status === "requested") {
      thread.forEach((message) => unread.add(message));
    }

    const reviewedAt = new Date(endsAt.getTime() + DAY);

    const reviews = [
      rental.ownerReview && { ...rental.ownerReview, reviewer: ownerId, reviewee: renterId, role: "renter" },
      rental.renterReview && { ...rental.renterReview, reviewer: renterId, reviewee: ownerId, role: "owner" },
    ].filter(Boolean);
    for (const review of reviews) {
      await client.query(
        `INSERT INTO reviews (rental_id, reviewer_id, reviewee_id, reviewee_role, rating, comment, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [rentalId, review.reviewer, review.reviewee, review.role, review.rating, review.comment, reviewedAt]
      );
    }
  }

  await insertMessages(client, pending, unread);
}

export async function seed(client, { reset = false } = {}) {
  if (reset) {
    const demoEmails = DEMO_USERS.map((user) => user.email);
    const foreign = await client.query(
      "SELECT COUNT(*)::int AS n FROM users WHERE NOT (email = ANY($1::text[]))",
      [demoEmails],
    );
    if (foreign.rows[0].n > 0 && process.env.ALLOW_DEMO_RESET !== "true") {
      throw new Error(
        "Refusing to wipe the database: it has accounts outside the demo seed. Set ALLOW_DEMO_RESET=true to override.",
      );
    }
    await client.query("TRUNCATE review_photos, reviews, rentals, messages, conversations, spots, users RESTART IDENTITY CASCADE");
    console.log("Cleared existing data.");
  }

  const { rows } = await client.query("SELECT COUNT(*)::int AS n FROM spots");
  if (rows[0].n > 0) {
    console.log(`Spots table already has ${rows[0].n} rows, skipping seed (use --reset to reseed).`);
    return;
  }

  const passwordHash = bcrypt.hashSync(DEMO_PASSWORD, 10);
  const userIds = new Map();
  for (const user of DEMO_USERS) {
    const result = await client.query(
      `INSERT INTO users (email, username, password_hash, display_name, bio, email_verified_at)
       VALUES ($1, $2, $3, $4, $5, now())
       ON CONFLICT (email) DO UPDATE
         SET username = EXCLUDED.username, display_name = EXCLUDED.display_name, bio = EXCLUDED.bio
       RETURNING id`,
      [user.email, user.username, passwordHash, user.name, user.bio ?? ""]
    );
    userIds.set(user.email, result.rows[0].id);
  }

  const spotIds = [];
  for (const spot of DEMO_SPOTS) {
    const countryCode = spot.countryCode ?? "FR";
    const result = await client.query(
      `INSERT INTO spots (
         owner_id, title, description, address, postal_code, city, country_code, currency,
         lat, lng, price_per_hour, price_per_day, spot_type, is_covered, has_ev_charging,
         max_height_m, availability
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)
       RETURNING id`,
      [
        userIds.get(spot.owner),
        spot.title,
        spot.description,
        spot.address,
        spot.postalCode,
        spot.city,
        countryCode,
        countryToCurrency[countryCode],
        spot.lat,
        spot.lng,
        spot.pricePerHour,
        spot.pricePerDay,
        spot.spotType,
        spot.isCovered,
        spot.hasEvCharging,
        spot.maxHeightM,
        spot.availability,
      ]
    );
    spotIds.push(result.rows[0].id);
  }

  await seedRentals(client, userIds, spotIds);

  console.log(
    `Seeded ${DEMO_USERS.length} users, ${DEMO_SPOTS.length} parking spots and ${DEMO_RENTALS.length} rentals (password: ${DEMO_PASSWORD}).`
  );
}

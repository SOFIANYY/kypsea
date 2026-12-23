import pg from "pg";
import { pgConfig } from "./pg-config.js";

pg.types.setTypeParser(pg.types.builtins.NUMERIC, (value) => Number(value));
pg.types.setTypeParser(pg.types.builtins.INT8, (value) => Number(value));

export const pool = new pg.Pool(pgConfig());

export async function one(text, params) {
  const { rows } = await pool.query(text, params);
  return rows[0] ?? null;
}

export async function many(text, params) {
  const { rows } = await pool.query(text, params);
  return rows;
}

const SPOT_SELECT = `
  SELECT spots.*, users.display_name AS owner_name, users.payouts_ready AS owner_payouts_ready,
         owner_rating.average AS owner_rating, COALESCE(owner_rating.count, 0) AS owner_rating_count,
         COALESCE((
           SELECT json_agg(json_build_object('id', p.id, 'filename', p.filename) ORDER BY p.sort_order, p.id)
           FROM spot_photos p WHERE p.spot_id = spots.id
         ), '[]'::json) AS photos
  FROM spots
  JOIN users ON users.id = spots.owner_id
  LEFT JOIN user_ratings AS owner_rating
    ON owner_rating.user_id = spots.owner_id AND owner_rating.role = 'owner'
`;

function confirmedOverlap(spot, from, to) {
  return `
    SELECT 1 FROM rentals
    WHERE rentals.spot_id = ${spot}
      AND rentals.starts_at < ${to}::timestamptz
      AND rentals.ends_at > ${from}::timestamptz
      AND (
        rentals.status = 'confirmed'
        OR (
          rentals.status = 'awaiting_payment'
          AND rentals.accepted_at > now() - interval '1 hour'
        )
      )`;
}

function blockOverlap(spot, from, to) {
  return `
    SELECT 1 FROM spot_blocks
    WHERE spot_blocks.spot_id = ${spot}
      AND spot_blocks.starts_at < ${to}::timestamptz
      AND spot_blocks.ends_at > ${from}::timestamptz`;
}

export const users = {
  create: (email, username, passwordHash, displayName) =>
    one(
      `INSERT INTO users (email, username, password_hash, display_name)
       VALUES ($1, $2, $3, $4)
       RETURNING id, email, username, display_name`,
      [email, username, passwordHash, displayName]
    ),
  findByEmail: (email) => one("SELECT * FROM users WHERE email = $1", [email]),
  findByUsername: (username) => one("SELECT * FROM users WHERE lower(username) = lower($1)", [username]),
  findByLogin: (identifier) =>
    one("SELECT * FROM users WHERE email = lower($1) OR lower(username) = lower($1)", [identifier]),
  createGoogle: (email, username, displayName, googleSub, avatarUrl) =>
    one(
      `INSERT INTO users (email, username, password_hash, display_name, google_sub, avatar_url, email_verified_at)
       VALUES ($1, $2, NULL, $3, $4, $5, now())
       RETURNING id, email, username, display_name, bio, avatar_url, token_version, email_verified_at`,
      [email, username, displayName, googleSub, avatarUrl]
    ),
  findByGoogleSub: (googleSub) =>
    one(
      "SELECT id, email, username, display_name, bio, avatar_url, google_sub, token_version, email_verified_at FROM users WHERE google_sub = $1",
      [googleSub]
    ),
  linkGoogle: (id, googleSub, avatarUrl) =>
    one(
      `UPDATE users
       SET google_sub = $2,
           avatar_url = COALESCE(avatar_url, $3),
           updated_at = now()
       WHERE id = $1 AND google_sub IS NULL
       RETURNING id, email, username, display_name, bio, avatar_url, token_version, email_verified_at`,
      [id, googleSub, avatarUrl]
    ),
  createApple: (email, username, displayName, appleSub) =>
    one(
      `INSERT INTO users (email, username, password_hash, display_name, apple_sub, email_verified_at)
       VALUES ($1, $2, NULL, $3, $4, now())
       RETURNING id, email, username, display_name, bio, avatar_url, token_version, email_verified_at`,
      [email, username, displayName, appleSub]
    ),
  findByAppleSub: (appleSub) =>
    one(
      "SELECT id, email, username, display_name, bio, avatar_url, apple_sub, token_version, email_verified_at FROM users WHERE apple_sub = $1",
      [appleSub]
    ),
  linkApple: (id, appleSub) =>
    one(
      `UPDATE users
       SET apple_sub = $2,
           updated_at = now()
       WHERE id = $1 AND apple_sub IS NULL
       RETURNING id, email, username, display_name, bio, avatar_url, token_version, email_verified_at`,
      [id, appleSub]
    ),
  findById: (id) =>
    one(
      "SELECT id, email, username, display_name, bio, avatar_url, token_version, email_verified_at FROM users WHERE id = $1",
      [id],
    ),
  markEmailVerified: (id) =>
    one(
      `UPDATE users
       SET email_verified_at = COALESCE(email_verified_at, now()), updated_at = now()
       WHERE id = $1
       RETURNING id, email, username, display_name, bio, avatar_url, token_version, email_verified_at`,
      [id],
    ),
  bumpTokenVersion: (id) =>
    one(
      "UPDATE users SET token_version = token_version + 1, updated_at = now() WHERE id = $1 RETURNING token_version",
      [id],
    ),
  claimUnverified: (id, { googleSub = null, appleSub = null, avatarUrl = null }) =>
    one(
      `UPDATE users
       SET password_hash = NULL,
           google_sub = COALESCE($2, google_sub),
           apple_sub = COALESCE($3, apple_sub),
           avatar_url = COALESCE(avatar_url, $4),
           email_verified_at = now(),
           token_version = token_version + 1,
           updated_at = now()
       WHERE id = $1 AND email_verified_at IS NULL
       RETURNING id, email, username, display_name, bio, avatar_url, token_version, email_verified_at`,
      [id, googleSub, appleSub, avatarUrl],
    ),
  payout: (id) =>
    one("SELECT id, email, stripe_account_id, payouts_ready FROM users WHERE id = $1", [id]),
  setPayout: (id, accountId, ready) =>
    one(
      `UPDATE users SET stripe_account_id = $2, payouts_ready = $3, updated_at = now()
       WHERE id = $1
       RETURNING stripe_account_id, payouts_ready`,
      [id, accountId, ready]
    ),
  update: (id, { displayName, bio }) =>
    one(
      `UPDATE users SET display_name = $2, bio = $3, updated_at = now()
       WHERE id = $1
       RETURNING id, email, username, display_name, bio, avatar_url`,
      [id, displayName, bio]
    ),
  setAvatar: (id, filename) =>
    one(
      `UPDATE users SET avatar_url = $2, updated_at = now()
       WHERE id = $1
       RETURNING id, email, username, display_name, bio, avatar_url`,
      [id, filename]
    ),
  profile: (id) =>
    one(
      `SELECT users.id, users.username, users.display_name, users.bio, users.avatar_url, users.created_at,
              (SELECT COUNT(*) FROM spots WHERE spots.owner_id = users.id AND spots.is_available) AS spot_count
       FROM users
       WHERE users.id = $1`,
      [id]
    ),
};

export const ratings = {
  forUser: (userId) => many("SELECT role, average, count FROM user_ratings WHERE user_id = $1", [userId]),
};

export const spots = {
  inBounds: ({ minLat, maxLat, minLng, maxLng }, period = null) =>
    many(
      `${SPOT_SELECT}
       WHERE spots.is_available
         AND spots.lat BETWEEN $1 AND $2
         AND spots.lng BETWEEN $3 AND $4
         AND ($5::timestamptz IS NULL OR NOT EXISTS (${confirmedOverlap("spots.id", "$5", "$6")}))
         AND ($5::timestamptz IS NULL OR NOT EXISTS (${blockOverlap("spots.id", "$5", "$6")}))
       ORDER BY spots.id
       LIMIT 500`,
      [minLat, maxLat, minLng, maxLng, period?.from ?? null, period?.to ?? null]
    ),
  isBooked: (spotId, from, to, exceptRentalId = null) =>
    one(
      `SELECT (
         EXISTS (${confirmedOverlap("$1", "$2", "$3")} AND rentals.id IS DISTINCT FROM $4::bigint)
         OR EXISTS (${blockOverlap("$1", "$2", "$3")})
       ) AS booked`,
      [spotId, from, to, exceptRentalId]
    ).then((row) => row.booked),
  byId: (id) => one(`${SPOT_SELECT} WHERE spots.id = $1`, [id]),
  ownedBy: (userId) => many(`${SPOT_SELECT} WHERE spots.owner_id = $1 ORDER BY spots.id DESC`, [userId]),
  create: (ownerId, spot) =>
    one(
      `INSERT INTO spots (
         owner_id, title, description, address, postal_code, city, country_code, currency,
         lat, lng, price_per_hour, price_per_day, spot_type, is_covered, has_ev_charging,
         max_height_m, availability
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)
       RETURNING id`,
      [
        ownerId,
        spot.title,
        spot.description,
        spot.address,
        spot.postalCode,
        spot.city,
        spot.countryCode,
        spot.currency,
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
    ),
  update: (id, spot) =>
    one(
      `UPDATE spots SET
         title = $2, description = $3, address = $4, postal_code = $5, city = $6, country_code = $7,
         currency = $8, lat = $9, lng = $10, price_per_hour = $11, price_per_day = $12,
         spot_type = $13, is_covered = $14, has_ev_charging = $15, max_height_m = $16,
         availability = $17, updated_at = now()
       WHERE id = $1
       RETURNING id`,
      [
        id,
        spot.title,
        spot.description,
        spot.address,
        spot.postalCode,
        spot.city,
        spot.countryCode,
        spot.currency,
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
    ),
};

export const photos = {
  count: (spotId) =>
    one("SELECT COUNT(*) AS count FROM spot_photos WHERE spot_id = $1", [spotId]).then((row) => row.count),
  byId: (id) => one("SELECT * FROM spot_photos WHERE id = $1", [id]),
  create: (spotId, filename, sortOrder) =>
    one(
      `INSERT INTO spot_photos (spot_id, filename, sort_order)
       VALUES ($1, $2, $3)
       RETURNING *`,
      [spotId, filename, sortOrder]
    ),
  remove: (id) => one("DELETE FROM spot_photos WHERE id = $1 RETURNING *", [id]),
  setOrder: async (spotId, ids) => {
    for (const [index, id] of ids.entries()) {
      await pool.query("UPDATE spot_photos SET sort_order = $3 WHERE id = $1 AND spot_id = $2", [id, spotId, index]);
    }
  },
};

// Seen from user $2: the other participant, the last message and how many messages $2 has not read.
const CONVERSATION_SELECT = `
  SELECT conversations.id, conversations.created_at, conversations.last_message_at,
         other.id AS other_id, other.display_name AS other_name, other.avatar_url AS other_avatar_url,
         last.id AS last_id, last.sender_id AS last_sender_id, last.kind AS last_kind, last.body AS last_body,
         last.rental_status AS last_rental_status, last.created_at AS last_created_at,
         last_spot.title AS last_spot_title,
         COALESCE((
           SELECT json_agg(json_build_object(
             'id', a.id,
             'filename', a.filename,
             'original_name', a.original_name,
             'mime_type', a.mime_type,
             'size_bytes', a.size_bytes
           ) ORDER BY a.id)
           FROM message_attachments a
           WHERE a.message_id = last.id
         ), '[]'::json) AS last_attachments,
         (SELECT COUNT(*) FROM messages unread
          WHERE unread.conversation_id = conversations.id
            AND unread.sender_id <> $2
            AND unread.id > COALESCE(
              CASE WHEN conversations.user_a_id = $2 THEN conversations.user_a_last_read
                   ELSE conversations.user_b_last_read END, 0)) AS unread
  FROM conversations
  JOIN users AS other ON other.id = CASE WHEN conversations.user_a_id = $2
                                         THEN conversations.user_b_id ELSE conversations.user_a_id END
  LEFT JOIN LATERAL (
    SELECT * FROM messages WHERE messages.conversation_id = conversations.id ORDER BY messages.id DESC LIMIT 1
  ) AS last ON true
  LEFT JOIN spots AS last_spot ON last_spot.id = last.spot_id
`;

export const conversations = {
  open: (userId, otherId) =>
    one(
      `INSERT INTO conversations (user_a_id, user_b_id)
       VALUES (LEAST($1::bigint, $2::bigint), GREATEST($1::bigint, $2::bigint))
       ON CONFLICT (user_a_id, user_b_id) DO UPDATE SET user_a_id = EXCLUDED.user_a_id
       RETURNING id`,
      [userId, otherId]
    ).then((row) => row.id),
  forParticipant: (id, userId) =>
    one(
      `${CONVERSATION_SELECT}
       WHERE conversations.id = $1 AND $2 IN (conversations.user_a_id, conversations.user_b_id)`,
      [id, userId]
    ),
  forUser: (userId) =>
    many(
      `${CONVERSATION_SELECT}
       WHERE $1 IN (conversations.user_a_id, conversations.user_b_id)
       ORDER BY COALESCE(conversations.last_message_at, conversations.created_at) DESC
       LIMIT 200`,
      [userId, userId]
    ),
  markRead: (id, userId, messageId) =>
    one(
      `UPDATE conversations SET
         user_a_last_read = CASE WHEN user_a_id = $2 THEN GREATEST(COALESCE(user_a_last_read, 0), $3)
                                 ELSE user_a_last_read END,
         user_b_last_read = CASE WHEN user_b_id = $2 THEN GREATEST(COALESCE(user_b_last_read, 0), $3)
                                 ELSE user_b_last_read END
       WHERE id = $1 AND $2 IN (user_a_id, user_b_id)
       RETURNING id`,
      [id, userId, messageId]
    ),
  unreadTotal: (userId) =>
    one(
      `SELECT COUNT(*) AS count
       FROM conversations
       JOIN messages ON messages.conversation_id = conversations.id
       WHERE $1 IN (conversations.user_a_id, conversations.user_b_id)
         AND messages.sender_id <> $1
         AND messages.id > COALESCE(
           CASE WHEN conversations.user_a_id = $1 THEN conversations.user_a_last_read
                ELSE conversations.user_b_last_read END, 0)`,
      [userId]
    ).then((row) => row.count),
};

const MESSAGE_SELECT = `
  SELECT messages.*, spots.title AS spot_title,
         COALESCE((
           SELECT json_agg(json_build_object(
             'id', a.id,
             'filename', a.filename,
             'original_name', a.original_name,
             'mime_type', a.mime_type,
             'size_bytes', a.size_bytes
           ) ORDER BY a.id)
           FROM message_attachments a
           WHERE a.message_id = messages.id
         ), '[]'::json) AS attachments
  FROM messages
  LEFT JOIN spots ON spots.id = messages.spot_id
`;

export const messages = {
  forConversation: (conversationId) =>
    many(`${MESSAGE_SELECT} WHERE messages.conversation_id = $1 ORDER BY messages.id`, [conversationId]),
  attachmentFor: (id, conversationId) =>
    one(
      `SELECT a.id, a.filename, a.original_name, a.mime_type
       FROM message_attachments a
       JOIN messages ON messages.id = a.message_id
       WHERE a.id = $1 AND messages.conversation_id = $2`,
      [id, conversationId],
    ),
  // Also moves the conversation up the list and marks the message as read for its sender.
  create: async (
    conversationId,
    senderId,
    { kind = "text", body = "", spotId = null, rentalId = null, rentalStatus = null },
    files = []
  ) => {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const inserted = await client.query(
        `WITH inserted AS (
           INSERT INTO messages (conversation_id, sender_id, kind, body, spot_id, rental_id, rental_status)
           VALUES ($1, $2, $3, $4, $5, $6, $7)
           RETURNING *
         ), touched AS (
           UPDATE conversations SET
             last_message_at = inserted.created_at,
             user_a_last_read = CASE WHEN user_a_id = $2 THEN inserted.id ELSE user_a_last_read END,
             user_b_last_read = CASE WHEN user_b_id = $2 THEN inserted.id ELSE user_b_last_read END
           FROM inserted
           WHERE conversations.id = inserted.conversation_id
         )
         SELECT inserted.*, spots.title AS spot_title
         FROM inserted
         LEFT JOIN spots ON spots.id = inserted.spot_id`,
        [conversationId, senderId, kind, body, spotId, rentalId, rentalStatus]
      );
      const saved = inserted.rows[0];
      const attachments = [];
      for (const file of files) {
        const result = await client.query(
          `INSERT INTO message_attachments (message_id, filename, original_name, mime_type, size_bytes)
           VALUES ($1, $2, $3, $4, $5)
           RETURNING *`,
          [saved.id, file.filename, file.originalName, file.mimeType, file.sizeBytes]
        );
        attachments.push(result.rows[0]);
      }
      await client.query("COMMIT");
      return { ...saved, attachments };
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  },
};

const RENTAL_SELECT = `
  SELECT rentals.*, spots.owner_id, conversations.id AS conversation_id,
         spots.title AS spot_title, spots.address AS spot_address,
         spots.postal_code AS spot_postal_code, spots.city AS spot_city,
         owner.display_name AS owner_name, owner.email AS owner_email,
         renter.display_name AS renter_name, renter.email AS renter_email,
         EXISTS (
           SELECT 1 FROM reviews WHERE reviews.rental_id = rentals.id AND reviews.reviewer_id = $2
         ) AS reviewed
  FROM rentals
  JOIN spots ON spots.id = rentals.spot_id
  JOIN users AS owner ON owner.id = spots.owner_id
  JOIN users AS renter ON renter.id = rentals.renter_id
  LEFT JOIN conversations
    ON conversations.user_a_id = LEAST(spots.owner_id, rentals.renter_id)
   AND conversations.user_b_id = GREATEST(spots.owner_id, rentals.renter_id)
`;

export const rentals = {
  // Every rental between the two users, whoever owns the spot. $2 is the viewer.
  between: (userId, otherId) =>
    many(
      `${RENTAL_SELECT}
       WHERE (rentals.renter_id = $1 AND spots.owner_id = $3) OR (rentals.renter_id = $3 AND spots.owner_id = $1)
       ORDER BY rentals.starts_at`,
      [userId, userId, otherId]
    ),
  byId: (id, userId) => one(`${RENTAL_SELECT} WHERE rentals.id = $1`, [id, userId]),
  forUser: (userId) =>
    many(
      `${RENTAL_SELECT}
       WHERE spots.owner_id = $1 OR rentals.renter_id = $1
       ORDER BY rentals.starts_at DESC
       LIMIT 300`,
      [userId, userId]
    ),
  create: (spotId, renterId, startsAt, endsAt, rateUnit = "hour", quote) =>
    one(
      `INSERT INTO rentals (
         spot_id, renter_id, starts_at, ends_at, rate_unit,
         currency, owner_amount_cents, fee_cents, total_cents
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING id`,
      [
        spotId,
        renterId,
        startsAt,
        endsAt,
        rateUnit === "day" ? "day" : "hour",
        quote.currency.toUpperCase(),
        quote.ownerCents,
        quote.feeCents,
        quote.totalCents,
      ]
    ),
  markAwaitingPayment: async (id, spotId, nextStatus = "awaiting_payment") => {
    const status = nextStatus === "confirmed" ? "confirmed" : "awaiting_payment";
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT id FROM spots WHERE id = $1 FOR UPDATE", [spotId]);
      const rental = await client.query("SELECT starts_at, ends_at, status FROM rentals WHERE id = $1 FOR UPDATE", [id]);
      const row = rental.rows[0];
      if (!row || row.status !== "requested") {
        await client.query("ROLLBACK");
        return null;
      }
      const clash = await client.query(
        `SELECT 1 FROM rentals
         WHERE spot_id = $1 AND id <> $2
           AND (
             status = 'confirmed'
             OR (status = 'awaiting_payment' AND accepted_at > now() - interval '1 hour')
           )
           AND starts_at < $4 AND ends_at > $3`,
        [spotId, id, row.starts_at, row.ends_at]
      );
      if (clash.rows.length) {
        await client.query("ROLLBACK");
        return { conflict: true };
      }
      const updated = await client.query(
        `UPDATE rentals
         SET status = $2, accepted_at = now()
         WHERE id = $1 AND status = 'requested'
         RETURNING id`,
        [id, status]
      );
      await client.query("COMMIT");
      return updated.rows[0] ?? null;
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  },
  savePayment: (id, payment) =>
    one(
      `UPDATE rentals
       SET currency = COALESCE(currency, $2),
           owner_amount_cents = COALESCE(owner_amount_cents, $3),
           fee_cents = COALESCE(fee_cents, $4),
           total_cents = COALESCE(total_cents, $5),
           payment_intent_id = $6, stripe_account_id = $7
       WHERE id = $1 AND status = 'awaiting_payment'
       RETURNING id`,
      [
        id,
        payment.currency.toUpperCase(),
        payment.ownerCents,
        payment.feeCents,
        payment.totalCents,
        payment.paymentIntentId,
        payment.stripeAccountId,
      ]
    ),
  markPaid: (id) =>
    one(
      `UPDATE rentals
       SET status = 'confirmed'
       WHERE id = $1 AND status = 'awaiting_payment'
       RETURNING id`,
      [id]
    ),
  byPaymentIntent: (paymentIntentId) =>
    one(`${RENTAL_SELECT} WHERE rentals.payment_intent_id = $1`, [paymentIntentId, 0]),
  confirmedSpotIds: (userId, spotIds) =>
    many(
      `SELECT spot_id FROM rentals
       WHERE renter_id = $1 AND status = 'confirmed' AND spot_id = ANY($2::bigint[])`,
      [userId, spotIds]
    ).then((rows) => rows.map((row) => Number(row.spot_id))),
  unpaidPastWindow: () =>
    many(
      `SELECT id, payment_intent_id, stripe_account_id, renter_id,
              owner_amount_cents, fee_cents, total_cents, currency
       FROM rentals
       WHERE status = 'awaiting_payment'
         AND accepted_at <= now() - interval '1 hour'`,
      []
    ),
  expire: (id) =>
    one(
      `UPDATE rentals SET status = 'expired'
       WHERE id = $1 AND status = 'awaiting_payment'
       RETURNING id`,
      [id]
    ),
  setStatus: (id, status) => one("UPDATE rentals SET status = $2 WHERE id = $1 RETURNING id", [id, status]),
  forSpotInRange: (spotId, from, to) =>
    many(
      `SELECT starts_at, ends_at, status FROM rentals
       WHERE spot_id = $1
         AND (
           status IN ('requested', 'confirmed')
           OR (status = 'awaiting_payment' AND accepted_at > now() - interval '1 hour')
         )
         AND starts_at < $3 AND ends_at > $2
       ORDER BY starts_at`,
      [spotId, from, to]
    ),
};

export const spotBlocks = {
  inRange: (spotId, from, to) =>
    many(
      `SELECT id, starts_at, ends_at FROM spot_blocks
       WHERE spot_id = $1 AND starts_at < $3 AND ends_at > $2
       ORDER BY starts_at`,
      [spotId, from, to]
    ),
  overlapping: (spotId, from, to) =>
    many(
      `SELECT id, starts_at, ends_at FROM spot_blocks
       WHERE spot_id = $1 AND starts_at < $3 AND ends_at > $2`,
      [spotId, from, to]
    ),
  create: (spotId, from, to) =>
    one(
      `INSERT INTO spot_blocks (spot_id, starts_at, ends_at)
       VALUES ($1, $2, $3)
       RETURNING id, starts_at, ends_at`,
      [spotId, from, to]
    ),
  removeOverlapping: (spotId, from, to) =>
    many(
      `DELETE FROM spot_blocks
       WHERE spot_id = $1 AND starts_at < $3 AND ends_at > $2
       RETURNING id`,
      [spotId, from, to]
    ),
  setRange: async (spotId, from, to, blocked) => {
    const fromDate = new Date(from);
    const toDate = new Date(to);
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const { rows: nearby } = await client.query(
        `SELECT id, starts_at, ends_at FROM spot_blocks
         WHERE spot_id = $1 AND starts_at <= $3 AND ends_at >= $2
         FOR UPDATE`,
        [spotId, fromDate, toDate]
      );
      if (nearby.length) {
        await client.query("DELETE FROM spot_blocks WHERE id = ANY($1::bigint[])", [nearby.map((row) => row.id)]);
      }
      if (blocked) {
        const merged = mergeIntervals([
          ...nearby.map((row) => ({ start: new Date(row.starts_at), end: new Date(row.ends_at) })),
          { start: fromDate, end: toDate },
        ]);
        for (const interval of merged) {
          await client.query(
            "INSERT INTO spot_blocks (spot_id, starts_at, ends_at) VALUES ($1, $2, $3)",
            [spotId, interval.start, interval.end]
          );
        }
      } else {
        for (const row of nearby) {
          const start = new Date(row.starts_at);
          const end = new Date(row.ends_at);
          if (start < fromDate) {
            await client.query(
              "INSERT INTO spot_blocks (spot_id, starts_at, ends_at) VALUES ($1, $2, $3)",
              [spotId, start, fromDate]
            );
          }
          if (end > toDate) {
            await client.query(
              "INSERT INTO spot_blocks (spot_id, starts_at, ends_at) VALUES ($1, $2, $3)",
              [spotId, toDate, end]
            );
          }
        }
      }
      await client.query("COMMIT");
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  },
};

function mergeIntervals(intervals) {
  const sorted = [...intervals].sort((left, right) => left.start - right.start);
  const merged = [];
  for (const interval of sorted) {
    const last = merged[merged.length - 1];
    if (!last || last.end < interval.start) merged.push({ start: interval.start, end: interval.end });
    else if (interval.end > last.end) last.end = interval.end;
  }
  return merged;
}

export const reviews = {
  byId: (id) => one("SELECT * FROM reviews WHERE id = $1", [id]),
  visibleFor: (userId, role) =>
    many(
      `SELECT visible_reviews.id, visible_reviews.rating, visible_reviews.comment, visible_reviews.created_at,
              visible_reviews.reviewee_role, visible_reviews.reviewer_id, users.display_name AS reviewer_name,
              COALESCE((
                SELECT json_agg(json_build_object('id', p.id, 'filename', p.filename) ORDER BY p.sort_order, p.id)
                FROM review_photos p WHERE p.review_id = visible_reviews.id
              ), '[]'::json) AS photos
       FROM visible_reviews
       JOIN users ON users.id = visible_reviews.reviewer_id
       WHERE visible_reviews.reviewee_id = $1 AND visible_reviews.reviewee_role = $2
       ORDER BY visible_reviews.created_at DESC
       LIMIT 100`,
      [userId, role]
    ),
  create: ({ rentalId, reviewerId, revieweeId, revieweeRole, rating, comment }) =>
    one(
      `INSERT INTO reviews (rental_id, reviewer_id, reviewee_id, reviewee_role, rating, comment)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id`,
      [rentalId, reviewerId, revieweeId, revieweeRole, rating, comment]
    ),
};

export const reviewPhotos = {
  count: (reviewId) =>
    one("SELECT COUNT(*) AS count FROM review_photos WHERE review_id = $1", [reviewId]).then((row) => row.count),
  create: (reviewId, filename, sortOrder) =>
    one(
      `INSERT INTO review_photos (review_id, filename, sort_order)
       VALUES ($1, $2, $3)
       RETURNING *`,
      [reviewId, filename, sortOrder]
    ),
};

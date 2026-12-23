CREATE TABLE IF NOT EXISTS users (
  id            BIGSERIAL PRIMARY KEY,
  email         TEXT NOT NULL UNIQUE,
  username      TEXT NOT NULL CHECK (username ~ '^[A-Za-z0-9_.]{3,30}$'),
  password_hash TEXT,
  google_sub    TEXT,
  display_name  TEXT NOT NULL,
  bio           TEXT NOT NULL DEFAULT '',
  avatar_url    TEXT,
  phone         TEXT,
  email_verified_at TIMESTAMPTZ,
  token_version INTEGER NOT NULL DEFAULT 0,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS spots (
  id              BIGSERIAL PRIMARY KEY,
  owner_id        BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title           TEXT NOT NULL,
  description     TEXT NOT NULL DEFAULT '',
  address         TEXT NOT NULL,
  postal_code     TEXT NOT NULL DEFAULT '',
  city            TEXT NOT NULL DEFAULT '',
  country_code    CHAR(2) NOT NULL CHECK (country_code ~ '^[A-Z]{2}$'),
  lat             DOUBLE PRECISION NOT NULL CHECK (lat BETWEEN -90 AND 90),
  lng             DOUBLE PRECISION NOT NULL CHECK (lng BETWEEN -180 AND 180),
  price_per_hour  NUMERIC(8, 2) CHECK (price_per_hour IS NULL OR price_per_hour > 0),
  price_per_day   NUMERIC(8, 2) CHECK (price_per_day IS NULL OR price_per_day > 0),
  currency        CHAR(3) NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  spot_type       TEXT NOT NULL DEFAULT 'outdoor'
                  CHECK (spot_type IN ('garage', 'underground', 'driveway', 'courtyard', 'outdoor')),
  is_covered      BOOLEAN NOT NULL DEFAULT false,
  has_ev_charging BOOLEAN NOT NULL DEFAULT false,
  max_height_m    NUMERIC(4, 2) CHECK (max_height_m IS NULL OR max_height_m > 0),
  availability    TEXT NOT NULL DEFAULT '',
  is_available    BOOLEAN NOT NULL DEFAULT true,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT spots_has_price CHECK (price_per_hour IS NOT NULL OR price_per_day IS NOT NULL)
);

-- Upgrades databases created with an earlier version of this schema.
ALTER TABLE users ADD COLUMN IF NOT EXISTS username TEXT;
UPDATE users
SET username = left(regexp_replace(split_part(email, '@', 1), '[^A-Za-z0-9_.]', '', 'g'), 20) || '_' || id
WHERE username IS NULL;
ALTER TABLE users ALTER COLUMN username SET NOT NULL;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'users_username_check') THEN
    ALTER TABLE users ADD CONSTRAINT users_username_check CHECK (username ~ '^[A-Za-z0-9_.]{3,30}$');
  END IF;
END $$;
CREATE UNIQUE INDEX IF NOT EXISTS users_username_key ON users (lower(username));
ALTER TABLE users ADD COLUMN IF NOT EXISTS bio TEXT NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_url TEXT;
ALTER TABLE users ALTER COLUMN password_hash DROP NOT NULL;
ALTER TABLE users ADD COLUMN IF NOT EXISTS google_sub TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS users_google_sub_key ON users (google_sub) WHERE google_sub IS NOT NULL;
ALTER TABLE users ADD COLUMN IF NOT EXISTS apple_sub TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS users_apple_sub_key ON users (apple_sub) WHERE apple_sub IS NOT NULL;

ALTER TABLE spots ADD COLUMN IF NOT EXISTS country_code CHAR(2) NOT NULL DEFAULT 'FR'
  CHECK (country_code ~ '^[A-Z]{2}$');
ALTER TABLE spots ALTER COLUMN country_code DROP DEFAULT;
ALTER TABLE spots DROP COLUMN IF EXISTS country;
ALTER TABLE spots ALTER COLUMN currency DROP DEFAULT;
ALTER TABLE spots ALTER COLUMN price_per_hour DROP NOT NULL;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'spots_has_price') THEN
    ALTER TABLE spots ADD CONSTRAINT spots_has_price
      CHECK (price_per_hour IS NOT NULL OR price_per_day IS NOT NULL);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS spots_location_idx ON spots (lat, lng) WHERE is_available;
CREATE INDEX IF NOT EXISTS spots_owner_idx ON spots (owner_id);

CREATE TABLE IF NOT EXISTS spot_photos (
  id         BIGSERIAL PRIMARY KEY,
  spot_id    BIGINT NOT NULL REFERENCES spots(id) ON DELETE CASCADE,
  filename   TEXT NOT NULL,
  sort_order SMALLINT NOT NULL DEFAULT 0 CHECK (sort_order BETWEEN 0 AND 9),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS spot_photos_spot_idx ON spot_photos (spot_id, sort_order);

-- Owner-blocked periods. Each row is typically one local calendar day [starts_at, ends_at).
CREATE TABLE IF NOT EXISTS spot_blocks (
  id         BIGSERIAL PRIMARY KEY,
  spot_id    BIGINT NOT NULL REFERENCES spots(id) ON DELETE CASCADE,
  starts_at  TIMESTAMPTZ NOT NULL,
  ends_at    TIMESTAMPTZ NOT NULL,
  CHECK (ends_at > starts_at)
);

CREATE INDEX IF NOT EXISTS spot_blocks_spot_idx ON spot_blocks (spot_id, starts_at);

-- Conversations used to be per spot and renter, with rentals hanging off them. They are now one per
-- pair of users, so the old chat and booking tables cannot be upgraded in place: drop them (demo data
-- is reseeded with `npm run db:reset`).
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns WHERE table_name = 'conversations' AND column_name = 'spot_id'
  ) THEN
    DROP TABLE IF EXISTS reviews, rentals, messages, conversations CASCADE;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS conversations (
  id               BIGSERIAL PRIMARY KEY,
  user_a_id        BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_b_id        BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_a_last_read BIGINT,
  user_b_last_read BIGINT,
  last_message_at  TIMESTAMPTZ,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (user_a_id < user_b_id),
  UNIQUE (user_a_id, user_b_id)
);

CREATE INDEX IF NOT EXISTS conversations_user_b_idx ON conversations (user_b_id);

CREATE TABLE IF NOT EXISTS rentals (
  id         BIGSERIAL PRIMARY KEY,
  spot_id    BIGINT NOT NULL REFERENCES spots(id) ON DELETE CASCADE,
  renter_id  BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  starts_at  TIMESTAMPTZ NOT NULL,
  ends_at    TIMESTAMPTZ NOT NULL,
  status     TEXT NOT NULL DEFAULT 'requested'
             CHECK (status IN ('requested', 'awaiting_payment', 'confirmed', 'declined', 'cancelled', 'expired')),
  accepted_at TIMESTAMPTZ,
  rate_unit  TEXT NOT NULL DEFAULT 'hour' CHECK (rate_unit IN ('hour', 'day')),
  currency    CHAR(3),
  owner_amount_cents INTEGER,
  fee_cents   INTEGER,
  total_cents INTEGER,
  payment_intent_id TEXT,
  stripe_account_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (ends_at > starts_at)
);

CREATE INDEX IF NOT EXISTS rentals_spot_idx ON rentals (spot_id, starts_at);
CREATE INDEX IF NOT EXISTS rentals_renter_idx ON rentals (renter_id);

-- Best-effort. The API also locks the spot row when a request is accepted.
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
EXCEPTION
  WHEN insufficient_privilege THEN NULL;
  WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS messages (
  id              BIGSERIAL PRIMARY KEY,
  conversation_id BIGINT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  sender_id       BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind            TEXT NOT NULL DEFAULT 'text' CHECK (kind IN ('text', 'rental')),
  body            TEXT NOT NULL DEFAULT '',
  spot_id         BIGINT REFERENCES spots(id) ON DELETE SET NULL,
  rental_id       BIGINT REFERENCES rentals(id) ON DELETE CASCADE,
  rental_status   TEXT CHECK (rental_status IS NULL OR rental_status IN ('requested', 'confirmed', 'declined', 'cancelled', 'expired')),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT messages_kind_shape CHECK (
    (kind = 'text' AND rental_id IS NULL)
    OR (kind = 'rental' AND rental_id IS NOT NULL AND rental_status IS NOT NULL)
  )
);

-- Existing DBs still have the old unnamed CHECK that required a non-empty text body.
ALTER TABLE messages DROP CONSTRAINT IF EXISTS messages_check;
ALTER TABLE messages DROP CONSTRAINT IF EXISTS messages_check1;
ALTER TABLE messages DROP CONSTRAINT IF EXISTS messages_kind_shape;
ALTER TABLE messages ADD CONSTRAINT messages_kind_shape CHECK (
  (kind = 'text' AND rental_id IS NULL)
  OR (kind = 'rental' AND rental_id IS NOT NULL AND rental_status IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS messages_conversation_idx ON messages (conversation_id, id);

CREATE TABLE IF NOT EXISTS message_attachments (
  id            BIGSERIAL PRIMARY KEY,
  message_id    BIGINT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  filename      TEXT NOT NULL,
  original_name TEXT NOT NULL,
  mime_type     TEXT NOT NULL,
  size_bytes    INTEGER NOT NULL CHECK (size_bytes > 0),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS message_attachments_message_idx ON message_attachments (message_id);

CREATE TABLE IF NOT EXISTS reviews (
  id            BIGSERIAL PRIMARY KEY,
  rental_id     BIGINT NOT NULL REFERENCES rentals(id) ON DELETE CASCADE,
  reviewer_id   BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reviewee_id   BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reviewee_role TEXT NOT NULL CHECK (reviewee_role IN ('owner', 'renter')),
  rating        SMALLINT NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment       TEXT NOT NULL DEFAULT '',
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (rental_id, reviewer_id),
  CHECK (reviewer_id <> reviewee_id)
);

CREATE INDEX IF NOT EXISTS reviews_reviewee_idx ON reviews (reviewee_id, reviewee_role, created_at DESC);

CREATE TABLE IF NOT EXISTS review_photos (
  id         BIGSERIAL PRIMARY KEY,
  review_id  BIGINT NOT NULL REFERENCES reviews(id) ON DELETE CASCADE,
  filename   TEXT NOT NULL,
  sort_order SMALLINT NOT NULL DEFAULT 0 CHECK (sort_order BETWEEN 0 AND 2),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS review_photos_review_idx ON review_photos (review_id, sort_order);

-- A review stays hidden until the other party has reviewed too, or the 14-day review window has closed.
CREATE OR REPLACE VIEW visible_reviews AS
SELECT r.*
FROM reviews r
JOIN rentals rt ON rt.id = r.rental_id
WHERE rt.ends_at + INTERVAL '14 days' < now()
   OR EXISTS (
     SELECT 1 FROM reviews other
     WHERE other.rental_id = r.rental_id AND other.reviewer_id = r.reviewee_id
   );

CREATE OR REPLACE VIEW user_ratings AS
SELECT reviewee_id AS user_id, reviewee_role AS role,
       ROUND(AVG(rating), 1) AS average, COUNT(*) AS count
FROM visible_reviews
GROUP BY reviewee_id, reviewee_role;

ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified_at TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS token_version INTEGER NOT NULL DEFAULT 0;
-- Existing accounts were created before confirmation existed. Do not touch rows already left unverified on purpose.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM users)
     AND NOT EXISTS (SELECT 1 FROM users WHERE email_verified_at IS NOT NULL) THEN
    UPDATE users SET email_verified_at = created_at;
  END IF;
END $$;

ALTER TABLE users ADD COLUMN IF NOT EXISTS stripe_account_id TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS payouts_ready BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE rentals ADD COLUMN IF NOT EXISTS currency CHAR(3);
ALTER TABLE rentals ADD COLUMN IF NOT EXISTS owner_amount_cents INTEGER;
ALTER TABLE rentals ADD COLUMN IF NOT EXISTS fee_cents INTEGER;
ALTER TABLE rentals ADD COLUMN IF NOT EXISTS total_cents INTEGER;
ALTER TABLE rentals ADD COLUMN IF NOT EXISTS payment_intent_id TEXT;
ALTER TABLE rentals ADD COLUMN IF NOT EXISTS stripe_account_id TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS rentals_payment_intent_key
  ON rentals (payment_intent_id) WHERE payment_intent_id IS NOT NULL;

ALTER TABLE rentals ADD COLUMN IF NOT EXISTS accepted_at TIMESTAMPTZ;
ALTER TABLE rentals ADD COLUMN IF NOT EXISTS rate_unit TEXT NOT NULL DEFAULT 'hour';
ALTER TABLE rentals DROP CONSTRAINT IF EXISTS rentals_status_check;
ALTER TABLE rentals ADD CONSTRAINT rentals_status_check
  CHECK (status IN ('requested', 'awaiting_payment', 'confirmed', 'declined', 'cancelled', 'expired'));
ALTER TABLE rentals DROP CONSTRAINT IF EXISTS rentals_rate_unit_check;
ALTER TABLE rentals ADD CONSTRAINT rentals_rate_unit_check CHECK (rate_unit IN ('hour', 'day'));
ALTER TABLE messages DROP CONSTRAINT IF EXISTS messages_rental_status_check;
ALTER TABLE messages ADD CONSTRAINT messages_rental_status_check
  CHECK (rental_status IS NULL OR rental_status IN ('requested', 'confirmed', 'declined', 'cancelled', 'expired'));

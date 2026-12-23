# Kypsea

Find parking on a map, tap a price, and chat with the owner to rent the spot. One Expo app for iOS and Android, plus a Node API backed by PostgreSQL for accounts, listings, and live chat.

## What you can do

- Explore a map of user-listed parking spots, shown by price (hourly, or daily when the owner only set a daily rate)
- List a spot with an hourly rate, a daily rate, or both (at least one is required), plus optional photos (up to 10). Owners can edit a listing later from Bookings.
- Search by place and dates: the map only shows spots with no confirmed booking overlapping the period (now to +1 h by default)
- Book a spot for the searched dates from its card on the map; the owner accepts or declines in the chat
- Profiles show two ratings, as owner and as renter, each linking to its list of reviews. Each side can review the other within 14 days after a confirmed rental ends; a review stays hidden until both have reviewed or the 14 days are over
- Tap a price to open a details card (address, hourly and daily price, type, covered, EV charging, height limit, availability)
- Message other users in real time: one conversation per person, with unread counts. Messages sent from a spot's card are tagged with that spot, and each booking step (requested, accepted, declined, cancelled) appears in the conversation, with the accept and decline buttons on the latest one
- Navigate with the bottom tab bar: Map, Bookings (requests on the spots you own, and the spots you rent), Messages and Account
- List your own parking spot so it appears on the map

The database is seeded with 30 listings: 26 around Paris, Boulogne and La Défense (EUR), 2 in London (GBP) and 2 in New York (USD). Demo accounts (password `kypsea123`):

- `lea@kypsea.app`
- `marc@kypsea.app`
- `nina@kypsea.app`
- `tom@kypsea.app`
- `sara@kypsea.app`

Use two accounts (or two phones) to try the renter/owner chat.

## Prerequisites

- Node.js 22 or newer
- PostgreSQL 14 or newer
- Expo Go on your phone, or an iOS Simulator / Android emulator

## Set up the database

```bash
cd server
npm install
cp .env.example .env   # then fill in the values
npm run db:setup
```

`db:setup` uses `PG_SUPERUSER_PASSWORD` to create the `kypsea` role and database from `DATABASE_URL`, applies `db/schema.sql`, and loads the demo data. It is safe to run again.

Other database commands:

- `npm run db:seed` applies the schema and seeds only if the spots table is empty
- `npm run db:reset` wipes all users, spots and chats, then reloads the demo data

## Run it

In one terminal:

```bash
cd server
npm start
```

In another:

```bash
npm install
npx expo start
```

Scan the QR code with Expo Go. The app talks to `http://<your-computer>:4000`. Keep the phone and computer on the same Wi-Fi.

If the map loads but spots do not, set your machine’s LAN IP:

```bash
# Windows PowerShell example
$env:EXPO_PUBLIC_API_URL="http://192.168.1.20:4000"
npx expo start
```

## Translations

The app follows the phone language (French or English, English as fallback). Every UI text lives in `locales/fr.json` and `locales/en.json`, both with the same keys, and screens read them with `t("section.key")`. Prices, numbers and times are formatted for the phone's locale by `lib/format.ts`.

A spot's currency comes from the country where the spot is, not from the viewer's phone: the server derives it from `country_code` when the spot is created, so a London spot is always in GBP. The viewer's locale only changes how the amount is written (`3,50 £` in French, `£3.50` in English).

The API never returns display text for errors, only a code such as `INVALID_CREDENTIALS`; the app translates it from the `errors` section of the locale files.

## Project layout

- `app/` — screens; `app/(tabs)/` holds the tab bar screens (map, bookings, messages, account), the rest open on top (auth, search, offer a spot, chat, profiles, review lists, leaving a review)
- `components/` — shared UI (profile, rental card, date field, avatar, ratings)
- `locales/` — translation files, one per language
- `lib/` — API client, auth session, translations setup, formatting helpers
- `server/src/` — Express API and WebSocket chat
- `server/db/` — PostgreSQL schema and demo seed data
- `server/scripts/` — database setup and seed commands

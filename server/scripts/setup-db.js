import pg from "pg";
import { assertLocalDatabase } from "../src/pg-config.js";
import { applySchema, seed } from "./lib.js";

assertLocalDatabase();
const target = new URL(process.env.DATABASE_URL);
const appUser = decodeURIComponent(target.username);
const appPassword = decodeURIComponent(target.password);
const appDb = target.pathname.slice(1);

const superPassword = process.env.PG_SUPERUSER_PASSWORD;
if (!superPassword) {
  throw new Error("PG_SUPERUSER_PASSWORD is not set in server/.env.");
}

const admin = new pg.Client({
  host: target.hostname,
  port: Number(target.port || 5432),
  user: process.env.PG_SUPERUSER || "postgres",
  password: superPassword,
  database: "postgres",
});

await admin.connect();

const role = await admin.query("SELECT 1 FROM pg_roles WHERE rolname = $1", [appUser]);
const quotedPassword = appPassword.replace(/'/g, "''");
if (role.rowCount === 0) {
  await admin.query(`CREATE ROLE "${appUser}" LOGIN PASSWORD '${quotedPassword}'`);
  console.log(`Created role ${appUser}`);
} else {
  await admin.query(`ALTER ROLE "${appUser}" WITH LOGIN PASSWORD '${quotedPassword}'`);
}

const db = await admin.query("SELECT 1 FROM pg_database WHERE datname = $1", [appDb]);
if (db.rowCount === 0) {
  await admin.query(`CREATE DATABASE "${appDb}" OWNER "${appUser}"`);
  console.log(`Created database ${appDb}`);
}

await admin.end();

const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
await applySchema(client);
await seed(client, { reset: process.argv.includes("--reset") });
await client.end();

console.log("Database ready.");

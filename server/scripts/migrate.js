import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { pgConfig } from "../src/pg-config.js";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "db");
const client = new pg.Client(pgConfig());
await client.connect();
await client.query(`
  CREATE TABLE IF NOT EXISTS schema_migrations (
    id TEXT PRIMARY KEY,
    applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )
`);

async function apply(id, sql) {
  const { rows } = await client.query("SELECT 1 FROM schema_migrations WHERE id = $1", [id]);
  if (rows.length > 0) {
    console.log(`skip ${id}`);
    return;
  }
  await client.query("BEGIN");
  try {
    await client.query(sql);
    await client.query("INSERT INTO schema_migrations (id) VALUES ($1)", [id]);
    await client.query("COMMIT");
    console.log(`applied ${id}`);
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  }
}

await apply("001_schema", await fs.readFile(path.join(root, "schema.sql"), "utf8"));

const migrationsDir = path.join(root, "migrations");
let names = [];
try {
  names = (await fs.readdir(migrationsDir)).filter((name) => name.endsWith(".sql")).sort();
} catch (err) {
  if (err.code !== "ENOENT") throw err;
}
for (const name of names) {
  await apply(name, await fs.readFile(path.join(migrationsDir, name), "utf8"));
}

await client.end();
console.log("Migrations done. Demo accounts were not loaded.");

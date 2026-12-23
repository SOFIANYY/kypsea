import pg from "pg";
import { assertLocalDatabase } from "../src/pg-config.js";
import { applySchema, seed } from "./lib.js";

assertLocalDatabase();

const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
await applySchema(client);
await seed(client, { reset: process.argv.includes("--reset") });
await client.end();

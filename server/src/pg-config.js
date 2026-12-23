/** Pool options for local Postgres and for Supabase. Does not open a connection. */
export function pgConfig(connectionString = process.env.DATABASE_URL) {
  if (!connectionString) {
    throw new Error("DATABASE_URL is not set. Copy server/.env.example to server/.env and fill it in.");
  }
  let hostname = "";
  let port = "";
  try {
    const url = new URL(connectionString);
    hostname = url.hostname;
    port = url.port;
  } catch {
    // A non-URL libpq string still works as connectionString.
  }
  if (port === "6543") {
    throw new Error(
      "Supabase port 6543 is the transaction pooler. Use the session pooler on port 5432 in DATABASE_URL.",
    );
  }
  const supabase = hostname.endsWith(".supabase.co") || hostname.endsWith(".supabase.com");
  let connection = connectionString;
  if ((supabase || process.env.DATABASE_SSL === "require") && !/sslmode=/.test(connection)) {
    connection += connection.includes("?") ? "&sslmode=no-verify" : "?sslmode=no-verify";
  }
  return { connectionString: connection };
}

export function assertLocalDatabase(connectionString = process.env.DATABASE_URL) {
  let hostname = "";
  try {
    hostname = new URL(connectionString).hostname;
  } catch {
    throw new Error("DATABASE_URL is not a valid URL.");
  }
  if (hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1") return;
  throw new Error(
    `Refusing to create roles or load demo data on ${hostname}. On Supabase run: npm run db:migrate`,
  );
}

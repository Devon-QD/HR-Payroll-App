import pg from "pg";

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  console.error("DATABASE_URL is not set");
  process.exit(1);
}

const client = new pg.Client({ connectionString });
try {
  await client.connect();
  await client.query("SELECT 1");
  await client.end();
  process.exit(0);
} catch (error) {
  try {
    await client.end();
  } catch {
    // ignore
  }
  console.error(
    error instanceof Error ? error.message : "Database connection failed",
  );
  process.exit(1);
}

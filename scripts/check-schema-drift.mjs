#!/usr/bin/env node
/**
 * Fails when prisma/schema.prisma and prisma/migrations disagree (database
 * audit 2026-12-19, M4). `prisma migrate status` only checks that a database
 * has run every migration; this replays the migrations into a throw-away
 * shadow database and compares the result with the schema.
 *
 * Needs SHADOW_DATABASE_URL: an EMPTY database Prisma may wipe. Never point
 * it at staging or production. prisma.config.ts passes it to Prisma.
 *
 *   SHADOW_DATABASE_URL=postgresql://…/hr_shadow npm run check:schema-drift
 *
 * Some indexes cannot be written in schema.prisma (partial indexes with a
 * WHERE clause, expression indexes). Migrations create them by hand, so
 * Prisma always offers to drop or re-create them; those statements are
 * expected and ignored. Anything else is drift and fails the check.
 */
import { spawnSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";

const MIGRATIONS = "prisma/migrations";
const SCHEMA = "prisma/schema.prisma";

if (!process.env.SHADOW_DATABASE_URL?.trim()) {
  console.error(
    "SHADOW_DATABASE_URL is not set. Point it at an empty database Prisma may wipe (never staging or production).",
  );
  process.exit(2);
}

/** Indexes the migrations create that schema.prisma cannot describe. */
function handWrittenIndexNames(sqlFiles) {
  const names = new Set();
  const create = /CREATE\s+(?:UNIQUE\s+)?INDEX\s+(?:CONCURRENTLY\s+)?(?:IF\s+NOT\s+EXISTS\s+)?"([^"]+)"\s+ON\s+[^;]*?;/gis;
  for (const sql of sqlFiles) {
    for (const match of sql.replace(/--.*$/gm, "").matchAll(create)) {
      const statement = match[0];
      const columns = statement.slice(statement.indexOf("("));
      const partial = /\)\s*WHERE\s/is.test(statement);
      const expression = /USING\s+(gin|gist|brin|hash)/i.test(statement) || /\(\s*(lower|upper|coalesce|md5|date|\()/i.test(columns);
      if (partial || expression) names.add(match[1]);
    }
  }
  return names;
}

function migrationSql() {
  return readdirSync(MIGRATIONS, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => readFileSync(path.join(MIGRATIONS, entry.name, "migration.sql"), "utf8"));
}

const result = spawnSync(
  "npx",
  ["prisma", "migrate", "diff", "--from-migrations", MIGRATIONS, "--to-schema", SCHEMA, "--script"],
  { encoding: "utf8", env: process.env },
);
if (result.status !== 0) {
  process.stderr.write(result.stderr ?? "");
  process.stdout.write(result.stdout ?? "");
  console.error("prisma migrate diff did not run.");
  process.exit(2);
}

const allowed = handWrittenIndexNames(migrationSql());
const statements = (result.stdout ?? "")
  .replace(/--.*$/gm, "")
  .split(";")
  .map((part) => part.trim())
  .filter(Boolean);

const drift = statements.filter((statement) => {
  const index = /^(?:DROP\s+INDEX|CREATE\s+(?:UNIQUE\s+)?INDEX)\s+(?:IF\s+(?:NOT\s+)?EXISTS\s+)?(?:"[^"]+"\.)?"([^"]+)"/i.exec(statement);
  return !(index && allowed.has(index[1]));
});

if (drift.length > 0) {
  console.error("schema.prisma does not match the migrations. Prisma would run:\n");
  for (const statement of drift) console.error(`${statement};\n`);
  console.error("Add a migration for the change, or correct schema.prisma.");
  process.exit(1);
}

console.log(
  `Schema matches the migrations (${allowed.size} hand-written indexes ignored).`,
);

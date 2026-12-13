// First start of a brand-new install: when the database has no organisation
// yet, set up the defaults (organisation to be named at first sign-in, the
// "administrator" account, roles, leave types, allowance categories, employment
// models and statutory rates).
//
// Runs after migrations, under the same lock. Does nothing once the
// organisation has been named (or on any install with more than one), so
// existing installs are never touched. While the only organisation is still
// unnamed (DRAFT) it runs again, finishing a first start that was cut short;
// every step is create-only.
// Set FIRST_RUN_SETUP=false to skip it entirely.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import pg from "pg";

const SCRIPTS = ["seed.mjs", "seed-access-roles.mjs", "seed-leave-types.mjs", "seed-allowance-categories.mjs"];

if ((process.env.FIRST_RUN_SETUP ?? "true") === "false") {
  console.log("[first-run] FIRST_RUN_SETUP=false - skipping.");
  process.exit(0);
}

const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
let organizations;
let drafts;
try {
  const result = await client.query(
    `SELECT count(*)::int AS n, count(*) FILTER (WHERE status = 'DRAFT')::int AS drafts FROM "core"."organizations"`,
  );
  organizations = result.rows[0].n;
  drafts = result.rows[0].drafts;
} finally {
  await client.end();
}

if (organizations > 1 || (organizations === 1 && drafts === 0)) {
  console.log("[first-run] Existing install - nothing to set up.");
  process.exit(0);
}

const dist = join(dirname(fileURLToPath(import.meta.url)), "dist");
console.log(organizations === 0 ? "[first-run] Empty database - setting up a new install..." : "[first-run] Organisation not named yet - finishing setup...");
for (const script of SCRIPTS) {
  const path = join(dist, script);
  if (!existsSync(path)) {
    console.error(`[first-run] Missing ${path}; the image was built without the first-run bundle.`);
    process.exit(1);
  }
  const run = spawnSync(process.execPath, [path], { stdio: "inherit", env: process.env });
  if (run.status !== 0) {
    console.error(`[first-run] ${script} failed (exit ${run.status}).`);
    process.exit(run.status ?? 1);
  }
}

// Migrations ran before the organisation existed, so the defaults they gave to
// existing organisations are added now (migration organization_defaults).
const defaults = new pg.Client({ connectionString: process.env.DATABASE_URL });
await defaults.connect();
try {
  await defaults.query(`SELECT "core"."add_organization_defaults"("id") FROM "core"."organizations" WHERE status = 'DRAFT'`);
} finally {
  await defaults.end();
}
console.log("[first-run] Employment models and statutory rates added.");

console.log("[first-run] New install ready. Sign in as \"administrator\" with the password shown above;");
console.log("[first-run] you will be asked to change the password and name your organisation.");

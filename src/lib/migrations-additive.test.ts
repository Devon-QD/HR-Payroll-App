import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

/**
 * Releases never overwrite, update or delete existing rows, and never drop
 * what holds data (owner rule; database audit 2026-12-19, L7). New
 * migrations may CREATE, ADD COLUMN (nullable or with a default) and
 * INSERT … WHERE NOT EXISTS. This refuses the statements that can lose or
 * rewrite hand-entered data. Migrations before FROM are already applied
 * everywhere and are not checked. If one of these is ever truly needed, the
 * owner approves it first and the migration is listed in ALLOWED.
 */
const MIGRATIONS = path.resolve(__dirname, "../../prisma/migrations");
const FROM = "20270312000000";
const ALLOWED = new Set<string>([
  // owner approved 2026-12-20: fill organisation on old audit entries (one-organisation installs only)
  "20270313090000_audit_events_fill_organization",
]);

/** SQL without comments, split into statements (dollar-quoted bodies kept whole). */
function statements(sql: string): string[] {
  const withoutComments = sql.replace(/\/\*[\s\S]*?\*\//g, "").replace(/--.*$/gm, "");
  const parts: string[] = [];
  let current = "";
  let dollarTag: string | null = null;
  for (let i = 0; i < withoutComments.length; i += 1) {
    const rest = withoutComments.slice(i);
    const tag = /^\$[A-Za-z_]*\$/.exec(rest)?.[0];
    if (tag) {
      if (dollarTag === null) dollarTag = tag;
      else if (dollarTag === tag) dollarTag = null;
      current += tag;
      i += tag.length - 1;
      continue;
    }
    const char = withoutComments[i];
    if (char === ";" && dollarTag === null) {
      if (current.trim()) parts.push(current.trim());
      current = "";
    } else {
      current += char;
    }
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

/** Why a migration's SQL is refused; empty when it is additive. */
function nonAdditiveStatements(sql: string): string[] {
  const problems: string[] = [];
  for (const statement of statements(sql)) {
    const flat = statement.replace(/\s+/g, " ");
    // Function and trigger bodies run later, on new rows; checked by review.
    if (/^CREATE (OR REPLACE )?(FUNCTION|PROCEDURE|TRIGGER)\b/i.test(flat)) continue;
    const short = flat.slice(0, 120);
    if (/\bUPDATE\s+[^\s(]+\s+(AS\s+\w+\s+)?SET\b/i.test(flat) && !/\bWHERE\b/i.test(flat)) {
      problems.push(`UPDATE without WHERE: ${short}`);
    }
    if (/\bDELETE\s+FROM\b/i.test(flat) && !/\bWHERE\b/i.test(flat)) {
      problems.push(`DELETE without WHERE: ${short}`);
    }
    if (/\bDROP\s+TABLE\b/i.test(flat)) problems.push(`DROP TABLE: ${short}`);
    if (/\bDROP\s+COLUMN\b/i.test(flat)) problems.push(`DROP COLUMN: ${short}`);
    if (/\bTRUNCATE\b/i.test(flat)) problems.push(`TRUNCATE: ${short}`);
    if (/\bALTER\s+COLUMN\s+"?[\w]+"?\s+(SET\s+DATA\s+)?TYPE\b/i.test(flat)) {
      problems.push(`Column type change: ${short}`);
    }
  }
  return problems;
}

describe("new migrations are additive", () => {
  it("never update or delete every row, drop tables or columns, or change column types", () => {
    const refused: Record<string, string[]> = {};
    for (const dir of readdirSync(MIGRATIONS, { withFileTypes: true })) {
      if (!dir.isDirectory() || dir.name < FROM || ALLOWED.has(dir.name)) continue;
      const sql = readFileSync(path.join(MIGRATIONS, dir.name, "migration.sql"), "utf8");
      const problems = nonAdditiveStatements(sql);
      if (problems.length > 0) refused[dir.name] = problems;
    }
    expect(refused, "Existing rows must never be overwritten or deleted. Ask the owner first.").toEqual({});
  });

  it("spots the statements it refuses", () => {
    expect(nonAdditiveStatements('UPDATE "hr"."employees" SET "x" = 1;')).toHaveLength(1);
    expect(nonAdditiveStatements('DELETE FROM "core"."users";')).toHaveLength(1);
    expect(nonAdditiveStatements('DROP TABLE "core"."users";')).toHaveLength(1);
    expect(nonAdditiveStatements('ALTER TABLE "hr"."employees" DROP COLUMN "x";')).toHaveLength(1);
    expect(nonAdditiveStatements('TRUNCATE "core"."users";')).toHaveLength(1);
    expect(nonAdditiveStatements('ALTER TABLE "hr"."employees" ALTER COLUMN "hireDate" TYPE date;')).toHaveLength(1);
  });

  it("lets additive statements through", () => {
    const sql = `
      -- UPDATE everything; (a comment, not a statement)
      ALTER TABLE "hr"."employees" ADD COLUMN IF NOT EXISTS "x" TEXT;
      CREATE INDEX IF NOT EXISTS "employees_x_idx" ON "hr"."employees"("x");
      INSERT INTO "core"."permissions" ("id", "code") SELECT 'p1', 'a.b' WHERE NOT EXISTS (SELECT 1 FROM "core"."permissions" WHERE "code" = 'a.b');
      UPDATE "hr"."employees" SET "x" = 'y' WHERE "x" IS NULL AND "id" = 'one';
      CREATE OR REPLACE FUNCTION "core"."touch"() RETURNS trigger AS $$
      BEGIN
        DELETE FROM "core"."scratch";
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql;
    `;
    expect(nonAdditiveStatements(sql)).toEqual([]);
  });
});

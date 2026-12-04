import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

/** The v0.38.1 repair touches only claims left on a pay run that no longer exists. */
const sql = readFileSync(
  path.resolve(__dirname, "../../prisma/migrations/20261213110000_release_orphaned_expense_claims/migration.sql"),
  "utf8",
);
const statements = sql
  .split("\n")
  .filter((line) => !line.trim().startsWith("--"))
  .join("\n");

describe("migration 20261213110000_release_orphaned_expense_claims", () => {
  it("updates only expense claims, only IN_PAY_RUN ones whose pay run is gone", () => {
    const updates = [...statements.matchAll(/UPDATE\s+"(\w+)"\."(\w+)"/g)].map((m) => `${m[1]}.${m[2]}`);
    expect(updates).toEqual(["payroll.expense_claims"]);
    const update = statements.slice(statements.indexOf("UPDATE"));
    expect(update).toContain(`c."status" = 'IN_PAY_RUN'`);
    expect(update).toContain(`NOT EXISTS (SELECT 1 FROM "payroll"."pay_runs" r WHERE r."id" = c."payRunId")`);
    expect(update).toContain(`SET "status" = 'APPROVED', "payRunId" = NULL, "payrollLineItemId" = NULL`);
  });

  it("deletes nothing and changes no schema", () => {
    expect(statements).not.toMatch(/\b(DELETE|DROP|TRUNCATE|ALTER)\b/);
  });

  it("writes an audit entry per repaired claim, once", () => {
    expect(statements).toContain(`INSERT INTO "audit"."audit_events"`);
    expect(statements).toContain(`ON CONFLICT ("id") DO NOTHING`);
    expect(statements.indexOf("INSERT")).toBeLessThan(statements.indexOf("UPDATE"));
  });
});

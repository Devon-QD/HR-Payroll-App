/** The 2025 rates migration against NIBTT's published table, and what it may touch. */
import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { NIBTT_2016_EMPLOYED } from "./nibtt-official-schedules.fixture";

const migration = (name: string) =>
  readFileSync(path.resolve(__dirname, "../../../../prisma/migrations", name, "migration.sql"), "utf8");
const sql = migration("20270119090000_statutory_rates_2025");

describe("2025 statutory rates migration", () => {
  it("holds every official NIS and Class Z amount", () => {
    const rows = [...sql.matchAll(/\('([IVX]+)', ([\d.]+), ([\d.]+|NULL), ([\d.]+), ([\d.]+), ([\d.]+)\)/g)].map(
      (m) => [m[1], +m[2]!, m[3] === "NULL" ? null : +m[3]!, +m[4]!, +m[5]!, +m[6]!],
    );
    const official = NIBTT_2016_EMPLOYED.map(([code, min, max, ee, er, , z]) => [code, min, max, ee, er, z]);
    // Once for the employed classes, once for Class Z.
    expect(rows).toEqual([...official, ...official]);
  });

  it("uses a table that adds up to 13.2%", () => {
    for (const [, , , ee, er, total, z] of NIBTT_2016_EMPLOYED) {
      expect(ee + er).toBeCloseTo(total, 2);
      expect(er).toBeCloseTo(ee * 2, 2);
      expect(Math.abs(z - total * 0.05)).toBeLessThanOrEqual(0.0051);
    }
  });

  it("only ever adds rows", () => {
    for (const text of [sql, migration("20270119090100_paye_2026_gap")]) {
      expect(text.replace(/--.*$/gm, "")).not.toMatch(/\b(UPDATE|DELETE|TRUNCATE|DROP|ALTER)\b/i);
    }
    expect(sql.match(/WHERE NOT EXISTS/g)).toHaveLength(4);
  });
});

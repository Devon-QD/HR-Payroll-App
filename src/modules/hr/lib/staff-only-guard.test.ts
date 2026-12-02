import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

/**
 * Board guard (owner decision, 2 Dec 2026). Board members are payroll-only
 * payees and stay out of every people list, count, search and report, except
 * assets: Board members may hold company assets, so asset loaders are
 * Board-inclusive and say `// board-allowed: assets are tracked for Board
 * members (owner decision 2 Dec 2026)`.
 *
 * Scans data loaders (`src/modules/**\/data`, `src/core/dashboard`) for
 * Prisma reads of `hr.employees` — direct employee list reads, `employees`
 * relation reads/counts, and user reads that go through the employee — and
 * fails unless the read applies the staff filter (`staffOnlyEmployeeWhere()`,
 * `staffOnlyUserWhere()`, or the explicit `boardOnlyEmployeeWhere()`) or
 * carries a `// board-allowed: <reason>` comment (in the call, or on the
 * three lines above it). Point lookups by key (`findUnique`) are exempt.
 */

const REPO_ROOT = path.resolve(__dirname, "../../../..");

const LIST_OPS = new Set([
  "findMany",
  "findFirst",
  "findFirstOrThrow",
  "count",
  "groupBy",
  "aggregate",
]);

const CALL_START =
  /\b(?:prisma|tx|db|transaction|client)\s*\.\s*(\w+)\s*\.\s*(findMany|findFirst|findFirstOrThrow|count|groupBy|aggregate|findUnique|findUniqueOrThrow)\s*\(/g;

const STAFF_FILTER =
  /\b(?:staffOnlyEmployeeWhere|staffOnlyUserWhere|boardOnlyEmployeeWhere)\s*\(/;
const ALLOW_COMMENT = /\/\/[ \t]*board-allowed:[ \t]*\S/;
const EMPLOYEES_RELATION = /\bemployees\s*:\s*(?:true|\{)/;
const EMPLOYEE_MENTION = /\bemployee\b/;

export type GuardCall = {
  line: number;
  model: string;
  op: string;
  args: string;
  reason: "employee-list" | "employees-relation" | "user-via-employee";
};

/** Text between the opening paren at `openIndex` and its matching close. */
export function matchParens(source: string, openIndex: number): string {
  let depth = 0;
  let quote: string | null = null;
  for (let index = openIndex; index < source.length; index += 1) {
    const char = source[index];
    if (quote) {
      if (char === "\\") {
        index += 1;
      } else if (char === quote) {
        quote = null;
      }
      continue;
    }
    if (char === '"' || char === "'" || char === "`") {
      quote = char;
    } else if (char === "(") {
      depth += 1;
    } else if (char === ")") {
      depth -= 1;
      if (depth === 0) {
        return source.slice(openIndex + 1, index);
      }
    }
  }
  return source.slice(openIndex + 1);
}

/** Employee-touching Prisma reads in one source file. */
export function findEmployeeReads(source: string): GuardCall[] {
  const calls: GuardCall[] = [];
  for (const match of source.matchAll(CALL_START)) {
    const [whole, model, op] = match;
    const openIndex = (match.index ?? 0) + whole.length - 1;
    const args = matchParens(source, openIndex);
    const line = source.slice(0, match.index).split("\n").length;

    let reason: GuardCall["reason"] | null = null;
    if (model === "employee" && LIST_OPS.has(op)) {
      reason = "employee-list";
    } else if (EMPLOYEES_RELATION.test(args)) {
      reason = "employees-relation";
    } else if (model === "user" && LIST_OPS.has(op) && EMPLOYEE_MENTION.test(args)) {
      reason = "user-via-employee";
    }
    if (reason) {
      calls.push({ line, model, op, args, reason });
    }
  }
  return calls;
}

export function isGuarded(source: string, call: GuardCall): boolean {
  if (STAFF_FILTER.test(call.args) || ALLOW_COMMENT.test(call.args)) {
    return true;
  }
  const lines = source.split("\n");
  const above = lines.slice(Math.max(0, call.line - 4), call.line).join("\n");
  return ALLOW_COMMENT.test(above);
}

function collectLoaderFiles(dir: string, inData: boolean, out: string[]) {
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry.startsWith(".")) continue;
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) {
      collectLoaderFiles(full, inData || entry === "data", out);
    } else if (
      inData &&
      /\.tsx?$/.test(entry) &&
      !/\.test\.tsx?$/.test(entry)
    ) {
      out.push(full);
    }
  }
  return out;
}

function loaderFiles(): string[] {
  const files: string[] = [];
  collectLoaderFiles(path.join(REPO_ROOT, "src/modules"), false, files);
  collectLoaderFiles(path.join(REPO_ROOT, "src/core/dashboard"), true, files);
  return files;
}

describe("Board staff-only guard", () => {
  it("detects employee list reads, relation reads and user-via-employee reads", () => {
    const source = [
      "const a = await prisma.employee.findMany({ where: { organizationId } });",
      "const b = await prisma.employee.findUnique({ where: { id } });",
      "const c = await prisma.department.findMany({ select: { _count: { select: { employees: true } } } });",
      "const d = await prisma.user.findMany({ where: { employee: { isArchived: false } } });",
      "const e = await prisma.user.findMany({ where: { id: { in: ids } } });",
    ].join("\n");
    const calls = findEmployeeReads(source);
    expect(calls.map((call) => call.reason)).toEqual([
      "employee-list",
      "employees-relation",
      "user-via-employee",
    ]);
    expect(calls.every((call) => !isGuarded(source, call))).toBe(true);
  });

  it("accepts the staff filter or a board-allowed comment", () => {
    const source = [
      "const a = await prisma.employee.count({ where: { ...staffOnlyEmployeeWhere() } });",
      "// board-allowed: payroll pays Board members",
      "const b = await prisma.employee.findMany({ where: { organizationId } });",
      "const c = await prisma.employee.findMany({",
      "  // board-allowed: single record by id",
      "  where: { id },",
      "});",
      "// board-allowed:",
      "const d = await prisma.employee.findMany({ where: {} });",
    ].join("\n");
    const calls = findEmployeeReads(source);
    expect(calls.map((call) => isGuarded(source, call))).toEqual([
      true,
      true,
      true,
      false,
    ]);
  });

  it("asset loaders stay Board-inclusive (Board members may hold assets)", () => {
    // Owner decision, 2 Dec 2026: assets are tracked for Board members. The
    // asset pickers, register and asset reports must not apply the staff
    // filter, and each asset loader that reads employees says why.
    const assetLoaders = [
      "src/modules/assets/data/get-assets.ts",
      "src/modules/assets/data/get-board-asset-holders.ts",
      "src/modules/reports/data/get-asset-reports.ts",
    ];
    for (const relative of assetLoaders) {
      const source = readFileSync(path.join(REPO_ROOT, relative), "utf8");
      expect(source, `${relative} must not hide Board holders`).not.toMatch(
        /\bstaffOnly(?:Employee|User)Where\s*\(/,
      );
      for (const call of findEmployeeReads(source)) {
        if (call.reason !== "employee-list") continue;
        const lines = source.split("\n").slice(Math.max(0, call.line - 4), call.line).join("\n");
        expect(
          /board-allowed:[ \t]*assets are tracked for Board members/.test(lines + call.args),
          `${relative}:${call.line} should say "board-allowed: assets are tracked for Board members (owner decision 2 Dec 2026)"`,
        ).toBe(true);
      }
    }
  });

  it("every data loader that reads hr.employees applies the staff filter or says why not", () => {
    const failures: string[] = [];
    let scanned = 0;
    for (const file of loaderFiles()) {
      const source = readFileSync(file, "utf8");
      for (const call of findEmployeeReads(source)) {
        scanned += 1;
        if (!isGuarded(source, call)) {
          failures.push(
            `${path.relative(REPO_ROOT, file)}:${call.line} prisma.${call.model}.${call.op} (${call.reason})`,
          );
        }
      }
    }
    // The scan must keep finding the loaders it guards.
    expect(scanned).toBeGreaterThan(40);
    expect(
      failures,
      "Add staffOnlyEmployeeWhere() / staffOnlyUserWhere(), or `// board-allowed: <reason>` (payroll loaders).",
    ).toEqual([]);
  });
});

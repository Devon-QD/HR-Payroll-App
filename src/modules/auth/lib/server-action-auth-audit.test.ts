import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import {
  SERVER_ACTION_AUTH_ALLOWLIST,
  SERVER_ACTION_AUTH_HELPERS,
} from "@/src/modules/auth/lib/server-action-auth-policy";

const REPO_ROOT = path.resolve(__dirname, "../../../..");
const ACTIONS_ROOT = path.join(REPO_ROOT, "src");

function walkActionFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) {
      if (entry === "actions") {
        collectTsFiles(full, out);
      } else if (entry !== "node_modules" && entry !== ".next") {
        walkActionFiles(full, out);
      }
    }
  }
  return out;
}

function collectTsFiles(dir: string, out: string[]) {
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) {
      collectTsFiles(full, out);
      continue;
    }
    if (entry.endsWith(".ts") && !entry.endsWith(".test.ts")) {
      out.push(full);
    }
  }
}

function toRepoRelative(absolute: string): string {
  return path.relative(REPO_ROOT, absolute).split(path.sep).join("/");
}

function usesAuthHelper(source: string): boolean {
  return SERVER_ACTION_AUTH_HELPERS.some((helper) => {
    const pattern = new RegExp(`\\b${helper}\\b`);
    return pattern.test(source);
  });
}

function isUseServerModule(source: string): boolean {
  return (
    source.includes('"use server"') || source.includes("'use server'")
  );
}

describe("server action auth audit", () => {
  it("requires every action module to call a session helper (or be allowlisted)", () => {
    const files = walkActionFiles(ACTIONS_ROOT).map(toRepoRelative);
    expect(files.length).toBeGreaterThan(20);

    const allowlist = new Set<string>(SERVER_ACTION_AUTH_ALLOWLIST);
    const missing: string[] = [];

    for (const relative of files) {
      if (allowlist.has(relative)) {
        continue;
      }

      const source = readFileSync(path.join(REPO_ROOT, relative), "utf8");
      if (!isUseServerModule(source)) {
        continue;
      }

      if (!usesAuthHelper(source)) {
        missing.push(relative);
      }
    }

    expect(missing).toEqual([]);
  });

  it("keeps the public-action allowlist tiny and existing", () => {
    for (const relative of SERVER_ACTION_AUTH_ALLOWLIST) {
      const absolute = path.join(REPO_ROOT, relative);
      expect(() => statSync(absolute)).not.toThrow();
      const source = readFileSync(absolute, "utf8");
      expect(isUseServerModule(source)).toBe(true);
    }

    expect([...SERVER_ACTION_AUTH_ALLOWLIST].sort()).toEqual([
      "src/modules/auth/actions/login.ts",
      "src/modules/auth/actions/password-links.ts",
    ]);
  });

  it("has no silent administrator bypass in capability checks", () => {
    const offenders: string[] = [];
    const bypass = /isSystemAdmin\s*\|\||\|\|\s*isSystemAdmin|code:\s*"SYSTEM_ADMINISTRATOR"\s*\}\s*,/;
    const roots = ["src", "app"].map((root) => path.join(REPO_ROOT, root));

    const visit = (dir: string) => {
      for (const entry of readdirSync(dir)) {
        const full = path.join(dir, entry);
        if (statSync(full).isDirectory()) {
          if (entry !== "node_modules" && entry !== ".next") {
            visit(full);
          }
          continue;
        }
        if (!/\.(ts|tsx)$/.test(entry) || /\.test\.tsx?$/.test(entry)) {
          continue;
        }
        if (bypass.test(readFileSync(full, "utf8"))) {
          offenders.push(toRepoRelative(full));
        }
      }
    };
    roots.forEach(visit);

    expect(offenders).toEqual([]);
  });

  it("gates sensitive actions behind a recent MFA step-up", () => {
    const gated: Array<[string, string[]]> = [
      ["src/modules/payroll/actions/manage-pay-run.ts", ["approveDraftPayRun"]],
      [
        "src/modules/payroll/actions/manage-payroll-payments.ts",
        ["approvePayRunPaymentBatch"],
      ],
      ["src/modules/payroll/actions/save-payroll-profile.ts", ["savePayrollProfile"]],
      [
        "src/modules/payroll/actions/manage-payment-instructions.ts",
        ["commitPaymentInstructionImportAction", "deactivatePaymentInstructionAction"],
      ],
      [
        "src/modules/admin/actions/manage-user-role.ts",
        ["assignUserRole", "revokeUserRole"],
      ],
      [
        "src/modules/admin/actions/save-role.ts",
        ["saveRole", "deleteRole", "duplicateRoleAsCustom"],
      ],
      ["src/modules/admin/actions/reset-user-mfa.ts", ["resetUserMfa"]],
    ];

    for (const [relative, functions] of gated) {
      const source = readFileSync(path.join(REPO_ROOT, relative), "utf8");
      for (const name of functions) {
        const start = source.indexOf(`export async function ${name}(`);
        expect(start, `${relative}: ${name}`).toBeGreaterThanOrEqual(0);
        const next = source.indexOf("\nexport async function ", start + 1);
        const body = source.slice(start, next === -1 ? undefined : next);
        expect(body, `${relative}: ${name}`).toMatch(/requireRecentMfa\(/);
      }
    }

    for (const route of [
      "app/payroll/runs/[id]/bank-export/route.ts",
      "app/payroll/runs/[id]/bank-export-xlsx/route.ts",
      "app/payroll/runs/[id]/ach-export/route.ts",
      "app/payroll/runs/[id]/payments/[batchId]/download/route.ts",
      "app/payroll/runs/[id]/payments/[batchId]/fcb-worksheet/route.ts",
    ]) {
      const source = readFileSync(path.join(REPO_ROOT, route), "utf8");
      expect(source, route).toMatch(/stepUpRedirectForDownload\(request\)/);
    }
  });
});


import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { permissions, roleTemplates } from "@/prisma/access-catalog";

/**
 * With the SYSTEM_ADMINISTRATOR bypass removed, administrators only reach a
 * screen through an explicit RolePermission grant. The seed grants every
 * catalog permission to SYSTEM_ADMINISTRATOR, so the catalog must contain
 * every permission code the application checks — otherwise that screen
 * silently disappears for admins.
 */

const REPO_ROOT = path.resolve(__dirname, "../../../..");
const SCAN_ROOTS = ["src", "app", "lib", "components", "proxy.ts"];

/**
 * Dotted string literals that share a module prefix with permissions but are
 * not permissions (DomainSetting codes, email template keys).
 */
const NON_PERMISSION_KEYS = new Set([
    "registry.requisition", // a kind of request in Approvals
  "contracts.workflow",
  "leave.calendar_visibility",
  "leave.forfeiture",
  "leave.rules",
  "leave.workflow",
  "leave.year",
  "messages.enabled",
  "registry.settings",
  "registry.requisition_workflow",
  "payroll.ach.export_settings",
  "payroll.ach.trace_sequence",
  "payroll.employer_filing",
  "payroll.accounting_export",
  "identity.mfa_required",
  "payroll.gratuity_fallback_policy",
  "payroll.payslip.appearance",
  "payroll.payslip.released",
  "payroll.workforce_statutory_defaults",
  "people.self_service_profile_photo",
  // Client-only nav marker for scoped asset grants (get-asset-access.ts), never stored.
  "assets.scoped_view",
  "assets.scoped_register",
  // Governance request types (src/modules/governance/lib/contexts.ts).
  "leave.vacation",
  "leave.sick",
  "leave.personal",
  "leave.other",
  "leave.notice",
  "leave.change",
  "leave.cancellation",
  "leave.return",
  "leave.sick.classify",
  "leave.sick.exception",
]);

function collectFiles(target: string, out: string[] = []): string[] {
  const stat = statSync(target);
  if (stat.isFile()) {
    if (/\.(ts|tsx)$/.test(target) && !/\.test\.tsx?$/.test(target)) {
      out.push(target);
    }
    return out;
  }
  for (const entry of readdirSync(target)) {
    if (entry === "node_modules" || entry === ".next" || entry === "generated") {
      continue;
    }
    collectFiles(path.join(target, entry), out);
  }
  return out;
}

describe("SYSTEM_ADMINISTRATOR explicit grants", () => {
  const catalogCodes = new Set<string>(
    permissions.map((permission) => permission.code),
  );
  const prefixes = [
    ...new Set(permissions.map((permission) => permission.code.split(".")[0])),
  ];

  it("catalog contains every permission code referenced in code", () => {
    const literal = new RegExp(
      `["'\`]((?:${prefixes.join("|")})\\.[a-z_]+(?:\\.[a-z_]+)*)["'\`]`,
      "g",
    );
    const missing = new Set<string>();

    for (const root of SCAN_ROOTS) {
      for (const file of collectFiles(path.join(REPO_ROOT, root))) {
        const source = readFileSync(file, "utf8");
        for (const match of source.matchAll(literal)) {
          const code = match[1]!;
          if (!catalogCodes.has(code) && !NON_PERMISSION_KEYS.has(code)) {
            missing.add(`${code} (${path.relative(REPO_ROOT, file)})`);
          }
        }
      }
    }

    expect([...missing].sort()).toEqual([]);
  });

  it("role templates only reference catalog permissions", () => {
    for (const template of roleTemplates) {
      for (const code of template.permissionCodes) {
        expect(catalogCodes.has(code), `${template.code}: ${code}`).toBe(true);
      }
    }
  });

  it("seed grants every active catalog permission to SYSTEM_ADMINISTRATOR", () => {
    const seed = readFileSync(
      path.join(REPO_ROOT, "prisma/seed-access-roles.ts"),
      "utf8",
    );
    // The admin grant loop reads all active permissions (catalog is upserted
    // active first) — guard against someone narrowing it to a template.
    expect(seed).toMatch(
      /const allPermissions = await prisma\.permission\.findMany\(\{\s*where: \{\s*isActive: true,/,
    );
    expect(seed).toMatch(/roleId: adminRole\.id,\s*permissionId: permission\.id/);
  });
});

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import {
  announcementPermissionCodes,
  employmentConfigPermissionCodes,
  catalogueRoleTemplates,
  messagesPermissionCodes,
  casePermissionCodes,
  medicalPermissionCodes,
  leaveViewAllPermissionCodes,
  inventoryPermissionCodes,
  occasionsPermissionCodes,
  occasionsRoleCodes,
  deskPermissionCodes,
  payrollApprovalCodes,
  permissions,
  roleTemplates,
} from "@/prisma/access-catalog";
import {
  canApprovePayroll,
  canExportAuditTrail,
  PAYROLL_PREPARER_ONLY_MARKER,
} from "@/src/modules/auth/lib/capability-check";
import { isMfaRequiredFor } from "@/src/modules/auth/lib/mfa-policy";

const REPO_ROOT = path.resolve(__dirname, "../../../..");
const grants = (code: string): string[] => {
  const template = [...roleTemplates, ...catalogueRoleTemplates].find(
    (item) => item.code === code,
  );
  if (!template) throw new Error(`no template ${code}`);
  return [...template.permissionCodes];
};
const allPermissionCodes = permissions.map((permission) => permission.code);

describe("role catalogue §2.4 templates", () => {
  it("defines the 11 new templates (EMPLOYEE reused) with unique codes", () => {
    expect(catalogueRoleTemplates.map((t) => t.code)).toEqual([
      "SUPERVISOR",
      "DEPARTMENT_MANAGER",
      "HR_OFFICER",
      "INTAKE_CLERK",
      "PAYROLL_ACCOUNTS_OFFICER",
      "FINANCE_MANAGER",
      "EXECUTIVE",
      "ASSET_OFFICER",
      "AUDITOR",
      "ADMINISTRATOR",
      "SUPER_ADMINISTRATOR",
    ]);
    const legacy = new Set(roleTemplates.map((t) => t.code));
    for (const template of catalogueRoleTemplates) {
      expect(legacy.has(template.code), template.code).toBe(false);
      expect(new Set(template.permissionCodes).size).toBe(
        template.permissionCodes.length,
      );
    }
  });

  it("legacy template grants are frozen (same as release v0.9.0)", () => {
    // EMPLOYEE (not legacy) later gained messages.use additively
    // (20261204120000_direct_messages); templates that could open contracts
    // gained the employment-configuration grants additively
    // (20261226090000_employment_configuration); everything else is unchanged.
    const later = new Set<string>(messagesPermissionCodes);
    // Templates that keep HR personal dates gained people.occasions.view
    // additively (20270212090000_occasions_permission).
    // Templates holding assets.* gained inventory.* additively
    // (20270303090000_inventory_foundation).
    const employmentConfig = new Set<string>([
      ...employmentConfigPermissionCodes,
      ...occasionsPermissionCodes,
      ...inventoryPermissionCodes,
    ]);
    const digest = createHash("sha256")
      .update(
        JSON.stringify(
          roleTemplates.map((t) => [
            t.code,
            t.name,
            t.description,
            (t.code === "EMPLOYEE" ? t.permissionCodes.filter((code) => !later.has(code)) : t.permissionCodes).filter(
              (code) => !employmentConfig.has(code),
            ),
          ]),
        ),
      )
      .digest("hex");
    expect(digest).toBe(LEGACY_TEMPLATE_DIGEST);
  });

  it("Payroll / Accounts Officer prepares but cannot approve", () => {
    const codes = grants("PAYROLL_ACCOUNTS_OFFICER");
    expect(codes).toContain(PAYROLL_PREPARER_ONLY_MARKER);
    expect(codes).toContain("payroll.payment_batches.prepare");
    expect(codes).toContain("payroll.ach.generate");
    for (const approval of payrollApprovalCodes) {
      expect(codes).not.toContain(approval);
      expect(canApprovePayroll(codes, approval), approval).toBe(false);
    }
  });

  it("Finance Manager approves, views payroll, and cannot prepare", () => {
    const codes = grants("FINANCE_MANAGER");
    for (const approval of payrollApprovalCodes) {
      expect(canApprovePayroll(codes, approval), approval).toBe(true);
    }
    expect(codes).toContain("payroll.view");
    for (const forbidden of [
      "payroll.manage",
      "payroll.setup",
      PAYROLL_PREPARER_ONLY_MARKER,
      "payroll.payment_batches.prepare",
      "payroll.ach.generate",
      "payroll.bank_accounts.view_sensitive",
    ]) {
      expect(codes).not.toContain(forbidden);
    }
  });

  it("Auditor is read-only, sees the audit trail, cannot export by default", () => {
    const codes = grants("AUDITOR");
    expect(codes).toContain("audit.view");
    expect(canExportAuditTrail(codes)).toBe(false);
    expect(canExportAuditTrail([...codes, "audit.export"])).toBe(true);
    const writeLike =
      /\.(manage|create|update|suspend|approve|prepare|generate|download|regenerate|configure|import|export|setup|submit|verify|disable|apply|override|request|preview)|manage_/;
    expect(
      codes.filter(
        (code) => writeLike.test(code) && code !== "leave.request",
      ),
    ).toEqual([]);
    expect(codes).not.toContain("payroll.bank_accounts.view_sensitive");
  });

  it("Intake Clerk can submit but not finalise, delete or see payroll", () => {
    const codes = grants("INTAKE_CLERK");
    expect(codes).toContain("people.intake.submit");
    expect(codes).toContain("assets.intake.submit");
    for (const forbidden of ["people.manage", "contracts.manage", "assets.manage", "leave.manage"]) {
      expect(codes).not.toContain(forbidden);
    }
    expect(codes.some((code) => code.startsWith("payroll."))).toBe(false);
  });

  it("Asset Officer holds assets.*; HR Officer no longer manages assets", () => {
    expect(grants("ASSET_OFFICER")).toEqual(
      expect.arrayContaining(["assets.view", "assets.manage", "assets.intake.submit"]),
    );
    expect(grants("HR_OFFICER")).not.toContain("assets.manage");
    expect(grants("HR_OFFICER")).toEqual(
      expect.arrayContaining(["people.manage", "leave.manage", "contracts.manage"]),
    );
  });

  it("HR Officer covers everything HR Administrator and HR Leave Officer had except managing assets and stock", () => {
    const hr = new Set(grants("HR_OFFICER"));
    for (const code of [...grants("HR_ADMINISTRATOR"), ...grants("HR_LEAVE_OFFICER")]) {
      if (code === "assets.manage") continue;
      // Inventory follows assets: managers of assets run stock, viewers see and request it.
      if (code.startsWith("inventory.") && code !== "inventory.view") continue;
      expect(hr.has(code), code).toBe(true);
    }
  });

  it("Payroll / Accounts Officer covers the legacy payroll roles minus approvals", () => {
    const officer = new Set(grants("PAYROLL_ACCOUNTS_OFFICER"));
    const approvals = new Set<string>(payrollApprovalCodes);
    for (const legacy of ["PAYROLL_CLERK", "PAYROLL_OFFICER", "BANK_EXPORT_OFFICER"]) {
      for (const code of grants(legacy)) {
        if (approvals.has(code)) continue;
        expect(officer.has(code), `${legacy}: ${code}`).toBe(true);
      }
    }
  });

  it("Manager allows exactly what Department Head did, and covers Leave Approver; no pay data", () => {
    expect(grants("SUPERVISOR").sort()).toEqual(grants("DEPARTMENT_MANAGER").sort());
    expect(grants("SUPERVISOR")).toEqual(expect.arrayContaining(grants("LEAVE_APPROVER")));
    for (const code of ["SUPERVISOR", "DEPARTMENT_MANAGER", "EXECUTIVE"]) {
      expect(grants(code).some((p) => p.startsWith("payroll.")), code).toBe(false);
    }
  });

  it("Administrator and Super Administrator have no payroll access or approvals", () => {
    for (const code of ["ADMINISTRATOR", "SUPER_ADMINISTRATOR"]) {
      const codes = grants(code);
      expect(codes.some((p) => p.startsWith("payroll.")), code).toBe(false);
      expect(codes).toContain("identity.role.manage");
      expect(codes).toContain("audit.export");
    }
  });

  it("MFA is required for admin, HR, payroll, finance, auditor and intake templates", () => {
    for (const code of [
      "SUPER_ADMINISTRATOR",
      "ADMINISTRATOR",
      "HR_OFFICER",
      "INTAKE_CLERK",
      "PAYROLL_ACCOUNTS_OFFICER",
      "FINANCE_MANAGER",
      "AUDITOR",
    ]) {
      expect(isMfaRequiredFor({ roleCodes: [code], permissions: [] }), code).toBe(true);
    }
    expect(isMfaRequiredFor({ roleCodes: ["SUPERVISOR"], permissions: grants("SUPERVISOR") })).toBe(false);
  });
});

describe("canApprovePayroll keeps existing roles' behaviour", () => {
  it.each(["PAYROLL_OFFICER", "HR_PAYROLL_ADMINISTRATOR"])(
    "legacy %s still approves through payroll.manage",
    (code) => {
      for (const approval of payrollApprovalCodes) {
        expect(canApprovePayroll(grants(code), approval)).toBe(true);
      }
    },
  );

  it("SYSTEM_ADMINISTRATOR (every permission) still approves", () => {
    for (const approval of payrollApprovalCodes) {
      expect(canApprovePayroll(allPermissionCodes, approval)).toBe(true);
    }
  });

  it("a custom role with payroll.manage (no preparer marker) still approves", () => {
    expect(canApprovePayroll(["payroll.manage"], "payroll.pay_runs.approve")).toBe(true);
  });

  it("PAYROLL_CLERK still cannot approve pay runs", () => {
    expect(canApprovePayroll(grants("PAYROLL_CLERK"), "payroll.pay_runs.approve")).toBe(false);
  });

  it("legacy administrators keep audit export", () => {
    expect(canExportAuditTrail(["administration.view", "administration.manage"])).toBe(true);
  });
});

describe("migration 20261206090000_asset_officer_no_people_directory", () => {
  const sql = readFileSync(
    path.join(
      REPO_ROOT,
      "prisma/migrations/20261206090000_asset_officer_no_people_directory/migration.sql",
    ),
    "utf8",
  );

  it("removes only the Asset Officer's People directory grant", () => {
    expect(sql).toMatch(/DELETE FROM "core"\."role_permissions"/);
    expect(sql).toContain(`r."code" = 'ASSET_OFFICER'`);
    expect(sql).toContain(`p."code" = 'people.directory.view'`);
    expect(sql).not.toMatch(/\b(UPDATE|INSERT|DROP|TRUNCATE)\b/);
  });

  it("matches the catalogue: Asset Officer has no People directory", () => {
    expect(grants("ASSET_OFFICER")).not.toContain("people.directory.view");
    expect(grants("ASSET_OFFICER")).toContain("assets.manage");
  });
});

describe("migration 20261201160000_role_catalogue_templates", () => {
  const sql = readFileSync(
    path.join(
      REPO_ROOT,
      "prisma/migrations/20261201160000_role_catalogue_templates/migration.sql",
    ),
    "utf8",
  );
  const pairs = (block: RegExp) => {
    const body = sql.match(block)?.[1] ?? "";
    return [...body.matchAll(/\('([^']+)', '([^']+)'\)/g)].map((m) => `${m[1]}|${m[2]}`);
  };

  it("grants exactly the catalogue template permissions", () => {
    // Grants a later migration removed (20261206090000: Asset Officer loses
    // the People directory).
    const removedLater = new Set<string>(["ASSET_OFFICER|people.directory.view"]);
    const fromSql = pairs(/-- 3\.[\s\S]*?FROM \(VALUES\n([\s\S]*?)\n\) AS g/)
      .filter((pair) => !removedLater.has(pair))
      .sort();
    // Grants added by later migrations (announcements.*, desk.*, cases.*) are not in this one.
    const later = new Set<string>([
      ...announcementPermissionCodes,
      ...deskPermissionCodes,
      ...casePermissionCodes,
      ...medicalPermissionCodes,
      ...employmentConfigPermissionCodes,
      ...leaveViewAllPermissionCodes,
      ...occasionsPermissionCodes,
      ...inventoryPermissionCodes,
    ]);
    const fromCatalog = catalogueRoleTemplates
      .flatMap((t) =>
        t.permissionCodes
          .filter((code) => !later.has(code))
          .map((code) => `${t.code}|${code}`),
      )
      // Added by 20270328090000_simple_roles.
      .filter((pair) => pair !== "SUPERVISOR|people.directory.view")
      .sort();
    expect(fromSql).toEqual(fromCatalog);
  });

  it("creates every catalogue role and every new permission", () => {
    for (const template of catalogueRoleTemplates) {
      // Renamed to Manager by 20270328090000_simple_roles.
      const name = template.code === "SUPERVISOR" ? "Supervisor / Team Lead" : template.name;
      expect(sql).toContain(`('${template.code}', '${name}'`);
    }
    const catalogCodes = new Set<string>(allPermissionCodes);
    for (const match of sql.matchAll(/^\s+\('([a-z_.]+)', '[^']+', '[a-z]+'\)/gm)) {
      expect(catalogCodes.has(match[1]!)).toBe(true);
    }
  });

  it("is insert-only", () => {
    const statements = sql
      .split("\n")
      .filter((line) => !line.trim().startsWith("--"))
      .join("\n");
    expect(statements).not.toMatch(
      /(^|;)\s*(UPDATE|DELETE|DROP|ALTER|TRUNCATE|CREATE|INSERT INTO "core"."user_roles")\b/m,
    );
    expect(statements).not.toContain("DO UPDATE");
    expect(statements.match(/ON CONFLICT/g)?.length).toBe(4);
  });
});

describe("migration 20261203090000_communication_inbox_announcements", () => {
  const sql = readFileSync(
    path.join(
      REPO_ROOT,
      "prisma/migrations/20261203090000_communication_inbox_announcements/migration.sql",
    ),
    "utf8",
  );
  const statements = sql
    .split("\n")
    .filter((line) => !line.trim().startsWith("--"))
    .join("\n");

  it("grants announcements.* to exactly the catalogue templates that hold them", () => {
    const body = sql.match(/-- 2\.[\s\S]*?FROM \(VALUES\n([\s\S]*?)\n\) AS g/)?.[1] ?? "";
    const fromSql = [...body.matchAll(/\('([^']+)', '([^']+)'\)/g)]
      .map((m) => `${m[1]}|${m[2]}`)
      .sort();
    const codes = new Set<string>(announcementPermissionCodes);
    const fromCatalog = catalogueRoleTemplates
      .flatMap((t) =>
        t.permissionCodes.filter((code) => codes.has(code)).map((code) => `${t.code}|${code}`),
      )
      .sort();
    expect(fromSql).toEqual(fromCatalog);
    expect(fromCatalog.map((pair) => pair.split("|")[0])).toEqual(
      expect.arrayContaining(["HR_OFFICER", "ADMINISTRATOR", "SUPER_ADMINISTRATOR"]),
    );
  });

  it("legacy role grants stay frozen (only SYSTEM_ADMINISTRATOR, which holds every permission)", () => {
    for (const template of roleTemplates.filter((t) => t.legacy)) {
      for (const code of announcementPermissionCodes) {
        expect(template.permissionCodes).not.toContain(code);
      }
    }
  });

  it("is additive only: new tables and inserts, no update, delete or change to an existing table", () => {
    expect(statements).not.toMatch(/(^|;)\s*(UPDATE|DELETE|DROP|TRUNCATE)\b/m);
    expect(statements).not.toContain("DO UPDATE");
    for (const match of statements.matchAll(/ALTER TABLE "(\w+)"\."(\w+)"/g)) {
      // Only foreign keys on tables this migration creates.
      expect(statements).toContain(`CREATE TABLE "${match[1]}"."${match[2]}"`);
    }
    expect(statements).not.toMatch(/ALTER TYPE/);
  });
});

describe("migration 20261204090000_communication_help_desk", () => {
  const sql = readFileSync(
    path.join(REPO_ROOT, "prisma/migrations/20261204090000_communication_help_desk/migration.sql"),
    "utf8",
  );
  const statements = sql
    .split("\n")
    .filter((line) => !line.trim().startsWith("--"))
    .join("\n");

  it("grants desk.* to exactly the catalogue templates that hold them", () => {
    const body = sql.match(/-- 2\.[\s\S]*?FROM \(VALUES\n([\s\S]*?)\n\) AS g/)?.[1] ?? "";
    const fromSql = [...body.matchAll(/\('([^']+)', '([^']+)'\)/g)].map((m) => `${m[1]}|${m[2]}`).sort();
    const codes = new Set<string>(deskPermissionCodes);
    const fromCatalog = catalogueRoleTemplates
      .flatMap((t) => t.permissionCodes.filter((code) => codes.has(code)).map((code) => `${t.code}|${code}`))
      .sort();
    expect(fromSql).toEqual(fromCatalog);
    expect(fromCatalog).toEqual(
      expect.arrayContaining([
        "HR_OFFICER|desk.hr.handle",
        "HR_OFFICER|desk.confidential",
        "PAYROLL_ACCOUNTS_OFFICER|desk.accounts.handle",
        "ASSET_OFFICER|desk.assets.handle",
        "ADMINISTRATOR|desk.settings",
      ]),
    );
  });

  it("never gives confidential cases to administrators automatically", () => {
    for (const code of ["ADMINISTRATOR", "SUPER_ADMINISTRATOR", "AUDITOR", "EXECUTIVE"]) {
      expect(grants(code), code).not.toContain("desk.confidential");
    }
    const sysadmin = sql.match(/-- 3\.[\s\S]*$/)?.[0] ?? "";
    expect(sysadmin).toContain("SYSTEM_ADMINISTRATOR");
    expect(sysadmin).not.toContain("'desk.confidential'");
  });

  it("creates every desk permission listed in the catalogue", () => {
    const catalogCodes = new Set<string>(allPermissionCodes);
    for (const code of deskPermissionCodes) {
      expect(catalogCodes.has(code), code).toBe(true);
      expect(sql).toContain(`('${code}', '`);
    }
  });

  it("legacy role grants stay frozen", () => {
    for (const template of roleTemplates.filter((t) => t.legacy)) {
      for (const code of deskPermissionCodes) expect(template.permissionCodes).not.toContain(code);
    }
  });

  it("is additive only: new tables and inserts, no update, delete or change to an existing table", () => {
    expect(statements).not.toMatch(/(^|;)\s*(UPDATE|DELETE|DROP|TRUNCATE)\b/m);
    expect(statements).not.toContain("DO UPDATE");
    for (const match of statements.matchAll(/ALTER TABLE "(\w+)"\."(\w+)"/g)) {
      expect(statements).toContain(`CREATE TABLE "${match[1]}"."${match[2]}"`);
    }
    expect(statements).not.toMatch(/ALTER TYPE/);
  });
});

describe("migration 20261204120000_direct_messages", () => {
  const sql = readFileSync(
    path.join(REPO_ROOT, "prisma/migrations/20261204120000_direct_messages/migration.sql"),
    "utf8",
  );
  const statements = sql
    .split("\n")
    .filter((line) => !line.trim().startsWith("--"))
    .join("\n");

  it("grants messages.use to EMPLOYEE (every staff login) and no other template", () => {
    expect(grants("EMPLOYEE")).toContain("messages.use");
    for (const template of [...roleTemplates, ...catalogueRoleTemplates]) {
      if (template.code === "EMPLOYEE") continue;
      expect(template.permissionCodes, template.code).not.toContain("messages.use");
    }
    expect(statements).toMatch(/r\."code" = 'EMPLOYEE'\s+AND r\."isSystem" = true/);
  });

  it("adds no permission that could read other people's messages", () => {
    const messageCodes = permissions.map((p) => p.code).filter((code) => code.startsWith("messages."));
    expect(messageCodes).toEqual(["messages.use"]);
    expect([...statements.matchAll(/\('(messages\.[a-z_.]+)'/g)].map((m) => m[1])).toEqual(["messages.use"]);
  });

  it("is additive only: new tables and inserts, no update, delete or change to an existing table", () => {
    expect(statements).not.toMatch(/(^|;)\s*(UPDATE|DELETE|DROP|TRUNCATE)\b/m);
    expect(statements).not.toContain("DO UPDATE");
    for (const match of statements.matchAll(/ALTER TABLE "(\w+)"\."(\w+)"/g)) {
      expect(statements).toContain(`CREATE TABLE "${match[1]}"."${match[2]}"`);
    }
    expect(statements).not.toMatch(/ALTER TYPE/);
    // No setting row: a missing messages.enabled row means OFF.
    expect(statements).not.toContain("domain_settings");
  });
});

// sha256 of the legacy roleTemplates (code, name, description, grants) as
// shipped in release/v0.9.0. A change here means a legacy role's grants were
// edited — not allowed under the no-overwrite rule.
const LEGACY_TEMPLATE_DIGEST = "34cd671a2addba4bdf60e69a2b22b877fb014bec8cfb131dbceb11cd4eb655d6";

describe("migration 20261213090000_employee_cases", () => {
  const sql = readFileSync(
    path.join(REPO_ROOT, "prisma/migrations/20261213090000_employee_cases/migration.sql"),
    "utf8",
  );
  const statements = sql
    .split("\n")
    .filter((line) => !line.trim().startsWith("--"))
    .join("\n");

  it("grants cases.manage to exactly the catalogue templates that hold it (HR Officer)", () => {
    const body = sql.match(/-- 2\.[\s\S]*?FROM \(VALUES\n([\s\S]*?)\n\) AS g/)?.[1] ?? "";
    const fromSql = [...body.matchAll(/\('([^']+)', '([^']+)'\)/g)].map((m) => `${m[1]}|${m[2]}`).sort();
    const codes = new Set<string>(casePermissionCodes);
    const fromCatalog = catalogueRoleTemplates
      .flatMap((t) => t.permissionCodes.filter((code) => codes.has(code)).map((code) => `${t.code}|${code}`))
      .sort();
    expect(fromSql).toEqual(fromCatalog);
    expect(fromCatalog).toEqual(["HR_OFFICER|cases.manage"]);
  });

  it("never gives cases to administrators automatically", () => {
    for (const code of ["ADMINISTRATOR", "SUPER_ADMINISTRATOR", "AUDITOR", "EXECUTIVE"]) {
      expect(grants(code), code).not.toContain("cases.manage");
    }
    expect(statements).not.toContain("SYSTEM_ADMINISTRATOR");
  });

  it("legacy role grants stay frozen", () => {
    for (const template of roleTemplates.filter((t) => t.legacy)) {
      expect(template.permissionCodes).not.toContain("cases.manage");
    }
    expect(allPermissionCodes).toContain("cases.manage");
  });

  it("is additive only: new tables and inserts, no update, delete or change to an existing table", () => {
    expect(statements).not.toMatch(/(^|;)\s*(UPDATE|DELETE|DROP|TRUNCATE)\b/m);
    expect(statements).not.toContain("DO UPDATE");
    for (const match of statements.matchAll(/ALTER TABLE "(\w+)"\."(\w+)"/g)) {
      expect(statements).toContain(`CREATE TABLE "${match[1]}"."${match[2]}"`);
    }
    expect(statements).not.toMatch(/ALTER TYPE/);
  });
});

describe("migration 20270115090000_leave_view_all", () => {
  const sql = readFileSync(
    path.join(REPO_ROOT, "prisma/migrations/20270115090000_leave_view_all/migration.sql"),
    "utf8",
  );
  const statements = sql
    .split("\n")
    .filter((line) => !line.trim().startsWith("--"))
    .join("\n");

  it("gives See all leave to Executive and System Administrator only, insert-only", () => {
    expect(grants("EXECUTIVE")).toContain("leave.view_all");
    for (const template of [...roleTemplates, ...catalogueRoleTemplates]) {
      if (template.code === "EXECUTIVE") continue;
      expect(template.permissionCodes, template.code).not.toContain("leave.view_all");
    }
    expect(statements).toContain("IN ('EXECUTIVE', 'SYSTEM_ADMINISTRATOR')");
    expect(statements).not.toMatch(/(^|;)\s*(UPDATE|DELETE|DROP|TRUNCATE|ALTER)\b/m);
    expect(statements).not.toContain("DO UPDATE");
  });
});

describe("migration 20270212090000_occasions_permission", () => {
  const sql = readFileSync(
    path.join(REPO_ROOT, "prisma/migrations/20270212090000_occasions_permission/migration.sql"),
    "utf8",
  );
  const statements = sql
    .split("\n")
    .filter((line) => !line.trim().startsWith("--"))
    .join("\n");

  it("keeps birthdays and anniversaries from payroll, finance, audit and intake roles", () => {
    for (const code of [
      "PAYROLL_CLERK",
      "PAYROLL_OFFICER",
      "BANK_EXPORT_OFFICER",
      "PAYROLL_ACCOUNTS_OFFICER",
      "FINANCE_MANAGER",
      "AUDITOR",
      "INTAKE_CLERK",
      "ASSET_OFFICER",
      "EMPLOYEE",
    ]) {
      expect(grants(code), code).not.toContain("people.occasions.view");
    }
  });

  it("gives them to exactly the listed templates, and the migration grants the same roles", () => {
    const holders = [...roleTemplates, ...catalogueRoleTemplates]
      .filter((template) => template.permissionCodes.includes("people.occasions.view"))
      .map((template) => template.code)
      .sort();
    expect(holders).toEqual([...occasionsRoleCodes].sort());
    const listed = statements.match(/r\."code" IN \(([^)]*)\)/)?.[1] ?? "";
    const migrationRoles = [...listed.matchAll(/'([A-Z_]+)'/g)].map((m) => m[1]).sort();
    // Manager (SUPERVISOR) got them later, in 20270328090000_simple_roles.
    const inThisMigration = occasionsRoleCodes.filter((code) => code !== "SUPERVISOR");
    expect(migrationRoles).toEqual([...inThisMigration, "SYSTEM_ADMINISTRATOR"].sort());
  });

  it("is insert-only", () => {
    expect(statements).toContain("ON CONFLICT (\"code\") DO NOTHING");
    expect(statements).not.toMatch(/(^|;)\s*(UPDATE|DELETE|DROP|TRUNCATE|ALTER)\b/m);
    expect(statements).not.toContain("DO UPDATE");
  });
});

describe("migration 20270317090000_sick_case_decisions", () => {
  const sql = readFileSync(path.join(REPO_ROOT, "prisma/migrations/20270317090000_sick_case_decisions/migration.sql"), "utf8");
  const statements = sql
    .split("\n")
    .filter((line) => !line.trim().startsWith("--"))
    .join("\n");

  it("grants leave.medical.view to exactly the catalogue templates that hold it (HR Officer)", () => {
    const body = sql.match(/-- 2\.[\s\S]*?FROM \(VALUES\n([\s\S]*?)\n\) AS g/)?.[1] ?? "";
    const fromSql = [...body.matchAll(/\('([^']+)', '([^']+)'\)/g)].map((m) => `${m[1]}|${m[2]}`).sort();
    const codes = new Set<string>(medicalPermissionCodes);
    const fromCatalog = catalogueRoleTemplates.flatMap((t) => t.permissionCodes.filter((code) => codes.has(code)).map((code) => `${t.code}|${code}`)).sort();
    expect(fromSql).toEqual(fromCatalog);
    expect(fromCatalog).toEqual(["HR_OFFICER|leave.medical.view"]);
  });

  it("never gives medical documents to administrators automatically", () => {
    for (const code of ["ADMINISTRATOR", "SUPER_ADMINISTRATOR", "AUDITOR", "EXECUTIVE"]) {
      expect(grants(code), code).not.toContain("leave.medical.view");
    }
    expect(statements).not.toContain("SYSTEM_ADMINISTRATOR");
    expect(allPermissionCodes).toContain("leave.medical.view");
  });

  it("is additive only", () => {
    expect(statements).not.toMatch(/(^|;)\s*(UPDATE|DELETE|DROP|TRUNCATE)\b/m);
    expect(statements).not.toMatch(/ALTER TABLE "hr"\."(leave_requests|sick_cases|sick_pay_classes|leave_document_kinds)"/);
  });
});


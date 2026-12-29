import { describe, expect, it, vi } from "vitest";

// The capability lists live beside server loaders; no database is needed.
vi.mock("@/lib/prisma", () => ({ prisma: {} }));

import {
  APP_MODULES,
  REPORT_CATEGORY_PERMISSIONS,
  SETTINGS_HREFS,
  isRestorableHref,
  resolveActiveItem,
  resolveActiveModule,
  resolveAppModules,
  splitHref,
  type ShellNavViewer,
} from "@/src/config/app-modules";
import { REPORT_DEFINITIONS } from "@/src/modules/reports/lib/report-definitions";

function viewer(permissions: string[], overrides: Partial<ShellNavViewer> = {}): ShellNavViewer {
  const set = new Set(permissions);
  return {
    canAny: (...codes) => codes.some((code) => set.has(code)),
    isSystemAdmin: false,
    workforceCategory: "EMPLOYEE",
    registry: { enabled: true, label: "Registry" },
    messagesEnabled: true,
    server: {
      assetsEnabled: true,
      assets: null,
      me: { hasDirectReports: false, hasAppraisals: false },
    },
    ...overrides,
  };
}

const EMPLOYEE = ["people.profile.view_own", "leave.request"];
const HR = [...EMPLOYEE, "people.manage", "people.directory.view", "leave.manage", "contracts.manage", "cases.manage"];
const PAYROLL = [...EMPLOYEE, "payroll.view", "payroll.manage"];
const ADMIN = [...HR, ...PAYROLL, "administration.view", "administration.manage", "reports.view", "registry.manage", "registry.generate"];

const ids = (v: ShellNavViewer) => resolveAppModules(v).map((m) => m.id);

describe("application registry", () => {
  it("gives every app a unique id and every link a unique id", () => {
    const moduleIds = APP_MODULES.map((m) => m.id);
    expect(new Set(moduleIds).size).toBe(moduleIds.length);
    for (const app of resolveAppModules(viewer(ADMIN, { isSystemAdmin: true }))) {
      const itemIds = app.groups.flatMap((g) => g.items.map((i) => i.id));
      expect(new Set(itemIds).size, app.id).toBe(itemIds.length);
    }
  });

  it("keeps report category permissions equal to the report catalogue", () => {
    for (const [category, codes] of Object.entries(REPORT_CATEGORY_PERMISSIONS)) {
      const fromCatalogue = new Set(
        REPORT_DEFINITIONS.filter((r) => r.category === category).flatMap((r) => [...r.permissions]),
      );
      fromCatalogue.add("reports.view");
      expect(new Set(codes), category).toEqual(fromCatalogue);
    }
  });

  it("shows a regular employee only Home and Me", () => {
    expect(ids(viewer(EMPLOYEE))).toEqual(["home", "me"]);
  });

  it("adds People for HR, Finance for payroll, and both for someone who holds both", () => {
    expect(ids(viewer(HR))).toContain("people");
    expect(ids(viewer(HR))).not.toContain("finance");
    expect(ids(viewer(PAYROLL))).toContain("finance");
    expect(ids(viewer(PAYROLL))).not.toContain("people");
    expect(ids(viewer([...HR, ...PAYROLL]))).toContain("people");
    expect(ids(viewer([...HR, ...PAYROLL]))).toContain("finance");
  });

  it("never shows Registry while the organisation has it switched off", () => {
    expect(ids(viewer(ADMIN))).toContain("registry");
    expect(ids(viewer(ADMIN, { registry: { enabled: false, label: "Registry" } }))).not.toContain("registry");
  });

  it("names Registry with the organisation's own label", () => {
    const registry = resolveAppModules(viewer(ADMIN, { registry: { enabled: true, label: "Records Office" } })).find(
      (m) => m.id === "registry",
    );
    expect(registry?.name).toBe("Records Office");
  });

  it("shows Assets only from the server's asset grants", () => {
    expect(ids(viewer(ADMIN))).not.toContain("assets");
    const withAssets = viewer(EMPLOYEE, {
      server: {
        assetsEnabled: true,
        assets: {
          sections: [{ key: "register", label: "Register", href: "/assets" }],
          setup: true,
          counts: true,
          canSubmitDrafts: false,
          hasAssets: true,
          allItems: 7,
          registers: [{ id: "r1", code: "ICT", name: "ICT", total: 5 }],
        },
        me: { hasDirectReports: false, hasAppraisals: false },
      },
    });
    expect(ids(withAssets)).toContain("assets");
    // One list for everything, and each register is that list narrowed: the more exact link is the current one.
    const app = resolveAppModules(withAssets).find((m) => m.id === "assets")!;
    expect(app.groups.flatMap((g) => g.items).map((i) => i.label)).toEqual(expect.arrayContaining(["All items", "ICT"]));
    expect(resolveActiveItem(app, "/assets", new URLSearchParams("register=r1&status=ASSIGNED"))?.label).toBe("ICT");
    expect(resolveActiveItem(app, "/assets", new URLSearchParams("part=supplies"))?.label).toBe("All items");
    expect(resolveActiveItem(app, "/assets/abc", new URLSearchParams())?.label).toBe("All items");
    // Pages that open from Counts and Setup keep their link lit.
    for (const [path, label] of [["/assets/count", "Counts"], ["/assets/inventory/stocktakes/quick", "Counts"], ["/assets/verifications/v1", "Counts"], ["/assets/access", "Setup"], ["/assets/inventory/settings/levels", "Setup"], ["/assets/holders/e1", "People and usage"], ["/assets/inventory/movements/m1", "Activity"]] as const) {
      expect(resolveActiveItem(app, path, new URLSearchParams())?.label, path).toBe(label);
    }
    const off = { ...withAssets, server: { ...withAssets.server, assetsEnabled: false } };
    expect(ids(off)).not.toContain("assets");
  });

  it("hides HR-only links from Board members and People appraisals from non-HR", () => {
    const board = resolveAppModules(viewer(EMPLOYEE, { workforceCategory: "BOARD" }));
    const home = board.find((m) => m.id === "home")!;
    expect(home.groups.flatMap((g) => g.items).some((i) => i.id === "home-messages")).toBe(false);
    const me = resolveAppModules(viewer(EMPLOYEE)).find((m) => m.id === "me")!;
    expect(me.groups.flatMap((g) => g.items).map((i) => i.href)).toContain("/appraisals");
    const hrMe = resolveAppModules(viewer(HR)).find((m) => m.id === "me")!;
    expect(hrMe.groups.flatMap((g) => g.items).map((i) => i.href)).not.toContain("/appraisals");
  });

  it("puts every route under one application", () => {
    const modules = resolveAppModules(viewer(ADMIN, { isSystemAdmin: true }));
    const cases: [string, string][] = [
      ["/", "home"],
      ["/messages/abc", "home"],
      ["/sign-off", "home"],
      ["/me/leave/new", "me"],
      ["/account/security", "me"],
      ["/people/employees/x/contracts", "people"],
      ["/contracts", "people"],
      ["/payroll/runs/abc/payslips", "finance"],
      ["/payroll/settings", "finance"],
      ["/payroll/settings/nis", "settings"],
      ["/people/leave/types", "settings"],
      ["/people/structure", "people"],
      ["/registry/abc", "registry"],
      ["/reports/payroll/monthly", "insights"],
      ["/administration/access", "settings"],
    ];
    for (const [path, expected] of cases) {
      expect(resolveActiveModule(modules, path)?.id, path).toBe(expected);
    }
    const reports = splitHref("/reports?category=payroll");
    expect(resolveActiveModule(modules, reports.path, reports.query)?.id).toBe("insights");
  });

  it("keeps a shared destination in the application the person came from", () => {
    const modules = resolveAppModules(viewer(ADMIN, { isSystemAdmin: true }));
    expect(resolveActiveModule(modules, "/payroll/settings/nis", null, "finance")?.id).toBe("finance");
    expect(resolveActiveModule(modules, "/people/leave/types", null, "people")?.id).toBe("people");
    // A preference that does not claim the path is ignored.
    expect(resolveActiveModule(modules, "/payroll/runs", null, "people")?.id).toBe("finance");
  });

  it("claims every Settings destination", () => {
    const everything = { ...viewer([]), canAny: () => true, isSystemAdmin: true };
    const modules = resolveAppModules(everything);
    const settings = modules.find((m) => m.id === "settings")!;
    for (const href of SETTINGS_HREFS) {
      const { path, query } = splitHref(href);
      if (href.startsWith("/settings/registry")) continue;
      expect(resolveActiveItem(settings, path, query), href).not.toBeNull();
    }
  });

  it("picks the most specific panel link", () => {
    const modules = resolveAppModules(viewer(ADMIN));
    const people = modules.find((m) => m.id === "people")!;
    expect(resolveActiveItem(people, "/people/leave/approvals")?.id).toBe("people-leave-approvals");
    expect(resolveActiveItem(people, "/people/leave/abc")?.id).toBe("people-leave-requests");
    expect(resolveActiveItem(people, "/people/employees/abc")?.id).toBe("people-directory");
    const insights = modules.find((m) => m.id === "insights")!;
    const q = new URLSearchParams("category=people");
    expect(resolveActiveItem(insights, "/reports", q)?.id).toBe("insights-people");
    expect(resolveActiveItem(insights, "/reports")?.id).toBe("insights-all");
  });

  it("restores only remembered pages the viewer can still open", () => {
    const admin = resolveAppModules(viewer(ADMIN)).find((m) => m.id === "people")!;
    expect(isRestorableHref(admin, "/people/leave/balances")).toBe(true);
    expect(isRestorableHref(admin, "/people/employees/abc/contracts")).toBe(true);
    expect(isRestorableHref(admin, "/payroll/runs")).toBe(false);
    expect(isRestorableHref(admin, "//evil.example")).toBe(false);
    expect(isRestorableHref(admin, "/people/employees/abc/documents/print")).toBe(false);
    // An approver who lost leave.manage cannot be sent back to Balances' sibling pages they never had.
    const approver = resolveAppModules(viewer([...EMPLOYEE, "leave.approve"])).find((m) => m.id === "people")!;
    expect(isRestorableHref(approver, "/people/documents")).toBe(false);
    expect(isRestorableHref(approver, "/people/leave/approvals")).toBe(true);
  });

  it("opens each application on its first permitted link", () => {
    const approver = resolveAppModules(viewer([...EMPLOYEE, "leave.approve"])).find((m) => m.id === "people")!;
    expect(approver.defaultHref).toBe("/people/leave");
    expect(resolveAppModules(viewer(EMPLOYEE)).find((m) => m.id === "me")?.defaultHref).toBe("/me");
  });
});

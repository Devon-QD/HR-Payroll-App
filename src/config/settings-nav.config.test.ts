import { describe, expect, it } from "vitest";

import { filterNavigationForCapabilities } from "@/src/config/navigation.config";
import {
  filterSettingsGroups,
  isSettingsRoute,
  matchSettingsItem,
  SETTINGS_ACCESS_PERMISSIONS,
  settingsGroups,
  settingsTabsFor,
} from "@/src/config/settings-nav.config";

function viewer(permissions: string[], isSystemAdmin = false) {
  return {
    isSystemAdmin,
    canAny: (...required: string[]) =>
      isSystemAdmin || required.some((code) => permissions.includes(code)),
  };
}

function groupIds(permissions: string[], isSystemAdmin = false) {
  return filterSettingsGroups(viewer(permissions, isSystemAdmin)).map(
    (group) => group.id,
  );
}

describe("settings hub catalog", () => {
  it("lists groups in the agreed order", () => {
    expect(settingsGroups.map((group) => group.id)).toEqual([
      "organization",
      "people",
      "leave",
      "workflows",
      "payroll",
      "banking",
      "registry",
      "assets",
      "notifications",
      "access",
      "system",
    ]);
  });

  it("includes the allowance categories page", () => {
    const hrefs = settingsGroups.flatMap((group) =>
      group.items.map((item) => item.href),
    );
    expect(hrefs).toContain("/administration/allowances");
  });

  it("derives the access union from every item", () => {
    expect([...SETTINGS_ACCESS_PERMISSIONS].sort()).toEqual(
      [
        "administration.manage",
        "administration.manage_organization",
        "administration.view",
        "assets.manage",
        "contracts.manage",
        "desk.settings",
        "employment_config.manage",
        "employment_config.view",
        "governance.authority.manage",
        "inventory.settings",
        "governance.manage",
        "governance.view",
        "governance.workflow.publish",
        "leave.manage",
        "payroll.manage",
        "payroll.setup",
        "payroll.view",
        "people.manage",
        "registry.manage",
        "registry.numbering.manage",
      ].sort(),
    );
  });
});

describe("filterSettingsGroups", () => {
  it("shows Leave and its approval routes to a leave manager", () => {
    expect(groupIds(["leave.manage"])).toEqual(["leave", "workflows", "system"]);
  });

  it("shows payroll and banking to payroll viewers", () => {
    expect(groupIds(["payroll.view"])).toEqual(["payroll", "banking", "system"]);
  });

  it("shows only the contract workflow to a contracts manager", () => {
    const groups = filterSettingsGroups(viewer(["contracts.manage"]));
    expect(groups.map((group) => group.id)).toEqual(["workflows", "system"]);
    expect(groups[0]?.items.map((item) => item.href)).toEqual([
      "/settings/approvals/contract-employment",
    ]);
  });

  it("no longer offers the demo data reset, even to system administrators", () => {
    const labels = filterSettingsGroups(viewer([], true)).flatMap((group) => group.items.map((item) => item.label));
    expect(labels).not.toContain("Demo data reset");
  });

  it("returns nothing for users without settings permissions", () => {
    expect(groupIds(["people.directory.view", "reports.view"])).toEqual([]);
  });
});

describe("settings that used to sit elsewhere", () => {
  const hrefs = (permissions: string[], assetsEnabled?: boolean) =>
    filterSettingsGroups({ ...viewer(permissions), assetsEnabled }).flatMap((group) => group.items.map((item) => item.href));

  it("offers approvals set-up to people who hold a governance permission", () => {
    expect(hrefs(["governance.view"])).toEqual(
      expect.arrayContaining(["/governance/studio", "/governance/relationships", "/governance/authority", "/governance/settings"]),
    );
    expect(hrefs(["leave.manage"])).not.toContain("/governance/studio");
  });

  it("offers asset set-up to asset managers, only while assets are switched on", () => {
    const assets = ["/assets/locations", "/assets/setup", "/assets/setup/lists", "/assets/access"];
    expect(hrefs(["assets.manage"], true)).toEqual(expect.arrayContaining(assets));
    for (const href of assets) expect(hrefs(["assets.manage"], false)).not.toContain(href);
    expect(hrefs(["assets.view"], true)).toEqual([]);
  });

  it("offers templates, expense categories and leave cover to HR", () => {
    expect(hrefs(["people.manage"])).toEqual(
      expect.arrayContaining([
        "/people/lifecycle/templates",
        "/appraisals/templates",
        "/payroll/settings/expense-categories",
        "/announcements/work-locations",
        "/people/leave/cover",
      ]),
    );
  });
});

describe("Settings sidebar item", () => {
  function settingsItemVisible(permissions: string[]) {
    return filterNavigationForCapabilities(viewer(permissions).canAny)
      .flatMap((section) => section.items)
      .some((item) => item.href === "/settings");
  }

  it("is visible to anyone who can open a settings item", () => {
    expect(settingsItemVisible(["leave.manage"])).toBe(true);
    expect(settingsItemVisible(["payroll.view"])).toBe(true);
    expect(settingsItemVisible(["administration.view"])).toBe(true);
  });

  it("is hidden otherwise", () => {
    expect(settingsItemVisible(["people.directory.view"])).toBe(false);
  });

  it("shows What's new to anyone who can open Settings, and to nobody else", () => {
    const has = (permissions: string[]) =>
      filterSettingsGroups(viewer(permissions))
        .flatMap((group) => group.items)
        .some((item) => item.href === "/whats-new");
    expect(has(["leave.manage"])).toBe(true);
    expect(has(["payroll.view"])).toBe(true);
    expect(has(["people.profile.view_own"])).toBe(false);
  });
});

describe("matchSettingsItem", () => {
  const items = settingsGroups.flatMap((group) => group.items);

  it("keeps tab pages and merged pages on their one link", () => {
    const label = (path: string) => matchSettingsItem(items, path)?.label;
    expect(label("/payroll/settings/nis/new")).toBe("Statutory rates");
    expect(label("/payroll/settings/td4")).toBe("Employer & TD4 filing");
    expect(label("/payroll/settings/ach/banks")).toBe("Banks & routing");
    expect(label("/payroll/settings/export-profiles")).toBe("Salary payment files");
    expect(label("/people/leave/year")).toBe("Leave year & holidays");
    expect(label("/administration/access/users/abc")).toBe("Users & roles");
    expect(label("/administration/access/review")).toBe("Access review");
    expect(label("/settings/approvals/leave-sick")).toBe("Approval routes");
    expect(label("/payroll/settings/expense-categories")).toBe("Expense categories");
    expect(label("/appraisals/templates/abc")).toBe("Appraisal templates");
    expect(label("/assets/setup/classify")).toBe("Asset groups & categories");
  });

  it("treats catalog pages as settings and leaves leave requests alone", () => {
    expect(isSettingsRoute("/settings")).toBe(true);
    expect(isSettingsRoute("/payroll/settings/paye")).toBe(true);
    expect(isSettingsRoute("/people/leave/types/abc")).toBe(true);
    expect(isSettingsRoute("/people/leave")).toBe(false);
    expect(isSettingsRoute("/payroll")).toBe(false);
    expect(isSettingsRoute("/appraisals")).toBe(false);
    expect(isSettingsRoute("/assets")).toBe(false);
    expect(isSettingsRoute("/people/lifecycle")).toBe(false);
  });
});

describe("merged settings pages", () => {
  it("offers contract approval on its own only to people without Approval routes", () => {
    const hrefs = (permissions: string[]) =>
      filterSettingsGroups(viewer(permissions)).flatMap((group) => group.items.map((item) => item.href));
    expect(hrefs(["contracts.manage"])).toContain("/settings/approvals/contract-employment");
    expect(hrefs(["people.manage"])).not.toContain("/settings/approvals/contract-employment");
    expect(hrefs(["people.manage"])).toContain("/settings/approvals");
  });

  it("shows tabs on the pages of a set and not on their forms", () => {
    expect(settingsTabsFor("/payroll/settings/paye")?.label).toBe("Statutory rates");
    expect(settingsTabsFor("/payroll/settings/paye/new")).toBeNull();
    expect(settingsTabsFor("/payroll/settings/gratuity")).toBeNull();
  });

  it("starts every tab set on its own link and lists each page once", () => {
    const items = settingsGroups.flatMap((group) => group.items);
    for (const item of items) if (item.tabs) expect(item.tabs[0]?.href, item.label).toBe(item.href);
    const pages = items.flatMap((item) => (item.tabs ? item.tabs.map((tab) => tab.href) : [item.href]));
    expect(new Set(pages).size).toBe(pages.length);
  });
});

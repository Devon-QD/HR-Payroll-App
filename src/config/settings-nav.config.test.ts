import { describe, expect, it } from "vitest";

import { filterNavigationForCapabilities } from "@/src/config/navigation.config";
import {
  filterSettingsGroups,
  isSettingsRoute,
  matchSettingsItem,
  SETTINGS_ACCESS_PERMISSIONS,
  settingsGroups,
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
      "workflows",
      "registry",
      "people",
      "leave",
      "payroll",
      "banking",
      "notifications",
      "access",
      "system",
      "about",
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
        "administration.view",
        "contracts.manage",
        "desk.settings",
        "employment_config.manage",
        "employment_config.view",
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
    expect(groupIds(["leave.manage"])).toEqual(["workflows", "leave", "about"]);
  });

  it("shows payroll and banking to payroll viewers", () => {
    expect(groupIds(["payroll.view"])).toEqual(["payroll", "banking", "about"]);
  });

  it("shows only the contract workflow to a contracts manager", () => {
    const groups = filterSettingsGroups(viewer(["contracts.manage"]));
    expect(groups.map((group) => group.id)).toEqual(["workflows", "about"]);
    expect(groups[0]?.items.map((item) => item.href)).toEqual([
      "/contracts/workflow",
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
        .some((item) => item.href === "/settings/changelog");
    expect(has(["leave.manage"])).toBe(true);
    expect(has(["payroll.view"])).toBe(true);
    expect(has(["people.profile.view_own"])).toBe(false);
  });
});

describe("matchSettingsItem", () => {
  const items = settingsGroups.flatMap((group) => group.items);

  it("keeps a child page on the longer catalog item", () => {
    expect(matchSettingsItem(items, "/payroll/settings/nis/class-z")?.href).toBe(
      "/payroll/settings/nis/class-z",
    );
    expect(matchSettingsItem(items, "/payroll/settings/nis/new")?.href).toBe(
      "/payroll/settings/nis",
    );
    expect(matchSettingsItem(items, "/administration/notifications/email/setup")?.href).toBe(
      "/administration/notifications/email/setup",
    );
  });

  it("uses the query when two items share a path", () => {
    expect(matchSettingsItem(items, "/administration/access", "tab=roles")?.label).toBe(
      "Roles & permissions",
    );
    expect(matchSettingsItem(items, "/administration/access", "tab=users")?.label).toBe(
      "Users",
    );
  });

  it("treats catalog pages as settings and leaves leave requests alone", () => {
    expect(isSettingsRoute("/settings")).toBe(true);
    expect(isSettingsRoute("/payroll/settings/paye")).toBe(true);
    expect(isSettingsRoute("/people/leave/types/abc")).toBe(true);
    expect(isSettingsRoute("/people/leave")).toBe(false);
    expect(isSettingsRoute("/payroll")).toBe(false);
  });
});

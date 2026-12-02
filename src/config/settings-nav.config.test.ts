import { describe, expect, it } from "vitest";

import { filterNavigationForCapabilities } from "@/src/config/navigation.config";
import {
  filterSettingsGroups,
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
        "leave.manage",
        "payroll.manage",
        "payroll.setup",
        "payroll.view",
        "people.manage",
      ].sort(),
    );
  });
});

describe("filterSettingsGroups", () => {
  it("shows only Leave to a leave manager", () => {
    expect(groupIds(["leave.manage"])).toEqual(["leave", "about"]);
  });

  it("shows payroll and banking to payroll viewers", () => {
    expect(groupIds(["payroll.view"])).toEqual(["payroll", "banking", "about"]);
  });

  it("shows only the contract workflow to a contracts manager", () => {
    const groups = filterSettingsGroups(viewer(["contracts.manage"]));
    expect(groups.map((group) => group.id)).toEqual(["people", "about"]);
    expect(groups[0]?.items.map((item) => item.href)).toEqual([
      "/contracts/workflow",
    ]);
  });

  it("hides demo data reset from non-system administrators", () => {
    const system = filterSettingsGroups(viewer(["administration.view"])).find(
      (group) => group.id === "system",
    );
    expect(system?.items.map((item) => item.label)).not.toContain(
      "Demo data reset",
    );

    const adminSystem = filterSettingsGroups(viewer([], true)).find(
      (group) => group.id === "system",
    );
    expect(adminSystem?.items.map((item) => item.label)).toContain(
      "Demo data reset",
    );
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

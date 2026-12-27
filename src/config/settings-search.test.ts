import { describe, expect, it } from "vitest";

import { filterSettingsGroups, settingsGroups } from "@/src/config/settings-nav.config";
import { searchSettings, SETTING_WORDS } from "@/src/config/settings-search";

const hrefs = (query: string, groups = settingsGroups) => searchSettings(groups, query).map((hit) => hit.href);

describe("searching Settings", () => {
  it("finds a page by what is on it, not only by its name", () => {
    expect(hrefs("severance")).toEqual(["/payroll/settings/pay-rules"]);
    expect(hrefs("carry over")).toEqual(expect.arrayContaining(["/people/leave/types", "/people/leave/rules"]));
    expect(hrefs("bradford")).toContain("/people/leave/absence-patterns");
    expect(searchSettings(settingsGroups, "severance")[0]).toMatchObject({ label: "Pay rules", where: "Payroll & Tax · Statutory rates", because: "severance" });
  });

  it("puts pages with the word in their name first", () => {
    expect(hrefs("backup")[0]).toBe("/settings/backups");
    expect(hrefs("overtime")[0]).toBe("/payroll/settings/overtime");
    expect(hrefs("Who's out").length).toBeGreaterThan(0);
  });

  it("needs every word, and gives nothing for nothing", () => {
    expect(hrefs("severance backup")).toEqual([]);
    expect(hrefs("  ")).toEqual([]);
  });

  it("only searches what the viewer can open", () => {
    const leaveOnly = filterSettingsGroups({ isSystemAdmin: false, canAny: (...codes) => codes.includes("leave.manage") });
    expect(hrefs("severance", leaveOnly)).toEqual([]);
    expect(hrefs("carry over", leaveOnly).length).toBeGreaterThan(0);
  });

  it("describes only pages that are in Settings", () => {
    const known = new Set(settingsGroups.flatMap((g) => g.items.flatMap((i) => [i.href, ...(i.tabs ?? []).map((t) => t.href)])));
    expect(Object.keys(SETTING_WORDS).filter((href) => !known.has(href))).toEqual([]);
  });
});

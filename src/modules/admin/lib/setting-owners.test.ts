import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { EDITABLE_PROCESSES } from "@/src/modules/approvals/lib/editable-policies";
import { settingsGroups } from "@/src/config/settings-nav.config";
import { isEditableInAdvanced, OWNED_SETTING_CODES, settingOwner } from "@/src/modules/admin/lib/setting-owners";

/** Settings without a page of their own: these stay editable in Advanced settings. */
const NO_PAGE = new Set([
  "payroll.ach.trace_sequence",
  "payroll.gratuity_fallback_policy",
  "payroll.workforce_statutory_defaults",
  "people.self_service_profile_photo",
]);

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sources(full);
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [full] : [];
  });
}

describe("setting owners", () => {
  it("knows the page for every setting the app stores", () => {
    const found = new Set<string>();
    for (const file of sources("src")) {
      const text = readFileSync(file, "utf8");
      for (const match of text.matchAll(/\b[A-Z0-9_]*(?:SETTING_CODE|_SETTING|DOMAIN_CODE)\s*=\s*"([a-z0-9_.]+)"/g)) found.add(match[1]!);
    }
    expect(found.size).toBeGreaterThan(25);
    const unknown = [...found].filter((code) => !settingOwner(code) && !NO_PAGE.has(code));
    expect(unknown).toEqual([]);
  });

  it("points every owned setting at a page in the Settings menu", () => {
    const pages = settingsGroups.flatMap((group) => group.items.flatMap((item) => [item.href, ...(item.tabs ?? []).map((tab) => tab.href)]));
    const routes = EDITABLE_PROCESSES.map((process) => `/settings/approvals/${process.key.replace(":", "-")}`);
    for (const code of OWNED_SETTING_CODES) {
      expect([...pages, ...routes], code).toContain(settingOwner(code)!.href);
    }
  });

  it("leaves settings without a page alone", () => {
    for (const code of NO_PAGE) expect(settingOwner(code)).toBeNull();
    expect(settingOwner("toString")).toBeNull();
  });

  it("only edits values in use that have no page", () => {
    expect(isEditableInAdvanced("payroll.gratuity_fallback_policy")).toBe(true);
    expect(isEditableInAdvanced("leave.workflow")).toBe(false);
    expect(isEditableInAdvanced("ui.login_layout")).toBe(false);
  });
});

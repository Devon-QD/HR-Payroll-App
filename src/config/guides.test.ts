import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { GUIDE_SECTIONS, guideSectionsFor, helpHrefForPath } from "@/src/config/guides";
import { glossaryAlphabetical } from "@/src/lib/glossary";

const viewer = (codes: string[], hasEmployee = true) => ({
  hasEmployee,
  canAny: (...wanted: string[]) => wanted.some((code) => codes.includes(code)),
});

describe("guides", () => {
  it("shows employees only the everyone section", () => {
    expect(guideSectionsFor(viewer(["people.profile.view_own"])).map((section) => section.id)).toEqual(["everyone"]);
  });

  it("adds sections by role", () => {
    expect(guideSectionsFor(viewer(["people.manage", "leave.approve"])).map((section) => section.id)).toEqual(["everyone", "managers", "hr"]);
    expect(guideSectionsFor(viewer(["administration.view"], false)).map((section) => section.id)).toEqual(["admins"]);
  });

  it("links only to app paths", () => {
    for (const topic of GUIDE_SECTIONS.flatMap((section) => section.topics)) {
      if (topic.link) expect(topic.link.href.startsWith("/")).toBe(true);
    }
  });

  it("shows a topic with its own permission only to people who hold it", () => {
    const topics = (codes: string[]) => guideSectionsFor(viewer(codes))[0]!.topics.map((topic) => topic.id);
    expect(topics([])).not.toContain("ask-for-stock");
    expect(topics(["inventory.request"])).toContain("ask-for-stock");
  });

  it("covers the everyday tasks, and Help on those pages opens them", () => {
    expect(helpHrefForPath("/payroll/runs/ck1")).toBe("/guides#run-payroll");
    expect(helpHrefForPath("/me/leave/new")).toBe("/guides#request-leave");
    expect(helpHrefForPath("/me/td4")).toBe("/guides#my-td4");
    expect(helpHrefForPath("/reports/payroll/td4")).toBe("/guides#td4-year-end");
    expect(helpHrefForPath("/assets/inventory/quick")).toBe("/guides#issue-stock");
    expect(helpHrefForPath("/assets/inventory/requests/ck1")).toBe("/guides#ask-for-stock");
  });

  it("gives every place on the page its own address", () => {
    const ids = [
      ...GUIDE_SECTIONS.flatMap((section) => [section.id, ...section.topics.map((topic) => topic.id)]),
      ...glossaryAlphabetical().map((entry) => entry.anchor),
    ];
    expect(ids.filter((id, index) => ids.indexOf(id) !== index)).toEqual([]);
  });

  it("names menu places the way the menu does", () => {
    const menu = readFileSync("src/config/app-modules.ts", "utf8");
    const steps = GUIDE_SECTIONS.flatMap((section) => section.topics.flatMap((topic) => topic.steps));
    const paths = steps.flatMap((step) => [...step.matchAll(/(My Profile|\w+) → ([A-Z][\w &']*)/g)].map((match) => [match[1]!, match[2]!]));
    const apps = paths.filter(([app]) => !["My Profile", "Settings", "Pay", "runs", "reports", "register"].includes(app!));
    expect(apps.length).toBeGreaterThan(5);
    for (const [app, page] of apps) {
      expect(["People", "Finance", "Resources"], app).toContain(app);
      expect([...menu.matchAll(/"([^"]+)"/g)].some((label) => page!.startsWith(label[1]!) && label[1]!.length > 3), `${app} → ${page}`).toBe(true);
    }
  });
});

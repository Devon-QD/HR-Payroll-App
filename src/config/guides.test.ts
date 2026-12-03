import { describe, expect, it } from "vitest";

import { GUIDE_SECTIONS, guideSectionsFor } from "@/src/config/guides";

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
});

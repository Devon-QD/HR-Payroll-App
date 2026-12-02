import { describe, expect, it } from "vitest";

import { announcementDeleteRefusal } from "./announcement-rules";

describe("announcementDeleteRefusal", () => {
  it("lets anyone who manages announcements delete a never-published draft", () => {
    expect(announcementDeleteRefusal({ wasPublished: false, canPublish: false, title: "Typo", confirmTitle: "" })).toBeNull();
  });

  it("requires the publish permission once it was published", () => {
    expect(
      announcementDeleteRefusal({ wasPublished: true, canPublish: false, title: "Policy", confirmTitle: "Policy" }),
    ).toMatch(/publish/);
  });

  it("requires the exact title typed for a published announcement", () => {
    expect(announcementDeleteRefusal({ wasPublished: true, canPublish: true, title: "Leave policy 2027", confirmTitle: "leave policy 2027" })).toMatch(
      /exactly/,
    );
    expect(announcementDeleteRefusal({ wasPublished: true, canPublish: true, title: "Leave policy 2027", confirmTitle: "" })).toMatch(/exactly/);
    expect(
      announcementDeleteRefusal({ wasPublished: true, canPublish: true, title: "Leave policy 2027", confirmTitle: "  Leave policy 2027 " }),
    ).toBeNull();
  });
});

import { describe, expect, it } from "vitest";

import { personPreviewAccess } from "@/src/core/dashboard/person-preview-model";

const base = { viewerEmployeeId: "me", employeeId: "them", canOpenPeople: false, canSeeAllLeave: false, isBelowViewer: false };

describe("person preview access", () => {
  it("shows nothing to someone who can't see the person", () => {
    expect(personPreviewAccess(base)).toEqual({ show: false, showAway: false, showPhoto: false, canOpenProfile: false });
    // Leave rights alone do not open a person's card.
    expect(personPreviewAccess({ ...base, canSeeAllLeave: true }).show).toBe(false);
  });

  it("shows People record holders the card and profile, and leave only with leave rights", () => {
    expect(personPreviewAccess({ ...base, canOpenPeople: true })).toEqual({ show: true, showAway: false, showPhoto: true, canOpenProfile: true });
    expect(personPreviewAccess({ ...base, canOpenPeople: true, canSeeAllLeave: true }).showAway).toBe(true);
  });

  it("shows a manager their team, with whether they are in, but no profile link or photo", () => {
    expect(personPreviewAccess({ ...base, isBelowViewer: true })).toEqual({ show: true, showAway: true, showPhoto: false, canOpenProfile: false });
  });

  it("always shows you yourself", () => {
    expect(personPreviewAccess({ ...base, employeeId: "me" })).toEqual({ show: true, showAway: true, showPhoto: true, canOpenProfile: false });
  });
});

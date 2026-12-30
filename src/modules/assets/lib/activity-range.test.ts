import { describe, expect, it } from "vitest";

import { activityRange, findEvents } from "./activity-range";

describe("the days Activity shows", () => {
  const today = "2026-12-29";
  it("starts with the last 30 days", () => {
    expect(activityRange({}, today)).toEqual({ from: "2026-11-30", to: today });
    expect(activityRange({ to: "2026-10-31" }, today)).toEqual({ from: "2026-10-02", to: "2026-10-31" });
  });
  it("keeps what was asked, puts it the right way round and stops at today", () => {
    expect(activityRange({ from: "2026-01-01", to: "2026-02-01" }, today)).toEqual({ from: "2026-01-01", to: "2026-02-01" });
    expect(activityRange({ from: "2026-02-01", to: "2026-01-01" }, today)).toEqual({ from: "2026-01-01", to: "2026-02-01" });
    expect(activityRange({ from: "2027-05-01", to: "2027-06-01" }, today)).toEqual({ from: today, to: today });
    expect(activityRange({ from: "yesterday", to: "2026-13-45" }, today)).toEqual({ from: "2026-11-30", to: today });
  });
});

it("finds a line by anything it says", () => {
  const event = { id: "1", group: "hands" as const, on: "2026-12-01", sort: 1, title: "Given to Ana Lee", detail: "With charger", by: "Cou Nter", asset: { id: "a", number: "AST-9", name: "Dell Latitude" }, href: null };
  for (const query of ["", "ana", "dell charger", "ast-9 nter"]) expect(findEvents([event], query)).toHaveLength(1);
  expect(findEvents([event], "ana phone")).toEqual([]);
});

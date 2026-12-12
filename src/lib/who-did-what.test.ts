import { describe, expect, it } from "vitest";

import { decidedAction, didSteps } from "@/src/lib/who-did-what";

const names = new Map([["u1", "Ann Lee"], ["u2", "Bo Khan"]]);

describe("didSteps", () => {
  it("names each person who acted, in order", () => {
    expect(
      didSteps(names, [
        { action: "Created", userId: "u1", at: new Date("2026-12-01T10:00:00Z") },
        { action: "Approved", userId: "u2", at: "2026-12-02T10:00:00.000Z" },
      ]),
    ).toEqual([
      { action: "Created", name: "Ann Lee", at: "2026-12-01T10:00:00.000Z" },
      { action: "Approved", name: "Bo Khan", at: "2026-12-02T10:00:00.000Z" },
    ]);
  });

  it("leaves out steps that have not happened", () => {
    expect(didSteps(names, [{ action: "Posted", userId: null, at: null }])).toEqual([]);
  });

  it("keeps a step whose person is unknown or gone instead of hiding it", () => {
    expect(didSteps(names, [{ action: "Approved", userId: null, at: "2026-12-02T10:00:00.000Z" }])[0]?.name).toBeNull();
    expect(didSteps(names, [{ action: "Approved", userId: "gone" }])[0]?.name).toBe("a former user");
  });
});

it("tells a rejection from an approval", () => {
  expect(decidedAction("REJECTED")).toBe("Rejected");
  expect(decidedAction("APPLIED")).toBe("Approved");
});

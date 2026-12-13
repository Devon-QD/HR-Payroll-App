import { describe, expect, it } from "vitest";

import { isUpdateHelperReady, isUpdateUnderway, toUpdateRunView } from "./app-update-run";

describe("installing an update from the app", () => {
  const now = new Date("2026-12-13T12:00:00Z");

  it("offers Install only while the server's helper keeps reporting in", () => {
    expect(isUpdateHelperReady(new Date("2026-12-13T11:56:00Z"), now)).toBe(true);
    expect(isUpdateHelperReady(new Date("2026-12-13T11:40:00Z"), now)).toBe(false);
    expect(isUpdateHelperReady(null, now)).toBe(false);
  });

  it("is underway from the request until the result", () => {
    expect(["REQUESTED", "RUNNING", "OK", "FAILED"].map((status) => isUpdateUnderway({ status: status as "OK" }))).toEqual([true, true, false, false]);
    expect(isUpdateUnderway(null)).toBe(false);
  });

  it("treats a status it doesn't know as failed, never as done", () => {
    expect(toUpdateRunView({ id: "a", uploadName: "v1.2.3", status: "PARTIAL", detail: null, requestedAt: now })).toMatchObject({
      version: "v1.2.3",
      status: "FAILED",
    });
  });
});

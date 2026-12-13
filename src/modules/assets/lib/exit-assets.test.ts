import { describe, expect, it } from "vitest";

import { isOutstanding, nextExitState, staysInOffice, type ExitItemState, type RegisterView } from "./exit-assets";

const view = (over: Partial<NonNullable<RegisterView>> = {}): RegisterView => ({ held: false, status: "AVAILABLE", holder: null, place: null, ...over });
const next = (current: ExitItemState | null, asset: RegisterView) => nextExitState(current, asset);

describe("where a leaver's item stands", () => {
  it("stays open for as long as the register says they hold it", () => {
    expect(next(null, view({ held: true, status: "ASSIGNED" }))).toEqual({ state: "OPEN", outcome: null, reopened: false });
    // In repair but still theirs.
    expect(next("OPEN", view({ held: true, status: "IN_REPAIR" })).state).toBe("OPEN");
  });

  it.each([
    ["returned", view(), "Returned"],
    ["given to somebody", view({ status: "ASSIGNED", holder: "Omar Reid" }), "Given to Omar Reid"],
    ["sent for repair", view({ status: "IN_REPAIR" }), "Returned, in repair"],
    ["put in a room", view({ status: "ASSIGNED", place: "Room 4" }), "Kept at Room 4"],
    ["deleted", null, "No longer on the register"],
  ])("is settled when %s", (_name, asset, outcome) => {
    expect(next("OPEN", asset)).toEqual({ state: "CLEARED", outcome, reopened: false });
  });

  it("is not settled until it has been checked, or while it is missing", () => {
    expect(isOutstanding(next("OPEN", view({ status: "AWAITING_CHECK" })).state)).toBe(true);
    expect(next("OPEN", view({ status: "LOST" }))).toMatchObject({ state: "MISSING", outcome: "Marked lost" });
    expect(isOutstanding("MISSING")).toBe(true);
  });

  it("opens again when it is given back to them, and an exception holds until then", () => {
    expect(next("CLEARED", view({ held: true, status: "ASSIGNED" }))).toEqual({ state: "OPEN", outcome: null, reopened: true });
    expect(next("EXCEPTION", view({ held: true, status: "ASSIGNED" })).state).toBe("EXCEPTION");
    expect(next("EXCEPTION", view({ status: "STOLEN" })).state).toBe("EXCEPTION");
    expect(next("EXCEPTION", view()).state).toBe("CLEARED");
  });

  it("does not blame the leaver for what is lost after it came back", () => {
    expect(next("CLEARED", view({ status: "LOST" })).state).toBe("CLEARED");
  });

  it("knows what is checked where it stands", () => {
    expect(staysInOffice("FURNITURE")).toBe(true);
    expect(staysInOffice("COMPUTER_EQUIPMENT")).toBe(false);
  });
});

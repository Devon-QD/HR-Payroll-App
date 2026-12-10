import { describe, expect, it } from "vitest";

import {
  decideCalendarVisibility,
  entryVisibility,
  memberVisible,
  parseLeaveCalendarVisibility,
  positionsBelow,
  type LeaveCalendarVisibility,
} from "@/src/modules/hr/lib/leave-calendar-visibility";

// Chairman → GM → (Finance Mgr → Finance Officer), (Procurement Mgr → Buyer), HR Officer
const positions = [
  { id: "chair", reportsToPositionId: null },
  { id: "gm", reportsToPositionId: "chair" },
  { id: "finMgr", reportsToPositionId: "gm" },
  { id: "finOff", reportsToPositionId: "finMgr" },
  { id: "procMgr", reportsToPositionId: "gm" },
  { id: "buyer", reportsToPositionId: "procMgr" },
  { id: "hrOff", reportsToPositionId: "gm" },
];
const employees = [
  { id: "chairman", departmentId: "board", positionId: "chair" },
  { id: "gmP", departmentId: "exec", positionId: "gm" },
  { id: "finM", departmentId: "fin", positionId: "finMgr" },
  { id: "finO", departmentId: "fin", positionId: "finOff" },
  { id: "procM", departmentId: "proc", positionId: "procMgr" },
  { id: "buy", departmentId: "proc", positionId: "buyer" },
  { id: "hr", departmentId: "exec", positionId: "hrOff" },
];
const viewerOf = (id: string) => {
  const e = employees.find((x) => x.id === id)!;
  return { employeeId: e.id, departmentId: e.departmentId, positionId: e.positionId };
};
const settings = (mode: LeaveCalendarVisibility["mode"], extra: Partial<LeaveCalendarVisibility> = {}) => ({
  mode,
  managersSeePeers: false,
  everyoneSeesOutToday: false,
  saved: true,
  ...extra,
});
const decide = (viewer: string, s: LeaveCalendarVisibility, seesEverything = false, legacy = false) =>
  decideCalendarVisibility({
    settings: s,
    seesEverything,
    legacySeesEverything: legacy,
    viewer: viewerOf(viewer),
    employees,
    positions,
  });
const fullOf = (d: ReturnType<typeof decide>) => (d.everyone ? "everyone" : [...d.full].sort());
const leave = (employeeId: string, startDate = "2026-12-10", endDate = "2026-12-12", coverEmployeeId: string | null = null) => ({
  employeeId,
  coverEmployeeId,
  startDate,
  endDate,
});

describe("Who's Out visibility setting", () => {
  it("defaults to Department, not yet saved", () => {
    expect(parseLeaveCalendarVisibility(null)).toEqual({
      mode: "department",
      managersSeePeers: false,
      everyoneSeesOutToday: false,
      saved: false,
    });
    expect(parseLeaveCalendarVisibility({ mode: "open", everyoneSeesOutToday: true })).toMatchObject({
      mode: "open",
      everyoneSeesOutToday: true,
      saved: true,
    });
    expect(parseLeaveCalendarVisibility({ mode: "nonsense" }).mode).toBe("department");
  });

  it("finds every position below, all levels down, and survives a cycle", () => {
    expect([...positionsBelow(["gm"], positions)].sort()).toEqual(["buyer", "finMgr", "finOff", "hrOff", "procMgr"]);
    expect(positionsBelow(["a"], [{ id: "a", reportsToPositionId: "b" }, { id: "b", reportsToPositionId: "a" }]))
      .toEqual(new Set(["b"]));
  });
});

describe("reporting line", () => {
  it("managers see everyone below, all levels down, never above", () => {
    expect(fullOf(decide("gmP", settings("reporting_line")))).toEqual(["buy", "finM", "finO", "gmP", "hr", "procM"]);
    expect(fullOf(decide("finM", settings("reporting_line")))).toEqual(["finM", "finO"]);
  });

  it("staff see only their own leave", () => {
    const d = decide("finO", settings("reporting_line"));
    expect(fullOf(d)).toEqual(["finO"]);
    expect(entryVisibility(d, leave("finM"), "finO", "2026-12-10")).toBe("hidden");
  });

  it("a cover person sees the leave they cover", () => {
    const d = decide("finO", settings("reporting_line"));
    expect(entryVisibility(d, leave("finM", "2026-12-20", "2026-12-22", "finO"), "finO", "2026-12-10")).toBe("full");
  });

  it("managers can see each other at the same level, without seeing upward", () => {
    const d = decide("finM", settings("reporting_line", { managersSeePeers: true }));
    // Procurement manager is a peer; HR officer reports to the GM too but manages no one.
    expect(fullOf(d)).toEqual(["finM", "finO", "procM"]);
    expect(entryVisibility(d, leave("gmP"), "finM", "2026-12-10")).toBe("hidden");
  });

  it("staff do not get peers even when the switch is on", () => {
    expect(fullOf(decide("finO", settings("reporting_line", { managersSeePeers: true })))).toEqual(["finO"]);
  });

  it("everyone can see who is out today, as names and dates only", () => {
    const d = decide("finO", settings("reporting_line", { everyoneSeesOutToday: true }));
    expect(entryVisibility(d, leave("gmP"), "finO", "2026-12-11")).toBe("limited");
    expect(entryVisibility(d, leave("gmP"), "finO", "2026-12-20")).toBe("hidden");
    expect(memberVisible(d, "gmP")).toBe(false);
  });
});

describe("open and department", () => {
  it("open: everyone shows, limited unless below the viewer", () => {
    const d = decide("finM", settings("open"));
    expect(entryVisibility(d, leave("finO"), "finM", "2026-12-10")).toBe("full");
    expect(entryVisibility(d, leave("gmP", "2027-01-05", "2027-01-06"), "finM", "2026-12-10")).toBe("limited");
    expect(memberVisible(d, "chairman")).toBe(true);
  });

  it("department: staff see their department; managers add their reporting line", () => {
    expect(fullOf(decide("buy", settings("department")))).toEqual(["buy", "procM"]);
    expect(fullOf(decide("gmP", settings("department")))).toEqual(["buy", "finM", "finO", "gmP", "hr", "procM"]);
    expect(fullOf(decide("hr", settings("department")))).toEqual(["gmP", "hr"]);
  });
});

describe("who sees everyone", () => {
  it("HR and See all leave holders see everyone in every mode", () => {
    for (const mode of ["reporting_line", "open", "department"] as const) {
      expect(decide("finO", settings(mode), true)).toEqual({ everyone: true });
    }
  });

  it("before the setting is saved, approvers see everyone as before", () => {
    const unsaved = parseLeaveCalendarVisibility(null);
    expect(decide("finM", unsaved, false, true)).toEqual({ everyone: true });
    expect(decide("finM", settings("reporting_line"), false, true).everyone).toBe(false);
  });
});

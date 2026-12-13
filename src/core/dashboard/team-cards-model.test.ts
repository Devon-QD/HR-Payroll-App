import { describe, expect, it } from "vitest";

import { approvalsWaiting, coverageGaps, teamAvailability } from "@/src/core/dashboard/team-cards-model";
import type { InboxItem } from "@/src/modules/communication/inbox/lib/inbox-types";

const today = "2026-12-14";
const until = "2027-01-13";
const leave = (employeeId: string, startDate: string, endDate: string) => ({ employeeId, startDate, endDate });

describe("team availability", () => {
  const members = [
    { id: "a", name: "Ann", markedOnLeave: false },
    { id: "b", name: "Ben", markedOnLeave: true },
    { id: "c", name: "Cy", markedOnLeave: true },
  ];

  it("counts each person once and ignores people outside the team", () => {
    const result = teamAvailability({
      today,
      until,
      members,
      leave: [leave("b", "2026-12-10", today), leave("b", today, "2026-12-16"), leave("z", today, today)],
    });
    expect(result).toMatchObject({ total: 3, available: 1, onLeave: 1, otherAbsence: 1, peopleAre: "out" });
    expect(result.people.map((p) => p.name)).toEqual(["Ben"]);
  });

  it("names who goes next when everyone is in, within the window", () => {
    const result = teamAvailability({
      today,
      until,
      members: members.slice(0, 1),
      leave: [leave("a", "2027-02-01", "2027-02-02"), leave("a", "2026-12-22", "2026-12-24")],
    });
    expect(result).toMatchObject({ available: 1, onLeave: 0, peopleAre: "next" });
    expect(result.people).toEqual([
      { employeeId: "a", name: "Ann", startDate: "2026-12-22", endDate: "2026-12-24" },
    ]);
  });
});

describe("cover for approvals", () => {
  const base = {
    today,
    until,
    approvers: [{ employeeId: "boss", userId: "uBoss", name: "Bo", reportIds: ["a", "b"] }],
    leave: [leave("boss", "2026-12-20", "2026-12-23")],
    employeeIdByUserId: new Map<string, string | null>([["uBoss", "boss"], ["uSub", "sub"], ["uAdmin", null]]),
    delegations: [] as { fromUserId: string; toUserId: string; startsOn: string; endsOn: string | null }[],
    backups: new Map<string, string>(),
  };
  const standIn = (startsOn: string, endsOn: string | null, toUserId = "uSub") => ({
    fromUserId: "uBoss",
    toUserId,
    startsOn,
    endsOn,
  });

  it("flags an approver who is away with nobody standing in", () => {
    expect(coverageGaps(base)).toMatchObject([{ name: "Bo", startDate: "2026-12-20", people: 2 }]);
  });

  it("is settled by a stand-in for every day, or a backup for every person", () => {
    expect(coverageGaps({ ...base, delegations: [standIn("2026-12-01", null)] })).toEqual([]);
    expect(coverageGaps({ ...base, backups: new Map([["a", "uSub"], ["b", "uAdmin"]]) })).toEqual([]);
  });

  it("is not settled by partial cover", () => {
    expect(coverageGaps({ ...base, delegations: [standIn("2026-12-20", "2026-12-22")] })).toHaveLength(1);
    expect(coverageGaps({ ...base, backups: new Map([["a", "uSub"]]) })).toMatchObject([{ people: 1 }]);
  });

  it("does not accept a stand-in who is away, inactive, or the approver", () => {
    const delegations = [standIn("2026-12-01", null)];
    expect(
      coverageGaps({ ...base, delegations, leave: [...base.leave, leave("sub", "2026-12-23", "2026-12-28")] }),
    ).toHaveLength(1);
    expect(coverageGaps({ ...base, delegations: [standIn("2026-12-01", null, "uGone")] })).toHaveLength(1);
    expect(coverageGaps({ ...base, backups: new Map([["a", "uBoss"], ["b", "uBoss"]]) })).toHaveLength(1);
  });

  it("leaves out people who approve for nobody, and leave outside the window", () => {
    expect(coverageGaps({ ...base, approvers: [{ ...base.approvers[0]!, reportIds: [] }] })).toEqual([]);
    expect(coverageGaps({ ...base, leave: [leave("boss", "2027-02-01", "2027-02-03")] })).toEqual([]);
  });
});

describe("approvals waiting", () => {
  const item = (type: InboxItem["type"], ref: Record<string, string> = {}, tab: InboxItem["tab"] = "todo") =>
    ({ type, tab, ref, href: `/${type}`, badge: null }) as unknown as InboxItem;

  it("counts decisions only: not reminders, finished items or the viewer's own appraisal", () => {
    const result = approvalsWaiting([
      item("leave", { delegated: "1" }),
      item("leave"),
      item("expense"),
      item("leave", {}, "waiting"),
      item("probation"),
      item("announcement"),
      item("appraisal", { own: "1" }),
    ]);
    expect(result).toMatchObject({ waiting: 3, delegated: 1 });
    expect(result.groups.map((g) => [g.label, g.href])).toEqual([
      ["2 leave requests", "/people/leave/approvals"],
      ["1 expense claim", "/expense"],
    ]);
  });
});

import { describe, expect, it } from "vitest";

import { approvalsWaiting, coverageGaps, flattenPeople, peopleBelow, quietTeamCards, teamAvailability, type ReportingLine } from "@/src/core/dashboard/team-cards-model";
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

  it("counts each person once, names only those away today, and ignores people outside the team", () => {
    const result = teamAvailability({
      today,
      members,
      leave: [leave("b", "2026-12-10", today), leave("b", today, "2026-12-16"), leave("z", today, today)],
    });
    expect(result).toEqual({
      total: 3,
      available: 1,
      onLeave: 1,
      otherAbsence: 1,
      away: [
        { employeeId: "b", name: "Ben", until: "2026-12-16" },
        { employeeId: "c", name: "Cy", until: null },
      ],
    });
  });

  it("names nobody for leave that is over or still to come", () => {
    const result = teamAvailability({
      today,
      members: members.slice(0, 1),
      leave: [leave("a", "2026-12-15", "2026-12-18"), leave("a", "2026-12-01", "2026-12-13")],
    });
    expect(result).toMatchObject({ available: 1, onLeave: 0, away: [] });
  });
});

describe("people below a manager", () => {
  const line = (id: string, managerId: string | null, managerPositionId: string | null = managerId && `p-${managerId}`): ReportingLine => ({
    id,
    managerId,
    positionId: `p-${id}`,
    managerPositionId,
  });
  const parents = new Map<string, string | null>([["p-vacant", "p-gm"], ["p-gm", null]]);

  it("finds every level, each under their own manager", () => {
    const lines = [line("gm", null), line("a", "gm"), line("b", "gm"), line("a1", "a"), line("a2", "a1"), line("other", null)];
    expect(peopleBelow("gm", lines, parents)).toEqual([
      { id: "a", children: [{ id: "a1", children: [{ id: "a2", children: [] }] }] },
      { id: "b", children: [] },
    ]);
    expect(flattenPeople(peopleBelow("a", lines, parents))).toEqual(["a1", "a2"]);
    expect(peopleBelow("b", lines, parents)).toEqual([]);
  });

  it("moves people up past an empty position, or a manager who is not working", () => {
    const lines = [line("gm", null), line("x", null, "p-vacant"), line("y", "left", "p-vacant")];
    expect(flattenPeople(peopleBelow("gm", lines, parents))).toEqual(["x", "y"]);
  });

  it("lists nobody twice when the lines go round in a loop", () => {
    expect(flattenPeople(peopleBelow("a", [line("a", "c"), line("b", "a"), line("c", "b")], parents))).toEqual(["b", "c"]);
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
    expect(result).toMatchObject({ waiting: 3, delegated: 1, delegatedHref: "/leave" });
    expect(result.groups.map((g) => [g.label, g.href])).toEqual([
      ["2 leave requests", "/people/leave/approvals"],
      ["1 expense claim", "/expense"],
    ]);
  });
});

describe("quietTeamCards", () => {
  const quiet = {
    approvals: { waiting: 0, delegated: 0 },
    gaps: [],
    availability: { away: [] },
    links: { team: "/me/team", calendar: "/people/leave/calendar", cover: null },
  };

  it("folds a card only when it has nothing to report", () => {
    expect(quietTeamCards(quiet)).toEqual({
      approvals: { label: "Approval cover in place", href: "/people/leave/calendar" },
      team: { label: "Your whole team is in", href: "/me/team" },
    });
    expect(Object.keys(quietTeamCards({ ...quiet, approvals: { waiting: 1, delegated: 0 } }))).toEqual(["team"]);
    expect(Object.keys(quietTeamCards({ ...quiet, approvals: { waiting: 0, delegated: 1 } }))).toEqual(["team"]);
    expect(Object.keys(quietTeamCards({ ...quiet, gaps: [{}] }))).toEqual(["team"]);
    const away = [{ employeeId: "e1", name: "Sam", until: null }];
    expect(Object.keys(quietTeamCards({ ...quiet, availability: { away } }))).toEqual(["approvals"]);
  });
});

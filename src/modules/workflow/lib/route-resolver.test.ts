import { describe, expect, it } from "vitest";

import {
  resolveLeaveAuthorityAlongReportingLine,
  type LeaveAuthoritySeat,
} from "@/src/modules/hr/lib/leave-authority-holder";
import type {
  DirectoryCandidate,
  DirectorySeat,
  RoutingDirectory,
  WorkflowDefinitionStepSpec,
} from "@/src/modules/workflow/lib/engine-types";
import {
  awayCoverTarget,
  resolveEscalationTarget,
  resolveRoute,
} from "@/src/modules/workflow/lib/route-resolver";

const ASOF = new Date("2026-12-01T10:00:00Z");

function person(
  id: string,
  extra: Partial<DirectoryCandidate> = {},
): DirectoryCandidate {
  return {
    employeeId: `e-${id}`,
    employeeName: `Emp ${id}`,
    employmentStatus: "ACTIVE",
    workforceCategory: "EMPLOYEE",
    isActing: false,
    userId: `u-${id}`,
    userEmail: `${id}@x.test`,
    userName: `User ${id}`,
    ...extra,
  };
}

function seat(
  positionId: string,
  reportsTo: string | null,
  candidates: DirectoryCandidate[],
  extra: Partial<DirectorySeat> = {},
): DirectorySeat {
  return {
    positionId,
    positionTitle: `Pos ${positionId}`,
    reportsToPositionId: reportsTo,
    chartGroup: null,
    headOfDepartmentPositionId: null,
    candidates,
    ...extra,
  };
}

/**
 * Chain: staff → supervisor → manager → director → board(governance)
 */
function directory(over: Partial<RoutingDirectory> = {}, seats?: DirectorySeat[]): RoutingDirectory {
  const list =
    seats ??
    [
      seat("staff", "sup", [person("subject")], { headOfDepartmentPositionId: "dir" }),
      seat("sup", "mgr", [person("sup")]),
      seat("mgr", "dir", [person("mgr")]),
      seat("dir", "board", [person("dir")]),
      seat("board", null, [person("chair", { workforceCategory: "BOARD" })], {
        chartGroup: "GOVERNANCE",
      }),
      seat("hr", "dir", [person("hr")]),
    ];
  const usersById = new Map(
    list.flatMap((s) =>
      s.candidates
        .filter((c) => c.userId)
        .map((c) => [
          c.userId!,
          {
            userId: c.userId!,
            name: c.userName ?? c.employeeName,
            email: c.userEmail,
            employeeId: c.employeeId,
            workforceCategory: c.workforceCategory,
            employmentStatus: c.employmentStatus,
            isActive: true,
          },
        ]),
    ),
  );
  usersById.set("u-delegate", {
    userId: "u-delegate",
    name: "Delegate",
    email: null,
    employeeId: "e-delegate",
    workforceCategory: "EMPLOYEE",
    employmentStatus: "ACTIVE",
    isActive: true,
  });
  return {
    workflowKey: "leave",
    asOf: ASOF,
    subject: {
      employeeId: "e-subject",
      employeeName: "Subject",
      workforceCategory: "EMPLOYEE",
      userId: "u-subject",
      positionId: "staff",
      assignmentReportsToPositionId: null,
    },
    seatsById: new Map(list.map((s) => [s.positionId, s])),
    usersById,
    personOverrides: [],
    delegations: [],
    capabilityHolders: new Map([["leave.manage", ["u-hr"]]]),
    unavailableUserIds: new Set(),
    hrCapabilityCode: "leave.manage",
    ...over,
  };
}

const step = (
  sequence: number,
  assigneeRule: WorkflowDefinitionStepSpec["assigneeRule"],
  extra: Partial<WorkflowDefinitionStepSpec> = {},
): WorkflowDefinitionStepSpec => ({
  sequence,
  action: "APPROVE",
  assigneeRule,
  positionId: null,
  capabilityCode: null,
  label: null,
  ...extra,
});

const supervisorThenHr = [
  step(1, "REPORTING_LINE"),
  step(2, "CAPABILITY_POOL", { capabilityCode: "leave.manage" }),
];

function firstUser(dir: RoutingDirectory, steps = supervisorThenHr) {
  const route = resolveRoute(steps, dir);
  if (!route.ok) throw new Error(route.message);
  return route.steps;
}

describe("resolveRoute — position chain", () => {
  it("routes to the immediate supervisor, then the HR pool", () => {
    const [s1, s2] = firstUser(directory());
    expect(s1!.assignee?.userId).toBe("u-sup");
    expect(s1!.routeSource).toBe("POSITION_CHAIN");
    expect(s2!.assignee).toBeNull();
    expect(s2!.capabilityCode).toBe("leave.manage");
    expect(s2!.routeSource).toBe("CAPABILITY_POOL");
  });

  it("skips a vacant seat and escalates up the chain", () => {
    const dir = directory();
    dir.seatsById.get("sup")!.candidates = [];
    expect(firstUser(dir)[0]!.assignee?.userId).toBe("u-mgr");
  });

  it("prefers an acting holder", () => {
    const dir = directory();
    dir.seatsById.get("sup")!.candidates = [
      person("sup"),
      person("acting", { isActing: true }),
    ];
    expect(firstUser(dir)[0]!.assignee?.userId).toBe("u-acting");
  });

  it("skips holders on leave / without a user", () => {
    const dir = directory();
    dir.seatsById.get("sup")!.candidates = [
      person("away", { employmentStatus: "ON_LEAVE" }),
      person("nouser", { userId: null }),
    ];
    expect(firstUser(dir)[0]!.assignee?.userId).toBe("u-mgr");
  });

  it("uses the assignment reports-to override as the start seat", () => {
    const dir = directory();
    dir.subject.assignmentReportsToPositionId = "dir";
    expect(firstUser(dir)[0]!.assignee?.userId).toBe("u-dir");
  });

  it("never routes to a Board member holding a management seat", () => {
    const dir = directory();
    dir.seatsById.get("sup")!.candidates = [person("boardie", { workforceCategory: "BOARD" })];
    const [s1] = firstUser(dir);
    expect(s1!.assignee?.userId).toBe("u-mgr");
    expect(s1!.notes.join(" ")).toMatch(/Board member/);
  });

  it("never routes to the subject (no self-approval)", () => {
    const dir = directory();
    dir.seatsById.get("sup")!.candidates = [person("subject")];
    expect(firstUser(dir)[0]!.assignee?.userId).toBe("u-mgr");
  });

  it("matches the legacy chain walker when no engine-only rule applies", () => {
    const dir = directory();
    dir.seatsById.get("sup")!.candidates = [];
    dir.seatsById.get("mgr")!.candidates = [
      person("m1", { employmentStatus: "SUSPENDED" }),
      person("m2"),
    ];
    const legacySeats = new Map<string, LeaveAuthoritySeat>(
      [...dir.seatsById.values()].map((s) => [
        s.positionId,
        {
          positionId: s.positionId,
          positionTitle: s.positionTitle,
          reportsToPositionId: s.reportsToPositionId,
          chartGroup: s.chartGroup,
          candidates: s.candidates.map((c) => ({ ...c })),
        },
      ]),
    );
    const legacy = resolveLeaveAuthorityAlongReportingLine({
      startSeatId: "sup",
      seatsById: legacySeats,
    });
    expect(legacy.ok && legacy.holder.userId).toBe("u-m2");
    expect(firstUser(dir)[0]!.assignee?.userId).toBe("u-m2");
  });
});

describe("resolveRoute — routing order fallbacks", () => {
  it("person override wins over the position chain", () => {
    const dir = directory({
      personOverrides: [
        {
          id: "po1",
          approverUserId: "u-dir",
          workflowKey: "leave",
          effectiveFrom: new Date("2026-11-01"),
          effectiveTo: null,
          revokedAt: null,
        },
      ],
    });
    const [s1] = firstUser(dir);
    expect(s1!.assignee?.userId).toBe("u-dir");
    expect(s1!.routeSource).toBe("PERSON_OVERRIDE");
  });

  it("ignores expired, revoked or other-workflow person overrides", () => {
    const base = {
      approverUserId: "u-dir",
      effectiveFrom: new Date("2026-11-01"),
      revokedAt: null as Date | null,
    };
    const dir = directory({
      personOverrides: [
        { id: "a", ...base, workflowKey: "leave", effectiveTo: new Date("2026-11-30") },
        { id: "b", ...base, workflowKey: "leave", effectiveTo: null, revokedAt: new Date() },
        { id: "c", ...base, workflowKey: "contracts", effectiveTo: null },
      ],
    });
    expect(firstUser(dir)[0]!.routeSource).toBe("POSITION_CHAIN");
  });

  it("falls back to the department head when the chain has no authority", () => {
    const dir = directory();
    dir.seatsById.get("staff")!.reportsToPositionId = null;
    const [s1] = firstUser(dir);
    expect(s1!.routeSource).toBe("DEPARTMENT_HEAD");
    expect(s1!.assignee?.userId).toBe("u-dir");
  });

  it("falls back to the HR pool when neither chain nor head can approve", () => {
    const dir = directory();
    dir.seatsById.get("staff")!.reportsToPositionId = null;
    dir.seatsById.get("staff")!.headOfDepartmentPositionId = null;
    const [s1] = firstUser(dir);
    expect(s1!.routeSource).toBe("HR_FALLBACK");
    expect(s1!.assignee).toBeNull();
    expect(s1!.capabilityCode).toBe("leave.manage");
  });

  it("refuses when even the HR pool is empty", () => {
    const dir = directory({ capabilityHolders: new Map() });
    dir.seatsById.get("staff")!.reportsToPositionId = null;
    dir.seatsById.get("staff")!.headOfDepartmentPositionId = null;
    const route = resolveRoute(supervisorThenHr, dir);
    expect(route.ok).toBe(false);
  });

  it("refuses Board subjects outright", () => {
    const dir = directory();
    dir.subject.workforceCategory = "BOARD";
    const route = resolveRoute(supervisorThenHr, dir);
    expect(route.ok).toBe(false);
    if (!route.ok) expect(route.message).toMatch(/Board/);
  });

  it("resolves a higher reporting-line officer and a named position", () => {
    const steps = [
      step(1, "REPORTING_LINE", { action: "ACKNOWLEDGE" }),
      step(2, "HIGHER_REPORTING_LINE", { action: "ACKNOWLEDGE" }),
      step(3, "NAMED_POSITION", { action: "ACKNOWLEDGE", positionId: "dir" }),
    ];
    const route = firstUser(directory(), steps);
    expect(route.map((s) => s.assignee?.userId)).toEqual(["u-sup", "u-mgr", "u-dir"]);
    expect(route.every((s) => s.action === "ACKNOWLEDGE")).toBe(true);
  });
});

describe("resolveRoute — delegation and alternates", () => {
  const delegation = (over: Partial<RoutingDirectory["delegations"][number]> = {}) => ({
    id: "d1",
    kind: "DELEGATION" as const,
    fromUserId: "u-sup",
    toUserId: "u-delegate",
    workflowKey: null,
    startsOn: new Date("2026-11-28"),
    endsOn: new Date("2026-12-05"),
    revokedAt: null,
    ...over,
  });

  it("hands a step to the delegate within the dates", () => {
    const [s1] = firstUser(directory({ delegations: [delegation()] }));
    expect(s1!.assignee?.userId).toBe("u-delegate");
    expect(s1!.originalAssigneeUserId).toBe("u-sup");
    expect(s1!.delegationKind).toBe("DELEGATION");
  });

  it("ignores delegations outside the dates or revoked", () => {
    expect(
      firstUser(directory({ delegations: [delegation({ endsOn: new Date("2026-11-30") })] }))[0]!
        .assignee?.userId,
    ).toBe("u-sup");
    expect(
      firstUser(directory({ delegations: [delegation({ revokedAt: new Date() })] }))[0]!
        .assignee?.userId,
    ).toBe("u-sup");
  });

  it("never delegates to the subject", () => {
    const [s1] = firstUser(directory({ delegations: [delegation({ toUserId: "u-subject" })] }));
    expect(s1!.assignee?.userId).toBe("u-sup");
  });

  it("uses an alternate only when the primary is away", () => {
    const alt = delegation({ id: "a1", kind: "ALTERNATE", endsOn: null });
    expect(firstUser(directory({ delegations: [alt] }))[0]!.assignee?.userId).toBe("u-sup");
    const [s1] = firstUser(
      directory({ delegations: [alt], unavailableUserIds: new Set(["u-sup"]) }),
    );
    expect(s1!.assignee?.userId).toBe("u-delegate");
    expect(s1!.delegationKind).toBe("ALTERNATE");
  });

  it("uses the subject's own backup first when their approver is away", () => {
    const alt = delegation({ id: "a1", kind: "ALTERNATE", endsOn: null });
    const [s1] = firstUser(
      directory({
        delegations: [alt],
        subjectBackupUserId: "u-dir",
        unavailableUserIds: new Set(["u-sup"]),
      }),
    );
    expect(s1!.assignee?.userId).toBe("u-dir");
    expect(s1!.notes.join(" ")).toMatch(/Backup approver/);
  });

  it("ignores the subject's backup when the approver is not away, or the backup is away too", () => {
    expect(firstUser(directory({ subjectBackupUserId: "u-dir" }))[0]!.assignee?.userId).toBe("u-sup");
    const [s1] = firstUser(
      directory({ subjectBackupUserId: "u-dir", unavailableUserIds: new Set(["u-sup", "u-dir"]) }),
    );
    expect(s1!.assignee?.userId).toBe("u-mgr");
  });

  it("passes over an alternate who is away too: next person up", () => {
    const alt = delegation({ id: "a1", kind: "ALTERNATE", endsOn: null });
    const [s1] = firstUser(
      directory({ delegations: [alt], unavailableUserIds: new Set(["u-sup", "u-delegate"]) }),
    );
    expect(s1!.assignee?.userId).toBe("u-mgr");
    expect(s1!.notes.join(" ")).toMatch(/alternate is away too/);
  });

  it("with no alternate, an away approver's step goes to the next person up", () => {
    const [s1] = firstUser(directory({ unavailableUserIds: new Set(["u-sup"]) }));
    expect(s1!.assignee?.userId).toBe("u-mgr");
    expect(s1!.originalAssigneeUserId).toBe("u-sup");
    expect(s1!.notes.join(" ")).toMatch(/away and has no alternate/);
  });

  it("skips anyone above who is also away", () => {
    const [s1] = firstUser(directory({ unavailableUserIds: new Set(["u-sup", "u-mgr"]) }));
    expect(s1!.assignee?.userId).toBe("u-dir");
  });

  it("keeps the away approver when nobody above is available", () => {
    const [s1] = firstUser(
      directory({ unavailableUserIds: new Set(["u-sup", "u-mgr", "u-dir"]) }),
    );
    expect(s1!.assignee?.userId).toBe("u-sup");
  });
});

describe("resolveEscalationTarget", () => {
  it("goes one usable seat above the current assignee", () => {
    const target = resolveEscalationTarget("sup", directory());
    expect(target?.assignee?.userId).toBe("u-mgr");
  });

  it("goes to HR when nothing usable is above (governance skipped)", () => {
    const target = resolveEscalationTarget("dir", directory());
    expect(target?.source).toBe("HR_FALLBACK");
    expect(target?.assignee).toBeNull();
  });
});

describe("seatOfUser", () => {
  it("finds the seat a user holds, for escalating a delegated step", async () => {
    const { seatOfUser } = await import("@/src/modules/workflow/lib/route-resolver");
    const dir = directory();
    expect(seatOfUser("u-mgr", dir)).toBe("mgr");
    expect(seatOfUser("u-nobody", dir)).toBeNull();
    expect(resolveEscalationTarget(seatOfUser("u-sup", dir), dir)?.assignee?.userId).toBe("u-mgr");
  });
});

describe("awayCoverTarget: a waiting step whose approver went away later", () => {
  it("moves to the next available person up when there is no alternate", () => {
    const moved = awayCoverTarget("u-sup", "sup", directory({ unavailableUserIds: new Set(["u-sup"]) }));
    expect(moved?.assignee.userId).toBe("u-mgr");
    expect(moved?.note).toMatch(/is away and has no alternate/);
  });

  it("moves to the alternate when one is set", () => {
    const alt = {
      id: "a1",
      kind: "ALTERNATE" as const,
      fromUserId: "u-sup",
      toUserId: "u-delegate",
      workflowKey: null,
      startsOn: new Date("2026-11-28"),
      endsOn: null,
      revokedAt: null,
    };
    const moved = awayCoverTarget("u-sup", "sup", directory({ delegations: [alt], unavailableUserIds: new Set(["u-sup"]) }));
    expect(moved?.assignee.userId).toBe("u-delegate");
    expect(moved?.delegationKind).toBe("ALTERNATE");
  });

  it("leaves it when the approver is not away", () => {
    expect(awayCoverTarget("u-sup", "sup", directory())).toBeNull();
  });
});

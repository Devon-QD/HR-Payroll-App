import { describe, expect, it } from "vitest";

import {
  buildContractYearTicks,
  buildEmploymentSpanModel,
  buildEndingSoonBand,
  buildLeaveSpanBands,
  categorizeLeaveType,
  CONTRACT_END_SOON_MONTHS,
  filterTimelineActivityEvents,
  isCancelledLifecycleStatus,
  isPlottableLeaveStatus,
  LEAVE_CATEGORY_COLORS,
  resolveLeaveBandColor,
} from "@/src/modules/hr/lib/employee-employment-span";

describe("filterTimelineActivityEvents", () => {
  it("drops cancelled lifecycle rows by status", () => {
    const filtered = filterTimelineActivityEvents([
      {
        kind: "lifecycle",
        status: "CANCELLED",
        title: "Onboarding · CANCELLED",
      },
      {
        kind: "lifecycle",
        status: "OPEN",
        title: "Onboarding · OPEN",
      },
      {
        kind: "hire",
        title: "Hired",
      },
    ]);

    expect(filtered.map((row) => row.title)).toEqual([
      "Onboarding · OPEN",
      "Hired",
    ]);
  });

  it("drops cancelled lifecycle rows by title fallback", () => {
    const filtered = filterTimelineActivityEvents([
      {
        kind: "lifecycle",
        title: "Offboarding · CANCELLED",
      },
      {
        kind: "leave",
        title: "Vacation · APPROVED",
      },
    ]);

    expect(filtered).toHaveLength(1);
    expect(filtered[0]?.title).toBe("Vacation · APPROVED");
  });
});

describe("leave category + color mapping", () => {
  it("recognizes cancelled lifecycle and plottable leave statuses", () => {
    expect(isCancelledLifecycleStatus("CANCELLED")).toBe(true);
    expect(isCancelledLifecycleStatus("OPEN")).toBe(false);
    expect(isPlottableLeaveStatus("APPROVED")).toBe(true);
    expect(isPlottableLeaveStatus("MANAGER_APPROVED")).toBe(true);
    expect(isPlottableLeaveStatus("CANCELLED")).toBe(false);
    expect(isPlottableLeaveStatus("DRAFT")).toBe(false);
  });

  it("infers vacation, sick, and personal by name/code as rollout fallback", () => {
    expect(
      categorizeLeaveType({ leaveTypeCode: "VACATION", leaveTypeName: "Vacation" }),
    ).toBe("vacation");
    expect(
      categorizeLeaveType({ leaveTypeCode: "AL", leaveTypeName: "Annual leave" }),
    ).toBe("vacation");
    expect(
      categorizeLeaveType({ leaveTypeCode: "SICK", leaveTypeName: "Sick leave" }),
    ).toBe("sick");
    expect(
      categorizeLeaveType({
        leaveTypeCode: "PERS",
        leaveTypeName: "Personal / compassionate",
      }),
    ).toBe("personal");
    expect(
      categorizeLeaveType({ leaveTypeCode: "STUDY", leaveTypeName: "Study" }),
    ).toBe("other");
  });

  it("prefers leaveType.category over name/code heuristics", () => {
    // Code/name would say vacation, but DB category wins.
    const resolved = resolveLeaveBandColor({
      leaveTypeCode: "VAC",
      leaveTypeName: "Vacation Leave",
      leaveTypeColour: null,
      leaveTypeCategory: "SICK",
    });
    expect(resolved).toEqual({
      token: "sick",
      label: "Vacation Leave",
      color: LEAVE_CATEGORY_COLORS.sick,
    });

    // Misnamed type still follows DB category.
    expect(
      resolveLeaveBandColor({
        leaveTypeCode: "STUDY",
        leaveTypeName: "Study leave",
        leaveTypeColour: null,
        leaveTypeCategory: "PERSONAL",
      }).token,
    ).toBe("personal");
  });

  it("assigns distinct lively colors per category and shows type name", () => {
    const vacation = resolveLeaveBandColor({
      leaveTypeCode: "VAC",
      leaveTypeName: "Annual vacation",
      leaveTypeColour: null,
      leaveTypeCategory: "VACATION",
    });
    const sick = resolveLeaveBandColor({
      leaveTypeCode: "SICK",
      leaveTypeName: "Sick leave",
      leaveTypeColour: null,
      leaveTypeCategory: "SICK",
    });
    const personal = resolveLeaveBandColor({
      leaveTypeCode: "PERS",
      leaveTypeName: "Personal day",
      leaveTypeColour: null,
      leaveTypeCategory: "PERSONAL",
    });

    expect(vacation).toEqual({
      token: "vacation",
      label: "Annual vacation",
      color: LEAVE_CATEGORY_COLORS.vacation,
    });
    expect(sick).toEqual({
      token: "sick",
      label: "Sick leave",
      color: LEAVE_CATEGORY_COLORS.sick,
    });
    expect(personal).toEqual({
      token: "personal",
      label: "Personal day",
      color: LEAVE_CATEGORY_COLORS.personal,
    });
    expect(new Set([vacation.color, sick.color, personal.color]).size).toBe(3);

    // Category palette wins over org leaveTypeColour for the main three.
    expect(
      resolveLeaveBandColor({
        leaveTypeCode: "VAC",
        leaveTypeName: "Vacation",
        leaveTypeColour: "#111111",
        leaveTypeCategory: "VACATION",
      }).color,
    ).toBe(LEAVE_CATEGORY_COLORS.vacation);
  });

  it("for OTHER uses valid hex colour else amber fallback", () => {
    expect(
      resolveLeaveBandColor({
        leaveTypeCode: "STUDY",
        leaveTypeName: "Study",
        leaveTypeColour: "#336699",
        leaveTypeCategory: "OTHER",
      }),
    ).toEqual({
      token: "other",
      label: "Study",
      color: "#336699",
    });

    expect(
      resolveLeaveBandColor({
        leaveTypeCode: "JURY",
        leaveTypeName: "Jury duty",
        leaveTypeColour: "not-a-hex",
        leaveTypeCategory: "OTHER",
      }).color,
    ).toBe(LEAVE_CATEGORY_COLORS.other);

    expect(
      resolveLeaveBandColor({
        leaveTypeCode: "JURY",
        leaveTypeName: "Jury duty",
        leaveTypeColour: null,
        leaveTypeCategory: "OTHER",
      }).color,
    ).toBe(LEAVE_CATEGORY_COLORS.other);
  });

  it("falls back to infer helper when category is missing", () => {
    expect(
      resolveLeaveBandColor({
        leaveTypeCode: "AL",
        leaveTypeName: "Annual leave",
        leaveTypeColour: null,
      }).token,
    ).toBe("vacation");

    expect(
      resolveLeaveBandColor({
        leaveTypeCode: "X",
        leaveTypeName: "Mystery",
        leaveTypeColour: null,
        leaveTypeCategory: null,
      }).token,
    ).toBe("other");
  });
});

describe("buildLeaveSpanBands", () => {
  it("plots approved leave with category colors and skips cancelled", () => {
    const axisStart = Date.UTC(2026, 6, 1);
    const axisEnd = Date.UTC(2029, 5, 30);
    const bands = buildLeaveSpanBands({
      axisStartMs: axisStart,
      axisEndMs: axisEnd,
      leaves: [
        {
          id: "1",
          startDate: "2026-08-10",
          endDate: "2026-08-20",
          status: "APPROVED",
          leaveTypeName: "Vacation",
          leaveTypeCode: "VAC",
          leaveTypeColour: null,
          leaveTypeCategory: "VACATION",
          href: "/people/leave/1",
        },
        {
          id: "2",
          startDate: "2026-09-01",
          endDate: "2026-09-03",
          status: "APPROVED",
          leaveTypeName: "Sick leave",
          leaveTypeCode: "SICK",
          leaveTypeColour: null,
          leaveTypeCategory: "SICK",
          href: "/people/leave/2",
        },
        {
          id: "3",
          startDate: "2026-09-10",
          endDate: "2026-09-12",
          status: "APPROVED",
          leaveTypeName: "Personal day",
          leaveTypeCode: "PERS",
          leaveTypeColour: null,
          leaveTypeCategory: "PERSONAL",
          href: "/people/leave/3",
        },
        {
          id: "4",
          startDate: "2026-10-01",
          endDate: "2026-10-05",
          status: "CANCELLED",
          leaveTypeName: "Vacation",
          leaveTypeCode: "VAC",
          leaveTypeColour: null,
          leaveTypeCategory: "VACATION",
          href: "/people/leave/4",
        },
      ],
    });

    expect(bands).toHaveLength(3);
    expect(bands.map((b) => b.colorToken)).toEqual([
      "vacation",
      "sick",
      "personal",
    ]);
    // Modal/legend labels prefer the leave type name.
    expect(bands.map((b) => b.label)).toEqual([
      "Vacation",
      "Sick leave",
      "Personal day",
    ]);
    expect(bands.map((b) => b.color)).toEqual([
      LEAVE_CATEGORY_COLORS.vacation,
      LEAVE_CATEGORY_COLORS.sick,
      LEAVE_CATEGORY_COLORS.personal,
    ]);
  });
});

describe("ending soon window", () => {
  it(`builds a ${CONTRACT_END_SOON_MONTHS}-month renew window before contract end`, () => {
    const axisStart = Date.UTC(2026, 6, 1);
    const axisEnd = Date.UTC(2029, 6, 15);
    const band = buildEndingSoonBand({
      contractEndIso: "2029-06-30",
      axisStartMs: axisStart,
      axisEndMs: axisEnd,
      tenureStartMs: axisStart,
    });

    expect(band).not.toBeNull();
    expect(band!.kind).toBe("ending_soon");
    expect(band!.startIso).toBe("2029-03-30");
    expect(band!.endIso).toBe("2029-06-30");
    expect(band!.startPct).toBeLessThan(band!.endPct);
    expect(band!.label).toBe("Ending soon");
  });
});

describe("buildContractYearTicks", () => {
  it("places hire/contract anniversary ticks as Y1, Y2, …", () => {
    const startIso = "2026-07-01";
    const startMs = Date.UTC(2026, 6, 1);
    const endMs = Date.UTC(2029, 5, 30);
    const ticks = buildContractYearTicks({
      startIso,
      tenureEndMs: endMs,
      axisStartMs: startMs - 7 * 24 * 60 * 60 * 1000,
      axisEndMs: endMs + 7 * 24 * 60 * 60 * 1000,
    });

    // Y3 (2029-07-01) is after tenure end 2029-06-30 — omitted.
    expect(ticks.map((t) => t.label)).toEqual(["Y1", "Y2"]);
    expect(ticks.map((t) => t.iso)).toEqual(["2027-07-01", "2028-07-01"]);
    expect(ticks.every((t) => t.yearIndex >= 1)).toBe(true);
    expect(ticks[0]!.pct).toBeLessThan(ticks[1]!.pct);
  });
});

describe("buildEmploymentSpanModel", () => {
  it("returns null without a hire or contract start", () => {
    expect(
      buildEmploymentSpanModel({
        hireDate: null,
        terminationDate: null,
        contractStartDate: null,
        contractEndDate: null,
        probationEndDate: null,
      }),
    ).toBeNull();
  });

  it("places hire, probation, today, contract end, and ending-soon", () => {
    const model = buildEmploymentSpanModel(
      {
        hireDate: "2026-07-01",
        terminationDate: null,
        contractStartDate: "2026-07-01",
        contractEndDate: "2029-06-30",
        probationEndDate: "2026-10-01",
      },
      new Date("2026-11-27T12:00:00.000Z"),
    );

    expect(model).not.toBeNull();
    expect(model!.tenure).not.toBeNull();
    expect(model!.probation).not.toBeNull();
    expect(model!.endingSoon).not.toBeNull();
    expect(model!.endingSoon!.startIso).toBe("2029-03-30");
    expect(model!.yearTicks.map((t) => t.label)).toEqual(["Y1", "Y2"]);
    expect(model!.todayPct).not.toBeNull();
    expect(model!.legend.some((item) => item.key === "ending_soon")).toBe(true);
    expect(model!.markers.map((m) => m.kind)).toEqual([
      "hire",
      "probation",
      "today",
      "contract_end",
    ]);
  });

  it("includes leave category legend and skips cancelled lifecycle", () => {
    const model = buildEmploymentSpanModel(
      {
        hireDate: "2026-07-01",
        terminationDate: null,
        contractStartDate: "2026-07-01",
        contractEndDate: "2029-06-30",
        probationEndDate: "2027-01-01",
        leaves: [
          {
            id: "lv1",
            startDate: "2026-12-01",
            endDate: "2026-12-10",
            status: "APPROVED",
            leaveTypeName: "Annual leave",
            leaveTypeCode: "AL",
            leaveTypeColour: null,
            leaveTypeCategory: "VACATION",
            href: "/people/leave/lv1",
          },
          {
            id: "lv2",
            startDate: "2027-01-05",
            endDate: "2027-01-07",
            status: "APPROVED",
            leaveTypeName: "Sick leave",
            leaveTypeCode: "SICK",
            leaveTypeColour: null,
            leaveTypeCategory: "SICK",
            href: "/people/leave/lv2",
          },
        ],
        renewals: [
          {
            id: "c2",
            startDate: "2027-07-01",
            changeType: "RENEWAL",
            status: "ACTIVE",
            jobTitle: "Senior ICT Officer",
            href: "/people/employees/x/contracts/c2",
          },
        ],
        lifecycle: [
          {
            id: "ob1",
            kind: "onboarding",
            openedAt: "2026-07-05",
            status: "CANCELLED",
            label: "NEW_HIRE",
            href: "/people/lifecycle",
          },
          {
            id: "ob2",
            kind: "onboarding",
            openedAt: "2026-07-08",
            status: "OPEN",
            label: "NEW_HIRE",
            href: "/people/lifecycle",
          },
        ],
      },
      new Date("2026-11-27T12:00:00.000Z"),
    );

    expect(model!.leaves).toHaveLength(2);
    expect(model!.legend.map((item) => item.label)).toEqual(
      expect.arrayContaining(["Annual leave", "Sick leave", "Ending soon"]),
    );
    expect(model!.markers.some((m) => m.kind === "renewal")).toBe(true);
    expect(model!.markers.some((m) => m.id === "lifecycle-ob2")).toBe(true);
    expect(model!.markers.some((m) => m.id === "lifecycle-ob1")).toBe(false);
  });

  it("prefers contract start over a conflicting hire date", () => {
    const model = buildEmploymentSpanModel(
      {
        hireDate: "2026-01-01",
        terminationDate: null,
        contractStartDate: "2026-07-01",
        contractEndDate: "2027-06-30",
        probationEndDate: null,
      },
      new Date("2026-11-27T12:00:00.000Z"),
    );

    expect(model).not.toBeNull();
    const hireMarker = model!.markers.find((m) => m.kind === "hire");
    expect(hireMarker?.iso).toBe("2026-07-01");
    expect(hireMarker?.label).toBe("Start");
  });

  it("wires ending-soon and exit pins to offboarding href", () => {
    const ending = buildEmploymentSpanModel(
      {
        hireDate: "2026-07-01",
        terminationDate: null,
        contractStartDate: "2026-07-01",
        contractEndDate: "2029-06-30",
        probationEndDate: null,
        offboardingHref: "/people/employees/x/lifecycle#offboarding",
      },
      new Date("2026-11-27T12:00:00.000Z"),
    );
    expect(ending!.endingSoon?.href).toBe(
      "/people/employees/x/lifecycle#offboarding",
    );
    expect(
      ending!.markers.find((m) => m.kind === "contract_end")?.href,
    ).toBe("/people/employees/x/lifecycle#offboarding");

    const exited = buildEmploymentSpanModel(
      {
        hireDate: "2024-01-15",
        terminationDate: "2025-06-01",
        contractStartDate: "2024-01-15",
        contractEndDate: "2025-12-31",
        probationEndDate: null,
        offboardingHref: "/people/employees/x/lifecycle#offboarding",
      },
      new Date("2025-07-01T12:00:00.000Z"),
    );
    expect(exited!.markers.find((m) => m.kind === "exit")?.href).toBe(
      "/people/employees/x/lifecycle#offboarding",
    );
  });

  it("uses exit marker when terminated and skips ending-soon", () => {
    const model = buildEmploymentSpanModel(
      {
        hireDate: "2024-01-15",
        terminationDate: "2025-06-01",
        contractStartDate: "2024-01-15",
        contractEndDate: "2026-01-14",
        probationEndDate: null,
      },
      new Date("2026-11-27T12:00:00.000Z"),
    );

    expect(model!.markers.some((m) => m.kind === "exit")).toBe(true);
    expect(model!.markers.some((m) => m.kind === "contract_end")).toBe(false);
    expect(model!.endingSoon).toBeNull();
  });
});

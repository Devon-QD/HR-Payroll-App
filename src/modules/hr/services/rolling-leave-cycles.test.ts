import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));

import { resolveContractLeaveCycleMode } from "@/src/modules/hr/services/rolling-leave-cycles";

const d = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

describe("resolveContractLeaveCycleMode", () => {
  it("fixed-term on the default keeps one contract-period cycle", () => {
    expect(
      resolveContractLeaveCycleMode({
        contractEnd: d("2027-12-31"),
        organizationBasis: "CONTRACT_PERIOD",
        leaveTypeBasis: null,
        existingRows: [],
      }),
    ).toEqual({ mode: "single" });
  });

  it("open-ended contracts always roll, by the organisation's leave year", () => {
    expect(
      resolveContractLeaveCycleMode({
        contractEnd: null,
        organizationBasis: "CONTRACT_PERIOD",
        leaveTypeBasis: null,
        existingRows: [],
      }),
    ).toEqual({ mode: "rolling", basis: "CONTRACT_PERIOD" });
    expect(
      resolveContractLeaveCycleMode({
        contractEnd: null,
        organizationBasis: "CALENDAR_YEAR",
        leaveTypeBasis: null,
        existingRows: [],
      }),
    ).toEqual({ mode: "rolling", basis: "CALENDAR_YEAR" });
  });

  it("a leave type override wins over the organisation", () => {
    expect(
      resolveContractLeaveCycleMode({
        contractEnd: null,
        organizationBasis: "CALENDAR_YEAR",
        leaveTypeBasis: "ANNIVERSARY",
        existingRows: [],
      }),
    ).toEqual({ mode: "rolling", basis: "ANNIVERSARY" });
  });

  it("existing fixed-term contract-period cycles stay as they are after a switch", () => {
    expect(
      resolveContractLeaveCycleMode({
        contractEnd: d("2027-12-31"),
        organizationBasis: "CALENDAR_YEAR",
        leaveTypeBasis: null,
        existingRows: [
          {
            leaveTypeId: "vac",
            cycleStart: d("2025-01-15"),
            cycleEnd: d("2027-12-31"),
            leaveYearBasis: null,
          },
        ],
      }),
    ).toEqual({ mode: "single" });
  });

  it("a contract keeps the leave year its cycles were first cut by", () => {
    expect(
      resolveContractLeaveCycleMode({
        contractEnd: null,
        organizationBasis: "ANNIVERSARY",
        leaveTypeBasis: null,
        existingRows: [
          {
            leaveTypeId: "vac",
            cycleStart: d("2025-07-01"),
            cycleEnd: d("2025-12-31"),
            leaveYearBasis: "CALENDAR_YEAR",
          },
          {
            leaveTypeId: "vac",
            cycleStart: d("2026-01-01"),
            cycleEnd: d("2026-12-31"),
            leaveYearBasis: "CALENDAR_YEAR",
          },
        ],
      }),
    ).toEqual({ mode: "rolling", basis: "CALENDAR_YEAR" });
  });

  it("new fixed-term contracts follow a calendar leave year once chosen", () => {
    expect(
      resolveContractLeaveCycleMode({
        contractEnd: d("2028-03-31"),
        organizationBasis: "CALENDAR_YEAR",
        leaveTypeBasis: null,
        existingRows: [],
      }),
    ).toEqual({ mode: "rolling", basis: "CALENDAR_YEAR" });
  });
});

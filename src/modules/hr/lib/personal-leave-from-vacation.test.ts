import { describe, expect, it } from "vitest";

import {
  applyLeaveApprove,
  applyLeaveReserve,
} from "@/src/modules/hr/lib/leave-balance-math";
import {
  applyPersonalLeaveSliceToRemainings,
  availablePersonalLeave,
  planPersonalLeaveFromVacation,
} from "@/src/modules/hr/lib/personal-leave-from-vacation";

const yearWithPersonal = {
  periodStart: new Date("2026-01-01T00:00:00.000Z"),
  periodEnd: new Date("2026-12-31T00:00:00.000Z"),
  personalDays: "5",
};

const yearWithoutPersonal = {
  periodStart: new Date("2027-01-01T00:00:00.000Z"),
  periodEnd: new Date("2027-12-31T00:00:00.000Z"),
  personalDays: null,
};

describe("personal leave from vacation", () => {
  it("reduces personal and vacation by 2 with counted utilization of 2", () => {
    const plan = planPersonalLeaveFromVacation({
      leaveTypeCategory: "PERSONAL",
      requestedQuantity: "2",
      chargeableDays: [
        { leaveDate: new Date("2026-03-02T00:00:00.000Z"), quantity: "1" },
        { leaveDate: new Date("2026-03-03T00:00:00.000Z"), quantity: "1" },
      ],
      leaveYears: [yearWithPersonal],
    });

    expect(plan).toEqual({
      personalDeduction: "2",
      vacationSliceQuantity: "2",
      countedUtilization: "2",
    });

    const after = applyPersonalLeaveSliceToRemainings({
      personalRemaining: "5",
      vacationRemaining: "15",
      personalDeduction: plan.personalDeduction,
      vacationSliceQuantity: plan.vacationSliceQuantity,
    });

    expect(after).toEqual({
      personalRemaining: "3",
      vacationRemaining: "13",
      countedUtilization: "2",
    });
  });

  it("available personal is min(personal remaining, vacation remaining)", () => {
    expect(
      availablePersonalLeave({
        personalRemaining: "5",
        vacationRemaining: "3",
        sliceApplies: true,
      }),
    ).toBe("3");

    expect(
      availablePersonalLeave({
        personalRemaining: "2",
        vacationRemaining: "10",
        sliceApplies: true,
      }),
    ).toBe("2");
  });

  it("personal allowance null => vacation deduction 0, personal equals request", () => {
    const plan = planPersonalLeaveFromVacation({
      leaveTypeCategory: "PERSONAL",
      requestedQuantity: "2",
      chargeableDays: [
        { leaveDate: new Date("2027-06-01T00:00:00.000Z"), quantity: "1" },
        { leaveDate: new Date("2027-06-02T00:00:00.000Z"), quantity: "1" },
      ],
      leaveYears: [yearWithoutPersonal],
    });

    expect(plan).toEqual({
      personalDeduction: "2",
      vacationSliceQuantity: null,
      countedUtilization: "2",
    });

    const after = applyPersonalLeaveSliceToRemainings({
      personalRemaining: "5",
      vacationRemaining: "15",
      personalDeduction: plan.personalDeduction,
      vacationSliceQuantity: plan.vacationSliceQuantity,
    });

    expect(after.vacationRemaining).toBe("15");
    expect(after.personalRemaining).toBe("3");
    expect(after.countedUtilization).toBe("2");
  });

  it("splits multi-year requests: only days in years with personalDays slice vacation", () => {
    const plan = planPersonalLeaveFromVacation({
      leaveTypeCategory: "PERSONAL",
      requestedQuantity: "3",
      chargeableDays: [
        { leaveDate: new Date("2026-12-30T00:00:00.000Z"), quantity: "1" },
        { leaveDate: new Date("2026-12-31T00:00:00.000Z"), quantity: "1" },
        { leaveDate: new Date("2027-01-02T00:00:00.000Z"), quantity: "1" },
      ],
      leaveYears: [yearWithPersonal, yearWithoutPersonal],
    });

    expect(plan.personalDeduction).toBe("3");
    expect(plan.vacationSliceQuantity).toBe("2");
    expect(plan.countedUtilization).toBe("3");
  });

  it("reserve reduces available once; approve moves reserved to taken without reducing available again", () => {
    const personalStart = {
      reserved: "0",
      taken: "0",
      availableBalance: "5",
    };
    const vacationStart = {
      reserved: "0",
      taken: "0",
      availableBalance: "15",
    };

    const reservedPersonal = applyLeaveReserve(personalStart, "2");
    const reservedVacation = applyLeaveReserve(vacationStart, "2");

    expect(reservedPersonal.availableBalance).toBe("3");
    expect(reservedVacation.availableBalance).toBe("13");
    expect(reservedPersonal.reserved).toBe("2");
    expect(reservedVacation.reserved).toBe("2");

    const approvedPersonal = applyLeaveApprove(reservedPersonal, "2");
    const approvedVacation = applyLeaveApprove(reservedVacation, "2");

    expect(approvedPersonal.availableBalance).toBe("3");
    expect(approvedVacation.availableBalance).toBe("13");
    expect(approvedPersonal.reserved).toBe("0");
    expect(approvedVacation.reserved).toBe("0");
    expect(approvedPersonal.taken).toBe("2");
    expect(approvedVacation.taken).toBe("2");
  });
});

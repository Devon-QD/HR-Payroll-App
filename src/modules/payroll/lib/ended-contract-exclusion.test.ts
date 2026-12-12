import { describe, expect, it } from "vitest";

import {
  endedContractReason,
  isEndedContractReason,
  type EndedContractInput,
} from "@/src/modules/payroll/lib/ended-contract-exclusion";
import { buildMonthlyPeriodBounds } from "@/src/modules/payroll/lib/pay-period";
import { suspensionExclusionReason } from "@/src/modules/payroll/lib/payroll-suspension";

const january = buildMonthlyPeriodBounds("2027-01")!;
const day = (value: string) => new Date(`${value}T00:00:00.000Z`);

function contract(
  status: string,
  start: string,
  end: string | null,
  lastDay: string | null = null,
): EndedContractInput {
  return {
    status,
    startDate: day(start),
    endDate: end ? day(end) : null,
    terminationDate: lastDay ? day(lastDay) : null,
  };
}

describe("endedContractReason", () => {
  it("leaves out someone whose last day was before the month", () => {
    const reason = endedContractReason(
      [contract("ACTIVE", "2026-06-15", "2029-06-14", "2026-12-22")],
      january,
    );
    expect(reason).toMatch(/^Contract ended .*2026$/);
    expect(isEndedContractReason(reason)).toBe(true);
  });

  it.each(["TERMINATED", "EXPIRED", "SUPERSEDED"])("treats a %s contract the same way", (status) => {
    expect(endedContractReason([contract(status, "2026-01-01", "2026-12-31")], january)).not.toBeNull();
  });

  it("pays someone who worked the first day of the month", () => {
    expect(
      endedContractReason([contract("TERMINATED", "2026-06-15", "2029-06-14", "2027-01-01")], january),
    ).toBeNull();
  });

  it("pays someone whose new contract starts on the last day of the month", () => {
    expect(
      endedContractReason(
        [contract("EXPIRED", "2026-01-01", "2026-12-31"), contract("ACTIVE", "2027-01-31", null)],
        january,
      ),
    ).toBeNull();
  });

  it("leaves out someone returning on a contract that starts after the month", () => {
    expect(
      endedContractReason(
        [contract("EXPIRED", "2026-01-01", "2026-12-31"), contract("ACTIVE", "2027-02-01", null)],
        january,
      ),
    ).not.toBeNull();
  });

  it("says when a renewal is waiting", () => {
    expect(
      endedContractReason(
        [contract("EXPIRED", "2026-01-01", "2026-12-31"), contract("PENDING_APPROVAL", "2027-01-01", "2027-12-31")],
        january,
      ),
    ).toContain("the new contract is not active yet");
  });

  it("uses the latest end date when there were several contracts", () => {
    expect(
      endedContractReason(
        [contract("EXPIRED", "2026-07-01", "2026-12-31"), contract("SUPERSEDED", "2025-07-01", "2026-06-30")],
        january,
      ),
    ).toContain("Dec 2026");
  });

  it("does not leave out people with no contract, a future one or only a draft", () => {
    expect(endedContractReason([], january)).toBeNull();
    expect(endedContractReason([contract("ACTIVE", "2027-02-01", null)], january)).toBeNull();
    expect(endedContractReason([contract("DRAFT", "2026-01-01", "2026-12-31")], january)).toBeNull();
  });
});

it("does not mistake a no-pay month for an ended contract", () => {
  expect(isEndedContractReason(suspensionExclusionReason("Contract ended"))).toBe(false);
  expect(isEndedContractReason(null)).toBe(false);
});

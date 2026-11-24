import { describe, expect, it } from "vitest";

import { canEditEmploymentContractInPlace } from "@/src/modules/hr/lib/can-edit-employment-contract-in-place";

describe("canEditEmploymentContractInPlace", () => {
  const asOf = new Date("2026-10-05T12:00:00.000Z");

  it("allows the live current ACTIVE contract", () => {
    expect(
      canEditEmploymentContractInPlace({
        status: "ACTIVE",
        isCurrent: true,
        startDate: "2026-01-01",
        asOf,
      }),
    ).toBe(true);
  });

  it("allows a scheduled ACTIVE contract that has not started yet", () => {
    expect(
      canEditEmploymentContractInPlace({
        status: "ACTIVE",
        isCurrent: false,
        startDate: "2026-11-01",
        asOf,
      }),
    ).toBe(true);
  });

  it("blocks superseded, expired, terminated, and draft contracts", () => {
    expect(
      canEditEmploymentContractInPlace({
        status: "SUPERSEDED",
        isCurrent: false,
        startDate: "2025-01-01",
        asOf,
      }),
    ).toBe(false);

    expect(
      canEditEmploymentContractInPlace({
        status: "EXPIRED",
        isCurrent: false,
        startDate: "2024-01-01",
        asOf,
      }),
    ).toBe(false);

    expect(
      canEditEmploymentContractInPlace({
        status: "TERMINATED",
        isCurrent: false,
        startDate: "2025-01-01",
        asOf,
      }),
    ).toBe(false);

    expect(
      canEditEmploymentContractInPlace({
        status: "DRAFT",
        isCurrent: false,
        startDate: "2026-11-01",
        asOf,
      }),
    ).toBe(false);
  });

  it("blocks past ACTIVE non-current terms that are not scheduled", () => {
    expect(
      canEditEmploymentContractInPlace({
        status: "ACTIVE",
        isCurrent: false,
        startDate: "2025-01-01",
        asOf,
      }),
    ).toBe(false);
  });
});

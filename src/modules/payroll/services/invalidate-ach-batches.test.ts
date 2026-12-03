import { beforeEach, describe, expect, it, vi } from "vitest";

type Detail = {
  amount: number;
  payrollPaymentAllocation: { amount: number; status: string };
};

const state = vi.hoisted(() => ({
  batch: null as null | { id: string; controlTotalAmount: number; batchNumber: string; details: Detail[] },
  updates: [] as Array<{ id: string; status: string }>,
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    achPaymentBatch: {
      findMany: vi.fn(async () => (state.batch ? [state.batch] : [])),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: { status: string } }) => {
        state.updates.push({ id: where.id, status: data.status });
        return {};
      }),
    },
  },
}));

vi.mock("@/src/modules/audit/services/record-audit-event", () => ({
  recordAuditEvent: vi.fn(async () => undefined),
}));

import { invalidateAchBatchesIfPayrollChanged } from "@/src/modules/payroll/services/invalidate-ach-batches";

const run = { payRunId: "run", organizationId: "org", actorUserId: "u1" };

function achLine(amount: number, current = amount, status = "EXPORTED"): Detail {
  return { amount, payrollPaymentAllocation: { amount: current, status } };
}

describe("invalidateAchBatchesIfPayrollChanged", () => {
  beforeEach(() => {
    state.updates = [];
  });

  it("keeps a file whose ACH lines are unchanged, though the run also has a manual payee", async () => {
    // 11 ACH credits = 151,619.25; the 9,300.00 manual payment is never in the file.
    const lines = [...Array.from({ length: 10 }, () => achLine(13000)), achLine(21619.25)];
    state.batch = { id: "b1", controlTotalAmount: 151619.25, batchNumber: "ACH-1", details: lines };
    const result = await invalidateAchBatchesIfPayrollChanged(run);
    expect(result.invalidatedBatchIds).toEqual([]);
    expect(state.updates).toEqual([]);
  });

  it("invalidates when a paid amount changed", async () => {
    state.batch = { id: "b1", controlTotalAmount: 2000, batchNumber: "ACH-1", details: [achLine(1000), achLine(1000, 1100)] };
    const result = await invalidateAchBatchesIfPayrollChanged(run);
    expect(result.invalidatedBatchIds).toEqual(["b1"]);
    expect(state.updates).toEqual([{ id: "b1", status: "INVALIDATED" }]);
  });

  it("invalidates when a paid allocation was cancelled (payments re-prepared)", async () => {
    state.batch = { id: "b1", controlTotalAmount: 2000, batchNumber: "ACH-1", details: [achLine(1000), achLine(1000, 1000, "CANCELLED")] };
    const result = await invalidateAchBatchesIfPayrollChanged(run);
    expect(result.invalidatedBatchIds).toEqual(["b1"]);
  });

  it("ignores a bank return on an exported line", async () => {
    state.batch = { id: "b1", controlTotalAmount: 2000, batchNumber: "ACH-1", details: [achLine(1000), achLine(1000, 1000, "RETURNED")] };
    const result = await invalidateAchBatchesIfPayrollChanged(run);
    expect(result.invalidatedBatchIds).toEqual([]);
  });
});

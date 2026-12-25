import { describe, expect, it } from "vitest";

import { bankFileApprovalBlocker } from "./bank-file-approval";

const approvedAt = new Date("2026-12-20T00:00:00Z");
const check = (status: Parameters<typeof bankFileApprovalBlocker>[0]["status"], approved: Date | null = null, approvalRequired = true) =>
  bankFileApprovalBlocker({ approvalRequired, status, approvedAt: approved });

describe("bankFileApprovalBlocker", () => {
  it("never blocks when the setting is off", () => {
    expect(check("READY_FOR_APPROVAL", null, false)).toBeNull();
    expect(check("INVALIDATED", null, false)).toBeNull();
  });
  it("waits for approval", () => {
    expect(check("PENDING_APPROVAL")).toContain("needs approval first");
    expect(check("READY_FOR_APPROVAL")).toContain("needs approval first");
    expect(check("APPROVED", approvedAt)).toBeNull();
  });
  it("lets an approved file be made again, but not one that was never approved", () => {
    expect(check("GENERATED", approvedAt)).toBeNull();
    expect(check("GENERATED")).toContain("without approval");
  });
  it("asks for a new approval when the payments changed", () => {
    expect(check("INVALIDATED", approvedAt)).toContain("changed since");
  });
});

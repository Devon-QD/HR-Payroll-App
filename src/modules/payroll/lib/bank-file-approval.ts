import type { AchPaymentBatchStatus } from "@/generated/prisma/enums";

/**
 * Why a bank file can't be made yet when bank files need approval, or null.
 * A file already made from an approved batch may be made again; one whose
 * payments have changed since needs approving afresh.
 */
export function bankFileApprovalBlocker(input: {
  approvalRequired: boolean;
  status: AchPaymentBatchStatus;
  approvedAt: Date | null;
}): string | null {
  if (!input.approvalRequired || input.status === "APPROVED") return null;
  if (input.status === "INVALIDATED") {
    return "The payments have changed since this bank file was made. Cancel it under Payments, then make a new one so it can be approved.";
  }
  if (input.approvedAt && (input.status === "GENERATED" || input.status === "EXPORTED")) return null;
  if (input.status === "GENERATED" || input.status === "EXPORTED") {
    return "This bank file was made without approval. Cancel it under Payments, then make a new one so it can be approved.";
  }
  return "This bank file needs approval first. Someone other than the person who prepared it can approve it under Payments.";
}

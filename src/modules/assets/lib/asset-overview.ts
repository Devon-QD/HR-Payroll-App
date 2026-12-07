/**
 * The "Attention required" card on the asset overview (enterprise phase D).
 * One list, built from rules that already exist elsewhere (record gaps,
 * warranty window, loan due date, verification status), so the overview never
 * invents a flag the register does not also know about. Client-safe.
 */
import type { AssetRecordGap } from "@/src/modules/assets/lib/asset-record-gaps";
import type { WarrantyAttention } from "@/src/modules/assets/lib/asset-attention-rules";
import type { VerificationStatus } from "@/src/modules/assets/lib/asset-state";

export type AttentionTone = "danger" | "warning" | "info";

export type AttentionItem = {
  key: string;
  tone: AttentionTone;
  label: string;
  /** The tab that holds the detail, when there is one. */
  section?: "custody" | "verification" | "financials";
};

export function assetAttentionItems(input: {
  recordGaps: readonly AssetRecordGap[];
  warranty: WarrantyAttention | null;
  loanOverdue: boolean;
  loanDue: string | null;
  /** The open custody began on a date that is not exactly known. */
  openCustodyPrecision: string | null;
  verification: VerificationStatus | null;
  /** Status recorded as lost or stolen. */
  missing: boolean;
  /** Purchase date or cost not recorded at all (register gaps finance cares about). */
  purchaseUnrecorded: boolean;
}): AttentionItem[] {
  const items: AttentionItem[] = [];
  if (input.missing) items.push({ key: "missing", tone: "danger", label: "Recorded as lost or stolen" });
  if (input.loanOverdue && input.loanDue) {
    items.push({ key: "loan", tone: "danger", label: `Loan overdue since ${input.loanDue.slice(0, 10)}`, section: "custody" });
  }
  if (input.verification === "DISCREPANCY") {
    items.push({ key: "verification", tone: "danger", label: "Discrepancy at the last verification", section: "verification" });
  } else if (input.verification === "VERIFICATION_OVERDUE") {
    items.push({ key: "verification", tone: "warning", label: "Verification overdue", section: "verification" });
  } else if (input.verification === "AWAITING_VERIFICATION") {
    items.push({ key: "verification", tone: "info", label: "Awaiting verification in an open count", section: "verification" });
  }
  if (input.warranty?.kind === "expiring") {
    items.push({
      key: "warranty",
      tone: "warning",
      label:
        input.warranty.daysUntilEnd === 0
          ? "Warranty ends today"
          : `Warranty ends in ${input.warranty.daysUntilEnd} day${input.warranty.daysUntilEnd === 1 ? "" : "s"}`,
    });
  }
  if (input.openCustodyPrecision === "UNKNOWN") {
    items.push({ key: "custody-start", tone: "info", label: "Original issue date unknown", section: "custody" });
  } else if (input.openCustodyPrecision && input.openCustodyPrecision !== "EXACT") {
    items.push({ key: "custody-start", tone: "info", label: "Original issue date is approximate", section: "custody" });
  }
  for (const gap of input.recordGaps) {
    items.push({ key: `gap-${gap.key}`, tone: "warning", label: `${gap.label} not recorded` });
  }
  if (input.purchaseUnrecorded) {
    items.push({ key: "purchase", tone: "info", label: "Purchase date and cost not recorded", section: "financials" });
  }
  return items;
}

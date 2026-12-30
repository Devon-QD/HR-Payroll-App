import { formatDisplayDate, formatDisplayDateTime } from "@/src/lib/format";
import type { RequisitionView } from "@/src/modules/registry/components/requisition-panel";
import type { RequisitionDetail } from "@/src/modules/registry/services/registry-requisitions";

export function toRequisitionView(detail: RequisitionDetail): RequisitionView {
  return {
    recordId: detail.recordId,
    mode: detail.mode,
    status: detail.status,
    currency: detail.currency,
    total: detail.total,
    requesterName: detail.requesterName,
    neededBy: detail.neededBy ? formatDisplayDate(detail.neededBy) : null,
    supplier: detail.supplier,
    budgetCode: detail.budgetCode,
    lines: detail.lines,
    // The approval steps of a policy are shown by their own section; only earlier rounds are listed here.
    steps: detail.steps.filter((step) => !detail.route || step.round !== detail.round).map((step) => ({
      id: step.id,
      round: step.round,
      sequence: step.sequence,
      label: step.label,
      who: step.who,
      status: step.status,
      note: step.note,
      decidedBy: step.decidedBy,
      decided: step.decidedAt ? formatDisplayDateTime(step.decidedAt) : null,
      comment: step.comment,
    })),
    round: detail.round,
    canDecide: detail.canDecide,
    canChange: detail.canChange,
  };
}

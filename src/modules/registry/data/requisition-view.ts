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
    steps: detail.steps.map((step) => ({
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

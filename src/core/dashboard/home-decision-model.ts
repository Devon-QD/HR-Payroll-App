/** Needs you item ids that Home's side panel can decide: "leave-<requestId>". */
export function homeDecisionLeaveId(itemId: string): string | null {
  const match = /^leave-([A-Za-z0-9_-]+)$/.exec(itemId);
  return match ? match[1] : null;
}

/**
 * A probation ending: "probation-<contractId>". Leavers after probation
 * ("probation-leaver-…") are not decisions.
 */
export function homeDecisionProbationId(itemId: string): string | null {
  const match = /^probation-(?!leaver-)([A-Za-z0-9_-]+)$/.exec(itemId);
  return match ? match[1] : null;
}

/** One employee's personal details change: "change-<requestId>". */
export function homeDecisionChangeId(itemId: string): string | null {
  const match = /^change-(?!requests-)([A-Za-z0-9_-]+)$/.exec(itemId);
  return match ? match[1] : null;
}

/**
 * A joining or leaving task of yours: "lifecycle-<taskId>". The count of
 * tasks with no one assigned ("lifecycle-unassigned") is a list, not a task.
 */
export function homeDecisionTaskId(itemId: string): string | null {
  const match = /^lifecycle-(?!unassigned$)([A-Za-z0-9_-]+)$/.exec(itemId);
  return match ? match[1] : null;
}

/** A current contract ending: "contract-<contractId>". */
export function homeDecisionContractId(itemId: string): string | null {
  const match = /^contract-([A-Za-z0-9_-]+)$/.exec(itemId);
  return match ? match[1] : null;
}

/** One stock request to approve or decline: "stockreq-<requestId>" ("stock-…" is a reorder reminder). */
export function homeDecisionStockRequestId(itemId: string): string | null {
  const match = /^stockreq-([A-Za-z0-9_-]+)$/.exec(itemId);
  return match ? match[1] : null;
}

/**
 * Whether to offer the side panel for this item (the panel still checks).
 * Probation only when the item already leads to the decision page, which is
 * how Needs you says this person may decide it.
 */
export function canDecideOnHome(item: { id: string; href: string }): boolean {
  if (homeDecisionLeaveId(item.id) !== null) return true;
  if (homeDecisionChangeId(item.id) !== null || homeDecisionTaskId(item.id) !== null) return true;
  if (homeDecisionContractId(item.id) !== null || homeDecisionStockRequestId(item.id) !== null) return true;
  return homeDecisionProbationId(item.id) !== null && /\/probation$/.test(item.href);
}

/** An approved stock request to give out: "stockissue-<requestId>". On the stock request list only. */
export function homeDecisionStockIssueId(itemId: string): string | null {
  const match = /^stockissue-([A-Za-z0-9_-]+)$/.exec(itemId);
  return match ? match[1] : null;
}

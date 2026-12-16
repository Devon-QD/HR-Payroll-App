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

/**
 * Whether to offer the side panel for this item (the panel still checks).
 * Probation only when the item already leads to the decision page, which is
 * how Needs you says this person may decide it.
 */
export function canDecideOnHome(item: { id: string; href: string }): boolean {
  if (homeDecisionLeaveId(item.id) !== null) return true;
  return homeDecisionProbationId(item.id) !== null && /\/probation$/.test(item.href);
}

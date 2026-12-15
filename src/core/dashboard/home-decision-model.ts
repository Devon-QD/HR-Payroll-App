/** Needs you item ids that Home's side panel can decide: "leave-<requestId>". */
export function homeDecisionLeaveId(itemId: string): string | null {
  const match = /^leave-([A-Za-z0-9_-]+)$/.exec(itemId);
  return match ? match[1] : null;
}

/** Whether to offer the side panel for this item (the panel still checks). */
export function canDecideOnHome(itemId: string): boolean {
  return homeDecisionLeaveId(itemId) !== null;
}

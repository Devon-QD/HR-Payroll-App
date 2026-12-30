/** Who may change a policy: whoever publishes workflows, and for spending those who already looked after its route. */
const ALSO: Record<string, readonly string[]> = { "expense.claim": ["payroll.manage", "people.manage"], "registry.requisition": ["registry.manage"] };
export const policyEditors = (kind: string): string[] => ["governance.workflow.publish", ...(ALSO[kind] ?? [])];

/** The addresses the earlier route editor used, so old links and bookmarks still arrive. */
const EARLIER: Record<string, string> = { "leave-sick": "leave.sick", "leave-vacation": "leave.vacation", "leave-personal": "leave.personal", "leave-other": "leave.other", "expense-claim": "expense.claim", "registry-requisition": "registry.requisition" };
export const kindFromAddress = (address: string): string => EARLIER[address] ?? decodeURIComponent(address);
export const earlierAddress = (kind: string): string | null => Object.keys(EARLIER).find((k) => EARLIER[k] === kind) ?? null;

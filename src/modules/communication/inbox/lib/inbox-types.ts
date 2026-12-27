/**
 * Unified inbox model (client-safe). Items are computed from their sources
 * on each request — leave steps (legacy rows, mirrored by the workflow
 * engine in shadow; engine-routed in authoritative mode), pay runs, ACH
 * batches, contract / probation reminders and announcements. Only the
 * per-user read / done state is stored (`core.inbox_item_states`).
 */

export type InboxTab = "todo" | "waiting" | "done";

export const INBOX_TABS: { id: InboxTab; label: string }[] = [
  { id: "todo", label: "To do" },
  { id: "waiting", label: "Waiting on others" },
  { id: "done", label: "Done" },
];

export type InboxItemType =
  | "leave"
  | "payrun"
  | "ach"
  | "contract"
  | "probation"
  | "document"
  | "announcement"
  | "desk"
  | "expense"
  | "signature"
  | "appraisal"
  | "requisition"
  | "lifecycle"
  | "salary"
  | "jobchange"
  | "structure"
  | "workflow"
  | "duty"
  | "change"
  | "stock"
  | "finalpay";

export const INBOX_TYPE_LABEL: Record<InboxItemType, string> = {
  leave: "Leave",
  payrun: "Pay runs",
  ach: "Payment batches",
  contract: "Contracts",
  probation: "Probation",
  document: "Documents running out",
  announcement: "Announcements",
  desk: "Help desk",
  expense: "Expense claims",
  signature: "Policies and signatures",
  appraisal: "Appraisals",
  requisition: "Requisitions",
  lifecycle: "Joining & leaving",
  salary: "Salaries and back pay",
  jobchange: "Job changes",
  structure: "Reporting changes",
  workflow: "Workflows to check",
  duty: "Duty form",
  change: "Details changes",
  stock: "Stock requests",
  finalpay: "Final pay",
};

export type InboxUrgency = "high" | "medium" | "low";

export type InboxItem = {
  /** Stable per source + step, e.g. `leave:<requestId>:2`. */
  key: string;
  type: InboxItemType;
  tab: InboxTab;
  title: string;
  /** One line for the list when the item is about one person: "Morgan Chen's leave". */
  heading?: string;
  personName?: string;
  subtitle: string;
  /** When it arrived / was last decided (ISO). */
  at: string;
  href: string;
  urgency: InboxUrgency;
  /** Short status chip, e.g. "Overdue", "Due in 3 days", "With HR". */
  badge: { label: string; tone: "warning" | "info" | "success" | "destructive" | "secondary" } | null;
  unread: boolean;
  /** Reminders can be ticked off by hand; approvals only by acting. */
  canMarkDone: boolean;
  /** Source ids the detail pane needs. */
  ref: Record<string, string>;
};

export type InboxCounts = Record<InboxTab, number> & { unread: number };

export function parseInboxTab(value: string | undefined): InboxTab {
  return value === "waiting" || value === "done" ? value : "todo";
}

export function parseInboxType(value: string | undefined): InboxItemType | null {
  return value && Object.hasOwn(INBOX_TYPE_LABEL, value) ? (value as InboxItemType) : null;
}

const URGENCY_RANK: Record<InboxUrgency, number> = { high: 0, medium: 1, low: 2 };

/** To do: most urgent first, then oldest first. Others: newest first. */
export function sortInboxItems(items: InboxItem[], tab: InboxTab): InboxItem[] {
  return [...items].sort((a, b) => {
    if (tab === "todo") {
      const rank = URGENCY_RANK[a.urgency] - URGENCY_RANK[b.urgency];
      if (rank !== 0) return rank;
      return a.at.localeCompare(b.at);
    }
    return b.at.localeCompare(a.at);
  });
}

/**
 * The id the shared decision panel knows this item by, when it is a decision
 * that can be made without leaving To do. Whether this person may still make
 * it is checked when it is loaded; if not, To do shows the item's own details.
 */
export function todoDecisionId(item: Pick<InboxItem, "key" | "type" | "tab" | "href" | "ref">): string | null {
  if (item.tab !== "todo") return null;
  if (item.type === "leave" && item.ref.leaveRequestId) return `leave-${item.ref.leaveRequestId}`;
  // Only when the reminder already leads to the decision page: that is how it says this person may decide.
  if (item.key.startsWith("probation:") && /\/probation$/.test(item.href)) return `probation-${item.ref.contractId}`;
  if (item.type === "change") return `change-${item.ref.changeRequestId}`;
  if (item.type === "stock") return `stockreq-${item.ref.stockRequestId}`;
  return null;
}

/** To do, in the two groups people work through: what is late or close, then the rest. */
export function groupTodo(items: InboxItem[]): { label: string; items: InboxItem[] }[] {
  const first = items.filter((i) => i.urgency === "high");
  const rest = items.filter((i) => i.urgency !== "high");
  return [
    { label: "Overdue or due soon", items: first },
    { label: "Waiting", items: rest },
  ].filter((group) => group.items.length > 0);
}

/** Why an item is with the viewer: lower = more specific. */
const REASON_RANK: Record<string, number> = { assigned: 0, delegated: 1, pool: 2 };
const TAB_RANK: Record<InboxTab, number> = { todo: 0, waiting: 1, done: 2 };

/**
 * One row per item key. If two sources (or two routes into the same
 * source, e.g. assigned to you AND in your HR pool) produce the same key,
 * keep the most specific: To do over the other tabs, then "assigned to
 * you" over "delegated" over "HR pool". First-seen order is kept.
 */
export function dedupeInboxItems(items: InboxItem[]): InboxItem[] {
  const rank = (i: InboxItem) => TAB_RANK[i.tab] * 10 + (REASON_RANK[i.ref.reason ?? ""] ?? 3);
  const best = new Map<string, InboxItem>();
  for (const item of items) {
    const current = best.get(item.key);
    if (!current || rank(item) < rank(current)) best.set(item.key, item);
  }
  const seen = new Set<string>();
  return items.flatMap((item) => {
    if (seen.has(item.key)) return [];
    seen.add(item.key);
    return [best.get(item.key)!];
  });
}

export function countInbox(items: InboxItem[]): InboxCounts {
  return {
    todo: items.filter((i) => i.tab === "todo").length,
    waiting: items.filter((i) => i.tab === "waiting").length,
    done: items.filter((i) => i.tab === "done").length,
    unread: items.filter((i) => i.tab === "todo" && i.unread).length,
  };
}

/**
 * Reminders a user ticked off move to Done; everything else keeps the tab
 * its source decides. Read state only matters for To do.
 */
export function applyInboxState(
  items: InboxItem[],
  states: Map<string, { readAt: Date | null; doneAt: Date | null }>,
): InboxItem[] {
  return items.map((item) => {
    const state = states.get(item.key);
    const done = item.canMarkDone && item.tab === "todo" && state?.doneAt != null;
    return {
      ...item,
      tab: done ? "done" : item.tab,
      at: done && state?.doneAt ? state.doneAt.toISOString() : item.at,
      // Help-desk tickets carry their own read state (new replies make them unread again).
      unread: item.tab === "todo" && !done && (item.type === "desk" ? item.unread : !state?.readAt),
    };
  });
}

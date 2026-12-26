/**
 * The cards a person can show or hide on their own Home. Hiding is only
 * about looks: what someone may see is decided by their permissions, before
 * any of this. Pure and client-safe.
 */

export const HOME_CARDS = {
  "number-people": { label: "Active people", about: "How many staff you have", group: "numbers" },
  "number-payroll": { label: "Latest pay run", about: "The newest pay run and its status", group: "numbers" },
  "number-leave": { label: "Leave awaiting you", about: "Requests waiting for your approval", group: "numbers" },
  "number-on-leave": { label: "On leave today", about: "How many people are out", group: "numbers" },
  "number-probation": { label: "Probation ending", about: "Overdue, or ending within the probation warning window", group: "numbers" },
  "number-contracts": { label: "Contracts ending", about: "Ending in the next 90 days", group: "numbers" },
  "get-set-up": { label: "Get set up", about: "What is left before your first pay run", group: "cards" },
  "needs-you-focus": { label: "Needs you", about: "One decision at a time. They all stay in Notifications.", group: "cards" },
  "needs-you-queue": { label: "Up next", about: "The short list of what else is waiting", group: "cards" },
  "coming-up": { label: "Coming up", about: "Dates in the next 30 days", group: "cards" },
  approvals: { label: "Approvals & authority", about: "Decisions waiting for you, and approvals with no cover", group: "cards" },
  team: { label: "Team availability", about: "How many people below you are in, and who is away today", group: "cards" },
  "quick-actions": { label: "Quick actions", about: "Shortcuts to common tasks", group: "cards" },
  "for-you": { label: "For you", about: "Your own leave, payslip and policies", group: "cards" },
  announcements: { label: "Announcements", about: "News from your organisation", group: "cards" },
  help: { label: "Need help?", about: "Contact HR, Accounts or Assets", group: "cards" },
} as const satisfies Record<string, { label: string; about: string; group: "numbers" | "cards" }>;

export type HomeCardId = keyof typeof HOME_CARDS;

export function isHomeCardId(value: unknown): value is HomeCardId {
  return typeof value === "string" && Object.hasOwn(HOME_CARDS, value);
}

/** v0.100.0 had one switch for both parts of Needs you. */
const BOTH_PARTS = "needs-you";

/** Known cards only, once each. */
export function cleanHiddenCards(values: readonly unknown[]): HomeCardId[] {
  const current = values.flatMap((value) =>
    value === BOTH_PARTS ? ["needs-you-focus", "needs-you-queue"] : [value],
  );
  return [...new Set(current.filter(isHomeCardId))];
}

export type HomeCardChange = { card: HomeCardId; shown: boolean } | "show-all";

export function applyHomeCardChange(
  hidden: readonly HomeCardId[],
  change: HomeCardChange,
): HomeCardId[] {
  if (change === "show-all") return [];
  const others = hidden.filter((id) => id !== change.card);
  return change.shown ? others : [...others, change.card];
}

/** A place on the page. The two parts of Needs you share one. */
export type HomeSlotId =
  | "needs-you"
  | Exclude<HomeCardId, `number-${string}` | "get-set-up" | "needs-you-focus" | "needs-you-queue">;

/**
 * Where the visible cards go, so no row is left with a gap: Needs you and
 * Coming up share the top row; Coming up joins the lower row when Needs you
 * is hidden, rather than stretching across the page alone. The two manager
 * cards have a row to themselves, and one alone fills it.
 */
export function arrangeHomeCards(visible: readonly HomeSlotId[], nothingWaiting = false): {
  lead: HomeSlotId[];
  team: HomeSlotId[];
  more: HomeSlotId[];
} {
  const has = (id: HomeSlotId) => visible.includes(id);
  const lead: HomeSlotId[] = has("needs-you")
    ? (nothingWaiting ? (["needs-you"] as const) : (["needs-you", "coming-up"] as const)).filter(has)
    : [];
  const team = (["approvals", "team"] as const).filter(has);
  // All clear: the slim message has the top row, and Coming up sits beside the rest.
  const order = nothingWaiting && has("needs-you")
    ? (["for-you", "announcements", "help", "coming-up"] as const)
    : (["coming-up", "for-you", "announcements", "help"] as const);
  const more = order.filter((id) => has(id) && !lead.includes(id));
  return { lead, team, more };
}

/**
 * The order of Home. With work waiting, the decisions come first and the
 * numbers after; with nothing waiting (or Needs you hidden), the numbers do.
 */
export function homeLayout({ needsYouShown, waiting }: { needsYouShown: boolean; waiting: number }): "work-first" | "clear" | "numbers-first" {
  if (!needsYouShown) return "numbers-first";
  return waiting > 0 ? "work-first" : "clear";
}

/** Cards that say nothing today fold into the All clear line, and come back when they have news. */
export type ClearItem = { id: string; label: string; href: string | null };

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
  "number-probation": { label: "Probation ending", about: "Ending in the next 30 days", group: "numbers" },
  "number-contracts": { label: "Contracts ending", about: "Ending in the next 90 days", group: "numbers" },
  "needs-you": { label: "Needs you", about: "Decisions waiting for you. They stay in Notifications if you hide this.", group: "cards" },
  "coming-up": { label: "Coming up", about: "Dates in the next 30 days", group: "cards" },
  "quick-actions": { label: "Quick actions", about: "Shortcuts to common tasks", group: "cards" },
  "for-you": { label: "For you", about: "Your own leave, payslip and policies", group: "cards" },
  announcements: { label: "Announcements", about: "News from your organisation", group: "cards" },
  help: { label: "Need help?", about: "Contact HR, Accounts or Assets", group: "cards" },
} as const satisfies Record<string, { label: string; about: string; group: "numbers" | "cards" }>;

export type HomeCardId = keyof typeof HOME_CARDS;

export function isHomeCardId(value: unknown): value is HomeCardId {
  return typeof value === "string" && Object.hasOwn(HOME_CARDS, value);
}

/** Known cards only, once each. */
export function cleanHiddenCards(values: readonly unknown[]): HomeCardId[] {
  return [...new Set(values.filter(isHomeCardId))];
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

/**
 * Where the visible cards go, so no row is left with a gap: Needs you and
 * Coming up share the top row; Coming up joins the lower row when Needs you
 * is hidden, rather than stretching across the page alone.
 */
export function arrangeHomeCards(visible: readonly HomeCardId[]): {
  lead: HomeCardId[];
  more: HomeCardId[];
} {
  const has = (id: HomeCardId) => visible.includes(id);
  const lead: HomeCardId[] = has("needs-you")
    ? (["needs-you", "coming-up"] as const).filter(has)
    : [];
  const more = (["coming-up", "for-you", "announcements", "help"] as const).filter(
    (id) => has(id) && !lead.includes(id),
  );
  return { lead, more };
}

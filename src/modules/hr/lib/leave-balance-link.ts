/**
 * Leave Policy Studio, step 4: how a leave type draws on another leave's days.
 * One rule for the server and the request form. Client-safe: pure.
 * Personal leave from vacation keeps its own rule (Leave rules), and sick
 * leave past its balance follows the sick leave policies.
 */
export const LEAVE_BALANCE_LINKS = ["ALSO_FROM", "SHARED", "WHEN_USED_UP"] as const;
export type LeaveBalanceLink = (typeof LEAVE_BALANCE_LINKS)[number];

export const LEAVE_BALANCE_LINK_LABELS: Record<LeaveBalanceLink, string> = {
  ALSO_FROM: "It has its own days, and each day also comes off the other leave",
  SHARED: "It has no days of its own: it uses the other leave's days",
  WHEN_USED_UP: "It uses its own days first, then the other leave's days",
};

export function isLeaveBalanceLink(value: unknown): value is LeaveBalanceLink {
  return (LEAVE_BALANCE_LINKS as readonly unknown[]).includes(value);
}

export type LinkedLeavePlan = {
  /** From this leave's own balance. */
  own: number;
  /** From the other leave. */
  linked: number;
  /** Why the days don't fit; null when they do. */
  shortfall: "OWN" | "LINKED" | null;
};

const round = (value: number) => Math.round(value * 100) / 100;

/** Where the days come from, given what is left of each. */
export function planLinkedLeave(input: { link: LeaveBalanceLink; days: number; ownAvailable: number; ownMayGoBelowZero?: boolean; linkedAvailable: number }): LinkedLeavePlan {
  const days = round(input.days);
  const own = input.link === "SHARED" ? 0 : input.link === "ALSO_FROM" ? days : Math.min(days, Math.max(0, round(input.ownAvailable)));
  const linked = input.link === "ALSO_FROM" ? days : round(days - own);
  return {
    own,
    linked,
    shortfall: input.link === "ALSO_FROM" && !input.ownMayGoBelowZero && own > input.ownAvailable ? "OWN" : linked > 0 && linked > input.linkedAvailable ? "LINKED" : null,
  };
}

const dayWords = (value: number) => `${value} ${value === 1 ? "day" : "days"}`;

/** The refusal shown when the days don't fit; null when they do. */
export function linkedLeaveRefusal(link: LeaveBalanceLink, plan: LinkedLeavePlan, names: { own: string; linked: string }, left: { own: number; linked: number }): string | null {
  if (plan.shortfall === "OWN") return `The requested leave exceeds the available balance of ${left.own} days.`;
  if (plan.shortfall !== "LINKED") return null;
  return link === "WHEN_USED_UP" && plan.own > 0
    ? `${names.own} has ${dayWords(plan.own)} left, so ${dayWords(plan.linked)} would come from ${names.linked}, which has ${dayWords(left.linked)} left.`
    : `${names.own} takes days from ${names.linked}, which has ${dayWords(left.linked)} left.`;
}

export type LinkableType = { id: string; name: string; category: string; unit: string; requiresBalance: boolean; isActive: boolean; balanceLink: LeaveBalanceLink | null };

/** Why this leave type can't be linked like this; null when it can. */
export function checkLeaveBalanceLink(type: { id: string | null; category: string; unit: string; requiresBalance: boolean }, link: LeaveBalanceLink, to: LinkableType | null, linkedFrom: readonly string[]): string | null {
  if (type.category === "PERSONAL") return "Personal leave follows Leave rules, where you choose whether it comes out of vacation leave.";
  if (link === "WHEN_USED_UP" && type.category === "SICK") return "Sick leave past its days follows the sick leave policies.";
  if (!to) return "Choose the leave its days come from.";
  if (to.id === type.id) return "Choose another leave type, not this one.";
  if (!to.isActive || !to.requiresBalance) return `${to.name} has no balance of days to take from.`;
  if (to.unit !== type.unit) return `${to.name} is counted in a different unit.`;
  if (to.balanceLink || to.category === "PERSONAL") return `${to.name} can take days from another leave itself. Choose that leave instead.`;
  if (linkedFrom.length > 0) return `${linkedFrom.join(", ")} already takes days from this leave, so it can't take days from another.`;
  if (link === "SHARED" && type.requiresBalance) return "Untick \"Uses a balance of days\": this leave uses the other leave's days.";
  if (link !== "SHARED" && !type.requiresBalance) return "Tick \"Uses a balance of days\", or choose that it uses the other leave's days.";
  return null;
}

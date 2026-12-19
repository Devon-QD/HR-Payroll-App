/** Pure parts of the Resources overview (see data/get-resource-overview.ts). */

export type AttentionKind = "stock" | "asset" | "leaver" | "maintenance";
export type AttentionTone = "danger" | "warning" | "info";
export type AttentionRow = {
  key: string;
  kind: AttentionKind;
  title: string;
  detail: string;
  badge: string;
  tone: AttentionTone;
  href: string;
};

const DAY = 86_400_000;

export function utcDay(date: Date): number {
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
}

/** "Warranty ended 3 days ago", "Loan 5 days overdue": the reason an asset is on the list. */
export function assetAttentionReason(
  input: { warrantyEndsOn: Date | null; overdueSince: Date | null },
  now = new Date(),
): { detail: string; badge: string; tone: AttentionTone } {
  const today = utcDay(now);
  if (input.overdueSince) {
    const days = Math.max(1, Math.round((today - utcDay(input.overdueSince)) / DAY));
    return { detail: `Loan ${days} day${days === 1 ? "" : "s"} overdue`, badge: "Overdue return", tone: "danger" };
  }
  if (input.warrantyEndsOn) {
    const days = Math.round((utcDay(input.warrantyEndsOn) - today) / DAY);
    if (days < 0) return { detail: "Warranty expired", badge: "Warranty", tone: "warning" };
    if (days === 0) return { detail: "Warranty ends today", badge: "Warranty", tone: "warning" };
    return { detail: `Warranty ends in ${days} day${days === 1 ? "" : "s"}`, badge: "Warranty", tone: "info" };
  }
  return { detail: "Needs a look", badge: "Attention", tone: "info" };
}

/** Worst first, mixing both engines: danger, then warning, then info. */
export function mergeAttention(...lists: AttentionRow[][]): AttentionRow[] {
  const rank: Record<AttentionTone, number> = { danger: 0, warning: 1, info: 2 };
  return lists.flat().sort((a, b) => rank[a.tone] - rank[b.tone]);
}

/** Pure parts of the Resources overview (see data/get-resource-overview.ts). */

export type AttentionTone = "danger" | "warning" | "info";
export type AttentionRow = {
  key: string;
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

/** "2 items to reorder, 1 request to decide, 1 to give out". */
export function overviewSummary({ reorder, decide, giveOut }: { reorder: number; decide: number; giveOut: number }): string {
  const parts = [
    reorder ? `${reorder} ${reorder === 1 ? "item" : "items"} to reorder` : null,
    decide ? `${decide} ${decide === 1 ? "request" : "requests"} to decide` : null,
    giveOut ? `${giveOut} to give out` : null,
  ].filter(Boolean);
  return parts.length ? parts.join(", ") : "Nothing is waiting for you.";
}

/** "1 year", "3 months", "1 day": how long ago an ISO date was. */
export function longAgo(date: string, today: string): string {
  const days = Math.max(1, Math.round((Date.parse(today) - Date.parse(date)) / DAY));
  const [count, word] = days >= 365 ? [Math.floor(days / 365), "year"] : days >= 60 ? [Math.floor(days / 30.4), "month"] : [days, "day"];
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

export type AssetFigures = {
  total: number;
  available: number;
  inRepair: number;
  /** Not back from repair by the day they were due. */
  repairsLate?: number;
  leaving: number;
  warrantyEnded: number;
  oldestWarrantyEnd: string | null;
  warrantyEnding: number;
  overdueLoans: number;
  neverCounted: number;
  /** Assets without a detail their kind must have; absent for people who can't fill them in. */
  missingDetails?: number;
  /** Registers whose every manager is leaving; only for people who can choose another. */
  losingManagers?: number;
};

type LookRow = { id: string; count: number; tone: "blocked" | "check" | "note"; title: string; detail: string; action: string; href: string };

/** Assets that need someone, and what is fine and can be one short line. */
export function assetsToLookAt(f: AssetFigures, today: string): { rows: LookRow[]; clear: { id: string; label: string; href: string }[] } {
  const rows: LookRow[] = [];
  const clear: { id: string; label: string; href: string }[] = [];
  const see = "See them";
  if (f.overdueLoans) rows.push({ id: "loans", count: f.overdueLoans, tone: "blocked", title: f.overdueLoans === 1 ? "Loan is overdue" : "Loans are overdue", detail: "Past the day they were due back", action: see, href: "/assets?loan=overdue" });
  else clear.push({ id: "loans", label: "No overdue loans", href: "/assets" });
  if (f.repairsLate) rows.push({ id: "repairs-late", count: f.repairsLate, tone: "blocked", title: f.repairsLate === 1 ? "Repair is overdue" : "Repairs are overdue", detail: "Not back on the day they were due", action: see, href: "#out-for-repair" });
  if (f.leaving) rows.push({ id: "leavers", count: f.leaving, tone: "check", title: "Held by people who are leaving", detail: "To return before their last day", action: see, href: "/people/lifecycle" });
  else clear.push({ id: "leavers", label: "Nothing held by leavers", href: "/people/lifecycle" });
  if (f.losingManagers) rows.push({ id: "managers", count: f.losingManagers, tone: "check", title: f.losingManagers === 1 ? "Register is losing its manager" : "Registers are losing their managers", detail: "Everyone who manages it is leaving", action: "Choose", href: "/assets/access" });
  if (f.warrantyEnded) rows.push({ id: "warranty", count: f.warrantyEnded, tone: "check", title: "Warranty has ended", detail: f.oldestWarrantyEnd ? `The oldest ended ${longAgo(f.oldestWarrantyEnd, today)} ago` : "", action: see, href: "/assets?warranty=expired" });
  if (f.warrantyEnding) rows.push({ id: "ending", count: f.warrantyEnding, tone: "note", title: "Warranty ends within 90 days", detail: "Time to renew or plan a repair", action: see, href: "/assets?warranty=90" });
  if (!f.warrantyEnded && !f.warrantyEnding) clear.push({ id: "warranty", label: "Warranties are current", href: "/assets" });
  if (f.missingDetails) rows.push({ id: "details", count: f.missingDetails, tone: "note", title: "Details are missing", detail: "Such as supplier, cost or serial number", action: "Fill in", href: "/assets/setup/missing" });
  else if (f.missingDetails === 0) clear.push({ id: "details", label: "No details missing", href: "/assets/setup/missing" });
  if (f.neverCounted) rows.push({ id: "counted", count: f.neverCounted, tone: "note", title: "Never counted", detail: f.neverCounted === f.total ? "No verification has been done yet" : "Not seen in any verification", action: "Start one", href: "/assets/verifications" });
  if (f.inRepair) rows.push({ id: "repair", count: f.inRepair, tone: "note", title: "In repair", detail: "Away from the people who use them", action: see, href: "/assets?status=IN_REPAIR" });
  else clear.push({ id: "repair", label: "Nothing in repair", href: "/assets" });
  if (f.available) clear.push({ id: "available", label: `${f.available} available to give out`, href: "/assets?status=AVAILABLE" });
  else if (f.total) clear.push({ id: "available", label: "Every asset has a holder", href: "/assets" });
  return { rows, clear };
}

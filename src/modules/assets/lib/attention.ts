/**
 * Needs attention: everything in Resources waiting for someone, as one list
 * with the most urgent first. The page, the Overview and the menu's count all
 * read this, so they always agree. Pure.
 */
import type { CountKind } from "@/src/modules/assets/lib/count-due";
import { assetsToLookAt, type AssetFigures } from "@/src/modules/assets/lib/resource-overview";
import { reorderDetail, reorderHref, type ReorderRow } from "@/src/modules/inventory/lib/reorder";

/** now: stopping someone or late. soon: due before long. later: when there is time; not counted. */
export type AttentionTone = "now" | "soon" | "later";

export type AttentionItem = {
  id: string;
  kind: "request" | "supply" | "repair" | "service" | "order" | "entry" | "count" | "equipment";
  tone: AttentionTone;
  title: string;
  detail: string;
  /** Where the title leads, when it is one record. */
  href?: string;
  /** How a suggested order was worked out. */
  advice?: ReorderRow["advice"];
  /** A link, or a decision made in the side panel (its id). */
  action: { label: string; href: string } | { label: string; decide: string; name: string } | null;
};

export type AttentionFacts = {
  today: string;
  reorder: readonly ReorderRow[];
  /** The Requisition type, when orders can be raised in the app. */
  requisitionTypeId: string | null;
  requests: readonly { id: string; name: string; items: string; asked: string; step: "decide" | "give out" }[];
  repairsLate: readonly { id: string; assetId: string; title: string; detail: string; late: string }[];
  service: readonly { id: string; assetId: string; title: string; detail: string; overdue: boolean }[];
  orders: readonly { id: string; reference: string; name: string; supplier: string | null; neededBy: string | null }[];
  counts: readonly { register: string; kind: CountKind; done: number; total: number; href: string }[];
  /** Entries this person can approve. */
  entries: number;
  figures: AssetFigures | null;
  may: { repair: boolean; receive: boolean };
};

const TONES: AttentionTone[] = ["now", "soon", "later"];
const SOON_DAYS = 7;

function daysUntil(date: string, today: string): number {
  return Math.round((Date.parse(date) - Date.parse(today)) / 86_400_000);
}

const COUNT_TITLE: Record<CountKind, string> = { equipment: "equipment check is due", supplies: "supplies count is due", selfServe: "quick count is due" };
const LOOK_TONE = { blocked: "now", check: "soon", note: "later" } as const;

export function attentionList(facts: AttentionFacts): AttentionItem[] {
  const items: AttentionItem[] = [];
  for (const request of facts.requests)
    items.push({
      id: request.id,
      kind: "request",
      tone: "now",
      title: request.step === "decide" ? `${request.name} asks for stock` : `${request.name}'s stock is ready to give out`,
      detail: `${request.items} · ${request.step === "decide" ? `asked ${request.asked}` : "approved"}`,
      action: { label: request.step === "decide" ? "Decide" : "Give out", decide: request.id, name: request.name },
    });
  for (const repair of facts.repairsLate)
    items.push({
      id: `repair-${repair.id}`,
      kind: "repair",
      tone: "now",
      title: repair.title,
      detail: `Repair ${repair.late.toLowerCase()} · ${repair.detail}`,
      href: `/assets?asset=${repair.assetId}`,
      action: { label: facts.may.repair ? "Back from repair" : "See it", href: `/assets?asset=${repair.assetId}` },
    });
  for (const row of facts.reorder)
    items.push({
      id: `supply-${row.id}`,
      kind: "supply",
      tone: row.stock === "reorder" ? "soon" : "now",
      title: row.name,
      detail: reorderDetail(row),
      href: `/assets?item=${row.id}`,
      advice: row.advice,
      action: facts.requisitionTypeId ? { label: row.suggested ? `Reorder ${row.suggested}` : "Reorder", href: reorderHref(facts.requisitionTypeId, [row]) } : null,
    });
  for (const order of facts.orders) {
    const left = order.neededBy ? daysUntil(order.neededBy, facts.today) : null;
    if (left === null || left > SOON_DAYS) continue;
    items.push({
      id: `order-${order.id}`,
      kind: "order",
      tone: left < 0 ? "now" : "soon",
      title: left < 0 ? `${order.name} has not arrived` : `${order.name} is due in`,
      detail: [order.reference, order.supplier, left < 0 ? `needed ${-left} ${left === -1 ? "day" : "days"} ago` : left === 0 ? "needed today" : `needed in ${left} ${left === 1 ? "day" : "days"}`].filter(Boolean).join(" · "),
      action: { label: facts.may.receive ? "Receive" : "See it", href: `/assets/attention?view=orders&order=${order.id}` },
    });
  }
  for (const service of facts.service)
    items.push({
      id: `service-${service.id}`,
      kind: "service",
      tone: service.overdue ? "now" : "soon",
      title: service.title,
      detail: service.detail,
      href: `/assets?asset=${service.assetId}`,
      action: { label: facts.may.repair ? "Record service" : "See it", href: `/assets/${service.assetId}` },
    });
  if (facts.entries > 0)
    items.push({
      id: "entries",
      kind: "entry",
      tone: "soon",
      title: facts.entries === 1 ? "1 new entry to approve" : `${facts.entries} new entries to approve`,
      detail: "Equipment somebody else added; approving puts it in the register",
      action: { label: "Review", href: "/assets/attention?view=entries" },
    });
  for (const count of facts.counts)
    items.push({
      id: `count-${count.href}`,
      kind: "count",
      tone: "soon",
      title: `${count.register}: ${COUNT_TITLE[count.kind]}`,
      detail: count.kind === "equipment" ? `${count.done} of ${count.total} seen` : `${count.total} ${count.total === 1 ? "thing" : "things"}`,
      action: { label: count.kind === "equipment" ? "Check" : "Count", href: count.href },
    });
  if (facts.figures)
    for (const row of assetsToLookAt(facts.figures, facts.today).rows)
      items.push({ id: row.id, kind: "equipment", tone: LOOK_TONE[row.tone], title: `${row.title}: ${row.count}`, detail: row.detail, action: { label: row.action, href: row.href } });
  // Within a tone, the order above: people waiting first.
  return TONES.flatMap((tone) => items.filter((item) => item.tone === tone));
}

/** What the menu and the headings count: now and soon, not what can wait. */
export function attentionCount(items: readonly Pick<AttentionItem, "tone">[]): number {
  return items.filter((item) => item.tone !== "later").length;
}

export const ATTENTION_VIEWS = ["requests", "orders", "entries"] as const;
export type AttentionView = (typeof ATTENTION_VIEWS)[number] | "all";

/** The tab to show: the one asked for if this person has it, else their first. */
export function attentionViewFor(asked: string | undefined, has: Record<AttentionView, boolean>): AttentionView | null {
  const order: AttentionView[] = ["all", ...ATTENTION_VIEWS];
  return order.find((view) => view === asked && has[view]) ?? order.find((view) => has[view]) ?? null;
}

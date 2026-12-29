/** The one thing worth saying about a register on the Overview. Pure. */
import type { CountRow } from "@/src/modules/assets/lib/count-due";

export type CardSupply = { id: string; name: string; stock: string; onTheWay: boolean; left: string; suggested: number | null };
export type RegisterNote = { title: string; detail: string; action: string; href: string; tone: "warning" | "info" } | null;

const LOW = ["out", "critical", "reorder"];

/** What runs out comes first, then what is late to be counted. */
export function registerNote(registerId: string, supplies: readonly CardSupply[], due: readonly CountRow[]): RegisterNote {
  const low = supplies.filter((item) => LOW.includes(item.stock) && !item.onTheWay).sort((a, b) => LOW.indexOf(a.stock) - LOW.indexOf(b.stock));
  if (low.length) {
    const first = low[0]!;
    return {
      title: low.length === 1 ? first.name : `${first.name} and ${low.length - 1} more`,
      detail: first.stock === "out" ? "None left" : `${first.left} left`,
      action: "See",
      href: low.length === 1 ? `/assets/inventory?item=${first.id}` : `/assets?register=${registerId}&part=supplies`,
      tone: "warning",
    };
  }
  const late = [...due].sort((a, b) => a.dueOn.localeCompare(b.dueOn))[0];
  if (!late) return null;
  if (late.kind === "equipment") return { title: "Equipment check is due", detail: `${late.done} of ${late.total} seen`, action: "Check", href: "/assets/count", tone: "info" };
  const quick = late.kind === "selfServe";
  return {
    title: quick ? "Quick count is due" : "Supplies count is due",
    detail: `${late.total} ${late.total === 1 ? "thing" : "things"}`,
    action: "Count",
    href: quick ? `/assets/inventory/stocktakes/quick?register=${registerId}` : `/assets/inventory/stocktakes?register=${registerId}`,
    tone: "info",
  };
}

/** "Alex Reid", "Alex Reid and Jo Marsh", "Alex Reid and 2 more". */
export function managersText(names: readonly string[]): string {
  if (names.length === 0) return "Nobody chosen to manage it";
  if (names.length === 1) return `Managed by ${names[0]}`;
  return names.length === 2 ? `Managed by ${names[0]} and ${names[1]}` : `Managed by ${names[0]} and ${names.length - 1} more`;
}

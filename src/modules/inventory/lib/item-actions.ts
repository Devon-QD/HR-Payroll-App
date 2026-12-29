/** What can be done with one supply beside the list. Pure, client-safe. */

export type ItemActionKey = "issue" | "receive" | "count" | "transfer";
export type ItemActionFacts = {
  active: boolean;
  /** Batches are counted one by one, on the full count. */
  tracksBatches: boolean;
  /** Staff take it, and it is not kept for a machine: whoever counts may save it alone. */
  selfServe: boolean;
  /** How much can still be given out or moved, in all places. */
  available: number;
  /** Places that hold stock. */
  places: number;
  can: { issue: boolean; receive: boolean; transfer: boolean; stocktake: boolean; adjust: boolean };
};

/** In the order to offer them; the first is the main one. */
export function itemActions({ active, tracksBatches, selfServe, available, places, can }: ItemActionFacts): { key: ItemActionKey; label: string }[] {
  if (!active || places === 0) return [];
  const list: ({ key: ItemActionKey; label: string } | false)[] = [
    can.issue && available > 0 && { key: "issue", label: "Give out" },
    can.receive && { key: "receive", label: "Add stock" },
    !tracksBatches && (can.adjust || (can.stocktake && selfServe)) && { key: "count", label: "Count" },
    can.transfer && available > 0 && places > 1 && { key: "transfer", label: "Move" },
  ];
  return list.filter((item): item is { key: ItemActionKey; label: string } => item !== false);
}

/** "ASSET:id" from the one "Who is it for?" list, as the stock form's own fields. */
export function recipientFields(choice: string, departmentOf: string | null): Record<string, string> | null {
  const at = choice.indexOf(":");
  const [type, id] = [choice.slice(0, at), choice.slice(at + 1)];
  if (at < 1 || !id) return null;
  if (type === "DEPARTMENT") return { recipientType: type, departmentId: id };
  if (type !== "EMPLOYEE" && type !== "ASSET") return null;
  return { recipientType: type, recipientId: id, ...(departmentOf ? { departmentId: departmentOf } : {}) };
}

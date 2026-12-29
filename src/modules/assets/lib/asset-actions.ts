/** What can be done with an asset now: one rule for every page that offers it. Pure, client-safe. */

export type AssetActionKey = "give" | "back" | "move" | "repair-send" | "repair-back" | "service" | "odometer";
export type AssetAction = { key: AssetActionKey; label: string };
export type AssetActionFacts = {
  status: string;
  /** A person or an office has it. */
  held: boolean;
  /** Paired under another item: it changes hands with that one. */
  paired: boolean;
  /** A repairer has it, on record. */
  atRepairer: boolean;
  /** Kept by its odometer. */
  driven?: boolean;
  can: { give: boolean; move: boolean; repair: boolean };
};

const ENDED = ["RETIRED", "LOST", "STOLEN"];

/** In the order to offer them; the first is the main one. */
export function assetActions({ status, held, paired, atRepairer, driven = false, can }: AssetActionFacts): AssetAction[] {
  if (ENDED.includes(status)) return [];
  const away = status === "IN_REPAIR";
  const custody = can.give && !paired;
  const list: (AssetAction | false)[] = [
    away && can.repair && { key: "repair-back", label: "Back from repair" },
    custody && held && { key: "back", label: "Take back" },
    // Nobody can be given what a repairer has.
    custody && !atRepairer && { key: "give", label: held ? "Give to someone else" : "Give out" },
    can.move && !paired && !atRepairer && { key: "move", label: "Move" },
    can.repair && !away && { key: "repair-send", label: "Send for repair" },
    driven && can.repair && !away && { key: "service", label: "Record service" },
    driven && can.repair && !away && { key: "odometer", label: "Odometer" },
  ];
  return list.filter((item): item is AssetAction => item !== false);
}

import { dueState, type DueState } from "@/src/modules/assets/lib/maintenance";

/** How a repair ended. CLOSED: the asset was taken out of In repair another way. */
export const REPAIR_RESULTS = ["FIXED", "NOT_FIXED"] as const;
export type RepairResult = (typeof REPAIR_RESULTS)[number];
export const REPAIR_RESULT_LABELS: Record<RepairResult | "CLOSED", string> = { FIXED: "Fixed", NOT_FIXED: "Not fixed", CLOSED: "Ended" };
export const isRepairResult = (v: unknown): v is RepairResult => (REPAIR_RESULTS as readonly unknown[]).includes(v);

/**
 * Where it stands once it is back. Someone who has it keeps it; otherwise a
 * fixed one is ready to give out, and one that is not fixed waits to be checked.
 */
export function statusAfterRepair(held: boolean, result: RepairResult): "ASSIGNED" | "AVAILABLE" | "AWAITING_CHECK" {
  if (held) return "ASSIGNED";
  return result === "FIXED" ? "AVAILABLE" : "AWAITING_CHECK";
}

/** "At Massy Technologies since 3 Dec 2026", or without a repairer "Away since …". */
export function awayText(supplier: string | null, sentOn: string): string {
  return `${supplier ? `At ${supplier}` : "Away for repair"} since ${sentOn}`;
}

export function repairDue(dueBackOn: string | null, today: string): DueState | null {
  return dueBackOn ? dueState(dueBackOn, today) : null;
}

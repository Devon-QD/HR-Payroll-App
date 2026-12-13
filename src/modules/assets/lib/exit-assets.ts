/** A leaver's equipment list, worked out from the Asset Register. Pure, client-safe. */

export type ExitItemState = "OPEN" | "CHECKING" | "MISSING" | "CLEARED" | "EXCEPTION";

export const EXCEPTION_KINDS = ["KEEPS", "MISSING", "DAMAGED", "DISPUTED", "OTHER"] as const;
export type ExceptionKind = (typeof EXCEPTION_KINDS)[number];
export const EXCEPTION_LABEL: Record<ExceptionKind, string> = {
  KEEPS: "They may keep it",
  MISSING: "It is missing",
  DAMAGED: "It is damaged",
  DISPUTED: "They say they don't have it",
  OTHER: "Another reason",
};
export const isExceptionKind = (value: unknown): value is ExceptionKind => (EXCEPTION_KINDS as readonly unknown[]).includes(value);

/** Still has to be settled before they can be cleared. */
export const isOutstanding = (state: string) => state === "OPEN" || state === "CHECKING" || state === "MISSING";

/** Furniture and office equipment is checked where it stands, not carried back. */
export const staysInOffice = (category: string) => category === "FURNITURE" || category === "OFFICE_EQUIPMENT";

/** The asset as the register has it now. Null when it is no longer there. */
export type RegisterView = { held: boolean; status: string; holder: string | null; place: string | null } | null;

function outcomeOf(asset: RegisterView): string {
  if (!asset) return "No longer on the register";
  if (asset.holder) return `Given to ${asset.holder}`;
  if (asset.status === "IN_REPAIR") return "Returned, in repair";
  if (asset.status === "RETIRED") return "Returned and retired";
  if (asset.status === "ASSIGNED") return asset.place ? `Kept at ${asset.place}` : "Kept in the office";
  return "Returned";
}

/**
 * Where one item stands. The register decides, never the fact that somebody
 * has left. Lost or stolen is not returned: it needs an exception. Given back
 * to them after it was settled, it is open again.
 */
export function nextExitState(current: ExitItemState | null, asset: RegisterView): { state: ExitItemState; outcome: string | null; reopened: boolean } {
  if (asset?.held) {
    if (current === "EXCEPTION") return { state: "EXCEPTION", outcome: null, reopened: false };
    return { state: "OPEN", outcome: null, reopened: current === "CLEARED" };
  }
  if (asset && !asset.holder && (asset.status === "LOST" || asset.status === "STOLEN")) {
    // Lost after it came back is not the leaver's to answer for.
    if (current === "CLEARED" || current === "EXCEPTION") return { state: current, outcome: null, reopened: false };
    return { state: "MISSING", outcome: asset.status === "LOST" ? "Marked lost" : "Marked stolen", reopened: false };
  }
  if (asset?.status === "AWAITING_CHECK" && !asset.holder) {
    if (current === "EXCEPTION") return { state: "EXCEPTION", outcome: null, reopened: false };
    if (current !== "CLEARED") return { state: "CHECKING", outcome: "Returned, waiting to be checked", reopened: false };
  }
  return { state: "CLEARED", outcome: outcomeOf(asset), reopened: false };
}

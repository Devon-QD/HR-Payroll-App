/** When an asset was last seen, and by what. Pure, client-safe. */
export const NOT_SEEN_MONTHS = 6;

export type SeenHow = "SEEN" | "VERIFIED" | "GIVEN" | "RETURNED" | "RECEIPT" | "MOVED";

export const SEEN_HOW_LABELS: Record<SeenHow, string> = {
  SEEN: "seen",
  VERIFIED: "verified",
  GIVEN: "given out",
  RETURNED: "taken back",
  RECEIPT: "receipt confirmed",
  MOVED: "moved",
};

export type LastSeen = { at: string; how: SeenHow };

/** The same day, NOT_SEEN_MONTHS earlier. */
export function notSeenSince(now: Date): Date {
  const cutoff = new Date(now);
  const day = cutoff.getUTCDate();
  cutoff.setUTCMonth(cutoff.getUTCMonth() - NOT_SEEN_MONTHS);
  // 31 August goes back to the end of February, not into March.
  if (cutoff.getUTCDate() !== day) cutoff.setUTCDate(0);
  return cutoff;
}

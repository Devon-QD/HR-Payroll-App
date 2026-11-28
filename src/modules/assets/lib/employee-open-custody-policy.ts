export function employeeAssetsReturnHref(employeeId: string): string {
  return `/people/employees/${employeeId}/assets`;
}

/** Persisted on offboarding case notes when opening with open custody. */
export const ASSETS_RETAINED_NOTES_PREFIX = "Assets retained:";

/** Hard-block copy for offboarding RETURN_ASSETS while custody remains open. */
export function openCustodyOffboardingBlockMessage(input: {
  employeeId: string;
  openCount: number;
}): string {
  const href = employeeAssetsReturnHref(input.employeeId);
  if (input.openCount === 1) {
    return `Cannot complete return-assets while 1 asset remains assigned. Return or transfer it first: ${href}`;
  }
  return `Cannot complete return-assets while ${input.openCount} assets remain assigned. Return or transfer them first: ${href}`;
}

export function shouldBlockOffboardingReturnAssets(openCount: number): boolean {
  return openCount > 0;
}

/** Opening an offboarding case requires an exception reason when assets remain assigned. */
export function requiresOffboardingAssetException(assetCount: number): boolean {
  return assetCount > 0;
}

export function hasOffboardingAssetExceptionReason(
  reason: string | null | undefined,
): boolean {
  return typeof reason === "string" && reason.trim().length > 0;
}

/** Clear reject copy when start-offboarding is blocked by open custody. */
export function offboardingOpenWithAssetsBlockMessage(openCount: number): string {
  if (openCount === 1) {
    return "Cannot start offboarding while 1 asset remains assigned. Provide an asset exception reason, or return/transfer the asset first.";
  }
  return `Cannot start offboarding while ${openCount} assets remain assigned. Provide an asset exception reason, or return/transfer them first.`;
}

/**
 * Prepend `Assets retained: …` to case notes when an exception reason is present.
 * Skips double-prefixing if notes already start with the retained marker.
 */
export function mergeAssetExceptionIntoOffboardingNotes(input: {
  notes?: string | null;
  assetExceptionReason?: string | null;
}): string | null {
  const exception = input.assetExceptionReason?.trim() ?? "";
  const notes = input.notes?.trim() ?? "";
  if (!exception) {
    return notes || null;
  }
  const retainedLine = `${ASSETS_RETAINED_NOTES_PREFIX} ${exception}`;
  if (!notes) {
    return retainedLine;
  }
  if (notes.startsWith(ASSETS_RETAINED_NOTES_PREFIX)) {
    return notes;
  }
  return `${retainedLine}\n${notes}`;
}

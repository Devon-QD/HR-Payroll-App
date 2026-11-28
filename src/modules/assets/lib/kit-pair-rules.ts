/**
 * Pure kit pair / unpair eligibility — one-level kits only.
 * Used by pair/unpair actions and unit tests (A1-02 / A1-08).
 */

export type KitPairParent = {
  id: string;
  parentAssetId: string | null;
};

export type KitPairChild = {
  id: string;
  parentAssetId: string | null;
  /** Direct children already under this asset (must be 0 to become a child). */
  childCount: number;
};

/**
 * Returns an error message when pairing is refused, or null when allowed.
 */
export function validateKitPair(
  parent: KitPairParent,
  child: KitPairChild,
): string | null {
  if (parent.id === child.id) {
    return "An asset cannot be paired with itself.";
  }

  if (parent.parentAssetId) {
    return "The parent is already paired under another asset. Unpair it first.";
  }

  if (child.parentAssetId) {
    return "That accessory is already paired. Unpair it first.";
  }

  if (child.childCount > 0) {
    return "That asset already has paired children. Unpair them before making it a child.";
  }

  return null;
}

/**
 * Returns an error message when unpair is refused, or null when allowed.
 */
export function validateKitUnpair(child: {
  parentAssetId: string | null;
}): string | null {
  if (!child.parentAssetId) {
    return "This asset is not paired.";
  }
  return null;
}

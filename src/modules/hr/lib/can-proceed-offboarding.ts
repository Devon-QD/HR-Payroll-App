/**
 * Client/server gate for starting offboarding from the start dialog.
 * Aligns with server `requiresOffboardingAssetException` + reasonCode.
 */
export function canProceedOffboarding(input: {
  assetCount: number;
  reason: string | null | undefined;
  assetExceptionReason: string | null | undefined;
}): boolean {
  const reason = input.reason?.trim() ?? "";
  if (!reason) {
    return false;
  }

  if (input.assetCount > 0) {
    const exception = input.assetExceptionReason?.trim() ?? "";
    return exception.length > 0;
  }

  return true;
}

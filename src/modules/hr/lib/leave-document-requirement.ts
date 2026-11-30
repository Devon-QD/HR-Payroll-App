/**
 * Whether supporting documentation is required for a leave request.
 *
 * `documentRequiredAfter` means "after N calculated leave days" — i.e. when
 * quantity is strictly greater than the threshold. Null threshold with
 * `requiresDocument` means always required.
 *
 * Quantity must be the same calculated leave days used for balance deduction
 * (including SICK sandwich weekends), not calendar span alone.
 */
export function isLeaveDocumentRequired({
  requiresDocument,
  documentRequiredAfter,
  requestedQuantity,
}: {
  requiresDocument: boolean;
  documentRequiredAfter: number | string | null | undefined;
  requestedQuantity: number | string;
}): boolean {
  if (!requiresDocument) {
    return false;
  }

  if (
    documentRequiredAfter == null ||
    documentRequiredAfter === "" ||
    Number.isNaN(Number(documentRequiredAfter))
  ) {
    return true;
  }

  return Number(requestedQuantity) > Number(documentRequiredAfter);
}

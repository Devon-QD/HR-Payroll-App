export type LeaveLink = { id: string; requestNumber: string | null };

export type LeaveCorrectionLinks = {
  /** The returned request this one corrects. */
  resubmissionOf: LeaveLink | null;
  /** The corrected request that replaced this one. */
  resubmittedAs: LeaveLink | null;
};

/**
 * Pairs the ids recorded on the workflow runs with the requests they name.
 * A link whose request is gone is left out rather than pointing nowhere.
 */
export function pickCorrectionLinks(input: {
  resubmissionOfId: string | null | undefined;
  resubmittedAsId: string | null | undefined;
  requests: LeaveLink[];
}): LeaveCorrectionLinks {
  const find = (id: string | null | undefined) => {
    const found = id ? input.requests.find((r) => r.id === id) : undefined;
    return found ? { id: found.id, requestNumber: found.requestNumber } : null;
  };
  return { resubmissionOf: find(input.resubmissionOfId), resubmittedAs: find(input.resubmittedAsId) };
}

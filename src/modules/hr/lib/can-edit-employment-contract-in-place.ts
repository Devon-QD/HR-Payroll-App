import {
  isLiveCurrentEmploymentContract,
  isScheduledEmploymentContract,
} from "@/src/modules/hr/lib/should-auto-expire-employment-contract";

/**
 * Current (in-force) and scheduled (future ACTIVE) contracts may be edited
 * in place for corrections. Historical / superseded terms use amend/renew.
 */
export function canEditEmploymentContractInPlace(input: {
  status: string;
  isCurrent: boolean;
  startDate: string | Date;
  asOf?: Date;
}): boolean {
  if (
    isLiveCurrentEmploymentContract({
      status: input.status,
      isCurrent: input.isCurrent,
    })
  ) {
    return true;
  }

  return isScheduledEmploymentContract({
    status: input.status,
    isCurrent: input.isCurrent,
    startDate: input.startDate,
    asOf: input.asOf,
  });
}

/**
 * Extended sick leave (step 3): sick days past the ordinary balance are not
 * paid until their pay class is decided (owner, 2026-12-20: "held, no pay
 * until decided"). Payroll treats them as unpaid leave from the first
 * extended day; what is owed is paid later as back pay once decided.
 */
export type LeaveForUnpaid<T> = {
  startDate: Date;
  endDate: Date;
  requestedQuantity: { toString(): string };
  extendedQuantity: { toString(): string } | null;
  extendedFrom: Date | null;
  leaveType: T & { name: string; isPaid: boolean };
};

/** Unpaid leave, plus the extended part of paid sick leave, as unpaid stretches. */
export function unpaidLeaveParts<T>(requests: readonly LeaveForUnpaid<T>[]) {
  return requests.flatMap((request) => {
    if (!request.leaveType.isPaid) return [request];
    if (!request.extendedFrom || !request.extendedQuantity || Number(request.extendedQuantity.toString()) <= 0) return [];
    return [
      {
        ...request,
        startDate: request.extendedFrom,
        requestedQuantity: request.extendedQuantity,
        leaveType: { ...request.leaveType, name: `${request.leaveType.name} past the balance (pay held until decided)` },
      },
    ];
  });
}

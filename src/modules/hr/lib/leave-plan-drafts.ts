/** A plan saved on Who's Out and not sent yet. */
export type LeavePlanDraft = {
  id: string;
  employeeId: string;
  forSelf: boolean;
  employeeName: string;
  leaveBalanceId: string | null;
  startDate: string;
  endDate: string;
  reason: string | null;
  savedAt: string;
};

/** How many saved plans one person keeps at a time. */
export const MAX_PLAN_DRAFTS = 20;

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/** What is wrong with a plan to save, or null. Dates only; no balance checks. */
export function checkPlanDraft(input: { employeeId: string; startDate: string; endDate: string }): string | null {
  if (!input.employeeId) return "Choose who the leave is for.";
  if (!ISO_DAY.test(input.startDate) || !ISO_DAY.test(input.endDate)) return "Pick the days first.";
  if (Number.isNaN(Date.parse(input.startDate)) || Number.isNaN(Date.parse(input.endDate))) return "Pick the days first.";
  if (input.endDate < input.startDate) return "The last day can't be before the first.";
  return null;
}

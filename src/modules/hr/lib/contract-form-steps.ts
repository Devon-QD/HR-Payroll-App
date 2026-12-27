/** The contract form, one part at a time. Pure. */
export const CONTRACT_STEPS = {
  job: "Job and dates",
  pay: "Pay and terms",
  leave: "Leave",
  check: "Check and save",
} as const;
export type ContractStep = keyof typeof CONTRACT_STEPS;

/** Changing a contract is often one box, so it has no last check: Save is always there. */
export const contractSteps = (editing: boolean): ContractStep[] => (editing ? ["job", "pay", "leave"] : ["job", "pay", "leave", "check"]);

/** The part that holds a box the server refused, when the box itself cannot be found by name. */
export function stepForField(name: string): ContractStep {
  if (/^leave|vacation|sick|personal/i.test(name)) return "leave";
  if (/^allowance|salary|pay|gratuity|currency|hours|fte|probation|notice|signed|document|collective|notes/i.test(name)) return "pay";
  return "job";
}

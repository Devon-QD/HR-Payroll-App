import type { LifecycleSubject } from "@/src/core/lifecycle/subject";
import type { RequirementFact } from "@/src/core/lifecycle/requirements";
import { isFeatureEnabled } from "@/src/modules/admin/lib/feature-control";
import {
  countEmployeeOpenCustody,
  countUnconfirmedReceipts,
} from "@/src/modules/assets/lib/employee-open-custody";

const items = (n: number) => `${n} ${n === 1 ? "item" : "items"}`;

/** Read from the Asset Register every time, so anything issued later counts. */
export function assetFacts(
  employeeId: string,
  input: { held: number; unconfirmed: number; leaving: boolean },
): RequirementFact[] {
  const href = `/people/employees/${employeeId}/assets`;
  const facts: RequirementFact[] = [];
  if (input.held > 0) {
    facts.push({
      key: "assets:receipt",
      area: "ASSETS",
      label: "Equipment received",
      state: input.unconfirmed > 0 ? "OUTSTANDING" : "MET",
      reason:
        input.unconfirmed > 0
          ? `${items(input.unconfirmed)} of ${input.held} not confirmed as received yet.`
          : `${items(input.held)} held.`,
      gates: [],
      waitingOn: "EMPLOYEE",
      href,
    });
  }
  if (input.leaving) {
    facts.push({
      key: "assets:return",
      area: "ASSETS",
      label: "Equipment returned",
      state: input.held > 0 ? "OUTSTANDING" : "MET",
      reason: input.held > 0 ? `${items(input.held)} still to come back.` : null,
      gates: ["AREA", "FINAL_CLEARANCE"],
      waitingOn: "ADMINISTRATION",
      href,
    });
  }
  return facts;
}

export async function loadAssetFacts(subject: LifecycleSubject): Promise<RequirementFact[]> {
  const enabled = await isFeatureEnabled("assets");
  // A leaver's equipment counts even when the Assets pages are switched off.
  if (!enabled && !subject.leaving) return [];
  const [held, unconfirmed] = await Promise.all([
    countEmployeeOpenCustody(subject.employeeId, subject.organizationId),
    countUnconfirmedReceipts(subject.employeeId, subject.organizationId),
  ]);
  return assetFacts(subject.employeeId, { held, unconfirmed, leaving: subject.leaving });
}

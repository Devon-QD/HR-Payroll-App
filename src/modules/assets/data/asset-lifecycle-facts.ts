import { prisma } from "@/lib/prisma";
import type { LifecycleSubject } from "@/src/core/lifecycle/subject";
import type { RequirementFact } from "@/src/core/lifecycle/requirements";
import { isFeatureEnabled } from "@/src/modules/admin/lib/feature-control";
import {
  countEmployeeOpenCustody,
  countUnconfirmedReceipts,
} from "@/src/modules/assets/lib/employee-open-custody";
import { readExitAssets } from "@/src/modules/assets/services/exit-assets";

const items = (n: number) => `${n} ${n === 1 ? "item" : "items"}`;

/** Read from the Asset Register every time, so anything issued later counts. */
export function assetFacts(
  employeeId: string,
  input: { held: number; unconfirmed: number; /** Null when they are not leaving. */ exit: { state: string }[] | null },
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
  if (input.exit) {
    const count = (state: string) => input.exit!.filter((item) => item.state === state).length;
    const open = [
      [count("OPEN"), "still to come back or be settled"],
      [count("CHECKING"), "returned but not checked yet"],
      [count("MISSING"), "missing, with nothing decided"],
    ] as const;
    const reasons = open.flatMap(([n, what]) => (n > 0 ? [`${items(n)} ${what}.`] : []));
    facts.push({
      key: "assets:return",
      area: "ASSETS",
      label: "Equipment returned",
      state: reasons.length > 0 ? "OUTSTANDING" : "MET",
      reason: reasons.join(" ") || null,
      gates: ["AREA", "FINAL_CLEARANCE"],
      waitingOn: "ADMINISTRATION",
      href: `/people/employees/${employeeId}/lifecycle#equipment`,
    });
  }
  return facts;
}

export async function loadAssetFacts(subject: LifecycleSubject): Promise<RequirementFact[]> {
  const enabled = await isFeatureEnabled("assets");
  // A leaver's equipment counts even when the Assets pages are switched off.
  if (!enabled && !subject.leaving) return [];
  const [exitCase, held, unconfirmed] = await Promise.all([
    subject.leaving
      ? prisma.employeeOffboardingCase.findFirst({
          where: { employeeId: subject.employeeId, organizationId: subject.organizationId, status: { in: ["OPEN", "CLEARED"] } },
          select: { id: true, organizationId: true, employeeId: true, openedAt: true },
        })
      : null,
    countEmployeeOpenCustody(subject.employeeId, subject.organizationId),
    countUnconfirmedReceipts(subject.employeeId, subject.organizationId),
  ]);
  return assetFacts(subject.employeeId, { held, unconfirmed, exit: exitCase && (await readExitAssets(prisma, exitCase)) });
}

import { prisma } from "@/lib/prisma";
import type { LifecycleSubject } from "@/src/core/lifecycle/subject";
import type { RequirementFact } from "@/src/core/lifecycle/requirements";
import { getPersonPolicies } from "@/src/modules/signoff/data/get-sign-off";

export function policyFacts(input: {
  canSign: boolean;
  policiesForEveryone: number;
  waiting: { title: string; signBy: string | null }[];
  /** Done by them, still to be confirmed. */
  checking?: { title: string }[];
  today: string;
}): RequirementFact[] {
  const base = { key: "policies:signatures", area: "POLICIES", label: "Policies acknowledged", href: "/sign-off" } as const;
  // Nobody is asked to sign without a login, which must not read as signed.
  if (!input.canSign) {
    if (input.policiesForEveryone === 0) return [];
    return [{ ...base, state: "OUTSTANDING", reason: "They have no active login, so they can't read or acknowledge policies.", gates: ["AREA", "FINAL_COMPLETION"], waitingOn: "HR" }];
  }
  if (input.waiting.length === 0 && input.checking?.length) {
    return [{ ...base, state: "AWAITING_CHECK", reason: `To be checked: ${input.checking.map((p) => p.title).join(", ")}.`, gates: ["AREA", "FINAL_COMPLETION"], waitingOn: "HR" }];
  }
  if (input.waiting.length === 0) {
    return [{ ...base, state: "MET", reason: null, gates: ["AREA", "FINAL_COMPLETION"], waitingOn: null }];
  }
  const overdue = input.waiting.filter((p) => p.signBy && p.signBy < input.today).length;
  return [{
    ...base,
    state: "OUTSTANDING",
    reason: `Still to do: ${input.waiting.map((p) => p.title).join(", ")}.${overdue ? ` ${overdue} overdue.` : ""}`,
    gates: ["AREA", "FINAL_COMPLETION"],
    waitingOn: "EMPLOYEE",
  }];
}

export async function loadPolicyFacts(subject: LifecycleSubject): Promise<RequirementFact[]> {
  if (subject.leaving) return [];
  const [login, audienceWide, requested, mine] = await Promise.all([
    prisma.user.count({ where: { employeeId: subject.employeeId, organizationId: subject.organizationId, isActive: true } }),
    prisma.policy.count({ where: { organizationId: subject.organizationId, status: "ACTIVE", audienceKind: "ALL", required: true, mode: { not: "INFO" } } }),
    prisma.policyRequest.count({ where: { organizationId: subject.organizationId, employeeId: subject.employeeId, withdrawnAt: null, policy: { status: "ACTIVE", mode: { not: "INFO" } }, OR: [{ campaignId: null }, { campaign: { closedAt: null } }] } }),
    getPersonPolicies(subject),
  ]);
  return policyFacts({ canSign: login > 0, policiesForEveryone: audienceWide + requested, ...mine, today: subject.today });
}

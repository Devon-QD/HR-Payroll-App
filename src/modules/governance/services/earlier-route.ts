/**
 * Where a route saved on the earlier settings pages sends a request, worked out
 * by the same resolver as every policy. When nobody on the line can act it goes
 * to the people who manage that kind of request, as it always has.
 */
import { loadOrgSnapshot } from "@/src/modules/governance/data/load-snapshot";
import { MANAGER_CODES, resolveStage } from "@/src/modules/governance/lib/authority";
import { graphFromSteps, type EarlierStep } from "@/src/modules/governance/lib/earlier-steps";
import type { OrgSnapshot } from "@/src/modules/governance/lib/model";

export type RoutedStep = {
  label: string; userId: string | null; name: string | null; positionTitle: string | null;
  /** Anyone with this permission, when it is not one person. */
  capabilityCode: string | null;
  source: "PERSON" | "POOL" | "FALLBACK"; note: string | null;
};

export const codesIn = (steps: readonly EarlierStep[]) => [...new Set([...MANAGER_CODES, ...steps.flatMap((s) => s.capabilityCode ?? [])])];

export function routeSteps(org: OrgSnapshot, input: { employeeId: string; requestType: string; steps: readonly EarlierStep[]; action?: "APPROVE" | "ACKNOWLEDGE"; /** Who takes it when nobody on the line can. */ pool: string; /** The person themselves, whether or not they are away. */ ignoreAway?: boolean; at?: Date }): RoutedStep[] {
  const request = { requestType: input.requestType, subjectEmployeeId: input.employeeId, days: null, amount: null, asOf: input.at ?? new Date(), facts: {}, ...(input.ignoreAway ? { ignoreAway: true } : {}) };
  return graphFromSteps(input.steps, input.action).stages.map((stage, i): RoutedStep => {
    const label = input.steps[i]!.label?.trim() || `Step ${i + 1}`, found = resolveStage(org, stage, request);
    const officer = found.status === "RESOLVED" ? found.officers[0]! : null;
    if (!officer) return { label, userId: null, name: null, positionTitle: null, capabilityCode: input.pool, source: "FALLBACK", note: "reason" in found ? found.reason : null };
    const note = found.trace.filter((t) => t.ok).at(-1)?.note ?? null;
    if (officer.userId) return { label, userId: officer.userId, name: officer.name, positionTitle: officer.positionTitle, capabilityCode: null, source: "PERSON", note };
    return { label, userId: null, name: null, positionTitle: null, capabilityCode: officer.capabilityCode ?? input.pool, source: found.status === "RESOLVED" && found.atTop ? "FALLBACK" : "POOL", note: found.status === "RESOLVED" && found.atTop ? found.trace[0]!.note : null };
  });
}

export async function resolveEarlierRoute(organizationId: string, input: Parameters<typeof routeSteps>[1]): Promise<RoutedStep[]> {
  return routeSteps(await loadOrgSnapshot(organizationId, { capabilityCodes: codesIn(input.steps) }), input);
}

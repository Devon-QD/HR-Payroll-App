/**
 * Where a route saved on the earlier settings pages sends a request, worked out
 * by the same resolver as every policy. When nobody on the line can act it goes
 * to the people who manage that kind of request, as it always has.
 */
import { loadOrgSnapshot } from "@/src/modules/governance/data/load-snapshot";
import { codesIn, routeSteps, type RoutedStep } from "@/src/modules/governance/lib/earlier-steps";

export async function resolveEarlierRoute(organizationId: string, input: Parameters<typeof routeSteps>[1]): Promise<RoutedStep[]> {
  return routeSteps(await loadOrgSnapshot(organizationId, { capabilityCodes: codesIn(input.steps) }), input);
}

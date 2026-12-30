/** Who has a claim now, and who may see it, when it follows an approval policy. */
import { prisma } from "@/lib/prisma";
import { managersName } from "@/src/modules/governance/lib/authority";
import { hasPart, latestRound, routeView, waitingRequests, type RouteView } from "@/src/modules/governance/services/governed-requests";
import { EXPENSE_CLAIM } from "@/src/modules/expenses/services/expense-subject";

type Viewer = { userId: string; organizationId: string; permissions: readonly string[] };
type Claim = { id: string; approverUserId: string | null; routeNote: string | null };

/** A claim sent the earlier way always names its approver or says why it has none. */
export async function onPolicy(claim: Claim): Promise<boolean> {
  return !claim.approverUserId && !claim.routeNote && (await latestRound(prisma, EXPENSE_CLAIM, claim.id)) != null;
}

export async function claimRoute(viewer: Viewer, claim: Claim, own: boolean): Promise<RouteView | null> {
  const latest = !claim.approverUserId && !claim.routeNote ? await latestRound(prisma, EXPENSE_CLAIM, claim.id) : null;
  return latest && routeView(viewer, EXPENSE_CLAIM, latest.subjectId, !own && viewer.permissions.includes("payroll.manage"));
}

export const hadPartInClaim = (viewer: Viewer, claimId: string) => hasPart(viewer, EXPENSE_CLAIM, claimId);

/** Claims on a policy: those waiting on the viewer, and who has each one that is open. */
export async function claimsOnPolicy(viewer: Viewer): Promise<{ mine: Set<string>; who: Map<string, string> }> {
  const [mine, all] = await Promise.all([waitingRequests(viewer, EXPENSE_CLAIM, "mine"), waitingRequests(viewer, EXPENSE_CLAIM, "all")]);
  const who = new Map<string, string>();
  for (const w of all) {
    const name = w.who ?? (w.capabilityCode ? (managersName(w.capabilityCode) ?? "Anyone with the permission") : "Nobody can act yet");
    who.set(w.recordId, who.has(w.recordId) ? `${who.get(w.recordId)}, ${name}` : name);
  }
  return { mine: new Set(mine.map((w) => w.recordId)), who };
}

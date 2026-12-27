import type { PolicyCheckStatus, PolicyVersionKind } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/src/modules/auth/data/get-current-user";
import { getLeaveRules } from "@/src/modules/hr/data/get-leave-rules";
import { loadCheckedVersion, versionAuthors } from "@/src/modules/hr/services/policy-checks";

export type PolicyCheckView = {
  kind: PolicyVersionKind;
  versionId: string;
  /** NONE: never sent. CHANGED: the draft changed after it was sent. */
  state: "NONE" | "CHANGED" | PolicyCheckStatus;
  requestedByName: string | null;
  requestNote: string | null;
  decidedByName: string | null;
  decisionNote: string | null;
  /** This viewer had no part in the draft, so may decide. */
  mayDecide: boolean;
};

/** Where a draft's second check stands. Null: Leave rules asks for none. */
export async function getPolicyCheck(organizationId: string, kind: PolicyVersionKind, versionId: string): Promise<PolicyCheckView | null> {
  if (!(await getLeaveRules(organizationId)).secondCheck) return null;
  const [version, last, viewer] = await Promise.all([
    loadCheckedVersion(prisma, organizationId, kind, versionId),
    prisma.policyVersionCheck.findFirst({ where: { organizationId, kind, versionId }, orderBy: { requestedAt: "desc" } }),
    getCurrentUser(),
  ]);
  if (!version) return null;
  const ids = [last?.requestedByUserId, last?.decidedByUserId].filter((id): id is string => id != null);
  const [authors, users] = await Promise.all([versionAuthors(prisma, kind, versionId, version), prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, firstName: true, lastName: true } })]);
  const name = (id: string | null | undefined) => {
    const user = users.find((row) => row.id === id);
    return user ? `${user.firstName} ${user.lastName}`.trim() : null;
  };
  const changed = last != null && last.status !== "SENT_BACK" && last.versionStamp.getTime() !== version.stamp.getTime();
  return {
    kind,
    versionId,
    state: !last ? "NONE" : changed ? "CHANGED" : last.status,
    requestedByName: name(last?.requestedByUserId),
    requestNote: last?.requestNote ?? null,
    decidedByName: name(last?.decidedByUserId),
    decisionNote: last?.decisionNote ?? null,
    mayDecide: viewer != null && last != null && last.requestedByUserId !== viewer.id && !authors.has(viewer.id),
  };
}

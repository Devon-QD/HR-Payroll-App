/**
 * A second person checks a policy draft before it can be activated, where
 * Leave rules asks for that. It is a yes or no on one draft as it stood: any
 * later change to the draft needs a new check. It never activates anything.
 */
import type { PolicyVersionKind, Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { findUsersWithPermission } from "@/src/modules/hr/data/find-users-with-permission";
import { getLeaveRules } from "@/src/modules/hr/data/get-leave-rules";

type Db = Prisma.TransactionClient | typeof prisma;

export type CheckedVersion = { label: string; href: string; stamp: Date; isDraft: boolean; createdByUserId: string | null };

/** The version behind a check, whatever kind of policy it belongs to. */
export async function loadCheckedVersion(db: Db, organizationId: string, kind: PolicyVersionKind, versionId: string): Promise<CheckedVersion | null> {
  const common = { version: true, status: true, updatedAt: true, createdByUserId: true } as const;
  const of = (row: { version: number; status: string; updatedAt: Date; createdByUserId: string | null }, name: string, href: string): CheckedVersion => ({
    label: `"${name}" version ${row.version}`,
    href,
    stamp: row.updatedAt,
    isDraft: row.status === "DRAFT",
    createdByUserId: row.createdByUserId,
  });
  if (kind === "EMPLOYMENT_PROFILE") {
    const row = await db.employmentProfileVersion.findFirst({ where: { id: versionId, profile: { organizationId } }, select: { ...common, profile: { select: { id: true, name: true } } } });
    return row && of(row, row.profile.name, `/people/leave/profiles/${row.profile.id}`);
  }
  if (kind === "LEAVE_EVENTS") {
    const row = await db.leaveEventVersion.findFirst({ where: { id: versionId, leaveType: { organizationId } }, select: { ...common, leaveType: { select: { id: true, name: true } } } });
    return row && of(row, `${row.leaveType.name} events`, `/people/leave/types/${row.leaveType.id}/events`);
  }
  const row = await db.sickPolicyVersion.findFirst({ where: { id: versionId, policy: { organizationId } }, select: { ...common, policy: { select: { id: true, name: true } } } });
  return row && of(row, row.policy.name, `/people/leave/sick-policies/${row.policy.id}`);
}

const ENTITY: Record<PolicyVersionKind, string> = { EMPLOYMENT_PROFILE: "EmploymentProfileVersion", LEAVE_EVENTS: "LeaveEventVersion", SICK_POLICY: "SickPolicyVersion" };

/** Everyone who wrote on this draft. They can't be the one who checks it. */
export async function versionAuthors(db: Db, kind: PolicyVersionKind, versionId: string, version: Pick<CheckedVersion, "createdByUserId">): Promise<Set<string>> {
  const edits = await db.auditEvent.findMany({ where: { entityType: ENTITY[kind], entityId: versionId, userId: { not: null } }, distinct: ["userId"], select: { userId: true } });
  return new Set([version.createdByUserId, ...edits.map((row) => row.userId)].filter((id): id is string => id != null));
}

/** People who manage leave and had no part in this draft. */
export async function policyCheckers(organizationId: string, authors: ReadonlySet<string>) {
  return (await findUsersWithPermission(organizationId, "leave.manage")).filter((user) => !authors.has(user.id));
}

/** Why this draft can't be activated yet. Null: no check is asked for, or it has one. */
export async function missingPolicyCheck(db: Db, input: { organizationId: string; kind: PolicyVersionKind; versionId: string }): Promise<string | null> {
  if (!(await getLeaveRules(input.organizationId, db)).secondCheck) return null;
  const version = await loadCheckedVersion(db, input.organizationId, input.kind, input.versionId);
  const last = await db.policyVersionCheck.findFirst({ where: { organizationId: input.organizationId, kind: input.kind, versionId: input.versionId }, orderBy: { requestedAt: "desc" } });
  if (!version || !last || last.status === "SENT_BACK") return "Someone else has to check this draft before it is activated. Send it to be checked first.";
  if (last.versionStamp.getTime() !== version.stamp.getTime()) return "This draft changed after it was sent to be checked. Send it to be checked again.";
  return last.status === "APPROVED" ? null : "This draft is waiting for someone else to check it.";
}

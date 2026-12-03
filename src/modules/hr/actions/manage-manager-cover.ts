"use server";

import { revalidatePath } from "next/cache";

import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { requireCurrentUser } from "@/src/modules/auth/data/get-current-user";
import { isBoardWorkforce } from "@/src/modules/workflow/lib/route-resolver";

/**
 * Manager cover, set on the Organization page only. A standing cover is the
 * workflow engine's ALTERNATE (used while the manager is away); a hand-over
 * is a dated DELEGATION (used for its dates whether or not they are away).
 */

export type CoverFormState = { status: "idle" | "error" | "success"; message: string };

const COVER_PERMISSIONS = ["people.manage", "leave.manage"] as const;

function text(formData: FormData, key: string): string | null {
  const value = formData.get(key);
  const trimmed = typeof value === "string" ? value.trim() : "";
  return trimmed.length > 0 ? trimmed : null;
}

function dateValue(formData: FormData, key: string): Date | null {
  const value = text(formData, key);
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function todayUtc(): Date {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

/** Active, non-Board user in the organisation. */
async function usableUser(organizationId: string, userId: string | null) {
  if (!userId) return null;
  const user = await prisma.user.findFirst({
    where: { id: userId, organizationId, isActive: true },
    select: {
      id: true,
      firstName: true,
      lastName: true,
      employee: { select: { workforceCategory: true } },
    },
  });
  if (!user || isBoardWorkforce(user.employee?.workforceCategory)) return null;
  return user;
}

async function audit(input: {
  userId: string;
  organizationId: string;
  action: string;
  entityId: string;
  description: string;
  oldValues?: Prisma.InputJsonValue;
  newValues?: Prisma.InputJsonValue;
  formData: FormData;
}) {
  const metadata = await getAuditRequestMetadata(input.formData);
  await prisma.auditEvent.create({
    data: {
      userId: input.userId,
      organizationId: input.organizationId,
      moduleKey: "hr",
      action: input.action,
      entityType: "WorkflowDelegation",
      entityId: input.entityId,
      description: input.description,
      oldValues: input.oldValues,
      newValues: input.newValues,
      ipAddress: metadata.ipAddress,
      userAgent: metadata.userAgent,
      clientHostName: metadata.clientHostName,
    },
  });
}

function refresh() {
  revalidatePath("/people/structure");
  revalidatePath("/people/leave/workflow/routing");
  revalidatePath("/people/leave/approvals");
}

const fullName = (user: { firstName: string; lastName: string }) => `${user.firstName} ${user.lastName}`;

/**
 * Set, change or remove who covers a manager while they are away.
 * An empty `toUserId` removes the cover.
 */
export async function saveManagerCover(
  _previous: CoverFormState,
  formData: FormData,
): Promise<CoverFormState> {
  const actor = await requireActor(...COVER_PERMISSIONS);
  if (!actor.ok) return { status: "error", message: actor.message };
  const user = await requireCurrentUser();

  const fromUserId = text(formData, "fromUserId");
  const toUserId = text(formData, "toUserId");
  const from = await usableUser(user.organizationId, fromUserId);
  if (!from) return { status: "error", message: "This manager has no active user account, so cover cannot be set." };
  if (toUserId && toUserId === from.id) return { status: "error", message: "Choose someone else to cover." };
  const to = toUserId ? await usableUser(user.organizationId, toUserId) : null;
  if (toUserId && !to) {
    return { status: "error", message: "The cover must be an active user who is not a Board member." };
  }

  const existing = await prisma.workflowDelegation.findMany({
    where: {
      organizationId: user.organizationId,
      kind: "ALTERNATE",
      fromUserId: from.id,
      revokedAt: null,
      OR: [{ workflowKey: null }, { workflowKey: "leave" }],
    },
    select: { id: true, toUserId: true },
  });
  if (to && existing.length === 1 && existing[0]!.toUserId === to.id) {
    return { status: "success", message: "No change." };
  }

  const now = new Date();
  const createdId = await prisma.$transaction(async (tx) => {
    if (existing.length) {
      await tx.workflowDelegation.updateMany({
        where: { id: { in: existing.map((row) => row.id) } },
        data: { revokedAt: now, revokedByUserId: user.id },
      });
    }
    if (!to) return null;
    const created = await tx.workflowDelegation.create({
      data: {
        organizationId: user.organizationId,
        kind: "ALTERNATE",
        fromUserId: from.id,
        toUserId: to.id,
        workflowKey: "leave",
        startsOn: todayUtc(),
        endsOn: null,
        reason: "Cover set on the Organization page",
        createdByUserId: user.id,
      },
      select: { id: true },
    });
    return created.id;
  });

  await audit({
    userId: user.id,
    organizationId: user.organizationId,
    action: to ? "UPDATE" : "REVOKE",
    entityId: createdId ?? existing[0]?.id ?? from.id,
    description: to
      ? `Cover for ${fullName(from)} while away: ${fullName(to)}.`
      : `Removed the cover for ${fullName(from)}.`,
    oldValues: { toUserIds: existing.map((row) => row.toUserId) },
    newValues: { fromUserId: from.id, toUserId: to?.id ?? null },
    formData,
  });
  refresh();
  return {
    status: "success",
    message: to ? `${to.firstName} now covers for ${from.firstName} while they are away.` : `Cover for ${from.firstName} removed.`,
  };
}

/** Hand a manager's leave approvals to someone for set dates. */
export async function addCoverHandover(
  _previous: CoverFormState,
  formData: FormData,
): Promise<CoverFormState> {
  const actor = await requireActor(...COVER_PERMISSIONS);
  if (!actor.ok) return { status: "error", message: actor.message };
  const user = await requireCurrentUser();

  const startsOn = dateValue(formData, "startsOn");
  const endsOn = dateValue(formData, "endsOn");
  if (!startsOn || !endsOn) return { status: "error", message: "Choose the first and last day." };
  if (endsOn < startsOn) return { status: "error", message: "The last day cannot be before the first day." };
  if (endsOn < todayUtc()) return { status: "error", message: "Those dates are already over." };

  const [from, to] = await Promise.all([
    usableUser(user.organizationId, text(formData, "fromUserId")),
    usableUser(user.organizationId, text(formData, "toUserId")),
  ]);
  if (!from) return { status: "error", message: "This manager has no active user account." };
  if (!to) return { status: "error", message: "Choose an active user who is not a Board member." };
  if (from.id === to.id) return { status: "error", message: "Choose someone else." };

  const overlapping = await prisma.workflowDelegation.findFirst({
    where: {
      organizationId: user.organizationId,
      kind: "DELEGATION",
      fromUserId: from.id,
      revokedAt: null,
      startsOn: { lte: endsOn },
      OR: [{ endsOn: null }, { endsOn: { gte: startsOn } }],
    },
    select: { id: true },
  });
  if (overlapping) {
    return { status: "error", message: `${from.firstName} already has a hand-over on some of those days. End it first.` };
  }

  const created = await prisma.workflowDelegation.create({
    data: {
      organizationId: user.organizationId,
      kind: "DELEGATION",
      fromUserId: from.id,
      toUserId: to.id,
      workflowKey: "leave",
      startsOn,
      endsOn,
      reason: text(formData, "reason"),
      createdByUserId: user.id,
    },
    select: { id: true },
  });
  await audit({
    userId: user.id,
    organizationId: user.organizationId,
    action: "CREATE",
    entityId: created.id,
    description: `Hand-over: ${fullName(from)} → ${fullName(to)}, ${startsOn.toISOString().slice(0, 10)} to ${endsOn.toISOString().slice(0, 10)}.`,
    newValues: { fromUserId: from.id, toUserId: to.id, startsOn: startsOn.toISOString(), endsOn: endsOn.toISOString() },
    formData,
  });
  refresh();
  return { status: "success", message: `Hand-over to ${to.firstName} added.` };
}

/** End (or cancel) a hand-over early. */
export async function endCoverHandover(
  _previous: CoverFormState,
  formData: FormData,
): Promise<CoverFormState> {
  const actor = await requireActor(...COVER_PERMISSIONS);
  if (!actor.ok) return { status: "error", message: actor.message };
  const user = await requireCurrentUser();

  const id = text(formData, "id");
  const row = id
    ? await prisma.workflowDelegation.findFirst({
        where: { id, organizationId: user.organizationId, kind: "DELEGATION", revokedAt: null },
      })
    : null;
  if (!row) return { status: "error", message: "That hand-over was not found or has already ended." };

  await prisma.workflowDelegation.update({
    where: { id: row.id },
    data: { revokedAt: new Date(), revokedByUserId: user.id },
  });
  await audit({
    userId: user.id,
    organizationId: user.organizationId,
    action: "REVOKE",
    entityId: row.id,
    description: "Ended a leave approval hand-over.",
    oldValues: { fromUserId: row.fromUserId, toUserId: row.toUserId },
    formData,
  });
  refresh();
  return { status: "success", message: "Hand-over ended." };
}

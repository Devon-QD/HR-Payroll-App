"use server";

import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";

export type LeaveDocumentKindState = { status: "idle" | "error" | "success"; message: string };

const NO_ORG =
  "We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more. If it keeps happening, ask an administrator to check your account.";

function text(formData: FormData, key: string) {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function revalidate() {
  revalidatePath("/people/leave/document-kinds");
  revalidatePath("/people/leave/types");
}

async function context() {
  const actor = await requireActor("leave.manage");
  if (!actor.ok) return { error: actor.message } as const;
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) return { error: NO_ORG } as const;
  return { userId: actor.actor.userId, organizationId } as const;
}

/** Add a document kind, or change one (name, description, offered or not). HR only; audited. */
export async function saveLeaveDocumentKind(_previous: LeaveDocumentKindState, formData: FormData): Promise<LeaveDocumentKindState> {
  const ctx = await context();
  if ("error" in ctx) return { status: "error", message: ctx.error ?? NO_ORG };
  const id = text(formData, "id") || null;
  const name = text(formData, "name");
  const description = text(formData, "description") || null;
  const isActive = id ? formData.get("isActive") === "on" : true;
  if (name.length < 2 || name.length > 80) return { status: "error", message: "Give the document a name of 2 to 80 characters." };
  if (description && description.length > 300) return { status: "error", message: "Keep the description under 300 characters." };
  const clash = await prisma.leaveDocumentKind.findFirst({
    where: { organizationId: ctx.organizationId, name: { equals: name, mode: "insensitive" }, ...(id ? { id: { not: id } } : {}) },
    select: { id: true },
  });
  if (clash) return { status: "error", message: `There is already a document called "${name}".` };
  const metadata = await getAuditRequestMetadata(formData);

  if (!id) {
    const last = await prisma.leaveDocumentKind.aggregate({ where: { organizationId: ctx.organizationId }, _max: { sortOrder: true } });
    await prisma.$transaction(async (tx) => {
      const created = await tx.leaveDocumentKind.create({
        data: { organizationId: ctx.organizationId, name, description, sortOrder: (last._max.sortOrder ?? 0) + 1 },
        select: { id: true },
      });
      await recordAuditEvent(tx, {
        userId: ctx.userId,
        organizationId: ctx.organizationId,
        moduleKey: "hr",
        action: "CREATE",
        entityType: "LeaveDocumentKind",
        entityId: created.id,
        description: `Added the leave document kind "${name}".`,
        newValues: { name, description },
        ...metadata,
      });
    });
    revalidate();
    return { status: "success", message: `"${name}" added. Choose it on a leave type's document rules.` };
  }

  const before = await prisma.leaveDocumentKind.findFirst({
    where: { id, organizationId: ctx.organizationId },
    select: { name: true, description: true, isActive: true },
  });
  if (!before) return { status: "error", message: "We couldn't find this document kind. It may have been deleted — refresh the page." };
  if (before.name === name && before.description === description && before.isActive === isActive) {
    return { status: "success", message: "No change." };
  }
  await prisma.$transaction(async (tx) => {
    await tx.leaveDocumentKind.update({ where: { id }, data: { name, description, isActive } });
    await recordAuditEvent(tx, {
      userId: ctx.userId,
      organizationId: ctx.organizationId,
      moduleKey: "hr",
      action: "UPDATE",
      entityType: "LeaveDocumentKind",
      entityId: id,
      description: `Changed the leave document kind "${before.name}".`,
      oldValues: before,
      newValues: { name, description, isActive },
      ...metadata,
    });
  });
  revalidate();
  return { status: "success", message: "Saved." };
}

/** Delete a document kind no rule asks for. Requests already sent keep its name. */
export async function deleteLeaveDocumentKind(_previous: LeaveDocumentKindState, formData: FormData): Promise<LeaveDocumentKindState> {
  const ctx = await context();
  if ("error" in ctx) return { status: "error", message: ctx.error ?? NO_ORG };
  const id = text(formData, "id");
  const kind = await prisma.leaveDocumentKind.findFirst({
    where: { id, organizationId: ctx.organizationId },
    select: { name: true, description: true, rules: { select: { leaveType: { select: { name: true } } } }, eventKinds: { select: { version: { select: { leaveType: { select: { name: true } } } } } } },
  });
  if (!kind) return { status: "success", message: "Already deleted." };
  if (kind.rules.length > 0) {
    const types = [...new Set(kind.rules.map((rule) => rule.leaveType.name))].join(", ");
    return {
      status: "error",
      message: `"${kind.name}" is asked for by ${types}. Change those document rules first, or untick "Offered" to stop it being chosen.`,
    };
  }
  if (kind.eventKinds.length > 0) {
    const types = [...new Set(kind.eventKinds.map((row) => row.version.leaveType.name))].join(", ");
    return { status: "error", message: `"${kind.name}" is asked for by the events of ${types}, and their history is kept. Untick "Offered" to stop it being chosen.` };
  }
  const metadata = await getAuditRequestMetadata(formData);
  await prisma.$transaction(async (tx) => {
    await tx.leaveDocumentKind.delete({ where: { id } });
    await recordAuditEvent(tx, {
      userId: ctx.userId,
      organizationId: ctx.organizationId,
      moduleKey: "hr",
      action: "DELETE",
      entityType: "LeaveDocumentKind",
      entityId: id,
      description: `Deleted the leave document kind "${kind.name}".`,
      oldValues: { name: kind.name, description: kind.description },
      ...metadata,
    });
  });
  revalidate();
  return { status: "success", message: `"${kind.name}" deleted.` };
}

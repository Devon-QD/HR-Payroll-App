"use server";

import { revalidatePath } from "next/cache";

import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { isRecordDeletionAllowed } from "@/src/modules/admin/data/record-deletion";
import { RECORD_DELETION_OFF_MESSAGE } from "@/src/modules/admin/lib/record-deletion";
import { isRemovableKind, type RemovableKind } from "@/src/modules/admin/lib/removable-kinds";
import { REMOVAL_KINDS, removeFilesAfterCommit } from "@/src/modules/admin/services/record-removal";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";

export type RemovalPreview =
  | { ok: true; name: string; noun: string; removes: string[] }
  | { ok: false; message: string };

export type RemovalResult = { status: "success" | "error"; message: string; redirectTo?: string };

const ID = /^[A-Za-z0-9_-]{1,64}$/;

async function begin(kind: unknown, id: unknown) {
  // Signed in at all (the kind's own gate checks the permission).
  const session = await requireActor();
  if (!session.ok) return { ok: false as const, message: session.message };
  if (!isRemovableKind(kind) || typeof id !== "string" || !ID.test(id)) return { ok: false as const, message: "That cannot be deleted." };
  const rules = REMOVAL_KINDS[kind];
  const gate = await rules.gate();
  if (!gate.ok) return { ok: false as const, message: gate.message };
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) return { ok: false as const, message: "We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more. If it keeps happening, ask an administrator to check your account." };
  if (!(await isRecordDeletionAllowed(organizationId))) return { ok: false as const, message: RECORD_DELETION_OFF_MESSAGE };
  if (kind === "user" && id === gate.userId) return { ok: false as const, message: "You cannot delete your own sign-in account." };
  const found = await rules.find(organizationId, id);
  if (!found) return { ok: false as const, message: `This ${rules.noun} is no longer there. Reload the page.` };
  const blockers = rules.blockers ? await rules.blockers(organizationId, id) : [];
  if (blockers.length) return { ok: false as const, message: `“${found.name}” cannot be deleted. ${blockers.join(" ")}` };
  return { ok: true as const, kind: kind as RemovableKind, rules, organizationId, userId: gate.userId, found };
}

/** What a delete would do, for the confirmation (or why it cannot happen). */
export async function previewRecordRemoval(kind: string, id: string): Promise<RemovalPreview> {
  const b = await begin(kind, id);
  if (!b.ok) return { ok: false, message: b.message };
  const removes = b.rules.removes ? await b.rules.removes(b.organizationId, id) : [];
  return { ok: true, name: b.found.name, noun: b.rules.noun, removes };
}

/** Deletes the record permanently. Checks everything again. */
export async function removeRecord(kind: string, id: string): Promise<RemovalResult> {
  const b = await begin(kind, id);
  if (!b.ok) return { status: "error", message: b.message };
  const meta = await getAuditRequestMetadata();
  try {
    await prisma.$transaction(async (tx) => {
      await b.rules.remove(tx, b.organizationId, id);
      await recordAuditEvent(tx, {
        userId: b.userId,
        organizationId: b.organizationId,
        moduleKey: b.rules.moduleKey,
        action: "DELETE",
        entityType: b.rules.entityType,
        entityId: id,
        description: `Deleted ${b.rules.noun} “${b.found.name}” permanently.`,
        oldValues: JSON.parse(JSON.stringify(b.found.snapshot ?? { name: b.found.name })) as Prisma.InputJsonValue,
        ...meta,
      });
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && (error.code === "P2003" || error.code === "P2014")) {
      return { status: "error", message: `“${b.found.name}” is still used by other records, so it cannot be deleted. Switch it off instead.` };
    }
    console.error(`[remove-record] ${kind} ${id} failed:`, error);
    return { status: "error", message: `The ${b.rules.noun} could not be deleted. Try again.` };
  }
  await removeFilesAfterCommit(b.kind, b.found.files);
  for (const path of b.rules.paths) revalidatePath(path, "layout");
  return { status: "success", message: `Deleted “${b.found.name}”.`, redirectTo: b.rules.after };
}

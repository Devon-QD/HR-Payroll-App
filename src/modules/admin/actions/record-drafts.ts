"use server";

import { revalidatePath } from "next/cache";
import { redirect, unstable_rethrow } from "next/navigation";

import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { lockAdvisoryXact } from "@/src/lib/db-concurrency";
import { findOpenPersonDrafts, findPersonOnFile } from "@/src/modules/admin/data/find-person-duplicates";
import {
  DRAFT_HOME,
  DRAFT_PERMISSIONS,
  draftReviewBlocker,
  draftTitle,
  draftValue,
  type DraftKind,
  type DraftPayload,
  formDataToPayload,
  isBulkReceiveDraft,
  payloadToFormData,
} from "@/src/modules/admin/lib/record-drafts";
import { createAsset } from "@/src/modules/assets/actions/manage-asset";
import { checkSubmittedCategoryValues } from "@/src/modules/assets/data/get-asset-categories";
import { getAssetAccess } from "@/src/modules/assets/authz/get-asset-access";
import { describeIdentifierMatch, findIdentifierMatches } from "@/src/modules/assets/data/find-identifier-matches";
import { bulkReceiveAssets } from "@/src/modules/assets/actions/pair-and-bulk";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { getUserCapabilities, requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { notifyWithPreferences } from "@/src/modules/communication/inbox/services/notification-preference-service";
import { createEmployee } from "@/src/modules/hr/actions/save-employee";
import { findUsersWithPermission } from "@/src/modules/hr/data/find-users-with-permission";

export type DraftFormState = {
  status: "idle" | "success" | "error";
  message: string;
  fieldErrors?: Record<string, string>;
};

const idle = { status: "idle" as const, message: "" };

function parseKind(value: FormDataEntryValue | null): DraftKind | null {
  return value === "EMPLOYEE" || value === "ASSET" ? value : null;
}

/** `NEXT_REDIRECT;<type>;<url>;<status>;` → url, or null for any other error. */
function redirectTarget(error: unknown): string | null {
  const digest = (error as { digest?: unknown } | null)?.digest;
  if (typeof digest !== "string" || !digest.startsWith("NEXT_REDIRECT;")) return null;
  return digest.split(";")[2] ?? null;
}

function requiredFieldErrors(kind: DraftKind, payload: DraftPayload): Record<string, string> {
  const errors: Record<string, string> = {};
  if (kind === "EMPLOYEE") {
    if (!draftValue(payload, "firstName")) errors.firstName = "First name is required.";
    if (!draftValue(payload, "lastName")) errors.lastName = "Last name is required.";
  } else if (isBulkReceiveDraft(payload)) {
    if (!draftValue(payload, "category")) errors.category = "Select a category.";
    if (!draftValue(payload, "assetType")) errors.assetType = "Select a type.";
  } else if (!draftValue(payload, "manufacturer") && !draftValue(payload, "modelName")) {
    errors.modelName = "Enter the make or model.";
  }
  return errors;
}

/** Enter a new person or asset for review (or resubmit one that was returned). */
export async function submitRecordDraft(_previous: DraftFormState, formData: FormData): Promise<DraftFormState> {
  const kind = parseKind(formData.get("draftKind"));
  if (!kind) return { status: "error", message: "Unknown draft type." };
  const session = await requireActor(...DRAFT_PERMISSIONS[kind].submit);
  if (!session.ok) return { status: "error", message: session.message };
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) return { status: "error", message: "No organisation for this session." };

  const payload = formDataToPayload(formData.entries());
  delete payload.draftKind;
  const fieldErrors = requiredFieldErrors(kind, payload);
  if (kind === "ASSET" && !isBulkReceiveDraft(payload)) {
    // Configured category values are checked now, not first at approval.
    Object.assign(
      fieldErrors,
      await checkSubmittedCategoryValues(organizationId, (name) => draftValue(payload, name)),
    );
    // A serial number or tag already on the register (or on another asset
    // waiting for review) is refused now, not first at approval (phase B).
    const resubmittedId = typeof formData.get("draftId") === "string" ? String(formData.get("draftId")) : null;
    const matches = await findIdentifierMatches(
      organizationId,
      {
        serialNumber: draftValue(payload, "serialNumber"),
        assetTag: draftValue(payload, "assetTag"),
        excludeDraftId: resubmittedId,
      },
      await getAssetAccess(),
    );
    for (const match of matches) fieldErrors[match.field] ??= describeIdentifierMatch(match);
  }
  if (Object.keys(fieldErrors).length) {
    const first = Object.values(fieldErrors)[0];
    return {
      status: "error",
      message: Object.keys(fieldErrors).length === 1 && first ? first : "Check the highlighted fields.",
      fieldErrors,
    };
  }

  const title = draftTitle(kind, payload);
  const draftId = typeof formData.get("draftId") === "string" ? String(formData.get("draftId")) : "";
  const metadata = await getAuditRequestMetadata(formData);

  const draft = await prisma.$transaction(async (tx) => {
    if (kind === "EMPLOYEE") {
      // One entry per person. The lock stops two sent at the same moment.
      await lockAdvisoryXact(tx, "person-draft", organizationId);
      const onFile = await findPersonOnFile(organizationId, payload, tx);
      if (onFile) {
        throw new Error(
          session.actor.can("people.manage")
            ? `${onFile.name} (${onFile.employeeNumber}) is already on file. Open their record to change their details.`
            : "This person is already on file. Ask HR to change their details.",
        );
      }
      const [waiting] = await findOpenPersonDrafts(organizationId, payload, draftId || null, tx);
      if (waiting) {
        const mine = waiting.createdByUserId === session.actor.userId;
        throw new Error(
          waiting.status === "RETURNED" && mine
            ? `${waiting.title} was already entered and returned to you. Use "Fix and resubmit" on New people to review.`
            : `${waiting.title} has already been entered and is not decided yet.${mine ? " To change it, discard that entry on New people to review first." : ""}`,
        );
      }
    }
    let saved;
    if (draftId) {
      const updated = await tx.recordDraft.updateMany({
        where: { id: draftId, organizationId, kind, createdByUserId: session.actor.userId, status: "RETURNED" },
        data: { payload: payload as Prisma.InputJsonValue, title, status: "SUBMITTED", submittedAt: new Date(), returnNote: null },
      });
      if (updated.count !== 1) throw new Error("This draft can no longer be changed.");
      saved = await tx.recordDraft.findUniqueOrThrow({ where: { id: draftId } });
    } else {
      saved = await tx.recordDraft.create({
        data: { organizationId, kind, title, payload: payload as Prisma.InputJsonValue, createdByUserId: session.actor.userId },
      });
    }
    await recordAuditEvent(tx, {
      userId: session.actor.userId,
      organizationId,
      moduleKey: kind === "EMPLOYEE" ? "hr" : "assets",
      action: draftId ? "RESUBMIT_DRAFT" : "SUBMIT_DRAFT",
      entityType: "RecordDraft",
      entityId: saved.id,
      description: `${draftId ? "Resubmitted" : "Entered"} ${kind === "EMPLOYEE" ? "new person" : "new asset"} "${title}" for review.`,
      ...metadata,
    });
    return saved;
  }).catch((error: unknown) => (error instanceof Error ? error : new Error("The draft could not be saved.")));
  if (draft instanceof Error) return { status: "error", message: draft.message };

  const approvers = await findUsersWithPermission(organizationId, DRAFT_PERMISSIONS[kind].approve);
  await notifyWithPreferences({
    type: kind === "EMPLOYEE" ? "profile_changes" : "reminders",
    userIds: approvers.map((user) => user.id).filter((id) => id !== session.actor.userId),
    title: kind === "EMPLOYEE" ? "New person to review" : "New asset to review",
    message: `"${title}" was entered and needs a second person to approve it.`,
    actionUrl: DRAFT_HOME[kind],
    relatedType: "RecordDraft",
    relatedId: draft.id,
  }).catch((error) => console.error("[drafts] notify failed:", error));

  revalidatePath(DRAFT_HOME[kind]);
  redirect(`${DRAFT_HOME[kind]}?submitted=1`);
}

/** Close a repeat entry, pointing it at the person's record. Nothing is erased. */
async function closeDuplicateDraft(
  tx: Prisma.TransactionClient,
  draft: { id: string; title: string; organizationId: string },
  personId: string,
  userId: string,
  metadata: Awaited<ReturnType<typeof getAuditRequestMetadata>>,
): Promise<boolean> {
  const closed = await tx.recordDraft.updateMany({
    where: { id: draft.id, status: { in: ["SUBMITTED", "RETURNED"] } },
    data: { status: "DISCARDED", reviewedByUserId: userId, decidedAt: new Date(), resultId: personId },
  });
  if (closed.count !== 1) return false;
  await recordAuditEvent(tx, {
    userId,
    organizationId: draft.organizationId,
    moduleKey: "hr",
    action: "CLOSE_DUPLICATE_DRAFT",
    entityType: "RecordDraft",
    entityId: draft.id,
    description: `Closed a repeat entry for "${draft.title}": the person is already on file.`,
    newValues: { resultId: personId },
    ...metadata,
  });
  return true;
}

/** An approver removes an entry for someone who is already on file. */
export async function removeDuplicateDraft(_previous: DraftFormState, formData: FormData): Promise<DraftFormState> {
  const session = await requireActor(DRAFT_PERMISSIONS.EMPLOYEE.approve);
  if (!session.ok) return { status: "error", message: session.message };
  const organizationId = await getSessionOrganizationId();
  const id = String(formData.get("draftId") ?? "");
  const draft = await prisma.recordDraft.findFirst({
    where: { id, organizationId: organizationId ?? "", kind: "EMPLOYEE" },
  });
  if (!draft) return { status: "error", message: "This draft could not be found." };
  const onFile = await findPersonOnFile(draft.organizationId, draft.payload as DraftPayload);
  if (!onFile) return { status: "error", message: "This person is not on file, so the entry still needs a review." };
  const metadata = await getAuditRequestMetadata(formData);
  const closed = await prisma.$transaction((tx) =>
    closeDuplicateDraft(tx, draft, onFile.id, session.actor.userId, metadata),
  );
  if (!closed) return { status: "error", message: "This draft has already been decided." };
  revalidatePath(DRAFT_HOME.EMPLOYEE);
  return { status: "success", message: "Repeat entry removed." };
}

/** Approve: creates the record through the usual create path, as the reviewer. */
export async function approveRecordDraft(_previous: DraftFormState, formData: FormData): Promise<DraftFormState> {
  const capabilities = await getUserCapabilities();
  if (!capabilities) return { status: "error", message: "Sign in again to continue." };
  const organizationId = await getSessionOrganizationId();
  const id = String(formData.get("draftId") ?? "");
  const draft = await prisma.recordDraft.findFirst({ where: { id, organizationId: organizationId ?? "" } });
  if (!draft) return { status: "error", message: "This draft could not be found." };
  const blocker = draftReviewBlocker(draft, { userId: capabilities.userId, can: (code) => capabilities.can(code) });
  if (blocker) return { status: "error", message: blocker };
  if (draft.kind === "EMPLOYEE") {
    const onFile = await findPersonOnFile(draft.organizationId, draft.payload as DraftPayload);
    if (onFile) {
      return {
        status: "error",
        message: `${onFile.name} (${onFile.employeeNumber}) is already on file. Remove this entry instead.`,
      };
    }
  }

  // Claim it so a second approver can't create the record twice.
  const claimed = await prisma.recordDraft.updateMany({
    where: { id: draft.id, status: "SUBMITTED" },
    data: { status: "APPROVED", reviewedByUserId: capabilities.userId, decidedAt: new Date() },
  });
  if (claimed.count !== 1) return { status: "error", message: "This draft has already been decided." };

  const release = () =>
    prisma.recordDraft.update({
      where: { id: draft.id },
      data: { status: "SUBMITTED", reviewedByUserId: null, decidedAt: null },
    });

  const create =
    draft.kind === "EMPLOYEE"
      ? createEmployee
      : isBulkReceiveDraft(draft.payload as DraftPayload)
        ? bulkReceiveAssets
        : createAsset;
  try {
    const result = await create(idle, payloadToFormData(draft.payload as DraftPayload));
    // A returned state is a validation or conflict error: the draft stays waiting.
    await release();
    return {
      status: "error",
      message: `${result.message} Return the draft with a note so it can be corrected.`,
    };
  } catch (error) {
    const target = redirectTarget(error);
    if (!target) {
      await release();
      unstable_rethrow(error);
      return { status: "error", message: "The record could not be created." };
    }
    const resultId =
      (draft.kind === "EMPLOYEE" ? /\/people\/employees\/([^/?#]+)/ : /\/assets\/([^/?#]+)/).exec(target)?.[1] ?? null;
    const metadata = await getAuditRequestMetadata(formData);
    await prisma.$transaction(async (tx) => {
      await tx.recordDraft.update({ where: { id: draft.id }, data: { resultId } });
      await recordAuditEvent(tx, {
        userId: capabilities.userId,
        organizationId: draft.organizationId,
        moduleKey: draft.kind === "EMPLOYEE" ? "hr" : "assets",
        action: "APPROVE_DRAFT",
        entityType: "RecordDraft",
        entityId: draft.id,
        description: `Approved ${draft.kind === "EMPLOYEE" ? "new person" : "new asset"} "${draft.title}" (entered by another user).`,
        newValues: { resultId },
        ...metadata,
      });
      if (draft.kind !== "EMPLOYEE" || !resultId) return;
      // Any other entry for this person is finished too.
      await lockAdvisoryXact(tx, "person-draft", draft.organizationId);
      const repeats = await findOpenPersonDrafts(draft.organizationId, draft.payload as DraftPayload, draft.id, tx);
      for (const repeat of repeats) {
        await closeDuplicateDraft(tx, { ...repeat, organizationId: draft.organizationId }, resultId, capabilities.userId, metadata);
      }
    });
    await notifyWithPreferences({
      type: draft.kind === "EMPLOYEE" ? "profile_changes" : "reminders",
      userIds: [draft.createdByUserId],
      title: "Your entry was approved",
      message: `"${draft.title}" has been approved and created.`,
      actionUrl: target,
      relatedType: "RecordDraft",
      relatedId: draft.id,
    }).catch((notifyError) => console.error("[drafts] notify failed:", notifyError));
    revalidatePath(DRAFT_HOME[draft.kind]);
    throw error;
  }
}

/** Send back to the person who entered it, with what to fix. */
export async function returnRecordDraft(_previous: DraftFormState, formData: FormData): Promise<DraftFormState> {
  const capabilities = await getUserCapabilities();
  if (!capabilities) return { status: "error", message: "Sign in again to continue." };
  const organizationId = await getSessionOrganizationId();
  const id = String(formData.get("draftId") ?? "");
  const note = String(formData.get("returnNote") ?? "").trim().slice(0, 1000);
  if (!note) return { status: "error", message: "Say what needs fixing.", fieldErrors: { returnNote: "Required." } };
  const draft = await prisma.recordDraft.findFirst({ where: { id, organizationId: organizationId ?? "" } });
  if (!draft) return { status: "error", message: "This draft could not be found." };
  const blocker = draftReviewBlocker(draft, { userId: capabilities.userId, can: (code) => capabilities.can(code) });
  if (blocker) return { status: "error", message: blocker };

  const metadata = await getAuditRequestMetadata(formData);
  const updated = await prisma.$transaction(async (tx) => {
    const result = await tx.recordDraft.updateMany({
      where: { id: draft.id, status: "SUBMITTED" },
      data: { status: "RETURNED", reviewedByUserId: capabilities.userId, decidedAt: new Date(), returnNote: note },
    });
    if (result.count === 1) {
      await recordAuditEvent(tx, {
        userId: capabilities.userId,
        organizationId: draft.organizationId,
        moduleKey: draft.kind === "EMPLOYEE" ? "hr" : "assets",
        action: "RETURN_DRAFT",
        entityType: "RecordDraft",
        entityId: draft.id,
        description: `Returned "${draft.title}" for correction.`,
        newValues: { note },
        ...metadata,
      });
    }
    return result.count;
  });
  if (updated !== 1) return { status: "error", message: "This draft has already been decided." };
  await notifyWithPreferences({
    type: draft.kind === "EMPLOYEE" ? "profile_changes" : "reminders",
    userIds: [draft.createdByUserId],
    title: "Your entry needs a change",
    message: `"${draft.title}": ${note}`,
    actionUrl: DRAFT_HOME[draft.kind],
    relatedType: "RecordDraft",
    relatedId: draft.id,
  }).catch((error) => console.error("[drafts] notify failed:", error));
  revalidatePath(DRAFT_HOME[draft.kind]);
  return { status: "success", message: "Returned with your note." };
}

/** The person who entered it discards their own waiting or returned draft. */
export async function discardRecordDraft(_previous: DraftFormState, formData: FormData): Promise<DraftFormState> {
  const capabilities = await getUserCapabilities();
  if (!capabilities) return { status: "error", message: "Sign in again to continue." };
  const id = String(formData.get("draftId") ?? "");
  const draft = await prisma.recordDraft.findFirst({ where: { id, createdByUserId: capabilities.userId } });
  if (!draft) return { status: "error", message: "Only the person who entered a draft can discard it." };
  const result = await prisma.recordDraft.updateMany({
    where: { id, createdByUserId: capabilities.userId, status: { in: ["SUBMITTED", "RETURNED"] } },
    data: { status: "DISCARDED", decidedAt: new Date() },
  });
  if (result.count !== 1) return { status: "error", message: "This draft can no longer be discarded." };
  revalidatePath(DRAFT_HOME[draft.kind]);
  return { status: "success", message: "Draft discarded." };
}

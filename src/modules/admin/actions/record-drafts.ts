"use server";

import { revalidatePath } from "next/cache";
import { redirect, unstable_rethrow } from "next/navigation";

import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { lockAdvisoryXact } from "@/src/lib/db-concurrency";
import { findLeaverOnFile, findOpenPersonDrafts, findPersonOnFile } from "@/src/modules/admin/data/find-person-duplicates";
import {
  DRAFT_HOME,
  DRAFT_PATH,
  DRAFT_PERMISSIONS,
  draftReviewBlocker,
  draftTitle,
  draftValue,
  bulkReceiveCount,
  type DraftKind,
  type DraftPayload,
  formDataToPayload,
  isBulkReceiveDraft,
  payloadToFormData,
} from "@/src/modules/admin/lib/record-drafts";
import { createAsset } from "@/src/modules/assets/actions/manage-asset";
import { canApproveAssetDraft, canSubmitAssetDraft, draftAssetFacts } from "@/src/modules/assets/authz/asset-draft-access";
import { loadAssetAudience } from "@/src/modules/assets/data/asset-audience";
import { checkSubmittedCategoryValues, loadCategoryCatalogue } from "@/src/modules/assets/data/get-asset-categories";
import { getAssetAccess, requireAssetActor } from "@/src/modules/assets/authz/get-asset-access";
import { describeIdentifierMatch, findIdentifierMatches, findSerialBatchMatches } from "@/src/modules/assets/data/find-identifier-matches";
import { batchSerialProblems, parseSerialLines } from "@/src/modules/assets/lib/serial-lines";
import { bulkReceiveAssets } from "@/src/modules/assets/actions/pair-and-bulk";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { getUserCapabilities, requireActor, type UserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { recordEquipmentArrival } from "@/src/modules/inventory/services/order-receipts";
import { notifyWithPreferences } from "@/src/modules/communication/inbox/services/notification-preference-service";
import { METHOD_LABEL, registrationMethod, registrationProblems } from "@/src/modules/hr/lib/registration";
import { validateEmployee } from "@/src/modules/hr/services/employee-form-values";
import { registerPerson } from "@/src/modules/hr/services/register-person";
import { prepareReturn } from "@/src/modules/hr/services/returning-people";
import { todayIsoDate } from "@/src/lib/today";
import { findUsersWithPermission } from "@/src/modules/hr/data/find-users-with-permission";
import { isOnlyPeopleApprover } from "@/src/modules/admin/data/only-approver";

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
    // Checked now, not first when someone else approves it.
    Object.assign(errors, validateEmployee(payloadToFormData(payload)).fieldErrors, registrationProblems(payload, todayIsoDate()));
  } else if (isBulkReceiveDraft(payload)) {
    if (!draftValue(payload, "category")) errors.category = "Select a category.";
    if (!draftValue(payload, "assetType")) errors.assetType = "Select a type.";
  } else if (!draftValue(payload, "manufacturer") && !draftValue(payload, "modelName")) {
    errors.modelName = "Enter the make or model.";
  }
  return errors;
}

/** The assets team, or anyone who manages a register. */
async function requireAssetEntry(): Promise<{ ok: true; actor: UserCapabilities } | { ok: false; message: string }> {
  const team = await requireActor(...DRAFT_PERMISSIONS.ASSET.submit);
  return team.ok ? team : requireAssetActor("register");
}

/** Whether this person may approve or return the entry (see draftReviewBlocker). */
async function reviewerCan(draft: { kind: DraftKind; payload: unknown; organizationId: string }, capabilities: UserCapabilities): Promise<(code: string) => boolean> {
  if (draft.kind !== "ASSET") return (code) => capabilities.can(code);
  const [access, { nodes }] = await Promise.all([getAssetAccess(), loadCategoryCatalogue(draft.organizationId)]);
  const allowed = access !== null && canApproveAssetDraft(access, draft.payload as DraftPayload, nodes);
  return () => allowed;
}

/** Enter a new person or asset for review (or resubmit one that was returned). */
export async function submitRecordDraft(_previous: DraftFormState, formData: FormData): Promise<DraftFormState> {
  const kind = parseKind(formData.get("draftKind"));
  if (!kind) return { status: "error", message: "Unknown draft type." };
  const session = kind === "ASSET" ? await requireAssetEntry() : await requireActor(...DRAFT_PERMISSIONS[kind].submit);
  if (!session.ok) return { status: "error", message: session.message };
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) return { status: "error", message: "We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more. If it keeps happening, ask an administrator to check your account." };

  let payload = formDataToPayload(formData.entries());
  delete payload.draftKind;
  // Kept against the order, not on the entry.
  const orderLineId = kind === "ASSET" ? draftValue(payload, "orderLineId") || null : null;
  delete payload.orderLineId;
  if (kind === "EMPLOYEE" && draftValue(payload, "registrationMethod") === "BULK") return { status: "error", message: "Use the import page for a file." };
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
  } else if (kind === "ASSET") {
    // A batch is checked now too: serials repeated inside it, already on the
    // register (archived ones included) or waiting in another review.
    const primary = parseSerialLines(draftValue(payload, "serialNumbers"));
    const accessory = draftValue(payload, "pairAccessories") === "1" ? parseSerialLines(draftValue(payload, "accessorySerialNumbers")) : [];
    const inBatch = batchSerialProblems(primary, accessory);
    const resubmittedId = typeof formData.get("draftId") === "string" ? String(formData.get("draftId")) : null;
    const onFile = inBatch.length ? [] : await findSerialBatchMatches(organizationId, [...primary, ...accessory], { excludeDraftId: resubmittedId }, await getAssetAccess());
    const problems = [...inBatch.map((p) => p.message), ...onFile.map((m) => m.message)];
    if (problems.length) {
      fieldErrors.serialNumbers = problems.length === 1 ? problems[0] : `${problems.length} serials need a look: ${problems.slice(0, 5).join(" ")}${problems.length > 5 ? " …" : ""}`;
    }
  }
  if (Object.keys(fieldErrors).length) {
    const first = Object.values(fieldErrors)[0];
    return {
      status: "error",
      message: Object.keys(fieldErrors).length === 1 && first ? first : "Check the highlighted fields.",
      fieldErrors,
    };
  }

  if (kind === "EMPLOYEE" && registrationMethod(payload) === "RETURNING") {
    if (!session.actor.can("people.manage")) return { status: "error", message: "Ask HR to enter someone who is coming back." };
    const prepared = await prepareReturn(organizationId, payload);
    if (!prepared.ok) return { status: "error", message: prepared.message, fieldErrors: prepared.fieldErrors };
    payload = prepared.payload;
  }

  // Someone who manages a register adds to that register only.
  const assetNodes = kind === "ASSET" ? (await loadCategoryCatalogue(organizationId)).nodes : [];
  if (kind === "ASSET") {
    const access = await getAssetAccess();
    if (!access || !canSubmitAssetDraft(access, payload, assetNodes)) {
      const message = "You can add assets to the registers you manage. Choose one of their categories.";
      return { status: "error", message, fieldErrors: { categoryDefinitionId: message } };
    }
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
      const left = await findLeaverOnFile(organizationId, payload, tx);
      if (left) {
        throw new Error(
          session.actor.can("people.manage")
            ? `${left.name} (${left.employeeNumber}) worked here before. Go back to the first step and choose "${METHOD_LABEL.RETURNING}", so their old record is used.`
            : "This person may have worked here before. Ask HR to enter them.",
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
        where: { id: draftId, organizationId, kind, createdByUserId: session.actor.userId, status: { in: ["RETURNED", "DRAFT"] } },
        data: { payload: payload as Prisma.InputJsonValue, title, status: "SUBMITTED", submittedAt: new Date(), returnNote: null },
      });
      if (updated.count !== 1) throw new Error("This draft can no longer be changed.");
      saved = await tx.recordDraft.findUniqueOrThrow({ where: { id: draftId } });
    } else {
      saved = await tx.recordDraft.create({
        data: { organizationId, kind, title, payload: payload as Prisma.InputJsonValue, createdByUserId: session.actor.userId },
      });
    }
    if (kind === "ASSET") {
      const quantity = isBulkReceiveDraft(payload) ? bulkReceiveCount(payload) : 1;
      if (quantity > 0) await recordEquipmentArrival(tx, { organizationId, userId: session.actor.userId, lineId: orderLineId, draftId: saved.id, quantity });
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

  const approvers: { id: string }[] = await findUsersWithPermission(organizationId, DRAFT_PERMISSIONS[kind].approve);
  if (kind === "ASSET" && !isBulkReceiveDraft(payload)) {
    approvers.push(...(await loadAssetAudience(organizationId))("register", draftAssetFacts(payload, assetNodes)));
  }
  await notifyWithPreferences({
    type: kind === "EMPLOYEE" ? "profile_changes" : "reminders",
    userIds: [...new Set(approvers.map((user) => user.id))].filter((id) => id !== session.actor.userId),
    title: kind === "EMPLOYEE" ? "New person to review" : "New asset to review",
    message: `"${title}" was entered and needs a second person to approve it.`,
    actionUrl: DRAFT_HOME[kind],
    relatedType: "RecordDraft",
    relatedId: draft.id,
  }).catch((error) => console.error("[drafts] notify failed:", error));

  revalidatePath(DRAFT_PATH[kind]);
  redirect(`${DRAFT_HOME[kind]}${DRAFT_HOME[kind].includes("?") ? "&" : "?"}submitted=1`);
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
  if (!draft) return { status: "error", message: "We couldn't find this draft. It may have been deleted — refresh the page." };
  const onFile = await findPersonOnFile(draft.organizationId, draft.payload as DraftPayload);
  if (!onFile) return { status: "error", message: "This person is not on file, so the entry still needs a review." };
  const metadata = await getAuditRequestMetadata(formData);
  const closed = await prisma.$transaction((tx) =>
    closeDuplicateDraft(tx, draft, onFile.id, session.actor.userId, metadata),
  );
  if (!closed) return { status: "error", message: "This draft has already been decided." };
  revalidatePath(DRAFT_PATH.EMPLOYEE);
  return { status: "success", message: "Repeat entry removed." };
}

type PersonDraft = { id: string; title: string; organizationId: string; payload: unknown; createdByUserId: string };

/** Approve one person: claim the entry, create or bring back the record, close repeats. */
async function approvePerson(
  draft: PersonDraft,
  userId: string,
  audit: Awaited<ReturnType<typeof getAuditRequestMetadata>>,
  tellAuthor = true,
): Promise<{ ok: true; href: string } | { ok: false; message: string }> {
  const payload = draft.payload as DraftPayload;
  const onFile = await findPersonOnFile(draft.organizationId, payload);
  if (onFile) return { ok: false, message: `${onFile.name} (${onFile.employeeNumber}) is already on file. Remove this entry instead.` };
  const left = await findLeaverOnFile(draft.organizationId, payload);
  if (left) {
    return { ok: false, message: `${left.name} (${left.employeeNumber}) worked here before. Return this entry so they can be brought back on their old record.` };
  }
  // Claim it so a second approver can't create the record twice.
  const claimed = await prisma.recordDraft.updateMany({
    where: { id: draft.id, status: "SUBMITTED" },
    data: { status: "APPROVED", reviewedByUserId: userId, decidedAt: new Date() },
  });
  if (claimed.count !== 1) return { ok: false, message: "This draft has already been decided." };
  const release = () =>
    prisma.recordDraft.update({ where: { id: draft.id }, data: { status: "SUBMITTED", reviewedByUserId: null, decidedAt: null } });

  let result: Awaited<ReturnType<typeof registerPerson>>;
  try {
    result = await registerPerson({ organizationId: draft.organizationId, userId, enteredByUserId: draft.createdByUserId, audit }, payload);
  } catch (error) {
    await release();
    throw error;
  }
  if (!result.ok) {
    await release();
    return { ok: false, message: `${result.message} Return the draft with a note so it can be corrected.` };
  }
  const { employeeId } = result;
  const href = result.workforceCategory === "BOARD" ? `/people/employees/${employeeId}/contracts/new` : `/people/employees/${employeeId}`;
  await prisma.$transaction(async (tx) => {
    await tx.recordDraft.update({ where: { id: draft.id }, data: { resultId: employeeId } });
    await recordAuditEvent(tx, {
      userId,
      organizationId: draft.organizationId,
      moduleKey: "hr",
      action: "APPROVE_DRAFT",
      entityType: "RecordDraft",
      entityId: draft.id,
      description: `Approved new person "${draft.title}" (${userId === draft.createdByUserId ? "entered by the same person: nobody else could approve new people" : "entered by another user"}).`,
      newValues: { resultId: employeeId, notice: result.notice },
      ...audit,
    });
    // Any other entry for this person is finished too.
    await lockAdvisoryXact(tx, "person-draft", draft.organizationId);
    for (const repeat of await findOpenPersonDrafts(draft.organizationId, payload, draft.id, tx)) {
      await closeDuplicateDraft(tx, { ...repeat, organizationId: draft.organizationId }, employeeId, userId, audit);
    }
  });
  if (tellAuthor && draft.createdByUserId !== userId) {
    await notifyWithPreferences({
      type: "profile_changes",
      userIds: [draft.createdByUserId],
      title: "Your entry was approved",
      message: `"${draft.title}" has been approved and created.`,
      actionUrl: href,
      relatedType: "RecordDraft",
      relatedId: draft.id,
    }).catch((error) => console.error("[drafts] notify failed:", error));
  }
  return { ok: true, href };
}

type AssetDraft = { id: string; title: string; organizationId: string; payload: unknown; createdByUserId: string };

/** Approve one entry of new assets: claim it, then create what it holds, as the reviewer. */
async function approveAsset(
  draft: AssetDraft,
  userId: string,
  audit: Awaited<ReturnType<typeof getAuditRequestMetadata>>,
  tellAuthor = true,
): Promise<{ ok: true; href: string } | { ok: false; message: string }> {
  // Claim it so a second approver can't create the record twice.
  const claimed = await prisma.recordDraft.updateMany({
    where: { id: draft.id, status: "SUBMITTED" },
    data: { status: "APPROVED", reviewedByUserId: userId, decidedAt: new Date() },
  });
  if (claimed.count !== 1) return { ok: false, message: "This draft has already been decided." };
  const release = () =>
    prisma.recordDraft.update({
      where: { id: draft.id },
      data: { status: "SUBMITTED", reviewedByUserId: null, decidedAt: null },
    });

  const create = isBulkReceiveDraft(draft.payload as DraftPayload) ? bulkReceiveAssets : createAsset;
  let href: string;
  try {
    const result = await create(idle, payloadToFormData(draft.payload as DraftPayload));
    // A returned state is a validation or conflict error: the draft stays waiting.
    await release();
    return { ok: false, message: `${result.message} Return the draft with a note so it can be corrected.` };
  } catch (error) {
    // Creating one ends by opening it.
    const target = redirectTarget(error);
    if (!target) {
      await release();
      unstable_rethrow(error);
      console.error("[drafts] new asset failed:", error);
      return { ok: false, message: "The record could not be created." };
    }
    href = target;
  }
  const resultId = /\/assets\/([^/?#]+)/.exec(href)?.[1] ?? null;
  await prisma.$transaction(async (tx) => {
    await tx.recordDraft.update({ where: { id: draft.id }, data: { resultId } });
    await recordAuditEvent(tx, {
      userId,
      organizationId: draft.organizationId,
      moduleKey: "assets",
      action: "APPROVE_DRAFT",
      entityType: "RecordDraft",
      entityId: draft.id,
      description: `Approved new asset "${draft.title}" (entered by another user).`,
      newValues: { resultId },
      ...audit,
    });
  });
  if (tellAuthor) {
    await notifyWithPreferences({
      type: "reminders",
      userIds: [draft.createdByUserId],
      title: "Your entry was approved",
      message: `"${draft.title}" has been approved and created.`,
      actionUrl: href,
      relatedType: "RecordDraft",
      relatedId: draft.id,
    }).catch((notifyError) => console.error("[drafts] notify failed:", notifyError));
  }
  return { ok: true, href };
}

const BATCH_STEP = 20;

/**
 * Approves the next few of a list: people from a file, or assets entered
 * together. The page calls it until nothing is left, so a long list shows
 * progress and a stopped one can be picked up.
 */
export async function approveDraftBatch(batchId: string, skipIds: string[]): Promise<{ ok: boolean; message: string; approved: number; left: number; failed: { id: string; title: string; message: string }[] }> {
  const stop = (message: string) => ({ ok: false, message, approved: 0, left: 0, failed: [] });
  const capabilities = await getUserCapabilities();
  if (!capabilities) return stop("Sign in again to continue.");
  const organizationId = await getSessionOrganizationId();
  if (!organizationId || typeof batchId !== "string" || !Array.isArray(skipIds)) return stop("We couldn't find this list. It may have been deleted — refresh the page.");
  const { userId } = capabilities;
  const where = { organizationId, batchId, status: "SUBMITTED" as const, id: { notIn: skipIds.filter((id) => typeof id === "string").slice(0, 1000) } };
  const drafts = await prisma.recordDraft.findMany({ where, orderBy: { createdAt: "asc" }, take: BATCH_STEP });
  if (drafts.length === 0) return { ok: true, message: "", approved: 0, left: 0, failed: [] };
  const onlyApprover = drafts.some((draft) => draft.kind === "EMPLOYEE" && draft.createdByUserId === userId) && (await isOnlyPeopleApprover(organizationId, userId));
  const audit = await getAuditRequestMetadata();
  const failed: { id: string; title: string; message: string }[] = [];
  let approved = 0;
  for (const draft of drafts) {
    const blocker = draftReviewBlocker(draft, { userId, can: await reviewerCan(draft, capabilities), onlyApprover });
    // People stand or fall together; a register manager may approve only some of a list of assets.
    if (blocker && draft.kind === "EMPLOYEE") return stop(blocker);
    const result = blocker
      ? { ok: false as const, message: blocker }
      : await (draft.kind === "EMPLOYEE" ? approvePerson(draft, userId, audit, false) : approveAsset(draft, userId, audit, false)).catch((error: unknown) => {
          console.error("[drafts] list entry failed:", error);
          return { ok: false as const, message: "It could not be created." };
        });
    if (result.ok) approved += 1;
    else failed.push({ id: draft.id, title: draft.title, message: result.message });
  }
  const { kind, createdByUserId, batchName, id: relatedId } = drafts[0]!;
  const left = (await prisma.recordDraft.count({ where })) - failed.length;
  if (approved > 0 && left <= 0 && createdByUserId !== userId) {
    await notifyWithPreferences({
      type: kind === "EMPLOYEE" ? "profile_changes" : "reminders",
      userIds: [createdByUserId],
      title: kind === "EMPLOYEE" ? "Your import was reviewed" : "Your list was reviewed",
      message: `${kind === "EMPLOYEE" ? `The people in "${batchName ?? "your file"}"` : "The assets in your list"} were approved.${failed.length + skipIds.length > 0 ? " Some still need attention." : ""}`,
      actionUrl: DRAFT_HOME[kind],
      relatedType: "RecordDraft",
      relatedId,
    }).catch((error) => console.error("[drafts] notify failed:", error));
  }
  revalidatePath(kind === "EMPLOYEE" ? "/people" : "/assets");
  revalidatePath(DRAFT_PATH[kind]);
  return { ok: true, message: "", approved, left: Math.max(0, left), failed };
}

/** Takes back an import nobody has approved yet. People already created stay. */
export async function discardDraftBatch(batchId: string): Promise<{ ok: boolean; message: string }> {
  const capabilities = await getUserCapabilities();
  if (!capabilities || typeof batchId !== "string") return { ok: false, message: "Sign in again to continue." };
  const result = await prisma.recordDraft.updateMany({
    where: { batchId, createdByUserId: capabilities.userId, status: { in: ["SUBMITTED", "RETURNED"] } },
    data: { status: "DISCARDED", decidedAt: new Date() },
  });
  if (result.count === 0) return { ok: false, message: "Nothing in this list can be discarded." };
  revalidatePath(DRAFT_PATH.EMPLOYEE);
  revalidatePath(DRAFT_PATH.ASSET);
  return { ok: true, message: `${result.count} ${result.count === 1 ? "entry" : "entries"} discarded.` };
}

/** Saves an unfinished entry as it is typed. Only its author sees it. */
export async function saveUnsentPerson(draftId: string | null, fields: [string, string][]): Promise<{ ok: true; id: string } | { ok: false; message: string }> {
  const session = await requireActor(...DRAFT_PERMISSIONS.EMPLOYEE.submit);
  if (!session.ok) return { ok: false, message: session.message };
  const organizationId = await getSessionOrganizationId();
  if (!organizationId || !Array.isArray(fields) || fields.length > 200 || fields.some((f) => !Array.isArray(f) || typeof f[0] !== "string" || typeof f[1] !== "string" || f[1].length > 5000)) {
    return { ok: false, message: "It could not be saved." };
  }
  const payload = formDataToPayload(fields);
  delete payload.draftKind;
  const data = { payload: payload as Prisma.InputJsonValue, title: draftTitle("EMPLOYEE", payload) };
  if (draftId) {
    const saved = await prisma.recordDraft.updateMany({
      where: { id: String(draftId), organizationId, kind: "EMPLOYEE", createdByUserId: session.actor.userId, status: { in: ["DRAFT", "RETURNED"] } },
      data,
    });
    return saved.count === 1 ? { ok: true, id: draftId } : { ok: false, message: "This entry was already sent or discarded." };
  }
  const created = await prisma.recordDraft.create({ data: { ...data, organizationId, kind: "EMPLOYEE", status: "DRAFT", createdByUserId: session.actor.userId } });
  return { ok: true, id: created.id };
}

export type PersonMatch = { kind: "HERE" | "LEFT" | "WAITING"; message: string; href: string | null };

/** Asked while the entry is being filled in, before anyone types the rest twice. */
export async function findPersonMatch(draftId: string | null, fields: [string, string][]): Promise<PersonMatch | null> {
  const session = await requireActor(...DRAFT_PERMISSIONS.EMPLOYEE.submit);
  const organizationId = session.ok ? await getSessionOrganizationId() : null;
  if (!session.ok || !organizationId || !Array.isArray(fields) || fields.length > 200) return null;
  const payload = formDataToPayload(fields.filter((f) => Array.isArray(f) && typeof f[0] === "string"));
  const hr = session.actor.can("people.manage");
  const onFile = await findPersonOnFile(organizationId, payload);
  if (onFile) {
    return { kind: "HERE", message: hr ? `${onFile.name} (${onFile.employeeNumber}) is already on file.` : "This person is already on file. Ask HR to change their details.", href: hr ? `/people/employees/${onFile.id}` : null };
  }
  const left = await findLeaverOnFile(organizationId, payload);
  if (left) {
    return { kind: "LEFT", message: hr ? `${left.name} (${left.employeeNumber}) worked here before.` : "This person may have worked here before. Ask HR to enter them.", href: hr ? `/people/employees/new?returning=${left.id}` : null };
  }
  const [waiting] = await findOpenPersonDrafts(organizationId, payload, draftId, prisma);
  return waiting ? { kind: "WAITING", message: `${waiting.title} has already been entered and is not decided yet.`, href: DRAFT_HOME.EMPLOYEE } : null;
}

/** Approve: creates the record, as the reviewer. */
export async function approveRecordDraft(_previous: DraftFormState, formData: FormData): Promise<DraftFormState> {
  const capabilities = await getUserCapabilities();
  if (!capabilities) return { status: "error", message: "Sign in again to continue." };
  const organizationId = await getSessionOrganizationId();
  const id = String(formData.get("draftId") ?? "");
  const draft = await prisma.recordDraft.findFirst({ where: { id, organizationId: organizationId ?? "" } });
  if (!draft) return { status: "error", message: "We couldn't find this draft. It may have been deleted — refresh the page." };
  const blocker = draftReviewBlocker(draft, {
    userId: capabilities.userId,
    can: await reviewerCan(draft, capabilities),
    onlyApprover: draft.kind === "EMPLOYEE" && draft.createdByUserId === capabilities.userId && (await isOnlyPeopleApprover(draft.organizationId, capabilities.userId)),
  });
  if (blocker) return { status: "error", message: blocker };
  if (draft.kind === "EMPLOYEE") {
    const result = await approvePerson(draft, capabilities.userId, await getAuditRequestMetadata(formData));
    if (!result.ok) return { status: "error", message: result.message };
    revalidatePath("/people");
    revalidatePath(DRAFT_PATH.EMPLOYEE);
    redirect(result.href);
  }

  const result = await approveAsset(draft, capabilities.userId, await getAuditRequestMetadata(formData));
  if (!result.ok) return { status: "error", message: result.message };
  revalidatePath(DRAFT_PATH.ASSET);
  redirect(result.href);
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
  if (!draft) return { status: "error", message: "We couldn't find this draft. It may have been deleted — refresh the page." };
  const blocker = draftReviewBlocker(draft, { userId: capabilities.userId, can: await reviewerCan(draft, capabilities) });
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
  revalidatePath(DRAFT_PATH[draft.kind]);
  return { status: "success", message: "Returned with your note." };
}

/** The person who entered it discards their own waiting or returned draft. */
export async function discardRecordDraft(_previous: DraftFormState, formData: FormData): Promise<DraftFormState> {
  const capabilities = await getUserCapabilities();
  if (!capabilities) return { status: "error", message: "Sign in again to continue." };
  const id = String(formData.get("draftId") ?? "");
  const draft = await prisma.recordDraft.findFirst({ where: { id, createdByUserId: capabilities.userId } });
  if (!draft) return { status: "error", message: "Only the person who entered a draft can discard it." };
  if (draft.status === "DRAFT") {
    // Never sent, so nobody else has seen it and there is nothing to keep.
    await prisma.recordDraft.deleteMany({ where: { id, createdByUserId: capabilities.userId, status: "DRAFT" } });
    revalidatePath(DRAFT_PATH[draft.kind]);
    return { status: "success", message: "Entry discarded." };
  }
  const result = await prisma.recordDraft.updateMany({
    where: { id, createdByUserId: capabilities.userId, status: { in: ["SUBMITTED", "RETURNED"] } },
    data: { status: "DISCARDED", decidedAt: new Date() },
  });
  if (result.count !== 1) return { status: "error", message: "This draft can no longer be discarded." };
  revalidatePath(DRAFT_PATH[draft.kind]);
  return { status: "success", message: "Draft discarded." };
}

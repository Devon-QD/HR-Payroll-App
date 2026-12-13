/**
 * A leaver's equipment, kept in step with the Asset Register. Whoever gives
 * or takes equipment, and whoever closes the exit, wait for each other on one
 * lock per person, so nothing can be issued past the final check.
 */
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import type { AuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { ConcurrentChangeError, lockAdvisoryXact } from "@/src/lib/db-concurrency";
import { assetDisplayName } from "@/src/modules/assets/lib/employee-assigned-asset";
import { EXCEPTION_LABEL, isOutstanding, nextExitState, type ExceptionKind, type ExitItemState, type RegisterView } from "@/src/modules/assets/lib/exit-assets";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";

type Tx = Prisma.TransactionClient;
/** The plain client fits here too. Not a union: checking that takes gigabytes. */
type Db = Prisma.TransactionClient;
export type ExitCaseRef = { id: string; organizationId: string; employeeId: string; openedAt: Date };
type Row = Prisma.ExitAssetItemGetPayload<object>;
export type ExitAsset = Omit<Row, "state" | "id" | "addedAt" | "announcedAt" | "timesReopened"> & { id: string | null; state: ExitItemState; reopened: boolean };

const person = { select: { firstName: true, lastName: true, preferredName: true } } as const;
const SELECT = {
  id: true, assetNumber: true, assetTag: true, manufacturer: true, modelName: true, category: true, condition: true, status: true, archivedAt: true, assignedEmployeeId: true,
  assignedEmployee: person, location: { select: { name: true } },
  assignments: { where: { returnedAt: null }, orderBy: { assignedAt: "desc" }, take: 1, select: { createdAt: true, locationId: true, location: { select: { name: true } } } },
} as const satisfies Prisma.AssetSelect;

/** The list as it should read now. Reads only. */
export async function readExitAssets(db: Db, of: ExitCaseRef): Promise<ExitAsset[]> {
  const items = await db.exitAssetItem.findMany({ where: { caseId: of.id }, orderBy: [{ atStart: "desc" }, { assetNumber: "asc" }] });
  const assets = await db.asset.findMany({
    where: { organizationId: of.organizationId, OR: [{ assignedEmployeeId: of.employeeId, archivedAt: null }, { id: { in: items.map((i) => i.assetId) } }] },
    select: SELECT, orderBy: { assetNumber: "asc" },
  });
  const byId = new Map(assets.map((a) => [a.id, a]));
  const view = (id: string): RegisterView => {
    const a = byId.get(id);
    if (!a || a.archivedAt) return null;
    const held = a.assignedEmployeeId === of.employeeId;
    const who = a.assignedEmployee;
    return { held, status: a.status, holder: !held && who ? `${who.preferredName?.trim() || who.firstName} ${who.lastName}`.trim() : null, place: a.assignments[0]?.location?.name ?? null };
  };
  const known = items.map((item): ExitAsset => {
    const { state, outcome, reopened } = nextExitState(item.state as ExitItemState, view(item.assetId));
    const since = byId.get(item.assetId)?.assignments[0]?.createdAt;
    return {
      ...item, state, reopened,
      outcome: state === item.state ? (state === "CLEARED" ? item.outcome : (outcome ?? item.outcome)) : outcome,
      ...(reopened ? { heldSince: since ?? new Date(), clearedAt: null, exceptionKind: null, exceptionReason: null, exceptionByUserId: null, exceptionAt: null } : {}),
    };
  });
  const listed = new Set(items.map((i) => i.assetId));
  const added = assets.filter((a) => !listed.has(a.id)).map((a): ExitAsset => {
    const heldSince = a.assignments[0]?.createdAt ?? of.openedAt;
    return {
      id: null, caseId: of.id, assetId: a.id, assetNumber: a.assetTag?.trim() || a.assetNumber, name: assetDisplayName(a), category: a.category, conditionAtStart: a.condition,
      atStart: heldSince <= of.openedAt, heldSince, state: "OPEN", outcome: null, clearedAt: null, reopened: false,
      exceptionKind: null, exceptionReason: null, exceptionByUserId: null, exceptionAt: null,
    };
  });
  return [...known, ...added];
}

export const lockExitAssets = (tx: Tx, employeeId: string) => lockAdvisoryXact(tx, "exit-assets", employeeId);

/** Bring the stored list up to date. Safe to run as often as you like. */
export async function syncExitAssets(tx: Tx, of: ExitCaseRef): Promise<ExitAsset[]> {
  await lockExitAssets(tx, of.employeeId);
  const before = new Map((await tx.exitAssetItem.findMany({ where: { caseId: of.id } })).map((i) => [i.id, i]));
  const now = await readExitAssets(tx, of);
  for (const item of now) {
    const { id, reopened, ...data } = item;
    if (!id) {
      await tx.exitAssetItem.create({ data: { ...data, announcedAt: item.atStart ? new Date() : null } });
      await log(tx, of, item, "ADD", item.atStart ? `Holds ${item.assetNumber} as the exit starts.` : `${item.assetNumber} was given to them after the exit started.`);
    } else if (before.get(id)!.state !== item.state) {
      await tx.exitAssetItem.update({
        where: { id },
        data: {
          state: item.state, outcome: item.outcome, clearedAt: item.state === "CLEARED" ? new Date() : null,
          ...(reopened ? { heldSince: item.heldSince, timesReopened: { increment: 1 }, announcedAt: null, exceptionKind: null, exceptionReason: null, exceptionByUserId: null, exceptionAt: null } : {}),
        },
      });
      await log(tx, of, item, reopened ? "REOPEN" : "SETTLE", reopened ? `${item.assetNumber} was given back to them, so it is needed again.` : `${item.assetNumber}: ${item.outcome ?? "still with them"}.`);
    }
  }
  return now;
}

function log(tx: Tx, of: ExitCaseRef, item: Pick<ExitAsset, "assetId" | "state" | "outcome" | "conditionAtStart">, action: string, description: string) {
  return recordAuditEvent(tx, {
    userId: null, organizationId: of.organizationId, moduleKey: "hr", action, entityType: "EmployeeOffboardingCase", entityId: of.id, description, oldValues: null,
    newValues: { assetId: item.assetId, state: item.state, outcome: item.outcome, conditionAtStart: item.conditionAtStart },
  });
}

/**
 * Call inside the transaction that gives equipment to a person, after saving
 * it. Somebody leaving gets it on their list; somebody whose exit is finished
 * cannot be given anything until they are brought back.
 */
export async function receiveWhileLeaving(tx: Tx, organizationId: string, employeeId: string): Promise<void> {
  await lockExitAssets(tx, employeeId);
  const last = await tx.employeeOffboardingCase.findFirst({
    where: { organizationId, employeeId, status: { in: ["OPEN", "CLEARED", "COMPLETED"] } }, orderBy: { openedAt: "desc" },
    select: { id: true, organizationId: true, employeeId: true, openedAt: true, status: true, completedAt: true },
  });
  if (!last) return;
  if (last.status !== "COMPLETED") {
    await syncExitAssets(tx, last);
    return;
  }
  const back = await tx.employee.count({
    where: {
      id: employeeId,
      OR: [
        { contracts: { some: { isCurrent: true, status: "ACTIVE" } } },
        { previousPeriods: { some: { createdAt: { gte: last.completedAt ?? last.openedAt } } } },
        { onboardingCases: { some: { openedAt: { gte: last.completedAt ?? last.openedAt } } } },
      ],
    },
  });
  if (back === 0) throw new ConcurrentChangeError("Their exit is finished, so they can't be given equipment. Bring them back in People first.");
}

export type ExitAssetActor = { userId: string; employeeId: string | null; organizationId: string; audit?: Partial<AuditRequestMetadata> };
type Result = { ok: true; message: string; caseId: string } | { ok: false; message: string };

/**
 * Let one item go unreturned, or undo that. The caller has checked the
 * equipment permission. It changes the list only: the register still shows
 * who has the item, and nothing is taken from anybody's pay.
 */
export async function setExitException(actor: ExitAssetActor, input: { itemId: string; kind: ExceptionKind | null; reason: string }): Promise<Result> {
  return prisma.$transaction(async (tx): Promise<Result> => {
    const found = await tx.exitAssetItem.findFirst({
      where: { id: input.itemId, case: { organizationId: actor.organizationId, status: { in: ["OPEN", "CLEARED"] } } },
      select: { case: { select: { id: true, organizationId: true, employeeId: true, openedAt: true } } },
    });
    if (!found) return { ok: false, message: "That item was not found, or the exit is closed." };
    if (found.case.employeeId === actor.employeeId) return { ok: false, message: "This is your own exit, so someone else has to decide this." };
    if (input.reason.length < 5) return { ok: false, message: "Give the reason." };
    await syncExitAssets(tx, found.case);
    const item = await tx.exitAssetItem.findUniqueOrThrow({ where: { id: input.itemId } });
    if (input.kind ? !isOutstanding(item.state) : item.state !== "EXCEPTION") return { ok: false, message: "This item has changed. Refresh to see where it stands." };
    await tx.exitAssetItem.update({
      where: { id: item.id },
      data: input.kind
        ? { state: "EXCEPTION", exceptionKind: input.kind, exceptionReason: input.reason, exceptionByUserId: actor.userId, exceptionAt: new Date() }
        : { state: "OPEN", outcome: null, exceptionKind: null, exceptionReason: null, exceptionByUserId: null, exceptionAt: null },
    });
    await recordAuditEvent(tx, {
      userId: actor.userId, organizationId: actor.organizationId, moduleKey: "assets", action: input.kind ? "EXCEPTION" : "EXCEPTION_ENDED", entityType: "EmployeeOffboardingCase", entityId: found.case.id,
      description: input.kind ? `Exception for ${item.assetNumber}: ${EXCEPTION_LABEL[input.kind]}. ${input.reason}` : `Ended the exception for ${item.assetNumber}. ${input.reason}`,
      oldValues: { assetId: item.assetId, state: item.state, kind: item.exceptionKind, reason: item.exceptionReason }, newValues: { kind: input.kind, reason: input.reason }, ...actor.audit,
    });
    // The register has the last word on where it now stands.
    await syncExitAssets(tx, found.case);
    return { ok: true, message: input.kind ? "Exception saved. Your name and reason are kept." : "The exception was ended.", caseId: found.case.id };
  });
}

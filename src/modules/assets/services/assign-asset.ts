import "server-only";

import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { ConcurrentChangeError, isUniqueConstraintError } from "@/src/lib/db-concurrency";
import type { AssetAction } from "@/src/modules/assets/authz/asset-actions";
import type { AssetAccess } from "@/src/modules/assets/authz/get-asset-access";
import { CUSTODY_CHANGED_MESSAGE, lockAssetCustody, pairedChildAssignRefusal } from "@/src/modules/assets/lib/asset-custody";
import { parseAssetAssignmentType, type parseAssetCondition } from "@/src/modules/assets/lib/asset-enums";
import { listChildAssets } from "@/src/modules/assets/lib/asset-kit";
import { assignSetAsideRefusal } from "@/src/modules/assets/lib/set-aside";
import { receiveWhileLeaving } from "@/src/modules/assets/services/exit-assets";
import type { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import type { DatePrecision } from "@/src/modules/assets/lib/asset-certainty";
import { openRepair, OUT_FOR_REPAIR } from "@/src/modules/assets/services/repairs";
import { noteAssetMove } from "@/src/modules/assets/lib/asset-place";

type Tx = Prisma.TransactionClient;

/** Writes in the caller's transaction when there is one, else in its own. A caller must throw on a refusal, so all is undone. */
export function inTx<T>(tx: Tx | undefined, write: (tx: Tx) => Promise<T>): Promise<T> {
  return tx ? write(tx) : prisma.$transaction(write);
}

/** Out-of-scope assets look exactly like missing ones. */
export const ASSET_NOT_FOUND = "We couldn't find this asset. It may have been deleted — refresh the page.";

export const KIT_OUT_OF_SCOPE_MESSAGE = "An item paired with this asset is outside your asset access. Ask an asset administrator.";

/** One asset by id, inside the actor's scope for the action. */
export function scopedAssetWhere(access: AssetAccess, action: AssetAction, assetId: string, organizationId: string): Prisma.AssetWhereInput {
  return { AND: [{ id: assetId, organizationId, archivedAt: null }, access.where(action)] };
}

/**
 * Kit children move with their parent, so the actor needs the action on
 * every child too — otherwise a parent in scope could carry an out-of-scope
 * child along.
 */
export async function kitChildrenInScope(access: AssetAccess, action: AssetAction, assetId: string, organizationId: string, db: Tx = prisma): Promise<boolean> {
  if (access.canEverywhere(action)) return true;
  const outside = await db.asset.count({
    where: { parentAssetId: assetId, organizationId, archivedAt: null, NOT: access.where(action) },
  });
  return outside === 0;
}

function toDateOnlyIso(value: Date): string {
  return value.toISOString().slice(0, 10);
}

export type AssignAssetInput = {
  organizationId: string;
  access: AssetAccess;
  actorUserId: string;
  assetId: string;
  assigneeKind: "employee" | "location";
  employeeId: string | null;
  locationId: string | null;
  notes: string | null;
  conditionAtIssue?: ReturnType<typeof parseAssetCondition>;
  assignedAt: Date;
  originalAssignedOn: Date | null;
  originalAssignedPrecision: DatePrecision | null;
  expectedReturnAt: Date | null;
  /** When the current holder's custody ends; defaults to assignedAt. */
  previousReturnedAt: Date | null;
  /** Raw assignment type from the form (ISSUE, LOAN, OFFICE…). */
  assignmentType: string;
  /** Undefined leaves the responsible department as it is; null clears it. */
  responsibleDepartmentId?: string | null;
  /** The counter ticket it goes out on. */
  handoutId?: string | null;
  audit: Awaited<ReturnType<typeof getAuditRequestMetadata>>;
};

export type AssignAssetResult = { ok: true; previousEmployeeId: string | null; assetNumber: string } | { ok: false; message: string };

/**
 * Give one asset (and its paired items) to a person or an office. Shared by
 * the asset page and Deploy, so both apply the same scope, set-aside,
 * transfer and date rules.
 */
export async function assignAssetCustody(input: AssignAssetInput, outer?: Tx): Promise<AssignAssetResult> {
  const db: Tx = outer ?? prisma;
  const { organizationId, access, assetId, assigneeKind, employeeId, locationId, notes, conditionAtIssue, assignedAt, expectedReturnAt } = input;
  const previousReturnedAt = input.previousReturnedAt ?? assignedAt;

  if (assigneeKind === "employee" && !employeeId) return { ok: false, message: "Select an employee to assign this asset to." };
  if (assigneeKind === "location" && !locationId) return { ok: false, message: "Select a location / office to assign this asset to." };

  const asset = await db.asset.findFirst({ where: scopedAssetWhere(access, "assign", assetId, organizationId) });
  if (!asset) return { ok: false, message: ASSET_NOT_FOUND };

  // Assigning to an office moves the asset there: needs assign on both sides.
  if (
    assigneeKind === "location" &&
    !access.canMove("assign", asset, {
      category: asset.category,
      locationId,
      categoryDefinitionId: asset.categoryDefinitionId,
      responsibleDepartmentId: asset.responsibleDepartmentId,
    })
  ) {
    return { ok: false, message: "Your asset access does not cover that location." };
  }

  // A new responsible department changes who looks after it: an edit, checked on both sides.
  const departmentId = input.responsibleDepartmentId;
  const changesDepartment = departmentId !== undefined && departmentId !== asset.responsibleDepartmentId;
  if (changesDepartment) {
    if (departmentId) {
      const found = await db.department.count({ where: { id: departmentId, organizationId, isActive: true } });
      if (!found) return { ok: false, message: "Choose a department from the list." };
    }
    const after = {
      category: asset.category,
      locationId: assigneeKind === "location" ? locationId : asset.locationId,
      categoryDefinitionId: asset.categoryDefinitionId,
      responsibleDepartmentId: departmentId ?? null,
    };
    if (!access.canMove("edit", asset, after)) return { ok: false, message: "Your asset access does not cover that department." };
  }

  if (!(await kitChildrenInScope(access, "assign", assetId, organizationId, db))) {
    return { ok: false, message: KIT_OUT_OF_SCOPE_MESSAGE };
  }

  const pairedRefusal = pairedChildAssignRefusal(asset);
  if (pairedRefusal) return { ok: false, message: pairedRefusal };

  const keptFor = asset.setAsideForEmployeeId
    ? await db.employee.findUnique({ where: { id: asset.setAsideForEmployeeId }, select: { firstName: true, lastName: true, preferredName: true } })
    : null;
  const keptRefusal = assignSetAsideRefusal(asset, { kind: assigneeKind, employeeId }, keptFor ? `${keptFor.preferredName?.trim() || keptFor.firstName} ${keptFor.lastName}` : null);
  if (keptRefusal) return { ok: false, message: keptRefusal };

  if (asset.status === "RETIRED" || asset.status === "LOST" || asset.status === "STOLEN") {
    return { ok: false, message: `This asset is ${asset.status.toLowerCase()} and cannot be assigned.` };
  }
  if (asset.status === "IN_REPAIR" && (await openRepair(db, asset.id))) {
    return { ok: false, message: OUT_FOR_REPAIR };
  }
  if (asset.status === "AWAITING_CHECK") {
    return { ok: false, message: "This asset is waiting to be checked. Edit it and set it to Available once it is ready to issue." };
  }

  if (assigneeKind === "employee") {
    const employee = await db.employee.findFirst({ where: { id: employeeId!, organizationId, isArchived: false }, select: { id: true } });
    if (!employee) return { ok: false, message: "We couldn't find this employee. Their record may have been deleted — refresh the page." };
  } else {
    const location = await db.location.findFirst({ where: { id: locationId!, organizationId, status: "ACTIVE" }, select: { id: true } });
    if (!location) return { ok: false, message: "We couldn't find the location you chose. It may have been removed — refresh the page and choose again." };
  }

  const openAssignment = await db.assetAssignment.findFirst({
    where: { assetId, organizationId, returnedAt: null },
    select: { id: true, assignedAt: true, employeeId: true, locationId: true },
  });
  if (openAssignment && previousReturnedAt < openAssignment.assignedAt) {
    return { ok: false, message: "The previous return date cannot be before that assignment started." };
  }
  if (openAssignment && assignedAt < previousReturnedAt) {
    return { ok: false, message: "The new assignment date cannot be before the previous custody ended." };
  }

  const wasAssigned = Boolean(asset.assignedEmployeeId) || asset.status === "ASSIGNED";
  const changingCustodian =
    assigneeKind === "employee" ? asset.assignedEmployeeId !== employeeId : asset.locationId !== locationId || Boolean(asset.assignedEmployeeId);

  const assignmentTypeParsed = parseAssetAssignmentType(input.assignmentType);
  const effectiveType =
    wasAssigned && changingCustodian
      ? ("TRANSFER" as const)
      : assigneeKind === "location"
        ? (assignmentTypeParsed ?? "OFFICE")
        : (assignmentTypeParsed ?? "ISSUE");

  if (effectiveType === "TRANSFER" && !access.canOn("transfer", asset)) {
    return { ok: false, message: "This asset is already assigned. Transferring it needs transfer access." };
  }

  // expectedReturnAt: required for LOAN; optional otherwise. Metrics/jobs read open rows.
  if (effectiveType === "LOAN" && !expectedReturnAt) return { ok: false, message: "Enter the expected return date for a loan." };
  if (expectedReturnAt && expectedReturnAt < assignedAt) return { ok: false, message: "Expected return cannot be before the assignment date." };

  try {
    await inTx(outer, async (tx) => {
      await noteAssetMove(tx, input.actorUserId, "CUSTODY");
      await lockAssetCustody(tx, asset);
      const children = await listChildAssets(tx, assetId, organizationId);
      const targets = [
        { id: asset.id, assetNumber: asset.assetNumber, condition: asset.condition, locationId: asset.locationId },
        ...children.map((child) => ({ id: child.id, assetNumber: child.assetNumber, condition: child.condition, locationId: child.locationId })),
      ];

      for (const target of targets) {
        const open = await tx.assetAssignment.findFirst({
          where: { assetId: target.id, organizationId, returnedAt: null },
          select: { id: true, assignedAt: true },
        });

        if (open) {
          if (previousReturnedAt < open.assignedAt) throw new Error("PREVIOUS_RETURN_BEFORE_ASSIGN");
          if (assignedAt < previousReturnedAt) throw new Error("ASSIGN_BEFORE_PREVIOUS_RETURN");
          await tx.assetAssignment.update({ where: { id: open.id }, data: { returnedAt: previousReturnedAt, returnedByUserId: input.actorUserId } });
        }

        await tx.assetAssignment.create({
          data: {
            organizationId,
            assetId: target.id,
            employeeId: assigneeKind === "employee" ? employeeId : null,
            locationId: assigneeKind === "location" ? locationId : null,
            assignmentType: effectiveType,
            assignedAt,
            originalAssignedOn: input.originalAssignedOn,
            originalAssignedPrecision: input.originalAssignedPrecision,
            expectedReturnAt,
            notes:
              target.id === assetId
                ? notes
                : notes
                  ? `${notes} (moved with parent ${asset.assetNumber})`
                  : `Moved with parent ${asset.assetNumber}`,
            conditionAtIssue,
            assignedByUserId: input.actorUserId,
            handoutId: input.handoutId ?? null,
          },
        });

        await tx.asset.update({
          where: { id: target.id },
          data: {
            assignedEmployeeId: assigneeKind === "employee" ? employeeId : null,
            locationId: assigneeKind === "location" ? locationId : target.locationId,
            status: "ASSIGNED",
            condition: conditionAtIssue ?? target.condition,
            // Given to the person it was kept for: it is no longer set aside.
            setAsideForEmployeeId: null,
            setAsideAt: null,
            setAsideByUserId: null,
            ...(changesDepartment && target.id === asset.id ? { responsibleDepartmentId: departmentId ?? null } : {}),
          },
        });
      }
      if (assigneeKind === "employee" && employeeId) {
        await receiveWhileLeaving(tx, organizationId, employeeId);
      }

      const paired = children.length ? ` (with ${children.length} paired item${children.length === 1 ? "" : "s"})` : "";
      await tx.auditEvent.create({
        data: {
          userId: input.actorUserId,
          organizationId,
          moduleKey: "assets",
          action: "ASSET_ASSIGNED",
          entityType: "Asset",
          entityId: assetId,
          description:
            assigneeKind === "employee"
              ? `Assigned ${asset.assetNumber} to employee ${employeeId} on ${toDateOnlyIso(assignedAt)}${paired}.`
              : `Assigned ${asset.assetNumber} to location ${locationId} on ${toDateOnlyIso(assignedAt)}${paired}.`,
          ...(changesDepartment ? { oldValues: { responsibleDepartmentId: asset.responsibleDepartmentId } } : {}),
          newValues: {
            assigneeKind,
            employeeId: assigneeKind === "employee" ? employeeId : null,
            locationId: assigneeKind === "location" ? locationId : null,
            assignmentType: effectiveType,
            assignedAt: toDateOnlyIso(assignedAt),
            expectedReturnAt: expectedReturnAt ? toDateOnlyIso(expectedReturnAt) : null,
            childAssetIds: children.map((child) => child.id),
            ...(changesDepartment ? { responsibleDepartmentId: departmentId ?? null } : {}),
          },
          ...input.audit,
        },
      });
    });
  } catch (error) {
    if (error instanceof ConcurrentChangeError) return { ok: false, message: error.message };
    // The database keeps one open assignment per asset; a second at once lands here.
    if (isUniqueConstraintError(error)) {
      return { ok: false, message: CUSTODY_CHANGED_MESSAGE };
    }
    if (error instanceof Error) {
      if (error.message === "PREVIOUS_RETURN_BEFORE_ASSIGN") {
        return { ok: false, message: "The previous return date cannot be before an open assignment started (including a paired item)." };
      }
      if (error.message === "ASSIGN_BEFORE_PREVIOUS_RETURN") {
        return { ok: false, message: "The new assignment date cannot be before previous custody ended (including a paired item)." };
      }
    }
    throw error;
  }

  return { ok: true, previousEmployeeId: asset.assignedEmployeeId, assetNumber: asset.assetNumber };
}

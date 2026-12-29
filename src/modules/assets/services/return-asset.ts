import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import type { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { ConcurrentChangeError } from "@/src/lib/db-concurrency";
import type { AssetAccess } from "@/src/modules/assets/authz/get-asset-access";
import { lockAssetCustody } from "@/src/modules/assets/lib/asset-custody";
import type { parseAssetCondition } from "@/src/modules/assets/lib/asset-enums";
import { listChildAssets } from "@/src/modules/assets/lib/asset-kit";
import { noteAssetMove } from "@/src/modules/assets/lib/asset-place";
import { ASSET_NOT_FOUND, inTx, KIT_OUT_OF_SCOPE_MESSAGE, kitChildrenInScope, scopedAssetWhere } from "@/src/modules/assets/services/assign-asset";
import { openRepair } from "@/src/modules/assets/services/repairs";
import { recordDisposal } from "@/src/modules/assets/services/asset-disposal";

const toDateOnlyIso = (value: Date) => value.toISOString().slice(0, 10);

export type AssetReturnNextStatus = "AVAILABLE" | "AWAITING_CHECK" | "IN_REPAIR" | "RETIRED";

export type ExecuteAssetReturnInput = {
  organizationId: string;
  assetId: string;
  actorUserId: string;
  returnedAt: Date;
  conditionAtReturn?: ReturnType<typeof parseAssetCondition>;
  nextStatus: AssetReturnNextStatus;
  /** Kept beside what was said when it was given out. */
  notes: string | null;
  /** Where it goes now. Left out: a person's item stays recorded where it was; an office item has no place until one is chosen. */
  toLocationId?: string | null;
  audit: Awaited<ReturnType<typeof getAuditRequestMetadata>>;
  /** When set, asset must currently be assigned to this employee. */
  expectedEmployeeId?: string | null;
  access: AssetAccess;
};

export type ExecuteAssetReturnResult =
  | {
      ok: true;
      previousEmployeeId: string | null;
      assetNumber: string;
    }
  | { ok: false; message: string };

/**
 * Shared custody return / check-in used by Assets UI and offboarding modal.
 * Closes open assignment(s), clears assignee, updates register status/condition,
 * writes ASSET_RETURNED audit (paired children return with parent).
 */
export async function executeAssetReturn(
  input: ExecuteAssetReturnInput,
  outer?: Prisma.TransactionClient,
): Promise<ExecuteAssetReturnResult> {
  const db: Prisma.TransactionClient = outer ?? prisma;
  const {
    organizationId,
    assetId,
    actorUserId,
    returnedAt,
    conditionAtReturn,
    notes,
    audit,
    expectedEmployeeId,
    access,
  } = input;
  const toLocationId = input.toLocationId || null;

  const asset = await db.asset.findFirst({
    where: scopedAssetWhere(access, "assign", assetId, organizationId),
  });

  if (!asset) {
    return { ok: false, message: ASSET_NOT_FOUND };
  }

  if (!(await kitChildrenInScope(access, "assign", assetId, organizationId, db))) {
    return { ok: false, message: KIT_OUT_OF_SCOPE_MESSAGE };
  }

  if (
    expectedEmployeeId &&
    asset.assignedEmployeeId !== expectedEmployeeId
  ) {
    return {
      ok: false,
      message: "This asset is not currently assigned to that employee.",
    };
  }

  const openAssignment = await db.assetAssignment.findFirst({
    where: {
      assetId,
      organizationId,
      returnedAt: null,
    },
    select: {
      id: true,
      assignedAt: true,
      employeeId: true,
      locationId: true,
    },
  });

  if (!openAssignment) {
    return {
      ok: false,
      message: "Nobody has this asset, so there is nothing to take back. Refresh the page.",
    };
  }

  if (
    expectedEmployeeId &&
    openAssignment.employeeId !== expectedEmployeeId
  ) {
    return {
      ok: false,
      message: "This asset is not currently assigned to that employee.",
    };
  }

  if (returnedAt < openAssignment.assignedAt) {
    return {
      ok: false,
      message: "The return date cannot be before the assignment date.",
    };
  }

  if (toLocationId) {
    const place = await db.location.findFirst({ where: { id: toLocationId, organizationId, status: "ACTIVE" }, select: { id: true } });
    if (!place) {
      return { ok: false, message: "We couldn't find the place you chose. It may have been removed. Refresh the page and choose again." };
    }
    // Putting it somewhere moves it: the same rule as giving it to an office.
    const paired = asset.parentAssetId ? [] : await listChildAssets(db, assetId, organizationId);
    const moved = await db.asset.findMany({
      where: { id: { in: [asset.id, ...paired.map((child) => child.id)] } },
      select: { category: true, locationId: true, categoryDefinitionId: true, responsibleDepartmentId: true },
    });
    if (moved.some((row) => !access.canMove("assign", row, { ...row, locationId: toLocationId }))) {
      return { ok: false, message: "Your asset access does not cover that place. Choose another one." };
    }
  }

  // A repairer still has it: it leaves the person's name, and stays in repair until it is back.
  const atRepairer = input.nextStatus !== "RETIRED" && asset.status === "IN_REPAIR" && (await openRepair(db, asset.id)) !== null;
  const nextStatus: AssetReturnNextStatus = atRepairer ? "IN_REPAIR" : input.nextStatus;

  const previousEmployeeId = asset.assignedEmployeeId;
  const wasOfficeAssignment =
    Boolean(openAssignment.locationId) && !openAssignment.employeeId;

  try {
    await inTx(outer, async (tx) => {
      await noteAssetMove(tx, actorUserId, "CUSTODY");
      await lockAssetCustody(tx, asset);
      const children = asset.parentAssetId
        ? []
        : await listChildAssets(tx, assetId, organizationId);
      const targets = [
        {
          id: asset.id,
          assetNumber: asset.assetNumber,
          condition: asset.condition,
        },
        ...children.map((child) => ({
          id: child.id,
          assetNumber: child.assetNumber,
          condition: child.condition,
        })),
      ];

      if (nextStatus === "RETIRED") {
        // Retired on its way back: no reason was asked for, so none is made up.
        await recordDisposal(tx, { organizationId, assetIds: targets.map((target) => target.id), status: "RETIRED", on: returnedAt, userId: actorUserId, details: { note: notes } });
      }

      for (const target of targets) {
        const open = await tx.assetAssignment.findFirst({
          where: {
            assetId: target.id,
            organizationId,
            returnedAt: null,
          },
          select: {
            id: true,
            assignedAt: true,
            employeeId: true,
            locationId: true,
          },
        });

        if (!open) {
          if (target.id === assetId) {
            throw new Error("NO_OPEN_ASSIGNMENT");
          }
          continue;
        }

        if (returnedAt < open.assignedAt) {
          throw new Error("RETURN_BEFORE_ASSIGN");
        }

        const targetWasOffice =
          Boolean(open.locationId) && !open.employeeId;

        await tx.assetAssignment.update({
          where: { id: open.id },
          data: {
            returnedAt,
            conditionAtReturn,
            returnedByUserId: actorUserId,
            returnNotes:
              target.id === assetId
                ? notes
                : notes
                  ? `${notes} (returned with parent ${asset.assetNumber})`
                  : `Returned with parent ${asset.assetNumber}`,
          },
        });

        await tx.asset.update({
          where: { id: target.id },
          data: {
            assignedEmployeeId: null,
            ...(toLocationId
              ? { locationId: toLocationId }
              : targetWasOffice || (target.id === assetId && wasOfficeAssignment)
                ? { locationId: null }
                : {}),
            // Only the item at the repairer stays in repair, not what is paired with it.
            status: target.id === assetId ? nextStatus : input.nextStatus,
            condition: conditionAtReturn ?? target.condition,
          },
        });
      }

      await tx.auditEvent.create({
        data: {
          userId: actorUserId,
          organizationId,
          moduleKey: "assets",
          action: "ASSET_RETURNED",
          entityType: "Asset",
          entityId: assetId,
          description: `Returned ${asset.assetNumber} on ${toDateOnlyIso(returnedAt)}; status ${nextStatus}${
            children.length
              ? ` (with ${children.length} paired item${children.length === 1 ? "" : "s"})`
              : ""
          }.`,
          newValues: {
            nextStatus,
            returnedAt: toDateOnlyIso(returnedAt),
            childAssetIds: children.map((child) => child.id),
            ...(toLocationId ? { locationId: toLocationId } : {}),
          },
          ...audit,
        },
      });
    });
  } catch (error) {
    if (error instanceof ConcurrentChangeError) {
      return { ok: false, message: error.message };
    }
    if (error instanceof Error) {
      if (error.message === "RETURN_BEFORE_ASSIGN") {
        return {
          ok: false,
          message:
            "The return date cannot be before an assignment started (including a paired item).",
        };
      }
      if (error.message === "NO_OPEN_ASSIGNMENT") {
        return {
          ok: false,
          message: "No open assignment was found to return.",
        };
      }
    }
    throw error;
  }

  return {
    ok: true,
    previousEmployeeId,
    assetNumber: asset.assetNumber,
  };
}

/**
 * A leaver's computer or phone holds their work, so it is not ready to issue
 * again until somebody says it was checked.
 */
export async function leaverEquipmentNeedsCheck(organizationId: string, assetId: string, db: Prisma.TransactionClient = prisma): Promise<boolean> {
  const count = await db.asset.count({
    where: {
      id: assetId,
      organizationId,
      category: { in: ["COMPUTER_EQUIPMENT", "MOBILE_DEVICES"] },
      assignedEmployee: { offboardingCases: { some: { status: { in: ["OPEN", "CLEARED"] } } } },
    },
  });
  return count > 0;
}

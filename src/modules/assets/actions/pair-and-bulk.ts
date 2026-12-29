"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { Prisma } from "@/generated/prisma/client";
import { assetIdentifierConflictMessage } from "@/src/modules/assets/lib/asset-identifier-conflict";

import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { formatSequenceReference } from "@/src/modules/admin/lib/numbering-sequence";
import { isFeatureEnabled } from "@/src/modules/admin/lib/feature-control";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { requireAssetActor } from "@/src/modules/assets/authz/get-asset-access";
import { getDefaultOrganizationId } from "@/src/modules/assets/data/get-assets";
import { getAssetAccess } from "@/src/modules/assets/authz/get-asset-access";
import { findSerialBatchMatches } from "@/src/modules/assets/data/find-identifier-matches";
import { settleModelNames } from "@/src/modules/assets/data/get-model-names";
import { batchSerialProblems, parseSerialLines } from "@/src/modules/assets/lib/serial-lines";
import { supplierIdFor } from "@/src/modules/inventory/services/supplier-link";
import {
  parseAssetCategory,
  parseAssetCondition,
  parseAssetType,
  type AssetCategoryValue,
  type AssetConditionValue,
  type AssetTypeValue,
} from "@/src/modules/assets/lib/asset-enums";
import { kitLabel } from "@/src/modules/assets/lib/asset-kit";
import {
  validateKitPair,
  validateKitUnpair,
} from "@/src/modules/assets/lib/kit-pair-rules";

import type { AssetFormState } from "@/src/modules/assets/actions/manage-asset";
import { allocateSystemReference } from "@/src/modules/numbering/services/numbering-service";
import { noteAssetMove } from "@/src/modules/assets/lib/asset-place";

const BULK_MAX = 100;

function textValue(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function nullableText(formData: FormData, key: string): string | null {
  const value = textValue(formData, key);
  return value.length > 0 ? value : null;
}

function parseOptionalDate(value: string | null): Date | null {
  if (!value) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return null;
  }
  return new Date(`${value}T00:00:00.000Z`);
}

function parseOptionalDecimal(value: string | null): Prisma.Decimal | null {
  if (!value) return null;
  if (!/^\d+(\.\d{1,2})?$/.test(value)) {
    return null;
  }
  return new Prisma.Decimal(value);
}


function revalidateAssetPaths(assetId?: string) {
  revalidatePath("/assets");
  revalidatePath("/assets/receive");
  if (assetId) {
    revalidatePath(`/assets/${assetId}`);
    revalidatePath(`/assets/${assetId}/edit`);
  }
}

async function allocateAssetNumber(
  organizationId: string,
  transaction: Prisma.TransactionClient,
): Promise<string> {
  return allocateSystemReference(transaction, {
    organizationId,
    sequenceCode: "ASSET",
    missingError: "ASSET_SEQUENCE_MISSING",
  });
}

export async function pairAsset(
  _previousState: AssetFormState,
  formData: FormData,
): Promise<AssetFormState> {
  if (!(await isFeatureEnabled("assets"))) {
    return { status: "error", message: "The Assets area is switched off for your organisation. Ask an administrator to switch it on in Settings." };
  }

  const actor = await requireAssetActor("edit");
  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }

  const parentAssetId = textValue(formData, "parentAssetId");
  const childAssetId = textValue(formData, "childAssetId");

  if (!parentAssetId || !childAssetId) {
    return {
      status: "error",
      message: "Select both a parent asset and a child to pair.",
    };
  }

  const organizationId = await getDefaultOrganizationId();
  if (!organizationId) {
    return { status: "error", message: "We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more. If it keeps happening, ask an administrator to check your account." };
  }

  const [parent, child] = await Promise.all([
    prisma.asset.findFirst({
      where: {
        AND: [{ id: parentAssetId, organizationId, archivedAt: null }, actor.access.where("edit")],
      },
      select: {
        id: true,
        assetNumber: true,
        parentAssetId: true,
        manufacturer: true,
        modelName: true,
        assetType: true,
      },
    }),
    prisma.asset.findFirst({
      where: {
        AND: [{ id: childAssetId, organizationId, archivedAt: null }, actor.access.where("edit")],
      },
      select: {
        id: true,
        assetNumber: true,
        parentAssetId: true,
        manufacturer: true,
        modelName: true,
        assetType: true,
        _count: { select: { childAssets: true } },
      },
    }),
  ]);

  if (!parent || !child) {
    return { status: "error", message: "We couldn't find one of the assets you chose. It may have been removed — refresh the page and choose again." };
  }

  const pairRefusal = validateKitPair(parent, {
    id: child.id,
    parentAssetId: child.parentAssetId,
    childCount: child._count.childAssets,
  });
  if (pairRefusal) {
    return { status: "error", message: pairRefusal };
  }

  const audit = await getAuditRequestMetadata(formData);

  await prisma.$transaction(async (tx) => {
    await tx.asset.update({
      where: { id: child.id },
      data: { parentAssetId: parent.id },
    });

    await tx.auditEvent.create({
      data: {
        userId: actor.actor.userId,
        organizationId,
        moduleKey: "assets",
        action: "ASSET_PAIRED",
        entityType: "Asset",
        entityId: child.id,
        description: `Paired ${kitLabel(child)} under ${kitLabel(parent)}.`,
        newValues: {
          parentAssetId: parent.id,
          childAssetId: child.id,
        },
        ...audit,
      },
    });
  });

  revalidateAssetPaths(parent.id);
  revalidateAssetPaths(child.id);
  redirect(`/assets/${parent.id}`);
}

export async function unpairAsset(
  _previousState: AssetFormState,
  formData: FormData,
): Promise<AssetFormState> {
  if (!(await isFeatureEnabled("assets"))) {
    return { status: "error", message: "The Assets area is switched off for your organisation. Ask an administrator to switch it on in Settings." };
  }

  const actor = await requireAssetActor("edit");
  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }

  const childAssetId = textValue(formData, "childAssetId");
  if (!childAssetId) {
    return { status: "error", message: "Select an asset to unpair." };
  }

  const organizationId = await getDefaultOrganizationId();
  if (!organizationId) {
    return { status: "error", message: "We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more. If it keeps happening, ask an administrator to check your account." };
  }

  const child = await prisma.asset.findFirst({
    where: {
      AND: [{ id: childAssetId, organizationId, archivedAt: null }, actor.access.where("edit")],
    },
    select: {
      id: true,
      assetNumber: true,
      parentAssetId: true,
      manufacturer: true,
      modelName: true,
      assetType: true,
    },
  });

  if (!child) {
    return { status: "error", message: "We couldn't find this asset. It may have been deleted — refresh the page." };
  }

  const unpairRefusal = validateKitUnpair(child);
  if (unpairRefusal || !child.parentAssetId) {
    return {
      status: "error",
      message: unpairRefusal ?? "This asset is not paired.",
    };
  }

  const parentAssetId = child.parentAssetId;
  const audit = await getAuditRequestMetadata(formData);

  await prisma.$transaction(async (tx) => {
    await tx.asset.update({
      where: { id: child.id },
      data: { parentAssetId: null },
    });

    await tx.auditEvent.create({
      data: {
        userId: actor.actor.userId,
        organizationId,
        moduleKey: "assets",
        action: "ASSET_UNPAIRED",
        entityType: "Asset",
        entityId: child.id,
        description: `Unpaired ${kitLabel(child)} from its parent.`,
        oldValues: { parentAssetId },
        ...audit,
      },
    });
  });

  revalidateAssetPaths(parentAssetId);
  revalidateAssetPaths(child.id);
  redirect(`/assets/${child.id}`);
}

type BulkLineShared = {
  category: AssetCategoryValue;
  assetType: AssetTypeValue;
  condition: AssetConditionValue;
  manufacturer: string | null;
  modelName: string | null;
  purchaseDate: Date | null;
  receivedDate: Date | null;
  warrantyEndsOn: Date | null;
  locationId: string | null;
  currencyCode: string;
  notes: string | null;
  unitCost: Prisma.Decimal | null;
};

export async function bulkReceiveAssets(
  _previousState: AssetFormState,
  formData: FormData,
): Promise<AssetFormState> {
  if (!(await isFeatureEnabled("assets"))) {
    return { status: "error", message: "The Assets area is switched off for your organisation. Ask an administrator to switch it on in Settings." };
  }

  const actor = await requireActor("assets.manage");
  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }

  const category = parseAssetCategory(textValue(formData, "category"));
  const assetType = parseAssetType(textValue(formData, "assetType"));
  const condition =
    parseAssetCondition(textValue(formData, "condition")) ?? "NEW";
  const typedManufacturer = nullableText(formData, "manufacturer");
  const typedModelName = nullableText(formData, "modelName");
  const supplierName = nullableText(formData, "supplierName")?.replace(/\s+/g, " ") ?? null;
  const likeAssetId = nullableText(formData, "likeAssetId");
  const locationId = nullableText(formData, "locationId");
  const currencyCode = nullableText(formData, "currencyCode") ?? "TTD";
  const purchaseReference = nullableText(formData, "purchaseReference");
  const notesBase = nullableText(formData, "notes");
  const notes = [purchaseReference ? `PO/Ref: ${purchaseReference}` : null, notesBase]
    .filter(Boolean)
    .join("\n") || null;

  const purchaseDate = parseOptionalDate(nullableText(formData, "purchaseDate"));
  const receivedDate = parseOptionalDate(nullableText(formData, "receivedDate"));
  const warrantyEndsOn = parseOptionalDate(
    nullableText(formData, "warrantyEndsOn"),
  );

  if (!category || !assetType) {
    return {
      status: "error",
      message: "Select a category and type for the primary items.",
    };
  }

  const primarySerials = parseSerialLines(textValue(formData, "serialNumbers"));
  if (primarySerials.length === 0) {
    return {
      status: "error",
      message: "Enter at least one serial number (one per line).",
    };
  }
  if (primarySerials.length > BULK_MAX) {
    return {
      status: "error",
      message: `You can receive at most ${BULK_MAX} items at once.`,
    };
  }


  const costMode = textValue(formData, "costMode") || "each";
  const purchaseCostRaw = nullableText(formData, "purchaseCost");
  const purchaseCost = parseOptionalDecimal(purchaseCostRaw);
  if (purchaseCostRaw && !purchaseCost) {
    return {
      status: "error",
      message: "Enter a valid purchase cost (e.g. 4500.00).",
    };
  }

  let unitCost: Prisma.Decimal | null = null;
  if (purchaseCost) {
    unitCost =
      costMode === "total"
        ? purchaseCost.div(primarySerials.length).toDecimalPlaces(2)
        : purchaseCost;
  }

  const pairAccessories = textValue(formData, "pairAccessories") === "1";
  const accessoryType = parseAssetType(textValue(formData, "accessoryType"));
  const accessoryCategory =
    parseAssetCategory(textValue(formData, "accessoryCategory")) ?? category;
  const accessoryManufacturer = nullableText(formData, "accessoryManufacturer");
  const accessoryModelName = nullableText(formData, "accessoryModelName");
  const accessorySerials = parseSerialLines(
    textValue(formData, "accessorySerialNumbers"),
  );

  if (pairAccessories) {
    if (!accessoryType) {
      return {
        status: "error",
        message: "Select a type for the paired accessories.",
      };
    }
    if (accessorySerials.length !== primarySerials.length) {
      return {
        status: "error",
        message: `Enter exactly ${primarySerials.length} accessory serials (one per primary item, same order).`,
      };
    }
  }

  // Spaces, dashes and case ignored, across both lists, as the database does.
  const inBatch = batchSerialProblems(primarySerials, pairAccessories ? accessorySerials : []);
  if (inBatch.length > 0) {
    return { status: "error", message: inBatch.map((p) => p.message).join(" ") };
  }

  const organizationId = await getDefaultOrganizationId();
  if (!organizationId) {
    return { status: "error", message: "We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more. If it keeps happening, ask an administrator to check your account." };
  }

  if (locationId) {
    const location = await prisma.location.findFirst({
      where: { id: locationId, organizationId, status: "ACTIVE" },
      select: { id: true },
    });
    if (!location) {
      return { status: "error", message: "We couldn't find the storage place you chose. It may have been removed — refresh the page and choose again." };
    }
  }

  const allSerials = [
    ...primarySerials,
    ...(pairAccessories ? accessorySerials : []),
  ];
  // Archived machines count too: the database keeps serials unique across them.
  const existing = await findSerialBatchMatches(organizationId, allSerials, {}, await getAssetAccess());
  if (existing.length > 0) {
    return { status: "error", message: existing.map((m) => m.message).join(" ") };
  }

  // One spelling per make and model, as for one asset.
  const { manufacturer, modelName } = await settleModelNames(organizationId, {
    manufacturer: typedManufacturer,
    modelName: typedModelName,
  });
  const accessoryNames = pairAccessories
    ? await settleModelNames(organizationId, {
        manufacturer: accessoryManufacturer ?? manufacturer,
        modelName: accessoryModelName ?? modelName,
      })
    : null;

  // "Add several of this model": the configured category, its details, the
  // responsible department and the description come from that machine.
  const like = likeAssetId
    ? await prisma.asset.findFirst({
        where: { id: likeAssetId, organizationId },
        select: { categoryDefinitionId: true, attributes: true, responsibleDepartmentId: true, description: true, category: true },
      })
    : null;
  const likeShared = like && like.category === category
    ? {
        categoryDefinitionId: like.categoryDefinitionId,
        attributes: (like.attributes ?? undefined) as Prisma.InputJsonValue | undefined,
        responsibleDepartmentId: like.responsibleDepartmentId,
        description: like.description,
      }
    : {};

  const primaryShared: BulkLineShared = {
    category,
    assetType,
    condition,
    manufacturer,
    modelName,
    purchaseDate,
    receivedDate,
    warrantyEndsOn,
    locationId,
    currencyCode,
    notes,
    unitCost,
  };

  const accessoryShared: BulkLineShared | null = pairAccessories
    ? {
        category: accessoryCategory,
        assetType: accessoryType!,
        condition,
        manufacturer: accessoryNames?.manufacturer ?? null,
        modelName: accessoryNames?.modelName ?? null,
        purchaseDate,
        receivedDate,
        warrantyEndsOn,
        locationId,
        currencyCode,
        notes,
        unitCost: null,
      }
    : null;

  const audit = await getAuditRequestMetadata(formData);

  try {
    const createdIds = await prisma.$transaction(async (tx) => {
      await noteAssetMove(tx, actor.actor.userId, "NEW");
      const ids: string[] = [];
      const supplierId = await supplierIdFor(tx, organizationId, supplierName);

      for (let index = 0; index < primarySerials.length; index += 1) {
        const primaryNumber = await allocateAssetNumber(organizationId, tx);
        const primary = await tx.asset.create({
          data: {
            organizationId,
            assetNumber: primaryNumber,
            category: primaryShared.category,
            assetType: primaryShared.assetType,
            condition: primaryShared.condition,
            status: "AVAILABLE",
            manufacturer: primaryShared.manufacturer,
            modelName: primaryShared.modelName,
            serialNumber: primarySerials[index],
            purchaseDate: primaryShared.purchaseDate,
            receivedDate: primaryShared.receivedDate,
            warrantyEndsOn: primaryShared.warrantyEndsOn,
            locationId: primaryShared.locationId,
            currencyCode: primaryShared.currencyCode,
            purchaseCost: primaryShared.unitCost,
            notes: primaryShared.notes,
            supplierName,
            supplierId,
            ...likeShared,
            assignedEmployeeId: null,
            parentAssetId: null,
          },
        });
        ids.push(primary.id);

        await tx.auditEvent.create({
          data: {
            userId: actor.actor.userId,
            organizationId,
            moduleKey: "assets",
            action: "ASSET_CREATED",
            entityType: "Asset",
            entityId: primary.id,
            description: `Bulk received ${primary.assetNumber}.`,
            newValues: {
              assetNumber: primary.assetNumber,
              serialNumber: primary.serialNumber,
              bulk: true,
            },
            ...audit,
          },
        });

        if (accessoryShared) {
          const accessoryNumber = await allocateAssetNumber(organizationId, tx);
          const accessory = await tx.asset.create({
            data: {
              organizationId,
              assetNumber: accessoryNumber,
              category: accessoryShared.category,
              assetType: accessoryShared.assetType,
              condition: accessoryShared.condition,
              status: "AVAILABLE",
              manufacturer: accessoryShared.manufacturer,
              modelName: accessoryShared.modelName,
              serialNumber: accessorySerials[index],
              purchaseDate: accessoryShared.purchaseDate,
              receivedDate: accessoryShared.receivedDate,
              warrantyEndsOn: accessoryShared.warrantyEndsOn,
              locationId: accessoryShared.locationId,
              currencyCode: accessoryShared.currencyCode,
              purchaseCost: null,
              notes: accessoryShared.notes,
              assignedEmployeeId: null,
              parentAssetId: primary.id,
            },
          });
          ids.push(accessory.id);

          await tx.auditEvent.create({
            data: {
              userId: actor.actor.userId,
              organizationId,
              moduleKey: "assets",
              action: "ASSET_CREATED",
              entityType: "Asset",
              entityId: accessory.id,
              description: `Bulk received ${accessory.assetNumber} paired under ${primary.assetNumber}.`,
              newValues: {
                assetNumber: accessory.assetNumber,
                serialNumber: accessory.serialNumber,
                parentAssetId: primary.id,
                bulk: true,
              },
              ...audit,
            },
          });
        }
      }

      return ids;
    });

    revalidatePath("/assets");
    revalidatePath("/assets/receive");
    redirect(
      createdIds[0] ? `/assets/${createdIds[0]}` : "/assets",
    );
  } catch (error) {
    const identifierConflict = assetIdentifierConflictMessage(error, true);
    if (identifierConflict) {
      return { status: "error", message: identifierConflict };
    }
    if (error instanceof Error && error.message === "ASSET_SEQUENCE_MISSING") {
      return {
        status: "error",
        message:
          "The ASSET numbering sequence is not configured. Set it up under Settings → Reference numbers.",
      };
    }
    throw error;
  }
}

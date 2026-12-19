"use server";

import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { requireAssetActor } from "@/src/modules/assets/authz/get-asset-access";
import { loadCategoryCatalogue } from "@/src/modules/assets/data/get-asset-categories";
import { categoryFitsAsset, proposeLocationKind } from "@/src/modules/assets/lib/asset-classification";
import { legacyCategoryFor } from "@/src/modules/assets/lib/asset-fields";
import {
  isLocationKind,
  locationWouldCreateCycle,
} from "@/src/modules/assets/lib/location-tree";

export type ClassifyFormState = {
  status: "idle" | "error" | "success";
  message: string;
};

const CLASSIFY_PATH = "/assets/setup/classify";
/** One confirmation handles at most this many records. */
const MAX_BATCH = 500;

const fail = (message: string): ClassifyFormState => ({ status: "error", message });

function text(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function ids(formData: FormData, key: string): string[] {
  return [...new Set(formData.getAll(key).filter((v): v is string => typeof v === "string" && v.length > 0))];
}

function summary(done: number, skipped: number, what: string): string {
  const base = `${done} ${what}${done === 1 ? "" : "s"} classified.`;
  return skipped > 0
    ? `${base} ${skipped} skipped (already set, outside your access, or the choice does not fit them).`
    : base;
}

/**
 * Give assets a configured category. Only assets without one, only a
 * category that stands for their built-in category (so nothing entered is
 * changed), and only where the officer may edit before and after.
 */
export async function confirmAssetCategories(
  _previous: ClassifyFormState,
  formData: FormData,
): Promise<ClassifyFormState> {
  const actor = await requireAssetActor("edit");
  if (!actor.ok) return fail(actor.message);
  const { access } = actor;
  const assetIds = ids(formData, "assetIds");
  const categoryId = text(formData, "categoryId");
  if (assetIds.length === 0) return fail("Tick at least one asset.");
  if (assetIds.length > MAX_BATCH) return fail(`Confirm at most ${MAX_BATCH} at a time.`);
  if (!categoryId) return fail("Choose a category.");

  const catalogue = await loadCategoryCatalogue(access.organizationId);
  if (!catalogue.nodes.some((n) => n.id === categoryId && n.isActive)) return fail("Choose a category from the list.");
  const assets = await prisma.asset.findMany({
    where: {
      AND: [
        { id: { in: assetIds }, organizationId: access.organizationId, archivedAt: null, categoryDefinitionId: null },
        access.where("edit"),
      ],
    },
    select: { id: true, category: true, locationId: true, categoryDefinitionId: true, responsibleDepartmentId: true },
  });
  const fits = assets.filter(
    (asset) =>
      categoryFitsAsset(categoryId, asset.category, catalogue.nodes) &&
      // The category may move the asset to another management group: edit on both sides.
      access.canMove("edit", asset, { ...asset, categoryDefinitionId: categoryId }),
  );
  if (fits.length === 0) return fail(summary(0, assetIds.length, "asset"));

  const builtIn = legacyCategoryFor(categoryId, catalogue.nodes);
  const audit = await getAuditRequestMetadata(formData);
  const done = await prisma.$transaction(async (tx) => {
    // The empty-field guard is in the update itself: a value set meanwhile is kept.
    const claimed = await tx.asset.updateMany({
      where: { id: { in: fits.map((a) => a.id) }, categoryDefinitionId: null, category: builtIn },
      data: { categoryDefinitionId: categoryId },
    });
    const updated = await tx.asset.findMany({
      where: { id: { in: fits.map((a) => a.id) }, categoryDefinitionId: categoryId },
      select: { id: true, assetNumber: true },
    });
    await tx.auditEvent.createMany({
      data: updated.map((asset) => ({
        userId: actor.actor.userId,
        organizationId: access.organizationId,
        moduleKey: "assets",
        action: "ASSET_CLASSIFIED",
        entityType: "Asset",
        entityId: asset.id,
        description: `Classified ${asset.assetNumber}: category confirmed.`,
        oldValues: { categoryDefinitionId: null },
        newValues: { categoryDefinitionId: categoryId },
        ...audit,
      })),
    });
    return claimed.count;
  });

  revalidatePath(CLASSIFY_PATH);
  revalidatePath("/assets");
  return { status: "success", message: summary(done, assetIds.length - done, "asset") };
}

/** Give assets a responsible department (only where none is set). */
export async function confirmAssetDepartments(
  _previous: ClassifyFormState,
  formData: FormData,
): Promise<ClassifyFormState> {
  const actor = await requireAssetActor("edit");
  if (!actor.ok) return fail(actor.message);
  const { access } = actor;
  const assetIds = ids(formData, "assetIds");
  const departmentId = text(formData, "departmentId");
  if (assetIds.length === 0) return fail("Tick at least one asset.");
  if (assetIds.length > MAX_BATCH) return fail(`Confirm at most ${MAX_BATCH} at a time.`);
  if (!departmentId) return fail("Choose a department.");

  const [department, assets] = await Promise.all([
    prisma.department.findFirst({
      where: { id: departmentId, organizationId: access.organizationId, isActive: true },
      select: { id: true },
    }),
    prisma.asset.findMany({
      where: {
        AND: [
          { id: { in: assetIds }, organizationId: access.organizationId, archivedAt: null, responsibleDepartmentId: null },
          access.where("edit"),
        ],
      },
      select: { id: true, category: true, locationId: true, categoryDefinitionId: true, responsibleDepartmentId: true },
    }),
  ]);
  if (!department) return fail("Choose an active department.");
  const fits = assets.filter((asset) =>
    access.canMove("edit", asset, { ...asset, responsibleDepartmentId: departmentId }),
  );
  if (fits.length === 0) return fail(summary(0, assetIds.length, "asset"));

  const audit = await getAuditRequestMetadata(formData);
  const done = await prisma.$transaction(async (tx) => {
    const claimed = await tx.asset.updateMany({
      where: { id: { in: fits.map((a) => a.id) }, responsibleDepartmentId: null },
      data: { responsibleDepartmentId: departmentId },
    });
    const updated = await tx.asset.findMany({
      where: { id: { in: fits.map((a) => a.id) }, responsibleDepartmentId: departmentId },
      select: { id: true, assetNumber: true },
    });
    await tx.auditEvent.createMany({
      data: updated.map((asset) => ({
        userId: actor.actor.userId,
        organizationId: access.organizationId,
        moduleKey: "assets",
        action: "ASSET_CLASSIFIED",
        entityType: "Asset",
        entityId: asset.id,
        description: `Classified ${asset.assetNumber}: responsible department confirmed.`,
        oldValues: { responsibleDepartmentId: null },
        newValues: { responsibleDepartmentId: departmentId },
        ...audit,
      })),
    });
    return claimed.count;
  });

  revalidatePath(CLASSIFY_PATH);
  revalidatePath("/assets");
  revalidatePath("/assets/departments");
  return { status: "success", message: summary(done, assetIds.length - done, "asset") };
}

/**
 * Give locations a type and a place in the tree. Only empty fields are
 * filled: a location that already has a type keeps it, one already placed
 * stays where it is. Organisation-wide manage_locations only.
 */
export async function classifyLocations(
  _previous: ClassifyFormState,
  formData: FormData,
): Promise<ClassifyFormState> {
  const actor = await requireAssetActor("view");
  if (!actor.ok) return fail(actor.message);
  const { access } = actor;
  if (!access.canEverywhere("manage_locations")) return fail("You don't have access to do this. Ask an administrator if you need it.");
  const locationIds = ids(formData, "locationIds");
  const kindRaw = text(formData, "kind");
  const parentId = text(formData, "parentId") || null;
  const useProposedKinds = text(formData, "useProposedKinds") === "on";
  if (locationIds.length === 0) return fail("Tick at least one location.");
  if (locationIds.length > MAX_BATCH) return fail(`Confirm at most ${MAX_BATCH} at a time.`);
  if (kindRaw && !isLocationKind(kindRaw)) return fail("Choose a type from the list.");
  if (!kindRaw && !parentId && !useProposedKinds) return fail("Choose a type or where they sit.");

  const nodes = await prisma.location.findMany({
    where: { organizationId: access.organizationId },
    select: { id: true, parentId: true, name: true, kind: true, status: true, locationType: true },
  });
  if (parentId && !nodes.some((n) => n.id === parentId && n.status === "ACTIVE")) {
    return fail("Choose an active location for them to sit in.");
  }
  const targets = nodes.filter((n) => locationIds.includes(n.id) && n.status === "ACTIVE");

  type Change = { id: string; name: string; kind?: string; parentId?: string };
  const changes: Change[] = [];
  for (const node of targets) {
    const change: Change = { id: node.id, name: node.name };
    if (node.kind === null) {
      const kind = kindRaw || (useProposedKinds ? proposeLocationKind(node.locationType) : null);
      if (kind) change.kind = kind;
    }
    if (node.parentId === null && parentId && !locationWouldCreateCycle(node.id, parentId, nodes)) {
      change.parentId = parentId;
    }
    if (change.kind || change.parentId) changes.push(change);
  }
  if (changes.length === 0) return fail(summary(0, locationIds.length, "location"));

  const audit = await getAuditRequestMetadata(formData);
  const done = await prisma.$transaction(async (tx) => {
    let count = 0;
    for (const change of changes) {
      // Each field only if still empty when written.
      const kindSet = change.kind
        ? (await tx.location.updateMany({ where: { id: change.id, kind: null }, data: { kind: change.kind } })).count
        : 0;
      const parentSet = change.parentId
        ? (
            await tx.location.updateMany({
              where: { id: change.id, parentId: null },
              data: { parentId: change.parentId },
            })
          ).count
        : 0;
      if (kindSet + parentSet === 0) continue;
      count += 1;
      await tx.auditEvent.create({
        data: {
          userId: actor.actor.userId,
          organizationId: access.organizationId,
          moduleKey: "assets",
          action: "LOCATION_CLASSIFIED",
          entityType: "Location",
          entityId: change.id,
          description: `Classified location ${change.name}.`,
          oldValues: { ...(kindSet ? { kind: null } : {}), ...(parentSet ? { parentId: null } : {}) },
          newValues: {
            ...(kindSet ? { kind: change.kind } : {}),
            ...(parentSet ? { parentId: change.parentId } : {}),
          },
          ...audit,
        },
      });
    }
    return count;
  });

  revalidatePath(CLASSIFY_PATH);
  revalidatePath("/assets/locations");
  return { status: "success", message: summary(done, locationIds.length - done, "location") };
}

"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { prisma } from "@/lib/prisma";
import { Prisma } from "@/generated/prisma/client";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { isFeatureEnabled } from "@/src/modules/admin/lib/feature-control";
import { requireCapability } from "@/src/modules/auth/data/get-user-capabilities";
import { getAssetAccess } from "@/src/modules/assets/authz/get-asset-access";
import {
  findDuplicateLocations,
  isLocationKind,
  locationMergeBlocker,
  locationWouldCreateCycle,
  normalizeLocationName,
} from "@/src/modules/assets/lib/location-tree";
import { noteAssetMove } from "@/src/modules/assets/lib/asset-place";

export type LocationFormState = {
  status: "idle" | "error" | "success" | "duplicate";
  message: string;
  /** Possible duplicates; the form asks for confirmation and resubmits. */
  duplicates?: Array<{ id: string; path: string; reason: string }>;
};

const LOCATIONS_PATH = "/assets/locations";
const CODE_PATTERN = /^[A-Z0-9][A-Z0-9_-]{0,39}$/;

function text(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function dateOnly(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

const fail = (message: string): LocationFormState => ({ status: "error", message });

function refresh(...ids: string[]) {
  revalidatePath(LOCATIONS_PATH);
  for (const id of ids) revalidatePath(`${LOCATIONS_PATH}/${id}`);
  revalidatePath("/assets");
}

/** Locations decide what scoped grants reach, so changes need manage_locations everywhere. */
async function requireLocationActor() {
  if (!(await isFeatureEnabled("assets"))) {
    return { ok: false as const, message: "The Assets area is switched off for your organisation. Ask an administrator to switch it on in Settings." };
  }
  try {
    await requireCapability();
  } catch (error) {
    return { ok: false as const, message: error instanceof Error ? error.message : "Sign in again to continue." };
  }
  const access = await getAssetAccess();
  if (!access || !access.canEverywhere("manage_locations")) {
    return { ok: false as const, message: "You don't have access to do this. Ask an administrator if you need it." };
  }
  return { ok: true as const, userId: access.capabilities.userId, organizationId: access.organizationId };
}

async function audit(
  tx: Prisma.TransactionClient,
  actor: { userId: string; organizationId: string },
  formData: FormData,
  input: {
    action: string;
    entityId: string;
    description: string;
    oldValues?: Prisma.InputJsonValue;
    newValues?: Prisma.InputJsonValue;
  },
) {
  await tx.auditEvent.create({
    data: {
      userId: actor.userId,
      organizationId: actor.organizationId,
      moduleKey: "assets",
      entityType: "Location",
      ...input,
      ...(await getAuditRequestMetadata(formData)),
    },
  });
}

async function treeFacts(organizationId: string) {
  const [nodes, aliases, names] = await Promise.all([
    prisma.location.findMany({
      where: { organizationId },
      select: { id: true, parentId: true, code: true, name: true, kind: true, status: true },
    }),
    prisma.locationAlias.findMany({
      where: { location: { organizationId } },
      select: { locationId: true, alias: true },
    }),
    prisma.locationName.findMany({
      where: { location: { organizationId }, effectiveUntil: { not: null } },
      select: { locationId: true, name: true, effectiveFrom: true, effectiveUntil: true },
    }),
  ]);
  return { nodes, aliases, names };
}

/** Duplicate warning unless the person already confirmed it. */
function duplicateWarning(
  formData: FormData,
  found: ReturnType<typeof findDuplicateLocations>,
): LocationFormState | null {
  if (found.length === 0 || text(formData, "confirmDuplicate") === "yes") return null;
  return {
    status: "duplicate",
    message: "This may already be recorded. Check the list, then save again if it is a different place.",
    duplicates: found,
  };
}

export async function createLocation(
  _previous: LocationFormState,
  formData: FormData,
): Promise<LocationFormState> {
  const actor = await requireLocationActor();
  if (!actor.ok) return fail(actor.message);
  const code = text(formData, "code").toUpperCase();
  const name = text(formData, "name");
  const kind = text(formData, "kind");
  const parentId = text(formData, "parentId") || null;
  if (!CODE_PATTERN.test(code)) return fail("Code: up to 40 capital letters, digits, dashes or underscores.");
  if (name.length < 2) return fail("Enter a name.");
  if (!isLocationKind(kind)) return fail("Choose what kind of place this is.");

  const facts = await treeFacts(actor.organizationId);
  if (parentId && !facts.nodes.some((n) => n.id === parentId && n.status === "ACTIVE")) {
    return fail("We couldn't find the place you chose for it to sit in. It may have been removed — refresh the page and choose again.");
  }
  // Codes are never reused, even from retired or merged records.
  if (facts.nodes.some((n) => n.code === code)) return fail("That code is already used (codes are never reused).");
  const warning = duplicateWarning(
    formData,
    findDuplicateLocations({ name, parentId }, facts.nodes, facts.aliases, facts.names),
  );
  if (warning) return warning;

  const created = await prisma.$transaction(async (tx) => {
    const location = await tx.location.create({
      data: { organizationId: actor.organizationId, code, name, kind, parentId, locationType: kind },
    });
    await audit(tx, actor, formData, {
      action: "LOCATION_CREATED",
      entityId: location.id,
      description: `Created location ${name} (${code}).`,
      newValues: { code, name, kind, parentId },
    });
    return location;
  });
  refresh();
  redirect(`${LOCATIONS_PATH}/${created.id}`);
}

/**
 * Rename the same physical place (new sign, renumbering). The old name goes
 * into the name history and stays searchable; the record keeps its id, code
 * and QR label. A different place gets a new record, never a rename.
 */
export async function renameLocation(
  _previous: LocationFormState,
  formData: FormData,
): Promise<LocationFormState> {
  const actor = await requireLocationActor();
  if (!actor.ok) return fail(actor.message);
  const id = text(formData, "id");
  const name = text(formData, "name");
  const reason = text(formData, "reason") || null;
  const fromRaw = text(formData, "effectiveFrom");
  const effectiveFrom = fromRaw ? dateOnly(fromRaw) : new Date();
  if (!effectiveFrom) return fail("Enter the date as YYYY-MM-DD.");
  if (name.length < 2) return fail("Enter the new name.");
  if (text(formData, "samePlace") !== "on") {
    return fail("Confirm this is the same physical place. A different place needs a new location.");
  }

  const facts = await treeFacts(actor.organizationId);
  const location = facts.nodes.find((n) => n.id === id);
  if (!location) return fail("We couldn't find this location. It may have been deleted — refresh the page.");
  if (normalizeLocationName(location.name) === normalizeLocationName(name) && location.name === name) {
    return fail("That is already its name.");
  }
  const warning = duplicateWarning(
    formData,
    findDuplicateLocations({ name, parentId: location.parentId, excludeId: id }, facts.nodes, facts.aliases, facts.names),
  );
  if (warning) return warning;

  await prisma.$transaction(async (tx) => {
    const [row, history] = await Promise.all([
      tx.location.findUniqueOrThrow({ where: { id }, select: { createdAt: true, name: true } }),
      tx.locationName.count({ where: { locationId: id } }),
    ]);
    if (history === 0) {
      // First rename: record the name it had until now.
      await tx.locationName.create({
        data: {
          locationId: id,
          name: row.name,
          effectiveFrom: row.createdAt < effectiveFrom ? row.createdAt : effectiveFrom,
          effectiveUntil: effectiveFrom,
          createdByUserId: actor.userId,
        },
      });
    } else {
      await tx.locationName.updateMany({
        where: { locationId: id, effectiveUntil: null },
        data: { effectiveUntil: effectiveFrom },
      });
    }
    await tx.locationName.create({
      data: { locationId: id, name, effectiveFrom, reason, createdByUserId: actor.userId },
    });
    await tx.location.update({ where: { id }, data: { name } });
    await audit(tx, actor, formData, {
      action: "LOCATION_RENAMED",
      entityId: id,
      description: `Renamed location ${row.name} to ${name}.`,
      oldValues: { name: row.name },
      newValues: { name, effectiveFrom: effectiveFrom.toISOString(), reason },
    });
  });
  refresh(id);
  return { status: "success", message: "Renamed. The old name stays searchable." };
}

export async function addLocationAlias(
  _previous: LocationFormState,
  formData: FormData,
): Promise<LocationFormState> {
  const actor = await requireLocationActor();
  if (!actor.ok) return fail(actor.message);
  const id = text(formData, "id");
  const alias = text(formData, "alias");
  const normalized = normalizeLocationName(alias);
  if (!normalized) return fail("Enter the other name.");
  const location = await prisma.location.findFirst({
    where: { id, organizationId: actor.organizationId },
    select: { id: true, name: true },
  });
  if (!location) return fail("We couldn't find this location. It may have been deleted — refresh the page.");
  try {
    await prisma.$transaction(async (tx) => {
      const row = await tx.locationAlias.create({
        data: { locationId: id, alias, normalized, createdByUserId: actor.userId },
      });
      await audit(tx, actor, formData, {
        action: "LOCATION_ALIAS_ADDED",
        entityId: id,
        description: `Added "${alias}" as another name for ${location.name}.`,
        newValues: { aliasId: row.id, alias },
      });
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return fail("That name is already listed.");
    }
    throw error;
  }
  refresh(id);
  return { status: "success", message: "Other name added." };
}

export async function removeLocationAlias(
  _previous: LocationFormState,
  formData: FormData,
): Promise<LocationFormState> {
  const actor = await requireLocationActor();
  if (!actor.ok) return fail(actor.message);
  const aliasId = text(formData, "aliasId");
  const row = await prisma.locationAlias.findFirst({
    where: { id: aliasId, location: { organizationId: actor.organizationId } },
    select: { id: true, alias: true, locationId: true },
  });
  if (!row) return fail("We couldn't find this name. It may have been deleted — refresh the page.");
  await prisma.$transaction(async (tx) => {
    await tx.locationAlias.delete({ where: { id: row.id } });
    await audit(tx, actor, formData, {
      action: "LOCATION_ALIAS_REMOVED",
      entityId: row.locationId,
      description: `Removed "${row.alias}" as another name.`,
      oldValues: { alias: row.alias },
    });
  });
  refresh(row.locationId);
  return { status: "success", message: "Removed." };
}

/** Where it sits and what kind of place it is. */
export async function placeLocation(
  _previous: LocationFormState,
  formData: FormData,
): Promise<LocationFormState> {
  const actor = await requireLocationActor();
  if (!actor.ok) return fail(actor.message);
  const id = text(formData, "id");
  const parentId = text(formData, "parentId") || null;
  const kind = text(formData, "kind");
  if (!isLocationKind(kind)) return fail("Choose what kind of place this is.");
  const facts = await treeFacts(actor.organizationId);
  const location = facts.nodes.find((n) => n.id === id);
  if (!location) return fail("We couldn't find this location. It may have been deleted — refresh the page.");
  if (parentId && !facts.nodes.some((n) => n.id === parentId && n.status === "ACTIVE")) {
    return fail("We couldn't find the place you chose for it to sit in. It may have been removed — refresh the page and choose again.");
  }
  if (locationWouldCreateCycle(id, parentId, facts.nodes)) {
    return fail("A location cannot sit inside itself or one of its own rooms.");
  }
  await prisma.$transaction(async (tx) => {
    await tx.location.update({ where: { id }, data: { parentId, kind } });
    await audit(tx, actor, formData, {
      action: "LOCATION_PLACED",
      entityId: id,
      description:
        location.parentId !== parentId
          ? `Moved ${location.name} in the location tree; grants on the old or new parent now reach it differently.`
          : `Updated ${location.name}.`,
      oldValues: { parentId: location.parentId, kind: location.kind },
      newValues: { parentId, kind },
    });
  });
  refresh(id);
  return { status: "success", message: "Saved." };
}

/** Retire (no longer offered) or bring back. Retired places keep their history. */
export async function setLocationActive(
  _previous: LocationFormState,
  formData: FormData,
): Promise<LocationFormState> {
  const actor = await requireLocationActor();
  if (!actor.ok) return fail(actor.message);
  const id = text(formData, "id");
  const active = text(formData, "active") === "yes";
  const reason = text(formData, "reason");
  const location = await prisma.location.findFirst({
    where: { id, organizationId: actor.organizationId },
    select: { id: true, name: true, status: true, parentId: true },
  });
  if (!location) return fail("We couldn't find this location. It may have been deleted — refresh the page.");
  if (location.status === "ARCHIVED") return fail("A merged location cannot be changed.");
  if (!active) {
    if (reason.length < 3) return fail("Add a short reason.");
    const [assets, children] = await Promise.all([
      prisma.asset.count({ where: { organizationId: actor.organizationId, locationId: id, archivedAt: null } }),
      prisma.location.count({ where: { parentId: id, status: "ACTIVE" } }),
    ]);
    if (assets > 0) return fail(`${assets} asset(s) are recorded here. Move them first.`);
    if (children > 0) return fail("Retire or move the places inside it first.");
  } else if (location.parentId) {
    const parent = await prisma.location.findUnique({ where: { id: location.parentId }, select: { status: true } });
    if (parent?.status !== "ACTIVE") return fail("Bring back the place it sits in first.");
  }
  await prisma.$transaction(async (tx) => {
    await tx.location.update({ where: { id }, data: { status: active ? "ACTIVE" : "INACTIVE" } });
    await audit(tx, actor, formData, {
      action: active ? "LOCATION_REACTIVATED" : "LOCATION_RETIRED",
      entityId: id,
      description: `${active ? "Brought back" : "Retired"} location ${location.name}.`,
      oldValues: { status: location.status },
      newValues: { status: active ? "ACTIVE" : "INACTIVE", reason: reason || null },
    });
  });
  refresh(id);
  return { status: "success", message: active ? "Location brought back." : "Location retired." };
}

/**
 * Merge a duplicate record (the same physical place recorded twice) into
 * the one to keep: everything that pointed at it points at the survivor,
 * its names become other names of the survivor, and the old id redirects —
 * old links and QR labels keep working. The duplicate is archived, not
 * deleted. Past announcement versions are left as they were sent.
 */
export async function mergeLocation(
  _previous: LocationFormState,
  formData: FormData,
): Promise<LocationFormState> {
  const actor = await requireLocationActor();
  if (!actor.ok) return fail(actor.message);
  const sourceId = text(formData, "id");
  const targetId = text(formData, "targetId");
  const reason = text(formData, "reason");
  if (reason.length < 3) return fail("Add a short reason.");
  if (text(formData, "confirmSamePlace") !== "on") {
    return fail("Confirm both records are the same physical place.");
  }
  const facts = await treeFacts(actor.organizationId);
  const blocker = locationMergeBlocker(sourceId, targetId, facts.nodes);
  if (blocker) return fail(blocker);
  const source = facts.nodes.find((n) => n.id === sourceId)!;
  const target = facts.nodes.find((n) => n.id === targetId)!;
  const org = actor.organizationId;

  const summary = await prisma.$transaction(async (tx) => {
    // The same place under one name: the assets have not moved, and their history follows.
    await noteAssetMove(tx, actor.userId, "MERGE");
    await tx.assetPlaceChange.updateMany({ where: { fromLocationId: sourceId }, data: { fromLocationId: targetId } });
    await tx.assetPlaceChange.updateMany({ where: { toLocationId: sourceId }, data: { toLocationId: targetId } });
    await tx.assetSighting.updateMany({ where: { locationId: sourceId }, data: { locationId: targetId } });
    const moved = {
      assets: (await tx.asset.updateMany({ where: { organizationId: org, locationId: sourceId }, data: { locationId: targetId } })).count,
      assignments: (await tx.assetAssignment.updateMany({ where: { locationId: sourceId }, data: { locationId: targetId } })).count,
      children: (await tx.location.updateMany({ where: { parentId: sourceId }, data: { parentId: targetId } })).count,
      workLocations: (await tx.employeeWorkLocation.updateMany({ where: { organizationId: org, locationId: sourceId }, data: { locationId: targetId } })).count,
      campaigns: (await tx.assetVerificationCampaign.updateMany({ where: { organizationId: org, scopeLocationId: sourceId }, data: { scopeLocationId: targetId } })).count,
      grants: await tx.$executeRaw`
        UPDATE "assets"."asset_access_grants"
        SET "locationIds" = array(SELECT DISTINCT unnest(array_replace("locationIds", ${sourceId}, ${targetId}))),
            "updatedAt" = now()
        WHERE "organizationId" = ${org} AND ${sourceId} = ANY("locationIds")`,
      announcements: await tx.$executeRaw`
        UPDATE "core"."announcements"
        SET "audienceIds" = array(SELECT DISTINCT unnest(array_replace("audienceIds", ${sourceId}, ${targetId})))
        WHERE "organizationId" = ${org} AND "audienceKind" = 'LOCATION' AND ${sourceId} = ANY("audienceIds")`,
      policies: await tx.$executeRaw`
        UPDATE "hr"."policies"
        SET "audienceIds" = array(SELECT DISTINCT unnest(array_replace("audienceIds", ${sourceId}, ${targetId})))
        WHERE "organizationId" = ${org} AND "audienceKind" = 'LOCATION' AND ${sourceId} = ANY("audienceIds")`,
      aliases: 0,
    };
    // The duplicate's names (current, former and other) become other names of the survivor.
    const [aliases, names] = await Promise.all([
      tx.locationAlias.findMany({ where: { locationId: sourceId }, select: { alias: true } }),
      tx.locationName.findMany({ where: { locationId: sourceId }, select: { name: true } }),
    ]);
    const existing = new Set(
      (await tx.locationAlias.findMany({ where: { locationId: targetId }, select: { normalized: true } })).map((a) => a.normalized),
    );
    existing.add(normalizeLocationName(target.name));
    for (const alias of [source.name, ...names.map((n) => n.name), ...aliases.map((a) => a.alias)]) {
      const normalized = normalizeLocationName(alias);
      if (!normalized || existing.has(normalized)) continue;
      existing.add(normalized);
      await tx.locationAlias.create({ data: { locationId: targetId, alias, normalized, createdByUserId: actor.userId } });
      moved.aliases += 1;
    }
    await tx.location.update({ where: { id: sourceId }, data: { status: "ARCHIVED" } });
    await tx.locationRedirect.create({
      data: {
        organizationId: org,
        fromLocationId: sourceId,
        toLocationId: targetId,
        reason,
        summary: moved,
        mergedByUserId: actor.userId,
      },
    });
    await audit(tx, actor, formData, {
      action: "LOCATION_MERGED",
      entityId: sourceId,
      description: `Merged duplicate location ${source.name} (${source.code}) into ${target.name} (${target.code}).`,
      oldValues: { id: sourceId, code: source.code, name: source.name, status: source.status },
      newValues: { mergedInto: targetId, reason, moved },
    });
    return moved;
  });
  refresh(sourceId, targetId);
  return {
    status: "success",
    message: `Merged: ${summary.assets} asset(s), ${summary.children} place(s) inside it and ${summary.grants} access grant(s) now point at ${target.name}.`,
  };
}

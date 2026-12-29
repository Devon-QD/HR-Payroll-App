"use server";

import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { isFeatureEnabled } from "@/src/modules/admin/lib/feature-control";
import type { AssetAccess } from "@/src/modules/assets/authz/asset-access";
import { requireAssetActor } from "@/src/modules/assets/authz/get-asset-access";
import { findAssetByLookupQuery } from "@/src/modules/assets/data/find-asset-by-lookup";
import { loadLocationCatalogue } from "@/src/modules/assets/data/get-locations";
import { employeeDisplayName } from "@/src/modules/assets/lib/employee-label";
import { locationPathLabel, locationSubtree } from "@/src/modules/assets/lib/location-tree";
import { PlaceCheckChanged, recordPlaceCheck, recordSeen } from "@/src/modules/assets/services/record-sightings";

export type SightingState = { status: "idle" | "success" | "error"; message: string };

const NOT_FOUND = "We couldn't find this asset. It may have been deleted — refresh the page.";
const OUT_OF_USE = ["RETIRED", "LOST", "STOLEN"] as const;
const factsSelect = { id: true, assetNumber: true, manufacturer: true, modelName: true, status: true, category: true, categoryDefinitionId: true, locationId: true, responsibleDepartmentId: true } as const;

/** Whoever may change an asset, or verify it, may say they saw it. */
async function gate() {
  if (!(await isFeatureEnabled("assets"))) return { ok: false as const, message: "The Assets area is switched off for your organisation. Ask an administrator to switch it on in Settings." };
  return requireAssetActor("view");
}
type Facts = Parameters<AssetAccess["canOn"]>[1];
const maySee = (access: AssetAccess, asset: Facts) => access.canOn("edit", asset) || access.canOn("verify", asset);

export async function markAssetSeen(_previous: SightingState, formData: FormData): Promise<SightingState> {
  const g = await gate();
  if (!g.ok) return { status: "error", message: g.message };
  const id = String(formData.get("assetId") ?? "");
  const asset = await prisma.asset.findFirst({ where: { id, organizationId: g.access.organizationId, archivedAt: null }, select: factsSelect });
  if (!asset || !g.access.canOn("view", asset)) return { status: "error", message: NOT_FOUND };
  if (!maySee(g.access, asset)) return { status: "error", message: "You can look at this asset but not change it." };
  await recordSeen({ userId: g.actor.userId, organizationId: g.access.organizationId, audit: await getAuditRequestMetadata(formData) }, asset);
  revalidatePath(`/assets/${asset.id}`);
  revalidatePath("/assets");
  return { status: "success", message: `Seen today: ${asset.assetNumber}.` };
}

export type FoundAsset = { id: string; label: string; assetNumber: string; place: string | null; holder: string | null; outOfUse: boolean };

/** Something scanned while checking a place that is not on its list. */
export async function findForPlaceCheck(code: string): Promise<FoundAsset | null> {
  const g = await gate();
  if (!g.ok) return null;
  const match = await findAssetByLookupQuery(code);
  if (!match) return null;
  const asset = await prisma.asset.findFirst({
    where: { id: match.id, organizationId: g.access.organizationId },
    select: { ...factsSelect, location: { select: { name: true } }, assignedEmployee: { select: { firstName: true, lastName: true, preferredName: true } } },
  });
  if (!asset || !maySee(g.access, asset)) return null;
  return {
    id: asset.id,
    assetNumber: asset.assetNumber,
    label: [asset.manufacturer, asset.modelName].filter(Boolean).join(" ") || asset.assetNumber,
    place: asset.location?.name ?? null,
    holder: asset.assignedEmployee ? employeeDisplayName(asset.assignedEmployee) : asset.status === "ASSIGNED" ? (asset.location?.name ?? "an office") : null,
    outOfUse: (OUT_OF_USE as readonly string[]).includes(asset.status),
  };
}

const ids = (formData: FormData, name: string) => [...new Set(formData.getAll(name).filter((v): v is string => typeof v === "string" && v.length > 0))];

/** What was seen at a place, and what turned up there and should be recorded there from now on. */
export async function savePlaceCheck(_previous: SightingState, formData: FormData): Promise<SightingState> {
  const g = await gate();
  if (!g.ok) return { status: "error", message: g.message };
  const organizationId = g.access.organizationId;
  const { nodes } = await loadLocationCatalogue(organizationId);
  const place = nodes.find((node) => node.id === String(formData.get("locationId") ?? "") && node.status === "ACTIVE");
  if (!place) return { status: "error", message: "We couldn't find this place. It may have been merged — refresh the page." };
  const seenIds = ids(formData, "seen");
  const moveIds = new Set(ids(formData, "move"));
  if (seenIds.length === 0) return { status: "error", message: "Tick what you can see first." };
  if (seenIds.length > 1000) return { status: "error", message: "Check up to 1,000 assets at a time." };

  const assets = await prisma.asset.findMany({ where: { id: { in: seenIds }, organizationId, archivedAt: null, status: { notIn: [...OUT_OF_USE] } }, select: factsSelect });
  if (assets.length !== seenIds.length || assets.some((asset) => !maySee(g.access, asset))) {
    return { status: "error", message: "Something on this list changed while you were checking. Refresh the page and try again." };
  }
  const inside = new Set(locationSubtree(place.id, nodes));
  // What someone holds keeps its recorded place; so does anything already here.
  const move = assets.filter((asset) => moveIds.has(asset.id) && asset.status !== "ASSIGNED" && !(asset.locationId && inside.has(asset.locationId)));
  const refused = move.find((asset) => !g.access.canMove("edit", asset, { ...asset, locationId: place.id }));
  if (refused) return { status: "error", message: `Your asset access does not cover moving ${refused.assetNumber} here.` };
  const moving = new Set(move.map((asset) => asset.id));
  try {
    const saved = await recordPlaceCheck(
      { userId: g.actor.userId, organizationId, audit: await getAuditRequestMetadata(formData) },
      { id: place.id, name: locationPathLabel(place.id, nodes) },
      {
        // Seen at its own place inside this one, or here when it is recorded elsewhere.
        seen: assets.filter((asset) => !moving.has(asset.id)).map((asset) => ({ id: asset.id, locationId: asset.locationId && inside.has(asset.locationId) ? asset.locationId : place.id })),
        move,
      },
    );
    revalidatePath("/assets", "layout");
    return { status: "success", message: `Saved. ${saved.seen} seen${saved.moved ? `, ${saved.moved} moved here` : ""}.` };
  } catch (error) {
    if (error instanceof PlaceCheckChanged) return { status: "error", message: `${error.assetNumber} was moved or given out while you were checking. Refresh the page and try again.` };
    throw error;
  }
}

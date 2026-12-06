import "server-only";

import { cache } from "react";

import { prisma } from "@/lib/prisma";
import type { AssetAccess } from "@/src/modules/assets/authz/asset-access";
import {
  locationPathLabel,
  locationSubtree,
  locationTreeOrder,
  normalizeLocationName,
  resolveLocationRedirect,
  type LocationAliasRow,
  type LocationNameRow,
  type LocationNode,
} from "@/src/modules/assets/lib/location-tree";

export type LocationCatalogue = {
  nodes: LocationNode[];
  aliases: LocationAliasRow[];
  names: Array<LocationNameRow & { id: string; reason: string | null }>;
  /** merged-away id → survivor id */
  redirects: Map<string, string>;
};

/** Every location in the organisation (retired and merged ones too). */
export const loadLocationCatalogue = cache(async function loadLocationCatalogue(
  organizationId: string,
): Promise<LocationCatalogue> {
  const [nodes, aliases, names, redirects] = await Promise.all([
    prisma.location.findMany({
      where: { organizationId },
      select: { id: true, parentId: true, code: true, name: true, kind: true, status: true },
    }),
    prisma.locationAlias.findMany({
      where: { location: { organizationId } },
      select: { locationId: true, alias: true },
      orderBy: { alias: "asc" },
    }),
    prisma.locationName.findMany({
      where: { location: { organizationId } },
      select: { id: true, locationId: true, name: true, effectiveFrom: true, effectiveUntil: true, reason: true },
      orderBy: { effectiveFrom: "asc" },
    }),
    prisma.locationRedirect.findMany({
      where: { organizationId },
      select: { fromLocationId: true, toLocationId: true },
    }),
  ]);
  return {
    nodes,
    aliases,
    names,
    redirects: new Map(redirects.map((r) => [r.fromLocationId, r.toLocationId])),
  };
});

export type LocationDirectoryRow = LocationNode & {
  depth: number;
  path: string;
  aliases: string[];
  formerNames: string[];
  /** When this record was merged into another. */
  mergedInto: { id: string; path: string } | null;
  /** Assets whose current location is exactly this one (not archived). */
  assetCount: number;
};

/**
 * The location tree for the locations page, optionally filtered: a search
 * matches current names, former names, aliases and codes, and keeps the
 * matches' ancestors so the path still reads.
 */
export async function getLocationDirectory(
  organizationId: string,
  query = "",
  /** Only for organisation-wide manage_locations: whole-register counts. */
  includeAssetCounts = false,
): Promise<LocationDirectoryRow[]> {
  const [catalogue, counts] = await Promise.all([
    loadLocationCatalogue(organizationId),
    includeAssetCounts
      ? prisma.asset.groupBy({
          by: ["locationId"],
          where: { organizationId, archivedAt: null, locationId: { not: null } },
          _count: { _all: true },
        })
      : Promise.resolve([]),
  ]);
  const count = new Map(counts.map((c) => [c.locationId, c._count._all]));
  const wanted = normalizeLocationName(query);
  let visible = catalogue.nodes;
  if (wanted) {
    const hits = new Set(
      catalogue.nodes
        .filter(
          (node) =>
            normalizeLocationName(node.name).includes(wanted) ||
            node.code.toLowerCase().includes(query.trim().toLowerCase()) ||
            catalogue.aliases.some(
              (a) => a.locationId === node.id && normalizeLocationName(a.alias).includes(wanted),
            ) ||
            catalogue.names.some(
              (n) => n.locationId === node.id && normalizeLocationName(n.name).includes(wanted),
            ),
        )
        .map((node) => node.id),
    );
    // Keep ancestors so every hit shows under its building.
    const parent = new Map(catalogue.nodes.map((n) => [n.id, n.parentId]));
    for (const id of [...hits]) {
      let up = parent.get(id) ?? null;
      while (up && !hits.has(up)) {
        hits.add(up);
        up = parent.get(up) ?? null;
      }
    }
    visible = catalogue.nodes.filter((node) => hits.has(node.id));
  }
  return locationTreeOrder(visible).map((node) => {
    const survivor = catalogue.redirects.has(node.id)
      ? resolveLocationRedirect(node.id, catalogue.redirects)
      : null;
    return {
      ...node,
      path: locationPathLabel(node.id, catalogue.nodes),
      aliases: catalogue.aliases.filter((a) => a.locationId === node.id).map((a) => a.alias),
      formerNames: [
        ...new Set(
          catalogue.names
            .filter((n) => n.locationId === node.id && n.effectiveUntil !== null && n.name !== node.name)
            .map((n) => n.name),
        ),
      ],
      mergedInto: survivor ? { id: survivor, path: locationPathLabel(survivor, catalogue.nodes) } : null,
      assetCount: count.get(node.id) ?? 0,
    };
  });
}

export type LocationDetail = {
  node: LocationNode;
  path: string;
  createdAt: string;
  names: Array<{ id: string; name: string; effectiveFrom: string; effectiveUntil: string | null; reason: string | null }>;
  aliases: Array<{ id: string; alias: string }>;
  children: Array<{ id: string; name: string; kind: string | null; status: string }>;
  /** Locations merged into this one. */
  mergedFrom: Array<{ id: string; code: string; name: string }>;
  /** Assets here or below, inside the viewer's scope. */
  assets: Array<{ id: string; assetNumber: string; label: string; locationPath: string }>;
  assetsBelowCount: number;
};

/**
 * One location for the location page. A merged-away id resolves to the
 * survivor (`redirectedFrom` says so), so old links and labels keep working.
 */
export async function getLocationDetail(
  organizationId: string,
  requestedId: string,
  access: AssetAccess,
): Promise<{ detail: LocationDetail; redirectedFrom: { id: string; name: string; code: string } | null } | null> {
  const catalogue = await loadLocationCatalogue(organizationId);
  const id = resolveLocationRedirect(requestedId, catalogue.redirects);
  const node = catalogue.nodes.find((n) => n.id === id);
  if (!node) return null;
  const requested =
    id !== requestedId ? catalogue.nodes.find((n) => n.id === requestedId) ?? null : null;

  const subtree = [...locationSubtree(id, catalogue.nodes)];
  const [row, aliasRows, assets] = await Promise.all([
    prisma.location.findUniqueOrThrow({ where: { id }, select: { createdAt: true } }),
    prisma.locationAlias.findMany({ where: { locationId: id }, select: { id: true, alias: true }, orderBy: { alias: "asc" } }),
    prisma.asset.findMany({
      where: {
        AND: [{ organizationId, archivedAt: null, locationId: { in: subtree } }, access.where("view")],
      },
      orderBy: { assetNumber: "asc" },
      take: 200,
      select: { id: true, assetNumber: true, manufacturer: true, modelName: true, assetType: true, locationId: true },
    }),
  ]);

  return {
    redirectedFrom: requested ? { id: requested.id, name: requested.name, code: requested.code } : null,
    detail: {
      node,
      path: locationPathLabel(id, catalogue.nodes),
      createdAt: row.createdAt.toISOString(),
      names: catalogue.names
        .filter((n) => n.locationId === id)
        .map((n) => ({
          id: n.id,
          name: n.name,
          effectiveFrom: new Date(n.effectiveFrom).toISOString(),
          effectiveUntil: n.effectiveUntil ? new Date(n.effectiveUntil).toISOString() : null,
          reason: n.reason,
        })),
      aliases: aliasRows,
      children: locationTreeOrder(catalogue.nodes.filter((n) => n.parentId === id)).map((n) => ({
        id: n.id,
        name: n.name,
        kind: n.kind,
        status: n.status,
      })),
      mergedFrom: [...catalogue.redirects]
        .filter(([, to]) => to === id)
        .flatMap(([from]) => {
          const merged = catalogue.nodes.find((n) => n.id === from);
          return merged ? [{ id: merged.id, code: merged.code, name: merged.name }] : [];
        }),
      assets: assets.map((asset) => ({
        id: asset.id,
        assetNumber: asset.assetNumber,
        label: [asset.manufacturer, asset.modelName].filter(Boolean).join(" ") || asset.assetType,
        locationPath: asset.locationId ? locationPathLabel(asset.locationId, catalogue.nodes) : "",
      })),
      assetsBelowCount: assets.length,
    },
  };
}

export type LocationMergePreview = {
  assets: number;
  assignments: number;
  children: number;
  aliases: number;
  grants: number;
  workLocations: number;
  announcements: number;
  policies: number;
  campaigns: number;
};

/** What a merge would move (shown before confirming, recorded after). */
export async function getLocationMergePreview(
  organizationId: string,
  sourceId: string,
): Promise<LocationMergePreview> {
  const [assets, assignments, children, aliases, grants, workLocations, announcements, policies, campaigns] =
    await Promise.all([
      prisma.asset.count({ where: { organizationId, locationId: sourceId } }),
      prisma.assetAssignment.count({ where: { locationId: sourceId } }),
      prisma.location.count({ where: { parentId: sourceId } }),
      prisma.locationAlias.count({ where: { locationId: sourceId } }),
      prisma.assetAccessGrant.count({ where: { organizationId, locationIds: { has: sourceId } } }),
      prisma.employeeWorkLocation.count({ where: { organizationId, locationId: sourceId } }),
      prisma.announcement.count({ where: { organizationId, audienceKind: "LOCATION", audienceIds: { has: sourceId } } }),
      prisma.policy.count({ where: { organizationId, audienceKind: "LOCATION", audienceIds: { has: sourceId } } }),
      prisma.assetVerificationCampaign.count({ where: { organizationId, scopeLocationId: sourceId } }),
    ]);
  return { assets, assignments, children, aliases, grants, workLocations, announcements, policies, campaigns };
}

/** Active locations as pickers show them: tree order, full path. */
export async function getLocationOptions(
  organizationId: string,
): Promise<Array<{ id: string; code: string; name: string; depth: number }>> {
  const catalogue = await loadLocationCatalogue(organizationId);
  const active = catalogue.nodes.filter((n) => n.status === "ACTIVE");
  return locationTreeOrder(active).map((node) => ({
    id: node.id,
    code: node.code,
    // The path, because names repeat across floors and buildings.
    name: locationPathLabel(node.id, catalogue.nodes),
    depth: node.depth,
  }));
}

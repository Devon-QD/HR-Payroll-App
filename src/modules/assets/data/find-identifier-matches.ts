import "server-only";

import { prisma } from "@/lib/prisma";
import type { AssetAccess } from "@/src/modules/assets/authz/asset-access";
import { identifierKey } from "@/src/modules/assets/lib/asset-certainty";

export type IdentifierField = "serialNumber" | "assetTag";

export type IdentifierMatch = {
  field: IdentifierField;
  /** "asset": already on the register; "draft": a new asset waiting for review. */
  source: "asset" | "draft";
  /** Shown only when the person may open that asset. */
  assetNumber: string | null;
  assetId: string | null;
  name: string | null;
};

export const IDENTIFIER_FIELD_LABELS: Record<IdentifierField, string> = {
  serialNumber: "serial number",
  assetTag: "asset tag",
};

/**
 * Assets and pending new-asset drafts whose serial number or tag matches,
 * ignoring spaces, dashes and case (the same key the database keeps unique).
 * Placeholders such as "N/A" never match.
 */
export async function findIdentifierMatches(
  organizationId: string,
  input: { serialNumber?: string | null; assetTag?: string | null; excludeAssetId?: string | null; excludeDraftId?: string | null },
  access: AssetAccess | null,
): Promise<IdentifierMatch[]> {
  const serialKey = identifierKey(input.serialNumber);
  const tagKey = identifierKey(input.assetTag);
  if (!serialKey && !tagKey) return [];

  const [assets, drafts] = await Promise.all([
    prisma.asset.findMany({
      where: {
        organizationId,
        ...(input.excludeAssetId ? { id: { not: input.excludeAssetId } } : {}),
        OR: [
          ...(serialKey ? [{ serialNumberKey: serialKey }] : []),
          ...(tagKey ? [{ assetTagKey: tagKey }] : []),
        ],
      },
      select: {
        id: true,
        assetNumber: true,
        manufacturer: true,
        modelName: true,
        serialNumberKey: true,
        assetTagKey: true,
        category: true,
        locationId: true,
        categoryDefinitionId: true,
        responsibleDepartmentId: true,
      },
      take: 10,
    }),
    prisma.recordDraft.findMany({
      where: {
        organizationId,
        kind: "ASSET",
        status: { in: ["SUBMITTED", "RETURNED"] },
        ...(input.excludeDraftId ? { id: { not: input.excludeDraftId } } : {}),
      },
      select: { id: true, title: true, payload: true },
      take: 200,
    }),
  ]);

  const matches: IdentifierMatch[] = [];
  for (const asset of assets) {
    const visible = access?.canOn("view", asset) ?? false;
    const name = [asset.manufacturer, asset.modelName].filter(Boolean).join(" ") || null;
    const base = {
      source: "asset" as const,
      assetNumber: visible ? asset.assetNumber : null,
      assetId: visible ? asset.id : null,
      name: visible ? name : null,
    };
    if (serialKey && asset.serialNumberKey === serialKey) matches.push({ field: "serialNumber", ...base });
    if (tagKey && asset.assetTagKey === tagKey) matches.push({ field: "assetTag", ...base });
  }
  for (const draft of drafts) {
    const payload = (draft.payload ?? {}) as Record<string, unknown>;
    const read = (key: string) => (typeof payload[key] === "string" ? (payload[key] as string) : null);
    // A bulk-receive draft lists several serials, one per line.
    const serials = [read("serialNumber"), ...(read("serialNumbers")?.split(/\r?\n/) ?? [])];
    const base = { source: "draft" as const, assetNumber: null, assetId: null, name: draft.title };
    if (serialKey && serials.some((value) => identifierKey(value) === serialKey)) {
      matches.push({ field: "serialNumber", ...base });
    }
    if (tagKey && identifierKey(read("assetTag")) === tagKey) matches.push({ field: "assetTag", ...base });
  }
  return matches;
}

/** One sentence for a match, for the form and for errors. */
export function describeIdentifierMatch(match: IdentifierMatch): string {
  const what = IDENTIFIER_FIELD_LABELS[match.field];
  if (match.source === "draft") return `A new asset waiting for review (${match.name ?? "untitled"}) has this ${what}.`;
  if (match.assetNumber) {
    return `${match.assetNumber}${match.name ? ` (${match.name})` : ""} already has this ${what}.`;
  }
  return `An asset outside your access already has this ${what}.`;
}

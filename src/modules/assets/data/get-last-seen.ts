import "server-only";

import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { notSeenSince, type LastSeen, type SeenHow } from "@/src/modules/assets/lib/asset-seen";

/**
 * Every record that means somebody had the asset in front of them. Marking it
 * lost, deleting its place or joining two places does not count as seeing it.
 */
const SEEN = Prisma.sql`
  SELECT "assetId", "seenAt" AS "at", 'SEEN' AS "how" FROM "assets"."asset_sightings"
  UNION ALL
  SELECT "assetId", "observedAt", 'VERIFIED' FROM "assets"."asset_verification_lines" WHERE "observedAt" IS NOT NULL AND "observation" IN ('OK', 'DAMAGED', 'UNEXPECTED')
  UNION ALL
  SELECT "assetId", "assignedAt", 'GIVEN' FROM "assets"."asset_assignments"
  UNION ALL
  SELECT "assetId", "returnedAt", 'RETURNED' FROM "assets"."asset_assignments" WHERE "returnedAt" IS NOT NULL
  UNION ALL
  SELECT "assetId", "receiptAcknowledgedAt", 'RECEIPT' FROM "assets"."asset_assignments" WHERE "receiptAcknowledgedAt" IS NOT NULL
  UNION ALL
  SELECT "assetId", "changedAt", 'MOVED' FROM "assets"."asset_place_changes" WHERE "source" IN ('EDIT', 'CUSTODY')`;

export async function loadLastSeen(assetIds: readonly string[]): Promise<Map<string, LastSeen>> {
  if (assetIds.length === 0) return new Map();
  const rows = await prisma.$queryRaw<{ assetId: string; at: Date; how: SeenHow }[]>`
    SELECT DISTINCT ON (s."assetId") s."assetId", s."at", s."how"
    FROM (${SEEN}) s
    WHERE s."assetId" IN (${Prisma.join([...assetIds])})
    ORDER BY s."assetId", s."at" DESC`;
  return new Map(rows.map((row) => [row.assetId, { at: row.at.toISOString(), how: row.how }]));
}

/** Assets in use that nobody has seen for six months. One added since then is not late yet. */
export async function listNotSeenIds(organizationId: string, now = new Date()): Promise<string[]> {
  const cutoff = notSeenSince(now);
  const rows = await prisma.$queryRaw<{ id: string }[]>`
    SELECT a."id" FROM "assets"."assets" a
    WHERE a."organizationId" = ${organizationId}
      AND a."archivedAt" IS NULL
      AND a."status" NOT IN ('RETIRED', 'LOST', 'STOLEN')
      AND a."createdAt" < ${cutoff}
      AND NOT EXISTS (SELECT 1 FROM (${SEEN}) s WHERE s."assetId" = a."id" AND s."at" >= ${cutoff})`;
  return rows.map((row) => row.id);
}

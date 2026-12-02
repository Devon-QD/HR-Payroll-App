import type { ArchivedItemKind } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";

/**
 * Per-person archive (core.user_archives): hides a conversation, one of my
 * own help requests or a notification from that person's lists only. It
 * never touches the item itself, the desk or anyone else's view. Callers
 * check the person may see each item before archiving it.
 */
export const ARCHIVE_BATCH_LIMIT = 200;

export async function archiveFor(userId: string, kind: ArchivedItemKind, itemIds: string[]): Promise<number> {
  const ids = [...new Set(itemIds)].slice(0, ARCHIVE_BATCH_LIMIT);
  if (ids.length === 0) return 0;
  const now = new Date();
  await prisma.$transaction(
    ids.map((itemId) =>
      prisma.userArchive.upsert({
        where: { userId_kind_itemId: { userId, kind, itemId } },
        create: { userId, kind, itemId, archivedAt: now },
        update: { archivedAt: now },
      }),
    ),
  );
  return ids.length;
}

export async function unarchiveFor(userId: string, kind: ArchivedItemKind, itemIds: string[]): Promise<number> {
  const ids = [...new Set(itemIds)].slice(0, ARCHIVE_BATCH_LIMIT);
  if (ids.length === 0) return 0;
  const result = await prisma.userArchive.deleteMany({ where: { userId, kind, itemId: { in: ids } } });
  return result.count;
}

/** itemId → archivedAt for this person's archived items of one kind. */
export async function archivedAtMap(userId: string, kind: ArchivedItemKind, itemIds?: string[]): Promise<Map<string, Date>> {
  if (itemIds && itemIds.length === 0) return new Map();
  const rows = await prisma.userArchive.findMany({
    where: { userId, kind, ...(itemIds ? { itemId: { in: itemIds } } : {}) },
    select: { itemId: true, archivedAt: true },
  });
  return new Map(rows.map((r) => [r.itemId, r.archivedAt]));
}

/** Opaque markers so the live list notices archiving in another tab. */
export async function archiveMarkers(userId: string, kinds: ArchivedItemKind[]): Promise<string[]> {
  const rows = await prisma.userArchive.findMany({
    where: { userId, kind: { in: kinds } },
    select: { kind: true, itemId: true, archivedAt: true },
    orderBy: [{ kind: "asc" }, { itemId: "asc" }],
  });
  return rows.map((r) => `a:${r.kind}:${r.itemId}:${r.archivedAt.getTime()}`);
}

// ── Deleted for me (core.user_deleted_items) ─────────────────────────────

/** Marks items deleted from this person's side only (now, or again). */
export async function deleteFor(userId: string, kind: ArchivedItemKind, itemIds: string[]): Promise<number> {
  const ids = [...new Set(itemIds)].slice(0, ARCHIVE_BATCH_LIMIT);
  if (ids.length === 0) return 0;
  const now = new Date();
  await prisma.$transaction(
    ids.map((itemId) =>
      prisma.userDeletedItem.upsert({
        where: { userId_kind_itemId: { userId, kind, itemId } },
        create: { userId, kind, itemId, deletedAt: now },
        update: { deletedAt: now },
      }),
    ),
  );
  return ids.length;
}

/** itemId → deletedAt for this person's deleted items of one kind. */
export async function deletedAtMap(userId: string, kind: ArchivedItemKind, itemIds?: string[]): Promise<Map<string, Date>> {
  if (itemIds && itemIds.length === 0) return new Map();
  const rows = await prisma.userDeletedItem.findMany({
    where: { userId, kind, ...(itemIds ? { itemId: { in: itemIds } } : {}) },
    select: { itemId: true, deletedAt: true },
  });
  return new Map(rows.map((r) => [r.itemId, r.deletedAt]));
}

/** Opaque markers so the live list notices a delete in another tab. */
export async function deletedMarkers(userId: string, kinds: ArchivedItemKind[]): Promise<string[]> {
  const rows = await prisma.userDeletedItem.findMany({
    where: { userId, kind: { in: kinds } },
    select: { kind: true, itemId: true, deletedAt: true },
    orderBy: [{ kind: "asc" }, { itemId: "asc" }],
  });
  return rows.map((r) => `d:${r.kind}:${r.itemId}:${r.deletedAt.getTime()}`);
}

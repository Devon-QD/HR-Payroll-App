import { prisma } from "@/lib/prisma";

export type StoredFileVersionEntry = {
  id: string;
  fileName: string;
  mimeType: string | null;
  fileSize: number | null;
  uploadedAt: string;
  uploadedByName: string | null;
  archivedAt: string | null;
  legalHold: boolean;
  isCurrent: boolean;
  /** 1 = oldest in the chain. */
  versionNumber: number;
  /** False when soft-archived (binary may be purged). */
  downloadAvailable: boolean;
};

type StoredFileVersionRow = {
  id: string;
  fileName: string;
  mimeType: string | null;
  fileSize: number | null;
  uploadedAt: Date;
  archivedAt: Date | null;
  legalHold: boolean;
  replacesFileId: string | null;
  uploadedBy: {
    firstName: string;
    lastName: string;
  } | null;
};

const versionSelect = {
  id: true,
  fileName: true,
  mimeType: true,
  fileSize: true,
  uploadedAt: true,
  archivedAt: true,
  legalHold: true,
  replacesFileId: true,
  uploadedBy: {
    select: {
      firstName: true,
      lastName: true,
    },
  },
} as const;

function toEntry(
  row: StoredFileVersionRow,
  currentId: string,
  versionNumber: number,
): StoredFileVersionEntry {
  const uploadedByName = row.uploadedBy
    ? `${row.uploadedBy.firstName} ${row.uploadedBy.lastName}`.trim()
    : null;

  return {
    id: row.id,
    fileName: row.fileName,
    mimeType: row.mimeType,
    fileSize: row.fileSize,
    uploadedAt: row.uploadedAt.toISOString(),
    uploadedByName: uploadedByName || null,
    archivedAt: row.archivedAt?.toISOString() ?? null,
    legalHold: row.legalHold,
    isCurrent: row.id === currentId,
    versionNumber,
    downloadAvailable: row.archivedAt == null,
  };
}

/**
 * Collect the full StoredFile version family for a current pointer.
 * Walks `replacesFileId` to the root, then fans out via `replacedBy` so
 * restores that re-point the current id still show the full history.
 */
export async function getStoredFileVersionChain(
  currentFileId: string | null | undefined,
): Promise<StoredFileVersionEntry[]> {
  if (!currentFileId) {
    return [];
  }

  const byId = new Map<string, StoredFileVersionRow>();
  let cursor: string | null = currentFileId;
  let guard = 0;

  while (cursor && guard < 50) {
    guard += 1;
    if (byId.has(cursor)) {
      break;
    }

    const row: StoredFileVersionRow | null = await prisma.storedFile.findUnique({
      where: { id: cursor },
      select: versionSelect,
    });

    if (!row) {
      break;
    }

    byId.set(row.id, row);
    cursor = row.replacesFileId;
  }

  if (byId.size === 0) {
    return [];
  }

  const root =
    [...byId.values()].find((row) => {
      if (!row.replacesFileId) {
        return true;
      }
      return !byId.has(row.replacesFileId);
    }) ?? byId.get(currentFileId);

  if (!root) {
    return [];
  }

  const queue = [root.id];
  while (queue.length > 0) {
    const id = queue.shift()!;
    const children = await prisma.storedFile.findMany({
      where: { replacesFileId: id },
      select: versionSelect,
    });

    for (const child of children) {
      if (byId.has(child.id)) {
        continue;
      }
      byId.set(child.id, child);
      queue.push(child.id);
    }
  }

  const ordered = [...byId.values()].sort(
    (a, b) => a.uploadedAt.getTime() - b.uploadedAt.getTime(),
  );

  return ordered.map((row, index) =>
    toEntry(row, currentFileId, index + 1),
  );
}

/** True when `candidateId` belongs to the version family of `currentFileId`. */
export async function isStoredFileInVersionChain(
  currentFileId: string | null | undefined,
  candidateId: string,
): Promise<boolean> {
  if (!currentFileId) {
    return false;
  }

  if (currentFileId === candidateId) {
    return true;
  }

  const chain = await getStoredFileVersionChain(currentFileId);
  return chain.some((entry) => entry.id === candidateId);
}

import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import type { AuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import type { RegistryViewer } from "@/src/modules/registry/data/registry-access";
import { REGISTRY_MODULE_KEY, RegistryError } from "@/src/modules/registry/services/registry-service";

/**
 * Register imports (R4b): each import is a batch that can be undone as a
 * whole, as long as nothing has been built on its records since. Imported
 * numbers were issued elsewhere, so undoing an import moves no counter.
 */

type Db = Prisma.TransactionClient | typeof prisma;
type Meta = Partial<AuditRequestMetadata>;

export type ImportBatchView = {
  id: string;
  fileName: string | null;
  rowCount: number;
  status: string;
  createdAt: Date;
  createdByName: string | null;
  undoneAt: Date | null;
  undoReason: string | null;
  /** Records still in the register from this import. */
  remaining: number;
  /** Why it cannot be undone (empty when it can). */
  blockers: string[];
};

const plural = (count: number, noun: string) => `${count} ${noun}${count === 1 ? "" : "s"}`;

/** Reasons an import may not be undone: anything added to its records since. */
export async function undoImportBlockers(db: Db, organizationId: string, batchId: string): Promise<string[]> {
  const batch = await db.registryImportBatch.findFirst({ where: { id: batchId, organizationId }, select: { status: true } });
  if (!batch) return ["We couldn't find this import. It may have been deleted — refresh the page."];
  if (batch.status !== "ACTIVE") return ["This import has already been undone."];
  const records = await db.registryRecord.findMany({
    where: { organizationId, importBatchId: batchId },
    select: { id: true, version: true, legalHold: true, supersededByRecordId: true },
  });
  const ids = records.map((row) => row.id);
  if (ids.length === 0) return [];
  const [attachments, links, actions, supersedes, correspondence, meetings, decisions, requisitions, spending] = await Promise.all([
    db.registryRecordAttachment.count({ where: { organizationId, recordId: { in: ids } } }),
    db.registryLink.count({
      where: { organizationId, removedAt: null, OR: [{ recordId: { in: ids } }, { targetType: "REGISTRY_RECORD", targetId: { in: ids } }] },
    }),
    db.registryAction.count({ where: { organizationId, recordId: { in: ids } } }),
    db.registryRecord.count({ where: { organizationId, supersededByRecordId: { in: ids } } }),
    db.registryCorrespondence.count({ where: { OR: [{ recordId: { in: ids } }, { responseRecordId: { in: ids } }] } }),
    db.registryMeeting.count({ where: { recordId: { in: ids } } }),
    db.registryDecision.count({
      where: { OR: [{ recordId: { in: ids } }, { meetingRecordId: { in: ids } }, { submissionRecordId: { in: ids } }] },
    }),
    db.registryRequisition.count({ where: { recordId: { in: ids } } }),
    db.registryExpenditure.count({ where: { organizationId, OR: [{ authorityRecordId: { in: ids } }, { requisitionRecordId: { in: ids } }] } }),
  ]);
  const blockers: string[] = [];
  const changed = records.filter((row) => row.version > 1).length;
  const held = records.filter((row) => row.legalHold).length;
  if (changed) blockers.push(`${plural(changed, "imported reference")} ${changed === 1 ? "has" : "have"} been changed since.`);
  if (held) blockers.push(`${plural(held, "imported reference")} ${held === 1 ? "is" : "are"} under legal hold.`);
  if (attachments) blockers.push(`${plural(attachments, "document")} ${attachments === 1 ? "is" : "are"} attached to imported references.`);
  if (links) blockers.push(`Imported references have ${plural(links, "link")}.`);
  if (actions) blockers.push(`Imported references have ${plural(actions, "action")}.`);
  if (supersedes || records.some((row) => row.supersededByRecordId)) blockers.push("Imported references are part of a supersession.");
  if (spending) blockers.push("Spending has been recorded against imported references.");
  if (correspondence + meetings + decisions + requisitions > 0) {
    blockers.push("Imported references now carry correspondence, meeting, decision or requisition details.");
  }
  return blockers;
}

export async function listImportBatches(organizationId: string): Promise<ImportBatchView[]> {
  const batches = await prisma.registryImportBatch.findMany({
    where: { organizationId },
    orderBy: { createdAt: "desc" },
    take: 20,
    include: { _count: { select: { records: true } } },
  });
  const userIds = [...new Set(batches.map((row) => row.createdByUserId).filter((id): id is string => Boolean(id)))];
  const users = userIds.length
    ? await prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, firstName: true, lastName: true, email: true } })
    : [];
  const nameOf = (id: string | null) => {
    const user = users.find((row) => row.id === id);
    return user ? [user.firstName, user.lastName].filter(Boolean).join(" ") || user.email : null;
  };
  return Promise.all(
    batches.map(async (row) => ({
      id: row.id,
      fileName: row.fileName,
      rowCount: row.rowCount,
      status: row.status,
      createdAt: row.createdAt,
      createdByName: nameOf(row.createdByUserId),
      undoneAt: row.undoneAt,
      undoReason: row.undoReason,
      remaining: row._count.records,
      blockers: row.status === "ACTIVE" ? await undoImportBlockers(prisma, organizationId, row.id) : [],
    })),
  );
}

/**
 * Removes every record an import brought in, with its imported issuance and
 * history, and marks the import undone. All or nothing; refused when
 * anything has been added to its records since.
 */
export async function undoImport(viewer: RegistryViewer, batchId: string, reason: string, meta: Meta): Promise<number> {
  if (!viewer.canManage && !viewer.canImport) throw new RegistryError("You don't have access to undo imports. Ask an administrator if you need it.");
  const why = reason.trim();
  if (why.length < 3) throw new RegistryError("Say why the import is being undone.");
  const organizationId = viewer.organizationId;
  return prisma.$transaction(
    async (tx) => {
      // Claim the batch first so two people cannot undo it at once.
      const claimed = await tx.registryImportBatch.updateMany({
        where: { id: batchId, organizationId, status: "ACTIVE" },
        data: { status: "UNDOING" },
      });
      if (claimed.count === 0) throw new RegistryError("This import was not found or has already been undone.");
      await tx.registryImportBatch.update({ where: { id: batchId }, data: { status: "ACTIVE" } });
      const blockers = await undoImportBlockers(tx, organizationId, batchId);
      if (blockers.length > 0) throw new RegistryError(`This import cannot be undone: ${blockers.join(" ")}`);
      const records = await tx.registryRecord.findMany({
        where: { organizationId, importBatchId: batchId },
        select: { id: true, referenceNumber: true },
      });
      const ids = records.map((row) => row.id);
      // The database refuses to delete references except inside an audited removal.
      await tx.$executeRaw`SELECT set_config('app.registry_delete', 'on', true)`;
      await tx.registryRecordActivity.deleteMany({ where: { organizationId, recordId: { in: ids } } });
      await tx.registryLink.deleteMany({
        where: { organizationId, OR: [{ recordId: { in: ids } }, { targetType: "REGISTRY_RECORD", targetId: { in: ids } }] },
      });
      await tx.numberIssuance.deleteMany({ where: { organizationId, registryRecordId: { in: ids }, origin: "IMPORTED" } });
      await tx.registryRecord.deleteMany({ where: { organizationId, id: { in: ids } } });
      await tx.registryImportBatch.update({
        where: { id: batchId },
        data: { status: "UNDONE", undoneAt: new Date(), undoneByUserId: viewer.userId, undoReason: why.slice(0, 500) },
      });
      await recordAuditEvent(tx, {
        ...meta,
        userId: viewer.userId,
        organizationId,
        moduleKey: REGISTRY_MODULE_KEY,
        action: "DELETE",
        entityType: "RegistryImportBatch",
        entityId: batchId,
        description: `Undid an import of ${plural(ids.length, "reference")}: ${why}`,
        oldValues: { references: records.slice(0, 50).map((row) => row.referenceNumber), count: ids.length },
      });
      return ids.length;
    },
    { timeout: 120_000 },
  );
}

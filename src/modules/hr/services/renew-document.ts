import type { Prisma } from "@/generated/prisma/client";
import type { EmployeeStorageIdentity } from "@/src/lib/stored-file";
import { todayIsoDate } from "@/src/lib/today";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { newExpiryProblem, type DocumentKind } from "@/src/modules/hr/lib/document-expiry";
import {
  storeVersionedEmployeeFileAttachment,
  versionedAttachmentUpdateData,
} from "@/src/modules/hr/lib/store-versioned-employee-file-attachment";

type Tx = Prisma.TransactionClient;
type Metadata = { ipAddress?: string | null; userAgent?: string | null; clientHostName?: string | null };

/** A refusal in plain words, shown as it is. */
export class RenewalRefused extends Error {}

const GONE = "We couldn't find this document. It may have been deleted. Refresh the page.";
const ALREADY = "A new copy was already added. Refresh the page.";
const ENTITY = { credential: "EmployeeCredential", training: "EmployeeTrainingRecord" } as const;

export type RenewalInput = {
  kind: DocumentKind;
  id: string;
  /** yyyy-mm-dd */
  expiryDate: string;
  number: string | null;
  /** Training only: the day it was finished. */
  completedAt: string | null;
  file: File;
};

/**
 * Files the new copy as its own entry and points the old one at it. The old
 * entry keeps its date, number and copy, so the file shows both; a required
 * document it filled is filled by the new one. HR and the person use this one path.
 */
export async function renewDocument(
  tx: Tx,
  input: RenewalInput,
  actor: { userId: string; name: string; own: boolean },
  employee: EmployeeStorageIdentity & { id: string; organizationId: string },
  metadata: Metadata,
): Promise<{ id: string; name: string }> {
  const where = { id: input.id, employeeId: employee.id, ...(actor.own ? { employeeVisible: true } : {}) };
  const expiryDate = new Date(`${input.expiryDate}T00:00:00.000Z`);
  const old =
    input.kind === "credential"
      ? await tx.employeeCredential.findFirst({ where })
      : await tx.employeeTrainingRecord.findFirst({ where }).then((row) => (row ? { ...row, name: row.courseName } : null));
  if (!old) throw new RenewalRefused(GONE);
  if (old.renewedById) throw new RenewalRefused(ALREADY);
  const problem = newExpiryProblem(input.expiryDate, old.expiryDate?.toISOString().slice(0, 10) ?? null, todayIsoDate());
  if (problem) throw new RenewalRefused(problem);

  const shared = {
    organizationId: employee.organizationId,
    employeeId: employee.id,
    expiryDate,
    employeeVisible: old.employeeVisible,
    addedByUserId: actor.userId,
  };
  const created =
    "courseName" in old
      ? await tx.employeeTrainingRecord.create({
          data: {
            ...shared,
            courseName: old.courseName,
            provider: old.provider,
            completedAt: new Date(`${input.completedAt ?? todayIsoDate()}T00:00:00.000Z`),
          },
          select: { id: true },
        })
      : await tx.employeeCredential.create({
          data: { ...shared, name: old.name, issuer: old.issuer, referenceNumber: input.number },
          select: { id: true },
        });

  // Claims the old one: two people adding the new copy at once leaves one.
  const claim = { where: { id: old.id, renewedById: null }, data: { renewedById: created.id } };
  const claimed = input.kind === "credential" ? await tx.employeeCredential.updateMany(claim) : await tx.employeeTrainingRecord.updateMany(claim);
  if (claimed.count !== 1) throw new RenewalRefused(ALREADY);

  const stored = await storeVersionedEmployeeFileAttachment(
    {
      organizationId: employee.organizationId,
      employee,
      recordType: input.kind === "credential" ? "credentials" : "training",
      recordId: created.id,
      file: input.file,
      uploadedByUserId: actor.userId,
    },
    tx,
  );
  const attach = { where: { id: created.id }, data: versionedAttachmentUpdateData(stored) };
  if (input.kind === "credential") {
    await tx.employeeCredential.update(attach);
    await tx.employeeFileChecklistItem.updateMany({
      where: { employeeId: employee.id, credentialId: old.id },
      data: { credentialId: created.id },
    });
  } else {
    await tx.employeeTrainingRecord.update(attach);
  }

  await recordAuditEvent(tx, {
    userId: actor.userId,
    organizationId: employee.organizationId,
    moduleKey: "hr",
    action: "CREATE",
    entityType: ENTITY[input.kind],
    entityId: created.id,
    description: `${actor.name} added the new “${old.name}” for ${employee.firstName} ${employee.lastName}. The old one stays in the file.`,
    oldValues: { id: old.id, expiryDate: old.expiryDate?.toISOString().slice(0, 10) ?? null },
    newValues: { expiryDate: input.expiryDate },
    ...metadata,
  });
  return { id: created.id, name: old.name };
}

/**
 * Call before deleting an entry. The one it replaced counts again, or, from
 * the middle of the history, is joined to the newer one, so an old document
 * never comes back as expired while a current one is on file.
 */
export async function releaseFromHistory(tx: Tx, kind: DocumentKind, id: string): Promise<void> {
  const select = { renewedById: true, renews: { select: { id: true } } } as const;
  if (kind === "credential") {
    const row = await tx.employeeCredential.findUnique({ where: { id }, select });
    if (!row?.renews) return;
    await tx.employeeCredential.update({ where: { id }, data: { renewedById: null } });
    await tx.employeeCredential.update({ where: { id: row.renews.id }, data: { renewedById: row.renewedById } });
    await tx.employeeFileChecklistItem.updateMany({ where: { credentialId: id }, data: { credentialId: row.renews.id } });
    return;
  }
  const row = await tx.employeeTrainingRecord.findUnique({ where: { id }, select });
  if (!row?.renews) return;
  await tx.employeeTrainingRecord.update({ where: { id }, data: { renewedById: null } });
  await tx.employeeTrainingRecord.update({ where: { id: row.renews.id }, data: { renewedById: row.renewedById } });
}

/**
 * Takes back a new copy added by mistake: the old entry counts again. Only
 * the latest copy, so nothing in the middle of the history can be pulled out.
 */
export async function undoRenewal(
  tx: Tx,
  input: { kind: DocumentKind; newId: string; organizationId: string },
  actor: { userId: string; name: string },
  metadata: Metadata,
): Promise<{ name: string; employeeId: string }> {
  const where = { id: input.newId, organizationId: input.organizationId, renewedById: null, renews: { isNot: null } };
  const select = { id: true, employeeId: true, renews: { select: { id: true } } } as const;
  const row =
    input.kind === "credential"
      ? await tx.employeeCredential.findFirst({ where, select: { ...select, name: true } })
      : await tx.employeeTrainingRecord
          .findFirst({ where, select: { ...select, courseName: true } })
          .then((item) => (item ? { ...item, name: item.courseName } : null));
  if (!row?.renews) throw new RenewalRefused(GONE);
  await releaseFromHistory(tx, input.kind, row.id);
  if (input.kind === "credential") await tx.employeeCredential.delete({ where: { id: row.id } });
  else await tx.employeeTrainingRecord.delete({ where: { id: row.id } });
  await recordAuditEvent(tx, {
    userId: actor.userId,
    organizationId: input.organizationId,
    moduleKey: "hr",
    action: "DELETE",
    entityType: ENTITY[input.kind],
    entityId: row.id,
    description: `${actor.name} took back the new “${row.name}”. The old one counts again.`,
    ...metadata,
  });
  return { name: row.name, employeeId: row.employeeId };
}

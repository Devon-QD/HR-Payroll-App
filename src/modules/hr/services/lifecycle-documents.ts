/**
 * Issuing documents. Each keeps what it said on the day, under its own
 * number. One issued by mistake is cancelled, never changed or deleted.
 */
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { lockAdvisoryXact } from "@/src/lib/db-concurrency";
import { todayIsoDate } from "@/src/lib/today";
import { userNames } from "@/src/lib/user-names";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { DOCUMENT_KINDS, isDocumentKind, needsAssetAccess, parseDocument, type DocumentContent, type DocumentKind } from "@/src/modules/hr/lib/lifecycle-documents";
import { buildDocument } from "@/src/modules/hr/services/lifecycle-document-content";
import type { LifecycleActor } from "@/src/modules/hr/services/lifecycle-tasks";

/** The Asset Register access of whoever is asking. Null = none. */
export type AssetReach = { where: Prisma.AssetWhereInput; everything: boolean } | null;
export type IssueResult = { ok: true; message: string; id: string } | { ok: false; message: string };

export async function issueDocument(actor: LifecycleActor, input: { employeeId: string; kind: DocumentKind }, assets: AssetReach): Promise<IssueResult> {
  if (actor.employeeId === input.employeeId) return { ok: false, message: "Someone else has to issue documents about you." };
  const built = await buildDocument({ organizationId: actor.organizationId, employeeId: input.employeeId, kind: input.kind, assets: assets?.where ?? null });
  if (!built.ok) return built;
  return prisma.$transaction(async (tx) => {
    await lockAdvisoryXact(tx, "lifecycle-documents", actor.organizationId);
    const start = `LD-${todayIsoDate().slice(0, 4)}-`;
    const last = await tx.$queryRaw<{ n: number | null }[]>`SELECT max(substring("reference" from ${start.length + 1}::int)::int) AS n FROM "hr"."lifecycle_documents" WHERE "organizationId" = ${actor.organizationId} AND "reference" LIKE ${`${start}%`}`;
    const reference = `${start}${String((last[0]?.n ?? 0) + 1).padStart(4, "0")}`;
    const row = await tx.lifecycleDocument.create({ data: { organizationId: actor.organizationId, employeeId: input.employeeId, kind: input.kind, reference, content: built.content as unknown as Prisma.InputJsonValue, issuedByUserId: actor.userId }, select: { id: true } });
    await recordAuditEvent(tx, {
      userId: actor.userId, organizationId: actor.organizationId, moduleKey: "hr", action: "CREATE", entityType: "LifecycleDocument", entityId: row.id,
      description: `Issued ${reference}, ${DOCUMENT_KINDS[input.kind].title.toLowerCase()}, for ${built.content.person}.`, newValues: { reference, kind: input.kind, employeeId: input.employeeId }, ...actor.audit,
    });
    return { ok: true, id: row.id, message: `${reference} issued.` };
  });
}

export async function cancelDocument(actor: LifecycleActor, input: { id: string; reason: string }): Promise<{ ok: boolean; message: string }> {
  const reason = input.reason.trim();
  if (reason.length < 3) return { ok: false, message: "Say why it is cancelled." };
  return prisma.$transaction(async (tx) => {
    const row = await tx.lifecycleDocument.findFirst({ where: { id: input.id, organizationId: actor.organizationId }, select: { reference: true, employeeId: true } });
    if (!row || row.employeeId === actor.employeeId) return { ok: false, message: "We couldn't find this document. It may have been deleted — refresh the page." };
    const done = await tx.lifecycleDocument.updateMany({ where: { id: input.id, cancelledAt: null }, data: { cancelledAt: new Date(), cancelledByUserId: actor.userId, cancelReason: reason } });
    if (!done.count) return { ok: false, message: "It is already cancelled." };
    await recordAuditEvent(tx, { userId: actor.userId, organizationId: actor.organizationId, moduleKey: "hr", action: "CANCEL", entityType: "LifecycleDocument", entityId: input.id, description: `Cancelled ${row.reference}.`, newValues: { reason }, ...actor.audit });
    return { ok: true, message: `${row.reference} cancelled. It is kept and prints as cancelled.` };
  });
}

/**
 * Seeing the person's page is not enough for an equipment list: it may name
 * things outside this reader's part of the Asset Register.
 */
export const mayRead = (document: { kind: string; issuedByUserId: string }, viewer: { userId: string }, assets: AssetReach) =>
  isDocumentKind(document.kind) && (!needsAssetAccess(document.kind) || (assets != null && (assets.everything || document.issuedByUserId === viewer.userId)));

export type IssuedDocument = { id: string; reference: string; title: string; issuedAt: string; issuedBy: string; cancelled: { at: string; by: string; reason: string } | null };

export async function listDocuments(organizationId: string, employeeId: string, viewer: { userId: string }, assets: AssetReach): Promise<IssuedDocument[]> {
  const rows = (await prisma.lifecycleDocument.findMany({ where: { organizationId, employeeId }, orderBy: { issuedAt: "desc" }, omit: { content: true }, take: 100 })).filter((r) => mayRead(r, viewer, assets));
  const names = await userNames(rows.flatMap((r) => [r.issuedByUserId, r.cancelledByUserId]));
  return rows.map((r) => ({
    id: r.id, reference: r.reference, title: DOCUMENT_KINDS[r.kind as DocumentKind].title, issuedAt: r.issuedAt.toISOString(), issuedBy: names.get(r.issuedByUserId) ?? "a former user",
    cancelled: r.cancelledAt ? { at: r.cancelledAt.toISOString(), by: names.get(r.cancelledByUserId ?? "") ?? "a former user", reason: r.cancelReason ?? "" } : null,
  }));
}

export async function readDocument(organizationId: string, employeeId: string, id: string, viewer: { userId: string }, assets: AssetReach): Promise<{ issued: IssuedDocument; content: DocumentContent } | null> {
  const row = await prisma.lifecycleDocument.findFirst({ where: { id, organizationId, employeeId } });
  const content = parseDocument(row?.content);
  if (!row || !content || !mayRead(row, viewer, assets)) return null;
  const names = await userNames([row.issuedByUserId, row.cancelledByUserId]);
  return {
    content,
    issued: { id, reference: row.reference, title: content.title, issuedAt: row.issuedAt.toISOString(), issuedBy: names.get(row.issuedByUserId) ?? "a former user", cancelled: row.cancelledAt ? { at: row.cancelledAt.toISOString(), by: names.get(row.cancelledByUserId ?? "") ?? "a former user", reason: row.cancelReason ?? "" } : null },
  };
}

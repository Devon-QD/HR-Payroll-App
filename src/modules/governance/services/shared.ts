import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import type { AuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { lockAdvisoryXact } from "@/src/lib/db-concurrency";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";

export type Actor = { userId: string; organizationId: string; audit?: Partial<AuditRequestMetadata> };
export type Result<T = unknown> = ({ ok: true; message: string } & T) | { ok: false; message: string };
export type Tx = Prisma.TransactionClient;
export const refuse = (message: string): { ok: false; message: string } => ({ ok: false, message });

/** One change to the organisation's authority set-up at a time. */
export async function changing<T>(organizationId: string, work: (tx: Tx) => Promise<T>): Promise<T> {
  return prisma.$transaction(async (tx) => {
    await lockAdvisoryXact(tx, "governance", organizationId);
    return work(tx);
  }, { maxWait: 10_000, timeout: 30_000 });
}

export async function audit(tx: Tx, actor: Actor, input: { action: string; entityType: string; entityId: string; description: string; before?: unknown; after?: unknown }): Promise<void> {
  const plain = (v: unknown) => (v == null ? null : (JSON.parse(JSON.stringify(v)) as Prisma.InputJsonValue));
  await recordAuditEvent(tx, {
    userId: actor.userId, organizationId: actor.organizationId, moduleKey: "governance", action: input.action, entityType: input.entityType, entityId: input.entityId,
    description: input.description, oldValues: plain(input.before), newValues: plain(input.after), ...actor.audit,
  });
}

/** SA-2026-0001, TAC-2026-0042. Called inside `changing`, so numbers never repeat. */
export async function nextReference(tx: Tx, organizationId: string, prefix: "SA" | "TAC", at: Date): Promise<string> {
  const start = `${prefix}-${at.getUTCFullYear()}-`;
  const where = { organizationId, reference: { startsWith: start } };
  const rows = prefix === "SA" ? await tx.signingAuthority.findMany({ where, select: { reference: true } }) : await tx.workflowDelegation.findMany({ where, select: { reference: true } });
  const last = Math.max(0, ...rows.map((r) => Number(r.reference!.slice(start.length)) || 0));
  return `${start}${String(last + 1).padStart(4, "0")}`;
}

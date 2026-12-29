import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { isoDateInTimeZone } from "@/src/lib/today";
import { isDisposalOutcome, isDisposalReason, type DisposalOutcome, type DisposalReason } from "@/src/modules/assets/lib/asset-lifetime";
import { isAssetDisposalStatus, type AssetDisposalStatus } from "@/src/modules/assets/lib/asset-loan";

export type Disposal = {
  status: AssetDisposalStatus;
  on: string | null;
  reason: DisposalReason | null;
  outcome: DisposalOutcome | null;
  proceeds: number | null;
  currency: string | null;
  note: string | null;
  department: { id: string; name: string } | null;
};

const text = (values: unknown, key: string) => {
  const v = values && typeof values === "object" ? (values as Record<string, unknown>)[key] : null;
  return typeof v === "string" && v ? v : null;
};
const dateOnly = (v: string | null) => (v && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null);

/**
 * When and why each of these assets stopped being used. The record comes
 * first. Without one (retired before records were kept) it is read from the
 * log: the last retirement, return as retired or lost in a check, and only
 * when it is newer than the last time the asset was put back in use.
 */
export async function loadDisposals(organizationId: string, assets: readonly { id: string; status: string }[]): Promise<Map<string, Disposal>> {
  const gone = assets.filter((a) => isAssetDisposalStatus(a.status));
  const out = new Map<string, Disposal>();
  if (gone.length === 0) return out;
  const records = await prisma.assetDisposal.findMany({
    where: { organizationId, reversedAt: null, assetId: { in: gone.map((a) => a.id) } },
    select: { assetId: true, status: true, disposedOn: true, reason: true, outcome: true, proceeds: true, currencyCode: true, note: true, department: { select: { id: true, name: true } } },
  });
  for (const r of records) {
    if (!isAssetDisposalStatus(r.status)) continue;
    out.set(r.assetId, {
      status: r.status,
      on: r.disposedOn.toISOString().slice(0, 10),
      reason: isDisposalReason(r.reason) ? r.reason : null,
      outcome: isDisposalOutcome(r.outcome) ? r.outcome : null,
      proceeds: r.proceeds === null ? null : Number(r.proceeds),
      currency: r.currencyCode,
      note: r.note,
      department: r.department,
    });
  }
  const older = new Map(gone.filter((a) => !out.has(a.id)).map((a) => [a.id, a.status as AssetDisposalStatus]));
  if (older.size === 0) return out;

  const events = await prisma.auditEvent.findMany({
    where: { organizationId, moduleKey: "assets", action: { in: ["ASSET_DISPOSED", "ASSET_RETURNED", "ASSET_REINSTATED"] } },
    orderBy: { createdAt: "asc" },
    select: { action: true, entityId: true, newValues: true, oldValues: true, createdAt: true },
  });
  const holders = new Map<string, string>();
  for (const e of events) {
    const values = e.newValues as Prisma.JsonObject | null;
    const children = Array.isArray(values?.childAssetIds) ? values.childAssetIds.filter((c): c is string => typeof c === "string") : [];
    for (const id of [e.entityId, ...children]) {
      const status = id ? older.get(id) : undefined;
      if (!id || !status) continue;
      const said = text(values, e.action === "ASSET_DISPOSED" ? "status" : "nextStatus");
      if (e.action === "ASSET_REINSTATED" || said !== status) {
        out.delete(id);
        continue;
      }
      const holder = text(e.oldValues, "assignedEmployeeId");
      if (holder) holders.set(id, holder);
      else holders.delete(id);
      out.set(id, {
        status,
        on: dateOnly(text(values, "disposedAt") ?? text(values, "returnedAt")),
        reason: status === "RETIRED" ? null : status,
        outcome: null,
        proceeds: null,
        currency: null,
        note: text(values, "notes"),
        department: null,
      });
    }
  }
  // Marked lost while settling a check: the check line keeps the date.
  const missing = [...older].filter(([id, status]) => status === "LOST" && !out.has(id)).map(([id]) => id);
  if (missing.length > 0) {
    const lines = await prisma.assetVerificationLine.findMany({
      where: { assetId: { in: missing }, reconcileAction: "MARK_LOST", reconciledAt: { not: null } },
      orderBy: { reconciledAt: "asc" },
      select: { assetId: true, reconciledAt: true },
    });
    for (const l of lines) out.set(l.assetId, { status: "LOST", on: isoDateInTimeZone(l.reconciledAt!), reason: "LOST", outcome: null, proceeds: null, currency: null, note: null, department: null });
  }
  if (holders.size > 0) {
    // board-allowed: the department of whoever held the asset; Board members hold assets too.
    const people = new Map((await prisma.employee.findMany({ where: { organizationId, id: { in: [...new Set(holders.values())] } }, select: { id: true, department: { select: { id: true, name: true } } } })).map((p) => [p.id, p.department]));
    for (const [id, holder] of holders) {
      const found = out.get(id);
      if (found) found.department = people.get(holder) ?? null;
    }
  }
  return out;
}

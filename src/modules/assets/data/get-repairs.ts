import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";

const iso = (d: Date) => d.toISOString().slice(0, 10);

export type OpenRepair = { fault: string; supplier: string | null; reference: string | null; sentOn: string; dueBackOn: string | null; sentBy: string | null };
export type RepairView = {
  open: OpenRepair | null;
  /** What the person who has it last said is wrong, not dealt with since: offered as the fault. */
  reported: { notes: string; by: string; on: string } | null;
};

/** One asset's repair (the caller has read the asset with scope). */
export async function getAssetRepair(organizationId: string, assetId: string): Promise<RepairView> {
  const [open, lastDone, report] = await Promise.all([
    prisma.assetRepair.findFirst({ where: { organizationId, assetId, backOn: null }, include: { supplier: { select: { name: true } } } }),
    prisma.assetMaintenance.findFirst({ where: { organizationId, assetId, kind: "REPAIR" }, orderBy: { createdAt: "desc" }, select: { createdAt: true } }),
    prisma.assetEssReport.findFirst({
      where: { organizationId, assetId, reportType: "DAMAGE", notes: { not: null } },
      orderBy: { createdAt: "desc" },
      select: { notes: true, createdAt: true, employee: { select: { firstName: true, lastName: true, preferredName: true } } },
    }),
  ]);
  const sender = open?.sentByUserId ? await prisma.user.findUnique({ where: { id: open.sentByUserId }, select: { firstName: true, lastName: true } }) : null;
  const waiting = report && !open && (!lastDone || lastDone.createdAt < report.createdAt) ? report : null;
  return {
    open: open
      ? { fault: open.fault, supplier: open.supplier?.name ?? null, reference: open.reference, sentOn: iso(open.sentOn), dueBackOn: open.dueBackOn ? iso(open.dueBackOn) : null, sentBy: sender ? `${sender.firstName} ${sender.lastName}`.trim() : null }
      : null,
    reported: waiting
      ? { notes: waiting.notes!, by: `${waiting.employee.preferredName?.trim() || waiting.employee.firstName} ${waiting.employee.lastName}`, on: iso(waiting.createdAt) }
      : null,
  };
}

export type RepairOut = { id: string; assetId: string; assetNumber: string; fault: string; supplier: string | null; sentOn: string; dueBackOn: string | null };

/** Everything out for repair that the viewer may see, the most overdue first. */
export async function listRepairsOut(organizationId: string, scope: Prisma.AssetWhereInput): Promise<RepairOut[]> {
  const rows = await prisma.assetRepair.findMany({
    where: { organizationId, backOn: null, asset: { AND: [{ archivedAt: null }, scope] } },
    orderBy: [{ dueBackOn: { sort: "asc", nulls: "last" } }, { sentOn: "asc" }],
    take: 100,
    select: { id: true, fault: true, sentOn: true, dueBackOn: true, supplier: { select: { name: true } }, asset: { select: { id: true, assetNumber: true } } },
  });
  return rows.map((r) => ({ id: r.id, assetId: r.asset.id, assetNumber: r.asset.assetNumber, fault: r.fault, supplier: r.supplier?.name ?? null, sentOn: iso(r.sentOn), dueBackOn: r.dueBackOn ? iso(r.dueBackOn) : null }));
}

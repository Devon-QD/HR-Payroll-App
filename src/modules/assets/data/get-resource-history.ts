import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { formatDisplayDate } from "@/src/lib/format";
import { isoDateInTimeZone } from "@/src/lib/today";
import { labelAssetEnum } from "@/src/modules/assets/lib/asset-enums";
import { DISPOSAL_OUTCOME_LABELS, DISPOSAL_REASON_LABELS } from "@/src/modules/assets/lib/asset-lifetime";
import { assetDisplayName } from "@/src/modules/assets/lib/employee-assigned-asset";
import { employeeDisplayName } from "@/src/modules/assets/lib/employee-label";
import { MAINTENANCE_KIND_LABELS, type MaintenanceKind } from "@/src/modules/assets/lib/maintenance";
import { REPAIR_RESULT_LABELS, type RepairResult } from "@/src/modules/assets/lib/repairs";
import { backAt, isDateOnly, newestFirst, outAt, type HistoryEvent } from "@/src/modules/assets/lib/resource-history";
import { quantityLabel } from "@/src/modules/inventory/lib/levels";
import type { Within } from "@/src/modules/inventory/lib/stock-registers";

export type HistoryOf = { assetId: string } | { employeeId: string } | { locationIds: readonly string[] };
export type HistoryLimit = {
  /** The assets the viewer may see. */
  assets: Prisma.AssetWhereInput;
  /** The stock the viewer may see; null = all, undefined = none. */
  stock: Within | undefined;
  /** May see what this asset cost (asset pages only). */
  showsCost?: boolean;
  /** Newest of each kind to read, for a short list. */
  take?: number;
};

/** Newest of each kind read; the page says so when there may be more. */
const MOST = 200;

const day = (at: Date) => (isDateOnly(at) ? at.toISOString().slice(0, 10) : isoDateInTimeZone(at));
const said = (...parts: (string | null | undefined | false)[]) => parts.filter(Boolean).join(" · ") || null;
const person = { select: { firstName: true, lastName: true, preferredName: true } } as const;
const assetFields = { select: { id: true, assetNumber: true, manufacturer: true, modelName: true } } as const;
const place = { select: { id: true, name: true } } as const;

const OBSERVED: Record<string, string> = { OK: "Counted, as recorded", MISSING: "Not found in a count", DAMAGED: "Counted, damaged", UNEXPECTED: "Found in a count, not expected" };

/**
 * Everything recorded about an asset, a person's equipment and supplies, or a
 * place: given, returned, moved, repaired, counted and supplies used. It only
 * reads what each part already keeps, so nothing is stored twice.
 */
export async function getResourceHistory(organizationId: string, of: HistoryOf, limit: HistoryLimit): Promise<{ events: HistoryEvent[]; more: boolean }> {
  const TAKE = limit.take ?? MOST;
  const one = "assetId" in of ? of.assetId : null;
  const who = "employeeId" in of ? of.employeeId : null;
  const where = "locationIds" in of ? [...of.locationIds] : null;
  const asset = limit.assets;
  const none = Promise.resolve([] as never[]);
  const stockItems = limit.stock === undefined ? null : limit.stock ? { categoryId: { in: [...limit.stock] } } : {};

  const [assignments, changes, sightings, counts, repairs, visits, damage, disposals, movements, self] = await Promise.all([
    prisma.assetAssignment.findMany({
      where: { organizationId, asset, ...(one ? { assetId: one } : who ? { employeeId: who } : { locationId: { in: where! } }) },
      orderBy: { assignedAt: "desc" },
      take: TAKE,
      include: { asset: assetFields, employee: person, location: place, assignedBy: { select: { firstName: true, lastName: true } }, returnedBy: { select: { firstName: true, lastName: true } } },
    }),
    who
      ? none
      : prisma.assetPlaceChange.findMany({
          where: { organizationId, asset, source: { not: "NEW" }, ...(one ? { assetId: one } : { OR: [{ fromLocationId: { in: where! } }, { toLocationId: { in: where! } }] }) },
          orderBy: { changedAt: "desc" },
          take: TAKE,
          include: { asset: assetFields, fromLocation: place, toLocation: place },
        }),
    one ? prisma.assetSighting.findMany({ where: { organizationId, assetId: one, asset }, orderBy: { seenAt: "desc" }, take: TAKE, include: { location: place } }) : none,
    one ? prisma.assetVerificationLine.findMany({ where: { organizationId, assetId: one, asset, observedAt: { not: null } }, orderBy: { observedAt: "desc" }, take: TAKE, include: { campaign: { select: { id: true, name: true } } } }) : none,
    one ? prisma.assetRepair.findMany({ where: { organizationId, assetId: one, asset }, orderBy: { sentOn: "desc" }, take: TAKE, include: { supplier: { select: { name: true } }, maintenance: { select: { id: true, title: true, cost: true, currencyCode: true } } } }) : none,
    one ? prisma.assetMaintenance.findMany({ where: { organizationId, assetId: one, asset, repair: { is: null } }, orderBy: { performedOn: "desc" }, take: TAKE, include: { supplier: { select: { name: true } } } }) : none,
    where ? none : prisma.assetEssReport.findMany({ where: { organizationId, asset, reportType: "DAMAGE", ...(one ? { assetId: one } : { employeeId: who! }) }, orderBy: { createdAt: "desc" }, take: TAKE, include: { asset: assetFields, employee: person } }),
    one ? prisma.assetDisposal.findMany({ where: { organizationId, assetId: one, asset }, orderBy: { disposedOn: "desc" }, take: TAKE }) : none,
    stockItems
      ? prisma.inventoryTransaction.findMany({
          where: {
            organizationId,
            status: "POSTED",
            reversesId: null,
            reversedBy: { is: null },
            lines: { some: { item: stockItems, ...(where ? { OR: [{ fromLocationId: { in: where } }, { toLocationId: { in: where } }] } : {}) } },
            ...(one ? { type: { in: ["ISSUE", "RETURN"] }, recipientAssetId: one } : who ? { type: { in: ["ISSUE", "RETURN"] }, recipientEmployeeId: who } : { type: { in: ["RECEIPT", "ISSUE", "RETURN", "TRANSFER"] } }),
          },
          orderBy: { occurredAt: "desc" },
          take: TAKE,
          include: {
            recipientEmployee: person,
            recipientDepartment: { select: { name: true } },
            recipientLocation: place,
            recipientAsset: { select: { id: true, assetNumber: true } },
            supplier: { select: { name: true } },
            lines: { where: { item: stockItems }, orderBy: { lineNo: "asc" }, include: { item: { select: { name: true, baseUnit: { select: { name: true, plural: true } } } }, fromLocation: place, toLocation: place } },
          },
        })
      : none,
    one ? prisma.asset.findFirst({ where: { AND: [{ id: one, organizationId }, limit.assets] }, select: { createdAt: true } }) : Promise.resolve(null),
  ]);

  const ids = new Set<string>();
  for (const id of [
    ...changes.map((c) => c.changedByUserId), ...sightings.map((s) => s.seenByUserId), ...counts.map((c) => c.observedByUserId), ...repairs.flatMap((r) => [r.sentByUserId, r.backByUserId]),
    ...visits.map((v) => v.recordedByUserId), ...disposals.flatMap((d) => [d.createdByUserId, d.reversedByUserId]), ...movements.map((m) => m.postedByUserId ?? m.createdByUserId),
  ]) if (id) ids.add(id);
  const users = ids.size ? await prisma.user.findMany({ where: { id: { in: [...ids] }, organizationId }, select: { id: true, firstName: true, lastName: true } }) : [];
  const names = new Map(users.map((u) => [u.id, `${u.firstName} ${u.lastName}`.trim()]));
  // A machine outside the viewer's registers is not named.
  const machines = [...new Set(movements.flatMap((m) => m.recipientAsset?.id ?? []))];
  const seen = new Set(machines.length ? (await prisma.asset.findMany({ where: { AND: [{ id: { in: machines }, organizationId }, limit.assets] }, select: { id: true } })).map((a) => a.id) : []);
  const machineOf = (m: (typeof movements)[number]) => (m.recipientAsset && seen.has(m.recipientAsset.id) ? m.recipientAsset.assetNumber : null);
  const by = (id: string | null) => (id ? (names.get(id) ?? null) : null);
  const signed = (u: { firstName: string; lastName: string } | null) => (u ? `${u.firstName} ${u.lastName}`.trim() : null);
  /** On the asset's own page its name is not repeated. */
  const about = (a: { id: string; assetNumber: string; manufacturer: string | null; modelName: string | null }) => (one ? null : { id: a.id, number: a.assetNumber, name: assetDisplayName(a) });
  const link = (a: { id: string }) => (one ? null : `/assets/${a.id}`);
  const money = (value: { toString(): string } | null | undefined, currency: string) => (limit.showsCost && value != null ? new Intl.NumberFormat("en-TT", { style: "currency", currency, currencyDisplay: "narrowSymbol" }).format(Number(value.toString())) : null);

  const events: HistoryEvent[] = [];
  const add = (event: HistoryEvent) => void events.push(event);

  for (const row of assignments) {
    const holder = row.employee ? employeeDisplayName(row.employee) : (row.location?.name ?? "someone");
    const out = outAt(row.assignedAt, row.createdAt);
    const loan = row.assignmentType === "LOAN";
    add({
      id: `given-${row.id}`, group: "hands", on: day(row.assignedAt), sort: out, by: signed(row.assignedBy), asset: about(row.asset), href: link(row.asset),
      title: who ? (loan ? "Lent" : "Given out") : `${loan ? "Lent" : "Given"} to ${holder}`,
      detail: said(row.notes, row.expectedReturnAt && `Due back ${formatDisplayDate(day(row.expectedReturnAt))}`, row.conditionAtIssue && `Condition: ${labelAssetEnum(row.conditionAtIssue).toLowerCase()}`),
    });
    if (row.receiptAcknowledgedAt) add({ id: `receipt-${row.id}`, group: "hands", on: day(row.receiptAcknowledgedAt), sort: row.receiptAcknowledgedAt.getTime(), by: null, asset: about(row.asset), href: link(row.asset), title: who ? "Confirmed they received it" : `${holder} confirmed receipt`, detail: null });
    if (row.returnedAt) add({
      id: `back-${row.id}`, group: "hands", on: day(row.returnedAt), sort: backAt(row.returnedAt, out), by: signed(row.returnedBy), asset: about(row.asset), href: link(row.asset),
      title: who ? "Taken back" : `Taken back from ${holder}`,
      detail: said(row.returnNotes, row.conditionAtReturn && `Condition: ${labelAssetEnum(row.conditionAtReturn).toLowerCase()}`),
    });
  }

  for (const row of changes) {
    if (row.fromLocationId && row.fromLocationId === row.toLocationId) continue;
    const at = row.changedAt.getTime();
    // Giving it to an office is already told by the hand-over.
    if (row.source === "CUSTODY" && row.toLocationId && assignments.some((a) => a.assetId === row.assetId && a.locationId === row.toLocationId && Math.abs(a.createdAt.getTime() - at) < 60_000)) continue;
    const from = row.fromLocation?.name ?? row.fromPlaceName;
    const to = row.toLocation?.name ?? row.toPlaceName;
    const came = where ? Boolean(row.toLocationId && where.includes(row.toLocationId)) : false;
    // Between two rooms of the same place: it neither came nor left.
    const inside = came && Boolean(row.fromLocationId && where!.includes(row.fromLocationId));
    add({
      id: `move-${row.id}`, group: "moves", on: day(row.changedAt), sort: at, by: by(row.changedByUserId), asset: about(row.asset), href: link(row.asset),
      title: !where || inside ? (to ? (from ? `Moved from ${from} to ${to}` : `Placed at ${to}`) : `Taken out of ${from ?? "its place"}`) : came ? `Came in${from ? ` from ${from}` : ""}` : `Left${to ? ` for ${to}` : ""}`,
      detail: row.source === "PLACE_DELETED" ? "The place was deleted" : row.source === "CHECK" ? "During a check" : null,
    });
  }

  for (const row of sightings) add({ id: `seen-${row.id}`, group: "counts", on: day(row.seenAt), sort: row.seenAt.getTime(), by: by(row.seenByUserId), asset: null, href: null, title: row.location ? `Seen at ${row.location.name}` : "Seen", detail: null });
  for (const row of counts) add({
    id: `count-${row.id}`, group: "counts", on: day(row.observedAt!), sort: row.observedAt!.getTime(), by: by(row.observedByUserId), asset: null, href: `/assets/verifications/${row.campaign.id}`,
    title: OBSERVED[row.observation] ?? "Counted", detail: said(row.campaign.name, row.observedNotes),
  });

  for (const row of repairs) {
    const sent = outAt(row.sentOn, row.createdAt);
    add({ id: `sent-${row.id}`, group: "repairs", on: day(row.sentOn), sort: sent, by: by(row.sentByUserId), asset: null, href: null, title: `Sent for repair${row.supplier ? ` to ${row.supplier.name}` : ""}`, detail: said(row.fault, row.dueBackOn && `Due back ${formatDisplayDate(day(row.dueBackOn))}`) });
    if (row.backOn) {
      const result = row.result as RepairResult | "CLOSED" | null;
      add({
        id: `fixed-${row.id}`, group: "repairs", on: day(row.backOn), sort: backAt(row.backOn, sent), by: by(row.backByUserId), asset: null, href: null,
        title: result === "CLOSED" || !result ? "No longer in repair" : `Back from repair: ${REPAIR_RESULT_LABELS[result].toLowerCase()}`,
        detail: said(row.maintenance?.title, money(row.maintenance?.cost, row.maintenance?.currencyCode ?? "TTD")),
      });
    }
  }
  for (const row of visits) add({
    id: `work-${row.id}`, group: "repairs", on: day(row.performedOn), sort: outAt(row.performedOn, row.createdAt), by: by(row.recordedByUserId), asset: null, href: null,
    title: `${MAINTENANCE_KIND_LABELS[row.kind as MaintenanceKind] ?? "Work"}: ${row.title}`, detail: said(row.supplier?.name, row.reference, money(row.cost, row.currencyCode), row.notes),
  });
  for (const row of damage) add({
    id: `damage-${row.id}`, group: "repairs", on: day(row.createdAt), sort: row.createdAt.getTime(), by: one ? employeeDisplayName(row.employee) : null, asset: about(row.asset), href: link(row.asset),
    title: "Damage reported", detail: said(row.notes, row.conditionReported && `Condition: ${labelAssetEnum(row.conditionReported).toLowerCase()}`),
  });

  for (const row of movements) {
    const items = row.lines.map((l) => `${quantityLabel(Number(l.quantity), l.item.baseUnit)} ${l.item.name}`);
    const goesTo = row.recipientEmployee ? employeeDisplayName(row.recipientEmployee) : (machineOf(row) ?? row.recipientDepartment?.name ?? row.recipientLocation?.name ?? row.recipientText);
    const into = where ? row.lines.some((l) => l.toLocationId && where.includes(l.toLocationId)) : false;
    const both = into && row.lines.some((l) => l.fromLocationId && where!.includes(l.fromLocationId));
    const other = (into ? row.lines[0]?.fromLocation : row.lines[0]?.toLocation)?.name;
    const title =
      row.type === "RECEIPT" ? `Supplies received${row.supplier ? ` from ${row.supplier.name}` : ""}`
      : row.type === "TRANSFER" ? (both ? "Supplies moved inside" : into ? `Supplies came in${other ? ` from ${other}` : ""}` : `Supplies left${other ? ` for ${other}` : ""}`)
      : row.type === "RETURN" ? "Supplies taken back"
      : one ? "Supplies used" : `Supplies given out${where && goesTo ? ` to ${goesTo}` : ""}`;
    add({
      id: `stock-${row.id}`, group: "supplies", on: isoDateInTimeZone(row.occurredAt), sort: row.occurredAt.getTime(), by: by(row.postedByUserId ?? row.createdByUserId), asset: null, href: `/assets/inventory/movements/${row.id}`, title,
      detail: said(items.slice(0, 4).join(", ") + (items.length > 4 ? ` and ${items.length - 4} more` : ""), one && row.recipientEmployee && `for ${employeeDisplayName(row.recipientEmployee)}`, who && machineOf(row) && `for ${machineOf(row)}`, row.reason),
    });
  }

  for (const row of disposals) {
    const reason = row.reason ? DISPOSAL_REASON_LABELS[row.reason as keyof typeof DISPOSAL_REASON_LABELS] : null;
    const outcome = row.outcome ? DISPOSAL_OUTCOME_LABELS[row.outcome as keyof typeof DISPOSAL_OUTCOME_LABELS] : null;
    const ended = outAt(row.disposedOn, row.createdAt);
    add({ id: `ended-${row.id}`, group: "other", on: day(row.disposedOn), sort: ended, by: by(row.createdByUserId), asset: null, href: null, title: row.status === "RETIRED" ? "No longer used" : `Recorded as ${row.status.toLowerCase()}`, detail: said(reason, outcome, row.note) });
    if (row.reversedAt) add({ id: `again-${row.id}`, group: "other", on: day(row.reversedAt), sort: row.reversedAt.getTime(), by: by(row.reversedByUserId), asset: null, href: null, title: "Put back in use", detail: null });
  }
  if (self) add({ id: "added", group: "other", on: isoDateInTimeZone(self.createdAt), sort: self.createdAt.getTime(), by: null, asset: null, href: null, title: "Added to the register", detail: null });

  const more = [assignments, changes, sightings, counts, repairs, visits, damage, movements].some((rows) => rows.length === TAKE);
  return { events: newestFirst(events), more };
}

/** Supplies on the shelf in these places, for those who may see the stock. */
export async function listSuppliesKept(organizationId: string, locationIds: readonly string[], within: Within): Promise<{ id: string; name: string; quantity: string; place: string }[]> {
  const rows = await prisma.inventoryBalance.findMany({
    where: { organizationId, locationId: { in: [...locationIds] }, onHand: { gt: 0 }, item: { status: "ACTIVE", ...(within ? { categoryId: { in: [...within] } } : {}) } },
    select: { onHand: true, locationId: true, location: { select: { name: true } }, item: { select: { id: true, name: true, baseUnit: { select: { name: true, plural: true } } } } },
  });
  // Batches of one item in one place are one line.
  const sums = new Map<string, { row: (typeof rows)[number]; total: number }>();
  for (const row of rows) {
    const key = `${row.item.id}:${row.locationId}`;
    const found = sums.get(key);
    if (found) found.total += Number(row.onHand);
    else sums.set(key, { row, total: Number(row.onHand) });
  }
  return [...sums.values()]
    .map(({ row, total }) => ({ id: row.item.id, name: row.item.name, quantity: quantityLabel(total, row.item.baseUnit), place: row.location.name }))
    .sort((a, b) => a.name.localeCompare(b.name) || a.place.localeCompare(b.place));
}

import "server-only";

import { prisma } from "@/lib/prisma";
import { isoDateInTimeZone } from "@/src/lib/today";
import type { AssetAccess } from "@/src/modules/assets/authz/asset-access";
import { effectiveGroupId } from "@/src/modules/assets/authz/asset-scope";
import { NO_REGISTER } from "@/src/modules/assets/data/get-asset-registers";
import { loadLastSeen } from "@/src/modules/assets/data/get-last-seen";
import { getLocationOptions } from "@/src/modules/assets/data/get-locations";
import { addMonths, countEvery, countRow, type CountedThing, type CountRow } from "@/src/modules/assets/lib/count-due";
import type { InventoryAccess } from "@/src/modules/inventory/data/inventory-access";
import { listCategories } from "@/src/modules/inventory/data/get-inventory";
import { countsWithin, listStocktakes } from "@/src/modules/inventory/data/get-stocktakes";

export type CountListRow = CountRow & {
  registerId: string;
  register: string;
  code: string | null;
  /** Equipment still to be seen, room by room. */
  places: { id: string; name: string; left: number }[];
  /** Still to be seen, with no place recorded. */
  noPlace: number;
};
export type StartedCount = { id: string; title: string; href: string; done: number; total: number; waiting: boolean };
export type CountList = { started: StartedCount[]; due: CountListRow[]; later: CountListRow[] };

/** Where one line of the list is counted. */
export function countHref(row: Pick<CountListRow, "kind" | "registerId" | "places">): string {
  const register = encodeURIComponent(row.registerId);
  if (row.kind === "selfServe") return `/assets/inventory/stocktakes/quick?register=${register}`;
  if (row.kind === "supplies") return `/assets/inventory/stocktakes?register=${register}`;
  return row.places[0] ? `/assets/locations/${row.places[0].id}/check` : `/assets?register=${register}`;
}

/** Everything this person may count, by register, with what is late first. */
export async function getCountList(organizationId: string, stock: InventoryAccess | null, access: AssetAccess | null, now = new Date()): Promise<CountList> {
  const today = isoDateInTimeZone(now);
  const counts = stock?.can("inventory.stocktake") ?? false;
  const approves = stock?.can("inventory.stocktake.approve") ?? false;
  const checks = access !== null && (access.can("edit") || access.can("verify"));
  const within = counts ? stock!.within("inventory.stocktake") : [];
  const [groups, categories, balances, equipment, stocktakes, campaigns] = await Promise.all([
    prisma.assetManagementGroup.findMany({
      where: { organizationId, isActive: true },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      select: { id: true, code: true, name: true, countSelfServeMonths: true, countSuppliesMonths: true, checkEquipmentMonths: true },
    }),
    counts ? listCategories(organizationId) : Promise.resolve([]),
    counts
      ? prisma.inventoryBalance.findMany({
          where: { organizationId, item: { status: "ACTIVE", ...(within ? { categoryId: { in: [...within] } } : {}) } },
          select: { item: { select: { id: true, categoryId: true, createdAt: true, tracksBatches: true, _count: { select: { compatibility: true } } } } },
        })
      : Promise.resolve([]),
    checks
      ? prisma.asset.findMany({
          where: { AND: [{ organizationId, archivedAt: null, status: { notIn: ["RETIRED", "LOST", "STOLEN"] } }, access.where("view"), { OR: [access.where("edit"), access.where("verify")] }] },
          select: { id: true, createdAt: true, category: true, categoryDefinitionId: true, locationId: true },
        })
      : Promise.resolve([]),
    counts || approves ? listStocktakes(organizationId, countsWithin(stock!)) : Promise.resolve([]),
    access?.canEverywhere("verify")
      ? prisma.assetVerificationCampaign.findMany({ where: { organizationId, status: "OPEN" }, orderBy: { startedAt: "asc" }, select: { id: true, name: true, expectedCount: true, observedCount: true } })
      : Promise.resolve([]),
  ]);

  const items = new Map(balances.map((row) => [row.item.id, row.item]));
  const [counted, seen, locations] = await Promise.all([
    items.size
      ? prisma.inventoryStocktakeLine.groupBy({ by: ["itemId"], where: { itemId: { in: [...items.keys()] }, counted: { not: null }, stocktake: { organizationId, status: "APPROVED" } }, _max: { countedAt: true } })
      : Promise.resolve([]),
    loadLastSeen(equipment.map((asset) => asset.id)),
    equipment.length ? getLocationOptions(organizationId) : Promise.resolve([]),
  ]);

  const countedOn = new Map(counted.map((row) => [row.itemId, row._max.countedAt]));
  const category = new Map(categories.map((row) => [row.id, row]));
  const things = new Map<string, CountedThing[]>();
  const put = (registerId: string, kind: string, thing: CountedThing) => {
    const key = `${registerId}:${kind}`;
    const list = things.get(key);
    if (list) list.push(thing);
    else things.set(key, [thing]);
  };
  const day = (date: Date) => isoDateInTimeZone(date);
  for (const item of items.values()) {
    const kind = category.get(item.categoryId);
    // The quick count leaves out what is tracked by batch or made for one machine.
    const quick = kind?.givenOut === "SELF_SERVE" && !item.tracksBatches && item._count.compatibility === 0;
    const last = countedOn.get(item.id);
    put(kind?.lookedAfterBy?.id ?? NO_REGISTER, quick ? "selfServe" : "supplies", { last: last ? day(last) : null, since: day(item.createdAt) });
  }
  const known = new Set(groups.map((group) => group.id));
  const placeName = new Map(locations.map((place) => [place.id, place.name]));
  const every = new Map([...groups.map((group) => [group.id, countEvery(group)] as const), [NO_REGISTER, countEvery(null)] as const]);
  const left = new Map<string, Map<string | null, number>>();
  for (const asset of equipment) {
    const group = access ? effectiveGroupId({ category: asset.category, categoryDefinitionId: asset.categoryDefinitionId, locationId: null, responsibleDepartmentId: null }, access.groups) : null;
    const registerId = group && known.has(group) ? group : NO_REGISTER;
    const at = seen.get(asset.id)?.at;
    const last = at ? day(new Date(at)) : null;
    put(registerId, "equipment", { last, since: day(asset.createdAt) });
    const months = every.get(registerId)!.equipment;
    if (last && months > 0 && addMonths(last, months) > today) continue;
    const place = asset.locationId && placeName.has(asset.locationId) ? asset.locationId : null;
    const byPlace = left.get(registerId) ?? new Map<string | null, number>();
    byPlace.set(place, (byPlace.get(place) ?? 0) + 1);
    left.set(registerId, byPlace);
  }

  const registers = [...groups, { id: NO_REGISTER, code: null, name: "In no register" }];
  const rows = registers.flatMap((register) =>
    (["selfServe", "supplies", "equipment"] as const).flatMap((kind): CountListRow[] => {
      const row = countRow(kind, every.get(register.id)![kind], things.get(`${register.id}:${kind}`) ?? [], today);
      if (!row) return [];
      const rooms = kind === "equipment" ? [...(left.get(register.id) ?? [])] : [];
      return [
        {
          ...row,
          registerId: register.id,
          register: register.name,
          code: register.code,
          places: rooms.flatMap(([id, count]) => (id ? [{ id, name: placeName.get(id)!, left: count }] : [])).sort((a, b) => b.left - a.left),
          noPlace: rooms.find(([id]) => id === null)?.[1] ?? 0,
        },
      ];
    }),
  );
  return {
    started: [
      ...stocktakes
        .filter((row) => (row.status === "COUNTING" && counts) || (row.status === "SUBMITTED" && approves))
        .map((row) => ({ id: row.id, title: row.title, href: `/assets/inventory/stocktakes/${row.id}`, done: row.counted, total: row.lines, waiting: row.status === "SUBMITTED" })),
      ...campaigns.map((row) => ({ id: row.id, title: row.name, href: `/assets/verifications/${row.id}`, done: row.observedCount, total: row.expectedCount, waiting: false })),
    ],
    due: rows.filter((row) => row.due).sort((a, b) => a.dueOn.localeCompare(b.dueOn)),
    later: rows.filter((row) => !row.due).sort((a, b) => a.dueOn.localeCompare(b.dueOn)),
  };
}

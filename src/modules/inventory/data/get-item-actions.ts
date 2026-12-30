import "server-only";

import { prisma } from "@/lib/prisma";
import { todayIsoDate } from "@/src/lib/today";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";
import { listCategories, listStockLocations, type ItemDetail } from "@/src/modules/inventory/data/get-inventory";
import type { InventoryAccess } from "@/src/modules/inventory/data/inventory-access";
import { ruleFitsAsset } from "@/src/modules/inventory/lib/fits";
import { selfServeCategoryIds } from "@/src/modules/inventory/lib/issue-style";
import type { ItemActionFacts } from "@/src/modules/inventory/lib/item-actions";

type Choice = { id: string; label: string; departmentId: string | null };
export type ItemActionsData = ItemActionFacts & {
  itemId: string;
  name: string;
  unit: { id: string; name: string; plural: string | null; allowsFraction: boolean };
  packs: { id: string; name: string; factor: number }[];
  tracksExpiry: boolean;
  locations: { id: string; path: string; isDefault: boolean; onHand: number; available: number }[];
  /** What is in each place by batch, first to expire first. Empty when batches are not kept. */
  batches: { id: string; label: string; locationId: string; available: number }[];
  /** Machines it goes in, people and departments; null for someone who may not give it out. */
  recipients: { machines: Choice[]; people: Choice[]; departments: { id: string; label: string }[] } | null;
  showsCost: boolean;
  onOrder: boolean;
  today: string;
};

/** What the windows beside one supply need: this item only, so opening it stays quick. */
export async function getItemActions(access: InventoryAccess, detail: ItemDetail): Promise<ItemActionsData> {
  const { organizationId } = access;
  const { item } = detail;
  const may = (permission: Parameters<InventoryAccess["canFor"]>[0]) => access.canFor(permission, item.categoryId);
  const can = { issue: may("inventory.issue"), receive: may("inventory.receive"), transfer: may("inventory.transfer"), stocktake: may("inventory.stocktake"), adjust: may("inventory.adjust") };
  const [locations, categories, rules, batches, people, departments] = await Promise.all([
    listStockLocations(organizationId),
    listCategories(organizationId),
    prisma.inventoryCompatibility.findMany({ where: { organizationId, itemId: item.id }, select: { assetId: true, manufacturer: true, modelName: true } }),
    item.tracksBatches ? prisma.inventoryBatch.findMany({ where: { itemId: item.id }, orderBy: [{ expiresOn: "asc" }, { batchNumber: "asc" }], select: { id: true, batchNumber: true, expiresOn: true } }) : [],
    can.issue
      ? prisma.employee.findMany({
          where: { organizationId, deletedAt: null, employmentStatus: { in: ["ACTIVE", "ON_LEAVE", "SUSPENDED"] }, ...staffOnlyEmployeeWhere() },
          orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
          select: { id: true, firstName: true, lastName: true, preferredName: true, departmentId: true },
        })
      : [],
    can.issue ? prisma.department.findMany({ where: { organizationId, isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }) : [],
  ]);
  const machines =
    can.issue && rules.length
      ? await prisma.asset.findMany({
          where: { organizationId, archivedAt: null, OR: rules.map((rule) => (rule.assetId ? { id: rule.assetId } : { modelName: { not: null } })) },
          orderBy: { assetNumber: "asc" },
          select: { id: true, assetNumber: true, manufacturer: true, modelName: true, responsibleDepartmentId: true, location: { select: { name: true } } },
        })
      : [];
  const at = new Map<string, { onHand: number; available: number }>(detail.stock.map((s) => [s.locationId, s]));
  const held = new Map(item.balances.map((b) => [`${b.locationId}|${b.batchId ?? ""}`, Number(b.onHand) - Number(b.reserved)]));
  const places = locations.filter((l) => l.holdsStock).map((l) => ({ id: l.locationId, path: l.path, isDefault: l.isDefault, onHand: at.get(l.locationId)?.onHand ?? 0, available: at.get(l.locationId)?.available ?? 0 }));
  return {
    active: item.status === "ACTIVE",
    tracksBatches: item.tracksBatches,
    tracksExpiry: item.tracksExpiry,
    selfServe: rules.length === 0 && selfServeCategoryIds(categories).includes(item.categoryId),
    available: detail.available,
    places: places.length,
    can,
    itemId: item.id,
    name: item.name,
    unit: { id: item.baseUnit.id, name: item.baseUnit.name, plural: item.baseUnit.plural, allowsFraction: item.baseUnit.allowsFraction },
    packs: item.units.map((u) => ({ id: u.unitId, name: u.name, factor: u.factor })),
    locations: places,
    batches: batches.flatMap((b) =>
      places.flatMap((place) => {
        const available = held.get(`${place.id}|${b.id}`) ?? 0;
        return available > 0 ? [{ id: b.id, label: `${b.batchNumber}${b.expiresOn ? `, expires ${b.expiresOn.toISOString().slice(0, 10)}` : ""}`, locationId: place.id, available }] : [];
      }),
    ),
    recipients: can.issue
      ? {
          machines: machines.filter((m) => rules.some((rule) => ruleFitsAsset(rule, m))).map((m) => ({ id: m.id, label: [m.assetNumber, [m.manufacturer, m.modelName].filter(Boolean).join(" "), m.location?.name].filter(Boolean).join(" · "), departmentId: m.responsibleDepartmentId })),
          people: people.map((p) => ({ id: p.id, label: `${p.preferredName?.trim() || p.firstName} ${p.lastName}`, departmentId: p.departmentId })),
          departments: departments.map((d) => ({ id: d.id, label: d.name })),
        }
      : null,
    showsCost: access.can("inventory.cost.view"),
    onOrder: detail.onOrder !== null,
    today: todayIsoDate(),
  };
}

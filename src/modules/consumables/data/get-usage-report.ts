import "server-only";

import { prisma } from "@/lib/prisma";
import { assetWhereFor } from "@/src/modules/assets/authz/get-asset-access";
import { getConsumablesSettings } from "@/src/modules/consumables/data/consumables-settings";
import { loadUnitCosts, toMachineRow } from "@/src/modules/consumables/data/stock-facts";
import { COLOUR_LABELS, parseColour, swapYield } from "@/src/modules/consumables/lib/consumable-rules";

export type UsagePeriod = { from: string; to: string; label: string };

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** This year (default), last 12 months, last month, or a chosen range. */
export function parseUsagePeriod(params: { period?: string; from?: string; to?: string }, today: string): UsagePeriod & { key: string } {
  const year = today.slice(0, 4);
  if (params.period === "12m") {
    const d = new Date(`${today}T12:00:00Z`);
    d.setUTCFullYear(d.getUTCFullYear() - 1);
    d.setUTCDate(d.getUTCDate() + 1);
    return { key: "12m", from: d.toISOString().slice(0, 10), to: today, label: "Last 12 months" };
  }
  if (params.period === "lastmonth") {
    const d = new Date(`${today.slice(0, 7)}-01T12:00:00Z`);
    const end = new Date(d.getTime() - 86_400_000);
    const start = `${end.toISOString().slice(0, 7)}-01`;
    return { key: "lastmonth", from: start, to: end.toISOString().slice(0, 10), label: "Last month" };
  }
  if (params.period === "lastyear") {
    const y = String(Number(year) - 1);
    return { key: "lastyear", from: `${y}-01-01`, to: `${y}-12-31`, label: y };
  }
  if (params.period === "custom" && params.from && params.to && DAY.test(params.from) && DAY.test(params.to) && params.from <= params.to) {
    return { key: "custom", from: params.from, to: params.to, label: `${params.from} to ${params.to}` };
  }
  return { key: "year", from: `${year}-01-01`, to: today, label: `${year} so far` };
}

type Bucket = { units: number; cost: number };
const add = (b: Bucket, units: number, cost: number) => {
  b.units += units;
  b.cost += cost;
};

/**
 * What was used in the period (issues less what came back), by machine,
 * colour, department and item. Machines the viewer may not see in the
 * register are counted together, without their names.
 */
export async function getUsageReport(organizationId: string, period: UsagePeriod) {
  const gte = new Date(`${period.from}T00:00:00Z`);
  const lte = new Date(`${period.to}T23:59:59.999Z`);
  const [moves, settings] = await Promise.all([
    prisma.consumableMovement.findMany({
      where: { organizationId, kind: { in: ["ISSUE", "RETURN"] }, occurredAt: { gte, lte } },
      select: {
        itemId: true,
        quantity: true,
        unitCost: true,
        assetId: true,
        departmentId: true,
        employeeId: true,
        department: { select: { name: true } },
        employee: { select: { firstName: true, lastName: true } },
        item: { select: { name: true, colour: true, unit: true, standardCost: true, ratedYield: true, category: { select: { name: true } } } },
      },
    }),
    getConsumablesSettings(organizationId),
  ]);
  const itemIds = [...new Set(moves.map((m) => m.itemId))];
  const fallback = await loadUnitCosts(
    organizationId,
    itemIds.map((id) => ({ id, standardCost: moves.find((m) => m.itemId === id)!.item.standardCost })),
  );
  const costOf = (m: (typeof moves)[number]) => -m.quantity * (m.unitCost === null ? (fallback.get(m.itemId) ?? 0) : Number(m.unitCost));

  const assetIds = [...new Set(moves.flatMap((m) => (m.assetId ? [m.assetId] : [])))];
  const visibleAssets = assetIds.length
    ? await prisma.asset.findMany({
        where: { AND: [await assetWhereFor("view"), { organizationId, id: { in: assetIds } }] },
        select: {
          id: true,
          assetNumber: true,
          manufacturer: true,
          modelName: true,
          computerName: true,
          description: true,
          responsibleDepartmentId: true,
          location: { select: { name: true } },
          assignedEmployee: { select: { firstName: true, lastName: true, departmentId: true } },
        },
      })
    : [];
  const machineInfo = new Map(visibleAssets.map((a) => [a.id, toMachineRow(a)]));

  // Page counts and early swaps need each machine's issues before the period too.
  const history = machineInfo.size
    ? await prisma.consumableMovement.findMany({
        where: { organizationId, kind: "ISSUE", assetId: { in: [...machineInfo.keys()] }, occurredAt: { lte } },
        orderBy: { occurredAt: "asc" },
        select: { assetId: true, itemId: true, meterReading: true, occurredAt: true, item: { select: { ratedYield: true } } },
      })
    : [];

  const machines = new Map<string, Bucket & { colour: Record<string, number>; early: number; readings: number[] }>();
  const colours = new Map<string, Bucket>();
  const departments = new Map<string, Bucket & { name: string }>();
  const items = new Map<string, Bucket & { name: string; colour: string | null; category: string; unit: string }>();
  const people = new Map<string, Bucket & { name: string }>();
  let hiddenMachines: Bucket = { units: 0, cost: 0 };
  const total: Bucket = { units: 0, cost: 0 };

  for (const m of moves) {
    const units = -m.quantity;
    const cost = costOf(m);
    add(total, units, cost);
    const colour = parseColour(m.item.colour);
    if (colour) {
      const c = colours.get(colour) ?? { units: 0, cost: 0 };
      add(c, units, cost);
      colours.set(colour, c);
    }
    const dKey = m.departmentId ?? "";
    const d = departments.get(dKey) ?? { units: 0, cost: 0, name: m.department?.name ?? "No department" };
    add(d, units, cost);
    departments.set(dKey, d);
    const it = items.get(m.itemId) ?? { units: 0, cost: 0, name: m.item.name, colour: m.item.colour, category: m.item.category.name, unit: m.item.unit };
    add(it, units, cost);
    items.set(m.itemId, it);
    if (m.employeeId && m.employee) {
      const p = people.get(m.employeeId) ?? { units: 0, cost: 0, name: `${m.employee.firstName} ${m.employee.lastName}` };
      add(p, units, cost);
      people.set(m.employeeId, p);
    }
    if (m.assetId) {
      if (!machineInfo.has(m.assetId)) {
        hiddenMachines = { units: hiddenMachines.units + units, cost: hiddenMachines.cost + cost };
        continue;
      }
      const mc = machines.get(m.assetId) ?? { units: 0, cost: 0, colour: {}, early: 0, readings: [] };
      add(mc, units, cost);
      if (colour) mc.colour[colour] = (mc.colour[colour] ?? 0) + units;
      machines.set(m.assetId, mc);
    }
  }

  const lastReading = new Map<string, number | null>();
  for (const h of history) {
    if (!h.assetId) continue;
    const key = `${h.assetId}:${h.itemId}`;
    const prev = lastReading.has(key) ? lastReading.get(key)! : null;
    lastReading.set(key, h.meterReading);
    if (h.occurredAt < gte) continue;
    const mc = machines.get(h.assetId);
    if (!mc) continue;
    if (h.meterReading !== null) mc.readings.push(h.meterReading);
    if (swapYield(prev, h.meterReading, h.item.ratedYield, settings.earlySwapPercent)?.early) mc.early += 1;
  }

  // Budgets show when the period is within one year.
  const budgetYear = period.from.slice(0, 4) === period.to.slice(0, 4) ? Number(period.from.slice(0, 4)) : null;
  const budgets = budgetYear
    ? new Map(
        (
          await prisma.consumableBudget.findMany({
            where: { organizationId, year: budgetYear },
            select: { departmentId: true, amount: true, department: { select: { name: true } } },
          })
        ).map((b) => [b.departmentId, { amount: Number(b.amount), name: b.department.name }]),
      )
    : new Map<string, { amount: number; name: string }>();
  for (const [id, b] of budgets) if (!departments.has(id)) departments.set(id, { units: 0, cost: 0, name: b.name });

  const byCost = <T extends Bucket>(a: T, b: T) => b.cost - a.cost || b.units - a.units;
  const machineRows = [...machines.entries()]
    .map(([id, b]) => {
      const info = machineInfo.get(id)!;
      const pages = b.readings.length >= 2 ? Math.max(...b.readings) - Math.min(...b.readings) : null;
      return {
        id,
        label: info.label,
        assetNumber: info.assetNumber,
        place: info.locationName,
        units: b.units,
        cost: b.cost,
        colour: b.colour,
        early: b.early,
        pages,
        costPerPage: pages && pages > 0 ? b.cost / pages : null,
      };
    })
    .sort(byCost);

  return {
    period,
    total,
    machines: machineRows,
    hiddenMachines: hiddenMachines.units ? hiddenMachines : null,
    colours: [...colours.entries()]
      .map(([colour, b]) => ({ colour, label: COLOUR_LABELS[colour as keyof typeof COLOUR_LABELS] ?? colour, ...b }))
      .sort((a, b) => b.units - a.units),
    departments: [...departments.entries()].map(([id, b]) => ({ id: id || null, budget: budgets.get(id)?.amount ?? null, ...b })).sort(byCost),
    budgetYear,
    items: [...items.entries()].map(([id, b]) => ({ id, ...b })).sort(byCost),
    people: [...people.entries()].map(([id, b]) => ({ id, ...b })).sort(byCost).slice(0, 25),
  };
}

export type UsageReport = Awaited<ReturnType<typeof getUsageReport>>;

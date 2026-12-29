import "server-only";

import { prisma } from "@/lib/prisma";
import { todayIsoDate } from "@/src/lib/today";
import type { AssetAccess } from "@/src/modules/assets/authz/asset-access";
import { canSubmitAssetDrafts, entersAnyAsset } from "@/src/modules/assets/authz/asset-draft-access";
import { countAssetDraftsToApprove } from "@/src/modules/assets/data/asset-drafts";
import { countHref, getCountList } from "@/src/modules/assets/data/get-count-list";
import { getAssetOverview, getStockOverview } from "@/src/modules/assets/data/get-resource-overview";
import { attentionList, type AttentionItem } from "@/src/modules/assets/lib/attention";
import { assetsToLookAt } from "@/src/modules/assets/lib/resource-overview";
import { requestsToAct } from "@/src/modules/inventory/components/requests-view";
import { listOpenOrders } from "@/src/modules/inventory/data/get-on-order";
import { listRequests, type RequestRow, type RequestViewer } from "@/src/modules/inventory/data/get-requests";
import { getRequisitionTypeId } from "@/src/modules/inventory/data/get-reorder";
import type { InventoryAccess } from "@/src/modules/inventory/data/inventory-access";
import { leftOf } from "@/src/modules/inventory/lib/on-order";
import { askedOn, requestAction, requestActionId } from "@/src/modules/inventory/lib/request-actions";

export type Attention = Awaited<ReturnType<typeof getAttention>>;

/**
 * Everything in Resources waiting for this person, with what the Overview
 * says beside it. Each engine's own page works its part out the same way.
 */
export async function getAttention(viewer: RequestViewer, access: AssetAccess | null, stock: InventoryAccess | null) {
  const { organizationId } = viewer;
  const views = access?.can("view") ? access : null;
  const equipment = access !== null && entersAnyAsset(access);
  const canReceive = stock?.can("inventory.receive") ?? false;
  const [assets, supplies, requests, requisitionTypeId, orders, entries, counts] = await Promise.all([
    views ? getAssetOverview(organizationId, views) : null,
    stock ? getStockOverview(organizationId, stock.within("inventory.view")) : null,
    listRequests(viewer),
    stock ? getRequisitionTypeId() : null,
    stock || equipment ? listOpenOrders(organizationId, { within: stock ? stock.within(canReceive ? "inventory.receive" : "inventory.view") : [], equipment }) : [],
    access && canSubmitAssetDrafts(access) ? countAssetDraftsToApprove(access) : 0,
    views || stock ? getCountList(organizationId, stock, views) : null,
  ]);
  const { waiting, toIssue } = requestsToAct(viewer, requests);
  const acts: { request: RequestRow; step: "decide" | "give out" }[] = [...waiting.map((request) => ({ request, step: "decide" as const })), ...toIssue.map((request) => ({ request, step: "give out" as const }))];
  const today = todayIsoDate();
  const reorder = supplies?.reorder ?? [];
  const items: AttentionItem[] = attentionList({
    today,
    reorder,
    requisitionTypeId,
    requests: acts.map(({ request, step }) => ({ id: requestActionId(request, step), name: request.forName, items: request.items, asked: askedOn(request), step })),
    repairsLate: assets?.repairsLate ?? [],
    service: assets?.service ?? [],
    orders: orders.flatMap((order) => {
      const coming = order.lines.filter((line) => leftOf(line) > 0);
      return coming.length ? [{ id: order.recordId, reference: order.reference, name: coming.length === 1 ? coming[0]!.name : `${coming[0]!.name} and ${coming.length - 1} more`, supplier: order.supplier, neededBy: order.neededBy }] : [];
    }),
    counts: (counts?.due ?? []).map((row) => ({ register: row.register, kind: row.kind, done: row.done, total: row.total, href: countHref(row) })),
    entries,
    figures: assets?.figures ?? null,
    may: { repair: views?.can("edit") ?? false, receive: canReceive || equipment },
  });
  return {
    items,
    actions: acts.map(({ request, step }) => requestAction(request, step)),
    requests,
    orders,
    entries,
    reorder,
    requisitionTypeId,
    clear: [
      ...(supplies && reorder.length === 0 ? [{ id: "stock", label: "No supplies to reorder", href: "/assets?part=supplies" }] : []),
      ...(stock && acts.length === 0 ? [{ id: "requests", label: "No requests waiting for you", href: "/assets/attention?view=requests" }] : []),
      ...(assets ? assetsToLookAt(assets.figures, today).clear : []),
    ],
    figures: { equipment: assets?.figures ?? null, repairsLate: assets?.repairsLate.length ?? 0, supplies: supplies?.figures ?? null },
  };
}

/** What the equipment this person may see the cost of cost to buy; null for everyone else. */
export async function getEquipmentCost(access: AssetAccess | null): Promise<number | null> {
  if (!access?.can("view_cost")) return null;
  const sum = await prisma.asset.aggregate({ where: { organizationId: access.organizationId, archivedAt: null, AND: [access.where("view"), access.where("view_cost")] }, _sum: { purchaseCost: true } });
  return Number(sum._sum.purchaseCost ?? 0);
}

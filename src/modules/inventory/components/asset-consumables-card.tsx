import { Printer } from "lucide-react";

import Link from "@/src/components/app/link";
import { CalmCard } from "@/src/components/record/detail";
import { movementDay, StockStatusBadge } from "@/src/modules/inventory/components/inventory-ui";
import type { AssetConsumableRow } from "@/src/modules/inventory/data/get-fits";
import { costOfOwnership, intervalLabel, type ConsumableSpend } from "@/src/modules/inventory/lib/cost-of-ownership";
import { quantityLabel } from "@/src/modules/inventory/lib/levels";

/** On an asset's page: the stock items that fit it (toner for a printer), with stock on hand. */
const money = (n: number, currency: string) => new Intl.NumberFormat("en-TT", { style: "currency", currency, currencyDisplay: "narrowSymbol" }).format(n);

/**
 * On an asset's page: the stock items that fit it (toner for a printer), with
 * stock on hand and how often each is given; for people who see stock costs,
 * what its consumables have cost and its cost of ownership.
 */
export function AssetConsumablesCard({
  assetId,
  rows,
  canIssue,
  canManage,
  spend,
  purchase,
  maintenanceTotal = 0,
}: {
  assetId: string;
  rows: AssetConsumableRow[];
  canIssue: boolean;
  canManage: boolean;
  /** Only for people with View stock costs. */
  spend: ConsumableSpend | null;
  purchase: { amount: number | null; currency: string };
  /** Maintenance cost to date (the Maintenance card lists it). */
  maintenanceTotal?: number;
}) {
  if (rows.length === 0 && !canManage && !(spend && spend.issues > 0)) return null;
  const owned = spend ? costOfOwnership(purchase.amount, spend, maintenanceTotal) : null;
  return (
    <CalmCard
      icon={Printer}
      title="Consumables"
      headingLevel={3}
      meta={
        <Link href="/assets/inventory" className="text-xs font-medium text-primary underline-offset-2 hover:underline">
          Inventory
        </Link>
      }
    >
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">No stock items listed for this asset. On a stock item&apos;s page, use &ldquo;Fits these machines&rdquo; to add it.</p>
      ) : (
        <ul className="divide-y divide-border text-sm">
          {rows.map((r) => (
            <li key={r.itemId} className="space-y-1 py-2 first:pt-0 last:pb-0">
              <div className="flex items-baseline justify-between gap-2">
                <Link href={`/assets/inventory/items/${r.itemId}`} className="min-w-0 truncate font-medium underline-offset-2 hover:underline">
                  {r.name}
                  {r.colour && !r.name.toLowerCase().includes(r.colour.toLowerCase()) ? <span className="font-normal text-muted-foreground"> · {r.colour}</span> : null}
                </Link>
                <StockStatusBadge status={r.status} className="shrink-0" />
              </div>
              <p className="text-xs text-muted-foreground">
                {[
                  `${quantityLabel(r.available, r.unit)} available`,
                  r.lastIssuedAt ? `last given ${movementDay(r.lastIssuedAt)}` : "none given yet",
                  r.issuedQuantity ? `${quantityLabel(r.issuedQuantity, r.unit)} in all` : null,
                  intervalLabel(r.everyDays),
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="text-muted-foreground">{r.via}</span>
                {canIssue && r.available > 0 ? (
                  <Link href={`/assets/inventory/issue?item=${r.itemId}&asset=${assetId}`} className="font-medium text-primary underline-offset-2 hover:underline">
                    Issue to this asset
                  </Link>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}
      {spend && spend.issues > 0 ? (
        <p className="mt-3 text-xs">
          <Link href={`/assets/inventory/movements?asset=${assetId}&type=ISSUE`} className="font-medium text-primary underline-offset-2 hover:underline">
            See every issue to it
          </Link>
        </p>
      ) : null}
      {spend && spend.issues > 0 ? (
        <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1 border-t border-border pt-3 text-xs" data-testid="asset-ownership-cost">
          <dt className="text-muted-foreground">Consumables to date</dt>
          <dd className="text-end font-medium tabular-nums">{money(spend.total, purchase.currency)}</dd>
          {purchase.amount !== null ? (
            <>
              <dt className="text-muted-foreground">Purchase</dt>
              <dd className="text-end tabular-nums">{money(purchase.amount, purchase.currency)}</dd>
            </>
          ) : null}
          {maintenanceTotal > 0 ? (
            <>
              <dt className="text-muted-foreground">Maintenance</dt>
              <dd className="text-end tabular-nums">{money(maintenanceTotal, purchase.currency)}</dd>
            </>
          ) : null}
          {owned !== null && purchase.amount !== null ? (
            <>
              <dt className="font-medium">Cost of ownership</dt>
              <dd className="text-end font-semibold tabular-nums">{money(owned, purchase.currency)}</dd>
            </>
          ) : null}
          <dd className="col-span-2 text-muted-foreground">
            {spend.issues} issue{spend.issues === 1 ? "" : "s"}
            {spend.since ? ` since ${movementDay(spend.since)}` : ""}
            {spend.uncosted ? `; ${spend.uncosted} without a recorded cost, left out` : ""}
            {purchase.amount === null ? "; purchase cost not recorded" : ""}.
          </dd>
        </dl>
      ) : null}
    </CalmCard>
  );
}

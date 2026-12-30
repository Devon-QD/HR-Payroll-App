import { Printer } from "lucide-react";

import Link from "@/src/components/app/link";
import { CalmCard } from "@/src/components/record/detail";
import { movementDay, StockStatusBadge } from "@/src/modules/inventory/components/inventory-ui";
import type { AssetConsumableRow } from "@/src/modules/inventory/data/get-fits";
import { intervalLabel, type ConsumableSpend } from "@/src/modules/inventory/lib/cost-of-ownership";
import { quantityLabel } from "@/src/modules/inventory/lib/levels";

/**
 * On an asset's page: the stock items that fit it (toner for a printer), with
 * stock on hand and how often each is given. What they cost is on the
 * asset's cost card.
 */
export function AssetConsumablesCard({
  assetId,
  rows,
  canIssue,
  canManage,
  spend,
}: {
  assetId: string;
  rows: AssetConsumableRow[];
  canIssue: boolean;
  canManage: boolean;
  /** Only for people with View stock costs. */
  spend: ConsumableSpend | null;
}) {
  if (rows.length === 0 && !canManage && !(spend && spend.issues > 0)) return null;
  return (
    <CalmCard
      icon={Printer}
      title="Consumables"
      headingLevel={3}
      meta={
        <Link href="/assets?part=supplies" className="text-xs font-medium text-primary underline-offset-2 hover:underline">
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
          <Link href={`/assets/activity?view=supplies&asset=${assetId}&type=ISSUE`} className="font-medium text-primary underline-offset-2 hover:underline">
            See every issue to it
          </Link>
        </p>
      ) : null}
    </CalmCard>
  );
}

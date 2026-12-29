import { Coins } from "lucide-react";

import Link from "@/src/components/app/link";
import { CalmCard } from "@/src/components/record/detail";
import type { AssetCost } from "@/src/modules/assets/lib/asset-cost";

/** What this asset has cost so far, in one place. Only for people who may see what assets cost. */
export function AssetCostCard({ cost, currency, purchaseText, proceeds, canFill, assetId, suppliesNote }: {
  cost: AssetCost;
  currency: string;
  /** "About", "Unknown" or "Not recorded" in place of, or before, the amount. */
  purchaseText: string | null;
  /** Money received when it was sold or claimed for. */
  proceeds: number | null;
  canFill: boolean;
  assetId: string;
  /** What the supplies figure covers. */
  suppliesNote: string | null;
}) {
  if (cost.total === null && !purchaseText) return null;
  const money = (n: number) => new Intl.NumberFormat("en-TT", { style: "currency", currency, currencyDisplay: "narrowSymbol" }).format(n);
  const rows = [
    { label: "Price", value: cost.purchase === null ? (purchaseText ?? "Not recorded") : `${purchaseText ? `${purchaseText} ` : ""}${money(cost.purchase)}`, muted: cost.purchase === null },
    cost.repairs > 0 ? { label: "Repairs", value: money(cost.repairs) } : null,
    cost.service > 0 ? { label: "Service", value: money(cost.service) } : null,
    cost.supplies ? { label: "Supplies", value: money(cost.supplies) } : null,
    proceeds ? { label: "Money received", value: money(proceeds) } : null,
  ].filter((row): row is { label: string; value: string; muted?: boolean } => row !== null);
  return (
    <CalmCard icon={Coins} title="What it has cost" headingLevel={3} data-testid="asset-ownership-cost">
      {cost.replace ? (
        <p className="mb-3 rounded-lg bg-warning-bg px-3 py-2 text-sm text-warning-ink" data-testid="replace-note">
          {cost.replace}
        </p>
      ) : null}
      <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1.5 text-sm">
        {rows.map((row) => (
          <div key={row.label} className="contents">
            <dt className="text-muted-foreground">{row.label}</dt>
            <dd className={row.muted ? "text-end text-muted-foreground" : "text-end tabular-nums"}>{row.value}</dd>
          </div>
        ))}
        {cost.total !== null ? (
          <div className="contents">
            <dt className="border-t border-border pt-2 font-medium">Total so far</dt>
            <dd className="border-t border-border pt-2 text-end font-semibold tabular-nums">{money(cost.total)}</dd>
          </div>
        ) : null}
      </dl>
      {cost.perYear !== null ? <p className="mt-2 text-xs text-muted-foreground">About {money(cost.perYear)} a year.</p> : null}
      {suppliesNote ? <p className="mt-1 text-xs text-muted-foreground">{suppliesNote}</p> : null}
      {cost.purchase === null && canFill ? (
        <Link href={`/assets/${assetId}/edit`} className="mt-1 inline-block py-1 text-xs font-medium text-primary underline-offset-2 hover:underline">
          Add what it cost
        </Link>
      ) : null}
    </CalmCard>
  );
}

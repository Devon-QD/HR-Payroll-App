import Link from "next/link";
import { AlertTriangle, ExternalLink, X } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { assetStatusBadgeVariant } from "@/src/config/ui-colors";
import { formatDisplayDate } from "@/src/lib/format";
import type { AssetPreview } from "@/src/modules/assets/data/get-asset-preview";
import { COST_CERTAINTY_LABELS, formatHistoricalDate, isCostCertainty } from "@/src/modules/assets/lib/asset-certainty";
import { labelAssetEnum } from "@/src/modules/assets/lib/asset-enums";
import { AssetTypeIcon } from "@/src/modules/assets/lib/asset-type-icon";

function money(value: string | null, currency: string): string | null {
  if (!value) return null;
  const amount = Number(value);
  return Number.isFinite(amount)
    ? `${currency === "TTD" ? "$" : `${currency} `}${amount.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
    : null;
}

function warrantyLabel(value: string | null, now: Date): string | null {
  if (!value) return null;
  const ends = new Date(`${value.slice(0, 10)}T00:00:00Z`);
  const days = Math.round((ends.getTime() - now.getTime()) / 86_400_000);
  const when = formatDisplayDate(value);
  if (days < 0) return `${when} (ended)`;
  if (days <= 90) return `${when} (${days} days left)`;
  return when;
}

/**
 * The register's side panel: the asset picked in the list, with its holder,
 * key dates, last count and recent activity, without leaving the list.
 */
export function AssetPreviewPanel({
  asset,
  closeHref,
  canManage,
}: {
  asset: AssetPreview;
  closeHref: string;
  canManage: boolean;
}) {
  const now = new Date();
  const detail = `/assets/${asset.id}`;
  const rows: Array<[string, React.ReactNode]> = [
    [
      "Holder",
      asset.holder ? (
        asset.holder.href ? (
          <Link href={asset.holder.href} className="hover:underline">
            {asset.holder.name}
            {asset.holder.board ? " · Board" : ""}
          </Link>
        ) : (
          asset.holder.name
        )
      ) : (
        <span className="text-muted-foreground">Not assigned</span>
      ),
    ],
    ["Location", asset.location ?? <span className="text-muted-foreground">Not set</span>],
    [
      "Purchased",
      asset.purchaseDate || asset.purchaseDatePrecision
        ? formatHistoricalDate(asset.purchaseDate, asset.purchaseDatePrecision)
        : "—",
    ],
    ["Warranty", warrantyLabel(asset.warrantyEndsOn, now) ?? "—"],
    ["Cost", costLabel(asset)],
    ["Serial", asset.serialNumber ?? "—"],
    [
      "Last verified",
      asset.lastVerified
        ? `${formatDisplayDate(asset.lastVerified.at)} · ${labelAssetEnum(asset.lastVerified.outcome).toLowerCase()}`
        : "Not counted yet",
    ],
  ];

  return (
    <aside
      className="flex flex-col gap-3 rounded-xl border bg-card p-4 xl:sticky xl:top-20"
      aria-label={`Asset ${asset.assetNumber}`}
      data-testid="asset-preview"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex size-14 shrink-0 items-center justify-center rounded-xl bg-muted text-muted-foreground">
          <AssetTypeIcon assetType={asset.assetType} className="size-7" />
        </div>
        <Button variant="ghost" size="icon" nativeButton={false} render={<Link href={closeHref} scroll={false} />} aria-label="Close preview">
          <X aria-hidden />
        </Button>
      </div>

      <div className="space-y-1">
        <h2 className="text-lg font-semibold leading-tight">{asset.title}</h2>
        <div className="flex flex-wrap items-center gap-1.5 text-sm text-muted-foreground">
          <span className="font-mono">{asset.assetNumber}</span>
          <Badge variant={assetStatusBadgeVariant(asset.status)}>{labelAssetEnum(asset.status)}</Badge>
          <Badge variant="outline">{labelAssetEnum(asset.condition)}</Badge>
        </div>
        {asset.subtitle ? <p className="text-sm text-muted-foreground">{asset.subtitle}</p> : null}
      </div>

      {asset.loanDue ? (
        <p
          className={
            asset.loanOverdue
              ? "flex items-center gap-1.5 rounded-lg bg-destructive/10 px-2.5 py-1.5 text-sm text-destructive"
              : "rounded-lg bg-muted px-2.5 py-1.5 text-sm"
          }
        >
          {asset.loanOverdue ? <AlertTriangle className="size-4" aria-hidden /> : null}
          Loan due {formatDisplayDate(asset.loanDue)}
          {asset.loanOverdue ? " · overdue" : ""}
        </p>
      ) : null}

      <dl className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-sm">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="min-w-0 break-words">{value}</dd>
          </div>
        ))}
      </dl>

      <div className="flex gap-2">
        {canManage ? (
          <Button size="sm" className="flex-1" nativeButton={false} render={<Link href={detail} />}>
            {asset.status === "AVAILABLE" ? "Assign" : asset.holder ? "Return or move" : "Manage"}
          </Button>
        ) : null}
        <Button size="sm" variant="outline" className="flex-1" nativeButton={false} render={<Link href={detail} />}>
          <ExternalLink aria-hidden />
          Open record
        </Button>
      </div>

      {asset.activity.length ? (
        <div className="space-y-1.5 border-t pt-3">
          <p className="text-sm font-medium">Recent activity</p>
          <ul className="space-y-1 text-sm">
            {asset.activity.map((item) => (
              <li key={`${item.at}-${item.text}`} className="flex justify-between gap-3">
                <span className="min-w-0">{item.text}</span>
                <span className="shrink-0 text-xs text-muted-foreground">{formatDisplayDate(item.at)}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </aside>
  );
}

/** Cost with its certainty: "About TTD 900.00", "Unknown", "No cost (confirmed)". Never shows unknown as zero. */
function costLabel(asset: { purchaseCost: string | null; currencyCode: string; purchaseCostCertainty: string | null }): string {
  const certainty = asset.purchaseCostCertainty;
  if (asset.purchaseCost && certainty !== "CONFIRMED_ZERO") {
    const amount = money(asset.purchaseCost, asset.currencyCode);
    return amount ? `${certainty === "ESTIMATED" ? "About " : ""}${amount}` : "—";
  }
  return certainty && isCostCertainty(certainty) ? COST_CERTAINTY_LABELS[certainty] : "—";
}

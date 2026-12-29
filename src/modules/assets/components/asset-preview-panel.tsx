import Link from "next/link";
import type { ReactNode } from "react";
import { ChevronRight, ExternalLink, Pencil, QrCode, X } from "lucide-react";

import "@/components/ui/nx-icon-badge.css";
import { ActivityTimeline, PanelCallout, PanelSection } from "@/src/components/record/panel-parts";
import { PhotoOrInitials } from "@/src/components/app/photo-or-initials";
import { profilePhotoSizedSrc } from "@/src/modules/hr/lib/profile-photo-shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { assetStatusBadgeVariant } from "@/src/config/ui-colors";
import { formatDisplayDate } from "@/src/lib/format";
import type { AssetFormOptions } from "@/src/modules/assets/data/get-assets";
import type { AssetPreview } from "@/src/modules/assets/data/get-asset-preview";
import { AssetPreviewCustodyActions } from "@/src/modules/assets/components/asset-preview-custody-actions";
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

/** Days until the warranty ends (negative once it has ended), or null when none is recorded. */
function warrantyDaysLeft(value: string | null, now: Date): number | null {
  if (!value) return null;
  const ends = new Date(`${value.slice(0, 10)}T00:00:00Z`);
  return Math.round((ends.getTime() - now.getTime()) / 86_400_000);
}

function Facts({ children }: { children: ReactNode }) {
  return <dl className="grid grid-cols-[6rem_minmax(0,1fr)] gap-x-3 gap-y-1 text-sm">{children}</dl>;
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </>
  );
}

/**
 * The register's side panel, in the shared panel layout: who has the asset
 * (the headline), anything that needs doing, its details and recent activity,
 * with Return or move and Open record kept at the bottom.
 */
export function AssetPreviewPanel({
  asset,
  closeHref,
  canManage,
  custodyOptions = null,
  returnTo,
}: {
  asset: AssetPreview;
  closeHref: string;
  canManage: boolean;
  /** Locations for the assign form; null hides Return or move. */
  custodyOptions?: AssetFormOptions | null;
  /** The register URL to come back to after a custody change. */
  returnTo: string;
}) {
  const now = new Date();
  const detail = `/assets/${asset.id}`;
  const section = (name: string) => `${detail}?section=${name}`;
  const warrantyDays = warrantyDaysLeft(asset.warrantyEndsOn, now);
  const canMove = canManage && custodyOptions && !asset.custody.locked;

  return (
    <aside
      className="flex flex-col rounded-xl border bg-card xl:max-h-[calc(100dvh-2rem)]"
      aria-label={`Asset ${asset.assetNumber}`}
      data-testid="asset-preview"
    >
      <div className="flex flex-col gap-4 p-4 xl:min-h-0 xl:flex-1 xl:overflow-y-auto">
        <header className="relative flex gap-3 pr-8">
          <div className="nx-icon-badge nx-icon-badge--chip size-14" data-tone="default" aria-hidden>
            <AssetTypeIcon assetType={asset.assetType} className="size-7" />
          </div>
          <div className="min-w-0 flex-1 space-y-1">
            <h2 className="text-lg leading-tight font-semibold text-heading">{asset.title}</h2>
            <div className="flex flex-wrap items-center gap-1.5 text-sm text-muted-foreground">
              <span className="font-mono text-xs">{asset.assetNumber}</span>
              <Badge variant={assetStatusBadgeVariant(asset.status)}>{labelAssetEnum(asset.status)}</Badge>
              <Badge variant="outline">{labelAssetEnum(asset.condition)}</Badge>
            </div>
            {asset.subtitle ? <p className="truncate text-xs text-muted-foreground">{asset.subtitle}</p> : null}
          </div>
          <Button
            variant="ghost"
            size="icon"
            className="absolute -top-1 -right-1"
            nativeButton={false}
            render={<Link href={closeHref} scroll={false} />}
            aria-label="Close preview"
          >
            <X aria-hidden />
          </Button>
        </header>

        <section className="space-y-2" data-testid="asset-preview-custody">
          <Link href={section("custody")} className="group flex items-center justify-between gap-2 text-xs font-medium text-muted-foreground hover:text-primary">
            <span>Holder</span>
            <ChevronRight aria-hidden className="size-3.5 opacity-60 group-hover:opacity-100" />
          </Link>
          {asset.holder ? (
            <div className="flex min-w-0 items-center gap-3">
              <span className="grid size-11 shrink-0 place-items-center overflow-hidden rounded-full bg-tint text-sm font-bold text-primary" aria-hidden>
                <PhotoOrInitials src={asset.holder.photoSrc ? profilePhotoSizedSrc(asset.holder.photoSrc, 128) : null} initials={asset.holder.initials} size={44} />
              </span>
              <span className="min-w-0 text-xl leading-tight font-semibold text-heading">
                {asset.holder.href ? (
                  <Link href={asset.holder.href} className="hover:underline" data-testid="asset-preview-holder-name">
                    {asset.holder.name}
                    {asset.holder.board ? " · Board" : ""}
                  </Link>
                ) : (
                  <span data-testid="asset-preview-holder-name">{asset.holder.name}</span>
                )}
              </span>
            </div>
          ) : (
            <p className="text-xl leading-tight font-semibold text-muted-foreground">{asset.status === "AVAILABLE" ? "In stock" : "Unassigned"}</p>
          )}
          <Facts>
            <Fact label="Location">{asset.location ?? <span className="text-muted-foreground">Not set</span>}</Fact>
            {asset.loanDue && !asset.loanOverdue ? <Fact label="Loan due">{formatDisplayDate(asset.loanDue)}</Fact> : null}
          </Facts>
        </section>

        {asset.loanOverdue && asset.loanDue ? (
          <PanelCallout tone="danger" title="Loan overdue" href={section("custody")} testId="asset-preview-alert">
            Was due {formatDisplayDate(asset.loanDue)}
          </PanelCallout>
        ) : null}
        {warrantyDays !== null && warrantyDays < 0 ? (
          <PanelCallout title="Warranty ended" href={detail} testId="asset-preview-alert">
            {formatDisplayDate(asset.warrantyEndsOn!)}
          </PanelCallout>
        ) : warrantyDays !== null && warrantyDays <= 90 ? (
          <PanelCallout title="Warranty ending soon" href={detail} testId="asset-preview-alert">
            {formatDisplayDate(asset.warrantyEndsOn!)} · {warrantyDays === 0 ? "today" : `${warrantyDays} day${warrantyDays === 1 ? "" : "s"} left`}
          </PanelCallout>
        ) : null}
        {!asset.lastVerified ? (
          <PanelCallout title="Verification pending" href={section("verification")} testId="asset-preview-alert">
            Not counted yet
          </PanelCallout>
        ) : null}

        <PanelSection title="Asset details" href={section("overview")} testId="asset-preview-details">
          <Facts>
            <Fact label="Purchased">
              {asset.purchaseDate || asset.purchaseDatePrecision ? formatHistoricalDate(asset.purchaseDate, asset.purchaseDatePrecision) : "—"}
            </Fact>
            <Fact label="Cost">{costLabel(asset)}</Fact>
            <Fact label="Serial">
              <span className="font-mono text-xs">{asset.serialNumber ?? "—"}</span>
            </Fact>
            {warrantyDays !== null && warrantyDays > 90 ? <Fact label="Warranty">{formatDisplayDate(asset.warrantyEndsOn!)}</Fact> : null}
            {asset.lastVerified ? (
              <Fact label="Last verified">
                {formatDisplayDate(asset.lastVerified.at)} · {labelAssetEnum(asset.lastVerified.outcome).toLowerCase()}
              </Fact>
            ) : null}
          </Facts>
        </PanelSection>

        {asset.activity.length ? (
          <PanelSection title="Recent activity" href={section("history")} testId="asset-preview-activity">
            <ActivityTimeline
              entries={asset.activity.map((item, index) => ({
                id: `${item.at}-${item.text}`,
                title: item.text,
                meta: formatDisplayDate(item.at),
                tone: index === 0 ? "out" : "neutral",
              }))}
            />
          </PanelSection>
        ) : null}
      </div>

      <div className="flex flex-wrap gap-2 border-t border-border p-3" data-testid="asset-preview-actions">
        {canMove ? (
          <AssetPreviewCustodyActions
            assetId={asset.id}
            options={custodyOptions}
            assignedEmployeeId={asset.custody.assignedEmployeeId}
            isAssigned={asset.custody.isAssigned}
            pairedChildCount={asset.custody.pairedChildCount}
            returnTo={returnTo}
            place={asset.custody.keptAt}
          />
        ) : null}
        <Button size="sm" variant="outline" className="flex-1" nativeButton={false} render={<Link href={detail} />}>
          <ExternalLink aria-hidden />
          Open record
        </Button>
        <Button size="sm" variant="outline" nativeButton={false} render={<Link href={`${detail}/label/print`} target="_blank" rel="noopener" />}>
          <QrCode aria-hidden />
          QR label
        </Button>
        {canManage ? (
          <Button size="icon-sm" variant="ghost" aria-label={`Edit ${asset.title}`} nativeButton={false} render={<Link href={`${detail}/edit`} />}>
            <Pencil aria-hidden />
          </Button>
        ) : null}
      </div>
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

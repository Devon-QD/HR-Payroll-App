import Link from "next/link";
import type { ReactNode } from "react";
import {
  AlertTriangle,
  ChevronRight,
  Clock,
  ExternalLink,
  Monitor,
  Pencil,
  QrCode,
  UsersRound,
  X,
} from "lucide-react";

import "@/components/ui/nx-icon-badge.css";
import { cn } from "@/lib/utils";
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

/** A titled card whose heading opens that part of the asset's record. */
function PanelCard({
  title,
  icon: Icon,
  href,
  children,
  testId,
}: {
  title: string;
  icon: typeof Monitor;
  href: string;
  children: ReactNode;
  testId?: string;
}) {
  return (
    <section className="rounded-xl border bg-card px-3.5 py-3" data-testid={testId}>
      <Link
        href={href}
        className="-mx-1 flex items-center justify-between gap-2 rounded-md px-1 text-sm font-medium hover:text-primary"
      >
        <span className="flex items-center gap-2">
          <span className="nx-icon-badge size-6" data-tone="default" aria-hidden>
            <Icon className="size-3.5" />
          </span>
          {title}
        </span>
        <ChevronRight aria-hidden className="size-4 text-muted-foreground" />
      </Link>
      <dl className="mt-2 grid grid-cols-[6rem_minmax(0,1fr)] gap-x-3 gap-y-1 text-sm">{children}</dl>
    </section>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </>
  );
}

/** An amber (or red) card for something that needs doing; only shown when it is true. */
function AlertCard({
  title,
  detail,
  href,
  tone = "warning",
}: {
  title: string;
  detail: string;
  href: string;
  tone?: "warning" | "danger";
}) {
  return (
    <Link
      href={href}
      className={cn(
        "flex items-center gap-3 rounded-xl border px-3.5 py-2.5 text-sm transition-colors",
        tone === "danger"
          ? "border-destructive/30 bg-destructive/10 text-destructive hover:bg-destructive/15"
          : "border-warning/40 bg-warning-bg text-warning-ink hover:bg-warning/20",
      )}
      data-testid="asset-preview-alert"
    >
      <AlertTriangle aria-hidden className="size-5 shrink-0" />
      <span className="min-w-0 flex-1">
        <span className="block font-medium">{title}</span>
        <span className="block text-xs">{detail}</span>
      </span>
      <ChevronRight aria-hidden className="size-4 shrink-0" />
    </Link>
  );
}

/**
 * The register's side panel: the asset picked in the list in a few cards
 * (custody, details, anything that needs attention, recent activity), with
 * Return or move and Open record kept at the bottom.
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
      className="flex flex-col gap-2.5 xl:max-h-[calc(100dvh-2rem)]"
      aria-label={`Asset ${asset.assetNumber}`}
      data-testid="asset-preview"
    >
      <div className="flex flex-col gap-2.5 xl:min-h-0 xl:flex-1 xl:overflow-y-auto">
        <section className="relative flex gap-3 rounded-xl border bg-card p-3.5">
          <div className="nx-icon-badge nx-icon-badge--chip size-16" data-tone="default" aria-hidden>
            <AssetTypeIcon assetType={asset.assetType} className="size-8" />
          </div>
          <div className="min-w-0 flex-1 space-y-1.5 pr-7">
            <h2 className="text-base font-semibold leading-tight">{asset.title}</h2>
            <div className="flex flex-wrap items-center gap-1.5 text-sm text-muted-foreground">
              <span className="font-mono text-xs">{asset.assetNumber}</span>
              <Badge variant={assetStatusBadgeVariant(asset.status)}>{labelAssetEnum(asset.status)}</Badge>
              <Badge variant="outline">{labelAssetEnum(asset.condition)}</Badge>
            </div>
            {asset.subtitle ? <p className="truncate text-xs text-muted-foreground">{asset.subtitle}</p> : null}
            <div className="flex flex-wrap gap-1.5 pt-0.5">
              <Button
                size="sm"
                variant="outline"
                nativeButton={false}
                render={<Link href={`${detail}/label/print`} target="_blank" rel="noopener" />}
              >
                <QrCode aria-hidden />
                QR label
              </Button>
              {canManage ? (
                <Button size="sm" variant="outline" nativeButton={false} render={<Link href={`${detail}/edit`} />}>
                  <Pencil aria-hidden />
                  Edit
                </Button>
              ) : null}
            </div>
          </div>
          <Button
            variant="ghost"
            size="icon"
            className="absolute right-1.5 top-1.5"
            nativeButton={false}
            render={<Link href={closeHref} scroll={false} />}
            aria-label="Close preview"
          >
            <X aria-hidden />
          </Button>
        </section>

        <PanelCard title="Custody" icon={UsersRound} href={section("custody")} testId="asset-preview-custody">
          <Fact label="Holder">
            {asset.holder ? (
              <span className="flex min-w-0 items-center gap-2">
                <span
                  className="grid size-6 shrink-0 place-items-center overflow-hidden rounded-full bg-tint text-[0.625rem] font-bold text-primary"
                  aria-hidden
                >
                  <PhotoOrInitials
                    src={asset.holder.photoSrc ? profilePhotoSizedSrc(asset.holder.photoSrc, 64) : null}
                    initials={asset.holder.initials}
                    size={24}
                  />
                </span>
                {asset.holder.href ? (
                  <Link href={asset.holder.href} className="min-w-0 hover:underline" data-testid="asset-preview-holder-name">
                    {asset.holder.name}
                    {asset.holder.board ? " · Board" : ""}
                  </Link>
                ) : (
                  <span className="min-w-0" data-testid="asset-preview-holder-name">{asset.holder.name}</span>
                )}
              </span>
            ) : (
              <span className="text-muted-foreground">Not assigned</span>
            )}
          </Fact>
          <Fact label="Location">{asset.location ?? <span className="text-muted-foreground">Not set</span>}</Fact>
          {asset.loanDue && !asset.loanOverdue ? <Fact label="Loan due">{formatDisplayDate(asset.loanDue)}</Fact> : null}
        </PanelCard>

        <PanelCard title="Asset details" icon={Monitor} href={section("overview")} testId="asset-preview-details">
          <Fact label="Purchased">
            {asset.purchaseDate || asset.purchaseDatePrecision
              ? formatHistoricalDate(asset.purchaseDate, asset.purchaseDatePrecision)
              : "—"}
          </Fact>
          <Fact label="Cost">{costLabel(asset)}</Fact>
          <Fact label="Serial">
            <span className="font-mono text-xs">{asset.serialNumber ?? "—"}</span>
          </Fact>
          {warrantyDays !== null && warrantyDays > 90 ? (
            <Fact label="Warranty">{formatDisplayDate(asset.warrantyEndsOn!)}</Fact>
          ) : null}
          {asset.lastVerified ? (
            <Fact label="Last verified">
              {formatDisplayDate(asset.lastVerified.at)} · {labelAssetEnum(asset.lastVerified.outcome).toLowerCase()}
            </Fact>
          ) : null}
        </PanelCard>

        {asset.loanOverdue && asset.loanDue ? (
          <AlertCard tone="danger" title="Loan overdue" detail={`Was due ${formatDisplayDate(asset.loanDue)}`} href={section("custody")} />
        ) : null}
        {warrantyDays !== null && warrantyDays < 0 ? (
          <AlertCard title="Warranty ended" detail={formatDisplayDate(asset.warrantyEndsOn!)} href={detail} />
        ) : warrantyDays !== null && warrantyDays <= 90 ? (
          <AlertCard
            title="Warranty ending soon"
            detail={`${formatDisplayDate(asset.warrantyEndsOn!)} · ${warrantyDays === 0 ? "today" : `${warrantyDays} day${warrantyDays === 1 ? "" : "s"} left`}`}
            href={detail}
          />
        ) : null}
        {!asset.lastVerified ? (
          <AlertCard title="Verification pending" detail="Not counted yet" href={section("verification")} />
        ) : null}

        {asset.activity.length ? (
          <section className="rounded-xl border bg-card px-3.5 py-3" data-testid="asset-preview-activity">
            <Link
              href={section("history")}
              className="-mx-1 flex items-center justify-between gap-2 rounded-md px-1 text-sm font-medium hover:text-primary"
            >
              <span className="flex items-center gap-2">
                <span className="nx-icon-badge size-6" data-tone="default" aria-hidden>
                  <Clock className="size-3.5" />
                </span>
                Recent activity
              </span>
              <ChevronRight aria-hidden className="size-4 text-muted-foreground" />
            </Link>
            <ol className="mt-2.5 space-y-3">
              {asset.activity.map((item, index) => (
                <li key={`${item.at}-${item.text}`} className="relative flex gap-3 text-sm">
                  {index < asset.activity.length - 1 ? (
                    <span aria-hidden className="absolute left-[4.5px] top-3.5 h-[calc(100%+0.25rem)] w-px bg-border" />
                  ) : null}
                  <span
                    aria-hidden
                    className={cn(
                      "mt-1.5 size-2.5 shrink-0 rounded-full",
                      index === 0 ? "bg-primary" : "bg-muted-foreground/40",
                    )}
                  />
                  <span className="min-w-0">
                    <span className="block font-medium leading-snug">{item.text}</span>
                    <span className="block text-xs text-muted-foreground">{formatDisplayDate(item.at)}</span>
                  </span>
                </li>
              ))}
            </ol>
          </section>
        ) : null}
      </div>

      <div className="flex gap-2 rounded-xl border bg-card p-2.5" data-testid="asset-preview-actions">
        {canMove ? (
          <AssetPreviewCustodyActions
            assetId={asset.id}
            options={custodyOptions}
            assignedEmployeeId={asset.custody.assignedEmployeeId}
            isAssigned={asset.custody.isAssigned}
            pairedChildCount={asset.custody.pairedChildCount}
            returnTo={returnTo}
          />
        ) : null}
        <Button size="sm" variant="outline" className="flex-1" nativeButton={false} render={<Link href={detail} />}>
          <ExternalLink aria-hidden />
          Open record
        </Button>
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

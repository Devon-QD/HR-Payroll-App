import { PanelCallout, type TimelineEntry } from "@/src/components/record/panel-parts";
import { ItemPanel } from "@/src/components/record/item-panel";
import Link from "@/src/components/app/link";
import { PhotoOrInitials } from "@/src/components/app/photo-or-initials";
import { profilePhotoSizedSrc } from "@/src/modules/hr/lib/profile-photo-shared";
import { Badge } from "@/components/ui/badge";
import { assetStatusBadgeVariant } from "@/src/config/ui-colors";
import { formatDisplayDate } from "@/src/lib/format";
import type { AssetPreview } from "@/src/modules/assets/data/get-asset-preview";
import { AssetActionButtons } from "@/src/modules/assets/components/asset-actions";
import { LastSeenLine } from "@/src/modules/assets/components/seen-button";
import type { AssetActionsData } from "@/src/modules/assets/data/get-asset-actions";
import { COST_CERTAINTY_LABELS, formatHistoricalDate, isCostCertainty } from "@/src/modules/assets/lib/asset-certainty";
import { vehicleFacts } from "@/src/modules/assets/components/vehicle-facts";
import { labelAssetEnum } from "@/src/modules/assets/lib/asset-enums";
import { AssetTypeIcon } from "@/src/modules/assets/lib/asset-type-icon";
import { SEEN_HOW_LABELS, type LastSeen } from "@/src/modules/assets/lib/asset-seen";
import type { HistoryEvent } from "@/src/modules/assets/lib/resource-history";

const LISTED = 5;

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

/** One piece of equipment beside the list: who has it, where, what to do, and what happened to it. */
export function AssetPreviewPanel({
  asset,
  closeHref,
  canManage,
  canMarkSeen,
  actions,
  events,
  lastSeen,
  returnTo,
}: {
  asset: AssetPreview;
  closeHref: string;
  canManage: boolean;
  canMarkSeen: boolean;
  /** Give out, Take back, Move and Repair; null when it can no longer be read. */
  actions: AssetActionsData | null;
  /** Newest first. */
  events: HistoryEvent[];
  lastSeen: LastSeen | null;
  /** The list's address to come back to after giving out or taking back. */
  returnTo: string;
}) {
  const detail = `/assets/${asset.id}`;
  const section = (name: string) => `${detail}?section=${name}`;
  const warrantyDays = warrantyDaysLeft(asset.warrantyEndsOn, new Date());
  const { holder } = asset;
  const holderName = holder ? `${holder.name}${holder.board ? " · Board" : ""}` : "";
  const away = actions?.repair.open ?? null;
  const history: TimelineEntry[] = events.slice(0, LISTED).map((event, index) => ({
    id: event.id,
    title: event.title,
    href: event.href ?? undefined,
    meta: [formatDisplayDate(event.on), event.by ? `by ${event.by}` : null].filter(Boolean).join(" · "),
    tone: index === 0 ? "out" : "neutral",
  }));

  return (
    <ItemPanel
      testId="asset-preview"
      label={`Asset ${asset.assetNumber}`}
      icon={<AssetTypeIcon assetType={asset.assetType} className="size-6" />}
      title={asset.title}
      code={asset.assetNumber}
      badges={<Badge variant={assetStatusBadgeVariant(asset.status)}>{labelAssetEnum(asset.status)}</Badge>}
      closeHref={closeHref}
      facts={[
        {
          label: "Who has it",
          testId: "asset-preview-custody",
          value: holder ? (
            <span className="flex min-w-0 items-center gap-2">
              <span className="grid size-7 shrink-0 place-items-center overflow-hidden rounded-full bg-tint text-xs font-bold text-primary" aria-hidden>
                <PhotoOrInitials src={holder.photoSrc ? profilePhotoSizedSrc(holder.photoSrc, 128) : null} initials={holder.initials} size={28} />
              </span>
              <span className="min-w-0" data-testid="asset-preview-holder-name">
                {holder.href ? <Link href={holder.href} className="hover:underline">{holderName}</Link> : holderName}
              </span>
            </span>
          ) : asset.status === "AVAILABLE" ? (
            "Nobody, in stock"
          ) : (
            "Nobody"
          ),
        },
        { label: away ? "Kept at" : "Where it is", value: asset.location ?? "Not recorded" },
        { label: "Condition", value: labelAssetEnum(asset.condition) },
        asset.loanDue
          ? { label: "Loan due", value: formatDisplayDate(asset.loanDue) }
          : { label: "Last seen", value: lastSeen ? `${formatDisplayDate(lastSeen.at)}, ${SEEN_HOW_LABELS[lastSeen.how].toLowerCase()}` : "Not since it was added" },
        ...(actions?.vehicle ? vehicleFacts(actions.vehicle) : []),
      ]}
      actions={actions ? <AssetActionButtons data={actions} returnTo={returnTo} /> : null}
      notices={
        <>
          {asset.loanOverdue && asset.loanDue ? (
            <PanelCallout tone="danger" title="Loan overdue" testId="asset-preview-alert">
              {`Was due ${formatDisplayDate(asset.loanDue)}`}
            </PanelCallout>
          ) : null}
          {warrantyDays !== null && warrantyDays <= 90 ? (
            <PanelCallout title={warrantyDays < 0 ? "Warranty ended" : "Warranty ending soon"} testId="asset-preview-alert">
              {`${formatDisplayDate(asset.warrantyEndsOn!)}${warrantyDays < 0 ? "" : warrantyDays === 0 ? " · today" : ` · ${warrantyDays} day${warrantyDays === 1 ? "" : "s"} left`}`}
            </PanelCallout>
          ) : null}
          {canMarkSeen ? <LastSeenLine assetId={asset.id} lastSeen={lastSeen} canMark /> : null}
        </>
      }
      history={history}
      historyHref={events.length > LISTED ? section("history") : null}
      detailsTestId="asset-preview-details"
      details={[
        ...(asset.subtitle ? [{ label: "Name or tag", value: asset.subtitle }] : []),
        { label: "Serial", value: asset.serialNumber ?? "Not recorded" },
        { label: "Purchased", value: asset.purchaseDate || asset.purchaseDatePrecision ? formatHistoricalDate(asset.purchaseDate, asset.purchaseDatePrecision) : "Not recorded" },
        ...(actions?.showsCost ? [{ label: "Cost", value: costLabel(asset) }] : []),
        { label: "Warranty", value: asset.warrantyEndsOn ? `Until ${formatDisplayDate(asset.warrantyEndsOn)}` : "Not recorded" },
        { label: "Last counted", value: asset.lastVerified ? `${formatDisplayDate(asset.lastVerified.at)}, ${labelAssetEnum(asset.lastVerified.outcome).toLowerCase()}` : "Not counted yet" },
      ]}
      recordHref={detail}
      labelHref={`${detail}/label/print`}
      editHref={canManage ? `${detail}/edit` : null}
    />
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

"use client";

import { useRecordDeletionAllowed } from "@/src/core/providers/application-chrome-provider";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Activity,
  AlertTriangle,
  ArrowLeftRight,
  Barcode,
  ChevronRight,
  Cpu,
  Laptop,
  Link2,
  MapPin,
  Printer,
  Receipt,
  RotateCcw,
  ShieldCheck,
  StickyNote,
  UserRound,
  type LucideIcon,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { RecordBand, RecordBandChip } from "@/src/components/record/record-band";
import { CalmCard, DetailItem, DetailList, QuickFactPerson } from "@/src/components/record/detail";
import {
  DetailsGrid,
  IdentifiersCard,
  SideRow,
  StatTile,
  WarrantyMeter,
  type StatTone,
} from "@/src/modules/assets/components/asset-overview-panels";
import { RecordShell } from "@/src/components/record/record-shell";
import { personInitialsFromDisplayName } from "@/src/lib/person-initials";
import { PageShell } from "@/src/components/layout/page-shell";
import { OverflowMenu } from "@/src/components/overflow-menu";
import { assetStatusBadgeVariant } from "@/src/config/ui-colors";
import { MoneyAmount } from "@/src/components/money-amount";
import { formatDisplayDate } from "@/src/lib/format";
import {
  AssetAssignForm,
  AssetReturnForm,
} from "@/src/modules/assets/components/asset-assign-return-forms";
import { AssetDeleteDialog } from "@/src/modules/assets/components/asset-delete-dialog";
import { MoveRegisterDialog } from "@/src/modules/assets/components/move-register-dialog";
import { AssetDisposeForm, AssetReinstateForm } from "@/src/modules/assets/components/asset-dispose-form";
import { AssetDocumentsPanel } from "@/src/modules/assets/components/asset-documents-panel";
import { AssetKitPanel } from "@/src/modules/assets/components/asset-kit-panel";
import type { AssetPlaceHistory } from "@/src/modules/assets/lib/asset-place";
import { AssetMovementHistory } from "@/src/modules/assets/components/asset-movement-history";
import { AssetRepair, type AssetRepairProps, type RepairWindow } from "@/src/modules/assets/components/asset-repair";
import { ResourceHistory } from "@/src/modules/assets/components/resource-history";
import type { HistoryEvent } from "@/src/modules/assets/lib/resource-history";
import { EssAssetActionsPanel } from "@/src/modules/assets/components/ess-asset-actions-panel";
import type { AssetDocumentRow } from "@/src/modules/assets/data/get-asset-documents";
import type { AssetHistoryEntry, AssetVerificationEntry } from "@/src/modules/assets/data/get-asset-overview";
import type {
  AssetDetail,
  AssetFormOptions,
  AssetPairOption,
} from "@/src/modules/assets/data/get-assets";
import {
  isOpenLoanOverdue,
  warrantyAttention,
  warrantyRegisterLabel,
} from "@/src/modules/assets/lib/asset-attention-rules";
import { assetRecordGaps } from "@/src/modules/assets/lib/asset-record-gaps";
import {
  ASSET_DETAIL_SECTIONS,
  ASSET_DETAIL_SECTION_LABELS,
  SELF_SERVICE_SECTIONS,
  resolveAssetDetailSection,
  visibleAssetDetailSection,
  type AssetDetailSection,
} from "@/src/modules/assets/lib/asset-detail-sections";
import { assetAttentionItems, type AttentionTone } from "@/src/modules/assets/lib/asset-overview";
import {
  OPERATIONAL_LABELS,
  VERIFICATION_LABELS,
  operationalStatus,
  verificationStatus,
} from "@/src/modules/assets/lib/asset-state";
import { labelAssetEnum } from "@/src/modules/assets/lib/asset-enums";
import { COST_CERTAINTY_LABELS, formatHistoricalDate, isCostCertainty } from "@/src/modules/assets/lib/asset-certainty";
import { isAssetDisposalStatus } from "@/src/modules/assets/lib/asset-loan";
import { employeeDisplayName } from "@/src/modules/assets/lib/employee-label";
import {
  assetHolderAssetsHref,
  isBoardHolder,
} from "@/src/modules/assets/lib/asset-holder";
import {
  canAcknowledgeAssetReceipt,
  canReportAssetDamage,
} from "@/src/modules/assets/lib/ess-asset-actions-policy";
import { LastSeenLine } from "@/src/modules/assets/components/seen-button";
import type { LastSeen } from "@/src/modules/assets/lib/asset-seen";

const OBSERVATION_LABELS: Record<string, string> = {
  PENDING: "Not yet counted",
  OK: "Seen, as recorded",
  MISSING: "Not found",
  DAMAGED: "Seen, damaged",
  UNEXPECTED: "Found, not expected",
};

const ATTENTION_DOT: Record<AttentionTone, string> = {
  danger: "bg-destructive",
  warning: "bg-warning",
  info: "bg-muted-foreground/50",
};

function custodyDays(outDate: string, nowMs: number): number | null {
  const start = new Date(`${outDate}T00:00:00`);
  const end = new Date(`${new Date(nowMs).toISOString().slice(0, 10)}T00:00:00`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    return null;
  }
  const ms = end.getTime() - start.getTime();
  if (ms < 0) return null;
  return Math.floor(ms / (1000 * 60 * 60 * 24)) + 1;
}

function PropertyGroup({
  title,
  icon,
  children,
  testId,
}: {
  title: string;
  icon: LucideIcon;
  children: React.ReactNode;
  testId?: string;
}) {
  return (
    <div data-testid={testId}>
      <CalmCard icon={icon} title={title}>
        <DetailList columns={3}>{children}</DetailList>
      </CalmCard>
    </div>
  );
}

export function AssetDetailView({
  asset,
  documents = [],
  canManage,
  options,
  pairableChildren,
  isSelfService = false,
  detailBasePath = "/assets",
  initialSection = "overview",
  categoryDisplay = null,
  responsibleDepartment = null,
  verification = [],
  history = [],
  timeline = null,
  places = null,
  lastSeen,
  retirement,
  repair = null,
  canMarkSeen = false,
  hasClassifications = false,
  comments = null,
  references = null,
  stock = null,
  maintenance = null,
  sideCards = null,
  canDelete: canDeleteProp = false,
  canReinstate: canReinstateProp = false,
}: {
  asset: AssetDetail;
  documents?: AssetDocumentRow[];
  canManage: boolean;
  options: AssetFormOptions | null;
  pairableChildren: AssetPairOption[];
  /** ESS own-asset view — no cost / full history of other custodians. */
  isSelfService?: boolean;
  detailBasePath?: string;
  /** From `?section=` or legacy `?tab=` (see asset-detail-sections). */
  initialSection?: AssetDetailSection;
  /** Configured category, its group and its field values (when it has one). */
  categoryDisplay?: AssetCategoryDisplay | null;
  /** Accountable department, as a full path (slice 1d). */
  responsibleDepartment?: { id: string; label: string } | null;
  /** This asset's stock-count lines, newest first (staff view only). */
  verification?: AssetVerificationEntry[];
  /** Everything that happened to it, from every part of the app (staff view only). */
  timeline?: { events: HistoryEvent[]; more: boolean } | null;
  /** This asset's audit trail, newest first (staff view only). */
  history?: AssetHistoryEntry[];
  /** Where it has been. Left out on My assets. */
  places?: AssetPlaceHistory | null;
  /** When somebody last had it in front of them. Left out on My assets. */
  lastSeen?: LastSeen | null;
  /** Why and when it stopped being used, on a retired, lost or stolen asset. */
  retirement?: React.ReactNode;
  /** Out for repair or back; its window opens from the ⋯ menu too. Left out on My assets. */
  repair?: Omit<AssetRepairProps, "assetId" | "assetNumber" | "status" | "condition" | "held" | "window" | "onWindow"> | null;
  canMarkSeen?: boolean;
  /** The organisation has usage / mobility / ownership lists (so a blank one is worth naming). */
  hasClassifications?: boolean;
  /** Record comments, shown at the foot of the overview. */
  comments?: React.ReactNode;
  /** Registry references linked to this asset. */
  references?: React.ReactNode;
  /** Stock used by this asset (consumables and cost of ownership): first on the left, beside Custody. */
  stock?: React.ReactNode;
  /** Maintenance: in the left column under Details. */
  maintenance?: React.ReactNode;
  /** Further working cards at the foot of the right column (set aside, same model). */
  sideCards?: React.ReactNode;
  /** Asset administrators can delete the record permanently. */
  canDelete?: boolean;
  /** May bring a retired, lost or stolen asset back (same permission as disposing it). */
  canReinstate?: boolean;
}) {
  const router = useRouter();
  // Settings → Security switches: no Delete while deleting is off.
  const deletionAllowed = useRecordDeletionAllowed();
  const canDelete = canDeleteProp && deletionAllowed;
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [moveOpen, setMoveOpen] = useState(false);
  const [repairWindow, setRepairWindow] = useState<RepairWindow>(null);
  const [section, setSection] = useState<AssetDetailSection>(
    visibleAssetDetailSection(initialSection, isSelfService),
  );

  useEffect(() => {
    function syncFromUrl() {
      const params = new URLSearchParams(window.location.search);
      const next = resolveAssetDetailSection(params.get("section") ?? params.get("tab"));
      setSection(visibleAssetDetailSection(next, isSelfService));
    }
    window.addEventListener("popstate", syncFromUrl);
    return () => window.removeEventListener("popstate", syncFromUrl);
  }, [isSelfService]);

  function showSection(next: AssetDetailSection) {
    const resolved = visibleAssetDetailSection(next, isSelfService);
    setSection(resolved);
    const url = new URL(window.location.href);
    url.searchParams.delete("tab");
    if (resolved === "overview") {
      url.searchParams.delete("section");
    } else {
      url.searchParams.set("section", resolved);
    }
    window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
  }
  const [assignOpen, setAssignOpen] = useState(false);
  const [returnOpen, setReturnOpen] = useState(false);
  const [disposeOpen, setDisposeOpen] = useState(false);
  const [reinstateOpen, setReinstateOpen] = useState(false);
  const [nowMs] = useState(() => Date.now());

  const productName =
    [asset.manufacturer, asset.modelName].filter(Boolean).join(" ") ||
    labelAssetEnum(asset.assetType);
  const categoryName = categoryDisplay?.categoryName ?? labelAssetEnum(asset.category);

  // Kept somewhere is not the same as given to someone: only the latter can come back.
  const isAssigned =
    Boolean(asset.assignedEmployeeId) ||
    asset.assignments.some((row) => !row.returnedAt) ||
    asset.status === "ASSIGNED";
  const isPairedChild = Boolean(asset.parentAssetId);

  const openAssignment = useMemo(
    () => asset.assignments.find((row) => !row.returnedAt) ?? null,
    [asset.assignments],
  );
  // Days held only count from an exact start (phase C).
  const daysHeld = openAssignment && !openAssignment.originalAssignedPrecision
    ? custodyDays(openAssignment.assignedAt.slice(0, 10), nowMs)
    : null;

  const warranty = warrantyAttention(asset.warrantyEndsOn, new Date(nowMs));
  const warrantyLabel = warrantyRegisterLabel(asset.warrantyEndsOn, new Date(nowMs));
  const recordGaps = isSelfService
    ? []
    : assetRecordGaps({
        assetTag: asset.assetTag,
        locationId: asset.locationId,
        status: asset.status,
        assignedEmployeeId: asset.assignedEmployeeId,
      });

  const warrantyText =
    warrantyLabel.kind === "missing"
      ? asset.warrantyEndsOnPrecision
        ? formatHistoricalDate(asset.warrantyEndsOn, asset.warrantyEndsOnPrecision)
        : "Not recorded"
      : warrantyLabel.kind === "expired"
        ? `Expired · ${formatDisplayDate(warrantyLabel.endsOn)}`
        : `Active · ${formatDisplayDate(warrantyLabel.endsOn)}${
            warranty?.kind === "expiring"
              ? warranty.daysUntilEnd === 0
                ? " · ends today"
                : ` · ${warranty.daysUntilEnd} days left`
              : ""
          }`;

  const assigneeLabel = asset.assignedEmployee
    ? employeeDisplayName(asset.assignedEmployee)
    : asset.location
      ? `Office · ${asset.location.name}`
      : null;

  const isDisposed = isAssetDisposalStatus(asset.status);
  const canActOnCustody = canManage && options && !isPairedChild && !isDisposed;
  const canDispose = canManage && !isPairedChild && !isDisposed;
  // Paired items come back with their parent, so only the parent shows it.
  const canReinstate = canReinstateProp && !isSelfService && !isPairedChild && isDisposed;
  const primaryActionLabel = isAssigned ? "Transfer" : "Assign";
  const loanDue = openAssignment?.expectedReturnAt ?? null;
  const loanOverdue = isOpenLoanOverdue(loanDue, new Date(nowMs));
  const visibleSections = isSelfService ? SELF_SERVICE_SECTIONS : ASSET_DETAIL_SECTIONS;
  const kitCount = asset.childAssets.length + (asset.parentAsset ? 1 : 0);
  const documentCount = isSelfService ? 0 : documents.length;

  const verificationState = isSelfService
    ? null
    : verificationStatus(
        verification.map((line) => ({
          observation: line.observation,
          observedAt: line.observedAt,
          reconciledAt: line.reconciledAt,
          campaignStatus: line.campaignStatus,
        })),
        new Date(nowMs),
      );
  const operational = operationalStatus(asset.status);

  const attention = isSelfService
    ? []
    : assetAttentionItems({
        recordGaps,
        warranty,
        loanOverdue,
        loanDue,
        openCustodyPrecision: openAssignment?.originalAssignedPrecision ?? null,
        verification: verificationState?.status ?? null,
        missing: asset.status === "LOST" || asset.status === "STOLEN",
        purchaseUnrecorded:
          !asset.purchaseDate && !asset.purchaseDatePrecision && !asset.purchaseCost && !asset.purchaseCostCertainty,
      });

  const receiptAcknowledgedAt = openAssignment?.receiptAcknowledgedAt ?? null;
  const essCanAcknowledge =
    isSelfService &&
    canAcknowledgeAssetReceipt({
      hasProfileViewOwn: true,
      sessionEmployeeId: asset.assignedEmployeeId,
      assetAssignedEmployeeId: asset.assignedEmployeeId,
      openAssignmentEmployeeId: openAssignment?.employee?.id ?? null,
      receiptAcknowledgedAt,
    });
  const essCanReportDamage =
    isSelfService &&
    canReportAssetDamage({
      hasProfileViewOwn: true,
      sessionEmployeeId: asset.assignedEmployeeId,
      assetAssignedEmployeeId: asset.assignedEmployeeId,
      openAssignmentEmployeeId: openAssignment?.employee?.id ?? null,
      assetStatus: asset.status,
    });

  const conditionTone: StatTone = ["NEW", "EXCELLENT", "GOOD"].includes(asset.condition)
    ? "good"
    : ["POOR", "DAMAGED", "BEYOND_REPAIR", "BROKEN"].includes(asset.condition)
      ? "bad"
      : "neutral";
  const verificationTone: StatTone =
    verificationState?.status === "VERIFIED"
      ? "good"
      : verificationState?.status === "DISCREPANCY"
        ? "bad"
        : verificationState?.status === "VERIFICATION_OVERDUE"
          ? "warn"
          : "neutral";

  const overflowItems = [
    ...(canActOnCustody && isAssigned
      ? [{ key: "return", label: "Return", onSelect: () => setReturnOpen(true) }]
      : []),
    ...(repair?.canAct && !isDisposed
      ? asset.status === "IN_REPAIR"
        ? [{ key: "repair-back", label: "Back from repair", onSelect: () => setRepairWindow("back") }]
        : [{ key: "repair-send", label: "Send for repair", onSelect: () => setRepairWindow("send") }]
      : []),
    ...(!isSelfService
      ? [{ key: "label", label: "Print label", href: `/assets/${asset.id}/label/print` }]
      : []),
    ...(canManage ? [{ key: "edit", label: "Edit asset", href: `/assets/${asset.id}/edit` }] : []),
    ...(canManage && !isSelfService
      ? [{ key: "move-register", label: "Move to another register", onSelect: () => setMoveOpen(true) }]
      : []),
    ...(canDispose
      ? [
          {
            key: "dispose",
            label: "No longer used",
            onSelect: () => setDisposeOpen(true),
            destructive: true,
            separatorBefore: true,
          },
        ]
      : []),
    ...(canDelete && !isSelfService
      ? [
          {
            key: "delete",
            label: "Delete permanently",
            onSelect: () => setDeleteOpen(true),
            destructive: true,
            separatorBefore: !canDispose,
          },
        ]
      : []),
  ];

  const statusVariant = assetStatusBadgeVariant(asset.status);
  const statusTone =
    statusVariant === "success"
      ? "success"
      : statusVariant === "warning"
        ? "warning"
        : statusVariant === "destructive"
          ? "danger"
          : "neutral";

  // Board members hold assets too; they have no login, so receipt is never
  // acknowledged in the app and the Asset Officer follows up returns.
  const heldByBoard = isBoardHolder(asset.assignedEmployee);

  const timelineCount = asset.assignments.length + (places?.moves.length ?? 0);
  const sectionCount = (id: AssetDetailSection): number =>
    id === "custody"
      ? timelineCount
      : id === "documents"
        ? documentCount
        : id === "verification"
          ? verification.length
          : 0;

  // Header (phase D): name, "number · category", operational status, actions.
  const band = (
    <RecordBand
      title={productName}
      subtitle={[asset.assetNumber, categoryName, asset.computerName].filter(Boolean).join(" · ")}
      icon={<Laptop />}
      chips={
        <>
          <RecordBandChip label={OPERATIONAL_LABELS[operational]} tone={statusTone} />
          <RecordBandChip label={labelAssetEnum(asset.condition)} tone={conditionTone === "bad" ? "danger" : "neutral"} />
          {loanOverdue ? <RecordBandChip label="Loan overdue" tone="danger" /> : null}
          {heldByBoard ? <RecordBandChip label="Held by Board member" /> : null}
        </>
      }
      actions={
        <>
          {canReinstate ? (
            <Button type="button" variant="outline" onClick={() => setReinstateOpen(true)} data-testid="asset-reinstate">
              <RotateCcw />
              Reinstate
            </Button>
          ) : null}
          {canActOnCustody ? (
            <Button type="button" onClick={() => setAssignOpen(true)}>
              {isAssigned ? <ArrowLeftRight /> : <UserRound />}
              {primaryActionLabel}
            </Button>
          ) : null}
          <OverflowMenu label="Asset actions" items={overflowItems} />
        </>
      }
      tabs={
        visibleSections.length > 1 ? (
          <nav aria-label="Asset sections" className="nx-record-tabs" data-testid="asset-detail-tabs">
            {visibleSections.map((id) => {
              const count = sectionCount(id);
              const label = ASSET_DETAIL_SECTION_LABELS[id];
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => showSection(id)}
                  aria-current={section === id ? "page" : undefined}
                  className="nx-record-tab"
                >
                  {count > 0 ? `${label} (${count})` : label}
                </button>
              );
            })}
          </nav>
        ) : undefined
      }
    />
  );

  const custodyNote = openAssignment
    ? openAssignment.originalAssignedPrecision
      ? `Since ${formatHistoricalDate(openAssignment.originalAssignedOn, openAssignment.originalAssignedPrecision).toLowerCase()} (recorded ${formatDisplayDate(openAssignment.assignedAt.slice(0, 10))})`
      : [
          `Since ${formatDisplayDate(openAssignment.assignedAt.slice(0, 10))}`,
          daysHeld != null ? `${daysHeld} day${daysHeld === 1 ? "" : "s"}` : null,
        ]
          .filter(Boolean)
          .join(" · ")
    : null;

  const costValue =
    asset.purchaseCost && asset.purchaseCostCertainty !== "CONFIRMED_ZERO" ? (
      <>
        {asset.purchaseCostCertainty === "ESTIMATED" ? "About " : null}
        <MoneyAmount value={Number(asset.purchaseCost)} currency={asset.currencyCode} size="sm" />
      </>
    ) : asset.purchaseCostCertainty && isCostCertainty(asset.purchaseCostCertainty) ? (
      COST_CERTAINTY_LABELS[asset.purchaseCostCertainty]
    ) : null;

  const panelClass = (id: AssetDetailSection) => cn("min-w-0 space-y-4", section !== id && "hidden");

  const custodyPanel = (
    <>
      <AssetMovementHistory
        assetId={asset.id}
        assignments={asset.assignments}
        canManage={canManage}
        registeredAt={asset.createdAt}
        places={places}
      />
      <AssetKitPanel
        assetId={asset.id}
        parentAsset={asset.parentAsset}
        childAssets={asset.childAssets}
        pairableChildren={pairableChildren}
        canManage={canManage}
        detailBasePath={detailBasePath}
      />
    </>
  );

  return (
    <PageShell size="lg">
      <RecordShell band={band}>
        {/* Overview: summary strip, then details on the left and the working cards on the right. */}
        <div className={panelClass("overview")} data-testid="asset-section-overview">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" data-testid="asset-summary">
            <StatTile
              icon={UserRound}
              label="Custodian"
              value={assigneeLabel ?? (asset.location ? "In stock" : "Unassigned")}
              detail={custodyNote ?? (loanDue ? null : "Not issued")}
              tone={loanOverdue ? "bad" : openAssignment ? "good" : "neutral"}
              onOpen={isSelfService ? undefined : () => showSection("custody")}
              testId="asset-stat-custodian"
            />
            <StatTile
              icon={MapPin}
              label="Location"
              value={asset.location ? asset.location.name : "Not set"}
              detail={!isSelfService && responsibleDepartment ? responsibleDepartment.label : asset.location?.code}
              tone={asset.location ? "neutral" : "warn"}
              testId="asset-stat-location"
            />
            <StatTile
              icon={Activity}
              label="Condition"
              value={labelAssetEnum(asset.condition)}
              detail={asset.classification?.usage ? `Usage · ${asset.classification.usage}` : null}
              tone={conditionTone}
              testId="asset-stat-condition"
            />
            {verificationState ? (
              <StatTile
                icon={ShieldCheck}
                label="Verification"
                value={VERIFICATION_LABELS[verificationState.status]}
                detail={
                  verificationState.lastVerifiedAt
                    ? `Last seen ${formatDisplayDate(verificationState.lastVerifiedAt.toISOString().slice(0, 10))}`
                    : "Never counted"
                }
                tone={verificationTone}
                onOpen={() => showSection("verification")}
                testId="asset-stat-verification"
              />
            ) : (
              <StatTile icon={ShieldCheck} label="Warranty" value={warrantyText} tone={warranty?.kind === "expiring" ? "warn" : "neutral"} />
            )}
          </div>

          {attention.length > 0 ? (
            <section
              className="rounded-xl border border-border bg-card px-4 py-3"
              aria-labelledby="asset-attention-title"
              data-testid="asset-attention"
            >
              <div className="mb-1 flex items-center justify-between gap-2">
                <h2 id="asset-attention-title" className="flex items-center gap-2 text-sm font-semibold">
                  <AlertTriangle className="size-4 text-warning-ink" aria-hidden />
                  Attention required
                  <span className="rounded-full bg-muted px-1.5 text-xs font-medium text-muted-foreground">{attention.length}</span>
                </h2>
                {canManage && recordGaps.length > 0 ? (
                  <Link href={`/assets/${asset.id}/edit`} className="text-xs font-medium text-primary underline-offset-2 hover:underline">
                    Update record
                  </Link>
                ) : null}
              </div>
              <ul className="divide-y divide-border/60 text-sm">
                {attention.map((item) => (
                  <li key={item.key} className="flex items-center justify-between gap-3 py-1.5">
                    <span className="flex min-w-0 items-center gap-2.5">
                      <span className={cn("size-2 shrink-0 rounded-full", ATTENTION_DOT[item.tone])} aria-hidden />
                      <span className="truncate">{item.label}</span>
                    </span>
                    {item.section ? (
                      <button
                        type="button"
                        className="inline-flex shrink-0 items-center gap-0.5 text-xs font-medium text-muted-foreground hover:text-foreground"
                        onClick={() => showSection(item.section!)}
                      >
                        {ASSET_DETAIL_SECTION_LABELS[item.section]}
                        <ChevronRight className="size-3" aria-hidden />
                      </button>
                    ) : null}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {retirement}
          {repair ? (
            <AssetRepair
              {...repair}
              assetId={asset.id}
              assetNumber={asset.assetNumber}
              status={asset.status}
              condition={asset.condition}
              held={isAssigned}
              window={repairWindow}
              onWindow={setRepairWindow}
            />
          ) : null}
          {/* Layout B: stock first on the left beside Custody; the rest of the working cards follow on the right. */}
          <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
            {stock ? <div className="min-w-0 lg:col-start-1 lg:row-start-1">{stock}</div> : null}
            <div className="min-w-0 space-y-4 lg:col-start-1">
              {isSelfService ? (
                <EssAssetActionsPanel
                  assetId={asset.id}
                  receiptAcknowledgedAt={receiptAcknowledgedAt}
                  canAcknowledge={essCanAcknowledge}
                  canReportDamage={essCanReportDamage}
                  currentCondition={asset.condition}
                />
              ) : null}

              {isPairedChild && asset.parentAsset ? (
                <p className="rounded-xl border border-border bg-muted/40 px-4 py-2.5 text-sm text-muted-foreground">
                  Paired under{" "}
                  <Link
                    href={`${detailBasePath}/${asset.parentAsset.id}`}
                    className="font-medium text-foreground underline-offset-2 hover:underline"
                  >
                    {asset.parentAsset.assetNumber}
                  </Link>
                  . Assign or return from the parent so the kit moves together.
                </p>
              ) : null}

              <div data-testid="asset-particulars">
                <CalmCard icon={Barcode} title="Details">
                  <DetailsGrid
                    editHref={canManage ? `/assets/${asset.id}/edit` : null}
                    entries={[
                      { label: "Manufacturer", value: asset.manufacturer },
                      { label: "Model", value: asset.modelName },
                      { label: "Type", value: labelAssetEnum(asset.assetType) },
                      { label: "Category", value: categoryName },
                      { label: "Device name", value: asset.computerName },
                      ...(hasClassifications || asset.classification?.usage || asset.classification?.ownership || asset.classification?.mobility
                        ? [
                            { label: "Usage", value: asset.classification?.usage },
                            { label: "Ownership", value: asset.classification?.ownership },
                            { label: "Mobility", value: asset.classification?.mobility },
                          ]
                        : []),
                      ...(categoryDisplay?.groupName && !isSelfService ? [{ label: "Managed by", value: categoryDisplay.groupName }] : []),
                      ...(!isSelfService && (asset.isHistoricalRecord || asset.informationSource)
                        ? [
                            {
                              label: "Record",
                              value: [asset.isHistoricalRecord ? "From an older register" : null, asset.informationSource]
                                .filter(Boolean)
                                .join(" · "),
                            },
                          ]
                        : []),
                    ]}
                  />
                </CalmCard>
              </div>

              {maintenance}

              {categoryDisplay && categoryDisplay.values.length > 0 ? (
                <div data-testid="asset-specifications">
                  <CalmCard icon={Cpu} title="Technical specifications">
                    <DetailsGrid entries={categoryDisplay.values.map((item) => ({ label: item.label, value: item.display }))} />
                  </CalmCard>
                </div>
              ) : null}

              {asset.description || (!isSelfService && asset.notes) ? (
                <CalmCard icon={StickyNote} title="Notes">
                  <div className="space-y-3 text-sm">
                    {asset.description ? <p className="whitespace-pre-line">{asset.description}</p> : null}
                    {!isSelfService && asset.notes ? (
                      <div>
                        <p className="text-xs text-muted-foreground">Internal</p>
                        <p className="whitespace-pre-line">{asset.notes}</p>
                      </div>
                    ) : null}
                  </div>
                </CalmCard>
              ) : null}
            </div>

            {/* Second in the DOM, so on phones custody and identifiers come before the notes. */}
            <aside className="min-w-0 space-y-4 lg:col-start-2 lg:row-start-1 lg:row-span-4" aria-label="Asset summary">
              <CalmCard
                icon={UserRound}
                title="Custody"
                headingLevel={3}
                meta={
                  isSelfService ? null : (
                    <button
                      type="button"
                      onClick={() => showSection("history")}
                      className="text-xs font-medium text-primary underline-offset-2 hover:underline"
                    >
                      History
                    </button>
                  )
                }
              >
                {asset.assignedEmployee ? (
                  <QuickFactPerson
                    name={assigneeLabel ?? ""}
                    subtitle={
                      heldByBoard
                        ? `#${asset.assignedEmployee.employeeNumber} · Board member`
                        : `#${asset.assignedEmployee.employeeNumber}`
                    }
                    initials={personInitialsFromDisplayName(assigneeLabel)}
                    href={isSelfService ? null : assetHolderAssetsHref(asset.assignedEmployee)}
                  />
                ) : (
                  <p className="text-sm font-medium">{assigneeLabel ?? "Unassigned"}</p>
                )}
                {custodyNote ? <p className="mt-1 text-xs text-muted-foreground">{custodyNote}</p> : null}
                {loanDue ? (
                  <SideRow
                    label="Loan due"
                    value={
                      <span className={loanOverdue ? "text-destructive" : undefined}>
                        {formatDisplayDate(loanDue.slice(0, 10))}
                        {loanOverdue ? " · overdue" : ""}
                      </span>
                    }
                  />
                ) : null}
                {heldByBoard ? (
                  <p className="mt-2 text-xs text-muted-foreground">
                    Board member: no app login, so no receipt acknowledgement. The Asset Officer follows up returns.
                  </p>
                ) : null}
                {canActOnCustody ? (
                  <Button type="button" variant="outline" size="sm" className="mt-3 w-full" onClick={() => setAssignOpen(true)}>
                    {isAssigned ? <ArrowLeftRight /> : <UserRound />}
                    {isAssigned ? "Transfer custody" : "Assign custody"}
                  </Button>
                ) : null}
                {lastSeen === undefined ? null : <LastSeenLine assetId={asset.id} lastSeen={lastSeen} canMark={canMarkSeen} />}
              </CalmCard>

              <CalmCard
                icon={Receipt}
                title={isSelfService ? "Warranty" : "Purchase and warranty"}
                headingLevel={3}
                meta={
                  isSelfService ? null : (
                    <button
                      type="button"
                      onClick={() => showSection("financials")}
                      className="text-xs font-medium text-primary underline-offset-2 hover:underline"
                    >
                      Financials
                    </button>
                  )
                }
              >
                {!isSelfService ? (
                  <>
                    <SideRow
                      label="Purchased"
                      value={
                        asset.purchaseDate || asset.purchaseDatePrecision
                          ? formatHistoricalDate(asset.purchaseDate, asset.purchaseDatePrecision)
                          : <span className="font-normal text-muted-foreground">Not recorded</span>
                      }
                    />
                    <SideRow label="Cost" value={costValue ?? <span className="font-normal text-muted-foreground">Not recorded</span>} />
                    {asset.supplierName ? <SideRow label="Supplier" value={asset.supplierName} /> : null}
                  </>
                ) : null}
                <SideRow label="Warranty" value={warrantyText} />
                {warrantyLabel.kind !== "missing" ? (
                  <div className="mt-1.5">
                    <WarrantyMeter
                      startIso={asset.purchaseDatePrecision && asset.purchaseDatePrecision !== "EXACT" ? null : asset.purchaseDate}
                      endIso={warrantyLabel.endsOn}
                      nowMs={nowMs}
                    />
                  </div>
                ) : null}
              </CalmCard>

              <IdentifiersCard
                rows={[
                  { label: "Asset number", value: asset.assetNumber, copyLabel: "Copy asset number" },
                  { label: "Asset tag", value: asset.assetTag, copyLabel: "Copy asset tag" },
                  { label: "Serial number", value: asset.serialNumber, copyLabel: "Copy serial" },
                ]}
                footer={
                  isSelfService ? null : (
                    <Link
                      href={`/assets/${asset.id}/label/print`}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-primary underline-offset-2 hover:underline"
                    >
                      <Printer className="size-3.5" aria-hidden />
                      Print label
                    </Link>
                  )
                }
              />

              {kitCount > 0 ? (
                <CalmCard
                  icon={Link2}
                  title="Paired items"
                  headingLevel={3}
                  meta={
                    isSelfService ? null : (
                      <button
                        type="button"
                        onClick={() => showSection("custody")}
                        className="text-xs font-medium text-primary underline-offset-2 hover:underline"
                      >
                        Manage
                      </button>
                    )
                  }
                >
                  <ul className="space-y-1 text-sm">
                    {[...(asset.parentAsset ? [{ ...asset.parentAsset, role: "Parent" }] : []), ...asset.childAssets.map((child) => ({ ...child, role: "" }))].map(
                      (member) => (
                        <li key={member.id} className="flex items-baseline justify-between gap-2">
                          <Link
                            href={`${detailBasePath}/${member.id}`}
                            className="min-w-0 truncate font-medium underline-offset-2 hover:underline"
                          >
                            {[member.manufacturer, member.modelName].filter(Boolean).join(" ") || labelAssetEnum(member.assetType)}
                          </Link>
                          <span className="shrink-0 text-xs text-muted-foreground">
                            {member.role ? `${member.role} · ` : ""}
                            {member.assetNumber}
                          </span>
                        </li>
                      ),
                    )}
                  </ul>
                </CalmCard>
              ) : null}

              {sideCards}
            </aside>

            {references ? <div className="min-w-0 lg:col-start-1">{references}</div> : null}
            {comments ? <div className="min-w-0 lg:col-start-1">{comments}</div> : null}
          </div>
        </div>

        {!isSelfService ? (
          <>
            <div className={panelClass("custody")} data-testid="asset-section-custody">
              {custodyPanel}
            </div>

            <div className={panelClass("financials")} data-testid="asset-section-financials">
              <PropertyGroup title="Purchase" icon={Barcode}>
                <DetailItem
                  label="Purchased"
                  value={
                    asset.purchaseDate || asset.purchaseDatePrecision
                      ? formatHistoricalDate(asset.purchaseDate, asset.purchaseDatePrecision)
                      : null
                  }
                />
                <DetailItem label="Cost" value={costValue} />
                <DetailItem
                  label="Received"
                  value={
                    asset.receivedDate || asset.receivedDatePrecision
                      ? formatHistoricalDate(asset.receivedDate, asset.receivedDatePrecision)
                      : null
                  }
                />
                <DetailItem label="Supplier" value={asset.supplierName} />
                <DetailItem label="Supplier ref" value={asset.supplierRef} />
                <DetailItem label="Warranty" value={warrantyText} />
                <DetailItem label="Ownership" value={asset.classification?.ownership ?? null} />
              </PropertyGroup>
              <p className="text-xs text-muted-foreground">
                Depreciation and book value come with the accounting policy (not yet set).
              </p>
            </div>

            <div className={panelClass("verification")} data-testid="asset-section-verification">
              <CalmCard
                title="Verification"
                meta={
                  verificationState ? (
                    <span className="text-xs text-muted-foreground">
                      {VERIFICATION_LABELS[verificationState.status]}
                      {verificationState.lastVerifiedAt
                        ? ` · last seen ${formatDisplayDate(verificationState.lastVerifiedAt.toISOString().slice(0, 10))}`
                        : ""}
                    </span>
                  ) : null
                }
              >
                {verification.length === 0 ? (
                  <p className="text-sm text-muted-foreground">This asset has not been in a stock count yet.</p>
                ) : (
                  <ul className="divide-y divide-border/60 text-sm">
                    {verification.map((line) => (
                      <li key={line.id} className="flex flex-wrap items-baseline justify-between gap-2 py-2">
                        <span>
                          <Link
                            href={`/assets/verifications/${line.campaignId}`}
                            className="font-medium underline-offset-2 hover:underline"
                          >
                            {line.campaignName}
                          </Link>
                          <span className="ml-2 text-muted-foreground">
                            {OBSERVATION_LABELS[line.observation] ?? labelAssetEnum(line.observation)}
                            {line.observedCondition ? ` · ${labelAssetEnum(line.observedCondition)}` : ""}
                            {line.reconciledAt ? " · reconciled" : ""}
                          </span>
                          {line.observedNotes ? (
                            <span className="block text-xs text-muted-foreground">{line.observedNotes}</span>
                          ) : null}
                        </span>
                        <span className="text-xs text-muted-foreground">
                          {line.observedAt ? formatDisplayDate(line.observedAt.slice(0, 10)) : "Pending"}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </CalmCard>
            </div>

            <div className={panelClass("documents")} data-testid="asset-section-documents">
              <AssetDocumentsPanel assetId={asset.id} documents={documents} canManage={canManage} />
            </div>

            <div className={panelClass("history")} data-testid="asset-section-history">
              {timeline ? <ResourceHistory events={timeline.events} more={timeline.more} /> : null}
              <details className="rounded-2xl border bg-card px-4 py-3" data-testid="asset-record-changes">
                <summary className="cursor-pointer text-sm font-medium">Every change made to the record</summary>
                <div className="pt-3">
                {history.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No recorded changes yet.</p>
                ) : (
                  <ol className="divide-y divide-border/60 text-sm">
                    {history.map((event) => (
                      <li key={event.id} className="grid gap-0.5 py-2">
                        <span>{event.description ?? labelAssetEnum(event.action)}</span>
                        <span className="text-xs text-muted-foreground">
                          {formatDisplayDate(event.at.slice(0, 10))}
                          {event.by ? ` · ${event.by}` : ""}
                        </span>
                      </li>
                    ))}
                  </ol>
                )}
                </div>
              </details>
            </div>
          </>
        ) : null}
      </RecordShell>

      {canActOnCustody && options ? (
        <>
          <Dialog open={assignOpen} onOpenChange={setAssignOpen}>
            <DialogContent className="max-w-lg">
              <DialogHeader>
                <DialogTitle>{isAssigned ? "Transfer asset" : "Assign asset"}</DialogTitle>
                <DialogDescription>
                  {isAssigned
                    ? "Move custody to another employee or office."
                    : "Issue this asset to an employee or place it at an office."}
                </DialogDescription>
              </DialogHeader>
              <AssetAssignForm
                assetId={asset.id}
                options={options}
                currentEmployeeId={asset.assignedEmployeeId}
                isAssigned={isAssigned}
                pairedChildCount={asset.childAssets.length}
                alwaysOpen
                hideChrome
                onCancel={() => setAssignOpen(false)}
              />
            </DialogContent>
          </Dialog>

          <Dialog open={returnOpen} onOpenChange={setReturnOpen}>
            <DialogContent className="max-w-lg">
              <DialogHeader>
                <DialogTitle>Return asset</DialogTitle>
                <DialogDescription>Say when it came back, where it is going and how it is.</DialogDescription>
              </DialogHeader>
              <AssetReturnForm assetId={asset.id} locations={options.locations} place={asset.assignedEmployeeId ? (asset.location?.name ?? null) : null} alwaysOpen hideChrome onCancel={() => setReturnOpen(false)} />
            </DialogContent>
          </Dialog>
        </>
      ) : null}

      {canDispose ? (
        <Dialog open={disposeOpen} onOpenChange={setDisposeOpen}>
          <DialogContent className="max-w-lg">
            <DialogHeader>
              <DialogTitle>No longer used</DialogTitle>
              <DialogDescription>Too old, damaged, lost or stolen: say why, and what happened to it.</DialogDescription>
            </DialogHeader>
            <AssetDisposeForm
              assetId={asset.id}
              isAssigned={isAssigned}
              pairedChildCount={asset.childAssets.length}
              alwaysOpen
              hideChrome
              onCancel={() => setDisposeOpen(false)}
            />
          </DialogContent>
        </Dialog>
      ) : null}
      {canReinstate ? (
        <Dialog open={reinstateOpen} onOpenChange={setReinstateOpen}>
          <DialogContent className="max-w-lg">
            <DialogHeader>
              <DialogTitle>Reinstate {asset.assetNumber}</DialogTitle>
              <DialogDescription>Found it, or marked it by mistake? Put it back in stock.</DialogDescription>
            </DialogHeader>
            <AssetReinstateForm
              assetId={asset.id}
              currentStatus={asset.status}
              pairedChildCount={asset.childAssets.filter((child) => child.status === asset.status).length}
              onCancel={() => setReinstateOpen(false)}
            />
          </DialogContent>
        </Dialog>
      ) : null}
      {canDelete && !isSelfService ? (
        <AssetDeleteDialog
          open={deleteOpen}
          onOpenChange={setDeleteOpen}
          ids={[asset.id]}
          title={`Delete ${asset.assetNumber}?`}
          onDeleted={() => router.push("/assets")}
        />
      ) : null}
      {canManage && !isSelfService ? (
        <MoveRegisterDialog open={moveOpen} onOpenChange={setMoveOpen} ids={[asset.id]} onMoved={() => router.refresh()} />
      ) : null}
    </PageShell>
  );
}

/** Prepared on the server (see getAssetCategoryDisplay). */
export type AssetCategoryDisplay = {
  categoryName: string;
  groupName: string | null;
  values: Array<{ key: string; label: string; display: string }>;
};

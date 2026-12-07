"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeftRight,
  Barcode,
  Check,
  Copy,
  Cpu,
  Laptop,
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
import {
  CalmCard,
  DetailItem,
  DetailList,
  QuickFact,
  QuickFactPerson,
  QuickFacts,
  QuickFactsGroup,
} from "@/src/components/record/detail";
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
import { AssetDisposeForm } from "@/src/modules/assets/components/asset-dispose-form";
import { AssetDocumentsPanel } from "@/src/modules/assets/components/asset-documents-panel";
import { AssetKitPanel } from "@/src/modules/assets/components/asset-kit-panel";
import { AssetMovementHistory } from "@/src/modules/assets/components/asset-movement-history";
import { EssAssetActionsPanel } from "@/src/modules/assets/components/ess-asset-actions-panel";
import {
  AssetWorkspaceModeToggle,
  useAssetWorkspaceMode,
} from "@/src/modules/assets/components/asset-workspace-mode-toggle";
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

const OBSERVATION_LABELS: Record<string, string> = {
  PENDING: "Not yet counted",
  OK: "Seen, as recorded",
  MISSING: "Not found",
  DAMAGED: "Seen, damaged",
  UNEXPECTED: "Found, not expected",
};

const ATTENTION_TONE_CLASS: Record<AttentionTone, string> = {
  danger: "border-destructive/40 bg-destructive/5 text-destructive",
  warning: "border-warning/40 bg-warning/10 text-warning-ink",
  info: "border-border bg-muted/40 text-foreground",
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

/** Icon-only copy button for quick facts (the label is for screen readers). */
function CopyValueButton({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);

  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      className="h-6 w-6 shrink-0 p-0"
      aria-label={copied ? "Copied" : `${label} ${value}`}
      title={copied ? "Copied" : label}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setCopied(true);
          window.setTimeout(() => setCopied(false), 1500);
        } catch {
          // Clipboard may be blocked; ignore.
        }
      }}
    >
      {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
    </Button>
  );
}

function CopyableValue({ value, label }: { value: string; label: string }) {
  return (
    <span className="inline-flex items-center justify-end gap-0.5">
      {value}
      <CopyValueButton value={value} label={label} />
    </span>
  );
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
  /** This asset's audit trail, newest first (staff view only). */
  history?: AssetHistoryEntry[];
}) {
  const { mode } = useAssetWorkspaceMode();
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
  const [nowMs] = useState(() => Date.now());

  const productName =
    [asset.manufacturer, asset.modelName].filter(Boolean).join(" ") ||
    labelAssetEnum(asset.assetType);
  const categoryName = categoryDisplay?.categoryName ?? labelAssetEnum(asset.category);

  const isAssigned =
    Boolean(asset.assignedEmployeeId) ||
    Boolean(asset.locationId) ||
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
  const workspace = mode === "advanced" && !isSelfService;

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

  const overflowItems = [
    ...(canActOnCustody && isAssigned
      ? [{ key: "return", label: "Return", onSelect: () => setReturnOpen(true) }]
      : []),
    ...(!isSelfService
      ? [{ key: "label", label: "Print label", href: `/assets/${asset.id}/label/print` }]
      : []),
    ...(canManage ? [{ key: "edit", label: "Edit asset", href: `/assets/${asset.id}/edit` }] : []),
    ...(canDispose
      ? [
          {
            key: "dispose",
            label: "Dispose / lost / stolen",
            onSelect: () => setDisposeOpen(true),
            destructive: true,
            separatorBefore: true,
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

  const sectionCount = (id: AssetDetailSection): number =>
    id === "custody"
      ? asset.assignments.length
      : id === "documents"
        ? documentCount
        : id === "verification"
          ? verification.length
          : 0;

  // Header (phase D): name, "number · category", operational status, actions.
  const band = (
    <RecordBand
      title={asset.computerName || productName}
      subtitle={[asset.assetNumber, categoryName].join(" · ")}
      icon={<Laptop />}
      chips={
        <>
          <RecordBandChip label={OPERATIONAL_LABELS[operational]} tone={statusTone} />
          {loanOverdue ? <RecordBandChip label="Loan overdue" tone="danger" /> : null}
          {heldByBoard ? <RecordBandChip label="Held by Board member" /> : null}
        </>
      }
      actions={
        <>
          {isSelfService ? null : <AssetWorkspaceModeToggle />}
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

  // Quick facts (phase D): serial, condition, usage, location, department,
  // custodian and last verified, each once.
  const rail = (
    <QuickFacts>
      <QuickFactsGroup title="Quick facts">
        <QuickFact label="Asset #" value={<CopyableValue value={asset.assetNumber} label="Copy asset number" />} />
        {asset.assetTag ? (
          <QuickFact label="Tag" value={<CopyableValue value={asset.assetTag} label="Copy asset tag" />} />
        ) : null}
        <QuickFact
          label="Serial"
          value={asset.serialNumber ? <CopyableValue value={asset.serialNumber} label="Copy serial" /> : "Not recorded"}
        />
        <QuickFact label="Condition" value={labelAssetEnum(asset.condition)} />
        {asset.classification?.usage ? <QuickFact label="Usage" value={asset.classification.usage} /> : null}
        {asset.location ? (
          <QuickFact label="Location" value={`${asset.location.name} (${asset.location.code})`} />
        ) : null}
        {responsibleDepartment && !isSelfService ? (
          <QuickFact label="Department" value={responsibleDepartment.label} />
        ) : null}
        {verificationState ? (
          <QuickFact
            label="Last verified"
            value={
              verificationState.lastVerifiedAt
                ? formatDisplayDate(verificationState.lastVerifiedAt.toISOString().slice(0, 10))
                : "Never"
            }
          />
        ) : null}
      </QuickFactsGroup>
      <QuickFactsGroup title="Custodian">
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
          <p className="nx-qf-note">{assigneeLabel ?? "Unassigned"}</p>
        )}
        {custodyNote ? <p className="nx-qf-note">{custodyNote}</p> : null}
        {heldByBoard ? (
          <p className="nx-qf-note">
            Board member: no app login, so no receipt acknowledgement. The Asset Officer follows up returns.
          </p>
        ) : null}
        {loanDue ? (
          <QuickFact
            label="Loan due"
            value={
              <span className={loanOverdue ? "text-destructive" : undefined}>
                {formatDisplayDate(loanDue.slice(0, 10))}
                {loanOverdue ? " · overdue" : ""}
              </span>
            }
          />
        ) : null}
      </QuickFactsGroup>
    </QuickFacts>
  );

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
      <RecordShell band={band} rail={rail}>
        {workspace ? (
          <p className="text-xs text-muted-foreground">
            {documentCount} document{documentCount === 1 ? "" : "s"}
            {" · "}
            {kitCount} in kit
            {" · "}
            {asset.assignments.length} custody record{asset.assignments.length === 1 ? "" : "s"}
            {verificationState ? ` · ${VERIFICATION_LABELS[verificationState.status].toLowerCase()}` : ""}
          </p>
        ) : null}

        {/* Overview */}
        <div
          className={cn(panelClass("overview"), workspace && "xl:grid xl:grid-cols-2 xl:items-start xl:gap-4 xl:space-y-0")}
          data-testid="asset-section-overview"
        >
          <div className="min-w-0 space-y-3.5">
            {attention.length > 0 ? (
              <div data-testid="asset-attention">
                <CalmCard
                  icon={AlertTriangle}
                  title="Attention required"
                  action={canManage && recordGaps.length > 0 ? { label: "Update record", href: `/assets/${asset.id}/edit` } : undefined}
                >
                  <ul className="grid gap-2 text-sm">
                    {attention.map((item) => (
                      <li key={item.key} className={cn("flex items-center justify-between gap-3 rounded-md border px-3 py-2", ATTENTION_TONE_CLASS[item.tone])}>
                        <span>{item.label}</span>
                        {item.section ? (
                          <button
                            type="button"
                            className="text-xs font-medium underline-offset-2 hover:underline"
                            onClick={() => showSection(item.section!)}
                          >
                            {ASSET_DETAIL_SECTION_LABELS[item.section]}
                          </button>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                </CalmCard>
              </div>
            ) : null}

            {isPairedChild && asset.parentAsset ? (
              <p className="text-sm text-muted-foreground">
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

            {isSelfService ? (
              <EssAssetActionsPanel
                assetId={asset.id}
                receiptAcknowledgedAt={receiptAcknowledgedAt}
                canAcknowledge={essCanAcknowledge}
                canReportDamage={essCanReportDamage}
                currentCondition={asset.condition}
              />
            ) : null}

            <PropertyGroup title="Asset particulars" icon={Barcode} testId="asset-particulars">
              <DetailItem label="Manufacturer" value={asset.manufacturer} />
              <DetailItem label="Model" value={asset.modelName} />
              <DetailItem label="Type" value={labelAssetEnum(asset.assetType)} />
              <DetailItem label="Category" value={categoryName} />
              <DetailItem label="Device name" value={asset.computerName} />
              <DetailItem label="Ownership" value={asset.classification?.ownership ?? null} />
              <DetailItem label="Mobility" value={asset.classification?.mobility ?? null} />
              <DetailItem label="Warranty" value={warrantyText} />
              {categoryDisplay?.groupName && !isSelfService ? (
                <DetailItem label="Managed by" value={categoryDisplay.groupName} />
              ) : null}
              {isSelfService ? null : (
                <DetailItem
                  label="Record"
                  value={
                    asset.isHistoricalRecord || asset.informationSource
                      ? [asset.isHistoricalRecord ? "From an older register" : null, asset.informationSource]
                          .filter(Boolean)
                          .join(" · ")
                      : null
                  }
                />
              )}
            </PropertyGroup>

            {categoryDisplay && categoryDisplay.values.length > 0 ? (
              <PropertyGroup title="Technical specifications" icon={Cpu} testId="asset-specifications">
                {categoryDisplay.values.map((item) => (
                  <DetailItem key={item.key} label={item.label} value={item.display} />
                ))}
              </PropertyGroup>
            ) : null}

            {asset.description || (!isSelfService && asset.notes) ? (
              <PropertyGroup title="Notes" icon={StickyNote}>
                <DetailItem label="Description" value={asset.description} span="full" />
                {isSelfService ? null : <DetailItem label="Internal notes" value={asset.notes} span="full" />}
              </PropertyGroup>
            ) : null}

            {isSelfService ? (
              <AssetKitPanel
                assetId={asset.id}
                parentAsset={asset.parentAsset}
                childAssets={asset.childAssets}
                pairableChildren={[]}
                canManage={false}
                detailBasePath={detailBasePath}
              />
            ) : null}
          </div>
          {/* Advanced workspace: the custody timeline beside the overview on wide screens. */}
          {workspace ? <div className="hidden min-w-0 space-y-4 xl:block">{custodyPanel}</div> : null}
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
              <CalmCard title="History">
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
              </CalmCard>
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
                <DialogDescription>Record when this asset came back into stock and its condition.</DialogDescription>
              </DialogHeader>
              <AssetReturnForm assetId={asset.id} alwaysOpen hideChrome onCancel={() => setReturnOpen(false)} />
            </DialogContent>
          </Dialog>
        </>
      ) : null}

      {canDispose ? (
        <Dialog open={disposeOpen} onOpenChange={setDisposeOpen}>
          <DialogContent className="max-w-lg">
            <DialogHeader>
              <DialogTitle>Dispose / lost / stolen</DialogTitle>
              <DialogDescription>Guided confirmation with audit. Movement history is preserved.</DialogDescription>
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
    </PageShell>
  );
}

/** Prepared on the server (see getAssetCategoryDisplay). */
export type AssetCategoryDisplay = {
  categoryName: string;
  groupName: string | null;
  values: Array<{ key: string; label: string; display: string }>;
};

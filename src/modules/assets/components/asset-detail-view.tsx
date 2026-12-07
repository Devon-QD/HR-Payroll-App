"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowLeftRight,
  Barcode,
  Check,
  Copy,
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
  MissingDetails,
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
  resolveAssetDetailSection,
  type AssetDetailSection,
} from "@/src/modules/assets/lib/asset-detail-sections";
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

const SECTIONS: Array<{ id: AssetDetailSection; label: string }> = [
  { id: "profile", label: "Asset profile" },
  { id: "resources", label: "Resources" },
  { id: "lifecycle", label: "Lifecycle" },
];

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

function PropertyGroup({
  title,
  icon,
  children,
  stackOnWide = false,
}: {
  title: string;
  icon: LucideIcon;
  children: React.ReactNode;
  /** One column when the section sits in the wide workspace. */
  stackOnWide?: boolean;
}) {
  return (
    <CalmCard icon={icon} title={title}>
      <DetailList
        columns={3}
        className={stackOnWide ? "xl:grid-cols-1" : undefined}
      >
        {children}
      </DetailList>
    </CalmCard>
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
  initialSection = "profile",
  categoryDisplay = null,
  responsibleDepartment = null,
}: {
  asset: AssetDetail;
  documents?: AssetDocumentRow[];
  canManage: boolean;
  options: AssetFormOptions | null;
  pairableChildren: AssetPairOption[];
  /** ESS own-asset view — no cost / full history of other custodians. */
  isSelfService?: boolean;
  detailBasePath?: string;
  /** From `?section=` or legacy `?tab=` (overview, specs, documents, kit, history). */
  initialSection?: AssetDetailSection;
  /** Configured category, its group and its field values (when it has one). */
  categoryDisplay?: AssetCategoryDisplay | null;
  /** Accountable department, as a full path (slice 1d). */
  responsibleDepartment?: { id: string; label: string } | null;
}) {
  const { mode } = useAssetWorkspaceMode();
  const [section, setSection] = useState<AssetDetailSection>(
    isSelfService && initialSection === "lifecycle" ? "profile" : initialSection,
  );

  useEffect(() => {
    function syncFromUrl() {
      const params = new URLSearchParams(window.location.search);
      const next = resolveAssetDetailSection(
        params.get("section") ?? params.get("tab"),
      );
      setSection(isSelfService && next === "lifecycle" ? "profile" : next);
    }
    window.addEventListener("popstate", syncFromUrl);
    return () => window.removeEventListener("popstate", syncFromUrl);
  }, [isSelfService]);

  function showSection(next: AssetDetailSection) {
    const resolved =
      isSelfService && next === "lifecycle" ? "profile" : next;
    setSection(resolved);
    const url = new URL(window.location.href);
    url.searchParams.delete("tab");
    if (resolved === "profile") {
      url.searchParams.delete("section");
    } else {
      url.searchParams.set("section", resolved);
    }
    window.history.replaceState(
      null,
      "",
      `${url.pathname}${url.search}${url.hash}`,
    );
  }
  const [assignOpen, setAssignOpen] = useState(false);
  const [returnOpen, setReturnOpen] = useState(false);
  const [disposeOpen, setDisposeOpen] = useState(false);
  const [nowMs] = useState(() => Date.now());

  const productName =
    [asset.manufacturer, asset.modelName].filter(Boolean).join(" ") ||
    labelAssetEnum(asset.assetType);

  const isAssigned =
    Boolean(asset.assignedEmployeeId) ||
    Boolean(asset.locationId) ||
    asset.status === "ASSIGNED";
  const isPairedChild = Boolean(asset.parentAssetId);

  const openAssignment = useMemo(
    () => asset.assignments.find((row) => !row.returnedAt) ?? null,
    [asset.assignments],
  );
  const daysHeld = openAssignment
    ? custodyDays(openAssignment.assignedAt.slice(0, 10), nowMs)
    : null;

  const warranty = warrantyAttention(asset.warrantyEndsOn, new Date(nowMs));
  const warrantyLabel = warrantyRegisterLabel(
    asset.warrantyEndsOn,
    new Date(nowMs),
  );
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
      ? "Not recorded"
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
  const canActOnCustody =
    canManage && options && !isPairedChild && !isDisposed;
  const canDispose = canManage && !isPairedChild && !isDisposed;
  const primaryActionLabel = isAssigned ? "Transfer" : "Assign";
  const loanDue = openAssignment?.expectedReturnAt ?? null;
  const loanOverdue = isOpenLoanOverdue(loanDue, new Date(nowMs));
  const visibleSections = isSelfService
    ? SECTIONS.filter((item) => item.id !== "lifecycle")
    : SECTIONS;
  const kitCount = asset.childAssets.length + (asset.parentAsset ? 1 : 0);
  const documentCount = isSelfService ? 0 : documents.length;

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
      ? [
          {
            key: "return",
            label: "Return",
            onSelect: () => setReturnOpen(true),
          },
        ]
      : []),
    ...(!isSelfService
      ? [
          {
            key: "label",
            label: "Print label",
            href: `/assets/${asset.id}/label/print`,
          },
        ]
      : []),
    ...(canManage
      ? [
          {
            key: "edit",
            label: "Edit asset",
            href: `/assets/${asset.id}/edit`,
          },
        ]
      : []),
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

  const band = (
    <RecordBand
      title={productName}
      subtitle={[
        labelAssetEnum(asset.assetType),
        categoryDisplay?.categoryName ?? labelAssetEnum(asset.category),
      ].join(" · ")}
      icon={<Laptop />}
      chips={
        <>
          <RecordBandChip label={labelAssetEnum(asset.status)} tone={statusTone} />
          <RecordBandChip label={labelAssetEnum(asset.condition)} />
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
        <nav
          aria-label="Asset sections"
          className={cn("nx-record-tabs", workspace && "xl:hidden")}
        >
          {visibleSections.map((item) => {
            const active = section === item.id;
            const count =
              item.id === "resources"
                ? documentCount + kitCount
                : item.id === "lifecycle"
                  ? asset.assignments.length
                  : 0;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => showSection(item.id)}
                aria-current={active ? "page" : undefined}
                className="nx-record-tab"
              >
                {count > 0 ? `${item.label} (${count})` : item.label}
              </button>
            );
          })}
        </nav>
      }
    />
  );

  // Quick facts: identifiers, custody, warranty, purchase and place, each
  // once. The body keeps only what is not here.
  const custodyNote = openAssignment
    ? [
        `Since ${formatDisplayDate(openAssignment.assignedAt.slice(0, 10))}`,
        daysHeld != null ? `${daysHeld} day${daysHeld === 1 ? "" : "s"}` : null,
      ]
        .filter(Boolean)
        .join(" · ")
    : null;
  const rail = (
    <QuickFacts>
      <QuickFactsGroup title="Quick facts">
        <QuickFact
          label="Asset #"
          value={
            <span className="inline-flex items-center justify-end gap-0.5">
              {asset.assetNumber}
              <CopyValueButton value={asset.assetNumber} label="Copy asset number" />
            </span>
          }
        />
        {asset.assetTag ? (
          <QuickFact
            label="Tag"
            value={
              <span className="inline-flex items-center justify-end gap-0.5">
                {asset.assetTag}
                <CopyValueButton value={asset.assetTag} label="Copy asset tag" />
              </span>
            }
          />
        ) : null}
        {asset.serialNumber ? (
          <QuickFact
            label="Serial"
            value={
              <span className="inline-flex items-center justify-end gap-0.5">
                {asset.serialNumber}
                <CopyValueButton value={asset.serialNumber} label="Copy serial" />
              </span>
            }
          />
        ) : null}
        <QuickFact label="Warranty" value={warrantyText} />
        {responsibleDepartment && !isSelfService ? (
          <QuickFact label="Department" value={responsibleDepartment.label} />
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
            Board member: no app login, so no receipt acknowledgement. The Asset Officer
            follows up returns.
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
      {(!isSelfService && (asset.purchaseCost || asset.purchaseDate || asset.purchaseDatePrecision || asset.purchaseCostCertainty)) ||
      (asset.location && asset.assignedEmployee) ? (
        <QuickFactsGroup title="Purchase & place">
          {!isSelfService && (asset.purchaseDate || asset.purchaseDatePrecision) ? (
            <QuickFact label="Purchased" value={formatHistoricalDate(asset.purchaseDate, asset.purchaseDatePrecision)} />
          ) : null}
          {!isSelfService && (asset.purchaseCost || asset.purchaseCostCertainty) ? (
            <QuickFact
              label="Cost"
              value={
                asset.purchaseCost && asset.purchaseCostCertainty !== "CONFIRMED_ZERO" ? (
                  <>
                    {asset.purchaseCostCertainty === "ESTIMATED" ? "About " : null}
                    <MoneyAmount value={Number(asset.purchaseCost)} currency={asset.currencyCode} size="sm" />
                  </>
                ) : asset.purchaseCostCertainty && isCostCertainty(asset.purchaseCostCertainty) ? (
                  COST_CERTAINTY_LABELS[asset.purchaseCostCertainty]
                ) : null
              }
            />
          ) : null}
          {/* An office custodian already names the place. */}
          {asset.location && asset.assignedEmployee ? (
            <QuickFact
              label="Location"
              value={`${asset.location.name} (${asset.location.code})`}
            />
          ) : null}
        </QuickFactsGroup>
      ) : null}
    </QuickFacts>
  );

  return (
    <PageShell size="lg">
      <RecordShell band={band} rail={rail}>
      {mode === "advanced" && !isSelfService ? (
        <p className="text-xs text-muted-foreground">
          {documentCount} document{documentCount === 1 ? "" : "s"}
          {" · "}
          {kitCount} in kit
          {" · "}
          {asset.assignments.length} custody record
          {asset.assignments.length === 1 ? "" : "s"}
        </p>
      ) : null}

      <div
        className={cn(
          "min-w-0",
          workspace && "xl:grid xl:grid-cols-3 xl:items-start xl:gap-4",
        )}
      >
      <div
        className={cn(
          "min-w-0 space-y-3.5",
          workspace && "xl:border xl:border-border/70 xl:p-4",
          section !== "profile" && "hidden",
          section !== "profile" && workspace && "xl:block",
        )}
      >
          {recordGaps.length > 0 ? (
            <MissingDetails
              items={recordGaps.map((gap) => gap.label.toLowerCase())}
              action={
                canManage
                  ? { label: "Update record", href: `/assets/${asset.id}/edit` }
                  : null
              }
            />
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

          <PropertyGroup title="Details" icon={Barcode} stackOnWide={workspace}>
            {/* Brand and model are the band title. */}
            <DetailItem label="Device name" value={asset.computerName} />
            <DetailItem
              label="Received"
              value={
                asset.receivedDate || asset.receivedDatePrecision
                  ? formatHistoricalDate(asset.receivedDate, asset.receivedDatePrecision)
                  : null
              }
            />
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
            {isSelfService ? null : (
              <>
                <DetailItem label="Supplier" value={asset.supplierName} />
                <DetailItem label="Supplier ref" value={asset.supplierRef} />
              </>
            )}
          </PropertyGroup>

          {categoryDisplay && (categoryDisplay.values.length > 0 || categoryDisplay.groupName) ? (
            <PropertyGroup
              title={`${categoryDisplay.categoryName} details`}
              icon={Barcode}
              stackOnWide={workspace}
            >
              {categoryDisplay.groupName && !isSelfService ? (
                <DetailItem label="Managed by" value={categoryDisplay.groupName} />
              ) : null}
              {categoryDisplay.values.map((item) => (
                <DetailItem key={item.key} label={item.label} value={item.display} />
              ))}
            </PropertyGroup>
          ) : null}

          {asset.description || (!isSelfService && asset.notes) ? (
            <PropertyGroup title="Notes" icon={StickyNote} stackOnWide={workspace}>
              <DetailItem label="Description" value={asset.description} span="full" />
              {isSelfService ? null : (
                <DetailItem label="Internal notes" value={asset.notes} span="full" />
              )}
            </PropertyGroup>
          ) : null}
      </div>

      <div
        className={cn(
          "min-w-0 space-y-6 sm:space-y-8",
          workspace && "xl:border xl:border-border/70 xl:p-4",
          section !== "resources" && "hidden",
          section !== "resources" && workspace && "xl:block",
        )}
      >
          {isSelfService ? null : (
            <AssetDocumentsPanel
              assetId={asset.id}
              documents={documents}
              canManage={canManage}
            />
          )}
          <AssetKitPanel
            assetId={asset.id}
            parentAsset={asset.parentAsset}
            childAssets={asset.childAssets}
            pairableChildren={pairableChildren}
            canManage={canManage && !isSelfService}
            detailBasePath={detailBasePath}
          />
      </div>

      {!isSelfService ? (
        <div
          className={cn(
            "min-w-0 space-y-6",
            workspace && "xl:border xl:border-border/70 xl:p-4",
            section !== "lifecycle" && "hidden",
            section !== "lifecycle" && workspace && "xl:block",
          )}
        >
          <AssetMovementHistory
            assetId={asset.id}
            assignments={asset.assignments}
            canManage={canManage}
            registeredAt={asset.createdAt}
          />
        </div>
      ) : null}
      </div>
      </RecordShell>

      {canActOnCustody && options ? (
        <>
          <Dialog open={assignOpen} onOpenChange={setAssignOpen}>
            <DialogContent className="max-w-lg">
              <DialogHeader>
                <DialogTitle>
                  {isAssigned ? "Transfer asset" : "Assign asset"}
                </DialogTitle>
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
                <DialogDescription>
                  Record when this asset came back into stock and its condition.
                </DialogDescription>
              </DialogHeader>
              <AssetReturnForm
                assetId={asset.id}
                alwaysOpen
                hideChrome
                onCancel={() => setReturnOpen(false)}
              />
            </DialogContent>
          </Dialog>
        </>
      ) : null}

      {canDispose ? (
        <Dialog open={disposeOpen} onOpenChange={setDisposeOpen}>
          <DialogContent className="max-w-lg">
            <DialogHeader>
              <DialogTitle>Dispose / lost / stolen</DialogTitle>
              <DialogDescription>
                Guided confirmation with audit. Movement history is preserved.
              </DialogDescription>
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

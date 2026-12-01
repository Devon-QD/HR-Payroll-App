"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowLeftRight,
  Barcode,
  CalendarDays,
  Check,
  Copy,
  Hash,
  Laptop,
  MapPin,
  Receipt,
  ShieldCheck,
  StickyNote,
  Tag,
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
  RailGroup,
  RailLine,
  RailPerson,
  RailStat,
  RecordShell,
  RecordSummaryRail,
  SectionCard,
} from "@/src/components/record/record-shell";
import { personInitialsFromDisplayName } from "@/src/lib/person-initials";
import { PageShell } from "@/src/components/layout/page-shell";
import { HubPanel } from "@/src/components/layout/hub-ui";
import { OverflowMenu } from "@/src/components/overflow-menu";
import { SectionHeading } from "@/src/components/ui/section-heading";
import { assetStatusBadgeVariant } from "@/src/config/ui-colors";
import { UI_TYPOGRAPHY } from "@/src/config/ui-typography";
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
import { isAssetDisposalStatus } from "@/src/modules/assets/lib/asset-loan";
import { employeeDisplayName } from "@/src/modules/assets/lib/employee-label";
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

function CopyValueButton({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);

  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      className="h-7 gap-1.5 px-2 text-xs"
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
      {copied ? "Copied" : label}
    </Button>
  );
}

function Property({
  label,
  value,
  href,
  className,
  action,
}: {
  label: string;
  value: React.ReactNode;
  href?: string;
  className?: string;
  action?: React.ReactNode;
}) {
  const empty =
    value == null || value === "" || (typeof value === "string" && !value.trim());
  const display = empty ? null : value;

  return (
    <div className={cn("nx-field", className)}>
      <dt className="nx-field-label">{label}</dt>
      <dd
        className="nx-field-value flex flex-wrap items-center justify-between gap-2"
        data-empty={display ? undefined : "true"}
      >
        {href && typeof display === "string" ? (
          <Link
            href={href}
            className="font-medium underline-offset-2 hover:underline"
          >
            {display}
          </Link>
        ) : (
          <span className={display ? "font-medium" : "text-muted-foreground"}>
            {display ?? "—"}
          </span>
        )}
        {action}
      </dd>
    </div>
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
    <SectionCard icon={icon} title={title}>
      <dl
        className={cn(
          "grid gap-x-4 gap-y-3.5 sm:grid-cols-2",
          stackOnWide ? "xl:grid-cols-1" : "2xl:grid-cols-4",
        )}
      >
        {children}
      </dl>
    </SectionCard>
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

  const band = (
    <RecordBand
      title={productName}
      eyebrow={asset.assetNumber}
      subtitle={[
        labelAssetEnum(asset.assetType),
        labelAssetEnum(asset.category),
        assigneeLabel ? `with ${assigneeLabel}` : "Unassigned",
      ].join(" · ")}
      icon={<Laptop />}
      chips={
        <>
          <RecordBandChip label={labelAssetEnum(asset.status)} tone={statusTone} />
          <RecordBandChip label={labelAssetEnum(asset.condition)} />
          {loanOverdue ? <RecordBandChip label="Loan overdue" tone="danger" /> : null}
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

  const rail = (
    <RecordSummaryRail>
      <RailGroup title="Custodian">
        {asset.assignedEmployee ? (
          <RailPerson
            name={assigneeLabel ?? ""}
            subtitle={`#${asset.assignedEmployee.employeeNumber}`}
            initials={personInitialsFromDisplayName(assigneeLabel)}
            href={
              isSelfService
                ? null
                : `/people/employees/${asset.assignedEmployee.id}/assets`
            }
          />
        ) : (
          <RailLine icon={MapPin}>{assigneeLabel ?? "Unassigned"}</RailLine>
        )}
        {openAssignment ? (
          <RailLine
            icon={CalendarDays}
            note={
              loanDue
                ? `Due ${formatDisplayDate(loanDue.slice(0, 10))}${loanOverdue ? " (overdue)" : ""}`
                : daysHeld != null
                  ? `${daysHeld} day${daysHeld === 1 ? "" : "s"}`
                  : undefined
            }
          >
            Since {formatDisplayDate(openAssignment.assignedAt.slice(0, 10))}
          </RailLine>
        ) : null}
      </RailGroup>
      <RailGroup title="Identification">
        <RailLine icon={Hash} note="Asset number">
          <span className="inline-flex flex-wrap items-center gap-1">
            {asset.assetNumber}
            <CopyValueButton value={asset.assetNumber} label="Copy" />
          </span>
        </RailLine>
        {asset.assetTag ? (
          <RailLine icon={Tag} note="Asset tag">
            {asset.assetTag}
          </RailLine>
        ) : null}
        {asset.serialNumber ? (
          <RailLine icon={Barcode} note="Serial">
            {asset.serialNumber}
          </RailLine>
        ) : null}
      </RailGroup>
      <RailGroup title="Warranty">
        <RailLine icon={ShieldCheck}>{warrantyText}</RailLine>
      </RailGroup>
      {!isSelfService && (asset.purchaseCost || asset.purchaseDate) ? (
        <RailGroup title="Purchase">
          {asset.purchaseDate ? (
            <RailStat label="Date" value={formatDisplayDate(asset.purchaseDate)} />
          ) : null}
          {asset.purchaseCost ? (
            <RailStat
              label="Cost"
              value={
                <MoneyAmount
                  value={Number(asset.purchaseCost)}
                  currency={asset.currencyCode}
                  size="sm"
                />
              }
            />
          ) : null}
        </RailGroup>
      ) : null}
      {asset.location ? (
        <RailGroup title="Location">
          <RailLine icon={MapPin}>{asset.location.name}</RailLine>
        </RailGroup>
      ) : null}
    </RecordSummaryRail>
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
          "min-w-0 space-y-5",
          workspace && "xl:border xl:border-border/70 xl:p-4",
          section !== "profile" && "hidden",
          section !== "profile" && workspace && "xl:block",
        )}
      >
          {openAssignment ? (
            <SectionCard icon={ArrowLeftRight} title="Custody">
              <p className="text-sm text-muted-foreground">
                Since {formatDisplayDate(openAssignment.assignedAt.slice(0, 10))}
                {daysHeld != null
                  ? ` · ${daysHeld} day${daysHeld === 1 ? "" : "s"}`
                  : ""}
                {loanDue
                  ? ` · due ${formatDisplayDate(loanDue.slice(0, 10))}${loanOverdue ? " (overdue)" : ""}`
                  : ""}
              </p>
            </SectionCard>
          ) : (
            <p className="text-sm text-muted-foreground">
              Not currently assigned to a person or office.
            </p>
          )}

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

          <PropertyGroup title="Identification" icon={Barcode} stackOnWide={workspace}>
            <Property
              label="Asset tag"
              value={asset.assetTag}
              action={
                asset.assetTag ? (
                  <CopyValueButton value={asset.assetTag} label="Copy" />
                ) : null
              }
            />
            <Property
              label="Serial / service tag"
              value={asset.serialNumber}
              action={
                asset.serialNumber ? (
                  <CopyValueButton value={asset.serialNumber} label="Copy" />
                ) : null
              }
            />
            <Property label="Device name" value={asset.computerName} />
            <Property label="Brand" value={asset.manufacturer} />
            <Property label="Model" value={asset.modelName} />
            <Property label="Type" value={labelAssetEnum(asset.assetType)} />
            <Property label="Category" value={labelAssetEnum(asset.category)} />
          </PropertyGroup>

          <PropertyGroup title="Procurement" icon={Receipt} stackOnWide={workspace}>
            <Property
              label="Purchase date"
              value={
                asset.purchaseDate ? formatDisplayDate(asset.purchaseDate) : null
              }
            />
            <Property
              label="Received date"
              value={
                asset.receivedDate ? formatDisplayDate(asset.receivedDate) : null
              }
            />
            <Property label="Warranty" value={warrantyText} />
            {loanDue ? (
              <Property
                label="Loan due"
                value={`${formatDisplayDate(loanDue.slice(0, 10))}${loanOverdue ? " · overdue" : ""}`}
              />
            ) : null}
            {isSelfService ? null : (
              <>
                <Property label="Supplier" value={asset.supplierName} />
                <Property label="Supplier ref" value={asset.supplierRef} />
                <Property
                  label="Purchase cost"
                  value={
                    asset.purchaseCost ? (
                      <MoneyAmount
                        value={Number(asset.purchaseCost)}
                        currency={asset.currencyCode}
                        size="sm"
                      />
                    ) : null
                  }
                />
              </>
            )}
            <Property
              label="Location"
              value={
                asset.location
                  ? `${asset.location.name} (${asset.location.code})`
                  : null
              }
            />
          </PropertyGroup>

          {asset.description || (!isSelfService && asset.notes) ? (
            <PropertyGroup title="Notes" icon={StickyNote} stackOnWide={workspace}>
              <Property
                label="Description"
                value={asset.description}
                className="sm:col-span-2"
              />
              {isSelfService ? null : (
                <Property
                  label="Internal notes"
                  value={asset.notes}
                  className="sm:col-span-2"
                />
              )}
            </PropertyGroup>
          ) : null}

          {recordGaps.length > 0 ? (
            <HubPanel>
              <SectionHeading>Not recorded</SectionHeading>
              <p className="mt-2 text-sm font-medium">
                {recordGaps.length} detail{recordGaps.length === 1 ? "" : "s"} not
                recorded
              </p>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-muted-foreground">
                {recordGaps.map((gap) => (
                  <li key={gap.key}>{gap.label}</li>
                ))}
              </ul>
              {canManage ? (
                <Link
                  href={`/assets/${asset.id}/edit`}
                  className="mt-3 inline-flex text-sm font-medium underline-offset-2 hover:underline"
                >
                  Update record
                </Link>
              ) : null}
            </HubPanel>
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
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-1">
            <HubPanel>
              <p className={UI_TYPOGRAPHY.metaLabel}>Current custody</p>
              <p className="mt-1 text-sm font-medium">
                {assigneeLabel
                  ? asset.assignedEmployee
                    ? `${assigneeLabel} (#${asset.assignedEmployee.employeeNumber})`
                    : assigneeLabel
                  : "Unassigned"}
              </p>
              {openAssignment ? (
                <p className="mt-1 text-xs text-muted-foreground">
                  Since {formatDisplayDate(openAssignment.assignedAt.slice(0, 10))}
                  {loanOverdue ? " · loan overdue" : ""}
                </p>
              ) : (
                <p className="mt-1 text-xs text-muted-foreground">
                  No open assignment.
                </p>
              )}
            </HubPanel>
            {daysHeld != null ? (
              <HubPanel>
                <p className={UI_TYPOGRAPHY.metaLabel}>Assignment duration</p>
                <p className="mt-1 text-sm font-medium tabular-nums">
                  {daysHeld} day{daysHeld === 1 ? "" : "s"}
                </p>
              </HubPanel>
            ) : null}
          </div>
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

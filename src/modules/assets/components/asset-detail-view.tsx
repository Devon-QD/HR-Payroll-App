"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowLeftRight,
  Check,
  Copy,
  FileText,
  Laptop,
  Monitor,
  Package,
  Phone,
  Printer,
  Tablet,
  UserRound,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { PageActionsEnd } from "@/src/components/layout/page-actions";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { OverflowMenu } from "@/src/components/overflow-menu";
import { SectionHeading } from "@/src/components/ui/section-heading";
import { assetStatusBadgeVariant } from "@/src/config/ui-colors";
import { UI_MOTION, UI_TYPOGRAPHY } from "@/src/config/ui-typography";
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
import type { AssetDocumentRow } from "@/src/modules/assets/data/get-asset-documents";
import type {
  AssetDetail,
  AssetFormOptions,
  AssetPairOption,
} from "@/src/modules/assets/data/get-assets";
import { labelAssetEnum } from "@/src/modules/assets/lib/asset-enums";
import { isAssetDisposalStatus } from "@/src/modules/assets/lib/asset-loan";
import { employeeDisplayName } from "@/src/modules/assets/lib/employee-label";
import {
  canAcknowledgeAssetReceipt,
  canReportAssetDamage,
} from "@/src/modules/assets/lib/ess-asset-actions-policy";

type DetailSection = "overview" | "specs" | "documents" | "kit" | "history";

const SECTIONS: Array<{ id: DetailSection; label: string }> = [
  { id: "overview", label: "Overview" },
  { id: "specs", label: "Specs" },
  { id: "documents", label: "Documents" },
  { id: "kit", label: "Kit" },
  { id: "history", label: "History" },
];

function AssetTypeIcon({
  assetType,
  className,
}: {
  assetType: string;
  className?: string;
}) {
  switch (assetType) {
    case "LAPTOP":
    case "DESKTOP":
      return <Laptop className={className} />;
    case "MONITOR":
      return <Monitor className={className} />;
    case "PHONE":
      return <Phone className={className} />;
    case "TABLET":
      return <Tablet className={className} />;
    case "PRINTER":
      return <Printer className={className} />;
    default:
      return <Package className={className} />;
  }
}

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
    <div className={cn("min-w-0", className)}>
      <dt className={UI_TYPOGRAPHY.metaLabel}>{label}</dt>
      <dd className="mt-1 flex min-w-0 flex-wrap items-center gap-2 text-sm text-foreground">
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
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="space-y-4">
      <SectionHeading>{title}</SectionHeading>
      <dl className="grid gap-x-8 gap-y-4 sm:grid-cols-2">{children}</dl>
    </section>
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
}: {
  asset: AssetDetail;
  documents?: AssetDocumentRow[];
  canManage: boolean;
  options: AssetFormOptions | null;
  pairableChildren: AssetPairOption[];
  /** ESS own-asset view — no cost / full history of other custodians. */
  isSelfService?: boolean;
  detailBasePath?: string;
}) {
  const [section, setSection] = useState<DetailSection>("overview");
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

  const warrantyEnds = asset.warrantyEndsOn
    ? new Date(`${asset.warrantyEndsOn}T00:00:00`)
    : null;
  const warrantySoon =
    warrantyEnds != null &&
    !Number.isNaN(warrantyEnds.getTime()) &&
    warrantyEnds.getTime() - nowMs < 1000 * 60 * 60 * 24 * 60 &&
    warrantyEnds.getTime() >= nowMs;
  const warrantyExpired =
    warrantyEnds != null &&
    !Number.isNaN(warrantyEnds.getTime()) &&
    warrantyEnds.getTime() < nowMs;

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
  const loanOverdue =
    loanDue != null &&
    new Date(`${loanDue}T00:00:00.000Z`).getTime() <
      new Date(`${new Date(nowMs).toISOString().slice(0, 10)}T00:00:00.000Z`).getTime();
  const visibleSections = isSelfService
    ? SECTIONS.filter(
        (item) => item.id !== "history" && item.id !== "documents",
      )
    : SECTIONS;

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

  return (
    <PageShell size="lg">
      <PageHeader
        code={asset.assetNumber}
        title={productName}
        section="Asset"
        description={[
          labelAssetEnum(asset.assetType),
          labelAssetEnum(asset.category),
        ].join(" · ")}
        status={
          <Badge variant={assetStatusBadgeVariant(asset.status)}>
            {labelAssetEnum(asset.status)}
          </Badge>
        }
        actions={
          <PageActionsEnd>
            {canActOnCustody ? (
              <Button type="button" onClick={() => setAssignOpen(true)}>
                {isAssigned ? <ArrowLeftRight /> : <UserRound />}
                {primaryActionLabel}
              </Button>
            ) : null}
            <OverflowMenu label="Asset actions" items={overflowItems} />
          </PageActionsEnd>
        }
      />

      <nav
        aria-label="Asset sections"
        className="mb-6 flex flex-wrap items-center gap-1 border-b border-border/70 pb-3"
      >
        {visibleSections.map((item) => {
          const active = section === item.id;
          const kitCount = asset.childAssets.length + (asset.parentAsset ? 1 : 0);
          const label =
            item.id === "kit" && kitCount > 0
              ? `Kit (${kitCount})`
              : item.id === "documents" && documents.length > 0
                ? `Documents (${documents.length})`
                : item.id === "history" && asset.assignments.length > 0
                  ? `History (${asset.assignments.length})`
                  : item.label;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setSection(item.id)}
              aria-current={active ? "page" : undefined}
              className={cn(
                "rounded-md px-2.5 py-1.5 text-sm font-medium",
                UI_MOTION.control,
                active ? UI_MOTION.tabActive : UI_MOTION.tabIdle,
              )}
            >
              {label}
            </button>
          );
        })}
      </nav>

      {section === "overview" ? (
        <div className="grid gap-8 lg:grid-cols-[minmax(0,1.45fr)_minmax(18rem,0.9fr)]">
          <div className="space-y-8">
            <section
              className={cn(
                "rounded-xl border border-border/70 bg-background/60 p-5",
                isAssigned ? "border-primary/25 bg-primary/[0.03]" : null,
              )}
            >
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="min-w-0 space-y-2">
                  <p className={UI_TYPOGRAPHY.metaLabel}>Custody</p>
                  {isAssigned && assigneeLabel ? (
                    <>
                      <p className={UI_TYPOGRAPHY.entityTitle}>
                        {asset.assignedEmployee ? (
                          <Link
                            href={`/people/employees/${asset.assignedEmployee.id}/assets`}
                            className="underline-offset-2 hover:underline"
                          >
                            {assigneeLabel}
                          </Link>
                        ) : (
                          assigneeLabel
                        )}
                      </p>
                      <p className="text-sm text-muted-foreground">
                        {asset.assignedEmployee
                          ? `#${asset.assignedEmployee.employeeNumber}`
                          : asset.location
                            ? asset.location.code
                            : null}
                        {openAssignment
                          ? ` · since ${formatDisplayDate(openAssignment.assignedAt.slice(0, 10))}`
                          : null}
                        {daysHeld != null
                          ? ` · ${daysHeld} day${daysHeld === 1 ? "" : "s"}`
                          : null}
                        {loanDue
                          ? ` · due ${formatDisplayDate(loanDue)}${loanOverdue ? " (overdue)" : ""}`
                          : null}
                      </p>
                    </>
                  ) : (
                    <>
                      <p className={UI_TYPOGRAPHY.entityTitle}>Available</p>
                      <p className="text-sm text-muted-foreground">
                        Not currently assigned to a person or office.
                      </p>
                    </>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant={assetStatusBadgeVariant(asset.status)}>
                    {labelAssetEnum(asset.status)}
                  </Badge>
                  <Badge variant="outline">
                    {labelAssetEnum(asset.condition)}
                  </Badge>
                </div>
              </div>

              {isPairedChild && asset.parentAsset ? (
                <p className="mt-4 text-sm text-muted-foreground">
                  Paired under{" "}
                  <Link
                    href={`/assets/${asset.parentAsset.id}`}
                    className="font-medium text-foreground underline-offset-2 hover:underline"
                  >
                    {asset.parentAsset.assetNumber}
                  </Link>
                  . Assign or return from the parent so the kit moves together.
                </p>
              ) : null}

            </section>

            {isSelfService ? (
              <EssAssetActionsPanel
                assetId={asset.id}
                receiptAcknowledgedAt={receiptAcknowledgedAt}
                canAcknowledge={essCanAcknowledge}
                canReportDamage={essCanReportDamage}
                currentCondition={asset.condition}
              />
            ) : null}

            <PropertyGroup title="At a glance">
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
              <Property
                label="Location"
                value={
                  asset.location
                    ? `${asset.location.name} (${asset.location.code})`
                    : null
                }
              />
              <Property
                label="Warranty ends"
                value={
                  asset.warrantyEndsOn
                    ? formatDisplayDate(asset.warrantyEndsOn)
                    : null
                }
              />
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
              {loanDue ? (
                <Property
                  label="Loan due"
                  value={`${formatDisplayDate(loanDue)}${loanOverdue ? " · overdue" : ""}`}
                />
              ) : null}
            </PropertyGroup>

            {(warrantySoon || warrantyExpired || !asset.serialNumber) && (
              <div className="space-y-2">
                {warrantyExpired ? (
                  <p className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
                    Warranty expired {formatDisplayDate(asset.warrantyEndsOn!)}.
                  </p>
                ) : null}
                {warrantySoon && !warrantyExpired ? (
                  <p className="rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-sm text-warning-foreground dark:text-warning">
                    Warranty ends soon (
                    {formatDisplayDate(asset.warrantyEndsOn!)}).
                  </p>
                ) : null}
                {!asset.serialNumber ? (
                  <p className="rounded-md border border-border/70 bg-muted/30 px-3 py-2 text-sm text-muted-foreground">
                    Serial / service tag is missing — add it under Edit for
                    clearer inventory matching.
                  </p>
                ) : null}
              </div>
            )}
          </div>

          <aside className="space-y-6 lg:border-l lg:border-border/60 lg:pl-6">
            <section className="space-y-3">
              <SectionHeading>Identity</SectionHeading>
              <div className="flex items-start gap-3">
                <div className="flex size-11 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <AssetTypeIcon
                    assetType={asset.assetType}
                    className="size-5"
                  />
                </div>
                <div className="min-w-0">
                  <p className="font-medium">{productName}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {labelAssetEnum(asset.assetType)} ·{" "}
                    {labelAssetEnum(asset.category)}
                  </p>
                </div>
              </div>
              <dl className="grid gap-3">
                <Property label="Brand" value={asset.manufacturer} />
                <Property label="Model" value={asset.modelName} />
                <Property
                  label="Condition"
                  value={labelAssetEnum(asset.condition)}
                />
              </dl>
            </section>

            {isSelfService ? null : (
              <section className="space-y-3">
                <SectionHeading>Documents</SectionHeading>
                <button
                  type="button"
                  onClick={() => setSection("documents")}
                  className="flex w-full items-center justify-between gap-2 rounded-lg border border-border/70 px-3 py-3 text-left text-sm transition-colors hover:bg-muted/40"
                >
                  <span className="flex items-center gap-2">
                    <FileText className="size-4 text-muted-foreground" />
                    {documents.length === 0
                      ? "No files attached"
                      : `${documents.length} file${documents.length === 1 ? "" : "s"}`}
                  </span>
                  <span className="text-xs font-medium text-primary">
                    {canManage ? "Manage" : "View"}
                  </span>
                </button>
              </section>
            )}

            {(asset.childAssets.length > 0 || asset.parentAsset) && (
              <section className="space-y-3">
                <SectionHeading>Kit</SectionHeading>
                {asset.parentAsset ? (
                  <Link
                    href={`/assets/${asset.parentAsset.id}`}
                    className="flex items-center gap-2 rounded-lg border border-border/70 px-3 py-2 text-sm underline-offset-2 hover:bg-muted/40 hover:underline"
                  >
                    <Package className="size-4 text-muted-foreground" />
                    Parent · {asset.parentAsset.assetNumber}
                  </Link>
                ) : null}
                {asset.childAssets.slice(0, 4).map((child) => (
                  <Link
                    key={child.id}
                    href={`/assets/${child.id}`}
                    className="flex items-center justify-between gap-2 rounded-lg border border-border/70 px-3 py-2 text-sm underline-offset-2 hover:bg-muted/40 hover:underline"
                  >
                    <span>{child.assetNumber}</span>
                    <span className="text-xs text-muted-foreground">
                      {labelAssetEnum(child.assetType)}
                    </span>
                  </Link>
                ))}
                {asset.childAssets.length > 4 ? (
                  <button
                    type="button"
                    className="text-xs font-medium text-primary underline-offset-2 hover:underline"
                    onClick={() => setSection("kit")}
                  >
                    View all {asset.childAssets.length} paired items
                  </button>
                ) : asset.childAssets.length > 0 || asset.parentAsset ? (
                  <button
                    type="button"
                    className="text-xs font-medium text-primary underline-offset-2 hover:underline"
                    onClick={() => setSection("kit")}
                  >
                    Manage kit
                  </button>
                ) : null}
              </section>
            )}

            {asset.assignments.length > 0 ? (
              <section className="space-y-3">
                <SectionHeading>Recent movement</SectionHeading>
                <button
                  type="button"
                  onClick={() => setSection("history")}
                  className="w-full rounded-lg border border-border/70 px-3 py-3 text-left text-sm transition-colors hover:bg-muted/40"
                >
                  <p className="font-medium">
                    {asset.assignments[0]?.employee
                      ? employeeDisplayName(asset.assignments[0].employee)
                      : asset.assignments[0]?.location
                        ? `Office · ${asset.assignments[0].location.name}`
                        : "Movement"}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {labelAssetEnum(asset.assignments[0]!.assignmentType)} ·{" "}
                    {formatDisplayDate(
                      asset.assignments[0]!.assignedAt.slice(0, 10),
                    )}
                    {asset.assignments.length > 1
                      ? ` · +${asset.assignments.length - 1} earlier`
                      : null}
                  </p>
                </button>
              </section>
            ) : null}
          </aside>
        </div>
      ) : null}

      {section === "specs" ? (
        <div className="space-y-10">
          <PropertyGroup title="Identification">
            <Property label="Asset number" value={asset.assetNumber} />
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
            <Property
              label="Type"
              value={labelAssetEnum(asset.assetType)}
            />
            <Property
              label="Category"
              value={labelAssetEnum(asset.category)}
            />
          </PropertyGroup>

          <PropertyGroup title="Procurement">
            <Property
              label="Purchase date"
              value={
                asset.purchaseDate
                  ? formatDisplayDate(asset.purchaseDate)
                  : null
              }
            />
            <Property
              label="Received date"
              value={
                asset.receivedDate
                  ? formatDisplayDate(asset.receivedDate)
                  : null
              }
            />
            <Property
              label="Warranty ends"
              value={
                asset.warrantyEndsOn
                  ? formatDisplayDate(asset.warrantyEndsOn)
                  : null
              }
            />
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
            <Property
              label="Condition"
              value={labelAssetEnum(asset.condition)}
            />
          </PropertyGroup>

          {(asset.description || (!isSelfService && asset.notes)) && (
            <PropertyGroup title="Notes">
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
          )}
        </div>
      ) : null}

      {section === "documents" ? (
        <AssetDocumentsPanel
          assetId={asset.id}
          documents={documents}
          canManage={canManage && !isSelfService}
        />
      ) : null}

      {section === "kit" ? (
        <AssetKitPanel
          assetId={asset.id}
          parentAsset={asset.parentAsset}
          childAssets={asset.childAssets}
          pairableChildren={pairableChildren}
          canManage={canManage}
          detailBasePath={detailBasePath}
        />
      ) : null}

      {section === "history" && !isSelfService ? (
        <AssetMovementHistory
          assetId={asset.id}
          assignments={asset.assignments}
          canManage={canManage}
        />
      ) : null}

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

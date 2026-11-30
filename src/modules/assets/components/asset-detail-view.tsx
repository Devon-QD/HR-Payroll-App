"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowLeftRight, Check, Copy, UserRound } from "lucide-react";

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
import { HubPanel } from "@/src/components/layout/hub-ui";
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
  stackOnWide = false,
}: {
  title: string;
  children: React.ReactNode;
  /** One column when the section sits in the wide workspace. */
  stackOnWide?: boolean;
}) {
  return (
    <section className="space-y-4">
      <SectionHeading>{title}</SectionHeading>
      <dl
        className={cn(
          "grid gap-x-8 gap-y-4 sm:grid-cols-2",
          stackOnWide && "xl:grid-cols-1",
        )}
      >
        {children}
      </dl>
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
        badge={
          <CopyValueButton value={asset.assetNumber} label="Copy number" />
        }
        status={
          <span className="flex flex-wrap items-center gap-2">
            <Badge variant={assetStatusBadgeVariant(asset.status)}>
              {labelAssetEnum(asset.status)}
            </Badge>
            <Badge variant="outline">{labelAssetEnum(asset.condition)}</Badge>
          </span>
        }
        actions={
          <PageActionsEnd>
            {isSelfService ? null : <AssetWorkspaceModeToggle />}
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

      <p className="text-sm text-muted-foreground">
        Custodian{" "}
        {asset.assignedEmployee && !isSelfService ? (
          <Link
            href={`/people/employees/${asset.assignedEmployee.id}/assets`}
            className="font-medium text-foreground underline-offset-2 hover:underline"
          >
            {assigneeLabel} (#{asset.assignedEmployee.employeeNumber})
          </Link>
        ) : (
          <span className="font-medium text-foreground">
            {assigneeLabel
              ? asset.assignedEmployee
                ? `${assigneeLabel} (#${asset.assignedEmployee.employeeNumber})`
                : assigneeLabel
              : "Unassigned"}
          </span>
        )}
      </p>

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

      <nav
        aria-label="Asset sections"
        className={cn(
          "flex flex-wrap items-center gap-1 border-b border-border/70 pb-3",
          workspace && "xl:hidden",
        )}
      >
        {visibleSections.map((item) => {
          const active = section === item.id;
          const count =
            item.id === "resources"
              ? documentCount + kitCount
              : item.id === "lifecycle"
                ? asset.assignments.length
                : 0;
          const label = count > 0 ? `${item.label} (${count})` : item.label;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => showSection(item.id)}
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

      <div
        className={cn(
          "min-w-0",
          workspace && "xl:grid xl:grid-cols-3 xl:items-start xl:gap-4",
        )}
      >
      <div
        className={cn(
          "min-w-0 space-y-8",
          workspace && "xl:border xl:border-border/70 xl:p-4",
          section !== "profile" && "hidden",
          section !== "profile" && workspace && "xl:block",
        )}
      >
          {openAssignment ? (
            <section className="space-y-2">
              <SectionHeading>Custody</SectionHeading>
              <p className="text-sm text-muted-foreground">
                Since {formatDisplayDate(openAssignment.assignedAt.slice(0, 10))}
                {daysHeld != null
                  ? ` · ${daysHeld} day${daysHeld === 1 ? "" : "s"}`
                  : ""}
                {loanDue
                  ? ` · due ${formatDisplayDate(loanDue.slice(0, 10))}${loanOverdue ? " (overdue)" : ""}`
                  : ""}
              </p>
            </section>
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

          <PropertyGroup title="Identification" stackOnWide={workspace}>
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

          <PropertyGroup title="Procurement" stackOnWide={workspace}>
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
            <PropertyGroup title="Notes" stackOnWide={workspace}>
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

import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  OverflowMenu,
  type OverflowMenuItem,
} from "@/src/components/overflow-menu";
import { formatDisplayDate } from "@/src/lib/format";
import type { ContractMonitoringRecord } from "@/src/modules/hr/data/get-employment-contracts";

type StageKey =
  | "DRAFT"
  | "PENDING"
  | "SIGNATURE"
  | "ACTIVE"
  | "EXPIRING"
  | "ENDED";

const STAGES: { key: StageKey; label: string }[] = [
  { key: "DRAFT", label: "Draft" },
  { key: "PENDING", label: "Pending approval" },
  { key: "SIGNATURE", label: "Awaiting signatures" },
  { key: "ACTIVE", label: "Active" },
  { key: "EXPIRING", label: "Expiring" },
  { key: "ENDED", label: "Ended" },
];

function isEndedContract(contract: ContractMonitoringRecord): boolean {
  return (
    contract.status === "EXPIRED" ||
    contract.status === "TERMINATED" ||
    contract.expiryCategory === "EXPIRED" ||
    (contract.daysUntilExpiry !== null && contract.daysUntilExpiry < 0)
  );
}

function isExpiringActive(contract: ContractMonitoringRecord): boolean {
  return (
    contract.status === "ACTIVE" &&
    !isEndedContract(contract) &&
    contract.daysUntilExpiry !== null &&
    contract.daysUntilExpiry <= 90
  );
}

function stageContracts(
  contracts: ContractMonitoringRecord[],
  stageKey: StageKey,
): ContractMonitoringRecord[] {
  switch (stageKey) {
    case "DRAFT":
      return contracts.filter((contract) => contract.status === "DRAFT");
    case "PENDING":
      return contracts.filter(
        (contract) => contract.status === "PENDING_APPROVAL",
      );
    case "SIGNATURE":
      return contracts.filter(
        (contract) =>
          contract.status === "AWAITING_SIGNATURE" ||
          contract.status === "APPROVED",
      );
    case "ACTIVE":
      return contracts.filter(
        (contract) =>
          contract.status === "ACTIVE" &&
          !isEndedContract(contract) &&
          !isExpiringActive(contract),
      );
    case "EXPIRING":
      return contracts.filter(isExpiringActive);
    case "ENDED":
      return contracts.filter(isEndedContract);
    default:
      return [];
  }
}

function contractHref(contract: ContractMonitoringRecord): string {
  return `/people/employees/${contract.employeeId}/contracts/${contract.id}`;
}

function renewHref(contract: ContractMonitoringRecord): string {
  return `${contractHref(contract)}/renew`;
}

function closeHref(contract: ContractMonitoringRecord): string {
  return `${contractHref(contract)}/close`;
}

function canRenewContract(contract: ContractMonitoringRecord): boolean {
  return (
    contract.isCurrent ||
    contract.status === "TERMINATED" ||
    contract.status === "EXPIRED" ||
    contract.status === "CANCELLED"
  );
}

function formatExpiryHint(daysUntilExpiry: number | null): string {
  if (daysUntilExpiry === null) {
    return "No end date";
  }
  if (daysUntilExpiry < 0) {
    const elapsed = Math.abs(daysUntilExpiry);
    return elapsed === 1
      ? "Ended 1 day ago"
      : `Ended ${elapsed} days ago`;
  }
  if (daysUntilExpiry === 0) {
    return "Ends today";
  }
  return daysUntilExpiry === 1
    ? "1 day remaining"
    : `${daysUntilExpiry} days remaining`;
}

function stagePrimaryAction(
  stageKey: StageKey,
  contract: ContractMonitoringRecord,
  canManage: boolean,
): { label: string; href: string; variant?: "default" | "outline" | "destructive" } | null {
  const detail = contractHref(contract);

  switch (stageKey) {
    case "PENDING":
      return canManage
        ? { label: "Approve", href: detail }
        : { label: "Open", href: detail, variant: "outline" };
    case "SIGNATURE":
      return canManage
        ? { label: "Sign", href: detail }
        : { label: "Open", href: detail, variant: "outline" };
    case "EXPIRING":
      if (canManage && canRenewContract(contract)) {
        return { label: "Renew", href: renewHref(contract) };
      }
      return { label: "Open", href: detail, variant: "outline" };
    case "ENDED":
      if (canManage && canRenewContract(contract)) {
        return { label: "Renew", href: renewHref(contract) };
      }
      return { label: "Open", href: detail, variant: "outline" };
    case "DRAFT":
      return { label: "Open", href: detail, variant: "outline" };
    case "ACTIVE":
      if (canManage && canRenewContract(contract)) {
        return { label: "Renew", href: renewHref(contract), variant: "outline" };
      }
      return { label: "Open", href: detail, variant: "outline" };
    default:
      return null;
  }
}

function cardOverflowItems(
  stageKey: StageKey,
  contract: ContractMonitoringRecord,
  canManage: boolean,
): OverflowMenuItem[] {
  const detail = contractHref(contract);
  const items: OverflowMenuItem[] = [
    { key: "open", label: "Open contract", href: detail },
  ];

  if (!canManage) {
    return items;
  }

  if (stageKey === "PENDING") {
    items.push({ key: "approve", label: "Approve", href: detail });
  }

  if (stageKey === "SIGNATURE") {
    items.push({ key: "sign", label: "Sign", href: detail });
  }

  if (canRenewContract(contract) && stageKey !== "DRAFT" && stageKey !== "PENDING" && stageKey !== "SIGNATURE") {
    items.push({
      key: "renew",
      label: "Renew",
      href: renewHref(contract),
    });
  }

  if (contract.isCurrent && (stageKey === "ACTIVE" || stageKey === "EXPIRING")) {
    items.push({
      key: "close",
      label: "Close contract",
      href: closeHref(contract),
      destructive: true,
      separatorBefore: true,
    });
  }

  return items;
}

function ContractsKanbanCard({
  contract,
  stageKey,
  canManage,
}: {
  contract: ContractMonitoringRecord;
  stageKey: StageKey;
  canManage: boolean;
}) {
  const primary = stagePrimaryAction(stageKey, contract, canManage);
  const overflowItems = cardOverflowItems(stageKey, contract, canManage);
  const detail = contractHref(contract);
  const showWarning =
    stageKey === "EXPIRING" ||
    stageKey === "ENDED" ||
    (contract.daysUntilExpiry !== null && contract.daysUntilExpiry <= 30);

  return (
    <li>
      <article
        className={cn(
          "rounded-xl border border-border/60 bg-background px-3 py-2",
          showWarning && stageKey === "ENDED" && "border-destructive/30",
          showWarning && stageKey === "EXPIRING" && "border-warning/40",
        )}
      >
        <div className="flex items-start justify-between gap-2">
          <Link href={detail} className="min-w-0 flex-1 hover:opacity-90">
            <p className="truncate text-sm font-medium">
              {contract.employeeName}
            </p>
            <p className="mt-0.5 truncate text-xs text-muted-foreground">
              {contract.positionTitle}
            </p>
          </Link>
          <OverflowMenu
            label={`Actions for ${contract.employeeName}`}
            items={overflowItems}
          />
        </div>

        <p className="mt-1 text-xs text-muted-foreground">
          {contract.endDate
            ? `Ends ${formatDisplayDate(contract.endDate)}`
            : "No end date"}
        </p>
        <p className="mt-0.5 text-xs text-muted-foreground">
          {formatExpiryHint(contract.daysUntilExpiry)}
        </p>

        {stageKey === "EXPIRING" || stageKey === "ENDED" ? (
          <div className="mt-2">
            <Badge
              variant={stageKey === "ENDED" ? "destructive" : "warning"}
            >
              {stageKey === "ENDED"
                ? contract.status === "TERMINATED"
                  ? "Terminated"
                  : "Expired"
                : formatExpiryHint(contract.daysUntilExpiry)}
            </Badge>
          </div>
        ) : null}

        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {primary ? (
            <Button
              nativeButton={false}
              size="xs"
              variant={primary.variant ?? "default"}
              render={<Link href={primary.href} />}
            >
              {primary.label}
            </Button>
          ) : null}
          {canManage &&
          contract.isCurrent &&
          (stageKey === "ACTIVE" || stageKey === "EXPIRING") ? (
            <Button
              nativeButton={false}
              size="xs"
              variant="outline"
              render={<Link href={closeHref(contract)} />}
            >
              Close
            </Button>
          ) : null}
        </div>
      </article>
    </li>
  );
}

export function ContractsKanbanBoard({
  contracts,
  canManage = false,
}: {
  contracts: ContractMonitoringRecord[];
  canManage?: boolean;
}) {
  return (
    <div className="-mx-1 overflow-x-auto pb-2">
      <div className="grid min-w-[72rem] grid-cols-6 gap-3 px-1 lg:min-w-0">
        {STAGES.map((stage) => {
          const cards = stageContracts(contracts, stage.key);
          return (
            <section
              key={stage.key}
              className="min-w-0 rounded-xl border border-border/70 bg-muted/10"
              aria-labelledby={`contracts-board-${stage.key}`}
            >
              <header className="flex items-center justify-between gap-2 border-b border-border/70 px-3 py-2">
                <h2
                  id={`contracts-board-${stage.key}`}
                  className="text-xs font-semibold tracking-wide uppercase"
                >
                  {stage.label}
                </h2>
                <Badge variant="secondary">{cards.length}</Badge>
              </header>
              <ul className="max-h-[70vh] space-y-2 overflow-y-auto p-2">
                {cards.length === 0 ? (
                  <li className="px-1 py-4 text-xs text-muted-foreground">
                    None
                  </li>
                ) : (
                  cards.map((contract) => (
                    <ContractsKanbanCard
                      key={contract.id}
                      contract={contract}
                      stageKey={stage.key}
                      canManage={canManage}
                    />
                  ))
                )}
              </ul>
            </section>
          );
        })}
      </div>
    </div>
  );
}

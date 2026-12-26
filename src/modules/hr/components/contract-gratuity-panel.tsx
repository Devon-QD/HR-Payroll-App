"use client";

import { useEffect, type ReactNode } from "react";
import Link from "next/link";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { MoneyAmount } from "@/src/components/money-amount";
import { formatDisplayDate } from "@/src/lib/format";
import {
  approveGratuitySettlement,
  recalculateGratuitySettlement,
  type GratuitySettlementFormState,
} from "@/src/modules/payroll/actions/manage-gratuity-settlement";
import { EarlyExitGratuityForm } from "@/src/modules/payroll/components/early-exit-gratuity-form";
import { GratuityApprovals } from "@/src/modules/payroll/components/gratuity-approvals";
import { UndoGratuityApproval } from "@/src/modules/payroll/components/undo-gratuity-approval";
import { canUndoGratuityApproval } from "@/src/modules/payroll/lib/gratuity-undo";
import { EARLY_EXIT_LABELS } from "@/src/modules/payroll/lib/gratuity-early-exit";
import type { GratuitySettlementDetail } from "@/src/modules/payroll/data/get-gratuity-settlements";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";

const idle: GratuitySettlementFormState = {
  status: "idle",
  message: "",
};

function statusBadgeVariant(
  status: string,
): "default" | "secondary" | "success" | "warning" | "destructive" | "outline" {
  switch (status) {
    case "PAID":
      return "success";
    case "APPROVED":
    case "SCHEDULED":
      return "default";
    case "CALCULATED":
      return "secondary";
    case "ESTIMATED":
    case "PENDING_ESTIMATE":
      return "warning";
    case "INELIGIBLE":
    case "VOID":
      return "destructive";
    default:
      return "outline";
  }
}

function ActionForm({
  action,
  children,
  hidden,
}: {
  action: (
    prev: GratuitySettlementFormState,
    formData: FormData,
  ) => Promise<GratuitySettlementFormState>;
  children: React.ReactNode;
  hidden: Record<string, string>;
}) {
  const [state, formAction, pending] = useKeepValuesFormAction(action, idle, { resetOnSuccess: true });

  useEffect(() => {
    if (state.status === "error") {
      toast.error(state.message);
    } else if (state.status === "success") {
      toast.success(state.message);
    }
  }, [state]);

  return (
    <form onSubmit={formAction} className="inline-flex">
      {Object.entries(hidden).map(([key, value]) => (
        <input key={key} type="hidden" name={key} value={value} />
      ))}
      <fieldset disabled={pending} className="contents">
        {children}
      </fieldset>
    </form>
  );
}

function Detail({
  labelText,
  value,
}: {
  labelText: string;
  value: ReactNode;
}) {
  return (
    <div>
      <p className="text-xs text-muted-foreground">{labelText}</p>
      <div className="mt-1.5 text-sm font-medium">{value}</div>
    </div>
  );
}

export function ContractGratuityPanel({
  settlement,
  canManage,
  employeeId,
  contractId,
  fallback,
}: {
  settlement: GratuitySettlementDetail | null;
  canManage: boolean;
  employeeId: string;
  contractId: string;
  fallback?: {
    eligible: boolean;
    rate: string | null;
    taxRate: string | null;
    contractMonths: number | string | null;
    estimatedGrossEarnings: string | null;
    estimatedGrossGratuity: string | null;
    estimatedTax: string | null;
    estimatedNetGratuity: string | null;
    currency: string;
  };
}) {
  if (!settlement && !fallback?.eligible) {
    return (
      <p className="text-sm text-muted-foreground">
        This contract is not marked gratuity-eligible.
      </p>
    );
  }

  if (!settlement && fallback) {
    return (
      <div className="grid gap-6 md:grid-cols-3">
        <Detail labelText="Eligible" value="Yes" />
        <Detail
          labelText="Gratuity rate"
          value={fallback.rate ? `${fallback.rate}%` : "Not applicable"}
        />
        <Detail
          labelText="Tax rate"
          value="Org policy (Settings → Gratuity policy)"
        />
        <Detail
          labelText="Contract months"
          value={
            fallback.contractMonths != null
              ? String(fallback.contractMonths)
              : "Needs end date"
          }
        />
        <Detail
          labelText="Eligible earnings (base × months)"
          value={
            fallback.estimatedGrossEarnings ? (
              <MoneyAmount
                value={fallback.estimatedGrossEarnings}
                currency={fallback.currency}
                size="card"
              />
            ) : (
              "Not applicable"
            )
          }
        />
        <Detail
          labelText="Estimated gross gratuity"
          value={
            fallback.estimatedGrossGratuity ? (
              <MoneyAmount
                value={fallback.estimatedGrossGratuity}
                currency={fallback.currency}
                size="card"
              />
            ) : (
              "Not applicable"
            )
          }
        />
        <Detail
          labelText="Government tax"
          value={
            fallback.estimatedTax ? (
              <MoneyAmount
                value={fallback.estimatedTax}
                currency={fallback.currency}
                size="card"
              />
            ) : (
              "Not applicable"
            )
          }
        />
        <Detail
          labelText="Employee receives (after tax)"
          value={
            fallback.estimatedNetGratuity ? (
              <MoneyAmount
                value={fallback.estimatedNetGratuity}
                currency={fallback.currency}
                size="card"
              />
            ) : (
              "Not applicable"
            )
          }
        />
        {canManage ? (
          <div className="md:col-span-3">
            <ActionForm
              action={recalculateGratuitySettlement}
              hidden={{ contractId }}
            >
              <Button type="submit" size="sm" variant="outline">
                Create settlement
              </Button>
            </ActionForm>
          </div>
        ) : null}
      </div>
    );
  }

  if (!settlement) {
    return null;
  }

  const { earlyExit } = settlement;
  const isPaid = settlement.status === "PAID";
  const amountLabel = isPaid ? "Paid" : "Estimated";
  const canApprove =
    canManage &&
    settlement.settlementId != null &&
    (!earlyExit || earlyExit.choice === "TIME_WORKED") &&
    (settlement.status === "CALCULATED" || settlement.status === "ESTIMATED");
  const canUndo =
    canManage && settlement.settlementId != null && canUndoGratuityApproval(settlement.status);
  const canRecalculate =
    canManage &&
    settlement.status !== "PAID" &&
    settlement.status !== "SCHEDULED" &&
    settlement.status !== "APPROVED";

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        {earlyExit?.choice === "NONE" ? (
          <Badge variant="secondary">NO GRATUITY</Badge>
        ) : (
          <Badge variant={statusBadgeVariant(settlement.status)}>
            {settlement.status.replaceAll("_", " ")}
          </Badge>
        )}
        {settlement.isSynthesized && !earlyExit ? (
          <span className="text-xs text-muted-foreground">
            Live estimate — not yet saved as a settlement
          </span>
        ) : null}
        <Link
          href={`/payroll/gratuity?year=${
            settlement.contractEndDate?.slice(0, 4) ??
            new Date().getUTCFullYear()
          }`}
          className="text-xs text-muted-foreground underline-offset-2 hover:underline"
        >
          Open gratuity queue
        </Link>
        <Link
          href={`/payroll/employees/${employeeId}`}
          className="text-xs text-muted-foreground underline-offset-2 hover:underline"
        >
          Employee payroll
        </Link>
      </div>

      <GratuityApprovals approvals={settlement.approvals} />

      {earlyExit && settlement.contractEndDate ? (
        <div className="space-y-4 rounded-lg border border-border p-4">
          <p className="text-sm">
            This contract ends early, on{" "}
            <strong className="font-medium">{formatDisplayDate(settlement.contractEndDate)}</strong> instead of{" "}
            {formatDisplayDate(earlyExit.originalEndDate)}.{" "}
            {earlyExit.choice
              ? `Chosen: ${EARLY_EXIT_LABELS[earlyExit.choice].toLowerCase()}.`
              : "The amounts below are for time worked until someone chooses."}
          </p>
          {canRecalculate ? (
            <EarlyExitGratuityForm
              key={earlyExit.choice ?? "none-yet"}
              contractId={contractId}
              choice={earlyExit.choice}
              timeWorked={settlement.timeWorked}
            />
          ) : null}
        </div>
      ) : null}

      <div className="grid gap-6 md:grid-cols-3">
        <Detail
          labelText={`${amountLabel} gross gratuity`}
          value={
            <MoneyAmount
              value={settlement.grossAmount}
              currency={settlement.currency}
              size="card"
            />
          }
        />
        <Detail
          labelText="Government tax"
          value={
            <MoneyAmount
              value={settlement.taxAmount}
              currency={settlement.currency}
              size="card"
            />
          }
        />
        <Detail
          labelText="Employee receives (after tax)"
          value={
            <MoneyAmount
              value={settlement.netAmount}
              currency={settlement.currency}
              size="card"
            />
          }
        />
        <Detail
          labelText="Policy rate"
          value={`${Number(settlement.ratePercent)}%`}
        />
        {earlyExit && settlement.contractEndDate ? (
          <Detail
            labelText="Time worked"
            value={`${formatDisplayDate(settlement.contractStartDate)} to ${formatDisplayDate(settlement.contractEndDate)}`}
          />
        ) : (
          <Detail
            labelText="Contract months"
            value={String(settlement.contractMonths)}
          />
        )}
        <Detail
          labelText="Service years"
          value={
            settlement.serviceYears
              ? Number(settlement.serviceYears).toFixed(2)
              : "—"
          }
        />
        <Detail
          labelText="Earnings basis"
          value={
            settlement.earningsBasis === "ACTUAL_PAYROLL"
              ? `Actual payroll (${settlement.actualPayslipCount ?? 0} slips)`
              : "Contract schedule"
          }
        />
        {settlement.earningsBasis === "ACTUAL_PAYROLL" &&
        settlement.varianceGrossGratuity != null ? (
          <>
            <Detail
              labelText="Contract estimate (gross)"
              value={
                settlement.contractEstimateGrossGratuity ? (
                  <MoneyAmount
                    value={settlement.contractEstimateGrossGratuity}
                    currency={settlement.currency}
                    size="card"
                  />
                ) : (
                  "—"
                )
              }
            />
            <Detail
              labelText="Variance vs estimate"
              value={
                <MoneyAmount
                  value={settlement.varianceGrossGratuity}
                  currency={settlement.currency}
                  size="card"
                />
              }
            />
          </>
        ) : null}
        {settlement.paidAt ? (
          <Detail
            labelText="Paid at"
            value={formatDisplayDate(settlement.paidAt.slice(0, 10))}
          />
        ) : null}
        {settlement.payRunId ? (
          <div>
            <p className="text-xs text-muted-foreground">Pay run</p>
            <p className="mt-1 text-sm font-medium">
              <Link
                href={`/payroll/runs/${settlement.payRunId}`}
                className="underline-offset-2 hover:underline"
              >
                View pay run
              </Link>
            </p>
          </div>
        ) : null}
        <Detail
          labelText="Tax remittance"
          value={(settlement.taxRemittanceStatus ?? "N/A").replaceAll(
            "_",
            " ",
          )}
        />
        {settlement.taxRemittanceReference ? (
          <Detail
            labelText="Remittance reference"
            value={settlement.taxRemittanceReference}
          />
        ) : null}
        {settlement.policy?.versionLabel || settlement.policy?.effectiveFrom ? (
          <Detail
            labelText="Policy"
            value={
              settlement.policy.versionLabel ??
              settlement.policy.effectiveFrom ??
              "—"
            }
          />
        ) : null}
      </div>

      {canManage && ((canRecalculate && !earlyExit) || canApprove || canUndo) ? (
        <div className="flex flex-wrap gap-2">
          {canRecalculate && !earlyExit ? (
            <ActionForm
              action={recalculateGratuitySettlement}
              hidden={{ contractId }}
            >
              <Button type="submit" size="sm" variant="outline">
                {settlement.settlementId ? "Recalculate" : "Save settlement"}
              </Button>
            </ActionForm>
          ) : null}
          {canApprove ? (
            <ActionForm
              action={approveGratuitySettlement}
              hidden={{ settlementId: settlement.settlementId! }}
            >
              <Button type="submit" size="sm">
                Approve
              </Button>
            </ActionForm>
          ) : null}
          {canUndo ? (
            <UndoGratuityApproval
              settlementId={settlement.settlementId!}
              employeeName={settlement.employeeName}
              onPayRun={settlement.payRunId != null}
            />
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

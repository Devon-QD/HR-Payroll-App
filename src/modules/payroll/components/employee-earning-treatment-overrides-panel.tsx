"use client";

import { WhoDidWhat } from "@/src/components/app/who-did-what";
import { useEffect } from "react";
import { Check, Save, Undo2, X } from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { SectionHeading } from "@/src/components/ui/section-heading";
import { useConfirmSubmit } from "@/src/components/app/overlays/confirm-dialog";
import {
  decideEarningTreatmentOverride,
  requestEarningTreatmentOverride,
  withdrawEarningTreatmentOverride,
  type EarningTreatmentOverrideFormState,
} from "@/src/modules/payroll/actions/manage-earning-treatment-overrides";
import type { EarningTreatmentOverrideRow } from "@/src/modules/payroll/data/get-earning-treatment-overrides";
import { afterChecks, useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";

const idle: EarningTreatmentOverrideFormState = {
  status: "idle",
  message: "",
};

const TREATMENTS = [
  { value: "TAXABLE_EMPLOYMENT", label: "Taxable employment" },
  { value: "NON_TAXABLE", label: "Non-taxable" },
  { value: "NIS_ONLY", label: "NIS only" },
  { value: "PAYE_EXEMPT", label: "PAYE exempt" },
] as const;

function statusVariant(
  status: string,
): "secondary" | "warning" | "success" | "destructive" | "outline" {
  switch (status) {
    case "APPROVED":
      return "success";
    case "PENDING_APPROVAL":
      return "warning";
    case "REJECTED":
      return "destructive";
    default:
      return "secondary";
  }
}

export function EmployeeEarningTreatmentOverridesPanel({
  employeeId,
  taxYear,
  overrides,
  componentOptions,
  canManage,
  currentUserId,
  canWithdrawAny = false,
}: {
  employeeId: string;
  taxYear: number;
  overrides: EarningTreatmentOverrideRow[];
  componentOptions: Array<{ id: string; code: string; name: string }>;
  canManage: boolean;
  /** Signed-in person: may withdraw their own pending requests. */
  currentUserId?: string;
  /** Payroll managers may withdraw anyone's pending request. */
  canWithdrawAny?: boolean;
}) {
  const confirmWithdraw = useConfirmSubmit();
  // The withdrawn row vanishes on success, so toast from the result.
  const [, withdrawAction, withdrawPending] = useKeepValuesFormAction(
    async (previous: EarningTreatmentOverrideFormState, formData: FormData) => {
      const result = await withdrawEarningTreatmentOverride(previous, formData);
      if (result.status === "success") toast.success(result.message);
      else if (result.status === "error") toast.error(result.message);
      return result;
    },
    idle, { resetOnSuccess: true },
  );
  const [requestState, requestAction, requestPending] = useKeepValuesFormAction(
    requestEarningTreatmentOverride,
    idle, { resetOnSuccess: true },
  );
  const [decideState, decideAction, decidePending] = useKeepValuesFormAction(
    decideEarningTreatmentOverride,
    idle, { resetOnSuccess: true },
  );

  useEffect(() => {
    for (const state of [requestState, decideState]) {
      if (state.status === "success" && state.message) {
        toast.success(state.message);
      } else if (state.status === "error" && state.message) {
        toast.error(state.message);
      }
    }
  }, [requestState, decideState]);

  return (
    <section className="space-y-3">
      <div className="space-y-1">
        <SectionHeading>Earning treatment overrides</SectionHeading>
        <p className="text-sm text-muted-foreground">
          Per-employee tax treatment for recurring components. Approved
          overrides apply on payslip assembly and projected earnings.
        </p>
      </div>

      {canManage && componentOptions.length > 0 ? (
        <form
          onSubmit={requestAction}
          className="grid gap-3 rounded-md border border-border/70 p-4 md:grid-cols-2"
        >
          <input type="hidden" name="employeeId" value={employeeId} />
          <div className="space-y-1.5 md:col-span-2">
            <label
              className="text-xs text-muted-foreground"
              htmlFor="componentDefinitionId"
            >
              Component
            </label>
            <select
              id="componentDefinitionId"
              name="componentDefinitionId"
              required
              className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm"
              defaultValue=""
            >
              <option value="" disabled>
                Select component…
              </option>
              {componentOptions.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.code} — {opt.name}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1.5">
            <label className="text-xs text-muted-foreground" htmlFor="taxTreatment">
              Tax treatment
            </label>
            <select
              id="taxTreatment"
              name="taxTreatment"
              required
              className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm"
              defaultValue="TAXABLE_EMPLOYMENT"
            >
              {TREATMENTS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1.5">
            <label
              className="text-xs text-muted-foreground"
              htmlFor="effectiveFrom"
            >
              Effective from
            </label>
            <Input
              id="effectiveFrom"
              name="effectiveFrom"
              type="date"
              key={`earning-effective-${taxYear}`}
              defaultValue={`${taxYear}-01-01`}
            />
          </div>
          <div className="space-y-1.5 md:col-span-2">
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                name="includeInProjectedEarnings"
                defaultChecked
              />
              Include in projected remaining earnings
            </label>
          </div>
          <div className="space-y-1.5 md:col-span-2">
            <label className="text-xs text-muted-foreground" htmlFor="reason">
              Reason
            </label>
            <Textarea id="reason" name="reason" rows={2} required />
          </div>
          <div className="md:col-span-2">
            <Button type="submit" size="sm" disabled={requestPending}>
              <Save className="size-4" />
              {requestPending ? "Submitting…" : "Submit override"}
            </Button>
          </div>
        </form>
      ) : null}

      {overrides.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No earning treatment overrides.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-xl border bg-card">
          <table className="phone-cards w-full min-w-[40rem] text-left text-sm">
            <thead className="border-b bg-muted/40 text-xs text-muted-foreground">
              <tr>
                <th className="px-3 py-2 font-medium">Component</th>
                <th className="px-3 py-2 font-medium">Treatment</th>
                <th className="px-3 py-2 font-medium">Status</th>
                <th className="px-3 py-2 font-medium">Actions</th>
              </tr>
            </thead>
            <tbody>
              {overrides.map((row) => (
                <tr key={row.id} className="border-b align-top">
                  <td className="px-3 py-2.5">
                    <p className="font-medium">
                      {row.componentCode} — {row.componentName}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Default {row.defaultTaxTreatment.replaceAll("_", " ")} ·{" "}
                      {row.effectiveFrom}
                      {row.includeInProjectedEarnings
                        ? " · in projection"
                        : " · excluded from projection"}
                    </p>
                  </td>
                  <td data-label="Treatment" className="px-3 py-2.5">
                    {row.taxTreatment.replaceAll("_", " ")}
                    <p className="text-xs text-muted-foreground">{row.reason}</p>
                  </td>
                  <td data-label="Status" className="px-3 py-2.5">
                    <Badge variant={statusVariant(row.status)}>
                      {row.status.replaceAll("_", " ")}
                    </Badge>
                    <WhoDidWhat stacked className="mt-1.5" steps={row.people} />
                  </td>
                  <td data-label="Actions" className="px-3 py-2.5">
                    {canManage && row.status === "PENDING_APPROVAL" ? (
                      <div className="flex gap-1">
                        <form onSubmit={decideAction}>
                          <input type="hidden" name="overrideId" value={row.id} />
                          <input type="hidden" name="decision" value="APPROVE" />
                          <Button
                            type="submit"
                            size="sm"
                            disabled={decidePending}
                          >
                            <Check className="size-4" />
                          </Button>
                        </form>
                        <form onSubmit={decideAction}>
                          <input type="hidden" name="overrideId" value={row.id} />
                          <input type="hidden" name="decision" value="REJECT" />
                          <Button
                            type="submit"
                            size="sm"
                            variant="outline"
                            disabled={decidePending}
                          >
                            <X className="size-4" />
                          </Button>
                        </form>
                      </div>
                    ) : null}
                    {(row.status === "PENDING_APPROVAL" || row.status === "DRAFT") &&
                    (canWithdrawAny ||
                      (currentUserId && row.enteredByUserId === currentUserId)) ? (
                      <form
                        
                        onSubmit={afterChecks(confirmWithdraw.handler({
                          title: "Withdraw this override?",
                          description:
                            "It has not been approved yet, so nothing changes in pay. It is removed from the list; the audit log keeps a record.",
                          confirmLabel: "Withdraw",
                          tone: "destructive",
                        }), withdrawAction)}
                        className="mt-1"
                      >
                        <input type="hidden" name="overrideId" value={row.id} />
                        <Button
                          type="submit"
                          size="sm"
                          variant="ghost"
                          disabled={withdrawPending}
                        >
                          <Undo2 className="size-4" />
                          Withdraw
                        </Button>
                      </form>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {confirmWithdraw.dialog}
    </section>
  );
}

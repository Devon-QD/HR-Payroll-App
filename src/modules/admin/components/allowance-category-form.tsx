"use client";

import { useEffect, useState } from "react";
import { Save, WalletCards } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { FormPageActions } from "@/src/components/layout/page-actions";
import { SettingsSectionChrome } from "@/src/components/settings/settings-section-chrome";
import {
  createAllowanceCategory,
  updateAllowanceCategory,
  type AllowanceCategoryFormState,
} from "@/src/modules/admin/actions/manage-allowance-category";
import type { AllowanceCategoryAdminRecord } from "@/src/modules/admin/data/get-allowance-categories";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";
import { RemoveRecordButton } from "@/src/modules/admin/components/remove-record-button";
import {
  annualiseMonthly,
  classifyAllowancePeriod,
  IRD_TRAVELLING_DISPENSATION_MONTHLY_CEILING,
} from "@/src/modules/payroll/lib/allowance-classification";
import { todayIsoDate } from "@/src/lib/today";

const initialState: AllowanceCategoryFormState = {
  status: "idle",
  message: "",
};

export function AllowanceCategoryForm({
  category,
}: {
  category?: AllowanceCategoryAdminRecord | null;
}) {
  const action = category ? updateAllowanceCategory : createAllowanceCategory;

  const [state, formAction, pending] = useKeepValuesFormAction(action, initialState);
  const [preview, setPreview] = useState<{
    paye: number;
    nis: number;
    exempt: number;
    warnings: string[];
  } | null>(null);

  function refreshPreview(form: HTMLFormElement) {
    const data = new FormData(form);
    const sample = Number(data.get("sampleAmount") ?? "");
    if (!Number.isFinite(sample) || sample <= 0) {
      setPreview(null);
      return;
    }
    const classification = String(data.get("taxClassification") ?? "TAXABLE");
    const split = classifyAllowancePeriod({
      amount: sample,
      classification:
        classification === "NON_TAXABLE" || classification === "PARTIALLY_TAXABLE"
          ? classification
          : "TAXABLE",
      payeApplicable: data.get("payeApplicable") === "on",
      nisApplicable: data.get("nisApplicable") === "on",
      healthApplicable: data.get("healthApplicable") === "on",
      earningKind: "EMOLUMENT",
      approvedExemptLimit:
        String(data.get("approvedExemptLimitMonthly") ?? "").length > 0
          ? Number(data.get("approvedExemptLimitMonthly"))
          : null,
      approvalReference: String(data.get("birApprovalReference") ?? ""),
      approvalEffectiveOn: String(data.get("effectiveFrom") ?? "") || null,
      approvalExpiresOn: String(data.get("effectiveTo") ?? "") || null,
      exemptionRequiresApproval: data.get("exemptionRequiresApproval") === "on",
      subjectToTravellingDispensationCeiling:
        data.get("subjectToTravellingDispensationCeiling") === "on",
      asOf: todayIsoDate(),
      td4Category:
        String(data.get("td4Category") ?? "OTHER_ALLOWANCE") === "TRAVEL_ALLOWANCE"
          ? "TRAVEL_ALLOWANCE"
          : "OTHER_ALLOWANCE",
    });
    setPreview({
      paye: split.payeTaxable,
      nis: split.nisAssessable,
      exempt: split.nonTaxable,
      warnings: split.warnings,
    });
  }

  useEffect(() => {
    if (state.status === "error") {
      toast.error(state.message);
    }

    if (state.status === "conflict") {
      toast.warning(state.message);
    }
  }, [state]);

  return (
    <form
      onSubmit={formAction}
      onInput={(event) => refreshPreview(event.currentTarget)}
    >

      {category && (
        <>
          <input type="hidden" name="id" value={category.id} />
          <input type="hidden" name="updatedAt" value={category.updatedAt} />
        </>
      )}

      <SettingsSectionChrome
        title={category ? "Edit Allowance Category" : "New Allowance Category"}
        description="Configure allowance defaults used during employment contract entry."
        actions={
          <FormPageActions
            cancelHref={
              category
                ? `/administration/allowances/${category.id}`
                : "/administration/allowances"
            }
          >
            <Button type="submit" disabled={pending}>
              <Save />
              {pending ? "Saving…" : "Save category"}
            </Button>
            {category ? (
              <RemoveRecordButton kind="allowanceCategory" id={category.id} name={category.name} iconOnly menuLabel="More for this category" redirectTo="/administration/allowances" />
            ) : null}
          </FormPageActions>
        }
      >


      {state.status !== "idle" && (
        <div
          role="alert"
          className="border-y border-destructive/40 bg-destructive/5 py-3 text-sm text-destructive"
        >
          {state.message}
        </div>
      )}

      <section>
        <div className="mb-4 flex items-center gap-2">
          <WalletCards className="size-4 text-muted-foreground" />
          <h2 className="text-[0.9375rem] font-semibold text-heading">
            Category details
          </h2>
        </div>

        <div className="grid gap-5 md:grid-cols-2">
          <div>
            <label htmlFor="name" className="text-sm font-medium">
              Category name
            </label>
            <Input
              id="name"
              name="name"
              defaultValue={category?.name ?? ""}
              className="mt-2"
              required
            />
          </div>

          <div>
            <label htmlFor="code" className="text-sm font-medium">
              Code
            </label>
            <Input
              id="code"
              name="code"
              maxLength={20}
              defaultValue={category?.code ?? ""}
              className="mt-2 font-mono uppercase"
            />
          </div>

          <div className="md:col-span-2">
            <label htmlFor="description" className="text-sm font-medium">
              Description
            </label>
            <Textarea
              id="description"
              name="description"
              rows={4}
              defaultValue={category?.description ?? ""}
              className="mt-2"
            />
          </div>

          <div>
            <label htmlFor="taxClassification" className="text-sm font-medium">
              Tax classification
            </label>
            <select
              id="taxClassification"
              name="taxClassification"
              defaultValue={category?.taxClassification ?? "TAXABLE"}
              className="mt-2 flex h-9 w-full rounded-lg border border-input bg-card px-3 text-sm"
            >
              <option value="TAXABLE">Taxable</option>
              <option value="NON_TAXABLE">Non-taxable, when approved</option>
              <option value="PARTIALLY_TAXABLE">Partially taxable</option>
            </select>
            <p className="mt-1 text-xs text-muted-foreground">
              The name does not create an exemption. A non-taxable amount needs
              a BIR dispensation that is in force.
            </p>
          </div>

          <div>
            <label htmlFor="amountBasis" className="text-sm font-medium">
              Amount
            </label>
            <select
              id="amountBasis"
              name="amountBasis"
              defaultValue={category?.amountBasis ?? "FIXED"}
              className="mt-2 flex h-9 w-full rounded-lg border border-input bg-card px-3 text-sm"
            >
              <option value="FIXED">Fixed amount</option>
              <option value="VARIABLE">Variable amount</option>
            </select>
          </div>

          <div>
            <label htmlFor="paymentPattern" className="text-sm font-medium">
              Payment pattern
            </label>
            <select
              id="paymentPattern"
              name="paymentPattern"
              defaultValue={category?.paymentPattern ?? "RECURRING"}
              className="mt-2 flex h-9 w-full rounded-lg border border-input bg-card px-3 text-sm"
            >
              <option value="RECURRING">Recurring</option>
              <option value="ONE_TIME">One-time</option>
            </select>
          </div>

          <div>
            <label htmlFor="sampleAmount" className="text-sm font-medium">
              Sample monthly amount
            </label>
            <Input
              id="sampleAmount"
              name="sampleAmount"
              type="number"
              min="0"
              step="0.01"
              className="mt-2"
              placeholder="Preview only"
            />
            {preview ? (
              <p className="mt-2 text-xs text-muted-foreground">
                PAYE {preview.paye.toFixed(2)} · NIS {preview.nis.toFixed(2)} ·
                exempt {preview.exempt.toFixed(2)}. Annual exempt{" "}
                {annualiseMonthly(preview.exempt).toFixed(2)}.
                {preview.warnings[0] ? ` ${preview.warnings[0]}` : ""}
              </p>
            ) : null}
          </div>

          <label className="flex items-start gap-3">
            <input
              type="hidden"
              name="includedInGratuityDefault"
              value="off"
            />
            <span>
              <span className="block text-sm font-medium text-muted-foreground">
                Gratuity
              </span>
              <span className="mt-1 block text-xs text-muted-foreground">
                Gratuity is on base salary only, unless the gratuity policy
                counts allowances. Then each contract allowance marked
                &ldquo;Counts towards gratuity&rdquo; is added.
              </span>
            </span>
          </label>

          <details
            className="md:col-span-2 rounded-md border border-border/70 px-4 py-3"
            open={category != null && category.taxClassification !== "TAXABLE"}
          >
            <summary className="cursor-pointer text-sm font-medium">
              Statutory treatment and approvals
            </summary>
            <div className="mt-4 grid gap-5 md:grid-cols-2">
              <label className="flex items-start gap-3">
                <input type="checkbox" name="payeApplicable" defaultChecked={category?.payeApplicable ?? true} className="mt-0.5 size-4" />
                <span className="text-sm">PAYE applies to a fully taxable amount</span>
              </label>
              <label className="flex items-start gap-3">
                <input type="checkbox" name="nisApplicable" defaultChecked={category?.nisApplicable ?? true} className="mt-0.5 size-4" />
                <span className="text-sm">NIS applies, separately from PAYE</span>
              </label>
              <label className="flex items-start gap-3">
                <input type="checkbox" name="healthApplicable" defaultChecked={category?.healthApplicable ?? true} className="mt-0.5 size-4" />
                <span className="text-sm">Health Surcharge earnings include this amount</span>
              </label>
              <label className="flex items-start gap-3">
                <input type="checkbox" name="exemptionRequiresApproval" defaultChecked={category?.exemptionRequiresApproval ?? true} className="mt-0.5 size-4" />
                <span className="text-sm">Exemption requires a BIR reference and effective date</span>
              </label>
              <label className="flex items-start gap-3 md:col-span-2">
                <input type="checkbox" name="subjectToTravellingDispensationCeiling" defaultChecked={category?.subjectToTravellingDispensationCeiling ?? false} className="mt-0.5 size-4" />
                <span className="text-sm">
                  Apply the Inland Revenue travelling dispensation ceiling of ${IRD_TRAVELLING_DISPENSATION_MONTHLY_CEILING.toFixed(2)} per month
                </span>
              </label>
              <div>
                <label htmlFor="td4Category" className="text-sm font-medium">TD4 category</label>
                <select id="td4Category" name="td4Category" defaultValue={category?.td4Category ?? "OTHER_ALLOWANCE"} className="mt-2 flex h-9 w-full rounded-lg border border-input bg-card px-3 text-sm">
                  <option value="OTHER_ALLOWANCE">Other allowance</option>
                  <option value="TRAVEL_ALLOWANCE">Travel allowance</option>
                  <option value="ALLOWANCE_IT76">Allowance (IT 76)</option>
                  <option value="REMUNERATION">Remuneration</option>
                  <option value="COMMISSION">Commission</option>
                  <option value="NOT_REPORTED">Not on the TD4</option>
                </select>
              </div>
              <div>
                <label htmlFor="td1Treatment" className="text-sm font-medium">TD1 treatment</label>
                <select id="td1Treatment" name="td1Treatment" defaultValue={category?.td1Treatment ?? "INCLUDE_IN_TAXABLE_EMOLUMENTS"} className="mt-2 flex h-9 w-full rounded-lg border border-input bg-card px-3 text-sm">
                  <option value="INCLUDE_IN_TAXABLE_EMOLUMENTS">Include in taxable emoluments</option>
                  <option value="EXCLUDE_FROM_TAXABLE_INCOME">Exclude the approved portion from taxable income</option>
                  <option value="NOT_EMPLOYMENT_INCOME">Not employment income</option>
                </select>
              </div>
              <div>
                <label htmlFor="approvedExemptLimitMonthly" className="text-sm font-medium">Approved exempt limit (monthly)</label>
                <Input id="approvedExemptLimitMonthly" name="approvedExemptLimitMonthly" type="number" min="0" step="0.01" defaultValue={category?.approvedExemptLimitMonthly ?? ""} className="mt-2" />
              </div>
              <div>
                <label htmlFor="birApprovalReference" className="text-sm font-medium">BIR approval reference</label>
                <Input id="birApprovalReference" name="birApprovalReference" defaultValue={category?.birApprovalReference ?? ""} className="mt-2" />
              </div>
              <div>
                <label htmlFor="effectiveFrom" className="text-sm font-medium">Effective date</label>
                <Input id="effectiveFrom" name="effectiveFrom" type="date" defaultValue={category?.effectiveFrom ?? ""} className="mt-2" />
              </div>
              <div>
                <label htmlFor="effectiveTo" className="text-sm font-medium">Expiry date</label>
                <Input id="effectiveTo" name="effectiveTo" type="date" defaultValue={category?.effectiveTo ?? ""} className="mt-2" />
              </div>
              {category ? (
                <div className="md:col-span-2">
                  <label htmlFor="changeReason" className="text-sm font-medium">Reason for a tax treatment change</label>
                  <Input id="changeReason" name="changeReason" className="mt-2" placeholder="Required only when tax treatment changes" />
                  {state.fieldErrors?.changeReason ? (
                    <p className="mt-1 text-xs text-destructive">{state.fieldErrors.changeReason}</p>
                  ) : null}
                </div>
              ) : null}
            </div>
          </details>

          <label className="flex items-start gap-3 md:col-span-2">
            <input
              type="checkbox"
              name="isActive"
              defaultChecked={category?.isActive ?? true}
              className="mt-0.5 size-4"
            />
            <span>
              <span className="block text-sm font-medium">
                Category is active
              </span>
              <span className="mt-1 block text-xs text-muted-foreground">
                Inactive categories remain on historical contracts but cannot be
                selected for new ones.
              </span>
            </span>
          </label>
        </div>
      </section>
    
    </SettingsSectionChrome></form>
  );
}

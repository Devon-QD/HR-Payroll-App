"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";
import { saveEmployerFiling, type EmployerFilingState } from "@/src/modules/payroll/actions/save-employer-filing";
import type { EmployerFilingDetails } from "@/src/modules/payroll/lib/employer-filing";
import { UnsavedFormGuard } from "@/src/components/layout/form-save-bar";

const idle: EmployerFilingState = { status: "idle", message: "" };

function Field({ id, label, hint, error, children }: { id: string; label: string; hint?: string; error?: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-sm font-medium text-heading">
        {label}
      </label>
      {children}
      {error ? <p className="text-xs text-destructive">{error}</p> : hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

export function EmployerFilingForm({ details, canChange }: { details: EmployerFilingDetails; canChange: boolean }) {
  const router = useRouter();
  const [state, onSubmit, pending] = useKeepValuesFormAction(saveEmployerFiling, idle);
  useEffect(() => {
    if (state.status === "success") {
      toast.success(state.message);
      router.refresh();
    } else if (state.status === "error") toast.error(state.message);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when a new result arrives
  }, [state]);
  const errors = state.fieldErrors ?? {};
  const disabled = !canChange || pending;
  return (
    <form onSubmit={onSubmit} className="space-y-5" data-testid="employer-filing-form">
        <UnsavedFormGuard state={state} />
      <section className="grid gap-4 rounded-xl border border-border bg-card p-5 sm:grid-cols-2">
        <Field id="birNumber" label="Employer BIR number" hint="Ten digits, e.g. 0009999990." error={errors.birNumber}>
          <Input id="birNumber" name="birNumber" defaultValue={details.birNumber} disabled={disabled} inputMode="numeric" autoComplete="off" data-testid="filing-bir" />
        </Field>
        <Field id="payeNumber" label="PAYE account number" hint="As on your BIR letters, e.g. PYE-12345678." error={errors.payeNumber}>
          <Input id="payeNumber" name="payeNumber" defaultValue={details.payeNumber} disabled={disabled} autoComplete="off" data-testid="filing-paye" />
        </Field>
        <Field id="nisRegistrationNumber" label="NIS employer registration number" hint="From your NIBTT registration." error={errors.nisRegistrationNumber}>
          <Input id="nisRegistrationNumber" name="nisRegistrationNumber" defaultValue={details.nisRegistrationNumber} disabled={disabled} autoComplete="off" data-testid="filing-nis" />
        </Field>
        <Field id="tradeName" label="Trade name" hint="Your full name as registered with the Registrar of Companies." error={errors.tradeName}>
          <Input id="tradeName" name="tradeName" defaultValue={details.tradeName} disabled={disabled} autoComplete="off" />
        </Field>
        <div className="sm:col-span-2">
          <Field id="address" label="Address" hint="Where the pay records are prepared and kept." error={errors.address}>
            <Textarea id="address" name="address" defaultValue={details.address} disabled={disabled} rows={2} data-testid="filing-address" />
          </Field>
        </div>
        <Field id="telephone" label="Telephone" error={errors.telephone}>
          <Input id="telephone" name="telephone" defaultValue={details.telephone} disabled={disabled} autoComplete="off" />
        </Field>
        <Field id="preparedBy" label="Prepared by" hint="Name printed on the NIS forms." error={errors.preparedBy}>
          <Input id="preparedBy" name="preparedBy" defaultValue={details.preparedBy} disabled={disabled} autoComplete="off" />
        </Field>
      </section>
      {canChange ? (
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : "Save"}
        </Button>
      ) : (
        <p className="text-xs text-muted-foreground">Only payroll setup can change these.</p>
      )}
    </form>
  );
}

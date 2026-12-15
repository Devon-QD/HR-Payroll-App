"use client";

import { todayIsoDate } from "@/src/lib/today";
import Link from "next/link";
import { Copy, HeartPulse, Plus, Save } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FormPageActions } from "@/src/components/layout/page-actions";
import { SettingsSectionChrome } from "@/src/components/settings/settings-section-chrome";
import { SectionHeading } from "@/src/components/ui/section-heading";
import { FieldError } from "@/src/components/ui/field";
import { formatMoney } from "@/src/lib/format";
import {
  saveHealthSurchargeConfig,
  type HealthSurchargeFormState,
} from "@/src/modules/payroll/actions/manage-health-surcharge-config";
import type { HealthSurchargeConfigRecord } from "@/src/modules/payroll/lib/health-surcharge";
import { afterChecks, useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";
import { useRateChangeConfirm } from "@/src/modules/payroll/components/rate-change-confirm";
import type { OpenPayRunForRateChange } from "@/src/modules/payroll/lib/rate-change-impact";


const initialState: HealthSurchargeFormState = {
  status: "idle",
  message: "",
};

export function HealthSurchargeConfigForm({
  config,
  sourceId,
  canManage,
  openPayRuns = [],
}: {
  config?: HealthSurchargeConfigRecord | null;
  sourceId?: string | null;
  canManage: boolean;
  /** Draft/approved runs: a save recalculates the ones it reaches. */
  openPayRuns?: OpenPayRunForRateChange[];
}) {
  const rateConfirm = useRateChangeConfirm(openPayRuns);
  const [state, formAction, pending] = useKeepValuesFormAction(
    saveHealthSurchargeConfig,
    initialState,
  );

  return (
    <form onSubmit={afterChecks(rateConfirm.check, formAction)}>
      {rateConfirm.dialog}
      <SettingsSectionChrome
          title={
            config && !sourceId
              ? "Edit Health Surcharge"
              : "New Health Surcharge Config"
          }
          description="Fixed weekly amounts by earnings tier — not a percentage of salary. Exempt under 16, age 60+, or pension-only income."
          actions={
            canManage ? (
              <FormPageActions cancelHref="/payroll/settings/health">
                <Button type="submit" disabled={pending}>
                  <Save />
                  {pending ? "Saving…" : "Save config"}
                </Button>
              </FormPageActions>
            ) : undefined
          }
        >
        {config?.id && !sourceId ? (
          <input type="hidden" name="id" value={config.id} />
        ) : null}
        {sourceId ? <input type="hidden" name="sourceId" value={sourceId} /> : null}

        

        {state.status === "error" && (
          <div
            role="alert"
            className="border-y border-destructive/40 bg-destructive/5 py-3 text-sm text-destructive"
          >
            {state.message}
          </div>
        )}

        <section>
          <div className="mb-4 flex items-center gap-2">
            <HeartPulse className="size-4 text-muted-foreground" />
            <SectionHeading>Schedule</SectionHeading>
          </div>

          <div className="grid gap-5 md:grid-cols-2">
            <div className="space-y-2">
              <label className="text-sm font-medium" htmlFor="effectiveFrom">
                Effective from
              </label>
              <Input
                id="effectiveFrom"
                name="effectiveFrom"
                aria-invalid={Boolean(state.fieldErrors?.effectiveFrom) || undefined}
                type="date"
                defaultValue={
                  sourceId
                    ? todayIsoDate()
                    : (config?.effectiveFrom ?? "")
                }
                required
                disabled={!canManage}
              />
              {state.fieldErrors?.effectiveFrom ? (
                <FieldError className="mt-1">{state.fieldErrors.effectiveFrom}</FieldError>
              ) : null}
            </div>

            <div className="space-y-2">
              <label className="text-sm font-medium" htmlFor="effectiveTo">
                Effective to (optional)
              </label>
              <Input
                id="effectiveTo"
                name="effectiveTo"
                aria-invalid={Boolean(state.fieldErrors?.effectiveTo) || undefined}
                type="date"
                defaultValue={sourceId ? "" : (config?.effectiveTo ?? "")}
                disabled={!canManage}
              />
              {state.fieldErrors?.effectiveTo ? (
                <FieldError className="mt-1">{state.fieldErrors.effectiveTo}</FieldError>
              ) : null}
            </div>

            <div className="space-y-2">
              <label className="text-sm font-medium" htmlFor="versionLabel">
                Version label
              </label>
              <Input
                id="versionLabel"
                name="versionLabel"
                defaultValue={sourceId ? "" : (config?.versionLabel ?? "")}
                placeholder="e.g. 2026"
                disabled={!canManage}
              />
            </div>

            <label className="flex items-end gap-2 pb-2 text-sm font-medium">
              <input
                type="checkbox"
                name="isActive"
                defaultChecked={config?.isActive ?? true}
                disabled={!canManage}
              />
              Active
            </label>

            <div className="space-y-2">
              <label className="text-sm font-medium" htmlFor="higherWeeklyAmount">
                Higher weekly amount (TTD)
              </label>
              <Input
                id="higherWeeklyAmount"
                name="higherWeeklyAmount"
                aria-invalid={Boolean(state.fieldErrors?.higherWeeklyAmount) || undefined}
                type="number"
                min={0}
                step={0.01}
                defaultValue={config?.higherWeeklyAmount ?? "8.25"}
                required
                disabled={!canManage}
              />
              {state.fieldErrors?.higherWeeklyAmount ? (
                <FieldError className="mt-1">{state.fieldErrors.higherWeeklyAmount}</FieldError>
              ) : null}
            </div>

            <div className="space-y-2">
              <label className="text-sm font-medium" htmlFor="lowerWeeklyAmount">
                Lower weekly amount (TTD)
              </label>
              <Input
                id="lowerWeeklyAmount"
                name="lowerWeeklyAmount"
                aria-invalid={Boolean(state.fieldErrors?.lowerWeeklyAmount) || undefined}
                type="number"
                min={0}
                step={0.01}
                defaultValue={config?.lowerWeeklyAmount ?? "4.80"}
                required
                disabled={!canManage}
              />
              {state.fieldErrors?.lowerWeeklyAmount ? (
                <FieldError className="mt-1">{state.fieldErrors.lowerWeeklyAmount}</FieldError>
              ) : null}
            </div>

            <div className="space-y-2">
              <label
                className="text-sm font-medium"
                htmlFor="weeklyEarningsThreshold"
              >
                Weekly earnings threshold
              </label>
              <Input
                id="weeklyEarningsThreshold"
                name="weeklyEarningsThreshold"
                aria-invalid={Boolean(state.fieldErrors?.weeklyEarningsThreshold) || undefined}
                type="number"
                min={0}
                step={0.01}
                defaultValue={config?.weeklyEarningsThreshold ?? "109"}
                required
                disabled={!canManage}
              />
              {state.fieldErrors?.weeklyEarningsThreshold ? (
                <FieldError className="mt-1">{state.fieldErrors.weeklyEarningsThreshold}</FieldError>
              ) : null}
              <p className="text-xs text-muted-foreground">
                Above this weekly amount → higher rate.
              </p>
            </div>

            <div className="space-y-2">
              <label
                className="text-sm font-medium"
                htmlFor="monthlyEarningsThreshold"
              >
                Monthly earnings threshold
              </label>
              <Input
                id="monthlyEarningsThreshold"
                name="monthlyEarningsThreshold"
                aria-invalid={Boolean(state.fieldErrors?.monthlyEarningsThreshold) || undefined}
                type="number"
                min={0}
                step={0.01}
                defaultValue={config?.monthlyEarningsThreshold ?? "469.99"}
                required
                disabled={!canManage}
              />
              {state.fieldErrors?.monthlyEarningsThreshold ? (
                <FieldError className="mt-1">{state.fieldErrors.monthlyEarningsThreshold}</FieldError>
              ) : null}
              <p className="text-xs text-muted-foreground">
                Above this monthly amount → higher rate.
              </p>
            </div>

            <div className="space-y-2">
              <label className="text-sm font-medium" htmlFor="underAgeExempt">
                Under-age exempt
              </label>
              <Input
                id="underAgeExempt"
                name="underAgeExempt"
                aria-invalid={Boolean(state.fieldErrors?.underAgeExempt) || undefined}
                type="number"
                min={0}
                step={1}
                defaultValue={config?.underAgeExempt ?? 16}
                required
                disabled={!canManage}
              />
              {state.fieldErrors?.underAgeExempt ? (
                <FieldError className="mt-1">{state.fieldErrors.underAgeExempt}</FieldError>
              ) : null}
            </div>

            <div className="space-y-2">
              <label className="text-sm font-medium" htmlFor="seniorAgeExempt">
                Senior age exempt (at or above)
              </label>
              <Input
                id="seniorAgeExempt"
                name="seniorAgeExempt"
                aria-invalid={Boolean(state.fieldErrors?.seniorAgeExempt) || undefined}
                type="number"
                min={0}
                step={1}
                defaultValue={config?.seniorAgeExempt ?? 60}
                required
                disabled={!canManage}
              />
              {state.fieldErrors?.seniorAgeExempt ? (
                <FieldError className="mt-1">{state.fieldErrors.seniorAgeExempt}</FieldError>
              ) : null}
            </div>
          </div>
        </section>
      </SettingsSectionChrome>
    </form>
  );
}

export function HealthSurchargeDirectory({
  configs,
  canManage,
}: {
  configs: HealthSurchargeConfigRecord[];
  canManage: boolean;
}) {
  const current = configs.find((config) => config.isCurrent) ?? null;

  return (
    <SettingsSectionChrome
        title="Health Surcharge"
        description="Fixed weekly deduction by earnings tier, deducted separately from PAYE and NIS."
        actions={
          canManage ? (
            <div className="flex flex-wrap gap-2">
              {current ? (
                <Button
                  nativeButton={false}
                  variant="outline"
                  render={
                    <Link
                      href={`/payroll/settings/health/new?copyFrom=${current.id}`}
                    />
                  }
                >
                  <Copy />
                  New version
                </Button>
              ) : null}
              <Button
                nativeButton={false}
                render={<Link href="/payroll/settings/health/new" />}
              >
                <Plus />
                New config
              </Button>
            </div>
          ) : undefined
        }
      >
      

      {configs.length === 0 ? (
        <p className="py-12 text-center text-sm text-muted-foreground">
          No Health Surcharge configurations yet.
        </p>
      ) : (
        <div className="divide-y divide-border/70">
          {configs.map((config) => (
            <div
              key={config.id}
              className="grid gap-4 py-5 md:grid-cols-[1fr_10rem_10rem_auto]"
            >
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-medium">
                    {config.versionLabel ?? config.effectiveFrom}
                  </p>
                  {config.isCurrent ? (
                    <Badge variant="success">In effect</Badge>
                  ) : null}
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  Higher {formatMoney(config.higherWeeklyAmount, { currency: "TTD" })}
                  /wk above {formatMoney(config.monthlyEarningsThreshold)}{" "}
                  monthly · Lower{" "}
                  {formatMoney(config.lowerWeeklyAmount, { currency: "TTD" })}
                  /wk · Exempt under {config.underAgeExempt} / ≥
                  {config.seniorAgeExempt}
                </p>
              </div>

              <div>
                <p className="text-xs text-muted-foreground">Effective from</p>
                <p className="mt-1 text-sm font-medium">{config.effectiveFrom}</p>
              </div>

              <div>
                <p className="text-xs text-muted-foreground">Effective to</p>
                <p className="mt-1 text-sm font-medium">
                  {config.effectiveTo ?? "Open-ended"}
                </p>
              </div>

              {canManage ? (
                <div className="flex items-center justify-end">
                  <Button
                    nativeButton={false}
                    variant="outline"
                    size="sm"
                    render={
                      <Link
                        href={`/payroll/settings/health/${config.id}/edit`}
                      />
                    }
                  >
                    Edit
                  </Button>
                </div>
              ) : null}
            </div>
          ))}
        </div>
      )}
    </SettingsSectionChrome>
  );
}

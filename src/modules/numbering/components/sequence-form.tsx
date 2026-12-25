"use client";

import { useRouter } from "next/navigation";
import { useMemo, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, Save } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CalmCard } from "@/src/components/record/detail";
import { submitKeepingValues } from "@/src/lib/use-keep-values-form-action";
import {
  createSequenceAction,
  saveDraftAction,
  type NumberingState,
} from "@/src/modules/numbering/actions/numbering-actions";
import {
  FY_FORMATS,
  NUMBERING_SCOPES,
  NUMBERING_TOKENS,
  RESET_POLICIES,
  RESET_POLICY_LABELS,
  SAMPLE_CONTEXT,
  SCOPE_LABELS,
  TOKEN_LABELS,
  formatLocalDate,
  localDateIn,
  previewScheme,
  validateScheme,
  type FyFormat,
  type NumberingScope,
  type ResetPolicy,
  type SchemeConfig,
} from "@/src/modules/numbering/lib/numbering-format";
import { CONTROL, HINT, LABEL, useToastAction } from "@/src/modules/registry/components/ui";
import { UnsavedFormGuard } from "@/src/components/layout/form-save-bar";

const IDLE: NumberingState = { status: "idle", message: "" };
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const FY_LABELS: Record<FyFormat, string> = {
  "YYYY/YYYY": "2026/2027",
  "YYYY-YYYY": "2026-2027",
  FYYYYY: "FY2027",
  "YY/YY": "26/27",
};

export const DEFAULT_SCHEME: SchemeConfig = {
  pattern: "{PREFIX}/{YYYY}/{SEQ}",
  prefix: "",
  orgCode: "",
  suffix: "",
  padding: 3,
  resetPolicy: "CALENDAR_YEAR",
  fyStartMonth: 1,
  fyStartDay: 1,
  fyFormat: "YYYY/YYYY",
  scope: "ORGANISATION",
  startValue: 1,
};

/**
 * Numbering format builder with a live preview. The preview uses the same
 * parser and validator as the server, on sample codes, and never touches a
 * counter. Used to create a sequence and to edit a sequence's draft version.
 */
export function SequenceForm({
  mode,
  sequenceId,
  initial,
  initialName = "",
  initialEffectiveFrom = "",
  initialNotes = "",
  lastValue,
  timeZone,
  typeCode,
}: {
  mode: "create" | "draft";
  sequenceId?: string;
  initial: SchemeConfig;
  initialName?: string;
  initialEffectiveFrom?: string;
  initialNotes?: string;
  /** Current-period counter, for "next expected" in the preview. */
  lastValue?: string | null;
  timeZone: string;
  typeCode?: string | null;
}) {
  const router = useRouter();
  const [config, setConfig] = useState<SchemeConfig>(initial);
  const patternRef = useRef<HTMLInputElement>(null);
  const [state, action, pending] = useToastAction(
    mode === "create" ? createSequenceAction : saveDraftAction,
    IDLE,
    (result) => {
      if (result.status === "success" && result.sequenceId) router.push(`/settings/registry/sequences/${result.sequenceId}`);
      else if (result.status === "success") router.refresh();
    },
  );
  const set = <K extends keyof SchemeConfig>(key: K, value: SchemeConfig[K]) => setConfig((current) => ({ ...current, [key]: value }));

  const validation = useMemo(() => validateScheme(config), [config]);
  const preview = useMemo(() => {
    const date = localDateIn(new Date(), timeZone);
    return previewScheme(
      config,
      lastValue ? BigInt(lastValue) : null,
      { date, ...SAMPLE_CONTEXT, typeCode: typeCode ?? SAMPLE_CONTEXT.typeCode },
      3,
    );
  }, [config, lastValue, timeZone, typeCode]);

  function insertToken(token: string) {
    const input = patternRef.current;
    const text = `{${token}}`;
    if (!input) return set("pattern", `${config.pattern}${text}`);
    const start = input.selectionStart ?? config.pattern.length;
    const end = input.selectionEnd ?? start;
    const next = `${config.pattern.slice(0, start)}${text}${config.pattern.slice(end)}`;
    set("pattern", next);
    requestAnimationFrame(() => {
      input.focus();
      input.setSelectionRange(start + text.length, start + text.length);
    });
  }

  return (
    <form onSubmit={submitKeepingValues(action)} className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <UnsavedFormGuard state={state} />
      {sequenceId ? <input type="hidden" name="sequenceId" value={sequenceId} /> : null}
      <div className="space-y-5">
        {mode === "create" ? (
          <CalmCard title="Sequence">
            <div className="grid gap-4 sm:grid-cols-2">
              <label className={LABEL}>
                Name
                <Input name="name" defaultValue={initialName} required maxLength={80} className="mt-1.5" placeholder="e.g. Board Notes" />
              </label>
              <label className={LABEL}>
                Code
                <Input name="code" maxLength={40} className="mt-1.5 font-mono uppercase" placeholder="e.g. BOARD_NOTES" />
                <span className={HINT}>Internal identifier. Leave blank to use the name.</span>
              </label>
              <label className={`${LABEL} sm:col-span-2`}>
                Description
                <Input name="description" maxLength={300} className="mt-1.5" placeholder="Optional, e.g. Numbers for notes to the Board" />
              </label>
            </div>
          </CalmCard>
        ) : null}

        <CalmCard title="Format">
          <div className="space-y-4">
            <label className={LABEL}>
              Numbering pattern
              <Input
                ref={patternRef}
                name="pattern"
                value={config.pattern}
                onChange={(event) => set("pattern", event.target.value)}
                className="mt-1.5 font-mono"
                maxLength={80}
                required
                spellCheck={false}
                placeholder="e.g. {PREFIX}/{YYYY}/{SEQ}"
              />
              <span className={HINT}>Components in braces; fixed text may use letters, digits, spaces and / - . _ ( ).</span>
            </label>
            <div className="flex flex-wrap gap-1.5" aria-label="Insert a component">
              {NUMBERING_TOKENS.map((token) => (
                <button
                  key={token}
                  type="button"
                  onClick={() => insertToken(token)}
                  title={TOKEN_LABELS[token]}
                  className="rounded-md border border-border bg-card px-2 py-1 font-mono text-xs hover:bg-muted"
                >
                  {`{${token}}`}
                </button>
              ))}
            </div>
            <div className="grid gap-4 sm:grid-cols-3">
              <label className={LABEL}>
                Prefix {"{PREFIX}"}
                <Input name="prefix" value={config.prefix ?? ""} onChange={(event) => set("prefix", event.target.value)} maxLength={20} className="mt-1.5 font-mono" placeholder="e.g. BN" />
              </label>
              <label className={LABEL}>
                Organisation code {"{ORG}"}
                <Input name="orgCode" value={config.orgCode ?? ""} onChange={(event) => set("orgCode", event.target.value)} maxLength={20} className="mt-1.5 font-mono" placeholder="e.g. TURHC" />
              </label>
              <label className={LABEL}>
                Suffix {"{SUFFIX}"}
                <Input name="suffix" value={config.suffix ?? ""} onChange={(event) => set("suffix", event.target.value)} maxLength={20} className="mt-1.5 font-mono" placeholder="e.g. R" />
              </label>
              <label className={LABEL}>
                Minimum digits
                <select name="padding" className={CONTROL} value={config.padding} onChange={(event) => set("padding", Number(event.target.value))}>
                  {[1, 2, 3, 4, 5, 6, 7, 8].map((digits) => (
                    <option key={digits} value={digits}>
                      {digits} ({"1".padStart(digits, "0")})
                    </option>
                  ))}
                </select>
                <span className={HINT}>Longer numbers are never cut short.</span>
              </label>
              <label className={LABEL}>
                Starting number
                <Input
                  name="startValue"
                  type="number"
                  min={1}
                  value={config.startValue}
                  onChange={(event) => set("startValue", Number(event.target.value))}
                  className="mt-1.5"
                  placeholder="1"
                />
                <span className={HINT}>First number of each new period.</span>
              </label>
            </div>
          </div>
        </CalmCard>

        <CalmCard title="Reset and scope">
          <div className="grid gap-4 sm:grid-cols-2">
            <label className={LABEL}>
              Reset policy
              <select name="resetPolicy" className={CONTROL} value={config.resetPolicy} onChange={(event) => set("resetPolicy", event.target.value as ResetPolicy)}>
                {RESET_POLICIES.map((policy) => (
                  <option key={policy} value={policy}>
                    {RESET_POLICY_LABELS[policy]}
                  </option>
                ))}
              </select>
              <span className={HINT}>Periods follow the organisation&apos;s time zone ({timeZone}).</span>
            </label>
            <label className={LABEL}>
              Numbering scope
              <select name="scope" className={CONTROL} value={config.scope} onChange={(event) => set("scope", event.target.value as NumberingScope)}>
                {NUMBERING_SCOPES.map((scope) => (
                  <option key={scope} value={scope}>
                    {SCOPE_LABELS[scope]}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <fieldset className="mt-4 grid gap-4 sm:grid-cols-3" hidden={config.resetPolicy !== "FINANCIAL_YEAR" && !config.pattern.toUpperCase().includes("{FY}")}>
            <legend className="mb-2 text-sm font-medium">Financial year</legend>
            <label className={LABEL}>
              Starts in
              <select name="fyStartMonth" className={CONTROL} value={config.fyStartMonth} onChange={(event) => set("fyStartMonth", Number(event.target.value))}>
                {MONTHS.map((month, index) => (
                  <option key={month} value={index + 1}>
                    {month}
                  </option>
                ))}
              </select>
            </label>
            <label className={LABEL}>
              On day
              <Input name="fyStartDay" type="number" min={1} max={28} value={config.fyStartDay} onChange={(event) => set("fyStartDay", Number(event.target.value))} className="mt-1.5" placeholder="1" />
            </label>
            <label className={LABEL}>
              Shown as
              <select name="fyFormat" className={CONTROL} value={config.fyFormat} onChange={(event) => set("fyFormat", event.target.value as FyFormat)}>
                {FY_FORMATS.map((format) => (
                  <option key={format} value={format}>
                    {FY_LABELS[format]}
                  </option>
                ))}
              </select>
            </label>
          </fieldset>
        </CalmCard>

        {mode === "draft" ? (
          <CalmCard title="When it applies">
            <div className="grid gap-4 sm:grid-cols-2">
              <label className={LABEL}>
                Effective from
                <Input name="effectiveFrom" type="date" defaultValue={initialEffectiveFrom} className="mt-1.5" />
                <span className={HINT}>Blank or today: applies as soon as it is published.</span>
              </label>
              <label className={LABEL}>
                Change note
                <Input name="notes" defaultValue={initialNotes} maxLength={300} className="mt-1.5" placeholder="e.g. New format from the 2027 financial year" />
              </label>
            </div>
          </CalmCard>
        ) : null}

        {state.status === "error" ? (
          <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/5 px-3 py-2.5 text-sm text-destructive">
            {state.message}
          </p>
        ) : null}
        <Button type="submit" disabled={pending || validation.errors.length > 0}>
          <Save />
          {pending ? "Saving…" : mode === "create" ? "Create sequence" : "Save draft"}
        </Button>
      </div>

      <aside className="h-fit space-y-3 lg:sticky lg:top-20" aria-live="polite">
        <CalmCard title="Preview">
          {preview.next ? (
            <div className="space-y-3 text-sm">
              <div>
                <p className="text-xs text-muted-foreground">Next expected</p>
                <p className="font-mono text-lg font-semibold break-all text-heading" data-testid="sequence-preview-next">
                  {preview.next}
                </p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Then</p>
                <p className="font-mono break-all">{preview.following.join(", ")}</p>
              </div>
              {preview.nextPeriodFirst && preview.nextPeriodStartsOn ? (
                <div>
                  <p className="text-xs text-muted-foreground">First of the next period ({formatLocalDate(preview.nextPeriodStartsOn)})</p>
                  <p className="font-mono break-all">{preview.nextPeriodFirst}</p>
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">Continuous: numbering never restarts.</p>
              )}
              <p className="text-xs text-muted-foreground">
                Sample codes: type {typeCode ?? SAMPLE_CONTEXT.typeCode}, department {SAMPLE_CONTEXT.departmentCode}, division{" "}
                {SAMPLE_CONTEXT.divisionCode}. Previewing never takes a number.
              </p>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">{preview.error ?? "Enter a pattern."}</p>
          )}
        </CalmCard>
        {validation.errors.length > 0 ? (
          <div role="alert" className="space-y-1 rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">
            {validation.errors.map((error) => (
              <p key={error} className="flex gap-2">
                <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
                {error}
              </p>
            ))}
          </div>
        ) : (
          <p className="flex items-center gap-2 text-sm text-success">
            <CheckCircle2 className="size-4" aria-hidden />
            No duplicate or ambiguous references.
          </p>
        )}
        {validation.warnings.map((warning) => (
          <p key={warning} className="text-xs text-warning-ink">
            {warning}
          </p>
        ))}
      </aside>
    </form>
  );
}

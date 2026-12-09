"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { ChevronDown, Hash, Save } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { CalmCard } from "@/src/components/record/detail";
import { RemoveRecordButton } from "@/src/modules/admin/components/remove-record-button";
import { submitKeepingValues } from "@/src/lib/use-keep-values-form-action";
import {
  FY_FORMATS,
  NUMBERING_SCOPES,
  SAMPLE_CONTEXT,
  localDateIn,
  periodKeyFor,
  previewScheme,
  validateScheme,
  type FyFormat,
} from "@/src/modules/numbering/lib/numbering-format";
import {
  FY_FORMAT_EXAMPLES,
  SEPARATORS,
  SPLIT_BY_LABELS,
  coerceSplitBy,
  YEAR_STYLES,
  YEAR_STYLE_LABELS,
  simpleFormatToConfig,
  type SimpleFormat,
} from "@/src/modules/numbering/lib/simple-format";
import { setupReferenceTypeAction, type TypeSetupState } from "@/src/modules/registry/actions/registry-config-actions";
import { AREA, CONTROL, ERROR, HINT, LABEL, useToastAction } from "@/src/modules/registry/components/ui";
import {
  CONFIDENTIALITY_LABELS,
  CONFIDENTIALITY_LEVELS,
  ISSUER_MODES,
  ISSUER_MODE_LABELS,
  RECORD_KINDS,
  RECORD_KIND_LABELS,
  coerceRecordKind,
  TRACKING_MODES,
  TRACKING_MODE_HINTS,
  TRACKING_MODE_LABELS,
  type TrackingMode,
} from "@/src/modules/registry/lib/registry-rules";

const IDLE: TypeSetupState = { status: "idle", message: "" };
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

type Option = { id: string; name: string };

export type TypeSetupValues = {
  id: string;
  name: string;
  code: string;
  description: string;
  trackingMode: string;
  recordKind: string;
  issuerMode: string;
  descriptionRequired: boolean;
  defaultConfidentiality: string;
  defaultDestinationId: string;
  defaultCategoryId: string;
  issuingDepartmentIds: string[];
  isActive: boolean;
  sortOrder: number;
};

export type TypeNumberingValues = {
  /** own: numbers on its own; shared: uses another type's numbering; keep: a format only the numbering page can change. */
  mode: "own" | "shared" | "keep";
  format: SimpleFormat;
  sharedSequenceId: string;
  /** This type's numbering, when it has one. */
  sequenceId: string | null;
  issuedCount: number;
  /** Current-period counter for the organisation (as a string), for the preview. */
  lastValue: string | null;
  /** Pattern and next reference for "keep". */
  pattern: string | null;
  nextReference: string | null;
  /** Other types using the same numbering. */
  sharedWith: string[];
};

/** A row of pill-shaped radio buttons. */
function Choice<T extends string>({
  name,
  value,
  options,
  onChange,
  label,
}: {
  name: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
  label: string;
}) {
  return (
    <fieldset>
      <legend className={LABEL}>{label}</legend>
      <div className="mt-1.5 flex flex-wrap gap-2" role="radiogroup">
        {options.map((option) => (
          <label
            key={option.value}
            className={`cursor-pointer rounded-full border px-3 py-1.5 text-sm transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring ${
              value === option.value
                ? "border-primary bg-primary/10 font-medium text-primary"
                : "border-border bg-card hover:bg-muted"
            }`}
          >
            <input
              type="radio"
              name={name}
              value={option.value}
              checked={value === option.value}
              onChange={() => onChange(option.value)}
              className="sr-only"
            />
            {option.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/**
 * Settings → Registry → Add or edit a reference type. One form: what is
 * numbered, how its numbers look (a few choices with a live example), and
 * the last number issued by hand. The numbering behind it is created or
 * revised on save. Rarely needed settings sit under "More options".
 */
export function TypeSetupForm({
  values,
  numbering,
  sharable,
  destinations,
  categories,
  departments,
  timeZone,
  offKinds = [],
}: {
  values: TypeSetupValues;
  numbering: TypeNumberingValues;
  /** Numberings of other types that this one may share. */
  sharable: { id: string; label: string }[];
  destinations: Option[];
  categories: Option[];
  departments: Option[];
  timeZone: string;
  /** Kinds whose capability is switched off in Settings → Registry. */
  offKinds?: readonly string[];
}) {
  const router = useRouter();
  const [state, action, pending] = useToastAction(setupReferenceTypeAction, IDLE, (result) => {
    if (result.status === "success") router.push("/settings/registry");
  });
  const [code, setCode] = useState(values.code);
  const [mode, setMode] = useState(numbering.mode);
  const [format, setFormat] = useState<SimpleFormat>(numbering.format);
  const [lastIssued, setLastIssued] = useState("");
  const [nextNumber, setNextNumber] = useState("");
  const editing = Boolean(values.id && numbering.sequenceId);
  const [showMore, setShowMore] = useState(false);
  const [mode2, setMode2] = useState(values.trackingMode || "NUMBERING_ONLY");
  const [recordKind, setRecordKind] = useState(coerceRecordKind(values.recordKind));
  const [issuer, setIssuer] = useState(values.issuerMode === "EXTERNAL" ? "EXTERNAL" : "INTERNAL");
  const set = <K extends keyof SimpleFormat>(key: K, value: SimpleFormat[K]) => setFormat((current) => ({ ...current, [key]: value }));
  const errorFor = (field: string) => (state.status === "error" && state.field === field ? state.message : null);

  const initialConfig = useMemo(() => simpleFormatToConfig(numbering.format), [numbering.format]);
  const config = useMemo(() => {
    const built = simpleFormatToConfig(format);
    if (!built.prefix) built.prefix = code.trim().toUpperCase() || "BN";
    return built;
  }, [format, code]);
  const changed = numbering.sequenceId !== null && JSON.stringify(config) !== JSON.stringify({ ...initialConfig, prefix: initialConfig.prefix || config.prefix });
  const validation = useMemo(() => validateScheme(config), [config]);
  const preview = useMemo(() => {
    const date = localDateIn(new Date(), timeZone);
    const typed = /^[1-9]\d{0,14}$/.test(nextNumber)
      ? BigInt(nextNumber) - BigInt(1)
      : /^\d{1,15}$/.test(lastIssued)
        ? BigInt(lastIssued)
        : null;
    // The counter carries on when the period stays the same (e.g. a
    // separator change); a different restart rule starts a new count.
    const samePeriod = periodKeyFor(date, config) === periodKeyFor(date, initialConfig);
    const last = typed ?? (numbering.lastValue && samePeriod && config.scope === "ORGANISATION" ? BigInt(numbering.lastValue) : null);
    return previewScheme(config, last, { ...SAMPLE_CONTEXT, date, typeCode: code || "BN" }, 2);
  }, [config, initialConfig, lastIssued, nextNumber, numbering.lastValue, code, timeZone]);

  return (
    <form onSubmit={submitKeepingValues(action)} className="space-y-5">
      {values.id ? <input type="hidden" name="id" value={values.id} /> : null}
      <input type="hidden" name="numberingMode" value={mode} />
      <input type="hidden" name="issuerMode" value={issuer} />

      <CalmCard title="1. What do you number?">
        <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_12rem]">
          <label className={LABEL}>
            Name
            <Input name="name" defaultValue={values.name} required maxLength={80} className="mt-1.5" placeholder="e.g. Board Note" />
            {errorFor("name") ? <span className={ERROR}>{errorFor("name")}</span> : null}
          </label>
          <label className={LABEL}>
            Short code
            <Input
              name="code"
              value={code}
              onChange={(event) => setCode(event.target.value.toUpperCase())}
              required
              maxLength={20}
              className="mt-1.5 font-mono uppercase"
              placeholder="e.g. BN"
            />
            <span className={HINT}>Letters or digits. Used in the number.</span>
            {errorFor("code") ? <span className={ERROR}>{errorFor("code")}</span> : null}
          </label>
          <label className={`${LABEL} sm:col-span-2`}>
            Description <span className="font-normal text-muted-foreground">(optional)</span>
            <Textarea
              name="description"
              defaultValue={values.description}
              rows={2}
              maxLength={500}
              className={AREA}
              placeholder="e.g. Notes submitted to the Board of Directors for a decision"
            />
          </label>
          <label className={`${LABEL} sm:col-span-2`}>
            What these references are
            <select
              name="recordKind"
              value={recordKind}
              onChange={(event) => setRecordKind(coerceRecordKind(event.target.value))}
              className={`${CONTROL} max-w-md`}
            >
              {RECORD_KINDS.filter((kind) => kind === recordKind || !offKinds.includes(kind)).map((kind) => (
                <option key={kind} value={kind}>
                  {RECORD_KIND_LABELS[kind].label}
                </option>
              ))}
            </select>
            <span className={HINT}>{RECORD_KIND_LABELS[recordKind].hint}</span>
          </label>
          <div className="sm:col-span-2">
            <Choice
              name="_issuerMode"
              label="Who issues the number"
              value={issuer}
              onChange={(next) => setIssuer(next === "EXTERNAL" ? "EXTERNAL" : "INTERNAL")}
              options={ISSUER_MODES.map((option) => ({ value: option, label: ISSUER_MODE_LABELS[option] }))}
            />
            {issuer === "EXTERNAL" ? (
              <span className={HINT}>
                Numbers are typed in exactly as the authority issued them (Register existing), and checked for duplicates per
                authority. Nothing is generated.
              </span>
            ) : null}
          </div>
        </div>
      </CalmCard>

      <CalmCard title="2. How do the numbers look?">
        {issuer === "EXTERNAL" ? (
          <p className="text-sm text-muted-foreground">
            Not needed: another authority issues these numbers.
          </p>
        ) : mode === "keep" ? (
          <div className="space-y-3 text-sm">
            <p>
              Format in use: <span className="font-mono">{numbering.pattern}</span>. Next reference:{" "}
              <span className="font-mono font-semibold">{numbering.nextReference ?? "—"}</span>
            </p>
            <p className="text-muted-foreground">
              This format uses options that are only on the numbering page.{" "}
              {numbering.sequenceId ? (
                <Link href={`/settings/registry/sequences/${numbering.sequenceId}`} className="text-primary underline">
                  Change it there
                </Link>
              ) : null}
              .
            </p>
          </div>
        ) : (
          <div className="space-y-5">
            {sharable.length > 0 ? (
              <Choice
                name="_numberingMode"
                label="Numbering"
                value={mode}
                onChange={setMode}
                options={[
                  { value: "own", label: "Numbers of its own" },
                  { value: "shared", label: "Share another type's numbers" },
                ]}
              />
            ) : null}

            {mode === "shared" ? (
              <label className={`${LABEL} max-w-md`}>
                Use the same numbers as
                <select name="sharedSequenceId" defaultValue={numbering.sharedSequenceId} className={CONTROL}>
                  <option value="">Choose a type…</option>
                  {sharable.map((option) => (
                    <option key={option.id} value={option.id}>
                      {option.label}
                    </option>
                  ))}
                </select>
                <span className={HINT}>Both types take the next number from one counter, e.g. notes and addenda.</span>
                {errorFor("sharedSequenceId") ? <span className={ERROR}>{errorFor("sharedSequenceId")}</span> : null}
              </label>
            ) : (
              <>
                {numbering.sharedWith.length > 0 ? (
                  <p className="rounded-lg bg-muted px-3 py-2 text-sm">
                    These numbers are shared with {numbering.sharedWith.join(", ")}. Changing them here gives this type
                    numbers of its own, starting again at 001.
                  </p>
                ) : null}
                <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_18rem]">
                  <div className="space-y-5">
                    <label className={`${LABEL} max-w-xs`}>
                      Starts with
                      <Input
                        name="startsWith"
                        value={format.startsWith}
                        onChange={(event) => set("startsWith", event.target.value.toUpperCase())}
                        maxLength={20}
                        className="mt-1.5 font-mono uppercase"
                        placeholder={code ? `e.g. ${code}` : "e.g. BN"}
                      />
                      <span className={HINT}>Leave empty to use the short code.</span>
                    </label>
                    <div>
                      <Choice
                        name="year"
                        label="Year in the number"
                        value={format.year}
                        onChange={(value) => set("year", value)}
                        options={YEAR_STYLES.map((style) => ({ value: style, label: YEAR_STYLE_LABELS[style].label }))}
                      />
                      <span className={HINT}>{YEAR_STYLE_LABELS[format.year].hint}.</span>
                    </div>
                    {format.year === "FINANCIAL" ? (
                      <div className="grid max-w-md gap-4 sm:grid-cols-2">
                        <label className={LABEL}>
                          Financial year starts in
                          <select
                            name="fyStartMonth"
                            value={format.fyStartMonth}
                            onChange={(event) => set("fyStartMonth", Number(event.target.value))}
                            className={CONTROL}
                          >
                            {MONTHS.map((month, index) => (
                              <option key={month} value={index + 1}>
                                {month}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className={LABEL}>
                          Written as
                          <select
                            name="fyFormat"
                            value={format.fyFormat}
                            onChange={(event) => set("fyFormat", event.target.value as FyFormat)}
                            className={CONTROL}
                          >
                            {FY_FORMATS.map((option) => (
                              <option key={option} value={option}>
                                {FY_FORMAT_EXAMPLES[option]}
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>
                    ) : (
                      <>
                        <input type="hidden" name="fyStartMonth" value={format.fyStartMonth} />
                        <input type="hidden" name="fyFormat" value={format.fyFormat} />
                      </>
                    )}
                    <div className="flex flex-wrap gap-6">
                      <Choice
                        name="digits"
                        label="Digits"
                        value={String(format.digits)}
                        onChange={(value) => set("digits", Number(value))}
                        options={["2", "3", "4", "5"].map((value) => ({ value, label: "0".repeat(Number(value) - 1) + "1" }))}
                      />
                      <Choice
                        name="separator"
                        label="Between parts"
                        value={format.separator}
                        onChange={(value) => set("separator", value)}
                        options={SEPARATORS.map((value) => ({ value, label: value }))}
                      />
                    </div>
                    <label className={`${LABEL} max-w-md`}>
                      Who keeps their own numbers
                      <select
                        name="splitBy"
                        className={CONTROL}
                        value={format.splitBy}
                        onChange={(event) => set("splitBy", coerceSplitBy(event.target.value))}
                      >
                        {NUMBERING_SCOPES.map((scope) => (
                          <option key={scope} value={scope}>
                            {SPLIT_BY_LABELS[scope].label}
                          </option>
                        ))}
                      </select>
                      <span className={HINT}>
                        {format.splitBy === "ORGANISATION"
                          ? "Everyone takes the next number from the same run."
                          : `Adds the code to the reference, e.g. ${SPLIT_BY_LABELS[format.splitBy].example}.`}
                      </span>
                    </label>
                    <details className="text-sm" open={Boolean(format.custom)}>
                      <summary className="cursor-pointer text-muted-foreground">Type the format yourself (advanced)</summary>
                      <div className="mt-3 space-y-2">
                        <label className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            name="useCustom"
                            checked={format.custom !== null}
                            onChange={(event) => set("custom", event.target.checked ? config.pattern : null)}
                          />
                          Use my own format
                        </label>
                        {format.custom !== null ? (
                          <label className={LABEL}>
                            Format
                            <Input
                              name="customPattern"
                              value={format.custom}
                              onChange={(event) => set("custom", event.target.value)}
                              maxLength={80}
                              className="mt-1.5 font-mono"
                              placeholder="e.g. TURHC/{PREFIX}/{YYYY}/{SEQ}"
                            />
                            <span className={HINT}>
                              Parts: {"{PREFIX}"} start, {"{YYYY}"} year, {"{FY}"} financial year, {"{DEPT}"} department,{" "}
                              {"{SEQ}"} running number. Any other letters are kept as typed.
                            </span>
                          </label>
                        ) : null}
                      </div>
                    </details>
                  </div>

                  <aside className="h-fit rounded-xl border border-dashed border-border-strong bg-muted/40 p-4" aria-live="polite">
                    <p className="flex items-center gap-1.5 text-xs font-medium tracking-wide text-muted-foreground uppercase">
                      <Hash className="size-3.5" aria-hidden />
                      Next reference will be
                    </p>
                    <p className="mt-2 font-mono text-xl font-semibold break-all text-heading" data-testid="type-format-preview">
                      {validation.errors.length === 0 && preview.next ? preview.next : "—"}
                    </p>
                    {validation.errors.length === 0 && preview.following[0] ? (
                      <p className="mt-1 font-mono text-xs text-muted-foreground">then {preview.following[0]}</p>
                    ) : null}
                    {format.splitBy !== "ORGANISATION" ? (
                      <p className="mt-2 text-xs text-muted-foreground">
                        {format.splitBy === "DEPARTMENT"
                          ? "HR is shown as an example department."
                          : format.splitBy === "LOCATION"
                            ? "HQ is shown as an example location."
                            : format.splitBy === "BRANCH"
                              ? "MAIN is shown as an example branch."
                              : "PRJ01 is shown as an example project."}
                      </p>
                    ) : null}
                    {validation.errors.map((error) => (
                      <p key={error} role="alert" className="mt-2 text-xs text-destructive">
                        {error}
                      </p>
                    ))}
                    {errorFor("format") ? <p className="mt-2 text-xs text-destructive">{errorFor("format")}</p> : null}
                  </aside>
                </div>
              </>
            )}
          </div>
        )}

        {mode !== "shared" && format.splitBy === "ORGANISATION" && editing ? (
          <label className={`${LABEL} mt-5 max-w-md`}>
            Next number <span className="font-normal text-muted-foreground">(optional)</span>
            <Input
              name="nextNumber"
              value={nextNumber}
              onChange={(event) => setNextNumber(event.target.value.replace(/\D/g, ""))}
              inputMode="numeric"
              maxLength={15}
              className="mt-1.5"
              placeholder={`Now ${numbering.lastValue ? (BigInt(numbering.lastValue) + BigInt(1)).toString() : "1"}; e.g. 1 to start again`}
            />
            <span className={HINT}>
              Leave empty to carry on as now. Enter 1 to start numbering again, or any number to jump to it. Numbers
              still in the register are skipped, so nothing is issued twice.
            </span>
            {errorFor("lastIssued") ? <span className={ERROR}>{errorFor("lastIssued")}</span> : null}
          </label>
        ) : mode !== "shared" && format.splitBy === "ORGANISATION" ? (
          <label className={`${LABEL} mt-5 max-w-md`}>
            Last number already issued by hand <span className="font-normal text-muted-foreground">(optional)</span>
            <Input
              name="lastIssued"
              value={lastIssued}
              onChange={(event) => setLastIssued(event.target.value.replace(/\D/g, ""))}
              inputMode="numeric"
              maxLength={15}
              className="mt-1.5"
              placeholder="e.g. 48"
            />
            <span className={HINT}>
              Only if you are continuing a paper or spreadsheet register: if the last one was …/048, enter 48 and the
              next will be …/049. Leave empty to start at 1.
            </span>
            {errorFor("lastIssued") ? <span className={ERROR}>{errorFor("lastIssued")}</span> : null}
          </label>
        ) : null}

        {mode === "own" && changed && numbering.issuedCount > 0 ? (
          <label className="mt-5 flex items-start gap-2 rounded-lg border border-warning/50 bg-warning/10 p-3 text-sm">
            <input type="checkbox" name="confirmChange" className="mt-1" />
            <span>
              From today, new references use this format. The {numbering.issuedCount} reference
              {numbering.issuedCount === 1 ? "" : "s"} already issued keep their numbers.
              {errorFor("confirmChange") ? <span className={ERROR}>{errorFor("confirmChange")}</span> : null}
            </span>
          </label>
        ) : null}
      </CalmCard>

      <div>
        <button
          type="button"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-primary"
          aria-expanded={showMore}
          onClick={() => setShowMore((value) => !value)}
        >
          <ChevronDown className={`size-4 transition-transform ${showMore ? "rotate-180" : ""}`} aria-hidden />
          More options
          <span className="font-normal text-muted-foreground">(tracking, defaults, who may issue)</span>
        </button>
      </div>

      {/* Kept mounted (hidden) so the values still submit. */}
      <div hidden={!showMore}>
        <CalmCard title="More options">
          <div className="grid gap-4 sm:grid-cols-2">
            <label className={LABEL}>
              After the number is issued
              <select name="trackingMode" value={mode2} onChange={(event) => setMode2(event.target.value)} className={CONTROL}>
                {TRACKING_MODES.map((option) => (
                  <option key={option} value={option}>
                    {TRACKING_MODE_LABELS[option]}
                  </option>
                ))}
              </select>
              <span className={HINT}>{TRACKING_MODE_HINTS[mode2 as TrackingMode]}</span>
            </label>
            <label className={LABEL}>
              Confidentiality
              <select name="defaultConfidentiality" defaultValue={values.defaultConfidentiality} className={CONTROL}>
                {CONFIDENTIALITY_LEVELS.map((level) => (
                  <option key={level} value={level}>
                    {CONFIDENTIALITY_LABELS[level]}
                  </option>
                ))}
              </select>
              <span className={HINT}>Confidential references are seen only by people allowed to see them.</span>
            </label>
            <label className={LABEL}>
              Usually sent to
              <select name="defaultDestinationId" defaultValue={values.defaultDestinationId} className={CONTROL}>
                <option value="">No default</option>
                {destinations.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.name}
                  </option>
                ))}
              </select>
            </label>
            <label className={LABEL}>
              Usual category
              <select name="defaultCategoryId" defaultValue={values.defaultCategoryId} className={CONTROL}>
                <option value="">No default</option>
                {categories.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.name}
                  </option>
                ))}
              </select>
            </label>
            <label className={LABEL}>
              Order in lists
              <Input name="sortOrder" type="number" defaultValue={values.sortOrder} className="mt-1.5" placeholder="0" />
              <span className={HINT}>Lower numbers come first.</span>
            </label>
            <label className="flex items-center gap-2 self-end pb-2 text-sm">
              <input type="checkbox" name="descriptionRequired" defaultChecked={values.descriptionRequired} />
              A description is required
            </label>
          </div>
          <fieldset className="mt-5 space-y-2">
            <legend className={LABEL}>Only these departments may issue it</legend>
            <p className="text-xs text-muted-foreground">Leave all unticked to let anyone who generates references issue it.</p>
            <div className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
              {departments.map((department) => (
                <label key={department.id} className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    name="issuingDepartmentIds"
                    value={department.id}
                    defaultChecked={values.issuingDepartmentIds.includes(department.id)}
                  />
                  {department.name}
                </label>
              ))}
            </div>
          </fieldset>
        </CalmCard>
      </div>

      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" name="isActive" defaultChecked={values.isActive} className="mt-1" />
        <span>
          Ready to use
          <span className={HINT}>People can generate {values.name || "this type"} references once the Registry is on.</span>
        </span>
      </label>

      {state.status === "error" && !state.field ? (
        <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/5 px-3 py-2.5 text-sm text-destructive">
          {state.message}
        </p>
      ) : null}
      <div className="flex gap-2">
        <Button type="submit" disabled={pending || (mode === "own" && validation.errors.length > 0)}>
          <Save />
          {pending ? "Saving…" : "Save"}
        </Button>
        <Button type="button" variant="outline" onClick={() => router.push("/settings/registry")}>
          Cancel
        </Button>
        {values.id ? (
          <RemoveRecordButton kind="registryReferenceType" id={values.id} name={values.name} size="default" redirectTo="/settings/registry" />
        ) : null}
      </div>
    </form>
  );
}

"use client";

import Link from "next/link";
import { startTransition, useEffect, useMemo, useState } from "react";
import { AlertTriangle, BadgeCheck, BookmarkPlus, ChevronDown, Layers, RotateCcw, ScrollText } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { CalmCard } from "@/src/components/record/detail";
import { submitKeepingValues } from "@/src/lib/use-keep-values-form-action";
import { useUnsavedFormWarning } from "@/src/lib/use-unsaved-changes";
import {
  checkDuplicateAction,
  issueBatchAction,
  registerReferenceAction,
  type LifecycleState,
} from "@/src/modules/registry/actions/registry-lifecycle-actions";
import { CopyReferenceButton } from "@/src/modules/registry/components/copy-reference";
import { AREA, CONTROL, ERROR, HINT, LABEL, useToastAction } from "@/src/modules/registry/components/ui";
import {
  CONFIDENTIALITY_LABELS,
  CONFIDENTIALITY_LEVELS,
  DESCRIPTION_MAX,
  MAX_BATCH,
  MAX_RESERVATION_DAYS,
  REFERENCE_SOURCE_HINTS,
  REFERENCE_SOURCE_LABELS,
  SUBJECT_MAX,
} from "@/src/modules/registry/lib/registry-rules";

type Option = { id: string; name: string };
export type RegisterFormType = Option & {
  issuerMode: string;
  defaultDestinationId: string | null;
  defaultConfidentiality: string;
};

const IDLE: LifecycleState = { status: "idle", message: "" };
const newKey = () => crypto.randomUUID().replaceAll("-", "");

type Source = "MANUAL" | "EXTERNAL" | "HISTORICAL";

/**
 * Register a number that was not generated here: an existing internal
 * number, an official number issued by another authority, or an entry from
 * an earlier register. The live check warns about duplicates in the chosen
 * namespace before submitting; the database enforces it either way.
 */
export function RegisterReferenceForm(props: {
  types: RegisterFormType[];
  authorities: Option[];
  departments: Option[];
  initialTypeId: string | null;
  viewerDepartmentId: string | null;
}) {
  const [round, setRound] = useState(0);
  return <RegisterRound key={round} {...props} onAnother={() => setRound((value) => value + 1)} />;
}

function RegisterRound({
  types,
  authorities,
  departments,
  initialTypeId,
  viewerDepartmentId,
  onAnother,
}: {
  types: RegisterFormType[];
  authorities: Option[];
  departments: Option[];
  initialTypeId: string | null;
  viewerDepartmentId: string | null;
  onAnother: () => void;
}) {
  const [idempotencyKey] = useState(newKey);
  const [typeId, setTypeId] = useState(initialTypeId ?? types[0]?.id ?? "");
  const type = useMemo(() => types.find((candidate) => candidate.id === typeId) ?? null, [types, typeId]);
  const [chosenSource, setSource] = useState<Source>(type?.issuerMode === "EXTERNAL" ? "EXTERNAL" : "MANUAL");
  const source: Source = type?.issuerMode === "EXTERNAL" ? "EXTERNAL" : chosenSource;
  const [authorityId, setAuthorityId] = useState(type?.defaultDestinationId ?? "");
  const [number, setNumber] = useState("");
  const [duplicate, setDuplicate] = useState<{ message: string; existingId: string | null } | null>(null);
  const [showMore, setShowMore] = useState(false);
  const [state, formAction, pending] = useToastAction(registerReferenceAction, IDLE);
  // Success swaps the form for the issued reference, which ends the warning.
  const [formElement, setFormElement] = useState<HTMLFormElement | null>(null);
  const unsavedDialog = useUnsavedFormWarning(formElement);

  const effectiveAuthority = source === "EXTERNAL" ? authorityId : "";
  useEffect(() => {
    let cancelled = false;
    const value = number.trim();
    if (!value || (source === "EXTERNAL" && !effectiveAuthority)) return;
    const timer = setTimeout(() => {
      startTransition(async () => {
        const check = await checkDuplicateAction(value, effectiveAuthority || null);
        if (!cancelled) setDuplicate(check.taken ? { message: check.message ?? "Already registered.", existingId: check.existingId } : null);
      });
    }, 350);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [number, effectiveAuthority, source]);
  const shownDuplicate = number.trim() ? duplicate : null;

  if (state.status === "success" && state.reference && state.recordId) {
    return (
      <CalmCard icon={BadgeCheck} title="Reference registered">
        <div className="space-y-4" role="status" aria-live="polite">
          <p className="font-mono text-2xl font-semibold tracking-tight text-heading" data-testid="registered-reference">
            {state.reference}
          </p>
          <p className="text-sm text-muted-foreground">
            {source === "EXTERNAL"
              ? "Recorded under the issuing authority. Your organisation is not shown as its issuer, and no counter moved."
              : "Recorded in the register. Generated numbers will skip it."}
          </p>
          <div className="flex flex-wrap gap-2">
            <CopyReferenceButton reference={state.reference} variant="default" />
            <Button variant="outline" size="sm" nativeButton={false} render={<Link href={`/registry/${state.recordId}`} />}>
              View record
            </Button>
            <Button variant="ghost" size="sm" type="button" onClick={onAnother}>
              <RotateCcw />
              Register another
            </Button>
          </div>
        </div>
      </CalmCard>
    );
  }

  if (types.length === 0) {
    return (
      <CalmCard icon={ScrollText} title="No reference types you can register">
        <p className="text-sm text-muted-foreground">Ask a Registry administrator for the Register references permission, or to set up a reference type.</p>
      </CalmCard>
    );
  }

  const errors = state.status === "invalid" ? state.fieldErrors ?? {} : {};
  return (
    <form ref={setFormElement} onSubmit={submitKeepingValues(formAction)} className="space-y-5" noValidate>
      {unsavedDialog}
      <input type="hidden" name="idempotencyKey" value={idempotencyKey} />
      <input type="hidden" name="source" value={source} />
      <CalmCard icon={ScrollText} title="Existing reference">
        <div className="space-y-4">
          <label className={LABEL}>
            Reference type
            <select
              name="referenceTypeId"
              className={CONTROL}
              value={typeId}
              onChange={(event) => {
                const next = types.find((candidate) => candidate.id === event.target.value);
                setTypeId(event.target.value);
                setAuthorityId(next?.defaultDestinationId ?? "");
                if (next?.issuerMode === "EXTERNAL") setSource("EXTERNAL");
              }}
            >
              {types.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.name}
                </option>
              ))}
            </select>
          </label>

          <fieldset>
            <legend className={LABEL}>Where did this number come from?</legend>
            <div className="mt-2 grid gap-2 sm:grid-cols-3">
              {(["MANUAL", "EXTERNAL", "HISTORICAL"] as const).map((option) => {
                const disabled = type?.issuerMode === "EXTERNAL" && option !== "EXTERNAL";
                return (
                  <label
                    key={option}
                    className={`flex cursor-pointer flex-col gap-1 rounded-xl border p-3 text-sm transition-colors has-[:checked]:border-primary has-[:checked]:bg-primary/5 ${disabled ? "cursor-not-allowed opacity-50" : ""}`}
                  >
                    <span className="flex items-center gap-2 font-medium">
                      <input
                        type="radio"
                        name="sourceChoice"
                        value={option}
                        checked={source === option}
                        disabled={disabled}
                        onChange={() => setSource(option)}
                      />
                      {REFERENCE_SOURCE_LABELS[option]}
                    </span>
                    <span className="text-xs text-muted-foreground">{REFERENCE_SOURCE_HINTS[option]}</span>
                  </label>
                );
              })}
            </div>
            {errors.source ? <span className={ERROR}>{errors.source}</span> : null}
          </fieldset>

          <div className="grid gap-4 md:grid-cols-2">
            {source === "EXTERNAL" ? (
              <label className={LABEL}>
                Issuing authority
                <select
                  name="issuingAuthorityId"
                  className={CONTROL}
                  value={authorityId}
                  onChange={(event) => setAuthorityId(event.target.value)}
                  aria-invalid={Boolean(errors.issuingAuthorityId)}
                >
                  <option value="">Choose who issued it</option>
                  {authorities.map((option) => (
                    <option key={option.id} value={option.id}>
                      {option.name}
                    </option>
                  ))}
                </select>
                {errors.issuingAuthorityId ? <span className={ERROR}>{errors.issuingAuthorityId}</span> : null}
              </label>
            ) : null}
            <label className={LABEL}>
              Reference number
              <Input
                name="referenceNumber"
                className="mt-1.5 font-mono"
                maxLength={80}
                autoComplete="off"
                value={number}
                onChange={(event) => setNumber(event.target.value)}
                placeholder={source === "EXTERNAL" ? "e.g. ECM-228/2026" : "e.g. HR/CON/2025/0042"}
                aria-invalid={Boolean(errors.referenceNumber || shownDuplicate)}
                aria-describedby="duplicate-note"
              />
              <span className={HINT}>Type it exactly as it appears on the document; it is shown as typed.</span>
              {errors.referenceNumber ? <span className={ERROR}>{errors.referenceNumber}</span> : null}
            </label>
          </div>
          <div id="duplicate-note" aria-live="polite">
            {shownDuplicate ? (
              <p className="flex items-start gap-2 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-sm">
                <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
                <span>
                  {shownDuplicate.message}
                  {shownDuplicate.existingId ? (
                    <>
                      {" "}
                      <Link className="font-medium text-primary underline-offset-2 hover:underline" href={`/registry/${shownDuplicate.existingId}`}>
                        Open it
                      </Link>{" "}
                      and link to it instead of registering it twice.
                    </>
                  ) : null}
                </span>
              </p>
            ) : null}
          </div>

          <label className={LABEL}>
            Subject
            <Input name="subject" className="mt-1.5" maxLength={SUBJECT_MAX} autoComplete="off" placeholder="e.g. Approval of the 2027 staff establishment" aria-invalid={Boolean(errors.subject)} />
            {errors.subject ? <span className={ERROR}>{errors.subject}</span> : null}
          </label>
          <div className="grid gap-4 md:grid-cols-2">
            <label className={LABEL}>
              Document date{source === "HISTORICAL" ? null : <span className="font-normal text-muted-foreground"> (optional)</span>}
              <Input name="recordDate" type="date" className="mt-1.5" />
              <span className={HINT}>Leave blank if the date is not known — nothing is invented.</span>
            </label>
            <label className={LABEL}>
              Department
              <select name="departmentId" className={CONTROL} defaultValue={viewerDepartmentId ?? ""}>
                <option value="">Not recorded</option>
                {departments.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>
      </CalmCard>

      <button
        type="button"
        className="inline-flex items-center gap-1.5 text-sm font-medium text-primary"
        aria-expanded={showMore}
        onClick={() => setShowMore((value) => !value)}
      >
        <ChevronDown className={`size-4 transition-transform ${showMore ? "rotate-180" : ""}`} aria-hidden />
        More details
      </button>
      <div hidden={!showMore}>
        <CalmCard title="More details">
          <div className="grid gap-4 sm:grid-cols-2">
            <label className={`${LABEL} sm:col-span-2`}>
              Description <span className="font-normal text-muted-foreground">(optional)</span>
              <Textarea name="description" className={AREA} rows={3} maxLength={DESCRIPTION_MAX} />
            </label>
            <label className={LABEL}>
              Confidentiality
              <select name="confidentiality" className={CONTROL} defaultValue={type?.defaultConfidentiality ?? "NORMAL"} key={`k-${typeId}`}>
                {CONFIDENTIALITY_LEVELS.map((level) => (
                  <option key={level} value={level}>
                    {CONFIDENTIALITY_LABELS[level]}
                  </option>
                ))}
              </select>
            </label>
            <label className={LABEL}>
              Responsible officer
              <Input name="responsibleOfficer" className="mt-1.5" maxLength={120} autoComplete="off" />
            </label>
            <label className={`${LABEL} sm:col-span-2`}>
              Tags
              <Input name="tags" className="mt-1.5" maxLength={400} autoComplete="off" placeholder="Separate with commas" />
            </label>
          </div>
        </CalmCard>
      </div>

      {state.status === "error" || state.status === "duplicate" ? (
        <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/5 px-3 py-2.5 text-sm text-destructive">
          {state.message}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={pending || !typeId}>
          <BookmarkPlus />
          {pending ? "Registering…" : "Register reference"}
        </Button>
        <span className="text-xs text-muted-foreground">Registering never marks anything as approved.</span>
      </div>
    </form>
  );
}

/**
 * Several references at once, or reservations held for a few days (for a
 * Board paper still being drafted, say). All or none; a retry returns the
 * same numbers. Unused reservations lapse and their numbers are retired.
 */
type BatchProps = {
  types: Option[];
  departments: Option[];
  locations?: Option[];
  businessUnits?: Option[];
  scopeByTypeId: Record<string, string>;
  projectByTypeId?: Record<string, boolean>;
  viewerDepartmentId: string | null;
};

export function BatchReferenceForm(props: BatchProps) {
  const [round, setRound] = useState(0);
  return <BatchRound key={round} {...props} onAnother={() => setRound((value) => value + 1)} />;
}

function BatchRound({
  types,
  departments,
  locations = [],
  businessUnits = [],
  scopeByTypeId,
  projectByTypeId = {},
  viewerDepartmentId,
  onAnother,
}: BatchProps & { onAnother: () => void }) {
  const [idempotencyKey] = useState(newKey);
  const [mode, setMode] = useState<"reserve" | "issue">("reserve");
  const [typeId, setTypeId] = useState(types[0]?.id ?? "");
  const [state, formAction, pending] = useToastAction(issueBatchAction, IDLE);
  const scope = scopeByTypeId[typeId] ?? "ORGANISATION";

  if (state.status === "success" && state.references?.length) {
    return (
      <CalmCard icon={BadgeCheck} title={mode === "reserve" ? "References reserved" : "References issued"}>
        <div className="space-y-4" role="status" aria-live="polite">
          <ul className="grid gap-2 sm:grid-cols-2">
            {state.references.map((row) => (
              <li key={row.id} className="flex items-center justify-between gap-2 rounded-lg border px-3 py-2">
                <Link href={`/registry/${row.id}`} className="font-mono font-semibold text-heading hover:underline">
                  {row.reference}
                </Link>
                <CopyReferenceButton reference={row.reference} />
              </li>
            ))}
          </ul>
          {mode === "reserve" ? (
            <p className="text-sm text-muted-foreground">
              Open a reservation and choose <b>Use reservation</b> when the document is ready. Unused reservations lapse and their numbers are not reissued.
            </p>
          ) : null}
          <Button variant="ghost" size="sm" type="button" onClick={onAnother}>
            <RotateCcw />
            Start again
          </Button>
        </div>
      </CalmCard>
    );
  }
  if (types.length === 0) {
    return (
      <CalmCard icon={Layers} title="No reference types you can issue">
        <p className="text-sm text-muted-foreground">Ask a Registry administrator to allow your department to issue a reference type.</p>
      </CalmCard>
    );
  }
  return (
    <form onSubmit={submitKeepingValues(formAction)} className="space-y-5" noValidate>
      <input type="hidden" name="idempotencyKey" value={idempotencyKey} />
      <input type="hidden" name="mode" value={mode} />
      <CalmCard icon={Layers} title="Several references">
        <div className="space-y-4">
          <fieldset className="flex flex-wrap gap-4 text-sm">
            <legend className="sr-only">What to do</legend>
            <label className="inline-flex items-center gap-2">
              <input type="radio" checked={mode === "reserve"} onChange={() => setMode("reserve")} /> Reserve numbers for later
            </label>
            <label className="inline-flex items-center gap-2">
              <input type="radio" checked={mode === "issue"} onChange={() => setMode("issue")} /> Issue them now
            </label>
          </fieldset>
          <div className="grid gap-4 md:grid-cols-3">
            <label className={`${LABEL} md:col-span-2`}>
              Reference type
              <select name="referenceTypeId" className={CONTROL} value={typeId} onChange={(event) => setTypeId(event.target.value)}>
                {types.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.name}
                  </option>
                ))}
              </select>
            </label>
            <label className={LABEL}>
              How many
              <Input name="count" type="number" min={1} max={MAX_BATCH} defaultValue={mode === "reserve" ? 1 : 2} className="mt-1.5" />
            </label>
          </div>
          {mode === "reserve" ? (
            <label className={LABEL}>
              Hold for (days)
              <Input name="holdDays" type="number" min={1} max={MAX_RESERVATION_DAYS} defaultValue={14} className="mt-1.5 max-w-32" />
            </label>
          ) : null}
          <label className={LABEL}>
            Subject {mode === "reserve" ? <span className="font-normal text-muted-foreground">(optional until used)</span> : null}
            <Input name="subject" className="mt-1.5" maxLength={SUBJECT_MAX} autoComplete="off" />
          </label>
          <label className={LABEL}>
            Department{scope === "DEPARTMENT" ? null : <span className="font-normal text-muted-foreground"> (optional)</span>}
            <select name="departmentId" className={CONTROL} defaultValue={viewerDepartmentId ?? ""}>
              <option value="">{scope === "DEPARTMENT" ? "Choose the department" : "Not recorded"}</option>
              {departments.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.name}
                </option>
              ))}
            </select>
          </label>
          {scope === "LOCATION" ? (
            <label className={LABEL}>
              Location
              <select name="locationId" className={CONTROL} defaultValue="" required>
                <option value="">Choose the location</option>
                {locations.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.name}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          {scope === "BRANCH" ? (
            <label className={LABEL}>
              Branch
              <select name="businessUnitId" className={CONTROL} defaultValue="" required>
                <option value="">Choose the branch</option>
                {businessUnits.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.name}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          {scope === "PROJECT" || projectByTypeId[typeId] ? (
            <label className={LABEL}>
              Project code
              <Input
                name="projectCode"
                className="mt-1.5 max-w-48 uppercase"
                maxLength={20}
                required
                autoComplete="off"
                placeholder="e.g. PRJ01"
                pattern="[A-Za-z0-9][A-Za-z0-9-]*"
              />
            </label>
          ) : null}
          <input type="hidden" name="description" value="" />
          <input type="hidden" name="confidentiality" value="NORMAL" />
        </div>
      </CalmCard>
      {state.status === "error" || state.status === "invalid" ? (
        <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/5 px-3 py-2.5 text-sm text-destructive">
          {state.message}
        </p>
      ) : null}
      <Button type="submit" disabled={pending || !typeId}>
        <Layers />
        {pending ? "Working…" : mode === "reserve" ? "Reserve" : "Issue all"}
      </Button>
    </form>
  );
}

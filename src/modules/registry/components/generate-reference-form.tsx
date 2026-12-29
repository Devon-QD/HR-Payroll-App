"use client";

import Link from "next/link";
import { startTransition, useEffect, useMemo, useState } from "react";
import { BadgeCheck, ChevronDown, FilePlus2, Hash, Info, Pencil, RotateCcw } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { CalmCard } from "@/src/components/record/detail";
import {
  generateReferenceAction,
  previewReferenceAction,
  type GenerateState,
} from "@/src/modules/registry/actions/registry-actions";
import { KIND_CARD_TITLES, KindFields, type KindFieldOptions, type KindFieldValues } from "@/src/modules/registry/components/registry-kind-fields";
import { CopyReferenceButton } from "@/src/modules/registry/components/copy-reference";
import { submitKeepingValues } from "@/src/lib/use-keep-values-form-action";
import { AREA, CONTROL, ERROR, HINT, LABEL, useToastAction } from "@/src/modules/registry/components/ui";
import type { ReferencePreview } from "@/src/modules/registry/data/get-registry";
import {
  CONFIDENTIALITY_LABELS,
  CONFIDENTIALITY_LEVELS,
  DESCRIPTION_MAX,
  SUBJECT_MAX,
} from "@/src/modules/registry/lib/registry-rules";
import { UnsavedFormGuard } from "@/src/components/layout/form-save-bar";

type Option = { id: string; name: string };
export type GenerateFormType = Option & {
  code: string;
  description: string | null;
  descriptionRequired: boolean;
  defaultConfidentiality: string;
  defaultDestinationId: string | null;
  defaultCategoryId: string | null;
};

const INITIAL: GenerateState = { status: "idle", message: "" };

function newKey(): string {
  return crypto.randomUUID().replaceAll("-", "");
}

type FormProps = {
  types: GenerateFormType[];
  departments: Option[];
  destinations: Option[];
  categories: Option[];
  locations: Option[];
  businessUnits: Option[];
  /** ORGANISATION | DEPARTMENT | LOCATION | BRANCH, per type's current format. */
  scopeByTypeId: Record<string, string>;
  /** Types whose format uses {PROJECT}. */
  projectByTypeId?: Record<string, boolean>;
  /** What each type's records are (R3). */
  kindByTypeId?: Record<string, string>;
  kindOptions?: KindFieldOptions;
  /** Starting values for the kind details (e.g. the meeting when adding a decision from it). */
  kindDefaults?: KindFieldValues;
  initialTypeId: string | null;
  /** Subject and description filled in to start with (reordering stock). */
  starting?: { subject: string; description: string; reorder?: string } | null;
  viewerDepartmentId: string | null;
  /** Opened from a module page: the new reference is linked to this record. */
  link?: { targetType: string; targetId: string; label: string; typeLabel: string; returnTo: string | null } | null;
};

/**
 * Quick Generate: type, subject, description → Generate & Register. Other
 * particulars sit behind "More details" so routine issuing stays one short
 * form. The preview is read-only and labelled as not issued.
 *
 * Each round is a fresh mount: a new idempotency key (one per form, so a
 * double click or retry returns the same reference) and a clean result.
 */
export function GenerateReferenceForm(props: FormProps) {
  const [round, setRound] = useState({ count: 0, typeId: props.initialTypeId });
  return (
    <GenerateRound
      key={round.count}
      {...props}
      starting={round.count === 0 ? props.starting : null}
      initialTypeId={round.typeId}
      onAnother={(typeId) => setRound((current) => ({ count: current.count + 1, typeId }))}
    />
  );
}

function GenerateRound({
  types,
  departments,
  destinations,
  categories,
  locations,
  businessUnits,
  scopeByTypeId,
  projectByTypeId = {},
  kindByTypeId = {},
  kindOptions = { people: [], meetings: [], submissions: [] },
  kindDefaults = {},
  initialTypeId,
  viewerDepartmentId,
  link = null,
  starting = null,
  onAnother,
}: FormProps & { onAnother: (typeId: string) => void }) {
  const [projectCode, setProjectCode] = useState("");
  const [locationId, setLocationId] = useState("");
  const [businessUnitId, setBusinessUnitId] = useState("");
  const [idempotencyKey] = useState(newKey);
  const [typeId, setTypeId] = useState(initialTypeId ?? types[0]?.id ?? "");
  const [departmentId, setDepartmentId] = useState(viewerDepartmentId ?? "");
  const [showMore, setShowMore] = useState(false);
  const [loadedPreview, setPreview] = useState<ReferencePreview | null>(null);
  const [state, formAction, pending] = useToastAction(generateReferenceAction, INITIAL);
  const type = useMemo(() => types.find((candidate) => candidate.id === typeId) ?? null, [types, typeId]);

  useEffect(() => {
    let cancelled = false;
    if (!typeId) return;
    startTransition(async () => {
      const next = await previewReferenceAction(typeId, departmentId || null, {
        locationId: locationId || null,
        businessUnitId: businessUnitId || null,
        projectCode: projectCode || null,
      });
      if (!cancelled) setPreview(next);
    });
    return () => {
      cancelled = true;
    };
  }, [typeId, departmentId, locationId, businessUnitId, projectCode, state.reference]);
  const scope = scopeByTypeId[typeId] ?? "ORGANISATION";
  const needsProject = scope === "PROJECT" || Boolean(projectByTypeId[typeId]);
  const kind = kindByTypeId[typeId] ?? "GENERAL";
  const preview = typeId ? loadedPreview : null;

  if (state.status === "issued" && state.reference && state.recordId) {
    return (
      <CalmCard icon={BadgeCheck} title="Reference issued">
        <div className="space-y-4" role="status" aria-live="polite">
          <p
            className="font-mono text-2xl font-semibold tracking-tight text-heading sm:text-3xl"
            data-testid="issued-reference"
          >
            {state.reference}
          </p>
          <p className="text-sm text-muted-foreground">
            {state.repeated
              ? "This request had already been registered, so no second number was taken."
              : "The number is registered and will not be issued again. Use it on your document."}
          </p>
          <div className="flex flex-wrap gap-2">
            <CopyReferenceButton reference={state.reference} variant="default" />
            <Button variant="outline" size="sm" nativeButton={false} render={<Link href={`/registry/${state.recordId}`} />}>
              View record
            </Button>
            {link?.returnTo ? (
              <Button variant="outline" size="sm" nativeButton={false} render={<Link href={link.returnTo} />}>
                Back to {link.label}
              </Button>
            ) : null}
            <Button
              variant="outline"
              size="sm"
              nativeButton={false}
              render={<Link href={`/registry/${state.recordId}/edit`} />}
            >
              <Pencil />
              Add details
            </Button>
            <Button
              variant="ghost"
              size="sm"
              type="button"
              onClick={() => onAnother(typeId)}
            >
              <RotateCcw />
              Generate another
            </Button>
          </div>
        </div>
      </CalmCard>
    );
  }

  const errors: Record<string, string | undefined> = state.status === "invalid" ? state.fieldErrors ?? {} : {};

  if (types.length === 0) {
    return (
      <CalmCard icon={Info} title="No reference types you can issue">
        <p className="text-sm text-muted-foreground">
          Ask a Registry administrator to set up a reference type with a numbering sequence, or to allow your
          department to issue it.
        </p>
      </CalmCard>
    );
  }

  return (
    <form onSubmit={submitKeepingValues(formAction)} className="space-y-5" noValidate>
      <UnsavedFormGuard state={state} />
      <input type="hidden" name="idempotencyKey" value={idempotencyKey} />
      {starting?.reorder ? <input type="hidden" name="reorder" value={starting.reorder} /> : null}
      {link ? (
        <>
          <input type="hidden" name="linkTargetType" value={link.targetType} />
          <input type="hidden" name="linkTargetId" value={link.targetId} />
          {link.returnTo ? <input type="hidden" name="returnTo" value={link.returnTo} /> : null}
          <p className="rounded-lg border bg-muted/30 px-3 py-2 text-sm" data-testid="generate-link-target">
            The new reference will be linked to {link.typeLabel.toLowerCase()} <strong>{link.label}</strong>.
          </p>
        </>
      ) : null}
      <CalmCard icon={FilePlus2} title="Reference">
        <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,16rem)]">
          <div className="space-y-4">
            <label className={LABEL}>
              Reference type
              <select
                name="referenceTypeId"
                className={CONTROL}
                value={typeId}
                onChange={(event) => setTypeId(event.target.value)}
                aria-invalid={Boolean(errors.referenceTypeId)}
                required
              >
                {types.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.name}
                  </option>
                ))}
              </select>
              {type?.description ? <span className={HINT}>{type.description}</span> : null}
              {errors.referenceTypeId ? <span className={ERROR}>{errors.referenceTypeId}</span> : null}
            </label>
            <label className={LABEL}>
              Subject
              <Input
                name="subject"
                defaultValue={starting?.subject}
                className="mt-1.5"
                maxLength={SUBJECT_MAX}
                required
                autoComplete="off"
                placeholder="e.g. Proposal to revise the staff travel allowance"
                aria-invalid={Boolean(errors.subject)}
              />
              {errors.subject ? <span className={ERROR}>{errors.subject}</span> : null}
            </label>
            <label className={LABEL}>
              Description{type?.descriptionRequired === false ? <span className="font-normal text-muted-foreground"> (optional)</span> : null}
              <Textarea
                name="description"
                defaultValue={starting?.description}
                className={AREA}
                rows={4}
                maxLength={DESCRIPTION_MAX}
                required={type?.descriptionRequired !== false}
                placeholder="What the document is about, in one or two sentences"
                aria-invalid={Boolean(errors.description)}
              />
              {errors.description ? <span className={ERROR}>{errors.description}</span> : null}
            </label>
            {scope === "DEPARTMENT" ? (
              <label className={LABEL}>
                Department
                <select name="departmentId" className={CONTROL} value={departmentId} onChange={(event) => setDepartmentId(event.target.value)} required>
                  <option value="">Choose the department</option>
                  {departments.map((option) => (
                    <option key={option.id} value={option.id}>
                      {option.name}
                    </option>
                  ))}
                </select>
                <span className={HINT}>Each department has its own numbers for this type.</span>
              </label>
            ) : null}
            {scope === "LOCATION" ? (
              <label className={LABEL}>
                Location
                <select name="locationId" className={CONTROL} value={locationId} onChange={(event) => setLocationId(event.target.value)} required>
                  <option value="">Choose the location</option>
                  {locations.map((option) => (
                    <option key={option.id} value={option.id}>
                      {option.name}
                    </option>
                  ))}
                </select>
                <span className={HINT}>Each location has its own numbers for this type.</span>
              </label>
            ) : null}
            {scope === "BRANCH" ? (
              <label className={LABEL}>
                Branch
                <select name="businessUnitId" className={CONTROL} value={businessUnitId} onChange={(event) => setBusinessUnitId(event.target.value)} required>
                  <option value="">Choose the branch</option>
                  {businessUnits.map((option) => (
                    <option key={option.id} value={option.id}>
                      {option.name}
                    </option>
                  ))}
                </select>
                <span className={HINT}>Each branch has its own numbers for this type.</span>
              </label>
            ) : null}
            {needsProject ? (
              <label className={LABEL}>
                Project code
                <input
                  name="projectCode"
                  className={CONTROL}
                  value={projectCode}
                  onChange={(event) => setProjectCode(event.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, "").slice(0, 20))}
                  required
                  autoComplete="off"
                  placeholder="e.g. PRJ01"
                  aria-invalid={Boolean(errors.projectCode)}
                />
                <span className={HINT}>
                  {scope === "PROJECT" ? "Each project has its own numbers for this type. " : ""}Capital letters, digits and hyphens.
                </span>
                {errors.projectCode ? <span className={ERROR}>{errors.projectCode}</span> : null}
              </label>
            ) : null}
          </div>
          <aside
            className="h-fit rounded-xl border border-dashed border-border-strong bg-muted/40 p-4"
            aria-live="polite"
            data-testid="reference-preview"
          >
            <p className="flex items-center gap-1.5 text-xs font-medium tracking-wide text-muted-foreground uppercase">
              <Hash className="size-3.5" aria-hidden />
              Your reference will be
            </p>
            <p className="mt-2 font-mono text-lg font-semibold break-all text-heading">
              {preview?.next ?? <span className="text-sm font-normal text-muted-foreground">{preview?.error ?? "—"}</span>}
            </p>
            <p className="mt-2 text-xs text-muted-foreground">
              Not issued yet. The number is given when you select Generate &amp; Register; if someone else generates
              first, you get the next one.
            </p>
          </aside>
        </div>
      </CalmCard>

      <input type="hidden" name="recordKind" value={kind} />
      {KIND_CARD_TITLES[kind] ? (
        <CalmCard title={KIND_CARD_TITLES[kind]}>
          <KindFields key={typeId} kind={kind} values={kindDefaults} errors={errors} options={kindOptions} />
        </CalmCard>
      ) : null}

      <div>
        <button
          type="button"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-primary"
          aria-expanded={showMore}
          onClick={() => setShowMore((value) => !value)}
        >
          <ChevronDown className={`size-4 transition-transform ${showMore ? "rotate-180" : ""}`} aria-hidden />
          More details
          <span className="font-normal text-muted-foreground">(department, authority, category, location, tags…)</span>
        </button>
      </div>

      {/* Kept mounted (hidden) so values survive toggling and submit with the form. */}
      <div hidden={!showMore}>
        <CalmCard title="Administrative particulars">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {scope !== "DEPARTMENT" ? (
              <label className={LABEL}>
                Originating department
                <select
                  name="departmentId"
                  className={CONTROL}
                  value={departmentId}
                  onChange={(event) => setDepartmentId(event.target.value)}
                >
                  <option value="">Choose a department (optional)</option>
                  {departments.map((option) => (
                    <option key={option.id} value={option.id}>
                      {option.name}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            {scope !== "LOCATION" && locations.length > 0 ? (
              <label className={LABEL}>
                Location
                <select name="locationId" className={CONTROL} value={locationId} onChange={(event) => setLocationId(event.target.value)}>
                  <option value="">Choose a location (optional)</option>
                  {locations.map((option) => (
                    <option key={option.id} value={option.id}>
                      {option.name}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            {scope !== "BRANCH" && businessUnits.length > 0 ? (
              <label className={LABEL}>
                Branch
                <select name="businessUnitId" className={CONTROL} value={businessUnitId} onChange={(event) => setBusinessUnitId(event.target.value)}>
                  <option value="">Choose a branch (optional)</option>
                  {businessUnits.map((option) => (
                    <option key={option.id} value={option.id}>
                      {option.name}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            <label className={LABEL}>
              Sent to (authority)
              <select name="destinationId" className={CONTROL} defaultValue={type?.defaultDestinationId ?? ""} key={`d-${typeId}`}>
                <option value="">Choose where it goes (optional)</option>
                {destinations.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.name}
                  </option>
                ))}
              </select>
            </label>
            <label className={LABEL}>
              Category
              <select name="categoryId" className={CONTROL} defaultValue={type?.defaultCategoryId ?? ""} key={`c-${typeId}`}>
                <option value="">Choose a category (optional)</option>
                {categories.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.name}
                  </option>
                ))}
              </select>
            </label>
            <label className={LABEL}>
              Responsible officer
              <Input name="responsibleOfficer" className="mt-1.5" maxLength={120} autoComplete="off" placeholder="e.g. Human Resources Manager" />
            </label>
            <label className={LABEL}>
              Administrative date
              <Input name="recordDate" type="date" className="mt-1.5" />
              <span className={HINT}>The date on the document, if not today.</span>
              {errors.recordDate ? <span className={ERROR}>{errors.recordDate}</span> : null}
            </label>
            <label className={LABEL}>
              Confidentiality
              <select
                name="confidentiality"
                className={CONTROL}
                defaultValue={type?.defaultConfidentiality ?? "NORMAL"}
                key={`k-${typeId}`}
              >
                {CONFIDENTIALITY_LEVELS.map((level) => (
                  <option key={level} value={level}>
                    {CONFIDENTIALITY_LABELS[level]}
                  </option>
                ))}
              </select>
              <span className={HINT}>Confidential records are hidden from people without confidential access.</span>
            </label>
            <label className={`${LABEL} sm:col-span-2`}>
              Tags
              <Input name="tags" className="mt-1.5" maxLength={400} autoComplete="off" placeholder="e.g. fleet, 2027 budget" />
              <span className={HINT}>Separate tags with commas. They help you find related references later.</span>
            </label>
          </div>
        </CalmCard>
      </div>

      {state.status === "error" ? (
        <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/5 px-3 py-2.5 text-sm text-destructive">
          {state.message}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={pending || !typeId}>
          <Hash />
          {pending ? "Registering…" : "Generate & Register"}
        </Button>
        <span className="text-xs text-muted-foreground">You can add documents and more detail after the number is issued.</span>
      </div>
    </form>
  );
}

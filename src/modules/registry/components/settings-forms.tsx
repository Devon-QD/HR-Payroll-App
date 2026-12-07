"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { FileCheck2, Plus, Save, Upload } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { submitKeepingValues } from "@/src/lib/use-keep-values-form-action";
import {
  addSuggestedListsAction,
  addTypeTemplatesAction,
  importRegisterAction,
  saveCategoryAction,
  saveDestinationAction,
  saveReferenceTypeAction,
  saveRegistrySettingsAction,
  type ConfigState,
  type ImportState,
} from "@/src/modules/registry/actions/registry-config-actions";
import { AREA, CONTROL, HINT, LABEL, useToastAction } from "@/src/modules/registry/components/ui";
import {
  CONFIDENTIALITY_LABELS,
  CONFIDENTIALITY_LEVELS,
  REFERENCE_TYPE_TEMPLATES,
  TRACKING_MODES,
  TRACKING_MODE_HINTS,
  TRACKING_MODE_LABELS,
} from "@/src/modules/registry/lib/registry-rules";
import { RemoveRecordButton } from "@/src/modules/admin/components/remove-record-button";

const IDLE: ConfigState = { status: "idle", message: "" };
type Option = { id: string; name: string };

function ErrorLine({ state }: { state: ConfigState }) {
  return state.status === "error" ? (
    <p role="alert" className="text-sm text-destructive">
      {state.message}
    </p>
  ) : null;
}

export function RegistrySettingsForm({ enabled, displayName }: { enabled: boolean; displayName: string }) {
  const [state, action, pending] = useToastAction(saveRegistrySettingsAction, IDLE);
  return (
    <form onSubmit={submitKeepingValues(action)} className="space-y-4">
      <label className="flex items-start gap-3 text-sm">
        <input type="checkbox" name="enabled" defaultChecked={enabled} className="mt-1" />
        <span>
          <span className="font-medium">Switch the Registry on for this organisation</span>
          <span className={HINT}>
            Adds the Registry to the sidebar, the New menu and search for people with Registry permissions. Switching
            it off hides it again; nothing issued is lost.
          </span>
        </span>
      </label>
      <label className={`${LABEL} max-w-md`}>
        Name shown in the app
        <Input name="displayName" defaultValue={displayName} maxLength={40} className="mt-1.5" placeholder="Registry" />
        <span className={HINT}>For example “Administrative Registry” or “Correspondence Register”.</span>
      </label>
      <ErrorLine state={state} />
      <Button type="submit" disabled={pending}>
        <Save />
        {pending ? "Saving…" : "Save"}
      </Button>
    </form>
  );
}

export type ReferenceTypeValues = {
  id: string;
  name: string;
  code: string;
  description: string;
  sequenceId: string;
  defaultDestinationId: string;
  defaultCategoryId: string;
  trackingMode: string;
  descriptionRequired: boolean;
  defaultConfidentiality: string;
  issuingDepartmentIds: string[];
  isActive: boolean;
  sortOrder: number;
};

export function ReferenceTypeForm({
  values,
  sequences,
  destinations,
  categories,
  departments,
}: {
  values: ReferenceTypeValues;
  sequences: Option[];
  destinations: Option[];
  categories: Option[];
  departments: Option[];
}) {
  const router = useRouter();
  const [state, action, pending] = useToastAction(saveReferenceTypeAction, IDLE, (result) => {
    if (result.status === "success") router.push("/settings/registry/types");
  });
  const [mode, setMode] = useState(values.trackingMode || "NUMBERING_ONLY");
  return (
    <form onSubmit={submitKeepingValues(action)} className="space-y-5">
      {values.id ? <input type="hidden" name="id" value={values.id} /> : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <label className={LABEL}>
          Name
          <Input name="name" defaultValue={values.name} required maxLength={80} className="mt-1.5" placeholder="e.g. Board Note" />
        </label>
        <label className={LABEL}>
          Short code
          <Input name="code" defaultValue={values.code} required maxLength={20} className="mt-1.5 font-mono uppercase" placeholder="BN" />
          <span className={HINT}>Used by the {"{TYPE}"} token and in imports.</span>
        </label>
        <label className={`${LABEL} sm:col-span-2`}>
          Description
          <Textarea name="description" defaultValue={values.description} rows={2} maxLength={500} className={AREA} />
        </label>
        <label className={LABEL}>
          Numbering sequence
          <select name="sequenceId" defaultValue={values.sequenceId} className={CONTROL}>
            <option value="">None yet</option>
            {sequences.map((sequence) => (
              <option key={sequence.id} value={sequence.id}>
                {sequence.name}
              </option>
            ))}
          </select>
          <span className={HINT}>Several types may share one sequence and its counter.</span>
        </label>
        <label className={LABEL}>
          Tracking
          <select name="trackingMode" value={mode} onChange={(event) => setMode(event.target.value)} className={CONTROL}>
            {TRACKING_MODES.map((option) => (
              <option key={option} value={option}>
                {TRACKING_MODE_LABELS[option]}
              </option>
            ))}
          </select>
          <span className={HINT}>{TRACKING_MODE_HINTS[mode as keyof typeof TRACKING_MODE_HINTS]}</span>
        </label>
        <label className={LABEL}>
          Default destination
          <select name="defaultDestinationId" defaultValue={values.defaultDestinationId} className={CONTROL}>
            <option value="">None</option>
            {destinations.map((option) => (
              <option key={option.id} value={option.id}>
                {option.name}
              </option>
            ))}
          </select>
        </label>
        <label className={LABEL}>
          Default category
          <select name="defaultCategoryId" defaultValue={values.defaultCategoryId} className={CONTROL}>
            <option value="">None</option>
            {categories.map((option) => (
              <option key={option.id} value={option.id}>
                {option.name}
              </option>
            ))}
          </select>
        </label>
        <label className={LABEL}>
          Default confidentiality
          <select name="defaultConfidentiality" defaultValue={values.defaultConfidentiality} className={CONTROL}>
            {CONFIDENTIALITY_LEVELS.map((level) => (
              <option key={level} value={level}>
                {CONFIDENTIALITY_LABELS[level]}
              </option>
            ))}
          </select>
        </label>
        <label className={LABEL}>
          Order in lists
          <Input name="sortOrder" type="number" defaultValue={values.sortOrder} className="mt-1.5" />
        </label>
      </div>

      <fieldset className="space-y-2">
        <legend className={LABEL}>Departments that may issue this type</legend>
        <p className="text-xs text-muted-foreground">
          Leave all unticked to let anyone with permission to generate references issue it.
        </p>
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

      <div className="space-y-2">
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="descriptionRequired" defaultChecked={values.descriptionRequired} />
          A description is required
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="isActive" defaultChecked={values.isActive} />
          Active — people can generate references of this type
        </label>
      </div>
      <ErrorLine state={state} />
      <div className="flex gap-2">
        <Button type="submit" disabled={pending}>
          <Save />
          {pending ? "Saving…" : "Save type"}
        </Button>
        <Button type="button" variant="outline" onClick={() => router.push("/settings/registry/types")}>
          Cancel
        </Button>
        {values.id ? <RemoveRecordButton kind="registryReferenceType" id={values.id} name={values.name} size="default" redirectTo="/settings/registry/types" /> : null}
      </div>
    </form>
  );
}

export function TypeTemplatesForm({ existingCodes }: { existingCodes: string[] }) {
  const [state, action, pending] = useToastAction(addTypeTemplatesAction, IDLE);
  const available = REFERENCE_TYPE_TEMPLATES.filter((template) => !existingCodes.includes(template.code));
  if (available.length === 0) return <p className="text-sm text-muted-foreground">Every starting template has been added.</p>;
  return (
    <form action={action} className="space-y-3">
      <p className="text-sm text-muted-foreground">
        Starting points only. They are added switched off; rename them, give each a numbering sequence, then switch
        them on.
      </p>
      <div className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
        {available.map((template) => (
          <label key={template.code} className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="template" value={template.code} />
            {template.name}
          </label>
        ))}
      </div>
      <ErrorLine state={state} />
      <Button type="submit" size="sm" variant="secondary" disabled={pending}>
        <Plus />
        Add selected
      </Button>
    </form>
  );
}

export function DestinationForm({ value }: { value?: { id: string; name: string; code: string; description: string; isActive: boolean } }) {
  const [round, setRound] = useState(0);
  const [state, action, pending] = useToastAction(saveDestinationAction, IDLE, (result) => {
    if (result.status === "success" && !value) setRound((current) => current + 1);
  });
  return (
    <form key={round} onSubmit={submitKeepingValues(action)} className="grid items-end gap-3 sm:grid-cols-[1fr_8rem_1fr_auto_auto_auto]">
      {value ? <input type="hidden" name="id" value={value.id} /> : null}
      <label className={LABEL}>
        Name
        <Input name="name" defaultValue={value?.name} required maxLength={80} className="mt-1.5" />
      </label>
      <label className={LABEL}>
        Code
        <Input name="code" defaultValue={value?.code} required maxLength={20} className="mt-1.5 font-mono uppercase" />
      </label>
      <label className={LABEL}>
        Description
        <Input name="description" defaultValue={value?.description} maxLength={300} className="mt-1.5" />
      </label>
      <label className="flex h-10 items-center gap-2 text-sm">
        <input type="checkbox" name="isActive" defaultChecked={value?.isActive ?? true} />
        Active
      </label>
      <Button type="submit" size="sm" variant={value ? "outline" : "secondary"} disabled={pending} className="h-10">
        {value ? <Save /> : <Plus />}
        {value ? "Save" : "Add"}
      </Button>
      {value ? <RemoveRecordButton kind="registryDestination" id={value.id} name={value.name} iconOnly /> : null}
      {state.status === "error" ? <div className="sm:col-span-6"><ErrorLine state={state} /></div> : null}
    </form>
  );
}

export function CategoryForm({ value }: { value?: { id: string; name: string; isActive: boolean } }) {
  const [round, setRound] = useState(0);
  const [state, action, pending] = useToastAction(saveCategoryAction, IDLE, (result) => {
    if (result.status === "success" && !value) setRound((current) => current + 1);
  });
  return (
    <form key={round} onSubmit={submitKeepingValues(action)} className="grid items-end gap-3 sm:grid-cols-[1fr_auto_auto_auto]">
      {value ? <input type="hidden" name="id" value={value.id} /> : null}
      <label className={LABEL}>
        Category
        <Input name="name" defaultValue={value?.name} required maxLength={60} className="mt-1.5" />
      </label>
      <label className="flex h-10 items-center gap-2 text-sm">
        <input type="checkbox" name="isActive" defaultChecked={value?.isActive ?? true} />
        Active
      </label>
      <Button type="submit" size="sm" variant={value ? "outline" : "secondary"} disabled={pending} className="h-10">
        {value ? <Save /> : <Plus />}
        {value ? "Save" : "Add"}
      </Button>
      {value ? <RemoveRecordButton kind="registryCategory" id={value.id} name={value.name} iconOnly /> : null}
      {state.status === "error" ? <div className="sm:col-span-4"><ErrorLine state={state} /></div> : null}
    </form>
  );
}

export function SuggestedListButton({ list, label }: { list: "destinations" | "categories"; label: string }) {
  const [, action, pending] = useToastAction(addSuggestedListsAction, IDLE);
  return (
    <form action={action}>
      <input type="hidden" name="list" value={list} />
      <Button type="submit" size="sm" variant="ghost" disabled={pending}>
        <Plus />
        {label}
      </Button>
    </form>
  );
}

const IMPORT_IDLE: ImportState = { status: "idle", message: "" };

/** Check, then import, an earlier register as CSV. All rows or none. */
export function ImportRegisterForm() {
  const [csv, setCsv] = useState("");
  const [checkedCsv, setCheckedCsv] = useState<string | null>(null);
  const [state, action, pending] = useToastAction(importRegisterAction, IMPORT_IDLE, (result) => {
    if (result.status === "success" && result.checked) setCheckedCsv(csv);
    else setCheckedCsv(null);
    if (result.status === "success" && !result.checked) setCsv("");
  });
  const ready = checkedCsv !== null && checkedCsv === csv && csv.trim().length > 0;

  async function loadFile(file: File | undefined) {
    if (!file) return;
    setCsv(await file.text());
    setCheckedCsv(null);
  }

  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="mode" value={ready ? "import" : "check"} />
      <label className={LABEL}>
        CSV file
        <input
          type="file"
          accept=".csv,text/csv"
          className="mt-1.5 block text-sm"
          onChange={(event) => void loadFile(event.target.files?.[0])}
        />
      </label>
      <label className={LABEL}>
        Or paste the rows
        <Textarea
          name="csv"
          value={csv}
          onChange={(event) => {
            setCsv(event.target.value);
            setCheckedCsv(null);
          }}
          rows={10}
          className={`${AREA} font-mono text-xs`}
          placeholder={"reference,type,subject,date,department,destination,category,officer,decision,status,notes\nBN/2025/048,BN,Revision of fees,2025-11-14,ADMIN,BOARD,Finance,J. Smith,,Approved,"}
        />
      </label>
      {state.problems && state.problems.length > 0 ? (
        <div className="max-h-64 overflow-auto rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm" role="alert">
          <p className="mb-2 font-medium text-destructive">{state.message}</p>
          <ul className="space-y-1">
            {state.problems.map((problem, index) => (
              <li key={`${problem.line}-${index}`}>
                {problem.line > 0 ? `Line ${problem.line}: ` : ""}
                {problem.message}
              </li>
            ))}
          </ul>
        </div>
      ) : state.status === "error" ? (
        <ErrorLine state={state} />
      ) : null}
      {ready ? <p className="text-sm text-success">{state.message}</p> : null}
      <Button type="submit" disabled={pending || csv.trim().length === 0} variant={ready ? "default" : "secondary"}>
        {ready ? <Upload /> : <FileCheck2 />}
        {pending ? "Working…" : ready ? `Import ${state.rowCount ?? ""} references` : "Check file"}
      </Button>
    </form>
  );
}

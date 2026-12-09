"use client";

import { useState } from "react";
import { FileCheck2, Plus, Save, Upload } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { submitKeepingValues } from "@/src/lib/use-keep-values-form-action";
import {
  addSuggestedListsAction,
  importRegisterAction,
  saveCategoryAction,
  saveDestinationAction,
  saveRegistrySettingsAction,
  type ConfigState,
  type ImportState,
} from "@/src/modules/registry/actions/registry-config-actions";
import { RemoveRecordButton } from "@/src/modules/admin/components/remove-record-button";
import { AREA, CONTROL, HINT, LABEL, useToastAction } from "@/src/modules/registry/components/ui";
import { NORMALIZATION_LABELS, NORMALIZATION_RULES } from "@/src/modules/numbering/lib/reference-normalize";
import { AUTHORITY_KINDS, AUTHORITY_KIND_LABELS, REGISTRY_CAPABILITIES, REGISTRY_CAPABILITY_LABELS } from "@/src/modules/registry/lib/registry-rules";

const IDLE: ConfigState = { status: "idle", message: "" };

function ErrorLine({ state }: { state: ConfigState }) {
  return state.status === "error" ? (
    <p role="alert" className="text-sm text-destructive">
      {state.message}
    </p>
  ) : null;
}

export function RegistrySettingsForm({ enabled, displayName, off = [] }: { enabled: boolean; displayName: string; off?: readonly string[] }) {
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
        <Input name="displayName" defaultValue={displayName} maxLength={40} className="mt-1.5" placeholder="e.g. Administrative Registry" />
        <span className={HINT}>For example “Administrative Registry” or “Correspondence Register”.</span>
      </label>
      <fieldset className="space-y-2" data-testid="registry-capabilities">
        <legend className={LABEL}>What your organisation uses</legend>
        <p className={HINT}>Switch off what you do not need: it leaves the menus, pages and reference type choices. Nothing recorded is lost, and switching it back on shows it again.</p>
        <input type="hidden" name="capabilitiesShown" value="1" />
        <div className="grid gap-2 sm:grid-cols-2">
          {REGISTRY_CAPABILITIES.map((key) => (
            <label key={key} className="flex items-start gap-2 rounded-lg border p-3 text-sm">
              <input type="checkbox" name={`capability_${key}`} defaultChecked={!off.includes(key)} className="mt-1" />
              <span>
                <span className="font-medium">{REGISTRY_CAPABILITY_LABELS[key].label}</span>
                <span className={HINT}>{REGISTRY_CAPABILITY_LABELS[key].hint}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      <ErrorLine state={state} />
      <Button type="submit" disabled={pending}>
        <Save />
        {pending ? "Saving…" : "Save"}
      </Button>
    </form>
  );
}

export function DestinationForm({
  value,
}: {
  value?: { id: string; name: string; code: string; description: string; isActive: boolean; kind: string; normalization: string };
}) {
  const [round, setRound] = useState(0);
  const [state, action, pending] = useToastAction(saveDestinationAction, IDLE, (result) => {
    if (result.status === "success" && !value) setRound((current) => current + 1);
  });
  return (
    <form key={round} onSubmit={submitKeepingValues(action)} className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_7rem_10rem_11rem_auto_auto_auto]">
      {value ? <input type="hidden" name="id" value={value.id} /> : null}
      <label className={LABEL}>
        Name
        <Input name="name" defaultValue={value?.name} required maxLength={80} className="mt-1.5" placeholder="e.g. Board of Directors" />
      </label>
      <label className={LABEL}>
        Code
        <Input name="code" defaultValue={value?.code} required maxLength={20} className="mt-1.5 font-mono uppercase" placeholder="e.g. BOARD" />
      </label>
      <label className={LABEL}>
        Kind
        <select name="kind" className={CONTROL} defaultValue={value?.kind ?? "OTHER"}>
          {AUTHORITY_KINDS.map((kind) => (
            <option key={kind} value={kind}>
              {AUTHORITY_KIND_LABELS[kind]}
            </option>
          ))}
        </select>
      </label>
      <label className={LABEL}>
        Treat as duplicates
        <select name="normalization" className={CONTROL} defaultValue={value?.normalization ?? "STANDARD"} title="How this authority's numbers are compared">
          {NORMALIZATION_RULES.map((rule) => (
            <option key={rule} value={rule}>
              {NORMALIZATION_LABELS[rule]}
            </option>
          ))}
        </select>
      </label>
      <input type="hidden" name="description" value={value?.description ?? ""} />
      <label className="flex h-10 items-center gap-2 text-sm">
        <input type="checkbox" name="isActive" defaultChecked={value?.isActive ?? true} />
        Active
      </label>
      <Button type="submit" size="sm" variant={value ? "outline" : "secondary"} disabled={pending} className="h-10">
        {value ? <Save /> : <Plus />}
        {value ? "Save" : "Add"}
      </Button>
      {value ? <RemoveRecordButton kind="registryDestination" id={value.id} name={value.name} iconOnly /> : null}
      {state.status === "error" ? <div className="sm:col-span-2 lg:col-span-7"><ErrorLine state={state} /></div> : null}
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
        <Input name="name" defaultValue={value?.name} required maxLength={60} className="mt-1.5" placeholder="e.g. Human Resources" />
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

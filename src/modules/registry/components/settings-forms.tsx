"use client";

import { useMemo, useState } from "react";
import { toast } from "sonner";
import { FileCheck2, Plus, Save, Undo2, Upload } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { submitKeepingValues } from "@/src/lib/use-keep-values-form-action";
import {
  addSuggestedListsAction,
  importRegisterAction,
  readSpreadsheetAction,
  undoImportAction,
  saveCategoryAction,
  saveDestinationAction,
  saveRegistrySettingsAction,
  type ConfigState,
  type ImportState,
} from "@/src/modules/registry/actions/registry-config-actions";
import { RemoveRecordButton } from "@/src/modules/admin/components/remove-record-button";
import { AREA, CONTROL, HINT, LABEL, useToastAction } from "@/src/modules/registry/components/ui";
import { IMPORT_COLUMNS, IMPORT_COLUMN_LABELS, guessMapping, parseCsv, type ImportColumn } from "@/src/modules/registry/lib/import-register";
import { NORMALIZATION_LABELS, NORMALIZATION_RULES } from "@/src/modules/numbering/lib/reference-normalize";
import { AUTHORITY_KINDS, AUTHORITY_KIND_LABELS, CEILING_POLICIES, CEILING_POLICY_LABELS, REGISTRY_CAPABILITIES, REGISTRY_CAPABILITY_LABELS } from "@/src/modules/registry/lib/registry-rules";

const IDLE: ConfigState = { status: "idle", message: "" };

function ErrorLine({ state }: { state: ConfigState }) {
  return state.status === "error" ? (
    <p role="alert" className="text-sm text-destructive">
      {state.message}
    </p>
  ) : null;
}

export function RegistrySettingsForm({
  enabled,
  displayName,
  off = [],
  ceiling = "WARN",
}: {
  enabled: boolean;
  displayName: string;
  off?: readonly string[];
  ceiling?: string;
}) {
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
      <label className={`${LABEL} max-w-md`}>
        When spending or a requisition would go over an approved amount
        <select name="ceiling" defaultValue={ceiling} className={CONTROL}>
          {CEILING_POLICIES.map((policy) => (
            <option key={policy} value={policy}>
              {CEILING_POLICY_LABELS[policy]}
            </option>
          ))}
        </select>
        <span className={HINT}>An approved amount on a reference (for example a Board decision) is checked against the requisitions it authorises and the spending recorded under it.</span>
      </label>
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
    <form onSubmit={submitKeepingValues(action)}>
      <input type="hidden" name="list" value={list} />
      <Button type="submit" size="sm" variant="ghost" disabled={pending}>
        <Plus />
        {label}
      </Button>
    </form>
  );
}

const IMPORT_IDLE: ImportState = { status: "idle", message: "" };

/** Check, then import, an earlier register (CSV or Excel), matching its columns first. All rows or none. */
export function ImportRegisterForm() {
  const [csv, setCsv] = useState("");
  const [fileName, setFileName] = useState("");
  const [reading, setReading] = useState(false);
  const [mapping, setMapping] = useState<(ImportColumn | null)[]>([]);
  const [checked, setChecked] = useState<string | null>(null);
  const table = useMemo(() => (csv.trim() ? parseCsv(csv) : []), [csv]);
  const header = table[0] ?? [];
  const headerKey = header.join("\u0001");
  const [mappedFor, setMappedFor] = useState("");
  if (headerKey !== mappedFor) {
    setMappedFor(headerKey);
    setMapping(guessMapping(header));
  }
  const signature = `${csv}\u0002${JSON.stringify(mapping)}`;
  const [state, action, pending] = useToastAction(importRegisterAction, IMPORT_IDLE, (result) => {
    if (result.status === "success" && result.checked) setChecked(signature);
    else setChecked(null);
    if (result.status === "success" && !result.checked) {
      setCsv("");
      setFileName("");
    }
  });
  const ready = checked !== null && checked === signature && csv.trim().length > 0;

  async function loadFile(file: File | undefined) {
    if (!file) return;
    setChecked(null);
    if (/\.xlsx$/i.test(file.name)) {
      setReading(true);
      const data = new FormData();
      data.set("file", file);
      const result = await readSpreadsheetAction({ status: "idle", message: "" }, data);
      setReading(false);
      if (result.status === "success" && result.csv) {
        setCsv(result.csv);
        setFileName(file.name);
        toast.success(result.message);
      } else toast.error(result.message);
      return;
    }
    setCsv(await file.text());
    setFileName(file.name);
  }

  return (
    <form onSubmit={submitKeepingValues(action)} className="space-y-4">
      <input type="hidden" name="mode" value={ready ? "import" : "check"} />
      <input type="hidden" name="mapping" value={JSON.stringify(mapping)} />
      <input type="hidden" name="fileName" value={fileName} />
      <label className={LABEL}>
        Excel or CSV file
        <input
          type="file"
          accept=".csv,text/csv,.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          className="mt-1.5 block text-sm"
          data-testid="import-file"
          onChange={(event) => void loadFile(event.target.files?.[0])}
        />
        <span className={HINT}>Excel: the first sheet is read, with its first row as the column names. Up to 5 MB.</span>
      </label>
      <label className={LABEL}>
        Or paste the rows
        <Textarea
          name="csv"
          value={csv}
          onChange={(event) => {
            setCsv(event.target.value);
            setFileName("");
            setChecked(null);
          }}
          rows={8}
          className={`${AREA} font-mono text-xs`}
          placeholder={"reference,type,subject,date,department,destination,category,officer,decision,status,notes\nBN/2025/048,BN,Revision of fees,2025-11-14,ADMIN,BOARD,Finance,J. Smith,,Approved,"}
        />
      </label>
      {header.length > 0 ? (
        <fieldset className="space-y-2" data-testid="import-mapping">
          <legend className={LABEL}>Match your columns</legend>
          <p className={HINT}>Each of your columns fills one field. Columns set to “Don&apos;t import” are left out.</p>
          <div className="overflow-x-auto rounded-lg border">
            <table className="phone-cards w-full text-sm">
              <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 font-medium">Your column</th>
                  <th className="px-3 py-2 font-medium">First value</th>
                  <th className="px-3 py-2 font-medium">Goes into</th>
                </tr>
              </thead>
              <tbody>
                {header.map((name, index) => (
                  <tr key={`${index}-${name}`} className="border-t">
                    <td className="px-3 py-2 font-medium">{name || `Column ${index + 1}`}</td>
                    <td data-label="First value" className="max-w-48 truncate px-3 py-2 text-muted-foreground">{table[1]?.[index] ?? ""}</td>
                    <td data-label="Goes into" className="px-3 py-2">
                      <select
                        aria-label={`Column ${name || index + 1} goes into`}
                        className={`${CONTROL} mt-0 h-9`}
                        value={mapping[index] ?? ""}
                        onChange={(event) => {
                          const value = event.target.value as ImportColumn | "";
                          setMapping((now) => header.map((_, at) => (at === index ? value || null : (now[at] ?? null))));
                        }}
                      >
                        <option value="">Don&apos;t import</option>
                        {IMPORT_COLUMNS.map((column) => (
                          <option key={column} value={column}>
                            {IMPORT_COLUMN_LABELS[column]}
                          </option>
                        ))}
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className={HINT}>{Math.max(table.length - 1, 0)} row{table.length === 2 ? "" : "s"} below the column names.</p>
        </fieldset>
      ) : null}
      {state.problems && state.problems.length > 0 && !ready ? (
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
      {ready ? <p className="text-sm text-success" data-testid="import-ready">{state.message}</p> : null}
      <Button type="submit" disabled={pending || reading || csv.trim().length === 0} variant={ready ? "default" : "secondary"}>
        {ready ? <Upload /> : <FileCheck2 />}
        {reading ? "Reading the file…" : pending ? "Working…" : ready ? `Import ${state.rowCount ?? ""} references` : "Check file"}
      </Button>
    </form>
  );
}

/** Undo a whole import, with a reason (only while nothing was added to its records). */
export function UndoImportForm({ batchId }: { batchId: string }) {
  const [open, setOpen] = useState(false);
  const [, action, pending] = useToastAction(undoImportAction, IDLE, (result) => {
    if (result.status === "success") setOpen(false);
  });
  if (!open) {
    return (
      <Button type="button" size="sm" variant="outline" onClick={() => setOpen(true)}>
        <Undo2 />
        Undo this import
      </Button>
    );
  }
  return (
    <form onSubmit={submitKeepingValues(action)} className="mt-2 space-y-2" data-testid="undo-import">
      <input type="hidden" name="batchId" value={batchId} />
      <label className={LABEL}>
        Why is it being undone?
        <Input name="reason" required minLength={3} maxLength={500} className="mt-1.5" placeholder="e.g. Wrong file imported" />
      </label>
      <p className={HINT}>Every reference from this import is removed from the register. Their numbers were issued elsewhere, so no counter changes.</p>
      <div className="flex gap-2">
        <Button type="submit" size="sm" variant="destructive" disabled={pending}>
          {pending ? "Undoing…" : "Undo the import"}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

"use client";

import { useState } from "react";
import { Lock, Plus } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { FieldHint, FieldLabel } from "@/src/components/ui/field";
import { createCustomField, updateCustomField } from "@/src/modules/employment-config/actions/employment-config";
import type { WorkspaceField } from "@/src/modules/employment-config/data/get-config-workspace";
import {
  EMPLOYMENT_FIELD_TYPE_LABELS,
  EMPLOYMENT_FIELD_TYPES,
  NUMERIC_TYPES,
  OPTION_TYPES,
  PERMITTED_FORMATS,
  suggestFieldKey,
  UNIQUE_CAPABLE_TYPES,
  type EmploymentFieldType,
} from "@/src/modules/employment-config/lib/field-types";
import { SECTION_CATALOGUE, STANDARD_FIELDS } from "@/src/modules/employment-config/lib/standard-fields";
import type { EditorProps } from "./config-workspace";
import { SELECT_CLASS, useConfigAction } from "./use-config-action";
import { RemoveRecordButton } from "@/src/modules/admin/components/remove-record-button";

const ACCESS_LABELS = { ALL: "Everyone who can view the record", REMUNERATION: "Remuneration access only", HR_ONLY: "HR (contracts / people managers) only" };

function CustomFieldForm({ field, onDone }: { field: WorkspaceField | null; onDone: () => void }) {
  const [label, setLabel] = useState(field?.label ?? "");
  const [key, setKey] = useState(field?.key ?? "");
  const [keyTouched, setKeyTouched] = useState(false);
  const [fieldType, setFieldType] = useState<EmploymentFieldType>(field?.fieldType ?? "TEXT");
  const [, action, pending] = useConfigAction(field ? updateCustomField : createCustomField, (result) => {
    if (result.status === "success") onDone();
  }, !field);
  const id = field?.id ?? "new";
  const typeLocked = Boolean(field && field.valueCount > 0);
  const validation = field?.validation ?? {};
  return (
    <form onSubmit={action} className="grid gap-4 rounded-lg border border-border bg-card p-4 md:grid-cols-2">
      {field ? <input type="hidden" name="fieldId" value={field.id} /> : null}
      <div>
        <FieldLabel htmlFor={`cf-label-${id}`}>Label</FieldLabel>
        <Input
          id={`cf-label-${id}`}
          name="label"
          required
          maxLength={80}
          className="mt-2"
          value={label}
          onChange={(event) => {
            setLabel(event.target.value);
            if (!field && !keyTouched) setKey(suggestFieldKey(event.target.value));
          }}
        />
        <FieldHint>Renaming keeps every stored value (values are keyed by the field, not its label).</FieldHint>
      </div>
      <div>
        <FieldLabel htmlFor={`cf-key-${id}`}>Key</FieldLabel>
        {field ? (
          <p className="mt-2 flex items-center gap-1.5 font-mono text-sm">
            <Lock className="size-3.5 text-muted-foreground" aria-hidden /> {field.key}
          </p>
        ) : (
          <Input
            id={`cf-key-${id}`}
            name="key"
            required
            maxLength={48}
            pattern="[a-z][a-z0-9_]{1,47}"
            className="mt-2 font-mono"
            value={key}
            onChange={(event) => {
              setKeyTouched(true);
              setKey(event.target.value);
            }}
          />
        )}
        <FieldHint>Stable identifier used by rules, reports and exports. Never changes.</FieldHint>
      </div>
      <div>
        <FieldLabel htmlFor={`cf-type-${id}`}>Type</FieldLabel>
        <select
          id={`cf-type-${id}`}
          name="fieldType"
          className={cn(SELECT_CLASS, "mt-2")}
          value={fieldType}
          disabled={typeLocked}
          onChange={(event) => setFieldType(event.target.value as EmploymentFieldType)}
        >
          {EMPLOYMENT_FIELD_TYPES.map((type) => (
            <option key={type} value={type}>
              {EMPLOYMENT_FIELD_TYPE_LABELS[type]}
            </option>
          ))}
        </select>
        {typeLocked ? <input type="hidden" name="fieldType" value={fieldType} /> : null}
        <FieldHint>{typeLocked ? `Locked: ${field?.valueCount} value(s) recorded.` : "Values are stored typed (dates as dates, amounts as decimals)."}</FieldHint>
      </div>
      <div>
        <FieldLabel htmlFor={`cf-access-${id}`}>Who may read it</FieldLabel>
        <select id={`cf-access-${id}`} name="accessLevel" className={cn(SELECT_CLASS, "mt-2")} defaultValue={field?.accessLevel ?? "ALL"}>
          {Object.entries(ACCESS_LABELS).map(([value, text]) => (
            <option key={value} value={value}>
              {text}
            </option>
          ))}
        </select>
        <FieldHint>Enforced on pages, the register, exports and search. Hiding a field in a layout is not security.</FieldHint>
      </div>
      {OPTION_TYPES.has(fieldType) ? (
        <div className="md:col-span-2">
          <FieldLabel htmlFor={`cf-options-${id}`}>Options (one per line: VALUE|Label)</FieldLabel>
          <Textarea
            id={`cf-options-${id}`}
            name="options"
            rows={4}
            className="mt-2 font-mono text-xs"
            defaultValue={(field?.options ?? []).map((option) => `${option.value}|${option.label}`).join("\n")}
          />
          <FieldHint>Options already used by a record are kept even if removed here.</FieldHint>
        </div>
      ) : null}
      <div>
        <FieldLabel htmlFor={`cf-section-${id}`}>Default section</FieldLabel>
        <select id={`cf-section-${id}`} name="defaultSection" className={cn(SELECT_CLASS, "mt-2")} defaultValue={field?.defaultSection ?? "additional"}>
          {SECTION_CATALOGUE.map((section) => (
            <option key={section.key} value={section.key}>
              {section.label}
            </option>
          ))}
        </select>
        <FieldHint>Where it shows when a model captures it but its overview does not place it.</FieldHint>
      </div>
      <div>
        <FieldLabel htmlFor={`cf-default-${id}`}>Default value</FieldLabel>
        <Input id={`cf-default-${id}`} name="defaultValue" maxLength={200} className="mt-2" defaultValue={field?.defaultValue ?? ""} />
      </div>
      <div>
        <FieldLabel htmlFor={`cf-help-${id}`}>Help text</FieldLabel>
        <Input id={`cf-help-${id}`} name="helpText" maxLength={300} className="mt-2" defaultValue={field?.helpText ?? ""} />
      </div>
      <div>
        <FieldLabel htmlFor={`cf-desc-${id}`}>Description</FieldLabel>
        <Input id={`cf-desc-${id}`} name="description" maxLength={300} className="mt-2" defaultValue={field?.description ?? ""} />
      </div>
      <fieldset className="md:col-span-2">
        <legend className="text-sm font-medium">Validation</legend>
        <div className="mt-2 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {NUMERIC_TYPES.has(fieldType) ? (
            <>
              <NumberInput id={id} name="minValue" label="Minimum" value={validation.minValue} />
              <NumberInput id={id} name="maxValue" label="Maximum" value={validation.maxValue} />
            </>
          ) : null}
          {fieldType === "TEXT" || fieldType === "LONG_TEXT" ? (
            <>
              <NumberInput id={id} name="minLength" label="Min length" value={validation.minLength} />
              <NumberInput id={id} name="maxLength" label="Max length" value={validation.maxLength} />
              <div>
                <FieldLabel htmlFor={`cf-format-${id}`}>Format</FieldLabel>
                <select id={`cf-format-${id}`} name="format" className={cn(SELECT_CLASS, "mt-2")} defaultValue={validation.format ?? ""}>
                  <option value="">Any text</option>
                  {Object.entries(PERMITTED_FORMATS).map(([key, format]) => (
                    <option key={key} value={key}>
                      {format.label}
                    </option>
                  ))}
                </select>
              </div>
            </>
          ) : null}
          {fieldType === "DATE" ? (
            <>
              <div>
                <FieldLabel htmlFor={`cf-mindate-${id}`}>Earliest</FieldLabel>
                <Input id={`cf-mindate-${id}`} type="date" name="minDate" className="mt-2" defaultValue={validation.minDate ?? ""} />
              </div>
              <div>
                <FieldLabel htmlFor={`cf-maxdate-${id}`}>Latest</FieldLabel>
                <Input id={`cf-maxdate-${id}`} type="date" name="maxDate" className="mt-2" defaultValue={validation.maxDate ?? ""} />
              </div>
              <div>
                <FieldLabel htmlFor={`cf-window-${id}`}>Relative to today</FieldLabel>
                <select id={`cf-window-${id}`} name="dateWindow" className={cn(SELECT_CLASS, "mt-2")} defaultValue={validation.dateWindow ?? ""}>
                  <option value="">Any date</option>
                  <option value="past">Today or earlier</option>
                  <option value="future">Today or later</option>
                </select>
              </div>
            </>
          ) : null}
          {UNIQUE_CAPABLE_TYPES.has(fieldType) ? (
            <label className="flex items-center gap-2 self-end text-sm">
              <input type="checkbox" name="unique" defaultChecked={validation.unique === true} className="size-4" /> Unique across records
            </label>
          ) : null}
        </div>
        <FieldHint>Only these fixed checks are available; administrators cannot enter code or patterns.</FieldHint>
      </fieldset>
      <div className="flex flex-wrap gap-4 md:col-span-2">
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="reportable" defaultChecked={field?.reportable ?? true} className="size-4" /> Available to reports and exports
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="filterable" defaultChecked={field?.filterable ?? false} className="size-4" /> Offered as a register filter/column
        </label>
        {field ? (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="isActive" defaultChecked={field.isActive} className="size-4" /> Active
            <input type="hidden" name="isActive" value="off" />
          </label>
        ) : null}
      </div>
      <div className="flex gap-2 md:col-span-2">
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : field ? "Save field" : "Create field"}
        </Button>
        <Button type="button" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
      </div>
      <p className="text-xs text-muted-foreground md:col-span-2">
        Custom fields are information only: they never feed payroll, gratuity or leave calculations.
      </p>
    </form>
  );
}

function NumberInput({ id, name, label, value }: { id: string; name: string; label: string; value: number | undefined }) {
  return (
    <div>
      <FieldLabel htmlFor={`cf-${name}-${id}`}>{label}</FieldLabel>
      <Input id={`cf-${name}-${id}`} name={name} type="number" step="any" className="mt-2" defaultValue={value ?? ""} />
    </div>
  );
}

export function ConfigFieldsPanel({ doc, update, workspace, canManage }: EditorProps) {
  const [editing, setEditing] = useState<string | null>(null);
  const [showRetired, setShowRetired] = useState(false);
  const fields = workspace.customFields.filter((field) => showRetired || field.isActive);
  return (
    <div className="space-y-8">
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[0.9375rem] font-semibold text-heading">Custom fields</h2>
          <div className="flex items-center gap-3">
            <label className="flex items-center gap-2 text-xs text-muted-foreground">
              <input type="checkbox" className="size-3.5" checked={showRetired} onChange={(event) => setShowRetired(event.target.checked)} /> Show retired
            </label>
            {canManage ? (
              <Button type="button" size="sm" onClick={() => setEditing("new")}>
                <Plus />
                New field
              </Button>
            ) : null}
          </div>
        </div>
        <p className="text-sm text-muted-foreground">
          Definitions take effect immediately but a field is captured only where a published model layout places it.
          Retiring a field keeps its values; nothing is ever deleted.
        </p>
        {editing === "new" ? <CustomFieldForm field={null} onDone={() => setEditing(null)} /> : null}
        <ul className="divide-y divide-border">
          {fields.map((field) => (
            <li key={field.id} className="py-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-heading">
                    {field.label} <span className="font-mono text-xs text-muted-foreground">{field.key}</span>
                  </p>
                  <p className="mt-0.5 flex flex-wrap gap-1.5 text-xs text-muted-foreground">
                    <Badge variant="secondary">{EMPLOYMENT_FIELD_TYPE_LABELS[field.fieldType]}</Badge>
                    {field.accessLevel !== "ALL" ? <Badge variant="warning">{field.accessLevel === "REMUNERATION" ? "Remuneration" : "HR only"}</Badge> : null}
                    {field.isLibrary ? <Badge variant="outline">Library</Badge> : null}
                    {!field.isActive ? <Badge variant="secondary">Retired</Badge> : null}
                    <span>{field.valueCount} value(s)</span>
                  </p>
                </div>
                {canManage ? (
                  <span className="flex items-center gap-1">
                    <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(editing === field.id ? null : field.id)}>
                      {editing === field.id ? "Close" : "Edit"}
                    </Button>
                    <RemoveRecordButton kind="employmentField" id={field.id} name={field.label} iconOnly />
                  </span>
                ) : null}
              </div>
              {editing === field.id ? (
                <div className="mt-3">
                  <CustomFieldForm field={field} onDone={() => setEditing(null)} />
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      </section>

      <section className="space-y-3">
        <h2 className="text-[0.9375rem] font-semibold text-heading">Standard fields</h2>
        <p className="text-sm text-muted-foreground">
          Bound to the existing contract columns that payroll, gratuity and leave use. You may rename them (in the
          draft); protected fields (<Lock className="inline size-3" aria-label="protected" />) are always captured.
        </p>
        <div className="overflow-x-auto">
          <table className="phone-cards w-full min-w-[640px] text-sm">
            <thead>
              <tr className="border-b border-border text-left text-xs text-muted-foreground">
                <th className="py-2 pr-3 font-medium">Field</th>
                <th className="py-2 pr-3 font-medium">Label shown</th>
                <th className="py-2 pr-3 font-medium">Applies to</th>
                <th className="py-2 font-medium">Access</th>
              </tr>
            </thead>
            <tbody>
              {STANDARD_FIELDS.map((field) => (
                <tr key={field.key} className="border-b border-border/60 align-top">
                  <td className="py-2 pr-3">
                    <span className="flex items-center gap-1.5 font-mono text-xs">
                      {field.lockedCapture ? <Lock className="size-3 text-muted-foreground" aria-label="protected" /> : null}
                      {field.key}
                    </span>
                    <span className="block text-xs text-muted-foreground">{field.description}</span>
                  </td>
                  <td data-label="Label shown" className="py-2 pr-3">
                    <Input
                      aria-label={`Label for ${field.label}`}
                      className="h-8 text-sm"
                      value={doc.fieldLabels[field.key] ?? ""}
                      placeholder={field.label}
                      maxLength={60}
                      disabled={!canManage}
                      onChange={(event) =>
                        update((draft) => {
                          const value = event.target.value;
                          if (value.trim()) draft.fieldLabels[field.key] = value;
                          else delete draft.fieldLabels[field.key];
                        })
                      }
                    />
                  </td>
                  <td data-label="Applies to" className="py-2 pr-3 text-xs text-muted-foreground">
                    {field.recordKinds.length === 2 ? "All records" : field.recordKinds[0] === "CONTRACT" ? "Contracts" : "Acting"}
                    {field.kind !== "value" ? ` · ${field.kind === "widget" ? "component" : "calculated"}` : ""}
                  </td>
                  <td data-label="Access" className="py-2 text-xs text-muted-foreground">
                    {field.access === "ALL" ? "Everyone" : field.access === "REMUNERATION" ? "Remuneration" : "HR only"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

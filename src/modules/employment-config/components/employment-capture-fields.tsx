"use client";

import { useMemo, useState } from "react";
import { Info } from "lucide-react";

import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { FieldError, FieldHint, FieldLabel } from "@/src/components/ui/field";
import { orderedCustomCapture, resolveCapture, type ResolvedCapture } from "@/src/modules/employment-config/lib/capture";
import { buildCatalog, type CustomFieldDefinition } from "@/src/modules/employment-config/lib/catalog";
import type { ConditionValue, ConditionValues } from "@/src/modules/employment-config/lib/conditions";
import { conditionValueOf, customFieldInputName, inputValueOf } from "@/src/modules/employment-config/lib/field-values";
import type { EmploymentFormSetup } from "@/src/modules/employment-config/data/get-employment-form-setup";

const SELECT_CLASS = "mt-2 flex h-9 w-full rounded-lg border border-input bg-card px-3 text-sm";

export type EmploymentCaptureState = ReturnType<typeof useEmploymentCapture>;

/**
 * Live capture rules for the entry form. The same resolveCapture runs in
 * the server action, so what the form shows and what the server enforces
 * cannot disagree.
 */
export function useEmploymentCapture(
  setup: EmploymentFormSetup | undefined,
  standardValues: ConditionValues,
  recordKind: "CONTRACT" | "CONCURRENT" = "CONTRACT",
) {
  const [modelCode, setModelCode] = useState(setup?.initialModelCode ?? "");
  const [customValues, setCustomValues] = useState<Record<string, ConditionValue>>(() => {
    const out: Record<string, ConditionValue> = {};
    for (const field of setup?.customFields ?? []) {
      out[field.key] = conditionValueOf(field, setup?.initialValues[field.key] ?? null);
    }
    return out;
  });
  const catalog = useMemo(
    () => buildCatalog({ fieldLabels: setup?.fieldLabels ?? {} }, setup?.customFields ?? []),
    [setup],
  );
  const layout = setup?.layouts[modelCode];
  const model = setup?.models.find((entry) => entry.code === modelCode) ?? null;
  const capture = useMemo(() => {
    if (!setup || !layout) return null;
    return resolveCapture({
      layout,
      catalog,
      recordKind,
      values: { ...standardValues, ...customValues, employment_model: modelCode },
      access: setup.access,
    });
  }, [setup, layout, catalog, recordKind, standardValues, customValues, modelCode]);

  /** Whether a standard field is captured (true when no configuration). */
  function shows(key: string): boolean {
    if (!capture) return true;
    if (key === "official_contract_number" && setup?.identificationMode === "INTERNAL_ONLY") return false;
    return capture.get(key)?.visible ?? false;
  }

  function requires(key: string): boolean {
    if (!capture) return false;
    if (key === "official_contract_number" && setup?.identificationMode === "AUTOMATIC") return false;
    return capture.get(key)?.required ?? false;
  }

  function label(key: string, fallback: string): string {
    return catalog.get(key)?.label ?? fallback;
  }

  return {
    setup,
    model,
    modelCode,
    setModelCode,
    capture,
    layout,
    catalog,
    customValues,
    setCustomValue: (key: string, value: ConditionValue) =>
      setCustomValues((previous) => ({ ...previous, [key]: value })),
    shows,
    requires,
    label,
  };
}

export function EmploymentModelSelect({
  state,
  error,
  disabled,
  onChange,
}: {
  state: EmploymentCaptureState;
  error?: string;
  disabled?: boolean;
  /** Called instead of the plain model change (the form adjusts dates). */
  onChange?: (code: string) => void;
}) {
  const { setup, model } = state;
  if (!setup) return null;
  return (
    <div>
      <FieldLabel htmlFor="employmentModelCode">Employment model</FieldLabel>
      <select
        id="employmentModelCode"
        name="employmentModelCode"
        value={state.modelCode}
        onChange={(event) => (onChange ?? state.setModelCode)(event.target.value)}
        className={SELECT_CLASS}
        disabled={disabled}
        required
      >
        {setup.models.map((option) => (
          <option key={option.code} value={option.code}>
            {option.name}
          </option>
        ))}
      </select>
      {disabled ? <input type="hidden" name="employmentModelCode" value={state.modelCode} /> : null}
      {error ? (
        <FieldError>{error}</FieldError>
      ) : (
        <FieldHint>
          {model?.description ?? "Determines which details are captured and shown on the overview."}
          {setup.internalReference ? ` Internal reference ${setup.internalReference}.` : ""}
        </FieldHint>
      )}
      {setup.review ? (
        <p className="mt-2 flex items-start gap-1.5 text-xs font-medium text-warning-ink" role="note">
          <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          <span>Needs review: {setup.review.reason} Saving confirms the model shown.</span>
        </p>
      ) : null}
    </div>
  );
}

function CustomFieldInput({
  field,
  rule,
  state,
  error,
}: {
  field: CustomFieldDefinition;
  rule: ResolvedCapture;
  state: EmploymentCaptureState;
  error?: string;
}) {
  const setup = state.setup!;
  const name = customFieldInputName(field.key);
  const id = `cf-${field.key}`;
  const stored = setup.initialValues[field.key] ?? null;
  const initial = inputValueOf(field, stored) || (stored ? "" : (field.defaultValue ?? ""));
  const onText = (value: string) => state.setCustomValue(field.key, value);
  const labelText = (
    <>
      {field.label}
      {rule.required ? <span className="text-destructive"> *</span> : null}
    </>
  );
  const hint = field.helpText ?? field.description;

  if (rule.readOnly) {
    return (
      <div>
        <p className="text-sm font-medium">{field.label}</p>
        <p className="mt-2 text-sm">{initial || "—"}</p>
        <FieldHint>Read-only here.</FieldHint>
      </div>
    );
  }

  let control: React.ReactNode;
  switch (field.fieldType) {
    case "LONG_TEXT":
      control = (
        <Textarea id={id} name={name} defaultValue={initial} rows={3} className="mt-2" required={rule.required}
          maxLength={field.validation.maxLength} onChange={(event) => onText(event.target.value)} />
      );
      break;
    case "INTEGER":
    case "DECIMAL":
    case "CURRENCY":
    case "PERCENTAGE":
      control = (
        <Input id={id} name={name} defaultValue={initial} inputMode={field.fieldType === "INTEGER" ? "numeric" : "decimal"}
          className="mt-2 tabular-nums" required={rule.required} onChange={(event) => onText(event.target.value)} />
      );
      break;
    case "DATE":
      control = (
        <Input id={id} name={name} type="date" defaultValue={initial} className="mt-2" required={rule.required}
          min={field.validation.minDate} max={field.validation.maxDate} onChange={(event) => onText(event.target.value)} />
      );
      break;
    case "DATETIME":
      control = (
        <Input id={id} name={name} type="datetime-local" defaultValue={initial} className="mt-2" required={rule.required}
          onChange={(event) => onText(event.target.value)} />
      );
      break;
    case "BOOLEAN":
      control = (
        <select id={id} name={name} defaultValue={initial} className={SELECT_CLASS} required={rule.required}
          onChange={(event) => state.setCustomValue(field.key, event.target.value === "" ? null : event.target.value === "true")}>
          <option value="">—</option>
          <option value="true">Yes</option>
          <option value="false">No</option>
        </select>
      );
      break;
    case "SELECT":
      control = (
        <select id={id} name={name} defaultValue={initial} className={SELECT_CLASS} required={rule.required}
          onChange={(event) => onText(event.target.value)}>
          <option value="">—</option>
          {field.options.map((option) => (
            <option key={option.value} value={option.value}>{option.label}</option>
          ))}
        </select>
      );
      break;
    case "MULTI_SELECT": {
      const chosen = new Set(stored?.valueList ?? []);
      control = (
        <fieldset className="mt-2 flex flex-wrap gap-x-4 gap-y-2" aria-describedby={`${id}-hint`}>
          <input type="hidden" name={`${name}.present`} value="1" />
          {field.options.map((option) => (
            <label key={option.value} className="flex items-center gap-2 text-sm">
              <input type="checkbox" name={name} value={option.value} defaultChecked={chosen.has(option.value)} className="size-4"
                onChange={(event) => {
                  const form = event.currentTarget.form;
                  const values = form ? new FormData(form).getAll(name).map(String) : [];
                  state.setCustomValue(field.key, values);
                }} />
              {option.label}
            </label>
          ))}
        </fieldset>
      );
      break;
    }
    case "EMPLOYEE_REF":
    case "POSITION_REF":
    case "DEPARTMENT_REF":
    case "DOCUMENT_REF": {
      const options = setup.referenceOptions[field.fieldType] ?? [];
      control = (
        <select id={id} name={name} defaultValue={initial} className={SELECT_CLASS} required={rule.required}
          onChange={(event) => onText(event.target.value)}>
          <option value="">—</option>
          {options.map((option) => (
            <option key={option.value} value={option.value}>{option.label}</option>
          ))}
          {initial && !options.some((option) => option.value === initial) ? (
            <option value={initial}>{setup.fileNames[field.key] ?? "Current selection"}</option>
          ) : null}
        </select>
      );
      break;
    }
    case "FILE":
      control = (
        <div className="mt-2 space-y-2">
          {setup.fileNames[field.key] ? (
            <p className="text-sm">
              Current file: <span className="font-medium">{setup.fileNames[field.key]}</span>
              <label className="ml-3 inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                <input type="checkbox" name={`${name}.clear`} value="1" className="size-3.5" /> Remove
              </label>
            </p>
          ) : null}
          <Input id={id} name={name} type="file" accept=".pdf,.doc,.docx,image/*"
            required={rule.required && !setup.fileNames[field.key]} />
        </div>
      );
      break;
    default:
      control = (
        <Input id={id} name={name} type={field.fieldType === "URL" ? "url" : "text"} defaultValue={initial} className="mt-2"
          required={rule.required} maxLength={field.validation.maxLength} onChange={(event) => onText(event.target.value)} />
      );
  }

  return (
    <div className={field.fieldType === "LONG_TEXT" || field.fieldType === "MULTI_SELECT" ? "md:col-span-2" : undefined}>
      {field.fieldType === "MULTI_SELECT" ? <p className="text-sm font-medium">{labelText}</p> : <FieldLabel htmlFor={id}>{labelText}</FieldLabel>}
      {control}
      {error ? <FieldError>{error}</FieldError> : hint ? <FieldHint id={`${id}-hint`}>{hint}</FieldHint> : null}
    </div>
  );
}

/**
 * The model's configured custom fields, in overview order. Fields hidden by
 * the model or a condition are not rendered and therefore not submitted:
 * the server keeps whatever is stored for them.
 */
export function EmploymentCustomFields({
  state,
  fieldErrors,
  title = "Additional employment details",
}: {
  state: EmploymentCaptureState;
  fieldErrors?: Record<string, string>;
  title?: string;
}) {
  const { setup, capture, layout, catalog } = state;
  if (!setup || !capture || !layout) return null;
  const fields = orderedCustomCapture(layout, capture, catalog);
  if (fields.length === 0) return null;
  const byKey = new Map(setup.customFields.map((field) => [field.key, field]));
  return (
    <section aria-labelledby="employment-custom-fields">
      <div className="mb-4 flex items-center gap-2">
        <h2 id="employment-custom-fields" className="text-[0.9375rem] font-semibold text-heading">
          {title}
        </h2>
        <span className="text-xs text-muted-foreground">for {state.model?.name.toLowerCase()}</span>
      </div>
      <div className="grid gap-5 md:grid-cols-2">
        {fields.map((rule) => {
          const field = byKey.get(rule.key);
          if (!field) return null;
          return (
            <CustomFieldInput
              key={`${state.modelCode}:${field.key}`}
              field={field}
              rule={rule}
              state={state}
              error={fieldErrors?.[customFieldInputName(field.key)]}
            />
          );
        })}
      </div>
    </section>
  );
}

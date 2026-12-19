"use client";

import { useState, useSyncExternalStore, useTransition } from "react";
import Link from "next/link";

import { Input } from "@/components/ui/input";
import { checkAssetIdentifiers, type IdentifierWarning } from "@/src/modules/assets/actions/check-asset-identifiers";
import {
  COST_CERTAINTY_LABELS,
  DATE_PRECISION_LABELS,
  effectiveCostCertainty,
  effectiveDatePrecision,
  type CostCertainty,
  type DatePrecision,
} from "@/src/modules/assets/lib/asset-certainty";

const selectClass = "h-9 rounded-md border border-input bg-transparent px-3 text-sm";

// ── Standard / Advanced Add ───────────────────────────────────────────────

export type EntryMode = "standard" | "advanced";

const ENTRY_MODE_KEY = "turhc.assets.entryMode";

const ENTRY_MODE_EVENT = "turhc:asset-entry-mode";

function readEntryMode(): EntryMode {
  try {
    return window.localStorage.getItem(ENTRY_MODE_KEY) === "advanced" ? "advanced" : "standard";
  } catch {
    return "standard";
  }
}

function subscribeEntryMode(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(ENTRY_MODE_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(ENTRY_MODE_EVENT, onChange);
  };
}

/**
 * The viewer's last choice, remembered in this browser (a convenience; the
 * server never reads it). Standard when storage is blocked or unknown.
 */
export function useEntryMode(): [EntryMode, (mode: EntryMode) => void] {
  const stored = useSyncExternalStore(subscribeEntryMode, readEntryMode, () => "standard" as EntryMode);
  // Kept in state too, so the switch works when storage is blocked.
  const [chosen, setChosen] = useState<EntryMode | null>(null);
  const choose = (next: EntryMode) => {
    setChosen(next);
    try {
      window.localStorage.setItem(ENTRY_MODE_KEY, next);
      window.dispatchEvent(new Event(ENTRY_MODE_EVENT));
    } catch {
      // Not remembered; the switch still works for this page.
    }
  };
  return [chosen ?? stored, choose];
}

export function EntryModeSwitch({
  mode,
  onChange,
  hiddenFilled,
}: {
  mode: EntryMode;
  onChange: (mode: EntryMode) => void;
  /** Advanced-only fields that already hold a value (shown as a hint in Standard). */
  hiddenFilled: number;
}) {
  return (
    <div className="flex flex-wrap items-center gap-3" data-testid="entry-mode-switch">
      <div role="radiogroup" aria-label="How much to enter" className="inline-flex rounded-lg border border-border p-0.5">
        {(["standard", "advanced"] as const).map((value) => (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={mode === value}
            onClick={() => onChange(value)}
            className={`rounded-md px-3 py-1.5 text-sm font-medium ${
              mode === value ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"
            }`}
          >
            {value === "standard" ? "Standard" : "Advanced"}
          </button>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">
        {mode === "standard"
          ? hiddenFilled > 0
            ? `${hiddenFilled} more detail${hiddenFilled === 1 ? " is" : "s are"} filled in under Advanced and will be kept.`
            : "The essentials. Switch to Advanced for purchase records, warranty, notes and every detail."
          : "Every detail. Switching back keeps what you have typed."}
      </p>
    </div>
  );
}

/** Wraps fields that only show in Advanced. They stay in the form, so nothing typed is lost. */
export function AdvancedOnly({ mode, children, className = "" }: { mode: EntryMode; children: React.ReactNode; className?: string }) {
  return (
    <div className={`${mode === "advanced" ? "" : "hidden"} ${className}`.trim()} data-entry-level="advanced">
      {children}
    </div>
  );
}

// ── Dates with their certainty ────────────────────────────────────────────

const DATE_NEEDS_VALUE: readonly DatePrecision[] = ["EXACT", "MONTH", "YEAR", "ESTIMATED"];

/** Reshape a stored or typed value for the input that a precision uses. */
function valueFor(precision: DatePrecision, value: string): string {
  const year = value.slice(0, 4);
  const month = value.length >= 7 ? value.slice(5, 7) : "01";
  const day = value.length >= 10 ? value.slice(8, 10) : "01";
  if (!/^\d{4}$/.test(year)) return "";
  if (precision === "YEAR") return year;
  if (precision === "MONTH") return `${year}-${month}`;
  return `${year}-${month}-${day}`;
}

/**
 * A historical date and how certain it is: exact, month and year, year only,
 * approximate, unknown or not applicable. Unknown is kept apart from blank.
 */
export function HistoricalDateField({
  name,
  label,
  defaultDate,
  defaultPrecision,
  allowNotApplicable = false,
  required = false,
}: {
  name: "purchaseDate" | "receivedDate" | "warrantyEndsOn" | "assignedAt";
  label: string;
  defaultDate: string | null | undefined;
  defaultPrecision: string | null | undefined;
  allowNotApplicable?: boolean;
  /** The date box must be filled whenever the precision needs one. */
  required?: boolean;
}) {
  const initial = effectiveDatePrecision(defaultDate, defaultPrecision) ?? "EXACT";
  const [precision, setPrecision] = useState<DatePrecision>(initial);
  const [value, setValue] = useState(defaultDate ? valueFor(initial, defaultDate) : "");
  const needsValue = DATE_NEEDS_VALUE.includes(precision);
  const options = (Object.keys(DATE_PRECISION_LABELS) as DatePrecision[]).filter(
    (option) => allowNotApplicable || option !== "NOT_APPLICABLE" || initial === "NOT_APPLICABLE",
  );
  return (
    <div className="grid gap-1.5 text-sm" data-testid={`date-${name}`}>
      <span className="font-medium" id={`${name}-label`}>
        {label}
      </span>
      <div className="grid grid-cols-[minmax(0,1fr)_9.5rem] gap-2">
        {needsValue ? (
          <Input
            name={name}
            aria-labelledby={`${name}-label`}
            type={precision === "YEAR" ? "number" : precision === "MONTH" ? "month" : "date"}
            min={precision === "YEAR" ? 1900 : undefined}
            max={precision === "YEAR" ? 2100 : undefined}
            placeholder={precision === "YEAR" ? "e.g. 2019" : undefined}
            value={value}
            required={required}
            onChange={(event) => setValue(event.target.value)}
          />
        ) : (
          <div className="flex h-9 items-center rounded-md border border-dashed border-border px-3 text-muted-foreground">
            {DATE_PRECISION_LABELS[precision]}
          </div>
        )}
        {/* Named, so a returned draft fills it back in. Blank date + a date precision is read as "not recorded". */}
        <select
          name={`${name}Precision`}
          aria-label={`${label}: how certain`}
          value={precision}
          onChange={(event) => {
            const next = event.target.value as DatePrecision;
            setPrecision(next);
            if (DATE_NEEDS_VALUE.includes(next) && value) setValue(valueFor(next, value));
          }}
          className={selectClass}
        >
          {options.map((option) => (
            <option key={option} value={option}>
              {DATE_PRECISION_LABELS[option]}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}

// ── Cost with its certainty ───────────────────────────────────────────────

const COST_NEEDS_VALUE: readonly CostCertainty[] = ["KNOWN", "ESTIMATED"];

export function CostField({
  defaultCost,
  defaultCertainty,
  defaultCurrency,
  mode,
}: {
  defaultCost: string | null | undefined;
  defaultCertainty: string | null | undefined;
  defaultCurrency: string;
  mode: EntryMode;
}) {
  const [certainty, setCertainty] = useState<CostCertainty>(effectiveCostCertainty(defaultCost, defaultCertainty) ?? "KNOWN");
  const [cost, setCost] = useState(defaultCost ?? "");
  const needsValue = COST_NEEDS_VALUE.includes(certainty);
  return (
    <div className="grid gap-1.5 text-sm" data-testid="cost-field">
      <span className="font-medium" id="purchaseCost-label">
        Purchase cost
      </span>
      <div className="grid grid-cols-[minmax(0,1fr)_9.5rem] gap-2">
        {needsValue ? (
          <Input
            name="purchaseCost"
            aria-labelledby="purchaseCost-label"
            inputMode="decimal"
            value={cost}
            onChange={(event) => setCost(event.target.value)}
            placeholder="e.g. 0.00"
          />
        ) : (
          <div className="flex h-9 items-center rounded-md border border-dashed border-border px-3 text-muted-foreground">
            {certainty === "CONFIRMED_ZERO" ? "0.00" : COST_CERTAINTY_LABELS[certainty]}
          </div>
        )}
        <select
          name="purchaseCostCertainty"
          aria-label="Purchase cost: how certain"
          value={certainty}
          onChange={(event) => setCertainty(event.target.value as CostCertainty)}
          className={selectClass}
        >
          {(Object.keys(COST_CERTAINTY_LABELS) as CostCertainty[]).map((option) => (
            <option key={option} value={option}>
              {COST_CERTAINTY_LABELS[option]}
            </option>
          ))}
        </select>
      </div>
      <AdvancedOnly mode={mode}>
        <label className="mt-1 grid max-w-[8rem] gap-1.5">
          <span className="font-medium">Currency</span>
          <Input name="currencyCode" defaultValue={defaultCurrency} maxLength={3} />
        </label>
      </AdvancedOnly>
    </div>
  );
}

// ── Serial number and tag, with a duplicate warning ──────────────────────

/** A serial-number or tag input that warns, on leaving it, when another asset already has the value. */
export function IdentifierInput({
  name,
  label,
  defaultValue,
  placeholder,
  assetId,
  draftId,
  extraLabel,
}: {
  name: "serialNumber" | "assetTag";
  label: string;
  defaultValue: string;
  placeholder: string;
  assetId?: string;
  draftId?: string;
  extraLabel?: React.ReactNode;
}) {
  const [warnings, setWarnings] = useState<IdentifierWarning[]>([]);
  const [checking, startCheck] = useTransition();
  const check = (value: string) => {
    if (!value.trim()) {
      setWarnings([]);
      return;
    }
    startCheck(async () => {
      try {
        const found = await checkAssetIdentifiers({ [name]: value, assetId, draftId });
        setWarnings(found.filter((warning) => warning.field === name));
      } catch {
        setWarnings([]);
      }
    });
  };
  return (
    <label className="grid gap-1.5 text-sm">
      <span className="font-medium">
        {label}
        {extraLabel}
      </span>
      <Input
        name={name}
        defaultValue={defaultValue}
        placeholder={placeholder}
        onBlur={(event) => check(event.target.value)}
        aria-describedby={warnings.length ? `${name}-duplicate` : undefined}
      />
      {checking ? <span className="text-xs text-muted-foreground">Checking the register…</span> : null}
      {warnings.length > 0 ? (
        <span id={`${name}-duplicate`} role="status" className="text-xs text-warning-ink" data-testid={`${name}-duplicate`}>
          {warnings.map((warning, index) => (
            <span key={index} className="block">
              {warning.message}
              {warning.assetId ? (
                <>
                  {" "}
                  <Link href={`/assets/${warning.assetId}`} className="underline" target="_blank">
                    Open it
                  </Link>
                </>
              ) : null}
            </span>
          ))}
          <span className="block text-muted-foreground">Spaces, dashes and capitals are ignored when comparing.</span>
        </span>
      ) : null}
    </label>
  );
}

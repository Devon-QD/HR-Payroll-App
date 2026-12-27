"use client";

import type { ReactNode } from "react";
import { Check } from "lucide-react";

import { CONTRACT_STEPS, type ContractStep } from "@/src/modules/hr/lib/contract-form-steps";

/** The same step row as Add a person. */
export function ContractStepBar({ steps, step, onStep }: { steps: ContractStep[]; step: ContractStep; onStep: (step: ContractStep) => void }) {
  const at = steps.indexOf(step);
  return (
    <ol className="flex flex-wrap gap-2" aria-label="Steps">
      {steps.map((name, index) => (
        <li key={name}>
          <button
            type="button"
            aria-current={name === step ? "step" : undefined}
            onClick={() => onStep(name)}
            className="flex items-center gap-2 rounded-full border border-border px-3 py-1.5 text-sm text-muted-foreground hover:bg-muted aria-[current=step]:border-primary aria-[current=step]:font-medium aria-[current=step]:text-foreground"
          >
            {index < at && steps.includes("check") ? <Check className="size-3.5" aria-hidden /> : <span className="text-xs">{index + 1}</span>}
            {CONTRACT_STEPS[name]}
          </button>
        </li>
      ))}
    </ol>
  );
}

/** One part. The others stay on the page, out of sight, so every box is still sent. */
export function ContractFormPart({ name, step, children }: { name: ContractStep; step: ContractStep; children: ReactNode }) {
  return (
    <div data-contract-step={name} hidden={step !== name} role="group" aria-label={CONTRACT_STEPS[name]} className={step === name ? "space-y-8" : undefined}>
      {children}
    </div>
  );
}

/** The last part: what will be saved, in one list. */
export function ContractCheck({ rows, onStep }: { rows: { label: string; value: ReactNode; step: ContractStep }[]; onStep: (step: ContractStep) => void }) {
  return (
    <section data-testid="contract-check">
      <h2 className="text-[0.9375rem] font-semibold text-heading">Check it before you save</h2>
      <dl className="mt-3 divide-y divide-border rounded-xl border border-border bg-card">
        {rows.map((row) => (
          <div key={row.label} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 text-sm sm:px-5">
            <dt className="w-40 shrink-0 text-muted-foreground">{row.label}</dt>
            <dd className="min-w-0 flex-1 font-medium">{row.value}</dd>
            <dd>
              <button type="button" onClick={() => onStep(row.step)} className="px-2 py-1 font-medium text-primary underline-offset-4 hover:underline" aria-label={`Change ${row.label.toLowerCase()}`}>
                Change
              </button>
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

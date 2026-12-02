"use client";

import { useState, useTransition } from "react";

import { revealEmployeeIdentity } from "@/src/modules/hr/actions/reveal-employee-identity";
import type { RevealableIdentityField } from "@/src/modules/hr/lib/redact-identity";

/**
 * Masked identity value with an audited Reveal / Hide toggle. Only the mask
 * is sent with the page; the full value is fetched (and audited) on demand.
 */
export function IdentityReveal({
  employeeId,
  field,
  masked,
  label,
}: {
  employeeId: string;
  field: RevealableIdentityField;
  masked: string;
  /** Field name for the button's accessible label, e.g. "NIS number". */
  label: string;
}) {
  const [value, setValue] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const onReveal = () => {
    setError(null);
    startTransition(async () => {
      const result = await revealEmployeeIdentity(employeeId, field);
      if (result.ok) {
        setValue(result.value);
      } else {
        setError(result.message);
      }
    });
  };

  return (
    <span className="nx-reveal">
      <span className="tabular-nums" data-revealed={value ? "true" : undefined}>
        {value ?? masked}
      </span>
      {value ? (
        <button
          type="button"
          className="nx-reveal-button"
          onClick={() => setValue(null)}
          aria-label={`Hide ${label}`}
        >
          Hide
        </button>
      ) : (
        <button
          type="button"
          className="nx-reveal-button"
          onClick={onReveal}
          disabled={pending}
          aria-label={`Reveal ${label}`}
        >
          {pending ? "Revealing…" : "Reveal"}
        </button>
      )}
      {error ? (
        <span role="alert" className="nx-reveal-error">
          {error}
        </span>
      ) : null}
    </span>
  );
}

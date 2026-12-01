"use client";

import { ShieldAlert } from "lucide-react";

import { Textarea } from "@/components/ui/textarea";
import { OVERRIDE_REASON_MIN_LENGTH } from "@/src/modules/hr/lib/workflow-step-authority";

/**
 * Mandatory reason when acting on a workflow step assigned to someone else.
 * The server rejects the action without it and records an OVERRIDE audit
 * event with the reason.
 */
export function OverrideReasonField({
  id,
  value,
  onChange,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="space-y-1.5 border border-amber-500/40 bg-amber-500/10 p-3">
      <p className="flex items-start gap-1.5 text-xs font-medium text-amber-900 dark:text-amber-200">
        <ShieldAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
        This step is assigned to someone else. Acting on it is an override and
        is recorded in the audit log with your reason.
      </p>
      <label htmlFor={id} className="text-sm font-medium">
        Override reason (required)
      </label>
      <Textarea
        id={id}
        rows={2}
        required
        minLength={OVERRIDE_REASON_MIN_LENGTH}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={`Why you are acting instead of the assigned person (at least ${OVERRIDE_REASON_MIN_LENGTH} characters)`}
      />
    </div>
  );
}

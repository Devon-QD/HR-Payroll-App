"use client";

import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";
import { useToastAction } from "@/src/lib/use-toast-action";
import {
  saveEmployeeFilePackChoices,
  type PackChoicesState,
} from "@/src/modules/hr/actions/employee-file-pack-choices";
import {
  CHOOSABLE_CHECKLIST_ITEM_TYPES,
  checklistItemShortLabel,
  type EmployeeFileChecklistItemType,
} from "@/src/modules/hr/lib/employee-file-checklist";
import type { PackChoice } from "@/src/modules/hr/lib/employee-file-pack-choices";
import { submitKeepingValues } from "@/src/lib/use-keep-values-form-action";

const idle: PackChoicesState = { status: "idle", message: "" };

const HINTS: Partial<Record<EmployeeFileChecklistItemType, string>> = {
  POLICE_CERTIFICATE: "Certificate of character from the police service.",
  RESUME: "The CV the person gave when they were hired.",
  MARRIAGE_CERTIFICATE: "Can be marked not applicable per person.",
  ASSUMPTION_OF_DUTY: "Signed letter or form; can be marked not applicable.",
};

/** Settings → Employment setup: the one editor for which documents the employee file asks for. */
export function EmployeeFilePackForm({
  choices,
  canChange,
}: {
  choices: Record<string, PackChoice>;
  canChange: boolean;
}) {
  const router = useRouter();
  const [run, pending] = useToastAction(saveEmployeeFilePackChoices, idle, () =>
    router.refresh(),
  );
  return (
    <form onSubmit={submitKeepingValues(run)} className="space-y-4" data-testid="employee-file-pack-form">
      <ul className="divide-y divide-border/70">
        {CHOOSABLE_CHECKLIST_ITEM_TYPES.map((itemType) => (
          <li key={itemType} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
            <div className="min-w-0">
              <label htmlFor={`slot-${itemType}`} className="text-sm font-medium">
                {checklistItemShortLabel(itemType)}
              </label>
              {HINTS[itemType] ? (
                <p className="text-xs text-muted-foreground">{HINTS[itemType]}</p>
              ) : null}
            </div>
            <select
              id={`slot-${itemType}`}
              name={`slot:${itemType}`}
              defaultValue={choices[itemType] ?? "off"}
              disabled={!canChange || pending}
              className="h-9 rounded-lg border border-input bg-card px-3 text-sm"
              data-testid={`pack-slot-${itemType}`}
            >
              <option value="off">Not asked for</option>
              <option value="optional">Optional</option>
              <option value="required">Required</option>
            </select>
          </li>
        ))}
      </ul>
      <p className="text-sm text-muted-foreground">
        Required documents count towards each person&rsquo;s file being complete. A work permit is
        asked for on its own for anyone whose ID type is a passport or foreign ID. Documents already
        on a file are kept when you stop asking for them.
      </p>
      {canChange ? (
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : "Save"}
        </Button>
      ) : (
        <p className="text-xs text-muted-foreground">
          Only people who may manage employment setup can change this.
        </p>
      )}
    </form>
  );
}

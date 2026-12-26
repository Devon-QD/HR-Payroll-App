"use client";

import Link from "next/link";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { SettingsSectionChrome } from "@/src/components/settings/settings-section-chrome";
import { useChange } from "@/src/modules/governance/components/use-change";
import { saveWorkforceStatutoryDefaults } from "@/src/modules/payroll/actions/manage-workforce-statutory-defaults";
import {
  KNOWN_CATEGORIES,
  type StatutoryDefaults,
  type WorkforceStatutoryDefaults,
} from "@/src/modules/payroll/lib/workforce-statutory-defaults";

const GROUP_LABEL: Record<(typeof KNOWN_CATEGORIES)[number], string> = {
  EMPLOYEE: "Staff",
  AGENT: "Agents",
  BOARD: "Board members",
  CONTRACTOR: "Contractors",
};

const DEDUCTIONS: Array<{ key: keyof StatutoryDefaults; label: string }> = [
  { key: "exemptFromNis", label: "NIS" },
  { key: "exemptFromHealthSurcharge", label: "Health Surcharge" },
  { key: "exemptFromPaye", label: "PAYE" },
];

const NONE: StatutoryDefaults = { exemptFromNis: false, exemptFromHealthSurcharge: false, exemptFromPaye: false };

export type GroupProfileCounts = Record<string, { people: number; differ: number }>;

/** Settings → Statutory rates → Deductions by group. */
export function WorkforceStatutoryDefaultsSettings({
  defaults,
  counts,
  canManage,
}: {
  defaults: WorkforceStatutoryDefaults;
  counts: GroupProfileCounts;
  canManage: boolean;
}) {
  const change = useChange();
  const [draft, setDraft] = useState<WorkforceStatutoryDefaults>(() =>
    Object.fromEntries(KNOWN_CATEGORIES.map((group) => [group, { ...NONE, ...defaults[group] }])),
  );
  const set = (group: string, key: keyof StatutoryDefaults, taken: boolean) =>
    setDraft((current) => ({ ...current, [group]: { ...(current[group] ?? NONE), [key]: !taken } }));

  return (
    <SettingsSectionChrome
      title="Deductions by group"
      description="Which deductions a new payroll profile starts with, for each group. Each person keeps their own switches on their payroll profile: saving here changes no one's profile, and payroll warns when a profile takes a deduction its group does not."
    >
      <div className="overflow-x-auto">
        <table className="phone-cards w-full text-sm" data-testid="deductions-by-group">
          <thead>
            <tr className="border-b border-border text-left text-muted-foreground">
              <th className="py-2 pr-4 font-medium">Group</th>
              {DEDUCTIONS.map((deduction) => (
                <th key={deduction.key} className="py-2 pr-4 font-medium">Takes {deduction.label}</th>
              ))}
              <th className="py-2 font-medium">People now</th>
            </tr>
          </thead>
          <tbody>
            {KNOWN_CATEGORIES.map((group) => (
              <tr key={group} className="border-b border-border">
                <td className="py-2 pr-4">{GROUP_LABEL[group]}</td>
                {DEDUCTIONS.map((deduction) => (
                  <td key={deduction.key} data-label={`Takes ${deduction.label}`} className="py-2 pr-4">
                    <input
                      type="checkbox"
                      className="size-4"
                      aria-label={`${GROUP_LABEL[group]} take ${deduction.label}`}
                      data-testid={`group-${group}-${deduction.key}`}
                      disabled={!canManage || change.pending}
                      checked={!(draft[group] ?? NONE)[deduction.key]}
                      onChange={(event) => set(group, deduction.key, event.target.checked)}
                    />
                  </td>
                ))}
                <td data-label="People now" className="py-2 text-muted-foreground">
                  {counts[group]?.people ?? 0} with a payroll profile
                  {counts[group]?.differ ? (
                    <>
                      {" · "}
                      {group === "BOARD" ? (
                        <Link href="/payroll/board" className="underline underline-offset-2">
                          {counts[group]!.differ} set differently
                        </Link>
                      ) : (
                        `${counts[group]!.differ} set differently`
                      )}
                    </>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {change.error ? <p role="alert" className="mt-2 text-sm text-destructive">{change.error}</p> : null}
      {canManage ? (
        <div className="mt-4">
          <Button type="button" disabled={change.pending} onClick={() => change.run(() => saveWorkforceStatutoryDefaults({ defaults: draft }))}>
            Save
          </Button>
        </div>
      ) : null}
    </SettingsSectionChrome>
  );
}

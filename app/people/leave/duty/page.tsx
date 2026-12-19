import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { SettingsSectionChrome } from "@/src/components/settings/settings-section-chrome";
import { Term } from "@/src/components/ui/term";
import { formatDisplayDate } from "@/src/lib/format";
import { requireSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { DutyRulesForm } from "@/src/modules/hr/components/duty-rules-form";
import { listDutyForms, type DutyListRow } from "@/src/modules/hr/data/get-duty-sign-offs";
import { requireAuthenticatedCapabilities } from "@/src/modules/hr/data/require-people-access";
import { DUTY_DEFAULTS, DUTY_STATUS_LABEL, DUTY_TITLE } from "@/src/modules/hr/lib/duty-sign-off";
import { loadDutySettings } from "@/src/modules/hr/services/duty-sign-offs";

export const metadata: Metadata = { title: "Duty forms" };
export const dynamic = "force-dynamic";

function Forms({ rows, empty }: { rows: DutyListRow[]; empty: string }) {
  if (rows.length === 0) return <p className="text-sm text-muted-foreground">{empty}</p>;
  return (
    <ul className="divide-y divide-border text-sm">
      {rows.map((row) => (
        <li key={row.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2.5">
          <span><Link href={`/me/duty/${row.id}`} className="font-medium text-heading underline-offset-4 hover:underline">{row.name}</Link><span className="text-muted-foreground"> · {DUTY_TITLE[row.kind]} · {row.kind === "LEAVE" ? `back from ${row.about.toLowerCase()}` : row.about} · {row.day ? `at work ${formatDisplayDate(row.day)}` : `expected ${formatDisplayDate(row.expectedOn)}`}</span></span>
          <span className={row.notBack ? "font-medium text-warning-ink" : "text-muted-foreground"}>{row.notBack ? "Not at work" : DUTY_STATUS_LABEL[row.status]}</span>
        </li>
      ))}
    </ul>
  );
}

/** Settings → Leave → Duty forms: what is open, what is signed, and when a form is needed. */
export default async function DutySettingsPage() {
  const viewer = await requireAuthenticatedCapabilities();
  if (!viewer.canAny("leave.manage", "people.manage", "contracts.manage")) notFound();
  const organizationId = await requireSessionOrganizationId();
  const [forms, settings] = await Promise.all([listDutyForms(organizationId, viewer), loadDutySettings(organizationId)]);
  const rules = settings ?? DUTY_DEFAULTS;
  return (
    <SettingsSectionChrome title="Duty forms" description={
        <>
          A <Term code="RESUMPTION_OF_DUTY">resumption of duty</Term> is signed after leave, and an{" "}
          <Term code="ASSUMPTION_OF_DUTY">assumption of duty</Term> at the start of a contract. The employee signs, and
          their supervisor confirms the day.
        </>
      }>
      <section className="space-y-3 rounded-xl border border-border bg-card p-5" data-testid="duty-open">
        <h2 className="text-sm font-semibold text-heading">Open</h2>
        <Forms rows={forms.open} empty="Nothing is waiting." />
      </section>
      <section className="space-y-4 rounded-xl border border-border bg-card p-5">
        <h2 className="text-sm font-semibold text-heading">When a form is needed</h2>
        <DutyRulesForm key={JSON.stringify(rules)} current={{ on: rules.on, vacation: rules.vacation, otherLeaveDays: rules.otherLeaveDays, contracts: rules.contracts, popup: rules.popup }} canChange={viewer.can("leave.manage")} />
        {settings ? <p className="text-sm text-muted-foreground">Anyone due at work before {formatDisplayDate(settings.from)} is not asked.</p> : null}
      </section>
      <section className="space-y-3 rounded-xl border border-border bg-card p-5">
        <h2 className="text-sm font-semibold text-heading">Latest finished</h2>
        <Forms rows={forms.finished} empty="None yet." />
      </section>
    </SettingsSectionChrome>
  );
}

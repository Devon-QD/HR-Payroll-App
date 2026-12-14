import type { ReactNode } from "react";
import Link from "next/link";
import { ClipboardCheck } from "lucide-react";

import { CalmCard } from "@/src/components/record/detail";
import { PageAlert } from "@/src/components/ui/page-alert";
import { formatDisplayDate } from "@/src/lib/format";
import type { DutyListRow } from "@/src/modules/hr/data/get-duty-sign-offs";
import { DUTY_STATUS_LABEL, DUTY_TITLE } from "@/src/modules/hr/lib/duty-sign-off";

const LINK = "font-medium text-foreground underline underline-offset-4";

/** On a leave request or contract: where its form stands. */
export function DutyCard({ form, canOpen, children }: { form: DutyListRow; canOpen: boolean; children?: ReactNode }) {
  return (
    <CalmCard icon={ClipboardCheck} title={DUTY_TITLE[form.kind]}>
      <p className="text-sm" data-testid="duty-card">
        {DUTY_STATUS_LABEL[form.status]} · {form.day ? `at work from ${formatDisplayDate(form.day)}` : form.recalledFor ? `called back to work for ${formatDisplayDate(form.recalledFor)}` : `expected at work ${formatDisplayDate(form.expectedOn)}`}
        {canOpen ? <> · <Link href={`/me/duty/${form.id}`} className={LINK}>{form.reference}</Link></> : null}
      </p>
      {children ? <div className="mt-3">{children}</div> : null}
    </CalmCard>
  );
}

/** Who's Out: leave has ended, but nobody has confirmed they are back. */
export function ReturnsNotConfirmed({ forms }: { forms: DutyListRow[] }) {
  if (forms.length === 0) return null;
  return (
    <PageAlert className="mb-4" severity="warning" title="Return not confirmed" data-testid="returns-not-confirmed">
      <ul className="space-y-1">
        {forms.map((form) => <li key={form.id}><Link href={`/me/duty/${form.id}`} className={LINK}>{form.name}</Link> · expected {formatDisplayDate(form.expectedOn)}{form.notBack ? " · not at work" : form.day ? " · signed, waiting for the supervisor" : ""}</li>)}
      </ul>
    </PageAlert>
  );
}

/** On a pay run: a reminder to check, which never changes anyone's pay. */
export function DutyPayNotice({ forms }: { forms: { id: string; name: string; expectedOn: string; returning: boolean; notBack: boolean }[] }) {
  if (forms.length === 0) return null;
  return (
    <PageAlert className="mt-4" severity="warning" title={`${forms.length} duty ${forms.length === 1 ? "form is" : "forms are"} still open`} data-testid="pay-run-duty">
      <ul className="space-y-1">
        {forms.map((form) => <li key={form.id}><span className="font-medium text-foreground">{form.name}</span> · {form.returning ? "due back" : "due to start"} {formatDisplayDate(form.expectedOn)}{form.notBack ? " · reported not at work" : ""}</li>)}
      </ul>
      <p className="mt-2">Check with HR that they are at work. Their pay on this run has not been changed.</p>
    </PageAlert>
  );
}

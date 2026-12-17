import type { Metadata } from "next";
import { ShieldAlert } from "lucide-react";

import { NotFoundState } from "@/src/components/app/states/states";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { SectionHeading } from "@/src/components/ui/section-heading";
import { MfaSwitchForm } from "@/src/modules/admin/components/mfa-switch-form";
import { PayrollRetentionForm } from "@/src/modules/admin/components/payroll-retention-form";
import { RecordDeletionForm } from "@/src/modules/admin/components/record-deletion-form";
import { getPayrollRetention } from "@/src/modules/payroll/data/payroll-retention";
import { isRecordDeletionAllowed } from "@/src/modules/admin/data/record-deletion";
import { DELETABLE_RECORDS } from "@/src/modules/admin/lib/record-deletion";
import { isMfaEnforced } from "@/src/modules/auth/data/mfa-switch";
import { MFA_SWITCH_COVERS } from "@/src/modules/auth/lib/mfa-switch";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { requireAuthenticatedCapabilities } from "@/src/modules/hr/data/require-people-access";

export const metadata: Metadata = { title: "Security switches" };
export const dynamic = "force-dynamic";

/** Settings → Users & Security → Security switches: the two go-live switches. */
export default async function SecuritySwitchesPage() {
  const capabilities = await requireAuthenticatedCapabilities();
  if (!capabilities.can("administration.view")) return <NotFoundState />;
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) return <NotFoundState />;
  const [mfaOn, deletionOn, retention] = await Promise.all([
    isMfaEnforced(organizationId),
    isRecordDeletionAllowed(organizationId),
    getPayrollRetention(organizationId),
  ]);
  return (
    <PageShell size="md">
      <PageHeader
        title="Security switches"
        description="Two switches for the whole site. Before you go live, turn two-step verification on and deleting off."
      />
      {!mfaOn ? (
        <div className="flex gap-3 rounded-lg border border-warning/40 bg-warning/10 p-4 text-sm" data-testid="mfa-switch-off-warning">
          <ShieldAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          <p>
            <span className="font-semibold">Two-step verification is off for everyone.</span> Accounts are protected by
            their password only, including bank detail approvals and payment files.
          </p>
        </div>
      ) : null}
      <section id="two-step" aria-labelledby="two-step-heading" className="scroll-mt-28 space-y-4 rounded-xl border border-border bg-card p-5">
        <div className="space-y-1">
          <SectionHeading id="two-step-heading">Two-step verification</SectionHeading>
          <p className="text-sm text-muted-foreground">
            A code from an authenticator app protects sign-in and sensitive actions. You can switch it off for the
            whole site while you test.
          </p>
        </div>
        <MfaSwitchForm enabled={mfaOn} canChange={capabilities.can("administration.manage")} />
        <div className="space-y-1.5 border-t border-border pt-4 text-sm">
          <p className="font-medium text-heading">Switching it off turns off</p>
          <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
            {MFA_SWITCH_COVERS.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
          <p className="pt-1 text-xs text-muted-foreground">
            Authenticators people have already set up are kept and work again as soon as you switch this back on.
            Switching it on or off is recorded in the audit trail.
          </p>
        </div>
      </section>
      <section id="deleting" aria-labelledby="deleting-heading" className="scroll-mt-28 space-y-4 rounded-xl border border-border bg-card p-5">
        <div className="space-y-1">
          <SectionHeading id="deleting-heading">Deleting records</SectionHeading>
          <p className="text-sm text-muted-foreground">
            While you set up and test, entries made in error can be deleted. When you go live, switch this off so every
            record stays for audit.
          </p>
        </div>
        <RecordDeletionForm enabled={deletionOn} canChange={capabilities.canAny("administration.manage", "administration.manage_domain_setting")} />
        <div className="space-y-1.5 border-t border-border pt-4 text-sm">
          <p className="font-medium text-heading">What it covers</p>
          <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
            {DELETABLE_RECORDS.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
          <p className="pt-1 text-xs text-muted-foreground">
            Deleted entries are hidden, never erased: the record, its files and an audit entry with the reason are kept. Switching this on or off is itself recorded in the audit trail.
          </p>
        </div>
        <div id="payroll-records" className="scroll-mt-28 space-y-3 border-t border-border pt-4" data-testid="payroll-retention">
          <p className="text-sm text-muted-foreground">
            Posted pay runs can also be kept for a set time, even while deleting is on. A run still inside it has no
            Delete; fix it with a correction run.
          </p>
          <PayrollRetentionForm
            years={retention.years}
            canChange={capabilities.canAny("administration.manage", "administration.manage_domain_setting")}
          />
        </div>
      </section>
    </PageShell>
  );
}

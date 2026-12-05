import type { Metadata } from "next";
import { ShieldAlert } from "lucide-react";

import { NotFoundState } from "@/src/components/app/states/states";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { isMfaEnforced } from "@/src/modules/auth/data/mfa-switch";
import { MFA_SWITCH_COVERS } from "@/src/modules/auth/lib/mfa-switch";
import { MfaSwitchForm } from "@/src/modules/admin/components/mfa-switch-form";
import { requireAuthenticatedCapabilities } from "@/src/modules/hr/data/require-people-access";

export const metadata: Metadata = { title: "Two-step verification" };
export const dynamic = "force-dynamic";

/** Settings → System → Two-step verification: on normally, off only while testing. */
export default async function MfaSwitchPage() {
  const capabilities = await requireAuthenticatedCapabilities();
  if (!capabilities.can("administration.view")) return <NotFoundState />;
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) return <NotFoundState />;
  const enabled = await isMfaEnforced(organizationId);
  return (
    <PageShell size="md">
      <PageHeader
        title="Two-step verification"
        description="A code from an authenticator app protects sign-in and sensitive actions. You can switch it off for the whole site while you test; switch it back on before you go live."
      />
      {!enabled ? (
        <div className="flex gap-3 rounded-lg border border-warning/40 bg-warning/10 p-4 text-sm" data-testid="mfa-switch-off-warning">
          <ShieldAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          <p>
            <span className="font-semibold">Two-step verification is off for everyone.</span> Accounts are protected by
            their password only, including bank detail approvals and payment files.
          </p>
        </div>
      ) : null}
      <section className="space-y-4 rounded-xl border border-border bg-card p-5">
        <MfaSwitchForm enabled={enabled} canChange={capabilities.can("administration.manage")} />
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
    </PageShell>
  );
}

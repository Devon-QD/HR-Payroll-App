import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ShieldAlert, ShieldCheck } from "lucide-react";

import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { formatDisplayDate } from "@/src/lib/format";
import { safeRedirectPath } from "@/src/lib/safe-redirect";
import { getCurrentUser } from "@/src/modules/auth/data/get-current-user";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { isMfaEnforced } from "@/src/modules/auth/data/mfa-switch";
import { stepUpVerifyHref } from "@/src/modules/auth/data/require-recent-mfa";
import {
  MfaEnrolmentPanel,
  RegenerateRecoveryCodesForm,
} from "@/src/modules/auth/components/mfa-forms";
import { countRemainingRecoveryCodes } from "@/src/modules/auth/services/user-mfa";

export const metadata: Metadata = {
  title: "Security",
};

export const dynamic = "force-dynamic";

type SecurityPageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export default async function AccountSecurityPage({
  searchParams,
}: SecurityPageProps) {
  const [user, capabilities, query] = await Promise.all([
    getCurrentUser(),
    getUserCapabilities(),
    searchParams,
  ]);

  if (!user) {
    redirect("/login?next=/account/security");
  }

  const nextRaw = typeof query.next === "string" ? query.next : null;
  const continueHref = safeRedirectPath(nextRaw, "/");
  const prompted = query.prompt === "1";
  const mfa = capabilities?.mfa ?? null;
  const mfaEnforced = await isMfaEnforced(user.organizationId);
  const remainingCodes = user.mfaEnrolled
    ? await countRemainingRecoveryCodes(user.id)
    : 0;

  return (
    <PageShell className="max-w-3xl">
      <div className="space-y-3">
        <PageHeader
          title="Security"
          icon={ShieldCheck}
          description="Two-step verification protects your account with a code from an authenticator app on your phone."
        />
        {capabilities?.can("administration.view") ? (
          <p className="text-sm">
            <Link
              href="/settings/security"
              className="font-medium text-primary underline-offset-4 hover:underline"
              data-testid="mfa-site-switch-link"
            >
              Turn two-step verification on or off for everyone →
            </Link>
          </p>
        ) : null}
      </div>

      {!mfaEnforced ? (
        <div className="flex gap-3 rounded-lg border border-warning/40 bg-warning/10 p-4 text-sm" data-testid="mfa-off-notice">
          <ShieldAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          <p>
            Two-step verification is switched off for the whole site while it is being tested, so you won&apos;t be
            asked for a code. You can still set up an authenticator now; it will be used once it is switched back on.
          </p>
        </div>
      ) : null}

      {!user.mfaEnrolled && mfa?.required ? (
        <div className="flex gap-3 rounded-lg border border-warning/40 bg-warning/10 p-4 text-sm">
          <ShieldAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          <div className="space-y-1">
            <p className="font-medium">
              Your role requires two-step verification.
            </p>
            {mfa.status === "blocked" ? (
              <p>
                The set-up period has ended. Administration, HR and payroll
                access stays switched off until you finish setting it up.
              </p>
            ) : (
              <p>
                Set it up now
                {mfa.graceEndsAt
                  ? ` — after ${formatDisplayDate(mfa.graceEndsAt)} administration, HR and payroll access will be switched off until you do.`
                  : "."}
              </p>
            )}
            {prompted && mfa.status === "grace" ? (
              <p>
                <Link
                  href={continueHref}
                  className="font-medium underline underline-offset-4"
                >
                  Remind me next time
                </Link>
              </p>
            ) : null}
          </div>
        </div>
      ) : null}

      <section className="space-y-4 rounded-xl border border-border bg-card px-5 py-5 shadow-card">
        <h2 className="flex items-center gap-2 text-base font-semibold">
          <ShieldCheck className="size-4" aria-hidden />
          Authenticator app
        </h2>

        {user.mfaEnrolled ? (
          <div className="space-y-4 text-sm">
            <p>
              On. You will be asked for a code when you sign in and before
              sensitive actions (bank details, pay-run and ACH approval, role
              changes).
            </p>
            <p className="text-muted-foreground">
              Unused recovery codes: <strong>{remainingCodes}</strong> of 10.
            </p>
            <RegenerateRecoveryCodesForm />
            <p className="text-xs text-muted-foreground">
              Issuing new codes needs a recent verification —{" "}
              <Link
                className="underline underline-offset-4"
                href={stepUpVerifyHref("/account/security")}
              >
                verify now
              </Link>
              . New phone? Ask an administrator to reset your two-step
              verification, then set it up again.
            </p>
          </div>
        ) : (
          <MfaEnrolmentPanel continueHref={continueHref} />
        )}
      </section>
    </PageShell>
  );
}

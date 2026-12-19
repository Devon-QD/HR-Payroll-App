import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { KeyRound } from "lucide-react";

import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { safeRedirectPath } from "@/src/lib/safe-redirect";
import { StepUpForm } from "@/src/modules/auth/components/mfa-forms";
import { getCurrentUser } from "@/src/modules/auth/data/get-current-user";

export const metadata: Metadata = {
  title: "Confirm it's you",
};

export const dynamic = "force-dynamic";

type VerifyPageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

/** Step-up verification for sensitive actions (valid 15 minutes). */
export default async function StepUpVerifyPage({ searchParams }: VerifyPageProps) {
  const [user, query] = await Promise.all([getCurrentUser(), searchParams]);
  const next = safeRedirectPath(
    typeof query.next === "string" ? query.next : null,
    "/account/security",
  );

  if (!user) {
    redirect(`/login?next=${encodeURIComponent(`/account/security/verify?next=${next}`)}`);
  }

  if (!user.mfaEnrolled) {
    redirect(`/account/security?next=${encodeURIComponent(next)}`);
  }

  return (
    <PageShell className="max-w-xl">
      <PageHeader
        title="Confirm it's you"
        icon={KeyRound}
        description="This action handles sensitive data (bank details, payments or access rights). Enter a code from your authenticator app to continue."
      />
      <StepUpForm next={next} />
      <p className="text-xs text-muted-foreground">
        <Link href={next} className="underline underline-offset-4">
          Cancel
        </Link>
      </p>
    </PageShell>
  );
}

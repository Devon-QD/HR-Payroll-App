import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { UserAuthTokenPurpose } from "@/generated/prisma/client";
import { SetPasswordForm } from "@/src/modules/auth/components/password-link-forms";
import { SignInLoading } from "@/src/modules/auth/components/sign-in-loading";
import { peekAuthToken } from "@/src/modules/auth/services/auth-tokens";
import { SignInShell } from "@/src/modules/auth/components/sign-in-shell";

export const metadata: Metadata = {
  title: { absolute: "Set password" },
  // Never leak the token in the Referer header to linked pages.
  referrer: "no-referrer",
};

export const dynamic = "force-dynamic";

export default function SetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  return (
    <Suspense fallback={<SignInLoading />}>
      <SetPasswordContent searchParams={searchParams} />
    </Suspense>
  );
}

async function SetPasswordContent({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const { token = "" } = await searchParams;
  const link = await peekAuthToken(token);

  return (
    <SignInShell>
      {link ? (
        <SetPasswordForm
          token={token}
          email={link.user.email}
          firstName={link.user.firstName}
          isInvite={link.purpose === UserAuthTokenPurpose.INVITE}
        />
      ) : (
        <div className="flex flex-col gap-4 rounded-2xl border bg-card px-6 py-7 shadow-sm sm:px-8">
          <h1 className="font-heading text-lg font-semibold">
            This link has expired
          </h1>
          <p className="text-sm text-muted-foreground">
            Set-password links work once and expire after a short time. Request
            a fresh one and use the newest email.
          </p>
          <Link
            href="/login/forgot"
            className="text-sm font-medium text-primary underline-offset-4 hover:underline"
          >
            Send me a new link
          </Link>
        </div>
      )}
    </SignInShell>
  );
}

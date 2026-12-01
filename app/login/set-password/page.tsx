import type { Metadata } from "next";
import Link from "next/link";

import { UserAuthTokenPurpose } from "@/generated/prisma/client";
import { SetPasswordForm } from "@/src/modules/auth/components/password-link-forms";
import { peekAuthToken } from "@/src/modules/auth/services/auth-tokens";

export const metadata: Metadata = {
  title: { absolute: "Set password" },
  // Never leak the token in the Referer header to linked pages.
  referrer: "no-referrer",
};

export const dynamic = "force-dynamic";

export default async function SetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const { token = "" } = await searchParams;
  const link = await peekAuthToken(token);

  return (
    <div className="flex min-h-svh w-full items-center justify-center bg-background px-4 py-10 sm:px-6">
      <div className="w-full max-w-[420px]">
        {link ? (
          <SetPasswordForm
            token={token}
            email={link.user.email}
            firstName={link.user.firstName}
            isInvite={link.purpose === UserAuthTokenPurpose.INVITE}
          />
        ) : (
          <div className="flex flex-col gap-4 rounded-xl border bg-card px-6 py-7 shadow-sm sm:px-8">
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
      </div>
    </div>
  );
}

import type { Metadata } from "next";
import { Suspense } from "react";
import { redirect } from "next/navigation";

import { LoginMfaForm } from "@/src/modules/auth/components/mfa-forms";
import { SignInLoading } from "@/src/modules/auth/components/sign-in-loading";
import { readMfaChallenge } from "@/src/modules/auth/lib/mfa-challenge-cookie";
import { SignInShell } from "@/src/modules/auth/components/sign-in-shell";

export const metadata: Metadata = {
  title: "Two-step verification",
};

export const dynamic = "force-dynamic";

/** Second sign-in step. Only reachable with a fresh password challenge. */
export default function LoginMfaPage() {
  return (
    <Suspense fallback={<SignInLoading />}>
      <LoginMfaContent />
    </Suspense>
  );
}

async function LoginMfaContent() {
  if (!(await readMfaChallenge())) {
    redirect("/login");
  }

  return (
    <SignInShell>
      <LoginMfaForm />
    </SignInShell>
  );
}

import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { LoginMfaForm } from "@/src/modules/auth/components/mfa-forms";
import { readMfaChallenge } from "@/src/modules/auth/lib/mfa-challenge-cookie";

export const metadata: Metadata = {
  title: "Two-step verification",
};

export const dynamic = "force-dynamic";

/** Second sign-in step. Only reachable with a fresh password challenge. */
export default async function LoginMfaPage() {
  if (!(await readMfaChallenge())) {
    redirect("/login");
  }

  return (
    <div className="flex min-h-svh w-full items-center justify-center bg-background px-4 py-10 sm:px-6">
      <div className="w-full max-w-[420px]">
        <LoginMfaForm />
      </div>
    </div>
  );
}

import type { Metadata } from "next";

import { ForgotPasswordForm } from "@/src/modules/auth/components/password-link-forms";
import { SignInShell } from "@/src/modules/auth/components/sign-in-shell";

export const metadata: Metadata = {
  title: { absolute: "Reset password" },
};

export const dynamic = "force-dynamic";

export default function ForgotPasswordPage() {
  return (
    <SignInShell>
      <ForgotPasswordForm />
    </SignInShell>
  );
}

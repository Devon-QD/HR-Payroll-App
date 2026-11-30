import type { Metadata } from "next";

import { ForgotPasswordForm } from "@/src/modules/auth/components/password-link-forms";

export const metadata: Metadata = {
  title: { absolute: "Reset password" },
};

export const dynamic = "force-dynamic";

export default function ForgotPasswordPage() {
  return (
    <div className="flex min-h-svh w-full items-center justify-center bg-background px-4 py-10 sm:px-6">
      <div className="w-full max-w-[420px]">
        <ForgotPasswordForm />
      </div>
    </div>
  );
}

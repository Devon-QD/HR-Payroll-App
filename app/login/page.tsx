import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import { Suspense } from "react";
import { redirect } from "next/navigation";

import { buildDescription, buildLabel } from "@/src/config/app.config";
import { LoginForm } from "@/src/modules/auth/components/login-form";
import { SignInShell } from "@/src/modules/auth/components/sign-in-shell";
import { getLoginBranding } from "@/src/modules/admin/data/get-application-chrome";
import { getCurrentUser } from "@/src/modules/auth/data/get-current-user";

export async function generateMetadata(): Promise<Metadata> {
  const chrome = await getLoginBranding();
  const name = chrome.organizationName.trim();
  return {
    title: {
      absolute: name ? `Sign in · ${name}` : "Sign in",
    },
  };
}

export const dynamic = "force-dynamic";

/**
 * Sign in, in the layout chosen in Settings → Appearance (split by
 * default; see SignInShell).
 */
export default async function LoginPage() {
  const [user, chrome, requestHeaders] = await Promise.all([
    getCurrentUser(),
    getLoginBranding(),
    headers(),
  ]);

  // Cookie-set during sign-in re-renders this page. Redirecting that
  // action render produces HTML instead of an action response.
  const isServerAction = Boolean(requestHeaders.get("next-action"));

  if (user?.isActive && !isServerAction) {
    redirect("/");
  }

  return (
    <SignInShell framed>
      <h1 className="text-2xl font-semibold text-heading">Sign in</h1>
      <p className="mt-1 mb-6 text-sm text-muted-foreground">Use your email or user name.</p>
      <Suspense fallback={null}>
        <LoginForm shortName={chrome.shortName} organizationName={chrome.organizationName} plain />
      </Suspense>

      <p className="mt-10 text-center text-xs text-foreground">
        <Link href="/privacy" className="underline-offset-4 hover:underline">
          Privacy notice
        </Link>
      </p>
      <p
        className="mt-2 text-center font-mono text-xs text-muted-foreground"
        title={buildDescription()}
        data-testid="build-label"
      >
        {buildLabel()}
      </p>
    </SignInShell>
  );
}

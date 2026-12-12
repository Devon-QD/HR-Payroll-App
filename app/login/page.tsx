import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import { Suspense } from "react";
import { redirect } from "next/navigation";

import { ProductSignature } from "@/src/components/brand/product-signature";
import { LoginForm } from "@/src/modules/auth/components/login-form";
import { SignInLoading } from "@/src/modules/auth/components/sign-in-loading";
import { SignInShell } from "@/src/modules/auth/components/sign-in-shell";
import { signInHeading } from "@/src/modules/auth/lib/sign-in-heading";
import { getLoginBranding } from "@/src/modules/admin/data/get-application-chrome";
import { getCurrentUser } from "@/src/modules/auth/data/get-current-user";

export async function generateMetadata(): Promise<Metadata> {
  const chrome = await getLoginBranding();
  const product = chrome.environmentLabel
    ? `${chrome.displayName} (${chrome.environmentLabel})`
    : chrome.displayName;
  return {
    title: {
      absolute: `Sign in · ${product}`,
    },
  };
}

export const dynamic = "force-dynamic";

/**
 * Sign in, in the layout chosen in Settings → Appearance (split by
 * default; see SignInShell).
 *
 * Sync so the wait is the sign-in card, not the home-page skeleton in
 * `app/loading.tsx`.
 */
export default function LoginPage() {
  return (
    <Suspense fallback={<SignInLoading />}>
      <LoginPageContent />
    </Suspense>
  );
}

async function LoginPageContent() {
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
    <SignInShell
      framed
      footer={
        <div className="mt-4 text-center">
          <p className="text-xs">
            <Link href="/privacy" className="font-medium text-primary underline underline-offset-4">
              Privacy notice
            </Link>
          </p>
          <ProductSignature className="mt-2" />
        </div>
      }
    >
      <h1 className="mb-6 text-center text-xl font-semibold tracking-tight text-heading">
        {signInHeading(chrome.shortName)}
      </h1>
      <Suspense fallback={null}>
        <LoginForm shortName={chrome.shortName} organizationName={chrome.organizationName} plain />
      </Suspense>
    </SignInShell>
  );
}

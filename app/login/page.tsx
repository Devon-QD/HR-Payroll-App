import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import { Suspense } from "react";
import { redirect } from "next/navigation";

import { ProductSignature } from "@/src/components/brand/product-signature";
import { LoginForm } from "@/src/modules/auth/components/login-form";
import { SignInShell } from "@/src/modules/auth/components/sign-in-shell";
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
      {/* The brand, centred above the fields, introduces the card (owner, 4 Dec 2026); the heading stays for screen readers. */}
      <h1 className="sr-only">Sign in</h1>
      <Suspense fallback={null}>
        <LoginForm shortName={chrome.shortName} organizationName={chrome.organizationName} plain />
      </Suspense>

      <p className="mt-10 text-center text-xs text-foreground">
        <Link href="/privacy" className="underline-offset-4 hover:underline">
          Privacy notice
        </Link>
      </p>
      <ProductSignature className="mt-3" />
    </SignInShell>
  );
}

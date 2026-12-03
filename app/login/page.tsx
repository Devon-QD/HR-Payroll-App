import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import { Suspense } from "react";
import { redirect } from "next/navigation";

import { buildDescription, buildLabel } from "@/src/config/app.config";
import { LoginForm } from "@/src/modules/auth/components/login-form";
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
    <div className="flex min-h-svh w-full items-center justify-center bg-background px-4 py-10 sm:px-6">
      <div className="w-full max-w-[420px]">
        {chrome.logoVersion ? (
          // eslint-disable-next-line @next/next/no-img-element -- small versioned logo from settings
          <img
            src={`/brand-logo?v=${chrome.logoVersion}`}
            alt={chrome.organizationName}
            className="mx-auto mb-6 h-16 w-auto object-contain"
            data-testid="login-logo"
          />
        ) : null}
        <Suspense fallback={null}>
          <LoginForm
            shortName={chrome.shortName}
            organizationName={chrome.organizationName}
          />
        </Suspense>

        <p className="mt-8 text-center text-xs text-neutral-800">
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
      </div>
    </div>
  );
}

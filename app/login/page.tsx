import type { CSSProperties } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import { Suspense } from "react";
import { redirect } from "next/navigation";

import { EdgeConnectLockup } from "@/src/components/brand/edgeconnect-lockup";
import { ProductSignature } from "@/src/components/brand/product-signature";
import { LoginForm } from "@/src/modules/auth/components/login-form";
import { LoginIllustration } from "@/src/modules/auth/components/login-illustration";
import { getLoginBranding } from "@/src/modules/admin/data/get-application-chrome";
import { getCurrentUser } from "@/src/modules/auth/data/get-current-user";
import { getLoginLook } from "@/src/modules/appearance/data/get-login-backdrop";
import { mixHexToward } from "@/src/modules/appearance/lib/login-colours";
import { backdropOverlayOpacity, backdropPosition } from "@/src/modules/appearance/lib/login-backdrop";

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

function initials(name: string): string {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]!.toUpperCase())
      .join("") || "HR"
  );
}

/**
 * Sign in: a split page. The left panel shows the organisation's backdrop
 * (its own photo, or the built-in illustration in its colours); the right
 * panel holds the form. On phones the backdrop becomes a short banner.
 */
export default async function LoginPage() {
  const [user, chrome, look, requestHeaders] = await Promise.all([
    getCurrentUser(),
    getLoginBranding(),
    getLoginLook(),
    headers(),
  ]);

  // Cookie-set during sign-in re-renders this page. Redirecting that
  // action render produces HTML instead of an action response.
  const isServerAction = Boolean(requestHeaders.get("next-action"));

  if (user?.isActive && !isServerAction) {
    redirect("/");
  }

  const { backdrop } = look;
  const overlayColour = backdrop.tone === "dark" ? "#0b1220" : look.brandDeepHex;
  // The page takes the organisation's colour before anyone signs in.
  const brandStyle = {
    "--primary": look.brandHex,
    "--primary-hover": mixHexToward(look.brandHex, "#000000", 0.16),
    "--ring": look.brandHex,
  } as CSSProperties;

  return (
    <div className="grid min-h-svh w-full bg-white lg:grid-cols-[minmax(0,1.15fr)_minmax(26rem,1fr)]" style={brandStyle}>
      <section
        className="relative isolate h-44 overflow-hidden sm:h-56 lg:h-auto"
        style={{ background: `linear-gradient(150deg, ${look.brandDeepHex}, ${mixHexToward(look.brandDeepHex, "#0b1220", 0.35)})` }}
        aria-label="Welcome"
        data-testid="login-backdrop"
        data-kind={backdrop.imageVersion ? "image" : "illustration"}
      >
        {backdrop.imageVersion ? (
          <div
            className="absolute inset-0 -z-10 bg-cover"
            style={{
              backgroundImage: `url(/login-backdrop?v=${backdrop.imageVersion})`,
              backgroundPosition: backdropPosition(backdrop.focus),
            }}
            aria-hidden
          />
        ) : (
          <LoginIllustration
            brand={look.brandHex}
            areas={look.areaHexes}
            className="absolute inset-x-6 top-28 bottom-6 -z-10 hidden h-auto w-[calc(100%-3rem)] lg:block xl:inset-x-10 xl:w-[calc(100%-5rem)]"
          />
        )}
        {backdrop.imageVersion && backdrop.overlay !== "none" ? (
          <div
            className="absolute inset-0 -z-10"
            style={{ background: overlayColour, opacity: backdropOverlayOpacity(backdrop.overlay) }}
            aria-hidden
          />
        ) : null}
        <div className="flex h-full flex-col justify-end p-6 sm:p-8 lg:justify-start lg:p-12">
          <p className="text-2xl font-semibold tracking-tight text-white drop-shadow-sm sm:text-3xl lg:text-4xl">
            Welcome back
          </p>
          <p className="mt-1 max-w-sm text-sm text-white/85 drop-shadow-sm lg:text-base">
            {chrome.organizationName || "People, leave and payroll in one place."}
          </p>
        </div>
      </section>

      <main className="flex items-center justify-center px-6 py-10 sm:px-10">
        <div className="w-full max-w-[400px]">
          <div className="mb-8 flex items-center gap-3">
            {chrome.logoVersion ? (
              // eslint-disable-next-line @next/next/no-img-element -- small versioned logo from settings
              <img
                src={`/brand-logo?v=${chrome.logoVersion}`}
                alt={chrome.organizationName}
                className="h-12 w-auto object-contain"
                data-testid="login-logo"
              />
            ) : (
              <span
                className="flex size-10 items-center justify-center rounded-xl text-sm font-bold text-white"
                style={{ background: look.brandHex }}
                aria-hidden
              >
                {initials(chrome.shortName || chrome.organizationName)}
              </span>
            )}
          </div>
          <h1 className="text-2xl font-semibold text-heading">Sign in</h1>
          <p className="mt-1 mb-6 text-sm text-muted-foreground">Use your email or user name.</p>
          <Suspense fallback={null}>
            <LoginForm shortName={chrome.shortName} organizationName={chrome.organizationName} plain />
          </Suspense>

          <p className="mt-10 text-center text-xs text-neutral-800">
            <Link href="/privacy" className="underline-offset-4 hover:underline">
              Privacy notice
            </Link>
          </p>
          {/* EdgeConnect product brand + footer (the organisation's own logo stays above). */}
          <div className="ec-on-light ec-rule-light mt-8 flex flex-col items-center gap-3 border-t pt-6">
            <EdgeConnectLockup size="sm" />
            <ProductSignature />
          </div>
        </div>
      </main>
    </div>
  );
}

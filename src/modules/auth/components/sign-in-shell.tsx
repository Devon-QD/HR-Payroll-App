import type { CSSProperties, ReactNode } from "react";
import { Suspense } from "react";

import { EdgeConnectLockup } from "@/src/components/brand/edgeconnect-lockup";
import { EnvironmentBadge } from "@/src/components/brand/environment-badge";
import { getLoginBranding } from "@/src/modules/admin/data/get-application-chrome";
import { getLoginLook } from "@/src/modules/appearance/data/get-login-backdrop";
import { mixHexToward } from "@/src/modules/appearance/lib/login-colours";
import { SignInLoading } from "@/src/modules/auth/components/sign-in-loading";
import { gradientWash } from "@/src/modules/auth/lib/sign-in-wash";

/** The card the form sits on. */
const FLOATING_CARD =
  "w-full rounded-2xl border border-border/80 bg-card px-6 py-7 text-card-foreground shadow-[0_24px_64px_-16px_rgba(11,18,32,0.45)] ring-1 ring-black/5 sm:px-8 sm:py-8";

/**
 * Every sign-in page (/login, /login/forgot, /login/mfa,
 * /login/set-password): a centred card on a soft wash of the organisation's
 * colours, no image. The only layout (owner, 13 Dec 2026); a layout or
 * sign-in background saved earlier stays in domain_settings, unused.
 *
 * The EdgeConnect lockup sits at the top of the card (`framed` content).
 * `footer` renders under the card (privacy, product signature), so the
 * form stays the card and the legal lines sit outside it.
 *
 * Sync on purpose: the fallback is a sign-in card, not the app-wide
 * dashboard skeleton from `app/loading.tsx`.
 */
export function SignInShell({
  children,
  framed = false,
  footer = null,
}: {
  children: ReactNode;
  framed?: boolean;
  footer?: ReactNode;
}) {
  return (
    <Suspense fallback={<SignInLoading />}>
      <SignInShellLoaded framed={framed} footer={footer}>
        {children}
      </SignInShellLoaded>
    </Suspense>
  );
}

async function SignInShellLoaded({
  children,
  framed = false,
  footer = null,
}: {
  children: ReactNode;
  framed?: boolean;
  footer?: ReactNode;
}) {
  const [chrome, look] = await Promise.all([getLoginBranding(), getLoginLook()]);
  // The page takes the organisation's colour before anyone signs in.
  // globals.css derives --primary from these, for light and dark.
  const brandStyle = {
    "--palette-primary": look.brandHex,
    "--palette-primary-hover": mixHexToward(look.brandHex, "#000000", 0.16),
  } as CSSProperties;

  // EdgeConnect is the only product brand on the sign-in pages (owner, 4 Dec 2026):
  // no organisation logo. A test server says so beside the lockup.
  const logo = (
    <>
      <EdgeConnectLockup size="lg" />
      <EnvironmentBadge label={chrome.environmentLabel} />
    </>
  );

  const content = framed ? (
    <div className={FLOATING_CARD} data-testid="login-card">
      <div className="mb-7 flex flex-col items-center gap-2 text-center" data-testid="sign-in-brand">
        {logo}
      </div>
      {children}
    </div>
  ) : (
    // Pages that bring their own card (forgot password, MFA, set password):
    // the brand sits on a small card of its own above, then their card.
    <div className="space-y-3">
      <div
        className="flex flex-col items-center gap-2 rounded-2xl bg-card px-6 py-4 text-center shadow-[0_24px_64px_-16px_rgba(11,18,32,0.45)]"
        data-testid="sign-in-brand"
      >
        {logo}
      </div>
      <div className="rounded-2xl shadow-[0_24px_64px_-16px_rgba(11,18,32,0.45)]" data-testid="login-card">
        {children}
      </div>
    </div>
  );

  return (
    <div
      className="relative isolate flex min-h-svh w-full flex-col items-center justify-center overflow-x-clip px-4 py-10 sm:px-6"
      style={brandStyle}
      data-testid="login-layout"
      data-sign-in-shell=""
      data-layout="gradient"
    >
      <div
        className="fixed inset-y-0 left-0 -z-10 w-screen"
        style={{ background: gradientWash(look.brandHex, look.areaHexes) }}
        aria-hidden
        data-testid="login-backdrop"
        data-kind="gradient"
      />
      <main className="w-full max-w-[420px]">
        {content}
        {footer}
      </main>
    </div>
  );
}

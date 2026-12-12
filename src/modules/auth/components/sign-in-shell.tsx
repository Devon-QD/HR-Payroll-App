import type { CSSProperties, ReactNode } from "react";
import { Suspense } from "react";

import { EdgeConnectLockup } from "@/src/components/brand/edgeconnect-lockup";
import { EnvironmentBadge } from "@/src/components/brand/environment-badge";
import { getLoginBranding } from "@/src/modules/admin/data/get-application-chrome";
import { getLoginLook } from "@/src/modules/appearance/data/get-login-backdrop";
import { overlayOnFullBleed } from "@/src/modules/appearance/lib/login-backdrop";
import { mixHexToward } from "@/src/modules/appearance/lib/login-colours";
import { SignInLoading } from "@/src/modules/auth/components/sign-in-loading";
import {
  backdropWash,
  gradientWash,
  SignInBackdropArt,
} from "@/src/modules/auth/components/sign-in-backdrop-art";

/** The card the form sits on in the Full background and Minimal layouts. */
const FLOATING_CARD =
  "w-full rounded-2xl border border-border/80 bg-card px-6 py-7 text-card-foreground shadow-[0_24px_64px_-16px_rgba(11,18,32,0.45)] ring-1 ring-black/5 sm:px-8 sm:py-8";

/**
 * Every sign-in page (/login, /login/forgot, /login/mfa,
 * /login/set-password) in the layout chosen in Settings → Appearance:
 *
 * - split (default): the backdrop on the left, the form on the right; on
 *   phones the backdrop is a short banner above the form;
 * - backdrop: the image or illustration fills the screen and the form
 *   floats on a solid card in the centre (phones: the card over the image);
 * - gradient ("Minimal"): a centred card on a soft wash of the
 *   organisation's colours, no image.
 *
 * The EdgeConnect lockup sits at the top of the form panel (split) or the
 * card (`framed` content in the card layouts). The sign-in page puts its
 * heading in the card; this shell does not repeat a tagline over the photo.
 * With the background switched off in Settings, split and backdrop show
 * the plain organisation colour.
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
  const { backdrop, layout } = look;
  const kind = !backdrop.showOnSignIn ? "plain" : backdrop.imageVersion ? "image" : "illustration";
  // The page takes the organisation's colour before anyone signs in.
  // globals.css derives --primary from these, for light and dark.
  const brandStyle = {
    "--palette-primary": look.brandHex,
    "--palette-primary-hover": mixHexToward(look.brandHex, "#000000", 0.16),
  } as CSSProperties;

  const art = (illustrationClassName: string, overlay = backdrop.overlay) => (
    <SignInBackdropArt
      show={backdrop.showOnSignIn}
      imageVersion={backdrop.imageVersion}
      overlay={overlay}
      tone={backdrop.tone}
      focus={backdrop.focus}
      brandHex={look.brandHex}
      brandDeepHex={look.brandDeepHex}
      areaHexes={look.areaHexes}
      illustrationClassName={illustrationClassName}
    />
  );

  // EdgeConnect is the only product brand on the sign-in pages (owner, 4 Dec 2026):
  // no organisation logo. A test server says so beside the lockup.
  const logo = (
    <>
      <EdgeConnectLockup size="lg" />
      <EnvironmentBadge label={chrome.environmentLabel} />
    </>
  );

  if (layout === "split") {
    return (
      <div
        className="grid min-h-svh w-full bg-card lg:grid-cols-[minmax(0,1.15fr)_minmax(26rem,1fr)]"
        style={brandStyle}
        data-testid="login-layout"
        data-sign-in-shell=""
        data-layout="split"
      >
        <section
          className="relative isolate h-44 overflow-hidden sm:h-56 lg:h-auto"
          style={{ background: backdropWash(look.brandDeepHex) }}
          aria-label="Welcome"
          data-testid="login-backdrop"
          data-kind={kind}
        >
          {art(
            "absolute inset-x-6 top-28 bottom-6 -z-10 hidden h-auto w-[calc(100%-3rem)] lg:block xl:inset-x-10 xl:w-[calc(100%-5rem)]",
          )}
          <div className="flex h-full flex-col justify-end p-6 sm:p-8 lg:justify-start lg:p-12">
            <p className="text-2xl font-semibold tracking-tight text-white drop-shadow-sm sm:text-3xl lg:text-4xl">
              Welcome back
            </p>
          </div>
        </section>

        <main className="flex items-center justify-center px-6 py-10 sm:px-10">
          <div className="w-full max-w-[400px]">
            <div className="mb-8 flex flex-col items-center gap-2 text-center" data-testid="sign-in-brand">
              {logo}
            </div>
            {children}
            {footer}
          </div>
        </main>
      </div>
    );
  }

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

  const column = (
    <div className="w-full max-w-[420px]">
      {content}
      {/* No photo: the legal lines sit on the dark organisation colour. */}
      {footer && layout === "backdrop" && kind !== "image" ? (
        <div className="[&_*]:text-white!">{footer}</div>
      ) : (
        footer
      )}
    </div>
  );

  if (layout === "backdrop") {
    return (
      <div
        className="relative isolate flex min-h-svh w-full flex-col overflow-x-clip"
        style={brandStyle}
        data-testid="login-layout"
        data-sign-in-shell=""
        data-layout="backdrop"
      >
        {/* Fixed, so a long form scrolls over a still background; 100vw
            also covers the page's reserved scrollbar gutter. */}
        <div
          className="fixed inset-y-0 left-0 -z-10 isolate w-screen overflow-hidden"
          style={{ background: backdropWash(look.brandDeepHex) }}
          aria-hidden
          data-testid="login-backdrop"
          data-kind={kind}
        >
          {art(
            "absolute inset-0 -z-10 m-auto h-full max-h-[52rem] w-full max-w-[72rem] p-6 opacity-70 sm:p-12",
            overlayOnFullBleed(backdrop.overlay),
          )}
        </div>
        <main className="flex flex-1 items-center justify-center px-4 py-10 sm:px-6">{column}</main>
      </div>
    );
  }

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
      <main className="w-full max-w-[420px]">{column}</main>
    </div>
  );
}

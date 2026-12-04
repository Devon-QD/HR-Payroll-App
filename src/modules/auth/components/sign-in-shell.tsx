import type { CSSProperties, ReactNode } from "react";

import { getLoginBranding } from "@/src/modules/admin/data/get-application-chrome";
import { getLoginLook } from "@/src/modules/appearance/data/get-login-backdrop";
import { mixHexToward } from "@/src/modules/appearance/lib/login-colours";
import {
  backdropWash,
  gradientWash,
  SignInBackdropArt,
} from "@/src/modules/auth/components/sign-in-backdrop-art";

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
 * `framed` content (the sign-in form) gets the logo and, in the card
 * layouts, the card; other pages pass their own card.
 */
export async function SignInShell({ children, framed = false }: { children: ReactNode; framed?: boolean }) {
  const [chrome, look] = await Promise.all([getLoginBranding(), getLoginLook()]);
  const { backdrop, layout } = look;
  const kind = backdrop.imageVersion ? "image" : "illustration";
  // The page takes the organisation's colour before anyone signs in.
  // globals.css derives --primary from these, for light and dark.
  const brandStyle = {
    "--palette-primary": look.brandHex,
    "--palette-primary-hover": mixHexToward(look.brandHex, "#000000", 0.16),
  } as CSSProperties;

  const art = (illustrationClassName: string) => (
    <SignInBackdropArt
      imageVersion={backdrop.imageVersion}
      overlay={backdrop.overlay}
      tone={backdrop.tone}
      focus={backdrop.focus}
      brandHex={look.brandHex}
      brandDeepHex={look.brandDeepHex}
      areaHexes={look.areaHexes}
      illustrationClassName={illustrationClassName}
    />
  );

  const logo = chrome.logoVersion ? (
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
  );

  const welcomeName = chrome.organizationName || "People, leave and payroll in one place.";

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
            <p className="mt-1 max-w-sm text-sm text-white/85 drop-shadow-sm lg:text-base">{welcomeName}</p>
          </div>
        </section>

        <main className="flex items-center justify-center px-6 py-10 sm:px-10">
          <div className="w-full max-w-[400px]">
            {framed ? <div className="mb-8 flex items-center gap-3">{logo}</div> : null}
            {children}
          </div>
        </main>
      </div>
    );
  }

  const content = framed ? (
    <div className={FLOATING_CARD} data-testid="login-card">
      <div className="mb-6 flex items-center gap-3">
        {logo}
        {chrome.organizationName && !chrome.logoVersion ? (
          <span className="min-w-0 text-sm font-medium text-muted-foreground">{chrome.organizationName}</span>
        ) : null}
      </div>
      {children}
    </div>
  ) : (
    // Pages that bring their own card: lift it off the background.
    <div className="rounded-2xl shadow-[0_24px_64px_-16px_rgba(11,18,32,0.45)]" data-testid="login-card">
      {children}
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
          {art("absolute inset-0 -z-10 m-auto h-full max-h-[52rem] w-full max-w-[72rem] p-6 opacity-70 sm:p-12")}
          {/* Scrims: keep the welcome line readable on any image. */}
          <div className="absolute inset-x-0 top-0 -z-10 h-56 bg-gradient-to-b from-black/45 to-transparent" />
          <div className="absolute inset-x-0 bottom-0 -z-10 h-40 bg-gradient-to-t from-black/35 to-transparent" />
        </div>
        <section aria-label="Welcome" className="px-6 pt-8 sm:px-10 sm:pt-10">
          <p className="text-xl font-semibold tracking-tight text-white drop-shadow-md sm:text-3xl">Welcome back</p>
          <p className="mt-1 max-w-md text-sm text-white/90 drop-shadow-md sm:text-base">{welcomeName}</p>
        </section>
        <main className="flex flex-1 items-center justify-center px-4 pt-6 pb-10 sm:px-6">
          <div className="w-full max-w-[420px]">{content}</div>
        </main>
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
      <main className="w-full max-w-[420px]">
        <section aria-label="Welcome" className="mb-5 text-center">
          <p className="text-2xl font-semibold tracking-tight text-heading">Welcome back</p>
          <p className="mt-1 text-sm text-muted-foreground">{welcomeName}</p>
        </section>
        {content}
      </main>
    </div>
  );
}

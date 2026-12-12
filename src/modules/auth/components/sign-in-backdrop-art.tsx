import type { AppArea } from "@/src/lib/theme/area-colours";
import {
  backdropOverlayOpacity,
  backdropPosition,
  type BackdropFocus,
  type BackdropOverlay,
  type BackdropTone,
} from "@/src/modules/appearance/lib/login-backdrop";
import { mixHexToward } from "@/src/modules/appearance/lib/login-colours";
import { LoginIllustration } from "@/src/modules/auth/components/login-illustration";

/** The deep organisation-colour wash every backdrop sits on. */
export function backdropWash(brandDeepHex: string): string {
  return `linear-gradient(150deg, ${brandDeepHex}, ${mixHexToward(brandDeepHex, "#0b1220", 0.35)})`;
}

/**
 * Soft wash of organisation colours for the Minimal layout. Mixed with the
 * page background token, so it is pale in light mode and deep in dark mode.
 */
export function gradientWash(brandHex: string, areas: Record<AppArea, string>): string {
  return [
    `radial-gradient(70% 60% at 8% 0%, color-mix(in oklab, ${brandHex} 34%, transparent), transparent 70%)`,
    `radial-gradient(60% 55% at 100% 100%, color-mix(in oklab, ${areas.hr} 26%, transparent), transparent 70%)`,
    `radial-gradient(45% 40% at 95% 5%, color-mix(in oklab, ${areas.payroll} 18%, transparent), transparent 70%)`,
    "var(--background)",
  ].join(", ");
}

/**
 * The organisation's image (with its overlay) or the built-in illustration,
 * filling its positioned parent. Decorative. Shared by the sign-in pages and
 * the Settings preview so both always match. Nothing when the background is
 * switched off: the parent's organisation-colour wash shows on its own.
 */
export function SignInBackdropArt({
  show,
  imageVersion,
  overlay,
  tone,
  focus,
  brandHex,
  brandDeepHex,
  areaHexes,
  illustrationClassName,
}: {
  show: boolean;
  imageVersion: number | null;
  overlay: BackdropOverlay;
  tone: BackdropTone;
  focus: BackdropFocus;
  brandHex: string;
  brandDeepHex: string;
  areaHexes: Record<AppArea, string>;
  illustrationClassName: string;
}) {
  if (!show) return null;
  if (!imageVersion) {
    return <LoginIllustration brand={brandHex} areas={areaHexes} className={illustrationClassName} />;
  }
  return (
    <>
      <div
        className="absolute inset-0 -z-10 bg-cover"
        style={{ backgroundImage: `url(/login-backdrop?v=${imageVersion})`, backgroundPosition: backdropPosition(focus) }}
        aria-hidden
      />
      {overlay !== "none" ? (
        <div
          className="absolute inset-0 -z-10"
          style={{ background: tone === "dark" ? "#0b1220" : brandDeepHex, opacity: backdropOverlayOpacity(overlay) }}
          aria-hidden
        />
      ) : null}
    </>
  );
}

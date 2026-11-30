import type { CSSProperties } from "react";

import {
  uruConnectDarkProfile,
  uruConnectProfile,
  uruProfileStyle,
  type UruColorMode,
  type UruColorProfile,
} from "@/src/components/brand/uru-color-profile";

const SPLIT_WAVE =
  "M0 0H80C98 12 100 30 86 44C68 62 72 76 88 90C96 98 86 100 80 100H0Z";

const BAND_WAVE =
  "M0 0H400V58C330 78 250 48 170 68C90 88 40 74 0 86Z";

const BACKDROP_CSS = `
.uru-login-backdrop {
  pointer-events: none;
}
/* Inline custom properties hold the light palette. !important lets the
   app's html.dark class swap in the dark profile without a theme toggle. */
:where(.dark) .uru-login-backdrop[data-mode="system"] {
  --uru-field: var(--uru-field-dark) !important;
  --uru-field-ink: var(--uru-field-ink-dark) !important;
  --uru-grid: var(--uru-grid-dark) !important;
  --uru-canvas: var(--uru-canvas-dark) !important;
}
.uru-login-grid {
  background-image: radial-gradient(circle, var(--uru-grid) 0.85px, transparent 0.95px);
  background-size: 16px 16px;
}
.uru-login-network {
  position: absolute;
  top: 50%;
  left: 36%;
  width: max(9.5rem, min(38%, 46vh));
  aspect-ratio: 1;
  transform: translate(-50%, -50%);
}
@media (max-width: 767px) {
  .uru-login-network {
    display: none;
  }
}
@media (prefers-reduced-motion: reduce) {
  .uru-login-backdrop {
    transition: none;
  }
}
`;

type UruLoginBackdropProps = {
  profile?: UruColorProfile;
  /** Companion palette used when `html` has the app's `dark` class. */
  darkProfile?: UruColorProfile;
  /**
   * Lock a palette. Leave unset to follow the existing theme class
   * (`html.dark`), which already resolves `prefers-color-scheme` for "system".
   */
  mode?: UruColorMode;
  className?: string;
};

function maskImage(path: string, viewBox: string) {
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='${viewBox}' preserveAspectRatio='none'><path fill='black' d='${path}'/></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

function maskedShapeStyle(path: string, viewBox: string) {
  const mask = maskImage(path, viewBox);
  return {
    maskImage: mask,
    WebkitMaskImage: mask,
    maskSize: "100% 100%",
    WebkitMaskSize: "100% 100%",
    maskRepeat: "no-repeat",
    WebkitMaskRepeat: "no-repeat",
  } as const;
}

function polar(cx: number, cy: number, radius: number, degrees: number) {
  const radians = (degrees * Math.PI) / 180;
  return [cx + radius * Math.cos(radians), cy + radius * Math.sin(radians)] as const;
}

function PersonGlyph({ x, y, scale }: { x: number; y: number; scale: number }) {
  return (
    <g
      transform={`translate(${x} ${y}) scale(${scale})`}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.45}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <circle cx="0" cy="-6.1" r="3.9" />
      <path d="M-8.2 7.5c.65-4.4 3.45-6.5 8.2-6.5s7.55 2.1 8.2 6.5" />
    </g>
  );
}

function NetworkMark() {
  const cx = 120;
  const cy = 120;
  const orbit = 68;
  const people = 86;
  const angles = [-90, 0, 90, 180];

  return (
    <svg viewBox="0 0 240 240" className="h-full w-full overflow-visible">
      <g fill="none" stroke="currentColor" strokeWidth="1.15" strokeLinecap="round">
        <circle cx={cx} cy={cy} r={orbit} strokeDasharray="1.15 3.15" />
        {angles.map((degrees) => {
          const [x1, y1] = polar(cx, cy, 16, degrees);
          const [x2, y2] = polar(cx, cy, people - 11, degrees);
          return <line key={degrees} x1={x1} y1={y1} x2={x2} y2={y2} />;
        })}
      </g>
      {angles.map((degrees) => {
        const [x, y] = polar(cx, cy, orbit, degrees);
        return <circle key={`node-${degrees}`} cx={x} cy={y} r="2.15" fill="currentColor" />;
      })}
      <PersonGlyph x={cx} y={cy} scale={1.42} />
      {angles.map((degrees) => {
        const [x, y] = polar(cx, cy, people, degrees);
        return <PersonGlyph key={`person-${degrees}`} x={x} y={y} scale={0.74} />;
      })}
    </svg>
  );
}

/**
 * Decorative login field: teal dot grid, organic wave, and a person network.
 * Colours come from CSS variables set by the active colour profile.
 */
export function UruLoginBackdrop({
  profile = uruConnectProfile,
  darkProfile = uruConnectDarkProfile,
  mode,
  className,
}: UruLoginBackdropProps) {
  const splitMask = maskedShapeStyle(SPLIT_WAVE, "0 0 100 100");
  const bandMask = maskedShapeStyle(BAND_WAVE, "0 0 400 100");
  const active = mode === "dark" ? darkProfile : profile;

  return (
    <div
      className={className ? `uru-login-backdrop absolute inset-0 ${className}` : "uru-login-backdrop absolute inset-0"}
      data-mode={mode ?? "system"}
      style={
        {
          ...uruProfileStyle(profile, darkProfile),
          "--uru-field": active.field,
          "--uru-field-ink": active.fieldInk,
          "--uru-grid": active.grid,
          "--uru-canvas": active.canvas,
          backgroundColor: "var(--uru-canvas)",
          color: "var(--uru-field-ink)",
        } as CSSProperties
      }
      aria-hidden="true"
    >
      <style>{BACKDROP_CSS}</style>
      <div
        className="uru-login-band absolute inset-x-0 top-0 h-20 md:hidden"
        style={bandMask}
      >
        <div className="absolute inset-0" style={{ backgroundColor: "var(--uru-field)" }} />
        <div className="uru-login-grid absolute inset-0" />
      </div>
      <div
        className="uru-login-split absolute inset-y-0 left-0 hidden w-[calc(100%-var(--uru-form-column,clamp(24rem,42vw,40rem)))] md:block"
        style={splitMask}
      >
        <div className="absolute inset-0" style={{ backgroundColor: "var(--uru-field)" }} />
        <div className="uru-login-grid absolute inset-0" />
        <div className="uru-login-network">
          <NetworkMark />
        </div>
      </div>
    </div>
  );
}

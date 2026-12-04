import { cn } from "@/lib/utils";
import { productBrand } from "@/src/config/brand";

import "./brand.css";

type LockupSize = "xs" | "sm" | "md" | "lg";

/**
 * The EdgeConnect lockup: the original Inverted Edge logo beside the
 * "EdgeConnect" wordmark, side by side. The logo file is shown as supplied
 * (never redrawn, recoloured or cropped); only its height is set, so its
 * proportions are kept. The wordmark is Inter SemiBold in one neutral ink
 * (near black in light mode, off-white in dark mode).
 *
 * Works in server and client components. `markOnly` drops the wordmark
 * (collapsed sidebar, phone top bar); the name is then the image's label.
 */
export function EdgeConnectLockup({
  size = "sm",
  markOnly = false,
  tagline = false,
  className,
}: {
  size?: LockupSize;
  markOnly?: boolean;
  /** Adds "Intelligent Workforce Management" under the lockup. */
  tagline?: boolean;
  className?: string;
}) {
  return (
    <span
      className={cn("ec-lockup inline-flex flex-col items-start gap-1", tagline && "items-center", className)}
      data-size={size}
      data-testid="edgeconnect-lockup"
      data-placeholder-mark={productBrand.markIsPlaceholder ? "" : undefined}
    >
      <span className="ec-lockup__row">
        {/* eslint-disable-next-line @next/next/no-img-element -- vector brand mark, shown exactly as supplied */}
        <img
          src={productBrand.markSrc}
          alt={markOnly ? productBrand.name : ""}
          aria-hidden={markOnly ? undefined : true}
          className="ec-mark"
          decoding="async"
          draggable={false}
        />
        {markOnly ? null : <span className="ec-wordmark">{productBrand.name}</span>}
      </span>
      {tagline && !markOnly ? <span className="ec-tagline">{productBrand.tagline}</span> : null}
    </span>
  );
}

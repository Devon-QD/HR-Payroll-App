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
  caption,
  className,
}: {
  size?: LockupSize;
  markOnly?: boolean;
  /** Adds "Intelligent Workforce Management" under the lockup. */
  tagline?: boolean;
  /**
   * Quiet secondary line under the wordmark, beside the mark (the sidebar
   * uses it for the organisation's name). The mark grows to span both lines.
   */
  caption?: string | null;
  className?: string;
}) {
  const hasCaption = Boolean(caption?.trim()) && !markOnly;
  return (
    <span
      className={cn("ec-lockup inline-flex flex-col items-start gap-1", tagline && "items-center", className)}
      data-size={size}
      data-testid="edgeconnect-lockup"
      data-placeholder-mark={productBrand.markIsPlaceholder ? "" : undefined}
    >
      <span className={cn("ec-lockup__row", hasCaption && "ec-lockup__row--caption")}>
        {/* eslint-disable-next-line @next/next/no-img-element -- vector brand mark, shown exactly as supplied */}
        <img
          src={productBrand.markSrc}
          alt={markOnly ? productBrand.name : ""}
          aria-hidden={markOnly ? undefined : true}
          className="ec-mark"
          draggable={false}
        />
        {markOnly ? null : hasCaption ? (
          <span className="ec-lockup__text">
            <span className="ec-wordmark">{productBrand.name}</span>
            <span className="ec-caption" data-testid="edgeconnect-caption">
              {caption}
            </span>
          </span>
        ) : (
          <span className="ec-wordmark">{productBrand.name}</span>
        )}
      </span>
      {tagline && !markOnly ? <span className="ec-tagline">{productBrand.tagline}</span> : null}
    </span>
  );
}

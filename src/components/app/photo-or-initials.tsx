"use client";

import { useState } from "react";

/** A person's photo, falling back to their initials if it can't be loaded (no broken-image icon). */
export function PhotoOrInitials({ src, initials, size = 36 }: { src: string | null | undefined; initials: string; size?: number }) {
  const [failed, setFailed] = useState(false);
  if (!src || failed) return <>{initials}</>;
  return (
    // eslint-disable-next-line @next/next/no-img-element -- private, auth-checked image route
    <img
      src={src}
      alt=""
      width={size}
      height={size}
      loading="lazy"
      className="size-full object-cover"
      // A photo that failed before the page hydrated never fires onError.
      ref={(img) => {
        if (img?.complete && img.naturalWidth === 0) setFailed(true);
      }}
      onError={() => setFailed(true)}
    />
  );
}

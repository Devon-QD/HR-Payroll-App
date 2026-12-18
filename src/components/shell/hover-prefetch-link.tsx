"use client";

import Link from "next/link";
import { useState, type ComponentProps } from "react";

/**
 * A Link for always-visible navigation (app rail, side panel, header,
 * breadcrumbs, record tabs). A plain Link prefetches as soon as it is on
 * screen, and every page shows dozens of these, so one page view rendered
 * parts of 45–70 other pages on the server. This one prefetches only when
 * the pointer rests on it, it gets keyboard focus, or a finger touches it:
 * the page the person is about to open is still warm by the click.
 */
export function HoverPrefetchLink({
  onMouseEnter,
  onFocus,
  onTouchStart,
  ...props
}: Omit<ComponentProps<typeof Link>, "prefetch">) {
  const [active, setActive] = useState(false);
  return (
    <Link
      {...props}
      prefetch={active ? null : false}
      onMouseEnter={(event) => {
        setActive(true);
        onMouseEnter?.(event);
      }}
      onFocus={(event) => {
        setActive(true);
        onFocus?.(event);
      }}
      onTouchStart={(event) => {
        setActive(true);
        onTouchStart?.(event);
      }}
    />
  );
}

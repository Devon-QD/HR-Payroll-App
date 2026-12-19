"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { CircleHelp } from "lucide-react";

import { cn } from "@/lib/utils";
import { helpHrefForPath } from "@/src/config/guides";

/**
 * Small "Help" link at the end of a page header: opens the guide that fits
 * the page (`href`, or worked out from the address — see helpHrefForPath),
 * else Guides. Icon only on phones so it never pushes the header's own
 * buttons onto another line. Hidden when printing.
 */
export function HelpLink({
  href,
  className,
}: {
  href?: string;
  className?: string;
}) {
  const pathname = usePathname();
  return (
    <Link
      href={href ?? helpHrefForPath(pathname)}
      prefetch={false}
      aria-label="Help for this page"
      title="Help for this page"
      data-slot="page-help"
      className={cn(
        "ml-auto inline-flex h-8 shrink-0 items-center gap-1 rounded-md px-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring print:hidden",
        className,
      )}
    >
      <CircleHelp className="size-4" aria-hidden />
      <span className="hidden sm:inline">Help</span>
    </Link>
  );
}

"use client";

import { useId, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { Popover as PopoverPrimitive } from "@base-ui/react/popover";

import { cn } from "@/lib/utils";
import { GLOSSARY, glossaryHref, type GlossaryCode } from "@/src/lib/glossary";
import { UI_ELEVATION } from "@/src/config/ui-elevation";

const noopSubscribe = () => () => {};

/**
 * A word or short form with its plain-English meaning one hover, tap or
 * Enter away: `<Term code="PAYE">PAYE</Term>`. Dotted underline, keyboard
 * focusable, and the meaning is read out by screen readers on focus
 * (aria-describedby). Meanings live in src/lib/glossary.ts and the pop-up
 * links to the full list in Guides.
 *
 * Use on the first place a term appears on a page, not every time.
 *
 * The text content of the wrapped words is unchanged (the pop-up and the
 * screen-reader description are rendered outside it), so tests that read
 * the surrounding text still match.
 */
export function Term({
  code,
  children,
  className,
}: {
  code: GlossaryCode;
  /** Defaults to the glossary's own word. */
  children?: ReactNode;
  className?: string;
}) {
  const entry = GLOSSARY[code];
  const descriptionId = useId();
  const mounted = useSyncExternalStore(noopSubscribe, () => true, () => false);

  const definition =
    "fullName" in entry && entry.fullName
      ? `${entry.fullName}: ${entry.meaning}`
      : entry.meaning;

  return (
    <PopoverPrimitive.Root>
      <PopoverPrimitive.Trigger
        openOnHover
        delay={250}
        closeDelay={150}
        aria-describedby={mounted ? descriptionId : undefined}
        render={
          <button
            type="button"
            className={cn(
              "inline cursor-help rounded-sm border-0 bg-transparent p-0 font-[inherit] text-inherit underline decoration-dotted decoration-from-font underline-offset-[3px] [text-transform:inherit] [letter-spacing:inherit]",
              "hover:decoration-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
              className,
            )}
          />
        }
      >
        {children ?? entry.term}
      </PopoverPrimitive.Trigger>
      {mounted
        ? createPortal(
            <span id={descriptionId} hidden>
              {definition}
            </span>,
            document.body,
          )
        : null}
      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Positioner className="isolate z-50 outline-none" side="top" align="start" sideOffset={6}>
          <PopoverPrimitive.Popup
            data-slot="term-popup"
            className={cn(
              "w-72 max-w-[calc(100vw-1rem)] origin-(--transform-origin) bg-popover p-3 text-left text-sm font-normal normal-case tracking-normal text-popover-foreground outline-none",
              "duration-menu ease-motion data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95",
              UI_ELEVATION.raised,
            )}
          >
            <PopoverPrimitive.Title className="text-sm font-semibold text-heading">
              {"fullName" in entry && entry.fullName ? `${entry.term} · ${entry.fullName}` : entry.term}
            </PopoverPrimitive.Title>
            <PopoverPrimitive.Description className="mt-1 leading-snug text-muted-foreground">
              {entry.meaning}
            </PopoverPrimitive.Description>
            <Link
              href={glossaryHref(code)}
              className="mt-2 inline-block text-sm font-medium text-primary hover:underline"
            >
              More in Guides →
            </Link>
          </PopoverPrimitive.Popup>
        </PopoverPrimitive.Positioner>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
}

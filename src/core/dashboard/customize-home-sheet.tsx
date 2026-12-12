"use client";

import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import { HOME_CARDS, type HomeCardChange, type HomeCardId } from "@/src/core/dashboard/home-cards";

export type HomeCardOption = {
  id: HomeCardId;
  /** Allowed, but with nothing to show right now. */
  empty: boolean;
};

const GROUPS = [
  { key: "numbers", title: "Key numbers" },
  { key: "cards", title: "Cards" },
] as const;

/** One switch per card this person may see. Each saves as it is flipped. */
export function CustomizeHomeSheet({
  open,
  onOpenChange,
  options,
  hidden,
  onChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  options: HomeCardOption[];
  hidden: readonly HomeCardId[];
  onChange: (change: HomeCardChange) => void;
}) {
  const allShown = options.every((option) => !hidden.includes(option.id));

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="gap-0" data-testid="customize-home-sheet">
        <SheetHeader className="border-b border-border pr-14">
          <SheetTitle>Customise Home</SheetTitle>
          <SheetDescription>Choose what you see. Only your own Home changes.</SheetDescription>
        </SheetHeader>
        <div className="min-h-0 flex-1 overflow-y-auto px-2 py-3">
          {GROUPS.map((group) => {
            const rows = options.filter((option) => HOME_CARDS[option.id].group === group.key);
            if (rows.length === 0) return null;
            return (
              <section key={group.key} aria-labelledby={`home-${group.key}`} className="mb-4 last:mb-0">
                <h3 id={`home-${group.key}`} className="px-2 pb-1 text-xs font-semibold text-muted-foreground">
                  {group.title}
                </h3>
                {rows.map(({ id, empty }) => {
                  const on = !hidden.includes(id);
                  const { label, about } = HOME_CARDS[id];
                  return (
                    <button
                      key={id}
                      type="button"
                      role="switch"
                      aria-checked={on}
                      aria-labelledby={`home-card-${id}`}
                      aria-describedby={`home-card-${id}-about`}
                      data-testid={`home-switch-${id}`}
                      onClick={() => onChange({ card: id, shown: !on })}
                      className="flex min-h-11 w-full items-center gap-3 rounded-lg px-2 py-2 text-left transition-colors duration-hover hover:bg-tint/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
                    >
                      <span className="min-w-0 flex-1">
                        <span
                          id={`home-card-${id}`}
                          className={cn("block text-sm font-medium", on ? "text-heading" : "text-muted-foreground")}
                        >
                          {label}
                        </span>
                        <span id={`home-card-${id}-about`} className="block text-xs text-muted-foreground">
                          {about}
                          {empty ? " · Nothing to show right now" : null}
                        </span>
                      </span>
                      <span
                        aria-hidden
                        className={cn(
                          "inline-flex h-5 w-9 shrink-0 items-center rounded-full border p-px transition-colors",
                          on ? "border-transparent bg-primary" : "border-muted-foreground/60 bg-muted",
                        )}
                      >
                        <span
                          className={cn(
                            "size-4 rounded-full transition-transform motion-reduce:transition-none",
                            on ? "translate-x-4 bg-primary-foreground" : "bg-muted-foreground",
                          )}
                        />
                      </span>
                    </button>
                  );
                })}
              </section>
            );
          })}
        </div>
        <SheetFooter className="flex-row justify-between border-t border-border">
          <Button type="button" variant="ghost" disabled={allShown} onClick={() => onChange("show-all")}>
            Show all
          </Button>
          <Button type="button" onClick={() => onOpenChange(false)}>
            Done
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}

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
import {
  ROTATING_KIND_HINTS,
  ROTATING_KIND_LABELS,
  ROTATING_KINDS,
  ROTATION_WINDOWS,
  rotationWindowLabel,
  type AlertRotation,
} from "@/src/core/dashboard/alert-rotation";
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

function SwitchRow({
  id,
  testId,
  label,
  about,
  on,
  onToggle,
}: {
  id: string;
  testId: string;
  label: string;
  about: string;
  on: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-labelledby={id}
      aria-describedby={`${id}-about`}
      data-testid={testId}
      onClick={onToggle}
      className="flex min-h-11 w-full items-center gap-3 rounded-lg px-2 py-2 text-left transition-colors duration-hover hover:bg-tint/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
    >
      <span className="min-w-0 flex-1">
        <span id={id} className={cn("block text-sm font-medium", on ? "text-heading" : "text-muted-foreground")}>
          {label}
        </span>
        <span id={`${id}-about`} className="block text-xs text-muted-foreground">
          {about}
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
}

/**
 * One switch per card this person may see, then which Needs you alerts take
 * turns on their Home. Each saves as it is changed.
 */
export function CustomizeHomeSheet({
  open,
  onOpenChange,
  options,
  hidden,
  onChange,
  rotation,
  onRotationChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  options: HomeCardOption[];
  hidden: readonly HomeCardId[];
  onChange: (change: HomeCardChange) => void;
  rotation: AlertRotation;
  onRotationChange: (next: AlertRotation) => void;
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
                    <SwitchRow
                      key={id}
                      id={`home-card-${id}`}
                      testId={`home-switch-${id}`}
                      label={label}
                      about={empty ? `${about} · Nothing to show right now` : about}
                      on={on}
                      onToggle={() => onChange({ card: id, shown: !on })}
                    />
                  );
                })}
              </section>
            );
          })}
          {hidden.includes("needs-you-focus") ? null : (
            <section aria-labelledby="home-rotation" className="mt-4 border-t border-border pt-3" data-testid="home-rotation">
              <h3 id="home-rotation" className="px-2 text-xs font-semibold text-muted-foreground">
                Rotating alerts
              </h3>
              <p className="px-2 pb-1 text-xs text-muted-foreground">
                When several alerts of one kind are waiting, Needs you shows them in turn. The rest stay still and are still listed.
              </p>
              {ROTATING_KINDS.map((kind) => {
                const on = rotation.kinds.includes(kind);
                return (
                  <SwitchRow
                    key={kind}
                    id={`home-rotate-${kind}`}
                    testId={`rotate-${kind}`}
                    label={ROTATING_KIND_LABELS[kind]}
                    about={ROTATING_KIND_HINTS[kind]}
                    on={on}
                    onToggle={() =>
                      onRotationChange({
                        ...rotation,
                        kinds: ROTATING_KINDS.filter((other) => (other === kind ? !on : rotation.kinds.includes(other))),
                      })
                    }
                  />
                );
              })}
              <fieldset className="mt-2 px-2">
                <legend className="text-sm font-medium text-heading">How close the date must be</legend>
                <div className="mt-1.5 grid grid-cols-2 gap-1.5">
                  {ROTATION_WINDOWS.map((days) => (
                    <label
                      key={days ?? "any"}
                      className="flex min-h-9 cursor-pointer items-center gap-2 rounded-lg border border-border px-2.5 text-sm has-[:checked]:border-primary has-[:checked]:bg-tint has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ring"
                    >
                      <input
                        type="radio"
                        name="home-rotation-window"
                        className="size-4"
                        checked={rotation.withinDays === days}
                        onChange={() => onRotationChange({ ...rotation, withinDays: days })}
                        data-testid={`rotate-within-${days ?? "any"}`}
                      />
                      {rotationWindowLabel(days)}
                    </label>
                  ))}
                </div>
                <p className="mt-1.5 text-xs text-muted-foreground">
                  For leave, the day it starts. Overdue alerts always count. Reminders with no date count as now; alerts about a person with no date take turns only with Any date.
                </p>
              </fieldset>
            </section>
          )}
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

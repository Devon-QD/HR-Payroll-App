"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import {
  ArrowRight,
  Bell,
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  FileText,
  Hourglass,
  Inbox,
  Package,
  Pause,
  Play,
  UserCheck,
} from "lucide-react";

import { Button, buttonVariants } from "@/components/ui/button";
import type { AlertRotation } from "@/src/core/dashboard/alert-rotation";
import type {
  NeedsYouAction,
  NeedsYouCategoryId,
} from "@/src/core/dashboard/get-needs-you-actions";
import {
  applyLater,
  dueLabel,
  dueTone,
  NEEDS_YOU_DAY_KEY,
  parseNeedsYouDay,
  similarTo,
  stepThrough,
  updateNeedsYouDay,
} from "@/src/core/dashboard/needs-you-queue";
import { PersonAvatar } from "@/src/core/dashboard/person-avatar";

import "./dashboard-spotlight.css";
import "./needs-you-focus.css";

const QUEUE_SIZE = 5;
/** Long enough to read a name, a job and a date. */
const TURN_MS = 4500;

const CATEGORY_ICON: Record<NeedsYouCategoryId, typeof Bell> = {
  leave: CalendarDays,
  contracts: FileText,
  probation: Hourglass,
  assets: Package,
  changes: UserCheck,
  lifecycle: ClipboardCheck,
  personal: CalendarDays,
  "follow-up": Bell,
};

export type NeedsYouFocusProps = {
  actions: NeedsYouAction[];
  /** Which alerts the organisation lets take turns. */
  rotation: AlertRotation;
  userId: string;
  /** yyyy-mm-dd. The done count starts again each day. */
  today: string;
  canSeeOps: boolean;
  allHref: string;
  /** Each part has its own switch in Customise Home; at least one is on. */
  showFocus: boolean;
  showQueue: boolean;
};

/**
 * Home's Needs you card: one decision in focus, the next few beside it. The
 * full list, with hiding, lives in the inbox. Nothing here closes a decision:
 * an item leaves only when the record behind it no longer needs anyone.
 *
 * Similar items (several probations ending) take turns in focus. Turns stop
 * while the pointer or keyboard focus is on the card, so a link never changes
 * under anyone, and for good once someone moves the card by hand. They never
 * start when animations are off.
 */
export function NeedsYouFocus({
  actions,
  rotation,
  userId,
  today,
  canSeeOps,
  allHref,
  showFocus,
  showQueue,
}: NeedsYouFocusProps) {
  const [laterIds, setLaterIds] = useState<string[]>([]);
  const [focusId, setFocusId] = useState<string | null>(null);
  const [leavingId, setLeavingId] = useState<string | null>(null);
  const [paused, setPaused] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [focusWithin, setFocusWithin] = useState(false);
  const reduceMotion = useReduceMotion();
  const doneCount = useDoneToday(actions, userId, today);

  const ordered = useMemo(() => applyLater(actions, laterIds), [actions, laterIds]);
  const current = ordered.find((action) => action.id === focusId) ?? ordered[0];
  const similar = current ? similarTo(ordered, current, rotation, laterIds) : [];
  // Up next leaves out the whole turn-taking group, so it holds still meanwhile.
  // Without the decision in focus, the list is everything that is waiting.
  const queue = showFocus ? ordered.filter((action) => !similar.includes(action)) : ordered;
  const listed = showQueue ? queue.slice(0, QUEUE_SIZE) : [];
  const total = doneCount + actions.length;

  const canTurn = similar.length > 1;
  const turning = showFocus && canTurn && !paused && !hovered && !focusWithin && !reduceMotion;

  /** Moved by hand: it then stays put until someone presses play. */
  const show = (id: string) => {
    setPaused(true);
    setLeavingId(current?.id ?? null);
    setFocusId(id);
  };
  const nextId = canTurn ? stepThrough(similar, current.id, 1).id : null;

  useEffect(() => {
    if (!turning || !nextId) return;
    const timer = setTimeout(() => {
      setLeavingId(current.id);
      setFocusId(nextId);
    }, TURN_MS);
    return () => clearTimeout(timer);
  }, [turning, nextId, current?.id]);

  const putOff = (id: string) => {
    setLaterIds((ids) => [...ids.filter((other) => other !== id), id]);
    setPaused(true);
    setLeavingId(null);
    setFocusId(nextId);
  };

  const pick = (id: string) => {
    // Chosen on purpose, so it is no longer put off.
    setLaterIds((ids) => ids.filter((other) => other !== id));
    // The button just used leaves the queue without a blur event.
    setFocusWithin(false);
    show(id);
  };

  return (
    <section
      id="needs-you"
      aria-labelledby="needs-you-heading"
      data-testid="needs-you-focus"
      className="nx-focus rounded-xl border bg-card shadow-card"
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      // Focus on the pause button itself must not hold the turns it has just started.
      onFocus={(event) => setFocusWithin(!(event.target as HTMLElement).closest("[data-turn-toggle]"))}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setFocusWithin(false);
      }}
    >
      <header className="nx-focus-head">
        <h2 id="needs-you-heading" className="text-base font-semibold text-heading">
          {showFocus ? "Needs you" : "Up next"}
        </h2>
        {doneCount > 0 ? (
          <span className="text-xs text-muted-foreground tabular-nums">
            {doneCount} of {total} done today
          </span>
        ) : null}
        <Link
          href={allHref}
          className="ml-auto text-sm font-medium text-primary underline-offset-4 hover:underline"
        >
          {actions.length > 1 ? `See all ${actions.length}` : "Open inbox"}
        </Link>
        {doneCount > 0 ? (
          <span className="nx-focus-progress" aria-hidden>
            <span style={{ transform: `scaleX(${doneCount / total})` }} />
          </span>
        ) : null}
      </header>

      {current ? (
        <div className="nx-focus-body" data-single={!showFocus || listed.length === 0 || undefined}>
          {showFocus ? (
            <div className="nx-focus-stage">
              {/* Quiet while it turns by itself; announced when someone moves it. */}
              <div aria-live={turning ? "off" : "polite"} className="nx-focus-live">
                {/* Similar items share one space, so the tallest sets the height. */}
                {similar.map((action) => (
                  <FocusItem
                    key={action.id}
                    action={action}
                    state={
                      action === current ? "current" : action.id === leavingId ? "leaving" : "waiting"
                    }
                  />
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Link
                  href={current.href}
                  className={buttonVariants({ size: "lg" })}
                  aria-label={`${current.actionLabel ?? "Open"}: ${current.title}`}
                >
                  {current.actionLabel ?? "Open"}
                  <ArrowRight aria-hidden />
                </Link>
                {queue.length > 0 || canTurn ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="lg"
                    title="Moves it to the back of the queue. It stays open."
                    onClick={() => putOff(current.id)}
                  >
                    Later
                  </Button>
                ) : null}
                {canTurn ? (
                  <div role="group" aria-label="Similar items" className="nx-focus-turns">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label="Previous similar item"
                      onClick={() => show(stepThrough(similar, current.id, -1).id)}
                    >
                      <ChevronLeft aria-hidden />
                    </Button>
                    <span className="nx-focus-position">
                      {similar.indexOf(current) + 1} of {similar.length}
                    </span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label="Next similar item"
                      onClick={() => show(stepThrough(similar, current.id, 1).id)}
                    >
                      <ChevronRight aria-hidden />
                    </Button>
                    {reduceMotion ? null : (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        data-turn-toggle
                        aria-label={paused ? "Show similar items in turn" : "Stop showing items in turn"}
                        onClick={() => setPaused(!paused)}
                      >
                        {paused ? <Play aria-hidden /> : <Pause aria-hidden />}
                      </Button>
                    )}
                  </div>
                ) : null}
              </div>
            </div>
          ) : null}

          {listed.length > 0 ? (
            <div className="nx-focus-queue">
              {showFocus ? <h3 className="px-2 text-xs font-medium text-muted-foreground">Up next</h3> : null}
              <ul>
                {listed.map((action) => (
                  <li key={action.id}>
                    {showFocus ? (
                      <button
                        type="button"
                        className="nx-focus-next"
                        title={action.title}
                        onClick={() => pick(action.id)}
                      >
                        <ItemMark action={action} />
                        <span className="min-w-0 flex-1 truncate">{action.shortTitle ?? action.title}</span>
                        <DuePill action={action} short />
                      </button>
                    ) : (
                      <Link href={action.href} className="nx-focus-next" title={action.title}>
                        <ItemMark action={action} />
                        <span className="min-w-0 flex-1 truncate">
                          {action.shortTitle ?? action.title}
                          <span className="font-normal text-muted-foreground"> · {action.reason}</span>
                        </span>
                        <DuePill action={action} short />
                      </Link>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      ) : (
        <div className="nx-focus-clear">
          {canSeeOps ? (
            <>
              <span className="nx-focus-clear-mark" aria-hidden>
                <CheckCircle2 />
              </span>
              <p className="text-lg font-semibold text-heading">All clear</p>
              <p className="text-sm text-muted-foreground">Nothing needs your decision right now.</p>
            </>
          ) : (
            <>
              <span className="nx-focus-clear-mark" aria-hidden>
                <Inbox />
              </span>
              <p className="text-lg font-semibold text-heading">Nothing waiting on you</p>
              <p className="text-sm text-muted-foreground">
                Anything that needs you will show here.
              </p>
            </>
          )}
        </div>
      )}
    </section>
  );
}

function FocusItem({
  action,
  state,
}: {
  action: NeedsYouAction;
  state: "current" | "leaving" | "waiting";
}) {
  return (
    <div className="nx-focus-item" data-state={state} aria-hidden={state !== "current" || undefined}>
      <ItemMark action={action} large />
      <div className="nx-focus-words">
        <DuePill action={action} />
        <p className="nx-focus-title">{action.shortTitle ?? action.title}</p>
        <p className="nx-focus-reason">{action.reason}</p>
      </div>
    </div>
  );
}

/** The person's photo, or an icon for the kind of work. */
function ItemMark({ action, large = false }: { action: NeedsYouAction; large?: boolean }) {
  if (action.personName) {
    return (
      <PersonAvatar
        name={action.personName}
        photoUrl={action.photoUrl}
        size={large ? "large" : "small"}
      />
    );
  }
  const Icon = CATEGORY_ICON[action.category];
  return (
    <span className="nx-person-avatar" data-size={large ? "large" : "small"} aria-hidden>
      <Icon />
    </span>
  );
}

function DuePill({ action, short = false }: { action: NeedsYouAction; short?: boolean }) {
  const days = action.dueInDays;
  if (days === undefined && (short || action.urgency !== "high")) return null;
  return (
    <span className="nx-focus-due" data-tone={dueTone(action)}>
      {days === undefined ? "Urgent" : short && days > 0 ? `${days}d` : dueLabel(days)}
    </span>
  );
}

/** Whether animations are off, as the app's own setting decides it (see motion.ts). */
function useReduceMotion(): boolean {
  return useSyncExternalStore(
    subscribeToMotion,
    () => document.documentElement.hasAttribute("data-reduce-motion"),
    () => false,
  );
}

function subscribeToMotion(onChange: () => void): () => void {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-reduce-motion"],
  });
  return () => observer.disconnect();
}

function useDoneToday(actions: NeedsYouAction[], userId: string, today: string): number {
  const [doneCount, setDoneCount] = useState(0);
  useEffect(() => {
    const key = `${NEEDS_YOU_DAY_KEY}:${userId}`;
    try {
      const { next, doneCount: done } = updateNeedsYouDay(
        parseNeedsYouDay(localStorage.getItem(key), today),
        actions.map((action) => action.id),
      );
      localStorage.setItem(key, JSON.stringify(next));
      // Only this browser knows what was open earlier today, so it is read after mount.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setDoneCount(done);
    } catch {
      // Storage is blocked: the card works without the count.
    }
  }, [actions, userId, today]);
  return doneCount;
}

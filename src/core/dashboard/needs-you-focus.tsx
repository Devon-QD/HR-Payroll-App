"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, useSyncExternalStore, type CSSProperties } from "react";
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
import { canDecideOnHome } from "@/src/core/dashboard/home-decision-model";
import { HomeDecisionPanel } from "@/src/core/dashboard/home-decision-panel";

import "./dashboard-spotlight.css";
import "./needs-you-focus.css";

const QUEUE_SIZE = 5;
/** Long enough to read a name, a job and a date, with an unhurried hand-over. */
const TURN_MS = 5500;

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

/** The kind of work, said before the date on the item in focus. */
const CATEGORY_WORD: Record<NeedsYouCategoryId, string> = {
  leave: "Leave",
  contracts: "Contract",
  probation: "Probation",
  assets: "Asset",
  changes: "Change request",
  lifecycle: "Joining and leaving",
  personal: "Your leave",
  "follow-up": "Follow-up",
};

export type NeedsYouFocusProps = {
  actions: NeedsYouAction[];
  /** Which alerts this person lets take turns (Customise Home). */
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
  /** The item open in the side panel; it stays on Home until it is decided. */
  const [panelId, setPanelId] = useState<string | null>(null);
  const reduceMotion = useReduceMotion();
  const { doneCount, doneBefore } = useDoneToday(actions, userId, today);

  const ordered = useMemo(() => applyLater(actions, laterIds), [actions, laterIds]);
  const current = ordered.find((action) => action.id === focusId) ?? ordered[0];
  const similar = current ? similarTo(ordered, current, rotation, laterIds) : [];
  // Up next leaves out the whole turn-taking group, so it holds still meanwhile.
  // Without the decision in focus, the list is everything that is waiting.
  const queue = showFocus ? ordered.filter((action) => !similar.includes(action)) : ordered;
  const listed = showQueue ? queue.slice(0, QUEUE_SIZE) : [];
  // Without Up next, a slice of the next decision still shows there is more.
  const peek = showFocus && !showQueue ? queue[0] : undefined;
  const total = doneCount + actions.length;

  const canTurn = similar.length > 1;
  const panelAction = actions.find((action) => action.id === panelId) ?? null;
  // Never turn while its decision is open beside it.
  const turning =
    showFocus && canTurn && !paused && !hovered && !focusWithin && !reduceMotion && !panelId;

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
      data-item-ids={actions.map((action) => action.id).join(" ")}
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
          <span className="nx-focus-done text-xs text-muted-foreground tabular-nums">
            {doneCount > doneBefore ? (
              <CheckCircle2 key={doneCount} className="nx-focus-done-mark" aria-hidden />
            ) : null}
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
            {/* Fills from where it stood on the last visit, so a finished item shows as progress. */}
            <span
              key={doneCount}
              style={
                {
                  transform: `scaleX(${doneCount / total})`,
                  "--progress-from": Math.min(doneBefore, doneCount) / total,
                } as CSSProperties
              }
            />
          </span>
        ) : null}
      </header>

      {current ? (
        <div
          className="nx-focus-body"
          data-single={(!peek && (!showFocus || listed.length === 0)) || undefined}
          data-peek={peek ? "" : undefined}
        >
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
                {canDecideOnHome(current) ? (
                  <Button
                    type="button"
                    size="lg"
                    aria-label={`${current.actionLabel ?? "Open"}: ${current.title}`}
                    aria-haspopup="dialog"
                    data-item-id={current.id}
                    data-href={current.href}
                    onClick={() => {
                      setPaused(true);
                      setPanelId(current.id);
                    }}
                  >
                    {current.actionLabel ?? "Open"}
                    <ArrowRight aria-hidden />
                  </Button>
                ) : (
                  <Link
                    href={current.href}
                    className={buttonVariants({ size: "lg" })}
                    aria-label={`${current.actionLabel ?? "Open"}: ${current.title}`}
                  >
                    {current.actionLabel ?? "Open"}
                    <ArrowRight aria-hidden />
                  </Link>
                )}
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

          {peek ? (
            <button
              type="button"
              className="nx-focus-peek"
              title={peek.title}
              aria-label={`Up next: ${peek.title}`}
              onClick={() => pick(peek.id)}
            >
              <ItemMark action={peek} />
              <span className="nx-focus-peek-label">Up next</span>
              <span className="nx-focus-peek-title">{peek.shortTitle ?? peek.title}</span>
              <DuePill action={peek} short />
            </button>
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
      <HomeDecisionPanel
        action={panelAction}
        open={panelAction !== null}
        onOpenChange={(open) => {
          if (!open) setPanelId(null);
        }}
      />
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
        <DuePill action={action} withKind />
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
        employeeId={action.employeeId}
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

function DuePill({
  action,
  short = false,
  withKind = false,
}: {
  action: NeedsYouAction;
  short?: boolean;
  /** Says the kind of work first: "Probation · 24 days left". */
  withKind?: boolean;
}) {
  const days = action.dueInDays;
  const kind = withKind ? CATEGORY_WORD[action.category] : null;
  if (days === undefined && (short || action.urgency !== "high")) {
    return kind ? <span className="nx-focus-due">{kind}</span> : null;
  }
  const overdue = days !== undefined && days < 0;
  const when =
    days === undefined
      ? "Urgent"
      : short
        ? days > 0
          ? `${days}d`
          : days < 0
            ? `${-days}d late`
            : "Today"
        : overdue
          ? `Overdue · ${dueLabel(days)}`
          : dueLabel(days);
  return (
    <span className="nx-focus-due" data-tone={overdue ? "overdue" : dueTone(action)}>
      {kind ? `${kind} · ${when}` : when}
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

/**
 * How many of today's items are done, and how many were already done when
 * this browser last showed the card, so the bar can fill from there.
 */
function useDoneToday(
  actions: NeedsYouAction[],
  userId: string,
  today: string,
): { doneCount: number; doneBefore: number } {
  const [state, setState] = useState({ doneCount: 0, doneBefore: 0 });
  useEffect(() => {
    const key = `${NEEDS_YOU_DAY_KEY}:${userId}`;
    try {
      const { next, doneCount: done } = updateNeedsYouDay(
        parseNeedsYouDay(localStorage.getItem(key), today),
        actions.map((action) => action.id),
      );
      localStorage.setItem(key, JSON.stringify(next));
      const shownKey = `${key}:shown`;
      const before = parseShownDone(localStorage.getItem(shownKey), today, done);
      localStorage.setItem(shownKey, JSON.stringify({ day: today, done }));
      // Only this browser knows what was open earlier today, so it is read after mount.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setState({ doneCount: done, doneBefore: before });
    } catch {
      // Storage is blocked: the card works without the count.
    }
  }, [actions, userId, today]);
  return state;
}

/** The done count this browser last showed today; with none, nothing is new. */
function parseShownDone(raw: string | null, today: string, done: number): number {
  try {
    const value = JSON.parse(raw ?? "") as { day?: unknown; done?: unknown };
    return value?.day === today && typeof value.done === "number" ? value.done : done;
  } catch {
    return done;
  }
}

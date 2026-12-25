"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import {
  ArrowRight,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Inbox,
  Pause,
  Play,
} from "lucide-react";

import { Button, buttonVariants } from "@/components/ui/button";
import type { AlertRotation } from "@/src/core/dashboard/alert-rotation";
import type { NeedsYouAction } from "@/src/core/dashboard/get-needs-you-actions";
import {
  NEEDS_YOU_DAY_KEY,
  NEEDS_YOU_LATER_KEY,
  parseLaterIds,
  parseNeedsYouDay,
  similarTo,
  splitLater,
  stepThrough,
  updateNeedsYouDay,
} from "@/src/core/dashboard/needs-you-queue";
import { advanceRun, runItem, startRun, type DecisionRun } from "@/src/core/dashboard/decision-run";
import { DuePill, ItemMark } from "@/src/core/dashboard/needs-you-item";
import { canDecideOnHome } from "@/src/core/dashboard/home-decision-model";
import { HomeDecisionPanel } from "@/src/core/dashboard/home-decision-panel";

import "./dashboard-spotlight.css";
import "./needs-you-focus.css";

const QUEUE_SIZE = 5;
/** Long enough to read a name, a job and a date, with an unhurried hand-over. */
const TURN_MS = 5500;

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
  /**
   * Home opened with nothing waiting: the clear message is a slim card that
   * carries these links, instead of filling a tall one.
   */
  slimWhenClear?: boolean;
  clearLinks?: ReactNode;
};

/**
 * Home's Needs you card: one decision in focus, the next few beside it. The
 * full list, with hiding, lives in the inbox. Nothing here closes a decision:
 * an item leaves only when the record behind it no longer needs anyone.
 * "Later" sets one aside until tomorrow; it still counts, and can be brought
 * back at any time.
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
  slimWhenClear = false,
  clearLinks,
}: NeedsYouFocusProps) {
  const [laterIds, setLaterIds] = useLaterToday(userId, today);
  const [focusId, setFocusId] = useState<string | null>(null);
  const [leavingId, setLeavingId] = useState<string | null>(null);
  const [paused, setPaused] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [focusWithin, setFocusWithin] = useState(false);
  /** The decisions being gone through in the side panel. Kept while it slides shut. */
  const [run, setRun] = useState<DecisionRun<NeedsYouAction> | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const reduceMotion = useReduceMotion();
  const { doneCount, doneBefore } = useDoneToday(actions, userId, today);

  const { open: ordered, later } = useMemo(() => splitLater(actions, laterIds), [actions, laterIds]);
  const current = ordered.find((action) => action.id === focusId) ?? ordered[0];
  const similar = current ? similarTo(ordered, current, rotation) : [];
  // Up next leaves out the whole turn-taking group, so it holds still meanwhile.
  // Without the decision in focus, the list is everything that is waiting.
  const queue = showFocus ? ordered.filter((action) => !similar.includes(action)) : ordered;
  const listed = showQueue ? queue.slice(0, QUEUE_SIZE) : [];
  // Without Up next, a slice of the next decision still shows there is more.
  const peek = showFocus && !showQueue ? queue[0] : undefined;
  const total = doneCount + actions.length;

  const canTurn = similar.length > 1;
  // Never turn while its decision is open beside it.
  const turning =
    showFocus && canTurn && !paused && !hovered && !focusWithin && !reduceMotion && !panelOpen;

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
    setLaterIds([...laterIds.filter((other) => other !== id), id]);
    setPaused(true);
    setLeavingId(null);
    setFocusId(nextId);
  };

  const decide = (id: string) => {
    setPaused(true);
    setRun(startRun(ordered.filter(canDecideOnHome), id));
    setPanelOpen(true);
  };

  const stillWaiting = actions.filter((action) => !run?.made.includes(action.id)).length;

  const pick = (id: string) => {
    // The button just used leaves the queue without a blur event.
    setFocusWithin(false);
    show(id);
  };

  const putOffNote =
    later.length > 0 && current ? (
      <span data-testid="needs-you-later">
        {later.length} put off until tomorrow ·{" "}
        <button
          type="button"
          className="font-medium text-primary underline-offset-4 hover:underline"
          onClick={() => setLaterIds([])}
        >
          Bring back
        </button>
      </span>
    ) : null;

  const panel = (
    <HomeDecisionPanel
      run={run}
      open={panelOpen}
      leftOnHome={stillWaiting}
      onOpenChange={setPanelOpen}
      onNext={(outcome, note) => {
        if (!run) return;
        const item = runItem(run);
        if (outcome === "later" && item) putOff(item.id);
        // One decision on its own needs no summary: the toast has said it.
        if (run.items.length === 1) setPanelOpen(false);
        else setRun(advanceRun(run, outcome, note, ordered.map((action) => action.id)));
      }}
    />
  );

  if (slimWhenClear && actions.length === 0) {
    return (
      <>
        <section
          id="needs-you"
          aria-labelledby="needs-you-heading"
          data-testid="needs-you-focus"
          data-item-ids=""
          className="rounded-xl border bg-card shadow-card"
        >
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 p-4 sm:px-5">
            <span className="nx-focus-clear-mark nx-focus-clear-mark-slim" aria-hidden>
              {canSeeOps ? <CheckCircle2 /> : <Inbox />}
            </span>
            <div className="min-w-0 flex-1">
              <h2 id="needs-you-heading" className="text-lg font-semibold text-heading">
                {canSeeOps ? "All clear" : "Nothing waiting on you"}
              </h2>
              <p className="text-sm text-muted-foreground">
                {canSeeOps ? "Nothing needs your decision." : "Anything that needs you will show here."}
                {doneCount > 0 ? ` ${doneCount} done today.` : ""}
              </p>
            </div>
            <Link href={allHref} className="text-sm font-medium text-primary underline-offset-4 hover:underline">
              Open inbox
            </Link>
          </div>
          {clearLinks ? <div className="border-t border-border px-4 py-3 sm:px-5">{clearLinks}</div> : null}
        </section>
        {panel}
      </>
    );
  }

  return (
    <>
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
          {showFocus && listed.length > 0 ? null : (
            <span className="text-xs text-muted-foreground">{putOffNote}</span>
          )}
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
                      onClick={() => decide(current.id)}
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
                  <Button
                    type="button"
                    variant="ghost"
                    size="lg"
                    title="Puts it off until tomorrow. It still counts as waiting."
                    onClick={() => putOff(current.id)}
                  >
                    Later
                  </Button>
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
                      <span className="nx-focus-position sr-only">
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
                {showFocus ? (
                  <div className="flex items-center justify-between gap-2 px-2 text-xs text-muted-foreground">
                    <h3 className="shrink-0 font-medium">Up next</h3>
                    {putOffNote}
                  </div>
                ) : null}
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
                          <span className="nx-focus-next-words">
                            <span className="truncate">{action.shortTitle ?? action.title}</span>
                            <span className="nx-focus-next-reason">{action.reason}</span>
                          </span>
                          <DuePill action={action} short />
                        </button>
                      ) : (
                        <Link href={action.href} className="nx-focus-next" title={action.title}>
                          <ItemMark action={action} />
                          <span className="nx-focus-next-words">
                            <span className="truncate">{action.shortTitle ?? action.title}</span>
                            <span className="nx-focus-next-reason">{action.reason}</span>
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
            {later.length > 0 ? (
              <>
                <span className="nx-focus-clear-mark" aria-hidden>
                  <CheckCircle2 />
                </span>
                <p className="text-lg font-semibold text-heading">That is all for today</p>
                <p className="text-sm text-muted-foreground" data-testid="needs-you-later">
                  {later.length} put off until tomorrow.
                </p>
                <Button type="button" variant="outline" className="mt-3" onClick={() => setLaterIds([])}>
                  Bring back
                </Button>
              </>
            ) : canSeeOps ? (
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
      {panel}
    </>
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
      <ItemMark action={action} size="large" />
      <div className="nx-focus-words">
        <DuePill action={action} withKind />
        <p className="nx-focus-title">{action.shortTitle ?? action.title}</p>
        <p className="nx-focus-reason">{action.reason}</p>
      </div>
    </div>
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

const NONE: string[] = [];
/** Tells every reader in this tab; the browser's own event covers the other tabs. */
const laterListeners = new Set<() => void>();
/** The last value written here, for a browser that blocks storage. */
const laterFallback = new Map<string, string>();

function subscribeToLater(onChange: () => void): () => void {
  laterListeners.add(onChange);
  window.addEventListener("storage", onChange);
  return () => {
    laterListeners.delete(onChange);
    window.removeEventListener("storage", onChange);
  };
}

/** What this person put off today, in this browser. It all comes back tomorrow. */
function useLaterToday(userId: string, today: string): [string[], (ids: string[]) => void] {
  const key = `${NEEDS_YOU_LATER_KEY}:${userId}`;
  const raw = useSyncExternalStore(
    subscribeToLater,
    () => {
      try {
        return localStorage.getItem(key) ?? laterFallback.get(key) ?? null;
      } catch {
        return laterFallback.get(key) ?? null;
      }
    },
    () => null,
  );
  const ids = useMemo(() => (raw ? parseLaterIds(raw, today) : NONE), [raw, today]);
  const save = useCallback(
    (next: string[]) => {
      const value = JSON.stringify({ day: today, ids: next });
      laterFallback.set(key, value);
      try {
        localStorage.setItem(key, value);
      } catch {
        // Storage is blocked: it is remembered until the page is reloaded.
      }
      for (const tell of laterListeners) tell();
    },
    [key, today],
  );
  return [ids, save];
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

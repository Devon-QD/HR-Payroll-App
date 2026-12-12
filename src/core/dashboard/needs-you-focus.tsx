"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import {
  ArrowRight,
  Bell,
  CalendarDays,
  CheckCircle2,
  ClipboardCheck,
  FileText,
  Hourglass,
  Inbox,
  Package,
  UserCheck,
} from "lucide-react";

import { Button, buttonVariants } from "@/components/ui/button";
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
  updateNeedsYouDay,
} from "@/src/core/dashboard/needs-you-queue";
import { PersonAvatar } from "@/src/core/dashboard/person-avatar";

import "./dashboard-spotlight.css";
import "./needs-you-focus.css";

const QUEUE_SIZE = 5;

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

/**
 * Home's Needs you card: one decision in focus, the next few beside it. The
 * full list, with hiding, lives in the inbox. Nothing here closes a decision:
 * an item leaves only when the record behind it no longer needs anyone.
 */
export function NeedsYouFocus({
  actions,
  userId,
  today,
  canSeeOps,
  allHref,
}: {
  actions: NeedsYouAction[];
  userId: string;
  /** yyyy-mm-dd. The done count starts again each day. */
  today: string;
  canSeeOps: boolean;
  allHref: string;
}) {
  const [laterIds, setLaterIds] = useState<string[]>([]);
  const [pickedId, setPickedId] = useState<string | null>(null);
  const doneCount = useDoneToday(actions, userId, today);

  const ordered = useMemo(() => applyLater(actions, laterIds), [actions, laterIds]);
  const current = ordered.find((action) => action.id === pickedId) ?? ordered[0];
  const queue = ordered.filter((action) => action !== current);
  const total = doneCount + actions.length;

  const putOff = (id: string) => {
    setLaterIds((ids) => [...ids.filter((other) => other !== id), id]);
    setPickedId(null);
  };

  return (
    <section
      id="needs-you"
      aria-labelledby="needs-you-heading"
      data-testid="needs-you-focus"
      className="nx-focus rounded-xl border bg-card shadow-card"
    >
      <header className="nx-focus-head">
        <h2 id="needs-you-heading" className="text-base font-semibold text-heading">
          Needs you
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
        <div className="nx-focus-body" data-single={queue.length === 0 || undefined}>
          <div className="nx-focus-stage">
            <div aria-live="polite" className="nx-focus-live">
              {/* Keyed, so each new item slides in. */}
              <FocusItem key={current.id} action={current} />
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
              {queue.length > 0 ? (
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
            </div>
          </div>

          {queue.length > 0 ? (
            <div className="nx-focus-queue">
              <h3 className="px-2 text-xs font-medium text-muted-foreground">Up next</h3>
              <ul>
                {queue.slice(0, QUEUE_SIZE).map((action) => (
                  <li key={action.id}>
                    <button
                      type="button"
                      className="nx-focus-next"
                      title={action.title}
                      onClick={() => setPickedId(action.id)}
                    >
                      <ItemMark action={action} />
                      <span className="min-w-0 flex-1 truncate">{action.shortTitle ?? action.title}</span>
                      <DuePill action={action} short />
                    </button>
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

function FocusItem({ action }: { action: NeedsYouAction }) {
  return (
    <div className="nx-focus-item">
      <ItemMark action={action} large />
      <div className="min-w-0">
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

"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { X } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  readDashboardDismissalsClient,
  writeDashboardDismissals,
} from "@/src/core/dashboard/dashboard-dismissals";
import type { NeedsYouAction } from "@/src/core/dashboard/get-needs-you-actions";
import { PersonAvatar } from "@/src/core/dashboard/person-avatar";
import { UI_MOTION, UI_TYPOGRAPHY } from "@/src/config/ui-typography";

import "./dashboard-spotlight.css";

type NeedsYouStreamProps = {
  actions: NeedsYouAction[];
  userId: string;
  /** Server-hydrated dismissals (cookie) — avoids flash. */
  initialDismissedIds: string[];
  canSeeOps: boolean;
  /** Real operational attention still open (queues / source records). */
  hasOperationalAttention: boolean;
  /**
   * Optional link to the Action inbox (`/notifications`).
   * Dashboard uses this so Needs you and alerts stop competing as two homes.
   */
  inboxHref?: string;
  /** Override visible heading (default “Needs you”). */
  heading?: string;
  /** Extra class on the root stream wrapper. */
  className?: string;
};

export function NeedsYouStream({
  actions,
  userId,
  initialDismissedIds,
  canSeeOps,
  hasOperationalAttention,
  inboxHref,
  heading = "Needs you",
  className,
}: NeedsYouStreamProps) {
  const [dismissedIds, setDismissedIds] = useState<string[]>(() =>
    uniqueIds(initialDismissedIds),
  );
  const [showCleared, setShowCleared] = useState(false);

  const dismissed = useMemo(() => new Set(dismissedIds), [dismissedIds]);

  const persist = useCallback(
    (nextIds: string[]) => {
      const cleaned = uniqueIds(nextIds);
      setDismissedIds(cleaned);
      writeDashboardDismissals(userId, cleaned);
    },
    [userId],
  );

  // Heal once: cookie may be empty while localStorage still has ids.
  useEffect(() => {
    const fromClient = readDashboardDismissalsClient(userId);
    if (fromClient.length === 0) return;
    const merged = uniqueIds([...initialDismissedIds, ...fromClient]);
    if (merged.length > initialDismissedIds.length) {
      setDismissedIds(merged);
      writeDashboardDismissals(userId, merged);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- mount heal only
  }, [userId]);

  const visible = useMemo(
    () => actions.filter((a) => !dismissed.has(a.id)),
    [actions, dismissed],
  );
  const cleared = useMemo(
    () => actions.filter((a) => dismissed.has(a.id)),
    [actions, dismissed],
  );

  const dismissOne = useCallback(
    (id: string) => {
      if (dismissed.has(id)) return;
      persist([...dismissedIds, id]);
    },
    [dismissed, dismissedIds, persist],
  );

  const restoreOne = useCallback(
    (id: string) => {
      persist(dismissedIds.filter((x) => x !== id));
    },
    [dismissedIds, persist],
  );

  const clearAllVisible = useCallback(() => {
    persist(uniqueIds([...dismissedIds, ...visible.map((a) => a.id)]));
  }, [dismissedIds, persist, visible]);

  const restoreAllCleared = useCallback(() => {
    const clearedSet = new Set(cleared.map((a) => a.id));
    persist(dismissedIds.filter((id) => !clearedSet.has(id)));
    setShowCleared(false);
  }, [cleared, dismissedIds, persist]);

  const list = showCleared ? cleared : visible;
  const showingCleared = showCleared && cleared.length > 0;

  const showToolbar =
    visible.length > 0 ||
    cleared.length > 0 ||
    showingCleared ||
    Boolean(inboxHref);

  return (
    <div
      id="needs-you"
      className={cn(
        "nx-dashboard-stream mt-5 scroll-mt-6 sm:mt-6",
        className,
      )}
    >
      {showToolbar ? (
        <div className="nx-dashboard-stream-toolbar">
          <h2 className={UI_TYPOGRAPHY.sectionHeading}>
            {heading}
          </h2>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            {inboxHref ? (
              <Link
                href={inboxHref}
                className={cn(
                  "inline-flex min-h-10 items-center text-sm font-medium text-muted-foreground underline-offset-2 hover:text-foreground hover:underline",
                  UI_MOTION.interactive,
                )}
              >
                Open inbox
              </Link>
            ) : null}
            {cleared.length > 0 ? (
              <button
                type="button"
                className={cn(
                  "inline-flex min-h-10 items-center px-1 text-sm font-medium text-muted-foreground underline-offset-2 hover:text-foreground hover:underline",
                  UI_MOTION.interactive,
                )}
                onClick={() => setShowCleared((v) => !v)}
              >
                {showCleared
                  ? "Hide cleared"
                  : `Show cleared (${cleared.length})`}
              </button>
            ) : null}
            {!showingCleared && visible.length > 1 ? (
              <button
                type="button"
                className={cn(
                  "inline-flex min-h-10 items-center px-1 text-sm font-medium text-muted-foreground underline-offset-2 hover:text-foreground hover:underline",
                  UI_MOTION.interactive,
                )}
                onClick={clearAllVisible}
              >
                Hide on this screen
              </button>
            ) : null}
            {showingCleared && cleared.length > 0 ? (
              <button
                type="button"
                className={cn(
                  "inline-flex min-h-10 items-center px-1 text-sm font-medium text-muted-foreground underline-offset-2 hover:text-foreground hover:underline",
                  UI_MOTION.interactive,
                )}
                onClick={restoreAllCleared}
              >
                Restore all
              </button>
            ) : null}
          </div>
        </div>
      ) : (
        <h2 className="sr-only">{heading}</h2>
      )}

      {list.length > 0 ? (
        <ul className="nx-dashboard-stream-list">
          {list.map((action, index) => (
            <li
              key={action.id}
              className="nx-dashboard-stream-row"
              style={{ animationDelay: `${Math.min(index, 8) * 35}ms` }}
            >
              {showingCleared ? (
                <div className="nx-dashboard-stream-link nx-dashboard-stream-link--cleared">
                  {action.personName ? (
                    <PersonAvatar name={action.personName} photoUrl={action.photoUrl} />
                  ) : null}
                  <StreamBody action={action} muted />
                  <div className="flex shrink-0 items-center gap-1.5">
                    <Badge variant="secondary">cleared</Badge>
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      className="text-xs font-medium"
                      onClick={() => restoreOne(action.id)}
                    >
                      Restore
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="group/row nx-dashboard-stream-link">
                  <Link
                    href={action.href}
                    className={cn(
                      "flex min-w-0 flex-1 items-start gap-3 outline-none",
                      UI_MOTION.interactive,
                    )}
                    onClick={() => dismissOne(action.id)}
                  >
                    {action.dueInDays !== undefined ? (
                      <DaysBadge days={action.dueInDays} urgency={action.urgency} />
                    ) : null}
                    {action.personName ? (
                      <PersonAvatar name={action.personName} photoUrl={action.photoUrl} />
                    ) : null}
                    <StreamBody action={action} />
                    {action.actionLabel ? (
                      <span className="nx-row-action" aria-hidden>
                        {action.actionLabel}
                      </span>
                    ) : action.urgency === "high" ? (
                      <Badge variant="warning" className="mt-0.5 shrink-0">
                        Urgent
                      </Badge>
                    ) : (
                      <span
                        className={cn(
                          "mt-2 size-2 shrink-0 rounded-full",
                          action.urgency === "medium"
                            ? "bg-warning"
                            : "bg-muted-foreground/40",
                        )}
                        aria-label={
                          action.urgency === "medium" ? "Due soon" : "Low priority"
                        }
                        title={action.urgency === "medium" ? "Due soon" : "Low priority"}
                      />
                    )}
                  </Link>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className={cn(
                      "nx-dashboard-stream-dismiss mt-0.5 shrink-0",
                      UI_MOTION.interactive,
                    )}
                    aria-label={`Hide ${action.title} on this screen`}
                    title="Hides it here. The decision stays open."
                    onClick={() => dismissOne(action.id)}
                  >
                    <X aria-hidden />
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      ) : showingCleared ? (
        <p className="nx-dashboard-stream-empty">No cleared items.</p>
      ) : cleared.length > 0 ? (
        <p className="nx-dashboard-stream-empty">
          Attention list cleared
          {hasOperationalAttention
            ? " — open work still lives in the queues above."
            : "."}
        </p>
      ) : canSeeOps ? (
        <p className="nx-dashboard-stream-empty">
          Nothing needs your decision right now. Operational queues are clear.
        </p>
      ) : (
        <p className="nx-dashboard-stream-empty">
          No leave, contract, or asset monitoring permissions on this account.
          Use the sidebar, or ask an administrator for access.
        </p>
      )}
    </div>
  );
}

/** "5 days", "Today", "3 days late" — coloured by how soon it is. */
function DaysBadge({
  days,
  urgency,
}: {
  days: number;
  urgency: NeedsYouAction["urgency"];
}) {
  const tone =
    days < 0 || days <= 7 || urgency === "high"
      ? "danger"
      : days <= 30
        ? "warning"
        : "default";
  const [figure, unit] =
    days === 0
      ? ["Today", ""]
      : days < 0
        ? [String(Math.abs(days)), Math.abs(days) === 1 ? "day late" : "days late"]
        : [String(days), days === 1 ? "day" : "days"];
  return (
    <span className="nx-days-badge mt-0.5" data-tone={tone} title={days < 0 ? "Overdue" : "Days left"}>
      {figure}
      {unit ? <small>{unit}</small> : null}
    </span>
  );
}

function StreamBody({
  action,
  muted = false,
}: {
  action: NeedsYouAction;
  muted?: boolean;
}) {
  return (
    <div className="min-w-0 flex-1">
      <p
        className={cn(
          "truncate text-sm font-semibold tracking-tight",
          muted && "text-muted-foreground",
        )}
      >
        {action.title}
      </p>
      <p
        className={cn(
          "mt-0.5 text-xs leading-snug text-muted-foreground",
          muted && "opacity-80",
        )}
      >
        {action.reason}
      </p>
    </div>
  );
}

function uniqueIds(ids: Iterable<string>): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const id of ids) {
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

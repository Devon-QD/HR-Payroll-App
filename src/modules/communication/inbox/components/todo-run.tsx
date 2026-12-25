"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowUpRight, CheckCircle2, Clock } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { DecisionDetails, useOptionKeys, type DecidableResult } from "@/src/core/dashboard/decision-details";
import { runSummary, type DecisionNote } from "@/src/core/dashboard/decision-run";
import { PersonAvatar } from "@/src/core/dashboard/person-avatar";
import { InboxDoneToggle } from "@/src/modules/communication/inbox/components/inbox-client";
import { notifyInboxChanged } from "@/src/modules/communication/inbox/hooks/use-inbox-badge";
import { nextTodo, todoOrder } from "@/src/modules/communication/inbox/lib/todo-run";
import type { InboxItem } from "@/src/modules/communication/inbox/lib/inbox-types";

import "@/src/core/dashboard/dashboard-spotlight.css";
import "@/src/core/dashboard/needs-you-focus.css";

const LEFT_FOR_NOW = "left for now";

export type TodoRunItem = {
  key: string;
  name: string;
  heading: string;
  subtitle: string;
  badge: InboxItem["badge"];
  personName: string | null;
  href: string;
  canMarkDone: boolean;
};

/**
 * To do, one after another: the decision (or the item's own details) with how
 * far through the list you are. A saved decision opens the next one; "Later"
 * goes on and leaves this one on the list. Nothing is ticked off by being
 * opened or passed over.
 */
export function TodoRun({
  running,
  keys,
  opened,
  listHref,
  itemHrefs,
  item,
  decision,
  children,
}: {
  /** To do itself; the other two views only show details. */
  running: boolean;
  /** Everything listed now, in order. */
  keys: string[];
  /** The person chose this item (or came on to it), rather than the first being shown. */
  opened: boolean;
  listHref: string;
  itemHrefs: Record<string, string>;
  item: TodoRunItem | null;
  decision: DecidableResult | null;
  /** The item's own details, when it is not decided with the shared form. */
  children: ReactNode;
}) {
  const router = useRouter();
  const paneRef = useRef<HTMLDivElement>(null);
  const [first] = useState(keys);
  const [made, setMade] = useState<string[]>([]);
  const [later, setLater] = useState<string[]>([]);
  const [note, setNote] = useState<(DecisionNote & { /** Said above this one only: the item it led on to. */ at: string | null }) | null>(null);
  const [ended, setEnded] = useState(false);

  // Fixed when To do opens, so "3 of 6" does not change under anyone; what arrives meanwhile goes last.
  const order = todoOrder(first, keys);
  const position = item ? order.indexOf(item.key) + 1 : 0;
  const finished = running && ended && !opened;
  const cameOnHere = finished || (note !== null && note.at === item?.key);

  useOptionKeys(running && decision !== null && !finished, paneRef);

  // The button just pressed is gone, so the keyboard moves to what replaced it.
  useEffect(() => {
    if (cameOnHere) paneRef.current?.focus({ preventScroll: true });
  }, [cameOnHere, item?.key]);

  const move = (outcome: "made" | "later", word: string) => {
    if (!item) return;
    const nowMade = outcome === "made" ? [...made, item.key] : made;
    const nowLater = outcome === "later" ? [...later.filter((key) => key !== item.key), item.key] : later;
    setMade(nowMade);
    setLater(nowLater);
    const next = nextTodo(order, item.key, keys, [...nowMade, ...nowLater]);
    setNote({ name: item.name, word, at: next });
    setEnded(next === null);
    if (outcome === "made") notifyInboxChanged();
    router.replace(next ? itemHrefs[next]! : listHref, { scroll: false });
    if (outcome === "made") router.refresh();
  };

  if (finished) {
    const left = keys.filter((key) => !made.includes(key)).length;
    return (
      <div ref={paneRef} tabIndex={-1} className="nx-focus-clear outline-none" data-testid="todo-finished">
        <span className="nx-focus-clear-mark" aria-hidden>
          <CheckCircle2 />
        </span>
        <p className="text-lg font-semibold text-heading">{runSummary({ made, later }, LEFT_FOR_NOW)}</p>
        <p className="text-sm text-muted-foreground">
          {left === 0 ? "Nothing else is waiting on you." : `${left === 1 ? "1 thing is" : `${left} things are`} still on your list.`}
        </p>
      </div>
    );
  }

  return (
    <div ref={paneRef} tabIndex={-1} className="nx-decision-panel flex min-h-full flex-col gap-5 outline-none">
      {running && position > 0 && order.length > 1 ? (
        <div className="-mt-1 space-y-2.5">
          <p className="text-sm font-semibold text-heading" data-testid="todo-position">
            {position} of {order.length}
          </p>
          <div className="nx-decision-progress" aria-hidden>
            <span style={{ transform: `scaleX(${(position - 1) / order.length})` }} />
          </div>
        </div>
      ) : null}
      {running && note && cameOnHere ? (
        <p className="nx-decision-saved" role="status" data-testid="todo-saved">
          {note.word === LEFT_FOR_NOW ? <Clock aria-hidden /> : <CheckCircle2 aria-hidden />}
          {note.word === LEFT_FOR_NOW ? `${note.name}, ${note.word}` : `Saved: ${note.name}, ${note.word}`}
        </p>
      ) : null}
      {item && decision ? (
        // Keyed, so nothing typed for one person is ever carried to the next.
        <div key={item.key} className="max-w-2xl space-y-5" data-testid="inbox-detail" data-item-key={item.key}>
          <div className="flex items-start gap-3.5">
            {item.personName ? <PersonAvatar name={item.personName} size="medium" /> : null}
            <div className="min-w-0 flex-1">
              {item.badge ? <Badge variant={item.badge.tone}>{item.badge.label}</Badge> : null}
              <h2 className="mt-1 font-heading text-lg leading-snug font-semibold text-heading" data-testid="inbox-detail-title">
                {item.heading}
              </h2>
              <p className="text-sm text-muted-foreground">{item.subtitle}</p>
            </div>
          </div>
          <DecisionDetails result={decision} onDone={(word) => move("made", word)} />
        </div>
      ) : (
        children
      )}
      {running && item ? (
        <div className="mt-auto flex flex-wrap items-center gap-2 border-t border-border pt-4">
          {order.length > 1 ? (
            <Button type="button" variant="ghost" size="sm" onClick={() => move("later", LEFT_FOR_NOW)} title="Goes to the next one. This stays on your list.">
              {decision ? "Later" : "Next"}
            </Button>
          ) : null}
          {decision ? (
            <>
              <Link href={item.href} className={buttonVariants({ variant: "ghost", size: "sm" })}>
                Open the full record
                <ArrowUpRight aria-hidden />
              </Link>
              {item.canMarkDone ? (
                <span className="ml-auto" title="Only clears it from your own list. Nothing is decided.">
                  <InboxDoneToggle itemKey={item.key} done={false} quiet />
                </span>
              ) : null}
            </>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

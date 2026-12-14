import Link from "next/link";
import { ArrowRight, CircleAlert, CircleCheck, CircleDashed, ListChecks, type LucideIcon } from "lucide-react";

import { CalmCard } from "@/src/components/record/detail";
import type { PersonToDos, ToDo } from "@/src/modules/hr/lib/person-to-do";

const WAITING_ON: Record<NonNullable<ToDo["waitingOn"]>, string> = {
  EMPLOYEE: "the employee",
  HR: "HR",
  PAYROLL: "Payroll",
  ICT: "ICT",
  ADMINISTRATION: "Administration",
  SUPERVISOR: "their supervisor",
};

function Line({ item, icon: Icon, tone }: { item: ToDo; icon: LucideIcon; tone: string }) {
  return (
    <li className="flex flex-wrap items-start gap-x-3 gap-y-1 py-2.5 text-sm">
      <Icon aria-hidden className={`mt-0.5 size-4 shrink-0 ${tone}`} />
      <div className="min-w-0 flex-1 basis-56">
        <p className="font-medium">{item.label}</p>
        {item.detail ? <p className="text-muted-foreground">{item.detail}</p> : null}
        {item.waitingOn ? <p className="text-xs text-muted-foreground">Waiting on {WAITING_ON[item.waitingOn]}</p> : null}
      </div>
      {item.href ? <Link href={item.href} className="nx-calm-card-action" aria-label={`Open ${item.label}`}>Open</Link> : null}
    </li>
  );
}

/** What is left for this person; what is already in place is folded away. */
export function PersonToDoCard({ toDos: { left, notes, done } }: { toDos: PersonToDos }) {
  const settled = notes.length + done.length;
  return (
    <CalmCard
      icon={ListChecks}
      title="What's left to do"
      meta={<span className="text-sm text-muted-foreground" data-testid="to-do-count">{left.length === 0 ? "Nothing" : left.length}</span>}
    >
      {left.length ? (
        <ul className="divide-y divide-border" data-testid="to-do-list">
          {left.map((item) => <Line key={item.key} item={item} icon={CircleAlert} tone="text-warning-ink" />)}
        </ul>
      ) : null}
      {settled ? (
        <details className={left.length ? "mt-1 border-t border-border pt-2.5" : undefined}>
          <summary className="cursor-pointer text-sm text-muted-foreground">
            {[done.length ? `${done.length} in place` : null, notes.length ? `${notes.length} for information` : null].filter(Boolean).join(" · ")}
          </summary>
          <ul className="mt-1 divide-y divide-border">
            {notes.map((item) => <Line key={item.key} item={item} icon={CircleDashed} tone="text-muted-foreground" />)}
            {done.map((item) => <Line key={item.key} item={{ ...item, href: null }} icon={CircleCheck} tone="text-success" />)}
          </ul>
        </details>
      ) : null}
    </CalmCard>
  );
}

/** The same list in one line, for the Overview. */
export function PersonToDoLine({ employeeId, left }: { employeeId: string; left: ToDo[] }) {
  if (left.length === 0) return null;
  return (
    <Link
      href={`/people/employees/${employeeId}/lifecycle`}
      data-testid="to-do-line"
      className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-lg border border-warning/40 bg-warning/10 px-4 py-2.5 text-sm text-warning-ink transition-colors hover:bg-warning/15"
    >
      <span className="min-w-0 flex-1 basis-60">
        <span className="font-medium">{left.length} {left.length === 1 ? "thing" : "things"} to do</span>
        {" · "}
        {left.map((item) => item.label).join(", ")}
      </span>
      <span className="inline-flex shrink-0 items-center gap-1 font-medium">See what&apos;s left <ArrowRight aria-hidden className="size-4" /></span>
    </Link>
  );
}

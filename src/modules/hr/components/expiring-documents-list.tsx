"use client";

import { useEffect, useRef, useState, useTransition, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, ChevronRight, CircleCheck } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { PersonAvatar } from "@/src/core/dashboard/person-avatar";
import { formatDisplayDate } from "@/src/lib/format";
import {
  renewEmployeeDocument,
  setDocumentNotNeeded,
  undoEmployeeDocumentRenewal,
  type ExpiringDocumentState,
} from "@/src/modules/hr/actions/expiring-documents";
import { RenewDocumentFields } from "@/src/modules/hr/components/renew-document-fields";
import type { ExpiringDocumentsPage, ExpiringListRow } from "@/src/modules/hr/data/get-expiring-documents";
import { expiringGroup, type DocumentKind, type ExpiringGroup } from "@/src/modules/hr/lib/document-expiry";

const IDLE: ExpiringDocumentState = { status: "idle", message: "" };
const GROUPS: { key: ExpiringGroup; title: string; tone: string }[] = [
  { key: "expired", title: "Expired", tone: "text-destructive" },
  { key: "soon", title: "In the next 30 days", tone: "text-warning-ink" },
  { key: "later", title: "Later", tone: "text-foreground" },
];
const card = "rounded-xl border border-border bg-card px-4 pt-4 pb-1 sm:px-5";
const row = "flex flex-wrap items-center gap-x-4 gap-y-3 py-4";
const buttons = "ml-auto flex shrink-0 flex-wrap justify-end gap-2";

type WithPhoto<T> = T & { photoUrl?: string | null };
type Said = { message: string; undo: { kind: DocumentKind; id: string; what: "renewal" | "stop" } | null };

const key = (item: { kind: DocumentKind; id: string }) => `${item.kind}-${item.id}`;
const firstName = (name: string) => name.split(" ")[0];

/** "Tue 19 Jan 2027, in 15 days"; "Expired 28 Dec 2026, 7 days ago". */
function when({ expiryDate, daysLeft }: ExpiringListRow): string {
  const day = formatDisplayDate(expiryDate);
  const count = Math.abs(daysLeft);
  if (daysLeft < 0) return `Expired ${day}, ${count === 1 ? "yesterday" : `${count} days ago`}`;
  const weekday = new Date(`${expiryDate}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", timeZone: "UTC" });
  return `${weekday} ${day}, ${count === 0 ? "today" : count === 1 ? "tomorrow" : `in ${count} days`}`;
}

function remindedText({ reminded, firstName: person }: ExpiringListRow): string {
  if ("on" in reminded) return `${person} was reminded ${formatDisplayDate(reminded.on)}`;
  switch (reminded.why) {
    case "hidden":
      return `HR only, so ${person} is not reminded`;
    case "no-login":
      return `${person} has no login, so only HR is reminded`;
    case "off":
      return "Only HR is reminded";
    case "not-yet":
      return `${person} has not been reminded yet`;
  }
}

function Who({ name, sub }: { name: string; sub: string }) {
  return (
    <span className="min-w-0 flex-1 basis-40">
      <span className="block text-[0.9375rem] font-semibold text-heading">{name}</span>
      <span className="block text-sm text-muted-foreground">{sub}</span>
    </span>
  );
}

export function ExpiringDocumentsList({
  page,
  today,
  openKey,
}: {
  page: Omit<ExpiringDocumentsPage, "rows"> & { rows: WithPhoto<ExpiringListRow>[] };
  today: string;
  /** The form to open on arrival, from Home or a reminder. */
  openKey: string | null;
}) {
  const router = useRouter();
  const [open, setOpen] = useState<string | null>(openKey);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [said, setSaid] = useState<Said | null>(null);
  const [pending, start] = useTransition();
  const opened = useRef<HTMLLIElement>(null);
  const banner = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (openKey) opened.current?.scrollIntoView({ block: "center" });
  }, [openKey]);

  const toggle = (id: string | null) => {
    setErrors({});
    setOpen((was) => (was === id ? null : id));
  };
  const run = (
    action: typeof renewEmployeeDocument,
    formData: FormData,
    then: (result: ExpiringDocumentState) => Said,
  ) =>
    start(async () => {
      const result = await action(IDLE, formData);
      setErrors(result.fieldErrors ?? {});
      if (result.status !== "success") {
        toast.error(result.message);
        return;
      }
      setSaid(then(result));
      setOpen(null);
      router.refresh();
      banner.current?.scrollIntoView({ block: "nearest" });
    });

  const save = (item: ExpiringListRow) => (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    run(renewEmployeeDocument, new FormData(event.currentTarget), (result) => ({
      message: result.message,
      undo: result.newId ? { kind: item.kind, id: result.newId, what: "renewal" } : null,
    }));
  };
  const mark = (item: { kind: DocumentKind; id: string }, stop: boolean) => {
    const formData = new FormData();
    formData.set("kind", item.kind);
    formData.set("id", item.id);
    formData.set("stop", stop ? "1" : "0");
    run(setDocumentNotNeeded, formData, (result) => ({
      message: result.message,
      undo: stop ? { kind: item.kind, id: item.id, what: "stop" } : null,
    }));
  };
  const undo = (what: NonNullable<Said["undo"]>) => {
    if (what.what === "stop") return mark(what, false);
    const formData = new FormData();
    formData.set("kind", what.kind);
    formData.set("id", what.id);
    run(undoEmployeeDocumentRenewal, formData, (result) => ({ message: result.message, undo: null }));
  };

  return (
    <div className="space-y-5" data-testid="expiring-documents">
      {/* Always there so it is read out; takes no room until it says something. */}
      <div ref={banner} role="status" className={said ? undefined : "mb-0!"}>
        {said ? (
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-success/40 bg-success-bg px-4 py-3 text-sm sm:px-5">
            <CircleCheck className="size-5 shrink-0 text-success" aria-hidden />
            <span className="min-w-0 flex-1 basis-56 font-semibold">{said.message}</span>
            {said.undo ? (
              <Button type="button" variant="outline" size="lg" disabled={pending} onClick={() => undo(said.undo!)}>
                Undo
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>

      {page.rows.length === 0 ? (
        <section className={cn(card, "pb-4")}>
          <p className="text-sm">Nothing has run out, and nothing runs out in the next few months.</p>
        </section>
      ) : null}

      {GROUPS.map((group) => {
        const rows = page.rows.filter((item) => expiringGroup(item.daysLeft) === group.key);
        if (rows.length === 0) return null;
        return (
          <section key={group.key} className={card} aria-labelledby={`expiring-${group.key}`}>
            <h2 id={`expiring-${group.key}`} className="text-base font-semibold text-heading">{group.title}</h2>
            <ul className="divide-y divide-border">
              {rows.map((item) => {
                const id = key(item);
                const isOpen = open === id;
                return (
                  <li key={id} ref={id === openKey ? opened : undefined} data-testid={`expiring-${id}`}>
                    <div className={row}>
                      <PersonAvatar name={item.employeeName} photoUrl={item.photoUrl} employeeId={item.employeeId} />
                      <span className="min-w-0 flex-1 basis-40">
                        <span className="block text-[0.9375rem] font-semibold text-heading">{item.name}</span>
                        <span className="block text-sm text-muted-foreground">
                          <Link href={`/people/employees/${item.employeeId}/documents`} className="underline-offset-4 hover:underline">
                            {item.employeeName}
                          </Link>
                          {item.positionTitle ? ` · ${item.positionTitle}` : ""}
                        </span>
                      </span>
                      <span className="min-w-0 flex-1 basis-44">
                        <span className={cn("block text-sm font-semibold", group.tone)}>{when(item)}</span>
                        <span className="block text-[0.8125rem] text-muted-foreground">{remindedText(item)}</span>
                      </span>
                      <span className={buttons}>
                        <Button
                          type="button"
                          variant="ghost"
                          size="lg"
                          disabled={pending}
                          aria-label={`${item.name} of ${item.employeeName} is not needed`}
                          onClick={() => mark(item, true)}
                        >
                          Not needed
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="lg"
                          aria-expanded={isOpen}
                          aria-label={`Add new copy of ${item.name} for ${item.employeeName}`}
                          onClick={() => toggle(id)}
                        >
                          Add new copy
                        </Button>
                      </span>
                    </div>
                    {isOpen ? (
                      <form noValidate onSubmit={save(item)} className="mb-4 space-y-4 rounded-xl bg-muted/50 p-4" data-testid="renew-form">
                        <input type="hidden" name="kind" value={item.kind} />
                        <input type="hidden" name="id" value={item.id} />
                        <RenewDocumentFields
                          kind={item.kind}
                          number={item.number}
                          numberLabel="Number on it"
                          copyLabel="Copy of the new one"
                          today={today}
                          errors={errors}
                        />
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <p className="min-w-0 flex-1 basis-56 text-[0.8125rem] text-muted-foreground">
                            The old one stays in their file, marked as replaced.
                          </p>
                          <span className="flex gap-2">
                            <Button type="button" variant="outline" size="lg" onClick={() => toggle(null)}>Cancel</Button>
                            <Button type="submit" size="lg" disabled={pending}>{pending ? "Saving…" : "Save"}</Button>
                          </span>
                        </div>
                      </form>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}

      {page.renewed.length > 0 ? (
        <section className={card} aria-labelledby="expiring-renewed" data-testid="expiring-renewed">
          <h2 id="expiring-renewed" className="text-base font-semibold text-heading">Renewed in the last 30 days</h2>
          <ul className="divide-y divide-border">
            {page.renewed.map((item) => (
              <li key={key(item)} className={row}>
                <span aria-hidden className="flex size-9 shrink-0 items-center justify-center rounded-full bg-success text-card">
                  <Check className="size-4.5" strokeWidth={2.5} />
                </span>
                <Who name={item.name} sub={[item.employeeName, item.positionTitle].filter(Boolean).join(" · ")} />
                <span className="min-w-0 flex-1 basis-44">
                  <span className="block text-sm font-semibold">
                    {item.expiryDate ? `Now runs to ${formatDisplayDate(item.expiryDate)}` : "Has no expiry date"}
                  </span>
                  <span className="block text-[0.8125rem] text-muted-foreground">
                    Added{item.addedBy ? ` by ${item.addedBy}` : ""}, {formatDisplayDate(item.addedOn)}
                  </span>
                </span>
                <span className={buttons}>
                  {item.href ? (
                    // A file, not a page: a plain link, so nothing opens it early.
                    <Button
                      variant="outline"
                      size="lg"
                      nativeButton={false}
                      render={<a href={item.href} target="_blank" rel="noreferrer" aria-label={`See the new ${item.name} of ${item.employeeName}`} />}
                    >
                      See the copy
                    </Button>
                  ) : null}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {page.stopped.length > 0 ? (
        <details className={cn(card, "group pb-4 open:pb-1")} data-testid="expiring-stopped">
          <summary className="flex cursor-pointer list-none items-center gap-2 text-base font-semibold text-heading">
            <ChevronRight className="size-4 transition-transform group-open:rotate-90" aria-hidden />
            Not needed ({page.stopped.length})
          </summary>
          <ul className="divide-y divide-border">
            {page.stopped.map((item) => (
              <li key={key(item)} className={row}>
                <Who name={item.name} sub={[item.employeeName, item.positionTitle].filter(Boolean).join(" · ")} />
                <span className="min-w-0 flex-1 basis-44 text-[0.8125rem] text-muted-foreground">
                  {item.stoppedBy ? `Marked by ${item.stoppedBy}, ` : "Marked "}
                  {formatDisplayDate(item.stoppedOn)}
                </span>
                <span className={buttons}>
                  <Button
                    type="button"
                    variant="outline"
                    size="lg"
                    disabled={pending}
                    aria-label={`Remind ${firstName(item.employeeName)} about ${item.name} again`}
                    onClick={() => mark(item, false)}
                  >
                    Remind again
                  </Button>
                </span>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  );
}

"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Award, Heart, Send } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { CalmCard } from "@/src/components/record/detail";
import { FieldHint, FieldLabel } from "@/src/components/ui/field";
import { THANKS_MAX } from "@/src/lib/celebrations";
import { formatDisplayDate } from "@/src/lib/format";
import { submitKeepingValues } from "@/src/lib/use-keep-values-form-action";
import { useToastAction } from "@/src/lib/use-toast-action";
import { changeKindNote, searchPeopleToThank, sendThanks, setMyCelebrations, type KindNoteState } from "@/src/modules/hr/actions/kind-notes";
import type { KindNoteView, MyMoments, ThanksPerson } from "@/src/modules/hr/data/get-kind-notes";

const idle: KindNoteState = { status: "idle", message: "" };
const years = (count: number) => `${count} ${count === 1 ? "year" : "years"}`;

function useNoteChange() {
  const router = useRouter();
  const [run, pending] = useToastAction(changeKindNote, idle, () => router.refresh());
  const change = (id: string, what: "share" | "unshare" | "seen" | "remove") => {
    const data = new FormData();
    data.set("id", id);
    data.set("change", what);
    run(data);
  };
  return [change, pending] as const;
}

/** On My Profile, for the person alone: their anniversary, and thanks they have not put away. */
export function MyMomentsCard({ data }: { data: MyMoments }) {
  const [change, pending] = useNoteChange();
  const buttons = (id: string, about: string) => (
    <span className="flex flex-wrap gap-2">
      <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => change(id, "share")} aria-label={`Show my department: ${about}`}>Show my department</Button>
      <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={() => change(id, "seen")} aria-label={`Put away: ${about}`}>Put away</Button>
    </span>
  );
  const { anniversary, thanks } = data;
  return (
    <CalmCard icon={Heart} title="For you" action={thanks.length > 0 ? { label: "All thanks", href: "/me/thanks" } : undefined} data-testid="my-moments">
      <ul className="divide-y divide-border text-sm">
        {anniversary ? (
          <li className="flex flex-wrap items-center gap-3 py-3 first:pt-0 last:pb-0" data-moment="anniversary">
            <Award className="size-5 shrink-0 text-primary" aria-hidden />
            <span className="min-w-0 flex-1 basis-56">
              <span className="block font-medium">{anniversary.today ? `${years(anniversary.years)} with us today` : `${years(anniversary.years)} with us this week`}. Thank you.</span>
              <span className="block text-muted-foreground">Only you see this, unless you choose to show it.</span>
            </span>
            {buttons(anniversary.id, "work anniversary")}
          </li>
        ) : null}
        {thanks.map((note) => (
          <li key={note.id} className="flex flex-wrap items-center gap-3 py-3 first:pt-0 last:pb-0" data-moment="thanks">
            <Heart className="size-5 shrink-0 text-primary" aria-hidden />
            <span className="min-w-0 flex-1 basis-56">
              <span className="block font-medium break-words">{note.message}</span>
              <span className="block text-muted-foreground">From {note.from ?? "someone who has left"}. Only you see this.</span>
            </span>
            {buttons(note.id, `thanks from ${note.from ?? "someone who has left"}`)}
          </li>
        ))}
      </ul>
    </CalmCard>
  );
}

/** Choose a person by name, write a few words, send. */
export function SayThanksForm({ initial }: { initial: ThanksPerson | null }) {
  const router = useRouter();
  const [person, setPerson] = useState<ThanksPerson | null>(initial);
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<{ query: string; people: ThanksPerson[] } | null>(null);
  const [message, setMessage] = useState("");
  const [run, pending] = useToastAction(sendThanks, idle, () => {
    setPerson(null);
    setQuery("");
    setMessage("");
    router.refresh();
  });
  const wanted = query.trim();
  useEffect(() => {
    if (person || wanted.length < 2) return;
    let live = true;
    const timer = setTimeout(() => {
      searchPeopleToThank(wanted).then(
        (people) => live && setFound({ query: wanted, people }),
        () => live && setFound({ query: wanted, people: [] }),
      );
    }, 250);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [wanted, person]);
  const results = wanted.length >= 2 && found?.query === wanted ? found.people : null;

  return (
    <form onSubmit={submitKeepingValues(run)} className="space-y-4" data-testid="say-thanks">
      <input type="hidden" name="toUserId" value={person?.userId ?? ""} />
      {person ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border px-3 py-2 text-sm">
          <span>
            <span className="block font-medium">{person.name}</span>
            {person.subtitle ? <span className="block text-muted-foreground">{person.subtitle}</span> : null}
          </span>
          <Button type="button" size="sm" variant="ghost" onClick={() => setPerson(null)}>Change</Button>
        </div>
      ) : (
        <div>
          <FieldLabel htmlFor="thanks-person">Who do you want to thank?</FieldLabel>
          <Input
            id="thanks-person"
            className="mt-2"
            autoComplete="off"
            placeholder="Type a name"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            // Enter here chooses nobody, so it must not send.
            onKeyDown={(event) => event.key === "Enter" && event.preventDefault()}
          />
          <div aria-live="polite">
            {results && results.length === 0 ? <FieldHint>Nobody by that name.</FieldHint> : null}
            {results && results.length > 0 ? (
              <ul aria-label="People found" className="mt-2 divide-y divide-border rounded-lg border border-border">
                {results.map((row) => (
                  <li key={row.userId}>
                    <button type="button" onClick={() => setPerson(row)} className="block min-h-11 w-full px-3 py-2 text-left text-sm outline-none hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset">
                      <span className="block font-medium">{row.name}</span>
                      {row.subtitle ? <span className="block text-muted-foreground">{row.subtitle}</span> : null}
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        </div>
      )}
      <div>
        <FieldLabel htmlFor="thanks-message">Your note</FieldLabel>
        <Textarea id="thanks-message" name="message" className="mt-2" rows={3} maxLength={THANKS_MAX} value={message} onChange={(event) => setMessage(event.target.value)} placeholder="What did they do that helped?" />
        <FieldHint>Only they see it, and HR does not. They may choose to show it to their department, with your name.</FieldHint>
      </div>
      <Button type="submit" disabled={pending || !person || message.trim().length < 2}>
        <Send aria-hidden />
        {pending ? "Sending…" : "Send thanks"}
      </Button>
    </form>
  );
}

const line = (note: KindNoteView) => (note.kind === "ANNIVERSARY" ? `${years(note.years ?? 0)} with the organisation` : (note.message ?? ""));

/** Notes in a list. `mine`: the ones they may show, stop showing or delete. */
export function KindNoteList({ notes, view, canShare = false }: { notes: KindNoteView[]; view: "mine" | "sent" | "team"; canShare?: boolean }) {
  const [change, pending] = useNoteChange();
  return (
    <ul className="divide-y divide-border text-sm">
      {notes.map((note) => (
        <li key={note.id} className="flex flex-wrap items-center gap-3 py-3 first:pt-0 last:pb-0">
          <span className="min-w-0 flex-1 basis-56">
            <span className="block font-medium break-words">{line(note)}</span>
            <span className="block text-muted-foreground">
              {[
                view === "mine" ? null : `To ${note.to}`,
                view === "sent" || note.kind === "ANNIVERSARY" ? null : `From ${note.from ?? "someone who has left"}`,
                formatDisplayDate(note.on),
                view === "mine" && note.shared ? "Your department can see this" : null,
              ].filter(Boolean).join(" · ")}
            </span>
          </span>
          {view === "mine" ? (
            <span className="flex flex-wrap gap-2">
              {note.shared ? (
                <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => change(note.id, "unshare")} aria-label={`Stop showing: ${line(note)}`}>Stop showing</Button>
              ) : canShare ? (
                <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => change(note.id, "share")} aria-label={`Show my department: ${line(note)}`}>Show my department</Button>
              ) : null}
              {note.kind === "THANKS" ? (
                <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={() => change(note.id, "remove")} aria-label={`Delete: ${line(note)}`}>Delete</Button>
              ) : null}
            </span>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

/** The person's own switch. Saves as it is changed. */
export function MyCelebrationsSwitch({ on }: { on: boolean }) {
  const router = useRouter();
  const [run, pending] = useToastAction(setMyCelebrations, idle, () => router.refresh());
  return (
    <label className="flex items-start gap-3 text-sm">
      <input
        type="checkbox"
        className="mt-0.5 size-4"
        checked={on}
        disabled={pending}
        onChange={(event) => {
          const data = new FormData();
          if (event.target.checked) data.set("celebrations", "on");
          run(data);
        }}
      />
      <span>
        <span className="font-medium">Show small celebrations</span>
        <span className="mt-0.5 block text-muted-foreground">
          Your work anniversary, new thanks and lines such as &ldquo;3 clean months in a row&rdquo;. With this off, notes sent to you still wait on this page. <Link href="/guides#say-thanks" className="font-medium text-primary underline-offset-4 hover:underline">How it works</Link>
        </span>
      </span>
    </label>
  );
}

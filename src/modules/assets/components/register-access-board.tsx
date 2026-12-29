"use client";

import { useState, useTransition } from "react";
import { AlertTriangle, Building2, CalendarClock, Info, X } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import "@/components/ui/nx-icon-badge.css";
import { cn } from "@/lib/utils";
import Link from "@/src/components/app/link";
import { formatDisplayDate } from "@/src/lib/format";
import { personInitials } from "@/src/lib/person-initials";
import { endAssetGroupMember } from "@/src/modules/assets/actions/manage-asset-setup";
import { addRegisterCover, endRegisterCover } from "@/src/modules/assets/actions/register-cover";
import { saveRegisterKinds } from "@/src/modules/assets/actions/save-register-kinds";
import { kindChanges, openKindChoice, RegisterKindsEditor, RegisterKindsList, RegisterSuggestions, type KindChoice } from "@/src/modules/assets/components/register-kinds";
import type { RegisterKindsView } from "@/src/modules/assets/data/get-register-kinds";
import { saveRegisterAccess } from "@/src/modules/assets/actions/save-register-access";
import type { RegisterAccessCard, RegisterAccessLine, RegisterAccessView, RegisterSubjectOption } from "@/src/modules/assets/data/get-register-access";
import { alreadyCovered, REGISTER_LEVEL_HELP, REGISTER_LEVEL_LABELS, registerIsEmpty, type RegisterLevel } from "@/src/modules/assets/lib/asset-registers";
import { RegisterIcon } from "@/src/modules/assets/lib/register-icon";

type Line = Omit<RegisterAccessLine, "grantId">;

const LEVELS = ["VIEW", "MANAGE"] as const;
const selectClass = "mt-2 flex h-10 w-full rounded-md border border-input bg-transparent px-3 text-sm";

function SubjectMark({ line }: { line: Line }) {
  const [first = "", ...rest] = line.name.split(" ");
  return (
    <span
      aria-hidden
      className={cn(
        "grid size-8 shrink-0 place-items-center rounded-full text-[0.6875rem] font-bold",
        line.kind === "department" ? "bg-muted text-muted-foreground" : "bg-tint text-primary",
      )}
    >
      {line.kind === "department" ? <Building2 className="size-3.5" /> : personInitials(first, rest.at(-1) ?? "")}
    </span>
  );
}

function coverText(line: RegisterAccessCard["cover"][number]) {
  return line.started ? `${line.name} covers until ${formatDisplayDate(line.until)}` : `${line.name} covers from ${formatDisplayDate(line.from)} to ${formatDisplayDate(line.until)}`;
}

/** Saved on its own, apart from the lists above it. */
function CoverSection({ register, people, today, onDone }: { register: RegisterAccessCard; people: RegisterSubjectOption[]; today: string; onDone: () => void }) {
  const [person, setPerson] = useState("");
  const [from, setFrom] = useState(today);
  const [until, setUntil] = useState("");
  const [pending, startTransition] = useTransition();
  const run = (send: () => Promise<{ ok: boolean; message: string }>) =>
    startTransition(async () => {
      const result = await send();
      if (!result.ok) {
        toast.error(result.message);
        return;
      }
      toast.success(result.message);
      onDone();
    });
  return (
    <section data-testid="register-cover-form">
      <h3 className="text-sm font-semibold text-heading">Cover while someone is away</h3>
      {register.cover.length ? (
        <ul className="mt-1 divide-y divide-border">
          {register.cover.map((line) => (
            <li key={line.grantId} className="flex items-center gap-3 py-2 text-sm">
              <span className="min-w-0 flex-1 break-words">{coverText(line)}</span>
              <Button type="button" size="sm" variant="outline" disabled={pending} aria-label={`End cover by ${line.name}`} onClick={() => run(() => endRegisterCover({ grantId: line.grantId }))}>
                End now
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
      <select aria-label="Who covers" className={selectClass} value={person} onChange={(event) => setPerson(event.target.value)}>
        <option value="">Choose who covers…</option>
        {people.map((option) => (
          <option key={option.id} value={option.id}>{`${option.name} · ${option.detail}`}</option>
        ))}
      </select>
      {person ? (
        <div className="mt-2 flex flex-wrap items-end gap-2">
          <label className="min-w-32 flex-1 text-xs text-muted-foreground">
            First day
            <Input type="date" min={today} value={from} onChange={(event) => setFrom(event.target.value)} className="mt-1" />
          </label>
          <label className="min-w-32 flex-1 text-xs text-muted-foreground">
            Last day
            <Input type="date" min={from || today} value={until} onChange={(event) => setUntil(event.target.value)} className="mt-1" />
          </label>
          <Button type="button" variant="outline" disabled={pending || !from || !until} onClick={() => run(() => addRegisterCover({ registerId: register.id, userId: person, from, until }))}>
            {pending ? "Adding…" : "Add cover"}
          </Button>
        </div>
      ) : null}
      <p className="mt-1.5 text-xs text-muted-foreground">They can manage this register until the last day. Then it ends by itself.</p>
    </section>
  );
}

/** Recorded in Asset setup before registers were given out here. The owner decides what each one gets. */
function ListedBefore({ register, onGive }: { register: RegisterAccessCard; onGive: (userId: string) => void }) {
  const [pending, startTransition] = useTransition();
  if (register.listed.length === 0) return null;
  const takeOff = (memberId: string) =>
    startTransition(async () => {
      const form = new FormData();
      form.set("memberId", memberId);
      form.set("reason", "Taken off on Who manages what");
      const result = await endAssetGroupMember({ status: "idle", message: "" }, form);
      if (result.status === "error") toast.error(result.message);
      else toast.success(result.message);
    });
  return (
    <section className="border-t border-border px-4 py-3 text-sm" data-testid="register-listed" aria-label={`Listed before for ${register.name}`}>
      <h3 className="font-medium text-heading">Listed before</h3>
      <ul className="mt-1 space-y-2">
        {register.listed.map((person) => (
          <li key={person.memberId} className="flex flex-wrap items-center gap-2">
            <span className="min-w-0 flex-1 basis-40">
              <span className="block break-words">{person.name}</span>
              <span className="block text-xs text-muted-foreground">
                {person.as} · {person.hasAccess ? "has access from the full list below" : "no access"}
              </span>
            </span>
            {person.canGive && !person.hasAccess ? (
              <Button type="button" size="sm" variant="outline" disabled={pending} aria-label={`Give access to ${person.name}`} onClick={() => onGive(person.userId)}>
                Give access
              </Button>
            ) : null}
            <Button type="button" size="sm" variant="ghost" disabled={pending} aria-label={`Take ${person.name} off the list`} onClick={() => takeOff(person.memberId)}>
              {person.hasAccess ? "End access" : "Take off"}
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function EmptyRegisterNote({ name }: { name: string }) {
  return (
    <p className="flex items-start gap-2 text-sm text-warning-ink" data-testid="register-empty">
      <AlertTriangle aria-hidden className="mt-0.5 size-4 shrink-0" />
      <span>
        <span className="font-medium">Nothing belongs to {name} yet,</span> so giving it to someone opens nothing. Choose what belongs here first.
      </span>
    </p>
  );
}

function RegisterCard({ register, kinds, onChange, onGive }: { register: RegisterAccessCard; kinds: RegisterKindsView; onChange: () => void; onGive: (userId: string) => void }) {
  const nobody = register.lines.length === 0;
  return (
    <article className="flex flex-col rounded-xl border bg-card" data-testid="register-access-card" aria-label={register.name}>
      <header className="flex items-center gap-3 border-b border-border px-4 py-3">
        <span className="nx-icon-badge size-9" data-tone="default" aria-hidden>
          <RegisterIcon code={register.code} className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="font-semibold text-heading break-words">{register.name}</h2>
          <p className="text-xs text-muted-foreground">
            {register.assets} {register.assets === 1 ? "asset" : "assets"} · {register.categories} {register.categories === 1 ? "category" : "categories"}
            {register.stockItems > 0 ? ` · ${register.stockItems} stock ${register.stockItems === 1 ? "item" : "items"}` : ""}
          </p>
        </div>
        <Button type="button" size="sm" variant={nobody ? "default" : "outline"} onClick={onChange} aria-label={`${nobody ? "Choose" : "Change"} what belongs to ${register.name} and who manages it`}>
          {nobody ? "Choose" : "Change"}
        </Button>
      </header>
      {registerIsEmpty(register) ? (
        <div className="px-4 pt-4 last:pb-4">
          <EmptyRegisterNote name={register.name} />
        </div>
      ) : (
        <RegisterKindsList registerId={register.id} kinds={kinds} />
      )}
      {nobody ? (
        <p className="flex items-start gap-2 px-4 py-4 text-sm text-warning-ink">
          <AlertTriangle aria-hidden className="mt-0.5 size-4 shrink-0" />
          <span>
            <span className="font-medium">Nobody chosen yet.</span> Only people who see every register can see it.
          </span>
        </p>
      ) : (
        <ul className="divide-y divide-border px-4">
          {register.lines.map((line) => (
            <li key={line.grantId} className="flex items-center gap-3 py-2.5 text-sm">
              <SubjectMark line={line} />
              <span className="min-w-0 flex-1">
                <span className="block font-medium break-words">{line.name}</span>
                <span className="block text-xs text-muted-foreground">{line.detail}</span>
              </span>
              <span
                className={cn(
                  "shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium",
                  line.level === "MANAGE" ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground",
                )}
              >
                {REGISTER_LEVEL_LABELS[line.level]}
              </span>
            </li>
          ))}
        </ul>
      )}
      <ListedBefore register={register} onGive={onGive} />
      {register.leaving ? (
        <p className="flex items-start gap-2 border-t border-border px-4 py-3 text-sm text-warning-ink" data-testid="register-leaving">
          <AlertTriangle aria-hidden className="mt-0.5 size-4 shrink-0" />
          <span>
            {register.leaving.names.length === 1
              ? `Only ${register.leaving.names[0]} manages this, and their last day is ${formatDisplayDate(register.leaving.lastDay)}.`
              : `Everyone who manages this is leaving. The last one goes on ${formatDisplayDate(register.leaving.lastDay)}.`}{" "}
            Choose someone else before then.
          </span>
        </p>
      ) : null}
      {register.cover.map((line) => (
        <p key={line.grantId} className="flex items-start gap-2 border-t border-border px-4 py-2.5 text-sm" data-testid="register-cover">
          <CalendarClock aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          <span className="min-w-0 break-words">{coverText(line)}</span>
        </p>
      ))}
      {register.otherCount > 0 ? (
        <p className="border-t border-border px-4 py-2 text-xs text-muted-foreground">
          {register.otherCount} more in the full list below, for a role or for part of this register.
        </p>
      ) : null}
    </article>
  );
}

function EditList({
  title,
  help,
  kind,
  lines,
  options,
  addLabel,
  roleCovers = {},
  setLines,
}: {
  title: string;
  help: string;
  kind: Line["kind"];
  lines: Line[];
  options: RegisterSubjectOption[];
  addLabel: string;
  roleCovers?: Record<string, RegisterLevel>;
  setLines: (next: Line[]) => void;
}) {
  const mine = lines.filter((line) => line.kind === kind);
  const free = options.filter((option) => !mine.some((line) => line.id === option.id));
  const setLevel = (id: string, level: RegisterLevel) =>
    setLines(lines.map((line) => (line.kind === kind && line.id === id ? { ...line, level } : line)));
  return (
    <section>
      <h3 className="text-sm font-semibold text-heading">{title}</h3>
      {mine.length === 0 ? (
        <p className="mt-1 text-sm text-muted-foreground">None yet</p>
      ) : (
        <ul className="mt-1 divide-y divide-border">
          {mine.map((line) => (
            <li key={line.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5" data-testid="register-access-line">
              <SubjectMark line={line} />
              <span className="min-w-0 flex-1 basis-32">
                <span className="block font-medium break-words">{line.name}</span>
                <span className="block text-xs text-muted-foreground">{line.detail}</span>
              </span>
              <span role="group" aria-label={`Access for ${line.name}`} className="inline-flex rounded-md border border-border p-0.5">
                {LEVELS.map((level) => (
                  <button
                    key={level}
                    type="button"
                    aria-pressed={line.level === level}
                    onClick={() => setLevel(line.id, level)}
                    className={cn(
                      "min-h-9 rounded px-2.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-ring",
                      line.level === level ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted",
                    )}
                  >
                    {REGISTER_LEVEL_LABELS[level]}
                  </button>
                ))}
              </span>
              <Button
                type="button"
                size="icon"
                variant="ghost"
                aria-label={`Remove ${line.name}`}
                onClick={() => setLines(lines.filter((other) => !(other.kind === kind && other.id === line.id)))}
              >
                <X />
              </Button>
              {alreadyCovered(roleCovers[line.id], line.level) ? (
                <p className="flex basis-full items-start gap-1.5 text-xs text-warning-ink" data-testid="register-already-covered">
                  <Info aria-hidden className="mt-px size-3.5 shrink-0" />
                  Their role already gives them all of this on every register, so you don&apos;t need to add them.
                </p>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      <select
        aria-label={addLabel}
        className={selectClass}
        value=""
        onChange={(event) => {
          const option = free.find((entry) => entry.id === event.target.value);
          if (option) setLines([...lines, { ...option, kind, level: "VIEW" }]);
        }}
      >
        <option value="">{addLabel}…</option>
        {free.map((option) => (
          <option key={option.id} value={option.id}>
            {kind === "user" ? `${option.name} · ${option.detail}` : option.name}
          </option>
        ))}
      </select>
      <p className="mt-1.5 text-xs text-muted-foreground">{help}</p>
    </section>
  );
}

function AccessPanel({ register, view, kinds, giveTo, onClose }: { register: RegisterAccessCard; view: RegisterAccessView; kinds: RegisterKindsView; giveTo: string | null; onClose: () => void }) {
  const [lines, setLines] = useState<Line[]>(() => {
    // Opened with "Give access": the person is in the list, and nothing is given until Save.
    const person = view.people.find((option) => option.id === giveTo);
    return person && !register.lines.some((line) => line.kind === "user" && line.id === person.id) ? [...register.lines, { ...person, kind: "user", level: "VIEW" }] : register.lines;
  });
  const [chosen, setChosen] = useState<KindChoice>(() => openKindChoice(register.id, kinds));
  const [pending, startTransition] = useTransition();
  const save = () =>
    startTransition(async () => {
      const what = kindChanges(register.id, chosen, kinds);
      if (what) {
        const saved = await saveRegisterKinds(JSON.stringify(what));
        if (!saved.ok) {
          toast.error(saved.message);
          return;
        }
        toast.success(saved.message);
        const same = lines.length === register.lines.length && lines.every((line) => register.lines.some((old) => old.kind === line.kind && old.id === line.id && old.level === line.level));
        if (same) {
          onClose();
          return;
        }
      }
      const result = await saveRegisterAccess({
        registerId: register.id,
        openedWith: register.lines.map((line) => line.grantId),
        entries: JSON.stringify(lines.map(({ kind, id, level }) => ({ kind, id, level }))),
      });
      if (!result.ok) {
        toast.error(result.message);
        return;
      }
      toast.success(result.message);
      onClose();
    });
  return (
    <SheetContent className="gap-0 data-[side=right]:w-full data-[side=right]:sm:max-w-md" data-testid="register-access-panel">
      <SheetHeader className="border-b border-border pr-14">
        <SheetTitle>{register.name}</SheetTitle>
        <SheetDescription>What belongs to it, and who manages it</SheetDescription>
      </SheetHeader>
      <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-4 py-4">
        {chosen.equipment.length + chosen.supplies.length === 0 ? <EmptyRegisterNote name={register.name} /> : null}
        <RegisterKindsEditor registerId={register.id} registers={view.registers} kinds={kinds} chosen={chosen} setChosen={setChosen} />
        <h3 className="border-t border-border pt-5 font-semibold text-heading">Who manages it</h3>
        <EditList
          title="Departments"
          kind="department"
          lines={lines}
          setLines={setLines}
          options={view.departments}
          addLabel="Add a department"
          help="Anyone who joins the department gets this access. Anyone who leaves it loses it. Departments inside it are included."
        />
        <EditList
          title="Named people"
          kind="user"
          lines={lines}
          setLines={setLines}
          options={view.people}
          roleCovers={view.roleCovers}
          addLabel="Add a person"
          help="For someone outside those departments."
        />
        <CoverSection register={register} people={view.people} today={view.today} onDone={onClose} />
        <dl className="space-y-2 rounded-lg bg-muted/50 p-3 text-xs">
          {LEVELS.map((level) => (
            <div key={level}>
              <dt className="font-semibold text-foreground">{REGISTER_LEVEL_LABELS[level]}</dt>
              <dd className="text-muted-foreground">{REGISTER_LEVEL_HELP[level]}</dd>
            </div>
          ))}
        </dl>
      </div>
      <SheetFooter className="flex-row justify-end border-t border-border">
        <Button type="button" variant="outline" onClick={onClose} disabled={pending}>
          Cancel
        </Button>
        <Button type="button" onClick={save} disabled={pending}>
          {pending ? "Saving…" : "Save"}
        </Button>
      </SheetFooter>
    </SheetContent>
  );
}

/** One card per register with what belongs to it and who looks after it, and one panel to change both. */
export function RegisterAccessBoard({ view, kinds }: { view: RegisterAccessView; kinds: RegisterKindsView }) {
  const [opened, setOpened] = useState<{ id: string; giveTo: string | null } | null>(null);
  const open = view.registers.find((register) => register.id === opened?.id) ?? null;
  const close = () => setOpened(null);
  const count = view.fullAccess.length;
  return (
    <div className="space-y-4" data-testid="register-access">
      {kinds.suggestions.length > 0 ? <RegisterSuggestions suggestions={kinds.suggestions} /> : null}
      {count > 0 ? (
        <details className="rounded-xl border border-info/40 bg-info-bg text-sm" data-testid="register-full-access">
          <summary className="flex cursor-pointer items-start gap-2 px-4 py-3">
            <Info aria-hidden className="mt-0.5 size-4 shrink-0" />
            <span className="min-w-0 flex-1">
              <span className="font-medium">
                {count} {count === 1 ? "person already sees" : "people already see"} every register
              </span>
              , whatever you choose here.{" "}
              <span className="underline underline-offset-2">See who</span>
            </span>
          </summary>
          <ul className="grid gap-x-6 gap-y-1 border-t border-info/40 px-4 py-3 sm:grid-cols-2">
            {view.fullAccess.map((person) => (
              <li key={person.id} className="flex justify-between gap-3">
                <span className="min-w-0 break-words">{person.name}</span>
                <span className="shrink-0 text-muted-foreground">{person.may}</span>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      {view.loose > 0 ? (
        <p className="flex items-start gap-2 rounded-xl border border-warning/40 px-4 py-3 text-sm">
          <AlertTriangle aria-hidden className="mt-0.5 size-4 shrink-0 text-warning-ink" />
          <span>
            {view.loose} {view.loose === 1 ? "asset is" : "assets are"} in no register, because {view.loose === 1 ? "its" : "their"} kind has none. Press Change on a register and add the kind to it.
          </span>
        </p>
      ) : null}
      {view.registers.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">
          No registers yet.{" "}
          <Link href="/assets/setup" className="font-medium text-foreground underline underline-offset-2">
            Add the suggested ones in Setup
          </Link>
        </p>
      ) : (
        <div className="grid items-start gap-4 lg:grid-cols-2">
          {view.registers.map((register) => (
            <RegisterCard key={register.id} register={register} kinds={kinds} onChange={() => setOpened({ id: register.id, giveTo: null })} onGive={(userId) => setOpened({ id: register.id, giveTo: userId })} />
          ))}
        </div>
      )}
      <Sheet open={open !== null} onOpenChange={(next) => (next ? undefined : close())}>
        {open ? <AccessPanel key={open.id} register={open} view={view} kinds={kinds} giveTo={opened?.giveTo ?? null} onClose={close} /> : null}
      </Sheet>
    </div>
  );
}

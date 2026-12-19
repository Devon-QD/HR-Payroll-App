"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CalendarDays, Check, ChevronLeft, ChevronRight, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useConfirm } from "@/src/components/app/overlays/confirm-dialog";
import { Drawer } from "@/src/components/app/overlays/drawer";
import {
  addOrganizationHolidays,
  deactivateOrganizationHoliday,
} from "@/src/modules/hr/actions/manage-organization-holiday";
import type { OrganizationHolidayRecord } from "@/src/modules/hr/data/get-organization-holidays";
import {
  holidaysInYear,
  parseHolidayLine,
  type ParsedLine,
  presetMatch,
  ttPublicHolidays,
} from "@/src/modules/hr/lib/tt-public-holidays";

const dayFmt = new Intl.DateTimeFormat("en-TT", {
  weekday: "short",
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});
const fmt = (iso: string) => (iso ? dayFmt.format(new Date(`${iso}T00:00:00.000Z`)) : "");
const isWeekend = (iso: string) => {
  const d = new Date(`${iso}T00:00:00.000Z`).getUTCDay();
  return d === 0 || d === 6;
};

export function WhosOutHolidays({
  records,
  initialYear,
}: {
  records: OrganizationHolidayRecord[];
  initialYear: number;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [year, setYear] = useState(initialYear);
  const [pending, startTransition] = useTransition();
  const [confirm, confirmDialog] = useConfirm();

  const existing = useMemo(() => holidaysInYear(records, year), [records, year]);
  const preset = useMemo(() => ttPublicHolidays(year), [year]);

  // Per-year edits to the preset: dates typed in, and rows switched off.
  const [dates, setDates] = useState<Record<string, string>>({});
  const [off, setOff] = useState<Record<string, boolean>>({});
  const [paste, setPaste] = useState("");

  const rows = preset.map((p) => {
    const k = `${year}:${p.key}`;
    const date = dates[k] ?? p.date;
    const match = presetMatch({ ...p, date }, existing);
    return { ...p, k, date, match, chosen: !match && date !== "" && !off[k] };
  });
  const chosen = rows.filter((r) => r.chosen);

  const parsed = paste.split("\n").map(parseHolidayLine).filter((l): l is ParsedLine => l !== null);
  const pasteErrors = parsed.filter((l): l is { error: string } => "error" in l);
  const pasteItems = parsed.filter((l): l is { date: string; name: string } => !("error" in l));

  function submit(items: { date: string; name: string }[], after?: () => void) {
    const form = new FormData();
    form.set("items", JSON.stringify(items));
    startTransition(async () => {
      const result = await addOrganizationHolidays(form);
      if (result.ok) {
        toast.success(result.message);
        after?.();
        router.refresh();
      } else {
        toast.error(result.message);
      }
    });
  }

  async function remove(id: string, name: string, everyYear: boolean) {
    const ok = await confirm({
      title: everyYear ? `Remove the holiday “${name}” from every year?` : `Remove the holiday “${name}”?`,
      description: "Leave will count the day as a working day again. You can add the holiday back later.",
      confirmLabel: "Remove holiday",
      tone: "destructive",
    });
    if (!ok) return;
    const form = new FormData();
    form.set("id", id);
    startTransition(async () => {
      const result = await deactivateOrganizationHoliday({ status: "idle", message: "" }, form);
      if (result.status === "success") {
        toast.success(`${name} removed.`);
        router.refresh();
      } else {
        toast.error(result.message);
      }
    });
  }

  return (
    <Drawer
      open={open}
      onOpenChange={setOpen}
      width="lg"
      trigger={
        <button
          type="button"
          data-testid="whos-out-holidays-open"
          className="wo-band-chip inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-semibold"
        >
          <CalendarDays className="size-3.5" aria-hidden />
          Holidays
        </button>
      }
      title="Public holidays"
      description="Holidays are not working days: leave doesn’t count them, and the calendar shades them."
      leading={
        <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-tint text-primary">
          <CalendarDays className="size-5" aria-hidden />
        </span>
      }
    >
      <div className="grid gap-6" data-testid="whos-out-holidays">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-1">
            <Button variant="ghost" size="icon-sm" aria-label="Previous year" onClick={() => setYear((y) => y - 1)}>
              <ChevronLeft />
            </Button>
            <span className="min-w-14 text-center text-lg font-semibold tabular-nums text-heading" aria-live="polite">
              {year}
            </span>
            <Button variant="ghost" size="icon-sm" aria-label="Next year" onClick={() => setYear((y) => y + 1)}>
              <ChevronRight />
            </Button>
          </div>
          <span className="text-xs text-muted-foreground">
            {existing.length} holiday{existing.length === 1 ? "" : "s"} on the calendar
          </span>
        </div>

        {/* One click: the year's Trinidad and Tobago public holidays. */}
        <section className="grid gap-3" aria-labelledby="wo-preset-heading">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <h3 id="wo-preset-heading" className="text-sm font-semibold text-heading">
                Trinidad and Tobago public holidays
              </h3>
              <p className="text-xs text-muted-foreground">
                Dates are worked out for {year}, with Sunday holidays moved to Monday. Fill in Eid and Divali once
                they’re announced.
              </p>
            </div>
            <Button
              size="sm"
              disabled={pending || chosen.length === 0}
              data-testid="whos-out-holidays-add-preset"
              onClick={() => submit(chosen.map((r) => ({ date: r.date, name: r.name })))}
            >
              {chosen.length === 0 ? "All added" : `Add ${chosen.length} holiday${chosen.length === 1 ? "" : "s"}`}
            </Button>
          </div>
          <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
            {rows.map((row) => (
              <li key={row.k} className="grid grid-cols-[1.5rem_minmax(0,1fr)_auto] items-center gap-x-3 px-3 py-2">
                {row.match ? (
                  <span className="inline-flex size-5 items-center justify-center rounded-full bg-success-bg text-success">
                    <Check className="size-3.5" aria-label="Already on the calendar" />
                  </span>
                ) : (
                  <input
                    type="checkbox"
                    className="size-4 accent-[var(--primary)]"
                    aria-label={`Add ${row.name}`}
                    checked={row.chosen}
                    disabled={row.date === ""}
                    onChange={(ev) => setOff((o) => ({ ...o, [row.k]: !ev.target.checked }))}
                  />
                )}
                <span className="min-w-0">
                  <span className={cn("block truncate text-sm font-medium", row.match && "text-muted-foreground")}>
                    {row.name}
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    {row.match
                      ? row.match.name === row.name || row.match.date === row.date
                        ? `On the calendar · ${fmt(row.match.date)}`
                        : `On the calendar as ${row.match.name} · ${fmt(row.match.date)}`
                      : (row.note ?? fmt(row.date))}
                  </span>
                </span>
                {row.match ? (
                  <span className="text-xs tabular-nums text-muted-foreground">{fmt(row.match.date)}</span>
                ) : (
                  <input
                    type="date"
                    aria-label={`${row.name} date`}
                    value={row.date}
                    min={`${year}-01-01`}
                    max={`${year}-12-31`}
                    onChange={(ev) => setDates((d) => ({ ...d, [row.k]: ev.target.value }))}
                    className="h-8 rounded-md border border-border bg-background px-2 text-xs tabular-nums"
                  />
                )}
              </li>
            ))}
          </ul>
        </section>

        {/* Anything else, many at once. */}
        <section className="grid gap-2" aria-labelledby="wo-paste-heading">
          <h3 id="wo-paste-heading" className="text-sm font-semibold text-heading">
            Other days off
          </h3>
          <label htmlFor="wo-holiday-paste" className="text-xs text-muted-foreground">
            One per line, date then name. Paste a whole list from a circular or spreadsheet.
          </label>
          <textarea
            id="wo-holiday-paste"
            rows={4}
            value={paste}
            onChange={(ev) => setPaste(ev.target.value)}
            placeholder={`${year}-02-08 Carnival Monday (office closed)\n24/12/${year} Christmas Eve`}
            className="rounded-lg border border-border bg-background px-3 py-2 font-mono text-xs"
          />
          {pasteErrors.length > 0 ? (
            <ul className="grid gap-0.5 text-xs text-destructive">
              {pasteErrors.slice(0, 4).map((e) => (
                <li key={e.error}>{e.error}</li>
              ))}
            </ul>
          ) : pasteItems.length > 0 ? (
            <p className="text-xs text-muted-foreground">
              {pasteItems.map((i) => `${i.name} (${fmt(i.date)}${isWeekend(i.date) ? ", a weekend" : ""})`).join(" · ")}
            </p>
          ) : null}
          <div className="flex justify-end">
            <Button
              size="sm"
              variant="outline"
              disabled={pending || pasteItems.length === 0 || pasteErrors.length > 0}
              onClick={() => submit(pasteItems, () => setPaste(""))}
            >
              {pasteItems.length > 1 ? `Add ${pasteItems.length} days` : "Add day"}
            </Button>
          </div>
        </section>

        {/* What is on the calendar for the year. */}
        <section className="grid gap-2" aria-labelledby="wo-list-heading">
          <h3 id="wo-list-heading" className="text-sm font-semibold text-heading">
            On the calendar in {year}
          </h3>
          {existing.length === 0 ? (
            <p className="rounded-xl border border-dashed border-border px-3 py-4 text-sm text-muted-foreground">
              No holidays yet for {year}.
            </p>
          ) : (
            <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
              {existing.map((h) => (
                <li key={`${h.id}-${h.date}`} className="flex items-center gap-3 px-3 py-2">
                  <span className="w-24 shrink-0 text-xs font-semibold tabular-nums text-warning-ink">{fmt(h.date)}</span>
                  <span className="min-w-0 flex-1 truncate text-sm">
                    {h.name}
                    {h.isRecurring ? (
                      <span className="ml-2 rounded-full bg-muted px-1.5 text-xs font-semibold text-muted-foreground">
                        every year
                      </span>
                    ) : null}
                  </span>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    disabled={pending}
                    aria-label={h.isRecurring ? `Remove ${h.name} from every year` : `Remove ${h.name}`}
                    title={h.isRecurring ? "Removes it from every year" : "Remove"}
                    onClick={() => void remove(h.id, h.name, h.isRecurring)}
                  >
                    <Trash2 />
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
      {confirmDialog}
    </Drawer>
  );
}

/**
 * Shown under the band when the year on screen has no holidays yet (owner
 * report, 10 Dec 2026: "my public holidays are not being highlighted"): one
 * click adds that year's Trinidad and Tobago public holidays.
 */
export function WhosOutHolidaysPrompt({
  records,
  year,
}: {
  records: OrganizationHolidayRecord[];
  year: number;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [dismissed, setDismissed] = useState(false);
  const missing = holidaysInYear(records, year).length === 0;
  const items = ttPublicHolidays(year)
    .filter((h) => !h.needsDate)
    .map((h) => ({ date: h.date, name: h.name }));

  if (!missing || dismissed) return null;

  function addAll() {
    const form = new FormData();
    form.set("items", JSON.stringify(items));
    startTransition(async () => {
      const result = await addOrganizationHolidays(form);
      if (result.ok) {
        toast.success(`${result.message} Add Eid-ul-Fitr and Divali from Holidays once announced.`);
        router.refresh();
      } else {
        toast.error(result.message);
      }
    });
  }

  return (
    <section
      aria-label={`No public holidays for ${year}`}
      data-testid="whos-out-holidays-prompt"
      className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-xl border border-warning/50 bg-warning-bg px-4 py-3"
    >
      <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-warning text-warning-foreground">
        <CalendarDays className="size-4.5" aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-warning-ink">No public holidays for {year} yet</p>
        <p className="text-xs text-warning-ink/85">
          Holidays are shaded on the calendar and aren’t counted as leave days. Add the {items.length} Trinidad and
          Tobago public holidays for {year} in one click.
        </p>
      </div>
      <div className="flex items-center gap-2">
        <Button size="sm" variant="ghost" onClick={() => setDismissed(true)} disabled={pending}>
          Not now
        </Button>
        <Button
          size="sm"
          onClick={addAll}
          disabled={pending}
          data-testid="whos-out-holidays-prompt-add"
          className="border-warning bg-warning text-warning-foreground hover:border-warning hover:bg-warning/90"
        >
          {pending ? "Adding…" : `Add ${year} holidays`}
        </Button>
      </div>
    </section>
  );
}

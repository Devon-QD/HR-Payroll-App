"use client";

import { useRecordDeletionAllowed } from "@/src/core/providers/application-chrome-provider";
import { Pencil, Plus, Trash2, X } from "lucide-react";
import { useMemo, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ConfirmDialog } from "@/src/components/app/overlays/confirm-dialog";
import { SettingsSectionChrome } from "@/src/components/settings/settings-section-chrome";
import { formatDisplayDate, formatMoney } from "@/src/lib/format";
import { todayIsoDate } from "@/src/lib/today";
import { useChange } from "@/src/modules/governance/components/use-change";
import { deleteOvertimeVersion, saveOvertimeVersion } from "@/src/modules/payroll/actions/manage-overtime-rules";
import { calculateOvertime, weekStart } from "@/src/modules/payroll/lib/overtime-engine";
import {
  OVERTIME_WHEN,
  OVERTIME_WHEN_LABEL,
  WEEKDAY_NAMES,
  HOURS_UNITS,
  HOURS_UNIT_LABEL,
  type HoursUnit,
  bandsText,
  overtimeVersionOn,
  ruleWhenText,
  type OvertimeVersion,
  type OvertimeWhen,
} from "@/src/modules/payroll/lib/overtime-rules";

const SELECT = "flex h-9 w-full rounded-lg border border-input bg-card px-3 text-sm";
const LABEL = "text-sm font-medium";

/** What the editor holds: numbers as typed text. */
type DraftBand = { hours: string; kind: "MULTIPLIER" | "AMOUNT"; value: string };
type DraftRule = { id: string; when: OvertimeWhen; afterHours: string; label: string; bands: DraftBand[] };
type Draft = { from: string; source: string; restDays: number[]; holidayPay: boolean; dailyCountsTowardWeek: boolean; weekStartsOn: number; unitsPerHour: HoursUnit; rules: DraftRule[] };

const DEFAULT_AFTER: Partial<Record<OvertimeWhen, string>> = { DAY_OVER: "8", WEEK_OVER: "40" };

function toDraft(version: OvertimeVersion, from: string): Draft {
  return {
    from,
    source: version.source ?? "",
    restDays: [...version.restDays],
    holidayPay: version.holidayPay,
    dailyCountsTowardWeek: version.dailyCountsTowardWeek,
    weekStartsOn: version.weekStartsOn,
    unitsPerHour: version.unitsPerHour,
    rules: version.rules.map((rule) => ({
      id: rule.id,
      when: rule.when,
      afterHours: rule.afterHours == null ? "" : String(rule.afterHours),
      label: rule.label ?? "",
      bands: rule.bands.map((band) => ({ hours: band.hours == null ? "" : String(band.hours), kind: band.pay.kind, value: String(band.pay.value) })),
    })),
  };
}

function fromDraft(draft: Draft) {
  return {
    from: draft.from,
    source: draft.source,
    restDays: draft.restDays,
    holidayPay: draft.holidayPay,
    dailyCountsTowardWeek: draft.dailyCountsTowardWeek,
    weekStartsOn: draft.weekStartsOn,
    unitsPerHour: draft.unitsPerHour,
    rules: draft.rules.map((rule) => ({
      id: rule.id,
      when: rule.when,
      afterHours: rule.afterHours === "" ? null : rule.afterHours,
      label: rule.label,
      bands: rule.bands.map((band) => ({ hours: band.hours === "" ? null : band.hours, pay: { kind: band.kind, value: band.value } })),
    })),
  };
}

const LINE_NAME: Record<OvertimeWhen, string> = {
  DAY_OVER: "Daily overtime",
  WEEK_OVER: "Weekly overtime",
  REST_DAY: "Rest day",
  PUBLIC_HOLIDAY: "Public holiday",
};

const money = (value: number) => formatMoney(value, { currency: "TTD" });

/** Settings → Statutory rates → Overtime. */
export function OvertimeSettings({ versions, saved, canManage }: { versions: OvertimeVersion[]; saved: boolean; canManage: boolean }) {
  const change = useChange();
  const [editing, setEditing] = useState<{ originalFrom: string | null; draft: Draft } | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  // Settings → Security switches: no Delete while deleting is off.
  const deletionAllowed = useRecordDeletionAllowed();
  const today = todayIsoDate();
  const inForce = overtimeVersionOn(versions, today)?.from ?? null;
  const newest = [...versions].reverse();

  return (
    <SettingsSectionChrome
      title="Overtime"
      description="When overtime starts and what it pays, kept by the date it applies. Each rule pays in bands: a multiple of the person's hourly rate, or a set amount an hour. Pay runs use the rules in force on each day worked."
      actions={
        canManage && !editing ? (
          <Button
            type="button"
            onClick={() => {
              const base = overtimeVersionOn(versions, today) ?? versions.at(-1);
              setEditing({ originalFrom: null, draft: base ? toDraft(base, "") : { from: "", source: "", restDays: [0], holidayPay: true, dailyCountsTowardWeek: false, weekStartsOn: 1, unitsPerHour: 4, rules: [] } });
            }}
          >
            <Plus />
            New rules from a date
          </Button>
        ) : undefined
      }
    >
      {!saved ? (
        <p className="mb-3 text-sm text-muted-foreground">
          These are the Trinidad and Tobago Minimum Wages Order rules the app starts with. Saving any change keeps your own list from then on.
        </p>
      ) : null}

      {editing ? (
        <OvertimeEditor
          key={editing.originalFrom ?? "new"}
          initial={editing.draft}
          isNew={editing.originalFrom === null}
          pending={change.pending}
          error={change.error}
          onCancel={() => {
            change.clear();
            setEditing(null);
          }}
          onSave={(draft) =>
            change.run(() => saveOvertimeVersion({ originalFrom: editing.originalFrom, version: fromDraft(draft) }), () => setEditing(null))
          }
        />
      ) : null}

      <ul className="space-y-3" data-testid="overtime-versions">
        {newest.map((version) => (
          <li key={version.from} className="rounded-lg border p-4" data-testid="overtime-version">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="font-medium">From {formatDisplayDate(version.from)}</span>
              {version.from === inForce ? <Badge variant="success">In force</Badge> : version.from > today ? <Badge variant="info">Upcoming</Badge> : null}
              {version.source ? <span className="text-sm text-muted-foreground">{version.source}</span> : null}
              {canManage && !editing ? (
                <span className="ml-auto flex gap-1">
                  <Button type="button" variant="ghost" size="sm" onClick={() => setEditing({ originalFrom: version.from, draft: toDraft(version, version.from) })}>
                    <Pencil />
                    Edit
                  </Button>
                  {deletionAllowed ? (
                    <Button type="button" variant="ghost" size="sm" aria-label={`Delete the rules from ${formatDisplayDate(version.from)}`} onClick={() => setDeleting(version.from)}>
                      <Trash2 />
                    </Button>
                  ) : null}
                </span>
              ) : null}
            </div>
            <p className="mt-2 text-sm" data-testid="overtime-holiday-pay">
              {version.holidayPay
                ? "Public holidays on a working day that daily-paid and hourly-paid staff don't work are paid as a normal day."
                : "Public holidays that daily-paid and hourly-paid staff don't work are not paid."}
            </p>
            <p className="mt-1 text-sm" data-testid="overtime-daily-counts-week">
              {version.dailyCountsTowardWeek
                ? "Daily overtime hours also count towards the weekly limit."
                : "Daily overtime hours don't count towards the weekly limit."}
            </p>
            <p className="mt-1 text-sm" data-testid="overtime-week-and-unit">
              The week runs {WEEKDAY_NAMES[version.weekStartsOn]} to {WEEKDAY_NAMES[(version.weekStartsOn + 6) % 7]}. Hours are counted in{" "}
              {HOURS_UNIT_LABEL[version.unitsPerHour].split(" (")[0]!.toLowerCase()}.
            </p>
            {version.rules.length === 0 ? (
              <p className="mt-2 text-sm text-muted-foreground">No overtime: every hour is paid at the normal rate.</p>
            ) : (
              <ul className="mt-2 space-y-1 text-sm">
                {version.rules.map((rule) => (
                  <li key={rule.id}>
                    <span className="font-medium">{ruleWhenText(rule, version.restDays)}:</span> {bandsText(rule.bands, money)}.
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
        {versions.length === 0 ? (
          <li className="rounded-lg border p-4 text-sm text-muted-foreground">No overtime rules. Every hour is paid at the normal rate.</li>
        ) : null}
      </ul>

      {!editing && change.error ? <p role="alert" className="mt-2 text-sm text-destructive">{change.error}</p> : null}

      <TryOvertime versions={versions} />

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => (open ? null : setDeleting(null))}
        title="Delete these overtime rules?"
        description={
          deleting
            ? `The rules from ${formatDisplayDate(deleting)} are removed. Days from then on use the rules before them, or no overtime if there are none. Posted pay is not changed.`
            : undefined
        }
        confirmLabel="Delete"
        tone="destructive"
        pending={change.pending}
        onConfirm={() => {
          const from = deleting;
          if (!from) return;
          change.run(() => deleteOvertimeVersion({ from }), () => setDeleting(null));
        }}
      />
    </SettingsSectionChrome>
  );
}

function OvertimeEditor({
  initial,
  isNew,
  pending,
  error,
  onCancel,
  onSave,
}: {
  initial: Draft;
  isNew: boolean;
  pending: boolean;
  error: string | null;
  onCancel: () => void;
  onSave: (draft: Draft) => void;
}) {
  const [draft, setDraft] = useState<Draft>(initial);
  const used = new Set(draft.rules.map((rule) => rule.when));
  const unused = OVERTIME_WHEN.filter((when) => !used.has(when));
  const setRule = (index: number, patch: Partial<DraftRule>) =>
    setDraft((current) => ({ ...current, rules: current.rules.map((rule, at) => (at === index ? { ...rule, ...patch } : rule)) }));
  const setBand = (ruleIndex: number, bandIndex: number, patch: Partial<DraftBand>) =>
    setRule(ruleIndex, { bands: draft.rules[ruleIndex]!.bands.map((band, at) => (at === bandIndex ? { ...band, ...patch } : band)) });

  return (
    <form
      className="mb-4 space-y-4 rounded-lg border border-primary/40 bg-card p-4"
      data-testid="overtime-editor"
      onSubmit={(event) => {
        event.preventDefault();
        onSave(draft);
      }}
    >
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-semibold">{isNew ? "New overtime rules" : "Change overtime rules"}</h3>
        <Button type="button" variant="ghost" size="sm" onClick={onCancel} aria-label="Close without saving">
          <X />
        </Button>
      </div>
      <div className="grid gap-3 sm:grid-cols-[12rem_1fr]">
        <div className="grid gap-1.5">
          <label className={LABEL} htmlFor="ot-from">From</label>
          <Input id="ot-from" type="date" required value={draft.from} onChange={(event) => setDraft({ ...draft, from: event.target.value })} />
        </div>
        <div className="grid gap-1.5">
          <label className={LABEL} htmlFor="ot-source">Source (optional)</label>
          <Input id="ot-source" value={draft.source} placeholder="e.g. Minimum Wages Order, or your agreement" onChange={(event) => setDraft({ ...draft, source: event.target.value })} />
        </div>
      </div>
      <fieldset>
        <legend className={LABEL}>Rest days</legend>
        <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1">
          {WEEKDAY_NAMES.map((name, day) => (
            <label key={name} className="flex items-center gap-1.5 text-sm">
              <input
                type="checkbox"
                className="size-4"
                checked={draft.restDays.includes(day)}
                onChange={(event) =>
                  setDraft({ ...draft, restDays: event.target.checked ? [...draft.restDays, day].sort() : draft.restDays.filter((value) => value !== day) })
                }
              />
              {name}
            </label>
          ))}
        </div>
      </fieldset>
      <label className="flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          className="mt-0.5 size-4"
          checked={draft.holidayPay}
          data-testid="overtime-holiday-pay-switch"
          onChange={(event) => setDraft({ ...draft, holidayPay: event.target.checked })}
        />
        <span>
          Pay daily-paid and hourly-paid staff a normal day for a public holiday they don&apos;t work, when it falls Monday to Friday and is not a rest day.
          A holiday they do work is paid by the public holiday rule below.
        </span>
      </label>
      <label className="flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          className="mt-0.5 size-4"
          checked={draft.dailyCountsTowardWeek}
          data-testid="overtime-daily-counts-week-switch"
          onChange={(event) => setDraft({ ...draft, dailyCountsTowardWeek: event.target.checked })}
        />
        <span>
          Count hours paid as daily overtime towards the weekly limit too. A week of long days then also earns weekly overtime on its normal hours.
          No hour is paid as overtime twice.
        </span>
      </label>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <label htmlFor="ot-week-start">The week for weekly overtime starts on</label>
        <select
          id="ot-week-start"
          data-testid="overtime-week-start"
          className="h-9 rounded-md border border-input bg-background px-2"
          value={draft.weekStartsOn}
          onChange={(event) => setDraft({ ...draft, weekStartsOn: Number(event.target.value) })}
        >
          {WEEKDAY_NAMES.map((name, day) => (
            <option key={name} value={day}>{name}</option>
          ))}
        </select>
      </div>
      <fieldset className="space-y-1 text-sm">
        <legend className="mb-1">Hours are counted in</legend>
        {HOURS_UNITS.map((unit) => (
          <label key={unit} className="flex items-center gap-2">
            <input type="radio" name="unitsPerHour" checked={draft.unitsPerHour === unit} onChange={() => setDraft({ ...draft, unitsPerHour: unit })} />
            {HOURS_UNIT_LABEL[unit]}
          </label>
        ))}
        <p className="text-xs text-muted-foreground">Hours typed or uploaded must fit this step, and overtime limits are kept to it.</p>
      </fieldset>

      {draft.rules.map((rule, ruleIndex) => (
        <fieldset key={rule.id} className="space-y-3 rounded-lg border p-3" data-testid="overtime-rule-editor">
          <div className="grid gap-3 sm:grid-cols-[1fr_9rem_1fr_auto] sm:items-end">
            <div className="grid gap-1.5">
              <label className={LABEL} htmlFor={`ot-when-${ruleIndex}`}>When</label>
              <select
                id={`ot-when-${ruleIndex}`}
                className={SELECT}
                value={rule.when}
                onChange={(event) => {
                  const when = event.target.value as OvertimeWhen;
                  setRule(ruleIndex, { when, afterHours: DEFAULT_AFTER[when] ?? "" });
                }}
              >
                {OVERTIME_WHEN.filter((when) => when === rule.when || !used.has(when)).map((when) => (
                  <option key={when} value={when}>{OVERTIME_WHEN_LABEL[when]}</option>
                ))}
              </select>
            </div>
            {rule.when === "DAY_OVER" || rule.when === "WEEK_OVER" ? (
              <div className="grid gap-1.5">
                <label className={LABEL} htmlFor={`ot-after-${ruleIndex}`}>After (hours)</label>
                <Input id={`ot-after-${ruleIndex}`} inputMode="decimal" required value={rule.afterHours} onChange={(event) => setRule(ruleIndex, { afterHours: event.target.value })} />
              </div>
            ) : (
              <div />
            )}
            <div className="grid gap-1.5">
              <label className={LABEL} htmlFor={`ot-label-${ruleIndex}`}>Name on payslips (optional)</label>
              <Input id={`ot-label-${ruleIndex}`} value={rule.label} onChange={(event) => setRule(ruleIndex, { label: event.target.value })} />
            </div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-label="Delete this rule"
              onClick={() => setDraft({ ...draft, rules: draft.rules.filter((_, at) => at !== ruleIndex) })}
            >
              <Trash2 />
            </Button>
          </div>
          <div className="space-y-2">
            <p className="text-sm font-medium">Pays</p>
            {rule.bands.map((band, bandIndex) => {
              const last = bandIndex === rule.bands.length - 1;
              return (
                <div key={bandIndex} className="grid gap-2 sm:grid-cols-[5rem_7rem_4.5rem_14rem_7rem_auto] sm:items-center" data-testid="overtime-band-editor">
                  <span className="text-sm text-muted-foreground">{bandIndex === 0 ? "The first" : "The next"}</span>
                  <Input
                    aria-label={`Band ${bandIndex + 1} hours`}
                    inputMode="decimal"
                    placeholder={last ? "every hour" : "hours"}
                    required={!last}
                    value={band.hours}
                    onChange={(event) => setBand(ruleIndex, bandIndex, { hours: event.target.value })}
                  />
                  <span className="text-sm text-muted-foreground">hours at</span>
                  <select
                    aria-label={`Band ${bandIndex + 1} pay type`}
                    className={SELECT}
                    value={band.kind}
                    onChange={(event) => setBand(ruleIndex, bandIndex, { kind: event.target.value as DraftBand["kind"] })}
                  >
                    <option value="MULTIPLIER">× the hourly rate</option>
                    <option value="AMOUNT">a set amount an hour</option>
                  </select>
                  <Input
                    aria-label={`Band ${bandIndex + 1} ${band.kind === "MULTIPLIER" ? "multiple" : "amount"}`}
                    inputMode="decimal"
                    required
                    placeholder={band.kind === "MULTIPLIER" ? "1.5" : "45.00"}
                    value={band.value}
                    onChange={(event) => setBand(ruleIndex, bandIndex, { value: event.target.value })}
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    aria-label={`Delete band ${bandIndex + 1}`}
                    disabled={rule.bands.length === 1}
                    onClick={() => setRule(ruleIndex, { bands: rule.bands.filter((_, at) => at !== bandIndex) })}
                  >
                    <Trash2 />
                  </Button>
                </div>
              );
            })}
            <p className="text-xs text-muted-foreground">Leave the last band&apos;s hours empty to cover every hour after the bands before it.</p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setRule(ruleIndex, { bands: [...rule.bands, { hours: "", kind: "MULTIPLIER", value: "" }] })}
            >
              <Plus />
              Add band
            </Button>
          </div>
        </fieldset>
      ))}

      {unused.length > 0 ? (
        <Button
          type="button"
          variant="outline"
          onClick={() =>
            setDraft({
              ...draft,
              rules: [
                ...draft.rules,
                { id: `rule-${Date.now()}`, when: unused[0]!, afterHours: DEFAULT_AFTER[unused[0]!] ?? "", label: "", bands: [{ hours: "", kind: "MULTIPLIER", value: "1.5" }] },
              ],
            })
          }
        >
          <Plus />
          Add rule
        </Button>
      ) : null}
      {draft.rules.length === 0 ? <p className="text-sm text-muted-foreground">No rules: from this date every hour is paid at the normal rate.</p> : null}

      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      <div className="flex gap-2">
        <Button type="submit" disabled={pending} data-testid="overtime-save">
          {pending ? "Saving…" : "Save rules"}
        </Button>
        <Button type="button" variant="outline" onClick={onCancel} disabled={pending}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

/** Enter a week of hours and see what the rules pay, with the engine pay runs use. */
function TryOvertime({ versions }: { versions: OvertimeVersion[] }) {
  const today = todayIsoDate();
  const [rate, setRate] = useState("20.50");
  const startsOn = (date: string) => overtimeVersionOn(versions, date)?.weekStartsOn ?? 1;
  const [monday, setMonday] = useState(weekStart(today, startsOn(today)));
  const [hours, setHours] = useState<string[]>(["8", "8", "8", "8", "8", "", ""]);
  const [holidays, setHolidays] = useState<boolean[]>([false, false, false, false, false, false, false]);

  const days = useMemo(
    () =>
      hours.map((_, index) => {
        const first = monday || today;
        const day = new Date(`${weekStart(first, overtimeVersionOn(versions, first)?.weekStartsOn ?? 1)}T12:00:00Z`);
        day.setUTCDate(day.getUTCDate() + index);
        return day.toISOString().slice(0, 10);
      }),
    [hours, monday, today, versions],
  );

  const result = useMemo(() => {
    const hourlyRate = Number(rate.replaceAll(",", ""));
    if (!Number.isFinite(hourlyRate) || hourlyRate < 0) return { error: "Enter an hourly rate." } as const;
    const entered = hours.map((value) => (value.trim() === "" ? 0 : Number(value)));
    if (entered.some((value) => !Number.isFinite(value) || value < 0 || value > 24)) return { error: "Hours must be between 0 and 24 a day." } as const;
    const version = overtimeVersionOn(versions, days[0]!);
    const outcome = calculateOvertime({
      days: days.map((date, index) => ({ date, hours: entered[index]!, publicHoliday: holidays[index] ? "Public holiday" : null })),
      hourlyRate,
      version,
    });
    return { outcome, hourlyRate, version } as const;
  }, [days, holidays, hours, rate, versions]);

  return (
    <section className="mt-6 rounded-lg border p-4" aria-label="Try the overtime rules" data-testid="overtime-try">
      <h3 className="font-semibold">Try it</h3>
      <p className="mt-1 text-sm text-muted-foreground">Enter a week of hours to see what the rules in force that week pay. Nothing is saved.</p>
      <div className="mt-3 grid gap-3 sm:grid-cols-[10rem_12rem]">
        <div className="grid gap-1.5">
          <label className={LABEL} htmlFor="try-rate">Hourly rate</label>
          <Input id="try-rate" inputMode="decimal" value={rate} onChange={(event) => setRate(event.target.value)} />
        </div>
        <div className="grid gap-1.5">
          <label className={LABEL} htmlFor="try-week">Week of</label>
          <Input id="try-week" type="date" value={monday} onChange={(event) => setMonday(event.target.value)} />
        </div>
      </div>
      <div className="mt-3 grid grid-cols-7 gap-2">
        {days.map((date, index) => (
          <div key={date} className="grid gap-1">
            <label className="text-xs font-medium" htmlFor={`try-day-${index}`}>
              {WEEKDAY_NAMES[new Date(`${date}T12:00:00Z`).getUTCDay()]!.slice(0, 3)} {Number(date.slice(8))}
            </label>
            <Input
              id={`try-day-${index}`}
              inputMode="decimal"
              value={hours[index]}
              onChange={(event) => setHours(hours.map((value, at) => (at === index ? event.target.value : value)))}
            />
            <label className="flex items-center gap-1 text-xs text-muted-foreground">
              <input
                type="checkbox"
                className="size-3.5"
                checked={holidays[index]}
                onChange={(event) => setHolidays(holidays.map((value, at) => (at === index ? event.target.checked : value)))}
              />
              Holiday
            </label>
          </div>
        ))}
      </div>
      {"error" in result ? (
        <p className="mt-3 text-sm text-destructive">{result.error}</p>
      ) : (
        <div className="mt-4 text-sm" data-testid="overtime-try-result">
          <p>
            {result.outcome.totalHours} hours: {result.outcome.normalHours} at the normal rate ({money(result.outcome.normalHours * result.hourlyRate)}), {result.outcome.overtimeHours} overtime ({money(result.outcome.overtimeAmount)}).
            {result.version ? null : " No overtime rules are in force that week."}
          </p>
          {result.outcome.lines.length > 0 ? (
            <ul className="mt-2 divide-y rounded-lg border">
              {result.outcome.lines.map((line) => (
                <li key={`${line.when}-${line.bandIndex}`} className="px-3 py-2">
                  <div className="flex flex-wrap justify-between gap-x-4">
                    <span className="font-medium">
                      {line.label ?? LINE_NAME[line.when]}: {line.hours} h ×{" "}
                      {line.pay.kind === "MULTIPLIER" ? `${line.pay.value}× = ${money(line.perHour)}` : money(line.perHour)}
                    </span>
                    <span className="tabular-nums">{money(line.amount)}</span>
                  </div>
                  <p className="text-xs text-muted-foreground">{line.reasons.join(" · ")}</p>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      )}
    </section>
  );
}

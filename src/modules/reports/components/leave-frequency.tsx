"use client";

import Link from "next/link";
import { useMemo, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Term } from "@/src/components/ui/term";
import {
  averageOf,
  bradfordBand,
  formatDays,
  type BradfordBand,
  type Frequency,
  type PersonFrequency,
} from "@/src/modules/reports/lib/leave-report-math";

const TONE_VARIANT = { neutral: "secondary", warning: "warning", danger: "destructive" } as const;

export function BradfordBadge({ score, bands }: { score: number; bands: BradfordBand[] }) {
  const band = bradfordBand(score, bands);
  return (
    <Badge variant={TONE_VARIANT[band.tone]} title="Bradford score: times off × times off × total days">
      {score} · {band.label}
    </Badge>
  );
}

function Tile({ label, value, hint }: { label: string; value: React.ReactNode; hint?: string }) {
  return (
    <div className="rounded-lg border border-border bg-card px-3 py-2.5">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-0.5 text-lg font-semibold tabular-nums text-heading">{value}</p>
      {hint ? <p className="text-[0.6875rem] text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

/** How often, how long and how spread out: the headline frequency figures. */
export function FrequencyTiles({
  frequency,
  sick,
  bands,
  showSickPatterns,
  comparison,
}: {
  frequency: Frequency;
  sick: Frequency | null;
  bands: BradfordBand[];
  showSickPatterns: boolean;
  /** Everyone view: company averages per person. */
  comparison?: { timesOff: number; averageLength: number } | null;
}) {
  return (
    <div className="space-y-3" data-testid="leave-frequency">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        <Tile
          label="Times off"
          value={frequency.timesOff}
          hint={comparison ? `${formatDays(comparison.timesOff)} per person` : "separate absences"}
        />
        <Tile
          label="Average length"
          value={`${formatDays(frequency.averageLength)} d`}
          hint={comparison ? `${formatDays(comparison.averageLength)} d per person` : undefined}
        />
        <Tile
          label="Shortest – longest"
          value={frequency.timesOff ? `${formatDays(frequency.shortest)}–${formatDays(frequency.longest)} d` : "—"}
        />
        <Tile
          label="Average gap"
          value={frequency.averageGap == null ? "—" : `${frequency.averageGap} d`}
          hint={frequency.averageGap == null ? undefined : `every ${frequency.averageGap} days`}
        />
        <Tile label="One-day absences" value={frequency.oneDay} hint={frequency.timesOff ? `${frequency.oneDayShare}% of all` : undefined} />
        <Tile label="Total days" value={formatDays(frequency.totalDays)} hint="inside the period" />
      </div>
      {sick && showSickPatterns ? (
        <div className={`grid grid-cols-2 gap-2 ${comparison ? "" : "sm:grid-cols-3"}`} data-testid="leave-sick-patterns">
          <Tile label="Sick leave: times off" value={sick.timesOff} hint={`${formatDays(sick.totalDays)} ${sick.totalDays === 1 ? "day" : "days"}`} />
          {comparison ? null : (
          <Tile
            label="Sick leave: Bradford score"
            value={<BradfordBadge score={sick.bradford} bands={bands} />}
            hint={`${sick.timesOff} × ${sick.timesOff} × ${formatDays(sick.totalDays)} days`}
          />
          )}
          <Tile
            label="Sick leave next to a weekend or holiday"
            value={sick.besideWeekendOrHoliday}
            hint={sick.timesOff ? `of ${sick.timesOff} absences` : undefined}
          />
        </div>
      ) : null}
      <p className="text-xs text-muted-foreground">
        Patterns are a prompt for a conversation, not evidence.
        {sick && showSickPatterns ? (
          comparison ? (
            <>
              {" "}Each person&apos;s <Term code="BRADFORD">Bradford score</Term> (sick leave only) is in the table below.
            </>
          ) : (
            <>
              {" "}The <Term code="BRADFORD">Bradford score</Term> and weekend figure count sick leave only, never planned leave.
            </>
          )
        ) : null}
      </p>
    </div>
  );
}

type SortKey = "name" | "days" | "timesOff" | "averageLength" | "oneDay" | "bradford";

/** Everyone: one row per person, sortable by any figure. */
export function PeopleFrequencyTable({
  people,
  sickByPerson,
  bands,
  showSickPatterns,
  query,
}: {
  people: PersonFrequency[];
  sickByPerson: Record<string, Frequency>;
  bands: BradfordBand[];
  showSickPatterns: boolean;
  /** Query string to keep when opening a person (period and types). */
  query: string;
}) {
  const [sort, setSort] = useState<SortKey>("days");
  const [descending, setDescending] = useState(true);
  const rows = useMemo(() => {
    const value = (p: PersonFrequency): number | string => {
      switch (sort) {
        case "name":
          return p.displayName.toLowerCase();
        case "days":
          return p.days;
        case "timesOff":
          return p.frequency.timesOff;
        case "averageLength":
          return p.frequency.averageLength;
        case "oneDay":
          return p.frequency.oneDay;
        case "bradford":
          return sickByPerson[p.employeeId]?.bradford ?? 0;
      }
    };
    return [...people].sort((a, b) => {
      const va = value(a);
      const vb = value(b);
      const cmp = va < vb ? -1 : va > vb ? 1 : 0;
      return descending ? -cmp : cmp;
    });
  }, [people, sickByPerson, sort, descending]);

  const header = (key: SortKey, label: string, right = true) => (
    <th className={`py-2 pr-4 text-xs font-medium text-muted-foreground ${right ? "text-right" : "text-left"}`} aria-sort={sort === key ? (descending ? "descending" : "ascending") : "none"}>
      <button
        type="button"
        className="hover:text-heading"
        onClick={() => {
          if (sort === key) setDescending(!descending);
          else {
            setSort(key);
            setDescending(key !== "name");
          }
        }}
      >
        {label}
        {sort === key ? (descending ? " ↓" : " ↑") : ""}
      </button>
    </th>
  );

  if (people.length === 0) return null;
  return (
    <section className="space-y-2" data-testid="leave-people-frequency">
      <h3 className="text-sm font-semibold text-heading">Each person</h3>
      <p className="text-xs text-muted-foreground">
        Averages per person with leave: {formatDays(averageOf(people.map((p) => p.frequency.timesOff)))} times off,{" "}
        {formatDays(averageOf(people.map((p) => p.frequency.averageLength)))} days each.
      </p>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="border-b border-border">
            <tr>
              {header("name", "Employee", false)}
              {header("days", "Days")}
              {header("timesOff", "Times off")}
              {header("averageLength", "Average length")}
              {header("oneDay", "One-day")}
              {showSickPatterns ? header("bradford", "Bradford (sick)") : null}
            </tr>
          </thead>
          <tbody>
            {rows.map((p) => (
              <tr key={p.employeeId} className="border-b border-border/60 hover:bg-muted/20">
                <td className="py-2 pr-4">
                  <Link href={`/reports/people/leave-register?employee=${p.employeeId}&${query}`} className="font-medium hover:underline">
                    {p.displayName}
                  </Link>
                  <div className="text-xs text-muted-foreground">{[p.employeeNumber, p.departmentName].filter(Boolean).join(" · ")}</div>
                </td>
                <td className="py-2 pr-4 text-right tabular-nums">{formatDays(p.days)}</td>
                <td className="py-2 pr-4 text-right tabular-nums">{p.frequency.timesOff}</td>
                <td className="py-2 pr-4 text-right tabular-nums">{formatDays(p.frequency.averageLength)}</td>
                <td className="py-2 pr-4 text-right tabular-nums">{p.frequency.oneDay}</td>
                {showSickPatterns ? (
                  <td className="py-2 pr-4 text-right">
                    {sickByPerson[p.employeeId] ? <BradfordBadge score={sickByPerson[p.employeeId]!.bradford} bands={bands} /> : <span className="text-muted-foreground">—</span>}
                  </td>
                ) : null}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

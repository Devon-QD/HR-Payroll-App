import type { CSSProperties } from "react";
import { Check } from "lucide-react";

import { cn } from "@/lib/utils";
import { formatDisplayDateTime } from "@/src/lib/format";
import type { DidStep } from "@/src/lib/who-did-what";

/*
 * Pay run overview visuals (visual polish, 2026-12-18): the progress bar that
 * says who did each step, the split of gross into net and deductions, and the
 * gross trend over recent runs. Charts move gently (nx-viz-* in globals.css)
 * and stand still when reduced motion is on.
 */

type ProgressInput = {
  status: string;
  createdAt: string;
  approvedAt: string | null;
  postedAt: string | null;
  people: readonly DidStep[];
};

type StepState = "done" | "current" | "todo";

type ProgressStep = {
  key: string;
  label: string;
  state: StepState;
  /** "Approved by Jane · 3 Dec 2026, 10:12", or what is still waiting. */
  detail: string;
  name: string | null;
};

function stepDetail(
  action: string,
  people: readonly DidStep[],
  fallbackAt: string | null,
): { text: string; name: string | null } {
  const step = people.find((p) => p.action === action);
  const at = step?.at ?? fallbackAt;
  const when = at ? ` · ${formatDisplayDateTime(at)}` : "";
  if (step?.name) return { text: `${action} by `, name: `${step.name}${when}` };
  return { text: `${action} (name not recorded)${when}`, name: null };
}

/** The four lifecycle steps of a pay run, in order, with who did each one. */
export function payRunProgressSteps(input: ProgressInput): ProgressStep[] {
  const posted = Boolean(input.postedAt) || ["POSTED", "RECONCILED", "CLOSED"].includes(input.status);
  const approved = Boolean(input.approvedAt) || posted || input.status === "APPROVED";
  const matched = input.status === "RECONCILED" || input.status === "CLOSED";
  const done = [true, approved, posted, matched];
  const firstOpen = done.indexOf(false);
  const state = (index: number): StepState =>
    done[index] ? "done" : index === firstOpen ? "current" : "todo";

  const created = stepDetail("Created", input.people, input.createdAt);
  const approvedText = approved ? stepDetail("Approved", input.people, input.approvedAt) : null;
  const postedText = posted ? stepDetail("Posted", input.people, input.postedAt) : null;

  return [
    { key: "created", label: "Draft", state: state(0), detail: created.text, name: created.name },
    {
      key: "approved",
      label: "Approved",
      state: state(1),
      detail: approvedText?.text ?? "Not approved yet",
      name: approvedText?.name ?? null,
    },
    {
      key: "posted",
      label: "Posted",
      state: state(2),
      detail: postedText?.text ?? "Not posted yet",
      name: postedText?.name ?? null,
    },
    {
      key: "matched",
      label: "Payments matched",
      state: state(3),
      detail: matched ? "Payments matched to the bank" : "After posting, match payments",
      name: null,
    },
  ];
}

/** Progress bar across the top of a pay run: one segment per step. */
export function PayRunProgress({
  className,
  ...input
}: ProgressInput & { className?: string }) {
  const steps = payRunProgressSteps(input);
  return (
    <ol
      aria-label="Pay run progress"
      data-testid="who-did-what"
      className={cn(
        "grid grid-cols-2 gap-x-4 gap-y-3 rounded-xl border border-border bg-card p-4 sm:grid-cols-4",
        className,
      )}
    >
      {steps.map((step, index) => (
        <li
          key={step.key}
          className="flex min-w-0 flex-col gap-1.5"
          aria-current={step.state === "current" ? "step" : undefined}
          data-state={step.state}
        >
          <span className="block h-1 overflow-hidden rounded-full bg-border" aria-hidden>
            {step.state !== "todo" ? (
              <span
                className={cn(
                  "nx-viz-grow-x block h-full rounded-full",
                  step.state === "done" ? "bg-success" : "bg-primary",
                )}
                style={{ "--i": index } as CSSProperties}
              />
            ) : null}
          </span>
          <span
            className={cn(
              "flex items-center gap-1 text-sm font-semibold",
              step.state === "done" && "text-heading",
              step.state === "current" && "text-primary",
              step.state === "todo" && "text-muted-foreground",
            )}
          >
            {step.state === "done" ? <Check className="size-3.5 text-success" aria-hidden /> : null}
            {step.label}
            <span className="sr-only">
              {step.state === "done" ? " (done)" : step.state === "current" ? " (next)" : " (later)"}
            </span>
          </span>
          <span className="text-xs text-muted-foreground">
            {step.detail}
            {step.name ? <span className="font-medium text-foreground">{step.name}</span> : null}
          </span>
        </li>
      ))}
    </ol>
  );
}

function money(value: number, currency: string): string {
  return new Intl.NumberFormat("en-TT", {
    style: "currency",
    currency,
    maximumFractionDigits: 0,
  }).format(value);
}

/** Gross split into net pay and deductions, as one bar. */
export function PayRunMoneySplit({
  gross,
  deductions,
  net,
  currency,
}: {
  gross: number;
  deductions: number;
  net: number;
  currency: string;
}) {
  if (!(gross > 0)) return null;
  const netShare = Math.max(0, Math.min(100, (net / gross) * 100));
  const deductionShare = Math.max(0, Math.min(100 - netShare, (deductions / gross) * 100));
  return (
    <figure className="space-y-2" data-testid="pay-run-money-split">
      <figcaption className="text-xs font-semibold text-muted-foreground">Where the gross goes</figcaption>
      <div
        className="flex h-3 gap-0.5 overflow-hidden rounded-full bg-border"
        role="img"
        aria-label={`Net pay ${netShare.toFixed(1)}%, deductions ${deductionShare.toFixed(1)}% of gross`}
      >
        <span
          className="nx-viz-grow-x block h-full bg-primary"
          style={{ width: `${netShare}%`, "--i": 0 } as CSSProperties}
        />
        <span
          className="nx-viz-grow-x block h-full"
          style={{ width: `${deductionShare}%`, background: "var(--viz-2)", "--i": 1 } as CSSProperties}
        />
      </div>
      <ul className="grid grid-cols-2 gap-2 text-xs text-muted-foreground">
        <li className="flex items-center gap-1.5">
          <span className="size-2 rounded-sm bg-primary" aria-hidden />
          Net {Math.round(netShare)}%
        </li>
        <li className="flex items-center gap-1.5">
          <span className="size-2 rounded-sm" style={{ background: "var(--viz-2)" }} aria-hidden />
          Deductions {Math.round(deductionShare)}%
        </li>
      </ul>
    </figure>
  );
}

/** Gross pay over recent runs: a line that draws itself, the newest point breathing. */
export function PayRunGrossTrend({
  points,
  currency,
}: {
  points: readonly { label: string; gross: number }[];
  currency: string;
}) {
  if (points.length < 2) return null;
  const width = 240;
  const height = 56;
  const pad = 6;
  const values = points.map((p) => p.gross);
  const max = Math.max(...values);
  const min = Math.min(...values);
  const span = max - min || Math.max(1, max * 0.1);
  const x = (i: number) => pad + (i / (points.length - 1)) * (width - pad * 2);
  const y = (v: number) => pad + (1 - (v - min) / span) * (height - pad * 2);
  const path = points.map((p, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)},${y(p.gross).toFixed(1)}`).join(" ");
  const area = `${path} L${x(points.length - 1).toFixed(1)},${height} L${x(0).toFixed(1)},${height} Z`;
  const last = points[points.length - 1]!;
  const previous = points[points.length - 2]!;
  const change = previous.gross > 0 ? ((last.gross - previous.gross) / previous.gross) * 100 : 0;
  const lastX = x(points.length - 1);
  const lastY = y(last.gross);
  const summary = points.map((p) => `${p.label} ${money(p.gross, currency)}`).join(", ");

  return (
    <figure className="space-y-1.5" data-testid="pay-run-gross-trend">
      <figcaption className="flex items-baseline justify-between gap-2 text-xs">
        <span className="font-semibold text-muted-foreground">Gross, last {points.length} runs</span>
        <span className={cn("font-medium tabular-nums", change >= 0 ? "text-heading" : "text-muted-foreground")}>
          {change >= 0 ? "+" : ""}
          {change.toFixed(1)}%
        </span>
      </figcaption>
      <svg viewBox={`0 0 ${width} ${height}`} className="h-14 w-full overflow-visible" role="img" aria-label={`Gross pay by run: ${summary}`}>
        <path d={area} fill="var(--primary)" opacity={0.08} className="nx-viz-fade" />
        <path
          d={path}
          pathLength={1}
          fill="none"
          stroke="var(--primary)"
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
          className="nx-viz-draw"
        />
        <circle cx={lastX} cy={lastY} r={4} fill="var(--primary)" className="nx-viz-halo" aria-hidden />
        <circle cx={lastX} cy={lastY} r={3} fill="var(--primary)" />
      </svg>
      <p className="flex justify-between text-xs text-muted-foreground">
        <span className="truncate">{points[0]!.label}</span>
        <span className="truncate">{last.label}</span>
      </p>
    </figure>
  );
}

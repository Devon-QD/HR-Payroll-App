"use client";

import Link from "next/link";
import { useMemo, useState, type CSSProperties } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import {
  buildEmploymentSpanModel,
  type EmploymentSpanBand,
  type EmploymentSpanInput,
  type EmploymentSpanMarker,
} from "@/src/modules/hr/lib/employee-employment-span";

type DetailItem = {
  id: string;
  title: string;
  detail: string;
  status: string | null;
  dates: string;
  href: string | null;
  kindLabel: string;
};

function bandToDetail(band: EmploymentSpanBand): DetailItem {
  const kindLabel =
    band.kind === "leave"
      ? "Leave"
      : band.kind === "probation"
        ? "Probation"
        : band.kind === "ending_soon"
          ? "Ending soon"
          : "Tenure";
  return {
    id: band.id,
    title: band.label,
    detail: band.detail,
    status: band.status,
    dates:
      band.startIso === band.endIso
        ? band.startIso
        : `${band.startIso} – ${band.endIso}`,
    href: band.href,
    kindLabel,
  };
}

function markerToDetail(marker: EmploymentSpanMarker): DetailItem {
  return {
    id: marker.id,
    title: marker.label,
    detail: marker.detail,
    status: marker.status,
    dates: marker.dateLabel,
    href: marker.href,
    kindLabel: marker.kind.replaceAll("_", " "),
  };
}

const MARKER_PIN: Record<EmploymentSpanMarker["kind"], string> = {
  hire: "bg-[var(--nx-span-hire)]",
  probation: "bg-[var(--nx-span-probation)]",
  today: "bg-foreground",
  contract_end: "bg-muted-foreground",
  exit: "bg-destructive",
  renewal: "bg-[var(--nx-span-renewal)]",
  lifecycle: "bg-[var(--nx-span-lifecycle)]",
};

export function EmployeeEmploymentSpanGraph({
  span,
}: {
  span: EmploymentSpanInput;
}) {
  const model = useMemo(() => buildEmploymentSpanModel(span), [span]);
  const [active, setActive] = useState<DetailItem | null>(null);

  if (!model || !model.tenure) {
    return (
      <p className="text-sm text-muted-foreground">
        No hire or contract start date is recorded yet.
      </p>
    );
  }

  const above = model.markers.filter((m) => m.preferAbove);
  const below = model.markers.filter((m) => !m.preferAbove);

  return (
    <>
      <div
        className="nx-employment-span"
        role="group"
        aria-label={model.summary}
      >
        <div className="nx-employment-span__scroll">
          <div className="nx-employment-span__canvas">
            <div className="nx-employment-span__label-row" aria-hidden>
              {above.map((marker) => (
                <SpanMarkerLabel
                  key={`a-${marker.id}`}
                  marker={marker}
                />
              ))}
            </div>

            <div className="nx-employment-span__track">
              <div className="nx-employment-span__fills">
                <button
                  type="button"
                  className="nx-employment-span__tenure"
                  style={{
                    left: `${model.tenure.startPct}%`,
                    width: `${Math.max(model.tenure.endPct - model.tenure.startPct, 0.8)}%`,
                  }}
                  aria-label={`${model.tenure.label}: ${model.tenure.detail}`}
                  title={model.tenure.detail}
                  onClick={() => setActive(bandToDetail(model.tenure!))}
                />
                {model.probation ? (
                  <button
                    type="button"
                    className="nx-employment-span__probation"
                    style={{
                      left: `${model.probation.startPct}%`,
                      width: `${Math.max(model.probation.endPct - model.probation.startPct, 0.8)}%`,
                    }}
                    aria-label={`${model.probation.label}: ${model.probation.detail}`}
                    title={model.probation.detail}
                    onClick={() => setActive(bandToDetail(model.probation!))}
                  />
                ) : null}
                {model.endingSoon ? (
                  <button
                    type="button"
                    className="nx-employment-span__ending-soon"
                    style={{
                      left: `${model.endingSoon.startPct}%`,
                      width: `${Math.max(model.endingSoon.endPct - model.endingSoon.startPct, 0.8)}%`,
                    }}
                    aria-label={`${model.endingSoon.label}: ${model.endingSoon.detail}`}
                    title={model.endingSoon.detail}
                    onClick={() => setActive(bandToDetail(model.endingSoon!))}
                  />
                ) : null}
              </div>

              {model.yearTicks.length > 0 ? (
                <div className="nx-employment-span__years" aria-hidden>
                  {model.yearTicks.map((tick) => (
                    <div
                      key={tick.id}
                      className="nx-employment-span__year"
                      style={{ left: `${tick.pct}%` }}
                    >
                      <span className="nx-employment-span__year-line" />
                      {tick.showLabel ? (
                        <span className="nx-employment-span__year-label">
                          {tick.label}
                        </span>
                      ) : null}
                    </div>
                  ))}
                </div>
              ) : null}

              {model.todayPct != null ? (
                <div
                  className="nx-employment-span__today"
                  style={{ left: `${model.todayPct}%` }}
                  aria-hidden
                >
                  <span className="nx-employment-span__today-halo" />
                  <span className="nx-employment-span__today-core" />
                </div>
              ) : null}

              {model.markers.map((marker) => (
                <button
                  key={`pin-${marker.id}`}
                  type="button"
                  className={cn(
                    "nx-employment-span__pin",
                    MARKER_PIN[marker.kind],
                    marker.kind === "today" && "nx-employment-span__pin--today",
                  )}
                  style={{ left: `${marker.pct}%` }}
                  aria-label={`${marker.label}, ${marker.dateLabel}`}
                  title={`${marker.label} · ${marker.dateLabel}`}
                  onClick={() => setActive(markerToDetail(marker))}
                />
              ))}
            </div>

            {model.leaves.length > 0 ? (
              <div className="nx-employment-span__leave-lane" aria-label="Leave periods">
                {model.leaves.map((leave) => (
                  <button
                    key={leave.id}
                    type="button"
                    className="nx-employment-span__leave"
                    style={
                      {
                        left: `${leave.startPct}%`,
                        width: `${Math.max(leave.endPct - leave.startPct, 0.6)}%`,
                        "--nx-leave-color": leave.color ?? "#0d9488",
                      } as CSSProperties
                    }
                    aria-label={`${leave.label}: ${leave.detail}`}
                    title={`${leave.label} · ${leave.detail}`}
                    onClick={() => setActive(bandToDetail(leave))}
                  />
                ))}
              </div>
            ) : null}

            <div className="nx-employment-span__label-row" aria-hidden>
              {below.map((marker) => (
                <SpanMarkerLabel
                  key={`b-${marker.id}`}
                  marker={marker}
                />
              ))}
            </div>
          </div>
        </div>

        <ul className="nx-employment-span__legend">
          {model.legend.map((item) => (
            <li key={item.key}>
              <span
                className={cn(
                  "nx-employment-span__legend-swatch",
                  item.swatchClass,
                )}
                style={item.color ? { background: item.color } : undefined}
                aria-hidden
              />
              <span className="font-medium">{item.label}</span>
            </li>
          ))}
        </ul>
      </div>

      <Dialog
        open={active != null}
        onOpenChange={(open) => {
          if (!open) setActive(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          {active ? (
            <>
              <DialogHeader>
                <DialogTitle>{active.title}</DialogTitle>
                <DialogDescription className="capitalize">
                  {active.kindLabel}
                  {active.status
                    ? ` · ${active.status.replaceAll("_", " ").toLowerCase()}`
                    : null}
                </DialogDescription>
              </DialogHeader>
              <dl className="grid gap-3 text-sm">
                <div>
                  <dt className="text-xs text-muted-foreground">Dates</dt>
                  <dd className="mt-0.5 font-medium tabular-nums">
                    {active.dates}
                  </dd>
                </div>
                {active.detail ? (
                  <div>
                    <dt className="text-xs text-muted-foreground">Details</dt>
                    <dd className="mt-0.5 text-muted-foreground">
                      {active.detail}
                    </dd>
                  </div>
                ) : null}
              </dl>
              {active.href ? (
                <div className="mt-2">
                  <Button
                    nativeButton={false}
                    size="sm"
                    variant="outline"
                    render={<Link href={active.href} />}
                    onClick={() => setActive(null)}
                  >
                    {active.href.includes("/lifecycle")
                      ? "Open hire / exit"
                      : "Open record"}
                  </Button>
                </div>
              ) : null}
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </>
  );
}

function SpanMarkerLabel({ marker }: { marker: EmploymentSpanMarker }) {
  const edge =
    marker.pct <= 8 ? "start" : marker.pct >= 92 ? "end" : "center";

  return (
    <div
      className={cn(
        "nx-employment-span__marker",
        edge === "start" && "nx-employment-span__marker--start",
        edge === "end" && "nx-employment-span__marker--end",
      )}
      style={{ left: `${marker.pct}%` }}
    >
      <p className="text-[11px] font-semibold leading-tight text-foreground">
        {marker.label}
      </p>
      <p className="text-[10px] leading-tight text-muted-foreground tabular-nums">
        {marker.dateLabel}
      </p>
    </div>
  );
}

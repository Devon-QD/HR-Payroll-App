"use client";

import Link from "next/link";
import { useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react";

import type { NumberGraph, StepsGraph } from "@/src/core/dashboard/number-graphs";
import { PersonAvatar } from "@/src/core/dashboard/person-avatar";
import type { SpotlightMetric } from "@/src/core/dashboard/spotlight-model";

import "./number-graphs.css";

/**
 * One key number: its figure, what it means in a sentence, and a graph that
 * answers the card's own question. Pointing at the graph (or the arrow keys,
 * with the card selected) puts that month, day or person on the card; leaving
 * puts the figure back. The whole card stays one link.
 */
export function NumberTile({ metric }: { metric: SpotlightMetric }) {
  const { graph } = metric;
  const [picked, setPicked] = useState<number | null>(null);
  const tile = useRef<HTMLAnchorElement>(null);
  const spots = graph?.spots ?? [];
  // Home refreshes itself, so the spot may be gone.
  const spot = picked === null ? undefined : spots[picked];

  const pick = (next: number | null) => {
    const element = tile.current;
    if (!element || next === picked) return;
    if (next !== null) {
      // On a phone the card is a row, with no room to swap words beside the graph.
      if (getComputedStyle(element).getPropertyValue("--graph-picks").trim() !== "1") return;
      // Other words may wrap differently: the card keeps its size meanwhile.
      if (picked === null) element.style.height = `${element.offsetHeight}px`;
    } else {
      element.style.height = "";
    }
    setPicked(next);
  };

  const onPointerMove = (event: PointerEvent<HTMLElement>) => {
    if (event.pointerType === "touch") return;
    pick(nearestSpot(event.currentTarget, event.clientX, event.clientY));
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.altKey || event.ctrlKey || event.metaKey || spots.length === 0) return;
    if (event.key === "Escape" && picked !== null) {
      pick(null);
    } else if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
      event.preventDefault();
      const step = event.key === "ArrowRight" ? 1 : -1;
      pick(picked === null ? (step > 0 ? 0 : spots.length - 1) : Math.min(spots.length - 1, Math.max(0, picked + step)));
    }
  };

  const value = spot?.value ?? metric.value;
  return (
    <Link
      ref={tile}
      href={metric.href}
      className="nx-spot-tile"
      data-picked={spot ? "" : undefined}
      onPointerLeave={() => pick(null)}
      onBlur={() => pick(null)}
      onKeyDown={onKeyDown}
    >
      <span className="nx-spot-tile-label">{metric.title}</span>
      <span className="nx-spot-tile-value" data-words={/[a-z]{3}/i.test(value) || undefined}>
        {value}
      </span>
      {graph ? (
        <span className="nx-graph" role="img" aria-label={graph.words} data-kind={graph.kind} onPointerMove={onPointerMove}>
          <Graph graph={graph} picked={spot ? picked : null} />
        </span>
      ) : null}
      <span className="nx-spot-tile-note" data-tone={spot ? (spot.tone ?? "default") : metric.tone}>
        {spot?.note ?? metric.summary}
      </span>
    </Link>
  );
}

/** The spot under the pointer, or the closest one. */
function nearestSpot(graph: HTMLElement, x: number, y: number): number | null {
  let best: number | null = null;
  let bestDistance = Infinity;
  graph.querySelectorAll("[data-spot]").forEach((element, index) => {
    const box = element.getBoundingClientRect();
    const distance = Math.hypot(
      x - Math.min(box.right, Math.max(box.left, x)),
      y - Math.min(box.bottom, Math.max(box.top, y)),
    );
    if (distance < bestDistance) {
      best = index;
      bestDistance = distance;
    }
  });
  return best;
}

const percent = (share: number) => `${Math.round(share * 10_000) / 100}%`;
const styles = (values: Record<`--${string}`, string | number>) => values as CSSProperties;

function Graph({ graph, picked }: { graph: NumberGraph; picked: number | null }) {
  switch (graph.kind) {
    case "steps":
      return <Steps graph={graph} picked={picked} />;
    case "columns": {
      const on = picked ?? graph.bars.length - 1;
      return graph.bars.map((bar, index) => (
        <span key={index} className="nx-graph-column" data-spot data-on={index === on || undefined}>
          <span className="nx-graph-plot">
            <span className="nx-graph-bar" style={styles({ "--share": percent(bar.share), "--turn": index })}>
              {index === on ? <span className="nx-graph-amount">{bar.amount}</span> : null}
            </span>
          </span>
          <Label text={bar.label} />
        </span>
      ));
    }
    case "week":
      return graph.days.map((day, index) => {
        // Four dots fit; past that, three and how many more.
        const dots = day.count > 4 ? 3 : day.count;
        return (
          <span
            key={index}
            className="nx-graph-column"
            data-spot
            data-when={day.when}
            data-on={(picked === null ? day.when === "today" : index === picked) || undefined}
          >
            <span className="nx-graph-plot">
              {day.count === 0 ? <span className="nx-graph-none" /> : null}
              {Array.from({ length: dots }, (_, dot) => (
                <span key={dot} className="nx-graph-person" style={styles({ "--turn": index + dot, "--leave": day.colours[dot]! })} />
              ))}
              {day.count > dots ? <span className="nx-graph-more">+{day.count - dots}</span> : null}
            </span>
            <Label text={day.label} />
          </span>
        );
      });
    case "waiting": {
      const alone = graph.people.length === 1 && graph.more === 0 ? graph.people[0]! : null;
      return (
        <>
          {graph.people.map((person, index) => (
            <span
              key={`${person.employeeId}-${index}`}
              className="nx-graph-portrait"
              data-spot
              data-on={index === picked || undefined}
              style={styles({ "--turn": index })}
            >
              <PersonAvatar name={person.name} photoUrl={person.photoUrl} />
            </span>
          ))}
          {alone ? (
            <span className="nx-graph-beside">
              <b>{alone.when}</b>
              {alone.detail}
            </span>
          ) : null}
          {graph.more > 0 ? <span className="nx-graph-more">+{graph.more}</span> : null}
        </>
      );
    }
    case "timeline":
      return (
        <span className="nx-graph-line" style={styles({ "--today": graph.today })} data-late={graph.today > 0 || undefined}>
          <span className="nx-graph-plot">
            {graph.today > 0 ? <span className="nx-graph-late" /> : null}
            <span className="nx-graph-today" />
            {graph.dots.map((dot, index) => (
              <span
                key={index}
                className="nx-graph-dot"
                data-spot
                data-state={dot.state}
                data-on={index === picked || undefined}
                style={styles({ "--at": dot.at, "--row": dot.row, "--turn": index })}
              >
                {dot.count > 1 ? <span>{dot.count}</span> : null}
              </span>
            ))}
          </span>
          <span className="nx-graph-ends">
            <b>Today</b>
            <span>90 days</span>
          </span>
        </span>
      );
  }
}

/** A line that steps where people joined or left. */
function Steps({ graph, picked }: { graph: StepsGraph; picked: number | null }) {
  const { points } = graph;
  const on = picked ?? points.length - 1;
  const width = 100 / points.length;
  const y = (level: number) => Math.round((1 - level) * 1000) / 10;
  const end = 100 - width / 2;
  const line = points
    .map((point, index) => (index === 0 ? `M0 ${y(point.level)}` : `H${index * width} V${y(point.level)}`))
    .join(" ")
    .concat(` H${end}`);
  return (
    <>
      <svg className="nx-graph-steps" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
        <path className="nx-graph-area" d={`${line} V100 H0 Z`} />
        <path className="nx-graph-stroke" d={line} />
      </svg>
      {points.map((point, index) => (
        <span key={index} className="nx-graph-column" data-spot data-on={index === on || undefined}>
          <span className="nx-graph-plot">
            {point.change !== 0 ? (
              <span
                className="nx-graph-change"
                data-down={point.change < 0 || undefined}
                style={styles({ "--level": percent(point.change > 0 ? point.level : points[index - 1]!.level) })}
              >
                {point.change > 0 ? `+${point.change}` : `−${-point.change}`}
              </span>
            ) : null}
            {index === on ? <span className="nx-graph-end" style={styles({ "--level": percent(point.level) })} /> : null}
          </span>
          <Label text={point.label} />
        </span>
      ))}
    </>
  );
}

/** "Dec", or "D" where the card is narrow. */
function Label({ text }: { text: string }) {
  return (
    <span className="nx-graph-label">
      {text.slice(0, 1)}
      <span>{text.slice(1)}</span>
    </span>
  );
}

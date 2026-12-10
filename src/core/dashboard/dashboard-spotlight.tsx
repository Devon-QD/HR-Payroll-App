"use client";

import Link from "next/link";
import { useCallback, useState, useSyncExternalStore, type ReactNode } from "react";
import { ArrowRight, Pause, Play } from "lucide-react";

import type { SpotlightMetric } from "@/src/core/dashboard/spotlight-model";

import "./dashboard-spotlight.css";

type DashboardSpotlightProps = {
  metrics: SpotlightMetric[];
  /** Greeting, attention chips and actions: the band's left side. */
  intro: ReactNode;
  /** Seconds each metric stays in the spotlight. */
  seconds?: number;
};

function prefersStill(): boolean {
  return (
    document.documentElement.hasAttribute("data-reduce-motion") ||
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/** Follows the system setting and the app's own Motion menu (an <html> attribute). */
function subscribeStill(onChange: () => void): () => void {
  const media = window.matchMedia("(prefers-reduced-motion: reduce)");
  media.addEventListener("change", onChange);
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-reduce-motion"] });
  return () => {
    media.removeEventListener("change", onChange);
    observer.disconnect();
  };
}

/**
 * The dashboard's coloured band with a spotlight that cycles through the key
 * numbers, and the row of tiles under it. A tile's top bar fills while it is
 * in the spotlight; hovering or focusing a tile (or the spotlight) shows it and
 * pauses the cycle, and clicking a tile opens its page.
 */
export function DashboardSpotlight({ metrics, intro, seconds = 7 }: DashboardSpotlightProps) {
  const [current, setCurrent] = useState(0);
  const [hovering, setHovering] = useState(false);
  const [stopped, setStopped] = useState(false);
  const still = useSyncExternalStore(subscribeStill, prefersStill, () => false);
  // Bumped on each advance so the progress bar restarts even on one metric.
  const [cycle, setCycle] = useState(0);

  const count = metrics.length;
  const active = count > 0 ? Math.min(current, count - 1) : 0;
  const paused = hovering || stopped || still || count < 2;

  const advance = useCallback(() => {
    setCurrent((value) => (count === 0 ? 0 : (value + 1) % count));
    setCycle((value) => value + 1);
  }, [count]);

  const show = useCallback((index: number) => {
    setCurrent(index);
    setCycle((value) => value + 1);
  }, []);

  return (
    <>
      <section className="nx-spot-band" aria-label="Today">
        <div className="nx-spot-band-inner">
          <div className="nx-spot-intro">{intro}</div>
          {count > 0 ? (
            <div
              className="nx-spot-panel"
              onMouseEnter={() => setHovering(true)}
              onMouseLeave={() => setHovering(false)}
              onFocus={() => setHovering(true)}
              onBlur={() => setHovering(false)}
            >
              <div className="nx-spot-stack" aria-live={paused ? "polite" : "off"}>
                {metrics.map((metric, index) => (
                  <SpotlightPane
                    key={metric.key}
                    metric={metric}
                    state={index === active ? "on" : index < active ? "before" : "after"}
                  />
                ))}
              </div>
              {count > 1 && !still ? (
                <button
                  type="button"
                  className="nx-spot-toggle"
                  onClick={() => setStopped((value) => !value)}
                  aria-label={stopped ? "Play the spotlight" : "Pause the spotlight"}
                  aria-pressed={stopped}
                  title={stopped ? "Play" : "Pause"}
                >
                  {stopped ? <Play aria-hidden /> : <Pause aria-hidden />}
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      </section>

      {count > 0 ? (
        <section
          aria-label="Key numbers"
          className="nx-spot-tiles"
          data-paused={paused ? "" : undefined}
          data-count={count}
          onMouseEnter={() => setHovering(true)}
          onMouseLeave={() => setHovering(false)}
        >
          {metrics.map((metric, index) => {
            const on = index === active;
            return (
              <Link
                key={metric.key}
                href={metric.href}
                className="nx-spot-tile"
                data-on={on ? "" : undefined}
                aria-current={on ? "true" : undefined}
                onMouseEnter={() => show(index)}
                onFocus={() => {
                  setHovering(true);
                  show(index);
                }}
                onBlur={() => setHovering(false)}
              >
                <span className="nx-spot-tile-track" aria-hidden>
                  {on && count > 1 && !still ? (
                    <span
                      key={cycle}
                      className="nx-spot-tile-fill"
                      style={{ animationDuration: `${seconds}s` }}
                      onAnimationEnd={advance}
                    />
                  ) : on ? (
                    <span className="nx-spot-tile-fill nx-spot-tile-fill--full" />
                  ) : null}
                </span>
                <span className="nx-spot-tile-label">{metric.title}</span>
                <span className="nx-spot-tile-value">{metric.value}</span>
                <span className="nx-spot-tile-hint" data-tone={metric.tone}>
                  {metric.hint}
                </span>
              </Link>
            );
          })}
        </section>
      ) : null}
    </>
  );
}

function SpotlightPane({
  metric,
  state,
}: {
  metric: SpotlightMetric;
  state: "on" | "before" | "after";
}) {
  const max = Math.max(1, ...metric.trend.map((point) => point.value));
  const on = state === "on";
  return (
    <div className="nx-spot-pane" data-state={state} aria-hidden={!on} inert={!on}>
      <div className="min-w-0 flex-1">
        <p className="nx-spot-eyebrow">{metric.eyebrow}</p>
        <p className="nx-spot-headline">{metric.headline}</p>
        <p className="nx-spot-summary">{metric.summary}</p>
        <Link href={metric.href} className="nx-spot-link">
          {metric.linkLabel}
          <ArrowRight aria-hidden />
        </Link>
      </div>
      {metric.trend.length > 0 ? (
        <div className="nx-spot-bars" role="img" aria-label={`${metric.trendLabel}: ${metric.trend.map((point) => `${point.label} ${point.value}`).join(", ")}`}>
          {metric.trend.map((point, index) => (
            <span
              key={`${point.label}-${index}`}
              className="nx-spot-bar"
              data-last={index === metric.trend.length - 1 ? "" : undefined}
              style={{ height: `${Math.max(6, (point.value / max) * 100)}%` }}
              title={`${point.label}: ${point.value}`}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}

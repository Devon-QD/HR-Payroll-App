import Link from "next/link";
import type { ReactNode } from "react";

import {
  backdropPosition,
  type BackdropFocus,
} from "@/src/modules/appearance/lib/login-backdrop";
import type { SpotlightMetric } from "@/src/core/dashboard/spotlight-model";

import "./dashboard-spotlight.css";

type DashboardSpotlightProps = {
  metrics: SpotlightMetric[];
  /** Greeting and attention chips. */
  intro: ReactNode;
  /** Organisation photograph, faint behind the greeting. */
  backdrop?: { imageVersion: number; focus: BackdropFocus } | null;
  /** Button in the band's top corner. */
  action?: ReactNode;
};

/**
 * The organisation-colour band (greeting and chips) and the row of key
 * numbers under it. Each number lives on its tile; the band does not
 * repeat them.
 */
export function DashboardSpotlight({ metrics, intro, backdrop, action }: DashboardSpotlightProps) {
  return (
    <>
      <section className="nx-spot-band" aria-label="Today" data-photo={backdrop ? "" : undefined}>
        {backdrop ? (
          <div
            className="nx-spot-photo"
            aria-hidden
            style={{
              backgroundImage: `url(/login-backdrop?v=${backdrop.imageVersion})`,
              backgroundPosition: backdropPosition(backdrop.focus),
            }}
          />
        ) : null}
        <div className="nx-spot-band-inner">
          <div className="nx-spot-intro">{intro}</div>
          {action}
        </div>
      </section>

      {metrics.length > 0 ? (
        <section aria-label="Key numbers" className="nx-spot-tiles" data-count={metrics.length}>
          {metrics.map((metric) => (
            <Link key={metric.key} href={metric.href} className="nx-spot-tile">
              <span className="nx-spot-tile-label">{metric.title}</span>
              <span className="nx-spot-tile-value" data-words={/[a-z]{4}/i.test(metric.value) || undefined}>
                {metric.value}
              </span>
              <span className="nx-spot-tile-hint" data-tone={metric.tone}>
                {metric.hint}
              </span>
            </Link>
          ))}
        </section>
      ) : null}
    </>
  );
}

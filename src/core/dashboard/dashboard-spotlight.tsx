import Link from "next/link";
import type { ReactNode } from "react";

import type { SpotlightMetric } from "@/src/core/dashboard/spotlight-model";

import "./dashboard-spotlight.css";

type DashboardSpotlightProps = {
  metrics: SpotlightMetric[];
  /** Greeting and attention chips. */
  intro: ReactNode;
};

/**
 * The organisation-colour band (greeting and chips) and the row of key
 * numbers under it. Each number lives on its tile; the band does not
 * repeat them.
 */
export function DashboardSpotlight({ metrics, intro }: DashboardSpotlightProps) {
  return (
    <>
      <section className="nx-spot-band" aria-label="Today">
        <div className="nx-spot-band-inner">
          <div className="nx-spot-intro">{intro}</div>
        </div>
      </section>

      {metrics.length > 0 ? (
        <section aria-label="Key numbers" className="nx-spot-tiles" data-count={metrics.length}>
          {metrics.map((metric) => (
            <Link key={metric.key} href={metric.href} className="nx-spot-tile">
              <span className="nx-spot-tile-label">{metric.title}</span>
              <span className="nx-spot-tile-value">{metric.value}</span>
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

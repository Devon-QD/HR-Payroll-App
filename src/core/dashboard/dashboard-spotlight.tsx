import Link from "next/link";
import type { ReactNode } from "react";
import { Check } from "lucide-react";

import {
  backdropPosition,
  type BackdropFocus,
} from "@/src/modules/appearance/lib/login-backdrop";
import type { ClearItem } from "@/src/core/dashboard/home-cards";
import { describeTrend, type SpotlightMetric } from "@/src/core/dashboard/spotlight-model";

import "./dashboard-spotlight.css";

/** The organisation-colour band: greeting, and a faint organisation photograph when chosen. */
export function HomeBand({
  intro,
  backdrop,
  action,
}: {
  intro: ReactNode;
  backdrop?: { imageVersion: number; focus: BackdropFocus } | null;
  /** Button in the band's top corner. */
  action?: ReactNode;
}) {
  return (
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
  );
}

/** The key numbers: each says its figure, how it has moved, and what it means in one sentence. */
export function HomeNumbers({ metrics }: { metrics: SpotlightMetric[] }) {
  if (metrics.length === 0) return null;
  return (
    <section aria-label="Key numbers" className="nx-spot-tiles" data-count={metrics.length}>
      {metrics.map((metric) => (
        <Link key={metric.key} href={metric.href} className="nx-spot-tile">
          <span className="nx-spot-tile-label">{metric.title}</span>
          <span className="nx-spot-tile-value" data-words={/[a-z]{4}/i.test(metric.value) || undefined}>
            {metric.value}
          </span>
          <TrendBars metric={metric} />
          <span className="nx-spot-tile-note" data-tone={metric.tone}>
            {metric.summary}
          </span>
        </Link>
      ))}
    </section>
  );
}

function TrendBars({ metric }: { metric: SpotlightMetric }) {
  const highest = Math.max(...metric.trend.map((point) => point.value));
  // One bar, or none above zero, shows no movement.
  if (metric.trend.length < 2 || highest <= 0) return null;
  const words = describeTrend(metric);
  return (
    <span className="nx-spot-tile-bars" role="img" aria-label={words} title={words}>
      {metric.trend.map((point, index) => (
        <span
          key={`${point.label}-${index}`}
          data-now={index === metric.trendNow || undefined}
          data-tone={index === metric.trendNow && metric.tone === "danger" ? "danger" : undefined}
          style={{ height: `${Math.max(4, (point.value / highest) * 100)}%` }}
        />
      ))}
    </span>
  );
}

/** What has nothing to report today, as a line of short links. */
export function ClearLinks({ items, lead = false }: { items: ClearItem[]; /** Starts with "All clear". */ lead?: boolean }) {
  return (
    <ul className="nx-home-clear-links" data-testid="home-clear-links">
      {lead ? (
        <li className="nx-home-clear-lead">
          <Check aria-hidden />
          All clear
        </li>
      ) : null}
      {items.map((item) => (
        <li key={item.id} data-clear-item={item.id}>
          {item.href ? <Link href={item.href}>{item.label}</Link> : item.label}
        </li>
      ))}
    </ul>
  );
}

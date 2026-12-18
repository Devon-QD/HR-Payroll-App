import Link from "next/link";
import type { CSSProperties } from "react";

import { HubPanel } from "@/src/components/layout/hub-ui";
import { SectionHeading } from "@/src/components/ui/section-heading";
import { buildListFilterUrl } from "@/src/lib/list-filter-url";
import { formatDisplayDateTime } from "@/src/lib/format";
import type {
  AssetAttentionMetrics,
  AssetRecentAssignment,
  AssetRegisterSummary,
} from "@/src/modules/assets/data/get-asset-attention-metrics";
import { labelAssetEnum } from "@/src/modules/assets/lib/asset-enums";

const CHART_COLORS = [
  "var(--chart-1)",
  "var(--chart-2)",
  "var(--chart-3)",
  "var(--chart-4)",
  "var(--chart-5)",
] as const;

type Filters = {
  query?: string;
  status?: string;
  assetType?: string;
  category?: string;
  warranty?: string;
  loan?: string;
  attention?: string;
};

function bucketHref(
  filters: Filters,
  patch: { warranty?: string; loan?: string },
): string {
  return buildListFilterUrl("/assets", {
    query: filters.query,
    assetType: filters.assetType,
    category: filters.category,
    warranty: patch.warranty,
    loan: patch.loan,
  });
}

function CategoryShare({
  summary,
  filters,
}: {
  summary: AssetRegisterSummary;
  filters: Filters;
}) {
  const ranked = summary.categoryCounts;
  if (ranked.length === 0 || summary.totalCount <= 0) return null;

  const top = ranked.slice(0, 4);
  const otherCount = ranked.slice(4).reduce((sum, row) => sum + row.count, 0);
  const segments = [
    ...top.map((row, index) => ({
      key: row.category,
      label: labelAssetEnum(row.category),
      count: row.count,
      color: CHART_COLORS[index % CHART_COLORS.length],
      href: buildListFilterUrl("/assets", {
        query: filters.query,
        status: filters.status,
        assetType: filters.assetType,
        category: row.category,
        warranty: filters.warranty,
        loan: filters.loan,
        attention: filters.attention,
      }),
    })),
    ...(otherCount > 0
      ? [
          {
            key: "other",
            label: "Other",
            count: otherCount,
            color: "var(--muted-foreground)",
            href: null as string | null,
          },
        ]
      : []),
  ];

  const total = segments.reduce((sum, segment) => sum + segment.count, 0);
  const radius = 15.5;
  const circumference = 2 * Math.PI * radius;
  let elapsed = 0;

  return (
    <HubPanel aria-labelledby="assets-by-category">
      <SectionHeading id="assets-by-category">Assets by category</SectionHeading>
      <div className="mt-4 flex items-center gap-4">
        <svg
          viewBox="0 0 42 42"
          className="size-24 shrink-0"
          aria-hidden
        >
          <circle
            cx="21"
            cy="21"
            r={radius}
            fill="none"
            stroke="var(--border)"
            strokeWidth="5"
          />
          {segments.map((segment, index) => {
            const length = (segment.count / total) * circumference;
            const node = (
              <circle
                key={segment.key}
                cx="21"
                cy="21"
                r={radius}
                fill="none"
                stroke={segment.color}
                strokeWidth="5"
                strokeDasharray={`${length} ${circumference - length}`}
                strokeDashoffset={-elapsed}
                transform="rotate(-90 21 21)"
                className="nx-viz-fade"
                style={{ "--i": index } as CSSProperties}
              />
            );
            elapsed += length;
            return node;
          })}
          <text
            x="21"
            y="22"
            textAnchor="middle"
            fill="currentColor"
            fontSize="7"
            fontWeight="600"
          >
            {summary.totalCount}
          </text>
        </svg>
        <ul className="min-w-0 flex-1 space-y-1.5 text-sm">
          {segments.map((segment) => {
            const share = Math.round((segment.count / total) * 100);
            const body = (
              <>
                <span
                  className="size-2 shrink-0"
                  style={{ background: segment.color }}
                  aria-hidden
                />
                <span className="min-w-0 flex-1 truncate">{segment.label}</span>
                <span className="tabular-nums text-muted-foreground">
                  {segment.count}
                  <span className="sr-only"> assets, </span>
                  <span aria-hidden> · {share}%</span>
                </span>
              </>
            );
            return (
              <li key={segment.key}>
                {segment.href ? (
                  <Link
                    href={segment.href}
                    aria-current={
                      filters.category === segment.key ? "page" : undefined
                    }
                    className="flex min-w-0 items-center gap-2 hover:underline"
                  >
                    {body}
                  </Link>
                ) : (
                  <span className="flex min-w-0 items-center gap-2">{body}</span>
                )}
              </li>
            );
          })}
        </ul>
      </div>
    </HubPanel>
  );
}

function RecentActivity({ rows }: { rows: AssetRecentAssignment[] }) {
  if (rows.length === 0) return null;

  return (
    <HubPanel aria-labelledby="asset-recent-activity">
      <SectionHeading id="asset-recent-activity">Recent activity</SectionHeading>
      <ul className="mt-3 divide-y divide-border/70">
        {rows.map((row) => (
          <li key={row.id} className="py-2.5">
            <Link
              href={`/assets/${row.assetId}`}
              className="block min-w-0 hover:underline"
            >
              <span className="block text-sm font-medium">Assigned</span>
              <span className="mt-0.5 block text-xs text-muted-foreground">
                {row.assetNumber}
                {row.custodian ? ` · ${row.custodian}` : ""}
              </span>
              <time
                dateTime={row.assignedAt}
                className="mt-0.5 block text-xs text-muted-foreground"
              >
                {formatDisplayDateTime(row.assignedAt)}
              </time>
            </Link>
          </li>
        ))}
      </ul>
    </HubPanel>
  );
}

/**
 * Advanced-only register context. Every count is a stored aggregate.
 * Panels with nothing to show are omitted.
 */
export function AssetRegisterAside({
  summary,
  attention,
  filters,
}: {
  summary: AssetRegisterSummary;
  attention: AssetAttentionMetrics;
  filters: Filters;
}) {
  const buckets = [
    summary.warrantyExpiredCount > 0
      ? {
          key: "expired",
          label: "Warranties expired",
          count: summary.warrantyExpiredCount,
          href: bucketHref(filters, { warranty: "expired" }),
          active: filters.warranty === "expired" && !filters.attention,
        }
      : null,
    attention.warrantyWithin90Count > 0
      ? {
          key: "soon",
          label: "Warranties expiring (≤ 90 days)",
          count: attention.warrantyWithin90Count,
          href: bucketHref(filters, { warranty: "90" }),
          active: filters.warranty === "90" && !filters.attention,
        }
      : null,
    attention.overdueLoanCount > 0
      ? {
          key: "overdue",
          label: "Overdue returns",
          count: attention.overdueLoanCount,
          href: bucketHref(filters, { loan: "overdue" }),
          active: filters.loan === "overdue" && !filters.attention,
        }
      : null,
  ].filter((bucket): bucket is NonNullable<typeof bucket> => bucket != null);

  const hasCategories = summary.categoryCounts.length > 0;
  const hasActivity = summary.recentAssignments.length > 0;
  if (buckets.length === 0 && !hasCategories && !hasActivity) return null;

  return (
    <div className="flex min-w-0 flex-col gap-4">
      {buckets.length > 0 ? (
        <HubPanel aria-labelledby="assets-needs-attention">
          <SectionHeading id="assets-needs-attention">
            Needs attention ({summary.attentionRequiredCount})
          </SectionHeading>
          {buckets.reduce((sum, bucket) => sum + bucket.count, 0) >
          summary.attentionRequiredCount ? (
            <p className="mt-1 text-xs text-muted-foreground">
              One asset can match more than one row.{" "}
              {summary.attentionRequiredCount} distinct.
            </p>
          ) : null}
          <ul className="mt-3 divide-y divide-border/70">
            {buckets.map((bucket) => (
              <li key={bucket.key}>
                <Link
                  href={bucket.href}
                  aria-current={bucket.active ? "page" : undefined}
                  className="flex items-center justify-between gap-3 py-2.5 text-sm hover:underline"
                >
                  <span className="min-w-0">{bucket.label}</span>
                  <span className="font-semibold tabular-nums">{bucket.count}</span>
                </Link>
              </li>
            ))}
          </ul>
        </HubPanel>
      ) : null}
      <CategoryShare summary={summary} filters={filters} />
      <RecentActivity rows={summary.recentAssignments} />
    </div>
  );
}

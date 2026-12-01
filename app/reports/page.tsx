import type { Metadata } from "next";

import {
  ReportsHub,
  type ReportsHubParams,
} from "@/src/modules/reports/components/reports-hub";
import { requireReportsHubAccess } from "@/src/modules/reports/data/require-reports-access";

export const metadata: Metadata = {
  title: "Reports",
};

export const dynamic = "force-dynamic";

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [capabilities, raw] = await Promise.all([
    requireReportsHubAccess(),
    searchParams,
  ]);
  const params: ReportsHubParams = {
    query: first(raw.query),
    category: first(raw.category),
    sort: first(raw.sort),
    order: first(raw.order),
  };

  return <ReportsHub capabilities={capabilities} params={params} />;
}

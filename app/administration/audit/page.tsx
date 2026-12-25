import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { AuditTrail } from "@/src/modules/admin/components/audit-trail";
import {
  getAuditEvents,
  type AuditFilters,
} from "@/src/modules/admin/data/get-audit-events";
import { canExportAuditTrail } from "@/src/modules/auth/lib/capability-check";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";

export const metadata: Metadata = {
  title: "Audit trail",
};

export const dynamic = "force-dynamic";

type SearchParams = Promise<{
  query?: string;
  moduleKey?: string;
  action?: string;
  entityType?: string;
  dateFrom?: string;
  dateTo?: string;
  page?: string;
}>;

export default async function AuditPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const access = await getUserCapabilities();
  if (!access) redirect("/login");
  if (!access.can("administration.view") || !access.can("audit.view")) notFound();
  const params = await searchParams;

  const filters: AuditFilters = {
    query: params.query,
    moduleKey: params.moduleKey,
    action: params.action,
    entityType: params.entityType,
    dateFrom: params.dateFrom,
    dateTo: params.dateTo,
    page: params.page ? Number(params.page) : 1,
  };

  const [data, capabilities] = await Promise.all([
    getAuditEvents(filters),
    getUserCapabilities(),
  ]);

  return (
    <AuditTrail
      data={data}
      currentFilters={filters}
      canExport={canExportAuditTrail(capabilities?.permissions ?? [])}
    />
  );
}

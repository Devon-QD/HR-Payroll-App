import { prisma } from "@/lib/prisma";
import { getAuditOrganizationScope } from "@/src/modules/admin/data/audit-organization-scope";

import {
  getAuditEvents,
  type AuditFilters,
  type AuditTrailData,
} from "@/src/modules/admin/data/get-audit-events";
import { isUncertainBankExport, UNCERTAIN_EXPORT_NOTE } from "@/src/lib/uncertain-export";
import { auditPayAccess, hidePayInAuditRow, searchableDescriptionWhere } from "@/src/modules/admin/lib/audit-pay-privacy";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { resolveAuditLabels } from "@/src/modules/admin/data/resolve-audit-labels";
import { actorDisplayName, actorNameSelect } from "@/src/lib/actor-name";
import {
  formatAuditAction,
  formatAuditEntityType,
  formatAuditModule,
} from "@/src/lib/audit-display";

export { type AuditFilters, type AuditTrailData };

const EXPORT_LIMIT = 5000;

function parseStartDate(value?: string): Date | undefined {
  if (!value) {
    return undefined;
  }
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

function parseEndDate(value?: string): Date | undefined {
  if (!value) {
    return undefined;
  }
  const date = new Date(`${value}T23:59:59.999Z`);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

/** Fetch audit events for CSV export (same filters as the audit trail page). */
export async function getAuditEventsForExport(
  filters: AuditFilters,
): Promise<{
  headers: string[];
  rows: string[][];
}> {
  // Own organisation only; rows with no organisation for system administrators.
  const orgScope = await getAuditOrganizationScope();
  const capabilities = await getUserCapabilities();
  const payAccess = auditPayAccess((code) => capabilities?.can(code) ?? false);

  const query = filters.query?.trim();
  const dateFrom = parseStartDate(filters.dateFrom);
  const dateTo = parseEndDate(filters.dateTo);

  const queryScope = query
    ? {
        OR: [
          searchableDescriptionWhere(query, payAccess),
          { action: { contains: query, mode: "insensitive" as const } },
          { entityType: { contains: query, mode: "insensitive" as const } },
          { entityId: { contains: query, mode: "insensitive" as const } },
          {
            user: {
              is: {
                OR: [
                  { email: { contains: query, mode: "insensitive" as const } },
                  {
                    firstName: { contains: query, mode: "insensitive" as const },
                  },
                  {
                    lastName: { contains: query, mode: "insensitive" as const },
                  },
                ],
              },
            },
          },
        ],
      }
    : null;

  const where = {
    AND: [
      orgScope,
      ...(filters.moduleKey ? [{ moduleKey: filters.moduleKey }] : []),
      ...(filters.action ? [{ action: filters.action }] : []),
      ...(filters.entityType ? [{ entityType: filters.entityType }] : []),
      ...(dateFrom || dateTo
        ? [
            {
              createdAt: {
                ...(dateFrom ? { gte: dateFrom } : {}),
                ...(dateTo ? { lte: dateTo } : {}),
              },
            },
          ]
        : []),
      ...(queryScope ? [queryScope] : []),
    ],
  };

  const rawEvents = await prisma.auditEvent.findMany({
    where,
    orderBy: { createdAt: "desc" },
    take: EXPORT_LIMIT,
    select: {
      id: true,
      moduleKey: true,
      action: true,
      entityType: true,
      entityId: true,
      description: true,
      newValues: true,
      ipAddress: true,
      correlationId: true,
      createdAt: true,
      user: {
        select: {
          email: true,
          ...actorNameSelect,
        },
      },
    },
  });

  const events = rawEvents.map((event) => hidePayInAuditRow(event, payAccess));

  const labelsMap = await resolveAuditLabels({
    entityRefs: events
      .filter((event) => event.entityId)
      .map((event) => ({
        entityType: event.entityType,
        entityId: event.entityId as string,
      })),
    changeValues: [],
  });

  const headers = [
    "Timestamp (UTC)",
    "User",
    "Email",
    "Module",
    "Action",
    "Entity type",
    "Entity",
    "Description",
    "IP address",
    "Correlation ID",
  ];

  const rows = events.map((event) => {
    const entityLabel =
      event.entityId != null
        ? (labelsMap.get(event.entityId) ?? event.entityId)
        : "";

    const userName = event.user ? actorDisplayName(event.user) : "";

    return [
      event.createdAt.toISOString(),
      userName,
      event.user?.email ?? "",
      formatAuditModule(event.moduleKey),
      formatAuditAction(event.action),
      formatAuditEntityType(event.entityType),
      entityLabel,
      [event.description, isUncertainBankExport(event) ? UNCERTAIN_EXPORT_NOTE : null]
        .filter(Boolean)
        .join(" "),
      event.ipAddress ?? "",
      event.correlationId ?? "",
    ];
  });

  return { headers, rows };
}

export async function getAuditTrailReportData(
  filters: AuditFilters,
): Promise<AuditTrailData> {
  return getAuditEvents(filters);
}

import { getCurrentUser } from "@/src/modules/auth/data/get-current-user";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { getAnnouncementForManager } from "@/src/modules/communication/announcements/data/get-announcements";
import { csvCell } from "@/src/modules/communication/announcements/lib/announcement-rules";
import { formatDisplayDateTime } from "@/src/lib/format";
import { prisma } from "@/lib/prisma";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";

export const dynamic = "force-dynamic";

/** Acknowledgement status per recipient, as CSV (announcements.manage). */
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const user = await getCurrentUser();
  const capabilities = await getUserCapabilities();
  if (!user?.isActive || !capabilities?.can("announcements.manage")) {
    return new Response("Not found", { status: 404 });
  }
  const a = await getAnnouncementForManager(id, user.organizationId);
  if (!a) return new Response("Not found", { status: 404 });

  const header = ["Name", "Department", "Opened", "Acknowledged", "Acknowledged version", "Acknowledged at"];
  const lines = [
    header.join(","),
    ...a.tracking.rows.map((r) =>
      [
        csvCell(r.name),
        csvCell(r.department ?? ""),
        r.opened ? "Yes" : "No",
        r.acknowledged ? "Yes" : "No",
        csvCell(r.acknowledgedVersion ?? ""),
        csvCell(r.acknowledgedAt ? formatDisplayDateTime(r.acknowledgedAt) : ""),
      ].join(","),
    ),
  ];
  await recordAuditEvent(prisma, {
    ...(await getAuditRequestMetadata()),
    userId: user.id,
    organizationId: user.organizationId,
    moduleKey: "announcements",
    action: "EXPORT",
    entityType: "Announcement",
    entityId: id,
    description: `Acknowledgement list exported (${a.tracking.rows.length} rows)`,
  });
  const slug = a.draft.title.replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "announcement";
  return new Response(`﻿${lines.join("\r\n")}\r\n`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${slug}-acknowledgements.csv"`,
      "Cache-Control": "private, no-store",
    },
  });
}

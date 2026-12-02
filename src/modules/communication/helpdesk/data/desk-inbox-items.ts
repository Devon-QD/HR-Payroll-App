import { DESK_BY_CODE } from "@/src/modules/communication/helpdesk/lib/help-desk-catalogue";
import { REQUESTER_STATUS_LABEL, STATUS_LABEL, STATUS_TONE } from "@/src/modules/communication/helpdesk/lib/help-desk-rules";
import { getDeskViewer, listDeskInboxRows } from "@/src/modules/communication/helpdesk/data/get-help-desk";
import type { InboxItem } from "@/src/modules/communication/inbox/lib/inbox-types";

/**
 * Help-desk tickets as unified-inbox items: To do for the desk team (pool
 * and assigned to me) and for requesters the desk is waiting on; Waiting
 * on others while it is with the desk. Unread = new activity since the
 * person last opened the ticket.
 */
export async function deskInboxItems(): Promise<InboxItem[]> {
  const viewer = await getDeskViewer();
  const rows = await listDeskInboxRows(viewer);
  return rows.map((r) => {
    const requester = r.role === "requester";
    const desk = DESK_BY_CODE[r.desk];
    const tone = STATUS_TONE[r.status] === "default" ? "info" : STATUS_TONE[r.status];
    return {
      key: `desk:${r.id}`,
      type: "desk" as const,
      tab: r.tab,
      title: requester ? `Your request · ${r.subject}` : `${desk.short} desk · ${r.subject}`,
      subtitle: requester
        ? `${r.number} · ${desk.label}${r.assigneeName ? ` · ${r.assigneeName}` : ""}`
        : `${r.number} · ${r.requesterName}${r.assigneeUserId ? "" : " · unassigned"}`,
      at: r.lastActivityAt,
      href: r.href,
      urgency: r.progress?.overdue || r.priority === "URGENT" ? ("high" as const) : r.tab === "todo" ? ("medium" as const) : ("low" as const),
      badge: r.confidential
        ? { label: "Restricted", tone: "destructive" as const }
        : r.withdrawn
          ? { label: "Withdrawn", tone: "secondary" as const }
          : r.progress?.overdue && !requester
          ? { label: "Overdue", tone: "warning" as const }
          : { label: requester ? REQUESTER_STATUS_LABEL[r.status] : STATUS_LABEL[r.status], tone: tone as "info" | "warning" | "success" | "secondary" },
      unread: r.unread,
      canMarkDone: false,
      ref: { ticketId: r.id, desk: r.desk, role: r.role },
    };
  });
}

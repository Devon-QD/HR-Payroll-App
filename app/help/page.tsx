import type { Metadata } from "next";
import Link from "next/link";
import { Headset, Lock, Plus } from "lucide-react";

import { Button } from "@/components/ui/button";
import { CollectionTemplate, DataTable } from "@/src/components/app/collection";
import { EmptyState } from "@/src/components/app/states/states";
import { HelpDeskNotForBoard } from "@/src/modules/communication/helpdesk/components/board-notice";
import { TargetMeter, TicketStatusBadge } from "@/src/modules/communication/helpdesk/components/ticket-parts";
import { DeleteRequestButton } from "@/src/modules/communication/helpdesk/components/ticket-client";
import { getDeskViewer, listMyRequests } from "@/src/modules/communication/helpdesk/data/get-help-desk";
import { DESK_BY_CODE } from "@/src/modules/communication/helpdesk/lib/help-desk-catalogue";
import { whenLabel } from "@/src/modules/communication/inbox/components/inbox-list";

export const metadata: Metadata = {
  title: "My requests",
};

export const dynamic = "force-dynamic";

export default async function MyRequestsPage({ searchParams }: { searchParams: Promise<{ deleted?: string }> }) {
  const [viewer, params] = await Promise.all([getDeskViewer(), searchParams]);
  const deleted = params.deleted && /^[A-Z]+-\d{4}-\d{4}$/.test(params.deleted) ? params.deleted : null;
  if (viewer.isBoard) return <HelpDeskNotForBoard />;
  const rows = await listMyRequests(viewer);
  const handlesADesk = viewer.desks.length > 0 || viewer.isConfidentialHandler;

  return (
    <CollectionTemplate
      title="My requests"
      description="Ask HR, Accounts or Assets. Every request is tracked, with a response-time target."
      actions={
        <div className="flex flex-wrap gap-2">
          {handlesADesk ? (
            <Button nativeButton={false} variant="outline" size="sm" render={<Link href="/desk" />}>
              <Headset />
              Help desk queue
            </Button>
          ) : null}
          <Button nativeButton={false} size="sm" render={<Link href="/help/new" />}>
            <Plus />
            Contact HR / Accounts / Assets
          </Button>
        </div>
      }
      above={
        deleted ? (
          <p className="rounded-xl border border-success/40 bg-success-bg px-4 py-3 text-sm text-foreground" role="status" data-testid="request-deleted">
            Request {deleted} was deleted, with its messages and notifications.
          </p>
        ) : null
      }
      summary={`${rows.length} request${rows.length === 1 ? "" : "s"}`}
    >
      <DataTable
        caption="My requests"
        rows={rows}
        getRowId={(row) => row.id}
        rowHref={(row) => `/help/${row.id}`}
        rowLabel={(row) => `Open ${row.number}`}
        url={{ basePath: "/help", params: {} }}
        empty={
          <EmptyState
            icon={Headset}
            title="No requests yet"
            description="Need a letter, have a payslip question or a broken laptop? Ask the right desk here."
            action={
              <Button nativeButton={false} size="sm" render={<Link href="/help/new" />}>
                <Plus />
                New request
              </Button>
            }
          />
        }
        columns={[
          {
            id: "subject",
            header: "Request",
            card: "title",
            cell: (row) => (
              <div className="min-w-0" data-testid="my-request-row" data-ticket-id={row.id}>
                <p className={row.unread ? "font-semibold" : "font-medium"}>
                  {row.unread ? <span className="mr-1.5 inline-block size-2 rounded-full bg-primary align-middle" aria-label="Unread" /> : null}
                  {row.subject}
                </p>
                <p className="flex items-center gap-1 text-xs text-muted-foreground">
                  {row.confidential ? <Lock className="size-3" aria-hidden /> : null}
                  {row.number} · {DESK_BY_CODE[row.desk].short} · {row.categoryLabel}
                </p>
              </div>
            ),
          },
          {
            id: "status",
            header: "Status",
            card: "badges",
            cell: (row) => <TicketStatusBadge status={row.status} requester withdrawn={row.withdrawn} />,
          },
          {
            id: "target",
            header: "Response time",
            hideBelow: "md",
            card: "hidden",
            cell: (row) =>
              row.progress ? (
                <div className="w-44">
                  <TargetMeter progress={row.progress} compact label="Resolution target" />
                </div>
              ) : (
                <span className="text-xs text-muted-foreground">—</span>
              ),
          },
          {
            id: "actions",
            header: <span className="sr-only">Actions</span>,
            label: "Actions",
            interactive: true,
            align: "end",
            card: "field",
            cell: (row) =>
              row.canDelete ? <DeleteRequestButton ticketId={row.id} number={row.number} size="sm" /> : null,
          },
          {
            id: "updated",
            header: "Last update",
            align: "end",
            nowrap: true,
            card: "field",
            cell: (row) => <span className="text-sm text-muted-foreground tabular-nums">{whenLabel(row.lastActivityAt)}</span>,
          },
        ]}
      />
    </CollectionTemplate>
  );
}

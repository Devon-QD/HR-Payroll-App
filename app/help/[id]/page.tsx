import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { PageShell } from "@/src/components/layout/page-shell";
import { NotFoundState } from "@/src/components/app/states/states";
import { HelpDeskNotForBoard } from "@/src/modules/communication/helpdesk/components/board-notice";
import { TicketDetailView } from "@/src/modules/communication/helpdesk/components/ticket-detail-view";
import { getDeskViewer, getTicketDetail } from "@/src/modules/communication/helpdesk/data/get-help-desk";

export const metadata: Metadata = {
  title: "Request",
};

export const dynamic = "force-dynamic";

export default async function HelpRequestPage({ params }: { params: Promise<{ id: string }> }) {
  const [{ id }, viewer] = await Promise.all([params, getDeskViewer()]);
  if (viewer.isBoard) return <HelpDeskNotForBoard />;
  const ticket = await getTicketDetail(viewer, id);
  if (!ticket) {
    return (
      <NotFoundState
        title="Request not found"
        description="This request doesn't exist, or you can't open it."
        homeHref="/help"
        homeLabel="My requests"
      />
    );
  }
  // Desk handlers work on tickets from the desk view.
  if (!ticket.access.requester) redirect(`/desk?desk=${ticket.desk}&ticket=${ticket.id}`);
  return (
    <PageShell size="lg">
      <TicketDetailView t={ticket} viewer={viewer} />
    </PageShell>
  );
}

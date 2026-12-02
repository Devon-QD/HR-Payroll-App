import type { Metadata } from "next";

import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { HelpDeskNotForBoard } from "@/src/modules/communication/helpdesk/components/board-notice";
import { NewRequestForm } from "@/src/modules/communication/helpdesk/components/new-request-form";
import { getDeskViewer } from "@/src/modules/communication/helpdesk/data/get-help-desk";
import { DESK_CATEGORIES, parseDesk } from "@/src/modules/communication/helpdesk/lib/help-desk-catalogue";
import { targetsFor } from "@/src/modules/communication/helpdesk/lib/help-desk-rules";
import {
  loadConfidentialHandlers,
  loadHelpDeskSettings,
} from "@/src/modules/communication/helpdesk/services/help-desk-directory";

export const metadata: Metadata = {
  title: "Contact HR, Accounts or Assets",
};

export const dynamic = "force-dynamic";

function days(n: number) {
  return `${n} working day${n === 1 ? "" : "s"}`;
}

export default async function NewHelpRequestPage({ searchParams }: { searchParams: Promise<{ desk?: string }> }) {
  const [params, viewer] = await Promise.all([searchParams, getDeskViewer()]);
  if (viewer.isBoard) return <HelpDeskNotForBoard />;
  const settings = await loadHelpDeskSettings(viewer.organizationId);
  const handlers = (await loadConfidentialHandlers(viewer.organizationId, settings)).filter((h) => h.id !== viewer.userId);
  const targets = Object.fromEntries(
    DESK_CATEGORIES.map((c) => {
      const t = targetsFor(c, settings);
      return [c.code, `First reply within ${days(t.firstReplyDays)} · resolved within ${days(t.resolutionDays)}`];
    }),
  );

  return (
    <PageShell size="md">
      <PageHeader
        title="Contact HR, Accounts or Assets"
        description="Your request is tracked until it is resolved. You will see replies under My requests and in your inbox."
      />
      <div className="rounded-2xl border border-border bg-card p-5 shadow-xs sm:p-6">
        <NewRequestForm
          initialDesk={parseDesk(params.desk) ?? "HR"}
          confidentialHandlers={handlers.map((h) => ({ id: h.id, name: h.name }))}
          targets={targets}
        />
      </div>
    </PageShell>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { notFound } from "next/navigation";

import { NewRequestForm } from "@/src/modules/communication/helpdesk/components/new-request-form";
import { getDeskViewer } from "@/src/modules/communication/helpdesk/data/get-help-desk";
import { DESK_CATEGORIES, parseDesk } from "@/src/modules/communication/helpdesk/lib/help-desk-catalogue";
import { targetsFor } from "@/src/modules/communication/helpdesk/lib/help-desk-rules";
import {
  loadConfidentialHandlers,
  loadHelpDeskSettings,
} from "@/src/modules/communication/helpdesk/services/help-desk-directory";

export const metadata: Metadata = {
  title: "Request help",
};

export const dynamic = "force-dynamic";

function days(n: number) {
  return `${n} working day${n === 1 ? "" : "s"}`;
}

/** New → Request help from HR / Accounts / Assets (Board members: 404 — the desks are for staff). */
export default async function NewRequestPage({ searchParams }: { searchParams: Promise<{ desk?: string; category?: string }> }) {
  const [params, viewer] = await Promise.all([searchParams, getDeskViewer()]);
  if (viewer.isBoard) notFound();
  const settings = await loadHelpDeskSettings(viewer.organizationId);
  const handlers = (await loadConfidentialHandlers(viewer.organizationId, settings)).filter((h) => h.id !== viewer.userId);
  const targets = Object.fromEntries(
    DESK_CATEGORIES.map((c) => {
      const t = targetsFor(c, settings);
      return [c.code, `First reply within ${days(t.firstReplyDays)} · resolved within ${days(t.resolutionDays)}`];
    }),
  );

  return (
    <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6" data-testid="new-request-pane">
      <Link href="/messages" className="mb-3 inline-flex items-center gap-1 text-sm font-medium text-primary lg:hidden">
        <ChevronLeft className="size-4" aria-hidden />
        Messages
      </Link>
      <div className="mx-auto max-w-2xl space-y-4">
        <div>
          <h2 className="font-heading text-xl font-semibold text-heading">Request help</h2>
          <p className="text-sm text-muted-foreground">
            Your request is tracked until it is resolved, with a response-time target. Replies appear here in Messages.
          </p>
        </div>
        <div className="rounded-2xl border border-border bg-card p-5 shadow-xs sm:p-6">
          <NewRequestForm
            key={`${parseDesk(params.desk) ?? "HR"}-${params.category ?? ""}`}
            initialDesk={parseDesk(params.desk) ?? "HR"}
            initialCategory={params.category ?? null}
            confidentialHandlers={handlers.map((h) => ({ id: h.id, name: h.name }))}
            targets={targets}
          />
        </div>
      </div>
    </div>
  );
}

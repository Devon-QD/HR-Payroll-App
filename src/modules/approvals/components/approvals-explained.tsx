import Link from "next/link";
import { ChevronRight } from "lucide-react";

import type { ApprovalArea } from "@/src/modules/approvals/lib/approval-areas";

/** "Which page do I need?": each approvals page as the question it answers. */
export function ApprovalsExplained({ areas, leaveInStudio }: { areas: ApprovalArea[]; leaveInStudio: boolean }) {
  if (areas.length < 2) return null;
  return (
    <section aria-labelledby="approvals-explained" className="space-y-3 rounded-xl border border-border bg-card p-5 shadow-card" data-testid="approvals-explained">
      <div className="max-w-3xl space-y-1">
        <h2 id="approvals-explained" className="text-base font-semibold text-heading">What do you want to do?</h2>
        <p className="text-sm text-muted-foreground">
          An approval goes through steps, and each step has a person.{" "}
          {leaveInStudio
            ? "New leave follows the published workflows in Workflow Studio. The steps for everything else are in the list below."
            : "The steps for each kind of request are in the list below. Workflow Studio is not switched on for leave yet."}
        </p>
      </div>
      <ul className="grid gap-2 md:grid-cols-2">
        {areas.map((area) => {
          const here = area.href === "/settings/approvals";
          return (
            <li key={area.href}>
              <Link
                href={here ? "#approval-routes" : area.href}
                className="flex h-full items-start gap-3 rounded-lg border border-border p-3 outline-none hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring/40"
              >
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium text-heading">{area.question}</span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">{area.answer}</span>
                  <span className="mt-1 block text-xs font-medium text-primary">{here ? "On this page" : area.label}</span>
                </span>
                <ChevronRight className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

import Link from "next/link";
import { Briefcase, LifeBuoy, Package, Wallet } from "lucide-react";

import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/src/modules/auth/data/get-current-user";

const LINKS = [
  { desk: "HR", label: "HR", icon: Briefcase },
  { desk: "ACCOUNTS", label: "Accounts", icon: Wallet },
  { desk: "ASSETS", label: "Assets", icon: Package },
] as const;

/**
 * "Contact HR / Accounts / Assets" card (dashboard and My Profile). Not
 * shown to Board members: they are payroll-only.
 */
export async function ContactHelpCard() {
  const user = await getCurrentUser();
  if (!user?.isActive || user.employee?.workforceCategory === "BOARD") return null;
  const open = await prisma.helpDeskTicket
    .count({ where: { requesterUserId: user.id, status: { in: ["OPEN", "IN_PROGRESS", "WAITING_ON_STAFF", "RESOLVED"] } } })
    .catch(() => 0);

  return (
    <section className="rounded-xl border bg-card p-4 shadow-card sm:p-6" aria-labelledby="contact-help" data-testid="contact-help-card">
      <div className="flex items-center justify-between gap-2">
        <h2 id="contact-help" className="inline-flex items-center gap-2 text-base font-semibold text-heading">
          <LifeBuoy className="size-4 text-primary" aria-hidden />
          Need help?
        </h2>
        <Link href="/messages?filter=mine" className="text-sm font-medium text-primary underline-offset-4 hover:underline">
          My requests{open > 0 ? ` · ${open} open` : ""} →
        </Link>
      </div>
      <p className="mt-1 text-sm text-muted-foreground">Ask a desk. Every request is tracked until it is resolved.</p>
      <div className="mt-3 grid grid-cols-3 gap-2">
        {LINKS.map(({ desk, label, icon: Icon }) => (
          <Link
            key={desk}
            href={`/messages/r/new?desk=${desk}`}
            className="flex flex-col items-center gap-1 rounded-lg border border-border px-2 py-2.5 text-center text-sm font-medium text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-[var(--focus-ring)]"
          >
            <Icon className="size-4 text-primary" aria-hidden />
            <span>
              <span className="sr-only">Contact </span>
              {label}
            </span>
          </Link>
        ))}
      </div>
    </section>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft } from "lucide-react";

import { BreadcrumbRecordName } from "@/src/components/layout/breadcrumb-label-overrides";
import { PageShell } from "@/src/components/layout/page-shell";
import { formatDisplayDate } from "@/src/lib/format";
import { todayIsoDate } from "@/src/lib/today";
import { RenewMyDocument } from "@/src/modules/hr/components/renew-my-document";
import { getOwnDocumentToRenew } from "@/src/modules/hr/data/get-expiring-documents";
import { requireAuthenticatedCapabilities } from "@/src/modules/hr/data/require-people-access";
import { documentInSentence, isDocumentKind, renewHref, runsOut } from "@/src/modules/hr/lib/document-expiry";

export const metadata: Metadata = { title: "Add your new copy" };
export const dynamic = "force-dynamic";

/** Where a reminder leads the person: one document, and what the new one says. */
export default async function RenewMyDocumentPage({ params }: { params: Promise<{ kind: string; id: string }> }) {
  const capabilities = await requireAuthenticatedCapabilities();
  const { kind, id } = await params;
  if (!capabilities.can("people.profile.view_own") || !capabilities.employeeId || !isDocumentKind(kind)) notFound();
  const document = await getOwnDocumentToRenew(capabilities.employeeId, kind, id);
  if (!document) notFound();
  const name = documentInSentence(document.name);
  const day = document.expiryDate
    ? `${new Date(`${document.expiryDate}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "long", timeZone: "UTC" })} ${formatDisplayDate(document.expiryDate)}`
    : null;
  return (
    <PageShell className="max-w-2xl">
      <BreadcrumbRecordName href={renewHref(kind, id)} name={document.name} />
      <Link href="/notifications" className="inline-flex min-h-11 items-center gap-1 self-start text-sm text-muted-foreground hover:text-foreground">
        <ChevronLeft className="size-4" aria-hidden />
        To do
      </Link>
      <RenewMyDocument
        document={{ kind, id, name, number: document.number, replaced: document.replaced }}
        today={todayIsoDate()}
        title={document.daysLeft === null ? `Your ${name}` : `Your ${name} ${runsOut(document.daysLeft)}`}
        intro={`${day ? `${day}. ` : ""}Add the new one when you have it. You don't need to ask HR.`}
      />
    </PageShell>
  );
}

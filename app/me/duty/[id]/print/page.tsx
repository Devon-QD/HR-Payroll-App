import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { DocumentBrandFooter } from "@/src/components/brand/document-brand-footer";
import { formatDisplayDate, formatDisplayDateTime } from "@/src/lib/format";
import { getApplicationChrome } from "@/src/modules/admin/data/get-application-chrome";
import { requireSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { getOrganizationProfile } from "@/src/modules/admin/data/get-organization-profile";
import { getDutyPage } from "@/src/modules/hr/data/get-duty-sign-offs";
import { requireAuthenticatedCapabilities } from "@/src/modules/hr/data/require-people-access";
import { DUTY_TITLE, dutyDeclaration } from "@/src/modules/hr/lib/duty-sign-off";
import { DocumentPrintToolbar } from "@/src/modules/registry/components/document-print-toolbar";

export const metadata: Metadata = { title: "Duty form" };
export const dynamic = "force-dynamic";

function Signature({ role, name, at }: { role: string; name: string | null; at: string | null }) {
  return (
    <div className="space-y-1 text-xs">
      <p className="min-h-5 text-sm font-medium">{name}</p>
      <div className="border-t border-foreground pt-1">{role}<span className="float-right">{at ? formatDisplayDateTime(at) : "Date"}</span></div>
    </div>
  );
}

/** Signed in the app, or blank to be signed by hand. */
export default async function DutyPrintPage({ params }: { params: Promise<{ id: string }> }) {
  const viewer = await requireAuthenticatedCapabilities();
  const { id } = await params;
  const [page, chrome, organization] = await Promise.all([getDutyPage(await requireSessionOrganizationId(), id, viewer), getApplicationChrome(), getOrganizationProfile()]);
  if (!page) notFound();
  const { details, employee, supervisor } = page;
  const inApp = !page.onPaper;
  const facts: [string, string][] = [
    ["Name", `${details.name} (${details.employeeNumber})`], ["Position", details.position ?? "Not recorded"], ["Department", details.department ?? "Not recorded"], ["Supervisor", details.supervisor ?? "Not recorded"],
    [page.kind === "LEAVE" ? "Leave" : "Contract", `${details.about}, ${formatDisplayDate(details.from)} to ${details.to ? formatDisplayDate(details.to) : "no end date"}`], ["Expected at work", formatDisplayDate(page.expectedOn)],
  ];
  return (
    <div data-print-document className="min-h-screen bg-muted/40 print:bg-card">
      <DocumentPrintToolbar closeHref={`/me/duty/${page.id}`} blocked={false} />
      <article className="mx-auto max-w-[210mm] space-y-6 bg-card p-10 text-sm text-foreground shadow-sm print:p-0 print:shadow-none" data-testid="duty-print">
        <header className="flex items-start justify-between gap-6 border-b border-border pb-4">
          <div>
            <p className="text-xs tracking-wide text-muted-foreground uppercase">{organization?.name} · Confidential</p>
            <h1 className="mt-1 text-xl font-semibold">{DUTY_TITLE[page.kind]}</h1>
            <p className="mt-1 text-xs text-muted-foreground">{page.reference}</p>
          </div>
          {chrome.logoVersion != null ? (
            // eslint-disable-next-line @next/next/no-img-element -- the organisation's own uploaded logo, served by /brand-logo
            <img src={`/brand-logo?v=${chrome.logoVersion}`} alt="" className="h-14 w-auto" />
          ) : null}
        </header>
        {page.cancelled ? <p className="border border-destructive p-3 font-medium text-destructive">Cancelled, {formatDisplayDateTime(page.cancelled.at)}: {page.cancelled.reason}</p> : null}
        <dl className="grid grid-cols-2 gap-x-6 gap-y-3">{facts.map(([label, value]) => <div key={label} className="break-inside-avoid"><dt className="text-xs text-muted-foreground">{label}</dt><dd className="font-medium">{value}</dd></div>)}</dl>
        <section className="space-y-2"><h2 className="text-sm font-semibold">Declaration</h2><p>{dutyDeclaration(page.kind, details, supervisor?.day ?? employee?.day ?? null, page.recalled != null)}</p></section>
        <section className="grid grid-cols-2 gap-x-8 gap-y-10 pt-10 break-inside-avoid">
          <Signature role="Employee" name={inApp ? (employee?.name ?? null) : null} at={inApp ? (employee?.at ?? null) : null} />
          <Signature role="Supervisor" name={inApp ? (supervisor?.name ?? null) : null} at={inApp ? (supervisor?.at ?? null) : null} />
        </section>
        {page.onPaper ? <p className="text-xs text-muted-foreground">Signed on paper. Recorded by {supervisor?.recordedBy ?? "HR"}, {formatDisplayDateTime(supervisor?.at)}.</p> : employee ? <p className="text-xs text-muted-foreground">Signed in the app while logged in.</p> : null}
        <DocumentBrandFooter />
      </article>
    </div>
  );
}

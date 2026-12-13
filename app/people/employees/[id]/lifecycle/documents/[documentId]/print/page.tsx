import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { DocumentBrandFooter } from "@/src/components/brand/document-brand-footer";
import { formatDisplayDateTime } from "@/src/lib/format";
import { getApplicationChrome } from "@/src/modules/admin/data/get-application-chrome";
import { requireSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { getAssetReach } from "@/src/modules/hr/data/get-asset-reach";
import { requirePeopleManageAccess } from "@/src/modules/hr/data/require-people-access";
import { isDocumentKind, type DocumentSection } from "@/src/modules/hr/lib/lifecycle-documents";
import { buildDocument } from "@/src/modules/hr/services/lifecycle-document-content";
import { readDocument } from "@/src/modules/hr/services/lifecycle-documents";
import { DocumentPrintToolbar } from "@/src/modules/registry/components/document-print-toolbar";

export const metadata: Metadata = { title: "Document" };
export const dynamic = "force-dynamic";

function Facts({ facts }: { facts: [string, string][] }) {
  return (
    <dl className="grid grid-cols-2 gap-x-6 gap-y-2">
      {facts.map(([label, value], i) => <div key={i} className="break-inside-avoid"><dt className="text-xs text-muted-foreground">{label}</dt><dd className="font-medium whitespace-pre-wrap">{value}</dd></div>)}
    </dl>
  );
}

function Section({ section: s }: { section: DocumentSection }) {
  return (
    <section className="space-y-2">
      <h2 className="text-sm font-semibold break-after-avoid">{s.title}</h2>
      {s.text ? <p className="whitespace-pre-wrap">{s.text}</p> : null}
      {s.facts?.length ? <Facts facts={s.facts} /> : null}
      {s.columns ? (
        s.rows?.length ? (
          <table className="w-full border-collapse text-xs">
            <thead><tr className="border-b border-border text-left">{s.columns.map((c) => <th key={c} scope="col" className="py-1.5 pr-3 font-medium">{c}</th>)}</tr></thead>
            <tbody>{s.rows.map((row, i) => <tr key={i} className="border-b border-border/60 align-top break-inside-avoid">{row.map((cell, j) => <td key={j} className="py-1.5 pr-3 whitespace-pre-wrap">{cell}</td>)}</tr>)}</tbody>
          </table>
        ) : <p className="text-muted-foreground">{s.empty ?? "None."}</p>
      ) : null}
    </section>
  );
}

/** One issued document as it was on the day, or a preview of one. */
export default async function LifecycleDocumentPrintPage({ params, searchParams }: { params: Promise<{ id: string; documentId: string }>; searchParams: Promise<{ kind?: string }> }) {
  const viewer = await requirePeopleManageAccess();
  const [{ id, documentId }, { kind }, organizationId, assets, chrome] = await Promise.all([params, searchParams, requireSessionOrganizationId(), getAssetReach(), getApplicationChrome()]);
  const closeHref = `/people/employees/${id}/lifecycle`;
  let found: Awaited<ReturnType<typeof readDocument>> = null;
  let preview: Awaited<ReturnType<typeof buildDocument>> | null = null;
  if (documentId === "preview") {
    if (!isDocumentKind(kind) || viewer.employeeId === id) notFound();
    preview = await buildDocument({ organizationId, employeeId: id, kind, assets: assets?.where ?? null });
  } else found = await readDocument(organizationId, id, documentId, viewer, assets);
  const content = found?.content ?? (preview?.ok ? preview.content : null);
  if (!content && preview && !preview.ok) {
    return (
      <div data-print-document className="min-h-screen bg-muted/40">
        <DocumentPrintToolbar closeHref={closeHref} blocked />
        <p role="alert" className="mx-auto max-w-[210mm] bg-card p-10 text-sm">{preview.message}</p>
      </div>
    );
  }
  if (!content) notFound();
  const issued = found?.issued;
  return (
    <div data-print-document className="min-h-screen bg-muted/40 print:bg-card">
      <DocumentPrintToolbar closeHref={closeHref} blocked={!issued} />
      <article className="mx-auto max-w-[210mm] space-y-6 bg-card p-10 text-sm text-foreground shadow-sm print:p-0 print:shadow-none" data-testid="lifecycle-document-print">
        <header className="flex items-start justify-between gap-6 border-b border-border pb-4">
          <div>
            <p className="text-xs tracking-wide text-muted-foreground uppercase" data-testid="document-organization">{content.organization} · Confidential</p>
            <h1 className="mt-1 text-xl font-semibold">{content.title}</h1>
            <p className="mt-1 text-xs text-muted-foreground">{issued ? `${issued.reference} · issued by ${issued.issuedBy}, ${formatDisplayDateTime(issued.issuedAt)}` : "Not issued"}</p>
          </div>
          {chrome.logoVersion != null ? (
            // eslint-disable-next-line @next/next/no-img-element -- the organisation's own uploaded logo, served by /brand-logo
            <img src={`/brand-logo?v=${chrome.logoVersion}`} alt="" className="h-14 w-auto" />
          ) : null}
        </header>
        {!issued ? <p className="font-medium text-destructive">Preview only. Issue it to give it a number and print it.</p> : null}
        {issued?.cancelled ? <p className="border border-destructive p-3 font-medium text-destructive">Cancelled by {issued.cancelled.by}, {formatDisplayDateTime(issued.cancelled.at)}: {issued.cancelled.reason}</p> : null}
        <Facts facts={content.facts} />
        {content.sections.map((s, i) => <Section key={i} section={s} />)}
        {content.notes.map((n) => <p key={n} className="text-xs text-muted-foreground">{n}</p>)}
        {content.signatures.length ? (
          <section className="grid grid-cols-2 gap-x-8 gap-y-10 pt-8 break-inside-avoid">
            {content.signatures.map((s) => <div key={s} className="border-t border-foreground pt-1 text-xs">{s}<span className="float-right">Date</span></div>)}
          </section>
        ) : null}
        <DocumentBrandFooter />
      </article>
    </div>
  );
}

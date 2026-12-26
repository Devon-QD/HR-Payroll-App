import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { FilePen, Hash, History, ListOrdered, ShieldAlert } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { CalmCard, DetailItem, DetailList } from "@/src/components/record/detail";
import { formatDisplayDate, formatDisplayDateTime } from "@/src/lib/format";
import { PublishDraftPanel, SetNextNumberForm, SuspendSequenceForm } from "@/src/modules/numbering/components/sequence-controls";
import { SequenceForm } from "@/src/modules/numbering/components/sequence-form";
import { getSequenceDetail } from "@/src/modules/numbering/data/get-sequences";
import {
  RESET_POLICY_LABELS,
  SCOPE_LABELS,
  formatLocalDate,
  localDateIn,
  schemeConfigFromRow,
} from "@/src/modules/numbering/lib/numbering-format";
import { requireRegistrySettingsViewer } from "@/src/modules/registry/data/registry-access";
import { RemoveRecordButton } from "@/src/modules/admin/components/remove-record-button";

export const metadata: Metadata = { title: "Numbering sequence" };
export const dynamic = "force-dynamic";

const STATUS_LABEL: Record<string, string> = { DRAFT: "Draft", PUBLISHED: "Published", SUPERSEDED: "Superseded" };

export default async function SequencePage({ params }: { params: Promise<{ id: string }> }) {
  const [viewer, { id }] = await Promise.all([requireRegistrySettingsViewer("numbering"), params]);
  const detail = await getSequenceDetail(viewer.organizationId, id, viewer.timeZone);
  if (!detail) notFound();
  const { sequence, effective, draft, config, periodKey, scopes, issuances, history, issuedCount, typeCode } = detail;
  const now = new Date();
  const scheduled = sequence.schemeVersions.find((version) => version.status === "PUBLISHED" && version.effectiveFrom > now) ?? null;
  const editBase = draft ?? effective;
  const orgScopeLast = scopes.length === 1 ? scopes[0]!.lastValue : null;

  return (
    <PageShell size="lg">
      <PageHeader
        title={sequence.name ?? sequence.sequenceCode}
        description={sequence.description ?? "Official numbering sequence"}
        badge={
          !effective ? (
            <Badge variant="outline">Not published</Badge>
          ) : sequence.isActive ? (
            <Badge variant="info">Active</Badge>
          ) : (
            <Badge variant="destructive">Suspended</Badge>
          )
        }
      />
      <div className="space-y-5">
        <CalmCard icon={Hash} title="Format in use">
          {effective && config ? (
            <DetailList columns={3}>
              <DetailItem label="Pattern" value={<span className="font-mono">{effective.pattern}</span>} />
              <DetailItem label="Version" value={`${effective.versionNumber}, from ${formatDisplayDate(effective.effectiveFrom)}`} />
              <DetailItem label="Restarts" value={RESET_POLICY_LABELS[config.resetPolicy]} />
              <DetailItem label="Counter" value={SCOPE_LABELS[config.scope]} />
              <DetailItem label="Current period" value={periodKey} />
              <DetailItem label="References issued (all versions)" value={String(issuedCount)} />
              <DetailItem
                label="Used by"
                span={2}
                value={
                  sequence.referenceTypes.length > 0
                    ? sequence.referenceTypes.map((type, index) => (
                        <span key={type.id}>
                          {index > 0 ? ", " : ""}
                          <Link href={`/settings/registry/types/${type.id}`} className="hover:underline">
                            {type.name}
                          </Link>
                        </span>
                      ))
                    : "No reference types yet"
                }
              />
            </DetailList>
          ) : (
            <p className="text-sm text-muted-foreground">
              No format has been published yet, so nothing can be issued. Check and publish the draft below.
            </p>
          )}
          {scheduled ? (
            <p className="mt-3 text-sm text-warning-ink">
              Version {scheduled.versionNumber} ({scheduled.pattern}) takes over on {formatDisplayDate(scheduled.effectiveFrom)}.
            </p>
          ) : null}
        </CalmCard>

        {effective && scopes.length > 0 ? (
          <CalmCard icon={ListOrdered} title="Next numbers">
            <div className="overflow-x-auto">
              <table className="phone-cards mb-4 w-full text-sm">
                <thead className="text-left text-xs text-muted-foreground">
                  <tr>
                    <th className="py-2 pr-3 font-medium">Counter</th>
                    <th className="py-2 pr-3 font-medium">Last issued value</th>
                    <th className="py-2 font-medium">Next reference</th>
                  </tr>
                </thead>
                <tbody>
                  {scopes.map((scope) => (
                    <tr key={scope.key} className="border-t border-border">
                      <td className="py-2 pr-3">{scope.label}</td>
                      <td data-label="Last issued value" className="py-2 pr-3 tabular-nums">{scope.lastValue ?? "None this period"}</td>
                      <td data-label="Next reference" className="py-2 font-mono text-xs">{scope.next}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <SetNextNumberForm sequenceId={sequence.id} scopes={scopes} periodLabel={periodKey ?? ""} />
          </CalmCard>
        ) : null}

        <CalmCard icon={FilePen} title={draft ? `Draft version ${draft.versionNumber}` : "Change the format"}>
          <p className="mb-4 text-sm text-muted-foreground">
            {draft
              ? "This draft is not in use. Check it, then publish it to apply it to new references."
              : "Saving creates a draft. The format in use stays until you publish the draft. References already issued never change."}
          </p>
          {editBase ? (
            <SequenceForm
              mode="draft"
              sequenceId={sequence.id}
              initial={schemeConfigFromRow(editBase)}
              initialEffectiveFrom={
                draft && draft.effectiveFrom > now ? formatLocalDate(localDateIn(draft.effectiveFrom, viewer.timeZone)) : ""
              }
              initialNotes={draft?.notes ?? ""}
              lastValue={orgScopeLast}
              timeZone={viewer.timeZone}
              typeCode={typeCode}
            />
          ) : null}
          {draft ? (
            <div className="mt-5 border-t border-border pt-4">
              <PublishDraftPanel sequenceId={sequence.id} canDiscard={Boolean(effective)} />
            </div>
          ) : null}
        </CalmCard>

        <CalmCard icon={History} title="Versions">
          <div className="overflow-x-auto">
            <table className="phone-cards w-full text-sm">
              <thead className="text-left text-xs text-muted-foreground">
                <tr>
                  <th className="py-2 pr-3 font-medium">Version</th>
                  <th className="py-2 pr-3 font-medium">Pattern</th>
                  <th className="py-2 pr-3 font-medium">Restarts</th>
                  <th className="py-2 pr-3 font-medium">Effective from</th>
                  <th className="py-2 font-medium">Status</th>
                </tr>
              </thead>
              <tbody>
                {sequence.schemeVersions.map((version) => (
                  <tr key={version.id} className="border-t border-border">
                    <td className="py-2 pr-3 tabular-nums">{version.versionNumber}</td>
                    <td data-label="Pattern" className="py-2 pr-3 font-mono text-xs">{version.pattern}</td>
                    <td data-label="Restarts" className="py-2 pr-3">
                      {RESET_POLICY_LABELS[schemeConfigFromRow(version).resetPolicy]}
                      {version.resetPolicy === "FINANCIAL_YEAR" ? (
                        <span className="block text-xs text-muted-foreground">
                          FY from {version.fyStartDay}/{version.fyStartMonth}, {version.fyFormat}
                        </span>
                      ) : null}
                    </td>
                    <td data-label="Effective from" className="py-2 pr-3">{version.status === "DRAFT" ? "—" : formatDisplayDate(version.effectiveFrom)}</td>
                    <td data-label="Status" className="py-2">
                      {version.id === effective?.id ? "In use" : STATUS_LABEL[version.status] ?? version.status}
                      {version.status === "PUBLISHED" && version.effectiveFrom > now ? " (scheduled)" : ""}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CalmCard>

        <CalmCard title="Recently issued">
          {issuances.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nothing issued yet.</p>
          ) : (
            <ul className="divide-y divide-border text-sm">
              {issuances.map((issuance) => (
                <li key={issuance.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span className="font-mono">
                    {issuance.registryRecordId ? (
                      <Link href={`/registry/${issuance.registryRecordId}`} className="hover:underline">
                        {issuance.reference}
                      </Link>
                    ) : (
                      issuance.reference
                    )}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {issuance.origin === "IMPORTED" ? "Imported" : `Version ${issuance.schemeVersion?.versionNumber ?? "—"}`}
                    {issuance.status !== "ISSUED" && issuance.status !== "IMPORTED" ? ` · ${issuance.status.toLowerCase()}` : ""} ·{" "}
                    {formatDisplayDateTime(issuance.issuedAt)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </CalmCard>

        <CalmCard title="Change history">
          {history.length === 0 ? (
            <p className="text-sm text-muted-foreground">No changes recorded.</p>
          ) : (
            <ul className="divide-y divide-border text-sm">
              {history.map((event) => (
                <li key={event.id} className="py-2">
                  <span>{event.description ?? event.action}</span>
                  <span className="block text-xs text-muted-foreground">
                    {event.user ? `${event.user.firstName} ${event.user.lastName}` : "System"} · {formatDisplayDateTime(event.createdAt)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </CalmCard>

        {effective ? (
          <CalmCard icon={ShieldAlert} title={sequence.isActive ? "Suspend" : "Suspended"}>
            <p className="mb-3 text-sm text-muted-foreground">
              {sequence.isActive
                ? "Suspending stops new references from this sequence. Issued references and the counters are kept."
                : "No references can be generated from this sequence until it is reactivated."}
            </p>
            <SuspendSequenceForm sequenceId={sequence.id} active={sequence.isActive} />
          </CalmCard>
        ) : null}
        <CalmCard icon={ShieldAlert} title="Delete">
          <p className="mb-3 text-sm text-muted-foreground">
            Deletes a sequence added by mistake. A sequence that has issued numbers, or that a reference type uses, is suspended instead.
          </p>
          <RemoveRecordButton kind="numberingSequence" id={sequence.id} name={sequence.name ?? sequence.sequenceCode} redirectTo="/settings/registry/sequences" />
        </CalmCard>
      </div>
    </PageShell>
  );
}

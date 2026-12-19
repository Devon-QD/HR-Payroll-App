"use client";

import Link from "next/link";
import { useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CalmCard } from "@/src/components/record/detail";
import { FieldLabel } from "@/src/components/ui/field";
import { formatDisplayDateTime } from "@/src/lib/format";
import { useChange } from "@/src/modules/governance/components/use-change";
import { cancelLifecycleDocument, issueLifecycleDocument } from "@/src/modules/hr/actions/manage-lifecycle-documents";
import { DOCUMENT_GROUPS, DOCUMENT_KINDS, needsAssetAccess, type DocumentKind } from "@/src/modules/hr/lib/lifecycle-documents";
import type { IssuedDocument } from "@/src/modules/hr/services/lifecycle-documents";

const SHOWN = 5;

export function LifecycleDocumentsCard({ employeeId, documents, equipment, mayIssue }: { employeeId: string; documents: IssuedDocument[]; /** Can see the Asset Register. */ equipment: boolean; mayIssue: boolean }) {
  const change = useChange();
  const [kind, setKind] = useState("");
  const [cancelling, setCancelling] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [all, setAll] = useState(false);
  const base = `/people/employees/${employeeId}/lifecycle/documents`;
  const kinds = (Object.keys(DOCUMENT_KINDS) as DocumentKind[]).filter((k) => equipment || !needsAssetAccess(k));
  return (
    <CalmCard title="Letters and forms">
      {mayIssue ? (
        <div className="flex flex-wrap items-end gap-2">
          <div className="min-w-0 flex-1 basis-60">
            <FieldLabel htmlFor="document-kind">New letter or form</FieldLabel>
            <select id="document-kind" className="mt-1.5 w-full" value={kind} onChange={(e) => { change.clear(); setKind(e.target.value); }}>
              <option value="">Choose a document…</option>
              {DOCUMENT_GROUPS.map((g) => {
                const inGroup = kinds.filter((k) => DOCUMENT_KINDS[k].group === g);
                return inGroup.length ? <optgroup key={g} label={g}>{inGroup.map((k) => <option key={k} value={k}>{DOCUMENT_KINDS[k].title}</option>)}</optgroup> : null;
              })}
            </select>
          </div>
          {kind ? <Button nativeButton={false} variant="outline" render={<Link href={`${base}/preview/print?kind=${kind}`} target="_blank" />}>Preview</Button> : null}
          <Button type="button" disabled={!kind || change.pending} onClick={() => change.run(() => issueLifecycleDocument(employeeId, kind), () => setKind(""))}>Issue</Button>
        </div>
      ) : null}
      {change.error ? <p role="alert" className="mt-2 text-sm text-destructive">{change.error}</p> : null}
      {documents.length ? (
        <ul className="mt-3 divide-y divide-border">
          {(all ? documents : documents.slice(0, SHOWN)).map((d) => (
            <li key={d.id} className="py-2.5 text-sm" data-testid="lifecycle-document">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <Link href={`${base}/${d.id}/print`} target="_blank" className="font-medium underline-offset-2 hover:underline">{d.title}</Link>{d.cancelled ? <Badge variant="outline" className="ml-2">Cancelled</Badge> : null}
                  <p className="text-xs text-muted-foreground">{d.reference} · issued by {d.issuedBy}, {formatDisplayDateTime(d.issuedAt)}</p>
                  {d.cancelled ? <p className="text-xs text-muted-foreground">Cancelled by {d.cancelled.by}, {formatDisplayDateTime(d.cancelled.at)}: {d.cancelled.reason}</p> : null}
                </div>
                {!d.cancelled && mayIssue && cancelling !== d.id ? <Button type="button" size="sm" variant="ghost" aria-label={`Cancel ${d.reference}`} onClick={() => { change.clear(); setReason(""); setCancelling(d.id); }}>Cancel it</Button> : null}
              </div>
              {cancelling === d.id ? (
                <div className="mt-2 flex flex-wrap items-end gap-2">
                  <div className="min-w-0 flex-1 basis-52"><FieldLabel htmlFor={`cancel-${d.id}`}>Why is it cancelled?</FieldLabel><Input id={`cancel-${d.id}`} className="mt-1.5" maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} /></div>
                  <Button type="button" variant="destructive" disabled={reason.trim().length < 3 || change.pending} onClick={() => change.run(() => cancelLifecycleDocument(d.id, reason), () => setCancelling(null))}>Cancel the document</Button>
                  <Button type="button" variant="ghost" onClick={() => setCancelling(null)}>Go back</Button>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      ) : <p className="mt-3 text-sm text-muted-foreground">None issued yet.</p>}
      {documents.length > SHOWN ? <Button type="button" size="sm" variant="ghost" className="mt-1" onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${documents.length}`}</Button> : null}
    </CalmCard>
  );
}

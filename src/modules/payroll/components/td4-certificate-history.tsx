import { WhoDidWhat } from "@/src/components/app/who-did-what";
import type { DidStep } from "@/src/lib/who-did-what";
import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { formatDisplayDate } from "@/src/lib/format";
import { Td4CertificateTypeForm } from "@/src/modules/payroll/components/td4-certificate-type-form";
import type { Td4CertificateVersion } from "@/src/modules/payroll/data/get-td4-certificates";
import { Td4AmendForm } from "@/src/modules/payroll/components/td4-amend-form";
import { TD4_FIELDS, type Td4Record } from "@/src/modules/payroll/lib/td4";
import { sameTd4Figures, td4FieldDifferences, TD4_CERTIFICATE_STATUS_LABEL } from "@/src/modules/payroll/lib/td4-certificates";

const when = (iso: string | null) => (iso ? formatDisplayDate(new Date(iso)) : null);

/** Certificate versions for one person and year, with the certificate type. */
export function Td4CertificateHistory({
  year,
  record,
  versions,
  canChange,
}: {
  year: number;
  record: Td4Record;
  versions: Array<Td4CertificateVersion & { people: DidStep[] }>;
  canChange: boolean;
}) {
  const head = versions[0];
  const locked = Boolean(head && (head.status === "APPROVED" || head.status === "ISSUED"));
  const changed = Boolean(head && head.status !== "SUPERSEDED" && head.figures && !sameTd4Figures(head.figures, record));
  return (
    <section className="space-y-3 rounded-xl border border-border bg-card p-5" data-testid="td4-certificate-history">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h2 className="text-sm font-semibold text-heading">Certificate</h2>
          <p className="text-xs text-muted-foreground">
            {head ? `Version ${head.version}: ${TD4_CERTIFICATE_STATUS_LABEL[head.status]}.` : "No certificate yet: generate drafts on the TD4 page."}
            {changed ? " The TD4 has changed since this certificate was made." : ""}
          </p>
        </div>
        <Td4CertificateTypeForm employeeId={record.employeeId} year={year} current={record.td4Type} disabled={!canChange || locked} />
      </div>
      {locked && canChange ? <p className="text-xs text-muted-foreground">The type can&apos;t change once approved; amend the certificate instead.</p> : null}
      {changed && locked && canChange && head?.figures ? (
        <Td4AmendForm employeeId={record.employeeId} year={year} differences={td4FieldDifferences(head.figures, record, TD4_FIELDS)} />
      ) : null}
      {versions.length > 0 ? (
        <div className="overflow-x-auto">
        <table className="phone-cards w-full text-sm">
          <thead>
            <tr className="border-b border-border/70 text-left text-xs text-muted-foreground">
              <th className="py-2 pr-3 font-medium">Version</th>
              <th className="py-2 pr-3 font-medium">Status</th>
              <th className="py-2 pr-3 font-medium">Who and when</th>
              <th className="py-2 pr-3 font-medium">Reason</th>
              <th className="py-2 font-medium" />
            </tr>
          </thead>
          <tbody>
            {versions.map((version) => (
              <tr key={version.id} className="border-b border-border/50 align-top" data-testid="td4-certificate-version">
                <td className="py-2 pr-3 tabular-nums">
                  {version.version} · {version.certificateType}
                </td>
                <td data-label="Status" className="py-2 pr-3">
                  <Badge variant={version.status === "ISSUED" || version.status === "APPROVED" ? "success" : "secondary"}>{TD4_CERTIFICATE_STATUS_LABEL[version.status]}</Badge>
                </td>
                <td data-label="Who and when" className="py-2 pr-3 text-xs text-muted-foreground">
                  <WhoDidWhat stacked steps={version.people} />
                  {version.supersededAt ? `Replaced ${when(version.supersededAt)}` : ""}
                </td>
                <td data-label="Reason" className="py-2 pr-3 text-xs text-muted-foreground">
                  {version.amendmentReason ?? "—"}
                  {(() => {
                    const previous = versions.find((other) => other.version === version.version - 1);
                    if (!previous?.figures || !version.figures) return null;
                    const changes = td4FieldDifferences(previous.figures, version.figures, TD4_FIELDS);
                    return changes.length ? (
                      <span className="mt-1 block" data-testid="td4-version-changes">
                        Changed from version {previous.version}: {changes.map((change) => `${change.label} ${change.before} → ${change.after}`).join("; ")}
                      </span>
                    ) : null;
                  })()}
                </td>
                <td data-label="" className="py-2 text-right">
                  <Link href={`/reports/payroll/td4/print?certificate=${version.id}`} target="_blank" className="text-xs text-primary underline-offset-4 hover:underline">
                    Print
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      ) : null}
    </section>
  );
}

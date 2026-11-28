import Link from "next/link";
import { Printer } from "lucide-react";

import { Button } from "@/components/ui/button";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import {
  HubMetricGrid,
  HubMetricTile,
  hubMetricColumns,
} from "@/src/components/layout/hub-ui";
import { ReportDownloadButton } from "@/src/modules/reports/components/report-download-button";

type ReportLayoutProps = {
  title: string;
  description: string;
  children: React.ReactNode;
  filters?: React.ReactNode;
  actions?: React.ReactNode;
  backHref?: string;
  backLabel?: string;
  /** PageShell width — wide registers (posted payroll) use `xl`. */
  size?: "md" | "lg" | "xl";
  /** Optional chrome above the page header (nav, sticky entity strip). */
  beforeHeader?: React.ReactNode;
};

export function ReportLayout({
  title,
  description,
  children,
  filters,
  actions,
  backHref,
  backLabel,
  size = "lg",
  beforeHeader,
}: ReportLayoutProps) {
  return (
    <PageShell size={size}>
      {beforeHeader}
      <PageHeader
        title={title}
        description={description}
        backHref={backHref}
        backLabel={backLabel}
        actions={actions}
      />

      {filters ? <div className="mb-8">{filters}</div> : null}

      {children}
    </PageShell>
  );
}

export function ReportCsvLink({
  href,
  label = "Download CSV",
}: {
  href: string;
  label?: string;
}) {
  return (
    <Button nativeButton={false} variant="outline" render={<Link href={href} />}>
      {label}
    </Button>
  );
}

export function ReportXlsxLink({
  href,
  label = "Download XLSX",
}: {
  href: string;
  label?: string;
}) {
  return <ReportDownloadButton href={href} label={label} />;
}

function withXlsxFormat(href: string): string {
  return href.includes("?") ? `${href}&format=xlsx` : `${href}?format=xlsx`;
}

export function ReportExportLinks({ href }: { href: string }) {
  return (
    <>
      <ReportCsvLink href={href} />
      <ReportXlsxLink href={withXlsxFormat(href)} />
    </>
  );
}

export function ReportPrintLink({
  href,
  label = "Print",
}: {
  href: string;
  label?: string;
}) {
  return (
    <Button
      nativeButton={false}
      variant="outline"
      render={<Link href={href} target="_blank" rel="noopener noreferrer" />}
    >
      <Printer />
      {label}
    </Button>
  );
}

export function ReportEmptyState({
  message,
  hint,
}: {
  message: string;
  hint?: string;
}) {
  return (
    <div className="py-12 text-center text-sm text-muted-foreground space-y-2">
      <p className="font-medium text-foreground">{message}</p>
      {hint ? <p className="mx-auto max-w-md text-xs">{hint}</p> : null}
    </div>
  );
}

export function ReportGenerateButton({
  label = "Generate report",
}: {
  label?: string;
}) {
  return <Button type="submit">{label}</Button>;
}

export function ReportSummaryGrid({
  items,
}: {
  items: Array<{ label: string; value: string | number }>;
}) {
  return (
    <HubMetricGrid
      columns={hubMetricColumns(items.length)}
      className="mb-8"
    >
      {items.map((item) => (
        <HubMetricTile
          key={item.label}
          label={item.label}
          value={item.value}
        />
      ))}
    </HubMetricGrid>
  );
}

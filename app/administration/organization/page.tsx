import Link from "next/link";
import type { Metadata } from "next";
import { Suspense } from "react";
import { Building2, Globe2, Mail, Network, Pencil } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageActionsEnd } from "@/src/components/layout/page-actions";
import { PageShell } from "@/src/components/layout/page-shell";
import { employmentStatusBadgeVariant } from "@/src/config/ui-colors";
import { formatDisplayDateTime } from "@/src/lib/format";
import { AdministrationNav } from "@/src/modules/admin/components/administration-nav";
import { OrganizationReportingLinesSection } from "@/src/modules/admin/components/organization-reporting-lines-section";
import { getOrganizationProfile } from "@/src/modules/admin/data/get-organization-profile";
import { getOrganizationReportingLinesPreview } from "@/src/modules/admin/data/get-organization-reporting-lines";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";

export const metadata: Metadata = {
  title: "Organization",
};

export const dynamic = "force-dynamic";

function Detail({
  label,
  value,
}: {
  label: string;
  value: string | null | undefined;
}) {
  return (
    <div>
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 whitespace-pre-wrap text-sm font-medium">
        {value?.trim() || "Not provided"}
      </p>
    </div>
  );
}

function formatStatus(value: string): string {
  return value
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/\b\w/g, (character) => character.toUpperCase());
}

function firstDayOfWeekLabel(value: number): string {
  const days = [
    "Sunday",
    "Monday",
    "Tuesday",
    "Wednesday",
    "Thursday",
    "Friday",
    "Saturday",
  ];
  return days[value] ?? String(value);
}

function OrganizationContentFallback() {
  return (
    <>
      <div className="space-y-3">
        <Skeleton className="h-8 w-56 max-w-full" />
        <Skeleton className="h-4 w-96 max-w-full" />
      </div>
      <div className="grid gap-8 md:grid-cols-2">
        <Skeleton className="h-36 w-full" />
        <Skeleton className="h-36 w-full" />
      </div>
    </>
  );
}

function ReportingLinesFallback() {
  return (
    <section
      aria-busy="true"
      aria-label="Loading reporting lines"
      className="border-t border-border pt-8"
    >
      <Skeleton className="mb-4 h-5 w-40" />
      <Skeleton className="mb-3 h-4 w-full max-w-xl" />
      <Skeleton className="h-40 w-full" />
    </section>
  );
}

async function OrganizationReportingPreview({
  organizationId,
  canManage,
}: {
  organizationId: string;
  canManage: boolean;
}) {
  const reportingLines =
    await getOrganizationReportingLinesPreview(organizationId);

  if (!reportingLines) {
    return null;
  }

  return (
    <OrganizationReportingLinesSection
      data={reportingLines}
      canManage={canManage}
    />
  );
}

async function OrganizationPageContent() {
  const [organization, capabilities] = await Promise.all([
    getOrganizationProfile(),
    getUserCapabilities(),
  ]);

  const canManageReporting = Boolean(capabilities?.can("people.manage"));

  if (!organization) {
    return (
      <PageHeader
        title="Organization"
        description="No organization profile has been configured."
      />
    );
  }

  const headerMeta = [
    organization.code,
    organization.shortName && organization.shortName !== organization.name
      ? organization.shortName
      : null,
    organization.legalName && organization.legalName !== organization.name
      ? organization.legalName
      : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <>
      <PageHeader
        title={organization.name}
        icon={Building2}
        backHref="/settings"
        backLabel="Settings"
        description={`${headerMeta ? `${headerMeta}. ` : ""}Contact and regional defaults for this workspace. Structure and reporting live under People → Organization.`}
        badge={
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge variant={employmentStatusBadgeVariant(organization.status)}>
              {formatStatus(organization.status)}
            </Badge>
            {!organization.isActive ? (
              <Badge variant="outline">Inactive record</Badge>
            ) : null}
            <Badge variant="outline">v{organization.version}</Badge>
          </div>
        }
        actions={
          <PageActionsEnd>
            <Button
              nativeButton={false}
              variant="outline"
              render={<Link href="/people/structure" />}
            >
              <Network />
              People Organization
            </Button>
            <Button
              nativeButton={false}
              render={<Link href="/administration/organization/edit" />}
            >
              <Pencil />
              Edit
            </Button>
          </PageActionsEnd>
        }
      />

      <section className="grid gap-8 md:grid-cols-2">
        <div>
          <div className="mb-4 flex items-center gap-2">
            <Mail className="size-4 text-muted-foreground" />
            <h2 className="text-sm font-semibold tracking-wide uppercase">
              Contact
            </h2>
          </div>
          <div className="grid gap-5 sm:grid-cols-2 md:grid-cols-1 lg:grid-cols-2">
            <Detail label="Email" value={organization.email} />
            <Detail label="Telephone" value={organization.phone} />
            <Detail label="Website" value={organization.website} />
          </div>
        </div>

        <div>
          <div className="mb-4 flex items-center gap-2">
            <Globe2 className="size-4 text-muted-foreground" />
            <h2 className="text-sm font-semibold tracking-wide uppercase">
              Regional defaults
            </h2>
          </div>
          <div className="grid gap-5 sm:grid-cols-2">
            <Detail label="Time zone" value={organization.defaultTimeZone} />
            <Detail label="Currency" value={organization.defaultCurrency} />
            <Detail label="Language" value={organization.defaultLanguage} />
            <Detail label="Date format" value={organization.dateFormat} />
            <Detail
              label="First day of week"
              value={firstDayOfWeekLabel(organization.firstDayOfWeek)}
            />
          </div>
        </div>
      </section>

      <p className="text-xs text-muted-foreground">
        Updated {formatDisplayDateTime(organization.updatedAt)}
        <span className="mx-1.5 text-border">·</span>
        Created {formatDisplayDateTime(organization.createdAt)}
        {organization.archivedAt ? (
          <>
            <span className="mx-1.5 text-border">·</span>
            Archived {formatDisplayDateTime(organization.archivedAt)}
          </>
        ) : null}
      </p>

      <div className="border-t border-border pt-8">
        <Suspense fallback={<ReportingLinesFallback />}>
          <OrganizationReportingPreview
            organizationId={organization.id}
            canManage={canManageReporting}
          />
        </Suspense>
      </div>
    </>
  );
}

/**
 * Sync shell: AdministrationNav paints immediately; profile + reporting stream.
 */
export default function OrganizationPage() {
  return (
    <PageShell>
      <AdministrationNav />
      <Suspense fallback={<OrganizationContentFallback />}>
        <OrganizationPageContent />
      </Suspense>
    </PageShell>
  );
}

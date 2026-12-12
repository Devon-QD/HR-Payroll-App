import Link from "next/link";
import type { Metadata } from "next";
import { Suspense } from "react";
import { Globe2, Mail, Pencil } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { PageActionsEnd } from "@/src/components/layout/page-actions";
import { SettingsSectionChrome } from "@/src/components/settings/settings-section-chrome";
import { OverflowMenu } from "@/src/components/overflow-menu";
import { employmentStatusBadgeVariant } from "@/src/config/ui-colors";
import { formatDisplayDateTime } from "@/src/lib/format";
import { OrganizationReportingLinesSection } from "@/src/modules/admin/components/organization-reporting-lines-section";
import { getOrganizationProfile } from "@/src/modules/admin/data/get-organization-profile";
import { getOrganizationReportingLinesPreview } from "@/src/modules/admin/data/get-organization-reporting-lines";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";

export const metadata: Metadata = {
  title: "Company profile",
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
    <SettingsSectionChrome title="Company profile" description="Loading organization profile…">
      <div className="grid gap-8 md:grid-cols-2">
        <Skeleton className="h-36 w-full" />
        <Skeleton className="h-36 w-full" />
      </div>
    </SettingsSectionChrome>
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
      <SettingsSectionChrome
        title="Company profile"
        description="No organization profile has been configured."
      />
    );
  }

  const metaBits = [
    organization.shortName && organization.shortName !== organization.name
      ? organization.shortName
      : null,
    organization.legalName && organization.legalName !== organization.name
      ? organization.legalName
      : null,
  ].filter(Boolean);

  return (
    <SettingsSectionChrome
      code={
        organization.code && organization.code !== organization.name
          ? organization.code
          : undefined
      }
      title={organization.name}
      section="Organization"
      description={
        metaBits.length > 0
          ? `${metaBits.join(" · ")}. Contact and regional defaults for this workspace.`
          : "Contact and regional defaults for this workspace. Structure and reporting live under People → Organization."
      }
      status={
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
            render={<Link href="/administration/organization/edit" />}
          >
            <Pencil />
            Edit
          </Button>
          <OverflowMenu
            label="Organization actions"
            items={[
              {
                key: "people-structure",
                label: "People Organization",
                href: "/people/structure",
              },
            ]}
          />
        </PageActionsEnd>
      }
    >
      <section className="grid gap-8 md:grid-cols-2">
        <div>
          <div className="mb-4 flex items-center gap-2">
            <Mail className="size-4 text-muted-foreground" />
            <h2 className="text-[0.9375rem] font-semibold text-heading">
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
            <h2 className="text-[0.9375rem] font-semibold text-heading">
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
    </SettingsSectionChrome>
  );
}

/**
 * Sync shell: profile + reporting stream.
 */
export default function OrganizationPage() {
  return (
    <Suspense fallback={<OrganizationContentFallback />}>
      <OrganizationPageContent />
    </Suspense>
  );
}

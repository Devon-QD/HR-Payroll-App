import type { Metadata } from "next";
import Link from "next/link";
import { FileSignature, Megaphone, MapPin, Plus } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CollectionTemplate, DataTable } from "@/src/components/app/collection";
import { EmptyState } from "@/src/components/app/states/states";
import { formatDisplayDate, formatDisplayDateTime } from "@/src/lib/format";
import { requireCurrentUser } from "@/src/modules/auth/data/get-current-user";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { AnnouncementReader } from "@/src/modules/communication/announcements/components/announcement-reader";
import {
  listAnnouncementsForManager,
  listAnnouncementsForReader,
} from "@/src/modules/communication/announcements/data/get-announcements";
import {
  AUDIENCE_KIND_LABEL,
  announcementStatusLabel,
  announcementStatusVariant,
} from "@/src/modules/communication/announcements/lib/announcement-rules";
import { PoliciesTab } from "@/src/modules/signoff/components/policies-tab";
import { countWaitingPolicies } from "@/src/modules/signoff/data/get-sign-off";

export const metadata: Metadata = {
  title: "Announcements",
};

export const dynamic = "force-dynamic";

export default async function AnnouncementsPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string }>;
}) {
  const [params, user, capabilities] = await Promise.all([searchParams, requireCurrentUser(), getUserCapabilities()]);
  const policiesWaiting = await countWaitingPolicies({ organizationId: user.organizationId, employeeId: user.employeeId ?? null });
  const canManage = capabilities?.can("announcements.manage") ?? false;
  const view = params.view === "policies" ? "policies" : canManage && params.view !== "feed" ? "manage" : "feed";

  const tabs = (
    <nav aria-label="Announcement views" className="flex flex-wrap gap-2" data-testid="announcement-tabs">
      {canManage ? (
        <Button
          nativeButton={false}
          size="sm"
          variant={view === "manage" ? "default" : "outline"}
          render={<Link href="/announcements" aria-current={view === "manage" ? "page" : undefined} />}
        >
          Manage
        </Button>
      ) : null}
      <Button
        nativeButton={false}
        size="sm"
        variant={view === "feed" ? "default" : "outline"}
        render={<Link href="/announcements?view=feed" aria-current={view === "feed" ? "page" : undefined} />}
      >
        For me
      </Button>
      <Button
        nativeButton={false}
        size="sm"
        variant={view === "policies" ? "default" : "outline"}
        render={<Link href="/announcements?view=policies" aria-current={view === "policies" ? "page" : undefined} />}
      >
        <FileSignature />
        Policies
        {policiesWaiting ? <span className="ml-1 rounded-full bg-primary px-1.5 text-xs text-primary-foreground tabular-nums">{policiesWaiting}</span> : null}
      </Button>
    </nav>
  );

  if (view === "policies" && capabilities) {
    return (
      <CollectionTemplate
        title="Announcements"
        description="Policies to read and sign. Your typed name is your signature, kept with the date, time and the exact document."
        above={tabs}
      >
        <PoliciesTab capabilities={capabilities} />
      </CollectionTemplate>
    );
  }

  if (view === "feed") {
    const list = await listAnnouncementsForReader(user.id, user.organizationId);
    return (
      <CollectionTemplate
        title="Announcements"
        description="News and policy updates from HR. Some ask you to confirm you have read them."
        above={tabs}
        summary={`${list.length} announcement${list.length === 1 ? "" : "s"}`}
      >
        {list.length === 0 ? (
          <EmptyState icon={Megaphone} title="No announcements" description="When HR publishes something for you, it shows here." />
        ) : (
          <div className="space-y-4" data-testid="announcement-feed">
            {list.map((a) => (
              <AnnouncementReader key={a.id} a={a} />
            ))}
          </div>
        )}
      </CollectionTemplate>
    );
  }

  const rows = await listAnnouncementsForManager(user.organizationId);
  return (
    <CollectionTemplate
      title="Announcements"
      description="Write, publish and track announcements. Board members are never in the audience."
      actions={
        <div className="flex flex-wrap gap-2">
          {capabilities?.can("people.manage") ? (
            <Button nativeButton={false} variant="outline" size="sm" render={<Link href="/announcements/work-locations" />}>
              <MapPin />
              Work locations
            </Button>
          ) : null}
          <Button nativeButton={false} size="sm" render={<Link href="/announcements/new" />}>
            <Plus />
            New announcement
          </Button>
        </div>
      }
      above={tabs}
      summary={`${rows.length} announcement${rows.length === 1 ? "" : "s"}`}
    >
      <DataTable
        caption="Announcements"
        rows={rows}
        getRowId={(row) => row.id}
        rowHref={(row) => `/announcements/${row.id}`}
        rowLabel={(row) => `Open ${row.title}`}
        url={{ basePath: "/announcements", params: {} }}
        empty={
          <EmptyState
            icon={Megaphone}
            title="No announcements yet"
            description="Create one to tell everyone, a department, a location or a role."
            action={
              <Button nativeButton={false} size="sm" render={<Link href="/announcements/new" />}>
                <Plus />
                New announcement
              </Button>
            }
          />
        }
        columns={[
          {
            id: "title",
            header: "Announcement",
            card: "title",
            cell: (row) => (
              <div className="min-w-0">
                <p className="font-medium">{row.title}</p>
                <p className="text-xs text-muted-foreground">
                  {AUDIENCE_KIND_LABEL[row.audienceKind]}
                  {row.pinned ? " · pinned" : ""}
                  {row.publishedVersion != null ? ` · version ${row.publishedVersion}` : ""}
                </p>
              </div>
            ),
          },
          {
            id: "status",
            header: "Status",
            card: "badges",
            cell: (row) => (
              <Badge variant={announcementStatusVariant(row.status)}>{announcementStatusLabel(row)}</Badge>
            ),
          },
          {
            id: "progress",
            header: "Acknowledged",
            nowrap: true,
            cell: (row) =>
              row.requiresAcknowledgement && row.status !== "DRAFT" ? (
                <span className="tabular-nums" data-testid={`ack-count-${row.id}`}>
                  {row.acknowledged} / {row.audienceCount}
                  {row.acknowledgeBy ? (
                    <span className="block text-xs text-muted-foreground">by {formatDisplayDate(row.acknowledgeBy)}</span>
                  ) : null}
                </span>
              ) : (
                <span className="text-muted-foreground">{row.requiresAcknowledgement ? "On publish" : "Not asked"}</span>
              ),
          },
          {
            id: "when",
            header: "Published",
            hideBelow: "md",
            nowrap: true,
            align: "end",
            cell: (row) =>
              row.publishedAt
                ? formatDisplayDateTime(row.publishedAt)
                : row.publishAt
                  ? `Scheduled ${formatDisplayDateTime(row.publishAt)}`
                  : "—",
          },
        ]}
      />
    </CollectionTemplate>
  );
}

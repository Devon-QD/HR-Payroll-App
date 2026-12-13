import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Eye, PencilLine } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { BreadcrumbRecordName } from "@/src/components/layout/breadcrumb-label-overrides";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { formatDisplayDateTime } from "@/src/lib/format";
import { requireCurrentUser } from "@/src/modules/auth/data/get-current-user";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { AnnouncementBody } from "@/src/modules/communication/announcements/components/announcement-body";
import { AnnouncementEditor } from "@/src/modules/communication/announcements/components/announcement-editor";
import { AnnouncementOpened } from "@/src/modules/communication/announcements/components/announcement-opened";
import {
  AcknowledgementTracking,
  AnnouncementAttachments,
  ArchiveAnnouncementButton,
  DeleteAnnouncementButton,
} from "@/src/modules/communication/announcements/components/announcement-panels";
import { AnnouncementReader } from "@/src/modules/communication/announcements/components/announcement-reader";
import {
  getAnnouncementForManager,
  listAnnouncementsForReader,
} from "@/src/modules/communication/announcements/data/get-announcements";
import { renderAnnouncementMarkdown } from "@/src/modules/communication/announcements/lib/announcement-markdown";
import {
  type AnnouncementKind,
  announcementStatusLabel,
  announcementStatusVariant,
} from "@/src/modules/communication/announcements/lib/announcement-rules";
import { loadAudienceOptions } from "@/src/modules/communication/announcements/services/announcement-audience";

export const metadata: Metadata = {
  title: "Announcement",
};

export const dynamic = "force-dynamic";

export default async function AnnouncementPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ view?: string }>;
}) {
  const [{ id }, query, user, capabilities] = await Promise.all([
    params,
    searchParams,
    requireCurrentUser(),
    getUserCapabilities(),
  ]);
  const canManage = capabilities?.can("announcements.manage") ?? false;
  const canPublish = capabilities?.can("announcements.publish") ?? false;

  // Employees (and authors choosing "Preview as employee" / "read").
  if (!canManage || query.view === "read") {
    const list = await listAnnouncementsForReader(user.id, user.organizationId);
    const a = list.find((x) => x.id === id);
    if (!a) {
      if (!canManage) notFound();
    } else {
      return (
        <PageShell size="md">
          <BreadcrumbRecordName href={`/announcements/${id}`} name={a.title} />
          <AnnouncementOpened announcementId={a.id} />
          <AnnouncementReader a={a} />
        </PageShell>
      );
    }
  }

  const a = await getAnnouncementForManager(id, user.organizationId);
  if (!a) notFound();
  const options = await loadAudienceOptions(user.organizationId);
  const archived = a.status === "ARCHIVED";
  const hasDraftChanges = !a.draft.published;
  const nextVersion = hasDraftChanges ? a.draft.version : a.draft.version + 1;
  const lastReminder = a.reminders[0]
    ? `${formatDisplayDateTime(a.reminders[0].sentAt)} (${a.reminders[0].kind === "MANUAL" ? "by hand" : a.reminders[0].kind === "DAY_3" ? "3 days before" : "1 day before"}, ${a.reminders[0].recipientCount})`
    : null;
  const previewing = query.view === "preview";

  const subtitle = [
    "Announcement",
    hasDraftChanges ? `draft version ${a.draft.version}` : `version ${a.draft.version}`,
    a.publishedVersion != null && hasDraftChanges ? `version ${a.publishedVersion} is live` : null,
    `last edited ${formatDisplayDateTime(a.updatedAt)}${a.updatedByName ? ` by ${a.updatedByName}` : ""}`,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <PageShell size="lg">
      <BreadcrumbRecordName href={`/announcements/${id}`} name={a.draft.title} />
      <PageHeader
        title={a.draft.title || "Untitled announcement"}
        description={subtitle}
        badge={<Badge variant={announcementStatusVariant(a.status)}>{announcementStatusLabel(a)}</Badge>}
        actions={
          <div className="flex flex-wrap gap-2">
            {previewing ? (
              <Button nativeButton={false} variant="outline" render={<Link href={`/announcements/${id}`} />}>
                <PencilLine />
                Back to editing
              </Button>
            ) : (
              <Button nativeButton={false} variant="outline" render={<Link href={`/announcements/${id}?view=preview`} />}>
                <Eye />
                Preview as employee
              </Button>
            )}
            {canPublish && !archived && a.publishedVersion != null ? <ArchiveAnnouncementButton announcementId={id} /> : null}
            {a.publishedVersion == null || canPublish ? (
              <DeleteAnnouncementButton
                announcementId={id}
                title={a.live?.title ?? a.draft.title}
                wasPublished={a.publishedVersion != null}
              />
            ) : null}
          </div>
        }
      />

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0 space-y-5">
          {previewing ? (
            <AnnouncementReader
              preview
              a={{
                id,
                title: a.draft.title,
                bodyHtml: renderAnnouncementMarkdown(a.draft.body),
                excerpt: "",
                version: a.draft.version,
                publishedAt: a.publishedAt ?? a.updatedAt,
                pinned: a.draft.pinned,
                requiresAcknowledgement: a.draft.requiresAcknowledgement,
                acknowledgeBy: a.draft.acknowledgeBy,
                acknowledged: false,
                reacknowledge: false,
                authorName: a.updatedByName,
                attachments: a.attachments,
              }}
            />
          ) : archived ? (
            <section className="space-y-3 rounded-2xl border border-border bg-card p-5 shadow-xs">
              <p className="text-sm text-muted-foreground">Archived. Employees no longer see it; versions and acknowledgements are kept.</p>
              {a.live ? <AnnouncementBody html={a.live.bodyHtml} /> : null}
            </section>
          ) : (
            <section className="rounded-2xl border border-border bg-card p-5 shadow-xs sm:p-6">
              <AnnouncementEditor
                key={`${a.draft.version}-${a.updatedAt}`}
                initial={{
                  id,
                  title: a.draft.title,
                  body: a.draft.body,
                  audienceKind: a.draft.audienceKind as AnnouncementKind,
                  audienceIds: a.draft.audienceIds,
                  requiresAcknowledgement: a.draft.requiresAcknowledgement,
                  acknowledgeBy: a.draft.acknowledgeBy,
                  pinned: a.draft.pinned,
                  publishedVersion: a.publishedVersion,
                  nextVersion,
                  canPublish,
                  canSchedule: canPublish && a.status !== "SCHEDULED",
                }}
                options={{ DEPARTMENT: options.departments, LOCATION: options.locations, ROLE: options.roles }}
                allCount={options.allCount}
              />
            </section>
          )}
          <section className="rounded-2xl border border-border bg-card p-5 shadow-xs">
            <h2 className="font-heading text-base font-semibold">Attachments</h2>
            <div className="mt-3">
              <AnnouncementAttachments announcementId={id} attachments={a.attachments} canEdit={!archived} />
            </div>
          </section>
        </div>

        <aside className="space-y-4">
          {a.publishedVersion != null ? (
            <AcknowledgementTracking
              announcementId={id}
              version={a.publishedVersion}
              requiresAcknowledgement={a.liveRequiresAcknowledgement}
              total={a.tracking.total}
              acknowledged={a.tracking.acknowledged}
              opened={a.tracking.opened}
              rows={a.tracking.rows}
              canRemind={canPublish && !archived}
              lastReminder={lastReminder}
            />
          ) : (
            <section className="rounded-2xl border border-dashed border-border p-5 text-sm text-muted-foreground">
              {a.status === "SCHEDULED" && a.publishAt
                ? `Scheduled for ${formatDisplayDateTime(a.publishAt)}. Acknowledgement tracking starts when it is published.`
                : "Acknowledgement tracking starts when you publish."}
            </section>
          )}
          {a.live ? (
            <section className="rounded-2xl border border-border bg-card p-5 shadow-xs" aria-labelledby="employee-preview-heading">
              <p id="employee-preview-heading" className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                Employees see · version {a.live.version}
              </p>
              <div className="mt-2 rounded-xl border border-border p-4">
                <p className="font-semibold">{a.live.title}</p>
                <p className="mt-1 text-sm text-muted-foreground">{a.live.excerpt}</p>
                <Link
                  href={`/announcements/${id}?view=read`}
                  className="mt-2 inline-block text-sm font-medium text-primary underline-offset-4 hover:underline"
                >
                  Open as employee
                </Link>
              </div>
            </section>
          ) : null}
          {a.versions.length > 1 || a.publishedVersion != null ? (
            <section className="rounded-2xl border border-border bg-card p-5 shadow-xs">
              <h2 className="font-heading text-base font-semibold">Versions</h2>
              <ol className="mt-2 space-y-1.5 text-sm" data-testid="announcement-versions">
                {a.versions.map((v) => (
                  <li key={v.version} className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">Version {v.version}</span>
                    {v.publishedAt ? (
                      <span className="text-muted-foreground">
                        published {formatDisplayDateTime(v.publishedAt)}
                        {v.publishedByName ? ` by ${v.publishedByName}` : ""}
                      </span>
                    ) : (
                      <Badge variant="warning">Draft</Badge>
                    )}
                    {v.materialChange ? <Badge variant="info">Material change</Badge> : null}
                  </li>
                ))}
              </ol>
            </section>
          ) : null}
        </aside>
      </div>
    </PageShell>
  );
}

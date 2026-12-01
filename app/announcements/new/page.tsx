import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { requireCurrentUser } from "@/src/modules/auth/data/get-current-user";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { AnnouncementEditor } from "@/src/modules/communication/announcements/components/announcement-editor";
import { AnnouncementAttachments } from "@/src/modules/communication/announcements/components/announcement-panels";
import { loadAudienceOptions } from "@/src/modules/communication/announcements/services/announcement-audience";

export const metadata: Metadata = {
  title: "New announcement",
};

export const dynamic = "force-dynamic";

export default async function NewAnnouncementPage() {
  const [user, capabilities] = await Promise.all([requireCurrentUser(), getUserCapabilities()]);
  if (!capabilities?.can("announcements.manage")) notFound();
  const options = await loadAudienceOptions(user.organizationId);
  const canPublish = capabilities.can("announcements.publish");

  return (
    <PageShell size="lg">
      <PageHeader title="New announcement" description="Draft · nothing is sent until you publish." />
      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <section className="rounded-2xl border border-border bg-card p-5 shadow-xs sm:p-6">
          <AnnouncementEditor
            initial={{
              id: null,
              title: "",
              body: "",
              audienceKind: "ALL",
              audienceIds: [],
              requiresAcknowledgement: false,
              acknowledgeBy: null,
              pinned: false,
              publishedVersion: null,
              nextVersion: 1,
              canPublish,
              canSchedule: canPublish,
            }}
            options={{ DEPARTMENT: options.departments, LOCATION: options.locations, ROLE: options.roles }}
            allCount={options.allCount}
          />
        </section>
        <aside className="rounded-2xl border border-border bg-card p-5 shadow-xs">
          <h2 className="font-heading text-base font-semibold">Attachments</h2>
          <div className="mt-3">
            <AnnouncementAttachments announcementId={null} attachments={[]} canEdit />
          </div>
        </aside>
      </div>
    </PageShell>
  );
}

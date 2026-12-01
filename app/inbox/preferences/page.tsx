import type { Metadata } from "next";

import { prisma } from "@/lib/prisma";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageSection } from "@/src/components/layout/page-section";
import { PageShell } from "@/src/components/layout/page-shell";
import { SectionHeading } from "@/src/components/ui/section-heading";
import { requireCurrentUser } from "@/src/modules/auth/data/get-current-user";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import {
  DigestSettingForm,
  NotificationPreferencesForm,
} from "@/src/modules/communication/inbox/components/preferences-forms";
import {
  DIGEST_SETTING_CODE,
  parseDigestSettings,
} from "@/src/modules/communication/inbox/lib/notification-preferences";
import { getNotificationPreferences } from "@/src/modules/communication/inbox/services/notification-preference-service";

export const metadata: Metadata = {
  title: "Notification preferences",
};

export const dynamic = "force-dynamic";

export default async function InboxPreferencesPage() {
  const [user, capabilities] = await Promise.all([requireCurrentUser(), getUserCapabilities()]);
  const [prefs, setting] = await Promise.all([
    getNotificationPreferences(user.id),
    prisma.domainSetting.findUnique({
      where: { organizationId_settingCode: { organizationId: user.organizationId, settingCode: DIGEST_SETTING_CODE } },
      select: { value: true },
    }),
  ]);
  const digest = parseDigestSettings(setting?.value);
  const canManageOrg = capabilities?.canAny("administration.manage_domain_setting", "administration.manage") ?? false;

  return (
    <PageShell size="md">
      <PageHeader
        title="Notification preferences"
        description="Choose how you hear about what reaches your inbox."
      />
      <PageSection className="space-y-4">
        <SectionHeading>Your notifications</SectionHeading>
        <NotificationPreferencesForm
          preferences={prefs.preferences}
          digestEnabled={prefs.digestEnabled}
          orgDigestEnabled={digest.enabled}
        />
      </PageSection>
      {canManageOrg ? (
        <PageSection className="space-y-4">
          <SectionHeading>Organisation · daily digest</SectionHeading>
          <p className="text-sm text-muted-foreground">
            Off by default. When on, the background job emails each person who opted in once a day, at the hour below, and
            only when something is waiting.
          </p>
          <DigestSettingForm settings={digest} />
        </PageSection>
      ) : null}
    </PageShell>
  );
}

import type { Metadata } from "next";
import Link from "next/link";

import { prisma } from "@/lib/prisma";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageSection } from "@/src/components/layout/page-section";
import { PageShell } from "@/src/components/layout/page-shell";
import { SectionHeading } from "@/src/components/ui/section-heading";
import { requireCurrentUser } from "@/src/modules/auth/data/get-current-user";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { NotificationPreferencesForm } from "@/src/modules/communication/inbox/components/preferences-forms";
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
        <p className="text-sm text-muted-foreground">
          Whether your organisation sends daily digests, and at what hour, is in{" "}
          <Link href="/administration/notifications/email/digest" className="font-medium text-primary underline-offset-2 hover:underline">
            Settings → Email → Daily digest
          </Link>
          .
        </p>
      ) : null}
    </PageShell>
  );
}

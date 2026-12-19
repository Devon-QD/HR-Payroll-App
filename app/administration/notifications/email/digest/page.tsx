import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { prisma } from "@/lib/prisma";
import { SettingsSectionChrome } from "@/src/components/settings/settings-section-chrome";
import { requireCurrentUser } from "@/src/modules/auth/data/get-current-user";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { DigestSettingForm } from "@/src/modules/communication/inbox/components/preferences-forms";
import { DIGEST_SETTING_CODE, parseDigestSettings } from "@/src/modules/communication/inbox/lib/notification-preferences";

export const metadata: Metadata = { title: "Daily digest" };
export const dynamic = "force-dynamic";

/** Settings → Communication → Email → Daily digest (the layout checks administration.view). */
export default async function DigestSettingsPage() {
  const access = await getUserCapabilities();
  if (!access) redirect("/login");
  if (!access.can("administration.view")) notFound();
  const [user, capabilities] = await Promise.all([requireCurrentUser(), getUserCapabilities()]);
  const row = await prisma.domainSetting.findUnique({
    where: { organizationId_settingCode: { organizationId: user.organizationId, settingCode: DIGEST_SETTING_CODE } },
    select: { value: true },
  });
  const digest = parseDigestSettings(row?.value);
  const canManage = capabilities?.canAny("administration.manage_domain_setting", "administration.manage") ?? false;

  return (
    <SettingsSectionChrome
      title="Daily digest"
      description="One email a day listing what is waiting on a person, sent only when something is. Each person chooses whether to get it in their own notification preferences."
    >
      {canManage ? (
        <DigestSettingForm settings={digest} />
      ) : (
        <p className="text-sm">{digest.enabled ? `On, sent at ${digest.hourLocal}:00 Trinidad time.` : "Off. No digests are sent."}</p>
      )}
    </SettingsSectionChrome>
  );
}

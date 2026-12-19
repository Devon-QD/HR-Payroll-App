import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { LockKeyhole } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { PageAlert } from "@/src/components/ui/page-alert";
import { SettingsSectionChrome } from "@/src/components/settings/settings-section-chrome";
import { requireCurrentUser } from "@/src/modules/auth/data/get-current-user";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { MessagesSettingsForm } from "@/src/modules/communication/messages/components/messages-settings-form";
import { isServedOverHttps } from "@/src/modules/communication/messages/lib/messages-transport";
import { getMessagesAvailability } from "@/src/modules/communication/messages/services/messages-service";

export const metadata: Metadata = {
  title: "Direct messages",
};

export const dynamic = "force-dynamic";

/**
 * Settings → Direct messages: the organisation switch and retention. There
 * is deliberately nothing here that shows conversations or message text —
 * administrators have no read path.
 */
export default async function MessagesSettingsPage() {
  const access = await getUserCapabilities();
  if (!access) redirect("/login");
  if (!access.can("administration.view")) notFound();
  const [user, capabilities] = await Promise.all([requireCurrentUser(), getUserCapabilities()]);
  const availability = await getMessagesAvailability(user.organizationId);
  const https = isServedOverHttps();
  const canEdit = capabilities?.canAny("administration.manage_domain_setting", "administration.manage") ?? false;

  return (
    <SettingsSectionChrome
      title="Direct messages"
      description="Private staff conversations. Off until you switch it on."
      icon={LockKeyhole}
    >
      <div className="space-y-5">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="font-medium">Status:</span>
          <Badge variant={availability.active ? "default" : "outline"} data-testid="messages-status">
            {availability.active ? "On" : "Off"}
          </Badge>
          <Badge variant="outline">Encryption key: {availability.keyConfigured ? "set" : "not set"}</Badge>
          <Badge variant="outline">HTTPS: {https ? "yes" : "no"}</Badge>
        </div>

        <PageAlert severity="information" title="Only the people in a conversation can read it">
          Messages are encrypted in the database. No administrator — including super administrators — can open, export
          or search anyone&apos;s conversations, and message text never appears in the audit trail, notifications, emails
          or logs. HR requests belong in the Help desk, where they are tracked.
        </PageAlert>

        {!availability.keyConfigured ? (
          <PageAlert severity="warning" title="Encryption key not set">
            Add <code>MESSAGES_ENCRYPTION_KEY</code> (at least 32 characters, e.g. <code>openssl rand -base64 48</code>) to
            the server environment and redeploy before switching messages on.
          </PageAlert>
        ) : null}
        {!https ? (
          <PageAlert severity="warning" title="Waiting for HTTPS">
            This server is reached over plain HTTP, so messages can&apos;t be switched on yet. Switch them on after the
            HTTPS cut-over (when the app address starts with https://).
          </PageAlert>
        ) : null}

        <MessagesSettingsForm
          settings={availability.settings}
          canEdit={canEdit}
          canEnable={availability.keyConfigured && https}
        />
      </div>
    </SettingsSectionChrome>
  );
}

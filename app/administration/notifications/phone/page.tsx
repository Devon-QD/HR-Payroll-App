import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Smartphone } from "lucide-react";

import { SettingsSectionChrome } from "@/src/components/settings/settings-section-chrome";
import { requireCurrentUser } from "@/src/modules/auth/data/get-current-user";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { PhoneAlertsSettingForm } from "@/src/modules/notifications/components/phone-alerts-setting-form";
import { phoneAlertsAllowed } from "@/src/modules/notifications/services/phone-alerts";

export const metadata: Metadata = { title: "Phone alerts" };
export const dynamic = "force-dynamic";

/** Settings → Communication → Phone alerts. */
export default async function PhoneAlertsSettingPage() {
  const capabilities = await getUserCapabilities();
  if (!capabilities) redirect("/login");
  if (!capabilities.can("administration.view")) notFound();
  const user = await requireCurrentUser();
  const enabled = await phoneAlertsAllowed(user.organizationId);
  return (
    <SettingsSectionChrome title="Phone alerts" icon={Smartphone} description="A phone can buzz when something new is in the app, even while the app is closed.">
      <div className="max-w-3xl space-y-5">
        <section aria-labelledby="phone-alerts-what" className="space-y-2 rounded-xl border border-info/40 bg-info-bg p-4 text-sm">
          <h2 id="phone-alerts-what" className="font-semibold text-heading">What leaves this server</h2>
          <ul className="list-disc space-y-1 pl-5">
            <li>An empty alert goes through the phone maker&apos;s service: Apple, Google, Mozilla or Microsoft.</li>
            <li>It has no name, subject or message. The phone shows “You have something new. Open the app to see it.”</li>
            <li>The phone maker can see that this server alerted that phone, and when.</li>
            <li>A phone gets one alert at most every ten minutes.</li>
          </ul>
          <p>It needs two things: this server must be able to reach the internet, and phones must open the app at an https address they trust.</p>
        </section>
        {capabilities.canAny("administration.manage", "administration.manage_domain_setting") ? (
          <PhoneAlertsSettingForm key={String(enabled)} enabled={enabled} />
        ) : (
          <p className="text-sm">{enabled ? "On. People choose for themselves." : "Off. Nobody can turn on phone alerts."}</p>
        )}
      </div>
    </SettingsSectionChrome>
  );
}

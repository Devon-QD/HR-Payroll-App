import type { Metadata } from "next";

import { prisma } from "@/lib/prisma";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { requireCurrentUser } from "@/src/modules/auth/data/get-current-user";
import { InstallOnPhone, PhoneAlertsHere } from "@/src/modules/notifications/components/on-your-phone";
import { phoneAlertPublicKey, phoneAlertsAllowed } from "@/src/modules/notifications/services/phone-alerts";

export const metadata: Metadata = { title: "On your phone" };
export const dynamic = "force-dynamic";

/** Notifications → On your phone: the home screen, and alerts for this device. */
export default async function OnYourPhonePage() {
  const user = await requireCurrentUser();
  const [allowed, devices] = await Promise.all([
    phoneAlertsAllowed(user.organizationId),
    prisma.phoneAlertDevice.findMany({ where: { userId: user.id }, select: { endpoint: true } }),
  ]);
  const publicKey = allowed ? await phoneAlertPublicKey() : null;
  return (
    <PageShell size="md">
      <PageHeader title="On your phone" description="Open EdgeConnect like an app, and choose whether the phone tells you when something is new." />
      <InstallOnPhone />
      <section aria-labelledby="alerts-heading" className="space-y-3 rounded-xl border border-border bg-card p-5 text-sm shadow-card" data-testid="phone-alerts">
        <h2 id="alerts-heading" className="text-base font-semibold text-heading">Alerts on this device</h2>
        {publicKey ? (
          <>
            <p className="text-muted-foreground">
              The alert only says that something is new. It never says what, or who it is about, so it is safe on a locked screen.
            </p>
            <PhoneAlertsHere publicKey={publicKey} endpoints={devices.map((device) => device.endpoint)} />
          </>
        ) : (
          <p className="text-muted-foreground">Your organisation has not turned on phone alerts. An administrator can, in Settings → Communication → Phone alerts.</p>
        )}
      </section>
    </PageShell>
  );
}

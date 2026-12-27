"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  type InboxFormState,
  saveDigestSetting,
  saveNotificationPreferences,
} from "@/src/modules/communication/inbox/actions/inbox-actions";
import {
  type DigestSettings,
  NOTIFICATION_TYPES,
  type NotificationPreferences,
} from "@/src/modules/communication/inbox/lib/notification-preferences";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";

const idle: InboxFormState = { status: "idle", message: "" };

function useResult(state: InboxFormState) {
  const router = useRouter();
  useEffect(() => {
    if (state.status === "error") toast.error(state.message);
    if (state.status === "success") {
      toast.success(state.message);
      router.refresh();
    }
  }, [state, router]);
}

export function NotificationPreferencesForm({
  preferences,
  digestEnabled,
  orgDigestEnabled,
}: {
  preferences: NotificationPreferences;
  digestEnabled: boolean;
  orgDigestEnabled: boolean;
}) {
  const [state, action, pending] = useKeepValuesFormAction(saveNotificationPreferences, idle);
  useResult(state);

  return (
    <form onSubmit={action} className="space-y-6">
      <div className="overflow-x-auto rounded-xl border border-border">
        <table className="phone-cards w-full text-sm">
          <caption className="sr-only">Notification channels per type</caption>
          <thead className="bg-muted/50 text-left text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th scope="col" className="px-4 py-2.5 font-semibold">Type</th>
              <th scope="col" className="w-24 px-4 py-2.5 text-center font-semibold">In the app</th>
              <th scope="col" className="w-24 px-4 py-2.5 text-center font-semibold">Email</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {NOTIFICATION_TYPES.map((type) => (
              <tr key={type.key}>
                <th scope="row" className="px-4 py-3 text-left font-normal">
                  <span className="block font-medium text-foreground">{type.label}</span>
                  <span className="block text-xs text-muted-foreground">{type.description}</span>
                </th>
                <td data-label="In the app" className="px-4 py-3 text-center">
                  <input
                    type="checkbox"
                    name={`${type.key}.inApp`}
                    defaultChecked={preferences[type.key].inApp}
                    aria-label={`${type.label}: in the app`}
                    className="size-4 accent-[var(--primary)]"
                  />
                </td>
                <td data-label="Email" className="px-4 py-3 text-center">
                  <input
                    type="checkbox"
                    name={`${type.key}.email`}
                    defaultChecked={preferences[type.key].email}
                    aria-label={`${type.label}: email`}
                    className="size-4 accent-[var(--primary)]"
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted-foreground">
        These apply to inbox, workflow and announcement notifications. New work and final decisions always show in the app. Your inbox always lists what is waiting on you, whatever you choose
        here. Older notification types (letters, payslips, assets) keep their current behaviour for now.
      </p>

      <label className="flex items-start gap-3 rounded-xl border border-border p-4">
        <input
          type="checkbox"
          name="digestEnabled"
          defaultChecked={digestEnabled}
          className="mt-0.5 size-4 accent-[var(--primary)]"
        />
        <span>
          <span className="block text-sm font-medium">Daily digest email</span>
          <span className="block text-xs text-muted-foreground">
            One email a day listing what is waiting on you, only when something is.{" "}
            {orgDigestEnabled
              ? "Your organisation sends digests."
              : "Your organisation has not switched digests on yet, so none are sent."}
          </span>
        </span>
      </label>

      <Button type="submit" disabled={pending}>
        {pending ? "Saving…" : "Save preferences"}
      </Button>
    </form>
  );
}

export function DigestSettingForm({ settings }: { settings: DigestSettings }) {
  const [state, action, pending] = useKeepValuesFormAction(saveDigestSetting, idle);
  useResult(state);
  return (
    <form onSubmit={action} className="flex flex-col gap-4 sm:flex-row sm:items-end">
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="enabled" defaultChecked={settings.enabled} className="size-4 accent-[var(--primary)]" />
        Send daily digests to people who opt in
      </label>
      <div>
        <label htmlFor="hourLocal" className="text-sm font-medium">
          Hour (Trinidad time)
        </label>
        <Input id="hourLocal" name="hourLocal" type="number" min={0} max={23} defaultValue={settings.hourLocal} className="mt-1.5 w-24" />
      </div>
      <Button type="submit" variant="outline" disabled={pending}>
        {pending ? "Saving…" : "Save"}
      </Button>
    </form>
  );
}

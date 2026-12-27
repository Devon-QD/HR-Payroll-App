"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { SaveIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { submitKeepingValues } from "@/src/lib/use-keep-values-form-action";
import { useToastAction } from "@/src/lib/use-toast-action";
import { type PhoneAlertState, savePhoneAlertsSetting } from "@/src/modules/notifications/actions/phone-alerts";

const idle: PhoneAlertState = { status: "idle", message: "" };

/** Settings → Communication → Phone alerts: the organisation's switch. */
export function PhoneAlertsSettingForm({ enabled }: { enabled: boolean }) {
  const router = useRouter();
  const [value, setValue] = useState(enabled);
  const [run, pending] = useToastAction(savePhoneAlertsSetting, idle, () => router.refresh());
  return (
    <form onSubmit={submitKeepingValues(run)} data-testid="phone-alerts-setting" className="space-y-4 rounded-xl border border-border bg-card p-5 shadow-card">
      <label className="flex items-start gap-3 text-sm">
        <input type="checkbox" name="enabled" checked={value} onChange={(event) => setValue(event.target.checked)} disabled={pending} className="mt-0.5 size-4" />
        <span>
          <span className="font-medium text-heading">Let people turn on phone alerts</span>
          <span className="mt-0.5 block text-xs text-muted-foreground">Nobody is alerted until they turn it on themselves, on their own phone.</span>
        </span>
      </label>
      <div className="flex justify-end">
        <Button type="submit" disabled={pending || value === enabled}>
          <SaveIcon />
          {pending ? "Saving…" : "Save"}
        </Button>
      </div>
    </form>
  );
}

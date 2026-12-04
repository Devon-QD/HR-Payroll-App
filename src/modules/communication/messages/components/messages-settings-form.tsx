"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  type MessagesSettingsState,
  saveMessagesSettings,
} from "@/src/modules/communication/messages/actions/messages-settings-actions";
import { type MessagesSettings, RETENTION_CHOICES } from "@/src/modules/communication/messages/lib/message-rules";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";

const idle: MessagesSettingsState = { status: "idle", message: "" };

export function MessagesSettingsForm({
  settings,
  canEdit,
  canEnable,
}: {
  settings: MessagesSettings;
  canEdit: boolean;
  /** Key configured and HTTPS: switching on is allowed. */
  canEnable: boolean;
}) {
  const router = useRouter();
  const [state, action, pending] = useKeepValuesFormAction(saveMessagesSettings, idle);
  useEffect(() => {
    if (state.status === "error") toast.error(state.message);
    if (state.status === "success") {
      toast.success(state.message);
      router.refresh();
    }
  }, [state, router]);

  return (
    <form onSubmit={action} className="space-y-5" data-testid="messages-settings-form">
      <label className="flex items-start gap-3 rounded-xl border border-border p-4">
        <input
          type="checkbox"
          name="enabled"
          defaultChecked={settings.enabled}
          disabled={!canEdit || (!canEnable && !settings.enabled)}
          className="mt-0.5 size-4 accent-[var(--primary)]"
        />
        <span>
          <span className="block text-sm font-medium">Turn on direct messages for staff</span>
          <span className="block text-xs text-muted-foreground">
            Adds Messages to everyone&apos;s sidebar. Board members are never included. While this is off, Messages
            doesn&apos;t exist for anyone (pages and API answer “not found”); existing conversations are kept.
          </span>
        </span>
      </label>

      <div className="space-y-1.5">
        <label htmlFor="retentionDays" className="text-sm font-medium">
          Keep messages for
        </label>
        <select
          id="retentionDays"
          name="retentionDays"
          defaultValue={settings.retentionDays == null ? "keep" : String(settings.retentionDays)}
          disabled={!canEdit}
          className="block h-9 w-full max-w-xs rounded-lg border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
        >
          {RETENTION_CHOICES.map((choice) => (
            <option key={choice.label} value={choice.days == null ? "keep" : String(choice.days)}>
              {choice.label}
            </option>
          ))}
        </select>
        <p className="text-xs text-muted-foreground">
          With a period set, a daily job clears the text of older messages (a “removed” marker stays). Default: keep.
        </p>
      </div>

      {canEdit ? (
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : "Save"}
        </Button>
      ) : (
        <p className="text-sm text-muted-foreground">Only administrators who manage settings can change this.</p>
      )}
    </form>
  );
}

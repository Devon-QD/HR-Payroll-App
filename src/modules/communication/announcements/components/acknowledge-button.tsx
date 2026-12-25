"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  acknowledgeAnnouncement,
  type AnnouncementFormState,
} from "@/src/modules/communication/announcements/actions/manage-announcements";
import { notifyInboxChanged } from "@/src/modules/communication/inbox/hooks/use-inbox-badge";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";

const idle: AnnouncementFormState = { status: "idle", message: "" };

/** "I have read and understood" — records the acknowledgement of the version shown. */
export function AcknowledgeAnnouncementButton({
  announcementId,
  acknowledged,
  size = "default",
}: {
  announcementId: string;
  acknowledged: boolean;
  size?: "default" | "sm";
}) {
  const router = useRouter();
  const [state, action, pending] = useKeepValuesFormAction(acknowledgeAnnouncement, idle, { resetOnSuccess: true });

  useEffect(() => {
    if (state.status === "error") toast.error(state.message);
    if (state.status === "success") {
      toast.success(state.message);
      notifyInboxChanged();
      router.refresh();
    }
  }, [state, router]);

  if (acknowledged || state.status === "success") {
    return (
      <p className="inline-flex items-center gap-1.5 text-sm font-medium text-success" data-testid="announcement-acknowledged">
        <CheckCircle2 className="size-4" aria-hidden />
        You acknowledged this
      </p>
    );
  }

  return (
    <form onSubmit={action}>
      <input type="hidden" name="announcementId" value={announcementId} />
      <Button type="submit" size={size} disabled={pending}>
        <CheckCircle2 />
        {pending ? "Saving…" : "I have read and understood"}
      </Button>
    </form>
  );
}

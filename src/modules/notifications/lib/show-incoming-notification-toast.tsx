import { toast as sonnerToast } from "sonner";

import { IncomingNotificationToast } from "@/src/modules/notifications/components/incoming-notification-toast";
import type { AppNotification } from "@/src/types/notifications";

const TOAST_DURATION_MS = 12_000;

export function showIncomingNotificationToast(
  notification: AppNotification,
  {
    onOpen,
  }: {
    onOpen: () => void;
  },
) {
  sonnerToast.custom(
    (toastId) => (
      <IncomingNotificationToast
        notification={notification}
        onOpen={() => {
          sonnerToast.dismiss(toastId);
          onOpen();
        }}
        onDismiss={() => {
          sonnerToast.dismiss(toastId);
        }}
      />
    ),
    {
      id: `incoming-notification-${notification.id}`,
      duration: TOAST_DURATION_MS,
      position: "bottom-right",
      unstyled: true,
      closeButton: false,
    },
  );
}

"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { Pencil } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { PageActionsEnd } from "@/src/components/layout/page-actions";
import { OverflowMenu } from "@/src/components/overflow-menu";
import { processSystemEmailQueue } from "@/src/modules/admin/actions/manage-system-email";

export function SystemEmailHeaderActions() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  return (
    <PageActionsEnd>
      <Button
        nativeButton={false}
        render={<Link href="/administration/notifications/email/setup" />}
      >
        <Pencil />
        Configure SMTP
      </Button>
      <OverflowMenu
        label="System email actions"
        items={[
          {
            key: "process-queue",
            label: pending ? "Processing…" : "Process queue",
            disabled: pending,
            onSelect: () => {
              startTransition(async () => {
                try {
                  const result = await processSystemEmailQueue();
                  if (!result.ok) {
                    toast.error(result.message);
                    return;
                  }
                  toast.success("Waiting emails have been sent.");
                  router.refresh();
                } catch (error) {
                  console.error(error);
                  toast.error("The waiting emails couldn't be sent. Check the email server settings and try again.");
                }
              });
            },
          },
        ]}
      />
    </PageActionsEnd>
  );
}

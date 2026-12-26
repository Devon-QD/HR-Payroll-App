"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { Save } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useConfirmSubmit } from "@/src/components/app/overlays/confirm-dialog";
import { type DeskFormState, saveHelpDeskSettings } from "@/src/modules/communication/helpdesk/actions/help-desk-actions";
import { DESKS, DESK_CATEGORIES } from "@/src/modules/communication/helpdesk/lib/help-desk-catalogue";
import { afterChecks, useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";

const idle: DeskFormState = { status: "idle", message: "" };
const selectClass = "mt-1 h-9 w-full rounded-md border border-input bg-card px-2.5 text-sm text-foreground";

export function DeskSettingsForm({
  targets,
  autoCloseDays,
  holders,
  lead,
  backup,
}: {
  targets: Record<string, { firstReplyDays: number; resolutionDays: number }>;
  autoCloseDays: number;
  /** Everyone holding desk.confidential (only they can be named). */
  holders: { id: string; name: string }[];
  lead: string | null;
  backup: string | null;
}) {
  const router = useRouter();
  const [state, onSubmit, pending] = useKeepValuesFormAction(saveHelpDeskSettings, idle);
  const confirm = useConfirmSubmit();
  useEffect(() => {
    if (state.status === "error") toast.error(state.message);
    if (state.status === "success") {
      toast.success(state.message);
      router.refresh();
    }
  }, [state, router]);

  return (
    <form
      onSubmit={afterChecks(confirm.handler({
        title: "Save help desk settings?",
        description: "New targets apply to requests opened from now on. Open requests keep the targets they started with.",
        confirmLabel: "Save",
      }), onSubmit)}
      className="space-y-6"
    >
      {DESKS.map((desk) => (
        <section key={desk.code} className="rounded-2xl border border-border bg-card p-5 shadow-xs" aria-labelledby={`desk-${desk.code}`}>
          <h2 id={`desk-${desk.code}`} className="text-base font-semibold text-heading">
            {desk.label} · response-time targets
          </h2>
          <p className="mb-3 text-sm text-muted-foreground">In working days (Monday to Friday, organisation holidays excluded).</p>
          <div className="overflow-x-auto">
            <table className="phone-cards w-full min-w-[32rem] text-sm">
              <thead>
                <tr className="text-left text-xs text-muted-foreground">
                  <th className="py-2 pr-3 font-medium">Category</th>
                  <th className="w-36 py-2 pr-3 font-medium">First reply</th>
                  <th className="w-36 py-2 font-medium">Resolution</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {DESK_CATEGORIES.filter((c) => c.desk === desk.code).map((c) => (
                  <tr key={c.code}>
                    <td className="py-2 pr-3">{c.label}</td>
                    <td data-label="First reply" className="py-2 pr-3">
                      <Input
                        type="number"
                        min={1}
                        max={60}
                        name={`first.${c.code}`}
                        aria-label={`${c.label}: first reply (working days)`}
                        defaultValue={targets[c.code]?.firstReplyDays ?? c.firstReplyDays}
                        required
                      />
                    </td>
                    <td data-label="Resolution" className="py-2">
                      <Input
                        type="number"
                        min={1}
                        max={60}
                        name={`resolution.${c.code}`}
                        aria-label={`${c.label}: resolution (working days)`}
                        defaultValue={targets[c.code]?.resolutionDays ?? c.resolutionDays}
                        required
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ))}

      <section className="grid gap-5 rounded-2xl border border-border bg-card p-5 shadow-xs sm:grid-cols-3">
        <div>
          <label htmlFor="autoCloseDays" className="text-sm font-semibold text-heading">
            Auto-close after resolved
          </label>
          <Input id="autoCloseDays" name="autoCloseDays" type="number" min={1} max={30} defaultValue={autoCloseDays} className="mt-1" required />
          <p className="mt-1 text-xs text-muted-foreground">Days without a reply before a resolved request closes.</p>
        </div>
        <div>
          <label htmlFor="confidentialLead" className="text-sm font-semibold text-heading">
            Confidential lead
          </label>
          <select id="confidentialLead" name="confidentialLead" defaultValue={lead ?? ""} className={selectClass}>
            <option value="">Everyone with the confidential permission</option>
            {holders.map((h) => (
              <option key={h.id} value={h.id}>
                {h.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="confidentialBackup" className="text-sm font-semibold text-heading">
            Confidential backup
          </label>
          <select id="confidentialBackup" name="confidentialBackup" defaultValue={backup ?? ""} className={selectClass}>
            <option value="">None</option>
            {holders.map((h) => (
              <option key={h.id} value={h.id}>
                {h.name}
              </option>
            ))}
          </select>
          <p className="mt-1 text-xs text-muted-foreground">
            Employees choose lead or backup for grievances and health matters. Only people with “Handle confidential HR
            requests” can be named; administrators do not get it automatically.
          </p>
        </div>
      </section>

      <div className="flex justify-end">
        <Button type="submit" disabled={pending}>
          <Save />
          {pending ? "Saving…" : "Save settings"}
        </Button>
      </div>
      {confirm.dialog}
    </form>
  );
}

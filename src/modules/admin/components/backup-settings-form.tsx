"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { HardDrive, Network, Play, PlugZap } from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatDisplayDate } from "@/src/lib/format";
import { requestBackupRun, saveBackupSettings, type BackupFormState } from "@/src/modules/admin/actions/backup-settings";
import type { BackupPageData, BackupRunRow } from "@/src/modules/admin/data/backup-settings";
import { BACKUP_RUN_LABELS, copyStateLabel, displayShare } from "@/src/modules/admin/lib/backup-settings";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";
import { APP_TIME_ZONE } from "@/src/lib/today";
import { UnsavedFormGuard } from "@/src/components/layout/form-save-bar";

const idle: BackupFormState = { status: "idle", message: "" };

function useResultToast(state: BackupFormState, onSuccess?: () => void) {
  useEffect(() => {
    if (state.status === "success") {
      toast.success(state.message);
      onSuccess?.();
    } else if (state.status === "error") toast.error(state.message);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when a new result arrives
  }, [state]);
}

function Field({ id, label, hint, error, children }: { id: string; label: string; hint?: string; error?: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-sm font-medium text-heading">
        {label}
      </label>
      {children}
      {error ? <p className="text-xs text-destructive">{error}</p> : hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

function Toggle({ name, checked, onChange, disabled, title, description, icon: Icon, testId }: {
  name: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled: boolean;
  title: string;
  description: string;
  icon: typeof HardDrive;
  testId: string;
}) {
  return (
    <label className="flex cursor-pointer items-start gap-3">
      <input type="checkbox" name={name} checked={checked} onChange={(e) => onChange(e.target.checked)} disabled={disabled} className="mt-0.5 size-5" data-testid={testId} />
      <span>
        <span className="flex items-center gap-1.5 text-sm font-semibold text-heading">
          <Icon className="size-4 text-muted-foreground" aria-hidden />
          {title}
        </span>
        <span className="block text-sm text-muted-foreground">{description}</span>
      </span>
    </label>
  );
}

export function BackupSettingsForm({ data, canChange }: { data: BackupPageData; canChange: boolean }) {
  const router = useRouter();
  const [state, onSubmit, pending] = useKeepValuesFormAction(saveBackupSettings, idle);
  const [usb, setUsb] = useState(data.usb.enabled);
  const [network, setNetwork] = useState(data.network.enabled);
  useResultToast(state, () => router.refresh());
  const errors = state.fieldErrors ?? {};
  const disabled = !canChange || pending;
  return (
    <form
      // Not a plain form action: that resets every field afterwards, which
      // would wipe what was typed when a field is refused.
      onSubmit={onSubmit}
      className="space-y-5"
      data-testid="backup-settings-form"
    >
        <UnsavedFormGuard state={state} />
      <section className="space-y-3 rounded-xl border border-border bg-card p-5">
        <Toggle
          name="usbEnabled"
          checked={usb}
          onChange={setUsb}
          disabled={disabled}
          icon={HardDrive}
          title="Copy to a USB drive"
          description="Plug the drive into the server and leave it there. Each night the backup is copied to it and checked, and the drive is safely ejected."
          testId="backup-usb-toggle"
        />
        {usb ? (
          <div className="pl-8">
            <Field id="usbLabel" label="Drive label" hint="The name the drive shows on a computer. Rename the drive to this, or type its current name." error={errors.usbLabel}>
              <Input id="usbLabel" name="usbLabel" defaultValue={data.usb.label} disabled={disabled} className="max-w-48" />
            </Field>
          </div>
        ) : (
          <input type="hidden" name="usbLabel" value={data.usb.label} />
        )}
      </section>

      <section className="space-y-3 rounded-xl border border-border bg-card p-5">
        <Toggle
          name="networkEnabled"
          checked={network}
          onChange={setNetwork}
          disabled={disabled}
          icon={Network}
          title="Copy to a network folder (Windows share or NAS)"
          description="A shared folder on a NAS (Synology, QNAP…) or another computer on the office network. Ideally in a different room or building from the server."
          testId="backup-network-toggle"
        />
        <div className={network ? "grid gap-3 pl-8 sm:grid-cols-2" : "hidden"}>
          <Field id="networkPath" label="Shared folder" hint="As you'd type it in Windows, e.g. \\nas\backups" error={errors.networkPath}>
            <Input
              id="networkPath"
              name="networkPath"
              defaultValue={data.network.share ? displayShare(data.network.share, "") : ""}
              placeholder="\\nas\backups"
              disabled={disabled}
              autoComplete="off"
            />
          </Field>
          <Field id="networkFolder" label="Folder inside it" hint="Created if it doesn't exist." error={errors.networkFolder}>
            <Input id="networkFolder" name="networkFolder" defaultValue={data.network.folder} disabled={disabled} autoComplete="off" />
          </Field>
          <Field id="username" label="User name" hint="An account on the NAS that can write to this folder." error={errors.username}>
            <Input id="username" name="username" defaultValue={data.network.username} disabled={disabled} autoComplete="off" />
          </Field>
          <Field
            id="password"
            label="Password"
            hint={data.network.hasPassword ? "Saved. Leave empty to keep it." : "Stored encrypted; never shown again."}
            error={errors.password}
          >
            <Input id="password" name="password" type="password" placeholder={data.network.hasPassword ? "••••••••" : ""} disabled={disabled} autoComplete="new-password" />
          </Field>
          <Field id="domain" label="Domain or workgroup (optional)" hint="Only if your network uses one, e.g. WORKGROUP." error={errors.domain}>
            <Input id="domain" name="domain" defaultValue={data.network.domain} disabled={disabled} autoComplete="off" />
          </Field>
        </div>
      </section>

      {canChange ? (
        <Button type="submit" disabled={pending} data-testid="backup-save">
          {pending ? "Saving…" : "Save"}
        </Button>
      ) : (
        <p className="text-xs text-muted-foreground">Only administrators can change this.</p>
      )}
    </form>
  );
}

export function BackupRequestButtons({ pendingRun, canChange }: { pendingRun: BackupRunRow | null; canChange: boolean }) {
  const router = useRouter();
  const [state, action, busy] = useKeepValuesFormAction(requestBackupRun, idle, { resetOnSuccess: true });
  useResultToast(state, () => router.refresh());
  // While the server hasn't finished, look again every 20 seconds. Not during a
  // restore or update: the app goes away under the page, and those have their own progress.
  const follow = pendingRun?.kind === "BACKUP" || pendingRun?.kind === "TEST";
  useEffect(() => {
    if (!follow) return;
    const timer = setInterval(() => router.refresh(), 20_000);
    return () => clearInterval(timer);
  }, [follow, router]);
  const disabled = !canChange || busy || Boolean(pendingRun);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <form onSubmit={action}>
        <input type="hidden" name="kind" value="TEST" />
        <Button type="submit" variant="outline" size="sm" disabled={disabled} data-testid="backup-test">
          <PlugZap />
          Test drive and share
        </Button>
      </form>
      <form onSubmit={action}>
        <input type="hidden" name="kind" value="BACKUP" />
        <Button type="submit" variant="outline" size="sm" disabled={disabled} data-testid="backup-now">
          <Play />
          Back up now
        </Button>
      </form>
      {pendingRun ? (
        <span className="text-sm text-muted-foreground" role="status" data-testid="backup-pending">
          {BACKUP_RUN_LABELS[pendingRun.kind]} {pendingRun.status === "RUNNING" ? "running…" : "waiting for the server (up to 5 minutes)…"}
        </span>
      ) : null}
    </div>
  );
}

export const BACKUP_STATUS_BADGE: Record<string, { label: string; variant: "secondary" | "outline" | "destructive" }> = {
  OK: { label: "OK", variant: "secondary" },
  PARTIAL: { label: "Partly done", variant: "outline" },
  FAILED: { label: "Failed", variant: "destructive" },
  REQUESTED: { label: "Waiting", variant: "outline" },
  RUNNING: { label: "Running", variant: "outline" },
};

function size(bytes: number | null) {
  if (!bytes) return "—";
  return bytes > 1_000_000 ? `${(bytes / 1_000_000).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1000))} KB`;
}

export function BackupRunsTable({ runs }: { runs: BackupRunRow[] }) {
  if (!runs.length) {
    return <p className="text-sm text-muted-foreground">No backups recorded here yet. The nightly backup at 02:00 adds a line each night.</p>;
  }
  return (
    <div className="overflow-x-auto">
      <table className="phone-cards w-full text-left text-sm" data-testid="backup-runs">
        <thead className="text-xs text-muted-foreground">
          <tr>
            <th className="py-2 pr-3 font-medium">When</th>
            <th className="py-2 pr-3 font-medium">What</th>
            <th className="py-2 pr-3 font-medium">Result</th>
            <th className="py-2 pr-3 font-medium">USB drive</th>
            <th className="py-2 pr-3 font-medium">Network folder</th>
            <th className="py-2 font-medium">Size</th>
          </tr>
        </thead>
        <tbody>
          {runs.map((run) => {
            const badge = BACKUP_STATUS_BADGE[run.status] ?? { label: run.status, variant: "outline" as const };
            return (
              <tr key={run.id} className="border-t border-border align-top">
                <td className="py-2 pr-3 whitespace-nowrap tabular-nums">
                  {formatDisplayDate(run.requestedAt)}{" "}
                  <span className="text-muted-foreground">
                    {new Date(run.requestedAt).toLocaleTimeString("en-TT", { hour: "2-digit", minute: "2-digit", timeZone: APP_TIME_ZONE })}
                  </span>
                </td>
                <td data-label="What" className="py-2 pr-3">
                  {run.kind !== "BACKUP" ? BACKUP_RUN_LABELS[run.kind] : run.trigger === "REQUESTED" ? "Backup (asked for)" : "Nightly backup"}
                  {run.requestedBy ? <span className="block text-xs text-muted-foreground">by {run.requestedBy}</span> : null}
                </td>
                <td data-label="Result" className="py-2 pr-3">
                  <Badge variant={badge.variant}>{badge.label}</Badge>
                  {run.detail && run.status !== "OK" ? <span className="block max-w-64 text-xs text-muted-foreground">{run.detail}</span> : null}
                </td>
                <td data-label="USB drive" className="py-2 pr-3">{copyStateLabel(run.usbState)}</td>
                <td data-label="Network folder" className="py-2 pr-3">{copyStateLabel(run.networkState)}</td>
                <td data-label="Size" className="py-2 tabular-nums">{run.kind === "BACKUP" ? size(run.bytes) : "—"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

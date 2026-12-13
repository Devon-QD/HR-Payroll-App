"use client";

import Link from "next/link";
import { useActionState, useEffect, useState } from "react";
import { CircleAlert, CircleCheck, Download, LoaderCircle, RefreshCw } from "lucide-react";

import { Button } from "@/components/ui/button";
import { checkForUpdates, installUpdate, type InstallUpdateState } from "@/src/modules/admin/actions/app-updates";
import { isUpdateUnderway, type UpdateRunView } from "@/src/modules/admin/lib/app-update-run";
import type { UpdateCheck } from "@/src/modules/admin/lib/app-updates";

type InstallMode = "ready" | "not-set-up" | "not-allowed";
/** Set when a two-step check is needed before installing. */
export type UpdateVerify = { href: string; setUp: boolean } | null;
const LINK = "font-medium text-primary underline-offset-4 hover:underline";
const idle: InstallUpdateState = { status: "idle", message: "" };
const POLL_MS = 5_000;

function ByHand() {
  return (
    <div className="space-y-2">
      <p className="text-sm text-muted-foreground">
        This server isn&apos;t set up to install updates from here yet. Whoever looks after the server can switch it on, or install the update by hand:
      </p>
      <ol className="list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
        <li>
          Make a backup in <Link href="/settings/backups" className={LINK}>Settings → Backups</Link>.
        </li>
        <li>In Portainer, open this app&apos;s stack and choose Pull and redeploy.</li>
        <li>Wait a few minutes, then check again here.</li>
      </ol>
    </div>
  );
}

function Install({ version, mode, verify }: { version: string; mode: InstallMode; verify: UpdateVerify }) {
  const [state, install, pending] = useActionState(installUpdate, idle);
  const [confirming, setConfirming] = useState(false);
  if (mode === "not-set-up") return <ByHand />;
  if (mode === "not-allowed") return <p className="text-sm text-muted-foreground">Only system administrators can install updates.</p>;
  if (verify) {
    return (
      <p className="text-sm text-muted-foreground" data-testid="update-verify">
        <a href={verify.href} className={LINK}>{verify.setUp ? "Set up two-step verification" : "Confirm it\u2019s you"}</a>
        {verify.setUp ? " first; installing an update needs it." : " with a two-step code to install this update."}
      </p>
    );
  }
  if (!confirming) {
    return (
      <Button type="button" onClick={() => setConfirming(true)} data-testid="install-update">
        <Download aria-hidden />
        Install {version}
      </Button>
    );
  }
  return (
    <form action={install} className="space-y-3 rounded-lg border border-border p-4" data-testid="confirm-update">
      <input type="hidden" name="version" value={version} />
      <p className="text-sm text-heading">
        The server makes a backup first, then installs {version}. It takes about 10 minutes. Near the end the app restarts and is unavailable for a minute or two, so ask people to save their work.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={pending} data-testid="confirm-install">
          {pending ? "Starting…" : "Back up and install"}
        </Button>
        <Button type="button" variant="outline" disabled={pending} onClick={() => setConfirming(false)}>
          Cancel
        </Button>
      </div>
      {state.status === "error" ? (
        <p className="text-sm text-destructive" role="alert">
          {state.message}
        </p>
      ) : null}
    </form>
  );
}

function Result({ result, mode, verify }: { result: UpdateCheck; mode: InstallMode; verify: UpdateVerify }) {
  if (result.status === "unknown") {
    return (
      <p className="flex items-start gap-2 text-sm text-destructive">
        <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
        {result.message}
      </p>
    );
  }
  if (result.status !== "available") {
    return (
      <p className="flex items-start gap-2 text-sm font-medium text-heading">
        <CircleCheck className="mt-0.5 size-4 shrink-0" aria-hidden />
        {result.status === "current"
          ? `You have the latest version, ${result.latest}.`
          : `You have ${result.running}, which is newer than the released version, ${result.latest}.`}
      </p>
    );
  }
  return (
    <div className="space-y-4">
      <p className="flex items-start gap-2 text-sm font-semibold text-heading">
        <Download className="mt-0.5 size-4 shrink-0" aria-hidden />
        Version {result.latest} is available. You have {result.running}.
      </p>
      {result.missing.length ? (
        <div className="space-y-2">
          <h3 className="text-sm font-medium text-heading">What you would get</h3>
          <ul className="max-h-80 space-y-1.5 overflow-y-auto text-sm text-muted-foreground">
            {result.missing.map((entry) => (
              <li key={entry.version}>
                <span className="font-medium text-heading">{entry.version}</span>
                {entry.title ? ` · ${entry.title}` : ""}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <div className="border-t border-border pt-4">
        <Install version={result.latest} mode={mode} verify={verify} />
      </div>
    </div>
  );
}

/** Follows the update while the app restarts under this page, then reloads into the new version. */
function Underway({ run, runningVersion }: { run: UpdateRunView; runningVersion: string }) {
  const [detail, setDetail] = useState(run.detail);
  const [away, setAway] = useState(false);
  useEffect(() => {
    let stopped = false;
    const timer = setInterval(async () => {
      try {
        const response = await fetch("/settings/updates/status", { cache: "no-store" });
        if (!response.ok || response.redirected) throw new Error("not back yet");
        const now = (await response.json()) as { version: string; run: UpdateRunView | null };
        if (stopped) return;
        setAway(false);
        setDetail(now.run?.detail ?? null);
        if (now.version !== runningVersion || !isUpdateUnderway(now.run)) window.location.reload();
      } catch {
        if (!stopped) setAway(true);
      }
    }, POLL_MS);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [runningVersion]);
  return (
    <div className="flex items-start gap-2 text-sm" role="status" data-testid="update-underway">
      <LoaderCircle className="mt-0.5 size-4 shrink-0 animate-spin" aria-hidden />
      <div>
        <p className="font-semibold text-heading">Updating to {run.version}</p>
        <p className="text-muted-foreground">{away ? "The app is restarting. This page comes back by itself." : detail}</p>
        {!away ? <p className="text-muted-foreground">You can leave this page; the update carries on.</p> : null}
      </div>
    </div>
  );
}

function LastRun({ run }: { run: UpdateRunView }) {
  const ok = run.status === "OK";
  const Icon = ok ? CircleCheck : CircleAlert;
  return (
    <p className={`flex items-start gap-2 text-sm ${ok ? "text-muted-foreground" : "text-destructive"}`} data-testid="last-update" data-status={run.status}>
      <Icon className="mt-0.5 size-4 shrink-0" aria-hidden />
      <span>
        {ok ? "Last update: " : `The update to ${run.version} didn't finish. `}
        {run.detail}
      </span>
    </p>
  );
}

export function UpdatePanel({
  running,
  runningVersion,
  install,
  verify,
  latestRun,
}: {
  running: string;
  runningVersion: string;
  install: InstallMode;
  verify: UpdateVerify;
  latestRun: UpdateRunView | null;
}) {
  const [result, check, checking] = useActionState<UpdateCheck | null>(() => checkForUpdates(), null);
  const underway = isUpdateUnderway(latestRun);
  return (
    <section className="space-y-4 rounded-xl border border-border bg-card p-5" data-testid="app-updates">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-heading">This app is on {running}</h2>
          <p className="text-sm text-muted-foreground">Checking only looks on GitHub. Nothing is installed until you choose to.</p>
        </div>
        {underway ? null : (
          <form action={check}>
            <Button type="submit" variant={result?.status === "available" ? "outline" : "default"} disabled={checking} data-testid="check-for-updates">
              <RefreshCw className={checking ? "animate-spin" : undefined} aria-hidden />
              {checking ? "Checking…" : "Check for updates"}
            </Button>
          </form>
        )}
      </div>
      {underway && latestRun ? <Underway key={latestRun.id} run={latestRun} runningVersion={runningVersion} /> : null}
      {!underway && latestRun && !result ? <LastRun run={latestRun} /> : null}
      <div aria-live="polite" data-testid="update-result" data-status={result && !checking && !underway ? result.status : "none"}>
        {result && !checking && !underway ? <Result result={result} mode={install} verify={verify} /> : null}
      </div>
    </section>
  );
}

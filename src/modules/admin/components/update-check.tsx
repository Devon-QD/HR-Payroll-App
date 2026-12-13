"use client";

import Link from "next/link";
import { useActionState } from "react";
import { CircleAlert, CircleCheck, Download, RefreshCw } from "lucide-react";

import { Button } from "@/components/ui/button";
import { checkForUpdates } from "@/src/modules/admin/actions/app-updates";
import type { UpdateCheck } from "@/src/modules/admin/lib/app-updates";

function Available({ result }: { result: Extract<UpdateCheck, { status: "available" }> }) {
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
      <div className="space-y-2 border-t border-border pt-4">
        <h3 className="text-sm font-medium text-heading">To install it</h3>
        <ol className="list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
          <li>
            Make a backup in{" "}
            <Link href="/settings/backups" className="font-medium text-primary underline-offset-4 hover:underline">
              Settings → Backups
            </Link>
            .
          </li>
          <li>In Portainer, open this app&apos;s stack and choose Pull and redeploy.</li>
          <li>Wait a few minutes, then check again here. The app is briefly unavailable while it restarts.</li>
        </ol>
      </div>
    </div>
  );
}

function Result({ result }: { result: UpdateCheck }) {
  if (result.status === "available") return <Available result={result} />;
  if (result.status === "unknown") {
    return (
      <p className="flex items-start gap-2 text-sm text-destructive">
        <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
        {result.message}
      </p>
    );
  }
  return (
    <p className="flex items-start gap-2 text-sm font-medium text-heading">
      <CircleCheck className="mt-0.5 size-4 shrink-0" aria-hidden />
      {result.status === "current"
        ? `You have the latest version, ${result.latest}.`
        : `You have ${result.running}, which is newer than the released version, ${result.latest}.`}
    </p>
  );
}

export function UpdateCheckPanel({ running }: { running: string }) {
  const [result, check, checking] = useActionState<UpdateCheck | null>(() => checkForUpdates(), null);
  return (
    <section className="space-y-4 rounded-xl border border-border bg-card p-5" data-testid="app-updates">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-heading">This app is on {running}</h2>
          <p className="text-sm text-muted-foreground">Checking only looks on GitHub. It doesn&apos;t change anything.</p>
        </div>
        <form action={check}>
          <Button type="submit" disabled={checking} data-testid="check-for-updates">
            <RefreshCw className={checking ? "animate-spin" : undefined} aria-hidden />
            {checking ? "Checking…" : "Check for updates"}
          </Button>
        </form>
      </div>
      <div aria-live="polite" data-testid="update-result" data-status={result && !checking ? result.status : "none"}>
        {result && !checking ? <Result result={result} /> : null}
      </div>
    </section>
  );
}

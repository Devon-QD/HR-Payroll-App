"use client";

import Link from "next/link";

import { Button } from "@/components/ui/button";
import { SetupProgress } from "@/src/modules/admin/components/setup-progress";
import { nextStepText } from "@/src/modules/admin/lib/setup-checklist";

export type HomeSetup = { done: number; total: number; next: string };

/** What is left before the first pay run. Goes away by itself; hiding is undone in Customise Home. */
export function SetupCard({ setup, onHide }: { setup: HomeSetup; onHide: () => void }) {
  return (
    <section
      aria-labelledby="home-setup"
      data-testid="home-setup"
      className="flex flex-wrap items-center gap-x-6 gap-y-3 rounded-xl border bg-card p-4 shadow-card sm:px-5"
    >
      <div className="min-w-0 flex-1 basis-72 space-y-2">
        <div className="flex flex-wrap items-baseline gap-x-3">
          <h2 id="home-setup" className="text-base font-semibold text-heading">Get set up</h2>
          <span className="text-sm text-muted-foreground">{setup.done} of {setup.total} done</span>
        </div>
        <SetupProgress done={setup.done} total={setup.total} />
        <p className="text-sm">Next: <span className="font-semibold">{nextStepText(setup.next)}</span></p>
      </div>
      <div className="flex gap-2">
        <Button size="lg" nativeButton={false} render={<Link href="/settings/setup" />}>Continue</Button>
        <Button type="button" variant="ghost" size="lg" onClick={onHide} aria-label="Hide Get set up from Home">Hide</Button>
      </div>
    </section>
  );
}

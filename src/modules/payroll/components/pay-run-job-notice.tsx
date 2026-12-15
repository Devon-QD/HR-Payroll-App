"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

import { PageAlert } from "@/src/components/ui/page-alert";
import { payRunJobNotice, type PayRunJobView } from "@/src/modules/payroll/lib/pay-engine-job-status";

/**
 * Pay engine step 2: what background work is doing to this pay run. While
 * it is waiting or running, the page refreshes itself every few seconds, so
 * the figures and buttons appear as soon as it finishes.
 */
export function PayRunJobNotice({ job }: { job: PayRunJobView | null }) {
  const router = useRouter();
  const notice = payRunJobNotice(job);
  const active = Boolean(notice?.active);
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => router.refresh(), 3_000);
    return () => clearInterval(timer);
  }, [active, router]);
  if (!notice) return null;
  const percent = job && job.progressTotal > 0 ? Math.round((job.progressDone / job.progressTotal) * 100) : null;
  return (
    <PageAlert
      className="mt-4"
      severity={notice.tone === "warning" ? "warning" : "information"}
      title={notice.active ? "Recalculating in the background" : "Recalculation did not finish"}
      data-testid="pay-run-job"
    >
      <p>{notice.text}</p>
      {notice.active && percent !== null ? (
        <div className="mt-2 h-1.5 w-full max-w-sm overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
          <div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${percent}%` }} />
        </div>
      ) : null}
    </PageAlert>
  );
}

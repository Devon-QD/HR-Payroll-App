import type { Metadata } from "next";

import { cleanMonths } from "@/src/lib/celebrations";
import { getCelebrations } from "@/src/modules/appearance/data/get-celebrations";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { PayRunsDirectory, type OpenPayRun } from "@/src/modules/payroll/components/pay-runs-directory";
import { getPayRunProblemsById } from "@/src/modules/payroll/data/get-pay-run-problems";
import { getPayRunWorkspaceChrome } from "@/src/modules/payroll/data/get-pay-run-workspace-chrome";
import { listPayRuns, type PayRunListItem } from "@/src/modules/payroll/data/get-pay-runs";
import { requirePayrollViewAccess } from "@/src/modules/payroll/data/require-payroll-access";
import { defaultMonthlyPeriodKey } from "@/src/modules/payroll/lib/pay-period";
import { groupPayProblems } from "@/src/modules/payroll/lib/pay-problem-groups";
import { countProblems, problemSummary, type PayProblem } from "@/src/modules/payroll/lib/pay-problems";
import { groupsToCheck, payRunNextStep } from "@/src/modules/payroll/lib/pay-run-next-step";
import { payRunMonths, splitOpenRuns } from "@/src/modules/payroll/lib/pay-runs-by-month";

export const metadata: Metadata = {
  title: "Payroll · Runs",
};

export const dynamic = "force-dynamic";

function deletedRun(value: string | string[] | undefined): string | null {
  const raw = (Array.isArray(value) ? value[0] : value)?.trim();
  if (!raw) return null;
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

export default async function PayrollRunsPage({ searchParams }: { searchParams: Promise<{ deleted?: string | string[] }> }) {
  const [capabilities, params] = await Promise.all([requirePayrollViewAccess(), searchParams]);
  const [runs, organizationId] = await Promise.all([listPayRuns({ actorUserId: capabilities.userId }), getSessionOrganizationId()]);
  const { now, later, past } = splitOpenRuns(runs, defaultMonthlyPeriodKey());

  /** The run's problem list, or null when it can't be read: the page still loads. */
  const problemsOf = async (run: PayRunListItem): Promise<PayProblem[] | null> => {
    if (!organizationId) return null;
    try {
      return await getPayRunProblemsById({ organizationId, payRunId: run.id, actorUserId: capabilities.userId });
    } catch {
      return null;
    }
  };

  const [open, summaries] = await Promise.all([
    Promise.all(
      now.map(async (run): Promise<OpenPayRun | null> => {
        const [chrome, problems] = await Promise.all([getPayRunWorkspaceChrome(run.id), problemsOf(run)]);
        if (!chrome) return null;
        const groups = groupPayProblems(problems ?? []);
        const next = payRunNextStep({ status: run.status, groups, pay: chrome.pay });
        return {
          run,
          chrome,
          // Never say "no problems" when the list could not be read.
          next: problems || run.status !== "DRAFT" ? next : { step: 2, kind: "approve", title: "Open the run to check it", detail: "The problem list could not be read here." },
          toCheck: problems ? groupsToCheck(groups).length : undefined,
        };
      }),
    ),
    Promise.all(later.map(async (run) => [run.id, problemSummary(countProblems((await problemsOf(run)) ?? []))] as const)),
  ]);

  const months = payRunMonths(past);
  const celebrate = organizationId ? (await getCelebrations(organizationId, capabilities.userId)).on : false;

  return (
    <PayRunsDirectory
      now={open.filter((item) => item !== null)}
      later={later}
      months={months}
      cleanMonths={celebrate ? cleanMonths(months) : 0}
      problemSummaries={Object.fromEntries(summaries.filter((entry): entry is [string, string] => entry[1] !== null))}
      canManage={capabilities.can("payroll.manage")}
      deletedRunNumber={deletedRun(params.deleted)}
    />
  );
}

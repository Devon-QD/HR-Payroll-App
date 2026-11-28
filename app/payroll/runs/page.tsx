import type { Metadata } from "next";

import { PayRunsDirectory } from "@/src/modules/payroll/components/pay-runs-directory";
import {
  listPayRuns,
  parsePayRunStatusDirectoryFilter,
} from "@/src/modules/payroll/data/get-pay-runs";
import { requirePayrollViewAccess } from "@/src/modules/payroll/data/require-payroll-access";
import { parsePayRunPayeeGroup } from "@/src/modules/payroll/lib/pay-run-payee-group";

export const metadata: Metadata = {
  title: "Payroll · Runs",
};

export const dynamic = "force-dynamic";

type PayrollRunsPageProps = {
  searchParams: Promise<{
    deleted?: string | string[];
    status?: string | string[];
    payeeGroup?: string | string[];
  }>;
};

function firstParam(value: string | string[] | undefined): string | undefined {
  if (typeof value === "string") {
    return value;
  }
  if (Array.isArray(value) && typeof value[0] === "string") {
    return value[0];
  }
  return undefined;
}

export default async function PayrollRunsPage({
  searchParams,
}: PayrollRunsPageProps) {
  const capabilities = await requirePayrollViewAccess();
  const params = await searchParams;
  const status = parsePayRunStatusDirectoryFilter(firstParam(params.status));
  const payeeGroup = parsePayRunPayeeGroup(firstParam(params.payeeGroup));

  const runs = await listPayRuns({
    actorUserId: capabilities.userId,
    status,
    payeeGroup,
  });

  const deletedRaw = firstParam(params.deleted);
  let deletedRunNumber: string | null = null;
  if (deletedRaw && deletedRaw.trim().length > 0) {
    try {
      deletedRunNumber = decodeURIComponent(deletedRaw.trim());
    } catch {
      deletedRunNumber = deletedRaw.trim();
    }
  }

  return (
    <PayRunsDirectory
      runs={runs}
      canManage={capabilities.can("payroll.manage")}
      deletedRunNumber={deletedRunNumber}
      filters={{ status, payeeGroup }}
    />
  );
}

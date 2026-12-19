import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { getApplicationChrome } from "@/src/modules/admin/data/get-application-chrome";
import { EmployeeFilePrintView } from "@/src/modules/hr/components/employee-file-print-view";
import { getEmployeeFilePrintPack } from "@/src/modules/hr/data/get-employee-file-print-pack";
import { requirePeopleManageAccess } from "@/src/modules/hr/data/require-people-access";
import { redirectBoardMemberRecord } from "@/src/modules/hr/data/redirect-board-member-record";
import { requireEmployeeInSessionOrganization } from "@/src/modules/payroll/data/require-payroll-access";

export const metadata: Metadata = {
  title: "Print employee file",
};

export const dynamic = "force-dynamic";

export default async function EmployeeFilePrintPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requirePeopleManageAccess();
  const { id } = await params;
  await requireEmployeeInSessionOrganization(id);
  await redirectBoardMemberRecord(id);
  const [pack, chrome] = await Promise.all([getEmployeeFilePrintPack(id), getApplicationChrome()]);

  if (!pack) {
    notFound();
  }

  return <EmployeeFilePrintView pack={pack} organizationName={chrome.organizationName} />;
}

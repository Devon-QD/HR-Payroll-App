import type { Metadata } from "next";
import { CalendarRange } from "lucide-react";

import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { RoundForm } from "@/src/modules/appraisals/components/round-form";
import { getRoundFormData } from "@/src/modules/appraisals/data/get-appraisals";
import { requireAppraisalHr } from "@/src/modules/appraisals/data/require-appraisal-hr";

export const metadata: Metadata = { title: "New appraisal round" };
export const dynamic = "force-dynamic";

export default async function NewAppraisalRoundPage() {
  const { organizationId } = await requireAppraisalHr();
  const data = await getRoundFormData(organizationId);
  return (
    <PageShell size="lg">
      <PageHeader
        title="New appraisal round"
        section="Appraisals"
        icon={CalendarRange}
        description="Each person gets their own appraisal with the template's questions. They and their supervisor are told at once and reminded before the due dates."
      />
      <RoundForm templates={data.templates} departments={data.departments} employees={data.employees} />
    </PageShell>
  );
}

import type { Metadata } from "next";

import Link from "next/link";

import { formatDisplayDate } from "@/src/lib/format";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { SickRegisterView } from "@/src/modules/hr/components/sick-register-views";
import { getOpenWorkInjuries } from "@/src/modules/hr/data/work-injury";
import { loadSickRegisterPage, type SickRegisterParams } from "@/src/modules/hr/data/sick-register-page";

export const metadata: Metadata = { title: "Sick leave cases" };
export const dynamic = "force-dynamic";

export default async function SickCasesPage({ searchParams }: { searchParams: Promise<SickRegisterParams> }) {
  const data = await loadSickRegisterPage(await searchParams);
  const [capabilities, organizationId] = await Promise.all([getUserCapabilities(), getSessionOrganizationId()]);
  const injuries = capabilities?.can("leave.manage") && organizationId ? await getOpenWorkInjuries(organizationId) : [];
  return (
    <>
      {injuries.length > 0 ? (
        <section className="mb-6 rounded-xl border border-border bg-card p-5 text-sm" data-testid="open-work-injuries">
          <h2 className="text-[0.9375rem] font-semibold text-heading">Possible work injuries to decide</h2>
          <ul className="mt-2 space-y-1">
            {injuries.map((row) => (
              <li key={row.leaveRequestId}>
                <Link href={`/people/leave/${row.leaveRequestId}`} className="text-primary hover:underline">{row.employeeName}{row.requestNumber ? ` · ${row.requestNumber}` : ""}</Link>
                <span className="text-muted-foreground"> · reported {formatDisplayDate(row.reportedAt)}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <SickRegisterView rows={data.rows} counts={data.counts} tab={data.tab} filters={data.filters} departments={data.departments} policies={data.policies} today={data.today} />
    </>
  );
}

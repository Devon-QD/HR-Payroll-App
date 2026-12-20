import type { Metadata } from "next";

import { SickRegisterView } from "@/src/modules/hr/components/sick-register-views";
import { loadSickRegisterPage, type SickRegisterParams } from "@/src/modules/hr/data/sick-register-page";

export const metadata: Metadata = { title: "Sick leave cases" };
export const dynamic = "force-dynamic";

export default async function SickCasesPage({ searchParams }: { searchParams: Promise<SickRegisterParams> }) {
  const data = await loadSickRegisterPage(await searchParams);
  return <SickRegisterView rows={data.rows} counts={data.counts} tab={data.tab} filters={data.filters} departments={data.departments} policies={data.policies} today={data.today} />;
}

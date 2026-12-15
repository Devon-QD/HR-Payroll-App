import type { Metadata } from "next";

import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { PayRulesSettings } from "@/src/modules/payroll/components/pay-rules-settings";
import { getPayRules } from "@/src/modules/payroll/data/get-pay-rules";
import { requirePayrollViewAccess } from "@/src/modules/payroll/data/require-payroll-access";
import { PAY_RULES_DEFAULT } from "@/src/modules/payroll/lib/pay-rules";

export const metadata: Metadata = {
  title: "Pay rules",
};

export const dynamic = "force-dynamic";

export default async function PayRulesSettingsPage() {
  const capabilities = await requirePayrollViewAccess();
  const organizationId = await getSessionOrganizationId();
  const { versions, saved } = organizationId
    ? await getPayRules(organizationId)
    : { versions: structuredClone([...PAY_RULES_DEFAULT]), saved: false };
  return <PayRulesSettings versions={versions} saved={saved} canManage={capabilities.can("payroll.manage")} />;
}

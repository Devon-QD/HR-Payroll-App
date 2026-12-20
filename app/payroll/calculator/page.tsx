import type { Metadata } from "next";

import { PayrollCalculator } from "@/src/modules/payroll/components/payroll-calculator";
import { resolveStatutoryConfigBundle } from "@/src/modules/payroll/data/get-statutory-bundle";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { getPayRules } from "@/src/modules/payroll/data/get-pay-rules";
import { requirePayrollViewAccess } from "@/src/modules/payroll/data/require-payroll-access";
import { payRulesOn } from "@/src/modules/payroll/lib/pay-rules";
import {
  calculatorMonthBounds,
  isCalculatorMonth,
} from "@/src/modules/payroll/lib/payroll-calculator";
import { APP_TIME_ZONE } from "@/src/lib/today";

export const metadata: Metadata = {
  title: "Payroll · Calculator",
};

export const dynamic = "force-dynamic";

type SearchParams = Promise<{ month?: string | string[] }>;

/** January of last year to December of next year. */
function monthOptions(currentYear: number) {
  return Array.from({ length: 36 }, (_, index) => {
    const date = new Date(Date.UTC(currentYear - 1, index, 1));
    return {
      value: date.toISOString().slice(0, 7),
      label: date.toLocaleDateString("en-TT", {
        month: "long",
        year: "numeric",
        timeZone: "UTC",
      }),
    };
  });
}

/** January to December. Months on the same rates share one object, so it is sent once. */
async function ratesForYear(year: string) {
  const bundles = await Promise.all(
    Array.from({ length: 12 }, (_, index) =>
      resolveStatutoryConfigBundle(
        calculatorMonthBounds(`${year}-${String(index + 1).padStart(2, "0")}`).end,
      ),
    ),
  );
  const shared = new Map<string, (typeof bundles)[number]>();
  return bundles.map((bundle) => {
    const key = JSON.stringify({ ...bundle, asOf: null });
    if (!shared.has(key)) shared.set(key, bundle);
    return shared.get(key)!;
  });
}

export default async function PayrollCalculatorPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  await requirePayrollViewAccess();
  const params = await searchParams;
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: APP_TIME_ZONE,
  }).format(new Date());
  const months = monthOptions(Number(today.slice(0, 4)));
  const month =
    isCalculatorMonth(params.month) &&
    months.some((option) => option.value === params.month)
      ? params.month
      : today.slice(0, 7);
  const yearRates = await ratesForYear(month.slice(0, 4));
  const organizationId = await getSessionOrganizationId();
  const partMonth = organizationId ? payRulesOn((await getPayRules(organizationId)).versions, `${month}-28`).partMonth : undefined;

  return (
    <PayrollCalculator
      month={month}
      months={months}
      rates={yearRates[Number(month.slice(5)) - 1]!}
      yearRates={yearRates}
      partMonth={partMonth}
    />
  );
}

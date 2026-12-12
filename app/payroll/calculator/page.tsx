import type { Metadata } from "next";

import { PayrollCalculator } from "@/src/modules/payroll/components/payroll-calculator";
import { resolveStatutoryConfigBundle } from "@/src/modules/payroll/data/get-statutory-bundle";
import { requirePayrollViewAccess } from "@/src/modules/payroll/data/require-payroll-access";
import {
  calculatorMonthBounds,
  isCalculatorMonth,
} from "@/src/modules/payroll/lib/payroll-calculator";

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

export default async function PayrollCalculatorPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  await requirePayrollViewAccess();
  const params = await searchParams;
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Port_of_Spain",
  }).format(new Date());
  const months = monthOptions(Number(today.slice(0, 4)));
  const month =
    isCalculatorMonth(params.month) &&
    months.some((option) => option.value === params.month)
      ? params.month
      : today.slice(0, 7);
  const rates = await resolveStatutoryConfigBundle(calculatorMonthBounds(month).end);

  return <PayrollCalculator month={month} months={months} rates={rates} />;
}

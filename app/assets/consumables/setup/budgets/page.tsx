import type { Metadata } from "next";

import { cn } from "@/lib/utils";
import Link from "@/src/components/app/link";
import { prisma } from "@/lib/prisma";
import { ConsumablesSetupFrame } from "@/src/modules/consumables/components/consumables-setup-frame";
import { BudgetsForm } from "@/src/modules/consumables/components/kit-editor";
import { requireConsumablesManagePage } from "@/src/modules/consumables/data/consumables-access";
import { getUsageReport } from "@/src/modules/consumables/data/get-usage-report";

export const metadata: Metadata = { title: "Consumables budgets" };
export const dynamic = "force-dynamic";

export default async function ConsumablesBudgetsPage({ searchParams }: { searchParams: Promise<{ year?: string }> }) {
  const [access, params] = await Promise.all([requireConsumablesManagePage(), searchParams]);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Port_of_Spain" }).format(new Date());
  const thisYear = Number(today.slice(0, 4));
  const requested = Number(params.year);
  const year = Number.isInteger(requested) && requested >= thisYear - 5 && requested <= thisYear + 1 ? requested : thisYear;
  const to = year === thisYear ? today : `${year}-12-31`;
  const [departments, budgets, usage] = await Promise.all([
    prisma.department.findMany({ where: { organizationId: access.organizationId, isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    prisma.consumableBudget.findMany({ where: { organizationId: access.organizationId, year }, select: { departmentId: true, amount: true } }),
    getUsageReport(access.organizationId, { from: `${year}-01-01`, to, label: String(year) }),
  ]);
  const budgetBy = new Map(budgets.map((b) => [b.departmentId, Number(b.amount)]));
  const spentBy = new Map(usage.departments.map((d) => [d.id, d.cost]));
  const pill = "rounded-full border px-3 py-1 text-sm";
  return (
    <ConsumablesSetupFrame
      access={access}
      current="budgets"
      description="A yearly supplies budget per department. Spend is what was issued to the department, its people and its machines."
    >
      <nav aria-label="Year" className="flex gap-1">
        {[thisYear - 1, thisYear, thisYear + 1].map((y) => (
          <Link
            key={y}
            href={`/assets/consumables/setup/budgets?year=${y}`}
            aria-current={y === year ? "page" : undefined}
            className={cn(pill, y === year ? "border-primary bg-tint font-medium text-primary" : "border-border text-muted-foreground hover:bg-muted")}
          >
            {y}
          </Link>
        ))}
      </nav>
      <BudgetsForm
        key={year}
        year={year}
        rows={departments.map((d) => ({ id: d.id, name: d.name, budget: budgetBy.get(d.id) ?? null, spent: spentBy.get(d.id) ?? 0 }))}
      />
    </ConsumablesSetupFrame>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import {
  HeartPulse,
  Landmark,
  Layers,
  Settings,
  Shield,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SettingsSectionChrome } from "@/src/components/settings/settings-section-chrome";
import {
  HubEmptyState,
  HubMetricGrid,
  HubMetricTile,
  HubPanel,
} from "@/src/components/layout/hub-ui";
import { MoneyAmount } from "@/src/components/money-amount";
import { SectionHeading } from "@/src/components/ui/section-heading";
import { getCurrentNisClasses, getNisClassVersions } from "@/src/modules/payroll/data/get-nis-classes";
import { getCurrentPayeTaxConfig } from "@/src/modules/payroll/data/get-paye-tax-config";
import { getCurrentHealthSurchargeConfig } from "@/src/modules/payroll/data/get-health-surcharge-config";
import { requirePayrollViewAccess } from "@/src/modules/payroll/data/require-payroll-access";
import {
  computeHealthSurcharge,
  toHealthConfigInput,
} from "@/src/modules/payroll/lib/health-surcharge";
import {
  computeNisContribution,
  toNisClassInputs,
} from "@/src/modules/payroll/lib/nis-contribution";
import {
  computePayeContribution,
  toPayeConfigInput,
} from "@/src/modules/payroll/lib/paye-contribution";

export const metadata: Metadata = {
  title: "Statutory rates",
};

export const dynamic = "force-dynamic";

export default async function PayrollSettingsPage() {
  const capabilities = await requirePayrollViewAccess();
  const canManage = capabilities.can("payroll.manage");

  const [
    nisVersions,
    currentNisClasses,
    payeConfig,
    healthConfig,
  ] =
    await Promise.all([
      getNisClassVersions(),
      getCurrentNisClasses(),
      getCurrentPayeTaxConfig(),
      getCurrentHealthSurchargeConfig(),
    ]);

  const currentNisVersion =
    nisVersions.find((version) => version.isCurrent) ?? null;
  const nisPreview = computeNisContribution({
    monthlySalary: 30_000,
    classes: toNisClassInputs(currentNisClasses),
    weeksInPeriod: 4,
  });
  const payePreview =
    payeConfig != null
      ? computePayeContribution({
          monthlyTaxableEarnings: 30_000,
          config: toPayeConfigInput(payeConfig),
          employeeNisWeekly: nisPreview.employeeWeekly,
        })
      : null;
  const healthPreview =
    healthConfig != null
      ? computeHealthSurcharge({
          config: toHealthConfigInput(healthConfig),
          monthlyEarnings: 30_000,
        })
      : null;

  return (
    <SettingsSectionChrome
      title="Statutory rates"
      description="The NIS, PAYE and Health Surcharge rates payroll uses for Trinidad & Tobago."
      icon={Settings}
    >
      <section id="nis" className="scroll-mt-28">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <SectionHeading icon={Shield}>NIS earnings classes</SectionHeading>
            {currentNisVersion?.isCurrent ? (
              <Badge variant="success">In effect</Badge>
            ) : null}
          </div>

          <div className="flex flex-wrap gap-2">
            <Button
              nativeButton={false}
              variant="outline"
              render={<Link href="/payroll/settings/nis/class-z" />}
            >
              {canManage ? "Manage Class Z" : "View Class Z"}
            </Button>
            <Button
              nativeButton={false}
              variant="outline"
              render={<Link href="/payroll/settings/nis" />}
            >
              {canManage ? "Manage classes" : "View classes"}
            </Button>
          </div>
        </div>

        <p className="mb-4 text-sm text-muted-foreground">
          Fixed weekly employee/employer amounts by class (not a flat % of
          salary). Employee = ⅓, employer = ⅔ of the class contribution.
        </p>

        {currentNisVersion && currentNisClasses.length > 0 ? (
          <HubMetricGrid columns={3}>
            <HubPanel>
              <p className="text-xs text-muted-foreground">Current schedule</p>
              <p className="mt-2 text-sm font-medium">
                {currentNisVersion.versionLabel ??
                  currentNisVersion.effectiveFrom}
              </p>
            </HubPanel>
            <HubMetricTile
              label="Classes"
              value={currentNisClasses.length}
              icon={Layers}
            />
            <HubPanel>
              <p className="text-xs text-muted-foreground">
                Example — TTD 30,000/mo (4 Mondays)
              </p>
              <p className="mt-2 text-sm font-medium">
                Class {nisPreview.classCode}: employee{" "}
                <MoneyAmount
                  value={nisPreview.employeeMonthly}
                  currency="TTD"
                  size="sm"
                />
                /mo
              </p>
            </HubPanel>
          </HubMetricGrid>
        ) : (
          <HubEmptyState message="No NIS earnings classes configured." />
        )}
      </section>

      <section id="paye" className="mt-10 scroll-mt-28">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <SectionHeading icon={Landmark}>PAYE (income tax)</SectionHeading>
            {payeConfig?.isCurrent ? (
              <Badge variant="success">In effect</Badge>
            ) : null}
          </div>

          <div className="flex flex-wrap gap-2">
            <Button
              nativeButton={false}
              variant="outline"
              render={<Link href="/payroll/settings/what-if" />}
            >
              What-if preview
            </Button>
            <Button
              nativeButton={false}
              variant="outline"
              render={<Link href="/payroll/settings/paye" />}
            >
              {canManage ? "Manage PAYE" : "View PAYE"}
            </Button>
          </div>
        </div>

        <p className="mb-4 text-sm text-muted-foreground">
          Calculated on estimated annual taxable income after personal allowance
          and approved deductions — not a flat 25% of monthly salary.
        </p>

        {payeConfig && payePreview ? (
          <div className="grid gap-4 md:grid-cols-3">
            <div>
              <p className="text-xs text-muted-foreground">Personal allowance</p>
              <p className="mt-1 inline-flex items-baseline gap-1 text-sm font-medium">
                <MoneyAmount
                  value={payeConfig.personalAllowanceAnnual}
                  currency="TTD"
                  size="sm"
                />
                /yr
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Brackets</p>
              <p className="mt-1 text-sm font-medium">
                {payeConfig.brackets
                  .map((bracket) => `${Number(bracket.ratePercent)}%`)
                  .join(" / ")}
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">
                Example — TTD 30,000 + NIS
              </p>
              <p className="mt-1 inline-flex items-baseline gap-1 text-sm font-medium">
                <MoneyAmount
                  value={payePreview.monthlyPaye}
                  currency="TTD"
                  size="sm"
                />
                /mo
              </p>
            </div>
          </div>
        ) : (
          <HubEmptyState message="No PAYE configuration yet." />
        )}
      </section>

      <section id="health" className="mt-10 scroll-mt-28">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <SectionHeading icon={HeartPulse}>Health Surcharge</SectionHeading>
            {healthConfig?.isCurrent ? (
              <Badge variant="success">In effect</Badge>
            ) : null}
          </div>

          <Button
            nativeButton={false}
            variant="outline"
            render={<Link href="/payroll/settings/health" />}
          >
            {canManage ? "Manage Health" : "View Health"}
          </Button>
        </div>

        <p className="mb-4 text-sm text-muted-foreground">
          Fixed weekly amounts by earnings tier, deducted separately from PAYE
          and NIS. Exempt under 16, age 60+, or pension-only income.
        </p>

        {healthConfig && healthPreview ? (
          <div className="grid gap-4 md:grid-cols-3">
            <div>
              <p className="text-xs text-muted-foreground">Weekly rates</p>
              <p className="mt-1 inline-flex flex-wrap items-baseline gap-1 text-sm font-medium">
                <MoneyAmount
                  value={healthConfig.higherWeeklyAmount}
                  size="sm"
                  showCurrency={false}
                />
                <span>/</span>
                <MoneyAmount
                  value={healthConfig.lowerWeeklyAmount}
                  size="sm"
                  showCurrency={false}
                />
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Thresholds</p>
              <p className="mt-1 inline-flex items-baseline gap-1 text-sm font-medium">
                &gt;{" "}
                <MoneyAmount
                  value={healthConfig.monthlyEarningsThreshold}
                  size="sm"
                  showCurrency={false}
                />
                /mo
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">
                Example — TTD 30,000/mo
              </p>
              <p className="mt-1 inline-flex items-baseline gap-1 text-sm font-medium">
                <MoneyAmount
                  value={healthPreview.averageMonthlyAmount}
                  currency="TTD"
                  size="sm"
                />
                /mo avg
              </p>
            </div>
          </div>
        ) : (
          <HubEmptyState message="No Health Surcharge configuration yet." />
        )}
      </section>
    </SettingsSectionChrome>
  );
}

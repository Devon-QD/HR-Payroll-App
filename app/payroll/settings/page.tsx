import type { Metadata } from "next";
import Link from "next/link";
import {
  Gift,
  HeartPulse,
  ImageIcon,
  Landmark,
  Layers,
  Settings,
  Shield,
  Wallet,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SettingsSectionChrome } from "@/src/components/settings/settings-section-chrome";
import {
  HubEmptyState,
  HubMetricGrid,
  HubMetricTile,
  HubPanel,
  HubSectionNav,
  HubShortcutGrid,
  HubShortcutLink,
} from "@/src/components/layout/hub-ui";
import { MoneyAmount } from "@/src/components/money-amount";
import { SectionHeading } from "@/src/components/ui/section-heading";
import { AchExportSettingsToggle } from "@/src/modules/payroll/components/ach-export-settings-toggle";
import { getCurrentNisClasses, getNisClassVersions } from "@/src/modules/payroll/data/get-nis-classes";
import { getCurrentPayeTaxConfig } from "@/src/modules/payroll/data/get-paye-tax-config";
import { getCurrentHealthSurchargeConfig } from "@/src/modules/payroll/data/get-health-surcharge-config";
import {
  getCurrentGratuityPolicy,
  getGratuityConfigWarnings,
} from "@/src/modules/payroll/data/get-gratuity-policy";
import { GratuityConfigWarnings } from "@/src/modules/payroll/components/gratuity-config-warnings";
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
import {
  isPayrollBankingFeatureEnabled,
  PAYROLL_BANKING_FEATURE_FLAGS,
} from "@/src/modules/payroll/lib/payroll-banking-flags";

export const metadata: Metadata = {
  title: "Payroll Settings",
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
    gratuityPolicy,
    achExportEnabled,
    gratuityWarnings,
  ] =
    await Promise.all([
      getNisClassVersions(),
      getCurrentNisClasses(),
      getCurrentPayeTaxConfig(),
      getCurrentHealthSurchargeConfig(),
      getCurrentGratuityPolicy(),
      isPayrollBankingFeatureEnabled(
        PAYROLL_BANKING_FEATURE_FLAGS.ACH_EXPORT_ENABLED,
      ),
      getGratuityConfigWarnings(),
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
      title="Payroll Settings"
      description="Central Trinidad & Tobago statutory configuration — NIS earnings classes, PAYE, Health Surcharge, and gratuity."
      icon={Settings}
    >
      <HubSectionNav
        items={[
          { href: "#nis", label: "NIS" },
          { href: "#paye", label: "PAYE" },
          { href: "#health", label: "Health" },
          { href: "#gratuity", label: "Gratuity" },
          { href: "#banking", label: "Banking" },
          { href: "#appearance", label: "Appearance" },
          { href: "#components", label: "Components" },
        ]}
      />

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
      <section id="gratuity" className="mt-10 scroll-mt-28">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <SectionHeading icon={Gift}>Gratuity</SectionHeading>
            {gratuityPolicy?.isCurrent ? (
              <Badge variant="success">In effect</Badge>
            ) : null}
          </div>

          <Button
            nativeButton={false}
            variant="outline"
            render={<Link href="/payroll/settings/gratuity" />}
          >
            {canManage ? "Manage gratuity" : "View gratuity"}
          </Button>
        </div>

        <p className="mb-4 text-sm text-muted-foreground">
          Contract-end gratuity formula and tax bands used for settlement
          estimates, approval, and pay-run scheduling.
        </p>

        <GratuityConfigWarnings warnings={gratuityWarnings} />

        {gratuityPolicy ? (
          <div className="grid gap-4 md:grid-cols-3">
            <div>
              <p className="text-xs text-muted-foreground">Default rate</p>
              <p className="mt-1 text-sm font-medium">
                {Number(gratuityPolicy.defaultRatePercent)}%
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Tax mode</p>
              <p className="mt-1 text-sm font-medium">
                {gratuityPolicy.taxMode.replaceAll("_", " ")}
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Formula</p>
              <p className="mt-1 text-sm font-medium">
                {gratuityPolicy.formulaKind.replaceAll("_", " ")}
              </p>
            </div>
          </div>
        ) : (
          <HubEmptyState message="No gratuity policy yet — the gratuity fallback policy setting applies until one is configured." />
        )}
      </section>

      <section id="banking" className="mt-10 scroll-mt-28 space-y-4">
        <SectionHeading icon={Landmark}>Banking & ACH</SectionHeading>
        <p className="text-sm text-muted-foreground">
          Institutions, ACH routing, export profiles, and format settings for
          payment files. Toggle ACH export below when ready to generate salary
          files from pay runs.
        </p>
        <AchExportSettingsToggle
          enabled={achExportEnabled}
          canManage={canManage}
        />
        <HubShortcutGrid>
          <HubShortcutLink
            href="/payroll/settings/institutions"
            label="Financial institutions"
            description="Bank directory for employee payroll destinations."
            icon={Landmark}
          />
          <HubShortcutLink
            href="/payroll/settings/ach/banks"
            label="ACH banks & routing"
            description="TT banks for domestic ACH credits and routing numbers."
            icon={Landmark}
          />
          <HubShortcutLink
            href="/payroll/settings/export-profiles"
            label="Bank export profiles"
            description="Manual register, FCB worksheet, NACHA, and CSV adapters."
            icon={Landmark}
          />
          <HubShortcutLink
            href="/payroll/settings/ach"
            label="ACH format"
            description="First Citizens salary file layout and export options."
            icon={Landmark}
          />
          <HubShortcutLink
            href="/payroll/payment-instructions/import"
            label="Import payment instructions"
            description="Bulk-load employee bank destinations from a file."
            icon={Wallet}
          />
        </HubShortcutGrid>
      </section>

      <section id="appearance" className="mt-10 scroll-mt-28 space-y-4">
        <SectionHeading icon={ImageIcon}>Payslip appearance</SectionHeading>
        <p className="text-sm text-muted-foreground">
          Soft background watermark on employee payslips. Upload a custom mark,
          restore the default brand image, or turn it off.
        </p>
        <HubShortcutGrid>
          <HubShortcutLink
            href="/payroll/settings/payslip-appearance"
            label="Payslip background"
            description="Change or remove the watermark shown behind payslip content."
            icon={ImageIcon}
          />
        </HubShortcutGrid>
      </section>

      <section id="components" className="mt-10 scroll-mt-28">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <SectionHeading icon={Wallet}>Recurring components</SectionHeading>
          </div>

          <Button
            nativeButton={false}
            variant="outline"
            render={<Link href="/payroll/settings/components" />}
          >
            {canManage || capabilities.can("payroll.setup")
              ? "Manage components"
              : "View components"}
          </Button>
        </div>

        <p className="mb-4 text-sm text-muted-foreground">
          Organization masters for loans, garnishments, pension installments,
          voluntary deductions, and recurring earnings. Assign on each
          employee&apos;s payroll setup page; balances decrease when a regular
          pay run is posted.
        </p>
      </section>
    </SettingsSectionChrome>
  );
}

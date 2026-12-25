import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { Button } from "@/components/ui/button";
import { BreadcrumbLabelOverridesProvider } from "@/src/components/layout/breadcrumb-label-overrides";
import { PageShell } from "@/src/components/layout/page-shell";
import { isFeatureEnabled } from "@/src/modules/admin/lib/feature-control";
import { EmployeeSectionChrome } from "@/src/modules/hr/components/employee-section-chrome";
import { getEmployeeEntityChrome } from "@/src/modules/hr/data/get-employee-entity-chrome";
import { EmployeeOpeningYtdForm } from "@/src/modules/payroll/components/employee-opening-ytd-form";
import { EmployeePriorEmploymentForm } from "@/src/modules/payroll/components/employee-prior-employment-form";
import { EmployeeRecurringItemsManager } from "@/src/modules/payroll/components/employee-recurring-items-manager";
import { EmployeeTaxProfileForm } from "@/src/modules/payroll/components/employee-tax-profile-form";
import { PayrollProfileForm } from "@/src/modules/payroll/components/payroll-profile-form";
import { PersonPayCards } from "@/src/modules/payroll/components/person-pay-cards";
import { getPersonPayView } from "@/src/modules/payroll/data/get-person-pay-view";
import { getWaitingBankChange } from "@/src/modules/hr/data/get-employee-change-requests";
import { WaitingBankChange } from "@/src/modules/payroll/components/waiting-bank-change";
import { PayrollSuspensionPanel } from "@/src/modules/payroll/components/payroll-suspension-panel";
import { getEmployeePayrollSuspensions } from "@/src/modules/payroll/data/get-payroll-suspensions";
import { defaultMonthlyPeriodKey } from "@/src/modules/payroll/lib/pay-period";
import { getEmployeePayrollSetup } from "@/src/modules/payroll/data/get-employee-payroll-setup";
import {
  getActivePayrollComponentDefinitions,
  getEmployeeRecurringItems,
} from "@/src/modules/payroll/data/get-payroll-recurring-components";
import {
  parseTaxProfileYear,
  taxProfileYearChoices,
} from "@/src/modules/payroll/lib/tax-profile-year";
import {
  requirePayrollSetupAccess,
  requireEmployeeInSessionOrganization,
} from "@/src/modules/payroll/data/require-payroll-access";
import { BoardMemberRecordFrame } from "@/src/modules/payroll/components/board-member-record";
import { getBoardMemberRecord } from "@/src/modules/payroll/data/get-board-members";

export const metadata: Metadata = {
  title: "Payroll setup",
};

export const dynamic = "force-dynamic";

type EmployeePayrollPageProps = {
  params: Promise<{
    id: string;
  }>;
  searchParams: Promise<{ year?: string | string[] }>;
};

export default async function EmployeePayrollPage({
  params,
  searchParams,
}: EmployeePayrollPageProps) {
  const [{ id }, { year }, capabilities] = await Promise.all([
    params,
    searchParams,
    requirePayrollSetupAccess(),
  ]);

  await requireEmployeeInSessionOrganization(id);
  const setup = await getEmployeePayrollSetup(id);

  if (!setup) {
    notFound();
  }

  // `?year=` only switches the tax profile form. Everything else on the page
  // stays on the current setup, so the pay preview never mixes years.
  const taxProfileYear = parseTaxProfileYear(year);
  const taxProfileSetup =
    taxProfileYear === setup.taxProfile.taxYear
      ? setup
      : await getEmployeePayrollSetup(id, {
          taxYear: taxProfileYear,
          includeStatutoryPreview: false,
          includeFinancialInstitutions: false,
          includePriorDocuments: false,
        });

  if (!taxProfileSetup) {
    notFound();
  }

  const [
    recurringItems,
    definitions,
    entityChrome,
    assetsEnabled,
    boardRecord,
    suspensions,
    payView,
    waitingBankChange,
  ] = await Promise.all([
      getEmployeeRecurringItems(id),
      getActivePayrollComponentDefinitions(setup.employee.organizationId),
      getEmployeeEntityChrome(id),
      isFeatureEnabled("assets"),
      // Board members are payroll-only: their band is the Board record's,
      // not the HR employee tabs.
      getBoardMemberRecord(id),
      getEmployeePayrollSuspensions(setup.employee.organizationId, id),
      getPersonPayView(setup.employee.organizationId, id, capabilities.userId),
      getWaitingBankChange(setup.employee.organizationId, id),
    ]);

  const canManage =
    capabilities.can("payroll.setup") || capabilities.can("payroll.manage");
  const canVerifyInstructions =
    capabilities.can("payroll.bank_accounts.verify") ||
    capabilities.can("payroll.manage");
  const canDeactivateInstructions =
    capabilities.can("payroll.bank_accounts.disable") ||
    capabilities.can("payroll.manage");
  const currency =
    setup.currentContract?.currency ??
    setup.payElements[0]?.currency ??
    "TTD";

  const taxYearHref = `/payroll/employees/${id}/tax-year`;

  // Same employee tabs + identity as the People profile, so payroll setup
  // reads as one tab of the employee record rather than a separate area.
  const entityBand = boardRecord ? (
    <BoardMemberRecordFrame
      record={boardRecord}
      current="payroll"
      canSetup
      access={{
        payroll: true,
        assets: assetsEnabled && capabilities.canAny("assets.view", "assets.manage"),
      }}
      bandOnly
    />
  ) : entityChrome ? (
    <EmployeeSectionChrome
      chrome={entityChrome}
      current="payroll"
      assetsEnabled={assetsEnabled}
      payrollEnabled
      size="lg"
      bandOnly
    />
  ) : null;

  return (
    <BreadcrumbLabelOverridesProvider
      labels={{
        [`/payroll/employees/${id}`]: setup.employee.displayName,
      }}
    >
      {entityBand}
      <PageShell size="lg" className="min-w-0 pb-0 sm:pb-0 md:pb-0 lg:pb-0">
        {payView ? <PersonPayCards view={payView} canManage={capabilities.can("payroll.manage")} /> : null}
        <PayrollSuspensionPanel
          employeeId={id}
          defaultMonth={defaultMonthlyPeriodKey()}
          suspensions={suspensions}
          canManage={capabilities.can("payroll.manage")}
        />
        {waitingBankChange ? (
          <WaitingBankChange
            row={waitingBankChange}
            viewerUserId={capabilities.userId}
            canDecide={capabilities.canAny("payroll.bank_accounts.update", "payroll.manage")}
          />
        ) : null}
      </PageShell>
      <PayrollProfileForm
        compactHeader={Boolean(entityBand)}
        setup={setup}
        taxYearHref={taxYearHref}
        canVerifyInstructions={canVerifyInstructions}
        canDeactivateInstructions={canDeactivateInstructions}
      />
      {/* Keyed by year: the fields are uncontrolled and must reload. */}
      <EmployeeTaxProfileForm
        key={taxProfileYear}
        setup={taxProfileSetup}
        yearChoices={taxProfileYearChoices()}
      />
      <EmployeeOpeningYtdForm setup={setup} />
      <EmployeePriorEmploymentForm setup={setup} />
      <PageShell
        size="lg"
        className="min-w-0 pt-0 sm:pt-0 md:pt-0 lg:pt-0"
      >
        <div
          id="tax-year"
          className="mb-6 scroll-mt-28 flex min-w-0 flex-wrap items-center justify-between gap-3 rounded-md border border-border/70 bg-muted/20 px-4 py-3"
        >
          <div className="min-w-0 space-y-0.5">
            <p className="text-sm font-medium text-foreground">
              Tax year overview
            </p>
            <p className="text-pretty text-xs text-muted-foreground">
              Profile summary, prior-employer YTD, month history, and statutory
              overrides.
            </p>
          </div>
          <Button
            nativeButton={false}
            variant="outline"
            size="sm"
            render={<Link href={taxYearHref} />}
          >
            Open tax year
          </Button>
        </div>
        <div id="recurring" className="scroll-mt-28">
          <EmployeeRecurringItemsManager
            employeeId={id}
            items={recurringItems}
            definitions={definitions}
            canManage={canManage}
            currency={currency}
          />
        </div>
      </PageShell>
    </BreadcrumbLabelOverridesProvider>
  );
}

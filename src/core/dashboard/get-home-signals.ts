import { prisma } from "@/lib/prisma";
import { resolveLeaveDisplayColour } from "@/src/modules/hr/lib/leave-display-colour";
import { getPayRules } from "@/src/modules/payroll/data/get-pay-rules";
import { payRulesOn } from "@/src/modules/payroll/lib/pay-rules";
import { getPayRunProblemsById } from "@/src/modules/payroll/data/get-pay-run-problems";
import { countProblems, problemSummary } from "@/src/modules/payroll/lib/pay-problems";
import { filingReminder, td4Reminder, type HomeReminder } from "@/src/core/dashboard/home-signals";
import { TODO_ACTIONS } from "@/src/modules/appraisals/lib/appraisal-flow";
import { listWorkflowTodos, type WorkflowTodo } from "@/src/modules/governance/data/workflow-todos";
import { getMyAppraisals } from "@/src/modules/appraisals/data/get-appraisals";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { getOrgEmployeeFileCompleteness } from "@/src/modules/hr/data/get-org-employee-file-completeness";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";
import { isEmailSetUp } from "@/src/modules/notifications/services/smtp-config";
import { getPayrollReadiness } from "@/src/modules/payroll/data/get-payroll-readiness";
import { countWaitingPolicies } from "@/src/modules/signoff/data/get-sign-off";
import { todayIsoDate } from "@/src/lib/today";

export type HomeForYouItem = {
  id: string;
  title: string;
  detail: string;
  href: string;
  /** The shared colour of the leave, on a leave balance. */
  leaveColour?: string;
};

export type HomeSignals = {
  openPayRunCount: number;
  openPayRunHref: string;
  openPayRunDetail: string;
  undeliveredPayslipCount: number;
  paymentExceptionCount: number;
  payrollNotReadyCount: number;
  filing: HomeReminder | null;
  td4: HomeReminder | null;
  missingDocumentCount: number;
  appraisalsWaitingCount: number;
  openCaseCount: number;
  workflowTodos: WorkflowTodo[];
  forYou: HomeForYouItem[];
};

const EMPTY: HomeSignals = {
  openPayRunCount: 0,
  openPayRunHref: "/payroll",
  openPayRunDetail: "",
  undeliveredPayslipCount: 0,
  paymentExceptionCount: 0,
  payrollNotReadyCount: 0,
  filing: null,
  td4: null,
  missingDocumentCount: 0,
  appraisalsWaitingCount: 0,
  openCaseCount: 0,
  workflowTodos: [],
  forYou: [],
};

function daysLeft(value: { toString(): string }): string {
  const amount = Number(value.toString());
  if (!Number.isFinite(amount)) return value.toString();
  const rounded = Math.round(amount * 10) / 10;
  const text = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
  return `${text} ${rounded === 1 ? "day" : "days"} left`;
}

/**
 * Facts that join Needs you only when the count is above zero, plus the
 * short For you list. Each query runs only for someone allowed to see it.
 */
export async function getHomeSignals(): Promise<HomeSignals> {
  const [capabilities, organizationId] = await Promise.all([
    getUserCapabilities(),
    getSessionOrganizationId(),
  ]);
  if (!capabilities || !organizationId) return EMPTY;

  const today = todayIsoDate();
  const todayDate = new Date(`${today}T00:00:00.000Z`);
  const canViewPayroll = capabilities.canAny("payroll.view", "payroll.manage", "payroll.setup");
  const canManagePeople = capabilities.can("people.manage");
  const canManageCases = capabilities.can("cases.manage");
  const signals: HomeSignals = { ...EMPTY, forYou: [] };

  await Promise.all([
    (async () => {
      if (!canViewPayroll) return;
      const [openRuns, undelivered, returnedAllocations, unreconciled, readiness] = await Promise.all([
        prisma.payRun.findMany({
          where: { organizationId, status: { in: ["DRAFT", "APPROVED"] } },
          orderBy: { createdAt: "desc" },
          take: 5,
          select: { id: true, runNumber: true },
        }),
        // Owner 2026-12-26: with no email server set up, don't keep saying payslips
        // are undelivered. The pay run itself still shows if they aren't released.
        isEmailSetUp(organizationId).then((emailOn) => !emailOn ? 0 : prisma.payslip.count({
          where: {
            organizationId,
            status: "POSTED",
            OR: [
              { releasedAt: null },
              { emailDeliveryStatus: "PENDING" },
              { emailDeliveryStatus: "FAILED" },
            ],
          },
        })),
        prisma.payrollPaymentAllocation.count({
          where: {
            status: { in: ["RETURNED", "REJECTED", "FAILED"] },
            payrollPayment: {
              organizationId,
              payRun: { status: { in: ["POSTED", "RECONCILED", "CLOSED"] } },
            },
          },
        }),
        prisma.payrollPayment.count({
          where: {
            organizationId,
            paymentStatus: "PAID",
            reconciledAt: null,
            payRun: { status: { in: ["POSTED", "RECONCILED", "CLOSED"] } },
          },
        }),
        getPayrollReadiness({ includeFileCompleteness: false, taxYearAsOf: false }),
      ]);
      signals.openPayRunCount = openRuns.length;
      signals.openPayRunHref = openRuns.length === 1 ? `/payroll/runs/${openRuns[0]!.id}` : "/payroll";
      // Pay engine step 4: say what each open run still needs, from the
      // same problem list its page shows.
      const details = await Promise.all(
        openRuns.map(async (run) => {
          try {
            const summary = problemSummary(
              countProblems(await getPayRunProblemsById({ organizationId, payRunId: run.id, actorUserId: capabilities.userId })),
            );
            return summary ? `${run.runNumber}: ${summary}` : run.runNumber;
          } catch {
            return run.runNumber;
          }
        }),
      );
      signals.openPayRunDetail = details.join("; ");
      signals.undeliveredPayslipCount = undelivered;
      signals.paymentExceptionCount = returnedAllocations + unreconciled;
      signals.payrollNotReadyCount = readiness.notReadyCount;
      const rules = payRulesOn((await getPayRules(organizationId)).versions, today);
      signals.filing = filingReminder(today, rules.filingDueDay);
      signals.td4 = td4Reminder(today, rules.td4Due);
    })(),
    (async () => {
      if (!canManagePeople) return;
      const rows = await getOrgEmployeeFileCompleteness({
        organizationId,
        incompleteOnly: true,
        mode: "summary",
      });
      signals.missingDocumentCount = rows.length;
    })(),
    (async () => {
      if (!canManageCases) return;
      signals.openCaseCount = await prisma.employeeCase.count({
        where: {
          organizationId,
          deletedAt: null,
          stage: { notIn: ["CLOSED", "WITHDRAWN"] },
          employee: staffOnlyEmployeeWhere(),
        },
      });
    })(),
    (async () => {
      signals.workflowTodos = await listWorkflowTodos(capabilities.userId, organizationId, capabilities.employeeId, capabilities.permissions.join(" "));
    })(),
    (async () => {
      const appraisals = await getMyAppraisals();
      if (!appraisals) return;
      // Their own appraisal counts too, while it is waiting for them.
      signals.appraisalsWaitingCount = appraisals.toAct.length + appraisals.mine.filter((a) => a.myActions.some((x) => TODO_ACTIONS.includes(x))).length;
      const own = appraisals.mine.find(
        (item) => item.stage !== "APPROVED" && item.stage !== "CANCELLED",
      );
      if (own) {
        signals.forYou.push({
          id: `appraisal-${own.id}`,
          title: own.title,
          detail: "Your appraisal",
          href: `/appraisals/${own.id}`,
        });
      }
    })(),
    (async () => {
      if (!capabilities.employeeId) return;
      const [balances, payslip, policies] = await Promise.all([
        prisma.employeeLeaveBalance.findMany({
          where: {
            employeeId: capabilities.employeeId,
            supersededAt: null,
            cycleStart: { lte: todayDate },
            cycleEnd: { gte: todayDate },
          },
          select: {
            availableBalance: true,
            leaveType: { select: { name: true, code: true, category: true, colour: true } },
          },
          take: 8,
        }),
        prisma.payslip.findFirst({
          where: {
            organizationId,
            employeeId: capabilities.employeeId,
            status: "POSTED",
            releasedAt: { not: null },
          },
          orderBy: { payRun: { postedAt: "desc" } },
          select: { payrollPeriod: { select: { name: true } } },
        }),
        countWaitingPolicies({
          organizationId,
          employeeId: capabilities.employeeId,
        }),
      ]);
      const vacation =
        balances.find((row) => row.leaveType.category === "VACATION") ?? balances[0];
      if (vacation) {
        signals.forYou.push({
          id: "leave-balance",
          title: vacation.leaveType.name,
          detail: daysLeft(vacation.availableBalance),
          leaveColour: resolveLeaveDisplayColour({
            leaveTypeCategory: vacation.leaveType.category,
            leaveTypeColour: vacation.leaveType.colour,
            leaveTypeCode: vacation.leaveType.code,
            leaveTypeName: vacation.leaveType.name,
          }),
          href: "/me/leave",
        });
      }
      if (payslip) {
        signals.forYou.push({
          id: "payslip",
          title: payslip.payrollPeriod.name,
          detail: "Your latest payslip",
          href: "/me/payslips",
        });
      }
      if (policies > 0) {
        signals.forYou.push({
          id: "policies",
          title: policies === 1 ? "1 policy to read" : `${policies} policies to read`,
          detail: "Waiting for you",
          href: "/sign-off",
        });
      }
    })(),
  ]);

  const rank = (id: string) =>
    id === "leave-balance" ? 0 : id === "payslip" ? 1 : id === "policies" ? 2 : 3;
  signals.forYou.sort((a, b) => rank(a.id) - rank(b.id));
  return signals;
}

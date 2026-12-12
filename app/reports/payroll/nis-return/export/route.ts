import { getNisMonthlyReturn } from "@/src/modules/payroll/data/get-nis-monthly-return";
import { requirePayrollViewAccess } from "@/src/modules/payroll/data/require-payroll-access";
import { respondWithReportExport } from "@/src/modules/reports/lib/export-response";

export const dynamic = "force-dynamic";

/** NI 184 lines as CSV / XLSX (one row per employee; frequency column when mixed). */
export async function GET(request: Request) {
  await requirePayrollViewAccess();
  const data = await getNisMonthlyReturn(new URL(request.url).searchParams.get("period"));
  const rows = data.groups.flatMap((group) =>
    group.lines.map((line) => ({
      frequency: group.frequency,
      periodStart: group.periodStart,
      periodEnd: group.periodEnd,
      nisNumber: line.nisNumber,
      surname: line.surname,
      firstName: line.firstName,
      dateOfBirth: line.dateOfBirth ?? "",
      dateEmployed: line.dateEmployed ?? "",
      lastDateWorked: line.lastDateWorked ?? "",
      salaryForPeriod: line.salaryForPeriod,
      weeks: line.weeks,
      weeklyContribution: line.weeklyContribution,
      totalContribution: line.totalContribution,
      employeeShare: line.employeeShare,
      employerShare: line.employerShare,
    })),
  );
  return respondWithReportExport({
    request,
    fileNameBase: `nis-ni184-${data.periodKey}`,
    table: {
      title: "NIS monthly return (NI 184)",
      sheetName: "NI 184",
      groups: {
        frequency: "Pay period",
        nisNumber: "Employee information",
        salaryForPeriod: "Earnings",
        weeklyContribution: "Contributions",
      },
      sumColumns: ["salaryForPeriod", "totalContribution", "employeeShare", "employerShare"],
      summary: ["totalContribution", "employeeShare", "employerShare"],
      emphasis: "totalContribution",
      emptyMessage: "No posted payslips for this month.",
      metadata: [
        { label: "Period", value: data.monthLabel },
        { label: "Employer", value: data.employer.tradeName },
        { label: "Registration number", value: data.employer.nisRegistrationNumber || "—" },
      ],
      columns: [
        { header: "Pay frequency", key: "frequency" },
        { header: "Period from", key: "periodStart", kind: "date" },
        { header: "Period to", key: "periodEnd", kind: "date" },
        { header: "NI number", key: "nisNumber" },
        { header: "Surname", key: "surname" },
        { header: "First name", key: "firstName" },
        { header: "Date of birth (new employees)", key: "dateOfBirth", kind: "date" },
        { header: "Date employed (new employees)", key: "dateEmployed", kind: "date" },
        { header: "Last date worked (leavers)", key: "lastDateWorked", kind: "date" },
        { header: "Salary for period", key: "salaryForPeriod", kind: "currency" },
        { header: "Weeks", key: "weeks", kind: "integer" },
        { header: "Contribution due weekly", key: "weeklyContribution", kind: "currency" },
        { header: "Total value of contributions", key: "totalContribution", kind: "currency" },
        { header: "Employee share", key: "employeeShare", kind: "currency" },
        { header: "Employer share", key: "employerShare", kind: "currency" },
      ],
      rows,
    },
  });
}

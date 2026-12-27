import { todayIsoDate } from "@/src/lib/today";
import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { relativeRedirect } from "@/src/lib/relative-redirect";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { getEmployeePostedPayslipHistory } from "@/src/modules/payroll/data/get-pay-runs";
import { resolveEmergencyContacts } from "@/src/modules/hr/lib/emergency-contacts";
import { EMERGENCY_CONTACTS_SELECT } from "@/src/modules/hr/services/emergency-contacts";

export const dynamic = "force-dynamic";

const date = (value: Date | null | undefined) => (value ? value.toISOString().slice(0, 10) : null);

/**
 * "Download my data" (roadmap O14): the signed-in employee's own record as
 * one JSON file — profile, leave, released payslip totals, assets held,
 * change requests and notes shared with HR. Internal HR notes, other
 * people's data and bank account numbers are never included. Audited.
 */
export async function GET() {
  const capabilities = await getUserCapabilities();
  if (!capabilities) return relativeRedirect("/login?next=%2Fme", 303);
  if (!capabilities.employeeId || !capabilities.can("people.profile.view_own")) {
    return new Response("Not found", { status: 404 });
  }
  const employeeId = capabilities.employeeId;

  const employee = await prisma.employee.findUnique({
    where: { id: employeeId },
    include: {
      department: { select: { name: true } },
      position: { select: { title: true } },
      emergencyContacts: EMERGENCY_CONTACTS_SELECT,
    },
  });
  if (!employee) return new Response("Not found", { status: 404 });

  const [leave, payslips, assignments, changeRequests, notes, bankAccounts] = await Promise.all([
    prisma.leaveRequest.findMany({
      where: { employeeId },
      orderBy: { startDate: "desc" },
      select: { requestNumber: true, startDate: true, endDate: true, requestedQuantity: true, status: true, leaveType: { select: { name: true } }, event: { select: { relationship: true, eventDate: true, note: true, eventKind: { select: { name: true } } } } },
    }),
    getEmployeePostedPayslipHistory(employeeId, { all: true }),
    prisma.assetAssignment.findMany({
      where: { employeeId },
      orderBy: { assignedAt: "desc" },
      select: { assignedAt: true, returnedAt: true, asset: { select: { assetNumber: true, manufacturer: true, modelName: true } } },
    }),
    prisma.employeeChangeRequest.findMany({
      where: { employeeId },
      orderBy: { createdAt: "desc" },
      select: { kind: true, status: true, createdAt: true, decidedAt: true, decisionNote: true },
    }),
    prisma.recordComment.findMany({
      where: { entity: "EMPLOYEE", entityId: employeeId, visibility: "EMPLOYEE", deletedAt: null },
      orderBy: { createdAt: "asc" },
      select: { body: true, createdAt: true, authorUserId: true },
    }),
    prisma.employeeBankAccount.findMany({
      where: { employeeId, isActive: true },
      select: { bankName: true, accountNumberLastFour: true, isPrimary: true },
    }),
  ]);

  const data = {
    exportedAt: new Date().toISOString(),
    profile: {
      employeeNumber: employee.employeeNumber,
      firstName: employee.firstName,
      middleName: employee.middleName,
      lastName: employee.lastName,
      preferredName: employee.preferredName,
      workEmail: employee.workEmail,
      personalEmail: employee.personalEmail,
      phone: employee.phone,
      address: employee.address,
      dateOfBirth: date(employee.dateOfBirth),
      emergencyContacts: resolveEmergencyContacts({ ...employee, contacts: employee.emergencyContacts }),
      nisNumber: employee.nisNumber,
      birNumber: employee.birNumber,
      idType: employee.idType,
      idNumber: employee.idNumber,
      department: employee.department?.name ?? null,
      position: employee.position?.title ?? null,
      employmentType: employee.employmentType,
      employmentStatus: employee.employmentStatus,
      hireDate: date(employee.hireDate),
    },
    payAccounts: bankAccounts.map((row) => ({ bank: row.bankName, accountEnding: row.accountNumberLastFour, primary: row.isPrimary })),
    leave: leave.map((row) => ({
      number: row.requestNumber,
      type: row.leaveType.name,
      event: row.event ? { for: row.event.eventKind.name, concerns: row.event.relationship, date: date(row.event.eventDate), note: row.event.note } : null,
      from: date(row.startDate),
      to: date(row.endDate),
      days: Number(row.requestedQuantity.toString()),
      status: row.status,
    })),
    payslips: payslips.items.map((item) => ({
      period: item.periodName,
      currency: item.currency,
      gross: item.grossPay,
      paye: item.paye,
      nis: item.nis,
      healthSurcharge: item.healthSurcharge,
      deductions: item.totalDeductions,
      net: item.netPay,
    })),
    assets: assignments.map((row) => ({
      asset: row.asset.assetNumber,
      item: [row.asset.manufacturer, row.asset.modelName].filter(Boolean).join(" "),
      from: date(row.assignedAt),
      returned: date(row.returnedAt),
    })),
    changeRequests: changeRequests.map((row) => ({
      kind: row.kind,
      status: row.status,
      asked: date(row.createdAt),
      decided: date(row.decidedAt),
      note: row.decisionNote,
    })),
    notesWithHr: notes.map((row) => ({ at: row.createdAt.toISOString(), byYou: row.authorUserId === capabilities.userId, text: row.body })),
  };

  const metadata = await getAuditRequestMetadata();
  await recordAuditEvent(prisma, {
    userId: capabilities.userId,
    organizationId: employee.organizationId,
    moduleKey: "hr",
    action: "EXPORT",
    entityType: "Employee",
    entityId: employee.id,
    description: `Employee ${employee.employeeNumber} downloaded their own data.`,
    ...metadata,
  });

  return new Response(JSON.stringify(data, null, 2), {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "content-disposition": `attachment; filename="my-data-${employee.employeeNumber}-${todayIsoDate()}.json"`,
      "cache-control": "no-store",
    },
  });
}

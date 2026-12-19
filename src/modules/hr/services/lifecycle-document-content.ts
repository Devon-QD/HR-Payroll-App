/**
 * What each lifecycle document says, read from the records that own the facts.
 * No salary, bank or tax amounts, and no task notes. Something that was never
 * recorded reads "Not recorded".
 */
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { formatDisplayDate, formatDisplayDateTime, humanizeEnum } from "@/src/lib/format";
import { userNames } from "@/src/lib/user-names";
import { formatHistoricalDate } from "@/src/modules/assets/lib/asset-certainty";
import { assetDisplayName } from "@/src/modules/assets/lib/employee-assigned-asset";
import { EXCEPTION_LABEL, isOutstanding, type ExceptionKind } from "@/src/modules/assets/lib/exit-assets";
import { readExitAssets } from "@/src/modules/assets/services/exit-assets";
import { DOCUMENT_KINDS, masked, type DocumentContent, type DocumentKind, type DocumentSection } from "@/src/modules/hr/lib/lifecycle-documents";
import { ADVICE, OBJECTIVE_RESULTS, parseObjectiveResults, parseObjectives, REVIEW_RESULTS, type Advice, type ReviewResult } from "@/src/modules/hr/lib/probation-plan";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";
import { MODE_LABEL, parseMode } from "@/src/modules/signoff/lib/policy-modes";

export type ContentResult = { ok: true; content: DocumentContent } | { ok: false; message: string };
type Part = { facts?: [string, string][]; sections: DocumentSection[]; notes?: string[]; signatures?: string[] };
type Built = Part | string;

const NONE = "Not recorded";
const day = (value: Date | null | undefined) => formatDisplayDate(value, { fallback: NONE });
const moment = (value: Date | null | undefined) => formatDisplayDateTime(value, { fallback: NONE });
const condition = (value: string | null) => (value ? humanizeEnum(value) : NONE);
const person = { select: { firstName: true, lastName: true } } as const;
const full = (p: { firstName: string; lastName: string }) => `${p.firstName} ${p.lastName}`.trim();
const by = (names: Map<string, string>, id: string | null, at: Date | null) => [id ? (names.get(id) ?? "A former user") : null, at ? moment(at) : null].filter(Boolean).join(", ") || NONE;

const EMPLOYEE = {
  id: true, firstName: true, middleName: true, lastName: true, preferredName: true, employeeNumber: true, hireDate: true, employmentType: true, workEmail: true, personalEmail: true, phone: true, address: true, dateOfBirth: true,
  nisNumber: true, birNumber: true, idType: true, idNumber: true,
  department: { select: { name: true } }, position: { select: { title: true, reportsToPosition: { select: { title: true } } } },
  emergencyContacts: { orderBy: { position: "asc" }, select: { name: true, relationship: true, phone: true } },
} as const satisfies Prisma.EmployeeSelect;
type Employee = Prisma.EmployeeGetPayload<{ select: typeof EMPLOYEE }>;
type Of = { organizationId: string; employee: Employee; /** The issuer's access to the Asset Register. */ assets: Prisma.AssetWhereInput | null };

// ── Joining and leaving cases ────────────────────────────────────────────────

const TASKS = { tasks: { orderBy: { sortOrder: "asc" } } } as const;
type TaskRow = Prisma.EmployeeOnboardingTaskGetPayload<object> | Prisma.EmployeeOffboardingTaskGetPayload<object>;

function taskOutcome(t: TaskRow, names: Map<string, string>): string {
  if (t.waivedAt) return `Waived: ${t.waivedReason ?? NONE} (${by(names, t.waivedByUserId, t.waivedAt)})`;
  if (t.status === "COMPLETED") return `Done (${t.settledBySystem && !t.completedByUserId ? `read from the record, ${moment(t.completedAt)}` : by(names, t.completedByUserId, t.completedAt)})`;
  if (t.status === "SKIPPED") return "Not needed";
  if (t.deferredUntil) return `Put off until ${day(t.deferredUntil)}: ${t.deferredReason ?? NONE}`;
  return t.status === "BLOCKED" ? "Blocked" : t.submittedAt ? "Waiting for a check" : "Not done";
}

async function ownerNames(tasks: TaskRow[]): Promise<(t: TaskRow) => string> {
  const ids = (kind: string) => tasks.filter((t) => t.ownerKind === kind).flatMap((t) => t.ownerId ?? []);
  const [departments, roles] = await Promise.all([prisma.department.findMany({ where: { id: { in: ids("DEPARTMENT") } }, select: { id: true, name: true } }), prisma.role.findMany({ where: { id: { in: ids("ROLE") } }, select: { id: true, name: true } })]);
  const named = new Map([...departments, ...roles].map((r) => [r.id, r.name]));
  return (t) => (t.ownerKind === "EMPLOYEE" ? "The employee" : t.ownerKind ? (named.get(t.ownerId ?? "") ?? "No longer in use") : "Human Resources");
}

const taskUsers = (tasks: TaskRow[]) => userNames(tasks.flatMap((t) => [t.completedByUserId, t.waivedByUserId]));

async function templateName(id: string | null, version: number | null): Promise<string> {
  const row = id ? await prisma.employeeLifecycleTemplate.findUnique({ where: { id }, select: { name: true } }) : null;
  return row ? `${row.name}, version ${version ?? 1}` : NONE;
}

async function taskTable(title: string, tasks: TaskRow[]): Promise<DocumentSection> {
  const [names, owner] = await Promise.all([taskUsers(tasks), ownerNames(tasks)]);
  return { title, columns: ["Task", "Who", "Outcome"], rows: tasks.map((t) => [`${t.label}${t.mandatory ? "" : " (optional)"}`, owner(t), taskOutcome(t, names)]), empty: "No tasks." };
}

async function onboardingSummary({ organizationId, employee }: Of): Promise<Built> {
  const row = await prisma.employeeOnboardingCase.findFirst({ where: { organizationId, employeeId: employee.id, status: { not: "CANCELLED" } }, orderBy: { openedAt: "desc" }, include: TASKS });
  if (!row) return "They have no onboarding case, so there is nothing to summarise.";
  return {
    facts: [["Case", row.caseNumber ?? NONE], ["Kind of start", humanizeEnum(row.caseType)], ["Start date", day(row.confirmedStartDate ?? row.proposedStartDate)], ["Opened", moment(row.openedAt)], ["Completed", row.completedAt ? moment(row.completedAt) : "Not yet"], ["Template", await templateName(row.templateId, row.templateVersion)]],
    sections: [await taskTable("Tasks", row.tasks)],
  };
}

const exitCase = (of: Of) => prisma.employeeOffboardingCase.findFirst({ where: { organizationId: of.organizationId, employeeId: of.employee.id, status: { not: "CANCELLED" } }, orderBy: { openedAt: "desc" }, include: TASKS });
const NO_EXIT = "They have no exit case.";

async function equipmentSettled(row: NonNullable<Awaited<ReturnType<typeof exitCase>>>): Promise<{ section: DocumentSection; open: number }> {
  // A closed exit says how things were settled then, not where they are now.
  const items = row.status === "COMPLETED" ? await prisma.exitAssetItem.findMany({ where: { caseId: row.id }, orderBy: { assetNumber: "asc" } }) : await readExitAssets(prisma, row);
  return {
    open: items.filter((i) => isOutstanding(i.state)).length,
    section: {
      title: "Equipment", columns: ["Number", "Item", "How it stands"], empty: "They held no equipment when the exit started.",
      rows: items.map((i) => [i.assetNumber, i.name, i.state === "EXCEPTION" ? `Exception: ${EXCEPTION_LABEL[i.exceptionKind as ExceptionKind] ?? "Another reason"}${i.exceptionReason ? `. ${i.exceptionReason}` : ""}` : (i.outcome ?? (i.state === "OPEN" ? "Still with them" : "Settled"))]),
    },
  };
}

async function exitSummary(of: Of): Promise<Built> {
  const row = await exitCase(of);
  if (!row) return NO_EXIT;
  return {
    facts: [["Case", row.caseNumber ?? NONE], ["Reason", row.reasonCode ? humanizeEnum(row.reasonCode) : NONE], ["Notice given", day(row.noticeDate)], ["Last working day", day(row.lastWorkingDate)], ["Employment ends", day(row.separationDate)], ["Login closed", row.accessClosedAt ? moment(row.accessClosedAt) : "Not recorded as closed"], ["Cleared", row.clearedAt ? moment(row.clearedAt) : "Not yet"], ["Template", await templateName(row.templateId, row.templateVersion)]],
    sections: [await taskTable("Tasks", row.tasks), (await equipmentSettled(row)).section],
    notes: ["Final pay is worked out in payroll. This document does not hold it back or change it."],
  };
}

async function departmentClearance(of: Of): Promise<Built> {
  const row = await exitCase(of);
  if (!row) return NO_EXIT;
  const [names, owner] = await Promise.all([taskUsers(row.tasks), ownerNames(row.tasks)]);
  const groups = new Map<string, TaskRow[]>();
  for (const t of row.tasks) groups.set(owner(t), [...(groups.get(owner(t)) ?? []), t]);
  // The reason for leaving is left out: departments are not told it.
  return {
    facts: [["Case", row.caseNumber ?? NONE], ["Last working day", day(row.lastWorkingDate)]],
    sections: [...groups].map(([who, tasks]) => ({ title: who, columns: ["Task", "Outcome", "Initials"], rows: tasks.map((t) => [t.label, taskOutcome(t, names), ""]) })),
    signatures: [...groups.keys()].slice(0, 8),
  };
}

async function finalClearance(of: Of): Promise<Built> {
  const row = await exitCase(of);
  if (!row) return NO_EXIT;
  if (row.status !== "CLEARED" && row.status !== "COMPLETED") return "They are not cleared yet. Finish what is needed before clearance first.";
  const equipment = await equipmentSettled(row);
  if (equipment.open) return `${equipment.open === 1 ? "One item" : `${equipment.open} items`} of equipment still has to be returned or settled.`;
  const left = row.tasks.filter((t) => t.mandatory && t.status !== "COMPLETED" && t.status !== "SKIPPED");
  return {
    facts: [["Case", row.caseNumber ?? NONE], ["Last working day", day(row.lastWorkingDate)], ["Cleared", moment(row.clearedAt ?? row.completedAt)]],
    sections: [
      { title: "Clearance", text: `${full(of.employee)} has met what ${row.status === "COMPLETED" ? "the exit asked for" : "was needed before clearance"}.` },
      equipment.section,
      ...(left.length ? [await taskTable("Still to do after clearance", left)] : []),
    ],
    signatures: ["Employee", "Human Resources"],
  };
}

async function outstandingEquipment(of: Of): Promise<Built> {
  const row = await exitCase(of);
  if (!row || row.status === "COMPLETED") return "This report is for somebody whose exit is open.";
  const items = (await readExitAssets(prisma, row)).filter((i) => isOutstanding(i.state));
  return {
    facts: [["Case", row.caseNumber ?? NONE], ["Last working day", day(row.lastWorkingDate)]],
    sections: [{ title: "Still to be returned or settled", columns: ["Number", "Item", "Condition when the exit started", "Where it stands"], rows: items.map((i) => [i.assetNumber, i.name, condition(i.conditionAtStart), i.outcome ?? "Still with them"]), empty: "Nothing is outstanding." }],
    notes: ["This is a list, not a charge. Nothing is taken from anybody's pay because of it."],
    signatures: ["Employee", "Human Resources"],
  };
}

// ── Employment ──────────────────────────────────────────────────────────────

const contractOf = (of: Of, where: Prisma.EmploymentContractWhereInput = {}) =>
  prisma.employmentContract.findFirst({
    where: { employeeId: of.employee.id, employee: { organizationId: of.organizationId }, ...where }, orderBy: [{ isCurrent: "desc" }, { startDate: "desc" }],
    select: { id: true, contractNumber: true, contractType: true, startDate: true, endDate: true, jobTitle: true, probationEndDate: true, probationDecisions: { where: { voidedAt: null }, orderBy: { createdAt: "asc" } }, probationPlan: { include: { reviews: { orderBy: { dueOn: "asc" } } } } },
  });
const contractFacts = (c: NonNullable<Awaited<ReturnType<typeof contractOf>>>): [string, string][] => [["Contract", c.contractNumber ?? NONE], ["Job title", c.jobTitle], ["Contract starts", day(c.startDate)], ["Contract ends", c.endDate ? day(c.endDate) : "No end date"]];

async function assumptionOfDuties(of: Of): Promise<Built> {
  const [contract, item] = await Promise.all([contractOf(of), prisma.employeeFileChecklistItem.findUnique({ where: { employeeId_itemType: { employeeId: of.employee.id, itemType: "ASSUMPTION_OF_DUTY" } }, select: { assumptionOfDutySignedAt: true, assumptionOfDutyConfirmedByUserId: true } })]);
  const names = await userNames([item?.assumptionOfDutyConfirmedByUserId]);
  return {
    facts: [["Employment started", day(of.employee.hireDate)], ["Reports to", of.employee.position?.reportsToPosition?.title ?? NONE], ...(contract ? contractFacts(contract) : [["Contract", NONE] as [string, string]])],
    sections: [
      { title: "Recorded on their file", facts: [["Signed", moment(item?.assumptionOfDutySignedAt)], ["Confirmed by", item?.assumptionOfDutyConfirmedByUserId ? (names.get(item.assumptionOfDutyConfirmedByUserId) ?? "A former user") : NONE]] },
      { title: "Declaration", text: "I took up the duties of this position on the date written beside my signature." },
    ],
    signatures: ["Employee", "Supervisor", "Human Resources"],
  };
}

async function informationForm({ employee: e }: Of): Promise<Built> {
  const ask = (label: string, value: string | null | undefined) => [label, value?.trim() || NONE, ""];
  return {
    sections: [
      { title: "Check each line. Write a change only where something is wrong.", columns: ["What we hold", "On record", "Change to"], rows: [
        ask("First name", e.firstName), ask("Middle name", e.middleName), ask("Last name", e.lastName), ask("Preferred name", e.preferredName), ask("Date of birth", e.dateOfBirth ? day(e.dateOfBirth) : null), ask("Phone", e.phone), ask("Personal email", e.personalEmail), ask("Address", e.address),
        ["National Insurance number", masked(e.nisNumber), ""], ["BIR file number", masked(e.birNumber), ""], [e.idType ? humanizeEnum(e.idType) : "Identification", masked(e.idNumber), ""],
      ] },
      { title: "Emergency contacts", columns: ["Name", "Relationship", "Phone", "Change to"], rows: e.emergencyContacts.map((c) => [c.name ?? NONE, c.relationship ?? NONE, c.phone ?? NONE, ""]), empty: "None recorded. Please give at least one." },
    ],
    signatures: ["Employee"],
  };
}

async function policyRecord({ organizationId, employee }: Of): Promise<Built> {
  const rows = await prisma.policySignature.findMany({ where: { employeeId: employee.id, policy: { organizationId }, returnedAt: null }, orderBy: { signedAt: "desc" }, include: { policy: { select: { title: true, reference: true } } } });
  const names = await userNames(rows.map((r) => r.verifiedByUserId));
  return {
    sections: [{
      title: "Policies", columns: ["Policy", "Version", "How", "When", "Name given", "Checked by"], empty: "They have not acknowledged any policy in EdgeConnect.",
      rows: rows.map((r) => [[r.policy.title, r.policy.reference].filter(Boolean).join(", "), String(r.version), `${MODE_LABEL[parseMode(r.mode)]}${r.score != null && r.scoreOutOf ? ` (${r.score} of ${r.scoreOutOf})` : ""}`, moment(r.signedAt), r.signedName, r.verifyBy ? (r.verifiedAt ? by(names, r.verifiedByUserId, r.verifiedAt) : "Waiting for a check") : "Not needed"]),
    }],
  };
}

const OUTCOME: Record<string, string> = { CONFIRM: "Appointment confirmed", EXTEND: "Probation extended", END: "Appointment not continued" };

async function probationSummary(of: Of): Promise<Built> {
  const contract = await contractOf(of, { OR: [{ probationEndDate: { not: null } }, { probationDecisions: { some: {} } }, { probationPlan: { isNot: null } }] });
  if (!contract) return "No probation is recorded for them.";
  const { probationPlan: plan, probationDecisions: decisions } = contract;
  const names = await userNames([plan?.reviewerUserId, ...(plan?.reviews ?? []).map((r) => r.completedByUserId), ...decisions.map((d) => d.decidedByUserId)]);
  return {
    facts: [...contractFacts(contract), ["Probation ends", day(contract.probationEndDate)], ["Reviewer", plan ? (names.get(plan.reviewerUserId) ?? "A former user") : NONE]],
    sections: [
      ...(plan ? [
        { title: "Objectives", text: parseObjectives(plan.objectives).map((o, i) => `${i + 1}. ${o}`).join("\n") || "None set." },
        ...plan.reviews.map((r): DocumentSection => ({
          title: `${r.label}, due ${day(r.dueOn)}`,
          ...(r.completedAt
            ? { facts: [["Done", by(names, r.completedByUserId, r.completedAt)], ["Result", REVIEW_RESULTS[r.result as ReviewResult] ?? NONE], ["Advice", r.recommendation ? (ADVICE[r.recommendation as Advice] ?? NONE) : "None given"], ...parseObjectiveResults(r.objectiveResults).map((o): [string, string] => [o.text, OBJECTIVE_RESULTS[o.result] ?? NONE]), ...(r.comments ? [["Comments", r.comments] as [string, string]] : [])] }
            : { text: "Not done." }),
        })),
      ] : [{ title: "Reviews", text: "No review plan was set up." }]),
      { title: "Decisions", columns: ["Decision", "Date", "By", "Detail"], empty: "No decision has been recorded.", rows: decisions.map((d) => [OUTCOME[d.outcome] ?? d.outcome, day(d.decidedOn), d.decidedByUserId ? (names.get(d.decidedByUserId) ?? "A former user") : NONE, [d.newProbationEndDate ? `Until ${day(d.newProbationEndDate)}` : null, d.lastWorkingDay ? `Last working day ${day(d.lastWorkingDay)}` : null, d.reason, d.authorityNumber].filter(Boolean).join(". ")]) },
    ],
    signatures: ["Employee", "Reviewer", "Human Resources"],
  };
}

async function confirmationRecord(of: Of): Promise<Built> {
  const contract = await contractOf(of, { probationDecisions: { some: { outcome: "CONFIRM", voidedAt: null } } });
  const decision = contract?.probationDecisions.find((d) => d.outcome === "CONFIRM");
  if (!contract || !decision) return "No decision confirming their appointment is recorded.";
  const names = await userNames([decision.decidedByUserId]);
  return {
    facts: [...contractFacts(contract), ["Probation ended", day(contract.probationEndDate)]],
    sections: [{ title: "Confirmation", text: `${full(of.employee)}'s appointment as ${contract.jobTitle} was confirmed.`, facts: [["Date", day(decision.decidedOn)], ["Decided by", decision.decidedByUserId ? (names.get(decision.decidedByUserId) ?? "A former user") : NONE], ["Authority", [decision.authorityType ? humanizeEnum(decision.authorityType) : null, decision.authorityNumber, decision.authorityDate ? day(decision.authorityDate) : null].filter(Boolean).join(", ") || NONE]] }],
    signatures: ["Human Resources"],
  };
}

// ── Equipment ───────────────────────────────────────────────────────────────

async function equipment(of: Of, kind: DocumentKind): Promise<Built> {
  if (!of.assets) return "You need access to the Asset Register for this document.";
  const scope = { organizationId: of.organizationId, AND: [of.assets] } satisfies Prisma.AssetWhereInput;
  // access.where("view") is passed in as `of.assets`.
  const rows = await prisma.assetAssignment.findMany({
    where: { organizationId: of.organizationId, employeeId: of.employee.id, asset: scope }, orderBy: [{ assignedAt: "asc" }, { createdAt: "asc" }],
    include: { asset: { select: { id: true, assetNumber: true, assetTag: true, serialNumber: true, manufacturer: true, modelName: true, status: true } } },
  });
  const names = await userNames(rows.flatMap((r) => [r.assignedByUserId, r.receiptAcknowledgedByUserId]));
  const item = (r: (typeof rows)[number]) => [r.asset.assetTag?.trim() || r.asset.assetNumber, assetDisplayName(r.asset), r.asset.serialNumber ?? NONE];
  const since = (r: (typeof rows)[number]) => (r.originalAssignedPrecision ? `${formatHistoricalDate(r.originalAssignedOn?.toISOString().slice(0, 10), r.originalAssignedPrecision)} (entered ${moment(r.assignedAt)})` : moment(r.assignedAt));
  const notes = ["Only equipment the person who issued this may see is listed."];
  const open = rows.filter((r) => !r.returnedAt);
  const signatures = ["Employee", "Issued by"];
  if (kind === "EQUIPMENT_ISSUED") return { sections: [{ title: "Equipment with them now", columns: ["Number", "Item", "Serial number", "Since", "Condition then", "Given by", "Due back"], rows: open.map((r) => [...item(r), since(r), condition(r.conditionAtIssue), r.assignedByUserId ? (names.get(r.assignedByUserId) ?? "A former user") : NONE, r.expectedReturnAt ? day(r.expectedReturnAt) : "No date"]), empty: "They hold no equipment." }], notes, signatures };
  if (kind === "EQUIPMENT_RECEIVED") return { sections: [{ title: "Equipment with them now", columns: ["Number", "Item", "Serial number", "Since", "Receipt confirmed"], rows: open.map((r) => [...item(r), since(r), r.receiptAcknowledgedAt ? by(names, r.receiptAcknowledgedByUserId, r.receiptAcknowledgedAt) : "Not confirmed"]), empty: "They hold no equipment." }], notes, signatures: ["Employee"] };
  if (kind === "EQUIPMENT_RETURNED") return { sections: [{ title: "Equipment they gave back", columns: ["Number", "Item", "Serial number", "Returned", "Condition then", "Condition when issued"], rows: rows.filter((r) => r.returnedAt).map((r) => [...item(r), moment(r.returnedAt), condition(r.conditionAtReturn), condition(r.conditionAtIssue)]), empty: "Nothing has been returned." }], notes, signatures: ["Employee", "Received by"] };
  if (kind === "EQUIPMENT_HISTORY") return { sections: [{ title: "Everything they have held", columns: ["Number", "Item", "Serial number", "From", "Until", "Condition at the start", "Condition at the end"], rows: rows.map((r) => [...item(r), since(r), r.returnedAt ? moment(r.returnedAt) : "Still with them", condition(r.conditionAtIssue), r.returnedAt ? condition(r.conditionAtReturn) : ""]), empty: "They have held no equipment." }], notes };
  // From one person straight to the next, read from who held it before and after.
  const all = await prisma.assetAssignment.findMany({ where: { organizationId: of.organizationId, assetId: { in: rows.map((r) => r.assetId) }, asset: scope }, orderBy: [{ assignedAt: "asc" }, { createdAt: "asc" }], include: { employee: person } });
  const moves = all.flatMap((next) => {
    const before = all.filter((a) => a.assetId === next.assetId && a.assignedAt < next.assignedAt).at(-1);
    const ours = rows.find((r) => r.assetId === next.assetId);
    if (!ours || !before?.employee || !next.employee || before.employeeId === next.employeeId || (before.employeeId !== of.employee.id && next.employeeId !== of.employee.id)) return [];
    return [[...item(ours), full(before.employee), full(next.employee), moment(next.assignedAt), condition(next.conditionAtIssue)]];
  });
  return { sections: [{ title: "Equipment that went from one person to another", columns: ["Number", "Item", "Serial number", "From", "To", "When", "Condition then"], rows: moves, empty: "Nothing they held came from, or went to, another person." }], notes, signatures: ["Given by", "Received by"] };
}

const BUILD: Record<DocumentKind, (of: Of) => Promise<Built>> = {
  ONBOARDING_SUMMARY: onboardingSummary, ASSUMPTION_OF_DUTIES: assumptionOfDuties, INFORMATION_FORM: informationForm, POLICY_RECORD: policyRecord, PROBATION_SUMMARY: probationSummary, CONFIRMATION_RECORD: confirmationRecord,
  EQUIPMENT_ISSUED: (of) => equipment(of, "EQUIPMENT_ISSUED"), EQUIPMENT_RECEIVED: (of) => equipment(of, "EQUIPMENT_RECEIVED"), EQUIPMENT_TRANSFERRED: (of) => equipment(of, "EQUIPMENT_TRANSFERRED"), EQUIPMENT_RETURNED: (of) => equipment(of, "EQUIPMENT_RETURNED"), EQUIPMENT_HISTORY: (of) => equipment(of, "EQUIPMENT_HISTORY"),
  EQUIPMENT_OUTSTANDING: outstandingEquipment, DEPARTMENT_CLEARANCE: departmentClearance, FINAL_CLEARANCE: finalClearance, EXIT_SUMMARY: exitSummary,
};

export async function buildDocument(input: { organizationId: string; employeeId: string; kind: DocumentKind; assets: Prisma.AssetWhereInput | null }): Promise<ContentResult> {
  const [employee, organization] = await Promise.all([
    prisma.employee.findFirst({ where: { id: input.employeeId, organizationId: input.organizationId, deletedAt: null, AND: staffOnlyEmployeeWhere() }, select: EMPLOYEE }),
    prisma.organization.findUniqueOrThrow({ where: { id: input.organizationId }, select: { name: true } }),
  ]);
  if (!employee) return { ok: false, message: "We couldn't find this person. Their record may have been deleted — refresh the page." };
  const built = await BUILD[input.kind]({ organizationId: input.organizationId, employee, assets: input.assets });
  if (typeof built === "string") return { ok: false, message: built };
  return {
    ok: true,
    content: {
      title: DOCUMENT_KINDS[input.kind].title, organization: organization.name, person: full(employee),
      facts: [["Employee", full(employee)], ["Employee number", employee.employeeNumber], ["Position", employee.position?.title ?? NONE], ["Department", employee.department?.name ?? NONE], ...(built.facts ?? [])],
      sections: built.sections, notes: built.notes ?? [], signatures: built.signatures ?? [],
    },
  };
}

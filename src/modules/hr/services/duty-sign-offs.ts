/**
 * Assumption of duty. The employee signs, the supervisor confirms the day, and
 * HR settles it when the days don't match or there is no supervisor. A form is
 * never deleted; starting it again keeps what it said in the activity log.
 */
import { ConfigurationStatus, Prisma, SettingDataType } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import type { AuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { lockAdvisoryXact } from "@/src/lib/db-concurrency";
import { formatDisplayDate } from "@/src/lib/format";
import { todayIsoDate } from "@/src/lib/today";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { loadHolidaySet } from "@/src/modules/communication/helpdesk/services/help-desk-directory";
import { changeWorkflow } from "@/src/modules/governance/services/leave-change";
import { afterLeaveChange } from "@/src/modules/governance/services/leave-entry";
import { resolveEmployeeSupervisor } from "@/src/modules/hr/data/resolve-employee-supervisor";
import {
  checkResumeDate, contractNeedsForm, DUTY_DEFAULTS, DUTY_SETTING_CODE, dueBack, dutyGap, dutyRights, firstDayAtWork, isOpenDuty, leaveNeedsForm, parseDutyDetails, parseDutySettings,
  type DutyDetails, type DutyKind, type DutySettings, type DutyViewer, type LeaveSpan,
} from "@/src/modules/hr/lib/duty-sign-off";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";
import { addIsoDays } from "@/src/modules/hr/lib/whos-out-live";
import { completeOnboardingTask } from "@/src/modules/hr/services/employee-lifecycle-cases";
import { tellAboutDuty } from "@/src/modules/hr/services/notify-duty-sign-offs";

type Tx = Prisma.TransactionClient;
type Db = Tx | typeof prisma;
export type DutyActor = DutyViewer & { organizationId: string; audit?: Partial<AuditRequestMetadata> };
export type DutyResult = { ok: boolean; message: string };

const at = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const iso = (date: Date) => date.toISOString().slice(0, 10);
const no = (message: string): DutyResult => ({ ok: false, message });
const CHANGED = "This form has changed since you opened it. Refresh the page to see where it stands.";
const FINAL_LEAVE = ["APPROVED", "RECEIVED"] as const;
const WORKING = ["ACTIVE", "ON_LEAVE"] as const;
/** Long enough for a run of holidays and weekends between the last day and the first. */
const LOOK_BACK = 30;
const BOUNDS = { maxWait: 10_000, timeout: 30_000 };

// ---- Settings -------------------------------------------------------------

export async function loadDutySettings(organizationId: string, db: Db = prisma): Promise<DutySettings | null> {
  const row = await db.domainSetting.findUnique({ where: { organizationId_settingCode: { organizationId, settingCode: DUTY_SETTING_CODE } }, select: { value: true } });
  return parseDutySettings(row?.value);
}

const settingRow = (organizationId: string, value: DutySettings) => ({
  organizationId, settingCode: DUTY_SETTING_CODE, moduleKey: "hr", name: "Assumption of duty", description: "Which leave and contracts need a signed assumption of duty.",
  dataType: SettingDataType.JSON, value: value as unknown as Prisma.InputJsonValue, status: ConfigurationStatus.ACTIVE,
});

/** The first run starts it from that day, so nobody is asked to sign for the past. */
async function startedSettings(organizationId: string, today: string): Promise<DutySettings> {
  const saved = await loadDutySettings(organizationId);
  if (saved) return saved;
  await prisma.domainSetting.createMany({ data: [settingRow(organizationId, { ...DUTY_DEFAULTS, from: today })], skipDuplicates: true });
  return (await loadDutySettings(organizationId)) ?? { ...DUTY_DEFAULTS, on: false, from: today };
}

export async function saveDutySettings(actor: DutyActor, input: Omit<DutySettings, "from">, today = todayIsoDate()): Promise<DutyResult> {
  return prisma.$transaction(async (tx) => {
    await lockAdvisoryXact(tx, "duty-sign-offs", actor.organizationId);
    const before = await loadDutySettings(actor.organizationId, tx);
    // Switched back on: from today, not for everything missed while it was off.
    const value: DutySettings = { ...input, from: before && (before.on || !input.on) ? before.from : today };
    const row = settingRow(actor.organizationId, value);
    await tx.domainSetting.upsert({
      where: { organizationId_settingCode: { organizationId: actor.organizationId, settingCode: DUTY_SETTING_CODE } },
      create: row, update: { value: row.value, version: { increment: 1 }, status: ConfigurationStatus.ACTIVE },
    });
    await recordAuditEvent(tx, { userId: actor.userId, organizationId: actor.organizationId, moduleKey: "hr", action: "UPDATE", entityType: "DomainSetting", entityId: DUTY_SETTING_CODE, description: "Changed when an assumption of duty is needed.", oldValues: before, newValues: value, ...actor.audit });
    return { ok: true, message: input.on ? "Saved. It applies to anyone due back or starting from now on." : "Saved. No new forms will be started." };
  }, BOUNDS);
}

// ---- Making forms ---------------------------------------------------------

const leaveSelect = { id: true, employeeId: true, startDate: true, endDate: true, returnToDutyRequired: true, leaveType: { select: { name: true, category: true } } } satisfies Prisma.LeaveRequestSelect;
type LeaveRow = Prisma.LeaveRequestGetPayload<{ select: typeof leaveSelect }>;
const span = (l: LeaveRow): LeaveSpan => ({ id: l.id, start: iso(l.startDate), end: iso(l.endDate), category: l.leaveType.category, returnAsked: l.returnToDutyRequired });
const about = (l: LeaveRow) => (/leave/i.test(l.leaveType.name) ? l.leaveType.name : `${l.leaveType.name} leave`);
const contractSelect = { id: true, employeeId: true, contractNumber: true, startDate: true, endDate: true } satisfies Prisma.EmploymentContractSelect;
type ContractRow = Prisma.EmploymentContractGetPayload<{ select: typeof contractSelect }>;

const approvedLeave = (employeeIds: string[], from: string) =>
  prisma.leaveRequest.findMany({ where: { employeeId: { in: employeeIds }, status: { in: [...FINAL_LEAVE] }, endDate: { gte: at(addIsoDays(from, -LOOK_BACK)) } }, select: leaveSelect, orderBy: { startDate: "asc" } });

async function describe(employeeId: string, subject: { leave: LeaveRow } | { contract: ContractRow }): Promise<{ details: DutyDetails; supervisorUserId: string | null }> {
  const [employee, supervisor] = await Promise.all([
    prisma.employee.findUniqueOrThrow({ where: { id: employeeId }, select: { firstName: true, lastName: true, employeeNumber: true, department: { select: { name: true } }, position: { select: { title: true } }, assignments: { where: { isCurrent: true }, take: 1, select: { position: { select: { title: true } } } } } }),
    resolveEmployeeSupervisor(employeeId),
  ]);
  const known = supervisor?.supervisorUserId && supervisor.supervisorEmployeeId !== employeeId ? supervisor : null;
  const what = "leave" in subject
    ? { about: about(subject.leave), from: iso(subject.leave.startDate), to: iso(subject.leave.endDate) }
    : { about: subject.contract.contractNumber ? `contract ${subject.contract.contractNumber}` : "a new contract", from: iso(subject.contract.startDate), to: subject.contract.endDate ? iso(subject.contract.endDate) : null };
  return {
    supervisorUserId: known?.supervisorUserId ?? null,
    details: { name: `${employee.firstName} ${employee.lastName}`, employeeNumber: employee.employeeNumber, position: employee.assignments[0]?.position?.title ?? employee.position?.title ?? null, department: employee.department?.name ?? null, supervisor: known?.supervisorEmployeeName ?? null, ...what },
  };
}

/** Null when somebody else has just made it. */
async function makeForm(organizationId: string, employeeId: string, subject: { leave: LeaveRow } | { contract: ContractRow }, expectedOn: string, by: Pick<DutyActor, "userId" | "audit"> | null): Promise<string | null> {
  const { details, supervisorUserId } = await describe(employeeId, subject);
  const link = "leave" in subject ? { kind: "LEAVE", leaveRequestId: subject.leave.id } : { kind: "CONTRACT", contractId: subject.contract.id };
  return prisma.$transaction(async (tx) => {
    await lockAdvisoryXact(tx, "duty-sign-offs", organizationId);
    if (await tx.dutySignOff.findFirst({ where: "leave" in subject ? { leaveRequestId: subject.leave.id } : { contractId: subject.contract.id }, select: { id: true } })) return null;
    const start = `AD-${expectedOn.slice(0, 4)}-`;
    const last = await tx.$queryRaw<{ n: number | null }[]>`SELECT max(substring("reference" from ${start.length + 1}::int)::int) AS n FROM "hr"."duty_sign_offs" WHERE "organizationId" = ${organizationId} AND "reference" LIKE ${`${start}%`}`;
    const reference = `${start}${String((last[0]?.n ?? 0) + 1).padStart(4, "0")}`;
    const row = await tx.dutySignOff.create({ data: { organizationId, employeeId, reference, ...link, details, expectedOn: at(expectedOn), supervisorUserId }, select: { id: true } });
    await recordAuditEvent(tx, { userId: by?.userId ?? null, organizationId, moduleKey: "hr", action: "CREATE", entityType: "DutySignOff", entityId: row.id, description: `Started ${reference}, assumption of duty for ${details.name}.`, newValues: { ...link, expectedOn }, ...by?.audit });
    return row.id;
  }, BOUNDS);
}

const working = { ...staffOnlyEmployeeWhere(), isArchived: false, deletedAt: null, employmentStatus: { in: [...WORKING] } } satisfies Prisma.EmployeeWhereInput;

async function startDueForms(organizationId: string, settings: DutySettings, today: string): Promise<string[]> {
  const earliest = at(addIsoDays(settings.from, -LOOK_BACK));
  const employee = { ...working, organizationId };
  const [ended, contracts, holidays] = await Promise.all([
    prisma.leaveRequest.findMany({ where: { organizationId, status: { in: [...FINAL_LEAVE] }, endDate: { gte: earliest, lt: at(today) }, returnConfirmedAt: null, dutySignOff: null, employee }, select: leaveSelect }),
    settings.contracts
      ? prisma.employmentContract.findMany({ where: { status: "ACTIVE", isCurrent: true, startDate: { gte: earliest, lte: at(today) }, dutySignOff: null, employee }, select: { ...contractSelect, changeType: true } })
      : [],
    loadHolidaySet(organizationId, earliest),
  ]);
  const leave = Map.groupBy(await approvedLeave([...new Set([...ended, ...contracts].map((r) => r.employeeId))], settings.from), (l) => l.employeeId);
  const spansOf = (employeeId: string) => (leave.get(employeeId) ?? []).map(span);
  const isDue = (day: string | null): day is string => day != null && day >= settings.from && day <= today;
  const made: string[] = [];
  for (const row of ended) {
    const one = span(row);
    if (!leaveNeedsForm(one, settings, holidays)) continue;
    const day = dueBack(one, spansOf(row.employeeId), settings, holidays);
    if (!isDue(day) || (await hasReturnWorkflow(organizationId, row))) continue;
    const id = await makeForm(organizationId, row.employeeId, { leave: row }, day, null);
    if (id) made.push(id);
  }
  for (const row of contracts) {
    if (!contractNeedsForm(row.changeType)) continue;
    const { day } = firstDayAtWork(iso(row.startDate), spansOf(row.employeeId), holidays);
    if (!isDue(day)) continue;
    const id = await makeForm(organizationId, row.employeeId, { contract: row }, day, null);
    if (id) made.push(id);
  }
  return made;
}

/** Where the organisation built its own workflow for returning, that decides and there is no form. */
async function hasReturnWorkflow(organizationId: string, leave: { employeeId: string; returnToDutyRequired: boolean; leaveType: { category: string } }): Promise<boolean> {
  return leave.returnToDutyRequired && (await changeWorkflow({ organizationId, employeeId: leave.employeeId, category: leave.leaveType.category, kind: "RETURN" })) != null;
}

/** Unsigned forms follow the records: new dates, another supervisor, or no longer needed. */
async function followRecords(organizationId: string, settings: DutySettings): Promise<void> {
  const rows = await prisma.dutySignOff.findMany({
    where: { organizationId, status: { in: ["AWAITING_EMPLOYEE", "AWAITING_SUPERVISOR"] } },
    include: { employee: { select: { employmentStatus: true, isArchived: true, deletedAt: true } }, leaveRequest: { select: { ...leaveSelect, status: true } }, contract: { select: { ...contractSelect, status: true } } },
  });
  if (rows.length === 0) return;
  const holidays = await loadHolidaySet(organizationId, at(addIsoDays(settings.from, -LOOK_BACK)));
  const leave = Map.groupBy(await approvedLeave([...new Set(rows.map((r) => r.employeeId))], settings.from), (l) => l.employeeId);
  for (const row of rows) {
    const subject = row.leaveRequest ? { leave: row.leaveRequest } : row.contract ? { contract: row.contract } : null;
    if (!subject) continue;
    const { details, supervisorUserId } = await describe(row.employeeId, subject);
    const where = { id: row.id, status: row.status, updatedAt: row.updatedAt };
    if (row.status === "AWAITING_SUPERVISOR") {
      // Signed: only who confirms it may still change.
      if (supervisorUserId !== row.supervisorUserId) await prisma.dutySignOff.updateMany({ where, data: { supervisorUserId, ...(supervisorUserId ? {} : { status: "AWAITING_HR" }) } });
      continue;
    }
    const reason =
      !(WORKING as readonly string[]).includes(row.employee.employmentStatus) || row.employee.isArchived || row.employee.deletedAt ? "The person no longer works here."
      : row.leaveRequest && !(FINAL_LEAVE as readonly string[]).includes(row.leaveRequest.status) ? "The leave was cancelled."
      : row.contract && row.contract.status !== "ACTIVE" ? "The contract is no longer in force."
      : null;
    if (reason) {
      await prisma.$transaction(async (tx) => {
        const done = await tx.dutySignOff.updateMany({ where, data: { status: "CANCELLED", cancelledAt: new Date(), cancelReason: reason } });
        if (done.count) await recordAuditEvent(tx, { userId: null, organizationId, moduleKey: "hr", action: "CANCEL", entityType: "DutySignOff", entityId: row.id, description: `Cancelled ${row.reference}. ${reason}` });
      });
      continue;
    }
    const spans = (leave.get(row.employeeId) ?? []).map(span);
    const expectedOn = row.leaveRequest
      ? firstDayAtWork(addIsoDays(iso(row.leaveRequest.endDate), 1), spans.filter((l) => l.id !== row.leaveRequestId), holidays).day
      : firstDayAtWork(iso(row.contract!.startDate), spans, holidays).day;
    if (expectedOn !== iso(row.expectedOn) || supervisorUserId !== row.supervisorUserId || Object.entries(details).some(([key, value]) => parseDutyDetails(row.details)[key as keyof DutyDetails] !== value)) {
      await prisma.dutySignOff.updateMany({ where, data: { expectedOn: at(expectedOn), details, supervisorUserId } });
    }
  }
}

/** The scheduled run: start what is due and keep unsigned forms in step. */
export async function prepareDutySignOffs(today = todayIsoDate(), only?: string): Promise<{ started: number }> {
  let started = 0;
  for (const { id } of await prisma.organization.findMany({ where: only ? { id: only } : {}, select: { id: true } })) {
    const settings = await startedSettings(id, today);
    await followRecords(id, settings);
    if (!settings.on) continue;
    const made = await startDueForms(id, settings, today);
    started += made.length;
    for (const formId of made) await tellAboutDuty(formId, "STARTED");
  }
  return { started };
}

// ---- Coming back from leave: what the leave page offers -------------------

export async function leaveDutyState(organizationId: string, leaveRequestId: string, today = todayIsoDate()): Promise<{ /** The form takes the place of the plain confirmation. */ replaces: boolean; /** They can say they are back before the last day. */ early: boolean }> {
  const none = { replaces: false, early: false };
  const [settings, row] = await Promise.all([
    loadDutySettings(organizationId),
    prisma.leaveRequest.findFirst({ where: { id: leaveRequestId, organizationId, employee: working }, select: { ...leaveSelect, status: true, returnConfirmedAt: true, dutySignOff: { select: { status: true } } } }),
  ]);
  if (!row) return none;
  if (row.dutySignOff) return { replaces: row.dutySignOff.status !== "CANCELLED", early: false };
  if (!settings?.on || !(FINAL_LEAVE as readonly string[]).includes(row.status) || row.returnConfirmedAt || iso(row.endDate) < addIsoDays(settings.from, -1)) return none;
  const holidays = await loadHolidaySet(organizationId, row.startDate);
  if (!leaveNeedsForm(span(row), settings, holidays) || (await hasReturnWorkflow(organizationId, row))) return none;
  return { replaces: true, early: iso(row.startDate) < today && iso(row.endDate) >= today };
}

export async function openEarlyReturn(actor: DutyActor, leaveRequestId: string, today = todayIsoDate()): Promise<DutyResult & { id?: string }> {
  const row = await prisma.leaveRequest.findFirst({ where: { id: leaveRequestId, organizationId: actor.organizationId }, select: leaveSelect });
  if (!row || (row.employeeId !== actor.employeeId && !actor.isHr)) return no("The leave request could not be found.");
  if (!(await leaveDutyState(actor.organizationId, row.id, today)).early) return no("This leave can't be ended early here. Refresh the page to see where it stands.");
  const holidays = await loadHolidaySet(actor.organizationId, row.startDate);
  const others = (await approvedLeave([row.employeeId], iso(row.startDate))).map(span).filter((l) => l.id !== row.id);
  const id = await makeForm(actor.organizationId, row.employeeId, { leave: row }, firstDayAtWork(addIsoDays(iso(row.endDate), 1), others, holidays).day, actor);
  return id ? { ok: true, id, message: "Started. Enter the day and sign." } : no(CHANGED);
}

// ---- Signing --------------------------------------------------------------

type Loaded = NonNullable<Awaited<ReturnType<typeof load>>>;
async function load(actor: DutyActor, id: string, today: string) {
  const row = await prisma.dutySignOff.findFirst({ where: { id, organizationId: actor.organizationId } });
  if (!row) return null;
  const expectedOn = iso(row.expectedOn);
  const can = dutyRights({ ...row, expectedOn }, actor, today);
  return can.view ? { row, can, expectedOn, kind: row.kind as DutyKind, details: parseDutyDetails(row.details) } : null;
}

const GONE = "This form could not be found.";
const fullName = async (userId: string) => {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { firstName: true, lastName: true } });
  return `${user.firstName} ${user.lastName}`.trim();
};

/** Save one step, if nobody has moved the form since it was read. */
async function step(actor: DutyActor, form: Loaded, data: Prisma.DutySignOffUncheckedUpdateManyInput, log: { action: string; description: string; values?: Prisma.InputJsonValue; before?: Prisma.InputJsonValue }, also?: (tx: Tx) => Promise<void>): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    const { count } = await tx.dutySignOff.updateMany({ where: { id: form.row.id, status: form.row.status, updatedAt: form.row.updatedAt }, data });
    if (count !== 1) return false;
    await also?.(tx);
    await recordAuditEvent(tx, { userId: actor.userId, organizationId: actor.organizationId, moduleKey: "hr", action: log.action, entityType: "DutySignOff", entityId: form.row.id, description: log.description, oldValues: log.before ?? null, newValues: log.values ?? null, ...actor.audit });
    return true;
  }, BOUNDS);
}

/** The return, or the signature on file, once the day is confirmed. Fills in what is empty; never replaces. */
const recordResumed = (form: Loaded, day: string, actor: DutyActor) => async (tx: Tx) => {
  if (form.row.leaveRequestId) {
    await tx.leaveRequest.updateMany({ where: { id: form.row.leaveRequestId, returnConfirmedAt: null }, data: { returnConfirmedAt: at(day), returnConfirmedByUserId: actor.userId } });
    return;
  }
  const key = { employeeId: form.row.employeeId, itemType: "ASSUMPTION_OF_DUTY" } as const;
  const signed = { assumptionOfDutySignedAt: new Date(), assumptionOfDutyConfirmedByUserId: actor.userId };
  await tx.employeeFileChecklistItem.createMany({ data: [{ organizationId: form.row.organizationId, ...key, ...signed }], skipDuplicates: true });
  await tx.employeeFileChecklistItem.updateMany({ where: { ...key, assumptionOfDutySignedAt: null }, data: signed });
};

/** What other parts of the app do about it. The form is already saved, so a failure here is logged only. */
async function followUp(form: Loaded, actor: DutyActor): Promise<void> {
  try {
    if (form.row.leaveRequestId) {
      await afterLeaveChange({ organizationId: actor.organizationId, leaveRequestId: form.row.leaveRequestId, actorUserId: actor.userId, awayChanged: true });
      return;
    }
    const tasks = await prisma.employeeOnboardingTask.findMany({ where: { code: "ISSUE_ASSUMPTION_OF_DUTY", status: { in: ["PENDING", "IN_PROGRESS"] }, case: { employeeId: form.row.employeeId, organizationId: actor.organizationId, status: { in: ["OPEN", "READY"] } } }, select: { id: true } });
    for (const task of tasks) await completeOnboardingTask({ taskId: task.id, completedByUserId: actor.userId, relatedEntityType: "DutySignOff", relatedEntityId: form.row.id, notes: `Signed as ${form.row.reference}.` });
  } catch (error) {
    console.error("[duty] follow-up after a sign-off failed:", error);
  }
}

export async function signDuty(actor: DutyActor, input: { id: string; day: string | null; note: string }, today = todayIsoDate()): Promise<DutyResult> {
  const form = await load(actor, input.id, today);
  if (!form) return no(GONE);
  if (!form.can.sign) return no(form.can.own ? CHANGED : "Only the employee can sign here.");
  const wrong = checkResumeDate(form.kind, form.details, input.day, today);
  if (wrong) return no(wrong);
  const status = form.row.supervisorUserId ? "AWAITING_SUPERVISOR" : "AWAITING_HR";
  const saved = await step(
    actor, form,
    { status, employeeSignedAt: new Date(), employeeSignedByUserId: actor.userId, employeeSignedName: await fullName(actor.userId), resumedOn: at(input.day!), employeeNote: input.note || null },
    { action: "SIGN", description: `Signed ${form.row.reference}, back at work on ${formatDisplayDate(input.day)}.`, values: { resumedOn: input.day } },
  );
  if (!saved) return no(CHANGED);
  await tellAboutDuty(form.row.id, "SIGNED");
  return { ok: true, message: status === "AWAITING_SUPERVISOR" ? "Signed. Your supervisor has been asked to confirm." : "Signed. HR has been asked to confirm." };
}

export async function confirmDuty(actor: DutyActor, input: { id: string; day: string | null; note: string }, today = todayIsoDate()): Promise<DutyResult> {
  const form = await load(actor, input.id, today);
  if (!form) return no(GONE);
  if (!form.can.confirm) return no(form.row.status === "AWAITING_SUPERVISOR" ? "Only their supervisor or HR can confirm this." : CHANGED);
  const wrong = checkResumeDate(form.kind, form.details, input.day, today);
  if (wrong) return no(wrong);
  const day = input.day!;
  if (day !== iso(form.row.resumedOn!) && !input.note) return no("Say why the day is different from what they signed.");
  const gap = dutyGap(form.kind, form.details, form.expectedOn, day);
  const saved = await step(
    actor, form,
    { status: gap ? "AWAITING_HR" : "COMPLETED", supervisorSignedAt: new Date(), supervisorSignedByUserId: actor.userId, supervisorSignedName: await fullName(actor.userId), confirmedOn: at(day), supervisorNote: input.note || null },
    { action: "APPROVE", description: `Confirmed ${form.row.reference}: ${form.details.name} at work from ${formatDisplayDate(day)}.`, values: { confirmedOn: day, gap } },
    recordResumed(form, day, actor),
  );
  if (!saved) return no(CHANGED);
  await followUp(form, actor);
  await tellAboutDuty(form.row.id, gap ? "FOR_HR" : "COMPLETED");
  return { ok: true, message: gap ? "Confirmed. The day is not the one expected, so HR will sort out the rest." : "Confirmed." };
}

export async function reportNotBack(actor: DutyActor, input: { id: string; note: string }, today = todayIsoDate()): Promise<DutyResult> {
  const form = await load(actor, input.id, today);
  if (!form) return no(GONE);
  if (!form.can.notBack) return no(CHANGED);
  const saved = await step(actor, form, { notBackAt: new Date(), notBackByUserId: actor.userId, notBackNote: input.note || null }, { action: "UPDATE", description: `Told HR that ${form.details.name} is not at work (${form.row.reference}).` });
  if (!saved) return no(CHANGED);
  await tellAboutDuty(form.row.id, "NOT_BACK");
  return { ok: true, message: "HR has been told." };
}

/** A form signed by hand, entered by HR. Both signatures are on the paper. */
export async function recordPaperDuty(actor: DutyActor, input: { id: string; day: string | null; note: string }, today = todayIsoDate()): Promise<DutyResult> {
  const form = await load(actor, input.id, today);
  if (!form) return no(GONE);
  if (!form.can.paper) return no(CHANGED);
  const wrong = checkResumeDate(form.kind, form.details, input.day, today);
  if (wrong) return no(wrong);
  const day = input.day!, now = new Date();
  const gap = dutyGap(form.kind, form.details, form.expectedOn, day);
  const own = form.row.employeeSignedAt ? {} : { employeeSignedAt: now, employeeSignedByUserId: actor.userId, employeeSignedName: form.details.name, resumedOn: at(day) };
  const saved = await step(
    actor, form,
    { status: gap ? "AWAITING_HR" : "COMPLETED", onPaper: true, ...own, supervisorSignedAt: now, supervisorSignedByUserId: actor.userId, supervisorSignedName: form.details.supervisor ?? (await fullName(actor.userId)), confirmedOn: at(day), supervisorNote: input.note || null },
    { action: "SIGN", description: `Recorded ${form.row.reference}, signed on paper by ${form.details.name}.`, values: { confirmedOn: day, gap, onPaper: true } },
    recordResumed(form, day, actor),
  );
  if (!saved) return no(CHANGED);
  await followUp(form, actor);
  return { ok: true, message: gap ? "Recorded. The day is not the one expected: say below what was done about it." : "Recorded." };
}

/** HR closes it: after sorting out an early or late day, or in place of a supervisor. */
export async function settleDuty(actor: DutyActor, input: { id: string; day: string | null; note: string }, today = todayIsoDate()): Promise<DutyResult> {
  const form = await load(actor, input.id, today);
  if (!form) return no(GONE);
  if (!form.can.settle) return no(form.can.own ? "Someone else in HR has to settle your own form." : CHANGED);
  const confirmed = form.row.confirmedOn ? iso(form.row.confirmedOn) : null;
  const day = confirmed ?? input.day;
  const wrong = confirmed ? null : checkResumeDate(form.kind, form.details, day, today);
  if (wrong) return no(wrong);
  const gap = dutyGap(form.kind, form.details, form.expectedOn, day!);
  if (!input.note && (gap || (form.row.resumedOn && iso(form.row.resumedOn) !== day))) return no("Say what was done about the days.");
  const saved = await step(
    actor, form,
    { status: "COMPLETED", confirmedOn: at(day!), settledAt: new Date(), settledByUserId: actor.userId, settledNote: input.note || null },
    { action: "APPROVE", description: `Settled ${form.row.reference} for ${form.details.name}.`, values: { confirmedOn: day, note: input.note || null } },
    confirmed ? undefined : recordResumed(form, day!, actor),
  );
  if (!saved) return no(CHANGED);
  if (!confirmed) await followUp(form, actor);
  await tellAboutDuty(form.row.id, "COMPLETED");
  return { ok: true, message: "Settled." };
}

export async function cancelDuty(actor: DutyActor, input: { id: string; reason: string }, today = todayIsoDate()): Promise<DutyResult> {
  const form = await load(actor, input.id, today);
  if (!form) return no(GONE);
  if (!form.can.cancel) return no(CHANGED);
  if (input.reason.length < 3) return no("Say why it is not needed.");
  const saved = await step(actor, form, { status: "CANCELLED", cancelledAt: new Date(), cancelledByUserId: actor.userId, cancelReason: input.reason }, { action: "CANCEL", description: `Cancelled ${form.row.reference} for ${form.details.name}.`, values: { reason: input.reason } });
  return saved ? { ok: true, message: "Cancelled. It is kept, and you can start it again." } : no(CHANGED);
}

const BLANK = {
  status: "AWAITING_EMPLOYEE", onPaper: false,
  employeeSignedAt: null, employeeSignedByUserId: null, employeeSignedName: null, resumedOn: null, employeeNote: null,
  supervisorSignedAt: null, supervisorSignedByUserId: null, supervisorSignedName: null, confirmedOn: null, supervisorNote: null,
  notBackAt: null, notBackByUserId: null, notBackNote: null, settledAt: null, settledByUserId: null, settledNote: null,
  cancelledAt: null, cancelledByUserId: null, cancelReason: null,
} satisfies Prisma.DutySignOffUncheckedUpdateManyInput;

/** Signed or cancelled by mistake. What it said stays in the activity log. */
export async function reopenDuty(actor: DutyActor, input: { id: string; reason: string }, today = todayIsoDate()): Promise<DutyResult> {
  const form = await load(actor, input.id, today);
  if (!form) return no(GONE);
  if (!form.can.reopen || isOpenDuty(form.row.status)) return no(CHANGED);
  if (input.reason.length < 3) return no("Say why it is started again.");
  const { leaveRequestId, confirmedOn } = form.row;
  const before = JSON.parse(JSON.stringify(form.row)) as Prisma.InputJsonValue;
  const saved = await step(actor, form, BLANK, { action: "UPDATE", description: `Started ${form.row.reference} again for ${form.details.name}.`, before, values: { reason: input.reason } }, async (tx) => {
    // Only the confirmation this form made.
    if (leaveRequestId && confirmedOn) await tx.leaveRequest.updateMany({ where: { id: leaveRequestId, returnConfirmedAt: confirmedOn }, data: { returnConfirmedAt: null, returnConfirmedByUserId: null } });
  });
  if (!saved) return no(CHANGED);
  if (leaveRequestId && confirmedOn) await followUp(form, actor);
  await tellAboutDuty(form.row.id, "STARTED");
  return { ok: true, message: "Started again. It needs new signatures." };
}

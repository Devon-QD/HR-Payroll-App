import { getLeaveRules } from "@/src/modules/hr/data/get-leave-rules";
import { SICK_LEAVE_ENTRY_LABELS } from "@/src/modules/hr/lib/leave-rules";
import { EmploymentType, Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { formatDisplayDate } from "@/src/lib/format";
import { getLeaveEventHistory, getLeaveEventVersions } from "@/src/modules/hr/data/leave-event-access";
import { getOrganizationHolidayDatesInRange } from "@/src/modules/hr/data/get-organization-holidays";
import { checkLeaveOffered, getLeaveOfferExceptions, getProfileAssignments, profileAmountSelect, toProfileAmount } from "@/src/modules/hr/data/get-leave-terms";
import { calculateContractLeaveEntitlementDays, serviceMonthsFor } from "@/src/modules/hr/lib/contract-leave-entitlement";
import { leaveTermsOn, type ProfileAssignmentInUse } from "@/src/modules/hr/lib/employment-profile";
import { leaveClashMessage } from "@/src/modules/hr/lib/leave-day-clash";
import { isLeaveEventWithoutPay, leaveEventConditions, leaveEventsOn, type LeaveEventRecord } from "@/src/modules/hr/lib/leave-event";
import type { LeaveAbsenceRecord } from "@/src/modules/hr/lib/leave-document-rules";
import type { SimulationInput, SimulationResult } from "@/src/modules/hr/lib/leave-simulation";
import { describeProfileAmount } from "@/src/modules/hr/lib/profile-amount";
import { POLICY_SOURCE_STATUS_LABELS } from "@/src/modules/hr/lib/policy-source";
import { calculateLeaveDays } from "@/src/modules/hr/services/calculate-leave-days";
import { findLeaveClash } from "@/src/modules/hr/services/leave-day-clash";
import { loadLeaveGrantRules, type GrantAssumptions } from "@/src/modules/hr/services/leave-grant-rules";
import { loadServiceStart } from "@/src/modules/hr/services/leave-service";
import {
  loadOrganizationLeaveCounting,
  loadRollingCycleInput,
  planRollingLeaveCycleGrants,
  resolveRollingLeaveTypes,
  type RollingCycleContract,
} from "@/src/modules/hr/services/rolling-leave-cycles";
import {
  findLeaveBalanceForDates,
  ShortNoticeReasonRequiredError,
  validateContractLeaveRequest,
  type LeaveAssumptions,
  type ValidatedContractLeaveRequest,
} from "@/src/modules/hr/services/validate-contract-leave-request";
import { calendarDates, leavePayInPeriod, leavePayStepsText, parseLeavePaySteps } from "@/src/modules/payroll/lib/leave-pay-steps";

type Tx = Prisma.TransactionClient;
/** Something chosen on the form is not there, in plain words. */
export class SimulationRefused extends Error {}

const date = (value: string) => new Date(`${value}T00:00:00.000Z`);
const iso = (value: Date) => value.toISOString().slice(0, 10);
const round = (value: number) => Math.round(value * 100) / 100;
const days = (value: number) => `${round(value)} ${round(value) === 1 ? "day" : "days"}`;
const ALWAYS = "0001-01-01";

/**
 * What would happen if this leave were asked for. Runs the same checks as a
 * real request inside a READ ONLY transaction, so the database itself refuses
 * any write: no balance moves, no leave year is opened, nothing is sent.
 */
export async function simulateLeave(organizationId: string, input: SimulationInput): Promise<Omit<SimulationResult, "route"> & { category: string; daysForRoute: number | null }> {
  return prisma.$transaction(
    async (tx) => {
      await tx.$executeRaw`SET TRANSACTION READ ONLY`;
      return run(tx, organizationId, input);
    },
    { maxWait: 10_000, timeout: 20_000 },
  );
}

async function run(tx: Tx, organizationId: string, input: SimulationInput) {
  const start = date(input.startDate);
  const end = date(input.endDate);
  const type = await tx.leaveType.findFirst({
    where: { id: input.leaveTypeId, organizationId, isActive: true },
    select: { id: true, name: true, category: true, isPaid: true, paySteps: true, requiresBalance: true, minimumNoticeDays: true, waitBeforeUseMonths: true, waitCountsEachYear: true, maximumConsecutiveDays: true, chargesWeekendBetween: true, countsCalendarDays: true, offsetsNisBenefit: true, nisBenefitTopsUp: true, balanceLink: true, linkedLeaveType: { select: { name: true } } },
  });
  if (!type) throw new SimulationRefused("That leave type isn't available any more. Refresh the page.");
  const counting = await loadOrganizationLeaveCounting(tx, organizationId);
  const leaveRules = await getLeaveRules(organizationId, tx);
  const reasons: SimulationResult["reasons"] = [];
  const warnings: string[] = [];
  const problems: string[] = [];

  // Who is asking, and on which contract.
  const { subject } = input;
  let who: string;
  let contract: RollingCycleContract;
  let serviceStart: (on: Date) => Date | null;
  const assumeGrants: GrantAssumptions = {};
  let assumedPerson: LeaveAssumptions["person"];
  if (subject.kind === "PERSON") {
    const person = await tx.employee.findFirst({
      where: { id: subject.employeeId, organizationId, isArchived: false },
      select: { id: true, firstName: true, lastName: true, preferredName: true, hireDate: true, employmentType: true, contracts: { where: { status: { notIn: ["DRAFT", "PENDING_APPROVAL", "CANCELLED"] } }, orderBy: { startDate: "desc" }, select: { id: true, startDate: true, endDate: true } } },
    });
    if (!person) throw new SimulationRefused("We couldn't find this person. Refresh the page.");
    const held = person.contracts.find((row) => row.startDate <= start && (!row.endDate || row.endDate >= start)) ?? person.contracts[0];
    if (!held) throw new SimulationRefused("This person has no contract yet, so there is nothing to try the leave on.");
    who = `${person.preferredName || person.firstName} ${person.lastName}`.trim();
    contract = { ...held, employeeId: person.id, employee: { organizationId, employmentType: person.employmentType, hireDate: person.hireDate } };
    serviceStart = await loadServiceStart(tx, person, counting, held.id);
  } else {
    if (!(Object.values(EmploymentType) as string[]).includes(subject.employmentType)) throw new SimulationRefused("Choose the kind of employment.");
    const employmentType = subject.employmentType as EmploymentType;
    who = "A made-up person";
    contract = { id: "", employeeId: "", startDate: date(subject.contractStart), endDate: subject.contractEnd ? date(subject.contractEnd) : null, employee: { organizationId, employmentType, hireDate: date(subject.serviceFrom) } };
    serviceStart = () => date(subject.serviceFrom);
    assumeGrants.serviceStart = serviceStart;
    assumeGrants.facts = (on) => ({ serviceMonths: serviceMonthsFor(date(subject.serviceFrom), on, counting.serviceMonths), salary: subject.monthlySalary, jobClassificationId: subject.jobClassificationId });
    assumedPerson = { employeeId: "", name: who, hireDate: subject.serviceFrom, employmentType, contractType: "", departmentId: null, jobClassificationId: subject.jobClassificationId, locationId: null, collectiveAgreementId: null, payBasis: "SALARIED", serviceFrom: subject.serviceFrom };
  }

  // The terms: the ones in force, or the version being tried from the first day.
  let assignments: ProfileAssignmentInUse[] = subject.kind === "PERSON" ? await getProfileAssignments(contract.employeeId, tx) : [];
  if (input.profileVersionId) {
    const version = await tx.employmentProfileVersion.findFirst({
      where: { id: input.profileVersionId, status: { not: "DISCARDED" }, profile: { organizationId } },
      select: { id: true, version: true, status: true, profile: { select: { id: true, name: true } }, leave: { select: { leaveTypeId: true, isOffered: true, displayName: true, helpText: true, sortOrder: true } }, amounts: { orderBy: { sortOrder: "asc" }, select: profileAmountSelect } },
    });
    if (!version) throw new SimulationRefused("That version no longer exists. Refresh the page.");
    assignments = [{ exceptions: subject.kind === "PERSON" ? await getLeaveOfferExceptions(contract.employeeId, tx) : [], profileId: version.profile.id, profileName: version.profile.name, startsOn: ALWAYS, endsOn: null, versions: [{ id: version.id, version: version.version, effectiveFrom: ALWAYS, leave: version.leave, amounts: version.amounts.map(toProfileAmount) }] }];
    if (version.status === "DRAFT") warnings.push(`"${version.profile.name}" version ${version.version} is a draft. Nobody is under it yet.`);
  }
  assumeGrants.assignments = assignments;
  const terms = leaveTermsOn(assignments, input.startDate);
  const offered = await checkLeaveOffered({ employeeId: contract.employeeId, leaveTypeId: type.id, startDate: start, assignments }, tx);
  const leaveName = (offered.offered ? offered.label : null) ?? type.name;
  reasons.push({ label: "Employment terms", text: terms ? `${terms.profileName}, version ${terms.version}.` : "No employment profile, so every leave type is offered under its own name." });
  if (!offered.offered) problems.push(offered.message);
  if (terms?.offered.get(type.id)?.displayName) reasons.push({ label: "Name", text: `${type.name} is called ${leaveName} in these terms.` });

  // Earlier leave that is only assumed.
  const countDays = async (from: Date, to: Date) =>
    Number(calculateLeaveDays({ startDate: from, endDate: to, holidayDates: await getOrganizationHolidayDatesInRange({ organizationId, startDate: from, endDate: to, db: tx }), category: type.category, chargesWeekendBetween: type.chargesWeekendBetween, countsCalendarDays: type.countsCalendarDays }).requestedQuantity);
  const history: LeaveAbsenceRecord[] = [];
  const events: LeaveEventRecord[] = [];
  const eventVersion = leaveEventsOn((await getLeaveEventVersions([type.id], tx)).get(type.id) ?? [], input.startDate);
  const eventKind = eventVersion?.kinds.find((row) => row.id === input.event?.eventKindId);
  if (input.earlier) {
    const quantity = await countDays(date(input.earlier.startDate), date(input.earlier.endDate));
    history.push({ leaveTypeId: type.id, category: type.category, ...input.earlier, quantity });
    if (eventKind) events.push({ leaveTypeId: type.id, key: eventKind.key, relationship: input.event!.relationship, eventDate: null, ...input.earlier, quantity, contractId: contract.id });
    reasons.push({ label: "Earlier leave", text: `${days(quantity)} assumed from ${formatDisplayDate(input.earlier.startDate)} to ${formatDisplayDate(input.earlier.endDate)}.` });
  }

  const balances = balanceSource(tx, { organizationId, contract, counting, assumeGrants, history, fromSaved: subject.kind === "PERSON" && !input.profileVersionId });
  const own = type.requiresBalance ? await balances(type.id, start) : null;

  // The same check as a real request. Notice is set aside once it is reported, so what comes after it shows too.
  const check = (options: { skipNotice?: boolean; shortNoticeReason?: string } = {}) =>
    validateContractLeaveRequest({
      employeeId: contract.employeeId,
      contractId: contract.id,
      leaveTypeId: type.id,
      startDate: start,
      endDate: end,
      event: input.event ? { ...input.event, note: null, confirmed: true } : null,
      assume: { ...(subject.kind === "MADE_UP" ? { contract: { organizationId, startDate: contract.startDate, endDate: contract.endDate }, person: assumedPerson } : {}), balanceOn: balances, history, events, ...(subject.kind === "MADE_UP" ? { serviceFrom: subject.serviceFrom } : {}) },
      db: tx,
      ...options,
    });
  let validated: ValidatedContractLeaveRequest | null = null;
  try {
    validated = await check({ shortNoticeReason: "" });
  } catch (error) {
    const message = plainRefusal(error);
    const shortNotice = error instanceof ShortNoticeReasonRequiredError;
    if (shortNotice) warnings.push(message);
    else problems.push(message);
    try {
      validated = await check({ skipNotice: true });
    } catch (next) {
      const second = plainRefusal(next);
      if (!problems.includes(second)) problems.push(second);
    }
  }
  if (subject.kind === "PERSON") {
    const clash = await findLeaveClash(tx, { employeeId: contract.employeeId, startDate: start, endDate: end });
    if (clash) problems.push(leaveClashMessage(clash, { self: false }));
  }

  // Why, rule by rule.
  const service = serviceStart(start);
  if (service) {
    const months = serviceMonthsFor(service, start, counting.serviceMonths);
    reasons.push({ label: "Service", text: `${months} ${months === 1 ? "month" : "months"} on the first day, counted from ${formatDisplayDate(iso(service))}.` });
  }
  if (own) {
    const typedOrRule = own.source;
    reasons.push({ label: "Days given", text: `${days(own.entitlement.toNumber())} for ${formatDisplayDate(iso(own.cycleStart))} to ${formatDisplayDate(iso(own.cycleEnd))}. ${typedOrRule}` });
    if (own.amountId) {
      const amount = await tx.employmentProfileAmount.findUnique({ where: { id: own.amountId }, select: { sourceClause: true, source: { select: { title: true, status: true } } } });
      if (amount?.source) reasons.push({ label: "Source", text: `${amount.source.title}${amount.sourceClause ? ` (${amount.sourceClause})` : ""}: ${POLICY_SOURCE_STATUS_LABELS[amount.source.status].toLowerCase()}.`, tone: amount.source.status === "VERIFIED" ? "ok" : "warn" });
      else reasons.push({ label: "Source", text: "The profile doesn't say where this number comes from.", tone: "warn" });
    }
  } else if (!type.requiresBalance) {
    reasons.push({ label: "Days given", text: type.linkedLeaveType ? `This leave has no balance of its own; its days come from ${type.linkedLeaveType.name}.` : "This leave has no balance, so no days are taken from one." });
  }
  if (type.minimumNoticeDays > 0) reasons.push({ label: "Notice", text: `Needs ${days(type.minimumNoticeDays)} of notice, counted from today.` });
  if (type.category === "SICK" && leaveRules.sickLeaveEntry !== "ANY_TIME") reasons.push({ label: "When it can be entered", text: `${SICK_LEAVE_ENTRY_LABELS[leaveRules.sickLeaveEntry]}.` });
  if (type.waitBeforeUseMonths) reasons.push({ label: "Waiting period", text: `Can be taken after ${type.waitBeforeUseMonths} months of ${type.waitCountsEachYear ? "each contract year" : "the contract"}.` });
  if (type.maximumConsecutiveDays) reasons.push({ label: "Longest leave", text: `At most ${days(Number(type.maximumConsecutiveDays))} at a time.` });
  if (eventKind) reasons.push({ label: "Event", text: `${eventKind.name}${eventKind.daysAllowed == null ? "" : `: up to ${days(eventKind.daysAllowed)}`}.` });
  if (eventKind) for (const text of leaveEventConditions(eventKind)) reasons.push({ label: "Condition", text: `${text}.` });

  const asked = validated ? Number(validated.requestedQuantity) : await countDays(start, end);
  const fromLinked = validated?.linkedLeaveTypeId || validated?.vacationSliceQuantity != null ? Number(validated!.vacationSliceQuantity) : 0;
  if (fromLinked > 0) reasons.push({ label: "Other leave used", text: `${days(fromLinked)} also ${validated!.ownBalanceQuantity ? "come" : "taken"} from ${type.linkedLeaveType?.name ?? "vacation"}.` });
  const extended = validated?.sick?.extendedQuantity ? Number(validated.sick.extendedQuantity) : 0;
  const fromOwn = !own || !validated || validated.leaveBalanceId == null ? 0 : validated.ownBalanceQuantity ? Number(validated.ownBalanceQuantity) : asked - extended;

  // Documents.
  const documents = validated?.evaluation.documents;
  if (documents?.required && !input.hasDocument) {
    const list = documents.documentKinds.join(", ").toLowerCase();
    if (documents.mode === "BEFORE_SUBMIT") problems.push(`It needs a document with the request: ${list}.`);
    else warnings.push(`A document is still needed: ${list}${documents.dueOn ? `, by ${formatDisplayDate(documents.dueOn)}` : ""}.`);
  }

  // Pay.
  const pay: string[] = [];
  const steps = type.isPaid ? parseLeavePaySteps(type.paySteps) : null;
  // Paid once in so many months: this one may be without pay.
  const pastEvents = eventKind?.paidOnceInMonths ? [...(subject.kind === "PERSON" ? await getLeaveEventHistory(subject.employeeId, {}, tx) : []), ...events] : [];
  const withoutPay = eventKind != null && isLeaveEventWithoutPay({ kind: eventKind, leaveTypeId: type.id, relationship: input.event!.relationship, eventDate: input.event!.eventDate, startDate: input.startDate }, pastEvents);
  if (withoutPay) pay.push(`Without pay: another ${eventKind.name} was paid less than ${eventKind.paidOnceInMonths} months before.`);
  else if (!type.isPaid) pay.push("Unpaid leave.");
  else if (!steps) pay.push("Full pay.");
  else {
    pay.push(`${leavePayStepsText(steps)}.`);
    if (validated) {
      const ordinary = validated.days.filter((day) => day.portion !== "EXTENDED").map((day) => ({ date: iso(day.leaveDate), weight: Number(day.quantity) }));
      const before = steps.count === "LEAVE_YEAR" && input.earlier && (!own || input.earlier.startDate >= iso(own.cycleStart)) ? history.map((row) => ({ date: row.startDate, weight: row.quantity })) : [];
      const taken = steps.dayUnit === "CALENDAR" ? calendarDates(input.startDate, input.endDate).map((day) => ({ date: day, weight: 1 })) : ordinary;
      const parts = leavePayInPeriod({ steps, days: [...before, ...taken], from: input.startDate }).parts;
      if (parts.length > 0) pay.push(`This leave: ${parts.map((part) => `${days(part.days)} at ${part.percent}%`).join(", ")}.`);
      if (steps.count === "LEAVE_YEAR" && subject.kind === "PERSON") warnings.push("Pay steps count over the leave year. Leave this person really took this year is not counted in the pay shown here, only the earlier leave typed on this page.");
    }
  }
  const sick = validated?.evaluation.sick;
  if (sick) {
    pay.push(`${days(sick.extendedQuantity)} past the balance: pay waits for HR's decision.`);
    for (const part of sick.parts) pay.push(`Proposed: ${days(part.days)} from ${formatDisplayDate(part.from)} on ${part.payClassName}.`);
    reasons.push({ label: "Sick leave policy", text: `${sick.policyName}, version ${sick.policyVersion}, covers the days from ${formatDisplayDate(sick.extendedFrom)}.` });
  }
  if (type.isPaid && type.offsetsNisBenefit && !withoutPay) pay.push(type.nisBenefitTopsUp ? "If this and the NIS benefit come to less than full pay, the difference is paid after the leave." : "The NIS benefit for this leave is taken off pay.");

  return {
    who,
    leaveName,
    allowed: problems.length === 0,
    problems,
    warnings,
    entitlement: own ? { days: own.entitlement.toNumber(), from: iso(own.cycleStart), to: iso(own.cycleEnd), available: own.availableBalance.toNumber(), after: validated ? round(own.availableBalance.toNumber() - fromOwn) : null } : null,
    daysAsked: asked,
    reasons,
    documents: { needed: documents?.required ? documents.documentKinds : [], why: documents?.reasons.map((row) => row.text) ?? [], when: documents?.required ? documents.mode : null },
    pay,
    category: type.category,
    daysForRoute: asked,
  };
}

/** The words a real request would be refused with. Anything else is a fault and is not hidden. */
function plainRefusal(error: unknown): string {
  const fault = error instanceof Prisma.PrismaClientKnownRequestError || error instanceof Prisma.PrismaClientUnknownRequestError || error instanceof Prisma.PrismaClientValidationError || error instanceof TypeError || error instanceof RangeError;
  if (fault || !(error instanceof Error)) throw error;
  return error.message;
}

type TriedBalance = { id: string; entitlement: Prisma.Decimal; availableBalance: Prisma.Decimal; cycleStart: Date; cycleEnd: Date; source: string; amountId: string | null };

/**
 * The balance a leave type has on a day: the saved one, one for a leave year
 * not opened yet, or what the version being tried would give. Remembered, so
 * each is worked out once.
 */
function balanceSource(
  tx: Tx,
  input: { organizationId: string; contract: RollingCycleContract; counting: Awaited<ReturnType<typeof loadOrganizationLeaveCounting>>; assumeGrants: GrantAssumptions; history: LeaveAbsenceRecord[]; fromSaved: boolean },
) {
  const { contract, counting } = input;
  const known = new Map<string, Promise<TriedBalance | null>>();
  const work = async (leaveTypeId: string, on: Date): Promise<TriedBalance | null> => {
    const saved = contract.id ? await findLeaveBalanceForDates({ contractId: contract.id, leaveTypeId, contractStart: contract.startDate, contractEnd: contract.endDate, startDate: on }, tx) : null;
    let result: TriedBalance | null = null;
    if (saved && input.fromSaved) {
      const row = await tx.employeeLeaveBalance.findUnique({ where: { id: saved.id }, select: { profileAmountId: true } });
      result = { ...saved, source: "This is the balance they hold now.", amountId: row?.profileAmountId ?? null };
    } else {
      const given = await wouldGive(leaveTypeId, on);
      if (!given) return null;
      // Days already used, carried over or adjusted stay as they are; only the days given change.
      const change = saved ? given.days - Number(saved.entitlement) : 0;
      result = {
        id: saved?.id ?? `tried:${leaveTypeId}`,
        entitlement: new Prisma.Decimal(given.days),
        availableBalance: saved ? saved.availableBalance.plus(change) : new Prisma.Decimal(given.days),
        cycleStart: given.start,
        cycleEnd: given.end,
        source: `${given.source}${saved ? ` They hold ${days(Number(saved.entitlement))} now.` : ""}`,
        amountId: given.amountId,
      };
    }
    const used = input.history.filter((row) => row.leaveTypeId === leaveTypeId && row.startDate >= iso(result.cycleStart) && row.startDate <= iso(result.cycleEnd)).reduce((sum, row) => sum + row.quantity, 0);
    return { ...result, availableBalance: result.availableBalance.minus(used) };
  };

  const wouldGive = async (leaveTypeId: string, on: Date) => {
    const type = await tx.leaveType.findFirst({ where: { id: leaveTypeId, organizationId: input.organizationId, requiresBalance: true }, select: { id: true, code: true, category: true } });
    if (!type || on < contract.startDate || (contract.endDate && on > contract.endDate)) return null;
    const { modeByType, leaveTypes } = await resolveRollingLeaveTypes(tx, contract);
    const describe = async (amountId: string | null, typed: boolean) => {
      if (typed) return "Typed on the contract.";
      if (!amountId) return "From the leave type's own rule.";
      const row = await tx.employmentProfileAmount.findUnique({ where: { id: amountId }, select: { ...profileAmountSelect, jobClassification: { select: { name: true } } } });
      if (!row) return "From the employment profile.";
      const { jobClassification, ...amount } = row;
      // Salary limits would tell what a real person is paid.
      const shown = toProfileAmount(amount);
      const bySalary = shown.minimumSalary != null || shown.maximumSalary != null;
      return `From the profile: ${describeProfileAmount(contract.id ? { ...shown, minimumSalary: null, maximumSalary: null } : shown, jobClassification?.name)}${contract.id && bySalary ? ", for their salary" : ""}.`;
    };
    const rolling = leaveTypes.find((row) => row.id === leaveTypeId);
    if (rolling) {
      const saved = contract.id ? await loadRollingCycleInput(tx, contract.id) : null;
      const grants = await planRollingLeaveCycleGrants(tx, { contract, leaveTypes: [rolling], existingRows: [], overrides: saved?.overrides ?? new Map(), yearRows: saved?.yearRows, asOf: on, assume: input.assumeGrants });
      const grant = grants.find((row) => row.cycle.start <= on && row.cycle.end >= on);
      if (!grant) return null;
      const typed = grant.profileAmountId == null && ((saved?.overrides.size ?? 0) > 0 || (saved?.yearRows.length ?? 0) > 0) && (await rulesFor(leaveTypeId, grant.cycle.start))?.profileAmountId != null;
      return { days: grant.entitlementDays, start: grant.cycle.start, end: grant.cycle.end, amountId: grant.profileAmountId, source: await describe(grant.profileAmountId, typed) };
    }
    if (modeByType.get(leaveTypeId)?.mode !== "single" || !contract.endDate) return null;
    const fields = contract.id ? await tx.employmentContract.findUnique({ where: { id: contract.id }, select: { vacationLeaveDaysOverride: true, sickLeaveDaysOverride: true } }) : null;
    const code = type.code.toUpperCase();
    const typed = code === "VAC" ? fields?.vacationLeaveDaysOverride : code === "SICK" ? fields?.sickLeaveDaysOverride : null;
    const rule = await rulesFor(leaveTypeId, contract.startDate);
    if (typed == null && !rule) return null;
    const given = typed != null ? Number(typed) : calculateContractLeaveEntitlementDays({ annualEntitlement: rule!.annualEntitlement, contractStart: contract.startDate, contractEnd: contract.endDate, prorate: rule!.prorateFirstYear, prorateFinalYear: rule!.prorateFinalYear, partMonths: counting.partMonths });
    const amountId = typed != null ? null : rule!.profileAmountId;
    return { days: given, start: contract.startDate, end: contract.endDate, amountId, source: await describe(amountId, typed != null) };
  };

  const rulesFor = async (leaveTypeId: string, on: Date) =>
    (await loadLeaveGrantRules(tx, { contractId: contract.id || null, employeeId: contract.employeeId, organizationId: input.organizationId, employmentType: contract.employee.employmentType, hireDate: contract.employee.hireDate, leaveTypeIds: [leaveTypeId], counting, assume: input.assumeGrants })).ruleFor(leaveTypeId, on);

  return (leaveTypeId: string, on: Date) => {
    const key = `${leaveTypeId}:${iso(on)}`;
    const found = known.get(key) ?? work(leaveTypeId, on);
    known.set(key, found);
    return found;
  };
}

/**
 * What a change of position would do, read from the module that owns each
 * part. It only reads. Transfers, acting appointments and contracts that come
 * with another position all show this same check.
 */
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { formatDisplayDate } from "@/src/lib/format";
import { todayIsoDate } from "@/src/lib/today";
import { DEPARTMENT_ASSET_ROLE_LABELS } from "@/src/modules/assets/lib/department-tree";
import { countEmployeeOpenCustody } from "@/src/modules/assets/lib/employee-open-custody";
import { planPositionRoleSync } from "@/src/modules/auth/lib/position-role-sync";
import { loadAudienceCandidates } from "@/src/modules/communication/announcements/services/announcement-audience";
import { withLinesOn } from "@/src/modules/governance/data/lines-on";
import { loadOrgSnapshot } from "@/src/modules/governance/data/load-snapshot";
import type { OrgSnapshot } from "@/src/modules/governance/lib/model";
import { compareRoutes } from "@/src/modules/governance/services/impact";
import { loadPublished } from "@/src/modules/governance/services/templates";
import { LEAVE_OPEN, inTheirName } from "@/src/modules/hr/services/exit-handover";
import { IMPACT_LABEL, sortImpact, type ImpactArea, type ImpactRow, type ImpactState, type Placement } from "@/src/modules/hr/lib/job-change";
import { probationUndecidedWhere } from "@/src/modules/hr/lib/probation-decision-where";
import { loadPolicyStandings } from "@/src/modules/signoff/services/policy-standing";

export type ProposedSeat = {
  placement: Placement;
  departmentId: string;
  positionId: string | null;
  /** MOVE only. Null = the position's own line. */
  reportsToPositionId: string | null;
  /** ISO days. */
  from: string;
  to: string | null;
  /** An acting appointment: this job change. It signs only what it is given. */
  actingId?: string | null;
};

const at = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const some = (lines: string[], max = 12) => (lines.length > max ? [...lines.slice(0, max), `and ${lines.length - max} more`] : lines);

/** The organisation as it will be once the change is in effect. */
export function withChange(org: OrgSnapshot, employeeId: string, seat: ProposedSeat): OrgSnapshot {
  const person = org.employees.get(employeeId);
  if (!person) return org;
  const employees = new Map(org.employees), positions = new Map(org.positions);
  const hold = (id: string, change: (holders: string[]) => string[]) => {
    const p = positions.get(id);
    if (p) positions.set(id, { ...p, holderIds: change(p.holderIds.filter((h) => h !== employeeId)) });
  };
  if (seat.placement === "BESIDE") {
    if (!seat.positionId || person.positionId === seat.positionId || person.secondaryPositionIds.includes(seat.positionId)) return org;
    employees.set(employeeId, { ...person, secondaryPositionIds: [...person.secondaryPositionIds, seat.positionId], actingPositionIds: seat.actingId ? [...person.actingPositionIds, seat.positionId] : person.actingPositionIds });
    hold(seat.positionId, (others) => [...others, employeeId]);
    if (seat.actingId) {
      const acting = [...org.acting.filter((a) => a.id !== seat.actingId), { id: seat.actingId, employeeId, positionId: seat.positionId, from: at(seat.from), to: seat.to ? at(seat.to) : null }];
      return { ...org, employees, positions, acting };
    }
  } else {
    if (person.positionId && person.positionId !== seat.positionId && !person.secondaryPositionIds.includes(person.positionId)) hold(person.positionId, (others) => others);
    employees.set(employeeId, { ...person, positionId: seat.positionId, departmentId: seat.departmentId, reportsToPositionId: seat.reportsToPositionId, isActing: false });
    // The newest holder comes before the others, after anyone acting in it.
    if (seat.positionId) hold(seat.positionId, (others) => {
      const acting = others.filter((id) => org.employees.get(id)?.isActing && org.employees.get(id)?.positionId === seat.positionId);
      return [...acting, employeeId, ...others.filter((id) => !acting.includes(id))];
    });
  }
  return { ...org, employees, positions };
}

const lineOf = (org: OrgSnapshot, employeeId: string) => {
  const person = org.employees.get(employeeId);
  return person?.reportsToPositionId ?? org.positions.get(person?.positionId ?? "")?.reportsToPositionId ?? null;
};

/** "Finance Manager (Femi Noel)". */
function seatName(org: OrgSnapshot, positionId: string | null): string {
  const seat = org.positions.get(positionId ?? "");
  if (!seat) return "nobody";
  const names = seat.holderIds.flatMap((id) => org.employees.get(id)?.name ?? []);
  return `${seat.title} (${names.join(", ") || "vacant"})`;
}

const answersTo = (org: OrgSnapshot, positionId: string | null, except: string) =>
  positionId ? [...org.employees.values()].filter((e) => e.id !== except && !e.isBoard && ["ACTIVE", "ON_LEAVE"].includes(e.status) && lineOf(org, e.id) === positionId) : [];

type Said = { state: ImpactState; text: string; lines?: string[]; href?: string; link?: string };

/** Pure: who answers to whom, before and after. */
export function reportingImpact(before: OrgSnapshot, after: OrgSnapshot, employeeId: string, seat: ProposedSeat): Said {
  const was = before.employees.get(employeeId)?.positionId ?? null;
  const joining = answersTo(after, seat.positionId, employeeId).map((e) => e.name);
  const chart = { href: "/people/structure/chart", link: "Organisation chart" };
  if (seat.placement === "BESIDE") {
    return {
      state: joining.length ? "AUTO" : "SAME", ...chart,
      text: `They keep answering to ${seatName(before, lineOf(before, employeeId))}.${joining.length ? ` ${plural(joining.length, "person", "people")} also ${joining.length === 1 ? "answers" : "answer"} to them while they hold the position.` : " Nobody answers to the extra position."}`,
      lines: some(joining),
    };
  }
  const line = [lineOf(before, employeeId), lineOf(after, employeeId)] as const;
  const left = was === seat.positionId ? [] : answersTo(after, was, employeeId);
  const vacant = left.length > 0 && !after.positions.get(was!)?.holderIds.length;
  const parts = [line[0] === line[1] ? `They keep answering to ${seatName(after, line[1])}.` : `They answer to ${seatName(after, line[1])} instead of ${seatName(before, line[0])}.`];
  if (before.employees.get(employeeId)?.reportsToPositionId && !seat.reportsToPositionId) parts.push("The reporting line set just for them ends.");
  if (joining.length) parts.push(`${plural(joining.length, "person", "people")} will answer to them.`);
  if (left.length) parts.push(`${plural(left.length, "person", "people")} ${left.length === 1 ? "stays" : "stay"} with the position they leave${vacant ? ", which nobody will hold" : ""}.`);
  if (!line[1] && line[0]) parts.push("The new position has nobody above it.");
  return {
    state: vacant || (!line[1] && Boolean(line[0])) ? "RISK" : line[0] === line[1] && !joining.length && !left.length ? "SAME" : "AUTO", ...chart, text: parts.join(" "),
    lines: some([...joining.map((n) => `${n}: will answer to them`), ...left.map((e) => `${e.name}: ${vacant ? "nobody above them until the position is filled" : `answers to ${seatName(after, was)}`}`)]),
  };
}

/** Pure: which leave requests would go to someone else. */
export function approvalImpact(changes: ReturnType<typeof compareRoutes>, employeeId: string): Said {
  const people = new Set(changes.map((c) => c.employeeId));
  const stuck = changes.filter((c) => c.worse);
  const link = { href: "/governance/relationships", link: "Relationships" };
  if (!changes.length) return { state: "SAME", text: "Leave requests go to the same people as now.", ...link };
  const others = people.size - (people.has(employeeId) ? 1 : 0);
  return {
    state: stuck.length ? "RISK" : "AUTO", ...link,
    text: `${[people.has(employeeId) ? "Their own leave" : null, others ? `the leave of ${plural(others, "other person", "other people")}` : null].filter(Boolean).join(" and ").replace(/^t/, "T")} goes a different way.${stuck.length ? " Some requests would stop because nobody could sign them." : ""} Signatures already given stay as they are.`,
    lines: some([...stuck, ...changes.filter((c) => !c.worse)].map((c) => `${c.employee}, ${c.requestType}: ${c.before} → ${c.after}`)),
  };
}

/** Pure: standing signing authority that goes with a position. */
export function authorityImpact(org: OrgSnapshot, employeeId: string, seat: ProposedSeat, day: string): Said {
  const person = org.employees.get(employeeId);
  if (seat.actingId) {
    const given = org.authorities.filter((a) => a.holderType === "ACTING" && a.holderId === seat.actingId && !a.revokedAt);
    const to = { href: "/governance/authority?tab=authorities", link: "Signing authority" };
    return given.length
      ? { state: "AUTO", text: `They sign only what they were given for this appointment${seat.to ? `, until ${formatDisplayDate(seat.to)}` : ""}.`, lines: some(given.map((a) => `${a.name} (${a.reference})`)), ...to }
      : { state: "HAND", text: "Acting in a position does not let them sign for it. Say what they may sign, or requests go to the next officer.", ...to };
  }
  const live = org.authorities.filter((a) => !a.revokedAt && a.effectiveFrom <= at(day) && (!a.effectiveTo || a.effectiveTo >= at(day)));
  const groupsOf = (id: string | null) => [...org.groups.values()].filter((g) => id && g.isActive && g.members.some((m) => m.positionId === id && !m.endedAt)).map((g) => `${g.name} (group)`);
  const held = (id: string | null) => [...live.filter((a) => id && a.holderType === "POSITION" && a.holderId === id).map((a) => `${a.name} (${a.reference})`), ...groupsOf(id)];
  const keepOld = seat.placement === "BESIDE" || person?.positionId === seat.positionId || (person?.secondaryPositionIds.includes(person.positionId ?? "") ?? false);
  const gains = held(seat.positionId).filter((name) => !held(person?.positionId ?? null).includes(name));
  const loses = keepOld ? [] : held(person?.positionId ?? null).filter((name) => !held(seat.positionId).includes(name));
  const own = person?.userId ? live.filter((a) => a.holderType === "USER" && a.holderId === person.userId) : [];
  const covering = person?.userId ? org.coverages.filter((c) => c.kind === "DELEGATION" && !c.revokedAt && c.toUserId === person.userId && (!c.endsOn || c.endsOn >= at(day))) : [];
  const link = { href: "/governance/authority", link: "Signing authority" };
  const lines = [
    ...gains.map((g) => `Gains ${g}`), ...loses.map((g) => `Loses ${g}`),
    ...own.map((a) => `Keeps ${a.name} (${a.reference}), which is in their own name`),
    ...covering.map((c) => `Keeps the temporary authority ${c.reference ?? "they were given"}${c.endsOn ? `, until ${formatDisplayDate(c.endsOn)}` : ""}`),
  ];
  if (!lines.length) return { state: "SAME", text: "No signing authority goes with either position, and none is in their own name.", ...link };
  const byHand = own.length > 0 && seat.placement === "MOVE";
  return {
    state: byHand ? "HAND" : gains.length || loses.length ? "AUTO" : "SAME", lines: some(lines), ...link,
    text: byHand ? "Authority in their own name does not move with the position. End it if it should not go with them." : gains.length || loses.length ? `Authority that belongs to a position follows the position${seat.placement === "BESIDE" && seat.to ? `, and ends after ${formatDisplayDate(seat.to)}` : ""}.` : "Nothing changes.",
  };
}

type Found = { org: OrgSnapshot; after: OrgSnapshot; organizationId: string; employeeId: string; userId: string | null; seat: ProposedSeat; was: { positionId: string | null; departmentId: string | null } };

async function approvals({ org, after, organizationId, employeeId, seat }: Found): Promise<Said> {
  const published = await loadPublished(organizationId);
  if (!published.size) return { state: "SAME", text: "No leave workflow is published, so leave follows the reporting line above.", href: "/governance", link: "Organisation & Governance" };
  return approvalImpact(compareRoutes(org, after, published, at(seat.from)), employeeId);
}

async function appraisals({ employeeId, userId, seat, after }: Found): Promise<Said> {
  const open: Prisma.PerformanceAppraisalWhereInput = { completedAt: null, OR: [{ stage: null, status: { notIn: ["COMPLETED", "CANCELLED"] } }, { stage: { notIn: ["APPROVED", "CANCELLED"] } }] };
  const [own, supervises, probation, reviews] = await Promise.all([
    prisma.performanceAppraisal.findMany({ where: { employeeId, ...open }, select: { title: true, supervisor: { select: { firstName: true, lastName: true } } } }),
    prisma.performanceAppraisal.count({ where: { supervisorUserId: userId ?? "-", ...open } }),
    prisma.employmentContract.findFirst({ where: { employeeId, isCurrent: true, status: "ACTIVE", probationEndDate: { gte: at(todayIsoDate()) }, ...probationUndecidedWhere }, select: { probationEndDate: true, probationPlan: { select: { id: true } } } }),
    prisma.probationReview.count({ where: { completedAt: null, plan: { reviewerUserId: userId ?? "-", contract: { isCurrent: true, status: "ACTIVE", ...probationUndecidedWhere } } } }),
  ]);
  const lines = [
    ...own.map((a) => `${a.title}: stays with ${a.supervisor ? `${a.supervisor.firstName} ${a.supervisor.lastName}` : "nobody yet"}`),
    ...(supervises ? [`${plural(supervises, "open appraisal")} they supervise ${supervises === 1 ? "stays" : "stay"} with them`] : []),
    ...(reviews ? [`${plural(reviews, "probation review")} they do ${reviews === 1 ? "stays" : "stay"} with them`] : []),
    ...(probation ? [`Their probation carries on to ${formatDisplayDate(probation.probationEndDate!)}. It does not start again${probation.probationPlan ? ", and the same person does the reviews" : ""}`] : []),
  ];
  const next = seatName(after, lineOf(after, employeeId));
  if (seat.placement === "BESIDE" || !lines.length) return { state: "SAME", text: lines.length ? "Nothing changes." : `No open appraisal. The next one goes to ${next}.`, lines, href: "/appraisals", link: "Appraisals" };
  return { state: "HAND", text: `Open ones stay with whoever has them. New ones go to ${next}. Change the open ones if the new supervisor should finish them.`, lines, href: "/appraisals", link: "Appraisals" };
}

async function access({ organizationId, userId, seat, was }: Found): Promise<Said> {
  const link = { href: `/administration/access/users/${userId}`, link: "Access" };
  if (!userId) return { state: "SAME", text: "They have no login." };
  const now = new Date();
  const [seats, held] = await Promise.all([
    prisma.position.findMany({ where: { id: { in: [seat.positionId ?? "-", was.positionId ?? "-"] } }, select: { id: true, systemRoleCode: true, _count: { select: { directReports: { where: { isActive: true } } } } } }),
    prisma.userRole.findMany({ where: { userId, status: "ACTIVE", role: { isActive: true }, OR: [{ effectiveUntil: null }, { effectiveUntil: { gt: now } }] }, select: { source: true, role: { select: { code: true, name: true } } } }),
  ]);
  const wanted = (id: string | null) => {
    const p = seats.find((s) => s.id === id);
    return p ? planPositionRoleSync({ systemRoleCode: p.systemRoleCode, hasDirectReports: p._count.directReports > 0 }).desiredCodes : [];
  };
  const target = wanted(seat.positionId);
  const has = new Set(held.map((h) => h.role.code));
  const gains = (await prisma.role.findMany({ where: { organizationId, isActive: true, code: { in: target.filter((c) => !has.has(c)) } }, select: { name: true } })).map((r) => r.name);
  if (seat.placement === "BESIDE") {
    return gains.length
      ? { state: "HAND", text: "An extra position does not come with its roles. Give these in Access, with an end date, if they need them.", lines: gains, ...link }
      : { state: "SAME", text: "Their access stays as it is.", ...link };
  }
  const loses = held.filter((h) => h.source === "POSITION" && !target.includes(h.role.code)).map((h) => h.role.name);
  const byHand = held.filter((h) => h.source !== "POSITION" && h.role.code !== "EMPLOYEE").map((h) => h.role.name);
  const lines = [...gains.map((r) => `Gets ${r}`), ...loses.map((r) => `Loses ${r}`), ...byHand.map((r) => `Keeps ${r}, which was given by hand`)];
  return {
    state: byHand.length ? "HAND" : gains.length || loses.length ? "AUTO" : "SAME", lines, ...link,
    text: byHand.length ? "Roles given by hand stay until someone takes them away. Check that they still need them." : gains.length || loses.length ? "Roles that come with a position change with it." : "Their access stays as it is.",
  };
}

async function equipment({ organizationId, employeeId, seat, was }: Found): Promise<Said> {
  const [held, roles] = await Promise.all([
    // How many, not which: HR may not be allowed to see every asset. The link applies the register's own rules.
    countEmployeeOpenCustody(employeeId, organizationId),
    prisma.departmentAssetRole.findMany({ where: { employeeId, endedAt: null, OR: [{ effectiveUntil: null }, { effectiveUntil: { gt: new Date() } }] }, select: { role: true, department: { select: { name: true } } } }),
  ]);
  const link = { href: `/people/employees/${employeeId}/assets`, link: "Their equipment" };
  const moves = seat.placement === "MOVE" && seat.departmentId !== was.departmentId;
  const lines = [
    ...(held ? [`${held} ${held === 1 ? "item is" : "items are"} in their name`] : []),
    ...roles.map((r) => `${DEPARTMENT_ASSET_ROLE_LABELS[r.role as keyof typeof DEPARTMENT_ASSET_ROLE_LABELS] ?? r.role} for ${r.department.name}`),
  ];
  if (!lines.length) return { state: "SAME", text: "Nothing is issued to them.", ...link };
  if (!moves) return { state: "SAME", text: "Everything stays with them.", lines: some(lines), ...link };
  return { state: "HAND", text: "Everything stays in their name. Return or transfer what belongs to the department they leave.", lines: some(lines), ...link };
}

async function office({ org, employeeId, seat, was }: Found): Promise<Said> {
  const own = await prisma.employeeWorkLocation.findUnique({ where: { employeeId }, select: { locationId: true } });
  const place = (id: string | null | undefined) => org.locations.get(id ?? "")?.name ?? null;
  const [before, next] = [place(org.positions.get(was.positionId ?? "")?.locationId), place(org.positions.get(seat.positionId ?? "")?.locationId)];
  const mine = place(own?.locationId);
  if (!next) return { state: "SAME", text: `No place of work is set for the new position.${mine ? ` Theirs stays ${mine}.` : ""}` };
  if (seat.placement === "BESIDE") return { state: "SAME", text: next === (mine ?? before) ? `Both are at ${next}.` : `The extra position is at ${next}. Their own place of work stays ${mine ?? before ?? "as it is"}.` };
  if (mine && mine !== next) return { state: "HAND", text: `The new position is at ${next}. Their own place of work is set to ${mine}, and stays so until it is changed.` };
  return next === before ? { state: "SAME", text: `They stay at ${next}.` } : { state: "AUTO", text: before ? `They move from ${before} to ${next}.` : `The new position is at ${next}.` };
}

async function pay({ employeeId, seat, org }: Found): Promise<Said> {
  const contract = await prisma.employmentContract.findFirst({ where: { employeeId, isCurrent: true }, select: { id: true, jobTitle: true, endDate: true } });
  const href = contract ? `/people/employees/${employeeId}/contracts/${contract.id}` : `/people/employees/${employeeId}/contracts`;
  if (!contract) return { state: "HAND", text: "They have no current contract. The change can go ahead, but nothing says what they are paid.", href, link: "Contracts" };
  if (contract.endDate && contract.endDate < at(seat.from)) return { state: "RISK", text: `Their contract ends on ${formatDisplayDate(contract.endDate)}, before this starts. Renew it first.`, href, link: "Their contract" };
  if (seat.placement === "BESIDE") return { state: "HAND", text: "Pay stays as it is. If there is an acting allowance, payroll has to add it as a pay item for the same days.", href, link: "Their contract" };
  const title = org.positions.get(seat.positionId ?? "")?.title;
  return {
    state: "HAND", href, link: "Their contract",
    text: `${title && title !== contract.jobTitle ? `The job title on the contract becomes ${title}. ` : ""}Salary, allowances and tax stay as they are. If the pay changes too, payroll enters it with its own date.`,
  };
}

async function leave({ organizationId, employeeId }: Found): Promise<Said> {
  const waiting = await prisma.leaveRequest.count({ where: { organizationId, employeeId, status: { in: [...LEAVE_OPEN] } } });
  return { state: "SAME", text: `Days come from the contract, so entitlement and balances stay as they are. Leave already approved stands.${waiting ? ` ${plural(waiting, "request")} of theirs ${waiting === 1 ? "is" : "are"} still open.` : ""}` };
}

async function jobDescription({ seat, was }: Found): Promise<Said> {
  if (!seat.positionId) return { state: "HAND", text: "With no position there is no job description." };
  if (seat.positionId === was.positionId) return { state: "SAME", text: "The same job description applies." };
  const file = await prisma.positionJobDescriptionFile.findFirst({ where: { positionId: seat.positionId, isCurrent: true }, select: { versionNumber: true } });
  const link = { href: `/people/structure/positions/${seat.positionId}`, link: "The position" };
  return file
    ? { state: "AUTO", text: `${seat.placement === "BESIDE" ? "The extra position has its own job description" : "The new position's job description takes over"} (version ${file.versionNumber}).`, ...link }
    : { state: "HAND", text: "The new position has no job description yet. Upload one.", ...link };
}

async function policies({ organizationId, employeeId, seat }: Found): Promise<Said> {
  const link = { href: "/sign-off", link: "Policies" };
  if (seat.placement === "BESIDE") return { state: "SAME", text: "Policies follow their own position, so nothing changes.", ...link };
  const candidates = await loadAudienceCandidates(organizationId);
  if (!candidates.some((c) => c.employeeId === employeeId)) return { state: "SAME", text: "They have no login, so no policy can be sent to them.", ...link };
  const moved = candidates.map((c) => (c.employeeId === employeeId ? { ...c, departmentId: seat.departmentId, positionId: seat.positionId } : c));
  const [before, after] = await Promise.all([loadPolicyStandings(organizationId, { employeeId, candidates }), loadPolicyStandings(organizationId, { employeeId, candidates: moved })]);
  const asked = (list: typeof before) => new Set(list.filter((s) => s.people.get(employeeId)?.asked).map((s) => s.policy.title));
  const [a, b] = [asked(before), asked(after)];
  const lines = [...[...b].filter((t) => !a.has(t)).map((t) => `Will be asked: ${t}`), ...[...a].filter((t) => !b.has(t)).map((t) => `No longer asked: ${t}`)];
  return lines.length ? { state: "AUTO", text: "Policies for a department or position follow the change. What they signed before is kept.", lines: some(lines), ...link } : { state: "SAME", text: "The same policies apply.", ...link };
}

async function pending({ organizationId, employeeId, seat }: Found): Promise<Said> {
  const [groups, own] = await Promise.all([
    inTheirName(organizationId, employeeId),
    prisma.workflowInstance.count({ where: { organizationId, engineVersion: 2, mode: { not: "SHADOW" }, status: { in: ["ACTIVE", "HELD"] }, subjectEmployeeId: employeeId } }),
  ]);
  // These four have a row of their own.
  const rest = groups.filter((g) => !["appraisals", "probations", "authorities", "assetRoles"].includes(g.kind));
  const lines = [...(own ? [`${plural(own, "request")} of their own, still open`] : []), ...rest.map((g) => `${g.label}: ${g.count}`)];
  if (!lines.length) return { state: "SAME", text: "Nothing is waiting." };
  if (seat.placement === "BESIDE") return { state: "SAME", text: "It all stays with them.", lines };
  return { state: "HAND", text: "Open requests are checked again on the day and follow your rule for changes. Anything named to them personally stays with them.", lines, href: "/governance", link: "Organisation & Governance" };
}

/** Every area, always. One that can't be read says so and does not hide the rest. */
export async function assessSeatChange(organizationId: string, employeeId: string, proposed: ProposedSeat): Promise<ImpactRow[]> {
  const today = todayIsoDate();
  // A past day is judged on the organisation as it is now.
  const seat = { ...proposed, from: proposed.from < today ? today : proposed.from };
  const org = await withLinesOn(await loadOrgSnapshot(organizationId, { asOf: at(seat.from) }), seat.from, today);
  const person = org.employees.get(employeeId);
  if (!person) return [];
  const found: Found = { org, after: withChange(org, employeeId, seat), organizationId, employeeId, userId: person.userId, seat, was: { positionId: person.positionId, departmentId: person.departmentId } };
  const read: Record<ImpactArea, () => Said | Promise<Said>> = {
    REPORTING: () => reportingImpact(org, found.after, employeeId, seat),
    APPROVALS: () => approvals(found),
    AUTHORITY: () => authorityImpact(org, employeeId, seat, seat.from),
    APPRAISALS: () => appraisals(found),
    ACCESS: () => access(found),
    EQUIPMENT: () => equipment(found),
    OFFICE: () => office(found),
    PAY: () => pay(found),
    LEAVE: () => leave(found),
    JOB_DESCRIPTION: () => jobDescription(found),
    POLICIES: () => policies(found),
    PENDING: () => pending(found),
  };
  const rows = await Promise.all((Object.keys(read) as ImpactArea[]).map(async (area): Promise<ImpactRow> => {
    try {
      const said = await read[area]();
      return { area, state: said.state, text: said.text, lines: said.lines ?? [], href: said.href ?? null, link: said.link ?? null };
    } catch (error) {
      console.error(`[job change] ${IMPACT_LABEL[area]} could not be read:`, error);
      return { area, state: "UNKNOWN", text: "This could not be worked out. Open the page again before you decide.", lines: [], href: null, link: null };
    }
  }));
  return sortImpact(rows);
}

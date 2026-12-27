/** Fictional organisation for tests. Not used by the application. */
import { DEFAULT_POLICY, type Authority, type Coverage, type OrgSnapshot, type RequestContext, type Rule, type SnapshotUser, type Stage } from "./model";

export const d = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
export const TODAY = d("2026-12-14");

/**
 * gm (level 1) <- fin, adm (level 2) <- sup (Accounts Supervisor)
 * ao1 and ao2 share the title Accounts Officer. ao1 -> sup, ao2 -> fin.
 * clerk -> adm. Board chair sits above gm.
 */
export function makeOrg(change: (org: OrgSnapshot) => void = () => {}): OrgSnapshot {
  const seat = (id: string, title: string, dept: string, up: string | null, level: number | null, over: Partial<{ code: string; isGovernance: boolean; classificationId: string }> = {}) =>
    [id, { id, title, code: over.code ?? id.toUpperCase(), departmentId: dept, reportsToPositionId: up, headPositionId: null, classificationId: over.classificationId ?? null, managementLevel: level, locationId: "pos", isGovernance: over.isGovernance ?? false, isActive: true, holderIds: [`e-${id}`] }] as const;
  const positions = new Map([
    seat("board", "Board Chair", "exec", null, null, { isGovernance: true }),
    seat("gm", "General Manager", "exec", "board", 1),
    seat("fin", "Finance Manager", "finance", "gm", 2),
    seat("adm", "Administration Manager", "admin", "gm", 2),
    seat("sup", "Accounts Supervisor", "accounts", "fin", 3),
    seat("ao1", "Accounts Officer", "accounts", "sup", null, { code: "AO-001", classificationId: "officer" }),
    seat("ao2", "Accounts Officer", "accounts", "fin", null, { code: "AO-002", classificationId: "officer" }),
    seat("clerk", "Clerk", "admin", "adm", null),
  ]);
  const names: Record<string, string> = { board: "Opal Chair", gm: "Gita Moore", fin: "Femi Noel", adm: "Alicia Thompson", sup: "Sam Uddin", ao1: "Ana One", ao2: "Ben Two", clerk: "Cleo Reid" };
  const org: OrgSnapshot = {
    organizationId: "org",
    positions: new Map([...positions].map(([k, v]) => [k, { ...v, holderIds: [...v.holderIds] }])),
    employees: new Map(Object.entries(names).map(([k, name]) => [`e-${k}`, { id: `e-${k}`, name, number: k, status: "ACTIVE", isBoard: k === "board", userId: `u-${k}`, positionId: k, departmentId: positions.get(k)!.departmentId, reportsToPositionId: null, isActing: false, secondaryPositionIds: [], actingPositionIds: [], employmentType: "PERMANENT" }])),
    users: new Map<string, SnapshotUser>([...Object.entries(names).map(([k, name]) => [`u-${k}`, { id: `u-${k}`, name, email: `${k}@example.test`, isActive: true, employeeId: `e-${k}` }] as const), ["u-ext", { id: "u-ext", name: "Erin External", email: null, isActive: true, employeeId: null }] as const]),
    departments: new Map([
      ["exec", { id: "exec", name: "Executive", parentId: null, managerPositionId: "gm" }],
      ["finance", { id: "finance", name: "Finance", parentId: null, managerPositionId: "fin" }],
      ["accounts", { id: "accounts", name: "Accounts", parentId: "finance" }],
      ["admin", { id: "admin", name: "Administration", parentId: null, managerPositionId: "adm" }],
    ]),
    locations: new Map([["tt", { id: "tt", name: "Trinidad", parentId: null }], ["pos", { id: "pos", name: "Port of Spain", parentId: "tt" }]]),
    contexts: new Map([
      ["administrative", { code: "administrative", name: "Administrative reporting", parentCode: null }],
      ["technical", { code: "technical", name: "Technical reporting", parentCode: null }],
      ["leave", { code: "leave", name: "All leave", parentCode: "administrative" }],
      ["leave.sick", { code: "leave.sick", name: "Sick leave", parentCode: "leave" }],
      ["leave.vacation", { code: "leave.vacation", name: "Vacation leave", parentCode: "leave" }],
    ]),
    profiles: new Map([["contract", { id: "contract", name: "Contract employees", isArchived: false }]]),
    acting: [], rules: [], authorities: [], coverages: [], groups: new Map(), personOverrides: [], backups: new Map(), absences: [],
    capabilityHolders: new Map([["leave.manage", ["u-adm"]]]),
    policy: { ...DEFAULT_POLICY },
  };
  change(org);
  return org;
}

/** `who` acts in the position beside their own. */
export function actIn(org: OrgSnapshot, who: string, positionId: string, from = "2026-12-01", to: string | null = "2026-12-31") {
  const id = `act-${who}-${positionId}`;
  org.acting.push({ id, employeeId: `e-${who}`, positionId, from: d(from), to: to ? d(to) : null });
  const person = org.employees.get(`e-${who}`)!;
  person.secondaryPositionIds.push(positionId);
  person.actingPositionIds.push(positionId);
  org.positions.get(positionId)!.holderIds.push(person.id);
  return id;
}

let n = 0;
export const rule = (r: Partial<Rule> & Pick<Rule, "contextCode" | "scopeType">): Rule => ({ id: `r${(n += 1)}`, kind: "RELATIONSHIP", scopeId: null, targetPositionId: null, targetUserId: null, templateId: null, isMandatory: false, effectiveFrom: d("2026-01-01"), effectiveTo: null, endedAt: null, ...r });
export const stage = (s: Partial<Stage> & Pick<Stage, "key">): Stage => ({ name: s.key, action: "APPROVE", selector: { kind: "RELATIONSHIP", contextCode: null, level: 1 }, decision: { mode: "ANY" }, mandatory: true, independent: false, condition: null, fallback: null, reminderAfterHours: null, escalateAfterHours: null, notifyEmployee: false, ...s });
export const cover = (c: Partial<Coverage> & Pick<Coverage, "fromUserId" | "toUserId">): Coverage => ({ id: `c${(n += 1)}`, kind: "DELEGATION", reference: "TAC-2026-0042", workflowKey: null, actions: ["APPROVE"], requestTypes: ["leave"], scopeType: null, scopeId: null, maxDays: null, maxAmount: null, sourceAuthorityId: null, allowSubdelegation: false, parentDelegationId: null, startsOn: d("2026-12-01"), endsOn: d("2026-12-31"), revokedAt: null, reason: null, ...c });
export const authority = (a: Partial<Authority> & Pick<Authority, "holderType" | "holderId">): Authority => ({ id: `a${(n += 1)}`, reference: "SA-2026-0001", name: "Leave approval", actions: ["APPROVE"], requestTypes: ["leave"], scopeType: "ORGANIZATION", scopeId: null, maxDays: null, maxAmount: null, canDelegate: true, effectiveFrom: d("2026-01-01"), effectiveTo: null, revokedAt: null, ...a });
export const request = (r: Partial<RequestContext> = {}): RequestContext => ({ requestType: "leave.vacation", subjectEmployeeId: "e-ao1", initiatorUserId: "u-ao1", days: 5, amount: null, facts: {}, asOf: TODAY, ...r });
export const away = (who: string, from = "2026-12-10", to = "2026-12-20") => ({ employeeId: `e-${who}`, from: d(from), to: d(to), requestId: null });

import { prisma } from "@/lib/prisma";
import { requestCache } from "@/src/lib/request-memo";
import { todayIsoDate } from "@/src/lib/today";
import type { UserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import {
  AUDIENCE_KIND_LABEL,
  type AudienceKind,
} from "@/src/modules/communication/announcements/lib/announcement-rules";
import { getSupervisors } from "@/src/modules/hr/data/get-team-documents";
import { loadAudienceCandidates } from "@/src/modules/communication/announcements/services/announcement-audience";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";
import {
  CONTRACT_SIGNER_PERMISSIONS,
  expectedSignature,
  POLICY_ADMIN_PERMISSIONS,
  type SignOffState,
} from "@/src/modules/signoff/lib/sign-off";
import { forReader, parseMode, settles, statementFor, type PolicyMode, type QuizForReader, type QuizQuestion } from "@/src/modules/signoff/lib/policy-modes";
import { mayCheck } from "@/src/modules/signoff/services/policy-actions";
import { askable, isOpen, isoDay as isoDate, loadPolicyStandings, standingFor } from "@/src/modules/signoff/services/policy-standing";

const AWAITING_SIGNATURE = ["APPROVED", "AWAITING_SIGNATURE"] as const;

export function isPolicyAdmin(
  capabilities: Pick<UserCapabilities, "permissions">,
): boolean {
  return POLICY_ADMIN_PERMISSIONS.some((code) =>
    capabilities.permissions.includes(code),
  );
}

export function isContractSigner(
  capabilities: Pick<UserCapabilities, "permissions">,
): boolean {
  return CONTRACT_SIGNER_PERMISSIONS.some((code) =>
    capabilities.permissions.includes(code),
  );
}

export type WaitingItem = {
  kind: "policy" | "contract";
  id: string;
  title: string;
  detail: string;
  href: string;
  state: SignOffState;
  signBy: string | null;
  documentHref: string | null;
  mode: PolicyMode;
  optional: boolean;
  /** They asked something and wait for the answer. */
  asked: boolean;
};

export type SignedItem = {
  kind: "policy" | "contract";
  id: string;
  title: string;
  detail: string;
  href: string;
  signedAt: string;
  signedName: string;
  mode: PolicyMode;
  /** Done by them, not yet confirmed by whoever checks. */
  checking: boolean;
};

export type PolicySummary = {
  id: string;
  title: string;
  status: "ACTIVE" | "ARCHIVED" | "DELETED";
  version: number;
  audience: string;
  signBy: string | null;
  signed: number;
  total: number;
  overdue: number;
  publishedAt: string;
  mode: PolicyMode;
  required: boolean;
  checking: number;
  questions: number;
  reviewOn: string | null;
  category: string | null;
};

export type ContractToSign = {
  id: string;
  employeeId: string;
  employeeName: string;
  jobTitle: string;
  contractNumber: string | null;
  employeeSignedAt: string | null;
  orgSignedAt: string | null;
  hasDocument: boolean;
};

export type SignOffPage = {
  today: string;
  isAdmin: boolean;
  isSigner: boolean;
  isStaff: boolean;
  waiting: WaitingItem[];
  signed: SignedItem[];
  policies: PolicySummary[];
  /** Told about, nothing asked. */
  information: { id: string; title: string; summary: string | null }[];
  contracts: ContractToSign[];
  audienceOptions: AudienceOptions | null;
  /** The viewer's name as an employee signature, and as the organisation's signer. */
  myName: string | null;
  signerName: string;
};

export type AudienceOptions = {
  departments: { id: string; name: string }[];
  locations: { id: string; name: string }[];
  roles: { id: string; name: string }[];
  positions: { id: string; name: string }[];
  /** Who can answer questions about a policy. */
  contacts: { id: string; name: string }[];
};

function audienceLabel(
  kind: string,
  ids: string[],
  names: Map<string, string>,
): string {
  if (kind === "ALL") return AUDIENCE_KIND_LABEL.ALL;
  const picked = ids.map((id) => names.get(id)).filter(Boolean);
  return picked.length
    ? picked.join(", ")
    : AUDIENCE_KIND_LABEL[kind as AudienceKind];
}

async function audienceNames(
  organizationId: string,
): Promise<{ names: Map<string, string>; options: AudienceOptions }> {
  const [departments, locations, roles, positions, users] = await Promise.all([
    prisma.department.findMany({
      where: { organizationId, isActive: true, NOT: { code: "BOARD" } },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
    prisma.location.findMany({
      where: { organizationId, status: "ACTIVE" },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
    prisma.role.findMany({
      where: { organizationId, isActive: true },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
    prisma.position.findMany({
      where: { department: { organizationId, NOT: { code: "BOARD" } }, isActive: true },
      select: { id: true, title: true, department: { select: { name: true } } },
      orderBy: { title: "asc" },
    }),
    prisma.user.findMany({
      where: { organizationId, isActive: true, archivedAt: null, OR: [{ employeeId: null }, { employee: staffOnlyEmployeeWhere() }] },
      select: { id: true, firstName: true, lastName: true },
      orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
    }),
  ]);
  const names = new Map(
    [...departments, ...locations, ...roles, ...positions.map((p) => ({ id: p.id, name: p.title }))].map((row) => [row.id, row.name]),
  );
  return {
    names,
    options: {
      departments,
      locations,
      roles,
      positions: positions.map((p) => ({ id: p.id, name: `${p.title} · ${p.department.name}` })),
      contacts: users.map((u) => ({ id: u.id, name: `${u.firstName} ${u.lastName}` })),
    },
  };
}

/** Everything the Sign-off page shows to this viewer. */
export async function getSignOffPage(
  capabilities: UserCapabilities,
): Promise<SignOffPage | null> {
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) return null;
  const today = todayIsoDate();
  const isAdmin = isPolicyAdmin(capabilities);
  const isSigner = isContractSigner(capabilities);
  const employee = capabilities.employeeId
    ? await prisma.employee.findFirst({
        where: {
          id: capabilities.employeeId,
          organizationId,
          ...staffOnlyEmployeeWhere(),
        },
        select: {
          id: true,
          firstName: true,
          lastName: true,
          preferredName: true,
        },
      })
    : null;
  const viewer = await prisma.user.findUnique({
    where: { id: capabilities.userId },
    select: { firstName: true, lastName: true },
  });

  const [standings, { names, options }, extras] = await Promise.all([
    loadPolicyStandings(organizationId, { where: { status: isAdmin ? { not: "DELETED" } : "ACTIVE" }, ...(isAdmin ? {} : { employeeId: employee?.id ?? "none" }) }),
    audienceNames(organizationId),
    isAdmin
      ? prisma.policy.findMany({ where: { organizationId }, select: { id: true, reviewOn: true, versions: { orderBy: { version: "desc" }, take: 1, select: { publishedAt: true } }, _count: { select: { questions: { where: { status: "OPEN" } } } } } })
      : [],
  ]);
  const extra = new Map(extras.map((e) => [e.id, e]));

  const waiting: WaitingItem[] = [];
  const signed: SignedItem[] = [];
  const information: SignOffPage["information"] = [];

  if (employee) {
    for (const { policy, people } of standings) {
      if (policy.status !== "ACTIVE") continue;
      const mine = people.get(employee.id);
      if (!mine) continue;
      const href = `/announcements/policies/${policy.id}`;
      if (policy.mode === "INFO" && mine.asked) information.push({ id: policy.id, title: policy.title, summary: policy.summary });
      if (!mine.standing) continue;
      const last = mine.signatures.find((s) => !s.returnedAt);
      if (mine.standing.state === "signed" || mine.standing.state === "checking") {
        signed.push({
          kind: "policy", id: policy.id, title: policy.title, detail: `Version ${last!.version}`, href,
          signedAt: last!.signedAt.toISOString(), signedName: last!.signedName, mode: parseMode(last!.mode), checking: mine.standing.state === "checking",
        });
      } else {
        const sentBack = mine.signatures[0]?.returnedAt != null;
        waiting.push({
          kind: "policy", id: policy.id, title: policy.title, href, state: mine.standing.state, signBy: mine.standing.due, documentHref: null,
          detail: sentBack
            ? "Sent back to you"
            : last && last.version < policy.currentVersion
              ? `Version ${policy.currentVersion} changed what you ${policy.mode === "SIGN" ? "signed" : "read"}`
              : last ? "Asked again" : (policy.summary ?? "Policy"),
          mode: policy.mode, optional: mine.standing.optional, asked: mine.questionOpen,
        });
      }
    }

    const [myContracts, myContractSignatures] = await Promise.all([
      prisma.employmentContract.findMany({
        where: {
          employeeId: employee.id,
          status: { in: [...AWAITING_SIGNATURE] },
          employeeSignedAt: null,
        },
        orderBy: { startDate: "desc" },
        select: {
          id: true,
          jobTitle: true,
          contractNumber: true,
          startDate: true,
          documentStorageKey: true,
        },
      }),
      prisma.employmentContractSignature.findMany({
        where: { party: "EMPLOYEE", contract: { employeeId: employee.id } },
        orderBy: { signedAt: "desc" },
        take: 20,
        select: {
          contractId: true,
          signedAt: true,
          signedName: true,
          contract: { select: { jobTitle: true, contractNumber: true } },
        },
      }),
    ]);
    for (const contract of myContracts) {
      waiting.push({
        kind: "contract",
        id: contract.id,
        title: `Employment contract · ${contract.jobTitle}`,
        detail: `${contract.contractNumber ?? "Contract"} · starts ${isoDate(contract.startDate)}`,
        href: `/me/contracts`,
        state: "waiting",
        signBy: null,
        documentHref: contract.documentStorageKey
          ? `/people/employees/${employee.id}/contracts/${contract.id}/document`
          : null,
        mode: "SIGN",
        optional: false,
        asked: false,
      });
    }
    for (const row of myContractSignatures) {
      signed.push({
        kind: "contract",
        id: row.contractId,
        title: `Employment contract · ${row.contract.jobTitle}`,
        detail: row.contract.contractNumber ?? "Contract",
        href: `/me/contracts`,
        signedAt: row.signedAt.toISOString(),
        signedName: row.signedName,
        mode: "SIGN",
        checking: false,
      });
    }
  }

  waiting.sort(
    (a, b) =>
      (a.state === "overdue" ? 0 : 1) - (b.state === "overdue" ? 0 : 1) ||
      (a.signBy ?? "9").localeCompare(b.signBy ?? "9"),
  );
  signed.sort((a, b) => b.signedAt.localeCompare(a.signedAt));

  const summaries: PolicySummary[] = isAdmin
    ? standings.map(({ policy, people }) => {
        const asked = [...people.values()].filter((p) => p.asked && p.standing);
        const count = (state: SignOffState) => asked.filter((p) => p.standing!.state === state).length;
        const more = extra.get(policy.id);
        return {
          id: policy.id,
          title: policy.title,
          status: policy.status,
          version: policy.currentVersion,
          audience: audienceLabel(policy.audienceKind, policy.audienceIds, names),
          signBy: isoDate(policy.signBy),
          signed: count("signed"),
          total: asked.length,
          overdue: count("overdue"),
          publishedAt: (more?.versions[0]?.publishedAt ?? policy.updatedAt).toISOString(),
          mode: policy.mode,
          required: policy.required,
          checking: count("checking"),
          questions: more?._count.questions ?? 0,
          reviewOn: isoDate(more?.reviewOn),
          category: policy.category,
        };
      })
    : [];

  const contracts: ContractToSign[] = isSigner
    ? await loadContractsToSign(organizationId)
    : [];

  return {
    today,
    isAdmin,
    isSigner,
    isStaff: Boolean(employee),
    waiting,
    signed,
    policies: summaries,
    information,
    contracts,
    audienceOptions: isAdmin ? options : null,
    myName: employee ? expectedSignature(employee) : null,
    signerName: viewer ? `${viewer.firstName} ${viewer.lastName}` : "",
  };
}

/** Contracts waiting for the employee's or the organisation's signature (staff only). */
async function loadContractsToSign(
  organizationId: string,
): Promise<ContractToSign[]> {
  return (
    await prisma.employmentContract.findMany({
      where: {
        status: { in: [...AWAITING_SIGNATURE] },
        OR: [{ employeeSignedAt: null }, { orgSignedAt: null }],
        employee: { organizationId, ...staffOnlyEmployeeWhere() },
      },
      orderBy: { startDate: "asc" },
      select: {
        id: true,
        employeeId: true,
        jobTitle: true,
        contractNumber: true,
        employeeSignedAt: true,
        orgSignedAt: true,
        documentStorageKey: true,
        employee: {
          select: { firstName: true, lastName: true, preferredName: true },
        },
      },
    })
  ).map((c) => ({
    id: c.id,
    employeeId: c.employeeId,
    employeeName: expectedSignature(c.employee),
    jobTitle: c.jobTitle,
    contractNumber: c.contractNumber,
    employeeSignedAt: c.employeeSignedAt?.toISOString() ?? null,
    orgSignedAt: c.orgSignedAt?.toISOString() ?? null,
    hasDocument: Boolean(c.documentStorageKey),
  }));
}

/** Contracts page: what is waiting for a signature, and the viewer's name for signing. */
export async function getContractsToSign(
  capabilities: UserCapabilities,
): Promise<{ contracts: ContractToSign[]; signerName: string } | null> {
  const organizationId = await getSessionOrganizationId();
  if (!organizationId || !isContractSigner(capabilities)) return null;
  const [contracts, viewer] = await Promise.all([
    loadContractsToSign(organizationId),
    prisma.user.findUnique({
      where: { id: capabilities.userId },
      select: { firstName: true, lastName: true },
    }),
  ]);
  return {
    contracts,
    signerName: viewer ? `${viewer.firstName} ${viewer.lastName}` : "",
  };
}

export type RosterRow = {
  employeeId: string;
  name: string;
  department: string | null;
  state: SignOffState;
  signedVersion: number | null;
  signedAt: string | null;
  signatureId: string | null;
  due: string | null;
  questionOpen: boolean;
  /** Right answers, for a policy with questions. */
  score: string | null;
  /** Tries that did not pass. */
  failedTries: number;
};

export type PolicyQuestionView = { id: string; name: string; version: number; text: string; status: string; answer: string | null; answeredBy: string | null; at: string; mine: boolean; canAnswer: boolean };
export type PolicyCheckView = { signatureId: string; name: string; version: number; at: string };

export type PolicyDetail = {
  id: string;
  title: string;
  summary: string | null;
  status: "ACTIVE" | "ARCHIVED" | "DELETED";
  audienceKind: string;
  audienceIds: string[];
  audience: string;
  signBy: string | null;
  currentVersion: number;
  baselineVersion: number;
  versions: {
    version: number;
    changeNote: string | null;
    asksAgain: boolean;
    publishedAt: string;
    fileName: string;
    sha256: string;
    mode: PolicyMode;
    effectiveOn: string | null;
  }[];
  mode: PolicyMode;
  required: boolean;
  reference: string | null;
  category: string | null;
  departmentId: string | null;
  departmentName: string | null;
  contactUserId: string | null;
  contactName: string | null;
  reviewOn: string | null;
  verifyBy: string | null;
  passMark: number | null;
  /** The words the reader agrees to, and their questions (without the answers). */
  statement: string;
  quiz: QuizForReader;
  /** HR only: the questions with answers, to start the next version from. */
  quizDraft: QuizQuestion[];
  questions: PolicyQuestionView[];
  checks: PolicyCheckView[];
  isAdmin: boolean;
  /** The viewer's own position (null when they are not asked to sign). */
  mine: {
    state: SignOffState;
    signedVersion: number | null;
    signedAt: string | null;
    signedName: string | null;
    signatureId: string | null;
    signedMode: PolicyMode;
    expectedName: string;
    due: string | null;
    optional: boolean;
    questionOpen: boolean;
    returnNote: string | null;
  } | null;
  roster: RosterRow[];
  audienceOptions: AudienceOptions | null;
  today: string;
};

/** Waiting to be checked and still the newest word from that person. */
async function pendingChecks(organizationId: string, policyId?: string) {
  const rows = await prisma.policySignature.findMany({
    where: { verifyBy: { not: null }, verifiedAt: null, returnedAt: null, policy: { organizationId, status: "ACTIVE", ...(policyId ? { id: policyId } : {}) }, employee: staffOnlyEmployeeWhere() },
    orderBy: { signedAt: "asc" },
    select: {
      id: true, policyId: true, employeeId: true, version: true, signedAt: true, verifyBy: true,
      policy: { select: { title: true, signBaselineVersion: true } },
      employee: { select: { firstName: true, lastName: true, preferredName: true } },
    },
  });
  return rows.filter((r) => r.version >= r.policy.signBaselineVersion);
}

/** Who reports to whom, looked up only when something waits for a manager. */
async function supervisorsFor(rows: { verifyBy: string | null }[]): Promise<Map<string, string>> {
  return rows.some((r) => r.verifyBy === "MANAGER") ? getSupervisors() : new Map();
}

export type PolicyDuty = { kind: "question" | "check"; id: string; policyId: string; title: string; name: string; at: string };

/** Questions to answer and acknowledgements to check that are this person's job. */
export async function listPolicyDuties(organizationId: string, viewer: Pick<UserCapabilities, "userId" | "employeeId" | "permissions">): Promise<PolicyDuty[]> {
  const isHr = isPolicyAdmin(viewer);
  const [questions, checks] = await Promise.all([
    prisma.policyQuestion.findMany({
      where: { organizationId, status: "OPEN", askedByUserId: { not: viewer.userId }, policy: { status: "ACTIVE", ...(isHr ? {} : { contactUserId: viewer.userId }) }, employee: staffOnlyEmployeeWhere() },
      orderBy: { createdAt: "asc" },
      select: { id: true, policyId: true, createdAt: true, askedByUserId: true, policy: { select: { title: true, contactUserId: true } }, employee: { select: { firstName: true, lastName: true, preferredName: true } } },
    }),
    pendingChecks(organizationId),
  ]);
  // HR gets what no contact can answer: none named, no longer active, or asking themself.
  const contacts = questions.flatMap((q) => q.policy.contactUserId ?? []);
  const active = new Set(contacts.length ? (await prisma.user.findMany({ where: { id: { in: contacts }, isActive: true, archivedAt: null }, select: { id: true } })).map((u) => u.id) : []);
  const supervisors = await supervisorsFor(checks);
  const employeesWithLogin = new Set(
    supervisors.size ? (await prisma.user.findMany({ where: { employeeId: { in: [...new Set(supervisors.values())] }, isActive: true }, select: { employeeId: true } })).map((u) => u.employeeId) : [],
  );
  return [
    ...questions
      .filter((q) => {
        const c = q.policy.contactUserId;
        return c === viewer.userId || (isHr && (!c || !active.has(c) || c === q.askedByUserId));
      })
      .map((q) => ({ kind: "question" as const, id: q.id, policyId: q.policyId, title: q.policy.title, name: expectedSignature(q.employee), at: q.createdAt.toISOString() })),
    ...checks
      .filter((c) => {
        if (!mayCheck({ isHr, employeeId: viewer.employeeId }, c, supervisors)) return false;
        const manager = supervisors.get(c.employeeId);
        return c.verifyBy === "HR" || manager === viewer.employeeId || !manager || !employeesWithLogin.has(manager);
      })
      .map((c) => ({ kind: "check" as const, id: c.id, policyId: c.policyId, title: c.policy.title, name: expectedSignature(c.employee), at: c.signedAt.toISOString() })),
  ];
}

/**
 * May this person open a policy: HR, its contact, anyone asked or who has
 * done it before, and whoever has one of its acknowledgements to check.
 */
export async function canOpenPolicy(organizationId: string, policyId: string, viewer: Pick<UserCapabilities, "userId" | "employeeId" | "permissions">): Promise<boolean> {
  if (isPolicyAdmin(viewer)) return true;
  const policy = await prisma.policy.findFirst({ where: { id: policyId, organizationId, status: { not: "DELETED" } }, select: { status: true, contactUserId: true } });
  if (!policy) return false;
  if (viewer.employeeId && (await prisma.policySignature.count({ where: { policyId, employeeId: viewer.employeeId } }))) return true;
  if (policy.status !== "ACTIVE") return false;
  if (policy.contactUserId === viewer.userId) return true;
  if (!viewer.employeeId) return false;
  if ((await standingFor(organizationId, policyId, viewer.employeeId))?.person?.asked) return true;
  const checks = await pendingChecks(organizationId, policyId);
  const supervisors = await supervisorsFor(checks);
  return checks.some((c) => mayCheck({ isHr: false, employeeId: viewer.employeeId }, c, supervisors));
}

export async function getPolicyDetail(id: string, capabilities: UserCapabilities): Promise<PolicyDetail | null> {
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) return null;
  const isAdmin = isPolicyAdmin(capabilities);
  const viewerId = capabilities.employeeId;
  const [policy, allowed] = await Promise.all([
    prisma.policy.findFirst({ where: { id, organizationId, status: isAdmin ? { not: "DELETED" } : "ACTIVE" }, include: { versions: { orderBy: { version: "desc" } } } }),
    canOpenPolicy(organizationId, id, capabilities),
  ]);
  if (!policy || !allowed) return null;
  const isContact = policy.contactUserId === capabilities.userId;
  const [[standings], { names, options }, questionRows, pending, me, department, contact] = await Promise.all([
    loadPolicyStandings(organizationId, { where: { id, status: policy.status }, ...(isAdmin ? {} : { employeeId: viewerId ?? "none" }) }),
    audienceNames(organizationId),
    prisma.policyQuestion.findMany({
      where: { policyId: id, organizationId, status: { not: "WITHDRAWN" }, ...(isAdmin || isContact ? {} : { askedByUserId: capabilities.userId }) },
      orderBy: { createdAt: "desc" },
      take: 100,
      include: { employee: { select: { firstName: true, lastName: true, preferredName: true } } },
    }),
    pendingChecks(organizationId, id),
    viewerId ? prisma.employee.findFirst({ where: { id: viewerId, organizationId, ...staffOnlyEmployeeWhere() }, select: { firstName: true, lastName: true, preferredName: true } }) : null,
    policy.departmentId ? prisma.department.findFirst({ where: { id: policy.departmentId, organizationId }, select: { name: true } }) : null,
    policy.contactUserId ? prisma.user.findFirst({ where: { id: policy.contactUserId, organizationId }, select: { firstName: true, lastName: true } }) : null,
  ]);
  const supervisors = await supervisorsFor(pending);
  const current = policy.versions[0];
  if (!current) return null;
  const mode = parseMode(policy.mode);
  const quiz = mode === "QUIZ" ? ((current.quiz ?? []) as QuizQuestion[]) : [];

  const own = viewerId ? standings?.people.get(viewerId) : undefined;
  const last = own?.signatures.find((s) => !s.returnedAt);
  const mine: PolicyDetail["mine"] =
    own?.standing && me
      ? {
          state: own.standing.state,
          signedVersion: last?.version ?? null,
          signedAt: last?.signedAt.toISOString() ?? null,
          signedName: last?.signedName ?? null,
          signatureId: last?.id ?? null,
          signedMode: parseMode(last?.mode ?? mode),
          expectedName: expectedSignature(me),
          due: own.standing.due,
          optional: own.standing.optional,
          questionOpen: own.questionOpen,
          returnNote: own.signatures[0]?.returnedAt ? own.signatures[0].returnNote : null,
        }
      : null;

  let roster: RosterRow[] = [];
  if (isAdmin && standings) {
    const asked = [...standings.people.values()].filter((p) => p.asked && p.standing);
    const [rows, attempts] = await Promise.all([
      prisma.employee.findMany({
        where: { id: { in: asked.map((p) => p.employeeId) }, organizationId, ...staffOnlyEmployeeWhere() },
        select: { id: true, firstName: true, lastName: true, preferredName: true, department: { select: { name: true } } },
      }),
      mode === "QUIZ" ? prisma.policyQuizAttempt.groupBy({ by: ["employeeId"], where: { policyVersionId: current.id }, _count: { _all: true } }) : [],
    ]);
    const tries = new Map(attempts.map((a) => [a.employeeId, a._count._all]));
    const order = { overdue: 0, waiting: 1, checking: 2, signed: 3 } as const;
    roster = rows
      .map((person): RosterRow => {
        const on = standings.people.get(person.id)!;
        const signature = on.signatures.find((s) => !s.returnedAt);
        return {
          employeeId: person.id,
          name: expectedSignature(person),
          department: person.department?.name ?? null,
          state: on.standing!.state,
          signedVersion: signature?.version ?? null,
          signedAt: signature?.signedAt.toISOString() ?? null,
          signatureId: signature?.id ?? null,
          due: on.standing!.due,
          questionOpen: on.questionOpen,
          score: signature?.score != null ? `${signature.score} of ${signature.scoreOutOf}` : null,
          failedTries: tries.get(person.id) ?? 0,
        };
      })
      .sort((a, b) => order[a.state] - order[b.state] || a.name.localeCompare(b.name));
  }

  const answerers = questionRows.flatMap((q) => q.answeredByUserId ?? []);
  const answererNames = new Map(
    answerers.length ? (await prisma.user.findMany({ where: { id: { in: answerers } }, select: { id: true, firstName: true, lastName: true } })).map((u) => [u.id, `${u.firstName} ${u.lastName}`]) : [],
  );

  return {
    id: policy.id,
    title: policy.title,
    summary: policy.summary,
    status: policy.status,
    audienceKind: policy.audienceKind,
    audienceIds: policy.audienceIds,
    audience: audienceLabel(policy.audienceKind, policy.audienceIds, names),
    signBy: isoDate(policy.signBy),
    currentVersion: policy.currentVersion,
    baselineVersion: policy.signBaselineVersion,
    versions: policy.versions.map((v) => ({
      version: v.version,
      changeNote: v.changeNote,
      asksAgain: v.asksAgain,
      publishedAt: v.publishedAt.toISOString(),
      fileName: v.fileName,
      sha256: v.sha256,
      mode: parseMode(v.mode),
      effectiveOn: isoDate(v.effectiveOn),
    })),
    mode,
    required: policy.required,
    reference: policy.reference,
    category: policy.category,
    departmentId: policy.departmentId,
    departmentName: department?.name ?? null,
    contactUserId: policy.contactUserId,
    contactName: contact ? `${contact.firstName} ${contact.lastName}` : null,
    reviewOn: isoDate(policy.reviewOn),
    verifyBy: current.verifyBy,
    passMark: current.passMark,
    statement: statementFor(mode, policy.title, current.version),
    quiz: forReader(quiz),
    quizDraft: isAdmin ? quiz : [],
    questions: questionRows.map((q) => ({
      id: q.id,
      name: expectedSignature(q.employee),
      version: q.version,
      text: q.text,
      status: q.status,
      answer: q.answer,
      answeredBy: q.answeredByUserId ? (answererNames.get(q.answeredByUserId) ?? null) : null,
      at: q.createdAt.toISOString(),
      mine: q.askedByUserId === capabilities.userId,
      canAnswer: q.status === "OPEN" && q.askedByUserId !== capabilities.userId && (isAdmin || isContact),
    })),
    checks: pending
      .filter((c) => mayCheck({ isHr: isAdmin, employeeId: viewerId }, c, supervisors))
      .map((c) => ({ signatureId: c.id, name: expectedSignature(c.employee), version: c.version, at: c.signedAt.toISOString() })),
    isAdmin,
    mine,
    roster,
    audienceOptions: isAdmin ? options : null,
    today: todayIsoDate(),
  };
}

export type WaitingPolicy = { id: string; title: string; signBy: string | null };

/** What one person still has to do, and what waits for someone to check. Optional policies are left out. */
export async function getPersonPolicies(user: { organizationId: string; employeeId: string | null }): Promise<{ waiting: WaitingPolicy[]; checking: WaitingPolicy[] }> {
  if (!user.employeeId) return { waiting: [], checking: [] };
  const { employeeId } = user;
  const all = (await loadPolicyStandings(user.organizationId, { employeeId })).flatMap(({ policy, people }) => {
    const standing = people.get(employeeId)?.standing;
    return standing && !standing.optional ? [{ standing, item: { id: policy.id, title: policy.title, signBy: standing.due } }] : [];
  });
  return { waiting: all.filter((a) => isOpen(a.standing)).map((a) => a.item), checking: all.filter((a) => a.standing.state === "checking").map((a) => a.item) };
}

/** Policies (not contracts) this person still has to do. */
export async function listWaitingPolicies(user: { organizationId: string; employeeId: string | null }): Promise<WaitingPolicy[]> {
  return waitingPolicies(user.organizationId, user.employeeId);
}

/** The menu, Home and To do each ask: read once per request. */
const waitingPolicies = requestCache(async (organizationId: string, employeeId: string | null) =>
  (await getPersonPolicies({ organizationId, employeeId })).waiting);

/** How many of those there are. */
export async function countWaitingPolicies(user: { organizationId: string; employeeId: string | null }): Promise<number> {
  return (await listWaitingPolicies(user)).length;
}

/** Sidebar badge: policies and contracts waiting for this person. */
export async function countWaitingSignatures(user: { id: string; organizationId: string; employeeId: string | null }): Promise<number | null> {
  if (!user.employeeId) return null;
  const [policies, contracts] = await Promise.all([
    countWaitingPolicies(user),
    prisma.employmentContract.count({ where: { employeeId: user.employeeId, status: { in: [...AWAITING_SIGNATURE] }, employeeSignedAt: null } }),
  ]);
  return policies + contracts;
}

export type CampaignView = {
  id: string; name: string; audience: string; dueOn: string | null; renew: boolean; startedAt: string; startedBy: string; closed: boolean;
  policies: string[]; done: number; total: number; outstanding: { name: string; policies: string[] }[];
};

/** Campaigns with their own progress, newest first. */
export async function listCampaigns(organizationId: string): Promise<CampaignView[]> {
  const campaigns = await prisma.policyCampaign.findMany({
    where: { organizationId },
    orderBy: { createdAt: "desc" },
    take: 50,
    include: {
      requests: {
        where: { employee: staffOnlyEmployeeWhere(), policy: { status: { not: "DELETED" } } },
        select: {
          employeeId: true, policyId: true, sinceVersion: true, countsFrom: true,
          policy: { select: { title: true, signBaselineVersion: true } },
          employee: { select: { firstName: true, lastName: true, preferredName: true, employmentStatus: true } },
        },
      },
    },
  });
  if (campaigns.length === 0) return [];
  const [signatures, starters] = await Promise.all([
    prisma.policySignature.findMany({
      where: { policyId: { in: [...new Set(campaigns.flatMap((c) => c.requests.map((r) => r.policyId)))] }, returnedAt: null },
      select: { policyId: true, employeeId: true, version: true, signedAt: true, returnedAt: true, verifyBy: true, verifiedAt: true },
    }),
    prisma.user.findMany({ where: { id: { in: campaigns.map((c) => c.createdByUserId) } }, select: { id: true, firstName: true, lastName: true } }),
  ]);
  const by = new Map<string, typeof signatures>();
  for (const s of signatures) by.set(`${s.policyId}:${s.employeeId}`, [...(by.get(`${s.policyId}:${s.employeeId}`) ?? []), s]);
  const nameOf = new Map(starters.map((u) => [u.id, `${u.firstName} ${u.lastName}`]));
  const LEFT = new Set(["TERMINATED", "RETIRED", "INACTIVE"]);
  return campaigns.map((c) => {
    const outstanding = new Map<string, { name: string; policies: string[] }>();
    let done = 0;
    let total = 0;
    for (const r of c.requests) {
      const settled = (by.get(`${r.policyId}:${r.employeeId}`) ?? []).some((s) =>
        settles(s, { sinceVersion: c.closedAt ? r.sinceVersion : Math.max(r.sinceVersion, r.policy.signBaselineVersion), countsFrom: r.countsFrom, due: null, required: true }),
      );
      // People who left without doing it are no longer asked.
      if (!settled && LEFT.has(r.employee.employmentStatus)) continue;
      total += 1;
      if (settled) done += 1;
      else {
        const entry = outstanding.get(r.employeeId) ?? { name: expectedSignature(r.employee), policies: [] };
        entry.policies.push(r.policy.title);
        outstanding.set(r.employeeId, entry);
      }
    }
    return {
      id: c.id, name: c.name, audience: c.audience, dueOn: isoDate(c.dueOn), renew: c.renew, startedAt: c.createdAt.toISOString(), startedBy: nameOf.get(c.createdByUserId) ?? "Someone no longer on file", closed: c.closedAt != null,
      policies: [...new Set(c.requests.map((r) => r.policy.title))], done, total, outstanding: [...outstanding.values()].sort((a, b) => a.name.localeCompare(b.name)),
    };
  });
}

/** Staff who can be asked for a policy, to pick from by name. */
export async function listAskablePeople(organizationId: string): Promise<{ id: string; name: string }[]> {
  const ids = askable(await loadAudienceCandidates(organizationId)).map((c) => c.employeeId);
  const rows = await prisma.employee.findMany({
    where: { id: { in: ids }, organizationId, ...staffOnlyEmployeeWhere() },
    orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
    select: { id: true, firstName: true, lastName: true, preferredName: true, employeeNumber: true },
  });
  return rows.map((p) => ({ id: p.id, name: `${expectedSignature(p)} · ${p.employeeNumber}` }));
}

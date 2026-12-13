import { prisma } from "@/lib/prisma";
import { todayIsoDate } from "@/src/lib/today";
import type { UserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import {
  AUDIENCE_KIND_LABEL,
  resolveAudience,
  type AudienceCandidate,
  type AudienceKind,
} from "@/src/modules/communication/announcements/lib/announcement-rules";
import { loadAudienceCandidates } from "@/src/modules/communication/announcements/services/announcement-audience";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";
import {
  CONTRACT_SIGNER_PERMISSIONS,
  expectedSignature,
  POLICY_ADMIN_PERMISSIONS,
  signatureCounts,
  signOffState,
  type SignOffState,
} from "@/src/modules/signoff/lib/sign-off";

const AWAITING_SIGNATURE = ["APPROVED", "AWAITING_SIGNATURE"] as const;

function isoDate(value: Date | null): string | null {
  return value ? value.toISOString().slice(0, 10) : null;
}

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

/** Employees who must sign a policy now (Board and former staff never). */
export function policySigners(
  candidates: AudienceCandidate[],
  policy: { audienceKind: string; audienceIds: string[] },
): AudienceCandidate[] {
  return resolveAudience(
    candidates,
    policy.audienceKind as AudienceKind,
    policy.audienceIds,
  ).filter((c): c is AudienceCandidate & { employeeId: string } =>
    Boolean(c.employeeId),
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
};

export type SignedItem = {
  kind: "policy" | "contract";
  id: string;
  title: string;
  detail: string;
  href: string;
  signedAt: string;
  signedName: string;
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
  const [departments, locations, roles] = await Promise.all([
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
  ]);
  const names = new Map(
    [...departments, ...locations, ...roles].map((row) => [row.id, row.name]),
  );
  return { names, options: { departments, locations, roles } };
}

/** Latest signed version per (policy, employee). */
async function latestSignatures(policyIds: string[], employeeIds?: string[]) {
  if (!policyIds.length)
    return new Map<
      string,
      { version: number; signedAt: Date; signedName: string }
    >();
  const rows = await prisma.policySignature.findMany({
    where: {
      policyId: { in: policyIds },
      ...(employeeIds ? { employeeId: { in: employeeIds } } : {}),
    },
    select: {
      policyId: true,
      employeeId: true,
      version: true,
      signedAt: true,
      signedName: true,
    },
    orderBy: { version: "asc" },
  });
  const map = new Map<
    string,
    { version: number; signedAt: Date; signedName: string }
  >();
  for (const row of rows) map.set(`${row.policyId}:${row.employeeId}`, row);
  return map;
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

  const [candidates, policies, { names, options }] = await Promise.all([
    loadAudienceCandidates(organizationId),
    prisma.policy.findMany({
      where: {
        organizationId,
        status: isAdmin ? { not: "DELETED" } : "ACTIVE",
      },
      orderBy: [{ status: "asc" }, { updatedAt: "desc" }],
      select: {
        id: true,
        title: true,
        summary: true,
        status: true,
        audienceKind: true,
        audienceIds: true,
        signBy: true,
        currentVersion: true,
        signBaselineVersion: true,
        versions: {
          orderBy: { version: "desc" },
          take: 1,
          select: { publishedAt: true },
        },
      },
    }),
    audienceNames(organizationId),
  ]);

  const signersByPolicy = new Map(
    policies.map((p) => [p.id, policySigners(candidates, p)]),
  );
  const signatures = await latestSignatures(policies.map((p) => p.id));

  const waiting: WaitingItem[] = [];
  const signed: SignedItem[] = [];

  if (employee) {
    for (const policy of policies) {
      if (policy.status !== "ACTIVE") continue;
      const mustSign = signersByPolicy
        .get(policy.id)!
        .some((c) => c.employeeId === employee.id);
      const mine = signatures.get(`${policy.id}:${employee.id}`);
      const signBy = isoDate(policy.signBy);
      if (mine && signatureCounts(mine.version, policy.signBaselineVersion)) {
        signed.push({
          kind: "policy",
          id: policy.id,
          title: policy.title,
          detail: `Version ${mine.version}`,
          href: `/announcements/policies/${policy.id}`,
          signedAt: mine.signedAt.toISOString(),
          signedName: mine.signedName,
        });
      } else if (mustSign) {
        waiting.push({
          kind: "policy",
          id: policy.id,
          title: policy.title,
          detail: mine
            ? `Version ${policy.currentVersion} changed what you signed`
            : (policy.summary ?? "Policy"),
          href: `/announcements/policies/${policy.id}`,
          state: signOffState({
            signedVersion: mine?.version ?? null,
            baselineVersion: policy.signBaselineVersion,
            signBy,
            today,
          }),
          signBy,
          documentHref: null,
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
    ? policies.map((policy) => {
        const signers = signersByPolicy.get(policy.id)!;
        const signBy = isoDate(policy.signBy);
        let done = 0;
        let overdue = 0;
        for (const person of signers) {
          const row = signatures.get(`${policy.id}:${person.employeeId}`);
          const state = signOffState({
            signedVersion: row?.version ?? null,
            baselineVersion: policy.signBaselineVersion,
            signBy,
            today,
          });
          if (state === "signed") done += 1;
          if (state === "overdue") overdue += 1;
        }
        return {
          id: policy.id,
          title: policy.title,
          status: policy.status,
          version: policy.currentVersion,
          audience: audienceLabel(
            policy.audienceKind,
            policy.audienceIds,
            names,
          ),
          signBy,
          signed: done,
          total: signers.length,
          overdue,
          publishedAt: (
            policy.versions[0]?.publishedAt ?? new Date()
          ).toISOString(),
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
};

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
  }[];
  isAdmin: boolean;
  /** The viewer's own position (null when they are not asked to sign). */
  mine: {
    state: SignOffState;
    signedVersion: number | null;
    signedAt: string | null;
    signedName: string | null;
    expectedName: string;
  } | null;
  roster: RosterRow[];
  audienceOptions: AudienceOptions | null;
  today: string;
};

export async function getPolicyDetail(
  id: string,
  capabilities: UserCapabilities,
): Promise<PolicyDetail | null> {
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) return null;
  const isAdmin = isPolicyAdmin(capabilities);
  const policy = await prisma.policy.findFirst({
    where: {
      id,
      organizationId,
      status: isAdmin ? { not: "DELETED" } : "ACTIVE",
    },
    include: { versions: { orderBy: { version: "desc" } } },
  });
  if (!policy) return null;
  const today = todayIsoDate();
  const signBy = isoDate(policy.signBy);
  const [candidates, { names, options }] = await Promise.all([
    loadAudienceCandidates(organizationId),
    audienceNames(organizationId),
  ]);
  const signers = policySigners(candidates, policy);
  const signerIds = signers.map((s) => s.employeeId!) as string[];

  const viewerEmployeeId = capabilities.employeeId;
  const viewerMustSign = Boolean(
    viewerEmployeeId && signerIds.includes(viewerEmployeeId),
  );
  const viewerSignature = viewerEmployeeId
    ? await prisma.policySignature.findFirst({
        where: { policyId: policy.id, employeeId: viewerEmployeeId },
        orderBy: { version: "desc" },
        select: { version: true, signedAt: true, signedName: true },
      })
    : null;
  // People who are not (or no longer) in the audience may still open a policy they signed.
  if (!isAdmin && !viewerMustSign && !viewerSignature) return null;

  let mine: PolicyDetail["mine"] = null;
  if (viewerEmployeeId && (viewerMustSign || viewerSignature)) {
    const me = await prisma.employee.findFirst({
      where: {
        id: viewerEmployeeId,
        organizationId,
        ...staffOnlyEmployeeWhere(),
      },
      select: { firstName: true, lastName: true, preferredName: true },
    });
    if (me) {
      mine = {
        state: signOffState({
          signedVersion: viewerSignature?.version ?? null,
          baselineVersion: policy.signBaselineVersion,
          signBy,
          today,
        }),
        signedVersion: viewerSignature?.version ?? null,
        signedAt: viewerSignature?.signedAt.toISOString() ?? null,
        signedName: viewerSignature?.signedName ?? null,
        expectedName: expectedSignature(me),
      };
    }
  }

  let roster: RosterRow[] = [];
  if (isAdmin && signerIds.length) {
    const [people, signatures] = await Promise.all([
      prisma.employee.findMany({
        where: {
          id: { in: signerIds },
          organizationId,
          ...staffOnlyEmployeeWhere(),
        },
        select: {
          id: true,
          firstName: true,
          lastName: true,
          preferredName: true,
          department: { select: { name: true } },
        },
      }),
      latestSignatures([policy.id], signerIds),
    ]);
    roster = people
      .map((person) => {
        const row = signatures.get(`${policy.id}:${person.id}`);
        return {
          employeeId: person.id,
          name: expectedSignature(person),
          department: person.department?.name ?? null,
          state: signOffState({
            signedVersion: row?.version ?? null,
            baselineVersion: policy.signBaselineVersion,
            signBy,
            today,
          }),
          signedVersion: row?.version ?? null,
          signedAt: row?.signedAt.toISOString() ?? null,
        };
      })
      .sort((a, b) => {
        const order = { overdue: 0, waiting: 1, signed: 2 } as const;
        return order[a.state] - order[b.state] || a.name.localeCompare(b.name);
      });
  }

  return {
    id: policy.id,
    title: policy.title,
    summary: policy.summary,
    status: policy.status,
    audienceKind: policy.audienceKind,
    audienceIds: policy.audienceIds,
    audience: audienceLabel(policy.audienceKind, policy.audienceIds, names),
    signBy,
    currentVersion: policy.currentVersion,
    baselineVersion: policy.signBaselineVersion,
    versions: policy.versions.map((v) => ({
      version: v.version,
      changeNote: v.changeNote,
      asksAgain: v.asksAgain,
      publishedAt: v.publishedAt.toISOString(),
      fileName: v.fileName,
      sha256: v.sha256,
    })),
    isAdmin,
    mine,
    roster,
    audienceOptions: isAdmin ? options : null,
    today,
  };
}

/** Policies (not contracts) this person still has to sign. */
export async function listWaitingPolicies(user: {
  organizationId: string;
  employeeId: string | null;
}): Promise<{ id: string; title: string; signBy: string | null }[]> {
  if (!user.employeeId) return [];
  const employeeId = user.employeeId;
  const policies = await prisma.policy.findMany({
    where: { organizationId: user.organizationId, status: "ACTIVE" },
    select: {
      id: true,
      title: true,
      signBy: true,
      audienceKind: true,
      audienceIds: true,
      signBaselineVersion: true,
    },
  });
  if (!policies.length) return [];
  const [candidates, signatures] = await Promise.all([
    loadAudienceCandidates(user.organizationId),
    latestSignatures(
      policies.map((p) => p.id),
      [employeeId],
    ),
  ]);
  return policies.filter((policy) => {
    if (
      !policySigners(candidates, policy).some(
        (c) => c.employeeId === employeeId,
      )
    )
      return false;
    const row = signatures.get(`${policy.id}:${employeeId}`);
    return !row || !signatureCounts(row.version, policy.signBaselineVersion);
  }).map((policy) => ({ id: policy.id, title: policy.title, signBy: isoDate(policy.signBy) }));
}

/** How many of those there are. */
export async function countWaitingPolicies(user: {
  organizationId: string;
  employeeId: string | null;
}): Promise<number> {
  return (await listWaitingPolicies(user)).length;
}

/** Sidebar badge: policies and contracts waiting for this person's signature. */
export async function countWaitingSignatures(user: {
  id: string;
  organizationId: string;
  employeeId: string | null;
}): Promise<number | null> {
  if (!user.employeeId) return null;
  const employeeId = user.employeeId;
  const [policies, contracts] = await Promise.all([
    prisma.policy.findMany({
      where: { organizationId: user.organizationId, status: "ACTIVE" },
      select: {
        id: true,
        audienceKind: true,
        audienceIds: true,
        signBaselineVersion: true,
      },
    }),
    prisma.employmentContract.count({
      where: {
        employeeId,
        status: { in: [...AWAITING_SIGNATURE] },
        employeeSignedAt: null,
      },
    }),
  ]);
  if (!policies.length) return contracts;
  const [candidates, signatures] = await Promise.all([
    loadAudienceCandidates(user.organizationId),
    latestSignatures(
      policies.map((p) => p.id),
      [employeeId],
    ),
  ]);
  const waitingPolicies = policies.filter((policy) => {
    if (
      !policySigners(candidates, policy).some(
        (c) => c.employeeId === employeeId,
      )
    )
      return false;
    const row = signatures.get(`${policy.id}:${employeeId}`);
    return !row || !signatureCounts(row.version, policy.signBaselineVersion);
  }).length;
  return waitingPolicies + contracts;
}

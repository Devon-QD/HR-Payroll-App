/**
 * Where everyone stands on policies. The one place that decides who is asked
 * and whether what they did still counts: the Policies page, To do, Home,
 * readiness, reports and campaigns all read this.
 */
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { todayIsoDate } from "@/src/lib/today";
import { resolveAudience, type AudienceCandidate, type AudienceKind } from "@/src/modules/communication/announcements/lib/announcement-rules";
import { loadAudienceCandidates } from "@/src/modules/communication/announcements/services/announcement-audience";
import { parseMode, standingOf, type Ask, type PolicyMode, type Standing } from "@/src/modules/signoff/lib/policy-modes";

export const isoDay = (value: Date | null | undefined) => (value ? value.toISOString().slice(0, 10) : null);

/** Employees in a policy's audience now (Board and former staff never). */
export function policySigners(candidates: AudienceCandidate[], policy: { audienceKind: string; audienceIds: string[] }) {
  return resolveAudience(candidates, policy.audienceKind as AudienceKind, policy.audienceIds).filter(
    (c): c is AudienceCandidate & { employeeId: string } => Boolean(c.employeeId),
  );
}

/** Everyone who can be asked at all. */
export const askable = (candidates: AudienceCandidate[]) => policySigners(candidates, { audienceKind: "ALL", audienceIds: [] });

const policySelect = {
  id: true, title: true, summary: true, status: true, mode: true, required: true, reference: true, category: true,
  audienceKind: true, audienceIds: true, signBy: true, currentVersion: true, signBaselineVersion: true, contactUserId: true, updatedAt: true,
} satisfies Prisma.PolicySelect;
export type PolicyRow = Omit<Prisma.PolicyGetPayload<{ select: typeof policySelect }>, "mode"> & { mode: PolicyMode };

const signatureSelect = {
  id: true, policyId: true, employeeId: true, version: true, round: true, mode: true, signedAt: true, signedName: true,
  verifyBy: true, verifiedAt: true, returnedAt: true, returnNote: true, score: true, scoreOutOf: true,
} satisfies Prisma.PolicySignatureSelect;
export type SignatureRow = Prisma.PolicySignatureGetPayload<{ select: typeof signatureSelect }>;

export type PersonStanding = {
  employeeId: string;
  userId: string | null;
  /** Asked now: in the audience, or asked by a campaign or HR. */
  asked: boolean;
  standing: Standing | null;
  /** Newest first. */
  signatures: SignatureRow[];
  questionOpen: boolean;
};
export type PolicyStandings = { policy: PolicyRow; people: Map<string, PersonStanding> };

export async function loadPolicyStandings(
  organizationId: string,
  options: { where?: Prisma.PolicyWhereInput; employeeId?: string; candidates?: AudienceCandidate[] } = {},
): Promise<PolicyStandings[]> {
  const rows = await prisma.policy.findMany({
    where: { status: "ACTIVE", ...options.where, organizationId },
    orderBy: [{ status: "asc" }, { updatedAt: "desc" }],
    select: policySelect,
  });
  if (rows.length === 0) return [];
  const of = { policyId: { in: rows.map((r) => r.id) }, ...(options.employeeId ? { employeeId: options.employeeId } : {}) };
  const [candidates, signatures, requests, questions] = await Promise.all([
    options.candidates ?? loadAudienceCandidates(organizationId),
    prisma.policySignature.findMany({ where: of, orderBy: { signedAt: "desc" }, select: signatureSelect }),
    prisma.policyRequest.findMany({
      where: { ...of, organizationId, withdrawnAt: null, OR: [{ campaignId: null }, { campaign: { closedAt: null } }] },
      select: { policyId: true, employeeId: true, dueOn: true, sinceVersion: true, countsFrom: true },
    }),
    prisma.policyQuestion.findMany({ where: { ...of, organizationId, status: "OPEN" }, select: { policyId: true, employeeId: true } }),
  ]);
  const today = todayIsoDate();
  // Someone with no login, or who has left, can't be asked; a request waits for them.
  const eligible = new Map(askable(candidates).map((c) => [c.employeeId, c]));
  const group = <T extends { policyId: string; employeeId: string }>(items: T[]) => {
    const map = new Map<string, Map<string, T[]>>();
    for (const item of items) {
      const byPerson = map.get(item.policyId) ?? new Map<string, T[]>();
      map.set(item.policyId, byPerson);
      const list = byPerson.get(item.employeeId);
      if (list) list.push(item);
      else byPerson.set(item.employeeId, [item]);
    }
    return map;
  };
  const [signed, requested, asking] = [group(signatures), group(requests), group(questions)];

  return rows.map((row) => {
    const policy: PolicyRow = { ...row, mode: parseMode(row.mode) };
    const audience = new Set(policySigners(candidates, policy).map((c) => c.employeeId));
    const people = new Map<string, PersonStanding>();
    for (const employeeId of new Set([...audience, ...(signed.get(row.id)?.keys() ?? []), ...(requested.get(row.id)?.keys() ?? [])])) {
      if (options.employeeId && employeeId !== options.employeeId) continue;
      const mine = signed.get(row.id)?.get(employeeId) ?? [];
      const asks: Ask[] = [];
      if (row.status === "ACTIVE" && eligible.has(employeeId)) {
        if (audience.has(employeeId)) asks.push({ sinceVersion: row.signBaselineVersion, countsFrom: null, due: isoDay(row.signBy), required: row.required });
        for (const r of requested.get(row.id)?.get(employeeId) ?? []) {
          asks.push({ sinceVersion: Math.max(r.sinceVersion, row.signBaselineVersion), countsFrom: r.countsFrom, due: isoDay(r.dueOn), required: true });
        }
      }
      people.set(employeeId, {
        employeeId,
        userId: eligible.get(employeeId)?.userId ?? null,
        asked: asks.length > 0,
        standing: standingOf({ mode: policy.mode, asks, done: mine, today }),
        signatures: mine,
        questionOpen: asking.get(row.id)?.has(employeeId) ?? false,
      });
    }
    return { policy, people };
  });
}

/** Still to read, sign or acknowledge. */
export const isOpen = (standing: Standing | null | undefined) => standing?.state === "waiting" || standing?.state === "overdue";

export async function standingFor(organizationId: string, policyId: string, employeeId: string) {
  const [found] = await loadPolicyStandings(organizationId, { where: { id: policyId }, employeeId });
  return found ? { policy: found.policy, person: found.people.get(employeeId) ?? null } : null;
}

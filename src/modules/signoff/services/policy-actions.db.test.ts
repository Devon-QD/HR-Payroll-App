/**
 * Policies: what people do with them, questions, checks and campaigns.
 *
 * Skipped unless HR_TEST_DATABASE_URL points at a THROW-AWAY database with
 * the migrations applied (never staging or production).
 */
import { randomUUID } from "node:crypto";

import { beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const url = process.env.HR_TEST_DATABASE_URL;

describe.skipIf(!url)("Policies (database)", () => {
  let prisma: typeof import("@/lib/prisma").prisma;
  let act: typeof import("./policy-actions");
  let standing: typeof import("./policy-standing");
  let data: typeof import("@/src/modules/signoff/data/get-sign-off");
  let facts: typeof import("@/src/modules/signoff/data/policy-lifecycle-facts");

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    prisma = (await import("@/lib/prisma")).prisma;
    act = await import("./policy-actions");
    standing = await import("./policy-standing");
    data = await import("@/src/modules/signoff/data/get-sign-off");
    facts = await import("@/src/modules/signoff/data/policy-lifecycle-facts");
  });

  async function setup() {
    const code = randomUUID().slice(0, 8);
    const org = await prisma.organization.create({ data: { code, name: `Policies ${code}` } });
    const manage = await prisma.permission.upsert({ where: { code: "people.manage" }, create: { code: "people.manage", name: "Manage people", moduleKey: "hr" } as never, update: {} });
    const hrRole = await prisma.role.create({ data: { organizationId: org.id, code: "HR", name: "HR", permissions: { create: { permissionId: manage.id } } } });
    const stores = await prisma.department.create({ data: { organizationId: org.id, name: "Stores" } });
    const driver = await prisma.position.create({ data: { departmentId: stores.id, title: "Driver" } });
    let n = 0;
    const person = async (firstName: string, over: { board?: boolean; hr?: boolean; noLogin?: boolean; positionId?: string } = {}) => {
      n += 1;
      const employee = await prisma.employee.create({
        data: { organizationId: org.id, employeeNumber: `P-${n}`, firstName, lastName: "Reid", employmentType: "PERMANENT", employmentStatus: "ACTIVE", hireDate: new Date("2020-01-01"), departmentId: stores.id, positionId: over.positionId, ...(over.board ? { workforceCategory: "BOARD" as const } : {}) },
      });
      const user = await prisma.user.create({
        data: { organizationId: org.id, email: `${firstName}-${code}@example.test`.toLowerCase(), firstName, lastName: "Reid", isActive: !over.noLogin, status: over.noLogin ? "DISABLED" : "ACTIVE", employeeId: employee.id, ...(over.hr ? { roles: { create: { roleId: hrRole.id } } } : {}) },
      });
      return { organizationId: org.id, userId: user.id, employeeId: employee.id, isHr: over.hr ?? false, audit: { ipAddress: null, userAgent: null, clientHostName: null } };
    };
    const policy = async (over: Record<string, unknown> = {}, version: Record<string, unknown> = {}) => {
      const row = await prisma.policy.create({ data: { organizationId: org.id, title: "Conduct", mode: "ACKNOWLEDGE", ...over } });
      await prisma.policyVersion.create({ data: { policyId: row.id, version: 1, mode: row.mode, fileStorageKey: "x", fileName: "conduct.pdf", mimeType: "application/pdf", fileSize: 1, sha256: "one", ...version } });
      return row.id;
    };
    const publish = async (policyId: string, v: number, asksAgain: boolean) => {
      const p = await prisma.policy.update({ where: { id: policyId }, data: { currentVersion: v, ...(asksAgain ? { signBaselineVersion: v } : {}) } });
      await prisma.policyVersion.create({ data: { policyId, version: v, asksAgain, mode: p.mode, fileStorageKey: "x", fileName: "conduct.pdf", mimeType: "application/pdf", fileSize: 1, sha256: `v${v}` } });
    };
    const state = async (policyId: string, employeeId: string) => (await standing.standingFor(org.id, policyId, employeeId))?.person?.standing?.state ?? null;
    return { org, stores, driver, person, policy, publish, state };
  }
  const agree = (policyId: string, version = 1, over = {}) => ({ policyId, version, agreed: true, typedName: "", answers: [], ...over });

  it("keeps the exact version, words and onboarding with an acknowledgement, and does it once", async () => {
    const s = await setup();
    const ana = await s.person("Ana");
    const id = await s.policy();
    const onboarding = await prisma.employeeOnboardingCase.create({ data: { organizationId: s.org.id, employeeId: ana.employeeId, caseNumber: "ONB-1" } as never });
    // Reading or opening it records nothing: only this does.
    expect(await s.state(id, ana.employeeId)).toBe("waiting");
    expect(await act.acknowledgePolicy(ana, agree(id, 1, { agreed: false }))).toMatchObject({ ok: false });
    const both = await Promise.all([act.acknowledgePolicy(ana, agree(id)), act.acknowledgePolicy(ana, agree(id))]);
    expect(both.filter((r) => r.ok)).toHaveLength(1);
    expect(await prisma.policySignature.findMany({ where: { policyId: id } })).toMatchObject([{ version: 1, mode: "ACKNOWLEDGE", documentSha256: "one", onboardingCaseId: onboarding.id, statement: expect.stringContaining("read and understood"), signedName: "Ana Reid" }]);

    await s.publish(id, 2, false);
    expect(await s.state(id, ana.employeeId)).toBe("signed");
    await s.publish(id, 3, true);
    expect(await s.state(id, ana.employeeId)).toBe("waiting");
    expect(await act.acknowledgePolicy(ana, agree(id, 2))).toMatchObject({ ok: false, message: expect.stringContaining("newer version") });
    expect(await act.acknowledgePolicy(ana, agree(id, 3))).toMatchObject({ ok: true });
    expect((await prisma.policySignature.findMany({ where: { policyId: id }, orderBy: { version: "asc" } })).map((r) => [r.version, r.documentSha256])).toEqual([[1, "one"], [3, "v3"]]);
  });

  it("still takes a typed name for policies that ask for a signature, as before", async () => {
    const s = await setup();
    const ana = await s.person("Ana");
    // As the migration leaves a policy that was already there.
    const id = await s.policy({ mode: undefined }, { mode: undefined });
    expect(await act.acknowledgePolicy(ana, agree(id, 1, { typedName: "Ben Cole" }))).toMatchObject({ ok: false });
    expect(await act.acknowledgePolicy(ana, agree(id, 1, { typedName: "ana  REID" }))).toMatchObject({ ok: true });
    expect(await prisma.policySignature.findFirst({ where: { policyId: id } })).toMatchObject({ mode: "SIGN", signedName: "ana REID" });
  });

  it("a question holds the policy open, goes to its contact, and is never answered by the asker", async () => {
    const s = await setup();
    const [ana, cy, hana] = [await s.person("Ana"), await s.person("Cy"), await s.person("Hana", { hr: true })];
    const id = await s.policy({ contactUserId: cy.userId });
    expect(await act.askAboutPolicy(ana, id, "What counts as a gift?")).toMatchObject({ ok: true });
    expect(await act.askAboutPolicy(ana, id, "And another")).toMatchObject({ ok: false });
    expect(await act.acknowledgePolicy(ana, agree(id))).toMatchObject({ ok: false, message: expect.stringContaining("question") });
    expect(await s.state(id, ana.employeeId)).toBe("waiting");
    const viewer = (p: typeof ana) => ({ userId: p.userId, employeeId: p.employeeId, permissions: p.isHr ? ["people.manage"] : [] }) as never;
    expect(await data.listPolicyDuties(s.org.id, viewer(cy))).toMatchObject([{ kind: "question", name: "Ana Reid" }]);
    expect(await data.listPolicyDuties(s.org.id, viewer(hana))).toEqual([]);
    const q = await prisma.policyQuestion.findFirstOrThrow({ where: { policyId: id } });
    const ben = await s.person("Ben");
    expect(await act.answerQuestion(ben, q.id, "Anything over $50")).toMatchObject({ ok: false });
    expect(await act.answerQuestion({ ...ana, isHr: true }, q.id, "Anything over $50")).toMatchObject({ ok: false });
    expect(await act.answerQuestion(cy, q.id, "Anything over $50")).toMatchObject({ ok: true });
    expect(await act.answerQuestion(hana, q.id, "Other")).toMatchObject({ ok: false });
    expect(await act.acknowledgePolicy(ana, agree(id))).toMatchObject({ ok: true });

    // The contact's own question goes to HR.
    await act.askAboutPolicy(cy, id, "Is lunch a gift?");
    expect(await data.listPolicyDuties(s.org.id, viewer(hana))).toMatchObject([{ kind: "question", name: "Cy Reid" }]);
    const mine = await prisma.policyQuestion.findFirstOrThrow({ where: { policyId: id, status: "OPEN" } });
    expect(await act.withdrawQuestion(ana, mine.id)).toMatchObject({ ok: false });
    expect(await act.withdrawQuestion(cy, mine.id)).toMatchObject({ ok: true });
  });

  it("needs enough right answers, and keeps the tries that were not enough", async () => {
    const s = await setup();
    const ana = await s.person("Ana");
    const quiz = [{ text: "A?", options: ["x", "y"], answer: 1 }, { text: "B?", options: ["x", "y"], answer: 0 }];
    const id = await s.policy({ mode: "QUIZ" }, { quiz, passMark: 2 });
    expect(await act.acknowledgePolicy(ana, agree(id, 1, { answers: [1] }))).toMatchObject({ message: "Answer every question." });
    expect(await act.acknowledgePolicy(ana, agree(id, 1, { answers: [1, 1] }))).toMatchObject({ ok: false, message: expect.stringContaining("1 of 2") });
    expect(await prisma.policyQuizAttempt.count({ where: { employeeId: ana.employeeId } })).toBe(1);
    expect(await s.state(id, ana.employeeId)).toBe("waiting");
    expect(await act.acknowledgePolicy(ana, agree(id, 1, { answers: [1, 0] }))).toMatchObject({ ok: true });
    expect(await prisma.policySignature.findFirst({ where: { policyId: id } })).toMatchObject({ score: 2, scoreOutOf: 2 });
  });

  it("is checked by the manager or HR, never by oneself, and can be sent back", async () => {
    const s = await setup();
    const [ana, mo, ben, hana] = [await s.person("Ana"), await s.person("Mo"), await s.person("Ben"), await s.person("Hana", { hr: true })];
    const id = await s.policy({ mode: "VERIFY" }, { verifyBy: "MANAGER" });
    const managers = new Map([[ana.employeeId, mo.employeeId]]);
    await act.acknowledgePolicy(ana, agree(id));
    expect(await s.state(id, ana.employeeId)).toBe("checking");
    const subject = { organizationId: s.org.id, employeeId: ana.employeeId, today: "2026-12-13", leaving: false };
    expect((await facts.loadPolicyFacts(subject))[0]!.state).toBe("AWAITING_CHECK");
    const first = await prisma.policySignature.findFirstOrThrow({ where: { policyId: id } });
    const decide = (who: typeof ana, signatureId: string, confirm: boolean, note = "") => act.checkAcknowledgement(who, signatureId, { confirm, note }, managers);
    expect(await decide(ben, first.id, true)).toMatchObject({ ok: false });
    expect(await decide({ ...ana, isHr: true }, first.id, true)).toMatchObject({ ok: false });
    expect(await decide(mo, first.id, false)).toMatchObject({ ok: false });
    expect(await decide(mo, first.id, false, "Read section 2 again")).toMatchObject({ ok: true });
    expect(await s.state(id, ana.employeeId)).toBe("waiting");
    expect(await act.acknowledgePolicy(ana, agree(id))).toMatchObject({ ok: true });
    const second = await prisma.policySignature.findFirstOrThrow({ where: { policyId: id, returnedAt: null } });
    expect(second.round).toBe(2);
    const both = await Promise.all([decide(mo, second.id, true), decide(hana, second.id, true)]);
    expect(both.filter((r) => r.ok)).toHaveLength(1);
    expect((await facts.loadPolicyFacts(subject))[0]!.state).toBe("MET");
  });

  it("a campaign asks the right people, leaves alone those who are done, and stops when closed", async () => {
    const s = await setup();
    const hana = await s.person("Hana", { hr: true });
    const [ana, ben] = [await s.person("Ana", { positionId: s.driver.id }), await s.person("Ben", { positionId: s.driver.id })];
    await s.person("Bo", { board: true, positionId: s.driver.id });
    await s.person("Nia", { noLogin: true, positionId: s.driver.id });
    // Its own audience is elsewhere, so only the campaign asks these people.
    const id = await s.policy({ audienceKind: "ROLE", audienceIds: ["nobody"] });
    const input = { name: "Drivers", policyIds: [id], audienceKind: "POSITION", audienceIds: [s.driver.id], dueOn: "", renew: false };
    expect(await act.acknowledgePolicy(ana, agree(id))).toMatchObject({ ok: false });
    expect(await act.previewCampaign(s.org.id, input)).toMatchObject({ people: 2, toDo: 2 });
    expect(await act.startCampaign(hana, input, 5)).toMatchObject({ ok: false });
    expect(await prisma.policyCampaign.count({ where: { organizationId: s.org.id } })).toBe(0);
    expect(await act.startCampaign(hana, input, 2)).toMatchObject({ ok: true });
    expect(await act.acknowledgePolicy(ana, agree(id))).toMatchObject({ ok: true });
    expect(await data.listCampaigns(s.org.id)).toMatchObject([{ done: 1, total: 2, outstanding: [{ name: "Ben Reid" }], audience: "Driver" }]);
    expect(await act.previewCampaign(s.org.id, input)).toMatchObject({ people: 2, toDo: 1 });

    // Yearly: the earlier one stays on file but a new one is needed.
    const yearly = { ...input, name: "Yearly", renew: true };
    expect(await act.startCampaign(hana, yearly, 2)).toMatchObject({ ok: true });
    expect(await s.state(id, ana.employeeId)).toBe("waiting");
    expect(await act.acknowledgePolicy(ana, agree(id))).toMatchObject({ ok: true });
    expect(await prisma.policySignature.count({ where: { policyId: id, employeeId: ana.employeeId } })).toBe(2);
    const campaigns = await data.listCampaigns(s.org.id);
    for (const c of campaigns) expect(await act.closeCampaign(hana, c.id)).toMatchObject({ ok: true });
    expect(await s.state(id, ben.employeeId)).toBeNull();
    expect(await s.state(id, ana.employeeId)).toBe("signed");
  });

  it("HR asks one person for a chosen policy, and only people of this organisation", async () => {
    const s = await setup();
    const other = await setup();
    const [hana, ana, nia] = [await s.person("Hana", { hr: true }), await s.person("Ana"), await s.person("Nia", { noLogin: true })];
    const id = await s.policy({ audienceKind: "ROLE", audienceIds: ["nobody"] });
    expect(await act.requestPolicies(hana, ana.employeeId, [id], "")).toMatchObject({ ok: true });
    expect(await act.requestPolicies(hana, ana.employeeId, [id], "")).toMatchObject({ ok: false });
    expect(await s.state(id, ana.employeeId)).toBe("waiting");
    expect(await act.requestPolicies(hana, nia.employeeId, [id], "")).toMatchObject({ ok: true, message: expect.stringContaining("once they have an active login") });
    expect((await facts.loadPolicyFacts({ organizationId: s.org.id, employeeId: nia.employeeId, today: "2026-12-13", leaving: false }))[0]!.state).toBe("OUTSTANDING");
    const stranger = await other.person("Zed");
    expect(await act.requestPolicies(hana, stranger.employeeId, [id], "")).toMatchObject({ ok: false });
    expect(await act.acknowledgePolicy(stranger, agree(id))).toMatchObject({ ok: false });
    const view = (p: typeof ana) => ({ userId: p.userId, employeeId: p.employeeId, permissions: [] }) as never;
    expect(await data.canOpenPolicy(s.org.id, id, view(ana))).toBe(true);
    expect(await data.canOpenPolicy(s.org.id, id, view(await s.person("Ben")))).toBe(false);
  });

  it("information only and optional policies hold nothing up", async () => {
    const s = await setup();
    const ana = await s.person("Ana");
    const info = await s.policy({ mode: "INFO" });
    await s.policy({ title: "Optional", required: false, signBy: new Date("2020-01-01") });
    expect(await s.state(info, ana.employeeId)).toBeNull();
    expect(await act.acknowledgePolicy(ana, agree(info))).toMatchObject({ ok: false });
    expect(await data.countWaitingPolicies(ana)).toBe(0);
    expect((await facts.loadPolicyFacts({ organizationId: s.org.id, employeeId: ana.employeeId, today: "2026-12-13", leaving: false }))[0]!.state).toBe("MET");
  });
});

/**
 * Probation plans: made only by hand, reviewed by the person named, and what
 * they ask of the decision.
 *
 * Skipped unless HR_TEST_DATABASE_URL points at a THROW-AWAY database with
 * the migrations applied (never staging or production).
 */
import { beforeAll, describe, expect, it, vi } from "vitest";

import { day, makeDbOrg, type Who } from "@/src/modules/governance/services/db-fixture";
import type { PlanInput, ReviewInput } from "@/src/modules/hr/lib/probation-plan";

vi.mock("server-only", () => ({}));

const url = process.env.HR_TEST_DATABASE_URL;
const TODAY = "2026-12-14", END = "2027-02-28";

describe.skipIf(!url)("Probation plans (database)", () => {
  let prisma: typeof import("@/lib/prisma").prisma;
  let plans: typeof import("./probation-plans");
  let decisions: typeof import("./probation-decisions");
  let notify: typeof import("./notify-probation-reviews").notifyProbationReviews;
  let data: typeof import("../data/get-probation-plan");
  let hand: typeof import("./exit-handover");
  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    prisma = (await import("@/lib/prisma")).prisma;
    plans = await import("./probation-plans");
    decisions = await import("./probation-decisions");
    notify = (await import("./notify-probation-reviews")).notifyProbationReviews;
    data = await import("../data/get-probation-plan");
    hand = await import("./exit-handover");
  });

  async function setup() {
    const org = await makeDbOrg(prisma);
    await prisma.employmentContract.update({ where: { id: org.contract.ao1 }, data: { startDate: day("2026-09-01"), probationEndDate: day(END) } });
    const permission = await prisma.permission.upsert({ where: { code: "people.manage" }, update: {}, create: { code: "people.manage", name: "Manage people", moduleKey: "hr" } });
    const role = await prisma.role.create({ data: { code: `HR_${org.code}`, name: `HR ${org.code}`, permissions: { create: { permissionId: permission.id } } } });
    await prisma.userRole.create({ data: { userId: org.user.adm, roleId: role.id } });
    const as = (who: Who) => ({ userId: org.user[who], employeeId: org.employee[who], organizationId: org.organizationId });
    const read = () => prisma.probationPlan.findUnique({ where: { contractId: org.contract.ao1 }, include: { reviews: { orderBy: { dueOn: "asc" } } } });
    const save = async (over: Partial<PlanInput> & { seen?: string | null; by?: Who } = {}) => {
      const { by = "adm", seen, ...rest } = over;
      return plans.saveProbationPlan(as(by), { contractId: org.contract.ao1, seen: seen === undefined ? ((await read())?.updatedAt.toISOString() ?? null) : seen, startsOn: "2026-09-01", reviewerUserId: org.user.sup, secondPerson: true, notes: "", objectives: ["Learn the ledger"], reviews: [{ id: null, label: "Halfway review", dueOn: "2026-12-10", needsAppraisal: false }, { id: null, label: "Final review", dueOn: "2027-02-14", needsAppraisal: false }], ...rest });
    };
    const review = async (by: Who, reviewId: string, over: Partial<ReviewInput> = {}, isHr = false) => plans.completeReview({ ...as(by), isHr }, { reviewId, result: "ON_TRACK", objectives: [{ text: "Learn the ledger", result: "MET" }], comments: "", recommendation: "", reference: "", appraisalId: "", ...over });
    const decide = async (by: Who, values: Record<string, string>) => {
      const contract = await prisma.employmentContract.findUniqueOrThrow({ where: { id: org.contract.ao1 } });
      return decisions.recordProbationDecision({ userId: org.user[by], organizationId: org.organizationId, audit: {}, registry: null }, { contractId: contract.id, contractUpdatedAt: contract.updatedAt.toISOString(), outcome: "", newProbationEndDate: "", lastWorkingDay: "", reason: "", authorityType: "", authorityNumber: "", authorityDate: "", registryRecordId: "", ...values }, TODAY);
    };
    return { ...org, as, read, save, review, decide };
  }

  it("no plan asks for nothing, and reminders never make one", async () => {
    const s = await setup();
    await notify(TODAY);
    expect(await s.read()).toBeNull();
    expect(await s.decide("sup", { outcome: "CONFIRM" })).toMatchObject({ ok: true });
  });

  it("only the reviewer or HR reviews, once, and the words are kept as they were", async () => {
    const s = await setup();
    expect(await s.save()).toMatchObject({ ok: true });
    const [half] = (await s.read())!.reviews;
    expect(await s.review("fin", half!.id)).toMatchObject({ ok: false, message: "We couldn't find this review. It may have been deleted — refresh the page." });
    expect(await s.review("ao1", half!.id, {}, true)).toMatchObject({ ok: false, message: expect.stringContaining("their own") });
    expect(await data.getReviewPage(s.organizationId, half!.id, { userId: s.user.fin, employeeId: s.employee.fin, isHr: false })).toBeNull();
    expect(await data.getReviewPage(s.organizationId, half!.id, { userId: s.user.ao1, employeeId: s.employee.ao1, isHr: true })).toBeNull();
    const twice = await Promise.all([s.review("sup", half!.id, { comments: "Doing well." }), s.review("sup", half!.id)]);
    expect(twice.filter((r) => r.ok)).toHaveLength(1);
    // Changing the plan later leaves what was said alone.
    const plan = (await s.read())!;
    expect(await s.save({ objectives: ["Run the month end"], reviews: [{ id: plan.reviews[1]!.id, label: "Last review", dueOn: "2027-02-20", needsAppraisal: false }] })).toMatchObject({ ok: true });
    expect((await s.read())!.reviews).toMatchObject([{ id: half!.id, objectiveResults: [{ text: "Learn the ledger", result: "MET" }] }, { id: plan.reviews[1]!.id, label: "Last review" }]);
  });

  it("two people planning at once: the second is told", async () => {
    const s = await setup();
    const first = await Promise.all([s.save({ seen: null }), s.save({ seen: null })]);
    expect(first.filter((r) => r.ok)).toHaveLength(1);
    const seen = (await s.read())!.updatedAt.toISOString();
    expect(await s.save({ seen })).toMatchObject({ ok: true });
    expect(await s.save({ seen })).toMatchObject({ ok: false, message: expect.stringContaining("changed since") });
  });

  it("nobody plans or reviews their own, and the reviewer must be a current colleague", async () => {
    const s = await setup();
    expect(await s.save({ by: "ao1" })).toMatchObject({ ok: false });
    expect(await s.save({ reviewerUserId: s.user.ao1 })).toMatchObject({ ok: false, message: expect.stringContaining("their own probation") });
    await prisma.user.update({ where: { id: s.user.ao2 }, data: { isActive: false } });
    expect(await s.save({ reviewerUserId: s.user.ao2 })).toMatchObject({ ok: false });
    const other = await setup();
    expect(await other.save({ reviewerUserId: s.user.sup })).toMatchObject({ ok: false });
  });

  it("the reviewer does not decide, and confirming before the reviews needs a reason", async () => {
    const s = await setup();
    await s.save();
    expect(await s.decide("sup", { outcome: "CONFIRM" })).toMatchObject({ ok: false, message: expect.stringContaining("someone else has to record") });
    expect(await s.decide("adm", { outcome: "CONFIRM" })).toMatchObject({ ok: false, fieldErrors: { reason: expect.stringContaining("2 reviews are not done yet") } });
    expect(await s.decide("adm", { outcome: "CONFIRM", reason: "Known from an earlier contract." })).toMatchObject({ ok: true });
    expect(await s.save()).toMatchObject({ ok: false });
  });

  it("extending adds a review; withdrawing the extension takes it away again", async () => {
    const s = await setup();
    await s.save();
    expect(await s.decide("adm", { outcome: "EXTEND", newProbationEndDate: "2027-04-30", reason: "Needs more time." })).toMatchObject({ ok: true });
    expect((await s.read())!.reviews.at(-1)).toMatchObject({ label: "Review after the extension", dueOn: day("2027-04-16") });
    const decision = await prisma.employmentProbationDecision.findFirstOrThrow({ where: { contractId: s.contract.ao1 } });
    await decisions.withdrawProbationDecision({ userId: s.user.adm, organizationId: s.organizationId, audit: {}, registry: null }, { decisionId: decision.id, reason: "Recorded by mistake." });
    expect((await s.read())!.reviews).toHaveLength(2);
  });

  it("reminds the reviewer, tells HR when it is a week late, and repeats neither the same day", async () => {
    const s = await setup();
    await s.save();
    const [half] = (await s.read())!.reviews;
    const told = async () => (await prisma.notification.findMany({ where: { relatedId: half!.id }, include: { recipients: true }, orderBy: { createdAt: "asc" } })).map((n) => [n.title.split(":")[0], n.recipients.map((r) => r.userId)]);
    await notify(TODAY);
    await notify(TODAY);
    expect(await told()).toEqual([["Probation review overdue", [s.user.sup]]]);
    await prisma.probationReview.update({ where: { id: half!.id }, data: { dueOn: day("2026-12-01") } });
    await notify(TODAY);
    expect(await told()).toContainEqual(["Probation review not done", [s.user.adm]]);
    await s.review("sup", half!.id);
    const before = (await told()).length;
    await notify("2026-12-30");
    expect(await told()).toHaveLength(before);
  });

  it("a review sent back starts empty, and the log keeps what it said", async () => {
    const s = await setup();
    await s.save();
    const [half] = (await s.read())!.reviews;
    await s.review("sup", half!.id, { comments: "Doing well." });
    expect(await plans.reopenReview(s.as("adm"), { reviewId: half!.id, reason: "Wrong person." })).toMatchObject({ ok: true });
    expect((await s.read())!.reviews[0]).toMatchObject({ completedAt: null, result: null, comments: null });
    expect(await prisma.auditEvent.findFirstOrThrow({ where: { entityId: s.contract.ao1, action: "PROBATION_REVIEW_REOPEN" } })).toMatchObject({ oldValues: expect.objectContaining({ comments: "Doing well." }) });
  });

  it("a reviewer who leaves hands the reviews over, but not to the person on probation", async () => {
    const s = await setup();
    await s.save();
    const plan = (await s.read())!;
    const can = (p: string) => p === "people.manage";
    const move = (to: Who) => hand.moveResponsibilities(s.as("adm"), can, { employeeId: s.employee.sup, kind: "probations", itemIds: [plan.id], toUserId: s.user[to], reason: "Sam is leaving." });
    expect((await hand.getHandover(s.organizationId, s.employee.sup, can)).groups).toContainEqual(expect.objectContaining({ kind: "probations", count: 1, canMove: true }));
    expect(await move("ao1")).toMatchObject({ ok: false });
    expect(await move("fin")).toMatchObject({ ok: true });
    expect((await s.read())!.reviewerUserId).toBe(s.user.fin);
  });
});

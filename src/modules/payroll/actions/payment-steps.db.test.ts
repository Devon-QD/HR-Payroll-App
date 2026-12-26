/**
 * After a pay run is posted: the bank file, Mark sent and releasing payslips,
 * through the app's own actions and pages, each by a signed-in person with
 * their own access. Only the browser's cookie and the page redirect are stood in for.
 *
 * Skipped unless HR_TEST_DATABASE_URL points at a THROW-AWAY database with
 * the migrations applied (never staging or production).
 */
import { readdir, rm } from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { UPLOADS_ROOT } from "@/src/lib/stored-file";
import { day, makeDbOrg, type Who } from "@/src/modules/governance/services/db-fixture";

const browser = vi.hoisted(() => ({ session: null as { sessionId: string; userId: string } | null, redirected: "" }));
vi.mock("server-only", () => ({}));
vi.mock("next/server", async (original) => ({ ...(await original<object>()), after: () => undefined }));
vi.mock("next/cache", async (original) => ({ ...(await original<object>()), revalidatePath: () => undefined }));
vi.mock("next/navigation", async (original) => {
  const real = await original<typeof import("next/navigation")>();
  return { ...real, redirect: (to: string) => { browser.redirected = to; return real.redirect(to); } };
});
vi.mock("@/src/lib/audit-request-metadata", () => ({ getAuditRequestMetadata: async () => ({}) }));
vi.mock("@/src/modules/auth/lib/session-cookie", async (original) => ({ ...(await original<object>()), readSessionToken: async () => browser.session }));

const url = process.env.HR_TEST_DATABASE_URL;
type State = { status: string; message: string; downloadHref?: string };
type Action = (previous: never, data: FormData) => Promise<State>;

describe.skipIf(!url)("Paying a posted pay run (database)", () => {
  let prisma: typeof import("@/lib/prisma").prisma;
  let runs: typeof import("./manage-pay-run");
  let pay: typeof import("./manage-payroll-payments");
  let achPage: typeof import("./generate-fcb-legacy-ach");
  let download: typeof import("@/app/payroll/runs/[id]/payments/[batchId]/download/route");
  let myPayslip: typeof import("@/app/me/(profile)/payslip/page");
  let org: Awaited<ReturnType<typeof makeDbOrg>>;
  let banks: string[];

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    process.env.BANK_ACCOUNT_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString("base64");
    prisma = (await import("@/lib/prisma")).prisma;
    [runs, pay, achPage, download, myPayslip] = await Promise.all([
      import("./manage-pay-run"),
      import("./manage-payroll-payments"),
      import("./generate-fcb-legacy-ach"),
      import("@/app/payroll/runs/[id]/payments/[batchId]/download/route"),
      import("@/app/me/(profile)/payslip/page"),
    ]);
  }, 60_000);

  /**
   * Nobody pays tax here, so what goes to the bank is easy to work out.
   * Ana: 20,000 to her savings. Ben: 8,000, of which 500 goes to a second
   * account. Sam: 1,000 to a credit union, paid outside the bank file. The
   * other three: 1,000 each in cash. Femi and Gita do payroll.
   */
  beforeEach(async () => {
    org = await makeDbOrg(prisma);
    const { organizationId, code } = org;
    const { encryptAccountNumber } = await import("@/src/modules/payroll/lib/bank-account-crypto");
    banks = [];
    for (const [name, routingCode, institutionType] of [["First Test Bank", "010100013", "COMMERCIAL_BANK"], ["Second Test Bank", "010200010", "COMMERCIAL_BANK"], ["Test Credit Union", null, "CREDIT_UNION"]] as const) {
      banks.push((await prisma.financialInstitution.create({ data: { legalName: name, displayName: name, shortName: name, institutionType, routingCode, supportsAchCredits: routingCode != null, accountNumberMinLength: 5, accountNumberMaxLength: 17 } })).id);
    }
    for (const [who, id] of Object.entries(org.employee)) {
      const paymentMethod = who === "ao1" || who === "ao2" || who === "sup" ? "BANK_TRANSFER" : "CASH";
      await prisma.payrollProfile.create({ data: { employeeId: id, payFrequency: "MONTHLY", paymentMethod, exemptFromNis: true, exemptFromPaye: true, exemptFromHealthSurcharge: true } });
    }
    await prisma.employmentContract.update({ where: { id: org.contract.ao1 }, data: { baseSalary: 20000 } });
    await prisma.employmentContract.update({ where: { id: org.contract.ao2 }, data: { baseSalary: 8000 } });
    const from = day("2026-01-01");
    for (const [who, bank, bankName, number, accountType, isPrimary, fixedAmount] of [
      ["ao1", 0, "First Test Bank", "0012345", "SAVINGS", true, null],
      ["ao2", 1, "Second Test Bank", "7654321", "CHEQUING", true, null],
      ["ao2", 0, "First Test Bank", "2222222", "SAVINGS", false, 500],
      ["sup", 2, "Test Credit Union", "9999999", "SAVINGS", true, null],
    ] as const) {
      const account = await prisma.employeeBankAccount.create({ data: { organizationId, employeeId: org.employee[who], financialInstitutionId: banks[bank], bankName, routingNumber: bank === 2 ? null : ["010100013", "010200010"][bank], accountHolderName: { ao1: "Ana One", ao2: "Ben Two", sup: "Sam Uddin" }[who], accountNumber: encryptAccountNumber(number)!, accountNumberLastFour: number.slice(-4), accountType, settlementMethod: bank === 2 ? "MANUAL" : "ACH", isPrimary, sortOrder: isPrimary ? 0 : 1, effectiveFrom: from } });
      await prisma.employeePayrollAllocation.create({ data: { organizationId, employeeId: org.employee[who], employeeBankAccountId: account.id, allocationType: isPrimary ? "REMAINDER" : "FIXED_AMOUNT", receivesRemainder: isPrimary, fixedAmount, priority: isPrimary ? 1 : 0, effectiveFrom: from } });
    }
    await prisma.employee.update({ where: { id: org.employee.ao1 }, data: { workEmail: `ana.work-${code}@example.test` } });
    await prisma.numberingSequence.create({ data: { organizationId, sequenceCode: "PAY_RUN", name: "Pay run", prefix: `PR${code}-` } });
    await prisma.payeTaxConfig.create({ data: { organizationId, taxYear: 2026, personalAllowanceAnnual: 90000, nisDeductiblePortion: 0.7, approvedDeductionCapAnnual: 60000, effectiveFrom: from, brackets: { create: [{ sortOrder: 1, upToAmount: 1000000, ratePercent: 25 }, { sortOrder: 2, ratePercent: 30 }] } } });
    await prisma.healthSurchargeConfig.create({ data: { organizationId, higherWeeklyAmount: 8.25, lowerWeeklyAmount: 4.8, weeklyEarningsThreshold: 109, monthlyEarningsThreshold: 469.99, effectiveFrom: from } });
    await prisma.nisEarningsClass.create({ data: { organizationId, classCode: "I", monthlyMin: 0, monthlyMax: null, employeeWeeklyAmount: 90, employerWeeklyAmount: 180, effectiveFrom: from } });
    await prisma.bankExportProfile.create({ data: { organizationId, code: "FCB_IMPORT", name: "Import file", adapterKind: "FIRST_CITIZENS_IMPORT", isPlaceholder: false, configurationJson: {} } });
    await prisma.bankExportProfile.create({ data: { organizationId, code: "REGISTER", name: "Register", adapterKind: "MANUAL_REGISTER", isPlaceholder: false, configurationJson: {} } });
    await setting("ACH_EXPORT_ENABLED", true);
    await setting("PAYMENT_BATCH_APPROVAL_REQUIRED", true);
    for (const [who, codes] of [["fin", ["payroll.manage"]], ["gm", ["payroll.manage"]], ["ao1", ["people.profile.view_own"]], ["ao2", ["people.profile.view_own"]]] as const) await allow(org, who, codes);
    for (const who of ["fin", "gm", "adm"] as const) {
      await prisma.userMfaFactor.create({ data: { userId: org.user[who], status: "ACTIVE", secretCiphertext: "made-up" } });
    }
  });

  // Rates, banks and the job queue are shared country-wide, and files are real ones.
  afterEach(async () => {
    const mine = { where: { organizationId: org.organizationId } };
    for (const { id } of await prisma.achPaymentBatch.findMany(mine)) await rm(path.join(UPLOADS_ROOT, "ach-exports", id), { recursive: true, force: true });
    await prisma.payEngineJob.deleteMany(mine);
    await prisma.payeTaxConfig.deleteMany(mine);
    await prisma.healthSurchargeConfig.deleteMany(mine);
    await prisma.nisEarningsClass.deleteMany(mine);
    await prisma.financialInstitution.deleteMany({ where: { id: { in: banks } } });
  });

  const setting = (featureCode: string, isEnabled: boolean) => prisma.featureControl.upsert({ where: { organizationId_featureCode: { organizationId: org.organizationId, featureCode } }, update: { isEnabled }, create: { organizationId: org.organizationId, featureCode, isEnabled } });
  async function allow(where: typeof org, who: Who, codes: readonly string[]) {
    const role = await prisma.role.create({ data: { code: `PAY_${who}_${where.code}`, name: `Pay ${who} ${where.code}` } });
    for (const code of codes) {
      const permission = await prisma.permission.upsert({ where: { code }, update: {}, create: { code, name: code, moduleKey: code.split(".")[0]! } });
      await prisma.rolePermission.create({ data: { roleId: role.id, permissionId: permission.id } });
    }
    await prisma.userRole.create({ data: { userId: where.user[who], roleId: role.id } });
  }
  const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000);
  /** Signs somebody in on this browser; their code was entered this many minutes ago. */
  async function as(who: Who, codeMinutesAgo = 1, where = org) {
    const session = await prisma.userSession.create({ data: { userId: where.user[who], expiresAt: minutesAgo(-60), mfaVerifiedAt: minutesAgo(codeMinutesAgo) } });
    browser.session = { sessionId: session.id, userId: where.user[who] };
  }
  async function press(action: unknown, fields: Record<string, string>): Promise<State | undefined> {
    const data = new FormData();
    for (const [key, value] of Object.entries(fields)) data.set(key, value);
    return (action as Action)({ status: "idle", message: "" } as never, data).catch((error: { digest?: string }) => {
      if (error.digest?.startsWith("NEXT_REDIRECT")) return undefined;
      throw error;
    });
  }
  const refused = (result: State | undefined, message: string | RegExp) => {
    expect(result?.status, JSON.stringify(result)).toBe("error");
    expect(result!.message).toMatch(message);
  };
  async function works(who: Who, action: unknown, fields: Record<string, string>) {
    await as(who);
    const result = await press(action, fields);
    expect(result?.status ?? "success", result?.message).toBe("success");
    return result?.message ?? "";
  }

  /** October's pay, made by Femi and approved by Gita; posted unless told not to. */
  async function run(posted = true) {
    await works("fin", runs.createMonthlyPayPeriod, { periodKey: "2026-10", payeeGroup: "EMPLOYEE" });
    const payRunId = browser.redirected.split("?")[0]!.split("/").at(-1)!;
    await works("gm", runs.approveDraftPayRun, { payRunId });
    if (posted) await works("fin", runs.postPayRun, { payRunId });
    return payRunId;
  }
  const batches = (payRunId: string) => prisma.achPaymentBatch.findMany({ where: { payRunId }, include: { details: { orderBy: { sequence: "asc" } } }, orderBy: { createdAt: "asc" } });
  const load = (id: string) => prisma.achPaymentBatch.findUniqueOrThrow({ where: { id } });
  /** Femi prepares the payments and puts them in a batch for the bank. */
  async function batch(payRunId: string, mode = "ach") {
    await works("fin", pay.preparePayRunPayments, { payRunId });
    await works("fin", pay.createPayRunPaymentBatch, { payRunId, mode });
    const batchId = (await batches(payRunId)).at(-1)!.id;
    return { payRunId, batchId };
  }
  type Batch = Awaited<ReturnType<typeof batch>>;
  /** The same, approved by Gita and made into a file by Femi. */
  async function file(payRunId: string) {
    const ids = await batch(payRunId);
    await works("gm", pay.approvePayRunPaymentBatch, ids);
    await works("fin", pay.generatePayRunPaymentBatchFile, ids);
    return ids;
  }
  async function get({ payRunId, batchId }: Batch) {
    return download.GET(new Request(`http://localhost/payroll/runs/${payRunId}/payments/${batchId}/download`), { params: Promise.resolve({ id: payRunId, batchId }) });
  }
  const slips = (payRunId: string) => prisma.payslip.findMany({ where: { payRunId } });
  const slipOf = async (payRunId: string, who: Who) => (await slips(payRunId)).find((slip) => slip.employeeId === org.employee[who])!;

  const opens = async (who: Who, payslipId: string) => {
    await as(who);
    return myPayslip.default({ searchParams: Promise.resolve({ payslipId }) }).then(
      (page) => (page as { props: { payslip: { netPay: number } } }).props.payslip.netPay,
      (error: { digest?: string }) => { if (error.digest?.includes("404")) return "not found"; throw error; },
    );
  };
  const history = async (entityId: string) => (await prisma.auditEvent.findMany({ where: { entityId }, orderBy: { createdAt: "asc" } })).map((event) => [event.userId, event.action]);
  const account = (who: Who, bankName: string) => prisma.employeeBankAccount.findFirstOrThrow({ where: { employeeId: org.employee[who], bankName } });
  const allocations = (payRunId: string) => prisma.payrollPaymentAllocation.findMany({ where: { payrollPayment: { payRunId } }, orderBy: { amount: "desc" } });
  /** Somebody else's change is saved in the middle of this action: after it has looked, before it writes. */
  async function meanwhile(batchId: string, status: "RELEASED", action: () => Promise<State | undefined>) {
    let started!: Promise<State | undefined>;
    await prisma.$transaction(async (tx) => {
      await tx.achPaymentBatch.update({ where: { id: batchId }, data: { status } });
      started = action();
      for (let tries = 0; ; tries += 1) {
        const [row] = await tx.$queryRaw<{ waiting: number }[]>`SELECT count(*)::int AS waiting FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'`;
        if (row!.waiting > 0) break;
        if (tries > 100) throw new Error("The action never reached the batch.");
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
    }, { timeout: 10_000 });
    return started;
  }

  // The bank's fixed-width line, by hand: 6, then 32 savings or 22 chequing, the bank's
  // routing number, the account (17), cents (10), SALARY and the pay date, the name (22), 0.
  const ANA = "632" + "010100013" + "0012345          " + "0002000000" + "SALARY 20261031" + "ANA  ONE              " + "  0";
  const BEN_SECOND = "632" + "010100013" + "2222222          " + "0000050000" + "SALARY 20261031" + "BEN  TWO              " + "  0";
  const BEN_MAIN = "622" + "010200010" + "7654321          " + "0000750000" + "SALARY 20261031" + "BEN  TWO              " + "  0";
  /** The lines of a bank file, checked for length and unrepeated trace numbers, without those numbers. */
  function lines(text: string) {
    expect(text.endsWith("\r\n")).toBe(true);
    const all = text.split("\r\n").slice(0, -1);
    expect(all.every((line) => line.length === 94)).toBe(true);
    expect(new Set(all.map((line) => line.slice(79))).size).toBe(all.length);
    expect(all.every((line) => /^01010001\d{7}$/.test(line.slice(79)))).toBe(true);
    return all.map((line) => line.slice(0, 79)).sort();
  }
  const EVERYBODY = [ANA, BEN_MAIN, BEN_SECOND].sort();

  describe("the bank file", () => {
    it("pays the right people the right amounts, and is marked sent once", async () => {
      const ids = await file(await run());
      const [made] = await batches(ids.payRunId);
      expect(made).toMatchObject({ status: "GENERATED", detailCount: 3, fileName: "FCB_ACH_SALARY_20261031.txt", preparedByUserId: org.user.fin, approvedByUserId: org.user.gm });
      expect(Number(made!.controlTotalAmount)).toBe(28000);

      await as("fin");
      const response = await get(ids);
      expect(response.status).toBe(200);
      expect(response.headers.get("content-disposition")).toContain("FCB_ACH_SALARY_20261031.txt");
      expect(lines(await response.text())).toEqual(EVERYBODY);
      expect((await load(ids.batchId)).status).toBe("EXPORTED");

      const results = await Promise.all([1, 2, 3].map(() => press(pay.releasePayRunPaymentBatch, ids)));
      expect(results.filter((result) => result?.status === "success")).toHaveLength(1);
      const sent = await load(ids.batchId);
      expect(sent).toMatchObject({ status: "RELEASED", releasedByUserId: org.user.fin });

      // Once it is with the bank it cannot be cancelled, made again or put in another batch.
      refused(await press(pay.cancelPayRunPaymentBatch, ids), "can't be cancelled");
      refused(await press(pay.generatePayRunPaymentBatchFile, ids), "requires approval");
      refused(await press(pay.createPayRunPaymentBatch, { payRunId: ids.payRunId, mode: "ach" }), "No bank payment");
      refused(await press(achPage.generateFcbLegacyAchFromPayRun, { payRunId: ids.payRunId }), "No bank payment");
      expect(await load(ids.batchId)).toEqual(sent);
      expect(await batches(ids.payRunId)).toHaveLength(1);

      expect(await history(ids.batchId)).toEqual([
        [org.user.fin, "CREATE_PAYMENT_BATCH"], [org.user.gm, "APPROVE_PAYMENT_BATCH"], [org.user.fin, "GENERATE_PAYMENT_BATCH_FILE"],
        [org.user.fin, "EXPORT"], [org.user.fin, "RELEASE_PAYMENT_BATCH"],
      ]);
    });

    it("comes out the same from the bank file page", async () => {
      const payRunId = await run();
      await as("fin");
      refused(await press(achPage.generateFcbLegacyAchFromPayRun, { payRunId }), "needs approval first");
      const batchId = (await batches(payRunId))[0]!.id;
      await works("gm", pay.approvePayRunPaymentBatch, { payRunId, batchId });
      await works("fin", achPage.generateFcbLegacyAchFromPayRun, { payRunId });
      expect(await batches(payRunId)).toHaveLength(1);
      expect(lines(await (await get({ payRunId, batchId })).text())).toEqual(EVERYBODY);
    });

    it("waits for the pay run to be posted", async () => {
      const payRunId = await run(false);
      await as("fin");
      refused(await press(pay.preparePayRunPayments, { payRunId }), "Post this pay run first");
      refused(await press(pay.createPayRunPaymentBatch, { payRunId, mode: "ach" }), "hasn't been posted yet");
      refused(await press(achPage.generateFcbLegacyAchFromPayRun, { payRunId }), "hasn't been posted yet");
      refused(await press(runs.releasePayRunPayslips, { payRunId }), "Post this pay run first");
      expect(await prisma.payrollPayment.count({ where: { payRunId } })).toBe(0);
    });

    it("needs payroll access at every step", async () => {
      const ids = await batch(await run());
      const steps = [pay.preparePayRunPayments, pay.createPayRunPaymentBatch, pay.approvePayRunPaymentBatch, pay.generatePayRunPaymentBatchFile, pay.releasePayRunPaymentBatch, pay.cancelPayRunPaymentBatch, pay.reconcilePayRunPaymentBatch, pay.markPayRunPaidByHand, pay.matchPayRunPayments, achPage.generateFcbLegacyAchFromPayRun, runs.releasePayRunPayslips];
      const before = await batches(ids.payRunId);
      for (const step of steps) {
        await as("adm");
        refused(await press(step, ids), "don't have access");
        browser.session = null;
        refused(await press(step, ids), "sign-in has ended");
      }
      expect(await batches(ids.payRunId)).toEqual(before);
      expect((await slips(ids.payRunId)).every((slip) => slip.releasedAt === null)).toBe(true);
    });

    it("gives the file, with its full account numbers, only to payroll with a fresh code", async () => {
      const ids = await file(await run());
      await as("adm");
      expect((await get(ids)).status).toBe(404);
      await as("fin", 16);
      expect((await get(ids)).status).toBe(303);
      expect((await load(ids.batchId)).status).toBe("GENERATED");
      await as("fin", 14);
      expect((await get({ ...ids, payRunId: "another-run" })).status).toBe(404);
      expect((await get(ids)).status).toBe(200);
    });

    it("needs a second person, with a fresh code, before there is a file to send", async () => {
      const ids = await batch(await run());
      await as("fin");
      refused(await press(pay.approvePayRunPaymentBatch, ids), "You prepared this");
      refused(await press(pay.generatePayRunPaymentBatchFile, ids), "requires approval");
      refused(await press(pay.releasePayRunPaymentBatch, ids), "must be ready to mark sent");
      expect((await get(ids)).status).toBe(404);
      await as("gm", 16);
      refused(await press(pay.approvePayRunPaymentBatch, ids), "Confirm it's you first");
      expect((await load(ids.batchId)).status).toBe("PENDING_APPROVAL");

      await works("gm", pay.approvePayRunPaymentBatch, ids);
      await as("fin");
      refused(await press(pay.releasePayRunPaymentBatch, ids), "must be ready to mark sent");
      expect((await load(ids.batchId)).status).toBe("APPROVED");
    });

    it("puts each payment in one batch, however many people press the button", async () => {
      const payRunId = await run();
      await as("fin");
      const prepared = await Promise.all([1, 2, 3].map(() => press(pay.preparePayRunPayments, { payRunId })));
      expect(prepared.map((result) => result?.status)).toEqual(["success", "success", "success"]);
      expect(await prisma.payrollPayment.count({ where: { payRunId } })).toBe(6);
      const made = await Promise.all([1, 2, 3].map(() => press(pay.createPayRunPaymentBatch, { payRunId, mode: "ach" })));
      expect(made.filter((result) => result?.status === "success")).toHaveLength(1);
      expect((await batches(payRunId)).map((row) => row.details.length)).toEqual([3]);
    });

    it("frees the payments when it is cancelled, for one new file", async () => {
      const first = await file(await run());
      await works("fin", pay.cancelPayRunPaymentBatch, { ...first, reason: "Wrong date" });
      expect(await load(first.batchId)).toMatchObject({ status: "CANCELLED", notes: "Wrong date" });
      await as("fin");
      refused(await press(pay.releasePayRunPaymentBatch, first), "must be ready to mark sent");
      refused(await press(pay.generatePayRunPaymentBatchFile, first), "requires approval");

      const second = await file(first.payRunId);
      expect(second.batchId).not.toBe(first.batchId);
      await as("fin");
      expect(lines(await (await get(second)).text())).toEqual(EVERYBODY);
    });

    it("stops being usable when a payment in it changes", async () => {
      const ids = await file(await run());
      const [ana] = await allocations(ids.payRunId);
      await prisma.payrollPaymentAllocation.update({ where: { id: ana!.id }, data: { amount: 19000 } });
      await works("fin", pay.preparePayRunPayments, { payRunId: ids.payRunId });
      expect((await load(ids.batchId)).status).toBe("INVALIDATED");
      expect((await get(ids)).status).toBe(409);
      refused(await press(pay.releasePayRunPaymentBatch, ids), "must be ready to mark sent");
    });

    it("pays the account on file when the run was posted, not one changed since", async () => {
      const payRunId = await run();
      await works("fin", pay.preparePayRunPayments, { payRunId });
      const { encryptAccountNumber } = await import("@/src/modules/payroll/lib/bank-account-crypto");
      await prisma.employeeBankAccount.update({ where: { id: (await account("ao1", "First Test Bank")).id }, data: { accountNumber: encryptAccountNumber("5555555")!, accountNumberLastFour: "5555" } });
      const ids = await file(payRunId);
      await as("fin");
      expect(lines(await (await get(ids)).text())).toEqual(EVERYBODY);
    });

    it("leaves out somebody left out of the pay run", async () => {
      await works("fin", runs.createMonthlyPayPeriod, { periodKey: "2026-10", payeeGroup: "EMPLOYEE" });
      const payRunId = browser.redirected.split("?")[0]!.split("/").at(-1)!;
      await works("fin", runs.excludePayslipFromPayRun, { payRunId, payslipId: (await slipOf(payRunId, "ao2")).id, exclusionReason: "On hold" });
      await works("gm", runs.approveDraftPayRun, { payRunId });
      await works("fin", runs.postPayRun, { payRunId });
      const ids = await file(payRunId);
      await as("fin");
      expect(lines(await (await get(ids)).text())).toEqual([ANA]);
      expect(Number((await load(ids.batchId)).controlTotalAmount)).toBe(20000);
    });

    it("pays nobody into an unchecked account when accounts must be checked", async () => {
      await setting("BANK_ACCOUNT_VERIFICATION_REQUIRED", true);
      await prisma.employeeBankAccount.updateMany({ where: { employeeId: org.employee.ao1 }, data: { isVerified: true } });
      const ids = await file(await run());
      await as("fin");
      expect(lines(await (await get(ids)).text())).toEqual([ANA]);
    });

    it("pays a returned payment again once, on its own", async () => {
      const first = await file(await run());
      await works("fin", pay.releasePayRunPaymentBatch, first);
      const [ana] = await allocations(first.payRunId);
      await works("fin", pay.markPayRunAllocationReturned, { ...first, allocationId: ana!.id, outcome: "RETURNED", returnReason: "Account closed" });
      const again = await Promise.all([1, 2, 3].map(() => press(pay.regeneratePayRunAllocation, { ...first, allocationId: ana!.id })));
      expect(again.filter((result) => result?.status === "success")).toHaveLength(1);
      const second = await file(first.payRunId);
      await as("fin");
      expect(lines(await (await get(second)).text())).toEqual([ANA]);
    });

    describe("paid by hand on the bank's website", () => {
      const prepared = async () => {
        const payRunId = await run();
        await works("fin", pay.preparePayRunPayments, { payRunId });
        return payRunId;
      };

      it("is one press to say everyone is paid, with no second approval, and one to say they match", async () => {
        const payRunId = await prepared();
        await as("fin");
        refused(await press(pay.matchPayRunPayments, { payRunId }), "Mark the payments as sent first");
        // The same payments as the bank file has: Ana's one and Ben's two.
        expect(await works("fin", pay.markPayRunPaidByHand, { payRunId })).toBe("3 payments marked as sent to the bank.");
        const [made, ...others] = await batches(payRunId);
        expect(others).toEqual([]);
        expect(made).toMatchObject({ status: "RELEASED", releasedByUserId: org.user.fin, detailCount: 3 });
        expect(Number(made!.controlTotalAmount)).toBe(28000);
        // Both steps are on the record, as they are when done one by one.
        expect((await history(made!.id)).map(([, action]) => action)).toContain("RELEASE_PAYMENT_BATCH");

        await works("fin", pay.matchPayRunPayments, { payRunId });
        expect((await load(made!.id)).status).toBe("RECONCILED");
        expect((await prisma.payRun.findUniqueOrThrow({ where: { id: payRunId } })).status).toBe("RECONCILED");
      });

      it("sends the record somebody already made, and makes only one however often it is pressed", async () => {
        const { payRunId, batchId } = await batch(await run(), "manual");
        await as("fin");
        const results = await Promise.all([1, 2, 3].map(() => press(pay.markPayRunPaidByHand, { payRunId })));
        expect(results.filter((result) => result?.status === "success")).toHaveLength(1);
        expect((await batches(payRunId)).map((row) => [row.id, row.status])).toEqual([[batchId, "RELEASED"]]);
        expect((await press(pay.markPayRunPaidByHand, { payRunId }))?.status).toBe("error");
      });

      it("never sends or matches past a bank file that still needs its second person", async () => {
        const { payRunId, batchId } = await batch(await run());
        await as("fin");
        refused(await press(pay.markPayRunPaidByHand, { payRunId }), "not finished");
        refused(await press(pay.matchPayRunPayments, { payRunId }), "not finished");
        expect((await batches(payRunId)).map((row) => [row.id, row.status])).toEqual([[batchId, "PENDING_APPROVAL"]]);
      });

      it("does nothing before the payments are prepared", async () => {
        const payRunId = await run();
        await as("fin");
        refused(await press(pay.markPayRunPaidByHand, { payRunId }), "Prepare payments");
        expect(await batches(payRunId)).toEqual([]);
      });
    });

    it("can be a register typed in at the bank, marked sent without a file", async () => {
      const ids = await batch(await run(), "manual");
      expect(Number((await load(ids.batchId)).controlTotalAmount)).toBe(28000);
      await works("fin", pay.releasePayRunPaymentBatch, ids);
      expect((await load(ids.batchId)).status).toBe("RELEASED");
    });
  });

  describe("payslips", () => {
    // Email is set up here unless a test says it isn't; nothing is ever sent.
    beforeEach(() => {
      vi.stubEnv("SMTP_ENABLED", "true");
      vi.stubEnv("SMTP_HOST", "mail.example.test");
    });
    afterEach(() => vi.unstubAllEnvs());

    it("with no email set up are released in the app, with nothing left waiting to be sent", async () => {
      const { getHomeSignals } = await import("@/src/core/dashboard/get-home-signals");
      const { getPayslipDeliveryReport } = await import("@/src/modules/reports/data/get-payslip-delivery-report");
      const { getPayRunWorkspaceChrome } = await import("@/src/modules/payroll/data/get-pay-run-workspace-chrome");
      const payRunId = await run();
      await as("fin");
      expect((await getHomeSignals()).undeliveredPayslipCount).toBe(6);
      vi.stubEnv("SMTP_ENABLED", "false");
      expect((await getHomeSignals()).undeliveredPayslipCount).toBe(0);
      expect((await getPayslipDeliveryReport()).summary).toEqual({ unreleased: 6, emailPending: 0, emailFailed: 0 });

      expect(await works("fin", runs.releasePayRunPayslips, { payRunId })).toBe("Released 6 payslips. Each person can now open theirs in the app.");
      expect(await prisma.emailDelivery.count({ where: { organizationId: org.organizationId, templateKey: "payroll.payslip.released" } })).toBe(0);
      expect(await opens("ao1", (await slipOf(payRunId, "ao1")).id)).toBe(20000);
      expect(await prisma.notificationRecipient.count({ where: { userId: org.user.ao1, notification: { title: { startsWith: "Payslip available" } } } })).toBe(1);
      await as("fin");
      refused(await press(runs.retryPayRunPayslipEmailDelivery, { payRunId }), "Email isn't set up");

      // Emails lined up before this rule are not counted as waiting either.
      await prisma.payslip.updateMany({ where: { payRunId }, data: { emailDeliveryStatus: "PENDING" } });
      expect((await getPayslipDeliveryReport()).rows).toEqual([]);
      expect((await getPayRunWorkspaceChrome(payRunId))!.pay).toMatchObject({ releasedCount: 6, unreleasedCount: 0, emailsPending: 0 });
      vi.stubEnv("SMTP_ENABLED", "true");
      expect((await getPayslipDeliveryReport()).summary.emailPending).toBe(6);
    });

    it("are hidden until released, then each person sees only their own", async () => {
      const payRunId = await run();
      const [ana, ben] = [await slipOf(payRunId, "ao1"), await slipOf(payRunId, "ao2")];
      const { getEmployeePostedPayslipHistory } = await import("@/src/modules/payroll/data/get-stored-payslip");
      expect(await opens("ao1", ana.id)).toBe("not found");
      expect((await getEmployeePostedPayslipHistory(org.employee.ao1)).items).toEqual([]);

      expect(await works("fin", runs.releasePayRunPayslips, { payRunId })).toContain("Released 6 payslips; queued 6 emails");
      expect(await opens("ao1", ana.id)).toBe(20000);
      expect(await opens("ao1", ben.id)).toBe("not found");
      expect(await opens("ao2", ana.id)).toBe("not found");
      expect((await getEmployeePostedPayslipHistory(org.employee.ao1)).items.map((slip) => slip.id)).toEqual([ana.id]);
      expect(await slipOf(payRunId, "ao1")).toMatchObject({ releasedById: org.user.fin, emailDeliveryStatus: "PENDING" });
    });

    it("are emailed once each, to the right person, with a link and no figures", async () => {
      await prisma.user.update({ where: { id: org.user.adm }, data: { employeeId: null } });
      const payRunId = await run();
      await as("fin");
      const results = await Promise.all([1, 2, 3].map(() => press(runs.releasePayRunPayslips, { payRunId })));
      expect(results.some((result) => result?.status === "success")).toBe(true);
      refused(await press(runs.releasePayRunPayslips, { payRunId }), "already released");

      // Alicia has no email address anywhere, so hers is released without one.
      expect(await slipOf(payRunId, "adm")).toMatchObject({ emailDeliveryStatus: "SKIPPED", releasedAt: expect.any(Date) });
      const emails = await prisma.emailDelivery.findMany({ where: { organizationId: org.organizationId, templateKey: "payroll.payslip.released" } });
      const ana = await slipOf(payRunId, "ao1");
      expect(emails).toHaveLength(5);
      expect(new Set(emails.map((email) => email.relatedId)).size).toBe(5);
      const hers = emails.find((email) => email.relatedId === ana.id)!;
      expect(hers).toMatchObject({ recipientEmail: `ana.work-${org.code}@example.test`, recipientUserId: org.user.ao1, status: "PENDING" });
      expect(hers.textBody).toContain(`/me/payslip?payslipId=${ana.id}`);
      expect(`${hers.subject}${hers.textBody}${hers.htmlBody}`).not.toMatch(/20,?000|0012345|2345/);
      const notices = await prisma.notificationRecipient.count({ where: { userId: org.user.ao1, notification: { title: { startsWith: "Payslip available" } } } });
      expect(notices).toBe(1);
    });

    it("are not released to somebody left out of the pay run", async () => {
      await works("fin", runs.createMonthlyPayPeriod, { periodKey: "2026-10", payeeGroup: "EMPLOYEE" });
      const payRunId = browser.redirected.split("?")[0]!.split("/").at(-1)!;
      const ben = await slipOf(payRunId, "ao2");
      await works("fin", runs.excludePayslipFromPayRun, { payRunId, payslipId: ben.id, exclusionReason: "On hold" });
      await works("gm", runs.approveDraftPayRun, { payRunId });
      await works("fin", runs.postPayRun, { payRunId });
      expect(await works("fin", runs.releasePayRunPayslips, { payRunId })).toContain("Released 5 payslips");
      expect(await opens("ao2", ben.id)).toBe("not found");
    });

    it("must be out, and the bank file sent, before the pay run closes", async () => {
      const ids = await file(await run());
      const close = async () => { await as("fin"); return press(runs.closePayRun, { payRunId: ids.payRunId }); };
      refused(await close(), "Sent to the bank; Payslips released");
      await works("fin", pay.releasePayRunPaymentBatch, ids);
      refused(await close(), /Not everything is done: Payslips released\./);
      await works("fin", runs.releasePayRunPayslips, { payRunId: ids.payRunId });
      refused(await close(), /Not everything is done: Payslips released\./);
      await prisma.payslip.updateMany({ where: { payRunId: ids.payRunId }, data: { emailDeliveryStatus: "SENT" } });
      expect(await close()).toMatchObject({ status: "success" });
      expect((await prisma.payRun.findUniqueOrThrow({ where: { id: ids.payRunId } })).status).toBe("CLOSED");
    });
  });

  describe("faults found on 2026-12-26, now put right", () => {
    /** Alicia is paid this way, and still has an old bank account on file. */
    async function oldAccount(paymentMethod: "CASH" | "CHEQUE") {
      const { encryptAccountNumber } = await import("@/src/modules/payroll/lib/bank-account-crypto");
      const mine = { organizationId: org.organizationId, employeeId: org.employee.adm, effectiveFrom: day("2026-01-01") };
      await prisma.payrollProfile.update({ where: { employeeId: org.employee.adm }, data: { paymentMethod } });
      const { id } = await prisma.employeeBankAccount.create({ data: { ...mine, financialInstitutionId: banks[0], bankName: "First Test Bank", routingNumber: "010100013", accountHolderName: "Alicia Thompson", accountNumber: encryptAccountNumber("3333333")!, accountNumberLastFour: "3333", accountType: "SAVINGS", isPrimary: true } });
      await prisma.employeePayrollAllocation.create({ data: { ...mine, employeeBankAccountId: id, allocationType: "REMAINDER", receivesRemainder: true } });
      return id;
    }
    /** What the app wrote for her before this was put right: a payment to that account. */
    async function preparedTheOldWay(payRunId: string, employeeBankAccountId: string) {
      const { encryptAccountNumber } = await import("@/src/modules/payroll/lib/bank-account-crypto");
      await works("fin", pay.preparePayRunPayments, { payRunId });
      const payment = await prisma.payrollPayment.findFirstOrThrow({ where: { payRunId, employeeId: org.employee.adm } });
      await prisma.payrollPayment.update({ where: { id: payment.id }, data: { paymentMethod: "BANK_TRANSFER", allocatedAmount: 1000 } });
      return prisma.payrollPaymentAllocation.create({ data: { payrollPaymentId: payment.id, employeeBankAccountId, beneficiaryName: "Alicia Thompson", bankName: "First Test Bank", accountType: "SAVINGS", accountNumberMasked: "••••3333", accountNumberEncrypted: encryptAccountNumber("3333333"), amount: 1000, allocationKind: "REMAINDER", status: "READY" } });
    }
    const bankCsv = async (payRunId: string) => {
      const { GET } = await import("@/app/payroll/runs/[id]/bank-export/route");
      await as("fin");
      return (await GET(new Request(`http://localhost/payroll/runs/${payRunId}/bank-export`), { params: Promise.resolve({ id: payRunId }) })).text();
    };

    it.each(["CASH", "CHEQUE"] as const)("does not also pay into the bank somebody who is paid by %s", async (method) => {
      await oldAccount(method);
      const ids = await file(await run());
      await as("fin");
      expect(lines(await (await get(ids)).text())).toEqual(EVERYBODY);
      const csv = await bankCsv(ids.payRunId);
      expect(csv).toContain("0012345");
      expect(csv).not.toContain("3333333");
    });

    it("leaves them out when the payments were prepared before this was put right", async () => {
      const payRunId = await run();
      await preparedTheOldWay(payRunId, await oldAccount("CASH"));
      const { loadAchPreviewPage } = await import("@/src/modules/payroll/data/get-ach-preview");
      await as("fin");
      const preview = await loadAchPreviewPage(payRunId);
      expect(preview.status === "ok" && preview.data.validation.rows.filter((row) => !row.excluded).map((row) => row.employeeName).sort()).toEqual(["Ana One", "Ben Two", "Ben Two"]);
      expect(await bankCsv(payRunId)).not.toContain("3333333");
      const ids = await file(payRunId);
      await as("fin");
      expect(lines(await (await get(ids)).text())).toEqual(EVERYBODY);
    });

    it("makes no file from an old batch with them in it, and says who", async () => {
      const payRunId = await run();
      const hers = await preparedTheOldWay(payRunId, await oldAccount("CASH"));
      const ids = await batch(payRunId);
      await prisma.achPaymentBatchDetail.create({ data: { achPaymentBatchId: ids.batchId, payrollPaymentAllocationId: hers.id, sequence: 4, amount: 1000, employeeNumber: "x", employeeName: "Alicia Thompson", bankName: "First Test Bank", abaNumber: "010100013", accountNumberMasked: "••••3333", paymentType: "Savings Credit", allocationKind: "REMAINDER" } });
      await prisma.achPaymentBatch.update({ where: { id: ids.batchId }, data: { controlTotalAmount: 29000, detailCount: 4 } });
      await works("gm", pay.approvePayRunPaymentBatch, ids);
      await as("fin");
      refused(await press(pay.generatePayRunPaymentBatchFile, ids), "Alicia Thompson is paid in cash or by cheque");
      refused(await press(achPage.generateFcbLegacyAchFromPayRun, { payRunId }), "Alicia Thompson is paid in cash or by cheque");
      expect(await load(ids.batchId)).toMatchObject({ status: "APPROVED", fileStorageKey: null });
    });

    it("asks for no bank details from somebody who is paid in cash", async () => {
      const payRunId = await run();
      await works("fin", pay.preparePayRunPayments, { payRunId });
      const cash = await prisma.payrollPayment.findFirstOrThrow({ where: { payRunId, employeeId: org.employee.fin } });
      expect(cash).toMatchObject({ paymentMethod: "CASH", paymentStatus: "READY" });
    });

    it("does not cancel a batch that was marked sent in the meantime", async () => {
      const ids = await file(await run());
      await as("fin");
      refused(await meanwhile(ids.batchId, "RELEASED", () => press(pay.cancelPayRunPaymentBatch, ids)), "updated by someone else");
      expect((await load(ids.batchId)).status).toBe("RELEASED");
      expect((await allocations(ids.payRunId)).map((row) => row.status)).toEqual(["EXPORTED", "EXPORTED", "READY", "EXPORTED"]);
      refused(await press(pay.createPayRunPaymentBatch, { payRunId: ids.payRunId, mode: "ach" }), "No bank payment");
    });

    it.each(["Payments page", "bank file page"])("does not make the file again from the %s for a batch that was marked sent in the meantime", async (where) => {
      const ids = await file(await run());
      await setting("PAYMENT_BATCH_APPROVAL_REQUIRED", false);
      const before = await load(ids.batchId);
      await as("fin");
      const step = where === "Payments page" ? pay.generatePayRunPaymentBatchFile : achPage.generateFcbLegacyAchFromPayRun;
      refused(await meanwhile(ids.batchId, "RELEASED", () => press(step, ids)), "by someone else");
      expect(await load(ids.batchId)).toMatchObject({ status: "RELEASED", fileStorageKey: before.fileStorageKey, fileContentHash: before.fileContentHash });
      expect(await readdir(path.join(UPLOADS_ROOT, "ach-exports", ids.batchId))).toEqual([path.basename(before.fileStorageKey!)]);
    });

    it("keeps the sent mark when the file is downloaded at the same moment", async () => {
      const ids = await file(await run());
      await as("fin");
      await meanwhile(ids.batchId, "RELEASED", async () => { await get(ids); return undefined; });
      expect((await load(ids.batchId)).status).toBe("RELEASED");
    });

    it("does not give out a cancelled bank file", async () => {
      const ids = await file(await run());
      await works("fin", pay.cancelPayRunPaymentBatch, ids);
      expect((await get(ids)).status).toBe(409);
      const { getAchPaymentBatchDetail } = await import("@/src/modules/payroll/data/get-payroll-payments");
      expect(await getAchPaymentBatchDetail(ids.payRunId, ids.batchId, org.user.fin)).toMatchObject({ status: "CANCELLED", hasDownload: false, downloadHref: null });
    });

    it("keeps another organisation's payroll away from a batch and its file", async () => {
      const ids = await batch(await run());
      const other = await makeDbOrg(prisma);
      await allow(other, "gm", ["payroll.manage"]);
      await prisma.userMfaFactor.create({ data: { userId: other.user.gm, status: "ACTIVE", secretCiphertext: "made-up" } });
      await as("gm", 1, other);
      const before = await batches(ids.payRunId);
      const [ana] = await allocations(ids.payRunId);
      for (const step of [pay.approvePayRunPaymentBatch, pay.generatePayRunPaymentBatchFile, pay.releasePayRunPaymentBatch, pay.reconcilePayRunPaymentBatch, pay.cancelPayRunPaymentBatch, pay.markPayRunAllocationReturned, pay.resolvePayRunAllocation, pay.regeneratePayRunAllocation, achPage.updateAchBankValidationStatus]) {
        refused(await press(step, { ...ids, allocationId: ana!.id, resolutionNote: "x", bankValidationStatus: "PROCESSED" }), "couldn't find");
      }
      expect(await batches(ids.payRunId)).toEqual(before);
      expect((await allocations(ids.payRunId))[0]).toEqual(ana);
      await works("gm", pay.approvePayRunPaymentBatch, ids);
      await works("fin", pay.generatePayRunPaymentBatchFile, ids);
      await as("gm", 1, other);
      expect((await get(ids)).status).toBe(404);
    });

    it("keeps another organisation's payroll from releasing payslips", async () => {
      const payRunId = await run();
      const other = await makeDbOrg(prisma);
      await allow(other, "gm", ["payroll.manage"]);
      await as("gm", 1, other);
      refused(await press(runs.releasePayRunPayslips, { payRunId }), "Post this pay run first");
      expect((await slips(payRunId)).every((slip) => slip.releasedAt === null)).toBe(true);
    });
  });
});

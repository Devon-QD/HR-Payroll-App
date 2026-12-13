-- Policy modes, questions about a policy, and campaigns.
--
-- No row is rewritten. Every policy, version and signature on file was made
-- with a typed name, which is what the default 'SIGN' says. Nobody is asked
-- for anything new and nothing is sent.

-- AlterEnum
ALTER TYPE "core"."AnnouncementAudienceKind" ADD VALUE 'POSITION';

-- AlterTable
ALTER TABLE "hr"."policies" ADD COLUMN     "category" TEXT,
ADD COLUMN     "contactUserId" TEXT,
ADD COLUMN     "departmentId" TEXT,
ADD COLUMN     "mode" TEXT NOT NULL DEFAULT 'SIGN',
ADD COLUMN     "reference" TEXT,
ADD COLUMN     "required" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "reviewOn" DATE;

-- AlterTable
ALTER TABLE "hr"."policy_versions" ADD COLUMN     "effectiveOn" DATE,
ADD COLUMN     "mode" TEXT NOT NULL DEFAULT 'SIGN',
ADD COLUMN     "passMark" INTEGER,
ADD COLUMN     "quiz" JSONB,
ADD COLUMN     "verifyBy" TEXT;

-- AlterTable
ALTER TABLE "hr"."policy_signatures" ADD COLUMN     "mode" TEXT NOT NULL DEFAULT 'SIGN',
ADD COLUMN     "onboardingCaseId" TEXT,
ADD COLUMN     "returnNote" TEXT,
ADD COLUMN     "returnedAt" TIMESTAMP(3),
ADD COLUMN     "returnedByUserId" TEXT,
ADD COLUMN     "round" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "score" INTEGER,
ADD COLUMN     "scoreOutOf" INTEGER,
ADD COLUMN     "statement" TEXT,
ADD COLUMN     "verifiedAt" TIMESTAMP(3),
ADD COLUMN     "verifiedByUserId" TEXT,
ADD COLUMN     "verifyBy" TEXT;

-- CreateTable
CREATE TABLE "hr"."policy_quiz_attempts" (
    "id" TEXT NOT NULL,
    "policyVersionId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "score" INTEGER NOT NULL,
    "outOf" INTEGER NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "policy_quiz_attempts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hr"."policy_questions" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "policyId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "employeeId" TEXT NOT NULL,
    "askedByUserId" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "answer" TEXT,
    "answeredByUserId" TEXT,
    "answeredAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "policy_questions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hr"."policy_campaigns" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "audience" TEXT NOT NULL,
    "dueOn" DATE,
    "renew" BOOLEAN NOT NULL DEFAULT false,
    "createdByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closedAt" TIMESTAMP(3),
    "closedByUserId" TEXT,

    CONSTRAINT "policy_campaigns_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hr"."policy_requests" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "policyId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "campaignId" TEXT,
    "dueOn" DATE,
    "sinceVersion" INTEGER NOT NULL,
    "countsFrom" TIMESTAMP(3),
    "requestedByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "withdrawnAt" TIMESTAMP(3),

    CONSTRAINT "policy_requests_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "policy_quiz_attempts_policyVersionId_employeeId_idx" ON "hr"."policy_quiz_attempts"("policyVersionId", "employeeId");

-- CreateIndex
CREATE INDEX "policy_questions_organizationId_status_idx" ON "hr"."policy_questions"("organizationId", "status");

-- CreateIndex
CREATE INDEX "policy_questions_policyId_employeeId_idx" ON "hr"."policy_questions"("policyId", "employeeId");

-- CreateIndex
CREATE INDEX "policy_campaigns_organizationId_createdAt_idx" ON "hr"."policy_campaigns"("organizationId", "createdAt");

-- CreateIndex
CREATE INDEX "policy_requests_organizationId_employeeId_idx" ON "hr"."policy_requests"("organizationId", "employeeId");

-- CreateIndex
CREATE INDEX "policy_requests_policyId_idx" ON "hr"."policy_requests"("policyId");

-- CreateIndex
CREATE UNIQUE INDEX "policy_requests_campaignId_policyId_employeeId_key" ON "hr"."policy_requests"("campaignId", "policyId", "employeeId");

-- CreateIndex
CREATE UNIQUE INDEX "policy_signatures_policyVersionId_employeeId_round_key" ON "hr"."policy_signatures"("policyVersionId", "employeeId", "round");

-- One signature per version becomes one per version and round. Every existing
-- signature is round 1, so nothing that was refused before is allowed by this.
-- DropIndex
DROP INDEX "hr"."policy_signatures_policyVersionId_employeeId_key";

-- AddForeignKey
ALTER TABLE "hr"."policy_quiz_attempts" ADD CONSTRAINT "policy_quiz_attempts_policyVersionId_fkey" FOREIGN KEY ("policyVersionId") REFERENCES "hr"."policy_versions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr"."policy_quiz_attempts" ADD CONSTRAINT "policy_quiz_attempts_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "hr"."employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr"."policy_questions" ADD CONSTRAINT "policy_questions_policyId_fkey" FOREIGN KEY ("policyId") REFERENCES "hr"."policies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr"."policy_questions" ADD CONSTRAINT "policy_questions_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "hr"."employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr"."policy_requests" ADD CONSTRAINT "policy_requests_policyId_fkey" FOREIGN KEY ("policyId") REFERENCES "hr"."policies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr"."policy_requests" ADD CONSTRAINT "policy_requests_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "hr"."employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr"."policy_requests" ADD CONSTRAINT "policy_requests_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "hr"."policy_campaigns"("id") ON DELETE CASCADE ON UPDATE CASCADE;


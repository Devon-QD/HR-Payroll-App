-- Delete expense claims and policies made in error (v0.38.0).
-- Additive only: a new status value DELETED on payroll.ExpenseClaimStatus and
-- hr.PolicyStatus, and three new nullable columns on payroll.expense_claims
-- and hr.policies. No existing row is changed; deleting later only sets the
-- status and these columns (rows, files and signatures are kept).

-- AlterEnum
ALTER TYPE "payroll"."ExpenseClaimStatus" ADD VALUE 'DELETED';

-- AlterEnum
ALTER TYPE "hr"."PolicyStatus" ADD VALUE 'DELETED';

-- AlterTable
ALTER TABLE "payroll"."expense_claims" ADD COLUMN     "deleteReason" TEXT,
ADD COLUMN     "deletedAt" TIMESTAMP(3),
ADD COLUMN     "deletedByUserId" TEXT;

-- AlterTable
ALTER TABLE "hr"."policies" ADD COLUMN     "deleteReason" TEXT,
ADD COLUMN     "deletedAt" TIMESTAMP(3),
ADD COLUMN     "deletedByUserId" TEXT;

import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { provisionEmployeeUser } from "@/src/modules/auth/services/provision-employee-user";
import { planEmployeeSignIn } from "@/src/modules/hr/lib/employee-sign-in";

type DbClient = Prisma.TransactionClient | typeof prisma;

export type GrantedEmployeeSignIn = {
  userId: string;
  email: string;
  firstName: string;
  /** Single-use invite token (set-password link); send after commit. */
  rawToken: string;
};

/**
 * A person added without an email gets their sign-in once HR adds one.
 *
 * Call inside the transaction that saved the employee. Creates the account
 * through the usual provisioning (EMPLOYEE self-service role, INVITED status,
 * invite token), which refuses an email already used by another account.
 * Returns null when nothing was created: Board member, still no email, or the
 * person already has an account (that path syncs the email instead).
 */
export async function grantEmployeeSignInIfEmailAdded(
  employeeId: string,
  db: DbClient = prisma,
): Promise<GrantedEmployeeSignIn | null> {
  const employee = await db.employee.findUnique({
    where: { id: employeeId },
    select: {
      workforceCategory: true,
      personalEmail: true,
      user: { select: { id: true } },
    },
  });

  if (!employee) {
    throw new Error("We couldn't find this employee. Their record may have been deleted — refresh the page.");
  }

  const plan = planEmployeeSignIn({
    workforceCategory: employee.workforceCategory,
    personalEmail: employee.personalEmail,
    hasUser: Boolean(employee.user),
  });

  if (plan !== "create") {
    return null;
  }

  const provisioned = await provisionEmployeeUser(employeeId, db);

  if (
    !provisioned.created ||
    !("inviteToken" in provisioned) ||
    !provisioned.inviteToken ||
    !provisioned.firstName
  ) {
    return null;
  }

  return {
    userId: provisioned.userId,
    email: provisioned.email,
    firstName: provisioned.firstName,
    rawToken: provisioned.inviteToken,
  };
}

import Link from "next/link";
import { KeyRound, UserX } from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { prisma } from "@/lib/prisma";
import { isBoardMember } from "@/src/modules/hr/lib/staff-only";
import { NO_SIGN_IN_NOTE } from "@/src/modules/hr/lib/employee-sign-in";
import { resolveSmtpConfiguration } from "@/src/modules/notifications/services/smtp-config";

/**
 * HR-only note on a person's record about their sign-in:
 * - no account (added without an email): how to give them one;
 * - account created but never used: how they get their first sign-in, by
 *   email invite when email is set up, otherwise a temporary password set
 *   by an administrator (Administration → Access → user → Reset password, with
 *   "Require password change on next login").
 */
export async function EmployeeSignInNotice({
  employeeId,
  workforceCategory,
  userId,
  organizationId,
}: {
  employeeId: string;
  workforceCategory: string;
  userId: string | null;
  organizationId: string | null;
}) {
  if (isBoardMember(workforceCategory)) {
    return null;
  }

  if (!userId) {
    return (
      <Alert data-testid="no-sign-in-note">
        <UserX aria-hidden />
        <AlertTitle>{NO_SIGN_IN_NOTE}</AlertTitle>
        <AlertDescription>
          Their record, contracts, leave, payroll and payslips work as normal,
          and HR can act for them (for example, enter leave). Self-service
          doesn&apos;t apply until they can sign in.{" "}
          <Link
            href={`/people/employees/${employeeId}/edit`}
            className="font-medium underline underline-offset-2"
          >
            Add an email
          </Link>
        </AlertDescription>
      </Alert>
    );
  }

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      email: true,
      status: true,
      lastLoginAt: true,
      passwordHash: true,
    },
  });

  // Only an invited account that has never been used needs help here.
  if (!user || user.status !== "INVITED" || user.lastLoginAt) {
    return null;
  }

  const smtp = await resolveSmtpConfiguration(organizationId).catch(() => null);
  const emailReady = Boolean(smtp?.enabled && smtp.host);
  const accessHref = `/administration/access/users/${userId}/edit`;

  return (
    <Alert data-testid="first-sign-in-note">
      <KeyRound aria-hidden />
      <AlertTitle>Sign-in created: waiting for their first sign-in</AlertTitle>
      <AlertDescription>
        {user.passwordHash ? (
          <>
            A temporary password has been set for {user.email}. Give it to
            them in person; they choose their own at first sign-in.
          </>
        ) : emailReady ? (
          <>
            An invite link was emailed to {user.email} to choose a password
            (it expires after 72 hours). To send a new one, an administrator
            opens{" "}
            <Link href={accessHref} className="font-medium underline underline-offset-2">
              Administration → Access
            </Link>{" "}
            and uses &ldquo;Resend set-up link&rdquo;.
          </>
        ) : (
          <>
            Email isn&apos;t set up yet, so their invite can&apos;t reach{" "}
            {user.email}.
            To give them their first sign-in, an administrator opens{" "}
            <Link href={accessHref} className="font-medium underline underline-offset-2">
              Administration → Access
            </Link>
            , enters a temporary password under &ldquo;Reset password&rdquo;
            with &ldquo;Require password change on next login&rdquo; ticked,
            and gives it to them in person. They
            sign in with {user.email} and choose their own password.
          </>
        )}
      </AlertDescription>
    </Alert>
  );
}

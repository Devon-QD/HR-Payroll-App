"use server";

import { redirect, unstable_rethrow } from "next/navigation";
import { revalidatePath } from "next/cache";

import { UserAuthTokenPurpose } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import {
  EmployeeLoginEmailConflictError,
  syncEmployeeUserLoginEmail,
} from "@/src/modules/auth/services/provision-employee-user";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { redactIdentityForAudit } from "@/src/modules/hr/lib/redact-identity";
import { sendAccountLinkEmail } from "@/src/modules/auth/services/auth-tokens";
import { syncHireAccessRoles } from "@/src/modules/hr/services/sync-hire-access-roles";
import {
  grantEmployeeSignInIfEmailAdded,
  type GrantedEmployeeSignIn,
} from "@/src/modules/hr/services/grant-employee-sign-in";
import { alertBoardAssetReturnsAfterChange } from "@/src/modules/assets/services/notify-board-asset-returns";
import {
  describeEmergencyContacts,
  primaryEmergencyColumns,
  resolveEmergencyContacts,
} from "@/src/modules/hr/lib/emergency-contacts";
import {
  EMERGENCY_CONTACTS_SELECT,
  replaceEmergencyContacts,
} from "@/src/modules/hr/services/emergency-contacts";
import {
  mapEmployeeWriteError,
  nullableText,
  textValue,
  validateEmployee,
} from "@/src/modules/hr/services/employee-form-values";

export type EmployeeFormState = {
  status: "idle" | "error" | "conflict";
  message: string;
  fieldErrors?: Record<string, string>;
};

export async function updateEmployee(
  _previousState: EmployeeFormState,
  formData: FormData,
): Promise<EmployeeFormState> {
  const actor = await requireActor("people.manage");

  if (!actor.ok) {
    return {
      status: "error",
      message: actor.message,
    };
  }

  const id = textValue(formData, "id");
  const submittedUpdatedAt = textValue(formData, "updatedAt");
  const validation = validateEmployee(formData);

  if (!id || !submittedUpdatedAt) {
    return {
      status: "error",
      message: "The employee record is incomplete.",
    };
  }

  if (!validation.valid) {
    return {
      status: "error",
      message: "Some details need attention. Check the highlighted boxes and try again.",
      fieldErrors: validation.fieldErrors,
    };
  }

  const organizationId = await getSessionOrganizationId();
  if (!organizationId) {
    return {
      status: "error",
      message: "We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more. If it keeps happening, ask an administrator to check your account.",
    };
  }

  const current = await prisma.employee.findFirst({
    where: {
      id,
      organizationId,
    },
    include: { emergencyContacts: EMERGENCY_CONTACTS_SELECT },
  });

  if (!current) {
    return {
      status: "error",
      message: "We couldn't find this employee. Their record may have been deleted — refresh the page.",
    };
  }

  if (current.updatedAt.toISOString() !== submittedUpdatedAt) {
    return {
      status: "conflict",
      message: "This employee was updated elsewhere. Refresh before saving.",
    };
  }

  // Present on edit for full employees; omit key when not in form (board, etc.).
  const leaveWorkflowProfileSubmitted = formData.has("leaveWorkflowProfileId");
  const leaveWorkflowProfileId = leaveWorkflowProfileSubmitted
    ? nullableText(formData, "leaveWorkflowProfileId")
    : undefined;

  if (leaveWorkflowProfileId) {
    const profile = await prisma.leaveWorkflowProfile.findFirst({
      where: {
        id: leaveWorkflowProfileId,
        organizationId,
        isActive: true,
      },
      select: { id: true },
    });
    if (!profile) {
      return {
        status: "error",
        message: "Select an active leave workflow profile.",
        fieldErrors: {
          leaveWorkflowProfileId: "Select an active leave workflow profile.",
        },
      };
    }
  }

  try {
    const metadata = await getAuditRequestMetadata(formData);

    // Mutable holder: TS doesn't track assignments made inside the callback.
    const grantHolder: { current: GrantedEmployeeSignIn | null } = {
      current: null,
    };

    const result = await prisma.$transaction(async (transaction) => {
      const updateResult = await transaction.employee.updateMany({
        where: {
          id,
          organizationId,
          updatedAt: current.updatedAt,
        },
        data: {
          firstName: validation.values.firstName,
          middleName: validation.values.middleName,
          lastName: validation.values.lastName,
          preferredName: validation.values.preferredName,
          workEmail: validation.values.workEmail,
          personalEmail: validation.values.personalEmail,
          phone: validation.values.phone,
          address: validation.values.address,
          ...(validation.values.emergencyContactsSubmitted
            ? primaryEmergencyColumns(validation.values.emergencyContacts)
            : {}),
          dateOfBirth: validation.values.dateOfBirth,
          nisNumber: validation.values.nisNumber,
          birNumber: validation.values.birNumber,
          idType: validation.values.idType,
          idNumber: validation.values.idNumber,
          workforceCategory: validation.values.workforceCategory,
          employmentStatus: validation.values.employmentStatus,
          employmentType: validation.values.employmentType,
          hireDate: validation.values.hireDate!,
          terminationDate: validation.values.terminationDate,
          ...(leaveWorkflowProfileSubmitted
            ? { leaveWorkflowProfileId: leaveWorkflowProfileId ?? null }
            : {}),
        },
      });

      if (updateResult.count !== 1) {
        return false;
      }

      if (validation.values.emergencyContactsSubmitted) {
        await replaceEmergencyContacts(transaction, id, validation.values.emergencyContacts);
      }

      const updated = await transaction.employee.findUniqueOrThrow({
        where: {
          id,
        },
      });

      const linkedUser = await transaction.user.findFirst({
        where: {
          employeeId: id,
        },
        select: {
          id: true,
        },
      });

      const loginEmail = linkedUser
        ? (await syncEmployeeUserLoginEmail(linkedUser.id, id, transaction))
            .email
        : null;

      // Added without an email and HR has now added one: create the sign-in.
      const granted = linkedUser
        ? null
        : await grantEmployeeSignInIfEmailAdded(id, transaction);

      if (granted) {
        grantHolder.current = granted;
        await recordAuditEvent(transaction, {
          userId: actor.actor.userId,
          organizationId: current.organizationId,
          moduleKey: "hr",
          action: "GRANT_SIGN_IN",
          entityType: "Employee",
          entityId: updated.id,
          description: `Created a sign-in for ${updated.employeeNumber} — ${updated.firstName} ${updated.lastName} (${granted.email}) after their email was added.`,
          newValues: {
            userId: granted.userId,
            loginEmail: granted.email,
          },
          ...metadata,
        });
      }

      await recordAuditEvent(transaction, {
        userId: actor.actor.userId,
        organizationId: current.organizationId,
        moduleKey: "hr",
        action: "UPDATE",
        entityType: "Employee",
        entityId: updated.id,
        description: `Updated employee ${updated.employeeNumber} — ${updated.firstName} ${updated.lastName}.`,
        oldValues: {
          firstName: current.firstName,
          middleName: current.middleName,
          lastName: current.lastName,
          preferredName: current.preferredName,
          workEmail: current.workEmail,
          personalEmail: current.personalEmail,
          phone: current.phone,
          address: current.address,
          emergencyContacts: describeEmergencyContacts(
            resolveEmergencyContacts({ ...current, contacts: current.emergencyContacts }),
          ),
          dateOfBirth: current.dateOfBirth,
          nisNumber: redactIdentityForAudit(current.nisNumber),
          birNumber: redactIdentityForAudit(current.birNumber),
          idType: current.idType,
          idNumber: redactIdentityForAudit(current.idNumber),
          workforceCategory: current.workforceCategory,
          employmentStatus: current.employmentStatus,
          employmentType: current.employmentType,
          hireDate: current.hireDate,
          terminationDate: current.terminationDate,
          departmentId: current.departmentId,
          positionId: current.positionId,
          leaveWorkflowProfileId: current.leaveWorkflowProfileId,
        },
        newValues: {
          firstName: updated.firstName,
          middleName: updated.middleName,
          lastName: updated.lastName,
          preferredName: updated.preferredName,
          workEmail: updated.workEmail,
          personalEmail: updated.personalEmail,
          phone: updated.phone,
          address: updated.address,
          emergencyContacts: validation.values.emergencyContactsSubmitted
            ? describeEmergencyContacts(validation.values.emergencyContacts)
            : describeEmergencyContacts(
                resolveEmergencyContacts({ ...current, contacts: current.emergencyContacts }),
              ),
          dateOfBirth: updated.dateOfBirth,
          nisNumber: redactIdentityForAudit(updated.nisNumber),
          birNumber: redactIdentityForAudit(updated.birNumber),
          idType: updated.idType,
          idNumber: redactIdentityForAudit(updated.idNumber),
          workforceCategory: updated.workforceCategory,
          employmentStatus: updated.employmentStatus,
          employmentType: updated.employmentType,
          hireDate: updated.hireDate,
          terminationDate: updated.terminationDate,
          departmentId: updated.departmentId,
          positionId: updated.positionId,
          leaveWorkflowProfileId: updated.leaveWorkflowProfileId,
          loginEmail: loginEmail ?? grantHolder.current?.email ?? null,
        },
        ...metadata,
      });

      return true;
    });

    if (!result) {
      return {
        status: "conflict",
        message: "This employee changed while being saved. Refresh the page.",
      };
    }

    // A Board member marked as left (or past their term) who still holds
    // assets: alert the Asset Officer. No-op for staff.
    await alertBoardAssetReturnsAfterChange(id);

    if (grantHolder.current) {
      // Roles from their position, then the invite (post-commit, like hire).
      await syncHireAccessRoles(id);
      await sendAccountLinkEmail({
        ...grantHolder.current,
        purpose: UserAuthTokenPurpose.INVITE,
      }).catch((error: unknown) => {
        console.error("Employee invite email failed:", error);
      });
    }

    revalidatePath("/people");
    revalidatePath(`/people/employees/${id}`);
    redirect(`/people/employees/${id}`);
  } catch (error: unknown) {
    unstable_rethrow(error);

    console.error("Unable to update employee:", error);

    if (
      error instanceof EmployeeLoginEmailConflictError ||
      (error instanceof Error &&
        /personal email is required|employee login email|already linked to another employee|already belongs to an existing user/i.test(
          error.message,
        ))
    ) {
      const message = mapEmployeeWriteError(
        error,
        "The employee login email could not be updated.",
      );

      return {
        status: "error",
        message,
        fieldErrors: {
          personalEmail: message,
        },
      };
    }

    return {
      status: "error",
      message: mapEmployeeWriteError(
        error,
        "The employee record could not be updated.",
      ),
    };
  }
}

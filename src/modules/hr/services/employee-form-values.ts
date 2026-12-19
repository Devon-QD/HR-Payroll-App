import { EmployeeIdType, EmploymentStatus, EmploymentType, Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import {
  emergencyContactRowsFromForm,
  primaryEmergencyColumns,
  validateEmergencyContacts,
  type EmergencyContact,
} from "@/src/modules/hr/lib/emergency-contacts";
import { parseWorkforceCategory, WorkforceCategory } from "@/src/modules/hr/lib/workforce-category";

/** Reading and checking the employee form, for adding, rehiring and editing. */
export function mapEmployeeWriteError(error: unknown, fallback: string): string {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === "P2002") {
      const target = error.meta?.target;
      const targets = Array.isArray(target)
        ? target.map(String)
        : typeof target === "string"
          ? [target]
          : [];

      if (targets.some((value) => value.includes("employeeNumber"))) {
        return "That employee number is already in use. Advance or reset the EMPLOYEE numbering sequence, then try again.";
      }

      return "An employee with these details already exists.";
    }

    if (error.code === "P2003") {
      return "The selected department or position is invalid.";
    }
  }

  if (error instanceof Prisma.PrismaClientValidationError) {
    if (/unknown argument/i.test(error.message)) {
      return "The app is out of sync with the database schema. Restart the development server and try again.";
    }

    return "The employee details failed validation. Review the form and try again.";
  }

  if (
    error instanceof Error &&
    (error.message.includes("EMPLOYEE numbering sequence") ||
      error.message.includes("user account") ||
      error.message.includes("Your sign-in has ended") ||
      error.message.includes("personal email") ||
      error.message.includes("EMPLOYEE self-service role"))
  ) {
    return error.message;
  }

  return fallback;
}

export function textValue(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

export function nullableText(formData: FormData, key: string): string | null {
  const value = textValue(formData, key);
  return value.length > 0 ? value : null;
}

export function parseDate(value: string): Date | null {
  if (!value) {
    return null;
  }

  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function validateEmployee(formData: FormData) {
  const firstName = textValue(formData, "firstName");
  const lastName = textValue(formData, "lastName");
  const workforceCategoryValue = textValue(formData, "workforceCategory");
  const workforceCategory =
    parseWorkforceCategory(workforceCategoryValue) ??
    WorkforceCategory.EMPLOYEE;
  const employmentTypeValue = textValue(formData, "employmentType");
  const employmentStatusValue = textValue(formData, "employmentStatus");
  const hireDate = parseDate(textValue(formData, "hireDate"));
  const terminationDate = parseDate(textValue(formData, "terminationDate"));
  const dateOfBirthValue = textValue(formData, "dateOfBirth");
  const dateOfBirth = parseDate(dateOfBirthValue);
  const workEmail = nullableText(formData, "workEmail");
  const personalEmail = nullableText(formData, "personalEmail");
  const nisNumber = nullableText(formData, "nisNumber");
  const birNumber = nullableText(formData, "birNumber");
  const idNumber = nullableText(formData, "idNumber");
  const idTypeValue = textValue(formData, "idType");
  const idType =
    idTypeValue &&
    Object.values(EmployeeIdType).includes(idTypeValue as EmployeeIdType)
      ? (idTypeValue as EmployeeIdType)
      : null;

  const fieldErrors: Record<string, string> = {};

  const emergency = validateEmergencyContacts(emergencyContactRowsFromForm(formData));
  const emergencyContacts: EmergencyContact[] = emergency.ok ? emergency.contacts : [];
  if (!emergency.ok) {
    Object.assign(fieldErrors, emergency.fieldErrors);
    fieldErrors.emergencyContacts = emergency.message;
  }

  if (firstName.length < 2) {
    fieldErrors.firstName = "First name must contain at least two characters.";
  }

  if (lastName.length < 2) {
    fieldErrors.lastName = "Last name must contain at least two characters.";
  }

  if (
    workforceCategoryValue &&
    !parseWorkforceCategory(workforceCategoryValue)
  ) {
    fieldErrors.workforceCategory = "Select a valid workforce category.";
  }

  if (
    !Object.values(EmploymentType).includes(
      employmentTypeValue as EmploymentType,
    )
  ) {
    fieldErrors.employmentType = "Select a valid employment type.";
  }

  if (
    !Object.values(EmploymentStatus).includes(
      employmentStatusValue as EmploymentStatus,
    )
  ) {
    fieldErrors.employmentStatus = "Select a valid employment status.";
  }

  if (!hireDate) {
    fieldErrors.hireDate = "Enter a valid hire date.";
  }

  if (dateOfBirthValue && !dateOfBirth) {
    fieldErrors.dateOfBirth = "Enter a valid date of birth.";
  }

  if (dateOfBirth && dateOfBirth > new Date()) {
    fieldErrors.dateOfBirth = "Date of birth cannot be in the future.";
  }

  if (terminationDate && hireDate && terminationDate < hireDate) {
    fieldErrors.terminationDate =
      "Termination date cannot be before the hire date.";
  }

  const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  if (workEmail && !emailPattern.test(workEmail)) {
    fieldErrors.workEmail = "Enter a valid work email address.";
  }

  // Optional (owner decision, 4 Dec 2026): a person may be added without an
  // email. They get a sign-in once HR adds one.
  if (personalEmail && !emailPattern.test(personalEmail)) {
    fieldErrors.personalEmail = "Enter a valid personal email address.";
  }

  if (idTypeValue && !idType) {
    fieldErrors.idType = "Select a valid ID type.";
  }

  if (idNumber && !idType) {
    fieldErrors.idType = "Select an ID type when an ID number is provided.";
  }

  if (idType && !idNumber) {
    fieldErrors.idNumber = "Enter an ID number when an ID type is selected.";
  }

  return {
    valid: Object.keys(fieldErrors).length === 0,
    fieldErrors,
    values: {
      firstName,
      middleName: nullableText(formData, "middleName"),
      lastName,
      preferredName: nullableText(formData, "preferredName"),
      workEmail,
      personalEmail,
      phone: nullableText(formData, "phone"),
      address: nullableText(formData, "address"),
      emergencyContacts,
      /** False when the form had no contact inputs: leave saved contacts alone. */
      emergencyContactsSubmitted: formData.has("emergencyContactName") || formData.has("emergencyContactPhone"),
      ...primaryEmergencyColumns(emergencyContacts),
      dateOfBirth,
      nisNumber,
      birNumber,
      idType,
      idNumber,
      workforceCategory,
      employmentType: employmentTypeValue as EmploymentType,
      employmentStatus: employmentStatusValue as EmploymentStatus,
      hireDate,
      terminationDate,
      departmentId: nullableText(formData, "departmentId"),
      positionId: nullableText(formData, "positionId"),
    },
  };
}

export async function validateStructureSelection(
  organizationId: string,
  departmentId: string | null,
  positionId: string | null,
): Promise<string | null> {
  if (positionId && !departmentId) {
    return "A department must be selected for the position.";
  }

  if (!departmentId) {
    return null;
  }

  const department = await prisma.department.findFirst({
    where: {
      id: departmentId,
      organizationId,
      isActive: true,
    },
    select: {
      id: true,
    },
  });

  if (!department) {
    return "The selected department is invalid or inactive.";
  }

  if (positionId) {
    const position = await prisma.position.findFirst({
      where: {
        id: positionId,
        departmentId,
        isActive: true,
      },
      select: {
        id: true,
      },
    });

    if (!position) {
      return "The selected position does not belong to the department.";
    }
  }

  return null;
}

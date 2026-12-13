import { confirmedProbationSelect } from "@/src/modules/hr/lib/probation-decision-where";
import { prisma } from "@/lib/prisma";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import {
  attachedJobDescriptionTitle,
  currentActiveJobDescriptionTitleSelect,
  resolveEmployeePositionTitle,
} from "@/src/modules/hr/lib/employee-position";
import {
  reconcileEmploymentContractsForEmployee,
  liveEmploymentContractWhere,
} from "@/src/modules/hr/services/expire-ended-employment-contracts";
import {
  resolveEmergencyContacts,
  type EmergencyContact,
} from "@/src/modules/hr/lib/emergency-contacts";
import { EMERGENCY_CONTACTS_SELECT } from "@/src/modules/hr/services/emergency-contacts";

export type EmployeeFormDepartment = {
  id: string;
  name: string;
  positions: {
    id: string;
    title: string;
  }[];
};

export type EmployeeFormRecord = {
  id: string;
  employeeNumber: string;
  firstName: string;
  middleName: string | null;
  lastName: string;
  preferredName: string | null;
  workEmail: string | null;
  personalEmail: string | null;
  phone: string | null;
  address: string | null;
  emergencyContactName: string | null;
  emergencyContactPhone: string | null;
  emergencyContactRelationship: string | null;
  /** All emergency contacts, primary first. */
  emergencyContacts: EmergencyContact[];
  dateOfBirth: string | null;
  nisNumber: string | null;
  birNumber: string | null;
  idType: string | null;
  idNumber: string | null;
  workforceCategory: string;
  employmentStatus: string;
  employmentType: string;
  hireDate: string;
  terminationDate: string | null;
  departmentId: string | null;
  positionId: string | null;
  leaveWorkflowProfileId: string | null;
  leaveWorkflowProfileName: string | null;
  positionDefaultLeaveWorkflowProfileName: string | null;
  isArchived: boolean;
  updatedAt: string;
  /** Has a sign-in account. Absent where the loader doesn't say. */
  hasSignIn?: boolean;
};

export async function getEmployeeFormOptions(): Promise<
  EmployeeFormDepartment[]
> {
  const sessionOrganizationId = await getSessionOrganizationId();
  const organization = sessionOrganizationId
    ? { id: sessionOrganizationId }
    : null;

  if (!organization) {
    return [];
  }

  return prisma.department.findMany({
    where: {
      organizationId: organization.id,
      isActive: true,
    },
    orderBy: {
      name: "asc",
    },
    select: {
      id: true,
      name: true,
      positions: {
        where: {
          isActive: true,
        },
        orderBy: {
          title: "asc",
        },
        select: {
          id: true,
          title: true,
        },
      },
    },
  });
}

export async function getEmployeeById(
  id: string,
): Promise<EmployeeFormRecord | null> {
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) {
    return null;
  }

  // board-allowed: one record by id (the HR record redirects Board members to payroll)
  const employee = await prisma.employee.findFirst({
    where: {
      id,
      organizationId,
    },
    select: {
      id: true,
      employeeNumber: true,
      firstName: true,
      middleName: true,
      lastName: true,
      preferredName: true,
      workEmail: true,
      personalEmail: true,
      phone: true,
      address: true,
      emergencyContactName: true,
      emergencyContactPhone: true,
      emergencyContactRelationship: true,
      emergencyContacts: EMERGENCY_CONTACTS_SELECT,
      dateOfBirth: true,
      nisNumber: true,
      birNumber: true,
      idType: true,
      idNumber: true,
      workforceCategory: true,
      employmentStatus: true,
      employmentType: true,
      hireDate: true,
      terminationDate: true,
      departmentId: true,
      positionId: true,
      leaveWorkflowProfileId: true,
      leaveWorkflowProfile: {
        select: { name: true },
      },
      position: {
        select: {
          defaultLeaveWorkflowProfile: {
            select: { name: true, isActive: true },
          },
        },
      },
      isArchived: true,
      updatedAt: true,
      user: { select: { id: true } },
    },
  });

  if (!employee) {
    return null;
  }

  const positionDefault = employee.position?.defaultLeaveWorkflowProfile;

  return {
    id: employee.id,
    employeeNumber: employee.employeeNumber,
    firstName: employee.firstName,
    middleName: employee.middleName,
    lastName: employee.lastName,
    preferredName: employee.preferredName,
    workEmail: employee.workEmail,
    personalEmail: employee.personalEmail,
    phone: employee.phone,
    address: employee.address,
    emergencyContactName: employee.emergencyContactName,
    emergencyContactPhone: employee.emergencyContactPhone,
    emergencyContactRelationship: employee.emergencyContactRelationship,
    emergencyContacts: resolveEmergencyContacts({ ...employee, contacts: employee.emergencyContacts }),
    dateOfBirth: employee.dateOfBirth?.toISOString().slice(0, 10) ?? null,
    nisNumber: employee.nisNumber,
    birNumber: employee.birNumber,
    idType: employee.idType,
    idNumber: employee.idNumber,
    workforceCategory: employee.workforceCategory,
    employmentStatus: employee.employmentStatus,
    employmentType: employee.employmentType,
    hireDate: employee.hireDate.toISOString().slice(0, 10),
    terminationDate:
      employee.terminationDate?.toISOString().slice(0, 10) ?? null,
    departmentId: employee.departmentId,
    positionId: employee.positionId,
    leaveWorkflowProfileId: employee.leaveWorkflowProfileId,
    leaveWorkflowProfileName: employee.leaveWorkflowProfile?.name ?? null,
    positionDefaultLeaveWorkflowProfileName:
      positionDefault?.isActive ? positionDefault.name : null,
    isArchived: employee.isArchived,
    updatedAt: employee.updatedAt.toISOString(),
    hasSignIn: Boolean(employee.user),
  };
}

export type EmployeeProfileRecord = EmployeeFormRecord & {
  userId: string | null;
  department: {
    id: string;
    name: string;
    code: string | null;
  } | null;
  position: {
    id: string;
    title: string;
    code: string | null;
    description: string | null;
    reportsToPositionId: string | null;
    directReportCount: number;
  } | null;
  currentContract: {
    id: string;
    status: string;
    /** EmploymentContractType, e.g. FIXED_TERM. */
    contractType: string;
    isCurrent: boolean;
    positionTitle: string;
    startDate: string;
    endDate: string | null;
    probationEndDate: string | null;
    probationConfirmedOn: string | null;
    /** Null when it is not known yet. */
    baseSalary: string | null;
    currency: string;
    allowances: {
      id: string;
      categoryName: string;
      amount: string;
      frequency: string;
      isTaxable: boolean;
    }[];
  } | null;
  contractCount: number;
};

export async function getEmployeeProfile(
  id: string,
): Promise<EmployeeProfileRecord | null> {
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) {
    return null;
  }

  await reconcileEmploymentContractsForEmployee(id);

  // board-allowed: one record by id (the HR record redirects Board members to payroll)
  const employee = await prisma.employee.findFirst({
    where: {
      id,
      organizationId,
    },
    select: {
      id: true,
      employeeNumber: true,
      firstName: true,
      middleName: true,
      lastName: true,
      preferredName: true,
      workEmail: true,
      personalEmail: true,
      phone: true,
      address: true,
      emergencyContactName: true,
      emergencyContactPhone: true,
      emergencyContactRelationship: true,
      emergencyContacts: EMERGENCY_CONTACTS_SELECT,
      dateOfBirth: true,
      nisNumber: true,
      birNumber: true,
      idType: true,
      idNumber: true,
      workforceCategory: true,
      employmentStatus: true,
      employmentType: true,
      hireDate: true,
      terminationDate: true,
      departmentId: true,
      positionId: true,
      leaveWorkflowProfileId: true,
      leaveWorkflowProfile: {
        select: {
          id: true,
          name: true,
          isActive: true,
        },
      },
      isArchived: true,
      updatedAt: true,
      user: {
        select: {
          id: true,
        },
      },
      department: {
        select: {
          id: true,
          name: true,
          code: true,
        },
      },
      position: {
        select: {
          id: true,
          title: true,
          code: true,
          description: true,
          reportsToPositionId: true,
          jobDescriptions: currentActiveJobDescriptionTitleSelect,
          defaultLeaveWorkflowProfile: {
            select: {
              id: true,
              name: true,
              isActive: true,
            },
          },
          _count: {
            select: {
              directReports: true,
            },
          },
        },
      },
      assignments: {
        where: {
          isCurrent: true,
        },
        take: 1,
        select: {
          jobDescription: {
            select: {
              title: true,
            },
          },
          position: {
            select: {
              title: true,
            },
          },
        },
      },
      contracts: {
        where: liveEmploymentContractWhere,
        take: 1,
        orderBy: {
          startDate: "desc",
        },
        select: {
          id: true,
          status: true,
          contractType: true,
          jobTitle: true,
          jobDescription: {
            select: {
              title: true,
            },
          },
          startDate: true,
          endDate: true,
          probationEndDate: true,
          probationDecisions: confirmedProbationSelect,
          baseSalary: true,
          currency: true,
          isCurrent: true,
          allowances: {
            orderBy: { category: { name: "asc" } },
            select: {
              id: true,
              amount: true,
              frequency: true,
              isTaxable: true,
              category: {
                select: { name: true },
              },
            },
          },
        },
      },
      _count: {
        select: {
          contracts: true,
        },
      },
    },
  });

  if (!employee) {
    return null;
  }

  const currentContract = employee.contracts[0] ?? null;

  return {
    id: employee.id,
    employeeNumber: employee.employeeNumber,
    firstName: employee.firstName,
    middleName: employee.middleName,
    lastName: employee.lastName,
    preferredName: employee.preferredName,
    workEmail: employee.workEmail,
    personalEmail: employee.personalEmail,
    phone: employee.phone,
    address: employee.address,
    emergencyContactName: employee.emergencyContactName,
    emergencyContactPhone: employee.emergencyContactPhone,
    emergencyContactRelationship: employee.emergencyContactRelationship,
    emergencyContacts: resolveEmergencyContacts({ ...employee, contacts: employee.emergencyContacts }),
    dateOfBirth: employee.dateOfBirth?.toISOString().slice(0, 10) ?? null,
    nisNumber: employee.nisNumber,
    birNumber: employee.birNumber,
    idType: employee.idType,
    idNumber: employee.idNumber,
    workforceCategory: employee.workforceCategory,
    employmentStatus: employee.employmentStatus,
    employmentType: employee.employmentType,
    hireDate: employee.hireDate.toISOString().slice(0, 10),
    terminationDate:
      employee.terminationDate?.toISOString().slice(0, 10) ?? null,
    departmentId: employee.departmentId,
    positionId: employee.positionId,
    leaveWorkflowProfileId: employee.leaveWorkflowProfileId,
    leaveWorkflowProfileName:
      employee.leaveWorkflowProfile?.isActive
        ? employee.leaveWorkflowProfile.name
        : employee.leaveWorkflowProfile
          ? `${employee.leaveWorkflowProfile.name} (inactive)`
          : null,
    positionDefaultLeaveWorkflowProfileName:
      employee.position?.defaultLeaveWorkflowProfile?.isActive
        ? employee.position.defaultLeaveWorkflowProfile.name
        : null,
    isArchived: employee.isArchived,
    updatedAt: employee.updatedAt.toISOString(),
    userId: employee.user?.id ?? null,
    department: employee.department,
    position: employee.position
      ? {
          id: employee.position.id,
          title:
            resolveEmployeePositionTitle({
              jobDescriptionTitle: attachedJobDescriptionTitle({
                contractTitle: currentContract?.jobDescription?.title,
                assignmentTitle: employee.assignments[0]?.jobDescription?.title,
                positionTitle: employee.position.jobDescriptions[0]?.title,
              }),
              assignmentPositionTitle: employee.assignments[0]?.position?.title,
              positionTitle: employee.position.title,
              contractJobTitle: currentContract?.jobTitle,
            }) ?? employee.position.title,
          code: employee.position.code,
          description: employee.position.description,
          reportsToPositionId: employee.position.reportsToPositionId,
          directReportCount: employee.position._count.directReports,
        }
      : null,
    currentContract: currentContract
      ? {
          id: currentContract.id,
          status: currentContract.status,
          contractType: currentContract.contractType,
          isCurrent: currentContract.isCurrent,
          positionTitle:
            resolveEmployeePositionTitle({
              jobDescriptionTitle: attachedJobDescriptionTitle({
                contractTitle: currentContract.jobDescription?.title,
                assignmentTitle: employee.assignments[0]?.jobDescription?.title,
                positionTitle: employee.position?.jobDescriptions[0]?.title,
              }),
              assignmentPositionTitle:
                employee.assignments[0]?.position?.title,
              positionTitle: employee.position?.title,
              contractJobTitle: currentContract.jobTitle,
            }) ?? currentContract.jobTitle,
          startDate: currentContract.startDate.toISOString().slice(0, 10),
          endDate: currentContract.endDate?.toISOString().slice(0, 10) ?? null,
          probationEndDate:
            currentContract.probationEndDate?.toISOString().slice(0, 10) ??
            null,
          probationConfirmedOn:
            currentContract.probationDecisions[0]?.decidedOn.toISOString().slice(0, 10) ?? null,
          baseSalary: currentContract.baseSalary?.toString() ?? null,
          currency: currentContract.currency,
          allowances: currentContract.allowances.map((allowance) => ({
            id: allowance.id,
            categoryName: allowance.category.name,
            amount: allowance.amount.toString(),
            frequency: allowance.frequency,
            isTaxable: allowance.isTaxable,
          })),
        }
      : null,
    contractCount: employee._count.contracts,
  };
}

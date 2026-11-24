import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getOrganizationProfile } from "@/src/modules/admin/data/get-organization-profile";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import {
  jobDescriptionHasDocumentBody,
  resolveLiveContractJobDescriptionDocument,
} from "@/src/modules/hr/lib/attached-job-description";
import { hydrateStubJobDescriptions } from "@/src/modules/hr/lib/hydrate-stub-job-descriptions";
import { jobDescriptionTitlesMatch } from "@/src/modules/hr/lib/match-job-description-position";
import {
  reconcileEmploymentContractsForEmployee,
  liveEmploymentContractWhere,
} from "@/src/modules/hr/services/expire-ended-employment-contracts";
import {
  applyLiveReportingLines,
  buildJobDescriptionDocument,
  type JobDescriptionDocumentModel,
} from "@/src/modules/hr/lib/job-description-document";

const jobDescriptionNarrativeSelect = {
  title: true,
  summary: true,
  positionPurpose: true,
  reportsTo: true,
  supervisoryResponsibility: true,
  subDepartment: true,
  headOfDepartment: true,
  qualifications: true,
  requiredExperience: true,
  workingConditions: true,
  decisionMakingAuthority: true,
  knowledgeSkillsAbilities: true,
  confidentiality: true,
  revisionsNote: true,
} as const;

const employeeJobDescriptionSelect = {
  id: true,
  positionId: true,
  versionNumber: true,
  ...jobDescriptionNarrativeSelect,
  effectiveFrom: true,
  effectiveUntil: true,
  position: {
    select: {
      id: true,
      title: true,
      department: {
        select: {
          name: true,
        },
      },
    },
  },
  criteria: {
    where: {
      isActive: true,
    },
    orderBy: [
      {
        sortOrder: "asc" as const,
      },
      {
        createdAt: "asc" as const,
      },
    ],
    select: {
      id: true,
      criterionType: true,
      title: true,
      description: true,
      measurement: true,
      weight: true,
      sortOrder: true,
    },
  },
} satisfies Prisma.PositionJobDescriptionSelect;

export type JobDescriptionCriterionRecord = {
  id: string;
  criterionType: string;
  title: string;
  description: string | null;
  measurement: string | null;
  weight: string;
  sortOrder: number;
  isActive: boolean;
};

export type JobDescriptionRecord = {
  id: string;
  positionId: string;
  versionNumber: number;
  title: string;
  summary: string | null;
  positionPurpose: string | null;
  reportsTo: string | null;
  supervisoryResponsibility: string | null;
  subDepartment: string | null;
  headOfDepartment: string | null;
  qualifications: string | null;
  requiredExperience: string | null;
  workingConditions: string | null;
  decisionMakingAuthority: string | null;
  knowledgeSkillsAbilities: string | null;
  confidentiality: string | null;
  revisionsNote: string | null;
  status: string;
  effectiveFrom: string;
  effectiveUntil: string | null;
  isCurrent: boolean;
  updatedAt: string;
  criteria: JobDescriptionCriterionRecord[];
};

export type JobDescriptionPositionSummary = {
  id: string;
  title: string;
  code: string | null;
  department: {
    id: string;
    name: string;
  };
};

export type JobDescriptionOrgPositionOption = {
  id: string;
  title: string;
  code: string | null;
  departmentId: string;
  departmentName: string;
  reportsToPositionId: string | null;
  currentHolderNames: string[];
  isActive: boolean;
};

export type JobDescriptionOrgOptions = {
  departments: {
    id: string;
    name: string;
  }[];
  positions: JobDescriptionOrgPositionOption[];
};

export type JobDescriptionPositionOrg = JobDescriptionPositionSummary & {
  subDepartmentId: string | null;
  reportsToPositionId: string | null;
  headOfDepartmentPositionId: string | null;
  supervisedPositionIds: string[];
  updatedAt: string;
};

export type PositionJobDescriptionData = {
  position: JobDescriptionPositionOrg;
  orgOptions: JobDescriptionOrgOptions;
  jobDescriptions: JobDescriptionRecord[];
};

async function getJobDescriptionOrgOptions(
  organizationId: string,
): Promise<JobDescriptionOrgOptions> {
  const [departments, positions] = await Promise.all([
    prisma.department.findMany({
      where: {
        organizationId,
      },
      orderBy: [
        {
          isActive: "desc",
        },
        {
          name: "asc",
        },
      ],
      select: {
        id: true,
        name: true,
      },
    }),
    prisma.position.findMany({
      where: {
        department: {
          organizationId,
        },
      },
      orderBy: [
        {
          department: {
            name: "asc",
          },
        },
        {
          title: "asc",
        },
      ],
      select: {
        id: true,
        title: true,
        code: true,
        departmentId: true,
        reportsToPositionId: true,
        isActive: true,
        department: {
          select: {
            name: true,
          },
        },
        assignments: {
          where: {
            isCurrent: true,
          },
          select: {
            employee: {
              select: {
                firstName: true,
                lastName: true,
              },
            },
          },
        },
      },
    }),
  ]);

  return {
    departments,
    positions: positions.map((position) => ({
      id: position.id,
      title: position.title,
      code: position.code,
      departmentId: position.departmentId,
      departmentName: position.department.name,
      reportsToPositionId: position.reportsToPositionId,
      currentHolderNames: position.assignments.map(
        (assignment) =>
          `${assignment.employee.firstName} ${assignment.employee.lastName}`,
      ),
      isActive: position.isActive,
    })),
  };
}

export async function getPositionJobDescriptions(
  positionId: string,
): Promise<PositionJobDescriptionData | null> {
  const position = await prisma.position.findUnique({
    where: {
      id: positionId,
    },
    select: {
      id: true,
      title: true,
      code: true,
      departmentId: true,
      subDepartmentId: true,
      reportsToPositionId: true,
      headOfDepartmentPositionId: true,
      updatedAt: true,
      department: {
        select: {
          id: true,
          name: true,
          organizationId: true,
        },
      },
      directReports: {
        where: {
          isActive: true,
        },
        orderBy: {
          title: "asc",
        },
        select: {
          id: true,
        },
      },
      jobDescriptions: {
        orderBy: {
          versionNumber: "desc",
        },
        select: {
          id: true,
          positionId: true,
          versionNumber: true,
          ...jobDescriptionNarrativeSelect,
          status: true,
          effectiveFrom: true,
          effectiveUntil: true,
          isCurrent: true,
          updatedAt: true,
          criteria: {
            orderBy: [
              {
                sortOrder: "asc",
              },
              {
                createdAt: "asc",
              },
            ],
            select: {
              id: true,
              criterionType: true,
              title: true,
              description: true,
              measurement: true,
              weight: true,
              sortOrder: true,
              isActive: true,
            },
          },
        },
      },
    },
  });

  if (!position) {
    return null;
  }

  const orgOptions = await getJobDescriptionOrgOptions(
    position.department.organizationId,
  );

  return {
    position: {
      id: position.id,
      title: position.title,
      code: position.code,
      department: {
        id: position.department.id,
        name: position.department.name,
      },
      subDepartmentId: position.subDepartmentId,
      reportsToPositionId: position.reportsToPositionId,
      headOfDepartmentPositionId: position.headOfDepartmentPositionId,
      supervisedPositionIds: position.directReports.map((report) => report.id),
      updatedAt: position.updatedAt.toISOString(),
    },
    orgOptions,
    jobDescriptions: position.jobDescriptions.map((item) => ({
      ...item,
      status: item.status,
      effectiveFrom: item.effectiveFrom.toISOString().slice(0, 10),
      effectiveUntil: item.effectiveUntil?.toISOString().slice(0, 10) ?? null,
      updatedAt: item.updatedAt.toISOString(),
      criteria: item.criteria.map((criterion) => ({
        ...criterion,
        criterionType: criterion.criterionType,
        weight: criterion.weight.toString(),
      })),
    })),
  };
}

export async function getJobDescriptionById(
  positionId: string,
  jobDescriptionId: string,
): Promise<{
  position: PositionJobDescriptionData["position"];
  orgOptions: JobDescriptionOrgOptions;
  jobDescription: JobDescriptionRecord;
} | null> {
  const data = await getPositionJobDescriptions(positionId);

  if (!data) {
    return null;
  }

  const jobDescription = data.jobDescriptions.find(
    (item) => item.id === jobDescriptionId,
  );

  if (!jobDescription) {
    return null;
  }

  return {
    position: data.position,
    orgOptions: data.orgOptions,
    jobDescription,
  };
}

export async function getEmployeeCurrentJobDescription(employeeId: string) {
  const organization = await prisma.employee.findUnique({
    where: { id: employeeId },
    select: { organizationId: true },
  });

  if (!organization) {
    return null;
  }

  await reconcileEmploymentContractsForEmployee(employeeId);

  await prisma.$transaction((transaction) =>
    hydrateStubJobDescriptions(transaction, organization.organizationId),
  );

  const employee = await prisma.employee.findUnique({
    where: {
      id: employeeId,
    },
    select: {
      id: true,
      organizationId: true,
      employeeNumber: true,
      firstName: true,
      lastName: true,
      position: {
        select: {
          id: true,
          title: true,
          code: true,
          department: {
            select: {
              name: true,
            },
          },
          subDepartment: {
            select: {
              name: true,
            },
          },
          reportsToPosition: {
            select: {
              title: true,
              department: {
                select: {
                  name: true,
                },
              },
            },
          },
          headOfDepartmentPosition: {
            select: {
              title: true,
              department: {
                select: {
                  name: true,
                },
              },
            },
          },
          directReports: {
            where: {
              isActive: true,
            },
            orderBy: {
              title: "asc",
            },
            select: {
              title: true,
            },
          },
        },
      },
      contracts: {
        where: liveEmploymentContractWhere,
        take: 1,
        select: {
          id: true,
          startDate: true,
          endDate: true,
          jobTitle: true,
          jobDescription: {
            select: employeeJobDescriptionSelect,
          },
        },
      },
    },
  });

  if (!employee) {
    return null;
  }

  const currentContract = employee.contracts[0] ?? null;

  if (!currentContract) {
    return {
      employee: {
        id: employee.id,
        employeeNumber: employee.employeeNumber,
        firstName: employee.firstName,
        lastName: employee.lastName,
      },
      position: employee.position
        ? {
            id: employee.position.id,
            title: employee.position.title,
            code: employee.position.code,
            department: employee.position.department.name,
            subDepartmentName: employee.position.subDepartment?.name ?? null,
            reportsToTitle: employee.position.reportsToPosition?.title ?? null,
            reportsToDepartmentName:
              employee.position.reportsToPosition?.department.name ?? null,
            headOfDepartmentTitle:
              employee.position.headOfDepartmentPosition?.title ?? null,
            headOfDepartmentDepartmentName:
              employee.position.headOfDepartmentPosition?.department.name ??
              null,
            directReportTitles: employee.position.directReports.map(
              (report) => report.title,
            ),
          }
        : null,
      jobDescription: null,
      currentContract: null,
    };
  }

  const contractJobDescription = currentContract.jobDescription ?? null;
  let catalogJobDescription: typeof contractJobDescription = null;

  if (!contractJobDescription || !jobDescriptionHasDocumentBody(contractJobDescription)) {
    const titleNeedles = [
      contractJobDescription?.title,
      currentContract.jobTitle,
    ].filter((value): value is string => Boolean(value?.trim()));

    if (titleNeedles.length > 0) {
      const catalog = await prisma.positionJobDescription.findMany({
        where: {
          status: "ACTIVE",
          isCurrent: true,
          position: {
            department: {
              organizationId: employee.organizationId,
            },
          },
        },
        select: employeeJobDescriptionSelect,
      });

      catalogJobDescription =
        catalog
          .filter(
            (item) =>
              jobDescriptionHasDocumentBody(item) &&
              titleNeedles.some((needle) =>
                jobDescriptionTitlesMatch(needle, item.title),
              ),
          )
          .sort((left, right) => right.criteria.length - left.criteria.length)[0] ??
        null;
    }
  }

  const jobDescription = resolveLiveContractJobDescriptionDocument({
    hasLiveContract: true,
    contractJobDescription,
    catalogJobDescription,
    hasBody: jobDescriptionHasDocumentBody,
  });

  return {
    employee: {
      id: employee.id,
      employeeNumber: employee.employeeNumber,
      firstName: employee.firstName,
      lastName: employee.lastName,
    },
    position: employee.position
      ? {
          id: employee.position.id,
          title: employee.position.title,
          code: employee.position.code,
          department: employee.position.department.name,
          subDepartmentName: employee.position.subDepartment?.name ?? null,
          reportsToTitle: employee.position.reportsToPosition?.title ?? null,
          reportsToDepartmentName:
            employee.position.reportsToPosition?.department.name ?? null,
          headOfDepartmentTitle:
            employee.position.headOfDepartmentPosition?.title ?? null,
          headOfDepartmentDepartmentName:
            employee.position.headOfDepartmentPosition?.department.name ??
            null,
          directReportTitles: employee.position.directReports.map(
            (report) => report.title,
          ),
        }
      : null,
    jobDescription: jobDescription
      ? {
          ...jobDescription,
          effectiveFrom: jobDescription.effectiveFrom
            .toISOString()
            .slice(0, 10),
          effectiveUntil:
            jobDescription.effectiveUntil?.toISOString().slice(0, 10) ?? null,
          criteria: jobDescription.criteria.map((criterion) => ({
            ...criterion,
            criterionType: criterion.criterionType,
            weight: criterion.weight.toString(),
          })),
        }
      : null,
    currentContract: {
      id: currentContract.id,
      startDate: currentContract.startDate.toISOString().slice(0, 10),
      endDate: currentContract.endDate?.toISOString().slice(0, 10) ?? null,
      jobDescriptionId: currentContract.jobDescription?.id ?? null,
    },
  };
}

export type AttachableJobDescriptionOption = {
  id: string;
  title: string;
  positionId: string;
  positionTitle: string;
  departmentName: string;
  versionNumber: number;
  hasBody: boolean;
};

export async function getAttachableJobDescriptions(
  includeIds: string[] = [],
): Promise<AttachableJobDescriptionOption[]> {
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) {
    return [];
  }

  const extraIds = [...new Set(includeIds.filter(Boolean))];
  const jobDescriptions = await prisma.positionJobDescription.findMany({
    where: {
      status: "ACTIVE",
      position: {
        department: {
          organizationId,
        },
      },
      OR:
        extraIds.length > 0
          ? [{ isCurrent: true }, { id: { in: extraIds } }]
          : [{ isCurrent: true }],
    },
    orderBy: [
      {
        position: {
          department: {
            name: "asc",
          },
        },
      },
      {
        position: {
          title: "asc",
        },
      },
      {
        versionNumber: "desc",
      },
    ],
    select: {
      id: true,
      title: true,
      versionNumber: true,
      positionId: true,
      summary: true,
      positionPurpose: true,
      qualifications: true,
      workingConditions: true,
      knowledgeSkillsAbilities: true,
      confidentiality: true,
      position: {
        select: {
          title: true,
          department: {
            select: {
              name: true,
            },
          },
        },
      },
      _count: {
        select: {
          criteria: true,
        },
      },
    },
  });

  return jobDescriptions
    .map((jobDescription) => ({
      id: jobDescription.id,
      title: jobDescription.title,
      positionId: jobDescription.positionId,
      positionTitle: jobDescription.position.title,
      departmentName: jobDescription.position.department.name,
      versionNumber: jobDescription.versionNumber,
      hasBody: jobDescriptionHasDocumentBody({
        summary: jobDescription.summary,
        positionPurpose: jobDescription.positionPurpose,
        qualifications: jobDescription.qualifications,
        workingConditions: jobDescription.workingConditions,
        knowledgeSkillsAbilities: jobDescription.knowledgeSkillsAbilities,
        confidentiality: jobDescription.confidentiality,
        criteria: Array.from({ length: jobDescription._count.criteria }),
      }),
    }))
    .filter(
      (item) => item.hasBody || extraIds.includes(item.id),
    );
}

export async function getJobDescriptionCatalog(): Promise<{
  items: AttachableJobDescriptionOption[];
  positionCount: number;
  missingCount: number;
  versionCount: number;
} | null> {
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) {
    return null;
  }

  const [items, positionCount, coveredCount, versionCount] = await Promise.all([
    getAttachableJobDescriptions(),
    prisma.position.count({
      where: {
        isActive: true,
        department: { organizationId },
      },
    }),
    prisma.position.count({
      where: {
        isActive: true,
        department: { organizationId },
        jobDescriptions: {
          some: {
            isCurrent: true,
            status: "ACTIVE",
          },
        },
      },
    }),
    prisma.positionJobDescription.count({
      where: {
        position: {
          department: { organizationId },
        },
      },
    }),
  ]);

  return {
    items,
    positionCount,
    missingCount: Math.max(positionCount - coveredCount, 0),
    versionCount,
  };
}

export type EmployeeCurrentJobDescription = NonNullable<
  Awaited<ReturnType<typeof getEmployeeCurrentJobDescription>>
>;

export async function getEmployeeJobDescriptionDocument(employeeId: string): Promise<{
  data: EmployeeCurrentJobDescription;
  document: JobDescriptionDocumentModel | null;
} | null> {
  const [data, organization] = await Promise.all([
    getEmployeeCurrentJobDescription(employeeId),
    getOrganizationProfile(),
  ]);

  if (!data) {
    return null;
  }

  const jobDescription = data.jobDescription;

  if (!jobDescription) {
    return { data, document: null };
  }

  const livePosition = data.position
    ? {
        positionTitle: data.position.title,
        departmentName: data.position.department,
        subDepartmentName: data.position.subDepartmentName,
        reportsToTitle: data.position.reportsToTitle,
        reportsToDepartmentName: data.position.reportsToDepartmentName,
        headOfDepartmentTitle: data.position.headOfDepartmentTitle,
        headOfDepartmentDepartmentName:
          data.position.headOfDepartmentDepartmentName,
        directReportTitles: data.position.directReportTitles,
      }
    : null;

  return {
    data,
    document: buildJobDescriptionDocument(
      applyLiveReportingLines(
        {
          organizationName: organization?.name ?? "Organisation",
          departmentName:
            livePosition?.departmentName ??
            jobDescription.position?.department.name ??
            "",
          jobTitle: jobDescription.title,
          subDepartment: jobDescription.subDepartment,
          reportsTo: jobDescription.reportsTo,
          headOfDepartment: jobDescription.headOfDepartment,
          supervisoryResponsibility: jobDescription.supervisoryResponsibility,
          summary: jobDescription.summary,
          positionPurpose: jobDescription.positionPurpose,
          qualifications: jobDescription.qualifications,
          requiredExperience: jobDescription.requiredExperience,
          workingConditions: jobDescription.workingConditions,
          decisionMakingAuthority: jobDescription.decisionMakingAuthority,
          knowledgeSkillsAbilities: jobDescription.knowledgeSkillsAbilities,
          confidentiality: jobDescription.confidentiality,
          revisionsNote: jobDescription.revisionsNote,
          criteria: jobDescription.criteria,
        },
        livePosition,
      ),
    ),
  };
}

export type JobDescriptionLifecycleItem = {
  id: string;
  versionNumber: number;
  title: string;
  status: string;
  isCurrent: boolean;
  effectiveFrom: string;
  effectiveUntil: string | null;
  updatedAt: string;
  criterionCount: number;
  totalAppraisalWeight: number;
};

export type JobDescriptionLifecycleData = {
  position: JobDescriptionPositionSummary;
  versions: JobDescriptionLifecycleItem[];
};

export async function getJobDescriptionLifecycle(
  positionId: string,
): Promise<JobDescriptionLifecycleData | null> {
  const position = await prisma.position.findUnique({
    where: {
      id: positionId,
    },
    select: {
      id: true,
      title: true,
      code: true,
      department: {
        select: {
          id: true,
          name: true,
        },
      },
      jobDescriptions: {
        orderBy: {
          versionNumber: "desc",
        },
        select: {
          id: true,
          versionNumber: true,
          title: true,
          status: true,
          isCurrent: true,
          effectiveFrom: true,
          effectiveUntil: true,
          updatedAt: true,
          criteria: {
            select: {
              criterionType: true,
              weight: true,
              isActive: true,
            },
          },
        },
      },
    },
  });

  if (!position) {
    return null;
  }

  const weightedTypes = new Set([
    "PERFORMANCE_OBJECTIVE",
    "KEY_PERFORMANCE_INDICATOR",
    "TECHNICAL_COMPETENCY",
    "BEHAVIOURAL_COMPETENCY",
  ]);

  return {
    position: {
      id: position.id,
      title: position.title,
      code: position.code,
      department: position.department,
    },
    versions: position.jobDescriptions.map((version) => ({
      id: version.id,
      versionNumber: version.versionNumber,
      title: version.title,
      status: version.status,
      isCurrent: version.isCurrent,
      effectiveFrom: version.effectiveFrom.toISOString().slice(0, 10),
      effectiveUntil:
        version.effectiveUntil?.toISOString().slice(0, 10) ?? null,
      updatedAt: version.updatedAt.toISOString(),
      criterionCount: version.criteria.length,
      totalAppraisalWeight: version.criteria
        .filter(
          (criterion) =>
            criterion.isActive && weightedTypes.has(criterion.criterionType),
        )
        .reduce(
          (total, criterion) => total + Number(criterion.weight.toString()),
          0,
        ),
    })),
  };
}

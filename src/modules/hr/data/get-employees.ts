import { getProfilePhotoSrcMap } from "@/src/modules/hr/data/profile-photo";
import {
  EmploymentStatus,
  EmploymentType,
  Prisma,
} from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { directoryTextSearchWhere } from "@/src/modules/hr/lib/employee-directory-search";
import {
  employeeDirectoryOrderBy,
  parseEmployeeDirectorySort,
  type EmployeeDirectorySortField,
  type EmployeeDirectorySortOrder,
} from "@/src/modules/hr/lib/employee-directory-sort";
import {
  DIRECTORY_SEARCH_MIN_LENGTH,
  parseDirectoryWorkforceSearch,
  parseWorkforceCategory,
} from "@/src/modules/hr/lib/workforce-category";
import {
  attachedJobDescriptionTitle,
  currentActiveJobDescriptionTitleSelect,
  resolveEmployeePositionTitle,
} from "@/src/modules/hr/lib/employee-position";
import { liveEmploymentContractWhere } from "@/src/modules/hr/services/expire-ended-employment-contracts";

const PAGE_SIZE = 25;

const directoryEmployeeSelect = {
  id: true,
  employeeNumber: true,
  firstName: true,
  middleName: true,
  lastName: true,
  preferredName: true,
  workEmail: true,
  phone: true,
  workforceCategory: true,
  employmentStatus: true,
  employmentType: true,
  hireDate: true,
  department: {
    select: {
      id: true,
      name: true,
    },
  },
  position: {
    select: {
      id: true,
      title: true,
      jobDescriptions: currentActiveJobDescriptionTitleSelect,
    },
  },
  assignments: {
    where: { isCurrent: true },
    take: 1,
    select: {
      jobDescription: { select: { title: true } },
      position: { select: { title: true } },
    },
  },
  contracts: {
    where: liveEmploymentContractWhere,
    take: 1,
    select: {
      jobTitle: true,
      jobDescription: { select: { title: true } },
    },
  },
};

function toDirectoryItem(employee: {
  id: string;
  employeeNumber: string;
  firstName: string;
  middleName: string | null;
  lastName: string;
  preferredName: string | null;
  workEmail: string | null;
  phone: string | null;
  workforceCategory: string;
  employmentStatus: string;
  employmentType: string;
  hireDate: Date;
  department: { id: string; name: string } | null;
  position: {
    id: string;
    title: string;
    jobDescriptions: { title: string }[];
  } | null;
  assignments: Array<{
    jobDescription: { title: string } | null;
    position: { title: string } | null;
  }>;
  contracts: Array<{
    jobTitle: string;
    jobDescription: { title: string } | null;
  }>;
}): EmployeeDirectoryItem {
  const title = resolveEmployeePositionTitle({
    jobDescriptionTitle: attachedJobDescriptionTitle({
      contractTitle: employee.contracts[0]?.jobDescription?.title,
      assignmentTitle: employee.assignments[0]?.jobDescription?.title,
      positionTitle: employee.position?.jobDescriptions[0]?.title,
    }),
    assignmentPositionTitle: employee.assignments[0]?.position?.title,
    positionTitle: employee.position?.title,
    contractJobTitle: employee.contracts[0]?.jobTitle,
  });

  return {
    id: employee.id,
    employeeNumber: employee.employeeNumber,
    firstName: employee.firstName,
    middleName: employee.middleName,
    lastName: employee.lastName,
    preferredName: employee.preferredName,
    workEmail: employee.workEmail,
    phone: employee.phone,
    workforceCategory: employee.workforceCategory,
    employmentStatus: employee.employmentStatus,
    employmentType: employee.employmentType,
    hireDate: employee.hireDate.toISOString(),
    department: employee.department,
    position:
      employee.position || title
        ? {
            id: employee.position?.id ?? employee.id,
            title: title ?? employee.position?.title ?? "",
          }
        : null,
  };
}

export type EmployeeDirectoryFilters = {
  query?: string;
  status?: string;
  employmentType?: string;
  workforceCategory?: string;
  departmentId?: string;
  page?: number;
  show?: string;
  sort?: string;
  order?: string;
};

export type EmployeeDirectoryItem = {
  id: string;
  employeeNumber: string;
  firstName: string;
  middleName: string | null;
  lastName: string;
  preferredName: string | null;
  workEmail: string | null;
  phone: string | null;
  workforceCategory: string;
  employmentStatus: string;
  employmentType: string;
  hireDate: string;
  department: {
    id: string;
    name: string;
  } | null;
  position: {
    id: string;
    title: string;
  } | null;
  /** Profile photo URL (record page v2); absent in live-search results. */
  photoSrc?: string | null;
};

export type EmployeeDirectoryData = {
  employees: EmployeeDirectoryItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  listing: boolean;
  sort: EmployeeDirectorySortField;
  order: EmployeeDirectorySortOrder;
  departments: {
    id: string;
    name: string;
  }[];
  summary: {
    active: number;
    total: number;
    employees: number;
    boardMembers: number;
  };
};

export function isEmployeeDirectoryListing(
  filters: EmployeeDirectoryFilters,
): boolean {
  return (
    filters.show === "all" ||
    Boolean(filters.query?.trim()) ||
    Boolean(filters.status) ||
    Boolean(filters.employmentType) ||
    Boolean(filters.workforceCategory) ||
    Boolean(filters.departmentId)
  );
}

export async function getEmployees(
  filters: EmployeeDirectoryFilters,
): Promise<EmployeeDirectoryData> {
  const sessionOrganizationId = await getSessionOrganizationId();
  const organization = sessionOrganizationId
    ? { id: sessionOrganizationId }
    : null;

  const { sort, order } = parseEmployeeDirectorySort(filters);

  if (!organization) {
    return {
      employees: [],
      total: 0,
      page: 1,
      pageSize: PAGE_SIZE,
      totalPages: 1,
      listing: false,
      sort,
      order,
      departments: [],
      summary: {
        active: 0,
        total: 0,
        employees: 0,
        boardMembers: 0,
      },
    };
  }

  const listing = isEmployeeDirectoryListing(filters);
  const page =
    Number.isInteger(filters.page) && Number(filters.page) > 0
      ? Number(filters.page)
      : 1;

  const query = filters.query?.trim();
  const search = query ? parseDirectoryWorkforceSearch(query) : null;
  const queryText = search?.text ?? "";
  const queryCategory = search?.category ?? null;

  const validStatus = Object.values(EmploymentStatus).includes(
    filters.status as EmploymentStatus,
  )
    ? (filters.status as EmploymentStatus)
    : undefined;

  const validEmploymentType = Object.values(EmploymentType).includes(
    filters.employmentType as EmploymentType,
  )
    ? (filters.employmentType as EmploymentType)
    : undefined;

  const validWorkforceCategory = parseWorkforceCategory(
    filters.workforceCategory,
  );

  const where: Prisma.EmployeeWhereInput = {
    organizationId: organization.id,
    isArchived: false,
    ...(validStatus
      ? {
          employmentStatus: validStatus,
        }
      : {}),
    ...(validEmploymentType
      ? {
          employmentType: validEmploymentType,
        }
      : {}),
    ...(validWorkforceCategory
      ? {
          workforceCategory: validWorkforceCategory,
        }
      : queryCategory
        ? {
            workforceCategory: queryCategory,
          }
        : {}),
    ...(filters.departmentId
      ? {
          departmentId: filters.departmentId,
        }
      : {}),
    ...(queryText ? directoryTextSearchWhere(queryText) : {}),
  };

  const [employees, total, departments, active, categoryCounts] =
    await Promise.all([
    listing
      ? prisma.employee.findMany({
          where,
          orderBy: employeeDirectoryOrderBy(sort, order),
          skip: (page - 1) * PAGE_SIZE,
          take: PAGE_SIZE,
          select: directoryEmployeeSelect,
        })
      : Promise.resolve([]),

    listing
      ? prisma.employee.count({
          where,
        })
      : Promise.resolve(0),

    prisma.department.findMany({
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
      },
    }),

    prisma.employee.count({
      where: {
        organizationId: organization.id,
        isArchived: false,
        employmentStatus: EmploymentStatus.ACTIVE,
      },
    }),

    prisma.employee.groupBy({
      by: ["workforceCategory"],
      where: {
        organizationId: organization.id,
        isArchived: false,
      },
      _count: { _all: true },
    }),
  ]);

  const employeesCount =
    categoryCounts.find((row) => row.workforceCategory === "EMPLOYEE")?._count
      ._all ?? 0;
  const boardMembersCount =
    categoryCounts.find((row) => row.workforceCategory === "BOARD")?._count
      ._all ?? 0;
  const totalPeople = categoryCounts.reduce(
    (sum, row) => sum + row._count._all,
    0,
  );

  const photos = await getProfilePhotoSrcMap(employees.map((row) => row.id));

  return {
    employees: employees.map((row) => ({
      ...toDirectoryItem(row),
      photoSrc: photos.get(row.id) ?? null,
    })),
    total,
    page,
    pageSize: PAGE_SIZE,
    totalPages: Math.max(1, Math.ceil(total / PAGE_SIZE)),
    listing,
    sort,
    order,
    departments,
    summary: {
      active,
      total: totalPeople,
      employees: employeesCount,
      boardMembers: boardMembersCount,
    },
  };
}

const LIVE_SEARCH_LIMIT = 25;

/**
 * Lightweight partial search for the People directory typeahead.
 * Matches number, names, emails, position, and department.
 */
export async function searchEmployeeDirectoryLive(
  query: string,
): Promise<EmployeeDirectoryItem[]> {
  const trimmed = query.trim();
  if (trimmed.length < DIRECTORY_SEARCH_MIN_LENGTH) {
    return [];
  }

  const sessionOrganizationId = await getSessionOrganizationId();
  const organization = sessionOrganizationId
    ? { id: sessionOrganizationId }
    : null;

  if (!organization) {
    return [];
  }

  const search = parseDirectoryWorkforceSearch(trimmed);
  const employees = await prisma.employee.findMany({
    where: {
      organizationId: organization.id,
      isArchived: false,
      ...(search.category
        ? { workforceCategory: search.category }
        : {}),
      ...(search.text ? directoryTextSearchWhere(search.text) : {}),
    },
    orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
    take: LIVE_SEARCH_LIMIT,
    select: directoryEmployeeSelect,
  });

  return employees.map(toDirectoryItem);
}

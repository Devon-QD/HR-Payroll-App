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
import {
  isBoardMember,
  staffOnlyEmployeeWhere,
} from "@/src/modules/hr/lib/staff-only";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { lacksSignIn } from "@/src/modules/hr/lib/employee-sign-in";

/** Only HR may search by personal email (personal tier). */
async function viewerCanSearchPersonalEmail(): Promise<boolean> {
  return Boolean((await getUserCapabilities())?.can("people.manage"));
}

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
  user: { select: { id: true } },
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
  user?: { id: string } | null;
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
    noSignIn:
      employee.user === undefined
        ? undefined
        : lacksSignIn({
            workforceCategory: employee.workforceCategory,
            hasUser: Boolean(employee.user),
          }),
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
  /**
   * HR's "Include Board members" chip (`includeBoard=1`). Board members are
   * payroll-only and hidden from People by default; the page only honours
   * this for `people.manage`.
   */
  includeBoard?: boolean;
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
  /** Staff with no sign-in account. Only set for HR viewers. */
  noSignIn?: boolean;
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
    Boolean(filters.departmentId) ||
    filters.includeBoard === true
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

  const includeBoard = filters.includeBoard === true;
  // Without the chip a Board category (picked or typed as "board") is ignored:
  // Board members only appear when HR asks for them.
  const keepCategory = (category: string | null) =>
    category && (includeBoard || !isBoardMember(category)) ? category : null;
  const validWorkforceCategory = keepCategory(
    parseWorkforceCategory(filters.workforceCategory),
  ) as ReturnType<typeof parseWorkforceCategory>;
  const scopedQueryCategory = keepCategory(
    queryCategory,
  ) as typeof queryCategory;
  const staffScope = staffOnlyEmployeeWhere({ includeBoard });

  const where: Prisma.EmployeeWhereInput = {
    organizationId: organization.id,
    isArchived: false,
    ...staffScope,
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
      : scopedQueryCategory
        ? {
            workforceCategory: scopedQueryCategory,
          }
        : {}),
    ...(filters.departmentId
      ? {
          departmentId: filters.departmentId,
        }
      : {}),
    ...(queryText ? directoryTextSearchWhere(queryText, { includePersonalEmail: await viewerCanSearchPersonalEmail() }) : {}),
  };

  const [employees, total, departments, active, categoryCounts] =
    await Promise.all([
    listing
      ? prisma.employee.findMany({
          // Staff only unless HR set the chip: `where` spreads
          // staffOnlyEmployeeWhere({ includeBoard }).
          // board-allowed: HR "Include Board members" chip (people.manage only)
          where,
          orderBy: employeeDirectoryOrderBy(sort, order),
          skip: (page - 1) * PAGE_SIZE,
          take: PAGE_SIZE,
          select: directoryEmployeeSelect,
        })
      : Promise.resolve([]),

    listing
      ? prisma.employee.count({
          // board-allowed: same `where` as the list (chip-controlled)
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
        ...staffOnlyEmployeeWhere({ includeBoard }),
      },
    }),

    prisma.employee.groupBy({
      by: ["workforceCategory"],
      where: {
        organizationId: organization.id,
        isArchived: false,
        ...staffOnlyEmployeeWhere({ includeBoard }),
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

  const [photos, showSignIn] = await Promise.all([
    getProfilePhotoSrcMap(employees.map((row) => row.id)),
    viewerCanSearchPersonalEmail(),
  ]);

  return {
    employees: employees.map((row) => {
      const item = toDirectoryItem(row);
      return {
        ...item,
        noSignIn: showSignIn ? item.noSignIn : undefined,
        photoSrc: photos.get(row.id) ?? null,
      };
    }),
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
  // Live search (People typeahead, command palette) is staff only: Board
  // members are found under Payroll → Board members.
  const category =
    search.category && !isBoardMember(search.category) ? search.category : null;
  const viewerIsHr = await viewerCanSearchPersonalEmail();
  const employees = await prisma.employee.findMany({
    where: {
      organizationId: organization.id,
      isArchived: false,
      ...staffOnlyEmployeeWhere(),
      ...(category ? { workforceCategory: category } : {}),
      ...(search.text ? directoryTextSearchWhere(search.text, { includePersonalEmail: viewerIsHr }) : {}),
    },
    orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
    take: LIVE_SEARCH_LIMIT,
    select: directoryEmployeeSelect,
  });

  return employees.map((row) => {
    const item = toDirectoryItem(row);
    return viewerIsHr ? item : { ...item, noSignIn: undefined };
  });
}

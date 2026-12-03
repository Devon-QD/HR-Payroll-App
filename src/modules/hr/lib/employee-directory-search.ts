import type { Prisma } from "@/generated/prisma/client";

function directoryFieldContains(query: string, includePersonalEmail: boolean): Prisma.EmployeeWhereInput[] {
  return [
    { employeeNumber: { contains: query, mode: "insensitive" } },
    { firstName: { contains: query, mode: "insensitive" } },
    { middleName: { contains: query, mode: "insensitive" } },
    { lastName: { contains: query, mode: "insensitive" } },
    { preferredName: { contains: query, mode: "insensitive" } },
    { workEmail: { contains: query, mode: "insensitive" } },
    // Personal email is in the personal tier: only HR may search by it, or
    // anyone could confirm someone's private address by searching for it.
    ...(includePersonalEmail ? [{ personalEmail: { contains: query, mode: "insensitive" as const } }] : []),
    { position: { title: { contains: query, mode: "insensitive" } } },
    { position: { code: { contains: query, mode: "insensitive" } } },
    {
      position: {
        jobDescriptions: {
          some: {
            isCurrent: true,
            title: { contains: query, mode: "insensitive" },
          },
        },
      },
    },
    {
      contracts: {
        some: {
          isCurrent: true,
          OR: [
            { jobTitle: { contains: query, mode: "insensitive" } },
            {
              jobDescription: {
                title: { contains: query, mode: "insensitive" },
              },
            },
          ],
        },
      },
    },
    { department: { name: { contains: query, mode: "insensitive" } } },
    { department: { code: { contains: query, mode: "insensitive" } } },
  ];
}

/** Partial match across name, number, email, position, and department. */
export function directoryTextSearchWhere(
  query: string,
  options: { includePersonalEmail?: boolean } = {},
): Prisma.EmployeeWhereInput {
  const personal = options.includePersonalEmail ?? false;
  const tokens = query.trim().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) {
    return {};
  }

  if (tokens.length === 1) {
    return { OR: directoryFieldContains(tokens[0]!, personal) };
  }

  return {
    AND: tokens.map((token) => ({ OR: directoryFieldContains(token, personal) })),
  };
}

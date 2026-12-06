import { prisma } from "@/lib/prisma";

/** Option lists for the reference type form. */
export async function getTypeFormOptions(organizationId: string) {
  const [sequences, destinations, categories, departments] = await Promise.all([
    prisma.numberingSequence.findMany({
      where: { organizationId, kind: "OFFICIAL", archivedAt: null },
      select: { id: true, name: true, sequenceCode: true },
      orderBy: { name: "asc" },
    }),
    prisma.registryDestination.findMany({ where: { organizationId, isActive: true }, select: { id: true, name: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] }),
    prisma.registryCategory.findMany({ where: { organizationId, isActive: true }, select: { id: true, name: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] }),
    prisma.department.findMany({ where: { organizationId, isActive: true }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ]);
  return {
    sequences: sequences.map((sequence) => ({ id: sequence.id, name: sequence.name ?? sequence.sequenceCode })),
    destinations,
    categories,
    departments,
  };
}

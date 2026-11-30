/**
 * Organization filters for record lookups by id.
 *
 * Every mutation that loads a record from a client-supplied id must also
 * constrain it to the caller's organization — otherwise a valid id from
 * another tenant would be accepted. Spread these into the `where` clause:
 *
 *   prisma.position.findUnique({ where: { id, ...positionInOrg(orgId) } })
 */
export const inOrg = (organizationId: string) => ({ organizationId });

export const employeeOwnedInOrg = (organizationId: string) => ({
  employee: { organizationId },
});

export const positionInOrg = (organizationId: string) => ({
  department: { organizationId },
});

export const jobDescriptionInOrg = (organizationId: string) => ({
  position: { department: { organizationId } },
});

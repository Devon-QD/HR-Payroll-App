import { prisma } from "@/lib/prisma";
import { userNames } from "@/src/lib/user-names";
import { didSteps, type DidStep } from "@/src/lib/who-did-what";

/** Who entered, submitted, approved, signed and activated a contract. */
export async function getContractPeople(contractId: string): Promise<DidStep[]> {
  const [contract, created, submitted, activated, signatures] = await Promise.all([
    prisma.employmentContract.findUnique({
      where: { id: contractId },
      select: { approvedByUserId: true, approvedAt: true },
    }),
    prisma.auditEvent.findFirst({
      where: { entityType: "EmploymentContract", entityId: contractId, action: { in: ["CREATE", "AMEND"] } },
      orderBy: { createdAt: "asc" },
      select: { userId: true, createdAt: true },
    }),
    prisma.auditEvent.findFirst({
      where: { entityType: "EmploymentContract", entityId: contractId, action: "SUBMIT" },
      orderBy: { createdAt: "desc" },
      select: { userId: true, createdAt: true },
    }),
    prisma.auditEvent.findFirst({
      where: { entityType: "EmploymentContract", entityId: contractId, action: "ACTIVATE" },
      orderBy: { createdAt: "desc" },
      select: { userId: true, createdAt: true },
    }),
    prisma.employmentContractSignature.findMany({
      where: { contractId },
      orderBy: { signedAt: "desc" },
      select: { party: true, signedName: true, signedAt: true, onBehalf: true, userId: true },
    }),
  ]);
  if (!contract) return [];
  const names = await userNames([
    created?.userId,
    submitted?.userId,
    activated?.userId,
    contract.approvedByUserId,
    ...signatures.map((row) => row.userId),
  ]);
  const signed = (["EMPLOYEE", "ORGANIZATION"] as const).flatMap((party): DidStep[] => {
    const row = signatures.find((signature) => signature.party === party);
    if (!row) return [];
    const recorder = row.onBehalf && row.userId ? names.get(row.userId) : null;
    return [
      {
        action: party === "EMPLOYEE" ? "Signed" : "Signed for the organisation",
        name: recorder ? `${row.signedName} (recorded by ${recorder})` : row.signedName,
        at: row.signedAt.toISOString(),
      },
    ];
  });
  return [
    ...didSteps(names, [
      { action: "Entered", userId: created?.userId, at: created?.createdAt },
      { action: "Submitted", userId: submitted?.userId, at: submitted?.createdAt },
      { action: "Approved", userId: contract.approvedByUserId, at: contract.approvedAt },
    ]),
    ...signed,
    ...didSteps(names, [{ action: "Activated", userId: activated?.userId, at: activated?.createdAt }]),
  ];
}

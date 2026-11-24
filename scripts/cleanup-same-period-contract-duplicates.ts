/**
 * One-off: remove superseded same-period duplicates so each employee
 * has at most one contract row per start/end period.
 *
 * Keeps ACTIVE+isCurrent (else newest ACTIVE, else newest by createdAt).
 * Deletes the shadowed SUPERSEDED/older rows; successor sourceContractId
 * is SetNull by FK.
 */
import "dotenv/config";

import { prisma } from "../lib/prisma";
import { detachEmploymentContractRestrictDependents } from "../src/modules/hr/lib/detach-employment-contract-dependents";

function periodKey(start: Date, end: Date | null): string {
  return `${start.toISOString().slice(0, 10)}|${end?.toISOString().slice(0, 10) ?? ""}`;
}

function score(contract: {
  isCurrent: boolean;
  status: string;
  createdAt: Date;
}): number {
  let value = contract.createdAt.getTime();
  if (contract.status === "ACTIVE") value += 1e15;
  if (contract.isCurrent && contract.status === "ACTIVE") value += 1e16;
  return value;
}

async function main() {
  const contracts = await prisma.employmentContract.findMany({
    where: { status: { not: "CANCELLED" } },
    select: {
      id: true,
      employeeId: true,
      contractNumber: true,
      status: true,
      isCurrent: true,
      startDate: true,
      endDate: true,
      sourceContractId: true,
      createdAt: true,
      employee: {
        select: { employeeNumber: true, firstName: true, lastName: true },
      },
    },
  });

  const deleteIds: Array<{
    id: string;
    employeeId: string;
    contractNumber: string | null;
    label: string;
  }> = [];

  const byEmployee = new Map<string, typeof contracts>();
  for (const contract of contracts) {
    const list = byEmployee.get(contract.employeeId) ?? [];
    list.push(contract);
    byEmployee.set(contract.employeeId, list);
  }

  for (const [, list] of byEmployee) {
    const byPeriod = new Map<string, typeof list>();
    for (const contract of list) {
      const key = periodKey(contract.startDate, contract.endDate);
      const group = byPeriod.get(key) ?? [];
      group.push(contract);
      byPeriod.set(key, group);
    }

    for (const [, group] of byPeriod) {
      if (group.length < 2) continue;

      const sorted = [...group].sort((a, b) => score(b) - score(a));
      const winner = sorted[0];
      const losers = sorted.slice(1);

      // Only auto-remove shadowed predecessors (SUPERSEDED / not current).
      // Never delete the live winner.
      for (const loser of losers) {
        if (loser.isCurrent && loser.status === "ACTIVE") {
          console.warn(
            `Skip deleting live duplicate ${loser.contractNumber}; review manually.`,
          );
          continue;
        }

        if (loser.status !== "SUPERSEDED" && loser.status !== "EXPIRED") {
          console.warn(
            `Skip ${loser.contractNumber} status=${loser.status}; review manually.`,
          );
          continue;
        }

        deleteIds.push({
          id: loser.id,
          employeeId: loser.employeeId,
          contractNumber: loser.contractNumber,
          label: `${loser.employee.employeeNumber} ${loser.employee.firstName} ${loser.employee.lastName} (keep ${winner.contractNumber})`,
        });
      }
    }
  }

  if (deleteIds.length === 0) {
    console.log("No same-period duplicates to remove.");
    return;
  }

  console.log(`Deleting ${deleteIds.length} shadowed same-period contracts:`);
  for (const row of deleteIds) {
    console.log(`  - ${row.contractNumber} ${row.label}`);
  }

  await prisma.$transaction(async (transaction) => {
    await detachEmploymentContractRestrictDependents(
      transaction,
      deleteIds.map((row) => row.id),
    );

    for (const row of deleteIds) {
      await transaction.employmentContract.delete({ where: { id: row.id } });
      await transaction.auditEvent.create({
        data: {
          moduleKey: "hr",
          action: "DELETE",
          entityType: "EmploymentContract",
          entityId: row.id,
          description: `Removed same-period duplicate ${row.contractNumber} for ${row.label}.`,
          oldValues: {
            contractNumber: row.contractNumber,
            reason: "same-period-duplicate-cleanup",
          },
        },
      });
    }
  });

  console.log("Done.");
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());

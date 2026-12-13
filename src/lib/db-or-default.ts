import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";

export type DbOrTransaction = Prisma.TransactionClient | typeof prisma;

/**
 * The caller's transaction, or the shared client. Use this, not `db ?? prisma`:
 * that makes TypeScript compare two whole client types, which costs gigabytes
 * and grows with every table until the type check runs out of memory.
 */
export function dbOrDefault(db: DbOrTransaction | null | undefined): DbOrTransaction {
  if (db) return db;
  return prisma;
}

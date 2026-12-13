import { PrismaPg } from "@prisma/adapter-pg";
import { Prisma, PrismaClient } from "@/generated/prisma/client";
import {
  resolveDatabasePoolConfig,
  resolveDatabaseTransactionOptions,
} from "@/src/lib/database-pool-config";
import { hideDeletedEmployees } from "@/src/lib/prisma-soft-delete";

/**
 * The type Prisma builds a transaction from, by its own name: the defaults of
 * plain PrismaClient change between versions. When the two differ, every place
 * that takes either makes the type checker compare all models in full, which
 * needs more memory than a build has.
 */
type AppPrismaClient = Prisma.DefaultPrismaClient;

const globalForPrisma = globalThis as unknown as {
  prisma: AppPrismaClient | undefined;
  prismaClientCtor: typeof PrismaClient | undefined;
  prismaSchemaCanary: string | undefined;
};

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error(
    "DATABASE_URL is not configured. Add it to the project .env file.",
  );
}

if (process.env.NODE_ENV === "production") {
  const url = connectionString.toLowerCase();
  const sslOk =
    url.includes("sslmode=require") ||
    url.includes("sslmode=verify-full") ||
    url.includes("sslmode=verify-ca") ||
    url.includes("ssl=true");
  if (!sslOk && process.env.DATABASE_SSL_ALLOW_INSECURE !== "true") {
    throw new Error(
      "Production DATABASE_URL must enable TLS (e.g. sslmode=require). Set DATABASE_SSL_ALLOW_INSECURE=true only as an explicit escape hatch.",
    );
  }
}

const adapter = new PrismaPg({
  connectionString,
  ...resolveDatabasePoolConfig(),
});

/**
 * Bump when generated models gain fields that older HMR-cached clients lack.
 * Identity statutory fields on Employee (nisNumber / birNumber / idType / idNumber).
 * Employee-file attachment versioning (storedFileId current-pointer).
 */
const PRISMA_SCHEMA_CANARY = [
  Prisma.EmployeeScalarFieldEnum.nisNumber,
  Prisma.EmployeeScalarFieldEnum.birNumber,
  Prisma.EmployeeScalarFieldEnum.idType,
  Prisma.EmployeeScalarFieldEnum.idNumber,
  Prisma.PositionJobDescriptionScalarFieldEnum.subDepartment,
  Prisma.PositionJobDescriptionScalarFieldEnum.workingConditions,
  Prisma.PositionScalarFieldEnum.subDepartmentId,
  Prisma.PositionScalarFieldEnum.headOfDepartmentPositionId,
  Prisma.EmploymentContractScalarFieldEnum.jobDescriptionId,
  Prisma.UserRoleScalarFieldEnum.createdAt,
  Prisma.EmployeeFileChecklistItemScalarFieldEnum.storedFileId,
  Prisma.EmployeeScalarFieldEnum.deletedAt,
  Prisma.EmployeeCredentialScalarFieldEnum.storedFileId,
  Prisma.EmployeeQualificationDocumentScalarFieldEnum.storedFileId,
].join("|");

function createPrismaClient(): AppPrismaClient {
  const client = new PrismaClient({
    adapter,
    transactionOptions: resolveDatabaseTransactionOptions(),
    log:
      process.env.NODE_ENV !== "development"
        ? ["error"]
        : process.env.PRISMA_LOG_QUERIES === "true"
          ? ["query", "error", "warn"]
          : ["error", "warn"],
  });
  // Deleted people (added in error) are hidden from every Employee read.
  // The extended client keeps the PrismaClient surface; only Employee reads
  // gain `deletedAt: null`, so the cast is safe.
  return client.$extends({
    query: {
      employee: {
        $allOperations({ operation, args, query }) {
          return query(hideDeletedEmployees(operation, args));
        },
      },
    },
  }) as unknown as AppPrismaClient;
}

/**
 * After `prisma generate` adds models or fields, Next.js HMR can keep a stale
 * PrismaClient on globalThis. Recreate when required accessors are absent,
 * the generated class was replaced, or the schema canary changed.
 */
function hasExpectedDelegates(client: AppPrismaClient): boolean {
  return (
    typeof client.organization !== "undefined" &&
    typeof client.organizationHoliday !== "undefined" &&
    typeof client.employeeFileChecklistItem !== "undefined" &&
    typeof client.employeeFileUpdateRequest !== "undefined"
  );
}

const cached = globalForPrisma.prisma;
// Production bundles carry separate copies of this module (pages, route
// handlers, instrumentation), each with its own PrismaClient class; without
// sharing via globalThis every copy opens its own DATABASE_POOL_MAX pool.
const canReuseCachedClient =
  Boolean(cached) &&
  globalForPrisma.prismaSchemaCanary === PRISMA_SCHEMA_CANARY &&
  (process.env.NODE_ENV === "production" ||
    (globalForPrisma.prismaClientCtor === PrismaClient &&
      hasExpectedDelegates(cached!)));

export const prisma = canReuseCachedClient ? cached! : createPrismaClient();

globalForPrisma.prisma = prisma;
globalForPrisma.prismaClientCtor = PrismaClient;
globalForPrisma.prismaSchemaCanary = PRISMA_SCHEMA_CANARY;
